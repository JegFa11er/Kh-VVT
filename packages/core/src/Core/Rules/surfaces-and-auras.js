/**
 * PF2E REMASTERED — SURFACES & AURAS (HEADLESS CORE)
 *
 * Step 7.4: live terrain/effect surfaces and the RuleElement `Aura` engine.
 *
 * This module is pure grid geometry plus the PF2e aura contract:
 *   - Ground surfaces (`difficult`, `greater`, `hazardous`) only affect tokens
 *     whose elevation is 0 or below. A flying token (elevation > 0) ignores
 *     every ground surface.
 *   - Path cost uses the PF2e 5-10-5 diagonal rule. `difficult` adds +5 ft and
 *     `greater` adds +10 ft per entered cell; overlapping zones never stack
 *     above the strongest terrain type.
 *   - Auras are projected from the source's footprint edge (not its centre).
 *     `radius` is measured in feet, dispositions decide `allies` / `enemies`,
 *     and `includesSelf` gates the source token itself.
 *
 * Everything here is discrete and deterministic: callers evaluate a movement
 * path when a step completes, a turn changes, or actor effects change. No
 * per-frame ticker work belongs in this module.
 *
 * Grid units:
 *   - tokens use integer cell coordinates (`gridX` / `gridY`) or pixels
 *     (`x` / `y`) divided by `gridSize`.
 *   - surfaces store integer `gridX/gridY/width/height` cells.
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.Core = root.PF2e.Core || {};
    root.PF2e.Core.Rules = root.PF2e.Core.Rules || {};
    root.PF2e.Core.Rules.SurfacesAndAuras = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SIZE_TO_SQUARES = {
    tiny: 1,
    sm: 1,
    small: 1,
    med: 1,
    medium: 1,
    md: 1,
    lg: 2,
    large: 2,
    huge: 3,
    grg: 4,
    gargantuan: 4,
  };

  function getBox(token, gridSize = 100) {
    const safeGrid = Number(gridSize) > 0 ? Number(gridSize) : 100;
    const sizeKey = String(
      token?.size || token?.actor?.system?.traits?.size?.value || "med",
    ).toLowerCase();
    const squares = Number(token?.widthSquares) || SIZE_TO_SQUARES[sizeKey] || 1;
    const x =
      token?.gridX != null
        ? Number(token.gridX)
        : Math.round((Number(token?.x) || 0) / safeGrid);
    const y =
      token?.gridY != null
        ? Number(token.gridY)
        : Math.round((Number(token?.y) || 0) / safeGrid);
    return { x, y, w: squares, h: squares };
  }

  function measureEdgeDistanceFeet(boxA, boxB) {
    const dx = Math.max(0, boxA.x - (boxB.x + boxB.w), boxB.x - (boxA.x + boxA.w));
    const dy = Math.max(0, boxA.y - (boxB.y + boxB.h), boxB.y - (boxA.y + boxA.h));
    const diag = Math.min(dx, dy);
    const straight = Math.max(dx, dy) - diag;
    return (straight + diag + Math.floor(diag / 2)) * 5;
  }

  function boxOverlapsSurface(box, surface) {
    if (!surface) return false;
    const sx = Number(surface.gridX) || 0;
    const sy = Number(surface.gridY) || 0;
    const sw = Math.max(1, Number(surface.width) || 1);
    const sh = Math.max(1, Number(surface.height) || 1);
    return box.x < sx + sw && box.x + box.w > sx && box.y < sy + sh && box.y + box.h > sy;
  }

  /**
   * Возвращает поверхности под токеном с учётом его размера и высоты полёта
   * (elevation).
   */
  function getSurfacesUnderToken({ token, surfaces = [], gridSize = 100 }) {
    const elevation =
      Number(
        token?.elevation ?? token?.actor?.system?.attributes?.elevation ?? 0,
      ) || 0;
    if (elevation > 0 || !Array.isArray(surfaces) || surfaces.length === 0) {
      return { extraMoveCost: 0, terrainType: "normal", hazardousSurfaces: [] };
    }

    const box = getBox(token, gridSize);
    let extraMoveCost = 0;
    let terrainType = "normal";
    const hazardousSurfaces = [];

    for (const surf of surfaces) {
      if (!boxOverlapsSurface(box, surf)) continue;
      const t = String(surf.type || "").toLowerCase();
      if (t === "greater") {
        if (extraMoveCost < 10) {
          extraMoveCost = 10;
          terrainType = "greater";
        }
      } else if (t === "difficult") {
        if (extraMoveCost < 5) {
          extraMoveCost = 5;
          terrainType = "difficult";
        }
      } else if (t === "hazardous") {
        hazardousSurfaces.push(surf);
      }
    }

    return { extraMoveCost, terrainType, hazardousSurfaces };
  }

  /**
   * Считает полную стоимость пути по клеткам (5-10-5 + difficult/greater) и
   * список срабатываний hazardous terrain.
   *
   * @param {object} params
   * @param {Array<{gridX: number, gridY: number}>} params.steps
   * @param {object[]} params.surfaces
   * @param {number} [params.widthSquares=1]
   * @param {number} [params.elevation=0]
   * @param {number} [params.initialDiagonalCount=0]
   */
  function evaluateMovementPath({
    steps = [],
    surfaces = [],
    widthSquares = 1,
    elevation = 0,
    initialDiagonalCount = 0,
  }) {
    if (!Array.isArray(steps) || steps.length < 2) {
      return {
        totalCostFeet: 0,
        baseCostFeet: 0,
        terrainExtraFeet: 0,
        diagonalCount: initialDiagonalCount,
        hazardTriggers: [],
      };
    }

    let totalCostFeet = 0;
    let baseCostFeet = 0;
    let terrainExtraFeet = 0;
    let diagonalCount = Number(initialDiagonalCount) || 0;
    const hazardTriggers = [];

    for (let i = 1; i < steps.length; i += 1) {
      const prev = steps[i - 1];
      const curr = steps[i];
      const dx = Math.abs(
        (Number(curr.gridX) || 0) - (Number(prev.gridX) || 0),
      );
      const dy = Math.abs(
        (Number(curr.gridY) || 0) - (Number(prev.gridY) || 0),
      );

      let stepBase = 0;
      if (dx === 1 && dy === 1) {
        diagonalCount += 1;
        stepBase = diagonalCount % 2 === 0 ? 10 : 5;
      } else {
        stepBase = Math.max(dx, dy, 1) * 5;
      }

      const { extraMoveCost, hazardousSurfaces } = getSurfacesUnderToken({
        token: {
          gridX: curr.gridX,
          gridY: curr.gridY,
          widthSquares,
          elevation,
        },
        surfaces,
        gridSize: 100,
      });

      baseCostFeet += stepBase;
      terrainExtraFeet += extraMoveCost;
      totalCostFeet += stepBase + extraMoveCost;

      for (const haz of hazardousSurfaces) {
        hazardTriggers.push({
          stepIndex: i,
          gridX: curr.gridX,
          gridY: curr.gridY,
          surfaceId: haz.id,
          damageFormula: haz.damageFormula || "1d6",
          damageType: haz.damageType || "untyped",
        });
      }
    }

    return {
      totalCostFeet,
      baseCostFeet,
      terrainExtraFeet,
      diagonalCount,
      hazardTriggers,
    };
  }

  /**
   * Извлекает активные RuleElement: Aura из предметов и состояний актёра
   * (схема pf2e-reference).
   */
  function extractActorAuras(actor) {
    const auras = [];
    if (!actor || !Array.isArray(actor.items)) return auras;

    for (const item of actor.items) {
      const rules = item?.system?.rules;
      if (!Array.isArray(rules)) continue;
      for (const rule of rules) {
        if (rule?.key !== "Aura") continue;
        const radius = Number(rule.radius ?? 0);
        if (radius <= 0) continue;
        auras.push({
          slug: String(rule.slug || item.slug || item.name || "aura").toLowerCase(),
          label: item.name || rule.slug || "Aura",
          radius,
          traits: Array.isArray(rule.traits) ? rule.traits : [],
          effects: Array.isArray(rule.effects) ? rule.effects : [],
          appearance: rule.appearance || null,
          sourceItemId: item.id || null,
        });
      }
    }
    return auras;
  }

  /**
   * Вычисляет покрытие всех аур на сцене для всех токенов (дискретно, по
   * событию движения/изменения).
   */
  function evaluateSceneAuras({ tokens = [], gridSize = 100 }) {
    const activeAuras = [];
    const membershipsByTokenId = {};

    for (const t of tokens) {
      if (t?.id) membershipsByTokenId[t.id] = [];
    }

    for (const source of tokens) {
      if (!source?.id || !source?.actor) continue;
      const hp = source.actor?.system?.attributes?.hp?.value;
      if (hp != null && Number(hp) <= 0) continue;

      const auras = extractActorAuras(source.actor);
      if (auras.length === 0) continue;

      const sourceBox = getBox(source, gridSize);
      const sourceDisp = source.disposition ?? source.actor?.disposition ?? 1;

      for (const aura of auras) {
        const affectedTokenIds = [];

        for (const target of tokens) {
          if (!target?.id) continue;
          const targetBox = getBox(target, gridSize);
          if (measureEdgeDistanceFeet(sourceBox, targetBox) > aura.radius) {
            continue;
          }

          const targetDisp = target.disposition ?? target.actor?.disposition ?? 1;
          const isSelf = target.id === source.id;
          const isAlly = targetDisp === sourceDisp;

          const effectsList =
            aura.effects.length > 0
              ? aura.effects
              : [
                  {
                    affects: "allies",
                    includesSelf: true,
                    slug: aura.slug,
                    label: aura.label,
                  },
                ];

          let matched = false;
          for (const eff of effectsList) {
            const affects = String(eff.affects || "allies").toLowerCase();
            const includesSelf =
              eff.includesSelf !== undefined
                ? Boolean(eff.includesSelf)
                : affects !== "enemies";

            if (isSelf && !includesSelf) continue;
            if (!isSelf && affects === "allies" && !isAlly) continue;
            if (!isSelf && affects === "enemies" && isAlly) continue;

            matched = true;
            membershipsByTokenId[target.id].push({
              sourceTokenId: source.id,
              sourceName: source.name || source.actor?.name || "Aura",
              auraSlug: aura.slug,
              label: eff.label || aura.label,
              uuid: eff.uuid || null,
              affects,
              traits: aura.traits,
              rules: Array.isArray(eff.rules) ? eff.rules : [],
            });
          }

          if (matched) affectedTokenIds.push(target.id);
        }

        activeAuras.push({
          sourceTokenId: source.id,
          slug: aura.slug,
          label: aura.label,
          radius: aura.radius,
          appearance: aura.appearance,
          affectedTokenIds,
        });
      }
    }

    return { activeAuras, membershipsByTokenId };
  }

  return Object.freeze({
    SIZE_TO_SQUARES: SIZE_TO_SQUARES,
    getBox: getBox,
    measureEdgeDistanceFeet: measureEdgeDistanceFeet,
    boxOverlapsSurface: boxOverlapsSurface,
    getSurfacesUnderToken: getSurfacesUnderToken,
    evaluateMovementPath: evaluateMovementPath,
    extractActorAuras: extractActorAuras,
    evaluateSceneAuras: evaluateSceneAuras,
  });
});
