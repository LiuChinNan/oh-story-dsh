import { useCallback, useEffect, useRef, useState } from "react";
import { SHORT_STORY_FILE_SET, isPublishRootFile } from "../creative-paths.js";
import type { WorkspacePayload } from "../plugin-contract.js";
import { WORKBENCH_ROUTES } from "../plugin-contract.js";
import { endpoint } from "./workbench-ui.js";

export class WorkspaceRequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function groupForPath(path: string): string {
  if (SHORT_STORY_FILE_SET.has(path)) return "短篇";
  if (isPublishRootFile(path)) return "发布资料";
  return path.split("/", 1)[0] ?? "其他";
}

export async function json<T>(response: Response): Promise<T> {
  const contentType = response.headers.get("content-type") ?? "";
  const isJson = contentType.toLocaleLowerCase().includes("application/json");
  if (!response.ok) {
    if (isJson) {
      const parsed = await response.json().catch(() => undefined) as { readonly error?: unknown } | undefined;
      if (typeof parsed?.error === "string" && parsed.error.trim() !== "") {
        throw new WorkspaceRequestError(response.status, parsed.error);
      }
    }
    throw new WorkspaceRequestError(response.status, `请求失败（HTTP ${String(response.status)}）`);
  }
  if (!isJson) {
    throw new WorkspaceRequestError(response.status, `响应不是有效的 JSON（${contentType || "unknown"}）`);
  }
  try {
    return await response.json() as T;
  } catch {
    throw new WorkspaceRequestError(response.status, "无法解析服务端返回的 JSON 数据。");
  }
}

export const LIVE_WORKSPACE_REFRESH_MS = 4_000;

export function useWorkspace(sessionId: string, live: boolean): {
  readonly workspace: WorkspacePayload | undefined;
  readonly error: string | undefined;
  readonly loading: boolean;
  readonly reload: () => void;
} {
  const [version, setVersion] = useState(0);
  const [workspace, setWorkspace] = useState<WorkspacePayload>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const listed = useRef<string | undefined>(undefined);
  const inFlight = useRef<AbortController | undefined>(undefined);
  const reload = useCallback(() => {
    setLoading(true);
    setVersion((value) => value + 1);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    inFlight.current = controller;
    void fetch(endpoint(WORKBENCH_ROUTES.workspace, sessionId), { signal: controller.signal })
      .then((response) => json<WorkspacePayload>(response))
      .then((payload) => {
        // Cleared only on success: a quiet refresh that fails again must not blink the error away.
        setError(undefined);
        // An unchanged listing keeps the same object, so a quiet refresh re-renders nothing.
        const text = JSON.stringify(payload);
        if (text === listed.current) return;
        listed.current = text;
        setWorkspace(payload);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        // An aborted request settles after its successor started; only the owner clears the flag.
        if (inFlight.current === controller) inFlight.current = undefined;
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => { controller.abort(); };
  }, [sessionId, version]);
  // Writes by Role subagents, background jobs and scripts happen outside this Session's own tool
  // calls, so nothing here settles until the whole run ends (a Role can write for ten minutes).
  // While the Session runs, re-list the workspace quietly so new files reach the tree.
  useEffect(() => {
    if (!live) return;
    const timer = globalThis.setInterval(() => {
      if (inFlight.current !== undefined || globalThis.document.visibilityState === "hidden") return;
      setVersion((value) => value + 1);
    }, LIVE_WORKSPACE_REFRESH_MS);
    return () => { globalThis.clearInterval(timer); };
  }, [live]);
  useEffect(() => {
    const onVisibilityChange = (): void => {
      if (globalThis.document.visibilityState === "visible" && inFlight.current === undefined) {
        setVersion((value) => value + 1);
      }
    };
    globalThis.document?.addEventListener("visibilitychange", onVisibilityChange);
    return () => { globalThis.document?.removeEventListener("visibilitychange", onVisibilityChange); };
  }, []);
  return { workspace, error, loading, reload };
}

