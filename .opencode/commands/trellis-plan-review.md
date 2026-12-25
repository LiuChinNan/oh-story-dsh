---
agent: oracle
description: "Trellis: review and refine proposal/spec/tasks with personas from session context (docs-only; expects <change-id>)."
---

<!-- Persona Injection Prompt -->
* 接下來是一個 team，請以下面 team 的組成討論後，回答我的問題。
* 除非我指定，不然都是 team 內討論後有共識的結論才回答我。
* 如果沒有共識，請告訴我各自堅持的點。
* 一直以台灣中文回答我。

<UserRequest>
  $ARGUMENTS
</UserRequest>

Change-id (expects): $1

<!-- TRELLIS:START -->
**目的（Purpose）**
- 本指令用於「僅文件（Docs Only）」地審閱並精煉既有 Trellis change：讓 `prd.md / task.json / specs/**` 變得更清楚、可落地、可驗收。
- 本指令不做任何產品實作：不修改產品程式碼、不修改資料庫、不處理任何非 Trellis 治理文件。
- **Persona-driven Review**: 使用 session context 中的專家 persona 進行審閱（不硬編碼）。

**Guardrails（必須遵守）**

**Docs Only（硬限制）**
- 本命令只讀取 prd.md 進行審查，不直接修改
- 若審查發現可改進之處，輸出建議供主上手動更新
- 僅可讀取（不修改）以下文件：
  - `.trellis/tasks/<id>/prd.md` (Product Requirements Document)
  - `.trellis/tasks/<id>/task.json` (Task metadata, 只讀參考)
  - 禁止修改：任何產品程式碼、任何環境配置、以及產品目錄下的檔案

**Persona from Context（硬規則）**
- **MUST 使用 session context 中的 persona** 進行審閱
- **不硬編碼** persona 列表
- **不讀取** `./TEAM.yaml`（依賴 `/trellis-init` 已載入的上下文）
- 若同時存在多個 persona，**MUST 各別執行 review** 並分段輸出，不得合併成單一視角
- 若 session context 中缺少 persona 列表：必須引導主上先執行 `/trellis-init`

**Phase Isolation（硬限制）**
- **審閱階段**: **MUST** 搜尋並讀取目錄下任何 `legacy-*.md` 檔案，以理解過往棄案原因
- **實作階段**: **MUST NOT** 讀取 `legacy-*.md`，確保邏輯僅基於現行規格
- **Legacy Extraction Trigger**: 審閱階段若發現現行文件中仍混有已標記過時但尚未外移的段落，Agent **MUST** 停止審閱並要求執行 `/trellis-plan-update`

**Version Control（雙軌支援）**
- 自動偵測 SVN/Git，使用對應命令
- SVN: `svn status` / `svn diff`
- Git: `git status` / `git diff`

**Governance Alignment**
- 審閱前，MUST 同時對齊核心治理規範（由 `opencode.json:instructions` 預載）與該 Change 涉及子域的 `nearest` subdomain governance
- 若 session context 缺少必要約束：MUST 停止並要求主上先執行 `/trellis-init`

**任務編號穩定性（硬限制）**
- **不得**重新編號任何既有 task（ID 視為穩定 API）
- 允許任務 ID 型態如 `2.1.3`
- 允許追加 subtask（append-only）：例如在 `2.1.3` 底下新增 `2.1.3.1`、`2.1.3.2`；**不得**因此讓既有 `2.1.4..` 往後位移

**Attempt limit（防止發散）**
- 最大嘗試次數使用環境變數 `TRELLIS_MAX_ATTEMPTS`（預設 `3`）
- command template 本身無狀態；嘗試次數由操作者/外層流程計數

**Anti-thrashing（避免亂改）**
- 若編輯失敗（例如 `oldString not found`、錨點不唯一）：先重讀檔案、縮小範圍、增加上下文後再改；不要整檔重寫、不要新增新檔來繞過
- 禁止用破壞性操作來「逃避收斂」（例如刪檔 `rm`、回復 `git restore`、切回舊版 `git checkout` 等）；若判斷確實需要，先列為待決策並停下請主上
- 變更以最小差異為優先，避免不必要的全檔格式化

**文件表達（對齊專案規則）**
- 文件內容以臺灣中文（繁體、臺灣用語）撰寫
- 公開文件以條列/段落呈現，避免使用表格
- 描述任務與產出時，優先用「可觀察/可驗收」的結果（使用者體驗/行為）而非純技術術語；必要時先用白話補充

**Inputs/Outputs Contract（輸入/輸出契約）**

**Inputs**
- `$1`：`<change-id>`（必填）
- Live Context：本次對話中的最新指示/限制（若與既有文件衝突，見 STOP gates）
- Session Context：包含 `team_structure` 與 personas

**Outputs**
- 不直接修改任何文件；僅輸出審查結果與改進建議
- 審閱輸出 **MUST** 先分段呈現各 persona 的 review（各自結論與缺口清單）
- 審閱輸出 **MUST** 在最後提供「主持人總結」，整理為可一眼掃描的清單：
  - Part 1. 讚成結論們（可維持不改的點）
  - Part 2. 修改結論們（需要調整的點，含建議修改方向）
  - Part 2 的每一條 **MUST** 是可直接落地的修改方向（可直接貼回 plan/tasks 的補強指引），不得只停留在抽象評論
- 若 proposal 意圖不清楚，審閱輸出 **MUST**：提出 1-2 題澄清問題後明確宣告「已停止」，並說明續跑方式；不得繼續往下 review tasks
- 一段「變更摘要」：你改了哪些文件、為什麼；並以「使用者看得到的結果／可驗收標準」描述對落地的幫助
- 一段「待決策/需核准事項」：任何觸發 STOP gate 的地方，列出簡單易懂的選項與建議，並停下等待主上
- 審閱輸出 **MUST** 包含 `### Legacy Check` 區塊，列出本次提案應避免的歷史棄案策略與原因

**STOP 並請示主上（觸發即停止請示）**
- 若發現需要做以下任一項，必須停止並請主上明確同意後才可落盤：
  - 對 `.trellis/tasks/**/*.md` 的「語意變更」（改變需求/範圍/流程/驗收標準/輸出物/責任邊界；純排版或錯字修正不算）
  - 新增/改名任何檔案或資料夾（含 Trellis 文件）
  - 同一類問題嘗試次數超過 `TRELLIS_MAX_ATTEMPTS` 仍無法收斂
- 補充：若本次對話中使用者已明確聲明授權「可進行語意變更」，才可繼續落盤；否則一律視為未核准
- 若無法判斷是否已取得核准：視為未核准 → 停止詢問
- **請示方式**：需要主上決策時，提供 1–2 個白話選項（A/B）與你建議的選項，並說清楚各選項對「使用者體驗/交付時程/風險」的影響

**Steps（請依序完成）**

0. **Pre-flight Check（前置檢查）**
    ```bash
    # 確認 Change-ID
    if [ -z "$1" ]; then
      echo "請提供 Change-ID: /trellis-plan-review <change-id>"
      exit 1
    fi
    CHANGE_ID="$1"
    
     # 偵測版本控管系統 (SVN 支援 trunk 結構，Git 僅檢測當前目錄)
     (test -d .svn || test -d ../.svn) && VCS="svn" || \
       test -d .git && VCS="git" || \
       VCS="unknown"
    ```

1. **載入規範與 Live Context（先規則、後建議）**
   - 以 core governance (preloaded) 與本次 change/context 為基準
   - Live Context 若與既有文件衝突：不要自動選邊；提出選項（A/B）並停下請主上決策
   - 問題不明確時，一次只問 1–2 個澄清問題，避免發散

2. **盤點現況（只讀優先）**
    - 檢查 `prd.md` 是否存在
    ```bash
    PRD_PATH=".trellis/tasks/$CHANGE_ID/prd.md"
    if [ ! -f "$PRD_PATH" ]; then
      echo "⚠️ Error: prd.md not found in .trellis/tasks/$CHANGE_ID"
      echo "Please create prd.md first or run: /trellis/brainstorm $CHANGE_ID"
      exit 1
    fi
    ```
    - 讀 `.trellis/tasks/<id>/prd.md` (Product Requirements Document)
    - 讀 `.trellis/tasks/<id>/task.json` (Task metadata, 只讀參考)
    - 用版本控管命令了解是否已有未提交的文件修改，避免覆蓋
    ```bash
    if [ "$VCS" = "svn" ]; then
      svn diff .trellis/tasks/$CHANGE_ID/
    elif [ "$VCS" = "git" ]; then
      git diff .trellis/tasks/$CHANGE_ID/
    fi
    ```

3. **Legacy Context Check（強制）**
   - 搜尋並讀取 `.trellis/tasks/<id>/legacy-*.md`（若存在）
   - 記錄歷史棄案原因，避免重複
   ```bash
   ls .trellis/tasks/$CHANGE_ID/legacy-*.md 2>/dev/null && cat .trellis/tasks/$CHANGE_ID/legacy-*.md
   ```

4. **先審閱 PRD 意圖（先清楚、再往下）**
   - 從 session context 讀取 personas 列表
   - 以 **每位 persona 各別** review `prd.md` 的意圖是否清楚
   - 若意圖不清楚：
     - **MUST** 先向主上提出 1-2 個澄清問題
     - **MUST** 明確輸出狀態：`狀態：STOPPED`
      - **MUST** 明確輸出續跑方式（例：「主上回覆澄清後，重跑：`/trellis-plan-review <change-id>`」）
     - **MUST** 停止（不得繼續往下）

5. **意圖清楚後，再 review PRD 的 Requirements 與 Acceptance Criteria**
   - 以 **每位 persona 各別** review `prd.md` 的 Requirements 是否合理、Acceptance Criteria 是否可驗收
   - 以「行動可行性缺口」為主要輸出

6. **主持人總結（彙整給主上一眼掃描）**
   - **MUST** 將各 persona 的結論整理成：
     - Part 1. 讚成結論們（可維持不改）
     - Part 2. 修改結論們（需調整，含建議方向）
   - 每一條結論 **MUST** 標示來源 persona（例如 `P1:` / `P2:`）以保留可追溯性

7. **輸出 PRD 改進建議（不直接修改）**
    - 分析 `prd.md` 的 `## Goal`：檢查 Why/What 是否完整
      - **Why**：是否去除技術術語，改為「解決了什麼使用者的問題」或「帶來什麼好處」
      - **What**：是否有簡要說明（可用技術文字，但需有白話解釋）
    - 分析 `prd.md` 的 `## Requirements`：檢查每個需求是否都有對應的 Acceptance Criteria
    - 分析 `prd.md` 的 `## Acceptance Criteria`：檢查每個 task 是否有驗收方式（測試/手動清單/validate 時點）
    - 分析 `prd.md` 的 `## Technical Approach`：檢查技術方案是否清晰且可執行
    - **輸出格式**：將所有改進建議整理為結構化清單，供主上手動更新 prd.md

8. **驗證規劃（Validation Planning）**
   - 明確指定驗收步驟與結果紀錄位置
   - 最後一個 phase/段落需彙總驗收步驟

9. **收尾一致性檢查（Final Consistency & Health Check）**
   - 編號不變、術語一致、輸出物清楚；必要的 STOP gate 已處理（有核准才落盤）
   - 以臺灣中文輸出精簡摘要與待決策清單

**Output Format**

```markdown
## Plan Review: <change-id>

### Pre-flight Status
- Change-ID: <id>
- Version Control: <SVN/Git>
- Personas Loaded: <count> personas from session context

### Legacy Check
[列出歷史棄案與原因，或「無 legacy 文件」]

### Persona Reviews

#### <Persona 1> (from session context)
**Proposal Review**: 
- 結論：...
- 缺口：...

**Tasks Review**:
- 結論：...
- 缺口：...

#### <Persona 2> (from session context)
**Proposal Review**: 
- 結論：...
- 缺口：...

**Tasks Review**:
- 結論：...
- 缺口：...

### 主持人總結

**Part 1. 讚成結論們**
- [P1] ...
- [P2] ...

**Part 2. 修改結論們**
- [P1] ...
- [P2] ...

### PRD 改進建議
[若無改進建議，填寫「無」]
- **Goal 區塊**：[具體建議]
- **Requirements 區塊**：[具體建議]
- **Acceptance Criteria 區塊**：[具體建議]
- **Technical Approach 區塊**：[具體建議]

### 變更摘要
[本次審查未直接修改任何文件；僅輸出審查結果與建議]

### 待決策/需核准事項
[STOP gate 觸發的決策清單]

主上，若需更新 prd.md，請根據上述「PRD 改進建議」手動修改。
```

**References**
- Core Governance: `AGENTS.md` (preloaded)
- Team Definition: `./TEAM.yaml` (loaded by `/trellis-init`)
- Workflow: `.trellis/workflow.md`
- Original Legacy: `.opencode/commands_legacy/ospec-plan-review.md`
<!-- TRELLIS:END -->
