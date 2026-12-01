/**
 * PF2E REMASTERED — DAMAGE APPLICATION, IWR & BASIC SAVES (HEADLESS CORE)
 *
 * Step 7.2: interactive chat damage/healing/save cards.
 *
 * Canonical pipeline for one damage instance:
 *
 *   raw roll
 *     -> multiplier (half / double / none, from a basic save)
 *     -> Immunity   (the instance becomes 0 and later steps do not run)
 *     -> Weakness   (+value, once per attack for an applicable type)
 *     -> Resistance (-value, floored at 0)
 *
 * The module is pure: the caller supplies the rolled damage, the attack traits
 * and the target actor. Dice for saving throws are supplied by the caller
 * (`resolveBasicSave`) so the same function powers both the client preview and
 * the server-authoritative chat card.
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.Core = root.PF2e.Core || {};
    root.PF2e.Core.Rules = root.PF2e.Core.Rules || {};
    root.PF2e.Core.Rules.DamageApplication = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const PHYSICAL_TYPES = new Set(["bludgeoning", "piercing", "slashing", "bleed"]);

  function normalizeList(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.map((entry) => {
      if (typeof entry === "string") {
        return { type: entry.toLowerCase(), value: 0, exceptions: [] };
      }
      return {
        type: String(entry.type || entry.slug || "").toLowerCase(),
        value: Number(entry.value === undefined ? 0 : entry.value) || 0,
        exceptions: Array.isArray(entry.exceptions)
          ? entry.exceptions.map((e) => String(e).toLowerCase())
          : [],
      };
    }).filter((e) => e.type);
  }

  /**
   * Apply a damage multiplier and IWR (Immunities -> Weaknesses -> Resistances)
   * strictly per PF2e Remastered.
   *
   * @param {object} params
   * @param {number} params.rawDamage - base damage roll (before multipliers)
   * @param {string} [params.damageType="untyped"] - fire, slashing, vitality, void...
   * @param {string[]} [params.traits=[]] - attack/spell traits (silver, magical...)
   * @param {number} [params.multiplier=1] - 1, 0.5, 2, or 0
   * @param {object} params.targetActor - target actor (or actor-shaped snapshot)
   */
  function calculateDamageWithIWR(params) {
    const opts = params || {};
    const base = Math.max(0, Number(opts.rawDamage) || 0);
    const type = String(opts.damageType || "untyped").toLowerCase();
    const traits = Array.isArray(opts.traits) ? opts.traits : [];
    const normalizedTraits = new Set(
      [type].concat(traits.map((t) => String(t).toLowerCase())),
    );
    const multiplier =
      opts.multiplier === undefined || opts.multiplier === null
        ? 1
        : Number(opts.multiplier);

    // Step 1 (PF2e Player Core): multipliers (double/half) apply BEFORE IWR.
    const scaled = Math.floor(base * multiplier);
    if (scaled <= 0 || multiplier === 0) {
      return {
        base,
        scaled: 0,
        finalDamage: 0,
        immune: false,
        weaknessApplied: 0,
        resistanceApplied: 0,
      };
    }

    const attrs =
      (opts.targetActor && opts.targetActor.system && opts.targetActor.system.attributes) ||
      {};
    const immunities = normalizeList(attrs.immunities);
    const weaknesses = normalizeList(attrs.weaknesses);
    const resistances = normalizeList(attrs.resistances);

    // Step 2: Immunities (when one matches, the damage is 0).
    const isImmune = immunities.some(
      (im) => im.type === type || normalizedTraits.has(im.type),
    );
    if (isImmune) {
      return {
        base,
        scaled,
        finalDamage: 0,
        immune: true,
        weaknessApplied: 0,
        resistanceApplied: 0,
      };
    }

    // Step 3: Weaknesses (highest applicable; only when damage > 0).
    let weaknessApplied = 0;
    for (const w of weaknesses) {
      const matches =
        w.type === type ||
        w.type === "all-damage" ||
        (w.type === "physical" && PHYSICAL_TYPES.has(type)) ||
        normalizedTraits.has(w.type);
      if (matches && w.value > weaknessApplied) {
        weaknessApplied = w.value;
      }
    }
    const afterWeakness = scaled + weaknessApplied;

    // Step 4: Resistances (highest applicable that is not bypassed).
    let resistanceApplied = 0;
    for (const r of resistances) {
      const matches =
        r.type === type ||
        r.type === "all-damage" ||
        (r.type === "physical" && PHYSICAL_TYPES.has(type)) ||
        normalizedTraits.has(r.type);
      if (!matches) continue;
      const bypassed = r.exceptions.some(
        (ex) => normalizedTraits.has(ex) || ex === type,
      );
      if (!bypassed && r.value > resistanceApplied) {
        resistanceApplied = r.value;
      }
    }

    const finalDamage = Math.max(0, afterWeakness - resistanceApplied);

    return {
      base,
      scaled,
      finalDamage,
      immune: false,
      weaknessApplied,
      resistanceApplied,
    };
  }

  /**
   * Degree of success and damage multiplier for a Basic Save.
   *
   *   0 = critical failure (double damage)
   *   1 = failure          (full damage)
   *   2 = success          (half damage)
   *   3 = critical success (no damage)
   */
  function resolveBasicSave(params) {
    const opts = params || {};
    const d20 = Number(opts.d20);
    const total = Number(opts.total);
    const dc = Number(opts.dc);
    const rawDamage = Number(opts.rawDamage) || 0;

    let degree = 1;
    if (total >= dc + 10) degree = 3;
    else if (total >= dc) degree = 2;
    else if (total <= dc - 10) degree = 0;
    else degree = 1;

    if (d20 === 20) degree = Math.min(3, degree + 1);
    if (d20 === 1) degree = Math.max(0, degree - 1);

    const OUTCOME_KEYS = ["critFailure", "failure", "success", "critSuccess"];
    const MULTIPLIERS = [2, 1, 0.5, 0];

    return {
      degree,
      outcomeKey: OUTCOME_KEYS[degree],
      multiplier: MULTIPLIERS[degree],
      scaledDamage: Math.floor(rawDamage * MULTIPLIERS[degree]),
    };
  }

  /**
   * Apply healing to a hit-point pool, capped at the maximum.
   *
   * @param {{amount:number,currentHp:number,maxHp:number}} params
   * @returns {{previousHp:number,nextHp:number,amountApplied:number,maxHp:number}}
   */
  function applyHealing(params) {
    const opts = params || {};
    const current = Math.max(0, Number(opts.currentHp) || 0);
    const max = Math.max(0, Number(opts.maxHp) || 0);
    const amount = Math.max(0, Number(opts.amount) || 0);
    const paid = current + amount;
    const next = Math.max(current, Math.min(max > 0 ? max : paid, paid));
    return {
      previousHp: current,
      nextHp: next,
      amountApplied: Math.max(0, next - current),
      maxHp: max,
    };
  }

  return Object.freeze({
    PHYSICAL_TYPES,
    normalizeList,
    calculateDamageWithIWR,
    resolveBasicSave,
    applyHealing,
  });
});
