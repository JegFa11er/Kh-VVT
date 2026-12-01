import assert from "node:assert/strict";
import test from "node:test";

import {
  DARKNESS_SIGHT_FEET,
  computeObserverVision,
  evaluateTokenVisibility,
  normalizeDarknessLevel,
  selectObserverTokens,
  sightRadiusFeet,
} from "../src/canvas/token-visibility.js";

function actor(id, options = {}) {
  return {
    id: id,
    name: id,
    ownership: options.ownership || { default: 0 },
    system: {
      perception: { senses: options.senses || [] },
      conditions: options.conditions || [],
      attributes: { hp: { value: 10, max: 10 } },
    },
  };
}

function token(id, x, y, actorData, extra = {}) {
  return Object.assign(
    {
      combatantId: id,
      x: x,
      y: y,
      actorData: actorData || null,
    },
    extra,
  );
}

function slab(type, x, extra = {}) {
  return Object.assign(
    {
      id: type + "-" + x,
      type: type,
      x1: x,
      y1: -10000,
      x2: x,
      y2: 10000,
      open: false,
    },
    extra,
  );
}

test("normalizeDarknessLevel maps the toolbar scale and numeric values", function () {
  assert.equal(normalizeDarknessLevel("light"), 0);
  assert.equal(normalizeDarknessLevel("dim"), 0.5);
  assert.equal(normalizeDarknessLevel("dark"), 1);
  assert.equal(normalizeDarknessLevel(0), 0);
  assert.equal(normalizeDarknessLevel(0.4), 0.4);
  assert.equal(normalizeDarknessLevel(2), 1);
  assert.equal(normalizeDarknessLevel(undefined), 0);
});

test("selectObserverTokens only uses tokens with Observer or Owner ownership", function () {
  const tokens = [
    token("owner", 0, 0, actor("a", { ownership: { default: 0, u1: 3 } })),
    token("observer", 100, 0, actor("b", { ownership: { default: 0, u1: 2 } })),
    token("limited", 200, 0, actor("c", { ownership: { default: 1 } })),
    token("other", 300, 0, actor("d", { ownership: { default: 0, u2: 3 } })),
  ];
  const selected = selectObserverTokens({
    tokens: tokens,
    userId: "u1",
    role: "player",
  });
  assert.deepEqual(
    selected.map((entry) => entry.combatantId),
    ["owner", "observer"],
  );

  assert.deepEqual(
    selectObserverTokens({ tokens: tokens, userId: "u2", role: "player" }).map(
      (entry) => entry.combatantId,
    ),
    ["other"],
  );
  assert.deepEqual(
    selectObserverTokens({ tokens: tokens, role: "gm" }),
    [],
  );
  assert.deepEqual(
    selectObserverTokens({
      tokens: tokens,
      role: "gm",
      selectedTokenId: "limited",
    }).map((entry) => entry.combatantId),
    ["limited"],
  );
});

test("resolveSightRadius follows PF2e senses and local light", function () {
  const normal = token("n", 100, 100, actor("n"));
  const darkvision = token(
    "d",
    100,
    100,
    actor("d", { senses: [{ type: "darkvision" }] }),
  );
  const lowLight = token(
    "l",
    100,
    100,
    actor("l", { senses: [{ type: "low-light-vision" }] }),
  );
  const blinded = token(
    "b",
    100,
    100,
    actor("b", { conditions: [{ slug: "blinded" }] }),
  );

  const dark = (tokenValue, extra = {}) =>
    computeObserverVision(
      Object.assign(
        {
          token: tokenValue,
          actor: tokenValue.actorData,
          walls: [],
          lights: [],
          darknessLevel: "dark",
          gridSize: 100,
          baseRadius: 2000,
        },
        extra,
      ),
    );

  assert.equal(dark(normal).radius, 100);
  assert.equal(sightRadiusFeet(dark(normal).radius, 100), DARKNESS_SIGHT_FEET);
  assert.equal(dark(darkvision).radius, 2000);
  assert.equal(dark(lowLight).radius, 100);
  assert.equal(dark(blinded).radius, 0);

  // A torch at the token restores full ordinary sight even in scene darkness.
  assert.equal(
    dark(normal, {
      lights: [{ x: 100, y: 100, brightRadius: 20, dimRadius: 40 }],
    }).radius,
    2000,
  );

  // Dim light never shortens the sight radius; it only conceals targets.
  assert.equal(dark(normal, { darknessLevel: "dim" }).radius, 2000);
});

test("evaluateTokenVisibility uses line of sight, doors and darkness", function () {
  const observerActor = actor("observer");
  const observer = token("observer", 100, 100, observerActor);
  const target = token("target", 300, 100, actor("target"));
  const darkvisionObserver = token(
    "observer",
    100,
    100,
    actor("observer", { senses: [{ type: "darkvision" }] }),
  );

  const evaluate = (extra = {}) =>
    evaluateTokenVisibility(
      Object.assign(
        {
          tokens: [observer, target],
          observers: [observer],
          walls: [],
          lights: [],
          darknessLevel: 0,
          gridSize: 100,
        },
        extra,
      ),
    );

  assert.equal(evaluate().visibilityByTokenId.observer.visible, true);
  assert.equal(evaluate().visibilityByTokenId.target.visible, true);

  const closed = evaluate({ walls: [slab("door", 200)] });
  assert.equal(closed.visibilityByTokenId.target.visible, false);

  const open = evaluate({ walls: [slab("door", 200, { open: true })] });
  assert.equal(open.visibilityByTokenId.target.visible, true);

  const hidden = evaluate({
    tokens: [observer, Object.assign({}, target, { hidden: true })],
  });
  assert.equal(hidden.visibilityByTokenId.target.visible, false);

  const dark = evaluate({ darknessLevel: "dark" });
  assert.equal(dark.visibilityByTokenId.target.visible, false);

  const darkvision = evaluate({
    tokens: [darkvisionObserver, target],
    observers: [darkvisionObserver],
    darknessLevel: "dark",
  });
  assert.equal(darkvision.visibilityByTokenId.target.visible, true);

  const noObserver = evaluate({ observers: [] });
  assert.equal(noObserver.visibilityByTokenId.target.visible, false);
});
