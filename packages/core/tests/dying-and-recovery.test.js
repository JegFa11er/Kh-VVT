/**
 * Phase 9.1 — Dying / Wounded / Doomed tracker and Recovery Checks.
 *
 * The module is pure and deterministic; the test matrix below mirrors the
 * PF2e Remastered (Player Core) death and recovery rules.
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../src/Core/Rules/dying-and-recovery.js"),
    );
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.TestSuites = root.PF2e.TestSuites || [];
    root.PF2e.TestSuites.push({
      name: "Core/Rules — Dying, Wounded, Doomed & Recovery",
      register: factory(root.PF2EDyingAndRecovery),
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (DyingAndRecovery) {
  "use strict";

  if (!DyingAndRecovery) {
    throw new Error(
      "Dying and recovery tests require the DyingAndRecovery rules module.",
    );
  }

  return function registerDyingAndRecoveryTests(t) {
    // ------------------------------------------------------------ max dying
    t.test("Doomed reduces the maximum Dying value", function () {
      t.assertEqual(DyingAndRecovery.getMaxDying(0), 4);
      t.assertEqual(DyingAndRecovery.getMaxDying(1), 3);
      t.assertEqual(DyingAndRecovery.getMaxDying(2), 2);
      t.assertEqual(DyingAndRecovery.getMaxDying(3), 1);
      t.assertEqual(DyingAndRecovery.getMaxDying(9), 1, "clamped at 3");
      t.assertEqual(DyingAndRecovery.getMaxDying(-2), 4, "clamped at 0");
    });

    t.test("Recovery Check DC is 10 + current Dying", function () {
      t.assertEqual(DyingAndRecovery.getRecoveryCheckDC(1), 11);
      t.assertEqual(DyingAndRecovery.getRecoveryCheckDC(2), 12);
      t.assertEqual(DyingAndRecovery.getRecoveryCheckDC(3), 13);
      t.assertEqual(DyingAndRecovery.getRecoveryCheckDC(4), 14);
    });

    // -------------------------------------------------------- HP transitions
    t.test("falling from 10 HP to 0 with Wounded 0 applies Dying 1", function () {
      const result = DyingAndRecovery.evaluateHpTransition({
        prevHp: 10,
        newHp: 0,
        currentWounded: 0,
      });
      t.assertEqual(result.reason, "dropped-to-zero");
      t.assertEqual(result.newDying, 1);
      t.assertEqual(result.newWounded, 0);
      t.assertEqual(result.addUnconscious, true);
      t.assertEqual(result.dead, false);
    });

    t.test("falling to 0 HP with Wounded 2 applies Dying 3", function () {
      const result = DyingAndRecovery.evaluateHpTransition({
        prevHp: 10,
        newHp: 0,
        currentWounded: 2,
      });
      t.assertEqual(result.newDying, 3);
      t.assertEqual(result.addUnconscious, true);
      t.assertEqual(result.dead, false, "max Dying 4 is still alive");
    });

    t.test("a critical hit to 0 HP with Wounded 1 applies Dying 3", function () {
      const result = DyingAndRecovery.evaluateHpTransition({
        prevHp: 12,
        newHp: 0,
        isCritical: true,
        currentWounded: 1,
      });
      t.assertEqual(result.newDying, 3, "2 + 1");
      t.assertEqual(result.dead, false);
    });

    t.test("damage while already at 0 HP increases Dying by 1 or 2", function () {
      const normal = DyingAndRecovery.evaluateHpTransition({
        prevHp: 0,
        newHp: 0,
        currentDying: 1,
      });
      t.assertEqual(normal.reason, "damaged-while-dying");
      t.assertEqual(normal.newDying, 2);

      const critical = DyingAndRecovery.evaluateHpTransition({
        prevHp: 0,
        newHp: 0,
        isCritical: true,
        currentDying: 1,
      });
      t.assertEqual(critical.newDying, 3, "critical damage while dying adds 2");
    });

    t.test("Doomed 1 makes Dying 3 lethal", function () {
      const result = DyingAndRecovery.evaluateHpTransition({
        prevHp: 0,
        newHp: 0,
        currentDying: 2,
        currentDoomed: 1,
      });
      t.assertEqual(result.maxDying, 3);
      t.assertEqual(result.newDying, 3);
      t.assertEqual(result.dead, true);
      t.assertEqual(result.addUnconscious, false);
    });

    t.test("Doomed 2 makes Dying 2 lethal", function () {
      const result = DyingAndRecovery.evaluateHpTransition({
        prevHp: 0,
        newHp: 0,
        currentDying: 1,
        currentDoomed: 2,
      });
      t.assertEqual(result.maxDying, 2);
      t.assertEqual(result.newDying, 2);
      t.assertEqual(result.dead, true);
    });

    t.test("healing from 0 HP to 5 removes Dying and adds Wounded 1", function () {
      const result = DyingAndRecovery.evaluateHpTransition({
        prevHp: 0,
        newHp: 5,
        currentDying: 2,
        currentWounded: 0,
      });
      t.assertEqual(result.reason, "healed-from-zero");
      t.assertEqual(result.changed, true);
      t.assertEqual(result.newDying, 0);
      t.assertEqual(result.newWounded, 1);
      t.assertEqual(result.removeUnconscious, true);
      t.assertEqual(result.dead, false);
    });

    t.test("healing from 0 HP without Dying still wakes the creature", function () {
      const result = DyingAndRecovery.evaluateHpTransition({
        prevHp: 0,
        newHp: 5,
        currentDying: 0,
        currentWounded: 2,
      });
      t.assertEqual(result.changed, false);
      t.assertEqual(result.newWounded, 2);
      t.assertEqual(result.removeUnconscious, true);
    });

    // -------------------------------------------------------- recovery checks
    t.test("Recovery success reduces Dying by 1 and stabilises at 0", function () {
      const result = DyingAndRecovery.resolveRecoveryCheck({
        d20: 11,
        dyingValue: 1,
        woundedValue: 0,
      });
      t.assertEqual(result.dc, 11);
      t.assertEqual(result.degree, 2);
      t.assertEqual(result.outcomeKey, "success");
      t.assertEqual(result.delta, -1);
      t.assertEqual(result.newDying, 0);
      t.assertEqual(result.stabilized, true);
      t.assertEqual(result.newWounded, 1);
      t.assertEqual(result.dead, false);
    });

    t.test("Recovery critical success reduces Dying by 2", function () {
      const result = DyingAndRecovery.resolveRecoveryCheck({
        d20: 20,
        dyingValue: 2,
        woundedValue: 0,
      });
      t.assertEqual(result.dc, 12);
      t.assertEqual(result.degree, 3, "nat 20 upgrades success to critical");
      t.assertEqual(result.outcomeKey, "critSuccess");
      t.assertEqual(result.delta, -2);
      t.assertEqual(result.newDying, 0);
      t.assertEqual(result.stabilized, true);
      t.assertEqual(result.newWounded, 1);
    });

    t.test("Recovery failure increases Dying by 1", function () {
      const result = DyingAndRecovery.resolveRecoveryCheck({
        d20: 10,
        dyingValue: 1,
      });
      t.assertEqual(result.degree, 1);
      t.assertEqual(result.outcomeKey, "failure");
      t.assertEqual(result.delta, 1);
      t.assertEqual(result.newDying, 2);
      t.assertEqual(result.stabilized, false);
      t.assertEqual(result.dead, false);
    });

    t.test("Recovery critical failure increases Dying by 2 and can kill", function () {
      const result = DyingAndRecovery.resolveRecoveryCheck({
        d20: 1,
        dyingValue: 3,
      });
      t.assertEqual(result.degree, 0);
      t.assertEqual(result.outcomeKey, "critFailure");
      t.assertEqual(result.delta, 2);
      t.assertEqual(result.newDying, 5);
      t.assertEqual(result.dead, true, "5 reaches max Dying 4");
      t.assertEqual(result.stabilized, false);
    });

    t.test("Doomed 1 makes a critical failure at Dying 2 lethal", function () {
      const result = DyingAndRecovery.resolveRecoveryCheck({
        d20: 1,
        dyingValue: 2,
        doomedValue: 1,
      });
      t.assertEqual(result.maxDying, 3);
      t.assertEqual(result.dead, true);
      t.assertEqual(result.stabilized, false);
    });

    t.test("natural 20 upgrades a success into a critical success", function () {
      const result = DyingAndRecovery.resolveRecoveryCheck({
        d20: 20,
        dyingValue: 3,
        woundedValue: 1,
      });
      t.assertEqual(result.dc, 13);
      t.assertEqual(result.degree, 3);
      t.assertEqual(result.newDying, 1, "3 - 2");
      t.assertEqual(result.newWounded, 1);
      t.assertEqual(result.stabilized, false);
    });

    t.test("natural 1 stays a critical failure", function () {
      const result = DyingAndRecovery.resolveRecoveryCheck({
        d20: 1,
        dyingValue: 4,
      });
      t.assertEqual(result.dc, 14);
      t.assertEqual(result.degree, 0);
      t.assertEqual(result.outcomeKey, "critFailure");
    });

    t.test("Wounded caps at 3 when stabilising", function () {
      const result = DyingAndRecovery.resolveRecoveryCheck({
        d20: 11,
        dyingValue: 1,
        woundedValue: 3,
      });
      t.assertEqual(result.stabilized, true);
      t.assertEqual(result.newWounded, 3);
    });

    t.test("out-of-range d20 values are clamped to 1..20", function () {
      const high = DyingAndRecovery.resolveRecoveryCheck({
        d20: 99,
        dyingValue: 1,
      });
      t.assertEqual(high.d20, 20);
      const low = DyingAndRecovery.resolveRecoveryCheck({
        d20: -5,
        dyingValue: 1,
      });
      t.assertEqual(low.d20, 1);
    });
  };
});
