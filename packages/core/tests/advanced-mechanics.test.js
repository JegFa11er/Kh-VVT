/**
 * Phase 11.5 — Advanced Mechanics (Heightening, Crit Specialization, Assurance,
 * Roll Notes, BattleForm and extended predicates).
 *
 * Exercises the ready-made `Rules.AdvancedMechanics` module without rewriting
 * its formulas, plus the `prepare-data.js` integration (BattleForm overrides
 * and the `self:` / `target:` predicate namespaces).
 *
 * Runs in Node (`tests/run-node.js`).
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../src/Core/Rules/advanced-mechanics.js"),
      require("../src/actor/prepare-data.js"),
    );
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.TestSuites = root.PF2e.TestSuites || [];
    root.PF2e.TestSuites.push({
      name: "Core/Rules — Advanced Mechanics",
      register: factory(root.PF2EAdvancedMechanics, root.PF2e.Actor.PrepareData),
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (
  AdvancedMechanics,
  PrepareData,
) {
  "use strict";

  if (
    !AdvancedMechanics ||
    typeof AdvancedMechanics.heightenSpellDamage !== "function" ||
    !PrepareData ||
    typeof PrepareData.prepareActorData !== "function"
  ) {
    throw new Error(
      "Advanced-mechanics tests require Rules.AdvancedMechanics and Actor.PrepareData.",
    );
  }

  const {
    addDiceFormula,
    heightenSpellDamage,
    getCriticalSpecialization,
    collectRollNotes,
    resolveAssuranceTotal,
    extractBattleForm,
  } = AdvancedMechanics;
  const { prepareActorData, rulePredicatesPass } = PrepareData;

  // -------------------------------------------------------------------------
  // Heightening
  // -------------------------------------------------------------------------

  function fireball(rank) {
    return {
      id: "fireball",
      name: "Fireball",
      level: rank,
      rank: rank,
      system: {
        level: { value: rank },
        damage: { "0": { formula: "6d6", type: "fire" } },
        heightening: {
          type: "interval",
          interval: 1,
          damage: { "0": "2d6" },
        },
      },
    };
  }

  function fixedHeightenSpell(rank) {
    return {
      id: "heal",
      name: "Heal",
      level: rank,
      rank: rank,
      system: {
        level: { value: rank },
        damage: { "0": { formula: "1d8", type: "vitality" } },
        heightening: {
          type: "fixed",
          levels: {
            2: { damage: { "0": "2d8" } },
            4: { damage: { "0": "4d8" } },
          },
        },
      },
    };
  }

  // -------------------------------------------------------------------------
  // BattleForm actor fixtures
  // -------------------------------------------------------------------------

  function baseSystem() {
    return {
      details: { level: { value: 3 } },
      abilities: {
        str: { mod: 2 },
        dex: { mod: 1 },
        con: { mod: 1 },
        int: { mod: 0 },
        wis: { mod: 0 },
        cha: { mod: 0 },
      },
      proficiencies: {
        attacks: { simple: 0, martial: 0, advanced: 0, unarmed: 1 },
        defenses: { unarmored: 1, light: 0, medium: 0, heavy: 0 },
      },
      inventory: { items: [] },
      strikes: [],
    };
  }

  function battleFormActor(withEffect) {
    const items = [];
    if (withEffect) {
      items.push({
        id: "effect-battle-form",
        name: "Animal Form",
        type: "effect",
        system: {
          rules: [
            {
              key: "BattleForm",
              label: "Animal Form",
              overrides: {
                armorClass: { modifier: 25 },
                speeds: { land: 40, fly: 30 },
                strikes: {
                  jaws: {
                    label: "Jaws",
                    damage: { dice: 2, die: "d8", damageType: "piercing" },
                    traits: ["agile"],
                  },
                },
              },
            },
          ],
        },
      });
    }
    return { name: "Test", type: "character", system: baseSystem(), items };
  }

  return function register(harness) {
    const { test, assertEqual, assertDeepEqual, assertTrue } = harness;

    test("addDiceFormula folds the interval increment into the base dice", function () {
      assertEqual(addDiceFormula("6d6", "2d6", 2), "10d6");
      assertEqual(addDiceFormula("2d8+4", "1d8+2", 1), "3d8+6");
      assertEqual(addDiceFormula("6d6", "2d6", 0), "6d6");
    });

    test("heightenSpellDamage: Fireball (rank 3) cast at rank 5 -> 10d6", function () {
      const result = heightenSpellDamage(fireball(3), 5);
      assertEqual(result.formula, "10d6");
      assertEqual(result.damageType, "fire");
      assertEqual(result.heightened, true);
    });

    test("heightenSpellDamage: no heightening below the base rank", function () {
      const result = heightenSpellDamage(fireball(3), 3);
      assertEqual(result.formula, "6d6");
      assertEqual(result.heightened, false);
    });

    test("heightenSpellDamage: fixed heightening picks the nearest level", function () {
      const result = heightenSpellDamage(fixedHeightenSpell(1), 4);
      assertEqual(result.formula, "4d8");
      assertEqual(result.heightened, true);
    });

    // -------------------------------------------------------------------------
    // Critical specialization
    // -------------------------------------------------------------------------

    test("getCriticalSpecialization: sword -> off-guard", function () {
      const spec = getCriticalSpecialization("sword");
      assertEqual(spec.condition, "off-guard");
      assertEqual(spec.saveType, null);
    });

    test("getCriticalSpecialization: knife -> 1d6+2 persistent bleed", function () {
      const spec = getCriticalSpecialization("knife", 2);
      assertTrue(spec.textRu.indexOf("1d6+2") !== -1);
      assertEqual(spec.condition, "persistent-damage");
    });

    test("getCriticalSpecialization: hammer -> fortitude save, prone", function () {
      const spec = getCriticalSpecialization("hammer");
      assertEqual(spec.saveType, "fortitude");
      assertEqual(spec.condition, "prone");
    });

    test("getCriticalSpecialization: unknown group -> null", function () {
      assertEqual(getCriticalSpecialization("not-a-group"), null);
    });

    // -------------------------------------------------------------------------
    // Assurance (SubstituteRoll)
    // -------------------------------------------------------------------------

    test("resolveAssuranceTotal: level 5 Expert -> 10 + 9 = 19, ignores Str", function () {
      const actor = {
        system: {
          details: { level: { value: 5 } },
          abilities: { str: { mod: 4 } },
          skills: { athletics: { rank: 2, itemBonus: 3 } },
        },
      };
      const result = resolveAssuranceTotal(actor, "athletics");
      assertEqual(result.proficiencyBonus, 9);
      assertEqual(result.total, 19);
    });

    test("resolveAssuranceTotal: untrained -> exactly 10", function () {
      const actor = {
        system: {
          details: { level: { value: 7 } },
          skills: { acrobatics: { rank: 0 } },
        },
      };
      assertEqual(resolveAssuranceTotal(actor, "acrobatics").total, 10);
    });

    // -------------------------------------------------------------------------
    // Roll Notes
    // -------------------------------------------------------------------------

    function notesActor() {
      return {
        items: [
          {
            id: "feat-1",
            name: "Feat",
            system: {
              rules: [
                {
                  key: "Note",
                  selector: "athletics",
                  title: "Athletics note",
                  text: "On a success, shove.",
                  predicate: ["self:condition:frightened"],
                },
                {
                  key: "Note",
                  selector: "all",
                  title: "Global",
                  text: "Global note.",
                },
              ],
            },
          },
        ],
      };
    }

    test("collectRollNotes: selector + all, predicate gating", function () {
      const all = collectRollNotes(notesActor(), "athletics", () => true);
      assertEqual(all.length, 2);
      const gated = collectRollNotes(notesActor(), "athletics", () => false);
      assertEqual(gated.length, 1);
      assertEqual(gated[0].title, "Global");
    });

    // -------------------------------------------------------------------------
    // BattleForm + extended predicates
    // -------------------------------------------------------------------------

    test("extractBattleForm: reads the active BattleForm rule", function () {
      const form = extractBattleForm({ items: battleFormActor(true).items }, () => true);
      assertEqual(form.ac, 25);
      assertEqual(form.label, "Animal Form");
      assertEqual(form.strikes.jaws.label, "Jaws");
    });

    test("prepareActorData: BattleForm overrides AC, speeds and strikes", function () {
      const prepared = prepareActorData(battleFormActor(true));
      assertEqual(prepared.system.attributes.ac.value, 25);
      assertEqual(prepared.system.derived.armorClass.value, 25);
      assertEqual(prepared.system.derived.speeds.land.value, 40);
      assertEqual(prepared.system.derived.speeds.fly.value, 30);
      assertEqual(prepared.system.strikes[0].source, "battle-form");
      assertEqual(prepared.system.strikes[0].name, "Jaws");
    });

    test("prepareActorData: removing the effect restores baseline AC", function () {
      const withForm = prepareActorData(battleFormActor(true));
      const withoutForm = prepareActorData(battleFormActor(false));
      assertTrue(withForm.system.attributes.ac.value !== withoutForm.system.attributes.ac.value);
      assertTrue(withForm.system.strikes[0].source === "battle-form");
      assertTrue(withoutForm.system.strikes.every((strike) => strike.source !== "battle-form"));
    });

    test("rulePredicatesPass: self:condition:<slug>", function () {
      const system = { conditions: [{ value: "frightened", value2: 2 }] };
      assertTrue(rulePredicatesPass(["self:condition:frightened"], system, null));
      assertTrue(!rulePredicatesPass(["self:condition:prone"], system, null));
    });

    test("rulePredicatesPass: self:effect:<slug>", function () {
      const system = {
        effects: [{ name: "Battle Form", slug: "battle-form" }],
        effectSlugs: ["haste"],
      };
      assertTrue(rulePredicatesPass(["self:effect:battle-form"], system, null));
      assertTrue(rulePredicatesPass(["self:effect:haste"], system, null));
      assertTrue(!rulePredicatesPass(["self:effect:fly"], system, null));
    });

    test("rulePredicatesPass: target:trait:<slug> and target:condition:<slug>", function () {
      const system = {};
      const target = {
        traits: ["undead", "mindless"],
        conditions: [{ value: "off-guard" }],
      };
      assertTrue(
        rulePredicatesPass(["target:trait:undead"], system, null, target),
      );
      assertTrue(
        rulePredicatesPass(["target:condition:off-guard"], system, null, target),
      );
      assertTrue(
        !rulePredicatesPass(["target:trait:dragon"], system, null, target),
      );
      // Without a target context the namespace never matches.
      assertTrue(!rulePredicatesPass(["target:trait:undead"], system, null));
    });
  };
});
