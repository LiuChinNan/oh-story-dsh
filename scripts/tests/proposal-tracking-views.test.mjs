import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts");
const views = require(`${scripts}/proposal-tracking-views.js`);
const { ProposalError } = require(`${scripts}/support.js`);

const dirs = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe("proposal tracking views", () => {
  it("reads a JSON object and refuses a malformed file", () => {
    const dir = mkdtempSync(join(tmpdir(), "tracking-views-"));
    dirs.push(dir);
    const good = join(dir, "good.json");
    writeFileSync(good, JSON.stringify({ a: 1 }));
    assert.deepEqual(views.readJsonObject(good, "good"), { a: 1 });
    const bad = join(dir, "bad.json");
    writeFileSync(bad, "{ nope");
    assert.throws(() => views.readJsonObject(bad, "bad"), ProposalError);
  });

  it("exports the projection entry point", () => {
    for (const name of ["trackingViews", "ledgerRows", "promiseRowFromSections", "eventRowFromSections"]) {
      assert.equal(typeof views[name], "function", name);
    }
  });
});
