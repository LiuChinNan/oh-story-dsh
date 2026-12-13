import { readFile, readdir, stat } from "node:fs/promises";
import { basename, join } from "node:path";

import { ohStoryPlatformGlue, ohStoryRoot } from "./knowledge-assets.js";

/**
 * Oh Story has no upstream sync. This check keeps the bundle self-consistent instead:
 * the manifest registry must match the directories on disk, the declared version must match
 * `skills/story/VERSION`, `agents_version` must match `story-long-write`, and no workspace or
 * platform glue may creep back in. Run `pnpm assets:index:story` to regenerate the manifest.
 */

interface IndexManifest {
  readonly schemaVersion: 3;
  readonly source: "first-party";
  readonly bundleVersion: string;
  readonly agentsVersion: number;
  readonly skills: readonly string[];
  readonly roles: readonly string[];
}

const manifest = JSON.parse(await readFile(join(ohStoryRoot, "manifest.json"), "utf8")) as IndexManifest;

if (manifest.schemaVersion !== 3 || manifest.source !== "first-party") {
  throw new Error("Oh Story manifest must be the first-party registry (schemaVersion 3, source \"first-party\").");
}

const skills = (await readdir(join(ohStoryRoot, "skills"), { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
if (JSON.stringify(skills) !== JSON.stringify(manifest.skills)) {
  throw new Error(
    `Bundled skills differ from manifest (disk ${skills.length}, manifest ${manifest.skills.length}); run pnpm assets:index:story.\n`
    + `  disk: ${skills.join(", ")}\n  manifest: ${manifest.skills.join(", ")}\n`
  );
}

const roles = (await readdir(join(ohStoryRoot, "roles"), { withFileTypes: true }))
  .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
  .map((entry) => basename(entry.name, ".md"))
  .sort();
if (JSON.stringify(roles) !== JSON.stringify(manifest.roles)) {
  throw new Error(`Bundled roles differ from manifest; run pnpm assets:index:story.\n  disk: ${roles.join(", ")}`);
}

const bundleVersion = (await readFile(join(ohStoryRoot, "skills/story/VERSION"), "utf8")).trim();
if (bundleVersion !== manifest.bundleVersion) {
  throw new Error(`skills/story/VERSION is ${bundleVersion} but manifest says ${manifest.bundleVersion}.`);
}

const writeSkill = await readFile(join(ohStoryRoot, "skills/story-long-write/SKILL.md"), "utf8");
const agentsVersion = Number(/agents_version:\s*(\d+)/u.exec(writeSkill)?.[1]);
if (!Number.isSafeInteger(agentsVersion) || agentsVersion !== manifest.agentsVersion) {
  throw new Error(`agents_version is ${String(agentsVersion)} but manifest says ${String(manifest.agentsVersion)}.`);
}

const staleAgentsVersion: string[] = [];
for (const skill of skills) {
  const text = await readFile(join(ohStoryRoot, "skills", skill, "SKILL.md"), "utf8").catch(() => "");
  for (const match of text.matchAll(/agents_version[:：]\s*(\d+)/gu)) {
    if (Number(match[1]) !== manifest.agentsVersion) staleAgentsVersion.push(`${skill}: ${match[1]}`);
  }
}
if (staleAgentsVersion.length > 0) {
  throw new Error(`agents_version mentions disagree with manifest ${String(manifest.agentsVersion)}: ${staleAgentsVersion.join(", ")}`);
}

const present = [];
for (const entry of ohStoryPlatformGlue) {
  const found = await stat(join(ohStoryRoot, "skills", entry)).catch(() => undefined);
  if (found !== undefined) present.push(entry);
}
const forbidden = present;
if (forbidden.length > 0) {
  throw new Error(`Oh Story bundle still ships excluded platform glue: ${forbidden.join(", ")}`);
}

process.stdout.write(
  `Oh Story index OK: ${bundleVersion}, ${skills.length} skills, ${roles.length} roles, agents_version ${String(agentsVersion)}.\n`
);
