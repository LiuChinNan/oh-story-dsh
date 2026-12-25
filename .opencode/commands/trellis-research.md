---
agent: oracle
description: "Trellis: Complete research (Code-Specs + Code Patterns + Files to Modify) based on finalized PRD"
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
**目的** (v2.0 - Complete Inheritance)

- **完全取代** `trellis-plan.md Step 2` 與 `trellis/start.md Step 5` 的研究責任
- **一次性完成** Code-Specs + Code Patterns + Files to Modify 的發現與注入
- **無 flags 設計**：所有功能內建，自動執行，無需額外參數
- 根據已最終化的 PRD，自動搜尋並注入所有相關上下文
- 保留 research agent 的原始輸出（向後相容）

**Guardrails**

- **PRD READ-ONLY [HARD GATE]**: 本命令只讀取 `prd.md`，不修改
- **Complete Inheritance**: 繼承 trellis-plan Step 2 + start Step 5 的全部責任
- **No Flags, All Built-In**: 移除 `--mode`，所有功能自動執行
- **Single Research Call**: 一次 subagent 呼叫，獲取所有 5 類輸出
- **Legacy Only in Report**: Legacy Code-Specs 僅出現在 research-report.md，嚴禁注入 implement bucket
- **Backward Compatibility**: 舊輸出格式仍存在（research-results.jsonl, research-report.md）
- **New Outputs**: files-to-modify.jsonl + task.json.relatedFiles 更新

**Pre-flight Check**

0. **設定環境變數**
    ```bash
    # 確保 PATH 包含 Homebrew binaries
    export PATH="/opt/homebrew/bin:$PATH"
    
    # 驗證必要工具
    if ! command -v jq &> /dev/null; then
      echo "⚠️ 錯誤：jq 未安裝或不在 PATH 中"
      echo "請安裝：brew install jq"
      exit 1
    fi
    
    # 檢查 GitNexus 索引
    if [ -d ".gitnexus" ]; then
      if [ -f ".gitnexus/meta.json" ]; then
        echo "✓ GitNexus 索引存在"
        GITNEXUS_AVAILABLE=true
      else
        echo "⚠️ 警告：GitNexus 索引不完整 (缺少 meta.json)"
        echo "建議執行：npx gitnexus analyze"
        GITNEXUS_AVAILABLE=false
      fi
    else
      echo "⚠️ 警告：GitNexus 索引不存在"
      echo "建議執行：npx gitnexus analyze"
      GITNEXUS_AVAILABLE=false
    fi
    
    if [ "$GITNEXUS_AVAILABLE" = "false" ]; then
      echo ""
      echo "⚠️  GitNexus 不可用，Research Agent 將無法使用代碼知識圖譜"
      echo "研究品質可能下降，建議先執行 GitNexus 索引"
      echo ""
      read -p "是否繼續？(y/N) " -n 1 -r
      echo
      if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        exit 1
      fi
    fi
    ```

1. **確認 Current Task 已設定**
    ```bash
    # 讀取 .trellis/.current-task
    if [ ! -f ".trellis/.current-task" ]; then
      echo "⚠️ 錯誤：沒有設定的 current task"
      echo "請先執行：python3 ./.trellis/scripts/task.py start <change-id>"
      exit 1
    fi
    
    TASK_DIR=$(cat .trellis/.current-task)
    
    if [ ! -d "$TASK_DIR" ]; then
      echo "⚠️ 錯誤：Task directory 不存在：$TASK_DIR"
      exit 1
    fi
    
    echo "=== Current Task: $TASK_DIR ==="
    ```

1. **檢查 PRD 已最終化**
    ```bash
    if [ ! -f "$TASK_DIR/prd.md" ]; then
      echo "⚠️ 錯誤：prd.md 不存在"
      echo "請先最終化 PRD: /trellis-brainstorm"
      exit 1
    fi
    
    # 檢查 PRD 狀態（支援兩種格式）
    PRD_STATUS=$(grep -E "^\*\*Status\*\*:\s*(draft|finalized)" "$TASK_DIR/prd.md" 2>/dev/null | tail -1 | sed 's/.*:\s*//')
    
    if [ -z "$PRD_STATUS" ]; then
      PRD_STATUS=$(grep -E "^status:\s*(draft|finalized)" "$TASK_DIR/prd.md" 2>/dev/null | tail -1 | sed 's/.*:\s*//')
    fi
    
    if [ "$PRD_STATUS" = "draft" ]; then
      echo "⚠️ 警告：PRD 仍在草稿狀態 (status: draft)"
      echo "建議：先將 PRD 標記為 finalized"
      exit 1
    fi
    
    if [ -z "$PRD_STATUS" ]; then
      echo "⚠️ 警告：未偵測到 PRD 狀態欄位，假設已最終化"
    else
      echo "✓ PRD 狀態：$PRD_STATUS"
    fi
    ```

2. **讀取 task.json 獲取 dev_type**
    ```bash
    TASK_JSON="$TASK_DIR/task.json"
    
    if [ -f "$TASK_JSON" ]; then
      if jq empty "$TASK_JSON" 2>/dev/null; then
        DEV_TYPE=$(jq -r '.dev_type // "backend"' "$TASK_JSON")
        if [ "$DEV_TYPE" = "null" ] || [ -z "$DEV_TYPE" ]; then
          DEV_TYPE="backend"
          echo "⚠️ 警告：dev_type 欄位缺失，使用預設值：backend"
        fi
      else
        DEV_TYPE="backend"
        echo "⚠️ 警告：task.json 解析錯誤，使用預設值：backend"
      fi
    else
      DEV_TYPE="backend"
      echo "⚠️ 警告：task.json 不存在，使用預設值：backend"
    fi
    
    echo "✓ Dev Type: $DEV_TYPE"
    ```

3. **讀取 PRD 內容**
    ```bash
    echo "=== 讀取 PRD ==="
    cat "$TASK_DIR/prd.md"
    ```

**Steps**

0. **確認 Current Task 與 PRD 狀態**
    - 確認 `.trellis/.current-task` 存在
    - 確認 prd.md 已最終化（status: finalized）
    - 讀取 task.json 獲取 dev_type
    - 讀取 PRD 內容作為脈絡建模基礎

1. **Pre-Hook - 脈絡建模**
    
    建立 enriched query 供 research agent 使用：
    
    **功能目標**
    - 從 PRD 提取核心目標（Goal）
    - 識別任務的「要做什麼」與「為什麼做」
    
    **限制詞**
    - 技術堆疊限制（PHP 7.4、PostgreSQL 14）
    - 資料庫方言（MySQL/PostgreSQL）
    - 現有架構約束（Clean Architecture、DB-as-Bus）
    
    **關鍵契約詞**
    - 核心類別名稱（ModelBase、ModelController）
    - 關鍵模式（advisory lock、composite PK）
    - 測試規範（SQL-only verification）
    
    **Trace 記錄**
    - 寫入 `research-trace.jsonl` 記錄 enriched query
    - 記錄 baseline context candidates

2. **呼叫 Research Agent (Unified Discovery)**
    
    使用 Task 工具呼叫 research subagent，**單次呼叫獲取所有 5 類輸出**：
    
    **Unified Research Prompt**:
    ```markdown
    # Research Agent Task - Unified Discovery v2
    
    You must return EXACTLY one fenced JSON block, no extra prose.
    
    Context:
    - Task Dir: <TASK_DIR>
    - Dev Type: $DEV_TYPE
    - PRD Content:
    <full prd.md content>
    
    ## GitNexus Research Workflow (MUST FOLLOW)
    
    You MUST use GitNexus MCP tools to gather evidence before making any claims:
    
    ### Step 1: Find Execution Flows
    ```
    gitnexus_query({query: "<從 PRD Goal 提取的關鍵字>"})
    ```
    - 記錄相關 execution flows
    - 提取關鍵 symbols (classes/functions)
    
    ### Step 2: Get Symbol Context
    對每個關鍵 symbol 調用:
    ```
    gitnexus_context({name: "<SymbolName>"})
    ```
    - 記錄 callers (誰調用這個 symbol)
    - 記錄 callees (這個 symbol 調用誰)
    - 記錄参与的 execution flows
    
    ### Step 3: Impact Analysis
    對每個可能修改的 symbol 調用:
    ```
    gitnexus_impact({target: "<SymbolName>", direction: "upstream"})
    ```
    - 記錄 blast radius (d=1, d=2, d=3)
    - d=1: WILL BREAK — 必須更新
    - d=2: LIKELY AFFECTED — 應該測試
    - d=3: MAY NEED TESTING — 如果關鍵路徑則測試
    
    ### Step 4: Custom Queries (Optional)
    對於特定模式搜尋:
    ```
    gitnexus_cypher({query: "MATCH (n:Class)-[r]->(m) WHERE n.file CONTAINS 'model' RETURN n, r, m LIMIT 20"})
    ```
    
    ---
    
    ### Evidence Requirement
    
    每個 Code-Spec / Code Pattern / File to Modify 必須包含 GitNexus 證據:
    
    ```json
    {
      "evidence": [
        "gitnexus_query: execution_flow_name",
        "gitnexus_context: SymbolName (callers: 3, callees: 5)",
        "gitnexus_impact: SymbolName (d=1: 2, d=2: 4)"
      ]
    }
    ```
    
    ---
    
    Goals (all required in one pass):
    1) Relevant Code-Specs (scored, bucketed)
    2) Code Patterns Found (2-3 examples, real file evidence)
    3) Files to Modify (must_modify / candidate / exclude)
    4) Technical Notes
    5) Suggested Scope (single word)
    
    Output JSON schema:
    {
      "code_specs": [
        {
          "path": "string",
          "title": "string",
          "reason": "string",
          "score": 0-100,
          "bucket": "implement|check|debug|report-only",
          "is_legacy": false,
          "dimensions": {
            "intent": 0-100,
            "requirement": 0-100,
            "technical": 0-100,
            "dependency": 0-100
          },
          "evidence": ["gitnexus_query: execution_flow_name", "gitnexus_context: SymbolName", "path:line"],
          "gitnexus_flows": ["execution_flow_1", "execution_flow_2"]
        }
      ],
      "code_patterns": [
        {
          "name": "string",
          "example_path": "string",
          "example_line": number,
          "why_follow": "string",
          "inject_bucket": "implement",
          "confidence": 0-100,
          "evidence": ["gitnexus_context: SymbolName", "path:line"],
          "gitnexus_symbol": "SymbolName"
        }
      ],
      "files_to_modify": [
        {
          "path": "string",
          "category": "must_modify|candidate|exclude",
          "change_description": "string",
          "confidence": 0-100,
          "evidence": ["gitnexus_impact: SymbolName (d=1: 2)", "prd:requirement-id"],
          "gitnexus_impact": {
            "symbol": "SymbolName",
            "depth_1": 2,
            "depth_2": 4,
            "depth_3": 6
          }
        }
      ],
      "technical_notes": ["string"],
      "suggested_scope": "string",
      "gitnexus_summary": {
        "queries_run": 3,
        "symbols_analyzed": ["ModelBase", "ModelController"],
        "execution_flows_found": ["batch_insert_flow", "upsert_flow"],
        "high_risk_symbols": ["ModelBase"]
      }
    }
      ],
      "code_patterns": [
        {
          "name": "pattern name",
          "example_path": "repo/relative/file.php",
          "example_line": 123,
          "why_follow": "string",
          "inject_bucket": "implement",
          "confidence": 0-100,
          "evidence": ["path:line"]
        }
      ],
      "files_to_modify": [
        {
          "path": "repo/relative/file",
          "category": "must_modify|candidate|exclude",
          "change_description": "what will change",
          "confidence": 0-100,
          "evidence": ["path:line", "prd:requirement-id"]
        }
      ],
      "technical_notes": ["note1", "note2"],
      "suggested_scope": "auth"
    }
    
    Rules:
    - If unknown, return empty arrays (not null).
    - Paths must be repository-relative.
    - Code patterns must include concrete existing example path+line.
    - Files classification must include confidence and evidence.
    ```
    
    **保留原始輸出**
    - 將 research agent 的原始輸出寫入 `research-agent.raw.md`
    - 不修改、不吞錯、完全保留
    
    **錯誤處理**
    - research agent 失敗 → 保留原錯誤輸出
    - 不吞錯、不隱藏錯誤訊息

3. **Post-Hook - 解析與分類**
    
    對 research agent 輸出進行解析：
    
    **解析策略**
    1. **第一層**：抓取 fenced JSON block（`BEGIN_TRELLIS_RESEARCH_JSON` ... `END_TRELLIS_RESEARCH_JSON`）
    2. **第二層 fallback**：若 JSON 解析失敗，退回 markdown heading parser
    3. **第三層**：全失敗時產生空結果 + 失敗報告（保留 raw）
    
    **解析輸出**
    - `code_specs[]` → Code-Specs
    - `code_patterns[]` → Code Patterns
    - `files_to_modify[]` → Files to Modify
    - `technical_notes[]` → Technical Notes
    - `suggested_scope` → Suggested Scope
    
    **Files-to-Modify 分類規則**
    - **must_modify**: PRD 明確提及，核心邏輯/入口/契約檔，沒改它無法達成 acceptance criteria
      - 信心分數：>= 80
    - **candidate**: 高關聯（呼叫點、測試、文件、型別）但非必改
      - 信心分數：50-79
    - **exclude**: 被提及但本次明確不在 scope，或僅參考用途
      - 信心分數：< 50
    
    **信心分數公式**
    ```
    confidence = prd_explicit(0-40) + architectural_centrality(0-25) + pattern_alignment(0-20) + test_impact(0-15)
    ```
    
    **寫入 diagnostics**
    - 輸出 `research-diagnostics.jsonl`
    - 包含解析狀態、分類統計、失敗原因

4. **輸出結構化結果**
    
    同時輸出所有檔案：
    
    **research-results.jsonl** (Code-Specs)
    ```jsonl
    {"spec_id": "spec-001", "path": ".trellis/spec/codespec/classes/001-class-modelbase.md", "title": "ModelBase Class Guidelines", "score": 86, "bucket": "implement", "is_legacy": false, "dimensions": {"intent": 90, "requirement": 85, "technical": 80, "dependency": 85}, "reason": "PRD requires batch insert operations", "evidence": [".trellis/spec/codespec/classes/001-class-modelbase.md:1"]}
    ```
    
    **files-to-modify.jsonl** (NEW)
    ```jsonl
    {"path": "lib/model/ModelBase.php", "category": "must_modify", "change_description": "Add batch insert method for media import", "confidence": 92, "evidence": ["PRD Goal: batch insert operations", ".trellis/spec/codespec/classes/001-class-modelbase.md:45"]}
    {"path": "tests/sql/ModelBase.test.php", "category": "must_modify", "change_description": "Add SQL smoke tests for batch insert", "confidence": 88, "evidence": ["AGENTS.md: Testing Philosophy", "ModelBase.php modification"]}
    {"path": "lib/model/ModelController.php", "category": "candidate", "change_description": "Update create() to support batch operations", "confidence": 63, "evidence": ["Dependency: ModelBase changes"]}
    ```
    
    **research-report.md** (Human-readable)
    ```markdown
    # Research Report (v2.0)
    
    ## Task: <change-id>
    ## Generated: <timestamp>
    ## PRD Status: finalized
    ## Dev Type: <backend/frontend/fullstack>
    
    ## Summary
    - Code-Specs Found: 3
    - Code Patterns Found: 2
    - Files to Modify: 3 (must_modify: 2, candidate: 1)
    - Suggested Scope: <scope>
    
    ## GitNexus Analysis Summary
    
    - **Queries Run**: 3
    - **Symbols Analyzed**: ModelBase, ModelController, PdoConn
    - **Execution Flows Found**: batch_insert_flow, upsert_flow, select_list_flow
    - **High Risk Symbols**: ModelBase (d=1: 5 callers)
    
    ### Key Execution Flows
    
    #### batch_insert_flow
    - **Description**: 批次插入操作流程
    - **Key Symbols**: ModelBase::insertBatch(), PdoConn::query()
    - **Impact**: 修改會影響 5 個直接調用者
    
    #### upsert_flow
    - **Description**: Upsert 操作流程
    - **Key Symbols**: ModelBase::upsert(), PdoConn::SQLOnDupeKeySet()
    - **Impact**: 修改會影響 3 個直接調用者
    
    ---
    
    ## 1. Relevant Code-Specs
    
    ### 1.1 ModelBase Class Guidelines
    - **File**: `.trellis/spec/codespec/classes/001-class-modelbase.md`
    - **Score**: 86/100
    - **Bucket**: implement
    - **Reason**: PRD requires batch insert operations
    - **Dimensions**: intent=90, requirement=85, technical=80, dependency=85
    
    ## 2. Code Patterns Found
    
    ### 2.1 ModelController create flow
    - **Example**: `lib/model/ModelController.php:210`
    - **Why Follow**: Existing controller orchestration pattern
    - **Confidence**: 84/100
    
    ## 3. Files to Modify
    
    ### 3.1 must_modify (High Confidence >= 80)
    
    #### lib/model/ModelBase.php
    - **Change**: Add batch insert method for media import
    - **Confidence**: 92/100
    - **Evidence**: PRD Goal mentions batch insert operations
    
    #### tests/sql/ModelBase.test.php
    - **Change**: Add SQL smoke tests for batch insert
    - **Confidence**: 88/100
    - **Evidence**: AGENTS.md Testing Philosophy requires SQL verification
    
    ### 3.2 candidate (Medium Confidence 50-79)
    
    #### lib/model/ModelController.php
    - **Change**: Update create() to support batch operations
    - **Confidence**: 63/100
    - **Evidence**: Dependency on ModelBase changes
    
    ## 4. Technical Notes
    - <note 1>
    - <note 2>
    
    ## 5. Suggested Scope
    - **Scope**: <single_word>
    
    ## Auto-Inject Status
    - Code-Specs injected: 2 (implement: 1, check: 1)
    - Code Patterns injected: 1 (implement)
    - task.json relatedFiles updated: 2
    ```
    
    **research-trace.jsonl** (Execution Trace)
    ```jsonl
    {"step": "pre-hook", "timestamp": "2026-03-14T10:00:00+08:00", "action": "enriched-query-generated", "details": {"dev_type": "backend", "goal": "..."}}
    {"step": "research-agent", "timestamp": "2026-03-14T10:00:05+08:00", "action": "subagent-called", "details": {"output_file": "research-agent.raw.md"}}
    {"step": "parse", "timestamp": "2026-03-14T10:00:10+08:00", "action": "json-parsed", "details": {"code_specs": 3, "code_patterns": 2, "files_to_modify": 3}}
    {"step": "inject", "timestamp": "2026-03-14T10:00:15+08:00", "action": "auto-inject-executed", "details": {"implement": 2, "check": 1}}
    {"step": "metadata", "timestamp": "2026-03-14T10:00:20+08:00", "action": "task.json-updated", "details": {"relatedFiles_count": 2}}
    ```

5. **自動注入 (Auto-Inject)**
    
    **Code-Specs 注入**
    ```bash
    # 過濾高信心記錄（score >= 75）且非 legacy
    jq -c 'select(.score >= 75 and .is_legacy != true)' "$TASK_DIR/research-results.jsonl" | while read -r line; do
      SPEC=$(echo "$line" | jq -r '.path')
      BUCKET=$(echo "$line" | jq -r '.bucket')
      REASON=$(echo "$line" | jq -r '.reason')
      
      # 冪等性檢查
      if [ -f "$TASK_DIR/${BUCKET}.jsonl" ]; then
        if grep -q "\"file\": \"$SPEC\"" "$TASK_DIR/${BUCKET}.jsonl" 2>/dev/null; then
          echo "→ 已存在：$SPEC ($BUCKET)"
          continue
        fi
      fi
      
      # 執行注入
      echo "→ 新增 Code-Spec: $SPEC → $BUCKET"
      python3 ./.trellis/scripts/task.py add-context "$TASK_DIR" "$BUCKET" "$SPEC" "$REASON"
    done
    ```
    
    **Code Patterns 注入**
    ```bash
    # 注入所有 code patterns 到 implement bucket
    # 從 research-agent.raw.md 解析 code_patterns
    # 或使用解析後的 intermediate JSON
    
    # 範例（假設已解析到 code-patterns.jsonl）:
    if [ -f "$TASK_DIR/code-patterns.jsonl" ]; then
      while read -r line; do
        PATTERN_PATH=$(echo "$line" | jq -r '.example_path')
        PATTERN_NAME=$(echo "$line" | jq -r '.name')
        REASON="Code Pattern: $PATTERN_NAME"
        
        # 冪等性檢查
        if [ -f "$TASK_DIR/implement.jsonl" ]; then
          if grep -q "\"file\": \"$PATTERN_PATH\"" "$TASK_DIR/implement.jsonl" 2>/dev/null; then
            echo "→ 已存在：$PATTERN_PATH (pattern)"
            continue
          fi
        fi
        
        echo "→ 新增 Code Pattern: $PATTERN_PATH → implement"
        python3 ./.trellis/scripts/task.py add-context "$TASK_DIR" "implement" "$PATTERN_PATH" "$REASON"
      done < "$TASK_DIR/code-patterns.jsonl"
    fi
    ```

6. **更新 task.json.relatedFiles**
    
    **安全更新協議**
    ```bash
    # JSONL 格式不能用 jq '.[]' 直接處理，必須逐行讀取
    MUST_MODIFY_PATHS=""
    while IFS= read -r line; do
      if [ -n "$line" ]; then
        CATEGORY=$(echo "$line" | jq -r '.category')
        FILE_PATH=$(echo "$line" | jq -r '.path')
        if [ "$CATEGORY" = "must_modify" ] && [ -n "$FILE_PATH" ]; then
          MUST_MODIFY_PATHS="$MUST_MODIFY_PATHS $FILE_PATH"
        fi
      fi
    done < "$TASK_DIR/files-to-modify.jsonl"
    
    if [ -n "$MUST_MODIFY_PATHS" ]; then
      echo "→ 更新 task.json.relatedFiles"
      
      # 讀取現有 task.json
      if [ -f "$TASK_DIR/task.json" ]; then
        # 讀取現有 relatedFiles
        EXISTING=$(jq -c '.relatedFiles // []' "$TASK_DIR/task.json")
        
        # 建立 merged 陣列（保序去重）
        MERGED=$EXISTING
        for FILE_PATH in $MUST_MODIFY_PATHS; do
          # 檢查是否已存在
          if ! echo "$EXISTING" | jq -e --arg p "$FILE_PATH" 'index($p)' >/dev/null 2>&1; then
            # 新增到陣列
            MERGED=$(echo "$MERGED" | jq --arg p "$FILE_PATH" '. + [$p]')
          fi
        done
        
        # 更新 task.json
        jq --argjson rf "$MERGED" '.relatedFiles = $rf' "$TASK_DIR/task.json" > "$TASK_DIR/task.json.tmp"
        if [ $? -eq 0 ]; then
          mv "$TASK_DIR/task.json.tmp" "$TASK_DIR/task.json"
          echo "✓ task.json.relatedFiles 更新成功 (total: $(echo "$MERGED" | jq 'length'))"
        else
          echo "⚠️ 警告：task.json 更新失敗，保留原檔案"
          rm -f "$TASK_DIR/task.json.tmp"
        fi
      else
        echo "⚠️ 警告：task.json 不存在，跳過 relatedFiles 更新"
      fi
    else
      echo "ℹ️ 無 must_modify 檔案，跳過 task.json 更新"
    fi
    ```
    
    **錯誤處理**
    - 更新失敗：**fail-soft**（不回滾其他輸出）
    - 在 research-report.md 記錄 `metadata_update: failed`
    - 保留所有產物

**Bucket Decision Logic**

LLM 根據任務類型與內容自動分類：

- **check（檢查類）**: 測試規範、驗證相關
  - LLM 判斷：Code-Spec 是否涉及測試框架、驗證流程、品質檢查
  
- **debug（除錯類）**: 修復、除錯任務
  - LLM 判斷：Code-Spec 是否涉及錯誤處理、除錯技巧、問題排查
  
- **implement（實作類）**: 預設分類
  - LLM 判斷：Code-Spec 或 Code Pattern 是否提供核心實作指導、API 使用範例
  
- **report-only（僅報告）**: Legacy 反模式
  - LLM 判斷：Code-Spec 位於 legacy/目錄或標記為 DEPRECATED
  - 嚴禁注入 implement bucket，僅出現在 research-report.md

**Legacy 反模式特別處理**：
- **僅出現在 research-report.md**（不注入 implement bucket）
  - research-report.md: 標記「ANTI-PATTERN - AVOID」，提供歷史教訓
  - implement.jsonl: **嚴禁**包含 legacy 路徑（符合 AGENTS.md:195）
  - check.jsonl: 可選，僅當明確標記 `legacy_check_only` 時才注入

**Error Handling**

- **Current task 未設定**: 退出並提示執行 `task.py start <change-id>`
- **PRD 不存在**: 退出並提示先執行 `/trellis-brainstorm`
- **PRD 未最終化**: 警告並退出，提示主上將 PRD 標記為 finalized
- **Research agent 失敗**: 保留原錯誤輸出到 `research-agent.raw.md`，不吞錯
- **JSON 解析失敗**: Fallback 到 markdown parser，仍失敗則產空結果
- **無匹配結果**: 輸出空結果集，建議檢查 PRD 描述是否清晰
- **Auto-inject 重複**: 冪等性檢查，跳過已存在的 entries
- **task.json 更新失敗**: Fail-soft，記錄 warning，保留其他產物
- **目錄不存在**: 警告並跳過

**Output Files**

- **Code-Specs**: `.trellis/tasks/<change-id>/research-results.jsonl`
- **Files to Modify**: `.trellis/tasks/<change-id>/files-to-modify.jsonl` (NEW)
- **Human Report**: `.trellis/tasks/<change-id>/research-report.md`
- **Trace**: `.trellis/tasks/<change-id>/research-trace.jsonl`
- **Diagnostics**: `.trellis/tasks/<change-id>/research-diagnostics.jsonl`
- **Raw Output**: `.trellis/tasks/<change-id>/research-agent.raw.md`
- **Context**: `.trellis/tasks/<change-id>/implement.jsonl`, `check.jsonl`, `debug.jsonl` (auto-inject)
- **Metadata**: `.trellis/tasks/<change-id>/task.json` (relatedFiles updated)

**Reference**

- Task Management: `.trellis/scripts/task.py`
- Research Agent: `.opencode/agents/research.md`
- **Inherited from**: `trellis-plan.md Step 2` (`.opencode/agents/trellis-plan.md:193-227`)
- **Inherited from**: `start.md Step 5` (`.opencode/commands/trellis/start.md:190-217`)
- Governance: `AGENTS.md` (DB subdomain)
- Testing Philosophy: `db/vendor/php.utils_db/trunk/AGENTS.md` §Testing Philosophy
- Legacy Policy: `AGENTS.md` §棄案外移與隔離 (Line 195)

### 參考類別 (僅供 LLM 參考，非關鍵字匹配)

**核心類別**：ModelBase, ModelController, PdoConn, ModelUtil, ModelSelectList

**DB 契約**：advisory lock, composite PK, dialect abstraction

**工具**：generator v2, codegen

**測試**：SQL-only framework, smoke tests

**遺棄標記**：CDb, generator v1

<!-- TRELLIS:END -->
