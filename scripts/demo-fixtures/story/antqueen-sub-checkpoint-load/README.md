# antqueen-sub-checkpoint-load：載入契約測試用的小型完整書

來源書：本 repo 的遷移副本 `scripts/demo-fixtures/story/蟻后的前夜/`。本 fixture 的
子特性是 **checkpoint 的載入、嚴格檢查與零漂移**：底账、條目檔是同一個
完整性單位。它同時是一具完整的小型書（正文五章、大綱、設定、Review 帳本俱全），
能獨立通過四項檢查器；舊版「只有追蹤層」的切片已依製作人指示替換。

## 一、從來源書裁入（trimmed）

大綱兩檔的章號列、設定與 Review 帳本、`tracking/` 第 13 章底账：同
`../antqueen-sub-arc-trim/README.md` 第一節。逐章記錄與字數帳留全 13 章是最小
健全超集：底账要求第 1 到結尾章每章都有 delta（實測刪掉 1–8 章後 `check --strict`
以 `chapter delta 1 is missing` 失敗）。主帳移除 `trigger_position`（J001 不允許）。
不逐條裁條目的理由：manifest 每列記該檔 MD5，抽掉任何一條，`loadState` 會排除該條
或 strict 檢查報缺件；六位在册核心角色少任何一條，`loadState` 以
`active core character <id> has no current snapshot` 失敗（測試在暫存副本保留這個
反例，現另加新增角色一條）。
第 009–013 章正文不是底册正文：本副本依長篇流程重做自己的五章「複写本線」——
舊器材值勤名冊移校前的複寫本缺了第三十七頁，切口是撕的；五章各 reinterpret
場景框架（印刷社逐張點名複寫本、地下倉帳箱第三排的點目、便利商店複寫紙盒底的
舊格式襯板、以放大鏡量複寫影子頁的凹痕分級、印刷社後間那張隨理髮店結業流出的
舊洗髮椅）。这条線與本具的子特性同構：複寫本＝可載入、可逐張點名、缺頁會被登记的
帳本——撕頁被「缺頁待查」登记，最後照寫原因與撕頁人的名字，帳對上才收。
十個 beat＝五母（埋／升／翻／換手／收）加五子（門檻，`parent_id` 掛母），細綱五份。

## 二、由 repo 工具產出（derived）

- `tracking/` 的條目檔（`characters/`、`foreshadow/`、`timeline/` 下的 JSON）：
  `tracking_commit.js sync-views --apply` 重繪。舊的 `.md` 視圖（`context.md`、
  `foreshadow.md`、`timeline/author-truth.md`、`timeline/reader-known.md`、角色 `.md`）
  已退役，提交器遇到就刪；本具不含這些檔案，人要讀狀態跑 `tracking_query.js context`。
- `settings/world/chronicle/YEAR_MON_DATE.json`：`settings-compile.js compile`。
- 新增條目的 id：`mintXTag` 配發。F018 的 `status` 由 `sync-views` 依 ledger_status
  正規化為 `planted`。

## 三、為熵新增（added）

與 `../antqueen-sub-arc-trim/README.md` 第三節同一組熵形：角色 霧崎千夏
（`111526bb4fc393fa`，含設定卡與追蹤條目並加入 `active_character_names`）、派系 放送部
（`ea4a85da1a6f122e`）、世界觀 都市伝説（`69fd286e592ef135`）、事件 E023/E024/E025
（第 9/11/13 章；E025 revealed）、伏筆 F018（已埋）/F019（已回收），以及主帳
continuity/commitments 各一條。本具的內容是複写本線（缺頁待查→同筆跡的申請單→
影子頁與撕頁人是筑波；「那個名字為什麼不能留」保留）。五章各一筆
`Intimacy.Record`（同意問答、警告、高潮計數、事後照護、敘事功能、方向），以
mode=revision 交易逐章提交；五章 Record 先有五筆預填交易、再有五筆以自身正文
重提交，最終 `state_revision` 為 42（測試帶此註解斷言）。多章弧讓載入後的底账
自帶真實歷史。

## 熵值（測試斷言的計數）

角色 7、事件 19（含橫跨第 9/11/13 章的新增弧）、伏筆 14（1 已回收）、
揭示混合 18 hidden＋1 revealed、派系 3、世界觀 3、設定角色卡 7、
帶自由文字 belief 的條目 4、manifest 40 列。

## 指令與實測輸出

```sh
node packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js \
  check --project scripts/demo-fixtures/story/antqueen-sub-checkpoint-load --strict
node packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js \
  sync-views --project scripts/demo-fixtures/story/antqueen-sub-checkpoint-load
node packages/knowledge/oh-story/skills/story-long-write/scripts/book_lint.js \
  --project scripts/demo-fixtures/story/antqueen-sub-checkpoint-load --strict --json
node --test scripts/tests/demo-fixture-sub-checkpoint-load.test.mjs
```

實測：`check --strict` exit 0，stdout 逐字
`{"last_committed_chapter":13,"state_revision":27,"warnings":[],"drift_warnings":[]}`；
`sync-views` 乾跑 exit 0，`{"apply":false,...,"changed":0,"rows":[]}`；
`book_lint` 0 error、9 warning（N008×1、X003×8＝被裁掉的第 1–8 章）；
測試 6 pass 0 fail（反例：拔任一在册角色條目——含新增的霧崎千夏——→ `loadState` 丟錯且 strict exit 2；
改一個伏筆條目的位元組 → 該條被排除（剩 13 條）且 strict 報 drift；
把保留正文整個移掉 → 底账照樣載入且 strict 照樣過）。
