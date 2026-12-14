/**
 * Workbench overview: the one view of the story flow.
 *
 * It owns no flow logic. `story-flow.ts` decides what is next and how far
 * each tier is; this file only renders that decision, the author's preset,
 * and the explicit checks the disk cannot prove. Every step row comes from
 * `STORY_FLOW_STEPS`, so adding a step never touches this component.
 */

import { useId } from "react";
import {
  blockedStep,
  currentChapter,
  FLOW_TIERS,
  nextStep,
  proposalGateForStep,
  STORY_FLOW_STEPS,
  tierProgress,
  validateFlowState,
  type FlowOptions,
  type FlowStep,
  type FlowTier,
  type FlowProjectState,
  type ProposalGate
} from "../story-flow.js";
import {
  FLOW_PRESETS,
  presetDisabled,
  type FlowPresetId,
  type FlowSettings
} from "./story-flow-preset.js";
import type { FlowChecks } from "./story-flow-state.js";

export const FLOW_TIER_LABELS: Readonly<Record<FlowTier, string>> = {
  book: "開書",
  volume: "本卷",
  closing: "收尾"
};

export interface StoryOverviewProps {
  readonly bookTitle: string;
  readonly volumeLabel?: string | undefined;
  readonly state: FlowProjectState;
  readonly settings: FlowSettings;
  readonly checks: FlowChecks;
  readonly proposals?: readonly ProposalGate[] | undefined;
  readonly trackingError?: string | undefined;
  readonly shortStory?: boolean | undefined;
  readonly onPresetChange: (id: FlowPresetId) => void;
  readonly onStepToggle: (stepId: string, enabled: boolean) => void;
  readonly onManualToggle: (stepId: string, chapter?: number) => void;
  readonly onRunStep: (step: FlowStep) => void;
}

type StepStatus = "disabled" | "done" | "blocked" | "review" | "next" | "ready" | "waiting";

const STEP_STATUS_LABELS: Readonly<Record<StepStatus, string>> = {
  disabled: "已停用",
  done: "完成",
  blocked: "提案被否決",
  review: "提案待決",
  next: "下一步",
  ready: "可執行",
  waiting: "等待前置"
};

function stepStatus(step: FlowStep, state: FlowProjectState, options: FlowOptions, nextId: string | undefined): StepStatus {
  if (options.disabled?.includes(step.id) === true) return "disabled";
  if (step.done(state)) return "done";
  const gate = proposalGateForStep(step, state, options);
  if (gate?.status === "rejected" || gate?.status === "partial") return "blocked";
  if (gate?.status === "pending") return "review";
  if (step.id === nextId) return "next";
  return step.requires(state, options) ? "ready" : "waiting";
}

function manualTarget(step: FlowStep, state: FlowProjectState): number | undefined {
  return step.id.startsWith("volume.chapter.") ? currentChapter(state)?.number : undefined;
}

function isChapterStep(step: FlowStep): boolean {
  return step.id.startsWith("volume.chapter.");
}

function isManuallyChecked(step: FlowStep, chapter: number | undefined, checks: FlowChecks): boolean {
  if (isChapterStep(step)) return chapter !== undefined && checks.chapters[step.id]?.includes(chapter) === true;
  return checks.steps[step.id] === true;
}

export function StoryOverview({
  bookTitle,
  volumeLabel,
  state,
  settings,
  checks,
  proposals,
  trackingError,
  shortStory,
  onPresetChange,
  onStepToggle,
  onManualToggle,
  onRunStep
}: StoryOverviewProps) {
  const presetId = useId();
  if (shortStory === true) {
    return <section className="oh-story-overview" aria-label="工作台總覽">
      <header className="oh-story-overview-head"><div><h2>工作台總覽</h2><p>{bookTitle} · 短篇</p></div></header>
      <p className="oh-story-overview-note">短篇作品使用三份根文件，不走長篇流程；需要進度追蹤時請改用長篇專案結構。</p>
    </section>;
  }

  const disabled = presetDisabled(settings);
  const options: FlowOptions = proposals === undefined ? { disabled } : { disabled, proposals };
  const progress = tierProgress(state, options);
  const next = nextStep(state, options);
  const blocked = blockedStep(state, options);
  const problems = validateFlowState(state, options);

  return <section className="oh-story-overview" aria-label="工作台總覽">
    <header className="oh-story-overview-head">
      <div>
        <h2>工作台總覽</h2>
        <p>{bookTitle}{volumeLabel === undefined ? "" : ` · ${volumeLabel}`}</p>
      </div>
      <label className="oh-story-overview-preset" htmlFor={presetId}>流程預設
        <select id={presetId} value={settings.preset} onChange={(event) => { onPresetChange(event.target.value as FlowPresetId); }}>
          {FLOW_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
        </select>
      </label>
    </header>

    <div className="oh-story-overview-tiers">
      {progress.map((tier) => <article className="oh-story-overview-tier" data-tier={tier.tier} key={tier.tier}>
        <h3>{FLOW_TIER_LABELS[tier.tier]}</h3>
        <progress value={tier.done} max={Math.max(1, tier.total)} aria-label={`${FLOW_TIER_LABELS[tier.tier]}進度`} />
        <p>{tier.done} / {tier.total}{tier.done >= tier.total ? " · 完成" : tier.next === null ? " · 等待前置" : ` · 下一步：${tier.next.label}`}</p>
      </article>)}
    </div>

    <section className="oh-story-overview-next" aria-live="polite">
      {next === null
        ? <>
            <h3>目前沒有可執行的步驟</h3>
            {blocked === null
              ? <p>{problems.length > 0 ? "先處理下方的狀態問題。" : "流程已完成，或等待前置步驟。"}</p>
              : <>
                  <p>卡在：{blocked.label}（提案被否決）</p>
                  <button type="button" onClick={() => { onRunStep(blocked); }}>處理提案</button>
                </>}
          </>
        : <>
            <h3>下一步：{next.label}</h3>
            <p>{FLOW_TIER_LABELS[next.tier]} · 下一步</p>
            <button type="button" onClick={() => { onRunStep(next); }}>繼續</button>
          </>}
    </section>

    {trackingError !== undefined && <div className="oh-story-warning" role="status">{trackingError}</div>}
    {problems.length > 0 && <div className="oh-story-warning" role="alert">
      <strong>狀態需要核對</strong>
      <ul>{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
    </div>}

    {FLOW_TIERS.map((tier) => <section className="oh-story-overview-steps" key={tier} aria-label={`${FLOW_TIER_LABELS[tier]}步驟`}>
      <h3>{FLOW_TIER_LABELS[tier]}</h3>
      <ol>
        {[...STEPS_BY_TIER[tier]].map((step) => {
          const status = stepStatus(step, state, options, next?.id);
          const gate = proposalGateForStep(step, state, options);
          const chapter = manualTarget(step, state);
          const checked = isManuallyChecked(step, chapter, checks);
          const done = step.done(state);
          const showManual = status !== "disabled" && (!done || checked) && (!isChapterStep(step) || chapter !== undefined);
          return <li key={step.id} data-status={status}>
            <label className="oh-story-overview-step">
              <input type="checkbox" checked={disabled.includes(step.id) === false} onChange={(event) => { onStepToggle(step.id, event.target.checked); }} />
              <span>{step.label}</span>
            </label>
            <span className="oh-story-overview-step-status">{STEP_STATUS_LABELS[status]}</span>
            {gate !== undefined && (status === "blocked" || status === "review") && <span className="oh-story-overview-step-proposal">
              {gate.proposalId} · 第 {gate.attempt} 次{gate.reasons.length === 0 ? "" : ` · ${gate.reasons.join("；")}`}
            </span>}
            {showManual && <button type="button" onClick={() => { onManualToggle(step.id, chapter); }}>
              {checked ? "取消標記" : chapter === undefined ? "標記完成" : `標記第 ${String(chapter)} 章完成`}
            </button>}
          </li>;
        })}
      </ol>
    </section>)}
  </section>;
}

/** Tier grouping is data: the registry is read once, never branched on. */
const STEPS_BY_TIER: Readonly<Record<FlowTier, readonly FlowStep[]>> = (() => {
  const grouped: Record<FlowTier, FlowStep[]> = { book: [], volume: [], closing: [] };
  for (const step of STORY_FLOW_STEPS) grouped[step.tier].push(step);
  return grouped;
})();
