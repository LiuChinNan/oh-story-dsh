import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { Config, readWelcomeGuideConfig } from "../src/index.js";
import {
  FILE_MUTATION_TOOLS,
  OH_STORY_API_PREFIX,
  OH_STORY_PACKAGE_ID,
  WELCOME_GUIDE_DEFAULT,
  WORKBENCH_CSS_API_PATH,
  WORKBENCH_STYLESHEETS,
  WORKBENCH_STYLESHEET_ID
} from "../src/plugin-contract.js";
import { WORKBENCH_CSS_API_PATH as ROUTE_CSS_API_PATH } from "../src/workspace-route.js";

describe("plugin contract", () => {
  it("declares the API prefix, stylesheet path, and DOM id once", () => {
    expect(OH_STORY_API_PREFIX).toBe("/api/oh-story");
    expect(WORKBENCH_CSS_API_PATH).toBe("/api/oh-story/workbench.css");
    expect(WORKBENCH_STYLESHEET_ID).toBe("oh-story-workbench-css");
    // workspace-route re-exports the same declaration instead of restating it.
    expect(ROUTE_CSS_API_PATH).toBe(WORKBENCH_CSS_API_PATH);
  });

  it("declares the file-mutation tool set once for the host guard and the browser preview", () => {
    expect(FILE_MUTATION_TOOLS).toEqual(["write", "edit", "str_replace_editor", "apply_patch"]);
  });

  it("keeps the host config defaults in one place", () => {
    const config = Config({});
    expect(config.editorMaxBytes).toBe(2_097_152);
    expect(readWelcomeGuideConfig(config.welcomeGuide)).toBe(WELCOME_GUIDE_DEFAULT);
    expect(readWelcomeGuideConfig(undefined)).toBe(WELCOME_GUIDE_DEFAULT);
  });

  it("lists the stylesheets the build concatenates, and each exists", () => {
    expect(WORKBENCH_STYLESHEETS).toEqual(["plugin.css", "tool-card.css"]);
    for (const file of WORKBENCH_STYLESHEETS) {
      expect(existsSync(resolve(import.meta.dirname, "../src/client", file)), file).toBe(true);
    }
  });

  it("keeps the package id equal to package.json", () => {
    const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, "../package.json"), "utf8")) as { readonly name: string };
    expect(OH_STORY_PACKAGE_ID).toBe(pkg.name);
  });
});
