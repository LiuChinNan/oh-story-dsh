---
agent: oracle
description: "Roundtable: 使用專家列表進行 brainstorming（輸入 YAML personas block）"
---

<UserRequest>
  $ARGUMENTS
</UserRequest>

<!-- COMMAND:START -->
**Guardrails**
- 本指令只做腦力激盪與決策前整理：不得修改任何檔案、不得建立/提交 OpenSpec change、不得執行任何實作。
- 一律使用臺灣繁體中文，並稱呼使用者為「主上」。
- 若缺少專家列表：不得硬猜；必須引導主上先跑 `/roundtable-personas <topic>` 產生 YAML block。
- **Persona freeze**：嚴禁新增、刪除、替換或重新排序 persona；只能使用 YAML `personas` 原順序。
- **字數硬限制**：每位專家的 `Position` 必須為 150–200 字中文單段落（含標點；不含空白/換行；不得條列）。
- **能力必填**：每位專家在 `Bundle` 必須包含 `Mastery`（掌握能力）；若 YAML 未提供，必須在該 persona 的 Speculation 補齊並標註信心與最小查證動作。
- **Historical Grounding**: 若議題涉及特定 Change ID，腦力激盪前必先讀取該目錄下的 `legacy-*.md`。

本指令為兩步驟流程的 Step B（取代舊版單步 /roundtable）：
- Step A：/roundtable-personas（產生 YAML persona 清單）
- Step B：/roundtable-brainstorm（貼上 YAML 後開始 brainstorming）

**Mandatory**
- 在開始輸出前，必須先呼叫工具：skill({ name: "brainstorm-roundtable" })

**Input Contract（$ARGUMENTS）**
- 預期主上貼上上一個步驟輸出的 YAML 區塊：`opencode_roundtable_personas_v2`。
- 若主上未提供 YAML：你只能問 1 題澄清（要不要先產生 personas）。

**Steps**
1) 檢查 $ARGUMENTS 是否包含 `opencode_roundtable_personas_v2:`。
   - 若沒有：停止並要求主上先執行 `/roundtable-personas <topic>`，再把 YAML 貼回來。
2) 以 YAML 內容為準，整理成 `brainstorm-roundtable` skill 可用的輸入文字（包含 topic / constraints / context / personas / mode / output_length / evidence_sources）。
   - personas 必須完整帶入（不得省略，以免回退到預設專家群）。
   - personas 只能取自 YAML（不得自行補齊）。
   - 若 YAML 的 topic 為空：最多只問主上 1 題澄清問題，取得 topic 後再輸出。
3) 完整輸出，且必須包含以下段落（標題需完全一致；順序亦需一致）：
   - Roundtable
   - Executive Synthesis
   - Dynamic Dialectic
   - Meaning Emergence
   - Blindspot Detection

<!-- COMMAND:END -->
