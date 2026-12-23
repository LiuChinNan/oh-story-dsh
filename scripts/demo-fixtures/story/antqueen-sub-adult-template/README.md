# antqueen-sub-adult-template：成人向契約的小型完整書

來源書：本 repo 的遷移副本 `scripts/demo-fixtures/story/蟻后的前夜/`（書本身內容就是
R-18 日式成人小說）。本 fixture 在同一具小型書上做成人向契約的完整示範：書籍級
premise（R-18 預設、四項全開、唯一硬限制）、角色 `sexual` 段落、世界常規。
唯一的成人 gate 是 `settings/premise.json` 的 `adult_profile.adult_only`（2026-12-18
製作人裁定：gate 只在書級；不在場景、章卡、sequence 或任何下游文件設第二個 gate、
warning 或年齡檢查）；所有被描寫的動作者都是成年虛構角色。

## 一、從來源書裁入（trimmed）

大綱兩檔的章號列、設定（六角色卡、兩派系卡、總綱與校園場域）與 Review 帳本、
`tracking/` 第 13 章底账：同 `../antqueen-sub-arc-trim/README.md` 第一節
（逐章記錄與字數帳是最小健全超集；主帳移除 `trigger_position`）。
第 009–013 章正文不是底册正文：本副本依長篇流程重做自己的五章「通宵線」——
霧崎接了站前便利商店的通宵班（母親換到醫院當夜班助理，家裡的排班表要有人接）；
五章各 reinterpret 場景框架（夜班交接簿逐列點名、後庫貨架第三排的坐處、
記帳本上代人記帳的咖啡與三種來路的對帳、把睡眠寫成一天一列的量測、
二十四小時浴場那張舊洗髮椅）。十個 beat＝五母（埋／升／翻／換手／收）
加五子（門檻，`parent_id` 掛母），細綱五份。全文只出現成年人工作者與成年顧客，
正文與 outline 以 `1[0-7]歲`、`未成年`、`國中生`、`小學生` 檢索零命中——
書本自己就是成人契約的示範，唯一的 gate 仍是書籍級 premise。
第 9–13 章親密場景的登場者都有成年設定卡：淺倉悠真（18）、
白山実咲（18）、筑波班導（27，已婚）、江戸冴子（18）；便利店店長、
送貨司機、浴場管理員與醫院的母親是只出現在事件描述裡的龍套，
沒有設定卡，也不設場景級年齡檢查。

## 二、由 repo 工具產出（derived）

- 條目 JSON（`tracking/characters/`、`foreshadow/`、`timeline/`）：`sync-views --apply`；
  `settings/world/chronicle/YEAR_MON_DATE.json`：
  `settings-compile.js compile`；新增條目 id：`mintXTag`；F018 的 `status` 由
  `sync-views` 依 ledger_status 正規化。
- 設定卡的 id 沿用來源書設定層（同一批角色 x-tag），沒有另鑄 id。

## 三、為熵新增（added，全部作者撰寫並標明推導）

- 熵集：同 `../antqueen-sub-arc-trim/README.md` 第三節（霧崎千夏、放送部、都市伝説、
  E023/E024/E025、F018/F019）；本具的內容是通宵線（E023 夜班交接與代人記帳的咖啡
  →E024 常客未歸與歸來→E025 同病房、替婆婆帶的咖啡與她接表的理由；E025 revealed
  於第 13 章；F019 已回收、F018 保留）。五章的 Record 與 `Intimacy.Record` 以
  mode=revision 交易逐章提交（同意問答、警告、高潮計數、事後照護、敘事功能、方向）。
  霧崎千夏 18 歲，成年；放送部的稿與都市伝説兩條法都改寫成深夜工作與記帳的語法。
- `settings/premise.json`（kind premise，id null）：本書唯一的成人 gate。
  `adult_profile`：`content_rating:"r18"`、`adult_only:true`、
  `limits:["不插入是唯一硬限制"]`、`consent_model:"環境擺位下的默示同意"`、
  `warnings:["explicit_sexual_content"]`。手交、足交、素股、門口四項全開取自本書
  主帳 `context.long_term_constraints` 的既有宣告，不是新設的欄位。
- 五張角色卡的 `sections.sexual`（淺倉悠真、白山実咲、江戸冴子、筑波班導、霧崎千夏）：
  契約裡沒有任何工具會產出這一段，依第 9–13 章的接觸線索作者撰寫；`level` 數值與
  `awareness`（known/subconscious/denied）是推導值：一觸即絕的設定給最高值，
  筑波對靠肩記為 denied。
- `settings/world/校園場域.json` 加 `legality`（nudity restricted、public_sex banned）
  與 `norms`（接觸一律由環境擺位造成；`enforced_by` 指向學生會 id）。这两段同樣只有
  作者能寫，數值取 schema 允許值。

## 成人邊界（測試斷言）

- `adult_profile.adult_only === true` 且它是全书唯一的 `adult_only` 出现处（测试全文
  扫描整个 fixture，只允许 premise 命中一次）。
- 五張帶 `sexual` 的角色卡 `identity.age` 全部 ≥18；第 9–13 章正文以 `1[0-7]歲`、
  `未成年`、`國中生`、`小學生` 檢索零命中。
- 場景、章卡、sequence、tracking 層不出現第二個 gate、warning 或年齡檢查欄位。

## 指令與實測輸出

```sh
node packages/knowledge/oh-story/skills/story-long-write/scripts/book_lint.js \
  --project scripts/demo-fixtures/story/antqueen-sub-adult-template --strict --json
node packages/knowledge/oh-story/skills/story-long-write/scripts/settings-compile.js \
  check --book scripts/demo-fixtures/story/antqueen-sub-adult-template
node packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js \
  check --strict --project scripts/demo-fixtures/story/antqueen-sub-adult-template
node --test scripts/tests/demo-fixture-sub-adult-template.test.mjs
```

實測：`book_lint` 0 error、9 warning（N008×1、X003×8＝被裁掉的第 1–8 章）；
`settings-compile check` OK；`check --strict` exit 0 零警告；
測試 5 pass 0 fail。
