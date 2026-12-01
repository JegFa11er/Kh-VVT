"use strict";

const LinkedEffects = require("../src/Core/Rules/linked-effects.js");

module.exports = function registerLinkedEffectsTests(t) {
  t.test("grapple success applies grabbed and its linked conditions", function () {
    const spec = LinkedEffects.resolveBasicActionAutomation({
      actionId: "grapple",
      outcomeKey: "success",
    });
    const result = LinkedEffects.applyLinkedEffectToActor(
      { id: "target", items: [], system: { conditions: [] } },
      spec,
      { id: "grapple-effect" },
    );

    t.assertEqual(result.parentEffect.slug, "effect-bam-grabbed");
    t.assertDeepEqual(
      result.appliedConditions.map((condition) => condition.value),
      ["grabbed", "off-guard", "immobilized"],
    );
    t.assertTrue(
      result.appliedConditions.every(
        (condition) => condition.grantedByEffectId === "grapple-effect",
      ),
    );
  });

  t.test("grapple critical success applies restrained and its linked conditions", function () {
    const spec = LinkedEffects.resolveBasicActionAutomation({
      actionId: "grapple-agile",
      outcomeKey: "critSuccess",
    });
    const result = LinkedEffects.applyLinkedEffectToActor(
      { items: [], system: { conditions: [] } },
      spec,
      { id: "restrained-effect" },
    );

    t.assertEqual(result.parentEffect.slug, "effect-bam-restrained");
    t.assertDeepEqual(
      result.appliedConditions.map((condition) => condition.value),
      ["restrained", "off-guard", "immobilized"],
    );
  });

  t.test("removing a parent cascades only its linked conditions", function () {
    const actor = {
      items: [{ id: "parent", type: "effect", slug: "effect-bam-grabbed" }],
      system: {
        conditions: [
          { value: "grabbed", grantedByEffectId: "parent" },
          { value: "off-guard", grantedByEffectId: "parent" },
          { value: "immobilized", grantedByEffectId: "parent" },
          { value: "frightened", stage: 1 },
        ],
      },
    };
    const result = LinkedEffects.removeLinkedEffectFromActor(actor, "parent");

    t.assertEqual(result.removed, true);
    t.assertEqual(result.removedConditionsCount, 3);
    t.assertEqual(result.actor.items.length, 0);
    t.assertDeepEqual(result.actor.system.conditions, [
      { value: "frightened", stage: 1 },
    ]);
  });

  t.test("demoralize stages and trip critical failure resolve to linked conditions", function () {
    const frightened1 = LinkedEffects.resolveBasicActionAutomation({
      actionId: "demoralize",
      outcomeKey: "success",
    });
    const frightened2 = LinkedEffects.resolveBasicActionAutomation({
      actionId: "demoralize",
      outcomeKey: "critSuccess",
    });
    const tripFailure = LinkedEffects.resolveBasicActionAutomation({
      actionId: "trip",
      outcomeKey: "critFailure",
    });

    t.assertEqual(frightened1.conditions[0].value, "frightened");
    t.assertEqual(frightened1.conditions[0].stage, 1);
    t.assertEqual(frightened2.conditions[0].value, "frightened");
    t.assertEqual(frightened2.conditions[0].stage, 2);
    t.assertEqual(tripFailure.target, "self");
    t.assertDeepEqual(
      tripFailure.conditions.map((condition) => condition.value),
      ["prone", "off-guard"],
    );
  });
};
