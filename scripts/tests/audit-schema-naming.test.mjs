import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import process from "node:process";
import { describe, it } from "node:test";

import { IDENTITY_FLAGS, arrayIdentityEntries, classifyIdentity, identityEntries, identityFlags, summarizeIdentities } from "../audit-schema-naming.mjs";

/**
 * 身分欄位的命名要先量再遷。這裡測的是分類器與四條旗標規則：一個叫 `place_id` 的欄位存的是
 * Slug 還是 Ref，是兩份不同的契約，名字卻一樣。工具只報告，不改名、不讓 build 失敗。
 */

const AUDIT = resolve("scripts/audit-schema-naming.mjs");

const REF = { $ref: "oh-story/core/v1#/$defs/Ref" };
const SLUG = { $ref: "#/$defs/Slug" };
const XTAG = { $ref: "#/$defs/XTagId" };
const CONCEPT = { $ref: "#/$defs/Concept.XTagId" };
const IDENTIFIER = { $ref: "oh-story/core/v1#/$defs/Identifier" };

const properties = (map) => ({ type: "object", additionalProperties: false, properties: map });

describe("identity classifier", () => {
  it("names the identity a property points at", () => {
    assert.equal(classifyIdentity(REF), "ref");
    assert.equal(classifyIdentity(SLUG), "slug");
    assert.equal(classifyIdentity(XTAG), "x-tag");
    assert.equal(classifyIdentity(IDENTIFIER), "identifier");
    // concept.schema.json 有自己的 Concept.XTagId，它還是同一種身分。
    assert.equal(classifyIdentity(CONCEPT), "x-tag");
    // CharacterRef 是 Ref 的角色專屬子型別：值仍是 `<kind>:<id>`，身分照樣是邏輯 ref。
    // 少了這一行，角色欄位會從身份盤點裡消失而沒有人發現。
    assert.equal(classifyIdentity({ $ref: "oh-story/core/v1#/$defs/CharacterRef" }), "ref");
  });

  it("follows a core type wrapped in a composition keyword", () => {
    assert.equal(classifyIdentity({ description: "持有者", allOf: [SLUG] }), "slug");
    assert.equal(classifyIdentity({ anyOf: [XTAG, { type: "null" }] }), "x-tag");
  });

  it("leaves anything that is not one identity unlisted", () => {
    for (const node of [
      { type: "string" },
      { type: "string", minLength: 1 },
      { type: "array", items: XTAG },
      { $ref: "#/$defs/Actor" },
      { anyOf: [SLUG, XTAG] },
      null,
      "string",
    ]) {
      assert.equal(classifyIdentity(node), null, JSON.stringify(node));
    }
  });
});

describe("identity naming flags", () => {
  it("flags an _id name that holds a slug, and only that", () => {
    assert.deepEqual(identityFlags("place_id", "slug"), ["id_for_slug"]);
    assert.deepEqual(identityFlags("holder_id", "ref"), []);
    assert.deepEqual(identityFlags("holder_id", "x-tag"), []);
    assert.deepEqual(identityFlags("target_id", "identifier"), []);
  });

  it("flags a _slug name that holds an x-tag", () => {
    assert.deepEqual(identityFlags("pov_slug", "x-tag"), ["slug_for_x_tag"]);
    assert.deepEqual(identityFlags("target_slug", "slug"), []);
    assert.deepEqual(identityFlags("pov_slug", "ref"), []);
  });

  it("flags a _ref name that holds a plain x-tag or slug", () => {
    assert.deepEqual(identityFlags("view_ref", "slug"), ["ref_for_identity"]);
    assert.deepEqual(identityFlags("view_ref", "x-tag"), ["ref_for_identity"]);
    assert.deepEqual(identityFlags("view_ref", "ref"), []);
  });

  it("lists a bare id holding an identity as needing a human read", () => {
    for (const identity of ["x-tag", "slug", "ref"]) {
      assert.deepEqual(identityFlags("id", identity), ["bare_id_reference"]);
    }
    assert.deepEqual(identityFlags("id", "identifier"), []);
    assert.deepEqual(identityFlags("item_id", "ref"), []);
    for (const flag of Object.values(IDENTITY_FLAGS)) assert.ok(typeof flag === "string" && flag.length > 0);
    assert.ok(/human/.test(IDENTITY_FLAGS.bare_id_reference));
  });
});

describe("identity walk and aggregation", () => {
  const FIXTURE = {
    $id: "oh-story/fixture/v1",
    ...properties({
      holder_id: REF,
      place_id: SLUG,
      pov_slug: XTAG,
      view_ref: SLUG,
      concept_id: CONCEPT,
      id: XTAG,
      note_id: IDENTIFIER,
      name: { type: "string", minLength: 1 },
    }),
  };

  it("walks the properties map and records only identity-carrying fields", () => {
    const entries = identityEntries([{ schema: FIXTURE, kind: "fixture", file: "a/fixture.schema.json" }]);
    assert.deepEqual(entries.map((entry) => [entry.name, entry.identity]).sort(), [
      ["concept_id", "x-tag"],
      ["holder_id", "ref"],
      ["id", "x-tag"],
      ["note_id", "identifier"],
      ["place_id", "slug"],
      ["pov_slug", "x-tag"],
      ["view_ref", "slug"],
    ].sort());
    for (const entry of entries) assert.equal(entry.path.endsWith(entry.name), true);
  });

  it("aggregates one row per name and identity, and counts copies once", () => {
    const entries = identityEntries([
      { schema: FIXTURE, kind: "fixture", file: "a/fixture.schema.json" },
      { schema: FIXTURE, kind: "fixture", file: "b/fixture.schema.json" },
      { schema: properties({ place_id: SLUG }), kind: "other", file: "b/other.schema.json" },
    ]);
    const report = summarizeIdentities(entries);
    const place = report.by_name.find((row) => row.name === "place_id");
    assert.equal(place.identity, "slug");
    assert.equal(place.count, 2);
    assert.equal(place.copies, 3);
    assert.deepEqual(place.kinds, ["fixture", "other"]);
    assert.deepEqual(place.flags, ["id_for_slug"]);
    // 範例取排序後的第一個位置，固定是 kind 名稱較小的那一個。
    assert.equal(place.example, "a/fixture.schema.json#place_id");

    const holder = report.by_name.find((row) => row.name === "holder_id");
    assert.equal(holder.identity, "ref");
    assert.deepEqual(holder.flags, []);

    assert.deepEqual(report.by_identity.map((line) => line.identity), ["slug", "x-tag", "identifier", "ref"]);
    assert.deepEqual(
      report.flags.map((flag) => [flag.flag, flag.name]),
      [
        ["bare_id_reference", "id"],
        ["id_for_slug", "place_id"],
        ["ref_for_identity", "view_ref"],
        ["slug_for_x_tag", "pov_slug"],
      ],
    );
    for (const flag of report.flags) assert.equal(flag.meaning, IDENTITY_FLAGS[flag.flag]);
  });

  it("counts nothing twice for the same kind and path", () => {
    const once = summarizeIdentities(identityEntries([{ schema: FIXTURE, kind: "same", file: "one.json" }]));
    assert.equal(once.by_name.find((row) => row.name === "id").count, 1);
  });

  it("lists list-typed properties separately, and never flags them", () => {
    const lists = {
      $id: "oh-story/lists/v1",
      ...properties({
        present_ids: { type: "array", items: REF },
        place_ids: { type: "array", items: SLUG },
        tags: { type: "array", items: CONCEPT },
      }),
    };
    // 一個清單欄不是一位 property 的身分，它只是同一個問題的另一面。
    assert.deepEqual(identityEntries([{ schema: lists, kind: "lists", file: "l.json" }]), []);
    const arrays = summarizeIdentities(arrayIdentityEntries([{ schema: lists, kind: "lists", file: "l.json" }]), { flags: false });
    assert.deepEqual(arrays.flags, []);
    assert.deepEqual(arrays.by_name.map((row) => [row.name, row.identity, row.count, row.flags]), [
      ["place_ids", "slug", 1, []],
      ["present_ids", "ref", 1, []],
      ["tags", "x-tag", 1, []],
    ]);
  });
});

describe("audit CLI identities mode", () => {
  const run = (args) => spawnSync(process.execPath, [AUDIT, ...args], { encoding: "utf8" });

  it("reports identities as JSON over the real tree", () => {
    const cli = run(["--identities", "--json"]);
    assert.equal(cli.status, 0, cli.stderr);
    const report = JSON.parse(cli.stdout);
    assert.equal(report.schema, "schema-naming-audit/v1");
    assert.equal(report.mode, "identities");
    assert.ok(report.kinds > 1);
    assert.ok(report.identity_names > 0 && report.identity_occurrences >= report.identity_names);
    for (const line of report.by_identity) assert.ok(["x-tag", "slug", "ref", "identifier"].includes(line.identity));
    for (const row of report.properties) {
      assert.ok(typeof row.name === "string" && typeof row.identity === "string");
      assert.ok(row.count >= 1 && row.copies >= 1);
      assert.ok(typeof row.example === "string" && row.example.includes("#"));
      for (const flag of row.flags) assert.ok(Object.keys(IDENTITY_FLAGS).includes(flag), flag);
    }
    // 真實樹上一定同時有 slug 與 ref 的身分欄位；不釘特定欄位名，因為命名會遷移。
    assert.ok(report.properties.some((row) => row.identity === "slug"));
    assert.ok(report.properties.some((row) => row.identity === "ref"));
    for (const flag of report.flags) {
      const row = report.properties.find((entry) => entry.name === flag.name);
      assert.ok(row, flag.name);
      assert.ok(row.flags.includes(flag.flag), flag.name);
    }
    // 清單欄另列一區：不進上面的計數，也不觸發旗標。
    assert.ok(report.list_properties.names >= 1 && report.list_properties.occurrences >= 1);
    assert.ok(report.list_properties.properties.every((row) => row.flags.length === 0));
  });

  it("reports the same rows in text mode and exits 0", () => {
    const cli = run(["--identities"]);
    assert.equal(cli.status, 0, cli.stderr);
    assert.match(cli.stdout, /^identity audit: \d+ kinds, \d+ name\/identity pairs, \d+ distinct places$/um);
    assert.match(cli.stdout, /by identity type:/u);
    assert.match(cli.stdout, /flags \(\d+\):/u);
    assert.match(cli.stdout, /list-typed properties, not counted above \(\d+ names, \d+ places\):/u);
    assert.match(cli.stdout, /^ {2}present_ids\[\] {2}ref {2}x\d+/um);
    assert.match(cli.stdout, /not a build failure/u);
  });

  it("narrows to one property with --name", () => {
    const all = JSON.parse(run(["--identities", "--json"]).stdout);
    const name = all.properties[0].name;
    const cli = run(["--identities", "--name", name, "--json"]);
    assert.equal(cli.status, 0, cli.stderr);
    const report = JSON.parse(cli.stdout);
    assert.ok(report.properties.length >= 1);
    assert.ok(report.properties.every((row) => row.name === name));
    assert.ok(report.flags.every((flag) => flag.name === name));
  });

  it("leaves the existing report untouched", () => {
    const text = run([]);
    assert.equal(text.status, 0, text.stderr);
    assert.match(text.stdout, /^schema naming audit: \d+ kinds, \d+ property names$/um);
    assert.match(text.stdout, /^collisions \(\d+\):$/um);
    assert.doesNotMatch(text.stdout, /identity audit:/u);

    const json = JSON.parse(run(["--json"]).stdout);
    assert.equal(json.mode, undefined);
    assert.deepEqual(Object.keys(json).sort(), ["banned", "collisions", "kinds", "plural_pairs", "property_names", "schema", "synonyms"]);
  });
});
