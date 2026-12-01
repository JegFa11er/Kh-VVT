(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./rule-elements-advanced.js"));
  } else {
    root.PF2ERuleElementsExt = factory(root.PF2ERuleElementsAdvanced);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (RuleElementsAdvanced) {
  "use strict";

  const Advanced = RuleElementsAdvanced || {};

  const STATIC_CHOICE_CONFIGS = {
    skills: ["acrobatics", "arcana", "athletics", "crafting", "deception", "diplomacy", "intimidation", "medicine", "nature", "occultism", "performance", "religion", "society", "stealth", "survival", "thievery"],
    damageTypes: ["acid", "cold", "electricity", "fire", "force", "mental", "poison", "sonic", "spirit", "vitality", "void", "bludgeoning", "piercing", "slashing"],
    weapons: ["unarmed", "simple", "martial", "advanced"],
    languages: ["common", "draconic", "dwarven", "elven", "fey", "gnomish", "goblin", "jotun", "orcish", "sakvroth"],
  };

  /**
   * Fallback used only when the standalone advanced module was not loaded
   * (e.g. the legacy browser test page). Node and the Vite client always take
   * the canonical `RuleElementsAdvanced.resolveDynamicChoices`.
   */
  function fallbackChoices(rawChoices) {
    if (Array.isArray(rawChoices)) {
      return rawChoices
        .map((c) => {
          if (typeof c === "string") return { value: c, label: c };
          if (c && typeof c === "object" && c.value != null) {
            return { value: String(c.value), label: String(c.label || c.value) };
          }
          return null;
        })
        .filter(Boolean);
    }
    if (rawChoices && typeof rawChoices === "object" && typeof rawChoices.config === "string") {
      const key = rawChoices.config.trim();
      const base = STATIC_CHOICE_CONFIGS[key] || STATIC_CHOICE_CONFIGS[key.toLowerCase()] || [];
      return base.map((value) => ({ value, label: value }));
    }
    return [];
  }

  const resolveAdvancedChoices =
    typeof Advanced.resolveDynamicChoices === "function"
      ? Advanced.resolveDynamicChoices
      : fallbackChoices;

  function toSlug(str) {
    return String(str || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  function resolveExpression(raw, context = {}) {
    if (typeof raw === "number") return raw;
    if (typeof raw !== "string") return Number(raw) || 0;
    const trimmed = raw.trim();
    if (/^-?\d+$/.test(trimmed)) return Number(trimmed);
    const level = Number(context.level) || 1;
    // Поддержка простых формул уровня PF2e: ceil(@actor.level/6), floor(@actor.level/2)
    const replaced = trimmed.replace(/@actor\.level/g, String(level));
    const ceilMatch = replaced.match(/^ceil\(\s*(\d+)\s*\/\s*(\d+)\s*\)$/i);
    if (ceilMatch) return Math.ceil(Number(ceilMatch[1]) / Number(ceilMatch[2]));
    const floorMatch = replaced.match(/^floor\(\s*(\d+)\s*\/\s*(\d+)\s*\)$/i);
    if (floorMatch) return Math.floor(Number(floorMatch[1]) / Number(floorMatch[2]));
    return Number(replaced) || 0;
  }

  /**
   * Извлекает из документа (черты/класса/наследия) список незаполненных ChoiceSet-правил.
   */
  function extractChoiceSets(item, existingSelections = {}) {
    const rules = item?.system?.rules;
    if (!Array.isArray(rules)) return [];
    const results = [];

    for (let idx = 0; idx < rules.length; idx += 1) {
      const rule = rules[idx];
      if (!rule || rule.key !== "ChoiceSet") continue;

      const flag = String(rule.flag || toSlug(item.slug || item.name) || `choice_${idx}`);
      if (existingSelections && existingSelections[flag] !== undefined) continue;

      // Phase 11.5: a `ChoiceSet` whose `choices` is an object carrying a
      // `filter` array (e.g. `["item:category:classfeature", "item:trait:barbarian"]`)
      // and no static list is resolved by the client against the compendium.
      const rawChoices = rule.choices;
      const hasDynamicFilter =
        rawChoices &&
        typeof rawChoices === "object" &&
        !Array.isArray(rawChoices) &&
        Array.isArray(rawChoices.filter) &&
        rawChoices.filter.length > 0;

      const choices = hasDynamicFilter ? [] : resolveAdvancedChoices(rawChoices);

      if (!hasDynamicFilter && choices.length === 0) continue;

      results.push({
        flag,
        prompt: String(rule.prompt || item.name || "Выберите вариант"),
        rollOption: rule.rollOption ? String(rule.rollOption) : null,
        adjustName: rule.adjustName !== false,
        choices,
        ...(hasDynamicFilter
          ? { dynamicFilter: rawChoices.filter.map((entry) => String(entry)) }
          : {}),
      });
    }

    return results;
  }

  /**
   * Собирает активные rollOptions, порождённые сохранёнными выборами ChoiceSet.
   */
  function collectChoiceRollOptions(actor) {
    const options = new Set();
    const actorSelections = actor?.system?.flags?.pf2e?.rulesSelections || {};
    const items = Array.isArray(actor?.items) ? actor.items : [];

    for (const [flag, val] of Object.entries(actorSelections)) {
      if (val != null && val !== "") {
        options.add(`${flag}:${val}`);
        options.add(String(val));
      }
    }

    for (const item of items) {
      const rules = item?.system?.rules;
      if (!Array.isArray(rules)) continue;
      const itemSelections = item.flags?.pf2e?.rulesSelections || {};

      for (const rule of rules) {
        if (!rule || rule.key !== "ChoiceSet") continue;
        const flag = String(rule.flag || toSlug(item.slug || item.name));
        const selected = itemSelections[flag] ?? actorSelections[flag];
        if (selected == null || selected === "") continue;
        if (rule.rollOption) {
          options.add(`${rule.rollOption}:${selected}`);
        }
        options.add(`${flag}:${selected}`);
      }
    }

    return options;
  }

  /**
   * Извлекает активные правила DamageDice из actor.items с проверкой предикатов.
   */
  function collectDamageDice(items = [], system = {}, predicateFn = () => true) {
    const bonusDice = [];
    const level = Number(system?.details?.level?.value) || 1;

    for (const item of items) {
      const rules = item?.system?.rules;
      if (!Array.isArray(rules)) continue;

      for (const rule of rules) {
        if (!rule || rule.key !== "DamageDice") continue;
        if (Array.isArray(rule.predicate) && rule.predicate.length > 0 && !predicateFn(rule.predicate, item)) {
          continue;
        }

        const diceNumber = Math.max(0, resolveExpression(rule.diceNumber ?? 1, { level }));
        const dieSize = String(rule.dieSize || "d6").toLowerCase();
        if (diceNumber <= 0 || !/^d\d+$/.test(dieSize)) continue;

        const selectors = Array.isArray(rule.selector)
          ? rule.selector.map((s) => String(s).toLowerCase())
          : [String(rule.selector || "strike-damage").toLowerCase()];

        bonusDice.push({
          selectors,
          diceNumber,
          dieSize,
          formula: `${diceNumber}${dieSize}`,
          damageType: rule.damageType ? String(rule.damageType).toLowerCase() : null,
          label: String(rule.label || item.name || "Bonus Damage"),
          sourceItemId: item.id || null
        });
      }
    }

    return bonusDice;
  }

  /**
   * Извлекает правила RuleElement: Strike (безоружные атаки, когти, укусы, превращения) из actor.items.
   */
  function collectRuleStrikes(items = [], system = {}, predicateFn = () => true) {
    const strikes = [];

    for (const item of items) {
      const rules = item?.system?.rules;
      if (!Array.isArray(rules)) continue;

      for (let idx = 0; idx < rules.length; idx += 1) {
        const rule = rules[idx];
        if (!rule || rule.key !== "Strike") continue;
        if (Array.isArray(rule.predicate) && rule.predicate.length > 0 && !predicateFn(rule.predicate, item)) {
          continue;
        }

        const base = rule.damage?.base || {};
        const dice = Math.max(1, Number(base.dice ?? 1) || 1);
        const die = String(base.die || "d4").toLowerCase();
        const damageType = String(base.damageType || "bludgeoning").toLowerCase();
        const traits = Array.isArray(rule.traits) ? rule.traits.map((t) => String(t).toLowerCase()) : [];
        const category = String(rule.category || "unarmed").toLowerCase();
        const range = rule.range?.increment ? Number(rule.range.increment) : null;

        strikes.push({
          id: `rule-strike-${item.id || toSlug(item.name)}-${idx}`,
          name: String(rule.label || item.name || "Unarmed Strike"),
          slug: String(rule.slug || toSlug(rule.label || item.name)),
          category,
          group: rule.group ? String(rule.group).toLowerCase() : "brawling",
          dice,
          die,
          damageType,
          traits,
          range,
          isRanged: Boolean(range) || traits.some((t) => t.startsWith("range-")),
          isFinesse: traits.includes("finesse"),
          isAgile: traits.includes("agile"),
          sourceItemId: item.id || null
        });
      }
    }

    return strikes;
  }

  return {
    extractChoiceSets,
    collectChoiceRollOptions,
    collectDamageDice,
    collectRuleStrikes
  };
});
