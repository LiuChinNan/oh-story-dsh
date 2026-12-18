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
