/**
 * Phase 9.3 — Extended Rule Elements (ChoiceSet, DamageDice, Strike).
 *
 * The ready-made `Rules.RuleElementsExt` module is pure: it extracts pending
 * ChoiceSets, turns saved selections into actor RollOptions, and collects
 * DamageDice / Strike rules. The tests below exercise both the extractor and
 * the `prepareActorData` integration, including repeated preparation
 * idempotency.
 *
 * Runs in Node (`tests/run-node.js`).
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../src/Core/Rules/rule-elements-ext.js"),
      require("../src/actor/prepare-data.js"),
    );
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.TestSuites = root.PF2e.TestSuites || [];
    root.PF2e.TestSuites.push({
      name: "Core/Rules — Extended Rule Elements",
      register: factory(root.PF2ERuleElementsExt, root.PF2e.Actor.PrepareData),
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (
  RuleElementsExt,
  PrepareData,
) {
  "use strict";

  if (
    !RuleElementsExt ||
    typeof RuleElementsExt.extractChoiceSets !== "function" ||
    !PrepareData ||
    typeof PrepareData.prepareActorData !== "function"
  ) {
    throw new Error(
      "Extended rule-element tests require Rules.RuleElementsExt and Actor.PrepareData.",
    );
  }

  const {
    extractChoiceSets,
    collectChoiceRollOptions,
    collectDamageDice,
    collectRuleStrikes,
  } = RuleElementsExt;
  const {
    prepareActorData,
    activeRollOptions,
  } = PrepareData;

  const ABILITIES = {
    str: { mod: 2 },
    dex: { mod: 4 },
    con: { mod: 1 },
    int: { mod: 0 },
    wis: { mod: 0 },
    cha: { mod: 0 },
  };

  function baseSystem(overrides) {
    return {
      details: { level: { value: 1 } },
      abilities: ABILITIES,
      proficiencies: {
        attacks: { simple: 0, martial: 1, advanced: 0, unarmed: 1 },
        defenses: { unarmored: 1, light: 0, medium: 0, heavy: 0 },
        spellcasting: { rank: 0 },
      },
      inventory: { items: [] },
      strikes: [],
      ...(overrides || {}),
    };
  }

  function instinctActor(selection) {
    return {
      id: "actor-instinct",
      name: "Dragon Barbarian",
      type: "character",
      system: baseSystem({
        flags: {
          pf2e: {
            rulesSelections: selection ? { instinct: "dragon" } : {},
          },
        },
      }),
      items: [
        {
          id: "feat-instinct",
          name: "Draconic Instinct",
          type: "feat",
          system: {
            category: "class",
            rules: [
              {
                key: "ChoiceSet",
                flag: "instinct",
                prompt: "Choose a dragon instinct",
                rollOption: "barbarian:instinct",
                choices: [
                  { value: "dragon", label: "Dragon" },
                  { value: "giant", label: "Giant" },
                ],
              },
            ],
          },
        },
      ],
    };
  }

  function fireRuneActor(options) {
    const opts = options || {};
    const selection = opts.selection === undefined ? true : opts.selection;
    return {
      id: "actor-fire-rune",
      name: "Flame Warrior",
      type: "character",
      system: baseSystem({
        abilities: { ...ABILITIES, str: { mod: 4 } },
        flags: {
          pf2e: {
            rulesSelections: selection ? { instinct: "dragon" } : {},
          },
        },
      }),
      items: [
        {
          id: "feat-instinct",
          name: "Draconic Instinct",
          type: "feat",
          system: {
            category: "class",
            rules: [
              {
                key: "ChoiceSet",
                flag: "instinct",
                rollOption: "barbarian:instinct",
                choices: [{ value: "dragon", label: "Dragon" }],
              },
            ],
          },
        },
        {
          id: "rune-flaming",
          name: "Flaming Rune",
          type: "feat",
          system: {
            rules: [
              {
                key: "DamageDice",
                selector: ["strike-damage"],
                diceNumber: opts.diceNumber === undefined ? 1 : opts.diceNumber,
                dieSize: "d6",
                damageType: "fire",
                label: "Flaming",
                predicate: ["barbarian:instinct:dragon"],
              },
            ],
          },
        },
        {
          id: "weapon-longsword",
          name: "Longsword",
          type: "weapon",
          carried: "held",
          weaponCategory: "martial",
          baseDamage: "1d8",
          damageType: "slashing",
          traits: "",
          system: {},
        },
      ],
    };
  }

  function clawActor() {
    return {
      id: "actor-claws",
      name: "Clawed Beast",
      type: "character",
      system: baseSystem({
        details: { level: { value: 1 } },
        abilities: ABILITIES,
      }),
      items: [
        {
          id: "feat-claws",
          name: "Claws",
          type: "feat",
          system: {
            category: "ancestryfeature",
            rules: [
              {
                key: "Strike",
                label: "Claws",
                slug: "claws",
                category: "unarmed",
                group: "brawling",
                traits: ["agile", "finesse", "unarmed"],
                damage: {
                  base: { dice: 1, die: "d6", damageType: "slashing" },
                },
              },
            ],
          },
        },
      ],
    };
  }

  return function register(harness) {
    harness.test("ChoiceSet extracts choices and activates its rollOption", function () {
      const actor = instinctActor(false);
      actor.items[0].flags = {
        pf2e: { rulesSelections: { instinct: "dragon" } },
      };

      const choiceSets = extractChoiceSets(actor.items[0], {});
      harness.assertEqual(choiceSets.length, 1, "choice set count");
      harness.assertEqual(choiceSets[0].flag, "instinct", "flag");
      harness.assertEqual(choiceSets[0].rollOption, "barbarian:instinct", "rollOption");
      harness.assertEqual(choiceSets[0].choices.length, 2, "choice count");
      harness.assertEqual(choiceSets[0].choices[0].value, "dragon", "first choice");

      // A saved selection suppresses the prompt.
      harness.assertEqual(
        extractChoiceSets(actor.items[0], { instinct: "dragon" }).length,
        0,
        "filled choice set must not prompt",
      );

      const options = collectChoiceRollOptions(actor);
      harness.assertTrue(
        options.has("barbarian:instinct:dragon"),
        "item-level selection should emit the rollOption",
      );
      harness.assertTrue(
        options.has("instinct:dragon"),
        "item-level selection should emit its flag option",
      );

      const prepared = prepareActorData(actor).system;
      const active = activeRollOptions(prepared);
      harness.assertTrue(
        active.has("barbarian:instinct:dragon"),
        "prepared actor must expose the choice rollOption to predicates",
      );
      harness.assertTrue(
        active.has("instinct:dragon"),
        "prepared actor must expose the flag option",
      );

      // The same works when the value lives on the actor flags and the item
      // itself has no selection yet (the usual post-modal state).
      const actorFlagged = instinctActor(true);
      const preparedFlagged = prepareActorData(actorFlagged).system;
      harness.assertTrue(
        activeRollOptions(preparedFlagged).has("barbarian:instinct:dragon"),
        "actor-level selection must activate the item's rollOption",
      );
    });

    harness.test("DamageDice applies only when its predicate passes and never duplicates", function () {
      const prepared = prepareActorData(fireRuneActor()).system;
      const strike = prepared.strikes.find(
        (entry) => entry.itemId === "weapon-longsword",
      );
      harness.assertTrue(strike, "longsword strike should exist");
      harness.assertEqual(strike.damage, "1d8+4 + 1d6 [fire]", "damage formula");
      harness.assertEqual(strike.bonusDamageDice.length, 1, "bonus dice count");
      harness.assertEqual(strike.bonusDamageDice[0].damageType, "fire", "damage type");

      // Repeat preparation from the already prepared system: no duplicate dice.
      const actor = fireRuneActor();
      const once = prepareActorData(actor).system;
      const twice = prepareActorData({
        ...actor,
        system: once,
        items: actor.items,
      }).system;
      const repeated = twice.strikes.find(
        (entry) => entry.itemId === "weapon-longsword",
      );
      harness.assertEqual(repeated.damage, "1d8+4 + 1d6 [fire]", "idempotent formula");
      harness.assertEqual(repeated.bonusDamageDice.length, 1, "idempotent dice count");

      // Predicate false: no bonus dice at all.
      const disabled = prepareActorData(
        fireRuneActor({ selection: false }),
      ).system;
      const plain = disabled.strikes.find(
        (entry) => entry.itemId === "weapon-longsword",
      );
      harness.assertEqual(plain.damage, "1d8+4", "predicate false keeps base damage");
      harness.assertEqual(plain.bonusDamageDice.length, 0, "no bonus dice");
    });

    harness.test("DamageDice resolves level-scaled diceNumber formulas", function () {
      const actor = fireRuneActor({ diceNumber: "ceil(@actor.level/6)" });
      actor.system.details.level = { value: 7 };
      const prepared = prepareActorData(actor).system;
      const strike = prepared.strikes.find(
        (entry) => entry.itemId === "weapon-longsword",
      );
      harness.assertEqual(strike.damage, "1d8+4 + 2d6 [fire]", "level-scaled dice");
      harness.assertEqual(strike.bonusDamageDice[0].diceNumber, 2, "resolved dice number");
    });

    harness.test("RuleElement Strike generates an agile finesse unarmed attack", function () {
      const collected = collectRuleStrikes(clawActor().items);
      harness.assertEqual(collected.length, 1, "collected strike count");
      harness.assertEqual(collected[0].category, "unarmed", "category");
      harness.assertEqual(collected[0].damageType, "slashing", "damage type");

      const prepared = prepareActorData(clawActor()).system;
      const claws = prepared.strikes.find((entry) => entry.slug === "claws");
      harness.assertTrue(claws, "claws strike should be generated");
      harness.assertEqual(claws.source, "rule", "source");
      harness.assertEqual(claws.unarmed, true, "unarmed");
      harness.assertEqual(claws.agile, true, "agile");
      harness.assertEqual(claws.attackAbility, "dex", "finesse uses Dexterity");
      // Dex +4 + trained unarmed (level 1 + 2) = +7.
      harness.assertEqual(claws.attack, 7, "attack bonus");
      harness.assertEqual(claws.map, -4, "agile MAP");
      harness.assertEqual(claws.attackMap, 3, "second attack");
      harness.assertEqual(claws.attackMap2, -1, "third attack");
      harness.assertEqual(claws.damage, "1d6+2", "damage adds Strength");
      harness.assertEqual(claws.damageType, "slashing", "damage type");

      // The basic fist remains available alongside the generated claws.
      harness.assertTrue(
        prepared.strikes.some((entry) => entry.id === "strike-unarmed"),
        "default unarmed strike must remain",
      );

      // Repeated preparation rebuilds rather than duplicates the rule strike.
      const second = prepareActorData({
        ...clawActor(),
        system: prepared,
        items: clawActor().items,
      }).system;
      harness.assertEqual(
        second.strikes.filter((entry) => entry.source === "rule").length,
        1,
        "rule strikes must be idempotent",
      );
    });
  };
});
