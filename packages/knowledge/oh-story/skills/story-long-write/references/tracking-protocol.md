# 项目目录、追踪初始化与事务协议（tracking-protocol）

> 谁读：新书写第 1 章初始化追踪、目录缺失排查，或 `tracking_commit.js` / `storyctl.js` 报错时读；常规写章不预读。

## 一、长篇项目目录树

只讨论不建工程；规划阶段只建 `settings/` 与 `outline/`，**首次写正文前才建 `tracking/`**。

```text
{书名}/
├── settings/           # premise.md、synopsis.md、relationships.md、style.md(可选)、visual-assets.md(可选)、characters/、势力/、世界观/
├── outline/           # outline.md、volume-XX.md(走 outline_view.js 取段)、chapter-XXX.md
├── chapters/           # 第XXX章_章名.md（写完直接落盘）
├── benchmarks/{书名}/    # 从 deconstructions/ 复制的章节、角色、剧情、设定、style.md、report.md
├── tracking/           # _tracking-state.json(位置與修訂的 checkpoint)、records/、characters/(角色條目 JSON)、foreshadow/(伏筆條目 JSON)、timeline/(事件條目 JSON)、facts/(事實目錄)、knowledge/(認知邊)
└── .story/         # outline-notes/{剧情段编号}.md、work/ch-NNN/(临时文件，提交后自动删除)
```

## 二、首章追踪初始化（仅 `_tracking-state.json` 不存在时）

新书从 `last_chapter: 0` 初始化：将下面 JSON 写入 `{书目录}/.story/work/init.json`，跑 `node {skill 根}/scripts/tracking_commit.js init --project {书目录} --input {书目录}/.story/work/init.json`，成功后删临时文件（导入小说填 `last_chapter: N` 与实际状态，`recent_chapters` 仅收 `{"chapter": N, "summary": "一句概要"}`）。

```json
{
  "schema_version": 1, "book_title": "示例书名", "last_chapter": 0,
  "context": {
    "position": { "volume": "第一卷", "volume_start_chapter": 1, "story_time": "开篇时间", "scene": "开篇地点" },
    "long_term_constraints": ["全书核心约束"], "active_character_names": [],
    "continuity_risks": [], "recent_chapters": [], "next_chapter_commitments": ["第1章核心动作与钩子"]
  },
  "character_snapshots": {}, "foreshadow": [], "timeline_events": []
}
```

上面這份是**初始化輸入**（init input）：`last_chapter`、`character_snapshots`、`foreshadow`、`timeline_events` 只在 `init` 這一步被收，是這些名字唯一還准用的地方。`init` 或 `chapter apply` 成功後，落盤形狀不一樣：`tracking/_tracking-state.json` 只留位置（`last_committed_chapter`、`imported_through_chapter`）、修訂（`state_revision`）與帳簿（`book_title`、`context`、`wordcount_records`、`skipped_chapters`），角色、伏筆與時間線的活狀態寫進 `tracking/characters/`、`tracking/foreshadow/`、`tracking/timeline/` 三個目錄，一条一個 JSON 條目檔。讀取端一律經 `tracking_commit.js` 的 `loadState()`（條目檔優先，主帳只在對應條目檔缺失時當 fallback），不要直接讀主帳的角色快照。

## 三、常用脚本命令与状态码（Node.js 18+）

```text
node {skill 根}/scripts/tracking_commit.js init   --project {书目录} --input {书目录}/.story/work/init.json
node {skill 根}/scripts/tracking_commit.js check  --project {书目录} [--strict]
node {skill 根}/scripts/tracking_commit.js draft  --project {书目录} --chapter {N} [--allow-gap]
node {skill 根}/scripts/storyctl.js chapter check  --project {书目录} --chapter {N} [--fix-punctuation] [--plain] [--min-chars MIN --max-chars MAX]
node {skill 根}/scripts/storyctl.js chapter propose --project {书目录} --chapter {N} --input {书目录}/.story/work/ch-{NNN}/tracking.json [--accept-current-length] [--ack <id>:<理由> | --ack-all <理由>] [--allow-gap]
node {skill 根}/scripts/storyctl.js chapter apply --project {书目录} --chapter {N} [--input FRAGMENTS.json] [--allow-gap]
```

- **`chapter check`**：`ready`（exit 0）/ `review_required`（exit 0，有风格复核项）/ `needs_decision`（exit 0，字数出带，超字附净删区间）/ `blocked`（exit 1，退化或硬伤）/ `invalid`（exit 1）/ `tool_unavailable`（exit 3）。
- **`chapter propose` / `chapter apply`**：章節的預設流程。`propose` 先跑品質關卡：有未确认 `review_required` 报 `REVIEW_ACK_REQUIRED`，改净或附 `--ack <id>:<理由>` / `--ack-all <理由>`；带外字数可 `--ack length:<理由>` 或加 `--accept-current-length`（低于目标一半报 `BELOW_ACCEPT_FLOOR`，仅作者坚持加 `--force`）。它把交易變成每實體一筆 Review 候選，並把 header 與實體片段存進 `.story/work/ch-{NNN}/fragments.json`；`tracking/` 不動，`last_committed_chapter` 也不前進。作者（或 `review.js settle`）決定候選後，`apply` 讀 `fragments.json`（或 `--input` 指定的同形檔；`tracking_commit.js apply` 也接受這份帶 `state_revision` 的提案記錄，會在鎖內核對修訂）投影主帳並清掉工作目錄；投影合併已接受與未決候選，只排除被否決的條目。`apply` 拒絕三種情況：tracking 的 `state_revision` 或本章正文在 propose 之後變了、片段已被否決、片段與帳本內容不同（手改繞過 Review）。
- **`check` 漂移**：手改派生视图默认 exit 0 报 `drift_warnings`（微调已提交正文后跑 `draft` 即自动生 `mode=revision`，仅覆盖已有草稿加 `--force`，再 commit 消 `body_md5` 漂移），`--strict` exit 2。遇 `chapter delta N already exists` 删手写记录重跑。
- **`knowledge_report`**：唯讀投影，回答「第 N 章時誰知道什麼」。它先讀 `_tracking-state.json` 這份 checkpoint，再經 `tracking_commit.js` 的 `overlayEntryFiles` 疊上 `tracking/characters/*.json` 與 `tracking/timeline/*.json` 的條目檔（條目檔是活狀態；條目檔讀不動時會警告並退回主帳）。`node {skill 根}/scripts/knowledge_report.js --book {书目录} [--chapter N] [--json]`；只讀，無法歸戶的條目列在 `unresolved`，不猜。它另外讀 `tracking/facts/*.json`（真相層，`tracking-fact`：命題、真假、關於誰、讀者揭露）與 `tracking/knowledge/*.json`（認知邊，`tracking-knowledge`：持有者、事實、認知程度、來源、時間），輸出每條邊的 `reveal`（`author` 恆為真相、`character` 由認知程度決定、`reader` 只取自事實且不隨持有者複製），並把來源間的矛盾列在 `conflicts`，不替作者選邊。設定層、世界觀與 `tracking-*.json` 文件尚未納入。

## 四、逐章事务 JSON 与约束

```json
{
  "schema_version": 1, "mode": "append", "chapter": 1, "chapter_title": "章名", "expected_state_revision": 0,
  "delta": {
    "result": "一句话本章结果",
    "character_changes": [{"name": "主角名", "change": "本章净变化"}],
    "foreshadow_changes": [{"action": "upsert", "id": "F001", "summary": "内容", "opened_at_chapter": 1, "planned_at_chapter": null, "status": "已埋", "importance": "中"}],
    "timeline_events": [{"action": "upsert", "id": "E001", "story_time": "时间", "objective_fact": "事实", "reader_note": "读者所知", "reveal_status": "已揭示", "reveal_chapter": 1, "characters": ["主角名"]}],
    "constraints": ["新约束"], "next_chapter_commitments": ["下章承诺"]
  },
  "context": {
    "position": {"volume": "第一卷", "volume_start_chapter": 1, "story_time": "章末时间", "scene": "章末地点"},
    "long_term_constraints": ["全部长期约束"], "active_character_names": ["活跃核心角色"], "continuity_risks": ["连续性风险"]
  },
  "character_snapshots": {
    "主角名": {
      "identity": "身份", "location": "位置", "goal": "目标", "state": "状态",
      "abilities_resources": ["能力/资产"], "relationships": ["关系"], "knowledge": ["已知"], "open_threads": ["未结"]
    }
  },
  "personal_snapshots": {
    "<16 位 x-tag>": {
      "character_id": "<同一個 x-tag>", "character_slug": "主角名",
      "through_chapter": 1, "history": []
    }
  }
}
```

- `draft` 预填 `expected_state_revision` 并导出快照到 `work/ch-NNN/snapshots/`；`append` 填 `delta` 与变化快照，`revision` 在预填记录上修订（禁交 `retired_characters`）。
- `context`：`init` 收 6 项；`commit` 收前 4 项（`recent_chapters`/`next_chapter_commitments` 脚本自算，手填 exit 2）。
- `character_snapshots` 角色须同见 `character_changes`（单句过场配角可免；单章 `delta` 2048–3584B 为非阻断提醒）；`active_character_names` 仅列已有快照者（≤20）。删改约束写 `delta.retired_context_items`，退场写 `delta.retired_characters`（仅 `append`，禁同笔改快照）。
- `personal_snapshots`（選填）：story-sim 的角色個人狀態，鍵必須是 16 位 x-tag 且等於檔內 `character_id`，另需 `character_slug`、`through_chapter`（>= 0 整數）、`history`（陣列）；有 `review_id` 時須為 `review:<id>`。它與其他實體片段一樣進該角色帳本的 Review 候選，由 `apply` 一次寫入 `tracking/personal/<x-tag>.json` 並登記 manifest。CK3 語意由 story-sim 驗證，tracking 只驗結構與身分。
- `timeline_events`：`reveal_status` 取 `未揭示|部分揭示|已揭示`，未揭示时 `reveal_chapter` 须为 `null`。
- 卷纲的「Timeline」节（`flow-opening-plan.md` 的 `template=卷纲`）同用这套字段：事件按故事时间升序逐条，每节标题为自由日期时间串，条目字段为 `objective_fact`／`reader_note`／`reveals`／`characters`。查詢用 `tracking_query.js timeline`。
- **长跑防漂**：① 核心角色年龄/职级锚进 `identity`，易混人名称谓进 `continuity_risks`；② 换卷定期盘点 `long_term_constraints`（留随迁老配角、未结旧账与当前上限），久未出场的核心角色记进 `continuity_risks` 或退场。
- 卷纲「Timeline」的两处例外都不进 `timeline_events`：①「未排程事件」小节收录已有事件、尚无日期者，`story_time` 写「待定」，另填 `why_undated` 与 `candidate_windows`，定日后整节移入日期小节；②「卷级事件盘点」节逐条一行列出本卷全部卷级事件与其 `story_time`，是整卷重排的清单，事件名的 `id`、标记与释义由项目的受控词汇表（术语总录）词块承载，本节只投影。
