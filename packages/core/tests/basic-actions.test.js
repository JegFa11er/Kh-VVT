/**
 * Phase 10.1 — PF2e Remastered basic-action macros.
 *
 * Contract covered here:
 *   - the authored action list keeps all three categories and unique ids;
 *   - skill/perception modifiers come from the acting actor;
 *   - target DCs are `10 + save/skill/perception modifier` of the target;
 *   - degrees of success use the PF2e ±10 thresholds and Nat 20/1 shifts.
 *
 * Runs in Node (`tests/run-node.js`).
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("../src/Core/Rules/basic-actions.js"));
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.TestSuites = root.PF2e.TestSuites || [];
    root.PF2e.TestSuites.push({
      name: "Core/Rules — Basic Action Macros",
      register: factory(root.PF2EBasicActions),
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (BasicActions) {
  "use strict";

  if (!BasicActions) {
    throw new Error("Basic action tests require the core module.");
  }

  const {
    BASIC_ACTIONS,
    getBasicActionOutcomes,
    getActionById,
    getActorSkillData,
    getTargetDC,
    resolveBasicActionCheck,
  } = BasicActions;

  function targetActor() {
    return {
      system: {
        saves: {
          fortitude: { mod: 8 },
          reflex: { mod: 3 },
          will: { mod: -1 },
        },
        perception: { mod: 6 },
        skills: {
          deception: { mod: 4 },
        },
      },
    };
  }

  return function register(harness) {
    const test = harness.test;
    const assertEqual = harness.assertEqual;
    const assertDeepEqual = harness.assertDeepEqual;
    const assertTrue = harness.assertTrue;

    test("the authored list keeps Encounter, Exploration and Downtime categories", function () {
      const categories = new Set(BASIC_ACTIONS.map(function (action) {
        return action.category;
      }));
      assertTrue(categories.has("encounter"), "encounter category is present");
      assertTrue(categories.has("exploration"), "exploration category is present");
      assertTrue(categories.has("downtime"), "downtime category is present");
      assertEqual(categories.size, 3, "no unknown categories");

      const ids = BASIC_ACTIONS.map(function (action) {
        return action.id;
      });
      assertEqual(new Set(ids).size, ids.length, "action ids are unique");
      assertTrue(getActionById("grapple") !== null, "grapple exists");
      assertEqual(getActionById("does-not-exist"), null);
    });

    test("Encounter actions use the exact authored BAM order and all 40 entries", function () {
      const expectedIds = [
        "escape", "escape-agile", "raise-shield", "take-cover", "recall-knowledge",
        "balance", "tumble-through", "grapple", "grapple-agile", "climb",
        "trip", "trip-agile", "force-open", "force-open-agile", "reposition",
        "reposition-agile", "swim", "high-jump", "long-jump", "disarm",
        "disarm-agile", "shove", "shove-agile", "pick-lock", "palm-object",
        "disable-device", "steal", "seek", "sense-motive", "demoralize",
        "lie", "create-diversion-gestures", "create-diversion-words",
        "create-diversion-trick", "feint", "command-animal", "sneak", "hide",
        "point-out", "drop-prone",
      ];
      const expectedRussianNames = [
        "(БАЗ) Вырваться (Атлетика)",
        "(БАЗ) Вырваться (Атлетика) (Быстрое)",
        "(БАЗ) Поднять щит",
        "(БАЗ) Укрыться",
        "(МАК) Вспомнить информацию",
        "АКР: Балансировать",
        "АКР: Проскочить",
        "АТЛ: Захватить",
        "АТЛ: Захватить (Быстрое)",
        "АТЛ: Карабкаться",
        "АТЛ: Опрокинуть",
        "АТЛ: Опрокинуть (Быстрое)",
        "АТЛ: Открыть силой",
        "АТЛ: Открыть силой (Быстрое)",
        "АТЛ: Перестановка",
        "АТЛ: Перестановка (Быстрое)",
        "АТЛ: Плыть",
        "АТЛ: Прыжок в высоту",
        "АТЛ: Прыжок в длину",
        "АТЛ: Разоружить",
        "АТЛ: Разоружить (Быстрое)",
        "АТЛ: Толкнуть",
        "АТЛ: Толкнуть (Быстрое)",
        "ВОР: Вскрытие замка",
        "ВОР: Ловкость рук",
        "ВОР: Отключение устройства",
        "ВОР: Украсть",
        "ВОС: Поиск",
        "ВОС: Понять намерение",
        "ЗАП: Деморализовать",
        "ОБМ: Лгать",
        "ОБМ: Отвлечь внимание (Жесты)",
        "ОБМ: Отвлечь внимание (Слова)",
        "ОБМ: Отвлечь внимание (Трюк)",
        "ОБМ: Финт",
        "ПРД: Команда животному",
        "СКР: Красться",
        "СКР: Спрятаться",
        "Указать",
        "Упасть ничком",
      ];
      const encounter = BASIC_ACTIONS.filter(function (action) {
        return action.category === "encounter";
      });
      assertEqual(encounter.length, 40, "encounter contains exactly 40 buttons");
      assertDeepEqual(encounter.map(function (action) {
        return action.id;
      }), expectedIds, "encounter actions keep the requested row/column order");
      assertDeepEqual(encounter.map(function (action) {
        return action.nameRu;
      }), expectedRussianNames, "encounter labels match the requested Russian list");
      for (const action of encounter) {
        assertTrue(Boolean(action.nameRu && action.nameRu.trim()), action.id + " has a Russian name");
        assertTrue(Boolean(action.nameEn && action.nameEn.trim()), action.id + " has an English name");
      }
    });

    test("every authored action has localized rules outcomes in Russian and English", function () {
      const outcomeKeys = ["critSuccess", "success", "failure", "critFailure"];
      for (const action of BASIC_ACTIONS) {
        const outcomes = getBasicActionOutcomes(action.id);
        assertTrue(outcomes !== null, action.id + " has outcome data");
        for (const language of ["ru", "en"]) {
          const localized = outcomes[language];
          assertTrue(Boolean(localized && localized.summary.trim()), action.id + " has " + language + " summary");
          for (const key of outcomeKeys) {
            assertTrue(Boolean(localized[key] && localized[key].trim()), action.id + " has " + language + " " + key + " text");
          }
        }
      }
      assertEqual(getBasicActionOutcomes("not-an-action"), null);
    });

    test("Attack maneuvers expose MAP and non-Attack actions do not", function () {
      for (const id of ["grapple", "trip", "shove", "disarm", "reposition", "escape", "force-open"]) {
        assertEqual(getActionById(id).hasMap, true, id + " has MAP");
        assertDeepEqual(getActionById(id).mapPenalties, [-5, -10], id + " uses standard MAP");
      }
      for (const id of ["escape-agile", "grapple-agile", "trip-agile", "force-open-agile", "reposition-agile", "disarm-agile", "shove-agile"]) {
        assertEqual(getActionById(id).hasMap, true, id + " has MAP");
        assertEqual(getActionById(id).agile, true, id + " is marked Agile");
        assertDeepEqual(getActionById(id).mapPenalties, [-4, -8], id + " uses Agile MAP");
      }
      for (const id of ["demoralize", "feint", "tumble-through", "hide", "sneak", "seek"]) {
        assertEqual(getActionById(id).hasMap, false, id + " has no MAP");
      }
    });

    test("secret actions are flagged for blind chat visibility", function () {
      for (const id of ["recall-knowledge", "hide", "sneak", "seek", "sense-motive"]) {
        assertEqual(getActionById(id).secret, true, id + " is secret");
      }
      assertEqual(getActionById("grapple").secret, undefined);
    });

    test("getActorSkillData reads skills and perception ranks from the acting actor", function () {
      const actor = {
        system: {
          skills: {
            athletics: { mod: 11, rank: 2 },
            medicine: { value: 7 },
          },
          perception: { mod: 9, rank: 3 },
        },
      };
      assertDeepEqual(getActorSkillData(actor, "athletics"), { mod: 11, rank: 2 });
      assertDeepEqual(getActorSkillData(actor, "medicine"), { mod: 7, rank: 0 });
      assertDeepEqual(getActorSkillData(actor, "perception"), { mod: 9, rank: 3 });
      assertDeepEqual(getActorSkillData(actor, "stealth"), { mod: 0, rank: 0 });
      assertDeepEqual(getActorSkillData(null, "athletics"), { mod: 0, rank: 0 });
    });

    test("getTargetDC adds 10 to the target's Fortitude/Reflex/Will/Perception/Deception modifier", function () {
      const target = targetActor();
      assertEqual(getTargetDC(target, "fortitude"), 18);
      assertEqual(getTargetDC(target, "reflex"), 13);
      assertEqual(getTargetDC(target, "will"), 9);
      assertEqual(getTargetDC(target, "perception"), 16);
      assertEqual(getTargetDC(target, "deception"), 14);
      assertEqual(getTargetDC(target, "unknown"), null);
      assertEqual(getTargetDC(null, "fortitude"), null);
    });

    test("resolveBasicActionCheck uses the PF2e ±10 degree thresholds", function () {
      const dc = 18;
      assertEqual(resolveBasicActionCheck({ d20: 10, total: 28, dc: dc }).outcomeKey, "critSuccess");
      assertEqual(resolveBasicActionCheck({ d20: 10, total: 18, dc: dc }).outcomeKey, "success");
      assertEqual(resolveBasicActionCheck({ d20: 10, total: 17, dc: dc }).outcomeKey, "failure");
      assertEqual(resolveBasicActionCheck({ d20: 10, total: 8, dc: dc }).outcomeKey, "critFailure");
      assertDeepEqual(resolveBasicActionCheck({ d20: 10, total: 28, dc: dc }), {
        degree: 3,
        outcomeKey: "critSuccess",
        dc: 18,
      });
    });

    test("Nat 20 and Nat 1 shift the degree by one step", function () {
      // 17 vs DC 18 is a failure; Nat 20 upgrades it to a success.
      assertEqual(resolveBasicActionCheck({ d20: 20, total: 17, dc: 18 }).outcomeKey, "success");
      // 18 vs DC 18 is a success; Nat 1 downgrades it to a failure.
      assertEqual(resolveBasicActionCheck({ d20: 1, total: 18, dc: 18 }).outcomeKey, "failure");
      // Caps cannot exceed critical success / critical failure.
      assertEqual(resolveBasicActionCheck({ d20: 20, total: 28, dc: 18 }).outcomeKey, "critSuccess");
      assertEqual(resolveBasicActionCheck({ d20: 1, total: 8, dc: 18 }).outcomeKey, "critFailure");
    });

    test("resolveBasicActionCheck returns an unresolved result without a DC", function () {
      assertDeepEqual(resolveBasicActionCheck({ d20: 20, total: 30 }), {
        degree: null,
        outcomeKey: null,
        dc: null,
      });
    });
  };
});
