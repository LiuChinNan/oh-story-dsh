# Agent Note: 段落 span 標記與細綱切章

Status: Implemented

相關：`2026-12-19-detailed-outline-pipeline.md`（五人鏈與合併）、`2026-12-19-json-as-hint-layers.md`（硬層／軟層）。

## Problem

正文需要段落級的 beat 與視點映射，且章是細綱的動態切法；現行章卡同時裝計畫、分派與已寫狀態，同一事實有兩個家，重切章節時必然漂移。

## Proposal

已定：

- 段落契約：每段恰好一個最外層 span，包覆整段（`<span x-beat="..." x-pov="...">正文</span>`）；同一 beat 的多段每段重複；span 不跨空行、不巢狀。
- `x-beat` 每段必填，唯一範圍是細綱層級，不是章、卷或全書。
- `x-pov` 每段必填，型別 `core.CharacterRef`。
- 細綱正本是 `Sequence`；beat 在正本內必須正序，並以故事時間分段。時間分段用既有 `TimeSpan`（`from`、`to`、`qualifier`），不發明 `N +30 day` 新語法。
- 正文的話語順序自由，倒敘合法；驗證器只驗映射完備，不驗順序。
- 章是細綱的動態切法，切點表把 beat 分到章；重切時「搬移段落」與「改寫正文」是兩個動作，分開留 journal。
- `sections.cast` 由 storyboard 各場 `present_ids` 按場序去重自動填；`x-pov` 必須是 cast 的子集；人工 review 只處理例外（場外聲音、回憶角色），補了要寫理由。
- 方向 B：刪除章卡；切點表只留結構（切點、beat 集合、正文路徑、`status`），已寫內容事實（字數 `md5`、成人記錄）落 tracking。成人記錄是章記錄的 `intimate` attribute，不是新容器。

2026-12-19「照建議」定下的細節：

- 倒敘：章內可重排；跨章引用要顯式標記 `x-flashback="<主章 cut_id>"`，允許重複引用但進度只算一次。
- beat 兩層：`Sequence.beats[]` 平坦清單，子 beat 用獨立 id 加 `parent_id`，不巢狀；子 beat 不得改母 beat 的 `declared`／`forbidden`，可以整批抽換而不動母 id。
- `x-beat` 指 leaf（有子寫子，沒有才寫母），驗證器用 ancestry 解析。
- 切點以母 beat 為單位，子 beat 跟著母跑。
- `x-pov` 每段必填；cast 由分鏡 `present_ids` 投影，`x-pov` 必須是子集，例外人工 review 並寫理由。
- 切點表只帶 `revision`；`md5` 只存在提案帳，避免兩份摘要漂移。
- 成人記錄：tracking 章記錄的 `intimate` attribute。

2026-12-19 切點表四題定案：

- `status` 放切點表，值域 `draft`／`approved`／`rejected`；不設 `written`，已寫由 tracking 推得並與切點表對帳。tracking 繼承切點的 status，不另存一份。
- beat 與 cut 共用同一個 `Status` 片段（`draft`／`approved`／`rejected`），不各自定義 enum。
- 正文路徑是 `cut_id` 目錄（例如 `chapters/cut-001/`），顯示名放切點表或 metadata，不進檔名。
- 覆蓋缺口在草稿期寬容（未分派的 beat 列警告）；章號任何時候連續；某章 `approved` 前必須關閉它宣稱範圍的缺口。
- `cut_id` 是 slug，鑄造一次、永不重用；加 pattern 與唯一性檢查。
- 規劃細綱與把細綱寫成正文概念上是兩個 skill，但目前同屬 `story-long-write`；先不動，只把切點表歸規劃側、span 契約歸寫作側。

## Alternatives considered

- 方案 A：保留薄章卡，只留切點與已寫狀態。改動小，但仍是第二個家。
- 方案 C：完全不要章的概念。正文檔、字數、審查沒有落點，不採。
- 行內 `<p>`：會讓段落變成 HTML block，失去 Markdown 語意，已否決。

## Risks

- 爆炸半徑大：chapter-card 相關 tracked 檔 36 個，含十幾個測試檔與 migration-map。
- 重切即重寫會丟掉已驗收正文；沒有搬移／改寫分離就無法用 MD5 checkpoint 對帳。
- 若章記錄與切點表再各存一份，會重複現在的雙源問題。
- span 是行內 HTML，渲染器可能丟掉未知屬性；它服務機器與 AI，不服務讀者。

## Open questions

1. 已寫狀態（字數、`md5`、`status`、成人記錄）放切點表同一個檔，還是 tracking？
2. 若刪章卡，`beat-map` 的段落契約掛在切點（每章一份）還是細綱（整卷一份）？
3. 章號重切後會變，正文檔名用穩定 id 還是流水章號？

## Verification

- 第一個證明點：第 8 章 fixture，只加段落 span，驗映射完備與 cast 合法；不動切點表。
- 每批 slice 都要相關測試與 `ael check --strict --depth` 綠燈，並在提交說明引用清單。
