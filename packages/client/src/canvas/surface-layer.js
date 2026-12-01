import { Container, Graphics, Text } from "pixi.js";

import { promptSurfaceDamage } from "../ui/overlays/dialog-service.js";
import {
  DEFAULT_DAMAGE_TYPE,
  damageTypeLabel,
  normalizeDamageType,
} from "../ui/damage-types.js";

const SURFACE_TYPES = new Set(["difficult", "greater", "hazardous"]);

const SURFACE_STYLE = {
  difficult: {
    color: 0xe6c84f,
    fillAlpha: 0.24,
    hatchAlpha: 0.28,
    strokeAlpha: 0.9,
  },
  greater: {
    color: 0xe08a2e,
    fillAlpha: 0.28,
    hatchAlpha: 0.34,
    strokeAlpha: 0.95,
  },
  hazardous: {
    color: 0xd64545,
    fillAlpha: 0.3,
    hatchAlpha: 0.38,
    strokeAlpha: 1,
  },
};

function normalizeSurfaceType(value) {
  return SURFACE_TYPES.has(value) ? value : null;
}

function normalizeDimension(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return 1;
  }
  return Math.max(1, Math.min(1000, Math.trunc(number)));
}

/**
 * Client-side ids must survive a granular `room:update-surface` round-trip.
 * A timestamp + random suffix avoids two players drawing `surface-1` at the
 * same time and then editing each other's zone.
 */
function createSurfaceId() {
  return (
    "surface-" +
    Date.now().toString(36) +
    "-" +
    Math.random().toString(36).slice(2, 10)
  );
}

/**
 * Step 6.9: grid-aligned terrain/effect surfaces.
 *
 * Rectangles are dragged like drawings but every corner is snapped to the grid
 * cell under the pointer; persistence stores integer `gridX/gridY/width/height`
 * cells (never pixels), so a scene grid-size change keeps the same footprint.
 * The layer owns no React state: remote `room:scene-canvas-update` payloads call
 * `loadState()` directly, leaving the root UI tree untouched.
 */
export class SurfaceLayer extends Container {
  constructor(app, viewport, grid) {
    super();
    this.label = "surfaces";
    this.app = app;
    this.viewport = viewport;
    this.grid = grid;

    this.shapes = new Container();
    this.shapes.label = "surfaces:committed";
    this.labels = new Container();
    this.labels.label = "surfaces:labels";
    this.selection = new Graphics();
    this.selection.label = "surfaces:selection";
    this.selection.eventMode = "none";
    this.preview = new Graphics();
    this.preview.label = "surfaces:preview";
    this.preview.eventMode = "none";
    this.addChild(this.shapes, this.labels, this.selection, this.preview);

    /** @type {Array<{id:string,type:string,gridX:number,gridY:number,width:number,height:number,damageFormula:string,damageType:string,object:Graphics,labelText:Text|null}>} */
    this.items = [];
    this.selectedItems = [];
    this.activeTool = null;
    this.startCell = null;
    this.endCell = null;
    this._sequence = 0;

    this.damageType = DEFAULT_DAMAGE_TYPE;
    this.damageFormula = "";
  }

  get _zoom() {
    return this.viewport && this.viewport.zoom ? this.viewport.zoom : 1;
  }

  get _cellSize() {
    return this.grid && this.grid.gridSize ? this.grid.gridSize : 100;
  }

  setDamageType(value) {
    this.damageType = normalizeDamageType(value);
  }

  setDamageFormula(value) {
    this.damageFormula = typeof value === "string" ? value : "";
  }

  // ----------------------------------------------------------- drawing

  begin(worldPoint, tool) {
    const type = normalizeSurfaceType(tool);
    if (!type) {
      return;
    }
    this.cancelPreview();
    this.activeTool = type;
    this.startCell = this.grid.cellFromWorld(worldPoint);
    this.endCell = { ...this.startCell };
    this._renderPreview();
  }

  update(worldPoint) {
    if (!this.activeTool || !this.startCell) {
      return;
    }
    this.endCell = this.grid.cellFromWorld(worldPoint);
    this._renderPreview();
  }

  /** Commit the dragged rectangle and return the new item (or null). */
  end(worldPoint) {
    if (!this.activeTool || !this.startCell) {
      return null;
    }
    if (worldPoint) {
      this.endCell = this.grid.cellFromWorld(worldPoint);
    }
    const type = this.activeTool;
    const span = this._span();
    this.activeTool = null;
    this.startCell = null;
    this.endCell = null;
    this.preview.clear();
    if (!span) {
      return null;
    }
    return this._createItem({
      type,
      gridX: span.gridX,
      gridY: span.gridY,
      width: span.width,
      height: span.height,
      damageFormula: type === "hazardous" ? this.damageFormula : "",
      damageType: type === "hazardous" ? this.damageType : null,
    });
  }

  cancelPreview() {
    this.activeTool = null;
    this.startCell = null;
    this.endCell = null;
    this.preview.clear();
  }

  get drawing() {
    return this.activeTool !== null;
  }

  _span() {
    if (!this.startCell || !this.endCell) {
      return null;
    }
    const gridX = Math.min(this.startCell.col, this.endCell.col);
    const gridY = Math.min(this.startCell.row, this.endCell.row);
    const width = Math.abs(this.endCell.col - this.startCell.col) + 1;
    const height = Math.abs(this.endCell.row - this.startCell.row) + 1;
    return {
      gridX: Math.max(0, gridX),
      gridY: Math.max(0, gridY),
      width: normalizeDimension(width),
      height: normalizeDimension(height),
    };
  }

  _rectFor(data) {
    const cell = this._cellSize;
    return {
      x: Number(data.gridX || 0) * cell,
      y: Number(data.gridY || 0) * cell,
      width: normalizeDimension(data.width) * cell,
      height: normalizeDimension(data.height) * cell,
    };
  }

  _drawSurface(g, rect, type, alphaMultiplier = 1) {
    const style = SURFACE_STYLE[type] || SURFACE_STYLE.difficult;
    g.rect(rect.x, rect.y, rect.width, rect.height)
      .fill({ color: style.color, alpha: style.fillAlpha * alphaMultiplier })
      .stroke({
        color: style.color,
        width: Math.max(1, 2 / this._zoom),
        alpha: style.strokeAlpha,
      });

    // Yellow/orange/red diagonal-free grid pattern: vertical + horizontal
    // hatching stays inside the cell-aligned rectangle at any zoom.
    const spacing = Math.max(10, this._cellSize / 4);
    for (let x = rect.x + spacing; x < rect.x + rect.width; x += spacing) {
      g.moveTo(x, rect.y).lineTo(x, rect.y + rect.height);
    }
    for (let y = rect.y + spacing; y < rect.y + rect.height; y += spacing) {
      g.moveTo(rect.x, y).lineTo(rect.x + rect.width, y);
    }
    g.stroke({
      color: style.color,
      width: Math.max(1, 1 / this._zoom),
      alpha: style.hatchAlpha * alphaMultiplier,
    });
  }

  _renderPreview() {
    const g = this.preview;
    g.clear();
    const span = this._span();
    if (!span || !this.activeTool) {
      return;
    }
    this._drawSurface(
      g,
      this._rectFor(span),
      this.activeTool,
      0.75,
    );
  }

  // --------------------------------------------------------- item storage

  _createItem(data) {
    const type = normalizeSurfaceType(data.type);
    if (!type) {
      return null;
    }
    this._sequence += 1;
    const item = {
      id:
        typeof data.id === "string" && data.id.trim() !== ""
          ? data.id.trim()
          : createSurfaceId(),
      type,
      gridX: Math.max(0, Math.trunc(Number(data.gridX) || 0)),
      gridY: Math.max(0, Math.trunc(Number(data.gridY) || 0)),
      width: normalizeDimension(data.width),
      height: normalizeDimension(data.height),
      damageFormula:
        typeof data.damageFormula === "string" ? data.damageFormula : "",
      damageType:
        typeof data.damageType === "string" && data.damageType !== ""
          ? normalizeDamageType(data.damageType)
          : null,
      object: new Graphics(),
      labelText: null,
    };
    item.object.eventMode = "none";
    this.shapes.addChild(item.object);
    this._renderItem(item);
    this.items.push(item);
    return item;
  }

  _renderItem(item) {
    if (!item || !item.object) {
      return;
    }
    const g = item.object;
    const rect = this._rectFor(item);
    g.clear();
    this._drawSurface(g, rect, item.type);

    if (item.type === "hazardous" && item.damageFormula) {
      const text = item.damageFormula + " " + damageTypeLabel(item.damageType);
      if (!item.labelText) {
        item.labelText = new Text({
          text: text,
          style: {
            fill: 0xffffff,
            fontSize: 13,
            fontWeight: "700",
            fontFamily: "system-ui, sans-serif",
            stroke: { color: 0x5c1010, width: 4 },
          },
        });
        item.labelText.anchor.set(0.5);
        item.labelText.eventMode = "none";
        this.labels.addChild(item.labelText);
      } else {
        item.labelText.text = text;
      }
      item.labelText.position.set(
        rect.x + rect.width / 2,
        rect.y + rect.height / 2,
      );
    } else if (item.labelText) {
      item.labelText.destroy();
      item.labelText = null;
    }

    if (this.isSelected(item)) {
      this._renderSelection();
    }
  }

  /** Recompute every world-space rectangle (called after a grid-size change). */
  renderAll() {
    for (const item of this.items) {
      this._renderItem(item);
    }
    this._renderSelection();
  }

  // --------------------------------------------------------------- selection

  isSelected(item) {
    return Boolean(item) && this.selectedItems.includes(item);
  }

  itemAt(worldPoint) {
    for (let index = this.items.length - 1; index >= 0; index -= 1) {
      const item = this.items[index];
      const rect = this._rectFor(item);
      if (
        worldPoint.x >= rect.x &&
        worldPoint.x <= rect.x + rect.width &&
        worldPoint.y >= rect.y &&
        worldPoint.y <= rect.y + rect.height
      ) {
        return item;
      }
    }
    return null;
  }

  selectAt(worldPoint) {
    const item = this.itemAt(worldPoint);
    this.selectItems(item ? [item] : []);
    return item;
  }

  selectItems(items) {
    const seen = new Set();
    this.selectedItems = [];
    for (const item of items || []) {
      if (item && !seen.has(item.id) && this.items.includes(item)) {
        seen.add(item.id);
        this.selectedItems.push(item);
      }
    }
    this._renderSelection();
    return this.selectedItems;
  }

  clearSelection() {
    this.selectedItems = [];
    this._renderSelection();
  }

  itemsInRect(worldRect) {
    return this.items.filter((item) => {
      const rect = this._rectFor(item);
      return (
        rect.x < worldRect.x + worldRect.width &&
        rect.x + rect.width > worldRect.x &&
        rect.y < worldRect.y + worldRect.height &&
        rect.y + rect.height > worldRect.y
      );
    });
  }

  _renderSelection() {
    const g = this.selection;
    g.clear();
    if (this.selectedItems.length === 0) {
      return;
    }
    const padding = 3 / this._zoom;
    const width = Math.max(1, 2 / this._zoom);
    for (const item of this.selectedItems) {
      const rect = this._rectFor(item);
      g.rect(
        rect.x - padding,
        rect.y - padding,
        rect.width + padding * 2,
        rect.height + padding * 2,
      ).stroke({ color: 0xffffff, width: width, alpha: 0.95 });
    }
  }

  // --------------------------------------------------------------- damage

  /**
   * Double-click editor for the selected zone(s). Returns the updated items or
   * `null` when the dialog was cancelled. The caller (InteractionLayer) sends
   * one `room:update-surface` per returned item.
   */
  async handleDoubleClick(worldPoint) {
    const hit = worldPoint ? this.itemAt(worldPoint) : null;
    if (hit && !this.isSelected(hit)) {
      this.selectItems([hit]);
    }
    if (this.selectedItems.length === 0) {
      return null;
    }
    const primary = hit || this.selectedItems[0];
    const result = await promptSurfaceDamage({
      title: "Поверхность: урон",
      message:
        "Формула урона и тип применяются к выделенным зонам. Труднопроходимая местность урон не наносит.",
      formula: primary.damageFormula || this.damageFormula || "1d6",
      damageType: primary.damageType || this.damageType,
      surfaceType: primary.type,
    });
    if (!result) {
      return null;
    }
    const updated = this.selectedItems.slice();
    for (const item of updated) {
      item.damageFormula = result.formula || "";
      item.damageType = normalizeDamageType(result.damageType);
      this._renderItem(item);
    }
    return updated;
  }

  // ----------------------------------------------------------- persistence

  serializeItem(item) {
    return {
      id: item.id,
      type: item.type,
      gridX: item.gridX,
      gridY: item.gridY,
      width: item.width,
      height: item.height,
      damageFormula: item.damageFormula || "",
      damageType: item.damageType || null,
    };
  }

  serialize() {
    return this.items.map((item) => this.serializeItem(item));
  }

  loadState(list) {
    this.clear();
    for (const data of Array.isArray(list) ? list : []) {
      const type = normalizeSurfaceType(data && data.type);
      if (!type) {
        continue;
      }
      const item = this._createItem(data);
      if (!item) {
        continue;
      }
      const match = /-(\d+)$/.exec(item.id);
      if (match) {
        this._sequence = Math.max(this._sequence, Number.parseInt(match[1], 10));
      }
    }
    this._renderSelection();
  }

  deleteSelected() {
    if (this.selectedItems.length === 0) {
      return [];
    }
    const doomed = this.selectedItems.slice();
    const doomedSet = new Set(doomed);
    this.items = this.items.filter((item) => !doomedSet.has(item));
    for (const item of doomed) {
      if (item.object) {
        item.object.destroy();
      }
      if (item.labelText) {
        item.labelText.destroy();
      }
    }
    this.selectedItems = [];
    this._renderSelection();
    return doomed.map((item) => item.id);
  }

  clear() {
    this.cancelPreview();
    this.selectedItems = [];
    for (const item of this.items) {
      if (item.object) {
        item.object.destroy();
      }
      if (item.labelText) {
        item.labelText.destroy();
      }
    }
    this.items = [];
    this.selection.clear();
    this.labels.removeChildren();
    this.shapes.removeChildren();
    this.preview.clear();
  }
}
