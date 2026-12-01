/**
 * Phase 10.3 — End-of-turn cycle, degree adjustments and Fortune/Misfortune.
 *
 * Contract covered here:
 *   - Frightened decays by 1 at the end of the actor's turn and is removed at 0;
 *   - Persistent Damage rolls through IWR and then a DC 15 flat check;
 *   - immunity still auto-removes the persistent condition;
 *   - AdjustDegreeOfSuccess upgrades/downgrades a save degree;
 *   - Fortune + Misfortune cancel each other to a single normal d20.
 *
 * Runs in Node (`tests/run-node.js`).
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../src/Core/Rules/end-of-turn-and-rolls.js"),
      require("../src/Core/Rules/damage-application.js"),
    );
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.TestSuites = root.PF2e.TestSuites || [];
    root.PF2e.TestSuites.push({
      name: "Core/Rules — End of Turn, Degree Adjustments & RollTwice",
      register: factory(
        root.PF2EEndOfTurnAndRolls,
        root.PF2e.Core.Rules.DamageApplication,
      ),
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (
  EndOfTurnAndRolls,
  DamageApplication,
) {
  "use strict";

  if (!EndOfTurnAndRolls || !DamageApplication) {
    throw new Error(
      "End-of-turn tests require the EndOfTurnAndRolls and DamageApplication modules.",
    );
  }

  function attackActor(items) {
    return {
      name: "Target",
      system: { conditions: [], attributes: {} },
      items: Array.isArray(items) ? items : [],
    };
  }

  return function register(harness) {
    const test = harness.test;
    const assertEqual = harness.assertEqual;
    const assertDeepEqual = harness.assertDeepEqual;
    const assertTrue = harness.assertTrue;

    test("Frightened 2 decays to 1, then Frightened 1 is removed", function () {
      const actor = {
        system: {
          conditions: [{ id: "cond-fear", value: "frightened", value2: 2 }],
          attributes: {},
        },
      };

      const first = EndOfTurnAndRolls.resolveEndOfTurnEffects({
        actor: actor,
        rollFormulaFn: function () {
          return 0;
        },
        rollD20Fn: function () {
          return 1;
        },
        calculateDamageFn: DamageApplication.calculateDamageWithIWR,
      });

      assertTrue(first.changed, "the first tick changes the actor");
      assertDeepEqual(first.frightenedChange, {
        previous: 2,
        next: 1,
        removed: false,
      });
      assertEqual(first.updatedConditions.length, 1);
      assertEqual(first.updatedConditions[0].value2, 1);

      const second = EndOfTurnAndRolls.resolveEndOfTurnEffects({
        actor: { system: { conditions: first.updatedConditions, attributes: {} } },
      });

      assertDeepEqual(second.frightenedChange, {
        previous: 1,
        next: 0,
        removed: true,
      });
      assertEqual(second.updatedConditions.length, 0, "Frightened is removed at 0");
    });

    test("Persistent Damage applies resistance before the DC 15 flat check (failure keeps it)", function () {
      const actor = {
        system: {
          conditions: [
            {
              id: "persistent-fire",
              value: "persistent-damage",
              formula: "1d6 fire",
            },
          ],
          attributes: {
            resistances: [{ type: "fire", value: 2 }],
          },
        },
      };

      const result = EndOfTurnAndRolls.resolveEndOfTurnEffects({
        actor: actor,
        rollFormulaFn: function () {
          return 4;
        },
        rollD20Fn: function () {
          return 9;
        },
        calculateDamageFn: DamageApplication.calculateDamageWithIWR,
      });

      assertTrue(result.changed);
      assertEqual(result.totalDamage, 2, "4 fire damage - 2 resistance");
      assertEqual(result.persistentResults.length, 1);
      assertEqual(result.persistentResults[0].rawDamage, 4);
      assertEqual(result.persistentResults[0].finalDamage, 2);
      assertEqual(result.persistentResults[0].resistanceApplied, 2);
      assertEqual(result.persistentResults[0].flatRoll, 9);
      assertEqual(result.persistentResults[0].recovered, false);
      assertEqual(result.updatedConditions.length, 1, "the condition stays active");
    });

    test("Persistent Damage is removed when the flat check reaches DC 15", function () {
      const actor = {
        system: {
          conditions: [
            {
              id: "persistent-fire",
              value: "persistent-damage",
              formula: "1d6 fire",
            },
          ],
          attributes: {
            resistances: [{ type: "fire", value: 2 }],
          },
        },
      };

      const result = EndOfTurnAndRolls.resolveEndOfTurnEffects({
        actor: actor,
        rollFormulaFn: function () {
          return 4;
        },
        rollD20Fn: function () {
          return 15;
        },
        calculateDamageFn: DamageApplication.calculateDamageWithIWR,
      });

      assertEqual(result.persistentResults[0].flatRoll, 15);
      assertEqual(result.persistentResults[0].recovered, true);
      assertEqual(result.updatedConditions.length, 0);
    });

    test("Immunity deals 0 damage and auto-removes Persistent Damage", function () {
      const actor = {
        system: {
          conditions: [
            {
              id: "persistent-fire",
              value: "persistent-damage",
              formula: "1d6 fire",
            },
          ],
          attributes: {
            immunities: [{ type: "fire", value: 0 }],
          },
        },
      };

      const result = EndOfTurnAndRolls.resolveEndOfTurnEffects({
        actor: actor,
        rollFormulaFn: function () {
          return 6;
        },
        rollD20Fn: function () {
          return 1;
        },
        calculateDamageFn: DamageApplication.calculateDamageWithIWR,
      });

      assertEqual(result.totalDamage, 0);
      assertEqual(result.persistentResults[0].immune, true);
      assertEqual(result.persistentResults[0].finalDamage, 0);
      assertEqual(result.persistentResults[0].recovered, true);
      assertEqual(result.updatedConditions.length, 0);
    });

    test("Evasion upgrades a Reflex success to a critical success", function () {
      const actor = attackActor([
        {
          name: "Evasion",
          system: {
            rules: [
              {
                key: "AdjustDegreeOfSuccess",
                selector: "reflex",
                adjustment: { success: "one-degree-better" },
              },
            ],
          },
        },
      ]);

      const adjustments = EndOfTurnAndRolls.collectDegreeAdjustments(
        actor,
        "reflex",
      );
      assertEqual(adjustments.length, 1);
      assertEqual(adjustments[0].label, "Evasion");

      const upgraded = EndOfTurnAndRolls.applyDegreeAdjustments(2, adjustments);
      assertEqual(upgraded.degree, 3);
      assertEqual(upgraded.adjusted, true);
      assertDeepEqual(upgraded.reasons, ["Evasion"]);

      const unchanged = EndOfTurnAndRolls.applyDegreeAdjustments(1, adjustments);
      assertEqual(unchanged.degree, 1, "failure is not named by the rule");
      assertEqual(unchanged.adjusted, false);
    });

    test("saving-throw selector matches every save and predicates can filter items", function () {
      const actor = attackActor([
        {
          name: "Resolve",
          system: {
            rules: [
              {
                key: "AdjustDegreeOfSuccess",
                selector: "saving-throw",
                predicate: ["self:level:5"],
                adjustment: { failure: "one-degree-better" },
              },
            ],
          },
        },
      ]);

      assertEqual(
        EndOfTurnAndRolls.collectDegreeAdjustments(actor, "will").length,
        1,
      );
      assertEqual(
        EndOfTurnAndRolls.collectDegreeAdjustments(actor, "fortitude").length,
        1,
      );
      assertEqual(
        EndOfTurnAndRolls.collectDegreeAdjustments(actor, "perception").length,
        0,
        "saving-throw does not match a non-save selector",
      );

      const blocked = EndOfTurnAndRolls.collectDegreeAdjustments(
        actor,
        "will",
        function () {
          return false;
        },
      );
      assertEqual(blocked.length, 0);
    });

    test("RollTwice returns higher, lower, or normal when Fortune and Misfortune cancel", function () {
      assertEqual(
        EndOfTurnAndRolls.resolveRollTwiceMode(["higher"]),
        "higher",
      );
      assertEqual(
        EndOfTurnAndRolls.resolveRollTwiceMode(["fortune", "higher"]),
        "higher",
        "several Fortune effects do not stack differently",
      );
      assertEqual(
        EndOfTurnAndRolls.resolveRollTwiceMode(["lower", "misfortune"]),
        "lower",
      );
      assertEqual(
        EndOfTurnAndRolls.resolveRollTwiceMode(["higher", "lower"]),
        "normal",
        "Fortune and Misfortune cancel",
      );
      assertEqual(EndOfTurnAndRolls.resolveRollTwiceMode([]), "normal");
    });

    test("collectRollTwiceMode reads RuleTwice elements from the target actor", function () {
      const fortune = attackActor([
        {
          name: "Fortune",
          system: {
            rules: [
              { key: "RollTwice", selector: "reflex", keep: "higher" },
            ],
          },
        },
      ]);
      const misfortune = attackActor([
        {
          name: "Misfortune",
          system: {
            rules: [
              { key: "RollTwice", selector: "reflex", keep: "lower" },
            ],
          },
        },
      ]);
      const both = attackActor([
        fortune.items[0],
        misfortune.items[0],
      ]);

      assertEqual(
        EndOfTurnAndRolls.collectRollTwiceMode(fortune, "reflex"),
        "higher",
      );
      assertEqual(
        EndOfTurnAndRolls.collectRollTwiceMode(misfortune, "reflex"),
        "lower",
      );
      assertEqual(
        EndOfTurnAndRolls.collectRollTwiceMode(both, "reflex"),
        "normal",
        "Fortune and Misfortune cancel on the same selector",
      );
    });
  };
});
