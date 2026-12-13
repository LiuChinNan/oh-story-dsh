# Agent Note: 概念編譯器與 story-concept

Status: Implemented

## Problem

`settings-compile.js` 原本把變更記在 `.story/settings-log/`，再合併進 `settings/<category>/<domain>.json`，最後匯總成時間軸。概念檔（`settings/*/concept/*.json`）才是作者真正的來源，settings-log 只是第二本帳；而且舊時間軸只收 `YYYY-MM-DD`，無法表達 `0000`（年份未定）與 `9999`（開放結束），也不能按日期範圍投影給卷綱。

## Decision

- 概念檔是唯一來源，不再有 `.story/settings-log`；`record` 與 `merge` 移除。
- 新增 `story-concept` 技能，擁有 `concept.schema.json` 與概念編纂流程。
- `settings-compile.js` 改成三個指令：
  - `compile`：讀所有 `settings/{category}/concept/*.json`，只收 accepted 與 candidate，攤平成效果，依日期 ASC、同日期依輸入順序排序，寫 `settings/{category}/{CLASS}.json` 與 `settings/world/YEAR_MON_DATE.json`。
  - `project`：把全書編年史按日期範圍（時間窗重疊）投影成獨立 JSON，供卷綱引用。
  - `check`：驗證概念、x-tag id 唯一、`apply.id` 可解析、編譯輸出是否最新。
- 日期接受 `YYYY`、`YYYY-MM`、`YYYY-QN`、`YYYY-MM-DD`；`from` 可 `0000`、`to` 可 `9999`，`from` 不可 `9999`、`to` 不可 `0000`，且 `from` 不得晚於 `to`。排序用展開鍵（`2029-Q2` → `2029-04-01`），原字串保留。
- 每個 effect 各自帶 `awareness`（known／subconscious／denied）與 `visibility`（public／secret）。
- `apply` 只收真實 x-tag id：`{target: character|faction|species, id, trait}`。
- rejected 的 phase 只留在概念檔，永不編譯。

## Consequences

- 舊 settings-log 資料要人工轉成 concept phase。
- 角色概念（`settings/characters/<slug>/concept/`）到既有 character schema 是 AI 步驟，不是確定性編譯；由 `story-concept` 依提案流程完成。
- `scripts/tests/settings-compile.test.mjs` 依新契約重寫。

## Verification

- `pnpm test:settings-compile` 全過（日期形狀、排序、投影重疊、check 的漂移／重複 id／懸空 apply id／反向範圍）。
- `pnpm assets:check`：21 skills、8 roles、agents_version 50。
- `pnpm verify` exit 0。
