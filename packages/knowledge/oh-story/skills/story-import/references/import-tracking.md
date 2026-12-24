# 追踪初始化与核心角色快照反推（仅长篇）

Phase 4 完整读取本文件。**默认路径是逐章交易**：对第 1..N 章逐章反推「逐章证据」，用 `scripts/import_chapter_tracking.js` 每章一笔 chapter transaction（`mode: append`、`expected_state_revision: k-1`），走与续写完全相同的 propose→Review→apply 默认闸门，可逐章审查与否决。一筆截至第 N 章的 baseline（`tracking_commit.js init` 的 `last_chapter: N`）**只保留为降级路径**：仅当只有合并后的终态证据、反推不出每章快照时才用。证据取自 `deconstructions/{导入书名}/`（`characters/*.md`、`characters/角色关系.md`、`chapters/第N章_摘要.md`、`plot/*.md`）与项目 `outline/`，不重读原文（context limit 纪律）；把拆文摘要抽取成逐章证据是作者/代理的前置步骤，工具不重读正文、不猜、不补占位。

**强制规则**：`tracking/` 一律必须通过脚本生成（默认 `scripts/import_chapter_tracking.js`，降级路径 `scripts/tracking_commit.js init`），禁模型手写追踪文件；已有 `_tracking-state.json` 时禁再次 `init`（旧追踪无此 JSON 时，`init` 自动原样归档至 `tracking/_旧追踪存档/`）。

## 一、逐章证据与逐章交易（默认）

1. **开第 0 章主帳**：先跑 `scripts/tracking_commit.js init`，`last_chapter: 0`，`book_title` 填书名，`context.position` 按开头证据填（开头时间/场景无参照就写「时间未明」），不设任何角色快照、伏笔与时间线。逐章交易从这里接上。
2. **逐章反推证据**：按已读的拆文章节摘要与 `outline/`，对第 1..N 完整章逐章写证据档 `{书目录}/.story/work/import-chapters.json`（不写 `/tmp` 或书根）。结构：

```json
{
  "schema_version": 1, "book_title": "{书名}",
  "chapters": [
    {
      "chapter": 1, "chapter_title": "{章名，可省则从 outline/ 取}",
      "result": "{本章结果}",
      "character_changes": [{"name": "{角色 x-tag}", "change": "{一句话变化}"}],
      "character_snapshots": {"{角色 x-tag}": {"identity": "", "location": "", "goal": "", "state": "", "abilities_resources": [], "relationships": [], "open_threads": []}},
      "personal_snapshots": {"{角色 x-tag}": {"character_id": "{同一 x-tag}", "character_slug": "", "through_chapter": 1, "history": []}},
      "foreshadow_changes": [{"id": "F001", "summary": "", "opened_at_chapter": 1, "status": "已埋", "importance": "中"}],
      "timeline_events": [{"id": "E001", "story_time": "", "objective_fact": "", "reader_note": "", "reveal_status": "未揭示", "characters": []}],
      "constraints": [], "next_chapter_commitments": [],
      "context_position": {"story_time": "{本章结束时间}", "scene": "{本章结束场景}", "volume": "可省略，继承上一章", "volume_start_chapter": 1},
      "long_term_constraints": "可省略，继承上一章状态；要给就是全集", "active_character_names": "同上", "continuity_risks": "同上"
    }
  ]
}
```

3. **证据规则（缺就点名拒绝该章，绝不代猜）**：章号必须 1..N 连续不跳章、不重复；每章必须自带本章的 `result`、`chapter_title`（证据或 outline/ 至少一处有）与 `context_position`（本章结束的 `story_time` 与 `scene` 非空）；本章改动过的核心角色（`character_changes` 点名且已有快照）必须附本章结束时的完整快照（`identity`、`location`、`goal`、`state` 必填非空，三个列表可空），或放进 `retired_characters`；`personal_snapshots` 以角色 x-tag 为键、`character_id` 与键一致、`through_chapter` 不得超过本章章号。临时路人写进 `character_changes` 不建快照。缺证据的章被拒绝时工具会列出缺什么字段——如实回报，去补证据，不补占位。快照/伏笔/时间线/`active_character_names` 的内容纪律与旧版一致：只记有正文（此处即拆文摘要）证据的事实；本人已知写进知识边不进快照；`reveal_status` 不得把未来揭示写成既成事实；末章残稿的证据只截至残稿前完整章，残稿决定写进 `continuity_risks`。
4. **先干跑**（不写任何档案，逐章列出 ok／缺什么）：

```text
node {story-import skill 根}/scripts/import_chapter_tracking.js --check --project {书目录} --input {书目录}/.story/work/import-chapters.json
```

5. **再落盘**：逐章 `propose`（每实体一筆 Review 候选）→ `apply`（只投影 Review 看过、未被否决的片段，与 storyctl chapter apply 同一政策）。一章失败即停在第 k 章：前面各章已完整提交，失败章零写入；补证据后从该章续跑证据档重排即可。wordcount 只在书上有该章现行字数记录时带上一笔，否则照 draft 规则省略。

```text
node {story-import skill 根}/scripts/import_chapter_tracking.js --apply --project {书目录} --input {书目录}/.story/work/import-chapters.json
```

6. **核查**：`check --strict` 必须通过（见「四、验收」）。逐章提交后 `records/ch-NNN.md` 每章一份、`last_committed_chapter` 与 `state_revision` 都等于 N——这就是逐章可审、可否决的证据。

## 二、降级路径：合并终态一次 init

只有合并后的终态证据（反推不出每章快照）时才走这条：`last_chapter: N` 一笔 baseline，第 1..N 章没有逐章记录与 Review 候选，续写从 N+1 起。字段与容量规则：

1. **截止章 `last_chapter`**：填最后完整章 `N`（写入 `imported_through_chapter=N`）；末章残稿时快照/伏笔/时间线均截至残稿前完整章，残稿决定入 `continuity_risks`。
2. **核心角色快照 `character_snapshots`**：只为主角、反派、核心配角建独立快照（临时路人不建），截至第 N 章归并为当前值：`identity`、`location`、`goal`、`state`、`abilities_resources`、`relationships`（本人已知一律寫入知識邊，不進快照；禁混作者真相）、`open_threads`（有正文证据的未结事项）。
3. **伏笔 `foreshadow`**：仅提取有正文证据的伏笔，每 ID 一行：`id`（`F001`）、`status`（`已埋/已回收/已过期/放弃`）、`importance`（`高/中/低`）、`opened_at_chapter ≤ N`。
4. **时间线 `timeline_events`**：明确日期直记，推断标 `[推断]`，无参照写「时间未明」；同记 `objective_fact` 与 `reader_note`，`reveal_status` 取 `未揭示`（`reveal_chapter: null`）/`部分揭示`/`已揭示`（禁把未来揭示写既成事实）。
5. **续写状态卡 `context`**：填 `position`、`long_term_constraints`、`active_character_names`、`continuity_risks`、`recent_chapters`（≤3 章升序）、`next_chapter_commitments`，由脚本生成固定 7 栏 `tracking_query.js context`。
6. **执行**：事务写 `{书目录}/.story/work/init.json`（不写 `/tmp` 或书根），Node 18+ 运行：

```text
node {story-import skill 根}/scripts/tracking_commit.js init --project {书目录} --input {书目录}/.story/work/init.json
node {story-import skill 根}/scripts/tracking_commit.js check --project {书目录} [--strict]
```

`init.json` 结构（按已读证据填，禁照搬占位）：

```json
{
  "schema_version": 1, "book_title": "{书名}", "last_chapter": 10,
  "context": {
    "position": {"volume": "第一卷", "volume_start_chapter": 1, "story_time": "{时间}", "scene": "{场景}"},
    "long_term_constraints": ["{长期约束}"], "active_character_names": ["{主角}"], "continuity_risks": [],
    "recent_chapters": [{"chapter": 10, "summary": "{近章摘要}"}], "next_chapter_commitments": ["{下章承诺}"]
  },
  "character_snapshots": {"{主角}": {"identity": "", "location": "", "goal": "", "state": "", "abilities_resources": [], "relationships": [], "open_threads": []}},
  "foreshadow": [{"id": "F001", "summary": "", "opened_at_chapter": 10, "planned_at_chapter": null, "status": "已埋", "importance": "中"}],
  "timeline_events": [{"id": "E001", "story_time": "", "objective_fact": "", "reader_note": "", "reveal_status": "已揭示", "reveal_chapter": 10, "characters": ["{主角}"]}]
}
```

**容量**（两条路径同样生效，来自交易契约）：软提醒（`warnings`，不阻断）——`recent_chapters[].summary` ≤360B（约 120 字）、角色列表单项 ≤600B、单角色快照 ≤16384B、`active_character_names`（仅下章活跃且已有快照者）≤20 人、`long_term_constraints` ≤6 条；单条目硬上限 **65536B**（超限拒绝写入）。可先跑 `tracking_commit.js init-draft` 生成模板骨架，报错改 `init.json` 重跑。

## 三、两条路径的关系

逐章导入与同一终态的一笔 init 描述的是同一本书的同一事实：角色快照、伏笔内容、时间线事实与 `context` 完全一致（测试以逐位元組比对共同条目证明没有增減事实）。逐章路径额外多出的是证据本身能支撑的事实：每章的 `records/ch-NNN.md`、`personal_snapshots` 条目、时间线条目的实际发生章（`first_recorded_at_chapter`）——这些在降级路径里只能写成「截至第 N 章」，这正是默认改逐章的原因。

## 四、验收

成功后生成 `tracking/`（`_tracking-state.json`、`records/ch-NNN.md`（逐章路径）、`characters/{x-tag}.json`、`foreshadow/{id}.json`、`timeline/{id}.json`、按需的 `personal/{x-tag}.json`；沒有 `.md` 状态视图）：

- [ ] `tracking_commit.js check --strict` 通过且无 `drift_warnings`
- [ ] 逐章路径：`last_committed_chapter` = `state_revision` = 最后完整章 N，`records/` 每章一份；`.story/reviews/tracking-*/` 每章有对应实体的 Review 候选
- [ ] 降级路径：`imported_through_chapter` = 最后完整章，残稿未提前生效；`records/` 为空
- [ ] 核心角色快照齐全且知識邊不含作者真相；`tracking_query.js open-foreshadows` 每 ID 至多一筆；`tracking_query.js timeline` 的讀者認知不泄露未揭示真相；`tracking_query.js context` 七類欄位齊全

通过后勾「追踪初始化」，`import-chapters.json`/`init.json` 可删；按 [SKILL.md 的换上下文规则](../SKILL.md#时刻表与交接) 建议新开对话。
