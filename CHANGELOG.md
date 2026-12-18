# Changelog

本文件记录 `@oh-story/dsh` 的用户可见变更。

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

小节名使用 Keep a Changelog 的六个英文类别（`Added` / `Changed` / `Deprecated` /
`Removed` / `Fixed` / `Security`），正文为中文。收紧到会拒绝旧输入的改动记入 `Changed`。
同步上游时写清上游版本号与提交，便于定位。

## [Unreleased]

### Added

- **每本書自己的 story-sim catalog**：書內 `.story/story-sim/` 可放同名 catalog 檔（traits、skills、events、factions 等），以 id 為鍵疊在內建預設上；同 id 逐欄位深合併、新 id 追加，`remove_id_list` 可移除內建項目（指向不存在、重複、跨清單歧義或同檔覆蓋衝突的 id 會失敗）。`--data` 仍是整份取代。每本書因此有自己的 trait、skill 與 adult terms。
- **story-sim 的 `resource` 動態修飾**：`dynamic_traits` 新增 `resource` kind（`money`／`power`／`influence` 加整數 `amount`，只有 `money` 可為負），`plan apply` 會把事件效果寫進角色資源；`job` 的 `employer` 也由驗證器檢查。
- **追蹤生活狀態的條目檔投影**：`story-proposal` 新增 `tracking_project.js`，從追蹤主帳投影單一角色到 `tracking/characters/<名>.json`，用 `tracking-character` schema 驗證、重跑冪等、主帳不動；預設乾跑，`--apply` 才寫，既有檔案不同則衝突、需 `--force`；`--all` 投影全部角色，`--strict` 遇到衝突退出 1。`views` 也優先讀角色條目檔，沒有才回頭投影主帳；追蹤提交時會同步寫出角色的 `tracking-character` JSON（帶 `origin: tracking-commit`），與 Markdown 視圖同源；讀取端只信任這個來源的條目檔，舊遷移產物即使含「无」占位也不會覆蓋主帳。伏筆與時間線也各寫一份條目檔，主帳改為只寫位置與帳務（`characters`、`foreshadow`、`timeline` 不再寫入），`loadState` 會從條目檔重建；`book_lint` 同時接受新舊兩種主帳形狀。
- **工作台總覽的提案狀態**：`story-flow` 讀取書內 `.story/proposals/` 的提案並投影成步驟狀態。被否決或部分接受的提案會擋住該步驟，總覽提供「處理提案」入口；待決提案標為「提案待決」但不擋路；章節提案只影響它指名的章。
- **提案帳本的近似重複防線與重試簡報**：`story-proposal` 除了完全相同內容指紋，還會用 token shingle 的 Jaccard 相似度擋下改寫後的近似重提（門檻 0.8）；作者可在 item 附 `override_reason` 明示要看改寫版，理由與時間記進提案紀錄。新增 `retry --node --reason`，列出上次被否決的項目與理由加新方向，不改帳本。
- **角色設定到追蹤的回寫管線**：`character-designer` 從 prompt 產生 `settings/characters/<slug>.json`，`story-sim.js derive` 投影成 `tracking/personal` 初值（單向、冪等、等級只升不降）；`story-long-analyze` 讀完既有章節後把證據寫成 `state-changes`，`story-sim.js replay` 依章節順序重播、比對磁碟狀態並列出漂移，確認後才 `--write`，要改書仍走 `story-proposal`。`agents_version` 49 → 50。
- **角色狀態容器**：角色檔改用 `static_traits`（每項可帶 `awareness` 自己知不知道與 `visibility` 別人知不知道）與 `dynamic_traits`（`skill`、`condition`、`job`、`faction-role`、`student`、`scene`、`location`）；`wishes` 可標知情程度；移除 `resources` 記帳。`ability` 仍是獨立的六項天賦分數。卷綱可 `plan accept`／`reject`／`brief`，並用 `plan apply` 把事件效果推進角色狀態。
- **共用 core 型別**：`Awareness`、`Visibility`、`StaticTrait`、`Wish` 進 `core.schema.json`，所有 `story-*` 共用同一份定義。
- **角色初值（static traits 與 skill traits）**：`character-designer` 助手定角色卡時會載入 story-sim 的特質與技能目錄，提出 2–4 個既有 static traits 與 2–3 個開場 skill traits（等級 1–2、`learned_chapter: 0`），寫成角色卡的「## 初值」段落，再由主會話寫進 `tracking/personal/<slug>.json` 並用 `check-state` 驗證；`agents_version` 48 → 49。
- **story-sim 的 CK3 式角色／派閥／場景記憶**：角色狀態新增六項能力（diplomacy、martial、stewardship、intrigue、learning、prowess），外貌新增身形、聲音與可辨識特徵；關係新增種類與結盟內容（婚姻／防禦／進攻、接受度、義務、是否破裂）；派閥新增種類、首領、成員、影響力、立場、訴求與行動名目；新增 `scenes` 資料模型（地形、屬性、五感）。只借 CK3 的鍵名與概念，不做回合模擬或勝負判定。
- **章節結構與鍵名對照的 presets 檢查**：`references/data/presets/` 收 8 個章節結構範本與 frontmatter／JSON／指紋／DNA／骨架鍵名對照，`story-lint.js` 的 `presets` 檢查會擋節拍未滿 100%、重複 id、與原生鍵相撞及一鍵多源。
- **`story*` skill 的 JSON 輸入輸出契約**：18 個 `story*` skill 各自有 `<skill>-input`／`<skill>-output` schema 與 `SKILL.md` 受管區塊。流程固定：整理需求成 input JSON、逐項補問缺漏、用 `json-schema.js` 驗證、只輸出 output JSON；缺資訊時 `status: needs_input` 並列 `questions`。會改到書的結果先寫成 `story-proposal`，`output.proposal_id` 指向它，`status: pending_accept`，作者 accept 後才套用。
- **確定性變更分類器**：`shared/scripts/classify-change.mjs` 分發到全部 18 個 `story*` skill。輸入一組 `{ target, op, before, after }`，輸出固定排序的 `{ schema, mutates, proposal_required, categories, reasons }`；是否改到書由程式判定，不靠模型逐字讀。
- **Schema 雙語說明與欄位詞彙表**：`shared/references/data/field-glossary.json` 是欄位名的單一來源，`annotate-oh-story-schemas.mjs` 把「中文 / English」寫進每份 schema 的 `description`；L008 要求每個 property 都有說明。
- **API 類別圖**：`scripts/build-api-diagrams.mjs` 從 schema 產生 `docs/api/index.html`，21 張 Mermaid classDiagram，含欄位說明、戲劇意義與小說化用；`pnpm docs:api:check` 防漂移。
- **新增 `story-proposal` 技能**：候选提案帐本。AI 只写提案，作者可全部接受、部分接受或否决；被否决的提案永久保留，下次生成前注入「不要重提」清单，并以 target 加内容指纹硬挡完全相同的重提。target 是逻辑身分（`character:林晚`、`outline.volume:2`、`chapter:12`），不是路径。附 `pool`（每个段落的 candidates、accepted_pool、current）与 `materialize`（把 accepted_pool 物化成各 kind 的 JSON 文件）。
- **新增 `story-bible` 技能**：设定集索引与一致性检查。扫描角色、势力、世界观条目，产生 `settings/_index.json`（`kind: "setting-index"`），并报告档名与 frontmatter 名称不一致、严格或近似重复、索引缺少或过时。只读不改设定，不自动合并。
- **英文项目目录契约**：新增 `packages/knowledge/oh-story/skills/story-long-write/references/artifact-layout.md`——目录名固定英文（书名目录例外），设定档名与内容语言由书内 `.story/config.json` 的 `spec_file_names`／`spec_language` 决定；附 `scripts/layout.js` 解析器与 `scripts/migrate-layout.js` 迁移器（默认乾跑、symlink 层只告警），旧中文树仍可读。
- **新增 `story-image-prompts` 技能（本地维护）**：从短剧技能包的 `short-drama-image-prompts` 移植，改写成小说语汇——读 `settings/visual-assets.md` 的已定性条目，写无字设定图、插图、定调图与局部改图提示词到 `settings/visual-prompts.md`（旧名 `settings/图片提示词.md`／`settings/圖片提示詞.md`），正文固定英文，`IMG-...` 编号与 `- 参考：` 槽位语法保留；含书名笔名的封面仍归 `story-cover`。附 `scripts/check-prompts.js` 硬挡标题与编号、`- 参考：` 槽位、引用块混行、正文夹编号或路径，以及被连戏锁 `插画项：` 点名却漏掉锁定词的条目（`pnpm test:prompts` 11 项，已纳入 `pnpm verify`）。`story-assets` 的 `插画项：` 因此有了真实生产端。
- **新增 `story-illustrate` 技能（薄壳）**：把 `settings/visual-prompts.md` 已定稿的 `IMG-` 提示词逐条交给宿主可见的生图能力，产物存到 `{书名}/illustrations/`（旧名 `插画/`、`插圖/`）的 `IMG-<编号>_v<N>.png` 与同名 `.prompt.txt`，版本只增不覆盖。先列清单等作者明确确认才调用，没有可见生图工具就停下，不擅自切付费接口；不写提示词、不改设定、不碰封面，也不建 job 台账或断点续跑。附 `scripts/list-pending.js` 算出每条的下一个版本路径（`pnpm test:illustrate` 5 项，已纳入 `pnpm verify`）。
- **新增分镜阶段与 `story-director` 助手**：卷纲先排分镜、再投影细纲。新助手 `story-director` 读卷纲剧情段与视觉设定，把视点、揭露顺序、藏住什么、声音与剪接点钉成 `outline/storyboard-{NNN}.md`（一章一档），细纲按 `references/flow-storyboard.md` 的映射表投影，分镜为源、细纲为投影；`agents_version` 47 → 48，助手数 7 → 8。附 `scripts/check-storyboard-contract.js` 硬挡章号不符、场次与镜号跳号、视点写成多人、每镜五样缺项与本章剪接缺字段（`pnpm test:storyboard` 9 项）。正文侧在 `flow-drafting.md` 加「镜头纪律」一条：镜头思维可用、镜头术语（特写、推轨、景别、切镜等）不可写，正文只吃视点、揭露顺序与声音。
- **外挂兼容英文树**：`creative-paths.ts` 目录常量、`native-hooks.ts` 正文／细纲／追踪／导入判定、`workspace-route.ts` 书籍识别与工作台分组同时认英文与旧中文路径；短篇支援 `manuscript.md`／`settings.md`／`sections.md`。
- **新增 `story-assets` 技能（本地维护）**：从短剧技能包的 `short-drama-assets` 移植，改写成小说语汇，把人物、造型、地点、道具、角色声线与跨章连戏锁写进本书 `settings/visual-assets.md`（旧名 `settings/视觉设定.md`／`settings/視覺設定.md`）；只服务长篇，场景锚定细纲分场的 `CH{三位章号}-S{场次}`；封面归 `story-cover`，无字设定图与插图提示词由 `story-image-prompts` 产出。`story` 路由、`story-long-write` 流程衔接、`artifact-layout.md`、七份 `layout.js` 的 `SPEC_FILES` 与 DSH 桥接同步接入；附 `scripts/check-assets.js` 硬校验条目格式、必填外观、声线空值与 `无`、提示词名称拼写、连戏锁语法与编号唯一性，以及 `CH{三位章号}-S{场次}` 是否真在细纲分场存在（`pnpm test:assets` 12 项，已纳入 `pnpm verify`）。

### Changed

- **角色狀態與卷綱欄位改名**：`PersonState.character` → `character_slug`、`Relation.target` → `target_character`、`History.event`／`option` → `event_id`／`option_id`、`RelationIntimacy.intimacy_profile` → `intimacy_profile_id`、`VolumeSlot.option` → `option_id`、`psyche.four_states` → `composure_states`；`story-sim.js migrate-keys` 會轉換舊名，同一個鍵新舊值不同時拒絕猜測。
- **x-tag 身分只有一種定義**：`core.schema.json` 新增 `XTagId`（16 位小寫十六進位），`chronicle.concept_id` 改用它；`concept.schema.json` 的本地定義統一叫 `XTagId`；新增共用 `x-tag.js`，`adult.js` 與 `settings-compile.js` 不再各自持有正則。一般欄位名不變，多型引用維持 `{kind, id}`。
- **舊角色檔的 traits／skills 形狀遷移**：`migrate-keys` 會把舊 `traits` 轉 `static_traits`、舊 `skills` 陣列轉 `dynamic_traits`；舊數值技能表（0..100）拒絕自動轉換，因為無法回推 catalog 等級。
- **Schema `$defs` 命名統一**：文件容器一律 `*Document`；`CharacterPcr` 改 `CharacterPresenceProfile`、`CharacterFourStates` 改 `CharacterComposureStates`（`after` 改 `aftermath`）；`Thread`／`Event`／`Date`／`Window` 收窄為 `PromiseThread`／`SimEvent`／`IsoDate`／`MonthWindow`；`SimId` 併入 `Slug`。`$id` 未變，文件資料相容。
- **story-sim 派閥鍵改名**：`clubs` 改成 `factions`、角色欄位 `club` 改成 `faction`。長篇小說的家族、門派、勢力與社團統一掛在派閥之下，不再用遊戲式的社團當上層概念；`story-sim.js migrate-keys` 會把舊資料的 `club` 轉成 `faction`。
- **卷綱起始月**：`start_month` 寫進卷綱並成為 schema 必填欄位，驗證會擋月份倒退；`plan regen` 換起始月時，保留的格子也會一併重驗。
- **共用 `$defs` 收斂**：`core` 新增 `Question`、`Logline`、`Thread`、`RecentChapter`、`ChapterRef`、`TrackingHeader`、`ChapterTime`、`OptionalChapterRef` 並分發到全部 18 個 `story*` skill；`story-bible` 抽出 `bible.schema.json`，`story-proposal` 抽出 `tracking.schema.json`。`$defs` 層已無非 core 的重複定義。
- **story-sim 欄位改名**：camelCase 全部改成 snake_case（`schemaVersion` → `schema_version`、`eventId` → `event_id` 等），`$` 前綴的 Markdown bridge 鍵改成 `md_*`；`story-sim.js migrate-keys` 可轉換既有 person-state 與 volume plan JSON。
- **书内产物改为 JSON 契约**：除章节正文外，书内产物一律 JSON，每份文件带 `schema_version` 与独立 `kind`，一个 kind 一份 schema、段落拆进 `$defs`。机器面输入输出都经 schema 验证，JSON 输出带 `{ "schema": "<skill>/v1", ... }` 封套。目前已落实在 `story-proposal`（提案、段落池、物化文件）与 `story-bible`（索引）；其余 kind 分批迁移，旧 Markdown 只读相容。
- **共用脚本单一来源**：`packages/knowledge/oh-story/shared/` 成为 `layout.js`、`fs-safe.js`、`json-schema.js` 的唯一来源，consumer 登记在 `shared/manifest.json`；`pnpm assets:check:shared` 验证每份副本一致、并抓出未登记的孤儿副本，已纳入 `pnpm verify`。
- **内置技能数 17 → 19**：新增 `story-proposal` 与 `story-bible`，`manifest.json`、`story-setup` 与 DSH 能力目录同步。
- 拆文产物树英文化：`deconstructions/{书}/` 与 `benchmarks/{书}/` 改用 `source/`、`chapters/`、`plot/`、`characters/`、`settings/`、`relations/` 与 `report.md`、`plot-points.md`、`craft.md`；`inspect_existing_assets`、`manage_analysis_run`、`render_relation_chart` 与相关文档改走同一解析器，旧中文名可读。
- 56 份 skill 文档的目录与设定档名改写为英文树；`story-review`／`story-import` 的 `tracking_commit`、`wordcount_core` 副本与 `story-long-write` 对齐（同时带上繁简字段别名）。
- 各 skill `scripts/` 加 `package.json`（`type: commonjs`），repo 内可直接执行；新增 `pnpm test:layout` 与 `scripts/tests/creative-layout.test.mjs`。
- **开书与导入时建立视觉设定**：`settings/visual-assets.md` 进入设定档契约（`premise`／`synopsis`／`relationships`／`style` 同列），开书定方向时写入顶部 `- 制作形态：` 与 `- 时代背景：` 两行，导入时建同样两行；条目仍由 `/story-assets` 按需拆。`story-setup` 的部署计数与 DSH 说明同步为 19 个技能。
- **Oh Story 改本仓第一方维护**：取消上游同步（删除 `assets:sync:story` 与上游一致性检查），`manifest.json` 改为 `schemaVersion` 3 的登记表（skills、roles、版本、`agents_version`，不含逐文件哈希），改由 `pnpm assets:index:story` 重写、`check-oh-story-index` 核对；插件只打包 Oh Story 一套知识资产。
- **知识资产守卫**：`scripts/knowledge-assets.ts` 新增 `ohStoryLocalSkills`，`pnpm assets:sync:story` 在会删除本地维护技能时拒绝执行；`check-upstream-parity` 由写死的 14 个改为对照 manifest，并在不一致时逐条列出差异路径。

- **介面文案只用一種寫法（簡體）**：工作台原本在同一個面板裡混用兩種寫法——「工作台總覽」「流程預設」「渦輪」「開書訪談」是繁體，「显示的页卡」「小说」「状态追踪」是簡體，作者螢幕上的詞與文件裡的詞對不上。現在作者可見的文字一律簡體：`story-flow.ts` 的 15 條步驟 label 與 `validateFlowState()` 的錯誤訊息（會渲染在「状态需要核对」區）、`story-overview.tsx` 的全部標籤與 `aria-label`、`story-flow-preset.ts` 的預設名稱與說明、`index.tsx` 的页卡標籤與追蹤解析提示；只換異體字，不換詞、不改句式。書內檔案的繁體拼法不變（`creative-paths.ts` 的雙拼別名表、`story-flow-state.ts` 的 `卷綱_`／`細綱_` 正則），那是用來匹配作者既有檔案的資料；一本書正文與設定檔的語言仍由該書 `.story/config.json` 的 `spec_language` 決定。新增 `scripts/tests/ui-copy-script-consistency.test.mjs`：在註解與正規式之外，插件源碼出現繁體異體字即失敗並給出該寫的簡體字。決定、範圍與被否決的替代方案見 `.agents/notes/implemented/feature/2026-12-19-workbench-copy-simplified-only.md`。

### Removed

- **只保留小说工作台**：移除短剧、互动游戏与视频解说的界面、浏览器路由、生产工具与相关测试，`@oh-story/dsh` 现在只提供 Oh Story 小说工作台与 Oh Story 技能集。工作台页卡只剩「小说」，`/api/oh-story/*` 只保留 `config`、`workspace`、`file`、`media` 与 `workbench.css`；游戏预览、短剧预检与视频预检路由，以及对应的画布、文稿与生产工具一并删除。`pnpm test:dsh` 的 smoke 与真实模型验证同步只保留小说流程。

### Fixed

- **「工作台設定」不再提已移除的製作流程**：說明文字原寫「隐藏不删除项目，也不影响 Skills 或制作任务」，「制作任务」是 2026-12-10 已移除的概念；改為「也不影响 Skills 或写作流程」，說的是這個產品實際會繼續跑的兩件事。該句此前沒有測試綁定，所以留到今天；現在由 `tests/workbench-settings.test.tsx` 釘住，同時要求該面板不得再出現「制作任务」。
- **提案文件的物化路徑與欄位不再寫錯**：`story-proposal/references/target-registry.md` 第七節（技能與 Agent 照它寫檔）漏了三個實際輸出路徑——書配置 `.story/config.json`、`plot-event` 走 `path()` 寫的 `outline/volume-{NN}.md`、`chapter` 的 `chapters/第{NNN}章.md`——而且声称文件形狀有個 `body` 欄位：任何寫檔程式都不寫 `body`（`materialize` 對整份候選直接報「提案必須指定段落，不能只改正文」），`document.schema.json` 也沒有這個欄位。現按 `targets.js` 與寫檔程式改正。新增 `scripts/tests/target-registry-paths.test.mjs`：把 16 個會寫檔的 target kind 用 `resolveBookLayout()` 構造真實相對路徑，逐個要求在該節被「目錄＋檔名」模式覆蓋，並核對文件形狀只列程式真的會寫的欄位。
- **介面不再指向已移除的工作台**：「工作台設定」的模型與 API 說明原本要作者去看短劇或視頻工作台的「製作詳情」（那個介面已不存在），改為指明封面（`story-cover`）與插圖（`story-illustrate`）這類 Oh Story 技能自己的提示；不可預覽媒體的錯誤訊息由「目標不是受支持的短劇媒體文件」改為「目標不是受支持的媒體文件」。
- **README 的 Node.js 下限更正**：三份 README 的常見問題原寫「需 Node.js 18+」，與插件 `engines.node`（`>=24.0.0`）和宿主实际需求不符，統一改為 Node.js 24+（並註明 DSH `0.2.2-rc.5` 本身要求 24.9+）。新增 `scripts/tests/docs-facts.test.mjs`，把四份 README 的版本號、技能／角色數與 Node 下限對照 `package.json` 與 `manifest.json`，低于 `engines.node` 的宣言會失敗。
- **契約文件不再把 module 型別寫成 core**：`docs/DATA-CONTRACT.md` 第四節原本說 core 帶有 `Target`、`Character.*`、`Relation.*`、`Intimacy.*`、`Condition.*`、`Volume.*`、`Sim.*` 等型別（那些已在 2026-12-15 的 schema 分層搬到各 `*.module.schema.json`，core 也沒有 `Target`），現按 module 逐檔列出真正的歸屬；`docs/reference/repo-map.md` 的類別對照同步（`Species`、`Beat.Rejection`、`Chapter.Ref` 的歸屬檔）。新增 `scripts/tests/data-contract-type-ownership.test.mjs`，把文件點名的型別對照該節所寫的 schema 檔，写錯歸屬即失敗。

## [0.1.29] - 2026-11-28

本版本收窄 DeepSeek Harness 宿主兼容范围至 `0.2.2-rc.5` 与 `0.2.3-alpha.x`（移除 `<0.2.2-rc.5` 兼容层）；仍停留在 DSH `0.2.0-rc.2` 或 `0.2.1` 的环境请固定插件 `0.1.28` 或升级 DSH。既有小说、短剧、游戏与视频项目无需迁移。

### Added

- **适配 DeepSeek Harness `0.2.3-alpha.3`**：支持 React 19、Cordis `4.2-alpha`、Schemastery `3.20-alpha`、`apply_patch` 文本补丁工具（接入写作门禁、`oh_story_role` 角色工具集与编辑器实时跟随），以及 DSH `0.2.3` `webserver/request` 下的隔离源游戏预览。
- **创作防误触与撤销保护**：所有工作台的「载入磁盘版本」与「放弃本地草稿」升级为内联两步确认，避免误点丢失未保存草稿；游戏与视频文稿的已删除草稿恢复面板补齐「复制草稿」；短剧、游戏与视频无限画布「复位」旁新增「撤销复位」与分组分隔线，支持一键恢复误复位前的排布与视野。
- **全屏与快捷操作完善**：游戏试玩与视频预览全屏按钮改为可切换（进入全屏后显示「退出全屏」，再次点击直接退出并监听 `fullscreenchange`）；扩大 `⌘S / Ctrl+S` 覆盖范围（只要焦点不在右侧 Chat 输入框内即可保存当前已修改文稿）；无限画布支持 `Esc` 或点击选中条 `×` 取消选中，空筛选时提供「显示全部」快捷恢复。

### Changed

- 同步 [Oh Story 0.13.0](https://github.com/zenstory-ai/oh-story-claudecode/releases/tag/v0.13.0)（`848d48f36baeb45a9e919529723ad25949c1a36b`，`agents_version` 45 → 47，14 Skills、7 Roles）：升级写作流程参考（`flow-drafting.md`、`flow-opening-plan.md`、`deslop-guide.md` 等）与区间细纲（`细纲_第001-010章.md`）支持，写作门禁同步上游标点、括号省略与英文词自检规则并兼容 `apply_patch`。
- 同步 [video-recap-skills 0.9.0](https://github.com/zenstory-ai/video-recap-skills/releases/tag/v0.9.0)（`94994e217078d112d84f86d60e026074cf680338`，2 Skills）：新增 `plan.py` 镜头规划与配镜报告（`plan.json`）、`frames.py --shots` 按镜抽帧及 `references/long-form.md` 长篇连续解说模式；视频工作台识别并展示 `plan.json` 制作产物。
- **精简宿主兼容范围**：`engines.dsh` 与 `@deepseek-ai/dsh-*` peer 范围收窄为 `>=0.2.2-rc.5 <0.2.3-0 || >=0.2.3-alpha.3 <0.2.4-0`，移除 `0.2.0-rc.2` / `0.2.1` 遗留回退路径（旧 `/oh-story/*` 非游戏路由、`subagents.start` 旧分支与 DOM 注入欢迎页回退），全部非游戏接口统一运行在 `/api/oh-story/*` 与官方 `conversation.hero.frame` 插槽。
- **创作体验精简与去术语**：空项目状态下隐藏不可用的「试玩/预览 · 创作画布 · 文稿」页卡；短剧生产操作新增防连点提交态，失败或状态待确认任务卡补齐「刷新核对 / 去 Chat 查看」恢复入口，工作台设置「显示全部」在已全选时自动置灰；「Adapter 配置」改为「媒体接口配置」、「无法隔离来源」改为「当前预览环境暂不支持本地存档」，生产工具卡片动作名改为中文直白表述。

### Fixed

- 修复短剧画布、镜头清单、素材页在缺失文档时点击「去 Chat 整理」错误填入「本集成片」提示词的问题，现按缺失内容生成明确的自然语言引导。
- 修复视频工作台提示条（如字幕导出失败、缺少视频）藏在隐藏预览页卡内导致在「文稿」或「画布」页卡看不到反馈的问题。
- 修复短剧「成片」页仅有 1 个镜头时状态误显示「已可合成」但「合成成片」按钮置灰无说明的问题，现明确提示「至少需要 2 个镜头才可合成成片」。
- 修复小说工作台收起左侧目录后无法切换工作台、打开设置、刷新或收起工作台的问题，收起后在编辑器顶栏保留紧凑控制入口。
- 修复短剧无限画布在 DSH `0.2.3-alpha.3` 右侧会话状态栏开启、视口变窄时首屏左侧卡片被裁切的问题。
- 修复欢迎引导页关闭失败时报错未透出、关闭过程无「关闭中…」反馈，以及输入框已有草稿时点起步卡误覆写剪贴板的问题。

## [0.1.28] - 2026-11-22

### Added

- **小说工作台阅读与导航体验升级**：正文预览与源码顶栏新增「← 上一章 / 下一章 →」快捷切章与底部章节导航条（支持根目录 `chapters/` 与多书 `{书名}/chapters/`）；桌面端新增可折叠左侧文件目录按钮；正文阅读与编辑采用 `42rem` 舒适版心并实时显示中英文字数与保存成功提示（`✓ 已保存`）。
- **短剧工作台生产进度与画布过滤**：制作详情旁新增可点击的一行式进度条（剧本 · 设定 · 关键帧 · 视频 · 成片）；无限画布新增「全部 / 待准备 / 已生成」分段筛选器（未命中节点与连线自动柔和淡化）与多版本缩略图 `V1/V2` 角标；新增 `MUSIC-*` 配乐卡片与音频播放预览。
- **互动游戏试玩错误日志与讨论入口**：预览沙箱新增运行期错误捕获桥接，支持累计最多 10 条去重错误、展开查看全部报错并一键「全部带去 Chat 修复」；预览状态栏新增「讨论试玩」入口。
- **视频解说质检时间轴与新建引导**：成片与剪后片播放器下方新增质检标记轨（按时间戳定位 `fail`/`warn` 提示，点击直接跳转对应时间点）；项目选择器新增「+ 新建视频项目」入口，支持 `timeline.json` v3、`check.json` v1（`review_hints`）与 0.8.0 本地优先环境检查。
- **欢迎引导 2×2 快速起步卡**：空白会话引导卡新增「写小说 / 编短剧 / 做互动游戏 / 剪视频解说」四方向一键填入对话入口，同时保留清晰的 `Standard` / `PTC` / `Minimal` 会话模式边界提示。

### Changed

- 同步 [Oh Story 0.11.0](https://github.com/zenstory-ai/oh-story-claudecode/releases/tag/v0.11.0)（`e5a8b98657c05ddb3d53b77d5afe696a63d79985`，`agents_version` 44 → 45，14 Skills、7 Roles）：核心写作、拆文、导入、审稿、发布准备与作者记忆脚本全面迁至零依赖 Node.js 18+（Python 3 仅用于长篇拆文可选关系图渲染 `render_relation_chart.py`）；写作门禁重构为「确定性硬底线 + 可确认放行的软提醒」，角色快照扩容至 64 KiB，退役三层灵感库。现有书稿、设定、追踪和作者记忆无需迁移。
- 同步 [Drama Skills 0.13.0](https://github.com/zenstory-ai/drama-skills/releases/tag/v0.13.0)（`7fed9dfcd33c5a3134ff1b51709dd826488b5aab`，12 Skills）：确立软门禁架构与跨宿主可移植性，技能目录移除内置 `selftest.py` 与硬编码模型默认名（生图主入口改名 `openai-image`，保留 `gpt-image-2` 兼容别名，生图与配乐须显式传入 `parameters.model` 或 `OPENAI_IMAGE_MODEL` / `MINIMAX_MUSIC_MODEL`）；`/short-drama-edit` 新增 `--screen-text-mode auto|remotion|ffmpeg|off`（无 Node/Remotion 时普通 `字卡` 自动回退 `ffmpeg` ASS 烧录）与 `--overlay-renderer` 外置叠层协议，并打通 `MUSIC-*` 成片配乐条目全链路。
- 同步 [video-recap-skills 0.8.0](https://github.com/zenstory-ai/video-recap-skills/releases/tag/v0.8.0)（`4ae6380a6a5a24199f2ecaf203ac4e38a3471eb5`，2 Skills）：架构瘦身为 6 支无状态原子 CLI（`probe.py` / `frames.py` / `transcribe.py` / `tts.py` / `render.py` / `check.py`）+ 3 支随包叶工具（`packaging.py` / `export_jianying.py` / `library.py`）与单支 `video-reference`（`analyze_reference.py`），全面转向本地优先的纯 Markdown 创作工作区（`BRIEF.md` / `MEDIA_NOTES.md` / `EDIT_PLAN.md` / `PROMO.md`）+ `timeline.json` v3 + `check.json` v1（`review_hints` 软门禁）；视频工作台同步支持 0.8.0 新工作区文稿与 `out/preview.mp4`、`out/final.mp4` 预览，同时保留既有 0.7.x 工程的只读兼容。若旧项目仍依赖 0.7.1 单体流水线脚本（`recap.py` 等），请固定使用插件 `0.1.27`。
- 默认宿主更新到 npm `latest` / `next` 的 [DeepSeek Harness 0.2.2-rc.5](https://www.npmjs.com/package/@deepseek-ai/dsh/v/0.2.2-rc.5)（需要 Node.js 24.9+），配套 Cordis `4.1.0` / Schemastery `3.19.0`；兼容范围 `>=0.2.0-rc.2 <0.2.1-0 || >=0.2.1-alpha.1 <0.2.2-0 || >=0.2.2-alpha.2 <0.2.3-0` 不变（`0.2.3-alpha.1` 暂未纳入默认线）。
- **DSH 0.2.2-rc.5 原生架构升级与双线兼容**：工作台 API 迁至 DSH `connection.fetch.register`（`/api/oh-story/*`，自动兼容 `0.2.0-rc.2` 的 `/oh-story/*`）；欢迎引导卡迁至官方 `conversation.hero.frame` 插槽（保留 `<0.2.2-rc.2` 兼容回退）；工作台样式独立打包为静态 `lib/workbench.css` 并通过 `webserver/index-inject` 注入与按需重试，客户端 JS 体积由 379 KB 降至 275 KB；会话工作台桥接改为轻量祖先卸载监听，避免在会话流式输出期间常驻 `document.body` 全树观察。

### Fixed

- 修复窄屏（`<620px` / `<720px`）下小说、短剧、游戏与视频工作台的网格列/行优先级冲突、短剧顶部工具栏滚动脱离、视频画布在 DSH `0.2.0-rc.2` 下被列宽拖动热区拦截点击、弹窗内边距区域误触发背景关闭、视频亮色主题对比度不足及长草稿删除后无法复制挽救等问题。
- 修复 `oh_story_role` 在子会话释放时的并发竞态、`native-hooks` 对短篇 `manuscript.md` 与中文括号正常措辞的误判、`video-narrative` 丢弃 `duration: null` 预配音草稿条目，以及 Markdown 相对路径图片与反向代理挂载前缀的 URL 解析问题。

### Security

- 加固游戏试玩预览路由与工作区文件/媒体接口：预览令牌改为 12 小时分桶 HMAC 并绑定规范化 `Host`（12–24 小时过期、常量时间校验）；严格校验 `Host` authority 与 `previewContentSecurityPolicy`（覆盖 IPv6 `[::1]`，拒绝非裸 authority 注入）；回退 `/oh-story/*` 路由统一委托 `connection.admit` 并校验 `owner` 主体；拦截符号链接逃逸与点文件越界访问，为工作区遍历加入 `node_modules` 跳过与深度/数量上限，媒体 Range 响应改用定点分段读取并在客户端断开时主动取消流。

## [0.1.27] - 2026-11-17

从 0.1.26 升级无需迁移项目。更早版本的短剧字段迁移要求仍见升级说明。

### Added

- 新增「工作台设置」：可隐藏不常用的小说、短剧、游戏或视频页卡，按浏览器工作区记住选择，也可一键显示全部。隐藏不删除项目、不关闭 Skills 或制作任务；至少保留一个页卡，自动定位与文件跟随不再打开隐藏项。

### Changed

- 同步 [Drama Skills 0.12.1](https://github.com/zenstory-ai/drama-skills/releases/tag/v0.12.1)（`37232f6d22e174c36e321d2e3a1a3ae871e7d602`，12 Skills）：短剧拆解新增从真实成片反推《剧本.md》的路线，烧录字幕拼版带编号和时间轴映射，补齐台词与画面校对并修复字幕测量细节。既有项目无需新增迁移。

### Fixed

- 修复插件启用时在每个空白会话无条件注入欢迎引导屏并误称「Oh Story 已加载」的问题（[#128](https://github.com/zenstory-ai/oh-story-dsh/issues/128)）：欢迎卡可直接点击「关闭欢迎引导」持久关闭，也可在左侧「插件 → `@oh-story/dsh`」开关或 profile 配置 `welcomeGuide: false` 中随时控制；关闭后空白会话不再弹出欢迎屏，含已有作品文件的工作区仍照常打开创作工作台。欢迎文案与文档同步说明真实边界：查看与编辑已有作品不依赖会话模式，新建作品触发 `/story`、`/short-drama`、`/novel-to-game quick`、`/video-recap` 等技能需当前会话所选模式已启用技能工具（如 `Standard`、`PTC`；`Minimal` 等未启用技能工具的模式不会加载本插件技能）。

## [0.1.26] - 2026-11-15

0.12.0 之前的短剧项目若要续写下游文档或运行 `creator_markdown_check.py`，需先把现有五份 Markdown 文档中的旧字段改成现行直白名称；只浏览已有项目无需改动，短剧工作台仍兼容已有《分镜.md》里的 `### 冻结关键帧提示词`。小说、游戏与视频项目无需迁移。

### Changed

- 同步 [Drama Skills 0.12.0](https://github.com/zenstory-ai/drama-skills/releases/tag/v0.12.0)（`047ae8625021f038ee7581d6222064f0c169ce59`，12 Skills）：五份创作者文档统一改用直白字段名（`时代背景` / `室内照明` / `外观特征` / `提示词名称` / `连戏锁` / `锁定词`、`### 首帧提示词` / `动作` / `出场设定`、`开场画面` / `动作过程`），0.12.0 之前的项目续写或跑检查前需把旧字段改名，短剧工作台仍兼容已有《分镜.md》里的 `### 冻结关键帧提示词`。`MiniMax H3` 只要求 `MINIMAX_API_KEY` 与 `MINIMAX_VIDEO_MODEL`，分辨率和时长范围改为可选覆盖，供应商说明合并为 `short-drama-produce/references/builtin-providers.md`；内置 `seedance` 与 `minimax-h3` 默认放行角色参考音频（`reference_audio`），自定义外部接口仍需在 `reference_roles` 中显式声明。`/short-drama-edit` 支持 `GROUP-*` 多镜容器计入剪辑单，同画幅不同分辨率或帧率的片段在渲染时自动统一，画幅不一致仍会拦下。
- 同步 [NovelToGame 0.9.0](https://github.com/zenstory-ai/novel-to-game/releases/tag/v0.9.0)（`48328cd756cd400e617e97dc3bd5c4b42cda3f72`，5 Skills）：`game-build` 改为先做灰盒可玩切片并通过试玩再做正式美术，`targetFinish: graybox` 的项目跳过 `design/ART_DIRECTION.md`；在 DSH 里，灰盒试玩和 `game-qa` 首轮盲玩都用当前 Preset 可见、没读过设计与源码的子代理完成。
- 同步 [Oh Story 0.10.5](https://github.com/zenstory-ai/oh-story-claudecode/releases/tag/v0.10.5)（`41a9b6c855d7d29a2bf214b4eefda2b10a0e8afb`，`agents_version` 42 → 44，14 Skills、7 Roles）：精简长短篇规划、审稿与去 AI 味参考说明，短篇选题按故事处境与转折找读后感受；现有书稿、设定、追踪和作者记忆无需迁移，重装后新开会话即可加载新 Roles。
- 同步 [video-recap-skills 0.7.1](https://github.com/zenstory-ai/video-recap-skills/releases/tag/v0.7.1)（`36df69fe9e702dc2f15ccd05fac878ad623cf346`，2 Skills）：默认多模态理解模型改为 `mimo-v2.6-flash`；宣发文案从 `packaging_plan.json` 拆成独立的 `promo_copy.json`，「视频」标签的文稿同步展示「宣发文案」以及音效方案、原片字幕、解说稿检查记录。
- DSH 0.2.2 试用线更新到 npm `next` 的 [DeepSeek Harness 0.2.2-rc.3](https://www.npmjs.com/package/@deepseek-ai/dsh/v/0.2.2-rc.3)，默认宿主仍为 `0.2.2-rc.1`，兼容范围不变。

### Fixed

- 修复短剧无限画布中素材参考卡片第二行说明文字被底部裁切，以及小说文件树顶栏标题窄列截断的问题。

## [0.1.25] - 2026-11-12

### Changed

- 同步 [video-recap-skills 0.7.0](https://github.com/zenstory-ai/video-recap-skills/releases/tag/v0.7.0)（`fc40ffd3f2356d7738c1b4d7111f6e781f17e811`）：六个视频生产技能（理解、写稿、剪辑、配音、合成与编排）合并为一个自包含的 `/video-recap`，`/video-reference` 仍是按需拆片的独立技能，`/video-script` 等入口不再单独出现。新增声明式包装（`packaging_plan.json`）与自动封面、音效轨和录音室级混音，成片默认必须通过最终质检，残帧、半句被切、冷场等五道底线问题会直接拦下。「视频」标签的文稿里新增「包装方案」与「镜头复核」。
- 同步 [NovelToGame 0.8.0](https://github.com/zenstory-ai/novel-to-game/releases/tag/v0.8.0)（`270a603c903536fdccb6049237d138314e1209ac`）：概念、世界设计、美术方向三个技能合并为 `game-design`（7 → 5 个技能），`concepts/CONCEPT.md`、`design/GAME_DESIGN.md`、`design/ART_DIRECTION.md` 位置不变；`game-qa` 改为两轮新玩家盲玩，另写 `qa/playtest-report.md`；`game-build` 新增游戏内文字精修，并先探测宿主可用的渲染与 3D 工具再选构建路线。在 DSH 里，首轮盲玩用当前 Preset 可见、没读过设计和源码的子代理进行。
- 默认宿主更新到 npm `latest` 的 [DeepSeek Harness 0.2.2-rc.1](https://www.npmjs.com/package/@deepseek-ai/dsh/v/0.2.2-rc.1)（需要 Node.js 24.9+），配套 Cordis `4.1.0` / Schemastery `3.19.0`；`0.2.1-rc.5` 与 `0.2.0-rc.2` 继续支持，试用线换成 npm `next` 的 `0.2.2-rc.2`。插件声明的兼容范围不变。

### Removed

- 视频不再提供 dub（英译中、克隆原声替换人声）、「声音已定稿只改画面」路线、MiMo 解说评审与视频分片概览（随 video-recap 0.7.0）。旧版 `work/` 打印的续跑命令若带 `--edit-mode dub`、`--review-narration`、`--mimo-video-overview` 等已删除参数会报错，去掉这些参数再跑；`EDIT_MODE`、`TARGET_DURATION` 环境变量设了就会被拒绝，改用对应命令参数。仍需要 dub 请单独使用 video-recap-skills 0.6.2。

### Fixed

- 写作 Role（`oh_story_role`）在 DSH `0.2.2-rc.2` 上照常可用：新宿主把子代理任务的字段从 `request` 挪到了启动参数本身，插件现在两种写法都带上，新旧宿主各读各的。
- 在 DSH `0.2.2-rc.2` 上欢迎卡和创作工作台照常出现：新宿主在对话滚动区外多包了一层，插件原来找不到挂载位置。
- 「视频」标签的运行环境检查不再把 `MIMO_VIDEO_API_KEY` 算作已配置的 MiMo Key（0.7.0 已不读取它），Agent 侧的环境检查改指 `scripts/doctor.py`。

## [0.1.24] - 2026-11-08

### Added

- `/short-drama-breakdown` 新增字幕时间扫描、音轨测量、逐镜切片和整集还原。还原需要当前 DSH 会话有能同时读取视频画面和音轨的工具。还原文档保存在 `输入/对标/<REF-ID>/还原/`，自有或已获授权的还原项目可单独打开，在「短剧」工作台继续制作。

### Changed

- 同步 [Oh Story 0.10.3](https://github.com/zenstory-ai/oh-story-claudecode/releases/tag/v0.10.3)（`78011b2077410207a7bd6490942618d83fb282c8`，`agents_version` 39 → 42，14 Skills、7 Roles）。精简写作和拆文说明，发布资料可边填边存，番茄短故事省略简介。更新插件并开启新会话即可加载新 Roles，现有书稿、设定和追踪照常可用。
- 同步 [Drama Skills 0.11.2](https://github.com/zenstory-ai/drama-skills/releases/tag/v0.11.2)（`3d813c30871b4db5f2387d83bdc3a49db8ce7b2b`，12 Skills）。精简短剧创作说明，补充跨镜空间、角色音色和剪辑衔接的做法。已登记的对标素材要补记允许用途和外部模型上传许可。未允许上传时只在本机测量。
- 同步 [NovelToGame 0.7.1](https://github.com/zenstory-ai/novel-to-game/releases/tag/v0.7.1)（`f342e23d46c08a8b659e738ef4453f1e40a08042`，7 Skills），合并重复的改编、制作与试玩说明，现有游戏项目可继续制作和试玩。
- 调整短剧生产提示、视频环境提示和安装文档的中文表述。相关改动见 [#110](https://github.com/zenstory-ai/oh-story-dsh/pull/110)。

### Fixed

- 小说排纲助手可读取跨书对标资料，短篇检查可从其他目录运行并单独报告导语字数，长短篇扫榜采集日期与文件名一致。

## [0.1.23] - 2026-11-05

### Changed

- 同步 [NovelToGame 0.7.0](https://github.com/zenstory-ai/novel-to-game/releases/tag/v0.7.0)（`b06f4b3b4f33fba9446454203251cade6a154f27`，7 Skills）：互动影游成为支持的形态——每个影响后续的选择之后接一段演出后果的短过场，故事接在过场最后一帧上继续；新增过场的设计、预算、美术与制作做法，QA 检查每个选项都播放自己的过场、没有视频时游戏照常可玩；读文字时的配乐改用延音乐器。
- DSH 0.2.2 试用线换成 [0.2.2-rc.1](https://www.npmjs.com/package/@deepseek-ai/dsh/v/0.2.2-rc.1)（npm `next`），发布前的打包浏览器验证改名 `pnpm test:dsh:next`。默认宿主仍是 npm `latest` 的 `0.2.1-rc.5`，兼容范围不变；试用 0.2.2 需要 Node.js 24.9+。

- 视频区改为「预览 / 创作画布 / 文稿」：边看画面边核对解说，有可靠剪辑对应关系时可回看原片。默认页面以播放器为主，不再重复项目标题和信息栏，段落定位与讨论都在解说稿内。解说可逐段改稿与保存，已有配音和视频保持原样；切换视图保留播放位置，新版由创作者明确载入。原生 Chat 按需展开，制作记录、环境与质检原文收进「制作详情」。
- 将选中内容带到 Chat 时保留原有草稿、引用和附件；旧版 DSH 没有安全的草稿初始化接口时，展开同一段 Chat 并保留可查看、复制的讨论内容，不替换现有输入。
- 游戏区改为「试玩 / 创作画布 / 文稿」：已有故事、玩法、美术与真实可玩版本在同一空间组织；原生 Chat 可收起，切换视图保留试玩进度，制作中保留当前画面，新版由创作者明确载入。文稿可直接编辑与保存，并保留草稿和并发冲突处理。

- 短剧默认进入集级无限画布：故事场次、人物与场景参考、镜头和已有图片/视频在同一空间查看；卡片可移动、缩放、打开原文并切换真实成果版本。剧集选择独立于当前打开的文稿，布局与视野按集保留。从卡片准备生成时仍留在画布，卡片显示真实任务状态，原生 Chat 展开供核对确认。
- 短剧沿用 DSH 的主题和原生 Chat，文稿目录与 Chat 可分别收起，为画面留出空间；在画布继续创作会展开同一会话，已有输入草稿和附件不会被覆盖。
- 素材、生成记录和成片保留在画布旁的入口，制作环境与文档诊断收到「制作详情」；已写好提示词与真正生成的媒体分开显示，生产仍先预检、再在 Chat 确认。

### Removed

- 插件不再附带《金瓶梅 · 风月总账》示例游戏。NovelToGame 0.7.0 把它做成了约 100 MB 的互动影游，随包分发会让每次安装都多下载这么多。欢迎卡上的「先玩内置示例」和「游戏项目」里的「内置示例」一并去掉；你自己的游戏项目照常显示和试玩。安装包随之小了约 18 MB。

## [0.1.22] - 2026-11-03

### Added

- 短剧新增 `/short-drama-breakdown`（对标拆解，随 [Drama Skills 0.10.2](https://github.com/zenstory-ai/drama-skills/releases/tag/v0.10.2)）：用 ffmpeg 量你放进项目或在会话里指定的标杆剧——每集多长、平均几秒一个镜头、多少时间有人说话、开场与集尾怎么接——再用同样的口径量自己的剧本、分镜或成片，列出差距交给对应技能。在 DSH 里它只量你提供的材料，不会自己上网搜或下载对标视频；宿主缺 ffmpeg/ffprobe 时直接说明，不凭眼估。

### Changed

- 同步 [Oh Story 0.10.0](https://github.com/zenstory-ai/oh-story-claudecode/releases/tag/v0.10.0)（`95c698a73a71874ec9e1cb9b0af99b36926d5160`，`agents_version` 38 → 39，14 Skills、7 Roles）：卷纲、细纲、题材定位、短篇设定和小节大纲改用大白话，老书的卷纲细纲照样能读能写；开书多一份 `settings/全书梗概.md`；每章检查用白话给出能不能交，并报碎度供参考；前三章安排一次赌注够大的正面冲突；汇报只说故事；写作技法不再鼓励碎句，引号里的省略号保留。书稿、设定和追踪不用迁移，DSH 里也不用重跑 `/story-setup`。
- 作者记忆只用你确认过的条目（随 Oh Story 0.10.0）：不再生成「待确认」清单，之前记下却没确认过的习惯不再生效，想保留的再说一次。文风裁决、灵感库召回、正文分两批写和每章契约四问已移除。
- 同步 Drama Skills 0.10.1 与 0.10.2（`c8f90a79032da8dd3deeec2da3abd2b063939fe5`，12 Skills）：审生成素材时小瑕疵默认交给剪辑，只有补不回来的段落才要求重生成；续接段在内置生产工具里提交不了时会问一次改用逐段起始帧还是交给你的工具；剪辑 `verify` 提示前后音量差超过 10 dB 的切点；成片响度落在容差内就算完成；漫剧默认平均镜长按 9 部连播漫剧实测改为 2.6 秒起；没说画幅时先问一次。
- 同一张参考图在文档里只占一个槽位（随 Drama Skills 0.10.1）。检查报「同一张图只能占一个槽位」时，把两个槽位合并成一个，再重新准备生产任务。
- 试用线换成 [DeepSeek Harness 0.2.2-alpha.3](https://www.npmjs.com/package/@deepseek-ai/dsh/v/0.2.2-alpha.3)（npm `alpha`），`pnpm test:dsh:alpha` 改在 alpha.3 上跑。默认宿主仍是 `0.2.1-rc.5`，兼容范围不变。

### Fixed

- 小说视图的 Markdown 预览不再把 `<!-- -->` 注释原样显示出来。Oh Story 0.10.0 的卷纲在每段剧情标题末尾写 `<!-- L1-01 -->` 这样的编号注释，模板里也有说明注释；现在和常见的 Markdown 渲染一样隐藏，行内代码和代码块里的照常显示。
- 短剧 `project_tool.py` 直接输出中文，不再打印 `\u5267\u96c6` 这样的转义（随 Drama Skills 0.10.2）。

## [0.1.21] - 2026-10-30

### Added

- 小说新增 `/story-publish`（随 [Oh Story 0.9.2](https://github.com/zenstory-ai/oh-story-claudecode/releases/tag/v0.9.2)）：从已有的设定和大纲整理番茄小说长篇或短故事的书名、简介、签约模式、主角、标签或分类，按平台规则核对后存成书目录下的 `发布资料-番茄小说.md`。只有你确认过的内容才写进字段，候选放在「待作者确认」；在 DSH 里也不会替你登录作者后台、填表或发布，即使当前 Preset 有浏览器工具。说「整理发布资料」「填建书表单」即可进入，只说「开书」照常进长篇写作。
- `/story-cover` 可以只出封面提示词，不需要生图工具；当前 Preset 没有生图能力时，会先提出只给提示词，而不是改用付费 API。

### Changed

- 默认宿主更新到 [DeepSeek Harness 0.2.1-rc.5](https://www.npmjs.com/package/@deepseek-ai/dsh/v/0.2.1-rc.5)，它现在同时是 npm `latest` 与 `next`；安装命令改用 `0.2.1-rc.5`。`0.2.0-rc.2` 与试用的 `0.2.2-alpha.2` 继续支持，插件声明的兼容范围不变。
- 同步 Oh Story 0.9.2（`f08a66ddd5995e4c02e1c9f9c04dca25d957cb37`，`agents_version` 37 → 38，14 Skills、7 Roles）。书稿、设定、追踪和作者记忆不用迁移，DSH 里也不用重跑 `/story-setup`。
- 同步 [Drama Skills 0.10.0](https://github.com/zenstory-ai/drama-skills/releases/tag/v0.10.0)（`d22979578d3508d24fe44483969dfb5e8abb09b7`，11 Skills）：分镜按回合拆打戏，打到人的一下用同侧机位遮住接触点；剪辑把反应压在台词上，多人场景不再一人一句轮流；项目里还没有参考图时，分镜写 `PLAN-...` 挂图计划、视频提示词照常交付，投产前仍要放入真实图片并改绑 `REF-...`；写作新增非中文台词的写法。

### Fixed

- 短剧剧本时长估算按词计英文台词，不再把每个字母当成一个字、估出约 3 倍的秒数（随 Drama Skills 0.10.0）。

## [0.1.20] - 2026-10-29

### Changed

- 插件可以装进 [DeepSeek Harness 0.2.2-alpha.2](https://www.npmjs.com/package/@deepseek-ai/dsh/v/0.2.2-alpha.2)（npm `alpha`）。`engines.dsh` 与 DSH peer 范围加上 `>=0.2.2-alpha.2 <0.2.3-0`，Cordis / Schemastery peer 接受 0.2.2 宿主带的 `4.0.6` / `3.18.6` alpha；以前 0.2.2 宿主会以版本不兼容拒绝加载插件。试用 0.2.2 需要 Node.js 24.9+。默认安装仍是 `0.2.1-rc.4`，`0.2.1-rc.2` 与 `0.2.0-rc.2` 继续支持；上游 Skills 不变。

## [0.1.19] - 2026-10-27

### Changed

- 默认宿主更新到 npm `next` 的 [DeepSeek Harness 0.2.1-rc.4](https://www.npmjs.com/package/@deepseek-ai/dsh/v/0.2.1-rc.4)，安装命令改用 `0.2.1-rc.4`。npm `latest` 的 `0.2.1-rc.2` 与更早的 `0.2.0-rc.2` 继续支持，发布前都做了打包浏览器验证；插件声明的兼容范围与 Cordis / Schemastery 版本不变。
- 同步 [Oh Story 0.9.1](https://github.com/zenstory-ai/oh-story-claudecode/releases/tag/v0.9.1)（`70d1cf426f8cbe3d374e2b06e4c2cbdbd986da06`，`agents_version` 36 → 37，13 Skills、7 Roles）：续写状态卡的活跃角色上限从 6 人提高到 20 人，追踪数据格式不变；其余改动是 ZCode 插件助手调度与 Windows 写作守卫的 Git 窗口，DSH 里照旧通过 `oh_story_role` 调用 Roles。书稿、设定、追踪和作者记忆不用迁移。
- 同步 [Drama Skills 0.9.2](https://github.com/zenstory-ai/drama-skills/releases/tag/v0.9.2)（`fdb7b7c58017e3eae64eca382c2a85ede368dab0`，含 0.9.1，11 Skills）：分镜可为多镜场次先写「场景站位」；跨文档检查加 `--partial`，每写完一份文档就能只核对已有文档；视频提示词可为多镜容器写 `GROUP-...` 条目；连续性锁的镜头范围可写 `入画`；时长相关约束在定档时提示；Seedance 2.0 补充一镜容量、参考图取舍与首尾帧转场。旧 JSON/JSONL 检查器、自测与示例不再随包，结构检查统一用 `creator_markdown_check.py`。
- 同步 [NovelToGame 0.6.1](https://github.com/zenstory-ai/novel-to-game/releases/tag/v0.6.1)（`c3075f35cc14d4bc94e2829df2bfcc0d9971229e`，7 Skills）：写明 `director` 模式在哪几处停下；各 Skill 内重复的规则只保留一处；《金瓶梅》示例去掉不会触发的防御代码与重复说明。
- DSH 技能桥：Oh Story Roles 也不能经由其他宿主的 `Agent` 工具启动；短剧桥不再提「旧维护脚本仍随包」，改为说明结构检查只用 `creator_markdown_check.py`。

### Fixed

- 短剧剪辑渲染的成片在每个切点不再有约 30 毫秒的掉音（随 Drama Skills 0.9.2）。
- 短剧剧本索引接受带括号提示的 `[OS]`、`[VO]` 台词；时长估算按去掉标点的发声字数换算（随 Drama Skills 0.9.2）。

## [0.1.18] - 2026-10-19

0.1.17 新用户审计里插件侧 P2/P3 问题的收尾。上游 Skills 与默认宿主不变。

### Added

- 还没有作品时，欢迎卡上多了「先玩内置示例《金瓶梅 · 风月总账》」，不用 API Key 就能直接在「游戏」标签试玩；以前要先有自己的游戏项目，才能在下拉里找到它。示例含成人内容（18+），README 已标注，进入前会确认年龄。
- 「视频」标签在还没有视频项目时就会检查运行环境，逐项显示 Python 3.10+、ffmpeg/ffprobe 与 `MIMO_API_KEY` 是否就绪，并说明 Key 要在启动 DSH 的终端里设置、重启后生效；有项目时「产物」页也会自动检查，不用再点「检查环境」。

### Fixed

- 游戏预览不再一边正常运行、一边显示红色「预览载入失败」：在 `127.0.0.1` 打开 DSH 时，预览检查原来跨站请求被拒，结果取决于哪个请求先返回。现在检查与画面看的是同一个构建；Agent 正在改写或已有新版本等你载入时，显示「正在更新」或「新版本已就绪」。
- 短剧「生产」视图不再把 Python 3.9 标红：随包短剧脚本最低要求 3.9，视图与 README 改为「需要 Python 3.9+」；视频仍需要 3.10+。
- 角色子代理、脚本或后台任务写出的新文件，会话运行期间几秒内就出现在文件树里，不用等整轮结束或手动点刷新。
- 游戏项目名去掉产品简报标题里的「PRODUCT_BRIEF —」和外层书名号：原来显示为「我的项目 · — 《雪夜渡》」，现在是「我的项目 · 雪夜渡」。
- 「点击画面进入试玩」提示移到预览上方的状态栏，不再盖住游戏右下角的按钮（如《金瓶梅》示例快捷栏的菜单键）。

## [0.1.17] - 2026-10-19

### Changed

- 默认宿主更新到 npm `latest` 的 [DeepSeek Harness 0.2.1-rc.2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.1-rc.2)，配套 Cordis / Schemastery 回到稳定版 `4.0.5` / `3.18.5`；安装命令改用 `0.2.1-rc.2`，更早的 `0.2.0-rc.2` 继续支持并在发布前做同样的打包浏览器验证。插件声明的兼容范围不变，不再单独提供 alpha 试用线。
- 同步 [Oh Story 0.9.0](https://github.com/zenstory-ai/oh-story-claudecode/releases/tag/v0.9.0)（`74080143dd1ac9a39a930fafd99a0dbbe61b946a`，`agents_version` 35 → 36，13 Skills、7 Roles）：参考资料按写书的步骤重新整理；作者只说「这章没劲」「节奏拖」时先诊断再回炉；导入的长篇卷纲改用单元卡，导完用 `/story-long-write 写第N章` 续写；短篇平台统一叫「知乎盐言」。书稿、设定、追踪和作者记忆不用迁移；之前导入的长篇，续写前先让 `/story-long-write` 把旧剧情单元改写成单元卡。
- DSH 技能桥跟随 Oh Story 0.9.0：助手回复与等后台角色时的进度说明都用作者的语言；小说入口、审稿和封面按同一套规则找当前书、分长短篇（多本书时问作者并写入 `.active-book`）；长篇扫榜一次问齐平台、频道、新书还是大盘和题材，推荐选题附上建议拆的对标书；短篇扫榜接收编辑的征稿要求并当作硬条件；导入流程按新的结构迁移步骤运行并带上卷纲格式检查。上游新增的宿主项目说明合并脚本不打包进 DSH。
- 同步 [NovelToGame 0.6.0](https://github.com/zenstory-ai/novel-to-game/releases/tag/v0.6.0)（`7758caa8d9578f19780349e7b4e4115ef831fd7a`，7 Skills）：需求里记录制作预算，白盒试玩后与生产过半时按剩余预算复盘范围；每个视觉目标给约三个候选，`director` 模式停下请你挑选；构建阶段用实际运行截图对照目标图修正；2.5D 角色可选烘焙序列帧路线。白盒试玩需要「没读过设计的新玩家」时，在 DSH 里先问你能否找真实玩家，否则用当前 Preset 可见的子代理试玩。

### Fixed

- 随包的 Node 检查脚本在 DSH 里能运行了：插件包声明为 ES 模块，导致短篇设计检查、长篇与导入的卷纲格式检查、去 AI 味检测等 CommonJS 脚本一启动就报 `require is not defined`，作者看到原始报错、检查改为手动核对。现在每套随包 Skills 带自己的模块声明，构建时实跑一个检查脚本确认能加载。
- 短篇写完后「小说」工作台会出现：短篇放在工作区根目录的 `manuscript.md`、`settings.md`、`sections.md` 原来不被工作台识别，写完找不到地方读；现在归入「短篇」分组，可直接预览和编辑。
- 只有短剧、游戏或视频项目的工作区，新会话和刷新后不再停在空的「小说」标签，而是打开有作品的工作台；手动切换的标签照常保留。
- 首次打开时的 Oh Story 引导先告诉你直接在输入框说想写什么，默认工作区就能开始；添加自己的作品文件夹改为可选步骤，并说明系统会弹出文件夹窗口、怎样看出模型已经配置好。
- 游戏改编第一次能试玩时，Agent 会先告诉你已经可以在「游戏」标签里玩、还剩哪些工作，再继续打磨，并让 To-dos 跟上阶段。

## [0.1.16] - 2026-10-16

### Changed

- 显式 alpha 宿主更新到 [DeepSeek Harness 0.2.1-alpha.4](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.1-alpha.4)，配套 Cordis / Schemastery 更新到 `4.0.5-alpha.2` / `3.18.5-alpha.2`；默认安装仍使用 npm `latest` 的 `0.2.0-rc.2`。新增 `engines.dsh`，与 DSH peer 的双线兼容范围一致，供新版宿主优先检查。
- 同步 [Oh Story 0.8.6](https://github.com/zenstory-ai/oh-story-claudecode/releases/tag/v0.8.6)（`86a8000cc89048e441b906b3389f1f847aeb20cd`，`agents_version` 34 → 35，13 Skills、7 Roles）：去 AI 味流程分开检查合规、机械表达与场面写法，按作者授权范围修改；作者记忆由长篇、短篇写作 Skill 管理，独立审稿和去味不再自行查询或写入记忆。DSH 技能桥同步新的脚本归属，已有 `.story/author-memory/` 数据继续使用。
- 包含已审阅的 [Drama Skills 0.9.0](https://github.com/zenstory-ai/drama-skills/releases/tag/v0.9.0)（`dafe80ee390ec8be5a7ec8dd156a84d511f8e7dd`，11 Skills）、NovelToGame **0.5.0**（`bf0ffbc0cedf20b3f40ba9b60212af27f6713221`，7 Skills）及 video-recap-skills **0.6.2**（`5785c33d8b5172cfa2837a8a0d57eb4b87837475`，7 Skills）文档更新。Drama 的旧作者模板随上游退役，创作按所需 Markdown 文档交接；NovelToGame 世界设计入口明确交付完整切片设计，原型由后续 build 阶段构建。

### Fixed

- 适配新版 DSH 的子角色启动接口，修复 `oh_story_role` 在新 alpha 上无法运行的问题；角色提示词与工具权限在首轮模型请求前生效，取消会停止并释放对应子角色，默认 rc 宿主继续使用原接口。
- 双语 README、安装与升级说明按当前宿主线整理，区分技能目录发现与按需正文读取、短剧核心五文档与剪辑记录、付费媒体任务确认与普通模型调用；安全说明按实际 Session 文件系统、预览和并发写入边界校正。badcase、配对与真实样本保留。短剧 demo 字节与新固定来源完全一致，只更新来源提交登记，不重写历史输出。

## [0.1.15] - 2026-10-10

### Changed

- 同步 [Oh Story 0.8.5](https://github.com/zenstory-ai/oh-story-claudecode/releases/tag/v0.8.5)（`2cf7be61b139f3852c82f981a7ff4eed2aaf5926`，`agents_version` 仍是 34，13 Skills、7 Roles 不变）：写正文时作者记忆的篇幅（单次查询 2048 字节）改按写手实际读到的「- 习惯原文（编号）」计算，编号、分类等格式不再占篇幅，同样篇幅能带上约一倍的习惯（每条 40 字左右时从 8 条到 15 条，20 字左右时从 11 条到 27 条）。篇幅不做成可调，装不下也不暂停写作（[#61](https://github.com/zenstory-ai/oh-story-dsh/issues/61)）。
- 上游扫榜给起点、七猫加了「书库新书」采集，「扫七猫新书」这类说法也会进长篇扫榜。DSH 原生扫榜不运行随包采集与汇总脚本，只用当前 Preset 的网页工具，所以这份新书采集和汇总口径的修复在 DSH 里不会自动生效。

### Fixed

- 有作者习惯这章没带上时，写完一章（日更是一批）的汇报里会用原话点名是哪几条，并建议说「整理作者记忆」；原来只在内部核对报告里记一笔，作者看不到，没带上的超过 20 条时数目还会少报（[#61](https://github.com/zenstory-ai/oh-story-dsh/issues/61)）。
- 书放在工作区的 `长篇/`、`短篇/` 文件夹下时，写章的组装脚本能认出工作区并自动带上全局与本书的作者习惯，不再查询失败、退回对话里手查；工作区认不出、书目录下又只有本书记忆时不再代查，避免把本书记忆挪位后再也读不出来。DSH 默认的单书布局（工作区就是书根）照常识别。

## [0.1.14] - 2026-10-08

### Added

- 短剧「生产」视图的「画布」改为无限画布：拖动空白处（左键或中键）平移，滚轮以光标为中心缩放（10%–300%），节点坐标不受限制；新增「适应」框选全部节点，「复位」清空布局后重新框选。画布获得焦点时方向键平移、`+`/`-` 缩放、`0` 适应；单击节点选中、Enter 打开原文，选中素材时它的连线一起高亮。每集的视野随布局一起按集保留在当前页面。
- 新增每日运行的 `Upstream Updates` 工作流：四套上游 Skills 的最新 release 领先 manifest 固定提交，或 `@deepseek-ai/dsh` 的 npm dist-tag 指向插件未声明的版本时，自动开一个带同步清单的 `upstream-update` issue；关闭即表示不跟该版本，不再提醒。本地可用 `pnpm upstream:updates` 预览。

### Changed

- 同步 [video-recap-skills 0.6.2](https://github.com/zenstory-ai/video-recap-skills/releases/tag/v0.6.2)（`539168622918e058bd250c793b82f043eced31e0`）：dub（英译中原声复刻）必须显式带 `--confirm-voice-rights`，缺少时在建 `work_dir`、抽音频和任何外发请求之前报错，其他模式传入也报错；技能桥要求 Agent 先向用户确认视频音频使用权与说话人同意克隆，确认后才加该参数。**旧 `work/` 打印的 dub 续跑命令需要补上这个参数。** video-script 与 video-voiceover 写明每条远程调用发送的内容与关闭方式；没有 `MIMO_API_KEY` 时旁白评审直接退出，不再把稿件发出去。
- 「生产」视图统一视觉：生成环境与格式提醒收进顶部状态胶囊，默认收起，点开后逐行列出各供应商缺失的环境变量与 Adapter 配置文件（可复制完整路径）；未配置供应商显示为空心灰点，只有 Python 低于 3.10 或 Adapter 写入失败才标红。镜头、素材、任务、成片与项目媒体库统一卡片圆角、间距、mono ID 与状态色，素材类型标签浮在媒体上，提示词收为 3 行；「任务」空状态给出下一步。

### Fixed

- 画布缩放后滚动范围不再停留在旧尺寸，最后几个镜头也能到达；拖到画布左上方之外的节点不再找不回来；画布外框按剩余高度填满，不再出现双层滚动；别处选中或 Agent 聚焦的镜头会被带进画布视野，键盘把节点移出视野时视野跟随。拖动与缩放期间只在画布本地渲染，结束后才写入工作台状态。
- 「成片」行的镜头 ID 不再在窄列里逐段换行；500px 紧凑布局下素材选择独占一行、上下移按钮竖排，不横向溢出。
- 修复 npm 发布把相对 tgz 路径误识别为 GitHub 仓库地址的问题；增加严格绑定原始制品的一次性恢复流程，补齐 0.1.13 的 npm 渠道，不移动标签或覆盖已发布资产。
- 修复公开渠道验收把 npm 传播期间的 404 当成可用元数据的问题，使其进入现有有界等待，而不在空值上读取完整性。

## [0.1.13] - 2026-10-03

### Added

- 同步 [video-recap-skills 0.6.1](https://github.com/zenstory-ai/video-recap-skills/releases/tag/v0.6.1)（`88af4d4f37b09510a1169e945d43d0532770a8e4`）：新增第七个 Skill `video-reference`，用户可调用入口增为 `/video-recap`、`/video-script`、`/video-reference` 三个；视频参考、镜头抽样与契约校验随包交付。
- 短剧生产视图支持原生静态图与混合素材合成：镜序默认优先视频，也接受关键帧兜底；每个镜头可显式选择同集 SHOT/IMG 静帧（含 `交付/EPxxx/`）或视频，显式选择优先于自动视频，源丢失时阻塞而不静默替换。预览实际选中的源，并把 SHOT/IMG 静态素材与 MOTION 视频的时长身份准确交给装配流程。角色 `reference_audio` 绑定具体人物，严格核对 `reference_roles`、身份与禁控条件；音频仍不进入图片参考选择器。自动生成的通用 profile 默认不声明 `reference_audio`；必须通过 `OH_STORY_DRAMA_ADAPTER_CONFIG` 为已核实支持声音参考的具体模型显式声明，缺失声明时付费提交前拒绝。

### Changed

- 默认宿主升到 npm `latest` 的 DeepSeek Harness `0.2.0-rc.2`，并单独接受显式试用线 `0.2.1-alpha.1`；peer 范围为 `>=0.2.0-rc.2 <0.2.1-0 || >=0.2.1-alpha.1 <0.2.2-0`。alpha 删除旧 invariant 导出并拆分 Composer stats，插件不再依赖旧导出或注册旧 Slot；工具调用跟随支持参数尚未就绪的 `args-preparing` 阶段。安装与启动必须使用同一条版本线。
- 同步 [Drama Skills 0.8.1](https://github.com/zenstory-ai/drama-skills/releases/tag/v0.8.1)（`4e48ccbf0f77da757d7cacc6937b1cc59c124845`）。除角色绑定参考音频外，静态与混合素材装配保留 creator-first 文档为权威，生产 UI 只投影选择和实际成果。
- 同步 [NovelToGame 0.5.0](https://github.com/zenstory-ai/novel-to-game)（`e2695b720591335321738039b869f418593b1985`）：《金瓶梅 · 风月总账》标题不变，示例实现由旧 ledger 换成 ADV；默认截图与演示也改走 ADV。**旧存档不会迁移，升级后请清除该示例的旧站点存储并重新开始。**
- video-recap 最终质检升到 schema 2，`over_budget` 只由 lint 判定，旧标志和 QC 路径已删除；ffmpeg 没有 libass 时交付外部 SRT。**升级既有视频 `work/` 可能重新生成 ASR、剪辑、TTS 与索引；不得沿用旧 PASS，也不得伪造通过记录。**
- Oh Story 保持 0.8.4，不改 13 Skills、7 Roles 与既有小说项目协议。
- 发布流水线改为先验证稳定 Tag、版本、变更记录、受保护 `main` 祖先关系与同一提交的完整 CI，再只打包一次并按 run/attempt、源码提交与 SHA-256/SHA-512 清单提升同一份产物。生产 Job 另把 manifest、promotion proof 与 CI proof 的 SHA-256 交给每个消费 Job，发布前还会重新读取远端 Tag 与 CI 最新 attempt，协同替换 artifact 内文件或移动 Tag 都会失败。GitHub Release 和 npm 分到最小权限 Job；重跑只接受完全相同的既有公开字节，不再覆盖资产或把鉴权、限流、网络错误误当成「尚未发布」。正式发布后还会匿名核对 GitHub 下载、npm `dist.integrity` 与隔离安装。手动触发只允许 `main`，仍是不会发布的演练。

### Fixed

- 原生 DSH 工具参数跟随不再把 `args-preparing` 当成可解析的完整参数，避免 alpha 宿主在参数真正到达前产生错误预览或丢失后续文件跟随。
- 500px 紧凑布局中成片来源选择器独占一行，保持可操作且不横向溢出；付费测试失败输出不再附带可能含密钥的原始异常 cause。
- 发布验证补齐静态 FFmpeg 合成、角色音频引用、ADV 全路径与视频参考/QC 契约；完整上游视频测试用带 freetype、harfbuzz、libass 的 FFmpeg 运行，不把缺少 `drawtext` 的环境失败冒充通过。
- 打包器只按知识资产根目录内的相对路径排除 `.omx` / `.omc` 本地状态；仓库本身放在 `.omx/worktrees/` 等父目录时，不再误删全部随包 Skills。

## [0.1.12] - 2026-09-28

### Changed

- 适配 [DeepSeek Harness 0.2.0-rc.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.0-rc.1)（自 `0.1.7-rc.2`）。插件声明的 DSH 兼容范围从 `>=0.1.7-rc.2 <0.1.8-0` 改为 `>=0.2.0-rc.1 <0.2.1-0`，只兼容 DSH 0.2.0 这一条补丁线：**安装与启动命令都要换成 `@deepseek-ai/dsh@0.2.0-rc.1`**，还在 DSH 0.1.7 上的请继续用插件 0.1.11。0.2.0-rc.1 在 npm 上是 `next` 标签，不带版本号的 `npx @deepseek-ai/dsh` 仍解析到 `latest`（`0.1.7-rc.2`），两条命令都要写明版本。插件用到的 DSH 接口在这一版没有破坏性变化，工作台代码不变；四套随包 Skills 的版本也不变（Oh Story 0.8.4、Drama Skills 0.8.0、NovelToGame 0.4.0、video-recap-skills 0.6.0）。

## [0.1.11] - 2026-09-27

### Added

- 同步 [video-recap-skills 0.6.0](https://github.com/zenstory-ai/video-recap-skills/releases/tag/v0.6.0)（`e7eb0a8`，自 0.5.0 `ec369e7`）：新增资源库与模板（`library.py check|list|show` 只读校验，`--project recap_project.json` 把字幕样式、音色、BGM 或包装模板绑定到一次运行，每次运行写 `resource_lock.json`）、静态包装图层、`--audio-mode narration|source-mix|adopted-packet-copy`（不写解说、保留原声的剪辑）、自建 TTS `--tts-provider index-tts`（`INDEX_TTS_ENDPOINT` + `INDEX_TTS_VOICE`）与 `--require-final-qc`；ffmpeg 9 上的长剪辑渲染重新可用，dub 模式不再要求 libass。「视频」工作台列出剪后片质检、项目绑定与资源锁定三份新产物，技能桥写明项目绑定放在 `video-recaps/<project>/recap_project.json`。
- 同步 [Drama Skills 0.8.0](https://github.com/zenstory-ai/drama-skills/releases/tag/v0.8.0)（`0afa4ea`）：改编爽点先行，新增节奏档案（`short-drama.json` 可选的 `rhythm_profile`）、系统流 / 逆袭 / 重生穿越题材卡与年代锚点；分镜每镜新增「运镜」行；剪辑单新增「画面文字」与「音效」行，`render` 在同一场景内自动接镜、混入音效、叠加画面文字，`verify` 额外报告切点亮度变化、疑似坏帧与画面文字 / 音效落点；新增 Wan 3.0 视频提示词方言（没有随包 adapter，只作提示词写法）。内置 adapter 与所需环境变量不变。
- 写正文守卫对齐 Oh Story 0.8.1：长篇新章的细纲如果只是空壳（去掉 BOM、行首 `#` 与空白后不到 30 字，全角空格也算空白），写正文会被拦下，提示先把细纲写完整；同一章有多份细纲时任一份有内容即放行，读不出或不是 UTF-8 的细纲按已写处理，与上游一致。

### Changed

- 同步 [Oh Story 0.8.4](https://github.com/zenstory-ai/oh-story-claudecode/releases/tag/v0.8.4)（`4a50d55`，`agents_version` 32 → 34，跨过 0.8.1–0.8.3）：每一步只加载用得上的规矩（单次加载压到 35K 字以内），开书按「定方向 → 定设定 → 卷纲 → 细纲」分段、每段落盘后可以新开对话接着做；导入改为按确认点分时刻，全程保留 `.story/work/导入记录.md`，细纲按 10–20 章一批反推；拆文每个 Stage 独立成文件，长篇拆文批次多了按字数折算的情节点下限；扫榜结论落盘到 `扫榜/{日期}/`；细纲可以写 `字数范围：A-B`；章节检查缺 Node.js 时报「工具不可用」而不再当作通过。在 DSH 里所有 Role 都用会话模型，上游把写手改用 Opus 的调整不适用。
- `story-explorer` Role 可以读随包的 agent 参考资料：上游 0.8.2 把写前对标文风召回的流程挪进 `agent-references/benchmark-style-load.md`，Role 需要 `oh_story_bundled_reference` 才能读到。
- 长篇拆文与导入的批次派发按上游照抄计划字段，多了 `min_plot_points` 与计划给出的 `handoff_cache`；提交被拒时带上全部字段和错误码重新派发同一批，让 chapter-extractor 只改出错处。
- 导入覆盖层跟随上游新顺序：Phase 3-L 的 Step 2 复制正文、Step 10 分批反推细纲、Phase 4 初始化追踪，`.story/work/导入中.md` 在 Phase 4 的 `tracking_commit.py init` 与 `check` 都通过后删除；需要的脚本改为 `build_outline_brief.py`、`tracking_commit.py`（Python 3）与 `check-outline-contract.js`（Node）。上游新增的「先装写作环境」选项在 DSH 里不出现，导入记录直接记为已装。
- 写后提醒指向上游新的位置：新书第一章的追踪初始化现在在 `workflow-chapter.md` 开头，旧的「首次初始化」一节已不存在。
- 原生扫榜 Skill 把结论写进 `扫榜/{YYYYMMDD}/`：长篇写 `选题决策.md`（带「扫榜日期」），短篇写 `短篇扫榜结论.md`，与上游 story-long-write 开书、story-short-write 构思的接续一致；原生 `story` 路由在整理作者记忆或迁移「本书：」条目时加载新的 `author-memory-maintenance.md`。
- 短剧剪辑覆盖层与「成片」页指令按 Drama Skills 0.8.0 重写 `render` 的职责：切段、同场景自动接镜（CUT 写「画面」校正即替代，`- 画面：不校` 跳过，交付规格 `- 接镜匹配：无` 整集关闭）、拼接、混入「音效」行、烧字幕与画面文字、可选颗粒、统一响度；「音效」行之外的混音仍是经审批的外部 ffmpeg 步骤。**剪辑单里只要有「画面文字」就必须用 Remotion**，它装在项目外的 `~/.cache/short-drama-edit/remotion`，只有创作者同意安装时才走，未同意就不写「画面文字」行。**0.8 之前装过 Remotion 的，要在该目录重新 `npm install`**（新增两套字体包）；叠层文件从 `字幕叠层.webm` 改名为 `叠层.webm`。**重新渲染已有剧集时画面会变**：同场景自动接镜默认开启，字幕样式也换了；想保持旧画面，在交付规格写 `- 接镜匹配：无`。重新审查可能对已有项目新报 STY-07、STY-29、AST-14。
- **video-recap-skills 0.5.0 时停在中途的视频项目不能续跑**：运行清单的 `source_video_fingerprint` 换成了 `source_video_identity`，还新增了 `audio` 一段，续跑旧 `work/` 会报 `source_video_identity: expected …`。新开一个 `work/` 目录，或从第一阶段重跑。`recap.py --allow-sparse-cut` 与 `cut.py --narration`、`--no-narration-map`、`--allow-sparse-cut` 已删除，剪辑一律先剪片、再对着剪后片写解说；`recap.py` 不再接受缩写参数；字幕渲染版本升到 9，已有字幕会重新渲染。
- 「视频」工作台对 `--audio-mode source-mix` 与 `adopted-packet-copy` 的运行不再显示「等待解说词」：剪完直接进入合成，整段模式没有暂停点。
- 「视频」工作台的配音环境检查改用上游认的供应商名（`auto`、`mimo-tts`、`fish-audio`、`index-tts`，默认 `auto`）。此前按 `fish` 判断，设了合法的 `TTS_PROVIDER=fish-audio` 反而不显示 Fish Key 状态；现在 `fish-audio`、或 `auto` 且没有 MiMo Key 时显示 Fish Key，`index-tts` 时显示 `INDEX_TTS_ENDPOINT` / `INDEX_TTS_VOICE` 是否都已设置。
- 短剧演示 fixture 换成上游 0.8.0 的示例：同一集从 8 镜扩到 22 镜、11 项素材，README 的示例片段与报错行号随之更新。NovelToGame 在 0.4.0 之后没有新发布，保持 `d76cdca`。

### Removed

- 随包资产不再包含上游新增的独立 dashboard：video-recap-skills 的 `dashboard_server.py`、`dashboard_*.py` 与 `assets/dashboard/`，Drama Skills 创作台 v2 只被 dashboard 引用的 `creator_views.py`，以及 Oh Story `story-setup/references/` 下 8 份按宿主拆分的 `deploy-*.md`。DSH 的「视频」「短剧」工作台与原生 `story-setup` 取代它们；技能桥写明 dashboard 请求指向「视频」工作台，查看资源库改用只读的 `library.py`。视频流水线实际引用的 `library.py`、`project_binding.py` 与 `resource_lock.py` 照常随包。

## [0.1.10] - 2026-09-25

### Added

- 同步 [Drama Skills 0.7.1](https://github.com/zenstory-ai/drama-skills/releases/tag/v0.7.1)（`795cb80`），新增第五个内置 adapter MiniMax Speech（`minimax-speech`，语音）：必需 `MINIMAX_API_KEY`，可选 `MINIMAX_BASE_URL`，超时 600 秒。它自动登记进不含凭据的 adapter 配置，`short-drama-produce` 的 DSH 覆盖层会列出它，「生产」视图的「生成环境」条多出「语音 · MiniMax Speech」一项，同样只报告变量是否存在。模型与 `voice_id` 要由账号与文档显式给出，上游不内置音色清单。**自己用 `OH_STORY_DRAMA_ADAPTER_CONFIG` 维护 adapter 配置的，要补上 `minimax-speech` 一项，否则语音任务在 run 时报「adapter profile is missing」。**

### Fixed

- 修复工作台在 DeepSeek Harness 0.1.7 上整体空白（[#50](https://github.com/zenstory-ai/oh-story-dsh/issues/50)）。DSH 0.1.7 删除了 `SessionSnapshot.queue`，插件读它时抛出 `TypeError`，`oh-story.workspace` 整个 Slot 被错误边界收走，面板和「创作工作台」按钮都不出现；升级到 `0.1.7-rc.2` 也一样。DSH Queue 现在改读宿主的 `inbox` 投影（`next-turn` 列），按不可信的线上数据逐项校验，并与 DSH 自己的 QueueDock 一样，跳过已被 Transcript 认领、只是尚未退场的行。任务 ID 改在整条排队文本里匹配，不再受旧版 200 字预览截断影响。
- 切换会话不再丢失工作台状态。DSH 0.1.7 会在会话切走时释放该会话的 Store 实例，未保存的手写草稿、短剧生产任务、镜序与画布布局都会跟着消失；它的 `SessionProvider` 也不再按会话重新挂载子树，切回时聊天记录要重新加载，历史里最后一次 Agent 写入又会被当成新写入，把编辑器拉走并改回预览。插件现在按会话保留一份页面生命周期内的工作台记忆，任何新的 Store 实例在渲染前先还原，已跟随过的 Agent 写入也记在其中，并自行按会话重新挂载。
- Agent 写新文件时，工作台在 DSH 0.1.7 上重新跟到那个文件。0.1.7 在模型写完参数到工具真正派发之间（pre-execute hooks、需要批准时的等待）会把这次调用从所有实时视图里隐去，编辑器里的实时预览随之消失，文件落盘前选中也被退回第一章。现在从该步骤已完成的消息里取回参数，并在 Turn 结束前保留 Agent 的预览。
- 首次启动的使用引导在 DSH 0.1.7 上重新出现。0.1.7 的新主目录会直接进入「默认工作区」里的一个空白会话，不再有「尚无会话」的状态，0.1.8 加的引导因此永远不显示；现在只要当前会话仍是空白、所在工作区也没有创作项目，就在会话首页显示引导，发出第一句话后自动收起。
- MiniMax H3 的「生成环境」状态不再在缺少时长上下限时显示就绪。上游要求每个 H3 任务都带整数时长，没有 `MINIMAX_VIDEO_MIN_DURATION` / `MINIMAX_VIDEO_MAX_DURATION` 时 adapter 直接拒绝，这两个变量此前被错标为可选；新增测试按各供应商参考文档的「Required environment」逐项核对必需变量。
- 工作台只挂到当前会话的主对话列。DSH 0.1.7 会在右侧栏的子 Agent 对话里复用同一套对话内容，此前的选择器可能把工作台挂进子 Agent 对话；Chat 底部留白也只加在顶层对话流上，不再加到每个折叠的步骤分组里。
- 成片任务的 DSH Turn 结束却没有成片时，不再提示「避免重复计费」——装配是本地 ffmpeg，不产生费用；改为提示去 Chat 查看 `edit_tool check` 的阻断项（未采用镜头理由、画幅/帧率不一致等）。较新的成片任务真正开始执行时，同一集上一条悬而未决的成片任务才标为失败并保留原因，不会被新成片一起标成「已完成」；新任务派发失败或被移出 DSH Queue 时，旧任务仍可在 Chat 里完成。

### Changed

- 固定的 DeepSeek Harness 从 `0.1.5-rc.1` 升到 `0.1.7-rc.2`（npm `next`）。除上面几处修复外，插件跟进了三处接口变化：运行中的工具调用新增没有参数的 `preparing` 阶段，只在 `start` 阶段读取 `argsRaw`；消息来源取消了共用的 `plugin` 类型，写后提醒改为插件自己声明的 `oh-story-post-write`（`notice` 形式）；`@deepseek-ai/cordis` 升到 `4.0.4`、`schemastery` 升到 `3.18.4`。0.1.7 会把会话记录升级到新格式，升级后不能再用同一个 DSH 目录退回 0.1.5。**0.1.9 及更早的插件不要装在 DSH 0.1.7 上。**
- 对 DSH 的 `peerDependencies` 收紧为 `>=0.1.7-rc.2 <0.1.8-0`。此前写的是 `^0.1.5-rc.1`，在 0.x 下等于声明兼容整个 0.1 系列，DSH 在补丁版本之间删掉 `queue` 时插件仍被当作兼容而加载。DSH 0.1.7 会在加载插件时按 peer 范围检查运行时版本，不在范围内时给出明确的不兼容提示（可用 `dsh plugin allow-version` 自担风险放行），而不是渲染出一个空白工作台。
- 同步 [Oh Story 0.8.0](https://github.com/zenstory-ai/oh-story-claudecode/releases/tag/v0.8.0)（`2bb1da1`，`agents_version` 30 → 32，跨过 0.7.11）：长篇单章流程瘦身，追踪先用 `tracking_commit.py draft` 生成草稿再由 `storyctl.py chapter commit` 提交；规划与正文分开授权，写大纲、卷纲、细纲不再顺带写正文；追踪只在第一章正文前初始化，开书与规划阶段不再生成 `tracking/`；长篇拆文改为 Python 3 驱动的单状态运行时，并新增可选灵感库。0.1.9 记录的细纲情节点表「分辨率」一列在 0.8.0 改为可选。
- `chapter-extractor` 按上游改为可写（`write` / `edit`，仍无 `bash`），自己把整批结果写进 `{拆文目录}/_analysis_cache/输入-{批次ID}.md`。DSH 侧新增写入围栏，只放行上游 `analysis-input-guard` 认可的这一类文件；子 Agent 身份取自 DSH 写进子会话 `subagent/descriptor` 的 Role 标签，其他 Role 与主 Agent 不受影响。长篇拆文与导入的覆盖层写明批次派发、逐个提交与 Python 3 缺失时的提示。
- 写正文守卫对齐上游的细纲门禁：长篇书（有 `outline/` 或 `tracking/`）新建章节前必须有对应细纲，不再因为 `tracking/_tracking-state.json` 缺失而放行；书放在工作区子目录时同样受保护，改写已有章节不再要求细纲，拦截提示给出补零的细纲文件名。DSH 单书布局下上游的导入放行条件几乎对不上，`/story-import` 复制既有书稿时会被拦下，所以导入覆盖层改为先建 `.story/work/导入中.md` 导入标记、追踪初始化并检查通过后删除，守卫只在尚无追踪状态、且存在导入标记（或上游的 `deconstructions/{书目录名}`）时放行。长篇写作覆盖层要求正文只用 write/edit 工具写入，不经 shell 重定向或脚本，好让守卫、写后提醒与小说视图都看得到。
- 写后提醒只在长篇书的主会话里出现，`oh_story_role` 子 Agent 不再收到；它说明一章写到一半也会出现，新书尚未初始化追踪时先按「首次初始化」运行 `tracking_commit.py init` 与 `check`，本章收尾时用 `tracking_commit.py draft` 与 `storyctl.py chapter commit` 提交，绝不手改追踪状态或派生视图。
- `story` 原生路由新增灵感库入口；只说 `/story` 时给四个白话选项；作者记忆改为工作区与书两级，单书布局下书级条目在 `.story/author-memory/书级/`。**升级前写在工作区的「本书：」条目要对每本书运行一次 `author_memory_commit.py migrate --workspace {工作区} --book-root {书目录}`（DSH 单书布局下两个参数都是工作区本身）才会重新参与查询，也可以对 Agent 说「整理作者记忆」。**已在写的长篇不用迁移；已有正文却没有追踪状态的旧项目，写下一章前先走 `story-import` 的「旧追踪项目迁移」。
- 技能桥禁止经任何通用子代理工具（DSH 的 `subagent`、`subagent_fork`，或按 `subagent_type` / `agent_type` / `agent` / `TypeName` 传 Role 名）启动 Oh Story Role，只能用 `oh_story_role`。上游 0.7.11 起只写在部署模板里的「与作者协作」约定（用写书的话说、作者报告不带代码块围栏、写作习惯只经 `author_memory_commit.py` 记录、不改随包 Skill 文件、脚本出错时停下并给出命令与报错）补进技能桥，`story-setup` 的收尾报告改为「现在可以做什么 → 你还需要做的事」。审稿降级为单人时，只说明是本会话的 `oh_story_role` 或子 Agent 运行时不可用，不再照上游模板让作者去跑 `/story-setup`。扫榜报告按上游只讲结论与可写方向，短篇扫榜「市场概况」新增可信度。
- Drama Skills 0.7.1 的剪辑检查双向核对镜头覆盖：《视频提示词.md》里的每个 `## MOTION-*` 要么成为某个 CUT 的「来源」，要么写进《剪辑单.md》第一个 `## CUT-` 之前的一行 `- 未采用镜头：MOTION-…（理由：…）；MOTION-…（理由：…）`，否则 `edit_tool.py check` 阻断。**0.7.0 写的剪辑单漏写未采用镜头的，需要补上这一行。**`check` / `render` 还会拒绝画幅或帧率不一致的素材；DSH 覆盖层与「成片」页的指令写明：经审批用 ffmpeg 统一到交付规格，输出放在剪辑阶段自己的 `制作成果/成片/规格统一/` 下，「来源」改指新文件后重跑 `check`。
- 字幕说明不再称「零依赖」：默认硬字幕路线需要带 libass 的 ffmpeg。「声音」行只是记录，内置 render 不执行它；混音、配乐或格式转换是另一步经审批的外部 ffmpeg 处理，先写临时文件，按交付响度重新做整片响度标准化，再替换 `成片/成片.mp4`，最后对交付文件运行 `verify`。《剪辑单.md》的定位随上游更新为记录素材取舍、入出点、后期处理与交付规格。
- `short-drama-produce` 覆盖层写明 `oh_story_production track_job` 只登记图片与视频任务，语音和音乐任务照样走预检与确认，但不进任务板，在本插件里也不会成为视频任务的参考。单项与批量生产提示词把工作台列出的参考标为补充，起始帧、结束帧的角色只取自来源条目「输入参考图」记录的用途；目标方言要求整组以参考图送入（如 MiniMax H3）时按方言翻译并在预览中说明。媒体库里的按钮改为「设为补充参考」。
- 同步 [NovelToGame 0.4.0](https://github.com/zenstory-ai/novel-to-game)（`d76cdca`）：Skill 目录与产物协议不变；新增可选的 Blender 资产路线，《金瓶梅》示例重做了标题、开场与夜访呈现并重新录制验证。随包示例不再附带只供上游部署测试用的 `build/app/test/`，同步也不再把本地检出里被忽略的 `.omc/` 状态带进包。video-recap-skills 在 0.5.0 之后没有新发布，保持 `ec369e7`。

## [0.1.9] - 2026-09-10

### Added

- 同步 [Drama Skills 0.7.0](https://github.com/zenstory-ai/drama-skills/releases/tag/v0.7.0)（`bc96c5e`），新增第 11 个 Skill `short-drama-edit`：把已生产的逐镜素材装配成成片。它把每一刀的入出点、镜序、字幕、声音与接镜校正写进《剪辑单.md》，再由 `edit_tool.py` 的 `check` / `render` / `verify` 核对文档、渲染成片、测量交付数字，输出落在 `剧集/<EP>/制作成果/成片/`。《剪辑单.md》不是第六份创作文档——五文档仍是创作真相，剪辑只记录「已有的这些素材，哪些帧进成片」，改台词、镜头职责或时长仍回到拥有它们的文档。
- `short-drama-produce` 的 DSH 覆盖层写明中断任务的取回路径：视频任务在提交那一刻就已计费，`audit` 报出 `orphaned_provider_job` 时用 `collect` 取回结果——传的是 `--job-id`，即报告里那个 drama 任务 ID，供应商任务 ID 由 `collect` 自己从 run handle 读出。`collect` 不花钱，因而不走确认闸门；直接重投同一个任务会让创作者付两次。

### Changed

- 短剧「成片」页改为把排定的镜序交给 `/short-drama-edit`，而不再让 `/short-drama-produce` 用临时的媒体/命令工具自行拼接。上游 0.7.0 之前套件没有装配阶段，成片只能由插件即兴合成到 `制作成果/成片-<任务 ID>.mp4`；现在装配由上游拥有，插件只负责把镜序、剪辑单路径和 DSH 权限边界交代清楚。成片任务因此改按交付物路径（`制作成果/成片/成片.mp4`）关联——上游用固定文件名，文件名里不会带工作台的任务 ID——并记下派发时已存在的版本，避免上一版成片把新任务直接标成已完成。固定文件名不带任务 ID，一条成片就能对上同一集的每个成片任务，所以已取消或已失败的成片任务不再被后来的成片改写成「已完成」（失败任务的报错也不会被抹掉），已完成的任务继续指向它自己渲出的那条；「合成成片」在上一个成片任务落定前不可点，避免第二个任务被第一条成片直接判完、连带失去从 DSH Queue 移除它的入口。
- 固定的 DeepSeek Harness 从 `0.1.2-rc.1` 升到 `0.1.5-rc.1`（npm `next`）。插件源码不需要改动：Queue、`updateQueue` / `QueueAction` 与工作台依赖的 Slot、锚点和快照字段都保持不变。`pnpm-workspace.yaml` 的 `overrides` / `minimumReleaseAgeExclude`、npm 包 peer/dev 依赖、README 与发布文档的安装命令，以及两条原生测试脚本里的 `dshVersion` 同步更新——最后一项才决定 `pnpm test:dsh` 真正装进来的 DSH 版本。
- 同步 [Oh Story 0.7.10](https://github.com/zenstory-ai/oh-story-claudecode/releases/tag/v0.7.10)（`abe9663`，`agents_version` 29 → 30）：长篇新增排纲供给自查、A/B/C 创作授权与写手自由区，新增物按后续义务分三档（细纲情节点表因此多出「分辨率」一列），写手 prompt 改由脚本组装并按当前单元读取卷纲；短篇新增写前交付参数预检；长短篇按需分阶段加载参考，去味仅执行指定 Gate。
- 同步 [NovelToGame 0.3.1](https://github.com/zenstory-ai/novel-to-game)（`e13a6fb`）与 [video-recap-skills 0.5.0](https://github.com/zenstory-ai/video-recap-skills)（`ec369e7`）：两者均为上游的边界校验收敛与冗余代码清理，Skill 目录与产物协议不变。

### Fixed

- 打包与 lint 的两条护栏此前把上游资产误当成本仓库的代码。`short-drama-edit` 随包附带一条可选的 Remotion 字幕排版路线，它带自己的 `src/` 与 TSX 文件：发布包的「不得包含源码」检查改为只拒绝本插件自己的 `package/src/` 与 `package/tests/`，ESLint 与 `tsconfig.lint.json` 则整体排除 `packages/knowledge/**`——上游资产逐字随包交付并由 parity 校验哈希，本仓库不该改它的写法。
- 原生集成测试定位插件 Browser 模块的方式改为容忍压缩与未压缩两种注册写法。合并后的 Browser bundle 两种形式都有，此前只按压缩写法找下一个模块边界，切片会一路越过插件、把紧随其后的 DSH 模块也算成插件代码（`MutableSessionEventSource` 因此被当成遗留的 `EventSource` 接口）。

## [0.1.8] - 2026-09-06

### Fixed

- 首次首页尚无会话时显示「Oh Story 已加载」与添加作品目录、生成首个创作文件的使用引导，避免安装成功却看不到工作台入口；进入会话后自动收起。
- README 安装命令显式提供 pnpm，修复仅安装 Node.js 时 `plugin add` 报 `pnpm not found on PATH`；补充带 token 的浏览器入口、工作区与会话步骤及无界面排查说明。
- 原生集成测试增加没有 workspace / Session 的首次启动检查，覆盖引导的窄屏布局及进入会话后的移除。
- 修复点击编辑器预览等按钮后，缩小窗口可能使长答复尾部被输入框遮挡的问题：按钮点击不再被误判为拖动 Chat 滚动条。

## [0.1.7] - 2026-09-04

### Changed

- 工作台不再接管每一次会话（[#29](https://github.com/zenstory-ai/oh-story-dsh/issues/29)）。DSH 是通用 Harness，而此前只要装上插件，任何 Session 都会被改成三栏（游戏/视频为两栏）布局，官方 Chat 被压到右侧且无法关闭，写代码或普通对话时同样如此。现在只有当前 workspace 真的存在小说、短剧、游戏或视频项目时才接管布局；随包的《金瓶梅》示例不算作 workspace 创作项目。没有创作项目时插件在界面上完全不出现，会话由 DSH 原样渲染，`Ctrl/Cmd+S` 与 Chat 里的文件名点击也不再被工作台接管。Agent 写出第一个创作文件（例如 `/story-setup`）后，工作台会在同一次会话里自动出现。
- 固定的 DeepSeek Harness 从 `0.1.2-alpha.3` 升到 `0.1.2-rc.1`（上游 `a66e470204`，npm `next`）。插件源码不需要改动：上游这四个版本把 Session 序号改成品牌类型（`SessionSeq` / `SessionLogOffset`），fork 元数据 `seedLength` 改为 `isSeeded` 加 `inheritedEventCount`，Chat 改为按节点键订阅（`useChatNode` / `useChatNodeProcess`），Composer 的 `overlay` / `leftItems` / `rightItems` / `footer` 改由 InputBar 自己渲染 Slot，Chat 滚动几何改为每 500 ms 采样一次并以 `scrollend` 收尾；工作台依赖的 `conversation.session` Slot、`data-conversation-scroll` / `data-composer-seat` / `data-chat-flow` 锚点与 `useChat` 快照里的 `timeline` / `legacy.runningCalls` 都保持不变。`pnpm verify` 与 `pnpm test:dsh` 在 rc.1 上全部通过；README、npm 包 README、发布文档、两条原生测试脚本以及 `pnpm-workspace.yaml` 的 `overrides` / `minimumReleaseAgeExclude` 的 `@deepseek-ai/dsh` 版本同步更新——后者才决定真正装进来的版本，只改 `package.json` 时 typecheck 与单测仍在旧版本上跑。
- 同步 [Drama Skills 0.6.5](https://github.com/zenstory-ai/drama-skills/releases/tag/v0.6.5)（`4cd5846`，上游 #100 / #101）。两处收紧既有项目要补字段，目录不变：《分镜.md》每镜「来源」必须以《剧本.md》真实存在的场景 ID（形如 `EP001-SC001`）开头，跨场次用 `、` 连写，剧本每一场都要被某镜认领或写进正文开头的 `- 未拍场次：<场景 ID>（理由：……）`；《剧本.md》场景标题收紧为 `## <场景 ID> 内|外|内外 · 地点 · 时间/天气`。可复制正文里四字以上的中文引文必须逐字来自《剧本.md》《视觉设定.md》或《分镜.md》（VID-25）。新增 `PLAN-...` 槽位：语法与 `REF-...` 相同，但定位符写 `IMG-...` 或 `SHOT-...`，表示图片由创作者在生成时自行挂载；这类镜头照常产出图生视频提示词，但不能交给 `short-drama-produce` 投产。没有参考图时技能会一次给出三条路（放进项目绑 `REF-...`、自己出图写 `PLAN-...`、明确改文生视频）。
- 「生产」视图按新契约解析「来源」：从字段里提取全部场景 ID 逐个对照《剧本.md》，带短引文或 `、` 连写多场的来源不再整条报「在剧本中不存在」，导航按场景 ID 定位；未写场景 ID 的旧写法仍按整段标题匹配。

### Added

- 短剧「生产」视图顶部新增「生成环境」条，说明 DeepSeek 只写提示词、图片/视频/音乐由供应商 API 生成，并逐个显示 GPT Image 2、Seedance、MiniMax H3、MiniMax Music 是否已在宿主机环境里配置、缺哪个变量；只报告变量是否存在，从不读取或展示 Key 的值。此前这些 API 有哪些、Key 配在哪里既没写进文档也没出现在界面上，生产任务会在 adapter 之前莫名停下。
- 插件启动时把四个内置 adapter 登记到一份不含凭据的 adapter 配置（默认在系统临时目录下仅当前用户可读写的 `oh-story-dsh-<uid>/` 里，按插件安装位置区分，原子写入，「生成环境」条会显示完整路径），并把该路径与每个 adapter 的必需环境变量写进 `short-drama-produce` 的 DSH 覆盖层：Agent 运行 `production_tool.py run` 时直接引用它，缺变量时先告诉创作者要导出什么，而不是在 run 里失败。自定义 adapter 时用 `OH_STORY_DRAMA_ADAPTER_CONFIG` 指向自己的文件。README 新增「配置媒体生成 API」一节。
- 工作台可随时收起。四个工作台的标题栏都有「收起创作工作台」；收起后会话立即回到 DSH 原生布局，只在会话区角落留一个「创作工作台」按钮用于恢复。DSH 的 Session Store 不持久化，因此该选择按 workspace 记在浏览器本地存储里：同一 workspace 的新会话和重启后的会话都保持上次的选择，显式选择始终优先于自动判断。

## [0.1.6] - 2026-09-02

### Fixed

- 长答复不再在窗口尺寸变化后躲到 Composer 后面（[#26](https://github.com/zenstory-ai/oh-story-dsh/issues/26)）。工作台把 Composer 座位叠在 Chat 列上，所以「读者被挤出尾部」不只是滚动位置不对，最后几行会直接落在输入框后面。此前贴底判定在 ResizeObserver 回调里现算，而那时 Chat 已经重排完，判定必然是「没贴底」；现在贴底状态只由用户自己的滚动（滚轮、触摸、拖动、非输入框按键）释放，布局引起的滚动不改它，滚到底则重新取回。同时把 Chat 正文纳入尺寸观察：窗口变化后正文还要重排几帧，每次回落都重新贴底，不再停在第一帧的瞬时高度上。

## [0.1.5] - 2026-09-02

### Added

- 完整嵌入 video-recap-skills 0.4.0（`106175e`）的 6 个 Skills、固定上游资产清单与 `video-recaps/<project>` 项目约定。
- 新增第四个「视频」工作台：桌面端左侧预览、右侧 DSH 原生 Chat；支持原片/剪后片/最终成片切换、阶段提示、关键产物检查、全屏、刷新和显式载入新版本，不引入多轨编辑器。
- 新增视频运行环境检查，只向浏览器返回 Python、ffmpeg/libass、ffprobe 与凭据是否就绪，不返回任何 Key 内容。
- 本地视频预览改用 HTTP Range 文件流，可预览超过 256 MiB 的长视频而不在 Host 内整文件缓冲；远程文件系统保留有界回退读取。
- 同步 Oh Story 0.7.9（`5de060f`）：新增工作区级作者记忆 `.story/author-memory/` 与随包脚本 `author_memory_commit.py`；新增细纲结构验收 `check-outline-contract.js`、短篇 Phase 2 与交付验收 `check-phase2-contract.js` 与 `check-delivery-contract.js`；长篇字数改用 `storyctl.py` 的 `visible_chars_v1` 口径；短篇改按场景功能分配篇幅与节奏，移除逐节最低字数、子事件数量、对白占比与固定钩子位置等机械配额，细纲的 `目标情绪` 与 `主角目标/关键选择` 不再接受 `[待补充]`。上游 `agents_version` 升到 29，DSH 的七个 Role 随插件打包，用户无需重新部署。
- 同步 Drama Skills 0.6.4（`ebcb02e`）：新增 `creator_markdown_check.py`，按剧集校验 creator-first 五份 Markdown 的跨文档结构；`project_tool.py` 新增 `export`，把每集现有文档与 `剧集/<EP>/制作成果/` 导出为带 `manifest.json` 与 `checksums.sha256` 的当前状态快照；《视觉设定.md》可写「连续性锁」，把跨镜不变的颜色、材质与形制固定到指定镜头；新增 Seedance 2.0、Seedance 2.5 与 MiniMax H3 版本化视频提示词方言、目标模型能力档案与可选的 `minimax-h3` 生产 adapter。
- 短剧每集 creator-first 文档新增「生产」视图：镜头卡、人物/场景/道具素材板、跨文档定位、批量生产、任务状态、版本选择、成片顺序与缺镜检查，以及可缩放拖拽的关系画布。
- 图片、视频与音频成果可由当前 DSH Session 的 Agent FileSystem 列出和预览；图片/视频会按稳定对象 ID 与任务 ID 自动回填到镜头和素材版本。
- 单项、批量与成片合成动作通过当前 DSH Conversation 发送 `/short-drama-produce` 精确任务，继续使用当前 Preset 可见工具、权限审批、Trajectory 和停止能力。
- 新增 `oh_story_production` 原生工具：Agent 可显式打开/聚焦生产语义目标、设置镜头顺序并登记自己实际执行的任务；装饰性的画布布局仍由创作者控制。工具不读写项目、不生成媒体，也不构成付费生产确认。
- 新增项目媒体库；已有真实成果可跨集搜索、预览、打开，并可显式挂为镜头额外图片参考。
- 图片与视频生产改为「完整预检 → 创作者明确确认 → Agent 登记同一任务 → Provider 执行」；任务板在确认前显示「等待确认」，并标明内置 adapter 契约与 DSH 运行环境边界。
- creator-first Markdown 投影采用轻量 `short-drama/v1` 协议：视觉素材支持显式稳定 ID，重复 ID、悬空引用、畸形标题和冲突运动块会定位到源文档。
- 稳定视觉资产 ID 与 `track_job` 登记说明通过 DSH short-drama 覆盖层下发，不改写固定的上游 Skill 文本，下次同步上游时不会被覆盖。
- 完整嵌入 NovelToGame 0.3.0 的 7 个 Skills、固定上游资产清单、`game-adaptations/<project>` 产物协议与《金瓶梅 · 风月总账》可试玩示例。
- 新增游戏制作面板：桌面端左侧实时试玩、右侧 DSH 原生 Chat；支持项目切换、刷新、全屏、构建版本提示与只读项目文件检查。
- 原生 DSH E2E 现在会操作生成的 workspace 游戏、进入《金瓶梅》首日场景、验证制作面板状态保活，并输出截图证据。

### Changed

- 固定的 DeepSeek Harness 从 `0.1.1-rc.1` 升到 `0.1.2-alpha.3`。上游把 `@deepseek-ai/dsh-client-runtime` 拆成 `dsh-client-store`、`dsh-api-session-controller`、`dsh-client-ui-chat`、`dsh-client-ui-session` 与 `dsh-client-ui-renderer`；`JsonValue` 移到 `dsh-util-values`；Chat 快照改由 `useChat` 提供，会话快照不再带 `chat` / `runningCalls`；会话记录去掉了主机预算的 `callView` / `resultView` 渲染意图，文件改动改由工具参数推导。DSH Web 现在需要启动令牌换取会话 Cookie，Remote 端点改为 `<namespace>/<method>` 且载荷统一包在 `args` 里，`session.history` 由 `session/follow` 流的开窗快照取代。
- 同步后的短剧文档契约有两处收紧（既有项目需要补字段，目录不变）：《分镜.md》每镜必写「视觉依据」并机械核对冻结关键帧点名的条目，`REF-...` 槽位必须声明 `用途`；未手工指定参考图时不再静默降级为文生视频，缺图会停在最终视频提示词之前，除非创作者明确选择文生视频。
- 游戏试玩运行时在切换项目文件与 500px 窄屏对话时保持挂载；窄屏改为可触控的“制作 / 对话”单区切换。
- 新构建不再因用户转去 Chat 导致 iframe 失焦而静默替换；状态文案区分文件更新、预览载入与载入失败。
- QA 保留为 Skill、项目产物和自动化质量门，不在游戏制作面板展示独立 Tab、卡片、徽标或营销截图。
- Oh Story 参考资料按消费者拆分改名为 `long-*`、`short-*`、`analysis-*` 三套，story-architect 按 `agent-reference-profiles.md` 选 profile。`oh_story_bundled_reference` 只接受精确路径，自定义流程中引用 `genre-catalog.md`、`reversal-toolkit.md`、`hooks-suspense.md`、`quality-checklist.md` 等旧文件名的地方需要改成新名字。
- 长篇写正文与短篇构思前新增会阻断的 Reference Gate：当前阶段要求的 reference 必须读到 EOF，缺失或不可读时停止并报出路径，不允许先写正文再补读。
- 长篇章节缺少合法「字数目标」时停止，不再静默回退到 3000；欠字不自动补写，超字最多一次净删压缩。短篇总字数以用户给定范围为准，未给范围时才用 8000-20000 默认值。
- 细纲情节点改为四列表格（`#` / 情节点 / 功能标签 / 执行边界），不再要求逐点字数预算与「目标字数合计」行。
- 短剧已确认的生产 job 必须用 `source_entry` 点名 canonical 创作文档中的条目——`图片提示词.md` 的 `IMG-*`、`视频提示词.md` 的 `MOTION-*`、`分镜.md` 的 `SHOT-*` 冻结关键帧——并逐张填写 `reference_bindings`；与 canonical 文档漂移即 fail closed。
- DSH bridge 补齐 Google Antigravity：`.agents/agents` 与 `invoke_subagent` 进入平台探测禁令，story-setup 的禁止部署清单加入 Antigravity。上游 0.7.8 给每个 Skill 增加了第四条 canonical agent 路径，未补齐时 Skill 会误判 Role 不可用并降级 solo。
- 上游资产同步排除 Antigravity 平台部署产物（`story-setup/references/antigravity/` 与三个 `*antigravity*` 脚本），与 Claude/Codex/OpenCode/ZCode/OpenClaw/Reasonix 的口径一致。

### Fixed

- 工作台不再被 DSH 0.1.2 新增的列拖拽条吞掉点击。上游在对话区上方铺了两条 40px 宽、整列高的隐形拖拽条，左侧那条压住创作文件树右缘约 40px，刷新按钮和文件行右半部分都点不动；工作台各栏现在盖在拖拽条之上。
- 流式 Todo 面板不再遮住 Chat 尾部。DSH 0.1.2 把 Todo 面板并进 Composer 座位，而 `--dsh-composer-height` 仍只报输入框高度；改为实测座位高度撑开 Chat 留白，并在读者已停在尾部时保持贴底。
- 退出全屏后焦点返回“全屏试玩”，游戏 Tab 补齐 `aria-controls` / `tabpanel` 关系，并移除未提供退出提示的 pointer-lock 权限。
- `story` Skill 现在随包携带 `scripts/author_memory_commit.py`。此前 `story/scripts/` 被整目录排除，只有 `references/author-memory.md` 进包，作者记忆流程指向一个不存在的脚本；排除范围已收窄到 `dashboard-server.mjs`。
- `story` 的 DSH 原生路由补上作者记忆入口。上游描述已宣告「记住我的写作习惯」，而替换后的路由正文没有对应分支。
- 短剧分镜开篇不再默认补空镜建立镜头；图片提示词校验不再用固定质量词表阻断交付。
- 章节大纲以 UTF-8 BOM 开头时不再漏识别「字数目标」。
- Windows 上短剧校验脚本把 stdout 重定向到文件或管道时不再抛 `UnicodeEncodeError` 把已完成的工作报成失败；生产环节按二进制读取参考图，`references` 与 `reference_bindings` 在该平台恢复可用。
- Agent 自动选中新 Markdown 时不再被默认预览模式覆盖流式源码视图；生产卡片跨文档定位也会保留源码位置。
- 多集项目的任务、版本选择、成片顺序和画布布局按集隔离，EP001 与 EP002 往返时不再串状态。
- 生产任务按 DSH 当前 Turn 与 Queue 分别停止/移除；失败后的迟到成果可重新关联，批量部分成果不会触发重复 Store 更新或空白生产视图。
- 媒体成果按完整路径 token 关联对象和任务，避免相似镜头或任务 ID 发生串联。
- 分镜引用改按上游契约字段「图片提示词项」解析。此前只认无人书写的「参考」，导致合规分镜的镜头引用恒为空：关系画布没有任何连线、「参考」就绪标记永远不亮、已声明的关键帧也不会随视频任务下发。
- 标题分隔符不带空格（如 `## SHOT-EP001-001·门外停步`）不再被误报为协议错误——解析器本就接受这种写法，校验器却按另一套正则判定，一处写法就把整份文档翻成红色错误态。
- `track_job` 不再把批次任务的 `expectedOutputs` 重置为 1、`prompt` 清空。此前 Agent 按提示只回传任务 ID 时，5 镜批次会在第一份成果落地时就报「已完成」。
- 任务进入新 Turn 并开始产出后会清除上一轮的「Turn 已结束，尚未发现关联成果」告警，不再同时显示执行中与重复计费警告。
- DSH Queue 匹配改为锚定提示词里的「任务 ID：」标签，成片任务的输出路径不会再把无关视频任务标成排队中。
- 成片顺序按行号而非镜头 ID 重排，重复 SHOT ID 时不再移动错行。
- 声明了非法 `- ID：VISUAL-*` 时给出「已回退」诊断并说明可用形式，不再谎报该行缺失。
- 镜头卡可键盘聚焦与选中，素材卡显示选中态，Agent `focus_target` 会把目标滚入视口；就绪标记与版本选择不再只靠颜色区分。
- 镜头、素材与画布在本集缺少对应文档时给出明确空状态与下一步，不再是一片空白。
- 生成游戏预览的 CSP 改为对每一种响应下发，而不只是 HTML，并加上 `sandbox` 指令。此前 `.svg` 按 `image/svg+xml` 提供、属可执行文档类型，游戏自身可把 iframe 导航到带脚本的 SVG：sandbox 标志会延续、CSP 不会，该文档即可用 URL 中的 sessionId 读写工作区文件。
- 单个游戏项目的元数据读取失败不再中断整份 `/oh-story/workspace` 响应。此前非 UTF-8、超限或读取竞态的 `qa/verification.json`，以及重建中被移除的 `build/app`，都会连同小说与短剧文件树一起 500。
- 游戏项目目录名不再要求 slug 形态。`金瓶梅 · 风月总账`、含空格或以 `_` 开头的目录此前被静默丢弃；现在只拒绝真正危险的名字，容器边界仍由 `fs.contains` 把关。
- 预览载入状态改为带外探测真实响应。iframe 对 4xx/5xx 只触发 `load` 不触发 `error`，此前 403/404 会一边显示路由返回的 JSON 错误体、一边报「预览已载入」。
- 「载入新版本」不再在 Agent 构建中途提供，「刷新」与「载入新版本」拆分为不同处理：刷新只重跑创作者已接受的构建，不再静默换成未接受的新版本。
- 游戏工作台改为首次进入后才挂载。此前每个会话（包括纯小说会话）都会在隐藏 iframe 里下载并运行内置示例，并把工作台固定在示例项目上。
- Agent 写文件不再把创作者从正在运行的游戏上拽走。Game Studio 不渲染编辑器 textarea，原有的草稿保护条件永远不成立。
- 预览地址中的非法百分号转义返回 400，不再是 500 加一条错误日志。
- 无法隔离来源的部署会在状态栏说明存档功能不可用，不再静默启动一个必然崩溃的帧。
- 窄屏状态文案改为可省略号截断并带完整 tooltip；flex 容器上的 `text-overflow` 本就不生效。
- 跟随 Agent 选中文件不再在工作区尚未载入时丢失。落盘信号带的是绝对路径，`cwd` 未知时无法解析；此前信号在解析前就被标记为已消费，等 `cwd` 到达、effect 重跑时又被去重守卫短路，Agent 写入的文件因此永远不会被选中。

### Security

- 生成游戏通过独立 loopback origin 与 iframe sandbox 隔离；预览路由执行路径收敛、大小限制、CSP 与浏览器来源检查。

## [0.1.4] - 2026-08-23

### Changed

- 同步 Oh Story `9d0bd5f`，区分对标书目录缺失与文风缺失，并采用五列表格的细纲字数合计契约。
- 同步 Drama Skills 0.6.0（`7811065`），短剧新项目按请求维护每集最多五份 creator-first Markdown；持久化审查输出为可读 Markdown，口头审查不落盘，生产源指向当前文档并继续经过精确任务确认。
- Oh Story 专业 Role 通过插件专属、只读且防 shadow 的 `oh_story_bundled_reference` 读取固定版本共享参考，不再依赖可被项目覆盖的同名 Skill 或 `.claude` 等平台部署路径。

### Fixed

- `oh_story_role` 现在稳定使用插件持有的 DSH subagent runtime；即使调用 Agent 的 Cordis Fiber 未注入该服务，也能正常启动并回收专业子 Agent。
- 明确禁止把 v0.5 结构化短剧项目原地迁移或与 v0.6 五文档混放，避免遗留脚本重新生成并行 JSON/JSONL 创作真相。
- 上游资产同步会排除 `__pycache__`、Python bytecode、`.DS_Store` 与仅用于平台部署的脚本，避免本地 checkout 污染发布包。

## [0.1.3] - 2026-08-23

### Fixed

- 展开的 Todo、流式状态与消息流末尾现在会为官方 Composer 的动态高度预留空间，不再被底部输入区遮挡。
- Chat 锚点恢复、`scrollIntoView` 与浏览器焦点滚动会停在 Composer 上方，并保持目标消息可见。

## [0.1.2] - 2026-08-21

### Changed

- 文件生成预览改用 DSH Session 的 Step location data、`runningCalls` 与已落地 Tool diff，移除重复的 Host Projection。
- 小说工作台状态改由 DSH 的 Session-scoped Slot Store 管理。
- 专业 Role 保留上游声明的结构化 `write`、`edit` 工具，并继续受当前 Agent 可见工具约束。
- 单一类型 workspace 以静态标签标识小说或短剧；仅在空项目或混合项目中显示类型切换。
- 三栏比例改由 DSH 会话容器的实际宽度驱动，并继续复用官方界面 token。

### Fixed

- 长篇写作 Guard 现在读取调用 Agent 的 DSH FileSystem，可正确支持 sandbox、remote 与自定义文件系统。
- Agent 修改其他文件时不再打断正在输入的本地草稿。
- 极快完成的 Agent 文件调用也会在落地后定位并刷新编辑器。
- 源码与预览切换会恢复长文的滚动位置、光标和选区。
- 改善紧凑三栏中的深层文件名、编辑器路径和 JSONL 记录可读性，并补全工作台 Tab 的键盘导航。

## [0.1.1] - 2026-08-21

### Added

- 空白 DSH Session 可直接打开小说与短剧三栏工作台。
- 未保存草稿、当前文件和编辑模式可在 Session 切换后恢复。
- 文件冲突支持载入磁盘版本或保留本地草稿。

### Changed

- 文件读取、保存和版本检查统一使用当前 Agent 的 DSH FileSystem 与 sandbox policy；并发保存采用原子版本前置条件。
- Agent 文件工具的生成中内容通过 DSH Session Projection 同步到编辑器，官方 Chat、Composer、Todo、审批与执行记录保持原生实现。
- 窄窗口下继续保留三栏结构，并优先保证 Chat 输入与发送控件可用。

### Fixed

- Agent 修改文件时，已折叠的目录现在会自动展开并定位目标文件。
- 修正连续编辑、嵌套工具调用、`replace_all` 与删除操作的文件预览。
- 修正并发保存、文件级冲突状态串扰，以及无效项目 JSON 阻断整个工作台的问题。

## [0.1.0] - 2026-08-21

- 首个公开版本。
- 提供 13 个 Oh Story 小说 Skills、7 个专业 Roles 与 10 个 Drama Skills。
- 提供文件树、Markdown/JSONL 编辑预览与官方 DSH Chat 同屏的三栏工作台。

[Unreleased]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.29...HEAD
[0.1.29]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.28...v0.1.29
[0.1.28]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.27...v0.1.28
[0.1.27]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.26...v0.1.27
[0.1.26]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.25...v0.1.26
[0.1.25]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.24...v0.1.25
[0.1.24]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.23...v0.1.24
[0.1.23]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.22...v0.1.23
[0.1.22]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.21...v0.1.22
[0.1.21]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.20...v0.1.21
[0.1.20]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.19...v0.1.20
[0.1.19]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.18...v0.1.19
[0.1.18]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.17...v0.1.18
[0.1.17]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.16...v0.1.17
[0.1.16]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.15...v0.1.16
[0.1.15]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.14...v0.1.15
[0.1.14]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.13...v0.1.14
[0.1.13]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.12...v0.1.13
[0.1.12]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.11...v0.1.12
[0.1.11]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.10...v0.1.11
[0.1.10]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.9...v0.1.10
[0.1.9]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.8...v0.1.9
[0.1.8]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.7...v0.1.8
[0.1.7]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.6...v0.1.7
[0.1.6]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.5...v0.1.6
[0.1.5]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.4...v0.1.5
[0.1.4]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/zenstory-ai/oh-story-dsh/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/zenstory-ai/oh-story-dsh/releases/tag/v0.1.0
