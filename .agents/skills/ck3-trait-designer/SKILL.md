---
name: ck3-trait-designer
description: Design a new story-sim or CK3-style character trait from a prompt, or propose a new character's initial static traits and learned skills, then validate everything against the live Oh Story catalog. Use when the user asks for a new trait, a character trait idea, a personality tag, a virtue or flaw, initial traits for a character, "角色初值", "初始特質", "開場技能", or says "設計一個特質", "新增特質", "角色特質", "CK3 trait", "trait designer".
---

# CK3 Trait Designer

IRON LAW: Never invent an id, group, tag, or effect key. The live catalog is the vocabulary. Read it first, and validate the draft against it before showing it as finished.

## What counts as a trait

A trait is a small, reusable disposition that changes what a character notices, does, or costs the people around them. It is not a job, a relationship, a skill level, or a one-off plot event. If the prompt describes any of those, say so and propose the right object instead: `skills.json` for a learned ability, `factions.json` for an affiliation, or a relation entry for a bond.

## Workflow

- [ ] Step 1: Read the prompt (REQUIRED)
  - [ ] Restate it in one line: who has this trait, what it makes them do in a scene, what it costs, and who it collides with.
  - [ ] If the prompt has no dramatic function (only a vibe), ask one question: "這個特質在衝突裡會讓角色多做什麼、或少做什麼？"
- [ ] Step 2: Read the live vocabulary (REQUIRED)
  - [ ] `packages/knowledge/oh-story/skills/story-long-write/references/data/story-sim/traits.json`
  - [ ] `.../skills.json` and `.../events.json` for valid `skill:` ids and `event:` tags
  - [ ] `.../story-sim.schema.json` `$defs.Trait` for the allowed fields
- [ ] Step 3: Draft
  - [ ] `id`: English kebab-case, naming the disposition rather than the plot (`battle-worn`, not `war-orphan`).
  - [ ] `name`: Chinese display name, 2–4 characters.
  - [ ] `group`: reuse an existing group when it fits; a new group needs a reason.
  - [ ] `tags`: 正面 / 中性 / 負面. Use 美德 or 惡行 only for the seven-virtue or seven-sin set.
  - [ ] `opposite`: an existing trait with a symmetric link, or omit it.
  - [ ] `effects`: 1–3 keys, small integers. A trait with no cost or no narrow trigger is too broad.
- [ ] Step 4: Adversarial review (REQUIRED)
  - [ ] Is it a synonym of an existing trait? Merge into that one instead.
  - [ ] Does it make the character better at everything? Narrow it to one kind of scene.
  - [ ] If `opposite` is set, does the other trait point back?
  - [ ] Does every `skill:` / `event:` reference exist?
  - [ ] Any adult or age implication? Traits are not the place for it; route that to the person state's adult-only checks.
- [ ] Step 5: Validate in a temp copy
  - [ ] Write the draft to a file and run `node {skill 根}/scripts/validate-trait.mjs <draft.json>`.
  - [ ] Fix every error and rerun until it reports 0 errors.
- [ ] Step 6: Confirm before writing (BLOCKING)
  - [ ] Show the trait JSON, the design note, and the validation output.
  - [ ] Only edit the real `traits.json` after an explicit yes.
- [ ] Step 7: Deliver
  - [ ] Final trait JSON.
  - [ ] Design note: dramatic function, opposite, two concrete scene examples, and the validation command with its result.

## Character initial trait set

When the prompt is a new character rather than a single trait, propose both layers. Static traits are dispositions; skill traits are what the character can already do at the opening.

- [ ] Static traits: 2–4 existing ids from `traits.json`. Cover different groups, never take an opposite pair, and say in one line why each one will matter in a scene.
- [ ] Dynamic traits: 2–3 `skill` entries from `skills.json`, level 1–2, `since_chapter: 0` for opening skills; add `faction-role` (public or secret), `student`, `stage`, `location` or `claim` when the prompt needs them. Higher levels are earned later, not handed out at the opening.
- [ ] Check age: under 18 gets no intimacy profile and no measurements; a skill like `martial` is still fine.
- [ ] Do not duplicate a trait and a skill that mean the same thing. Pick the layer that changes play: disposition goes to traits, trained ability goes to skills.
- [ ] Wishes: 1–3 concrete targets the character does not have yet, each `{target_kind, id, level?, why, priority}`. A skill wish needs a target level; a trait wish must not have one. The best wish pulls against a static trait or another wish, so the plot has something to press.
- [ ] Output the proposal block, then validate it:

```json
"initial_traits": {
  "static_traits": [{ "id": "brave" }, { "id": "proud", "awareness": "denied", "visibility": "secret" }],
  "dynamic_traits": [
    { "kind": "skill", "id": "martial", "level": 2, "since_chapter": 0 },
    { "kind": "faction-role", "id": "literature", "role": "member", "visibility": "secret", "since_chapter": 0 }
  ],
  "wishes": [
    { "target_kind": "skill", "id": "japanese", "level": 2, "why": "想讀懂那封信", "priority": 80, "awareness": "subconscious", "visibility": "secret" }
  ]
}
```

Validation for a character draft: generate a valid person, replace the two fields, then run `check-state`.

```bash
node {skill 根}/story-sim.js npc --seed 7 --age 18 > person.json
# edit person.json: traits = static, skills = skill traits
node {skill 根}/story-sim.js check-state person.json
```

If the author later wants a new trait that does not exist yet, run the single-trait workflow above and add it to the catalog first.

## Effect vocabulary

Effects are integer deltas keyed by an existing namespace. Anything else is rejected by `validateEffects`.

- `skill:<id>`: an id from `skills.json` (`skill:charm`, `skill:martial`).
- `trait:<id>`: another existing trait. Prefer `opposite` for a true pair.
- `relation:<slug>`: a lowercase slug such as `ally`, `rival`, `default`.
- `resource:<id>`: a lowercase id such as `wealth` or `power`.
- `event:<tag>`: a tag that at least one event already uses.
- `stress` and `health`: plain integers, no namespace.

Keep magnitudes small: skills ±1–2, relations ±5–20, stress and health ±5–20. One strong effect plus one cost reads better than four small bonuses.

## Examples

- "給我一個在戰場長大、衝動但護短的武將特質" → `id: battle-worn`, `name: 沙場老手`, `group: 膽識`, effects on `skill:martial` and `relation:ally`, opposite of a cautious trait if one exists.
- "一個很會談判但其實怕被拋下的商人" → `id: silver-tongue`, `name: 巧舌`, `group: 待人`, effects on `skill:charm` and `stress`, opposite of a blunt trait.
- "校園戀愛裡口是心非的角色" → `id: contrary-heart`, `name: 口是心非`, `group: 表裡`, effects on `relation:default` and `skill:intrigue`.

## Anti-patterns

- Copying CK3 trait names, descriptions, icons, or numeric values. Borrow the concept shape only.
- Inventing a namespace such as `combat:`, `desire:`, or `mood:`.
- A pure buff with no cost and no narrow trigger.
- A near-duplicate that should be a tag or a variant of an existing trait.
- A one-way `opposite`.
- Tagging an ordinary personality trait as 美德 or 惡行.
- Writing into the real catalog before the author confirms.
