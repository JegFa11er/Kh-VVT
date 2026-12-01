(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PF2EMeasuredTemplates = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SIZE_TO_SQUARES = {
    tiny: 1,
    sm: 1,
    small: 1,
    med: 1,
    medium: 1,
    lg: 2,
    large: 2,
    huge: 3,
    grg: 4,
    gargantuan: 4
  };

  function getTokenFootprint(token, gridSize = 100) {
    const safeGrid = Number(gridSize) > 0 ? Number(gridSize) : 100;
    const sizeKey = String(token?.size || token?.actor?.system?.traits?.size?.value || "med").toLowerCase();
    const squares = Number(token?.widthSquares) || SIZE_TO_SQUARES[sizeKey] || 1;
    const x = token?.gridX != null ? Number(token.gridX) : Math.floor((Number(token?.x) || 0) / safeGrid);
    const y = token?.gridY != null ? Number(token.gridY) : Math.floor((Number(token?.y) || 0) / safeGrid);
    return { x, y, w: squares, h: squares };
  }

  /**
   * Дистанция в клетках (5-10-5) от пересечения сетки (ix, iy) до клетки (gx, gy) по правилам PF2e Player Core.
   */
  function measureCornerToCellSquares(ix, iy, gx, gy) {
    const dx = gx >= ix ? gx - ix + 1 : ix - gx;
    const dy = gy >= iy ? gy - iy + 1 : iy - gy;
    const diag = Math.min(dx, dy);
    const straight = Math.max(dx, dy) - diag;
    return straight + diag + Math.floor(diag / 2);
  }

  /**
   * Дистанция в клетках (5-10-5) от границ прямоугольника sourceBox до клетки (gx, gy).
   */
  function measureBoxToCellSquares(sourceBox, gx, gy) {
    const dx = Math.max(0, sourceBox.x - gx, gx - (sourceBox.x + sourceBox.w - 1));
    const dy = Math.max(0, sourceBox.y - gy, gy - (sourceBox.y + sourceBox.h - 1));
    const diag = Math.min(dx, dy);
    const straight = Math.max(dx, dy) - diag;
    return straight + diag + Math.floor(diag / 2);
  }

  function normalizeAngleRad(angle) {
    let a = angle;
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function wallBlocksEffect(wall) {
    if (!wall) return false;
    const wType = String(wall.type || "normal").toLowerCase();
    if (wType === "ethereal" || wType === "invisible") return false;
    const isDoor = Number(wall.door) > 0 || wType === "door" || wType === "secret" || Boolean(wall.isDoor);
    const isOpen = Number(wall.ds) === 1 || Boolean(wall.open) || Boolean(wall.isOpen);
    if (isDoor && isOpen) return false;
    return true;
  }

  function segmentsIntersect(a1, a2, b1, b2) {
    const eps = 1e-6;
    const ccw = (p1, p2, p3) => (p3.y - p1.y) * (p2.x - p1.x) - (p2.y - p1.y) * (p3.x - p1.x);
    const d1 = ccw(a1, a2, b1);
    const d2 = ccw(a1, a2, b2);
    const d3 = ccw(b1, b2, a1);
    const d4 = ccw(b1, b2, a2);

    if (((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) && ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))) {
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

  function hasLineOfEffect(originGrid, targetCenterGrid, walls = [], gridSize = 100) {
    if (!Array.isArray(walls) || walls.length === 0) return true;
    const safeGrid = Number(gridSize) > 0 ? Number(gridSize) : 100;
    for (const wall of walls) {
      if (!wallBlocksEffect(wall)) continue;
      const w1 = { x: (Number(wall.x1) || 0) / safeGrid, y: (Number(wall.y1) || 0) / safeGrid };
      const w2 = { x: (Number(wall.x2) || 0) / safeGrid, y: (Number(wall.y2) || 0) / safeGrid };
      if (segmentsIntersect(originGrid, targetCenterGrid, w1, w2)) {
        return false;
      }
    }
    return true;
  }

  function segmentIntersectsUnitSquare(p1, p2, gx, gy) {
    const xMin = gx;
    const xMax = gx + 1;
    const yMin = gy;
    const yMax = gy + 1;
    if (p1.x >= xMin && p1.x <= xMax && p1.y >= yMin && p1.y <= yMax) return true;
    if (p2.x >= xMin && p2.x <= xMax && p2.y >= yMin && p2.y <= yMax) return true;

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
   * Вычисляет список клеток сетки { gridX, gridY }, попадающих в шаблон области PF2e Remastered.
   * @param {object} params
   * @param {"burst"|"emanation"|"cone"|"line"} params.shape - тип шаблона
   * @param {number} params.originX - координата X начала (в единицах клеток: целое для угла сетки, .5 для центра клетки)
   * @param {number} params.originY - координата Y начала (в единицах клеток)
   * @param {number} params.distanceFeet - радиус или длина шаблона в футах (5, 10, 15, 20, 30, 60...)
   * @param {number} [params.directionDeg=0] - направление в градусах для cone и line (0 = вправо, 90 = вниз)
   * @param {number} [params.widthFeet=5] - ширина линии в футах
   * @param {{x:number,y:number,w:number,h:number}} [params.sourceBox] - footprint источника для emanation
   * @param {boolean} [params.includesSelf=false] - включать ли клетки самого источника в emanation
   * @param {object[]} [params.walls=[]] - стены сцены для проверки Line of Effect
   * @param {number} [params.gridSize=100] - размер клетки в пикселях
   * @param {number} [params.columns=100] - ширина сетки в клетках
   * @param {number} [params.rows=100] - высота сетки в клетках
   */
  function computeTemplateCells({
    shape = "burst",
    originX = 0,
    originY = 0,
    distanceFeet = 15,
    directionDeg = 0,
    widthFeet = 5,
    sourceBox = null,
    includesSelf = false,
    walls = [],
    gridSize = 100,
    columns = 100,
    rows = 100
  }) {
    const kind = String(shape || "burst").toLowerCase();
    const squares = Math.max(1, Math.floor((Number(distanceFeet) || 5) / 5));
    const ox = Number(originX) || 0;
    const oy = Number(originY) || 0;
    const dirRad = ((Number(directionDeg) || 0) * Math.PI) / 180;
    const cells = [];

    const pushIfValid = (gx, gy, effectOrigin) => {
      if (gx < 0 || gy < 0 || gx >= columns || gy >= rows) return;
      const center = { x: gx + 0.5, y: gy + 0.5 };
      if (!hasLineOfEffect(effectOrigin, center, walls, gridSize)) return;
      cells.push({ gridX: gx, gridY: gy });
    };

    if (kind === "burst") {
      const ix = Math.round(ox);
      const iy = Math.round(oy);
      const originPt = { x: ix, y: iy };
      for (let gx = ix - squares; gx < ix + squares; gx += 1) {
        for (let gy = iy - squares; gy < iy + squares; gy += 1) {
          if (measureCornerToCellSquares(ix, iy, gx, gy) <= squares) {
            pushIfValid(gx, gy, originPt);
          }
        }
      }
      return cells;
    }

    if (kind === "emanation") {
      const box = sourceBox || { x: Math.floor(ox), y: Math.floor(oy), w: 1, h: 1 };
      const originPt = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
      for (let gx = box.x - squares; gx < box.x + box.w + squares; gx += 1) {
        for (let gy = box.y - squares; gy < box.y + box.h + squares; gy += 1) {
          const insideSelf = gx >= box.x && gx < box.x + box.w && gy >= box.y && gy < box.y + box.h;
          if (insideSelf && !includesSelf) continue;
          if (measureBoxToCellSquares(box, gx, gy) <= squares) {
            pushIfValid(gx, gy, originPt);
          }
        }
      }
      return cells;
    }

    if (kind === "cone") {
      const ix = Math.round(ox);
      const iy = Math.round(oy);
      const originPt = { x: ix, y: iy };
      for (let gx = ix - squares; gx < ix + squares; gx += 1) {
        for (let gy = iy - squares; gy < iy + squares; gy += 1) {
          if (measureCornerToCellSquares(ix, iy, gx, gy) > squares) continue;
          const cellAngle = Math.atan2(gy + 0.5 - iy, gx + 0.5 - ix);
          const diff = Math.abs(normalizeAngleRad(cellAngle - dirRad));
          if (diff <= Math.PI / 4 + 1e-6) {
            pushIfValid(gx, gy, originPt);
          }
        }
      }
      return cells;
    }

    if (kind === "line") {
      const endPt = {
        x: ox + Math.cos(dirRad) * squares,
        y: oy + Math.sin(dirRad) * squares
      };
      const originPt = { x: ox, y: oy };
      const minX = Math.floor(Math.min(ox, endPt.x)) - 1;
      const maxX = Math.ceil(Math.max(ox, endPt.x)) + 1;
      const minY = Math.floor(Math.min(oy, endPt.y)) - 1;
      const maxY = Math.ceil(Math.max(oy, endPt.y)) + 1;

      for (let gx = minX; gx <= maxX; gx += 1) {
        for (let gy = minY; gy <= maxY; gy += 1) {
          if (segmentIntersectsUnitSquare(originPt, endPt, gx, gy)) {
            pushIfValid(gx, gy, originPt);
          }
        }
      }
      return cells;
    }

    return cells;
  }

  /**
   * Возвращает массив токенов, чей footprint пересекается хотя бы с одной клеткой шаблона.
   */
  function findTokensInTemplate({ cells = [], tokens = [], gridSize = 100 }) {
    if (!Array.isArray(cells) || cells.length === 0 || !Array.isArray(tokens) || tokens.length === 0) {
      return [];
    }
    const cellSet = new Set(cells.map((c) => `${c.gridX}:${c.gridY}`));
    const matched = [];

    for (const token of tokens) {
      if (!token) continue;
      const box = getTokenFootprint(token, gridSize);
      let hit = false;
      for (let gx = box.x; gx < box.x + box.w && !hit; gx += 1) {
        for (let gy = box.y; gy < box.y + box.h; gy += 1) {
          if (cellSet.has(`${gx}:${gy}`)) {
            hit = true;
            break;
          }
        }
      }
      if (hit) matched.push(token);
    }

    return matched;
  }

  return {
    getTokenFootprint,
    measureCornerToCellSquares,
    measureBoxToCellSquares,
    computeTemplateCells,
    findTokensInTemplate
  };
});
