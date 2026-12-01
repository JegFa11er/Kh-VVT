import { Container, Graphics } from "pixi.js";

import {
  DEFAULT_SIGHT_RADIUS_PX,
  computeObserverVision,
  evaluateTokenVisibility,
  getTokenActor,
  normalizeDarknessLevel,
  selectObserverTokens,
} from "./token-visibility.js";
import { pointInPolygon } from "./math.js";

/** Default PF2e "unlimited" sight range in world pixels (100 ft on a 100px grid). */
export const DEFAULT_VISION_RADIUS = DEFAULT_SIGHT_RADIUS_PX;

/**
 * Line-of-sight engine (Step 5.2 / 8.1).
 *
 * The layer builds one raycast polygon per observer token:
 *   - a player observes from every token whose actor grants Observer (2) or
 *     Owner (3) ownership;
 *   - a GM observes the whole map until a token is selected, then previews
 *     that token's individual sight;
 *   - the union of every polygon feeds the current-vision fog mask and the
 *     explored history, while `checkTokenVisibility` drives per-token hiding.
 *
 * The layer owns no gameplay state: it reads tokens from `TokenLayer`, walls
 * from `WallLayer`, lights from `LightLayer` and pushes results back through
 * `TokenLayer.applyVisionState()` and `FogLayer.updateVision()`.
 */
export class VisionLayer extends Container {
  constructor(app, viewport, grid, options = {}) {
    super();
    this.label = "vision";
    this.app = app;
    this.viewport = viewport;
    this.grid = grid;

    this.tokenLayer = options.tokenLayer || null;
    this.wallLayer = options.wallLayer || null;
    // Step 5.3: persistent fog of war accumulation lives in its own layer, but
    // it consumes exactly the same LOS polygons produced here.
    this.fogLayer = options.fogLayer || null;
    // Step 5.4: the darkness overlay is hidden together with the fog while a
    // GM browses the map without a selected token.
    this.lightLayer = options.lightLayer || null;
    this.radius = Number.isFinite(Number(options.radius))
      ? Math.max(1, Number(options.radius))
      : DEFAULT_VISION_RADIUS;
    this.gmVision = options.gmVision === true;
    this.enabled = options.enabled !== false;
    this.showOutline = options.showOutline === true;
    /**
     * Current viewer role. `gm` browses the whole scene until a token is
     * selected; `player` always renders the fog through their tokens.
     *
     * @type {"gm"|"player"}
     */
    this.viewerRole = options.viewerRole === "gm" ? "gm" : "player";
    /** Persistent profile id of the current viewer (fog partition key). */
    this.viewerUserId =
      typeof options.userId === "string" && options.userId !== ""
        ? options.userId
        : null;

    this.outline = new Graphics();
    this.outline.label = "vision:outline";
    this.outline.eventMode = "none";
    this.addChild(this.outline);

    /** Latest polygon for the first observer (backwards-compatible). */
    this.polygon = null;
    /** Every observer polygon rendered this refresh (union). */
    this.polygons = [];
    /** Debug/UI detail for each observer: radius, senses, illumination. */
    this.observerEntries = [];
    // NOTE: do not name this `origin`: Pixi's Container owns an `origin`
    // transform point whose setter expects an ObservablePoint.
    this.visionOrigin = null;
  }

  setTokenLayer(tokenLayer) {
    this.tokenLayer = tokenLayer || null;
    this.refresh();
  }

  setWallLayer(wallLayer) {
    this.wallLayer = wallLayer || null;
    this.refresh();
  }

  /** Attach the fog-of-war layer that accumulates explored LOS polygons. */
  setFogLayer(fogLayer) {
    this.fogLayer = fogLayer || null;
    this.refresh();
  }

  setRadius(radius) {
    const value = Number(radius);
    if (!Number.isFinite(value) || value <= 0) {
      return;
    }
    this.radius = value;
    this.refresh();
  }

  setGmVision(enabled) {
    this.gmVision = Boolean(enabled);
    this.refresh();
  }

  /** Switch between GM and player vision rules without reloading the scene. */
  setViewerRole(role) {
    this.setViewerIdentity({ userId: this.viewerUserId, role: role });
  }

  /**
   * Set both the role and the persistent profile id. The profile id partitions
   * the player's explored fog so two users owning the same actor do not share
   * a reveal history.
   */
  setViewerIdentity(identity) {
    const options = identity || {};
    const nextRole = options.role === "gm" ? "gm" : "player";
    const nextUserId =
      typeof options.userId === "string" && options.userId !== ""
        ? options.userId
        : null;
    const changed =
      nextRole !== this.viewerRole || nextUserId !== this.viewerUserId;
    this.viewerRole = nextRole;
    this.viewerUserId = nextUserId;
    if (this.tokenLayer) {
      this.tokenLayer.setGMViewer(nextRole === "gm");
    }
    if (changed) {
      this.refresh();
    }
  }

  get isGM() {
    return this.viewerRole === "gm";
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    this.refresh();
  }

  setLightLayer(lightLayer) {
    this.lightLayer = lightLayer || null;
    this.refresh();
  }

  /** Debug/verification outline of the current vision polygons. */
  setShowOutline(enabled) {
    this.showOutline = Boolean(enabled);
    this._renderOutline();
  }

  _wallList() {
    if (this.wallLayer && Array.isArray(this.wallLayer.walls)) {
      return this.wallLayer.walls;
    }
    return [];
  }

  _lightList() {
    return this.lightLayer && Array.isArray(this.lightLayer.sources)
      ? this.lightLayer.sources
      : [];
  }

  _darknessLevel() {
    return normalizeDarknessLevel(this.lightLayer?.darknessLevel);
  }

  _gridSize() {
    return (
      Number(this.grid?.gridSize) ||
      Number(this.tokenLayer?.cellSize) ||
      100
    );
  }

  _actorForToken(token) {
    return getTokenActor(token, this.tokenLayer ? this.tokenLayer.actors : null);
  }

  /** Fog partition: players share their own party exploration, GM actor key. */
  _viewerFogKey() {
    return "viewer:" + (this.viewerUserId || "anonymous");
  }

  _allVisibleMap(tokens) {
    const map = {};
    for (const token of tokens) {
      if (token && typeof token.combatantId === "string") {
        map[token.combatantId] = {
          visible: true,
          illumination: "gm",
          concealedByDimLight: false,
        };
      }
    }
    return map;
  }

  /**
   * Rebuild every observer polygon and the per-token visibility map.
   *
   * @returns {Array<{x:number,y:number}>|null} the first observer's polygon
   */
  refresh() {
    const tokens = this.tokenLayer
      ? Array.from(this.tokenLayer.tokens.values())
      : [];
    const selectedId = this.tokenLayer ? this.tokenLayer.selectedId : null;
    const selectedToken =
      selectedId && this.tokenLayer
        ? this.tokenLayer.tokens.get(selectedId) || null
        : null;
    const gm = this.isGM;
    // GM vision (Foundry parity): no selection reveals the whole map (fog and
    // darkness hidden); selecting a token switches to that token's LOS.
    const revealAll = gm && !selectedToken;
    const fogKey = gm
      ? selectedToken
        ? this._actorKeyFor(selectedToken)
        : null
      : this._viewerFogKey();

    this._syncViewerPresentation(revealAll, fogKey);

    if (!this.tokenLayer) {
      return null;
    }
    if (!this.enabled) {
      this.polygon = null;
      this.polygons = [];
      this.observerEntries = [];
      this.visionOrigin = null;
      this.tokenLayer.applyVisionState(null);
      if (this.fogLayer) {
        this.fogLayer.updateVision(null, fogKey);
      }
      this._renderOutline();
      return null;
    }

    const walls = this._wallList();
    const lights = this._lightList();
    const darknessLevel = this._darknessLevel();
    const gridSize = this._gridSize();
    const observers = selectObserverTokens({
      tokens: tokens,
      actors: this.tokenLayer.actors,
      userId: this.viewerUserId,
      role: this.viewerRole,
      selectedTokenId: selectedId,
    });

    const entries = observers.map((token) =>
      computeObserverVision({
        token: token,
        actor: this._actorForToken(token),
        walls: walls,
        lights: lights,
        darknessLevel: darknessLevel,
        gridSize: gridSize,
        baseRadius: this.radius,
      }),
    );
    const polygons = entries
      .map((entry) => entry.polygon)
      .filter((polygon) => Array.isArray(polygon) && polygon.length >= 3);

    this.observerEntries = entries;
    this.polygons = polygons;
    this.polygon = polygons.length > 0 ? polygons[0] : null;
    this.visionOrigin = entries.length > 0 ? entries[0].origin : null;

    let visibilityByTokenId;
    if (gm) {
      // The GM always sees every token; `dimHidden` paints GM-hidden tokens
      // translucent. A selected token only changes the fog preview.
      visibilityByTokenId = this._allVisibleMap(tokens);
    } else {
      visibilityByTokenId = evaluateTokenVisibility({
        tokens: tokens,
        observers: observers,
        actors: this.tokenLayer.actors,
        walls: walls,
        lights: lights,
        darknessLevel: darknessLevel,
        gridSize: gridSize,
      }).visibilityByTokenId;
    }

    this.tokenLayer.applyVisionState({
      polygon: this.polygon,
      polygons: polygons,
      visibilityByTokenId: visibilityByTokenId,
      gmVision: this.gmVision,
      revealAll: revealAll,
      dimHidden: gm,
    });

    // Step 5.3/8.1: every observed polygon is the "currently visible" fog mask
    // and is stamped into the persistent exploration texture.
    if (this.fogLayer) {
      if (revealAll) {
        this.fogLayer.updateVision(null, null);
      } else {
        this.fogLayer.updateVision(
          polygons.length > 0 ? polygons : null,
          fogKey,
        );
      }
    }
    this._renderOutline();
    return this.polygon;
  }

  /** Actor/token id that owns the fog exploration for a token. */
  _actorKeyFor(token) {
    if (!token) {
      return null;
    }
    if (
      this.tokenLayer &&
      typeof this.tokenLayer.actorKeyForToken === "function"
    ) {
      return this.tokenLayer.actorKeyForToken(token.combatantId);
    }
    if (typeof token.actorId === "string" && token.actorId !== "") {
      return token.actorId;
    }
    return token.combatantId || null;
  }

  /**
   * Hide the fog and darkness for a GM browsing without a selection, and turn
   * them back on for players or when a token's vision is being emulated.
   */
  _syncViewerPresentation(revealAll, fogKey) {
    if (this.fogLayer) {
      this.fogLayer.setVisible(!revealAll);
      if (!revealAll && fogKey) {
        this.fogLayer.setActiveActor(fogKey);
      }
    }
    if (this.lightLayer && typeof this.lightLayer.setRevealAll === "function") {
      this.lightLayer.setRevealAll(revealAll);
    }
  }

  /**
   * Is a world point inside the union of the current vision polygons? With a
   * GM reveal-all state the whole scene counts as visible.
   */
  contains(point) {
    if (this.polygons.length === 0) {
      return this.isGM;
    }
    return this.polygons.some((polygon) => pointInPolygon(point, polygon));
  }

  _renderOutline() {
    const graphics = this.outline;
    if (!graphics) {
      return;
    }
    graphics.clear();
    if (!this.showOutline || this.polygons.length === 0) {
      return;
    }
    for (const polygon of this.polygons) {
      const flat = [];
      for (const point of polygon) {
        flat.push(point.x, point.y);
      }
      graphics
        .poly(flat)
        .fill({ color: 0x66d9ff, alpha: 0.05 })
        .stroke({ color: 0x66d9ff, width: 1.5, alpha: 0.55 });
    }
  }

  clear() {
    this.polygon = null;
    this.polygons = [];
    this.observerEntries = [];
    this.visionOrigin = null;
    if (this.tokenLayer) {
      this.tokenLayer.applyVisionState(null);
    }
    this._syncViewerPresentation(false, null);
    if (this.fogLayer) {
      this.fogLayer.updateVision(null, null);
    }
    this._renderOutline();
  }
}
