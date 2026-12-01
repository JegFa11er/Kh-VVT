/**
 * Session 7.2 — Damage application, IWR ordering and Basic Saves.
 * Runs in the browser (test_runner.html) and in Node (tests/run-node.js).
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../src/Core/Rules/damage-application.js"),
    );
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.TestSuites = root.PF2e.TestSuites || [];
    root.PF2e.TestSuites.push({
      name: "Core/Rules — Damage Application & Basic Saves",
      register: factory(root.PF2e.Core.Rules.DamageApplication),
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (DamageApplication) {
  "use strict";

  if (!DamageApplication) {
    throw new Error(
      "Damage application tests require the DamageApplication rules module.",
    );
  }

  function target(attributes) {
    return { system: { attributes: attributes || {} } };
  }

  return function registerDamageApplicationTests(t) {
    // ------------------------------------------------------------ multiplier
    t.test("the multiplier is applied before IWR", function () {
      const result = DamageApplication.calculateDamageWithIWR({
        rawDamage: 10,
        damageType: "fire",
        multiplier: 2,
        targetActor: target({
          weaknesses: [{ type: "fire", value: 5 }],
          resistances: [{ type: "fire", value: 3 }],
        }),
      });

      t.assertEqual(result.base, 10);
      t.assertEqual(result.scaled, 20, "double damage happens before weakness");
      t.assertEqual(result.weaknessApplied, 5);
      t.assertEqual(result.resistanceApplied, 3);
      t.assertEqual(result.finalDamage, 22, "20 + 5 - 3");
    });

    t.test("half damage floors the scaled roll before IWR", function () {
      const result = DamageApplication.calculateDamageWithIWR({
        rawDamage: 7,
        damageType: "slashing",
        multiplier: 0.5,
      });

      t.assertEqual(result.scaled, 3);
      t.assertEqual(result.finalDamage, 3);
    });

    t.test("a zero multiplier returns no damage for any target", function () {
      const result = DamageApplication.calculateDamageWithIWR({
        rawDamage: 40,
        damageType: "fire",
        multiplier: 0,
        targetActor: target({
          weaknesses: [{ type: "fire", value: 10 }],
        }),
      });

      t.assertEqual(result.scaled, 0);
      t.assertEqual(result.finalDamage, 0);
      t.assertEqual(result.weaknessApplied, 0);
    });

    // -------------------------------------------------------------- immunity
    t.test("immunity zeroes the damage and skips weakness and resistance", function () {
      const result = DamageApplication.calculateDamageWithIWR({
        rawDamage: 12,
        damageType: "fire",
        targetActor: target({
          immunities: [{ type: "fire" }],
          weaknesses: [{ type: "fire", value: 5 }],
          resistances: [{ type: "fire", value: 3 }],
        }),
      });

      t.assertEqual(result.finalDamage, 0);
      t.assertEqual(result.immune, true);
      t.assertEqual(result.weaknessApplied, 0);
      t.assertEqual(result.resistanceApplied, 0);
    });

    t.test("unrelated immunity leaves the instance untouched", function () {
      const result = DamageApplication.calculateDamageWithIWR({
        rawDamage: 9,
        damageType: "slashing",
        targetActor: target({
          immunities: [{ type: "fire" }],
        }),
      });

      t.assertEqual(result.immune, false);
      t.assertEqual(result.finalDamage, 9);
    });

    // -------------------------------------------------------------- weakness
    t.test("the highest applicable weakness is added once", function () {
      const result = DamageApplication.calculateDamageWithIWR({
        rawDamage: 6,
        damageType: "cold",
        targetActor: target({
          weaknesses: [
            { type: "cold", value: 5 },
            { type: "cold", value: 10 },
            { type: "all-damage", value: 3 },
          ],
        }),
      });

      t.assertEqual(result.weaknessApplied, 10);
      t.assertEqual(result.finalDamage, 16);
    });

    t.test("physical weakness applies to slashing and piercing", function () {
      const slashing = DamageApplication.calculateDamageWithIWR({
        rawDamage: 8,
        damageType: "slashing",
        targetActor: target({ weaknesses: [{ type: "physical", value: 5 }] }),
      });
      const piercing = DamageApplication.calculateDamageWithIWR({
        rawDamage: 8,
        damageType: "piercing",
        targetActor: target({ weaknesses: [{ type: "physical", value: 5 }] }),
      });
      const fire = DamageApplication.calculateDamageWithIWR({
        rawDamage: 8,
        damageType: "fire",
        targetActor: target({ weaknesses: [{ type: "physical", value: 5 }] }),
      });

      t.assertEqual(slashing.finalDamage, 13);
      t.assertEqual(piercing.finalDamage, 13);
      t.assertEqual(fire.finalDamage, 8, "physical never matches energy damage");
    });

    // ------------------------------------------------------------ resistance
    t.test("resistance is subtracted after weakness and floored at zero", function () {
      const small = DamageApplication.calculateDamageWithIWR({
        rawDamage: 4,
        damageType: "slashing",
        targetActor: target({ resistances: [{ type: "physical", value: 10 }] }),
      });
      const mixed = DamageApplication.calculateDamageWithIWR({
        rawDamage: 4,
        damageType: "slashing",
        targetActor: target({
          weaknesses: [{ type: "slashing", value: 2 }],
          resistances: [{ type: "physical", value: 5 }],
        }),
      });

      t.assertEqual(small.finalDamage, 0);
      t.assertEqual(mixed.finalDamage, 1, "4 + 2 - 5 = 1");
    });

    t.test("resistance exceptions bypass the resistance", function () {
      const bypassed = DamageApplication.calculateDamageWithIWR({
        rawDamage: 10,
        damageType: "slashing",
        traits: ["silver"],
        targetActor: target({
          resistances: [
            { type: "physical", value: 5, exceptions: ["silver"] },
          ],
        }),
      });
      const blocked = DamageApplication.calculateDamageWithIWR({
        rawDamage: 10,
        damageType: "slashing",
        targetActor: target({
          resistances: [
            { type: "physical", value: 5, exceptions: ["silver"] },
          ],
        }),
      });

      t.assertEqual(bypassed.resistanceApplied, 0);
      t.assertEqual(bypassed.finalDamage, 10);
      t.assertEqual(blocked.resistanceApplied, 5);
      t.assertEqual(blocked.finalDamage, 5);
    });

    t.test("attack traits can match a typed resistance or weakness", function () {
      const result = DamageApplication.calculateDamageWithIWR({
        rawDamage: 10,
        damageType: "untyped",
        traits: ["magical"],
        targetActor: target({
          resistances: [{ type: "magical", value: 4 }],
          weaknesses: [{ type: "magical", value: 6 }],
        }),
      });

      t.assertEqual(result.weaknessApplied, 6);
      t.assertEqual(result.resistanceApplied, 4);
      t.assertEqual(result.finalDamage, 12);
    });

    // -------------------------------------------------------------- healing
    t.test("healing cannot exceed the hit-point maximum", function () {
      const result = DamageApplication.applyHealing({
        amount: 30,
        currentHp: 12,
        maxHp: 20,
      });

      t.assertEqual(result.nextHp, 20);
      t.assertEqual(result.amountApplied, 8);
    });

    t.test("healing at full hit points applies nothing", function () {
      const result = DamageApplication.applyHealing({
        amount: 10,
        currentHp: 20,
        maxHp: 20,
      });

      t.assertEqual(result.nextHp, 20);
      t.assertEqual(result.amountApplied, 0);
    });

    // ----------------------------------------------------------- basic save
    t.test("critical success on a Basic Save takes no damage", function () {
      const result = DamageApplication.resolveBasicSave({
        d20: 18,
        total: 30,
        dc: 20,
        rawDamage: 21,
      });

      t.assertEqual(result.degree, 3);
      t.assertEqual(result.outcomeKey, "critSuccess");
      t.assertEqual(result.multiplier, 0);
      t.assertEqual(result.scaledDamage, 0);
    });

    t.test("success on a Basic Save halves the damage", function () {
      const result = DamageApplication.resolveBasicSave({
        d20: 12,
        total: 20,
        dc: 20,
        rawDamage: 21,
      });

      t.assertEqual(result.degree, 2);
      t.assertEqual(result.outcomeKey, "success");
      t.assertEqual(result.multiplier, 0.5);
      t.assertEqual(result.scaledDamage, 10);
    });

    t.test("failure on a Basic Save takes full damage", function () {
      const result = DamageApplication.resolveBasicSave({
        d20: 8,
        total: 19,
        dc: 20,
        rawDamage: 21,
      });

      t.assertEqual(result.degree, 1);
      t.assertEqual(result.outcomeKey, "failure");
      t.assertEqual(result.multiplier, 1);
      t.assertEqual(result.scaledDamage, 21);
    });

    t.test("critical failure on a Basic Save doubles the damage", function () {
      const result = DamageApplication.resolveBasicSave({
        d20: 2,
        total: 10,
        dc: 20,
        rawDamage: 21,
      });

      t.assertEqual(result.degree, 0);
      t.assertEqual(result.outcomeKey, "critFailure");
      t.assertEqual(result.multiplier, 2);
      t.assertEqual(result.scaledDamage, 42);
    });

    t.test("a natural 20 improves the degree by one step", function () {
      const result = DamageApplication.resolveBasicSave({
        d20: 20,
        total: 20,
        dc: 20,
        rawDamage: 10,
      });

      t.assertEqual(result.degree, 3);
      t.assertEqual(result.multiplier, 0);
    });

    t.test("a natural 1 worsens the degree by one step", function () {
      const result = DamageApplication.resolveBasicSave({
        d20: 1,
        total: 19,
        dc: 20,
        rawDamage: 10,
      });

      t.assertEqual(result.degree, 0);
      t.assertEqual(result.multiplier, 2);
      t.assertEqual(result.scaledDamage, 20);
    });

    t.test("a natural 1 cannot fall below a critical failure", function () {
      const result = DamageApplication.resolveBasicSave({
        d20: 1,
        total: 5,
        dc: 20,
        rawDamage: 10,
      });

      t.assertEqual(result.degree, 0);
      t.assertEqual(result.multiplier, 2);
    });
  };
});
