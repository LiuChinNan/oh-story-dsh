import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { createServer as createHttpServer, request as httpRequest, type Server as HttpServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Locator, type Page } from "@playwright/test";

import {
  authorizeDsh,
  dshAuthCookieHeader,
  dshFetch,
  freePort,
  isolateFirstUseWorkspace,
  rpc,
  runPnpm as runPnpmIn,
  sessionEvents,
  stopDshProcess,
  type HistoryEvent
} from "./native-dsh-helpers.js";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dshVersion = process.env.DSH_TEST_VERSION ?? process.argv[2] ?? "0.2.2-rc.5";
/** ChatFlow may wrap rows in its slot; nested process rows do not belong to the main tail. */
const CHAT_FLOW_ROW_SELECTOR = ":is([data-chat-flow-key], [data-chat-running]):not([data-step-process-content] *)";
const demoFramesDirectory = process.env.OH_STORY_DEMO_FRAMES_DIR;
const useRealDeepSeek = process.env.OH_STORY_DEMO_USE_REAL_DEEPSEEK === "1";
const browserChannel = process.env.DSH_SMOKE_BROWSER_CHANNEL ?? (process.platform === "win32" ? "msedge" : "chrome");
const storyProjectName = "让你管账号，你高燃混剪炸全网";
const storyFixture = join(repositoryRoot, "scripts", "demo-fixtures", "story", storyProjectName);
const storyPrompt = `请只读检查《${storyProjectName}》当前工程，简要概览正文、大纲、设定与追踪状态，不修改任何文件。`;
const storyReply = `已读取《${storyProjectName}》工程。正文、大纲、设定与追踪文件已就绪。`;
const agentMutationPrompt = "AGENT_WRITE_SMOKE：请使用 write 工具创建指定测试文件。";
const agentMutationPath = "settings/characters/_agent-write-smoke.md";
const agentMutationContent = "# Agent 写入验证\n\n这段正文由真实 DSH Agent 工具调用流式写入。\n\n- 文件树自动定位\n- 编辑器同步更新\n";
const agentMutationReply = "测试文件已通过 write 工具创建。";
const plainProjectName = "plain-workspace";
const plainPrompt = "PLAIN_WORKSPACE_SMOKE：确认这是一个没有创作项目的普通 DSH workspace。";
const plainReply = "这是一个普通 workspace，没有创作项目。";
const plainWritePrompt = "PLAIN_WRITE_SMOKE：请使用 write 工具在这个 workspace 中创建小说正文文件。";
const plainWritePath = "chapters/第001章_通用会话.md";
const plainWriteContent = "# 通用会话中的第一章\n\n创作文件出现后，工作台才接管这次对话的布局。\n";
const plainWriteReply = "正文文件已创建。";
const todoLayoutPrompt = "TODO_LAYOUT_SMOKE：写入十一条已完成任务。";
const todoLayoutItems = Array.from({ length: 11 }, (_, index) => ({ content: `布局任务 ${String(index + 1)}`, status: "completed" }));
const longReplyPrompt = "LONG_REPLY_SMOKE：请返回一篇很长的答复。";
const longReplyTail = "LONG_REPLY_TAIL_MARKER";
const longReplyContent = [
  "## 下一步最值得做的",
  "",
  ...Array.from({ length: 36 }, (_, index) => `${String(index + 1)}. 长答复行 ${String(index + 1)}：这一行用来把 Chat 尾部推到 Composer 座位下面，验证工作台的留白是否真的把最后一行让了出来。`),
  "",
  longReplyTail
].join("\n");
const roleReference = "story-setup/references/agent-references/flow-drafting.md";
const roleReferenceExcerpt = "日更批次控制（串行逐章，单轮最多 3 章）";
const roleSmokePrompt = "ROLE_RUNTIME_SMOKE：必须调用 oh_story_role 的 narrative-writer，并返回子角色结果。";
const roleChildPrompt = `ROLE_CHILD_SMOKE：必须先调用 oh_story_bundled_reference 读取 ${roleReference}，确认内容包含“${roleReferenceExcerpt}”，再回复指定验证文本。`;
const roleChildReply = "ROLE_CHILD_RESULT：narrative-writer 子 Agent 已读取打包参考并完成。";
const roleParentReply = "ROLE_PARENT_RESULT：已收到 narrative-writer 子 Agent 结果。";

async function captureDemoFrame(page: Page, workbench: "story", index: number): Promise<void> {
  if (demoFramesDirectory === undefined) return;
  await mkdir(demoFramesDirectory, { recursive: true });
  await page.waitForTimeout(180);
  await page.screenshot({
    path: join(demoFramesDirectory, `${workbench}-${String(index).padStart(2, "0")}.png`),
    animations: "disabled"
  });
}


async function prepareDemoSurface(page: Page): Promise<void> {
  if (demoFramesDirectory === undefined) return;
  const collapse = page.getByRole("button", { name: /^(?:Collapse sidebar|收起侧边栏)$/u }).first();
  const opened = page.getByRole("button", { name: /^(?:Open sidebar|打开侧边栏)$/u }).first();
  // Every workbench prepares the same surface, so later captures find it collapsed already.
  if (await opened.isVisible()) return;
  await collapse.waitFor({ state: "visible", timeout: 10_000 });
  await collapse.click();
  await opened.waitFor({ state: "visible", timeout: 10_000 });
  await page.waitForTimeout(350);
}

function run(command: string, args: readonly string[], env: NodeJS.ProcessEnv = process.env): void {
  const result = spawnSync(command, args, { cwd: repositoryRoot, env, encoding: "utf8", stdio: "pipe" });
  if (result.status !== 0) throw new Error(`Command failed: ${command} ${args.join(" ")}\n${result.error?.message ?? ""}\n${result.stdout ?? ""}\n${result.stderr ?? ""}`);
}

function runPnpm(args: readonly string[]): void {
  runPnpmIn(repositoryRoot, args);
}

interface MockDeepSeek {
  readonly baseURL: string;
  readonly requests: string[];
  readonly server: HttpServer;
}

type MessagesEvent = { readonly type: string } & Readonly<Record<string, unknown>>;

interface WireMessage {
  readonly role?: string;
  readonly content?: unknown;
}

/**
 * DSH 0.1.7's DeepSeek provider speaks the Anthropic-compatible Messages API
 * (`<base>/v1/messages`), so the fixture streams Messages events rather than
 * chat-completion chunks. Every response is one block: text or a single tool call.
 */
function messagesStream(block: MessagesEvent, deltas: readonly MessagesEvent[], stopReason: "end_turn" | "tool_use"): MessagesEvent[] {
  return [
    { type: "message_start", message: { id: `msg_${crypto.randomUUID()}`, type: "message", role: "assistant", model: "deepseek-fixture", content: [], stop_reason: null, usage: { input_tokens: 12, output_tokens: 0 } } },
    { type: "content_block_start", index: 0, content_block: block },
    ...deltas.map((delta) => ({ type: "content_block_delta", index: 0, delta })),
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 20 } },
    { type: "message_stop" }
  ];
}

function messagesText(chunks: readonly string[]): MessagesEvent[] {
  return messagesStream({ type: "text", text: "" }, chunks.map((text) => ({ type: "text_delta", text })), "end_turn");
}

/** Arguments arrive as small JSON deltas so the workbench sees a call before it can run. */
function messagesToolCall(id: string, name: string, args: unknown): MessagesEvent[] {
  const argumentsJson = JSON.stringify(args);
  const chunks = argumentsJson.match(/.{1,14}/gu) ?? [argumentsJson];
  return messagesStream({ type: "tool_use", id, name, input: {} }, chunks.map((json) => ({ type: "input_json_delta", partial_json: json })), "tool_use");
}

function wireBlocks(message: WireMessage): readonly { readonly type?: string }[] {
  return Array.isArray(message.content) ? message.content as readonly { readonly type?: string }[] : [];
}

/** Messages carries tool results as user messages; a prompt is a user message without one. */
function isToolResult(message: WireMessage): boolean {
  return message.role === "user" && wireBlocks(message).some((block) => block.type === "tool_result");
}

async function startMockDeepSeek(): Promise<MockDeepSeek> {
  const requests: string[] = [];
  const server = createHttpServer((request, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => { body += chunk.toString("utf8"); });
    request.on("end", async () => {
      if (request.method !== "POST" || !request.url?.endsWith("/v1/messages")) {
        response.writeHead(404).end("not found");
        return;
      }
      let payload: unknown;
      try { payload = JSON.parse(body) as unknown; }
      catch {
        response.writeHead(400, { "content-type": "application/json" }).end('{"error":"invalid json"}');
        return;
      }
      const serialized = JSON.stringify(payload);
      const messages = (payload as { readonly messages?: readonly WireMessage[] }).messages ?? [];
      const lastUserIndex = messages.findLastIndex((message) => message.role === "user" && !isToolResult(message));
      const currentTurn = JSON.stringify(messages.slice(Math.max(lastUserIndex, 0)));
      const plainWriteTurn = currentTurn.includes(plainWritePrompt);
      const mutationTurn = currentTurn.includes(agentMutationPrompt) || plainWriteTurn;
      const todoLayoutTurn = currentTurn.includes(todoLayoutPrompt);
      const longReplyTurn = currentTurn.includes(longReplyPrompt);
      const roleParentTurn = currentTurn.includes(roleSmokePrompt);
      const roleChildTurn = serialized.includes(roleChildPrompt) && !serialized.includes(roleSmokePrompt);
      const hasToolResult = messages.slice(lastUserIndex + 1).some(isToolResult);
      let events: MessagesEvent[];
      if (roleChildTurn && !hasToolResult) {
        requests.push("role-child-reference-start");
        events = messagesToolCall("call_oh_story_reference_smoke", "oh_story_bundled_reference", { reference: roleReference });
      } else if (roleChildTurn) {
        // The child's own prompt quotes the excerpt, so only a successful tool result proves the read.
        const toolResults = JSON.stringify(messages.filter(isToolResult));
        if (!toolResults.includes(roleReferenceExcerpt) || /"is_error":true/u.test(toolResults)) {
          requests.push("role-child-reference-missing-result");
          response.writeHead(422, { "content-type": "application/json" }).end('{"error":"bundled reference result was not returned to the child"}');
          return;
        }
        requests.push("role-child-reference-resume");
        events = messagesText([roleChildReply]);
      } else if ((mutationTurn || todoLayoutTurn || roleParentTurn) && !hasToolResult) {
        const tool = roleParentTurn
          ? { id: "call_oh_story_role_smoke", name: "oh_story_role", args: { role: "narrative-writer", prompt: roleChildPrompt } }
          : todoLayoutTurn
            ? { id: "call_todo_layout", name: "todo_write", args: { todos: todoLayoutItems } }
            : plainWriteTurn
              ? { id: "call_plain_write_smoke", name: "write", args: { file_path: plainWritePath, content: plainWriteContent } }
              : { id: "call_oh_story_write_smoke", name: "write", args: { file_path: agentMutationPath, content: agentMutationContent } };
        requests.push(roleParentTurn ? "role-parent-start" : todoLayoutTurn ? "todo" : plainWriteTurn ? "plain-write" : "write");
        events = messagesToolCall(tool.id, tool.name, tool.args);
      } else {
        if (roleParentTurn && !serialized.includes(roleChildReply)) {
          requests.push("role-parent-resume-missing-result");
          response.writeHead(422, { "content-type": "application/json" }).end('{"error":"role child result was not returned to the parent"}');
          return;
        }
        requests.push(roleParentTurn ? "role-parent-resume" : "other");
        const content = longReplyTurn
          ? longReplyContent
          : roleParentTurn
          ? roleParentReply
          : mutationTurn
            ? plainWriteTurn ? plainWriteReply : agentMutationReply
            : currentTurn.includes(plainPrompt)
              ? plainReply
              : storyReply;
        // A long answer arrives as many deltas, so the tail settles after the
        // reader is already parked at the bottom.
        events = messagesText(content.match(/[\s\S]{1,64}/gu) ?? [content]);
      }
      response.writeHead(200, {
        "cache-control": "no-cache",
        "content-type": "text/event-stream",
        connection: "keep-alive"
      });
      response.flushHeaders();
      response.socket?.setNoDelay(true);
      for (const event of events) {
        response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
        if (todoLayoutTurn || (mutationTurn && !hasToolResult)) {
          await new Promise((accept) => setTimeout(accept, todoLayoutTurn ? 500 : 180));
        }
      }
      response.end();
    });
  });
  await new Promise<void>((accept, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", accept);
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("Could not start the local DeepSeek fixture.");
  return { baseURL: `http://127.0.0.1:${String(address.port)}`, requests, server };
}

async function closeServer(server: HttpServer): Promise<void> {
  await new Promise<void>((accept, reject) => server.close((error) => error ? reject(error) : accept()));
}

async function waitForCompletedTurn(origin: string, sessionId: string, afterSeq = -1): Promise<readonly HistoryEvent[]> {
  const timeout = useRealDeepSeek ? 600_000 : 30_000;
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const events = (await sessionEvents(origin, sessionId)).filter((event) => event.seq > afterSeq);
    const end = [...events].reverse().find((event) => event.type === "turn/end");
    if (end !== undefined) {
      const reason = (end.data as { readonly reason?: { readonly kind?: string } }).reason?.kind;
      if (reason !== "completed") {
        throw new Error(`DSH Agent turn ended with ${String(reason)}: ${JSON.stringify({ end: end.data, tail: events.slice(-12).map((event) => ({ seq: event.seq, type: event.type, data: event.data })) })}`);
      }
      if (!events.some((event) => event.type === "assistant/message")) throw new Error("DSH Agent turn has no assistant result.");
      return events;
    }
    await new Promise((accept) => setTimeout(accept, 100));
  }
  throw new Error(`DSH Agent turn did not complete within ${String(timeout / 1_000)} seconds.`);
}

async function prepareSession(origin: string, sessionId: string, prompt: string, title: string): Promise<void> {
  const models = await rpc<{
    readonly groups: readonly { readonly id: string; readonly models: readonly { readonly id: string }[] }[];
  }>(origin, "session/modelCatalog", {});
  const deepseek = models.groups.find((group) => group.id === "deepseek-official");
  // DSH 0.1.7 renamed deepseek-v4-flash to deepseek-flash. Fail on a missing id instead of falling
  // back to whatever the catalog lists first, so a catalog change cannot swap the tested model.
  const model = deepseek?.models.find((candidate) => candidate.id === "deepseek-flash")?.id;
  if (deepseek === undefined || model === undefined) {
    throw new Error(`DSH did not expose deepseek-official/deepseek-flash: ${JSON.stringify(models.groups.map((group) => ({ id: group.id, models: group.models.map((candidate) => candidate.id) })))}`);
  }
  await rpc(origin, "session/selectModel", { request: { sessionId, provider: deepseek.id, model } });
  await rpc(origin, "session/prompt", {
    request: {
      requestId: crypto.randomUUID(),
      sessionId,
      mode: "queue",
      content: [{ type: "text", text: prompt }]
    }
  });
  await waitForCompletedTurn(origin, sessionId);
  await rpc(origin, "session/rename", { request: { sessionId, title } });
}

/** Send one request with headers verbatim; fetch silently drops a forged Host. */
async function rawStatus(target: string, headers: Readonly<Record<string, string>>): Promise<number> {
  const url = new URL(target);
  return new Promise<number>((accept, reject) => {
    const call = httpRequest({
      host: url.hostname,
      port: url.port,
      path: `${url.pathname}${url.search}`,
      method: "GET",
      headers: { host: url.host, ...headers }
    }, (response) => {
      response.resume();
      response.once("end", () => { accept(response.statusCode ?? 0); });
    });
    call.once("error", reject);
    call.end();
  });
}

async function ensureOpen(summary: ReturnType<Page["locator"]>): Promise<void> {
  const details = summary.locator("..");
  const open = await details.evaluate((element) => (element as HTMLDetailsElement).open);
  if (!open) await summary.click();
}

async function openGroup(page: Page, label: string): Promise<void> {
  const summary = page.locator(".oh-story-file-group > summary").filter({ hasText: new RegExp(`^${label}\\d+$`, "u") }).first();
  await summary.waitFor({ state: "visible", timeout: 10_000 });
  await ensureOpen(summary);
}

async function openFolder(page: Page, label: string): Promise<void> {
  const summary = page.locator(".oh-story-file-folder > summary").filter({ hasText: new RegExp(`^${label}\\d+$`, "u") }).first();
  await summary.waitFor({ state: "visible", timeout: 10_000 });
  await ensureOpen(summary);
}

/** DSH 0.1.2 folds a completed Turn's tool calls behind a turn-process disclosure. */
async function expandTurnProcesses(page: Page): Promise<void> {
  // DSH 0.1.7 also folds a Turn's tool rows into step-process groups whose header sits in a
  // wrapper that is hidden while the group is not grouped.
  const collapsed = page.locator([
    'button[data-turn-process][aria-expanded="false"]',
    '[data-step-process] > div:not([hidden]) > button[aria-controls][aria-expanded="false"]'
  ].join(", "));
  // Each click re-renders the flow, so re-resolve the first collapsed toggle every round.
  for (let round = 0; round < 32 && await collapsed.count() > 0; round += 1) {
    await collapsed.first().click();
  }
}

async function selectFile(page: Page, path: string): Promise<void> {
  const button = page.locator(`button[data-file-path=${JSON.stringify(path)}]`);
  await button.waitFor({ state: "visible", timeout: 10_000 });
  await button.click();
}

async function workspaceInSidebar(page: Page, workspaceTitle: string): Promise<Locator> {
  const workspaceRow = page.getByRole("treeitem").filter({ hasText: workspaceTitle }).first();
  const open = page.getByRole("button", { name: /^(?:Open sidebar|打开侧边栏)$/u }).first();
  if (!await workspaceRow.isVisible() && await open.isVisible()) {
    try { await open.click({ timeout: 2_000 }); }
    catch (error) {
      // A responsive/sidebar transition can remove the Open button while the
      // click waits for stability. Accept only the already-open destination.
      if (!await workspaceRow.isVisible()) throw error;
    }
  }
  await workspaceRow.waitFor({ state: "visible", timeout: 10_000 });
  if (await workspaceRow.getAttribute("aria-expanded") !== "true") await workspaceRow.click();
  return workspaceRow;
}

async function selectSession(page: Page, workspaceTitle: string, sessionTitle: string): Promise<void> {
  await workspaceInSidebar(page, workspaceTitle);
  const sessionRow = page.getByRole("treeitem").filter({ hasText: sessionTitle }).first();
  await sessionRow.waitFor({ state: "visible", timeout: 10_000 });
  await sessionRow.click();
  // The compact sidebar can close after navigation. Verify the destination in
  // the conversation header instead of requiring its sidebar row to stay visible.
  // DSH 0.1.7 renders the current Session as plain text there, no longer as a button.
  await page.getByRole("navigation", { name: /^(?:Session hierarchy|会话层级)$/u })
    .getByText(sessionTitle, { exact: true })
    .waitFor({ state: "visible", timeout: 10_000 });
}

async function assertChatAnchorContract(
  page: Page,
  chat: Locator,
  scroller: Locator,
  composer: Locator,
  expectedLayout: "wide" | "medium" | "compact"
): Promise<void> {
  await page.waitForFunction((layout) => (
    document.querySelector("[data-conversation-scroll]")?.getAttribute("data-oh-story-layout") === layout
  ), expectedLayout);
  const anchor = chat.locator(`${CHAT_FLOW_ROW_SELECTOR}:visible`).last();
  let measurement: {
    readonly anchorBox: Awaited<ReturnType<Locator["boundingBox"]>>;
    readonly composerBox: Awaited<ReturnType<Locator["boundingBox"]>>;
    readonly chatBox: Awaited<ReturnType<Locator["boundingBox"]>>;
    readonly scrollPaddingBottom: number;
  } | undefined;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await anchor.evaluate(async (element) => {
      element.scrollIntoView({ block: "end" });
      await new Promise<void>((accept) => { requestAnimationFrame(() => { requestAnimationFrame(() => { accept(); }); }); });
    });
    const [anchorBox, composerBox, chatBox, scrollPaddingBottom] = await Promise.all([
      anchor.boundingBox(), composer.boundingBox(), chat.boundingBox(),
      scroller.evaluate((element) => Number.parseFloat(getComputedStyle(element).scrollPaddingBottom))
    ]);
    measurement = { anchorBox, composerBox, chatBox, scrollPaddingBottom };
    if (anchorBox !== null && composerBox !== null && chatBox !== null
      && anchorBox.y + anchorBox.height <= composerBox.y - 15
      && scrollPaddingBottom >= composerBox.height + 15
      && composerBox.x >= chatBox.x - 1
      && composerBox.x + composerBox.width <= chatBox.x + chatBox.width + 1) return;
  }
  throw new Error(`Chat anchor contract failed in ${expectedLayout} layout: ${JSON.stringify(measurement)}`);
}

async function assertTabFocused(
  tab: Locator,
  message: string,
  requireTabIndexZero = false,
  timeoutMs = 3_000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const selected = await tab.getAttribute("aria-selected") === "true";
    const tabIndexOk = !requireTabIndexZero || await tab.getAttribute("tabindex") === "0";
    const focused = await tab.evaluate((element) => document.activeElement === element);
    if (selected && tabIndexOk && focused) return;
    await new Promise<void>((accept) => { setTimeout(accept, 50); });
  }
  throw new Error(message);
}

async function main(): Promise<void> {
  const temporaryRoot = await mkdtemp(join(tmpdir(), "oh-story-native-dsh-smoke-"));
  const packDirectory = join(temporaryRoot, "pack");
  const installation = join(temporaryRoot, "dsh");
  const dshHome = join(temporaryRoot, "home");
  const projectsRoot = join(temporaryRoot, "projects");
  const storyRoot = join(projectsRoot, storyProjectName);
  const plainRoot = join(projectsRoot, plainProjectName);
  const origin = `http://127.0.0.1:${String(await freePort())}`;
  const logs: string[] = [];
  let child: ChildProcess | undefined;
  let mockDeepSeek: MockDeepSeek | undefined;
  let firstRunBrowser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    await Promise.all([
      cp(storyFixture, storyRoot, { recursive: true }),
      mkdir(join(plainRoot, "src"), { recursive: true })
    ]);
    // DSH is a general Harness. This workspace holds ordinary work plus an empty
    // creative directory, so the plugin has a place to write into later but nothing
    // to show yet.
    await Promise.all([
      mkdir(join(plainRoot, "chapters"), { recursive: true }),
      writeFile(join(plainRoot, "README.md"), "# Plain DSH workspace\n\n没有小说项目。\n"),
      writeFile(join(plainRoot, "src", "main.ts"), "export const main = (): string => \"plain\";\n")
    ]);

    let archivePath = process.env.OH_STORY_PACKED_TARBALL;
    if (archivePath === undefined || archivePath === "") {
      runPnpm(["--filter", "@oh-story/dsh", "pack", "--pack-destination", packDirectory]);
      const tarball = (await readdir(packDirectory)).find((entry) => entry.endsWith(".tgz"));
      if (tarball === undefined) throw new Error("Plugin pack did not create a tarball.");
      archivePath = join(packDirectory, tarball);
    }
    await mkdir(installation, { recursive: true });
    await writeFile(join(installation, "package.json"), `${JSON.stringify({ private: true, dependencies: { "@deepseek-ai/dsh": dshVersion } }, null, 2)}\n`);
    await writeFile(join(installation, "pnpm-workspace.yaml"), [
      "packages:", "  - .", "nodeLinker: hoisted", "minimumReleaseAge: 0", "allowBuilds:",
      "  '@deepseek-ai/dsh-subprocess-local': true", "  '@google/genai': false", "  koffi: true",
      "  node-addon-require-builtin: false", "  node-pty: true", "  protobufjs: false", ""
    ].join("\n"));
    try { runPnpm(["--dir", installation, "install", "--offline"]); }
    catch { runPnpm(["--dir", installation, "install"]); }
    const dshBin = join(installation, "node_modules", "@deepseek-ai", "dsh", "lib", "bin.js");
    const archive = spawnSync("tar", ["-tzf", archivePath], { cwd: repositoryRoot, encoding: "utf8", stdio: "pipe" });
    if (archive.status !== 0) throw new Error(`Could not inspect plugin tarball:\n${archive.stderr}`);
    const entries = new Set(archive.stdout.split(/\r?\n/u).filter((entry) => entry !== ""));
    for (const required of [
      "package/LICENSE", "package/README.md", "package/cordis.patch.yml", "package/package.json",
      "package/lib/index.js", "package/lib/client.js", "package/lib/workbench.css", "package/lib/oh-story/manifest.json",
      "package/lib/oh-story/skills/story-setup/references/agent-references/flow-drafting.md",
      "package/lib/oh-story/skills/story-setup/references/agent-references/flow-opening-plan.md",
      "package/lib/oh-story/skills/story-setup/references/agent-references/deslop-guide.md"
    ]) {
      if (!entries.has(required)) throw new Error(`Plugin tarball is missing ${required}.`);
    }
    for (const entry of entries) {
      // Only the plugin's own source and tests are forbidden in the tarball.
      if (/^package\/(?:src|tests)\//u.test(entry)
        || /(?:^|\/)__pycache__(?:\/|$)/u.test(entry)
        || /\.pyc$/u.test(entry)
        || /(?:^|\/)\.DS_Store$/u.test(entry)
        || /(?:^|\/)\.omc(?:\/|$)/u.test(entry)) {
        throw new Error(`Plugin tarball retained forbidden content: ${entry}`);
      }
    }
    const realApiKey = useRealDeepSeek ? process.env.DEEPSEEK_API_KEY : undefined;
    if (useRealDeepSeek && realApiKey === undefined) {
      throw new Error("Real demo capture requires DEEPSEEK_API_KEY.");
    }
    if (!useRealDeepSeek) mockDeepSeek = await startMockDeepSeek();
    const env = {
      ...process.env,
      COREPACK_ENABLE_PROJECT_SPEC: "0",
      DSH_HOME: dshHome,
      // DSH also loads Skills from ~/.agents/skills and prefers them over a plugin's. An author who
      // installed Oh Story for another agent would otherwise satisfy (or break) the catalog checks.
      DSH_AGENTS_HOME: join(temporaryRoot, "agents"),
      DSH_TELEMETRY_DISABLED: "1",
      DEEPSEEK_API_KEY: realApiKey ?? "oh-story-local-fixture",
      // DSH 0.1.7 talks to DeepSeek's Anthropic-compatible Messages root, not the API root.
      DEEPSEEK_BASE_URL: mockDeepSeek?.baseURL ?? "https://api.deepseek.com/anthropic"
    };
    run(process.execPath, [dshBin, "plugin", "--profile", "web", "add", archivePath], env);
    await isolateFirstUseWorkspace(dshHome, join(temporaryRoot, "documents"));
    const port = new URL(origin).port;
    child = spawn(process.execPath, [dshBin, "web", "--no-open", "--port", port], {
      cwd: repositoryRoot, env, stdio: ["ignore", "pipe", "pipe"]
    });
    child.stdout?.on("data", (chunk: Buffer) => logs.push(chunk.toString("utf8")));
    child.stderr?.on("data", (chunk: Buffer) => logs.push(chunk.toString("utf8")));
    const dshTokenUrl = await authorizeDsh(origin, logs);

    // A real first launch has no workspace or Session. Previously all browser
    // coverage started after fixture Sessions existed and missed this surface.
    firstRunBrowser = await chromium.launch({ channel: browserChannel, headless: true });
    const firstRunContext = await firstRunBrowser.newContext({ viewport: { width: 1_440, height: 900 } });
    const firstRunPage = await firstRunContext.newPage();
    const firstRunErrors: string[] = [];
    firstRunPage.on("pageerror", (error) => firstRunErrors.push(error.message));
    await firstRunPage.goto(dshTokenUrl, { waitUntil: "networkidle" });
    // The fresh Host always shows this notice, but its settings arrive after
    // the page loads. Wait for it instead of skipping a not-yet-mounted dialog.
    await firstRunPage.getByRole("button", { name: /^(?:Continue|继续)$/u }).click({ timeout: 20_000 });
    await firstRunPage.getByRole("dialog").waitFor({ state: "detached", timeout: 10_000 });
    const welcome = firstRunPage.getByRole("region", { name: "Oh Story 使用引导" });
    await welcome.waitFor({ state: "visible", timeout: 20_000 });
    const apiPrefix = "api/oh-story";
    const workbenchStylesheetHref = await firstRunPage.locator("link#oh-story-workbench-css").getAttribute("href");
    if (workbenchStylesheetHref === null || !workbenchStylesheetHref.includes(`${apiPrefix}/workbench.css`)) {
      throw new Error(`Expected static workbench stylesheet link (${apiPrefix}/workbench.css) in head, found: ${String(workbenchStylesheetHref)}`);
    }
    const stylesheetResponse = await dshFetch(`${origin}/${apiPrefix}/workbench.css`);
    if (!stylesheetResponse.ok || !(stylesheetResponse.headers.get("content-type") ?? "").includes("text/css")) {
      throw new Error(`Expected /${apiPrefix}/workbench.css to return text/css, got ${String(stylesheetResponse.status)} (${String(stylesheetResponse.headers.get("content-type"))}).`);
    }
    const welcomeText = await welcome.innerText();
    if (!welcomeText.includes("Oh Story 创作工作台") || !welcomeText.includes("Minimal") || welcomeText.includes("Oh Story 已加载")) {
      throw new Error(`First launch did not state the workbench and skill-preset boundary honestly: ${welcomeText}`);
    }
    await welcome.getByRole("button", { name: "关闭欢迎引导", exact: true }).waitFor({ state: "visible", timeout: 5_000 });
    // Check compact layout on a separate page so resizing does not switch the
    // desktop page's sidebar into a drawer while fixture Sessions arrive.
    const compactFirstRunPage = await firstRunPage.context().newPage();
    await compactFirstRunPage.setViewportSize({ width: 500, height: 900 });
    await compactFirstRunPage.goto(dshTokenUrl, { waitUntil: "networkidle" });
    const compactWelcome = compactFirstRunPage.getByRole("region", { name: "Oh Story 使用引导" });
    await compactWelcome.waitFor({ state: "visible", timeout: 20_000 });
    const bounds = await compactWelcome.boundingBox();
    if (bounds === null || bounds.width <= 0 || bounds.x < 0 || bounds.x + bounds.width > 500) {
      throw new Error("First-launch guide overflowed the compact viewport.");
    }
    await compactFirstRunPage.close();
    await welcome.waitFor({ state: "visible", timeout: 10_000 });


    const storyWorkspace = await rpc<{ readonly workspace: { readonly workspaceId: string; readonly title: string } }>(origin, "workspace/create", { request: { path: storyRoot } });
    const plainWorkspace = await rpc<{ readonly workspace: { readonly workspaceId: string; readonly title: string } }>(origin, "workspace/create", { request: { path: plainRoot } });
    const storySession = await rpc<{ readonly sessionId: string }>(origin, "session/create", { request: { workspaceId: storyWorkspace.workspace.workspaceId } });
    const plainSession = await rpc<{ readonly sessionId: string }>(origin, "session/create", { request: { workspaceId: plainWorkspace.workspace.workspaceId } });
    const catalog = await rpc<{ readonly skills: readonly { readonly name: string; readonly path?: string }[] }>(origin, "skills/list", { request: { sessionId: storySession.sessionId } });
    const ohStorySkills = catalog.skills.filter((skill) => skill.name === "story" || skill.name.startsWith("story-") || skill.name === "browser-cdp");
    const expectedManifest = JSON.parse(await readFile(join(repositoryRoot, "packages", "knowledge", "oh-story", "manifest.json"), "utf8")) as { readonly skills: readonly unknown[]; readonly roles?: readonly string[]; readonly bundleVersion?: unknown };
    const expectedOhStorySkills = expectedManifest.skills.length;
    if (ohStorySkills.length !== expectedOhStorySkills) throw new Error(`Expected ${String(expectedOhStorySkills)} Oh Story Skills, found ${String(ohStorySkills.length)}.`);
    // Names alone cannot tell the plugin's bridged Skills from same-named copies found elsewhere.
    const foreignSkills = [...ohStorySkills]
      .filter((skill) => !(skill.path ?? "").replaceAll("\\", "/").includes("/@oh-story/dsh/lib/"));
    if (foreignSkills.length > 0) {
      throw new Error(`Skills did not come from the installed plugin: ${JSON.stringify(foreignSkills.map((skill) => ({ name: skill.name, path: skill.path })))}`);
    }
    // The catalog paths point at the installed bundle on disk. Read the Roles
    // count and the bundle version from those installed files, never from a
    // repository copy, and assert them against the repository manifest.
    const installedSkillPath = (ohStorySkills.find((skill) => skill.path !== undefined)?.path ?? "").replaceAll("\\", "/");
    const bundleMarker = installedSkillPath.lastIndexOf("/oh-story/skills/");
    if (bundleMarker < 0) throw new Error(`Could not locate the installed oh-story bundle from a Skill path: ${installedSkillPath}`);
    const installedBundleRoot = installedSkillPath.slice(0, bundleMarker + "/oh-story".length);
    const installedManifest = JSON.parse(await readFile(join(installedBundleRoot, "manifest.json"), "utf8")) as { readonly bundleVersion?: unknown };
    const installedRoleFiles = await readdir(join(installedBundleRoot, "roles")).catch(() => {
      throw new Error(`Installed plugin exposes no roles directory at ${join(installedBundleRoot, "roles")}.`);
    });
    const installedRoles = installedRoleFiles.filter((entry) => entry.endsWith(".md")).sort();
    const expectedOhStoryRoles = expectedManifest.roles?.length;
    if (typeof expectedOhStoryRoles !== "number") throw new Error("Repository oh-story manifest is missing its roles list.");
    if (installedRoles.length !== expectedOhStoryRoles) {
      throw new Error(`Expected ${String(expectedOhStoryRoles)} installed oh-story Roles, found ${String(installedRoles.length)}: ${JSON.stringify(installedRoles)}`);
    }
    if (typeof expectedManifest.bundleVersion !== "string" || expectedManifest.bundleVersion.length === 0) {
      throw new Error("Repository oh-story manifest is missing bundleVersion.");
    }
    if (installedManifest.bundleVersion !== expectedManifest.bundleVersion) {
      throw new Error(`Installed bundleVersion ${String(installedManifest.bundleVersion)} does not match the repository manifest ${expectedManifest.bundleVersion}.`);
    }
    const storySessionTitle = `小说 · ${storyProjectName}`;
    const plainSessionTitle = "通用 · Plain Workspace";
    await prepareSession(origin, storySession.sessionId, storyPrompt, storySessionTitle);
    await prepareSession(origin, plainSession.sessionId, plainPrompt, plainSessionTitle);

    // Reuse the fixture Session to test the transition without reloading or
    // leaving extra workspaces and Sessions in the rest of the smoke run.
    try {
      await selectSession(firstRunPage, storyWorkspace.workspace.title, storySessionTitle);
    } catch (error) {
      throw new Error(`First-launch navigation failed: ${String(error)}\nBrowser errors: ${JSON.stringify(firstRunErrors)}\n${await firstRunPage.locator("body").ariaSnapshot()}`, { cause: error });
    }
    await firstRunPage.getByRole("tablist", { name: "创作工作台" }).waitFor({ state: "visible", timeout: 20_000 });
    await welcome.waitFor({ state: "detached", timeout: 10_000 });
    // DSH 0.1.7 opens a fresh home straight into a blank Session in its default workspace, so the
    // guide belongs to that blank state: it returns with that Session and retires once it starts.
    if (!useRealDeepSeek) {
      const profilePatchPath = join(dshHome, "profiles", "web", "cordis.patch.yml");
      // New Session may retain earlier blank Sessions. Bind the assertion to the
      // guide's currently selected conversation and its default-workspace directory.
      await firstRunPage.getByRole("treeitem").filter({ hasText: /^(?:Default workspace|默认工作区)/u }).first().hover();
      await firstRunPage.getByRole("button", { name: /^(?:New session in Default workspace|在“默认工作区”中新建会话)$/u }).click();
      await welcome.waitFor({ state: "visible", timeout: 10_000 });
      const selectedSessionId = await welcome.evaluate((guide) =>
        guide.closest("[data-conversation-content]")?.getAttribute("data-conversation-session"));
      const firstRunSessions = await rpc<{ readonly items: readonly { readonly sessionId: string; readonly blank: boolean; readonly cwd?: string }[] }>(origin, "session/list", { _request: {} });
      const selectedSession = firstRunSessions.items.find((item) => item.sessionId === selectedSessionId);
      const defaultWorkspacePath = await realpath(join(temporaryRoot, "documents", "deepseek-harness", "default-workspace"));
      if (selectedSession?.blank !== true || selectedSession.cwd === undefined || await realpath(selectedSession.cwd) !== defaultWorkspacePath) {
        throw new Error(`Expected the guide's selected blank Session in the default workspace: ${JSON.stringify({ selectedSessionId, selectedSession, defaultWorkspacePath })}`);
      }

      // Dismissing the welcome guide persists welcomeGuide: false to the profile patch,
      // keeps blank Sessions clean across reloads, and leaves creative project workbenches intact.
      await welcome.getByRole("button", { name: "关闭欢迎引导", exact: true }).click();
      await welcome.waitFor({ state: "detached", timeout: 10_000 });
      let disabledPatch = "";
      for (let attempt = 0; attempt < 50; attempt += 1) {
        disabledPatch = await readFile(profilePatchPath, "utf8").catch(() => "");
        if (/welcomeGuide:\s*false\b/u.test(disabledPatch)) break;
        await new Promise((resolve) => { setTimeout(resolve, 100); });
      }
      if (!/welcomeGuide:\s*false\b/u.test(disabledPatch)) {
        throw new Error(`Expected welcomeGuide: false in ${profilePatchPath}, found:\n${disabledPatch}`);
      }
      await firstRunPage.reload({ waitUntil: "networkidle" });
      await firstRunPage.locator("[data-conversation-content]").first().waitFor({ state: "visible", timeout: 20_000 });
      if (await welcome.count() !== 0) {
        throw new Error("Welcome guide reappeared on a blank Session after welcomeGuide was disabled and the page reloaded.");
      }
      await selectSession(firstRunPage, storyWorkspace.workspace.title, storySessionTitle);
      await firstRunPage.getByRole("tablist", { name: "创作工作台" }).waitFor({ state: "visible", timeout: 20_000 });

      // Re-enabling from Sidebar -> Plugins -> @oh-story/dsh updates the profile patch and restores blank-Session guidance.
      const openSidebar = firstRunPage.getByRole("button", { name: /^(?:Open sidebar|打开侧边栏)$/u }).first();
      if (await openSidebar.isVisible()) await openSidebar.click();
      await firstRunPage.getByRole("button", { name: /^(?:Plugins|插件)$/u }).first().click();
      const pluginCardButton = firstRunPage.locator('[data-plugin-package="@oh-story/dsh"] button').first();
      await pluginCardButton.waitFor({ state: "visible", timeout: 20_000 });
      await pluginCardButton.click();
      const welcomeSwitch = firstRunPage.locator('[data-plugin-detail="@oh-story/dsh"] [data-plugin-config]')
        .getByRole("switch", { name: "空白会话欢迎引导" });
      await welcomeSwitch.waitFor({ state: "visible", timeout: 10_000 });
      if (await welcomeSwitch.getAttribute("aria-checked") !== "false") {
        throw new Error("Expected @oh-story/dsh plugin config switch to reflect welcomeGuide: false.");
      }
      await welcomeSwitch.click();
      await firstRunPage.waitForFunction(
        () => document.querySelector('[data-plugin-detail="@oh-story/dsh"] [data-plugin-config] [role="switch"]:not([disabled])[aria-checked="true"]') !== null,
        undefined,
        { timeout: 10_000 }
      );
      const reenabledPatch = await readFile(profilePatchPath, "utf8");
      if (/welcomeGuide:\s*false\b/u.test(reenabledPatch)) {
        throw new Error(`Expected welcomeGuide to be re-enabled in ${profilePatchPath}, found:\n${reenabledPatch}`);
      }

      await firstRunPage.getByRole("treeitem").filter({ hasText: /^(?:Default workspace|默认工作区)/u }).first().hover();
      await firstRunPage.getByRole("button", { name: /^(?:New session in Default workspace|在“默认工作区”中新建会话)$/u }).click();
      await welcome.waitFor({ state: "visible", timeout: 10_000 });
      const reenabledSessionId = await welcome.evaluate((guide) =>
        guide.closest("[data-conversation-content]")?.getAttribute("data-conversation-session"));
      if (reenabledSessionId === null || reenabledSessionId === undefined) {
        throw new Error("Expected a data-conversation-session on the re-enabled blank Session.");
      }
      await prepareSession(origin, reenabledSessionId, "你好", "通用 · 首次启动");
      await welcome.waitFor({ state: "detached", timeout: 10_000 });
    }
    await selectSession(firstRunPage, storyWorkspace.workspace.title, storySessionTitle);
    if (firstRunErrors.length > 0) throw new Error(`First-launch browser errors: ${JSON.stringify(firstRunErrors)}`);
    await firstRunBrowser.close();
    firstRunBrowser = undefined;

    if (!useRealDeepSeek) {
      const previousEvents = await sessionEvents(origin, storySession.sessionId);
      const afterSeq = previousEvents.at(-1)?.seq ?? -1;
      await rpc(origin, "session/prompt", {
        request: {
          requestId: crypto.randomUUID(),
          sessionId: storySession.sessionId,
          mode: "queue",
          content: [{ type: "text", text: roleSmokePrompt }]
        }
      });
      const roleEvents = await waitForCompletedTurn(origin, storySession.sessionId, afterSeq);
      const roleCalls = roleEvents.filter((event) => event.type === "tool/call")
        .map((event) => event.data as { readonly callId?: string; readonly name?: string; readonly arguments?: unknown })
        .filter((call) => call.name === "oh_story_role");
      // Session format V4 (DSH 0.1.7) lifts a result into a `tool`-role message that names its
      // call directly; `isError` is present only when the call failed.
      const roleResult = roleEvents.filter((event) => event.type === "tool/result")
        .map((event) => (event.data as { readonly message?: { readonly toolCallId?: string; readonly isError?: boolean } }).message)
        .find((message) => message?.toolCallId !== undefined && message.toolCallId === roleCalls[0]?.callId);
      let roleArguments: unknown;
      try {
        const value = roleCalls[0]?.arguments;
        roleArguments = typeof value === "string" ? JSON.parse(value) as unknown : value;
      } catch { roleArguments = undefined; }
      const roleTrace = mockDeepSeek?.requests.filter((kind) => kind.startsWith("role-")) ?? [];
      const serializedRoleEvents = JSON.stringify(roleEvents);
      if (roleCalls.length !== 1
        || (roleArguments as { readonly role?: unknown } | undefined)?.role !== "narrative-writer"
        || (roleArguments as { readonly prompt?: unknown } | undefined)?.prompt !== roleChildPrompt
        || roleResult === undefined
        || roleResult.isError === true
        || !serializedRoleEvents.includes(roleChildReply)
        || !serializedRoleEvents.includes(roleParentReply)
        || JSON.stringify(roleTrace) !== JSON.stringify(["role-parent-start", "role-child-reference-start", "role-child-reference-resume", "role-parent-resume"])) {
        throw new Error(`Packaged oh_story_role contract failed: ${JSON.stringify({ roleCalls, roleArguments, roleResult, roleTrace, eventTypes: roleEvents.map((event) => event.type), hasChildReply: serializedRoleEvents.includes(roleChildReply), hasParentReply: serializedRoleEvents.includes(roleParentReply) })}`);
      }

    }

    // Safety-boundary ledger: every /api/oh-story/* boundary the run exercises
    // registers its name here; the summary reports the ledger and the expected
    // set below makes a dropped check fail the run instead of the summary.
    const expectedApiBoundaryChecks = [
      "workspace-route-creative-project",
      "workspace-route-plain-no-creative-project",
      "media-path-escape-403",
      "file-path-escape-rejected",
      "tracking-invalid-json-degrades-metadata",
      "unauthenticated-request-401",
      "authenticated-same-origin-200",
      "untrusted-request-fence-403"
    ] as const;
    const apiBoundaryChecks: string[] = [];
    const noteApiBoundaryCheck = (name: (typeof expectedApiBoundaryChecks)[number]): void => { apiBoundaryChecks.push(name); };
    const storyWorkspaceResponse = await dshFetch(`${origin}/api/oh-story/workspace?sessionId=${encodeURIComponent(storySession.sessionId)}`);
    const storyWorkspacePayload = await storyWorkspaceResponse.json() as {
      readonly cwd?: string;
      readonly files?: readonly { readonly path: string }[];
    };
    if (!storyWorkspaceResponse.ok || storyWorkspacePayload.cwd !== await realpath(storyRoot)
      || !storyWorkspacePayload.files?.some((file) => file.path.startsWith("chapters/"))) {
      throw new Error(`Story Session workspace route failed: ${JSON.stringify(storyWorkspacePayload)}`);
    }
    noteApiBoundaryCheck("workspace-route-creative-project");
    const plainWorkspaceResponse = await dshFetch(`${origin}/api/oh-story/workspace?sessionId=${encodeURIComponent(plainSession.sessionId)}`);
    const plainWorkspacePayload = await plainWorkspaceResponse.json() as {
      readonly files?: readonly unknown[];
    };
    if (!plainWorkspaceResponse.ok || plainWorkspacePayload.files?.length !== 0) {
      throw new Error(`Plain workspace was not reported free of creative projects: ${JSON.stringify(plainWorkspacePayload)}`);
    }
    noteApiBoundaryCheck("workspace-route-plain-no-creative-project");
    const escapedMedia = await dshFetch(`${origin}/api/oh-story/media?sessionId=${encodeURIComponent(storySession.sessionId)}&path=${encodeURIComponent("../secret.png")}`);
    if (escapedMedia.status !== 403) throw new Error(`Media route allowed path traversal: ${String(escapedMedia.status)}.`);
    noteApiBoundaryCheck("media-path-escape-403");
    const escaped = await dshFetch(`${origin}/api/oh-story/file?sessionId=${encodeURIComponent(storySession.sessionId)}&path=${encodeURIComponent("../package.json")}`);
    if (escaped.ok) throw new Error("Workspace route allowed path traversal.");
    noteApiBoundaryCheck("file-path-escape-rejected");
    const chapterPath = "chapters/第001章_军宣新星.md";
    const chapterUrl = `${origin}/api/oh-story/file?sessionId=${encodeURIComponent(storySession.sessionId)}&path=${encodeURIComponent(chapterPath)}`;
    const chapterResponse = await dshFetch(chapterUrl);
    const chapter = await chapterResponse.json() as { readonly content?: string; readonly version?: string };
    if (!chapterResponse.ok || chapter.content === undefined || chapter.version === undefined) {
      throw new Error(`Workspace file version was unavailable: ${JSON.stringify(chapter)}`);
    }
    const staleWrite = await dshFetch(chapterUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: chapter.content, baseVersion: "stale-version" })
    });
    if (staleWrite.status !== 412) throw new Error(`Workspace route accepted a stale write: ${String(staleWrite.status)}.`);
    const unchangedWrite = await dshFetch(chapterUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: chapter.content, baseVersion: chapter.version })
    });
    const unchanged = await unchangedWrite.json() as { readonly version?: string };
    if (!unchangedWrite.ok || unchanged.version === undefined) {
      throw new Error(`Workspace optimistic save failed: ${JSON.stringify(unchanged)}`);
    }
    const candidates = Array.from({ length: 20 }, (_, index) => `${chapter.content}\n<!-- atomic-${String(index)} -->\n`);
    const concurrent = await Promise.all(candidates.map((content) => dshFetch(chapterUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content, baseVersion: unchanged.version })
    })));
    const winnerCount = concurrent.filter((response) => response.ok).length;
    const staleCount = concurrent.filter((response) => response.status === 412).length;
    if (winnerCount !== 1 || staleCount !== candidates.length - 1) {
      throw new Error(`Workspace CAS was not atomic: ${JSON.stringify(concurrent.map((response) => response.status))}`);
    }
    const afterRaceResponse = await dshFetch(chapterUrl);
    const afterRace = await afterRaceResponse.json() as { readonly content?: string; readonly version?: string };
    if (!afterRaceResponse.ok || afterRace.content === undefined || afterRace.version === undefined || !candidates.includes(afterRace.content)) {
      throw new Error(`Workspace CAS winner was not authoritative: ${JSON.stringify(afterRace)}`);
    }
    const restoreChapter = await dshFetch(chapterUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: chapter.content, baseVersion: afterRace.version })
    });
    if (!restoreChapter.ok) throw new Error(`Workspace CAS fixture restore failed: ${String(restoreChapter.status)}.`);

    const trackingPath = "tracking/_tracking-state.json";
    const trackingUrl = `${origin}/api/oh-story/file?sessionId=${encodeURIComponent(storySession.sessionId)}&path=${encodeURIComponent(trackingPath)}`;
    const trackingResponse = await dshFetch(trackingUrl);
    const tracking = await trackingResponse.json() as { readonly content?: string; readonly version?: string };
    if (!trackingResponse.ok || tracking.content === undefined || tracking.version === undefined) throw new Error("Tracking fixture was unavailable.");
    const invalidTrackingResponse = await dshFetch(trackingUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: "{ invalid", baseVersion: tracking.version })
    });
    const invalidTracking = await invalidTrackingResponse.json() as { readonly version?: string };
    if (!invalidTrackingResponse.ok || invalidTracking.version === undefined) throw new Error("Could not stage invalid tracking JSON.");
    const degradedWorkspaceResponse = await dshFetch(`${origin}/api/oh-story/workspace?sessionId=${encodeURIComponent(storySession.sessionId)}`);
    const degradedWorkspace = await degradedWorkspaceResponse.json() as { readonly files?: readonly unknown[]; readonly metadataErrors?: readonly string[] };
    if (!degradedWorkspaceResponse.ok || degradedWorkspace.files === undefined
      || !degradedWorkspace.metadataErrors?.some((message) => message.includes(trackingPath))) {
      throw new Error(`Invalid metadata still broke the workspace: ${JSON.stringify(degradedWorkspace)}`);
    }
    noteApiBoundaryCheck("tracking-invalid-json-degrades-metadata");
    const restoreTracking = await dshFetch(trackingUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: tracking.content, baseVersion: invalidTracking.version })
    });
    if (!restoreTracking.ok) throw new Error(`Tracking fixture restore failed: ${String(restoreTracking.status)}.`);
    // Unauthenticated requests are rejected by DSH's connection admission gate (401),
    // while authenticated requests still enforce the Host/Origin/Fetch-Metadata fence (403).
    // These go over node:http because fetch refuses to forge a Host header.
    const unauthenticated = await rawStatus(chapterUrl, { "sec-fetch-site": "same-origin" });
    if (unauthenticated !== 401) throw new Error(`Workspace route admitted an unauthenticated request: ${String(unauthenticated)}.`);
    noteApiBoundaryCheck("unauthenticated-request-401");
    const authCookie = dshAuthCookieHeader();
    const trusted = await rawStatus(chapterUrl, { cookie: authCookie, "sec-fetch-site": "same-origin" });
    if (trusted !== 200) throw new Error(`Workspace route rejected an authenticated same-origin request: ${String(trusted)}.`);
    noteApiBoundaryCheck("authenticated-same-origin-200");
    for (const [label, headers] of [
      ["rebound Host", { host: "attacker.example" }],
      ["cross-site marker", { "sec-fetch-site": "cross-site" }],
      ["foreign Origin", { origin: "http://attacker.example" }],
      ["opaque Origin", { origin: "null" }]
    ] as const) {
      const status = await rawStatus(chapterUrl, { cookie: authCookie, ...headers });
      if (status !== 403) {
        throw new Error(`Workspace route served an untrusted request (${label}): ${String(status)}.`);
      }
    }
    noteApiBoundaryCheck("untrusted-request-fence-403");
    for (const name of expectedApiBoundaryChecks) {
      if (!apiBoundaryChecks.includes(name)) throw new Error(`API boundary check was not exercised: ${name}`);
    }

    // DSH preloads browser modules through combined `plugins/??a,b` URLs, so the plugin's own
    // registration is sliced back out of a shared response. 0.1.7 splits the preload into several
    // relative URLs by phase; take the one that carries the plugin.
    const index = await (await dshFetch(origin)).text();
    const preloadPath = [...index.matchAll(/\/?plugins\/\?\?[^"'\s]+/gu)]
      .map((match) => match[0].replaceAll("&amp;", "&"))
      .find((path) => path.includes("@oh-story/dsh/client.js"));
    if (preloadPath === undefined) throw new Error("DSH did not publish the Oh Story Browser module.");
    const bundle = await (await dshFetch(new URL(preloadPath, `${origin}/`))).text();
    // Registrations appear both minified and pretty-printed in the combined bundle, so the
    // module boundaries have to tolerate the whitespace. Anchoring on the minified form only
    // silently ran the slice past the plugin and into whichever DSH module followed it.
    // DSH 0.2.2-rc.2 writes its own module ids as template literals (`id:\`...\``).
    const registration = /window\.__ModuleLoader__\.load\(\{\s*id:\s*(?<quote>["`])(?<id>[^"`]+)\k<quote>/gu;
    const registrations = [...bundle.matchAll(registration)];
    const startIndex = registrations.findIndex((match) => match.groups?.id === "@oh-story/dsh");
    if (startIndex < 0) throw new Error("DSH did not serve the Oh Story Browser module.");
    const start = registrations[startIndex]!.index;
    const client = bundle.slice(start, registrations[startIndex + 1]?.index);
    for (const slot of ["shell.overlay", "tool.call.toolview"]) {
      if (!client.includes(slot)) throw new Error(`Browser module is missing official slot ${slot}.`);
    }
    for (const forbidden of ["conversation.session.header.actions", "EventSource", "FakeRuntimeAdapter"]) {
      if (client.includes(forbidden)) throw new Error(`Browser module still contains legacy surface ${forbidden}.`);
    }

    if (process.env.OH_STORY_EXTERNAL_CAPTURE === "1") {
      process.stdout.write(`OH_STORY_CAPTURE_READY ${JSON.stringify({ origin, dshTokenUrl, storyWorkspaceTitle: storyWorkspace.workspace.title, storySessionTitle })}\n`);
      await new Promise<void>((accept) => {
        const stop = () => { accept(); };
        process.once("SIGINT", stop);
        process.once("SIGTERM", stop);
      });
    } else {
      const browser = await chromium.launch({ channel: browserChannel, headless: true });
      try {
      const page = await browser.newPage({ viewport: { width: 1_440, height: 900 } });
      const pageErrors: string[] = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));
      await page.goto(dshTokenUrl, { waitUntil: "networkidle" });
      for (const name of [/^(?:Continue|继续)$/u, /^(?:Configure later|稍后配置)$/u]) {
        const button = page.getByRole("button", { name });
        try {
          await button.waitFor({ state: "visible", timeout: 10_000 });
          await button.click();
        } catch { /* the step may already be persisted */ }
      }
      await page.locator('[class*="onboardingOverlay"]').waitFor({ state: "detached", timeout: 10_000 }).catch(() => undefined);
      await selectSession(page, storyWorkspace.workspace.title, storySessionTitle);
      const blankSession = page.getByRole("button", { name: /^(?:New session|新建会话)$/u }).filter({ visible: true }).first();
      try { await blankSession.waitFor({ state: "visible", timeout: 10_000 }); }
      catch (error) {
        const buttons = await page.getByRole("button").allTextContents();
        const body = (await page.locator("body").innerText()).slice(0, 4_000);
        throw new Error(`New Session action was not visible; buttons=${JSON.stringify(buttons)}; pageErrors=${JSON.stringify(pageErrors)}; body=${JSON.stringify(body)}`, { cause: error });
      }
      await blankSession.click();
      await page.getByRole("treeitem", { selected: true }).filter({ hasText: /^(?:New Session|新会话)$/iu })
        .waitFor({ state: "visible", timeout: 10_000 });
      await page.getByRole("navigation", { name: "小说项目文件" }).waitFor({ state: "visible", timeout: 20_000 });
      if (await page.locator(".oh-story-split-surface").count() !== 1) {
        throw new Error("Blank DSH Session did not mount the three-column workbench.");
      }
      if (await page.getByRole("region", { name: "Oh Story 使用引导" }).count() !== 0) {
        throw new Error("First-launch guide remained after entering a Session.");
      }

      // DSH is used for far more than creation, so an installed plugin may not
      // claim every conversation: a workspace with no creative project keeps the
      // official layout, the workbench arrives with the first creative file, and
      // the creator can hand the layout back at any time (#29).
      const layoutScroller = page.locator("[data-conversation-scroll]");
      const layoutChat = page.locator('[data-slot="conversation.session"] > :not(.oh-story-split-surface)').first();
      const chatWidth = async (): Promise<number> => {
        const box = await layoutChat.boundingBox();
        if (box === null) throw new Error("The official Chat column was not measurable.");
        return box.width;
      };
      await selectSession(page, plainWorkspace.workspace.title, plainSessionTitle);
      await page.getByText(plainPrompt, { exact: true }).waitFor({ state: "visible", timeout: 20_000 });
      const plainChatWidth = await chatWidth();
      if (await page.locator(".oh-story-split-surface").count() !== 0
        || await page.getByRole("button", { name: "打开创作工作台" }).count() !== 0
        || await layoutScroller.getAttribute("data-oh-story-layout") !== null) {
        throw new Error("A workspace without creative projects still lost its official conversation layout.");
      }

      const beforePlainWrite = (await sessionEvents(origin, plainSession.sessionId)).at(-1)?.seq ?? -1;
      const plainWriteRequest = rpc(origin, "session/prompt", {
        request: {
          requestId: crypto.randomUUID(),
          sessionId: plainSession.sessionId,
          mode: "queue",
          content: [{ type: "text", text: plainWritePrompt }]
        }
      });
      const plainApproval = page.getByRole("button", { name: /^(?:Allow once|允许一次)$/u });
      try {
        await plainApproval.waitFor({ state: "visible", timeout: 8_000 });
        await plainApproval.click();
      } catch { /* workspace writes may already be allowed by the active preset */ }
      await plainWriteRequest;
      await waitForCompletedTurn(origin, plainSession.sessionId, beforePlainWrite);
      await page.getByRole("navigation", { name: "小说项目文件" }).waitFor({ state: "visible", timeout: 20_000 });
      const workbenchChatWidth = await chatWidth();
      if (await layoutScroller.getAttribute("data-oh-story-layout") !== "wide"
        || plainChatWidth < workbenchChatWidth + 200) {
        throw new Error(`The first creative file did not hand the layout to the workbench: ${JSON.stringify({ plainChatWidth, workbenchChatWidth })}`);
      }
      await assertChatAnchorContract(page, layoutChat, layoutScroller, page.locator("[data-composer-seat]"), "wide");

      const collapseWorkbench = page.getByRole("button", { name: "收起创作工作台" }).first();
      await collapseWorkbench.click();
      const workbenchLauncher = page.getByRole("button", { name: "打开创作工作台" });
      await workbenchLauncher.waitFor({ state: "visible", timeout: 10_000 });
      await page.locator(".oh-story-tree").waitFor({ state: "detached", timeout: 10_000 });
      const collapsedChatWidth = await chatWidth();
      const [launcherBox, launcherScroller] = await Promise.all([workbenchLauncher.boundingBox(), layoutScroller.boundingBox()]);
      if (await layoutScroller.getAttribute("data-oh-story-layout") !== null
        || collapsedChatWidth < workbenchChatWidth + 200
        || launcherBox === null || launcherScroller === null
        || launcherBox.x < launcherScroller.x - 1
        || launcherBox.x + launcherBox.width > launcherScroller.x + launcherScroller.width + 1
        || launcherBox.y < launcherScroller.y - 1
        || launcherBox.y + launcherBox.height > launcherScroller.y + launcherScroller.height + 1) {
        throw new Error(`Collapsing the workbench did not restore the official conversation: ${JSON.stringify({ collapsedChatWidth, workbenchChatWidth, launcherBox, launcherScroller })}`);
      }

      // The Session Store is not persisted, so the choice has to survive on its own:
      // a new Session in the same workspace must open collapsed.
      const plainBlankSession = page.getByRole("button", { name: /^(?:New session|新建会话)$/u }).filter({ visible: true }).first();
      await plainBlankSession.waitFor({ state: "visible", timeout: 10_000 });
      await plainBlankSession.click();
      await page.getByRole("treeitem", { selected: true }).filter({ hasText: /^(?:New Session|新会话)$/iu })
        .waitFor({ state: "visible", timeout: 10_000 });
      await workbenchLauncher.waitFor({ state: "visible", timeout: 10_000 });
      if (await page.locator(".oh-story-tree").count() !== 0
        || await layoutScroller.getAttribute("data-oh-story-layout") !== null) {
        throw new Error("A collapsed workbench reopened itself in a new Session of the same workspace.");
      }
      await workbenchLauncher.click();
      await page.getByRole("navigation", { name: "小说项目文件" }).waitFor({ state: "visible", timeout: 10_000 });
      if (await layoutScroller.getAttribute("data-oh-story-layout") !== "wide") {
        throw new Error("The launcher did not hand the layout back to the workbench.");
      }

      await selectSession(page, storyWorkspace.workspace.title, storySessionTitle);
      const storyTree = page.getByRole("navigation", { name: "小说项目文件" });
      try { await storyTree.waitFor({ state: "visible", timeout: 20_000 }); }
      catch (error) {
        const tabs = await page.getByRole("tab").allTextContents();
        const body = (await page.locator("body").innerText()).slice(0, 4_000);
        throw new Error(`Three-column story surface was not visible; tabs=${JSON.stringify(tabs)}; pageErrors=${JSON.stringify(pageErrors)}; body=${JSON.stringify(body)}`, { cause: error });
      }
      const storyKind = page.locator(".oh-story-kind");
      await storyKind.waitFor({ state: "visible", timeout: 10_000 });
      const storyWorkbenchTabs = page.getByRole("tablist", { name: "创作工作台" });
      await storyWorkbenchTabs.waitFor({ state: "visible", timeout: 10_000 });
      if (await storyKind.textContent() !== "小说"
        || JSON.stringify(await storyWorkbenchTabs.getByRole("tab").allTextContents()) !== JSON.stringify(["小说"])) {
        throw new Error("Story workspace did not expose exactly the oh-story workbench.");
      }
      if (await page.getByRole("button", { name: "刷新项目文件", exact: true }).count() !== 1) {
        throw new Error("The workspace refresh control has no descriptive accessible name.");
      }
      try { await page.getByText(storyPrompt, { exact: true }).waitFor({ state: "visible", timeout: 20_000 }); }
      catch (error) {
        const selectedRows = await page.getByRole("treeitem", { selected: true }).allTextContents();
        const body = (await page.locator("body").innerText()).slice(0, 4_000);
        const history = await sessionEvents(origin, storySession.sessionId);
        throw new Error(`Story Session selection did not render its Chat; selected=${JSON.stringify(selectedRows)}; url=${page.url()}; historyTail=${JSON.stringify(history.slice(-8).map((event) => event.type))}; body=${JSON.stringify(body)}`, { cause: error });
      }
      if (!useRealDeepSeek) await page.getByText(`已读取《${storyProjectName}》工程。`, { exact: false }).waitFor({ state: "visible", timeout: 10_000 });
      if (await page.getByText("This turn failed", { exact: false }).isVisible()) throw new Error("Story Chat contains a failed turn.");

      if (!useRealDeepSeek) {
        const mutationPrompt = rpc(origin, "session/prompt", {
          request: {
            requestId: crypto.randomUUID(),
            sessionId: storySession.sessionId,
            mode: "queue",
            content: [{ type: "text", text: agentMutationPrompt }]
          }
        });
        const streamedEditor = page.getByRole("textbox", { name: agentMutationPath });
        const streamedValues = new Set<string>();
        for (let sample = 0; sample < 120; sample += 1) {
          // Check-then-act: the editor can re-render between isVisible() and inputValue(), leaving
          // the resolved handle detached and the read blocked for the full default timeout. Bound
          // the read and skip the sample instead of failing the whole run on a transient rerender.
          if (await streamedEditor.isVisible()) {
            try { streamedValues.add(await streamedEditor.inputValue({ timeout: 2_000 })); }
            catch { /* sampled mid-rerender; the next iteration picks the value up */ }
          }
          if (streamedValues.size > 1 && await page.getByText(agentMutationReply, { exact: true }).isVisible()) break;
          await page.waitForTimeout(75);
        }
        await mutationPrompt;
        if (streamedValues.size === 0) {
          const history = await sessionEvents(origin, storySession.sessionId);
          const selected = await page.locator("button[data-file-path][aria-current='page']").getAttribute("data-file-path");
          const target = page.locator(`button[data-file-path=${JSON.stringify(agentMutationPath)}]`);
          const targetCurrent = await target.count() === 0 ? null : await target.getAttribute("aria-current");
          throw new Error(`Agent write never reached the editor; selected=${JSON.stringify(selected)}; targetCurrent=${JSON.stringify(targetCurrent)}; tailEvents=${JSON.stringify(history.slice(-12).map((event) => event.type))}`);
        }
        const approval = page.getByRole("button", { name: /^(?:Allow once|允许一次)$/u });
        try {
          await approval.waitFor({ state: "visible", timeout: 3_000 });
          await approval.click();
        } catch { /* workspace writes may already be allowed by the active preset */ }
        await page.getByText(agentMutationReply, { exact: true }).waitFor({ state: "visible", timeout: 20_000 });
        await waitForCompletedTurn(origin, storySession.sessionId);
        const agentFileUrl = `${origin}/api/oh-story/file?sessionId=${encodeURIComponent(storySession.sessionId)}&path=${encodeURIComponent(agentMutationPath)}`;
        const agentFileResponse = await dshFetch(agentFileUrl);
        const agentFile = await agentFileResponse.json() as { readonly content?: string };
        if (!agentFileResponse.ok || agentFile.content !== agentMutationContent) {
          throw new Error(`Real DSH Agent write was not authoritative on disk: ${JSON.stringify(agentFile)}`);
        }
        if (streamedValues.size < 2 || ![...streamedValues].some((value) => value.length > 0 && value.length < agentMutationContent.length)) {
          throw new Error(`Editor did not expose incremental Agent write content: ${JSON.stringify([...streamedValues].map((value) => value.length))}`);
        }
        const agentTreeFile = page.locator(`button[data-file-path=${JSON.stringify(agentMutationPath)}]`);
        await agentTreeFile.waitFor({ state: "visible", timeout: 10_000 });
        // The tree button becomes visible one render before follow-the-agent sets aria-current, so read
        // the attribute through an auto-retrying locator instead of a single racy getAttribute().
        try {
          await page.locator(`button[data-file-path=${JSON.stringify(agentMutationPath)}][aria-current="page"]`)
            .waitFor({ state: "visible", timeout: 10_000 });
        } catch {
          throw new Error("Agent write did not automatically select its file in the tree.");
        }
        await selectFile(page, chapterPath);
        const agentFolder = page.locator(".oh-story-file-folder > summary").filter({ hasText: /^characters\d+$/u }).first();
        await agentFolder.click();
        await page.waitForFunction((path) => {
          const button = document.querySelector(`button[data-file-path=${JSON.stringify(path)}]`);
          return button === null || !button.checkVisibility();
        }, agentMutationPath);
        const officialWriteFile = page.locator('[data-slot="conversation.session"] button').filter({ hasText: new RegExp(`^${agentMutationPath}$`, "u") }).first();
        // DSH 0.1.2 keeps off-screen Chat flow items at zero height, so bring the row in before reading it.
        await expandTurnProcesses(page);
        await officialWriteFile.waitFor({ state: "visible", timeout: 10_000 });
        await officialWriteFile.click();
        await agentTreeFile.waitFor({ state: "visible", timeout: 10_000 });
        if (await agentTreeFile.getAttribute("aria-current") !== "page") throw new Error("Official Chat tool file did not expand and locate the Agent-written file.");

        await selectFile(page, chapterPath);
        await page.getByRole("tab", { name: "源码", exact: true }).click();
        const protectedEditor = page.getByRole("textbox", { name: chapterPath });
        const protectedDraft = `${chapter.content}\n<!-- focused human draft -->\n`;
        await protectedEditor.fill(protectedDraft);
        await protectedEditor.focus();
        const repliesBefore = await page.getByText(agentMutationReply, { exact: true }).count();
        await rpc(origin, "session/prompt", {
          request: {
            requestId: crypto.randomUUID(),
            sessionId: storySession.sessionId,
            mode: "queue",
            content: [{ type: "text", text: agentMutationPrompt }]
          }
        });
        await page.waitForFunction((path) => document.querySelector(`button[data-file-path=${JSON.stringify(path)}][data-agent-target]`)?.checkVisibility() === true, agentMutationPath);
        const protectedSelected = page.locator(`button[data-file-path=${JSON.stringify(chapterPath)}]`);
        if (await protectedSelected.getAttribute("aria-current") !== "page" || !await protectedEditor.evaluate((element) => document.activeElement === element)) {
          throw new Error("Agent auto-follow interrupted a focused human draft.");
        }
        await protectedEditor.pressSequentially("继续输入");
        if (!await protectedEditor.inputValue().then((value) => value.endsWith("继续输入"))) {
          throw new Error("Typing after a concurrent Agent write did not stay in the human draft.");
        }
        const replyDeadline = Date.now() + 20_000;
        while (await page.getByText(agentMutationReply, { exact: true }).count() <= repliesBefore) {
          if (Date.now() >= replyDeadline) throw new Error("The concurrent Agent write did not settle.");
          await page.waitForTimeout(100);
        }
        const concurrentAgentFile = await (await dshFetch(agentFileUrl)).json() as { readonly content?: string };
        if (concurrentAgentFile.content !== agentMutationContent || !await protectedEditor.inputValue().then((value) => value.endsWith("继续输入"))) {
          throw new Error("Concurrent Agent and human edits did not remain isolated.");
        }

        await rm(join(storyRoot, agentMutationPath));
        await page.getByTitle("刷新").click();
        await agentTreeFile.waitFor({ state: "detached", timeout: 10_000 });
      }
      await prepareDemoSurface(page);
      const previewTab = page.getByRole("tab", { name: "预览" });
      await previewTab.waitFor({ state: "visible", timeout: 10_000 });
      if (await page.getByRole("button", { name: "已保存", exact: true }).count() !== 0) throw new Error("Editor header still renders a redundant saved button.");
      if (await page.locator(".oh-story-meta").count() !== 0) throw new Error("Workbench still renders the redundant project meta row.");
      await selectFile(page, chapterPath);
      await previewTab.click();
      await page.getByRole("article", { name: `${chapterPath} 渲染预览` }).waitFor({ state: "visible", timeout: 10_000 });
      await captureDemoFrame(page, "story", 1);
      const sourceTab = page.getByRole("tab", { name: "源码", exact: true });
      await previewTab.focus();
      await previewTab.press("End");
      await assertTabFocused(sourceTab, "Editor tabs did not support End-key navigation.");
      await sourceTab.press("Home");
      await assertTabFocused(previewTab, "Editor tabs did not support Home-key navigation.");
      await sourceTab.click();
      const chapterEditor = page.getByRole("textbox", { name: chapterPath });
      await chapterEditor.waitFor({ state: "visible", timeout: 10_000 });
      const editorPosition = await chapterEditor.evaluate((element) => {
        const textarea = element as HTMLTextAreaElement;
        textarea.focus();
        textarea.setSelectionRange(420, 438);
        textarea.scrollTop = 5_000;
        return { scrollTop: textarea.scrollTop, selectionStart: textarea.selectionStart, selectionEnd: textarea.selectionEnd };
      });
      await previewTab.click();
      await sourceTab.click();
      const restoredPosition = await chapterEditor.evaluate((element) => {
        const textarea = element as HTMLTextAreaElement;
        return {
          scrollTop: textarea.scrollTop,
          selectionStart: textarea.selectionStart,
          selectionEnd: textarea.selectionEnd
        };
      });
      if (Math.abs(restoredPosition.scrollTop - editorPosition.scrollTop) > 1
        || restoredPosition.selectionStart !== editorPosition.selectionStart
        || restoredPosition.selectionEnd !== editorPosition.selectionEnd) {
        throw new Error(`Editor preview/source toggle lost its position: ${JSON.stringify({ editorPosition, restoredPosition })}`);
      }
      const draftChapter = `${chapter.content}\n<!-- session draft smoke -->\n`;
      await chapterEditor.fill(draftChapter);
      await selectSession(page, plainWorkspace.workspace.title, plainSessionTitle);
      await selectSession(page, storyWorkspace.workspace.title, storySessionTitle);
      const restoredDraft = page.getByRole("textbox", { name: chapterPath });
      await restoredDraft.waitFor({ state: "visible", timeout: 10_000 });
      if (await restoredDraft.inputValue() !== draftChapter) {
        throw new Error("Switching DSH Sessions discarded the unsaved editor draft.");
      }
      const editedChapter = `${chapter.content}\n<!-- native DSH editor smoke -->\n`;
      await restoredDraft.fill(editedChapter);
      const saveButton = page.getByRole("button", { name: "保存", exact: true });
      const browserChapterUrl = `${origin}/${apiPrefix}/file?sessionId=${encodeURIComponent(storySession.sessionId)}&path=${encodeURIComponent(chapterPath)}`;
      const saveRequest = page.waitForResponse((response) => (
        response.request().method() === "POST"
        && response.url() === browserChapterUrl
      ));
      await saveButton.click();
      const browserSaveResponse = await saveRequest;
      if (!browserSaveResponse.ok()) {
        throw new Error(`Browser editor save returned HTTP ${String(browserSaveResponse.status())}.`);
      }
      await saveButton.waitFor({ state: "hidden", timeout: 10_000 });
      const savedResponse = await dshFetch(chapterUrl);
      const savedChapter = await savedResponse.json() as { readonly content?: string; readonly version?: string };
      if (!savedResponse.ok || savedChapter.content !== editedChapter || savedChapter.version === undefined) {
        throw new Error(`Browser editor did not save through the versioned route: ${JSON.stringify(savedChapter)}`);
      }
      const restoredResponse = await dshFetch(chapterUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: chapter.content, baseVersion: savedChapter.version })
      });
      if (!restoredResponse.ok) throw new Error(`Could not restore the editor smoke fixture: ${String(restoredResponse.status)}.`);

      await openGroup(page, "outline");
      await selectFile(page, "outline/chapter-001.md");
      await selectFile(page, chapterPath);
      await page.getByRole("tab", { name: "源码", exact: true }).click();
      const conflictEditor = page.getByRole("textbox", { name: chapterPath });
      await conflictEditor.waitFor({ state: "visible", timeout: 10_000 });
      if (await conflictEditor.inputValue() !== chapter.content) throw new Error("Editor did not reconcile the authoritative restored file.");
      await conflictEditor.fill(`${chapter.content}\n<!-- local conflict draft -->\n`);
      const conflictBaseResponse = await dshFetch(chapterUrl);
      const conflictBase = await conflictBaseResponse.json() as { readonly content?: string; readonly version?: string };
      if (!conflictBaseResponse.ok || conflictBase.content === undefined || conflictBase.version === undefined) throw new Error("Could not prepare browser conflict fixture.");
      const externalChapter = `${chapter.content}\n<!-- external conflict edit -->\n`;
      const externalResponse = await dshFetch(chapterUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: externalChapter, baseVersion: conflictBase.version })
      });
      const external = await externalResponse.json() as { readonly version?: string };
      if (!externalResponse.ok || external.version === undefined) throw new Error("Could not stage the external browser conflict.");
      await page.getByTitle("刷新").click();
      const conflictAlert = page.getByRole("alert").filter({ hasText: chapterPath });
      await conflictAlert.waitFor({ state: "visible", timeout: 10_000 });
      await selectFile(page, "outline/chapter-001.md");
      if (await page.getByRole("alert").count() !== 0) throw new Error("A file conflict leaked into a different editor tab.");
      await selectFile(page, chapterPath);
      await conflictAlert.waitFor({ state: "visible", timeout: 10_000 });
      await page.getByRole("button", { name: "载入磁盘版本", exact: true }).click();
      await page.getByRole("button", { name: "确认覆盖本地草稿", exact: true }).click();
      await page.getByRole("tab", { name: "源码", exact: true }).click();
      if (await page.getByRole("textbox", { name: chapterPath }).inputValue() !== externalChapter) {
        throw new Error("Conflict resolution did not load the authoritative disk version.");
      }
      const conflictRestore = await dshFetch(chapterUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: chapter.content, baseVersion: external.version })
      });
      if (!conflictRestore.ok) throw new Error("Could not restore the browser conflict fixture.");
      await previewTab.click();
      await openGroup(page, "outline");
      await selectFile(page, "outline/chapter-001.md");
      const outline = page.getByRole("article", { name: "outline/chapter-001.md 渲染预览" });
      await outline.waitFor({ state: "visible", timeout: 10_000 });
      if (await outline.locator("h1, h2, h3").count() === 0 || await outline.locator("li").count() === 0) throw new Error("Markdown preview did not render the real outline structure.");
      await captureDemoFrame(page, "story", 2);
      await openGroup(page, "settings");
      await openFolder(page, "characters");
      await selectFile(page, "settings/characters/江晨.md");
      await page.getByRole("article", { name: "settings/characters/江晨.md 渲染预览" }).waitFor({ state: "visible", timeout: 10_000 });
      await captureDemoFrame(page, "story", 3);
      await openGroup(page, "tracking");
      await selectFile(page, "tracking/_tracking-state.json");
      await page.getByRole("textbox", { name: "tracking/_tracking-state.json" }).waitFor({ state: "visible", timeout: 10_000 });
      await captureDemoFrame(page, "story", 4);

      // #112: the settings dialog is workspace UI preference, not deletion or a global Skill switch.
      await selectSession(page, plainWorkspace.workspace.title, plainSessionTitle);
      await page.setViewportSize({ width: 500, height: 900 });
      await page.waitForTimeout(150);
      const settingsButton = page.getByRole("button", { name: "工作台设置", exact: true });
      const settings = page.getByRole("dialog", { name: "工作台设置", exact: true });
      const visibleWorkbenchTabs = page.getByRole("tablist", { name: "创作工作台", exact: true });
      const settingsLauncher = page.getByRole("button", { name: "打开创作工作台", exact: true });
      await settingsButton.or(settingsLauncher).waitFor({ state: "visible", timeout: 10_000 });
      if (await settingsLauncher.isVisible()) await settingsLauncher.click();
      await settingsButton.click();
      await settings.waitFor({ state: "visible" });
      const onlyWorkbench = settings.getByRole("checkbox", { name: "小说", exact: true });
      if (!await onlyWorkbench.isDisabled() || !await onlyWorkbench.isChecked()) {
        throw new Error("Workbench settings allowed hiding the last tab.");
      }
      if (!await settings.getByRole("button", { name: "显示全部", exact: true }).isDisabled()) {
        throw new Error("Workbench settings offered restoring tabs while every tab is visible.");
      }
      const settingsBox = await settings.boundingBox();
      if (settingsBox === null || settingsBox.x < 0 || settingsBox.x + settingsBox.width > 500) {
        throw new Error(`Workbench settings escaped the compact viewport: ${JSON.stringify(settingsBox)}`);
      }
      await settings.press("Escape");
      await settings.waitFor({ state: "detached" });
      await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "工作台设置");
      if (JSON.stringify(await visibleWorkbenchTabs.getByRole("tab").allTextContents()) !== JSON.stringify(["小说"])) {
        throw new Error("The oh-story workbench did not expose exactly one tab.");
      }
      await page.setViewportSize({ width: 1_440, height: 900 });
      if (pageErrors.length > 0) throw new Error(`Browser module raised errors: ${pageErrors.join("; ")}`);
      } finally {
        await browser.close();
      }
    }

    process.stdout.write(`${JSON.stringify({
      ok: true,
      dshVersion,
      bundleVersion: installedManifest.bundleVersion,
      architecture: "pure-plugin",
      sessionApi: true,
      skills: ohStorySkills.length,
      roles: installedRoles.length,
      provider: useRealDeepSeek ? "deepseek-official" : "local-fixture",
      fixtures: [storyProjectName],
      uiSlots: ["conversation.hero.frame", "shell.overlay", "plugins.bundle.config", "tool.call.toolview"],
      workbenchGate: "creative-project-only",
      workbenchCollapse: "per-workspace",
      workbenchTabs: "single-oh-story-workbench",
      threeColumn: true,
      agentWriteStreaming: !useRealDeepSeek,
      roleToolE2e: !useRealDeepSeek,
      apiBoundaryChecks: { count: apiBoundaryChecks.length, names: apiBoundaryChecks },
      atomicCasWriters: candidates.length,
      compactViewport: 500
    })}\n`);
  } catch (error) {
    const apiKey = process.env.DEEPSEEK_API_KEY;
    const redact = (value: string): string => apiKey === undefined ? value : value.replaceAll(apiKey, "[REDACTED]");
    // eslint-disable-next-line preserve-caught-error -- The original cause may contain credentials; retain only redacted diagnostics.
    throw new Error(`${redact(error instanceof Error ? error.stack ?? String(error) : String(error))}\nMock requests: ${JSON.stringify(mockDeepSeek?.requests ?? [])}\nDSH logs:\n${redact(logs.join("").slice(-16_000))}`);
  } finally {
    if (firstRunBrowser !== undefined) await firstRunBrowser.close();
    if (child !== undefined) await stopDshProcess(child);
    if (mockDeepSeek !== undefined) await closeServer(mockDeepSeek.server);
    await rm(temporaryRoot, { recursive: true, force: true });
  }
}

await main();
