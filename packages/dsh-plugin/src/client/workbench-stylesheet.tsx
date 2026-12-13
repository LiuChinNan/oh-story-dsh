import { useLayoutEffect, useRef } from "react";
import { WORKBENCH_ROUTES, WORKBENCH_STYLESHEET_ID } from "../plugin-contract.js";
import { ohStoryEndpointUrl } from "./workbench-ui.js";

const MAX_STYLESHEET_RETRIES = 3;

function scheduleWorkbenchStylesheetRetry(doc: Document, failedLink: HTMLLinkElement, attempt: number): void {
  if (attempt >= MAX_STYLESHEET_RETRIES || failedLink.dataset.ohStoryCssRetrying === "1") return;
  failedLink.dataset.ohStoryCssRetrying = "1";
  const baseUrl = ohStoryEndpointUrl(WORKBENCH_ROUTES.stylesheet);
  globalThis.setTimeout(() => {
    if (doc.head == null) return;
    const current = doc.getElementById(WORKBENCH_STYLESHEET_ID);
    if (current !== null && current !== failedLink) return;
    if (current !== null) current.remove();
    const nextAttempt = attempt + 1;
    const next = doc.createElement("link");
    next.id = WORKBENCH_STYLESHEET_ID;
    next.rel = "stylesheet";
    next.dataset.ohStoryCssRetries = String(nextAttempt);
    const retryUrl = `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}retry=${String(nextAttempt)}`;
    next.href = retryUrl;
    attachWorkbenchStylesheetListeners(doc, next, nextAttempt);
    doc.head.appendChild(next);
  }, 600 * (attempt + 1));
}

function attachWorkbenchStylesheetListeners(doc: Document, link: HTMLLinkElement, attempt: number): void {
  if (link.dataset.ohStoryCssObserved === "1") return;
  link.dataset.ohStoryCssObserved = "1";
  link.addEventListener("load", () => {
    link.dataset.ohStoryCssState = "loaded";
  }, { once: true });
  link.addEventListener("error", () => {
    link.dataset.ohStoryCssState = "error";
    scheduleWorkbenchStylesheetRetry(doc, link, attempt);
  }, { once: true });
}

/**
 * Ensure the shared external workbench stylesheet is linked once in `<head>`.
 * DSH's `webserver/index-inject` injects `#oh-story-workbench-css` on initial HTML load;
 * this fallback handles dynamic plugin reloads, non-injected hosts, and transient 401/503 retries
 * without bundling CSS into JS.
 */
function ensureWorkbenchStylesheet(doc: Document | null | undefined): void {
  if (doc?.head == null || typeof doc.getElementById !== "function" || typeof doc.createElement !== "function") return;
  const existing = doc.getElementById(WORKBENCH_STYLESHEET_ID);
  if (existing !== null) {
    if (existing instanceof HTMLLinkElement) {
      if (existing.dataset.ohStoryCssState === "loaded" || existing.sheet !== null) {
        existing.dataset.ohStoryCssState = "loaded";
        return;
      }
      const retries = Number.parseInt(existing.dataset.ohStoryCssRetries ?? "0", 10) || 0;
      if (existing.dataset.ohStoryCssState === "error") {
        scheduleWorkbenchStylesheetRetry(doc, existing, retries);
        return;
      }
      attachWorkbenchStylesheetListeners(doc, existing, retries);
      const perf = typeof globalThis.performance === "object" && typeof globalThis.performance.getEntriesByName === "function"
        ? globalThis.performance.getEntriesByName(existing.href)
        : [];
      if (doc.readyState === "complete" && existing.sheet === null && perf.length > 0) {
        existing.dataset.ohStoryCssState = "error";
        scheduleWorkbenchStylesheetRetry(doc, existing, retries);
      }
    }
    return;
  }
  const link = doc.createElement("link");
  link.id = WORKBENCH_STYLESHEET_ID;
  link.rel = "stylesheet";
  link.dataset.ohStoryCssRetries = "0";
  link.href = ohStoryEndpointUrl(WORKBENCH_ROUTES.stylesheet);
  attachWorkbenchStylesheetListeners(doc, link, 0);
  doc.head.appendChild(link);
}

export function useWorkbenchStylesheet(doc?: Document | null): void {
  useLayoutEffect(() => {
    ensureWorkbenchStylesheet(doc ?? (typeof globalThis.document === "object" ? globalThis.document : undefined));
  }, [doc]);
}

export function OnceWorkbenchStylesheet() {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    ensureWorkbenchStylesheet(ref.current?.ownerDocument ?? (typeof globalThis.document === "object" ? globalThis.document : undefined));
  }, []);
  return <span ref={ref} className="oh-story-bridge-marker" aria-hidden />;
}
