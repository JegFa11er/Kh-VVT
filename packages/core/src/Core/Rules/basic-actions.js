(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./basic-action-outcomes.js"));
  } else {
    root.PF2EBasicActions = factory(root.PF2EBasicActionOutcomes);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (BasicActionOutcomes) {
  "use strict";

  const BASIC_ACTIONS = [
    // === ENCOUNTER (Столкновение) ===
    { id: "escape", category: "encounter", skill: "athletics", targetDc: null, hasMap: true, mapPenalties: [-5, -10], glyph: "1", icon: "🏃", nameRu: "(БАЗ) Вырваться (Атлетика)", nameEn: "(BAS) Escape (Athletics)" },
    { id: "escape-agile", category: "encounter", skill: "athletics", targetDc: null, hasMap: true, mapPenalties: [-4, -8], agile: true, glyph: "1", icon: "🏃", nameRu: "(БАЗ) Вырваться (Атлетика) (Быстрое)", nameEn: "(BAS) Escape (Athletics) (Agile)" },
    { id: "raise-shield", category: "encounter", skill: null, targetDc: null, hasMap: false, glyph: "1", icon: "🛡️", nameRu: "(БАЗ) Поднять щит", nameEn: "(BAS) Raise a Shield" },
    { id: "take-cover", category: "encounter", skill: null, targetDc: null, hasMap: false, glyph: "1", icon: "🧱", nameRu: "(БАЗ) Укрыться", nameEn: "(BAS) Take Cover" },
    { id: "recall-knowledge", category: "encounter", skill: "perception", targetDc: null, hasMap: false, secret: true, glyph: "1", icon: "📖", nameRu: "(МАК) Вспомнить информацию", nameEn: "(BAS) Recall Knowledge" },
    { id: "balance", category: "encounter", skill: "acrobatics", targetDc: null, hasMap: false, glyph: "1", icon: "⚖️", nameRu: "АКР: Балансировать", nameEn: "ACR: Balance" },
    { id: "tumble-through", category: "encounter", skill: "acrobatics", targetDc: "reflex", hasMap: false, glyph: "1", icon: "🤸", nameRu: "АКР: Проскочить", nameEn: "ACR: Tumble Through" },
    { id: "grapple", category: "encounter", skill: "athletics", targetDc: "fortitude", hasMap: true, mapPenalties: [-5, -10], glyph: "1", icon: "✊", nameRu: "АТЛ: Захватить", nameEn: "ATH: Grapple" },
    { id: "grapple-agile", category: "encounter", skill: "athletics", targetDc: "fortitude", hasMap: true, mapPenalties: [-4, -8], agile: true, glyph: "1", icon: "✊", nameRu: "АТЛ: Захватить (Быстрое)", nameEn: "ATH: Grapple (Agile)" },
    { id: "climb", category: "encounter", skill: "athletics", targetDc: null, hasMap: false, glyph: "1", icon: "🪜", nameRu: "АТЛ: Карабкаться", nameEn: "ATH: Climb" },
    { id: "trip", category: "encounter", skill: "athletics", targetDc: "reflex", hasMap: true, mapPenalties: [-5, -10], glyph: "1", icon: "💥", nameRu: "АТЛ: Опрокинуть", nameEn: "ATH: Trip" },
    { id: "trip-agile", category: "encounter", skill: "athletics", targetDc: "reflex", hasMap: true, mapPenalties: [-4, -8], agile: true, glyph: "1", icon: "💥", nameRu: "АТЛ: Опрокинуть (Быстрое)", nameEn: "ATH: Trip (Agile)" },
    { id: "force-open", category: "encounter", skill: "athletics", targetDc: null, hasMap: true, mapPenalties: [-5, -10], glyph: "1", icon: "🚪", nameRu: "АТЛ: Открыть силой", nameEn: "ATH: Force Open" },
    { id: "force-open-agile", category: "encounter", skill: "athletics", targetDc: null, hasMap: true, mapPenalties: [-4, -8], agile: true, glyph: "1", icon: "🚪", nameRu: "АТЛ: Открыть силой (Быстрое)", nameEn: "ATH: Force Open (Agile)" },
    { id: "reposition", category: "encounter", skill: "athletics", targetDc: "fortitude", hasMap: true, mapPenalties: [-5, -10], glyph: "1", icon: "🔄", nameRu: "АТЛ: Перестановка", nameEn: "ATH: Reposition" },
    { id: "reposition-agile", category: "encounter", skill: "athletics", targetDc: "fortitude", hasMap: true, mapPenalties: [-4, -8], agile: true, glyph: "1", icon: "🔄", nameRu: "АТЛ: Перестановка (Быстрое)", nameEn: "ATH: Reposition (Agile)" },
    { id: "swim", category: "encounter", skill: "athletics", targetDc: null, hasMap: false, glyph: "1", icon: "🌊", nameRu: "АТЛ: Плыть", nameEn: "ATH: Swim" },
    { id: "high-jump", category: "encounter", skill: "athletics", targetDc: null, hasMap: false, glyph: "2", icon: "⬆️", nameRu: "АТЛ: Прыжок в высоту", nameEn: "ATH: High Jump" },
    { id: "long-jump", category: "encounter", skill: "athletics", targetDc: null, hasMap: false, glyph: "2", icon: "➡️", nameRu: "АТЛ: Прыжок в длину", nameEn: "ATH: Long Jump" },
    { id: "disarm", category: "encounter", skill: "athletics", targetDc: "reflex", hasMap: true, mapPenalties: [-5, -10], glyph: "1", icon: "🗡️", nameRu: "АТЛ: Разоружить", nameEn: "ATH: Disarm" },
    { id: "disarm-agile", category: "encounter", skill: "athletics", targetDc: "reflex", hasMap: true, mapPenalties: [-4, -8], agile: true, glyph: "1", icon: "🗡️", nameRu: "АТЛ: Разоружить (Быстрое)", nameEn: "ATH: Disarm (Agile)" },
    { id: "shove", category: "encounter", skill: "athletics", targetDc: "fortitude", hasMap: true, mapPenalties: [-5, -10], glyph: "1", icon: "💨", nameRu: "АТЛ: Толкнуть", nameEn: "ATH: Shove" },
    { id: "shove-agile", category: "encounter", skill: "athletics", targetDc: "fortitude", hasMap: true, mapPenalties: [-4, -8], agile: true, glyph: "1", icon: "💨", nameRu: "АТЛ: Толкнуть (Быстрое)", nameEn: "ATH: Shove (Agile)" },
    { id: "pick-lock", category: "encounter", skill: "thievery", targetDc: null, hasMap: false, glyph: "2", icon: "🗝️", nameRu: "ВОР: Вскрытие замка", nameEn: "THI: Pick a Lock" },
    { id: "palm-object", category: "encounter", skill: "thievery", targetDc: "perception", hasMap: false, glyph: "1", icon: "🖐️", nameRu: "ВОР: Ловкость рук", nameEn: "THI: Palm an Object" },
    { id: "disable-device", category: "encounter", skill: "thievery", targetDc: null, hasMap: false, glyph: "2", icon: "⚙️", nameRu: "ВОР: Отключение устройства", nameEn: "THI: Disable a Device" },
    { id: "steal", category: "encounter", skill: "thievery", targetDc: "perception", hasMap: false, glyph: "1", icon: "💰", nameRu: "ВОР: Украсть", nameEn: "THI: Steal" },
    { id: "seek", category: "encounter", skill: "perception", targetDc: null, hasMap: false, secret: true, glyph: "1", icon: "🔍", nameRu: "ВОС: Поиск", nameEn: "PER: Seek" },
    { id: "sense-motive", category: "encounter", skill: "perception", targetDc: "deception", hasMap: false, secret: true, glyph: "1", icon: "🧠", nameRu: "ВОС: Понять намерение", nameEn: "PER: Sense Motive" },
    { id: "demoralize", category: "encounter", skill: "intimidation", targetDc: "will", hasMap: false, glyph: "1", icon: "😱", nameRu: "ЗАП: Деморализовать", nameEn: "INT: Demoralize" },
    { id: "lie", category: "encounter", skill: "deception", targetDc: "perception", hasMap: false, glyph: null, icon: "💬", nameRu: "ОБМ: Лгать", nameEn: "DEC: Lie" },
    { id: "create-diversion-gestures", category: "encounter", skill: "deception", targetDc: "perception", hasMap: false, glyph: "1", icon: "✨", nameRu: "ОБМ: Отвлечь внимание (Жесты)", nameEn: "DEC: Create a Diversion (Gestures)" },
    { id: "create-diversion-words", category: "encounter", skill: "deception", targetDc: "perception", hasMap: false, glyph: "1", icon: "💬", nameRu: "ОБМ: Отвлечь внимание (Слова)", nameEn: "DEC: Create a Diversion (Words)" },
    { id: "create-diversion-trick", category: "encounter", skill: "deception", targetDc: "perception", hasMap: false, glyph: "1", icon: "🎩", nameRu: "ОБМ: Отвлечь внимание (Трюк)", nameEn: "DEC: Create a Diversion (Trick)" },
    { id: "feint", category: "encounter", skill: "deception", targetDc: "perception", hasMap: false, glyph: "1", icon: "🎭", nameRu: "ОБМ: Финт", nameEn: "DEC: Feint" },
    { id: "command-animal", category: "encounter", skill: "nature", targetDc: null, hasMap: false, glyph: "1", icon: "🐾", nameRu: "ПРД: Команда животному", nameEn: "NAT: Command an Animal" },
    { id: "sneak", category: "encounter", skill: "stealth", targetDc: "perception", hasMap: false, secret: true, glyph: "1", icon: "🥷", nameRu: "СКР: Красться", nameEn: "STE: Sneak" },
    { id: "hide", category: "encounter", skill: "stealth", targetDc: "perception", hasMap: false, secret: true, glyph: "1", icon: "👁️", nameRu: "СКР: Спрятаться", nameEn: "STE: Hide" },
    { id: "point-out", category: "encounter", skill: null, targetDc: null, hasMap: false, glyph: "1", icon: "👆", nameRu: "Указать", nameEn: "Point Out" },
    { id: "drop-prone", category: "encounter", skill: null, targetDc: null, hasMap: false, glyph: "1", icon: "⬇️", nameRu: "Упасть ничком", nameEn: "Drop Prone" },

    // === EXPLORATION (Исследование) ===
    { id: "treat-wounds", category: "exploration", skill: "medicine", targetDc: null, fixedDcs: [15, 20, 30, 40], hasMap: false, glyph: null, icon: "💚", nameRu: "МЕД: Лечение ран", nameEn: "MED: Treat Wounds" },
    { id: "treat-poison", category: "exploration", skill: "medicine", targetDc: null, hasMap: false, glyph: null, icon: "🧪", nameRu: "МЕД: Лечение от яда", nameEn: "MED: Treat Poison" },
    { id: "repair", category: "exploration", skill: "crafting", targetDc: null, hasMap: false, glyph: null, icon: "🔧", nameRu: "РЕМ: Ремонт", nameEn: "CRA: Repair" },
    { id: "request", category: "exploration", skill: "diplomacy", targetDc: "will", hasMap: false, glyph: "1", icon: "🗣️", nameRu: "ДИП: Просьба", nameEn: "DIP: Request" },
    { id: "make-impression", category: "exploration", skill: "diplomacy", targetDc: "will", hasMap: false, glyph: null, icon: "⭐", nameRu: "ДИП: Произвести впечатление", nameEn: "DIP: Make an Impression" },
    { id: "gather-info", category: "exploration", skill: "diplomacy", targetDc: null, hasMap: false, secret: true, glyph: null, icon: "🗞️", nameRu: "ДИП: Сбор сведений", nameEn: "DIP: Gather Information" },
    { id: "perform", category: "exploration", skill: "performance", targetDc: null, hasMap: false, glyph: "1", icon: "🎵", nameRu: "ВЫС: Выступление", nameEn: "PRF: Perform" },

    // === DOWNTIME (Свободное время) ===
    { id: "craft", category: "downtime", skill: "crafting", targetDc: null, hasMap: false, glyph: null, icon: "⚒️", nameRu: "РЕМ: Создать", nameEn: "CRA: Craft" },
    { id: "earn-income", category: "downtime", skill: "crafting", targetDc: null, hasMap: false, glyph: null, icon: "🪙", nameRu: "БАЗ: Заработок", nameEn: "BAS: Earn Income" },
    { id: "subsist", category: "downtime", skill: "survival", targetDc: null, hasMap: false, glyph: null, icon: "🏕️", nameRu: "ВЫЖ: Пропитание", nameEn: "SUR: Subsist" }
  ];

  function getActionById(id) {
    return BASIC_ACTIONS.find((a) => a.id === id) || null;
  }

  function getActorSkillData(actor, skillSlug) {
    if (!actor || !skillSlug) return { mod: 0, rank: 0 };
    const sys = actor.system || {};
    if (skillSlug === "perception") {
      const mod = Number(sys.perception?.mod ?? sys.attributes?.perception?.value ?? 0) || 0;
      const rank = Number(sys.perception?.rank ?? 0) || 0;
      return { mod, rank };
    }
    const sk = sys.skills?.[skillSlug];
    if (!sk) return { mod: 0, rank: 0 };
    const mod = Number(sk.mod ?? sk.base ?? sk.value ?? 0) || 0;
     const rank = Number(sk.rank ?? 0) || 0;
    return { mod, rank };
  }

  /**
   * Вычисляет КС защиты цели (Fortitude DC, Reflex DC, Will DC, Perception DC, Deception DC).
   */
  function getTargetDC(targetActor, dcType) {
    if (!targetActor || !dcType) return null;
    const sys = targetActor.system || {};
    const type = String(dcType).toLowerCase();

    if (type === "fortitude" || type === "reflex" || type === "will") {
      const save = sys.saves?.[type];
      const mod = Number(save?.mod ?? save?.value ?? 0) || 0;
      return 10 + mod;
    }
    if (type === "perception") {
      const mod = Number(sys.perception?.mod ?? sys.attributes?.perception?.value ?? 0) || 0;
      return 10 + mod;
    }
    if (type === "deception") {
      const sk = sys.skills?.deception;
      const mod = Number(sk?.mod ?? sk?.base ?? sk?.value ?? 0) || 0;
      return 10 + mod;
    }
    return null;
  }

  /**
   * Считает степень успеха базового действия против DC по правилам PF2e Remastered (±10, Nat 20/1).
   */
  function resolveBasicActionCheck({ d20, total, dc }) {
    const roll = Math.max(1, Math.min(20, Math.floor(Number(d20) || 1)));
    const sum = Number(total) || 0;
    const targetDc = Number(dc);
    if (!Number.isFinite(targetDc)) {
      return { degree: null, outcomeKey: null, dc: null };
    }

    let degree = 1;
    if (sum >= targetDc + 10) degree = 3;
    else if (sum >= targetDc) degree = 2;
    else if (sum <= targetDc - 10) degree = 0;
    else degree = 1;

    if (roll === 20) degree = Math.min(3, degree + 1);
    if (roll === 1) degree = Math.max(0, degree - 1);

    const OUTCOME_KEYS = ["critFailure", "failure", "success", "critSuccess"];
    return {
      degree,
      outcomeKey: OUTCOME_KEYS[degree],
      dc: targetDc
    };
  }

  return {
    BASIC_ACTIONS,
    BASIC_ACTION_OUTCOMES: BasicActionOutcomes.BASIC_ACTION_OUTCOMES,
    getBasicActionOutcomes: BasicActionOutcomes.getBasicActionOutcomes,
    getActionById,
    getActorSkillData,
    getTargetDC,
    resolveBasicActionCheck
  };
});
