import { Container, Graphics } from "pixi.js";

const GRID_TYPES = new Set(["square", "gridless", "hex-odd", "hex-even"]);

function colorNumber(value, fallback = 0x000000) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value.trim())) {
    return Number.parseInt(value.trim().slice(1), 16);
  }
  return fallback;
}

/** Pixi scene grid supporting square, gridless and staggered hex canvases. */
export class GridLayer extends Container {
  constructor(options = {}) {
    super();
    this.label = "grid";
    this.cellSize = Math.max(20, Number(options.gridSize ?? options.cellSize) || 100);
    this.cols = Math.max(1, Number(options.cols) || 24);
    this.rows = Math.max(1, Number(options.rows) || 16);
    this.sceneWidth = Math.max(1, Number(options.width) || this.cols * this.cellSize);
    this.sceneHeight = Math.max(1, Number(options.height) || this.rows * this.cellSize);
    this.gridType = GRID_TYPES.has(options.gridType) ? options.gridType : "square";
    this.color = colorNumber(options.gridColor ?? options.color, 0x000000);
    this.alpha = options.gridAlpha === undefined
      ? (options.alpha === undefined ? 0.2 : options.alpha)
      : options.gridAlpha;
    this.thickness = Math.max(1, Number(options.gridLineWidth ?? options.thickness) || 1);
    this.padding = Math.max(0, Math.min(0.5, Number(options.padding) || 0));
    this.offsetX = Math.trunc(Number(options.offsetX) || 0);
    this.offsetY = Math.trunc(Number(options.offsetY) || 0);
    this.fillAlpha = options.fillAlpha === undefined ? 0 : options.fillAlpha;

    this.graphics = new Graphics();
    this.addChild(this.graphics);
    this.draw();
  }

  /** Update dimensions and grid settings together, retaining legacy resize(). */
  configure(options = {}) {
    if (options.gridSize !== undefined || options.cellSize !== undefined) {
      this.cellSize = Math.max(20, Number(options.gridSize ?? options.cellSize) || this.cellSize);
    }
    if (options.width !== undefined) this.sceneWidth = Math.max(1, Number(options.width) || this.sceneWidth);
    if (options.height !== undefined) this.sceneHeight = Math.max(1, Number(options.height) || this.sceneHeight);
    if (options.cols !== undefined) this.cols = Math.max(1, Number(options.cols) || 1);
    if (options.rows !== undefined) this.rows = Math.max(1, Number(options.rows) || 1);
    if (options.gridType !== undefined) {
      this.gridType = GRID_TYPES.has(options.gridType) ? options.gridType : "square";
    }
    if (options.gridColor !== undefined) this.color = colorNumber(options.gridColor);
    if (options.gridAlpha !== undefined) this.alpha = Math.max(0, Math.min(1, Number(options.gridAlpha) || 0));
    if (options.gridLineWidth !== undefined) this.thickness = Math.max(1, Math.min(4, Math.trunc(Number(options.gridLineWidth) || 1)));
    if (options.padding !== undefined) this.padding = Math.max(0, Math.min(0.5, Number(options.padding) || 0));
    if (options.offsetX !== undefined) this.offsetX = Math.trunc(Number(options.offsetX) || 0);
    if (options.offsetY !== undefined) this.offsetY = Math.trunc(Number(options.offsetY) || 0);
    this.draw();
  }

  resize(cols, rows, cellSize, dimensions = {}) {
    this.cols = Math.max(1, Number(cols) || this.cols);
    this.rows = Math.max(1, Number(rows) || this.rows);
    this.cellSize = Math.max(20, Number(cellSize) || this.cellSize);
    this.sceneWidth = Math.max(1, Number(dimensions.width) || this.cols * this.cellSize);
    this.sceneHeight = Math.max(1, Number(dimensions.height) || this.rows * this.cellSize);
    this.draw();
  }

  setFillAlpha(alpha) {
    const next = Number(alpha);
    this.fillAlpha = Number.isFinite(next) ? Math.max(0, Math.min(1, next)) : 0;
    this.draw();
  }

  draw() {
    const g = this.graphics;
    g.clear();
    if (this.gridType === "gridless") return;

    const marginX = this.sceneWidth * this.padding;
    const marginY = this.sceneHeight * this.padding;
    const left = -marginX;
    const top = -marginY;
    const right = this.sceneWidth + marginX;
    const bottom = this.sceneHeight + marginY;
    if (this.fillAlpha > 0) {
      g.rect(left, top, right - left, bottom - top).fill({
        color: 0x1a1e27,
        alpha: this.fillAlpha,
      });
    }

    if (this.gridType === "square") {
      const firstX = this.offsetX + Math.ceil((left - this.offsetX) / this.cellSize) * this.cellSize;
      const firstY = this.offsetY + Math.ceil((top - this.offsetY) / this.cellSize) * this.cellSize;
      for (let x = firstX; x <= right; x += this.cellSize) g.moveTo(x, top).lineTo(x, bottom);
      for (let y = firstY; y <= bottom; y += this.cellSize) g.moveTo(left, y).lineTo(right, y);
      g.stroke({ color: this.color, width: this.thickness, alpha: this.alpha });
      return;
    }

    // Foundry's odd/even variants use a pointy-top hex with alternating
    // horizontal row offsets. gridSize is the vertex-to-vertex height.
    const radius = this.cellSize / 2;
    const columnStep = Math.sqrt(3) * radius;
    const rowStep = radius * 1.5;
    const startRow = Math.floor((top - this.offsetY) / rowStep) - 1;
    const endRow = Math.ceil((bottom - this.offsetY) / rowStep) + 1;
    const parity = this.gridType === "hex-odd" ? 1 : 0;
    for (let row = startRow; row <= endRow; row += 1) {
      const rowOffset = ((row + parity) % 2 + 2) % 2 ? columnStep / 2 : 0;
      const startColumn = Math.floor((left - this.offsetX - rowOffset) / columnStep) - 1;
      const endColumn = Math.ceil((right - this.offsetX - rowOffset) / columnStep) + 1;
      for (let column = startColumn; column <= endColumn; column += 1) {
        const cx = this.offsetX + rowOffset + column * columnStep;
        const cy = this.offsetY + row * rowStep;
        for (let vertex = 0; vertex < 6; vertex += 1) {
          const angle = (Math.PI / 3) * vertex - Math.PI / 2;
          const x = cx + Math.cos(angle) * radius;
          const y = cy + Math.sin(angle) * radius;
          if (vertex === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.closePath();
      }
    }
    g.stroke({ color: this.color, width: this.thickness, alpha: this.alpha });
  }

  /** Convert world coordinates to grid cell coordinates. */
  worldToCell(x, y) {
    return {
      col: Math.floor((x - this.offsetX) / this.cellSize),
      row: Math.floor((y - this.offsetY) / this.cellSize),
    };
  }

  /** Convert grid cell coordinates to the cell's top-left world position. */
  cellToWorld(col, row) {
    return { x: this.offsetX + col * this.cellSize, y: this.offsetY + row * this.cellSize };
  }
}
