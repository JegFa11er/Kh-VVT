/**
 * PF2E REMASTERED — ATTACK RESOLUTION AGAINST A TARGET (HEADLESS CORE)
 *
 * Step 7.1: one deterministic entry point that answers "what happened with
 * this attack roll against this creature?" without touching presentation state.
 *
 * The caller supplies the d20 result and the final attack total (d20 + every
 * attack modifier already resolved by `Strike`/the sheet). This module owns the
 * defender side of the equation:
 *
 *   1. Base AC comes from the target (`ac`, `system.derived.armorClass.value`
 *      or `system.attributes.ac.value`).
 *   2. Conditions that grant Off-Guard (off-guard, prone, grabbed, restrained,
 *      paralyzed, unconscious, blinded) add a -2 circumstance penalty.
 *   3. A Hidden/Undetected attacker also leaves the target Off-Guard.
 *   4. Frightened, Sickened and Clumsy contribute status penalties; custom
 *      `acModifiers` participate in the same typed stacking.
 *   5. Everything flows through `Rules.Modifiers`, therefore circumstance
 *      penalties never stack with each other while a status penalty does.
 *   6. Concealed targets require a DC 5 flat check, Hidden targets DC 11. A
 *      failed flat check turns the attack into a miss and never lowers the
 *      hidden creature's AC.
 *   7. The four degrees of success use the standard PF2e thresholds
 *      (`AC + 10`, `AC`, `AC - 10`) with the natural 20 / natural 1 one-step
 *      shift applied afterwards.
 *
 * Result `degree` is the numeric PF2e scale used by the chat card:
 *   0 = critical failure, 1 = failure, 2 = success, 3 = critical success.
 * `degreeFromTotal` keeps the pre-flat-check value for the audit trail.
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("./checks.js"),
      require("./modifiers.js"),
      require("../Entities/conditions.js"),
    );
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.Core = root.PF2e.Core || {};
    root.PF2e.Core.Rules = root.PF2e.Core.Rules || {};
    root.PF2e.Core.Rules.AttackResolution = factory(
      root.PF2e.Core.Rules.Checks,
      root.PF2e.Core.Rules.Modifiers,
      root.PF2e.Core.Conditions,
    );
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (
  Checks,
  Modifiers,
  Conditions,
) {
  "use strict";

  const DEFAULT_AC = 10;
  const MAX_CONDITIONS = 40;
  const MAX_AC_MODIFIERS = 40;

  /** Numeric chat-card scale (0..3) mapped from the canonical string degrees. */
  const DEGREE_VALUES = Object.freeze({
    CRITICAL_FAILURE: 0,
    FAILURE: 1,
    SUCCESS: 2,
    CRITICAL_SUCCESS: 3,
  });

  /** Stable, language-agnostic outcome identifiers used by the chat card. */
  const OUTCOME_KEYS = Object.freeze({
    CRITICAL_FAILURE: "criticalFailure",
    FAILURE: "failure",
    SUCCESS: "success",
    CRITICAL_SUCCESS: "criticalSuccess",
  });

  /** Conditions that make the creature Off-Guard in PF2e Remastered. */
  const OFF_GUARD_CONDITIONS = Object.freeze([
    "off-guard",
    "prone",
    "grabbed",
    "restrained",
    "paralyzed",
    "unconscious",
    "blinded",
  ]);

  /**
   * Status-penalty conditions that reduce AC but are not part of the core
   * Condition manager yet. `frightened` is already handled there.
   *   - sickened N: -N status penalty to all checks and DCs (AC is a DC).
   *   - clumsy N: -N status penalty to Dexterity-based DCs (AC included).
   */
  const EXTRA_STATUS_CONDITIONS = Object.freeze(["sickened", "clumsy"]);

  const VISIBILITY_PRIORITY = Object.freeze([
    "undetected",
    "hidden",
    "concealed",
  ]);

  const VISIBILITY_FLAT_CHECK_DC = Object.freeze({
    concealed: 5,
    hidden: 11,
    undetected: null,
  });

  function assertInteger(value, label) {
    if (!Number.isInteger(value)) {
      throw new TypeError(label + " must be an integer; received " + String(value) + ".");
    }
  }

  function normalizeSlug(value) {
    return typeof value === "string" ? value.trim().toLowerCase() : "";
  }

  function prettifySlug(slug) {
    return String(slug)
      .split("-")
      .filter(function (part) {
        return part !== "";
      })
      .map(function (part) {
        return part.charAt(0).toUpperCase() + part.slice(1);
      })
      .join(" ");
  }

  function finiteInteger(value) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.trunc(number) : null;
  }

  /**
   * Read one condition row from any accepted shape:
   *   - a plain slug ("off-guard");
   *   - the sheet contract `{ value: "frightened", value2: 2 }`;
   *   - the serialized Combatant contract `{ slug, name, label, value }`;
   *   - Foundry's nested `{ value: { value: "prone", value2: 1 } }`.
   */
  function normalizeConditionRow(raw) {
    if (typeof raw === "string") {
      const slug = normalizeSlug(raw);
      return slug === "" ? null : { slug: slug, stage: 0, label: prettifySlug(slug) };
    }
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      return null;
    }

    let slug = normalizeSlug(raw.slug || raw.name || raw.id);
    let stage = null;
    let label = typeof raw.label === "string" ? raw.label : "";

    if (raw.value !== null && typeof raw.value === "object") {
      if (slug === "") {
        slug = normalizeSlug(raw.value.value || raw.value.slug || raw.value.name);
      }
      stage = finiteInteger(raw.value.value2);
      if (stage === null) {
        stage = finiteInteger(raw.value.value);
      }
    } else if (typeof raw.value === "string") {
      if (slug === "") {
        slug = normalizeSlug(raw.value);
      }
      stage = finiteInteger(raw.value2);
    } else {
      stage = finiteInteger(raw.value2);
      if (stage === null) {
        stage = finiteInteger(raw.value);
      }
    }

    if (slug === "") {
      return null;
    }
    return {
      slug: slug,
      stage: stage === null ? 0 : Math.max(0, stage),
      label: label || prettifySlug(slug),
    };
  }

  /** Normalized condition rows from `actor.conditions` or `actor.system.conditions`. */
  function extractConditionRecords(actor) {
    if (actor === null || typeof actor !== "object") {
      return [];
    }
    let raw = null;
    if (Array.isArray(actor.conditions)) {
      raw = actor.conditions;
    } else if (actor.system && Array.isArray(actor.system.conditions)) {
      raw = actor.system.conditions;
    }
    if (!Array.isArray(raw)) {
      return [];
    }
    const records = [];
    for (const entry of raw.slice(0, MAX_CONDITIONS)) {
      const record = normalizeConditionRow(entry);
      if (record) {
        records.push(record);
      }
    }
    return records;
  }

  /**
   * Extra AC modifiers authored by the caller (`actor.acModifiers`).
   *
   * `actor.system.attributes.ac.modifiers` is intentionally NOT read here:
   * a prepared actor's `derived.armorClass.value` already folds those custom
   * modifiers in, so reading both would double-count them. Hosts that want to
   * layer an extra situational penalty pass it explicitly as `acModifiers`.
   */
  function extractAcModifiers(actor) {
    if (actor === null || typeof actor !== "object") {
      return [];
    }
    const raw = actor.acModifiers;
    if (!Array.isArray(raw)) {
      return [];
    }

    const result = [];
    for (const entry of raw.slice(0, MAX_AC_MODIFIERS)) {
      if (entry === null || typeof entry !== "object") {
        continue;
      }
      const value = finiteInteger(entry.value);
      if (value === null || value === 0) {
        continue;
      }
      const type = normalizeSlug(entry.type || "untyped") || "untyped";
      if (!Modifiers.isModifierType(type)) {
        continue;
      }
      result.push({
        name: typeof entry.name === "string" && entry.name.trim() !== ""
          ? entry.name
          : "AC modifier",
        type: type,
        value: Math.max(-99, Math.min(99, value)),
        source:
          typeof entry.source === "string" && entry.source.trim() !== ""
            ? entry.source
            : typeof entry.id === "string" && entry.id !== ""
              ? entry.id
              : "custom-ac",
      });
    }
    return result;
  }

  /** Base AC before any condition or modifier is applied. */
  function resolveBaseAc(actor) {
    if (actor === null || typeof actor !== "object") {
      return DEFAULT_AC;
    }
    const candidates = [
      actor.ac,
      actor.system &&
        actor.system.derived &&
        actor.system.derived.armorClass &&
        actor.system.derived.armorClass.value,
      actor.derived &&
        actor.derived.armorClass &&
        actor.derived.armorClass.value,
      actor.system &&
        actor.system.attributes &&
        actor.system.attributes.ac &&
        actor.system.attributes.ac.value,
    ];
    for (const candidate of candidates) {
      const value = finiteInteger(candidate);
      if (value !== null && value > 0) {
        return value;
      }
    }
    return DEFAULT_AC;
  }

  /** Strictest visibility state among a creature's conditions. */
  function resolveVisibility(conditionRecords) {
    const slugs = new Set(
      conditionRecords.map(function (record) {
        return record.slug;
      }),
    );
    for (const slug of VISIBILITY_PRIORITY) {
      if (slugs.has(slug)) {
        return {
          condition: slug,
          flatCheckDC: VISIBILITY_FLAT_CHECK_DC[slug],
          targetable: slug !== "undetected",
        };
      }
    }
    return { condition: null, flatCheckDC: null, targetable: true };
  }

  function isHiddenAttacker(conditionRecords) {
    return conditionRecords.some(function (record) {
      return record.slug === "hidden" || record.slug === "undetected";
    });
  }

  function resolveFlatCheckD20(options) {
    if (Number.isInteger(options.flatCheckRoll)) {
      if (options.flatCheckRoll < 1 || options.flatCheckRoll > 20) {
        throw new RangeError("flatCheckRoll must be an integer from 1 to 20.");
      }
      return options.flatCheckRoll;
    }
    if (typeof options.rollFlatCheck === "function") {
      return options.rollFlatCheck();
    }
    return 1 + Math.floor(Math.random() * 20);
  }

  function publicModifier(modifier) {
    return {
      name: modifier.name,
      type: modifier.type,
      value: modifier.value,
      source: modifier.source,
    };
  }

  /**
   * Resolve one attack roll against one target.
   *
   * @param {{
   *   d20: number,
   *   total: number,
   *   attackerActor?: object|null,
   *   targetActor?: object|null,
   *   tactical?: { isFlanked?: boolean, coverBonus?: number, coverLevel?: string },
   *   flatCheckRoll?: number,
   *   rollFlatCheck?: () => number
   * }} options
   * @returns {{
   *   degree: number,
   *   outcomeKey: string,
   *   degreeFromTotal: number,
   *   outcomeKeyFromTotal: string,
   *   degreeName: string,
   *   isNatural20: boolean,
   *   isNatural1: boolean,
   *   d20: number,
   *   total: number,
   *   targetAc: number,
   *   effectiveAc: number,
   *   acBreakdown: object,
   *   flatCheck: {required:boolean, dc:number, roll:number, passed:boolean, condition:string}|null,
   *   flatCheckFailed: boolean,
   *   appliedConditions: object[],
   *   visibility: {condition:string|null, flatCheckDC:number|null, targetable:boolean},
   *   hiddenAttacker: boolean,
   *   flanking: boolean,
   *   cover: {level:string, bonus:number},
   *   offGuard: boolean
   * }}
   */
  function resolveAttackAgainstTarget(options) {
    const opts = options !== null && typeof options === "object" ? options : {};

    assertInteger(opts.d20, "d20");
    if (opts.d20 < 1 || opts.d20 > 20) {
      throw new RangeError("d20 must be an integer from 1 to 20.");
    }
    assertInteger(opts.total, "total");

    const attacker = opts.attackerActor || null;
    const target = opts.targetActor || null;

    const attackerConditions = extractConditionRecords(attacker);
    const targetConditions = extractConditionRecords(target);

    const modifiers = [];
    const appliedConditions = [];

    // ------------------------------------------------- target-side conditions
    for (const record of targetConditions) {
      const canonical = Conditions.conditionModifiers(
        { name: record.slug, slug: record.slug, value: record.stage || null },
        "ac",
      );
      for (const modifier of canonical) {
        modifiers.push(modifier);
        appliedConditions.push({
          slug: record.slug,
          label: record.label,
          stage: record.stage > 0 ? record.stage : null,
          side: "target",
          grantsOffGuard: OFF_GUARD_CONDITIONS.indexOf(record.slug) !== -1,
          modifier: publicModifier(modifier),
          applied: false,
        });
      }

      // Blinded is not part of the Condition manager yet, but it grants
      // Off-Guard in the Remastered rules.
      if (record.slug === "blinded") {
        const modifier = {
          name: "Off-Guard (Blinded)",
          type: Modifiers.MODIFIER_TYPES.CIRCUMSTANCE,
          value: -2,
          source: "off-guard",
        };
        modifiers.push(modifier);
        appliedConditions.push({
          slug: record.slug,
          label: record.label,
          stage: null,
          side: "target",
          grantsOffGuard: true,
          modifier: publicModifier(modifier),
          applied: false,
        });
      }

      // Sickened/Clumsy: status penalty equal to the condition value.
      if (
        EXTRA_STATUS_CONDITIONS.indexOf(record.slug) !== -1 &&
        record.stage > 0
      ) {
        const modifier = {
          name: record.label + " " + record.stage,
          type: Modifiers.MODIFIER_TYPES.STATUS,
          value: -record.stage,
          source: record.slug,
        };
        modifiers.push(modifier);
        appliedConditions.push({
          slug: record.slug,
          label: record.label,
          stage: record.stage,
          side: "target",
          grantsOffGuard: false,
          modifier: publicModifier(modifier),
          applied: false,
        });
      }
    }

    // ------------------------------------------------ authored AC modifiers
    for (const modifier of extractAcModifiers(target)) {
      modifiers.push(modifier);
      appliedConditions.push({
        slug: "ac-modifier",
        label: modifier.name,
        stage: null,
        side: "target",
        grantsOffGuard: modifier.source === "off-guard",
        modifier: publicModifier(modifier),
        applied: false,
      });
    }

    // ------------------------------------------------ hidden/undetected attacker
    const hiddenAttacker = isHiddenAttacker(attackerConditions);
    if (hiddenAttacker) {
      const modifier = {
        name: "Hidden Attacker",
        type: Modifiers.MODIFIER_TYPES.CIRCUMSTANCE,
        value: -2,
        source: "off-guard",
      };
      modifiers.push(modifier);
      appliedConditions.push({
        slug: "hidden-attacker",
        label: "Hidden Attacker",
        stage: null,
        side: "attacker",
        grantsOffGuard: true,
        modifier: publicModifier(modifier),
        applied: false,
      });
    }

    // ---------------------------------------------------- tactical context (7.3)
    // Flanking and cover are evaluated geometrically by the caller (client or
    // server) and passed in as advisory data. Flanking is an Off-Guard source,
    // so it shares the `off-guard` circumstance penalty slot. Cover is a
    // circumstance bonus, so it competes with Shield Raised (+2) but remains
    // independent from the Off-Guard penalty: a +2 cover and a -2 flank both
    // apply and net to zero.
    const tactical =
      opts.tactical !== null && typeof opts.tactical === "object"
        ? opts.tactical
        : null;
    const flanking = Boolean(tactical && tactical.isFlanked === true);
    const rawCoverBonus = tactical ? finiteInteger(tactical.coverBonus) : null;
    const coverBonus =
      rawCoverBonus === null ? 0 : Math.max(0, Math.min(4, rawCoverBonus));
    const rawCoverLevel =
      tactical && typeof tactical.coverLevel === "string"
        ? tactical.coverLevel.trim().toLowerCase()
        : "";
    const coverLevel =
      ["none", "lesser", "standard", "greater"].indexOf(rawCoverLevel) !== -1
        ? rawCoverLevel
        : coverBonus >= 4
          ? "greater"
          : coverBonus >= 2
            ? "standard"
            : coverBonus >= 1
              ? "lesser"
              : "none";

    if (flanking) {
      const modifier = {
        name: "Off-Guard (Flanking)",
        type: Modifiers.MODIFIER_TYPES.CIRCUMSTANCE,
        value: -2,
        source: "off-guard",
      };
      modifiers.push(modifier);
      appliedConditions.push({
        slug: "off-guard",
        label: "Off-Guard (Flanking)",
        stage: null,
        side: "target",
        grantsOffGuard: true,
        modifier: publicModifier(modifier),
        applied: false,
      });
    }

    if (coverBonus > 0) {
      const modifier = {
        name: "Cover (+" + coverBonus + " AC)",
        type: Modifiers.MODIFIER_TYPES.CIRCUMSTANCE,
        value: coverBonus,
        source: "cover",
      };
      modifiers.push(modifier);
      appliedConditions.push({
        slug: "cover",
        label: "Cover (+" + coverBonus + " AC)",
        stage: null,
        side: "target",
        grantsOffGuard: false,
        modifier: publicModifier(modifier),
        applied: false,
      });
    }

    // ------------------------------------------------------- visibility check
    const visibility = resolveVisibility(targetConditions);
    let flatCheck = null;
    if (visibility.flatCheckDC !== null) {
      const roll = resolveFlatCheckD20(opts);
      if (!Number.isInteger(roll) || roll < 1 || roll > 20) {
        throw new RangeError("Flat check must return an integer from 1 to 20.");
      }
      flatCheck = {
        required: true,
        dc: visibility.flatCheckDC,
        roll: roll,
        passed: roll >= visibility.flatCheckDC,
        condition: visibility.condition,
      };
    }

    // ------------------------------------------------------------- AC math
    const targetAc = resolveBaseAc(target);
    const acBreakdown = Modifiers.resolveModifiers(targetAc, modifiers);
    const effectiveAc = acBreakdown.total;

    // Effective modifiers mark which conditions actually survived stacking.
    for (const entry of appliedConditions) {
      entry.applied =
        entry.modifier !== null &&
        acBreakdown.effectiveModifiers.some(function (modifier) {
          return (
            modifier.source === entry.modifier.source &&
            modifier.type === entry.modifier.type &&
            modifier.value === entry.modifier.value
          );
        });
    }

    // --------------------------------------------------- degrees of success
    const totalDegreeName = Checks.classifyTotal(opts.total, effectiveAc);
    let degreeName = totalDegreeName;
    if (opts.d20 === 20) {
      degreeName = Checks.shiftDegree(degreeName, 1);
    } else if (opts.d20 === 1) {
      degreeName = Checks.shiftDegree(degreeName, -1);
    }

    const degreeFromTotal = DEGREE_VALUES[degreeName];
    let degree = degreeFromTotal;

    // A failed flat check means the attack never connects, regardless of the
    // rolled total. The target's AC itself is unchanged.
    const flatCheckFailed = Boolean(flatCheck && !flatCheck.passed);
    if (flatCheckFailed) {
      degree = DEGREE_VALUES.FAILURE;
    }

    return {
      degree: degree,
      outcomeKey: outcomeKeyFor(degree),
      degreeFromTotal: degreeFromTotal,
      outcomeKeyFromTotal: outcomeKeyFor(degreeFromTotal),
      degreeName: degreeName,
      isNatural20: opts.d20 === 20,
      isNatural1: opts.d20 === 1,
      d20: opts.d20,
      total: opts.total,
      targetAc: targetAc,
      effectiveAc: effectiveAc,
      acBreakdown: acBreakdown,
      flatCheck: flatCheck,
      flatCheckFailed: flatCheckFailed,
      appliedConditions: appliedConditions,
      visibility: visibility,
      hiddenAttacker: hiddenAttacker,
      flanking: flanking,
      cover: { level: coverLevel, bonus: coverBonus },
      offGuard: acBreakdown.effectiveModifiers.some(function (modifier) {
        return modifier.source === "off-guard";
      }),
    };
  }

  function outcomeKeyFor(degree) {
    if (degree === DEGREE_VALUES.CRITICAL_SUCCESS) {
      return OUTCOME_KEYS.CRITICAL_SUCCESS;
    }
    if (degree === DEGREE_VALUES.SUCCESS) {
      return OUTCOME_KEYS.SUCCESS;
    }
    if (degree === DEGREE_VALUES.CRITICAL_FAILURE) {
      return OUTCOME_KEYS.CRITICAL_FAILURE;
    }
    return OUTCOME_KEYS.FAILURE;
  }

  return Object.freeze({
    DEFAULT_AC: DEFAULT_AC,
    DEGREE_VALUES: DEGREE_VALUES,
    OUTCOME_KEYS: OUTCOME_KEYS,
    OFF_GUARD_CONDITIONS: OFF_GUARD_CONDITIONS,
    VISIBILITY_FLAT_CHECK_DC: VISIBILITY_FLAT_CHECK_DC,
    normalizeConditionRow: normalizeConditionRow,
    extractConditionRecords: extractConditionRecords,
    resolveBaseAc: resolveBaseAc,
    resolveVisibility: resolveVisibility,
    isHiddenAttacker: isHiddenAttacker,
    resolveAttackAgainstTarget: resolveAttackAgainstTarget,
  });
});
