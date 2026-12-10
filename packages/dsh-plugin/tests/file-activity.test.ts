import type { ChatSnapshot } from "@deepseek-ai/dsh-client-ui-chat/client";
import type { ConversationTimelineSnapshot, RunningToolCall } from "@deepseek-ai/dsh-client-ui-conversation/client";
import { describe, expect, it } from "vitest";
import { PartialArguments } from "@deepseek-ai/dsh-util-values";
import {
  adjacentStoryChapters,
  creativeRelativePath,
  fileActivityLabel,
  fileMutations,
  filePreviewKind,
  jsonStringPrefix,
  latestSettledMutation,
  latestSettledMutationTurn,
  mutatingCallIds,
  openTurn,
  preferredWorkbenchFile,
  previewMutation,
  sameUndispatchedCalls,
  streamingAssistant,
  undispatchedCalls,
  workbenchModeForPath
} from "../src/client/file-activity.js";

describe("official DSH file activity", () => {
  it("reads a tool-only Assistant from official Step location data", () => {
    const assistant = {
      status: "running" as const,
      turn: 2,
      step: 1,
      time: 1,
      blocks: [{ kind: "tool-call" as const, callId: "write-hidden", name: "write", argsRaw: "{}" }]
    };
    const timeline = {
      turnOrder: [2],
      turns: new Map([[2, {
        turn: 2,
        status: "open",
        start: undefined,
        end: undefined,
        data: { get: () => undefined },
        steps: [{
          turn: 2,
          step: 1,
          status: "open",
          start: undefined,
          end: undefined,
          data: { get: () => assistant }
        }]
      }]])
    } as unknown as ConversationTimelineSnapshot;

    expect(streamingAssistant(timeline)).toBe(assistant);
  });

  it("decodes a still-streaming JSON string prefix", () => {
    expect(jsonStringPrefix('{"file_path":"正文/第011章.md","content":"雨声\\n越来', "content"))
      .toEqual({ value: "雨声\n越来", complete: false });
    expect(jsonStringPrefix('{"content":"雨声\\n越来。"}', "content"))
      .toEqual({ value: "雨声\n越来。", complete: true });
  });

  it("projects a streaming write call before tool execution starts", () => {
    const activity = fileMutations([], {
      turn: 1,
      step: 1,
      blocks: [{
        kind: "tool-call",
        callId: "write-1",
        name: "write",
        argsRaw: '{"file_path":"正文/第011章.md","content":"第一行\\n第二'
      }]
    }).at(-1);
    expect(activity).toMatchObject({
      callId: "write-1",
      stage: "streaming",
      path: "正文/第011章.md",
      operation: "replace-file",
      newText: "第一行\n第二"
    });
    expect(previewMutation(activity!, "旧正文")).toBe("第一行\n第二");
  });

  it("uses the executing DSH call and previews targeted edits", () => {
    const running = [{
      phase: "start",
      args: PartialArguments.EMPTY,

      callId: "edit-1",
      name: "edit",
      argsRaw: '{"file_path":"正文/第002章.md","old_string":"旧句","new_string":"新句正在生成',
      turn: 1,
      step: 1,
      time: 1,
      subCalls: []
    }] as RunningToolCall[];
    const activity = fileMutations(running).at(-1);
    expect(activity).toMatchObject({ stage: "running", oldText: "旧句", newText: "新句正在生成" });
    expect(previewMutation(activity!, "开头。旧句。结尾。")).toBe("开头。新句正在生成。结尾。");
  });

  it("walks nested calls and preserves concurrent mutations", () => {
    const child = (callId: string, path: string): RunningToolCall => ({
      phase: "start",
      args: PartialArguments.EMPTY,
      callId,
      name: "write",
      argsRaw: JSON.stringify({ file_path: path, content: callId }),
      turn: 1,
      step: 1,
      time: 1,
      subCalls: []
    });
    const running: RunningToolCall[] = [{
      phase: "start",
      args: PartialArguments.EMPTY,

      callId: "code-1",
      name: "run_code",
      argsRaw: "{}",
      turn: 1,
      step: 1,
      time: 1,
      subCalls: [child("write-a", "正文/A.md"), child("write-b", "正文/B.md")]
    }];
    expect(fileMutations(running).map((value) => value.path)).toEqual(["正文/A.md", "正文/B.md"]);
    expect([...mutatingCallIds(running)]).toEqual(["code-1", "write-a", "write-b"]);
  });

  it("waits for a preparing DSH call to receive its arguments", () => {
    const preparing: RunningToolCall[] = [{ phase: "preparing", args: PartialArguments.EMPTY, callId: "write-next", name: "write", turn: 1, step: 1, time: 1, subCalls: [] }];
    expect(fileMutations(preparing)).toEqual([]);
    expect([...mutatingCallIds(preparing)]).toEqual(["write-next"]);
  });

  it("follows alpha preparing arguments as their view grows in place", () => {
    const args = new PartialArguments();
    args.append('{"file_path":"正文/新章.md","content":"雨声');
    const call: RunningToolCall = { phase: "preparing", args, callId: "alpha-write", name: "write", turn: 1, step: 1, time: 1, subCalls: [] };
    expect(fileMutations([call]).at(-1)).toMatchObject({ stage: "streaming", path: "正文/新章.md", newText: "雨声" });
    args.append('越来越近"}');
    expect(args.refresh()).toBe(true);
    expect(fileMutations([call]).at(-1)?.newText).toBe("雨声越来越近");
  });

  it("does not apply an edit until its old-string argument is complete", () => {
    const args = new PartialArguments();
    args.append('{"file_path":"正文/新章.md","new_string":"新句","old_string":"旧');
    const call: RunningToolCall = { phase: "preparing", args, callId: "alpha-edit", name: "edit", turn: 1, step: 1, time: 1, subCalls: [] };
    expect(previewMutation(fileMutations([call])[0]!, "旧句")).toBeUndefined();
    args.append('句"}');
    expect(previewMutation(fileMutations([call])[0]!, "旧句")).toBe("新句");
  });

  it("does not preview a deletion while str_replace arguments are still open", () => {
    const args = new PartialArguments();
    args.append('{"command":"str_replace","path":"正文/新章.md","old_str":"旧句"');
    const call: RunningToolCall = { phase: "preparing", args, callId: "alpha-replace", name: "str_replace_editor", turn: 1, step: 1, time: 1, subCalls: [] };
    expect(previewMutation(fileMutations([call])[0]!, "旧句")).toBeUndefined();
    args.append(',"new_str":"新');
    expect(previewMutation(fileMutations([call])[0]!, "旧句")).toBe("新");
    const deletion = { ...call, args: PartialArguments.fromText('{"command":"str_replace","path":"正文/新章.md","old_str":"旧句"}') };
    expect(previewMutation(fileMutations([deletion])[0]!, "旧句")).toBe("");
  });

  it("keeps a streamed write visible while DSH holds it before dispatch", () => {
    // DSH 0.1.7 hides a call between its finished step and the durable tool/call event
    // (pre-execute hooks, approval). Losing the activity there dropped the live preview and let
    // the workbench reset the selection before the file existed.
    const write = { kind: "tool-call" as const, callId: "write-held", name: "write", argsRaw: '{"file_path":"设定/角色/新人物.md","content":"完整内容"}' };
    const chat = (status: "running" | "settled", turnStatus: "open" | "closed" | "unknown", results: readonly string[] = []) => ({
      timeline: {
        turnOrder: [3],
        turns: new Map([[3, {
          turn: 3,
          status: turnStatus,
          steps: [{ turn: 3, step: 2, data: { get: () => ({ status, turn: 3, step: 2, time: 1, blocks: [write, { kind: "text", text: "写入" }] }) } }]
        }]])
      },
      legacy: { nodes: results.map((callId) => ({ kind: "tool-result", callId })) }
    }) as unknown as ChatSnapshot;

    const held = undispatchedCalls(chat("settled", "open"));
    expect(held).toEqual([{ callId: "write-held", name: "write", argsRaw: write.argsRaw }]);
    expect(fileMutations([], null, held).at(-1)).toMatchObject({ callId: "write-held", stage: "running", path: "设定/角色/新人物.md", newText: "完整内容" });
    // A preparing row DSH still lists adds nothing on its own and does not duplicate the held call.
    const preparing: RunningToolCall[] = [{ phase: "preparing", args: PartialArguments.EMPTY, callId: "write-held", name: "write", turn: 3, step: 2, time: 1, subCalls: [] }];
    expect(fileMutations(preparing, null, held)).toHaveLength(1);
    // Streaming steps belong to `partial`; settled calls and closed Turns are no longer pending.
    expect(undispatchedCalls(chat("running", "open"))).toEqual([]);
    expect(undispatchedCalls(chat("settled", "open", ["write-held"]))).toEqual([]);
    expect(undispatchedCalls(chat("settled", "closed"))).toEqual([]);
    // A running Turn whose start fell outside the loaded history window reports `unknown`.
    expect(undispatchedCalls(chat("settled", "unknown")).map((call) => call.callId)).toEqual(["write-held"]);
    expect(sameUndispatchedCalls(held, undispatchedCalls(chat("settled", "open")))).toBe(true);
  });

  it("uses the latest durable DSH call when a fast call leaves the live window", () => {
    const node = {
      key: "tool:write-1",
      kind: "tool-call",
      location: { kind: "step", turn: { turn: 1 }, step: { step: 1 } },
      data: {
        root: {
          kind: "tool-result",
          callId: "write-1",
          isError: false,
          call: { name: "write", argsRaw: '{"file_path":"正文/新章.md","content":"完成"}' },
          subCalls: []
        }
      }
    };
    const chat = {
      order: [node.key],
      nodes: { get: (key: string) => key === node.key ? node : undefined }
    } as unknown as ChatSnapshot;
    expect(latestSettledMutation(chat)).toBe("write-1\0正文/新章.md");
  });

  it("locates the Turn of the latest settled write and reports only an open last Turn", () => {
    const node = {
      key: "tool:write-9",
      kind: "tool-call",
      location: { kind: "step", turn: { turn: 4 }, step: { step: 1 } },
      data: { root: { kind: "tool-result", callId: "write-9", isError: false, call: { name: "write", argsRaw: '{"file_path":"正文/第009章.md","content":"x"}' }, subCalls: [] } }
    };
    const chat = (status: "open" | "closed") => ({
      order: [node.key],
      nodes: { get: (key: string) => key === node.key ? node : undefined },
      timeline: { turnOrder: [3, 4], turns: new Map([[4, { turn: 4, status }]]) }
    }) as unknown as ChatSnapshot;
    expect(latestSettledMutationTurn(chat("open"))).toBe(4);
    expect(openTurn(chat("open"))).toBe(4);
    // A reloaded Session shows the same write inside a closed Turn: history, not live work.
    expect(openTurn(chat("closed"))).toBeUndefined();
  });

  it("supports replace-all and deletion", () => {
    const replaceAll = fileMutations([{
      phase: "start",
      args: PartialArguments.EMPTY,

      callId: "edit-all",
      name: "edit",
      argsRaw: '{"file_path":"正文/A.md","old_string":"旧","new_string":"新","replace_all":true}',
      turn: 1,
      step: 1,
      time: 1,
      subCalls: []
    }]).at(-1);
    expect(previewMutation(replaceAll!, "旧/旧")).toBe("新/新");

    const deletion = fileMutations([{
      phase: "start",
      args: PartialArguments.EMPTY,

      callId: "delete-text",
      name: "str_replace_editor",
      argsRaw: '{"command":"str_replace","path":"正文/A.md","old_str":"删掉"}',
      turn: 1,
      step: 1,
      time: 1,
      subCalls: []
    }]).at(-1);
    expect(previewMutation(deletion!, "保留删掉结尾")).toBe("保留结尾");
  });

  it("accepts only editable story paths inside the current DSH workspace", () => {
    const cwd = "/books/demo";
    expect(creativeRelativePath("/books/demo/正文/第003章.md", cwd)).toBe("正文/第003章.md");
    expect(creativeRelativePath("设定/人物.json", cwd)).toBe("设定/人物.json");
    expect(creativeRelativePath("正文/script.ts", cwd)).toBeUndefined();
    expect(creativeRelativePath("notes/EP001/index.html", cwd)).toBeUndefined();
    expect(creativeRelativePath("/books/demo/src/app.ts", cwd)).toBeUndefined();
    expect(creativeRelativePath("/正文/越界.md", cwd)).toBeUndefined();
    expect(creativeRelativePath("../正文/逃逸.md", cwd)).toBeUndefined();
  });

  it("keeps creative resolution scoped to the story workspace", () => {
    const cwd = "/books/demo";
    expect(creativeRelativePath("/books/demo/notes/第01集.md", cwd)).toBeUndefined();
    expect(creativeRelativePath(".private/state.json", cwd)).toBeUndefined();
    expect(workbenchModeForPath("正文/第001章.md")).toBe("story");
  });

  it("matches the workbench mode through the same creative-root rule as the host", () => {
    expect(workbenchModeForPath("插画/角色.png")).toBe("story");
    expect(workbenchModeForPath("a/b/c/d/大纲/x.md")).toBe("story");
    expect(workbenchModeForPath("a/b/c/d/e/正文/第001章.md")).toBeUndefined();
    expect(workbenchModeForPath("笔记.md")).toBeUndefined();
  });

  it("recognizes an Oh Story short story kept as three files at the workspace root", () => {
    const cwd = "/books/short";
    for (const name of ["正文.md", "设定.md", "小节大纲.md"]) {
      expect(creativeRelativePath(`/books/short/${name}`, cwd)).toBe(name);
      expect(workbenchModeForPath(name)).toBe("story");
    }
    expect(creativeRelativePath("/books/short/笔记.md", cwd)).toBeUndefined();
    expect(workbenchModeForPath("笔记.md")).toBeUndefined();
    expect(preferredWorkbenchFile([{ path: "设定.md" }, { path: "小节大纲.md" }, { path: "正文.md" }], "story")).toBe("正文.md");
    // The publish predicate allows a bare 发布资料.md, so it ranks above 拆文库/.
    expect(preferredWorkbenchFile([{ path: "拆文库/报告.md" }, { path: "发布资料.md" }], "story")).toBe("发布资料.md");
  });

});

describe("agent path resolution before the workspace loads", () => {
  it("cannot resolve an absolute mutation path without a cwd", () => {
    // Why the settled-mutation effect waits for workspace.cwd instead of consuming the signal:
    // the mutation carries an absolute path, so resolving it early yields undefined and the
    // follow-the-agent selection would be dropped permanently.
    expect(creativeRelativePath("/home/runner/work/story/设定/角色/a.md", undefined)).toBeUndefined();
    expect(creativeRelativePath("/home/runner/work/story/设定/角色/a.md", "/home/runner/work/story")).toBe("设定/角色/a.md");
  });
});

describe("v0.11.0 story activity recognition", () => {
  it("recognizes Oh Story v0.11.0 directories, publish files and multi-book paths", () => {
    const cwd = "/books/demo";
    for (const [path, label] of [
      ["拆文库/热文拆解.md", "拆文分析"],
      ["扫榜/番茄男频.md", "榜单分析"],
      ["封面/封面提示词.md", "封面设计"],
      ["发布资料-番茄.md", "发布资料"],
      ["霜雪录/正文/第001章.md", "小说正文"],
      ["霜雪录/拆文库/拆解.md", "拆文分析"]
    ] as const) {
      expect(workbenchModeForPath(path)).toBe("story");
      expect(creativeRelativePath(`${cwd}/${path}`, cwd)).toBe(path);
      expect(fileActivityLabel(path)).toBe(label);
    }
    expect(preferredWorkbenchFile([
      { path: "发布资料-番茄.md" },
      { path: "霜雪录/正文/第001章.md" }
    ], "story")).toBe("霜雪录/正文/第001章.md");
  });

  it("labels every known creative directory and document without returning undefined", () => {
    for (const [path, label] of [
      ["对标/竞品拆解.md", "对标资料"],
      ["参考资料/时代考据.md", "参考资料"],
      ["霜雪录/对标/热书分析.md", "对标资料"],
      ["霜雪录/参考资料/典故.md", "参考资料"]
    ] as const) {
      expect(fileActivityLabel(path), path).toBe(label);
    }
    expect(fileActivityLabel("笔记.md")).toBeUndefined();
    expect(fileActivityLabel(undefined)).toBeUndefined();
  });

  it("labels every declared alias through its family", () => {
    for (const [path, label] of [
      ["追蹤/狀態.md", "状态追踪"],
      ["大綱/卷綱.md", "大纲规划"],
      ["設定/人物.md", "小说设定"],
      ["設定.md", "小说设定"],
      ["小節大綱.md", "大纲规划"]
    ] as const) {
      expect(fileActivityLabel(path), path).toBe(label);
    }
  });

  it("derives preview kinds from the shared editable-extension table", () => {
    expect(filePreviewKind("正文/a.md")).toEqual({ markdown: true, jsonl: false, structured: false, previewable: true });
    expect(filePreviewKind("正文/a.jsonl")).toEqual({ markdown: false, jsonl: true, structured: true, previewable: true });
    expect(filePreviewKind("正文/a.json")).toEqual({ markdown: false, jsonl: false, structured: true, previewable: false });
    expect(filePreviewKind("正文/a.txt")).toEqual({ markdown: false, jsonl: false, structured: false, previewable: false });
    expect(filePreviewKind(undefined)).toEqual({ markdown: false, jsonl: false, structured: false, previewable: false });
  });

  it("finds adjacent story chapters in natural Chinese order for root and multi-book 正文/ directories", () => {
    const rootFiles = [
      { path: "正文/第10章.md" },
      { path: "正文/第2章.md" },
      { path: "正文/第1章.md" },
      { path: "正文/notes.txt" },
      { path: "大纲/卷纲.md" },
      { path: "霜雪录/正文/第1章.md" },
      { path: "霜雪录/正文/第2章.md" },
      { path: "青云志/正文/第1章.md" }
    ];
    expect(adjacentStoryChapters(rootFiles, "正文/第1章.md")).toEqual({
      next: "正文/第2章.md",
      index: 0,
      total: 3
    });
    expect(adjacentStoryChapters(rootFiles, "正文/第2章.md")).toEqual({
      prev: "正文/第1章.md",
      next: "正文/第10章.md",
      index: 1,
      total: 3
    });
    expect(adjacentStoryChapters(rootFiles, "正文/第10章.md")).toEqual({
      prev: "正文/第2章.md",
      index: 2,
      total: 3
    });
    expect(adjacentStoryChapters(rootFiles, "霜雪录/正文/第1章.md")).toEqual({
      next: "霜雪录/正文/第2章.md",
      index: 0,
      total: 2
    });
    expect(adjacentStoryChapters(rootFiles, "青云志/正文/第1章.md")).toEqual({
      index: 0,
      total: 1
    });
    expect(adjacentStoryChapters(rootFiles, "大纲/卷纲.md")).toEqual({});
    expect(adjacentStoryChapters(rootFiles, "正文/notes.txt")).toEqual({});
    expect(adjacentStoryChapters(rootFiles, "剧集/正文/第1章.md")).toEqual({});
    expect(adjacentStoryChapters(rootFiles, undefined)).toEqual({});
  });
});
