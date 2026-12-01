"use strict";

/**
 * Integration tests for Step 7.1: token targeting (`room:set-targets`) and the
 * attack-degree payload attached to `/r 1d20…` chat messages.
 *
 * Run with: npm run test --workspace=@pf2e/server
 */

const assert = require("node:assert/strict");

const { WebSocket } = require("ws");

const { EncounterSession } = require("../src/room/encounter-session.js");
const serverModule = require("../src/index.js");

const tests = [];

function test(name, handler) {
  tests.push({ name: name, handler: handler });
}

function openClient(port) {
  return new Promise(function (resolve, reject) {
    const ws = new WebSocket("ws://127.0.0.1:" + port + "/ws");
    const messages = [];
    const waiters = [];

    ws.on("message", function (raw) {
      let message;
      try {
        message = JSON.parse(String(raw));
      } catch (error) {
        return;
      }
      messages.push(message);
      for (let index = waiters.length - 1; index >= 0; index -= 1) {
        if (waiters[index].predicate(message)) {
          const waiter = waiters.splice(index, 1)[0];
          clearTimeout(waiter.timer);
          waiter.resolve(message);
        }
      }
    });

    function waitFor(predicate, timeoutMs) {
      const existingIndex = messages.findIndex(predicate);
      if (existingIndex !== -1) {
        return Promise.resolve(messages.splice(existingIndex, 1)[0]);
      }
      return new Promise(function (resolveWait, rejectWait) {
        const timer = setTimeout(function () {
          const index = waiters.findIndex(function (waiter) {
            return waiter.timer === timer;
          });
          if (index !== -1) {
            waiters.splice(index, 1);
          }
          rejectWait(new Error("Timed out waiting for WebSocket message."));
        }, timeoutMs || 4000);
        waiters.push({ predicate: predicate, resolve: resolveWait, timer: timer });
      });
    }

    ws.once("open", function () {
      resolve({
        send: function (message) {
          ws.send(JSON.stringify(message));
        },
        waitFor: waitFor,
        close: function () {
          ws.close();
        },
      });
    });
    ws.once("error", reject);
  });
}

function createRoom(id) {
  const session = new EncounterSession({ id: id });
  session.addMember({ id: "gm-1", name: "GM", role: "gm" });
  session.addMember({ id: "player-1", name: "Player One", role: "player" });
  session.addMember({ id: "player-2", name: "Player Two", role: "player" });
  return session;
}

// --------------------------------------------------------------- direct tests

test("setTargets stores a de-duplicated list per member and rides in the snapshot", function () {
  const session = createRoom("targets-direct");
  const scene = session.createDirectoryEntry("scenes", { name: "Arena" });
  session.activateScene(scene.id);
  session.updateSceneCanvas(
    scene.id,
    {
      tokens: [
        { id: "token-1", actorId: "actor-1", gridX: 0, gridY: 0 },
        { id: "token-2", actorId: "actor-2", gridX: 1, gridY: 0 },
      ],
    },
    "gm-1",
  );

  const events = [];
  session.subscribe(function (eventType, payload) {
    events.push({ type: eventType, payload: payload });
  });

  const map = session.setTargets(
    "player-1",
    ["token-1", "token-1", " token-2 ", ""],
    "player-1",
  );
  assert.deepEqual(map, { "player-1": ["token-1", "token-2"] });
  assert.deepEqual(session.getTargetsByUser(), {
    "player-1": ["token-1", "token-2"],
  });
  assert.deepEqual(session.snapshot().targetsByUser, {
    "player-1": ["token-1", "token-2"],
  });

  const broadcast = events.find(function (event) {
    return event.type === "room:targets-update";
  });
  assert.ok(broadcast);
  assert.equal(broadcast.payload.sourceMemberId, "player-1");
  assert.deepEqual(broadcast.payload.targetsByUser, {
    "player-1": ["token-1", "token-2"],
  });

  // Several players can hold their own targets simultaneously.
  session.setTargets("player-2", ["token-2"], "player-2");
  assert.deepEqual(session.getTargetsByUser(), {
    "player-1": ["token-1", "token-2"],
    "player-2": ["token-2"],
  });

  // An empty list clears the member's entry entirely.
  assert.deepEqual(session.setTargets("player-1", [], "player-1"), {
    "player-2": ["token-2"],
  });
  assert.deepEqual(session.getTargetsByUser(), { "player-2": ["token-2"] });
});

test("deleting a token clears it from every member's target list", function () {
  const session = createRoom("targets-delete");
  const scene = session.createDirectoryEntry("scenes", { name: "Crypt" });
  session.activateScene(scene.id);
  session.updateSceneCanvas(
    scene.id,
    {
      tokens: [
        { id: "token-1", actorId: "actor-1", gridX: 0, gridY: 0 },
        { id: "token-2", actorId: "actor-2", gridX: 1, gridY: 0 },
      ],
    },
    "gm-1",
  );
  session.setTargets("player-1", ["token-1", "token-2"], "player-1");
  session.setTargets("player-2", ["token-2"], "player-2");

  const events = [];
  session.subscribe(function (eventType, payload) {
    events.push({ type: eventType, payload: payload });
  });

  session.updateSceneCanvas(
    scene.id,
    {
      tokens: [{ id: "token-1", actorId: "actor-1", gridX: 0, gridY: 0 }],
    },
    "gm-1",
  );

  assert.deepEqual(session.getTargetsByUser(), {
    "player-1": ["token-1"],
  });
  const targetEvent = events.find(function (event) {
    return (
      event.type === "room:targets-update" &&
      event.payload.reason === "tokens-changed"
    );
  });
  assert.ok(targetEvent);
  assert.deepEqual(targetEvent.payload.targetsByUser, {
    "player-1": ["token-1"],
  });
});

test("switching scenes drops target ids that do not exist on the new canvas", function () {
  const session = createRoom("targets-scene");
  const first = session.createDirectoryEntry("scenes", { name: "First" });
  const second = session.createDirectoryEntry("scenes", { name: "Second" });
  session.activateScene(first.id);
  session.updateSceneCanvas(
    first.id,
    { tokens: [{ id: "token-1", actorId: "actor-1", gridX: 0, gridY: 0 }] },
    "gm-1",
  );
  session.updateSceneCanvas(
    second.id,
    { tokens: [{ id: "token-9", actorId: "actor-9", gridX: 2, gridY: 2 }] },
    "gm-1",
  );
  session.setTargets("player-1", ["token-1"], "player-1");

  session.activateScene(second.id);

  assert.deepEqual(session.getTargetsByUser(), {});
});

test("removing a legacy combatant token also clears it from target lists", function () {
  const session = new EncounterSession({
    id: "targets-combatant",
    combatants: [
      { id: "combatant-1", name: "Bandit", x: 0, y: 0, alliance: "enemy" },
    ],
  });
  session.addMember({ id: "player-1", name: "Player One", role: "player" });
  session.setTargets("player-1", ["combatant-1"], "player-1");
  assert.deepEqual(session.getTargetsByUser(), {
    "player-1": ["combatant-1"],
  });

  assert.equal(session.removeCombatant("combatant-1"), true);
  assert.deepEqual(session.getTargetsByUser(), {});
});

test("an attack chat message carries the resolved target degrees", function () {
  const session = createRoom("targets-chat");
  const message = session.addChatMessage("player-1", {
    text: "/r 1d20+10 Hero — attack",
    roll: {
      kind: "attack",
      attacker: { id: "hero", name: "Hero", conditions: [] },
      targets: [
        {
          tokenId: "token-1",
          actorId: "guard",
          name: "Guard",
          ac: 15,
          conditions: ["off-guard"],
        },
      ],
    },
  });

  assert.equal(message.rollData.type, "attack");
  assert.equal(message.rollData.d20, message.dice.rolls[0]);
  assert.equal(message.rollData.total, message.dice.total);
  assert.equal(message.rollData.targets.length, 1);

  const target = message.rollData.targets[0];
  assert.equal(target.tokenId, "token-1");
  assert.equal(target.actorId, "guard");
  assert.equal(target.targetAc, 15);
  assert.equal(target.effectiveAc, 13);
  assert.equal(target.offGuard, true);
  assert.equal(target.flatCheck, null);
  assert.ok(target.degree >= 0 && target.degree <= 3);
});

test("an attack roll stores a replayable Hero Point reroll request", function () {
  const session = createRoom("targets-hero-reroll");
  const first = session.addChatMessage("player-1", {
    text: "/r 1d20+10 Hero — attack",
    roll: {
      kind: "attack",
      attacker: { id: "hero", name: "Hero", conditions: [] },
      targets: [
        {
          tokenId: "token-1",
          actorId: "guard",
          name: "Guard",
          ac: 15,
          conditions: ["off-guard"],
        },
      ],
    },
  });

  assert.ok(first.rollData.request, "the request is kept on the roll data");
  assert.equal(first.rollData.request.kind, "attack");
  assert.equal(first.rollData.request.targets[0].ac, 15);

  const reroll = session.addChatMessage("player-1", {
    text: "[Очко Героя] /r 1d20+10 Hero — attack",
    heroPoint: true,
    roll: first.rollData.request,
  });

  assert.equal(reroll.heroPoint, true, "the reroll is marked and cannot repeat");
  assert.equal(reroll.rollData.type, "attack");
  assert.equal(reroll.rollData.targets.length, 1);
  assert.equal(reroll.rollData.targets[0].targetAc, 15);
  assert.equal(reroll.rollData.targets[0].effectiveAc, 13);
});

test("an attack chat message carries flanking and cover tactical context", function () {
  const session = createRoom("targets-tactical");
  const message = session.addChatMessage("player-1", {
    text: "/r 1d20+10 Hero — attack",
    roll: {
      kind: "attack",
      attacker: { id: "hero", name: "Hero", conditions: [] },
      targets: [
        {
          tokenId: "token-1",
          actorId: "guard",
          name: "Guard",
          ac: 18,
          conditions: ["shield-raised"],
          tactical: {
            isFlanked: true,
            coverLevel: "standard",
            coverBonus: 2,
          },
        },
      ],
    },
  });

  const target = message.rollData.targets[0];
  assert.equal(target.targetAc, 18);
  // +2 cover and +2 Shield Raised are the same circumstance bonus (only +2),
  // while Flanking's -2 circumstance penalty still applies independently.
  assert.equal(target.effectiveAc, 18);
  assert.equal(target.offGuard, true);
  assert.equal(target.flanking, true);
  assert.deepEqual(target.cover, { level: "standard", bonus: 2 });
  assert.equal(target.acBreakdown.bonusTotal, 2);
  assert.equal(target.acBreakdown.penaltyTotal, -2);
});

test("a malformed tactical block is snapped to the canonical cover table", function () {
  const session = createRoom("targets-tactical-clamp");
  const message = session.addChatMessage("player-1", {
    text: "/r 1d20+10 Hero — attack",
    roll: {
      kind: "attack",
      attacker: { id: "hero", name: "Hero", conditions: [] },
      targets: [
        {
          tokenId: "token-1",
          name: "Guard",
          ac: 20,
          conditions: [],
          tactical: { isFlanked: false, coverLevel: "none", coverBonus: 99 },
        },
      ],
    },
  });

  const target = message.rollData.targets[0];
  assert.deepEqual(target.cover, { level: "greater", bonus: 4 });
  assert.equal(target.effectiveAc, 24);
});

test("blind attack cards hide the target degrees from other players", function () {
  const session = createRoom("targets-blind");
  const message = session.addChatMessage("player-1", {
    text: "/r 1d20+4 Scout — attack",
    visibility: "blind",
    roll: {
      kind: "attack",
      attacker: { id: "scout", name: "Scout", conditions: [] },
      targets: [{ tokenId: "token-2", name: "Ogre", ac: 16, conditions: [] }],
    },
  });
  assert.ok(message.rollData);

  const gmView = session.getChatLogFor({ id: "gm-1", role: "gm" });
  const authorView = session.getChatLogFor({ id: "player-1", role: "player" });
  const otherView = session.getChatLogFor({ id: "player-2", role: "player" });

  assert.ok(gmView[0].rollData);
  assert.ok(authorView[0].rollData);
  assert.equal(otherView[0].rollData, null);
  assert.equal(otherView[0].hidden, true);
});

// ------------------------------------------------------------ WebSocket tests

test("room:set-targets broadcasts room:targets-update and token deletion prunes it", async function () {
  await serverModule.startServer(0, "127.0.0.1");
  const address = serverModule.server.address();
  const clients = [];

  try {
    const gm = await openClient(address.port);
    const player = await openClient(address.port);
    clients.push(gm, player);

    gm.send({
      type: "join",
      payload: { sessionId: "targets-ws", memberId: "targets-gm", role: "gm" },
    });
    player.send({
      type: "join",
      payload: { sessionId: "targets-ws", memberId: "targets-player", role: "player" },
    });
    await gm.waitFor(function (message) {
      return message.type === "joined";
    });
    await player.waitFor(function (message) {
      return message.type === "joined";
    });

    const setBroadcast = gm.waitFor(function (message) {
      return (
        message.type === "room:targets-update" &&
        message.payload.targetsByUser &&
        Array.isArray(message.payload.targetsByUser["targets-player"])
      );
    });
    player.send({
      type: "room:set-targets",
      payload: { targets: ["token-1", "token-2"] },
    });
    const updated = await setBroadcast;
    assert.deepEqual(updated.payload.targetsByUser, {
      "targets-player": ["token-1", "token-2"],
    });

    // Persist the tokens, then delete one through the canvas contract.
    gm.send({
      type: "room:scene-canvas-update",
      payload: {
        sceneId: null,
        canvas: {
          tokens: [
            { id: "token-1", actorId: "actor-1", gridX: 0, gridY: 0 },
            { id: "token-2", actorId: "actor-2", gridX: 1, gridY: 0 },
          ],
        },
      },
    });
    await player.waitFor(function (message) {
      return message.type === "room:scene-canvas-update";
    });

    const pruneBroadcast = player.waitFor(function (message) {
      return (
        message.type === "room:targets-update" &&
        message.payload.reason === "tokens-changed"
      );
    });
    gm.send({
      type: "room:scene-canvas-update",
      payload: {
        sceneId: null,
        canvas: {
          tokens: [{ id: "token-1", actorId: "actor-1", gridX: 0, gridY: 0 }],
        },
      },
    });
    const pruned = await pruneBroadcast;
    assert.deepEqual(pruned.payload.targetsByUser, {
      "targets-player": ["token-1"],
    });

    // The full path: a chat message with an attack roll snapshot comes back
    // with the server-resolved degree for every target.
    const chatBroadcast = player.waitFor(function (message) {
      return (
        message.type === "room:chat-update" &&
        Array.isArray(message.chatLog) &&
        message.chatLog.length === 1 &&
        message.chatLog[0].rollData
      );
    });
    player.send({
      type: "room:chat-message",
      payload: {
        text: "/r 1d20+10 Hero — attack",
        roll: {
          kind: "attack",
          attacker: { id: "hero", name: "Hero", conditions: [] },
          targets: [
            {
              tokenId: "token-1",
              actorId: "actor-1",
              name: "Guard",
              ac: 13,
              conditions: ["off-guard"],
            },
          ],
        },
      },
    });
    const chat = await chatBroadcast;
    assert.equal(chat.chatLog[0].rollData.type, "attack");
    assert.equal(chat.chatLog[0].rollData.targets[0].targetAc, 13);
    assert.equal(chat.chatLog[0].rollData.targets[0].effectiveAc, 11);
  } finally {
    for (const client of clients) {
      client.close();
    }
    await serverModule.closeServer();
  }
});

(async function run() {
  let failures = 0;
  for (const entry of tests) {
    try {
      await entry.handler();
      console.log("ok - " + entry.name);
    } catch (error) {
      failures += 1;
      console.error("not ok - " + entry.name);
      console.error(error && error.stack ? error.stack : error);
    }
  }
  if (failures > 0) {
    console.error(failures + " target test(s) failed.");
    process.exitCode = 1;
  } else {
    console.log("All " + tests.length + " target tests passed.");
  }
})();
