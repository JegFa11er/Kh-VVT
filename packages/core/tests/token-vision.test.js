/**
 * Step 8.1 — PF2e Remastered per-token line of sight and dynamic fog rules.
 *
 * Contract covered here:
 *   - strict block-any walls and closed doors stop sight rays, open doors pass;
 *   - a single terrain wall is see-through (the ray stops after the *second*
 *     terrain wall);
 *   - bright / dim / darkness illumination resolved from the scene darkness
 *     scale plus line-of-sight visible lights;
 *   - low-light vision removes the dim-light concealment, darkvision sees in
 *     full darkness, and `blinded` removes sight even in bright light.
 *
 * Runs in Node (`tests/run-node.js`).
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../src/Core/Rules/token-vision.js"),
    );
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.TestSuites = root.PF2e.TestSuites || [];
    root.PF2e.TestSuites.push({
      name: "Core/Rules — Token Vision (LOS, Senses & Fog)",
      register: factory(root.PF2e.Core.Rules.TokenVision),
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (TokenVision) {
  "use strict";

  if (!TokenVision) {
    throw new Error("Token vision tests require TokenVision.");
  }

  const ORIGIN = { x: 100, y: 100 };
  const RANGE = 300;

  function wall(type, x1, y1, x2, y2, extra) {
    return Object.assign(
      {
        id: type + "-" + x1 + "-" + y1,
        type: type,
        x1: x1,
        y1: y1,
        x2: x2,
        y2: y2,
        open: false,
        locked: false,
      },
      extra || {},
    );
  }

  /** Full-height slab that every horizontal ray of the test range crosses. */
  function slab(type, x, extra) {
    return wall(type, x, -10000, x, 10000, extra);
  }

  function actorWithSenses(senses, conditions) {
    return {
      system: {
        perception: { senses: senses || [] },
        conditions: conditions || [],
      },
    };
  }

  function observer(senses, conditions) {
    return {
      id: "observer",
      x: 0,
      y: 0,
      actor: actorWithSenses(senses, conditions),
    };
  }

  function polygonMaxX(polygon) {
    return Math.max.apply(
      null,
      polygon.map(function (point) {
        return point.x;
      }),
    );
  }

  function visibility(options) {
    return TokenVision.checkTokenVisibility(
      Object.assign(
        {
          observerToken: observer(),
          targetPoint: { x: 200, y: 0 },
          walls: [],
          lights: [],
          darknessLevel: 0,
          gridSize: 100,
        },
        options || {},
      ),
    );
  }

  return function (harness) {
    const assertEqual = harness.assertEqual;
    const assertTrue = harness.assertTrue;

    // --------------------------------------------------------------- senses
    harness.test("extractActorSenses reads array, map and blinded condition", function () {
      const dark = TokenVision.extractActorSenses(
        actorWithSenses([{ type: "darkvision" }]),
      );
      assertEqual(dark.hasDarkvision, true);
      assertEqual(dark.hasLowLightVision, true);
      assertEqual(dark.isBlinded, false);

      const lowLight = TokenVision.extractActorSenses({
        system: { traits: { senses: { "low-light-vision": true } } },
      });
      assertEqual(lowLight.hasDarkvision, false);
      assertEqual(lowLight.hasLowLightVision, true);

      const blinded = TokenVision.extractActorSenses(
        actorWithSenses([{ type: "darkvision" }], [{ slug: "blinded" }]),
      );
      assertEqual(blinded.isBlinded, true);
      assertEqual(blinded.hasDarkvision, false);
      assertEqual(blinded.sightRangeFeet, 0);

      const itemBlinded = TokenVision.extractActorSenses({
        items: [{ type: "condition", system: { slug: "blinded" } }],
      });
      assertEqual(itemBlinded.isBlinded, true);
    });

    // ------------------------------------------------------- polygon raycast
    harness.test("a normal wall blocks every sight ray (block-any)", function () {
      const polygon = TokenVision.computeVisibilityPolygon({
        origin: ORIGIN,
        walls: [slab("normal", 300)],
        maxRangePx: RANGE,
      });
      assertTrue(polygon.length >= 3, "expected a closed polygon");
      assertTrue(
        polygonMaxX(polygon) <= 300 + 1e-6,
        "wall must clip the polygon at x=300, got " + polygonMaxX(polygon),
      );
    });

    harness.test("a closed door blocks sight, an open door lets rays through", function () {
      const closed = TokenVision.computeVisibilityPolygon({
        origin: ORIGIN,
        walls: [slab("door", 300, { open: false })],
        maxRangePx: RANGE,
      });
      assertTrue(
        polygonMaxX(closed) <= 300 + 1e-6,
        "closed door must block, got " + polygonMaxX(closed),
      );

      const foundryClosed = TokenVision.computeVisibilityPolygon({
        origin: ORIGIN,
        walls: [slab("door", 300, { door: 1, ds: 0 })],
        maxRangePx: RANGE,
      });
      assertTrue(
        polygonMaxX(foundryClosed) <= 300 + 1e-6,
        "Foundry door/ds=0 must block",
      );

      const open = TokenVision.computeVisibilityPolygon({
        origin: ORIGIN,
        walls: [slab("door", 300, { open: true })],
        maxRangePx: RANGE,
      });
      assertTrue(
        polygonMaxX(open) > 350,
        "open door must not clip the polygon, got " + polygonMaxX(open),
      );

      const foundryOpen = TokenVision.computeVisibilityPolygon({
        origin: ORIGIN,
        walls: [slab("door", 300, { door: 1, ds: 1 })],
        maxRangePx: RANGE,
      });
      assertTrue(polygonMaxX(foundryOpen) > 350, "Foundry door/ds=1 must pass");
    });

    harness.test("one terrain wall is see-through, the second one blocks", function () {
      const one = TokenVision.computeVisibilityPolygon({
        origin: ORIGIN,
        walls: [slab("terrain", 300)],
        maxRangePx: RANGE,
      });
      assertTrue(
        polygonMaxX(one) > 390,
        "a single terrain wall must not clip the ray, got " + polygonMaxX(one),
      );

      const two = TokenVision.computeVisibilityPolygon({
        origin: ORIGIN,
        walls: [slab("terrain", 300), slab("terrain", 350)],
        maxRangePx: RANGE,
      });
      const maxX = polygonMaxX(two);
      assertTrue(
        maxX >= 349.999 && maxX <= 350.001,
        "the second terrain wall must stop the ray at x=350, got " + maxX,
      );
    });

    harness.test("invisible walls and sense:none walls do not block vision", function () {
      const polygon = TokenVision.computeVisibilityPolygon({
        origin: ORIGIN,
        walls: [slab("invisible", 300), slab("normal", 300, { sight: "none" })],
        maxRangePx: RANGE,
      });
      assertTrue(
        polygonMaxX(polygon) > 350,
        "invisible / sense:none walls must not clip the polygon",
      );
    });

    // ---------------------------------------------------------- line checks
    harness.test("closed walls and doors block the observer line", function () {
      const blocked = visibility({ walls: [slab("normal", 100)] });
      assertEqual(blocked.visible, false);
      assertEqual(blocked.illumination, "blocked");

      const closedDoor = visibility({ walls: [slab("door", 100)] });
      assertEqual(closedDoor.visible, false);

      const openDoor = visibility({
        walls: [slab("door", 100, { open: true })],
      });
      assertEqual(openDoor.visible, true);
      assertEqual(openDoor.illumination, "bright");
    });

    harness.test("terrain walls block only after the second intersection", function () {
      const one = visibility({ walls: [slab("terrain", 100)] });
      assertEqual(one.visible, true);

      const two = visibility({
        walls: [slab("terrain", 100), slab("terrain", 150)],
      });
      assertEqual(two.visible, false);
      assertEqual(two.illumination, "blocked");
    });

    // ---------------------------------------------------------- illumination
    harness.test("bright light is perfectly visible for ordinary sight", function () {
      const result = visibility({ darknessLevel: 0 });
      assertEqual(result.visible, true);
      assertEqual(result.concealedByDimLight, false);
      assertEqual(result.illumination, "bright");
    });

    harness.test("dim light conceals ordinary sight but not low-light vision", function () {
      const ordinary = visibility({ darknessLevel: 0.5 });
      assertEqual(ordinary.visible, true);
      assertEqual(ordinary.concealedByDimLight, true);
      assertEqual(ordinary.illumination, "dim");

      const lowLight = visibility({
        darknessLevel: 0.5,
        observerToken: observer([{ type: "low-light-vision" }]),
      });
      assertEqual(lowLight.visible, true);
      assertEqual(lowLight.concealedByDimLight, false);

      const darkvision = visibility({
        darknessLevel: 0.5,
        observerToken: observer([{ type: "darkvision" }]),
      });
      assertEqual(darkvision.concealedByDimLight, false);
    });

    harness.test("full darkness blinds ordinary sight but not darkvision", function () {
      const ordinary = visibility({ darknessLevel: 1 });
      assertEqual(ordinary.visible, false);
      assertEqual(ordinary.illumination, "darkness");

      const lowLight = visibility({
        darknessLevel: 1,
        observerToken: observer([{ type: "low-light-vision" }]),
      });
      assertEqual(lowLight.visible, false);

      const darkvision = visibility({
        darknessLevel: 1,
        observerToken: observer([{ type: "darkvision" }]),
      });
      assertEqual(darkvision.visible, true);
      assertEqual(darkvision.illumination, "darkness");
    });

    harness.test("a torch in darkness restores ordinary visibility", function () {
      const torch = { x: 200, y: 0, brightRadius: 20, dimRadius: 40 };
      const inBright = visibility({
        darknessLevel: 1,
        lights: [torch],
      });
      assertEqual(inBright.visible, true);
      assertEqual(inBright.illumination, "bright");

      const dimOnly = visibility({
        darknessLevel: 1,
        lights: [{ x: 150, y: 0, brightRadius: 0, dimRadius: 40 }],
      });
      assertEqual(dimOnly.visible, true);
      assertEqual(dimOnly.illumination, "dim");
      assertEqual(dimOnly.concealedByDimLight, true);
    });

    harness.test("a wall blocks the light radius (no leaking through walls)", function () {
      const torch = { x: 200, y: 0, brightRadius: 20, dimRadius: 40 };
      const result = visibility({
        darknessLevel: 1,
        lights: [torch],
        walls: [slab("normal", 100)],
      });
      assertEqual(result.visible, false);
      assertEqual(result.illumination, "blocked");
    });

    harness.test("hidden lights do not illuminate", function () {
      const result = visibility({
        darknessLevel: 1,
        lights: [{ x: 200, y: 0, brightRadius: 20, dimRadius: 40, hidden: true }],
      });
      assertEqual(result.visible, false);
    });

    harness.test("blinded observers see nothing even in bright light", function () {
      const result = visibility({
        darknessLevel: 0,
        observerToken: observer([{ type: "darkvision" }], [{ slug: "blinded" }]),
      });
      assertEqual(result.visible, false);
      assertEqual(result.illumination, "blinded");
    });

    harness.test("evaluatePointIllumination returns the scene scale without lights", function () {
      assertEqual(
        TokenVision.evaluatePointIllumination({
          point: { x: 0, y: 0 },
          darknessLevel: 0,
        }),
        "bright",
      );
      assertEqual(
        TokenVision.evaluatePointIllumination({
          point: { x: 0, y: 0 },
          darknessLevel: 0.5,
        }),
        "dim",
      );
      assertEqual(
        TokenVision.evaluatePointIllumination({
          point: { x: 0, y: 0 },
          darknessLevel: 1,
        }),
        "darkness",
      );
    });
  };
});
