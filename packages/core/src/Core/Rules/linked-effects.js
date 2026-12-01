(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PF2ELinkedEffects = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  /**
   * Возвращает спецификацию авто-эффекта для базового действия и степени успеха.
   * target: "target" (на цель T) | "self" (на самого актёра).
   */
  function resolveBasicActionAutomation({ actionId, outcomeKey }) {
    const id = String(actionId || "").replace(/-agile$/, "");
    const outcome = String(outcomeKey || "");

    if (id === "grapple") {
      if (outcome === "critSuccess") {
        return {
          target: "target",
          slug: "effect-bam-restrained",
          nameRu: "Схвачен (Захват)",
          nameEn: "Restrained (Grapple)",
          duration: { value: 1, unit: "rounds", expiry: "turn-end" },
          conditions: [
            { value: "restrained" },
            { value: "off-guard" },
            { value: "immobilized" }
          ],
          rules: []
        };
      }
      if (outcome === "success") {
        return {
          target: "target",
          slug: "effect-bam-grabbed",
          nameRu: "Захвачен (Захват)",
          nameEn: "Grabbed (Grapple)",
          duration: { value: 1, unit: "rounds", expiry: "turn-end" },
          conditions: [
            { value: "grabbed" },
            { value: "off-guard" },
            { value: "immobilized" }
          ],
          rules: []
        };
      }
      return null;
    }

    if (id === "trip") {
      if (outcome === "critSuccess" || outcome === "success") {
        return {
          target: "target",
          slug: "effect-bam-prone",
          nameRu: "Опрокинут",
          nameEn: "Tripped (Prone)",
          duration: { value: -1, unit: "unlimited", expiry: "turn-start" },
          conditions: [{ value: "prone" }, { value: "off-guard" }],
          rules: []
        };
      }
      if (outcome === "critFailure") {
        return {
          target: "self",
          slug: "effect-bam-trip-critfail",
          nameRu: "Опрокидывание (Крит. провал)",
          nameEn: "Trip (Critical Failure)",
          duration: { value: -1, unit: "unlimited", expiry: "turn-start" },
          conditions: [{ value: "prone" }, { value: "off-guard" }],
          rules: []
        };
      }
      return null;
    }

    if (id === "shove") {
      if (outcome === "critFailure") {
        return {
          target: "self",
          slug: "effect-bam-shove-critfail",
          nameRu: "Толчок (Крит. провал)",
          nameEn: "Shove (Critical Failure)",
          duration: { value: -1, unit: "unlimited", expiry: "turn-start" },
          conditions: [{ value: "prone" }, { value: "off-guard" }],
          rules: []
        };
      }
      return null;
    }

    if (id === "disarm") {
      if (outcome === "success") {
        return {
          target: "target",
          slug: "effect-bam-disarm-weakened",
          nameRu: "Ослабленный хват (Разоружение)",
          nameEn: "Weakened Grip (Disarm)",
          duration: { value: -1, unit: "unlimited", expiry: "turn-start" },
          conditions: [],
          rules: [
            { key: "FlatModifier", selector: "strike-attack-roll", type: "circumstance", value: -2, label: "Disarm (-2)" }
          ]
        };
      }
      if (outcome === "critFailure") {
        return {
          target: "self",
          slug: "effect-bam-disarm-critfail",
          nameRu: "Разоружение (Крит. провал)",
          nameEn: "Disarm (Critical Failure)",
          duration: { value: 1, unit: "rounds", expiry: "turn-start" },
          conditions: [{ value: "off-guard" }],
          rules: []
        };
      }
      return null;
    }

    if (id === "reposition") {
      if (outcome === "critFailure") {
        return {
          target: "self",
          slug: "effect-bam-reposition-critfail",
          nameRu: "Перестановка (Крит. провал)",
          nameEn: "Reposition (Critical Failure)",
          duration: { value: 1, unit: "rounds", expiry: "turn-start" },
          conditions: [{ value: "off-guard" }],
          rules: []
        };
      }
      return null;
    }

    if (id === "demoralize") {
      if (outcome === "critSuccess") {
        return {
          target: "target",
          slug: "effect-bam-demoralize-2",
          nameRu: "Деморализован (Испуг 2)",
          nameEn: "Demoralized (Frightened 2)",
          duration: { value: -1, unit: "unlimited", expiry: "turn-end" },
          conditions: [{ value: "frightened", stage: 2 }],
          rules: []
        };
      }
      if (outcome === "success") {
        return {
          target: "target",
          slug: "effect-bam-demoralize-1",
          nameRu: "Деморализован (Испуг 1)",
          nameEn: "Demoralized (Frightened 1)",
          duration: { value: -1, unit: "unlimited", expiry: "turn-end" },
          conditions: [{ value: "frightened", stage: 1 }],
          rules: []
        };
      }
      return null;
    }

    if (id === "feint") {
      if (outcome === "critSuccess" || outcome === "success") {
        return {
          target: "target",
          slug: "effect-bam-feint",
          nameRu: "Финт (Врасплох)",
          nameEn: "Feint (Off-Guard)",
          duration: { value: 1, unit: "rounds", expiry: "turn-end" },
          conditions: [{ value: "off-guard" }],
          rules: []
        };
      }
      if (outcome === "critFailure") {
        return {
          target: "self",
          slug: "effect-bam-feint-critfail",
          nameRu: "Финт (Крит. провал)",
          nameEn: "Feint (Critical Failure)",
          duration: { value: 1, unit: "rounds", expiry: "turn-end" },
          conditions: [{ value: "off-guard" }],
          rules: []
        };
      }
      return null;
    }

    if (id === "hide" || id.startsWith("create-diversion")) {
      if (outcome === "critSuccess" || outcome === "success") {
        return {
          target: "self",
          slug: "effect-bam-hidden",
          nameRu: "Скрыт",
          nameEn: "Hidden",
          duration: { value: 1, unit: "rounds", expiry: "turn-end" },
          conditions: [{ value: "hidden" }],
          rules: []
        };
      }
      return null;
    }

    if (id === "take-cover" && outcome === "summary") {
      return {
        target: "self",
        slug: "effect-bam-take-cover",
        nameRu: "Укрытие (+2 КБ)",
        nameEn: "Take Cover (+2 AC)",
        duration: { value: -1, unit: "unlimited", expiry: "turn-start" },
        conditions: [],
        rules: [
          { key: "FlatModifier", selector: "ac", type: "circumstance", value: 2, label: "Take Cover" }
        ]
      };
    }

    if (id === "drop-prone" && outcome === "summary") {
      return {
        target: "self",
        slug: "effect-bam-drop-prone",
        nameRu: "Упал ничком",
        nameEn: "Dropped Prone",
        duration: { value: -1, unit: "unlimited", expiry: "turn-start" },
        conditions: [{ value: "prone" }, { value: "off-guard" }],
        rules: []
      };
    }

    return null;
  }

  /**
   * Накладывает родительский BAM-эффект и все его дочерние состояния (с grantedByEffectId) на актёра.
   * Если эффект с таким же slug уже висит на актёре — предварительно обновляет/заменяет его без дублей.
   */
  function applyLinkedEffectToActor(actor, spec, options = {}) {
    if (!actor || !spec) return { actor, effectId: null, appliedConditions: [] };

    const lang = options.lang === "en" ? "en" : "ru";
    const effectId =
      options.id ||
      `bam-${spec.slug}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    let items = Array.isArray(actor.items) ? actor.items.slice() : [];
    let conditions = Array.isArray(actor.system?.conditions) ? actor.system.conditions.slice() : [];

    // Снимаем предыдущий эффект с тем же slug и его связанные состояния
    const prevSame = items.filter((i) => i && i.type === "effect" && i.slug === spec.slug);
    for (const prev of prevSame) {
      items = items.filter((i) => i.id !== prev.id);
      conditions = conditions.filter((c) => c?.grantedByEffectId !== prev.id);
    }

    const parentEffect = {
      id: effectId,
      name: lang === "en" ? spec.nameEn : spec.nameRu,
      type: "effect",
      slug: spec.slug,
      bamLinkedEffect: true,
      remainingRounds: spec.duration?.unit === "rounds" && spec.duration.value > 0 ? spec.duration.value : null,
      system: {
        duration: spec.duration || { value: -1, unit: "unlimited", expiry: "turn-start" },
        rules: Array.isArray(spec.rules) ? spec.rules : []
      }
    };

    items.push(parentEffect);

    const appliedConditions = [];
    for (const cond of Array.isArray(spec.conditions) ? spec.conditions : []) {
      const entry = {
        value: cond.value,
        ...(cond.stage != null ? { stage: cond.stage } : {}),
        grantedByEffectId: effectId
      };
      conditions.push(entry);
      appliedConditions.push(entry);
    }

    const nextActor = {
      ...actor,
      items,
      system: {
        ...(actor.system || {}),
        conditions
      }
    };

    return { actor: nextActor, effectId, parentEffect, appliedConditions };
  }

  /**
   * Удаляет родительский эффект из actor.items и каскадно снимает все привязанные к нему состояния (grantedByEffectId).
   */
  function removeLinkedEffectFromActor(actor, effectId) {
    if (!actor || !effectId) return { actor, removed: false, removedConditionsCount: 0 };

    const prevItems = Array.isArray(actor.items) ? actor.items : [];
    const prevConditions = Array.isArray(actor.system?.conditions) ? actor.system.conditions : [];

    const nextItems = prevItems.filter((i) => i?.id !== effectId);
    const nextConditions = prevConditions.filter((c) => c?.grantedByEffectId !== effectId);

    const removed = nextItems.length !== prevItems.length || nextConditions.length !== prevConditions.length;
    const removedConditionsCount = prevConditions.length - nextConditions.length;

    return {
      actor: {
        ...actor,
        items: nextItems,
        system: {
          ...(actor.system || {}),
          conditions: nextConditions
        }
      },
      removed,
      removedConditionsCount
    };
  }

  return {
    resolveBasicActionAutomation,
    applyLinkedEffectToActor,
    removeLinkedEffectFromActor
  };
});
