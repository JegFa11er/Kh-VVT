/**
 * Step 7.1: build the compact attacker/target snapshots that accompany an
 * attack roll.
 *
 * The client never rolls the d20 for an attack: the server owns the random
 * source for `/r 1d20…`. What the client can do is tell the server *who* is
 * attacking and *which tokens* are currently targeted, together with the base
 * AC and condition list of every target. The server then resolves
 * `Rules.AttackResolution` against the rolled total for each target.
 *
 * Everything here is pure: tokens/actors are passed in (with a `window.pf2e`
 * fallback for the live canvas), so the module is unit-testable in Node.
 */

import { prepareActorData } from "./windows/character/character-data.js";
import { getActorAuras } from "./aura-state.js";
import TacticalPosition from "@pf2e/core/src/Core/Rules/tactical-position.js";

function finiteInteger(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : null;
}

/**
 * Normalize one condition row from either the sheet contract
 * (`{ value: "frightened", value2: 2 }`) or a serialized Combatant
 * (`{ slug, name, label, value }`).
 *
 * @returns {{value: string, value2: number}|null}
 */
export function normalizeConditionRow(raw) {
  if (typeof raw === "string") {
    const value = raw.trim().toLowerCase();
    return value === "" ? null : { value, value2: 0 };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }

  let value = "";
  let stage = 0;
  if (raw.value && typeof raw.value === "object") {
    value = String(raw.value.value || raw.value.slug || "").trim().toLowerCase();
    const nested =
      raw.value.value2 !== undefined ? raw.value.value2 : raw.value.value;
    const parsed = finiteInteger(nested);
    stage = parsed === null ? 0 : Math.max(0, parsed);
  } else if (typeof raw.value === "string") {
    value = raw.value.trim().toLowerCase();
    const parsed = finiteInteger(raw.value2);
    stage = parsed === null ? 0 : Math.max(0, parsed);
  } else {
    value = String(raw.slug || raw.name || "").trim().toLowerCase();
    const parsed = finiteInteger(
      raw.value2 !== undefined ? raw.value2 : raw.value,
    );
    stage = parsed === null ? 0 : Math.max(0, parsed);
  }

  if (value === "") {
    return null;
  }
  return { value, value2: Math.min(stage, 99) };
}

/** Normalize a whole condition array; unknown rows are dropped. */
export function normalizeConditions(raw) {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result = [];
  for (const entry of raw.slice(0, 40)) {
    const condition = normalizeConditionRow(entry);
    if (condition) {
      result.push(condition);
    }
  }
  return result;
}

/**
 * Attacker snapshot from a directory actor entry. Only the values the core
 * resolver needs are sent: id, name, base AC and conditions.
 */
export function actorCombatSnapshot(actor) {
  if (!actor || typeof actor !== "object") {
    return null;
  }
  // Step 7.4: include live aura FlatModifiers (status/circumstance stacking is
  // handled by the shared preparation pipeline). Without an active aura the
  // caller's already-prepared system is authoritative.
  let system = actor.system && typeof actor.system === "object" ? actor.system : null;
  const activeAuras = getActorAuras(actor.id);
  if (!system || activeAuras.length > 0) {
    try {
      const prepared = prepareActorData(actor, { activeAuras: activeAuras });
      system = prepared.system || system;
    } catch (error) {
      system = system || null;
    }
  }

  const acCandidates = [
    system && system.derived && system.derived.armorClass
      ? system.derived.armorClass.value
      : null,
    system && system.attributes && system.attributes.ac
      ? system.attributes.ac.value
      : null,
    actor.ac,
  ];
  let ac = null;
  for (const candidate of acCandidates) {
    const parsed = finiteInteger(candidate);
    if (parsed !== null && parsed > 0) {
      ac = parsed;
      break;
    }
  }

  // Imported or hand-authored actors may not have a prepared `derived` block
  // yet; run the sheet pipeline once so the AC is authoritative.
  if (ac === null) {
    try {
      const prepared = prepareActorData(actor, {
        activeAuras: getActorAuras(actor.id),
      });
      system = prepared.system || system;
      const derived =
        system && system.derived && system.derived.armorClass
          ? system.derived.armorClass.value
          : null;
      const parsed = finiteInteger(derived);
      if (parsed !== null && parsed > 0) {
        ac = parsed;
      }
    } catch (error) {
      ac = null;
    }
  }

  return {
    id: typeof actor.id === "string" ? actor.id : null,
    name: typeof actor.name === "string" ? actor.name : null,
    ac: ac === null ? undefined : ac,
    conditions: normalizeConditions(system ? system.conditions : actor.conditions),
  };
}

/**
 * Target snapshot from a canvas token:
 *  - actor-linked tokens use the directory actor's prepared AC;
 *  - combatant tokens use the serialized combatant `ac`/`conditions`.
 */
export function tokenCombatSnapshot(token, directories, fallbackName) {
  if (!token || typeof token !== "object") {
    return null;
  }

  const tokenId =
    token.actorTokenId || token.combatantId || token.id || null;

  const actor =
    token.actorData ||
    (directories &&
    directories.actors &&
    Array.isArray(directories.actors.entries) &&
    token.actorId
      ? directories.actors.entries.find((entry) => entry.id === token.actorId)
      : null);

  if (actor) {
    const snapshot = actorCombatSnapshot(actor);
    if (!snapshot) {
      return null;
    }
    return {
      tokenId,
      actorId: actor.id || token.actorId || null,
      name: snapshot.name || fallbackName || tokenId,
      ac: snapshot.ac,
      conditions: snapshot.conditions,
    };
  }

  const combatant = token.combatantData || null;
  if (combatant) {
    const ac = finiteInteger(combatant.ac);
    return {
      tokenId,
      actorId: combatant.actorId || null,
      name: combatant.name || fallbackName || tokenId,
      ac: ac === null ? undefined : ac,
      conditions: normalizeConditions(combatant.conditions),
    };
  }

  return null;
}

/**
 * Scene geometry used when the caller does not pass an explicit `scene`.
 * The live canvas (`window.pf2e`) always paints the active scene or the GM's
 * previewed scene, so its wall layer is the authoritative battlefield.
 *
 * @returns {{gridSize:number, walls:object[]}}
 */
function defaultTacticalScene() {
  if (typeof window === "undefined" || !window.pf2e) {
    return { gridSize: 100, walls: [] };
  }
  const gridSize = Number(window.pf2e.grid && window.pf2e.grid.gridSize);
  const walls =
    window.pf2e.wallLayer && Array.isArray(window.pf2e.wallLayer.walls)
      ? window.pf2e.wallLayer.walls
      : [];
  return {
    gridSize: Number.isFinite(gridSize) && gridSize > 0 ? gridSize : 100,
    walls,
  };
}

/** Stable id shared by the attack snapshot and the geometric roster. */
export function tacticalTokenId(token) {
  if (!token || typeof token !== "object") {
    return null;
  }
  return (
    token.actorTokenId ||
    token.combatantId ||
    token.id ||
    (token.sceneToken && token.sceneToken.id) ||
    null
  );
}

/**
 * Foundry-style disposition used by the core flanking check. Serialized room
 * combatants carry `alliance` instead, and directory actors carry `actorType`.
 */
function tacticalDisposition(token) {
  const rawDisposition =
    token.disposition ??
    token.combatantData?.disposition ??
    token.actorData?.disposition;
  const explicit =
    rawDisposition === null || rawDisposition === undefined
      ? NaN
      : Number(rawDisposition);
  if (Number.isFinite(explicit)) {
    return explicit;
  }
  const alliance =
    token.alliance ??
    token.combatantData?.alliance ??
    token.actorData?.alliance;
  if (alliance === "enemy") {
    return -1;
  }
  if (alliance === "player") {
    return 1;
  }
  const actorType =
    token.actorData?.actorType ||
    token.actorData?.system?.details?.actorType;
  if (actorType === "npc" || actorType === "hazard") {
    return -1;
  }
  return 1;
}

/**
 * The core reads `token.actor.system.attributes.hp/conditions/reach`. Actor
 * tokens already expose that shape; serialized combatants are wrapped here so
 * HP 0, `defeated` and conditions still disable a flanker.
 */
function tacticalActorFor(token) {
  const actor = token.actorData;
  if (actor && typeof actor === "object") {
    return actor;
  }
  const combatant = token.combatantData;
  if (!combatant || typeof combatant !== "object") {
    return undefined;
  }
  const conditions = Array.isArray(combatant.conditions)
    ? combatant.conditions.slice()
    : [];
  if (combatant.defeated) {
    const alreadyDead = conditions.some((entry) => {
      const slug =
        typeof entry === "string"
          ? entry
          : entry && (entry.slug || entry.id || entry.name);
      return String(slug || "").toLowerCase() === "dead";
    });
    if (!alreadyDead) {
      conditions.push({ slug: "dead" });
    }
  }
  const currentHP =
    combatant.currentHP !== undefined
      ? Number(combatant.currentHP)
      : combatant.defeated
        ? 0
        : 1;
  return {
    id: combatant.actorId || combatant.id || null,
    name: combatant.name || null,
    alliance: combatant.alliance,
    system: {
      attributes: {
        hp: { value: currentHP },
        reach: {
          value:
            combatant.reachFeet !== undefined
              ? Number(combatant.reachFeet)
              : 5,
        },
      },
      traits: { size: { value: combatant.size || "medium" } },
      conditions,
    },
  };
}

/** Plain token snapshot consumed by `Rules.TacticalPosition`. */
export function tacticalTokenView(token) {
  if (!token || typeof token !== "object") {
    return null;
  }
  const actor = tacticalActorFor(token);
  const combatant = token.combatantData || null;
  const sceneToken = token.sceneToken || token.actorToken || null;
  const gridX =
    token.gridX !== undefined
      ? token.gridX
      : sceneToken && sceneToken.gridX !== undefined
        ? sceneToken.gridX
        : undefined;
  const gridY =
    token.gridY !== undefined
      ? token.gridY
      : sceneToken && sceneToken.gridY !== undefined
        ? sceneToken.gridY
        : undefined;
  return {
    id: tacticalTokenId(token),
    gridX,
    gridY,
    x: token.x,
    y: token.y,
    size:
      token.size ||
      actor?.system?.traits?.size?.value ||
      (sceneToken && sceneToken.size) ||
      "medium",
    widthSquares:
      token.widthSquares ??
      (sceneToken && sceneToken.widthSquares) ??
      combatant?.widthSquares,
    disposition: tacticalDisposition(token),
    reachFeet:
      token.reachFeet ??
      combatant?.reachFeet ??
      actor?.system?.attributes?.reach?.value,
    actor,
  };
}

/**
 * Step 7.3: build the optional `tactical` block for one target.
 *
 * Flanking is only evaluated for melee attacks (`melee !== false`); cover is
 * evaluated for every attack. The function is pure and returns `null` when the
 * attacker or target has no resolvable position.
 *
 * @param {{
 *   attackerToken?: object|null,
 *   targetToken?: object|null,
 *   tokens?: object[],
 *   walls?: object[],
 *   gridSize?: number,
 *   melee?: boolean
 * }} [options]
 * @returns {{isFlanked:boolean, coverLevel:string, coverBonus:number,
 *   flankingAllyIds:string[], coverSource:string}|null}
 */
export function buildTacticalContext(options) {
  const opts = options || {};
  const attackerToken = tacticalTokenView(opts.attackerToken);
  const targetToken = tacticalTokenView(opts.targetToken);
  if (
    !attackerToken ||
    !targetToken ||
    attackerToken.id === null ||
    targetToken.id === null
  ) {
    return null;
  }

  const gridSize =
    Number(opts.gridSize) > 0 ? Number(opts.gridSize) : 100;
  const roster = [];
  const seen = new Set();
  const rosterSource = Array.isArray(opts.tokens) ? opts.tokens : [];
  for (const token of rosterSource) {
    const view = tacticalTokenView(token);
    if (!view || view.id === null || seen.has(view.id)) {
      continue;
    }
    seen.add(view.id);
    roster.push(view);
  }
  for (const view of [attackerToken, targetToken]) {
    if (!seen.has(view.id)) {
      seen.add(view.id);
      roster.push(view);
    }
  }

  const attackerReachFeet =
    Number(attackerToken.reachFeet) > 0
      ? Number(attackerToken.reachFeet)
      : 5;
  const flank =
    opts.melee === false
      ? { isFlanked: false, flankingAllyIds: [] }
      : TacticalPosition.evaluateFlanking({
          attackerToken,
          targetToken,
          allTokens: roster,
          gridSize,
          attackerReachFeet,
        });
  const cover = TacticalPosition.calculateCover({
    attackerToken,
    targetToken,
    allTokens: roster,
    walls: Array.isArray(opts.walls) ? opts.walls : [],
    gridSize,
  });

  return {
    isFlanked: flank.isFlanked,
    coverLevel: cover.level,
    coverBonus: cover.acBonus,
    flankingAllyIds: flank.flankingAllyIds,
    coverSource: cover.source,
  };
}

/** First token linked to a directory actor (used as the attack origin). */
function findAttackerToken(tokenLayer, actor) {
  if (!tokenLayer || !tokenLayer.tokens || !actor || !actor.id) {
    return null;
  }
  if (typeof tokenLayer.tokenForActor === "function") {
    const direct = tokenLayer.tokenForActor(actor.id);
    if (direct) {
      return direct;
    }
  }
  for (const token of tokenLayer.tokens.values()) {
    if (!token) {
      continue;
    }
    if (token.actorId === actor.id) {
      return token;
    }
    if (token.actorData && token.actorData.id === actor.id) {
      return token;
    }
    if (token.combatantData && token.combatantData.actorId === actor.id) {
      return token;
    }
  }
  return null;
}

/** Live token layer used when the caller does not pass one explicitly. */
function defaultTokenLayer() {
  if (typeof window === "undefined" || !window.pf2e) {
    return null;
  }
  return window.pf2e.tokenLayer || null;
}

/** Connected member id used for the local target list. */
function defaultMemberId() {
  if (typeof window === "undefined" || !window.pf2e || !window.pf2e.network) {
    return null;
  }
  return window.pf2e.network.playerId || null;
}

/**
 * Resolve this player's target tokens into attack snapshots. Tokens without a
 * usable AC are skipped so the chat card never shows invented numbers.
 */
export function collectTargetSnapshots(
  tokenLayer,
  memberId,
  directories,
  tacticalContext,
) {
  if (!tokenLayer || !memberId) {
    return [];
  }
  const targetsByUser = tokenLayer.targetsByUser || {};
  const ids = Array.isArray(targetsByUser[memberId])
    ? targetsByUser[memberId]
    : [];
  if (ids.length === 0) {
    return [];
  }

  const tokens =
    tokenLayer.tokens && typeof tokenLayer.tokens.get === "function"
      ? tokenLayer.tokens
      : null;
  if (!tokens) {
    return [];
  }

  const context =
    tacticalContext && typeof tacticalContext === "object"
      ? tacticalContext
      : null;
  const result = [];
  for (const id of ids) {
    const token = tokens.get(id) || null;
    const snapshot = tokenCombatSnapshot(token, directories);
    if (!snapshot || snapshot.ac === undefined) {
      continue;
    }
    if (context && context.attackerToken && token) {
      const tactical = buildTacticalContext(
        Object.assign({}, context, { targetToken: token }),
      );
      if (tactical) {
        snapshot.tactical = tactical;
      }
    }
    result.push(snapshot);
  }
  return result;
}

/**
 * Full `roll` payload for `sendChatMessage`.
 *
 * @param {{
 *   actor?: object|null,
 *   tokenLayer?: object|null,
 *   memberId?: string|null,
 *   directories?: object|null
 * }} [options]
 * @returns {{kind:"attack", attacker:object, targets:object[]}|null}
 */
export function buildAttackRollPayload(options) {
  const opts = options || {};
  const actor = opts.actor || null;
  if (!actor) {
    return null;
  }
  const tokenLayer =
    opts.tokenLayer === undefined ? defaultTokenLayer() : opts.tokenLayer;
  const memberId =
    opts.memberId === undefined ? defaultMemberId() : opts.memberId;

  // Step 7.3: the client evaluates Flanking/Cover from the tokens and walls of
  // the active (or GM-previewed) scene. Explicit options win so the module
  // stays testable without a PixiJS canvas.
  const fallbackScene = defaultTacticalScene();
  const scene =
    opts.scene && typeof opts.scene === "object" ? opts.scene : null;
  const requestedGrid =
    opts.gridSize !== undefined
      ? Number(opts.gridSize)
      : scene && scene.gridSize !== undefined
        ? Number(scene.gridSize)
        : fallbackScene.gridSize;
  const gridSize =
    Number.isFinite(requestedGrid) && requestedGrid > 0
      ? requestedGrid
      : 100;
  const walls = Array.isArray(opts.walls)
    ? opts.walls
    : scene && Array.isArray(scene.walls)
      ? scene.walls
      : fallbackScene.walls;
  const tokens = Array.isArray(opts.tokens)
    ? opts.tokens
    : tokenLayer && tokenLayer.tokens
      ? Array.from(tokenLayer.tokens.values())
      : [];
  const tacticalContext = {
    attackerToken:
      opts.attackerToken || findAttackerToken(tokenLayer, actor),
    tokens,
    walls,
    gridSize,
    melee: opts.melee !== false,
  };

  const targets = collectTargetSnapshots(
    tokenLayer,
    memberId,
    opts.directories || null,
    tacticalContext,
  );
  if (targets.length === 0) {
    return null;
  }
  return {
    kind: "attack",
    attacker: actorCombatSnapshot(actor) || { id: null, name: null, conditions: [] },
    targets,
    // Phase 11.5: the strike's weapon group/item bonus for the critical
    // specialization chat plaque.
    weaponGroup:
      opts.weaponGroup !== undefined && opts.weaponGroup !== null
        ? String(opts.weaponGroup).toLowerCase()
        : null,
    itemBonus:
      Number.isFinite(Number(opts.itemBonus)) ? Number(opts.itemBonus) : 0,
  };
}
