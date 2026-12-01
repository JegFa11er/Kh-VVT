"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");

const core = require("@pf2e/core");
const roles = require("../auth/roles.js");

const Encounter = core.Encounter;
const Combatant = core.Combatant;
const GridMap = core.Grid.GridMap;
// `State.EventBus` is the event-bus namespace; it also exposes the
// CombatEventBus constructor directly for hosts that want the class.
const EventBusNamespace = core.State.EventBus;
const CombatEventBus =
  EventBusNamespace.CombatEventBus || EventBusNamespace.EventBus || EventBusNamespace;
const Serializer = core.State.Serializer;
const Actions = core.Actions;
const Initiative = core.Initiative;
const PrepareData = core.Actor.PrepareData;
const AttackResolution = core.Rules.AttackResolution;
const BasicActions = core.Rules.BasicActions;
const CritsShieldFastHealing = core.Rules.CritsShieldFastHealing;
const Damage = core.Rules.Damage;
const DamageApplication = core.Rules.DamageApplication;
const DyingAndRecovery = core.Rules.DyingAndRecovery;
const EffectDuration = core.Rules.EffectDuration;
const LinkedEffects = core.Rules.LinkedEffects;
const EndOfTurnAndRolls = core.Rules.EndOfTurnAndRolls;
const SurfacesAndAuras = core.Rules.SurfacesAndAuras;

const SESSION_STATUS = Object.freeze({
  LOBBY: "lobby",
  RUNNING: "running",
  FINISHED: "finished",
});

// Player-list colours. The GM always gets Foundry's gold accent so the
// facilitator is immediately recognisable in the roster.
const GM_COLOR = "#f2c94c";
const PLAYER_COLORS = [
  "#4caf70",
  "#3b9eff",
  "#e03131",
  "#a855f7",
  "#ff8a3d",
  "#20c4c4",
  "#e05fa8",
  "#8bc34a",
];

function randomPlayerColor() {
  return PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)];
}

const CHAT_VISIBILITIES = Object.freeze(["public", "gm", "blind", "self"]);
const MAX_CHAT_TEXT_LENGTH = 4000;
const MAX_CHAT_IMAGE_LENGTH = 500;
// Step 7.1: one player can hold a handful of targets at once. The cap keeps a
// hostile client from storing an unbounded list in the room snapshot.
const MAX_TARGETS_PER_USER = 32;
const MAX_ATTACK_TARGETS = 24;
const MAX_COMBAT_CONDITIONS = 40;
// Step 7.2: damage metadata and Basic Save requests are client-supplied but
// strictly validated before they reach the chat log.
const MAX_DAMAGE_TOTAL = 10000;
const MAX_DAMAGE_TRAITS = 20;
const DAMAGE_TYPE_PATTERN = /^[a-z][a-z-]*$/;

// Character-sheet directories (Step 4.5). These are intentionally in-memory
// stubs for now: the UI can create folders and entries, and every room client
// re-renders from the broadcast snapshot.
const DIRECTORY_KINDS = Object.freeze(["scenes", "actors", "items", "journals"]);
const DIRECTORY_KIND_ALIASES = Object.freeze({
  scene: "scenes",
  scenes: "scenes",
  actor: "actors",
  actors: "actors",
  item: "items",
  items: "items",
  journal: "journals",
  journals: "journals",
});
const MAX_DIRECTORY_NAME_LENGTH = 120;
// Phase 12.4: Foundry-style scene and grid configuration defaults.
const DEFAULT_SCENE_SETTINGS = Object.freeze({
  gridType: "square",
  gridSize: 100,
  gridDistance: 5,
  gridUnits: "ft",
  gridLineWidth: 1,
  gridColor: "#000000",
  gridAlpha: 0.2,
  width: 1920,
  height: 1080,
  padding: 0,
  offsetX: 0,
  offsetY: 0,
  backgroundColor: "#0b0d11",
});
const SCENE_GRID_TYPES = new Set(["square", "gridless", "hex-odd", "hex-even"]);
// Step 4.8: a character sheet may carry a large `system` payload. Cap it so a
// malicious/broken client cannot bloat session.json or the write queue.
const MAX_ACTOR_SYSTEM_BYTES = 256 * 1024;
// Step 4.8: every scene owns a canvas payload. Arrays are capped so a broken
// client cannot exhaust the persistence queue with an unbounded object list.
const MAX_SCENE_OBJECTS = 4000;
// Step 5.3: fog of war is persisted as a Base64 PNG of the accumulated
// RenderTexture. Cap it so a broken client cannot bloat session.json.
const MAX_FOG_DATA_LENGTH = 8 * 1024 * 1024;
const FOG_DATA_URL_PATTERN = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
// Step 5.4: reserved key that keeps a pre-5.4 flat scene texture available as
// a fallback while the world migrates to per-actor exploration.
const FOG_SCENE_FALLBACK_KEY = "__scene__";
// Step 6.9: terrain/effect rectangles. A surface is always grid-aligned, so the
// server stores integer cell coordinates instead of free-floating pixels.
const SURFACE_TYPES = Object.freeze({
  DIFFICULT: "difficult",
  GREATER: "greater",
  HAZARDOUS: "hazardous",
});
const SURFACE_TYPE_SET = new Set(Object.values(SURFACE_TYPES));
const MAX_SURFACE_FORMULA_LENGTH = 60;
const MAX_SURFACE_DAMAGE_TYPE_LENGTH = 40;
const MAX_SURFACE_SIZE_CELLS = 1000;
// Step 8.2: measured area templates (burst / emanation / cone / line).
const TEMPLATE_SHAPES = Object.freeze({
  BURST: "burst",
  EMANATION: "emanation",
  CONE: "cone",
  LINE: "line",
});
const TEMPLATE_SHAPE_SET = new Set(Object.values(TEMPLATE_SHAPES));
const MAX_TEMPLATE_COORDINATE = 1000;
const MAX_TEMPLATE_DISTANCE_FEET = 1000;
const MAX_TEMPLATE_WIDTH_FEET = 100;
const MAX_TEMPLATE_SOURCE_CELLS = 1000;
const MAX_TEMPLATE_OWNER_LENGTH = 80;

// Phase 6.1: Foundry-compatible ownership matrix. Every actor stores
// `ownership = { default: 0, [userId]: 3 }`; the GM always resolves to 3.
const OWNERSHIP_LEVELS = Object.freeze({
  NONE: 0,
  LIMITED: 1,
  OBSERVER: 2,
  OWNER: 3,
});

function normalizeOwnershipLevel(value) {
  const level = Number(value);
  if (!Number.isInteger(level) || level < OWNERSHIP_LEVELS.NONE) {
    return OWNERSHIP_LEVELS.NONE;
  }
  return level > OWNERSHIP_LEVELS.OWNER ? OWNERSHIP_LEVELS.OWNER : level;
}

function normalizeOwnership(raw) {
  const source =
    raw !== null && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const result = { default: normalizeOwnershipLevel(source.default) };
  for (const [key, value] of Object.entries(source)) {
    if (key === "default" || key === "") {
      continue;
    }
    result[key] = normalizeOwnershipLevel(value);
  }
  return result;
}

// Step 4.7: room data survives a server restart. The server passes an explicit
// `dataFile`; direct sessions (tests, embedders) stay purely in memory unless
// they opt in, and the public save/load methods still default to this path.
const DEFAULT_SESSION_FILE = path.join(
  __dirname,
  "..",
  "..",
  "data",
  "session.json",
);
const SESSION_FILE_VERSION = 1;

function normalizeDirectoryKind(kind) {
  if (typeof kind !== "string") {
    return null;
  }
  return DIRECTORY_KIND_ALIASES[kind.trim().toLowerCase()] || null;
}

function normalizeHexColor(value) {
  if (typeof value !== "string") {
    return null;
  }
  const color = value.trim();
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color.toLowerCase() : null;
}

function boundedNumber(value, min, max, fallback, integer = false) {
  const size = Number(value);
  if (!Number.isFinite(size)) {
    return fallback;
  }
  const normalized = integer ? Math.round(size) : size;
  return Math.max(min, Math.min(max, normalized));
}

/** Normalize all persisted scene settings, preserving defaults for absent keys. */
function normalizeSceneSettings(raw, base = DEFAULT_SCENE_SETTINGS) {
  const source = raw !== null && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const defaults = base || DEFAULT_SCENE_SETTINGS;
  const gridType = source.gridType === undefined
    ? defaults.gridType
    : SCENE_GRID_TYPES.has(source.gridType) ? source.gridType : DEFAULT_SCENE_SETTINGS.gridType;
  const gridColor = source.gridColor === undefined
    ? defaults.gridColor
    : normalizeHexColor(source.gridColor) || DEFAULT_SCENE_SETTINGS.gridColor;
  const backgroundColor = source.backgroundColor === undefined
    ? defaults.backgroundColor
    : normalizeHexColor(source.backgroundColor) || DEFAULT_SCENE_SETTINGS.backgroundColor;
  return {
    gridType: gridType,
    gridSize: boundedNumber(source.gridSize, 20, 400, defaults.gridSize, true),
    gridDistance: boundedNumber(source.gridDistance, 1, 100, defaults.gridDistance),
    gridUnits: typeof source.gridUnits === "string"
      ? source.gridUnits.trim().slice(0, 16)
      : defaults.gridUnits,
    gridLineWidth: boundedNumber(source.gridLineWidth, 1, 4, defaults.gridLineWidth, true),
    gridColor: gridColor,
    gridAlpha: boundedNumber(source.gridAlpha, 0, 1, defaults.gridAlpha),
    width: boundedNumber(source.width, 200, 16000, defaults.width, true),
    height: boundedNumber(source.height, 200, 16000, defaults.height, true),
    padding: boundedNumber(source.padding, 0, 0.5, defaults.padding),
    offsetX: boundedNumber(source.offsetX, -4000, 4000, defaults.offsetX, true),
    offsetY: boundedNumber(source.offsetY, -4000, 4000, defaults.offsetY, true),
    backgroundColor: backgroundColor,
  };
}

/**
 * Grid coordinates are non-negative integers. The client snaps the drop point
 * to the cell before sending it; the server still clamps hostile/broken input.
 */
function normalizeGridCoordinate(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return 0;
  }
  return Math.max(0, Math.min(1000, Math.trunc(number)));
}

function clonePlainData(value) {
  return JSON.parse(JSON.stringify(value));
}

function createEmptyDirectories() {
  const directories = {};
  for (const kind of DIRECTORY_KINDS) {
    directories[kind] = { folders: [], entries: [] };
  }
  return directories;
}

/** Shape of the canvas payload stored per scene (Step 4.8 / Step 6.9). */
function createEmptySceneCanvas() {
  return Object.assign({}, DEFAULT_SCENE_SETTINGS, {
    walls: [],
    drawings: [],
    lights: [],
    tokens: [],
    surfaces: [],
    templates: [],
  });
}

function cloneSceneObjectList(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .slice(0, MAX_SCENE_OBJECTS)
    .filter(function (item) {
      return item !== null && typeof item === "object" && !Array.isArray(item);
    })
    .map(clonePlainData);
}

/** Step 8.3: elevation is a bounded integer, hidden is a boolean. */
function normalizeTokenElevation(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return 0;
  }
  return Math.trunc(Math.max(-100000, Math.min(100000, number)));
}

/**
 * Scene tokens keep their authored fields but always expose `elevation` and
 * `hidden`, so persistence, broadcasts and the client contract stay uniform.
 */
function sanitizeTokenList(value) {
  return cloneSceneObjectList(value).map(function (token) {
    const result = Object.assign({}, token);
    result.elevation = normalizeTokenElevation(
      result.elevation !== undefined ? result.elevation : result.elevationFt,
    );
    result.hidden = Boolean(result.hidden);
    delete result.elevationFt;
    return result;
  });
}

/** Positive cell count (a surface must always cover at least one cell). */
function normalizeSurfaceDimension(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return 1;
  }
  return Math.max(1, Math.min(MAX_SURFACE_SIZE_CELLS, Math.trunc(number)));
}

/**
 * Step 6.9: damage formulas are deliberately restricted to dice/arithmetic
 * characters. Anything else is discarded instead of being echoed back into the
 * chat/roll pipeline.
 */
function normalizeSurfaceDamageFormula(value) {
  if (typeof value !== "string") {
    return "";
  }
  const trimmed = value.trim();
  if (trimmed === "" || trimmed.length > MAX_SURFACE_FORMULA_LENGTH) {
    return "";
  }
  return /^[0-9dD+\-*/()\s]+$/.test(trimmed) ? trimmed : "";
}

function normalizeSurfaceDamageType(value) {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed === "") {
    return null;
  }
  return trimmed.slice(0, MAX_SURFACE_DAMAGE_TYPE_LENGTH);
}

/**
 * Coerce a client/disk surface into `{ id, type, gridX, gridY, width, height,
 * damageFormula, damageType }`. Invalid types are rejected (`null`); an empty
 * id is preserved so `createSurface` can assign the next server sequence.
 */
function sanitizeSurface(raw) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const type = typeof raw.type === "string" ? raw.type.trim() : "";
  if (!SURFACE_TYPE_SET.has(type)) {
    return null;
  }
  return {
    id:
      typeof raw.id === "string" && raw.id.trim() !== ""
        ? raw.id.trim().slice(0, 80)
        : "",
    type: type,
    gridX: normalizeGridCoordinate(raw.gridX),
    gridY: normalizeGridCoordinate(raw.gridY),
    width: normalizeSurfaceDimension(raw.width),
    height: normalizeSurfaceDimension(raw.height),
    damageFormula: normalizeSurfaceDamageFormula(raw.damageFormula),
    damageType: normalizeSurfaceDamageType(raw.damageType),
  };
}

function sanitizeSurfaceList(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  const result = [];
  for (const raw of value.slice(0, MAX_SCENE_OBJECTS)) {
    const surface = sanitizeSurface(raw);
    if (surface && surface.id !== "") {
      result.push(surface);
    }
  }
  return result;
}

/** Grid-space coordinate for a template origin (fractions allowed for lines). */
function normalizeTemplateCoordinate(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return 0;
  }
  return Math.max(
    0,
    Math.min(MAX_TEMPLATE_COORDINATE, Math.round(number * 100) / 100),
  );
}

function normalizeTemplateDistance(value, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return fallback;
  }
  return Math.max(
    5,
    Math.min(MAX_TEMPLATE_DISTANCE_FEET, Math.round(number / 5) * 5),
  );
}

function normalizeTemplateDirection(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return 0;
  }
  const normalized = ((number % 360) + 360) % 360;
  return Math.round(normalized * 10) / 10;
}

function normalizeTemplateWidth(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return 5;
  }
  return Math.max(5, Math.min(MAX_TEMPLATE_WIDTH_FEET, Math.round(number / 5) * 5));
}

function normalizeTemplateSourceBox(raw) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  return {
    x: Math.max(
      0,
      Math.min(
        MAX_TEMPLATE_COORDINATE,
        Math.trunc(Number(raw.x) || 0),
      ),
    ),
    y: Math.max(
      0,
      Math.min(
        MAX_TEMPLATE_COORDINATE,
        Math.trunc(Number(raw.y) || 0),
      ),
    ),
    w: Math.max(
      1,
      Math.min(MAX_TEMPLATE_SOURCE_CELLS, Math.trunc(Number(raw.w) || 1)),
    ),
    h: Math.max(
      1,
      Math.min(MAX_TEMPLATE_SOURCE_CELLS, Math.trunc(Number(raw.h) || 1)),
    ),
  };
}

/**
 * Step 8.2: coerce a client/disk measured template into the persisted shape.
 * The origin is stored in grid units (never pixels) so changing the scene grid
 * size keeps the same area. Invalid shapes are rejected.
 */
function sanitizeTemplate(raw) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const shape = typeof raw.shape === "string" ? raw.shape.trim().toLowerCase() : "";
  if (!TEMPLATE_SHAPE_SET.has(shape)) {
    return null;
  }
  return {
    id:
      typeof raw.id === "string" && raw.id.trim() !== ""
        ? raw.id.trim().slice(0, 80)
        : "",
    shape: shape,
    originX: normalizeTemplateCoordinate(raw.originX),
    originY: normalizeTemplateCoordinate(raw.originY),
    distanceFeet: normalizeTemplateDistance(
      raw.distanceFeet,
      shape === "line" ? 30 : shape === "burst" ? 20 : 15,
    ),
    directionDeg: normalizeTemplateDirection(raw.directionDeg),
    widthFeet: normalizeTemplateWidth(raw.widthFeet),
    sourceBox: normalizeTemplateSourceBox(raw.sourceBox),
    includesSelf: Boolean(raw.includesSelf),
    ownerId:
      typeof raw.ownerId === "string"
        ? raw.ownerId.trim().slice(0, MAX_TEMPLATE_OWNER_LENGTH)
        : "",
    color: normalizeHexColor(raw.color),
  };
}

function sanitizeTemplateList(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  const result = [];
  for (const raw of value.slice(0, MAX_SCENE_OBJECTS)) {
    const template = sanitizeTemplate(raw);
    if (template && template.id !== "") {
      result.push(template);
    }
  }
  return result;
}

/** Coerce arbitrary client data into the scene-canvas contract. */
function sanitizeSceneCanvas(raw) {
  const source =
    raw !== null && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return Object.assign({}, normalizeSceneSettings(source), {
    walls: cloneSceneObjectList(source.walls),
    drawings: cloneSceneObjectList(source.drawings),
    lights: cloneSceneObjectList(source.lights),
    tokens: sanitizeTokenList(source.tokens),
    surfaces: sanitizeSurfaceList(source.surfaces),
    templates: sanitizeTemplateList(source.templates),
  });
}

/**
 * Step 5.3: validate an encoded fog-of-war texture.
 *
 * The client sends the output of `renderer.extract.base64(fogTexture)`, i.e. a
 * PNG data URL. `null`/empty is a valid "no exploration" value.
 */
function sanitizeFogExploration(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  if (typeof value !== "string") {
    throw new TypeError("Fog exploration must be a PNG data URL string.");
  }
  const dataUrl = value.trim();
  if (dataUrl === "") {
    return null;
  }
  if (!FOG_DATA_URL_PATTERN.test(dataUrl)) {
    throw new TypeError("Fog exploration must be a PNG data URL.");
  }
  if (dataUrl.length > MAX_FOG_DATA_LENGTH) {
    throw new RangeError("Fog exploration payload is too large.");
  }
  return dataUrl;
}

/** Tolerant variant used for data coming from disk. */
function sanitizePersistedFog(value) {
  try {
    return sanitizeFogCollection(value);
  } catch (error) {
    return null;
  }
}

/**
 * Step 5.4: a scene stores exploration per actor:
 * `scenes[id].fogExploration = { [actorId]: dataUrl }`. Older sessions stored
 * one flat PNG string; both shapes are accepted here and by the client.
 */
function sanitizeFogCollection(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  if (typeof value === "string") {
    return sanitizeFogExploration(value);
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("Fog exploration must be a PNG or an actor map.");
  }
  const result = {};
  for (const [actorId, dataUrl] of Object.entries(value)) {
    if (typeof actorId !== "string" || actorId === "") {
      continue;
    }
    const fog = sanitizeFogExploration(dataUrl);
    if (fog !== null) {
      result[actorId] = fog;
    }
  }
  return Object.keys(result).length > 0 ? result : null;
}

/** Validate and deep-copy a player character sheet payload (Step 4.8). */
function sanitizeActorSystem(raw) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new TypeError("Actor system must be an object.");
  }
  let serialized;
  try {
    serialized = JSON.stringify(raw);
  } catch (error) {
    throw new TypeError("Actor system must be JSON-serializable.");
  }
  if (typeof serialized !== "string") {
    throw new TypeError("Actor system must be JSON-serializable.");
  }
  if (serialized.length > MAX_ACTOR_SYSTEM_BYTES) {
    throw new RangeError("Actor system payload is too large.");
  }
  return JSON.parse(serialized);
}

/**
 * Step 4.8.1: the actor's embedded item collection (class features,
 * spellcasting entries, ...). Kept as a deep-copied, JSON-serializable array.
 */
function sanitizeActorItems(raw) {
  if (raw === undefined || raw === null) {
    return [];
  }
  if (!Array.isArray(raw)) {
    throw new TypeError("Actor items must be an array.");
  }
  let serialized;
  try {
    serialized = JSON.stringify(raw);
  } catch (error) {
    throw new TypeError("Actor items must be JSON-serializable.");
  }
  if (typeof serialized !== "string") {
    throw new TypeError("Actor items must be JSON-serializable.");
  }
  if (serialized.length > MAX_ACTOR_SYSTEM_BYTES) {
    throw new RangeError("Actor items payload is too large.");
  }
  return JSON.parse(serialized);
}

/** Coerce a persisted directory tree back into the expected shape. */
function mergeDirectories(raw) {  const directories = createEmptyDirectories();
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return directories;
  }
  for (const kind of DIRECTORY_KINDS) {
    const source = raw[kind];
    if (source === null || typeof source !== "object") {
      continue;
    }
    if (Array.isArray(source.folders)) {
      directories[kind].folders = source.folders
        .filter(function (folder) {
          return folder !== null && typeof folder === "object";
        })
        .map(function (folder) {
          const copy = clonePlainData(folder);
          copy.color = normalizeHexColor(copy.color);
          copy.sortMode = copy.sortMode === "alpha" ? "alpha" : "manual";
          return copy;
        });
    }
    if (Array.isArray(source.entries)) {
      directories[kind].entries = source.entries
        .filter(function (entry) {
          return entry !== null && typeof entry === "object";
        })
        .map(function (entry) {
          const copy = clonePlainData(entry);
          if (kind === "journals" && !Array.isArray(copy.pages)) {
            copy.pages = [];
          }
          if (kind === "actors") {
            copy.ownership = normalizeOwnership(copy.ownership);
          }
          if (kind === "scenes") {
            Object.assign(copy, normalizeSceneSettings(copy));
            copy.img =
              typeof copy.img === "string" && copy.img.trim() !== ""
                ? copy.img.trim()
                : null;
          }
          return copy;
        });
    }
  }
  return directories;
}

/** Highest numeric suffix in ids such as `chat-12` or `page-3`. */
function maxSequenceFrom(ids, pattern) {
  let max = 0;
  for (const id of ids) {
    const match = pattern.exec(String(id || ""));
    if (match) {
      const value = Number.parseInt(match[1], 10);
      if (Number.isInteger(value) && value > max) {
        max = value;
      }
    }
  }
  return max;
}

const GM_ONLY_ACTIONS = new Set(["roll-initiative"]);

const ACTORLESS_ACTIONS = new Set(["end-turn", "roll-initiative"]);

const TARGET_ACTIONS = new Set([
  "strike",
  "trip",
  "shove",
  "grapple",
]);

const SUPPORTED_ACTIONS = new Set([
  "stride",
  "step",
  "strike",
  "cast-spell",
  "raise-shield",
  "take-cover",
  "trip",
  "shove",
  "grapple",
  "stand",
  "escape",
  "end-turn",
  "roll-initiative",
]);

function asNonEmptyString(value) {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function resolveActorId(command, payload) {
  const candidates = [
    payload.combatantId,
    payload.actorId,
    payload.combatant && payload.combatant.id,
    payload.actor && payload.actor.id,
    command.combatantId,
    command.actorId,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate !== "") {
      return candidate;
    }
  }
  return null;
}

function resolveCombatantRef(combatants, ref) {
  if (typeof ref === "string" && ref !== "") {
    return combatants.get(ref) || null;
  }
  if (ref !== null && typeof ref === "object") {
    return combatants.get(ref.id) || null;
  }
  return null;
}

function resolveTarget(combatants, payload) {
  return (
    resolveCombatantRef(combatants, payload.targetId) ||
    resolveCombatantRef(combatants, payload.target)
  );
}

function normalizeCell(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "string") {
    const parts = value.split(",");
    if (parts.length === 2) {
      const x = Number(parts[0]);
      const y = Number(parts[1]);
      if (Number.isInteger(x) && Number.isInteger(y)) {
        return { x: x, y: y };
      }
    }
    return null;
  }
  if (typeof value === "object") {
    if (Number.isInteger(value.x) && Number.isInteger(value.y)) {
      return { x: value.x, y: value.y };
    }
  }
  return null;
}

function finiteInteger(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : fallback;
}

/**
 * Step 5.6: sheet initiative intent.
 *
 * Read the modifier for the actor's chosen initiative statistic. The sheet
 * stores pure modifiers (`system.perception.mod`, `system.saves.reflex.mod`,
 * `system.skills.stealth.mod`), and `prepareActorData` guarantees they exist.
 */
function initiativeModifierForSystem(system, statistic) {
  const key = String(statistic || "perception").trim().toLowerCase();
  if (key === "perception") {
    return finiteInteger(system && system.perception && system.perception.mod, 0);
  }
  const save = system && system.saves ? system.saves[key] : null;
  if (save && typeof save === "object") {
    return finiteInteger(save.mod, 0);
  }
  const skill = system && system.skills ? system.skills[key] : null;
  if (skill && typeof skill === "object") {
    return finiteInteger(skill.mod, 0);
  }
  return finiteInteger(system && system.perception && system.perception.mod, 0);
}

/**
 * Turn live event payloads into JSON-safe log payloads. Core payloads can
 * contain Combatant instances (and their event buses), so cycles and
 * non-serializable values are replaced instead of being sent over the wire.
 */
function sanitizeLogPayload(value, seen, depth) {
  if (value === null || value === undefined) {
    return null;
  }
  const valueType = typeof value;
  if (
    valueType === "number" ||
    valueType === "string" ||
    valueType === "boolean"
  ) {
    return value;
  }
  if (valueType === "function" || valueType === "symbol" || valueType === "bigint") {
    return null;
  }
  if (depth >= 5) {
    return "[MaxDepth]";
  }
  if (seen.has(value)) {
    return "[Circular]";
  }
  seen.add(value);

  let result;
  if (Array.isArray(value)) {
    result = value.map(function (entry) {
      return sanitizeLogPayload(entry, seen, depth + 1);
    });
  } else {
    result = {};
    for (const key of Object.keys(value)) {
      if (key === "eventBus" || key === "_bus") {
        continue;
      }
      const child = value[key];
      if (typeof child === "function") {
        continue;
      }
      result[key] = sanitizeLogPayload(child, seen, depth + 1);
    }
  }

  seen.delete(value);
  return result;
}

function payloadLabel(payload) {
  if (!payload || typeof payload !== "object") {
    return "";
  }
  return (
    payload.activeName ||
    payload.combatantName ||
    payload.actorName ||
    payload.attackerName ||
    payload.targetName ||
    payload.name ||
    payload.combatantId ||
    payload.actorId ||
    payload.attackerId ||
    payload.targetId ||
    payload.activeId ||
    ""
  );
}

function formatLogMessage(type, payload) {
  const label = payloadLabel(payload);
  switch (type) {
    case "combatant:moved": {
      const distance =
        payload && Number.isFinite(payload.costFeet) ? payload.costFeet : 0;
      return (label || "Combatant") + " moved " + distance + " ft.";
    }
    case "combatant:damaged": {
      const amount =
        payload && Number.isFinite(payload.damageDealt)
          ? payload.damageDealt
          : payload && Number.isFinite(payload.amount)
            ? payload.amount
            : 0;
      return (label || "Combatant") + " took " + amount + " damage.";
    }
    case "condition:added":
      return (
        (label || (payload && payload.combatantId) || "Combatant") +
        " gained " +
        String((payload && (payload.condition || payload.conditionName)) || "a condition") +
        "."
      );
    case "condition:removed":
      return (
        (label || (payload && payload.combatantId) || "Combatant") +
        " lost " +
        String((payload && (payload.condition || payload.conditionName)) || "a condition") +
        "."
      );
    case "turn:changed":
      return payload && payload.activeName
        ? "Turn " +
            String(payload.round === undefined ? "" : payload.round) +
            ": " +
            payload.activeName +
            " acts."
        : "Turn advanced.";
    case "round:started":
      return "Round " + String(payload && payload.round) + " started.";
    case "reaction:triggered":
      return (
        (label || "A combatant") + " triggered a reaction."
      );
    case "hazard:triggered":
      return (label || "A hazard") + " triggered.";
    case "hazard:disabled":
      return (label || "A hazard") + " was disabled.";
    case "room:started":
      return "Encounter started.";
    case "room:finished":
      return "Encounter finished.";
    case "room:token-assigned":
      return (
        String((payload && payload.playerId) || "A player") +
        " was assigned " +
        String((payload && payload.combatantId) || "a combatant") +
        "."
      );
    default:
      return type + (label ? " (" + label + ")" : "");
  }
}

function normalizeChatVisibility(value) {
  return CHAT_VISIBILITIES.indexOf(value) === -1 ? "public" : value;
}

function normalizeChatImage(value) {
  if (typeof value !== "string") {
    return null;
  }
  const image = value.trim();
  if (image === "" || image.length > MAX_CHAT_IMAGE_LENGTH) {
    return null;
  }
  if (image.startsWith("/uploads/")) {
    return image;
  }
  if (/^https?:\/\//i.test(image)) {
    return image;
  }
  return null;
}

const CHAT_CARD_TYPES = Object.freeze([
  "spell-card",
  "attack-card",
  "damage-card",
  "surface-hazard",
  "recovery-reminder",
  "recovery-check",
  "basic-action-card",
  "end-of-turn",
  "effect-expired",
  "fast-healing",
]);
const CHAT_CARD_SAVE_TYPES = Object.freeze(["fortitude", "reflex", "will"]);
const BASIC_ACTION_DC_TYPES = Object.freeze([
  "fortitude",
  "reflex",
  "will",
  "perception",
  "deception",
]);
const CHAT_CARD_OUTCOME_KEYS = Object.freeze([
  "critFailure",
  "failure",
  "success",
  "critSuccess",
]);

function clampChatCardInteger(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.trunc(number)));
}

function trimChatCardText(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

/** Normalize a PF2e damage-type slug (`fire`, `slashing`, ...). */
function normalizeChatDamageType(value) {
  const text = trimChatCardText(value, 40).toLowerCase();
  if (text === "" || !DAMAGE_TYPE_PATTERN.test(text)) {
    return null;
  }
  return text;
}

/** Normalize the attack/spell traits that can bypass IWR (silver, magical...). */
function normalizeChatDamageTraits(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  const result = [];
  const seen = new Set();
  for (const entry of value.slice(0, MAX_DAMAGE_TRAITS)) {
    const trait = trimChatCardText(entry, 40).toLowerCase();
    if (trait === "" || !DAMAGE_TYPE_PATTERN.test(trait) || seen.has(trait)) {
      continue;
    }
    seen.add(trait);
    result.push(trait);
  }
  return result;
}

/**
 * Step 7.2: normalized `{ total, type, traits }` damage metadata.
 *
 * `input` may be the explicit `damage` object sent by the client; when it is
 * absent but the message contains a non-d20 dice roll (or a damage card), the
 * rolled total is attached automatically.
 */
function normalizeChatDamage(value, dice, card) {
  const raw =
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? value
      : null;

  const isDamageRoll =
    Boolean(
      card &&
        (card.damageFormula ||
          card.damageType ||
          card.type === "damage-card"),
    ) ||
    Boolean(dice && !dice.keep && (dice.sides !== 20 || dice.count > 1));

  if (!raw && !isDamageRoll) {
    return null;
  }

  let total =
    raw && raw.total !== undefined ? Number(raw.total) : Number.NaN;
  if (!Number.isFinite(total) && dice) {
    total = Number(dice.total);
  }
  if (!Number.isFinite(total)) {
    return null;
  }

  const type =
    (raw ? normalizeChatDamageType(raw.type) : null) ||
    (card ? normalizeChatDamageType(card.damageType) : null) ||
    "untyped";
  const traits = normalizeChatDamageTraits(
    raw && raw.traits !== undefined
      ? raw.traits
      : card
        ? card.damageTraits
        : [],
  );

  return {
    total: Math.min(MAX_DAMAGE_TOTAL, Math.max(0, Math.trunc(total))),
    type: type,
    traits: traits,
  };
}

/**
 * Step 7.2: `{ type, basic, dc }` save metadata. The old card shape
 * (`saveType` + `dc`) remains supported.
 */
function normalizeChatSave(value, card) {
  const raw =
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? value
      : {};
  const saveType = trimChatCardText(
    raw.type || raw.saveType || (card && card.saveType),
    32,
  ).toLowerCase();
  const dc = Number(
    raw.dc !== undefined ? raw.dc : card ? card.dc : Number.NaN,
  );
  const basic =
    raw.basic !== undefined
      ? Boolean(raw.basic)
      : Boolean(card && card.basicSave);

  if (
    CHAT_CARD_SAVE_TYPES.indexOf(saveType) === -1 ||
    !Number.isFinite(dc) ||
    dc <= 0
  ) {
    return null;
  }

  return {
    type: saveType,
    basic: basic,
    dc: Math.trunc(dc),
  };
}

/**
 * Phase 10.3: end-of-turn chat payload.
 *
 * `{ frightened: { previous, next, removed }, persistent: [{ formula,
 * damageType, finalDamage, dc, flatRoll, recovered }], totalDamage }`.
 * The server builds it from the authoritative tick; clients only render it.
 */
function normalizeEndOfTurnCard(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  let frightened = null;
  if (
    value.frightened !== null &&
    typeof value.frightened === "object" &&
    !Array.isArray(value.frightened)
  ) {
    const previous = clampChatCardInteger(value.frightened.previous, 0, 99, 0);
    const next = clampChatCardInteger(value.frightened.next, 0, 99, 0);
    if (previous > 0) {
      frightened = {
        previous: previous,
        next: next,
        removed: Boolean(value.frightened.removed) || next <= 0,
      };
    }
  }

  const persistent = [];
  if (Array.isArray(value.persistent)) {
    for (const entry of value.persistent.slice(0, 20)) {
      if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
        continue;
      }
      const formula = trimChatCardText(entry.formula, 40);
      if (formula === "") {
        continue;
      }
      persistent.push({
        id: trimChatCardText(entry.id, 80) || null,
        label: trimChatCardText(entry.label, 120) || null,
        formula: formula,
        damageType: normalizeChatDamageType(entry.damageType) || "untyped",
        rawDamage: clampChatCardInteger(entry.rawDamage, 0, MAX_DAMAGE_TOTAL, 0),
        finalDamage: clampChatCardInteger(entry.finalDamage, 0, MAX_DAMAGE_TOTAL, 0),
        immune: Boolean(entry.immune),
        weaknessApplied: clampChatCardInteger(
          entry.weaknessApplied,
          0,
          MAX_DAMAGE_TOTAL,
          0,
        ),
        resistanceApplied: clampChatCardInteger(
          entry.resistanceApplied,
          0,
          MAX_DAMAGE_TOTAL,
          0,
        ),
        dc: clampChatCardInteger(entry.dc, 1, 100, 15),
        flatRoll: clampChatCardInteger(entry.flatRoll, 1, 20, 1),
        recovered: Boolean(entry.recovered),
      });
    }
  }

  if (frightened === null && persistent.length === 0) {
    return null;
  }

  return {
    name: trimChatCardText(value.name, 200) || null,
    actorId: trimChatCardText(value.actorId, 200) || null,
    frightened: frightened,
    persistent: persistent,
    totalDamage: clampChatCardInteger(value.totalDamage, 0, MAX_DAMAGE_TOTAL, 0),
  };
}

/** Normalize a chat card's `notes` (RuleElement: Note collected by the sheet). */
function normalizeChatNotes(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  const result = [];
  for (const entry of value.slice(0, 20)) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      continue;
    }
    const title = trimChatCardText(entry.title, 160);
    const text = trimChatCardText(entry.text, 1000);
    if (title === "" && text === "") {
      continue;
    }
    result.push({
      title: title || null,
      text: text,
      outcome: Array.isArray(entry.outcome)
        ? entry.outcome.map((outcome) => trimChatCardText(outcome, 32)).slice(0, 4)
        : null,
      sourceItemId: trimChatCardText(entry.sourceItemId, 200) || null,
    });
  }
  return result;
}

/**
 * Step 5.6 / 7.2: interactive chat cards.
 *
 * A spell/attack card is stored next to the text so every client can render the
 * save-DC, damage and healing buttons. The server validates the shape (the
 * payload comes from a client) and drops anything it does not recognise.
 */
function normalizeChatCard(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const type = trimChatCardText(value.type, 32).toLowerCase();
  if (CHAT_CARD_TYPES.indexOf(type) === -1) {
    return null;
  }
  const saveSource =
    value.save !== null &&
    typeof value.save === "object" &&
    !Array.isArray(value.save)
      ? value.save
      : null;
  const dc = Number(
    saveSource && saveSource.dc !== undefined ? saveSource.dc : value.dc,
  );
  const saveType = trimChatCardText(
    saveSource
      ? saveSource.type || saveSource.saveType
      : value.saveType,
    32,
  ).toLowerCase();
  const outcomeKey = trimChatCardText(value.outcomeKey, 32);
  return {
    type: type,
    spellId: trimChatCardText(value.spellId, 200) || null,
    // Keep an authoritative BAM id on usage cards so clients can resolve the
    // matching localized rule summary from the core registry.
    actionId:
      type === "basic-action-card"
        ? BasicActions.getActionById(
            trimChatCardText(value.actionId, 64).toLowerCase(),
          )?.id || null
        : trimChatCardText(value.actionId, 64).toLowerCase() || null,
    actorId: trimChatCardText(value.actorId, 200) || null,
    name: trimChatCardText(value.name, 200) || null,
    glyph: trimChatCardText(value.glyph, 8) || null,
    dc: Number.isFinite(dc) && dc > 0 ? Math.trunc(dc) : null,
    saveType:
      CHAT_CARD_SAVE_TYPES.indexOf(saveType) === -1 ? null : saveType,
    basicSave: Boolean(
      saveSource && saveSource.basic !== undefined
        ? saveSource.basic
        : value.basicSave,
    ),
    damageFormula: trimChatCardText(value.damageFormula, 120) || null,
    damageType: normalizeChatDamageType(value.damageType),
    damageTraits: normalizeChatDamageTraits(value.damageTraits),
    surfaceIds: Array.isArray(value.surfaceIds)
      ? value.surfaceIds
          .map((id) => trimChatCardText(id, 120))
          .filter((id) => id !== "")
          .slice(0, 20)
      : [],
    description: trimChatCardText(value.description, 2000) || "",
    // Phase 11.2: expired-effect notice (`effectName` + `name` = actor).
    effectName: trimChatCardText(value.effectName, 200) || null,
    // Phase 9.1: Recovery Check reminder/result metadata.
    dying: clampChatCardInteger(value.dying, 0, 4, null),
    wounded: clampChatCardInteger(value.wounded, 0, 3, null),
    doomed: clampChatCardInteger(value.doomed, 0, 3, null),
    d20: clampChatCardInteger(value.d20, 1, 20, null),
    newDying: clampChatCardInteger(value.newDying, 0, 4, null),
    newWounded: clampChatCardInteger(value.newWounded, 0, 3, null),
    maxDying: clampChatCardInteger(value.maxDying, 1, 4, null),
    outcomeKey:
      CHAT_CARD_OUTCOME_KEYS.indexOf(outcomeKey) === -1 ? null : outcomeKey,
    stabilized: Boolean(value.stabilized),
    dead: Boolean(value.dead),
    // Phase 10.3: Frightened decay + Persistent Damage ticks.
    endOfTurn: normalizeEndOfTurnCard(value.endOfTurn),
    // Phase 11.4: start-of-turn Fast Healing / Regeneration report.
    healed: clampChatCardInteger(value.healed, 0, MAX_DAMAGE_TOTAL, null),
    previousHp: clampChatCardInteger(value.previousHp, 0, MAX_DAMAGE_TOTAL, null),
    nextHp: clampChatCardInteger(value.nextHp, 0, MAX_DAMAGE_TOTAL, null),
    maxHp: clampChatCardInteger(value.maxHp, 0, MAX_DAMAGE_TOTAL, null),
    fastHealingType: trimChatCardText(value.fastHealingType, 32) || null,
    // Phase 11.5: sheet-collected RuleElement Notes and the spell cast rank.
    notes: normalizeChatNotes(value.notes),
    castRank: clampChatCardInteger(value.castRank, 0, 10, null),
  };
}

/**
 * Phase 11.4: roll the critical damage expression produced by
 * `Rules.CritsShieldFastHealing.buildCritDamageSpec()`:
 *
 *   (1d8+4)*2+1d8        — deadly weapon
 *   (2d12+4)*2+1d12      — fatal weapon with Striking
 *   (1d12+4)*2+1d12+2d8  — fatal + deadly (both extra dice after doubling)
 *
 * The base block is doubled first; every deadly/fatal die is added once.
 */
function parseCritDiceCommand(text) {
  if (typeof text !== "string") {
    return null;
  }
  const match = text.match(
    /\/r(?:oll)?\s+\(\s*(\d{1,3})\s*d\s*(\d{1,4})\s*(?:([+-])\s*(\d{1,4}))?\s*\)\s*\*\s*2((?:\s*\+\s*\d{1,3}\s*d\s*\d{1,4})*)/i,
  );
  if (!match) {
    return null;
  }

  const count = Number(match[1]);
  const sides = Number(match[2]);
  if (
    !Number.isInteger(count) ||
    !Number.isInteger(sides) ||
    count < 1 ||
    count > 100 ||
    sides < 2 ||
    sides > 1000
  ) {
    return null;
  }

  const modifier = match[3]
    ? Number(match[4]) * (match[3] === "-" ? -1 : 1)
    : 0;
  const extras = [];
  const extraPattern = /\+\s*(\d{1,3})\s*d\s*(\d{1,4})/gi;
  let extraMatch = extraPattern.exec(match[5] || "");
  while (extraMatch) {
    const extraCount = Number(extraMatch[1]);
    const extraSides = Number(extraMatch[2]);
    if (
      !Number.isInteger(extraCount) ||
      !Number.isInteger(extraSides) ||
      extraCount < 1 ||
      extraCount > 100 ||
      extraSides < 2 ||
      extraSides > 1000
    ) {
      return null;
    }
    extras.push({ count: extraCount, sides: extraSides });
    extraMatch = extraPattern.exec(match[5] || "");
  }

  const rolls = [];
  const rollSides = [];
  let baseDice = 0;
  for (let index = 0; index < count; index += 1) {
    const roll = 1 + Math.floor(Math.random() * sides);
    rolls.push(roll);
    rollSides.push(sides);
    baseDice += roll;
  }

  let extraDice = 0;
  for (const extra of extras) {
    for (let index = 0; index < extra.count; index += 1) {
      const roll = 1 + Math.floor(Math.random() * extra.sides);
      rolls.push(roll);
      rollSides.push(extra.sides);
      extraDice += roll;
    }
  }

  const total = Math.max(0, (baseDice + modifier) * 2 + extraDice);
  return {
    command: match[0],
    formula: match[0].replace(/^\/r(?:oll)?\s+/i, ""),
    count: rolls.length,
    sides: sides,
    modifier: modifier * 2,
    rolls: rolls,
    rollSides: rollSides,
    keep: null,
    keptIndex: null,
    total: total,
  };
}

/**
 * Parse a Foundry-style inline dice command (`/r 4d6`, `/roll 1d20+3`).
 * The server owns the random source so every client sees the same result.
 *
 * Phase 10.3: `2d20kh` / `2d20kl` express Fortune / Misfortune. Both dice are
 * kept in `rolls`, `keptIndex` points at the die that counts, and `total`
 * already includes the modifier applied to that die only.
 */
function parseDiceCommand(text) {
  if (typeof text !== "string") {
    return null;
  }
  const match = text.match(
    /\/r(?:oll)?\s+(\d{1,3})\s*d\s*(\d{1,4})(kh|kl)?(?:\s*([+-])\s*(\d{1,4}))?/i,
  );
  if (!match) {
    return parseCritDiceCommand(text);
  }

  const count = Number(match[1]);
  const sides = Number(match[2]);
  if (
    !Number.isInteger(count) ||
    !Number.isInteger(sides) ||
    count < 1 ||
    count > 100 ||
    sides < 2 ||
    sides > 1000
  ) {
    return null;
  }

  const keepToken = match[3] ? match[3].toLowerCase() : null;
  const keep =
    keepToken === "kh" ? "higher" : keepToken === "kl" ? "lower" : null;
  if (keep !== null && count < 2) {
    return null;
  }

  const modifier = match[4] ? Number(match[5]) * (match[4] === "-" ? -1 : 1) : 0;
  const rolls = [];
  let sum = 0;
  for (let index = 0; index < count; index += 1) {
    const roll = 1 + Math.floor(Math.random() * sides);
    rolls.push(roll);
    sum += roll;
  }

  let keptIndex = null;
  let total = sum + modifier;
  if (keep !== null) {
    keptIndex = 0;
    for (let index = 1; index < rolls.length; index += 1) {
      const better =
        keep === "higher"
          ? rolls[index] > rolls[keptIndex]
          : rolls[index] < rolls[keptIndex];
      if (better) {
        keptIndex = index;
      }
    }
    total = rolls[keptIndex] + modifier;
  }

  return {
    command: match[0],
    formula:
      String(count) +
      "d" +
      String(sides) +
      (keep === "higher" ? "kh" : keep === "lower" ? "kl" : "") +
      (modifier === 0 ? "" : (modifier > 0 ? "+" : "") + String(modifier)),
    count: count,
    sides: sides,
    modifier: modifier,
    rolls: rolls,
    keep: keep,
    keptIndex: keptIndex,
    total: total,
  };
}

/**
 * Phase 10.3: the d20 that counts for an attack/basic-action roll.
 * Fortune/Misfortune keep one of the two thrown dice; a plain roll keeps its
 * only die. Returns `null` for every other shape so the resolver can reject it.
 */
function keptD20(dice) {
  if (!dice || dice.sides !== 20 || !Array.isArray(dice.rolls)) {
    return null;
  }
  if (dice.keep === "higher" || dice.keep === "lower") {
    if (
      dice.rolls.length < 2 ||
      !Number.isInteger(dice.keptIndex) ||
      dice.keptIndex < 0 ||
      dice.keptIndex >= dice.rolls.length
    ) {
      return null;
    }
    return dice.rolls[dice.keptIndex];
  }
  if (dice.count !== 1 || dice.rolls.length !== 1) {
    return null;
  }
  return dice.rolls[0];
}

/**
 * Step 7.1: compact attacker/target snapshot sent by the sheet or the hotbar.
 * Only the values `Rules.AttackResolution` needs are kept; the server never
 * trusts arbitrary client objects.
 */
function normalizeCombatCondition(raw) {
  if (typeof raw === "string") {
    const value = raw.trim().toLowerCase();
    return value === "" ? null : { value: value, value2: 0 };
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }

  let value = "";
  let stage = 0;
  if (raw.value !== null && typeof raw.value === "object") {
    value = trimChatCardText(raw.value.value || raw.value.slug, 64).toLowerCase();
    const nested = Number(
      raw.value.value2 === undefined ? raw.value.value : raw.value.value2,
    );
    stage = Number.isFinite(nested) ? Math.max(0, Math.trunc(nested)) : 0;
  } else if (typeof raw.value === "string") {
    value = raw.value.trim().toLowerCase().slice(0, 64);
    const direct = Number(raw.value2);
    stage = Number.isFinite(direct) ? Math.max(0, Math.trunc(direct)) : 0;
  } else {
    value = trimChatCardText(raw.slug || raw.name, 64).toLowerCase();
    const direct = Number(raw.value2 === undefined ? raw.value : raw.value2);
    stage = Number.isFinite(direct) ? Math.max(0, Math.trunc(direct)) : 0;
  }

  if (value === "") {
    return null;
  }
  return { value: value, value2: Math.min(stage, 99) };
}

/** Canonical Step 7.3 cover table; only these four degrees are accepted. */
const TACTICAL_COVER_BONUS = Object.freeze({
  none: 0,
  lesser: 1,
  standard: 2,
  greater: 4,
});

/**
 * Step 7.3: normalize the client-computed tactical block. Flanking is a
 * boolean, and cover is snapped back to the canonical 0/1/2/4 table so a
 * malformed client cannot invent an arbitrary AC bonus.
 */
function normalizeTacticalContext(raw) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const requested =
    typeof raw.coverLevel === "string"
      ? raw.coverLevel.trim().toLowerCase()
      : "";
  let level = Object.prototype.hasOwnProperty.call(
    TACTICAL_COVER_BONUS,
    requested,
  )
    ? requested
    : "none";
  let bonus = TACTICAL_COVER_BONUS[level];

  if (level === "none") {
    const numeric = Number(raw.coverBonus);
    if (Number.isFinite(numeric) && numeric > 0) {
      bonus = numeric >= 4 ? 4 : numeric >= 2 ? 2 : 1;
      level = bonus === 4 ? "greater" : bonus === 2 ? "standard" : "lesser";
    }
  }

  return {
    isFlanked: raw.isFlanked === true,
    coverBonus: bonus,
    coverLevel: level,
  };
}

function normalizeCombatSnapshot(raw, fallbackName) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const ac = Number(raw.ac);
  const conditions = [];
  if (Array.isArray(raw.conditions)) {
    for (const entry of raw.conditions.slice(0, MAX_COMBAT_CONDITIONS)) {
      const condition = normalizeCombatCondition(entry);
      if (condition) {
        conditions.push(condition);
      }
    }
  }
  return {
    id: trimChatCardText(raw.id, 200) || null,
    name: trimChatCardText(raw.name, 200) || fallbackName || null,
    ac: Number.isFinite(ac) && ac > 0 ? Math.min(100, Math.trunc(ac)) : undefined,
    conditions: conditions,
  };
}

/**
 * Normalize an attack-roll request:
 * `{ kind: "attack", attacker: snapshot, targets: [{ tokenId, actorId, ...snapshot }] }`.
 */
function normalizeAttackRollRequest(raw) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  if (trimChatCardText(raw.kind, 32).toLowerCase() !== "attack") {
    return null;
  }
  const attacker = normalizeCombatSnapshot(raw.attacker, "Attacker");
  const targets = [];
  if (Array.isArray(raw.targets)) {
    for (const entry of raw.targets.slice(0, MAX_ATTACK_TARGETS)) {
      const actor = normalizeCombatSnapshot(entry, "Target");
      if (!actor) {
        continue;
      }
      targets.push({
        tokenId: trimChatCardText(entry.tokenId, 80) || null,
        actorId: trimChatCardText(entry.actorId, 200) || null,
        name: actor.name,
        tactical: normalizeTacticalContext(entry.tactical),
        actor: actor,
      });
    }
  }
  if (targets.length === 0) {
    return null;
  }
  return {
    kind: "attack",
    attacker: attacker,
    targets: targets,
    // Phase 11.5: the weapon group and item bonus of the strike, used by the
    // chat card to display the critical specialization effect.
    weaponGroup: trimChatCardText(raw.weaponGroup, 40).toLowerCase() || null,
    itemBonus: clampChatCardInteger(raw.itemBonus, 0, 100, 0),
  };
}

/**
 * Phase 10.1: normalize a Basic Action Macro request.
 *
 * `{ kind: "basic-action", actionId, dcType, dc?, targets: [{ tokenId,
 * actorId, name, dc }] }`. The action id is resolved against the authoritative
 * `Rules.BasicActions` list, so the client cannot invent actions or swap the
 * target defence (for example, a Grapple always checks Fortitude DC).
 */
function normalizeBasicActionRollRequest(raw) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  if (trimChatCardText(raw.kind, 32).toLowerCase() !== "basic-action") {
    return null;
  }

  const actionId = trimChatCardText(raw.actionId, 64).toLowerCase();
  const action = BasicActions.getActionById(actionId);
  if (!action) {
    return null;
  }

  const requestedDcType = trimChatCardText(raw.dcType, 32).toLowerCase();
  const dcType = action.targetDc
    ? action.targetDc
    : BASIC_ACTION_DC_TYPES.indexOf(requestedDcType) === -1
      ? null
      : requestedDcType;

  // A fixed-DC action (Treat Wounds 15/20/30/40) carries the chosen DC at the
  // top level instead of pretending it is a target's defence.
  const requestedDc = Number(raw.dc);
  const fixedDc =
    !action.targetDc &&
    Number.isFinite(requestedDc) &&
    requestedDc > 0 &&
    requestedDc <= 100
      ? Math.trunc(requestedDc)
      : null;

  const targets = [];
  if (Array.isArray(raw.targets)) {
    for (const entry of raw.targets.slice(0, MAX_ATTACK_TARGETS)) {
      if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
        continue;
      }
      const dc = Number(entry.dc);
      if (!Number.isFinite(dc) || dc <= 0 || dc > 100) {
        continue;
      }
      targets.push({
        tokenId: trimChatCardText(entry.tokenId, 80) || null,
        actorId: trimChatCardText(entry.actorId, 200) || null,
        name: trimChatCardText(entry.name, 200) || "Target",
        dc: Math.trunc(dc),
      });
    }
  }

  return {
    kind: "basic-action",
    actionId: action.id,
    actorId: trimChatCardText(raw.actorId, 200) || null,
    dcType: dcType,
    dc: fixedDc,
    targets: targets,
  };
}

/**
 * Attach the PF2e degree of success to a Basic Action Macro. The single d20
 * and its total belong to the server; every target is graded against its own
 * defence DC through `Rules.BasicActions.resolveBasicActionCheck`.
 */
function buildBasicActionRollData(request, dice) {
  if (!request || !dice) {
    return null;
  }
  const d20 = keptD20(dice);
  if (!Number.isInteger(d20) || !Number.isInteger(dice.total)) {
    return null;
  }

  const overview =
    request.dc === null
      ? null
      : BasicActions.resolveBasicActionCheck({
          d20: d20,
          total: dice.total,
          dc: request.dc,
        });

  const targets = request.targets.map(function (target) {
    const resolved = BasicActions.resolveBasicActionCheck({
      d20: d20,
      total: dice.total,
      dc: target.dc,
    });
    return Object.assign({}, target, resolved);
  });

  return {
    type: "basic-action",
    // The request is normalized against BASIC_ACTIONS before it reaches here.
    actionId: request.actionId,
    dcType: request.dcType,
    d20: d20,
    total: dice.total,
    dc: request.dc,
    degree: overview ? overview.degree : null,
    outcomeKey: overview ? overview.outcomeKey : null,
    targets: targets,
    // Phase 10.4: keep the normalized request so a Hero Point reroll can
    // grade exactly the same action and target set.
    request: request,
  };
}

/**
 * Attach the deterministic PF2e degree of success for every declared target to
 * a resolved `/r 1d20…` attack. The server owns the d20, so this is the only
 * place where the rolled total and the target AC meet.
 */
function buildAttackRollData(request, dice) {
  if (!request || !dice) {
    return null;
  }
  const d20 = keptD20(dice);
  if (!Number.isInteger(d20) || !Number.isInteger(dice.total)) {
    return null;
  }

  const targets = [];
  for (const target of request.targets) {
    const result = AttackResolution.resolveAttackAgainstTarget({
      d20: d20,
      total: dice.total,
      attackerActor: request.attacker,
      targetActor: target.actor,
      tactical: target.tactical || undefined,
    });
    targets.push(
      Object.assign(
        {
          tokenId: target.tokenId,
          actorId: target.actorId,
          name: target.name,
        },
        result,
      ),
    );
  }

  return {
    type: "attack",
    d20: d20,
    total: dice.total,
    targets: targets,
    // Phase 11.5: carry the strike's weapon group/item bonus so the client can
    // render the critical specialization effect on a critical success.
    weaponGroup: request.weaponGroup || null,
    itemBonus: request.itemBonus || 0,
    // Phase 10.4: the normalized attacker/target snapshots let a Hero Point
    // reroll re-grade the same attack without trusting the client again.
    // Targets are flattened back into the wire snapshot shape because
    // `normalizeAttackRollRequest` reads `id`/`ac` from the entry itself.
    request: {
      kind: "attack",
      attacker: request.attacker,
      weaponGroup: request.weaponGroup || null,
      itemBonus: request.itemBonus || 0,
      targets: request.targets.map(function (target) {
        return Object.assign({}, target.actor, {
          tokenId: target.tokenId,
          actorId: target.actorId,
          name: target.name,
          tactical: target.tactical,
        });
      }),
    },
  };
}

/** First dice expression inside a card formula (`6d6 fire + 2d4` -> `6d6`). */
function extractDamageFormula(formula) {
  const match = String(formula || "").match(
    /\d{1,3}\s*d\s*\d{1,4}(?:\s*[+-]\s*\d{1,4})?/i,
  );
  return match ? match[0] : null;
}

/**
 * Step 7.2: roll the card's damage formula once for a Basic Save card.
 * Every target of one spell shares this roll, exactly like PF2e.
 */
function rollCardDamage(card) {
  if (!card || !card.damageFormula) {
    return null;
  }
  const formula = extractDamageFormula(card.damageFormula);
  if (!formula) {
    return null;
  }
  try {
    const rolled = Damage.rollDamage({
      formula: formula,
      type: card.damageType || "untyped",
    });
    return {
      total: Math.min(MAX_DAMAGE_TOTAL, Math.max(0, rolled.total)),
      type: rolled.type || card.damageType || "untyped",
      traits: normalizeChatDamageTraits(card.damageTraits),
    };
  } catch (error) {
    return null;
  }
}

/**
 * Step 7.2: normalize a Basic Save request sent by a chat card.
 *
 * `{ kind: "save", saveType, dc, basic, damage, targets: [{ tokenId, actorId,
 * name, modifier }] }`.
 */
function normalizeSaveRollRequest(raw, card) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  if (trimChatCardText(raw.kind, 32).toLowerCase() !== "save") {
    return null;
  }

  const save = normalizeChatSave(raw, card);
  if (!save) {
    return null;
  }

  const targets = [];
  if (Array.isArray(raw.targets)) {
    for (const entry of raw.targets.slice(0, MAX_ATTACK_TARGETS)) {
      if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
        continue;
      }
      const modifier = Number(entry.modifier);
      targets.push({
        tokenId: trimChatCardText(entry.tokenId, 80) || null,
        actorId: trimChatCardText(entry.actorId, 200) || null,
        name: trimChatCardText(entry.name, 200) || "Target",
        modifier: Number.isFinite(modifier)
          ? Math.max(-99, Math.min(99, Math.trunc(modifier)))
          : 0,
      });
    }
  }

  if (targets.length === 0) {
    return null;
  }

  return {
    kind: "save",
    saveType: save.type,
    dc: save.dc,
    basic: save.basic,
    damage: normalizeChatDamage(raw.damage, null, card),
    card: card,
    targets: targets,
  };
}

/** Phase 10.3: canonical degree → outcome/multiplier tables used after an adjustment. */
const SAVE_DEGREE_OUTCOMES = Object.freeze([
  "critFailure",
  "failure",
  "success",
  "critSuccess",
]);
const SAVE_DEGREE_MULTIPLIERS = Object.freeze([2, 1, 0.5, 0]);

/**
 * Step 7.2 / Phase 10.3: server-authoritative save resolution.
 *
 * The server owns the d20, rolls the card damage once, then grades each target
 * through `Rules.DamageApplication.resolveBasicSave`. When the target has a
 * directory actor with `AdjustDegreeOfSuccess` rules (Evasion, Juggernaut,
 * Resolve...), the target's own items adjust the degree before the outcome and
 * damage multiplier are derived.
 */
function buildSaveRollData(request, session) {
  if (!request) {
    return null;
  }
  const damage = request.damage || rollCardDamage(request.card);
  const rawDamage = damage ? damage.total : 0;
  const actorEntries =
    session && session.directories && session.directories.actors
      ? session.directories.actors.entries
      : [];
  const targets = request.targets.map(function (target) {
    const d20 = 1 + Math.floor(Math.random() * 20);
    const total = d20 + target.modifier;
    const resolved = DamageApplication.resolveBasicSave({
      d20: d20,
      total: total,
      dc: request.dc,
      rawDamage: rawDamage,
    });

    let degree = resolved.degree;
    let degreeAdjusted = false;
    let adjustReasons = [];
    const targetActor =
      target.actorId === null
        ? null
        : actorEntries.find(function (entry) {
            return entry && entry.id === target.actorId;
          }) || null;
    if (targetActor) {
      const adjustments = EndOfTurnAndRolls.collectDegreeAdjustments(
        targetActor,
        request.saveType,
      );
      const applied = EndOfTurnAndRolls.applyDegreeAdjustments(
        degree,
        adjustments,
      );
      degree = applied.degree;
      degreeAdjusted = applied.adjusted;
      adjustReasons = applied.reasons;
    }

    const result = {
      tokenId: target.tokenId,
      actorId: target.actorId,
      name: target.name,
      modifier: target.modifier,
      d20: d20,
      total: total,
      degree: degree,
      outcomeKey: SAVE_DEGREE_OUTCOMES[degree],
      multiplier: request.basic ? SAVE_DEGREE_MULTIPLIERS[degree] : null,
      scaledDamage: request.basic
        ? Math.floor(rawDamage * SAVE_DEGREE_MULTIPLIERS[degree])
        : null,
    };
    if (degreeAdjusted) {
      result.degreeAdjusted = true;
      result.adjustReasons = adjustReasons.slice();
    }
    return result;
  });

  return {
    type: "save",
    saveType: request.saveType,
    dc: request.dc,
    basic: request.basic,
    damage: damage,
    targets: targets,
  };
}

function maskChatMessage(message) {
  return Object.assign({}, message, {
    text: "",
    image: null,
    card: null,
    rollData: null,
    damage: null,
    save: null,
    hidden: true,
    dice: message.dice
      ? {
          formula: message.dice.formula,
          count: message.dice.count,
          sides: message.dice.sides,
          modifier: message.dice.modifier,
          rolls: [],
          keep: message.dice.keep,
          keptIndex: null,
          total: null,
          hidden: true,
        }
      : null,
  });
}

function cloneChatMessage(message) {
  return Object.assign({}, message, {
    author: Object.assign({}, message.author),
    card: message.card ? Object.assign({}, message.card) : null,
    rollData: message.rollData ? clonePlainData(message.rollData) : null,
    damage: message.damage ? clonePlainData(message.damage) : null,
    save: message.save ? clonePlainData(message.save) : null,
    dice: message.dice ? Object.assign({}, message.dice, {
      rolls: message.dice.rolls.slice(),
    }) : null,
  });
}

/**
 * A single room: roster, connected members and the headless Encounter instance
 * from @pf2e/core. Networking stays in index.js; this class only owns state and
 * emits core/room events through the shared event bus.
 */
class EncounterSession {
  constructor(options) {
    const opts = options || {};

    if (typeof opts.id !== "string" || opts.id.trim() === "") {
      throw new TypeError("EncounterSession requires a non-empty string id.");
    }

    this.id = opts.id;
    this.name = typeof opts.name === "string" && opts.name.trim() !== "" ? opts.name : opts.id;
    this.catalogService = opts.catalogService || null;
    this.status = SESSION_STATUS.LOBBY;
    this.createdAt = new Date().toISOString();

    /** @type {Map<string, object>} memberId -> member */
    this.members = new Map();
    /**
     * Connected-client profiles shown in the player list (Step 4.3).
     * Keyed by member id so reconnects and token assignment share one id.
     *
     * @type {Map<string, {id:string,name:string,role:string,color:string,pronouns:string,characterId:string|null}>}
     */
    this.users = new Map();
    /**
     * Persistent lobby accounts (Phase 6.1/6.2). These survive disconnects and
     * are written to `session.json` as the `users` array. The connected roster
     * above is derived from them on join.
     *
     * @type {Map<string, {id:string,name:string,role:string,color:string,pronouns:string,characterId:string|null,createdAt:string}>}
     */
    this.profiles = new Map();
    this._profileSequence = 0;
    /** @type {Map<string, object>} combatantId -> Combatant */
    this.combatants = new Map();

    // GridMap and CombatEventBus are created with the room so every session
    // owns an isolated battlefield and presentation-free event stream.
    this.map =
      opts.map instanceof GridMap
        ? opts.map
        : new GridMap(opts.map || opts.grid || {});

    this.eventBus =
      typeof CombatEventBus.createEventBus === "function"
        ? CombatEventBus.createEventBus()
        : new CombatEventBus();

    /** @type {Array<{id:string,timestamp:string,type:string,payload:*,message:string}>} */
    this.combatLog = [];
    this._logSequence = 0;

    /**
     * Step 7.1: token targeting by member.
     * `{ [memberId]: [tokenId, ...] }`. Targets are per-room presentation
     * state: they are broadcast with the snapshot and never enter the combat
     * log. Token deletions prune them automatically.
     *
     * @type {Record<string, string[]>}
     */
    this.targetsByUser = Object.create(null);

    /**
     * Chat history (Step 4.4). Messages are filtered per viewer on the way out,
     * so the raw log can keep secret text and dice results for the GM/author.
     *
     * @type {Array<object>}
     */
    this.chatLog = [];
    this._chatSequence = 0;

    /**
     * In-memory entity directories (Step 4.5). Each kind owns its folders and
     * entries; journal entries additionally own ordered pages.
     *
     * @type {{
     *   scenes: {folders:object[],entries:object[]},
     *   actors: {folders:object[],entries:object[]},
     *   items: {folders:object[],entries:object[]},
     *   journals: {folders:object[],entries:object[]}
     * }}
     */
    this.directories = createEmptyDirectories();
    this._folderSequence = 0;
    this._directoryEntrySequence = 0;
    this._journalPageSequence = 0;

    /**
     * Active-scene manager (Step 4.8). Scene canvas arrays live directly on the
     * scene directory entries (`scenes[id].walls/drawings/lights`), so they are
     * persisted together with the directory tree. The `null` scene id maps to a
     * dedicated empty base scene.
     */
    this.activeSceneId = null;
    this.baseSceneCanvas = createEmptySceneCanvas();
    // Step 5.3: the base scene (activeSceneId === null) owns the same fog
    // texture contract as numbered scenes.
    this.baseSceneFogExploration = null;
    // Step 4.8.5: actor-linked scene tokens get their own id sequence so a
    // reload never reuses an id that is already in session.json.
    this._sceneTokenSequence = 0;
    // Step 6.9: surface ids follow the same persistence rule.
    this._surfaceSequence = 0;
    // Step 8.2: measured template ids share the same persistence contract.
    this._templateSequence = 0;

    /**
     * Persistence (Step 4.7). When a data file is configured every directory
     * and chat mutation is queued for a JSON write; `saveToDisk()` and
     * `loadFromDisk()` are always available for explicit snapshots.
     *
     * @type {string|null}
     */
    this.dataFile =
      typeof opts.dataFile === "string" && opts.dataFile.trim() !== ""
        ? path.resolve(opts.dataFile)
        : null;
    this._saveChain = Promise.resolve();

    this._listeners = new Set();

    this._busUnsubscribe = this.eventBus.on(
      "*",
      (payload, eventType) => {
        this._recordEvent(eventType, payload);
        for (const listener of this._listeners) {
          try {
            listener(eventType, payload);
          } catch (error) {
            // A broken presentation listener must not interrupt combat.
          }
        }
      },
    );

    /** @type {object|null} Encounter from @pf2e/core */
    this.encounter = null;

    if (Array.isArray(opts.combatants)) {
      for (const spec of opts.combatants) {
        const combatant = spec instanceof Combatant ? spec : new Combatant(spec);
        this._applyCombatantPresentation(combatant, spec);
        this.combatants.set(combatant.id, combatant);
      }
    }

    // Encounter requires at least one combatant, so a fresh empty lobby keeps
    // a null encounter until the first combatant is registered.
    this._ensureEncounter();
  }

  // ------------------------------------------------------------- membership

  addMember(memberOptions) {
    const member = roles.createMember(memberOptions);
    if (this.members.has(member.id)) {
      throw new RangeError("Member already joined this session: " + member.id + ".");
    }
    this.members.set(member.id, member);

    // Phase 6.1: profiles are the persistent accounts; the connected `users`
    // roster is seeded from the profile so a lobby login keeps its name/colour.
    const profile = this._ensureProfileForMember(member);
    member.role = profile.role;
    member.name = profile.name || member.name;
    if (!this.users.has(member.id)) {
      this.users.set(member.id, this._createUserFromProfile(profile, member));
    }

    this._emit("room:member-joined", { sessionId: this.id, member: member });
    this._emitUsersUpdate();
    return member;
  }

  removeMember(memberId) {
    const member = this.members.get(memberId);
    if (!member) {
      return false;
    }
    this.members.delete(memberId);
    if (this.targetsByUser[memberId]) {
      delete this.targetsByUser[memberId];
      this._emitTargetsUpdate({
        sessionId: this.id,
        sceneId: this.activeSceneId,
        targetsByUser: this.getTargetsByUser(),
        sourceMemberId: memberId,
        reason: "member-left",
      });
    }
    // The persistent profile stays in `profiles`; only the live roster entry
    // disappears. This is what lets the lobby list accounts after F5.
    const hadUser = this.users.delete(memberId);
    this._emit("room:member-left", { sessionId: this.id, member: member });
    if (hadUser) {
      this._emitUsersUpdate();
    }
    return true;
  }

  getMember(memberId) {
    return this.members.get(memberId) || null;
  }

  // --------------------------------------------------------------- profiles

  /** Public, JSON-safe copy of the persistent lobby accounts. */
  getProfiles() {
    return Array.from(this.profiles.values())
      .map(function (profile) {
        return Object.assign({}, profile);
      })
      .sort(function (a, b) {
        const byDate = String(a.createdAt || "").localeCompare(
          String(b.createdAt || ""),
        );
        return byDate !== 0
          ? byDate
          : String(a.id).localeCompare(String(b.id));
      });
  }

  getProfile(profileId) {
    const profile = this.profiles.get(profileId);
    return profile ? Object.assign({}, profile) : null;
  }

  /**
   * Create a persistent account from the lobby. The display name is unique so
   * the GM can tell players apart in the ownership matrix.
   */
  createProfile(options) {
    const input =
      options !== null && typeof options === "object" ? options : {};
    const name = asNonEmptyString(input.name);
    if (!name) {
      throw new TypeError("Profile name is required.");
    }
    const displayName = name.slice(0, 80);
    const duplicate = Array.from(this.profiles.values()).some(function (profile) {
      return (
        String(profile.name || "").toLowerCase() === displayName.toLowerCase()
      );
    });
    if (duplicate) {
      throw new Error("A profile named \"" + displayName + "\" already exists.");
    }

    let id = asNonEmptyString(input.id);
    if (id) {
      if (this.profiles.has(id)) {
        throw new RangeError("Profile already exists: " + id + ".");
      }
    } else {
      do {
        this._profileSequence += 1;
        id = "user-" + this._profileSequence;
      } while (this.profiles.has(id));
    }

    const profile = {
      id: id,
      name: displayName,
      role: roles.normalizeRole(input.role),
      color:
        normalizeHexColor(input.color) ||
        (roles.normalizeRole(input.role) === roles.ROLES.GM
          ? GM_COLOR
          : randomPlayerColor()),
      pronouns: "",
      characterId: null,
      createdAt: new Date().toISOString(),
    };
    this.profiles.set(profile.id, profile);
    this._emitProfilesUpdate();
    this._scheduleSave();
    return Object.assign({}, profile);
  }

  /** Create or refresh the persistent account backing a connected member. */
  _ensureProfileForMember(member) {
    let profile = this.profiles.get(member.id);
    if (!profile) {
      const name =
        typeof member.name === "string" &&
        member.name.trim() !== "" &&
        member.name !== member.id
          ? member.name.trim().slice(0, 80)
          : roles.isGM(member)
            ? "Ведущий"
            : "Игрок";
      profile = {
        id: member.id,
        name: name,
        role: member.role,
        color: roles.isGM(member) ? GM_COLOR : randomPlayerColor(),
        pronouns: "",
        characterId: null,
        createdAt: new Date().toISOString(),
      };
      this.profiles.set(member.id, profile);
      this._emitProfilesUpdate();
      this._scheduleSave();
    }
    return profile;
  }

  /** Default live-roster entry derived from a persistent profile. */
  _createUserFromProfile(profile, member) {
    return {
      id: profile.id,
      name: profile.name || (roles.isGM(member) ? "Ведущий" : "Игрок"),
      role: profile.role || member.role,
      color: profile.color || (roles.isGM(member) ? GM_COLOR : randomPlayerColor()),
      pronouns: profile.pronouns || "",
      characterId: profile.characterId || null,
    };
  }

  /** Default display profile for a freshly connected client (legacy helper). */
  _createDefaultUser(member) {
    const isGM = roles.isGM(member);
    return {
      id: member.id,
      name: isGM ? "Ведущий" : "Игрок",
      role: member.role,
      color: isGM ? GM_COLOR : randomPlayerColor(),
      pronouns: "",
      characterId: null,
    };
  }

  /** Public, JSON-safe copy of the connected-client roster. */
  getUsers() {
    return Array.from(this.users.values()).map(function (user) {
      return Object.assign({}, user);
    });
  }

  /**
   * Update the sender's player profile and broadcast the roster change.
   *
   * @param {string} memberId
   * @param {{name?:string,color?:string,pronouns?:string,characterId?:string|null}} profileData
   * @returns {object} updated user profile
   */
  updateProfile(memberId, profileData) {
    const member = this.members.get(memberId);
    if (!member) {
      throw new RangeError("Unknown member: " + String(memberId) + ".");
    }

    let user = this.users.get(memberId);
    if (!user) {
      user = this._createDefaultUser(member);
    }

    const data =
      profileData !== null &&
      typeof profileData === "object" &&
      !Array.isArray(profileData)
        ? profileData
        : {};

    if (typeof data.name === "string") {
      const name = data.name.trim();
      if (name !== "") {
        user.name = name.slice(0, 80);
        member.name = user.name;
      }
    }

    if (typeof data.color === "string") {
      const color = data.color.trim();
      if (color !== "") {
        user.color = color.slice(0, 32);
      }
    }

    if (typeof data.pronouns === "string") {
      user.pronouns = data.pronouns.trim().slice(0, 60);
    }

    if (data.characterId === null || data.characterId === "") {
      user.characterId = null;
    } else if (typeof data.characterId === "string") {
      user.characterId = data.characterId.trim() || null;
    }

    user.role = member.role;
    this.users.set(memberId, user);

    // Mirror the edit into the persistent account so the lobby and the
    // ownership matrix see the same identity after a reconnect.
    const profile = this._ensureProfileForMember(member);
    profile.name = user.name;
    profile.role = user.role;
    profile.color = user.color;
    profile.pronouns = user.pronouns;
    profile.characterId = user.characterId;
    this._emitProfilesUpdate();
    this._emitUsersUpdate();
    this._scheduleSave();
    return Object.assign({}, user);
  }

  /**
   * Phase 6.1: normalize every loaded actor matrix. Ownership is only granted
   * through the GM's matrix (`setActorOwnership`) — linking `characterId` is a
   * chat-identity concern and must never be able to escalate permissions.
   */
  _ensureActorOwnershipClaims() {
    for (const actor of this.directories.actors.entries) {
      actor.ownership = normalizeOwnership(actor.ownership);
    }
  }

  /**
   * Notify room subscribers about a roster change without writing a combat-log
   * entry: profile edits are UI metadata, not encounter events.
   */
  _emitUsersUpdate() {
    const payload = { sessionId: this.id, users: this.getUsers() };
    for (const listener of this._listeners) {
      try {
        listener("room:users-update", payload);
      } catch (error) {
        // A broken broadcast listener must not interrupt the room.
      }
    }
  }

  /** Broadcast persistent accounts (lobby/profile changes, Phase 6.1). */
  _emitProfilesUpdate() {
    const payload = { sessionId: this.id, users: this.getProfiles() };
    for (const listener of this._listeners) {
      try {
        listener("room:profiles-update", payload);
      } catch (error) {
        // A broken broadcast listener must not interrupt the room.
      }
    }
  }

  // ------------------------------------------------------------- persistence

  /**
   * Queue a write of the persisted room data. No-op for purely in-memory
   * sessions (no `dataFile` was configured).
   */
  _scheduleSave() {
    if (!this.dataFile) {
      return;
    }
    const write = () =>
      this.saveToDisk().catch(function (error) {
        console.warn("Failed to persist session data: " + error.message);
      });
    // Serialize writes so two rapid mutations cannot interleave file content.
    this._saveChain = this._saveChain.then(write, write);
  }

  /** Resolve when every queued persistence write has finished. */
  flushPersistence() {
    return this._saveChain;
  }

  /**
   * Step 6.4: build the complete world payload used by `session.json` and the
   * `GET /api/lobby/export` download. The object is JSON-safe and contains the
   * same root keys as the persisted file.
   */
  exportWorld() {
    return {
      version: SESSION_FILE_VERSION,
      sessionId: this.id,
      savedAt: new Date().toISOString(),
      // Phase 6.1: persistent lobby accounts. Connected members live in
      // `this.users` and are intentionally not persisted.
      users: this.getProfiles(),
      directories: this.getDirectories(),
      chatLog: clonePlainData(this.chatLog),
      activeSceneId: this.activeSceneId,
      baseSceneCanvas: clonePlainData(this.baseSceneCanvas),
      baseSceneFogExploration: this.baseSceneFogExploration,
      sequences: {
        folder: this._folderSequence,
        directoryEntry: this._directoryEntrySequence,
        journalPage: this._journalPageSequence,
        chat: this._chatSequence,
        sceneToken: this._sceneTokenSequence,
        surface: this._surfaceSequence,
        template: this._templateSequence,
        profile: this._profileSequence,
      },
    };
  }

  /**
   * Write `directories` and `chatLog` to disk as JSON.
   *
   * @param {string} [filePath] defaults to the configured file or
   *   `packages/server/data/session.json`
   * @returns {Promise<string>} absolute path written
   */
  async saveToDisk(filePath) {
    const target = filePath
      ? path.resolve(filePath)
      : this.dataFile || DEFAULT_SESSION_FILE;

    const payload = this.exportWorld();

    await fs.mkdir(path.dirname(target), { recursive: true });
    const temporary = target + ".tmp";
    await fs.writeFile(temporary, JSON.stringify(payload, null, 2), "utf8");
    await fs.rename(temporary, target);
    return target;
  }

  /**
   * Restore `directories` and `chatLog` from disk.
   *
   * @param {string} [filePath] defaults to the configured file or
   *   `packages/server/data/session.json`
   * @returns {Promise<{ok:boolean,reason?:string,path:string}>}
   */
  async loadFromDisk(filePath) {
    const target = filePath
      ? path.resolve(filePath)
      : this.dataFile || DEFAULT_SESSION_FILE;

    let raw;
    try {
      raw = await fs.readFile(target, "utf8");
    } catch (error) {
      if (error && error.code === "ENOENT") {
        return { ok: false, reason: "file-not-found", path: target };
      }
      throw error;
    }

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      return { ok: false, reason: "invalid-json", path: target };
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, reason: "invalid-format", path: target };
    }

    this._applyPersistedWorld(parsed);
    return { ok: true, path: target };
  }

  /**
   * Step 6.4: validate an imported world document. The import API and the
   * persistence loader share the exact same validation and restore pipeline,
   * so a file accepted from the UI can never take a different code path.
   *
   * @param {object} world
   * @returns {{ok:boolean, reason?:string}}
   */
  importWorld(world) {
    if (world === null || typeof world !== "object" || Array.isArray(world)) {
      return { ok: false, reason: "invalid-format" };
    }
    if (
      !Object.prototype.hasOwnProperty.call(world, "directories") ||
      !Object.prototype.hasOwnProperty.call(world, "users")
    ) {
      return { ok: false, reason: "missing-root-keys" };
    }
    if (
      world.directories === null ||
      typeof world.directories !== "object" ||
      Array.isArray(world.directories)
    ) {
      return { ok: false, reason: "invalid-directories" };
    }
    if (!Array.isArray(world.users)) {
      return { ok: false, reason: "invalid-users" };
    }

    this._applyPersistedWorld(world);

    // A world import replaces the campaign, so any in-memory encounter that
    // refers to the previous actors must not survive. Clients reload through
    // `room:reload` and reconnect to the imported world.
    this.combatants.clear();
    this.encounter = null;
    this.combatLog = [];
    this._logSequence = 0;
    this.status = SESSION_STATUS.LOBBY;
    this._ensureEncounter();

    this._emitDirectoriesUpdate();
    this._emitProfilesUpdate();
    this._scheduleSave();
    return { ok: true };
  }

  /**
   * Replace the persisted portion of the room state from a parsed
   * `session.json` document (shared by loadFromDisk and importWorld).
   *
   * @param {object} parsed
   */
  _applyPersistedWorld(parsed) {
    this.directories = mergeDirectories(parsed.directories);
    this.baseSceneCanvas = sanitizeSceneCanvas(parsed.baseSceneCanvas);
    this.baseSceneFogExploration = sanitizePersistedFog(
      parsed.baseSceneFogExploration,
    );
    const requestedSceneId =
      typeof parsed.activeSceneId === "string" ? parsed.activeSceneId : null;
    this.activeSceneId =
      requestedSceneId &&
      this.directories.scenes.entries.some(function (entry) {
        return entry.id === requestedSceneId;
      })
        ? requestedSceneId
        : null;
    this.chatLog = Array.isArray(parsed.chatLog)
      ? parsed.chatLog
          .filter(function (message) {
            return message !== null && typeof message === "object";
          })
          .map(clonePlainData)
      : [];

    // Phase 6.1: restore persistent accounts from the `users` array.
    this.profiles = new Map();
    if (Array.isArray(parsed.users)) {
      for (const raw of parsed.users) {
        if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
          continue;
        }
        const id = asNonEmptyString(raw.id);
        const name = asNonEmptyString(raw.name);
        if (!id || !name) {
          continue;
        }
        this.profiles.set(id, {
          id: id,
          name: name.slice(0, 80),
          role: roles.normalizeRole(raw.role),
          color:
            normalizeHexColor(raw.color) ||
            (roles.normalizeRole(raw.role) === roles.ROLES.GM
              ? GM_COLOR
              : randomPlayerColor()),
          pronouns:
            typeof raw.pronouns === "string"
              ? raw.pronouns.trim().slice(0, 60)
              : "",
          characterId:
            typeof raw.characterId === "string" && raw.characterId !== ""
              ? raw.characterId
              : null,
          createdAt:
            typeof raw.createdAt === "string" && raw.createdAt !== ""
              ? raw.createdAt
              : new Date().toISOString(),
        });
      }
    }

    // Recover id counters so newly created entries never collide with loaded
    // ones, even if the file predates the `sequences` block.
    const folderIds = [];
    const entryIds = [];
    const pageIds = [];
    for (const kind of DIRECTORY_KINDS) {
      for (const folder of this.directories[kind].folders) {
        folderIds.push(folder.id);
      }
      for (const entry of this.directories[kind].entries) {
        entryIds.push(entry.id);
        if (Array.isArray(entry.pages)) {
          for (const page of entry.pages) {
            pageIds.push(page.id);
          }
        }
      }
    }
    const sequences =
      parsed.sequences !== null && typeof parsed.sequences === "object"
        ? parsed.sequences
        : {};
    this._folderSequence = Math.max(
      Number.isInteger(sequences.folder) ? sequences.folder : 0,
      maxSequenceFrom(folderIds, /-(\d+)$/),
    );
    this._directoryEntrySequence = Math.max(
      Number.isInteger(sequences.directoryEntry) ? sequences.directoryEntry : 0,
      maxSequenceFrom(entryIds, /-(\d+)$/),
    );
    this._journalPageSequence = Math.max(
      Number.isInteger(sequences.journalPage) ? sequences.journalPage : 0,
      maxSequenceFrom(pageIds, /-(\d+)$/),
    );
    this._chatSequence = Math.max(
      Number.isInteger(sequences.chat) ? sequences.chat : 0,
      maxSequenceFrom(
        this.chatLog.map(function (message) {
          return message.id;
        }),
        /-(\d+)$/,
      ),
    );
    // Recover the scene-token counter from every persisted canvas (scenes and
    // the base scene), so a newly dropped actor token never collides.
    const tokenIds = [];
    for (const token of Array.isArray(this.baseSceneCanvas.tokens)
      ? this.baseSceneCanvas.tokens
      : []) {
      tokenIds.push(token && token.id);
    }
    for (const scene of this.directories.scenes.entries) {
      for (const token of Array.isArray(scene.tokens) ? scene.tokens : []) {
        tokenIds.push(token && token.id);
      }
    }
    this._sceneTokenSequence = Math.max(
      Number.isInteger(sequences.sceneToken) ? sequences.sceneToken : 0,
      maxSequenceFrom(tokenIds, /^token-(\d+)$/),
    );
    // Step 6.9: recover the surface counter from every persisted scene canvas.
    const surfaceIds = [];
    for (const surface of Array.isArray(this.baseSceneCanvas.surfaces)
      ? this.baseSceneCanvas.surfaces
      : []) {
      surfaceIds.push(surface && surface.id);
    }
    for (const scene of this.directories.scenes.entries) {
      for (const surface of Array.isArray(scene.surfaces) ? scene.surfaces : []) {
        surfaceIds.push(surface && surface.id);
      }
    }
    this._surfaceSequence = Math.max(
      Number.isInteger(sequences.surface) ? sequences.surface : 0,
      maxSequenceFrom(surfaceIds, /^surface-(\d+)$/),
    );
    // Step 8.2: recover the measured-template counter from every persisted
    // scene canvas (scenes and the base scene).
    const templateIds = [];
    for (const template of Array.isArray(this.baseSceneCanvas.templates)
      ? this.baseSceneCanvas.templates
      : []) {
      templateIds.push(template && template.id);
    }
    for (const scene of this.directories.scenes.entries) {
      for (const template of Array.isArray(scene.templates) ? scene.templates : []) {
        templateIds.push(template && template.id);
      }
    }
    this._templateSequence = Math.max(
      Number.isInteger(sequences.template) ? sequences.template : 0,
      maxSequenceFrom(templateIds, /^template-(\d+)$/),
    );
    this._profileSequence = Math.max(
      Number.isInteger(sequences.profile) ? sequences.profile : 0,
      maxSequenceFrom(
        Array.from(this.profiles.keys()),
        /^user-(\d+)$/,
      ),
    );

    // Phase 6.1: normalize every actor matrix and re-apply character claims so
    // a reload never loses the owner's editing permission.
    this._ensureActorOwnershipClaims();
  }

  // ----------------------------------------------------------- directories

  /**
   * Deep, JSON-safe copy of every directory tree.
   *
   * Fog textures are stored on scene entries (`scenes[id].fogExploration`) so
   * they persist with the world. They are huge Base64 strings, though, and are
   * only needed by the active scene, which receives them through the dedicated
   * `sceneFogExploration` field. Broadcasts therefore omit them by default.
   *
   * @param {{includeFog?:boolean}} [options]
   */
  getDirectories(options = {}) {
    const includeFog = !(options && options.includeFog === false);
    const copy = clonePlainData(this.directories);
    if (!includeFog) {
      for (const scene of copy.scenes.entries) {
        delete scene.fogExploration;
      }
    }
    return copy;
  }

  /**
   * Notify room subscribers about a directory change. Like profile edits this
   * is UI metadata, so it is not written to the combat log.
   */
  _emitDirectoriesUpdate() {
    const payload = {
      sessionId: this.id,
      directories: this.getDirectories({ includeFog: false }),
    };
    for (const listener of this._listeners) {
      try {
        listener("room:directories-update", payload);
      } catch (error) {
        // A broken broadcast listener must not interrupt the room.
      }
    }
  }

  _requireDirectory(kind) {
    const normalized = normalizeDirectoryKind(kind);
    if (!normalized) {
      throw new Error("Unknown directory kind: " + String(kind) + ".");
    }
    return normalized;
  }

  _resolveFolderId(kind, data) {
    const raw = data && typeof data.folderId === "string" ? data.folderId : null;
    if (!raw) {
      return null;
    }
    const folder = this.directories[kind].folders.find(function (entry) {
      return entry.id === raw;
    });
    return folder ? folder.id : null;
  }

  /**
   * Create a folder inside one directory kind.
   *
   * @param {"scenes"|"actors"|"items"|"journals"} kind
   * @param {{name?:string,color?:string,sortMode?:string}} data
   */
  createFolder(kind, data) {
    const input =
      data !== null && typeof data === "object" && !Array.isArray(data) ? data : {};
    return this.createDirectoryFolder(kind, input.name, input.color, input.sortMode);
  }

  /** Create a folder while retaining the legacy object-shaped createFolder API. */
  createDirectoryFolder(kind, name, color, sortMode) {
    const normalized = this._requireDirectory(kind);
    // Also accept the old object shape for direct callers during migration.
    if (name !== null && typeof name === "object" && !Array.isArray(name)) {
      const input = name;
      name = input.name;
      color = input.color;
      sortMode = input.sortMode;
    }
    const folderName =
      asNonEmptyString(name) !== null
        ? asNonEmptyString(name).slice(0, MAX_DIRECTORY_NAME_LENGTH)
        : "Новая папка";
    const folder = {
      id: "folder-" + normalized + "-" + (this._folderSequence + 1),
      name: folderName,
      color: normalizeHexColor(color),
      sortMode: sortMode === "alpha" ? "alpha" : "manual",
      createdAt: new Date().toISOString(),
    };
    this._folderSequence += 1;
    this.directories[normalized].folders.push(folder);
    this._emitDirectoriesUpdate();
    this._scheduleSave();
    return clonePlainData(folder);
  }

  /** Update a directory folder's editable metadata (name, color, sort mode). */
  updateDirectoryFolder(kind, folderId, patch) {
    const normalized = this._requireDirectory(kind);
    const id = asNonEmptyString(folderId);
    if (!id) throw new TypeError("Folder id is required.");
    const folder = this.directories[normalized].folders.find((item) => item.id === id);
    if (!folder) throw new RangeError("Unknown folder: " + id + ".");
    const input =
      patch !== null && typeof patch === "object" && !Array.isArray(patch)
        ? patch
        : {};
    if (Object.prototype.hasOwnProperty.call(input, "name")) {
      const nextName = asNonEmptyString(input.name);
      if (!nextName) throw new TypeError("Folder name cannot be empty.");
      folder.name = nextName.slice(0, MAX_DIRECTORY_NAME_LENGTH);
    }
    if (Object.prototype.hasOwnProperty.call(input, "color")) {
      folder.color = input.color === null ? null : normalizeHexColor(input.color);
    }
    if (Object.prototype.hasOwnProperty.call(input, "sortMode")) {
      folder.sortMode = input.sortMode === "manual" ? "manual" : "alpha";
    }
    this._scheduleSave();
    this._emitDirectoriesUpdate();
    return clonePlainData(folder);
  }

  /** Persist an explicit ordering of folders and/or entries within a directory. */
  reorderDirectory(kind, payload) {
    const normalized = this._requireDirectory(kind);
    const input =
      payload !== null && typeof payload === "object" && !Array.isArray(payload)
        ? payload
        : {};
    const directory = this.directories[normalized];
    const reorderByIds = (current, ids) => {
      const byId = new Map(current.map((item) => [item.id, item]));
      const ordered = [];
      const seen = new Set();
      for (const rawId of ids) {
        const id = typeof rawId === "string" ? rawId : "";
        if (byId.has(id) && !seen.has(id)) {
          ordered.push(byId.get(id));
          seen.add(id);
        }
      }
      return ordered.concat(current.filter((item) => !seen.has(item.id)));
    };

    if (Array.isArray(input.folderIds)) {
      directory.folders = reorderByIds(directory.folders, input.folderIds);
    }

    if (input.moveEntry && typeof input.moveEntry === "object") {
      const move = input.moveEntry;
      const entryId = asNonEmptyString(move.entryId);
      const currentIndex = directory.entries.findIndex((entry) => entry.id === entryId);
      if (currentIndex === -1) {
        throw new RangeError("Unknown " + normalized + " entry: " + String(entryId) + ".");
      }
      const entry = directory.entries[currentIndex];
      const requestedFolderId =
        typeof move.targetFolderId === "string" ? move.targetFolderId : null;
      const targetFolderId = requestedFolderId && directory.folders.some(
        (folder) => folder.id === requestedFolderId,
      ) ? requestedFolderId : null;
      const originalTargetEntries = directory.entries.filter(
        (candidate) => (candidate.folderId || null) === targetFolderId,
      );
      const fromIndex = originalTargetEntries.findIndex(
        (candidate) => candidate.id === entryId,
      );
      directory.entries.splice(currentIndex, 1);
      entry.folderId = targetFolderId;
      const groupIndexes = [];
      directory.entries.forEach((candidate, index) => {
        if ((candidate.folderId || null) === targetFolderId) groupIndexes.push(index);
      });
      let insertIndex = Math.max(
        0,
        Math.min(
          groupIndexes.length + (fromIndex === -1 ? 0 : 1),
          Math.trunc(Number(move.targetIndex) || 0),
        ),
      );
      if (fromIndex !== -1 && fromIndex < insertIndex) insertIndex -= 1;
      insertIndex = Math.max(0, Math.min(groupIndexes.length, insertIndex));
      const insertAt = insertIndex >= groupIndexes.length
        ? (groupIndexes.length > 0 ? groupIndexes[groupIndexes.length - 1] + 1 : directory.entries.length)
        : groupIndexes[insertIndex];
      directory.entries.splice(insertAt, 0, entry);
    }

    if (Array.isArray(input.entryIds)) {
      directory.entries = reorderByIds(directory.entries, input.entryIds);
    }

    this._scheduleSave();
    this._emitDirectoriesUpdate();
    return this.getDirectories({ includeFog: false })[normalized];
  }

  /**
   * Create a scene / actor / item / journal entry.
   *
   * @param {"scenes"|"actors"|"items"|"journals"} kind
   * @param {object} data
   */
  createDirectoryEntry(kind, data) {
    const normalized = this._requireDirectory(kind);
    const input =
      data !== null && typeof data === "object" && !Array.isArray(data) ? data : {};
    const name =
      asNonEmptyString(input.name) !== null
        ? asNonEmptyString(input.name).slice(0, MAX_DIRECTORY_NAME_LENGTH)
        : "Новая запись";

    this._directoryEntrySequence += 1;
    const entry = {
      id:
        normalized.slice(0, -1) +
        "-" +
        normalized.charAt(0) +
        this._directoryEntrySequence,
      name: name,
      folderId: this._resolveFolderId(normalized, input),
      createdAt: new Date().toISOString(),
    };

    if (normalized === "scenes") {
      entry.img =
        typeof input.img === "string" && input.img.trim() !== ""
          ? input.img.trim()
          : null;
      Object.assign(entry, normalizeSceneSettings(input));
      // Step 6.8: duplicating/importing a scene carries its canvas arrays.
      // Empty input keeps the previous behaviour (a fresh scene).
      const canvas = sanitizeSceneCanvas(input);
      entry.walls = canvas.walls;
      entry.drawings = canvas.drawings;
      entry.lights = canvas.lights;
      entry.tokens = canvas.tokens;
      entry.surfaces = canvas.surfaces;
      entry.templates = canvas.templates;
    } else if (normalized === "actors") {
      // Phase 9.2: the Actors directory now also stores hazards. Imported
      // Bestiary documents keep their `system` and `items` verbatim.
      const requestedActorType = String(
        input.actorType || input.type || "character",
      ).toLowerCase();
      entry.actorType =
        requestedActorType === "npc"
          ? "npc"
          : requestedActorType === "hazard"
            ? "hazard"
            : "character";
      entry.level = Number.isFinite(Number(input.level))
        ? Math.trunc(Number(input.level))
        : 1;
      entry.img =
        typeof input.img === "string" && input.img.trim() !== ""
          ? input.img.trim()
          : null;
      // Step 4.8: the sheet reads/writes this payload atomically.
      entry.system =
        input.system !== null &&
        typeof input.system === "object" &&
        !Array.isArray(input.system)
          ? sanitizeActorSystem(input.system)
          : {};
      // Step 4.8.1: embedded class features / spellcasting entries.
      entry.items = sanitizeActorItems(input.items);
      // Phase 6.1: Foundry-compatible ownership matrix. The GM may seed the
      // matrix; the WS handler only passes a trusted `ownerId` for players.
      entry.ownership = normalizeOwnership(input.ownership);
      const ownerId = asNonEmptyString(input.ownerId);
      if (ownerId) {
        entry.ownership[ownerId] = OWNERSHIP_LEVELS.OWNER;
      }
    } else if (normalized === "items") {
      entry.itemType =
        asNonEmptyString(input.itemType) !== null
          ? asNonEmptyString(input.itemType).slice(0, 60)
          : "misc";
    } else if (normalized === "journals") {
      entry.pages = [];
    }

    this.directories[normalized].entries.push(entry);
    this._emitDirectoriesUpdate();
    this._scheduleSave();
    return clonePlainData(entry);
  }

  /** Update an authored item while retaining fields omitted by the editor. */
  updateDirectoryItem(itemId, patch) {
    const id = asNonEmptyString(itemId);
    if (!id) {
      throw new TypeError("Item id is required.");
    }
    const entry = this.directories.items.entries.find((item) => item.id === id);
    if (!entry) {
      throw new RangeError("Unknown items entry: " + id + ".");
    }
    const input =
      patch !== null && typeof patch === "object" && !Array.isArray(patch)
        ? patch
        : {};
    const allowed = ["name", "itemType", "level", "img", "description", "traits"];
    for (const key of allowed) {
      if (!Object.prototype.hasOwnProperty.call(input, key)) continue;
      if (key === "name") {
        const name = asNonEmptyString(input.name);
        if (!name) throw new TypeError("Item name cannot be empty.");
        entry.name = name.slice(0, MAX_DIRECTORY_NAME_LENGTH);
      } else if (key === "itemType") {
        const itemType = asNonEmptyString(input.itemType);
        if (itemType) entry.itemType = itemType.slice(0, 60);
      } else if (key === "level") {
        const level = Number(input.level);
        entry.level = Number.isFinite(level) ? Math.trunc(level) : 0;
      } else if (key === "img") {
        entry.img = typeof input.img === "string" && input.img.trim() ? input.img.trim() : null;
      } else if (key === "description") {
        entry.description = typeof input.description === "string" ? input.description : "";
      } else if (key === "traits") {
        entry.traits = Array.isArray(input.traits)
          ? input.traits.filter((trait) => typeof trait === "string").map((trait) => trait.trim()).filter(Boolean).slice(0, 100)
          : [];
      }
    }
    if (Object.prototype.hasOwnProperty.call(input, "system")) {
      entry.system = sanitizeActorSystem(input.system);
    }
    this._emitDirectoriesUpdate();
    this._scheduleSave();
    return clonePlainData(entry);
  }

  /**
   * Remove a scene / actor / item / journal entry (Step 5.5).
   *
   * Directory management is shared, but deleting a claimed actor is restricted
   * to that actor's owner or the GM, mirroring `updateActor`.
   *
   * @param {"scenes"|"actors"|"items"|"journals"} kind
   * @param {string} entryId
   * @param {string} [memberId]
   * @param {"gm"|"player"} [role]
   */
  deleteDirectoryEntry(kind, entryId, memberId, role) {
    const normalized = this._requireDirectory(kind);
    const entries = this.directories[normalized].entries;
    const index = entries.findIndex(function (entry) {
      return entry.id === entryId;
    });
    if (index === -1) {
      throw new RangeError("Unknown " + normalized + " entry: " + String(entryId) + ".");
    }

    if (
      normalized === "actors" &&
      role !== "gm" &&
      this.getActorPermission(entryId, memberId, role) < OWNERSHIP_LEVELS.OWNER
    ) {
      throw new Error("Only the owner or the GM can delete this actor.");
    }

    const [removed] = entries.splice(index, 1);
    // Step 6.8: deleting the active scene must not leave the room pointing at
    // a missing directory entry. Fall back to the base scene and notify every
    // client with a normal activation payload.
    const wasActiveScene =
      normalized === "scenes" && this.activeSceneId === entryId;
    this._emitDirectoriesUpdate();
    this._scheduleSave();
    if (wasActiveScene) {
      this.activateScene(null);
    }
    return clonePlainData(removed);
  }

  // -------------------------------------------------------- actor sheets (4.8)

  /**
   * Phase 6.1: effective Foundry permission level for one member.
   * The GM always resolves to OWNER. Explicit per-user entries override the
   * `default` row, exactly like Foundry's ownership matrix.
   *
   * @param {string} actorId
   * @param {string} [memberId]
   * @param {"gm"|"player"} [role]
   * @returns {number} 0..3
   */
  getActorPermission(actorId, memberId, role) {
    const actor = this.directories.actors.entries.find(function (entry) {
      return entry.id === actorId;
    });
    if (!actor) {
      return OWNERSHIP_LEVELS.NONE;
    }
    const member = this.members.get(memberId);
    if (role === "gm" || roles.isGM(member)) {
      return OWNERSHIP_LEVELS.OWNER;
    }
    const ownership = normalizeOwnership(actor.ownership);
    if (
      typeof memberId === "string" &&
      memberId !== "" &&
      Object.prototype.hasOwnProperty.call(ownership, memberId)
    ) {
      return ownership[memberId];
    }
    return ownership.default;
  }

  /**
   * Replace an actor's ownership matrix. Only the GM may call this; players
   * can never grant themselves access.
   *
   * @param {string} actorId
   * @param {object} ownership
   * @param {string} [memberId]
   * @param {"gm"|"player"} [role]
   */
  setActorOwnership(actorId, ownership, memberId, role) {
    if (role !== "gm" && !roles.isGM(this.members.get(memberId))) {
      throw new Error("Only the GM can change actor ownership.");
    }
    const actor = this.directories.actors.entries.find(function (entry) {
      return entry.id === actorId;
    });
    if (!actor) {
      throw new RangeError("Unknown actor: " + String(actorId) + ".");
    }

    // Keep only `default` and known profile/member ids so a malicious client
    // cannot grow session.json with thousands of dead keys.
    const normalized = normalizeOwnership(ownership);
    const allowed = new Set(["default"]);
    for (const id of this.profiles.keys()) {
      allowed.add(id);
    }
    for (const id of this.users.keys()) {
      allowed.add(id);
    }
    for (const key of Object.keys(normalized)) {
      if (!allowed.has(key)) {
        delete normalized[key];
      }
    }

    actor.ownership = normalized;
    this._emitDirectoriesUpdate();
    this._emitActorUpdate({
      sessionId: this.id,
      actorId: actor.id,
      actor: clonePlainData(actor),
    });
    this._scheduleSave();
    return clonePlainData(actor);
  }

  /**
   * Atomically replace a character actor's sheet payload.
   *
   * Permission mirrors Foundry: the GM may edit any actor, a player only an
   * actor whose ownership level is Owner (3). The GM alone may change the
   * ownership matrix itself. An unclaimed actor is editable by the GM so the
   * world can be prepared before handing ownership out.
   *
   * @param {string} actorId
   * @param {{name?:string,system?:object,items?:array,ownership?:object}} data
   * @param {string} [memberId]
   * @param {"gm"|"player"} [role]
   */
  updateActor(actorId, data, memberId, role) {
    const actor = this.directories.actors.entries.find(function (entry) {
      return entry.id === actorId;
    });
    if (!actor) {
      throw new RangeError("Unknown actor: " + String(actorId) + ".");
    }

    const input =
      data !== null && typeof data === "object" && !Array.isArray(data) ? data : {};

    const permission = this.getActorPermission(actorId, memberId, role);
    if (permission < OWNERSHIP_LEVELS.OWNER) {
      throw new Error("Only the owner or the GM can edit this actor.");
    }
    if (input.ownership !== undefined) {
      if (role !== "gm" && !roles.isGM(this.members.get(memberId))) {
        throw new Error("Only the GM can change actor ownership.");
      }
      this.setActorOwnership(actorId, input.ownership, memberId, role);
    }

    if (typeof input.name === "string") {
      const name = input.name.trim();
      if (name !== "") {
        actor.name = name.slice(0, MAX_DIRECTORY_NAME_LENGTH);
      }
    }

    if (input.system !== undefined) {
      actor.system = sanitizeActorSystem(input.system);
      const level = actor.system.details && actor.system.details.level;
      if (level && Number.isFinite(Number(level.value))) {
        actor.level = Math.trunc(Number(level.value));
      }
    }

    if (input.items !== undefined) {
      actor.items = sanitizeActorItems(input.items);
    }

    this._emitDirectoriesUpdate();
    // Step 4.8.5: the PixiJS token layer repaints HP bars from this focused
    // event without diffing the whole directory tree. Directories remain the
    // source of truth and carry the same actor payload.
    this._emitActorUpdate({
      sessionId: this.id,
      actorId: actor.id,
      actor: clonePlainData(actor),
    });
    this._scheduleSave();
    return clonePlainData(actor);
  }

  // -------------------------------------------------------- active scene (4.8)

  _findSceneEntry(sceneId) {
    if (typeof sceneId !== "string" || sceneId.trim() === "") {
      return null;
    }
    return (
      this.directories.scenes.entries.find(function (entry) {
        return entry.id === sceneId;
      }) || null
    );
  }

  /**
   * Canvas payload for one scene. `null` addresses the base scene, which is
   * always present even when no scene directory entry is active.
   */
  getSceneCanvas(sceneId) {
    const id =
      typeof sceneId === "string" && sceneId.trim() !== "" ? sceneId : null;
    if (id === null) {
      return Object.assign({ sceneId: null }, sanitizeSceneCanvas(this.baseSceneCanvas));
    }
    const scene = this._findSceneEntry(id);
    if (!scene) {
      return {
        sceneId: id,
        walls: [],
        drawings: [],
        lights: [],
        tokens: [],
        surfaces: [],
        templates: [],
      };
    }
    const canvas = sanitizeSceneCanvas(scene);
    return {
      sceneId: id,
      walls: canvas.walls,
      drawings: canvas.drawings,
      lights: canvas.lights,
      tokens: canvas.tokens,
      surfaces: canvas.surfaces,
      templates: canvas.templates,
    };
  }

  /**
   * Step 6.3: public scene configuration used by the canvas. The base scene
   * (`null`) has no directory entry and reports the defaults.
   *
   * @param {string|null} sceneId
   * @returns {object} normalized Foundry-style scene settings
   */
  getSceneSettings(sceneId) {
    const id =
      typeof sceneId === "string" && sceneId.trim() !== "" ? sceneId : null;
    const scene = id === null ? null : this._findSceneEntry(id);
    if (!scene && id !== null) {
      return {
        id: id,
        name: id === null ? "Базовая сцена" : "Сцена",
        img: null,
        ...normalizeSceneSettings(),
      };
    }
    const source = scene || this.baseSceneCanvas;
    return {
      id: id,
      name: scene ? scene.name : "Базовая сцена",
      img:
        typeof source.img === "string" && source.img.trim() !== ""
          ? source.img.trim()
          : null,
      ...normalizeSceneSettings(source),
    };
  }

  /**
   * Step 6.3: update the editable properties of a scene. Only configuration is
   * touched; walls/drawings/lights/tokens keep their own update path.
   *
   * @param {string|null} sceneId
   * @param {{img?:string|null,gridSize?:number,backgroundColor?:string}} data
   * @param {string} [sourceMemberId]
   * @returns {object} the normalized scene settings
   */
  updateSceneSettings(sceneId, data, sourceMemberId) {
    const id =
      typeof sceneId === "string" && sceneId.trim() !== "" ? sceneId : null;
    if (id === null) {
      throw new RangeError("The base scene has no editable settings.");
    }
    const scene = this._findSceneEntry(id);
    if (!scene) {
      throw new RangeError("Unknown scene: " + String(sceneId) + ".");
    }
    const input =
      data !== null && typeof data === "object" && !Array.isArray(data) ? data : {};

    if (typeof input.name === "string" && input.name.trim() !== "") {
      scene.name = input.name.trim().slice(0, MAX_DIRECTORY_NAME_LENGTH);
    }
    if (input.img !== undefined) {
      const image =
        typeof input.img === "string" && input.img.trim() !== ""
          ? input.img.trim().slice(0, 2048)
          : null;
      scene.img = image;
    }
    Object.assign(scene, normalizeSceneSettings(input, normalizeSceneSettings(scene)));

    this._emitDirectoriesUpdate();
    this._scheduleSave();
    const settings = this.getSceneSettings(id);
    settings.sourceMemberId = sourceMemberId || null;
    if (id === this.activeSceneId) {
      this._emitSceneActivated({
        sessionId: this.id,
        activeSceneId: id,
        canvas: this.getSceneCanvas(id),
        scene: this.getSceneSettings(id),
        fogExploration: this.getSceneFogCollection(id),
      });
    }
    return settings;
  }

  /**
   * Persisted fog-of-war texture for one scene/actor (`null` = nothing
   * explored). The scene canvas itself stays a compact arrays-only contract;
   * the encoded texture travels next to it in activation/snapshot payloads.
   *
   * `fogExploration` may be a legacy flat PNG string (pre-5.4 sessions) or an
   * `{ [actorId]: dataUrl }` map. A legacy string is returned as a fallback
   * for every actor so old saves keep working.
   *
   * @param {string|null} sceneId
   * @param {string|null} [actorId]
   * @returns {string|null}
   */
  getSceneFog(sceneId, actorId = null) {
    const stored = this.getSceneFogCollection(sceneId);
    if (typeof stored === "string") {
      // Legacy flat texture: shared fallback for every actor.
      return stored;
    }
    if (!stored || typeof stored !== "object") {
      return null;
    }
    const key =
      typeof actorId === "string" && actorId !== "" ? actorId : null;
    if (key && stored[key]) {
      return stored[key];
    }
    return stored[FOG_SCENE_FALLBACK_KEY] || null;
  }

  /**
   * Raw persisted fog payload for one scene: a legacy PNG string or a
   * per-actor map. Used by snapshot/activation payloads so the client can
   * restore every actor's exploration at once.
   *
   * @param {string|null} sceneId
   * @returns {string|Record<string,string>|null}
   */
  getSceneFogCollection(sceneId) {
    const id =
      typeof sceneId === "string" && sceneId.trim() !== "" ? sceneId : null;
    if (id === null) {
      return this.baseSceneFogExploration;
    }
    const scene = this._findSceneEntry(id);
    return scene ? sanitizePersistedFog(scene.fogExploration) : null;
  }

  /**
   * Activate a scene directory entry. Unknown ids fall back to the empty base
   * scene, which keeps a stale client from breaking the room.
   */
  activateScene(sceneId) {
    const id =
      typeof sceneId === "string" && sceneId.trim() !== "" ? sceneId : null;
    this.activeSceneId = id !== null && this._findSceneEntry(id) ? id : null;
    const canvas = this.getSceneCanvas(this.activeSceneId);
    // Step 7.1: token ids are scene-scoped, so switching scenes drops target
    // records that do not exist on the newly active canvas.
    if (this._pruneTargetsForCanvas(this.activeSceneId)) {
      this._emitTargetsUpdate({
        sessionId: this.id,
        sceneId: this.activeSceneId,
        targetsByUser: this.getTargetsByUser(),
        sourceMemberId: null,
        reason: "scene-activated",
      });
    }
    this._emitSceneActivated({
      sessionId: this.id,
      activeSceneId: this.activeSceneId,
      canvas: canvas,
      scene: this.getSceneSettings(this.activeSceneId),
      fogExploration: this.getSceneFogCollection(this.activeSceneId),
    });
    this._scheduleSave();
    return canvas;
  }

  /**
   * Replace the canvas arrays for a scene. The client sends complete arrays,
   * matching the "load this scene" contract on activation.
   */
  updateSceneCanvas(sceneId, canvasData, sourceMemberId) {
    const id =
      typeof sceneId === "string" && sceneId.trim() !== "" ? sceneId : null;
    const canvas = sanitizeSceneCanvas(canvasData);

    if (id === null) {
      this.baseSceneCanvas = Object.assign(
        {},
        canvas,
        normalizeSceneSettings(this.baseSceneCanvas),
      );
    } else {
      const scene = this._findSceneEntry(id);
      if (!scene) {
        throw new RangeError("Unknown scene: " + String(sceneId) + ".");
      }
      scene.walls = canvas.walls;
      scene.drawings = canvas.drawings;
      scene.lights = canvas.lights;
      scene.tokens = canvas.tokens;
      scene.surfaces = canvas.surfaces;
      scene.templates = canvas.templates;
    }

    this._scheduleSave();
    const payload = {
      sessionId: this.id,
      sceneId: id,
      canvas: this.getSceneCanvas(id),
      sourceMemberId: sourceMemberId || null,
    };
    this._emitSceneCanvasUpdate(payload);

    // Step 7.1: deleting a token from the scene clears it from every
    // member's target list. Other scenes are unaffected.
    if (id === this.activeSceneId && this._pruneTargetsForCanvas(id)) {
      this._emitTargetsUpdate({
        sessionId: this.id,
        sceneId: id,
        targetsByUser: this.getTargetsByUser(),
        sourceMemberId: sourceMemberId || null,
        reason: "tokens-changed",
      });
    }
    return payload.canvas;
  }

  // -------------------------------------------------------- targets (7.1)

  /** JSON-safe copy of the per-member target lists. */
  getTargetsByUser() {
    const result = {};
    for (const memberId of Object.keys(this.targetsByUser)) {
      const ids = this.targetsByUser[memberId];
      if (Array.isArray(ids) && ids.length > 0) {
        result[memberId] = ids.slice();
      }
    }
    return result;
  }

  /**
   * Replace the target list of one member.
   *
   * A token may be targeted by several players; each member owns their own
   * list. `[]` clears the member's targets. The updated room map is broadcast
   * through `room:targets-update` and also rides along in `snapshot()`.
   *
   * @param {string} memberId
   * @param {string[]} tokenIds
   * @param {string} [sourceMemberId]
   * @returns {Record<string, string[]>} the complete room map
   */
  setTargets(memberId, tokenIds, sourceMemberId) {
    if (!this.members.has(memberId)) {
      throw new RangeError("Unknown member: " + String(memberId) + ".");
    }

    const ids = [];
    const seen = new Set();
    if (Array.isArray(tokenIds)) {
      for (const raw of tokenIds.slice(0, MAX_TARGETS_PER_USER)) {
        const id = trimChatCardText(raw, 80);
        if (id === "" || seen.has(id)) {
          continue;
        }
        seen.add(id);
        ids.push(id);
      }
    }

    if (ids.length === 0) {
      delete this.targetsByUser[memberId];
    } else {
      this.targetsByUser[memberId] = ids;
    }

    const targetsByUser = this.getTargetsByUser();
    this._emitTargetsUpdate({
      sessionId: this.id,
      sceneId: this.activeSceneId,
      targetsByUser: targetsByUser,
      sourceMemberId: sourceMemberId || memberId,
    });
    return targetsByUser;
  }

  /**
   * Drop target ids that no longer exist on the given scene canvas. Called
   * after a canvas replacement (token deleted) and on scene activation.
   *
   * @param {string|null} sceneId
   * @returns {boolean} whether anything was pruned
   */
  _pruneTargetsForCanvas(sceneId) {
    const canvas = this.getSceneCanvas(sceneId);
    const valid = new Set(
      (Array.isArray(canvas.tokens) ? canvas.tokens : [])
        .map(function (token) {
          if (!token || typeof token !== "object") {
            return null;
          }
          if (typeof token.id === "string" && token.id !== "") {
            return token.id;
          }
          // Legacy combatant-position records are keyed by `combatantId`.
          return typeof token.combatantId === "string" && token.combatantId !== ""
            ? token.combatantId
            : null;
        })
        .filter(function (id) {
          return id !== null;
        }),
    );

    let changed = false;
    for (const memberId of Object.keys(this.targetsByUser)) {
      const current = this.targetsByUser[memberId];
      const filtered = current.filter(function (id) {
        return valid.has(id);
      });
      if (filtered.length === current.length) {
        continue;
      }
      changed = true;
      if (filtered.length === 0) {
        delete this.targetsByUser[memberId];
      } else {
        this.targetsByUser[memberId] = filtered;
      }
    }
    return changed;
  }

  /**
   * Drop one token id from every member's target list (legacy combatant
   * tokens are removed through `room:remove-combatant`, not a canvas update).
   *
   * @param {string} tokenId
   * @returns {boolean} whether anything was pruned
   */
  _pruneTargetId(tokenId) {
    if (typeof tokenId !== "string" || tokenId === "") {
      return false;
    }
    let changed = false;
    for (const memberId of Object.keys(this.targetsByUser)) {
      const current = this.targetsByUser[memberId];
      const filtered = current.filter(function (id) {
        return id !== tokenId;
      });
      if (filtered.length === current.length) {
        continue;
      }
      changed = true;
      if (filtered.length === 0) {
        delete this.targetsByUser[memberId];
      } else {
        this.targetsByUser[memberId] = filtered;
      }
    }
    return changed;
  }

  /** Target broadcasts are UI metadata: never pollute the combat log. */
  _emitTargetsUpdate(payload) {
    for (const listener of this._listeners) {
      try {
        listener("room:targets-update", payload);
      } catch (error) {
        // A broken presentation listener must not interrupt the room.
      }
    }
  }

  // -------------------------------------------------------- surfaces (6.9)

  /** Live (mutable) surface array for a scene; `null` targets the base scene. */
  _getSurfaceList(sceneId) {
    const id =
      typeof sceneId === "string" && sceneId.trim() !== "" ? sceneId : null;
    if (id === null) {
      if (!Array.isArray(this.baseSceneCanvas.surfaces)) {
        this.baseSceneCanvas.surfaces = [];
      }
      return this.baseSceneCanvas.surfaces;
    }
    const scene = this._findSceneEntry(id);
    if (!scene) {
      throw new RangeError("Unknown scene: " + String(sceneId) + ".");
    }
    if (!Array.isArray(scene.surfaces)) {
      scene.surfaces = [];
    }
    return scene.surfaces;
  }

  /**
   * Step 6.9: add one grid-aligned terrain/effect rectangle. The client may
   * provide its local `surface-<n>` id; the server keeps it when unique and
   * otherwise assigns the next persisted sequence. A `room:scene-canvas-update`
   * broadcast keeps every client's canvas in sync without re-rendering React.
   */
  createSurface(sceneId, surfaceData, sourceMemberId) {
    const id =
      typeof sceneId === "string" && sceneId.trim() !== "" ? sceneId : null;
    const surfaces = this._getSurfaceList(id);
    const surface = sanitizeSurface(surfaceData || {});
    if (!surface) {
      throw new TypeError("Unsupported surface type.");
    }
    if (
      surface.id === "" ||
      surfaces.some(function (entry) {
        return entry.id === surface.id;
      })
    ) {
      this._surfaceSequence += 1;
      surface.id = "surface-" + this._surfaceSequence;
    } else {
      const match = /^surface-(\d+)$/.exec(surface.id);
      if (match) {
        this._surfaceSequence = Math.max(
          this._surfaceSequence,
          Number.parseInt(match[1], 10),
        );
      }
    }

    surfaces.push(surface);
    this._scheduleSave();
    this._emitSceneCanvasUpdate({
      sessionId: this.id,
      sceneId: id,
      canvas: this.getSceneCanvas(id),
      sourceMemberId: sourceMemberId || null,
      reason: "surface-created",
      surface: clonePlainData(surface),
    });
    return clonePlainData(surface);
  }

  /** Replace one surface (damage formula/type, geometry) by id. */
  updateSurface(sceneId, surfaceData, sourceMemberId) {
    const id =
      typeof sceneId === "string" && sceneId.trim() !== "" ? sceneId : null;
    const surfaces = this._getSurfaceList(id);
    const patch = sanitizeSurface(surfaceData || {});
    if (!patch || patch.id === "") {
      throw new TypeError("A surface id is required.");
    }
    const index = surfaces.findIndex(function (entry) {
      return entry.id === patch.id;
    });
    if (index === -1) {
      throw new RangeError("Unknown surface: " + patch.id + ".");
    }
    surfaces[index] = patch;
    this._scheduleSave();
    this._emitSceneCanvasUpdate({
      sessionId: this.id,
      sceneId: id,
      canvas: this.getSceneCanvas(id),
      sourceMemberId: sourceMemberId || null,
      reason: "surface-updated",
      surface: clonePlainData(patch),
    });
    return clonePlainData(patch);
  }

  /**
   * Remove one surface, or every surface when `surfaceId` is empty/null.
   * Returns the number of removed rectangles.
   */
  deleteSurface(sceneId, surfaceId, sourceMemberId) {
    const id =
      typeof sceneId === "string" && sceneId.trim() !== "" ? sceneId : null;
    const surfaces = this._getSurfaceList(id);
    let removed = 0;
    if (typeof surfaceId === "string" && surfaceId.trim() !== "") {
      const index = surfaces.findIndex(function (entry) {
        return entry.id === surfaceId.trim();
      });
      if (index !== -1) {
        surfaces.splice(index, 1);
        removed = 1;
      }
    } else {
      removed = surfaces.length;
      surfaces.length = 0;
    }

    if (removed > 0) {
      this._scheduleSave();
      this._emitSceneCanvasUpdate({
        sessionId: this.id,
        sceneId: id,
        canvas: this.getSceneCanvas(id),
        sourceMemberId: sourceMemberId || null,
        reason: "surface-deleted",
        surfaceId:
          typeof surfaceId === "string" && surfaceId.trim() !== ""
            ? surfaceId.trim()
            : null,
      });
    }
    return removed;
  }

  // ------------------------------------------------------- templates (8.2)

  /** Live (mutable) template array for a scene; `null` targets the base scene. */
  _getTemplateList(sceneId) {
    const id =
      typeof sceneId === "string" && sceneId.trim() !== "" ? sceneId : null;
    if (id === null) {
      if (!Array.isArray(this.baseSceneCanvas.templates)) {
        this.baseSceneCanvas.templates = [];
      }
      return this.baseSceneCanvas.templates;
    }
    const scene = this._findSceneEntry(id);
    if (!scene) {
      throw new RangeError("Unknown scene: " + String(sceneId) + ".");
    }
    if (!Array.isArray(scene.templates)) {
      scene.templates = [];
    }
    return scene.templates;
  }

  /**
   * Step 8.2: persist one measured template and broadcast the complete scene
   * canvas so every client repaints its Pixi `TemplateLayer` without a React
   * re-render. The client-generated id is kept when unique; otherwise the
   * server assigns the next `template-<n>` sequence.
   */
  createTemplate(sceneId, templateData, sourceMemberId) {
    const id =
      typeof sceneId === "string" && sceneId.trim() !== "" ? sceneId : null;
    const templates = this._getTemplateList(id);
    const template = sanitizeTemplate(templateData || {});
    if (!template) {
      throw new TypeError("Unsupported template shape.");
    }
    if (
      template.id === "" ||
      templates.some(function (entry) {
        return entry.id === template.id;
      })
    ) {
      this._templateSequence += 1;
      template.id = "template-" + this._templateSequence;
    } else {
      const match = /^template-(\d+)$/.exec(template.id);
      if (match) {
        this._templateSequence = Math.max(
          this._templateSequence,
          Number.parseInt(match[1], 10),
        );
      }
    }

    templates.push(template);
    this._scheduleSave();
    this._emitSceneCanvasUpdate({
      sessionId: this.id,
      sceneId: id,
      canvas: this.getSceneCanvas(id),
      sourceMemberId: sourceMemberId || null,
      reason: "template-created",
      template: clonePlainData(template),
    });
    return clonePlainData(template);
  }

  /** Replace one measured template (origin, direction, range, color) by id. */
  updateTemplate(sceneId, templateData, sourceMemberId) {
    const id =
      typeof sceneId === "string" && sceneId.trim() !== "" ? sceneId : null;
    const templates = this._getTemplateList(id);
    const patch = sanitizeTemplate(templateData || {});
    if (!patch || patch.id === "") {
      throw new TypeError("A template id is required.");
    }
    const index = templates.findIndex(function (entry) {
      return entry.id === patch.id;
    });
    if (index === -1) {
      throw new RangeError("Unknown template: " + patch.id + ".");
    }
    templates[index] = patch;
    this._scheduleSave();
    this._emitSceneCanvasUpdate({
      sessionId: this.id,
      sceneId: id,
      canvas: this.getSceneCanvas(id),
      sourceMemberId: sourceMemberId || null,
      reason: "template-updated",
      template: clonePlainData(patch),
    });
    return clonePlainData(patch);
  }

  /**
   * Remove one measured template, or every template when `templateId` is
   * empty/null. Returns the number of removed templates.
   */
  deleteTemplate(sceneId, templateId, sourceMemberId) {
    const id =
      typeof sceneId === "string" && sceneId.trim() !== "" ? sceneId : null;
    const templates = this._getTemplateList(id);
    let removed = 0;
    if (typeof templateId === "string" && templateId.trim() !== "") {
      const index = templates.findIndex(function (entry) {
        return entry.id === templateId.trim();
      });
      if (index !== -1) {
        templates.splice(index, 1);
        removed = 1;
      }
    } else {
      removed = templates.length;
      templates.length = 0;
    }

    if (removed > 0) {
      this._scheduleSave();
      this._emitSceneCanvasUpdate({
        sessionId: this.id,
        sceneId: id,
        canvas: this.getSceneCanvas(id),
        sourceMemberId: sourceMemberId || null,
        reason: "template-deleted",
        templateId:
          typeof templateId === "string" && templateId.trim() !== ""
            ? templateId.trim()
            : null,
      });
    }
    return removed;
  }

  /**
   * Step 5.3/5.4: persist the accumulated fog-of-war texture for a scene.
   *
   * With an `actorId` the texture is stored per owner:
   * `scenes[sceneId].fogExploration[actorId]`. Without one the legacy flat
   * scene-wide PNG is written (used by older clients and pre-5.4 saves).
   * A dedicated broadcast keeps every client's fog in sync without touching
   * the scene-canvas contract.
   *
   * @param {string|null} sceneId
   * @param {string|null} fogExploration PNG data URL or null
   * @param {string} [sourceMemberId]
   * @param {string|null} [actorId]
   * @returns {string|null} stored texture for the written slot
   */
  updateFog(sceneId, fogExploration, sourceMemberId, actorId = null) {
    const id =
      typeof sceneId === "string" && sceneId.trim() !== "" ? sceneId : null;
    const fog = sanitizeFogExploration(fogExploration);
    const actorKey =
      typeof actorId === "string" && actorId.trim() !== "" ? actorId : null;

    if (actorKey === null) {
      if (id === null) {
        this.baseSceneFogExploration = fog;
      } else {
        const scene = this._findSceneEntry(id);
        if (!scene) {
          throw new RangeError("Unknown scene: " + String(sceneId) + ".");
        }
        scene.fogExploration = fog;
      }
    } else {
      let current;
      if (id === null) {
        current = this.baseSceneFogExploration;
      } else {
        const scene = this._findSceneEntry(id);
        if (!scene) {
          throw new RangeError("Unknown scene: " + String(sceneId) + ".");
        }
        current = scene.fogExploration;
      }
      const map =
        current !== null && typeof current === "object" && !Array.isArray(current)
          ? Object.assign({}, current)
          : typeof current === "string" && current !== ""
            ? { [FOG_SCENE_FALLBACK_KEY]: current }
            : {};
      map[actorKey] = fog;
      const collection = sanitizeFogCollection(map);
      if (id === null) {
        this.baseSceneFogExploration = collection;
      } else {
        this._findSceneEntry(id).fogExploration = collection;
      }
    }

    this._scheduleSave();
    this._emitFogUpdate({
      sessionId: this.id,
      sceneId: id,
      actorId: actorKey,
      fogExploration: fog,
      sourceMemberId: sourceMemberId || null,
    });
    return fog;
  }

  /**
   * Step 5.3: wipe one scene's fog texture and broadcast `room:fog-reset`.
   * Every client clears its local `RenderTexture`; no exploration survives.
   *
   * @param {string|null} sceneId
   * @param {string} [sourceMemberId]
   * @returns {null}
   */
  resetFog(sceneId, sourceMemberId) {
    const id =
      typeof sceneId === "string" && sceneId.trim() !== "" ? sceneId : null;
    if (id === null) {
      this.baseSceneFogExploration = null;
    } else {
      const scene = this._findSceneEntry(id);
      if (!scene) {
        throw new RangeError("Unknown scene: " + String(sceneId) + ".");
      }
      scene.fogExploration = null;
    }

    this._scheduleSave();
    this._emitFogReset({
      sessionId: this.id,
      sceneId: id,
      sourceMemberId: sourceMemberId || null,
    });
    return null;
  }

  /**
   * Step 4.8.5: create an actor-linked token on a scene canvas.
   *
   * The token references a directory actor (`actorId`) and a grid cell. It is
   * stored inside `scenes[sceneId].tokens` (or the base scene) together with
   * the wall/drawing/light arrays, so it persists in `session.json`.
   *
   * @param {{actorId?:string,sceneId?:string|null,x?:number,y?:number}} data
   * @param {string} [sourceMemberId]
   * @returns {object} the created token
   */
  createToken(data, sourceMemberId) {
    const input =
      data !== null && typeof data === "object" && !Array.isArray(data) ? data : {};
    const actorId = asNonEmptyString(input.actorId);
    if (actorId === null) {
      throw new TypeError("A token requires an actorId.");
    }

    const actor = this.directories.actors.entries.find(function (entry) {
      return entry.id === actorId;
    });
    if (!actor) {
      throw new RangeError("Unknown actor: " + actorId + ".");
    }

    // Empty/omitted scene ids target the always-present base scene.
    const sceneId =
      typeof input.sceneId === "string" && input.sceneId.trim() !== ""
        ? input.sceneId.trim()
        : null;
    if (sceneId !== null && !this._findSceneEntry(sceneId)) {
      throw new RangeError("Unknown scene: " + sceneId + ".");
    }

    this._sceneTokenSequence += 1;
    const actorImg =
      typeof actor.img === "string" && actor.img.trim() !== "" ? actor.img : null;
    const token = {
      id: "token-" + this._sceneTokenSequence,
      actorId: actor.id,
      sceneId: sceneId,
      name: actor.name,
      img: actorImg,
      gridX: normalizeGridCoordinate(input.x),
      gridY: normalizeGridCoordinate(input.y),
      elevation: normalizeTokenElevation(input.elevation),
      hidden: Boolean(input.hidden),
    };

    if (sceneId === null) {
      this.baseSceneCanvas.tokens.push(token);
    } else {
      const scene = this._findSceneEntry(sceneId);
      if (!Array.isArray(scene.tokens)) {
        scene.tokens = [];
      }
      scene.tokens.push(token);
    }

    this._scheduleSave();
    this._emitSceneCanvasUpdate({
      sessionId: this.id,
      sceneId: sceneId,
      canvas: this.getSceneCanvas(sceneId),
      sourceMemberId: null,
      reason: "token-created",
      createdBy: sourceMemberId || null,
      token: clonePlainData(token),
    });
    return clonePlainData(token);
  }

  /**
   * Scene broadcasts are UI metadata, not combat events: notify room listeners
   * directly so they never pollute the combat log.
   */
  _emitSceneActivated(payload) {
    for (const listener of this._listeners) {
      try {
        listener("room:scene-activated", payload);
      } catch (error) {
        // A broken broadcast listener must not interrupt the room.
      }
    }
  }

  _emitSceneCanvasUpdate(payload) {
    for (const listener of this._listeners) {
      try {
        listener("room:scene-canvas-update", payload);
      } catch (error) {
        // A broken broadcast listener must not interrupt the room.
      }
    }
  }

  _emitFogUpdate(payload) {
    for (const listener of this._listeners) {
      try {
        listener("room:fog-update", payload);
      } catch (error) {
        // A broken broadcast listener must not interrupt the room.
      }
    }
  }

  _emitFogReset(payload) {
    for (const listener of this._listeners) {
      try {
        listener("room:fog-reset", payload);
      } catch (error) {
        // A broken broadcast listener must not interrupt the room.
      }
    }
  }

  /**
   * Focused actor-sheet update (Step 4.8.5). Sent alongside the directory
   * broadcast so the canvas token layer can repaint HP bars immediately.
   */
  _emitActorUpdate(payload) {
    for (const listener of this._listeners) {
      try {
        listener("room:update-actor", payload);
      } catch (error) {
        // A broken broadcast listener must not interrupt the room.
      }
    }
  }

  /** Find a journal entry or throw a descriptive error. */
  _requireJournal(journalId) {
    const journal = this.directories.journals.entries.find(function (entry) {
      return entry.id === journalId;
    });
    if (!journal) {
      throw new RangeError("Unknown journal: " + String(journalId) + ".");
    }
    if (!Array.isArray(journal.pages)) {
      journal.pages = [];
    }
    return journal;
  }

  addJournalPage(journalId, data) {
    const journal = this._requireJournal(journalId);
    const input =
      data !== null && typeof data === "object" && !Array.isArray(data) ? data : {};
    this._journalPageSequence += 1;
    const page = {
      id: "page-" + this._journalPageSequence,
      name:
        asNonEmptyString(input.name) !== null
          ? asNonEmptyString(input.name).slice(0, MAX_DIRECTORY_NAME_LENGTH)
          : "Новая страница",
      content: typeof input.content === "string" ? input.content : "",
      createdAt: new Date().toISOString(),
    };
    journal.pages.push(page);
    this._emitDirectoriesUpdate();
    this._scheduleSave();
    return clonePlainData(page);
  }

  updateJournalPage(journalId, pageId, data) {
    const journal = this._requireJournal(journalId);
    const page = journal.pages.find(function (entry) {
      return entry.id === pageId;
    });
    if (!page) {
      throw new RangeError("Unknown journal page: " + String(pageId) + ".");
    }
    const input =
      data !== null && typeof data === "object" && !Array.isArray(data) ? data : {};
    if (typeof input.name === "string" && input.name.trim() !== "") {
      page.name = input.name.trim().slice(0, MAX_DIRECTORY_NAME_LENGTH);
    }
    if (typeof input.content === "string") {
      page.content = input.content;
    }
    this._emitDirectoriesUpdate();
    this._scheduleSave();
    return clonePlainData(page);
  }

  deleteJournalPage(journalId, pageId) {
    const journal = this._requireJournal(journalId);
    const index = journal.pages.findIndex(function (entry) {
      return entry.id === pageId;
    });
    if (index === -1) {
      return { ok: false, reason: "page-not-found" };
    }
    const removed = journal.pages.splice(index, 1)[0];
    this._emitDirectoriesUpdate();
    this._scheduleSave();
    return { ok: true, page: clonePlainData(removed) };
  }

  reorderJournalPages(journalId, pageIds) {
    const journal = this._requireJournal(journalId);
    const byId = new Map();
    for (const page of journal.pages) {
      byId.set(page.id, page);
    }
    const ordered = [];
    for (const id of Array.isArray(pageIds) ? pageIds : []) {
      const page = byId.get(id);
      if (page) {
        ordered.push(page);
        byId.delete(id);
      }
    }
    // Keep pages the client did not mention instead of silently dropping them.
    for (const page of byId.values()) {
      ordered.push(page);
    }
    journal.pages = ordered;
    this._emitDirectoriesUpdate();
    this._scheduleSave();
    return clonePlainData(journal.pages);
  }

  // ------------------------------------------------------------------ chat

  /**
   * Resolve the display identity for a chat message. A user bound to a
   * combatant speaks with the character's name and portrait; otherwise the
   * player profile name/colour is used.
   */
  _resolveChatAuthor(memberId) {
    const member = this.members.get(memberId) || null;
    const user =
      this.users.get(memberId) ||
      (member ? this._createDefaultUser(member) : null);

    const author = {
      id: memberId,
      name: user ? user.name : "Игрок",
      color: user ? user.color : "#4caf70",
      role: member ? member.role : user ? user.role : "player",
      characterId: user ? user.characterId : null,
      characterName: null,
      avatar: null,
    };

    if (user && user.characterId) {
      // Step 4.8: profiles can now point at a directory character sheet.
      const actorEntry = this.directories.actors.entries.find(function (entry) {
        return entry.id === user.characterId;
      });
      if (actorEntry) {
        author.name = actorEntry.name;
        author.characterName = actorEntry.name;
        author.avatar = actorEntry.img || null;
      } else {
        const combatant = this.combatants.get(user.characterId);
        if (combatant) {
          author.name = combatant.name;
          author.characterName = combatant.name;
          author.avatar =
            combatant.img ||
            combatant.avatar ||
            (combatant.data && (combatant.data.img || combatant.data.avatar)) ||
            null;
        }
      }
    }

    return author;
  }

  /** Apply the canonical BAM automation to the authored directory actors. */
  _applyBasicActionAutomations(memberId, rollData, card) {
    const member = this.members.get(memberId);
    if (!member) {
      return;
    }

    const memberUser = this.users && this.users.get(memberId);
    const getActor = (actorId) =>
      typeof actorId === "string" && actorId !== ""
        ? this.directories.actors.entries.find((entry) => entry && entry.id === actorId) || null
        : null;
    const canApplyToActor = (actor) =>
      Boolean(
        actor &&
          this.getActorPermission(actor.id, memberId, member.role) >=
            OWNERSHIP_LEVELS.OWNER,
      );
    const apply = (actor, spec) => {
      if (!actor || !spec) {
        return;
      }
      const applied = LinkedEffects.applyLinkedEffectToActor(actor, spec);
      Object.assign(actor, applied.actor);
      if (actor.actorType !== "npc" && actor.actorType !== "hazard") {
        try {
          actor.system = PrepareData.prepareActorData(actor).system;
        } catch (error) {
          // A malformed sheet must not prevent the BAM result from applying.
        }
      }
      this._emitDirectoriesUpdate();
      this._emitActorUpdate({
        sessionId: this.id,
        actorId: actor.id,
        actor: clonePlainData(actor),
      });
      this._scheduleSave();
    };

    if (rollData && rollData.type === "basic-action") {
      const seenSelfSlugs = new Set();
      for (const target of Array.isArray(rollData.targets) ? rollData.targets : []) {
        const spec = LinkedEffects.resolveBasicActionAutomation({
          actionId: rollData.actionId,
          outcomeKey: target && target.outcomeKey,
        });
        if (!spec) {
          continue;
        }
        if (spec.target === "target") {
          const targetActor = getActor(target.actorId);
          if (targetActor) {
            apply(targetActor, spec);
          }
          continue;
        }

        // A self-effect must only be written to an actor the sender can edit.
        const requestedActorId =
          (rollData.request && rollData.request.actorId) ||
          (memberUser && memberUser.characterId) ||
          null;
        const actor = getActor(requestedActorId);
        const key = actor && actor.id + ":" + spec.slug;
        if (actor && canApplyToActor(actor) && !seenSelfSlugs.has(key)) {
          seenSelfSlugs.add(key);
          apply(actor, spec);
        }
      }
    }

    if (card && card.type === "basic-action-card") {
      const spec = LinkedEffects.resolveBasicActionAutomation({
        actionId: card.actionId,
        outcomeKey: "summary",
      });
      if (spec) {
        const actor =
          getActor(card.actorId) ||
          getActor(memberUser && memberUser.characterId);
        if (canApplyToActor(actor)) {
          apply(actor, spec);
        }
      }
    }
  }

  /**
   * Append a chat message and resolve an optional inline `/r NdX` command.
   *
   * @param {string} memberId sender
   * @param {{text?:string,image?:string|null,visibility?:string}} data
   * @returns {object} stored message
   */
  addChatMessage(memberId, data) {
    if (!this.members.has(memberId)) {
      throw new RangeError("Unknown member: " + String(memberId) + ".");
    }

    const input =
      data !== null && typeof data === "object" && !Array.isArray(data) ? data : {};
    let text = typeof input.text === "string" ? input.text : "";
    if (text.length > MAX_CHAT_TEXT_LENGTH) {
      text = text.slice(0, MAX_CHAT_TEXT_LENGTH);
    }

    const dice = parseDiceCommand(text);
    if (dice) {
      text = text.replace(dice.command, "").trim();
    }

    // Step 5.6 / 7.2: the client sends the card together with optional damage
    // and save metadata. Both are validated before they reach the chat log.
    const card = normalizeChatCard(input.card);

    // Step 7.2: a Basic Save request is resolved server-side (the d20 and the
    // shared damage roll stay authoritative), then rendered as a result card.
    const saveRequest = normalizeSaveRollRequest(input.roll, card);
    const saveRollData = buildSaveRollData(saveRequest, this);

    // Phase 10.1: Basic Action Macros use the server-owned d20 and grade each
    // targeted token against its own Fortitude/Reflex/Will/Perception DC.
    const basicActionRequest =
      saveRollData === null ? normalizeBasicActionRollRequest(input.roll) : null;
    const basicActionRollData =
      saveRollData === null
        ? buildBasicActionRollData(basicActionRequest, dice)
        : null;

    // Step 7.1: the client sends the attacker/target snapshots with the attack
    // macro; the server rolls the d20 and resolves the PF2e degree of success
    // for every declared target.
    const attackRequest =
      saveRollData === null && basicActionRollData === null
        ? normalizeAttackRollRequest(input.roll)
        : null;
    const rollData =
      saveRollData !== null
        ? saveRollData
        : basicActionRollData !== null
          ? basicActionRollData
          : buildAttackRollData(attackRequest, dice);
    const damage =
      saveRollData === null
        ? normalizeChatDamage(input.damage, dice, card)
        : null;
    const save = normalizeChatSave(input.save, card);

    const message = {
      id: "chat-" + (this._chatSequence + 1),
      timestamp: new Date().toISOString(),
      author: this._resolveChatAuthor(memberId),
      text: text.trim(),
      image: normalizeChatImage(input.image),
      visibility: normalizeChatVisibility(input.visibility),
      card: card,
      damage: damage,
      save: save,
      dice: dice,
      rollData: rollData,
      // Phase 10.4: a Hero Point reroll is a Fortune effect and may not be
      // rerolled again; the marker survives persistence and masking.
      heroPoint: input.heroPoint === true,
    };

    this._applyBasicActionAutomations(memberId, rollData, card);

    this._chatSequence += 1;
    this.chatLog.push(message);
    this._scheduleSave();
    return cloneChatMessage(message);
  }

  /**
   * Delete one message. The author or the GM may remove it.
   *
   * @returns {{ok:boolean,reason?:string,message?:object}}
   */
  deleteChatMessage(memberId, messageId) {
    const index = this.chatLog.findIndex(function (message) {
      return message.id === messageId;
    });
    if (index === -1) {
      return { ok: false, reason: "message-not-found" };
    }

    const member = this.members.get(memberId);
    const message = this.chatLog[index];
    if (!member) {
      return { ok: false, reason: "permission-denied" };
    }
    if (!roles.isGM(member) && message.author.id !== memberId) {
      return { ok: false, reason: "permission-denied" };
    }

    this.chatLog.splice(index, 1);
    this._scheduleSave();
    return { ok: true, message: cloneChatMessage(message) };
  }

  /** Remove every chat message. Permission is enforced by the network layer. */
  clearChat() {
    const removed = this.chatLog.length;
    this.chatLog.length = 0;
    if (removed > 0) {
      this._scheduleSave();
    }
    return removed;
  }

  /** Change visibility of an existing message (author or GM only). */
  setChatVisibility(memberId, messageId, visibility) {
    const message = this.chatLog.find(function (entry) {
      return entry.id === messageId;
    });
    if (!message) {
      return { ok: false, reason: "message-not-found" };
    }
    const member = this.members.get(memberId);
    if (!member || (!roles.isGM(member) && message.author.id !== memberId)) {
      return { ok: false, reason: "permission-denied" };
    }
    message.visibility = normalizeChatVisibility(visibility);
    this._scheduleSave();
    return { ok: true, message: cloneChatMessage(message) };
  }

  /**
   * Chat history as seen by one viewer. `blind` hides results from everyone
   * except the GM and the author; `self` is visible to the author only;
   * `gm` messages are omitted entirely for players.
   *
   * @param {object|string|null} viewer member object or role string
   * @returns {Array<object>}
   */
  getChatLogFor(viewer) {
    const viewerMember =
      viewer !== null && typeof viewer === "object" ? viewer : null;
    const viewerId = viewerMember ? viewerMember.id : null;
    const viewerRole =
      viewerMember && viewerMember.role
        ? viewerMember.role
        : typeof viewer === "string"
          ? viewer
          : "player";
    const isGM = viewerRole === roles.ROLES.GM;

    const result = [];
    for (const message of this.chatLog) {
      if (message.visibility === "gm") {
        if (isGM) {
          result.push(cloneChatMessage(message));
        }
        continue;
      }

      if (message.visibility === "blind") {
        if (isGM || message.author.id === viewerId) {
          result.push(cloneChatMessage(message));
        } else {
          result.push(maskChatMessage(message));
        }
        continue;
      }

      if (message.visibility === "self") {
        if (message.author.id === viewerId) {
          result.push(cloneChatMessage(message));
        } else {
          result.push(maskChatMessage(message));
        }
        continue;
      }

      result.push(cloneChatMessage(message));
    }

    return result;
  }

  /**
   * Grant a player control over a combatant. GM-only at the network layer.
   *
   * @param {string} playerId
   * @param {string} combatantId
   * @returns {{playerId:string,combatantId:string,controlledIds:string[]}}
   */
  assignToken(playerId, combatantId) {
    const member = this.members.get(playerId);
    if (!member) {
      throw new RangeError("Unknown member: " + String(playerId) + ".");
    }
    if (typeof combatantId !== "string" || combatantId.trim() === "") {
      throw new TypeError("assignToken requires a non-empty combatantId.");
    }
    if (!this.combatants.has(combatantId)) {
      throw new RangeError("Unknown combatant: " + combatantId + ".");
    }
    if (member.controlledIds.indexOf(combatantId) === -1) {
      member.controlledIds.push(combatantId);
    }
    const assignment = {
      playerId: playerId,
      combatantId: combatantId,
      controlledIds: member.controlledIds.slice(),
    };
    this._emit("room:token-assigned", Object.assign({ sessionId: this.id }, assignment));
    return assignment;
  }

  // ------------------------------------------------------------- combatants

  /**
   * The headless core intentionally has no presentation data. The room copies
   * optional portrait/token fields from authored combatant specs so the chat
   * can show a character avatar when the user is bound to that combatant.
   */
  _applyCombatantPresentation(combatant, spec) {
    if (!combatant || !spec || typeof spec !== "object") {
      return;
    }
    // Step 4.8: tokens belong to the scene that was active when they were added.
    if (typeof spec.sceneId === "string" && spec.sceneId.trim() !== "") {
      combatant.sceneId = spec.sceneId.trim();
    } else if (combatant.sceneId === undefined) {
      combatant.sceneId = this.activeSceneId;
    }
    if (!combatant.img && typeof spec.img === "string" && spec.img.trim() !== "") {
      combatant.img = spec.img.trim();
    }
    if (
      !combatant.avatar &&
      typeof spec.avatar === "string" &&
      spec.avatar.trim() !== ""
    ) {
      combatant.avatar = spec.avatar.trim();
    }
    // Step 4.8.5: keep the directory actor binding on the combatant so the
    // canvas can match an actor token to its combat tracker entry.
    if (
      typeof spec.actorId === "string" &&
      spec.actorId.trim() !== "" &&
      combatant.actorId === undefined
    ) {
      combatant.actorId = spec.actorId.trim();
    }
  }

  addCombatant(spec) {
    if (this.status === SESSION_STATUS.RUNNING) {
      throw new Error("Combatants cannot be added after the encounter has started.");
    }
    const combatant = spec instanceof Combatant ? spec : new Combatant(spec);
    this._applyCombatantPresentation(combatant, spec);
    if (this.combatants.has(combatant.id)) {
      throw new RangeError("Duplicate combatant id: " + combatant.id + ".");
    }
    this.combatants.set(combatant.id, combatant);
    this._ensureEncounter();
    this._emit("room:combatant-added", { sessionId: this.id, combatantId: combatant.id });
    return combatant;
  }

  removeCombatant(combatantId) {
    if (this.status === SESSION_STATUS.RUNNING) {
      throw new Error("Combatants cannot be removed while the encounter is running.");
    }
    const removed = this.combatants.delete(combatantId);
    if (removed) {
      this._ensureEncounter();
      // Step 7.1: a removed combatant token can no longer be targeted.
      if (this._pruneTargetId(combatantId)) {
        this._emitTargetsUpdate({
          sessionId: this.id,
          sceneId: this.activeSceneId,
          targetsByUser: this.getTargetsByUser(),
          sourceMemberId: null,
          reason: "combatant-removed",
        });
      }
    }
    return removed;
  }

  getCombatant(combatantId) {
    return this.combatants.get(combatantId) || null;
  }

  // -------------------------------------------------------------- lifecycle

  start(initiativeOptions) {
    if (this.combatants.size === 0) {
      throw new Error("Cannot start an encounter without combatants.");
    }
    if (this.status === SESSION_STATUS.RUNNING) {
      throw new Error("The encounter is already running.");
    }

    const encounter = this._ensureEncounter();
    const active = encounter.rollInitiative(initiativeOptions || {});
    this.status = SESSION_STATUS.RUNNING;
    this.startedAt = new Date().toISOString();
    this._emit("room:started", { sessionId: this.id, order: this.getOrder() });
    return active;
  }

  nextTurn(options) {
    this._requireEncounter();
    // Phase 10.3: the OUTGOING combatant resolves its end-of-turn effects
    // (Frightened decay and Persistent Damage) before the pointer moves.
    const leaving =
      this.encounter.started && this.encounter.activeCombatant
        ? this.encounter.activeCombatant
        : null;
    const endOfTurnMessage = this._triggerEndOfTurnEffects(leaving);
    // Phase 11.2: the outgoing combatant also resolves its `turn-end` effect
    // durations before the pointer moves.
    const turnEndTick = this._tickActorEffects(leaving, "turn-end");
    const result = this.encounter.nextTurn(options || {});
    // Phase 11.2: the incoming combatant resolves its `turn-start` effect
    // durations at the start of its turn.
    const turnStartTick = this._tickActorEffects(
      result && result.active,
      "turn-start",
    );
    // Phase 11.4: the incoming combatant gains Fast Healing (or Regeneration)
    // at the very start of its turn.
    const fastHealing = this._triggerStartOfTurnFastHealing(
      result && result.active,
    );
    if (fastHealing && result && typeof result === "object") {
      result.fastHealing = fastHealing;
    }
    // Step 7.4: hazardous terrain fires at the start of the incoming turn.
    const hazardMessage = this._triggerStartOfTurnSurfaceHazard(
      result && result.active,
    );
    if (hazardMessage && result && typeof result === "object") {
      result.surfaceHazard = hazardMessage;
    }
    // Phase 9.1: a dying combatant gets a Recovery Check reminder card at the
    // start of their turn, with a button that resolves the flat d20.
    const dyingMessage = this._triggerDyingRecoveryReminder(
      result && result.active,
    );
    if (dyingMessage && result && typeof result === "object") {
      result.dyingReminder = dyingMessage;
    }
    if (endOfTurnMessage && result && typeof result === "object") {
      result.endOfTurn = endOfTurnMessage;
    }
    // Phase 11.2: signal the shell to rebroadcast chat when an effect expired.
    if (result && typeof result === "object") {
      const expired = (tick) =>
        tick &&
        tick.tick &&
        Array.isArray(tick.tick.expiredEffects) &&
        tick.tick.expiredEffects.length > 0;
      result.effectsTicked = expired(turnEndTick) || expired(turnStartTick);
    }
    if (this.encounter.over) {
      this.status = SESSION_STATUS.FINISHED;
      this._emit("room:finished", { sessionId: this.id });
    }
    return result;
  }

  /**
   * Phase 10.3: resolve Frightened decay and Persistent Damage for the
   * combatant whose turn is ending.
   *
   * Only the directory actor linked through `combatant.actorId` is touched:
   * conditions are replaced by the core result, HP is reduced by the
   * post-IWR persistent damage, and the Dying/Unconscious transition is
   * synchronised through the shared recovery module. The room then posts one
   * public `end-of-turn` card so every client sees the same tick.
   */
  _triggerEndOfTurnEffects(combatant) {
    if (!combatant || typeof combatant !== "object") {
      return null;
    }
    const actorId =
      typeof combatant.actorId === "string" && combatant.actorId.trim() !== ""
        ? combatant.actorId.trim()
        : null;
    if (!actorId) {
      return null;
    }
    const actor = this.directories.actors.entries.find(function (entry) {
      return entry && entry.id === actorId;
    });
    if (!actor || !actor.system) {
      return null;
    }

    const tick = EndOfTurnAndRolls.resolveEndOfTurnEffects({
      actor: actor,
      rollFormulaFn: function (formula) {
        try {
          return Damage.rollDamage({ formula: formula }).total;
        } catch (error) {
          return 0;
        }
      },
      rollD20Fn: function () {
        return 1 + Math.floor(Math.random() * 20);
      },
      calculateDamageFn: DamageApplication.calculateDamageWithIWR,
    });
    if (!tick.changed) {
      return null;
    }

    actor.system.conditions = tick.updatedConditions;

    let hpTransition = null;
    if (tick.totalDamage > 0) {
      const hp = actor.system.attributes && actor.system.attributes.hp;
      if (hp && Number.isFinite(Number(hp.value))) {
        const prevHp = Math.max(0, Math.floor(Number(hp.value) || 0));
        const nextHp = Math.max(0, prevHp - tick.totalDamage);
        const state = PrepareData.readDyingState(actor.system);
        hpTransition = DyingAndRecovery.evaluateHpTransition({
          prevHp: prevHp,
          newHp: nextHp,
          isCritical: false,
          currentDying: state.dying,
          currentWounded: state.wounded,
          currentDoomed: state.doomed,
        });
        hp.value = nextHp;
        if (Number.isFinite(Number(hp.max)) && nextHp > Number(hp.max)) {
          hp.value = Number(hp.max);
        }
        if (hpTransition.changed) {
          PrepareData.synchronizeDyingConditions(actor.system, {
            dying: hpTransition.newDying,
            wounded: hpTransition.newWounded,
            dead: hpTransition.dead,
          });
        }
        // Keep the prepared HP mirror used by the token HP bar and HUD in sync.
        if (
          actor.system.derived &&
          typeof actor.system.derived === "object" &&
          actor.system.derived.hp &&
          typeof actor.system.derived.hp === "object"
        ) {
          actor.system.derived.hp.value = hp.value;
          if (Number.isFinite(Number(hp.max))) {
            actor.system.derived.hp.max = Number(hp.max);
          }
        }
        if (Number.isFinite(Number(combatant.currentHP))) {
          combatant.currentHP = hp.value;
        }
      }
    }

    this._emitDirectoriesUpdate();
    this._emitActorUpdate({
      sessionId: this.id,
      actorId: actor.id,
      actor: clonePlainData(actor),
    });
    this._scheduleSave();

    const name = actor.name || combatant.name || actorId;
    return this._appendSystemChat({
      text: "",
      visibility: "public",
      card: {
        type: "end-of-turn",
        actorId: actorId,
        name: name,
        endOfTurn: {
          name: name,
          actorId: actorId,
          frightened: tick.frightenedChange,
          persistent: tick.persistentResults.map(function (entry) {
            return {
              id: entry.id,
              label: entry.label,
              formula: entry.formula,
              damageType: entry.damageType,
              rawDamage: entry.rawDamage,
              finalDamage: entry.finalDamage,
              immune: entry.immune,
              weaknessApplied: entry.weaknessApplied,
              resistanceApplied: entry.resistanceApplied,
              dc: entry.dc,
              flatRoll: entry.flatRoll,
              recovered: entry.recovered,
            };
          }),
          totalDamage: tick.totalDamage,
        },
      },
    });
  }

  /**
   * Phase 11.2: tick timed `type: "effect"` durations for a combatant at a
   * turn boundary (`turn-start` or `turn-end`). Expired effects are removed
   * from `actor.items[]` (their rule bonuses vanish immediately), the actor is
   * re-derived for character sheets, and every expiry posts a system notice.
   */
  _tickActorEffects(combatant, timing) {
    if (!combatant || typeof combatant !== "object") {
      return null;
    }
    const actorId =
      typeof combatant.actorId === "string" && combatant.actorId.trim() !== ""
        ? combatant.actorId.trim()
        : null;
    if (!actorId) {
      return null;
    }
    const actor = this.directories.actors.entries.find(function (entry) {
      return entry && entry.id === actorId;
    });
    if (!actor || !Array.isArray(actor.items)) {
      return null;
    }

    const tick = EffectDuration.tickActorEffects({ actor: actor, timing: timing });
    if (!tick.changed) {
      return null;
    }

    actor.items = tick.updatedItems;
    const expiredEffectIds = new Set(
      (Array.isArray(tick.expiredEffects) ? tick.expiredEffects : [])
        .map((effect) => effect && effect.id)
        .filter((id) => typeof id === "string" && id !== ""),
    );
    if (expiredEffectIds.size > 0 && actor.system) {
      const conditions = Array.isArray(actor.system.conditions)
        ? actor.system.conditions
        : [];
      actor.system.conditions = conditions.filter(
        (condition) => !expiredEffectIds.has(condition && condition.grantedByEffectId),
      );
    }

    // Re-derive character sheets so expired FlatModifier/IWR/Aura rules stop
    // contributing to the prepared statistics immediately.
    if (actor.actorType !== "npc" && actor.actorType !== "hazard") {
      try {
        actor.system = PrepareData.prepareActorData(actor).system;
      } catch (error) {
        // A malformed sheet must never block the duration tick.
      }
    }

    this._emitDirectoriesUpdate();
    this._emitActorUpdate({
      sessionId: this.id,
      actorId: actor.id,
      actor: clonePlainData(actor),
    });
    this._scheduleSave();

    const name = actor.name || combatant.name || actorId;
    const messages = [];
    for (const expired of tick.expiredEffects) {
      messages.push(
        this._appendSystemChat({
          text: "",
          visibility: "public",
          card: {
            type: "effect-expired",
            name: name,
            effectName: expired.name,
          },
        }),
      );
    }
    return { tick: tick, messages: messages };
  }

  /**
   * Phase 11.4: resolve Fast Healing / Regeneration for the combatant whose
   * turn is starting. Only the linked directory actor is touched; the highest
   * active rule wins and the tick is skipped for dead creatures and for a
   * fast-healing creature already at 0 HP.
   */
  _triggerStartOfTurnFastHealing(combatant) {
    if (!combatant || typeof combatant !== "object") {
      return null;
    }
    const actorId =
      typeof combatant.actorId === "string" && combatant.actorId.trim() !== ""
        ? combatant.actorId.trim()
        : null;
    if (!actorId) {
      return null;
    }
    const actor = this.directories.actors.entries.find(function (entry) {
      return entry && entry.id === actorId;
    });
    if (!actor || !actor.system) {
      return null;
    }

    const tick = CritsShieldFastHealing.resolveStartOfTurnFastHealing({
      actor: actor,
    });
    if (!tick.applied) {
      return null;
    }

    const hp = actor.system.attributes && actor.system.attributes.hp;
    if (!hp || !Number.isFinite(Number(hp.max))) {
      return null;
    }
    hp.value = tick.nextHp;
    if (
      actor.system.derived &&
      typeof actor.system.derived === "object" &&
      actor.system.derived.hp &&
      typeof actor.system.derived.hp === "object"
    ) {
      actor.system.derived.hp.value = tick.nextHp;
      actor.system.derived.hp.max = Number(hp.max);
    }
    if (Number.isFinite(Number(combatant.currentHP))) {
      combatant.currentHP = tick.nextHp;
    }

    this._emitDirectoriesUpdate();
    this._emitActorUpdate({
      sessionId: this.id,
      actorId: actor.id,
      actor: clonePlainData(actor),
    });
    this._scheduleSave();

    const name = actor.name || combatant.name || actorId;
    const label =
      tick.type === "regeneration" ? "Регенерация" : "Быстрое исцеление";
    return this._appendSystemChat({
      text:
        "💚 " +
        label +
        ": " +
        name +
        " восстанавливает +" +
        tick.healed +
        " ХП",
      visibility: "public",
      card: {
        type: "fast-healing",
        actorId: actorId,
        name: name,
        healed: tick.healed,
        previousHp: tick.previousHp,
        nextHp: tick.nextHp,
        maxHp: tick.maxHp,
        fastHealingType: tick.type,
      },
    });
  }

  /**
   * Phase 9.1: post the Recovery Check reminder for the incoming combatant.
   * Only a combatant that is at 0 HP with Dying > 0 needs the card; Dead and
   * stable creatures are skipped.
   */
  _triggerDyingRecoveryReminder(combatant) {
    if (!combatant || typeof combatant !== "object") {
      return null;
    }
    const actorId =
      typeof combatant.actorId === "string" && combatant.actorId.trim() !== ""
        ? combatant.actorId.trim()
        : null;
    if (!actorId) {
      return null;
    }
    const actor = this.directories.actors.entries.find(
      (entry) => entry && entry.id === actorId,
    );
    if (!actor || !actor.system) {
      return null;
    }
    const state = PrepareData.readDyingState(actor.system);
    if (state.dying <= 0 || state.dead) {
      return null;
    }
    const hpValue = Number(
      actor.system.attributes && actor.system.attributes.hp
        ? actor.system.attributes.hp.value
        : 0,
    );
    if (Number.isFinite(hpValue) && hpValue > 0) {
      return null;
    }
    const name = actor.name || combatant.name || actorId;
    const dc = DyingAndRecovery.getRecoveryCheckDC(state.dying);
    return this._appendSystemChat({
      text:
        name +
        ": Умирание " +
        state.dying +
        ". Проверка восстановления (КС " +
        dc +
        ").",
      visibility: "public",
      card: {
        type: "recovery-reminder",
        actorId: actorId,
        name: name,
        dying: state.dying,
        wounded: state.wounded,
        doomed: state.doomed,
        dc: dc,
      },
    });
  }

  /**
   * Step 7.4: evaluate the active combatant's ground surfaces and post a
   * hazardous-terrain chat card (with rolled damage metadata) when needed.
   * Flying combatants (elevation > 0) and non-hazardous zones are ignored.
   */
  _triggerStartOfTurnSurfaceHazard(combatant) {
    if (!combatant || typeof combatant !== "object") {
      return null;
    }
    const sceneId =
      typeof combatant.sceneId === "string" && combatant.sceneId !== ""
        ? combatant.sceneId
        : this.activeSceneId;
    const canvas = this.getSceneCanvas(sceneId);
    const surfaces = Array.isArray(canvas.surfaces) ? canvas.surfaces : [];
    if (surfaces.length === 0) {
      return null;
    }
    const settings = this.getSceneSettings(sceneId);
    const { hazardousSurfaces } = SurfacesAndAuras.getSurfacesUnderToken({
      token: {
        gridX: Number(combatant.x) || 0,
        gridY: Number(combatant.y) || 0,
        size: combatant.size || "med",
        elevation: Number(combatant.elevation) || 0,
      },
      surfaces: surfaces,
      gridSize: settings.gridSize,
    });
    if (hazardousSurfaces.length === 0) {
      return null;
    }

    let total = 0;
    let type = "untyped";
    const surfaceIds = [];
    for (const surface of hazardousSurfaces) {
      const formula =
        typeof surface.damageFormula === "string" && surface.damageFormula.trim()
          ? surface.damageFormula.trim()
          : "1d6";
      let roll = null;
      try {
        roll = Damage.rollDamage({ formula: formula });
      } catch (error) {
        roll = { total: 0 };
      }
      total += Math.max(0, Number(roll.total) || 0);
      type =
        typeof surface.damageType === "string" && surface.damageType !== ""
          ? surface.damageType
          : "untyped";
      if (typeof surface.id === "string") {
        surfaceIds.push(surface.id);
      }
    }
    if (total <= 0) {
      return null;
    }

    return this._appendSystemChat({
      text: "",
      visibility: "public",
      card: {
        type: "surface-hazard",
        name: combatant.name || null,
        damageType: type,
        surfaceIds: surfaceIds,
      },
      damage: { total: total, type: type, traits: [] },
    });
  }

  /**
   * Append a system-authored chat message (hazards). The normal chat pipeline
   * requires a member, but turn-driven terrain is owned by the room.
   */
  _appendSystemChat(data) {
    const input = data !== null && typeof data === "object" ? data : {};
    const message = {
      id: "chat-" + (this._chatSequence + 1),
      timestamp: new Date().toISOString(),
      author: {
        id: "system",
        name: "Система",
        color: "#f2c94c",
        role: "gm",
        characterId: null,
        characterName: null,
        avatar: null,
      },
      text: typeof input.text === "string" ? input.text.trim() : "",
      image: null,
      visibility: normalizeChatVisibility(input.visibility || "public"),
      card: normalizeChatCard(input.card),
      damage: normalizeChatDamage(input.damage, null, input.card),
      save: null,
      dice: null,
      rollData: null,
    };
    this._chatSequence += 1;
    this.chatLog.push(message);
    this._scheduleSave();
    return cloneChatMessage(message);
  }

  /**
   * Step one combatant backwards. The core only exposes `nextTurn`, so the
   * room adjusts the active index directly for the Combat Tracker's "previous"
   * control and re-emits the normal turn event.
   */
  previousTurn() {
    const encounter = this._requireEncounter();
    const roster = encounter.combatants || [];
    if (!encounter.started || roster.length === 0) {
      return { active: null, round: encounter.round, index: -1 };
    }

    let index = encounter.activeCombatantIndex - 1;
    if (index < 0) {
      index = roster.length - 1;
      encounter.round = Math.max(1, encounter.round - 1);
    }
    encounter.activeCombatantIndex = index;
    encounter.over = false;
    if (typeof encounter._syncRound === "function") {
      encounter._syncRound();
    }
    const active = encounter.activeCombatant;
    if (active && typeof active.resetTurn === "function") {
      active.resetTurn({ tickConditions: false, round: encounter.round });
    }
    this.status = SESSION_STATUS.RUNNING;
    this._syncEncounterRound(encounter);
    encounter._emit("turn:changed", {
      active: active,
      activeId: active ? active.id : null,
      previousId: null,
      round: encounter.round,
      index: index,
      turnIndex: index,
      order: encounter.getOrder(),
      kind: "previous",
    });
    // Step 7.4: rewinding also enters the combatant's turn, so hazardous
    // terrain is evaluated here as well.
    const hazardMessage = this._triggerStartOfTurnSurfaceHazard(active);
    const result = { active: active, round: encounter.round, index: index };
    if (hazardMessage) {
      result.surfaceHazard = hazardMessage;
    }
    return result;
  }

  /** Advance until the round counter changes (or the encounter ends). */
  nextRound() {
    const encounter = this._requireEncounter();
    if (!encounter.started) {
      return { round: encounter.round, advanced: false };
    }
    const startRound = encounter.round;
    const rosterLength = Math.max(1, (encounter.combatants || []).length);
    let guard = 0;
    while (
      encounter.round === startRound &&
      !encounter.over &&
      guard < rosterLength + 1
    ) {
      encounter.nextTurn();
      guard += 1;
    }
    if (encounter.over) {
      this.status = SESSION_STATUS.FINISHED;
      this._emit("room:finished", { sessionId: this.id });
    }
    return { round: encounter.round, advanced: encounter.round !== startRound };
  }

  /** End the encounter without deleting the combatants. */
  finishEncounter() {
    const encounter = this.encounter;
    if (!encounter) {
      return { ok: false, reason: "encounter-not-started" };
    }
    encounter.over = true;
    encounter.started = true;
    encounter.activeCombatantIndex = -1;
    this.status = SESSION_STATUS.FINISHED;
    this._emit("room:finished", { sessionId: this.id });
    return { ok: true };
  }

  /** Mirror the encounter clock onto combatants after a manual index change. */
  _syncEncounterRound(encounter) {
    for (const combatant of encounter.combatants || []) {
      if (combatant && typeof combatant === "object") {
        combatant.encounterRound = encounter.round;
      }
    }
  }

  getOrder() {
    if (!this.encounter) {
      return Array.from(this.combatants.keys());
    }
    return this.encounter.combatants.map(function (combatant) {
      return combatant.id;
    });
  }

  _ensureEncounter() {
    const roster = Array.from(this.combatants.values());
    if (roster.length === 0) {
      this.encounter = null;
      return null;
    }

    if (this.encounter) {
      const known = new Set(
        this.encounter.combatants.map(function (combatant) {
          return combatant.id;
        }),
      );
      const sameRoster =
        known.size === roster.length &&
        roster.every(function (combatant) {
          return known.has(combatant.id);
        });
      if (sameRoster) {
        return this.encounter;
      }
      // The core does not support adding combatants to a running encounter,
      // and the room API forbids it before we ever get here.
      if (this.encounter.started) {
        return this.encounter;
      }
    }

    this.encounter = new Encounter({
      combatants: roster,
      eventBus: this.eventBus,
    });
    return this.encounter;
  }

  _requireEncounter() {
    if (!this.encounter) {
      throw new Error("The encounter has not been started yet.");
    }
    return this.encounter;
  }

  // ----------------------------------------------------------- action pipeline

  /** True when a player owns the given directory actor (profile or assignment). */
  _memberControlsActor(member, actorId) {
    if (!member) {
      return false;
    }
    if (roles.isGM(member)) {
      return true;
    }
    if (Array.isArray(member.controlledIds) && member.controlledIds.indexOf(actorId) !== -1) {
      return true;
    }
    const user = this.users ? this.users.get(member.id) : null;
    return Boolean(user && user.characterId === actorId);
  }

  /**
   * Step 5.6: roll initiative for one directory actor from the character sheet.
   *
   * Foundry behaviour:
   *   - the actor becomes a combatant (the encounter is created on demand),
   *   - only that combatant's initiative is rolled,
   *   - the combat tracker order is refreshed immediately.
   *
   * @param {object} actorEntry directory actor
   * @param {object} [options] `{ statistic, secret }`
   * @returns {{active:object|null, initiative:object, order:object[]}}
   */
  rollActorInitiative(actorEntry, options) {
    const opts = options !== null && typeof options === "object" ? options : {};
    const prepared = PrepareData.prepareActorData(actorEntry);
    const system = prepared.system || {};
    const actorId = actorEntry.id;
    const requested =
      typeof opts.statistic === "string" && opts.statistic.trim() !== ""
        ? opts.statistic
        : system.initiative && system.initiative.statistic;
    const statistic = String(requested || "perception").trim().toLowerCase();
    const modifier = initiativeModifierForSystem(system, statistic);

    const scene = this.getSceneCanvas(this.activeSceneId);
    const sceneToken = Array.isArray(scene.tokens)
      ? scene.tokens.find(function (token) {
          return token && token.actorId === actorId;
        })
      : null;

    const skills = {};
    for (const [key, value] of Object.entries(system.skills || {})) {
      skills[key] = finiteInteger(value && typeof value === "object" ? value.mod : value, 0);
    }
    const saves = {};
    for (const key of ["fortitude", "reflex", "will"]) {
      const save = system.saves ? system.saves[key] : null;
      saves[key] = finiteInteger(save && typeof save === "object" ? save.mod : save, 0);
    }
    // Initiative reads the chosen statistic from `skills` (see core Initiative).
    skills.perception = finiteInteger(system.perception && system.perception.mod, 0);
    for (const key of Object.keys(saves)) {
      skills[key] = saves[key];
    }

    const maxHP = Math.max(
      1,
      finiteInteger(
        system.derived && system.derived.hp
          ? system.derived.hp.max
          : system.attributes && system.attributes.hp
            ? system.attributes.hp.max
            : 1,
        1,
      ),
    );
    const rawCurrent = finiteInteger(
      system.attributes && system.attributes.hp ? system.attributes.hp.value : maxHP,
      maxHP,
    );

    const spec = {
      id: actorId,
      actorId: actorId,
      name: actorEntry.name || actorId,
      img: actorEntry.img || null,
      alliance: actorEntry.actorType === "npc" ? "enemy" : "player",
      x: sceneToken ? finiteInteger(sceneToken.gridX, 0) : 0,
      y: sceneToken ? finiteInteger(sceneToken.gridY, 0) : 0,
      maxHP: maxHP,
      currentHP: Math.max(1, Math.min(maxHP, rawCurrent)),
      ac: Math.max(
        1,
        finiteInteger(
          system.attributes && system.attributes.ac
            ? system.attributes.ac.value
            : system.derived && system.derived.armorClass
              ? system.derived.armorClass.value
              : 10,
          10,
        ),
      ),
      saves: saves,
      skills: skills,
    };

    let encounter = this.encounter;
    let combatant =
      this.combatants.get(actorId) ||
      Array.from(this.combatants.values()).find(function (entry) {
        return entry && entry.actorId === actorId;
      }) ||
      null;

    if (!combatant) {
      const liveEncounter = this.encounter;
      if (liveEncounter && liveEncounter.started) {
        // A started (or finished) encounter cannot accept `addCombatant`, so
        // append directly to the live roster and register it for tie-breaking.
        combatant = new Combatant(spec);
        this._applyCombatantPresentation(combatant, spec);
        this.combatants.set(combatant.id, combatant);
        liveEncounter.combatants.push(combatant);
        if (typeof liveEncounter._register === "function") {
          liveEncounter._register(combatant);
        }
      } else {
        combatant = this.addCombatant(spec);
        encounter = this.encounter;
      }
    } else {
      // Refresh sheet-derived numbers without disturbing the current HP pool.
      combatant.name = spec.name;
      combatant.ac = spec.ac;
      combatant.saves = Object.assign({}, combatant.saves, saves);
      combatant.maxHP = spec.maxHP;
      combatant.currentHP = Math.max(
        1,
        Math.min(
          spec.maxHP,
          Number.isInteger(combatant.currentHP) ? combatant.currentHP : spec.currentHP,
        ),
      );
    }

    if (!encounter) {
      encounter = this._ensureEncounter();
    }
    if (!encounter) {
      throw new Error("Could not create an encounter for " + actorId + ".");
    }

    const d20 = 1 + Math.floor(Math.random() * 20);
    combatant.initiativeRoll = d20;
    combatant.initiativeStatistic = statistic;
    combatant.initiativeModifier = modifier;
    combatant.initiative = d20 + modifier;
    combatant.skills = Object.assign({}, combatant.skills, { [statistic]: modifier });

    let active;
    if (!encounter.started) {
      active = encounter.startEncounter();
      this.status = SESSION_STATUS.RUNNING;
      this.startedAt = this.startedAt || new Date().toISOString();
      this._emit("room:started", { sessionId: this.id, order: this.getOrder() });
    } else {
      const activeId = encounter.activeCombatant ? encounter.activeCombatant.id : null;
      encounter.combatants = Initiative.sortInitiative(
        encounter.combatants,
        encounter.registration,
      );
      if (activeId) {
        const index = encounter.combatants.findIndex(function (entry) {
          return entry.id === activeId;
        });
        if (index !== -1) {
          encounter.activeCombatantIndex = index;
        }
      }
      this._syncEncounterRound(encounter);
      active = encounter.activeCombatant;
    }

    return {
      active: active,
      initiative: {
        combatantId: combatant.id,
        d20: d20,
        modifier: modifier,
        statistic: statistic,
        total: d20 + modifier,
      },
      order: this.getOrder(),
    };
  }

  /**
   * Validate and execute one action intent on behalf of a connected client.
   *
   * @param {string} clientRole "gm" | "player"
   * @param {string} clientId member id
   * @param {{action:string,payload?:object}} intent
   * @returns {object}
   */
  dispatchAction(clientRole, clientId, intent) {
    const member = this.members.get(clientId) || {
      id: clientId,
      role: clientRole,
      controlledIds: [],
    };
    const role = clientRole || member.role;
    const command = intent !== null && typeof intent === "object" ? intent : {};
    const action = asNonEmptyString(command.action);
    if (action === null) {
      return { ok: false, reason: "invalid-intent", message: "Missing action." };
    }
    if (!SUPPORTED_ACTIONS.has(action)) {
      return {
        ok: false,
        reason: "unknown-action",
        message: "Unknown action: " + action,
      };
    }

    const payload =
      command.payload !== null &&
      typeof command.payload === "object" &&
      !Array.isArray(command.payload)
        ? command.payload
        : {};
    const isGM = roles.isGM(member) || role === roles.ROLES.GM;

    // Step 5.6: rolling initiative from a character sheet. The target is a
    // directory actor, not a pre-registered combatant, so this path runs before
    // the encounter/turn checks and creates the encounter on demand.
    const sheetActorId =
      action === "roll-initiative" ? asNonEmptyString(payload.actorId) : null;
    if (sheetActorId !== null) {
      const actorEntry = this.directories.actors.entries.find(function (entry) {
        return entry && entry.id === sheetActorId;
      });
      if (actorEntry) {
        if (!this._memberControlsActor(member, sheetActorId)) {
          return {
            ok: false,
            reason: "permission-denied",
            message: "Players may only roll initiative for their own character.",
          };
        }
        // Remember ownership so the player's subsequent turn actions resolve.
        if (
          Array.isArray(member.controlledIds) &&
          member.controlledIds.indexOf(sheetActorId) === -1
        ) {
          member.controlledIds.push(sheetActorId);
        }
        const logStart = this.combatLog.length;
        let outcome;
        try {
          outcome = this.rollActorInitiative(actorEntry, payload);
        } catch (error) {
          return {
            ok: false,
            reason: "invalid-action",
            message: error instanceof Error ? error.message : String(error),
          };
        }
        return {
          ok: true,
          action: action,
          result: outcome,
          state: this.serializeState(),
          logEntries: this.combatLog.slice(logStart),
        };
      }
    }

    const encounter = this.encounter;
    if (!encounter) {
      return {
        ok: false,
        reason: "encounter-not-started",
        message: "The encounter has not been started yet.",
      };
    }

    const activeId = encounter.activeCombatant ? encounter.activeCombatant.id : null;

    if (GM_ONLY_ACTIONS.has(action) && !isGM) {
      return {
        ok: false,
        reason: "permission-denied",
        message: "Only the GM can perform this action.",
      };
    }

    let actorId = resolveActorId(command, payload);
    if (actorId === null && action === "end-turn") {
      actorId = activeId;
    }
    if (actorId === null && !isGM && member.controlledIds.length === 1) {
      actorId = member.controlledIds[0];
    }

    if (!isGM) {
      if (actorId === null) {
        return {
          ok: false,
          reason: "permission-denied",
          message: "A player must specify a combatant they control.",
        };
      }
      if (!roles.canControlCombatant(member, actorId)) {
        return {
          ok: false,
          reason: "permission-denied",
          message: "Players may only command their assigned combatant.",
        };
      }
      if (!encounter.started || activeId !== actorId) {
        return {
          ok: false,
          reason: "not-your-turn",
          message: "It is not this combatant's turn.",
        };
      }
    }

    let actor = null;
    if (actorId !== null) {
      actor = this.combatants.get(actorId) || null;
      if (!actor) {
        return {
          ok: false,
          reason: "combatant-not-found",
          message: "Unknown combatant: " + actorId,
        };
      }
    }
    if (!ACTORLESS_ACTIONS.has(action) && !actor) {
      return {
        ok: false,
        reason: "invalid-intent",
        message: "Action requires combatantId.",
      };
    }

    const target = resolveTarget(this.combatants, payload);
    if (TARGET_ACTIONS.has(action) && !target) {
      return {
        ok: false,
        reason: "invalid-target",
        message: "Action requires a valid targetId.",
      };
    }

    const logStart = this.combatLog.length;
    let result;
    try {
      result = this._performAction(action, {
        actor: actor,
        target: target,
        payload: payload,
        encounter: encounter,
      });
    } catch (error) {
      return {
        ok: false,
        reason: "invalid-action",
        message: error instanceof Error ? error.message : String(error),
      };
    }

    if (result !== null && typeof result === "object" && result.ok === false) {
      return {
        ok: false,
        reason: result.reason || "action-rejected",
        message: result.reason || "action-rejected",
      };
    }

    if (action === "roll-initiative") {
      if (this.status !== SESSION_STATUS.RUNNING) {
        this.status = SESSION_STATUS.RUNNING;
        this.startedAt = new Date().toISOString();
      }
    } else if (this.status === SESSION_STATUS.LOBBY && encounter.started) {
      // `end-turn` auto-starts a prepared encounter in the core; mirror that
      // in the room lifecycle.
      this.status = SESSION_STATUS.RUNNING;
      this.startedAt = this.startedAt || new Date().toISOString();
    }

    return {
      ok: true,
      action: action,
      result: result,
      state: this.serializeState(),
      logEntries: this.combatLog.slice(logStart),
    };
  }

  _performAction(action, context) {
    const actor = context.actor;
    const target = context.target;
    const payload = context.payload;
    const encounter = context.encounter;
    const roster = encounter.getOrder();

    const options = Object.assign({}, payload.options || {}, payload);
    delete options.options;
    options.map = this.map;
    options.combatants = roster;
    options.allies = roster;

    switch (action) {
      case "stride":
        return Actions.Stride.performStride(
          Object.assign(options, {
            combatant: actor,
            destination: normalizeCell(payload.destination || payload.target),
          }),
        );
      case "step":
        return Actions.Step.performStep(
          Object.assign(options, {
            combatant: actor,
            destination: normalizeCell(payload.destination || payload.target),
          }),
        );
      case "strike":
        return Actions.Strike.performStrike(
          Object.assign(options, { attacker: actor, target: target }),
        );
      case "cast-spell":
        return Actions.CastSpell.performCastSpell(
          Object.assign(options, {
            caster: actor,
            target: target,
            spell: payload.spell,
          }),
        );
      case "raise-shield":
        return Actions.RaiseShield.performRaiseShield({ combatant: actor });
      case "take-cover":
        return Actions.TakeCover.performTakeCover(
          Object.assign(options, {
            combatant: actor,
            attacker: resolveCombatantRef(
              this.combatants,
              payload.attackerId || payload.attacker,
            ),
          }),
        );
      case "trip":
        return Actions.Trip.performTrip(
          Object.assign(options, { attacker: actor, target: target }),
        );
      case "shove":
        return Actions.Shove.performShove(
          Object.assign(options, { attacker: actor, target: target }),
        );
      case "grapple":
        return Actions.Grapple.performGrapple(
          Object.assign(options, { attacker: actor, target: target }),
        );
      case "stand":
        return Actions.Stand.performStand(
          Object.assign(options, { combatant: actor }),
        );
      case "escape":
        return Actions.Escape.performEscape(
          Object.assign(options, {
            actor: actor,
            source:
              resolveCombatantRef(
                this.combatants,
                payload.sourceId || payload.source,
              ) ||
              (payload.source && typeof payload.source === "object"
                ? payload.source
                : options.source),
          }),
        );
      case "end-turn": {
        const nextOptions = Object.assign({}, payload.options || {}, payload);
        delete nextOptions.combatantId;
        delete nextOptions.actorId;
        return this.nextTurn(nextOptions);
      }
      case "roll-initiative": {
        const initiativeOptions = Object.assign({}, payload.options || {}, payload);
        const active = encounter.rollInitiative(initiativeOptions);
        this.startedAt = this.startedAt || new Date().toISOString();
        return active;
      }
      default:
        throw new Error("Unknown action: " + String(action));
    }
  }

  // --------------------------------------------------------------- snapshots

  /** Full serializable combat state (map, encounter clock, combatants, hazards). */
  serializeState() {
    const encounter = this.encounter;
    if (!encounter) {
      return {
        version: Serializer.SERIALIZATION_VERSION,
        status: this.status,
        activeSceneId: this.activeSceneId,
        encounter: null,
        map: Serializer.serializeMap(this.map),
        combatants: [],
        hazards: [],
      };
    }
    const state = Serializer.serializeCombatState({
      encounter: encounter,
      map: this.map,
      combatants: encounter.getOrder(),
    });
    state.status = this.status;
    // The headless serializer does not know about presentation-scoped scenes,
    // so re-attach the room-level scene binding for the client token filter.
    state.activeSceneId = this.activeSceneId;
    state.combatants = state.combatants.map((combatant) => {
      const source = this.combatants.get(combatant.id);
      return Object.assign({}, combatant, {
        sceneId: source && source.sceneId !== undefined ? source.sceneId : null,
        actorId:
          source && source.actorId !== undefined ? source.actorId : null,
      });
    });
    return state;
  }

  // ------------------------------------------------------------- broadcasts

  /** Register a broadcast listener. Returns an unsubscribe function. */
  subscribe(listener) {
    if (typeof listener !== "function") {
      throw new TypeError("subscribe() expects a function.");
    }
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  _recordEvent(eventType, payload) {
    let safePayload = null;
    try {
      safePayload = sanitizeLogPayload(payload, new Set(), 0);
    } catch (error) {
      safePayload = null;
    }
    const entry = {
      id: "log-" + (this._logSequence + 1),
      timestamp: new Date().toISOString(),
      type: eventType,
      payload: safePayload,
      message: formatLogMessage(eventType, payload),
    };
    this._logSequence += 1;
    this.combatLog.push(entry);
    return entry;
  }

  _emit(type, payload) {
    if (this.eventBus && typeof this.eventBus.emit === "function") {
      this.eventBus.emit(type, payload);
      return;
    }
    for (const listener of this._listeners) {
      try {
        listener(type, payload);
      } catch (error) {
        // Keep the remaining listeners alive when there is no event bus.
      }
    }
  }

  /** Public room state, safe to send to every connected member. */
  snapshot() {
    return {
      id: this.id,
      name: this.name,
      status: this.status,
      createdAt: this.createdAt,
      round: this.encounter ? this.encounter.round : 0,
      activeCombatantId: this.encounter && this.encounter.activeCombatant
        ? this.encounter.activeCombatant.id
        : null,
      combatants: Array.from(this.combatants.values()).map(function (combatant) {
        return {
          id: combatant.id,
          name: combatant.name,
          alliance: combatant.alliance,
          initiative: combatant.initiative,
          x: combatant.x,
          y: combatant.y,
          currentHP: combatant.currentHP,
          maxHP: combatant.maxHP,
          defeated: Boolean(combatant.isDefeated),
          sceneId: combatant.sceneId === undefined ? null : combatant.sceneId,
          actorId:
            combatant.actorId === undefined ? null : combatant.actorId,
        };
      }),
      members: Array.from(this.members.values()).map(function (member) {
        return { id: member.id, name: member.name, role: member.role };
      }),
      users: this.getUsers(),
      profiles: this.getProfiles(),
      directories: this.getDirectories({ includeFog: false }),
      activeSceneId: this.activeSceneId,
      sceneCanvas: this.getSceneCanvas(this.activeSceneId),
      scene: this.getSceneSettings(this.activeSceneId),
      // Step 7.1: per-player token targeting, used by the canvas reticle and by
      // attack rolls from the sheet/hotbar.
      targetsByUser: this.getTargetsByUser(),
      // Step 5.3/5.4: encoded per-actor fog textures of the active scene.
      sceneFogExploration: this.getSceneFogCollection(this.activeSceneId),
    };
  }
}

module.exports = {
  EncounterSession,
  SESSION_STATUS,
};
