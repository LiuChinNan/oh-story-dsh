import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { WorkbenchModeTabs } from "../src/client/workbench-mode-tabs.js";

describe("WorkbenchModeTabs", () => {
  it("exposes one roving tablist that names the bundled workbench", () => {
    const markup = renderToStaticMarkup(<WorkbenchModeTabs className="x" current="story" onSelect={vi.fn()} />);
    expect(markup).toContain('class="x" role="tablist" aria-label="创作工作台"');
    expect(markup).toContain(">小说</button>");
    expect(markup.match(/aria-selected="true"/gu)).toHaveLength(1);
    expect(markup.match(/tabindex="0"/gu)).toHaveLength(1);
    expect(markup).toContain('aria-selected="true" tabindex="0">小说</button>');
  });

  it("selects on click", () => {
    const onSelect = vi.fn();
    const tablist = WorkbenchModeTabs({ className: "x", current: "story", onSelect });
    const buttons = tablist.props.children as readonly { readonly props: { readonly onClick: () => void } }[];
    buttons[0]?.props.onClick();
    expect(onSelect).toHaveBeenLastCalledWith("story");
  });
});
