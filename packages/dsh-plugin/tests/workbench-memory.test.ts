import { describe, expect, it } from "vitest";
import { DEFAULT_WORKBENCH_MODE } from "../src/client/file-activity.js";
import {
  MAX_SESSION_MEMORY,
  applyUpdate,
  rememberSessionMemory,
  workbenchMemoryBySession,
  type WorkbenchMemory
} from "../src/client/workbench-memory.js";

function memory(): WorkbenchMemory {
  return {
    buffers: {},
    workbenchPreference: undefined,
    editorMode: "preview",
    storyPane: "studio",
    storyFilesOpen: false,
    storySidebarCollapsed: false,
    storyView: "overview",
    expanded: {},
    selected: undefined,
    workbench: DEFAULT_WORKBENCH_MODE,
    settledMutation: undefined,
    hydrated: false
  };
}

describe("workbench session memory", () => {
  it("keeps a bounded memory and refreshes recency", () => {
    workbenchMemoryBySession.clear();
    const value = memory();
    for (let index = 0; index < MAX_SESSION_MEMORY; index += 1) rememberSessionMemory(`s${String(index)}`, value);
    rememberSessionMemory("s0", value);
    rememberSessionMemory("overflow", value);
    expect(workbenchMemoryBySession.size).toBe(MAX_SESSION_MEMORY);
    expect(workbenchMemoryBySession.has("s1")).toBe(false);
    expect(workbenchMemoryBySession.has("s0")).toBe(true);
    expect(workbenchMemoryBySession.has("overflow")).toBe(true);
    workbenchMemoryBySession.clear();
  });

  it("stores the latest memory for one session", () => {
    workbenchMemoryBySession.clear();
    const first = memory();
    const second = { ...memory(), selected: "b.md" };
    rememberSessionMemory("s", first);
    rememberSessionMemory("s", second);
    expect(workbenchMemoryBySession.get("s")).toBe(second);
    expect(workbenchMemoryBySession.size).toBe(1);
    workbenchMemoryBySession.clear();
  });
});

describe("applyUpdate", () => {
  it("leaves plain values untouched and applies updater functions", () => {
    expect(applyUpdate(3, 3)).toBe(3);
    expect(applyUpdate(3, (value) => value + 1)).toBe(4);
    const current = { a: true };
    expect(applyUpdate(current, { a: false })).toEqual({ a: false });
    expect(applyUpdate(current, (value) => ({ a: !value.a }))).toEqual({ a: false });
  });
});
