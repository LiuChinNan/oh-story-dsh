import { describe, expect, it } from "vitest";
import { WorkspaceRequestError, groupForPath, json } from "../src/client/workspace-data.js";

function response(body: string, { status = 200, contentType = "application/json" } = {}): Response {
  return new Response(body, { status, headers: { "content-type": contentType } });
}

describe("workspace json", () => {
  it("parses a JSON success response", async () => {
    await expect(json<{ a: number }>(response(JSON.stringify({ a: 1 })))).resolves.toEqual({ a: 1 });
  });

  it("uses the server error message when the failure is JSON", async () => {
    await expect(json(response(JSON.stringify({ error: "版本衝突" }), { status: 412 }))).rejects.toMatchObject({
      status: 412,
      message: "版本衝突"
    });
  });

  it("falls back to the HTTP status when the failure has no message", async () => {
    await expect(json(response("boom", { status: 500, contentType: "text/plain" }))).rejects.toMatchObject({
      status: 500,
      message: expect.stringContaining("HTTP 500")
    });
  });

  it("rejects a success response that is not JSON", async () => {
    await expect(json(response("plain", { contentType: "text/plain" }))).rejects.toBeInstanceOf(WorkspaceRequestError);
  });

  it("rejects a JSON content type with an unparsable body", async () => {
    await expect(json(response("{ not json"))).rejects.toMatchObject({
      status: 200,
      message: expect.stringContaining("无法解析")
    });
  });
});

describe("groupForPath", () => {
  it("groups short-story root files and publish metadata by concept", () => {
    expect(groupForPath("manuscript.md")).toBe("短篇");
    expect(groupForPath("sections.md")).toBe("短篇");
    expect(groupForPath("发布资料.md")).toBe("发布资料");
    expect(groupForPath("发布资料-番茄.md")).toBe("发布资料");
  });

  it("groups a nested path by its first segment", () => {
    expect(groupForPath("chapters/第001章_開端.md")).toBe("chapters");
    expect(groupForPath("settings/characters/林晚.md")).toBe("settings");
  });

  it("keeps a root-level file as its own group", () => {
    expect(groupForPath("notes.txt")).toBe("notes.txt");
  });
});
