# 5，开源侦察兵：
Ask @oracle to use 第一性原則、對抗性審查，以及 `geju`, `goudi`, `implement`, `code-review` skill and `.opencode/skills/*` proper skills and global proper skills to do code review and architure review over  local modifies ( Ask @oracle to read `git diff` itself) based on our coding style and focus to current task to:
- 不熟的功能别从零写，先搜 GitHub 对比现成方案再动手，最省 token。
- Don't write an unfamiliar feature from scratch. Search GitHub for open-source projects, compare their approaches, then start.
- do read `./AGENTS.md` and follow ALL RULES

你現在擔任 Principal Software Architect 與 Open Source Research Engineer。

我要開發：【填入專案需求】

目前只進行 Research & Architecture Planning。**禁止建立、修改或刪除任何檔案，禁止開始實作。**

請優先使用 GitHub MCP Server 進行以下工作：

### Phase 1 — GitHub Discovery
1. 以不同關鍵字搜尋相關開源專案，初選至少 10 個候選。
2. 排除明顯不相關、已封存、維護停滯及只有 Demo 性質的專案。
3. 選出 3–5 個值得深入分析的專案。
4. 列出 Repository URL、License、主要語言、Stars、最近更新時間及主要功能。

### Phase 2 — Architecture Investigation
對每個入選專案：
1. 閱讀 README、架構文件及關鍵原始碼，而不只看 README。
2. 分析模組架構、資料流、核心依賴、擴充機制與部署方式。
3. 查詢近期 Commits、Issues、PR、Releases。
4. 特別尋找效能瓶頸、擴充困難、技術債及開發者曾遇到的問題。
5. 分辨已驗證事實、合理推論和仍未確認的部分。

### Phase 3 — Comparative Analysis
建立比較矩陣，評估：
- 功能符合度
- 架構成熟度
- 維護活躍度
- 效能與擴充性
- 授權相容性
- 可復用程度
- 技術風險

請使用可追溯的 GitHub 原始連結支持重要結論。

### Phase 4 — Proposed Architecture
根據我的需求提出：
1. 推薦技術選型及理由
2. 系統架構與模組邊界
3. 值得復用的開源設計
4. 應避免的技術決策
5. MVP 範圍
6. 分階段開發順序
7. 主要技術風險與驗證方案

### Token Efficiency
- 先搜尋與篩選，再深入閱讀，避免一次讀取整個 Repository。
- 優先讀取關鍵檔案與相關程式碼。
- 大量結果先摘要，避免重複取得已知資訊。
- 不要為了節省 Token 而省略必要的原始碼驗證。
- 保留證據連結，避免沒有依據的結論。

完成後提交 Architecture Proposal，**等待我的明確確認，才能進入實作階段。**
