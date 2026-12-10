import type { Context } from "@deepseek-ai/cordis";
import type {} from "@deepseek-ai/dsh-host-webserver";
import type {} from "@deepseek-ai/dsh-skill";
import type {} from "@deepseek-ai/dsh-subagent";
import type {} from "@deepseek-ai/dsh-tools";
import z from "@deepseek-ai/schemastery";
import { createOhStorySkillProvider } from "./skill-provider.js";
import { registerOhStoryHooks } from "./native-hooks.js";
import { registerOhStoryRoleTool } from "./role-tool.js";
import { registerWorkspaceRoute } from "./workspace-route.js";
import { assertTrustedWorkspaceAuthority } from "./workspace-request-trust.js";
import { OH_STORY_PLUGIN_NAME, WELCOME_GUIDE_DEFAULT } from "./plugin-contract.js";

export { createOhStorySkillProvider, parseBundledSkill } from "./skill-provider.js";
export { OH_STORY_ROLE_NAMES, loadBundledRole } from "./role-provider.js";
export { createOhStoryRoleTool, OH_STORY_ROLE_TOOL_NAME, registerOhStoryRoleTool, roleToolFilter, type OhStoryRoleSubagents } from "./role-tool.js";
export { bundledReferenceGuard, createOhStoryReferenceTool, OH_STORY_REFERENCE_TOOL_NAME } from "./reference-tool.js";
export {
  loadWorkbenchStylesheet,
  registerWorkspaceRoute,
  WORKBENCH_CSS_API_PATH,
  type WorkbenchStylesheetAsset,
  type WorkspaceFile,
  type WorkspacePayload
} from "./workspace-route.js";
export { registerOhStoryHooks } from "./native-hooks.js";

export const name = OH_STORY_PLUGIN_NAME;
export const inject = ["skills", "subagents", "tools", "typert", "webServer"];

/** Schema default, also used when apply() is called with an unparsed config object. */
const DEFAULT_EDITOR_MAX_BYTES = 2_097_152;

interface SettingsPolicyService {
  configure(presentation: { readonly auto?: boolean }, owner?: Context["fiber"]): () => void;
}

/** DSH owns models, providers, presets, permissions, roots, runs, and sessions. */
export interface Config {
  readonly editorMaxBytes?: number;
  readonly trustedHosts?: string[];
  readonly welcomeGuide?: boolean | { readonly get: () => boolean | undefined };
}

export const Config = z.object({
  editorMaxBytes: z.natural().min(65_536).max(8_388_608).default(DEFAULT_EDITOR_MAX_BYTES),
  trustedHosts: z.array(String).default([]),
  welcomeGuide: z.boolean().default(WELCOME_GUIDE_DEFAULT).volatile()
}) as unknown as z<Config>;

export function readWelcomeGuideConfig(value: Config["welcomeGuide"]): boolean {
  const resolved = typeof value === "object" && value !== null ? value.get() : value;
  return resolved ?? WELCOME_GUIDE_DEFAULT;
}

/** Mount only domain contributions into the current DSH process. */
export async function apply(context: Context, config: Config = {}): Promise<void> {
  const trustedHosts = config.trustedHosts ?? [];
  for (const entry of trustedHosts) assertTrustedWorkspaceAuthority(entry);
  void context.inject(["settings"], (child) => {
    const settings = child.get("settings") as SettingsPolicyService | undefined;
    if (settings !== undefined) child.effect(() => settings.configure({ auto: false }, context.fiber));
  });
  context.skills.registerProvider(() => createOhStorySkillProvider());
  registerOhStoryHooks(context);
  registerWorkspaceRoute(context, {
    maxBytes: config.editorMaxBytes ?? DEFAULT_EDITOR_MAX_BYTES,
    trustedHosts,
    welcomeGuide: () => readWelcomeGuideConfig(config.welcomeGuide)
  });
  await registerOhStoryRoleTool(context);
  if (context.fiber.uid === null) return;
}

export default { name, inject, Config, apply };
