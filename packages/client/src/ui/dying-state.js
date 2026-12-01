/**
 * Phase 9.1: shared client-side Dying / Wounded / Doomed helpers.
 *
 * The rules math lives in `@pf2e/core` (`Rules.DyingAndRecovery`), and the
 * condition-list synchronisation lives in `actor/prepare-data.js`. This module
 * only adapts the prepared actor `system` payload for the sheet, the token HUD
 * and the chat cards, so all three entry points produce the exact same
 * `system.conditions` / `system.attributes` pair for one `room:update-actor`.
 */

import DyingAndRecovery from "@pf2e/core/src/Core/Rules/dying-and-recovery.js";
import {
  readDyingState,
  synchronizeDyingConditions,
} from "@pf2e/core/src/actor/prepare-data.js";

const {
  evaluateHpTransition,
  getMaxDying,
  getRecoveryCheckDC,
  resolveRecoveryCheck,
} = DyingAndRecovery;

function finiteNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Read `{ value, max, temp }` from either the prepared or raw HP block. */
export function readHpFromSystem(system) {
  const source = system && typeof system === "object" ? system : {};
  const hp =
    (source.derived && source.derived.hp) ||
    (source.attributes && source.attributes.hp) ||
    {};
  const max = Math.max(0, finiteNumber(hp.max, 0));
  return {
    value: Math.max(0, finiteNumber(hp.value, 0)),
    max: max,
    temp: Math.max(0, finiteNumber(hp.temp, 0)),
  };
}

/** HP write used by every sheet/HUD transition; keeps derived.hp in sync. */
function writeHp(system, value) {
  const hp = readHpFromSystem(system);
  const bounded = Math.max(0, hp.max > 0 ? Math.min(value, hp.max) : value);
  const attributes = {
    ...(system.attributes || {}),
    hp: {
      ...((system.attributes && system.attributes.hp) || {}),
      value: bounded,
      ...(hp.max > 0 ? { max: hp.max } : {}),
      ...(hp.temp > 0 ? { temp: hp.temp } : {}),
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
  return { system: next, value: bounded, max: hp.max, previous: hp.value };
}

function overridesFromTransition(transition) {
  const overrides = {};
  if (!transition) {
    return overrides;
  }
  if (transition.changed) {
    overrides.dying = transition.newDying;
    overrides.wounded = transition.newWounded;
  }
  if (transition.dead) {
    overrides.dead = true;
  } else if (transition.addUnconscious) {
    overrides.unconscious = true;
  }
  if (transition.removeUnconscious) {
    overrides.unconscious = false;
  }
  return overrides;
}

/**
 * Apply a HP value change together with the Remastered dying transition.
 * Callers pass the whole prepared `system` and receive the next one, ready for
 * `room:update-actor` in the same network call.
 *
 * @param {object} system prepared actor system
 * @param {number} nextValue absolute HP target (clamped to max)
 * @param {{isCritical?:boolean}} [options]
 */
export function systemWithHpChange(system, nextValue, options) {
  const opts = options || {};
  const state = readDyingState(system);
  const written = writeHp(system, nextValue);
  const transition = evaluateHpTransition({
    prevHp: written.previous,
    newHp: written.value,
    isCritical: opts.isCritical === true,
    currentDying: state.dying,
    currentWounded: state.wounded,
    currentDoomed: state.doomed,
  });
  const next = synchronizeDyingConditions(
    written.system,
    overridesFromTransition(transition),
  );
  return {
    system: next,
    transition: transition,
    previousHp: written.previous,
    nextHp: written.value,
    maxHp: written.max,
    state: readDyingState(next),
  };
}

/**
 * Resolve one flat d20 Recovery Check for a dying actor and apply the result.
 * Returns the next system plus the full `resolveRecoveryCheck` report so the
 * caller can build the chat card/toast.
 */
export function systemWithRecoveryCheck(system, d20) {
  const state = readDyingState(system);
  const result = resolveRecoveryCheck({
    d20: d20,
    dyingValue: state.dying > 0 ? state.dying : 1,
    woundedValue: state.wounded,
    doomedValue: state.doomed,
  });
  const overrides = {
    dying: result.newDying,
    wounded: result.newWounded,
  };
  if (result.dead) {
    overrides.dead = true;
  } else if (result.stabilized) {
    // Stabilised at 0 HP: no longer dying, but still unconscious until healed.
    overrides.unconscious = true;
  }
  const next = synchronizeDyingConditions(system, overrides);
  return { system: next, result: result, state: readDyingState(next) };
}

/** Adjust Dying by ±1 from the skull tracker; max Dying means death. */
export function systemWithDyingStage(system, delta) {
  const state = readDyingState(system);
  const maxDying = getMaxDying(state.doomed);
  const next = Math.max(0, Math.min(maxDying, state.dying + Number(delta || 0)));
  const overrides = { dying: next };
  if (next >= maxDying && next > 0) {
    overrides.dead = true;
  }
  return synchronizeDyingConditions(system, overrides);
}

/** Set any of the Dying / Wounded / Doomed stages from the sheet tracker. */
export function systemWithDeathValues(system, values) {
  return synchronizeDyingConditions(system, values || {});
}

/** Crypto-backed d20 so the Recovery Check has no client-side bias. */
export function rollRecoveryD20() {
  if (
    typeof globalThis !== "undefined" &&
    globalThis.crypto &&
    typeof globalThis.crypto.getRandomValues === "function"
  ) {
    const buffer = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buffer);
    return 1 + (buffer[0] % 20);
  }
  return 1 + Math.floor(Math.random() * 20);
}

export {
  getMaxDying,
  getRecoveryCheckDC,
  readDyingState,
  synchronizeDyingConditions,
};
