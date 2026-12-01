import assert from "node:assert/strict";
import test from "node:test";

import {
  MACRO_PRESETS,
  buildMacroApi,
  runScriptMacro,
} from "../src/ui/macro-runner.js";

function createDirectories() {
  return {
    actors: {
      folders: [],
      entries: [
        {
          id: "pc-1",
          name: "Валериос",
          actorType: "character",
          system: {
            attributes: { hp: { value: 4, max: 20, temp: 0 } },
            perception: { mod: 7 },
          },
        },
        {
          id: "pc-2",
          name: "Мерисиэль",
          actorType: "character",
          system: {
            attributes: { hp: { value: 8, max: 12, temp: 0 } },
            perception: { mod: -1 },
          },
        },
        {
          id: "npc-1",
          name: "Гоблин",
          actorType: "npc",
          system: { attributes: { hp: { value: 5, max: 8, temp: 0 } } },
        },
      ],
    },
  };
}

function createNetworkClient() {
  const chat = [];
  const updates = [];
  return {
    chat,
    updates,
    sendChatMessage(data) {
      chat.push(data);
      return Promise.resolve({ ok: true });
    },
    updateActor(actorId, data) {
      updates.push({ actorId, data });
      return Promise.resolve({ ok: true });
    },
  };
}

function createTable() {
  const tokenA = { id: "token-a", name: "A" };
  const tokenB = { id: "token-b", name: "B" };
  const darknessCalls = [];
  const refreshCalls = [];
  const tokenLayer = {
    tokens: new Map([
      ["token-a", tokenA],
      ["token-b", tokenB],
    ]),
    selectedIds: new Set(["token-a"]),
    targetsByUser: { "gm-1": ["token-b"], "player-1": [] },
  };
  const lightLayer = {
    darknessLevel: "light",
    setDarkness(level) {
      this.darknessLevel = level;
      darknessCalls.push(level);
    },
  };
  const visionLayer = {
    refresh() {
      refreshCalls.push(true);
    },
  };
  return {
    tokenA,
    tokenB,
    darknessCalls,
    refreshCalls,
    pf2eGlobal: { tokenLayer, lightLayer, visionLayer },
  };
}

test("the bundled presets expose the three documented scripts", function () {
  assert.deepEqual(
    MACRO_PRESETS.map((preset) => preset.id),
    ["heal-party", "night-light", "secret-perception"],
  );
  for (const preset of MACRO_PRESETS) {
    assert.equal(typeof preset.code, "string");
    assert.ok(preset.code.length > 0);
  }
});

test("runScriptMacro executes async user code against the table API", async function () {
  const networkClient = createNetworkClient();
  const table = createTable();
  const api = buildMacroApi({
    networkClient,
    directories: createDirectories(),
    role: "gm",
    myUserId: "gm-1",
    showToast() {},
    pf2eGlobal: table.pf2eGlobal,
  });

  assert.equal(Object.isFrozen(api), true);
  assert.equal(Object.isFrozen(api.actors), true);
  assert.equal(api.actors.list().length, 3);
  assert.equal(api.actors.get("pc-1").name, "Валериос");
  assert.equal(api.actors.get("missing"), null);

  const outcome = await runScriptMacro(
    [
      "api.chat('Привет, стол!', { visibility: 'gm' });",
      "api.roll('1d20+7', 'Восприятие', { visibility: 'blind' });",
      "await api.actors.setHp('pc-1', 999);",
      "await api.actors.setHp('pc-1', -5);",
      "await api.actors.setHp('missing', 3);",
    ].join("\n"),
    api,
  );

  assert.equal(outcome.ok, true);
  assert.deepEqual(networkClient.chat[0], {
    text: "Привет, стол!",
    visibility: "gm",
  });
  assert.deepEqual(networkClient.chat[1], {
    text: "/r 1d20+7 Восприятие",
    visibility: "blind",
  });

  // HP is clamped to [0, max]; the missing actor is skipped.
  assert.equal(networkClient.updates.length, 2);
  assert.equal(networkClient.updates[0].actorId, "pc-1");
  assert.equal(networkClient.updates[0].data.system.attributes.hp.value, 20);
  assert.equal(networkClient.updates[1].data.system.attributes.hp.value, 0);
});

test("the API exposes selection, targets, actors and scene darkness safely", async function () {
  const networkClient = createNetworkClient();
  const table = createTable();
  const api = buildMacroApi({
    networkClient,
    directories: createDirectories(),
    role: "gm",
    myUserId: "gm-1",
    showToast() {},
    pf2eGlobal: table.pf2eGlobal,
  });

  const outcome = await runScriptMacro(
    [
      "const selected = api.tokens.selected().map((t) => t.id);",
      "const targeted = api.tokens.targeted().map((t) => t.id);",
      "const all = api.tokens.all().map((t) => t.id);",
      "api.scene.setDarkness('dark');",
      "return { selected, targeted, all, darkness: api.scene.getDarkness() };",
    ].join("\n"),
    api,
  );

  assert.equal(outcome.ok, true);
  assert.deepEqual(outcome.result.selected, ["token-a"]);
  assert.deepEqual(outcome.result.targeted, ["token-b"]);
  assert.deepEqual(outcome.result.all, ["token-a", "token-b"]);
  assert.equal(outcome.result.darkness, "dark");
  assert.deepEqual(table.darknessCalls, ["dark"]);
  assert.equal(table.refreshCalls.length, 1);

  // Invalid darkness values fall back to bright light.
  api.scene.setDarkness("ultra-dark");
  assert.equal(api.scene.getDarkness(), "light");
});

test("runScriptMacro captures syntax errors without throwing", async function () {
  const outcome = await runScriptMacro("const = ;", buildMacroApi({}));
  assert.equal(outcome.ok, false);
  assert.equal(typeof outcome.error, "string");
  assert.ok(outcome.error.length > 0);
});

test("runScriptMacro captures runtime and rejected promises", async function () {
  const api = buildMacroApi({});

  const thrown = await runScriptMacro(
    "throw new Error('macro boom');",
    api,
  );
  assert.equal(thrown.ok, false);
  assert.equal(thrown.error, "macro boom");

  const rejected = await runScriptMacro(
    "await Promise.reject(new Error('async boom'));",
    api,
  );
  assert.equal(rejected.ok, false);
  assert.equal(rejected.error, "async boom");
});

test("runScriptMacro rejects empty scripts and returns the async result", async function () {
  const empty = await runScriptMacro("   ", buildMacroApi({}));
  assert.equal(empty.ok, false);
  assert.match(empty.error, /Empty macro script/);

  const result = await runScriptMacro(
    "await Promise.resolve(1); return 41 + 1;",
    buildMacroApi({}),
  );
  assert.deepEqual(result, { ok: true, result: 42 });
});

test("the API degrades gracefully without a network client", async function () {
  const api = buildMacroApi({ directories: createDirectories() });
  await api.actors.setHp("pc-1", 10);
  api.chat("no connection");
  api.roll("1d20");
  assert.equal(api.actors.list().length, 3);
  assert.equal(api.tokens.selected().length, 0);
  assert.equal(api.scene.getDarkness(), "light");
});
