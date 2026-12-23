# Security Policy

## Supported versions

Security fixes land on the latest published `@oh-story/dsh` release. Report issues against `main`.

## Reporting a vulnerability

Please do not open a public issue for a suspected vulnerability. Use GitHub's private
[Report a vulnerability](https://github.com/zenstory-ai/oh-story-dsh/security/advisories/new)
form instead. Include the DSH version, the plugin version, and a reproduction. We aim to
acknowledge within 72 hours.

Vulnerabilities in DeepSeek Harness itself belong to the
[upstream project](https://github.com/deepseek-ai/deepseek-harness).

## Trust boundary

`@oh-story/dsh` runs as a Cordis plugin inside a DSH process. DSH owns models, credentials, sandbox policy, tool permissions, and approvals. The plugin opens no network listener of its own and starts no second agent runtime.

The plugin mounts `/api/oh-story/*` routes on DSH's existing web server: `workspace` for the creative file listing, `file` for reads and versioned writes, `media` for read-only previews, `config` for plugin setting state, and `workbench.css` for the workbench stylesheet. The names are `WORKBENCH_ROUTES` in `packages/dsh-plugin/src/plugin-contract.ts`.

- **Browser trust.** Workspace, file, media, and config requests enforce Host, `Origin`, and Fetch Metadata checks matching DSH's native API boundary. Only loopback authorities are trusted by default; non-loopback deployments must list each authority in `trustedHosts`, and malformed entries fail plugin loading.
- **Session scoping.** Workspace paths come from the DSH Session, never from a request-supplied working directory. Child-Agent Sessions receive no editor route.
- **Path containment.** Creative file access uses an allowlist of directories and extensions covering the long-form novel layout and the short-story root files; the accepted families are `STORY_DIRECTORY_FAMILIES`, `SHORT_STORY_FILE_FAMILIES`, `SETTINGS_SUBDIRECTORY_FAMILIES`, and `BOOK_FILE_FAMILIES`, generated into `packages/dsh-plugin/src/creative-paths.contract.generated.ts` from the shared layout authority, so the plugin and the craft scripts cannot name different directories. The current Agent's DSH `FileSystem` resolves paths and verifies containment inside its workspace. Media previews are extension-allowlisted and read-only.
- **Concurrent writes.** Reads return the DSH filesystem's opaque version. Writes pass that version to atomic `replaceIfVersion` under the current Session's sandbox policy, rejecting stale saves instead of overwriting concurrent changes.

## Bundled knowledge set

Oh Story is maintained in this repository and is the only bundled knowledge set. `pnpm build` drops the upstream workspace and platform glue that DSH replaces or cannot ship — the standalone dashboard server and its guide, the `story-setup` deployers and reference copies written for other agent hosts, and one ignored local backup — and `scripts/check-oh-story-index.ts` fails when any of them reappears. That list is `ohStoryPlatformGlue` in `scripts/knowledge-assets.ts`, and it is the only exclusion list for the knowledge set.

The rank scrapers are shipped, not excluded: `story-long-scan` and `story-short-scan` run `*-rank-scraper.js` through the bundled `browser-cdp` skill, which drives a Chrome the author has started. They read public listing pages only, and they do not bypass a captcha, a paywall, or an access control on the author's behalf.
