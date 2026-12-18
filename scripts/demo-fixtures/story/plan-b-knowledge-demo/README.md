# 鏡匣：Plan B 對照書（舊版，自由文字）

這本書保留現行契約的自由文字形狀，用來與 `../plan-b-knowledge-demo-typed` 對照：

- 角色認知是 `beliefs: ["館長只是失蹤"]` 這種字串陣列。
- 讀者認知放在 timeline 的 `reader_belief` 與 `reveal_status`。
- 世界觀事實自己又有一份 `world.facts[].statement` 與 reveal 狀態。
- `tracking-knowledge`、`tracking-secret`、`personal.secrets` 各記一次。

跑法：

```text
node packages/knowledge/oh-story/skills/story-long-write/scripts/knowledge_report.js --book scripts/demo-fixtures/story/plan-b-knowledge-demo --chapter 3
```

它會顯示同一件事在五個地方有五種表示，且 `knowledge_report` 只讀得到其中三個來源。型別化的改版與完整審查見 `../plan-b-knowledge-demo-typed/README.md`。
