# Agent Note: 拍的連續性由大綱宣告，作者裁決衝突

Status: Implemented

接續 `2026-12-21-beat-parent-prose-proposals.md`。

## Problem

拍成了裁決單位之後，作者可以只收第一與第三拍、否決第二拍。檔案完全合法，故事卻可能斷：第三拍假設的認知，是第二拍才建立的。沒有檢查時，工具會安靜地寫出一份前後不接的正文。

## Decision

- 大綱是拍狀態的唯一來源：`Beat.declared` 的 intent（`kind` 加對齊 tracking 狀態的 `path`）。AI 只能補充，不能改大綱的宣告；作者在衝突時裁決。
- 章節的拍由 `outline/chapter-cuts.json` 的 `beat_ids` 決定順序，內容取自 `outline/sequence-*.json` 的 `serial_id`。沒有大綱不是錯誤，跳過檢查。
- 接受的集合＝這一章在所有提案紀錄裡已被接受的拍，加上這一輪選的拍。提案紀錄就是跨提案的記憶，不需要第二個儲存；被否決的拍不貢獻任何意圖。
- 這一版只有 `knowledge-reveal` 有前提：同一 `path` 必須已由更早接受的 `knowledge-create` 或 `state-set` 建立。其他 kind 沒有被憑空發明的前提。
- 只有在這份提案裡有人 offered 過那個 path、卻沒被接受時才算衝突。提案裡完全沒出現的 path 可能來自更早的章節，不判為斷點。
- 有斷點時拒絕，列出拍、kind、path；作者給 `--override <理由>` 才繼續，理由與時間記在該拍的 `override`。

## Alternatives considered

- AI 提供狀態：拒絕，同一段正文可能由不同模型產生，狀態不一致。
- 作者逐拍填狀態：拒絕，拖慢流程，而且作者要的是裁決衝突，不是抄資料。
- 只警告不拒絕：拒絕，作者可能沒看到警告就把斷掉的章節收下。

## Consequences

- 大綱要寫到 intent 的層級，否則檢查永遠是空的；目前 fixture 的 `declared` 都是空的。
- 只檢查單向依賴，不做完整狀態模擬；`relation-change`、`rank-change`、`title-change`、`event-trigger` 還沒有前提規則。
- `--override` 是作者越過守衛的正式出口，理由會留在提案紀錄。

## Verification

- `pnpm test:scripts`：1503 pass，0 fail。
- `beat-continuity.test.mjs`：揭示在前置未接受時被點名、被否決的拍不貢獻意圖、cut 順序優先於檔案順序、沒有大綱回傳 null、提案沒 offered 的 path 不判為斷點；整合案例驗證單獨接受揭示拍被拒，帶 `--override` 成功並記錄理由，兩拍都接受則不需理由；跨提案時，前一份提案接受的拍在下一份仍算已接受（red-green：移除跨提案記憶時這條變紅）。
- Fixture `antqueen-beat-continuity` 是只為這條規則存在的最小書：正文節錄、chapter-cuts、帶 `declared` 的 sequence，以及說明維護規則的 README。整合測試從它複製到暫存目錄再跑，不在測試裡手寫大綱。
