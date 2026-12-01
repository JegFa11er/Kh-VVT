/**
 * Step 7.1 — attack resolution against a target (degrees of success, target
 * conditions, concealment flat checks and typed AC stacking).
 *
 * The suite feeds explicit d20/total values and explicit flat-check rolls, so
 * every assertion is deterministic and presentation-free.
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("../../src/Core/Rules/attack-resolution.js"));
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.TestSuites = root.PF2e.TestSuites || [];
    root.PF2e.TestSuites.push({
      name: "Core/Rules — Attack Resolution & Target Degrees",
      register: factory(root.PF2e.Core.Rules.AttackResolution),
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Attack) {
  "use strict";

  if (!Attack) {
    throw new Error("Attack resolution tests require Core.Rules.AttackResolution.");
  }

  function resolve(options) {
    return Attack.resolveAttackAgainstTarget(Object.assign({ flatCheckRoll: 10 }, options));
  }

  return function registerAttackResolutionTests(t) {
    // ------------------------------------------------------- plain thresholds

    t.test("plain attack uses the AC, AC + 10 and AC - 10 thresholds", function () {
      const target = { id: "target", name: "Guard", ac: 15 };

      const critical = resolve({ d20: 10, total: 25, targetActor: target });
      t.assertEqual(critical.degree, 3);
      t.assertEqual(critical.outcomeKey, "criticalSuccess");
      t.assertEqual(critical.targetAc, 15);
      t.assertEqual(critical.effectiveAc, 15);

      const success = resolve({ d20: 10, total: 15, targetActor: target });
      t.assertEqual(success.degree, 2);
      t.assertEqual(success.outcomeKey, "success");

      const failure = resolve({ d20: 10, total: 14, targetActor: target });
      t.assertEqual(failure.degree, 1);
      t.assertEqual(failure.outcomeKey, "failure");

      const criticalFailure = resolve({ d20: 10, total: 5, targetActor: target });
      t.assertEqual(criticalFailure.degree, 0);
      t.assertEqual(criticalFailure.outcomeKey, "criticalFailure");
    });

    t.test("a plain target reports no flat check and no applied conditions", function () {
      const result = resolve({
        d20: 12,
        total: 20,
        attackerActor: { id: "a", name: "Hero", conditions: [] },
        targetActor: { id: "t", name: "Guard", ac: 15, conditions: [] },
      });
      t.assertEqual(result.flatCheck, null);
      t.assertEqual(result.flatCheckFailed, false);
      t.assertDeepEqual(result.appliedConditions, []);
      t.assertEqual(result.hiddenAttacker, false);
      t.assertEqual(result.offGuard, false);
      t.assertEqual(result.effectiveAc, 15);
      t.assertDeepEqual(result.acBreakdown.effectiveModifiers, []);
    });

    // ------------------------------------------------------ natural 20 and 1

    t.test("natural 20 raises a miss to a success", function () {
      const result = resolve({
        d20: 20,
        total: 10, // 10 vs AC 15 -> failure, +1 step -> success
        targetActor: { id: "t", ac: 15 },
      });
      t.assertEqual(result.degree, 2);
      t.assertEqual(result.outcomeKey, "success");
      t.assertTrue(result.isNatural20);
    });

    t.test("natural 1 lowers a critical success to a plain success", function () {
      const result = resolve({
        d20: 1,
        total: 25, // 25 vs AC 15 -> critical success, -1 step -> success
        targetActor: { id: "t", ac: 15 },
      });
      t.assertEqual(result.degree, 2);
      t.assertEqual(result.outcomeKey, "success");
      t.assertTrue(result.isNatural1);
    });

    t.test("natural shifts are clamped at the edges of the scale", function () {
      const capped = resolve({
        d20: 20,
        total: 40,
        targetActor: { id: "t", ac: 10 },
      });
      t.assertEqual(capped.degree, 3);

      const floored = resolve({
        d20: 1,
        total: -5,
        targetActor: { id: "t", ac: 20 },
      });
      t.assertEqual(floored.degree, 0);
    });

    // -------------------------------------------------- hidden attacker scope

    t.test("a hidden attacker makes the target off-guard without a flat check", function () {
      const result = resolve({
        d20: 10,
        total: 15,
        attackerActor: { id: "a", name: "Rogue", conditions: ["hidden"] },
        targetActor: { id: "t", name: "Guard", ac: 15, conditions: [] },
      });

      t.assertEqual(result.targetAc, 15);
      t.assertEqual(result.effectiveAc, 13);
      t.assertEqual(result.offGuard, true);
      t.assertEqual(result.hiddenAttacker, true);
      t.assertEqual(result.flatCheck, null);

      const offGuard = result.acBreakdown.effectiveModifiers.find(function (modifier) {
        return modifier.source === "off-guard";
      });
      t.assertTrue(offGuard);
      t.assertEqual(offGuard.type, "circumstance");
      t.assertEqual(offGuard.value, -2);

      const applied = result.appliedConditions.find(function (entry) {
        return entry.slug === "hidden-attacker";
      });
      t.assertTrue(applied);
      t.assertEqual(applied.side, "attacker");
      t.assertTrue(applied.applied);
    });

    t.test("an undetected attacker also leaves the target off-guard", function () {
      const result = resolve({
        d20: 10,
        total: 15,
        attackerActor: { id: "a", conditions: ["undetected"] },
        targetActor: { id: "t", ac: 15 },
      });
      t.assertEqual(result.effectiveAc, 13);
      t.assertEqual(result.hiddenAttacker, true);
      t.assertEqual(result.flatCheck, null);
    });

    // -------------------------------------------------- hidden/concealed target

    t.test("a concealed target requires a DC 5 flat check and keeps its AC", function () {
      const result = resolve({
        d20: 15,
        total: 20,
        flatCheckRoll: 5,
        targetActor: { id: "t", name: "Mist", ac: 15, conditions: ["concealed"] },
      });

      t.assertEqual(result.effectiveAc, 15);
      t.assertDeepEqual(result.flatCheck, {
        required: true,
        dc: 5,
        roll: 5,
        passed: true,
        condition: "concealed",
      });
      t.assertEqual(result.degree, 2);
      t.assertEqual(result.visibility.condition, "concealed");
    });

    t.test("a hidden target requires a DC 11 flat check and keeps its AC", function () {
      const passed = resolve({
        d20: 15,
        total: 20,
        flatCheckRoll: 11,
        targetActor: { id: "t", ac: 15, conditions: ["hidden"] },
      });
      t.assertEqual(passed.effectiveAc, 15);
      t.assertDeepEqual(passed.flatCheck, {
        required: true,
        dc: 11,
        roll: 11,
        passed: true,
        condition: "hidden",
      });

      // An ordinary attacker does not grant Off-Guard to itself.
      t.assertEqual(passed.offGuard, false);
    });

    t.test("a failed flat check turns the attack into a miss", function () {
      const result = resolve({
        d20: 10,
        total: 25, // would be a critical success by total
        flatCheckRoll: 10, // DC 11 fails
        targetActor: { id: "t", ac: 15, conditions: ["hidden"] },
      });

      t.assertEqual(result.flatCheck.passed, false);
      t.assertEqual(result.flatCheckFailed, true);
      t.assertEqual(result.degree, 1);
      t.assertEqual(result.outcomeKey, "failure");
      // The audit trail keeps the degree the total would have produced.
      t.assertEqual(result.degreeFromTotal, 3);
      t.assertEqual(result.outcomeKeyFromTotal, "criticalSuccess");
    });

    t.test("hidden target and hidden attacker combine independently", function () {
      const result = resolve({
        d20: 10,
        total: 15,
        flatCheckRoll: 11,
        attackerActor: { conditions: ["hidden"] },
        targetActor: { id: "t", ac: 15, conditions: ["hidden"] },
      });
      // Attacker side: -2 circumstance. Target's own Hidden state: no AC change.
      t.assertEqual(result.effectiveAc, 13);
      t.assertEqual(result.flatCheck.dc, 11);
      t.assertEqual(result.flatCheck.passed, true);
    });

    // ---------------------------------------------------- target conditions

    t.test("off-guard family conditions grant the -2 circumstance penalty", function () {
      for (const slug of Attack.OFF_GUARD_CONDITIONS) {
        const result = resolve({
          d20: 10,
          total: 15,
          targetActor: { id: "t", ac: 15, conditions: [slug] },
        });
        if (slug === "unconscious") {
          // Unconscious also embeds a -4 status penalty to AC.
          t.assertEqual(result.effectiveAc, 9, slug);
        } else {
          t.assertEqual(result.effectiveAc, 13, slug);
        }
        t.assertEqual(result.offGuard, true, slug);
      }
    });

    t.test("off-guard does not stack with another circumstance penalty", function () {
      const target = {
        id: "t",
        ac: 15,
        conditions: ["off-guard"],
        acModifiers: [
          { name: "Clumsy", type: "circumstance", value: -1, source: "clumsy" },
        ],
      };
      const result = resolve({ d20: 10, total: 15, targetActor: target });

      // Only the worst circumstance penalty applies: 15 - 2 = 13.
      t.assertEqual(result.effectiveAc, 13);
      const circumstance = result.acBreakdown.breakdown.find(function (entry) {
        return entry.type === "circumstance";
      });
      t.assertEqual(circumstance.subtotal, -2);
    });

    t.test("off-guard stacks with a frightened status penalty", function () {
      const result = resolve({
        d20: 10,
        total: 15,
        targetActor: {
          id: "t",
          ac: 15,
          conditions: [
            { value: "off-guard", value2: 0 },
            { value: "frightened", value2: 1 },
          ],
        },
      });

      // -2 circumstance (Off-Guard) + -1 status (Frightened 1).
      t.assertEqual(result.effectiveAc, 12);
      t.assertEqual(result.offGuard, true);

      const status = result.acBreakdown.effectiveModifiers.find(function (modifier) {
        return modifier.type === "status";
      });
      t.assertTrue(status);
      t.assertEqual(status.value, -1);
      t.assertEqual(status.source, "frightened");
    });

    t.test("sickened and clumsy contribute status penalties to AC", function () {
      const sickened = resolve({
        d20: 10,
        total: 15,
        targetActor: {
          id: "t",
          ac: 15,
          conditions: [{ value: "sickened", value2: 2 }],
        },
      });
      t.assertEqual(sickened.effectiveAc, 13);

      const clumsy = resolve({
        d20: 10,
        total: 15,
        targetActor: {
          id: "t",
          ac: 15,
          conditions: [{ value: "clumsy", value2: 1 }],
        },
      });
      t.assertEqual(clumsy.effectiveAc, 14);
    });

    // ------------------------------------------------------- actor contracts

    t.test("the resolver reads Foundry-style actor snapshots", function () {
      const result = resolve({
        d20: 8,
        total: 18,
        attackerActor: { id: "a", system: { conditions: [] } },
        targetActor: {
          id: "t",
          system: {
            derived: { armorClass: { value: 18 } },
            conditions: [{ value: "off-guard", value2: 0 }],
            // Prepared custom AC modifiers are already inside the derived AC
            // and must not be applied a second time.
            attributes: {
              ac: {
                value: 18,
                modifiers: [
                  { name: "Custom", type: "circumstance", value: -1 },
                ],
              },
            },
          },
        },
      });
      t.assertEqual(result.targetAc, 18);
      t.assertEqual(result.effectiveAc, 16);
      t.assertEqual(result.degree, 2);
    });

    t.test("serialized Combatant conditions are accepted", function () {
      const result = resolve({
        d20: 8,
        total: 18,
        targetActor: {
          id: "t",
          ac: 18,
          conditions: [{ slug: "prone", name: "prone", label: "Prone", value: null }],
        },
      });
      t.assertEqual(result.effectiveAc, 16);
    });

    t.test("invalid dice and totals are rejected", function () {
      t.assertThrows(function () {
        Attack.resolveAttackAgainstTarget({ d20: 0, total: 10 });
      }, "d20 below 1");
      t.assertThrows(function () {
        Attack.resolveAttackAgainstTarget({ d20: 21, total: 10 });
      }, "d20 above 20");
      t.assertThrows(function () {
        Attack.resolveAttackAgainstTarget({ d20: 10, total: 10.5 });
      }, "non-integer total");
      t.assertThrows(function () {
        Attack.resolveAttackAgainstTarget({
          d20: 10,
          total: 10,
          flatCheckRoll: 21,
          targetActor: { ac: 10, conditions: ["hidden"] },
        });
      }, "flat check above 20");
    });
  };
});
