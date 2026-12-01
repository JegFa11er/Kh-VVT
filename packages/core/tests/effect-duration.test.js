/**
 * Phase 11.2 — Effect duration ticking (PF2e Player Core / Foundry effect
 * document model). Pure and deterministic: the module never touches DOM,
 * clocks or the random source, so every case below is exact.
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../src/Core/Rules/effect-duration.js"),
    );
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.TestSuites = root.PF2e.TestSuites || [];
    root.PF2e.TestSuites.push({
      name: "Core/Rules — Effect Durations",
      register: factory(root.PF2EEffectDuration),
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (EffectDuration) {
  "use strict";

  if (!EffectDuration) {
    throw new Error("Effect duration tests require the EffectDuration module.");
  }

  return function registerEffectDurationTests(t) {
    // ------------------------------------------------ createActorEffectFromDocument
    t.test("createActorEffectFromDocument preserves rules[] and counts rounds", function () {
      const effect = EffectDuration.createActorEffectFromDocument({
        id: "bless",
        name: "Bless",
        slug: "bless",
        img: "systems/pf2e/icons/spells/bless.webp",
        level: 1,
        system: {
          duration: { value: 3, unit: "rounds", expiry: "turn-start" },
          rules: [
            { key: "FlatModifier", selector: "attack", value: 1, type: "status" },
          ],
        },
      });

      t.assertEqual(effect.type, "effect");
      t.assertEqual(effect.name, "Bless");
      t.assertEqual(effect.remainingRounds, 3, "rounds are copied verbatim");
      t.assertDeepEqual(effect.system.duration, {
        value: 3,
        unit: "rounds",
        expiry: "turn-start",
        sustained: false,
      });
      t.assertTrue(Array.isArray(effect.system.rules), "rules[] survives the clone");
      t.assertEqual(effect.system.rules.length, 1);
      t.assertEqual(effect.system.rules[0].key, "FlatModifier");
      t.assertTrue(effect.id.startsWith("effect-"), "id is a stable effect-… slug");
    });

    t.test("minutes convert to rounds at 1 minute = 10 rounds", function () {
      const effect = EffectDuration.createActorEffectFromDocument({
        name: "Light",
        system: { duration: { value: 1, unit: "minutes" } },
      });
      t.assertEqual(effect.remainingRounds, 10);
    });

    t.test("unlimited and encounter effects have no remaining rounds", function () {
      const unlimited = EffectDuration.createActorEffectFromDocument({
        name: "Darkvision",
        system: { duration: { value: 0, unit: "unlimited" } },
      });
      const encounter = EffectDuration.createActorEffectFromDocument({
        name: "Inspire Courage",
        system: { duration: { value: 1, unit: "encounter" } },
      });
      t.assertEqual(unlimited.remainingRounds, null);
      t.assertEqual(encounter.remainingRounds, null);
    });

    // ------------------------------------------------------ computeInitialRounds
    t.test("computeInitialRounds maps rounds/minutes and rejects the rest", function () {
      t.assertEqual(
        EffectDuration.computeInitialRounds({ value: 2, unit: "rounds" }),
        2,
      );
      t.assertEqual(
        EffectDuration.computeInitialRounds({ value: 2, unit: "minutes" }),
        20,
      );
      t.assertEqual(
        EffectDuration.computeInitialRounds({ value: 8, unit: "hours" }),
        null,
      );
      t.assertEqual(
        EffectDuration.computeInitialRounds({ value: 1, unit: "unlimited" }),
        null,
      );
      t.assertEqual(EffectDuration.computeInitialRounds(null), null);
    });

    // ---------------------------------------------------------- tickActorEffects
    function actorWithEffects(effects) {
      return { items: effects };
    }

    function roundsEffect(id, name, unit, value, expiry) {
      return {
        id: id,
        name: name,
        type: "effect",
        remainingRounds: EffectDuration.computeInitialRounds({
          value: value,
          unit: unit,
        }),
        system: {
          duration: { value: value, unit: unit, expiry: expiry, sustained: false },
        },
      };
    }

    t.test("turn-start tick decrements turn-start effects to expiry", function () {
      const actor = actorWithEffects([
        roundsEffect("e-bless", "Bless", "rounds", 2, "turn-start"),
      ]);

      const first = EffectDuration.tickActorEffects({ actor: actor, timing: "turn-start" });
      t.assertTrue(first.changed);
      t.assertEqual(first.updatedItems.length, 1);
      t.assertEqual(first.updatedItems[0].remainingRounds, 1, "2 -> 1");
      t.assertEqual(first.expiredEffects.length, 0);

      const second = EffectDuration.tickActorEffects({
        actor: { items: first.updatedItems },
        timing: "turn-start",
      });
      t.assertTrue(second.changed);
      t.assertEqual(second.updatedItems.length, 0, "effect removed at 0");
      t.assertEqual(second.expiredEffects.length, 1);
      t.assertEqual(second.expiredEffects[0].id, "e-bless");
      t.assertEqual(second.expiredEffects[0].name, "Bless");
    });

    t.test("turn-start tick ignores turn-end and unlimited effects", function () {
      const actor = actorWithEffects([
        roundsEffect("e-end", "Raise Shield", "rounds", 1, "turn-end"),
        { id: "e-forever", name: "Darkvision", type: "effect", remainingRounds: null, system: { duration: { value: 0, unit: "unlimited", expiry: "turn-start" } } },
      ]);

      const result = EffectDuration.tickActorEffects({ actor: actor, timing: "turn-start" });
      t.assertEqual(result.changed, false, "nothing with turn-start expiry ticks");
      t.assertEqual(result.updatedItems.length, 2, "both effects are preserved untouched");
      t.assertEqual(result.expiredEffects.length, 0);
    });

    t.test("turn-end tick decrements only turn-end effects", function () {
      const actor = actorWithEffects([
        roundsEffect("e-bless", "Bless", "rounds", 2, "turn-start"),
        roundsEffect("e-shield", "Raise Shield", "rounds", 1, "turn-end"),
      ]);

      const result = EffectDuration.tickActorEffects({ actor: actor, timing: "turn-end" });
      t.assertTrue(result.changed);
      // Bless (turn-start) survives untouched; Raise Shield expires.
      t.assertEqual(result.updatedItems.length, 1);
      t.assertEqual(result.updatedItems[0].id, "e-bless");
      t.assertEqual(result.updatedItems[0].remainingRounds, 2);
      t.assertEqual(result.expiredEffects.length, 1);
      t.assertEqual(result.expiredEffects[0].id, "e-shield");
    });

    t.test("tickActorEffects leaves non-effect items intact", function () {
      const actor = actorWithEffects([
        { id: "weapon-1", name: "Longsword", type: "weapon", system: {} },
      ]);
      const result = EffectDuration.tickActorEffects({ actor: actor, timing: "turn-start" });
      t.assertEqual(result.changed, false);
      t.assertEqual(result.updatedItems.length, 1);
      t.assertEqual(result.updatedItems[0].id, "weapon-1");
    });
  };
});
