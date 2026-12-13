import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearHeroWelcome,
  getHeroWelcomeSnapshot,
  setHeroWelcome,
  subscribeHeroWelcome
} from "../src/client/hero-welcome.js";

const sessions: string[] = [];

function set(sessionId: string, entry: Parameters<typeof setHeroWelcome>[1]): void {
  sessions.push(sessionId);
  setHeroWelcome(sessionId, entry);
}

afterEach(() => {
  for (const sessionId of sessions.splice(0)) clearHeroWelcome(sessionId);
});

describe("hero welcome snapshot", () => {
  it("starts with nothing suppressed", () => {
    expect(getHeroWelcomeSnapshot()).toEqual({ suppress: false });
  });

  it("suppresses the hero when any session suppresses it", () => {
    set("a", { suppress: false });
    set("b", { suppress: true });
    expect(getHeroWelcomeSnapshot().suppress).toBe(true);
    clearHeroWelcome("b");
    sessions.pop();
    expect(getHeroWelcomeSnapshot().suppress).toBe(false);
  });

  it("keeps the last defined guide flag and focus handler", () => {
    const first = (prompt: string) => prompt.length > 0;
    const second = (prompt: string) => prompt.length > 1;
    set("a", { suppress: false, workspaceWelcomeGuide: true, focusChat: first });
    set("b", { suppress: false });
    expect(getHeroWelcomeSnapshot().workspaceWelcomeGuide).toBe(true);
    expect(getHeroWelcomeSnapshot().focusChat).toBe(first);
    set("c", { suppress: false, workspaceWelcomeGuide: false, focusChat: second });
    expect(getHeroWelcomeSnapshot().workspaceWelcomeGuide).toBe(false);
    expect(getHeroWelcomeSnapshot().focusChat).toBe(second);
  });

  it("notifies subscribers on change but not on an identical republish", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeHeroWelcome(listener);
    set("a", { suppress: true });
    expect(listener).toHaveBeenCalledTimes(1);
    set("a", { suppress: true });
    expect(listener).toHaveBeenCalledTimes(1);
    clearHeroWelcome("a");
    sessions.pop();
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    set("b", { suppress: true });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("returns the same snapshot object while nothing changes", () => {
    set("a", { suppress: true });
    expect(getHeroWelcomeSnapshot()).toBe(getHeroWelcomeSnapshot());
  });
});
