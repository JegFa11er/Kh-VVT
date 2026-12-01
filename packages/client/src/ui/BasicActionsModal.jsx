import { useEffect, useMemo, useRef, useState } from "react";

import BasicActions from "@pf2e/core/src/Core/Rules/basic-actions.js";
import { getActorAuras } from "./aura-state.js";
import { formatMessage, useTranslation } from "./i18n.js";
import { canEditActor } from "./permissions.js";
import { useStore } from "./StoreContext.jsx";
import UiIcon from "./icons/UiIcon.jsx";
import useWindowShade from "./windows/useWindowShade.js";
import { showToast } from "./toast.js";
import { prepareActorData } from "./windows/character/character-data.js";

const TAB_KEYS = [
  {
    id: "encounter",
    labelKey: "PF2E.Platform.BasicActions.Tab.Encounter",
    fallback: "Столкновение",
  },
  {
    id: "exploration",
    labelKey: "PF2E.Platform.BasicActions.Tab.Exploration",
    fallback: "Исследование",
  },
  {
    id: "downtime",
    labelKey: "PF2E.Platform.BasicActions.Tab.Downtime",
    fallback: "Свободное время",
  },
];

const DC_LABELS = {
  fortitude: ["PF2E.Platform.BasicActions.DC.Fortitude", "КС Стойкости"],
  reflex: ["PF2E.Platform.BasicActions.DC.Reflex", "КС Реакции"],
  will: ["PF2E.Platform.BasicActions.DC.Will", "КС Воли"],
  perception: [
    "PF2E.Platform.BasicActions.DC.Perception",
    "КС Восприятия",
  ],
  deception: ["PF2E.Platform.BasicActions.DC.Deception", "КС Обмана"],
};

function signed(value) {
  const number = Number(value) || 0;
  return (number >= 0 ? "+" : "") + number;
}

function clampRank(value) {
  const rank = Math.trunc(Number(value) || 0);
  return Math.max(0, Math.min(4, rank));
}

function conditionSlug(entry) {
  if (typeof entry === "string") {
    return entry.trim().toLowerCase();
  }
  if (!entry || typeof entry !== "object") {
    return "";
  }
  if (typeof entry.value === "string") {
    return entry.value.trim().toLowerCase();
  }
  if (entry.value && typeof entry.value === "object") {
    return String(entry.value.value || entry.value.slug || "")
      .trim()
      .toLowerCase();
  }
  return String(entry.slug || entry.name || "").trim().toLowerCase();
}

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

function prepareActor(actor) {
  if (!actor) {
    return null;
  }
  try {
    return prepareActorData(actor, {
      activeAuras: getActorAuras(actor.id),
    });
  } catch (error) {
    return actor;
  }
}

function readActiveTargets(tokenLayer, memberId, directories) {
  if (!tokenLayer || !memberId) {
    return [];
  }
  const byUser = tokenLayer.targetsByUser || {};
  const ids = Array.isArray(byUser[memberId]) ? byUser[memberId] : [];
  const tokens =
    tokenLayer.tokens && typeof tokenLayer.tokens.get === "function"
      ? tokenLayer.tokens
      : null;
  if (!tokens) {
    return [];
  }

  const result = [];
  for (const id of ids) {
    const token = tokens.get(id) || null;
    const actor = actorForToken(token, directories);
    if (!token && !actor) {
      continue;
    }
    result.push({
      tokenId: id,
      actor: prepareActor(actor),
      name:
        (actor && actor.name) ||
        (token && token.name) ||
        (token && token.combatantData && token.combatantData.name) ||
        id,
    });
  }
  return result;
}

/**
 * Phase 10.1 — PF2e Workbench-style Basic Action Macros (BAM).
 *
 * The acting token supplies every skill/perception modifier; the `T` targets
 * supply their own defence DCs. Attack-tagged maneuvers expose `-5 / -10`
 * (or `-4 / -8` in Agile mode); non-Attack actions never show MAP buttons.
 */
export default function BasicActionsModal({
  actor: initialActor,
  tokenId = null,
  onClose,
}) {
  const { shaded, toggleShade, headerDoubleClickProps } = useWindowShade();
  const { networkClient, myUserId, directories, activeRole } = useStore();
  const { t, language } = useTranslation();
  const [tab, setTab] = useState("encounter");
  const [position, setPosition] = useState(null);
  const [selectedTokenId, setSelectedTokenId] = useState(tokenId);
  const dragRef = useRef(null);

  const viewportWidth = typeof window === "undefined" ? 1208 : window.innerWidth;
  const viewportHeight = typeof window === "undefined" ? 478 : window.innerHeight;
  const defaultWidth = Math.min(1160, Math.max(0, viewportWidth - 48));
  const defaultHeight = Math.min(430, Math.max(0, viewportHeight - 48));

  const handleHeaderPointerDown = (event) => {
    if (
      event.button !== 0 ||
      event.target.closest("button, input, select, textarea, a, [data-no-window-drag]")
    ) {
      return;
    }
    const rect = event.currentTarget.closest(".basic-actions").getBoundingClientRect();
    dragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch (error) {
      // Synthetic pointer events may not have an active pointer id.
    }
    event.preventDefault();
  };

  const handleHeaderPointerMove = (event) => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const rect = event.currentTarget.closest(".basic-actions").getBoundingClientRect();
    setPosition({
      x: Math.min(
        Math.max(0, window.innerWidth - rect.width),
        Math.max(0, event.clientX - drag.offsetX),
      ),
      y: Math.min(
        Math.max(0, window.innerHeight - rect.height),
        Math.max(0, event.clientY - drag.offsetY),
      ),
    });
  };

  const handleHeaderPointerUp = (event) => {
    if (!dragRef.current || event.pointerId !== dragRef.current.pointerId) return;
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch (error) {
      // Synthetic pointer events may not have an active pointer id.
    }
  };

  const memberId =
    myUserId ||
    (typeof window !== "undefined" && window.pf2e?.network
      ? window.pf2e.network.playerId
      : null);

  const tokenLayer =
    typeof window !== "undefined" && window.pf2e
      ? window.pf2e.tokenLayer
      : null;

  useEffect(() => {
    const handleSelectionChange = (event) => {
      const selectedIds = Array.isArray(event.detail?.selectedIds)
        ? event.detail.selectedIds
        : [];
      setSelectedTokenId(selectedIds.length ? selectedIds[selectedIds.length - 1] : null);
    };
    window.addEventListener("pf2e:token-selection-change", handleSelectionChange);
    return () => window.removeEventListener("pf2e:token-selection-change", handleSelectionChange);
  }, []);

  const actor = useMemo(() => {
    if (!selectedTokenId || !tokenLayer?.tokens?.get) return initialActor;
    return actorForToken(tokenLayer.tokens.get(selectedTokenId), directories) || initialActor;
  }, [directories, initialActor, selectedTokenId, tokenLayer]);
  const preparedActor = useMemo(() => prepareActor(actor), [actor]);

  const labelFor = (action) =>
    language === "en" ? action.nameEn : action.nameRu;

  const dcLabel = (dcType) => {
    const entry = DC_LABELS[String(dcType || "").toLowerCase()];
    return entry ? t(entry[0], entry[1]) : "";
  };

  const applyCondition = (slug, label) => {
    if (
      !networkClient ||
      !actor ||
      !actor.id ||
      !canEditActor(actor, myUserId, activeRole)
    ) {
      return;
    }
    const system = actor.system && typeof actor.system === "object" ? actor.system : {};
    const conditions = Array.isArray(system.conditions)
      ? system.conditions.slice()
      : [];
    if (conditions.some((entry) => conditionSlug(entry) === slug)) {
      return;
    }
    conditions.push({ id: slug, value: slug, value2: 1, label: label });
    networkClient
      .updateActor(actor.id, {
        system: { ...system, conditions: conditions },
        items: Array.isArray(actor?.items) ? actor.items : undefined,
      })
      .catch((error) => {
        showToast(
          (error && error.message) ||
            t(
              "PF2E.Platform.BasicActions.UpdateFailed",
              "Не удалось обновить состояние актёра.",
            ),
          { kind: "error" },
        );
      });
  };

  const runAction = (action, penalty = 0, fixedDc = null) => {
    if (!action || !networkClient) {
      showToast(
        t(
          "PF2E.Platform.Chat.NoConnection",
          "Нет соединения с сервером.",
        ),
        { kind: "error" },
      );
      return;
    }

    const label = labelFor(action);
    const visibility = action.secret ? "blind" : "public";
    const effectiveFixedDc = actor ? fixedDc : null;
    const fixedSuffix = effectiveFixedDc ? " (КС " + effectiveFixedDc + ")" : "";

    // Non-skill actions are pure usage cards; two of them also apply their
    // canonical condition when the viewer owns the actor.
    if (!action.skill) {
      networkClient
        .sendChatMessage({
          text: (action.glyph ? "[" + action.glyph + "] " : "") + label,
          visibility: visibility,
          card: {
            type: "basic-action-card",
            actionId: action.id,
            actorId: actor?.id || null,
            name: label,
            glyph: action.glyph || "",
            description: t(
              "PF2E.Platform.BasicActions.Usage",
              "Базовое действие использовано.",
            ),
          },
        })
        .catch((error) => {
          showToast(
            (error && error.message) ||
              t(
                "PF2E.Platform.BasicActions.SendFailed",
                "Не удалось отправить действие в чат.",
              ),
            { kind: "error" },
          );
        });

      if (action.id === "raise-shield") {
        applyCondition(
          "shield-raised",
          t("PF2E.Platform.BasicActions.ShieldRaised", "Щит поднят"),
        );
      }
      return;
    }

    const skillData = BasicActions.getActorSkillData(
      preparedActor,
      action.skill,
    );
    const totalModifier = actor ? skillData.mod + Number(penalty || 0) : 0;
    const formula = actor ? "/r 1d20" + signed(totalModifier) : "/r 1d20";

    const targetSnapshots = [];
    if (actor && action.targetDc) {
      const targets = readActiveTargets(tokenLayer, memberId, directories);
      for (const target of targets) {
        const dc = BasicActions.getTargetDC(target.actor, action.targetDc);
        if (dc === null) {
          continue;
        }
        targetSnapshots.push({
          tokenId: target.tokenId,
          actorId: target.actor && target.actor.id ? target.actor.id : null,
          name: target.name,
          dc: dc,
        });
      }
    }

    const payload = {
      text: formula + " " + label + fixedSuffix,
      visibility: visibility,
      roll: {
        kind: "basic-action",
        actionId: action.id,
        actorId: actor?.id || null,
        dcType: action.targetDc || null,
        dc: effectiveFixedDc || null,
        targets: targetSnapshots,
      },
    };

    networkClient.sendChatMessage(payload).catch((error) => {
      showToast(
        (error && error.message) ||
          t(
            "PF2E.Platform.BasicActions.SendFailed",
            "Не удалось отправить действие в чат.",
          ),
        { kind: "error" },
      );
    });
  };

  const actions = BasicActions.BASIC_ACTIONS.filter(
    (action) => action.category === tab,
  );

  return (
    <div className="modal-backdrop basic-actions-backdrop" role="presentation">
      <section
        className={"modal-window basic-actions" + (shaded ? " is-window-shaded window--shaded" : "")}
        style={{
          width: defaultWidth,
          height: defaultHeight,
          left: position ? position.x : Math.max(0, (viewportWidth - defaultWidth) / 2),
          top: position
            ? position.y
            : Math.max(0, viewportHeight - defaultHeight - 104),
        }}
        role="dialog"
        aria-modal="false"
        aria-labelledby="basic-actions-title"
      >
        <header
          className="modal-window__header"
          onPointerDown={handleHeaderPointerDown}
          onPointerMove={handleHeaderPointerMove}
          onPointerUp={handleHeaderPointerUp}
          onPointerCancel={handleHeaderPointerUp}
          {...headerDoubleClickProps}
        >
          <h2 className="modal-window__title" id="basic-actions-title">
            <UiIcon name="action-1" size={16} className="basic-actions__diamond" />
            {formatMessage(
              t("PF2E.Platform.BasicActions.Title", "Действия ({name})"),
              { name: actor?.name || t("PF2E.Platform.BasicActions.NoActor", "Без актёра") },
            )}
          </h2>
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
            title={t("PF2E.Platform.Common.Close", "Закрыть")}
            aria-label={t("PF2E.Platform.Common.Close", "Закрыть")}
            onClick={onClose}
          >
            ×
          </button>
        </header>

        <nav
          className="basic-actions__tabs"
          role="tablist"
          aria-label={t(
            "PF2E.Platform.BasicActions.TabsAria",
            "Категории базовых действий",
          )}
        >
          {TAB_KEYS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={tab === entry.id}
              className={
                "basic-actions__tab" + (tab === entry.id ? " is-active" : "")
              }
              onClick={() => setTab(entry.id)}
            >
              {t(entry.labelKey, entry.fallback)}
            </button>
          ))}
        </nav>

        <div className="modal-window__body basic-actions__body">
          <div
            className={
              "basic-actions__grid" +
              (tab === "encounter" ? " basic-actions__grid--encounter" : "")
            }
          >
            {actions.map((action) => {
              const skillData = action.skill
                ? BasicActions.getActorSkillData(preparedActor, action.skill)
                : { mod: 0, rank: 0 };
              const rank = preparedActor && action.skill
                ? clampRank(skillData.rank)
                : 0;
              const name = labelFor(action);
              const mapPenalties = action.mapPenalties || [-5, -10];
              const mapOne = mapPenalties[0];
              const mapTwo = mapPenalties[1];
              return (
                <article
                  key={action.id}
                  className={
                    "basic-actions__card basic-actions__card--rank-" + rank
                  }
                >
                  <button
                    type="button"
                    className="basic-actions__main"
                    title={
                      action.targetDc
                        ? formatMessage(
                            t(
                              "PF2E.Platform.BasicActions.RollAgainst",
                              "{name} против {dc} цели (T)",
                            ),
                            { name: name, dc: dcLabel(action.targetDc) },
                          )
                        : name
                    }
                    onClick={() => runAction(action, 0)}
                  >
                    <span className="basic-actions__icon" aria-hidden="true">
                      {action.icon}
                    </span>
                    <span className="basic-actions__text">
                      <span className="basic-actions__name">{name}</span>
                      {action.skill && preparedActor ? (
                        <span className="basic-actions__modifier">
                          ({signed(skillData.mod)})
                        </span>
                      ) : null}
                    </span>
                  </button>

                  {action.hasMap ? (
                    <span
                      className="basic-actions__map"
                      role="group"
                      aria-label={t(
                        "PF2E.Platform.BasicActions.MAP",
                        "Штраф множественной атаки",
                      )}
                    >
                      <button
                        type="button"
                        className="basic-actions__map-button"
                        title={formatMessage(
                          t(
                            "PF2E.Platform.BasicActions.MapTitle",
                            "MAP {penalty}: модификатор {modifier}",
                          ),
                          {
                            penalty: mapOne,
                            modifier: signed(skillData.mod + mapOne),
                          },
                        )}
                        onClick={() => runAction(action, mapOne)}
                      >
                        {mapOne}
                      </button>
                      <button
                        type="button"
                        className="basic-actions__map-button"
                        title={formatMessage(
                          t(
                            "PF2E.Platform.BasicActions.MapTitle",
                            "MAP {penalty}: модификатор {modifier}",
                          ),
                          {
                            penalty: mapTwo,
                            modifier: signed(skillData.mod + mapTwo),
                          },
                        )}
                        onClick={() => runAction(action, mapTwo)}
                      >
                        {mapTwo}
                      </button>
                    </span>
                  ) : null}

                  {Array.isArray(action.fixedDcs) ? (
                    <span
                      className="basic-actions__map"
                      role="group"
                      aria-label={t(
                        "PF2E.Platform.BasicActions.FixedDc",
                        "КС проверки",
                      )}
                    >
                      {action.fixedDcs.map((dc) => (
                        <button
                          key={dc}
                          type="button"
                          className="basic-actions__map-button basic-actions__map-button--dc"
                          title={formatMessage(
                            t(
                              "PF2E.Platform.BasicActions.RollFixedDc",
                              "Бросок против КС {dc}",
                            ),
                            { dc: dc },
                          )}
                          onClick={() => runAction(action, 0, dc)}
                        >
                          {dc}
                        </button>
                      ))}
                    </span>
                  ) : null}
                </article>
              );
            })}
          </div>
        </div>

      </section>
    </div>
  );
}
