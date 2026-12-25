# AGENTS.md

oh-story-dsh 是 DeepSeek Harness（DSH）的社区插件，发布一个包 `@oh-story/dsh`（`packages/dsh-plugin`），给 DSH Web 加小说创作工作台。Agent、会话、模型与权限归 DSH，插件只加 Skills、Roles、项目文件协议和界面；归属边界见 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。环境、测试分层与 CI 见 [`CONTRIBUTING.md`](CONTRIBUTING.md)。

## 決策筆記與治理章節

本檔只管「這個 repo 怎麼開發」：決策筆記、AEL 架構規格、思考紀律、共用紀律（含 Git 硬門檻）。產品意圖見 repo 根的 `DESIGN.md`；資料契約、通用 Agent 模板與 session/vendor 路徑見 `docs/`（分别是 `docs/DATA-CONTRACT.md`、`docs/ARCHITECTURE.md` 與 `docs/OPERATIONS.md`）。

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

## 决策笔记

非平凡改动（行为、架构、跨模块契约、流程或工具、测试策略、磁盘格式）在 `.agents/notes/{proposed,implemented,rejected}/{feature,bug-fix,simplification,architecture,process,testing}/yyyy-mm-dd-topic.md` 留笔记，日期取该决定首次出现的提交，遵循 [DeepSeek Harness agent-notes 约定](https://github.com/czm15053/write-notes-like-deepseek)。

- 先在 `.agents/notes/` 找已有笔记：决定不变就原地更新事实；决定反转就开新笔记并链接旧笔记，不把 `## Decision` 改成相反内容。
- 新想法放 `proposed/`，与代码同一提交移到 `implemented/`。格式化、改名、版本号等机械改动不需要笔记。
- 笔记开头是 `# Agent Note: <标题>`、空行、`Status: <状态>`；正文中文、小节标题英文：`## Problem`、`## Decision`（现在时）或 `## Proposal`、`## Alternatives considered`、`## Consequences`（`proposed/` 与 `rejected/` 用 `## Risks`），结尾给 `来源：` 提交列表或 `## Verification`。
- 不建 `INDEX.md`，目录本身就是状态。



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



## Profile 命名規則

Profile 是容器，不是改名工具：把欄位搬進 profile 時，欄位名保持不變，只改路徑。Profile 名回答「這個元素上的哪個問題」，同名不必跨元素通用。

- 命名第一優先是該 domain 下最具代表性的名詞；同一個字可以在不同 domain 各用一次（`stance` 在政治與聲音各是該域的標準詞）。
- 衝突判準：同一個父物件裡，同名不同義才算衝突，必須改名或加限定；不同父物件的情境差異不是一詞多義。
- 不同元素可以用不同 profile 名：`Relation` 用 `narration`／`politics`，`Scene` 用 `move`／`politics`，`Character` 用 `voice`／`sexual`／`relations`。
- Enum 只在驗證器或寫作流程會分支時封閉；作者可擴充的詞彙用 slug 加 catalog，不用 `other`。
- 派生值不儲存：地位差由 `Faction.Title.level` 比較，不新增 `rank_tier`。
- 原文欄位（`text`、`body`、`register`）不拆；結構化投影放旁邊，原文保真。

參考：`.agents/notes/implemented/architecture/2026-12-22-domain-profile-ownership.md`、`docs/reference/schema-name-collisions.md`。

## Schema 的消費者是 AI writer（guide word 紀律）

**本 repo 的產出與消費單位是「整包 JSON 的鍵集合」**：schema、settings、tracking 檔的產出與 writer dump 的消費都以整包 key: value 為單位，整包中的每個 key 都是 guide word，模型看到 key 就要知道該寫什麼；不存在「另外為模型取一套鍵名」的轉換層。身分、slug、原始量測與驗證約束留給 validator，writer 收到的是同一份資料編譯後的散文投影，投影的 guide word 一律沿用 schema 既有的 JSON 路徑或鍵，中文域詞只作描述，兩個消費者分開供應。這條是已定紀律，不再逐案徵詢。

沒有人會指定 json key 來讀：整包 json 的 key: value 直接丟給 AI writer（小說／編劇／AV 場景寫作），不會有程式按欄位名取值後再組 prompt。因此：

- key 是 guide word：模型看到 key 就要知道該寫什麼。命名照「命名的四層決策程序」與 Profile 命名規則；戲劇詞（`want`、`turn`、`tell`）、R-18 詞（`aftercare`、`sensitivity`）優先於工程詞。
- value 是能直接貼進場景指導的散文指令；實例台詞（`sample_line`）這種 few-shot 錨點優先於抽象規則，規則散文只是輔助。
- slug 與 catalog 不能直接丟給 writer：dump 組裝時要編譯成散文投影（slug 是人類撰稿與驗證的中介，不是模型的輸入）。
- 衝突判準的半徑是同一個 context window：整包 dump 內，同名 key 不同義就會誤導模型；schema 的同名檢查按此擴大半徑。
- 派生量測（如 `speech_gap`）只以命名分級與敘述投影供應給 writer，不給原始數字。
- 驗證器驗的是人與工具；writer 收到的永遠是編譯後的 dump，兩個消費者分開供應。

參考：`docs/DATA-CONTRACT.md`（消費模型與 dump 組裝）、`field-glossary.json` 與 `schema-guide-rules.mjs`（guide word 的單一來源與軟化規則）、`.agents/notes/implemented/architecture/2026-12-25-culture-diction-speech.md`。

## 共用紀律

- 語言：一律台灣繁體中文，台灣用語與繁體字，不用簡體。
- 排版：段落或條列，不用表格，不用 emoji。
- 文件紀律：假設讀者是第一次接觸專案的工讀生，必須寫到能照表操課；遇缺漏主動推導或補齊上下文。
- 文件同步：每次 commit 前檢視 `docs/reference/schema-contexts.md` 是否需要更新（module 歸屬、context 成員、邊界現況），改 schema 或 module 歸屬時必須同步；kind 清單改動時同步 `docs/reference/kinds.md`（由 `scripts/build-kind-inventory.mjs` 產生）；名詞換算、分層與類別對照改動時同步 `docs/reference/repo-map.md`。
- Joern 掃描：修改前先掃描（`node scripts/joern-key-evidence.mjs`；Joern 或 CPG 不在時用既有 LIT dump 加 `--literals`）。每次 commit 後檢視 `scripts/joern-key-evidence.json` 與 `scripts/md-key-aliases.json` 是否需要更新，有改動就同步提交，不留過期證據。指令與 CPG 產生方式見 `scripts/joern-key-evidence.mjs` 檔頭。
- 程式碼知識圖譜：本專案註冊於 `codebase-memory-mcp`（MCP 伺服器）。理解結構時先用圖譜工具（`search_graph`、`trace_path`、`get_code_snippet`、`query_graph`、`get_architecture`），字面文字、設定值、註解與非程式檔才用 grep 或直接讀檔。引用任何檔案前先對所有證據路徑呼叫一次 `check_index_coverage`；覆蓋部分、跳過、排除或過期時，直接讀取回報的未覆蓋範圍再下結論。`project` 一律用 `list_projects` 的 `root_path` 含本工作目錄的那筆名稱，不要用 repo 或資料夾名。子代理不繼承 MCP 存取：派工時把 project、qualified symbol、路徑、呼叫鏈證據與覆蓋狀態寫進任務內容。
- 有待確認的時候，先提供 proposal 再問我：已推理的先給結論與理由；proposal 要寫清要確認的事實、每個選項、各自代價與建議，然後才問。這條只管「有待確認」的情況，其餘仍照自動繼續。不要只丟一個問題，也不要在 proposal 之前先問「可以開始嗎」。只有會改動 repo、或不可逆的行動才先確認；禁止宣告要做卻停下：說「直接做」就要在同一回合做完，做不到就改成先給 proposal。
<!-- rule:confirm-first scope="uncertain-only" precedence="auto-continue" forbid="announce-then-stop,ask-before-proposal" -->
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


## Fixture 與長篇流程

- 長篇流程的順序是硬性的：先設定世界，再設定 faction，再設定 character，再設計 R-18 sequence、beats 與 knows/secrets（先驗大綱），最後寫正文，再 update tracking。不得先寫正文再回填大綱或設定。
- `scripts/demo-fixtures/story/` 的 sub fixture 是 overlay：`overlay.json` 的 `base` 指向底册，`remove` 只能列底册真的擁有的路徑，且不得同時 remove 與提供同一路徑。測試見 `scripts/tests/fixture-overlay.test.mjs`。
- fixture 裡不得放 `.story/work`；`tracking/` 的條目 JSON（`characters/`、`foreshadow/`、`timeline/`、`factions/`、`world/`）與 `_tracking-state.json` 的 `context` 段由工具生成，不手改。舊的 `context.md`、`foreshadow.md`、`timeline/*.md` 視圖已退役，提交器遇到就刪除；人要讀狀態跑 `tracking_query.js context`。
- 改過章節正文或追蹤條目後，必須同步 `wordcount_records` 的 `body_md5` 與 `manifest` 的 md5，否則 `tracking_commit check --strict` 會紅。
- 一次只派一個 fixer；指定模型前先用 models 工具查證 providerID/modelID。
- overlay fixture 的 `book_lint` 必須跑在 `fixtureDir()` 載入後的具現目錄，不得跑在 fixture 目錄本身（fixture 缺底册第 1–8 章，直接跑會誤報 J007）。
- 正文動筆前必須先跑大綱驗證；每章的 `intimate_plan.tags` 要能在該章正文逐條對上。
- 正文與 md 視圖的語言純度由 `scripts/tests/fixture-language.test.mjs` 守：不得有拉丁詞、越南文聲調符號或已洩漏過的簡體字。
- 重跑工具前先清掉上一次的 draft 與工作目錄：`draft --out` 不會覆寫既有檔案，讀到舊草稿會讓後續步驟以過期的 delta 失敗。

## Git 硬門檻

- 工作區紀律（2026-12-05 主上裁定）：本 repo 不用 `git worktree`。所有工作一律在 repo 根目錄 `/Users/cnliu/project_cn/github.work.dsh.oh-story-dsh` 的 `main` 上進行；不另建 worktree 工作區，不把設定、大綱或正文寫進 worktree，也不在 worktree 裡 commit。功能分支若要用，只能在根目錄 checkout 該分支，同一時刻只存在一個工作區。
- 未獲明確同意，禁止 `git commit`（含 `--amend`）、push、PR、rebase、reset、clean、force push。
- commit message 一律覆寫**同一個** `./git_commit_msg`；不要建立 `git_commit_msg.<slug>` 變體。
- `.gitignore` 已建（2026-11-30）：忽略 `git_commit_msg`；`git_commit_msg` 本身已 untrack，工作區檔保留作 commit message 暫存。
- 破壞性回復前先備份現況、列出影響檔案，再詢問確認。



