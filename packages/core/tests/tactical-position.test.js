/**
 * Step 7.3 — PF2e Remastered tactical position: Flanking and Cover.
 *
 * Pure geometry + the attack-resolution stacking contract:
 *   - opposite sides and opposite corners flank 1x1 and Large (2x2) targets;
 *   - reach, incapacitation and same-side allies suppress flanking;
 *   - an intervening able creature grants Lesser Cover (+1);
 *   - a wall or closed door grants Standard Cover (+2), an open door does not;
 *   - cover (+2 circumstance) never stacks with Shield Raised (+2), while the
 *     Flanking Off-Guard penalty (-2 circumstance) still applies independently.
 *
 * Runs in Node (`tests/run-node.js`).
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../src/Core/Rules/tactical-position.js"),
      require("../src/Core/Rules/attack-resolution.js"),
    );
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.TestSuites = root.PF2e.TestSuites || [];
    root.PF2e.TestSuites.push({
      name: "Core/Rules — Tactical Position (Flanking & Cover)",
      register: factory(
        root.PF2e.Core.Rules.TacticalPosition,
        root.PF2e.Core.Rules.AttackResolution,
      ),
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (
  TacticalPosition,
  AttackResolution,
) {
  "use strict";

  if (!TacticalPosition || !AttackResolution) {
    throw new Error(
      "Tactical position tests require TacticalPosition and AttackResolution.",
    );
  }

  function conditions(slugs) {
    return (slugs || []).map(function (slug) {
      return { slug: slug };
    });
  }

  function token(id, gridX, gridY, overrides) {
    const opts = overrides || {};
    return Object.assign(
      {
        id: id,
        gridX: gridX,
        gridY: gridY,
        size: "med",
        disposition: 1,
        actor: {
          system: {
            attributes: {
              hp: { value: 20 },
              reach: { value: 5 },
            },
            traits: { size: { value: "medium" } },
            conditions: conditions(opts.conditions),
          },
        },
      },
      opts.token || {},
    );
  }

  function flank(attacker, target, allies) {
    return TacticalPosition.evaluateFlanking({
      attackerToken: attacker,
      targetToken: target,
      allTokens: [attacker, target].concat(allies || []),
      gridSize: 100,
    });
  }

  function cover(attacker, target, roster, walls) {
    return TacticalPosition.calculateCover({
      attackerToken: attacker,
      targetToken: target,
      allTokens: [attacker, target].concat(roster || []),
      walls: walls || [],
      gridSize: 100,
    });
  }

  return function registerTacticalPositionTests(t) {
    // ------------------------------------------------------------ flanking

    t.test("1x1 creatures on opposite sides flank the target", function () {
      const target = token("target", 5, 5, { token: { disposition: -1 } });
      const attacker = token("attacker", 6, 5);
      const ally = token("ally", 4, 5);

      const result = flank(attacker, target, [ally]);
      t.assertEqual(result.isFlanked, true);
      t.assertDeepEqual(result.flankingAllyIds, ["ally"]);
    });

    t.test("Large (2x2) targets are flanked across opposite sides", function () {
      const target = token("target", 5, 5, {
        token: { size: "large", disposition: -1 },
      });
      const attacker = token("attacker", 7, 5);
      const ally = token("ally", 4, 5);

      t.assertEqual(flank(attacker, target, [ally]).isFlanked, true);
    });

    t.test("1x1 creatures on opposite corners flank the target", function () {
      const target = token("target", 5, 5, { token: { disposition: -1 } });
      const attacker = token("attacker", 4, 4);
      const ally = token("ally", 6, 6);

      t.assertEqual(flank(attacker, target, [ally]).isFlanked, true);
    });

    t.test("Large (2x2) targets are flanked across opposite corners", function () {
      const target = token("target", 5, 5, {
        token: { size: "large", disposition: -1 },
      });
      const attacker = token("attacker", 4, 4);
      const ally = token("ally", 7, 7);

      t.assertEqual(flank(attacker, target, [ally]).isFlanked, true);
    });

    t.test("an ally outside its reach does not flank", function () {
      const target = token("target", 5, 5, { token: { disposition: -1 } });
      const attacker = token("attacker", 6, 5);
      const ally = token("ally", 2, 5);

      const result = flank(attacker, target, [ally]);
      t.assertEqual(result.isFlanked, false);
      t.assertDeepEqual(result.flankingAllyIds, []);
    });

    t.test("an unconscious or defeated ally does not flank", function () {
      const target = token("target", 5, 5, { token: { disposition: -1 } });
      const attacker = token("attacker", 6, 5);
      const unconscious = token("unconscious", 4, 5);
      // Character-sheet contract: conditions are `{ id, value, label, value2 }`.
      unconscious.actor.system.conditions = [
        { id: "condition-1", value: "unconscious", label: "Unconscious", value2: 0 },
      ];
      const dead = token("dead", 4, 5);
      dead.actor.system.attributes.hp.value = 0;

      t.assertEqual(flank(attacker, target, [unconscious]).isFlanked, false);
      t.assertEqual(flank(attacker, target, [dead]).isFlanked, false);
    });

    t.test("an ally that is not on the opposite side does not flank", function () {
      const target = token("target", 5, 5, { token: { disposition: -1 } });
      const attacker = token("attacker", 6, 5);
      const ally = token("ally", 5, 4);

      t.assertEqual(flank(attacker, target, [ally]).isFlanked, false);
    });

    // --------------------------------------------------------------- cover

    t.test("an intervening able creature grants Lesser Cover (+1)", function () {
      const attacker = token("attacker", 0, 0);
      const target = token("target", 3, 0, { token: { disposition: -1 } });
      const blocker = token("blocker", 1, 0);

      const result = cover(attacker, target, [blocker]);
      t.assertEqual(result.level, "lesser");
      t.assertEqual(result.acBonus, 1);
      t.assertEqual(result.source, "creature");
    });

    t.test("a Prone creature does not grant cover", function () {
      const attacker = token("attacker", 0, 0);
      const target = token("target", 3, 0, { token: { disposition: -1 } });
      const prone = token("prone", 1, 0);
      prone.actor.system.conditions = [
        { id: "condition-1", value: "prone", label: "Prone", value2: 0 },
      ];

      const result = cover(attacker, target, [prone]);
      t.assertEqual(result.level, "none");
      t.assertEqual(result.acBonus, 0);
    });

    t.test("crossing a wall grants Standard Cover (+2)", function () {
      const attacker = token("attacker", 0, 0);
      const target = token("target", 2, 0, { token: { disposition: -1 } });
      const walls = [{ x1: 150, y1: 0, x2: 150, y2: 100 }];

      const result = cover(attacker, target, [], walls);
      t.assertEqual(result.level, "standard");
      t.assertEqual(result.acBonus, 2);
      t.assertEqual(result.source, "wall");
    });

    t.test("a closed door blocks like a wall", function () {
      const attacker = token("attacker", 0, 0);
      const target = token("target", 2, 0, { token: { disposition: -1 } });

      const foundryClosed = [
        { door: 1, ds: 0, x1: 150, y1: 0, x2: 150, y2: 100 },
      ];
      const clientClosed = [
        { type: "door", open: false, x1: 150, y1: 0, x2: 150, y2: 100 },
      ];

      t.assertEqual(cover(attacker, target, [], foundryClosed).acBonus, 2);
      t.assertEqual(cover(attacker, target, [], clientClosed).acBonus, 2);
    });

    t.test("an open door lets the ray through and grants no cover", function () {
      const attacker = token("attacker", 0, 0);
      const target = token("target", 2, 0, { token: { disposition: -1 } });

      const foundryOpen = [
        { door: 1, ds: 1, x1: 150, y1: 0, x2: 150, y2: 100 },
      ];
      const clientOpen = [
        { type: "door", open: true, x1: 150, y1: 0, x2: 150, y2: 100 },
      ];

      t.assertEqual(cover(attacker, target, [], foundryOpen).level, "none");
      t.assertEqual(cover(attacker, target, [], clientOpen).level, "none");
    });

    t.test("touching a wall corner counts as blocked (block-any)", function () {
      const attacker = token("attacker", 0, 0);
      const target = token("target", 2, 1, { token: { disposition: -1 } });
      // The ray from (0.5, 0.5) to (2.5, 1.5) touches only the top endpoint
      // of this wall at (1.5, 1.0). Strict block-any must still grant cover.
      const walls = [{ x1: 150, y1: 100, x2: 150, y2: 250 }];

      const result = cover(attacker, target, [], walls);
      t.assertEqual(result.acBonus, 2);
      t.assertEqual(result.level, "standard");
    });

    // --------------------------------- tactical stacking in attack resolution

    t.test("no tactical context leaves AC and audit fields untouched", function () {
      const result = AttackResolution.resolveAttackAgainstTarget({
        d20: 10,
        total: 20,
        flatCheckRoll: 10,
        targetActor: { id: "target", name: "Guard", ac: 18, conditions: [] },
      });

      t.assertEqual(result.effectiveAc, 18);
      t.assertEqual(result.flanking, false);
      t.assertDeepEqual(result.cover, { level: "none", bonus: 0 });
    });

    t.test("Standard Cover does not stack with Shield Raised (+2)", function () {
      const result = AttackResolution.resolveAttackAgainstTarget({
        d20: 10,
        total: 20,
        flatCheckRoll: 10,
        targetActor: {
          id: "target",
          name: "Guard",
          ac: 18,
          conditions: [{ value: "shield-raised" }],
        },
        tactical: { isFlanked: false, coverBonus: 2, coverLevel: "standard" },
      });

      t.assertEqual(result.effectiveAc, 20);
      t.assertEqual(result.acBreakdown.bonusTotal, 2);
      t.assertEqual(result.flanking, false);
      t.assertDeepEqual(result.cover, { level: "standard", bonus: 2 });
    });

    t.test("Flanking (-2) and Standard Cover (+2) apply independently", function () {
      const result = AttackResolution.resolveAttackAgainstTarget({
        d20: 10,
        total: 18,
        flatCheckRoll: 10,
        targetActor: {
          id: "target",
          name: "Guard",
          ac: 18,
          conditions: [{ value: "shield-raised" }],
        },
        tactical: { isFlanked: true, coverBonus: 2, coverLevel: "standard" },
      });

      t.assertEqual(result.effectiveAc, 18);
      t.assertEqual(result.acBreakdown.bonusTotal, 2);
      t.assertEqual(result.acBreakdown.penaltyTotal, -2);
      t.assertEqual(result.offGuard, true);
      t.assertEqual(result.flanking, true);
      t.assertDeepEqual(result.cover, { level: "standard", bonus: 2 });
    });

    t.test("Greater Cover (+4) wins over Shield Raised and still nets with flanking", function () {
      const result = AttackResolution.resolveAttackAgainstTarget({
        d20: 10,
        total: 20,
        flatCheckRoll: 10,
        targetActor: {
          id: "target",
          name: "Guard",
          ac: 18,
          conditions: [{ value: "shield-raised" }],
        },
        tactical: { isFlanked: true, coverBonus: 4, coverLevel: "greater" },
      });

      t.assertEqual(result.effectiveAc, 20);
      t.assertEqual(result.acBreakdown.bonusTotal, 4);
      t.assertEqual(result.acBreakdown.penaltyTotal, -2);
      t.assertDeepEqual(result.cover, { level: "greater", bonus: 4 });
    });
  };
});
