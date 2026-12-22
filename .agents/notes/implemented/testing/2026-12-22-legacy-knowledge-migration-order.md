# Agent Note: 舊知識遷移的兩步順序有可執行證據

Status: Implemented

## Problem

`migration-map.json` 把舊角色快照的「已知信息」映射到 `beliefs`，而 `tracking-character` schema 已不接受 `beliefs`。`tracking_migrate.js` 依這張表寫出的中間態一定不合法，必須接著跑 `knowledge_migrate.js` 才會轉成事實與認知邊。這個順序原本只寫在 `story-setup/references/upgrading.md`，沒有測試釘住；同時 `tracking-query.test.mjs` 沒有直接考驗 `query()` 的通用分派與未知 id 的錯誤路徑。

## Decision

1. `scripts/tests/tracking-migrate.test.mjs` 新增 `legacy knowledge migration order`：先寫一份帶「已知信息」的舊角色 Markdown，跑 `tracking_migrate --apply`，斷言中間態有 `beliefs` 且 schema 驗證失敗；再跑 `knowledge_migrate --apply`，斷言 `beliefs` 消失、schema 轉綠、`tracking/facts/` 與 `tracking/knowledge/` 各出現對應文件。
2. `scripts/tests/tracking-query.test.mjs` 補通用分派與錯誤路徑：`query()` 對 event、timeline、promise、foreshadow、open-promises、open-foreshadows、character、characters、context 都與具名方法同值；`timeline({ limit })` 真的截斷；`character`、`whoKnows`、`characterSecrets` 對未知 id 丟 `TrackingQueryError` 並帶相近 id。
3. 分派缺口順手補上：`query('open-foreshadows')` 與 `open-promises` 同義，先前只有具名方法有別名。
4. `story-setup/references/upgrading.md` 的驗收段寫明兩段升級路徑與各自對應的回歸測試；文件不提退役檔的完整路徑，以免觸發 `docs-tracking-access` 的禁語規則。

不採用的方案是讓 `tracking_migrate.js` 直接產生事實與認知邊：那會把 `knowledge_migrate` 的轉換邏輯複製一份，兩個寫入者就有漂移風險；保持單一轉換者、用測試固定順序較小。

## Consequences

- 中間態的預期紅被固定成斷言，不會被誤當成資料損壞而回頭修錯地方。
- 查詢介面的通用分派有直接覆蓋；`open-foreshadows` 的別名不再只在具名方法可用。
- `docs-tracking-access` 對文件措辭有硬限制：說明退役視圖時不能寫出完整路徑。

## Verification

- `node --test --test-concurrency=4 scripts/tests/`：1534 tests，1534 pass，0 fail。
- `node scripts/sync-shared-assets.mjs --check`：exit 0。
- `node scripts/build-api-diagrams.mjs --check`：exit 0。
- `pnpm build:dsh-plugin`：exit 0（Node 20 的 engines 警告）。
- Joern 證據未能更新：環境沒有可執行的 `joern`（PATH 上是暫存目錄），也沒有既有 LIT dump，`node scripts/joern-key-evidence.mjs` 以 EACCES 失敗。新增的顯示標籤不在 `scripts/md-key-aliases.json`，預期沒有證據差額；Joern 可用時應補跑確認。

來源：`packages/knowledge/oh-story/skills/story-long-write/references/data/migration-map.json`；`packages/knowledge/oh-story/shared/scripts/tracking-query.js`；`packages/knowledge/oh-story/skills/story-setup/references/upgrading.md`；`scripts/tests/tracking-migrate.test.mjs`、`scripts/tests/tracking-query.test.mjs`、`scripts/tests/tracking-retired-views.test.mjs`、`scripts/tests/docs-tracking-access.test.mjs`。
