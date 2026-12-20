# antqueen-trimmed：精簡範例書

這是刻意裁剪過的固定測試素材（fixture），取自《蟻后的前夜》，不是完整的一本書。只有 Snapshot 演示需要的檔案在這裡：設定檔（角色與世界觀各一份）、它們的 Review 帳本，與一份個人追蹤狀態。章節正文、完整大綱、其他角色與世界設定檔都不在。

## 檔案來源

原始來源是 `github.work.novel.antqueen_2029/wiki-root/raw/蟻后的前夜/設定/` 下的 `characters/淺倉悠真.md`（現行版本 V14，2026-12-12）與 `world/總綱.md`（現行版本 V8，2026-12-09），再做裁剪，規則與 `antqueen-world` 相同：

- `settings/characters/淺倉悠真.md`：保留 frontmatter 與標題；從「本文（現行規格）」逐字取出「反差」一條放在「心理」段、「生活技能」一條放在「備註」段。段落標題改用 `migration-map.json` 認得的名字。
- `settings/world/總綱.md`：保留 frontmatter 與標題，加上「一之二、一句話」一段，逐字複製（含 `<x-tag>` 標記），段落標題改為「一句話」。

內容行一律逐字複製，不改寫、不補寫。原檔的「現行版本／效力依據」列與「x-tag tags line」產生節未保留。

腳本產生（不手改）的檔案：

- `settings/characters/淺倉悠真.json`：角色 profile（`kind: character`），含 `sections.psyche`、`sections.notes` 與 `sections.review_id`。
- `settings/world/總綱.json`：世界觀總綱（`kind: world`），含 `sections.logline`、`sections.notes` 與 `sections.review_id`。
- `.story/reviews/character/c0fa7da76cddd32b.json`：主角的 Review 帳本（core `$defs.Review.Document`，subject 為 `character:d14a0345d6a41c15`）。
- `.story/reviews/world/c04e7553fa9deee7.json`：世界觀總綱的 Review 帳本（subject 為 `world:1236187cd569d7d7`）。
- 兩份帳本先由 `bible.js migrate` 建立空帳；角色帳本那一筆被否決的「走廊撿紙袋」決策再以 `review.js append --to rejected` 追加（內容取自來源書第 8 章的舊追蹤記錄）。

`tracking/personal/d14a0345d6a41c15.json` 是照 `oh-story/module/character/v1` 的 `$defs.Character.State` 撰寫的演示狀態，不是腳本產物；它只帶一個 `history` 條目，`applied_effects` 就是 `rules` module 的 `Effects` 值物件（純數值 map）。舊版的 `secrets` 欄位已移除：誰知道什麼歸 `tracking-knowledge`／`tracking-secret` 層，不在個人狀態裡。

## 身分（一律本地鑄造）

所有 x-tag 都由 `x-tag.js` 的 `mintXTag(keyPath, slug)` 現場鑄出，與 `review-ledger.js` 的 `mintLedgerId(kind, documentId)` 同一條路徑；這次重建（2026-12-20）的新舊對照：

- 角色 `characters.id` 淺倉悠真：`d14a0345d6a41c15`（現行規則重鑄結果相同，未變）。
- 角色帳本 `reviews.id` `character:d14a0345d6a41c15`：`c0fa7da76cddd32b`（未變）。
- 世界觀 `world.id` 總綱：`1236187cd569d7d7`（未變）。
- 世界觀帳本：舊 `31f44a2e0f58bff2`（以 slug 鑄的 `world:總綱`，舊規則）改為 `c04e7553fa9deee7`（以 x-tag 鑄的 `world:1236187cd569d7d7`）；subject 同步從 `world:總綱` 改為 `world:1236187cd569d7d7`。舊 id 與舊檔已刪除，不留相容別名。
- 個人狀態的 `character_slug` 從顯示名改為 slug `asakura-yuma`；`history[].event_slug` 從來源的 `E017` 改為符合 Slug 契約的小寫 `e017`（State 的歷史條目記錄的是事件目錄 slug；`event_id` 是事件實例的 x-tag，那是 Snapshot 條目 `Character.HistoryEntry` 的欄位，不是這裡）。

## 契約要點

- 設定文件以 `sections.review_id`（值如 `review:<id>`）連結外部 `Review.Document`；帳本放在 `.story/reviews/<kind>/<id>.json`。Snapshot 輸出時把 Review 內容嵌入成唯讀副本，不會寫回帳本。
- 跨檔引用一律用 x-tag id：subject 是 `world:<x-tag>`，不是檔名或顯示名。

## 如何重新產生與驗證

從本 fixture 根目錄（`scripts/demo-fixtures/story/antqueen-trimmed/`）執行（`<repo>` 是本 repo 根目錄）：

```sh
node <repo>/packages/knowledge/oh-story/skills/story-bible/scripts/bible.js migrate --book . --group characters --apply
node <repo>/packages/knowledge/oh-story/skills/story-bible/scripts/bible.js migrate --book . --group world --apply
node <repo>/packages/knowledge/oh-story/skills/story-proposal/scripts/review.js check --review .story/reviews/character/c0fa7da76cddd32b.json
node <repo>/packages/knowledge/oh-story/skills/story-proposal/scripts/review.js check --review .story/reviews/world/c04e7553fa9deee7.json
```

`migrate` 重跑應全部 `unchanged`（冪等，產生的 JSON 與帳本一個位元都不動），`review.js check` 應 exit 0。

Snapshot 投射（應以 exit 0 結束，輸出該角色在第 1 卷第 8 章邊界的 Snapshot JSON）：

```sh
node <repo>/packages/knowledge/oh-story/skills/story-long-write/scripts/snapshot.js project \
  --file tracking/personal/d14a0345d6a41c15.json --volume 1 --chapter 8 --json
```

指令性檢查在 `scripts/tests/demo-fixture-story.test.mjs`：兩條設定→帳本連結、個人狀態對 `Character.State` 的驗證，與 Snapshot 內嵌 Review 和 `Effects` 型別的 history 條目。
