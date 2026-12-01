(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PF2EDamageAndAlterations = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DIE_STEPS = ["d4", "d6", "d8", "d10", "d12"];

  function normalizeTraits(raw) {
    if (Array.isArray(raw)) {
      return raw.map((t) => String(t || "").trim().toLowerCase()).filter(Boolean);
    }
    return String(raw || "")
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
  }

  /**
   * Возвращает новый размер куба после шага вверх/вниз по шкале d4 -> d6 -> d8 -> d10 -> d12.
   */
  function stepDieSize(die, direction = "upgrade") {
    const clean = String(die || "").trim().toLowerCase();
    const idx = DIE_STEPS.indexOf(clean);
    if (idx === -1) return clean || "d4";
    if (direction === "upgrade") {
      return DIE_STEPS[Math.min(DIE_STEPS.length - 1, idx + 1)];
    }
    if (direction === "downgrade") {
      return DIE_STEPS[Math.max(0, idx - 1)];
    }
    return clean;
  }

  /**
   * Заменяет куб в простой формуле вида "1d8" или "2d6" на новый размер куба (например "d12").
   */
  function replaceFormulaDie(formula, newDie) {
    const cleanDie = String(newDie || "").trim().toLowerCase();
    if (!/^d\d+$/.test(cleanDie)) return String(formula || "");
    return String(formula || "").replace(/^(\d+)d\d+/i, `$1${cleanDie}`);
  }

  /**
   * Применяет признак two-hand-dX (например two-hand-d12), если оружие удерживается двумя руками (handsHeld === 2).
   */
  function applyTwoHandTrait(baseDamage, traitsInput, handsHeld) {
    if (Number(handsHeld) !== 2) {
      return { baseDamage: String(baseDamage || ""), appliedTwoHand: null };
    }
    const traits = normalizeTraits(traitsInput);
    for (const trait of traits) {
      const match = /^two-hand-(d\d+)$/i.exec(trait);
      if (match) {
        const targetDie = match[1].toLowerCase();
        return {
          baseDamage: replaceFormulaDie(baseDamage, targetDie),
          appliedTwoHand: targetDie
        };
      }
    }
    return { baseDamage: String(baseDamage || ""), appliedTwoHand: null };
  }

  /**
   * Извлекает правила ItemAlteration и DamageAlteration из actor.items[].
   */
  function collectItemAndDamageAlterations(items = [], system = {}, predicateFn = () => true) {
    const alterations = [];

    for (const item of Array.isArray(items) ? items : []) {
      const rules = item?.system?.rules;
      if (!Array.isArray(rules)) continue;

      for (const rule of rules) {
        if (!rule || (rule.key !== "ItemAlteration" && rule.key !== "DamageAlteration")) continue;
        if (rule.ignored === true) continue;
        if (Array.isArray(rule.predicate) && rule.predicate.length > 0 && !predicateFn(rule.predicate, item)) {
          continue;
        }

        const selectors = Array.isArray(rule.selectors)
          ? rule.selectors.map((s) => String(s).toLowerCase())
          : Array.isArray(rule.selector)
            ? rule.selector.map((s) => String(s).toLowerCase())
            : rule.selector
              ? [String(rule.selector).toLowerCase()]
              : [];

        alterations.push({
          key: rule.key,
          mode: String(rule.mode || "override").toLowerCase().trim(),
          property: String(rule.property || "").toLowerCase().trim(),
          value: rule.value,
          itemType: rule.itemType ? String(rule.itemType).toLowerCase().trim() : null,
          slug: rule.slug ? String(rule.slug).toLowerCase().trim() : null,
          selectors,
          itemCategory: rule.itemCategory ? String(rule.itemCategory).toLowerCase().trim() : null,
          label: String(rule.label || item.name || rule.key),
          sourceItemId: item.id || null
        });
      }
    }

    return alterations;
  }

  function alterationMatchesStrike(alt, strike) {
    if (!alt || !strike) return false;
    const strikeSlug = String(strike.slug || strike.ruleSlug || strike.id || "").toLowerCase();
    const strikeTraits = normalizeTraits(strike.traits);
    const isUnarmed = strike.unarmed === true || strikeTraits.includes("unarmed");

    if (alt.slug && strikeSlug !== alt.slug && !(alt.slug === "fist" && strike.id === "strike-unarmed")) {
      return false;
    }

    if (alt.itemCategory) {
      const cat = String(strike.weaponCategory || (isUnarmed ? "unarmed" : "simple")).toLowerCase();
      if (cat !== alt.itemCategory) return false;
    }

    if (alt.selectors.length > 0) {
      const allowed = new Set([
        "all",
        "damage",
        "strike-damage",
        strikeSlug,
        `${strikeSlug}-damage`
      ]);
      if (isUnarmed) {
        allowed.add("unarmed");
        allowed.add("unarmed-damage");
        allowed.add("fist");
      }
      if (strike.ranged) allowed.add("ranged-damage");
      else allowed.add("melee-damage");

      if (!alt.selectors.some((s) => allowed.has(s))) {
        return false;
      }
    }

    return true;
  }

  /**
   * Применяет ItemAlteration / DamageAlteration к одному удару:
   * - property: "damage-dice-faces" | "dice-faces" (upgrade / downgrade / override, макс. 1 upgrade на оружие)
   * - property: "damage-type" (override)
   * - property: "traits" (add)
   */
  function applyStrikeAlterations(strike, alterations = []) {
    if (!strike || !Array.isArray(alterations) || alterations.length === 0) {
      return strike;
    }

    let baseDamage = String(strike.baseDamage || strike.damage || "1d4");
    let damageType = String(strike.damageType || "untyped");
    const traits = normalizeTraits(strike.traits);
    let upgradedOnce = false;

    for (const alt of alterations) {
      if (!alterationMatchesStrike(alt, strike)) continue;

      if (alt.property === "damage-dice-faces" || alt.property === "dice-faces") {
        const dieMatch = /^(\d+)(d\d+)/i.exec(baseDamage);
        if (!dieMatch) continue;
        const currentDie = dieMatch[2].toLowerCase();

        if (alt.mode === "upgrade") {
          if (upgradedOnce) continue; // PF2e Remastered: максимум одно повышение куба
          const target = typeof alt.value === "string" && /^d\d+$/i.test(alt.value)
            ? alt.value.toLowerCase()
            : stepDieSize(currentDie, "upgrade");
          if (DIE_STEPS.indexOf(target) > DIE_STEPS.indexOf(currentDie)) {
            baseDamage = replaceFormulaDie(baseDamage, target);
            upgradedOnce = true;
          }
        } else if (alt.mode === "downgrade") {
          const target = stepDieSize(currentDie, "downgrade");
          baseDamage = replaceFormulaDie(baseDamage, target);
        } else if (alt.mode === "override" && alt.value != null) {
          const rawVal = String(alt.value).toLowerCase().trim();
          const target = /^d\d+$/.test(rawVal) ? rawVal : (/^\d+$/.test(rawVal) ? `d${rawVal}` : null);
          if (target) {
            baseDamage = replaceFormulaDie(baseDamage, target);
          }
        }
      } else if (alt.property === "damage-type" && alt.mode === "override" && typeof alt.value === "string" && alt.value.trim()) {
        damageType = alt.value.trim().toLowerCase();
      } else if (alt.property === "traits" && alt.mode === "add" && typeof alt.value === "string" && alt.value.trim()) {
        const added = alt.value.trim().toLowerCase();
        if (!traits.includes(added)) traits.push(added);
      }
    }

    return {
      ...strike,
      baseDamage,
      damageType,
      traits: traits.join(", ")
    };
  }

  /**
   * Собирает плоские модификаторы урона (FlatModifier) из system.ruleModifiers для конкретного удара
   * с каноническим типовым не-стаканием PF2e.
   */
  function collectStrikeDamageModifiers(system, strike, combineFn) {
    const ruleModifiers = system?.ruleModifiers;
    if (!ruleModifiers || typeof ruleModifiers !== "object" || !strike) {
      return { total: 0, entries: [] };
    }

    const traits = normalizeTraits(strike.traits);
    const isUnarmed = strike.unarmed === true || traits.includes("unarmed");
    const isRanged = strike.ranged === true || traits.includes("ranged");
    const slug = String(strike.slug || strike.ruleSlug || "").toLowerCase();

    const selectors = ["damage", "strike-damage"];
    if (isRanged) selectors.push("ranged-damage");
    else selectors.push("melee-damage");
    if (isUnarmed) selectors.push("unarmed-damage");
    if (slug) selectors.push(`${slug}-damage`);

    const entries = [];
    const seen = new Set();
    for (const sel of selectors) {
      const list = Array.isArray(ruleModifiers[sel]) ? ruleModifiers[sel] : [];
      for (const entry of list) {
        if (!entry) continue;
        const key = `${entry.itemId || ""}|${entry.label || ""}|${entry.type || ""}|${entry.value}`;
        if (seen.has(key)) continue;
        seen.add(key);
        entries.push(entry);
      }
    }

    const total = typeof combineFn === "function" ? combineFn(entries) : 0;
    return { total, entries };
  }

  return {
    DIE_STEPS,
    stepDieSize,
    replaceFormulaDie,
    applyTwoHandTrait,
    collectItemAndDamageAlterations,
    applyStrikeAlterations,
    collectStrikeDamageModifiers
  };
});
