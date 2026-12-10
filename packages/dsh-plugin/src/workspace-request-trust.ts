import type { IncomingHttpHeaders } from "node:http";

interface WorkspaceTrustRequest {
  readonly headers: IncomingHttpHeaders | Headers;
}

function header(headers: IncomingHttpHeaders | Headers, name: string): string | undefined {
  if (headers instanceof Headers) return headers.get(name) ?? undefined;
  const value = headers[name];
  return typeof value === "string" ? value : undefined;
}

function hasUnsafeAuthorityChar(authority: string): boolean {
  if (/[\s;,@'"/\\?#]/u.test(authority)) return true;
  for (let index = 0; index < authority.length; index += 1) {
    const code = authority.charCodeAt(index);
    if (code <= 0x20 || code === 0x7f) return true;
  }
  return false;
}

function parseAuthority(authority: string, scheme: "http:" | "https:" = "http:"): URL | undefined {
  if (authority === "" || hasUnsafeAuthorityChar(authority)) return undefined;
  try {
    const parsed = new URL(`${scheme}//${authority}`);
    if (
      parsed.username !== ""
      || parsed.password !== ""
      || parsed.pathname !== "/"
      || parsed.search !== ""
      || parsed.hash !== ""
      || parsed.hostname === ""
    ) {
      return undefined;
    }
    return parsed;
  } catch {
    return undefined;
  }
}

function canonicalAuthority(entry: string, url: URL): string {
  const other = url.protocol === "http:" ? "https:" : "http:";
  const port = url.port !== "" ? url.port : new URL(`${other}//${entry}`).port;
  return port === "" ? url.hostname : `${url.hostname}:${port}`;
}

function isLoopbackHostname(hostname: string): boolean {
  if (hostname === "localhost" || hostname === "[::1]") return true;
  const parts = hostname.split(".");
  return parts.length === 4
    && parts[0] === "127"
    && parts.every((part) => /^\d{1,3}$/u.test(part) && Number(part) <= 255);
}

function isTrustedAuthority(host: URL, trustedHosts: readonly string[], protocol: "http:" | "https:"): boolean {
  return trustedHosts.some((entry) => {
    const candidate = parseAuthority(entry, protocol);
    if (candidate === undefined) return false;
    return canonicalAuthority(entry, candidate) === candidate.hostname
      ? candidate.hostname === host.hostname
      : candidate.host === host.host;
  });
}

function isBindAddressAuthority(host: URL, bindHost: string | undefined): boolean {
  if (bindHost === undefined) return false;
  const zoneAt = bindHost.indexOf("%");
  const address = zoneAt === -1 ? bindHost : bindHost.slice(0, zoneAt);
  const bindUrl = parseAuthority(address.includes(":") ? `[${address}]` : address);
  return bindUrl !== undefined && bindUrl.hostname === host.hostname;
}

function isSameAuthorityOrigin(origin: string, host: string): boolean {
  let originUrl: URL;
  try { originUrl = new URL(origin); }
  catch { return false; }
  const scheme = originUrl.protocol === "https:" ? "https:"
    : originUrl.protocol === "http:" ? "http:"
      : undefined;
  if (scheme === undefined) return false;
  const hostUrl = parseAuthority(host, scheme);
  return hostUrl !== undefined && originUrl.host === hostUrl.host;
}

function trustedHostUrl(
  request: WorkspaceTrustRequest,
  trustedHosts: readonly string[],
  bindHost?: string,
  protocol: "http:" | "https:" = "http:"
): { readonly authority: string; readonly host: URL } | undefined {
  const authority = header(request.headers, "host");
  if (authority === undefined) return undefined;
  const host = parseAuthority(authority, protocol);
  if (host === undefined) return undefined;
  if (!isLoopbackHostname(host.hostname)
    && !isTrustedAuthority(host, trustedHosts, protocol)
    && !isBindAddressAuthority(host, bindHost)) {
    return undefined;
  }
  return { authority, host };
}

/** Reject malformed declarations at plugin load instead of silently widening access. */
export function assertTrustedWorkspaceAuthority(entry: string): void {
  const url = parseAuthority(entry);
  if (url !== undefined && canonicalAuthority(entry, url) === entry.toLocaleLowerCase()) return;
  throw new Error(`oh-story: trustedHosts entry ${JSON.stringify(entry)} is not a bare host[:port] authority`);
}

/**
 * Same browser trust boundary as DSH's native API: every request must address a
 * loopback, bind-IP, or explicitly trusted Host, and browser markers must be same-origin.
 */
export function isTrustedWorkspaceRequest(
  request: WorkspaceTrustRequest,
  trustedHosts: readonly string[],
  bindHost?: string,
  protocol: "http:" | "https:" = "http:"
): boolean {
  const resolved = trustedHostUrl(request, trustedHosts, bindHost, protocol);
  if (resolved === undefined) return false;
  if (header(request.headers, "sec-fetch-site") === "cross-site") return false;
  const origin = header(request.headers, "origin");
  if (origin === undefined) return true;
  return isSameAuthorityOrigin(origin, resolved.authority);
}
