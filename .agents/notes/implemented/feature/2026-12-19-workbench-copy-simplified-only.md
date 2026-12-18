# Agent Note: 工作台界面文案只用一種寫法（簡體）

Status: Implemented

## Problem

同一個工作台面板裡並存兩種寫法。`story-overview.tsx`、`story-flow-preset.ts` 與 `story-flow.ts` 的步驟標籤用繁體（「工作台總覽」「流程預設」「渦輪」「開書訪談」「卷末體檢」），而同一面板的其餘文案用簡體（「显示的页卡」「小说」「状态追踪」），错误訊息與模型可見文字（`native-hooks.ts`、`skill-provider.ts`、`workspace-data.ts`）也是簡體，README 三份與 `DESIGN.md` 同樣以簡體為主。作者的實際成本是：螢幕上的詞與文件裡的詞對不上，复制错误訊息去查文件或貼回對話會出現兩種拼法，同一功能在截圖與說明文裡名字不同。

這是 2026-12-11 留下的決定，當時的筆記（`.agents/notes/implemented/feature/2026-12-11-workbench-flow-overview.md` 第 16 行）寫著「新文案用繁體中文，與 `story-flow.ts` 的既有標籤一致；工作台其餘舊文案仍是簡體，這次不改動」。本筆記反轉那一条決定；舊筆記保留原文，不在原地改寫。

## Decision

製作人 2026-12-19 裁定：作者可見的界面文案一律用簡體中文，與 README、`DESIGN.md`、`native-hooks.ts`、`skill-provider.ts`、`welcome-guide.tsx` 的既有寫法一致。轉換只換異體字，不改措辭、不改概念名、不順手重排。

範圍是「作者看得到的字串」，按渲染路徑認定，不按檔案位置認定：

- `packages/dsh-plugin/src/story-flow.ts`：15 條 `STORY_FLOW_STEPS` 的 `label`、`CHAPTER_ACTIONS` 的動作名，以及 `validateFlowState()` 的錯誤文字（它們經 `story-overview.tsx` 的「状态需要核对」警示區直接渲染，容易漏）。
- `packages/dsh-plugin/src/client/story-overview.tsx`：全部標籤、狀態文字、按鈕與 `aria-label`。
- `packages/dsh-plugin/src/client/story-flow-preset.ts`：preset 的 `label` 與 `description`（`STEP_PROMPTS` 送進 Chat 的提示已經是簡體，不動）。
- `packages/dsh-plugin/src/client/index.tsx`：页卡標籤「总览」、編輯器標題回顯、追蹤解析失败的提示。
- `packages/dsh-plugin/src/client/workbench-settings-panel.tsx`：同一段說明文字裡還有一句旧工作台詞（「不影响 Skills 或制作任务」）。「制作任务」屬於已移除的製作流程（見 `.agents/notes/implemented/architecture/2026-12-10-oh-story-only-plugin.md`），現改為「不影响 Skills 或写作流程」，說的是這個產品實際會繼續跑的兩件事。

明確不轉，因為它們是資料而不是文案：

- `packages/dsh-plugin/src/creative-paths.ts` 的書內目錄與檔名雙拼別名表（`["outline", "大纲", "大綱"]`、`["tracking", "追踪", "追蹤"]`、`["設定.md"]`）。
- `packages/dsh-plugin/src/client/story-flow-state.ts` 的 `卷綱_第…卷.md`、`細綱_…` 檔名正則。

理由：書內檔案可能按 `.agents/notes/implemented/architecture/2026-12-04-english-story-layout.md` 的 `spec_language: zh-TW` 產生，或由作者手拼，兩種拼法都要繼續匹配。界面語言與一本书的內容語言是兩件事，後者仍由該書 `.story/config.json` 決定，本次不動。

程式註解不是界面文案，維持原樣。

## Alternatives considered

- 統一為繁體（與倉庫文件紀律一致）：文件與界面同語言，但要連 README、三份外語 README、`native-hooks.ts` 的拒絕原因、skill 提示詞一起轉，牽動最多測試；製作人選擇讓界面跟著作者實際讀到的文件走。
- 只在 `DESIGN.md` 記成公認例外（例如「標籤用繁體、系統錯誤用簡體」）：不動字串、零風險，但作者看到的缺陷留下來，之後每次新增文案都要再決一次。
- 依面板分語言：同一屏還是兩種寫法，最差。

## Consequences

- 新增防漂 verifier：`scripts/tests/ui-copy-script-consistency.test.mjs`。它讀 `packages/dsh-plugin/src/**`，在註解與正規式之外，任何繁體異體字都失敗，並直接給出該寫的簡體字。`creative-paths.ts` 的別名行按行形排除；`story-flow-state.ts` 的兩條拼法由該檔另一條斷言守住（兩種拼法都不得消失）。它由 `pnpm test:scripts` 自動納入。
- 之後新增界面文案按簡體寫。要匹配書內檔案的繁體拼法，放別名表或正則，不放界面文案。
- 綁字串的測試斷言同步轉簡體：`tests/story-overview.test.tsx`、`tests/story-flow.test.ts`、`tests/workbench-settings.test.tsx`。這表示這些測試確實綁住作者可見文字；将来若做 i18n，字串要進 message catalog，本決定到時重新評估。
- 本輪把「界面文案要不要測試綁住」變成事實上的規則：沒有斷言的說明文字就是下一個漂移點（那句「制作任务」正是因為沒有綁定才留到今天）。

## Verification

- red→green：先把斷言轉簡體跑 `pnpm --filter @oh-story/dsh test` → exit 1（`Test Files 2 failed | 30 passed`、`Tests 7 failed | 297 passed`，失敗都是源碼仍繁體）；轉完源碼同一指令 exit 0，`Test Files 32 passed (32)`、`Tests 304 passed (304)`。
- `node --test scripts/tests/ui-copy-script-consistency.test.mjs`：對未改的源碼失敗，點名 `index.tsx`（955／1027／1089）、`story-flow-preset.ts`、`story-overview.tsx`、`story-flow.ts` 的 label 與 `validateFlowState()`（494-552）；改完後 3 項全過。
- 「不影响 Skills 或写作流程」這條先 red（斷言要求新句、源碼仍是「制作任务」）再 green：`pnpm exec vitest run tests/workbench-settings.test.tsx` 10 passed。
- 全鏈：`pnpm verify`（lint、typecheck、`assets:check`、`assets:check:shared`、`dsh:boundary`、`test:scripts`、`test:unit`、build、`test:ael`）與 `ael check --strict --depth` 見本次 commit 說明。

來源：本次工作區變更，與 `scripts/tests/ui-copy-script-consistency.test.mjs` 同一提交；前序同輪提交 1eeae9d、3b28a54、ed96ebd。
