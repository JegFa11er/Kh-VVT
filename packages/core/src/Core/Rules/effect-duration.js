(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PF2EEffectDuration = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function toInt(val, fallback = 0) {
    const n = Number(val);
    return Number.isFinite(n) ? Math.trunc(n) : fallback;
  }

  function normalizeExpiry(raw) {
    const val = String(raw || "turn-start").toLowerCase().trim();
    return val === "turn-end" ? "turn-end" : "turn-start";
  }

  function normalizeUnit(raw) {
    const val = String(raw || "unlimited").toLowerCase().trim();
    if (["rounds", "minutes", "hours", "days", "encounter", "unlimited"].includes(val)) {
      return val;
    }
    return "unlimited";
  }

  /**
   * Вычисляет начальное количество раундов для эффекта (null, если безлимитный или не в раундах/минутах).
   */
  function computeInitialRounds(duration) {
    if (!duration || typeof duration !== "object") return null;
    const unit = normalizeUnit(duration.unit);
    const val = toInt(duration.value, -1);
    if (val <= 0) return null;
    if (unit === "rounds") return val;
    if (unit === "minutes") return val * 10;
    return null;
  }

  /**
   * Возвращает оставшееся количество раундов эффекта (число >= 0) или null для бессрочных/encounter эффектов.
   */
  function getEffectRemainingRounds(effect) {
    if (!effect || effect.type !== "effect") return null;
    if (effect.remainingRounds !== undefined && effect.remainingRounds !== null) {
      const n = Number(effect.remainingRounds);
      return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : null;
    }
    return computeInitialRounds(effect.system?.duration);
  }

  /**
   * Превращает документ эффекта из компендиума в компактный actor-item для actor.items[].
   */
  function createActorEffectFromDocument(doc, options = {}) {
    const source = doc && typeof doc === "object" ? doc : {};
    const rawSys = source.system && typeof source.system === "object"
      ? JSON.parse(JSON.stringify(source.system))
      : {};

    const description =
      (typeof rawSys.description === "object" ? rawSys.description?.value : rawSys.description) ||
      source.description ||
      "";
    delete rawSys.description;
    delete rawSys.publication;

    const rawDuration = rawSys.duration && typeof rawSys.duration === "object" ? rawSys.duration : {};
    const unit = normalizeUnit(rawDuration.unit);
    const value = toInt(rawDuration.value, unit === "unlimited" ? -1 : 1);
    const expiry = normalizeExpiry(rawDuration.expiry);
    const sustained = Boolean(rawDuration.sustained);

    rawSys.duration = { value, unit, expiry, sustained };
    const remainingRounds = computeInitialRounds(rawSys.duration);

    const id =
      options.id ||
      `effect-${String(source.slug || source.id || source.name || "buff").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}`;

    const traits = Array.isArray(source.traits)
      ? source.traits.join(", ")
      : Array.isArray(rawSys.traits?.value)
        ? rawSys.traits.value.join(", ")
        : String(source.traits || "");

    return {
      id,
      name: String(source.name || "Effect"),
      type: "effect",
      img: source.img || null,
      level: toInt(source.level ?? rawSys.level?.value, 1),
      slug: source.slug || rawSys.slug || null,
      traits,
      description: String(description).slice(0, 4000),
      remainingRounds,
      system: rawSys
    };
  }

  /**
   * Тикает длительность всех активных эффектов актёра на границе хода ("turn-start" или "turn-end").
   * Эффекты с remainingRounds <= 0 удаляются и возвращаются в expiredEffects.
   */
  function tickActorEffects({ actor, timing = "turn-start" }) {
    const items = Array.isArray(actor?.items) ? actor.items : [];
    const targetTiming = normalizeExpiry(timing);

    let changed = false;
    const updatedItems = [];
    const expiredEffects = [];
    const tickedEffects = [];

    for (const item of items) {
      if (!item || item.type !== "effect") {
        updatedItems.push(item);
        continue;
      }

      const expiry = normalizeExpiry(item.system?.duration?.expiry);
      const remaining = getEffectRemainingRounds(item);

      if (remaining === null || expiry !== targetTiming) {
        updatedItems.push(item);
        continue;
      }

      changed = true;
      const nextRemaining = remaining - 1;

      if (nextRemaining <= 0) {
        expiredEffects.push({
          id: item.id,
          name: item.name,
          img: item.img || null
        });
      } else {
        const nextItem = {
          ...item,
          remainingRounds: nextRemaining
        };
        updatedItems.push(nextItem);
        tickedEffects.push({
          id: item.id,
          name: item.name,
          previousRounds: remaining,
          remainingRounds: nextRemaining
        });
      }
    }

    return {
      changed,
      updatedItems,
      expiredEffects,
      tickedEffects
    };
  }

  return {
    computeInitialRounds,
    getEffectRemainingRounds,
    createActorEffectFromDocument,
    tickActorEffects
  };
});
