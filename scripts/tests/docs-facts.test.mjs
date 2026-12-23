import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

/**
 * README facts must match the repo. Package and bundle versions, Skill/Role counts
 * and the Node.js floor change in code; the four README documents must follow.
 */

const root = resolve(import.meta.dirname, "..", "..");

const readRepoFile = (relativePath) => readFileSync(join(root, relativePath), "utf8");

const rootPackage = JSON.parse(readRepoFile("package.json"));
const pluginPackage = JSON.parse(readRepoFile("packages/dsh-plugin/package.json"));
const knowledgeManifest = JSON.parse(
  readRepoFile("packages/knowledge/oh-story/manifest.json")
);

const DOCUMENTS = [
  "README.md",
  "README_EN.md",
  "README_ZH_TW.md",
  "packages/dsh-plugin/README.md",
];

const nodeFloorMajor = Number(/(\d+)/.exec(pluginPackage.engines.node)?.[1]);

for (const document of DOCUMENTS) {
  test(`${document} states the current release facts`, () => {
    const content = readRepoFile(document);
    const expectedFacts = [
      `@oh-story/dsh@${rootPackage.version}`,
      knowledgeManifest.bundleVersion,
      `${knowledgeManifest.skills.length} Skills`,
      `${knowledgeManifest.roles.length} Roles`,
    ];
    for (const fact of expectedFacts) {
      assert.ok(
        content.includes(fact),
        `${document} is stale: it never mentions ${fact}`
      );
    }
  });
}

test("no document claims a Node.js major below the package engines floor", () => {
  assert.ok(Number.isInteger(nodeFloorMajor), "engines.node has no numeric major");
  const offenders = [];
  for (const document of DOCUMENTS) {
    const content = readRepoFile(document);
    for (const line of content.split("\n")) {
      for (const match of line.matchAll(/Node\.js\s+(\d+)/g)) {
        const claimedMajor = Number(match[1]);
        if (claimedMajor < nodeFloorMajor) {
          offenders.push(
            `${document}: "${line.trim()}" claims Node.js ${claimedMajor}, ` +
              `below the engines.node floor ${nodeFloorMajor}`
          );
        }
      }
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `documents claim a stale Node.js floor:\n${offenders.join("\n")}`
  );
});

/**
 * The same facts also appear under docs/: the module inventory, the bundle
 * versions, the current release candidate and the DSH compatibility lines.
 * Each assertion reads its number from the code that owns it, so a stale
 * sentence fails instead of quietly misleading the next reader.
 */

const schemaModules = JSON.parse(readRepoFile("scripts/schema-modules.json"));
const moduleNames = schemaModules.modules;
const dshDefault = pluginPackage.devDependencies["@deepseek-ai/dsh-agent"];
const dshAlpha = /native-dsh-smoke\.ts\s+(\S+)/.exec(
  rootPackage.scripts["test:dsh:alpha"]
)?.[1];

/** Chinese numeral for a small count (1-99), as the prose in schema-contexts uses. */
function chineseNumber(value) {
  const digits = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
  if (!Number.isInteger(value) || value < 1 || value > 99) {
    throw new Error(`chineseNumber only covers 1-99, received ${value}`);
  }
  if (value < 10) return digits[value];
  const tens = Math.floor(value / 10);
  const ones = value % 10;
  const tensText = tens === 1 ? "十" : `${digits[tens]}十`;
  return ones === 0 ? tensText : `${tensText}${digits[ones]}`;
}

test("ARCHITECTURE.md states the live module and bundle inventory", () => {
  const content = readRepoFile("docs/ARCHITECTURE.md");
  const moduleCounts = [...content.matchAll(/現有\s*(\d+)\s*個 module/gu)].map(
    (match) => Number(match[1])
  );
  assert.ok(
    moduleCounts.length > 0,
    "ARCHITECTURE.md no longer states the module count"
  );
  assert.deepEqual(
    [...new Set(moduleCounts)],
    [moduleNames.length],
    "ARCHITECTURE.md has a stale module count"
  );
  const expected = [
    `${knowledgeManifest.skills.length} Skills, ${knowledgeManifest.roles.length} Roles`,
    `\`bundleVersion\` ${knowledgeManifest.bundleVersion}`,
    `\`agentsVersion\` ${knowledgeManifest.agentsVersion}`,
  ];
  for (const fact of expected) {
    assert.ok(
      content.includes(fact),
      `ARCHITECTURE.md is stale: it never mentions ${fact}`
    );
  }
});

test("schema-contexts.md lists exactly the modules owned by schema-modules.json", () => {
  const content = readRepoFile("docs/reference/schema-contexts.md");
  const match = /目前有(\S+?) module：([^。]+)。/u.exec(content);
  assert.ok(match, "schema-contexts.md no longer states the module inventory");
  assert.equal(
    match[2],
    moduleNames.join("、"),
    "schema-contexts.md lists stale modules"
  );
  assert.equal(
    match[1].replace(/個$/u, ""),
    chineseNumber(moduleNames.length),
    "schema-contexts.md has a stale module count"
  );
});

test("VALIDATION.md names the current candidate and DSH compatibility lines", () => {
  const content = readRepoFile("docs/VALIDATION.md");
  const match =
    /Candidate: `@oh-story\/dsh` ([\d.]+) on DeepSeek Harness `([^`]+)` \(default\) and `([^`]+)` \(alpha\)/u.exec(
      content
    );
  assert.ok(
    match,
    "VALIDATION.md no longer names the candidate and both DSH lines"
  );
  assert.equal(match[1], rootPackage.version, "VALIDATION.md has a stale candidate version");
  assert.equal(match[2], dshDefault, "VALIDATION.md has a stale default DSH line");
  assert.equal(match[3], dshAlpha, "VALIDATION.md has a stale alpha DSH line");
});

test("RELEASING.md releases the version in package.json", () => {
  const content = readRepoFile("docs/RELEASING.md");
  const versions = [...content.matchAll(/^VERSION=(\S+)$/gmu)].map(
    (match) => match[1]
  );
  assert.ok(versions.length > 0, "RELEASING.md no longer pins VERSION=");
  assert.ok(
    versions.every((version) => version === rootPackage.version),
    `RELEASING.md pins ${versions.join(", ")}, package.json is ${rootPackage.version}`
  );
});

/**
 * The accepted short-story root names are generated by
 * scripts/sync-layout-contract.mjs into creative-paths.contract.generated.ts,
 * from the one layout authority (shared/scripts/layout.js WORKBENCH_CONTRACT).
 * creative-paths.ts only re-exports them, so a document guard that reads
 * creative-paths.ts asserts against an import list instead of the names. Read
 * the module that actually carries the spellings.
 */
function shortStoryFamilyBlock() {
  const source = readRepoFile(
    "packages/dsh-plugin/src/creative-paths.contract.generated.ts"
  );
  const block = /SHORT_STORY_FILE_FAMILIES\s*=\s*\{([\s\S]*?)\} as const/u.exec(
    source
  )?.[1];
  assert.ok(
    block,
    "creative-paths.contract.generated.ts no longer declares SHORT_STORY_FILE_FAMILIES"
  );
  return block;
}

test("ARCHITECTURE.md enumerates every short-story root spelling the layout contract accepts", () => {
  const families = shortStoryFamilyBlock();
  const spellings = [...families.matchAll(/"([^"]+)"/gu)].map(
    (match) => match[1]
  );
  assert.ok(spellings.length > 0, "SHORT_STORY_FILE_FAMILIES is empty");
  const content = readRepoFile("docs/ARCHITECTURE.md");
  const missing = spellings.filter((spelling) => !content.includes(`\`${spelling}\``));
  assert.deepEqual(
    missing,
    [],
    `ARCHITECTURE.md never mentions short-story root spellings: ${missing.join(", ")}`
  );
});

test("DESIGN.md names every short-story root file the workbench accepts", () => {
  const families = shortStoryFamilyBlock();
  const primary = [...families.matchAll(/[a-z]+:\s*\["([^"]+)"/gu)].map(
    (match) => match[1]
  );
  const content = readRepoFile("DESIGN.md");
  for (const name of primary) {
    assert.ok(
      content.includes(`\`${name}\``),
      `DESIGN.md never mentions the short-story root file ${name}`
    );
  }
});

test("ARCHITECTURE.md does not resurrect retired lifecycle names or config keys", () => {
  const content = readRepoFile("docs/ARCHITECTURE.md");
  const retired = [
    "args-preparing",
    "`oh-story.welcomeGuide` in `cordis.patch.yml`",
  ];
  for (const token of retired) {
    assert.ok(
      !content.includes(token),
      `ARCHITECTURE.md mentions ${token}, which no longer exists in the code`
    );
  }
});

test("repo-map.md states the live shared script count", () => {
  const manifest = JSON.parse(
    readRepoFile("packages/knowledge/oh-story/shared/manifest.json")
  );
  const scripts = manifest.assets
    .map((asset) => asset.file)
    .filter((file) => file.startsWith("scripts/"));
  assert.ok(scripts.length > 0, "shared/manifest.json registers no scripts");
  const content = readRepoFile("docs/reference/repo-map.md");
  const counts = [...content.matchAll(/(\d+) 支具名腳本/gu)].map((match) =>
    Number(match[1])
  );
  assert.ok(counts.length > 0, "repo-map.md no longer states the script count");
  assert.deepEqual(
    [...new Set(counts)],
    [scripts.length],
    "repo-map.md has a stale shared script count"
  );
});

test("the plugin README lists every profile bundle the root README documents", () => {
  const rootContent = readRepoFile("README.md");
  const block = /"bundles":\s*\[([^\]]*)\]/u.exec(rootContent)?.[1];
  assert.ok(block, "README.md no longer shows the profile bundles JSON");
  const bundles = [...block.matchAll(/"([^"]+)"/gu)].map((match) => match[1]);
  assert.ok(bundles.length > 0, "README.md lists no bundles");
  const pluginContent = readRepoFile("packages/dsh-plugin/README.md");
  const missing = bundles.filter((bundle) => !pluginContent.includes(bundle));
  assert.deepEqual(
    missing,
    [],
    `packages/dsh-plugin/README.md omits bundles: ${missing.join(", ")}`
  );
  assert.ok(
    !pluginContent.includes("dsh.profile.bundles"),
    "packages/dsh-plugin/README.md invents a nested dsh.profile.bundles key"
  );
});
