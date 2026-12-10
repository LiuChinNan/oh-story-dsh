/**
 * Values the host bundle, the browser bundle, the injected HTML, and the CSS
 * must agree on. This module is dependency-free so both bundles can import the
 * same declaration instead of restating it.
 */

/** Plugin identity used by DSH, the Skill provider, the Config form, and logs. */
export const OH_STORY_PLUGIN_NAME = "oh-story";

/** Canonical mount prefix of every Oh Story workbench HTTP endpoint. */
export const OH_STORY_API_PREFIX = "/api/oh-story";

/** Route segments below {@link OH_STORY_API_PREFIX}, shared by the host dispatcher and the browser client. */
export const WORKBENCH_ROUTES = {
  config: "config",
  workspace: "workspace",
  file: "file",
  media: "media",
  stylesheet: "workbench.css"
} as const;
export type WorkbenchRoute = (typeof WORKBENCH_ROUTES)[keyof typeof WORKBENCH_ROUTES];

/** DOM id of the injected workbench stylesheet link. */
export const WORKBENCH_STYLESHEET_ID = "oh-story-workbench-css";

/** Canonical path of the combined workbench stylesheet. */
export const WORKBENCH_CSS_API_PATH = `${OH_STORY_API_PREFIX}/${WORKBENCH_ROUTES.stylesheet}`;

/** Stylesheets concatenated into the single workbench asset, in order. */
export const WORKBENCH_STYLESHEETS = ["plugin.css", "tool-card.css"] as const;

/** Published package id used by the client module loader, config slot key, and build banner. */
export const OH_STORY_PACKAGE_ID = "@oh-story/dsh";

/** Host-config default for the blank-session welcome guide. */
export const WELCOME_GUIDE_DEFAULT = true;

/** Built-in DSH tools that mutate workspace files; the host guard and the browser preview both read this list. */
export const FILE_MUTATION_TOOLS = ["write", "edit", "str_replace_editor", "apply_patch"] as const;

/** Canonical DSH import-window marker, relative to the book directory. */
export const IMPORT_MARKER = ".story/work/importing.md";
/** Legacy import-window marker still accepted for books created by older instructions. */
export const LEGACY_IMPORT_MARKER = ".story/work/导入中.md";

/** One workspace entry as the workbench route lists it. */
export interface WorkspaceFile {
  readonly path: string;
  readonly bytes: number;
  readonly version: string;
  readonly kind: "text" | "media";
  readonly mimeType?: string | undefined;
}

/** The workbench listing payload; `truncated` and `welcomeGuide` may be absent on an older host. */
export interface WorkspacePayload {
  readonly cwd: string;
  readonly files: readonly WorkspaceFile[];
  readonly truncated?: boolean | undefined;
  readonly metadataErrors: readonly string[];
  readonly welcomeGuide?: boolean | undefined;
}

/** One text file as the workbench route reads or saves it. */
export interface WorkspaceFilePayload {
  readonly path: string;
  readonly content: string;
  readonly bytes: number;
  readonly version: string;
}
