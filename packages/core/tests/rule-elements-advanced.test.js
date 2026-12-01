/**
 * Phase 10.2 — Advanced Rule Elements (GrantItem, IWR, Sense, Speeds,
 * dynamic ChoiceSet config).
 *
 * The ready-made `Rules.RuleElementsAdvanced` module is pure. These tests
 * exercise the extractors directly and through `prepareActorData`, including
 * the critical idempotency contract: preparing the same actor twice must not
 * duplicate rule-derived IWR, senses or speed bonuses.
 *
 * Runs in Node (`tests/run-node.js`).
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../src/Core/Rules/rule-elements-advanced.js"),
      require("../src/Core/Rules/rule-elements-ext.js"),
      require("../src/actor/prepare-data.js"),
      require("../src/Core/Rules/token-vision.js"),
    );
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.TestSuites = root.PF2e.TestSuites || [];
    root.PF2e.TestSuites.push({
      name: "Core/Rules — Advanced Rule Elements",
      register: factory(
        root.PF2ERuleElementsAdvanced,
        root.PF2ERuleElementsExt,
        root.PF2e.Actor.PrepareData,
        root.PF2e.Core.Rules.TokenVision,
      ),
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (
  RuleElementsAdvanced,
  RuleElementsExt,
  PrepareData,
  TokenVision,
) {
  "use strict";

  if (
    !RuleElementsAdvanced ||
    typeof RuleElementsAdvanced.collectRuleIWR !== "function" ||
    !RuleElementsExt ||
    typeof RuleElementsExt.extractChoiceSets !== "function" ||
    !PrepareData ||
    typeof PrepareData.prepareActorData !== "function" ||
    !TokenVision ||
    typeof TokenVision.extractActorSenses !== "function"
  ) {
    throw new Error(
      "Advanced rule-element tests require Rules.RuleElementsAdvanced, RuleElementsExt, Actor.PrepareData and TokenVision.",
    );
  }

  const {
    DYNAMIC_CONFIGS,
    extractGrantItems,
    collectRuleIWR,
    collectRuleSenses,
    collectRuleSpeeds,
  } = RuleElementsAdvanced;
  const { extractChoiceSets } = RuleElementsExt;
  const { prepareActorData } = PrepareData;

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
      attributes: { immunities: [], weaknesses: [], resistances: [] },
      speeds: {
        land: { value: 25 },
        burrow: { value: 0 },
        climb: { value: 0 },
        fly: { value: 0 },
        swim: { value: 0 },
      },
      inventory: { items: [] },
      strikes: [],
      ...(overrides || {}),
    };
  }

  function actorWith(items, overrides) {
    return {
      id: "actor-advanced-rules",
      name: "Advanced Rules Test",
      type: "character",
      system: baseSystem(overrides),
      items: items || [],
    };
  }

  function ruleFeat(id, name, rules) {
    return {
      id,
      name,
      type: "feat",
      system: { category: "bonus", rules },
    };
  }

  function prepareTwice(actor) {
    const once = prepareActorData(actor);
    const twice = prepareActorData({
      ...actor,
      system: once.system,
      items: actor.items,
    });
    return { once: once.system, twice: twice.system };
  }

  return function register(harness) {
    harness.test("dynamic ChoiceSet config expands the canonical skill and damage lists", function () {
      const skillFeat = ruleFeat("feat-skill", "Skill Training", [
        {
          key: "ChoiceSet",
          flag: "trained-skill",
          prompt: "Choose a skill",
          choices: { config: "skills" },
        },
      ]);
      const damageFeat = ruleFeat("feat-damage", "Energy Resistance", [
        {
          key: "ChoiceSet",
          flag: "energy",
          prompt: "Choose a damage type",
          choices: { config: "damageTypes" },
        },
      ]);

      const skills = extractChoiceSets(skillFeat, {});
      harness.assertEqual(skills.length, 1, "one skill choice set");
      harness.assertEqual(skills[0].choices.length, 16, "16 canonical skills");
      harness.assertEqual(skills[0].choices.length, DYNAMIC_CONFIGS.skills.length, "config length");
      harness.assertEqual(skills[0].choices[0].value, "acrobatics", "first skill");
      harness.assertEqual(skills[0].choices[15].value, "thievery", "last skill");

      const damage = extractChoiceSets(damageFeat, {});
      harness.assertEqual(damage.length, 1, "one damage choice set");
      harness.assertEqual(damage[0].choices.length, 14, "14 damage types");
      harness.assertEqual(damage[0].choices[3].value, "fire", "fire is present");

      // A filled selection still suppresses the prompt.
      harness.assertEqual(
        extractChoiceSets(skillFeat, { "trained-skill": "stealth" }).length,
        0,
        "filled dynamic choice set must not prompt",
      );
    });

    harness.test("extractGrantItems reads GrantItem UUIDs and respects predicates", function () {
      const parent = {
        id: "feat-parent",
        name: "Parent Feat",
        type: "feat",
        system: {
          rules: [
            {
              key: "GrantItem",
              uuid: "Compendium.pf2e.feats-srd.Item.Power Attack",
              predicate: ["class:fighter"],
            },
            {
              key: "GrantItem",
              uuid: "Compendium.pf2e.feats-srd.Item.Shield Block",
              predicate: ["class:cleric"],
            },
            {
              key: "GrantItem",
              uuid: "Compendium.pf2e.actionspf2e.Item.Stride",
            },
          ],
        },
      };

      const all = extractGrantItems(parent, {}, () => true);
      harness.assertEqual(all.length, 3, "all grants");
      harness.assertEqual(all[0].slug, "Power Attack", "uuid tail becomes the search slug");
      harness.assertEqual(all[0].categoryHint, "feats", "feat category");
      harness.assertEqual(all[2].categoryHint, "actions", "action category");

      const fighterOnly = extractGrantItems(
        parent,
        {},
        (predicate) => Array.isArray(predicate) && predicate.includes("class:fighter"),
      );
      harness.assertEqual(fighterOnly.length, 2, "predicate filters grants");
      harness.assertEqual(fighterOnly[0].slug, "Power Attack", "fighter grant kept");
      harness.assertTrue(
        fighterOnly.some((grant) => grant.categoryHint === "actions"),
        "unpredicated grant is kept",
      );
      harness.assertTrue(
        !fighterOnly.some((grant) => grant.slug === "Shield Block"),
        "cleric grant removed",
      );
    });

    harness.test("collectRuleIWR resolves level formulas, keeps the highest value and is idempotent", function () {
      const items = [
        ruleFeat("feat-resistance", "Resilient Hide", [
          {
            key: "Resistance",
            type: "fire",
            value: "max(1, floor(@actor.level/2))",
          },
        ]),
        ruleFeat("feat-resistance-2", "Greater Fire Resistance", [
          { key: "Resistance", type: "fire", value: 8 },
        ]),
        ruleFeat("feat-weakness", "Cold Blooded", [
          { key: "Weakness", type: "cold", value: 5 },
        ]),
        ruleFeat("feat-immunity", "Poison Proof", [
          { key: "Immunity", type: "poison" },
        ]),
      ];
      const actor = actorWith(items, {
        details: { level: { value: 6 } },
      });

      const collected = collectRuleIWR(items, actor.system, () => true);
      harness.assertEqual(collected.resistances.length, 1, "single fire resistance");
      harness.assertEqual(collected.resistances[0].value, 8, "highest resistance wins");
      harness.assertEqual(collected.weaknesses[0].value, 5, "weakness value");
      harness.assertEqual(collected.immunities[0].type, "poison", "immunity type");
      harness.assertEqual(collected.resistances[0].source, "rule", "rule marker");

      const { once, twice } = prepareTwice(actor);
      harness.assertEqual(once.attributes.resistances.length, 1, "prepared resistance count");
      harness.assertEqual(once.attributes.resistances[0].value, 8, "prepared resistance value");
      harness.assertEqual(twice.attributes.resistances.length, 1, "idempotent resistance count");
      harness.assertEqual(twice.attributes.resistances[0].value, 8, "idempotent resistance value");
      harness.assertEqual(twice.attributes.weaknesses.length, 1, "idempotent weakness count");
      harness.assertEqual(twice.attributes.immunities.length, 1, "idempotent immunity count");

      // A stronger manual resistance survives the merge and still never duplicates.
      const manual = actorWith(items, {
        details: { level: { value: 6 } },
        attributes: {
          immunities: [],
          weaknesses: [],
          resistances: [{ type: "fire", value: 10 }],
        },
      });
      const manualTwice = prepareTwice(manual).twice;
      harness.assertEqual(manualTwice.attributes.resistances.length, 1, "manual merge count");
      harness.assertEqual(manualTwice.attributes.resistances[0].value, 10, "manual value wins");

      // Level 1 resolves max(1, floor(1/2)) to its floor of 1.
      const lowLevel = actorWith(items.slice(0, 1), { details: { level: { value: 1 } } });
      const lowPrepared = prepareActorData(lowLevel).system;
      harness.assertEqual(lowPrepared.attributes.resistances[0].value, 1, "formula floor");
    });

    harness.test("collectRuleSenses exposes Darkvision to TokenVision", function () {
      const actor = actorWith([
        ruleFeat("feat-darkvision", "Darkvision", [
          { key: "Sense", selector: "darkvision", acuity: "precise" },
        ]),
      ]);

      const collected = collectRuleSenses(actor.items, actor.system, () => true);
      harness.assertEqual(collected.length, 1, "one collected sense");
      harness.assertEqual(collected[0].type, "darkvision", "sense type");
      harness.assertEqual(collected[0].source, "rule", "rule marker");

      const { once, twice } = prepareTwice(actor);
      harness.assertEqual(once.perception.senses.length, 1, "prepared sense count");
      harness.assertEqual(once.perception.senses[0].type, "darkvision", "prepared sense type");
      harness.assertEqual(twice.perception.senses.length, 1, "idempotent sense count");

      const vision = TokenVision.extractActorSenses({ system: once });
      harness.assertTrue(vision.hasDarkvision, "TokenVision sees darkvision");
      harness.assertTrue(vision.hasLowLightVision, "darkvision implies low-light vision");
      harness.assertTrue(!vision.isBlinded, "not blinded");
    });

    harness.test("collectRuleSpeeds applies Fleet, BaseSpeed and typed non-stacking", function () {
      const items = [
        ruleFeat("feat-fleet", "Fleet", [
          {
            key: "FlatModifier",
            selector: "land-speed",
            type: "untyped",
            value: 5,
            label: "Fleet",
          },
        ]),
        ruleFeat("feat-wings", "Wings", [
          { key: "BaseSpeed", selector: "fly", value: 30 },
        ]),
        ruleFeat("feat-haste", "Haste", [
          {
            key: "FlatModifier",
            selector: "speed",
            type: "status",
            value: 10,
            label: "Haste",
          },
        ]),
        ruleFeat("feat-quicken", "Quicken", [
          {
            key: "FlatModifier",
            selector: ["all-speeds"],
            type: "status",
            value: 5,
            label: "Quicken",
          },
        ]),
      ];
      const actor = actorWith(items);

      const collected = collectRuleSpeeds(items, actor.system, () => true);
      harness.assertEqual(collected.baseSpeeds.fly, 30, "BaseSpeed collected");
      // Untyped +5 stacks, but only the best status bonus (+10) applies.
      harness.assertEqual(collected.landSpeedDelta, 15, "typed speed stacking");

      const { once, twice } = prepareTwice(actor);
      harness.assertEqual(once.derived.speeds.land.value, 40, "25 + 5 + 10");
      harness.assertEqual(once.derived.speeds.land.delta, 15, "land delta");
      harness.assertEqual(once.derived.speeds.fly.value, 30, "fly from BaseSpeed");
      harness.assertEqual(once.derived.speeds.swim.value, 0, "no swim speed");
      harness.assertEqual(once.derived.landSpeedDelta, 15, "derived delta");
      harness.assertEqual(once.derived.speedModifiers.length, 3, "speed modifiers collected");

      harness.assertEqual(twice.derived.speeds.land.value, 40, "idempotent land speed");
      harness.assertEqual(twice.derived.speeds.fly.value, 30, "idempotent fly speed");

      // A manual speed higher than BaseSpeed is preserved.
      const fast = actorWith(items, {
        speeds: {
          land: { value: 25 },
          burrow: { value: 0 },
          climb: { value: 0 },
          fly: { value: 45 },
          swim: { value: 0 },
        },
      });
      const fastPrepared = prepareActorData(fast).system;
      harness.assertEqual(fastPrepared.derived.speeds.fly.value, 45, "manual fly wins");
    });
  };
});
