# build-kit grill flow

build-* skill 共用的問答程序：把作者的 prompt 變成結構化答案，再變成提案候選。讀者是一個照 persona 卡上工的 builder；本檔只寫流程，craft 一律來自 persona 卡。

## 硬規則

- 先條件後問題：問之前先講清楚「現在要填哪個物件、為什麼此刻需要它」。每個問題都要能單獨回答。
- 一批一主題：一輪問同一個部門的相鄰問題，不跨部門混問。每輪最多六題，超過就分輪。
- 未答不算已答：任何一條 guide 路徑沒有作者答案，就回 `run_status: needs_input` 並把該路徑列入 `questions`；不猜、不代答、不預設。
- 形狀與故事分開：缺答案不報錯；缺條目（glossary 沒有該完整路徑）才報「未審查」並停。
- 部門卡缺席即停：persona-map 該部門的 `card` 檔案不存在（`status: planned`）時，該段整段回報 blocked 並列出缺卡名；不得由 builder 自由發揮 persona。
- 身分不由人答：`identity` 層路徑由 `x-tag.js` mint，問題池裡不出現。
- canon 一律經提案：`classify-change.mjs` 判 `proposal_required: true` 就寫 `story-proposal` 候選，`run_status: pending_accept`；作者接受才落盤。

## 一輪的形狀

1. 宣布部門：讀 persona-map，找出本段物件的主責部門與卡；卡是 `planned` 就停，列出缺卡。
2. 讀卡：照 novel-council §11 的協議只讀這一張卡；工具名映射照其清單機械執行。
3. 列問題池：key-tree walker 對本段輸出的 guide 路徑，依 glossary 的 `zh` 與 `examples` 擬稿；作者可直接改擬稿。
4. 問答：一批一主題；答案逐條回填到鍵值，引用完整鍵路徑。
5. 收束：把填好的物件組成候選 JSON；有 canon 影響就過 `classify-change.mjs`；輸出 `build-*-output`（`status`、`summary`、`proposal_id`、`questions`、`artifacts`）。

## 批次（build-ensemble）專用

- 先結構後成員：家幾人、幾代、兄弟姐妹、誰與誰有不可替代的線，先答結構再逐成員。
- 一份多 item 提案：每個 item 的 target 是邏輯身分（`character:x`、`faction:y`、`relation:z`），作者逐項接受或否決。
- 成員去重：x-tag 用 `mintUniqueXTag`，重名不重 tag；同一概念在不同成員用同一個鍵名（glossary 一致性）。
