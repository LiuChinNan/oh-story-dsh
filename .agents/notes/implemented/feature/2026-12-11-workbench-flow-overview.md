# Agent Note: 工作台總覽接上故事流程

Status: Implemented

## Problem

`story-flow.ts` 已有宣告式步驟 registry，但工作台完全沒有接它：作者看不到目前進度、下一步或哪些步驟被停用，UI 也沒有任何 preset 概念。`story-flow` 本身是既有流程的整合：開書層對應 `novel-studio/studio/setup_flow.py` 的六步 `STEPS`（開書訪談、故事核心、全書大綱、第一卷卷綱、前 10 章章綱、初始設定），章節五動作對應 `studio/pipeline.py` 的 `STEPS` 與 `full`／`fast`／`turbo` 三個 profile（card、write、goal、deslop、style、review、tick、revise、apply、accept 壓縮而成），卷末體檢、設定反推與下一卷則來自 `story-long-write` 的 flow 文件。前端若自己判斷流程，就會變成第二套真相。

## Decision

- 新增 `packages/dsh-plugin/src/client/story-flow-state.ts`：唯一把 workspace 檔名與 Tracking JSON 轉成 `FlowProjectState` 的 adapter。只讀檔名，不讀正文；`_tracking-state.json` 只取 `last_chapter`、`context.position.volume`、`volume_start_chapter`。磁碟證明不了的步驟（去 AI 味、審查、修訂、卷末體檢、設定反推、下一卷、完結）由作者的明確勾選補上，勾選存在 browser storage，不寫進專案。
- 版面以 `FlowLayout` 介面合併兩個 repo：Oh Story 的 `settings/`、`outline/`、`chapters/`、`tracking/`（含全部舊中文拼寫），與 novel-studio 的 `bible/`、`outline/`、`manuscript/`、`tracking/`。書根偵測、章節／卷綱檔名解析、設定群組都走同一張 layout 表；`flowLayoutForBook` 依 `book.json`、`bible/`、`manuscript/`、`.studio/` 判斷。
- 新增 `packages/dsh-plugin/src/client/story-flow-preset.ts`：preset 是資料。`full`／`fast`／`turbo` 對照 novel-studio 的 pipeline profile，投影到五個章節動作（fast 停用去 AI 味；turbo 只留寫作，章節保持開啟）；`custom` 是作者自己的停用集合。step key 對照表直接由 `STORY_FLOW_STEPS` 衍生，action 到 Chat prompt 的對照也集中在這裡。
- 新增 `packages/dsh-plugin/src/client/story-overview.tsx`：只讀 `nextStep`、`tierProgress`、`validateFlowState` 與 registry，不認識個別步驟。三個層級卡、下一步 CTA（走原生 Chat）、步驟清單、preset 選擇器、短篇邊界說明。
- `index.tsx` 新增 `storyView`（overview／files）Session 狀態與側欄「總覽」入口；`workbench-layout.ts` 宣告 `STORY_VIEWS`。總覽用既有的 `/api/oh-story/workspace` 與 `/file` 讀取，不新增 endpoint，也不建資料庫。
- 新文案用繁體中文，與 `story-flow.ts` 的既有標籤一致；工作台其餘舊文案仍是簡體，這次不改動。

## Alternatives considered

- UI 自己維護流程狀態：每個步驟一個 if 分支，新增步驟要改多處，與 registry 漂移。
- 把勾選寫回專案檔：會變成第二套進度帳本，違反「創作檔案是權威、沒有 sidecar database」的邊界。
- 只顯示檔案樹、不做狀態推導：作者仍不知道下一步，總覽沒有價值。
- preset 自創一套 `standard`／`minimal`：與 novel-studio 的 `full`／`fast`／`turbo` 對不上，跨專案心智模型不一致。

## Consequences

- 新增步驟只改 registry，總覽自動跟上。
- 兩個 repo 的專案共用一個總覽：Oh Story 書與 novel-studio 書都由同一份 `FlowLayout` 讀取；進度來源也按版面分流，Oh Story 讀 `_tracking-state.json` 的 `last_chapter`，novel-studio 讀 `.studio/pipeline/current.json` 的 `done_chapters`（已定稿章節清單，不是高水位）。
- 檔案啟發式有極限：卷綱一次只排一卷，章節大綱數以 Tracking 的 `volume_start_chapter` 起算並以引擎上限封頂；無法證明時寧可顯示未完成，不假裝完成。
- 停用「採用」時章節保持開啟，這是 registry 既有決定，turbo preset 會遇到。
- 之後若 skill 的輸出全面改為 JSON，只需替換 `story-flow-state.ts` 的讀取層，UI 與 registry 不動。

## Verification

- `pnpm --filter @oh-story/dsh exec vitest run tests/story-flow-preset.test.ts tests/story-flow-state.test.ts tests/story-overview.test.tsx`：33 項通過（含 novel-studio 版面）。
- `pnpm --filter @oh-story/dsh typecheck`、`pnpm lint`、`pnpm assets:check`、`pnpm dsh:boundary`、`pnpm build:dsh-plugin`：通過。
- 套件測試 258 項通過；唯一失敗是 `.gitignore` 忽略的舊 `lib/` 生成物裡的 node:test 檔，與本次改動無關。

來源：本次工作區變更（尚未 commit）。
