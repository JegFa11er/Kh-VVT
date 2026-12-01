(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PF2ERuleElementsAdvanced = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DYNAMIC_CONFIGS = {
    skills: [
      { value: "acrobatics", label: "Acrobatics / Акробатика" },
      { value: "arcana", label: "Arcana / Аркана" },
      { value: "athletics", label: "Athletics / Атлетика" },
      { value: "crafting", label: "Crafting / Ремесло" },
      { value: "deception", label: "Deception / Обман" },
      { value: "diplomacy", label: "Diplomacy / Дипломатия" },
      { value: "intimidation", label: "Intimidation / Запугивание" },
      { value: "medicine", label: "Medicine / Медицина" },
      { value: "nature", label: "Nature / Природа" },
      { value: "occultism", label: "Occultism / Оккультизм" },
      { value: "performance", label: "Performance / Выступление" },
      { value: "religion", label: "Religion / Религия" },
      { value: "society", label: "Society / Общество" },
      { value: "stealth", label: "Stealth / Скрытность" },
      { value: "survival", label: "Survival / Выживание" },
      { value: "thievery", label: "Thievery / Воровство" }
    ],
    damageTypes: [
      { value: "acid", label: "Acid / Кислота" },
      { value: "cold", label: "Cold / Холод" },
      { value: "electricity", label: "Electricity / Электричество" },
      { value: "fire", label: "Fire / Огонь" },
      { value: "force", label: "Force / Сила" },
      { value: "mental", label: "Mental / Психический" },
      { value: "poison", label: "Poison / Яд" },
      { value: "sonic", label: "Sonic / Звук" },
      { value: "spirit", label: "Spirit / Дух" },
      { value: "vitality", label: "Vitality / Жизненность" },
      { value: "void", label: "Void / Пустота" },
      { value: "bludgeoning", label: "Bludgeoning / Дробящий" },
      { value: "piercing", label: "Piercing / Колющий" },
      { value: "slashing", label: "Slashing / Рубящий" }
    ],
    weapons: [
      { value: "unarmed", label: "Unarmed / Безоружное" },
      { value: "simple", label: "Simple / Простое" },
      { value: "martial", label: "Martial / Воинское" },
      { value: "advanced", label: "Advanced / Экзотическое" }
    ],
    languages: [
      { value: "common", label: "Common / Всеобщий" },
      { value: "draconic", label: "Draconic / Драконий" },
      { value: "dwarven", label: "Dwarven / Дварфийский" },
      { value: "elven", label: "Elven / Эльфийский" },
      { value: "fey", label: "Fey / Сильван" },
      { value: "gnomish", label: "Gnomish / Гномий" },
      { value: "goblin", label: "Goblin / Гоблинский" },
      { value: "jotun", label: "Jotun / Великаний" },
      { value: "orcish", label: "Orcish / Орочий" },
      { value: "sakvroth", label: "Sakvroth / Подземный" }
    ]
  };

  function resolveValueFormula(raw, level = 1) {
    if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
    if (typeof raw !== "string") return Number(raw) || 0;
    const trimmed = raw.trim();
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Math.floor(Number(trimmed));

    const safeLevel = Math.max(1, Math.floor(Number(level) || 1));
    const expr = trimmed.replace(/@actor\.level/g, String(safeLevel));

    // max(1, floor(L/2))
    const maxFloor = expr.match(/^max\(\s*(\d+)\s*,\s*floor\(\s*(\d+)\s*\/\s*(\d+)\s*\)\s*\)$/i);
    if (maxFloor) return Math.max(Number(maxFloor[1]), Math.floor(Number(maxFloor[2]) / Number(maxFloor[3])));

    // max(1, ceil(L/2))
    const maxCeil = expr.match(/^max\(\s*(\d+)\s*,\s*ceil\(\s*(\d+)\s*\/\s*(\d+)\s*\)\s*\)$/i);
    if (maxCeil) return Math.max(Number(maxCeil[1]), Math.ceil(Number(maxCeil[2]) / Number(maxCeil[3])));

    // floor(L/2)
    const floorM = expr.match(/^floor\(\s*(\d+)\s*\/\s*(\d+)\s*\)$/i);
    if (floorM) return Math.floor(Number(floorM[1]) / Number(floorM[2]));

    // ceil(L/2)
    const ceilM = expr.match(/^ceil\(\s*(\d+)\s*\/\s*(\d+)\s*\)$/i);
    if (ceilM) return Math.ceil(Number(ceilM[1]) / Number(ceilM[2]));

    // L + N / N + L
    const addM = expr.match(/^(\d+)\s*\+\s*(\d+)$/);
    if (addM) return Number(addM[1]) + Number(addM[2]);

    return Number(expr) || 0;
  }

  /**
   * Разворачивает динамический объект choices: { config: "skills" | "damageTypes" | "weapons" | "languages" }.
   */
  function resolveDynamicChoices(rawChoices) {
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
      const base = DYNAMIC_CONFIGS[key] || DYNAMIC_CONFIGS[key.toLowerCase()] || [];
      return base.map((entry) => ({ ...entry }));
    }

    return [];
  }

  /**
   * Извлекает правила GrantItem из предмета (черты/класса/родословной).
   */
  function extractGrantItems(item, system = {}, predicateFn = () => true) {
    const rules = item?.system?.rules;
    if (!Array.isArray(rules)) return [];
    const grants = [];

    for (const rule of rules) {
      if (!rule || rule.key !== "GrantItem" || !rule.uuid) continue;
      if (Array.isArray(rule.predicate) && rule.predicate.length > 0 && !predicateFn(rule.predicate, item)) {
        continue;
      }

      const uuid = String(rule.uuid).trim();
      const parts = uuid.split(".");
      const tail = parts[parts.length - 1] || uuid;
      const lowerUuid = uuid.toLowerCase();

      let categoryHint = "feats";
      if (lowerUuid.includes("actionspf2e")) categoryHint = "actions";
      else if (lowerUuid.includes("spells-srd")) categoryHint = "spells";
      else if (lowerUuid.includes("equipment-srd")) categoryHint = "equipment";

      grants.push({
        uuid,
        slug: tail,
        categoryHint,
        allowDuplicate: Boolean(rule.allowDuplicate)
      });
    }

    return grants;
  }

  /**
   * Собирает Resistance, Weakness и Immunity из rules[] всех предметов актёра.
   */
  function collectRuleIWR(items = [], system = {}, predicateFn = () => true) {
    const level = Number(system?.details?.level?.value) || 1;
    const immunities = new Set();
    const weaknesses = new Map();
    const resistances = new Map();

    for (const item of items) {
      const rules = item?.system?.rules;
      if (!Array.isArray(rules)) continue;

      for (const rule of rules) {
        if (!rule) continue;
        if (rule.key !== "Resistance" && rule.key !== "Weakness" && rule.key !== "Immunity") continue;
        if (Array.isArray(rule.predicate) && rule.predicate.length > 0 && !predicateFn(rule.predicate, item)) {
          continue;
        }

        const type = String(rule.type || "").toLowerCase().trim();
        if (!type) continue;

        if (rule.key === "Immunity") {
          immunities.add(type);
        } else if (rule.key === "Weakness") {
          const val = Math.max(1, resolveValueFormula(rule.value, level));
          const prev = weaknesses.get(type);
          if (!prev || val > prev.value) {
            weaknesses.set(type, { type, value: val, exceptions: Array.isArray(rule.exceptions) ? rule.exceptions.map(String) : [], source: "rule" });
          }
        } else if (rule.key === "Resistance") {
          const val = Math.max(1, resolveValueFormula(rule.value, level));
          const prev = resistances.get(type);
          if (!prev || val > prev.value) {
            resistances.set(type, { type, value: val, exceptions: Array.isArray(rule.exceptions) ? rule.exceptions.map(String) : [], source: "rule" });
          }
        }
      }
    }

    return {
      immunities: Array.from(immunities).map((type) => ({ type, source: "rule" })),
      weaknesses: Array.from(weaknesses.values()),
      resistances: Array.from(resistances.values())
    };
  }

  /**
   * Собирает чувства (Sense) из rules[] всех предметов актёра.
   */
  function collectRuleSenses(items = [], system = {}, predicateFn = () => true) {
    const sensesMap = new Map();

    for (const item of items) {
      const rules = item?.system?.rules;
      if (!Array.isArray(rules)) continue;

      for (const rule of rules) {
        if (!rule || rule.key !== "Sense") continue;
        if (Array.isArray(rule.predicate) && rule.predicate.length > 0 && !predicateFn(rule.predicate, item)) {
          continue;
        }
        const type = String(rule.selector || rule.type || "").toLowerCase().trim();
        if (!type) continue;
        const range = rule.range != null ? Number(rule.range) : null;
        const acuity = String(rule.acuity || "precise").toLowerCase();

        const prev = sensesMap.get(type);
        if (!prev || (range != null && (prev.range == null || range > prev.range))) {
          sensesMap.set(type, { type, range, acuity, source: "rule" });
        }
      }
    }

    return Array.from(sensesMap.values());
  }

  /**
   * Собирает BaseSpeed и FlatModifier для скоростей (land-speed, speed, all-speeds) с типовым не-стаканием.
   */
  function collectRuleSpeeds(items = [], system = {}, predicateFn = () => true) {
    const level = Number(system?.details?.level?.value) || 1;
    const baseSpeeds = {};
    const speedMods = [];

    for (const item of items) {
      const rules = item?.system?.rules;
      if (!Array.isArray(rules)) continue;

      for (const rule of rules) {
        if (!rule) continue;
        if (Array.isArray(rule.predicate) && rule.predicate.length > 0 && !predicateFn(rule.predicate, item)) {
          continue;
        }

        if (rule.key === "BaseSpeed") {
          const selector = String(rule.selector || "land").toLowerCase().trim();
          const val = Math.max(0, resolveValueFormula(rule.value, level));
          if (val > 0 && (!baseSpeeds[selector] || val > baseSpeeds[selector])) {
            baseSpeeds[selector] = val;
          }
        } else if (rule.key === "FlatModifier") {
          const selectors = Array.isArray(rule.selector)
            ? rule.selector.map((s) => String(s).toLowerCase())
            : [String(rule.selector || "").toLowerCase()];

          const isSpeed = selectors.some((s) => s === "land-speed" || s === "speed" || s === "all-speeds");
          if (!isSpeed) continue;

          const val = resolveValueFormula(rule.value, level);
          if (val === 0) continue;
          const modType = String(rule.type || "untyped").toLowerCase();
          speedMods.push({ value: val, type: modType, label: String(rule.label || item.name || "Speed") });
        }
      }
    }

    // Типовое не-стакание бонусов/штрафов скорости
    const bonuses = { circumstance: 0, status: 0, item: 0, untyped: 0 };
    const penalties = { circumstance: 0, status: 0, item: 0, untyped: 0 };

    for (const m of speedMods) {
      const t = ["circumstance", "status", "item"].includes(m.type) ? m.type : "untyped";
      if (m.value > 0) {
        bonuses[t] = t === "untyped" ? bonuses[t] + m.value : Math.max(bonuses[t], m.value);
      } else {
        penalties[t] = t === "untyped" ? penalties[t] + m.value : Math.min(penalties[t], m.value);
      }
    }

    const landSpeedDelta =
      bonuses.circumstance + bonuses.status + bonuses.item + bonuses.untyped +
      penalties.circumstance + penalties.status + penalties.item + penalties.untyped;

    return {
      baseSpeeds,
      landSpeedDelta,
      speedMods
    };
  }

  return {
    DYNAMIC_CONFIGS,
    resolveValueFormula,
    resolveDynamicChoices,
    extractGrantItems,
    collectRuleIWR,
    collectRuleSenses,
    collectRuleSpeeds
  };
});
