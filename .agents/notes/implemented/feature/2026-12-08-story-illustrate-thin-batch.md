# Agent Note: 用薄殼 story-illustrate 補上出圖，不移植 short-drama-produce

Status: Implemented

## Problem

`story-image-prompts`（[移植筆記](../feature/2026-12-08-story-image-prompts-port.md)）只交提示詞，作者拿到 16 條 `IMG-` 之後要自己一條一條貼進生圖工具。短劇管線裡這一段由 `short-drama-produce` 負責，但它不是出圖工具，是**扣費執行層**：`prepare` 建任務單並預覽 → 作者確認 → `confirm` 寫入確認碼（綁定條目段落、參考檔與參數，任一处改動即失效）→ `run` → `collect`；背後是 `production_tool.py`、`provider_adapters.py`、`short-drama.json`（全庫 23 處引用）、`剧集/<EP>/制作成果/` 產物樹，外掛側還有 `drama-adapters.ts` 的 adapter 清單與環境變數預檢，以及 DSH 的 `oh_story_production` 任務登記。

oh-story 沒有這些：沒有 `制作成果/`、沒有 adapter 設定檔、沒有 job 台賬、沒有 `short-drama.json`。整包搬進來等於為「批次出圖」複製一整套扣費協議與產物樹。

## Decision

新增 `packages/knowledge/oh-story/skills/story-illustrate/`，只做「把定稿提示詞變成圖片檔」這一件事。

- **只用宿主可見的生圖能力**：Codex 的 `image_gen`、Antigravity 的 `generate_image` 之類；沒有就停下並用白話說明，**不擅自切付費 API**。作者明確要求走 API 時，照 `story-cover/references/api-fallback.md` 的變數與命令執行。
- **確認門檻保留，協議不搬**：一次列出本批條數、每條用途與存檔路徑，等作者明確答覆（「跑」「開始」算，「好」「繼續」不算）才逐條呼叫；不建 job JSON、不發確認碼、不做斷點續跑。清單由 `scripts/list-pending.js` 確定性算出。
- **產物落點**：`{書名}/illustrations/`（舊名 `插画/`、`插圖/`，寫入只寫英文名），檔名 `IMG-<編號>_v<N>.png` 加同名 `.prompt.txt`（實際送出的正文），版本只增不覆蓋；目錄本身就是台賬。
- **邊界**：不寫或改提示詞（回 `story-image-prompts`）、不改視覺設定（回 `story-assets`）、不碰封面（`story-cover`）、不建索引檔。

## Alternatives considered

- **整包移植 `short-drama-produce`**：換來斷點續跑與確認碼防重複扣費，代價是 adapter 協議、產物樹、`short-drama.json`、外掛 adapter 模組與 `oh_story_production` 登記一起搬；oh-story 沒有任何一項前置。
- **併進 `story-image-prompts`**：該技能現在的完成標準是「交出可複製提示詞，不呼叫模型、不寫圖片檔」。併進去會讓同一技能既寫字又花錢，完成標準與失敗模式都變模糊。
- **只做待跑清單、不呼叫模型**：最保守，但作者仍要逐條手動貼，批次價值等於零。

## Risks

- **沒有斷點續跑與防重複扣費**：跑到一半中斷只回報進度，重跑就是新版本號。作者若用付費 API 且中途失敗，可能重複付費；已在文件寫明「中斷即止、不自動續跑」。
- **沒有扣費流水**：只有圖片檔與 `.prompt.txt`，沒有金額紀錄。要對帳得靠生圖服務自己的後台。
- **`illustrations/` 是新增的結構目錄**：`creative-paths.ts`、`file-activity.ts`、`artifact-layout.md`（含 story-setup 鏡像）四處同步；漏一處工作台就看不到新目錄。
- **第八份 `layout.js` 副本**：目錄契約改動時八份要一起改。
- **既有缺口未補**：`artifact-layout.md` 的書目錄樹本來就沒有 `封面/`（`story-cover` 一直在用），這次只補 `illustrations/`，沒有順手改無關段落。

## Verification

- `pnpm test:illustrate` 5 項全過：列出條目與下一版路徑、已有圖時版本遞增、認舊名 `插画/`、忽略非 IMG 檔、檔案讀不到時回報而不拋錯。
- `npx tsx scripts/check-oh-story-index.ts`：0.13.0、17 skills、7 roles、`agents_version` 47。
- `pnpm verify` 退出 0。

來源：本次提交。
