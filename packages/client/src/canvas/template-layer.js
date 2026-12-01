import { Container, Graphics, Text } from "pixi.js";

import MeasuredTemplates from "@pf2e/core/src/Core/Rules/measured-templates.js";

import { t as translate } from "../ui/i18n.js";

const TEMPLATE_SHAPES = new Set(["burst", "emanation", "cone", "line"]);

/** Toolbar defaults for a freshly chosen shape. */
const DEFAULT_DISTANCE_FEET = {
  burst: 20,
  emanation: 15,
  cone: 15,
  line: 30,
};

const DISTANCE_OPTIONS = [15, 20, 30, 60];
const MAX_DISTANCE_FEET = 1000;
const MAX_GRID_COORDINATE = 1000;
const DIRECTION_STEP_DEG = 15;

const SHAPE_TRANSLATION_KEYS = {
  burst: ["PF2E.Platform.Template.Burst", "Взрыв"],
  emanation: ["PF2E.Platform.Template.Emanation", "Эманация"],
  cone: ["PF2E.Platform.Template.Cone", "Конус"],
  line: ["PF2E.Platform.Template.Line", "Линия"],
};

function colorToNumber(value, fallback = 0x3b9eff) {
  if (typeof value !== "string") {
    return fallback;
  }
  const match = /^#?([0-9a-fA-F]{6})$/.exec(value.trim());
  if (!match) {
    return fallback;
  }
  return Number.parseInt(match[1], 16);
}

function normalizeShape(value) {
  const shape = typeof value === "string" ? value.trim().toLowerCase() : "";
  return TEMPLATE_SHAPES.has(shape) ? shape : null;
}

function normalizeDistance(value, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return fallback;
  }
  return Math.max(
    5,
    Math.min(MAX_DISTANCE_FEET, Math.round(number / 5) * 5),
  );
}

function normalizeCoordinate(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return 0;
  }
  return Math.max(0, Math.min(MAX_GRID_COORDINATE, number));
}

function normalizeDegrees(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return 0;
  }
  return ((number % 360) + 360) % 360;
}

function createTemplateId() {
  return (
    "template-" +
    Date.now().toString(36) +
    "-" +
    Math.random().toString(36).slice(2, 10)
  );
}

/**
 * Step 8.2 — PF2e Remastered measured area templates.
 *
 * The layer owns no React state. Geometry comes from
 * `@pf2e/core` `Rules.MeasuredTemplates` (5-10-5 cell distances); every
 * committed template keeps its origin in *grid units*, so changing the scene
 * cell size never moves it. Cells are painted directly into this Pixi
 * container, and every create/move recomputes the covered tokens and forwards
 * their ids to the room targeting pipeline.
 */
export class TemplateLayer extends Container {
  constructor(app, viewport, grid, options = {}) {
    super();
    this.label = "templates";
    this.app = app;
    this.viewport = viewport;
    this.grid = grid;
    this.tokenLayer = options.tokenLayer || null;
    this.wallLayer = options.wallLayer || null;
    this.networkClient = options.networkClient || null;
    this.getSceneId = options.getSceneId || null;

    this.shapes = new Container();
    this.shapes.label = "templates:committed";
    this.labels = new Container();
    this.labels.label = "templates:labels";
    this.preview = new Graphics();
    this.preview.label = "templates:preview";
    this.preview.eventMode = "none";
    this.addChild(this.shapes, this.labels, this.preview);

    /** @type {Array<object>} */
    this.items = [];
    this.selectedId = null;
    this.activeTool = null;
    this.distanceFeet = DEFAULT_DISTANCE_FEET.cone;
    this.directionDeg = 0;
    this.widthFeet = 5;

    this.draft = null;
    this.moveState = null;

    /** Owner/profile colour resolved by the shell at paint time. */
    this.getColor = options.getColor || (() => "#3b9eff");
    /** Shell hook: `(tokenIds) => void`, wired to `room:set-targets`. */
    this.onTargetsChange = null;
  }

  get _zoom() {
    return this.viewport && this.viewport.zoom ? this.viewport.zoom : 1;
  }

  get _cellSize() {
    return this.grid && this.grid.gridSize ? this.grid.gridSize : 100;
  }

  // -------------------------------------------------------------- tool state

  setActiveTool(tool, distanceFeet) {
    const shape = normalizeShape(tool);
    this.activeTool = shape;
    if (shape) {
      this.distanceFeet = normalizeDistance(
        distanceFeet,
        DEFAULT_DISTANCE_FEET[shape] || 15,
      );
    }
    return this.activeTool;
  }

  setDistance(value) {
    this.distanceFeet = normalizeDistance(value, this.distanceFeet);
    if (this.draft) {
      this.draft.distanceFeet = this.distanceFeet;
      this._renderPreview();
    }
    return this.distanceFeet;
  }

  setDrawing(shape, distanceFeet) {
    return this.setActiveTool(shape, distanceFeet);
  }

  // --------------------------------------------------------------- geometry

  _wallState() {
    if (!this.wallLayer || typeof this.wallLayer.serialize !== "function") {
      return [];
    }
    const walls = this.wallLayer.serialize();
    return Array.isArray(walls) ? walls : [];
  }

  computeCells(data) {
    if (!data) {
      return [];
    }
    return MeasuredTemplates.computeTemplateCells({
      shape: data.shape,
      originX: data.originX,
      originY: data.originY,
      distanceFeet: data.distanceFeet,
      directionDeg: data.directionDeg,
      widthFeet: data.widthFeet,
      sourceBox: data.sourceBox,
      includesSelf: Boolean(data.includesSelf),
      walls: this._wallState(),
      gridSize: this._cellSize,
      columns: 400,
      rows: 400,
    });
  }

  // ---------------------------------------------------------- item storage

  loadState(list) {
    this._destroyAllItems();
    this.selectedId = null;
    this.cancelPreview();
    this.moveState = null;
    for (const raw of Array.isArray(list) ? list : []) {
      if (raw && TEMPLATE_SHAPES.has(raw.shape)) {
        this._createItem(raw);
      }
    }
    return this.items;
  }

  serialize() {
    return this.items.map((item) => ({
      id: item.id,
      shape: item.shape,
      originX: item.originX,
      originY: item.originY,
      distanceFeet: item.distanceFeet,
      directionDeg: item.directionDeg,
      widthFeet: item.widthFeet,
      sourceBox: item.sourceBox ? { ...item.sourceBox } : null,
      includesSelf: Boolean(item.includesSelf),
      ownerId: item.ownerId || "",
      color: item.color || null,
    }));
  }

  clear() {
    this._destroyAllItems();
    this.cancelPreview();
    this.selectedId = null;
    return this.items;
  }

  _destroyAllItems() {
    for (const item of this.items) {
      this._destroyItem(item);
    }
    this.items = [];
  }

  _destroyItem(item) {
    if (!item) {
      return;
    }
    if (item.object) {
      item.object.clear();
      item.object.destroy();
      item.object = null;
    }
    if (item.labelText) {
      item.labelText.destroy();
      item.labelText = null;
    }
  }

  _createItem(raw) {
    const shape = normalizeShape(raw.shape);
    if (!shape) {
      return null;
    }
    const item = {
      id:
        typeof raw.id === "string" && raw.id.trim() !== ""
          ? raw.id.trim()
          : createTemplateId(),
      shape: shape,
      originX: normalizeCoordinate(raw.originX),
      originY: normalizeCoordinate(raw.originY),
      distanceFeet: normalizeDistance(
        raw.distanceFeet,
        DEFAULT_DISTANCE_FEET[shape],
      ),
      directionDeg: normalizeDegrees(raw.directionDeg),
      widthFeet: normalizeDistance(raw.widthFeet, 5),
      sourceBox: raw.sourceBox
        ? {
            x: Math.trunc(normalizeCoordinate(raw.sourceBox.x)),
            y: Math.trunc(normalizeCoordinate(raw.sourceBox.y)),
            w: Math.max(1, Math.trunc(Number(raw.sourceBox.w) || 1)),
            h: Math.max(1, Math.trunc(Number(raw.sourceBox.h) || 1)),
          }
        : null,
      includesSelf: Boolean(raw.includesSelf),
      ownerId: typeof raw.ownerId === "string" ? raw.ownerId : "",
      color:
        typeof raw.color === "string" && /^#[0-9a-fA-F]{6}$/.test(raw.color)
          ? raw.color
          : null,
      cells: [],
      object: new Graphics(),
      labelText: null,
    };
    item.object.eventMode = "none";
    this.shapes.addChild(item.object);
    this.items.push(item);
    this._renderItem(item);
    return item;
  }

  // --------------------------------------------------------------- painting

  _renderItem(item) {
    if (!item || !item.object) {
      return;
    }
    const cells = this.computeCells(item);
    item.cells = cells;
    const selected = item.id === this.selectedId;
    item.object.clear();

    if (cells.length === 0) {
      if (item.labelText) {
        item.labelText.visible = false;
      }
      return;
    }

    this._drawCells(item.object, cells, item.color, selected);
    this._renderLabel(item, cells);
  }

  _drawCells(g, cells, colorValue, selected) {
    const size = this._cellSize;
    const color = colorToNumber(colorValue);
    const cellSet = new Set(
      cells.map((cell) => cell.gridX + ":" + cell.gridY),
    );

    for (const cell of cells) {
      g.rect(
        cell.gridX * size,
        cell.gridY * size,
        size,
        size,
      ).fill({ color: color, alpha: selected ? 0.32 : 0.2 });
    }

    // Exact silhouette: only edges without a neighbouring template cell.
    const width = Math.max(1.5, 2.5 / this._zoom);
    for (const cell of cells) {
      const x = cell.gridX * size;
      const y = cell.gridY * size;
      if (!cellSet.has(cell.gridX + ":" + (cell.gridY - 1))) {
        g.moveTo(x, y).lineTo(x + size, y);
      }
      if (!cellSet.has(cell.gridX + ":" + (cell.gridY + 1))) {
        g.moveTo(x, y + size).lineTo(x + size, y + size);
      }
      if (!cellSet.has(cell.gridX - 1 + ":" + cell.gridY)) {
        g.moveTo(x, y).lineTo(x, y + size);
      }
      if (!cellSet.has(cell.gridX + 1 + ":" + cell.gridY)) {
        g.moveTo(x + size, y).lineTo(x + size, y + size);
      }
    }
    g.stroke({
      color: selected ? 0xffffff : color,
      width: width,
      alpha: selected ? 1 : 0.95,
    });
  }

  _shapeLabel(shape) {
    const entry = SHAPE_TRANSLATION_KEYS[shape] || SHAPE_TRANSLATION_KEYS.burst;
    return translate(entry[0], entry[1]);
  }

  _renderLabel(item, cells) {
    if (!item.labelText) {
      item.labelText = new Text({
        text: "",
        style: {
          fill: 0xffffff,
          fontSize: 14,
          fontWeight: "700",
          fontFamily: "system-ui, sans-serif",
          stroke: { color: 0x11151d, width: 4 },
        },
      });
      item.labelText.anchor.set(0.5, 1);
      item.labelText.eventMode = "none";
      this.labels.addChild(item.labelText);
    }

    const size = this._cellSize;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    for (const cell of cells) {
      minX = Math.min(minX, cell.gridX * size);
      minY = Math.min(minY, cell.gridY * size);
      maxX = Math.max(maxX, (cell.gridX + 1) * size);
    }
    const text =
      this._shapeLabel(item.shape) +
      " " +
      item.distanceFeet +
      " " +
      translate("PF2E.Platform.Template.Feet", "фт.");
    item.labelText.text = text;
    item.labelText.visible = true;
    item.labelText.position.set((minX + maxX) / 2, Math.max(0, minY - 4));
  }

  renderAll() {
    for (const item of this.items) {
      this._renderItem(item);
    }
  }

  // -------------------------------------------------------------- selection

  templateAt(worldPoint) {
    if (!worldPoint) {
      return null;
    }
    const cell = this.grid.cellFromWorld(worldPoint);
    const key = cell.col + ":" + cell.row;
    for (let index = this.items.length - 1; index >= 0; index -= 1) {
      const item = this.items[index];
      if (
        Array.isArray(item.cells) &&
        item.cells.some((entry) => entry.gridX + ":" + entry.gridY === key)
      ) {
        return item;
      }
    }
    return null;
  }

  selectTemplate(itemOrId) {
    const id =
      typeof itemOrId === "string"
        ? itemOrId
        : itemOrId && itemOrId.id
          ? itemOrId.id
          : null;
    this.selectedId = id && this.items.some((item) => item.id === id) ? id : null;
    this.renderAll();
    return this.selectedId;
  }

  clearSelection() {
    if (this.selectedId !== null) {
      this.selectedId = null;
      this.renderAll();
    }
  }

  selectedItem() {
    return this.items.find((item) => item.id === this.selectedId) || null;
  }

  // ---------------------------------------------------------------- gestures

  _worldToGrid(worldPoint) {
    const size = this._cellSize;
    return {
      x: (Number(worldPoint && worldPoint.x) || 0) / size,
      y: (Number(worldPoint && worldPoint.y) || 0) / size,
    };
  }

  _cornerOrigin(worldPoint) {
    const corner = this.grid.snapToCorner(worldPoint);
    return {
      x: Math.round(corner.x / this._cellSize),
      y: Math.round(corner.y / this._cellSize),
    };
  }

  _centerOrigin(worldPoint) {
    const cell = this.grid.cellFromWorld(worldPoint);
    return { x: cell.col + 0.5, y: cell.row + 0.5 };
  }

  _emanationBox(worldPoint) {
    const token =
      this.tokenLayer && typeof this.tokenLayer.tokenAt === "function"
        ? this.tokenLayer.tokenAt(worldPoint)
        : null;
    const info =
      token && typeof this.tokenLayer.movementInfoFor === "function"
        ? this.tokenLayer.movementInfoFor(token)
        : this.tokenLayer &&
            typeof this.tokenLayer.getSelectedTokenInfo === "function"
          ? this.tokenLayer.getSelectedTokenInfo()
          : null;
    if (info) {
      const squares = Math.max(1, Math.trunc(Number(info.widthSquares) || 1));
      return {
        x: Math.trunc(Number(info.gridX) || 0),
        y: Math.trunc(Number(info.gridY) || 0),
        w: squares,
        h: squares,
      };
    }
    const cell = this.grid.cellFromWorld(worldPoint);
    return { x: cell.col, y: cell.row, w: 1, h: 1 };
  }

  begin(worldPoint, tool) {
    const shape = normalizeShape(tool);
    if (!shape) {
      return null;
    }
    this.cancelPreview();
    this.clearSelection();

    const draft = {
      shape: shape,
      originX: 0,
      originY: 0,
      distanceFeet: this.distanceFeet,
      directionDeg: this.directionDeg,
      widthFeet: this.widthFeet,
      sourceBox: null,
      includesSelf: false,
      color: this.getColor ? this.getColor() : "#3b9eff",
    };

    if (shape === "emanation") {
      const box = this._emanationBox(worldPoint);
      draft.sourceBox = box;
      draft.originX = box.x;
      draft.originY = box.y;
    } else if (shape === "line") {
      const origin = this._centerOrigin(worldPoint);
      draft.originX = origin.x;
      draft.originY = origin.y;
    } else {
      // Burst and cone anchor to the nearest grid intersection.
      const origin = this._cornerOrigin(worldPoint);
      draft.originX = origin.x;
      draft.originY = origin.y;
    }

    this.draft = draft;
    this._renderPreview();
    return draft;
  }

  update(worldPoint) {
    if (!this.draft) {
      return null;
    }
    if (this.draft.shape === "cone" || this.draft.shape === "line") {
      const point = this._worldToGrid(worldPoint);
      const radians = Math.atan2(
        point.y - this.draft.originY,
        point.x - this.draft.originX,
      );
      const step = (DIRECTION_STEP_DEG * Math.PI) / 180;
      const snapped = Math.round(radians / step) * step;
      this.draft.directionDeg = normalizeDegrees((snapped * 180) / Math.PI);
      this.directionDeg = this.draft.directionDeg;
    }
    this._renderPreview();
    return this.draft;
  }

  end(worldPoint) {
    if (!this.draft) {
      return null;
    }
    if (worldPoint) {
      this.update(worldPoint);
    }
    const draft = this.draft;
    this.draft = null;
    this.preview.clear();
    const item = this._createItem(draft);
    if (!item) {
      return null;
    }
    this.selectedId = item.id;
    this._renderItem(item);
    this._autoTarget(item);
    return item;
  }

  cancelPreview() {
    this.draft = null;
    if (this.preview) {
      this.preview.clear();
    }
  }

  _renderPreview() {
    const g = this.preview;
    if (!g) {
      return;
    }
    g.clear();
    if (!this.draft) {
      return;
    }
    const cells = this.computeCells(this.draft);
    this._drawCells(g, cells, this.draft.color, false);
  }

  beginMove(worldPoint, item) {
    if (!item) {
      return null;
    }
    this.selectTemplate(item);
    const start = this._worldToGrid(worldPoint);
    this.moveState = {
      item: item,
      start: start,
      originX: item.originX,
      originY: item.originY,
      sourceBox: item.sourceBox ? { ...item.sourceBox } : null,
    };
    return this.moveState;
  }

  updateMove(worldPoint) {
    if (!this.moveState) {
      return null;
    }
    const point = this._worldToGrid(worldPoint);
    const dx = point.x - this.moveState.start.x;
    const dy = point.y - this.moveState.start.y;
    const item = this.moveState.item;
    if (item.shape === "line") {
      // Lines live on half-cell centres so the 5-ft width stays one cell.
      item.originX = Math.round((this.moveState.originX + dx) * 2) / 2;
      item.originY = Math.round((this.moveState.originY + dy) * 2) / 2;
    } else {
      item.originX = Math.round(this.moveState.originX + dx);
      item.originY = Math.round(this.moveState.originY + dy);
    }
    if (item.shape === "emanation" && this.moveState.sourceBox) {
      item.sourceBox = {
        ...this.moveState.sourceBox,
        x: Math.round(this.moveState.sourceBox.x + dx),
        y: Math.round(this.moveState.sourceBox.y + dy),
      };
      item.originX = item.sourceBox.x;
      item.originY = item.sourceBox.y;
    }
    this._renderItem(item);
    return item;
  }

  endMove() {
    if (!this.moveState) {
      return null;
    }
    const item = this.moveState.item;
    this.moveState = null;
    this._autoTarget(item);
    return item;
  }

  /** Restore the pre-drag origin (tool switch / Escape mid-drag). */
  cancelMove() {
    if (!this.moveState) {
      return null;
    }
    const item = this.moveState.item;
    item.originX = this.moveState.originX;
    item.originY = this.moveState.originY;
    item.sourceBox = this.moveState.sourceBox
      ? { ...this.moveState.sourceBox }
      : null;
    this.moveState = null;
    this._renderItem(item);
    return item;
  }

  deleteSelected() {
    const item = this.selectedItem();
    if (!item) {
      return null;
    }
    this.items = this.items.filter((entry) => entry !== item);
    this._destroyItem(item);
    this.selectedId = null;
    return item.id;
  }

  // ------------------------------------------------------------- targeting

  _tokenCandidates() {
    if (!this.tokenLayer || !this.tokenLayer.tokens) {
      return [];
    }
    const result = [];
    for (const token of this.tokenLayer.tokens.values()) {
      const info =
        typeof this.tokenLayer.movementInfoFor === "function"
          ? this.tokenLayer.movementInfoFor(token)
          : null;
      if (!info || !info.id) {
        continue;
      }
      result.push({
        id: info.id,
        gridX: info.gridX,
        gridY: info.gridY,
        widthSquares: Math.max(1, Math.trunc(Number(info.widthSquares) || 1)),
      });
    }
    return result;
  }

  /**
   * Replace the current player's targets with every token whose footprint
   * overlaps the template. `onTargetsChange` is wired by the shell to
   * `interactionLayer.onTargetsChange` → `room:set-targets`.
   */
  _autoTarget(item) {
    if (!item || !Array.isArray(item.cells) || item.cells.length === 0) {
      return [];
    }
    const matched = MeasuredTemplates.findTokensInTemplate({
      cells: item.cells,
      tokens: this._tokenCandidates(),
      gridSize: this._cellSize,
    });
    const ids = [];
    const seen = new Set();
    for (const token of matched) {
      if (token && typeof token.id === "string" && !seen.has(token.id)) {
        seen.add(token.id);
        ids.push(token.id);
      }
    }
    if (typeof this.onTargetsChange === "function") {
      try {
        this.onTargetsChange(ids);
      } catch (error) {
        // A broken target listener must never break template rendering.
      }
    }
    return ids;
  }

  sceneId() {
    return typeof this.getSceneId === "function" ? this.getSceneId() : null;
  }
}

export { DEFAULT_DISTANCE_FEET, DISTANCE_OPTIONS, TEMPLATE_SHAPES };
