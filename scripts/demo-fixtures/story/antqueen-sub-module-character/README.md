# antqueen-sub-module-character：character 模組（角色段落與條目型別）的小型完整書

來源書：本 repo 的遷移副本 `scripts/demo-fixtures/story/蟻后的前夜/`。底册同
`../antqueen-sub-arc-trim/`（正文第 009–013 章、第 13 章底账、同一組熵集）。
本 fixture 的子特性是 **character 模組**：`Character.Profile` 的段落、
九種 `Character.DynamicTrait` 條目、`Character.Body` 的成年限定量測，
以及放在 `tracking/personal/<x-tag>.json` 的 `Character.State`（由 `book_lint` J006
交給 `story-sim.js check-state` 验）。所有斷言綁在 `oh-story/module/character/v1`。

## 一、從來源書裁入（trimmed）

- 底册全部，同 `../antqueen-sub-arc-trim/README.md` 第一節；沒有再裁其他層。

## 二、由 repo 工具產生（derived）

- 三份個人狀態的 `profile_revision`：`md5("<x-tag>@through_chapter")`（內容摘要欄位，
  與 checkpoint 同一套 MD5 規則）。
- 個人狀態是否合法不是自報的：`story-sim.js check-state tracking/personal` 實測
  `errors: []`、exit 0；`book_lint --strict` 的 J006 因此不響。測試另外把
  `character_id` 改成與檔名不同的 x-tag，實測 `check-state` 非 0 且 `book_lint`
  出現 J006 error——J006 是這層的 verifier，不是裝飾。
- 個人狀態的 `sexual` 段落由設定卡逐字同步（同一個型別，兩邊不重寫）。

## 三、為熵新增（added，作者撰寫）

- 三張卡（淺倉悠真、白山実咲、霧崎千夏）補上 `psyche`（summary、fears/quirks、
  static_traits、wishes、dynamic_traits）、`voice`（register、tics、sample、
  explicitness）；淺倉另有 `outfit` 兩套（制服與夜班圍裙）與成年量測。
- 九種動態條目各至少一條：`student`、`job`、`condition`、`faction-role`、`claim`、
  `aversion`、`region`、`skill`、`fetish`，共 12 條，分佈在上述三人。
- 四張卡補上 `sexual`（白山実咲、霧崎千夏、江戸冴子、筑波班導；加原有淺倉共五張），
  全部是成年虛構角色；筑波的靠肩記為 `denied`，與第 9–13 章的記绿一致。
- `tracking/personal/` 三份個人狀態：abilities、static_traits、dynamic_traits、
  wishes、desires（鍵用 story-sim 內建欲望目錄的 id）、relations（三份之間互指）、
  history、through_chapter 13。

## 發現（不是本 fixture 造的，是被它驗出來的）

`oh-story/module/character/v1` 的 `Character.Dramaturgy` 只有一條
`allOf: [$ref core#/$defs/Dramatic]`；本 repo 的驗證器在這種跨 root 的
allOf＋`x-fragment` 片段組合下不接受該片段自己的欄位
（`core.$defs.Dramatic` 單獨接受同一組值，经 `Character.Dramaturgy` 就全被拒）。
因此角色卡目前帶不了 `want/need/obstacle/stakes/turn`，本 fixture 的卡不帶
`dramaturgy`，測試把這個缺陷寫成兩條會翻紅的斷言（片段修好時必須有人來改它）。

## 計數（測試斷言）

角色卡 7：5 張有 `sexual`、3 張有 `psyche`、2 張有 `voice`、2 張有成年量測、
1 張有 `outfit`；動態條目 12（九種型別全出現）、靜態特質 4、渴望 3。
個人狀態 3 份，檔名等於角色 x-tag，`relations` 全在集合內。
成年門檻由 `identity.age` 讀取：5 張帶 `sexual` 的卡都要 age≥18；把任何一張改成 17
就必須被讀端擋下（測試有這一條反例）。

## 指令與實測輸出（本 repo 根目錄）

```sh
node packages/knowledge/oh-story/skills/story-long-write/scripts/story-sim.js \
  check-state scripts/demo-fixtures/story/antqueen-sub-module-character/tracking/personal --json
node packages/knowledge/oh-story/skills/story-long-write/scripts/story-sim.js \
  reconcile --book scripts/demo-fixtures/story/antqueen-sub-module-character --json
node packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js \
  check --project scripts/demo-fixtures/story/antqueen-sub-module-character --strict
node packages/knowledge/oh-story/skills/story-long-write/scripts/book_lint.js \
  --project scripts/demo-fixtures/story/antqueen-sub-module-character --strict --json
node --test scripts/tests/demo-fixture-sub-module-character.test.mjs
```

實測：`check-state` `errors: []`（warnings 只有 `roster-missing`，因為 positional 呼叫不載入
書內名冊）、exit 0；`reconcile --book` `"ok": true`；`check --strict` exit 0 零漂移；
`book_lint` 0 error、9 warning（N008×1、X003×8）；測試 7 pass 0 fail。
反例：`character_id` 與檔名不一致 → `check-state` 非 0、`book_lint` 報 J006；
`SkillEntry` 拒 level 0、`FactionRoleEntry` 拒 `role:"founder"`、
`Character.HistoryEntry` 拒 chapter 0、`Character.Body` 拒 height_cm 900。

## 測試檔

`scripts/tests/demo-fixture-sub-module-character.test.mjs`。

## 四、本輪重寫（2026-12-21，作者撰寫）

第 009–013 章不再是底册的章節，而是本具自己的五章連作：設定世界 → faction →
character → R-18 大綱（`outline/sequence-001.json`＋`outline/chapter-cuts.json`）→
正文 → tracking，六步照序做。R-18 一律白描（脫衣、摸乳、吃乳、插入、射精分章落地，
同意要一句問一句答，動作者全滿十八歲）。派生層一律由工具產生：
`tracking_commit.js sync-views --apply` 後原樣copy回本目錄，
`check --strict` 零警告零漂移。

### 故事線：一個人的五張面孔

白山実咲把自己的敏感點數字寫在一張退學生的量測卡上。第 9 章受量、第 10 章鏡前摸乳、
第 11 章買姓名牌與鉛筆盒、第 12 章簾後插入、第 13 章洗髮椅後數字在她自己的卡上對齊並射精。
本具最深的一層是 character 模組的 `psyche`／`sexual` 卡與個人狀態：她的敏感度表
（耳後 55、後頸 40）就是劇情的道具，第 13 章的對齊由那張卡讀出。
