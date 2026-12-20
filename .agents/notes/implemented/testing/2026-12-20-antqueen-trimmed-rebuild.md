# Agent Note: antqueen-trimmed 範例書按現行契約重建

Status: Implemented

## Problem

`scripts/demo-fixtures/story/antqueen-trimmed/` 是 2026-12-17 以當時的契約手刻的 Snapshot 示範素材。之後契約持續前進：world 成為 x-tag 實體、帳本路徑按 kind 分層、personal 狀態檔以 x-tag 為鍵、Slug 收斂為小寫英文。結果是 fixture 與現行契約漂移：世界觀帳本的 id 與 subject 仍以 slug 鑄（`31f44a2e0f58bff2`／`world:總綱`），個人狀態帶著已不存在的 `secrets` 欄位與顯示名 `character_slug`；同時 `scripts/tests/demo-fixture-story.test.mjs` 的三個 schema 斷言引用了不存在於現行 core 的 `$defs`（`Review.Document`、`Effects`、`Character.State`），validator 對 undefined 空轉，等於沒有驗證。

## Decision

不新增管線，全部走 repo 自己的工具重建：

- 兩份 Markdown 從現行 raw 來源（`wiki-root/raw/蟻后的前夜/設定/`，角色 V14、總綱 V8）逐字裁剪，只把段落標題改成 `migration-map.json` 認得的名字（「心理」「備註」「一句話」），規則與 `antqueen-world` 一致。
- JSON 設定檔與兩份空帳本由 `bible.js migrate --apply` 產生；角色帳本的否決條目由 `review.js append --to rejected` 追加。id 一律本地鑄造：`mintXTag`／`mintLedgerId`，不手寫十六進位。
- 新舊 id 對照：角色 `d14a0345d6a41c15`、角色帳本 `c0fa7da76cddd32b`、世界 `1236187cd569d7d7` 按現行規則重鑄結果相同；世界帳本 `31f44a2e0f58bff2`（slug 鑄）改為 `c04e7553fa9deee7`（x-tag 鑄），subject 改 `world:1236187cd569d7d7`。舊 id 與舊檔刪除，不留相容別名。
- 個人狀態按 `$defs.Character.State` 重寫：`character_slug` 為 `asakura-yuma`；歷史條目保留 `event_slug` 並轉為符合 Slug 的小寫 `e017`（State 記錄事件目錄 slug；`event_id` 是 Snapshot 條目的欄位，見 snapshot.js 的 Mapping 註解）；移除 `secrets`。
- 測試檔把三處空轉的斷言改綁到實際擁有者模組（`oh-story/module/review/v1`、`oh-story/module/rules/v1`、`oh-story/module/character/v1`），並新增本地鑄造驗證：每個 x-tag 必須等於 `x-tag.js` 的現場鑄造結果，世界設定→帳本連結與個人狀態驗證為新增案例。

## Alternatives considered

- 只改 id、內容不動：留下手刻的 JSON 與工具輸出漂移，下次 `migrate` 會報 conflict，等於再埋一次債。
- 讓 antqueen-trimmed 沿用 antqueen-world 的世界切片：兩者演示的鏈路不同（trim 要的是 Snapshot 內嵌與 Effects 條目），合併會讓一個 fixture 背兩個契約。
- 維持測試裡的 `core.$defs` 引用： validator 對 undefined 回空陣列，斷言永遠綠，是假驗證。

## Consequences

- fixture 與 raw 來源的 V14／V8 綁定；來源更新時重跑裁剪加 `migrate`，不是逐檔同步（同 `2026-12-17-antqueen-demo-fixture` 的規則）。
- `antqueen-world` 的世界帳本仍是舊 slug 鑄的 `31f44a2e0f58bff2`，未在本次範圍內；它下次重建時會遇到同樣的鑄造規則。
- 任何想引用舊世界帳本 id 的下游都要改檔；本 repo 內已無引用。

## Verification

- `node --test scripts/tests/demo-fixture-story.test.mjs`：5 pass。
- `pnpm test:scripts`、`pnpm test:ael`、`node scripts/sync-shared-assets.mjs --check`、`pnpm audit:naming`、`pnpm docs:api:check`：結果見分支 commit 記錄。

來源：fixture-rebuild 分支上的重建 commit。

## Later addition

同一分支接著以同一規則重建了 `scripts/demo-fixtures/story/antqueen-world/`：Markdown 兩檔逐字來源未變（總綱 V8、江戸氏一族 V4），只重跑 `bible.js migrate --group world|factions --apply`。世界帳本 `31f44a2e0f58bff2`（slug 鑄）刪除，改由 x-tag 鑄的 `c04e7553fa9deee7`（subject `world:1236187cd569d7d7`）；現行 `bible.js` 對 `faction` 同樣接帳本，新增 `971533864af9e513`（subject `faction:528b547c87d30c77`），`identity.name` 成為文件 x-tag（`structureFaction` 取 `document.id`）。「勢力文件沒有 review 欄」的舊說法作廢。`scripts/tests/demo-fixture-world.test.mjs` 改綁 review module 的 `Review.Document`，並斷言兩個 id 等於本地鑄造結果與 subject 用 x-tag。`antqueen-modules` 的世界 `review_id` 仍指向已不存在的 `31f44a2e0f58bff2`，該 fixture 不在本次範圍，留待其重建。
