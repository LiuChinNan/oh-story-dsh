import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";

/**
 * layout.js 是 Oh Story 磁碟詞彙的唯一權威：skill 的 script 與 DSH 工作台
 * 必須用同一份目錄／檔名語言。DSH 插件是另一個 ael component，執行時不 import
 * 它，所以這裡以契約測試守住鏡像：layout 新增任何拼法，插件沒跟上就會紅。
 */
const require = createRequire(import.meta.url);
const layout = require("../../packages/knowledge/oh-story/shared/scripts/layout.js");
// creative-paths 是 TypeScript；註冊 tsx 的 require hook，讓 plain node --test 也能載入。
require("tsx/cjs");
const paths = require("../../packages/dsh-plugin/src/creative-paths.ts");

const HIDDEN = /^\./u;

describe("creative path vocabulary mirrors the Oh Story layout authority", () => {
  it("every book and workspace directory spelling keeps its family", () => {
    const families = { ...layout.BOOK_DIRS, ...layout.WORKSPACE_DIRS };
    for (const [family, names] of Object.entries(families)) {
      for (const name of names.filter((entry) => !HIDDEN.test(entry))) {
        assert.equal(paths.storyDirectoryFamily(name), family, `${family}: ${name}`);
      }
    }
  });

  it("every short-story root file spelling keeps its family", () => {
    for (const [family, names] of Object.entries(layout.SHORT_FILES)) {
      for (const name of names) {
        assert.equal(paths.shortStoryFileFamily(name), family, `${family}: ${name}`);
      }
    }
  });

  it("every named book file spelling is in the plugin family", () => {
    for (const family of ["premise", "synopsis", "outline"]) {
      const expected = [...new Set(Object.values(layout.SPEC_FILES[family].names))].sort();
      assert.deepEqual([...paths.BOOK_FILE_FAMILIES[family]].sort(), expected, family);
    }
  });

  it("every settings subdirectory spelling is in the plugin family", () => {
    for (const [key, names] of Object.entries(layout.SUB_DIRS)) {
      if (!key.startsWith("settings.")) continue;
      const family = key.slice("settings.".length);
      assert.deepEqual([...paths.SETTINGS_SUBDIRECTORY_FAMILIES[family]].sort(), [...names].sort(), family);
    }
  });

  it("the tracking state file is the layout's name", () => {
    assert.equal(paths.TRACKING_STATE_FILE, layout.SPEC_FILES.trackingState.names.en);
  });

  it("no directory spelling belongs to two plugin families", () => {
    const seen = new Map();
    for (const [family, names] of Object.entries(paths.STORY_DIRECTORY_FAMILIES)) {
      for (const name of names) {
        assert.equal(seen.get(name), undefined, `${name} in ${seen.get(name)} and ${family}`);
        seen.set(name, family);
      }
    }
  });
});
