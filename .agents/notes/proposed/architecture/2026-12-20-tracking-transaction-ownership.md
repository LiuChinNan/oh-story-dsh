# Agent Note: tracking 交易由誰擁有

Status: proposed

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

## 片段怎麼落成候選（規則草案）

- `transaction_id` 用 proposal id；沒有提案時用 `<chapter>-r<state_revision>`。
- Header 片段留在 Proposal 本身，不進 Review。提案已經是交易的的家；Review 只收每實體片段。`apply` 用 proposal id 讀回共用封套，再 join 被接受的實體片段。這樣不需要虛構一個 `tracking:main` subject。
- 實體片段進該實體的帳本：`tracking-character:<x-tag>`、`tracking-faction:<x-tag>`、`tracking-world:<x-tag>`。條目 target 是 subject，content 是 `{transaction_id, part, name, snapshot}`。
- 名稱到 x-tag：從設定文件的身分解析（`identity.name` 對 `id`）。找不到就拒絕提案，不鑄一個猜的 id。
- 接受／否決：實體片段各自決定；`apply` 前必須每個同 `transaction_id` 的片段都已決定（pending 不是決定），任一被否決就只 join 被接受的片段。
- 冪等：同一 `transaction_id` 重複 apply 由既有的 chapter delta 比對擋下。
- 片段帶 `volume`，卷末摘要按它過濾。

## Verification

第一步已落地：`applyTransaction` 接受 `{ prepared: true }` 與一份 `normalizeTransaction` 的輸出，跳過再次正規化；同一份交易用 raw document 或 prepared 形式提交，狀態與視圖相同（`tracking-subjects.test.mjs`）。

第二步的第一塊已落地：`splitTransaction` 把一份正規化交易拆成一個 chapter header 加每個實體一個片段（共用 `transaction_id`），`joinFragments` 從被接受的片段重建交易。Header 必須存在；被丟掉的實體片段只是不出現，shared delta 仍會套用，這是已接受的代價。Round-trip、丟一個片段、缺 header、重複片段都有測試。

`tracking_commit apply --input FRAGMENTS.json` 已接上：它 join 片段後用 prepared 交易提交，不重新正規化。

尚未實作：把片段寫進各實體帳本、以及 story-import／story-review 改走候選。
