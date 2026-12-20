# antqueen-trimmed：精簡範例書

這是刻意裁剪過的固定測試素材（fixture），取自《蟻后的前夜》，不是完整的一本書。只有 Snapshot 演示需要的檔案在這裡；章節正文、完整大綱、其他角色與世界設定檔都不在。

## 檔案來源

以下七個檔案逐字節複製自實際書目錄（裁剪示例書），相對路徑相同：

- `settings/characters/淺倉悠真.md`：主角淺倉悠真的角色設定 Markdown。
- `settings/characters/淺倉悠真.json`：主角角色 profile（`kind: character`）。
- `settings/world/總綱.md`：世界觀總綱 Markdown。
- `settings/world/總綱.json`：世界觀總綱（`kind: world`）。
- `.story/reviews/character/c0fa7da76cddd32b.json`：主角的 Review 帳本（`kind: review`，subject 為 `character:d14a0345d6a41c15`）。
- `.story/reviews/world/31f44a2e0f58bff2.json`：世界觀總綱的 Review 帳本（subject 為 `world:總綱`）。
- `tracking/personal/淺倉悠真.json`：主角的追蹤狀態檔。

未複製的來源檔案：`snapshot.json`、`snapshot.err` 與 `rejected.json`。它們是上次執行的輸出或根目錄殘留，不屬於書的檔案協定。

## 契約要點

- 角色 profile 以 `sections.review_id`（值如 `review:c0fa7da76cddd32b`）連結到一筆外部 `Review.Document`；帳本存放在 `.story/reviews/<id>.json`。Snapshot 輸出時把 Review 內容嵌入成唯讀副本，不會寫回帳本。
- 追蹤狀態檔只有一筆 `history` 條目；它的 `applied_effects` 就是現在由 `rules` module 擁有的 `Effects` 值物件（純數值 map，例如 `{"stress": 5, "ability:insight": 1}`）。

## 如何執行

從本 fixture 根目錄（`scripts/demo-fixtures/story/antqueen-trimmed/`）執行：

```sh
node <repo>/packages/knowledge/oh-story/skills/story-long-write/scripts/snapshot.js project \
  --file tracking/personal/淺倉悠真.json --volume 1 --chapter 8 --json
```

`<repo>` 是本 repo 根目錄。命令應以 exit 0 結束，輸出該角色在第 1 卷第 8 章邊界的 Snapshot JSON。
