import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useStore } from "./StoreContext.jsx";
import MacroEditorModal from "./MacroEditorModal.jsx";
import BasicActionsModal from "./BasicActionsModal.jsx";
import UiIcon from "./icons/UiIcon.jsx";
import { canAcceptDrag } from "./drag-payloads.js";
import {
  HOTBAR_SLOT_KEYS,
  createMacro,
  executeMacro,
  hotbarStorageKey,
  isTypingTarget,
  loadHotbar,
  macroGlyph,
  readMacroFromTransfer,
  saveHotbar,
  slotFromKeyboardEvent,
} from "./hotbar-macros.js";
import { formatMessage, useTranslation } from "./i18n.js";
import { PLACEHOLDER_IMAGE, handleIconError, resolveIconPath } from "./icon-resolver.js";
import { buildAttackRollPayload } from "./attack-targets.js";
import { showToast } from "./toast.js";

/** Emoji glyphs are rendered as text; real paths go through the icon resolver. */
function isImageIcon(icon) {
  if (typeof icon !== "string") {
    return false;
  }
  const value = icon.trim();
  if (value === "") {
    return false;
  }
  return (
    /^(?:https?:|\/|\.{0,2}\/|assets\/|icons\/|systems\/)/i.test(value) ||
    /\.(?:png|jpe?g|svg|webp|gif)$/i.test(value)
  );
}

/**
 * Directory actor linked to a canvas token. Kept local to the hotbar because
 * the BAM opener only needs the selected token's actor entry.
 */
function actorForToken(token, directories) {
  if (!token) {
    return null;
  }
  if (token.actorData && typeof token.actorData === "object") {
    return token.actorData;
  }
  const actorId =
    token.actorId ||
    (token.combatantData && token.combatantData.actorId) ||
    null;
  if (!actorId) {
    return null;
  }
  const entries =
    directories && directories.actors && Array.isArray(directories.actors.entries)
      ? directories.actors.entries
      : [];
  return entries.find((entry) => entry && entry.id === actorId) || null;
}

/**
 * Foundry-style bottom hotbar (Step 4.9).
 *
 * Ten slots mapped to the 1–9/0 keys. Each connected player owns a separate
 * mapping persisted in `localStorage` (`hotbarStorageVersion:userId`).
 * Strike/spell/skill buttons from the character sheet are dragged here; a
 * click or the matching hotkey replays the exact same chat message the sheet
 * would have sent. The bar also reacts to `combatState`: slots belonging to
 * the active combatant's actor are highlighted during their turn.
 */
export default function Hotbar() {
  const {
    networkClient,
    activeRole,
    myUserId,
    combatState,
    directories,
    users = [],
    profiles = [],
  } = useStore();
  const { t } = useTranslation();

  const tr = (key, fallback, values) =>
    formatMessage(t(key, fallback), values);

  const storageKey = useMemo(
    () => hotbarStorageKey(myUserId, activeRole),
    [myUserId, activeRole],
  );

  const [hotbar, setHotbar] = useState(() => loadHotbar(storageKey));
  const [notice, setNotice] = useState("");
  const [dropSlot, setDropSlot] = useState(null);
  const [editorSlot, setEditorSlot] = useState(null);
  const [slotMenu, setSlotMenu] = useState(null);
  const [basicActions, setBasicActions] = useState(null);
  const barRef = useRef(null);

  // Switching characters/roles swaps the whole bar.
  useEffect(() => {
    setHotbar(loadHotbar(storageKey));
  }, [storageKey]);

  useEffect(() => {
    if (notice === "") {
      return undefined;
    }
    const timer = window.setTimeout(() => setNotice(""), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const commitHotbar = useCallback(
    (next) => {
      setHotbar(next);
      saveHotbar(storageKey, next);
    },
    [storageKey],
  );

  const assignSlot = useCallback(
    (slot, macro) => {
      commitHotbar({ ...hotbar, [slot]: macro });
    },
    [commitHotbar, hotbar],
  );

  const clearSlot = useCallback(
    (slot) => {
      if (!hotbar[slot]) {
        return;
      }
      const next = { ...hotbar };
      delete next[slot];
      commitHotbar(next);
    },
    [commitHotbar, hotbar],
  );

  const openEditor = useCallback((slot) => {
    setSlotMenu(null);
    setEditorSlot(slot);
  }, []);

  const saveScriptMacro = useCallback(
    (data) => {
      if (!editorSlot) {
        return;
      }
      const macro = createMacro(data);
      assignSlot(editorSlot, macro);
      setNotice(
        tr(
          "PF2E.Platform.Hotbar.Pinned",
          "Macro “{name}” pinned to slot {slot}.",
          { name: macro.name, slot: editorSlot },
        ),
      );
      setEditorSlot(null);
    },
    [assignSlot, editorSlot, tr],
  );

  const deleteEditorMacro = useCallback(() => {
    if (!editorSlot) {
      return;
    }
    clearSlot(editorSlot);
    setEditorSlot(null);
  }, [clearSlot, editorSlot]);

  const openSlotMenu = useCallback((event, slot) => {
    event.preventDefault();
    event.stopPropagation();
    setSlotMenu({
      slot,
      x: event.clientX || 0,
      y: event.clientY || 0,
    });
  }, []);

  useEffect(() => {
    if (!slotMenu) {
      return undefined;
    }
    const handlePointerDown = (event) => {
      const target = event.target;
      if (
        target &&
        typeof target.closest === "function" &&
        target.closest(".hotbar__slot-menu")
      ) {
        return;
      }
      setSlotMenu(null);
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setSlotMenu(null);
      }
    };
    window.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [slotMenu]);

  const runMacro = useCallback(
    (macro) => {
      if (!macro) {
        return;
      }
      // Step 7.1: an attack macro asks the room for the degree of success
      // against this player's current targets.
      let roll = null;
      const metaKind = macro.meta && macro.meta.kind ? macro.meta.kind : null;
      const looksLikeAttack =
        macro.type === "strike" &&
        (metaKind === "attack" ||
          (metaKind === null &&
            typeof macro.actionId === "string" &&
            !/:damage$/.test(macro.actionId)));
      if (looksLikeAttack) {
        const actor =
          macro.actorId && directories?.actors?.entries
            ? directories.actors.entries.find((entry) => entry.id === macro.actorId) ||
              null
            : null;
        if (actor) {
          roll = buildAttackRollPayload({
            actor,
            memberId:
              myUserId ||
              (typeof window !== "undefined" && window.pf2e?.network
                ? window.pf2e.network.playerId
                : null),
            directories,
          });
        }
      }
      executeMacro(networkClient, macro, {
        roll,
        apiContext: {
          directories,
          role: activeRole,
          myUserId,
          showToast,
          pf2eGlobal:
            typeof window !== "undefined" && window.pf2e ? window.pf2e : null,
        },
      }).catch((error) => {
        setNotice(
          error && error.message
            ? error.message
            : t("PF2E.Platform.Hotbar.RunFailed", "Failed to run the macro."),
        );
      });
    },
    [networkClient, directories, myUserId, activeRole, t],
  );

  // Keyboard shortcuts: 1–9 and 0. `slotFromKeyboardEvent` ignores modifiers
  // and `isTypingTarget` keeps digits usable inside sheet inputs.
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (isTypingTarget(event.target)) {
        return;
      }
      // A modal editor owns the keyboard until it closes.
      if (editorSlot) {
        return;
      }
      const slot = slotFromKeyboardEvent(event);
      if (!slot) {
        return;
      }
      const macro = hotbar[slot];
      if (!macro) {
        return;
      }
      event.preventDefault();
      runMacro(macro);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [hotbar, runMacro, editorSlot]);

  const encounter = combatState && combatState.encounter ? combatState.encounter : null;
  const activeCombatantId =
    (encounter && encounter.activeCombatantId) ||
    (combatState && combatState.activeCombatantId) ||
    null;
  const activeCombatant = useMemo(() => {
    const combatants =
      combatState && Array.isArray(combatState.combatants)
        ? combatState.combatants
        : [];
    return combatants.find((combatant) => combatant.id === activeCombatantId) || null;
  }, [combatState, activeCombatantId]);
  const activeActorId =
    activeCombatant && (activeCombatant.actorId || activeCombatant.id)
      ? activeCombatant.actorId || activeCombatant.id
      : null;

  const handleDragOver = (event, slot) => {
    if (!canAcceptDrag(event)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    if (dropSlot !== slot) {
      setDropSlot(slot);
    }
  };

  const handleDragLeave = (slot) => {
    if (dropSlot === slot) {
      setDropSlot(null);
    }
  };

  const handleDrop = (event, slot) => {
    const macro = readMacroFromTransfer(event.dataTransfer);
    setDropSlot(null);
    if (!macro) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    assignSlot(slot, macro);
    setNotice(
      tr("PF2E.Platform.Hotbar.Pinned", "Macro “{name}” pinned to slot {slot}.", {
        name: macro.name,
        slot,
      }),
    );
  };

  /** Slot under a client-space point (used by the window-level fallback). */
  const slotAtPoint = useCallback((clientX, clientY) => {
    const bar = barRef.current;
    if (!bar) {
      return null;
    }
    const rect = bar.getBoundingClientRect();
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null;
    }
    const slots = bar.querySelectorAll(".hotbar__slot[data-slot]");
    for (const node of slots) {
      const slotRect = node.getBoundingClientRect();
      if (
        clientX >= slotRect.left &&
        clientX <= slotRect.right &&
        clientY >= slotRect.top &&
        clientY <= slotRect.bottom
      ) {
        return node.dataset.slot || null;
      }
    }
    return null;
  }, []);

  /**
   * Safety net for the character-sheet drag: the sheet is a body-level portal
   * and can sit above the hotbar. Once `setMacroDragData()` lifts the UI overlay
   * the slot receives the drop directly; if a browser still targets the sheet,
   * the bubbling drop event is routed here by its coordinates.
   */
  useEffect(() => {
    const handleWindowDragOver = (event) => {
      if (!canAcceptDrag(event)) {
        return;
      }
      if (slotAtPoint(event.clientX, event.clientY)) {
        event.preventDefault();
      }
    };

    const handleWindowDrop = (event) => {
      if (event.defaultPrevented) {
        return;
      }
      const slot = slotAtPoint(event.clientX, event.clientY);
      if (!slot) {
        return;
      }
      const macro = readMacroFromTransfer(event.dataTransfer);
      if (!macro) {
        return;
      }
      event.preventDefault();
      assignSlot(slot, macro);
      setNotice(
        tr("PF2E.Platform.Hotbar.Pinned", "Macro “{name}” pinned to slot {slot}.", {
          name: macro.name,
          slot,
        }),
      );
    };

    window.addEventListener("dragover", handleWindowDragOver);
    window.addEventListener("drop", handleWindowDrop);
    return () => {
      window.removeEventListener("dragover", handleWindowDragOver);
      window.removeEventListener("drop", handleWindowDrop);
    };
  }, [assignSlot, slotAtPoint, tr]);

  const selectedMacro = editorSlot ? hotbar[editorSlot] || null : null;

  /** Open the BAM even when the profile has no character or selected token. */
  const openBasicActions = () => {
    if (basicActions) {
      setBasicActions(null);
      return;
    }
    const layer =
      typeof window !== "undefined" && window.pf2e
        ? window.pf2e.tokenLayer
        : null;
    const selectedIds =
      layer && layer.selectedIds instanceof Set
        ? Array.from(layer.selectedIds)
        : [];
    let actor = null;
    let tokenId = null;

    if (selectedIds.length > 0) {
      tokenId = selectedIds[selectedIds.length - 1];
      const token =
        layer && layer.tokens && typeof layer.tokens.get === "function"
          ? layer.tokens.get(tokenId)
          : null;
      actor = actorForToken(token, directories);
    } else {
      const profile =
        (Array.isArray(users) ? users : []).find(
          (entry) => entry && entry.id === myUserId,
        ) ||
        (Array.isArray(profiles) ? profiles : []).find(
          (entry) => entry && entry.id === myUserId,
        ) ||
        null;
      const characterId = profile && profile.characterId ? profile.characterId : null;
      const entries =
        directories && directories.actors && Array.isArray(directories.actors.entries)
          ? directories.actors.entries
          : [];
      actor = characterId
        ? entries.find((entry) => entry && entry.id === characterId) || null
        : null;
    }

    setBasicActions({ actor, tokenId });
  };

  return (
    <>
    <div
      className="hotbar"
      role="toolbar"
      aria-label={t("PF2E.Platform.Hotbar.Aria", "Macro hotbar")}
      ref={barRef}
    >
      {notice ? (
        <div className="hotbar__notice" role="status" aria-live="polite">
          {notice}
        </div>
      ) : null}

      <div className="hotbar__slots">
        {HOTBAR_SLOT_KEYS.map((slot) => {
          const macro = hotbar[slot];
          const isActiveTurn = Boolean(
            macro && activeActorId && macro.actorId === activeActorId,
          );
          const isDropTarget = dropSlot === slot;
          const isScript = Boolean(macro && macro.type === "script");
          const iconIsImage = Boolean(macro && isImageIcon(macro.icon));
          const glyph = macro
            ? iconIsImage
              ? macroGlyph(macro.type)
              : macro.icon || macroGlyph(macro.type)
            : null;
          const title = macro
            ? tr(
                "PF2E.Platform.Hotbar.FilledTitle",
                "{name} — left-click to run, right-click for the menu",
                { name: macro.name },
              ) +
              (isActiveTurn
                ? t(
                    "PF2E.Platform.Hotbar.ActiveTurnSuffix",
                    " · this actor's turn",
                  )
                : "")
            : tr(
                "PF2E.Platform.Hotbar.EmptySlotTitle",
                "Slot {slot} — click to create a script macro",
                { slot },
              );
          return (
            <button
              key={slot}
              type="button"
              data-slot={slot}
              className={
                "hotbar__slot" +
                (macro ? " hotbar__slot--filled" : "") +
                (isScript ? " hotbar__slot--script" : "") +
                (isActiveTurn ? " hotbar__slot--active-turn" : "") +
                (isDropTarget ? " hotbar__slot--drop" : "")
              }
              title={title}
              aria-label={
                macro
                  ? tr(
                      "PF2E.Platform.Hotbar.MacroSlotAria",
                      "Macro {name} on slot {slot}",
                      { name: macro.name, slot },
                    )
                  : tr(
                      "PF2E.Platform.Hotbar.EmptySlotAria",
                      "Empty slot {slot}",
                      { slot },
                    )
              }
              onClick={() => {
                if (macro) {
                  runMacro(macro);
                } else {
                  openEditor(slot);
                }
              }}
              onContextMenu={(event) => openSlotMenu(event, slot)}
              onDragOver={(event) => handleDragOver(event, slot)}
              onDragLeave={() => handleDragLeave(slot)}
              onDrop={(event) => handleDrop(event, slot)}
            >
              <span className="hotbar__key" aria-hidden="true">
                {slot}
              </span>
              {macro ? (
                <span className="hotbar__content">
                  <span className="hotbar__glyph" aria-hidden="true">
                    {glyph ? <UiIcon name={glyph} size={16} /> : null}
                  </span>
                  {iconIsImage ? (
                    <img
                      className="hotbar__icon"
                      src={resolveIconPath(macro.icon, {
                        type: macro.documentType || macro.type,
                        traits: macro.traits,
                      })}
                      alt=""
                      loading="lazy"
                      onError={(event) => handleIconError(event, PLACEHOLDER_IMAGE)}
                    />
                  ) : null}
                  <span className="hotbar__name">{macro.name}</span>
                </span>
              ) : null}
              {isScript ? (
                <span className="hotbar__script-badge" aria-hidden="true">
                  JS
                </span>
              ) : null}
              {isActiveTurn ? (
                <span className="hotbar__turn-dot" aria-hidden="true" />
              ) : null}
            </button>
          );
        })}
        <button
          type="button"
          className="hotbar__basic-actions"
          title={t(
            "PF2E.Platform.BasicActions.HotbarTooltip",
            "Макросы базовых действий",
          )}
          aria-label={t(
            "PF2E.Platform.BasicActions.HotbarButton",
            "Базовые действия",
          )}
          onClick={openBasicActions}
        >
          <span className="hotbar__basic-actions-glyph" aria-hidden="true">
            <UiIcon name="action-1" size={18} />
          </span>
          <span className="hotbar__basic-actions-label">
            {t("PF2E.Platform.BasicActions.HotbarButton", "Базовые действия")}
          </span>
        </button>
      </div>
    </div>

    {slotMenu ? (
      <div
        className="context-menu hotbar__slot-menu"
        role="menu"
        aria-label={tr(
          "PF2E.Platform.Hotbar.ContextMenu",
          "Slot {slot} menu",
          { slot: slotMenu.slot },
        )}
        style={{ left: slotMenu.x, top: slotMenu.y }}
      >
        <button
          type="button"
          role="menuitem"
          className="context-menu__item"
          onClick={() => openEditor(slotMenu.slot)}
        >
          <span className="context-menu__icon" aria-hidden="true">
            <UiIcon name="file" size={15} />
          </span>
          {t("PF2E.Platform.Hotbar.EditScript", "Edit Script")}
        </button>
        <button
          type="button"
          role="menuitem"
          className="context-menu__item context-menu__item--danger"
          onClick={() => {
            const slot = slotMenu.slot;
            setSlotMenu(null);
            clearSlot(slot);
          }}
        >
          <span className="context-menu__icon" aria-hidden="true">
            <UiIcon name="trash" size={15} />
          </span>
          {t("PF2E.Platform.Hotbar.ClearSlot", "Clear Slot")}
        </button>
      </div>
    ) : null}

    {editorSlot ? (
      <MacroEditorModal
        slot={editorSlot}
        macro={selectedMacro}
        onSave={saveScriptMacro}
        onDelete={deleteEditorMacro}
        onClose={() => setEditorSlot(null)}
      />
    ) : null}

    {basicActions ? (
      <BasicActionsModal
        actor={basicActions.actor}
        tokenId={basicActions.tokenId}
        onClose={() => setBasicActions(null)}
      />
    ) : null}
    </>
  );
}
