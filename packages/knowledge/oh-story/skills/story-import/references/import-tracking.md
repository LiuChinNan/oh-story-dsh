# 追踪初始化与核心角色快照反推（仅长篇）

Phase 4 完整读取本文件。tracking 的 baseline 是一筆截至第 N 章的交易，不是每章一筆：反推得到的是合併後的狀態，沒有每章可重建的快照。逐章的 tracking 交易從 baseline 之後的續寫開始（`storyctl.js chapter propose` → `apply`）。截止章、残稿决定与卷划分取自导入记录；证据取自 `deconstructions/{导入书名}/`（`characters/*.md`、`characters/角色关系.md`、`chapters/第N章_摘要.md`、`plot/*.md`）与项目 `outline/`，不重读原文。

**强制规则**：必须通过 `scripts/tracking_commit.js init` 一次性生成 `tracking/`，禁模型手写追踪文件；已有 `_tracking-state.json` 时禁再次 `init`（旧追踪无此 JSON 时，`init` 自动原样归档至 `tracking/_旧追踪存档/`）。

## 一、反推与初始化步骤

1. **截止章 `last_chapter`**：填最后完整章 `N`（写入 `imported_through_chapter=N`），第 1..N 章不伪造日更记录，续写从 N+1 起；末章残稿时快照/伏笔/时间线均截至残稿前完整章，残稿决定入 `continuity_risks`。
2. **核心角色快照 `character_snapshots`**：只为主角、反派、核心配角建独立快照（临时路人不建），截至第 N 章归并为当前值：`identity`、`location`、`goal`、`state`、`abilities_resources`、`relationships`（本人已知一律寫入知識邊，不進快照；禁混作者真相）、`open_threads`（有正文证据的未结事项）。
3. **伏笔 `foreshadow`**：仅提取有正文证据的伏笔，每 ID 一行：`id`（`F001`）、`status`（`已埋/已回收/已过期/放弃`）、`importance`（`高/中/低`）、`opened_at_chapter ≤ N`。
4. **时间线 `timeline_events`**：明确日期直记，推断标 `[推断]`，无参照写「时间未明」；同记 `objective_fact` 与 `reader_note`，`reveal_status` 取 `未揭示`（`reveal_chapter: null`）/`部分揭示`/`已揭示`（禁把未来揭示写既成事实）。
5. **续写状态卡 `context`**：填 `position`、`long_term_constraints`、`active_character_names`、`continuity_risks`、`recent_chapters`（≤3 章升序）、`next_chapter_commitments`，由脚本生成固定 7 栏 `tracking_query.js context`。
6. **执行**：事务写 `{书目录}/.story/work/init.json`（不写 `/tmp` 或书根），Node 18+ 运行：

```text
node {story-import skill 根}/scripts/tracking_commit.js init --project {书目录} --input {书目录}/.story/work/init.json
node {story-import skill 根}/scripts/tracking_commit.js check --project {书目录} [--strict]
```

## 二、初始化事务格式与容量规则

`init.json` 结构（按已读正文填，禁照搬占位）：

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

**容量**：软提醒（`warnings`，不阻断）——`recent_chapters[].summary` ≤360B（约 120 字）、角色列表单项 ≤600B、单角色快照 ≤16384B、`active_character_names`（仅下章活跃且已有快照者）≤20 人、`long_term_constraints` ≤6 条；单条目硬上限 **65536B**（超限拒绝写入）。可先跑 `tracking_commit.js init-draft` 生成模板骨架，报错改 `init.json` 重跑。

## 三、验收

成功后生成 `tracking/`（`_tracking-state.json`、空目录 `records/`、`characters/{名}.json`、`foreshadow/{id}.json`、`timeline/{id}.json`；沒有 `.md` 視圖）：

- [ ] `tracking_commit.js check` 通过且无 `drift_warnings`（严格核查加 `--strict`）
- [ ] `imported_through_chapter` = 最后完整章，残稿未提前生效；`records/` 为空
- [ ] 核心角色快照齐全且知識邊不含作者真相；`tracking_query.js open-foreshadows` 每 ID 至多一筆；`tracking_query.js timeline` 的讀者認知不泄露未揭示真相；`tracking_query.js context` 七類欄位齊全

通过后勾「追踪初始化」，`init.json` 可删；按 [SKILL.md 的换上下文规则](../SKILL.md#时刻表与交接) 建议新开对话。
