import { WORKBENCH_MODES } from "./file-activity.js";

/** The two panes of the compact workbench. */
export const STORY_PANES = ["studio", "chat"] as const;
export type StoryPane = (typeof STORY_PANES)[number];

/** Main-area views of the story workbench: the flow overview or the file editor. */
export const STORY_VIEWS = ["overview", "files"] as const;
export type StoryView = (typeof STORY_VIEWS)[number];

/**
 * Layout attributes the workbench writes for plugin.css: the one list of
 * attribute names and legal values. tests/workbench-layout-contract.test.ts
 * checks the stylesheet's selectors against it.
 */
export const WORKBENCH_LAYOUT_ATTRIBUTES = {
  workbench: { attribute: "data-oh-story-workbench", values: WORKBENCH_MODES },
  files: { attribute: "data-oh-story-files", values: ["open", "closed"] },
  sidebar: { attribute: "data-oh-story-sidebar", values: ["collapsed", "open"] },
  studioPane: { attribute: "data-oh-studio-pane", values: STORY_PANES },
  layout: { attribute: "data-oh-story-layout", values: ["compact", "medium", "wide"] }
} as const;

type LayoutAttributeKey = keyof typeof WORKBENCH_LAYOUT_ATTRIBUTES;
type LayoutAttributeValue<K extends LayoutAttributeKey> = (typeof WORKBENCH_LAYOUT_ATTRIBUTES)[K]["values"][number];

export function setLayoutAttribute<K extends LayoutAttributeKey>(element: Element, key: K, value: LayoutAttributeValue<K>): void {
  element.setAttribute(WORKBENCH_LAYOUT_ATTRIBUTES[key].attribute, value);
}
