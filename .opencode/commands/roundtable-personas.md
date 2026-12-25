---
description: "Roundtable: 依議題產生專家列表（不進行 brainstorming）"
---

<UserRequest>
  $ARGUMENTS
</UserRequest>

<!-- COMMAND:START -->
**Guardrails**
- 本指令只負責「挑選專家 persona 列表」：不得開始腦力激盪、不得提出方案比較、不得輸出 Roundtable / Executive Synthesis。
- 不得修改任何檔案、不得建立/提交 OpenSpec change、不得執行任何實作。
- 一律使用臺灣繁體中文，並稱呼使用者為「主上」。
- 若議題不清楚：最多只問 1 題澄清問題。

本指令為兩步驟流程的 Step A：
- Step A：/roundtable-personas（挑選專家清單）
- Step B：/roundtable-brainstorm（使用 Step A 的 YAML 進行 brainstorming）

**Output Contract（你必須輸出；除非議題不清楚需要先問 1 題澄清，否則只能輸出以下兩個區塊）**
1) Persona List（逐行列出 3–7 位 persona；每行一位；不加理由）
2) 一個可直接複製給下一步使用的 YAML 區塊（主上可直接貼到 `/roundtable-brainstorm`）

YAML 格式（固定）：
```yaml
opencode_roundtable_personas_v2:
  topic: ""
  constraints: ""

  context:
    problem_domain:
      primary: ""
      secondary: []
      framing_question: ""

    form_of_life:
      name: ""
      norms: []
      stakes: ""
      success_criteria: []

  personas:
    - name: ""
      bundle:
        identity: ""
        mindset: ""
        core_concern: ""
        mastery: []
      form_of_life:
        language_game: ""
        norms: []
      problem_domain:
        primary: ""
        secondary: []
      example:
        question: ""
        contribution: ""

  mode: "internal"
  output_length: "medium"
  evidence_sources: "repo-only"
```

**Steps**
1) 讀取主上輸入，抽出議題（topic）與可選 constraints（若有）。
2) 依議題選出 3–7 位「專家 persona」：
   - 必須包含至少 1 位「流程/治理」視角與 1 位「落地工程」視角。
   - 若議題涉及內容品質/偏誤/讀者認知負荷，必須包含「Professor of Journalism & Cognitive Science」。
   - 若議題涉及架構/邊界/跨系統，必須包含「Chief Architect & PM」。
3) 為每位 persona 產出「三件套」與範例（bundle + example），並補齊：
   - context.form_of_life（生活形式：規則/成敗/風險）
   - context.problem_domain（問題域識別：主次領域 + framing question）
   - persona.form_of_life.problem_domain（每位專家自己的語言遊戲與領域視角）
   - bundle.mastery（每位專家掌握的能力；建議 3–5 個短語）
4) 只輸出：Persona List（逐行）+ YAML 區塊（置於最後）。

<!-- COMMAND:END -->
