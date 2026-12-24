# Agent Note: 方案 A 與方案 B 的示範資料

Status: Implemented

這份文件是 `2026-12-20-proposal-and-review-ledgers.md` 的具體示範：同一個作者決定，在 A（分工）與 B（收斂）下分別長什麼樣、誰寫它、生成前讀什麼、哪裡會壞。

示範時點：以下 A／B 的 Review JSON 是 2026-12-20 的歷史快照，使用 `accepted`／`rejected` 並列清單。現行 `Review.Document` 只存 `raw_inputs`、`candidates` 與以候選 slug 為鍵的 `decisions` 映射，`accepted`／`rejected` 是 `listsOf` 投影；見 `implemented/architecture/2026-12-20-review-decisions-map.md`，請勿照抄舊形狀。文中「讀取時合併兩個 context 的否決」是建議的緩解，未落地為跨讀實作。

## 情境

《蟻后的前夜》有兩個決定：

1. 概念「母權社會／氏族制度」：作者說「氏族取代公司」，AI 提了一個時間窗 phase，作者接受；AI 又提了四個角色構想，作者否決並說「四個是同一個概念」。
2. 第 12 章：AI 提案「讓配角突然背叛」，作者否決說「沒有鋪墊」；同一提案另一項「補走廊戲」被接受。

## 方案 A：分工（現況）

檔案樹：

```text
.story/
  reviews/
    c4c0127a504095be.json          # 概念帳本，subject = concept:c4c0127a504095be
  proposals/
    pending/prop-0018.json         # 下一次生成，尚未決定
    accepted/prop-0016.json        # 第 12 章的走廊戲
    rejected/prop-0017.json        # 第 12 章的背叛
settings/world/concept/母權社會_0000_氏族制度.json   # 只留中繼資料與 review_id
```

概念檔：

```json
{
  "schema_version": 1,
  "kind": "concept",
  "id": "c4c0127a504095be",
  "topic": "母權社會",
  "name": "氏族制度",
  "review_id": "review:c4c0127a504095be"
}
```

概念帳本（Review）片段：

```json
{
  "schema_version": 1, "kind": "review", "id": "c4c0127a504095be",
  "subject": "concept:c4c0127a504095be",
  "raw_inputs": [
    { "id": "raw-1", "at": "2026-11-30T03:37:32Z", "text": "氏族取代公司與政府。", "source": "雜項_發想.md 行 197" },
    { "id": "raw-5", "at": "2026-12-09T00:00:00Z", "text": "不行，四個是同一個概念。", "source": "概念檔註記" }
  ],
  "candidates": [
    { "id": "cand-1", "target": "concept:c4c0127a504095be", "created_at": "2026-12-16T00:00:00Z", "source": null,
      "from_raw_input_ids": ["raw-1"], "reason": "把作者原話排成時間窗",
      "content": { "active_from": "2034", "active_until": "2038", "effects": [{ "text": "氏族取代公司與政府。" }] } }
  ],
  "accepted": [
    { "id": "acc-1", "target": "concept:c4c0127a504095be", "accepted_at": "2026-12-17T00:00:00Z",
      "candidate_slug": "cand-1",
      "content": { "active_from": "2034", "active_until": "2038", "effects": [{ "text": "氏族取代公司與政府。" }] } }
  ],
  "rejected": [
    { "id": "rej-1", "target": "concept:c4c0127a504095be", "rejected_at": "2026-12-17T00:00:00Z",
      "reason": "不行，四個是同一個概念。",
      "content": { "active_from": "0000", "active_until": "9999", "effects": [{ "text": "失勢的 G 階母主會出賣任何人。" }] } }
  ]
}
```

章節提案（Proposal）片段：

```json
{
  "schema_version": 2, "id": "prop-0017", "node": "volume.chapter.write", "attempt": 1,
  "created_at": "2026-12-18T00:00:00Z", "status": "partial",
  "items": [
    { "item_id": "i1", "target": { "kind": "chapter", "id": "12" }, "op": "create",
      "after": "……補一段走廊戲……", "item_status": "accepted", "rejection": null },
    { "item_id": "i2", "target": { "kind": "chapter", "id": "12" }, "op": "create",
      "after": "……配角突然背叛……", "item_status": "rejected",
      "rejection": { "reason": "沒有鋪墊", "at": "2026-12-18T01:00:00Z" } }
  ]
}
```

生成前要讀兩個 context：

```text
node review.js   context --review .story/reviews/c4c0127a504095be.json
node proposal.js context --book . --node volume.chapter.write
```

讀取時合併（降低 A 的代價）：proposal context 也查同名 target 的 Review 否決，review context 也查同名 target 的 proposal 否決。儲存不合併，只是兩邊都多讀一份。

A 的優點：兩個聚合邊界各自清楚，Snapshot 只嵌它那個 subject 的帳本，章節提案不必假裝有一個設定文件。
A 的代價：兩套 pool、兩份否決記憶、兩個 context（可用上面的合併讀取緩解）。

## 方案 B：收斂成一本

B 若要跨 `chapter:12` 與 `concept:<id>` 成立，Review 必須是單一全域帳本（B1）：

```text
.story/reviews/main.json         # subject = book:<book id>
.story/proposals/pending/prop-0018.json   # 只留交易與 apply metadata
```

帳本：

```json
{
  "schema_version": 1, "kind": "review", "id": "main", "subject": "book:antqueen",
  "raw_inputs": [
    { "id": "raw-1", "at": "2026-11-30T03:37:32Z", "text": "氏族取代公司與政府。", "source": "雜項_發想.md 行 197" },
    { "id": "raw-2", "at": "2026-12-18T00:00:00Z", "text": "配角背叛要有鋪墊。", "source": "第 12 章對話" }
  ],
  "candidates": [
    { "id": "cand-10", "target": "chapter:12", "created_at": "2026-12-18T00:00:00Z", "source": "prop-0017/i2",
      "from_raw_input_ids": ["raw-2"], "content": "……配角突然背叛……" }
  ],
  "accepted": [
    { "id": "acc-1", "target": "concept:c4c0127a504095be", "accepted_at": "2026-12-17T00:00:00Z",
      "candidate_slug": "cand-1", "content": { "active_from": "2034", "active_until": "2038", "effects": [{ "text": "氏族取代公司與政府。" }] } },
    { "id": "acc-10", "target": "chapter:12", "accepted_at": "2026-12-18T01:00:00Z",
      "candidate_slug": "cand-9", "content": "……補一段走廊戲……" }
  ],
  "rejected": [
    { "id": "rej-10", "target": "chapter:12", "rejected_at": "2026-12-18T01:00:00Z",
      "reason": "沒有鋪墊", "candidate_slug": "cand-10", "content": "……配角突然背叛……" }
  ]
}
```

生成前只讀一個 context：

```text
node review.js context --review .story/reviews/main.json --target chapter:12
```

B1 的優點：一份身分、一份否決記憶、一個 context，proposal 的 accepted／rejected 目錄可以退場。

B1 的代價，逐條：

- Snapshot 會壞：角色的卷邊界快照會內嵌整本全域帳本，包含與這個角色無關的章節、派閥、概念決定。除非 Snapshot 再按 subject 過濾，但那等於在讀取端重建 per-subject 帳本。
- subject 失去意義：一本帳的 subject 只能是書，`review-ledger-mismatch` 那種「帳本屬於誰」的檢查就沒有內容可驗。
- apply 安全欄位無處可放：before／after 雜湊、備份、op、materialize 仍得留在 proposal 交易裡，所以 B 不會真的只剩一本，而是「一本決策帳加一份交易紀錄」。
- 遷移要重鑄 id：proposal 的 item id（i1、i2）與 Review 的四清單 id 空間要合併，舊提案的指紋也會失效。
- 部分接受：一個 proposal 有 accepted 與 rejected 混合，要在 Review 拆成多筆；proposal 的 `partial` 狀態要另外表示。

B2（Review 保持 per-subject，只把有對應文件的 target 寫進 Review）看起來改動較小，但它不是 B：`chapter:12`、`tracking.state` 的決定仍然沒有家，最後還是回到 A 的兩本帳。

## 怎麼選

三個可判定的問題：

1. 這個 target 有沒有 Review 採用的文件？`chapter`、`tracking.*` 沒有。若大部分決定都落在沒有文件的 target，B1 就是唯一能收斂的形狀，而它的 Snapshot 代價必須先被接受。
2. Snapshot 能不能只嵌自己的 subject？現在是 per-subject 帳本才做得到。若你堅持全域帳本，Snapshot 要加過濾層，那是新增的複雜度。
3. 兩個 context 合併讀取後，實際還剩多少痛？若只是多一個指令，A 的成本很低；若常常同一 target 兩邊都有否決，才值得付 B 的遷移成本。

我的判讀：第 1 題的答案偏向「沒有文件」，第 2 題否決 B1，第 3 題可用讀取時合併解決。所以建議 A，並把「兩個 context 互相讀對方的否決」當下一步，而不是合併儲存。

## Landing

A（分工）已由製作人裁定維持、不啟用第四階段 B 的全面帳本化（`6f834576`），並由 `implemented/architecture/2026-12-20-proposal-and-review-ledgers.md`、`2026-12-20-review-decisions-map.md`、`2026-12-21-review-projection-merges-candidates.md` 落地；`auto_accept` 例外已廢除，卷末摘要與批次 settle 取代逐筆審。B1 的三條代價分析（Snapshot 內嵌全域帳本、subject 失去可驗性、apply 安全欄位仍須留在 proposal 交易）保留作歷史論證，不另做工單。

驗證：`review-contract.test.mjs`、`docs-path-references.test.mjs` 與 `ael check --strict --depth` 綠燈；本篇為歷史示範封存，無程式改動。

來源：`6f834576`、`f7594d99`、`implemented/architecture/2026-12-20-proposal-and-review-ledgers.md`。
