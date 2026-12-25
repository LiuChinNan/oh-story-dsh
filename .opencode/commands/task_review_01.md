Ask @oracle to use 第一性原則、對抗性審查，以及 `geju`, `goudi`, 
`frontier-simplify-review`, `frontier-simplify-audit`, 
`code-review-and-quality` skills and `.agents/skills/*` proper skills and 
global proper skills to do code review and architure review over 
local modifies ( Ask @oracle to read `git diff` itself) based on our coding style and focus to current task:
0. do read `./AGENTS.md` and follow ALL RULES
1. 找不出來，空想的 error 不參與決策。這一條我寫在 `AGENTS.md` 中的

1. My target tech stacks, Do follow their Best Practices.
```markdown
## 語言與工具鏈

- **Python >=3.10**，`requires-python` 由 pyproject.toml 宣告
- **uv** 依賴/虛擬環境管理（`uv sync`、`uv run trans-novel ...`），**hatchling** 建置（版本取自 VCS）
- **ruff** lint（E/W/F/I，line-length 100；E501 豁免中文 prompt 字面量）+ **pytest** + **pre-commit**
- 文件與 docstring 全中文，程式識別符保留英文（`.trellis/spec/backend/index.md` 規範）

## 分層架構（feature-first，agent 模式）

```
cli.py ──> config.py ──> pipeline/orchestrator.py
              │
              ├─ ingest/     格式解析（epub/fb2/txt/html/pdf→MinerU）
              ├─ llm/       LLMClient 抽象（provider 分層 + tenacity 重試）
              ├─ agents/    LLM 業務代理（translator/reviewer/polisher/...）
              ├─ glossary/  術語庫（sqlite3，僅此用 DB）
              ├─ assemble/  回填原格式 + 匯出（epub/txt/html/md/pdf，mono/bilingual）
              └─ postprocess/ 中文全角標點規範化
```

## 關鍵契約（勿違背）

- **持久化**：正文/狀態全 **JSON**（`state/<book>/`，`write_json_atomic` 原子寫，`.run.lock` 跨進程鎖）；**sqlite3 僅用於術語庫**（`glossary.db`）。`manifest.json` 為斷點續跑 SSOT。
- **資料模型**：`Document → Chapter → Segment`，pydantic v2 + `to_dict/from_dict`；Segment 含 `index/source/kind/anchor/resource_href`。
- **LLM 契約**：`LLMClient.complete(messages, tier, json_mode, max_tokens, stage)`；tier 三檔 strong/cheap/fast；多 provider（deepseek/openai/openrouter/gemini/ollama/vllm/openai-compatible/fake）。
- **重試**：僅 408/409/429/5xx + 網路/超時可重試（`Retry-After` 優先）；URL/TLS/協定錯立即失敗；`x-should-retry` 可覆蓋。
- **Agent 契約**：`Agent._ask_json/_ask_text` 失敗回退預設值，不讓單一 LLM 失敗中斷管線。
- **對齊保證**：polish 等長契約、批內翻譯對齊——結構性錯誤 abort 而非靜默寫入未潤色文字。
```
2. Make max effofts to make highend architecture clean, make max efforts
     to refactor architecture to clean. You are AI model, not human, you will
     take most hard work and dirty work to make architecture clean FIRST.
   Then think big and refactor all classes and best public API change and NO 
   new small classes ; 
   But No thin wrapper < 5 lines.
3. Do follow naming rules of `The Art of Readable code` and  using TERMs under 
   CEFR B2 under to nameing files/folders or code of variables/functions/classes 
   or writing comments / specs.  All special domain terms and well-known abbr 
   are exception.
4. Follow early check early exit to deduce indent and Following
   single-source-of-truth pattern to all.
5. No create new fallback, stickly to one spec / one format ; do REFACTOR
   to make code clean;
6. Your review is too low end ; the refactor is right direction but too low end;
  But AS a AI Coding Model, you should easy find the abstract meanings between frameworks.
  And 這是 ai model 拉的屎，亂編 field name.
  想一個 high level abstract framework
Think review/ refactor more high end ; like  workflow , like extract new public comman functions if partial likely is allowed
7. Act as senior architure enginer to review and reject found items if 
  cost/design not balance or too edge but focus on architure clean and high 
  level abstract clean
8. Act as cyber security enginer to review data flow is safe

The Claude code commented above.

And STOP and wait for my review.

But Oracle are always too edge too peakie. 
After Oracle output it's report,
act as senior engiere and review findings and reject too edge.

Your review guideline is:
1. LLM auto merge is must. 我又沒有要出版沒有要賣，我也不是翻譯世界名著給別人看。
盡量正確下，減少 LLM 開銷。最後我很喜歡的書才會手動 review 

2. Don't fix , try to find 找出實際的例子 according to Oracle's finding
   and your understanding 跟我說明 
`/Users/cnliu/project_cn/github.work.wenyi/state/全人類が全_裸で日常生活を送ることになった結果_女友達と３人でハーレム乱交三昧の日々が始ま_りました_All/**`
從這個目錄找
找不出來，空想的 error 不參與決策。這一條我寫在 `AGENTS.md` 中的
