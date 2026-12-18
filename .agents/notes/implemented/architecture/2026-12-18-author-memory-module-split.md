# Agent Note: author_memory_commit 的 module 拆分

Status: implemented

## Problem

`packages/knowledge/oh-story/skills/story-long-write/scripts/author_memory_commit.js` 有 1970 行、105 個 function、2 個 class，檔內分成 Stores、Validation、Routing、Transactions 四段。它在 `story-long-write` 與 `story-short-write` 各有一份刻意副本，兩份必須逐字相同。第一次量測顯示 `Store` 的 closure 是 48 個 function，會把 Validation 與 rendering 一起拖走，所以 Stores 不是乾淨的第一刀。

## Decision

依依賴順序拆，每一刀都同時套用到兩份副本並比對 md5：

- `author-memory-contract.js`：29 個常數與 `AuthorMemoryError`。
- `author-memory-utils.js`：原子寫入、JSON 讀寫、shape 檢查與 `requireCondition`／`requireKnownKeys`。
- `author-memory-model.js`：normalize、validate、render 與檔案 predicate。
- `author-memory-stores.js`：project／book store 解析、`Store` 讀寫面與 workspace 判斷。
- `author-memory-routing.js`：scope／operation／transaction 的 store 路由。
- `author-memory-transactions.js`：normalize、apply、衝突解除、seal。
- `author-memory-views`：render、query 合併與 byte budget。

`author_memory_commit.js` 只留 commands 與 CLI。

2026-12-18 修正：七個支援模組改為 shared 單一來源（`shared/scripts/author-memory-*.js`），`shared/manifest.json` 的 consumer 是 `story-long-write` 與 `story-short-write`，build 時安裝回兩個 skill。只有兩份 `author_memory_commit.js` 主檔維持刻意副本，以保留各自演化；`AGENTS.md` 的例外因此只套用在主檔。

CLI 決策：`parseCliArgs` 與 `main` 留在 `author_memory_commit.js`。它們的工作是解析參數、呼叫 command 與輸出；再拆一層 `cli.js` 只會得到 pass-through。若單一 command 長出自己的狀態機或規則，再抽那個 command 成 use-case 模組，而不是搬整個入口。

## Alternatives considered

- 把兩份副本合併成 shared 單一來源：拒絕。`AGENTS.md` 明定 author memory 由 long／short write 各自擁有，兩份副本是刻意的。
- 先拆 Stores：拒絕。第一次量測的 closure 是 48 個 function，會把 model 與 rendering 一起拖走；先拆 contract／utils／model 後，Stores 的 closure 才縮到 16 個 store 函式。
- 保留單一檔案：拒絕。1970 行的四段共用同一個錯誤型別與可變狀態，任何修改都要在兩份副本重做。

## Consequences

- 兩份 `author_memory_commit.js` 從 1970 行降到 574 行；主檔與每個模組的 md5 在兩邊都相同。
- 每個模組在兩個 skill 各有一份，總檔案數增加；這是刻意副本的直接代價，由 md5 比對與測試看守。
- `_softWarnings` 這類跨段可變狀態在拆分時被收緊成存取器，不再讓主檔直接重設子模組的區域變數。

## Verification

```
pnpm test:scripts
# 1185 pass, 0 fail
pnpm lint
# exit 0
ael check --strict --depth
# 0 errors, 0 warnings
```

來源：2026-12-18 的 author_memory_commit 拆分討論。
