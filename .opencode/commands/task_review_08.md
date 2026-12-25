# 8，CI 审计员：
Ask @oracle to use 第一性原則、對抗性審查，以及 `geju`, `goudi`, `implement`, `code-review` skill and `.opencode/skills/*` proper skills and global proper skills to do code review and architure review over  local modifies ( Ask @oracle to read `git diff` itself) based on our coding style and focus to current task to:
- 用 gh 拉最近 150 次运行，按「排队 / 环境准备 / 实际任务」拆出最慢的 5 个 job，先出报告不动代码。
- Audit this repo's CI: Use gh to pull the last 150 CI runs and split each job's time into three parts: waiting in the queue for a machine, setup (checkout, installing dependencies, restoring the cache), and actually running the task. List the 5 slowest jobs and how many seconds each part takes. Give me the report first. Don't change anything.


- do read `./AGENTS.md` and follow ALL RULES
