# Agent Note: 移除 md_body

Status: Implemented

相關：`.agents/notes/implemented/architecture/2026-12-15-schema-naming-ledger.md`。

## Problem

每一份文件的根層都有一個 `body`，上一輪改名為 `md_body`，存的是尚未結構化的 Markdown 原文。它出現在 24 份 schema，並由 `bible.js`、`outline_migrate.js`、`tracking_migrate.js` 與 `proposal.js` 讀寫，共 61 處程式引用。

三個問題：

- 它與來源 `.md` 檔重複。原檔是唯讀遺產，不會被刪，JSON 再存一份原文只是重複。
- 它是泛用字串，不屬於任何領域模型，卻讓每份文件 schema 都多一個欄位。
- 最嚴重的是它會掩蓋失敗：遷移可以「成功」，但一半的文字其實沒被結構化，只是靜靜躺在 `md_body`。

## Proposal

- 從所有 schema 移除 `md_body`。
- 遷移腳本把 Markdown 原文放在區域變數，不寫進文件。
- 結構化之後若仍有未對應的文字，遷移直接失敗，錯誤要說出檔案、標題路徑與行號範圍。不得默默丟棄。
- `proposal.js` 不再寫 `document.md_body = item.after`。只改正文的提案必須指定段落，否則拒絕。

## Alternatives considered

- 保留 `md_body` 當安全網：它讓未完成的結構化看起來像成功，也讓每份文件多存一份原文。
- 直接丟棄剩餘文字：會遺失內容。
- 把剩餘文字塞進 `notes`：一樣是掩蓋，而且 `notes` 是作者欄位，不是程式垃圾桶。

## Risks

- 有些文件可能真的在段落之外有散文；遷移失敗會擋住流程。正確的修法是補 schema 段落，不是留一個傾倒場。
- 既有測試若斷言 `md_body` 的內容，要改成斷言「完整結構化」或「明確錯誤」。
- 這是破壞性變更；目前沒有書內 JSON 資料，但舊 Markdown 的遷移路徑會改變行為。

## Verification

2026-12-16 對帳：所有 `*.schema.json` 的 `md_body` 為 0；`outline_migrate.js` 只在記憶體暫存原文，結構化後 `delete document.md_body` 才寫檔；`proposal.js` 拒絕只改正文的提案（commit `628e6c8`）。`test:outline-migrate` 11 pass、`test:tracking-migrate` 9 pass、`test:proposal` 42 pass、`ael check` 0 errors。
