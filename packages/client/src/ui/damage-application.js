/**
 * Step 7.2: shared damage/healing helpers for the interactive chat cards.
 *
 * The math lives in `@pf2e/core` (`Rules.DamageApplication`); this module only
 * resolves the targets currently selected/targeted on the canvas, reads their
 * hit points and produces the next actor `system` payload for
 * `room:update-actor`.
 *
 * Everything here is pure and accepts the token layer / directories as
 * arguments (with a live `window.pf2e` fallback in the callers), so the helpers
 * are unit-testable in Node.
 */

import DamageApplication from "@pf2e/core/src/Core/Rules/damage-application.js";
import CritsShieldFastHealing from "@pf2e/core/src/Core/Rules/crits-shield-fasthealing.js";
import { systemWithHpChange } from "./dying-state.js";

// The core module is a UMD/CommonJS factory, so Node's ESM interop exposes it
// as the default export rather than as statically detected named exports.
const { applyHealing, calculateDamageWithIWR } = DamageApplication;
const { resolveShieldBlock } = CritsShieldFastHealing;

function finiteNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Normalize `{ total, type, traits }` coming from the server. */
export function normalizeDamagePayload(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const total = Number(value.total);
  if (!Number.isFinite(total) || total < 0) {
    return null;
  }
  const type =
    typeof value.type === "string" && value.type.trim() !== ""
      ? value.type.trim().toLowerCase()
      : "untyped";
  const traits = Array.isArray(value.traits)
    ? value.traits
        .map((entry) => String(entry || "").trim().toLowerCase())
        .filter((entry) => entry !== "")
        .slice(0, 20)
    : [];
  return { total: Math.max(0, Math.trunc(total)), type, traits };
}

/**
 * Damage metadata for a chat message. Older messages without an explicit
 * `damage` block are upgraded from their dice roll, except for single d20
 * checks (attacks and saving throws).
 */
export function damageFromMessage(message) {
  if (!message || typeof message !== "object" || message.hidden) {
    return null;
  }
  const dice = message.dice;
  if (dice && dice.hidden) {
    return null;
  }
  const explicit = normalizeDamagePayload(message.damage);
  if (explicit) {
    return explicit;
  }
  if (!dice) {
    return null;
  }
  const total = Number(dice.total);
  const sides = Number(dice.sides);
  const count = Number(dice.count);
  const card = message.card && typeof message.card === "object" ? message.card : null;
  const isDamageRoll =
    Boolean(card && (card.damageFormula || card.damageType)) ||
    (Number.isFinite(sides) && sides !== 20) ||
    (Number.isFinite(count) && count > 1);
  if (!isDamageRoll || !Number.isFinite(total)) {
    return null;
  }
  return normalizeDamagePayload({
    total,
    type: card ? card.damageType : "untyped",
    traits: card ? card.damageTraits : [],
  });
}

function readIdList(value) {
  if (value instanceof Set) {
    return Array.from(value);
  }
  if (Array.isArray(value)) {
    return value.filter((id) => typeof id === "string" && id !== "");
  }
  return [];
}

function resolveActorForToken(token, directories) {
  if (!token) {
    return null;
  }
  if (token.actorData && typeof token.actorData === "object") {
    return token.actorData;
  }
  const actorId =
    token.actorId ||
    (token.combatantData && token.combatantData.actorId) ||
    null;
  if (!actorId) {
    return null;
  }
  const entries =
    directories && directories.actors && Array.isArray(directories.actors.entries)
      ? directories.actors.entries
      : [];
  return entries.find((entry) => entry && entry.id === actorId) || null;
}

/**
 * Resolve the tokens affected by a chat-card action.
 *
 * Priority: the tokens currently selected on the canvas; when nothing is
 * selected, the player's active `T` targets.
 *
 * @param {{
 *   tokenLayer?: object|null,
 *   memberId?: string|null,
 *   directories?: object|null
 * }} [options]
 * @returns {Array<{tokenId:string,token:object,actor:object|null,actorId:string|null,name:string}>}
 */
export function collectDamageTargets(options) {
  const opts = options || {};
  const layer = opts.tokenLayer || null;
  if (!layer) {
    return [];
  }
  const tokens = layer.tokens;
  if (!tokens || typeof tokens.get !== "function") {
    return [];
  }

  let ids = readIdList(layer.selectedIds);
  if (ids.length === 0) {
    ids = readIdList(layer.selectedTokenIds);
  }
  if (ids.length === 0 && opts.memberId) {
    const byUser = layer.targetsByUser || {};
    ids = readIdList(byUser[opts.memberId]);
  }

  const result = [];
  const seen = new Set();
  for (const id of ids) {
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    const token = tokens.get(id) || null;
    if (!token) {
      continue;
    }
    const actor = resolveActorForToken(token, opts.directories);
    const combatant = token.combatantData || null;
    const actorId =
      (actor && actor.id) ||
      token.actorId ||
      (combatant && combatant.actorId) ||
      null;
    result.push({
      tokenId: id,
      token,
      actor,
      actorId,
      name:
        (actor && actor.name) ||
        (combatant && combatant.name) ||
        token.name ||
        id,
    });
  }
  return result;
}

/** Read `{ value, max }` from either the prepared derived HP or attributes. */
export function readTargetHp(actor) {
  const system = actor && actor.system ? actor.system : {};
  const hp =
    (system.derived && system.derived.hp) ||
    (system.attributes && system.attributes.hp) ||
    {};
  return {
    value: Math.max(0, finiteNumber(hp.value, 0)),
    max: Math.max(0, finiteNumber(hp.max, 0)),
  };
}

/**
 * Apply IWR for one target without mutating anything.
 *
 * @param {{
 *   target: object,
 *   damage: {total:number,type:string,traits:string[]},
 *   multiplier?: number
 * }} params
 */
export function computeTargetDamage(params) {
  const opts = params || {};
  const target = opts.target || {};
  const damage = normalizeDamagePayload(opts.damage);
  if (!damage) {
    return null;
  }
  const multiplier =
    opts.multiplier === undefined || opts.multiplier === null
      ? 1
      : Number(opts.multiplier);
  const applied = calculateDamageWithIWR({
    rawDamage: damage.total,
    damageType: damage.type,
    traits: damage.traits,
    multiplier: multiplier,
    targetActor: target.actor || null,
  });
  const hp = readTargetHp(target.actor);
  const nextHp = Math.max(0, hp.value - applied.finalDamage);
  // Phase 9.1: the HP change and the Dying / Wounded / Doomed / Unconscious /
  // Dead condition changes are derived together, so the caller writes both in
  // one `room:update-actor` payload. A x2 multiplier means a critical hit.
  const hpChange = target.actor
    ? systemWithHpChange(target.actor.system, nextHp, {
        isCritical: multiplier === 2,
      })
    : null;
  return {
    name: target.name || (target.actor && target.actor.name) || target.actorId || "",
    tokenId: target.tokenId || null,
    actorId: target.actorId || null,
    damage: damage,
    multiplier: multiplier,
    previousHp: hp.value,
    nextHp: nextHp,
    maxHp: hp.max,
    damageApplied: Math.max(0, hp.value - nextHp),
    transition: hpChange ? hpChange.transition : null,
    system: hpChange ? hpChange.system : null,
    ...applied,
  };
}

/**
 * Phase 11.4: read the shield currently in hand.
 *
 * A shield can only Shield Block while `carried === "held"`, `raised === true`
 * and above its Broken Threshold. The physical item is authoritative for the
 * durability fields; `system.attributes.shield` is the prepared mirror used by
 * the sheet/sidebar and is accepted as a fallback for legacy payloads.
 */
export function readHeldShield(actor) {
  const items = Array.isArray(actor && actor.items) ? actor.items : [];
  const item =
    items.find((entry) => {
      if (!entry || entry.type !== "shield") {
        return false;
      }
      const carryType = String(
        entry.carried ||
          (entry.system && entry.system.equipped && entry.system.equipped.carryType) ||
          "",
      ).toLowerCase();
      return carryType === "held";
    }) || null;
  if (!item) {
    return null;
  }

  const system = actor && actor.system ? actor.system : {};
  const mirror =
    system.attributes && system.attributes.shield
      ? system.attributes.shield
      : {};
  const itemSystem = item.system && typeof item.system === "object" ? item.system : {};
  const rawHp = itemSystem.hp;
  const itemHp = rawHp !== null && typeof rawHp === "object" ? rawHp : {};
  const mirrorHp = mirror.hp !== null && typeof mirror.hp === "object" ? mirror.hp : {};
  const max = Math.max(
    0,
    finiteNumber(itemHp.max, finiteNumber(mirrorHp.max, finiteNumber(item.maxHp, 0))),
  );
  const value = Math.max(
    0,
    Math.min(
      max,
      finiteNumber(
        itemHp.value,
        finiteNumber(
          typeof rawHp === "number" ? rawHp : undefined,
          finiteNumber(mirrorHp.value, max),
        ),
      ),
    ),
  );
  const brokenThreshold = Math.max(
    0,
    finiteNumber(
      itemSystem.brokenThreshold,
      finiteNumber(mirror.brokenThreshold, Math.floor(max / 2)),
    ),
  );
  const hardness = Math.max(
    0,
    finiteNumber(itemSystem.hardness, finiteNumber(mirror.hardness, finiteNumber(item.hardness, 0))),
  );
  const raised =
    item.raised === true ||
    itemSystem.raised === true ||
    mirror.raised === true;

  return {
    item,
    state: {
      raised,
      broken:
        item.broken === true ||
        itemSystem.broken === true ||
        mirror.broken === true ||
        value <= brokenThreshold,
      hardness,
      brokenThreshold,
      hp: { max, value },
      name: item.name || mirror.name || null,
      itemId: item.id || mirror.itemId || null,
    },
  };
}

function systemWithShieldResult(system, shield, result) {
  const current = system && typeof system === "object" ? system : {};
  const attributes =
    current.attributes && typeof current.attributes === "object"
      ? current.attributes
      : {};
  const mirror =
    attributes.shield && typeof attributes.shield === "object"
      ? attributes.shield
      : {};
  return {
    ...current,
    attributes: {
      ...attributes,
      shield: {
        ...mirror,
        ...shield,
        hp: { max: result.shieldMaxHp, value: result.nextShieldHp },
        broken: result.broken,
        destroyed: result.destroyed,
        raised: result.broken ? false : shield.raised,
        hardness: result.hardness,
        brokenThreshold: result.brokenThreshold,
        name: shield.name || mirror.name || null,
        itemId: shield.itemId || mirror.itemId || null,
      },
    },
  };
}

function itemsWithShieldResult(items, shield, result) {
  const list = Array.isArray(items) ? items : [];
  if (!shield || !shield.itemId) {
    return list;
  }
  return list.map((item) => {
    if (!item || item.id !== shield.itemId) {
      return item;
    }
    const itemSystem = item.system && typeof item.system === "object" ? item.system : {};
    const itemHp = itemSystem.hp !== null && typeof itemSystem.hp === "object" ? itemSystem.hp : {};
    const raised = result.broken
      ? false
      : item.raised === true || itemSystem.raised === true || shield.raised === true;
    return {
      ...item,
      raised,
      broken: result.broken,
      destroyed: result.destroyed,
      system: {
        ...itemSystem,
        raised,
        broken: result.broken,
        destroyed: result.destroyed,
        hp: {
          ...itemHp,
          max: result.shieldMaxHp,
          value: result.nextShieldHp,
        },
      },
    };
  });
}

/**
 * Phase 11.4: resolve Shield Block for one chat target without mutating it.
 * Returns the next `system` and `items` payload for a single `room:update-actor`
 * call, together with the Dying/Unconscious transition from the HP change.
 */
export function computeShieldBlock(params) {
  const opts = params || {};
  const target = opts.target || {};
  const damage = normalizeDamagePayload(opts.damage);
  const actor = target.actor || null;
  if (!damage || !actor) {
    return { ok: false, reason: "no-shield", target: target };
  }
  const held = readHeldShield(actor);
  if (!held) {
    return { ok: false, reason: "no-shield", target: target };
  }

  const hp = readTargetHp(actor);
  const result = resolveShieldBlock({
    incomingDamage: damage.total,
    actorHp: hp.value,
    actorMaxHp: hp.max,
    shield: held.state,
  });
  if (!result.ok) {
    return {
      ...result,
      target: target,
      shieldItem: held.item,
      shieldName: held.state.name,
    };
  }

  const hpChange = systemWithHpChange(actor.system, result.nextActorHp, {
    isCritical: false,
  });
  const nextSystem = systemWithShieldResult(hpChange.system, held.state, result);
  return {
    ...result,
    target: target,
    shieldItem: held.item,
    shieldName: held.state.name,
    name: target.name || actor.name || target.actorId || "",
    tokenId: target.tokenId || null,
    actorId: target.actorId || actor.id || null,
    previousHp: hp.value,
    nextHp: result.nextActorHp,
    maxHp: hp.max,
    transition: hpChange.transition || null,
    system: nextSystem,
    items: itemsWithShieldResult(actor?.items, held.state, result),
  };
}

/** Apply healing for one target without mutating anything. */
export function computeTargetHealing(params) {
  const opts = params || {};
  const target = opts.target || {};
  const amount = Math.max(0, finiteNumber(opts.amount, 0));
  const hp = readTargetHp(target.actor);
  const healed = applyHealing({
    amount: amount,
    currentHp: hp.value,
    maxHp: hp.max,
  });
  // Healing from 0 HP removes Dying + Unconscious and adds Wounded 1 when the
  // actor actually was dying. The same helper also handles the no-op cases.
  const hpChange = target.actor
    ? systemWithHpChange(target.actor.system, healed.nextHp, {
        isCritical: false,
      })
    : null;
  return {
    name: target.name || (target.actor && target.actor.name) || target.actorId || "",
    tokenId: target.tokenId || null,
    actorId: target.actorId || null,
    previousHp: healed.previousHp,
    nextHp: healed.nextHp,
    maxHp: healed.maxHp,
    healingApplied: healed.amountApplied,
    transition: hpChange ? hpChange.transition : null,
    system: hpChange ? hpChange.system : null,
  };
}

/**
 * Build the next actor `system` payload with the new HP value. Both the raw
 * attributes and the prepared `derived.hp` block are updated so the HP bar and
 * the character sheet agree immediately.
 */
export function systemWithHp(actor, value) {
  const system = actor && actor.system ? actor.system : {};
  const hp = readTargetHp(actor);
  const bounded = Math.max(0, hp.max > 0 ? Math.min(value, hp.max) : value);

  const attributes = {
    ...(system.attributes || {}),
    hp: {
      ...((system.attributes && system.attributes.hp) || {}),
      value: bounded,
      ...(hp.max > 0 ? { max: hp.max } : {}),
    },
  };
  const next = { ...system, attributes: attributes };
  if (system.derived && system.derived.hp) {
    next.derived = {
      ...system.derived,
      hp: {
        ...system.derived.hp,
        value: bounded,
        ...(hp.max > 0 ? { max: hp.max } : {}),
      },
    };
  }
  return next;
}

/** Match a save-result row to a live canvas target. */
export function targetMatchesResult(target, result) {
  if (!target || !result) {
    return false;
  }
  if (result.tokenId && target.tokenId === result.tokenId) {
    return true;
  }
  if (result.actorId && target.actorId === result.actorId) {
    return true;
  }
  return false;
}
