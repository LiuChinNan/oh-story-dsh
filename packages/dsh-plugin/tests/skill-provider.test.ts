import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { renderSkillContent } from "@deepseek-ai/dsh-skill";
import { describe, expect, it } from "vitest";
import { createOhStorySkillProvider, parseBundledSkill } from "../src/skill-provider.js";
import { BOOK_MARKER_DIRECTORIES, SHORT_STORY_FILE_FAMILIES } from "../src/creative-paths.js";

const skillRoot = resolve(import.meta.dirname, "../../knowledge/oh-story/skills");

describe("Oh Story bundled skill provider", () => {
  it("publishes the complete upstream capability catalog with a DSH bridge", async () => {
    const provider = createOhStorySkillProvider(skillRoot);
    const listed = await provider.list({});
    if (!Array.isArray(listed)) throw new Error("Expected a complete bundled catalog.");
    const candidates = listed;
    const manifest = JSON.parse(await readFile(resolve(import.meta.dirname, "../../knowledge/oh-story/manifest.json"), "utf8")) as { skills: string[] };
    expect(candidates).toHaveLength(manifest.skills.length);
    expect(candidates.map((candidate) => candidate.name)).toContain("story-long-write");
    expect(candidates.map((candidate) => candidate.name)).toContain("story-proposal");
    expect(candidates.map((candidate) => candidate.name)).toContain("story-bible");
    expect(candidates.map((candidate) => candidate.name)).toContain("story-assets");
    expect(candidates.map((candidate) => candidate.name)).toContain("story-world-builder");
    expect(candidates.map((candidate) => candidate.name)).toContain("story-image-prompts");
    expect(candidates.map((candidate) => candidate.name)).toContain("story-illustrate");
    expect(candidates.every((candidate) => candidate.source === "bundled" && candidate.invocation.modelInvocable)).toBe(true);
    const selected = candidates.find((candidate) => candidate.name === "story-long-write");
    expect(selected).toBeDefined();
    const skill = await provider.get(selected!, {});
    expect(skill?.content).toContain("# story-long-write");
    expect(skill?.content).toContain("oh_story_role");
    expect(skill?.content).toContain("DSH owns the workspace, model, preset, permissions, Session Log");
    for (const platformPath of [".claude/agents", ".codex/agents", ".opencode/agents", ".agents/agents", "invoke_subagent"]) {
      expect(skill?.content).toContain(platformPath);
    }
    expect(skill?.content).toContain("Oh Story Roles are reached only through oh_story_role");
    for (const generic of ["DSH's subagent or subagent_fork tools", "not an Agent tool", "subagent_type, agent_type, agent, or TypeName"]) {
      expect(skill?.content).toContain(generic);
    }
    expect(skill?.content).toContain("Keep the upstream writing, Tracking, lint, outline, revision, and quality workflows");
    for (const shellRule of [
      "Create and assemble 正文/ chapter files only with the write and edit tools",
      "never through shell redirection, cp, mv, tee, or a script",
      "so that DSH's outline guard, its Tracking reminder, and the 小说 view observe the write",
      "storyctl.js chapter check --fix-punctuation"
    ]) expect(skill?.content).toContain(shellRule);
    await expect(readFile(resolve(skillRoot, "story-long-write/scripts/storyctl.js"), "utf8")).resolves.toContain("'--fix-punctuation'");
    for (const candidate of candidates) {
      const bridged = await provider.get(candidate, {});
      for (const authorRule of [
        "reply in the language the author writes in, and keep progress updates in that language while you wait for oh_story_role or any other background helper to return",
        "reply and report in the author's writing terms (book, chapter, outline, settings), never in script, field, or state names",
        "attach a raw error only when something failed",
        "A template block marked <!-- author-report --> is only a format reference: output its text directly, without that marker and without a code fence.",
        "only through story-long-write or story-short-write and that writing Skill's references/author-memory.md and scripts/author_memory_commit.js; never keep it in a host or DSH memory",
        "story-deslop and story-review consume only preferences already supplied by their caller and never query or record author memory themselves",
        "Never edit the bundled Skill files (SKILL.md, references/, scripts/).",
        "When a Skill script fails, stop and show the author the command you ran and its error"
      ]) expect(bridged?.content, candidate.name).toContain(authorRule);
    }
    // Oh Story 0.12.0 folded the 细纲 plot-point table into flow-outline.md.
    const outlineTemplate = await readFile(resolve(skillRoot, "story-long-write/references/flow-outline.md"), "utf8");
    expect(outlineTemplate).toContain("| # | 情节点（谁做了什么） | 作用 |");
    expect(skill?.content.startsWith("---")).toBe(false);
    const setupCandidate = candidates.find((candidate) => candidate.name === "story-setup");
    const setup = await provider.get(setupCandidate!, {});
    expect(setup?.content).toContain("never deploy Claude/OpenCode/Codex/Antigravity/ZCode/OpenClaw/Reasonix files");
    expect(setup?.content).not.toContain("merge-codex-hooks.py");
    expect(setup?.content).toContain("第一章正文落盘前必须有对应细纲");
    expect(setup?.content).toContain("都不建 追踪/");
    expect(setup?.content).toContain("scripts/tracking_commit.js init");
    expect(setup?.content).not.toContain("并准备追踪/_tracking-state.json");
    // Upstream story-setup's install report order: 现在可以做什么 → 你还需要做的事 → 明细.
    const reportOrder = ["「现在可以做什么」", "「你还需要做的事」", "「无需其他操作」", "最后才简短列出创建和保留了哪些文件"]
      .map((phrase) => setup?.content.indexOf(phrase) ?? -1);
    expect(reportOrder.every((index, position) => index >= 0 && (position === 0 || index > reportOrder[position - 1]!))).toBe(true);
    expect(setup?.content).not.toContain("复述创建、保留和待用户确认的文件");
    await expect(readFile(resolve(skillRoot, "story-long-write/scripts/tracking_commit.js"), "utf8")).resolves.toContain("'init'");
    expect(setup?.resourceBase).toEqual({ kind: "directory", path: resolve(skillRoot, "story-setup") });
    for (const reference of ["flow-opening-plan.md", "flow-outline.md", "flow-drafting.md", "long-quality.md", "short-quality.md", "deslop-guide.md"]) {
      await expect(readFile(resolve(skillRoot, "story-setup/references/agent-references", reference), "utf8"))
        .resolves.toMatch(/\S/u);
    }
    const renderedSetup = renderSkillContent(setup!);
    expect(renderedSetup).toContain("<skill_resources>");
    expect(renderedSetup).toContain(`Base directory for this skill: ${resolve(skillRoot, "story-setup")}`);
    const routeCandidate = candidates.find((candidate) => candidate.name === "story");
    const route = await provider.get(routeCandidate!, {});
    expect(route?.content).toContain("The 小说 workspace is an official DSH conversation view");
    expect(routeCandidate?.description).toContain("记住我的写作习惯");
    expect(route?.content).toContain("无当前书的\n  通用习惯默认交 story-long-write");
    expect(route?.content).toContain("路由层不读写作者记忆文件");
    // Oh Story 0.9.0 story/SKILL.md 「书目录判定」: one rule for routing, review and cover.
    for (const phrase of [".active-book", "最多 4 层"]) {
      expect(route?.content).toContain(phrase);
    }
    // The prompt names every alias the host accepts instead of a hand-kept subset.
    for (const alias of [...BOOK_MARKER_DIRECTORIES, ...Object.values(SHORT_STORY_FILE_FAMILIES).flat()]) {
      expect(route?.content, alias).toContain(alias);
    }
    expect(route?.content).not.toContain("加载本 skill 的");
    for (const phrase of ["不写正文", "「开一本长篇或接着写」", "「更多（拆书、扫榜、导入旧稿、审稿、封面、发布资料）」"]) {
      expect(route?.content).toContain(phrase);
    }
    expect(route?.content).not.toContain("灵感库");
    // Oh Story 0.9.2: listing material has its own Skill; 开书 still routes to long-form writing.
    expect(route?.content).toContain("story-publish；只说「开书」");
    const publish = await provider.get(candidates.find((candidate) => candidate.name === "story-publish")!, {});
    expect(publish?.content).toContain("# story-publish");
    expect(publish?.content).toContain("Never sign in to, fill in, or submit anything on a platform's author backend");
    const cover = await provider.get(candidates.find((candidate) => candidate.name === "story-cover")!, {});
    expect(cover?.content).toContain("offer the upstream prompt-only mode instead of a paid API");
    expect(route?.content).not.toContain("还没部署过");
    expect(route?.content).not.toContain("dashboard-server.mjs");
    const browserCandidate = candidates.find((candidate) => candidate.name === "browser-cdp");
    const browser = await provider.get(browserCandidate!, {});
    // The CDP Skill ships verbatim: it detects, starts, and drives a debugging Chrome.
    expect(browser?.content).toContain("setup-cdp-chrome.js 9222 --detect-only");
    expect(browser?.content).toContain("agent-browser --cdp 9222");
    expect(browser?.content).not.toContain("Do not start a parallel browser host");
    for (const name of ["story-long-scan", "story-short-scan"]) {
      const candidate = candidates.find((value) => value.name === name);
      const scan = await provider.get(candidate!, {});
      expect(scan?.content).toContain("当前 DSH Preset 可见的网页工具");
      expect(scan?.content).not.toContain("rank-scraper.js");
      expect(scan?.content).not.toContain("WebFetch");
      expect(scan?.content).not.toContain("Bearer token");
      expect(scan?.content).toContain("报告写给作者");
      expect(scan?.content).toContain("结论不含它");
      expect(scan?.content).toContain("扫榜/{YYYYMMDD}/");
    }
    // Oh Story 0.8.2: scan conclusions hand off to the writing Skills through files.
    const longScan = await provider.get(candidates.find((value) => value.name === "story-long-scan")!, {});
    expect(longScan?.content).toContain("选题决策.md");
    // Oh Story 0.9.0: Phase 1 asks every missing condition at once; 推荐选题 names benchmark books to analyze.
    for (const phrase of ["缺的一次问齐", "看新书里在冒头的还是成熟\n   大盘", "建议拆的对标书", "趋势写「未比较」"]) {
      expect(longScan?.content).toContain(phrase);
    }
    expect((await provider.get(candidates.find((value) => value.name === "story-short-scan")!, {}))?.content).toContain("短篇扫榜结论.md");
    const shortScan = await provider.get(candidates.find((value) => value.name === "story-short-scan")!, {});
    expect(shortScan?.content).toContain("可信度：样本多少篇、来自哪几个榜");
    for (const phrase of ["知乎盐言", "征稿要求.md", "在架数量", "可行性最高写「中」", "优先根据简介判断"]) {
      expect(shortScan?.content).toContain(phrase);
    }
    for (const name of ["story-long-analyze", "story-import"]) {
      const analysis = await provider.get(candidates.find((value) => value.name === name)!, {});
      for (const rule of [
        "role chapter-extractor",
        "{拆文目录}/_analysis_cache/输入-{批次ID}.md",
        "DSH denies any other write or edit by a chapter-extractor child",
        "manage_analysis_run.js commit",
        "needs Node.js 18+",
        "有限并行 tier: three batches per round",
        "never promise more",
        "copies this batch's plan fields verbatim",
        "chapter_chars, min_plot_points",
        "the plan's handoff_cache when it is not empty",
        "dispatch the same batch to a chapter-extractor again with every field above plus the error code"
      ]) expect(analysis?.content).toContain(rule);
    }
    const analyzeScripts = resolve(skillRoot, "story-long-analyze/scripts");
    await expect(readFile(resolve(analyzeScripts, "manage_analysis_run.js"), "utf8")).resolves.toContain("commit");
    const importSkill = await provider.get(candidates.find((value) => value.name === "story-import")!, {});
    for (const importRule of [
      "Keep upstream's order: in the long-form structure migration (references/structure-mapping-long.md) Step 2 copies the manuscript into 正文/, Step 10 reverse-builds the 细纲 in batches, and Phase 4 initialises Tracking.",
      "/story-long-write 写第N章",
      "never offer the author Step 4's choice to install a writing environment with /story-setup",
      "build_outline_brief.js, outline_view.js --check --strict, tracking_commit.js init and check, check-outline-contract.js with Node",
      "mirrors the outline gate of upstream proseBlockReason for books with 大纲/ or 追踪/",
      "open an import window before Step 2 copies any chapter: create .story/work/importing.md in the book directory",
      "The legacy spelling .story/work/导入中.md is still accepted",
      "delete it right after Phase 4's tracking_commit.js init and check both succeed",
      "only holds while 追踪/_tracking-state.json is absent"
    ]) expect(importSkill?.content).toContain(importRule);
    expect(importSkill?.content).not.toContain("before copying that chapter");
    // The order the override names must still be upstream's (Oh Story 0.8.2 split import into references).
    expect(importSkill?.content).toContain("## Phase 4：追踪初始化（仅长篇）");
    expect(importSkill?.content).toContain("写作环境：");
    const importReferences = resolve(skillRoot, "story-import/references");
    const longMapping = await readFile(resolve(importReferences, "structure-mapping-long.md"), "utf8");
    for (const step of ["2. **正文标准化**", "10. **交接细纲**"]) expect(longMapping).toContain(step);
    const importTracking = await readFile(resolve(importReferences, "import-tracking.md"), "utf8");
    for (const command of ["tracking_commit.js", "init --project", "check --project"]) expect(importTracking).toContain(command);
    const review = await provider.get(candidates.find((value) => value.name === "story-review")!, {});
    for (const reviewRule of [
      "When a review falls back to solo in DSH, the reason is that oh_story_role or DSH's spawn runtime is unavailable in this Session",
      "agent tool unavailable -> solo",
      "spawn failed -> solo",
      "Never tell the author that the reviewers are not installed, missing, or outdated, and never tell them to run /story-setup."
    ]) expect(review?.content).toContain(reviewRule);
    // Upstream's solo template (references/solo.md) mentions installing reviewers, which the override above corrects.
    await expect(readFile(resolve(skillRoot, "story-review/references/solo.md"), "utf8")).resolves.toContain("提示装好审稿助手后跑 `/story-review lean`");
  });

  it("routes author memory to the writing Skills and packages their current resources", async () => {
    const provider = createOhStorySkillProvider(skillRoot);
    const candidates = await provider.list({});
    if (!Array.isArray(candidates)) throw new Error("Expected a complete bundled catalog.");
    for (const name of ["story-long-write", "story-short-write"]) {
      const writing = await provider.get(candidates.find((candidate) => candidate.name === name)!, {});
      for (const rule of [
        "pass that same root as both --workspace and --book-root",
        ".story/作者记忆/书级/",
        "--kind on queries",
        "also covers organizing memories and migrating old 本书： entries"
      ]) expect(writing?.content, name).toContain(rule);
      const protocol = await readFile(resolve(skillRoot, name, "references/author-memory.md"), "utf8");
      expect(writing?.content).toContain("references/author-memory.md");
      expect(protocol).toContain("Author Memory Receipt");
      // Oh Story 0.11.0 migrated author_memory_commit to Node.js (.js).
      expect(protocol).toContain("author_memory_commit.js");
      await expect(stat(resolve(skillRoot, name, "references/author-memory-maintenance.md"))).rejects.toMatchObject({ code: "ENOENT" });
      expect(writing?.content).toContain("完成即停");
      const memoryScript = await readFile(resolve(skillRoot, name, "scripts/author_memory_commit.js"), "utf8");
      for (const flag of ["--book-root", "--kind", "migrate"]) expect(memoryScript).toContain(flag);
    }
    for (const name of ["story", "story-deslop", "story-review"]) {
      await expect(stat(resolve(skillRoot, name, "scripts/author_memory_commit.js"))).rejects.toMatchObject({ code: "ENOENT" });
      await expect(stat(resolve(skillRoot, name, "references/author-memory.md"))).rejects.toMatchObject({ code: "ENOENT" });
    }
  });

  it("makes the three-layer deslop guide available to Skills and the native writer Role", async () => {
    // Oh Story 0.12.0 consolidated expression.md, narrative-focus.md, and story-logic.md into deslop-guide.md.
    await expect(stat(resolve(skillRoot, "story-long-write/references/deslop-guide.md"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(resolve(skillRoot, "story-short-write/references/deslop-guide.md"))).rejects.toMatchObject({ code: "ENOENT" });
    for (const name of ["story-deslop", "story-review", "story-setup/references/agent-references"]) {
      const referenceRoot = name.endsWith("agent-references") ? resolve(skillRoot, name) : resolve(skillRoot, name, "references");
      for (const method of ["deslop-guide.md", "banned-words.md", "short-deslop.md"]) {
        await expect(readFile(resolve(referenceRoot, method), "utf8")).resolves.toMatch(/\S/u);
      }
      await expect(stat(resolve(referenceRoot, "anti-ai-writing.md"))).rejects.toMatchObject({ code: "ENOENT" });
    }
    const deslop = await readFile(resolve(skillRoot, "story-deslop/SKILL.md"), "utf8");
    expect(deslop).toContain("只要求检测时只出诊断、不改正文");
    expect(deslop).toContain("按改稿处理");
    for (const name of ["story-deslop", "story-review"]) {
      const source = await readFile(resolve(skillRoot, name, "SKILL.md"), "utf8");
      expect(source).toMatch(/只(?:复用|接收)调用方已有(?:的)?(?:作者)?偏好，独立调用不查不记作者记忆/u);
    }
  });

  it("rejects missing frontmatter", () => {
    expect(() => parseBundledSkill("# no metadata")).toThrow(/frontmatter/u);
  });

  it("parses folded YAML descriptions and user invocation metadata", () => {
    const parsed = parseBundledSkill("---\nname: folded-skill\nuser-invocable: false\ndescription: >\n first line\n second line\n---\n# Body\n");
    expect(parsed.description).toBe("first line second line");
    expect(parsed.userInvocable).toBe(false);
  });

  it("rejects candidate paths outside the packaged skill root", async () => {
    const provider = createOhStorySkillProvider(skillRoot);
    await expect(provider.get({
      name: "story-long-write",
      description: "invalid external candidate",
      invocation: { modelInvocable: true, userInvocable: true },
      provider: "oh-story",
      source: "bundled",
      resourceBase: { kind: "directory", path: resolve(skillRoot, "..") },
      rank: 0,
      locator: new URL("file:///tmp/SKILL.md"),
      path: resolve(skillRoot, "../SKILL.md")
    }, {})).rejects.toThrow(/escaped/u);
  });
});
