(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PF2EAdvancedMechanics = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function toInt(val, fallback = 0) {
    const n = Number(val);
    return Number.isFinite(n) ? Math.trunc(n) : fallback;
  }

  /**
   * Складывает простую формулу урона (например "6d6" + 2 * "2d6" -> "10d6", или "2d8+4" + "1d8+2" -> "3d8+6").
   */
  function addDiceFormula(baseFormula, incrementFormula, steps) {
    const count = Math.max(0, toInt(steps, 0));
    if (count === 0 || !incrementFormula) return String(baseFormula || "").trim();

    const baseStr = String(baseFormula || "").trim();
    const incStr = String(incrementFormula || "").trim();

    const baseM = /^(\d+)d(\d+)(?:\s*([+-]\s*\d+))?$/i.exec(baseStr);
    const incM = /^(\d+)d(\d+)(?:\s*([+-]\s*\d+))?$/i.exec(incStr);

    if (baseM && incM && baseM[2] === incM[2]) {
      const totalDice = Number(baseM[1]) + Number(incM[1]) * count;
      const baseBonus = baseM[3] ? Number(baseM[3].replace(/\s+/g, "")) : 0;
      const incBonus = incM[3] ? Number(incM[3].replace(/\s+/g, "")) : 0;
      const totalBonus = baseBonus + incBonus * count;
      const bonusStr = totalBonus === 0 ? "" : (totalBonus > 0 ? `+${totalBonus}` : String(totalBonus));
      return `${totalDice}d${baseM[2]}${bonusStr}`;
    }

    if (/^\d+$/.test(incStr)) {
      const flat = Number(incStr) * count;
      return `${baseStr}+${flat}`;
    }

    return `${baseStr}+${count}*${incStr}`;
  }

  /**
   * Вычисляет усиленную формулу урона заклинания при касте ячейкой круга castRank.
   */
  function heightenSpellDamage(spell, castRank) {
    const sys = spell?.system || {};
    const baseRank = Math.max(0, toInt(sys.level?.value ?? spell?.level ?? spell?.rank, 1));
    const targetRank = Math.max(baseRank, toInt(castRank, baseRank));

    const damageMap = sys.damage && typeof sys.damage === "object" ? sys.damage : {};
    const entries = Object.entries(damageMap);
    const firstKey = entries[0]?.[0] || "0";
    const firstNode = entries[0]?.[1] || null;
    const baseFormula = String(firstNode?.formula || spell?.damageFormula || "").trim();
    const damageType = String(firstNode?.type || spell?.damageType || "untyped").toLowerCase();

    if (!baseFormula || targetRank <= baseRank) {
      return { formula: baseFormula, damageType, heightened: false, castRank: targetRank, baseRank };
    }

    const heightening = sys.heightening;
    if (!heightening || typeof heightening !== "object") {
      return { formula: baseFormula, damageType, heightened: false, castRank: targetRank, baseRank };
    }

    if (heightening.type === "interval") {
      const interval = Math.max(1, toInt(heightening.interval, 1));
      const steps = Math.floor((targetRank - baseRank) / interval);
      if (steps <= 0) {
        return { formula: baseFormula, damageType, heightened: false, castRank: targetRank, baseRank };
      }
      const incNode = heightening.damage?.[firstKey] ?? Object.values(heightening.damage || {})[0];
      const incFormula = typeof incNode === "string" ? incNode : incNode?.formula;
      const nextFormula = addDiceFormula(baseFormula, incFormula, steps);
      return { formula: nextFormula, damageType, heightened: nextFormula !== baseFormula, castRank: targetRank, baseRank };
    }

    if (heightening.type === "fixed" && heightening.levels && typeof heightening.levels === "object") {
      const applicableRanks = Object.keys(heightening.levels)
        .map((k) => toInt(k, -1))
        .filter((r) => r > baseRank && r <= targetRank)
        .sort((a, b) => b - a);

      for (const r of applicableRanks) {
        const levelData = heightening.levels[String(r)];
        const fixedDmg = levelData?.damage?.[firstKey] ?? Object.values(levelData?.damage || {})[0];
        const fixedFormula = typeof fixedDmg === "string" ? fixedDmg : fixedDmg?.formula;
        if (fixedFormula) {
          return { formula: String(fixedFormula).trim(), damageType, heightened: true, castRank: targetRank, baseRank };
        }
      }
    }

    return { formula: baseFormula, damageType, heightened: false, castRank: targetRank, baseRank };
  }

  const CRIT_SPEC_TABLE = {
    sword: {
      condition: "off-guard",
      saveType: null,
      ru: "Меч: цель Застигнута врасплох (Off-Guard) до начала вашего следующего хода.",
      en: "Sword: The target is Off-Guard until the start of your next turn."
    },
    knife: {
      condition: "persistent-damage",
      saveType: null,
      ru: "Кинжал: цель получает 1d6+{bonus} продолжительного кровотечения (bleed).",
      en: "Knife: The target takes 1d6+{bonus} persistent bleed damage."
    },
    hammer: {
      condition: "prone",
      saveType: "fortitude",
      ru: "Молот: спасбросок Стойкости против КС класса, иначе цель падает Ничком (Prone).",
      en: "Hammer: Fortitude save vs Class DC or the target is knocked Prone."
    },
    flail: {
      condition: "prone",
      saveType: "fortitude",
      ru: "Цеп: спасбросок Стойкости против КС класса, иначе цель падает Ничком (Prone).",
      en: "Flail: Fortitude save vs Class DC or the target is knocked Prone."
    },
    brawling: {
      condition: "slowed",
      saveType: "fortitude",
      ru: "Рукопашный бой: спасбросок Стойкости против КС класса, иначе Замедлен 1 до конца вашего следующего хода.",
      en: "Brawling: Fortitude save vs Class DC or Slowed 1 until the end of your next turn."
    },
    spear: {
      condition: "clumsy",
      saveType: null,
      ru: "Копьё: цель Неуклюжа 1 (Clumsy 1) до начала вашего следующего хода.",
      en: "Spear: The target is Clumsy 1 until the start of your next turn."
    },
    bow: {
      condition: "immobilized",
      saveType: null,
      ru: "Лук: цель Обездвижена (Immobilized); освобождение требует действия и Атлетики КС 10.",
      en: "Bow: Target is Immobilized until it succeeds at an Athletics check (DC 10)."
    },
    axe: {
      condition: null,
      saveType: null,
      ru: "Топор: нанесите базовый урон кости оружия соседнему врагу в пределах досягаемости.",
      en: "Axe: Deal weapon damage dice to an adjacent creature within reach."
    },
    pick: {
      condition: null,
      saveType: null,
      ru: "Клевец: +2 доп. урона за каждый кубик урона оружия.",
      en: "Pick: Deal +2 additional damage per weapon damage die."
    },
    polearm: {
      condition: null,
      saveType: null,
      ru: "Древковое: переместите цель на 5 футов в любом направлении.",
      en: "Polearm: Move the target 5 feet in a direction of your choice."
    },
    club: {
      condition: null,
      saveType: null,
      ru: "Дубина: оттолкните цель на 10 футов от себя.",
      en: "Club: Knock the target away from you up to 10 feet."
    },
    shield: {
      condition: null,
      saveType: null,
      ru: "Щит: оттолкните цель на 5 футов от себя.",
      en: "Shield: Knock the target back 5 feet."
    }
  };

  /**
   * Возвращает эффект критической специализации для группы оружия по PF2e Remastered.
   */
  function getCriticalSpecialization(group, itemBonus = 0) {
    const key = String(group || "").toLowerCase().trim();
    const spec = CRIT_SPEC_TABLE[key];
    if (!spec) return null;
    const bonus = Math.max(0, toInt(itemBonus, 0));
    const bonusText = bonus > 0 ? String(bonus) : "0";
    return {
      group: key,
      condition: spec.condition,
      saveType: spec.saveType,
      textRu: spec.ru.replace(/\+\{bonus\}/g, bonus > 0 ? `+${bonusText}` : ""),
      textEn: spec.en.replace(/\+\{bonus\}/g, bonus > 0 ? `+${bonusText}` : "")
    };
  }

  /**
   * Собирает RuleElement: Note из actor.items[] для указанного селектора (attack, damage, skill, save).
   */
  function collectRollNotes(actor, selector, predicateFn = () => true) {
    const items = Array.isArray(actor?.items) ? actor.items : [];
    const target = String(selector || "").toLowerCase().trim();
    const notes = [];

    for (const item of items) {
      const rules = item?.system?.rules;
      if (!Array.isArray(rules)) continue;
      for (const rule of rules) {
        if (!rule || rule.key !== "Note" || rule.ignored === true) continue;
        if (Array.isArray(rule.predicate) && rule.predicate.length > 0 && !predicateFn(rule.predicate, item)) {
          continue;
        }
        const selectors = Array.isArray(rule.selector)
          ? rule.selector.map((s) => String(s).toLowerCase())
          : [String(rule.selector || "").toLowerCase()];

        if (selectors.some((s) => s === target || s === "all")) {
          notes.push({
            title: String(rule.title || item.name || "Note"),
            text: String(rule.text || ""),
            outcome: Array.isArray(rule.outcome) ? rule.outcome.map(String) : null,
            sourceItemId: item.id || null
          });
        }
      }
    }

    return notes;
  }

  /**
   * Вычисляет гарантированный результат Уверенности (Assurance / SubstituteRoll):
   * ровно 10 + proficiencyBonus(level, rank), без модификатора характеристики и прочих бонусов/штрафов.
   */
  function resolveAssuranceTotal(actor, skillSlug) {
    const sys = actor?.system || {};
    const level = Math.max(1, toInt(sys.details?.level?.value ?? actor?.level, 1));
    const rank = Math.max(0, Math.min(4, toInt(sys.skills?.[skillSlug]?.rank, 0)));
    const profBonus = rank > 0 ? level + rank * 2 : 0;
    return {
      skill: skillSlug,
      rank,
      proficiencyBonus: profBonus,
      total: 10 + profBonus
    };
  }

  /**
   * Извлекает активное правило RuleElement: BattleForm из actor.items[].
   */
  function extractBattleForm(actor, predicateFn = () => true) {
    const items = Array.isArray(actor?.items) ? actor.items : [];
    for (const item of items) {
      const rules = item?.system?.rules;
      if (!Array.isArray(rules)) continue;
      for (const rule of rules) {
        if (!rule || rule.key !== "BattleForm" || rule.ignored === true) continue;
        if (Array.isArray(rule.predicate) && rule.predicate.length > 0 && !predicateFn(rule.predicate, item)) {
          continue;
        }
        const ov = rule.overrides && typeof rule.overrides === "object" ? rule.overrides : {};
        return {
          sourceItemId: item.id || null,
          label: String(rule.label || item.name || "Battle Form"),
          ac: ov.armorClass?.modifier != null ? toInt(ov.armorClass.modifier, null) : null,
          tempHP: ov.tempHP != null ? Math.max(0, toInt(ov.tempHP, 0)) : 0,
          speeds: ov.speeds && typeof ov.speeds === "object" ? ov.speeds : null,
          strikes: ov.strikes && typeof ov.strikes === "object" ? ov.strikes : null
        };
      }
    }
    return null;
  }

  return {
    addDiceFormula,
    heightenSpellDamage,
    getCriticalSpecialization,
    collectRollNotes,
    resolveAssuranceTotal,
    extractBattleForm
  };
});
