# Agent Note: tracking state 住 SQLite，提案仍是 JSON

Status: proposed（pending，獨立車道）

本篇是 SQLite 狀態庫唯一的規格承載處，不由 `.agents/notes/implemented/architecture/2026-12-20-tracking-transaction-ownership.md` 處理。目前程式已回滾（`b3e35f45`），WIP 留在 `stash@{0}`（`sqlite-state-store-wip-2026-12-24`），`.ael/system.k` 未改，等待本車道落定。

這則反轉 `2026-12-23-tracking-in-sqlite.md` 的裁定（原本：SQLite 只當讀取索引，JSON 為權威），也反轉 `2026-12-23-propose-apply-default.md` 系列裡「單一 JSON 文件加原子 rename」的候選方向。

## Problem

多檔提交不是原子操作，而 JSON 是正本時，原子性只能靠「單一文件加 rename」或交易日誌。單一 JSON 的代價是每次提交整份重寫、diff 變大；交易日誌的代價是多一層要自己保證可靠的機制。製作人 2026-12-23 的裁定是：SQLite 就是 tracking state 的家，`apply` 寫 DB，最終狀態不再寫成 JSON；差量 diff 變大的問題只是過渡期的現象。

## Proposal

- `<book>/tracking/tracking.sqlite` 是狀態（committed）。`node:sqlite` 的 `DatabaseSync`，WAL。
- `apply` 在一個 `BEGIN IMMEDIATE` 交易內寫 state 與 wordcount；寫入前仍以 Review 的 JSON 帳本驗片段，並在鎖內核對 `state_revision`。這條路不寫 `_tracking-state.json`，也不寫條目檔。
- `loadState` 只讀 DB；DB 不存在時報錯並指出遷移指令。
- 提案與 Review 帳本永遠是 JSON，放在 `.story/`，絕不進 DB。
- 章節 delta 記錄 `tracking/records/ch-NNN.md` 是append-only 歷史，在 DB 提交前寫；它不是狀態。視圖在提交後派生，失敗只警告並給修復指令。
- 一次性遷移 `tracking_commit.js migrate --to-sqlite`：把現有 checkpoint、條目檔、facts／knowledge 驗證後匯入，舊狀態 JSON 歸檔到 `tracking/_旧追踪存档/`，之後不再寫。
- 寫入鎖暫時保留：SQLite 保證原子性，鎖保證單一寫入者。

## 裁定（2026-12-23）

製作人裁定選單一存儲式（乙）：DB 是唯一真相與唯一歷史，不提供從 JSON 重放的重建路徑；舊 JSON 遷移後歸檔。DB 遺失或合併選錯邊就是狀態遺失，因此必須補一份備份與還原 SOP（何時備份、備份到哪、怎麼還原、怎麼驗證還原後 `check` 通過）。

## 規格影響（ael）

`ael inspect state_is_a_rebuildable_projection` 與 `ael contract .../tracking-transaction.js` 顯示，乙會讓下列 `.ael/system.k` 陳述變成不實。以下是本車道落地時要改的規格清單；截至 `0c78618d`，HEAD 的 `.ael/system.k:303-326,726-736` 仍描述 JSON checkpoint／entry files／views，尚未改動：

- `ael.State(shared_craft_scripts, "tracking_checkpoint")`：改成 SQLite 狀態庫，consistency 為「一個 SQLite 交易是唯一提交點」。
- `ael.State(shared_craft_scripts, "tracking_entry_files")`：改成派生匯出（`form = "cache"`，`derived_from` 狀態庫）。
- `ael.State(shared_craft_scripts, "tracking_views")`：`derived_from` 從條目檔改成狀態庫。
- `ael.Operation shared_craft_scripts::commit_tracking_transaction`：post 改成「delta 記錄先寫、一個 SQLite 交易寫 state、視圖後寫且失敗只警告」；statement 與 errors 同步。
- `ael.Invariant("tracking_views_script_owned")`：statement 改成「狀態庫是唯一被信任的狀態，匯出不符就不信任」；verifier 仍是 `scripts/tests/tracking-commit-views.test.mjs`，若契約改變要換綁。
- `invariant.state_is_a_rebuildable_projection` 講的是 personal state 的 profile_revision，不是 tracking 的 DB，暫不動。

`ael lock` 尚未跑：它會雜湊原始碼與 verifier，必須等 SQLite 車道的程式落定。目前 `ael check` 是 0 errors、0 warnings（86 entities、25/25 anchors resolved），與現行 JSON 提交模型一致；上述規格修改需由 architect 模式執行 `ael lock` 才會通過檢查。

## 啟動條件（pending）

開工前先盤點 `stash@{0}` 的 33 檔殘留，再依序補：中斷注入測試、`apply` 不寫任何 JSON 狀態檔、遷移冪等、等價性、備份與還原 SOP；最後才改 `.ael/system.k` 並跑 `ael lock`。在沒有可重現的提交中斷漂移實例或製作人明確啟動前，本車道保持 pending，不影響 `2026-12-20-tracking-transaction-ownership.md` 的結案。

## Alternatives considered

- 單一 JSON 文件加原子 rename：已做過第一輪又被此裁定取代；它保住可讀 diff，但仍是整份重寫，而且作者要接受一個大檔。
- 交易日誌加重播：不需要換存儲，但日誌本身也要可靠；在已有 SQLite 的前提下多一層。
- 把 Review 帳本也放進 SQLite：拒絕。它是 append-only 的另一個契約，混入會讓兩個系統的邊界消失。

## Risks

- DB 是二進位，git diff 不可讀、合併衝突難解；這是選這個方向的既定代價。
- DB 與派生視圖、md 記錄仍可能不一致；`check` 要同時比對。
- `node:sqlite` 相對年輕；用一層存儲介面包住。
- 測試大量依賴 JSON 檔的位元組；遷移會暴露測試缺口。
- 若 DB 損壞，能重建到什麼程度取決於保留多少歷史（records md 加 Review 帳本）。

## Verification

- 中斷注入：DB 提交後讓程式失敗，斷言 `loadState` 是新狀態、視圖可用 `sync-views --apply` 修復。
- `apply` 不寫任何 JSON 狀態檔（`_tracking-state.json` 與條目檔逐位元組不變）。
- 遷移冪等；同一份 JSON 重跑不變，內容不同則拒絕。
- 等價：同一筆交易走 Review 與直接 prepared apply 得到相同狀態。
- 完整 `pnpm test:scripts` 與 `ael check --strict --depth`。

來源：`2026-12-23-tracking-in-sqlite.md`、`2026-12-23-tracking-sqlite-read-index.md`，以及 2026-12-23 的製作人裁定。
