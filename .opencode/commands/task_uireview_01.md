Ask @oracle to use 第一性原則、對抗性審查，以及 `geju`, `goudi`, 
`frontier-simplify-review`, `frontier-simplify-audit`, 
`code-review-and-quality` skills and `.opencode/skills/*` proper skills and 
global proper skills to do code review and architure review over 
local modifies ( Ask @oracle to read `git diff` itself) based on our coding style and focus to current task:
0. do read `./AGENTS.md` and follow ALL RULES
1. 找不出來，空想的 error 不參與決策。這一條我寫在 `AGENTS.md` 中的
2. Following the below prompts

```
Every vibe coder's design system audit prompt:

Your website has 30 different buttons, 4 different card styles and slightly different spacing on every page.

Each component looks acceptable individually.

Together, they make the product feel inconsistent.

Use this prompt to audit your UI and design system.

PROMPT:

Act as a Senior Product Designer and Frontend Architect specialising in scalable design systems.

Audit my application's visual consistency, reusable components, design tokens and UI implementation.

Inspect the actual pages, component library, stylesheets and frontend architecture.

Don't suggest a complete redesign just because you prefer another visual style.

STEP 1: MAP THE EXISTING DESIGN SYSTEM

Identify:

-Existing colour palettes and design tokens.
-Typography scale and font usage.
-Spacing and sizing conventions.
-Border, radius and shadow values.
-Button, input and card components.
-Navigation and layout patterns.
-Modal, dropdown and tooltip implementations.
-Reusable page sections and component variants.

Identify styles that are repeated or inconsistent.

STEP 2: FIND UI INCONSISTENCIES

Compare similar components across different pages.

Check for:

-Buttons with inconsistent heights and padding.
-Different styles for identical actions.
-Inconsistent heading and body text sizes.
-Unnecessary colour variations.
-Different card spacing and border treatments.
-Inconsistent form layouts.
-Misaligned icons and text.
-Different navigation behaviour.
-Repeated components implemented in different ways.

STEP 3: AUDIT COMPONENT QUALITY

-Identify duplicated components.
-Find components with too many unrelated responsibilities.
-Check whether variants are implemented consistently.
-Identify pages that bypass shared components.
-Review whether component props are understandable.
-Find styles that override one another.
-Check for unnecessary CSS complexity.
-Identify components that are difficult to maintain or reuse.

STEP 4: REVIEW ALL COMPONENT STATES

Check whether interactive components have consistent:

-Default states.
-Hover states.
-Focus states.
-Active states.
-Disabled states.
-Loading states.
-Error states.
-Success states.
-Empty states.

Don't review only the ideal screenshot. Check what happens when users interact with the product.

STEP 5: CREATE A CONSISTENCY PLAN

-Recommend a clear set of design tokens.
-Identify components that should become shared components.
-Recommend which duplicate implementations should be consolidated.
-Highlight components that should remain different because their behaviour is genuinely different.
-Prioritise improvements by how many pages they affect.
-Avoid introducing unnecessary abstractions.

IMPORTANT RULES:

-Preserve the existing brand identity.
-Don't replace the design system with generic templates.
-Don't change every component in one large refactor.
-Don't remove useful component variations.
-Don't introduce a new UI library without approval.
-Verify changes across all affected pages.
-Keep existing behaviour working.

FINAL DELIVERABLE:

1. Existing design system inventory.
2. UI inconsistency report with affected pages.
3. Duplicated component report.
4. Recommended design token structure.
5. Shared component improvement plan.
6. Prioritised refactoring roadmap.
7. Visual regression test checklist.

For every recommendation, explain why the change improves consistency and how many parts of the application it affects.

If authorised to edit the code, implement the improvements incrementally and verify the affected pages.
```
