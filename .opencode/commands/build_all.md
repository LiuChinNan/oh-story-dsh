# 1. Complete app from scratch
## Tip: Always say "minimal but scalable" skip it and you'll get a bloated system or a toy that breaks fast.

Think like a senior full-stack engineer building a production-ready app. Design the system architecture, then build the minimal scalable version. Include: architecture, file structure, database schema, API endpoints, UI architecture, complete code. Design it like a real startup MVP.

# 2. Codebase understanding + refactor
## Tip: Skip "keep functionality unchanged" and Claude may "improve" logic you needed left alone.

Think like a senior engineer who just joined an unfamiliar codebase. Understand the architecture and data flow, then identify: structural problems, duplicated code, bottlenecks, maintainability risks. Give me: architecture summary, problem areas, refactoring strategy, improved code. Keep functionality unchanged.

# 3. Senior debugging engineer
## Tip: "Think step by step" isn't filler it forces Claude to actually trace the logic instead of pattern-matching to a guess. This alone catches way more real bugs.

Think like a senior debugging engineer investigating a production bug. Analyze the code carefully, think step by step, find the root cause, propose robust solutions. Give me: what the code does, what the problem is, why it fails, edge cases, fixed production-ready code.
# 4. System design + implementation
## Tip: Run this before you write a single line yourself on a new feature. Cheaper to catch a bad architecture decision in a prompt than 2 weeks into building it.

Think like a senior systems architect. Design a scalable system for this product, then build the minimal production version. Include: architecture, component structure, data flow, API design, database schema, caching strategy, implementation code.
# 5. Performance optimization
## Tip: Paste your actual slow function, not a description of it. Vague "my app is slow" gets vague advice, real code gets a real fix.

Think like a performance engineer optimizing this code. Goals: speed, memory usage, scalability. Find bottlenecks, inefficient logic, unnecessary rendering. Give me: performance issues, optimization strategies, improved code.
# 6. Multi-agent workflow
## Tip: This one's slower but catches way more than a single-pass prompt the "Reviewer" role genuinely pushes back on the "Engineer" output instead of rubber-stamping it.

You are 4 collaborating agents: Architect, Engineer, Reviewer, Optimizer. Architect designs the system, Engineer builds it, Reviewer does quality control, Optimizer improves performance. Give me: architecture, implementation, review feedback, final optimized version.
# 7. Production-level UI components
## Tip: "Loading states" and "edge cases" are the two things every AI-generated component skips by default unless you name them explicitly always name them.

Think like a senior frontend engineer building reusable, accessible, production-ready UI components. Consider: loading states, edge cases, responsive design, accessibility. Give me: component architecture, props design, implementation, usage examples.
