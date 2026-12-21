# Agent Note: sub fixture 改為 overlay 家族，並讓逐章記錄支援 Intimacy.Record

Status: implemented

## Problem

`scripts/demo-fixtures/story/` 的 14 具 `antqueen-sub-*` 各自帶一整本 400K 的書，其實只是同一份底册加約 30 個差異檔：1356 個檔案裡有 943 個與底册逐位元相同。檔案大、重複多，熵卻低。

同時 `Intimacy.Record` 只有 schema，沒有生產者：交易的 delta 欄位不含 `intimate`，`normalizeDelta` 會以未知欄位拒絕它，逐章記錄也無法往返。

## Proposal

一、sub fixture 以 `overlay.json` 表示差異：`base` 指向底册，`remove` 列出底册被刪的路徑，目錄內其餘檔案是覆蓋或新增。`scripts/tests/helpers/fixture-overlay.mjs` 的 `fixtureDir(name)` 把 fixture 材料化到暫存目錄並在行程結束時清理；`book-fixtures.mjs` 改為向它取路徑。檔案由 1356 降到 413。

二、`tracking-transaction.js` 接受 `delta.intimate`，以 intimacy 模組的 `Intimacy.Record` 片段驗證，並在逐章記錄的 `## 亲密记录` 段落渲染與解析，`recordPrefill` 會把它帶回修訂草稿。`RECORD_SECTIONS` 增加對應項。

三、底册正文第 9–13 章重寫為露骨版；`module-intimacy` 的五章以 revision 提交寫入 Record（同意、警告、高潮、事後照護、敘事功能、方向）。

## Alternatives considered

- 只改文風不動結構：檔案大小與重複不變，熵不變。
- 新增一具露骨 fixture、舊的不動：零風險，但沒有解決重複，也沒有讓 14 具都用上。
- 把差異以 JSON patch 表示：比整檔覆蓋難讀、難審，且工具鏈要另寫解析。

## Risks

- 材料化多一次複製；每支測試行程各一份，成本在 400K 級。
- overlay 依賴底册的路徑穩定；底册改名或搬動要同步 `overlay.json`。
- `trigger_position` 由提交工具寫入，但 book_lint J001 不接受；fixture 提交後手動移除，工具與 lint 的這個矛盾仍未解。
- `Intimacy.Record` 現在只在逐章記錄的 Markdown 裡，checkpoint 不持有它。

## Verification

- `node --test scripts/tests/demo-fixture-*.test.mjs scripts/tests/book-fixtures.test.mjs scripts/tests/tracking-*.test.mjs`：253 pass、0 fail。
- `scripts/tests/tracking-intimate-record.test.mjs`：先紅（TrackingError：未知欄位）後綠（normalize 往返、schema 拒絕、record 檔往返）。
- 轉換時逐具以 `diff -r` 驗證材料化結果與原目錄逐位元相等。
