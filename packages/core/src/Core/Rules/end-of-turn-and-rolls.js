(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PF2EEndOfTurnAndRolls = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DEGREE_TO_KEY = ["criticalFailure", "failure", "success", "criticalSuccess"];

  function normalizeCondSlug(cond) {
    return String(cond?.slug || cond?.value || cond?.id || cond?.name || "").toLowerCase().trim();
  }

  /**
   * Парсит строку продолжительного урона вида "1d6 fire", "2d4 bleed", "1d8 acid dc 10".
   */
  function parsePersistentSpec(raw, fallbackType = "bleed", fallbackDc = 15) {
    const str = String(raw || "").trim();
    if (!str) {
      return { formula: "1d6", damageType: fallbackType, dc: fallbackDc };
    }

    let dc = Number(fallbackDc) || 15;
    const dcMatch = str.match(/\bdc\s*(\d+)\b/i);
    if (dcMatch) dc = Math.max(1, Number(dcMatch[1]) || 15);

    const cleaned = str.replace(/\bdc\s*\d+\b/i, "").trim();
    const parts = cleaned.split(/\s+/).filter(Boolean);
    const formula = parts[0] && /^\d*d\d+([+-]\d+)?$/i.test(parts[0]) ? parts[0] : (/^\d+$/.test(parts[0] || "") ? parts[0] : "1d6");
    const damageType = (parts[1] || fallbackType || "untyped").toLowerCase();

    return { formula, damageType, dc };
  }

  /**
   * Извлекает все активные состояния Persistent Damage из system.conditions актёра.
   */
  function extractPersistentDamage(actor) {
    const conds = Array.isArray(actor?.system?.conditions) ? actor.system.conditions : [];
    const results = [];

    for (let i = 0; i < conds.length; i += 1) {
      const c = conds[i];
      const slug = normalizeCondSlug(c);
      if (slug !== "persistent-damage" && slug !== "persistent") continue;

      const parsed = parsePersistentSpec(
        c.formula || c.value2 || c.details || "1d6 bleed",
        c.damageType || "bleed",
        c.dc ?? 15
      );

      results.push({
        index: i,
        id: c.id || `persistent-${i}`,
        label: c.label || `${parsed.formula} ${parsed.damageType}`,
        formula: parsed.formula,
        damageType: parsed.damageType,
        dc: parsed.dc
      });
    }

    return results;
  }

  /**
   * Выполняет цикл конца хода для актёра:
   * 1) Persistent Damage: бросок урона -> IWR -> Flat Check DC 15 (снятие при успехе).
   * 2) Frightened: снижение значения на 1 (удаление при 0).
   */
  function resolveEndOfTurnEffects({
    actor,
    rollFormulaFn,
    rollD20Fn,
    calculateDamageFn
  }) {
    const rawConds = Array.isArray(actor?.system?.conditions) ? actor.system.conditions : [];
    const nextConditions = rawConds.map((c) => ({ ...c }));

    const persistentItems = extractPersistentDamage(actor);
    const persistentResults = [];
    const removedIndices = new Set();
    let totalDamage = 0;

    for (const p of persistentItems) {
      const rawRoll = typeof rollFormulaFn === "function" ? Number(rollFormulaFn(p.formula)) || 0 : 0;
      const iwr = typeof calculateDamageFn === "function"
        ? calculateDamageFn({ rawDamage: rawRoll, damageType: p.damageType, traits: ["persistent"], multiplier: 1, targetActor: actor })
        : { finalDamage: rawRoll, immune: false, weaknessApplied: 0, resistanceApplied: 0 };

      const finalDamage = Math.max(0, Number(iwr.finalDamage) || 0);
      totalDamage += finalDamage;

      const flatRoll = typeof rollD20Fn === "function" ? Math.max(1, Math.min(20, Math.floor(Number(rollD20Fn()) || 1))) : 1;
      const recovered = Boolean(iwr.immune) || flatRoll >= p.dc;
      if (recovered) {
        removedIndices.add(p.index);
      }

      persistentResults.push({
        id: p.id,
        formula: p.formula,
        damageType: p.damageType,
        rawDamage: rawRoll,
        finalDamage,
        immune: Boolean(iwr.immune),
        weaknessApplied: Number(iwr.weaknessApplied) || 0,
        resistanceApplied: Number(iwr.resistanceApplied) || 0,
        dc: p.dc,
        flatRoll,
        recovered
      });
    }

    let frightenedChange = null;
    for (let i = 0; i < nextConditions.length; i += 1) {
      const c = nextConditions[i];
      if (normalizeCondSlug(c) !== "frightened") continue;
      const prevVal = Math.max(1, Math.floor(Number(c.value2 ?? c.stage ?? 1) || 1));
      const nextVal = prevVal - 1;
      frightenedChange = { previous: prevVal, next: nextVal, removed: nextVal <= 0 };
      if (nextVal <= 0) {
        removedIndices.add(i);
      } else {
        c.value2 = nextVal;
      }
      break;
    }

    const updatedConditions = nextConditions.filter((_, idx) => !removedIndices.has(idx));

    return {
      changed: persistentResults.length > 0 || Boolean(frightenedChange),
      updatedConditions,
      frightenedChange,
      persistentResults,
      totalDamage
    };
  }

  /**
   * Извлекает правила AdjustDegreeOfSuccess из actor.items для указанного селектора (fortitude/reflex/will/saving-throw).
   */
  function collectDegreeAdjustments(actor, selector, predicateFn = () => true) {
    const items = Array.isArray(actor?.items) ? actor.items : [];
    const targetSel = String(selector || "").toLowerCase().trim();
    const isSave = targetSel === "fortitude" || targetSel === "reflex" || targetSel === "will";
    const adjustments = [];

    for (const item of items) {
      const rules = item?.system?.rules;
      if (!Array.isArray(rules)) continue;

      for (const rule of rules) {
        if (!rule || rule.key !== "AdjustDegreeOfSuccess") continue;
        if (Array.isArray(rule.predicate) && rule.predicate.length > 0 && !predicateFn(rule.predicate, item)) {
          continue;
        }

        const selectors = Array.isArray(rule.selector)
          ? rule.selector.map((s) => String(s).toLowerCase())
          : [String(rule.selector || "").toLowerCase()];

        const matches = selectors.some(
          (s) => s === targetSel || s === "all" || (isSave && s === "saving-throw")
        );
        if (!matches) continue;

        if (rule.adjustment && typeof rule.adjustment === "object") {
          adjustments.push({
            label: String(rule.label || item.name || "Adjustment"),
            adjustment: rule.adjustment
          });
        }
      }
    }

    return adjustments;
  }

  /**
   * Применяет AdjustDegreeOfSuccess к базовой степени успеха (0..3).
   */
  function applyDegreeAdjustments(baseDegree, adjustments = []) {
    const start = Math.max(0, Math.min(3, Math.floor(Number(baseDegree) || 0)));
    if (!Array.isArray(adjustments) || adjustments.length === 0) {
      return { degree: start, adjusted: false, reasons: [] };
    }

    const startKey = DEGREE_TO_KEY[start];
    let current = start;
    const reasons = [];

    for (const entry of adjustments) {
      const map = entry?.adjustment || {};
      const directive = map[startKey] || map.all || null;
      if (!directive) continue;

      const d = String(directive).toLowerCase().trim();
      let next = current;
      if (d === "one-degree-better") next = Math.min(3, current + 1);
      else if (d === "one-degree-worse") next = Math.max(0, current - 1);
      else if (d === "to-critical-success") next = 3;
      else if (d === "to-success") next = 2;
      else if (d === "to-failure") next = 1;
      else if (d === "to-critical-failure") next = 0;

      if (next !== current) {
        current = next;
        reasons.push(entry.label || directive);
      }
    }

    return {
      degree: current,
      adjusted: current !== start,
      reasons
    };
  }

  /**
   * Вычисляет итоговый режим RollTwice (Fortune vs Misfortune cancellation по PF2e Player Core).
   * @param {Array<"higher"|"lower"|"fortune"|"misfortune"|"normal">} modes
   * @returns {"higher"|"lower"|"normal"}
   */
  function resolveRollTwiceMode(modes = []) {
    let hasHigher = false;
    let hasLower = false;

    for (const m of Array.isArray(modes) ? modes : []) {
      const v = String(m || "").toLowerCase().trim();
      if (v === "higher" || v === "fortune" || v === "kh") hasHigher = true;
      else if (v === "lower" || v === "misfortune" || v === "kl") hasLower = true;
    }

    if (hasHigher && hasLower) return "normal";
    if (hasHigher) return "higher";
    if (hasLower) return "lower";
    return "normal";
  }

  /**
   * Извлекает активные RuleElement: RollTwice из actor.items для указанного селектора.
   */
  function collectRollTwiceMode(actor, selector, predicateFn = () => true) {
    const items = Array.isArray(actor?.items) ? actor.items : [];
    const targetSel = String(selector || "").toLowerCase().trim();
    const modes = [];

    for (const item of items) {
      const rules = item?.system?.rules;
      if (!Array.isArray(rules)) continue;

      for (const rule of rules) {
        if (!rule || rule.key !== "RollTwice") continue;
        if (Array.isArray(rule.predicate) && rule.predicate.length > 0 && !predicateFn(rule.predicate, item)) {
          continue;
        }
        const selectors = Array.isArray(rule.selector)
          ? rule.selector.map((s) => String(s).toLowerCase())
          : [String(rule.selector || "").toLowerCase()];

        if (selectors.some((s) => s === targetSel || s === "all" || s === "d20")) {
          modes.push(rule.keep || "higher");
        }
      }
    }

    return resolveRollTwiceMode(modes);
  }

  return {
    parsePersistentSpec,
    extractPersistentDamage,
    resolveEndOfTurnEffects,
    collectDegreeAdjustments,
    applyDegreeAdjustments,
    resolveRollTwiceMode,
    collectRollTwiceMode
  };
});
