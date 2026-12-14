# Agent Note: 追蹤條目檔化：主帳只留位置

Status: Implemented

## Problem

`tracking/_tracking-state.json` 同時存位置（最後一章、目前卷）與內容（`timeline_events`、`foreshadow`、`character_snapshots` 的知識、關係、開放線）。它是唯一的結構化權威，也只有 `tracking_commit.js` 能寫。

第一階段只做了位址層：`proposal.js views` 把主帳投影成 `tracking-event:E001`、`tracking-knowledge:林晚/K001` 這類邏輯身分，提案可以指向它們，但 `accept` 一律拒絕，寫入權仍屬 `tracking_commit.js`。

第二階段要把內容搬進各自的 `tracking-*` 檔案，主帳只留位置。這樣每個條目可以獨立提案與決定、檔案小且可 diff、不同角色的修改不會互相覆寫同一份 JSON。

這件事與 JSON 化母任務的 Phase 5／8 重疊，但驗證對象是追蹤 schema、主帳與 `tracking_commit.js`，所以獨立成篇；母任務與提案帳本筆記各留連結。

## Proposal

已定：

- 條目檔沿用既有目錄語意：角色相關集中在 `tracking/characters/<名>.json`（容器，內含 state、knowledge、relations、open threads、secrets），事件一事件一檔 `tracking/timeline/<id>.json`，伏筆一筆一檔 `tracking/foreshadow/<id>.json`，逐章記錄留在 `tracking/records/`。每條目仍有穩定 id。
- 舊書讀取以新檔優先、舊主帳只讀相容；遷移工具預設乾跑，`--apply` 才寫，跑完不刪舊資料，也不在作者不知情時改書。
- 寫入器先不搬：`tracking_commit.js` 仍是唯一寫入者，等真的出現第二個消費者再移到 `shared/`。
- 主帳一次到位：遷移的 `--apply` 寫完新檔後，把主帳改寫成只留位置。舊內容仍在 git 歷史與遷移前的備份裡；讀取端仍接受舊形狀。
- 提案不直接套用 tracking target：接受提案只記決策，套用由流程呼叫寫入器。
- tracking target 只涵蓋角色、派閥、世界觀的生活狀態，不含書級設定，也不存靜態狀態的變更日誌。生活狀態是現在有效的值、可被下一次變更取代；變更日誌是只追加的歷史紀錄。
- 保留的 target：`tracking-character-state`、`tracking-knowledge`、`tracking-relation`、`tracking-open-thread`、`tracking-secret`。`tracking-faction` 與 `tracking-world` 暫緩：主帳目前只有角色快照，沒有可投影的派閥或世界觀生活狀態，等來源確定再建 schema（2026-12-14 製作人裁定）。`tracking.state`、`tracking.context`、`tracking.foreshadow`、`tracking.timeline`、`tracking.record`、`tracking-event`、`tracking-promise` 不算生活狀態，退回歷史或 records。
- 這件事有自己的筆記，不塞回提案帳本。
- 第一個切片（已落地）：從現有主帳投影出單一角色的 `tracking/characters/<名>.json`，用 schema 驗證、讀回比對、重跑產生相同位元組，主帳完全不動；`--all` 可投影全部角色，`--strict` 遇衝突退出 1。
- 讀取端（已切換）：`story-proposal` 的 `views` 優先讀角色條目檔；`tracking_commit` 的 `loadState`、`story-sim` 的名冊、`knowledge_report` 與 `book_lint` 的 J007 也都走條目檔或同一套檢查。
- 寫入端同步（已落地）：`tracking_commit.js` 每次提交時同時寫出角色的 `tracking-character` JSON，與 Markdown 視圖同源；遷移投影與它有一致性測試，逐位元組相同。
- 伏筆與時間線（已落地）：每個伏筆寫 `tracking/foreshadow/<id>.json`（`tracking-promise`），每個事件寫 `tracking/timeline/<id>.json`（`tracking-event`）；`loadState` 只覆蓋 `origin: "tracking-commit"` 的檔案，圓滿還原 demo 書的 14 筆伏筆與 13 筆事件。
- 主帳縮減（已落地）：寫入端不再把 `characters`、`foreshadow`、`timeline` 寫進 `_tracking-state.json`，只留位置與帳務；`book_lint` 的 J001 同時接受新舊形狀，舊書未遷移前仍可讀。

## Findings

- 舊條目檔可能含 Markdown 渲染器的「无」占位（空清單的寫法）。直接讓讀取端偏好條目檔，會把占位當真條目餵回生成或主帳。`tracking_migrate.js` 的結構化已改為丟掉完全等於「无」或「無」的清單項並加測試；`story-proposal` 的 `views` 讀條目檔時也做同樣的正規化。
- 解法的可信標記：`tracking_commit.js` 寫出的條目檔帶 `origin: "tracking-commit"`，`loadState` 只覆蓋這個來源的檔案；舊遷移產物沒有標記，一律忽略。`tracking-character` schema 已允許 `origin`。

## Alternatives considered

- 留在主帳，只加位址層：目前已做到，但無法逐條目決定，也無法避免整份主帳互相覆寫。
- 一次搬到新目錄體系：需要同時改 layout、schema、遷移工具與所有消費者，風險最高。

## Consequences

- 舊書的主帳與新檔案可能同時存在；優先序是可信條目檔（`origin: tracking-commit`）優先，其餘回主帳。
- 主帳只剩位置後，任何仍直接讀主帳內容的舊腳本都會讀到空值。
- 跨檔案的套用沒有交易，部分寫入要靠備份與冪等重跑補救。
