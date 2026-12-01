import { Container, Graphics, Text, Ticker } from "pixi.js";

import SurfacesAndAuras from "@pf2e/core/src/Core/Rules/surfaces-and-auras.js";
import { pointInPolygon } from "./math.js";
import { computeEffectRingPositions } from "./effect-ring-layout.js";
import {
  conditionGlyph,
  conditionMaxStage,
  conditionStage,
} from "../ui/conditions.js";
import { getLanguage } from "../ui/i18n.js";
import { showToast } from "../ui/toast.js";

const PLAYER_COLOR = 0x3f8cff;
const ENEMY_COLOR = 0xe05252;
const NEUTRAL_COLOR = 0x9aa4b2;
const ACTIVE_RING = 0xffd166;

// Step 4.8.5: actor-linked token HP bar.
const HP_BAR_BACKGROUND = 0x161b24;
const HP_BAR_FRAME = 0x0b0e14;
const HP_BAR_GREEN = 0x4caf70;
const HP_BAR_YELLOW = 0xf2c94c;
const HP_BAR_RED = 0xe05252;
// Step 5.8: temporary HP are painted as a blue overlay from left to right.
const HP_BAR_TEMP = 0x4a90e2;

function clamp01(value) {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

function asFiniteCoordinate(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : 0;
}

/** `#4caf70` / `4caf70` / `#0f0` -> Pixi colour number. */
function colorToNumber(value, fallback) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value !== "string") {
    return fallback;
  }
  const match = value.trim().match(/^#?([0-9a-f]{6}|[0-9a-f]{3})$/i);
  if (!match) {
    return fallback;
  }
  let hex = match[1];
  if (hex.length === 3) {
    hex = hex
      .split("")
      .map((character) => character + character)
      .join("");
  }
  return parseInt(hex, 16);
}

/**
 * Renders combatant tokens and actor-linked scene tokens on the grid.
 *
 * Two token kinds share one container:
 *  - `combatant` tokens come from the authoritative `combatState` snapshot;
 *  - `actor` tokens are scene tokens created by dropping an actor card on the
 *    canvas (`room:create-token`) and carry a live HP bar fed from the actor's
 *    sheet (`actor.system.derived.hp` / `actor.system.attributes.hp`).
 *
 * The layer reacts to `room:state-update` through `setCombatState()` and to
 * `room:update-actor` / directory broadcasts through `setActors()`, so HP bars
 * repaint in real time without rebuilding the scene.
 */
export class TokenLayer extends Container {
  constructor(options = {}) {
    super();
    this.label = "tokens";

    this.cellSize = options.cellSize || 70;
    /** @type {Map<string, Container>} token id (combatant id or scene token id) -> container */
    this.tokens = new Map();
    /** @type {Map<string, object>} actor id -> directory actor entry */
    this.actors = new Map();
    /** Latest serialized combat state (`room:state-update`). */
    this.combatState = null;
    this.activeCombatantId = null;
    this.selectedId = null;
    this.selectedIds = new Set();
    this.dragToken = null;
    this.dragOffset = { x: 0, y: 0 };
    /** Original world/grid position captured when a drag starts (Step 5.1). */
    this.dragOrigin = null;
    /** Latest line-of-sight state pushed by `VisionLayer` (Step 5.2). */
    this.visionState = null;
    /**
     * Step 5.3: while a fog-of-war layer is active a player may only see tokens
     * inside the current LOS polygon. There is no "restore everything" state
     * for players anymore — explored-but-out-of-sight tokens stay hidden.
     */
    this.fogEnabled = false;
    /** A GM without a selected token sees every token (Step 5.4). */
    this.gmViewer = false;
    /** Called with the selected id whenever the selection changes. */
    this.onSelectionChange = null;
    /** Network bridge used by the circular condition badges (Step 5.8.1). */
    this.networkClient = null;
    /**
     * Step 7.1: `{ [memberId]: [tokenId, ...] }` as broadcast by the room.
     * The layer paints a reticle plus one colour pip per targeting player.
     */
    this.targetsByUser = {};
    /** @type {Map<string, {id:string,name:string,color:string}>} member id -> profile */
    this.targetUsers = new Map();
    /**
     * Step 7.4: translucent aura circles live under every token body. They are
     * repainted only on discrete events (movement / roster / effect changes).
     */
    // Must be a Graphics, not a Container: `_paintAuras` draws directly into
    // this object with `clear()/circle()/fill()/stroke()`.
    this.auraLayer = new Graphics();
    this.auraLayer.label = "auras";
    this.auraLayer.eventMode = "none";
    this.addChildAt(this.auraLayer, 0);
    /** Latest `evaluateSceneAuras` result for consumers (sheet/chat). */
    this.auraState = { activeAuras: [], membershipsByTokenId: {} };
    this.onAurasChange = null;
    /**
     * Floating combat text renders above fog/light. The main shell reparents
     * this container to the top of the world; keeping a local copy here means
     * the layer also works in isolation (tests, embedded scenes).
     */
    this.floatingTextLayer = new Container();
    this.floatingTextLayer.label = "floating-text";
    this.floatingTextLayer.eventMode = "none";
    this.addChild(this.floatingTextLayer);
  }

  setCellSize(cellSize) {
    this.cellSize = cellSize;
    for (const token of this.tokens.values()) {
      this._placeToken(token);
      this._paintToken(token);
    }
    this.refreshAuras();
  }

  // ------------------------------------------------------------- actor data

  /**
   * Replace the actor directory cache. Called after `joined`,
   * `session:snapshot`, `room:directories-update` and `room:update-actor`.
   */
  setActors(actors) {
    const next = new Map();
    if (Array.isArray(actors)) {
      for (const actor of actors) {
        if (actor && typeof actor.id === "string") {
          next.set(actor.id, actor);
        }
      }
    } else if (actors && typeof actors === "object") {
      for (const [id, actor] of Object.entries(actors)) {
        if (actor && typeof actor === "object") {
          next.set(id, actor);
        }
      }
    }
    this.actors = next;
    for (const token of this.tokens.values()) {
      if (token.kind === "actor") {
        this._paintActorToken(token);
      }
    }
    this.refreshAuras();
  }

  /** Merge one actor payload (focused `room:update-actor` broadcast). */
  upsertActor(actor) {
    if (!actor || typeof actor !== "object" || typeof actor.id !== "string") {
      return;
    }
    this.actors.set(actor.id, actor);
    for (const token of this.tokens.values()) {
      if (token.kind === "actor" && token.actorId === actor.id) {
        this._paintActorToken(token);
      }
    }
    this.refreshAuras();
  }

  /** Store the latest authoritative combat state and repaint actor tokens. */
  setCombatState(state) {
    this.combatState = state || null;
    this.activeCombatantId =
      state && state.encounter && state.encounter.activeCombatantId
        ? state.encounter.activeCombatantId
        : null;
    for (const token of this.tokens.values()) {
      if (token.kind === "actor") {
        this._paintActorToken(token);
      }
    }
    this.refreshAuras();
  }

  _combatantForActor(actorId) {
    if (!this.combatState || !Array.isArray(this.combatState.combatants)) {
      return null;
    }
    for (const combatant of this.combatState.combatants) {
      if (!combatant) {
        continue;
      }
      if (combatant.actorId === actorId || combatant.id === actorId) {
        return combatant;
      }
    }
    return null;
  }

  // ------------------------------------------------------------- auras (7.4)

  _tokenActor(token) {
    if (!token) {
      return null;
    }
    if (token.actorData && typeof token.actorData === "object") {
      return token.actorData;
    }
    const actorId =
      token.actorId ||
      (token.sceneToken && token.sceneToken.actorId) ||
      (token.combatantData && token.combatantData.actorId) ||
      null;
    if (!actorId) {
      return null;
    }
    return this.actors.get(actorId) || null;
  }

  _tokenDisposition(token, actor) {
    if (token.combatantData && token.combatantData.alliance === "enemy") {
      return -1;
    }
    if (token.combatantData && token.combatantData.alliance === "player") {
      return 1;
    }
    if (actor && actor.actorType === "npc") {
      return -1;
    }
    return 1;
  }

  _tokenWidthSquares(token, actor) {
    const explicit = Number(token.widthSquares);
    if (Number.isFinite(explicit) && explicit > 0) {
      return Math.trunc(explicit);
    }
    const size = String(
      (actor && actor.system && actor.system.traits && actor.system.traits.size
        ? actor.system.traits.size.value
        : null) ||
        (token.combatantData && token.combatantData.size) ||
        "med",
    ).toLowerCase();
    return SurfacesAndAuras.SIZE_TO_SQUARES[size] || 1;
  }

  _tokenElevation(token, actor) {
    const explicit = Number(token.elevation);
    if (Number.isFinite(explicit)) {
      return explicit;
    }
    const authored =
      actor && actor.system && actor.system.attributes
        ? Number(actor.system.attributes.elevation)
        : Number.NaN;
    return Number.isFinite(authored) ? authored : 0;
  }

  /** Movement/aura snapshot for one token (used by the ruler and hazards). */
  movementInfoFor(token) {
    if (!token) {
      return null;
    }
    const actor = this._tokenActor(token);
    return {
      id: token.actorTokenId || token.combatantId || null,
      actorId:
        (actor && actor.id) ||
        token.actorId ||
        (token.combatantData && token.combatantData.actorId) ||
        null,
      name:
        (actor && actor.name) ||
        (token.combatantData && token.combatantData.name) ||
        (token.sceneToken && token.sceneToken.name) ||
        token.combatantId ||
        "",
      gridX: token.gridX,
      gridY: token.gridY,
      widthSquares: this._tokenWidthSquares(token, actor),
      elevation: this._tokenElevation(token, actor),
      actor: actor,
    };
  }

  /** Info for the ruler: primary selected token, or null. */
  getSelectedTokenInfo() {
    const id =
      this.selectedId ||
      (this.selectedIds && this.selectedIds.size > 0
        ? Array.from(this.selectedIds)[0]
        : null);
    if (!id) {
      return null;
    }
    return this.movementInfoFor(this.tokens.get(id) || null);
  }

  _auraSnapshot() {
    const tokens = [];
    const tokenActorIds = {};
    for (const [id, token] of this.tokens) {
      const actor = this._tokenActor(token);
      const actorId = actor && actor.id ? actor.id : null;
      tokenActorIds[id] = actorId;
      tokens.push({
        id: id,
        gridX: token.gridX,
        gridY: token.gridY,
        widthSquares: this._tokenWidthSquares(token, actor),
        elevation: this._tokenElevation(token, actor),
        disposition: this._tokenDisposition(token, actor),
        actor: actor,
        name:
          (actor && actor.name) ||
          (token.combatantData && token.combatantData.name) ||
          id,
      });
    }
    return { tokens: tokens, tokenActorIds: tokenActorIds };
  }

  /**
   * Step 7.4: recompute aura coverage. Call this only on discrete events:
   * a token drop, roster/scene sync, or actor effect change. Never from the
   * Pixi ticker.
   */
  refreshAuras() {
    const snapshot = this._auraSnapshot();
    const result = SurfacesAndAuras.evaluateSceneAuras({
      tokens: snapshot.tokens,
      gridSize: this.cellSize,
    });
    this.auraState = {
      activeAuras: result.activeAuras,
      membershipsByTokenId: result.membershipsByTokenId,
      tokenActorIds: snapshot.tokenActorIds,
    };
    this._paintAuras();
    if (typeof this.onAurasChange === "function") {
      try {
        this.onAurasChange(this.auraState);
      } catch (error) {
        // A listener failure must never break token rendering.
      }
    }
    return this.auraState;
  }

  getAuraState() {
    return this.auraState;
  }

  _auraColor(token) {
    const actor = this._tokenActor(token);
    if (this._tokenDisposition(token, actor) < 0) {
      return ENEMY_COLOR;
    }
    return actor && actor.actorType === "npc" ? ENEMY_COLOR : PLAYER_COLOR;
  }

  _paintAuras() {
    const g = this.auraLayer;
    if (!g) {
      return;
    }
    g.clear();
    const pixelsPerFoot = this.cellSize / 5;
    for (const aura of this.auraState.activeAuras || []) {
      const source = this.tokens.get(aura.sourceTokenId);
      if (!source) {
        continue;
      }
      const appearance = aura.appearance || {};
      const color = colorToNumber(
        appearance.color || appearance.borderColor || appearance.fill,
        this._auraColor(source),
      );
      const radiusPixels = Math.max(
        this.cellSize / 2,
        (Number(aura.radius) || 0) * pixelsPerFoot,
      );
      g.circle(source.x, source.y, radiusPixels)
        .fill({ color: color, alpha: 0.06 })
        .stroke({
          color: color,
          width: Math.max(1.5, this.cellSize * 0.025),
          alpha: 0.38,
        });
    }
  }

  /**
   * Current/maximum HP from the linked actor. `system.derived.hp` is preferred
   * (it is always prepared by the sheet pipeline) with the raw
   * `system.attributes.hp` as a fallback for legacy payloads.
   */
  _resolveActorHp(actor) {
    const system = actor && actor.system ? actor.system : {};
    const derived = system.derived && system.derived.hp ? system.derived.hp : {};
    const attributes =
      system.attributes && system.attributes.hp ? system.attributes.hp : {};
    const rawValue =
      derived.value !== undefined && derived.value !== null
        ? derived.value
        : attributes.value;
    const rawMax =
      derived.max !== undefined && derived.max !== null
        ? derived.max
        : attributes.max;
    const rawTemp =
      derived.temp !== undefined && derived.temp !== null
        ? derived.temp
        : attributes.temp;
    const value = Number(rawValue);
    const max = Number(rawMax);
    const temp = Number(rawTemp);
    return {
      value: Number.isFinite(value) ? Math.max(0, value) : 0,
      max: Number.isFinite(max) ? Math.max(0, max) : 0,
      // Step 5.8: temporary HP are painted as a blue overlay on the HP bar.
      temp: Number.isFinite(temp) ? Math.max(0, temp) : 0,
    };
  }

  _colorForCombatant(combatant) {
    if (combatant.alliance === "player") {
      return PLAYER_COLOR;
    }
    if (combatant.alliance === "enemy") {
      return ENEMY_COLOR;
    }
    return NEUTRAL_COLOR;
  }

  _colorForActor(actor) {
    if (!actor) {
      return NEUTRAL_COLOR;
    }
    return actor.actorType === "npc" ? ENEMY_COLOR : PLAYER_COLOR;
  }

  _initials(name) {
    const text = typeof name === "string" && name.trim() !== "" ? name.trim() : "?";
    return text
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join("");
  }

  _label(radius, text) {
    const label = new Text({
      text: this._initials(text),
      style: {
        fill: 0xffffff,
        fontSize: Math.max(12, Math.round(radius * 0.85)),
        fontWeight: "600",
        fontFamily: "system-ui, sans-serif",
      },
    });
    label.anchor.set(0.5);
    return label;
  }

  /**
   * Step 8.3: compact elevation plate ("▲ 15 фт." / "▼ -10 фт."). It is
   * presentation-only, so it never takes pointer events and sits above the
   * condition ring, away from the HP bar.
   */
  _createElevationBadge() {
    const badge = new Container();
    badge.label = "token-elevation";
    badge.eventMode = "none";
    badge.interactiveChildren = false;

    const background = new Graphics();
    const label = new Text({
      text: "",
      style: {
        fill: 0xfff3d6,
        fontSize: 11,
        fontWeight: "700",
        fontFamily: "system-ui, sans-serif",
      },
    });
    label.anchor.set(0.5);
    label.eventMode = "none";

    badge.addChild(background, label);
    badge.background = background;
    badge.labelText = label;
    badge.visible = false;
    return badge;
  }

  _paintElevationBadge(token) {
    const badge = token && token.elevationBadge;
    if (!badge) {
      return;
    }
    const elevation = Math.trunc(Number(token.elevation) || 0);
    if (elevation === 0) {
      badge.visible = false;
      return;
    }

    const radius = this.cellSize * 0.38;
    const iconSize = Math.max(
      12,
      Math.min(22, Math.round(this.cellSize * 0.18)),
    );
    const feet = getLanguage() === "en" ? "ft." : "фт.";
    const text = (elevation > 0 ? "▲ " : "▼ ") + elevation + " " + feet;

    const label = badge.labelText;
    label.text = text;
    label.style.fontSize = Math.max(9, Math.min(13, Math.round(this.cellSize * 0.17)));

    const height = Math.max(14, Math.round(this.cellSize * 0.2));
    const width = Math.max(
      height,
      Math.ceil(label.width + Math.max(8, this.cellSize * 0.14)),
    );
    badge.background
      .clear()
      .roundRect(-width / 2, -height / 2, width, height, 4)
      .fill({ color: 0x11151d, alpha: 0.92 })
      .roundRect(-width / 2, -height / 2, width, height, 4)
      .stroke({
        color: elevation > 0 ? 0x8ecae6 : 0xe09f6a,
        width: 1,
        alpha: 0.9,
      });

    // Above the token and above every condition ring, never over the HP bar.
    const ringRadius = Math.max(
      radius,
      Number(token.effectRingRadius) || 0,
    );
    badge.position.set(
      0,
      -(ringRadius + iconSize / 2 + height / 2 + 8),
    );
    badge.visible = true;
  }

  // --------------------------------------------------------------- creation

  _createCombatantToken(combatant) {
    const container = new Container();
    container.label = "token:" + combatant.id;

    const radius = this.cellSize * 0.38;
    const body = new Graphics();
    body.circle(0, 0, radius).fill({ color: this._colorForCombatant(combatant), alpha: 0.92 });
    body.circle(0, 0, radius).stroke({ color: 0x0b0e14, width: 2, alpha: 0.9 });

    const label = this._label(radius, combatant.name);
    const reticle = new Graphics();
    reticle.label = "token-reticle";
    const elevationBadge = this._createElevationBadge();
    const effects = new Container();
    effects.label = "token-effects";
    effects.eventMode = "none";
    effects.interactiveChildren = false;

    container.addChild(body, reticle, label, elevationBadge, effects);
    container.body = body;
    container.reticle = reticle;
    container.labelText = label;
    container.elevationBadge = elevationBadge;
    container.effectsLayer = effects;
    container.kind = "combatant";
    container.combatantId = combatant.id;
    container.combatantData = combatant;
    container.elevation = 0;
    container.hidden = false;

    this.addChild(container);
    this.tokens.set(combatant.id, container);
    return container;
  }

  /** Create a scene token bound to a directory actor (Step 4.8.5). */
  _createActorToken(sceneToken) {
    const container = new Container();
    container.label = "token:" + sceneToken.id;

    const radius = this.cellSize * 0.38;
    const body = new Graphics();
    const label = this._label(radius, sceneToken.name || sceneToken.actorId);
    const reticle = new Graphics();
    reticle.label = "token-reticle";
    const hpBar = new Graphics();
    const elevationBadge = this._createElevationBadge();
    const effects = new Container();
    effects.label = "token-effects";
    effects.eventMode = "none";
    effects.interactiveChildren = false;

    container.addChild(body, reticle, label, hpBar, elevationBadge, effects);
    container.body = body;
    container.reticle = reticle;
    container.labelText = label;
    container.hpBar = hpBar;
    container.elevationBadge = elevationBadge;
    container.effectsLayer = effects;
    container.kind = "actor";
    container.combatantId = sceneToken.id;
    container.actorTokenId = sceneToken.id;
    container.actorId = sceneToken.actorId;
    container.actorToken = sceneToken;
    container.sceneToken = sceneToken;
    container.gridX = asFiniteCoordinate(sceneToken.gridX);
    container.gridY = asFiniteCoordinate(sceneToken.gridY);
    container.elevation = Math.trunc(Number(sceneToken.elevation) || 0);
    container.hidden = Boolean(sceneToken.hidden);

    this.addChild(container);
    this.tokens.set(sceneToken.id, container);
    return container;
  }

  // -------------------------------------------------------------- placement

  // NOTE: do not name this `_position`: Pixi's Container owns an internal
  // `_position` ObservablePoint on the instance, which would shadow the method.
  _placeToken(token) {
    const half = this.cellSize / 2;
    token.x = (token.gridX === undefined ? 0 : token.gridX) * this.cellSize + half;
    token.y = (token.gridY === undefined ? 0 : token.gridY) * this.cellSize + half;
  }

  // ---------------------------------------------------------------- painting

  _paintCombatantToken(token) {
    const combatant = token.combatantData;
    if (!combatant || !token.body) {
      return;
    }
    const radius = this.cellSize * 0.38;
    token.body.clear();
    token.body.circle(0, 0, radius).fill({
      color: this._colorForCombatant(combatant),
      alpha: combatant.defeated ? 0.35 : 0.92,
    });
    token.body.circle(0, 0, radius).stroke({ color: 0x0b0e14, width: 2, alpha: 0.9 });

    if (combatant.id === this.activeCombatantId) {
      token.body.circle(0, 0, radius + 4).stroke({ color: ACTIVE_RING, width: 3, alpha: 1 });
    }
    if (this.selectedIds.has(combatant.id)) {
      token.body.circle(0, 0, radius + 8).stroke({ color: 0xffffff, width: 3, alpha: 0.95 });
    }

    this._paintEffects(token);
    this._paintElevationBadge(token);
    this._paintReticle(token);
    token.baseAlpha = combatant.defeated ? 0.55 : 1;
    this._applyVisionToToken(token.combatantId, token);
  }

  _paintActorToken(token) {
    if (!token.body) {
      return;
    }
    const actor = this.actors.get(token.actorId) || null;
    const combatant = this._combatantForActor(token.actorId);
    const hp = this._resolveActorHp(actor);
    const radius = this.cellSize * 0.38;
    const defeated =
      (combatant && combatant.defeated) || (hp.max > 0 && hp.value <= 0);

    token.actorData = actor;
    token.combatantData = {
      id: token.actorId || token.actorTokenId,
      actorId: token.actorId,
      name: (actor && actor.name) || token.sceneToken?.name || token.actorId,
      alliance: actor && actor.actorType === "npc" ? "enemy" : "player",
      defeated: defeated,
    };

    token.labelText.text = this._initials(token.combatantData.name);
    token.labelText.style.fontSize = Math.max(12, Math.round(radius * 0.85));

    token.body.clear();
    token.body.circle(0, 0, radius).fill({
      color: this._colorForActor(actor),
      alpha: defeated ? 0.35 : 0.92,
    });
    token.body.circle(0, 0, radius).stroke({ color: 0x0b0e14, width: 2, alpha: 0.9 });

    const isActive = Boolean(
      combatant
        ? combatant.id === this.activeCombatantId
        : this.activeCombatantId === token.actorId,
    );
    if (isActive) {
      token.body.circle(0, 0, radius + 4).stroke({ color: ACTIVE_RING, width: 3, alpha: 1 });
    }
    if (this.selectedIds.has(token.actorTokenId)) {
      token.body.circle(0, 0, radius + 8).stroke({ color: 0xffffff, width: 3, alpha: 0.95 });
    }

    this._paintHpBar(token, hp, radius);
    this._paintEffects(token);
    this._paintElevationBadge(token);
    this._paintReticle(token);
    token.baseAlpha = defeated ? 0.55 : 1;
    this._applyVisionToToken(token.combatantId, token);
  }

  _paintHpBar(token, hp, radius) {
    const bar = token.hpBar;
    if (!bar) {
      return;
    }
    bar.clear();
    if (!(hp.max > 0)) {
      return;
    }

    const width = Math.max(18, this.cellSize * 0.76);
    const height = Math.max(5, Math.round(this.cellSize * 0.085));
    const x = -width / 2;
    const y = radius + Math.max(3, this.cellSize * 0.05);
    const ratio = clamp01(hp.value / hp.max);
    const color =
      ratio > 0.5 ? HP_BAR_GREEN : ratio > 0.25 ? HP_BAR_YELLOW : HP_BAR_RED;

    bar
      .roundRect(x, y, width, height, 2)
      .fill({ color: HP_BAR_BACKGROUND, alpha: 0.96 });

    if (ratio > 0) {
      bar
        .roundRect(x + 1, y + 1, Math.max(1, (width - 2) * ratio), height - 2, 1)
        .fill({ color: color, alpha: 1 });
    }

    // Temporary HP: blue overlay drawn left-to-right over the current HP. Its
    // width is `temp / max`, exactly like the Foundry token HP bar.
    const tempRatio = hp.temp > 0 ? clamp01(hp.temp / hp.max) : 0;
    if (tempRatio > 0) {
      bar
        .roundRect(
          x + 1,
          y + 1,
          Math.max(1, (width - 2) * tempRatio),
          height - 2,
          1,
        )
        .fill({ color: HP_BAR_TEMP, alpha: 1 });
    }

    bar
      .roundRect(x, y, width, height, 2)
      .stroke({ color: HP_BAR_FRAME, width: 2, alpha: 0.95 });
  }

  /**
   * Step 8.3: circular condition badges.
   *
   * Positions come from `computeEffectRingPositions`: the first icon starts at
   * the upper-left corner (-135°) and runs clockwise, and overflow rings expand
   * outward without overlapping the token centre. Every badge is purely
   * decorative: `eventMode = "none"` + `interactiveChildren = false` guarantee
   * that LMB selects/drags the token and RMB always reaches the Token HUD.
   */
  _paintEffects(token) {
    const layer = token.effectsLayer;
    if (!layer) {
      return;
    }
    layer.eventMode = "none";
    layer.interactiveChildren = false;
    for (const child of layer.removeChildren()) {
      child.destroy({ children: true });
    }

    const rows = this._conditionRows(token);
    if (rows.length === 0) {
      token.effectRingRadius = 0;
      return;
    }

    const radius = this.cellSize * 0.38;
    const iconSize = Math.max(
      12,
      Math.min(22, Math.round(this.cellSize * 0.18)),
    );
    const positions = computeEffectRingPositions({
      count: rows.length,
      tokenRadius: radius,
      iconSize: iconSize,
      gap: 3,
    });
    token.effectRingRadius = positions.length
      ? positions[positions.length - 1].radius
      : 0;

    rows.forEach((row, index) => {
      const position = positions[index];
      if (!position) {
        return;
      }
      const stage = conditionStage(row);

      const icon = new Container();
      icon.position.set(position.x, position.y);
      icon.label = "condition:" + row.value;
      icon.eventMode = "none";
      icon.interactiveChildren = false;

      const background = new Graphics();
      background
        .circle(0, 0, iconSize / 2)
        .fill({ color: 0x11151d, alpha: 0.94 })
        .circle(0, 0, iconSize / 2)
        .stroke({
          color: 0xf2c94c,
          width: Math.max(1, Math.round(iconSize * 0.07)),
          alpha: 0.9,
        });
      background.eventMode = "none";

      const glyph = new Text({
        text: conditionGlyph(row.value),
        style: {
          fill: 0xffffff,
          fontSize: Math.round(iconSize * 0.64),
          fontFamily:
            '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", system-ui, sans-serif',
          align: "center",
        },
      });
      glyph.anchor.set(0.5);
      glyph.eventMode = "none";

      icon.addChild(background, glyph);

      if (stage > 0) {
        const badge = new Container();
        badge.position.set(iconSize * 0.34, iconSize * 0.34);
        badge.eventMode = "none";
        badge.interactiveChildren = false;
        const badgeBackground = new Graphics();
        badgeBackground
          .circle(0, 0, iconSize * 0.28)
          .fill({ color: 0x0b0e14, alpha: 0.96 })
          .circle(0, 0, iconSize * 0.28)
          .stroke({ color: 0xffd166, width: 1, alpha: 0.8 });
        badgeBackground.eventMode = "none";
        const badgeText = new Text({
          text: String(stage),
          style: {
            fill: 0xfff3d6,
            fontSize: Math.max(8, Math.round(iconSize * 0.46)),
            fontWeight: "700",
            fontFamily: "system-ui, sans-serif",
          },
        });
        badgeText.anchor.set(0.5);
        badgeText.eventMode = "none";
        badge.addChild(badgeBackground, badgeText);
        icon.addChild(badge);
      }

      layer.addChild(icon);
    });
  }

  /** Normalized condition rows for an actor- or combatant-backed token. */
  _conditionRows(token) {
    let raw = null;
    if (token.kind === "actor") {
      const actor = this.actors.get(token.actorId);
      raw = actor && actor.system ? actor.system.conditions : null;
    } else {
      raw = token.combatantData ? token.combatantData.conditions : null;
    }
    if (!Array.isArray(raw)) {
      return [];
    }
    const rows = [];
    for (const entry of raw) {
      if (typeof entry === "string" && entry !== "") {
        rows.push({ value: entry, value2: 0 });
        continue;
      }
      if (!entry || typeof entry !== "object") {
        continue;
      }
      const value =
        typeof entry.value === "string"
          ? entry.value
          : entry.value && typeof entry.value === "object"
            ? String(entry.value.value || "")
            : "";
      if (value === "") {
        continue;
      }
      rows.push({ ...entry, value, value2: conditionStage(entry) });
    }
    return rows;
  }

  /**
   * LMB increments a valued condition, RMB decrements it and removes it when
   * the stage would become 0. Boolean conditions ignore LMB and are removed by
   * RMB. Changes are persisted through the actor directory contract so every
   * connected client repaints the same badges.
   */
  _changeConditionStage(token, value, direction) {
    const actorId =
      (token && token.actorId) ||
      (token && token.combatantData && token.combatantData.actorId) ||
      null;
    const actor = actorId ? this.actors.get(actorId) : null;
    if (!actor || !actor.system) {
      return false;
    }

    const conditions = Array.isArray(actor.system.conditions)
      ? actor.system.conditions.slice()
      : [];
    const index = conditions.findIndex((entry) => {
      if (!entry) {
        return false;
      }
      if (typeof entry === "string") {
        return entry === value;
      }
      const entryValue =
        typeof entry.value === "string" ? entry.value : entry.value?.value;
      return entryValue === value;
    });
    if (index < 0) {
      return false;
    }

    const maxStage = conditionMaxStage(value);
    if (direction > 0) {
      // Conditions without stages are not modified by LMB.
      if (maxStage <= 0) {
        return false;
      }
      const current = conditionStage(conditions[index]);
      if (current >= maxStage) {
        return false;
      }
      conditions[index] = {
        ...conditions[index],
        value,
        value2: current + 1,
      };
    } else {
      const current = conditionStage(conditions[index]);
      if (maxStage > 0 && current > 1) {
        conditions[index] = {
          ...conditions[index],
          value,
          value2: current - 1,
        };
      } else {
        conditions.splice(index, 1);
      }
    }

    const nextSystem = { ...actor.system, conditions };
    // Optimistic local repaint; the server broadcast confirms the same shape.
    this.upsertActor({ ...actor, system: nextSystem });

    if (!this.networkClient) {
      showToast("Нет соединения с сервером.");
      return true;
    }
    this.networkClient
      .updateActor(actorId, {
        system: nextSystem,
        items: Array.isArray(actor.items) ? actor.items : undefined,
      })
      .catch((error) => {
        this.upsertActor(actor);
        showToast(
          (error && error.message) || "Не удалось изменить состояние.",
          { kind: "error" },
        );
      });
    return true;
  }

  /** Resolve a token by token id, actor id or token container. */
  _resolveTokenTarget(target) {
    if (!target) {
      return null;
    }
    if (typeof target === "string") {
      return this.tokens.get(target) || this.tokenForActor(target);
    }
    if (target.combatantId && this.tokens.has(target.combatantId)) {
      return this.tokens.get(target.combatantId);
    }
    if (target.actorId) {
      return this.tokenForActor(target.actorId);
    }
    return target.x !== undefined ? target : null;
  }

  /** First token linked to a directory actor. */
  tokenForActor(actorId) {
    if (!actorId) {
      return null;
    }
    for (const token of this.tokens.values()) {
      if (token.actorId === actorId) {
        return token;
      }
      if (token.combatantData && token.combatantData.actorId === actorId) {
        return token;
      }
    }
    return null;
  }

  /**
   * Step 5.8.1: floating combat text. The label starts at the token centre,
   * rises by roughly one cell and fades out over 1.7 seconds. Positive values
   * are painted green by the caller, damage red.
   */
  showFloatingText(target, text, color = 0xffffff) {
    const token = this._resolveTokenTarget(target);
    const labelText = String(text === undefined || text === null ? "" : text);
    if (!token || labelText.trim() === "") {
      return null;
    }
    const layer = this.floatingTextLayer || this;
    const fontSize = Math.max(16, Math.round(this.cellSize * 0.28));
    const label = new Text({
      text: labelText,
      style: {
        fill: color,
        fontSize,
        fontWeight: "800",
        fontFamily: '"Signika", "Georgia", serif',
        stroke: {
          color: 0x0b0e14,
          width: Math.max(2, Math.round(fontSize * 0.14)),
        },
        align: "center",
      },
    });
    label.anchor.set(0.5);
    const startY = token.y - this.cellSize * 0.12;
    label.position.set(token.x, startY);
    layer.addChild(label);

    const duration = 1700;
    const rise = this.cellSize * 0.9;
    const start = Date.now();
    const tick = () => {
      const elapsed = Date.now() - start;
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - progress, 2);
      label.y = startY - rise * eased;
      label.alpha = Math.max(0, 1 - progress * progress);
      label.scale.set(1 + progress * 0.12);
      if (progress >= 1) {
        Ticker.shared.remove(tick);
        if (!label.destroyed) {
          label.destroy();
        }
      }
    };
    Ticker.shared.add(tick);
    if (typeof Ticker.shared.start === "function") {
      Ticker.shared.start();
    }
    return label;
  }

  _paintToken(token) {
    if (token.kind === "actor") {
      this._paintActorToken(token);
      return;
    }
    this._paintCombatantToken(token);
  }

  // ------------------------------------------------------------------ vision

  /** Enable/disable the fog-of-war token visibility rules (Step 5.3). */
  setFogEnabled(enabled) {
    this.fogEnabled = Boolean(enabled);
    if (this.visionState) {
      this.applyVisionState(this.visionState);
      return;
    }
    for (const [id, token] of this.tokens) {
      this._applyVisionToToken(id, token);
    }
  }

  /** Mark the current viewer as the GM (sees every token, dimmed off-LOS). */
  setGMViewer(isGM) {
    this.gmViewer = Boolean(isGM);
    if (this.visionState) {
      this.applyVisionState(this.visionState);
      return;
    }
    for (const [id, token] of this.tokens) {
      this._applyVisionToToken(id, token);
    }
  }

  /**
   * Apply the latest line-of-sight state (Step 5.2/8.1) together with the fog
   * of war rules (Step 5.3).
   *
   * `state = null` means "no token has an active LOS polygon". Without fog the
   * old behaviour is kept (everything visible). With fog enabled a player only
   * sees tokens that are inside the current polygon, therefore every other
   * token is hidden. A GM without a selection sees everything; while emulating
   * a selected token's vision the same LOS rule applies to foreign tokens.
   *
   * Step 8.1 extends the state with an explicit `visibilityByTokenId` map
   * produced by `TokenVision.checkTokenVisibility`. When present it wins over
   * the polygon test so multiple owned tokens can reveal different areas.
   */
  applyVisionState(state) {
    const polygon =
      state && Array.isArray(state.polygon) && state.polygon.length >= 3
        ? state.polygon
        : null;
    const polygons = Array.isArray(state?.polygons)
      ? state.polygons.filter(
          (entry) => Array.isArray(entry) && entry.length >= 3,
        )
      : [];
    const hasVisibilityMap = Boolean(
      state &&
        state.visibilityByTokenId &&
        typeof state.visibilityByTokenId === "object",
    );
    if (polygon || polygons.length > 0 || hasVisibilityMap || state?.revealAll) {
      this.visionState = {
        origin: state.origin || null,
        polygon: polygon,
        polygons: polygons.length > 0 ? polygons : polygon ? [polygon] : [],
        gmVision: Boolean(state.gmVision),
        revealAll: Boolean(state.revealAll),
        dimHidden: Boolean(state.dimHidden),
        visibilityByTokenId: hasVisibilityMap
          ? state.visibilityByTokenId
          : null,
      };
    } else {
      this.visionState = null;
    }
    for (const [id, token] of this.tokens) {
      this._applyVisionToToken(id, token);
    }
    return this.visionState;
  }

  _applyVisionToToken(id, token) {
    const state = this.visionState;
    const isSelected = this.selectedId !== null && id === this.selectedId;
    const isGM = this.gmViewer || Boolean(state && state.gmVision);
    const inside =
      state && state.polygon
        ? pointInPolygon({ x: token.x, y: token.y }, state.polygon)
        : false;
    const hasVisibilityMap = Boolean(
      state && state.visibilityByTokenId,
    );
    const explicitVisibility =
      state &&
      state.visibilityByTokenId &&
      Object.prototype.hasOwnProperty.call(state.visibilityByTokenId, id)
        ? state.visibilityByTokenId[id]
        : null;

    token.visionAlpha = 1;

    if (hasVisibilityMap) {
      // Step 8.1: per-token visibility across every owned observer. A GM
      // remains authoritative and always sees the map, with GM-hidden tokens
      // drawn translucent instead of disappearing. Missing entries fail
      // closed for players so a just-added token cannot flash into view.
      token.visionVisible = isGM
        ? true
        : Boolean(explicitVisibility && explicitVisibility.visible);
      if (isGM && state.dimHidden && this._isHiddenToken(token)) {
        token.visionAlpha = 0.5;
      }
    } else if (isSelected) {
      token.visionVisible = true;
      token.visionAlpha = 1;
    } else if (isGM) {
      // GM without a selection (or with the explicit GM-vision toggle) sees
      // everybody. When emulating a selected token's sight, foreign tokens
      // outside its LOS are hidden exactly like they are for a player.
      const revealAll = !state || Boolean(state.revealAll) || Boolean(state.gmVision);
      token.visionVisible = revealAll ? true : inside;
      token.visionAlpha =
        state && state.dimHidden && this._isHiddenToken(token) ? 0.5 : 1;
    } else if (this.fogEnabled) {
      // Fog of war: explored history is not enough. A foreign token is visible
      // only while it stands inside the current active LOS polygon.
      token.visionVisible = Boolean(state) && inside;
      token.visionAlpha = 1;
    } else if (!state) {
      token.visionVisible = true;
      token.visionAlpha = 1;
    } else {
      token.visionVisible = inside;
      token.visionAlpha = 1;
    }

    // Step 8.3: the "eye" flag is authoritative. Players never see a hidden
    // token; the GM always sees it, but at 50 % opacity.
    if (this._isHiddenToken(token)) {
      if (isGM) {
        token.visionVisible = true;
        token.visionAlpha = 0.5;
      } else {
        token.visionVisible = false;
        token.visionAlpha = 1;
      }
    }

    this._applyTokenPresentation(token);
  }

  /** GM-hidden token flag (scene token or actor record). */
  _isHiddenToken(token) {
    return Boolean(
      token?.hidden ||
        token?.sceneToken?.hidden ||
        token?.actorToken?.hidden ||
        token?.actorData?.hidden,
    );
  }

  /** Combine the paint alpha (defeated) with the vision alpha/visibility. */
  _applyTokenPresentation(token) {
    const baseAlpha = Number.isFinite(token.baseAlpha) ? token.baseAlpha : 1;
    const visionAlpha = Number.isFinite(token.visionAlpha)
      ? token.visionAlpha
      : 1;
    token.alpha = baseAlpha * visionAlpha;
    token.visible = token.visionVisible !== false;
  }

  _notifySelectionChange() {
    if (typeof this.onSelectionChange === "function") {
      this.onSelectionChange(this.selectedId);
    }
    // Step 8.3: React consumers (Top-Right Effects HUD) mirror the canvas
    // selection without re-rendering the React root from inside Pixi.
    if (typeof window !== "undefined" && typeof CustomEvent === "function") {
      window.dispatchEvent(
        new CustomEvent("pf2e:token-selection-change", {
          detail: { selectedIds: Array.from(this.selectedIds) },
        }),
      );
    }
  }

  // ------------------------------------------------- elevation & visibility (8.3)

  /** Current elevation in feet for a token id / container. */
  getTokenElevation(target) {
    const token = this._resolveTokenTarget(target);
    return token ? Math.trunc(Number(token.elevation) || 0) : 0;
  }

  /** True when the token is hidden from players (GM still sees it at alpha 0.5). */
  isTokenHidden(target) {
    const token = this._resolveTokenTarget(target);
    return token ? this._isHiddenToken(token) : false;
  }

  /**
   * Set the flying/standing elevation of a token. Pixi repaints immediately,
   * auras are recomputed, and the scene is scheduled for persistence.
   */
  setTokenElevation(target, elevation) {
    const token = this._resolveTokenTarget(target);
    if (!token) {
      return null;
    }
    const value = Math.trunc(Number(elevation));
    const normalized = Number.isFinite(value) ? value : 0;
    token.elevation = normalized;
    if (token.sceneToken) {
      token.sceneToken.elevation = normalized;
    }
    if (token.actorToken) {
      token.actorToken.elevation = normalized;
    }
    this._paintElevationBadge(token);
    this.refreshAuras();
    this._notifySceneChanged();
    return normalized;
  }

  /**
   * Hide a token from players. The GM keeps seeing it semi-transparent, while
   * players lose it immediately once the vision layer rebuilds.
   */
  setTokenHidden(target, hidden) {
    const token = this._resolveTokenTarget(target);
    if (!token) {
      return null;
    }
    const next = Boolean(hidden);
    token.hidden = next;
    if (token.sceneToken) {
      token.sceneToken.hidden = next;
    }
    if (token.actorToken) {
      token.actorToken.hidden = next;
    }
    this._applyVisionToToken(token.combatantId, token);
    this._notifySceneChanged();
    return next;
  }

  toggleTokenHidden(target) {
    const token = this._resolveTokenTarget(target);
    if (!token) {
      return null;
    }
    return this.setTokenHidden(token, !this._isHiddenToken(token));
  }

  _notifySceneChanged() {
    if (typeof window === "undefined" || typeof CustomEvent !== "function") {
      return;
    }
    window.dispatchEvent(new CustomEvent("pf2e:scene-canvas-changed"));
  }

  _updateAppearance(token, combatant) {
    token.combatantData = combatant;
    token.gridX = combatant.x;
    token.gridY = combatant.y;
    if (combatant.elevation !== undefined) {
      token.elevation = Math.trunc(Number(combatant.elevation) || 0);
    }
    if (combatant.hidden !== undefined) {
      token.hidden = Boolean(combatant.hidden);
    }
    if (token === this.dragToken) {
      // Keep the pointer-held position while a drag is in progress.
      this._paintCombatantToken(token);
      return;
    }
    this._placeToken(token);
    this._paintCombatantToken(token);
  }

  // -------------------------------------------------------------- syncing

  /** Reconcile combatant tokens with a session snapshot's combatant list. */
  sync(combatants, activeCombatantId) {
    const seen = new Set();
    this.activeCombatantId = activeCombatantId === undefined ? null : activeCombatantId;

    for (const combatant of combatants || []) {
      seen.add(combatant.id);
      const token = this.tokens.get(combatant.id) || this._createCombatantToken(combatant);
      this._updateAppearance(token, combatant);
    }

    for (const [id, token] of this.tokens) {
      if (token.kind === "combatant" && !seen.has(id)) {
        token.destroy({ children: true });
        this.tokens.delete(id);
        this.selectedIds.delete(id);
      }
    }

    // An actor token may be linked to the new active combatant.
    for (const token of this.tokens.values()) {
      if (token.kind === "actor") {
        this._paintActorToken(token);
      }
    }
    this.refreshAuras();
  }

  /**
   * Reconcile actor-linked scene tokens with `scenes[id].tokens`.
   *
   * Entries without an `actorId` are legacy combatant-position records and are
   * handled by `applyScenePositions()` instead.
   */
  syncActorTokens(list) {
    const seen = new Set();
    for (const entry of Array.isArray(list) ? list : []) {
      if (
        !entry ||
        typeof entry.id !== "string" ||
        typeof entry.actorId !== "string" ||
        entry.actorId === ""
      ) {
        continue;
      }
      seen.add(entry.id);
      let token = this.tokens.get(entry.id) || null;
      if (token && token.kind !== "actor") {
        continue;
      }
      if (!token) {
        token = this._createActorToken(entry);
      }
      token.sceneToken = entry;
      token.actorToken = entry;
      token.actorId = entry.actorId;
      token.elevation = Math.trunc(Number(entry.elevation) || 0);
      token.hidden = Boolean(entry.hidden);
      token.gridX = asFiniteCoordinate(entry.gridX);
      token.gridY = asFiniteCoordinate(entry.gridY);
      if (token !== this.dragToken) {
        this._placeToken(token);
      }
      this._paintActorToken(token);
    }

    for (const [id, token] of this.tokens) {
      if (token.kind === "actor" && !seen.has(id)) {
        token.destroy({ children: true });
        this.tokens.delete(id);
        this.selectedIds.delete(id);
      }
    }
    this.refreshAuras();
  }

  // ------------------------------------------------------------- targeting

  /**
   * Step 7.1: replace the room target map and repaint every reticle. The
   * canvas repaint happens directly on the Pixi tokens, never through React.
   */
  setTargets(targetsByUser) {
    this.targetsByUser =
      targetsByUser && typeof targetsByUser === "object" ? targetsByUser : {};
    for (const token of this.tokens.values()) {
      this._paintReticle(token);
    }
    return this.targetsByUser;
  }

  /** Update one member's target list optimistically. */
  applyTargetsForUser(memberId, tokenIds) {
    if (typeof memberId !== "string" || memberId === "") {
      return this.targetsByUser;
    }
    const next = { ...this.targetsByUser };
    if (Array.isArray(tokenIds) && tokenIds.length > 0) {
      next[memberId] = tokenIds.slice();
    } else {
      delete next[memberId];
    }
    return this.setTargets(next);
  }

  /** Roster colours for the target pips (member id -> profile). */
  setTargetUsers(users) {
    const next = new Map();
    for (const user of Array.isArray(users) ? users : []) {
      if (!user || typeof user.id !== "string") {
        continue;
      }
      next.set(user.id, {
        id: user.id,
        name: user.name || user.id,
        color: user.color || "#f2c94c",
      });
    }
    this.targetUsers = next;
    for (const token of this.tokens.values()) {
      this._paintReticle(token);
    }
    return this.targetUsers;
  }

  /** Player profiles currently holding this token as a target. */
  targetingUsersForToken(tokenId) {
    if (typeof tokenId !== "string") {
      return [];
    }
    const result = [];
    for (const [memberId, ids] of Object.entries(this.targetsByUser || {})) {
      if (!Array.isArray(ids) || ids.indexOf(tokenId) === -1) {
        continue;
      }
      result.push(
        this.targetUsers.get(memberId) || {
          id: memberId,
          name: memberId,
          color: "#f2c94c",
        },
      );
    }
    return result;
  }

  /**
   * Tactical targeting reticle: four corner brackets plus one coloured pip per
   * player targeting the token. Drawn on its own Graphics so body repaints
   * (HP/selection/vision) never erase it.
   */
  _paintReticle(token) {
    const reticle = token.reticle;
    if (!reticle) {
      return;
    }
    reticle.clear();

    const tokenId = token.actorTokenId || token.combatantId;
    const users = this.targetingUsersForToken(tokenId);
    if (users.length === 0) {
      return;
    }

    const radius = this.cellSize * 0.38 + Math.max(7, this.cellSize * 0.1);
    const arm = Math.max(6, this.cellSize * 0.16);
    const strokeWidth = Math.max(2, this.cellSize * 0.035);
    const primary = colorToNumber(users[0].color, 0xff4d4d);

    // Corner brackets. A corner at (sx, sy) opens toward the token centre.
    const corners = [
      [-1, -1, 1, 1],
      [1, -1, -1, 1],
      [-1, 1, 1, -1],
      [1, 1, -1, -1],
    ];
    for (const [sx, sy, dx, dy] of corners) {
      const cx = sx * radius;
      const cy = sy * radius;
      reticle
        .moveTo(cx, cy + dy * arm)
        .lineTo(cx, cy)
        .lineTo(cx + dx * arm, cy)
        .stroke({ color: primary, width: strokeWidth, alpha: 0.95 });
    }

    // One pip per targeting player, centred above the reticle.
    const pipRadius = Math.max(2.5, this.cellSize * 0.045);
    const gap = pipRadius * 2.6;
    const rowWidth = (users.length - 1) * gap;
    users.forEach((user, index) => {
      const x = -rowWidth / 2 + index * gap;
      const y = -radius - pipRadius * 2.2;
      reticle
        .circle(x, y, pipRadius)
        .fill({ color: colorToNumber(user.color, 0xffffff), alpha: 1 })
        .circle(x, y, pipRadius)
        .stroke({ color: 0x0b0e14, width: 1, alpha: 0.9 });
    });
  }

  // ------------------------------------------------------------ hit testing

  /** Topmost token whose body contains a world-space point. */
  tokenAt(worldPoint) {
    const radius = this.cellSize * 0.38;
    const list = Array.from(this.tokens.values());
    for (let index = list.length - 1; index >= 0; index -= 1) {
      const token = list[index];
      if (Math.hypot(worldPoint.x - token.x, worldPoint.y - token.y) <= radius) {
        return token;
      }
    }
    return null;
  }

  selectToken(combatantId) {
    this.selectTokens(combatantId ? [combatantId] : []);
    return this.selectedId ? this.tokens.get(this.selectedId) || null : null;
  }

  selectTokens(combatantIds) {
    const previous = Array.from(this.selectedIds);
    this.selectedIds = new Set(
      (combatantIds || []).filter((id) => this.tokens.has(id)),
    );
    this.selectedId = this.selectedIds.size
      ? Array.from(this.selectedIds)[this.selectedIds.size - 1]
      : null;
    const toRepaint = new Set([...previous, ...this.selectedIds]);
    for (const id of toRepaint) {
      const token = this.tokens.get(id);
      if (token && token !== this.dragToken) {
        this._paintToken(token);
      }
    }
    // Re-evaluate visibility for the new selection before the vision layer
    // rebuilds the polygon for this token.
    if (this.visionState) {
      this.applyVisionState(this.visionState);
    }
    this._notifySelectionChange();
    return this.selectedIds;
  }

  isSelected(combatantId) {
    return this.selectedIds.has(combatantId);
  }

  /** True when the selected id belongs to an actor-linked scene token. */
  isActorToken(id) {
    const token = this.tokens.get(id);
    return Boolean(token && token.kind === "actor");
  }

  /**
   * Step 5.8: directory actor id linked to a token (scene token or combatant).
   * Used by the double-click sheet opener and the token HUD.
   */
  actorIdForToken(tokenOrId) {
    const token =
      typeof tokenOrId === "string" ? this.tokens.get(tokenOrId) : tokenOrId;
    if (!token) {
      return null;
    }
    if (typeof token.actorId === "string" && token.actorId !== "") {
      return token.actorId;
    }
    const combatant = token.combatantData;
    if (
      combatant &&
      typeof combatant.actorId === "string" &&
      combatant.actorId !== ""
    ) {
      return combatant.actorId;
    }
    return null;
  }

  /**
   * Stable exploration key for a token (Step 5.4 per-actor fog).
   *
   * Actor-linked tokens use the directory actor id; unlinked combatant tokens
   * fall back to their token/combatant id so each token still owns its own
   * explored area.
   */
  actorKeyForToken(id) {
    const token = this.tokens.get(id);
    if (!token) {
      return null;
    }
    if (typeof token.actorId === "string" && token.actorId !== "") {
      return token.actorId;
    }
    const combatant = token.combatantData;
    if (
      combatant &&
      typeof combatant.actorId === "string" &&
      combatant.actorId !== ""
    ) {
      return combatant.actorId;
    }
    return token.combatantId || null;
  }

  /** Tokens whose circular body intersects the marquee rectangle. */
  tokensInRect(rect) {
    const radius = this.cellSize * 0.38;
    const result = [];
    for (const token of this.tokens.values()) {
      if (
        token.x - radius <= rect.x + rect.width &&
        token.x + radius >= rect.x &&
        token.y - radius <= rect.y + rect.height &&
        token.y + radius >= rect.y
      ) {
        result.push(token);
      }
    }
    return result;
  }

  selectInRect(rect) {
    const tokens = this.tokensInRect(rect);
    this.selectTokens(tokens.map((token) => token.combatantId));
    return tokens;
  }

  /** Remove the selected tokens from the local canvas. Returns their ids. */
  deleteSelected() {
    const ids = Array.from(this.selectedIds);
    if (ids.length === 0) {
      return [];
    }
    for (const id of ids) {
      const token = this.tokens.get(id);
      if (token) {
        token.destroy({ children: true });
        this.tokens.delete(id);
      }
    }
    this.selectedIds = new Set();
    this.selectedId = null;
    this.dragToken = null;
    this.dragOrigin = null;
    this._notifySelectionChange();
    this.refreshAuras();
    return ids;
  }

  clearSelection() {
    return this.selectTokens([]);
  }

  /** JSON-safe token records for the active scene canvas. */
  serializeScene() {
    const result = [];
    for (const token of this.tokens.values()) {
      if (token.kind === "actor") {
        result.push({
          id: token.actorTokenId,
          actorId: token.actorId,
          gridX: Number.isFinite(token.gridX) ? token.gridX : 0,
          gridY: Number.isFinite(token.gridY) ? token.gridY : 0,
          elevation: Math.trunc(Number(token.elevation) || 0),
          hidden: Boolean(token.hidden),
        });
        continue;
      }
      result.push({
        combatantId: token.combatantId,
        gridX: Number.isFinite(token.gridX) ? token.gridX : 0,
        gridY: Number.isFinite(token.gridY) ? token.gridY : 0,
        elevation: Math.trunc(Number(token.elevation) || 0),
        hidden: Boolean(token.hidden),
      });
    }
    return result;
  }

  /** Restore scene-saved combatant positions after the combatant sync. */
  applyScenePositions(list) {
    if (!Array.isArray(list) || list.length === 0) {
      return;
    }
    const saved = new Map();
    for (const entry of list) {
      if (
        entry &&
        typeof entry.combatantId === "string" &&
        Number.isFinite(entry.gridX) &&
        Number.isFinite(entry.gridY)
      ) {
        saved.set(entry.combatantId, entry);
      }
    }
    for (const token of this.tokens.values()) {
      if (token.kind === "actor") {
        continue;
      }
      const position = saved.get(token.combatantId);
      if (!position) {
        continue;
      }
      token.gridX = position.gridX;
      token.gridY = position.gridY;
      if (position.elevation !== undefined) {
        token.elevation = Math.trunc(Number(position.elevation) || 0);
        if (token.combatantData) {
          token.combatantData.elevation = token.elevation;
        }
      }
      if (position.hidden !== undefined) {
        token.hidden = Boolean(position.hidden);
      }
      if (token.combatantData) {
        token.combatantData.x = position.gridX;
        token.combatantData.y = position.gridY;
      }
      if (token !== this.dragToken) {
        this._placeToken(token);
      }
      this._paintElevationBadge(token);
      this._applyVisionToToken(token.combatantId, token);
    }
    this.refreshAuras();
  }

  // ------------------------------------------------------------------ drag

  /**
   * Start dragging the token under the cursor. Returns the token or null.
   * The interaction layer pauses the camera drag while this gesture runs.
   */
  beginDrag(worldPoint) {
    const token = this.tokenAt(worldPoint);
    if (!token) {
      return null;
    }
    this.selectToken(token.combatantId);
    this.dragToken = token;
    this.dragOffset = {
      x: worldPoint.x - token.x,
      y: worldPoint.y - token.y,
    };
    // Snapshot the starting cell so a blocked drop can snap back exactly.
    this.dragOrigin = {
      x: token.x,
      y: token.y,
      gridX: token.gridX,
      gridY: token.gridY,
    };
    return token;
  }

  updateDrag(worldPoint) {
    if (!this.dragToken) {
      return;
    }
    this.dragToken.x = worldPoint.x - this.dragOffset.x;
    this.dragToken.y = worldPoint.y - this.dragOffset.y;
  }

  /** World-space center where the token currently sits (start of the drag). */
  dragStartCenter() {
    if (!this.dragToken || !this.dragOrigin) {
      return null;
    }
    return { x: this.dragOrigin.x, y: this.dragOrigin.y };
  }

  /**
   * Center of the grid cell the token would land on for a drop at
   * `worldPoint`. Used by the collision check before coordinates are changed.
   */
  dragTargetCenter(worldPoint) {
    const cell = this._dropCell(worldPoint);
    if (!cell) {
      return null;
    }
    return {
      x: cell.col * this.cellSize + this.cellSize / 2,
      y: cell.row * this.cellSize + this.cellSize / 2,
      col: cell.col,
      row: cell.row,
    };
  }

  _dropCell(worldPoint) {
    const token = this.dragToken;
    if (!token) {
      return null;
    }
    const x = worldPoint ? worldPoint.x - this.dragOffset.x : token.x;
    const y = worldPoint ? worldPoint.y - this.dragOffset.y : token.y;
    return {
      col: Math.floor(x / this.cellSize),
      row: Math.floor(y / this.cellSize),
      x: x,
      y: y,
    };
  }

  /**
   * Abort the current drag and restore the token to its pre-drag cell
   * (Step 5.1 blocked movement). No scene data is mutated.
   */
  cancelDrag() {
    const token = this.dragToken;
    if (!token) {
      return null;
    }
    const origin = this.dragOrigin;
    if (origin) {
      token.x = origin.x;
      token.y = origin.y;
      token.gridX = origin.gridX;
      token.gridY = origin.gridY;
      this._placeToken(token);
      this._paintToken(token);
    }
    this.dragToken = null;
    this.dragOrigin = null;
    return token;
  }

  /** Drop the dragged token on the nearest cell. */
  endDrag(worldPoint) {
    const token = this.dragToken;
    if (!token) {
      return null;
    }
    const cell = this._dropCell(worldPoint);
    token.x = cell.x;
    token.y = cell.y;
    const col = cell.col;
    const row = cell.row;
    token.gridX = col;
    token.gridY = row;
    this.dragToken = null;
    this.dragOrigin = null;
    this._placeToken(token);
    if (token.kind === "actor") {
      if (token.sceneToken) {
        token.sceneToken.gridX = col;
        token.sceneToken.gridY = row;
      }
      this._paintActorToken(token);
    } else if (token.combatantData) {
      token.combatantData.x = col;
      token.combatantData.y = row;
    }
    // Step 7.4: a completed step is the only movement moment that recomputes
    // aura coverage (never the Pixi ticker).
    this.refreshAuras();
    return { token: token, col: col, row: row };
  }

  get draggingToken() {
    return this.dragToken !== null;
  }

  clear() {
    this.dragToken = null;
    this.dragOrigin = null;
    this.selectedId = null;
    this.selectedIds = new Set();
    this.visionState = null;
    for (const token of this.tokens.values()) {
      token.destroy({ children: true });
    }
    this.tokens.clear();
    this._notifySelectionChange();
    this.refreshAuras();
  }
}
