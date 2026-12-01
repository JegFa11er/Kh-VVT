"use strict";

/**
 * Integration tests for Phase 10.1: Basic Action Macros (BAM).
 *
 * The server owns the d20, validates the action against `Rules.BasicActions`
 * and attaches a per-target degree of success. Secret actions stay blind.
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
  session.addMember({ id: "player-2", name: "Player Two", role: "player" });
  return session;
}

test("basic-action rolls grade every target against its own defence DC", function () {
  const session = createRoom("bam-direct");
  const message = session.addChatMessage("player-1", {
    text: "/r 1d20+11 АТЛ: Захватить",
    visibility: "public",
    roll: {
      kind: "basic-action",
      actionId: "grapple",
      // The server must ignore a spoofed defence and use Grapple's Fortitude.
      dcType: "will",
      targets: [
        { tokenId: "token-1", actorId: "actor-1", name: "Goblin", dc: 18 },
        { tokenId: "token-2", actorId: "actor-2", name: "Ogre", dc: 21 },
      ],
    },
  });

  assert.equal(message.text, "АТЛ: Захватить");
  assert.equal(message.rollData.type, "basic-action");
  assert.equal(message.rollData.actionId, "grapple");
  assert.equal(message.rollData.dcType, "fortitude");
  assert.equal(message.rollData.targets.length, 2);
  assert.equal(message.rollData.targets[0].name, "Goblin");
  assert.equal(message.rollData.targets[0].dc, 18);
  assert.ok(["critFailure", "failure", "success", "critSuccess"].includes(
    message.rollData.targets[0].outcomeKey,
  ));
  assert.equal(message.rollData.targets[1].dc, 21);
  assert.ok(message.rollData.d20 >= 1 && message.rollData.d20 <= 20);
  assert.equal(
    message.rollData.total,
    message.rollData.d20 + 11,
    "the rolled modifier is applied to the d20",
  );
});

test("basic action rolls store a replayable Hero Point reroll request", function () {
  const session = createRoom("bam-hero-reroll");
  const first = session.addChatMessage("player-1", {
    text: "/r 1d20+11 АТЛ: Захватить",
    roll: {
      kind: "basic-action",
      actionId: "grapple",
      dcType: "fortitude",
      targets: [
        { tokenId: "token-1", actorId: "actor-1", name: "Goblin", dc: 18 },
      ],
    },
  });

  assert.ok(first.rollData.request, "the request is kept on the roll data");
  assert.equal(first.rollData.request.actionId, "grapple");
  assert.equal(first.rollData.request.targets[0].dc, 18);

  const reroll = session.addChatMessage("player-1", {
    text: "[Очко Героя] /r 1d20+11 АТЛ: Захватить",
    heroPoint: true,
    roll: first.rollData.request,
  });

  assert.equal(reroll.heroPoint, true);
  assert.equal(reroll.rollData.type, "basic-action");
  assert.equal(reroll.rollData.actionId, "grapple");
  assert.equal(reroll.rollData.targets[0].dc, 18);
});

test("fixed-DC actions keep the chosen DC and the roll degree", function () {
  const session = createRoom("bam-fixed-dc");
  const message = session.addChatMessage("player-1", {
    text: "/r 1d20+9 МЕД: Лечение ран (КС 15)",
    visibility: "public",
    roll: {
      kind: "basic-action",
      actionId: "treat-wounds",
      dc: 15,
      targets: [],
    },
  });

  assert.equal(message.rollData.type, "basic-action");
  assert.equal(message.rollData.actionId, "treat-wounds");
  assert.equal(message.rollData.dc, 15);
  assert.equal(message.rollData.targets.length, 0);
  assert.ok(["critFailure", "failure", "success", "critSuccess"].includes(
    message.rollData.outcomeKey,
  ));
});

test("secret basic actions use blind visibility and unknown actions are ignored", function () {
  const session = createRoom("bam-secret");
  const message = session.addChatMessage("player-1", {
    text: "/r 1d20+7 СКР: Спрятаться",
    visibility: "blind",
    roll: {
      kind: "basic-action",
      actionId: "hide",
      targets: [{ tokenId: "token-1", name: "Goblin", dc: 16 }],
    },
  });

  assert.equal(message.visibility, "blind");
  assert.equal(message.rollData.type, "basic-action");
  assert.equal(message.rollData.dcType, "perception");
  assert.equal(message.rollData.targets[0].dc, 16);

  const seenByOther = session
    .getChatLogFor({ id: "player-2", role: "player" })
    .find(function (entry) {
      return entry.id === message.id;
    });
  assert.equal(seenByOther.hidden, true);
  assert.equal(seenByOther.rollData, null);

  const seenByAuthor = session
    .getChatLogFor({ id: "player-1", role: "player" })
    .find(function (entry) {
      return entry.id === message.id;
    });
  assert.equal(seenByAuthor.rollData.type, "basic-action");

  const unknown = session.addChatMessage("player-1", {
    text: "/r 1d20+3 Неизвестное действие",
    roll: { kind: "basic-action", actionId: "not-an-action" },
  });
  assert.equal(unknown.rollData, null);
});

test("basic action usage cards are validated and persist their action id", function () {
  const session = createRoom("bam-card");
  const message = session.addChatMessage("player-1", {
    text: "[1] БАЗ: Поднять щит",
    visibility: "public",
    card: {
      type: "basic-action-card",
      actionId: "raise-shield",
      name: "БАЗ: Поднять щит",
      glyph: "1",
      description: "Щит поднят.",
      ignored: "drop me",
    },
  });

  assert.equal(message.card.type, "basic-action-card");
  assert.equal(message.card.actionId, "raise-shield");
  assert.equal(message.card.glyph, "1");
  assert.equal(message.card.description, "Щит поднят.");
  assert.equal(message.card.ignored, undefined);

  const invalid = session.addChatMessage("player-1", {
    text: "Не карточка",
    card: { type: "basic-action-card", actionId: "raise-shield" },
  });
  assert.equal(invalid.card.type, "basic-action-card");
});

test("grapple automatically applies and expiry cascades its linked conditions", function () {
  const session = createRoom("bam-linked-grapple");
  const target = session.createDirectoryEntry("actors", {
    name: "Goblin",
    actorType: "npc",
    system: { conditions: [] },
  });
  const events = [];
  session.subscribe((type, payload) => events.push({ type, payload }));

  const originalRandom = Math.random;
  let message;
  try {
    Math.random = () => 0.5; // d20 = 11, total 22 against DC 22 = success.
    message = session.addChatMessage("player-1", {
      text: "/r 1d20+11 АТЛ: Захватить",
      roll: {
        kind: "basic-action",
        actionId: "grapple",
        actorId: "attacker-actor",
        targets: [
          { tokenId: "target-token", actorId: target.id, name: target.name, dc: 22 },
        ],
      },
    });
  } finally {
    Math.random = originalRandom;
  }

  assert.equal(message.rollData.targets[0].outcomeKey, "success");
  const storedTarget = session.directories.actors.entries.find(
    (actor) => actor.id === target.id,
  );
  const parent = storedTarget.items.find((item) => item.slug === "effect-bam-grabbed");
  assert.ok(parent, "a parent BAM effect is stored on the target");
  assert.deepEqual(
    storedTarget.system.conditions.map((condition) => condition.value),
    ["grabbed", "off-guard", "immobilized"],
  );
  assert.ok(
    storedTarget.system.conditions.every(
      (condition) => condition.grantedByEffectId === parent.id,
    ),
  );
  assert.ok(events.some((event) => event.type === "room:update-actor"));
  assert.ok(events.some((event) => event.type === "room:directories-update"));

  const targetCombatant = session.addCombatant({
    id: "target-combatant",
    actorId: target.id,
    name: target.name,
    x: 0,
    y: 0,
  });
  const tick = session._tickActorEffects(targetCombatant, "turn-end");
  assert.equal(tick.tick.expiredEffects[0].id, parent.id);
  assert.equal(storedTarget.items.some((item) => item.id === parent.id), false);
  assert.deepEqual(storedTarget.system.conditions, []);
});

test("take-cover and drop-prone usage cards apply linked effects to their actor", function () {
  const session = createRoom("bam-linked-cards");
  const takeCoverActor = session.createDirectoryEntry("actors", {
    name: "Guard",
    actorType: "npc",
    ownerId: "player-1",
    system: { conditions: [] },
  });
  const proneActor = session.createDirectoryEntry("actors", {
    name: "Scout",
    actorType: "npc",
    ownerId: "player-1",
    system: { conditions: [] },
  });

  session.addChatMessage("player-1", {
    text: "Укрыться",
    card: {
      type: "basic-action-card",
      actionId: "take-cover",
      actorId: takeCoverActor.id,
      name: "Укрыться",
    },
  });
  session.addChatMessage("player-1", {
    text: "Упасть ничком",
    card: {
      type: "basic-action-card",
      actionId: "drop-prone",
      actorId: proneActor.id,
      name: "Упасть ничком",
    },
  });

  const storedTakeCover = session.directories.actors.entries.find(
    (actor) => actor.id === takeCoverActor.id,
  );
  const storedProne = session.directories.actors.entries.find(
    (actor) => actor.id === proneActor.id,
  );
  assert.equal(storedTakeCover.items[0].slug, "effect-bam-take-cover");
  assert.equal(storedTakeCover.items[0].system.rules[0].selector, "ac");
  assert.equal(storedProne.items[0].slug, "effect-bam-drop-prone");
  assert.deepEqual(
    storedProne.system.conditions.map((condition) => condition.value),
    ["prone", "off-guard"],
  );
});

async function main() {
  for (const entry of tests) {
    entry.handler();
    console.log("ok - " + entry.name);
  }
  console.log("\nBasic Action Macros: " + tests.length + "/" + tests.length + " passed");
}

main().catch(function (error) {
  console.error(error);
  process.exitCode = 1;
});
