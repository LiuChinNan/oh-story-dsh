export interface SessionHeroWelcomeEntry {
  readonly suppress: boolean;
  readonly workspaceWelcomeGuide?: boolean | undefined;
  readonly focusChat?: ((prompt: string) => boolean) | undefined;
}

const sessionHeroWelcomeState = new Map<string, SessionHeroWelcomeEntry>();
const heroWelcomeListeners = new Set<() => void>();
let heroWelcomeSnapshot: SessionHeroWelcomeEntry = { suppress: false };

function publishHeroWelcomeSnapshot(): void {
  let suppress = false;
  let workspaceWelcomeGuide: boolean | undefined;
  let focusChat: ((prompt: string) => boolean) | undefined;
  for (const entry of sessionHeroWelcomeState.values()) {
    if (entry.suppress) suppress = true;
    if (entry.workspaceWelcomeGuide !== undefined) workspaceWelcomeGuide = entry.workspaceWelcomeGuide;
    if (entry.focusChat !== undefined) focusChat = entry.focusChat;
  }
  if (
    heroWelcomeSnapshot.suppress === suppress
    && heroWelcomeSnapshot.workspaceWelcomeGuide === workspaceWelcomeGuide
    && heroWelcomeSnapshot.focusChat === focusChat
  ) return;
  heroWelcomeSnapshot = { suppress, workspaceWelcomeGuide, focusChat };
  for (const listener of heroWelcomeListeners) listener();
}

/** Register one Session's welcome state and republish the merged snapshot. */
export function setHeroWelcome(sessionId: string, entry: SessionHeroWelcomeEntry): void {
  sessionHeroWelcomeState.set(sessionId, entry);
  publishHeroWelcomeSnapshot();
}

/** Drop one Session's welcome state and republish the merged snapshot. */
export function clearHeroWelcome(sessionId: string): void {
  sessionHeroWelcomeState.delete(sessionId);
  publishHeroWelcomeSnapshot();
}

export function subscribeHeroWelcome(listener: () => void): () => void {
  heroWelcomeListeners.add(listener);
  return () => { heroWelcomeListeners.delete(listener); };
}

export function getHeroWelcomeSnapshot(): SessionHeroWelcomeEntry {
  return heroWelcomeSnapshot;
}
