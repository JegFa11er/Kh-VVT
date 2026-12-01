(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PF2ECritsShieldFastHealing = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function normalizeTraits(raw) {
    if (Array.isArray(raw)) {
      return raw.map((t) => String(t || "").trim().toLowerCase()).filter(Boolean);
    }
    return String(raw || "")
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
  }

  function toInt(val, fallback = 0) {
    const n = Number(val);
    return Number.isFinite(n) ? Math.trunc(n) : fallback;
  }

  /**
   * Извлекает критические признаки deadly-dX и fatal-dX с учётом ранга руны Striking (0..3).
   */
  function extractCritTraits(traitsInput, striking = 0) {
    const traits = normalizeTraits(traitsInput);
    const strikingRank = Math.max(0, Math.min(3, toInt(striking, 0)));
    const deadlyDiceCount = strikingRank >= 3 ? 3 : strikingRank === 2 ? 2 : 1;

    let deadly = null;
    let fatal = null;

    for (const trait of traits) {
      const deadlyMatch = /^deadly-(d\d+)$/i.exec(trait);
      if (deadlyMatch) {
        deadly = { die: deadlyMatch[1].toLowerCase(), dice: deadlyDiceCount };
      }
      const fatalMatch = /^fatal-(d\d+)$/i.exec(trait);
      if (fatalMatch) {
        fatal = { die: fatalMatch[1].toLowerCase(), extraDice: 1 };
      }
    }

    return { deadly, fatal };
  }

  /**
   * Строит спецификацию критического урона для формулы вида "2d8" + damageBonus.
   * Возвращает:
   * - doubledFormula: формула, которая удваивается (для fatal куб заменён на fatal.die)
   * - extraCritFormula: кубики, добавляемые ПОСЛЕ удвоения (deadly и/или 1 куб fatal)
   * - fullExpression: готовая читаемая формула для /r
   */
  function buildCritDamageSpec({ baseDamage = "1d6", damageBonus = 0, striking = 0, traits = [] }) {
    const { deadly, fatal } = extractCritTraits(traits, striking);
    let coreDice = String(baseDamage || "1d6").trim();

    if (fatal) {
      coreDice = coreDice.replace(/^(\d+)d\d+/i, `$1${fatal.die}`);
    }

    const bonus = toInt(damageBonus, 0);
    const bonusStr = bonus === 0 ? "" : (bonus > 0 ? `+${bonus}` : String(bonus));
    const doubledFormula = `${coreDice}${bonusStr}`;

    const extras = [];
    if (fatal) extras.push(`1${fatal.die}`);
    if (deadly) extras.push(`${deadly.dice}${deadly.die}`);
    const extraCritFormula = extras.join("+");

    const fullExpression = extraCritFormula
      ? `(${doubledFormula})*2+${extraCritFormula}`
      : `(${doubledFormula})*2`;

    return {
      deadly,
      fatal,
      doubledFormula,
      extraCritFormula: extraCritFormula || null,
      fullExpression
    };
  }

  /**
   * Канонический расчёт реакции «Блок щитом» (Shield Block, PF2e Remastered).
   */
  function resolveShieldBlock({ incomingDamage, actorHp, actorMaxHp, shield }) {
    const dmg = Math.max(0, toInt(incomingDamage, 0));
    if (!shield || typeof shield !== "object") {
      return { ok: false, reason: "no-shield" };
    }
    if (shield.raised !== true) {
      return { ok: false, reason: "shield-not-raised" };
    }

    const shieldMax = Math.max(0, toInt(shield.hp?.max ?? shield.maxHp, 0));
    const shieldCurrent = Math.max(0, toInt(shield.hp?.value ?? shield.hp, shieldMax));
    const brokenThreshold = toInt(shield.brokenThreshold, Math.floor(shieldMax / 2));

    if (shield.broken === true || shieldCurrent <= brokenThreshold || shieldMax <= 0) {
      return { ok: false, reason: "shield-broken" };
    }

    const hardness = Math.max(0, toInt(shield.hardness, 0));
    const blocked = Math.min(dmg, hardness);
    const overflow = Math.max(0, dmg - hardness);

    const curActorHp = Math.max(0, toInt(actorHp, 0));
    const maxActorHp = Math.max(1, toInt(actorMaxHp, curActorHp || 10));
    const nextActorHp = Math.max(0, Math.min(maxActorHp, curActorHp - overflow));

    const nextShieldHp = Math.max(0, shieldCurrent - overflow);
    const broken = nextShieldHp <= brokenThreshold;
    const destroyed = nextShieldHp <= 0;

    return {
      ok: true,
      incomingDamage: dmg,
      hardness,
      blocked,
      damageTaken: overflow,
      previousActorHp: curActorHp,
      nextActorHp,
      previousShieldHp: shieldCurrent,
      nextShieldHp,
      shieldMaxHp: shieldMax,
      brokenThreshold,
      broken,
      destroyed
    };
  }

  /**
   * Извлекает наибольшее активное значение FastHealing из rules[] всех предметов актёра.
   */
  function extractFastHealing(actor, predicateFn = () => true) {
    const items = Array.isArray(actor?.items) ? actor.items : [];
    let best = null;

    for (const item of items) {
      const rules = item?.system?.rules;
      if (!Array.isArray(rules)) continue;

      for (const rule of rules) {
        if (!rule || rule.key !== "FastHealing") continue;
        if (rule.ignored === true) continue;
        if (Array.isArray(rule.predicate) && rule.predicate.length > 0 && !predicateFn(rule.predicate, item)) {
          continue;
        }

        const val = Math.max(0, toInt(rule.value, 0));
        if (val <= 0) continue;
        const kind = String(rule.type || "fast-healing").toLowerCase();

        if (!best || val > best.value) {
          best = {
            value: val,
            type: kind,
            label: String(rule.label || item.name || "Fast Healing")
          };
        }
      }
    }

    return best;
  }

  /**
   * Выполняет тик FastHealing в начале хода актёра. Не лечит мёртвых (dead / HP <= 0 для fast-healing).
   */
  function resolveStartOfTurnFastHealing({ actor, predicateFn = () => true }) {
    const fh = extractFastHealing(actor, predicateFn);
    if (!fh) return { healed: 0, applied: false };

    const conds = Array.isArray(actor?.system?.conditions) ? actor.system.conditions : [];
    const isDead = conds.some((c) => String(c?.value || c?.slug || "").toLowerCase() === "dead");
    if (isDead) return { healed: 0, applied: false, reason: "dead" };

    const maxHp = Math.max(1, toInt(actor?.system?.attributes?.hp?.max ?? actor?.system?.derived?.hp?.max, 10));
    const currentHp = Math.max(0, toInt(actor?.system?.attributes?.hp?.value ?? actor?.system?.derived?.hp?.value, maxHp));

    if (currentHp <= 0 && fh.type !== "regeneration") {
      return { healed: 0, applied: false, reason: "at-zero-hp" };
    }
    if (currentHp >= maxHp) {
      return { healed: 0, applied: false, reason: "full-hp" };
    }

    const nextHp = Math.min(maxHp, currentHp + fh.value);
    return {
      applied: true,
      healed: nextHp - currentHp,
      previousHp: currentHp,
      nextHp,
      maxHp,
      label: fh.label,
      type: fh.type
    };
  }

  return {
    extractCritTraits,
    buildCritDamageSpec,
    resolveShieldBlock,
    extractFastHealing,
    resolveStartOfTurnFastHealing
  };
});
