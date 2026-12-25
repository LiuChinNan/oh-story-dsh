import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));

const read = (rel) => JSON.parse(readFileSync(resolve(rel), "utf8"));
const CHARACTER = read("packages/knowledge/oh-story/shared/references/data/character.module.schema.json");
const CORE = read("packages/knowledge/oh-story/shared/references/data/core.schema.json");
const REFS = {
  "oh-story/module/character/v1": CHARACTER,
  "oh-story/core/v1": CORE,
};
const BODY = CHARACTER.$defs["Character.Body"];
const validateBody = (value) => jsonSchema.validate(BODY, value, BODY, "$", REFS);

const HAIR = {
  color: "black",
  density: "moderate",
  distribution: "uniform",
  trim: "natural",
  length: "short",
  texture: "fine",
  style: "bob",
};
const fullBody = {
  summary: "高挑，肩背線條明顯。",
  height_cm: 172,
  weight_kg: 58,
  skin_tone: "fair",
  skin_texture: "smooth",
  hair: HAIR,
  facial_hair: { ...HAIR, trim: "trimmed", style: "stubble" },
  body_hair: { ...HAIR, density: "sparse", distribution: "arms_and_legs", trim: "trimmed" },
  eyes: {
    iris_color: "hazel",
    size: "medium",
    shape: "almond",
    eyelid: "double",
    lashes: "long",
    spacing: "average",
    tilt: "neutral",
    brow_shape: "arched",
  },
  face: {
    shape: "oval",
    jawline: "defined",
    cheekbones: "prominent",
    nose_shape: "straight",
    lips: "full",
    ears: "close_set",
    symmetry: "symmetric",
  },
  build: {
    frame: "athletic",
    shoulders: "broad",
    chest: "average",
    waist_hip_shape: "hourglass",
    muscle: "toned",
    posture: "upright",
    proportion: "long_legged",
  },
  marks: ["左眉尾疤"],
  bust_cm: 88,
  waist_cm: 64,
  hip_cm: 92,
  breasts: {
    japan_cup: "D",
    left: {
      volume: "full",
      shape: "teardrop",
      projection: "moderate",
      ptosis: "mild",
      nipple: { length: "medium", diameter: "small", projection: "moderate", shape: "round", color: "pink", surface: "smooth", direction: "forward" },
      areola: { diameter: "medium", color: "rose", edge: "soft", surface: "smooth", hair: "sparse" },
    },
    right: {
      volume: "moderate",
      shape: "round",
      projection: "slight",
      ptosis: "none",
      nipple: { length: "short", diameter: "small", projection: "slight", shape: "round", color: "pink", surface: "smooth", direction: "outward" },
      areola: { diameter: "small", color: "pale_pink", edge: "gradient", surface: "smooth", hair: "none" },
    },
  },
  pelvic_region: {
    pubic_hair: { ...HAIR, distribution: "inverted_triangle", trim: "trimmed" },
    labia_majora: { thickness: "medium", shape: "rounded", color: "skin_tone", closure: "closed", texture: "soft", symmetry: "symmetric" },
    labia_minora: { thickness: "thin", shape: "wavy", color: "pink", protrusion: "slightly_protruding", edge: "smooth", texture: "soft", symmetry: "mild_asymmetry" },
    clitoris: { glans_size: "medium", glans_shape: "oval", color: "rose", hood_length: "medium", hood_coverage: "partially_covered", exposure: "partial", texture: "smooth" },
    perineum: "短，膚色略深。",
    anus: { size: "small", resting_state: "closed", color: "brown", folds: "soft_radial", hair: "sparse", texture: "smooth", symmetry: "symmetric" },
  },
};

describe("Character.Body high-entropy body model", () => {
  it("accepts a full bilateral and pelvic body profile", () => {
    assert.deepEqual(validateBody(fullBody), []);
  });

  it("rejects invalid enum values and old flat shapes", () => {
    assert.ok(validateBody({ ...fullBody, skin_tone: "translucent" }).length > 0);
    assert.ok(validateBody({ ...fullBody, breasts: { ...fullBody.breasts, japan_cup: "K" } }).length > 0);
    assert.ok(validateBody({ ...fullBody, hair: { ...fullBody.hair, color: "copper" } }).length > 0);
    assert.ok(validateBody({ ...fullBody, pelvic_region: { ...fullBody.pelvic_region, labia_majora: "單一字串" } }).length > 0);
  });

  it("keeps the agreed field placements and removes old keys", () => {
    for (const old of ["skin", "voice", "bust_cup", "breast_detail", "vulva_detail"]) {
      assert.equal(BODY.properties[old], undefined, old + " 仍在 Body");
    }
    assert.equal(CHARACTER.$defs["Character.VulvaDetail"], undefined);
    assert.equal(CHARACTER.$defs["Character.Voice"] !== undefined, true);
    for (const field of ["bust_cm", "waist_cm", "hip_cm"]) {
      assert.equal(BODY.properties[field] !== undefined, true, field + " 應留在 Body");
    }
    assert.equal(BODY.properties.breasts.$ref.endsWith("Character.Breasts"), true);
    assert.equal(BODY.properties.pelvic_region.$ref.endsWith("Character.PelvicRegion"), true);
    assert.equal(CHARACTER.$defs["Character.Breasts"].properties.japan_cup.enum.join(","), "AA,A,B,C,D,E,F,G,H,I,J");
  });

  it("extracts common hair, pigment, symmetry and size sub-kinds", () => {
    const hairRefs = [
      BODY.properties.hair.$ref,
      BODY.properties.facial_hair.$ref,
      BODY.properties.body_hair.$ref,
      CHARACTER.$defs["Character.PelvicRegion"].properties.pubic_hair.$ref,
    ];
    assert.ok(hairRefs.every((ref) => ref.endsWith("Character.Hair")));
    assert.equal(CHARACTER.$defs["Character.NippleDetail"].properties.color.$ref.endsWith("Character.Pigment"), true);
    assert.equal(CHARACTER.$defs["Character.AreolaDetail"].properties.color.$ref.endsWith("Character.Pigment"), true);
    assert.equal(CHARACTER.$defs["Character.LabiaMajora"].properties.color.$ref.endsWith("Character.Pigment"), true);
    assert.equal(CHARACTER.$defs["Character.LabiaMinora"].properties.color.$ref.endsWith("Character.Pigment"), true);
    assert.equal(CHARACTER.$defs["Character.ClitorisDetail"].properties.color.$ref.endsWith("Character.Pigment"), true);
    assert.equal(CHARACTER.$defs["Character.AnusDetail"].properties.color.$ref.endsWith("Character.Pigment"), true);
    assert.equal(CHARACTER.$defs["Character.Face"].properties.symmetry.$ref.endsWith("Character.Symmetry"), true);
    assert.equal(CHARACTER.$defs["Character.AnusDetail"].properties.symmetry.$ref.endsWith("Character.Symmetry"), true);
    assert.equal(CHARACTER.$defs["Character.NippleDetail"].properties.diameter.$ref.endsWith("Character.SizeGrade"), true);
    assert.equal(CHARACTER.$defs["Character.AnusDetail"].properties.size.$ref.endsWith("Character.SizeGrade"), true);
  });

  it("keeps pelvic_region single-sided and perineum free text", () => {
    const region = CHARACTER.$defs["Character.PelvicRegion"].properties;
    assert.deepEqual(Object.keys(region).sort(), ["anus", "clitoris", "labia_majora", "labia_minora", "perineum", "pubic_hair"]);
    assert.equal(region.left, undefined);
    assert.equal(region.right, undefined);
    assert.equal(region.perineum.type, "string");
    assert.equal(region.perineum.enum, undefined);
    assert.equal(CHARACTER.$defs["Character.LabiaMajora"].properties.left, undefined);
    assert.equal(CHARACTER.$defs["Character.LabiaMinora"].properties.right, undefined);
  });
});
