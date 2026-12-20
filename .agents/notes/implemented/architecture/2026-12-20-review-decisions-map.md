# Agent Note: Review 的決定存成映射

Status: Implemented

## Problem

`2026-12-16-candidate-accepted-pool.md` 把候選、已接受與已否決寫成三份並列清單，共用一個 id 空間；`2026-12-20-review-ledger-owns-concept-decisions.md` 再把 Review 定為唯一的決策帳本。落地後，`review.js check` 是唯一擋住「同一候選被接受又被否決」與「id 跨清單重複」的地方。

但 `check` 與寫入是兩個命令：`append --to accepted`、`append --to rejected`，以及作者直接編輯 accepted，都繞過 `decide`。所以聚合在任何一次寫入後都可能處於非法狀態，直到有人記得跑 `check`。這是「不變量住在檢查器，不住在聚合」的缺口：聚合自己沒有守住那條規則。

## Decision

`Review.Document` 只存三段：`raw_inputs`、`candidates`、`decisions`。`decisions` 是以候選 slug 為鍵的映射；沒有候選的作者直寫決定，以自己的 id 為鍵。值是 `Review.Decision`：`id`、`outcome`（accept／reject）、`decided_at`、`target`、`content` 快照、`seq`，否決另有 `reason`。

- 一個候選最多一個決定，因為鍵在映射裡必然唯一；不再靠 `check` 發現第二個。
- `accepted`、`rejected`、`accepted_pool`、`current` 都是視圖，由 `listsOf` 與 `poolOf` 投影，不落盤。
- `seq` 是投影順序的唯一來源；不依 JSON 物件的鍵序。
- `listsOf` 保留舊視圖的欄位名（`accepted_at`、`rejected_at`、`candidate_slug`），所以讀取端不必改寫。
- `content` 與 `target` 存在決定裡，是快照：候選或文件之後再改，也動不到已定的決定。

## Alternatives considered

- 維持三份並列清單加 `check`（原設計）：拒絕。非法狀態可寫入，只靠檢查器事後發現。
- 以決定 id 為鍵、`candidate_slug` 放值裡：拒絕。鍵唯一只保證決定 id 不重複，一個候選仍可有兩個決定。
- 另開 event sourcing 存整段歷史：暫不。三段帳本加投影已足夠。

## Consequences

- 舊帳本要一次性改寫；沒有相容讀取層。
- `decisions` 是映射，投影順序需要 `seq`，多一個要驗的欄位。
- 作者手改 accepted 時，改的是 decision 的值，不是另一份清單。
- `append --to accepted|rejected` 仍是輸入介面，但寫入位置改成 `decisions`。
- `Review.Decision` 歸 review module；`scripts/schema-modules.json` 與具名 id 清單同步登記。

## Verification

- `pnpm test:scripts`：1466 pass，0 fail。
- `pnpm test:unit`：304 pass（32 個檔案）。
- `pnpm assets:check:shared`：exit 0。
- `pnpm check:modules`：12 pass（module ownership、module edges、context labels）。
- `ael reconcile`：0 divergence、0 absence。

來源：`2026-12-16-candidate-accepted-pool.md`、`2026-12-17-review-ledger-and-snapshot.md`、`2026-12-20-review-ledger-owns-concept-decisions.md`，以及本次對抗性審查。
