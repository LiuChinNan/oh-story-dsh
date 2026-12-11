import { describe, expect, it } from "vitest";
import {
  DEFAULT_FLOW_SETTINGS,
  FLOW_ACTION_PROMPTS,
  FLOW_PRESETS,
  FLOW_STEP_KEYS,
  flowSettingsKey,
  presetDisabled,
  promptForAction,
  readFlowSettings,
  resolveFlowSettings,
  withPreset,
  withStepEnabled,
  writeFlowSettings
} from "../src/client/story-flow-preset.js";
import { STORY_FLOW_STEPS } from "../src/story-flow.js";

describe("flow presets", () => {
  it("only disables steps that the registry declares", () => {
    const known = new Set(STORY_FLOW_STEPS.map((step) => step.id));
    for (const preset of FLOW_PRESETS) {
      for (const id of preset.disabled) expect(known.has(id), `${preset.id}: ${id}`).toBe(true);
    }
  });

  it("maps the novel-studio pipeline profiles onto chapter actions", () => {
    expect(presetDisabled({ preset: "full", disabled: [] })).toEqual([]);
    expect(presetDisabled({ preset: "fast", disabled: [] })).toEqual(["volume.chapter.deslop"]);
    expect(presetDisabled({ preset: "turbo", disabled: [] })).toEqual([
      "volume.chapter.deslop",
      "volume.chapter.review",
      "volume.chapter.revise",
      "volume.chapter.adopt"
    ]);
    // Writing is never disabled: every profile still produces a chapter.
    for (const preset of FLOW_PRESETS) {
      expect(preset.disabled).not.toContain("volume.chapter.write");
    }
  });

  it("recovers from malformed values and drops unknown step ids", () => {
    for (const value of [undefined, null, 1, "x", {}, { preset: "nope" }]) {
      expect(resolveFlowSettings(value)).toEqual(DEFAULT_FLOW_SETTINGS);
    }
    expect(resolveFlowSettings({
      preset: "custom",
      disabled: ["volume.chapter.review", "gone", "volume.chapter.review"]
    })).toEqual({ preset: "custom", disabled: ["volume.chapter.review"] });
  });

  it("round-trips per workspace and tolerates blocked storage", () => {
    const entries: Record<string, string> = {};
    const storage = {
      getItem: (key: string) => entries[key] ?? null,
      setItem: (key: string, value: string) => { entries[key] = value; }
    };
    writeFlowSettings(storage, "/novel", { preset: "fast", disabled: [] });
    expect(entries[flowSettingsKey("/novel")]).toBe('{"preset":"fast","disabled":[]}');
    expect(readFlowSettings(storage, "/novel")).toEqual({ preset: "fast", disabled: [] });
    expect(readFlowSettings(storage, "/other")).toEqual(DEFAULT_FLOW_SETTINGS);

    const refusing = {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); }
    };
    expect(readFlowSettings(refusing, "/novel")).toEqual(DEFAULT_FLOW_SETTINGS);
    expect(() => { writeFlowSettings(refusing, "/novel", DEFAULT_FLOW_SETTINGS); }).not.toThrow();
    expect(readFlowSettings(undefined, "/novel")).toEqual(DEFAULT_FLOW_SETTINGS);
    expect(() => { writeFlowSettings(undefined, undefined, DEFAULT_FLOW_SETTINGS); }).not.toThrow();
  });

  it("switches to custom when one step is toggled by hand", () => {
    const fast = withPreset(DEFAULT_FLOW_SETTINGS, "fast");
    expect(presetDisabled(fast)).toEqual(["volume.chapter.deslop"]);

    const reenabled = withStepEnabled(fast, "volume.chapter.deslop", true);
    expect(reenabled.preset).toBe("custom");
    expect(presetDisabled(reenabled)).toEqual([]);

    expect(withStepEnabled(fast, "book.interview", false)).toEqual({
      preset: "custom",
      disabled: ["volume.chapter.deslop", "book.interview"]
    });
    // Freezing the effective set into custom keeps the current behaviour.
    expect(presetDisabled(withPreset(reenabled, "custom"))).toEqual([]);
  });

  it("maps every registry step to one action key and one chat prompt", () => {
    expect(FLOW_STEP_KEYS.map((entry) => entry.stepId)).toEqual(STORY_FLOW_STEPS.map((step) => step.id));
    expect(new Set(FLOW_STEP_KEYS.map((entry) => entry.action)).size).toBe(FLOW_STEP_KEYS.length);
    for (const entry of FLOW_STEP_KEYS) {
      expect(FLOW_ACTION_PROMPTS[entry.action], entry.action).toBeTypeOf("string");
      expect(promptForAction(entry.action)).toBe(FLOW_ACTION_PROMPTS[entry.action]);
    }
    expect(promptForAction("gone")).toBeUndefined();
  });
});
