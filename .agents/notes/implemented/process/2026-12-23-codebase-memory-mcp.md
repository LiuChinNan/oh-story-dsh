# Agent Note: 導入 codebase-memory-mcp 程式碼知識圖譜

Status: implemented

## Problem

本 repo 有 2400 多個版本化檔案，結構性問題（誰呼叫誰、改動影響哪些符號、模組如何分層）每次都要靠 grep 加多次讀檔重建，重複消耗 context，也容易漏掉間接呼叫者。

## Decision

安裝 `codebase-memory-mcp`（MCP 伺服器，本地知識圖譜），並在 OpenCode 全域設定註冊：`~/.config/opencode/opencode.json` 的 MCP 伺服器、`~/.config/opencode/AGENTS.md` 的使用說明、`skills/codebase-memory/`、三個唯讀 agent（scout、verify、auditor）與 `plugins/cbm-augment.ts`。專案 `AGENTS.md` 的共用紀律新增一條：結構查詢先用圖譜工具，引用檔案前先 `check_index_coverage`，覆蓋不足時直接讀取回報範圍。

## Alternatives considered

- 只靠 grep 與 Joern CPG：Joern 適合 security 與 key evidence 掃描，但不提供 per-symbol 的呼叫鏈、路由、跨服務關聯與增量索引。
- 只在子代理使用：子代理不繼承 MCP 存取，仍須由父代理查詢並把證據寫進任務內容，因此規則寫在專案 AGENTS.md。

## Consequences

- 每個 session 要先確認 project 名稱（`list_projects` 的 `root_path` 含工作目錄），不要用 repo 名。
- 圖譜是結構證據，不是字面搜尋：字串、設定、非程式檔仍用 grep。
- 索引由 `auto_watch` 跟隨 git 變更自動刷新；換版本後需要重新索引以取得新版解析改進。
- 部分檔案的解析覆蓋不全（本次索引 2 檔有部分範圍、468 檔因 gitignore 排除），引用時以 `check_index_coverage` 的結果為準。

## Verification

```
codebase-memory-mcp --version        # 0.13.0
codebase-memory-mcp cli index_repository '{"repo_path":"/Users/cnliu/project_cn/github.work.dsh.oh-story-dsh"}'
# status indexed, files_indexed 2411, nodes 38542, edges 56076
```
