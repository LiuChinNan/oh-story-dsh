# Ownership-only draft of the oh-story-dsh architecture spec.
# Deepening (forbids, anchors, operations, states, flows, invariants, decisions) is a later pass.
#
# Intent sources read for this draft: AGENTS.md, docs/ARCHITECTURE.md, docs/DATA-CONTRACT.md,
# CONTRIBUTING.md, README.md, package.json scripts, pnpm-workspace.yaml,
# .github/workflows/{ci,release,real-provider,upstream-updates}.yml,
# packages/dsh-plugin/package.json (exports + dsh.bundle), packages/knowledge/oh-story/manifest.json.

import ael
import ael.impl
import ael.ref

# ---------------------------------------------------------------------------
# Product package: the single published artifact @oh-story/dsh
# ---------------------------------------------------------------------------

ael.Component("dsh_plugin_bundle") {
    runtime = "cordis_plugin_package"
    title = "DSH Plugin Package"
    statement = "The one published package @oh-story/dsh: its Host and Browser entry exports and the DSH bundle patch are the product boundary DSH loads."
    rationale = "docs/ARCHITECTURE.md and docs/RELEASING.md describe one product package with a Host entry and a Browser entry; everything else in the repo is not shipped as runtime code."
}

ael.Component("dsh_host_adapter") {
    parent = ref.component("dsh_plugin_bundle")
    runtime = "dsh_host_process"
    title = "DSH Host Adapter"
    statement = "Registers the plugin's Host-side contributions to DeepSeek Harness: Skill and Role providers, the oh_story_role and oh_story_bundled_reference tools, prose hooks, and the Session-scoped workspace routes."
    rationale = "docs/ARCHITECTURE.md 'Host entry' lists exactly these five contributions; DSH owns agents, sessions, models and permissions, so this adapter only registers and forwards."
    implements = [ref.interface("workbench_http_api"), ref.interface("role_tool_api")]
    satisfies = [ref.requirement("workbench_editor_api"), ref.requirement("role_activation_tool")]
    preserves = [ref.invariant("creative_paths_confined"), ref.invariant("prose_requires_outline_or_import"), ref.invariant("chapter_extractor_write_fenced"), ref.invariant("bundled_reference_pinned")]
    forbids = [
        ael.Forbid(ref.component("creative_workbench")) {
            reason = "The Host entry runs in the DSH host process; the Browser entry imports react-dom and DOM code, which must never load there. The intended edge is client -> host, not the reverse."
        },
        ael.Forbid(ref.component("product_harness")) {
            reason = "Runtime code must not import build, smoke-test or release scripts; the harness depends on the plugin at build time, never the reverse."
        }
    ]
}

ael.Component("creative_workbench") {
    parent = ref.component("dsh_plugin_bundle")
    runtime = "dsh_browser_web"
    title = "Creative Workbench Browser Entry"
    statement = "Renders the Session-scoped creative workbench through DSH Browser slots: file tree, editor and Markdown/JSONL preview, live file following, welcome guide and workbench settings."
    rationale = "docs/ARCHITECTURE.md 'Browser entry' names the four registered slots and the creative-file presence rule; the workbench never becomes a second source of project state."
    consumes = [ref.interface("workbench_http_api")]
    preserves = [ref.invariant("creative_paths_confined"), ref.invariant("markdown_preview_safe"), ref.invariant("live_mutation_preview_is_conservative")]
    forbids = [
        ael.Forbid(ref.component("product_harness")) {
            reason = "The Browser entry ships as lib/client.js; importing build, smoke or release scripts would pull Node-only harness code into the shipped client bundle."
        }
    ]
    uses = [
        ael.Use(ref.component("dsh_host_adapter")) {
            purpose = "Reuses the Host's creative-path and story-flow contract modules so Browser and Host agree on which workspace files open the workbench."
        }
    ]
}

# ---------------------------------------------------------------------------
# First-party knowledge bundle: Skills and Roles maintained in this repo
# ---------------------------------------------------------------------------

ael.Component("story_knowledge") {
    title = "Oh Story Knowledge Bundle"
    statement = "The first-party Oh Story skill set and specialist Roles: manifest.json is the registry of record, roles/*.md are the pinned Role craft definitions, and there is no upstream sync."
    rationale = "AGENTS.md '知識資產' and docs/ARCHITECTURE.md 'Upstream assets': this repo is the canonical fork, assets:index:story rewrites the registry, assets:check fails on drift."
}

ael.Component("story_skills") {
    parent = ref.component("story_knowledge")
    runtime = "host_skill_scripts"
    title = "Oh Story Skills"
    statement = "The novel-craft skills themselves: SKILL.md and references plus the standalone Node/Python scripts each skill runs, one directory per skill."
    rationale = "AGENTS.md keeps this set first-party with no upstream sync; the bundle ships skills as directories a new skill can join, so the broad glob belongs here."
    preserves = [ref.invariant("tracking_views_script_owned"), ref.invariant("adult_characters_only"), ref.invariant("speech_gate_requires_voice_or_exempt"), ref.invariant("shared_script_copies_match_manifest"), ref.invariant("book_artifacts_validate_or_fail"), ref.invariant("state_is_a_rebuildable_projection"), ref.invariant("entity_ids_are_x_tags")]
}

ael.Component("shared_craft_scripts") {
    parent = ref.component("story_knowledge")
    runtime = "host_skill_scripts"
    title = "Shared Craft Scripts"
    statement = "The single source of craft scripts copied into skills, with shared/manifest.json recording which skills may hold a copy."
    rationale = "AGENTS.md '共用紀律' and CONTRIBUTING.md: shared scripts have exactly one source, consumers are declared in the manifest, assets:check:shared compares copies and assets:sync:shared applies them."
    implements = [ref.interface("book_artifact_json")]
    preserves = [ref.invariant("tracking_views_script_owned"), ref.invariant("adult_characters_only"), ref.invariant("speech_gate_requires_voice_or_exempt"), ref.invariant("shared_script_copies_match_manifest"), ref.invariant("book_artifacts_validate_or_fail"), ref.invariant("state_is_a_rebuildable_projection"), ref.invariant("entity_ids_are_x_tags")]
}

# ---------------------------------------------------------------------------
# Repo tooling that is not shipped as runtime code
# ---------------------------------------------------------------------------

ael.Component("knowledge_tooling") {
    title = "Knowledge Registry And Contract Tooling"
    statement = "Builds and checks the knowledge registries, JSON data contracts and derived documentation the repo's verify gate depends on."
    rationale = "package.json verify steps (assets:index:story, assets:check, assets:check:shared, docs:*:check, the test:* scripts) plus CONTRIBUTING.md's CI Quality gate make this the repo's knowledge-consistency lane."
}

ael.Component("product_harness") {
    title = "Build, Integration And Release Harness"
    statement = "Bundles the plugin, enforces the DSH boundary and packaged-artifact path rules, runs the packaged DSH Web integration and demo rendering, and performs release and upstream-update steps."
    rationale = "CONTRIBUTING.md's three test layers, docs/RELEASING.md and .github/workflows/{ci,release,real-provider}.yml define this gate; nothing here is loaded by DSH at runtime."
    preserves = [ref.invariant("release_bundle_excludes_dev_artifacts")]
    uses = [
        ael.Use(ref.component("dsh_host_adapter")) {
            purpose = "Imports the plugin's contract constants and path policy when bundling, so the build consumes the same identifiers the Host entry publishes."
        },
        ael.Use(ref.component("knowledge_tooling")) {
            purpose = "Imports the knowledge bundle layout and exclusion lists when copying the Oh Story set into the package."
        }
    ]
}

# --- Ownership territories (globs only match source files) ---

# Test files (packages/dsh-plugin/tests/**, scripts/tests/**, scripts/*.test.mjs) are not indexed as
# source, so no owns glob can claim them; bind them in the deepening pass through verified_by.


impl.Bind(ref.component("dsh_host_adapter")) {
    owns = [
        impl.glob("packages/dsh-plugin/src/*.ts", "Host entry and its contributions: skill/role providers, role and reference tools, prose hooks, workspace routes and path guards."),
    ]
}

impl.Bind(ref.component("creative_workbench")) {
    owns = [
        impl.glob("packages/dsh-plugin/src/client/**", "Browser-side workbench React code mounted into DSH conversation and shell slots."),
    ]
}

impl.Bind(ref.component("story_skills")) {
    owns = [
        impl.glob("packages/knowledge/oh-story/skills/**", "One directory per skill: SKILL.md, references, and the standalone scripts the skill runs inside the host workspace."),
    ]
}

impl.Bind(ref.component("shared_craft_scripts")) {
    owns = [
        impl.glob("packages/knowledge/oh-story/shared/**", "Single-source craft scripts and the consumer manifest that records which skills receive a copy."),
    ]
}

impl.Bind(ref.component("knowledge_tooling")) {
    owns = [
        impl.glob("scripts/formal/**", "Formal-model sample checks for the Markdown/JSON data conversion."),
        impl.glob("scripts/check-oh-story-index.ts", "Fails when the skill/role registry, versions or packaging exclusions drift."),
        impl.glob("scripts/index-oh-story-assets.ts", "Rewrites packages/knowledge/oh-story/manifest.json from the skill and role directories."),
        impl.glob("scripts/check-oh-story-schemas.mjs", "Validates the book-artifact JSON schemas against L001-L009, including diff-scoped full-key-path guide-word rules."),
        impl.glob("scripts/schema-guide-rules.mjs", "Loads full-key-path field-glossary.json, computes diff scope, enforces L009 on guide words and reports lexical layer mismatches."),
        impl.glob("scripts/annotate-oh-story-schemas.mjs", "Checks and fills Chinese property descriptions from full-key-path field-glossary.json (schemaVersion 3); never injects enum."),
        impl.glob("scripts/guide-word-atlas.mjs", "Derives and checks domain, persona and realism on every full-key-path guide word from module ownership and persona-map."),
        impl.glob("scripts/apply-story-io-contract.mjs", "Applies the shared story input/output envelope across skill schemas."),
        impl.glob("scripts/knowledge-assets.ts", "Names the knowledge bundle layout and the packaging exclusions the index check asserts."),
        impl.glob("scripts/asset-sync-utils.ts", "File comparison helpers shared by the registry and shared-copy checks."),
        impl.glob("scripts/sync-shared-assets.mjs", "Checks or applies the shared-script copies declared in shared/manifest.json."),
        impl.glob("scripts/audit-schema-naming.mjs", "Report-only audit of persisted-field naming against full-key-path field-glossary.json: collision, synonym, plural, banned and identity passes; a human decides each finding."),
        impl.glob("scripts/audit-schema-overlap.mjs", "Reports overlapping schema definitions that should reuse core objects."),
        impl.glob("scripts/build-kind-inventory.mjs", "Generates and checks the kind inventory document from the schemas."),
        impl.glob("scripts/build-api-diagrams.mjs", "Generates and checks the API diagram documents."),
        impl.glob("scripts/build-adult-template-doc.mjs", "Generates and checks the adult content template document from its schema."),
        impl.glob("scripts/md-data-to-json.mjs", "Converts legacy Markdown data ledgers to the JSON forms and their inventories."),
        impl.glob("scripts/schema-module-graph.mjs", "Collects $defs and module edges across the shared schema documents for the ownership and edge checks."),
        impl.glob("scripts/joern-key-evidence.mjs", "Collects code-query evidence for key-literal handling in the data conversion."),
        impl.glob("scripts/md-table-query.mjs", "Reads Markdown tables out of JSON or Markdown documents and queries their rows by header name, for the ledger and key-evidence checks."),
        impl.glob("scripts/sync-layout-contract.mjs", "Generates and checks the plugin's layout contract module from the single JS layout authority, so the plugin keeps no second hand-written copy."),
        impl.glob("scripts/fixture-tools/**", "Author-side fixture tools that copy, generate, commit and repair demo book state."),
    ]
}

impl.Bind(ref.component("product_harness")) {
    owns = [
        impl.glob("scripts/build-dsh-plugin.ts", "Builds the Host and Browser bundles and the shipped knowledge copy, failing on excluded or development-only artifacts."),
        impl.glob("packages/dsh-plugin/build-path-policy.ts", "Decides which workspace-local artifacts must never enter the packaged bundle."),
        impl.glob("scripts/check-dsh-boundary.ts", "Fails when the plugin reaches past the DSH public surface it is allowed to use."),
        impl.glob("scripts/native-dsh-smoke.ts", "Installs the built tarball into an isolated official DSH Web and exercises Session, Skills, Role and UI with fixed stub responses."),
        impl.glob("scripts/native-dsh-real.ts", "Manual real-provider compatibility run against official DeepSeek, kept out of ordinary PR CI."),
        impl.glob("scripts/native-dsh-helpers.ts", "Shared isolation, fixture and redaction helpers for the packaged DSH integration runs."),
        impl.glob("scripts/render-workbench-demo.ts", "Re-records the README demo captures, with an explicit mock mode for local debugging."),
        impl.glob("scripts/release.mjs", "Version, changelog, installation-example and tarball steps behind the release gate."),
        impl.glob("scripts/upstream-updates.mjs", "Reports upstream skill-set changes for review without syncing them into this repo."),
    ]
}

# ---------------------------------------------------------------------------
# Interfaces
# ---------------------------------------------------------------------------

ael.Interface("workbench_http_api") {
    mechanism = "api"
    compatibility = "Additive JSON fields only; the Browser tolerates absent optional fields (truncated, welcomeGuide) from an older Host."
    delivery = "Request/response over DSH connection.fetch, mounted under /api/oh-story/*"
    title = "Workbench HTTP API"
    statement = "The editor endpoints the Browser workbench calls: config, workspace listing, versioned text read/save, media streaming and the combined stylesheet."
    preserves = [ref.invariant("creative_paths_confined")]
}

ael.Interface("role_tool_api") {
    mechanism = "api"
    compatibility = "Tool names and parameter schemas are stable; the Role set is a closed enum bumped with the knowledge bundle."
    title = "Role Tool API"
    statement = "The oh_story_role and oh_story_bundled_reference tool contracts exposed to DSH agents."
}

ael.Interface("book_artifact_json") {
    mechanism = "format"
    compatibility = "Each kind is versioned by schema_version; consumers reject unknown versions and reject undeclared fields, because schemas close documents with additionalProperties/unevaluatedProperties."
    title = "Book Artifact JSON Envelope"
    statement = "The JSON envelope shared by in-book artifacts: schema_version plus an independent kebab-case kind, reusing core objects through $defs instead of restating them."
}

# ---------------------------------------------------------------------------
# Requirements and constraints
# ---------------------------------------------------------------------------

ael.Requirement("workbench_editor_api") {
    title = "Browser-editable creative workspace"
    statement = "An author can list, read, preview, stream media from and save the workspace's creative files through the DSH-authenticated Oh Story API without leaving the conversation."
}

ael.Requirement("role_activation_tool") {
    title = "Bundled specialist roles"
    statement = "An agent can run one of the bundled Oh Story specialist Roles as a DSH child with least-privilege tools, and read only the pinned craft references that Role needs."
}

ael.Constraint("dsh_runtime_boundary") {
    category = "platform"
    scope = [ref.component("dsh_plugin_bundle")]
    title = "DSH owns the runtime"
    statement = "The plugin registers contributions into an existing DSH process. It never starts a second agent runtime, session transport, dashboard, SSE stream or model configuration, and no independent polling loop runs beyond the workbench's bounded workspace re-list while a Session is live."
}

ael.Constraint("book_artifact_format") {
    category = "policy"
    scope = [ref.component("story_knowledge"), ref.component("shared_craft_scripts")]
    title = "JSON book artifacts"
    statement = "Only chapter prose is Markdown in a book. Every other in-book artifact is JSON reusing the core envelope, and a new feature must not add a Markdown format."
}

# ---------------------------------------------------------------------------
# Configs
# ---------------------------------------------------------------------------

ael.Config(ref.component("dsh_host_adapter"), "editor_max_bytes") {
    set_at = "boot"
    default = "2097152"
    title = "Editor size limit"
    statement = "Largest file the workbench will read or save; reads, saves and request bodies beyond it are rejected with 413."
}

ael.Config(ref.component("dsh_host_adapter"), "trusted_hosts") {
    set_at = "boot"
    title = "Trusted host authorities"
    statement = "Bare host[:port] authorities accepted besides loopback and the bind address; malformed entries abort plugin load instead of widening access."
}

ael.Config(ref.component("dsh_host_adapter"), "welcome_guide") {
    set_at = "dynamic"
    values = ["true", "false"]
    default = "true"
    title = "Welcome guide"
    statement = "Whether a blank Session shows the WelcomeGuide; read live by the config route, the workspace payload and the Plugins page switch."
}

# ---------------------------------------------------------------------------
# Assumptions
# ---------------------------------------------------------------------------

ael.Assumption("dsh_connection_auth_is_primary") {
    title = "DSH connection auth is the primary trust boundary"
    statement = "The DSH connection.fetch layer already enforces Host, Origin and Fetch-Metadata checks for /api/oh-story requests, so the plugin's exported isTrustedWorkspaceRequest is defense in depth rather than the request gate."
    if_broken = "A cross-site browser request could reach the editor routes, since handleApiFetch does not itself call isTrustedWorkspaceRequest."
    rationale = "registerWorkspaceRoute's comment says the routes inherit DSH connection auth and client-connection.trustedHosts natively; the only import of the trust helper on the request path today is index.ts's load-time assertion of trustedHosts entries."
}

# ---------------------------------------------------------------------------
# States
# ---------------------------------------------------------------------------

ael.State(ref.component("dsh_host_adapter"), "workbench_stylesheet_cache") {
    form = "cache"
    persistence = "memory"
    access = "owner_only"
    concurrency = "single_owner"
    consistency = "single in-flight load shared by concurrent readers"
    invalidation = "Empty reads are never cached so transient rebuild failures recover; resetWorkbenchStylesheetCache clears it for recovery and tests; the version hash changes when the concatenated CSS changes."
    title = "Workbench stylesheet cache"
    statement = "The combined workbench CSS, its byte length, version hash and ETag, loaded once from lib/workbench.css or the source CSS files and served with immutable caching when the query version matches."
}

ael.State(ref.component("creative_workbench"), "session_workbench_memory") {
    form = "store"
    persistence = "memory"
    access = "owner_only"
    concurrency = "single_owner"
    consistency = "per-session snapshot; unsaved buffers outrank incoming agent or disk updates"
    invalidation = "Bounded by MAX_SESSION_MEMORY, least-recently-used sessions evicted; a file entry lives until saved, discarded, or its session ends."
    title = "Session workbench memory"
    statement = "Per-Session editor buffers, selected file, preview mode and unsaved edits, so switching files or receiving agent updates never discards an author's text."
}

ael.State(ref.component("shared_craft_scripts"), "tracking_checkpoint") {
    form = "store"
    persistence = "disk"
    access = "owner_only"
    concurrency = "mutex"
    consistency = "single commit point: the chapter delta record, view and personal entry files are written first, then the checkpoint carrying their manifest; a file whose digest does not match is not trusted"
    title = "Tracking checkpoint"
    statement = "The book's _tracking-state.json: position, state_revision, bookkeeping and the manifest of committed entry files (including tracking/personal), written only through tracking_commit.js."
}

ael.State(ref.component("shared_craft_scripts"), "tracking_entry_files") {
    form = "store"
    persistence = "disk"
    access = "owner_only"
    concurrency = "mutex"
    title = "Tracking entry files"
    statement = "The per-subject living state as JSON entry documents: tracking/characters/*.json, tracking/foreshadow/*.json and tracking/timeline/*.json, committed by tracking_commit.js and trusted through the checkpoint manifest."
}

ael.State(ref.component("shared_craft_scripts"), "tracking_views") {
    form = "cache"
    persistence = "disk"
    access = "owner_only"
    derived_from = ref.component("shared_craft_scripts").state("tracking_entry_files")
    invalidation = "Regenerated from the entry files and checkpoint on every successful commit; hand edits are rejected."
    title = "Tracking views"
    statement = "The human-readable context, per-chapter records, character cards, foreshadow list and timelines projected from the entry files and checkpoint."
}

ael.State(ref.component("shared_craft_scripts"), "review_ledgers") {
    form = "store"
    persistence = "disk"
    access = "owner_only"
    consistency = "append-only: raw inputs and candidates are never rewritten or deleted; decisions is a slug-keyed map so a candidate has at most one decision, and accepted/rejected are views projected by listsOf"
    title = "Review ledgers"
    statement = "The author's decision memory at .story/reviews/<kind>/<id>.json: raw inputs, candidates and a decisions map keyed by candidate slug; accepted and rejected are read-only views projected by listsOf, never stored. A proposed tracking transaction lands here as one candidate per entity, in that entity's own ledger (tracking-character, tracking-faction, tracking-world)."
}

# ---------------------------------------------------------------------------
# Invariants
# ---------------------------------------------------------------------------

ael.Invariant("creative_paths_confined") {
    category = "security"
    scope = [ref.component("dsh_host_adapter"), ref.component("creative_workbench")]
    title = "Creative paths stay inside the workspace"
    statement = "Every accepted creative path is relative, has no dot-prefixed segment, and resolves inside both the creative root and the workspace root; Host and Browser share the same creative-root rule."
    description = "Verified by route tests that reject symlinks and dotfiles and by client tests that accept only editable story paths inside the current workspace."
}

ael.Invariant("prose_requires_outline_or_import") {
    category = "safety"
    scope = [ref.component("dsh_host_adapter")]
    title = "New prose needs its outline"
    statement = "A first or new chapter prose write is denied unless the matching chapter outline exists and is non-empty, or an import window is open while tracking state is absent; rewriting an existing chapter is not gated on its outline."
}

ael.Invariant("tracking_state_valid_before_prose") {
    category = "safety"
    scope = [ref.component("dsh_host_adapter")]
    title = "Tracking state is valid before prose"
    statement = "When a long-form book has tracking state and the calling Agent's filesystem can read it, any chapter prose write (new chapter or rewrite) is denied unless _tracking-state.json parses, is schema_version 4, and has integer state_revision and last_committed_chapter; the author is told to re-import instead of hand-repairing the ledger."
}

ael.Invariant("chapter_extractor_write_fenced") {
    category = "security"
    scope = [ref.component("dsh_host_adapter")]
    title = "Chapter extractor is write-fenced"
    statement = "A chapter-extractor child may mutate only {拆文目录}/_analysis_cache/输入-{RAW|REUSE}-{起章}-{止章}.md; any other mutation, an unknown project root, or a child without a filesystem is denied."
}

ael.Invariant("bundled_reference_pinned") {
    category = "security"
    scope = [ref.component("dsh_host_adapter")]
    title = "Bundled references are pinned"
    statement = "oh_story_bundled_reference serves only canonical story-setup references inside the bundled package; path escape or a scoped same-name shadow is rejected instead of executing untrusted reference code."
}

ael.Invariant("versioned_save_never_overwrites") {
    category = "consistency"
    scope = [ref.component("dsh_host_adapter")]
    title = "Saves are version-checked"
    statement = "A workbench save is applied only when its baseVersion matches the file's current opaque version; a stale version returns 412 and leaves the file untouched."
    description = "Enforced by handleApiFetch's replaceIfVersion write and mapFsError's 412 mapping. No unit test exercises the POST route's stale-version path today; this is a test gap, not an unverified claim."
}

ael.Invariant("markdown_preview_safe") {
    category = "security"
    scope = [ref.component("creative_workbench")]
    title = "Markdown preview never executes HTML"
    statement = "Raw HTML in a preview renders as inert text, paired HTML comments are hidden outside code blocks, and only http/https links plus safe image sources activate."
}

ael.Invariant("tracking_views_script_owned") {
    category = "consistency"
    scope = [ref.component("shared_craft_scripts"), ref.component("story_skills")]
    title = "Tracking views are script-owned"
    statement = "Tracking views and entry files are written by tracking_commit.js and never hand-edited; the checkpoint manifest names the committed entry files and digests, and a file whose bytes do not match is not trusted."
}

ael.Invariant("adult_characters_only") {
    category = "safety"
    scope = [ref.component("shared_craft_scripts"), ref.component("story_skills")]
    title = "R-18 actors are adults"
    statement = "An R-18 book declares its adults-only boundary once at the book level (premise.adult_profile.adult_only); no character-level or scene-level gate re-validates it."
}

ael.Invariant("speech_gate_requires_voice_or_exempt") {
    category = "consistency"
    scope = [ref.component("shared_craft_scripts"), ref.component("story_skills")]
    title = "Diction cultures require a resolvable speech profile"
    statement = "A relation edge whose endpoints resolve to a culture carrying at least one diction must resolve a speech profile from one of three sources: a non-empty per-character speech profile (from_voice or to_voice, at least one side), a non-empty speech_exempt reason, or a resolvable title default (the counterpart uses the default keigo or plain register of the highest-tier x-tag title held by the other endpoint). The first two are mutually exclusive; a per-character speech profile overrides the title default; a title default holds as the floor below the intimacy relief tier and yields to endearment only where the title explicitly permits relief; a speech turn needs at_chapter as an integer >= 1 and a non-empty how. The gate is book-lint rule X007 in shared/scripts/book-lint-rules-x.js; it resolves documents directly (root-level or sections-level dictions, bare or culture-prefixed ids, endpoints matched by id, slug, name or filename)."
    description = "Verified by scripts/tests/book-lint-speech-gate.test.mjs with red-green evidence: 12 cases all failing before the rule existed (checkSpeechGate undefined) and all passing after; the title-default branch adds red-green cases where an unresolvable title default still triggers X007 and where a per-character speech profile overrides the default; a real fixture run with --rules X007 reports zero findings when no culture directory exists."
}

ael.Invariant("shared_script_copies_match_manifest") {
    category = "consistency"
    scope = [ref.component("shared_craft_scripts"), ref.component("story_skills")]
    title = "Shared copies match the manifest"
    statement = "Every copy of a shared script under a skill is byte-identical to shared/, and only skills listed in shared/manifest.json hold a copy; assets:check:shared fails on drift."
    description = "Checked by pnpm assets:check:shared (scripts/sync-shared-assets.mjs --check); no test file binds this today."
}

ael.Invariant("review_memory_single_appender") {
    category = "consistency"
    scope = [ref.component("shared_craft_scripts"), ref.component("story_skills")]
    title = "Review ledgers have one appender"
    statement = "Review decisions are stored once as a slug-keyed map; the accepted and rejected views, their one-id-space rule and their schema checks are implemented once in shared/scripts/review-ledger.js; the review CLI and tracking propose call it and keep no second copy of that logic."
    description = "Bound to appendReview in shared/scripts/review-ledger.js and verified by scripts/tests/review-contract.test.mjs, scripts/tests/tracking-propose.test.mjs and scripts/tests/tracking-single-writer.test.mjs."
}

ael.Invariant("canonical_writes_behind_proposals") {
    category = "consistency"
    scope = [ref.component("shared_craft_scripts"), ref.component("story_skills")]
    title = "Canonical writes require a decision"
    statement = "Writers that change canonical book documents (prose, tracking state, personal state, outline layers, volume plans, settings) either project an accepted Review/proposal item or refuse before writing; recomputable derivatives and migration tools are exempt."
    description = "Enforced by the proposal gates in project_layers.js, volume-plan-gate.js, bible-sections.js, reverse-settings.js, storyctl.js and tracking_commit.js; proposeTransaction only appends Review candidates while applyTransaction is the single checkpoint writer (verified by scripts/tests/tracking-single-writer.test.mjs with red-green evidence); bound to the gate verifiers below."
}

ael.Invariant("punctuation_rules_single_core") {
    category = "consistency"
    scope = [ref.component("shared_craft_scripts"), ref.component("story_skills")]
    title = "Punctuation rules have one home"
    statement = "Markdown and JSON prose normalization call one shared/scripts/normalize-punctuation-core.js; a prose candidate is normalized when it is formed, and apply performs only a read-only check so the candidate stays the authority."
    description = "Bound to normalizeJsonTarget in shared/scripts/normalize-punctuation-json.js and verified by scripts/tests/normalize-punctuation-json.test.mjs."
}

ael.Invariant("book_artifacts_validate_or_fail") {
    category = "consistency"
    scope = [ref.component("shared_craft_scripts")]
    title = "Invalid artifacts fail closed"
    statement = "Machine input and output are schema-validated; a validation failure exits non-zero, writes no file, and prints no half-finished artifact."
    description = "Enforced by shared/scripts/json-schema.js consumers such as tracking_commit.js; the validator itself is covered by scripts/tests/json-schema.test.mjs."
}

ael.Invariant("release_bundle_excludes_dev_artifacts") {
    category = "consistency"
    scope = [ref.component("product_harness"), ref.component("dsh_plugin_bundle")]
    title = "Release bundle excludes development artifacts"
    statement = "The packaged bundle never contains excluded scrapers or dashboards, development React builds, parallel-runtime markers, or generated lib/ and tarball artifacts in Git history."
}

# ---------------------------------------------------------------------------
# Decisions
# ---------------------------------------------------------------------------

ael.Decision("dsh_owns_runtime") {
    rationale = "docs/ARCHITECTURE.md's ownership table gives DSH workspace, session, history, agent loop, provider, model, credentials, presets, tools, permissions and approvals; the plugin contributes only its domain surface."
    governs = [ref.component("dsh_plugin_bundle"), ref.component("dsh_host_adapter")]
    rejected_alternatives = {
        embedded_runtime = "A second agent runtime, session transport or dashboard would duplicate DSH state and split the author's history across two sources."
    }
    title = "DSH owns the runtime"
    statement = "The plugin never reimplements DSH's agent loop, session store, model provider or UI shell; it registers into them."
}

ael.Decision("single_story_workbench") {
    rationale = "The Oh Story contract is one creative workspace, and docs/ARCHITECTURE.md states the single Oh Story workbench is the only mode; a mode axis would fragment file state and navigation."
    governs = [ref.component("creative_workbench")]
    rejected_alternatives = {
        per_genre_workbenches = "Separate long/short/scan workbenches would compete for the same conversation layout and duplicate the file tree, editor and buffers."
    }
    title = "One workbench mode"
    statement = "The Browser exposes exactly one workbench mode (story), even though the mode list is typed as an array for future DSH tab plumbing."
}

ael.Decision("json_over_markdown_artifacts") {
    rationale = "AGENTS.md requires machine-validated artifacts: JSON with schema_version and kind lets shared core objects be reused and every consumer validate input and output, while Markdown cannot enforce a contract."
    governs = [ref.component("story_knowledge"), ref.component("shared_craft_scripts")]
    rejected_alternatives = {
        markdown_per_artifact = "Free-form Markdown in-book formats cannot be schema-validated and drift into incompatible hand-written shapes."
    }
    title = "JSON for book artifacts"
    statement = "Chapter prose stays Markdown; every other in-book artifact is JSON on the core envelope."
}

ael.Decision("shared_scripts_single_source") {
    rationale = "AGENTS.md fixes one source for shared scripts with consumers declared in shared/manifest.json; duplication without a manifest makes copies diverge invisibly."
    governs = [ref.component("shared_craft_scripts"), ref.component("story_skills")]
    rejected_alternatives = {
        copy_to_every_skill = "Copying to all skills regardless of use spreads code with no declared consumer and no drift check."
    }
    title = "Shared scripts have one source"
    statement = "shared/ is the only source of craft scripts; only manifest-listed skills may hold a copy, and the copies are checked byte-for-byte."
}

ael.Decision("domain_representative_names_and_profile_ownership") {
    rationale = "Profiles are containers, not a renaming tool: moving a field into a profile changes its path, never its name. The most representative noun of its domain wins, so the same word may be reused across domains (stance in politics and voice), while a same-name different-meaning collision inside one parent object is still forbidden. Global uniqueness of property names would force artificial qualifiers onto unrelated domains and invalidate already-settled schemas. Simple-english wording under the precedence dramaturgy > R-18 > CK3 keeps shared names anchored to the story and its adult vocabulary rather than to a game engine."
    governs = [ref.component("shared_craft_scripts"), ref.component("story_skills")]
    rejected_alternatives = {
        global_unique_property_names = "Renaming every cross-domain homonym to one global word produces artificial qualifiers and breaks settled contracts; the 2026-12-23 re-audit found zero same-parent collisions across 122 groups, so all stay keep.",
        abstract_four_domain_profile_tags = "A single set of four abstract profile names would erase the domain's own representative vocabulary and turn profiles into a generic attribute bag."
    }
    title = "Four-layer naming precedence and profile ownership"
    statement = "Identity outranks semantics: *_id for entities, *_slug for vocabulary, *_ref for logical references. A profile answers which question on this element, keeps the field name unchanged, and may differ per element. Enums are the preferred controlled vocabulary for guide values whenever the domain vocabulary is enumerable; author-extensible vocabulary still uses a slug with a catalog instead of other. Derived values are not stored and source prose fields are not split. scripts/schema-modules.json is the sole module ownership authority and docs/reference/schema-contexts.md is only its semantic view. For every new JSON class, field or file name, use simple-english wording under the semantic precedence dramaturgy > R-18 (ERO, Hentai, Adult scene) > CK3 (Policis, Alliense): first decide identity, then the dramatic concept (want, need, obstacle, stakes, turn, reveal, beat, payoff), then the adult concept (consent, intensity, sensitivity, limit, aftercare, climax, warnings; Japanese only as a display name while ids stay English), then borrow only CK3's data shape (id to catalog, closed enum, scalar map, holder, scope, trigger/effect separation) without engine words such as sim, game or modifier in shared names. Profile names answer which question on this element and may differ per element (Relation uses narration/politics, Scene uses move/politics, Character uses voice/sexual/relations); the most representative noun of the domain wins. External references supply data shapes and validation methods only: adult content, external workspace x-tag schemes and CK3 game data are not copied into shared schemas."
}

ael.Decision("json_is_a_hint_hard_and_soft_layers") {
    rationale = "AI writers receive the whole creative JSON key:value bundle as a writing brief, not a field-by-field API; no code reads an individual creative key. Treating schema completeness as story quality manufactures unread fields and false gates. Tools, the next agent and humans still need verifiable identities and ledgers, so the two kinds of claim are separated by document role: full-key-path field-glossary.json is the single authority for reviewed guide words, ordered by identity, dramaturgy, R-18 and CK3 shape. The HTML5 analogy is used only halfway: tags are semantic containers and global attributes map to shared core fragments, but browser-style error recovery has no reproducible equivalent in an LLM reader."
    governs = [ref.component("shared_craft_scripts"), ref.component("story_skills")]
    rejected_alternatives = {
        all_strict = "Strict schema everywhere is verifiable but forces writers to fill irrelevant hints and treats normal non-compliance as failure.",
        all_open = "Open schema everywhere frees hints but loses verifiable cross-file references and ledgers.",
        prose_only_without_schema = "Prose alone gives tools no stable keys.",
        universal_core_scene = "A generic core.Scene acting as a div removes semantic container names; containers must keep meaningful names.",
        per_key_consumer_branching = "Asking whether code branches on each creative key presumes a reader that does not exist; the real boundary is whether the whole document is a tool protocol or a guide bundle."
    }
    title = "JSON is a hint for writers, a contract for tools"
    statement = "Only entries in full-key-path field-glossary.json are reviewed guide words, classified in precedence order identity, dramaturgy, R-18 and CK3 shape; required is a writing agenda, enum is a reviewed controlled guide vocabulary, examples remain illustrative, and schema annotations carry no guide marker. L009 enforces on changed full paths that soft-layer words stay optional, with open containers, optional reviewed enums and additionalProperties:true on pure guide objects, while the lexical layer report stays report-only. The hard layer (x-tag, Ref and Slug identities, kind and schema_version envelope, cross-file references, digests, tracking state, book-level adult_only gate) keeps required, closed enums, patterns and additionalProperties:false regardless of writer compliance. A broken shape and a drifting story are different errors and validators must report them separately."
}

ael.Decision("culture_diction_from_ck3") {
    rationale = "CK3's own data files show how a culture carries speech norms: common/culture/cultures/00_japonic.txt defines a culture as a catalog-pointer container with convention slots (name_order_convention, ethos, heritage, language, martial_custom, head_determination, name_list), common/culture/pillars/*.txt define norms as typed entities carrying parameters consumed elsewhere via has_cultural_parameter, common/script_values/00_culture_values.txt plus defines measure cross-entity distance in named acceptance tiers (miniscule 1, minor 2.5, medium 5, major 10, massive 15) with multipliers (CULTURE_ACCEPTANCE_MULT_KNOWS_LANGUAGE = 0.5) and threshold-gated effects, and common/landed_titles/01_japan.txt selects per-relation guide text from scoped triggers over title tiers. The whole JSON bundle is handed to the AI writer as guide words (decision json_is_a_hint_hard_and_soft_layers), so norms are prose parameters, not booleans."
    governs = [ref.component("shared_craft_scripts"), ref.component("story_skills")]
    rejected_alternatives = {
        boolean_keigo_flag = "A keigo_society boolean cannot carry the norm's parameters, cannot vary per culture, and cannot measure N-to-M gaps; it was replaced by culture documents plus diction entities with parameters.",
        book_level_speech_norms_section = "Putting world_rule/rank_gap_rule/when_breaks in every book duplicates one culture's rules per book; mechanical norms belong to shared diction entities and the dramatic face of a norm stays a world Norm.",
        character_audience_index_voices = "Per-character audience-keyed voices cannot cross-check pair consistency and leave register drift unbounded in long books; it survives only as a migration staging format folded into Relation.Speech.",
        stored_rank_gap = "Storing a rank_tier or gap number would violate derived-values-are-not-stored; the gap is projected per chapter from title levels, shared diction and attitude/intimacy."
    }
    title = "Culture and diction shape borrowed from CK3"
    statement = "Speech norms live in a culture document (settings/cultures: id, name, language, dictions) whose diction entries (settings/dictions: typed entities with guide-word parameters address_default, politeness_default, title_gap_keigo, group_bend, group_rule, when_breaks, world_rule, sample_line, intimacy_relief_at, intimacy_endearment_at, nudity_no_exemption) are the mechanical layer; the dramatic face of the same norm stays a world Norm. The reference setup is a Japanese culture whose dictions include keigo_society (display name only; ids stay English). Every title (occupational, fictional and religious) is an x-tag entity in settings/titles with an ordered global tier and a default keigo or plain register directed from the counterpart toward the title holder; when a character holds several titles, the highest tier decides the default. A book turns the speech gate on by giving its characters that culture; Relation.Speech stores only the per-character delta from that title default and the personal pragmatics voice, and overrides the title default when present. Speech register between actors is derived, never stored as a rank: base is the title-level gap, halved when both sides share a diction (the analog of CK3's knows-language acceptance multiplier), adjusted by attitude and intimacy, and crossing a named tier threshold flips the register at a turn (at_chapter, how); the title default is the floor below the intimacy relief tier and yields to endearment only where the title explicitly permits relief. N-to-M group speech resolves the participant rank order per chapter and bends by the diction's group_bend parameter. Culture, diction, title and speech_gap values reach the writer only as named tiers and prose projections keyed by schema JSON paths through the whole-bundle dump."
}

ael.Decision("proposal_and_review_remain_separate_contexts") {
    rationale = "Proposal records one generation attempt (node, attempt, before/after hashes, backup, op) while Review records author decisions per subject; a single global Review ledger cannot hold both without embedding unrelated decisions into every Snapshot or leaving apply metadata outside the ledger anyway. Per-subject ledgers keep subject checks and Snapshot scoping meaningful, and proposal-accept.js translates an accepted item into a Review decision at the boundary instead of merging the two stores."
    governs = [ref.component("shared_craft_scripts"), ref.component("story_skills")]
    rejected_alternatives = {
        global_review_ledger_b1 = "One book-wide Review ledger under subject book:<id> embeds unrelated decisions into every character Snapshot, makes subject ownership checks vacuous, and still leaves before/after hashes, backup and op in the proposal transaction, so it does not remove the second store."
    }
    title = "Proposal and Review stay separate contexts"
    statement = "Proposal is the entry for one generation attempt; Review is the per-subject author decision memory; every canonical document is a projection of accepted Review/proposal items. Sharing rejection memory across the two contexts is a read-side mitigation, not a store merge. Chapter prose has no auto_accept exception: effective values merge accepted entries with pending candidates and exclude rejected ones."
}

ael.Decision("mechanical_writes_exempt_from_proposals") {
    rationale = "Recomputable outputs (derived indexes, migration conversions, punctuation repair, briefs and scraped data) carry no author decision; putting them in the Review queue floods the author's attention, forces auto-accept (which the project rejected in 2026-12-21), and replaces cheap recomputation with stateful decision invalidation. Drift checks and backups cover the risk instead."
    governs = [ref.component("shared_craft_scripts"), ref.component("story_skills")]
    rejected_alternatives = {
        full_ledger_for_mechanical_writes = "Ledgering every mechanical write yields a complete audit trail but floods the candidate queue, dilutes accepted as an authority signal, and makes deterministic regeneration stateful."
    }
    title = "Only decisions enter the proposal ledger"
    statement = "A canonical write goes through propose and apply when it encodes an author decision; recomputable derivatives, migration tools and generated artifacts stay direct and are verified by drift checks."
}

# ---------------------------------------------------------------------------
# Operations
# ---------------------------------------------------------------------------

ael.Operation(ref.component("dsh_host_adapter"), "serve_workbench_api") {
    interface = ref.interface("workbench_http_api")
    effects = ["io"]
    pre = ["The request is addressed to a loopback, bind-address or trusted Host authority accepted by the DSH connection layer."]
    post = [
        "Every response is JSON or media with no-store or explicit cache headers, and errors are mapped to an HTTP status instead of leaking filesystem details.",
        "A save is applied with replaceIfVersion under the session's sandbox policy and returns the new content, byte length and version."
    ]
    errors = {
        InvalidPath = "403 when the path is not a relative creative path, or resolves outside the creative root or workspace root.",
        UnsupportedType = "415 when the extension is not an editable text type or a supported media type.",
        TooLarge = "413 when the file or request body exceeds editor_max_bytes.",
        StaleVersion = "412 when the save's baseVersion no longer matches; the file is left unchanged and the author must resolve the conflict.",
        SessionNotEditable = "403 for a subagent session or a session with a parent session; child Sessions receive no editor route.",
        UnknownSession = "404 when the sessionId does not resolve to a DSH Agent."
    }
    preserves = [ref.invariant("creative_paths_confined"), ref.invariant("versioned_save_never_overwrites")]
    reads = [ref.component("dsh_host_adapter").state("workbench_stylesheet_cache")]
    title = "Serve the workbench API"
    statement = "Dispatches /api/oh-story requests: config and welcome-guide state, workspace listing with tracking metadata errors, versioned text read and save, ranged media streaming, and the combined stylesheet with ETag/304 handling."
}

ael.Operation(ref.component("dsh_host_adapter"), "register_workspace_routes") {
    interface = ref.interface("workbench_http_api")
    effects = ["io"]
    post = [
        "Routes mount exclusively on DSH connection.fetch.register under /api/oh-story/*, inheriting DSH connection auth, remote login, reverse proxies and Electron IPC.",
        "The versioned stylesheet link is injected on webserver/index-inject, and every disposer is released through a context effect."
    ]
    title = "Register workspace routes"
    statement = "Mounts the workbench fetch routes and the stylesheet link into the current DSH process, falling back to a direct connection service only when inject is unavailable."
}

ael.Operation(ref.component("dsh_host_adapter"), "load_workbench_stylesheet") {
    effects = ["io"]
    writes = [ref.component("dsh_host_adapter").state("workbench_stylesheet_cache")]
    post = [
        "Concurrent callers share one in-flight load; an empty read is returned but never cached.",
        "The asset carries the concatenated CSS, its byte length, a content version and an ETag."
    ]
    title = "Load the workbench stylesheet"
    statement = "Loads the combined workbench CSS from the built lib asset, falling back to the ordered source CSS files during direct source or test runs, and caches it."
}

ael.Operation(ref.component("dsh_host_adapter"), "judge_story_mutation") {
    effects = ["io"]
    pre = ["A DSH file-mutation tool call (write, edit, str_replace_editor, apply_patch) names a target path."]
    post = [
        "Returns allow for non-book files and for existing chapters, and a plain-language deny reason for blocked writes.",
        "A corrupt, non-v4, or missing integer state_revision/last_committed_chapter tracking ledger is a hard deny for any chapter prose write, including a rewrite, while prior-chapter quality, style and length findings stay advisory.",
        "When no reason applies, the downstream DSH permission decision is preserved rather than forced.",
        "When the calling Agent has no filesystem, or its filesystem cannot read bytes, the ledger check is skipped and the write passes through to the downstream decision."
    ]
    errors = {
        Denied = "The chapter outline is missing or empty for a new chapter: the write is refused with the outline path in the reason.",
        InvalidTrackingState = "The tracking ledger is corrupt, not schema_version 4, or lacks an integer state_revision/last_committed_chapter: the write is refused with the offending path and a re-import instruction."
    }
    preserves = [ref.invariant("prose_requires_outline_or_import"), ref.invariant("tracking_state_valid_before_prose")]
    title = "Judge a story mutation"
    statement = "Decides whether a file mutation may proceed: detects prose writes under chapter directories, honors an import window, requires a non-empty matching outline for new chapters, and reads tracking state through the calling Agent's filesystem."
}

ael.Operation(ref.component("dsh_host_adapter"), "fence_analysis_input") {
    effects = ["io"]
    pre = ["The calling Session is identified as a chapter-extractor child from the DSH subagent descriptor."]
    post = [
        "Only {拆文目录}/_analysis_cache/输入-{RAW|REUSE}-{起章}-{止章}.md is allowed, with a real analysis directory and a workspace-internal path.",
        "Non-mutating tools and other Roles are unaffected; a missing filesystem fails closed."
    ]
    errors = {
        Denied = "The target name, directory, chapter range or workspace containment is invalid, and the reason names every broken rule."
    }
    preserves = [ref.invariant("chapter_extractor_write_fenced")]
    title = "Fence chapter-extractor writes"
    statement = "Restricts a chapter-extractor child's file mutations to its one batch input file."
}

ael.Operation(ref.component("dsh_host_adapter"), "run_role_subagent") {
    interface = ref.interface("role_tool_api")
    pre = ["A calling DSH Agent exists and the requested Role is in the bundled enum."]
    post = [
        "The child is configured in agent/created before its first model request: persona prefix, restricted tools and Role identity.",
        "A child that DSH does not initialize before publication is disposed and the call fails; the run is disposed in every path."
    ]
    errors = {
        RoleUnavailable = "The Role is not bundled or the subagent runtime is absent.",
        ChildFailed = "The child ended with a stop reason other than completed; the diagnostic is included.",
        UninitializedChild = "DSH did not configure the reserved child before publication."
    }
    preserves = [ref.invariant("role_child_least_privilege")]
    title = "Run a role subagent"
    statement = "Activates one managed spawn child for a bundled Role, passes a self-contained prompt, waits for its result, and disposes it."
}

ael.Operation(ref.component("dsh_host_adapter"), "apply_role_tool_filter") {
    post = ["Only tool names both visible to the agent and present in the global tool layer are allowed, because DSH's tools.restrict throws on unknown names.", "apply_patch is granted to a Role that allows edit only when the host exposes it."]
    preserves = [ref.invariant("role_child_least_privilege")]
    title = "Apply least-privilege role tools"
    statement = "Intersects a Role's declared tool list with the host's visible tools before restricting the child."
}

ael.Operation(ref.component("dsh_host_adapter"), "resolve_bundled_reference") {
    interface = ref.interface("role_tool_api")
    effects = ["io"]
    post = ["Only canonical paths collected from the packaged story-setup references resolve; the tool never reads project Skills or workspace files."]
    errors = {
        NotBundled = "The requested reference is not in the pinned allowlist.",
        EscapedRoot = "A reference resolved outside the package root; the tool fails instead of serving it.",
        Shadowed = "A scoped same-name tool replaced the pinned definition, so the guard denies execution."
    }
    preserves = [ref.invariant("bundled_reference_pinned")]
    title = "Resolve a bundled reference"
    statement = "Builds the read-only reference tool from realpath-checked Markdown under story-setup/agent-references and guards it against scoped shadowing."
}

ael.Operation(ref.component("dsh_host_adapter"), "provide_skill_catalog") {
    effects = ["io"]
    post = ["Each skill directory's SKILL.md is parsed, its name must match the directory and follow kebab-case, and the candidate locator is a file URL under the resolved root.", "get() rejects a locator that escapes the root and returns undefined when the parsed name differs from the candidate."]
    errors = {
        MissingFrontmatter = "The bundled skill has no YAML frontmatter.",
        InvalidName = "The name is missing or not kebab-case.",
        DirectoryNameMismatch = "The frontmatter name differs from the directory name.",
        LocatorEscaped = "A candidate path resolved outside the packaged skill root."
    }
    preserves = [ref.invariant("bundled_skills_validate_before_load")]
    title = "Provide the skill catalog"
    statement = "Lists bundled Oh Story skills, prepends the DSH bridge text, and serves skill content on validated locators."
}

ael.Operation(ref.component("dsh_host_adapter"), "check_request_trust") {
    effects = { forbids = ["io"] }
    post = ["A request is trusted only when its Host is loopback, the bind address or an explicitly trusted authority; a cross-site Fetch-Metadata marker is always rejected and a present Origin must match the Host authority."]
    title = "Check request trust"
    statement = "Pure browser trust predicate mirroring DSH's native API boundary; exported for tests and defense in depth."
}

ael.Operation(ref.component("creative_workbench"), "project_live_mutations") {
    effects = { forbids = ["io"] }
    reads = [ref.component("creative_workbench").state("session_workbench_memory")]
    post = ["Streaming and running write/edit calls yield a mutation activity with path, operation, old and new text when the arguments are complete.", "Tool-only Assistant steps and undispatched preparing calls stay visible until DSH settles them."]
    preserves = [ref.invariant("live_mutation_preview_is_conservative")]
    title = "Project live file mutations"
    statement = "Turns the conversation timeline and running calls into file-mutation activities the workbench follows while an agent writes."
}

ael.Operation(ref.component("creative_workbench"), "preview_pending_mutation") {
    effects = { forbids = ["io"] }
    post = ["An incomplete edit returns undefined instead of applying a partial old string.", "A write replaces the buffer; an edit inserts, replaces or deletes exactly the matched text, honoring replace-all."]
    preserves = [ref.invariant("live_mutation_preview_is_conservative")]
    title = "Preview a pending mutation"
    statement = "Applies a streamed mutation to the current buffer text so the author sees the pending agent change before it is dispatched."
}

ael.Operation(ref.component("creative_workbench"), "update_session_memory") {
    effects = { forbids = ["io"] }
    writes = [ref.component("creative_workbench").state("session_workbench_memory")]
    post = ["Updates are applied immutably and only for the bounded set of remembered sessions; the most recent session survives eviction."]
    title = "Update session memory"
    statement = "Applies a buffer or selection update to the per-session workbench memory used to restore unsaved work."
}

ael.Operation(ref.component("creative_workbench"), "render_markdown_preview") {
    effects = { forbids = ["io", "unsafe"] }
    preserves = [ref.invariant("markdown_preview_safe")]
    post = ["HTML is emitted as text, comments are stripped outside fences, and URLs are restricted to http/https with control characters rejected."]
    title = "Render Markdown preview"
    statement = "Parses Markdown into inert React blocks with tables, lists, fences and inline formatting, resolving images through a workspace-aware resolver."
}

ael.Operation(ref.component("creative_workbench"), "derive_flow_state") {
    effects = { forbids = ["io"] }
    post = ["Book markers, chapter and outline ranges, proposal records and tracking state are classified from the listed files only.", "A short story and a long book are distinguished by the same layout families the Host uses."]
    title = "Derive story flow state"
    statement = "Projects the workbench file listing into the current book, its chapters, outline coverage and proposal/tracking status."
}

ael.Operation(ref.component("creative_workbench"), "load_workspace_snapshot") {
    reads = [ref.component("creative_workbench").state("session_workbench_memory")]
    post = ["A failed request surfaces the server's message rather than a generic network error.", "While the session runs, the listing refreshes on LIVE_WORKSPACE_REFRESH_MS so Role-child and script writes appear."]
    errors = {
        WorkspaceRequestFailed = "The Host returned a non-2xx status or a non-JSON body; the author sees the server message."
    }
    title = "Load the workspace snapshot"
    statement = "Fetches the creative file listing for a Session and polls it only while the session is live."
}

ael.Operation(ref.component("story_skills"), "simulate_story_state") {
    effects = ["io"]
    pre = ["The book's story-sim catalog and state files are valid JSON on the expected layout."]
    post = ["A plan is applied through the same validation as the CLI: schema, unique ids and requirement checks fail closed with SimError.", "Derived settings and effective traits come only from catalog data, never invented values."]
    errors = {
        SimError = "Invalid catalog, state, id collision or unmet requirement; nothing is applied."
    }
    title = "Simulate story state"
    statement = "Applies a validated state plan to the book's story simulation data and derives character settings and effective traits."
}

ael.Operation(ref.component("shared_craft_scripts"), "resolve_book_layout") {
    effects = ["io"]
    post = ["Canonical names win, legacy Chinese spellings are still accepted, and an explicit config normalizes to the same layout object.", "Ambiguous or duplicate directory spellings surface instead of being silently merged."]
    title = "Resolve book layout"
    statement = "Resolves a book's workspace, book root and canonical spec file names from the accepted directory and file families."
}

ael.Operation(ref.component("shared_craft_scripts"), "lint_book") {
    effects = ["io"]
    post = ["Findings carry rule ids and severities; strict mode promotes configured rules rather than changing rule meaning.", "Derived views, frontmatter schemas and cross-file references are checked against the ledger, not trusted as written."]
    title = "Lint a book"
    statement = "Checks a book's layout names, chapters, records, tracking state, config, frontmatter and cross-file consistency and reports findings."
}

ael.Operation(ref.component("shared_craft_scripts"), "commit_tracking_transaction") {
    effects = ["io"]
    pre = ["The transaction is JSON matching INPUT_SCHEMA_VERSION and the project layout resolves."]
    post = ["Under the project write lock, the chapter delta record, views and personal entry files are written first and the checkpoint carrying their manifest last, with atomic file replacement and a backup.", "A rejected transaction leaves the checkpoint unchanged; warnings are reported without silently dropping data."]
    errors = {
        InvalidTransaction = "Schema, key, chapter order or foreshadow/timeline reference validation failed; nothing is written.",
        LockTimeout = "The project write lock was not acquired in time; the commit is refused.",
        LedgerConflict = "The on-disk checkpoint changed during the transaction; it is re-read rather than overwritten."
    }
    writes = [ref.component("shared_craft_scripts").state("tracking_checkpoint"), ref.component("shared_craft_scripts").state("tracking_entry_files"), ref.component("shared_craft_scripts").state("tracking_views")]
    preserves = [ref.invariant("tracking_views_script_owned"), ref.invariant("book_artifacts_validate_or_fail")]
    title = "Commit a tracking transaction"
    statement = "Normalizes, validates and merges one chapter transaction into the tracking state, writes the entry files, then regenerates every derived view and commits the checkpoint manifest."
}

ael.Operation(ref.component("shared_craft_scripts"), "append_review_entry") {
    effects = { forbids = ["io"] }
    pre = ["The ledger is an object and the entry names one of the four append targets (raw-input, candidate, accepted, rejected)."]
    post = ["Returns a new ledger with the raw input or candidate appended, or one decision stored under decisions[candidate_slug]; the ledger given is never modified, so a refusal costs nothing.", "One id may appear only once across candidates and decision keys, a candidate has at most one decision, and the ledger that would be written is validated as a whole before anyone writes it."]
    errors = {
        DuplicateId = "That id already sits in candidates or decisions, or the candidate already has a decision; the entry is refused.",
        InvalidEntry = "The entry or the resulting ledger fails its schema; nothing is appended."
    }
    preserves = [ref.invariant("review_memory_single_appender")]
    title = "Append one Review entry"
    statement = "The single append implementation for a Review ledger: raw inputs, candidates, the slug-keyed decisions map, the shared id space, the entry schemas and the whole-ledger check live here, and every caller (the review CLI, a proposed tracking transaction) goes through it. It reads no file and writes none; the caller decides when anything lands."
}

ael.Operation(ref.component("shared_craft_scripts"), "propose_tracking_transaction") {
    effects = ["io"]
    pre = ["The transaction is JSON matching INPUT_SCHEMA_VERSION and the project layout resolves."]
    post = ["The transaction is normalized with exactly the validation, allow-gap rules and state read a commit uses, then split into one chapter header and one fragment per entity under one transaction id.", "Each entity fragment becomes one candidate in that entity's own Review ledger (subject tracking-character, tracking-faction or tracking-world with the snapshot key's x-tag); the chapter header is returned to the caller for apply and never enters Review.", "No tracking file changes and the checkpoint is untouched: a proposal is a request, not a commit.", "A transaction id is <chapter>-r<state_revision> unless the caller names one, and a repeated id is refused without writing any ledger."]
    errors = {
        InvalidTransaction = "The same validation a commit applies; nothing is written anywhere.",
        AlreadyProposed = "That transaction id is already a candidate in one of the touched ledgers; the whole proposal is refused and every ledger stays byte-identical."
    }
    reads = [ref.component("shared_craft_scripts").state("tracking_checkpoint")]
    writes = [ref.component("shared_craft_scripts").state("review_ledgers")]
    preserves = [ref.invariant("book_artifacts_validate_or_fail"), ref.invariant("review_memory_single_appender"), ref.invariant("canonical_writes_behind_proposals")]
    title = "Propose a tracking transaction as Review candidates"
    statement = "Turns one chapter transaction into one Review candidate per entity, so the author decides entity by entity before anything reaches the tracking state; apply later joins the accepted fragments back into the transaction."
}

ael.Operation(ref.component("shared_craft_scripts"), "check_tracking_project") {
    effects = ["io"]
    reads = [ref.component("shared_craft_scripts").state("tracking_checkpoint")]
    post = ["The checkpoint, its manifest, the entry files and the derived views are compared; drift and conflicts are reported with the offending path.", "Strict mode escalates the documented warnings only."]
    title = "Check tracking project"
    statement = "Reads the checkpoint, entry files and views and reports structural or drift problems without modifying them."
}

ael.Operation(ref.component("shared_craft_scripts"), "write_atomic") {
    effects = ["io"]
    post = ["Content is written to a temporary sibling, flushed, then renamed over the target, so a crash never leaves a half-written artifact.", "The tracking checkpoint gets its backup before replacement; ordinary files do not."]
    title = "Write a file atomically"
    statement = "The durability primitive for JSON book artifacts: temp file plus rename, with ledger backup."
}

ael.Operation(ref.component("shared_craft_scripts"), "validate_json_schema") {
    effects = { forbids = ["io"] }
    post = ["Returns structured errors with the failing path and keyword; does not throw on ordinary invalid data.", "Local $ref resolution stays inside the supplied schema document."]
    title = "Validate against a JSON schema"
    statement = "Compiles and evaluates the subset of JSON Schema used by book artifact schemas."
}

ael.Operation(ref.component("shared_craft_scripts"), "normalize_prose_candidate") {
    effects = ["io"]
    pre = ["The target is a JSON prose candidate with a string field (after, body or text) and a resolvable book root for the local .deslop-whitelist."]
    post = ["Candidate formation replaces that field with normalizeDocument's output from shared/scripts/normalize-punctuation-core.js; the Markdown and JSON paths share the same rules.", "Before apply, --check reports findings and refuses an un-normalized candidate without writing a file."]
    title = "Normalize a prose candidate"
    statement = "Deterministic punctuation normalization on a JSON prose candidate, with a read-only gate before the candidate is applied."
    preserves = [ref.invariant("punctuation_rules_single_core"), ref.invariant("book_artifacts_validate_or_fail")]
}

ael.Operation(ref.component("story_skills"), "check_adult_gate") {
    effects = { forbids = ["io"] }
    post = ["Normalizes the book-level adult declaration to one adult_only field; it resolves no ages and blocks no character or scene."]
    preserves = [ref.invariant("adult_characters_only")]
    title = "Normalize the book adult declaration"
    statement = "Pure normalizer for the book-level adult profile: accepts the current and legacy shapes and returns { adult_only }."
}

ael.Operation(ref.component("knowledge_tooling"), "check_knowledge_registry") {
    effects = ["io"]
    post = ["The registry, skill VERSION, agents version and packaging exclusions must agree with the directories on disk.", "Drift fails the command instead of rewriting the registry."]
    title = "Check the knowledge registry"
    statement = "Compares packages/knowledge/oh-story/manifest.json with the skill and role directories and the declared exclusions."
}

ael.Operation(ref.component("knowledge_tooling"), "sync_shared_assets") {
    effects = ["io"]
    post = ["Check mode reports each drifted or undeclared copy; apply mode rewrites only manifest-listed copies.", "A skill that is not a declared consumer is never given a copy."]
    title = "Sync shared assets"
    statement = "Checks or applies the shared-script copies declared in shared/manifest.json."
}

ael.Operation(ref.component("knowledge_tooling"), "check_book_schemas") {
    effects = ["io"]
    post = ["Naming, banned constructs and resolvable $refs are checked across the schema tree.", "Findings are reported per schema file; nothing is rewritten."]
    title = "Check book schemas"
    statement = "Lints the book artifact JSON schemas for naming, structure and reference integrity."
}

ael.Operation(ref.component("product_harness"), "build_plugin_bundle") {
    effects = ["io", "allocates"]
    post = ["Host and Browser bundles are emitted to packages/dsh-plugin/lib with the bundled knowledge set and CommonJS-safe package boundaries.", "The build fails when excluded scrapers, standalone dashboards, development React builds or parallel-runtime markers appear."]
    preserves = [ref.invariant("release_bundle_excludes_dev_artifacts")]
    title = "Build the plugin bundle"
    statement = "Bundles the Host and Browser entries, concatenates the workbench CSS, and copies the knowledge set with exclusions."
}

ael.Operation(ref.component("product_harness"), "run_native_dsh_smoke") {
    effects = ["io", "blocking"]
    pre = ["A built tarball and an installed official DSH Web version are available."]
    post = ["Session, Skills, Role and UI behavior are exercised against fixed stub responses in an isolated workspace.", "Evidence is captured for the report; a missing credential marks the real-provider run skipped, never passed."]
    title = "Run packaged DSH smoke test"
    statement = "Installs the built package into an isolated DSH Web and drives the real UI with a mock model."
}

ael.Operation(ref.component("product_harness"), "release_package") {
    effects = ["io"]
    pre = ["The protected main CI jobs for the target commit passed and the tag matches the package version."]
    post = ["Version, changelog, installation examples, tarball digests and the release manifest are verified before publishing.", "Published assets are never overwritten and the tag is never moved."]
    title = "Release the package"
    statement = "Runs the documented release steps: manifest and digest verification, GitHub release assets, npm publish and post-publish verification."
}

# ---------------------------------------------------------------------------
# Code anchors for operations and verifiers for invariants
# ---------------------------------------------------------------------------

impl.Bind(ref.component("dsh_host_adapter").operation("serve_workbench_api")) {
    code = [impl.symbol("handleApiFetch", file = "packages/dsh-plugin/src/workspace-route.ts")]
}

impl.Bind(ref.component("dsh_host_adapter").operation("register_workspace_routes")) {
    code = [impl.symbol("registerWorkspaceRoute", file = "packages/dsh-plugin/src/workspace-route.ts")]
}

impl.Bind(ref.component("dsh_host_adapter").operation("load_workbench_stylesheet")) {
    code = [impl.symbol("loadWorkbenchStylesheet", file = "packages/dsh-plugin/src/workspace-route.ts")]
}

impl.Bind(ref.component("dsh_host_adapter").operation("judge_story_mutation")) {
    code = [impl.symbol("decideStoryMutation", file = "packages/dsh-plugin/src/native-hooks.ts")]
}

impl.Bind(ref.component("dsh_host_adapter").operation("fence_analysis_input")) {
    code = [impl.symbol("decideChapterExtractorWrite", file = "packages/dsh-plugin/src/native-hooks.ts")]
}

impl.Bind(ref.component("dsh_host_adapter").operation("run_role_subagent")) {
    code = [impl.symbol("createOhStoryRoleTool", file = "packages/dsh-plugin/src/role-tool.ts")]
}

impl.Bind(ref.component("dsh_host_adapter").operation("apply_role_tool_filter")) {
    code = [impl.symbol("roleToolFilter", file = "packages/dsh-plugin/src/role-tool.ts")]
}

impl.Bind(ref.component("dsh_host_adapter").operation("resolve_bundled_reference")) {
    code = [impl.symbol("createOhStoryReferenceTool", file = "packages/dsh-plugin/src/reference-tool.ts")]
}

impl.Bind(ref.component("dsh_host_adapter").operation("provide_skill_catalog")) {
    code = [impl.symbol("createOhStorySkillProvider", file = "packages/dsh-plugin/src/skill-provider.ts")]
}

impl.Bind(ref.component("dsh_host_adapter").operation("check_request_trust")) {
    code = [impl.symbol("isTrustedWorkspaceRequest", file = "packages/dsh-plugin/src/workspace-request-trust.ts")]
}

impl.Bind(ref.component("creative_workbench").operation("project_live_mutations")) {
    code = [impl.symbol("fileMutations", file = "packages/dsh-plugin/src/client/file-activity.ts")]
}

impl.Bind(ref.component("creative_workbench").operation("preview_pending_mutation")) {
    code = [impl.symbol("previewMutation", file = "packages/dsh-plugin/src/client/file-activity.ts")]
}

impl.Bind(ref.component("creative_workbench").operation("update_session_memory")) {
    code = [impl.symbol("applyUpdate", file = "packages/dsh-plugin/src/client/workbench-memory.ts")]
}

impl.Bind(ref.component("creative_workbench").operation("render_markdown_preview")) {
    code = [impl.symbol("MarkdownPreview", file = "packages/dsh-plugin/src/client/markdown-preview.tsx")]
}

impl.Bind(ref.component("creative_workbench").operation("derive_flow_state")) {
    code = [impl.symbol("deriveFlowProjectState", file = "packages/dsh-plugin/src/client/story-flow-state.ts")]
}

impl.Bind(ref.component("creative_workbench").operation("load_workspace_snapshot")) {
    code = [impl.symbol("useWorkspace", file = "packages/dsh-plugin/src/client/workspace-data.ts")]
}

impl.Bind(ref.component("story_skills").operation("simulate_story_state")) {
    code = [
        impl.symbol("applyPlan", file = "packages/knowledge/oh-story/skills/story-long-write/scripts/volume-plan.js"),
        impl.symbol("deriveSettings", file = "packages/knowledge/oh-story/skills/story-long-write/scripts/person-state.js")
    ]
}

impl.Bind(ref.component("shared_craft_scripts").operation("resolve_book_layout")) {
    code = [
        impl.symbol("resolveBookLayout", file = "packages/knowledge/oh-story/shared/scripts/layout-resolver.js"),
        impl.symbol("specFileNames", file = "packages/knowledge/oh-story/shared/scripts/layout-shape.js")
    ]
}

impl.Bind(ref.component("shared_craft_scripts").operation("lint_book")) {
    code = [impl.symbol("main", file = "packages/knowledge/oh-story/shared/scripts/book-lint-cli.js")]
}

impl.Bind(ref.component("shared_craft_scripts").operation("commit_tracking_transaction")) {
    code = [impl.symbol("applyTransaction", file = "packages/knowledge/oh-story/shared/scripts/tracking-transaction.js")]
}

impl.Bind(ref.component("shared_craft_scripts").operation("check_tracking_project")) {
    code = [impl.symbol("checkProject", file = "packages/knowledge/oh-story/shared/scripts/tracking-transaction.js")]
}

impl.Bind(ref.component("shared_craft_scripts").operation("append_review_entry")) {
    code = [impl.symbol("appendReview", file = "packages/knowledge/oh-story/shared/scripts/review-ledger.js")]
}

impl.Bind(ref.component("shared_craft_scripts").operation("propose_tracking_transaction")) {
    code = [impl.symbol("proposeTransaction", file = "packages/knowledge/oh-story/shared/scripts/tracking-transaction.js")]
}

impl.Bind(ref.component("shared_craft_scripts").operation("write_atomic")) {
    code = [impl.symbol("writeAtomic", file = "packages/knowledge/oh-story/shared/scripts/fs-safe.js")]
}

impl.Bind(ref.component("shared_craft_scripts").operation("validate_json_schema")) {
    code = [impl.symbol("validate", file = "packages/knowledge/oh-story/shared/scripts/json-schema.js")]
}

impl.Bind(ref.component("shared_craft_scripts").operation("normalize_prose_candidate")) {
    code = [impl.symbol("normalizeJsonTarget", file = "packages/knowledge/oh-story/shared/scripts/normalize-punctuation-json.js")]
}

impl.Bind(ref.component("story_skills").operation("check_adult_gate")) {
    code = [impl.symbol("adultGate", file = "packages/knowledge/oh-story/skills/story-bible/scripts/adult.js")]
}

impl.Bind(ref.component("knowledge_tooling").operation("check_knowledge_registry")) {
    code = [impl.file("scripts/check-oh-story-index.ts")]
}

impl.Bind(ref.component("knowledge_tooling").operation("sync_shared_assets")) {
    code = [impl.symbol("check", file = "scripts/sync-shared-assets.mjs"), impl.symbol("apply", file = "scripts/sync-shared-assets.mjs")]
}

impl.Bind(ref.component("knowledge_tooling").operation("check_book_schemas")) {
    code = [impl.symbol("main", file = "scripts/check-oh-story-schemas.mjs")]
}

impl.Bind(ref.component("product_harness").operation("build_plugin_bundle")) {
    code = [impl.file("scripts/build-dsh-plugin.ts")]
}

impl.Bind(ref.component("product_harness").operation("run_native_dsh_smoke")) {
    code = [impl.symbol("main", file = "scripts/native-dsh-smoke.ts")]
}

impl.Bind(ref.component("product_harness").operation("release_package")) {
    code = [impl.symbol("main", file = "scripts/release.mjs")]
}

impl.Bind(ref.invariant("creative_paths_confined")) {
    verified_by = [
        impl.file("packages/dsh-plugin/tests/workspace-route.test.ts"),
        impl.file("packages/dsh-plugin/tests/path-utils.test.ts"),
        impl.file("packages/dsh-plugin/tests/file-activity.test.ts")
    ]
}

impl.Bind(ref.invariant("prose_requires_outline_or_import")) {
    verified_by = [impl.file("packages/dsh-plugin/tests/native-hooks.test.ts")]
}

impl.Bind(ref.invariant("chapter_extractor_write_fenced")) {
    verified_by = [impl.file("packages/dsh-plugin/tests/native-hooks.test.ts")]
}

impl.Bind(ref.invariant("bundled_reference_pinned")) {
    verified_by = [impl.file("packages/dsh-plugin/tests/role-tool.test.ts")]
}

impl.Bind(ref.invariant("markdown_preview_safe")) {
    verified_by = [impl.file("packages/dsh-plugin/tests/markdown-preview.test.tsx")]
}

impl.Bind(ref.invariant("tracking_views_script_owned")) {
    verified_by = [impl.file("scripts/tests/tracking-commit-views.test.mjs")]
}

impl.Bind(ref.invariant("adult_characters_only")) {
    verified_by = [impl.file("scripts/tests/adult-contract.test.mjs")]
}

impl.Bind(ref.invariant("speech_gate_requires_voice_or_exempt")) {
    verified_by = [impl.file("scripts/tests/book-lint-speech-gate.test.mjs")]
}

impl.Bind(ref.invariant("punctuation_rules_single_core")) {
    verified_by = [impl.file("scripts/tests/normalize-punctuation-json.test.mjs")]
}

impl.Bind(ref.invariant("canonical_writes_behind_proposals")) {
    verified_by = [
        impl.file("scripts/tests/chapter-propose-apply.test.mjs"),
        impl.file("scripts/tests/tracking-single-writer.test.mjs"),
        impl.file("scripts/tests/tracking-personal.test.mjs"),
        impl.file("scripts/tests/project-layers.test.mjs"),
        impl.file("scripts/tests/volume-plan-proposal-gate.test.mjs"),
        impl.file("scripts/tests/bible-sections-proposal-gate.test.mjs"),
        impl.file("scripts/tests/reverse-settings.test.mjs")
    ]
}

impl.Bind(ref.invariant("review_memory_single_appender")) {
    verified_by = [impl.file("scripts/tests/review-contract.test.mjs"), impl.file("scripts/tests/tracking-propose.test.mjs")]
}

# ---------------------------------------------------------------------------
# Second deepening pass: media boundary, skill and role guards, write lock
# ---------------------------------------------------------------------------

ael.State(ref.component("shared_craft_scripts"), "project_write_lock") {
    form = "store"
    persistence = "disk"
    access = "owner_only"
    concurrency = "mutex"
    consistency = "exclusive: one commit holds the lock while others wait up to ten seconds"
    phases = ["free", "held"]
    transitions = [
        ael.Transition {
            from = "free"
            to = "held"
            via = [ref.component("shared_craft_scripts").operation("commit_tracking_transaction")]
            condition = "the lock file was created with O_EXCL and the holder's pid was fsynced"
        }
        ael.Transition {
            from = "held"
            to = "free"
            via = [ref.component("shared_craft_scripts").operation("commit_tracking_transaction")]
            condition = "the commit finished or failed and the lock file was unlinked in a finally block"
        }
    ]
    title = "Tracking project write lock"
    statement = "The exclusive on-disk lock at tracking/.tracking-commit.lock: a busy or stale lock makes the commit fail after ten seconds instead of interleaving two writers on the ledger."
}

ael.Invariant("media_preview_read_only_bounded") {
    category = "security"
    scope = [ref.component("dsh_host_adapter")]
    title = "Media preview is read-only and bounded"
    statement = "Media previews are read-only and extension-allowlisted: host-visible files stream HTTP byte ranges without buffering the whole file, the non-local fallback uses DSH's bounded byte API (256 MiB by default, 413 beyond), malformed Range headers are ignored, and only unsatisfiable ranges return 416."
}

ael.Invariant("bundled_skills_validate_before_load") {
    category = "security"
    scope = [ref.component("dsh_host_adapter")]
    title = "Bundled skills validate before load"
    statement = "A bundled skill is served only after its frontmatter parses, its kebab-case name matches its directory, and its locator resolves strictly inside the packaged skill root; a mismatched or escaping candidate is rejected, not read."
}

ael.Invariant("role_child_least_privilege") {
    category = "security"
    scope = [ref.component("dsh_host_adapter")]
    title = "Role children get least privilege"
    statement = "A Role child receives only the intersection of its declared tool list with tools the host exposes to that agent, its persona and Role identity are applied before its first model request, and the child is disposed in every path."
}

ael.Invariant("live_mutation_preview_is_conservative") {
    category = "consistency"
    scope = [ref.component("creative_workbench")]
    title = "Live preview never applies partial input"
    statement = "A streamed mutation is previewed only from complete arguments: an unfinished old string or a preparing call returns no preview, while a completed write or edit is applied to the buffer exactly as DSH would."
}

ael.Operation(ref.component("dsh_host_adapter"), "stream_media_preview") {
    effects = ["io"]
    pre = ["The path is a relative creative path with an allowlisted media extension and the target is a regular file."]
    post = [
        "The response is read-only and carries the MIME type, Accept-Ranges and an exact Content-Length/Content-Range.",
        "Host-visible files stream from disk; other backends read one bounded byte range."
    ]
    errors = {
        UnsupportedMedia = "415 when the extension is not in the media allowlist.",
        TooLarge = "413 when the requested range or fallback read exceeds the preview cap.",
        RangeUnsatisfiable = "416 only for a well-formed range that cannot be satisfied; a malformed Range is ignored."
    }
    preserves = [ref.invariant("media_preview_read_only_bounded")]
    title = "Stream media preview"
    statement = "Serves image, video and audio previews over HTTP with RFC 9110 range handling, without ever writing to the target."
}

impl.Bind(ref.component("dsh_host_adapter").operation("stream_media_preview")) {
    code = [impl.symbol("workspaceMediaResponse", file = "packages/dsh-plugin/src/workspace-media.ts")]
}

impl.Bind(ref.invariant("media_preview_read_only_bounded")) {
    verified_by = [impl.file("packages/dsh-plugin/tests/workspace-media.test.ts")]
}

impl.Bind(ref.invariant("bundled_skills_validate_before_load")) {
    verified_by = [impl.file("packages/dsh-plugin/tests/skill-provider.test.ts")]
}

impl.Bind(ref.invariant("role_child_least_privilege")) {
    verified_by = [
        impl.file("packages/dsh-plugin/tests/role-tool.test.ts"),
        impl.file("packages/dsh-plugin/tests/role-tool-context.contract.test.ts")
    ]
}

impl.Bind(ref.invariant("live_mutation_preview_is_conservative")) {
    verified_by = [impl.file("packages/dsh-plugin/tests/file-activity.test.ts")]
}

impl.Bind(ref.invariant("book_artifacts_validate_or_fail")) {
    verified_by = [impl.file("scripts/tests/json-schema.test.mjs")]
}

impl.Bind(ref.invariant("tracking_state_valid_before_prose")) {
    verified_by = [impl.file("packages/dsh-plugin/tests/native-hooks.test.ts")]
}

ael.Invariant("state_is_a_rebuildable_projection") {
    category = "consistency"
    scope = [ref.component("shared_craft_scripts"), ref.component("story_skills")]
    title = "State is a projection"
    statement = "Personal state carries through_chapter and profile_revision; when the revision does not match the profile, it is rebuilt from the profile and the chapter-ordered deltas instead of patched."
    description = "Implemented by person-state.js profileRevision, deriveSettings and snapshotPerson; the snapshot CLI recomputes age_at_chapter and is_adult instead of storing them."
}

ael.Invariant("entity_ids_are_x_tags") {
    category = "consistency"
    scope = [ref.component("shared_craft_scripts"), ref.component("story_skills")]
    title = "Entity ids are x-tags"
    statement = "A story entity (character, faction, place, item, document, chapter) has a 16-hex x-tag id as its canonical identity and a readable slug as its file and display handle; references use *_id for entities and *_slug for vocabulary. External keys (tracking snapshots, state, views, entry filenames, Review subjects and proposal targets) are x-tags; a display name is only a human projection from identity.name, never a key, filename or reference."
    description = "Minted by x-tag.js mintXTag from the JSON key path and the slug, recorded once and never re-minted on rename. tracking-model.js enforces isXTagId in normalizeSnapshots, normalizeSubjectMap, normalizePersonalState and normalizePersonalSnapshots; proposeTransactionLocked uses snapshot keys directly as Review ledger ids without resolving display names. Identity outranks semantics: a suffix must never promise the wrong identity; naming-identity-gate.test.mjs and audit-schema-naming.test.mjs guard this policy with red-green evidence."
}

impl.Bind(ref.invariant("entity_ids_are_x_tags")) {
    verified_by = [
        impl.file("scripts/tests/naming-identity-gate.test.mjs"),
        impl.file("scripts/tests/audit-schema-naming.test.mjs")
    ]
}
