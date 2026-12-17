# Agent Note: 觸發時間線與 beat 契約

Status: Implemented

## Problem

章節是目前的狀態單位：`story-sim` 的 change 只有 `chapter`，同章內先後靠陣列位置（`story-sim.js` 的 `replayChanges`、`snapshotPerson`）。但作者要在三個位置觸發事件：章節 JSON（進章）、序列／場景 JSON（序列之間）、beat JSON（beat 之後）。一旦章節開頭有觸發，「第 N 章章首」就不等於「第 N-1 章章末」，章界與章首必須是兩個名字。

同時：

- Scene、Chapter、Beat 三個 JSON 沒有觸發欄位；schema 是 `additionalProperties: false`，現在寫入會被拒絕。
- Snapshot 是通用型別（subject 是 Ref，可為 character／faction／world），但投影器只做 Character，且只有單一「第 N 章為止」的點；沒有卷、序列、beat 的視圖，也不落盤。
- 寫手看不到每段正文背後的狀態變化。`build_writer_prompt.js` 只給 `context.md` 七欄與近期時間錨點，且時間錨點直讀主帳。
- 同一件事的投影已有五份：`story-sim` 的 `snapshotPerson` 與 `previewChanges`、`snapshot.js` 的 `projectCharacterSnapshot`、`tracking_project.js` 的 `characterDocument`、`tracking_commit.js` 的 `renderSnapshotDocument`。
- 正文與追蹤狀態目前是兩個獨立寫入，沒有同交易。

還有一個前置問題：tracking 的定位本身未解決。主帳是 checkpoint 還是聚合根、內容條目檔是否為權威、`tracking-state.schema.json` 與寫入器矛盾、`origin` 信任模型、地址層仍指向主帳。觸發時間線建立在這層之上，若定位不先收斂，Frame 與 diff 都會建立在雙源上。相關審查見 `2026-12-14-tracking-entry-files.md` 與 `2026-12-12-proposal-ledger.md`。

## Decision

### Phase 0：tracking 定位

這裡的「定位」指資料的角色、權威與生命週期，不是它在產品裡的擺放位置。

格局判斷（強假設，待驗證）：`_tracking-state.json` 不是聚合根，是 checkpoint manifest；條目檔是生活狀態的唯一權威；所有讀取經一個 accessor，所有寫入經一個 committer；Snapshot 與寫手提示詞都只是投影。

被繼承的約束：AEL 與既有命名把條目層叫 `tracking_views` 與 cache，讓「主帳是根」看起來像不可動的事實。這是內部命名習慣，不是外部契約。真正的外部約束只有一項：DSH 的正文守門會讀 `_tracking-state.json` 的存在，以及 `schema_version`、`state_revision`、`last_committed_chapter` 三個欄位（`packages/dsh-plugin/src/native-hooks.ts`）。因此路徑與這三個欄位保留，角色的改變不影響宿主。

目標模型：

```
TrackingAccessor（只讀）
  load(book) -> TrackingState
    checkpoint = read(_tracking-state.json)   // 位置、修訂、manifest
    entries    = read(條目檔)
    verify(manifest digests)
    fold -> TrackingState { position, subjects, promises, events, records }
  frame(point) -> Frame
  diff(a, b) -> Diff

TrackingCommitter（只寫）
  commit(transaction) 在專案鎖內：
    正規化與驗證
    寫條目檔（原子）
    最後寫 checkpoint（manifest digest 與位置）
```

權威規則：

1. 最終狀態：條目檔。
2. 位置與修訂：checkpoint。
3. 歷史：`tracking/records/` 的章節紀錄。
4. 衍生物：Markdown 視圖與 Snapshot，可刪可重建。
5. 沒有任何讀取端可以繞過 accessor 直讀內容鍵。

契約拆分：

- 新增 `tracking-checkpoint.schema.json`（`oh-story/tracking-checkpoint/v1`）：`schema_version`、`book_title`、`last_committed_chapter`、`imported_through_chapter`、`state_revision`、`context`、`manifest[]`、`wordcount_records`、`skipped_chapters`。
- `manifest[]` 每筆是 `{ path, kind, id, sha256, revision }`；checkpoint 不再有內容 map。
- 條目 schema（`tracking-character`、`tracking-event`、`tracking-promise` 等）是 entry 契約，不再與 checkpoint 混用。
- `tracking-state.schema.json` 只剩聚合讀模型一個角色；若不需要，就刪除，不再兩用。

殺掉清單：

- `origin` 信任標記：可信性改由 checkpoint 的 digest 決定。
- checkpoint 裡的 `characters`、`foreshadow`、`timeline` 內容鍵。
- init 舊名 `character_snapshots`、`timeline_events`、`last_chapter`：只留在遷移工具。
- `tracking_views` 的 cache 標籤與「derived_from ledger」的方向。
- 重複的投影路徑：`tracking_project.js` 的 `characterDocument` 併入 accessor 的 materialize。
- 直讀主帳的消費者：`build_writer_prompt.js`、`knowledge_report.js`。
- `trackingViews` 另一套地址邏輯：target 解析改走 accessor。

選項：

- Conservative path：保留主帳為根，只修 schema 與文件。代價是雙源與半切換的消費者永遠留在原地。
- Clean target：一次改成 accessor＋manifest，舊形狀全刪。代價是同時動讀端、寫端與遷移。
- Staged clean path（建議）：0a accessor 與 schema 拆分；0b digest manifest 取代 origin；0c 消費者全部切換；0d 移除舊形狀與遷移工具。每一步都可獨立驗證，且 0a 完成後就不再新增直讀主帳的程式。

第一證據點：拿 demo 書（主帳與條目檔並存的混合狀態），跑新 accessor，斷言正規化結果與現有 `tracking_commit.loadState` 相同；再在暫存副本移除主帳內容鍵，斷言結果仍相同；最後跑 `build_writer_prompt` 與 `knowledge_report`，輸出與切換前相同。

反證條件：若某個消費者真的需要只存在主帳、不存在條目檔的欄位，目標模型就不完整，必須先補 entry 契約而不是保留雙源。若 digest 驗證把作者合法的條目手改一律當成損壞，則需要先定義一個受控的手改寫入路徑。

目前進度（2026-12-17）：Phase 0 完成：checkpoint schema 已拆分（`oh-story/tracking-checkpoint/v1`）、checkpoint 帶條目 digest manifest、舊內容鍵已移除、`knowledge_report`／`build_writer_prompt`／`tracking_project` 已改走條目檔、地址層已讀物件形狀與條目檔，AEL 也已同步 checkpoint／條目檔的模型。Phase 1 的純核心 `sim-core.js` 已落地（觸發排序與固定 ordinal、框架折疊、diff、意圖對照）。Phase 2 的觸發欄位已進 chapter／beat／scene schema（預設空）。Phase 3 的 beat map 契約、意圖 preflight、beat sheet 渲染、觸發紀錄的 ordinal 持久化、`proposal.js adopt`（正文、追蹤交易、提案決策的 journaled 單步）與寫手提示詞的 beat sheet 注入（意圖、禁區、前後框架）已落地；還沒有 Faction／World 的追蹤狀態。

### Phase 1：sim-core

純計算核心獨立成模組，不讀檔、不印字：

```
createFrame(state, point) -> Frame
foldFrame(checkpoint, triggers) -> Frame
resolveTriggerOrder(chapter, scenes, beats) -> [ResolvedTrigger]
applyTrigger(frame, trigger, catalog, seed) -> { frame, resolved }
diffFrames(before, after) -> Diff
matchIntent(diff, intent) -> { matched, missing, extra }
```

`story-sim.js` 只留 CLI 與 catalog 載入；`snapshot.js` 只留 Snapshot 文件；`tracking_commit.js` 只留正規化與落盤；`build_writer_prompt.js` 只留渲染；`proposal.js` 只留決策。

### Phase 2：觸發欄位與唯一順序

三個 JSON 加同一型別，預設空：

- Chapter：`triggers_before[]`、`triggers_after[]`。
- Scene：`triggers_before[]`、`triggers_after[]`。
- Beat：`triggers_after[]`；「between beats」就是前一個 beat 的 after。

`Trigger { id, event_slug, option_slug?, cast_slugs?, enabled? }`。

合成順序只有一條：chapter.before → 依 `scene.order` 的 scene.before → 場景涵蓋的 beats（依章卡順序）→ scene.after → chapter.after。序列可跨章，所以章與序列不能各自 fold；接受觸發時就固化 `ordinal`。序列與章重疊時，以 `Sequence.Scene.order` 為順序權威，章卡 beat 只在場景內排序。

狀態：

```
rollover(N) = end(N-1)          // 章界，永遠相等
entered(N)  = rollover(N) + fold(第 N 章進章觸發)
during(N, p) = fold 至點 p
end(N)      = fold 本章全部觸發
```

持久化的只有觸發日誌與章末檢查點；其餘取點按需物化為可丟棄快取，以 `(revision, chapter, point, seed)` 加 digest 為鍵。卷快照與序列快照是同一條時間線的過濾視圖，不是新的層級。「peak」是對觸發點取張力最大值的查詢，不是新的快照種類。

### Phase 3：beat-map、意圖 diff 與 adopt 交易

- Beat 契約：每個 beat 邊界有 `before` digest、`intent[]`、`after` digest 與 `forbidden[]`。五種意圖沿用既有型別：新祕密／關係／片面知識、揭穿舊的、格差反應或反轉（title change）、觸發世界或卷事件、手動調數據。
- 寫手看到的是人話渲染的 beat sheet，背後是同一個 Frame 與 Diff。
- 寫手輸出 `.story/work/ch-NNN/beat-map.json`：段落範圍與 `declared` 意圖。機械檢查（覆蓋、有序、不重疊、id 存在、kind 合法）是硬閘門；AI 審查比對正文、declared 與模擬框架，findings 寫進既有的 `Review.Document`（`.story/reviews/<id>.json`）。
- 偏差不阻擋，但要填 `deviation_reason` 並存進提案帳本。
- `storyctl.js chapter adopt` 統籌最後一步：前置驗證 → 備份 → 寫正文 → 執行 tracking 交易（觸發、效果、條目檔、章末檢查點）→ 最後才把提案標成 accepted。每步以雜湊記在 journal，中斷後重跑略過已完成步驟。不接受正文先寫、追蹤後補。

不變量：

1. 大綱的觸發是計畫，紀錄的觸發是事實；快照只由事實 fold。
2. 同一條時間線只有一個順序；`ordinal` 寫入即固定，改大綱不改歷史。
3. 寫手看到的 BeatFrame 與驗收用的 Diff 同源。
4. 快照是純投影，不可手改，不回寫大綱或條目檔。
5. 正文不得產生未申報的狀態變化；偏差必須有理由。
6. 機率效果在歷史存已解析值；預覽另存 seed 與期望值。

## Remaining goals

- G1：`story-sim plan apply` 寫出觸發紀錄（point、ordinal、resolved diff），dry-run 不寫，重跑冪等。已完成。
- G2：從章卡與正文草擬 beat map（段落範圍與 declared 意圖），不手寫。已完成。
- G3：faction／world 的活狀態接進卷末體檢與反推設定。已完成。
- G4：adopt 內重跑效果模擬。不做（決定）：重跑會讓 adopt 的結果取決於執行時機與當時的 catalog，而 adopt 已驗證提交效果與觸發紀錄一致。若未來要做，必須先證明同一 seed、同一 catalog 下重跑與預覽逐位元組相同，並把 catalog 版本寫進紀錄。

## Alternatives considered

- 在每個觸發點都存快照：精確但檔數隨 beat 成長，且多數是無人讀的中間態。
- 所有計算都塞進 `story-sim.js`：它已近四千行，且會迫使快照、提示詞與提交互相 import 一個 CLI 腳本。
- 把狀態標記直接寫進正文（隱藏註解）：違反「書內只有章節正文是 Markdown」的資料契約。
- beat-map 只由寫手宣告、不審查：宣告與正文的落差沒有第二個眼睛。
- 意圖 diff 當硬性規格、完全不能偏離：會擋掉比大綱更好的寫法；改為警告加理由。

## Consequences

- Phase 0 範圍蔓延：它很容易變成整個 tracking 重寫；需以「accessor ＋ schema 拆分 ＋ 消費者收斂」為界，其餘另立任務。
- 舊書同時有主帳內容與條目檔；若 accessor 的優先序或遷移不完整，會重演「靜默讀到空值」。
- 章與序列重疊時，順序規則若沒寫進契約，兩個入口會算出不同歷史。
- 意圖 diff 若語意太細，會變成列點式寫作；太粗則失去驗收價值。
- `chapter adopt` 跨越正文、追蹤與提案三個儲存，失敗視窗雖有 journal，仍需冪等測試覆蓋中斷與重跑。
- Faction／World 狀態已補上，story-sim 的 patch 可經 adopt 套用；效果種類仍以 influence 與清單欄位為限。

## Verification

- `pnpm test:scripts`：1074 pass、0 fail。
- `node --test scripts/tests/sim-core.test.mjs scripts/tests/demo-fixture-beat-triggers.test.mjs scripts/tests/tracking-manifest.test.mjs`：32 pass、0 fail。
- `ael check --depth`：0 errors、0 warnings。
- `node scripts/sync-shared-assets.mjs --check`：exit 0。

來源：`packages/knowledge/oh-story/skills/story-long-write/scripts/story-sim.js`、`.../snapshot.js`、`.../tracking_commit.js`、`.../build_writer_prompt.js`、`.../knowledge_report.js`、`packages/knowledge/oh-story/skills/story-proposal/scripts/proposal.js`、`.../targets.js`、`.../references/data/snapshot.schema.json`、`.../chapter-card.schema.json`、`.../sequence.schema.json`、`.ael/system.k`、`.agents/notes/implemented/architecture/2026-12-14-tracking-entry-files.md`、`.agents/notes/implemented/feature/2026-12-12-proposal-ledger.md`。
