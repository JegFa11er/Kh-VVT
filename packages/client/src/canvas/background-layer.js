import { Assets, Container, Graphics, Sprite } from "pixi.js";

const DEFAULT_BACKGROUND_COLOR = "#0b0d11";

/** Normalize a user-supplied HEX colour, falling back to the stock dark tone. */
export function normalizeBackgroundColor(value) {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value.trim())
    ? value.trim().toLowerCase()
    : DEFAULT_BACKGROUND_COLOR;
}

/**
 * Step 6.3: scene background layer.
 *
 * The map image is scaled to the configured scene dimensions. A scene's padding
 * expands the background-colour margin around that image, while the map itself
 * remains anchored at world `(0, 0)` for token/grid coordinate compatibility.
 */
export class BackgroundLayer extends Container {
  constructor(options = {}) {
    super();
    this.label = "background";

    this.gridSize = Math.max(20, Number(options.gridSize) || 100);
    this.cols = Math.max(1, Number(options.cols) || 24);
    this.rows = Math.max(1, Number(options.rows) || 16);
    this.sceneWidth = Math.max(200, Number(options.width) || this.cols * this.gridSize);
    this.sceneHeight = Math.max(200, Number(options.height) || this.rows * this.gridSize);
    this.padding = Math.max(0, Math.min(0.5, Number(options.padding) || 0));
    this.mapWidth = this.sceneWidth;
    this.mapHeight = this.sceneHeight;
    this.backgroundColor = normalizeBackgroundColor(options.backgroundColor);

    this._sprite = null;
    this._imageUrl = null;
    this._generation = 0;

    this.fill = new Graphics();
    this.addChild(this.fill);
    this._drawFill();
  }

  /** Configure the logical map size (used before/without a background image). */
  setGrid(gridSize, cols, rows) {
    this.gridSize = Math.max(20, Number(gridSize) || this.gridSize);
    this.cols = Math.max(1, Number(cols) || this.cols);
    this.rows = Math.max(1, Number(rows) || this.rows);
    if (!this._sprite) {
      this.sceneWidth = this.cols * this.gridSize;
      this.sceneHeight = this.rows * this.gridSize;
      this.mapWidth = this.sceneWidth;
      this.mapHeight = this.sceneHeight;
      this._drawFill();
    }
  }

  setSceneDimensions(width, height, padding = this.padding) {
    this.sceneWidth = Math.max(200, Number(width) || this.sceneWidth);
    this.sceneHeight = Math.max(200, Number(height) || this.sceneHeight);
    this.padding = Math.max(0, Math.min(0.5, Number(padding) || 0));
    this.mapWidth = this.sceneWidth;
    this.mapHeight = this.sceneHeight;
    if (this._sprite) {
      this._sprite.position.set(0, 0);
      this._sprite.width = this.sceneWidth;
      this._sprite.height = this.sceneHeight;
    }
    this._drawFill();
  }

  setBackgroundColor(value) {
    this.backgroundColor = normalizeBackgroundColor(value);
    this._drawFill();
  }

  /**
   * Load or clear the map image.
   *
   * @param {string|null} url
   * @returns {Promise<{width:number,height:number}|null>} intrinsic image size
   */
  async setImage(url) {
    const generation = ++this._generation;
    const nextUrl = typeof url === "string" && url.trim() !== "" ? url.trim() : "";

    if (nextUrl === "") {
      this._clearSprite();
      this.mapWidth = this.sceneWidth;
      this.mapHeight = this.sceneHeight;
      this._drawFill();
      return null;
    }

    try {
      const texture = await Assets.load(nextUrl);
      if (generation !== this._generation) {
        // A newer scene/settings change superseded this load.
        Assets.unload(nextUrl).catch(function () {});
        return null;
      }
      this._clearSprite(this._imageUrl !== nextUrl);
      const sprite = new Sprite(texture);
      sprite.position.set(0, 0);
      sprite.width = this.sceneWidth;
      sprite.height = this.sceneHeight;
      this._sprite = sprite;
      this._imageUrl = nextUrl;
      this.mapWidth = this.sceneWidth;
      this.mapHeight = this.sceneHeight;
      this.addChild(sprite);
      this._drawFill();
      return {
        width: Math.max(1, Number(texture.width) || 1),
        height: Math.max(1, Number(texture.height) || 1),
      };
    } catch (error) {
      if (generation === this._generation) {
        console.warn("[pf2e] failed to load scene background", error);
        this._clearSprite();
        this._drawFill();
      }
      return null;
    }
  }

  /** Release the current sprite/texture, e.g. when switching scenes. */
  clear() {
    this._generation += 1;
    this._clearSprite();
    this.mapWidth = this.sceneWidth;
    this.mapHeight = this.sceneHeight;
    this._drawFill();
  }

  _clearSprite(releaseTexture = true) {
    if (this._sprite) {
      this.removeChild(this._sprite);
      this._sprite.destroy();
      this._sprite = null;
    }
    if (this._imageUrl) {
      const url = this._imageUrl;
      this._imageUrl = null;
      if (releaseTexture) {
        // Scene backgrounds are exclusive to this layer; release the cache
        // entry so switching maps does not retain every decoded texture.
        Assets.unload(url).catch(function () {});
      }
    }
  }

  _drawFill() {
    this.fill.clear();
    const padX = this.sceneWidth * this.padding;
    const padY = this.sceneHeight * this.padding;
    this.fill
      .rect(-padX, -padY, this.sceneWidth + padX * 2, this.sceneHeight + padY * 2)
      .fill({ color: this.backgroundColor, alpha: this._sprite ? 0 : 1 });
  }
}
