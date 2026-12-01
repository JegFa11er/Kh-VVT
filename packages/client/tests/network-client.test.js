import assert from "node:assert/strict";
import test from "node:test";

import { NetworkClient } from "../src/net/network-client.js";

function createClient() {
  return new NetworkClient({
    url: "ws://127.0.0.1:1/ws",
    sessionId: "network-client-test",
    autoReconnect: false,
  });
}

/** Minimal socket double: `send()` is the only member the client uses. */
function attachFakeSocket(client) {
  const sent = [];
  client.socket = {
    readyState: WebSocket.OPEN,
    send(raw) {
      sent.push(JSON.parse(raw));
    },
  };
  return sent;
}

/** The client logs broken listeners; keep the test output readable. */
function withSilencedConsoleError(fn) {
  const original = console.error;
  console.error = function () {};
  try {
    return fn();
  } finally {
    console.error = original;
  }
}

test("emit keeps dispatching when one listener throws", function () {
  const client = createClient();
  const received = [];
  const reported = [];

  client.on("room:directories-update", function () {
    // Mirrors a broken canvas layer: it must not block the React store from
    // receiving the same broadcast.
    throw new Error("canvas layer exploded");
  });
  client.on("room:directories-update", function (payload) {
    received.push(payload);
  });
  client.on("error", function (payload) {
    reported.push(payload);
  });

  withSilencedConsoleError(function () {
    client.emit("room:directories-update", {
      directories: { actors: { entries: [] } },
    });
  });

  assert.equal(received.length, 1);
  assert.equal(reported.length, 1);
  assert.equal(reported[0].type, "room:directories-update");
  assert.match(reported[0].message, /canvas layer exploded/);
});

test("a throwing error listener does not recurse", function () {
  const client = createClient();
  let calls = 0;

  client.on("room:directories-update", function () {
    throw new Error("layer failed");
  });
  client.on("error", function () {
    calls += 1;
    throw new Error("error listener failed too");
  });

  withSilencedConsoleError(function () {
    assert.doesNotThrow(function () {
      client.emit("room:directories-update", {});
    });
  });
  assert.equal(calls, 1);
});

test("onDirectoriesUpdate unwraps the broadcast payload", function () {
  const client = createClient();
  const received = [];

  client.onDirectoriesUpdate(function (directories) {
    received.push(directories);
  });
  client.emit("room:directories-update", {
    sessionId: "room",
    directories: { actors: { folders: [], entries: [{ id: "actor-a1" }] } },
  });

  assert.equal(received.length, 1);
  assert.equal(received[0].actors.entries[0].id, "actor-a1");
});

test("createDirectoryEntry maps every kind to its WS event and awaits the ack", async function () {
  const expected = {
    scenes: "room:create-scene",
    actors: "room:create-actor",
    items: "room:create-item",
    journals: "room:create-journal",
  };

  for (const kind of Object.keys(expected)) {
    const client = createClient();
    const sent = attachFakeSocket(client);

    const promise = client.createDirectoryEntry(kind, { name: "Тест" });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].type, expected[kind]);
    assert.deepEqual(sent[0].payload, { name: "Тест" });
    assert.ok(sent[0].requestId, "creation must carry a requestId");

    const pending = client._pending.get(sent[0].requestId);
    assert.ok(pending, "creation must wait for the server acknowledgement");
    pending.resolve({ kind: kind });
    assert.deepEqual(await promise, { kind: kind });
  }
});

test("createFolder waits for the folder acknowledgement", async function () {
  const client = createClient();
  const sent = attachFakeSocket(client);

  const promise = client.createFolder("items", { name: "Оружие" });
  assert.equal(sent[0].type, "room:create-folder");
  client._pending.get(sent[0].requestId).resolve({ folder: { id: "folder-items-1" } });

  assert.deepEqual(await promise, { folder: { id: "folder-items-1" } });
});

test("directory folder updates and reorders use their dedicated WS messages", function () {
  const client = createClient();
  const sent = attachFakeSocket(client);
  const folderPatch = { name: "NPC", color: "#123456" };
  client.updateDirectoryFolder("actors", "folder-actors-1", folderPatch);
  assert.equal(sent[0].type, "room:update-folder");
  assert.deepEqual(sent[0].payload, {
    kind: "actors",
    folderId: "folder-actors-1",
    patch: folderPatch,
  });

  client.reorderDirectory("actors", {
    folderIds: ["folder-actors-2", "folder-actors-1"],
    moveEntry: { entryId: "actor-a1", targetFolderId: null, targetIndex: 0 },
  });
  assert.equal(sent[1].type, "room:reorder-directory");
  assert.deepEqual(sent[1].payload, {
    kind: "actors",
    folderIds: ["folder-actors-2", "folder-actors-1"],
    moveEntry: { entryId: "actor-a1", targetFolderId: null, targetIndex: 0 },
  });
  assert.ok(sent[1].requestId);
});

test("updateDirectoryItem sends the item patch and awaits its WS acknowledgement", async function () {
  const client = createClient();
  const sent = attachFakeSocket(client);
  const promise = client.updateDirectoryItem("item-i1", {
    name: "Меч",
    itemType: "weapon",
    level: 2,
    system: { rules: [{ key: "FlatModifier", selector: "damage", value: 1 }] },
    description: "Описание",
    traits: ["magical"],
  });
  assert.equal(sent[0].type, "room:update-item");
  assert.equal(sent[0].payload.itemId, "item-i1");
  assert.equal(sent[0].payload.itemType, "weapon");
  assert.deepEqual(sent[0].payload.traits, ["magical"]);
  client._pending.get(sent[0].requestId).resolve({ itemId: "item-i1" });
  assert.deepEqual(await promise, { itemId: "item-i1" });
});

test("updateScene forwards every scene setting in a sparse patch", function () {
  const client = createClient();
  const sent = attachFakeSocket(client);
  const patch = {
    name: "Hex map",
    gridType: "hex-odd",
    gridSize: 64,
    gridDistance: 10,
    gridUnits: "meters",
    gridLineWidth: 3,
    gridColor: "#123456",
    gridAlpha: 0.75,
    width: 2048,
    height: 1536,
    padding: 0.15,
    offsetX: -20,
    offsetY: 30,
    backgroundColor: "#223344",
    img: "/uploads/map.png",
  };

  client.updateScene("scene-s1", patch);
  assert.equal(sent[0].type, "room:update-scene");
  assert.deepEqual(sent[0].payload, { sceneId: "scene-s1", ...patch });
});

test("an unknown directory kind is rejected without touching the socket", async function () {
  const client = createClient();
  const sent = attachFakeSocket(client);

  await assert.rejects(
    client.createDirectoryEntry("spells", { name: "Огонь" }),
    /Unknown directory kind/,
  );
  assert.equal(sent.length, 0);
});

test("a creation without an open socket is rejected, not left pending", async function () {
  const client = createClient();
  await assert.rejects(
    client.createDirectoryEntry("actors", { name: "Гоблин" }),
    /not connected/,
  );
});

test("a closed socket rejects pending creations so the UI can toast", async function () {
  const client = createClient();
  attachFakeSocket(client);

  const promise = client.createDirectoryEntry("journals", { name: "Дневник" });
  client._rejectPending(new Error("connection closed"));
  await assert.rejects(promise, /connection closed/);
  assert.equal(client._pending.size, 0);
});
