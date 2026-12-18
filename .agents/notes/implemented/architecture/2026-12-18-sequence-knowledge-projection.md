# Agent Note: 場景計畫擁有「給讀者看什麼」

Status: Implemented

## Problem

作者在章卡與場景決定「這一場只讓讀者看到 X」，但知識層只有 `Fact.reader` 的已發生展示，沒有場景層的意圖。POV 只存在 `Sequence.Scene.viewpoint_id`，沒有和知識對帳。結果是：計畫說要藏，事實已經揭露；讀者已經看到，視角角色卻還不知道；這些落差只能靠人記。

## Decision

- `Sequence.Scene` 加 `shows_fact_ids` 與 `withholds_fact_ids`，值是 `fact:<id>` 的 `Ref`。它們是作者對講述的意圖，與 `Fact.reader` 的已發生展示分開。
- 新增唯讀投影 `sequence_view.js`：每場輸出 `viewpoint_id`、`shows`（真相、讀者是否已見、視角 belief）、`withholds`、`viewpoint_knows` 與 `gaps`。
- `gaps` 四種：`planned_but_not_revealed`、`shown_but_viewpoint_unaware`、`viewpoint_deceived`、`withheld_but_already_revealed`。
- 不新增 reader model，不改 `Fact.reader`，不記讀者的相信。作者能宣告的是場景的意圖，不是讀者的反應。

## Alternatives considered

- 把 `shows`／`withholds` 存進 `Fact`：事實是真相層，不該知道哪一場用它。
- 在 reader 上加 `belief_state`：作者不能宣告讀者的相信（2026-12-18 製作人裁定）。
- 用 `ChapterCard.Beat.reveal` 的自由文字對帳：無法機械檢查，也無法跨檔引用。

## Consequences

- 場景是講述的擁有者；事實與 belief 是狀態。兩者在投影裡對帳，不互相覆寫。
- 投影以章為單位，同一章內的事件順序無法分辨；同一章先藏後給會出現 `withheld_but_already_revealed` 的假陽性。
- `sequence_view.js` 自帶一份小型的 fact／belief 讀取器，與 `knowledge_report.js` 重複；之後應抽到 shared。

## Verification

- `node --test scripts/tests/sequence-view.test.mjs`：2 tests，0 fail。
- trick fixture 的 README 附上實際投影輸出。
- `ael check --strict --depth`：0 errors，0 warnings。
