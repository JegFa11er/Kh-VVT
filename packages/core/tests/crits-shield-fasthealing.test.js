/**
 * Phase 11.4 — Deadly / Fatal crit traits, Shield Block and Fast Healing.
 *
 * Contract covered here:
 *   - `deadly-dX` adds dice AFTER the doubled critical damage (1 / 1 / 2 / 3
 *     dice for Striking ranks 0-1 / 2 / 3);
 *   - `fatal-dX` replaces every base weapon die BEFORE doubling and adds one
 *     extra dX AFTER doubling;
 *   - Shield Block subtracts Hardness and applies the remainder to the actor
 *     and the shield simultaneously, breaking the shield at its threshold;
 *   - Fast Healing ticks at the start of the turn, keeps the highest active
 *     value, never heals the dead or a 0-HP fast-healing actor, but does heal a
 *     0-HP regeneration actor.
 *
 * Runs in Node (`tests/run-node.js`).
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../src/Core/Rules/crits-shield-fasthealing.js"),
      require("../src/actor/prepare-data.js"),
    );
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.TestSuites = root.PF2e.TestSuites || [];
    root.PF2e.TestSuites.push({
      name: "Core/Rules — Deadly/Fatal Crits, Shield Block & Fast Healing",
      register: factory(
        root.PF2ECritsShieldFastHealing,
        root.PF2e.Actor.PrepareData,
      ),
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (
  CritsShieldFastHealing,
  PrepareData,
) {
  "use strict";

  if (
    !CritsShieldFastHealing ||
    typeof CritsShieldFastHealing.buildCritDamageSpec !== "function" ||
    !PrepareData ||
    typeof PrepareData.weaponStrike !== "function"
  ) {
    throw new Error(
      "Crit/Shield/FastHealing tests require Rules.CritsShieldFastHealing and Actor.PrepareData.",
    );
  }

  const {
    extractCritTraits,
    buildCritDamageSpec,
    resolveShieldBlock,
    extractFastHealing,
    resolveStartOfTurnFastHealing,
  } = CritsShieldFastHealing;

  function fastHealingActor(rules, options) {
    const opts = options || {};
    return {
      name: "Valeros",
      system: {
        attributes: {
          hp: {
            value: opts.hp === undefined ? 10 : opts.hp,
            max: opts.max === undefined ? 20 : opts.max,
          },
        },
        conditions: opts.conditions || [],
      },
      items: [
        {
          id: "feat-fast-healing",
          name: "Fast Healing",
          type: "feat",
          system: { rules: rules },
        },
      ],
    };
  }

  return function (harness) {
    const { test, assertEqual, assertTrue } = harness;

    test("deadly-d8 adds 1 / 1 / 2 / 3 dice after doubling by Striking rank", function () {
      const expected = ["1d8", "1d8", "2d8", "3d8"];
      for (let striking = 0; striking <= 3; striking += 1) {
        const spec = buildCritDamageSpec({
          baseDamage: "1d8",
          damageBonus: 4,
          striking: striking,
          traits: ["deadly-d8"],
        });
        assertEqual(
          spec.extraCritFormula,
          expected[striking],
          "Striking " + striking + " extra dice",
        );
        assertEqual(spec.deadly.dice, striking >= 3 ? 3 : striking >= 2 ? 2 : 1);
        assertEqual(
          spec.fullExpression,
          "(1d8+4)*2+" + expected[striking],
          "Striking " + striking + " full expression",
        );
      }
    });

    test("extractCritTraits reads deadly and fatal slugs from a trait string", function () {
      const extracted = extractCritTraits("deadly-d10, fatal-d12, reach", 2);
      assertEqual(extracted.deadly.die, "d10");
      assertEqual(extracted.deadly.dice, 2);
      assertEqual(extracted.fatal.die, "d12");
      assertEqual(extracted.fatal.extraDice, 1);
    });

    test("fatal-d12 replaces the base die before doubling and adds 1d12 after", function () {
      const base = buildCritDamageSpec({
        baseDamage: "1d8",
        damageBonus: 4,
        striking: 0,
        traits: ["fatal-d12"],
      });
      assertEqual(base.doubledFormula, "1d12+4");
      assertEqual(base.extraCritFormula, "1d12");
      assertEqual(base.fullExpression, "(1d12+4)*2+1d12");

      const striking = buildCritDamageSpec({
        baseDamage: "2d8",
        damageBonus: 4,
        striking: 1,
        traits: ["fatal-d12"],
      });
      assertEqual(striking.doubledFormula, "2d12+4");
      assertEqual(striking.fullExpression, "(2d12+4)*2+1d12");
    });

    test("weaponStrike stores deadly critTraits from the prepared weapon", function () {
      const system = {
        abilities: { str: { mod: 0 }, dex: { mod: 3 } },
        details: { level: { value: 1 } },
        proficiencies: { attacks: { martial: { rank: 1 } } },
        inventory: { items: [] },
      };
      const strike = PrepareData.weaponStrike(
        {
          id: "weapon-rapier",
          name: "Rapier",
          type: "weapon",
          carried: "held",
          weaponCategory: "martial",
          traits: "deadly-d8, finesse",
          baseDamage: "1d6",
          damage: "1d6",
          damageType: "piercing",
          striking: 2,
          attackBonus: 0,
          damageBonus: 0,
          potency: 0,
          handsHeld: 1,
        },
        system,
      );
      assertTrue(strike.critTraits && strike.critTraits.deadly, "deadly trait kept");
      assertEqual(strike.critTraits.deadly.die, "d8");
      assertEqual(strike.critTraits.deadly.dice, 2, "greater striking gives 2 dice");
      assertEqual(strike.baseDamage, "3d6", "striking rune adds two dice");
    });

    test("Shield Block subtracts Hardness and damages actor and shield by the remainder", function () {
      const result = resolveShieldBlock({
        incomingDamage: 12,
        actorHp: 30,
        actorMaxHp: 30,
        shield: {
          raised: true,
          hardness: 5,
          hp: { value: 20, max: 20 },
          brokenThreshold: 10,
        },
      });
      assertTrue(result.ok, "shield block resolves");
      assertEqual(result.blocked, 5);
      assertEqual(result.damageTaken, 7);
      assertEqual(result.nextActorHp, 23);
      assertEqual(result.nextShieldHp, 13);
      assertEqual(result.broken, false);
      assertEqual(result.destroyed, false);
    });

    test("Shield Block breaks the shield at or below its Broken Threshold", function () {
      const result = resolveShieldBlock({
        incomingDamage: 8,
        actorHp: 30,
        actorMaxHp: 30,
        shield: {
          raised: true,
          hardness: 5,
          hp: { value: 12, max: 20 },
          brokenThreshold: 10,
        },
      });
      assertTrue(result.ok);
      assertEqual(result.damageTaken, 3);
      assertEqual(result.nextShieldHp, 9);
      assertEqual(result.broken, true);
      assertEqual(result.destroyed, false);
    });

    test("Shield Block refuses a missing, lowered or broken shield", function () {
      assertEqual(
        resolveShieldBlock({ incomingDamage: 10, actorHp: 20, actorMaxHp: 20 }).reason,
        "no-shield",
      );
      assertEqual(
        resolveShieldBlock({
          incomingDamage: 10,
          actorHp: 20,
          actorMaxHp: 20,
          shield: {
            raised: false,
            hardness: 5,
            hp: { value: 20, max: 20 },
            brokenThreshold: 10,
          },
        }).reason,
        "shield-not-raised",
      );
      assertEqual(
        resolveShieldBlock({
          incomingDamage: 10,
          actorHp: 20,
          actorMaxHp: 20,
          shield: {
            raised: true,
            broken: true,
            hardness: 5,
            hp: { value: 5, max: 20 },
            brokenThreshold: 10,
          },
        }).reason,
        "shield-broken",
      );
    });

    test("Fast Healing keeps the highest active value and caps at max HP", function () {
      const actor = fastHealingActor([
        { key: "FastHealing", value: 2 },
        { key: "FastHealing", value: 5, type: "fast-healing" },
      ]);
      const best = extractFastHealing(actor);
      assertEqual(best.value, 5, "highest FastHealing wins");

      const tick = resolveStartOfTurnFastHealing({ actor: actor });
      assertTrue(tick.applied);
      assertEqual(tick.healed, 5);
      assertEqual(tick.previousHp, 10);
      assertEqual(tick.nextHp, 15);

      const nearMax = fastHealingActor([{ key: "FastHealing", value: 5 }], {
        hp: 18,
        max: 20,
      });
      const capped = resolveStartOfTurnFastHealing({ actor: nearMax });
      assertEqual(capped.healed, 2, "healing is capped at max HP");
      assertEqual(capped.nextHp, 20);
    });

    test("Fast Healing does not heal the dead or a 0-HP fast-healing actor", function () {
      const dead = fastHealingActor([{ key: "FastHealing", value: 5 }], {
        hp: 0,
        conditions: [{ value: "dead" }],
      });
      assertEqual(resolveStartOfTurnFastHealing({ actor: dead }).reason, "dead");

      const zeroHp = fastHealingActor([{ key: "FastHealing", value: 5 }], {
        hp: 0,
      });
      assertEqual(
        resolveStartOfTurnFastHealing({ actor: zeroHp }).reason,
        "at-zero-hp",
      );

      const fullHp = fastHealingActor([{ key: "FastHealing", value: 5 }], {
        hp: 20,
        max: 20,
      });
      assertEqual(
        resolveStartOfTurnFastHealing({ actor: fullHp }).reason,
        "full-hp",
      );
    });

    test("Regeneration heals a 0-HP actor while fast healing cannot", function () {
      const regenerating = fastHealingActor(
        [{ key: "FastHealing", value: 4, type: "regeneration" }],
        { hp: 0 },
      );
      const tick = resolveStartOfTurnFastHealing({ actor: regenerating });
      assertTrue(tick.applied, "regeneration wakes the actor");
      assertEqual(tick.healed, 4);
      assertEqual(tick.nextHp, 4);
      assertEqual(tick.type, "regeneration");
    });
  };
});
