import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { AGENT_REFERENCES_DIRECTORY, bundledKnowledgePath, OH_STORY_KNOWLEDGE_ROOT } from "./bundled-paths.js";
import { FRONTMATTER } from "./frontmatter.js";
import { IMPORT_MARKER, LEGACY_IMPORT_MARKER, OH_STORY_PLUGIN_NAME } from "./plugin-contract.js";
import {
  MAX_BOOK_PREFIX_DEPTH,
  SETTINGS_PREMISE_FILES,
  SHORT_STORY_FILE_FAMILIES,
  STORY_DIRECTORY_FAMILIES,
  type ShortStoryFileFamily,
  type StoryDirectoryFamily
} from "./creative-paths.js";
import { isStrictlyInside } from "./path-utils.js";
import {
  BUNDLED_SKILL_RANK,
  type SkillCandidate,
  type SkillDefinition,
  type SkillProvider
} from "@deepseek-ai/dsh-skill";

const STORY_PROVIDER_NAME = OH_STORY_PLUGIN_NAME;
const ALIAS_SEPARATOR = "/";
function directoryAliases(family: StoryDirectoryFamily, suffix = ""): string {
  return STORY_DIRECTORY_FAMILIES[family].map((name) => `${name}${suffix}`).join(ALIAS_SEPARATOR);
}
function fileAliases(family: ShortStoryFileFamily): string {
  return SHORT_STORY_FILE_FAMILIES[family].join(ALIAS_SEPARATOR);
}
const DSH_SKILL_BRIDGE = [
  "<oh-story-dsh-integration>",
  "This Skill is a native contribution to the current DeepSeek Harness session.",
  "DSH owns the workspace, model, preset, permissions, Session Log, tools, subagents, cancellation, resume, and Agent UI.",
  "Never start another Agent runtime, session transport, Dashboard, SSE stream, polling loop, or model configuration.",
  "All eight upstream Oh Story specialist Roles are bundled. Invoke one with oh_story_role and a self-contained prompt.",
  "Never inspect .claude/agents, .codex/agents, .opencode/agents, .agents/agents, .zcode, or .story-deployed to decide whether a Role is available.",
  "Oh Story Roles are reached only through oh_story_role. Never start one through a generic subagent or Task tool — not DSH's subagent or subagent_fork tools, not invoke_subagent, and not an Agent tool — and never pass a Role name as subagent_type, agent_type, agent, or TypeName, even where the upstream text below describes that for another host.",
  "Use only DSH-visible tools. DSH sandbox and permission policy remain authoritative.",
  // Upstream deploys these 「与作者协作」 rules only in its CLAUDE.md/AGENTS.md
  // templates, which DSH does not install.
  "Working with the author: reply in the language the author writes in, and keep progress updates in that language while you wait for oh_story_role or any other background helper to return; reply and report in the author's writing terms (book, chapter, outline, settings), never in script, field, or state names; attach a raw error only when something failed. A template block marked <!-- author-report --> is only a format reference: output its text directly, without that marker and without a code fence.",
  "Manage a writing habit or preference only through story-long-write or story-short-write and that writing Skill's references/author-memory.md and scripts/author_memory_commit.js; never keep it in a host or DSH memory. The story entry only routes memory requests. story-deslop and story-review consume only preferences already supplied by their caller and never query or record author memory themselves. Simply follow a one-off request without recording it.",
  "Never edit the bundled Skill files (SKILL.md, references/, scripts/). When a Skill script fails, stop and show the author the command you ran and its error instead of patching or working around it.",
  "</oh-story-dsh-integration>"
].join("\n");
/** Oh Story 0.11.0 long-form analysis Stage 2 (pipeline-ops.md §4), shared by story-long-analyze and story-import. */
const DSH_ANALYSIS_BATCHES = [
  "Stage 2 batches in DSH: dispatch each planned batch with oh_story_role, role chapter-extractor, and a self-contained prompt that copies this batch's plan fields verbatim, prefixing paths with {拆文目录}/: batch_id, input_kind, source_files (per-chapter source_locator for a raw batch), chapter_chars, min_plot_points, the output file {拆文目录}/_analysis_cache/输入-{批次ID}.md, and the plan's handoff_cache when it is not empty.",
  "The extractor reads the source itself, writes or edits only that batch input file (DSH denies any other write or edit by a chapter-extractor child), and replies with one receipt line; do not read the file yourself.",
  "Commit it with manage_analysis_run.js commit, one commit at a time in this session. When a commit is rejected, dispatch the same batch to a chapter-extractor again with every field above plus the error code, and have it fix only the broken spots with edit (rewriting the whole file only when its structure is broken), then commit again.",
  "Run manage_analysis_run.js and the other bundled Node.js scripts through the current DSH execution world with Node.js 18+ (Python 3 is only needed for the optional render_relation_chart.py). If node is unavailable, stop and tell the author in plain words that this step needs Node.js 18+ on the machine running DSH; never simulate a script's output or hand-write the files it owns.",
  "Keep concurrent oh_story_role calls modest. The default is upstream's 有限并行 tier: three batches per round, issued together, the next round only after all three are committed; an unasked, full, multi-book, or import run uses it. DSH runs calls from one step in parallel only up to the host's own limit and may run them one after another, so never promise more. Use 串行 or 不限批次顺序 only when the author chooses it, and under 不限批次顺序 halve the count on any rate limit, timeout, or child error."
].join(" ");
const DSH_AUTHOR_MEMORY_WORKSPACE = "For author memory in DSH's usual single-book layout, where 正文/ and 设定/ sit directly in the workspace root, pass that same root as both --workspace and --book-root; the book store lives at .story/作者记忆/书级/. For a book in a subdirectory, --book-root names that book's directory. Keep --workspace explicit, pass --book-root on every command for a book, and include --kind on queries. This writing Skill's references/author-memory.md also covers organizing memories and migrating old 本书： entries.";
const DSH_SKILL_OVERRIDES: Readonly<Partial<Record<string, string>>> = {
  story: "The 小说 workspace is an official DSH conversation view. Never start or open a second web application.",
  "story-setup": "Initialize or validate novel project data only. DSH already supplies Skills, Roles, hooks, tools, permissions, sessions, and UI; never deploy Claude/OpenCode/Codex/Antigravity/ZCode/OpenClaw/Reasonix files or a .story-deployed marker.",
  "story-long-analyze": `Use oh_story_role for chapter extraction or specialist analysis. Never inspect platform agent directories or require a deployed external Agent definition. ${DSH_ANALYSIS_BATCHES}`,
  "story-long-write": `All named Roles are provided through oh_story_role, including story-director for storyboards. Do not check platform agent files. Keep the upstream writing, Tracking, lint, outline, revision, and quality workflows. Create and assemble 正文/ chapter files only with the write and edit tools, never through shell redirection, cp, mv, tee, or a script, so that DSH's outline guard, its Tracking reminder, and the 小说 view observe the write; upstream's own in-place chapter fixes such as storyctl.js chapter check --fix-punctuation stay as upstream describes. ${DSH_AUTHOR_MEMORY_WORKSPACE}`,
  "story-review": "All named reviewer Roles are provided through oh_story_role. Do not check platform agent files; full/lean review may use the bundled Roles directly. When a review falls back to solo in DSH, the reason is that oh_story_role or DSH's spawn runtime is unavailable in this Session (Fallback agent tool unavailable -> solo) or a Role run failed (Fallback spawn failed -> solo); say that in one plain sentence. Never tell the author that the reviewers are not installed, missing, or outdated, and never tell them to run /story-setup.",
  "story-import": `All named Roles are provided through oh_story_role. Do not require story-setup to deploy them, never inspect platform agent directories or .story-deployed, and never offer the author Step 4's choice to install a writing environment with /story-setup: in DSH record 写作环境 in .story/work/导入记录.md as installed, with the analysis helper and story-architect both available. Phase 2 runs the story-long-analyze pipeline the DSH way below; an import counts as automatic continuation, so it uses the limited-parallel tier without asking. ${DSH_ANALYSIS_BATCHES} Run the scripts this Skill needs (build_outline_brief.js, outline_view.js --check --strict, tracking_commit.js init and check, check-outline-contract.js with Node) the same way. Keep upstream's order: in the long-form structure migration (references/structure-mapping-long.md) Step 2 copies the manuscript into 正文/, Step 10 reverse-builds the 细纲 in batches, and Phase 4 initialises Tracking. After the import, tell the author to continue a long book with /story-long-write 写第N章 (N is the next chapter after the imported ones) and a short story with /story-short-write by asking it to 补完构思. DSH's prose guard mirrors the outline gate of upstream proseBlockReason for books with 大纲/ or 追踪/, so open an import window before Step 2 copies any chapter: create ${IMPORT_MARKER} in the book directory (the workspace root in DSH's usual single-book layout) with one line naming the book being imported, and delete it right after Phase 4's tracking_commit.js init and check both succeed. The legacy spelling ${LEGACY_IMPORT_MARKER} is still accepted. The window only holds while 追踪/_tracking-state.json is absent. ${IMPORT_MARKER} is DSH's own marker; keep upstream's 导入记录.md exactly as the Skill describes.`,
  "story-deslop": "Use the bundled narrative-writer Role through oh_story_role when specialist review is useful. Never inspect platform agent directories.",
  "story-short-analyze": "Use oh_story_role for specialist analysis. Never inspect platform agent directories or require external Agent deployment.",
  "story-short-write": `All named Roles are provided through oh_story_role. Do not inspect platform agent files; preserve the upstream short-fiction workflow and quality gates. ${DSH_AUTHOR_MEMORY_WORKSPACE}`,
  "story-cover": "Use only image-generation or HTTP capabilities visible in the current DSH preset. Never assume a separate Codex or Claude runtime. When no such capability is visible, offer the upstream prompt-only mode instead of a paid API.",
  "story-assets": "Write only the book's settings/visual-assets.md (舊名 settings/视觉设定.md, settings/視覺設定.md). Read chapters and outline scenes for evidence; never rewrite 正文 or 细纲, and never generate the cover, illustration, or adaptation prompts yourself — hand the settled entries to story-cover. After writing, run node scripts/check-assets.js --project <书目录> from the Skill root: it hard-blocks heading format, missing 外观特征, empty or 无 角色声线, 提示词名称 spelling, 连戏锁 syntax and duplicate LOCK ids, and any CH{章号}-S{场次} that is absent from the outline scenes. Report its findings in plain words; never hand-fix the script.",
  "story-image-prompts": "Write only the book's settings/visual-prompts.md (舊名 settings/图片提示词.md, settings/圖片提示詞.md). It holds text-free sheet, illustration, and lookdev prompts with IMG- ids; the cover with title and author name stays with story-cover. Never call an image model or write image files yourself — hand the prompts to the author. After writing, run node scripts/check-prompts.js --project <书目录> from the Skill root: it hard-blocks bad IMG headings and duplicate ids, a missing or malformed 参考 field, non-quote lines inside 可复制提示词, entry ids or file paths inside the prompt body, and any 连戏锁 lock word named by 插画项 that the prompt body drops.",
  "story-illustrate": "Run only the entries the author just confirmed, one entry per call, and only through an image capability visible in the current DSH preset; when none is visible, stop and tell the author in plain words instead of switching to a paid API. Save each result as illustrations/IMG-<id>_v<N>.png with a sibling .prompt.txt holding the exact prompt text sent, never overwriting an older version. Use scripts/list-pending.js --project <书目录> to build the confirmation list. Never edit settings/visual-prompts.md or settings/visual-assets.md from this Skill, and never start a job ledger, confirmation code, or resumable queue.",
  "story-publish": "Prepare the listing file only. Never sign in to, fill in, or submit anything on a platform's author backend, even when a browser tool is visible in the current DSH preset; hand the author the saved 发布资料 file instead."
};
const DSH_NATIVE_SKILLS: Readonly<Partial<Record<string, string>>> = {
  story: `# story — DSH 小说流程入口

在当前 DSH Session 内判断用户意图，并加载最匹配的 Oh Story Skill：

- 新建或修复小说工程：story-setup
- 长篇规划与写作（讨论长篇结构、规划剧情、开书、写大纲、补细纲、写正文、日更）：
  story-long-write。只要结构、大纲、卷纲或细纲时只交付所请求的规划，不写正文；
  用户明确要求写正文才进入正文流程
- 长篇选题/扫榜：story-long-scan；长篇拆文：story-long-analyze。只说「选题」「看看写什么」
  又没说篇幅时，先问一句长篇还是短篇
- 短篇选题/拆文/写作：story-short-scan、story-short-analyze、story-short-write
- 导入已有作品：story-import。导完长篇说 /story-long-write 写第N章（N 是导入后的下一章）
  续写；导完短篇用 /story-short-write 补完构思
- 审稿与去 AI 味：story-review、story-deslop
- 封面：story-cover（只要封面提示词、不生图时也走它）
- 视觉设定（拆人物、造型、地点、道具的外观与声线，跨章连戏锁）：story-assets，写入本书
  settings/visual-assets.md；只为长篇服务，短篇直接说明不适用
- 图片提示词（把视觉设定写成可复制的设定图／插图／定调图提示词）：story-image-prompts，
  写入 settings/visual-prompts.md；含书名笔名的封面仍归 story-cover
- 出插图（把已定稿的图片提示词跑成图）：story-illustrate，存到本书 illustrations/；
  先列清单等作者确认，只用当前可见的生图能力，不擅自切付费接口
- 整理平台建书资料（发布资料、建书表单、平台书名/简介/标签）：story-publish；只说「开书」
  照常进 story-long-write
- 查本书的角色、伏笔、进度或设定：用 oh_story_role 调用 story-explorer；查外部资料：
  story-researcher。助手返回的英文字段和缺口说明由你翻成白话再说；回答讲故事里的事，
  编号只跟着故事描述出现
- 管理作者习惯（记住/查看/确认/替换/忘掉写作偏好）：按作者指定的长篇/短篇类型，
  加载 story-long-write 或 story-short-write，由对应写作 skill 管理；未指定时按下方
  「当前书」的篇幅选择。无当前书的
  通用习惯默认交 story-long-write；只限定本书却无法定位时问哪本书，不要求先建书。
  路由层不读写作者记忆文件。仅管理习惯时完成即停，不建书、不写正文。

当前书：项目根有 .active-book 且指向项目内存在的目录就是它（DSH 常见的单书布局里，
工作区根本身就是书目录）；否则从工作区根往下最多 ${String(MAX_BOOK_PREFIX_DEPTH)} 层找，跳过以 . 开头的目录、
node_modules、${directoryAliases("deconstructions", "/")}、${directoryAliases("benchmarks", "/")}，含 ${directoryAliases("tracking", "/")}、${directoryAliases("chapters", "/")}、${directoryAliases("outline", "/")} 子目录或 ${fileAliases("manuscript")} 文件、含
${directoryAliases("settings", "/")} 下的 ${SETTINGS_PREMISE_FILES.join("/")}、或同时有 ${fileAliases("settings")} 与 ${fileAliases("sections")}（或 ${fileAliases("characters")}）的目录都算书。找到多本又没有
.active-book 时问作者是哪本，选定后把相对路径写进项目根 .active-book。篇幅：有 ${directoryAliases("chapters", "/")}
或 ${directoryAliases("settings", "/")} 子目录的是长篇，有 ${fileAliases("manuscript")}、${fileAliases("settings")} 或 ${fileAliases("characters")} 文件的是短篇。审稿和封面按同一规则找书。

只说 /story、看不出意图时，不贴路由表，给四个白话选项：「开一本长篇或接着写」→
story-long-write；「写一篇短篇」→ story-short-write；「把一章改得不那么 AI」→
story-deslop；「更多（拆书、扫榜、导入旧稿、审稿、封面、发布资料）」→ 再列进阶项。意图明确时
直接进入对应 Skill；只差一个会改变流程的选择时只问这一个问题。项目文件、Agent、
模型、权限、Session Log 和 UI 均由当前 DSH 会话管理。小说文件通过“小说”视图查看，
Agent 过程通过右侧动态栏或官方 Chat 查看。禁止启动独立 Dashboard。`,
  "story-setup": `# story-setup — DSH 原生小说工程初始化

只初始化或校验当前 DSH workspace 中的小说数据，不部署任何 Agent 平台文件。

1. 检查现有正文、设定、大纲和追踪文件，已有内容绝不覆盖。
2. 根据用户声明与现有结构判断长篇/短篇：有 ${directoryAliases("chapters", "/")} 或 ${directoryAliases("settings", "/")} 子目录的是长篇，有 ${fileAliases("manuscript")}
   或 ${fileAliases("settings")} 或 ${fileAliases("characters")} 文件的是短篇；无法可靠判断时请求确认。
3. 长篇按需建立 正文/、设定/、大纲/。设定层的档名一律照 artifact-layout.md：premise.md、synopsis.md、relationships.md、style.md（选配）、visual-assets.md（选配，视觉设定；顶部两行「- 制作形态：」与「- 时代背景：」由开书定方向时写入，条目交 story-assets）。初始化、开书、大纲和细纲阶段都不建 追踪/，
   也不写 追踪/_tracking-state.json：追踪在第一章正文动笔前，由 story-long-write
   单章流程用它的 scripts/tracking_commit.js init 初始化（事务 JSON 放书目录
   .story/work/，check 通过后删掉），之后每章由脚本提交。_tracking-state.json 与
   上下文.md 等追踪视图文件只由脚本自动生成，绝不手改。
   第一章正文落盘前必须有对应细纲。短篇保持轻量结构，不强加长篇 Tracking。
4. 已有正文却没有 追踪/_tracking-state.json 时，不自行补建追踪文件：已有旧 追踪/
   的是旧追踪结构，建议走 story-import 的「旧追踪项目迁移」；没有 追踪/ 的既有书稿
   建议用 story-import 导入。
5. 需要架构、角色或研究工作时，通过 oh_story_role 调用已打包 Role；不要检查或
   生成 .claude、.codex、.opencode、.agents、.zcode、AGENTS.md 或 .story-deployed。
6. 给作者的报告按这个顺序写：先写「现在可以做什么」，用写书的话列真正可用的事
   （如「可以开新书、续写：说 /story-long-write」）；再写「你还需要做的事」，逐条
   可照做（含需要作者确认的长篇/短篇判断），没有就写「无需其他操作」。这两段不出现
   脚本名、字段名、状态名或文件路径；最后才简短列出创建和保留了哪些文件。
   不要配置模型、权限、Hooks 或 Session。

题材、角色、节奏、冲突、开篇和写作方法资料位于 ${AGENT_REFERENCES_DIRECTORY}/；
只加载当前任务需要的文件。`,
  "story-long-scan": `# story-long-scan — DSH 原生长篇扫榜

基于可核验样本识别长篇网文趋势，不运行打包脚本、不提取登录凭据，也不绕过验证码、
访问控制或站点限制。

1. 沿用作者已给的条件；缺的一次问齐并给选项：平台（起点/番茄/晋江/七猫/刺猬猫/
   多个平台对比）、频道（只有番茄、七猫分男频/女频/都看）、看新书里在冒头的还是成熟
   大盘、有没有关注的题材方向（没有就做全榜概览）。
2. 数据来源依次为：用户提供的数据或链接、当前 DSH Preset 可见的网页工具、
   references/genre-trends.md 中的历史趋势。无法获取实时数据时必须明确标为历史假设。
3. 每个样本记录来源 URL、采集日期、榜单口径、有效条目数、缺失字段和异常项；
   不把搜索摘要、推断或过期缓存写成页面事实。
4. 按题材分布、新题材信号、经典题材变化、篇幅与更新、书名模式、开头卖点和
   差异化元素分析。题材热度按热度中位从高到低排，与全平台比较用白话（如「比全平台
   四分之三的书都热」）；头部老书只代表存量读者；没有可比的上期样本时趋势写「未比较」。需要决策门禁时使用 references/topic-decision.md。
5. 输出市场概况、题材热度、证据与可信度、风险、三项可执行方向和下次复扫时间。
6. 报告写给作者：讲市场结论和能写的方向；脚本名、命令和采集状态码不进报告。
   某个榜没采到，就用一句话说明「XX 榜这次没拿到（原因），结论不含它」。
7. 每次扫榜新建 扫榜/{YYYYMMDD}/（同日再扫加 -2），样本记录存在这里；报告同时按
   references/topic-decision.md 的模板写进该目录的 选题决策.md（带「扫榜日期」），
   作为「扫榜结论」一节，作者要选题时再写「推荐选题」一节。story-long-write 开书时
   从这份文件接上，所以结论要落盘，不只留在对话里。「推荐选题」每个选题按模板列
   1-2 本建议拆的对标书（优先新书榜、书库新书中字数不多的同方向书，头部老书只作
   参照），并告诉作者可用 story-long-analyze 拆它们来验证「能爆的原因」。

当前 Preset 没有网页能力且用户也未提供样本时，使用内置参考完成方法论分析，
并列出仍需核验的榜单；不要启动 CDP、独立浏览器或并行运行时。`,
  "story-short-scan": `# story-short-scan — DSH 原生短篇扫榜

基于可核验样本识别短篇市场的情绪、题材与传播信号，不运行打包脚本、不读取 Cookie
或 token，也不绕过验证码、登录或访问控制。

1. 沿用作者已给的平台或方向，缺项一次问齐：想看哪个平台、男频还是女频、哪类短篇；
   知乎盐言、番茄和七猫短篇请作者发榜单截图、文字或链接；手里有编辑的征稿要求也一起
   发来。征稿要求原文存进本次扫榜目录的 征稿要求.md，题材、字数、截止日期当硬条件。
2. 数据来源依次为：用户提供的数据或链接、当前 DSH Preset 可见的网页工具、
   references/real-market-data.md 中的历史资料。无法联网时必须把结论标为候选假设。
3. 记录来源 URL、采集日期、榜单口径、有效样本数、缺失字段和异常项。
4. 分析情绪类型（意难平/反转震撼/爽感释放/治愈温暖/细思极恐/共鸣感动；优先根据简介判断
   读者读完的感受，只归一类，无简介或简介极短时结合书名冲突句式与标签归类，仍无法判断的计「待定」）、题材热点、
   篇幅、开头、结尾、标题、人设与传播触发点；给每个趋势标注证据强度、饱和风险和有效期。
   点众、黑岩是在架书目而非热度榜：只有它们的数据时写「在架数量」，不说哪篇火。
   只有一期样本时不写「变化」。
5. 输出市场概况（扫榜时间、核心发现和可信度：样本多少篇、来自哪几个榜，并建议
   哪天前后再扫一次）、情绪热度、题材热点、关键数据、风口预警、三项可写方向。
6. 报告写给作者：讲市场结论和能写的方向；脚本名、命令和 SKIP 这类采集状态不进报告。
   某个平台没采到，就用一句话说明「XX 这次没拿到（原因），结论不含它」。
7. 每次扫榜新建 扫榜/{YYYYMMDD}/（同日再扫加 -2），样本记录存在这里；报告同时按
   references/topic-match.md 的模板写进该目录的 短篇扫榜结论.md，作为「扫榜结论」
   一节，结合项目条件再写「选题匹配」一节，目标平台按 topic-match.md 的平台对照写。
   作者不答投稿平台、素材和字数时按样本给方向，可行性最高写「中」。
   story-short-write 从这份文件接上选题。
   作者自己给榜单时，按 references/manual-rank-input.md 的格式整理。

当前 Preset 没有网页能力且用户也未提供样本时，只做历史资料分析并列出验证动作；
不要启动 CDP、独立浏览器或并行运行时。`
};

interface ParsedSkill {
  readonly name: string;
  readonly description: string;
  readonly content: string;
  readonly userInvocable: boolean;
}

function frontmatterValue(frontmatter: string, key: string): string | undefined {
  const lines = frontmatter.split(/\r?\n/u);
  const index = lines.findIndex((line) => new RegExp(`^${key}:\\s*`, "u").test(line));
  if (index < 0) return undefined;
  const raw = lines[index]?.replace(new RegExp(`^${key}:\\s*`, "u"), "").trim();
  if (raw === undefined) return undefined;
  if (raw === ">" || raw === "|" || raw === ">-" || raw === "|-") {
    const values: string[] = [];
    for (const line of lines.slice(index + 1)) {
      if (/^\S/u.test(line)) break;
      values.push(line.trim());
    }
    return (raw.startsWith(">") ? values.join(" ") : values.join("\n")).trim();
  }
  if (raw.startsWith("\"") && raw.endsWith("\"")) {
    try { return JSON.parse(raw) as string; }
    catch { return raw.slice(1, -1); }
  }
  return raw.replace(/^['"]|['"]$/gu, "");
}

export function parseBundledSkill(source: string): ParsedSkill {
  const match = FRONTMATTER.exec(source);
  if (match?.[1] === undefined) throw new Error("Bundled skill is missing YAML frontmatter.");
  const name = frontmatterValue(match[1], "name");
  const description = frontmatterValue(match[1], "description");
  if (!name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(name)) throw new Error("Bundled skill has an invalid name.");
  if (!description) throw new Error(`Bundled skill "${name}" has no description.`);
  return {
    name,
    description,
    content: source.slice(match[0].length),
    userInvocable: frontmatterValue(match[1], "user-invocable") !== "false"
  };
}

export function dshSkillContent(name: string, content: string): string {
  const override = DSH_SKILL_OVERRIDES[name];
  const native = DSH_NATIVE_SKILLS[name];
  return `${DSH_SKILL_BRIDGE}${override === undefined ? "" : `\n<skill-specific-dsh-override>${override}</skill-specific-dsh-override>`}\n\n${native ?? content}`;
}

export function defaultBundledSkillRoot(): string {
  return bundledKnowledgePath(import.meta.url, `${OH_STORY_KNOWLEDGE_ROOT}/skills`);
}

function createBundledSkillProvider(
  providerName: string,
  skillRoot: string,
  content: (name: string, source: string) => string
): SkillProvider {
  const root = resolve(skillRoot);
  return {
    name: providerName,
    async list(): Promise<readonly SkillCandidate[]> {
      const directories = (await readdir(root, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort();
      return Promise.all(directories.map(async (directory): Promise<SkillCandidate> => {
        const path = join(root, directory, "SKILL.md");
        const parsed = parseBundledSkill(await readFile(path, "utf8"));
        if (parsed.name !== directory) throw new Error(`Bundled skill directory "${directory}" does not match name "${parsed.name}".`);
        return {
          name: parsed.name,
          description: parsed.description,
          invocation: { modelInvocable: true, userInvocable: parsed.userInvocable },
          provider: providerName,
          source: "bundled",
          resourceBase: { kind: "directory", path: join(root, directory) },
          rank: BUNDLED_SKILL_RANK,
          locator: pathToFileURL(path),
          path
        };
      }));
    },
    async get(candidate): Promise<SkillDefinition | undefined> {
      if (candidate.provider !== providerName || typeof candidate.path !== "string") return undefined;
      const path = resolve(candidate.path);
      if (!isStrictlyInside(root, path)) {
        throw new Error("Bundled skill locator escaped the packaged skill root.");
      }
      const parsed = parseBundledSkill(await readFile(path, "utf8"));
      if (parsed.name !== candidate.name) return undefined;
      return {
        name: parsed.name,
        description: parsed.description,
        invocation: { modelInvocable: true, userInvocable: parsed.userInvocable },
        provider: providerName,
        source: "bundled",
        resourceBase: { kind: "directory", path: join(root, parsed.name) },
        path,
        content: content(parsed.name, parsed.content)
      };
    }
  };
}

export function createOhStorySkillProvider(skillRoot = defaultBundledSkillRoot()): SkillProvider {
  return createBundledSkillProvider(STORY_PROVIDER_NAME, skillRoot, dshSkillContent);
}
