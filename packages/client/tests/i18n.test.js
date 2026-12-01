import assert from "node:assert/strict";
import test from "node:test";

import {
  formatMessage,
  getLanguage,
  getLanguageRevision,
  loadTranslations,
  normalizeLanguage,
  persistLanguage,
  readStoredLanguage,
  setLanguage,
  subscribeLanguage,
  t,
  translateTrait,
  translate,
} from "../src/ui/i18n.js";
import {
  ABILITIES,
  RANKS,
  conditionLabel,
  iwrLabel,
  languageLabel,
  spellcastingEntryDisplayName,
} from "../src/ui/windows/character/character-data.js";

test("language normalization only accepts ru and en", function () {
  assert.equal(normalizeLanguage("ru"), "ru");
  assert.equal(normalizeLanguage("en"), "en");
  assert.equal(normalizeLanguage("de"), "ru");
  assert.equal(normalizeLanguage(null), "ru");
});

test("EN returns the English fallback or the key", function () {
  setLanguage("en");
  assert.equal(getLanguage(), "en");
  assert.equal(t("PF2E.ArmorClassLabel", "Armor Class"), "Armor Class");
  assert.equal(t("PF2E.ArmorClassLabel"), "PF2E.ArmorClassLabel");
});

test("platform strings translate without the Foundry dictionary", function () {
  setLanguage("ru");
  assert.equal(t("PF2E.Platform.Sidebar.TabScenes", "Scenes"), "Сцены");
  assert.equal(
    t("PF2E.Platform.Compendium.ClearAll", "Clear all filters"),
    "Очистить все фильтры",
  );
  assert.equal(
    t("PF2E.Platform.Scene.Menu.View", "View"),
    "Просмотр",
  );
  assert.equal(
    formatMessage(
      t("PF2E.Platform.Scene.Activate", 'Activate scene "{name}"'),
      { name: "Crypt" },
    ),
    'Активировать сцену "Crypt"',
  );
  assert.equal(
    t("PF2E.Platform.Vision.Darkvision", "Darkvision"),
    "Ночное зрение",
  );
  assert.equal(
    t("PF2E.Platform.Vision.LowLightVision", "Low-Light Vision"),
    "Сумеречное зрение",
  );

  setLanguage("en");
  assert.equal(t("PF2E.Platform.Sidebar.TabScenes", "Scenes"), "Scenes");
  assert.equal(
    t("PF2E.Platform.Compendium.ClearAll", "Clear all filters"),
    "Clear all filters",
  );
  assert.equal(t("PF2E.Platform.Scene.Menu.View", "View"), "View");
  setLanguage("ru");
});

test("chat visibility, composer and HUD strings switch RU/EN instantly", function () {
  setLanguage("ru");
  assert.equal(t("PF2E.Platform.Chat.Visibility.Public"), "Публичное");
  assert.equal(t("PF2E.Platform.Chat.Visibility.Gm"), "Только для мастера");
  assert.equal(t("PF2E.Platform.Chat.Visibility.Blind"), "Слепой бросок");
  assert.equal(t("PF2E.Platform.Chat.Visibility.Self"), "Только для себя");
  assert.equal(
    t("PF2E.Platform.Chat.Placeholder"),
    "Сообщение…  /r 1d20  (Shift+Enter — новая строка)",
  );
  assert.equal(
    t("PF2E.Platform.Chat.DropHint"),
    "Перетащите сюда PNG или JPEG, чтобы прикрепить картинку.",
  );
  assert.equal(
    t("PF2E.Platform.Toolbar.Tool.Ruler"),
    "Измерение расстояния",
  );
  assert.equal(
    t("PF2E.Platform.Players.ConfigureHint"),
    "Правый клик: настройка участника",
  );

  setLanguage("en");
  assert.equal(t("PF2E.Platform.Chat.Visibility.Public"), "Public");
  assert.equal(t("PF2E.Platform.Chat.Visibility.Gm"), "GM Only");
  assert.equal(t("PF2E.Platform.Chat.Visibility.Blind"), "Blind Roll");
  assert.equal(t("PF2E.Platform.Chat.Visibility.Self"), "Self Only");
  assert.equal(
    t("PF2E.Platform.Chat.Placeholder"),
    "Message…  /r 1d20  (Shift+Enter for a new line)",
  );
  assert.equal(
    t("PF2E.Platform.Chat.DropHint"),
    "Drop a PNG or JPEG here to attach an image.",
  );
  assert.equal(t("PF2E.Platform.Toolbar.Tool.Ruler"), "Measure Distance");
  assert.equal(
    t("PF2E.Platform.Players.ConfigureHint"),
    "Right-click: configure participant",
  );
  assert.equal(
    formatMessage(t("PF2E.Platform.Chat.RollDice"), { formula: "1d20" }),
    "Roll 1d20",
  );
  assert.equal(t("PF2E.Platform.Common.RenderError"), "Render error");
  setLanguage("ru");
});

test("character sheet and library labels switch RU/EN", function () {
  setLanguage("ru");
  assert.equal(t("PF2E.Platform.Library.Title"), "Библиотеки");
  assert.equal(t("PF2E.Platform.Sheet.TempHp"), "Временные хиты");
  assert.equal(t("PF2E.Platform.Sheet.Unowned"), "Без владельца");
  assert.equal(t(ABILITIES[0].abbrKey), "СИЛ");
  assert.equal(t(ABILITIES[0].labelKey), "Сила");
  assert.equal(t(RANKS[0].labelKey), "Не владеет");
  assert.equal(iwrLabel("bludgeoning", "ru"), "Дробящий");
  assert.equal(languageLabel("common", "ru"), "Всеобщий");
  assert.equal(conditionLabel("off-guard", "ru"), "Застигнут врасплох");

  setLanguage("en");
  assert.equal(t("PF2E.Platform.Library.Title"), "Compendium Packs");
  assert.equal(t("PF2E.Platform.Sheet.TempHp"), "Temp HP");
  assert.equal(t("PF2E.Platform.Sheet.Unowned"), "Unowned");
  assert.equal(t(ABILITIES[0].abbrKey), "STR");
  assert.equal(t(ABILITIES[0].labelKey), "Strength");
  assert.equal(t(RANKS[0].labelKey), "Untrained");
  assert.equal(iwrLabel("bludgeoning", "en"), "Bludgeoning");
  assert.equal(languageLabel("common", "en"), "Common");
  assert.equal(conditionLabel("off-guard", "en"), "Off-Guard");
  assert.equal(
    spellcastingEntryDisplayName(
      { name: "Подготовленные · Арканный" },
      "en",
    ),
    "Prepared · Arcane",
  );
  assert.equal(
    spellcastingEntryDisplayName({ name: "My Custom Set" }, "en"),
    "My Custom Set",
  );
  setLanguage("ru");
});

test("language changes notify useTranslation subscribers immediately", function () {
  let notifications = 0;
  const unsubscribe = subscribeLanguage(() => {
    notifications += 1;
  });
  const before = getLanguageRevision();
  setLanguage("en");
  assert.equal(notifications, 1);
  assert.ok(getLanguageRevision() > before);
  setLanguage("ru");
  assert.equal(notifications, 2);
  unsubscribe();
  setLanguage("en");
  assert.equal(notifications, 2);
  setLanguage("ru");
});

test("attack targeting and degree labels switch RU/EN", function () {
  setLanguage("ru");
  assert.equal(t("PF2E.Platform.Attack.Targets"), "Цели");
  assert.equal(
    t("PF2E.Platform.Attack.Outcome.CriticalSuccess"),
    "Крит. успех",
  );
  assert.equal(t("PF2E.Platform.Attack.Outcome.Success"), "Успех");
  assert.equal(t("PF2E.Platform.Attack.Outcome.Failure"), "Провал");
  assert.equal(
    t("PF2E.Platform.Attack.Outcome.CriticalFailure"),
    "Крит. провал",
  );
  assert.equal(
    formatMessage(t("PF2E.Platform.Attack.FlatCheck"), { dc: 11 }),
    "Плоская проверка DC 11",
  );
  assert.equal(
    t("PF2E.Platform.Attack.Flanking"),
    "Фланг (-2 КБ)",
  );
  assert.equal(
    formatMessage(t("PF2E.Platform.Attack.Cover"), { bonus: 2 }),
    "Укрытие (+2 КБ)",
  );
  assert.equal(t("PF2E.Platform.Cover.Lesser"), "Малое укрытие");
  assert.equal(t("PF2E.Platform.Cover.Standard"), "Стандартное укрытие");
  assert.equal(t("PF2E.Platform.Cover.Greater"), "Большое укрытие");

  setLanguage("en");
  assert.equal(t("PF2E.Platform.Attack.Targets"), "Targets");
  assert.equal(
    t("PF2E.Platform.Attack.Outcome.CriticalSuccess"),
    "Critical Success",
  );
  assert.equal(t("PF2E.Platform.Attack.Outcome.Success"), "Success");
  assert.equal(t("PF2E.Platform.Attack.Outcome.Failure"), "Failure");
  assert.equal(
    t("PF2E.Platform.Attack.Outcome.CriticalFailure"),
    "Critical Failure",
  );
  assert.equal(
    formatMessage(t("PF2E.Platform.Attack.FlatCheck"), { dc: 5 }),
    "Flat Check DC 5",
  );
  assert.equal(
    formatMessage(t("PF2E.Platform.Attack.EffectiveAc"), { ac: 13 }),
    "AC 13",
  );
  assert.equal(t("PF2E.Platform.Attack.Flanking"), "Flanked (-2 AC)");
  assert.equal(
    formatMessage(t("PF2E.Platform.Attack.Cover"), { bonus: 4 }),
    "Cover (+4 AC)",
  );
  assert.equal(t("PF2E.Platform.Cover.Lesser"), "Lesser Cover");
  assert.equal(t("PF2E.Platform.Cover.Standard"), "Standard Cover");
  assert.equal(t("PF2E.Platform.Cover.Greater"), "Greater Cover");
  setLanguage("ru");
});

test("damage, healing and save card labels switch RU/EN", function () {
  setLanguage("ru");
  assert.equal(t("PF2E.Platform.Chat.Damage.Full"), "Полный (1x)");
  assert.equal(t("PF2E.Platform.Chat.Damage.Half"), "Половина (0.5x)");
  assert.equal(t("PF2E.Platform.Chat.Damage.Double"), "Двойной (2x)");
  assert.equal(t("PF2E.Platform.Chat.Damage.Heal"), "Лечение (+ХП)");
  assert.equal(t("PF2E.Platform.Chat.Damage.Immune"), "иммунитет");
  assert.equal(
    formatMessage(t("PF2E.Platform.Chat.Save.Button"), {
      save: t("PF2E.Platform.Chat.Save.Reflex"),
      dc: 22,
    }),
    "Спасбросок: Реакция КС 22",
  );
  assert.equal(
    formatMessage(t("PF2E.Platform.Chat.Damage.Applied"), {
      name: "Гоблин",
      amount: 12,
      detail: "слабость +5",
    }),
    "Гоблин: -12 ХП (слабость +5)",
  );

  setLanguage("en");
  assert.equal(t("PF2E.Platform.Chat.Damage.Full"), "Full (1x)");
  assert.equal(t("PF2E.Platform.Chat.Damage.Half"), "Half (0.5x)");
  assert.equal(t("PF2E.Platform.Chat.Damage.Double"), "Double (2x)");
  assert.equal(t("PF2E.Platform.Chat.Damage.Heal"), "Heal (+HP)");
  assert.equal(t("PF2E.Platform.Chat.Damage.Immune"), "immunity");
  assert.equal(
    formatMessage(t("PF2E.Platform.Chat.Save.Button"), {
      save: t("PF2E.Platform.Chat.Save.Reflex"),
      dc: 22,
    }),
    "Save: Reflex DC 22",
  );
  setLanguage("ru");
});

test("the chosen language is persisted for the next launch", function () {
  const storage = new Map();
  const previousWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, value),
    },
  };

  try {
    persistLanguage("en");
    assert.equal(readStoredLanguage(), "en");
    persistLanguage("ru");
    assert.equal(readStoredLanguage(), "ru");
    // Unknown values fall back to the default language.
    storage.set("pf2e.language", "de");
    assert.equal(readStoredLanguage(), "ru");
  } finally {
    globalThis.window = previousWindow;
  }
});

test("RU loads the dotted dictionary and resolves nested keys", async function () {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async function () {
    return {
      ok: true,
      json: async function () {
        return {
          PF2E: {
            ArmorClassLabel: "Класс брони",
            Saves: { Reflex: "Рефлекс" },
            TraitHumanoid: "Гуманоид",
            TraitTwoHand: "Двуручное",
            TraitRangeIncrement: "Дистанция",
            TraitDeadly: "Смертельное",
          },
        };
      },
    };
  };

  try {
    await loadTranslations("ru");
    setLanguage("ru");
    assert.equal(t("PF2E.ArmorClassLabel", "Armor Class"), "Класс брони");
    assert.equal(translate("PF2E.Saves.Reflex", "Reflex"), "Рефлекс");
    assert.equal(t("PF2E.Missing", "Missing"), "Missing");
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("translateTrait localizes standard and parameterized traits in RU/EN", function () {
  setLanguage("ru");
  assert.equal(translateTrait("humanoid"), "Гуманоид");
  assert.equal(translateTrait("two-hand-d10"), "Двуручное d10");
  assert.equal(translateTrait("range-increment-30"), "Дистанция 30 фт.");
  assert.equal(translateTrait("deadly-d8"), "Смертельное d8");

  setLanguage("en");
  assert.equal(translateTrait("humanoid"), "Humanoid");
  assert.equal(translateTrait("two-hand-d10"), "Two-Hand d10");
  assert.equal(translateTrait("range-increment-30"), "Range Increment 30 ft.");
  assert.equal(translateTrait("deadly-d8"), "Deadly d8");
  setLanguage("ru");
});
