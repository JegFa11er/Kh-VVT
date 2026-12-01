/**
 * Phase 10.4 — Hero Points, Refocus and Rest for the Night (Player Core).
 *
 * The module is pure and deterministic: every case below mirrors the exact
 * Remastered rules text quoted next to the assertion.
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../src/Core/Rules/hero-points-and-rest.js"),
    );
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.TestSuites = root.PF2e.TestSuites || [];
    root.PF2e.TestSuites.push({
      name: "Core/Rules — Hero Points, Refocus & Rest",
      register: factory(root.PF2EHeroPointsAndRest),
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (HeroRules) {
  "use strict";

  if (!HeroRules) {
    throw new Error("Hero Point tests require the HeroPointsAndRest module.");
  }

  function actor(system) {
    return { system: system };
  }

  return function registerHeroPointsTests(t) {
    // ------------------------------------------------------- getHeroPoints
    t.test("Hero Points default to 1 of 3 and clamp to 0..3", function () {
      t.assertDeepEqual(HeroRules.getHeroPoints(actor({})), {
        value: 1,
        max: 3,
      });
      t.assertDeepEqual(
        HeroRules.getHeroPoints(actor({ resources: { heroPoints: { value: 7 } } })),
        { value: 3, max: 3 },
        "values above the cap are clamped",
      );
      t.assertDeepEqual(
        HeroRules.getHeroPoints(actor({ resources: { heroPoints: { value: -2 } } })),
        { value: 0, max: 3 },
        "negative values are clamped to 0",
      );
      t.assertEqual(HeroRules.HERO_POINTS_MAX, 3);
    });

    // --------------------------------------------------- spendHeroPointForReroll
    t.test("Spending a Hero Point for a reroll costs exactly 1", function () {
      const result = HeroRules.spendHeroPointForReroll(
        actor({ resources: { heroPoints: { value: 2, max: 3 } } }),
      );
      t.assertTrue(result.ok);
      t.assertEqual(result.spent, 1);
      t.assertDeepEqual(result.nextHeroPoints, { value: 1, max: 3 });
    });

    t.test("Spending a Hero Point fails at 0", function () {
      const result = HeroRules.spendHeroPointForReroll(
        actor({ resources: { heroPoints: { value: 0, max: 3 } } }),
      );
      t.assertTrue(!result.ok);
      t.assertEqual(result.reason, "no-hero-points");
      t.assertDeepEqual(result.nextHeroPoints, { value: 0, max: 3 });
    });

    // ------------------------------------------- spendAllHeroPointsToStabilize
    t.test("Heroic Recovery spends every remaining Hero Point and removes Dying", function () {
      for (const value of [2, 3]) {
        const result = HeroRules.spendAllHeroPointsToStabilize(
          actor({
            resources: { heroPoints: { value: value, max: 3 } },
            attributes: { dying: { value: 2 } },
            conditions: [
              { id: "condition-dying", value: "dying", value2: 2 },
              { id: "condition-wounded", value: "wounded", value2: 1 },
              { id: "condition-prone", value: "prone" },
            ],
          }),
        );
        t.assertTrue(result.ok, "recovery should be allowed while dying");
        t.assertEqual(result.spent, value, "all remaining Hero Points are spent");
        t.assertDeepEqual(result.nextHeroPoints, { value: 0, max: 3 });
        t.assertEqual(result.updatedConditions.length, 2);
        t.assertTrue(
          !result.updatedConditions.some((entry) => entry.value === "dying"),
          "Dying is removed",
        );
        // The module never touches Wounded: Heroic Recovery must not increase it.
        const wounded = result.updatedConditions.find(
          (entry) => entry.value === "wounded",
        );
        t.assertEqual(wounded.value2, 1, "Wounded stays at its previous value");
      }
    });

    t.test("Heroic Recovery is rejected when the actor is not dying", function () {
      const result = HeroRules.spendAllHeroPointsToStabilize(
        actor({
          resources: { heroPoints: { value: 2, max: 3 } },
          attributes: { dying: { value: 0 } },
          conditions: [{ id: "condition-prone", value: "prone" }],
        }),
      );
      t.assertTrue(!result.ok);
      t.assertEqual(result.reason, "not-dying");
      t.assertEqual(result.spent, 0);
    });

    t.test("Heroic Recovery is rejected without Hero Points", function () {
      const result = HeroRules.spendAllHeroPointsToStabilize(
        actor({
          resources: { heroPoints: { value: 0, max: 3 } },
          attributes: { dying: { value: 1 } },
          conditions: [{ id: "condition-dying", value: "dying", value2: 1 }],
        }),
      );
      t.assertTrue(!result.ok);
      t.assertEqual(result.reason, "no-hero-points");
    });

    // ----------------------------------------------------------- applyRefocus
    t.test("Refocus restores 1 Focus Point up to the pool maximum", function () {
      const result = HeroRules.applyRefocus(
        actor({ resources: { focus: { value: 0, max: 2 } } }),
      );
      t.assertTrue(result.ok);
      t.assertEqual(result.previousFocus, 0);
      t.assertEqual(result.newFocus, 1);
      t.assertEqual(result.maxFocus, 2);

      const capped = HeroRules.applyRefocus(
        actor({ resources: { focus: { value: 1, max: 2 } } }),
      );
      t.assertEqual(capped.newFocus, 2, "+1 reaches the maximum exactly");
    });

    t.test("Refocus fails on a full pool or without a focus pool", function () {
      const full = HeroRules.applyRefocus(
        actor({ resources: { focus: { value: 2, max: 2 } } }),
      );
      t.assertTrue(!full.ok);
      t.assertEqual(full.reason, "focus-full");
      t.assertEqual(full.newFocus, 2);

      const none = HeroRules.applyRefocus(
        actor({ resources: { focus: { value: 0, max: 0 } } }),
      );
      t.assertTrue(!none.ok);
      t.assertEqual(none.reason, "no-focus-pool");
    });

    // --------------------------------------------------- applyRestForTheNight
    t.test("Rest heals max(1, Con mod) x level with an HP ceiling", function () {
      const result = HeroRules.applyRestForTheNight(
        actor({
          details: { level: { value: 4 } },
          abilities: { con: { mod: 3 } },
          attributes: { hp: { value: 5, max: 20, temp: 6 } },
        }),
        [],
      );
      t.assertEqual(result.healFormulaAmount, 12, "Con +3 x level 4 = 12");
      t.assertEqual(result.hpHealed, 12);
      t.assertEqual(result.newHp, 17);
      t.assertEqual(result.nextSystem.attributes.hp.value, 17);
      t.assertEqual(result.nextSystem.attributes.hp.temp, 0, "temp HP is reset");
    });

    t.test("Rest caps healing at maximum HP and uses a minimum of 1", function () {
      const capped = HeroRules.applyRestForTheNight(
        actor({
          details: { level: { value: 4 } },
          abilities: { con: { mod: 3 } },
          attributes: { hp: { value: 15, max: 20, temp: 0 } },
        }),
        [],
      );
      t.assertEqual(capped.hpHealed, 5, "healing never exceeds max HP");
      t.assertEqual(capped.newHp, 20);

      const weak = HeroRules.applyRestForTheNight(
        actor({
          details: { level: { value: 4 } },
          abilities: { con: { mod: -1 } },
          attributes: { hp: { value: 0, max: 50, temp: 0 } },
        }),
        [],
      );
      t.assertEqual(
        weak.healFormulaAmount,
        4,
        "negative Con uses the minimum of 1 per level",
      );
      t.assertEqual(weak.newHp, 4);
    });

    t.test("Rest restores spontaneous slots, prepared slots and the focus pool", function () {
      const result = HeroRules.applyRestForTheNight(
        actor({
          details: { level: { value: 4 } },
          abilities: { con: { mod: 2 } },
          attributes: { hp: { value: 10, max: 40, temp: 0 } },
          resources: { focus: { value: 0, max: 2 } },
        }),
        [
          {
            id: "entry-spontaneous",
            type: "spellcastingEntry",
            system: {
              slots: {
                slot1: { value: 1, max: 3, prepared: [] },
                slot2: { value: 2, max: 2, prepared: [] },
              },
            },
          },
          {
            id: "entry-prepared",
            type: "spellcastingEntry",
            system: {
              slots: {
                slot1: {
                  value: 2,
                  max: 2,
                  prepared: [
                    { id: "spell-a", expended: true },
                    { id: "spell-b", expended: false },
                  ],
                },
              },
            },
          },
        ],
      );
      t.assertEqual(result.focusRestored, 2);
      t.assertEqual(result.nextSystem.resources.focus.value, 2);
      t.assertEqual(result.slotsRestored, 3, "2 spontaneous + 1 expended prepared");
      t.assertEqual(result.nextItems[0].system.slots.slot1.value, 3);
      t.assertEqual(result.nextItems[0].system.slots.slot2.value, 2);
      t.assertEqual(
        result.nextItems[1].system.slots.slot1.prepared[0].expended,
        false,
      );
    });

    t.test("Rest removes fatigued/wounded and reduces doomed/drained by 1", function () {
      const result = HeroRules.applyRestForTheNight(
        actor({
          details: { level: { value: 1 } },
          abilities: { con: { mod: 0 } },
          attributes: {
            hp: { value: 5, max: 10, temp: 0 },
            wounded: { value: 2, max: 3 },
          },
          conditions: [
            { id: "condition-fatigued", value: "fatigued" },
            { id: "condition-wounded", value: "wounded", value2: 2 },
            { id: "condition-doomed", value: "doomed", value2: 2 },
            { id: "condition-drained", value: "drained", value2: 1 },
            { id: "condition-prone", value: "prone" },
          ],
        }),
        [],
      );
      t.assertDeepEqual(result.removedConditions, [
        "fatigued",
        "wounded",
        "drained",
      ]);
      t.assertDeepEqual(result.reducedConditions, [
        { slug: "doomed", previous: 2, next: 1 },
      ]);
      t.assertDeepEqual(
        result.nextSystem.conditions.map((entry) => entry.value),
        ["doomed", "prone"],
      );
      t.assertEqual(result.nextSystem.conditions[0].value2, 1);
      t.assertEqual(result.nextSystem.attributes.wounded.value, 0);
    });
  };
});
