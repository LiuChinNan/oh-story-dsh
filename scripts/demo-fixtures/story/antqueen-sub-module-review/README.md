# antqueen-sub-module-review：review module（候選／接受／否決帳本）的完整小型書

來源書：本 repo 的遷移副本 `scripts/demo-fixtures/story/蟻后的前夜/`。底册同
`../antqueen-sub-arc-trim/`（正文第 009–013 章、大綱只點名這五章、第 13 章底账、
同一組熵集）。本 fixture 的子特性是 **review 模組**：`.story/reviews/<kind>/<id>.json`
的 `Review.Document` 主帳被填成一本真的帳——作者原話、帶 `from_raw_input_ids`
出處鏈的候選、经 `candidate_slug` 認領的接受、附理由的否決，以及按 `volume`
欄位做卷末過濾；所有斷言綁在 `oh-story/module/review/v1`。

## 一、從來源書裁入（trimmed）

- 底册全部，同 `../antqueen-sub-arc-trim/README.md` 第一節；沒有再裁其他層。
- 兩本 Review 帳本的檔案位置與 id（`world/c04e7553fa9deee7`、
  `faction/971533864af9e513`）沿用底册由 `bible.js` 配發的帳本 id，不重鑄。

## 二、由 repo 工具產生（derived）

- 兩本帳本的每一条條目都是經 `story-proposal/scripts/review.js` 的
  `appendReview` 追加落盤的：原話與候選先過 `$defs.RawInput`／`Candidate`，
  決定寫進 `decisions`（值是 `$defs.Review.Decision`），整本再過
  `$defs.Review.Document`，不合格就不會寫檔（只追加、拒寫不動檔）。
- 被否決的禁令四草稿的 law id 是 `mintXTag("world.laws.id",
  "c04e7553fa9deee7:law-4-draft")` = `92d7e354070ae98e` 配發的，不是手寫 hex；
  已接受與已否決條目裡的三條禁令與現行 logline 逐字取自設定檔。
- `settings/_index.json` 由 `bible.js index --apply` 產生。
- 測試用 `_repo 自己的 CLI_` 實跑 `review.js check／decide／project／pool／
  context／summary`，斷言真實輸出；寫入路徑（`decide`）與兩個反例只在暫存副本
  進行，fixture 本體從不被改動。

## 三、為熵新增（added，作者撰寫）

底册的熵集同 `story/antqueen-sub-arc-trim`（角色霧崎千夏、派系放送部、世界觀
都市伝説、事件 E023@9→E024@11→E025@13、伏筆 F018／F019）。本副本另把兩本
Review 帳本填成真實歷史：

本副本的五章（依長篇流程：世界→派系→角色→大綱→正文→tracking 重做）是
**退稿線**：放送部春祭企畫稿被指導教師退回，審查單的理由欄只有『不可再播』。
五章各 reinterpret 一個場景框架——值班表的逐格畫勾（深夜的點名簿）、器材牆
第三格＝退東西的地方（第三排）、買空白帶的站前便利商店、以碼錶量試讀
（量測）、打工美容室的後間與舊洗髮椅（洗髮椅）。第 9 章退回稿進了他的背包
（F018 埋：她為什麼留著退回稿）；第 10 章她當他面把退回稿完整唸第二次，
摸乳與吃乳以「可以碰嗎／摸」一句問一句答成立；第 11 章帶盒題目欄寫
『不要翻錄』，回收紙箱的襯紙出現和審查單同種字迹（翻而不底）；第 12 章
計時從她的手換到他手心，插入停在走廊腳步裡，她先停（換手）；第 13 章
退回稿錄上帶子在午間廣播播出，她唸出理由行——字是她的，退稿是她請
指導教師做的（E025 揭示、F019 回收；「為什麼退稿」保留）。五章各有一筆
Intimacy.Record（經 mode=revision 交易提交，含同意問答、警告、高潮計數、
事後照護、敘事功能、方向）。十個 beat＝五母（埋／升／翻／換手／收）
加五子（門檻），子 beat 以 parent_id 掛母 beat。

- 總綱世界觀帳本（subject `world:1236187cd569d7d7`）：原話 3 條
  （`raw-001` 定三條禁令底線、`raw-002` 提議加時間禁令、`raw-003` 要求 logline
  改成逐年倒數）；候選 3 條（`cand-laws-001` 由 `raw-001` 生三條禁令、
  `cand-lawadd-001` 由 `raw-002` 生禁令四草稿、`cand-logline-002` 由 `raw-003`
  生 logline 倒數版草稿，故意留待決）；接受 2 條（`base-logline` 是作者直寫、
  無 `candidate_slug` 的基線；`acc-laws-001` 經 `candidate_slug` 認領
  `cand-laws-001`）；否決 1 條（`rej-lawadd-001` 附理由「含義與禁令二重複，
  同一個壞點子不得再提第二次」，並逐字留住被否決的原文）。
- 江戸氏一族派系帳本（subject `faction:528b547c87d30c77`）：原話 1 條、
  由它生出的一条規範成稿候選、經認領的接受——同一形状的另一種 subject。
- `volume: 1` 帶在 6 條條目上（世界觀帳本 4 條、派系帳本 2 條）；卷末摘要按
  這個欄位過濾，不靠章號推斷。

## 這個 fixture 示範什麼（計數就是測試斷言）

- `Review.Document` 四份清單共用一個 id 空間、只追加：
  世界觀帳本 raw 3／候選 3／接受 2／否決 1；派系帳本 raw 1／候選 1／接受 1。
- `from_raw_input_ids` 出處鏈每一條都可解析；`check` 對悬空 `candidate_slug`
  必須報 `accepted[N].candidate_slug 指不到 candidates 裡的條目`（只在暫存副本注入）。
- 一個候選最多一個決定：對留待決的 `cand-logline-002` 第二次 `decide` 被拒
  （exit 1，stderr `已經有決定`），且拒寫後帳本位元組不變（append-only 證據）。
- `pool` 把已決定的候選移出待決、放進 `decided`；`current` 是該 target 最後一筆
  已接受值。`project` 按帳本順序投影：已接受的 laws 等於設定檔現行 laws，
  待決的 logline 草稿以 `candidate` 來源覆寫预览，沒有條目的 notes 段落靠
  `--base` 保留設定值。`context` 把「這次的原話」與「已否決（不要重提）」分开
  呈現在生成前。`summary --volume 1` 只數帶 `volume: 1` 的條目（世界觀帳本
  待決 1／已接受 0／已否決 1；派系帳本已接受 1）。

## 指令與實測輸出（本 repo 根目錄）

```sh
node packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js \
  check --project scripts/demo-fixtures/story/antqueen-sub-module-review --strict
node packages/knowledge/oh-story/skills/story-long-write/scripts/settings-compile.js \
  check --book scripts/demo-fixtures/story/antqueen-sub-module-review
node packages/knowledge/oh-story/skills/story-bible/scripts/bible.js \
  check --book scripts/demo-fixtures/story/antqueen-sub-module-review
node packages/knowledge/oh-story/skills/story-proposal/scripts/review.js \
  check --review scripts/demo-fixtures/story/antqueen-sub-module-review/.story/reviews/world/c04e7553fa9deee7.json
node --test scripts/tests/demo-fixture-sub-module-review.test.mjs
```

預期：tracking check 零漂移；settings-compile check OK；`bible.js check` exit 1，
發現恰好是底册既有的九筆 `name-mismatch`，`review-ledger-*` 與 `index-*` 零發現
（帳本 id／subject 與設定檔的 `review_id` 互相對上，索引已由工具產生）；
`review.js check` 兩本都 OK（9 entries／3 entries）；測試 8 pass、0 fail。
