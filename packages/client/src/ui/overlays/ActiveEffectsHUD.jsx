import { useEffect, useState } from "react";

import { getTokenAuras } from "../aura-state.js";
import { conditionIcon, conditionMaxStage, conditionStage } from "../conditions.js";
import UiIcon from "../icons/UiIcon.jsx";
import { formatMessage, useTranslation } from "../i18n.js";
import { canEditActor } from "../permissions.js";
import { useStore } from "../StoreContext.jsx";
import { showToast } from "../toast.js";
import { CONDITIONS } from "../windows/character/character-data.js";
import { synchronizeDyingConditions } from "../dying-state.js";
import { handleIconError, resolveIconPath } from "../icon-resolver.js";
import EffectDuration from "@pf2e/core/src/Core/Rules/effect-duration.js";
import LinkedEffects from "@pf2e/core/src/Core/Rules/linked-effects.js";

const SELECTION_EVENT = "pf2e:token-selection-change";
const AURAS_EVENT = "pf2e:auras-updated";
const DEATH_CONDITIONS = new Set([
  "dying",
  "wounded",
  "doomed",
  "unconscious",
  "dead",
]);

const CONDITION_LABELS = new Map(
  CONDITIONS.map((condition) => [condition.value, condition.label]),
);

function readTokenLayer() {
  return typeof window !== "undefined" && window.pf2e
    ? window.pf2e.tokenLayer
    : null;
}

function readSelectedIds() {
  const layer = readTokenLayer();
  const ids = layer && layer.selectedIds;
  return ids instanceof Set ? Array.from(ids) : [];
}

function readSidebarCollapsed() {
  if (typeof document === "undefined") {
    return false;
  }
  return Boolean(document.querySelector(".right-sidebar--collapsed"));
}

function conditionValue(entry) {
  if (typeof entry === "string") {
    return entry;
  }
  if (!entry || typeof entry !== "object") {
    return "";
  }
  if (typeof entry.value === "string") {
    return entry.value;
  }
  if (entry.value && typeof entry.value === "object") {
    return String(entry.value.value || "");
  }
  return "";
}

function conditionLabel(entry, value) {
  if (entry && typeof entry === "object" && typeof entry.label === "string") {
    return entry.label;
  }
  return CONDITION_LABELS.get(value) || value;
}

/**
 * Step 8.3: Top-Right Effects HUD.
 *
 * Mirrors every active condition (and aura) of exactly one selected token in a
 * Foundry-style vertical column. Stage changes and removal are only available
 * to a user who can edit the linked actor; the canvas badges stay inert.
 */
export default function ActiveEffectsHUD() {
  const { directories, networkClient, myUserId, activeRole } = useStore();
  const { t } = useTranslation();
  const [selectedIds, setSelectedIds] = useState(readSelectedIds);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed);
  const [auraRevision, setAuraRevision] = useState(0);

  useEffect(() => {
    const handleSelection = (event) => {
      if (event && event.detail && Array.isArray(event.detail.selectedIds)) {
        setSelectedIds(event.detail.selectedIds);
      } else {
        setSelectedIds(readSelectedIds());
      }
    };
    window.addEventListener(SELECTION_EVENT, handleSelection);
    return () => window.removeEventListener(SELECTION_EVENT, handleSelection);
  }, []);

  useEffect(() => {
    const handleAuras = () => setAuraRevision((current) => current + 1);
    window.addEventListener(AURAS_EVENT, handleAuras);
    return () => window.removeEventListener(AURAS_EVENT, handleAuras);
  }, []);

  // Follow the right sidebar collapse state (expanded = 320 + 44 px).
  useEffect(() => {
    if (typeof document === "undefined") {
      return undefined;
    }
    const read = () => {
      const next = readSidebarCollapsed();
      setSidebarCollapsed((current) => (current === next ? current : next));
    };
    read();
    const sidebar = document.querySelector(".right-sidebar");
    if (!sidebar) {
      return undefined;
    }
    const observer = new MutationObserver(read);
    observer.observe(sidebar, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, []);

  const layer = readTokenLayer();
  const tokenId = selectedIds.length === 1 ? selectedIds[0] : null;
  const token = tokenId && layer && layer.tokens ? layer.tokens.get(tokenId) : null;
  const actorId = token
    ? (layer && typeof layer.actorIdForToken === "function"
        ? layer.actorIdForToken(tokenId)
        : token.actorId) || null
    : null;
  const actor = actorId
    ? (directories?.actors?.entries || []).find(
        (entry) => entry.id === actorId,
      ) || null
    : null;

  const conditions =
    actor && actor.system && Array.isArray(actor.system.conditions)
      ? actor.system.conditions
      : [];
  // `auraRevision` invalidates the cached membership list after every publish.
  const auras = tokenId && auraRevision >= 0 ? getTokenAuras(tokenId) : [];
  const editable = Boolean(
    actor && canEditActor(actor, myUserId, activeRole),
  );

  const cards = [];
  for (const entry of conditions) {
    const value = conditionValue(entry);
    if (value === "") {
      continue;
    }
    cards.push({
      key: "condition:" + value,
      kind: "condition",
      value: value,
      label: conditionLabel(entry, value),
      icon: conditionIcon(value),
      stage: conditionStage(entry),
      linked: Boolean(entry && typeof entry === "object" && entry.grantedByEffectId),
    });
  }
  for (let index = 0; index < auras.length; index += 1) {
    const aura = auras[index] || {};
    cards.push({
      key: "aura:" + String(aura.auraSlug || aura.label || index),
      kind: "aura",
      value: String(aura.auraSlug || ""),
      label: String(aura.label || aura.auraSlug || ""),
      icon: "◎",
      stage: 0,
    });
  }
  // Phase 11.2: timed `type: "effect"` actor items show an icon, name and a
  // remaining-rounds badge; right-click removes them (with edit rights).
  const activeEffects = (Array.isArray(actor?.items) ? actor.items : []).filter(
    (item) => item && item.type === "effect",
  );
  for (const effect of activeEffects) {
    const remaining = EffectDuration.getEffectRemainingRounds(effect);
    cards.push({
      key: "effect:" + String(effect.id || effect.name),
      kind: "effect",
      id: effect.id,
      value: String(effect.id || ""),
      label: String(effect.name || "Effect"),
      icon: effect.img
        ? resolveIconPath(effect.img, {
            type: "effect",
            traits: effect.traits,
          })
        : "✦",
      rounds: remaining,
      stage: 0,
      bamLinked: effect.bamLinkedEffect === true,
    });
  }

  if (!token || !actor || cards.length === 0) {
    return null;
  }

  const persistConditions = (nextConditions, deathCondition) => {
    if (!networkClient || !actor) {
      showToast(
        t("PF2E.Platform.Chat.NoConnection", "Нет соединения с сервером."),
        { kind: "error" },
      );
      return;
    }
    let nextSystem = { ...(actor.system || {}), conditions: nextConditions };
    // Phase 9.1: Dying / Wounded / Doomed changes must update the numeric
    // attributes in the same write as the condition list (one source of truth).
    if (DEATH_CONDITIONS.has(deathCondition)) {
      nextSystem = synchronizeDyingConditions(nextSystem);
    }
    networkClient
      .updateActor(actor.id, {
        system: nextSystem,
        items: Array.isArray(actor?.items) ? actor.items : undefined,
      })
      .catch((error) => {
        showToast(
          (error && error.message) ||
            t(
              "PF2E.Platform.Token.Effects.SaveFailed",
              "Не удалось изменить эффекты.",
            ),
          { kind: "error" },
        );
      });
  };

  const changeCondition = (value, direction) => {
    if (!editable) {
      return;
    }
    const nextConditions = conditions.slice();
    const index = nextConditions.findIndex(
      (entry) => conditionValue(entry) === value,
    );
    if (index < 0) {
      return;
    }
    const entry = nextConditions[index];
    const base =
      entry && typeof entry === "object"
        ? entry
        : { id: value, value: value, label: conditionLabel(null, value) };
    const maxStage = conditionMaxStage(value);
    const current = conditionStage(entry);

    if (direction > 0) {
      if (maxStage <= 0 || current >= maxStage) {
        return;
      }
      nextConditions[index] = { ...base, value: value, value2: current + 1 };
    } else if (maxStage > 0 && current > 1) {
      nextConditions[index] = { ...base, value: value, value2: current - 1 };
    } else {
      nextConditions.splice(index, 1);
    }
    persistConditions(nextConditions, value);
  };

  const removeEffect = (card) => {
    if (!editable || !networkClient || !actor) {
      return;
    }
    const effectName = card.label;
    const linkedRemoval = card.bamLinked
      ? LinkedEffects.removeLinkedEffectFromActor(actor, card.id)
      : null;
    const nextActor = linkedRemoval
      ? linkedRemoval.actor
      : {
          ...actor,
          items: (Array.isArray(actor?.items) ? actor.items : []).filter(
            (item) => !(item && item.type === "effect" && item.id === card.id),
          ),
        };
    if (linkedRemoval && !linkedRemoval.removed) {
      return;
    }
    networkClient
      .updateActor(actor.id, {
        system: nextActor.system,
        items: nextActor.items,
      })
      .then(() => {
        showToast(
          formatMessage(
            t("PF2E.Platform.Effect.Removed", "Эффект снят: {name}"),
            { name: effectName },
          ),
          { kind: "info" },
        );
      })
      .catch((error) => {
        showToast(
          (error && error.message) ||
            t("PF2E.Platform.Effect.RemoveFailed", "Не удалось снять эффект."),
          { kind: "error" },
        );
      });
  };

  return (
    <section
      className={
        "active-effects-hud" +
        (sidebarCollapsed ? " active-effects-hud--collapsed" : "")
      }
      aria-label={t(
        "PF2E.Platform.Token.Effects.Aria",
        "Активные эффекты выделенного токена",
      )}
    >
      <div className="active-effects-hud__column">
        {cards.map((card) => {
          const stageSuffix = card.stage > 0 ? " " + card.stage : "";
          const roundsSuffix =
            card.rounds !== null && card.rounds !== undefined
              ? " · " +
                formatMessage(
                  t("PF2E.Platform.Effect.RoundsBadge", "{count} р."),
                  { count: card.rounds },
                )
              : "";
          const linkedTooltip = card.linked
            ? " · Связано с эффектом — снимите родительский эффект (ПКМ)"
            : "";
          const description =
            card.kind === "aura"
              ? card.label + " · " + t("PF2E.Platform.Token.Effects.Aura", "Аура")
              : card.kind === "effect"
                ? card.label + roundsSuffix
                : card.label + stageSuffix + linkedTooltip;
          const interactive =
            (card.kind === "condition" || card.kind === "effect") && editable;
          const actionHint =
            card.kind !== "condition" && card.kind !== "effect"
              ? ""
              : !editable
                ? t(
                    "PF2E.Platform.Token.Effects.NoPermission",
                    "Нет прав на изменение эффектов",
                  )
                : card.kind === "condition"
                  ? t(
                      "PF2E.Platform.Token.Effects.Hint",
                      "ЛКМ: +1 стадия · ПКМ: -1 / снять",
                    )
                  : t("PF2E.Platform.Effect.RemoveHint", "ПКМ: снять");
          const title = actionHint
            ? description + " · " + actionHint
            : description;
          const isImageIcon =
            card.kind === "effect" && !card.bamLinked && card.icon !== "✦";
          return (
            <button
              type="button"
              key={card.key}
              className={
                "active-effects-hud__card active-effects-hud__card--" +
                card.kind +
                (interactive ? "" : " is-readonly") +
                (card.stage > 0 ? " is-staged" : "") +
                (card.linked ? " has-linked" : "") +
                (card.rounds !== null && card.rounds !== undefined
                  ? " has-rounds"
                  : "")
              }
              title={title}
              aria-label={title}
              aria-disabled={!interactive}
              onClick={() => {
                if (interactive && card.kind === "condition") {
                  changeCondition(card.value, 1);
                }
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                if (!interactive) {
                  return;
                }
                if (card.kind === "effect") {
                  removeEffect(card);
                } else {
                  changeCondition(card.value, -1);
                }
              }}
            >
              <span className="active-effects-hud__icon" aria-hidden="true">
                {card.kind === "condition" ? (
                  <UiIcon name={card.value} size={16} />
                ) : card.bamLinked ? (
                  <UiIcon name="bam-effect-d20" size={26} />
                ) : isImageIcon ? (
                  <img src={card.icon} alt="" onError={handleIconError} />
                ) : (
                  <UiIcon name={card.icon === "✦" ? "sparkles" : card.icon} size={16} />
                )}
              </span>
              {card.kind === "condition" && card.linked ? (
                <span className="active-effects-hud__linked" aria-hidden="true">
                  <UiIcon name="link" size={11} />
                </span>
              ) : null}
              {card.rounds !== null && card.rounds !== undefined ? (
                <span className="active-effects-hud__stage">
                  {card.rounds}
                </span>
              ) : card.stage > 0 ? (
                <span className="active-effects-hud__stage">{card.stage}</span>
              ) : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}
