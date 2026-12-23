import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * The on-disk book layout has one authority, and three documents point at it by
 * name: docs/reference/repo-map.md describes `layout.js` as the composition root
 * whose出口 come from `layout-shape.js` and `layout-resolver.js`;
 * scripts/sync-layout-contract.mjs reads `WORKBENCH_CONTRACT` out of `layout.js`
 * to generate the plugin's contract module; and shared/manifest.json decides
 * which skills receive a copy of each file. A refactor that moves names out of
 * the entry point, or a manifest that ships the entry without its parts, breaks
 * all three at once and is invisible until a skill fails at runtime. This test
 * keeps the entry point's public surface and the manifest registration in step
 * with the split.
 */

const require = createRequire(import.meta.url);
const SCRIPTS = resolve(
  import.meta.dirname,
  "../../packages/knowledge/oh-story/shared/scripts"
);
const MANIFEST = resolve(
  import.meta.dirname,
  "../../packages/knowledge/oh-story/shared/manifest.json"
);

const entry = require(joinSafe("layout.js"));
const shape = require(joinSafe("layout-shape.js"));
const resolver = require(joinSafe("layout-resolver.js"));

function joinSafe(name) {
  const path = resolve(SCRIPTS, name);
  assert.ok(existsSync(path), `shared/scripts/${name} is missing`);
  return path;
}

const PARTS = { "layout-shape.js": shape, "layout-resolver.js": resolver };

describe("layout authority stays a single entry point", () => {
  it("re-exports every public name of the modules it assembles", () => {
    for (const [file, part] of Object.entries(PARTS)) {
      const missing = Object.keys(part).filter(
        (name) => !(name in entry)
      );
      assert.deepEqual(
        missing,
        [],
        `layout.js does not re-export ${missing.join(", ")} from ${file}; ` +
          "callers that follow the documented entry point lose those names"
      );
    }
  });

  it("exposes WORKBENCH_CONTRACT, the symbol the plugin contract generator reads", () => {
    // scripts/sync-layout-contract.mjs resolves the layout contract through this
    // entry point; if the name stops being reachable, `layout:contract:check`
    // fails with a generation error instead of a clear message.
    assert.ok(
      entry.WORKBENCH_CONTRACT && typeof entry.WORKBENCH_CONTRACT === "object",
      "layout.js no longer exposes WORKBENCH_CONTRACT"
    );
    assert.equal(
      entry.WORKBENCH_CONTRACT,
      shape.WORKBENCH_CONTRACT,
      "layout.js exposes a different WORKBENCH_CONTRACT than layout-shape.js"
    );
  });
});

describe("the split ships to skills as one unit", () => {
  const manifest = require(MANIFEST);
  const layoutAssets = manifest.assets.filter((asset) =>
    /^scripts\/layout(-shape|-resolver)?\.js$/u.test(asset.file)
  );

  it("registers the entry point and both parts", () => {
    assert.deepEqual(
      layoutAssets.map((asset) => asset.file).sort(),
      ["scripts/layout-resolver.js", "scripts/layout-shape.js", "scripts/layout.js"],
      "shared/manifest.json must register layout.js together with the modules it requires; " +
        "a skill given only the entry point cannot load it"
    );
  });

  it("gives every part the same consumer list as the entry point", () => {
    const consumers = new Map(
      layoutAssets.map((asset) => [asset.file, [...asset.consumers].sort()])
    );
    const expected = consumers.get("scripts/layout.js");
    assert.ok(expected?.length, "layout.js registers no consumers");
    for (const [file, list] of consumers) {
      assert.deepEqual(
        list,
        expected,
        `${file} is copied to a different set of skills than layout.js`
      );
    }
  });
});
