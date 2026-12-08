import { join } from "node:path";

import { repoRoot } from "./asset-sync-utils.js";

/**
 * Oh Story is maintained in this repository (it is the fork of record), so its bundle has no
 * sync step, no upstream pin, and no neighbouring checkout. Drama, NovelToGame, and video-recap
 * keep their upstream parity scripts; this set does not.
 */
export const ohStoryRoot = join(repoRoot, "packages/knowledge/oh-story");

/**
 * Upstream workspace and platform glue DSH replaces or cannot ship. `pnpm build` drops these from
 * the packaged bundle; `scripts/check-oh-story-index.ts` fails if one reappears.
 */
export const ohStoryPlatformGlue = [
  // Ignored local backup, not an upstream runtime asset.
  "story-long-analyze.zip",
  "story/assets/",
  "story/references/dashboard-and-update.md",
  "story/scripts/dashboard-server.mjs",
  "story-setup/references/antigravity/",
  "story-setup/references/codex/",
  "story-setup/references/generic/",
  "story-setup/references/openclaw/",
  "story-setup/references/opencode/",
  "story-setup/references/reasonix/",
  "story-setup/references/templates/",
  "story-setup/references/zcode/",
  "story-setup/references/deploy-antigravity.md",
  "story-setup/references/deploy-claude-code.md",
  "story-setup/references/deploy-codex.md",
  "story-setup/references/deploy-generic.md",
  "story-setup/references/deploy-openclaw.md",
  "story-setup/references/deploy-opencode.md",
  "story-setup/references/deploy-reasonix.md",
  "story-setup/references/deploy-zcode.md",
  "story-setup/scripts/deploy-antigravity-skills.js",
  "story-setup/scripts/generate-antigravity-agents.mjs",
  "story-setup/scripts/merge-hooks.js",
  // Oh Story 0.9.0+ merges managed blocks into host CLAUDE.md/AGENTS.md; DSH replaces deployment.
  "story-setup/scripts/merge-project-instructions.js",
  "story-setup/scripts/copy-path-safety.js",
  "story-setup/UPGRADING.md"
] as const;
