---
agent: build
description: "Trellis: apply change by implementing tasks with persona review (SVN/Git dual-support)."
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
- 依 task.json 順序實作變更
- 每完成一個 task 後執行 Persona 審查
- 嚴格執行 Phase Isolation (禁止讀取 legacy-*.md)

**Guardrails**
- **Phase Isolation [HARD GATE]**: 實作階段 **MUST NOT** 讀取 `legacy-*.md`，確保僅依據現行權威規格
- **Persona from Context**: 從 session context 讀取 persona 列表，**不硬編碼**
- **prd.md READ-ONLY [HARD GATE]**: 本命令只讀取 `prd.md`，不修改。`prd.md` 由 `/trellis-brainstorm` 建立。
- **task.json READ-ONLY [HARD GATE]**: 本命令只讀取 `task.json`，不修改。`task.json` 由 `task.py` 管理。
- 本命令可建立/更新 `status.md` 來追蹤任務進度
- 雙軌支援：自動偵測 SVN/Git，使用對應命令
- 最小化修改：僅修改與任務相關的檔案

**Pre-flight Check**

0. **確認 Change-ID**
    ```bash
    if [ -z "$1" ]; then
      echo "請提供 Change-ID: /trellis-apply <change-id>"
      exit 1
    fi
    CHANGE_ID="$1"
```

1. **檢查 prd.md 存在性**
    ```bash
    TASK_DIR=".trellis/tasks/$CHANGE_ID"
    if [ ! -f "$TASK_DIR/prd.md" ]; then
      echo "⚠️ Error: prd.md not found in $TASK_DIR"
        echo "Please create prd.md first or run: /trellis/brainstorm <change-id>"
      exit 1
    fi
    ```

2. **檢查 task.json 存在性**
    ```bash
    if [ ! -f "$TASK_DIR/task.json" ]; then
      echo "⚠️ Error: task.json not found in $TASK_DIR"
      echo "Please create task.json first or run: python3 .trellis/scripts/task.py create <change-id>"
      exit 1
    fi
    ```

2. **讀取 prd.md、提案與任務**
     ```bash
      # Read prd.md (READ-ONLY), proposal, design (if exists), and tasks
      TASK_DIR=".trellis/tasks/$CHANGE_ID"
      test -f "$TASK_DIR/prd.md" && echo "=== prd.md ===" && cat "$TASK_DIR/prd.md"
      test -f "$TASK_DIR/task.json" && echo "=== task.json ===" && cat "$TASK_DIR/task.json"
     ```

3. **偵測版本控管系統**
    ```bash
    # SVN 支援 trunk 結構，Git 僅檢測當前目錄
    (test -d .svn || test -d ../.svn) && VCS="svn" || \
      test -d .git && VCS="git" || \
      VCS="unknown"
    ```

4. **執行任務循環** (對每個 task)
     ```
     For each task in task.json:
     
      a. 實作任務
         - 依 prd.md 與 design.md 實作
        - 保持修改最小化
     
     b. Persona 審查 (使用 session context 中的 personas)
        - 從 session context 讀取 personas 列表
        - 對每個 persona 執行對應的審查檢查表
        - 檢查表內容應基於該 persona 的 responsibilities 定義
     
      c. 記錄任務完成狀態（不修改 task.json）
         - 建立或更新 `.trellis/tasks/<change-id>/status.md`
         - 格式範例：
           ```markdown
           # Task Status: <task-id>
           
           ## Completed Tasks
           - [x] Task 1: <description> - Completed at <timestamp>
           - [x] Task 2: <description> - Completed at <timestamp>
           
           ## In Progress
           - [ ] Task 3: <description>
           ```
         - 記錄實際修改的檔案
     
     d. 暫停，等待主上確認
     ```

5. **最終驗收**
    ```bash
    if [ "$VCS" = "svn" ]; then
      svn status --summary
      svn diff --summary
    elif [ "$VCS" = "git" ]; then
      git status --short
      git diff --stat
    fi
    ```

6. **Persona 簽名** (使用 session context 中的 personas)
   ```
   ## Implementation Review
   [對每個 persona from session context]
   - <Persona Name>: [✓/✗]
   ```

**Persona Review Checklists**

> **重要**: 不要硬編碼 persona 檢查表。從 session context 讀取 `team_structure` 中的 personas，並根據每個 persona 的 `responsibilities` 定義執行對應的審查。

**Persona 審查程序**:
1. 從 session context 讀取 `team_structure.local_master_personas` 或 `team_structure.global_union_personas`
2. 對每個 persona:
   - 讀取其 `responsibilities` 描述
   - 根據職責範圍生成對應的審查問題
   - 執行審查並記錄結果

**範例**: 若 session context 包含以下 personas:
- 工作流相關 persona → 審查工作流規範、節奏、追蹤完整性
- 架構相關 persona → 審查架構完整性、契約、模組邊界
- 工程相關 persona → 審查程式碼品質、測試、相容性
- 稽核相關 persona → 審查 SQL 語法、回歸測試風險

**Phase Isolation Rules**

**[HARD GATE] 禁止讀取**:
- `legacy-*.md`
- `.trellis/tasks/archive/**`
- 任何已標記 `DEPRECATED` 的文件

 **允許讀取**:
- `.trellis/tasks/<change-id>/prd.md` (READ-ONLY)
- `.trellis/tasks/<change-id>/design.md` (optional, only if exists)
- `.trellis/tasks/<change-id>/task.json` (READ-ONLY)
- `.trellis/tasks/<change-id>/status.md` (可寫入 - 任務狀態追蹤)
- `AGENTS.md` (治理文件)
- 現行程式碼檔案

**Error Handling**

若 Persona 審查發現問題：
1. 記錄問題與對應 Persona
2. 立即修正
3. 重新審查
4. 若無法解決，停止並回報主上

**Output Format**

```
## Task: <task number> - <task name>

### Implementation
<what was implemented>

### Persona Review
[對每個 persona from session context]
- <Persona Name>: [✓/✗] <notes>

### Files Modified
<list of modified files>

主上，是否繼續下一個任務？
```

**Reference**
- Governance: `AGENTS.md` (preloaded)
- Phase Isolation: Core Governance §0.4
- SQL Verification: `db/vendor/php.utils_db/trunk/AGENTS.md`
<!-- TRELLIS:END -->
