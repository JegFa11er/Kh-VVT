import assert from "node:assert/strict";
import test from "node:test";

import {
  collectDamageTargets,
  computeTargetDamage,
  computeTargetHealing,
  damageFromMessage,
  normalizeDamagePayload,
  readTargetHp,
  systemWithHp,
  targetMatchesResult,
} from "../src/ui/damage-application.js";

function makeActor(options) {
  const opts = options || {};
  return {
    id: opts.id || "actor-1",
    name: opts.name || "Hero",
    system: {
      attributes: {
        hp: { value: opts.hp === undefined ? 20 : opts.hp, max: opts.maxHp || 30 },
        immunities: opts.immunities || [],
        weaknesses: opts.weaknesses || [],
        resistances: opts.resistances || [],
      },
      derived: {
        hp: { value: opts.hp === undefined ? 20 : opts.hp, max: opts.maxHp || 30 },
      },
    },
  };
}

function makeLayer(options) {
  const opts = options || {};
  return {
    selectedIds: new Set(opts.selected || []),
    targetsByUser: opts.targets || {},
    tokens: new Map(opts.tokens || []),
  };
}

test("damage payloads are normalized and clamped", function () {
  assert.deepEqual(normalizeDamagePayload({ total: 12.9, type: "Fire", traits: ["Magical", ""] }), {
    total: 12,
    type: "fire",
    traits: ["magical"],
  });
  assert.equal(normalizeDamagePayload({ total: -1 }), null);
  assert.equal(normalizeDamagePayload(null), null);
});

test("damage metadata falls back to non-d20 dice rolls only", function () {
  assert.deepEqual(
    damageFromMessage({ damage: { total: 8, type: "fire", traits: [] } }),
    { total: 8, type: "fire", traits: [] },
  );

  assert.deepEqual(
    damageFromMessage({
      dice: { total: 14, count: 2, sides: 6, hidden: false },
      card: { damageType: "slashing", damageTraits: ["silver"] },
    }),
    { total: 14, type: "slashing", traits: ["silver"] },
  );

  assert.equal(
    damageFromMessage({ dice: { total: 18, count: 1, sides: 20 } }),
    null,
    "a plain d20 attack/check never gets damage buttons",
  );
  assert.equal(
    damageFromMessage({
      dice: { total: 18, count: 1, sides: 20, hidden: true },
      damage: { total: 18, type: "fire" },
    }),
    null,
    "hidden dice are not shown",
  );
});

test("selected tokens win over active targets", function () {
  const actor = makeActor({ id: "actor-1", name: "Goblin" });
  const layer = makeLayer({
    selected: ["token-1"],
    targets: { "player-1": ["token-2"] },
    tokens: [
      ["token-1", { actorId: "actor-1" }],
      ["token-2", { combatantData: { name: "Target only", ac: 15 } }],
    ],
  });
  const directories = { actors: { entries: [actor] } };

  const targets = collectDamageTargets({
    tokenLayer: layer,
    memberId: "player-1",
    directories,
  });
  assert.equal(targets.length, 1);
  assert.equal(targets[0].tokenId, "token-1");
  assert.equal(targets[0].actor.id, "actor-1");
  assert.equal(targets[0].name, "Goblin");
});

test("active targets are used when nothing is selected", function () {
  const layer = makeLayer({
    targets: { "player-1": ["token-2", "token-missing"] },
    tokens: [
      ["token-2", { combatantData: { name: "Ogre", ac: 17 } }],
    ],
  });

  const targets = collectDamageTargets({
    tokenLayer: layer,
    memberId: "player-1",
  });
  assert.equal(targets.length, 1);
  assert.equal(targets[0].tokenId, "token-2");
  assert.equal(targets[0].name, "Ogre");
  assert.equal(targets[0].actor, null);
});

test("IWR is applied with the save multiplier before weakness/resistance", function () {
  const actor = makeActor({
    hp: 30,
    maxHp: 40,
    weaknesses: [{ type: "fire", value: 5 }],
    resistances: [{ type: "physical", value: 3 }],
  });
  const target = { tokenId: "token-1", actorId: "actor-1", actor, name: "Troll" };

  const half = computeTargetDamage({
    target,
    damage: { total: 12, type: "fire", traits: [] },
    multiplier: 0.5,
  });
  assert.equal(half.scaled, 6);
  assert.equal(half.weaknessApplied, 5);
  assert.equal(half.finalDamage, 11);
  assert.equal(half.damageApplied, 11);
  assert.equal(half.nextHp, 19);

  const immune = computeTargetDamage({
    target: { ...target, actor: makeActor({ immunities: [{ type: "fire" }] }) },
    damage: { total: 12, type: "fire", traits: [] },
  });
  assert.equal(immune.finalDamage, 0);
  assert.equal(immune.immune, true);
});

test("damage floors hit points at zero", function () {
  const actor = makeActor({ hp: 4, maxHp: 20 });
  const result = computeTargetDamage({
    target: { tokenId: "t", actorId: "a", actor, name: "Rat" },
    damage: { total: 40, type: "slashing", traits: [] },
  });
  assert.equal(result.nextHp, 0);
  assert.equal(result.damageApplied, 4);
});

test("healing is capped at the maximum but never lowers HP", function () {
  const actor = makeActor({ hp: 12, maxHp: 20 });
  const healed = computeTargetHealing({
    target: { tokenId: "t", actorId: "a", actor, name: "Ally" },
    amount: 30,
  });
  assert.equal(healed.nextHp, 20);
  assert.equal(healed.healingApplied, 8);

  const odd = makeActor({ hp: 25, maxHp: 20 });
  const clamped = computeTargetHealing({
    target: { tokenId: "t", actorId: "a", actor: odd, name: "Odd" },
    amount: 5,
  });
  assert.equal(clamped.nextHp, 25, "inconsistent data must not deal damage");
  assert.equal(clamped.healingApplied, 0);
});

test("systemWithHp updates both raw and derived hit points", function () {
  const actor = makeActor({ hp: 12, maxHp: 20 });
  const system = systemWithHp(actor, 18);
  assert.equal(system.attributes.hp.value, 18);
  assert.equal(system.attributes.hp.max, 20);
  assert.equal(system.derived.hp.value, 18);
  assert.equal(system.derived.hp.max, 20);
  assert.equal(readTargetHp({ system }).value, 18);

  assert.equal(systemWithHp(actor, 99).attributes.hp.value, 20, "bounded by max");
  assert.equal(systemWithHp(actor, -5).attributes.hp.value, 0);
});

test("save result rows match live targets by token or actor id", function () {
  const target = { tokenId: "token-1", actorId: "actor-1" };
  assert.equal(targetMatchesResult(target, { tokenId: "token-1" }), true);
  assert.equal(targetMatchesResult(target, { actorId: "actor-1" }), true);
  assert.equal(targetMatchesResult(target, { tokenId: "token-2" }), false);
});
