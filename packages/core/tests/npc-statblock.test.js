/**
 * Phase 9.2 — compact NPC / Hazard statblock preparation.
 *
 * The core module is pure: it converts a Foundry-style actor document
 * (`system` + `items`) into the compact view model used by `NpcSheet`. The
 * tests below cover the fields the sheet renders and the canonical PF2e MAP
 * steps for agile (-4/-8) and normal (-5/-10) strikes.
 *
 * Runs in Node (`tests/run-node.js`).
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../src/actor/npc-statblock.js"),
    );
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.TestSuites = root.PF2e.TestSuites || [];
    root.PF2e.TestSuites.push({
      name: "Core/Actor — NPC & Hazard Statblocks",
      register: factory(root.PF2ENpcStatblock),
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (NpcStatblock) {
  "use strict";

  if (!NpcStatblock || typeof NpcStatblock.prepareNpcStatblock !== "function") {
    throw new Error("NPC statblock tests require Actor.NpcStatblock.");
  }

  const { prepareNpcStatblock, readActionGlyph } = NpcStatblock;

  function npcDocument() {
    return {
      id: "npc-1",
      name: "Ember Drake",
      type: "npc",
      img: "systems/pf2e/icons/default-icons/npc.svg",
      level: 3,
      system: {
        details: {
          level: { value: 3 },
          languages: {
            value: ["common", "draconic"],
            details: "Telepathy 100 feet",
          },
          blurb: "A compact drake statblock.",
          publicNotes: "Hoard hunter.",
        },
        traits: {
          rarity: "uncommon",
          size: { value: "lg" },
          value: ["dragon", "fire"],
        },
        attributes: {
          ac: { value: 20, details: "(22 with scales raised)" },
          hp: { value: 45, max: 60, temp: 5, details: "" },
          hardness: 4,
          immunities: [{ type: "fire", exceptions: ["magical"] }],
          weaknesses: [{ type: "cold", value: 5 }],
          resistances: [{ type: "physical", value: 3, exceptions: [] }],
          speed: {
            value: 25,
            otherSpeeds: [
              { type: "fly", value: 60 },
              { type: "swim", value: 20 },
            ],
            details: "",
          },
          stealth: { value: 4, details: "" },
        },
        saves: {
          fortitude: { value: 12, saveDetail: "+1 vs. fire" },
          reflex: { value: 10, saveDetail: "" },
          will: { value: 8, saveDetail: "" },
        },
        abilities: {
          str: { mod: 5 },
          dex: { mod: 3 },
          con: { mod: 4 },
          int: { mod: 0 },
          wis: { mod: 2 },
          cha: { mod: 1 },
        },
        perception: {
          mod: 9,
          details: "",
          senses: [
            { type: "darkvision" },
            { type: "scent", range: 30, acuity: "imprecise" },
          ],
        },
        skills: {
          stealth: { base: 7, special: ["+2 in darkness"] },
          athletics: { base: 11 },
        },
      },
      items: [
        {
          _id: "strike-agile",
          name: "Claw",
          type: "melee",
          system: {
            bonus: { value: 12 },
            traits: { value: ["agile", "finesse"] },
            damageRolls: {
              a: { damage: "2d6+5", damageType: "slashing" },
            },
            attackEffects: { value: ["grab"] },
            description: { value: "A raking claw." },
          },
        },
        {
          _id: "strike-ranged",
          name: "Javelin",
          type: "melee",
          system: {
            bonus: { value: 10 },
            traits: { value: ["thrown"] },
            damageRolls: {
              a: { damage: "1d6+4", damageType: "piercing" },
            },
            attackEffects: { value: [] },
            description: { value: "" },
          },
        },
        {
          _id: "ability-interaction",
          name: "Telepathy 100 feet",
          type: "action",
          system: {
            actionType: { value: "passive" },
            actions: { value: null },
            category: "interaction",
            traits: { value: ["aura", "mental"] },
            description: { value: "Telepathy." },
          },
        },
        {
          _id: "ability-defensive",
          name: "Reactive Strike",
          type: "action",
          system: {
            actionType: { value: "reaction" },
            actions: { value: null },
            category: "defensive",
            traits: { value: ["attack"] },
            description: { value: "Strike a moving foe." },
          },
        },
        {
          _id: "ability-offensive",
          name: "Breath Weapon",
          type: "action",
          system: {
            actionType: { value: "action" },
            actions: { value: 2 },
            category: "offensive",
            traits: { value: ["fire"] },
            description: { value: "Breathe fire." },
          },
        },
        {
          _id: "entry-1",
          name: "Arcane Innate Spells",
          type: "spellcastingEntry",
          system: {
            spelldc: { dc: 20, value: 12 },
            tradition: { value: "arcane" },
            prepared: { value: "innate" },
          },
        },
        {
          _id: "spell-1",
          name: "Produce Flame",
          type: "spell",
          system: {
            location: { value: "entry-1" },
            level: { value: 2 },
            time: { value: "2" },
            traits: { value: ["fire"] },
            defense: { save: { statistic: "reflex" } },
            description: { value: "A flame appears." },
          },
        },
        {
          _id: "equipment-1",
          name: "Scale Mail",
          type: "armor",
          system: { quantity: 1, description: { value: "" } },
        },
      ],
    };
  }

  function hazardDocument() {
    return {
      id: "hazard-1",
      name: "Poisoned Dart Gallery",
      type: "hazard",
      system: {
        details: {
          level: { value: 2 },
          isComplex: true,
          disable: "Thievery DC 18 to plug the dart holes.",
          routine: "The trap fires a dart at the nearest creature.",
          reset: "The trap resets after 1 hour.",
          description: "A hidden gallery of poisoned dart launchers.",
        },
        traits: {
          rarity: "rare",
          size: { value: "med" },
          value: ["trap", "mechanical"],
        },
        attributes: {
          ac: { value: 18, details: "" },
          hp: { value: 30, max: 30, temp: 0, details: "" },
          hardness: 8,
          stealth: { value: 5, details: "Trained" },
          speed: { value: 0, otherSpeeds: [] },
        },
        saves: {
          fortitude: { value: 9 },
          reflex: { value: 11 },
          will: { value: 6 },
        },
        perception: { mod: 7, senses: [] },
        skills: {},
      },
      items: [],
    };
  }

  function register(harness) {
    const {
      test,
      assertEqual,
      assertDeepEqual,
      assertTrue,
    } = harness;

    test("readActionGlyph maps PF2e action costs and reactions", function () {
      assertEqual(
        readActionGlyph({ system: { actionType: { value: "action" }, actions: { value: 2 } } }),
        "2",
      );
      assertEqual(
        readActionGlyph({ system: { actionType: { value: "reaction" }, actions: { value: null } } }),
        "R",
      );
      assertEqual(
        readActionGlyph({ system: { actionType: { value: "free" }, actions: { value: null } } }),
        "F",
      );
      assertEqual(
        readActionGlyph({ system: { actionType: { value: "passive" }, actions: { value: null } } }),
        null,
      );
    });

    test("full NPC document parses identity, defences, senses and skills", function () {
      const npc = prepareNpcStatblock(npcDocument());

      assertEqual(npc.id, "npc-1");
      assertEqual(npc.name, "Ember Drake");
      assertEqual(npc.actorType, "npc");
      assertEqual(npc.isHazard, false);
      assertEqual(npc.level, 3);
      assertEqual(npc.rarity, "uncommon");
      assertEqual(npc.size, "lg");
      assertDeepEqual(npc.traits, ["dragon", "fire"]);

      assertEqual(npc.ac.value, 20);
      assertEqual(npc.ac.details, "(22 with scales raised)");
      assertEqual(npc.hp.value, 45);
      assertEqual(npc.hp.max, 60);
      assertEqual(npc.hp.temp, 5);
      assertEqual(npc.hardness, 4);

      assertEqual(npc.saves.fortitude.value, 12);
      assertEqual(npc.saves.fortitude.detail, "+1 vs. fire");
      assertEqual(npc.saves.reflex.value, 10);
      assertEqual(npc.saves.will.value, 8);

      assertEqual(npc.abilities.str, 5);
      assertEqual(npc.abilities.dex, 3);
      assertEqual(npc.abilities.con, 4);

      assertEqual(npc.perception.mod, 9);
      assertEqual(npc.perception.senses.length, 2);
      assertEqual(npc.perception.senses[0].type, "darkvision");
      assertEqual(npc.perception.senses[1].type, "scent");
      assertEqual(npc.perception.senses[1].range, 30);
      assertEqual(npc.perception.senses[1].acuity, "imprecise");

      assertDeepEqual(npc.languages.list, ["common", "draconic"]);
      assertEqual(npc.languages.details, "Telepathy 100 feet");

      assertDeepEqual(
        npc.skills.map((skill) => [skill.slug, skill.mod]),
        [
          ["athletics", 11],
          ["stealth", 7],
        ],
      );
      assertDeepEqual(npc.skills[1].special, ["+2 in darkness"]);
    });

    test("IWR lists, speeds and equipment are normalized", function () {
      const npc = prepareNpcStatblock(npcDocument());

      assertDeepEqual(npc.immunities, [
        { type: "fire", value: null, exceptions: ["magical"] },
      ]);
      assertDeepEqual(npc.weaknesses, [
        { type: "cold", value: 5, exceptions: [] },
      ]);
      assertDeepEqual(npc.resistances, [
        { type: "physical", value: 3, exceptions: [] },
      ]);

      assertEqual(npc.speed.land, 25);
      assertDeepEqual(npc.speed.other, [
        { type: "fly", value: 60 },
        { type: "swim", value: 20 },
      ]);
      assertDeepEqual(npc.equipment, [
        {
          id: "equipment-1",
          name: "Scale Mail",
          type: "armor",
          quantity: 1,
          description: "",
        },
      ]);
    });

    test("agile strikes use -4/-8 MAP and normal strikes use -5/-10", function () {
      const npc = prepareNpcStatblock(npcDocument());

      assertEqual(npc.strikes.length, 2);
      const claw = npc.strikes[0];
      assertEqual(claw.name, "Claw");
      assertEqual(claw.kind, "melee");
      assertEqual(claw.bonus, 12);
      assertEqual(claw.map2, 8);
      assertEqual(claw.map3, 4);
      assertEqual(claw.isAgile, true);
      assertDeepEqual(claw.damageRolls, [
        { formula: "2d6+5", damageType: "slashing", category: null },
      ]);
      assertDeepEqual(claw.attackEffects, ["grab"]);

      const javelin = npc.strikes[1];
      assertEqual(javelin.kind, "ranged");
      assertEqual(javelin.bonus, 10);
      assertEqual(javelin.map2, 5);
      assertEqual(javelin.map3, 0);
      assertEqual(javelin.isAgile, false);
    });

    test("abilities split into interaction, defensive and offensive groups", function () {
      const npc = prepareNpcStatblock(npcDocument());

      assertEqual(npc.interactionAbilities.length, 1);
      assertEqual(npc.interactionAbilities[0].name, "Telepathy 100 feet");
      assertEqual(npc.interactionAbilities[0].glyph, null);

      assertEqual(npc.defensiveAbilities.length, 1);
      assertEqual(npc.defensiveAbilities[0].name, "Reactive Strike");
      assertEqual(npc.defensiveAbilities[0].glyph, "R");

      assertEqual(npc.offensiveAbilities.length, 1);
      assertEqual(npc.offensiveAbilities[0].name, "Breath Weapon");
      assertEqual(npc.offensiveAbilities[0].glyph, "2");
      assertDeepEqual(npc.offensiveAbilities[0].traits, ["fire"]);
      assertEqual(npc.offensiveAbilities[0].description, "Breathe fire.");
    });

    test("spellcasting entries expose DC, attack bonus and linked spells", function () {
      const npc = prepareNpcStatblock(npcDocument());

      assertEqual(npc.spellcasting.length, 1);
      const entry = npc.spellcasting[0];
      assertEqual(entry.id, "entry-1");
      assertEqual(entry.tradition, "arcane");
      assertEqual(entry.preparedType, "innate");
      assertEqual(entry.dc, 20);
      assertEqual(entry.attack, 12);
      assertEqual(entry.spells.length, 1);
      assertEqual(entry.spells[0].name, "Produce Flame");
      assertEqual(entry.spells[0].rank, 2);
      assertEqual(entry.spells[0].glyph, "2");
    });

    test("hazard document carries hardness, stealth DC, disable, routine and reset", function () {
      const hazard = prepareNpcStatblock(hazardDocument());

      assertEqual(hazard.actorType, "hazard");
      assertEqual(hazard.isHazard, true);
      assertEqual(hazard.level, 2);
      assertEqual(hazard.rarity, "rare");
      assertEqual(hazard.ac.value, 18);
      assertEqual(hazard.hp.max, 30);
      assertEqual(hazard.hardness, 8);

      assertTrue(hazard.hazard);
      assertEqual(hazard.hazard.isComplex, true);
      assertEqual(hazard.hazard.stealthMod, 5);
      assertEqual(hazard.hazard.stealthDc, 15);
      assertEqual(hazard.hazard.stealthDetails, "Trained");
      assertEqual(
        hazard.hazard.disable,
        "Thievery DC 18 to plug the dart holes.",
      );
      assertEqual(
        hazard.hazard.routine,
        "The trap fires a dart at the nearest creature.",
      );
      assertEqual(hazard.hazard.reset, "The trap resets after 1 hour.");
      assertEqual(
        hazard.hazard.description,
        "A hidden gallery of poisoned dart launchers.",
      );
      assertEqual(hazard.speed.land, 0);
    });
  }

  return register;
});
