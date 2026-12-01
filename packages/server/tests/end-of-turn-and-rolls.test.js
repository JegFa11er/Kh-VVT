"use strict";

/**
 * Integration tests for Phase 10.3:
 *   - `/r 2d20kh` / `/r 2d20kl` keep the correct d20 for attacks and actions;
 *   - `nextTurn()` resolves Frightened decay and Persistent Damage for the
 *     OUTGOING combatant, applies IWR + the DC 15 flat check and posts an
 *     `end-of-turn` card;
 *   - AdjustDegreeOfSuccess (Evasion) changes a Basic Save result.
 *
 * Run with: npm run test --workspace=@pf2e/server
 */

const assert = require("node:assert/strict");

const { EncounterSession } = require("../src/room/encounter-session.js");

const tests = [];

function test(name, handler) {
  tests.push({ name: name, handler: handler });
}

function createRoom(id) {
  const session = new EncounterSession({ id: id });
  session.addMember({ id: "gm-1", name: "GM", role: "gm" });
  session.addMember({ id: "player-1", name: "Player One", role: "player" });
  return session;
}

function findActor(session, actorId) {
  return session.directories.actors.entries.find(function (entry) {
    return entry.id === actorId;
  });
}

function withRandom(value, handler) {
  const original = Math.random;
  Math.random = function () {
    return value;
  };
  try {
    return handler();
  } finally {
    Math.random = original;
  }
}

test("2d20kh keeps the higher die for an attack roll", function () {
  const session = createRoom("fortune-attack");

  const message = withRandom(0.25, function () {
    return session.addChatMessage("player-1", {
      text: "/r 2d20kh+10 Атака",
      visibility: "public",
      roll: {
        kind: "attack",
        attacker: { id: "hero", name: "Hero", ac: 18, conditions: [] },
        targets: [
          {
            tokenId: "token-1",
            actorId: "goblin",
            name: "Goblin",
            actor: { id: "goblin", name: "Goblin", ac: 16, conditions: [] },
          },
        ],
      },
    });
  });

  assert.equal(message.dice.formula, "2d20kh+10");
  assert.equal(message.dice.keep, "higher");
  assert.equal(message.dice.rolls.length, 2);

  const kept = Math.max.apply(null, message.dice.rolls);
  assert.equal(message.dice.keptIndex, message.dice.rolls.indexOf(kept));
  assert.equal(message.dice.total, kept + 10);

  assert.equal(message.rollData.type, "attack");
  assert.equal(message.rollData.d20, kept, "the kept die is the attack d20");
  assert.equal(message.rollData.total, kept + 10);
});

test("2d20kl keeps the lower die for a basic action", function () {
  const session = createRoom("misfortune-action");

  const message = withRandom(0.25, function () {
    return session.addChatMessage("player-1", {
      text: "/r 2d20kl-2 Воля",
      visibility: "public",
      roll: {
        kind: "basic-action",
        actionId: "demoralize",
        targets: [{ tokenId: "token-1", name: "Goblin", dc: 15 }],
      },
    });
  });

  assert.equal(message.dice.formula, "2d20kl-2");
  assert.equal(message.dice.keep, "lower");
  assert.equal(message.dice.rolls.length, 2);

  const kept = Math.min.apply(null, message.dice.rolls);
  assert.equal(message.dice.keptIndex, message.dice.rolls.indexOf(kept));
  assert.equal(message.dice.total, kept - 2);

  assert.equal(message.rollData.type, "basic-action");
  assert.equal(message.rollData.d20, kept, "the kept die is the action d20");
  assert.equal(message.rollData.total, kept - 2);
});

test("end-of-turn ticks Persistent Damage and Frightened for the outgoing combatant", function () {
  const session = createRoom("eot-tick");
  const actorEntry = session.createDirectoryEntry("actors", {
    name: "Hero",
    system: {
      attributes: {
        hp: { value: 20, max: 20, temp: 0 },
        resistances: [{ type: "fire", value: 2 }],
      },
      conditions: [
        { id: "cond-fear", value: "frightened", value2: 2 },
        {
          id: "cond-burn",
          value: "persistent-damage",
          formula: "1d6 fire",
        },
      ],
    },
  });
  session.addCombatant({
    id: "combat-hero",
    name: "Hero",
    alliance: "player",
    actorId: actorEntry.id,
    x: 0,
    y: 0,
    initiative: 10,
  });
  session.start();

  const result = withRandom(0.5, function () {
    return session.nextTurn();
  });

  const actor = findActor(session, actorEntry.id);
  const frightened = actor.system.conditions.find(function (entry) {
    return entry.value === "frightened";
  });
  const persistent = actor.system.conditions.find(function (entry) {
    return entry.value === "persistent-damage";
  });

  assert.ok(frightened, "Frightened stays at 1");
  assert.equal(frightened.value2, 1);
  assert.ok(persistent, "a failed DC 15 check keeps the persistent condition");
  assert.equal(actor.system.attributes.hp.value, 18, "1d6 (4) - resistance 2");

  assert.ok(result.endOfTurn, "an end-of-turn chat card is returned");
  assert.equal(result.endOfTurn.card.type, "end-of-turn");
  assert.equal(result.endOfTurn.card.endOfTurn.frightened.previous, 2);
  assert.equal(result.endOfTurn.card.endOfTurn.frightened.next, 1);
  assert.equal(result.endOfTurn.card.endOfTurn.persistent.length, 1);
  assert.equal(result.endOfTurn.card.endOfTurn.persistent[0].finalDamage, 2);
  assert.equal(result.endOfTurn.card.endOfTurn.persistent[0].dc, 15);
  assert.equal(result.endOfTurn.card.endOfTurn.persistent[0].flatRoll, 11);
  assert.equal(result.endOfTurn.card.endOfTurn.persistent[0].recovered, false);
  assert.equal(result.endOfTurn.card.endOfTurn.totalDamage, 2);
  assert.equal(session.chatLog.length, 1);
});

test("end-of-turn immunity deals no damage and removes Frightened 1 + Persistent Damage", function () {
  const session = createRoom("eot-immunity");
  const actorEntry = session.createDirectoryEntry("actors", {
    name: "Fire Elemental",
    system: {
      attributes: {
        hp: { value: 20, max: 20, temp: 0 },
        immunities: [{ type: "fire", value: 0 }],
      },
      conditions: [
        { id: "cond-fear", value: "frightened", value2: 1 },
        {
          id: "cond-burn",
          value: "persistent-damage",
          formula: "1d6 fire",
        },
      ],
    },
  });
  session.addCombatant({
    id: "combat-immune",
    name: "Fire Elemental",
    alliance: "player",
    actorId: actorEntry.id,
    x: 0,
    y: 0,
    initiative: 10,
  });
  session.start();

  const result = withRandom(0.5, function () {
    return session.nextTurn();
  });

  const actor = findActor(session, actorEntry.id);
  assert.equal(actor.system.attributes.hp.value, 20, "immunity prevents damage");
  assert.equal(
    actor.system.conditions.some(function (entry) {
      return entry.value === "frightened";
    }),
    false,
    "Frightened 1 is removed",
  );
  assert.equal(
    actor.system.conditions.some(function (entry) {
      return entry.value === "persistent-damage";
    }),
    false,
    "immunity auto-removes persistent damage",
  );
  assert.equal(result.endOfTurn.card.endOfTurn.frightened.removed, true);
  assert.equal(result.endOfTurn.card.endOfTurn.persistent[0].immune, true);
  assert.equal(result.endOfTurn.card.endOfTurn.persistent[0].recovered, true);
  assert.equal(result.endOfTurn.card.endOfTurn.totalDamage, 0);
});

test("end-of-turn effects target the leaving combatant, not the incoming one", function () {
  const session = createRoom("eot-scope");
  for (const name of ["Alpha", "Beta"]) {
    const actorEntry = session.createDirectoryEntry("actors", {
      name: name,
      system: {
        attributes: { hp: { value: 20, max: 20, temp: 0 } },
        conditions: [{ id: "fear-" + name, value: "frightened", value2: 2 }],
      },
    });
    session.addCombatant({
      id: "combat-" + name,
      name: name,
      alliance: "player",
      actorId: actorEntry.id,
      x: 0,
      y: 0,
      initiative: 10,
    });
  }
  session.start();

  const leaving = session.encounter.activeCombatant;
  const incoming = session.encounter.combatants.find(function (entry) {
    return entry.id !== leaving.id;
  });

  withRandom(0.5, function () {
    return session.nextTurn();
  });

  const leavingActor = findActor(session, leaving.actorId);
  const incomingActor = findActor(session, incoming.actorId);
  const leavingFrightened = leavingActor.system.conditions.find(function (entry) {
    return entry.value === "frightened";
  });
  const incomingFrightened = incomingActor.system.conditions.find(function (entry) {
    return entry.value === "frightened";
  });

  assert.equal(leavingFrightened.value2, 1, "the outgoing actor decays");
  assert.equal(incomingFrightened.value2, 2, "the incoming actor is untouched");
});

test("Evasion upgrades a Reflex success on a Basic Save", function () {
  const session = createRoom("eot-evasion");
  const actorEntry = session.createDirectoryEntry("actors", {
    name: "Rogue",
    system: {
      attributes: { hp: { value: 30, max: 30, temp: 0 } },
      conditions: [],
    },
    items: [
      {
        id: "feat-evasion",
        name: "Evasion",
        type: "feat",
        system: {
          rules: [
            {
              key: "AdjustDegreeOfSuccess",
              selector: "reflex",
              adjustment: { success: "one-degree-better" },
            },
          ],
        },
      },
    ],
  });

  const message = withRandom(0.5, function () {
    return session.addChatMessage("player-1", {
      text: "/r 1d20+10 Реакция",
      roll: {
        kind: "save",
        saveType: "reflex",
        dc: 18,
        basic: true,
        damage: { total: 12, type: "fire", traits: [] },
        targets: [
          {
            tokenId: "token-1",
            actorId: actorEntry.id,
            name: "Rogue",
            modifier: 10,
          },
        ],
      },
    });
  });

  const target = message.rollData.targets[0];
  assert.equal(message.rollData.type, "save");
  assert.equal(target.d20, 11);
  assert.equal(target.total, 21);
  assert.equal(target.outcomeKey, "critSuccess", "success was upgraded by Evasion");
  assert.equal(target.degree, 3);
  assert.equal(target.multiplier, 0);
  assert.equal(target.scaledDamage, 0);
  assert.equal(target.degreeAdjusted, true);
  assert.deepEqual(target.adjustReasons, ["Evasion"]);
});

test("effect durations tick on turn boundaries and auto-expire", function () {
  const session = createRoom("effect-tick");
  const actorEntry = session.createDirectoryEntry("actors", {
    name: "Valeros",
    system: {
      attributes: { hp: { value: 20, max: 20, temp: 0 } },
      conditions: [],
    },
    items: [
      {
        id: "effect-bless",
        name: "Bless",
        type: "effect",
        remainingRounds: 2,
        system: {
          duration: { value: 2, unit: "rounds", expiry: "turn-start", sustained: false },
          rules: [
            { key: "FlatModifier", selector: "attack", value: 1, type: "status" },
          ],
        },
      },
      {
        id: "effect-shield",
        name: "Raise Shield",
        type: "effect",
        remainingRounds: 1,
        system: {
          duration: { value: 1, unit: "rounds", expiry: "turn-end", sustained: false },
        },
      },
    ],
  });
  session.addCombatant({
    id: "combat-valeros",
    name: "Valeros",
    alliance: "player",
    actorId: actorEntry.id,
    x: 0,
    y: 0,
    initiative: 10,
  });
  session.start();

  // First boundary: Valeros is both the outgoing and incoming combatant.
  // turn-end removes Raise Shield (1 -> 0); turn-start ticks Bless 2 -> 1.
  session.nextTurn();

  let actor = findActor(session, actorEntry.id);
  let bless = actor.items.find(function (item) {
    return item.type === "effect" && item.id === "effect-bless";
  });
  let shield = actor.items.find(function (item) {
    return item.type === "effect" && item.id === "effect-shield";
  });

  assert.equal(bless.remainingRounds, 1, "Bless ticks 2 -> 1 at turn-start");
  assert.equal(shield, undefined, "turn-end effect expired on the first boundary");
  assert.equal(session.chatLog.length, 1, "one effect-expired notice is posted");

  // Second boundary: Bless 1 -> 0 at turn-start, so it is removed.
  session.nextTurn();

  actor = findActor(session, actorEntry.id);
  bless = actor.items.find(function (item) {
    return item.type === "effect" && item.id === "effect-bless";
  });
  assert.equal(bless, undefined, "turn-start effect expired on the second boundary");
  assert.equal(session.chatLog.length, 2, "a second notice is posted");
});

test("Fast Healing heals the incoming combatant at the start of its turn", function () {
  const session = createRoom("fast-healing");
  const actorEntry = session.createDirectoryEntry("actors", {
    name: "Valeros",
    system: {
      attributes: { hp: { value: 10, max: 20, temp: 0 } },
      conditions: [],
    },
    items: [
      {
        id: "feat-fast-healing",
        name: "Fast Healing",
        type: "feat",
        system: {
          rules: [{ key: "FastHealing", value: 3, type: "fast-healing" }],
        },
      },
    ],
  });
  session.addCombatant({
    id: "combat-valeros",
    name: "Valeros",
    alliance: "player",
    actorId: actorEntry.id,
    x: 0,
    y: 0,
    initiative: 10,
  });
  session.start();

  const result = session.nextTurn();

  const actor = findActor(session, actorEntry.id);
  assert.equal(actor.system.attributes.hp.value, 13);
  assert.ok(result.fastHealing, "a Fast Healing report is returned");
  assert.match(result.fastHealing.text, /Быстрое исцеление: Valeros/);
  assert.match(result.fastHealing.text, /\+3 ХП/);
  assert.equal(result.fastHealing.card.type, "fast-healing");
  assert.equal(result.fastHealing.card.healed, 3);
  assert.equal(session.chatLog.length, 1);
});

test("Fast Healing is skipped for a dead or 0-HP fast-healing combatant", function () {
  const session = createRoom("fast-healing-zero");
  const actorEntry = session.createDirectoryEntry("actors", {
    name: "Dying Hero",
    system: {
      attributes: { hp: { value: 0, max: 20, temp: 0 } },
      conditions: [],
    },
    items: [
      {
        id: "feat-fast-healing",
        name: "Fast Healing",
        type: "feat",
        system: {
          rules: [{ key: "FastHealing", value: 3, type: "fast-healing" }],
        },
      },
    ],
  });
  session.addCombatant({
    id: "combat-dying",
    name: "Dying Hero",
    alliance: "player",
    actorId: actorEntry.id,
    x: 0,
    y: 0,
    initiative: 10,
  });
  session.start();

  const result = session.nextTurn();

  const actor = findActor(session, actorEntry.id);
  assert.equal(actor.system.attributes.hp.value, 0);
  assert.equal(result.fastHealing, undefined);
});

test("critical damage expression doubles the base before adding deadly dice", function () {
  const session = createRoom("crit-expression");
  const message = withRandom(0, function () {
    return session.addChatMessage("player-1", {
      text: "/r (1d8+4)*2+1d8 Goblin — critical damage",
      visibility: "public",
      card: {
        type: "damage-card",
        name: "Goblin",
        damageType: "slashing",
        damageTraits: [],
      },
    });
  });

  assert.equal(message.dice.formula, "(1d8+4)*2+1d8");
  assert.deepEqual(message.dice.rolls, [1, 1]);
  assert.deepEqual(message.dice.rollSides, [8, 8]);
  assert.equal(message.dice.total, 11, "((1 + 4) * 2) + 1");
  assert.equal(message.damage.total, 11);
  assert.equal(message.damage.type, "slashing");
});

async function main() {
  for (const entry of tests) {
    await entry.handler();
    console.log("ok - " + entry.name);
  }
  console.log(
    "\nEnd of Turn & RollTwice: " +
      tests.length +
      "/" +
      tests.length +
      " passed",
  );
}

main().catch(function (error) {
  console.error(error);
  process.exitCode = 1;
});
