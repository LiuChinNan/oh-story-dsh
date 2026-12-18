import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { STORY_FLOW_STEPS, type FlowProjectState, type ProposalGate } from "../src/story-flow.js";
import { StoryOverview } from "../src/client/story-overview.js";
import { presetDisabled, type FlowSettings } from "../src/client/story-flow-preset.js";
import { EMPTY_FLOW_CHECKS } from "../src/client/story-flow-state.js";

const STATE: FlowProjectState = {
  book: {
    interviewDone: true,
    coreDone: true,
    outlineDone: false,
    firstVolumeOutlineDone: false,
    firstTenChapterOutlinesDone: false
  },
  settings: { characters: 3, factions: 1, worldview: 0, drafts: 0 },
  volume: {
    number: 1,
    chapterOutlines: 10,
    chapters: [],
    checkupDone: false,
    settingsBackfillDone: false,
    nextStarted: false
  },
  closing: { finished: false }
};

function render(settings: FlowSettings = { preset: "full", disabled: [] }, state = STATE, proposals: readonly ProposalGate[] = []): string {
  return renderToStaticMarkup(<StoryOverview
    bookTitle="测试书"
    volumeLabel="第一卷"
    state={state}
    settings={settings}
    proposals={proposals}
    checks={EMPTY_FLOW_CHECKS}
    onPresetChange={vi.fn()}
    onStepToggle={vi.fn()}
    onManualToggle={vi.fn()}
    onRunStep={vi.fn()}
  />);
}

describe("StoryOverview", () => {
  it("renders the tier summary and the registry's next step", () => {
    const markup = render();
    expect(markup).toContain('aria-label="工作台总览"');
    expect(markup).toContain("测试书 · 第一卷");
    expect(markup).toContain("下一步：全书大纲");
    expect(markup).toContain("开书");
    expect(markup).toContain("本卷");
    expect(markup).toContain("收尾");
    expect(markup.match(/<progress/gu)).toHaveLength(3);
    expect(markup).toContain('data-status="next"');
    expect(markup).toContain('data-status="done"');
  });

  it("lists every registry step exactly once, with its preset checkbox", () => {
    const markup = render();
    expect(markup.match(/type="checkbox"/gu)).toHaveLength(STORY_FLOW_STEPS.length);
    expect(markup.match(/checked=""/gu)).toHaveLength(STORY_FLOW_STEPS.length);
    for (const step of STORY_FLOW_STEPS) expect(markup).toContain(step.label);
    for (const label of ["完整", "快速", "涡轮", "自定义"]) expect(markup).toContain(label);
  });

  it("unchecks exactly the steps a preset disables", () => {
    const settings = { preset: "turbo" as const, disabled: [] };
    const markup = render(settings);
    const disabled = presetDisabled(settings);
    expect(disabled.length).toBeGreaterThan(0);
    expect(markup.match(/checked=""/gu)).toHaveLength(STORY_FLOW_STEPS.length - disabled.length);
    expect(markup.match(/data-status="disabled"/gu)).toHaveLength(disabled.length);
  });

  it("offers a manual mark for the open chapter and none for a finished step", () => {
    const markup = render();
    expect(markup).toContain("标记第 1 章完成");
    // A finished row ends at its status: no manual button is rendered for it.
    expect(markup).toContain('<span>开书访谈</span></label><span class="oh-story-overview-step-status">完成</span></li>');
  });

  it("shows a short story its own boundary instead of the long flow", () => {
    const markup = renderToStaticMarkup(<StoryOverview
      bookTitle="短篇集"
      shortStory
      state={STATE}
      settings={{ preset: "full", disabled: [] }}
      checks={EMPTY_FLOW_CHECKS}
      onPresetChange={vi.fn()}
      onStepToggle={vi.fn()}
      onManualToggle={vi.fn()}
      onRunStep={vi.fn()}
    />);
    expect(markup).toContain("短篇作品使用三份根文件");
    expect(markup).not.toContain("流程预设");
  });

  it("surfaces an unreadable Tracking file and validator problems", () => {
    const markup = renderToStaticMarkup(<StoryOverview
      bookTitle="测试书"
      trackingError="状态追踪文件无法解析；章节进度按 0 计算。"
      state={{ ...STATE, volume: { ...STATE.volume, chapters: [{ number: 2, actions: ["write"] }, { number: 5, actions: ["write"] }] } }}
      settings={{ preset: "full", disabled: [] }}
      checks={EMPTY_FLOW_CHECKS}
      onPresetChange={vi.fn()}
      onStepToggle={vi.fn()}
      onManualToggle={vi.fn()}
      onRunStep={vi.fn()}
    />);
    expect(markup).toContain("状态追踪文件无法解析");
    expect(markup).toContain("状态需要核对");
    expect(markup).toContain("第 2 章尚未采用");
  });
});

describe("proposal decisions", () => {
  const rejected: ProposalGate = {
    stepId: "book.outline",
    node: "opening.book-outline",
    status: "rejected",
    proposalId: "prop-1",
    attempt: 2,
    targets: ["book-outline"],
    chapters: [],
    reasons: ["book-outline：太籠統"]
  };
  const pending: ProposalGate = { ...rejected, status: "pending", proposalId: "prop-2" };

  it("marks a rejected proposal as blocked and offers to handle it", () => {
    const markup = render(undefined, STATE, [rejected]);
    expect(markup).toContain('data-status="blocked"');
    expect(markup).toContain("提案被否决");
    expect(markup).toContain("卡在：全书大纲");
    expect(markup).toContain("处理提案");
    expect(markup).toContain("prop-1");
    expect(markup).toContain("太籠統");
  });

  it("shows a pending proposal without blocking the step", () => {
    const markup = render(undefined, STATE, [pending]);
    expect(markup).toContain('data-status="review"');
    expect(markup).toContain("提案待决");
    expect(markup).toContain("下一步：全书大纲");
    expect(markup).not.toContain("卡在：");
  });
});
