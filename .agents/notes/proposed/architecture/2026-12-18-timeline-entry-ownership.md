# Agent Note: timeline entry 的 schema 所有權

Status: proposed

## Problem

`tracking/timeline/*.json` 同時被兩條路徑寫入，而且兩份 schema 的 envelope 不同：

- `tracking-views.js` 的 `renderEventDocument` 寫 `kind: "tracking-event"`，sections 是 `at`、`participants`、`fact`、`reader`、`status`、`notes`、`updated_at`。
- `tracking_migrate.js` 把 `tracking/timeline/<name>.md` 視為 `tracking-timeline`，sections 是 `entries`、`header`、`notes`，目標是同一條 `timeline/<name>.json`。

`tracking-state.js` 的 overlay 讀的是 `sections.at`、`sections.fact`、`sections.reader`、`sections.participants`，也就是 `tracking-event` 的形狀。所以 `tracking-timeline` 寫入的檔案對 loader 而言是空事件。

實測目前 49 個 timeline JSON：47 個 `tracking-event`、2 個 `tracking-timeline`。那 2 個是某本書的 `作者真相.json` 與 `读者已知.json`，含 13 個事件，而且是該書 timeline 的唯一資料來源；`_tracking-state.json` 不含 timeline（entry file 才是權威）。

## Proposal

決定：`timeline/*.json` 屬於 `tracking-event`。

- `tracking_migrate.js` 不再把 timeline `.md` 寫成 `tracking-timeline` 到該目錄。
- 兩個 legacy `tracking-timeline` 檔以一次性 importer 轉成 `tracking-event` entry：`slug` 為 `E001` 這類可讀 id，`id` 為 `mintXTag("timeline.id", slug)`，檔名為 `<id>.json`，sections 從 `entries` 的欄位映射（`at.chapter`、`at.story_time`、`fact`、`reader.belief`、`reader.reveal_status`、`reader.reveal_chapter`、`participants`、`updated_at.chapter`）。
- 匯入後刪除兩個 legacy 檔，重生 manifest。
- 之後 timeline 套用 approach A：`tracking-event` 根 `id` 為 XTagId、`slug` 為必填，overlay 以 slug 疊回。

## Alternatives considered

- 讓 `tracking-timeline` 擁有該目錄：拒絕。loader 讀的是 event 的欄位，改成 timeline 會讓現有 47 個檔案全部失效。
- 維持兩種 kind 並存：拒絕。同一路徑兩個 envelope，manifest 的 kind 取決於最後寫入者，已經是現在的 bug。
- 直接刪除 legacy 檔：拒絕。它們是該書唯一的 timeline 資料。
- 把 legacy 檔移到別目錄再處理：可接受作為暫存，但不如一次匯入乾淨。

## Risks

- Importer 必須逐欄保留作者真相與讀者認知，不能只挑其中一份。
- `participants` 目前是未加前綴的名字；loader 取 `:` 後段，對純名字仍可運作，但之後應統一成 `character:<id>`。
- 重生 manifest 會改動 checkpoint；需要 `tracking_commit.js sync-views --apply` 與完整測試。
- 其他 entry kind（secrets、knowledge、open-thread、record）仍待 approach A。

## Verification

目前工作區已還原：`pnpm test:scripts` 1246 pass；`sync-shared-assets --check` exit 0。Importer 尚未實作。
