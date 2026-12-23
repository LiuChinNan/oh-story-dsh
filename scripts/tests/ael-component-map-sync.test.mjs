import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
/* global process */

/**
 * docs/ARCHITECTURE.md carries a component-boundary diagram so a new reader can
 * see which components may reach each other at all. Hand-drawn copies of that
 * graph rot: a `uses` or a `forbids` is added to `.ael/system.k` and the
 * picture keeps saying the old thing. The diagram is therefore the verbatim
 * output of `ael inspect --mermaid`, and this test compares the block in the
 * document with what the current spec produces. `pnpm test:ael` already requires
 * the `ael` binary in CI, so this adds no new dependency.
 */

const DOCUMENT = "docs/ARCHITECTURE.md";

/** The mermaid block under the `## Component map` heading. */
function documentedBlock(text) {
  const section = /^## Component map$/mu.exec(text);
  assert.ok(section, `${DOCUMENT} no longer has a "## Component map" section`);
  const fence = /```mermaid\n([\s\S]*?)```/u.exec(text.slice(section.index));
  assert.ok(fence, `${DOCUMENT}'s Component map section has no mermaid block`);
  return fence[1].replace(/\s+$/u, "");
}

describe("architecture component map stays generated", () => {
  it("matches the component graph the current .ael spec emits", () => {
    const result = spawnSync("ael", ["inspect", "--mermaid"], { encoding: "utf8" });
    if (result.error?.code === "ENOENT") {
      assert.fail("`ael` is not on PATH; install the AEL CLI or run this with `pnpm test:ael` available");
    }
    assert.equal(result.status, 0, `ael inspect --mermaid failed: ${result.stderr}`);
    const generated = result.stdout.replace(/\s+$/u, "");
    assert.ok(generated.startsWith("flowchart"), "ael inspect --mermaid did not return a flowchart");

    const documented = documentedBlock(readFileSync(DOCUMENT, "utf8"));
    assert.equal(
      documented,
      generated,
      "docs/ARCHITECTURE.md's Component map is stale; regenerate it with `ael inspect --mermaid`"
    );
  });

  it("names the command that regenerates it", () => {
    const text = readFileSync(DOCUMENT, "utf8");
    assert.ok(
      text.includes("`ael inspect --mermaid`"),
      `${DOCUMENT} must state the command that generates the Component map block`
    );
  });
});
