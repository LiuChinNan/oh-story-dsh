# Agent Note: Proposal 入口、Review 記憶、其餘都是投影

Status: proposed

## Problem

同一個「候選 → 接受／否決」有兩本帳（Proposal 與 Review），而且 `proposal accept` 會直接寫 target 文件，concept 又自己收 accepted。兩條路寫同一種檔案，決定與檔案會分叉。章節正文的量太大，作者不可能逐章 review。

早先我把問題寫成「A 分工或 B 收斂」二選一；那是錯的軸。澄清後的正確描述是分層：入口、聚合、投影，加上一個 tracking 例外。

## Proposal

一，入口：`Proposal`。非 tracking 的變更只能從這裡進。AI 寫 item，作者接受或否決；一次生成嘗試、node／attempt、before／after 雜湊、備份、op 留在交易裡。

二，聚合：`Review`。每個 subject 文件一本 append-only 帳本，存作者原話、候選、accepted、rejected。subject 是 `<kind>:<id>`；帳本 id 由 subject 鑄 x-tag，路徑是 `.story/reviews/<kind>/<id>.json`。文件上的 `sections.review_id` 是指標，不是身分來源。

三，投影：非 tracking 的檔案都是投影。`<kind>:<id>.json` 由 accepted 加 candidate 組成，rejected 不投影；已有決定的候選不再重複投影。投影有漂移檢查，不得手改。

四，章節正文：唯一的自動接受。target registry 宣告 `auto_accept`，章節的 candidate 直接視為 accepted，不進 review 佇列。作者讀正文，然後回頭審由正文抽出的世界、角色、派閥、brief、event、item、outfit、location delta。這是一個明確的例外，範圍只限章節正文，仍可事後編輯。

五，tracking：不再是例外（2026-12-20 裁定）。`tracking_commit` 每章寫完產生 delta 候選，寫進 tracking 各文件的帳本；tracking 檔由投影重建。人工新增的 `knowledge/**` 與 `secret/**` 也走同一本帳。`_tracking-state.json` 與各 tracking 檔都是 accepted 加 candidate 的投影，rejected 不投影。

六，聚合邊界保留：`world`、`character`、catalog 仍是必須一次一致的聚合。聚合內的實體是帳本裡的 section target（例如 `world:w1#laws`），不是各自一個檔案；只有本身是文件的實體才有自己的帳本。

七、delta 抽取：每章寫完抽一次，也可以獨立 proposal 補抽。

八、tracking 的細則：

- 候選照樣進 review 佇列，不自動接受；投影同時顯示 candidate，讓作者看得到暫定值。
- delta id 是 `<chapter>:<subject>:<fact>:<op>`，同一章重跑冪等。
- 作者的 pinned 條目對同一個 fact 優先於自動 delta。
- 既有 tracking 狀態一次性轉成 baseline accepted 條目，之後不再以 base 文件當永久來源。
- 每個 tracking 文件一本帳，路徑 `.story/reviews/<kind>/<id>.json`。
- 卷末摘要（2026-12-20 接受）：tracking 的候選不在每筆審，改在卷邊界以摘要批次處理；候選量大的風險已由製作人接受。
- 已落地：條目自帶 `volume`；帳本路徑改為 `.story/reviews/<kind>/<id>.json`；`review.js summary` 產生卷末摘要（可 `--volume` 過濾）；`review.js settle --target <ref> --decision accept|reject` 按 target 批次決定，reject 需理由並寫回 rejected pool。
- 已落地：`proposal accept` 對文件 target 改走 Review。它追加一筆 accepted（id 是 `<proposal id>-<item id>`，target 是 `<kind>:<id>#<section>`），再由帳本投影文件；非帳本段落以現有文件為 base。tracking target 仍在 proposal 被拒，尚未接上。
- tracking 的第一切片（進行中）：`review.js seed` 已能把既有文件的每個段落寫成 baseline accepted 條目，並用 `project` 重建；`tracking-character-state` 的 round-trip 測試通過。尚未接上的半邊是把 `tracking_commit` 改成候選產生器：它的寫入在 `applyTransaction`（shared tracking-transaction.js），同時被 story-long-write、story-import、story-review 使用，要先決定誰擁有那個交易。

不變量：

- 每一層只有一個寫入者：AI 寫 Proposal，作者寫 Review 的 accepted，投影由工具寫。
- 帳本 id 由 subject 決定，任何寫入者都算得出來。
- accepted 只有作者能改或撤回；candidate 與 accepted 的投影不得掩蓋這個差別。
- 章節的自動接受是宣告過的政策，不是隱含行為。
- tracking 檔只有投影工具能寫；`tracking_commit` 只寫候選。
- `tracking_commit` 計算新 delta 時只讀 accepted 投影，不讀 candidate，避免以未批准的狀態為基礎。

## Alternatives considered

- 全域一本帳：拒絕。Snapshot 會嵌到別人的決定，作者手改太大，平行寫入要搶鎖，subject 檢查也失去內容。
- 把 Review 併回 Proposal：拒絕。Review 綁 subject 文件與作者原話，Proposal 綁 node／attempt 與套用交易。
- 把所有實體攤平成檔案：拒絕。你已裁定聚合的一致性邊界要保留。

## Risks

- 檔案數量：一本書可能數千本帳。索引（context、設定索引）必須是投影且可重建。
- 候選與 accepted 重複保存內容；先接受重複。
- 章節自動接受是「作者接受」原則的例外，必須在文件與工具輸出裡清楚可見。
- 投影若同時含 candidate 與 accepted，作者看不出哪一條是暫定的；是否加唯讀標記尚未決定。
- tracking 的候選量很大：每一章的每個 fact 變動都是一筆。佇列需要批次接受或彙總，否則作者審不完；這是目前最大的使用性風險。
- 跨聚合的 delta 要套用在哪個聚合、什麼順序，還沒有規則。

## Verification

第一個證點（一實體一文件、一本帳、一個索引、一個投影、Snapshot 只讀自己那一本，並證明投影與現行輸出等價）已由 `2026-12-20-tracking-transaction-ownership.md` 的 propose／apply 切片與 `tracking-propose.test.mjs` 的逐位元組等價斷言驗證通過。

## Landing

2026-12-22 對帳：帳本路徑、卷末摘要、批次 settle、seed、`proposal accept` 走 Review 與 `review_id` 指標都已落地；上方 Verification 的「尚未實作」只指 tracking 的垂直切片。tracking 候選化已由 `implemented/architecture/2026-12-20-tracking-transaction-ownership.md` 收尾，本篇不另追蹤；SQLite 狀態庫方向由 `proposed/architecture/2026-12-23-tracking-sqlite-state-store.md` 獨立承載，目前 pending。
