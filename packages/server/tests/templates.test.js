"use strict";

/**
 * Step 8.2 — measured template persistence and WebSocket synchronisation.
 *
 * Run with: npm run test --workspace=@pf2e/server
 */

const assert = require("node:assert/strict");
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
    "pf2e-template-" +
      name +
      "-" +
      Date.now() +
      "-" +
      Math.random().toString(36).slice(2, 8) +
      ".json",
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

function createRoom(id) {
  const session = new EncounterSession({ id: id });
  session.addMember({ id: "gm-1", name: "GM", role: "gm" });
  session.addMember({ id: "player-1", name: "Player One", role: "player" });
  return session;
}

function burstTemplate(overrides) {
  return Object.assign(
    {
      shape: "burst",
      originX: 4,
      originY: 5,
      distanceFeet: 20,
      directionDeg: 0,
      widthFeet: 5,
      includesSelf: false,
      ownerId: "player-1",
      color: "#3b9eff",
    },
    overrides || {},
  );
}

// --------------------------------------------------------------- direct tests

test("createTemplate assigns an id, persists it and broadcasts the canvas", function () {
  const session = createRoom("templates-create");
  const scene = session.createDirectoryEntry("scenes", { name: "Arena" });
  session.activateScene(scene.id);
  const events = [];
  session.subscribe(function (type, payload) {
    events.push({ type: type, payload: payload });
  });

  const template = session.createTemplate(
    scene.id,
    burstTemplate({ id: "template-local" }),
    "player-1",
  );

  assert.equal(template.id, "template-local");
  assert.equal(template.shape, "burst");
  assert.equal(template.distanceFeet, 20);
  assert.equal(template.ownerId, "player-1");

  const canvas = session.getSceneCanvas(scene.id);
  assert.equal(canvas.templates.length, 1);
  assert.equal(canvas.templates[0].id, "template-local");

  const entry = session
    .getDirectories()
    .scenes.entries.find(function (candidate) {
      return candidate.id === scene.id;
    });
  assert.equal(entry.templates.length, 1);

  const broadcast = events.find(function (event) {
    return (
      event.type === "room:scene-canvas-update" &&
      event.payload.reason === "template-created"
    );
  });
  assert.ok(broadcast);
  assert.equal(broadcast.payload.canvas.templates[0].shape, "burst");
  assert.equal(broadcast.payload.sourceMemberId, "player-1");
});

test("server assigns sequential ids when the client id is empty or duplicated", function () {
  const session = createRoom("templates-sequence");
  const scene = session.createDirectoryEntry("scenes", { name: "Hall" });

  const first = session.createTemplate(scene.id, burstTemplate({ id: "" }));
  const second = session.createTemplate(scene.id, burstTemplate({ id: "" }));
  assert.equal(first.id, "template-1");
  assert.equal(second.id, "template-2");

  const duplicate = session.createTemplate(
    scene.id,
    burstTemplate({ id: "template-1" }),
  );
  assert.equal(duplicate.id, "template-3");
});

test("updateTemplate moves and re-aims an existing template", function () {
  const session = createRoom("templates-update");
  const scene = session.createDirectoryEntry("scenes", { name: "Cliff" });
  const created = session.createTemplate(
    scene.id,
    burstTemplate({ id: "template-7", shape: "cone", distanceFeet: 15 }),
  );

  const updated = session.updateTemplate(
    scene.id,
    Object.assign({}, created, {
      originX: 9,
      originY: 2,
      directionDeg: 405,
      distanceFeet: 30,
      color: "#E03131",
    }),
    "player-1",
  );

  assert.equal(updated.originX, 9);
  assert.equal(updated.originY, 2);
  assert.equal(updated.directionDeg, 45);
  assert.equal(updated.distanceFeet, 30);
  assert.equal(updated.color, "#e03131");
  assert.equal(session.getSceneCanvas(scene.id).templates[0].directionDeg, 45);
});

test("deleteTemplate removes one template or clears every template", function () {
  const session = createRoom("templates-delete");
  const scene = session.createDirectoryEntry("scenes", { name: "Vault" });
  session.createTemplate(scene.id, burstTemplate({ id: "template-a" }));
  session.createTemplate(scene.id, burstTemplate({ id: "template-b" }));

  assert.equal(session.deleteTemplate(scene.id, "template-a", "gm-1"), 1);
  assert.deepEqual(
    session.getSceneCanvas(scene.id).templates.map(function (template) {
      return template.id;
    }),
    ["template-b"],
  );

  assert.equal(session.deleteTemplate(scene.id, null, "gm-1"), 1);
  assert.deepEqual(session.getSceneCanvas(scene.id).templates, []);
});

test("template input is sanitized and unknown shapes are rejected", function () {
  const session = createRoom("templates-sanitize");
  const scene = session.createDirectoryEntry("scenes", { name: "Pit" });

  assert.throws(function () {
    session.createTemplate(scene.id, { shape: "cube" });
  }, /Unsupported template shape/);

  const template = session.createTemplate(scene.id, {
    shape: "emanation",
    originX: -5,
    originY: 3.14159,
    distanceFeet: 17,
    directionDeg: -90,
    widthFeet: 0,
    sourceBox: { x: -2, y: 4.8, w: 0, h: 99999 },
    includesSelf: 1,
    ownerId: "player-1",
    color: "not-a-color",
  });

  assert.equal(template.originX, 0);
  assert.equal(template.originY, 3.14);
  assert.equal(template.distanceFeet, 15);
  assert.equal(template.directionDeg, 270);
  assert.equal(template.widthFeet, 5);
  assert.deepEqual(template.sourceBox, { x: 0, y: 4, w: 1, h: 1000 });
  assert.equal(template.includesSelf, true);
  assert.equal(template.color, null);
});

test("templates survive saveToDisk/loadFromDisk and keep the id sequence", async function () {
  const file = tempFile("roundtrip");
  try {
    const session = new EncounterSession({
      id: "templates-persist",
      dataFile: file,
    });
    const scene = session.createDirectoryEntry("scenes", { name: "Crypt" });
    session.activateScene(scene.id);
    session.createTemplate(scene.id, burstTemplate({ id: "template-4" }));
    await session.flushPersistence();

    const restored = new EncounterSession({
      id: "templates-persist",
      dataFile: file,
    });
    const result = await restored.loadFromDisk();
    assert.equal(result.ok, true);
    const canvas = restored.getSceneCanvas(scene.id);
    assert.equal(canvas.templates.length, 1);
    assert.equal(canvas.templates[0].id, "template-4");

    const created = restored.createTemplate(scene.id, burstTemplate({ id: "" }));
    assert.equal(created.id, "template-5");
  } finally {
    await require("node:fs/promises").rm(file, { force: true });
  }
});

// ------------------------------------------------------------ WebSocket test

test("WebSocket template mutations broadcast room:scene-canvas-update", async function () {
  await serverModule.startServer(0, "127.0.0.1");
  const address = serverModule.server.address();
  const clients = [];

  try {
    const gm = await openClient(address.port);
    const player = await openClient(address.port);
    clients.push(gm, player);

    gm.send({
      type: "join",
      payload: { sessionId: "templates-ws", memberId: "tpl-gm", role: "gm" },
    });
    player.send({
      type: "join",
      payload: { sessionId: "templates-ws", memberId: "tpl-player", role: "player" },
    });
    await gm.waitFor(function (message) {
      return message.type === "joined";
    });
    await player.waitFor(function (message) {
      return message.type === "joined";
    });

    gm.send({
      type: "room:create-scene",
      payload: { name: "Tower" },
    });
    const directories = await gm.waitFor(function (message) {
      return (
        message.type === "room:directories-update" &&
        message.payload.directories.scenes.entries.length === 1
      );
    });
    const sceneId = directories.payload.directories.scenes.entries[0].id;
    gm.send({ type: "room:activate-scene", payload: { sceneId: sceneId } });
    await gm.waitFor(function (message) {
      return (
        message.type === "room:scene-activated" &&
        message.payload.activeSceneId === sceneId
      );
    });

    const createdOnPlayer = player.waitFor(function (message) {
      return (
        message.type === "room:scene-canvas-update" &&
        message.payload.reason === "template-created" &&
        Array.isArray(message.payload.canvas.templates) &&
        message.payload.canvas.templates.length === 1
      );
    });
    player.send({
      type: "room:create-template",
      payload: {
        sceneId: sceneId,
        template: burstTemplate({ id: "template-ws-1" }),
      },
    });
    const created = await createdOnPlayer;
    assert.equal(created.payload.canvas.templates[0].shape, "burst");

    const updatedOnPlayer = player.waitFor(function (message) {
      return (
        message.type === "room:scene-canvas-update" &&
        message.payload.reason === "template-updated" &&
        message.payload.canvas.templates[0].directionDeg === 90
      );
    });
    gm.send({
      type: "room:update-template",
      payload: {
        sceneId: sceneId,
        template: Object.assign({}, created.payload.canvas.templates[0], {
          shape: "cone",
          directionDeg: 90,
        }),
      },
    });
    const updated = await updatedOnPlayer;
    assert.equal(updated.payload.canvas.templates[0].shape, "cone");

    const deletedOnPlayer = player.waitFor(function (message) {
      return (
        message.type === "room:scene-canvas-update" &&
        message.payload.reason === "template-deleted" &&
        message.payload.canvas.templates.length === 0
      );
    });
    gm.send({
      type: "room:delete-template",
      payload: { sceneId: sceneId, templateId: null },
    });
    const deleted = await deletedOnPlayer;
    assert.deepEqual(deleted.payload.canvas.templates, []);
  } finally {
    for (const client of clients) {
      client.close();
    }
    await serverModule.closeServer();
  }
});

async function main() {
  let failures = 0;
  for (const entry of tests) {
    try {
      await entry.handler();
      console.log("  ok   " + entry.name);
    } catch (error) {
      failures += 1;
      console.error("  FAIL " + entry.name);
      console.error(error && error.stack ? error.stack : String(error));
    }
  }

  console.log("");
  console.log(String(tests.length - failures) + " passed, " + String(failures) + " failed");
  if (failures > 0) {
    process.exitCode = 1;
  }
}

main();
