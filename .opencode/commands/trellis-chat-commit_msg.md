---
agent: docs-architect
description: "Draft commit message from chat history for Trivial Fix (SVN/Git dual-support, with persona review)."
---

<!-- Persona Injection Prompt -->
* 接下來是一個 team，請以下面 team 的組成討論後，回答我的問題。
* 除非我指定，不然都是 team 內討論後有共識的結論才回答我。
* 如果沒有共識，請告訴我各自堅持的點。
* 一直以台灣中文回答我。

<UserRequest>
  $ARGUMENTS
</UserRequest>

<!-- TRELLIS:START -->
**目的**
- 從對話歷史產生 Commit Message（適用於 Trivial Fix，不需建立 Task）
- 支援 SVN/Git 雙軌版本控管
- 使用 session context 中的 persona 審查 commit quality
- **不依賴 Change-ID**（用於簡單變更）

**Guardrails**

**唯讀原則**
- 禁止修改任何專案程式碼或設定檔
- **統一輸出規則**：
  - SVN 專案 → 僅寫入 `svn_commit_msg`
  - Git 專案 → 僅寫入 `git_commit_msg`
  - **禁止**產生其他名稱的檔案 (如 `svn_commit_msg_ignore`, `git_commit_msg.feature`)

**語言規範**
- **Header**: 英文 (Conventional Commits 格式)
- **Body**: 臺灣繁體中文

**Trellis Workflow 符合**
- 本命令適用於 **Trivial Fix**（錯字修正、註解更新、單行修改、< 5 分鐘）
- **不建立 Task**（符合 Trellis start.md 的 Task Classification）
- Commit 後**提醒記錄 Session**（符合 Trellis workflow）

**Persona from Context**
- **MUST 使用 session context 中的 persona** 審查 commit message
- **不硬編碼** persona 列表
- **不讀取** `./TEAM.yaml`（依賴 `/trellis-init` 已載入的上下文）
- 若 session context 中缺少 persona 列表：必須引導主上先執行 `/trellis-init`

**事實基礎**
- 內容必須基於版本控管狀態的實際變更與對話歷史，不可捏造

**Inputs ($ARGUMENTS)**
- Optional: User hints for scope or summary (e.g., "scope: ui", "fix login bug")

**Steps**

0. **Pre-flight Check（前置檢查）**
    ```bash
     # 偵測版本控管系統 (SVN 支援 trunk 結構，Git 僅檢測當前目錄)
     (test -d .svn || test -d ../.svn) && VCS="svn" || \
       test -d .git && VCS="git" || \
       VCS="unknown"
    
     # 提醒 session 記錄機制（符合 Trellis Workflow）
     # 參考：.opencode/commands/trellis/record-session.md
    ```

1. **盤點變更**
   ```bash
   if [ "$VCS" = "svn" ]; then
     svn status
     svn diff
   elif [ "$VCS" = "git" ]; then
     git status
     git diff --stat
   fi
   ```
   
   根據變更檔案的路徑推斷 `<scope>`：
   - `backend/` 或 `*.php` → `api`
   - `frontend/` 或 `*.js` / `*.ts` / `*.vue` → `ui`
   - `workers/` 或 `*.py` → `worker`
   - `docker/` 或 `docker-compose*` → `infra`
   - `.trellis/` → `workflow`
   - `tests/` 或 `*_test.*` → `test`
   - `lib/` 或 `vendor/` → `lib`
   - 其他路徑 → `chore` 或由對話內容推斷

2. **分析對話脈絡 (Context Analysis)**
   - 回顧本次對話歷史 (Chat History)：
     - 使用者最初的目標是什麼？(Motivation)
     - 過程中執行了哪些關鍵操作？(Implementation)
     - 是否遇到了錯誤並進行了修正？(Refinements)

3. **撰寫 Commit Message** (Conventional Commits 格式)
   
   **Header** (英文):
   ```
   <type>(<scope>): <subject>
   ```
   - `type`: `feat` (新功能), `fix` (修錯), `refactor` (重構), `docs` (文件), `chore` (雜項), `style` (格式), `perf` (效能), `test` (測試), `build` (建置)
   - `scope`: 從檔案路徑推斷（見步驟 1）
   - `subject`: 50 字內，簡潔的英文描述（動詞開頭，大寫开头）
   
   **Body** (臺灣繁體中文):
   ```
   ## 背景與動機
   [描述為何需要此變更，基於對話開頭的需求]
   
   ## 實作細節
   [描述具體做了什麼，基於工具使用紀錄與檔案變更]
   
   ## 修正與優化
   [(若有) 描述開發過程中解決的問題或回饋修正]
   ```
   
   **Technical Details** (可選):
   ```
   ## 主要變更
   - [檔案/模組 1]
   - [檔案/模組 2]
   ...
   (參考版本控管狀態，至多列出前 5-10 個重要檔案)
   ```

4. **使用 `architecture-decision-records` skill 產生 commit message** (如果可用)
    - 從對話歷史中提取技術決策的「背景與動機」(WHY)
    - 記錄「為什麼需要此變更」的完整脈絡
    - 把 WHY 寫進 commit message 的「背景與動機」部分
    - 確保 commit message 包含可追溯的技術決策理由

5. **Persona 審查** (使用 session context 中的 personas)
    - 從 session context 讀取 personas 列表
    - 對每個 persona 執行審查（依 TEAM.yaml 定義的職責）:
      - **Global Personas**: 依各 persona 的 responsibilities 審查
      - **Local Personas**: 依各 persona 的 responsibilities 審查
    - 輸出審查結果（若有問題，建議修正）

6. **輸出檔案** (統一檔名規則)
   * Open Code require agent to read `svn_commit_msg` or `git_commit_msg` before write it.
   ```bash
    if [ "$VCS" = "svn" ]; then
      # SVN 專案：一律寫入 svn_commit_msg
      # 使用 heredoc 以保留多行格式
      cat > svn_commit_msg << 'EOF'
<commit message>
EOF
      echo "✅ Commit message 已寫入 svn_commit_msg"
      echo "📝 執行：svn commit -F svn_commit_msg"
    elif [ "$VCS" = "git" ]; then
      # Git 專案：一律寫入 git_commit_msg
      # 使用 heredoc 以保留多行格式
      cat > git_commit_msg << 'EOF'
<commit message>
EOF
      echo "✅ Commit message 已寫入 git_commit_msg"
      echo "📝 執行：git commit -F git_commit_msg"
    fi
   ```

7. **Trellis Workflow 提醒**
  ```
  📌 Trellis Workflow 提醒:
  
  1. 測試通過後執行 commit
  2. Commit 後請記錄 session:
     python3 ./.trellis/scripts/add_session.py --title "<title>" --commit "<hash>"
  
  3. 若變更超過 Trivial Fix 範圍，建議建立 Task:
     python3 ./.trellis/scripts/task.py create "<title>" --slug <name>
  ```

**Output Format**

```markdown
## Commit Message Draft

### Pre-flight Status
- Version Control: <SVN/Git>
- Personas Loaded: <count> personas (or "⚠️ Not loaded")

### Detected Changes
<版本控管狀態摘要>

### Inferred Scope
- Scope: `<scope>`
- Type: `<type>`

### Persona Review
[對每個 persona from session context]
- <Persona Name>: [✓/⚠️/✗] <notes>

### Commit Message

<type>(<scope>): <subject>

## 背景與動機
...

## 實作細節
...

## 修正與優化
...

## 主要變更
- ...

 ---
 
 ✅ Commit message 已寫入 svn_commit_msg
 
 📝 下一步:
 1. 執行 commit 命令
 2. 記錄 session (add_session.py)
 
 主上，是否滿意此 commit message？
```

**References**
- Trellis Workflow: `.trellis/workflow.md`
- Task Classification: `.opencode/commands/trellis/start.md` (Trivial Fix section)
- Session Recording: `.trellis/scripts/add_session.py`
- Original OpenSpec: `.opencode/commands_legacy/chat-commit_msg.md`
<!-- TRELLIS:END -->
