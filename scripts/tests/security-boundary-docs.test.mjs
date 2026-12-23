import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/**
 * SECURITY.md and docs/ARCHITECTURE.md describe the plugin's boundary: which
 * routes exist, which paths are reachable, and what never ships. Those
 * descriptions outlived the surfaces they described after the single-workbench
 * consolidation, and nothing failed: they still listed short-drama,
 * game-adaptations and video-recap roots, a preflight route, and game-preview
 * asset confinement, and they claimed the CDP rank scrapers were excluded when
 * `scripts/knowledge-assets.ts` excludes only platform glue. This test keeps the
 * security and architecture prose bound to the constants that decide the
 * boundary.
 */

const SECURITY = "SECURITY.md";
const ARCHITECTURE = "docs/ARCHITECTURE.md";

/** Names the removed workbenches used; none of them may come back in prose. */
const RETIRED = [
  "short-drama",
  "game-adaptations",
  "video-recaps",
  "video-recap-skills",
  "runtime preflight",
  "build/app",
];

/** The route names the plugin actually mounts, from its contract constants. */
function declaredRoutes() {
  const source = readFileSync("packages/dsh-plugin/src/plugin-contract.ts", "utf8");
  const block = /export const WORKBENCH_ROUTES = \{([\s\S]*?)\} as const/u.exec(source)?.[1];
  assert.ok(block, "plugin-contract.ts no longer declares WORKBENCH_ROUTES");
  return [...block.matchAll(/:\s*"([^"]+)"/gu)].map((match) => match[1]);
}

describe("security and architecture docs describe the live boundary", () => {
  it("never names a retired workbench surface or route", () => {
    for (const document of [SECURITY, ARCHITECTURE]) {
      const content = readFileSync(document, "utf8");
      const present = RETIRED.filter((name) => content.includes(name));
      assert.deepEqual(
        present,
        [],
        `${document} still names retired surfaces: ${present.join(", ")}`
      );
    }
  });

  it("documents exactly the routes the plugin mounts", () => {
    const routes = declaredRoutes();
    assert.ok(routes.length > 0, "WORKBENCH_ROUTES is empty");
    const content = readFileSync(SECURITY, "utf8");
    const claimed = /mounts `\/api\/oh-story\/\*` routes[^\n]*:\s*([^\n]+)/u.exec(content);
    assert.ok(
      claimed,
      `${SECURITY} no longer lists the routes under /api/oh-story/* — state them explicitly`
    );
    const documented = [...claimed[1].matchAll(/`([a-z][a-z0-9._-]*)`/gu)].map(
      (match) => match[1]
    );
    const missing = routes.filter((route) => !documented.includes(route));
    const extra = documented.filter((route) => !routes.includes(route));
    assert.deepEqual(
      { missing, extra },
      { missing: [], extra: [] },
      `${SECURITY} disagrees with WORKBENCH_ROUTES: missing=${missing.join(", ")} extra=${extra.join(", ")}`
    );
  });

  it("does not claim the rank scrapers are excluded", () => {
    for (const document of [SECURITY, ARCHITECTURE]) {
      const content = readFileSync(document, "utf8");
      const claims = [
        ...content.matchAll(/[^.\n]*rank scraper[^.\n]*\./giu),
        ...content.matchAll(/[^.\n]*CDP rank[^.\n]*\./giu),
      ].map((match) => match[0]);
      assert.ok(claims.length > 0, `${document} never mentions the rank scrapers`);
      for (const claim of claims) {
        assert.ok(
          /not excluded|are shipped|runs them through/iu.test(claim),
          `${document} says the scrapers are excluded, but scripts/knowledge-assets.ts ` +
            `excludes only ohStoryPlatformGlue: ${claim.trim()}`
        );
      }
    }
  });

  it("names the one exclusion list that exists", () => {
    const knowledge = readFileSync("scripts/knowledge-assets.ts", "utf8");
    const list = /export const ohStoryPlatformGlue = \[([\s\S]*?)\] as const/u.exec(knowledge)?.[1];
    assert.ok(list, "knowledge-assets.ts no longer declares ohStoryPlatformGlue");
    const entries = [...list.matchAll(/"([^"]+)"/gu)].map((match) => match[1]);
    assert.ok(entries.length > 0, "ohStoryPlatformGlue is empty");

    for (const document of [SECURITY, ARCHITECTURE]) {
      const content = readFileSync(document, "utf8");
      assert.ok(
        content.includes("ohStoryPlatformGlue"),
        `${document} does not name the single exclusion list it describes`
      );
      for (const entry of ["Drama Skills", "video-recap"]) {
        assert.ok(
          !content.includes(entry),
          `${document} still attributes exclusions to ${entry}, which is not bundled at all`
        );
      }
    }
  });
});
