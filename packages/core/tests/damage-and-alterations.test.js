/**
 * Phase 11.3 — Damage & HP FlatModifiers, ItemAlteration / DamageAlteration
 * and two-hand-dX die switching.
 *
 * Contract covered here:
 *   - two-hand-dX replaces the base damage die before the striking rune
 *     (1d8 + two-hand-d12 + Striking => 2d12);
 *   - FlatModifier damage selectors use PF2e typed stacking (untyped stacks
 *     across sources, same-type status bonuses keep only the highest);
 *   - FlatModifier `hp` (Toughness, value "@actor.level") adds to max HP and is
 *     idempotent when the prepared system is fed back into preparation;
 *   - ItemAlteration / DamageAlteration upgrade a die at most one step,
 *     override the damage type and add traits.
 *
 * Runs in Node (`tests/run-node.js`).
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../src/Core/Rules/damage-and-alterations.js"),
      require("../src/actor/prepare-data.js"),
      require("../src/index.js"),
    );
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.TestSuites = root.PF2e.TestSuites || [];
    root.PF2e.TestSuites.push({
      name: "Core/Rules — Damage & HP FlatModifiers, Alterations & Two-Hand",
      register: factory(
        root.PF2EDamageAndAlterations,
        root.PF2e.Actor.PrepareData,
        root.PF2e,
      ),
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (
  DamageAndAlterations,
  PrepareData,
  PF2e,
) {
  "use strict";

  if (
    !DamageAndAlterations ||
    typeof DamageAndAlterations.applyTwoHandTrait !== "function" ||
    !PrepareData ||
    typeof PrepareData.prepareActorData !== "function"
  ) {
    throw new Error(
      "Damage & alterations tests require Rules.DamageAndAlterations and Actor.PrepareData.",
    );
  }

  const { prepareActorData } = PrepareData;

  const ABILITIES = {
    str: { mod: 4 },
    dex: { mod: 2 },
    con: { mod: 2 },
    int: { mod: 0 },
    wis: { mod: 0 },
    cha: { mod: 0 },
  };

  function baseSystem(overrides) {
    return {
      details: {
        level: { value: 1 },
        ancestry: { id: "ancestry-human", name: "Human", hp: 8 },
        class: { id: "class-fighter", name: "Fighter", hp: 10 },
      },
      abilities: ABILITIES,
      proficiencies: {
        attacks: { simple: 1, martial: 1, advanced: 0, unarmed: 1 },
        defenses: { unarmored: 1, light: 0, medium: 0, heavy: 0 },
        spellcasting: { rank: 0 },
      },
      inventory: { items: [] },
      strikes: [],
      ...(overrides || {}),
    };
  }

  function actorWith(items, overrides) {
    return {
      id: "actor-damage-rules",
      name: "Damage Test Actor",
      type: "character",
      system: baseSystem(overrides),
      items: items || [],
    };
  }

  function feat(id, name, rules) {
    return {
      id: id,
      name: name,
      type: "feat",
      system: { category: "class", rules: rules },
    };
  }

  function weapon(id, name, overrides) {
    return {
      id: id,
      name: name,
      type: "weapon",
      carried: "held",
      quantity: 1,
      bulk: 1,
      weaponCategory: "martial",
      handsHeld: 1,
      baseDamage: "1d8",
      damageType: "slashing",
      traits: "",
      ...(overrides || {}),
    };
  }

  function strikeFor(prepared, itemId) {
    return prepared.system.strikes.find((entry) => entry.itemId === itemId);
  }

  function unarmedFor(prepared) {
    return prepared.system.strikes.find(
      (entry) => entry.id === "strike-unarmed" || entry.unarmed === true,
    );
  }

  return function register(t) {
    // ------------------------------------------------------- two-hand-dX
    t.test("two-hand-d12 swaps the base die only while held in two hands", function () {
      const actor = actorWith([
        weapon("bastard-sword", "Bastard Sword", {
          baseDamage: "1d8",
          traits: "two-hand-d12",
          handsHeld: 1,
        }),
      ]);

      const oneHand = strikeFor(prepareActorData(actor), "bastard-sword");
      t.assertTrue(oneHand, "one-handed strike must exist");
      t.assertEqual(oneHand.damage, "1d8+4", "one hand keeps the base d8");
      t.assertEqual(oneHand.baseDamage, "1d8");
      t.assertEqual(oneHand.handsHeld, 1);
      t.assertEqual(oneHand.weaponCategory, "martial");
      t.assertEqual(oneHand.twoHandApplied, false);

      actor.items[0].handsHeld = 2;
      const twoHands = strikeFor(prepareActorData(actor), "bastard-sword");
      t.assertEqual(twoHands.damage, "1d12+4", "two hands upgrade to the d12 profile");
      t.assertEqual(twoHands.baseDamage, "1d12");
      t.assertEqual(twoHands.handsHeld, 2);
      t.assertEqual(twoHands.twoHandApplied, true);
    });

    t.test("striking rune applies after the two-hand die replacement", function () {
      const actor = actorWith([
        weapon("bastard-sword", "Bastard Sword", {
          baseDamage: "1d8",
          traits: "two-hand-d12",
          handsHeld: 2,
          striking: 1,
        }),
      ]);

      const strike = strikeFor(prepareActorData(actor), "bastard-sword");
      t.assertEqual(strike.damage, "2d12+4", "1d12 -> striking -> 2d12");
      t.assertEqual(strike.baseDamage, "2d12");
      t.assertEqual(strike.twoHandApplied, true);
    });

    // --------------------------------------------- FlatModifier on damage
    t.test("Rage + Weapon Specialization stack as untyped melee damage", function () {
      const actor = actorWith([
        weapon("longsword", "Longsword", { baseDamage: "1d8" }),
        weapon("shortbow", "Shortbow", {
          baseDamage: "1d6",
          damageType: "piercing",
          ranged: true,
          traits: "ranged",
        }),
        feat("feat-rage", "Rage", [
          {
            key: "FlatModifier",
            selector: "melee-damage",
            value: 2,
            type: "untyped",
            label: "Rage",
          },
        ]),
        feat("feat-weapon-spec", "Weapon Specialization", [
          {
            key: "FlatModifier",
            selector: "strike-damage",
            value: 2,
            type: "untyped",
            label: "Weapon Specialization",
          },
        ]),
      ]);

      const prepared = prepareActorData(actor);
      const melee = strikeFor(prepared, "longsword");
      const ranged = strikeFor(prepared, "shortbow");

      t.assertEqual(melee.damage, "1d8+8", "Str 4 + 2 + 2 untyped");
      t.assertEqual(melee.ruleDamageBonus, 4);
      t.assertEqual(melee.ruleDamageModifiers.length, 2);

      t.assertEqual(ranged.damage, "1d6+2", "Rage melee-damage must not hit ranged");
      t.assertEqual(ranged.ruleDamageBonus, 2);
      t.assertEqual(ranged.ruleDamageModifiers.length, 1);
    });

    t.test("same-type status damage bonuses keep only the highest", function () {
      const actor = actorWith(
        [
          weapon("club", "Club", { baseDamage: "1d6", damageType: "bludgeoning" }),
          feat("feat-bless", "Bless", [
            {
              key: "FlatModifier",
              selector: "strike-damage",
              value: 1,
              type: "status",
              label: "Bless",
            },
          ]),
          feat("feat-heroism", "Heroism", [
            {
              key: "FlatModifier",
              selector: "strike-damage",
              value: 2,
              type: "status",
              label: "Heroism",
            },
          ]),
        ],
        { abilities: { ...ABILITIES, str: { mod: 0 } } },
      );

      const club = strikeFor(prepareActorData(actor), "club");
      t.assertEqual(club.damage, "1d6+2");
      t.assertEqual(club.ruleDamageBonus, 2);
    });

    t.test("untyped damage bonuses stay idempotent across repeated preparation", function () {
      const actor = actorWith([
        weapon("longsword", "Longsword", { baseDamage: "1d8" }),
        feat("feat-rage", "Rage", [
          {
            key: "FlatModifier",
            selector: "melee-damage",
            value: 2,
            type: "untyped",
            label: "Rage",
          },
        ]),
      ]);

      const first = prepareActorData(actor);
      const twice = prepareActorData({
        ...actor,
        system: first.system,
        items: first.items,
      });
      const strike = strikeFor(twice, "longsword");
      t.assertEqual(strike.damage, "1d8+6", "Str 4 + 2 applied exactly once");
      t.assertEqual(strike.ruleDamageBonus, 2);
    });

    // ------------------------------------------------- FlatModifier on HP
    t.test("Toughness adds @actor.level to max HP and is idempotent", function () {
      const actor = actorWith(
        [
          feat("feat-toughness", "Toughness", [
            {
              key: "FlatModifier",
              selector: "hp",
              value: "@actor.level",
              type: "untyped",
              label: "Toughness",
            },
          ]),
        ],
        { details: { level: { value: 5 }, ancestry: { hp: 6 }, class: { hp: 10 } } },
      );

      const first = prepareActorData(actor).system;
      // 6 + (10 + Con 2) * 5 = 66, Toughness +5 = 71.
      t.assertEqual(first.attributes.hp.max, 71);
      t.assertEqual(first.derived.hp.ruleBonus, 5);

      const twice = prepareActorData({
        ...actor,
        system: first,
        items: actor.items,
      }).system;
      t.assertEqual(twice.attributes.hp.max, 71, "max HP must not stack twice");
      t.assertEqual(twice.derived.hp.ruleBonus, 5);
    });

    t.test("removing Toughness restores the base max HP", function () {
      const actor = actorWith(
        [
          feat("feat-toughness", "Toughness", [
            { key: "FlatModifier", selector: "hp", value: "@actor.level" },
          ]),
        ],
        { details: { level: { value: 3 }, ancestry: { hp: 8 }, class: { hp: 8 } } },
      );

      const withToughness = prepareActorData(actor).system;
      t.assertEqual(withToughness.attributes.hp.max, 8 + (8 + 2) * 3 + 3);

      actor.items = [];
      const withoutToughness = prepareActorData(actor).system;
      t.assertEqual(withoutToughness.attributes.hp.max, 8 + (8 + 2) * 3);
      t.assertEqual(withoutToughness.derived.hp.ruleBonus, 0);
    });

    // --------------------------------- ItemAlteration / DamageAlteration
    t.test("Powerful Fist upgrades the unarmed die from 1d4 to 1d6", function () {
      const actor = actorWith([
        feat("feat-powerful-fist", "Powerful Fist", [
          {
            key: "ItemAlteration",
            mode: "upgrade",
            property: "damage-dice-faces",
            value: 1,
            slug: "fist",
            itemCategory: "unarmed",
          },
        ]),
      ]);

      const first = prepareActorData(actor);
      const fist = unarmedFor(first);
      t.assertEqual(fist.baseDamage, "1d6");
      t.assertEqual(fist.damage, "1d6+4");

      const twice = prepareActorData({
        ...actor,
        system: first.system,
        items: first.items,
      });
      const preparedFist = unarmedFor(twice);
      t.assertEqual(preparedFist.baseDamage, "1d6", "upgrade must not compound");
    });

    t.test("two upgrade alterations on one weapon are capped at one step", function () {
      const actor = actorWith([
        weapon("longsword", "Longsword", { baseDamage: "1d8" }),
        feat("feat-deadly-simplicity", "Deadly Simplicity", [
          {
            key: "ItemAlteration",
            mode: "upgrade",
            property: "damage-dice-faces",
            value: 1,
          },
          {
            key: "DamageAlteration",
            mode: "upgrade",
            property: "damage-dice-faces",
            value: 1,
          },
        ]),
      ]);

      const strike = strikeFor(prepareActorData(actor), "longsword");
      t.assertEqual(strike.baseDamage, "1d10", "1d8 upgrades once to 1d10");
      t.assertEqual(strike.damage, "1d10+4");
    });

    t.test("an alteration can override the damage type and add a trait", function () {
      const actor = actorWith([
        weapon("longsword", "Longsword", { baseDamage: "1d8" }),
        feat("feat-flaming", "Flaming Weapon", [
          {
            key: "DamageAlteration",
            mode: "override",
            property: "damage-type",
            value: "fire",
          },
          {
            key: "ItemAlteration",
            mode: "add",
            property: "traits",
            value: "magical",
          },
        ]),
      ]);

      const strike = strikeFor(prepareActorData(actor), "longsword");
      t.assertEqual(strike.damageType, "fire");
      t.assertTrue(
        String(strike.traits).split(",").map((trait) => trait.trim()).includes("magical"),
        "magical trait must be added",
      );
    });

    t.test("the ready-made die-step helpers follow the d4..d12 ladder", function () {
      t.assertEqual(DamageAndAlterations.stepDieSize("d4"), "d6");
      t.assertEqual(DamageAndAlterations.stepDieSize("d12"), "d12");
      t.assertEqual(DamageAndAlterations.stepDieSize("d8", "downgrade"), "d6");
      t.assertEqual(DamageAndAlterations.replaceFormulaDie("2d8", "d12"), "2d12");
      const twoHand = DamageAndAlterations.applyTwoHandTrait("1d8", "two-hand-d12", 2);
      t.assertEqual(twoHand.baseDamage, "1d12");
      t.assertEqual(twoHand.appliedTwoHand, "d12");
    });

    t.test("Rules.DamageAndAlterations is exported from the public entry point", function () {
      t.assertTrue(PF2e && PF2e.Rules, "public namespace must exist");
      t.assertEqual(
        PF2e.Rules.DamageAndAlterations,
        DamageAndAlterations,
        "index.js must export the module as Rules.DamageAndAlterations",
      );
    });
  };
});
