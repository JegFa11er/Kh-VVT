/**
 * PF2E REMASTERED — TACTICAL POSITION (HEADLESS CORE)
 *
 * Step 7.3: automatic Flanking and Cover evaluation on the square grid.
 *
 * This module is pure geometry over token snapshots:
 *   - Flanking: the attacker and one ally able to attack the target must sit
 *     on opposite sides (or opposite corners) of the target's footprint, and
 *     both must be within their own melee reach.
 *   - Cover: the line between the two footprint centres is tested against
 *     walls/closed doors (Standard +2 by default, Lesser +1 / Greater +4 when
 *     the wall record says so) and against intervening able creatures
 *     (Lesser +1). Rays follow a strict block-any policy: touching a wall
 *     corner or endpoint counts as blocked, an open door lets the ray through.
 *
 * The result is advisory data for the attack pipeline. It never mutates the
 * tokens and never spends an action or changes MAP by itself: a Strike that is
 * resolved with this context still pays its normal action and MAP cost.
 *
 * Grid units:
 *   - tokens use integer cell coordinates (`gridX` / `gridY`) or pixels
 *     (`x` / `y`) divided by `gridSize`;
 *   - wall endpoints use pixels (`x1` / `y1` / `x2` / `y2`) divided by
 *     `gridSize`.
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.Core = root.PF2e.Core || {};
    root.PF2e.Core.Rules = root.PF2e.Core.Rules || {};
    root.PF2e.Core.Rules.TacticalPosition = factory();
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

  const INCAPACITATED_CONDITIONS = new Set([
    "unconscious",
    "paralyzed",
    "petrified",
    "stunned",
    "dead",
  ]);

  function getTokenGridBox(token, gridSize = 100) {
    const safeGrid = Number(gridSize) > 0 ? Number(gridSize) : 100;
    const sizeKey = String(
      token?.size || token?.actor?.system?.traits?.size?.value || "med",
    ).toLowerCase();
    const squares = Number(token?.widthSquares) || SIZE_TO_SQUARES[sizeKey] || 1;
    const x =
      token?.gridX != null
        ? Number(token.gridX)
        : (Number(token?.x) || 0) / safeGrid;
    const y =
      token?.gridY != null
        ? Number(token.gridY)
        : (Number(token?.y) || 0) / safeGrid;
    return { x, y, w: squares, h: squares };
  }

  function getBoxCenter(box) {
    return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  }

  /**
   * Дистанция в футах между двумя токенами по правилам сетки PF2e (5-10-5).
   */
  function measureGridDistanceFeet(boxA, boxB) {
    const dx = Math.max(0, boxA.x - (boxB.x + boxB.w), boxB.x - (boxA.x + boxA.w));
    const dy = Math.max(0, boxA.y - (boxB.y + boxB.h), boxB.y - (boxA.y + boxA.h));
    const diag = Math.min(dx, dy);
    const straight = Math.max(dx, dy) - diag;
    const squares = straight + diag + Math.floor(diag / 2);
    return squares * 5;
  }

  function conditionSlugs(condition) {
    if (typeof condition === "string") {
      return [condition.toLowerCase()];
    }
    if (!condition || typeof condition !== "object") {
      return [];
    }
    const values = [];
    for (const key of ["slug", "name", "value", "id"]) {
      if (typeof condition[key] === "string") {
        values.push(condition[key].toLowerCase());
      }
    }
    return values;
  }

  function hasIncapacitatingCondition(token) {
    const hp = token?.actor?.system?.attributes?.hp?.value;
    if (hp != null && Number(hp) <= 0) return true;
    const conds = token?.actor?.system?.conditions;
    if (Array.isArray(conds)) {
      return conds.some((c) =>
        conditionSlugs(c).some((slug) =>
          INCAPACITATED_CONDITIONS.has(slug),
        ),
      );
    }
    if (conds && typeof conds === "object") {
      return Object.entries(conds).some(
        ([k, v]) => v && INCAPACITATED_CONDITIONS.has(k.toLowerCase()),
      );
    }
    return false;
  }

  function isTokenProne(token) {
    const conds = token?.actor?.system?.conditions;
    if (Array.isArray(conds)) {
      return conds.some((c) => conditionSlugs(c).includes("prone"));
    }
    if (conds && typeof conds === "object") {
      return Boolean(conds.prone);
    }
    return false;
  }

  function lineIntersectsOppositeSides(p1, p2, box) {
    const xMin = box.x;
    const xMax = box.x + box.w;
    const yMin = box.y;
    const yMax = box.y + box.h;
    const eps = 1e-6;

    // Проверка противоположных вертикальных сторон (левая и правая)
    const crossesVertical =
      (p1.x < xMin - eps && p2.x > xMax + eps) ||
      (p2.x < xMin - eps && p1.x > xMax + eps);
    if (crossesVertical) {
      const t1 = (xMin - p1.x) / (p2.x - p1.x);
      const t2 = (xMax - p1.x) / (p2.x - p1.x);
      const yAtMin = p1.y + t1 * (p2.y - p1.y);
      const yAtMax = p1.y + t2 * (p2.y - p1.y);
      if (
        yAtMin >= yMin - eps &&
        yAtMin <= yMax + eps &&
        yAtMax >= yMin - eps &&
        yAtMax <= yMax + eps
      ) {
        return true;
      }
    }

    // Проверка противоположных горизонтальных сторон (верхняя и нижняя)
    const crossesHorizontal =
      (p1.y < yMin - eps && p2.y > yMax + eps) ||
      (p2.y < yMin - eps && p1.y > yMax + eps);
    if (crossesHorizontal) {
      const t1 = (yMin - p1.y) / (p2.y - p1.y);
      const t2 = (yMax - p1.y) / (p2.y - p1.y);
      const xAtMin = p1.x + t1 * (p2.x - p1.x);
      const xAtMax = p1.x + t2 * (p2.x - p1.x);
      if (
        xAtMin >= xMin - eps &&
        xAtMin <= xMax + eps &&
        xAtMax >= xMin - eps &&
        xAtMax <= xMax + eps
      ) {
        return true;
      }
    }

    return false;
  }

  /**
   * Проверяет, фланкируют ли attackerToken и один из союзников targetToken по
   * правилам PF2e Remastered.
   */
  function evaluateFlanking({
    attackerToken,
    targetToken,
    allTokens = [],
    gridSize = 100,
    attackerReachFeet = 5,
  }) {
    if (!attackerToken || !targetToken || attackerToken.id === targetToken.id) {
      return { isFlanked: false, flankingAllyIds: [] };
    }
    if (hasIncapacitatingCondition(attackerToken)) {
      return { isFlanked: false, flankingAllyIds: [] };
    }

    const attackerBox = getTokenGridBox(attackerToken, gridSize);
    const targetBox = getTokenGridBox(targetToken, gridSize);
    if (measureGridDistanceFeet(attackerBox, targetBox) > attackerReachFeet) {
      return { isFlanked: false, flankingAllyIds: [] };
    }

    const attackerCenter = getBoxCenter(attackerBox);
    const attackerDisp =
      attackerToken.disposition ?? attackerToken.actor?.disposition ?? 1;
    const flankingAllyIds = [];

    for (const ally of allTokens) {
      if (!ally || ally.id === attackerToken.id || ally.id === targetToken.id) {
        continue;
      }
      const allyDisp = ally.disposition ?? ally.actor?.disposition ?? 1;
      if (allyDisp !== attackerDisp) continue;
      if (hasIncapacitatingCondition(ally)) continue;

      const allyBox = getTokenGridBox(ally, gridSize);
      const allyReach =
        Number(
          ally.reachFeet ??
            ally.actor?.system?.attributes?.reach?.value ??
            5,
        ) || 5;
      if (measureGridDistanceFeet(allyBox, targetBox) > allyReach) continue;

      const allyCenter = getBoxCenter(allyBox);
      if (lineIntersectsOppositeSides(attackerCenter, allyCenter, targetBox)) {
        flankingAllyIds.push(ally.id);
      }
    }

    return {
      isFlanked: flankingAllyIds.length > 0,
      flankingAllyIds,
    };
  }

  function segmentsIntersect(a1, a2, b1, b2) {
    const eps = 1e-6;
    const ccw = (p1, p2, p3) =>
      (p3.y - p1.y) * (p2.x - p1.x) - (p2.y - p1.y) * (p3.x - p1.x);
    const d1 = ccw(a1, a2, b1);
    const d2 = ccw(a1, a2, b2);
    const d3 = ccw(b1, b2, a1);
    const d4 = ccw(b1, b2, a2);

    if (
      ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) &&
      ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))
    ) {
      return true;
    }

    const onSegment = (p, q, r) =>
      q.x <= Math.max(p.x, r.x) + eps &&
      q.x >= Math.min(p.x, r.x) - eps &&
      q.y <= Math.max(p.y, r.y) + eps &&
      q.y >= Math.min(p.y, r.y) - eps;

    if (Math.abs(d1) <= eps && onSegment(a1, b1, a2)) return true;
    if (Math.abs(d2) <= eps && onSegment(a1, b2, a2)) return true;
    if (Math.abs(d3) <= eps && onSegment(b1, a1, b2)) return true;
    if (Math.abs(d4) <= eps && onSegment(b1, a2, b2)) return true;
    return false;
  }

  function segmentIntersectsBox(p1, p2, box) {
    const xMin = box.x;
    const xMax = box.x + box.w;
    const yMin = box.y;
    const yMax = box.y + box.h;

    if (p1.x >= xMin && p1.x <= xMax && p1.y >= yMin && p1.y <= yMax) {
      return true;
    }
    if (p2.x >= xMin && p2.x <= xMax && p2.y >= yMin && p2.y <= yMax) {
      return true;
    }

    const tl = { x: xMin, y: yMin };
    const tr = { x: xMax, y: yMin };
    const br = { x: xMax, y: yMax };
    const bl = { x: xMin, y: yMax };

    return (
      segmentsIntersect(p1, p2, tl, tr) ||
      segmentsIntersect(p1, p2, tr, br) ||
      segmentsIntersect(p1, p2, br, bl) ||
      segmentsIntersect(p1, p2, bl, tl)
    );
  }

  /**
   * Cover metadata for a door-like wall. The serialized client scene uses
   * `type: "door"` + `open`, while imported Foundry scenes expose `door`/`ds`;
   * both shapes describe the same physical barrier.
   */
  function isDoorWall(wall) {
    return (
      Number(wall.door) > 0 ||
      Boolean(wall.isDoor) ||
      String(wall.type || "").toLowerCase() === "door" ||
      String(wall.type || "").toLowerCase() === "secret"
    );
  }

  function isOpenDoorWall(wall) {
    return (
      Number(wall.ds) === 1 ||
      Boolean(wall.open) ||
      Boolean(wall.isOpen)
    );
  }

  /**
   * Рассчитывает степень укрытия цели от атакующего
   * (None 0 / Lesser +1 / Standard +2 / Greater +4).
   */
  function calculateCover({
    attackerToken,
    targetToken,
    allTokens = [],
    walls = [],
    gridSize = 100,
  }) {
    if (!attackerToken || !targetToken || attackerToken.id === targetToken.id) {
      return { level: "none", acBonus: 0, source: "none" };
    }

    const safeGrid = Number(gridSize) > 0 ? Number(gridSize) : 100;
    const p1 = getBoxCenter(getTokenGridBox(attackerToken, safeGrid));
    const p2 = getBoxCenter(getTokenGridBox(targetToken, safeGrid));

    let bestBonus = 0;
    let level = "none";
    let source = "none";

    // 1. Проверка стен (закрытые двери блокируют как стены; открытые — пропускают)
    for (const wall of walls) {
      if (!wall) continue;
      const isDoor = isDoorWall(wall);
      const isOpen = isOpenDoorWall(wall);
      if (isDoor && isOpen) continue;

      const w1 = {
        x: (Number(wall.x1) || 0) / safeGrid,
        y: (Number(wall.y1) || 0) / safeGrid,
      };
      const w2 = {
        x: (Number(wall.x2) || 0) / safeGrid,
        y: (Number(wall.y2) || 0) / safeGrid,
      };

      if (segmentsIntersect(p1, p2, w1, w2)) {
        const wallCover = String(wall.cover || "standard").toLowerCase();
        const bonus =
          wallCover === "greater" ? 4 : wallCover === "lesser" ? 1 : 2;
        if (bonus > bestBonus) {
          bestBonus = bonus;
          level = bonus === 4 ? "greater" : bonus === 1 ? "lesser" : "standard";
          source = "wall";
        }
      }
    }

    // 2. Проверка промежуточных существ на линии огня (Lesser Cover +1)
    if (bestBonus < 1) {
      for (const other of allTokens) {
        if (
          !other ||
          other.id === attackerToken.id ||
          other.id === targetToken.id
        ) {
          continue;
        }
        if (hasIncapacitatingCondition(other) || isTokenProne(other)) continue;

        const otherBox = getTokenGridBox(other, safeGrid);
        if (segmentIntersectsBox(p1, p2, otherBox)) {
          bestBonus = 1;
          level = "lesser";
          source = "creature";
          break;
        }
      }
    }

    return { level, acBonus: bestBonus, source };
  }

  return Object.freeze({
    SIZE_TO_SQUARES: SIZE_TO_SQUARES,
    getTokenGridBox: getTokenGridBox,
    getBoxCenter: getBoxCenter,
    measureGridDistanceFeet: measureGridDistanceFeet,
    evaluateFlanking: evaluateFlanking,
    calculateCover: calculateCover,
  });
});
