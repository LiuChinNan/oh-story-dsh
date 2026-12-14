'use strict';

/**
 * adult.js - the single source for the adult template's shared rules.
 *
 * It holds no story data and reads no file: callers pass the parsed values.
 * Consumers declare it in shared/manifest.json and carry a copy.
 *
 * Contract: docs/DATA-CONTRACT.md section 七 and the R-18 template note.
 */

const { isXTagId } = require('./x-tag.js');

/** Hard adult floor. Never a hint, never configurable per book. */
const ADULT_MINIMUM_AGE = 18;

/**
 * The one gating field of a character adult section, normalized to `{ adult_only }`.
 * New documents put it at `adult.adult_only`; older ones used `adult.gate.adult_only`
 * or the book-level name `all_actors_adult`.
 */
function adultGate(adult) {
  if (adult === null || typeof adult !== 'object' || Array.isArray(adult)) return undefined;
  if (adult.adult_only !== undefined) return { adult_only: adult.adult_only };
  if (adult.gate?.adult_only !== undefined) return { adult_only: adult.gate.adult_only };
  if (adult.all_actors_adult !== undefined) return { adult_only: adult.all_actors_adult };
  return undefined;
}

/**
 * The age a scene must be checked against: the current personal state first,
 * then the declared identity. A time skip may raise the current age above the
 * starting one; only a lower current age is contradictory.
 *
 * @returns {{ currentAge: number | null, findings: Array<{ rule: string, message: string }> }}
 */
function adultAgeFindings(identityAge, personalAge) {
  const findings = [];
  const hasIdentity = Number.isInteger(identityAge);
  const hasPersonal = Number.isInteger(personalAge);
  const currentAge = hasPersonal ? personalAge : hasIdentity ? identityAge : null;
  if (hasIdentity && hasPersonal && personalAge < identityAge) {
    findings.push({ rule: 'adult-age-mismatch', message: '個人狀態 age 小於 identity.age（' + personalAge + ' < ' + identityAge + '）' });
  }
  if (currentAge === null) {
    findings.push({ rule: 'adult-minor', message: 'adult 設定需要可驗證的年齡（identity.age 或個人狀態 age）' });
  } else if (currentAge < ADULT_MINIMUM_AGE) {
    findings.push({ rule: 'adult-minor', message: '親密場景的角色必須 >= ' + ADULT_MINIMUM_AGE + ' 歲，當前 ' + currentAge });
  }
  return { currentAge, findings };
}

/**
 * Stable address of one adult entry, usable as a fact_id in knowledge or secret.
 * The holder is an x-tag id (16 lowercase hex), never a file name or display name,
 * because this address crosses files. Example: `sensitivity:0123456789abcdef/neck`.
 */
function factAddress(kind, xTag, id) {
  if (typeof kind !== 'string' || typeof xTag !== 'string' || typeof id !== 'string') return undefined;
  if (!/^[a-z][a-z0-9-]*$/.test(kind) || !isXTagId(xTag) || id.trim() === '') return undefined;
  return kind + ':' + xTag + '/' + id.trim();
}

module.exports = {
  ADULT_MINIMUM_AGE,
  adultAgeFindings,
  adultGate,
  factAddress,
};
