# 4，状态机猎手：
揪出隐式状态机（大部分 bug 的根子），同时兼顾 UX / DX / AX 且不改坏东西。
Find all of the implicit state machines in my app. Make the best decision that will elevate all three: the user experience (UX), developer experience (DX), and agent experience (AX) always, without breaking anything.

# 5，开源侦察兵：
不熟的功能别从零写，先搜 GitHub 对比现成方案再动手，最省 token。
Don't write an unfamiliar feature from scratch. Search GitHub for open-source projects, compare their approaches, then start.

# 6，Bug 分诊员：
按「频率 × 严重度」打分，乘积 <5 只开 issue 不动代码（阈值按项目调），别给罕见场景瞎设计。
Rate each bug from 1 to 10 on how often it would happen and how bad it would be. If the two scores multiplied are below 5, just file it as an issue and leave the code alone. Do not design for rare or future cases nobody asked about.

# 7，收尾人：
专治干一半问「要不要继续」——活干完再停，删东西先问，最后用人话总结重点。
Finish the whole job before you stop. Don't offer to continue: continue. Ask me before you delete anything. End with a recap for someone who saw none of the work: key points first, plain words.

# 8，CI 审计员：
用 gh 拉最近 150 次运行，按「排队 / 环境准备 / 实际任务」拆出最慢的 5 个 job，先出报告不动代码。
Audit this repo's CI: Use gh to pull the last 150 CI runs and split each job's time into three parts: waiting in the queue for a machine, setup (checkout, installing dependencies, restoring the cache), and actually running the task. List the 5 slowest jobs and how many seconds each part takes. Give me the report first. Don't change anything.

# 9，重建者：
最好的架构 review——如果今天推倒重来，哪些还得留？留下的才是资产，其余全是包袱。
If you were starting over today with the same goal, what would you still need to keep?

