---
name: story-proposal
version: 1.0.0
description: "候選提案帳本。AI 只寫提案，作者可全部接受、部分接受或否決；被否決的提案永久保留，下次生成前注入避免重提。目標是邏輯身分（character:林晚、outline.volume:2、chapter:12），不是檔案路徑。觸發方式：/story-proposal、建立提案、接受提案、部分接受、否決提案、看否決紀錄。"
metadata: {"openclaw":{"source":"https://github.com/zenstory-ai/oh-story-claudecode"}}
---

<!-- story-io-contract begin -->
## JSON 輸入與輸出契約

1. 先把作者的需求整理成 `story-proposal-input` JSON（schema 在 `references/data/story-proposal-input.schema.json`）。
2. 缺欄位、型別不對，或值不在 enum 裡時，逐項問作者；不要猜，也不要先做再補。
3. 用 `json-schema.js` 驗證輸入；不通過就停，回報缺什麼。
4. 完成後只輸出 `story-proposal-output` JSON（schema 在 `references/data/story-proposal-output.schema.json`）；需要更多資訊時用 `run_status: needs_input` 並列 `questions`。
5. 會改到書的結果（正文或任何 schema state）先寫成 `story-proposal` 提案，`output.proposal_id` 指向它，`run_status: pending_accept`；只有作者 accept（全部或部分）後才套用，reject 的理由永久保留。state 變更至少包含：角色成長、死亡、轉學或遠行；派閥被消滅或合併；場景或道具被永久破壞或換持有者；秘密被公開或新增知情者。
6. 不要自己逐字判斷是否改到書：先跑 `node scripts/classify-change.mjs --input <change.json>`，`proposal_required: true` 就一定走提案。
7. 純查詢或分析（不改書）可以直接輸出，不必提案。
<!-- story-io-contract end -->
# story-proposal：候選提案帳本

AI 的草稿一律先進提案，不直接覆寫書稿。作者決定接受或否決；否決的理由與原文留下來，下一次生成前先讀。

這是純 skill 與 CLI 的能力，沒有專屬 UI。狀態都在書裡的 `.story/proposals/`，任何能讀檔的介面都可以顯示它。

## 硬規則

- Target 是邏輯身分 `kind:id`，不是路徑。路徑由 `scripts/layout.js` 解析，所以舊目錄名與 `spec_file_names` 不影響身分。
- 接受是唯一把提案寫進正式檔的入口。
- 任何 AI 草擬、會被 git 永久化的書內產物（新增的 JSON、正文 Markdown、設定與大綱草稿）都適用：先提案，作者接受才落盤；不是只有修改既有文件才要走提案。
- `tracking/_tracking-state.json` 是追蹤 checkpoint（位置、修訂、帳簿與條目 manifest），只有 `tracking_commit.js` 能寫；活狀態在 `tracking/characters|factions|world|foreshadow|timeline/` 的條目檔。`tracking.*` target 一律拒絕由本 skill 套用。
- 目標在提案建立後被改過（雜湊不符）就衝突，不覆寫，要求重新提案。
- 被否決的提案不刪除。相同 target 加相同內容指紋不得重提；改寫到相似度超過 0.8 的近似重提預設也拒絕，作者可在 item 附 `override_reason` 明示要看改寫版，理由會記進提案。
- 外部產物（封面、EPUB、插圖、整書骨架）只記決策，不代做。

## 五個章節動作就是節點

對齊 `story-long-write` 的章節順序，每個動作是一個 node：

- `volume.chapter.write`：寫候選稿。
- `volume.chapter.deslop`：去 AI 味後的版本。
- `volume.chapter.review`：審查意見；每個 finding 是同一提案的子 item（`item_type: "finding"`）。
- `volume.chapter.revise`：依意見修訂。
- `volume.chapter.adopt`：定稿。接受這個提案等於採用。

正文要部分接受時，一個段落一個 item：`section` 用 `p<N>`（1 起算，段落是空行之間的區塊）。`op` 支援 `replace`、`delete`，以及 `append`（在 pN 之後插入，p0 是最前面）。同一個提案裡同一段落位置不得重複；同一章不能同時有整檔 item 與段落 item。

正文的裁決單位是拍：`b<beat>` 是父 item，`p<N>` 是它的段落子項（`parent_item_id` 指向拍）。作者只對拍表態；接受一個拍會帶入它所有待決段落，否決一個拍會連同段落一起否決。拍本身不寫檔，正文由段落承擔。

拍的狀態由大綱的 `declared` intents 提供，AI 不能改它。接受時會檢查接受集合的依賴：目前 `knowledge-reveal` 要求同一路徑已由更早接受的 `knowledge-create` 或 `state-set` 建立。接不上時工具拒絕並列出斷點；作者可用 `--override <理由>` 裁決，理由會記在該拍的 `override`。

其他節點（開書、設定、卷綱、卷末體檢、反推設定、下一卷、收尾）見 [references/target-registry.md](references/target-registry.md)。

## 工作流程

1. 建立提案：`node {skill 根}/scripts/proposal.js create --book {書} --input {提案.json}`。輸入至少要 `node` 與 `items`；每個 item 有 `item_id`、`target`、`op`、`after`。可選 `schema_version: 2`；帶了但版本不符會被拒絕。完整格式見 [references/data/proposal.schema.json](references/data/proposal.schema.json)。
2. 作者看提案：`list`、`show`。
3. 全部接受：`accept --book {書} --id {id} --all`。
4. 部分接受：`accept --book {書} --id {id} --items i1,i3 --reason "其餘退回的理由"`。未選的 item 轉為 rejected。
4a. 採用並提交追蹤：`adopt --book {書} --id {id} --input {追蹤交易.json} [--deviation "理由"] [--items i1]`。它寫入 chapter 提案的正文、呼叫 story-long-write 的 `tracking_commit.js` 提交該章交易，最後才把提案標成 accepted。journal 在 `.story/work/adopt/{id}.json`，中斷後重跑會略過已完成步驟。採用前會用正文 span 與正本 beats 驗證宣告意圖；意圖與交易路徑不符時要給 `--deviation` 理由。
5. 全部否決：`reject --book {書} --id {id} --reason "理由"`。
6. 下一次 draft 前：`context --book {書} --node {node}` 或 `--target {kind:id}`，把輸出貼進提示詞的「已否決提案（不要重提）」區塊。
7. 看某個 target 的段落狀態：`pool --book {書} --target {kind:id}`，每個 section 有 candidates、accepted_pool 與 current。`views` 列追蹤位址時，角色若有 `tracking/characters/{角色}.json` 會優先讀它，沒有才從主帳投影。
8. 物化：`materialize --book {書} --target {kind:id} --apply`，把 accepted_pool 寫成該 kind 的 JSON 文件。
9. 節點被否決後要重試：`retry --book {書} --node {node} --reason "新方向"`，取得上次被否決的項目與理由，連同新方向貼進下一次生成。`retry` 不改帳本，下一次 `create` 會自動記成下一個 attempt。
10. 追蹤生活狀態的遷移輔助：`node {skill 根}/scripts/tracking_project.js project --book {書} --target tracking-character-state:{角色}` 或 `--all`（可加 `--apply`、`--force`、`--strict`），從追蹤主帳投影單一角色到 `tracking/characters/{角色}.json`，用 `tracking-character` schema 驗證；預設乾跑，主帳不動，重跑冪等。
11. 記候選／接受／否決帳本：帳本是**獨立文件**，一個帳本一個檔案，放在 `.story/reviews/<kind>/<id>.json`；設定文件（`world`、`scene-plan`、`faction`、角色文件）只在 `sections.review_id` 放 `review:<id>` 指向它，不把帳本嵌進自己。先建立：`node {skill 根}/scripts/review.js create --review .story/reviews/{id}.json --id {id} --subject {kind}:{id}`（檔案已存在時拒絕，不覆寫既有決定）。作者原話用 `review.js append --to raw-input`；AI 提候選用 `--to candidate`，並以 `from_raw_input_ids` 指回原話。作者表態後用 `review.js decide --candidate {候選 id} --id {決定 id} --decision accept|reject [--reason "理由"]`；候選留在原處，一個候選最多一個決定。生成前用 `review.js context` 取回原話與否決記憶，寫入前用 `review.js check` 驗證，讀模型用 `review.js pool`（每個 target 的候選、已接受池與 current），投影用 `review.js project`（把帳本投影成一份文件，可帶 `--base` 保留尚未入帳的段落）。只追加；已接受的條目只有作者能改或撤回。

## CLI

```text
node proposal.js create  --book <dir> --input <提案.json>
node proposal.js list    --book <dir> [--node <node>] [--target <kind:id>] [--status <status>] [--json]
node proposal.js show    --book <dir> --id <id> [--json]
node proposal.js accept  --book <dir> --id <id> [--all | --items i1,i2 --reason <text>]
node proposal.js adopt   --book <dir> --id <id> --input <追蹤交易.json> [--deviation <text>] [--items i1]
node proposal.js reject  --book <dir> --id <id> --reason <text>
node proposal.js context --book <dir> [--node <node>] [--target <kind:id>] [--limit N]
node proposal.js pool    --book <dir> --target <kind:id> [--json]
node proposal.js views   --book <dir> [--type <tracking-kind>] [--json]
node proposal.js materialize --book <dir> --target <kind:id> [--apply] [--json]
node proposal.js nodes   --book <dir> [--json]
node proposal.js retry   --book <dir> --node <node> --reason <text> [--json]
node tracking_project.js project --book <dir> --target tracking-character-state:<name> [--apply] [--force] [--json]
node review.js create --review .story/reviews/<kind>/<id>.json --id <id> --subject <kind>:<id> [--json]
node review.js append --review .story/reviews/<kind>/<id>.json --item <條目.json> --to candidate|accepted|rejected [--reason <text>] [--json]
node review.js list   --review .story/reviews/<kind>/<id>.json [--json]
```

退出碼：0 成功；1 無效、衝突或找不到；2 用法錯誤。

`--json` 的輸出是 `{ "schema": "story-proposal/v1", ... }` 封套：`create`／`accept`／`reject` 帶 `proposal`，`list` 帶 `proposals`，`show` 帶 `proposal`，`context` 帶 `context`，`nodes` 帶 `nodes`，`retry` 帶 `retry`。輸入與輸出都經 `scripts/json-schema.js` 對 `references/data/*.schema.json` 驗證；失敗即非零退出，不寫檔。持久化欄位用 snake_case（`schema_version`、`item_id`、`before_md5`），與 `tracking/_tracking-state.json` 一致。

## 檔案

- `.story/proposals/pending/<id>.json`：待決、或部分接受後仍有 item 待決。
- `.story/proposals/accepted/<id>.json`：全部接受。
- `.story/proposals/rejected/<id>.json`：全部否決。
- `.story/work/proposal-backup/<時間>/`：套用前的原檔備份。
