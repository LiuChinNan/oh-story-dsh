# Agent Note: personal 狀態檔以 x-tag 為鍵

Status: Implemented

## Problem

`tracking/personal/<檔名>.json` 的檔名是角色 slug，但角色的正式身分早已是 x-tag。同一個角色在不同書裡因此可能有多個檔名（`asakura-yuma`、`淺倉悠真`），而文件內的 `character_slug` 又必須與檔名一致。檔名同時扮演身分與可讀 handle，兩件事被綁死：

- 角色改 slug 就要改檔名，引用端全部跟著動。
- 同一個角色在兩本書可能有不同檔名，無法用身分跨書比對。
- `validatePersonDir` 只能檢查「檔名等於 character_slug」，檢查不到「這個檔名是不是同一個角色」。

## Decision

- 檔名是角色的 x-tag：`tracking/personal/<x-tag>.json`。這是檔案的身分。
- `Character.State.character_slug` 留在文件內，是可讀的搜尋 handle，不是檔名。
- `validatePersonDir` 改驗：檔名必須是 16 位小寫十六進位的 x-tag；`character_slug` 必須是合法 slug 且跨檔唯一；關係目標與名冊比對仍以 slug 與顯示名為準。
- `deriveSettings` 以 `settings.id`（角色 x-tag）決定寫入檔名；`settingsSlug` 只取 `identity.slug`，其次取合法的設定檔名，不再拿 x-tag 冒充 slug。
- `replay --write` 先用 `character_slug` 找回原檔，再寫回同一個檔案；不自行推導檔名。
- Demo fixture 的 personal 檔改以既有 settings 角色 id 命名，內容不動。
- `data-md-keys.json` 的 story-sim 行號依 diff 重映射：Joern 執行檔在此環境不可執行，無法重新產生 LIT dump。

## Alternatives considered

- 在文件內新增 `character_id` 並要求等於檔名：同一個身分存兩份，檔名已經足夠，且要多改一份 schema 與所有 fixture。
- 繼續用 slug 當檔名，只在文件內加 id：身分與儲存位置分離，但檔名仍會隨 slug 改變，沒有解決問題。
- 一次把所有引用端 `character_slug` 改成 `character_id`：關係目標、變更清單與提案 target 都還在用 slug 當可讀鍵，這需要另一個決策；本輪只改 personal 檔的鍵。

## Consequences

- 舊書的 personal 檔需要遷移：以文件內的 `character_slug` 對照 settings 取得 x-tag 後改名。沒有 settings 的 NPC 檔要保留原本的 id 或重新配發。
- `book_lint` 的 J006 與 `story-lint` 的 personal 檢查現在會先擋非 x-tag 檔名。
- 檔名不再可讀；作者要靠 `character_slug`、`name` 或工作台顯示名搜尋。
- `npc --out` 仍是作者指定的路徑；指到 personal 目錄時，檔名由作者負責，lint 會檢查。

## Verification

```bash
pnpm test:story-sim
pnpm test:scripts
pnpm test:schema-consistency
ael check --strict --depth
```
