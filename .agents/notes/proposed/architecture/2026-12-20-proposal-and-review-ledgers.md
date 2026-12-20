# Agent Note: Proposal 與 Review 兩本決策帳本的分工

Status: proposed

## Problem

同一個「候選 → 接受／否決」的概念現在有兩本獨立帳本：

- Proposal：`.story/proposals/{pending,accepted,rejected}/<id>.json`。按一次生成嘗試與 node／attempt 分組，item 有 target（邏輯身分）、op、before／after 雜湊、item_status、rejection；另有指紋防重、pool、context、retry 與 materialize。
- Review：`.story/reviews/<id>.json`。按 subject 文件分組，有 raw_inputs、candidates、accepted、rejected、decide、context、pool、check。

兩者都回答「這一筆准了、否了、還是還沒表態」，都保留否決理由，都有 accepted pool 與生成前 context。同一個 target（例如 `chapter:12`）可以在兩邊各有一份否決記憶，AI 生成前得讀兩個地方；同一個點子也可能一邊被否決、另一邊被重提。`decision.js` 原本想用一個視圖跨三本帳，現在只剩 Review 一個消費者。

這不是欄位問題，是「哪一本是決策的正本」沒定。

## Proposal

兩個方案，先由製作人選一個；選定前不動欄位。

方案 A，分工：Proposal 是交易，Review 是決策記憶。
- Proposal 只管一次生成嘗試的套用：pending 交易、before／after、備份、materialize。
- 接受／否決時，把決定寫進 Review，並在 Review 條目留 `proposal_id`、`item_id` 當來源。
- `.story/proposals/accepted|rejected` 仍留作交易紀錄，但不當否決記憶；AI 生成前只讀 Review 的 context。
- 代價：仍要維護兩套 pool；需要一個對帳檢查，確認 proposal 的決定都能在 Review 找到。
- 好處：改動小，兩個聚合邊界（node／attempt 對 subject）都保住。

方案 B，收斂：Review 是唯一的決策帳本。
- Proposal 只留 pending 交易與 apply metadata；接受／否決一律寫 Review。
- `.story/proposals/accepted|rejected` 退場，`proposal context`、`retry` 改讀 Review。
- Review 的 target 要能吃下所有 proposal target，`materialize` 從 Review 的 accepted pool 取內容。
- 代價：一次性遷移，且 Review 會變大；apply 安全欄位（雜湊、備份）要留在交易層，不能丟。
- 好處：一份身分、一份否決記憶、一個 context，不再有兩套 pool。

我的建議是 A，理由在下面這段再評估。

再評估（同日）：B 的第一步並不便宜。Proposal 的 target 是 `chapter:12`、`tracking.state` 這類邏輯身分；Review 卻按 subject 文件聚合，一個文件一本帳。多數 proposal target 根本沒有對應的 Review 帳本，要讓 B 成立，得先發明一個跨文件的帳本，而那會退回 2026-12-17 已否決的「全域單一帳本不分文件」。A 保留兩個聚合邊界；它的代價是兩個 context，可以用讀取時合併降低（proposal context 也讀同名 target 的 Review 否決記憶，反之亦然），不必合併儲存。

## Alternatives considered

- 什麼都不做：拒絕。兩套否決記憶已經讓同一個壞點子有兩個重提的入口。
- 把 Review 併回 Proposal：拒絕。Review 綁 subject 文件與作者原話，Proposal 綁 node／attempt 與套用交易；併回會讓作者的原話變成交易欄位。
- 用 `decision.js` 在讀取時合併兩本帳：只能解決顯示，解決不了兩份否決歷史。

## Risks

- 決定寫進 Review 後，Proposal 的 `partial`（部分接受）要怎麼表示？一個 item 一個 Review 條目，還是提案層一個總結？
- Review 的 id 空間是四份清單共用；proposal 的 item id 很小（i1、i2），遷移時要重新鑄 id。
- 兩邊的 target 寫法不同（proposal 是 `{kind,id}`，Review 是 `Ref` 字串），要先定一個映射。
- 若作者同時用兩個工具，寫入順序要定：先套用交易、再寫 Review，還是反過來？中途失敗誰負責補。
