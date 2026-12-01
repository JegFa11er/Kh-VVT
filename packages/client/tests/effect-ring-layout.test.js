import test from "node:test";
import assert from "node:assert/strict";

import { computeEffectRingPositions } from "../src/canvas/effect-ring-layout.js";

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

test("first effect icon starts at the upper-left corner (-135 degrees)", function () {
  const positions = computeEffectRingPositions({
    count: 8,
    tokenRadius: 42,
    iconSize: 20,
    gap: 3,
  });

  assert.equal(positions.length, 8);
  const first = positions[0];
  assert.ok(first.x < 0, "first icon must be left of the token centre");
  assert.ok(first.y < 0, "first icon must be above the token centre");
  assert.ok(
    Math.abs(first.angle + (3 * Math.PI) / 4) < 1e-9,
    "first angle must be exactly -135 degrees",
  );
});

test("adjacent icons in one ring never overlap", function () {
  const iconSize = 20;
  const gap = 3;
  const positions = computeEffectRingPositions({
    count: 8,
    tokenRadius: 42,
    iconSize: iconSize,
    gap: gap,
  });

  const firstRing = positions.filter((position) => position.ring === 0);
  assert.equal(firstRing.length, 8);
  for (let index = 0; index < firstRing.length; index += 1) {
    const next = firstRing[(index + 1) % firstRing.length];
    const spacing = distance(firstRing[index], next);
    assert.ok(
      spacing >= iconSize + gap - 1e-9,
      "icon " + index + " spacing " + spacing + " is smaller than the step",
    );
  }
});

test("overflow rings expand outward instead of entering the token", function () {
  const iconSize = 20;
  const tokenRadius = 42;
  const positions = computeEffectRingPositions({
    count: 20,
    tokenRadius: tokenRadius,
    iconSize: iconSize,
    gap: 3,
  });

  assert.equal(positions.length, 20);
  const firstRing = positions.filter((position) => position.ring === 0);
  const secondRing = positions.filter((position) => position.ring === 1);
  assert.ok(firstRing.length > 0);
  assert.ok(secondRing.length > 0, "20 icons must overflow into a second ring");

  const firstRadius = firstRing[0].radius;
  const secondRadius = secondRing[0].radius;
  assert.ok(
    secondRadius > firstRadius,
    "the second ring must be wider than the first one",
  );
  assert.ok(
    secondRadius - iconSize / 2 > tokenRadius,
    "the second ring must not reach inside the token",
  );
});
