# Trellis Brainstorm V2.0 CLI

**版本**: V2.0 (Extend & Inherit + Master Personas)

**核心哲學**: Master Personas 是 Vantage Point，不是 Add-on Step

---

## 1. Overview

Trellis Brainstorm V2.0 是一個互動式 CLI 工具，協助主上在實作任務前進行結構化的需求思考與範圍定義。

### V2.0 vs Original (V1.0)

| 比較維度 | Original (brainstorm.md) | V1.0 | V2.0 |
|----------|--------------------------|------|------|
| **職責** | 完整 brainstorm 流程 | 唯做 Roundtable | Roundtable + 完整 brainstorm |
| **Master 角色** | 無 | 末端專家 | 全局視角驅使者 |
| **Step -1** | ❌ 無 | ❌ 無 | ✅ Master Pre-Flight |
| **Step 4.5** | ❌ 無 | ❌ 無 | ✅ Masters' Collective Expansion |
| **內嵌完整度** | ✅ Step 0-8 | ❌ 無 | ✅ Step 0-8 完整內嵌 |
| **Fallback** | N/A | ❌ 要求 /trellis-init | ✅ 警告 → 跳過 → 繼續 |
| **執行方式** | 手動遵循文件 | 手動遵循文件 | ✅ CLI 自動引導 |

**V2.0 關鍵改進**:
- 完整內嵌原有 `trellis/brainstorm.md` 的所有功能（Step 0-8）
- 加入 Master Personas 作為**全局視角驅使者**
- 透過大師們的多維視角，在主上思考上協助「想大」（think big）
- 提供優雅的退化機制：無 Persona 時自動跳過 Roundtable 並繼續原流程

---

## 2. Installation/Setup

### 前置需求

- Python 3.7+
- PyYAML 套件

### 安裝步驟

```bash
# 1. 安裝 PyYAML（若尚未安裝）
pip3 install PyYAML

# 2. 確認 TEAM.yaml 存在（可選，但建議）
# TEAM.yaml 應位於專案根目錄，定義團隊結構
ls TEAM.yaml

# 3. 確認 .trellis/scripts/task.py 可用
python3 ./.trellis/scripts/task.py --help
```

### 可選：載入團隊定義

若希望啟用 Master Personas 功能，請先執行：

```bash
/trellis-init
```

這會載入 `TEAM.yaml` 並建立必要的 session context。

---

## 3. Usage

### 基本用法

```bash
# 進入 CLI 目錄
cd .opencode/commands/trellis-brainstorm

# 執行 brainstorm（指定主題）
python3 cli.py "re-design: trellis-brainstorm V2.0"

# 或簡短主題
python3 cli.py "add user authentication"
```

### 環境變數（可選）

```bash
# 設定專案根目錄（預設為 php.utils_db/trunk）
export PROJECT_ROOT="/path/to/your/project"
python3 cli.py "your topic"
```

---

## 4. Workflow Steps

### Step -1: Master Pre-Flight (Persona 偵測 + 視角啟動)

**目的**: 在主上的 brainstorm 開始之前，立即啟動大師視角。

**流程**:
1. 檢查 `TEAM.yaml` 是否存在
2. 若存在：載入並印出參與的大師名單（Global + Local Personas）
3. 若不存在：發出警告，跳過 Roundtable，繼續標準流程

**關鍵**: 此步驟不改變後續流程，只設定視角模式。

---

### Step 0: Ensure Task Exists

**目的**: 確保 task 目錄與 PRD 檔案存在。

**流程**:
1. 從主上的訊息中萃取臨時工作標題
2. 自動建立 task 目錄（`.trellis/tasks/<slug>/`）
3. 建立/種子 `prd.md` 檔案（包含 Goal、已知事實、假設、開放問題等）

**輸出**: `.trellis/tasks/<slug>/prd.md`

---

### Step 1: Auto-Context

**目的**: 在問任何問題之前，自行搜集上下文。

**檢查清單**:
- 識別可能受影響的模組/檔案
- 尋找既有模式（相似功能、慣例、錯誤處理風格）
- 檢查 config、scripts、現有的命令定義
- 記錄限制條件（runtime、依賴政策、build 工具）

**輸出**: 更新 PRD 的 `What I already know` 與 `Technical Notes`

---

### Step 2: Classify Complexity

**目的**: 根據任務複雜度調整 brainstorming 深度。

| 複雜度 | 標準 | 處理 |
|--------|------|------|
| **Trivial** | 單行修復、typo、明顯修改 | 跳過 brainstorm，直接實作 |
| **Simple** | 目標明確、1–2 個檔案、範圍定義清楚 | 確認問題 1 個，進入 Step 5 |
| **Moderate** | 多個檔案、有些模糊 | 輕量 brainstorm（2–3 個高價值問題） |
| **Complex** | 模糊目標、架構選擇、多個路徑 | 完整 brainstorm 所有步驟 |

**互動**: 主上選擇複雜度分類（1-4）

---

### Step 3: Question Gate

**目的**: 在問任何問題之前，跑這個閘門。

**三道守門**:
- **Gate A**: 能否從代碼/配置/文件/研究推導？→ 不問，先調查
- **Gate B**: 是否是 meta/懶惰問題？→ 不問，直接採取行動
- **Gate C**: 是否是 Blocking 或 Preference 問題？→ 只問這兩類

---

### Step 4: Research-first Mode

**目的**: 對於技術選擇，先研究再問用戶。

**觸發條件**:
- 任務涉及選擇 approach、library、protocol、framework
- 主上要求 "best practice"、"how others do it"、"recommendation"
- 主上無法合理枚舉選項

**流程**:
1. 識別 2–4 個可比較的工具/模式
2. 摘要共同慣例及其存在原因
3. 將慣例映射到我們的 repo 限制
4. 產出 2–3 個可行的 approach 給我們的專案

---

### Step 4.5: Masters' Collective Expansion (V2.0 新增)

**目的**: 在 Expansion Sweep (Step 5) 之前，先讓每位大師提供三維視角。

**三維視角**:
1. **Future Evolution** (未來演進)
2. **Related Scenarios** (相關情境)
3. **Failure & Edge Cases** (失敗情境)

**流程**:
1. 每位大師獨立提出三維視角
2. 統合大師視角後的 Expansion Choice
3. 主上選擇 MVP 範圍邊界

**優雅退化**: 若無 Persona，自動跳過此步驟並繼續。

---

### Step 5: Expansion Sweep (DIVERGE)

**目的**: 在能摘要目標之後，主動擴大思考然後收斂。

**擴張類別**:
1. 未來演化 (Future Evolution)
2. 關聯場景 (Related Scenarios)
3. 失敗邊界 (Failure & Edge Cases)

**互動**: 主上針對每類別輸入想法，最後選擇 MVP 範圍。

**輸出**: 更新 PRD 的 `Expansion Sweep Results` 區塊

---

### Step 6: Q&A Loop (CONVERGE)

**目的**: 透過一次一個問題的方式收斂需求。

**規則**:
- 每次一個問題
- 盡可能提供多選
- 在主上的每個答案之後：
  - 立即更新 PRD
  - 將已回答的項目從 `Open Questions` → `Requirements`
  - 更新 `Acceptance Criteria` 為可測試的 checkbox

**問題優先順序**:
1. MVP 範圍邊界（包含什麼/排除什麼）
2. 偏好決定（在呈現代具體選項後）
3. 失敗/邊緣行為（只對 MVP 關鍵路徑）
4. 成功指標 & Acceptance Criteria

---

### Step 7: Propose Approaches + ADR-lite

**目的**: 提出 2-3 個 approach 並記錄決策。

**流程**:
1. 描述 2-3 個可行的 approach（名稱、如何運作、優點、缺點）
2. 主上選擇偏好方向
3. 記錄 ADR-lite（Context、Decision、Consequences）

**輸出**: 更新 PRD 的 `Decision (ADR-lite)` 區塊

---

### Step 8: Final Confirmation

**目的**: 用結構化摘要確認完整需求。

**確認內容**:
- Goal（一句話）
- Requirements（清單）
- Acceptance Criteria（可測試的 checkbox）
- Definition of Done
- Out of Scope
- Technical Approach
- Implementation Plan（分解為小 PRs）

**輸出**: 更新 PRD 的 `Final Confirmation` 區塊

---

## 5. V2.0 Features

### Master Persona Roundtable

**概念**: Master Personas 是**Vantage Point**，不是 Add-on Step。

**參與角色**:
- **Global Union Personas (3 位)**:
  1. Workflow Master (🧭)
  2. Chief Architect & PM (👨‍💻)
  3. Full-Stack Engineer (🛠)
- **Local Master Personas (1 位)**:
  - 根據子域自動載入（如 Database Schema Steward）

**介入時機**:
- **Step -1**: 前啟動視角（偵測 + 啟動）
- **Step 4.5**: 想大視角（DIVERGE 前意識主張）

---

### Graceful Fallback

**設計**: 無 Persona → 警告 → 跳過 Roundtable → 繼續原流程

**行為**:
1. 偵測未找到 `TEAM.yaml`
2. 發出黃色警告訊息
3. 自動跳過 Step -1 與 Step 4.5 的 Roundtable
4. 繼續執行 Step 0-8 的標準流程

**好處**: 即使未設定團隊定義，CLI 仍可正常運作。

---

## 6. File Structure

```
.opencode/commands/trellis-brainstorm/
├── cli.py                  # CLI 入口點（解析參數、初始化 runner）
├── brainstorm_runner.py    # 核心執行器（實作 Step -1 到 Step 8）
└── README.md               # 本文檔
```

### cli.py

**職責**:
- 解析 command-line 參數
- 初始化 `BrainstormRunner`
- 處理例外與錯誤訊息
- 印出開頭與結尾訊息

**依賴**:
- `argparse` (標準庫)
- `yaml` (PyYAML)
- `brainstorm_runner` (同目錄)

---

### brainstorm_runner.py

**職責**:
- 實作完整的 Step -1 到 Step 8 流程
- 處理與 `task.py` 的互動
- 讀取/寫入 PRD 檔案
- 處理 TEAM.yaml 載入
- 管理互動式輸入

**類別**: `BrainstormRunner`

**主要方法**:
- `__init__(topic, project_root)`: 初始化
- `run()`: 執行完整流程
- `step_minus_one()`: Master Pre-Flight
- `step_zero()`: Ensure Task Exists
- `step_one()`: Auto-Context
- `step_two()`: Classify Complexity
- `step_three()`: Question Gate
- `step_four()`: Research-first Mode
- `step_four_point_five()`: Masters' Collective Expansion
- `step_five()`: Expansion Sweep
- `step_six()`: Q&A Loop
- `step_seven()`: Propose Approaches
- `step_eight()`: Final Confirmation

---

## 7. Example Output

### 完整 Session 範例

```
🎯 開始 Brainstorm: re-design: trellis-brainstorm V2.0
============================================================

=== Step -1: Master Pre-Flight 

✅ 成功載入團隊定義

**Global Union Personas (3 位):**
  1. Workflow Master
  2. Chief Architect & PM
  3. Full-Stack Engineer
**Local Master Personas (1 位):**
  1. Database Schema Steward
--------------------
共 4 位大師將參與本次視角驅動的 thought 旅程

=== Step 0: Ensure Task Exists 

✅ 任務目錄建立完成
   目錄：/path/to/.trellis/tasks/03-14-re-design-trellis-brainstorm-v

=== Step 1: Auto-Context 

🔍 **自動收集背景資訊...**

   ✅ PHP 專案
   ✅ 發現 spec 文件
   ✅ PRD 更新完成

=== Step 2: Classify Complexity 

📊 **請對本次任務的複雜度進行分類：**

複雜度分類標準：
  | 複雜度   | 標準                           | 處理方式                        |
  |----------|--------------------------------|--------------------------------|
  | Trivial  | 單行修復、typo、明顯的修改     | 跳過 brainstorm，直接實作       |
  | Simple   | 目標清晰，1-2 檔案，範圍明確定 | 只問 1 個確認問題，進入 Step 5 |
  | Moderate | 多個檔案，有一定模糊性         | 問 2-3 個高價值問題，完整流程   |
  | Complex  | 目標模糊，架構選擇，多方案     | 完整 brainstorm 所有步驟       

  1. Trivial
  2. Simple
  3. Moderate
  4. Complex

請輸入選項 (1-4): 4
✅ 已設定複雜度：COMPLEX

=== Step 3: Question Gate 

🚪 問題守門機制

在問任何問題之前，必須經過三道守門機制：
  Gate A — 能否從代碼/配置/文件/研究推導？→ 不問，先調查
  Gate B — 是否是元問題/懶惰問題？→ 不問，直接採取行動
  Gate C — 是否是 Blocking 或 Preference 問題？→ 只問這兩類

=== Step 4: Research-first Mode 

📚 研究優先模式

對於技術選擇，先研究再問用戶。

是否進入研究優先模式？(y/n): y
...

=== Step 4.5: Masters' Collective Expansion 

🎭 大師集思會：3D 視角擴展

每位大師將從三個維度提供專業視角：
  1. 演化的視角 (Future)
  2. 關聯場景 (Related)
  3. 失敗邊界 (Failure)

...

=== Step 8: Final Confirmation 

✅ 最終確認
這裡是完整需求的理解摘要：
Goal (一句話): re-design trellis-brainstorm to V2.0
...

🎉 Brainstorm 完成！
📄 PRD 文件位置：/path/to/.trellis/tasks/03-14-re-design-trellis-brainstorm-v/prd.md

接下來可以開始實作：
  1. 閱讀 PRD 確認需求
  2. 執行 /trellis:start 啟動實作流程

---
提示：使用 /trellis:finish-work 完成任務後再提交
```

---

## 8. Troubleshooting

### 問題 1: `ModuleNotFoundError: No module named 'yaml'`

**原因**: 未安裝 PyYAML 套件

**解決方案**:
```bash
pip3 install PyYAML
```

---

### 問題 2: `未找到 TEAM.yaml` 警告

**原因**: 專案根目錄沒有 `TEAM.yaml` 文件

**解決方案**:
```bash
# 選項 A: 執行 /trellis-init 自動建立
/trellis-init

# 選項 B: 手動建立 TEAM.yaml（可選）
# 若不載入，CLI 會自動跳過 Roundtable 並繼續標準流程
```

---

### 問題 3: `Failed to retrieve task directory from .current-task`

**原因**: `task.py create` 命令未成功寫入 `.current-task` 檔案

**解決方案**:
```bash
# 檢查 task.py 是否可執行
python3 ./.trellis/scripts/task.py --help

# 手動檢查 .current-task 檔案
cat .trellis/.current-task

# 若不存在，手動建立 task 目錄並設定
mkdir -p .trellis/tasks/<slug>
echo ".trellis/tasks/<slug>" > .trellis/.current-task
```

---

### 問題 4: 互動輸入卡住或無回應

**原因**: CLI 等待用戶輸入，但 stdin 未正確連接

**解決方案**:
- 確保在終端機（非 IDE 內嵌終端機）執行
- 檢查是否有其他程式占用 stdin
- 嘗試使用 `script` 命令記錄 session：
  ```bash
  script -c "python3 cli.py <topic>" session.log
  ```

---

### 問題 5: PRD 檔案未正確寫入

**原因**: 權限問題或路徑錯誤

**解決方案**:
```bash
# 檢查 .trellis/tasks/ 目錄權限
ls -la .trellis/tasks/

# 檢查 prd.md 是否存在
cat .trellis/tasks/<slug>/prd.md

# 若路徑錯誤，設定 PROJECT_ROOT 環境變數
export PROJECT_ROOT="$(pwd)"
python3 cli.py <topic>
```

---

## Related Commands

| Command | 何時使用 |
|---------|----------|
| `/trellis:start` | Entry point 觸發 brainstorm |
| `/trellis:finish-work` | 實作完成後 |
| `/trellis:update-spec` | 若新模式在實作期間出現 |
| `python3 cli.py <topic>` | 直接執行 brainstorm CLI |

---

## References

- **Original**: `.opencode/commands/trellis/brainstorm.md` (完全內嵌來源)
- **V1.0**: `.opencode/commands/trellis-brainstorm.md` (本檔案前版本)
- **Workflow**: `.trellis/workflow.md`
- **Team Definition**: `./TEAM.yaml` (loaded by /trellis-init)

---

## License

Copyright © 2026 內閣大學士 (Grand Secretariat)

This tool is part of the `neige-gazette` project.
