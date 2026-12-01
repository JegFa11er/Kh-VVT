import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { formatMessage, useTranslation } from "../i18n.js";
import { useStore } from "../StoreContext.jsx";
import UiIcon from "../icons/UiIcon.jsx";
import useWindowShade from "./useWindowShade.js";
import {
  OWNERSHIP_LEVELS,
  canEditActor,
  canViewActor,
  getOwnershipLevel,
  normalizeOwnership,
} from "../permissions.js";
import { showToast } from "../toast.js";
import {
  SAVES,
  SKILLS,
  FEAT_SECTIONS,
  applyClassToActor,
  armorClassBreakdown,
  cascadeRemoveGrantedItems,
  clampHpToMax,
  collectChoiceRollOptions,
  createActorFeatFromDocument,
  createActorItemFromDocument,
  createActorSpellFromDocument,
  createGrantedActorItem,
  extractChoiceSets,
  extractGrantItems,
  initiativeModifier,
  isPhysicalItemType,
  iwrLabel,
  parseHpInput,
  prepareActorData,
  prepareActorSystem,
  perceptionModifier,
  rollD20Prefix,
  rulePredicatesPass,
  saveModifier,
  signed,
  trimBackgroundBoosts,
} from "./character/character-data.js";
import { getActorAuras } from "../aura-state.js";
import {
  getRecoveryCheckDC,
  readDyingState,
  rollRecoveryD20,
  synchronizeDyingConditions,
  systemWithDeathValues,
  systemWithDyingStage,
  systemWithHpChange,
  systemWithRecoveryCheck,
} from "../dying-state.js";
import { confirmAction } from "../overlays/dialog-service.js";
import HeroPointsAndRest from "@pf2e/core/src/Core/Rules/hero-points-and-rest.js";
import EffectDuration from "@pf2e/core/src/Core/Rules/effect-duration.js";
import AttributeBuilderModal from "./character/AttributeBuilderModal.jsx";
import ChoiceSetModal from "./character/ChoiceSetModal.jsx";
import CompendiumSelectModal from "./character/CompendiumSelectModal.jsx";
import {
  IwrEditorModal,
  LanguagesEditorModal,
  SpeedsEditorModal,
} from "./character/CharacterModals.jsx";
import {
  CharacterTab,
  CombatTab,
  CommitInput,
  EffectsTab,
  FeatsTab,
  BiographyTab,
  InventoryTab,
  RankBadge,
  SkillsTab,
  SpellsTab,
} from "./character/CharacterTabs.jsx";

// Step 6.5: visible labels are resolved through the interface dictionary.
// The literal `label` is the English fallback used before `/api/i18n` loads
// and whenever the user selects EN.
const SHEET_TABS = [
  {
    id: "character",
    icon: "user",
    label: "Character",
    labelKey: "PF2E.TabCharacterLabel",
  },
  {
    id: "combat",
    icon: "⚔️",
    label: "Combat",
    labelKey: "PF2E.TabActionsEncounterLabel",
  },
  {
    id: "inventory",
    icon: "package",
    label: "Inventory",
    labelKey: "PF2E.TabInventoryLabel",
  },
  {
    id: "spells",
    icon: "✦",
    label: "Spells",
    labelKey: "PF2E.CompendiumBrowser.TabSpell",
  },
  {
    id: "feats",
    icon: "check",
    label: "Feats",
    labelKey: "PF2E.CompendiumBrowser.TabFeat",
  },
  {
    id: "skills",
    icon: "book-open",
    label: "Skills",
    labelKey: "PF2E.SkillsLabel",
  },
  {
    id: "effects",
    icon: "sparkles",
    label: "Effects",
    labelKey: "PF2E.EffectsLabel",
  },
  {
    id: "biography",
    icon: "file",
    label: "Biography",
    labelKey: "PF2E.Platform.Biography.Tab",
  },
];

const IWR_SECTIONS = [
  {
    category: "immunities",
    labelKey: "PF2E.Platform.Sheet.Immunities",
    icon: "shield",
  },
  {
    category: "weaknesses",
    labelKey: "PF2E.Platform.Sheet.Weaknesses",
    icon: "heart",
  },
  {
    category: "resistances",
    labelKey: "PF2E.Platform.Sheet.Resistances",
    icon: "boxes",
  },
];

const VISION_LABELS = {
  "low-light-vision": "PF2E.Platform.Sheet.SenseLowLight",
  lowlight: "PF2E.Platform.Sheet.SenseLowLight",
  darkvision: "PF2E.Platform.Sheet.SenseDarkvision",
  "greater-darkvision": "PF2E.Platform.Sheet.SenseGreaterDarkvision",
};

// Phase 10.4: Rest for the Night reports condition changes through the shared
// condition dictionary so the chat card reads naturally in both languages.
const HERO_CONDITION_LABELS = Object.freeze({
  fatigued: ["PF2E.Platform.Condition.Fatigued", "Fatigued"],
  wounded: ["PF2E.Platform.Condition.Wounded", "Wounded"],
  doomed: ["PF2E.Platform.Condition.Doomed", "Doomed"],
  drained: ["PF2E.Platform.Condition.Drained", "Drained"],
  dying: ["PF2E.Platform.Condition.Dying", "Dying"],
});

const ARMOR_CATEGORY_LABELS = {
  unarmored: "PF2E.Platform.Sheet.ArmorUnarmored",
  light: "PF2E.Platform.Sheet.ArmorLight",
  medium: "PF2E.Platform.Sheet.ArmorMedium",
  heavy: "PF2E.Platform.Sheet.ArmorHeavy",
};

const AC_MODIFIER_TYPES = [
  {
    value: "circumstance",
    labelKey: "PF2E.Platform.Sheet.PerkTypeCircumstance",
  },
  { value: "status", labelKey: "PF2E.Platform.Sheet.PerkTypeStatus" },
];

export function sensesFromSystem(system, t) {
  const translate = typeof t === "function" ? t : (key, fallback) => fallback || key;
  const senses = [];
  const push = (value) => {
    const key = String(value || "").toLowerCase();
    if (key === "") {
      return;
    }
    const labelKey = VISION_LABELS[key];
    const label = labelKey ? translate(labelKey, labelKey) : key;
    if (label && !senses.includes(label)) {
      senses.push(label);
    }
  };
  push(system?.details?.ancestry?.vision);
  for (const sense of system?.details?.heritage?.senses || []) {
    push(sense);
  }
  // Step 10.2: senses granted by feats/ancestries through the `Sense` rule
  // element are prepared into `system.perception.senses`.
  for (const sense of system?.perception?.senses || []) {
    push(sense && typeof sense === "object" ? sense.type || sense.slug : sense);
  }
  const traitSenses = system?.traits?.senses;
  if (Array.isArray(traitSenses)) {
    for (const sense of traitSenses) {
      push(sense && typeof sense === "object" ? sense.type || sense.slug : sense);
    }
  } else if (traitSenses && typeof traitSenses === "object") {
    for (const [sense, enabled] of Object.entries(traitSenses)) {
      if (enabled) {
        push(sense);
      }
    }
  }
  return senses;
}

/**
 * Persist only the mechanical parts of an ancestry/background/heritage/class
 * document. The full Foundry document is far too large for `details`.
 */
function compendiumSelectionDetails(category, document, fallback) {
  const doc = document || {};
  const system = doc.system || {};
  const source = {
    id: doc.id !== undefined ? doc.id : fallback?.id,
    name: doc.name || fallback?.name,
    img: doc.img || fallback?.img || null,
    value: doc.name || fallback?.name,
    slug: doc.slug || system.slug || fallback?.slug || null,
  };

  if (category === "ancestries") {
    const hp = Number(system.hp);
    return {
      ...source,
      ...(Number.isFinite(hp) && hp > 0 ? { hp } : {}),
      boosts: system.boosts,
      flaws: system.flaws,
      vision: system.vision || null,
      speed: system.speed,
      size: system.size,
      languages: system.languages,
      traits: doc.traits,
    };
  }
  if (category === "heritages") {
    const senses = Array.isArray(system.rules)
      ? system.rules
          .filter((rule) => rule && rule.key === "Sense" && typeof rule.selector === "string")
          .map((rule) => rule.selector)
      : [];
    return {
      ...source,
      ancestry: system.ancestry || null,
      senses,
      traits: doc.traits,
    };
  }
  if (category === "backgrounds") {
    return {
      ...source,
      // Step 5.5: every background grants exactly two boosts.
      boosts: trimBackgroundBoosts(system.boosts),
      trainedSkills: system.trainedSkills,
      traits: doc.traits,
    };
  }
  if (category === "classes") {
    const hp = Number(system.hp);
    return {
      ...source,
      ...(Number.isFinite(hp) && hp > 0 ? { hp } : {}),
      keyAbility: Array.isArray(system.keyAbility?.value)
        ? system.keyAbility.value
        : fallback?.keyAbility || [],
      trainedSkills: system.trainedSkills,
    };
  }
  return source;
}

/**
 * Full PF2e Remastered player-character sheet (Step 4.8, Part 1).
 *
 * Layout follows `static/templates/actors/character/sheet.hbs`: a left sidebar
 * with HP/AC/perception/initiative/saves/IWR, a character header, and the eight
 * sheet tabs. Every edit writes the complete `actor.system` back through
 * `room:update-actor`; the server persists the directory tree immediately.
 */
export default function CharacterSheet({ actorId, onClose }) {
  const { shaded, toggleShade, headerDoubleClickProps } = useWindowShade();
  const {
    networkClient,
    directories,
    users,
    myUserId,
    activeRole,
  } = useStore();
  // Step 6.7: subscribed to the StoreContext language revision, so every tab
  // label and localised sheet caption re-renders immediately on RU/EN change.
  const { t, language } = useTranslation();

  const actor = useMemo(() => {
    const entries = directories?.actors?.entries || [];
    return entries.find((entry) => entry.id === actorId) || null;
  }, [directories, actorId]);

  // Derived values are recalculated from raw scores/proficiencies whenever the
  // actor payload changes. The sheet edits the prepared system, so Strength /
  // Dexterity edits immediately flow into fists, AC, saves and perception.
  // Step 7.4: live aura memberships join the same preparation, so status and
  // circumstance bonuses from auras follow the central non-stacking rules.
  const [auraRevision, setAuraRevision] = useState(0);
  useEffect(() => {
    if (typeof window === "undefined") {
      return undefined;
    }
    const refresh = () => setAuraRevision((value) => value + 1);
    window.addEventListener("pf2e:auras-updated", refresh);
    return () => window.removeEventListener("pf2e:auras-updated", refresh);
  }, []);
  const activeAuras = useMemo(
    () => getActorAuras(actor ? actor.id : null),
    [actor, auraRevision],
  );
  const preparedActor = useMemo(
    () => prepareActorData(actor, { activeAuras: activeAuras }),
    [actor, activeAuras],
  );
  const preparedSystem = preparedActor.system;

  const owner = useMemo(() => {
    const ownership = normalizeOwnership(actor ? actor.ownership : null);
    const owners = Object.keys(ownership).filter(
      (key) => key !== "default" && ownership[key] === OWNERSHIP_LEVELS.OWNER,
    );
    return (
      (users || []).find((user) => owners.includes(user.id)) ||
      (users || []).find((user) => user.characterId === actorId) ||
      null
    );
  }, [users, actor, actorId]);
  const permission = getOwnershipLevel(actor, myUserId, activeRole);
  const canView = canViewActor(actor, myUserId, activeRole);
  const editable = canEditActor(actor, myUserId, activeRole);
  // Phase 10.4: Hero Points, Refocus and Rest are player-character resources.
  // NPC/hazard sheets never expose them, even to a GM.
  const isCharacterActor =
    !actor || (actor.actorType || "character") === "character";
  const canClose = true;

  // Level 0/1 must never leave a sheet visible. The directory and token
  // double-click paths already filter this, but the sheet is also reachable
  // through stale events, so it self-checks against the live matrix.
  useEffect(() => {
    if (actor && !canView) {
      showToast(t("PF2E.Platform.Sheet.AccessDenied", "Access denied"), {
        kind: "error",
      });
      onClose();
    }
  }, [actor, canView, onClose, t]);

  const [system, setSystem] = useState(() => preparedSystem);
  // `prepareActorData` migrates legacy `system.inventory.items` rows into the
  // Foundry-style actor item collection, so the sheet always starts from the
  // merged list.
  const [items, setItems] = useState(() =>
    Array.isArray(preparedActor?.items) ? preparedActor.items : [],
  );
  const [name, setName] = useState(actor ? actor.name : "");
  const [activeTab, setActiveTab] = useState("character");
  const [modal, setModal] = useState(null);
  const [choiceRequest, setChoiceRequest] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [position, setPosition] = useState(null);
  const [sheetSize, setSheetSize] = useState(null);
  const [compact, setCompact] = useState(false);
  const [acOpen, setAcOpen] = useState(false);
  const [acDraft, setAcDraft] = useState({
    name: "",
    value: 1,
    type: "circumstance",
  });
  const dragRef = useRef(null);
  const resizeRef = useRef(null);
  const sheetRef = useRef(null);
  const choiceResolverRef = useRef(null);

  // Reset the local draft when the window switches actors.
  useEffect(() => {
    const next = prepareActorData(actor, {
      activeAuras: getActorAuras(actor ? actor.id : null),
    });
    setSystem(next.system);
    setItems(Array.isArray(next.items) ? next.items : []);
    setName(actor ? actor.name : "");
    setActiveTab("character");
    setError("");
    setPosition(null);
    setSheetSize(null);
    setAcOpen(false);
  }, [actorId]);

  // The sheet is resizable independently from the viewport, so media queries
  // cannot decide when tab labels must collapse. Observe the window itself.
  useEffect(() => {
    const element = sheetRef.current;
    if (!element || typeof ResizeObserver === "undefined") {
      return undefined;
    }
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect?.width || element.clientWidth;
      setCompact(width < 960);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [actorId, actor ? 1 : 0]);

  // Accept external updates (another client / the server echo). JSON compare
  // keeps local edits from being reset by unrelated directory broadcasts.
  useEffect(() => {
    if (!actor) {
      return;
    }
    const normalized = preparedSystem;
    setSystem((current) =>
      JSON.stringify(current) === JSON.stringify(normalized) ? current : normalized,
    );
    const normalizedItems = Array.isArray(preparedActor?.items)
      ? preparedActor.items
      : [];
    setItems((current) =>
      JSON.stringify(current) === JSON.stringify(normalizedItems)
        ? current
        : normalizedItems,
    );
    setName((current) => (current === actor.name ? current : actor.name || ""));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actor ? actor.system : null, actor ? actor.name : null, actor ? actor.items : null, auraRevision]);

  const persist = (nextSystem, nextName, nextItems) => {
    if (!editable || !networkClient || !actor) {
      return;
    }
    setSaving(true);
    setError("");
    networkClient
      .updateActor(actor.id, {
        name: nextName === undefined ? name : nextName,
        system: nextSystem,
        items: nextItems === undefined ? items : nextItems,
      })
      .catch((saveError) => {
        setError(
          saveError.message ||
            t("PF2E.Platform.Sheet.SaveFailed", "Failed to save the changes."),
        );
      })
      .finally(() => setSaving(false));
  };

  /**
   * Commit a system + actor.items pair through the derivation pipeline. Used by
   * the class/level automation and the spellcasting-entry editor, where both
   * the sheet system and the actor's item collection change together.
   */
  const commitActorState = (nextSystem, nextItems, nextName) => {
    if (!editable) {
      return;
    }
    const prepared = prepareActorSystem(nextSystem, nextItems);
    setSystem(prepared);
    setItems(nextItems);
    persist(prepared, nextName, nextItems);
  };

  /**
   * Commit a new `actor.items` collection (Step 4.8.3). Physical items are the
   * Foundry source of truth for Bulk, armor and generated strikes, so they are
   * re-derived together with `actor.system`.
   */
  const updateItems = (nextItems) => {
    if (!editable) {
      return;
    }
    commitActorState(system, nextItems);
  };

  const updateSystem = (mutator) => {
    if (!editable) {
      return;
    }
    const draft = typeof mutator === "function" ? mutator(system) : mutator;
    // Every mutation passes through the derivation pipeline so AC, fists,
    // saves and perception never drift from the raw attribute modifiers.
    const next = prepareActorSystem(draft, items);
    setSystem(next);
    persist(next, undefined, items);
  };

  // ------------------------------------------------------- hero points (10.4)
  // The rules math (caps, spending, rest recovery) lives in @pf2e/core; this
  // sheet only clamps the tracker input and voices the results in chat.
  const heroPoints = useMemo(
    () => HeroPointsAndRest.getHeroPoints({ system }),
    [system],
  );
  const focusPool = {
    value: Math.max(0, Math.trunc(Number(system.resources?.focus?.value) || 0)),
    max: Math.max(0, Math.trunc(Number(system.resources?.focus?.max) || 0)),
  };

  const conditionLabel = (slug) => {
    const entry = HERO_CONDITION_LABELS[slug];
    return entry ? t(entry[0], entry[1]) : slug;
  };

  const setHeroPoints = (nextValue) => {
    if (!editable || !isCharacterActor) {
      return;
    }
    const value = Math.max(
      0,
      Math.min(
        HeroPointsAndRest.HERO_POINTS_MAX,
        Math.trunc(Number(nextValue) || 0),
      ),
    );
    updateSystem((current) => ({
      ...current,
      resources: {
        ...(current.resources || {}),
        heroPoints: { value, max: HeroPointsAndRest.HERO_POINTS_MAX },
      },
    }));
  };

  const adjustHeroPoints = (delta) => {
    setHeroPoints(heroPoints.value + Number(delta || 0));
  };

  const performRefocus = () => {
    if (!editable || !actor || !isCharacterActor) {
      return;
    }
    const result = HeroPointsAndRest.applyRefocus({ system });
    if (!result.ok) {
      showToast(
        result.reason === "focus-full"
          ? t(
              "PF2E.Platform.HeroPoints.FocusFull",
              "Пул фокуса уже полон — фокусировка не требуется.",
            )
          : t(
              "PF2E.Platform.HeroPoints.NoFocusPool",
              "У персонажа нет пула фокуса.",
            ),
        { kind: "info" },
      );
      return;
    }
    updateSystem((current) => ({
      ...current,
      resources: {
        ...(current.resources || {}),
        focus: {
          ...(current.resources?.focus || {}),
          value: result.newFocus,
        },
      },
    }));
    const text = formatMessage(
      t(
        "PF2E.Platform.HeroPoints.RefocusChat",
        "{name} фокусируется (+1 очко фокуса)",
      ),
      { name: name || actor.name },
    );
    sendChat(text);
    showToast(text, { kind: "info" });
  };

  const performRestForTheNight = async () => {
    if (!editable || !actor || !networkClient || !isCharacterActor) {
      return;
    }
    const confirmed = await confirmAction({
      title: t("PF2E.Platform.HeroPoints.RestTitle", "Ночной отдых"),
      message: t(
        "PF2E.Platform.HeroPoints.RestConfirm",
        "Провести ночной отдых? Восстановятся ХП, ячейки заклинаний, фокус и снимутся усталость/ранения.",
      ),
      confirmLabel: t("PF2E.Platform.HeroPoints.RestConfirmYes", "Отдохнуть"),
      cancelLabel: t("PF2E.Platform.Common.Cancel", "Отмена"),
    });
    if (!confirmed) {
      return;
    }

    const result = HeroPointsAndRest.applyRestForTheNight(
      { system },
      items,
    );
    // The core module reduces Doomed/Drained in the condition list; the
    // canonical numeric mirror must follow so the next preparation does not
    // resurrect the old stage from a stale `attributes.doomed.value` (including
    // the Doomed 1 → removed case).
    let nextSystem = result.nextSystem;
    const restDoomedEntry = (Array.isArray(nextSystem.conditions)
      ? nextSystem.conditions
      : []
    ).find(
      (entry) =>
        String(
          entry?.slug || entry?.value || entry?.id || entry?.name || "",
        )
          .toLowerCase()
          .trim() === "doomed",
    );
    const restDoomedStage = restDoomedEntry
      ? Math.max(
          1,
          Math.floor(
            Number(restDoomedEntry.value2 ?? restDoomedEntry.stage ?? 1) || 1,
          ),
        )
      : 0;
    nextSystem = synchronizeDyingConditions(nextSystem, {
      doomed: restDoomedStage,
    });
    commitActorState(nextSystem, result.nextItems);

    const restoredParts = [
      formatMessage(
        t("PF2E.Platform.HeroPoints.RestHp", "+{hp} ХП"),
        { hp: result.hpHealed },
      ),
      formatMessage(
        t("PF2E.Platform.HeroPoints.RestSlots", "ячеек: {count}"),
        { count: result.slotsRestored },
      ),
      formatMessage(
        t("PF2E.Platform.HeroPoints.RestFocus", "фокус: +{count}"),
        { count: result.focusRestored },
      ),
    ];
    const removed = result.removedConditions.map(conditionLabel);
    const reduced = result.reducedConditions.map(
      (entry) => `${conditionLabel(entry.slug)} ${entry.previous}→${entry.next}`,
    );
    const text = formatMessage(
      t(
        "PF2E.Platform.HeroPoints.RestChat",
        "{name} отдыхает ночью: {restored}. Снято: {removed}. Снижено: {reduced}.",
      ),
      {
        name: name || actor.name,
        restored: restoredParts.join(", "),
        removed: removed.length > 0 ? removed.join(", ") : "—",
        reduced: reduced.length > 0 ? reduced.join(", ") : "—",
      },
    );
    sendChat(text);
    showToast(text, { kind: "info", duration: 6000 });
  };

  const performHeroicRecovery = () => {
    if (!editable || !actor || !isCharacterActor) {
      return;
    }
    const result = HeroPointsAndRest.spendAllHeroPointsToStabilize({ system });
    if (!result.ok) {
      showToast(
        result.reason === "no-hero-points"
          ? t(
              "PF2E.Platform.HeroPoints.NoHeroPoints",
              "Нет Очков Героя для Героического восстановления.",
            )
          : t(
              "PF2E.Platform.HeroPoints.NotDying",
              "Персонаж не находится при смерти.",
            ),
        { kind: "info" },
      );
      return;
    }
    // Dying is cleared without touching Wounded or healing HP: the character
    // remains stable and unconscious at 0 HP.
    const next = synchronizeDyingConditions(
      {
        ...system,
        resources: {
          ...(system.resources || {}),
          heroPoints: result.nextHeroPoints,
        },
        conditions: result.updatedConditions,
      },
      { dying: 0 },
    );
    updateSystem(() => next);
    const text = formatMessage(
      t(
        "PF2E.Platform.HeroPoints.HeroicRecoveryChat",
        "{name} тратит все Очки Героя ({spent}) и стабилизируется: Умирание снято, Ранение не растёт.",
      ),
      { name: name || actor.name, spent: result.spent },
    );
    sendChat(text);
    showToast(text, { kind: "info", duration: 5600 });
  };

  // ------------------------------------------------------------ choice sets (9.3)
  /**
   * A Promise-backed bridge to the ChoiceSetModal. Awaiting `requestChoice`
   * keeps multi-ChoiceSet documents sequential: the next prompt opens only
   * after the player has answered the previous one.
   */
  const requestChoice = (choiceSet) =>
    new Promise((resolve) => {
      if (!choiceSet) {
        resolve(null);
        return;
      }
      choiceResolverRef.current = resolve;
      setChoiceRequest(choiceSet);
    });

  const settleChoice = (value) => {
    const resolve = choiceResolverRef.current;
    choiceResolverRef.current = null;
    setChoiceRequest(null);
    if (resolve) {
      resolve(value);
    }
  };

  const systemWithRuleSelections = (targetSystem, selections) => {
    const entries = Object.entries(selections || {}).filter(
      ([, value]) => value !== null && value !== undefined && value !== "",
    );
    if (entries.length === 0) {
      return targetSystem;
    }
    const flags =
      targetSystem.flags && typeof targetSystem.flags === "object"
        ? targetSystem.flags
        : {};
    const pf2e =
      flags.pf2e && typeof flags.pf2e === "object" ? flags.pf2e : {};
    const rulesSelections =
      pf2e.rulesSelections && typeof pf2e.rulesSelections === "object"
        ? pf2e.rulesSelections
        : {};
    return {
      ...targetSystem,
      flags: {
        ...flags,
        pf2e: {
          ...pf2e,
          rulesSelections: {
            ...rulesSelections,
            ...Object.fromEntries(entries),
          },
        },
      },
    };
  };

  const itemWithRuleSelections = (item, selections) => {
    if (!item) {
      return item;
    }
    const entries = Object.entries(selections || {}).filter(
      ([, value]) => value !== null && value !== undefined && value !== "",
    );
    if (entries.length === 0) {
      return item;
    }
    const flags = item.flags && typeof item.flags === "object" ? item.flags : {};
    const pf2e =
      flags.pf2e && typeof flags.pf2e === "object" ? flags.pf2e : {};
    const rulesSelections =
      pf2e.rulesSelections && typeof pf2e.rulesSelections === "object"
        ? pf2e.rulesSelections
        : {};
    return {
      ...item,
      flags: {
        ...flags,
        pf2e: {
          ...pf2e,
          rulesSelections: {
            ...rulesSelections,
            ...Object.fromEntries(entries),
          },
        },
      },
    };
  };

  /**
   * Phase 11.5: a ChoiceSet with a `dynamicFilter` resolves its options against
   * the feats compendium. `item:trait:*` filters map to `traitsIn`; the result
   * becomes a static `choices` list before the modal opens.
   */
  const fetchDynamicChoices = async (choiceSet) => {
    if (
      !choiceSet ||
      !Array.isArray(choiceSet.dynamicFilter) ||
      choiceSet.dynamicFilter.length === 0
    ) {
      return choiceSet;
    }
    const traitsIn = [];
    for (const filter of choiceSet.dynamicFilter) {
      const match = /^item:trait:(.+)$/i.exec(String(filter));
      if (match) {
        traitsIn.push(match[1].trim());
      }
    }
    const params = new URLSearchParams({ limit: "50" });
    if (traitsIn.length > 0) {
      params.set("traitsIn", traitsIn.join(","));
    }
    if (language) {
      params.set("lang", language);
    }
    try {
      const response = await fetch(
        "/api/compendiums/feats?" + params.toString(),
        { headers: { Accept: "application/json" } },
      );
      if (!response.ok) {
        return choiceSet;
      }
      const payload = await response.json();
      const entries = Array.isArray(payload) ? payload : [];
      const choices = entries
        .map((entry) => ({
          value: String(entry.id || entry.slug || entry.name || ""),
          label: String(entry.name || entry.id || ""),
        }))
        .filter((choice) => choice.value !== "");
      return { ...choiceSet, choices };
    } catch (error) {
      return choiceSet;
    }
  };

  /**
   * Prompt for every unfilled ChoiceSet in a dropped/selected document. The
   * answer is stored on `actor.system.flags.pf2e.rulesSelections[flag]` and,
   * when the source is persisted as an actor item, on that item too. A true
   * `adjustName` appends the chosen label to the item's display name.
   */
  const resolveChoiceSets = async (document, item, baseSystem) => {
    const existingSelections =
      baseSystem?.flags?.pf2e?.rulesSelections &&
      typeof baseSystem.flags.pf2e.rulesSelections === "object"
        ? baseSystem.flags.pf2e.rulesSelections
        : {};
    const pending = extractChoiceSets(document, existingSelections);
    if (pending.length === 0) {
      return { system: baseSystem, item };
    }

    const selections = {};
    let nextItem = item ? { ...item } : null;
    for (const choiceSet of pending) {
      const materialized = await fetchDynamicChoices(choiceSet);
      const value = await requestChoice(materialized);
      if (value === null || value === undefined || value === "") {
        continue;
      }
      selections[choiceSet.flag] = String(value);
      if (nextItem && choiceSet.adjustName) {
        const chosen = (materialized.choices || []).find(
          (choice) => String(choice.value) === String(value),
        );
        const rawLabel = chosen ? chosen.label : String(value);
        const label = String(rawLabel).startsWith("PF2E.")
          ? t(rawLabel, String(value))
          : rawLabel;
        nextItem = {
          ...nextItem,
          name: `${nextItem.name} (${label})`,
        };
      }
    }

    return {
      system: systemWithRuleSelections(baseSystem, selections),
      item: itemWithRuleSelections(nextItem, selections),
    };
  };

  const rename = (value) => {
    const trimmed = String(value || "").trim();
    if (trimmed === "") {
      return;
    }
    setName(trimmed);
    persist(system, trimmed);
  };

  const sendChat = (text, plain = false, visibility = "public", card = null, roll = null) => {
    if (!networkClient || !text) {
      return;
    }
    const message =
      text.startsWith("/r ") || !plain
        ? text
        : formatMessage(t("PF2E.Platform.Sheet.UsesText", "Uses: {text}"), {
            text,
          });
    networkClient
      .sendChatMessage({ text: message, visibility, card, roll })
      .catch((sendError) => {
        setError(
          sendError.message ||
            t(
              "PF2E.Platform.Sheet.ChatFailed",
              "Failed to send the message to chat.",
            ),
        );
      });
  };

  // -------------------------------------------------------------- dying (9.1)
  const adjustDyingStage = (delta) => {
    updateSystem((current) => systemWithDyingStage(current, delta));
  };

  const setDeathValues = (values) => {
    updateSystem((current) => systemWithDeathValues(current, values));
  };

  const rollRecoveryCheck = () => {
    if (!actor || !networkClient) {
      showToast(
        t(
          "PF2E.Platform.Dying.NoConnection",
          "Нет соединения с сервером или актёр не найден.",
        ),
        { kind: "error" },
      );
      return;
    }
    const current = readDyingState(system);
    if (current.dying <= 0 || current.dead) {
      return;
    }
    const d20 = rollRecoveryD20();
    const applied = systemWithRecoveryCheck(system, d20);
    const result = applied.result;
    const outcomeLabels = {
      critSuccess: [
        "PF2E.Platform.Dying.OutcomeCritSuccess",
        "Критический успех",
      ],
      success: ["PF2E.Platform.Dying.OutcomeSuccess", "Успех"],
      failure: ["PF2E.Platform.Dying.OutcomeFailure", "Провал"],
      critFailure: [
        "PF2E.Platform.Dying.OutcomeCritFailure",
        "Критический провал",
      ],
    };
    const outcome =
      outcomeLabels[result.outcomeKey] || outcomeLabels.failure;
    const statusLabel = result.dead
      ? t("PF2E.Platform.Dying.Dead", "Мёртв")
      : result.stabilized
        ? formatMessage(
            t(
              "PF2E.Platform.Dying.StabilizedWounded",
              "Стабилизирован (Ранен {value})",
            ),
            { value: result.newWounded },
          )
        : formatMessage(
            t("PF2E.Platform.Dying.DyingValue", "Умирание {value}"),
            { value: result.newDying },
          );
    const text = formatMessage(
      t(
        "PF2E.Platform.Dying.RecoveryChat",
        "Проверка восстановления (КС {dc}): {d20} — {outcome}. {status}.",
      ),
      {
        dc: result.dc,
        d20: result.d20,
        outcome: t(outcome[0], outcome[1]),
        status: statusLabel,
      },
    );
    updateSystem(() => applied.system);
    sendChat(text, false, "public", {
      type: "recovery-check",
      actorId: actor.id,
      name: actor.name || null,
      dc: result.dc,
      d20: result.d20,
      dying: result.previousDying,
      wounded: result.previousWounded,
      doomed: current.doomed,
      outcomeKey: result.outcomeKey,
      newDying: result.newDying,
      newWounded: result.newWounded,
      stabilized: result.stabilized,
      dead: result.dead,
    });
    showToast(text, {
      kind: result.dead ? "error" : "info",
      duration: 5200,
    });
  };

  /**
   * Step 5.6: the sheet's initiative button registers the actor in the
   * encounter. The server creates the encounter when needed, rolls the actor's
   * initiative and broadcasts the Combat Tracker state.
   */
  const rollInitiative = () => {
    if (!networkClient || !actor) {
      return;
    }
    networkClient
      .sendIntent("roll-initiative", { actorId: actor.id, secret: false })
      .catch((rollError) => {
        setError(
          rollError.message ||
            t(
              "PF2E.Platform.Sheet.InitiativeFailed",
              "Failed to roll initiative.",
            ),
        );
      });
  };

  const patchPath = (path, value) => {
    updateSystem((current) => {
      const next = { ...current };
      let cursor = next;
      for (let index = 0; index < path.length - 1; index += 1) {
        cursor[path[index]] = { ...cursor[path[index]] };
        cursor = cursor[path[index]];
      }
      cursor[path[path.length - 1]] = value;
      return next;
    });
  };

  const fetchCompendiumDocument = async (category, id) => {
    const response = await fetch(
      "/api/compendiums/" +
        encodeURIComponent(category) +
        "/" +
        encodeURIComponent(id),
      { headers: { Accept: "application/json" } },
    );
    if (!response.ok) {
      throw new Error("HTTP " + response.status + " " + response.statusText);
    }
    return response.json();
  };

  /**
   * Step 10.2: GrantItem lifecycle. Every document referenced by a `GrantItem`
   * rule is looked up in the compendium and persisted as an actor item with
   * `flags.pf2e.grantedBy = parentItem.id`. Repeated calls (re-drops, level
   * ups) reuse the previous grant instead of stacking duplicates.
   */
  const fetchGrantCandidates = async (grant) => {
    const params = new URLSearchParams({
      search: grant.slug,
      limit: "5",
    });
    if (language) {
      params.set("lang", language);
    }
    const response = await fetch(
      "/api/compendiums/" +
        encodeURIComponent(grant.categoryHint) +
        "?" +
        params.toString(),
      { headers: { Accept: "application/json" } },
    );
    if (!response.ok) {
      return [];
    }
    const payload = await response.json();
    return Array.isArray(payload) ? payload : [];
  };

  const grantAlreadyPresent = (entry, grant, parentId) => {
    if (!entry || typeof entry !== "object") {
      return false;
    }
    const flags = entry.flags?.pf2e || {};
    if (String(flags.grantedBy || "") === String(parentId || "")) {
      if (flags.sourceUuid && flags.sourceUuid === grant.uuid) {
        return true;
      }
      if (!flags.sourceUuid) {
        const key = String(grant.slug || "").toLowerCase().replace(/[^a-z0-9]+/g, "-");
        const id = String(entry.id || "").toLowerCase();
        if (key !== "" && id === key) {
          return true;
        }
      }
    }
    if (grant.allowDuplicate === false) {
      const needle = String(grant.slug || "").toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const id = String(entry.id || "").toLowerCase();
      const name = String(entry.name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-");
      if (needle !== "" && (id === needle || name === needle)) {
        return true;
      }
    }
    return false;
  };

  const pickGrantCandidate = (entries, grant) => {
    const needle = String(grant.slug || "").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return (
      entries.find((entry) => {
        const id = String(entry?.slug || entry?.id || "")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-");
        return id === needle;
      }) ||
      entries.find((entry) => {
        const name = String(entry?.name || "")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-");
        return name === needle;
      }) ||
      entries[0] ||
      null
    );
  };

  const resolveGrantedItems = async (
    document,
    parentItem,
    baseSystem,
    currentItems,
  ) => {
    if (!document || !parentItem || !parentItem.id) {
      return Array.isArray(currentItems) ? currentItems : [];
    }
    const grantSystem = {
      ...baseSystem,
      ruleChoiceOptions: [
        ...collectChoiceRollOptions({
          system: baseSystem,
          items: Array.isArray(currentItems) ? currentItems : [],
        }),
      ],
    };
    const predicateFn = (predicate) =>
      rulePredicatesPass(predicate, grantSystem, parentItem);
    const grants = extractGrantItems(document, grantSystem, predicateFn);
    if (grants.length === 0) {
      return Array.isArray(currentItems) ? currentItems : [];
    }

    const result = Array.isArray(currentItems) ? currentItems.slice() : [];
    for (const grant of grants) {
      if (result.some((entry) => grantAlreadyPresent(entry, grant, parentItem.id))) {
        continue;
      }
      try {
        const candidates = await fetchGrantCandidates(grant);
        const candidate = pickGrantCandidate(candidates, grant);
        if (!candidate || !candidate.id) {
          continue;
        }
        const grantedDocument = await fetchCompendiumDocument(
          grant.categoryHint,
          candidate.id,
        );
        result.push(
          createGrantedActorItem(
            grantedDocument,
            grant,
            parentItem.id,
            result,
          ),
        );
      } catch (grantError) {
        // A missing compendium entry must never block the parent selection.
      }
    }
    return result;
  };

  /**
   * ABC selection pipeline. Choosing a class loads the full class document and
   * applies its 1st-level (and current-level) features, base proficiencies and
   * feat slots to both `actor.system` and `actor.items`.
   */
  const applyCompendiumSelection = async (key, category, entry) => {
    if (!entry || !key) {
      return;
    }

    // ABC choices are index entries. Fetch the full document so the sheet can
    // persist the mechanical summary (HP, boosts, flaws, vision, key ability)
    // needed by the automatic HP and ability-builder pipelines.
    let document = entry.system ? entry : null;
    if (!document) {
      try {
        document = await fetchCompendiumDocument(category, entry.id);
      } catch (fetchError) {
        document = null;
      }
    }
    const selection = compendiumSelectionDetails(category, document, entry);
    let baseSystem = {
      ...system,
      details: {
        ...system.details,
        [key]: { ...(system.details?.[key] || {}), ...selection },
      },
    };

    // Step 10.2: an ancestry/heritage/background/class document owns every
    // item it granted. Re-selecting the same ABC slot first drops the previous
    // grants, then the fresh document grants its children again.
    const abcParentId =
      selection.id !== undefined && selection.id !== null
        ? "abc-" + key + "-" + String(selection.id)
        : "";
    const abcGrantPrefix = "abc-" + key + "-";
    const baseItems = items.filter(
      (item) =>
        !String(item?.flags?.pf2e?.grantedBy || "").startsWith(abcGrantPrefix),
    );

    // Phase 9.3: a class/ancestry/heritage/background document may carry
    // unfilled ChoiceSet rules. Ask before applying the selection so the
    // resulting rollOptions are visible to the very first preparation.
    if (document) {
      const resolved = await resolveChoiceSets(document, null, baseSystem);
      baseSystem = resolved.system;
    }

    if (category !== "classes") {
      let nextItems = baseItems;
      if (document && abcParentId) {
        nextItems = await resolveGrantedItems(
          document,
          { ...document, id: abcParentId },
          baseSystem,
          nextItems,
        );
      }
      commitActorState(baseSystem, nextItems);
      return;
    }

    try {
      if (!document) {
        throw new Error(
          t(
            "PF2E.Platform.Sheet.ClassDocFailed",
            "Failed to load the class document. The choice was saved without automation.",
          ),
        );
      }
      const next = applyClassToActor(
        { ...actor, system: baseSystem, items: baseItems },
        document,
      );
      const nextItems = abcParentId
        ? await resolveGrantedItems(
            document,
            { ...document, id: abcParentId },
            next.system,
            next.items,
          )
        : next.items;
      commitActorState(next.system, nextItems);
    } catch (fetchError) {
      setError(
        fetchError.message ||
          t(
            "PF2E.Platform.Sheet.ClassDocFailed",
            "Failed to load the class document. The choice was saved without automation.",
          ),
      );
      commitActorState(baseSystem, baseItems);
    }
  };

  /** Level-up hook: re-runs the class pipeline so new features/slots appear. */
  const handleLevelChange = (value) => {
    const nextLevel = Math.max(1, Math.min(20, Number(value) || 1));
    const baseSystem = {
      ...system,
      details: {
        ...system.details,
        level: { value: nextLevel },
      },
    };
    const classId = system.details?.class?.id;
    if (!classId) {
      commitActorState(baseSystem, items);
      return;
    }
    fetchCompendiumDocument("classes", classId)
      .then(async (classDoc) => {
        const classParentId = "abc-class-" + String(classId);
        const baseItems = items.filter(
          (item) =>
            !String(item?.flags?.pf2e?.grantedBy || "").startsWith(
              "abc-class-",
            ),
        );
        const next = applyClassToActor(
          { ...actor, system: baseSystem, items: baseItems },
          classDoc,
          { level: nextLevel },
        );
        const nextItems = await resolveGrantedItems(
          classDoc,
          { ...classDoc, id: classParentId },
          next.system,
          next.items,
        );
        commitActorState(next.system, nextItems);
      })
      .catch((fetchError) => {
        setError(
          fetchError.message ||
            t(
              "PF2E.Platform.Sheet.ClassUpdateFailed",
              "Failed to update class features on level-up.",
            ),
        );
        commitActorState(baseSystem, items);
      });
  };

  const createSpellcastingEntry = (entry) => {
    if (!entry) {
      return;
    }
    const nextItems = [...items.filter((item) => item.id !== entry.id), entry];
    commitActorState(system, nextItems);
  };

  const updateSpellcastingEntry = (entry) => {
    if (!entry) {
      return;
    }
    const nextItems = items.map((item) =>
      item.id === entry.id ? entry : item,
    );
    commitActorState(system, nextItems);
  };

  const deleteSpellcastingEntry = (entry) => {
    if (!entry) {
      return;
    }
    const nextItems = items.filter((item) => {
      if (item.id === entry.id) {
        return false;
      }
      if (item.type !== "spell") {
        return true;
      }
      const location = item.system?.location;
      const entryId =
        item.entryId ||
        (location && typeof location === "object" ? location.value : location);
      return entryId !== entry.id;
    });
    commitActorState(system, nextItems);
  };

  const handleSheetDragOver = (event) => {
    if (!editable) {
      return;
    }
    if (event.dataTransfer?.types?.includes("application/json")) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    }
  };

  /**
   * Compendium → Inventory drop (Step 4.8.3). The drag payload only carries
   * the compact index entry, so the full document is fetched from
   * `GET /api/compendiums/:category/:id` before it is added to `actor.items`.
   */
  const createUniqueItemId = (base) => {
    const root = String(base || "item") || "item";
    let id = root;
    let suffix = 2;
    while (items.some((item) => item.id === id)) {
      id = root + "-" + suffix;
      suffix += 1;
    }
    return id;
  };

  /**
   * Compendium → Feats (Step 4.8.4). The feat's `system.category` decides the
   * sheet section; a drop on an empty class/general slot also binds the feat to
   * that slot id (`system.location` on the item, `featSlots[].featId` on the
   * actor), exactly like the ABC pipeline's slot model.
   */
  const addCompendiumFeat = async (category, entry, target) => {
    let document = entry && entry.system ? entry : null;
    if (!document) {
      document = await fetchCompendiumDocument(category, entry.id);
    }
    // Step 5.7: a drop onto a typed slot (ancestry/class/skill/general) binds
    // the feat to that slot and forces the feat into the matching section.
    const slotType =
      target && ["ancestry", "class", "skill", "general"].includes(target.slotType)
        ? target.slotType
        : null;
    // Step 5.8.1: an explicit section drop wins for the non-slot lists. In
    // particular a feat dropped onto "Бонусные способности" is pinned to
    // `system.category = "bonus"` so later automatic sorting cannot move it.
    const sectionIds = new Set(FEAT_SECTIONS.map((section) => section.id));
    const dropSection =
      target && sectionIds.has(target.section) ? target.section : null;
    const forcedCategory = slotType || dropSection || undefined;
    const feat = createActorFeatFromDocument(document, {
      slotId: target && target.slotId ? target.slotId : "",
      category: forcedCategory,
    });
    feat.id = createUniqueItemId(feat.id);
    // Phase 9.3: feats (e.g. Dragon Instinct, elemental choices) may carry
    // ChoiceSet rules. The answer is stored on both the actor flags and the
    // actor item; adjustName appends the chosen label to the feat name.
    const resolved = await resolveChoiceSets(document, feat, system);
    const preparedFeat = resolved.item || feat;
    const choiceSystem = resolved.system || system;
    const previousFeatId =
      target && target.slotId
        ? (system.featSlots || []).find((slot) => slot.id === target.slotId)
            ?.featId || null
        : null;
    const baseItems = previousFeatId
      ? cascadeRemoveGrantedItems(items, previousFeatId)
      : items;
    let nextItems = [...baseItems, preparedFeat];
    // Step 10.2: GrantItem children are fetched from the compendium and pinned
    // to the feat through `flags.pf2e.grantedBy`.
    nextItems = await resolveGrantedItems(
      document,
      preparedFeat,
      choiceSystem,
      nextItems,
    );
    const nextSystem =
      target && target.slotId
        ? {
            ...choiceSystem,
            featSlots: (choiceSystem.featSlots || []).map((slot) =>
              slot.id === target.slotId
                ? { ...slot, featId: preparedFeat.id }
                : slot,
            ),
          }
        : choiceSystem;
    commitActorState(nextSystem, nextItems);
  };

  /**
   * Compendium → Spell (Step 4.8.4). Every spell stores its parent
   * spellcasting entry in `system.location.value`.
   */
  const addCompendiumSpell = async (category, entry, entryId) => {
    let document = entry && entry.system ? entry : null;
    if (!document) {
      document = await fetchCompendiumDocument(category, entry.id);
    }
    const entries = items.filter((item) => item.type === "spellcastingEntry");
    const targetEntryId = entryId || (entries[0] ? entries[0].id : "");
    if (!targetEntryId) {
      setError(
        t(
          "PF2E.Platform.Sheet.SpellcastingRequired",
          "Create a spellcasting set first; otherwise the spell has nowhere to go.",
        ),
      );
      return;
    }
    const spell = createActorSpellFromDocument(document, {
      entryId: targetEntryId,
    });
    spell.id = createUniqueItemId(spell.id);
    commitActorState(system, [...items, spell]);
  };

  /**
   * Shared drop router for the sheet and the tab-level drop zones.
   * @returns {boolean} true when the payload was consumed.
   */
  const handleCompendiumDrop = (payload, target) => {
    if (!payload || payload.type !== "compendium-item" || !payload.entry) {
      return false;
    }
    if (payload.category === "feats") {
      addCompendiumFeat(payload.category, payload.entry, target).catch(
        (fetchError) => {
          setError(
            fetchError.message ||
              t("PF2E.Platform.Sheet.FeatAddFailed", "Failed to add the feat."),
          );
        },
      );
      return true;
    }
    if (payload.category === "directory-items") {
      const directoryItem = payload.entry;
      const itemType = directoryItem.itemType || directoryItem.type;
      const document = { ...directoryItem, type: itemType, system: directoryItem.system || {} };
      if (itemType === "feat") {
        addCompendiumFeat("feats", document, target).catch((dropError) => setError(dropError.message || "Failed to add the feat."));
      } else if (itemType === "spell") {
        addCompendiumSpell("spells", document, target && target.entryId).catch((dropError) => setError(dropError.message || "Failed to add the spell."));
      } else if (isPhysicalItemType(itemType)) {
        addCompendiumItemToInventory("directory-items", document).catch((dropError) => setError(dropError.message || "Failed to add the item."));
      } else {
        const id = createUniqueItemId(directoryItem.id || "directory-item");
        commitActorState(system, [...items, {
          ...document,
          id,
          name: directoryItem.name,
          img: directoryItem.img || null,
          system: directoryItem.system || {},
        }]);
      }
      return true;
    }
    if (payload.category === "spells") {
      addCompendiumSpell(
        payload.category,
        payload.entry,
        target && target.entryId,
      ).catch((fetchError) => {
        setError(
          fetchError.message ||
            t(
              "PF2E.Platform.Sheet.SpellAddFailed",
              "Failed to add the spell.",
            ),
        );
      });
      return true;
    }
    if (payload.category === "effects" || payload.entry?.type === "effect") {
      addCompendiumEffect(payload.category, payload.entry).catch((fetchError) => {
        setError(
          fetchError.message ||
            t(
              "PF2E.Platform.Effect.ApplyFailed",
              "Failed to apply the effect.",
            ),
        );
      });
      return true;
    }
    return false;
  };

  const addCompendiumItemToInventory = async (category, entry) => {
    let document = entry && entry.system ? entry : null;
    if (!document) {
      document = await fetchCompendiumDocument(category, entry.id);
    }
    if (!isPhysicalItemType(document.type || entry.type)) {
      setError(
        formatMessage(
          t(
            "PF2E.Platform.Sheet.ItemNotInventory",
            "This document cannot be placed in the inventory: type “{type}”.",
          ),
          { type: document.type || entry.type || "?" },
        ),
      );
      return;
    }
    const baseId = String(document.id || entry.id || "item");
    let id = baseId;
    let suffix = 2;
    while (items.some((item) => item.id === id)) {
      id = baseId + "-" + suffix;
      suffix += 1;
    }
    const item = createActorItemFromDocument(document, {
      id,
      carried: "stowed",
    });
    updateItems([...items, item]);
  };

  /**
   * Phase 11.2: Compendium → Effects drop. The effect is bound to the actor's
   * `actor.items[]` (with its `rules[]` intact), so `prepareActorData` picks up
   * its FlatModifier / IWR / Aura / RollOption rules immediately.
   */
  const addCompendiumEffect = async (category, entry) => {
    let document = entry && entry.system ? entry : null;
    if (!document) {
      document = await fetchCompendiumDocument(category, entry.id);
    }
    const effect = EffectDuration.createActorEffectFromDocument(document);
    effect.id = createUniqueItemId(effect.id);
    commitActorState(system, [...items, effect]);
    showToast(
      formatMessage(
        t("PF2E.Platform.Effect.Applied", "Эффект наложен: {name}"),
        { name: effect.name },
      ),
      { kind: "success" },
    );
  };

  const handleSheetDrop = (event) => {
    if (!editable) {
      return;
    }
    const serialized =
      event.dataTransfer?.getData("application/json") ||
      event.dataTransfer?.getData("text/plain");
    if (!serialized) {
      return;
    }
    let payload;
    try {
      payload = JSON.parse(serialized);
    } catch (parseError) {
      return;
    }
    if (!payload || payload.type !== "compendium-item" || !payload.entry) {
      return;
    }
    event.preventDefault();
    // Feats and spells live in their own tabs; the tab-level drop zones pass an
    // explicit target (feat slot id / spellcasting entry id).
    if (handleCompendiumDrop(payload, null)) {
      return;
    }
    const keyByCategory = {
      ancestries: "ancestry",
      heritages: "heritage",
      backgrounds: "background",
      classes: "class",
    };
    const key = keyByCategory[payload.category];
    if (key) {
      applyCompendiumSelection(key, payload.category, payload.entry);
      return;
    }
    addCompendiumItemToInventory(payload.category, payload.entry).catch(
      (fetchError) => {
        setError(
          fetchError.message ||
            t(
              "PF2E.Platform.Sheet.ItemAddFailed",
              "Failed to add the item to the inventory.",
            ),
        );
      },
    );
  };

  const handleHeaderPointerDown = (event) => {
    if (
      event.button !== 0 ||
      (event.target.closest &&
        event.target.closest("button, input, select, textarea, a"))
    ) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    dragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
    };
    try {
      if (event.currentTarget.setPointerCapture) {
        event.currentTarget.setPointerCapture(event.pointerId);
      }
    } catch (error) {
      // Synthetic pointer events have no active pointer id.
    }
    event.preventDefault();
  };

  const handleHeaderPointerMove = (event) => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    const maxX = Math.max(0, window.innerWidth - 140);
    const maxY = Math.max(0, window.innerHeight - 60);
    setPosition({
      x: Math.min(maxX, Math.max(0, event.clientX - drag.offsetX)),
      y: Math.min(maxY, Math.max(0, event.clientY - drag.offsetY)),
    });
  };

  const handleHeaderPointerUp = (event) => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    dragRef.current = null;
    try {
      if (event.currentTarget.releasePointerCapture) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch (error) {
      // Synthetic pointer events have no active pointer id.
    }
  };

  const handleResizePointerDown = (event) => {
    if (event.button !== 0) {
      return;
    }
    const element = sheetRef.current;
    if (!element) {
      return;
    }
    const rect = element.getBoundingClientRect();
    // Anchor the window before growing it so the top-left corner does not jump
    // while the sheet is still centred by the default transform.
    setPosition((current) =>
      current ? current : { x: rect.left, y: rect.top },
    );
    setSheetSize({ width: rect.width, height: rect.height });
    resizeRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      width: rect.width,
      height: rect.height,
    };
    try {
      if (event.currentTarget.setPointerCapture) {
        event.currentTarget.setPointerCapture(event.pointerId);
      }
    } catch (error) {
      // Synthetic pointer events have no active pointer id.
    }
    event.preventDefault();
    event.stopPropagation();
  };

  const handleResizePointerMove = (event) => {
    const drag = resizeRef.current;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    const maxWidth = Math.max(320, window.innerWidth - 16);
    const maxHeight = Math.max(320, window.innerHeight - 16);
    setSheetSize({
      width: Math.min(maxWidth, Math.max(520, drag.width + event.clientX - drag.startX)),
      height: Math.min(maxHeight, Math.max(420, drag.height + event.clientY - drag.startY)),
    });
  };

  const handleResizePointerUp = (event) => {
    const drag = resizeRef.current;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    resizeRef.current = null;
    try {
      if (event.currentTarget.releasePointerCapture) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch (error) {
      // Synthetic pointer events have no active pointer id.
    }
  };

  const addAcModifier = () => {
    const name = String(acDraft.name || "").trim();
    const value = Math.trunc(Number(acDraft.value) || 0);
    if (!name || value === 0) {
      return;
    }
    updateSystem((current) => ({
      ...current,
      attributes: {
        ...current.attributes,
        ac: {
          ...current.attributes?.ac,
          modifiers: [
            ...(current.attributes?.ac?.modifiers || []),
            {
              id: "ac-modifier-" + Date.now().toString(36),
              name,
              value,
              type: acDraft.type === "status" ? "status" : "circumstance",
            },
          ],
        },
      },
    }));
    setAcDraft({ name: "", value: 1, type: "circumstance" });
  };

  const removeAcModifier = (id) => {
    updateSystem((current) => ({
      ...current,
      attributes: {
        ...current.attributes,
        ac: {
          ...current.attributes?.ac,
          modifiers: (current.attributes?.ac?.modifiers || []).filter(
            (entry) => entry.id !== id,
          ),
        },
      },
    }));
  };

  if (!actor) {
    return createPortal(
      <div className="modal-backdrop pf2e-sheet-backdrop" role="presentation">
        <div className="modal-window">
          <header className="modal-window__header">
            <h2 className="modal-window__title">
              {t(
                "PF2E.Platform.Sheet.NotFoundTitle",
                "Character sheet not found",
              )}
            </h2>
          </header>
          <div className="modal-window__body">
            {t(
              "PF2E.Platform.Sheet.NotFoundBody",
              "The actor was deleted or has not been synchronized yet.",
            )}
          </div>
          <footer className="modal-window__footer">
            <button type="button" className="ui-button" onClick={onClose}>
              {t("PF2E.Platform.Common.Close", "Close")}
            </button>
          </footer>
        </div>
      </div>,
      document.body,
    );
  }

  const level = system.details?.level?.value || 1;
  const hp = system.attributes?.hp || { value: 0, max: 0, temp: 0 };
  const death = readDyingState(system);
  const maxDying = death.maxDying;
  const recoveryDC = death.dying > 0 ? getRecoveryCheckDC(death.dying) : 0;
  const shield = system.attributes?.shield || {};
  const perception = perceptionModifier(system);
  const initiative = initiativeModifier(system);
  const acDerived = system.derived?.armorClass || armorClassBreakdown(system);
  const senses = sensesFromSystem(system, t);
  const defenseRank =
    system.proficiencies?.defenses?.[acDerived.category]?.rank || 0;

  const commonTabProps = {
    system,
    items,
    actor,
    editable,
    activeAuras,
    updateSystem,
    onItemsChange: updateItems,
    onCommitActor: commitActorState,
    onCompendiumDrop: handleCompendiumDrop,
    onRoll: sendChat,
    openModal: setModal,
    onCreateEntry: createSpellcastingEntry,
    onUpdateEntry: updateSpellcastingEntry,
    onDeleteEntry: deleteSpellcastingEntry,
  };

  const renderTab = () => {
    switch (activeTab) {
      case "combat":
        return <CombatTab {...commonTabProps} />;
      case "inventory":
        return <InventoryTab {...commonTabProps} />;
      case "spells":
        return <SpellsTab {...commonTabProps} />;
      case "feats":
        return <FeatsTab {...commonTabProps} />;
      case "skills":
        return <SkillsTab {...commonTabProps} />;
      case "effects":
        return <EffectsTab {...commonTabProps} />;
      case "biography":
        return <BiographyTab {...commonTabProps} />;
      case "character":
      default:
        return <CharacterTab {...commonTabProps} />;
    }
  };

  const renderModal = () => {
    if (choiceRequest) {
      return (
        <ChoiceSetModal
          key={choiceRequest.flag + ":" + choiceRequest.prompt}
          choiceSet={choiceRequest}
          onSelect={settleChoice}
          onCancel={() => settleChoice(null)}
        />
      );
    }
    if (!modal) {
      return null;
    }
    if (modal === "languages") {
      return (
        <LanguagesEditorModal
          languages={system.details?.languages?.value || []}
          details={system.details?.languages?.details || ""}
          onSave={(next) =>
            updateSystem((current) => ({
              ...current,
              details: {
                ...current.details,
                languages: { value: next.value, details: next.details },
              },
            }))
          }
          onClose={() => setModal(null)}
        />
      );
    }
    if (modal === "speeds") {
      return (
        <SpeedsEditorModal
          speeds={system.speeds}
          onSave={(speeds) =>
            updateSystem((current) => ({ ...current, speeds }))
          }
          onClose={() => setModal(null)}
        />
      );
    }
    if (modal === "attributes") {
      return (
        <AttributeBuilderModal
          system={system}
          onSave={({ abilities, build }) =>
            updateSystem((current) => ({ ...current, abilities, build }))
          }
          onClose={() => setModal(null)}
        />
      );
    }
    if (typeof modal === "object" && modal.type === "compendium") {
      return (
        <CompendiumSelectModal
          category={modal.category}
          title={modal.label}
          filters={modal.filters}
          onSelect={(entry) => {
            if (!entry) {
              return;
            }
            applyCompendiumSelection(modal.key, modal.category, entry);
          }}
          onClose={() => setModal(null)}
        />
      );
    }
    if (typeof modal === "object" && modal.category) {
      return (
        <IwrEditorModal
          category={modal.category}
          entries={system.attributes?.[modal.category] || []}
          onSave={(entries) =>
            updateSystem((current) => ({
              ...current,
              attributes: { ...current.attributes, [modal.category]: entries },
            }))
          }
          onClose={() => setModal(null)}
        />
      );
    }
    return null;
  };

  const initiativeOptions = [
    {
      value: "perception",
      label: t("PF2E.PerceptionLabel", "Perception"),
    },
    ...SAVES.map((save) => ({
      value: save.key,
      label: t(save.labelKey, save.label),
    })),
    ...SKILLS.map((skill) => ({
      value: skill.key,
      label: t(skill.labelKey, skill.name || skill.label),
    })),
  ];

  return createPortal(
    <div className="pf2e-sheet-backdrop" role="presentation">
      <section
        ref={sheetRef}
        className={
          "pf2e-sheet" +
          (shaded ? " is-window-shaded window--shaded" : "") +
          (compact ? " pf2e-sheet--compact" : "") +
          (!editable ? " pf2e-sheet--readonly" : "")
        }
        role="dialog"
        aria-label={
          t("PF2E.Platform.Sheet.Title", "Character Sheet") + ": " + actor.name
        }
        onDragOver={handleSheetDragOver}
        onDrop={handleSheetDrop}
        style={{
          ...(position
            ? { left: position.x + "px", top: position.y + "px", transform: "none" }
            : {}),
          ...(sheetSize
            ? { width: sheetSize.width + "px", height: sheetSize.height + "px" }
            : {}),
        }}
      >
        <header
          className="pf2e-sheet__chrome"
          onPointerDown={handleHeaderPointerDown}
          onPointerMove={handleHeaderPointerMove}
          onPointerUp={handleHeaderPointerUp}
          onPointerCancel={handleHeaderPointerUp}
          {...headerDoubleClickProps}
          title={t(
            "PF2E.Platform.Sheet.DragTitle",
            "Drag the header to move the sheet",
          )}
        >
          <div className="pf2e-sheet__chrome-title">
            <span className="pf2e-sheet__chrome-icon" aria-hidden="true">
              <UiIcon name="user" size={18} />
            </span>
            <span>{actor.name}</span>
            <span className="pf2e-sheet__chrome-sub">
              {actor.actorType === "npc"
                ? "NPC"
                : t(
                    "PF2E.Platform.Sheet.PlayerCharacter",
                    "Player Character",
                  )}{" "}
              ·{" "}
              {formatMessage(
                t("PF2E.Platform.Sheet.LevelSuffix", "level {level}"),
                { level },
              )}
            </span>
          </div>
          <div className="pf2e-sheet__chrome-status">
            {saving ? (
              <span className="pf2e-save-state">
                {t("PF2E.Platform.Sheet.Saving", "Saving…")}
              </span>
            ) : null}
            {!editable ? (
              <span
                className="pf2e-readonly-badge"
                title={
                  permission === OWNERSHIP_LEVELS.OBSERVER
                    ? t(
                        "PF2E.Platform.Sheet.ReadOnlyObserverTitle",
                        "Observer: the sheet is read-only",
                      )
                    : t(
                        "PF2E.Platform.Sheet.ReadOnlyNoPermissionTitle",
                        "No permission to edit",
                      )
                }
              >
                {t("PF2E.Platform.Sheet.ReadOnly", "Read only")}
              </span>
            ) : null}
            <span className="pf2e-owner-badge">
              {owner
                ? formatMessage(
                    t("PF2E.Platform.Sheet.PlayerOwner", "Player: {name}"),
                    { name: owner.name },
                  )
                : t("PF2E.Platform.Sheet.Unowned", "Unowned")}
            </span>
            <button
              type="button"
              className="ui-window__shade"
              onClick={toggleShade}
              title={shaded ? "Развернуть окно" : "Свернуть окно"}
              aria-label={shaded ? "Развернуть окно" : "Свернуть окно"}
            >
              <UiIcon name={shaded ? "chevron-down" : "chevron-up"} size={14} />
            </button>
            <button
              type="button"
              className="ui-window__close"
              onClick={onClose}
              disabled={!canClose}
              title={
                canClose
                  ? t("PF2E.Platform.Sheet.Close", "Close sheet")
                  : t(
                      "PF2E.Platform.Sheet.CloseDeniedTitle",
                      "Only the GM or the character's owner can close the sheet",
                    )
              }
              aria-label={t(
                "PF2E.Platform.Sheet.CloseAria",
                "Close character sheet",
              )}
            >
              ×
            </button>
          </div>
        </header>

        {error ? (
          <div className="pf2e-sheet__error" role="alert">
            {error}
          </div>
        ) : null}

        <div className="pf2e-sheet__body">
          <aside
            className="pf2e-sidebar"
            aria-label={t("PF2E.Platform.Sheet.KeyStatsAria", "Key statistics")}
            inert={!editable}
          >
            <section className="pf2e-sidebar__block">
              <header className="pf2e-sidebar__header">
                <h2>{t("PF2E.HitPointsHeader", "Hit Points")}</h2>
                <span className="pf2e-sidebar__hint">HP</span>
              </header>
              <div className="pf2e-hp">
                <label className="pf2e-hp__stat pf2e-hp__stat--current">
                  <span>{t("PF2E.Platform.Sheet.Current", "Current")}</span>
                  <CommitInput
                    type="text"
                    inputMode="numeric"
                    value={hp.value || 0}
                    disabled={!editable}
                    title={t(
                      "PF2E.Platform.Sheet.HpInputTitle",
                      "Enter a number or a delta (+10 / -5)",
                    )}
                    onCommit={(value) => {
                      const parsed = parseHpInput(value, hp.value || 0);
                      const next = clampHpToMax(
                        parsed === null ? hp.value || 0 : parsed,
                        hp.max,
                      );
                      // Phase 9.1: manual HP input follows the same PF2e
                      // transition (0 HP → Dying/Wounded/Unconscious, healing
                      // from 0 → remove Dying + add Wounded) as the chat cards.
                      updateSystem((current) =>
                        systemWithHpChange(current, next).system,
                      );
                      return next;
                    }}
                  />
                </label>
                <div className="pf2e-hp__max">
                  <span>{t("PF2E.Platform.Sheet.Max", "Max")}</span>
                  <input
                    className="pf2e-input pf2e-input--readonly"
                    type="text"
                    inputMode="numeric"
                    value={hp.max || 0}
                    readOnly
                    tabIndex={-1}
                    aria-readonly="true"
                    title={t(
                      "PF2E.Platform.Sheet.MaxHpTitle",
                      "Maximum HP is calculated automatically",
                    )}
                  />
                </div>
              </div>
              <label className="pf2e-hp-temp">
                <span>{t("PF2E.Platform.Sheet.TempHp", "Temp HP")}</span>
                <CommitInput
                  type="number"
                  min="0"
                  value={hp.temp || 0}
                  disabled={!editable}
                  onCommit={(value) =>
                    patchPath(["attributes", "hp", "temp"], Math.max(0, Number(value) || 0))
                  }
                />
              </label>
            </section>

            {/* Phase 9.1: Foundry-style death tracker. Every control writes the
                canonical condition list and numeric attributes together. */}
            <section className="pf2e-sidebar__block pf2e-dying-panel">
              <header className="pf2e-sidebar__header">
                <h2>
                  {t("PF2E.Platform.Dying.Title", "Состояние при смерти")}
                </h2>
                <span className="pf2e-sidebar__hint">
                  {t("PF2E.Platform.Dying.Hint", "Death")}
                </span>
              </header>
              <div className="pf2e-dying-row">
                <span className="pf2e-dying-row__label">
                  <UiIcon name="skull" size={14} /> {t("PF2E.Platform.Dying.Dying", "Умирание")}
                </span>
                <div
                  className="pf2e-dying-skulls"
                  role="group"
                  aria-label={t("PF2E.Platform.Dying.Dying", "Умирание")}
                >
                  {Array.from({ length: Math.max(1, maxDying) }).map(
                    (_, index) => {
                      const stage = index + 1;
                      const active = death.dying >= stage;
                      return (
                        <button
                          type="button"
                          key={"dying-" + stage}
                          className={
                            "pf2e-dying-skull" +
                            (active ? " is-active" : "") +
                            (death.dead ? " is-dead" : "")
                          }
                          disabled={!editable}
                          title={t(
                            "PF2E.Platform.Dying.SkullTitle",
                            "ЛКМ: +1 умирание · ПКМ: -1 умирание",
                          )}
                          aria-label={formatMessage(
                            t(
                              "PF2E.Platform.Dying.SkullAria",
                              "Умирание {value}",
                            ),
                            { value: stage },
                          )}
                          aria-pressed={active}
                          onClick={() => adjustDyingStage(1)}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            adjustDyingStage(-1);
                          }}
                        >
                          <UiIcon name="skull" size={14} />
                        </button>
                      );
                    },
                  )}
                </div>
                {death.dead ? (
                  <span className="pf2e-dying-badge pf2e-dying-badge--dead">
                    ☠ {t("PF2E.Platform.Dying.Dead", "Мёртв")}
                  </span>
                ) : null}
              </div>
              <div className="pf2e-dying-counters">
                <button
                  type="button"
                  className="pf2e-dying-counter"
                  disabled={!editable}
                  title={t(
                    "PF2E.Platform.Dying.CounterTitle",
                    "ЛКМ: +1 · ПКМ: -1",
                  )}
                  onClick={() => setDeathValues({ wounded: death.wounded + 1 })}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setDeathValues({ wounded: death.wounded - 1 });
                  }}
                >
                  <UiIcon name="activity" size={14} /> {t("PF2E.Platform.Dying.Wounded", "Ранение")}{" "}
                  <b>{death.wounded}</b>
                </button>
                <button
                  type="button"
                  className="pf2e-dying-counter"
                  disabled={!editable}
                  title={t(
                    "PF2E.Platform.Dying.CounterTitle",
                    "ЛКМ: +1 · ПКМ: -1",
                  )}
                  onClick={() => setDeathValues({ doomed: death.doomed + 1 })}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setDeathValues({ doomed: death.doomed - 1 });
                  }}
                >
                  ⏳ {t("PF2E.Platform.Dying.Doomed", "Обречённость")}{" "}
                  <b>{death.doomed}</b>
                </button>
              </div>
              {death.dying > 0 && !death.dead ? (
                <button
                  type="button"
                  className="pf2e-dying-recovery"
                  disabled={!editable}
                  onClick={rollRecoveryCheck}
                >
                  <UiIcon name="d20" size={14} />{" "}
                  {formatMessage(
                    t(
                      "PF2E.Platform.Dying.RecoveryButton",
                      "Восстановление (КС {dc})",
                    ),
                    { dc: recoveryDC },
                  )}
                </button>
              ) : null}
              {death.dying > 0 &&
              !death.dead &&
              isCharacterActor &&
              heroPoints.value >= 1 ? (
                <button
                  type="button"
                  className="pf2e-dying-recovery pf2e-heroic-recovery"
                  disabled={!editable}
                  title={t(
                    "PF2E.Platform.HeroPoints.HeroicRecoveryTitle",
                    "Потратить все Очки Героя, чтобы снять Умирание без повышения Ранения",
                  )}
                  onClick={performHeroicRecovery}
                >
                  ✦{" "}
                  {formatMessage(
                    t(
                      "PF2E.Platform.HeroPoints.HeroicRecoveryButton",
                      "Героическое восстановление ({count})",
                    ),
                    { count: heroPoints.value },
                  )}
                </button>
              ) : null}
            </section>

            <section className="pf2e-sidebar__block">
              <header className="pf2e-sidebar__header">
                <h2>{t("PF2E.DefensesLabel", "Defense")}</h2>
                <span className="pf2e-sidebar__hint">AC</span>
              </header>
              <div className="pf2e-ac-row">
                <div className="pf2e-ac-wrap">
                  <div
                    className={"pf2e-ac" + (acOpen ? " pf2e-ac--open" : "")}
                    role="button"
                    tabIndex={0}
                    title={t(
                      "PF2E.Platform.Sheet.AcExpandTitle",
                      "Click to expand the AC breakdown",
                    )}
                    onClick={(event) => {
                      if (
                        event.target.closest &&
                        event.target.closest("input, button, textarea, select")
                      ) {
                        return;
                      }
                      setAcOpen((current) => !current);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setAcOpen((current) => !current);
                      }
                    }}
                  >
                    <span className="pf2e-ac__caption">
                      {t("PF2E.ArmorClassShortLabel", "AC")}
                    </span>
                    <button
                      type="button"
                      className="pf2e-small-button pf2e-ac__mod-button"
                      title={t(
                        "PF2E.Platform.Sheet.AcModifiersTitle",
                        "Show AC components and temporary modifiers",
                      )}
                      aria-expanded={acOpen}
                      onClick={() => setAcOpen((current) => !current)}
                    >
                      {t("PF2E.Platform.Sheet.Mod", "Mod.")}
                    </button>
                  </div>
                  {/* Step 5.8: the AC value lives in its own absolutely
                      positioned layer above the graphic block, so a two-digit
                      number can never be clipped. */}
                  <div className="pf2e-ac__value">
                    <input
                      className="pf2e-input pf2e-input--readonly"
                      type="text"
                      inputMode="numeric"
                      value={acDerived.value ?? system.attributes?.ac?.value ?? 10}
                      readOnly
                      tabIndex={-1}
                      aria-readonly="true"
                      title={t(
                        "PF2E.Platform.Sheet.AcCalculatedTitle",
                        "Armor Class is calculated automatically",
                      )}
                    />
                  </div>
                </div>

                <label className="pf2e-shield-hp">
                  <span className="pf2e-shield-hp__values">
                    <CommitInput
                      type="number"
                      min="0"
                      value={shield.hp?.value || 0}
                      disabled={!editable || !(shield.hp?.max > 0)}
                      onCommit={(value) =>
                        patchPath(["attributes", "shield", "hp", "value"], Math.max(0, Number(value) || 0))
                      }
                    />
                    <em>/ {shield.hp?.max || 0}</em>
                  </span>
                  <span className="pf2e-shield-hp__caption">
                    {t("PF2E.ShieldLabel", "Shield")}
                  </span>
                </label>

                {acOpen ? (
                    <div
                      className="pf2e-ac-popover"
                      role="dialog"
                      aria-label={t(
                        "PF2E.Platform.Sheet.AcBreakdownAria",
                        "AC breakdown",
                      )}
                    >
                      <header className="pf2e-ac-popover__header">
                        <strong>
                          {t(
                            "PF2E.Platform.Sheet.AcBreakdownTitle",
                            "AC Breakdown",
                          )}
                        </strong>
                        <button
                          type="button"
                          className="pf2e-icon-button"
                          title={t("PF2E.Platform.Common.Close", "Close")}
                          aria-label={t(
                            "PF2E.Platform.Sheet.AcCloseAria",
                            "Close AC breakdown",
                          )}
                          onClick={() => setAcOpen(false)}
                        >
                          ×
                        </button>
                      </header>
                      <ul className="pf2e-ac-popover__list">
                        <li>
                          <span>{t("PF2E.Platform.Sheet.AcBase", "Base")}</span>
                          <b>{signed(acDerived.base ?? 10)}</b>
                        </li>
                        <li>
                          <span>
                            {t("PF2E.Platform.Sheet.AcDex", "Dexterity")}
                            {acDerived.dexCap !== null &&
                            acDerived.dexCap !== undefined &&
                            acDerived.dexMod > acDerived.dexCap
                              ? " (" +
                                formatMessage(
                                  t(
                                    "PF2E.Platform.Sheet.AcDexCap",
                                    "cap {cap}",
                                  ),
                                  { cap: acDerived.dexCap },
                                ) +
                                ")"
                              : ""}
                          </span>
                          <b>{signed(acDerived.appliedDex)}</b>
                        </li>
                        <li>
                          <span>
                            {t(
                              "PF2E.Platform.Sheet.AcProficiency",
                              "Proficiency",
                            )}{" "}
                            ·{" "}
                            {t(
                              ARMOR_CATEGORY_LABELS[acDerived.category],
                              acDerived.category,
                            )}
                          </span>
                          <b>{signed(acDerived.proficiency)}</b>
                          <RankBadge rank={defenseRank} />
                        </li>
                        <li>
                          <span>
                            {t(
                              "PF2E.Platform.Sheet.AcArmorBonus",
                              "Armor bonus",
                            )}
                            {acDerived.armorName ? " · " + acDerived.armorName : ""}
                          </span>
                          <b>{signed(acDerived.itemBonus)}</b>
                        </li>
                        {(acDerived.modifiers || []).map((entry) => (
                          <li className="pf2e-ac-popover__modifier" key={entry.id}>
                            <span>
                              {entry.name}
                              <em>
                                {entry.type === "status"
                                  ? t(
                                      "PF2E.Platform.Sheet.AcStatus",
                                      "status",
                                    )
                                  : t(
                                      "PF2E.Platform.Sheet.AcCircumstance",
                                      "circumstance",
                                    )}
                              </em>
                            </span>
                            <b>{signed(entry.value)}</b>
                            {editable ? (
                              <button
                                type="button"
                                className="pf2e-icon-button pf2e-icon-button--danger"
                                title={t(
                                  "PF2E.Platform.Sheet.AcRemoveModifier",
                                  "Remove modifier",
                                )}
                                aria-label={t(
                                  "PF2E.Platform.Sheet.AcRemoveModifier",
                                  "Remove modifier",
                                )}
                                onClick={() => removeAcModifier(entry.id)}
                              >
                                ×
                              </button>
                            ) : null}
                          </li>
                        ))}
                        <li className="pf2e-ac-popover__total">
                          <span>
                            {t("PF2E.Platform.Sheet.AcTotal", "Total")}
                          </span>
                          <b>{signed(acDerived.value)}</b>
                        </li>
                      </ul>

                      {editable ? (
                        <form
                          className="pf2e-ac-popover__form"
                          onSubmit={(event) => {
                            event.preventDefault();
                            addAcModifier();
                          }}
                        >
                          <input
                            className="ui-input"
                            value={acDraft.name}
                            placeholder={t(
                              "PF2E.Platform.Sheet.AcNamePlaceholder",
                              "Name",
                            )}
                            aria-label={t(
                              "PF2E.Platform.Sheet.AcNameAria",
                              "AC modifier name",
                            )}
                            onChange={(event) =>
                              setAcDraft((current) => ({
                                ...current,
                                name: event.target.value,
                              }))
                            }
                          />
                          <input
                            className="ui-input pf2e-ac-popover__value"
                            type="number"
                            value={acDraft.value}
                            aria-label={t(
                              "PF2E.Platform.Sheet.AcValueAria",
                              "AC modifier value",
                            )}
                            onChange={(event) =>
                              setAcDraft((current) => ({
                                ...current,
                                value: event.target.value,
                              }))
                            }
                          />
                          <select
                            className="ui-input"
                            value={acDraft.type}
                            aria-label={t(
                              "PF2E.Platform.Sheet.AcTypeAria",
                              "AC modifier type",
                            )}
                            onChange={(event) =>
                              setAcDraft((current) => ({
                                ...current,
                                type: event.target.value,
                              }))
                            }
                          >
                            {AC_MODIFIER_TYPES.map((type) => (
                              <option key={type.value} value={type.value}>
                                {t(type.labelKey, type.labelKey)}
                              </option>
                            ))}
                          </select>
                          <button
                            type="submit"
                            className="ui-button ui-button--primary"
                            disabled={!String(acDraft.name).trim() || !Number(acDraft.value)}
                          >
                            {t("PF2E.Platform.Sheet.Add", "+ Add")}
                          </button>
                        </form>
                      ) : null}
                    </div>
                  ) : null}
              </div>
            </section>

            <section className="pf2e-sidebar__block">
              <header className="pf2e-sidebar__header">
                <h2>{t("PF2E.PerceptionLabel", "Perception")}</h2>
                <span className="pf2e-sidebar__hint">
                  {t("PF2E.Platform.Ability.WisAbbr", "WIS")}
                </span>
              </header>
              <div className="pf2e-roll-row">
                <button
                  type="button"
                  className="pf2e-roll-button"
                  title={t(
                    "PF2E.Platform.Sheet.PerceptionRollTitle",
                    "Perception check",
                  )}
                  onClick={() =>
                    sendChat(
                      rollD20Prefix(actor, "perception") +
                        signed(perception) +
                        " " +
                        t("PF2E.Platform.Sheet.Perception", "Perception"),
                    )
                  }
                >
                  <span className="pf2e-d20">d20</span>
                </button>
                <button
                  type="button"
                  className="pf2e-roll-button pf2e-roll-button--blind"
                  title={t(
                    "PF2E.Platform.Sheet.PerceptionBlindTitle",
                    "Secret check (blind roll): only the GM sees the result",
                  )}
                  aria-label={t(
                    "PF2E.Platform.Sheet.PerceptionBlindAria",
                    "Secret Perception check",
                  )}
                  onClick={() =>
                    sendChat(
                      rollD20Prefix(actor, "perception") +
                        signed(perception) +
                        " " +
                        t("PF2E.Platform.Sheet.Perception", "Perception") +
                        " " +
                        t(
                          "PF2E.Platform.Sheet.SecretSuffixText",
                          "(secret)",
                        ),
                      false,
                      "blind",
                    )
                  }
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <path
                      d="M3 12s3.5-5 9-5 9 5 9 5-3.5 5-9 5-9-5-9-5Z"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                    />
                    <circle cx="12" cy="12" r="2.6" fill="currentColor" />
                    <path
                      d="M4 4 20 20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
                <span className="pf2e-roll-row__modifier">{signed(perception)}</span>
                <RankBadge rank={system.perception?.rank} />
              </div>
              {senses.length > 0 ? (
                <ul
                  className="pf2e-sense-list"
                  aria-label={t(
                    "PF2E.Platform.Sheet.SpecialSensesAria",
                    "Special senses",
                  )}
                >
                  {senses.map((sense) => (
                    <li className="pf2e-sense" key={sense}>
                      {sense}
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>

            <section className="pf2e-sidebar__block">
              <header className="pf2e-sidebar__header">
                <h2>{t("PF2E.InitiativeLabel", "Initiative")}</h2>
                <select
                  className="pf2e-initiative-select"
                  value={system.initiative?.statistic || "perception"}
                  disabled={!editable}
                  onChange={(event) =>
                    patchPath(["initiative", "statistic"], event.target.value)
                  }
                >
                  {initiativeOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="pf2e-roll-button pf2e-roll-button--small pf2e-initiative-roll"
                  title={t(
                    "PF2E.Platform.Sheet.InitiativeTitle",
                    "Add to combat and roll initiative",
                  )}
                  aria-label={t(
                    "PF2E.Platform.Sheet.InitiativeAria",
                    "Roll initiative",
                  )}
                  onClick={rollInitiative}
                >
                  <span className="pf2e-d20">d20</span>
                </button>
              </header>
              <div className="pf2e-roll-row">
                <button
                  type="button"
                  className="pf2e-roll-button"
                  title={t(
                    "PF2E.Platform.Sheet.InitiativeTitle",
                    "Add to combat and roll initiative",
                  )}
                  onClick={rollInitiative}
                >
                  <span className="pf2e-d20">d20</span>
                </button>
                <span className="pf2e-roll-row__modifier">{signed(initiative)}</span>
              </div>
            </section>

            <section className="pf2e-sidebar__block">
              <header className="pf2e-sidebar__header">
                <h2>{t("PF2E.Platform.Sheet.Saves", "Saves")}</h2>
              </header>
              <ul className="pf2e-save-list">
                {SAVES.map((save) => {
                  const saveLabel = t(save.labelKey, save.label);
                  return (
                  <li className="pf2e-save" key={save.key}>
                    <span className="pf2e-save__name">{saveLabel}</span>
                    <RankBadge rank={system.saves?.[save.key]?.rank} />
                    <button
                      type="button"
                      className="pf2e-roll-button pf2e-roll-button--small"
                      title={formatMessage(
                        t("PF2E.Platform.Sheet.SaveTitle", "Saving throw: {save}"),
                        { save: saveLabel },
                      )}
                      onClick={() =>
                        sendChat(
                          rollD20Prefix(actor, save.key) +
                            signed(saveModifier(system, save.key)) +
                            " " +
                            saveLabel,
                        )
                      }
                    >
                      <span className="pf2e-d20">d20</span>
                    </button>
                    <span className="pf2e-save__modifier">
                      {signed(saveModifier(system, save.key))}
                    </span>
                  </li>
                  );
                })}
              </ul>
            </section>

            {IWR_SECTIONS.map((section) => {
              const entries = system.attributes?.[section.category] || [];
              const sectionLabel = t(section.labelKey, section.category);
              return (
                <section className="pf2e-sidebar__block" key={section.category}>
                  <header className="pf2e-sidebar__header">
                    <h2>
                      <span aria-hidden="true">{section.icon}</span> {sectionLabel}
                    </h2>
                    {editable ? (
                      <button
                        type="button"
                        className="pf2e-small-button"
                        title={formatMessage(
                          t("PF2E.Platform.Sheet.EditSection", "Edit: {section}"),
                          { section: sectionLabel },
                        )}
                        onClick={() => setModal({ category: section.category })}
                      >
                        ✎ {t("PF2E.Platform.Sheet.Edit", "Edit")}
                      </button>
                    ) : null}
                  </header>
                  <ul className="pf2e-iwr-tags">
                    {entries.length === 0 ? (
                      <li className="pf2e-empty-inline">
                        {t("PF2E.Platform.Sheet.None", "None")}
                      </li>
                    ) : (
                      entries.map((entry, index) => (
                        <li
                          className="pf2e-tag pf2e-tag--secondary"
                          key={entry.type + "-" + index}
                          title={
                            [entry.exceptions, entry.doubleVs]
                              .filter(Boolean)
                              .join(" · ") || undefined
                          }
                        >
                          {iwrLabel(entry.type, language)}
                          {section.category !== "immunities" && entry.value
                            ? " " + entry.value
                            : ""}
                        </li>
                      ))
                    )}
                  </ul>
                </section>
              );
            })}
          </aside>

          <div className="pf2e-main">
            <header className="pf2e-char-header">
              <div className="pf2e-char-header__name">
                <CommitInput
                  className="pf2e-char-name"
                  value={name}
                  disabled={!editable}
                  placeholder={t(
                    "PF2E.Platform.Sheet.CharacterName",
                    "Character name",
                  )}
                  onCommit={rename}
                />
                <div className="pf2e-char-header__sub">
                  {system.details?.ancestry?.value ||
                    t(
                      "PF2E.Platform.Sheet.AncestryNotSelected",
                      "Ancestry not selected",
                    )}{" "}
                  ·{" "}
                  {system.details?.class?.value ||
                    t(
                      "PF2E.Platform.Sheet.ClassNotSelected",
                      "Class not selected",
                    )}
                </div>
              </div>
              <div className="pf2e-char-header__level">
                <label>
                  <span>{t("PF2E.Platform.Sheet.Level", "Level")}</span>
                  <CommitInput
                    type="number"
                    min="1"
                    max="20"
                    value={level}
                    disabled={!editable}
                    aria-label={t("PF2E.Platform.Sheet.Level", "Level")}
                    onCommit={handleLevelChange}
                  />
                </label>
              </div>
              <div className="pf2e-char-header__xp">
                <label>
                  <span>{t("PF2E.Platform.Sheet.XP", "XP")}</span>
                  <CommitInput
                    type="number"
                    min="0"
                    value={system.details?.xp?.value || 0}
                    disabled={!editable}
                    onCommit={(value) =>
                      patchPath(["details", "xp", "value"], Math.max(0, Number(value) || 0))
                    }
                  />
                  <em>/ {system.details?.xp?.max || 1000}</em>
                </label>
                <progress
                  value={system.details?.xp?.value || 0}
                  max={system.details?.xp?.max || 1000}
                />
              </div>
              {isCharacterActor ? (
                <div className="pf2e-char-header__hero">
                <div
                  className="pf2e-hero-points"
                  role="group"
                  aria-label={t(
                    "PF2E.Platform.HeroPoints.Label",
                    "Очки Героя",
                  )}
                  title={t(
                    "PF2E.Platform.HeroPoints.TrackerTitle",
                    "ЛКМ: +1 Очко Героя · ПКМ: -1",
                  )}
                >
                  <span className="pf2e-hero-points__label">
                    ✦ {t("PF2E.Platform.HeroPoints.Label", "Очки Героя")}
                  </span>
                  <div className="pf2e-hero-points__stars">
                    {Array.from({
                      length: HeroPointsAndRest.HERO_POINTS_MAX,
                    }).map((_, index) => {
                      const stage = index + 1;
                      const filled = heroPoints.value >= stage;
                      return (
                        <button
                          key={"hero-point-" + stage}
                          type="button"
                          className={
                            "pf2e-hero-star" + (filled ? " is-filled" : "")
                          }
                          disabled={!editable}
                          aria-pressed={filled}
                          aria-label={formatMessage(
                            t(
                              "PF2E.Platform.HeroPoints.StarAria",
                              "Очко Героя {value}",
                            ),
                            { value: stage },
                          )}
                          title={t(
                            "PF2E.Platform.HeroPoints.TrackerTitle",
                            "ЛКМ: +1 Очко Героя · ПКМ: -1",
                          )}
                          onClick={() => adjustHeroPoints(1)}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            adjustHeroPoints(-1);
                          }}
                        >
                          ✦
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="pf2e-hero-actions">
                  {focusPool.max > 0 ? (
                    <button
                      type="button"
                      className="pf2e-hero-action"
                      disabled={!editable}
                      title={t(
                        "PF2E.Platform.HeroPoints.RefocusTitle",
                        "Фокусировка: восстановить 1 очко фокуса",
                      )}
                      onClick={performRefocus}
                    >
                      <UiIcon name="sparkles" size={14} /> {t("PF2E.Platform.HeroPoints.Refocus", "Фокусировка")}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="pf2e-hero-action"
                    disabled={!editable}
                    title={t(
                      "PF2E.Platform.HeroPoints.RestButtonTitle",
                      "Ночной отдых: восстановить ХП, ячейки заклинаний и фокус",
                    )}
                    onClick={performRestForTheNight}
                  >
                    <UiIcon name="cloud" size={14} />{" "}
                    {t(
                      "PF2E.Platform.HeroPoints.Rest",
                      "Ночной отдых",
                    )}
                  </button>
                </div>
              </div>
              ) : null}
            </header>

            <nav
              className="pf2e-sheet-nav"
              role="tablist"
              aria-label={t("PF2E.Platform.Sheet.TablistAria", "Sheet tabs")}
            >
              <span className="pf2e-sheet-nav__title">
                {t("PF2E.Platform.Sheet.Title", "Character Sheet")}
              </span>
              {SHEET_TABS.map((tab) => {
                const tabLabel = t(tab.labelKey, tab.label);
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.id}
                    className={
                      "pf2e-sheet-nav__tab" +
                      (activeTab === tab.id ? " pf2e-sheet-nav__tab--active" : "")
                    }
                    title={tabLabel}
                    onClick={() => setActiveTab(tab.id)}
                  >
                    <span className="pf2e-sheet-nav__icon" aria-hidden="true">
                      <UiIcon name={tab.icon} size={15} />
                    </span>
                    <span className="pf2e-sheet-nav__label">{tabLabel}</span>
                  </button>
                );
              })}
            </nav>

            <div className="pf2e-sheet-content" inert={!editable}>{renderTab()}</div>
          </div>
        </div>
        <span
          className="pf2e-sheet__resizer"
          role="separator"
          aria-label={t(
            "PF2E.Platform.Sheet.ResizeAria",
            "Resize character sheet",
          )}
          title={t(
            "PF2E.Platform.Sheet.ResizeTitle",
            "Drag to resize the character sheet",
          )}
          onPointerDown={handleResizePointerDown}
          onPointerMove={handleResizePointerMove}
          onPointerUp={handleResizePointerUp}
          onPointerCancel={handleResizePointerUp}
        />
      </section>
      {renderModal()}
    </div>,
    document.body,
  );
}
