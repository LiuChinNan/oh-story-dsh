import { readFile, readdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

import { ohStoryRoot } from "./knowledge-assets.js";

/**
 * Rewrites the Oh Story manifest registry from what is on disk. There is no upstream to pin:
 * the bundle is maintained in this repository, so the manifest lists the skills, roles, and
 * declared versions only. `pnpm assets:check` fails when the registry drifts from the tree.
 */

const skills = (await readdir(join(ohStoryRoot, "skills"), { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

const roles = (await readdir(join(ohStoryRoot, "roles"), { withFileTypes: true }))
  .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
  .map((entry) => basename(entry.name, ".md"))
  .sort();

const bundleVersion = (await readFile(join(ohStoryRoot, "skills/story/VERSION"), "utf8")).trim();
const writeSkill = await readFile(join(ohStoryRoot, "skills/story-long-write/SKILL.md"), "utf8");
const agentsVersionMatch = /agents_version:\s*(\d+)/u.exec(writeSkill);
if (agentsVersionMatch?.[1] === undefined) {
  throw new Error("Unable to locate the agents_version contract in story-long-write/SKILL.md.");
}

const manifest = {
  schemaVersion: 3,
  source: "first-party",
  bundleVersion,
  agentsVersion: Number(agentsVersionMatch[1]),
  skills,
  roles
};

await writeFile(join(ohStoryRoot, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
process.stdout.write(
  `Indexed Oh Story ${bundleVersion}: ${skills.length} skills, ${roles.length} roles, agents_version ${String(manifest.agentsVersion)}.\n`
);
