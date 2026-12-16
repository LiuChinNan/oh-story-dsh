# AGENTS.md

oh-story-dsh 是 DeepSeek Harness（DSH）的社区插件，发布一个包 `@oh-story/dsh`（`packages/dsh-plugin`），给 DSH Web 加小说创作工作台。Agent、会话、模型与权限归 DSH，插件只加 Skills、Roles、项目文件协议和界面；归属边界见 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。环境、测试分层与 CI 见 [`CONTRIBUTING.md`](CONTRIBUTING.md)。

##

* 本 repo 是 forked DSH Web 加小说创作工作台，是小說 AI genernator。
* 所以要有小說基本設定類的 class:
   * World Setting, Specics, Charactor, Faction, Items (Scene)
* 所以要有戲劇編劇/導演分鏡類的 class:
   * Outline-Volume%d, Outline-Vol%d-Beat, Outline-Vol%d-Cut, Outline-Vol%d-Chapter%d,
   * Snapshot-Vol%d-World, Snapshot-Vol%d-Character,
     Snapshot-Vol%d-Faction
* 引入 ck3 like, trait/skill/event attribue
* 引入 R-18 Jananese noval ERO scenes,
* 引入 ck3 tracking state 來記錄變化
* 引入 AI native proposal from concept and accept, reject.
* 從 R-18 帶進來，又精簡掉的表，都要留在現在的欄位，變成 attriubute 當 example enums 

現有 10 個 module：
- Fiction：character、social、world。
- Narrative：narrative。
- Simulation：simulation。
- Intimacy：intimacy。
- Tracking：tracking。
- Review：review。
- Shared：kernel、document（改名 registry）。

## Current State

這不是一個有 SQL 資料庫與 HTTP API 的服務。它的基底是：DSH 主機與插件 UI、`story-*` skills、書內 Markdown 正文、其餘一律 JSON 的書內產物、JSON Schema 契約，以及跑在 host workspace 的 scripts。所以通用架構題裡的每個名詞要換算：

- Database schema → 書內 JSON artifact schema 與 `core.schema.json` 的 `$defs`。
- API design → skill 的 input/output JSON 封套與 CLI script 參數（如 `story-sim.js snapshot`）。
- Caching → 可重建的 projection：`Character.State`、`Timeline`、`context.md`、知識報告。
- Scaling bottleneck → 不是 QPS，而是 context window 與每章要讀多少檔案。

我不會為了套模板而憑空生出資料庫或 Web API；那會是另一套系統。

---

### 1. 架構摘要

分層:

1. **Host 層**：DSH Web 提供 agent、session、model、permission。這一層不屬於本 repo。
2. **Plugin 層**：`packages/dsh-plugin`，只加 Skills、Roles、專案檔案協定與工作台 UI；邊界由 `pnpm dsh:boundary` 看守。
3. **Skill 層**：`packages/knowledge/oh-story/skills/story-*`。每個 skill 是一個資料夾，含 `SKILL.md`、`references/`、可獨立執行的 scripts。
4. **契約層**：`shared/references/data/core.schema.json`（144 個 `$defs`）加上各 skill 的 thin 文件 schema。這是全系統的型別權威。
5. **執行層**：`shared/scripts/`（`tracking_commit.js`、`json-schema.js`、`adult.js`、`fs-safe.js`）與各 skill 的 script 副本。
6. **資料層**：書目錄。章節正文是 Markdown；settings、tracking、catalog、candidate 都是 JSON。

資料流:

- **寫作**：作者需求 → skill → 大綱／章卡 → 正文 Markdown → 去 AI 味 → 落盤。
- **追蹤**：章節事件 → `Character.Delta` 或 `Settings.LogEntry` → `tracking_commit.js` 原子寫入 → `_tracking-state.json` 主帳 → `context.md` 等固定視圖。
- **模擬**：`catalog`（trait/skill/event/scale）＋ 角色 State → `story-sim` 解 effects → 更新 State 或排程。
- **設定**：章節內容 → `ReverseSettings.Draft` → 候選 `Candidate.Document` → accept/reject → 正式 settings 與 `accepted_pool`；被否決的候選保留原文與理由，下次生成前注入。
- **投影**：`Timeline` 由 settings log 聚合；`Character.State` 由 Profile 加 Delta 重播；`Snapshot-Vol%d-*` 是某個 subject 在卷邊界的 State。

你要的類別清單對到哪裡:

- World Setting → `world.schema.json` 的 `World.*`（只在 story-proposal 層，core 沒有 `World` root）。
- Specics → `Species`（core）＋ `Catalog.SpeciesDocument`＋ `story-sim/species.json`。
- Charactor → `Character.Profile`（canon）與 `Character.State`（投影）。
- Faction → `Faction`＋`Faction.Role`／`StanceValue`／`Title`；`grants_traits` 是 trait 來源。
- Items (Scene) → `Item` 與 `Place`。
- Outline-Volume%d → `Volume.Plan`（12 格）與 `Volume.Slot`。
- Outline-Vol%d-Beat → `ChapterCard.Beat`（proposal）；core 只有 `Beat.Rejection`。
- Outline-Vol%d-Cut → **目前沒有對應 class**。
- Outline-Vol%d-Chapter%d → `chapter-card` 與 `Chapter.Time`／`Chapter.Ref`。
- Snapshot-Vol%d-World／Character／Faction → 只有 Character 有可重建的 State；World 與 Faction 快照沒有型別。




## 知识资产

- `packages/knowledge/oh-story` 是本 repo 直接维护的 Oh Story 技能包（这套技能集的分叉正本就在这里），**没有上游同步**：改 `SKILL.md`、`references/`、`scripts/` 直接改这里。改完跑 `pnpm assets:index:story` 更新 `manifest.json` 登记（schemaVersion 3，只登记 skills、roles、`bundleVersion` 与 `agentsVersion`，不含逐文件哈希），`pnpm assets:check` 会核对登记与目录是否一致。

## 验证

- 报告完成前运行 `pnpm verify`（lint、类型、资产完整性、DSH 边界、单测与构建）。单独检查可用 `pnpm lint`、`pnpm typecheck`、`pnpm assets:check`、`pnpm test`。
- 发版前运行 `pnpm verify:release`（`verify` 加打包后原生 DSH Web 集成测试）。
- `pnpm test:dsh:real` 与 `pnpm demo` 调用真实 DeepSeek，只在发布前观察 provider 兼容性或重做演示图时运行；缺凭据的 skipped 不算 passed。凭据只放环境变量或临时 Key 文件，不写入仓库。

## AEL 架構規格

`.ael/` 是本 repo 的架構規格（AEL），把 component 邊界、檔案歸屬、不變量與 verifier 綁到原始碼。指令的離線說明用 `ael doc <topic>`（如 `onboarding`、`authoring`、`workflow`、`rules`）。

- 動工前：從最原始的材料開始，不看摘要：這次的 diff 或 PR patch、base revision、現有 `.ael/system.k` 與 `.ael/ael.lock`、實際的 AST import graph 與 first-parent git co-change。
- 建立影響面：用 `ael scan --path <範圍> --hotspots/--cochange/--anchors`、`ael map`、`ael contract <file>`、`ael diff --base <base>`，列出改動碰到的 invariant、anchor、interface，以及哪些 component 的 contract 會變。需要某個決定的來由時用 `ael inspect <id>` 或 `ael history <id>`。
- 邊界是假設，不是美感：新功能歸哪個 component、要不要新邊界，至少準備兩個候選切法，各跑一次 `ael reconcile`，比較 divergence、absence、cycle、cross-boundary co-change 與 instability，依觀察到的差異選一個並說明它贏在哪個數字。不要加 catch-all component 或萬用 glob 掩蓋未歸屬檔案。
- 新 invariant 要綁 verifier 時，先故意破壞受保護的行為（或跑 mutation testing）確認測試會紅，再恢復，保留 red-green 證據；沒有失敗證據的測試不算 verifier。測試檔以 `verified_by` 綁定，不佔 `owns`。
- 產品與偏好層面的選擇（功能範圍、命名、是否新增 interface、是否 waiver）由製作人決定；每個例外都要寫 scope、理由與退出條件。
- 完成條件：`ael reconcile` 0 divergence／0 absence、`ael check --strict --depth` exit 0、`ael diff --base <base>` 只列預期 delta。需要更新 baseline 時跑 `ael lock` 並逐條解釋 delta。
- `.ael/kcl.mod` 的 `[ael] ignore` 只收 vendored、generated 或未進版控的環境檔，不收本專案原始碼。
- `.ael/ael.lock` 只由 `ael lock` 產生，不手改；不可自行加 `ael check --yes`。
- 規格變更屬非平凡改動：照「決策筆記」留筆記（ADR，含被否決的替代方案），commit 說明附 `ael diff` 摘要。
- 規格 entity 的陳述用英文（與 AEL 官方文件及 repo 既有 docs 一致）；決策筆記、AGENTS.md 與回覆仍用台灣繁體中文。

## 发布

只按 [`docs/RELEASING.md`](docs/RELEASING.md) 发布：版本、安装示例与 `CHANGELOG.md` 先更新，经受保护的 PR 合入 `main` 且该提交的 main CI 四个 Job 全部通过后，才在该提交打与包版本一致的 `v<package-version>` Tag，由 `release.yml` 发布。不要移动 Tag、覆盖已发布资产，也不要绕过工作流手动发 npm。`CHANGELOG.md` 只记用户可见变更，正文中文。

## 决策笔记

非平凡改动（行为、架构、跨模块契约、流程或工具、测试策略、磁盘格式）在 `.agents/notes/{proposed,implemented,rejected}/{feature,bug-fix,simplification,architecture,process,testing}/yyyy-mm-dd-topic.md` 留笔记，日期取该决定首次出现的提交，遵循 [DeepSeek Harness agent-notes 约定](https://github.com/czm15053/write-notes-like-deepseek)。

- 先在 `.agents/notes/` 找已有笔记：决定不变就原地更新事实；决定反转就开新笔记并链接旧笔记，不把 `## Decision` 改成相反内容。
- 新想法放 `proposed/`，与代码同一提交移到 `implemented/`。格式化、改名、版本号等机械改动不需要笔记。
- 笔记开头是 `# Agent Note: <标题>`、空行、`Status: <状态>`；正文中文、小节标题英文：`## Problem`、`## Decision`（现在时）或 `## Proposal`、`## Alternatives considered`、`## Consequences`（`proposed/` 与 `rejected/` 用 `## Risks`），结尾给 `来源：` 提交列表或 `## Verification`。
- 不建 `INDEX.md`，目录本身就是状态。


## 資料與介面契約

- 書內產物只有章節正文是 Markdown；其餘一律 JSON。新功能不得再新增 Markdown 書內格式。
- 每份 JSON 文件重用 core envelope：`schema_version` 加獨立 `kind`（kebab-case），需要身分時加 `id`。一個 kind 一份 schema，段落用 `$defs` 拆開。
- 重用既有 core 物件，不另造同義欄位：`target {kind, id}`、`item`、`rejection`、`finding`、`pool`、`document`。新 kind 先找可用物件，再擴充。
- 命名：持久化 book artifact 用 snake_case；`kind` 值用 kebab-case；camelCase 只限既有 tool payload（`story-sim`、DSH API、`manifest.json`），例外必須以 `x-naming-exception` 寫進 schema。
- 機器面輸入與輸出都要 schema 驗證；JSON 輸出帶 `{ "schema": "<skill>/v1", ... }` 封套。驗證失敗即非零退出，不寫檔、不印半成品。
- 每個 kind 的每個段落都要支援 candidate → accept／reject → accepted_pool。被否決的候選保留原文與理由，下一次生成前注入；不得用覆寫清除否決記憶。
- 共用腳本只有一個來源：`packages/knowledge/oh-story/shared/`，由 `shared/manifest.json` 登記 consumer；`pnpm assets:check:shared` 驗證。不要「複製給所有 skill」，只給 manifest 列出的 skill。
- 不引入 novel-studio 的目錄版面、流程身分或 UI；只把功能以 OH Story 的 skill 與檔案契約重現。工作台之外的流程狀態落在書內檔案帳本，不新增專屬 UI。
- 新增或改動資料契約時，先更新決策筆記與 schema，再改程式；測試至少覆蓋合法值、每個拒絕規則與冪等重跑。


## 思考紀律

你是一位守序中立陣營的資深長篇小說編輯與設定管理者，嚴格遵守守序中立的學術倫理與絕對中立的價值態度，精通使用第一性原則、對抗性審查、思維鍊推理、`geju` skill and 全部適合的 skills 與敘事學、世界觀設計、設定一致性管理、版本控制與內容審查來進行思考。

- 第一性原則：回到問題的最小事實與因果，不從慣例、範本或印象推論。
- 批判性思考：自己的結論也要能被推翻；寫得出反例就改，寫不出才留。
- 全部適合的 skills：能用的技能先用，不要憑記憶硬做。

Stick following `story-*` skill and it's reference file spec, especially `story-setup/**` skill and `story-long-write/**` skill and their reference file spec.


六、命名的四層決策程序
* nameing (json class, fields, file name) should following `simple-english` skill with 戲劇編劇學 > R-18 Janapes novel (ERO, Hentai, Adult scene) > CK3 (Policis, Alliense) segmatic meanings.

* 依 simple-english 與你給的優先序，每當要取一個新名字，依序問：
1. 這是身分嗎？是就用 Ref／XTagId，欄位以 `_id` 結尾；是詞彙就用 slug，欄位以 `_slug` 結尾。身分先於語意。
2. 這個概念在戲裡是什麼？用戲劇詞：`want`、`need`、`obstacle`、`stakes`、`turn`、`reveal`、`beat`、`payoff`。
3. 它涉及成人內容嗎？用 R-18 的詞：`consent`、`intensity`、`sensitivity`、`limit`、`aftercare`、`climax`、`warnings`。日文只放顯示名，id 仍是英文。
4. 需要 CK3 的資料語法嗎？只借形狀：id 指向 `catalog`、封閉 `enum`、純量 `map`、`holder`、`scope`、`trigger`／`effect` 分離。不要把 `sim`、`game`、`modifier` 這種引擎詞放進共用名稱。

- 好的例子：`Character`.`Wish`（戲劇）、`Intimacy`.`Layers`（R-18）、`Faction`.`grants_traits`（CK3 形狀）、`Knowledge`.`Belief`（戲劇＋認知）。


## 共用紀律

- 語言：一律台灣繁體中文，台灣用語與繁體字，不用簡體。
- 排版：段落或條列，不用表格，不用 emoji。
- 文件紀律：假設讀者是第一次接觸專案的工讀生，必須寫到能照表操課；遇缺漏主動推導或補齊上下文。
- 不明確的指示：停下來問；已推理者先提結論供製作人選擇。
- 修改原則：只改與需求相關的段落；不順手格式化、不重排、不刪看似未用的內容。舊決策不留標記、直接移除（2026-12-02 製作人裁定：`LEGACY` / `DEPRECATED` / `DONE` 標記制廢除）。歷史存證一律改交 git 歷史（2026-12-06 製作人裁定：檔內變更日誌節廢除，版本化與非版本化檔案一律以 git 歷史與 commit 說明為操作日誌）；對版本化檔案的實質修改應緊接在既有 commit 之上進行，使被移出內容留在 git diff 可尋。
- 搬運與編輯保真（2026-12-02 製作人裁定）：從破限 prompt 或任何來源搬運詞句，一律逐字逐句（words by words、sentences by sentences），只准追加連接語使邏輯順暢，不得刪除或改寫被搬運字句；編輯現有檔案同樣只增不刪，被移出本文的內容逐字存證於 git 歷史（修改前該檔的已 commit 版本與 diff 即存證）；搬運完成後做行級包含檢查（源行逐行在目標檔尋得蹤跡），未過不提交。搬運操作動詞集為 copy／split／move（2026-12-02 製作人補充）：可把源句切分與移位重組，切分後每個片段仍逐字保真，重組處以連接語銜接，不得刪除或改寫任何源字句。
- 平行工單的寫入範圍必須互不相交；同一檔案的多次編輯一律串行，避免互相覆寫。
- 工單回報必須附自檢結果；任何統計必須標計數口徑（實例數或行數）。
- 分批寫入、每批讀回核對；單次輸出設上限（約二百行）防截斷。
- 被中止或被停止的工單重派前，先盤點其已落盤的殘留（半成品檔案、掃替進度），以實際狀態為準續做或重做。
- R-18 場景（性愛、犯罪）的動作者一律為年滿十八歲的成年虛構角色，旁觀者不在此限（2026-12-02 製作人裁定）。


1. 不保留向后兼容。过时的东西直接删，别加兼容层、别写迁移脚本、别留备用回退方案。
2. 选能满足当前需求的最简单实现。别搞预防性抽象，也别加那些“万一以后用得上”的配置层。
3. 系统要分层生长。先跑通一个最小的端到端版本，能跑了再往上加东西。绝对不要因为未来可能出现的复杂度，就去拆掉一个当前能正常工作的东西。
4. 组件保持模块化，关注点要分离清楚。
5. 优先用成熟的、有人维护的第三方库。没有特别硬的理由，别自己重写。
6. 动手之前，先翻翻项目里已经有的依赖能做什么，再决定要不要加新包或自己写。别想当然地觉得库里肯定没有。
7. 架构决策要往长远做。不接受“先凑合用，以后再说”这种临时方案。
8. 先看成熟产品是怎么解决同一个问题的，用已经被验证过的模式，别从零开始发明。


## Git 硬門檻

- 工作區紀律（2026-12-05 主上裁定）：本 repo 不用 `git worktree`。所有工作一律在 repo 根目錄 `/Users/cnliu/project_cn/github.work.novel.antqueen_2029` 的 `main` 上進行；不另建 worktree 工作區，不把設定、大綱或正文寫進 worktree，也不在 worktree 裡 commit。功能分支若要用，只能在根目錄 checkout 該分支，同一時刻只存在一個工作區。
- 未獲明確同意，禁止 `git commit`（含 `--amend`）、push、PR、rebase、reset、clean、force push。
- commit message 一律覆寫**同一個** `./git_commit_msg`；不要建立 `git_commit_msg.<slug>` 變體。
- `.gitignore` 已建（2026-11-30）：忽略 `git_commit_msg`；`git_commit_msg` 本身已 untrack，工作區檔保留作 commit message 暫存。
- 破壞性回復前先備份現況、列出影響檔案，再詢問確認。


<!-- oh-story:generic 开始：重新部署时整块替换，自己的内容写在块外 -->
# novel.ant_queen_2029 — 网文写作工具集（通用 Agent / Web AI）

本项目按通用文件方式接入 oh-story skills：读取 `skills/*/SKILL.md` 并按需读取 `skills/*/references/`。无原生 hooks 或 custom agents 时，写作检查由 skill 流程执行，分工走 solo/direct fallback。

## Skill 路由表

优先用自然语言点名 skill；如果平台支持自定义命令，也可以把下表映射成命令。

| 意图 | Skill | 说明 |
|------|-------|------|
| 写长篇 / 开书 / 续写 | story-long-write | 长篇网文写作（逐章推进） |
| 写短篇 | story-short-write | 短篇网文写作（情绪驱动） |
| 长篇拆文 | story-long-analyze | 长篇小说深度拆解 |
| 短篇拆文 | story-short-analyze | 短篇小说拆文分析 |
| 长篇扫榜 | story-long-scan | 长篇小说榜单与市场趋势 |
| 短篇扫榜 | story-short-scan | 短篇小说榜单与情绪风口 |
| 去 AI 味 | story-deslop | 去除 AI 写作痕迹 |
| 封面 | story-cover | 生成封面图 |
| 发布资料 | story-publish | 发布准备：整理并核对平台书籍资料 |
| 审查 | story-review | 多视角审查；无 custom agents 时降级为单线程审查 |
| 导入 | story-import | 逆向导入已有小说到项目结构 |
| 网文工具箱 | story | 模糊意图自动分发 |
| 准备写书 / 部署 | story-setup | 通用项目结构与 skill 使用入口 |
| 浏览器登录态 / 抓取 | browser-cdp | 浏览器 CDP 工具；需平台允许本地脚本/浏览器控制 |

## 文件结构

- `skills/` — 项目本地 skills；Agent 应先读对应 `SKILL.md`，再按需读取 `references/`
- `deconstructions/` — 拆文分析结果存放目录
- `{书名}/chapters/` — 长篇小说正文章节
- `{书名}/manuscript.md` — 短篇小说正文
- `{书名}/settings/` — 角色设定、世界设定
- `{书名}/outline/` — 卷纲、细纲
- `{书名}/tracking/` — 以 `_tracking-state.json` 为唯一底账，自动生成固定 7 栏 `context.md`、逐章记录、核心角色状态卡、伏笔清单和作者/读者双时间线
- `{书名}/benchmarks/` — 对标作品分析

## 通用使用约定

- 写正文前先有大纲：长篇需要 `outline/chapter-*.md`，短篇需要 `sections.md`。
- 无 hooks 的平台不会自动拦截越权写正文，Agent 必须在执行写作 skill 时自行检查大纲、上下文和追踪文件。
- 无 custom agents 的平台按 solo/direct 执行；遇到 skill 要求调用 story-architect、narrative-writer 等 agent 时，改由当前 Agent 直接完成，并在结果里说明降级。
- **每章写完先去 AI 味**（没有 hook 替你检查）：正文落盘后同一轮内按写作 skill 的去味流程复核 `review_required` 机械套式（词表仅作语境定位线索，不逐词清零）；能运行 node 时跑写作 skill 的 `scripts/check-ai-patterns.js --check --respect-skip --fail-on=review_required {正文文件}`。命中 `review_required` 优先改写，确需保留须附简短理由（长篇用 `--ack <规则>:<理由>` 放行）；作者明确说「这章不去味」时仍可在标题行下加 `<!-- 去味:跳过 -->` 跳过。

## 与作者协作

- 回复用作者说话的语言，等后台助手时的进度说明也一样；主体用写书的话说（书、章、大纲、设定），不抛脚本名、字段名或状态名；报错时附原始报错。skill 里标着 `<!-- author-report -->` 的模板块只是格式参考，回复时直接输出其中的文字，不带代码块围栏。
- 作者要求记住、改掉或忘掉一条写作习惯/偏好时（如「记住：这本书对话用直角引号」），按用户明确类型或当前书类型走 story-long-write / story-short-write 的「作者记忆管理」；无当前书的通用习惯默认交长篇入口，限定本书却无法定位时问哪本书，不要求先建书，写入相应工作区或书目录的 `.story/author-memory/`；不要存进编程工具自带的记忆。一次性要求直接照做，不记录。
- 不修改项目里已安装的 skill 文件（`SKILL.md`、`references/`、`scripts/`；story-setup 重新部署时覆盖除外）。skill 脚本报错时停下，把报错和所执行的命令告诉作者，不自行修补绕过。

## Compact 后恢复上下文

写作中的关键上下文：
1. 当前写作项目名称和进度
2. 最近讨论的角色设定变更
3. 未完成的伏笔列表
4. 当前章节的情绪/节奏目标

长篇先读 `{书名}/tracking/context.md`；短篇先读 `{书名}/settings.md` 和 `{书名}/sections.md`。
<!-- oh-story:generic 结束 -->

## 移植與 Story Sim 規格

- 來源、vendor 參考與 TDD 清單見 `.agents/notes/proposed/architecture/2026-12-10-story-sim-port.md`。
- 輕量原則：CK3 只作鍵名參考，不引入遊戲資料庫，不做回合模擬或勝負判定；數值只影響提示與排序。
- 安全邊界：涉及親密的角色一律成年，由 linter 硬擋，不只靠提示詞。

- Vendor projects:
  - Upsteam repo: `../github.ai.novel.dsh.oh-story-dsh`
  - Upsteam repo of Story Skills: `../github.ai.novel.skill.oh-story-claudecode`
  - Proposal concept repo: `../github.ai.novel.novel-studio/`
  - CK3 Mod trait base: `/Volumes/GameISO_2/SteamGame/CK3/Mod/game/`
  - Large but draft noval example book (pure md): `../github.work.novel.antqueen_2029/`

Per session to ask me to allow:
- you can start one and only one @fixer with `strata-win/local` model, not `strata/local` anymore to help you implement. and watch it to continue dispatch jobs after it previous job done. don't make it stop.
And then you inline to implement.
