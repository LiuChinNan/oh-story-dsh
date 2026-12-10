import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Directory name of the bundled Oh Story knowledge package. */
export const OH_STORY_KNOWLEDGE_ROOT = "oh-story";
/** The Skill that owns the pinned agent reference files. */
export const STORY_SETUP_SKILL = "story-setup";
/** Package-relative directory of the pinned story-setup references. */
export const AGENT_REFERENCES_DIRECTORY = "references/agent-references";
/** Exact prefix named in Role prompts and offered by oh_story_bundled_reference. */
export const BUNDLED_REFERENCE_PREFIX = `${STORY_SETUP_SKILL}/${AGENT_REFERENCES_DIRECTORY}`;

export function bundledKnowledgePath(metaUrl: string, knowledgeSubpath: string): string {
  const current = dirname(fileURLToPath(metaUrl));
  return basename(current) === "src"
    ? resolve(current, "../../knowledge", knowledgeSubpath)
    : resolve(current, knowledgeSubpath);
}
