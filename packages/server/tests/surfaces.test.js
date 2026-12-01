"use strict";

/**
 * Integration tests for Step 6.9: grid-aligned surfaces (terrain/effects).
 *
 * Run with: npm run test --workspace=@pf2e/server
 */

const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const { WebSocket } = require("ws");

const { EncounterSession } = require("../src/room/encounter-session.js");
const serverModule = require("../src/index.js");

const tests = [];

function test(name, handler) {
  tests.push({ name: name, handler: handler });
}

function tempFile(name) {
  return path.join(
    os.tmpdir(),
    "pf2e-surface-" + name + "-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8) + ".json",
  );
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

// --------------------------------------------------------------- direct tests

test("createSurface persists a grid-aligned rectangle and broadcasts the canvas", function () {
  const session = new EncounterSession({ id: "surfaces-create" });
  const scene = session.createDirectoryEntry("scenes", { name: "Bolthole" });
  session.activateScene(scene.id);

  const events = [];
  session.subscribe(function (eventType, payload) {
    events.push({ type: eventType, payload: payload });
  });

  const surface = session.createSurface(
    scene.id,
    {
      id: "surface-1",
      type: "hazardous",
      gridX: 2,
      gridY: 3,
      width: 3,
      height: 2,
      damageFormula: "1d6",
      damageType: "fire",
    },
    "gm-1",
  );

  assert.deepEqual(surface, {
    id: "surface-1",
    type: "hazardous",
    gridX: 2,
    gridY: 3,
    width: 3,
    height: 2,
    damageFormula: "1d6",
    damageType: "fire",
  });

  const canvas = session.getSceneCanvas(scene.id);
  assert.equal(canvas.surfaces.length, 1);
  assert.equal(canvas.surfaces[0].damageType, "fire");

  const entry = session
    .getDirectories()
    .scenes.entries.find(function (candidate) {
      return candidate.id === scene.id;
    });
  assert.equal(entry.surfaces.length, 1);

  const broadcast = events.find(function (event) {
    return (
      event.type === "room:scene-canvas-update" &&
      event.payload.reason === "surface-created"
    );
  });
  assert.ok(broadcast);
  assert.equal(broadcast.payload.canvas.surfaces[0].id, "surface-1");
  assert.equal(broadcast.payload.sourceMemberId, "gm-1");
});

test("updateSurface changes the damage formula/type and deleteSurface removes it", function () {
  const session = new EncounterSession({ id: "surfaces-update" });
  const scene = session.createDirectoryEntry("scenes", { name: "Marsh" });
  const created = session.createSurface(scene.id, {
    type: "difficult",
    gridX: 0,
    gridY: 0,
    width: 2,
    height: 2,
  });

  const updated = session.updateSurface(scene.id, {
    ...created,
    type: "greater",
    damageFormula: "2d8+3",
    damageType: "acid",
  });
  assert.equal(updated.type, "greater");
  assert.equal(updated.damageFormula, "2d8+3");
  assert.equal(updated.damageType, "acid");

  assert.equal(session.deleteSurface(scene.id, created.id, "gm-1"), 1);
  assert.equal(session.getSceneCanvas(scene.id).surfaces.length, 0);
});

test("surfaces sanitize hostile input and clear-all deletes every zone", function () {
  const session = new EncounterSession({ id: "surfaces-sanitize" });
  const scene = session.createDirectoryEntry("scenes", { name: "Pit" });

  assert.throws(function () {
    session.createSurface(scene.id, { type: "lava" });
  }, /Unsupported surface type/);

  const first = session.createSurface(scene.id, {
    type: "hazardous",
    gridX: -4,
    gridY: 1.9,
    width: 0,
    height: 99999,
    damageFormula: "<script>1d6</script>",
    damageType: "  fire  ",
  });
  assert.equal(first.gridX, 0);
  assert.equal(first.gridY, 1);
  assert.equal(first.width, 1);
  assert.equal(first.height, 1000);
  // Characters outside dice/arithmetic syntax are dropped, not persisted.
  assert.equal(first.damageFormula, "");
  assert.equal(first.damageType, "fire");

  session.createSurface(scene.id, {
    type: "difficult",
    gridX: 1,
    gridY: 1,
    width: 2,
    height: 2,
  });
  assert.equal(session.getSceneCanvas(scene.id).surfaces.length, 2);
  assert.equal(session.deleteSurface(scene.id, null), 2);
  assert.deepEqual(session.getSceneCanvas(scene.id).surfaces, []);
});

test("surfaces survive saveToDisk/loadFromDisk", async function () {
  const file = tempFile("roundtrip");
  try {
    const session = new EncounterSession({ id: "surfaces-persist", dataFile: file });
    const scene = session.createDirectoryEntry("scenes", { name: "Lava tube" });
    session.activateScene(scene.id);
    const surface = session.createSurface(scene.id, {
      type: "hazardous",
      gridX: 4,
      gridY: 5,
      width: 3,
      height: 1,
      damageFormula: "1d6",
      damageType: "fire",
    });
    await session.flushPersistence();

    const restored = new EncounterSession({ id: "surfaces-persist", dataFile: file });
    const result = await restored.loadFromDisk();
    assert.equal(result.ok, true);
    const restoredCanvas = restored.getSceneCanvas(scene.id);
    assert.equal(restoredCanvas.surfaces.length, 1);
    assert.deepEqual(restoredCanvas.surfaces[0], surface);
    // A newly created surface must not reuse the persisted id.
    const next = restored.createSurface(scene.id, {
      type: "difficult",
      gridX: 0,
      gridY: 0,
      width: 1,
      height: 1,
    });
    assert.notEqual(next.id, surface.id);
  } finally {
    await fs.rm(file, { force: true });
  }
});

// ------------------------------------------------------------ WebSocket tests

test("room:create/update/delete-surface broadcast the updated canvas", async function () {
  await serverModule.startServer(0, "127.0.0.1");
  const address = serverModule.server.address();
  const clients = [];

  try {
    const gm = await openClient(address.port);
    const player = await openClient(address.port);
    clients.push(gm, player);

    gm.send({
      type: "join",
      payload: { sessionId: "surfaces-ws", memberId: "surface-gm", role: "gm" },
    });
    player.send({
      type: "join",
      payload: { sessionId: "surfaces-ws", memberId: "surface-player", role: "player" },
    });
    await gm.waitFor(function (message) {
      return message.type === "joined";
    });
    await player.waitFor(function (message) {
      return message.type === "joined";
    });

    const directoryUpdate = gm.waitFor(function (message) {
      return (
        message.type === "room:directories-update" &&
        message.payload.directories.scenes.entries.length === 1
      );
    });
    gm.send({
      type: "room:create-scene",
      payload: { name: "Arena" },
    });
    const directories = await directoryUpdate;
    const sceneId = directories.payload.directories.scenes.entries[0].id;

    const createdBroadcast = player.waitFor(function (message) {
      return (
        message.type === "room:scene-canvas-update" &&
        message.payload.reason === "surface-created"
      );
    });
    gm.send({
      type: "room:create-surface",
      payload: {
        sceneId: sceneId,
        surface: {
          id: "surface-42",
          type: "hazardous",
          gridX: 1,
          gridY: 1,
          width: 2,
          height: 2,
          damageFormula: "1d6",
          damageType: "fire",
        },
      },
    });
    const created = await createdBroadcast;
    assert.equal(created.payload.canvas.surfaces[0].damageType, "fire");

    const updatedBroadcast = player.waitFor(function (message) {
      return (
        message.type === "room:scene-canvas-update" &&
        message.payload.reason === "surface-updated"
      );
    });
    gm.send({
      type: "room:update-surface",
      payload: {
        sceneId: sceneId,
        surface: {
          id: "surface-42",
          type: "hazardous",
          gridX: 1,
          gridY: 1,
          width: 2,
          height: 2,
          damageFormula: "2d6",
          damageType: "cold",
        },
      },
    });
    const updated = await updatedBroadcast;
    assert.equal(updated.payload.canvas.surfaces[0].damageFormula, "2d6");
    assert.equal(updated.payload.canvas.surfaces[0].damageType, "cold");

    const deletedBroadcast = player.waitFor(function (message) {
      return (
        message.type === "room:scene-canvas-update" &&
        message.payload.reason === "surface-deleted"
      );
    });
    gm.send({
      type: "room:delete-surface",
      payload: { sceneId: sceneId, surfaceId: "surface-42" },
    });
    const deleted = await deletedBroadcast;
    assert.deepEqual(deleted.payload.canvas.surfaces, []);
  } finally {
    for (const client of clients) {
      client.close();
    }
    await serverModule.closeServer();
  }
});

test("start of turn in hazardous terrain posts a reported damage card", function () {
  const session = new EncounterSession({ id: "surfaces-turn-hazard" });
  const scene = session.createDirectoryEntry("scenes", {
    name: "Lava Field",
    gridSize: 100,
  });
  session.activateScene(scene.id);
  session.createSurface(scene.id, {
    id: "surface-lava",
    type: "hazardous",
    gridX: 2,
    gridY: 2,
    width: 1,
    height: 1,
    damageFormula: "2d6",
    damageType: "fire",
  });
  session.addCombatant({
    id: "hero",
    name: "Hero",
    alliance: "player",
    x: 2,
    y: 2,
    size: "med",
    initiative: 10,
  });
  session.start();

  const result = session.nextTurn();
  assert.ok(result.surfaceHazard, "expected a hazard chat message");
  assert.equal(result.surfaceHazard.card.type, "surface-hazard");
  assert.equal(result.surfaceHazard.card.name, "Hero");
  assert.equal(result.surfaceHazard.damage.type, "fire");
  assert.ok(result.surfaceHazard.damage.total > 0);
  assert.equal(session.chatLog.length, 1);
});

test("a flying combatant ignores hazardous terrain at the start of the turn", function () {
  const session = new EncounterSession({ id: "surfaces-turn-flying" });
  const scene = session.createDirectoryEntry("scenes", {
    name: "Lava Field",
    gridSize: 100,
  });
  session.activateScene(scene.id);
  session.createSurface(scene.id, {
    id: "surface-lava",
    type: "hazardous",
    gridX: 2,
    gridY: 2,
    width: 1,
    height: 1,
    damageFormula: "2d6",
    damageType: "fire",
  });
  session.addCombatant({
    id: "bird",
    name: "Bird",
    alliance: "enemy",
    x: 2,
    y: 2,
    size: "med",
    elevation: 15,
    initiative: 10,
  });
  session.start();

  const result = session.nextTurn();
  assert.equal(result.surfaceHazard, undefined);
  assert.equal(session.chatLog.length, 0);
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
    console.error(failures + " surface test(s) failed.");
    process.exitCode = 1;
  } else {
    console.log("All " + tests.length + " surface tests passed.");
  }
})();
