# antqueen-sub-knowledge-typed：小型完整書上的 typed knowledge 層

來源書：本 repo 的遷移副本 `scripts/demo-fixtures/story/蟻后的前夜/`。本 fixture 在
同一具小型書（第 9–13 章正文、設定、Review 帳本、第 13 章底账）之上，把保留範圍
事件衍生成 typed 的 `tracking/facts/` 與 `tracking/knowledge/` 層，並用真實的對账
路徑測試它。書本身沒有 `knowledge_migrate.js` 能讀的舊欄位（無 `tracking/secret/`、
無 `tracking/personal/`、角色條目無 `holding_knowledge`），所以這不是遷移，是衍生；
乾跑 `knowledge_migrate.js` 對照：`事實 0 筆，belief 邊 0 條`。

## 一、從來源書裁入（trimmed）

大綱兩檔的章號列、設定與 Review 帳本、第 13 章底账：同
`../antqueen-sub-arc-trim/README.md` 第一節（逐章記錄與字數帳是最小健全超集；
主帳移除 `trigger_position`）。第 009–013 章正文不是底册正文：本副本依長篇流程
重做自己的五章「手語線」——放送部節目單最後一行的結尾語含一段無聲的手播；
五章各 reinterpret 場景框架（節目單逐行點名、第三排教指形、便利商店接到三條
知識來路、舊沙漏量三十一秒、美容院後間的舊洗髮椅）。十個 beat＝五母
（埋／升／翻／換手／收）加五子（門檻，`parent_id` 掛母），細綱五份。
typed 層與这条線同構：三條知識來路（目擊→傳話→文件）正是 facts/belief 邊的
讀取語法。

## 二、由 repo 工具產出（derived）

- 底账的條目 JSON（`tracking/characters/`、`foreshadow/`、`timeline/`）與
  `settings/world/chronicle/YEAR_MON_DATE.json`：
  `sync-views --apply` 與 `settings-compile.js compile`。
- 全部 id：`mintXTag`（含新增角色、派系、世界觀、事件、伏筆）。
- typed 層本身由一份一次性衍生腳本生成（規則見下表；腳本不在 repo，規則可重現）：
  它不是 repo 工具，所以逐欄標明來源與猜測。

## 三、為熵新增（added）

同 `../antqueen-sub-arc-trim/README.md` 第三節的熵形：霧崎千夏、放送部、都市伝説、
E023/E024/E025、F018/F019——本副本的內容是手語線（手形卡→三條來路→結尾語
手嘴同播；E025 revealed 於第 13 章，F019 已回收、F018 保留）。五章的 Record 與
`Intimacy.Record`（同意問答、警告、高潮計數、事後照護、敘事功能、方向）以
mode=revision 交易逐章提交（399–520 字，低于細綱目標，accepted_current_length）。
E023/E024/E025 的參與者清單與先前一致（2/2/4），所以 facts 仍是 19 份、
knowledge 邊仍是 37 條；事件改寫後，三份 facts 與對應的 8 條邊由同一份衍生規則
重新產出（見下表；規則與一次性腳本相同，可重現）。

## 衍生規則：19 份 tracking-fact（`tracking/facts/<事件 slug>.json`）

| 欄位 | 來源 |
|------|------|
| `sections.statement` | 事件的 `sections.fact`，逐字 |
| `sections.established_at` | 事件的 `sections.at`，逐字 |
| `sections.reader.reveal_state/reveal_chapter` | 事件的 `sections.reader`，逐字（18 筆 hidden、E025 為 revealed→第13章） |
| `sections.truth` | **猜的**，全設 `"true"`：主帳把這些當已發生的事件登記。本 fixture 唯一的真值猜測。 |

未衍生（沒有來源可推，也不猜）：`subject_id`、`secret`、`evidence_refs`、`reader.method`。
事件的 `reader.belief` 在 typed 讀者層沒有對應欄位，仍只存在事件檔裡；這是契約缺口，
不是裁掉的資料。

## 衍生規則：37 條 tracking-knowledge 邊（`tracking/knowledge/K-<slug>-<序號>.json`）

序號是該事件 `participants` 的序號（從 1 起），id 方案為本 fixture 自訂、可重現；
`knowledge_migrate.js` 自己用的是 `B900` 一類序號。

| 欄位 | 來源 |
|------|------|
| `sections.holder_id` | 事件 `sections.participants` 元素，逐字（含新增的 `character:霧崎千夏`） |
| `sections.fact_id`／`learned_at` | 事件 slug／`sections.at`，逐字 |
| `sections.belief_state` | **猜的**，全 `"knows"`：契約把 participants 定義為含在場不出聲者，在場不等於知道；按知道推是報告對账用的假設。 |
| `sections.learned_from` | **猜的**，全 `"witness"`。 |
| `sections.confidence` | 不寫（契約明說沒把握就不要預設）。 |

## 已知的落差（保留，不修）

- 事件把參與者記成名字（`character:淺倉悠真`），角色條目與主帳用 x-tag。兩種身分沒有
  join 鍵，報告的 `character_knowledge`（按 x-tag）與 belief 邊（按名字）不會相遇，
  `holder_has_two_models` 永遠不觸發。本 fixture 不新增相容層抹平。
- 沒有第二個成人 gate，也沒有動任何 adult 欄位。

## 指令與實測輸出

```sh
node packages/knowledge/oh-story/skills/story-long-write/scripts/knowledge_report.js \
  --book scripts/demo-fixtures/story/antqueen-sub-knowledge-typed --chapter 13
node packages/knowledge/oh-story/skills/story-long-write/scripts/knowledge_migrate.js \
  --book scripts/demo-fixtures/story/antqueen-sub-knowledge-typed
node packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js \
  check --strict --project scripts/demo-fixtures/story/antqueen-sub-knowledge-typed
node --test scripts/tests/demo-fixture-sub-knowledge-typed.test.mjs
```

第 13 章報告預期：`事實 19 筆`、`讀者已知 1 筆，未知 18 筆`、37 條 belief，
無 `衝突`、無 `未歸戶`；第 1 章的 belief 只剩 `learned_at.chapter ≤ 1` 的邊。
`knowledge_migrate` 乾跑 0 筆。`check --strict` 零警告：facts/ 與 knowledge/ 兩目錄
不進 manifest、不影響條目檔的零漂移檢查。測試 6 pass 0 fail，三種破壞只在 `mkdtemp` 暫存副本注入：

- `facts/E021.json` 的 `reader.reveal_state` 改 `revealed` →
  `衝突 reader_reveal_mismatch timeline.E021 vs facts.E021`。
- 刪 `knowledge/K-E021-2.json` → `timeline_character_without_belief`（`character:白山実咲`）。
- 把 `knowledge/K-E025-3.json` 的 `fact_id` 改成不存在的 `E999` → `未歸戶 … 指向不存在的事實 E999`。
