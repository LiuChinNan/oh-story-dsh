import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * DATA-CONTRACT.md section 五 names the kind families. A named kind is a claim
 * about the machine vocabulary, so every candidate must exist as an
 * `oh-story/<kind>/v1` schema $id. Paths, fields and prose are not kinds.
 */

const bundle = resolve("packages/knowledge/oh-story");
const md = readFileSync(resolve("docs/DATA-CONTRACT.md"), "utf8");
const block = md.slice(md.indexOf("## 五、Kind 家族"), md.indexOf("## 六、"));

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]
  );
}

const ids = new Set();
for (const file of walk(bundle).filter((name) => name.endsWith(".schema.json"))) {
  try {
    const document = JSON.parse(readFileSync(file, "utf8"));
    if (typeof document.$id === "string") ids.add(document.$id);
  } catch {
    // An invalid schema is reported by the schema lint, not here.
  }
}

const NOT_A_KIND = new Set(["json", "kind", "markdown"]);
const candidates = [...new Set([...block.matchAll(/`([^`]+)`/g)].map((match) => match[1]))]
  .filter((token) => /^[a-z][a-z0-9-]*$/u.test(token) && !NOT_A_KIND.has(token));

describe("DATA-CONTRACT kind families", () => {
  it("names a non-empty set of kinds", () => {
    assert.ok(candidates.length > 20, String(candidates.length));
  });

  it("resolves every named kind to a schema $id", () => {
    const missing = candidates.filter((kind) => !ids.has("oh-story/" + kind + "/v1"));
    assert.deepEqual(missing, []);
  });
});
