# Agent Note: Skill CLI 留在 composition root

Status: implemented

## Problem

每當一個 skill script 被拆到只剩入口時，審查都會再問一次：`parseArgs`／`main` 要不要搬進 `cli.js`？如果不記錄答案，同一個問題會在 `tracking_commit.js`、`author_memory_commit.js`、`proposal.js` 與 `bible.js` 各問一次。

## Decision

CLI 留在該 skill 的入口 script：

- `tracking_commit.js`、`author_memory_commit.js`（兩份）、`proposal.js`、`bible.js` 保留 `parseArgs`／`main`。
- `main` 必須可被 import 並直接呼叫，回傳 exit code，不自行 `process.exit`；測試以 `main([...])` 覆蓋 help、缺參數與未知命令。
- 只有當某個 command 長出自己的狀態機、規則或資料契約時，才把那個 command 抽成 use-case 模組；不搬整個 CLI。

## Alternatives considered

- `cli.js` 加 bin shim：拒絕。它只是把同一段 dispatch 換一個檔案，呼叫鏈多一跳，沒有隱藏新知識。
- 每個 command 一個模組：暫時拒絕。目前 command 多半是參數解析加一次模組呼叫；等到某個 command 有獨立規則再抽。
- 所有 skill 共用一個 CLI runner：拒絕。每個入口的參數與輸出格式不同，共用 runner 會變成設定驅動的框架。

## Risks

- 入口 script 若持續長大，會再變成單體。退出條件：當 `main` 的 dispatch 超過約 200 行，或單一 command 超過約 80 行且含自己的判斷，就把該 command 抽成 use-case。
- CLI 若沒有測試，搬或不搬都無法驗證。現在 `proposal-cli.test.mjs` 與 `bible-cli.test.mjs` 直接測 exit code。

## Verification

```
pnpm test:scripts
# 1224 pass, 0 fail
```

來源：2026-12-18 的 proposal／bible 拆分討論，以及先前的 tracking_commit、author_memory_commit CLI 決策。
