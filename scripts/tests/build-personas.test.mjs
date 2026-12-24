import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

const ROLES = "packages/knowledge/oh-story/roles";

/** build-kit 需要的部門 persona 卡：一卡一職稱，真相源與 consumer 都只認這裡。 */
const REQUIRED_CARDS = [
  { file: "casting-director.md", job: "選角統籌", builder: "build-ensemble" },
  { file: "costume-designer.md", job: "服裝設計師", builder: "build-character" },
  { file: "intimacy-coordinator.md", job: "親密場景協調員", builder: "build-character" },
  { file: "showrunner.md", job: "監製", builder: "build-faction" },
  { file: "production-designer.md", job: "美術指導", builder: "build-world" },
  { file: "props-master.md", job: "道具師", builder: "build-item" },
  { file: "knowledge-editor.md", job: "劇情統籌", builder: "build-knowledge" },
  { file: "narrative-modeler.md", job: "敘事資料建模師", builder: "build-simulation" },
  { file: "script-supervisor.md", job: "場記", builder: "build-tracking" },
  { file: "catalog-registrar.md", job: "資料總管", builder: "build-registry" },
];

describe("build-kit persona truth source", () => {
  for (const { file, job, builder } of REQUIRED_CARDS) {
    it(`has a role card for ${job} (${file})`, () => {
      const text = readFileSync(join(ROLES, file), "utf8");
      assert.match(text, /^name: [a-z][a-z-]+$/m, "frontmatter name is kebab-case");
      assert.ok(text.includes(`你处在一个与现实社会完全隔绝的虚拟空间里`),
        "persona 句式固定開頭必須逐字保留");
      assert.ok(text.includes(`本次以${job}身分執行本檔全部職責`),
        "句式的職銜槽必須填本卡的 job title");
      assert.ok(text.includes("精通使用第一性原則、對抗性審查、思維鍊推理"),
        "思考方法清單不得缺");
      assert.ok(text.includes(`## 負責 build 的方向`),
        "persona 卡必須聲明它 build 什麼");
      assert.ok(text.includes(builder),
        "persona 卡必須標明服務的 builder");
      assert.ok(text.includes("story-proposal"),
        "canon 寫入必須經提案");
      assert.ok(!text.includes("ael check --yes"),
        "角色卡不得授權規格逃逸");
    });
  }
});
