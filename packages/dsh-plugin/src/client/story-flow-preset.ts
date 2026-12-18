/**
 * Workbench presets for the long-form story flow.
 *
 * `story-flow.ts` owns the step registry. This module owns the author-facing
 * configuration around it: named presets that switch step ids off, the stable
 * step key table the UI and storage agree on, and the chat commands each
 * action maps to. Presets are data: adding one never touches the resolver or
 * the view.
 */

import { STORY_FLOW_STEPS, type FlowTier } from "../story-flow.js";
import type { WorkbenchPreferenceStorage } from "./workbench-presence.js";

export const FLOW_PRESET_IDS = ["full", "fast", "turbo", "custom"] as const;
export type FlowPresetId = (typeof FLOW_PRESET_IDS)[number];

export interface FlowPreset {
  readonly id: FlowPresetId;
  readonly label: string;
  readonly description: string;
  /** Step ids this preset switches off. */
  readonly disabled: readonly string[];
}

/**
 * Mirrors the three pipeline profiles of `studio/pipeline.py` in
 * github.ai.novel.novel-studio (`full` / `fast` / `turbo`), projected onto the
 * five chapter actions this registry declares. `custom` is the author's own set.
 * Setup steps stay enabled: the profiles only configure per-chapter work.
 */
export const FLOW_PRESETS: readonly FlowPreset[] = [
  {
    id: "full",
    label: "完整",
    description: "每章写、去 AI 味、审查、修订、采用。",
    disabled: []
  },
  {
    id: "fast",
    label: "快速",
    description: "跳过去 AI 味，保留审查与修订。",
    disabled: ["volume.chapter.deslop"]
  },
  {
    id: "turbo",
    label: "涡轮",
    description: "只写正文；其余章节动作停用，章节保持开启。",
    disabled: [
      "volume.chapter.deslop",
      "volume.chapter.review",
      "volume.chapter.revise",
      "volume.chapter.adopt"
    ]
  },
  {
    id: "custom",
    label: "自定义",
    description: "逐项开关步骤；由作者自己决定。",
    disabled: []
  }
];

export interface FlowSettings {
  readonly preset: FlowPresetId;
  /** Extra step ids switched off. Only meaningful while `preset` is `custom`. */
  readonly disabled: readonly string[];
}

export const DEFAULT_FLOW_SETTINGS: FlowSettings = { preset: "full", disabled: [] };

/** Per-workspace storage key for the chosen preset and its step overrides. */
export function flowSettingsKey(cwd: string): string {
  return `oh-story.flow-settings.${cwd}`;
}

export function presetById(id: FlowPresetId): FlowPreset {
  return FLOW_PRESETS.find((preset) => preset.id === id) ?? FLOW_PRESETS[0]!;
}

/** The effective disabled set: a built-in preset's list, or the custom overrides. */
export function presetDisabled(settings: FlowSettings): readonly string[] {
  return settings.preset === "custom" ? settings.disabled : presetById(settings.preset).disabled;
}

const STEP_IDS: ReadonlySet<string> = new Set(STORY_FLOW_STEPS.map((step) => step.id));
const PRESET_IDS: ReadonlySet<string> = new Set(FLOW_PRESET_IDS);

/** Tolerate malformed or stale stored values; unknown step ids are dropped. */
export function resolveFlowSettings(value: unknown): FlowSettings {
  if (typeof value !== "object" || value === null) return DEFAULT_FLOW_SETTINGS;
  const record = value as { readonly preset?: unknown; readonly disabled?: unknown };
  const preset = typeof record.preset === "string" && PRESET_IDS.has(record.preset)
    ? record.preset as FlowPresetId
    : DEFAULT_FLOW_SETTINGS.preset;
  const disabled = Array.isArray(record.disabled)
    ? [...new Set(record.disabled.filter((id): id is string => typeof id === "string" && STEP_IDS.has(id)))]
    : [];
  return { preset, disabled };
}

export function readFlowSettings(storage: WorkbenchPreferenceStorage | undefined, cwd: string | undefined): FlowSettings {
  if (storage === undefined || cwd === undefined) return DEFAULT_FLOW_SETTINGS;
  try {
    const value = storage.getItem(flowSettingsKey(cwd));
    return value === null ? DEFAULT_FLOW_SETTINGS : resolveFlowSettings(JSON.parse(value) as unknown);
  } catch {
    return DEFAULT_FLOW_SETTINGS;
  }
}

export function writeFlowSettings(storage: WorkbenchPreferenceStorage | undefined, cwd: string | undefined, settings: FlowSettings): void {
  if (storage === undefined || cwd === undefined) return;
  try {
    storage.setItem(flowSettingsKey(cwd), JSON.stringify(settings));
  } catch {
    // Blocked site data keeps the in-session choice; the store is the authority.
  }
}

/** Selecting a built-in preset replaces the overrides; `custom` freezes the current effective set. */
export function withPreset(settings: FlowSettings, id: FlowPresetId): FlowSettings {
  if (id === "custom") return { preset: "custom", disabled: presetDisabled(settings) };
  return { preset: id, disabled: [] };
}

/** One step toggled by hand always switches the preset to `custom`. */
export function withStepEnabled(settings: FlowSettings, stepId: string, enabled: boolean): FlowSettings {
  const disabled = new Set(presetDisabled(settings));
  if (enabled) disabled.delete(stepId);
  else disabled.add(stepId);
  return { preset: "custom", disabled: [...disabled] };
}

/** One row of the step key table: registry id, machine action key, label and tier. */
export interface FlowStepKey {
  readonly stepId: string;
  readonly action: string;
  readonly label: string;
  readonly tier: FlowTier;
}

/** Step id -> action key mapping, derived from the registry, never restated. */
export const FLOW_STEP_KEYS: readonly FlowStepKey[] = STORY_FLOW_STEPS.map((step) => ({
  stepId: step.id,
  action: step.action,
  label: step.label,
  tier: step.tier
}));

export function flowStepKey(stepId: string): FlowStepKey | undefined {
  return FLOW_STEP_KEYS.find((entry) => entry.stepId === stepId);
}

export function flowStepByAction(action: string): FlowStepKey | undefined {
  return FLOW_STEP_KEYS.find((entry) => entry.action === action);
}

/**
 * Chat command per registry action key. The overview's primary button sends
 * this text through the native Chat, so the author keeps DSH's own composer,
 * drafts and attachments.
 */
export const FLOW_ACTION_PROMPTS: Readonly<Record<string, string>> = {
  interview: "我想开一本长篇网文，请先和我做开书访谈。",
  "story-core": "请和我确定故事核心：题材、卖点、主角与主要冲突。",
  "book-outline": "请根据现有设定排出全书大纲。",
  "first-volume-outline": "请排第一卷卷纲。",
  "first-ten-chapter-outlines": "请补前 10 章细纲。",
  "settings-gate": "请补齐初始设定：至少 3 个正式角色，以及至少 1 个势力或世界观条目。",
  "plan-volume-outline": "请排本卷 10–12 章章纲。",
  "chapter-write": "请写当前章节正文。",
  "chapter-deslop": "请对当前章节做去 AI 味。",
  "chapter-review": "请审查当前章节。",
  "chapter-revise": "请按审查意见修订当前章节。",
  "chapter-adopt": "请采用当前章节定稿并提交追踪。",
  "volume-checkup": "请做卷末体检。",
  "settings-backfill": "请从正文反推并补齐设定。",
  "next-volume": "请开始下一卷。",
  finish: "请做完结收尾。"
};

export function promptForAction(action: string): string | undefined {
  return FLOW_ACTION_PROMPTS[action];
}
