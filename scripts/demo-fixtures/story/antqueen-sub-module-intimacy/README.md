# antqueen-sub-module-intimacy：intimacy module 的完整小型書

來源書：本 repo 的遷移副本 `scripts/demo-fixtures/story/蟻后的前夜/`。範圍第 009–013 章，是一本
能獨立通過 repo 檢查器的小型完整書：正文、大綱、設定、追蹤、Review 帳本每一層都在。

## 三類內容

- 裁入：第 009–013 章正文；大綱三層（Sequence 正本、ChapterCut 切點表、正文）只點名這五章；
  設定文件與 Review 帳本逐字；第 13 章底账。逐章記錄與字數帳保留 1–13 章，因為裁到 9–13 會讓
  `tracking_commit check --strict` 以缺第 1 章 delta 失敗，這是最小健全超集。
- 工具衍生：`.story/reviews/**`、`settings/world/chronicle/**`、`tracking/` 的條目 JSON
  （`characters/`、`foreshadow/`、`timeline/`），全部由
  `bible.js`、`review.js`、`settings-compile.js`、`tracking_commit.js sync-views` 產生。
- 為熵新增：角色霧崎千夏（`111526bb4fc393fa`）、派系放送部（`ea4a85da1a6f122e`）、世界觀
  都市伝説（`69fd286e592ef135`）、事件 E023@9→E024@11→E025@13（E025 已揭示）、伏筆
  F018／F019。這些不是來源書事實，是連貫的作者資料；id 全部由 `mintXTag` 配發。

## 這個 fixture 示範什麼

- `Intimacy.Axis`：感官、交換、禁忌、展演四軸。
- `Intimacy.Profile`：兩個性慾側寫，慾望 id 都解析得到。
- `Intimacy.Plan`：`outline/sequence-001.json` 的第 12、13 場帶 `intimate_plan`。
- `Intimacy.Record` 與成人規範：兩條 `maturity: "adult"` 的 `Norm`。
- 性別與身體資料掛在角色卡，`adult_only` 只在書級宣告。

## 成人門檻

唯一的 gate 是 `settings/premise.json` 的 `premise.adult_profile.adult_only`。2026-12-18 製作人裁定
「No adult-gate, put it to book global」之後，`Catalog.IntimacyDocument` 不再 `allOf` `Adult.Gate`；
本 fixture 也移除了親密目錄上的第二道門檻。`Adult.Gate` 仍保留為書級 `adult_profile` 的形狀。

## 如何驗證

從本 fixture 根目錄（`<repo>` 為 repo 根）：

```sh
node <repo>/packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js check --project . --strict
node <repo>/packages/knowledge/oh-story/skills/story-long-write/scripts/settings-compile.js check --book .
node <repo>/packages/knowledge/oh-story/skills/story-proposal/scripts/review.js check --review .story/reviews/world/c04e7553fa9deee7.json
node <repo>/packages/knowledge/oh-story/skills/story-proposal/scripts/review.js check --review .story/reviews/faction/971533864af9e513.json
node --test <repo>/scripts/tests/demo-fixture-sub-module-intimacy.test.mjs
```

預期：tracking check 零漂移；settings-compile check OK；兩本帳 check OK；測試 6 pass、0 fail。
