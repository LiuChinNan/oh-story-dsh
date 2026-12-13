# Agent Note: 世界建構技能與通用道具

Status: Implemented

## Problem

作者常只有一句世界設定（例如「建一所高中」），卻要同時長出地點樹、派閥、角色與道具。地點沒有階層欄位，道具也沒有通用契約，同一個道具容易在角色與派閥各記一份。

## Decision

- 新增 Oh Story 技能 `story-world-builder`：把 prompt 拆成地點樹、派閥、角色、道具四層，先讀現行 catalog，再輸出 JSON 與白話摘要；寫入前必須得到作者確認。
- `Place.parent` 表示上層地點；驗證器擋不存在的父節點與循環。
- core 新增 `Item`：`{id, name, category, description?, tags?, integrity?, holder?: {kind, id}, since_chapter?, note?}`。`holder.kind` 只允許 `character` 或 `faction`，一件道具只有一個持有者，轉手時改 `holder`。
- story-sim catalog 新增 `items.json`；`plan brief` 會列出 cast 角色與其派閥持有的道具。
- 修正 `hasSchemaType` 不支援 `type` 陣列的問題（core 的 `Target.id` 是 `["string","null"]`）。

## Consequences

- Oh Story 技能數 19 → 20，README 與 ARCHITECTURE 同步，manifest 由 `pnpm assets:index:story` 重寫。
- 既有道具資料若同時存在角色檔與派閥檔，需要人工收斂成一個 holder。
- `story-world-builder` 目前是流程契約，沒有專屬腳本；驗證靠 `story-sim.js validate`、`derive` 與 `story-lint.js`。

## Verification

- `pnpm test:story-sim`：96 項（含地點父節點／循環、道具持有者、brief 顯示道具）。
- `pnpm test:schemas`、`pnpm assets:check`（20 skills）、`pnpm verify` 全過。
