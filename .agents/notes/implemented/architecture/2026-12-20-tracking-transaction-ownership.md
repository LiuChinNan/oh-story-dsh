# Agent Note: tracking 交易由誰擁有

Status: Implemented

## Problem

新的分層是「Proposal 入口、Review 記憶、檔案投影」。tracking 也拉進 proposal 之後，`tracking_commit` 不該再直接寫 tracking 主帳；但目前真正的寫入者是共用的交易模組，不是 `tracking_commit` 自己：

- `shared/scripts/tracking-transaction.js` 的 `applyTransaction` 是主帳的寫入點，`withProjectWriteLock` 取得 `tracking/.tracking-commit.lock`，`writeViews` 寫出視圖檔。
- 這支同時被 story-long-write、story-import、story-review 使用（各自帶一份同步副本）。
- `tracking_commit.js` 只是其中一個呼叫端。

所以只改 `tracking_commit` 不會得到單一寫入者：story-import 與 story-review 仍會直接寫主帳，兩個真相照樣存在。

## Proposal

方案 A，只改 `tracking_commit`：它把 delta 寫成 Review 候選，再由一個投影指令套用；其他呼叫端不動。
- 成本低，可逆。
- 但主帳仍有兩個寫入路徑（投影與 `applyTransaction`），不符合「一個檔案一個寫入者」。只適合當過渡，而且要立刻接第二個呼叫端。

方案 B，交易變成投影器：三個呼叫端都只產生 Review 候選；只有一個 `apply` 指令在鎖內把 accepted 條目摺進主帳並寫視圖。
- 成本高，但只有一個寫入者，`withProjectWriteLock` 的擁有權也清楚。
- `applyTransaction` 改成接受一份明確的 accepted delta，不再自己決定內容。
- story-import 與 story-review 的追蹤變更也走同一條路。

方案 C，tracking 留在 proposal 外：被你 2026-12-20 的決定推翻，不列入。

我的建議是 B，分三步：
1. 先讓 `applyTransaction` 接受外部給的 accepted delta（行為不變，補測試）。
2. 把 `tracking_commit` 改成候選產生器，並新增 `apply` 投影指令。
3. 把 story-import、story-review 的呼叫端換成候選產生器，移除舊的直接寫入。

## Alternatives considered

- 只做方案 A 並宣告完成：拒絕。第二個寫入者還在，只是換了名字。
- 在 `tracking_commit` 內另寫一套投影：拒絕。等於第二套 `writeViews`，失去共用的鎖與正規化。
- 保留 `applyTransaction` 當唯一寫入者，只把它的輸入改成 Review accepted：這其實是 B 的實作方式，不是獨立方案。

## Risks

- 鎖的擁有權：候選產生器若也寫 Review 帳本，而 Review 的 append 是先讀後寫，併發時可能丟失追加；鎖要涵蓋帳本寫入，或 Review 要有自己的樂觀並發檢查。
- 候選量：每章每個 fact 一筆，靠卷末摘要批次處理；風險已被製作人接受。
- 重播：accepted 條目必須能確定性重建主帳；baseline 由 `review.js seed` 產生。
- 視圖與主帳的一致性：`writeViews` 之後仍要有 drift 檢查。
- `tracking_commit` 的 draft 模式（預覽、不寫）要保留，它不進 proposal。

## 第二步的岔路（2026-12-20）

一個章節交易會同時改多個實體（角色、派閥、世界、knowledge）。候選要用什麼粒度？

- 整筆交易：一個 Review 條目，target 是 `tracking:main`，content 是整份 transaction。`apply` 最簡單，但 review 粒度粗，也違反「一個實體一本帳」。
- 每實體片段：一個實體一個條目，共用 `transaction_id`。符合 per-entity 帳本，但部分接受時要重建交易；跨實體的不變量（例如角色信念引用秘密）可能被拆壞。
- 原子交易加每實體可見：交易仍是一筆，內容存在共用 id，各受影響實體的帳本各放一個指標條目；全部接受才 `apply`，任何一個否決就整筆否決。

我建議第三個：它同時滿足「一個實體一本帳」與交易的原子性，代價是一個協調規則（全部接受才套用）與拒絕時的傳播。這需要你裁定，因為它改變「部分接受」在這個系統裡的意義。

裁定（2026-12-20）：選每實體片段，共用 `transaction_id`；部分接受要重建交易，跨實體不變量可能被拆壞，這個代價已被接受。

## 片段怎麼落成候選（已落地）

- `transaction_id` 用 proposal id；沒有提案時用 `<chapter>-r<state_revision>`。兩者在實作上是同一個規則：`--transaction-id` 有給就用給的，沒給就按這條算出，並且先按 Slug 驗證，否則帳本 id 與條目 id 會不自洽。
- Header 片段不進 Review，也不另寫一個 proposal 記錄檔。本切片 `propose` 只准追加 Review 候選、不寫任何其他檔，所以 header 由 `propose` 的輸出原樣回傳（`--json` 的 `header` 欄位，文字模式則印成一行），呼叫端把它存下來，湊上被接受的實體片段就是 `apply --input FRAGMENTS.json` 的輸入。理由：交易的家本來就是呼叫端那一層（章工作目錄或 proposal），在 Review 底下虛構一個 `tracking:main` subject 會多出第二個真相。等 tracking 真的掛到 proposal 入口時，該由 proposal 記錄帶 header，屆時要改的是那一層。
- 實體片段進該實體的帳本：kind 是 `tracking-character`、`tracking-faction`、`tracking-world`，subject 是 `tracking-<part>:<x-tag>`，檔名就是 x-tag。條目 target 是 subject（不带 `#section`：這裡不做 `review.js project` 的段落投影，片段就是整份快照），content 是 `{transaction_id, part, name, snapshot}`，條目 id 是 `<transaction_id>-<part>-<x-tag>`（三段都是 Slug，同一交易重複提也不會撞到別的帳本）。
- 名稱到 x-tag：不解析。交易裡的快照鍵早就是 x-tag（`normalizeSnapshots`／`normalizeSubjectMap` 已拒絕非 x-tag 的鍵），所以 propose 直接用鍵做帳本 id，不再從設定文件查顯示名，也不鑄一個猜的 id。
- `source` 欄位記來源章節（`chapter:<N>`），`created_at` 由呼叫端可注入（測試要确定性）。
- `volume` 不带：主帳只有卷名與卷首章（`context.position`），沒有可從章號算出的卷號；猜一個卷號會讓卷末摘要按錯的卷過濾，所以寧可省略（卷末摘要本來就看條目自己的 `volume`）。
- 冪等：同一 `transaction_id` 已在被碰到的那些帳本的 candidates 裡時，整筆拒絕，一個檔案都不寫（先全部算好、全部驗證過，才寫第一個檔）。
- 追加的實作只有一處：四份清單的結構、id 唯一規則、條目與整帳驗證都在 `shared/scripts/review-ledger.js`，`review.js` 改為呼叫端。它點名自己要用哪兩份片段（core 與 review module），所以誰需要這兩份可以由 `shared/manifest.json` 推出來；`scripts/tests/helpers/shared-consumers.mjs` 因此把「被指定要帶的 shared 腳本」的點名也算進閉包，否则 `story-import`／`story-review` 只會因為副本是產生物而看不到這個需要（就是 2026-12-17 那則依賴閉包筆記的同一類洞）。
- 接受／否決：實體片段各自決定（`review.js settle --target <subject> --decision accept|reject`）；`apply` 只 join 被接受的片段加 header。

## Verification

第一步已落地：`applyTransaction` 接受 `{ prepared: true }` 與一份 `normalizeTransaction` 的輸出，跳過再次正規化；同一份交易用 raw document 或 prepared 形式提交，狀態與視圖相同（`tracking-subjects.test.mjs`）。

第二步的第一塊已落地：`splitTransaction` 把一份正規化交易拆成一個 chapter header 加每個實體一個片段（共用 `transaction_id`），`joinFragments` 從被接受的片段重建交易。Header 必須存在；被丟掉的實體片段只是不出現，shared delta 仍會套用，這是已接受的代價。Round-trip、丟一個片段、缺 header、重複片段都有測試。

`tracking_commit apply --input FRAGMENTS.json` 已接上：它 join 片段後用 prepared 交易提交，不重新正規化。

已落地（2026-12-21 至 2026-12-24）：`2026-12-21-tracking-commit-through-review.md` 讓 `commitThroughReview` 成為 `storyctl chapter commit`、`tracking_commit commit` 與 `proposal-adopt` 的唯一自動入口；`2026-12-23-chapter-propose-apply.md` 補上 `chapter propose`／`apply` 兩步；`2026-12-24-import-per-chapter-tracking.md` 讓 story-import 每章走 `tracking_commit.js propose` → 決定 → `apply`（`import_chapter_tracking.js`，`scripts/tests/import-chapter-tracking.test.mjs` 6 測）；story-review 的 `tracking_commit.js` 也只從 `apply` 呼叫 `applyTransaction`。`2026-12-23-propose-apply-program.md` 收尾後，製作人裁定維持方案 A、不啟用第四階段 B 的全面帳本化。

SQLite 狀態庫方向不在本篇追蹤，由 `.agents/notes/proposed/architecture/2026-12-23-tracking-sqlite-state-store.md` 獨立承載，目前 pending（程式已回滾，`system.k` 與 `ael lock` 均未改）。

## 第三步的岔路：header 放哪（2026-12-20）

- 讓 propose 另寫一份 proposal 記錄（例如 `.story/work/ch-{NNN}/fragments.json`）：header 有固定的家，`apply` 可以只讀一個檔。但本切片規定 propose 不寫 tracking 以外的書內檔，而且那份記錄會變成第二個交易真相，跟「proposal 才是交易的家」重複。
- 把 header 也放成 Review 的一筆（subject `tracking:main`）：只需一個帳本就能還原。已拒絕：那正是 2026-12-20 裁定要避免的虛構 subject。
- 由 `propose` 的輸出回傳／印出 header，呼叫端自己存：採用。代價是呼叫端要留一個檔，但在現有的章工作目錄裡這是尋常做法，而且不新增真相。

## Verification

`scripts/tests/tracking-propose.test.mjs`（5 個）：

- 三個實體各得一筆候選，落在 `.story/reviews/tracking-<part>/<x-tag>.json`；帳本是合法的 `Review.Document`，subject、target、條目 id、content 都按上面的規則；放進帳本的快照就是 commit 那條路會寫進主帳的那一份（比對 `normalizeTransaction` 的輸出）。tracking/ 逐檔逐位元組比對，propose 前後完全相同，主帳仍是 `last_committed_chapter=0`。
- 同一 `transaction_id` 再提一次被拒（`這筆交易已經提過了`），三份帳本逐位元組相同。red-green：把冪等那條 `requireCondition` 拿掉，這條測試變紅，還原後 5/5 綠。
- 壞交易（`expected_state_revision` 不對）在 propose 得到的錯誤訊息與 `applyTransaction` 完全相同，且不留任何帳本。
- 三份帳本用 `review.js settle --target <subject> --decision accept` 接受後，`joinFragments([header, ...accepted])` 再 `applyTransaction(..., { prepared: true })`，得到的 `tracking/` 與同一筆交易直接 commit 的 `tracking/` 逐位元組相同，兩本書 `checkProject({strict:true})` 都過。
- CLI 路徑：`tracking_commit.js propose --project … --input … --json` 輸出 header 與三筆 proposed，且主帳未動。

回退段（上面「已落地」三步）仍由 `scripts/tests/tracking-subjects.test.mjs` 守著；`review.js` 的行為改由 `shared/scripts/review-ledger.js` 提供，`scripts/tests/review-contract.test.mjs` 等 4 檔 99 測試全綠，沒有改任何斷言。AEL 新增 `shared_craft_scripts::propose_tracking_transaction`、`shared_craft_scripts::append_review_entry` 與 `state.review_ledgers`，並把 invariant `review_memory_single_appender` 綁到那两个測試檔（`ael lock` 只多這四筆記錄）。

單一寫入者守門：新增 `scripts/tests/tracking-single-writer.test.mjs`（獨立成檔，不改 `.ael/ael.lock` 已綁定的 verifier），透過 `tracking-io.js#_hooks.atomicWriteText` 計數 checkpoint 寫入，斷言 `proposeTransaction` 為 0、`applyTransaction` 為 1。red-green：在 propose 後注入一次 `_hooks.atomicWriteText(checkpoint, ...)`，該測試變紅（1 fail），移除注入後通過。

來源：`0c78618d`、`6f834576`，以及 2026-12-24 的收尾對帳。
