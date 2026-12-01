import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { formatMessage, translateTrait, useTranslation } from "../i18n.js";
import { useStore } from "../StoreContext.jsx";
import UiIcon from "../icons/UiIcon.jsx";
import useWindowShade from "./useWindowShade.js";
import EnrichedText from "../EnrichedText.jsx";
import { handleIconError, resolveIconPath } from "../icon-resolver.js";
import {
  OWNERSHIP_LEVELS,
  canEditActor,
  canViewActor,
  getOwnershipLevel,
} from "../permissions.js";
import { showToast } from "../toast.js";
import { buildAttackRollPayload } from "../attack-targets.js";
import {
  ABILITIES,
  SAVES,
  SKILL_BY_KEY,
  clampHpToMax,
  iwrLabel,
  languageLabel,
  parseHpInput,
  signed,
} from "./character/character-data.js";
import NpcStatblock from "@pf2e/core/src/actor/npc-statblock.js";
import EffectDuration from "@pf2e/core/src/Core/Rules/effect-duration.js";
import { readDragPayload } from "../drag-payloads.js";

const DEFAULT_WIDTH = 560;
const DEFAULT_HEIGHT = 760;

const SIZE_LABELS = {
  tiny: "PF2E.Platform.Sheet.SizeTiny",
  sm: "PF2E.Platform.Sheet.SizeSmall",
  med: "PF2E.Platform.Sheet.SizeMedium",
  lg: "PF2E.Platform.Sheet.SizeLarge",
  huge: "PF2E.Platform.Sheet.SizeHuge",
  grg: "PF2E.Platform.Sheet.SizeGargantuan",
  gargantuan: "PF2E.Platform.Sheet.SizeGargantuan",
};

const RARITY_KEYS = {
  common: "PF2E.Platform.Option.Rarity.Common",
  uncommon: "PF2E.Platform.Option.Rarity.Uncommon",
  rare: "PF2E.Platform.Option.Rarity.Rare",
  unique: "PF2E.Platform.Option.Rarity.Unique",
};

const SENSE_LABELS = {
  darkvision: "PF2E.Platform.Npc.SenseDarkvision",
  "greater-darkvision": "PF2E.Platform.Npc.SenseGreaterDarkvision",
  "low-light-vision": "PF2E.Platform.Npc.SenseLowLight",
  lowlight: "PF2E.Platform.Npc.SenseLowLight",
  scent: "PF2E.Platform.Npc.SenseScent",
  tremorsense: "PF2E.Platform.Npc.SenseTremorsense",
  echolocation: "PF2E.Platform.Npc.SenseEcholocation",
  truesight: "PF2E.Platform.Npc.SenseTruesight",
  "see-invisibility": "PF2E.Platform.Npc.SenseSeeInvisibility",
};

function signedLabel(value) {
  return signed(Number(value) || 0);
}

function traitLabel(slug) {
  return String(slug || "")
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/**
 * Committed HP input: accepts an absolute value or a delta (`+7` / `-12`).
 */
function HpInput({ value, max, disabled, title, onCommit }) {
  const [draft, setDraft] = useState(String(value ?? 0));

  useEffect(() => {
    setDraft(String(value ?? 0));
  }, [value]);

  const commit = () => {
    const parsed = parseHpInput(draft, value);
    if (parsed === null) {
      setDraft(String(value ?? 0));
      return;
    }
    const next = clampHpToMax(parsed, max);
    setDraft(String(next));
    if (next !== value) {
      onCommit(next);
    }
  };

  return (
    <input
      className="pf2e-input pf2e-npc-hp__input"
      type="text"
      inputMode="numeric"
      value={draft}
      disabled={disabled}
      title={title}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}

/** PF2e action-cost badge. Passive abilities intentionally render nothing. */
function ActionGlyph({ glyph }) {
  if (glyph === null || glyph === undefined || glyph === "") {
    return null;
  }
  const actionIcon = {
    "1": "action-1",
    "2": "action-2",
    "3": "action-3",
    R: "action-reaction",
    F: "action-free",
    "◆": "action-1",
    "◆◆": "action-2",
    "◆◆◆": "action-3",
    "◇": "action-free",
    "↻": "action-reaction",
  }[glyph];
  return actionIcon ? (
    <UiIcon name={actionIcon} size={16} className="pf2e-npc-glyph" />
  ) : (
    <span className="pf2e-npc-glyph" aria-hidden="true">{glyph}</span>
  );
}

function SectionTitle({ children, hint }) {
  return (
    <div className="pf2e-npc-section__title">
      <span>{children}</span>
      {hint ? <span className="pf2e-npc-section__hint">{hint}</span> : null}
    </div>
  );
}

/**
 * Phase 9.2: compact Bestiary-style NPC / Hazard statblock.
 *
 * The sheet follows the same ownership matrix as `CharacterSheet`
 * (`canViewActor` / `canEditActor`) and routes every attack through the shared
 * `buildAttackRollPayload` contract from Step 7.1/7.3. Damage buttons post the
 * typed `attack-card` payload from Step 7.2 so the chat renders IWR controls.
 */
export default function NpcSheet({
  actorId,
  actor: previewActor = null,
  previewOnly = false,
  onClose,
  onImportToActors,
}) {
  const { shaded, toggleShade, headerDoubleClickProps } = useWindowShade();
  const { networkClient, directories, users, myUserId, activeRole } = useStore();
  const { t, language } = useTranslation();

  const actor = useMemo(() => {
    if (previewActor) {
      return previewActor;
    }
    const entries = directories?.actors?.entries || [];
    return entries.find((entry) => entry.id === actorId) || null;
  }, [directories, actorId, previewActor]);
  const resolvedActorId = actor?.id || actor?._id || actorId || null;

  const [system, setSystem] = useState(() => actor?.system || {});
  const [items, setItems] = useState(() =>
    Array.isArray(actor?.items) ? actor.items : [],
  );
  const [name, setName] = useState(actor?.name || "");
  const [expanded, setExpanded] = useState(() => new Set());
  const [error, setError] = useState("");
  const [position, setPosition] = useState(null);
  const [sheetSize, setSheetSize] = useState(null);
  const dragRef = useRef(null);
  const resizeRef = useRef(null);
  const sheetRef = useRef(null);

  const actorType = String(actor?.actorType || actor?.type || "npc").toLowerCase();
  const isHazard = actorType === "hazard";
  const permission = getOwnershipLevel(actor, myUserId, activeRole);
  const canView = previewOnly || canViewActor(actor, myUserId, activeRole);
  const editable = !previewOnly && canEditActor(actor, myUserId, activeRole);

  useEffect(() => {
    if (actor && !canView) {
      showToast(t("PF2E.Platform.Sheet.AccessDenied", "Access denied"), {
        kind: "error",
      });
      onClose();
    }
  }, [actor, canView, onClose, t]);

  // Re-sync the local drafts after a server echo or when switching actors.
  useEffect(() => {
    setSystem(actor?.system || {});
    setItems(Array.isArray(actor?.items) ? actor.items : []);
    setName(actor?.name || "");
    setExpanded(new Set());
    setError("");
    setPosition(null);
    setSheetSize(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedActorId]);

  useEffect(() => {
    if (!actor) {
      return;
    }
    setSystem((current) =>
      JSON.stringify(current) === JSON.stringify(actor.system)
        ? current
        : actor.system || {},
    );
    const normalizedItems = Array.isArray(actor?.items) ? actor.items : [];
    setItems((current) =>
      JSON.stringify(current) === JSON.stringify(normalizedItems)
        ? current
        : normalizedItems,
    );
    setName((current) => (current === actor.name ? current : actor.name || ""));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actor ? actor.system : null, actor ? actor.items : null, actor ? actor.name : null]);

  const stat = useMemo(
    () =>
      NpcStatblock.prepareNpcStatblock({
      id: actor?.id || actor?._id || null,
        name: name || actor?.name || "",
        img: actor?.img || "",
        actorType,
        system,
        items,
      }),
    [actor, actorType, name, system, items],
  );

  const owner = useMemo(() => {
    const ownership = actor?.ownership || {};
    const owners = Object.keys(ownership).filter(
      (key) => key !== "default" && ownership[key] === OWNERSHIP_LEVELS.OWNER,
    );
    return (
      (users || []).find((user) => owners.includes(user.id)) ||
      (users || []).find((user) => user.characterId === actorId) ||
      null
    );
  }, [users, actor, actorId]);

  const sendChat = (text, plain = false, visibility = "public", card = null, roll = null) => {
    if (!networkClient || !text) {
      return;
    }
    const message =
      text.startsWith("/r ") || plain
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

  const persist = (nextSystem, nextItems, nextName) => {
    setSystem(nextSystem);
    if (nextItems !== undefined) {
      setItems(nextItems);
    }
    if (nextName !== undefined) {
      setName(nextName);
    }
    if (!editable || !networkClient || !actor) {
      return;
    }
    networkClient
      .updateActor(actor.id, {
        name: nextName,
        system: nextSystem,
        items: nextItems,
      })
      .catch((saveError) => {
        setError(
          saveError.message ||
            t("PF2E.Platform.Sheet.SaveFailed", "Failed to save the changes."),
        );
      });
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

  const handleSheetDrop = (event) => {
    if (!editable) {
      return;
    }
    const payload = readDragPayload(event.dataTransfer);
    if (!payload || payload.type !== "compendium-item" || !payload.entry) {
      return;
    }
    if (payload.category !== "effects" && payload.entry.type !== "effect") {
      return;
    }
    event.preventDefault();
    addCompendiumEffect(payload.category, payload.entry).catch((fetchError) => {
      setError(
        fetchError.message ||
          t("PF2E.Platform.Effect.ApplyFailed", "Failed to apply the effect."),
      );
    });
  };

  /**
   * Phase 11.2: bind a dropped effect document to this NPC's `actor.items[]`.
   */
  const addCompendiumEffect = async (category, entry) => {
    let document = entry && entry.system ? entry : null;
    if (!document) {
      const response = await fetch(
        "/api/compendiums/" +
          encodeURIComponent(category) +
          "/" +
          encodeURIComponent(entry.id) +
          "?lang=" +
          encodeURIComponent(language),
        { headers: { Accept: "application/json" } },
      );
      if (!response.ok) {
        throw new Error("HTTP " + response.status + " " + response.statusText);
      }
      document = await response.json();
    }
    const effect = EffectDuration.createActorEffectFromDocument(document);
    let id = effect.id;
    let suffix = 2;
    const list = Array.isArray(items) ? items : [];
    while (list.some((item) => item.id === id)) {
      id = effect.id + "-" + suffix;
      suffix += 1;
    }
    effect.id = id;
    persist(system, [...list, effect]);
    showToast(
      formatMessage(
        t("PF2E.Platform.Effect.Applied", "Эффект наложен: {name}"),
        { name: effect.name },
      ),
      { kind: "success" },
    );
  };

  const patchAttributesHp = (updates) => {
    const next = {
      ...system,
      attributes: {
        ...(system.attributes || {}),
        hp: {
          ...((system.attributes || {}).hp || {}),
          ...updates,
        },
      },
    };
    persist(next);
  };

  const rollCheck = (modifier, label, blind = false) => {
    const suffix = blind
      ? t("PF2E.Platform.Npc.SecretSuffix", "(secret)")
      : "";
    const text =
      "/r 1d20" +
      signed(Number(modifier) || 0) +
      " " +
      label +
      (suffix ? " " + suffix : "");
    sendChat(text, false, blind ? "blind" : "public");
  };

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

  const toggleExpanded = (id) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const attackerSnapshot = {
    id: actor?.id || null,
    name: name || actor?.name || "",
    actorType,
    system,
    items,
  };

  const rollAttack = (strike, modifier, suffixKey, suffixFallback) => {
    const suffix = t(
      suffixKey,
      suffixFallback,
    );
    const label =
      strike.name +
      (suffix ? " " + suffix : "") +
      " " +
      t("PF2E.Platform.Npc.AttackSuffix", "— attack");
    const roll = buildAttackRollPayload({ actor: attackerSnapshot });
    sendChat(
      "/r 1d20" + signed(Number(modifier) || 0) + " " + label,
      false,
      "public",
      null,
      roll,
    );
  };

  const rollDamage = (strike, damageRoll) => {
    const formula = damageRoll.formula || "1d6";
    const typeLabel = iwrLabel(damageRoll.damageType, language);
    const text =
      "/r " +
      formula +
      " " +
      strike.name +
      " " +
      t("PF2E.Platform.Npc.DamageSuffix", "— damage");
    sendChat(text, false, "public", {
      type: "attack-card",
      actorId: actor?.id || null,
      name: strike.name,
      damageFormula: formula,
      damageType: damageRoll.damageType || "untyped",
      damageTraits: Array.isArray(strike.traits) ? strike.traits : [],
      basicSave: false,
      description:
        strike.name +
        " · " +
        formula +
        " " +
        typeLabel,
    });
  };

  const sendAbilityCard = (ability) => {
    if (!ability) {
      return;
    }
    const traits = Array.isArray(ability.traits) ? ability.traits : [];
    const description = ability.description || "";
    sendChat(
      ability.name + (description ? ": " + description : ""),
      true,
      "public",
      {
        type: "spell-card",
        actorId: actor?.id || null,
        name: ability.name,
        description,
        damageTraits: traits,
      },
    );
  };

  const sendSpellCard = (entry, spell) => {
    if (!spell) {
      return;
    }
    const description = spell.description || "";
    sendChat(
      spell.name +
        (entry ? " (" + entry.name + ")" : "") +
        (description ? ": " + description : ""),
      true,
      "public",
      {
        type: "spell-card",
        actorId: actor?.id || null,
        spellId: spell.id || null,
        name: spell.name,
        description,
        damageTraits: Array.isArray(spell.traits) ? spell.traits : [],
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
    } catch (pointerError) {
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
    } catch (pointerError) {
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
    setPosition((current) => current || { x: rect.left, y: rect.top });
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
    } catch (pointerError) {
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
      width: Math.min(
        maxWidth,
        Math.max(420, drag.width + event.clientX - drag.startX),
      ),
      height: Math.min(
        maxHeight,
        Math.max(360, drag.height + event.clientY - drag.startY),
      ),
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
    } catch (pointerError) {
      // Synthetic pointer events have no active pointer id.
    }
  };

  if (!actor) {
    return createPortal(
      <div className="modal-backdrop pf2e-sheet-backdrop" role="presentation">
        <div className="modal-window">
          <header className="modal-window__header">
            <h2 className="modal-window__title">
              {t("PF2E.Platform.Npc.NotFoundTitle", "Statblock not found")}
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

  const sizeKey = SIZE_LABELS[stat.size] || SIZE_LABELS.med;
  const rarityClass = ["uncommon", "rare", "unique"].includes(stat.rarity)
    ? " pf2e-npc-tag--" + stat.rarity
    : "";
  const hazardKind =
    stat.hazard && stat.hazard.isComplex
      ? t("PF2E.Platform.Npc.Complex", "Complex")
      : t("PF2E.Platform.Npc.Simple", "Simple");
  const levelLine = isHazard
    ? formatMessage(
        t("PF2E.Platform.Npc.HazardLevel", "Hazard {level} · {kind}"),
        { level: stat.level, kind: hazardKind },
      )
    : formatMessage(
        t("PF2E.Platform.Npc.CreatureLevel", "Creature {level}"),
        { level: stat.level },
      );

  const saveLabels = {
    fortitude: t("PF2E.Platform.Save.Fortitude", "Fortitude"),
    reflex: t("PF2E.Platform.Save.Reflex", "Reflex"),
    will: t("PF2E.Platform.Save.Will", "Will"),
  };

  const renderAbilityList = (abilities, emptyKey, emptyFallback) => {
    if (!abilities || abilities.length === 0) {
      return (
        <p className="pf2e-npc-empty">
          {t(emptyKey, emptyFallback)}
        </p>
      );
    }
    return (
      <ul className="pf2e-npc-abilities">
        {abilities.map((ability) => {
          const open = previewOnly || expanded.has(ability.id);
          return (
            <li
              className={
                "pf2e-npc-ability" + (open ? " pf2e-npc-ability--open" : "")
              }
              key={ability.id}
            >
              <button
                type="button"
                className="pf2e-npc-ability__header"
                aria-expanded={open}
                onClick={() => toggleExpanded(ability.id)}
              >
                <ActionGlyph glyph={ability.glyph} />
                <span className="pf2e-npc-ability__name">{ability.name}</span>
                <span className="pf2e-npc-ability__chevron" aria-hidden="true">
                  {open ? "▾" : "▸"}
                </span>
              </button>
              {ability.traits && ability.traits.length > 0 ? (
                <div className="pf2e-npc-traits pf2e-npc-traits--inline">
            {ability.traits.map((trait) => (
                    <span className="pf2e-npc-tag pf2e-npc-tag--trait" key={trait}>
                      {translateTrait(trait)}
                    </span>
                  ))}
                </div>
              ) : null}
              {open && ability.description ? (
                <EnrichedText
                  text={ability.description}
                  actor={attackerSnapshot}
                  className="pf2e-npc-ability__description"
                />
              ) : null}
              <button
                type="button"
                className="pf2e-npc-icon-button pf2e-npc-ability__send"
                title={t("PF2E.Platform.Npc.SendToChat", "Send to chat")}
                aria-label={t("PF2E.Platform.Npc.SendToChat", "Send to chat")}
                onClick={() => sendAbilityCard(ability)}
              >
                <UiIcon name="chat" size={14} />
              </button>
            </li>
          );
        })}
      </ul>
    );
  };

  const spellGroups = [];
  for (const entry of stat.spellcasting) {
    const groups = new Map();
    for (const spell of entry.spells) {
      const rank = Number(spell.rank) || 0;
      if (!groups.has(rank)) {
        groups.set(rank, []);
      }
      groups.get(rank).push(spell);
    }
    spellGroups.push({
      entry,
      groups: Array.from(groups.entries()).sort((a, b) => b[0] - a[0]),
    });
  }

  const attributeKeys = ABILITIES.map((ability) => ({
    ...ability,
    value: stat.abilities[ability.key] || 0,
  }));

  return createPortal(
    <div className="pf2e-sheet-backdrop" role="presentation">
      <section
        ref={sheetRef}
        className={
          "pf2e-sheet pf2e-npc-sheet" +
          (shaded ? " is-window-shaded window--shaded" : "") +
          (!editable ? " pf2e-sheet--readonly" : "") +
          (isHazard ? " pf2e-npc-sheet--hazard" : "")
        }
        role="dialog"
        aria-label={
          t("PF2E.Platform.Npc.SheetTitle", "NPC statblock") + ": " + stat.name
        }
        onDragOver={handleSheetDragOver}
        onDrop={handleSheetDrop}
        style={{
          ...(position
            ? { left: position.x + "px", top: position.y + "px", transform: "none" }
            : {}),
          width: (sheetSize ? sheetSize.width : DEFAULT_WIDTH) + "px",
          height:
            (sheetSize ? sheetSize.height : Math.min(DEFAULT_HEIGHT, window.innerHeight - 24)) +
            "px",
        }}
      >
        <header
          className="pf2e-sheet__chrome pf2e-npc-chrome"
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
              <UiIcon name={isHazard ? "alert" : "skull"} size={18} />
            </span>
            <span>{stat.name}</span>
          </div>
          <div className="pf2e-sheet__chrome-status">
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
            {owner ? (
              <span className="pf2e-owner-badge">
                {formatMessage(
                  t("PF2E.Platform.Sheet.PlayerOwner", "Player: {name}"),
                  { name: owner.name },
                )}
              </span>
            ) : null}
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
              title={t("PF2E.Platform.Sheet.Close", "Close sheet")}
              aria-label={t(
                "PF2E.Platform.Npc.CloseAria",
                "Close statblock",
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

        <div className="pf2e-npc-body">
          <header className="pf2e-npc-header">
            <img
              className="pf2e-npc-portrait"
              src={resolveIconPath(stat.img, {
                type: actorType,
                traits: stat.traits,
              })}
              alt={stat.name}
              onError={handleIconError}
              draggable={false}
            />
            <div className="pf2e-npc-header__body">
              <h1 className="pf2e-npc-name">{stat.name}</h1>
              <div className="pf2e-npc-subtitle">{levelLine}</div>
              <div className="pf2e-npc-hp-row">
                <span className="pf2e-npc-hp__label">
                  {t("PF2E.Platform.Npc.HitPoints", "HP")}
                </span>
                <HpInput
                  value={stat.hp.value}
                  max={stat.hp.max}
                  disabled={!editable || previewOnly}
                  title={t(
                    "PF2E.Platform.Sheet.HpInputTitle",
                    "Enter a number or a delta (+10 / -5)",
                  )}
                  onCommit={(value) => patchAttributesHp({ value })}
                />
                <span className="pf2e-npc-hp__max">/ {stat.hp.max}</span>
                {stat.hp.temp > 0 ? (
                  <span className="pf2e-npc-hp__temp">
                    +{stat.hp.temp}{" "}
                    {t("PF2E.Platform.Npc.TempHpShort", "temp")}
                  </span>
                ) : null}
                {system.details?.hpDetails ? (
                  <span className="pf2e-npc-stat__detail">
                    {system.details.hpDetails}
                  </span>
                ) : null}
                {previewOnly ? (
                  <button
                    type="button"
                    className="pf2e-npc-initiative"
                    onClick={() => onImportToActors?.(actor)}
                    title={t(
                      "PF2E.Platform.Npc.ImportToActorsTitle",
                      "Create an actor in the Actors directory",
                    )}
                  >
                    {t("PF2E.Platform.Npc.ImportToActors", "+ Add to Actors")}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="pf2e-npc-initiative"
                    onClick={rollInitiative}
                    title={t(
                      "PF2E.Platform.Sheet.InitiativeTitle",
                      "Add to combat and roll initiative",
                    )}
                  >
                    <UiIcon name="d20" size={14} /> {t("PF2E.Platform.Npc.Initiative", "Initiative")}
                  </button>
                )}
              </div>
            </div>
          </header>

          <div className="pf2e-npc-traits">
            <span className="pf2e-npc-tag pf2e-npc-tag--level">
              {t("PF2E.Platform.Npc.Level", "Level")} {stat.level}
            </span>
            <span className={"pf2e-npc-tag pf2e-npc-tag--rarity" + rarityClass}>
              {RARITY_KEYS[stat.rarity]
                ? t(RARITY_KEYS[stat.rarity], traitLabel(stat.rarity))
                : traitLabel(stat.rarity)}
            </span>
            <span className="pf2e-npc-tag pf2e-npc-tag--size">
              {t(sizeKey, "Medium")}
            </span>
            {stat.traits.map((trait) => (
              <span className="pf2e-npc-tag pf2e-npc-tag--trait" key={trait}>
                {translateTrait(trait)}
              </span>
            ))}
          </div>

          {!isHazard ? (
            <section className="pf2e-npc-section">
              <SectionTitle
                hint={t("PF2E.Platform.Npc.SensesAndSkillsHint", "Senses · Skills")}
              >
                {t("PF2E.Platform.Npc.SensesAndSkills", "Senses & Skills")}
              </SectionTitle>

              <div className="pf2e-npc-line">
                <span className="pf2e-npc-line__label">
                  {t("PF2E.Platform.Npc.Perception", "Perception")}
                </span>
                <button
                  type="button"
                  className="pf2e-npc-roll"
                  title={formatMessage(
                    t("PF2E.Platform.Npc.PerceptionTitle", "Roll Perception {mod}"),
                    { mod: signedLabel(stat.perception.mod) },
                  )}
                  onClick={() =>
                    rollCheck(
                      stat.perception.mod,
                      t("PF2E.Platform.Npc.Perception", "Perception"),
                    )
                  }
                >
                  {signedLabel(stat.perception.mod)}
                </button>
                {stat.perception.details ? (
                  <span className="pf2e-npc-stat__detail">
                    {stat.perception.details}
                  </span>
                ) : null}
                <button
                  type="button"
                  className="pf2e-npc-icon-button"
                  title={t(
                    "PF2E.Platform.Npc.SecretRollTitle",
                    "Secret check (blind roll)",
                  )}
                  aria-label={t(
                    "PF2E.Platform.Npc.SecretRollTitle",
                    "Secret check (blind roll)",
                  )}
                  onClick={() =>
                    rollCheck(
                      stat.perception.mod,
                      t("PF2E.Platform.Npc.Perception", "Perception"),
                      true,
                    )
                  }
                >
                  <UiIcon name="eye" size={14} />
                </button>
              </div>

              <div className="pf2e-npc-line">
                <span className="pf2e-npc-line__label">
                  {t("PF2E.Platform.Npc.Senses", "Senses")}
                </span>
                <span className="pf2e-npc-line__value">
                  {stat.perception.senses.length === 0
                    ? t("PF2E.Platform.Npc.NoSenses", "—")
                    : stat.perception.senses
                        .map((sense) => {
                          const key = SENSE_LABELS[String(sense.type).toLowerCase()];
                          const label = key
                            ? t(key, traitLabel(sense.type))
                            : traitLabel(sense.type);
                          return sense.range
                            ? label + " " + sense.range + " ft."
                            : label;
                        })
                        .join(", ")}
                </span>
              </div>

              <div className="pf2e-npc-line">
                <span className="pf2e-npc-line__label">
                  {t("PF2E.Platform.Npc.Languages", "Languages")}
                </span>
                <span className="pf2e-npc-line__value">
                  {stat.languages.list.length === 0
                    ? t("PF2E.Platform.Npc.NoLanguages", "—")
                    : stat.languages.list
                        .map((slug) => languageLabel(slug, language))
                        .join(", ")}
                  {stat.languages.details
                    ? " · " + stat.languages.details
                    : ""}
                </span>
              </div>

              <div className="pf2e-npc-line pf2e-npc-line--skills">
                <span className="pf2e-npc-line__label">
                  {t("PF2E.Platform.Npc.Skills", "Skills")}
                </span>
                <span className="pf2e-npc-skills">
                  {stat.skills.length === 0 ? (
                    <span className="pf2e-npc-line__value">
                      {t("PF2E.Platform.Npc.NoSkills", "—")}
                    </span>
                  ) : (
                    stat.skills.map((skill, index) => {
                      const meta = SKILL_BY_KEY[skill.slug];
                      const label = meta
                        ? t(meta.labelKey, meta.name || meta.label)
                        : traitLabel(skill.slug);
                      return (
                        <span className="pf2e-npc-skill" key={skill.slug}>
                          {index > 0 ? (
                            <span className="pf2e-npc-skill__comma">, </span>
                          ) : null}
                          <button
                            type="button"
                            className="pf2e-npc-skill__roll"
                            title={formatMessage(
                              t(
                                "PF2E.Platform.Npc.SkillTitle",
                                "{skill} {mod} — click to roll, right-click for a secret check",
                              ),
                              { skill: label, mod: signedLabel(skill.mod) },
                            )}
                            onClick={() =>
                              rollCheck(skill.mod, label)
                            }
                            onContextMenu={(event) => {
                              event.preventDefault();
                              rollCheck(skill.mod, label, true);
                            }}
                          >
                            {label} {signedLabel(skill.mod)}
                          </button>
                          <button
                            type="button"
                            className="pf2e-npc-skill__blind"
                            title={t(
                              "PF2E.Platform.Npc.SecretRollTitle",
                              "Secret check (blind roll)",
                            )}
                            aria-label={t(
                              "PF2E.Platform.Npc.SecretRollTitle",
                              "Secret check (blind roll)",
                            )}
                            onClick={() => rollCheck(skill.mod, label, true)}
                          >
                            <UiIcon name="eye" size={14} />
                          </button>
                        </span>
                      );
                    })
                  )}
                </span>
              </div>

              <div className="pf2e-npc-line">
                <span className="pf2e-npc-line__label">
                  {t("PF2E.Platform.Npc.Attributes", "Attributes")}
                </span>
                <span className="pf2e-npc-attributes">
                  {attributeKeys.map((ability) => (
                    <span className="pf2e-npc-attribute" key={ability.key}>
                      <span className="pf2e-npc-attribute__label">
                        {t(ability.abbrKey, ability.abbr)}
                      </span>
                      <span className="pf2e-npc-attribute__value">
                        {signedLabel(ability.value)}
                      </span>
                    </span>
                  ))}
                </span>
              </div>

              <div className="pf2e-npc-line">
                <span className="pf2e-npc-line__label">
                  {t("PF2E.Platform.Npc.Items", "Items")}
                </span>
                <span className="pf2e-npc-line__value">
                  {stat.equipment.length === 0 ? (
                    t("PF2E.Platform.Npc.NoItems", "—")
                  ) : (
                    stat.equipment.map((item) => (
                      <span className="pf2e-npc-tag pf2e-npc-tag--item" key={item.id}>
                        {item.name}
                        {item.quantity > 1 ? " ×" + item.quantity : ""}
                      </span>
                    ))
                  )}
                </span>
              </div>

              <div className="pf2e-npc-section__group">
                <div className="pf2e-npc-section__subtitle">
                  {t(
                    "PF2E.Platform.Npc.InteractionAbilities",
                    "Interaction Abilities",
                  )}
                </div>
                {renderAbilityList(
                  stat.interactionAbilities,
                  "PF2E.Platform.Npc.NoInteractionAbilities",
                  "No interaction abilities.",
                )}
              </div>
            </section>
          ) : null}

          <section className="pf2e-npc-section pf2e-npc-section--defence">
            <SectionTitle
              hint={
                isHazard
                  ? t("PF2E.Platform.Npc.HazardDefence", "Hazard defence")
                  : t("PF2E.Platform.Npc.DefenceHint", "AC · Saves · IWR")
              }
            >
              {t("PF2E.Platform.Npc.Defence", "Defence")}
            </SectionTitle>

            <div className="pf2e-npc-defence-grid">
              <div className="pf2e-npc-stat">
                <span className="pf2e-npc-stat__label">
                  {t("PF2E.Platform.Npc.AC", "AC")}
                </span>
                <span className="pf2e-npc-stat__value">{stat.ac.value}</span>
                {stat.ac.details ? (
                  <span className="pf2e-npc-stat__detail">{stat.ac.details}</span>
                ) : null}
                {system.details?.acDetails ? (
                  <span className="pf2e-npc-stat__detail">
                    {system.details.acDetails}
                  </span>
                ) : null}
              </div>
              <div className="pf2e-npc-stat pf2e-npc-stat--hp">
                <span className="pf2e-npc-stat__label">
                  {t("PF2E.Platform.Npc.HitPoints", "HP")}
                </span>
                <span className="pf2e-npc-stat__value">
                  {stat.hp.value} / {stat.hp.max}
                  {stat.hp.temp > 0 ? " (+" + stat.hp.temp + ")" : ""}
                </span>
              </div>
              {isHazard ? (
                <>
                  <div className="pf2e-npc-stat">
                    <span className="pf2e-npc-stat__label">
                      {t("PF2E.Platform.Npc.Hardness", "Hardness")}
                    </span>
                    <span className="pf2e-npc-stat__value">{stat.hardness}</span>
                  </div>
                  <div className="pf2e-npc-stat">
                    <span className="pf2e-npc-stat__label">
                      {t("PF2E.Platform.Npc.Stealth", "Stealth")}
                    </span>
                    <span className="pf2e-npc-stat__value">
                      {signedLabel(stat.hazard.stealthMod)}
                      <span className="pf2e-npc-stat__detail">
                        {formatMessage(
                          t("PF2E.Platform.Npc.StealthDc", "DC {dc}"),
                          { dc: stat.hazard.stealthDc },
                        )}
                      </span>
                    </span>
                  </div>
                </>
              ) : null}
            </div>

            {!isHazard ? (
              <div className="pf2e-npc-saves">
                {SAVES.map((save) => {
                  const value = stat.saves[save.key]?.value || 0;
                  return (
                    <button
                      type="button"
                      className="pf2e-npc-save"
                      key={save.key}
                      title={formatMessage(
                        t("PF2E.Platform.Sheet.SaveTitle", "Saving throw: {save}"),
                        { save: saveLabels[save.key] },
                      )}
                      onClick={() => rollCheck(value, saveLabels[save.key])}
                    >
                      <span className="pf2e-npc-save__name">
                        {saveLabels[save.key]}
                      </span>
                      <span className="pf2e-npc-save__value">
                        {signedLabel(value)}
                      </span>
                      {stat.saves[save.key]?.detail ? (
                        <span className="pf2e-npc-stat__detail">
                          {stat.saves[save.key].detail}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
            {!isHazard && system.details?.saveDetails ? (
              <div className="pf2e-npc-line">
                <span className="pf2e-npc-line__label">
                  {t("PF2E.Platform.Npc.Saves", "Saving Throws")}
                </span>
                <span className="pf2e-npc-line__value">
                  {system.details.saveDetails}
                </span>
              </div>
            ) : null}

            {[
              ["immunities", "PF2E.Platform.Npc.Immunities", "Immunities"],
              ["weaknesses", "PF2E.Platform.Npc.Weaknesses", "Weaknesses"],
              ["resistances", "PF2E.Platform.Npc.Resistances", "Resistances"],
            ].map(([key, keyLabel, fallback]) => {
              const entries = stat[key] || [];
              if (entries.length === 0) {
                return null;
              }
              return (
                <div className="pf2e-npc-line" key={key}>
                  <span className="pf2e-npc-line__label">{t(keyLabel, fallback)}</span>
                  <span className="pf2e-npc-line__value">
                    {entries
                      .map((entry) => {
                        const label = iwrLabel(entry.type, language);
                        const value =
                          entry.value !== null ? " " + entry.value : "";
                        const exceptions =
                          entry.exceptions && entry.exceptions.length > 0
                            ? " (" +
                              entry.exceptions
                                .map((item) => iwrLabel(item, language))
                                .join(", ") +
                              ")"
                            : "";
                        return label + value + exceptions;
                      })
                      .join(", ")}
                  </span>
                </div>
              );
            })}

            {!isHazard ? (
              <div className="pf2e-npc-section__group">
                <div className="pf2e-npc-section__subtitle">
                  {t(
                    "PF2E.Platform.Npc.DefensiveAbilities",
                    "Defensive Abilities",
                  )}
                </div>
                {renderAbilityList(
                  stat.defensiveAbilities,
                  "PF2E.Platform.Npc.NoDefensiveAbilities",
                  "No defensive abilities.",
                )}
              </div>
            ) : null}
          </section>

          <section className="pf2e-npc-section pf2e-npc-section--offence">
            <SectionTitle
              hint={t("PF2E.Platform.Npc.AttackHint", "Strikes · Spells · Abilities")}
            >
              {t("PF2E.Platform.Npc.AttackAndAbilities", "Attacks & Abilities")}
            </SectionTitle>

            {stat.speed.land > 0 || stat.speed.other.length > 0 ? (
              <div className="pf2e-npc-line">
                <span className="pf2e-npc-line__label">
                  {t("PF2E.Platform.Npc.Speed", "Speed")}
                </span>
                <span className="pf2e-npc-line__value">
                  {stat.speed.land > 0 ? stat.speed.land + " ft." : ""}
                  {stat.speed.other.map((speed) => (
                    <span key={speed.type}>
                      {stat.speed.land > 0 ? ", " : ""}
                      {translateTrait(speed.type)} {speed.value} ft.
                    </span>
                  ))}
                </span>
              </div>
            ) : null}
            {system.details?.speedDetails ? (
              <div className="pf2e-npc-line">
                <span className="pf2e-npc-line__label">
                  {t("PF2E.Platform.Npc.Speed", "Speed")}
                </span>
                <span className="pf2e-npc-line__value">
                  {system.details.speedDetails}
                </span>
              </div>
            ) : null}

            <div className="pf2e-npc-strikes">
              {stat.strikes.length === 0 ? (
                <p className="pf2e-npc-empty">
                  {t("PF2E.Platform.Npc.NoStrikes", "No strikes.")}
                </p>
              ) : (
                stat.strikes.map((strike) => (
                  <div className="pf2e-npc-strike" key={strike.id}>
                    <div className="pf2e-npc-strike__main">
                      <ActionGlyph glyph={strike.glyph} />
                      <span className="pf2e-npc-strike__name">{strike.name}</span>
                      <span className="pf2e-npc-strike__kind">
                        {strike.kind === "ranged"
                          ? t("PF2E.Platform.Npc.Ranged", "Ranged")
                          : t("PF2E.Platform.Npc.Melee", "Melee")}
                      </span>
                    </div>
                    <div className="pf2e-npc-strike__buttons">
                      <button
                        type="button"
                        className="pf2e-npc-attack"
                        title={formatMessage(
                          t("PF2E.Platform.Npc.AttackTitle", "Attack {mod}"),
                          { mod: signedLabel(strike.bonus) },
                        )}
                        onClick={() =>
                          rollAttack(
                            strike,
                            strike.bonus,
                            "PF2E.Platform.Npc.FirstAttack",
                            "(1st)",
                          )
                        }
                      >
                        {signedLabel(strike.bonus)}
                      </button>
                      <button
                        type="button"
                        className="pf2e-npc-attack pf2e-npc-attack--map"
                        title={formatMessage(
                          t("PF2E.Platform.Npc.SecondAttack", "Second attack {mod}"),
                          { mod: signedLabel(strike.map2) },
                        )}
                        onClick={() =>
                          rollAttack(
                            strike,
                            strike.map2,
                            "PF2E.Platform.Sheet.SecondSuffix",
                            "(2nd)",
                          )
                        }
                      >
                        {signedLabel(strike.map2)}
                      </button>
                      <button
                        type="button"
                        className="pf2e-npc-attack pf2e-npc-attack--map"
                        title={formatMessage(
                          t("PF2E.Platform.Npc.ThirdAttack", "Third attack {mod}"),
                          { mod: signedLabel(strike.map3) },
                        )}
                        onClick={() =>
                          rollAttack(
                            strike,
                            strike.map3,
                            "PF2E.Platform.Sheet.ThirdSuffix",
                            "(3rd)",
                          )
                        }
                      >
                        {signedLabel(strike.map3)}
                      </button>
                      {strike.damageRolls.length === 0 ? (
                        <span className="pf2e-npc-strike__no-damage">
                          {t("PF2E.Platform.Npc.NoDamage", "—")}
                        </span>
                      ) : (
                        strike.damageRolls.map((damageRoll, index) => (
                          <button
                            type="button"
                            className="pf2e-npc-damage"
                            key={strike.id + "-damage-" + index}
                            title={formatMessage(
                              t(
                                "PF2E.Platform.Npc.DamageTitle",
                                "Roll damage: {formula}",
                              ),
                              { formula: damageRoll.formula },
                            )}
                            onClick={() => rollDamage(strike, damageRoll)}
                          >
                            {damageRoll.formula}{" "}
                            <span className="pf2e-npc-damage__type">
                              {iwrLabel(damageRoll.damageType, language)}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                    {strike.traits.length > 0 ||
                    strike.attackEffects.length > 0 ? (
                      <div className="pf2e-npc-traits pf2e-npc-traits--inline">
                        {strike.traits.map((trait) => (
                          <span
                            className="pf2e-npc-tag pf2e-npc-tag--trait"
                            key={trait}
                          >
                            {translateTrait(trait)}
                          </span>
                        ))}
                        {strike.attackEffects.map((effect) => (
                          <span
                            className="pf2e-npc-tag pf2e-npc-tag--effect"
                            key={effect}
                          >
                            {translateTrait(effect)}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))
              )}
            </div>

            {spellGroups.length > 0 ? (
              <div className="pf2e-npc-section__group">
                <div className="pf2e-npc-section__subtitle">
                  {t("PF2E.Platform.Npc.Spells", "Spells")}
                </div>
                {spellGroups.map(({ entry, groups }) => (
                  <div className="pf2e-npc-spellcasting" key={entry.id}>
                    <div className="pf2e-npc-spellcasting__header">
                      <span className="pf2e-npc-spellcasting__name">
                        {entry.name}
                      </span>
                      {entry.tradition ? (
                        <span className="pf2e-npc-tag pf2e-npc-tag--trait">
                          {translateTrait(entry.tradition)}
                        </span>
                      ) : null}
                      <span className="pf2e-npc-spellcasting__stats">
                        {formatMessage(
                          t("PF2E.Platform.Npc.SpellDc", "DC {dc}"),
                          { dc: entry.dc },
                        )}
                        {" · "}
                        {formatMessage(
                          t("PF2E.Platform.Npc.SpellAttack", "attack {mod}"),
                          { mod: signedLabel(entry.attack) },
                        )}
                      </span>
                    </div>
                    {groups.map(([rank, spells]) => (
                      <div className="pf2e-npc-spell-rank" key={entry.id + "-" + rank}>
                        <span className="pf2e-npc-spell-rank__label">
                          {rank === 0
                            ? t("PF2E.Platform.Npc.Cantrips", "Cantrips")
                            : formatMessage(
                                t("PF2E.Platform.Npc.Rank", "Rank {rank}"),
                                { rank },
                              )}
                        </span>
                        <span className="pf2e-npc-spell-list">
                          {spells.map((spell) => (
                            <button
                              type="button"
                              className="pf2e-npc-spell"
                              key={spell.id}
                              title={formatMessage(
                                t(
                                  "PF2E.Platform.Npc.SendSpellTitle",
                                  "Send {name} to chat",
                                ),
                                { name: spell.name },
                              )}
                              onClick={() => sendSpellCard(entry, spell)}
                            >
                              {spell.glyph ? (
                                <span className="pf2e-npc-glyph">
                                  {spell.glyph}
                                </span>
                              ) : null}
                              {spell.name}
                            </button>
                          ))}
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ) : null}

            <div className="pf2e-npc-section__group">
              <div className="pf2e-npc-section__subtitle">
                {t("PF2E.Platform.Npc.OffensiveAbilities", "Offensive Abilities")}
              </div>
              {renderAbilityList(
                stat.offensiveAbilities,
                "PF2E.Platform.Npc.NoOffensiveAbilities",
                "No offensive abilities.",
              )}
            </div>
          </section>

          {isHazard ? (
            <section className="pf2e-npc-section pf2e-npc-section--hazard">
              <SectionTitle
                hint={t("PF2E.Platform.Npc.HazardHint", "Disable · Routine · Reset")}
              >
                {t("PF2E.Platform.Npc.HazardDetails", "Hazard Details")}
              </SectionTitle>
              {stat.hazard.description ? (
                <div className="pf2e-npc-hazard-block">
                  <span className="pf2e-npc-hazard-block__label">
                    {t("PF2E.Platform.Npc.TriggerDescription", "Trigger Description")}
                  </span>
                  <EnrichedText
                    text={stat.hazard.description}
                    actor={attackerSnapshot}
                    className="pf2e-npc-hazard-text"
                  />
                </div>
              ) : null}
              {stat.hazard.disable ? (
                <div className="pf2e-npc-hazard-block">
                  <span className="pf2e-npc-hazard-block__label">
                    {t("PF2E.Platform.Npc.Disable", "Disable")}
                  </span>
                  <EnrichedText
                    text={stat.hazard.disable}
                    actor={attackerSnapshot}
                    className="pf2e-npc-hazard-text"
                  />
                </div>
              ) : null}
              {stat.hazard.routine ? (
                <div className="pf2e-npc-hazard-block">
                  <span className="pf2e-npc-hazard-block__label">
                    {t("PF2E.Platform.Npc.Routine", "Routine")}
                  </span>
                  <EnrichedText
                    text={stat.hazard.routine}
                    actor={attackerSnapshot}
                    className="pf2e-npc-hazard-text"
                  />
                </div>
              ) : null}
              {stat.hazard.reset ? (
                <div className="pf2e-npc-hazard-block">
                  <span className="pf2e-npc-hazard-block__label">
                    {t("PF2E.Platform.Npc.Reset", "Reset")}
                  </span>
                  <EnrichedText
                    text={stat.hazard.reset}
                    actor={attackerSnapshot}
                    className="pf2e-npc-hazard-text"
                  />
                </div>
              ) : null}
            </section>
          ) : null}

          {stat.blurb || stat.publicNotes ? (
            <section className="pf2e-npc-section pf2e-npc-section--notes">
              <SectionTitle>{t("PF2E.Platform.Npc.Notes", "Notes")}</SectionTitle>
              {stat.blurb ? (
                <EnrichedText
                  text={stat.blurb}
                  actor={attackerSnapshot}
                  className="pf2e-npc-notes"
                />
              ) : null}
              {stat.publicNotes ? (
                <EnrichedText
                  text={stat.publicNotes}
                  actor={attackerSnapshot}
                  className="pf2e-npc-notes"
                />
              ) : null}
            </section>
          ) : null}
        </div>

        <button
          type="button"
          className="pf2e-sheet__resizer"
          title={t("PF2E.Platform.Sheet.ResizeTitle", "Drag to resize the sheet")}
          aria-label={t("PF2E.Platform.Sheet.ResizeAria", "Resize sheet")}
          onPointerDown={handleResizePointerDown}
          onPointerMove={handleResizePointerMove}
          onPointerUp={handleResizePointerUp}
          onPointerCancel={handleResizePointerUp}
        />
      </section>
    </div>,
    document.body,
  );
}
