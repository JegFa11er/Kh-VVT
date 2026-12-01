(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PF2EHeroPointsAndRest = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const HERO_POINTS_MAX = 3;

  function clampInt(val, min, max) {
    const n = Math.floor(Number(val));
    if (!Number.isFinite(n)) return min;
    return Math.max(min, Math.min(max, n));
  }

  function normalizeCondSlug(cond) {
    return String(cond?.slug || cond?.value || cond?.id || cond?.name || "").toLowerCase().trim();
  }

  function getHeroPoints(actor) {
    const raw = actor?.system?.resources?.heroPoints;
    const max = HERO_POINTS_MAX;
    const value = raw?.value != null ? clampInt(raw.value, 0, max) : 1;
    return { value, max };
  }

  /**
   * Списывает 1 Очко Героя для переброса проверки (Fortune).
   */
  function spendHeroPointForReroll(actor) {
    const current = getHeroPoints(actor);
    if (current.value < 1) {
      return { ok: false, reason: "no-hero-points", nextHeroPoints: current };
    }
    return {
      ok: true,
      spent: 1,
      nextHeroPoints: { value: current.value - 1, max: current.max }
    };
  }

  /**
   * Героическое восстановление (Heroic Recovery): тратит ВСЕ Очки Героя (мин. 1),
   * снимает Dying без увеличения Wounded.
   */
  function spendAllHeroPointsToStabilize(actor) {
    const current = getHeroPoints(actor);
    if (current.value < 1) {
      return { ok: false, reason: "no-hero-points", spent: 0, nextHeroPoints: current };
    }

    const conds = Array.isArray(actor?.system?.conditions) ? actor.system.conditions : [];
    const hasDying = conds.some((c) => normalizeCondSlug(c) === "dying") ||
      (Number(actor?.system?.attributes?.dying?.value) || 0) > 0;

    if (!hasDying) {
      return { ok: false, reason: "not-dying", spent: 0, nextHeroPoints: current };
    }

    const updatedConditions = conds
      .filter((c) => normalizeCondSlug(c) !== "dying")
      .map((c) => ({ ...c }));

    return {
      ok: true,
      spent: current.value,
      nextHeroPoints: { value: 0, max: current.max },
      updatedConditions
    };
  }

  /**
   * Фокусировка (Refocus): восстанавливает +1 Focus Point до focus.max.
   */
  function applyRefocus(actor) {
    const focus = actor?.system?.resources?.focus || {};
    const max = Math.max(0, clampInt(focus.max ?? 0, 0, 3));
    const prev = Math.max(0, clampInt(focus.value ?? 0, 0, max));

    if (max <= 0) {
      return { ok: false, reason: "no-focus-pool", previousFocus: prev, newFocus: prev, maxFocus: max };
    }
    if (prev >= max) {
      return { ok: false, reason: "focus-full", previousFocus: prev, newFocus: prev, maxFocus: max };
    }

    return {
      ok: true,
      previousFocus: prev,
      newFocus: Math.min(max, prev + 1),
      maxFocus: max
    };
  }

  /**
   * Ночной отдых (Rest for the Night, PF2e Remastered Player Core):
   * - HP += max(1, conMod) * max(1, level), temp HP -> 0
   * - Восстановление всех ячеек заклинаний (spontaneous & prepared) и пула фокуса
   * - Снятие fatigued и wounded; снижение doomed и drained на 1
   */
  function applyRestForTheNight(actor, itemsInput) {
    const sys = actor?.system ? JSON.parse(JSON.stringify(actor.system)) : {};
    const items = Array.isArray(itemsInput)
      ? JSON.parse(JSON.stringify(itemsInput))
      : (Array.isArray(actor?.items) ? JSON.parse(JSON.stringify(actor.items)) : []);

    const level = Math.max(1, clampInt(sys.details?.level?.value ?? actor?.level ?? 1, 1, 20));
    const conMod = Number(sys.abilities?.con?.mod ?? 0) || 0;
    const healAmount = Math.max(1, conMod) * level;

    const maxHp = Math.max(1, Number(sys.attributes?.hp?.max ?? sys.derived?.hp?.max ?? 10) || 10);
    const prevHp = clampInt(sys.attributes?.hp?.value ?? sys.derived?.hp?.value ?? maxHp, 0, maxHp);
    const newHp = Math.min(maxHp, prevHp + healAmount);
    const hpHealed = newHp - prevHp;

    if (!sys.attributes) sys.attributes = {};
    if (!sys.attributes.hp) sys.attributes.hp = { value: newHp, max: maxHp, temp: 0 };
    sys.attributes.hp.value = newHp;
    sys.attributes.hp.temp = 0;
    if (sys.derived?.hp) {
      sys.derived.hp.value = newHp;
      sys.derived.hp.temp = 0;
    }

    // Пул фокуса
    let focusRestored = 0;
    if (!sys.resources) sys.resources = {};
    if (sys.resources.focus) {
      const fMax = Math.max(0, clampInt(sys.resources.focus.max ?? 0, 0, 3));
      const fPrev = clampInt(sys.resources.focus.value ?? 0, 0, fMax);
      focusRestored = Math.max(0, fMax - fPrev);
      sys.resources.focus.value = fMax;
    }

    // Ячейки заклинаний
    let slotsRestored = 0;
    for (const item of items) {
      if (!item || item.type !== "spellcastingEntry") continue;
      const slots = item.system?.slots;
      if (!slots || typeof slots !== "object") continue;

      if (Array.isArray(slots)) {
        for (const row of slots) {
          if (!row) continue;
          const maxVal = Math.max(0, Number(row.max) || 0);
          if (Number(row.value) < maxVal) {
            slotsRestored += maxVal - (Number(row.value) || 0);
            row.value = maxVal;
          }
          if (Array.isArray(row.prepared)) {
            for (const p of row.prepared) {
              if (p && typeof p === "object" && p.expended) {
                p.expended = false;
                slotsRestored += 1;
              }
            }
          }
        }
      } else {
        for (const slot of Object.values(slots)) {
          if (!slot || typeof slot !== "object") continue;
          const maxVal = Math.max(0, Number(slot.max) || 0);
          if (slot.value != null && Number(slot.value) < maxVal) {
            slotsRestored += maxVal - (Number(slot.value) || 0);
            slot.value = maxVal;
          }
          if (Array.isArray(slot.prepared)) {
            for (const p of slot.prepared) {
              if (p && typeof p === "object" && p.expended) {
                p.expended = false;
                slotsRestored += 1;
              }
            }
          }
        }
      }
    }

    // Состояния: снять fatigued и wounded; снизить doomed и drained на 1
    const rawConds = Array.isArray(sys.conditions) ? sys.conditions : [];
    const removedConditions = [];
    const reducedConditions = [];
    const nextConditions = [];

    for (const c of rawConds) {
      const slug = normalizeCondSlug(c);
      if (slug === "fatigued" || slug === "wounded") {
        removedConditions.push(slug);
        continue;
      }
      if (slug === "doomed" || slug === "drained") {
        const prevStage = Math.max(1, Math.floor(Number(c.value2 ?? c.stage ?? 1) || 1));
        const nextStage = prevStage - 1;
        if (nextStage <= 0) {
          removedConditions.push(slug);
        } else {
          reducedConditions.push({ slug, previous: prevStage, next: nextStage });
          nextConditions.push({ ...c, value2: nextStage });
        }
        continue;
      }
      nextConditions.push({ ...c });
    }

    sys.conditions = nextConditions;
    if (sys.attributes.wounded) sys.attributes.wounded.value = 0;

    return {
      hpHealed,
      healFormulaAmount: healAmount,
      prevHp,
      newHp,
      maxHp,
      focusRestored,
      slotsRestored,
      removedConditions,
      reducedConditions,
      nextSystem: sys,
      nextItems: items
    };
  }

  return {
    HERO_POINTS_MAX,
    getHeroPoints,
    spendHeroPointForReroll,
    spendAllHeroPointsToStabilize,
    applyRefocus,
    applyRestForTheNight
  };
});
