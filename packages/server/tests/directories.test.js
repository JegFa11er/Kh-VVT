"use strict";

/**
 * Integration tests for the Step 4.5 directory/combat-tracker state.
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

    function waitFor(predicate, timeoutMs, label) {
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
          rejectWait(new Error("Timed out waiting for WebSocket message" + (label ? ": " + label : "") + "."));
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

function delay(ms) {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms);
  });
}

// --------------------------------------------------------------- direct tests

test("directories create folders, actors, items, journals and journal pages", function () {
  const session = new EncounterSession({ id: "directories-direct" });

  const folder = session.createFolder("actors", {
    name: "Бестиарий",
    color: "#FF0000",
    sortMode: "manual",
  });
  assert.equal(folder.color, "#ff0000");
  assert.equal(folder.sortMode, "manual");

  const actor = session.createDirectoryEntry("actors", {
    name: "Гоблин",
    folderId: folder.id,
    actorType: "npc",
    level: 3,
  });
  assert.equal(actor.folderId, folder.id);
  assert.equal(actor.actorType, "npc");
  assert.equal(actor.level, 3);

  const scene = session.createDirectoryEntry("scenes", { name: "Таверна" });
  assert.equal(scene.name, "Таверна");
  assert.equal(scene.folderId, null);

  const item = session.createDirectoryEntry("items", {
    name: "Меч",
    itemType: "weapon",
  });
  assert.equal(item.itemType, "weapon");
  const updatedItem = session.updateDirectoryItem(item.id, {
    name: "Длинный меч",
    level: 2,
    traits: ["magical", "versatile-p"],
    description: "Меч ручной работы.",
    system: { rules: [{ key: "FlatModifier", selector: "damage", value: 1 }] },
  });
  assert.equal(updatedItem.name, "Длинный меч");
  assert.equal(updatedItem.level, 2);
  assert.deepEqual(updatedItem.traits, ["magical", "versatile-p"]);
  assert.equal(updatedItem.system.rules[0].value, 1);

  const journal = session.createDirectoryEntry("journals", { name: "Заметки" });
  const pageA = session.addJournalPage(journal.id, { name: "Первая" });
  const pageB = session.addJournalPage(journal.id, { name: "Вторая" });
  session.updateJournalPage(journal.id, pageA.id, { content: "<b>текст</b>" });
  session.reorderJournalPages(journal.id, [pageB.id, pageA.id]);

  const stored = session.getDirectories().journals.entries[0];
  assert.equal(stored.pages[0].id, pageB.id);
  assert.equal(stored.pages[1].content, "<b>текст</b>");

  const snapshot = session.snapshot();
  assert.ok(snapshot.directories.actors.folders.length === 1);
  assert.ok(snapshot.directories.actors.entries.length === 1);
});

test("directory reorder inserts upward before the target and moves scenes into folders", function () {
  const session = new EncounterSession({ id: "directory-reorder-upward" });
  const first = session.createDirectoryEntry("scenes", { name: "345" });
  session.createDirectoryEntry("scenes", { name: "Middle" });
  const moved = session.createDirectoryEntry("scenes", { name: "Test Hero" });

  // targetIndex is the raw index in the destination group before removal.
  session.reorderDirectory("scenes", {
    moveEntry: { entryId: moved.id, targetFolderId: null, targetIndex: 0 },
  });
  let scenes = session.getDirectories().scenes;
  assert.deepEqual(scenes.entries.map((entry) => entry.name), ["Test Hero", "345", "Middle"]);
  assert.equal(scenes.entries[0].id, moved.id);

  const folder = session.createDirectoryFolder("scenes", "Test folder");
  session.reorderDirectory("scenes", {
    moveEntry: { entryId: moved.id, targetFolderId: folder.id, targetIndex: 0 },
  });
  scenes = session.getDirectories().scenes;
  assert.equal(scenes.entries.find((entry) => entry.id === moved.id).folderId, folder.id);
  assert.deepEqual(
    scenes.entries.filter((entry) => entry.folderId === folder.id).map((entry) => entry.id),
    [moved.id],
  );
});

test("folder colors and directory ordering survive persistence round-trip", async function () {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "pf2e-directory-order-"));
  const dataFile = path.join(tempDir, "session.json");
  try {
    const session = new EncounterSession({ id: "directory-order", dataFile });
    const firstFolder = session.createDirectoryFolder("actors", "First", "#AABBCC");
    const secondFolder = session.createDirectoryFolder("actors", "Second");
    assert.equal(firstFolder.color, "#aabbcc");
    assert.equal(secondFolder.color, null);
    session.updateDirectoryFolder("actors", secondFolder.id, { color: "#123456" });
    const first = session.createDirectoryEntry("actors", { name: "One" });
    const second = session.createDirectoryEntry("actors", { name: "Two" });
    const third = session.createDirectoryEntry("actors", { name: "Three" });

    session.reorderDirectory("actors", {
      folderIds: [secondFolder.id, firstFolder.id],
      moveEntry: {
        entryId: third.id,
        targetFolderId: firstFolder.id,
        targetIndex: 0,
      },
    });
    session.reorderDirectory("actors", { entryIds: [second.id, third.id, first.id] });
    const ordered = session.getDirectories().actors;
    assert.deepEqual(ordered.folders.map((folder) => folder.id), [secondFolder.id, firstFolder.id]);
    assert.equal(ordered.folders[0].color, "#123456");
    assert.deepEqual(ordered.entries.map((entry) => entry.id), [second.id, third.id, first.id]);
    assert.equal(ordered.entries.find((entry) => entry.id === third.id).folderId, firstFolder.id);

    await session.flushPersistence();
    const restored = new EncounterSession({ id: "directory-order", dataFile });
    assert.equal((await restored.loadFromDisk()).ok, true);
    const roundTrip = restored.getDirectories().actors;
    assert.deepEqual(roundTrip.folders.map((folder) => folder.id), [secondFolder.id, firstFolder.id]);
    assert.equal(roundTrip.folders[0].color, "#123456");
    assert.deepEqual(roundTrip.entries.map((entry) => entry.id), [second.id, third.id, first.id]);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

// ------------------------------------------------------------ WebSocket tests

test("WebSocket creates all four directory kinds and broadcasts updated trees", async function () {
  await serverModule.startServer(0, "127.0.0.1");
  const address = serverModule.server.address();
  const clients = [];

  try {
    const gm = await openClient(address.port);
    clients.push(gm);
    gm.send({
      type: "join",
      payload: { sessionId: "directories-ws", memberId: "dir-gm", role: "gm" },
    });
    await gm.waitFor(function (message) {
      return message.type === "joined";
    });

    const folderUpdate = gm.waitFor(function (message) {
      return (
        message.type === "room:directories-update" &&
        message.payload.directories.scenes.folders.length === 1
      );
    });
    gm.send({
      type: "room:create-folder",
      payload: {
        kind: "scenes",
        name: "Город",
        color: "#123456",
        sortMode: "alpha",
      },
    });
    const folderPayload = await folderUpdate;
    const folder = folderPayload.payload.directories.scenes.folders[0];
    assert.equal(folder.name, "Город");

    // Every creation kind: the UI resolves `createDirectoryEntry` only through
    // the ack, so the reply must echo the requestId and carry the stored entry.
    const cases = [
      {
        kind: "scenes",
        event: "room:create-scene",
        name: "Карта мира",
        extra: {},
      },
      {
        kind: "actors",
        event: "room:create-actor",
        name: "Стражник",
        extra: { actorType: "npc", level: 5 },
      },
      {
        kind: "items",
        event: "room:create-item",
        name: "Длинный меч",
        extra: { itemType: "weapon" },
      },
      {
        kind: "journals",
        event: "room:create-journal",
        name: "Дневник кампании",
        extra: {},
      },
    ];

    for (const testCase of cases) {
      const requestId = "req-create-" + testCase.kind;
      const acknowledgement = gm.waitFor(function (message) {
        return (
          message.type === "room:directory-created" &&
          message.payload.kind === testCase.kind
        );
      });
      gm.send({
        type: testCase.event,
        payload: Object.assign({ name: testCase.name }, testCase.extra),
        requestId: requestId,
      });
      const ack = await acknowledgement;
      assert.equal(ack.requestId, requestId);
      assert.equal(ack.payload.entry.name, testCase.name);
      assert.equal(ack.payload.entry.folderId, null);
    }

    const finalUpdate = await gm.waitFor(function (message) {
      if (message.type !== "room:directories-update") {
        return false;
      }
      const directories = message.payload.directories;
      return (
        directories.scenes.entries.length === 1 &&
        directories.actors.entries.length === 1 &&
        directories.items.entries.length === 1 &&
        directories.journals.entries.length === 1
      );
    });
    const directories = finalUpdate.payload.directories;
    assert.equal(directories.actors.entries[0].name, "Стражник");
    assert.equal(directories.actors.entries[0].actorType, "npc");
    assert.equal(directories.actors.entries[0].level, 5);
    assert.equal(directories.items.entries[0].itemType, "weapon");
    assert.deepEqual(directories.journals.entries[0].pages, []);

    const secondSceneAck = gm.waitFor(
      (message) => message.type === "room:directory-created" && message.requestId === "req-second-scene",
      4000,
      "second scene acknowledgement",
    );
    gm.send({
      type: "room:create-scene",
      payload: { name: "Вторая сцена" },
      requestId: "req-second-scene",
    });
    const secondScene = (await secondSceneAck).payload.entry;
    const entryOrderUpdate = gm.waitFor(
      (message) => message.type === "room:directories-update" &&
        message.payload.directories.scenes.entries[0]?.id === secondScene.id,
      4000,
      "entry order update",
    );
    gm.send({
      type: "room:reorder-directory",
      payload: {
        kind: "scenes",
        entryIds: [secondScene.id, directories.scenes.entries[0].id],
      },
    });
    await entryOrderUpdate;

    const movedIntoFolder = gm.waitFor(
      (message) => message.type === "room:directories-update" &&
        message.payload.directories.scenes.entries.find((entry) => entry.id === secondScene.id)?.folderId === folder.id,
      4000,
      "entry moved into folder",
    );
    gm.send({
      type: "room:reorder-directory",
      payload: {
        kind: "scenes",
        moveEntry: { entryId: secondScene.id, targetFolderId: folder.id, targetIndex: 0 },
      },
    });
    await movedIntoFolder;

    const movedToRoot = gm.waitFor(
      (message) => message.type === "room:directories-update" &&
        message.payload.directories.scenes.entries.find((entry) => entry.id === secondScene.id)?.folderId === null,
      4000,
      "entry moved to root",
    );
    gm.send({
      type: "room:reorder-directory",
      payload: {
        kind: "scenes",
        moveEntry: { entryId: secondScene.id, targetFolderId: null, targetIndex: 1 },
      },
    });
    await movedToRoot;

    const secondFolderAck = gm.waitFor(
      (message) => message.type === "room:folder-created" && message.requestId === "req-second-folder",
      4000,
      "second folder acknowledgement",
    );
    gm.send({
      type: "room:create-folder",
      payload: { kind: "scenes", name: "Поля" },
      requestId: "req-second-folder",
    });
    const secondFolder = (await secondFolderAck).payload.folder;
    const folderOrderUpdate = gm.waitFor(
      (message) => message.type === "room:directories-update" &&
        message.payload.directories.scenes.folders[0]?.id === secondFolder.id,
      4000,
      "folder order update",
    );
    gm.send({
      type: "room:reorder-directory",
      payload: { kind: "scenes", folderIds: [secondFolder.id, folder.id] },
    });
    await folderOrderUpdate;

    const updatedBroadcast = gm.waitFor(function (message) {
      return message.type === "room:directories-update" &&
        message.payload.directories.items.entries[0]?.name === "Отредактированный меч";
    });
    const itemUpdateAck = gm.waitFor(function (message) {
      return message.type === "room:item-updated" && message.requestId === "req-update-item";
    });
    gm.send({
      type: "room:update-item",
      payload: {
        itemId: directories.items.entries[0].id,
        name: "Отредактированный меч",
        itemType: "weapon",
        level: 3,
        img: "icons/sword.webp",
        system: { rules: [{ key: "RollOption", option: "custom:tested", value: true }] },
        description: "Изменённое описание.",
        traits: ["magical"],
      },
      requestId: "req-update-item",
    });
    await itemUpdateAck;
    const changed = await updatedBroadcast;
    assert.equal(changed.payload.directories.items.entries[0].level, 3);
    assert.deepEqual(changed.payload.directories.items.entries[0].traits, ["magical"]);
    assert.equal(changed.payload.directories.items.entries[0].system.rules[0].key, "RollOption");

    // Folder creation uses the same request/reply contract.
    const folderAck = gm.waitFor(function (message) {
      return (
        message.type === "room:folder-created" &&
        message.requestId === "req-folder"
      );
    });
    gm.send({
      type: "room:create-folder",
      payload: { kind: "items", name: "Оружие", color: "#112233" },
      requestId: "req-folder",
    });
    const folderReply = await folderAck;
    assert.equal(folderReply.requestId, "req-folder");
    assert.equal(folderReply.payload.folder.name, "Оружие");

    // A rejected creation must answer the same requestId so the client rejects
    // the pending promise and raises its toast instead of failing silently.
    gm.send({
      type: "room:create-folder",
      payload: { kind: "spells", name: "Неверный тип" },
      requestId: "req-invalid-kind",
    });
    const failure = await gm.waitFor(function (message) {
      return message.type === "error" && message.requestId === "req-invalid-kind";
    });
    assert.match(failure.payload.message, /Unknown directory kind/);

    // Scene settings use the existing room connection and persist to a real
    // session.json round-trip. Keep this in the same server lifecycle because
    // the test WebSocketServer instance is intentionally closed only once.
    const sceneSession = serverModule.getSession("directories-ws");
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "pf2e-scene-config-"));
    const dataFile = path.join(tempDir, "session.json");
    try {
      sceneSession.dataFile = dataFile;
      const scene = directories.scenes.entries[0];
      assert.equal(scene.gridType, "square");
      assert.equal(scene.gridSize, 100);
      assert.equal(scene.gridColor, "#000000");
      assert.equal(scene.gridAlpha, 0.2);
      assert.equal(scene.width, 1920);
      assert.equal(scene.height, 1080);
      assert.equal(scene.padding, 0);
      assert.equal(scene.offsetX, 0);
      assert.equal(scene.offsetY, 0);

      const activated = gm.waitFor((message) => message.type === "room:scene-activated" && message.payload.activeSceneId === scene.id);
      gm.send({ type: "room:activate-scene", payload: { sceneId: scene.id } });
      await activated;
      const requested = {
        gridType: "hex-even", gridSize: 137, gridDistance: 10, gridUnits: "meters",
        gridLineWidth: 3, gridColor: "#12abEF", gridAlpha: 0.65,
        width: 4096, height: 2048, padding: 0.15, offsetX: -175, offsetY: 225,
        backgroundColor: "#223344",
      };
      const settingsBroadcast = gm.waitFor((message) =>
        message.type === "room:directories-update" &&
        message.payload.directories.scenes.entries[0]?.gridType === requested.gridType,
      );
      const activationBroadcast = gm.waitFor((message) =>
        message.type === "room:scene-activated" && message.payload.scene?.gridType === requested.gridType,
      );
      gm.send({ type: "room:update-scene", payload: { sceneId: scene.id, ...requested } });
      const updated = (await settingsBroadcast).payload.directories.scenes.entries[0];
      assert.equal(updated.gridSize, requested.gridSize);
      assert.equal(updated.gridColor, "#12abef");
      assert.equal(updated.gridAlpha, requested.gridAlpha);
      assert.equal(updated.width, requested.width);
      assert.equal(updated.height, requested.height);
      assert.equal(updated.padding, requested.padding);
      assert.equal(updated.offsetX, requested.offsetX);
      assert.equal(updated.offsetY, requested.offsetY);
      const activationSettings = (await activationBroadcast).payload.scene;
      assert.equal(activationSettings.gridType, "hex-even");
      assert.equal(activationSettings.gridDistance, 10);
      assert.equal(activationSettings.gridUnits, "meters");
      assert.equal(activationSettings.gridLineWidth, 3);

      const normalizedBroadcast = gm.waitFor((message) =>
        message.type === "room:directories-update" &&
        message.payload.directories.scenes.entries[0]?.gridSize === 400,
      );
      gm.send({ type: "room:update-scene", payload: {
        sceneId: scene.id, gridType: "invalid", gridSize: 9999, gridColor: "bad",
        gridAlpha: 2, width: 100, height: 20000, padding: 0.75,
        offsetX: 9000, offsetY: -9000,
      } });
      const normalized = (await normalizedBroadcast).payload.directories.scenes.entries[0];
      assert.equal(normalized.gridType, "square");
      assert.equal(normalized.gridSize, 400);
      assert.equal(normalized.gridColor, "#000000");
      assert.equal(normalized.gridAlpha, 1);
      assert.equal(normalized.width, 200);
      assert.equal(normalized.height, 16000);
      assert.equal(normalized.padding, 0.5);
      assert.equal(normalized.offsetX, 4000);
      assert.equal(normalized.offsetY, -4000);

      await sceneSession.flushPersistence();
      const persisted = JSON.parse(await fs.readFile(dataFile, "utf8"));
      const restored = new EncounterSession({ id: "directories-ws", dataFile });
      assert.equal((await restored.loadFromDisk()).ok, true);
      const roundTrip = restored.getDirectories().scenes.entries[0];
      assert.equal(roundTrip.gridType, "square");
      assert.equal(roundTrip.gridSize, 400);
      assert.equal(roundTrip.gridColor, "#000000");
      assert.equal(roundTrip.gridAlpha, 1);
      assert.equal(roundTrip.width, 200);
      assert.equal(roundTrip.height, 16000);
      assert.equal(roundTrip.padding, 0.5);
      assert.equal(roundTrip.offsetX, 4000);
      assert.equal(roundTrip.offsetY, -4000);
      assert.equal(persisted.directories.scenes.entries[0].gridUnits, "meters");
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  } finally {
    for (const client of clients) {
      client.close();
    }
    await delay(50);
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
