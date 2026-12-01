/**
 * Step 7.4: hazardous-surface rolls and IWR application.
 *
 * Movement/turn triggers are discrete: the caller evaluates a path once, then
 * this module rolls each entry's `damageFormula`, groups the results by damage
 * type (the chat card format carries one type per message) and applies the
 * centralised `Rules.DamageApplication` IWR pipeline to the linked actor.
 */

import Damage from "@pf2e/core/src/Core/Rules/damage.js";
import DamageApplication from "@pf2e/core/src/Core/Rules/damage-application.js";

const { calculateDamageWithIWR } = DamageApplication;

function finiteNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeType(value) {
  const text = typeof value === "string" ? value.trim().toLowerCase() : "";
  return text === "" ? "untyped" : text;
}

/**
 * Roll every hazard trigger and group the rolls by damage type.
 *
 * @param {Array<{damageFormula?:string,damageType?:string,surfaceId?:string}>} triggers
 * @returns {Array<{type:string,total:number,rolls:object[],surfaceIds:string[]}>}
 */
export function rollHazardTriggers(triggers) {
  const groups = new Map();
  for (const trigger of Array.isArray(triggers) ? triggers : []) {
    if (!trigger) {
      continue;
    }
    const formula =
      typeof trigger.damageFormula === "string" && trigger.damageFormula.trim()
        ? trigger.damageFormula.trim()
        : "1d6";
    let roll = null;
    try {
      roll = Damage.rollDamage({ formula: formula });
    } catch (error) {
      roll = {
        formula: formula,
        total: 0,
        rolls: [],
        dieSize: 0,
        diceCount: 0,
      };
    }
    const type = normalizeType(trigger.damageType);
    if (!groups.has(type)) {
      groups.set(type, {
        type: type,
        total: 0,
        rolls: [],
        surfaceIds: [],
      });
    }
    const group = groups.get(type);
    group.total += Math.max(0, finiteNumber(roll.total, 0));
    group.rolls.push({
      formula: roll.formula || formula,
      total: Math.max(0, finiteNumber(roll.total, 0)),
      rolls: Array.isArray(roll.rolls) ? roll.rolls.slice() : [],
    });
    if (trigger.surfaceId && group.surfaceIds.indexOf(trigger.surfaceId) === -1) {
      group.surfaceIds.push(trigger.surfaceId);
    }
  }
  return Array.from(groups.values());
}

/**
 * Apply one grouped hazard roll to an actor through the shared IWR pipeline.
 *
 * @param {object|null} actor
 * @param {number} rawDamage
 * @param {string} damageType
 * @returns {{
 *   rawDamage:number,
 *   damageType:string,
 *   finalDamage:number,
 *   previousHp:number,
 *   nextHp:number,
 *   maxHp:number,
 *   applied:object
 * }}
 */
export function applyHazardDamage(actor, rawDamage, damageType) {
  const system = actor && actor.system ? actor.system : {};
  const hp =
    (system.derived && system.derived.hp) ||
    (system.attributes && system.attributes.hp) ||
    {};
  const previousHp = Math.max(0, finiteNumber(hp.value, 0));
  const maxHp = Math.max(0, finiteNumber(hp.max, 0));
  const applied = calculateDamageWithIWR({
    rawDamage: Math.max(0, finiteNumber(rawDamage, 0)),
    damageType: normalizeType(damageType),
    targetActor: actor || null,
  });
  const nextHp = Math.max(0, previousHp - Math.max(0, applied.finalDamage));
  return {
    rawDamage: Math.max(0, finiteNumber(rawDamage, 0)),
    damageType: normalizeType(damageType),
    finalDamage: applied.finalDamage,
    previousHp: previousHp,
    nextHp: nextHp,
    maxHp: maxHp,
    applied: applied,
  };
}

/** Chat-card payload for one hazardous-terrain trigger. */
export function buildHazardCard(params) {
  const opts = params || {};
  return {
    type: "surface-hazard",
    name:
      typeof opts.name === "string" && opts.name.trim() !== ""
        ? opts.name.trim()
        : null,
    damageFormula:
      typeof opts.damageFormula === "string" ? opts.damageFormula : "",
    damageType: normalizeType(opts.damageType),
    surfaceIds: Array.isArray(opts.surfaceIds) ? opts.surfaceIds.slice() : [],
  };
}

/** Chat-card damage metadata for one grouped roll. */
export function buildHazardDamage(group) {
  return {
    total: Math.max(0, finiteNumber(group && group.total, 0)),
    type: normalizeType(group && group.type),
    traits: [],
  };
}
