/**
 * PF2E REMASTERED — TOKEN VISION (HEADLESS CORE)
 *
 * Step 8.1: per-token line of sight, senses and scene illumination.
 *
 * This module owns the rules half of the interactive fog of war:
 *   - `extractActorSenses` normalizes PF2e Remastered senses (darkvision,
 *     low-light vision) and the blinded condition into a small contract;
 *   - `computeVisibilityPolygon` raycasts a sight polygon from one token,
 *     honouring the strict block-any wall policy, open doors and the terrain
 *     wall exception (one terrain wall is see-through, the second one stops
 *     the ray);
 *   - `evaluatePointIllumination` resolves bright / dim / darkness at a world
 *     point from the scene darkness scale and line-of-sight visible lights;
 *   - `checkTokenVisibility` answers whether one observer can see a target
 *     point, including the dim-light concealed flag and the darkness rule
 *     (no darkvision means no sight).
 *
 * The module is pure geometry and rules: no PixiJS, DOM, network or per-frame
 * state. Callers recompute only on discrete events (token drop, door toggle,
 * wall/light change, selection change).
 *
 * Grid units: world pixels. `gridSize` (default 100 px) converts pixels to the
 * PF2e 5-ft square for light radii.
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.Core = root.PF2e.Core || {};
    root.PF2e.Core.Rules = root.PF2e.Core.Rules || {};
    root.PF2e.Core.Rules.TokenVision = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function normalizeSensesList(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) {
      return raw.map((s) => ({
        type: String(s?.type || s?.slug || s?.label || s || "").toLowerCase().trim(),
        acuity: String(s?.acuity || "precise").toLowerCase(),
        range: s?.range != null ? Number(s.range) : Infinity
      }));
    }
    if (typeof raw === "object") {
      return Object.entries(raw)
        .filter(([, v]) => Boolean(v))
        .map(([k, v]) => ({
          type: String(k).toLowerCase().trim(),
          acuity: typeof v === "object" ? String(v.acuity || "precise").toLowerCase() : "precise",
          range: typeof v === "object" && v.range != null ? Number(v.range) : Infinity
        }));
    }
    return [];
  }

  function isActorBlinded(actor) {
    const conds = actor?.system?.conditions;
    if (Array.isArray(conds)) {
      return conds.some((c) => String(c.slug || c.id || c.name || "").toLowerCase() === "blinded");
    }
    if (conds && typeof conds === "object") {
      return Boolean(conds.blinded);
    }
    if (Array.isArray(actor?.items)) {
      return actor.items.some(
        (it) => it?.type === "condition" && String(it.system?.slug || it.slug || it.name || "").toLowerCase() === "blinded"
      );
    }
    return false;
  }

  /**
   * Извлекает зрительные чувства актёра по схеме PF2e Remastered (darkvision, low-light-vision, blinded).
   */
  function extractActorSenses(actor) {
    if (!actor) {
      return { hasDarkvision: false, hasLowLightVision: false, isBlinded: false, sightRangeFeet: Infinity };
    }

    const isBlinded = isActorBlinded(actor);
    if (isBlinded) {
      return { hasDarkvision: false, hasLowLightVision: false, isBlinded: true, sightRangeFeet: 0 };
    }

    const perceptionSenses = normalizeSensesList(actor.system?.perception?.senses);
    const traitSenses = normalizeSensesList(actor.system?.traits?.senses);
    const allSenses = [...perceptionSenses, ...traitSenses];

    let hasDarkvision = false;
    let hasLowLightVision = false;

    for (const s of allSenses) {
      if (s.type.includes("darkvision")) {
        hasDarkvision = true;
        // В PF2e Remastered darkvision включает преимущества low-light-vision в тусклом свете
        hasLowLightVision = true;
      } else if (s.type.includes("low-light") || s.type.includes("lowlight")) {
        hasLowLightVision = true;
      }
    }

    return {
      hasDarkvision,
      hasLowLightVision,
      isBlinded: false,
      sightRangeFeet: Infinity
    };
  }

  function isWallOpaque(wall) {
    if (!wall) return false;
    // Client wall records mark sight blockers by `type`; invisible walls are
    // movement-only and never take part in the sight simulation.
    if (String(wall.type || "").toLowerCase() === "invisible") return false;
    const senseMode = String(wall.sight || wall.sense || "normal").toLowerCase();
    if (senseMode === "none") return false;
    const isDoor = Number(wall.door) > 0 || wall.type === "door" || wall.type === "secret" || Boolean(wall.isDoor);
    const isOpen = Number(wall.ds) === 1 || Boolean(wall.open);
    if (isDoor && isOpen) return false;
    return true;
  }

  function isTerrainWall(wall) {
    return String(wall?.type || wall?.sight || "").toLowerCase() === "terrain";
  }

  function raySegmentIntersection(origin, dir, a, b) {
    const v1x = origin.x - a.x;
    const v1y = origin.y - a.y;
    const v2x = b.x - a.x;
    const v2y = b.y - a.y;
    const v3x = -dir.y;
    const v3y = dir.x;

    const dot = v2x * v3x + v2y * v3y;
    if (Math.abs(dot) < 1e-9) return null;

    const t1 = (v2x * v1y - v2y * v1x) / dot;
    const t2 = (v1x * v3x + v1y * v3y) / dot;

    if (t1 >= 0 && t2 >= -1e-6 && t2 <= 1 + 1e-6) {
      return {
        x: origin.x + dir.x * t1,
        y: origin.y + dir.y * t1,
        distance: t1
      };
    }
    return null;
  }

  /**
   * Строит 2D-полигон видимости (Raycasting) из точки origin с учётом стен, дверей, terrain-стен и радиуса обзора.
   */
  function computeVisibilityPolygon({ origin, walls = [], maxRangePx = 3000 }) {
    const safeRange = Math.max(10, Number(maxRangePx) || 3000);
    const ox = Number(origin?.x) || 0;
    const oy = Number(origin?.y) || 0;

    const activeWalls = (Array.isArray(walls) ? walls : []).filter(isWallOpaque).map((w) => ({
      a: { x: Number(w.x1) || 0, y: Number(w.y1) || 0 },
      b: { x: Number(w.x2) || 0, y: Number(w.y2) || 0 },
      terrain: isTerrainWall(w)
    }));

    // Ограничивающий прямоугольник дальности обзора
    const minX = ox - safeRange;
    const maxX = ox + safeRange;
    const minY = oy - safeRange;
    const maxY = oy + safeRange;

    const bounds = [
      { a: { x: minX, y: minY }, b: { x: maxX, y: minY }, terrain: false },
      { a: { x: maxX, y: minY }, b: { x: maxX, y: maxY }, terrain: false },
      { a: { x: maxX, y: maxY }, b: { x: minX, y: maxY }, terrain: false },
      { a: { x: minX, y: maxY }, b: { x: minX, y: minY }, terrain: false }
    ];

    const allSegments = [...activeWalls, ...bounds];
    const angles = [];
    const eps = 1e-5;

    for (const seg of allSegments) {
      for (const pt of [seg.a, seg.b]) {
        const baseAngle = Math.atan2(pt.y - oy, pt.x - ox);
        angles.push(baseAngle - eps, baseAngle, baseAngle + eps);
      }
    }

    // Corner/endpoint rays alone leave an open field without a closed polygon.
    // A uniform angular sweep closes the circle between shadow-caster corners.
    const arcSamples = 180;
    for (let index = 0; index < arcSamples; index += 1) {
      angles.push((index / arcSamples) * Math.PI * 2);
    }

    angles.sort((a, b) => a - b);
    const polygon = [];

    for (const angle of angles) {
      const dir = { x: Math.cos(angle), y: Math.sin(angle) };
      const hits = [];

      for (const seg of allSegments) {
        const hit = raySegmentIntersection({ x: ox, y: oy }, dir, seg.a, seg.b);
        if (hit && hit.distance <= safeRange + 1) {
          hits.push({ ...hit, terrain: seg.terrain });
        }
      }

      if (hits.length === 0) {
        polygon.push({ x: ox + dir.x * safeRange, y: oy + dir.y * safeRange });
        continue;
      }
      hits.sort((a, b) => a.distance - b.distance);

      let chosenHit = hits[hits.length - 1];
      let terrainCount = 0;
      for (const h of hits) {
        if (!h.terrain) {
          chosenHit = h;
          break;
        }
        terrainCount += 1;
        if (terrainCount >= 2) {
          chosenHit = h;
          break;
        }
      }

      polygon.push({ x: chosenHit.x, y: chosenHit.y });
    }

    return polygon;
  }

  function hasClearLineOfSight(p1, p2, walls = []) {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-6) return true;
    const dir = { x: dx / dist, y: dy / dist };

    let terrainHits = 0;
    for (const w of walls) {
      if (!isWallOpaque(w)) continue;
      const hit = raySegmentIntersection(p1, dir, { x: Number(w.x1) || 0, y: Number(w.y1) || 0 }, { x: Number(w.x2) || 0, y: Number(w.y2) || 0 });
      if (hit && hit.distance < dist - 1e-3) {
        if (isTerrainWall(w)) {
          terrainHits += 1;
          if (terrainHits >= 2) return false;
        } else {
          return false;
        }
      }
    }
    return true;
  }

  /**
   * Определяет уровень освещённости точки (bright | dim | darkness) по глобальной темноте сцены и источникам света.
   */
  function evaluatePointIllumination({ point, lights = [], walls = [], darknessLevel = 0, gridSize = 100 }) {
    const safeGrid = Number(gridSize) > 0 ? Number(gridSize) : 100;
    let level = Number(darknessLevel) >= 0.75 ? "darkness" : Number(darknessLevel) >= 0.25 ? "dim" : "bright";

    if (level === "bright" || !Array.isArray(lights)) return level;

    for (const light of lights) {
      if (!light || light.hidden) continue;
      const lx = Number(light.x) || 0;
      const ly = Number(light.y) || 0;
      const distFeet = (Math.hypot(point.x - lx, point.y - ly) / safeGrid) * 5;
      const brightFeet = Number(light.brightRadius ?? light.bright ?? 0) || 0;
      const dimFeet = Math.max(brightFeet, Number(light.dimRadius ?? light.dim ?? 0) || 0);

      if (distFeet > dimFeet) continue;
      if (!hasClearLineOfSight({ x: lx, y: ly }, point, walls)) continue;

      if (distFeet <= brightFeet) return "bright";
      if (distFeet <= dimFeet && level === "darkness") level = "dim";
    }

    return level;
  }

  /**
   * Проверяет видимость точки targetPoint для наблюдателя observerToken по правилам PF2e Remastered.
   * Возвращает { visible: boolean, concealedByDimLight: boolean, illumination: string }.
   */
  function checkTokenVisibility({
    observerToken,
    targetPoint,
    walls = [],
    lights = [],
    darknessLevel = 0,
    gridSize = 100
  }) {
    const senses = extractActorSenses(observerToken?.actor);
    if (senses.isBlinded) {
      return { visible: false, concealedByDimLight: false, illumination: "blinded" };
    }

    const safeGrid = Number(gridSize) > 0 ? Number(gridSize) : 100;
    const obsCenter = {
      x: Number(observerToken?.centerX ?? observerToken?.x ?? 0),
      y: Number(observerToken?.centerY ?? observerToken?.y ?? 0)
    };

    if (!hasClearLineOfSight(obsCenter, targetPoint, walls)) {
      return { visible: false, concealedByDimLight: false, illumination: "blocked" };
    }

    const illumination = evaluatePointIllumination({ point: targetPoint, lights, walls, darknessLevel, gridSize: safeGrid });

    if (illumination === "bright") {
      return { visible: true, concealedByDimLight: false, illumination };
    }

    if (illumination === "dim") {
      return {
        visible: true,
        concealedByDimLight: !senses.hasLowLightVision,
        illumination
      };
    }

    // illumination === "darkness"
    return {
      visible: senses.hasDarkvision,
      concealedByDimLight: false,
      illumination
    };
  }

  return Object.freeze({
    extractActorSenses: extractActorSenses,
    computeVisibilityPolygon: computeVisibilityPolygon,
    evaluatePointIllumination: evaluatePointIllumination,
    checkTokenVisibility: checkTokenVisibility
  });
});
