# antqueen-sub-module-world：world 模組（場景、道具、日曆與世界觀活狀態）的小型完整書

來源書：本 repo 的遷移副本 `scripts/demo-fixtures/story/蟻后的前夜/`。底册同
`../antqueen-sub-arc-trim/`（正文第 009–013 章、第 13 章底账、同一組熵集）。
本 fixture 的子特性是 **world 模組**：`Place`（地形、五感、屬性預算、上層場景）、
`Item`（持有者）、`Calendar.Event` 與 `Month.Window`、`Species`，以及
`tracking/world/<x-tag>.json` 的 `World.State`／`World.Fact`（讀者認知三態）。
斷言一律綁 `oh-story/module/world/v1`；目錄檔放在 `story-sim.js` 叠在內建預設上的
書內位置 `.story/story-sim/`。

## 一、從來源書裁入（trimmed）

- 底册全部，同 `../antqueen-sub-arc-trim/README.md` 第一節；`settings/world/`
  三份世界觀設定（總綱、校園場域、都市伝説）逐字沿用。

## 二、由 repo 工具產生（derived）

- 場景與道具的 x-tag：`mintXTag("places.id"|"items.id", slug)` 配發，測試逐條重算。
- `tracking/world/` 兩份條目經 `tracking_commit.js sync-views --apply` 重繪，
  再把它們在 checkpoint 的 manifest 列的 `md5` 用工具的同一個 `md5Hex` 重算；
  測試另外斷言「檔案被手改一個字 → `check --strict` 回報
  `entry_digest_mismatch` 點名該檔」。
- 目錄的跨檔一致性由 `story-sim.js validate --book` 把關，實測
  `result: 0 error(s), 0 warning(s)`。它糾正了作者初稿的三處錯：
  `terrain` 必須在 CK3 詞表內（無 urban，室內場景取中性的 `plains`，空間交給
  `attributes.atmosphere` 與 `senses`）、派系 `slug` 必須是小寫英文（中文名的一條
  退回其 x-tag 作 slug）、`items.holder_id` 必須指向目錄裡存在的派系。

## 三、為熵新增（added）

- 場景目錄 5 份：二年三班教室、第三排座位（上層＝教室）、放送室（上層＝教室）、
  保健室、站前便利商店；每份帶 `attributes` 預算與 `senses` 線索。
- 道具目錄 3 份：練習帶（持有者＝放送部的 x-tag）、健康檢查表、點名簿。
- 日曆 3 條：文化祭（fixed 11-03）、期末考週（`window` 7–7）、社團申請週（fixed 04-12）。
- 種族 1 條（人類，`grants_traits` 只借內建目錄的 `diligent`／`patient`，
  與總綱的「病毒改寫身體不改寫人格」一致）。
- 支援目錄：`factions.json`（三本書內派系，id 與設定層同一 x-tag）與
  `events.json`（兩條帶 `school` 標籤的事件，讓日曆標籤與特質引用都能落地）。
- `tracking/world/` 兩份世界觀活狀態：都市伝説（3 條事實：已揭示 13 章、
  部分揭示 12 章、未揭示）與校園場域（2 條事實＋制度、場景控制者、代價）。

## 計數（測試斷言）

場景 5（含兩層場景鏈、無環）、道具 3、日曆 3（固定 2、時間窗 1）、種族 1；
世界觀活狀態 2 份、世界事實 5 條，認知三態混合為已揭示 2、部分揭示 2、未揭示 1，
已／部分揭示的 `reveal_chapter` 全部落在保留範圍第 9–13 章內。
帳本 42 列＝底册 40 列＋2 條 `tracking-world`。

## 指令與實測輸出（本 repo 根目錄）

```sh
node packages/knowledge/oh-story/skills/story-long-write/scripts/story-sim.js \
  validate --book scripts/demo-fixtures/story/antqueen-sub-module-world
node packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js \
  check --project scripts/demo-fixtures/story/antqueen-sub-module-world --strict
node packages/knowledge/oh-story/skills/story-long-write/scripts/book_lint.js \
  --project scripts/demo-fixtures/story/antqueen-sub-module-world --strict --json
node packages/knowledge/oh-story/skills/story-long-write/scripts/settings-compile.js \
  check --book scripts/demo-fixtures/story/antqueen-sub-module-world
node --test scripts/tests/demo-fixture-sub-module-world.test.mjs
```

實測：`story-sim validate` exit 0（0 error 0 warning）；`check --strict` exit 0、
`{"warnings":[],"drift_warnings":[]}`；`book_lint` 0 error、9 warning（N008×1、X003×8）；
`settings-compile check OK`；測試 8 pass 0 fail。反例：手改世界觀條目一個字 →
`entry_digest_mismatch`；把 `items.holder_id` 改成不存在的派系 → `story-sim validate`
以「派閥不存在」失敗；`Month.Window` 的 13 月被拒。

## 測試檔

`scripts/tests/demo-fixture-sub-module-world.test.mjs`。
