# Agent Note: reverse-settings 的 apply 走 Review

Status: Implemented

## Problem

`reverse-settings.js` 已經有半套 propose→apply：`ingest` 只把 AI 草稿寫進 `.story/work/reverse/<run>/drafts.json`，不碰 `settings/`；`apply` 再合併進設定檔並備份。但 `apply` 直接信任 drafts，沒有任何決定記錄。設定檔是 canonical 產物，手改 drafts 或未經審查的值都能落盤。

## Decision

- `ingest` 把每條草稿追加成該設定目標的 Review 候選（重用同目錄的 `review-ledger.js`，不另造格式）。候選 id 是 `<run>-<kind>-<index>`（Slug），content 是 `{target, kind, value, evidence}`。
- 邏輯目標由 story-proposal 的 `targets.js` 的 `document` 路徑解析（sibling require，照 `project_layers.js` 的模式）：六個 singleton 設定文件對應 `<kind>:main`，`settings/{characters,factions,world}/<id>.json` 對應 `<kind>:<id>`。沒有登錄 document 的路徑（例如 `tracking/reverse-facts.json`）沒有目標，`apply` 一律拒絕。
- 帳本身分是設定文件的 `id`（x-tag），文件不存在或沒有 id 才退回檔名。這與 `bible-sections` 的 `attachReviewRef`／`mintLedgerId` 一致：一個實體只有一本帳。
- `apply` 的規則與 tracking apply 相同：已接受與未決候選都投影，被否決的拒絕；草稿 content 與帳本條目不同（手改 drafts）也拒絕。任何拒絕都讓整個 run 不寫任何檔（不建備份、不寫 applied.json）。`--force` 只處理合併衝突，不能穿過 Review。
- 備份與 dry-run 預設不變。

## Alternatives considered

- 以檔名 slug 當帳本身分：拒絕。實測 `settings/characters/akagi-reina.json` 的 document id 是 `dc1e490473e4b6e5`，兩者鑄出的帳本 id 不同；而 `settings/world/總綱.json` 的 `review_id` 正好等於 document id 的帳本。用 slug 會讓同一實體有兩本帳、決定分裂。
- 另造一份 drafts 專用的決定檔：拒絕。Review 已經是唯一的決定記憶。

## Consequences

- 一個邊界：若某 run 新建的設定檔帶 `id`，第一次 apply 用 fallback 身分可投影；同一 run 第二次套用時文件已有 id，會指向 x-tag 帳本而找不到原候選，照契約被拒絕。這是安全失敗（不寫檔），不是靜默合併；要讓它無痛需改成同時查兩本帳，那是規則變動。
- `ingest` 的輸出多 `reviewCandidates` 與 `reviewLedgers` 兩個欄位，既有欄位不變。

## Verification

- `node --test scripts/tests/reverse-settings.test.mjs scripts/tests/reverse-settings-subjects.test.mjs`：23 pass，含無帳本拒絕、接受後落盤、否決整 run 不寫、手改 drafts 拒絕、備份保留、x-tag 帳本身分、x-tag 帳本的既有決定被尊重。
- 完整 `pnpm test:scripts`：1610 pass、0 fail。
- `node scripts/sync-shared-assets.mjs --check`：exit 0。
- `ael check --strict --depth`：0 errors、0 warnings。

來源：`2026-12-23-propose-apply-program.md` 第二階段，以及 2026-12-23 的製作人裁定。
