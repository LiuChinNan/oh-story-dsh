import { describe, expect, it } from "vitest";
import {
  assertTrustedWorkspaceAuthority,
  isTrustedWorkspaceRequest
} from "../src/workspace-request-trust.js";

function request(headers: Record<string, string | undefined>) {
  return { headers };
}

describe("workspace browser trust", () => {
  it("accepts loopback and explicitly trusted same-origin authorities", () => {
    expect(isTrustedWorkspaceRequest(request({ host: "127.0.0.1:3080" }), [])).toBe(true);
    expect(isTrustedWorkspaceRequest(request({
      host: "studio.internal:3080",
      origin: "http://studio.internal:3080",
      "sec-fetch-site": "same-origin"
    }), ["studio.internal:3080"])).toBe(true);
  });

  it("rejects DNS-rebinding, cross-site and opaque-origin requests", () => {
    expect(isTrustedWorkspaceRequest(request({ host: "evil.example:3080" }), [])).toBe(false);
    expect(isTrustedWorkspaceRequest(request({
      host: "localhost:3080",
      origin: "http://evil.example"
    }), [])).toBe(false);
    expect(isTrustedWorkspaceRequest(request({
      host: "localhost:3080",
      "sec-fetch-site": "cross-site"
    }), [])).toBe(false);
    expect(isTrustedWorkspaceRequest(request({ host: "localhost:3080", origin: "null" }), [])).toBe(false);
  });

  it("validates configured authorities without widening malformed entries", () => {
    expect(() => { assertTrustedWorkspaceAuthority("studio.internal:3080"); }).not.toThrow();
    for (const entry of ["studio.internal/path", "user@studio.internal", " studio.internal", "studio.internal:"]) {
      expect(() => { assertTrustedWorkspaceAuthority(entry); }).toThrow(/bare host\[:port\] authority/u);
    }
  });

  it("matches DSH bindHost, HTTPS default-port normalization, and http(s) origin scheme rules", () => {
    expect(isTrustedWorkspaceRequest(request({
      host: "192.168.1.20:3080",
      origin: "http://192.168.1.20:3080"
    }), [], "192.168.1.20", "http:")).toBe(true);
    expect(isTrustedWorkspaceRequest(request({
      host: "studio.internal:443",
      origin: "https://studio.internal"
    }), ["studio.internal"], undefined, "https:")).toBe(true);
    expect(isTrustedWorkspaceRequest(request({
      host: "127.0.0.1:3080",
      origin: "ftp://127.0.0.1:3080"
    }), [])).toBe(false);
  });

  it("rejects non-bare authorities and CSP/header-injection payloads in Host headers", () => {
    const payloads = [
      "127.0.0.1:3080/;script-src *",
      "127.0.0.1:3080;script-src 'unsafe-eval'",
      "127.0.0.1:3080/path",
      "127.0.0.1:3080?x=1",
      "127.0.0.1:3080#frag",
      "user:pass@127.0.0.1:3080",
      "@127.0.0.1:3080",
      "127.0.0.1:3080\r\nX-Injected: 1",
      "127.0.0.1:3080,evil.example"
    ];
    for (const host of payloads) {
      expect(isTrustedWorkspaceRequest(request({ host }), []), host).toBe(false);
      expect(() => { assertTrustedWorkspaceAuthority(host); }, host).toThrow(/bare host\[:port\] authority/u);
    }
  });
});
