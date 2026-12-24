# build-kit key-tree walker

把一份 kind／module schema 走成「完整鍵路徑議程」，供 grill-flow 逐段問答。判定權威只有兩份：完整鍵路徑 `field-glossary.json`（layer 與 zh）與本 kit 的 `persona-map.md`（部門歸屬）。

## 程序

1. 選 schema：builder 指定一個 `$id`（例：`oh-story/module/character/v1`）；可用 `--scope /$defs/Character.Profile` 只走一棵子樹。
2. 走路：沿 `properties`、`$defs`、`allOf`／`anyOf`／`oneOf`／`items` 遞迴，記 `$id#/<json-pointer>/properties/<鍵>` 形式的完整路徑（與 `annotate-oh-story-schemas.mjs` 同一口徑）。
3. 分層：查 glossary。`layer: identity` → 自動生成段（不問作者）；`dramaturgy`／`r18`／`ck3_shape` → 該部門問題池，帶 `zh` 與 `examples` 當擬稿；查無條目 → `unreviewed`，整段停。
4. 分部門：從該路徑往上找最近一個有映射行的 `$defs` 名，落到 persona-map 的主責部門；頂層信封歸 `envelope`（自動生成段）。
5. 外部引用：`$ref` 指向另一個 module 或 core 片段時，標成 `externals`；跨 module 交給對應 builder，core 的信封與身分片段由工具 mint 或既有共用片段處理，不在本輪展開。
6. 輸出：`build-key-tree/v1` JSON（見下），`--check` 時有任何 `unreviewed` 就 exit 1。

## 輸出契約

```text
{
  "schema": "build-key-tree/v1",
  "kind": "<$id>",
  "scope": "<pointer 或 $>",
  "departments": [
    {
      "department": "<persona-map 的 department>",
      "persona": "<職稱>",
      "card": "<roles/ 的檔名>",
      "status": "ready | new | planned",
      "identity_paths": ["<完整鍵路徑>"],
      "guide_paths": [{ "path": "<完整鍵路徑>", "layer": "<dramaturgy|r18|ck3_shape>", "zh": "<glossary zh>", "examples": [] }]
    }
  ],
  "blocked": [{ "department": "<…>", "card": "<缺卡檔名>", "reason": "planned card not drafted" }],
  "externals": [{ "path": "<完整鍵路徑>", "ref": "<$ref 字串>" }],
  "unreviewed": ["<完整鍵路徑>"]
}
```

## 界線

- 走路器是唯讀工具：不改 schema、不改 glossary、不寫書；輸出只是議程。
- 擬稿是範例不是答案：`examples` 只當作者改稿的起點，不得未經作者回填就落盤。
- 議程必須可重算：同一份 schema 與 glossary 重跑輸出逐位元組相同；鍵序依 persona-map 部門順序、層內依路徑排序。
