/**
 * Step 8.1 — client-side per-token vision policy.
 *
 * Pure helpers shared by `VisionLayer`, `TokenLayer` and the tests. They turn
 * the viewer identity + owned tokens into a list of observers, derive each
 * observer's sight radius from PF2e senses and the live illumination, and
 * decide which foreign tokens are currently visible.
 *
 * Nothing here touches PixiJS: the layer only renders what these functions
 * return. Recalculation is explicitly discrete (token drop, door/wall change,
 * light/darkness change, selection change, actor update).
 */

import TokenVision from "@pf2e/core/src/Core/Rules/token-vision.js";

import { OWNERSHIP_LEVELS, getOwnershipLevel } from "../ui/permissions.js";

/** PF2e vision is unlimited by default; the canvas caps it at 100 ft. */
export const DEFAULT_SIGHT_RADIUS_PX = 2000;

/** An observer needs at least the Observer (2) ownership level. */
export const OBSERVER_OWNERSHIP_LEVEL = OWNERSHIP_LEVELS.OBSERVER;

/** Personal light radius in darkness without darkvision (one 5-ft cell). */
export const DARKNESS_SIGHT_FEET = 5;

/**
 * Normalize the toolbar's darkness scale (light / dim / dark) or an already
 * numeric scale (0..1) into the core `darknessLevel` contract.
 *
 * @param {string|number|undefined|null} value
 * @returns {number}
 */
export function normalizeDarknessLevel(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.min(1, Math.max(0, value));
  }
  const key = String(value || "light").toLowerCase();
  if (key === "dark" || key === "darkness") {
    return 1;
  }
  if (key === "dim" || key === "dimlight") {
    return 0.5;
  }
  return 0;
}

/** Actor linked to a token, tolerating scene, combatant and cached shapes. */
export function getTokenActor(token, actors) {
  if (!token) {
    return null;
  }
  if (token.actorData && typeof token.actorData === "object") {
    return token.actorData;
  }
  if (token.actor && typeof token.actor === "object") {
    return token.actor;
  }
  const actorId =
    token.actorId ||
    (token.sceneToken && token.sceneToken.actorId) ||
    (token.combatantData && token.combatantData.actorId) ||
    null;
  if (!actorId) {
    return null;
  }
  if (actors && typeof actors.get === "function") {
    return actors.get(actorId) || null;
  }
  if (actors && typeof actors === "object") {
    return actors[actorId] || null;
  }
  return null;
}

/** GM-hidden token (the future Token HUD "eye" toggle uses the same field). */
export function isTokenHiddenFromPlayers(token) {
  if (!token) {
    return false;
  }
  return Boolean(
    token.hidden ||
      token.sceneToken?.hidden ||
      token.actorToken?.hidden ||
      token.actorData?.hidden,
  );
}

/** Can this user build line of sight from the token's actor? */
export function isObserverToken(token, actors, userId, role) {
  if (role === "gm") {
    return true;
  }
  const actor = getTokenActor(token, actors);
  if (!actor) {
    return false;
  }
  return (
    getOwnershipLevel(actor, userId, role) >= OBSERVER_OWNERSHIP_LEVEL
  );
}

/**
 * Tokens whose vision is rendered for the current viewer.
 *
 * - GM with a selected map token: that token (individual preview).
 * - GM without selection: no observers (the whole map is revealed).
 * - Player: every token whose actor is Observer/Owner for this user.
 *
 * @param {{tokens?: Iterable<object>, actors?: Map<string,object>|object, userId?: string|null, role?: string, selectedTokenId?: string|null}} input
 * @returns {object[]}
 */
export function selectObserverTokens(input) {
  const options = input || {};
  const tokens = options.tokens ? Array.from(options.tokens) : [];
  const role = options.role === "gm" ? "gm" : "player";
  if (role === "gm") {
    if (!options.selectedTokenId) {
      return [];
    }
    const selected = tokens.find(
      (token) => token && token.combatantId === options.selectedTokenId,
    );
    return selected ? [selected] : [];
  }
  return tokens.filter((token) =>
    isObserverToken(token, options.actors, options.userId, role),
  );
}

/** Observer's center in world pixels (tokens store their center in x/y). */
export function tokenCenter(token) {
  return {
    x: Number(token?.centerX ?? token?.x ?? 0),
    y: Number(token?.centerY ?? token?.y ?? 0),
  };
}

/** Convert a light layer source into the core illumination contract. */
export function normalizeLightSources(lights) {
  return (Array.isArray(lights) ? lights : []).map((light) => ({
    x: Number(light?.x) || 0,
    y: Number(light?.y) || 0,
    brightRadius:
      light?.brightRadius ?? light?.brightFeet ?? light?.bright ?? 0,
    dimRadius: light?.dimRadius ?? light?.dimFeet ?? light?.dim ?? 0,
    hidden: Boolean(light?.hidden),
  }));
}

/**
 * Local sight radius in world pixels.
 *
 * PF2e Remastered:
 *   - bright light: full sight;
 *   - dim light: full sight (ordinary vision is only concealed);
 *   - darkness: darkvision keeps full sight, anyone else only perceives their
 *     own 5-ft square;
 *   - blinded: no sight at all.
 *
 * A token standing inside a torch's bright radius is treated as being in
 * bright light even when the scene darkness scale is "dark".
 */
export function resolveSightRadius(input) {
  const options = input || {};
  const senses = TokenVision.extractActorSenses(options.actor);
  if (senses.isBlinded) {
    return { radius: 0, senses, illumination: "blinded" };
  }

  const baseRadius = Math.max(
    1,
    Number(options.baseRadius) > 0
      ? Number(options.baseRadius)
      : DEFAULT_SIGHT_RADIUS_PX,
  );
  const gridSize =
    Number(options.gridSize) > 0 ? Number(options.gridSize) : 100;
  const darknessLevel = normalizeDarknessLevel(options.darknessLevel);
  const illumination = TokenVision.evaluatePointIllumination({
    point: tokenCenter(options.token),
    lights: normalizeLightSources(options.lights),
    walls: Array.isArray(options.walls) ? options.walls : [],
    darknessLevel,
    gridSize,
  });

  if (illumination === "bright" || illumination === "dim") {
    return { radius: baseRadius, senses, illumination };
  }
  return {
    radius: senses.hasDarkvision
      ? baseRadius
      : (DARKNESS_SIGHT_FEET / 5) * gridSize,
    senses,
    illumination,
  };
}

/**
 * Build one observer's raycast polygon.
 *
 * @returns {{tokenId:string|null, origin:{x:number,y:number}, polygon:Array<{x:number,y:number}>, radius:number, illumination:string, senses:object}}
 */
export function computeObserverVision(input) {
  const options = input || {};
  const origin = tokenCenter(options.token);
  const sight = resolveSightRadius(options);
  const polygon =
    sight.radius > 0
      ? TokenVision.computeVisibilityPolygon({
          origin,
          walls: Array.isArray(options.walls) ? options.walls : [],
          maxRangePx: sight.radius,
        })
      : [];
  return {
    tokenId:
      options.token?.combatantId ?? options.token?.actorTokenId ?? null,
    origin,
    polygon,
    radius: sight.radius,
    illumination: sight.illumination,
    senses: sight.senses,
  };
}

/**
 * Decide which tokens are visible to the viewer.
 *
 * A token is visible when at least one observer has an unobstructed line of
 * sight and enough light/senses to perceive it. Observer tokens always see
 * themselves; GM-hidden tokens are invisible to players.
 *
 * @returns {{visibilityByTokenId:Object<string,{visible:boolean,illumination:string,concealedByDimLight:boolean}>, visibleCount:number}}
 */
export function evaluateTokenVisibility(input) {
  const options = input || {};
  const tokens = options.tokens ? Array.from(options.tokens) : [];
  const observers = Array.isArray(options.observers) ? options.observers : [];
  const observerIds = new Set(
    observers
      .map((observer) => observer?.combatantId)
      .filter((id) => typeof id === "string" && id !== ""),
  );
  const visibilityByTokenId = {};
  let visibleCount = 0;

  for (const token of tokens) {
    if (!token) {
      continue;
    }
    const id = token.combatantId;
    if (typeof id !== "string" || id === "") {
      continue;
    }

    if (observerIds.has(id)) {
      visibilityByTokenId[id] = {
        visible: true,
        illumination: "self",
        concealedByDimLight: false,
      };
      visibleCount += 1;
      continue;
    }

    if (isTokenHiddenFromPlayers(token)) {
      visibilityByTokenId[id] = {
        visible: false,
        illumination: "hidden",
        concealedByDimLight: false,
      };
      continue;
    }

    const targetPoint = tokenCenter(token);
    let best = {
      visible: false,
      illumination: observers.length === 0 ? "no-observer" : "blocked",
      concealedByDimLight: false,
    };

    for (const observer of observers) {
      const actor = getTokenActor(observer, options.actors);
      const result = TokenVision.checkTokenVisibility({
        observerToken: actor ? { ...observer, actor: actor } : observer,
        targetPoint,
        walls: Array.isArray(options.walls) ? options.walls : [],
        lights: normalizeLightSources(options.lights),
        darknessLevel: normalizeDarknessLevel(options.darknessLevel),
        gridSize:
          Number(options.gridSize) > 0 ? Number(options.gridSize) : 100,
      });
      if (result.visible) {
        best = result;
        break;
      }
      if (best.illumination === "blocked" && result.illumination !== "blocked") {
        best = result;
      }
    }

    visibilityByTokenId[id] = best;
    if (best.visible) {
      visibleCount += 1;
    }
  }

  return { visibilityByTokenId, visibleCount };
}

/** Vision radius in feet for the localization/UI badges. */
export function sightRadiusFeet(radiusPx, gridSize) {
  const grid = Number(gridSize) > 0 ? Number(gridSize) : 100;
  return Math.round((Number(radiusPx) || 0) / grid) * 5;
}
