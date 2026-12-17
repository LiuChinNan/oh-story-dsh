# Agent Note: core schema 拆出 intimacy module fragment

Status: implemented

## Problem

`shared/references/data/core.schema.json` 有 4546 行、149 個 `$defs`，被 18 個 skill 共用。`scripts/schema-modules.json` 已經把每個定義分給 11 個 module，但檔案邊界仍是一個：任何一個 module 的改動都會讓所有 consumer 的驗證語彙一起膨脹。

先前的 spike 另外找到三個隱藏耦合：`module-ownership` 與 `module-edges` 只讀 core；kind inventory 把每個 `$id` 當 kind（`skill-io` 已因此被列成 kind）；`story-sim.js` 的 schema context 只註冊 core，不認得 sibling module 文件。

## Decision

採 A2：不留 alias，每次拆一個 module，在同一個 commit 把所有 `$ref` 改到新 `$id`，core 同時失去那些 `$defs`。

第一個 module 是 `intimacy`（5 個定義：`Adult.Gate`、`Intimacy.Axis`、`Intimacy.Profile`、`Intimacy.Layers`、`Catalog.IntimacyDocument`）。新檔是 `shared/references/data/intimacy.schema.json`，`$id: oh-story/intimacy/v1`，root `x-fragment: true`，所以它不是 kind 文件。它由 `shared/manifest.json` 散發，consumer 暫與 core 相同 18 個；縮小 consumer 是以後的量測，不在這一切片。

同時把驗證與工具補到能讀多文件：module 測試改用 `scripts/schema-module-graph.mjs` 跨文件收集 `$defs` 與解析 `$ref`；kind inventory 跳過 root fragment；story-sim 的 `createDataSchemaContext()` 註冊 `references/data/` 下所有 `*.schema.json`；各 script 的 `SCHEMA_REFS` 加入 intimacy。

## Alternatives considered

- Facade alias：core 保留同名 `$defs` 指向新檔。拒絕，因為遷移期有兩個權威，alias 容易永久化，且與 repo 的不保留兼容層原則衝突。
- 繼續維持單一 core：拒絕，module 圖已存在卻沒有檔案邊界，naming 與 consumer 膨脹無法收斂。
- 先拆 hub（character 或 registry）：拒絕，inbound／outbound 邊多，第一個切片的 diff 與驗證成本都更大。

## Consequences

- core 從 149 降到 144 個 `$defs`；intimacy 檔有 18 份生成副本，總副本數增加，但每份都由 manifest 與 `assets:check:shared` 看守。
- 之後每個 module 都走同一套步驟：建 fragment、改 `$ref`、加 manifest／gitignore、同步、跑 module 與 schema 測試。
- 驗證器的跨檔 `$ref` 行為已被真實測試覆蓋：`json-schema.js` 與 story-sim 都能解析 `$id` 並在目標文件內解析 local ref。
- `docs/api/index.html` 與 `scripts/data-md-keys.json` 是生成物，隨這次變更重新產生。

## Verification

```
pnpm check:modules
# 12 pass
node --test scripts/tests/story-sim-model.test.mjs
# 153 pass
pnpm test:scripts
# 1100 pass, 0 fail
node scripts/build-kind-inventory.mjs --check
# kind inventory OK (94 kinds)
node scripts/build-api-diagrams.mjs --check
# api diagrams OK
node scripts/sync-shared-assets.mjs --check
# exit 0
pnpm lint
# exit 0
ael check --strict --depth
# 0 errors, 0 warnings
```

來源：2026-12-17 的 schema-first 討論與 A2 決定；commit `b3c3ecc` 是工具鏈前置。
