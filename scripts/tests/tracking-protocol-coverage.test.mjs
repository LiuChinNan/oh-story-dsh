import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * tracking-protocol.md carries the only written contract for two JSON inputs:
 * the first-chapter init input and the per-chapter commit input. The persisted
 * context is modelled by tracking-context.schema.json; the input-only keys are
 * named exceptions below, so a new input key cannot appear silently.
 */

const md = readFileSync(resolve("packages/knowledge/oh-story/skills/story-long-write/references/tracking-protocol.md"), "utf8");
const blocks = [...md.matchAll(/```json\n([\s\S]*?)```/gu)].map((match) => JSON.parse(match[1]));
const [init, commit] = blocks;
const context = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/tracking-context.schema.json"), "utf8"));
const sectionProps = new Set(Object.keys(context.properties?.sections?.properties ?? {}));
const positionNode = context.properties?.sections?.properties?.position ?? {};
const positionDef = positionNode.$ref === undefined ? positionNode : context.$defs[positionNode.$ref.split("/").pop()];
const positionProps = new Set(Object.keys(positionDef.properties ?? {}));

const INIT_ONLY = ["book_title", "character_snapshots", "foreshadow", "last_chapter", "schema_version", "timeline_events"];
const COMMIT_ONLY = ["chapter", "chapter_title", "character_snapshots", "delta", "expected_state_revision", "mode", "personal_snapshots", "schema_version"];

describe("tracking protocol mirrors the persisted context schema", () => {
  it("uses only declared keys in the context block of both inputs", () => {
    for (const document of [init, commit]) {
      for (const key of Object.keys(document.context)) {
        assert.ok(sectionProps.has(key), "context." + key + " is not in tracking-context.schema.json");
      }
      for (const key of Object.keys(document.context.position)) {
        assert.ok(positionProps.has(key), "context.position." + key + " is not declared");
      }
    }
  });

  it("keeps the input-only keys as an exact named exception", () => {
    assert.deepEqual(Object.keys(init).filter((key) => key !== "context").sort(), INIT_ONLY);
    assert.deepEqual(Object.keys(commit).filter((key) => key !== "context").sort(), COMMIT_ONLY);
  });
});
