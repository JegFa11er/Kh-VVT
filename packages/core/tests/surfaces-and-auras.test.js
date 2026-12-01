/**
 * Step 7.4 — PF2e Remastered live surfaces and the RuleElement `Aura` engine.
 *
 * Contract covered here:
 *   - 5-10-5 diagonal movement costs and `difficult` (+5 ft) / `greater`
 *     (+10 ft) terrain surcharges;
 *   - flying tokens (elevation > 0) ignore every ground surface;
 *   - multi-cell token footprints overlap surfaces by their whole box;
 *   - hazardous terrain fires once per entered cell, carrying the surface's
 *     damage formula/type;
 *   - aura membership honours edge distance, `allies` / `enemies` disposition
 *     and `includesSelf`, and dead sources project no aura;
 *   - aura-provided FlatModifier rules feed `prepareActorData` through the
 *     centralised typed-stacking pipeline (two `status` bonuses do not stack).
 *
 * Runs in Node (`tests/run-node.js`).
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../src/Core/Rules/surfaces-and-auras.js"),
      require("../src/actor/prepare-data.js"),
    );
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.TestSuites = root.PF2e.TestSuites || [];
    root.PF2e.TestSuites.push({
      name: "Core/Rules — Surfaces & Auras",
      register: factory(
        root.PF2e.Core.Rules.SurfacesAndAuras,
        root.PF2e.Actor.PrepareData,
      ),
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (
  SurfacesAndAuras,
  PrepareData,
) {
  "use strict";

  if (!SurfacesAndAuras || !PrepareData) {
    throw new Error(
      "Surfaces & auras tests require SurfacesAndAuras and PrepareData.",
    );
  }

  function surface(id, gridX, gridY, type, overrides) {
    return Object.assign(
      {
        id: id,
        type: type,
        gridX: gridX,
        gridY: gridY,
        width: 1,
        height: 1,
        damageFormula: "1d6",
        damageType: "fire",
      },
      overrides || {},
    );
  }

  function step(gridX, gridY) {
    return { gridX: gridX, gridY: gridY };
  }

  function auraItem(effects, radius) {
    return {
      id: "aura-source",
      name: "Bless",
      type: "effect",
      system: {
        rules: [
          {
            key: "Aura",
            slug: "bless",
            radius: radius === undefined ? 15 : radius,
            effects: effects,
          },
        ],
      },
    };
  }

  function actorWithAura(effects, radius, hpValue) {
    return {
      id: "actor-source",
      name: "Cleric",
      system: {
        attributes: { hp: { value: hpValue === undefined ? 20 : hpValue, max: 20 } },
        traits: { size: { value: "medium" } },
      },
      items: [auraItem(effects, radius)],
    };
  }

  function token(id, gridX, gridY, disposition, actor, overrides) {
    return Object.assign(
      {
        id: id,
        gridX: gridX,
        gridY: gridY,
        size: "med",
        disposition: disposition,
        actor: actor || null,
      },
      overrides || {},
    );
  }

  return function register(t) {
    // ------------------------------------------------------ movement costs
    t.test("Straight movement costs 5 ft per cell and no terrain surcharge", function () {
      const result = SurfacesAndAuras.evaluateMovementPath({
        steps: [step(0, 0), step(1, 0), step(2, 0)],
      });
      t.assertEqual(result.totalCostFeet, 10);
      t.assertEqual(result.baseCostFeet, 10);
      t.assertEqual(result.terrainExtraFeet, 0);
      t.assertEqual(result.hazardTriggers.length, 0);
    });

    t.test("Diagonal movement follows 5-10-5", function () {
      const result = SurfacesAndAuras.evaluateMovementPath({
        steps: [step(0, 0), step(1, 1), step(2, 2), step(3, 3)],
      });
      t.assertEqual(result.baseCostFeet, 20);
      t.assertEqual(result.diagonalCount, 3);
    });

    t.test("initialDiagonalCount carries parity across separate segments", function () {
      const result = SurfacesAndAuras.evaluateMovementPath({
        steps: [step(0, 0), step(1, 1)],
        initialDiagonalCount: 1,
      });
      // The second diagonal of the turn costs 10 ft, not 5.
      t.assertEqual(result.baseCostFeet, 10);
      t.assertEqual(result.diagonalCount, 2);
    });

    t.test("Difficult terrain adds 5 ft per entered cell", function () {
      const result = SurfacesAndAuras.evaluateMovementPath({
        steps: [step(0, 0), step(1, 0), step(2, 0)],
        surfaces: [surface("difficult-1", 1, 0, "difficult")],
      });
      t.assertEqual(result.baseCostFeet, 10);
      t.assertEqual(result.terrainExtraFeet, 5);
      t.assertEqual(result.totalCostFeet, 15);
      t.assertEqual(result.hazardTriggers.length, 0);
    });

    t.test("Greater difficult terrain adds 10 ft per entered cell", function () {
      const result = SurfacesAndAuras.evaluateMovementPath({
        steps: [step(0, 0), step(1, 0)],
        surfaces: [surface("greater-1", 1, 0, "greater")],
      });
      t.assertEqual(result.terrainExtraFeet, 10);
      t.assertEqual(result.totalCostFeet, 15);
    });

    t.test("Overlapping difficult + greater keeps only the greater surcharge", function () {
      const result = SurfacesAndAuras.evaluateMovementPath({
        steps: [step(0, 0), step(1, 0)],
        surfaces: [
          surface("difficult-1", 1, 0, "difficult"),
          surface("greater-1", 1, 0, "greater"),
        ],
      });
      t.assertEqual(result.terrainExtraFeet, 10);
      t.assertEqual(result.totalCostFeet, 15);
    });

    t.test("A flying token (elevation > 0) ignores every ground surface", function () {
      const result = SurfacesAndAuras.evaluateMovementPath({
        steps: [step(0, 0), step(1, 0), step(1, 1)],
        surfaces: [
          surface("greater-1", 1, 0, "greater"),
          surface("hazard-1", 1, 1, "hazardous"),
        ],
        elevation: 10,
      });
      t.assertEqual(result.terrainExtraFeet, 0);
      t.assertEqual(result.hazardTriggers.length, 0);
      t.assertEqual(result.totalCostFeet, result.baseCostFeet);
    });

    t.test("A 2x2 token overlaps a surface under any of its four cells", function () {
      const extra = SurfacesAndAuras.getSurfacesUnderToken({
        token: { gridX: 1, gridY: 1, widthSquares: 2, size: "lg" },
        surfaces: [surface("difficult-1", 2, 2, "difficult")],
      });
      t.assertEqual(extra.terrainType, "difficult");
      t.assertEqual(extra.extraMoveCost, 5);

      const miss = SurfacesAndAuras.getSurfacesUnderToken({
        token: { gridX: 1, gridY: 1, widthSquares: 2, size: "lg" },
        surfaces: [surface("difficult-2", 3, 3, "difficult")],
      });
      t.assertEqual(miss.extraMoveCost, 0);
    });

    t.test("A 1x1 token is not affected by a diagonal-only surface", function () {
      const result = SurfacesAndAuras.getSurfacesUnderToken({
        token: { gridX: 1, gridY: 1, size: "med" },
        surfaces: [surface("difficult-1", 2, 2, "difficult")],
      });
      t.assertEqual(result.extraMoveCost, 0);
    });

    t.test("Hazardous terrain fires once per entered cell with formula/type", function () {
      const result = SurfacesAndAuras.evaluateMovementPath({
        steps: [step(0, 0), step(1, 0), step(1, 1)],
        surfaces: [
          surface("hazard-a", 1, 0, "hazardous", {
            damageFormula: "2d6",
            damageType: "cold",
          }),
          surface("hazard-b", 1, 1, "hazardous", {
            damageFormula: "1d8",
            damageType: "acid",
          }),
        ],
      });
      t.assertEqual(result.hazardTriggers.length, 2);
      t.assertEqual(result.hazardTriggers[0].surfaceId, "hazard-a");
      t.assertEqual(result.hazardTriggers[0].damageFormula, "2d6");
      t.assertEqual(result.hazardTriggers[0].damageType, "cold");
      t.assertEqual(result.hazardTriggers[0].stepIndex, 1);
      t.assertEqual(result.hazardTriggers[1].surfaceId, "hazard-b");
      t.assertEqual(result.hazardTriggers[1].stepIndex, 2);
    });

    t.test("Hazardous terrain does not add a movement surcharge", function () {
      const result = SurfacesAndAuras.evaluateMovementPath({
        steps: [step(0, 0), step(1, 0)],
        surfaces: [surface("hazard-a", 1, 0, "hazardous")],
      });
      t.assertEqual(result.terrainExtraFeet, 0);
      t.assertEqual(result.totalCostFeet, 5);
    });

    // -------------------------------------------------------------- auras
    t.test("Ally aura includes the source when includesSelf is true", function () {
      const source = actorWithAura([
        {
          affects: "allies",
          includesSelf: true,
          label: "Bless",
          rules: [{ key: "FlatModifier", selector: "ac", type: "status", value: 1 }],
        },
      ]);
      const result = SurfacesAndAuras.evaluateSceneAuras({
        tokens: [
          token("source", 0, 0, 1, source),
          token("ally", 2, 0, 1, null),
          token("enemy", 0, 2, -1, null),
        ],
      });
      t.assertEqual(result.membershipsByTokenId.source.length, 1);
      t.assertEqual(result.membershipsByTokenId.ally.length, 1);
      t.assertEqual(result.membershipsByTokenId.enemy.length, 0);
      t.assertEqual(result.activeAuras[0].affectedTokenIds.length, 2);
    });

    t.test("includesSelf=false excludes only the source token", function () {
      const source = actorWithAura([
        {
          affects: "allies",
          includesSelf: false,
          label: "Aura of Courage",
          rules: [{ key: "FlatModifier", selector: "saving-throw", type: "status", value: 1 }],
        },
      ]);
      const result = SurfacesAndAuras.evaluateSceneAuras({
        tokens: [
          token("source", 0, 0, 1, source),
          token("ally", 2, 0, 1, null),
        ],
      });
      t.assertEqual(result.membershipsByTokenId.source.length, 0);
      t.assertEqual(result.membershipsByTokenId.ally.length, 1);
    });

    t.test("Enemy aura hits enemies and ignores allies", function () {
      const source = actorWithAura([
        {
          affects: "enemies",
          includesSelf: false,
          label: "Frightful Presence",
          rules: [{ key: "FlatModifier", selector: "ac", type: "status", value: -1 }],
        },
      ]);
      const result = SurfacesAndAuras.evaluateSceneAuras({
        tokens: [
          token("source", 0, 0, -1, source),
          token("enemy", 2, 0, 1, null),
          token("ally", 0, 2, -1, null),
        ],
      });
      t.assertEqual(result.membershipsByTokenId.enemy.length, 1);
      t.assertEqual(result.membershipsByTokenId.ally.length, 0);
      t.assertEqual(result.membershipsByTokenId.source.length, 0);
    });

    t.test("Aura distance is measured from the source footprint edge", function () {
      const source = actorWithAura([{ affects: "allies", includesSelf: true }], 15);
      const result = SurfacesAndAuras.evaluateSceneAuras({
        tokens: [
          token("source", 0, 0, 1, source),
          token("edge", 2, 0, 1, null),
          token("boundary", 4, 0, 1, null),
          token("outside", 5, 0, 1, null),
        ],
      });
      t.assertEqual(result.membershipsByTokenId.edge.length, 1);
      // Four cells of centre distance = 15 ft edge-to-edge, exactly the radius.
      t.assertEqual(result.membershipsByTokenId.boundary.length, 1);
      t.assertEqual(result.membershipsByTokenId.outside.length, 0);
    });

    t.test("A dead source projects no aura", function () {
      const source = actorWithAura([{ affects: "allies", includesSelf: true }], 15, 0);
      const result = SurfacesAndAuras.evaluateSceneAuras({
        tokens: [
          token("source", 0, 0, 1, source),
          token("ally", 1, 0, 1, null),
        ],
      });
      t.assertEqual(result.activeAuras.length, 0);
      t.assertEqual(result.membershipsByTokenId.ally.length, 0);
    });

    // ------------------------------------------- aura rules in prepare-data
    t.test("Aura FlatModifiers feed prepared AC and do not stack by status type", function () {
      const system = PrepareData.createDefaultCharacterSystem();
      const actor = {
        name: "Cleric",
        system: system,
        items: [auraItem([{ affects: "allies", includesSelf: true }])],
      };
      const baseline = PrepareData.prepareActorData(actor);
      const activeAuras = [
        {
          sourceTokenId: "source",
          sourceName: "Bard",
          auraSlug: "bless",
          label: "Bless",
          affects: "allies",
          rules: [{ key: "FlatModifier", selector: "ac", type: "status", value: 1 }],
        },
        {
          sourceTokenId: "source-2",
          sourceName: "Second Bard",
          auraSlug: "bless-2",
          label: "Bless",
          affects: "allies",
          rules: [{ key: "FlatModifier", selector: "ac", type: "status", value: 1 }],
        },
      ];
      const enhanced = PrepareData.prepareActorData(actor, {
        activeAuras: activeAuras,
      });
      const delta =
        enhanced.system.derived.armorClass.value -
        baseline.system.derived.armorClass.value;
      t.assertEqual(delta, 1);
    });
  };
});
