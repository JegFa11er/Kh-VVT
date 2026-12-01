import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { formatMessage, useTranslation } from "./i18n.js";
import { useStore } from "./StoreContext.jsx";
import UiIcon from "./icons/UiIcon.jsx";
import EnrichedText from "./EnrichedText.jsx";
import {
  collectDamageTargets,
  computeShieldBlock,
  computeTargetDamage,
  computeTargetHealing,
  damageFromMessage,
  normalizeDamagePayload,
  systemWithHp,
  targetMatchesResult,
} from "./damage-application.js";
import { showToast } from "./toast.js";
import { canEditActor } from "./permissions.js";
import HeroPointsAndRest from "@pf2e/core/src/Core/Rules/hero-points-and-rest.js";
import AdvancedMechanics from "@pf2e/core/src/Core/Rules/advanced-mechanics.js";
import BasicActions from "@pf2e/core/src/Core/Rules/basic-actions.js";
import { getActorAuras } from "./aura-state.js";
import {
  readDyingState,
  rollRecoveryD20,
  systemWithRecoveryCheck,
} from "./dying-state.js";
import {
  prepareActorData,
  saveModifier,
} from "./windows/character/character-data.js";

/**
 * Right-hand chat sidebar (Step 4.4).
 *
 * Messages come from the viewer-filtered `room:chat-update` broadcast. The
 * composer supports Foundry-style visibility modes and drag-and-drop image
 * uploads; the server rolls inline `/r NdX` commands so every client sees the
 * same result.
 */

export const VISIBILITIES = [
  {
    id: "public",
    icon: "globe",
    labelKey: "PF2E.Platform.Chat.Visibility.Public",
    labelFallback: "Public",
    titleKey: "PF2E.Platform.Chat.Visibility.PublicTitle",
    titleFallback: "Public message — everyone can see it",
  },
  {
    id: "gm",
    icon: "eye-off",
    labelKey: "PF2E.Platform.Chat.Visibility.Gm",
    labelFallback: "GM Only",
    titleKey: "PF2E.Platform.Chat.Visibility.GmTitle",
    titleFallback: "GM only — only the GM can see it",
  },
  {
    id: "blind",
    icon: "eye",
    labelKey: "PF2E.Platform.Chat.Visibility.Blind",
    labelFallback: "Blind Roll",
    titleKey: "PF2E.Platform.Chat.Visibility.BlindTitle",
    titleFallback: "Blind roll: the GM and the author see the result",
  },
  {
    id: "self",
    icon: "user",
    labelKey: "PF2E.Platform.Chat.Visibility.Self",
    labelFallback: "Self Only",
    titleKey: "PF2E.Platform.Chat.Visibility.SelfTitle",
    titleFallback: "Self only — only the author can see this message",
  },
];

export const VISIBILITY_LABELS = {
  public: "globe",
  gm: "eye-off",
  blind: "eye",
  self: "user",
};

const IMAGE_TYPES = /^image\/(png|jpe?g)$/i;

function formatTime(timestamp, language) {
  const date = timestamp ? new Date(timestamp) : new Date();
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return date.toLocaleTimeString(language === "en" ? "en-US" : "ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function initials(name) {
  const value = typeof name === "string" && name.trim() !== "" ? name.trim() : "?";
  return value.slice(0, 2).toUpperCase();
}

function MessageAvatar({ author }) {
  const [failed, setFailed] = useState(false);
  const color = (author && author.color) || "#4caf70";
  const avatar = author && author.avatar;

  if (avatar && !failed) {
    return (
      <img
        className="chat-message__avatar"
        src={avatar}
        alt={author.name}
        style={{ borderColor: color }}
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <span
      className="chat-message__avatar chat-message__avatar--initials"
      style={{ borderColor: color, color: color }}
      aria-hidden="true"
    >
      {initials(author && author.name)}
    </span>
  );
}

function DiceResult({ dice }) {
  const { t } = useTranslation();
  if (!dice) {
    return null;
  }

  const keep =
    dice.keep === "higher" || dice.keep === "lower" ? dice.keep : null;
  const keptIndex = keep && Number.isInteger(dice.keptIndex) ? dice.keptIndex : null;

  return (
    <div className={"chat-dice" + (dice.hidden ? " chat-dice--hidden" : "")}>
      <div className="chat-dice__formula">
        {dice.formula}
        {keep ? (
          <span
            className={
              "chat-dice__badge chat-dice__badge--" +
              (keep === "higher" ? "fortune" : "misfortune")
            }
            title={t(
              keep === "higher"
                ? "PF2E.Platform.Chat.Dice.FortuneTitle"
                : "PF2E.Platform.Chat.Dice.MisfortuneTitle",
              keep === "higher"
                ? "Fortune: roll 2d20 and keep the higher result."
                : "Misfortune: roll 2d20 and keep the lower result.",
            )}
          >
            {t(
              keep === "higher"
                ? "PF2E.Platform.Chat.Dice.Fortune"
                : "PF2E.Platform.Chat.Dice.Misfortune",
              keep === "higher" ? "Fortune (kh)" : "Misfortune (kl)",
            )}
          </span>
        ) : null}
      </div>
      {dice.hidden ? (
        <div
          className="chat-dice__total"
          title={t("PF2E.Platform.Chat.HiddenResult", "Result hidden")}
        >
          ?
        </div>
      ) : (
        <>
          <div className="chat-dice__rolls">
            {(dice.rolls || []).map((roll, index) => {
              const isKept = keep === null || index === keptIndex;
              const dieSides =
                Array.isArray(dice.rollSides) &&
                Number.isFinite(Number(dice.rollSides[index]))
                  ? Number(dice.rollSides[index])
                  : dice.sides;
              return (
                <span
                  key={index}
                  className={
                    "chat-dice__die" +
                    (!isKept ? " chat-dice__die--dropped" : "") +
                    (keep !== null && isKept ? " chat-dice__die--kept" : "") +
                    (roll === dieSides ? " chat-dice__die--max" : "") +
                    (roll === 1 ? " chat-dice__die--min" : "")
                  }
                  title={
                    keep === null
                      ? "d" + dieSides + ": " + roll
                      : (isKept
                          ? t("PF2E.Platform.Chat.Dice.Kept", "Kept")
                          : t("PF2E.Platform.Chat.Dice.Dropped", "Dropped")) +
                        " — d" +
                        dieSides +
                        ": " +
                        roll
                  }
                >
                  {roll}
                </span>
              );
            })}
          </div>
          <div className="chat-dice__total">
            = {dice.total}
            {dice.modifier ? (
              <span className="chat-dice__modifier">
                {" "}
                ({dice.modifier > 0 ? "+" : ""}
                {dice.modifier})
              </span>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}

const CHAT_SAVE_KEYS = {
  fortitude: ["PF2E.Platform.Chat.Save.Fortitude", "Fortitude"],
  reflex: ["PF2E.Platform.Chat.Save.Reflex", "Reflex"],
  will: ["PF2E.Platform.Chat.Save.Will", "Will"],
};

function chatSaveLabel(saveType, t) {
  const entry = CHAT_SAVE_KEYS[saveType];
  if (!entry) {
    return t("PF2E.Platform.Chat.Save.Default", "Saving Throw");
  }
  return t(entry[0], entry[1]);
}

/**
 * Step 5.6: interactive spell/attack card. The stored JSON is validated by the
 * server; the buttons act on the tokens currently selected on the canvas.
 */
function ChatCard({ card, onSave, onDamage, t }) {
  if (!card) {
    return null;
  }
  const saveLabel = chatSaveLabel(card.saveType, t);
  const hasSave = Boolean(card.saveType && card.dc);
  const hasDamage = Boolean(card.damageFormula);
  if (!hasSave && !hasDamage) {
    return null;
  }
  return (
    <div className="chat-card">
      {card.name ? <div className="chat-card__title">✦ {card.name}</div> : null}
      <div className="chat-card__actions">
        {hasSave ? (
          <button
            type="button"
            className="chat-card__button chat-card__button--save"
            title={formatMessage(
              t(
                "PF2E.Platform.Chat.SaveTitle",
                'Roll a {save} save for each selected token against DC {dc}',
              ),
              { save: saveLabel, dc: card.dc },
            )}
            onClick={onSave}
          >
            {formatMessage(
              t(
                "PF2E.Platform.Chat.Save.Button",
                "Save: {save} DC {dc}",
              ),
              { save: saveLabel, dc: card.dc },
            )}
            {card.basicSave ? (
              <span className="chat-card__basic">
                {" "}
                · {t("PF2E.Platform.Chat.Save.Basic", "Basic save")}
              </span>
            ) : null}
          </button>
        ) : null}
        {hasDamage ? (
          <button
            type="button"
            className="chat-card__button chat-card__button--damage"
            title={formatMessage(
              t(
                "PF2E.Platform.Chat.DamageTitle",
                "Roll damage: {formula}",
              ),
              { formula: card.damageFormula },
            )}
            onClick={onDamage}
          >
            {formatMessage(
              t(
                "PF2E.Platform.Chat.DamageButton",
                "Roll damage: {formula}",
              ),
              { formula: card.damageFormula },
            )}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Phase 11.5: compact list of RuleElement Notes collected by the sheet and
 * attached to the chat card (`card.notes[]`).
 */
function RollNotesCard({ card }) {
  if (!card || !Array.isArray(card.notes) || card.notes.length === 0) {
    return null;
  }
  return (
    <ul className="chat-roll-notes">
      {card.notes.map((note, index) => (
        <li
          key={note.sourceItemId || "note-" + index}
          className="chat-roll-note"
        >
          {note.title ? (
            <span className="chat-roll-note__title">{note.title}: </span>
          ) : null}
          <span className="chat-roll-note__text">{note.text}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Step 7.1: per-target attack result block. The server resolved the PF2e
 * degree of success for each targeted token after rolling the d20.
 */
const ATTACK_OUTCOMES = {
  criticalSuccess: [
    "PF2E.Platform.Attack.Outcome.CriticalSuccess",
    "Critical Success",
  ],
  success: ["PF2E.Platform.Attack.Outcome.Success", "Success"],
  failure: ["PF2E.Platform.Attack.Outcome.Failure", "Failure"],
  criticalFailure: [
    "PF2E.Platform.Attack.Outcome.CriticalFailure",
    "Critical Failure",
  ],
};

/**
 * Phase 10.1: `Rules.BasicActions` uses the canonical `critSuccess` keys while
 * the shared attack card uses `criticalSuccess` CSS classes.
 */
const BASIC_ACTION_OUTCOME_CLASS = {
  critSuccess: "criticalSuccess",
  success: "success",
  failure: "failure",
  critFailure: "criticalFailure",
};

const BASIC_ACTION_DC_LABELS = {
  fortitude: ["PF2E.Platform.BasicActions.DC.Fortitude", "КС Стойкости"],
  reflex: ["PF2E.Platform.BasicActions.DC.Reflex", "КС Реакции"],
  will: ["PF2E.Platform.BasicActions.DC.Will", "КС Воли"],
  perception: [
    "PF2E.Platform.BasicActions.DC.Perception",
    "КС Восприятия",
  ],
  deception: ["PF2E.Platform.BasicActions.DC.Deception", "КС Обмана"],
};

/** Step 7.3: localised cover degree used as the badge tooltip. */
const COVER_LEVELS = {
  none: ["PF2E.Platform.Cover.None", "No Cover"],
  lesser: ["PF2E.Platform.Cover.Lesser", "Lesser Cover"],
  standard: ["PF2E.Platform.Cover.Standard", "Standard Cover"],
  greater: ["PF2E.Platform.Cover.Greater", "Greater Cover"],
};

function AttackRollCard({ rollData, t, language }) {
  if (
    !rollData ||
    rollData.type !== "attack" ||
    !Array.isArray(rollData.targets) ||
    rollData.targets.length === 0
  ) {
    return null;
  }

  // Phase 11.5: critical specialization effect for the strike's weapon group.
  const critSpec = rollData.weaponGroup
    ? AdvancedMechanics.getCriticalSpecialization(
        rollData.weaponGroup,
        rollData.itemBonus || 0,
      )
    : null;

  return (
    <div className="chat-attack">
      <div className="chat-attack__header">
        <UiIcon name="target" size={14} />{" "}
        {t("PF2E.Platform.Attack.Targets", "Targets")}
      </div>
      <ul className="chat-attack__list">
        {rollData.targets.map((target, index) => {
          const outcomeKey =
            ATTACK_OUTCOMES[target.outcomeKey] !== undefined
              ? target.outcomeKey
              : "failure";
          const outcome = ATTACK_OUTCOMES[outcomeKey];
          const isCrit = target.degree === 3 || outcomeKey === "criticalSuccess";
          return (
            <li
              key={target.tokenId || "target-" + index}
              className={
                "chat-attack__target chat-attack__target--" + outcomeKey
              }
            >
              <span className="chat-attack__name">
                {target.name || t("PF2E.Platform.Attack.UnknownTarget", "Target")}
              </span>
              <span className={"chat-attack__badge chat-attack__badge--" + outcomeKey}>
                {t(outcome[0], outcome[1])}
              </span>
              {isCrit && critSpec ? (
                <span
                  className="chat-attack__crit-spec"
                  title={
                    language === "en" ? critSpec.textEn : critSpec.textRu
                  }
                >
                  ⚔ {language === "en" ? critSpec.textEn : critSpec.textRu}
                </span>
              ) : null}
              {target.flanking ? (
                <span
                  className="chat-attack__tactical chat-attack__tactical--flank"
                  title={t(
                    "PF2E.Platform.Attack.FlankingTitle",
                    "An ally is on the opposite side of the target: Off-Guard (-2 AC).",
                  )}
                >
                  {t("PF2E.Platform.Attack.Flanking", "Flanked (-2 AC)")}
                </span>
              ) : null}
              {target.cover && target.cover.bonus > 0 ? (
                <span
                  className="chat-attack__tactical chat-attack__tactical--cover"
                  title={t(
                    (COVER_LEVELS[target.cover.level] || COVER_LEVELS.none)[0],
                    (COVER_LEVELS[target.cover.level] || COVER_LEVELS.none)[1],
                  )}
                >
                  {formatMessage(
                    t("PF2E.Platform.Attack.Cover", "Cover (+{bonus} AC)"),
                    { bonus: target.cover.bonus },
                  )}
                </span>
              ) : null}
              <span
                className="chat-attack__ac"
                title={t(
                  "PF2E.Platform.Attack.EffectiveAcTitle",
                  "Effective Armor Class after the target's conditions",
                )}
              >
                {formatMessage(
                  t("PF2E.Platform.Attack.EffectiveAc", "AC {ac}"),
                  { ac: target.effectiveAc },
                )}
              </span>
              {target.flatCheck ? (
                <span
                  className={
                    "chat-attack__flat" +
                    (target.flatCheck.passed
                      ? " chat-attack__flat--passed"
                      : " chat-attack__flat--failed")
                  }
                  title={
                    target.flatCheck.passed
                      ? t(
                          "PF2E.Platform.Attack.FlatCheckPassedTitle",
                          "The flat check succeeded: the attack can connect.",
                        )
                      : t(
                          "PF2E.Platform.Attack.FlatCheckFailedTitle",
                          "The flat check failed: the attack misses.",
                        )
                  }
                >
                  {formatMessage(
                    t("PF2E.Platform.Attack.FlatCheck", "Flat Check DC {dc}"),
                    { dc: target.flatCheck.dc },
                  )}
                  {" · "}
                  {target.flatCheck.passed
                    ? t("PF2E.Platform.Attack.FlatCheckPassed", "passed")
                    : t("PF2E.Platform.Attack.FlatCheckFailed", "failed")}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Phase 10.1: per-target Basic Action Macro block. The server graded the same
 * d20 against each targeted token's Fortitude/Reflex/Will/Perception DC.
 */
const BASIC_ACTION_OUTCOME_LABELS = {
  critSuccess: ["Крит. успех", "Crit. success"],
  success: ["Успех", "Success"],
  failure: ["Провал", "Failure"],
  critFailure: ["Крит. провал", "Crit. failure"],
};

function BasicActionResultCard({ rollData, t, language }) {
  if (!rollData || rollData.type !== "basic-action") {
    return null;
  }
  const targets = Array.isArray(rollData.targets) ? rollData.targets : [];
  const actionOutcomes = BasicActions.getBasicActionOutcomes(rollData.actionId);
  const outcomes = actionOutcomes && actionOutcomes[language === "en" ? "en" : "ru"];
  const hasStandalone = Boolean(
    rollData.dc !== null && rollData.dc !== undefined && rollData.outcomeKey,
  );

  const dcEntry = BASIC_ACTION_DC_LABELS[rollData.dcType] || null;
  const dcLabel = dcEntry ? t(dcEntry[0], dcEntry[1]) : null;
  const outcomeLabel = (key) => {
    const labels = BASIC_ACTION_OUTCOME_LABELS[key];
    return labels ? labels[language === "en" ? 1 : 0] : key;
  };
  const renderOutcomeText = (key) =>
    outcomes && outcomes[key] ? (
      <div className="chat-action-outcome">{outcomes[key]}</div>
    ) : null;
  const renderOtherOutcomes = () => {
    if (!outcomes) return null;
    const entries = Object.keys(BASIC_ACTION_OUTCOME_LABELS)
      .filter((key) => outcomes[key])
      .map((key) => ({ key, text: outcomes[key] }));
    if (entries.length === 0) return null;
    return (
      <details className="chat-action-outcomes-list">
        <summary>
          {t(
            "PF2E.Platform.BasicActions.AllOutcomes",
            language === "en" ? "All outcomes" : "Все исходы",
          )}
        </summary>
        <ul>
          {entries.map((entry) => (
            <li key={entry.key}>
              <strong>{outcomeLabel(entry.key)}:</strong> {entry.text}
            </li>
          ))}
        </ul>
      </details>
    );
  };

  if (targets.length === 0 && !hasStandalone) {
    if (!outcomes) return null;
    return (
      <div className="chat-action-outcomes-list chat-action-outcomes-list--all">
        <ul>
          {Object.keys(BASIC_ACTION_OUTCOME_LABELS).map((key) => (
            <li key={key}>
              <strong>{outcomeLabel(key)}:</strong> {outcomes[key]}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const renderBadge = (outcomeKey) => {
    const classKey = BASIC_ACTION_OUTCOME_CLASS[outcomeKey] || "failure";
    const outcome = ATTACK_OUTCOMES[classKey];
    return (
      <span className={"chat-attack__badge chat-attack__badge--" + classKey}>
        {t(outcome[0], outcome[1])}
      </span>
    );
  };

  return (
    <div className="chat-attack chat-basic-action">
      <div className="chat-attack__header">
        <UiIcon name="action-1" size={14} />{" "}
        {t("PF2E.Platform.BasicActions.CheckTitle", "Проверка действия")}
        {dcLabel ? (
          <span className="chat-basic-action__dc-type"> · {dcLabel}</span>
        ) : null}
      </div>
      <ul className="chat-attack__list">
        {targets.map((target, index) => {
          const classKey =
            BASIC_ACTION_OUTCOME_CLASS[target.outcomeKey] || "failure";
          return (
            <li
              key={target.tokenId || "basic-target-" + index}
              className={"chat-attack__target chat-attack__target--" + classKey}
            >
              <span className="chat-attack__name">
                {target.name ||
                  t("PF2E.Platform.Attack.UnknownTarget", "Цель")}
              </span>
              <span className="chat-attack__ac">
                {formatMessage(
                  t(
                    "PF2E.Platform.BasicActions.DcValue",
                    "{label} {dc}",
                  ),
                  {
                    label:
                      dcLabel ||
                      t("PF2E.Platform.BasicActions.DC.Generic", "КС"),
                    dc: target.dc,
                  },
                )}
              </span>
              {renderBadge(target.outcomeKey)}
              {renderOutcomeText(target.outcomeKey)}
              {renderOtherOutcomes()}
            </li>
          );
        })}
        {targets.length === 0 && hasStandalone ? (
          <li
            className={
              "chat-attack__target chat-attack__target--" +
              (BASIC_ACTION_OUTCOME_CLASS[rollData.outcomeKey] || "failure")
            }
          >
            <span className="chat-attack__name">
              {t("PF2E.Platform.BasicActions.Check", "Проверка")}
            </span>
            <span className="chat-attack__ac">
              {formatMessage(
                t("PF2E.Platform.BasicActions.DcValue", "{label} {dc}"),
                {
                  label: t("PF2E.Platform.BasicActions.DC.Generic", "КС"),
                  dc: rollData.dc,
                },
              )}
            </span>
            {renderBadge(rollData.outcomeKey)}
            {renderOutcomeText(rollData.outcomeKey)}
            {renderOtherOutcomes()}
          </li>
        ) : null}
      </ul>
    </div>
  );
}

/**
 * Phase 10.1: usage card for actions without a skill check (Raise a Shield,
 * Take Cover, Drop Prone, Aid).
 */
function BasicActionUsageCard({ card, t, language }) {
  if (!card || card.type !== "basic-action-card") {
    return null;
  }
  const actionOutcomes = BasicActions.getBasicActionOutcomes(card.actionId);
  const outcomes = actionOutcomes && actionOutcomes[language === "en" ? "en" : "ru"];
  return (
    <div className="chat-card chat-card--basic-action">
      <div className="chat-card__title">
        {card.glyph ? (
          <span className="chat-basic-action__glyph" aria-hidden="true">
            [{card.glyph}]
          </span>
        ) : null}{" "}
        {card.name || t("PF2E.Platform.BasicActions.CheckTitle", "Проверка действия")}
      </div>
      <div className="chat-card__hint">
        {(outcomes && outcomes.summary) || card.description ||
          t("PF2E.Platform.BasicActions.Usage", "Базовое действие использовано.")}
      </div>
    </div>
  );
}

/**
 * Step 7.2: compact damage/healing controls under a damage roll.
 * The full / half / double buttons all use the same rolled total; IWR is
 * resolved per target when the button is pressed.
 */
function DamageActions({ damage, onApply, onShieldBlock, t }) {
  if (!damage) {
    return null;
  }
  const buttons = [
    {
      id: "full",
      labelKey: "PF2E.Platform.Chat.Damage.Full",
      fallback: "Full (1x)",
      multiplier: 1,
      className: "chat-damage-actions__button--full",
    },
    {
      id: "half",
      labelKey: "PF2E.Platform.Chat.Damage.Half",
      fallback: "Half (0.5x)",
      multiplier: 0.5,
      className: "chat-damage-actions__button--half",
    },
    {
      id: "double",
      labelKey: "PF2E.Platform.Chat.Damage.Double",
      fallback: "Double (2x)",
      multiplier: 2,
      className: "chat-damage-actions__button--double",
    },
  ];

  return (
    <div
      className="chat-damage-actions"
      role="group"
      aria-label={t("PF2E.Platform.Chat.Damage.ActionsAria", "Apply damage")}
    >
      <span className="chat-damage-actions__total">
        {formatMessage(
          t("PF2E.Platform.Chat.Damage.Rolled", "Damage {total} · {type}"),
          { total: damage.total, type: damage.type },
        )}
      </span>
      {buttons.map((button) => (
        <button
          key={button.id}
          type="button"
          className={
            "chat-damage-actions__button " + button.className
          }
          title={formatMessage(
            t(
              "PF2E.Platform.Chat.Damage.ApplyTitle",
              "Apply {label} damage to the selected or targeted tokens",
            ),
            { label: t(button.labelKey, button.fallback) },
          )}
          onClick={() => onApply(damage, button.multiplier)}
        >
          {t(button.labelKey, button.fallback)}
        </button>
      ))}
      <button
        type="button"
        className="chat-damage-actions__button chat-damage-actions__button--heal"
        title={t(
          "PF2E.Platform.Chat.Damage.HealTitle",
          "Heal the selected or targeted tokens by the rolled amount",
        )}
        onClick={() => onApply(damage, 0, true)}
      >
        {t("PF2E.Platform.Chat.Damage.Heal", "Heal (+HP)")}
      </button>
      <button
        type="button"
        className="chat-damage-actions__button chat-damage-actions__button--shield"
        title={t(
          "PF2E.Platform.Chat.Damage.ShieldBlockTitle",
          "Shield Block: subtract Hardness and apply the remainder to the actor and the shield",
        )}
        onClick={() => onShieldBlock(damage)}
      >
        <UiIcon name="shield" size={14} /> {t("PF2E.Platform.Chat.Damage.ShieldBlock", "Shield Block")}
      </button>
    </div>
  );
}

/**
 * Phase 9.1: Recovery Check reminder and result cards. A reminder is posted by
 * the server whenever the turn of a dying combatant begins; pressing its
 * button resolves one flat d20 against DC 10 + Dying on the client and writes
 * the resulting conditions through `room:update-actor`.
 */
const RECOVERY_OUTCOMES = {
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

function RecoveryCard({ card, t, onRoll }) {
  if (!card) {
    return null;
  }
  if (card.type === "recovery-reminder") {
    const dying = Math.max(1, Math.trunc(Number(card.dying) || 1));
    const dc = Math.max(11, Math.trunc(Number(card.dc) || 10 + dying));
    return (
      <div className="chat-card chat-card--recovery">
        <div className="chat-card__title">
          <UiIcon name="skull" size={15} /> {t("PF2E.Platform.Dying.RecoveryTitle", "Проверка восстановления")}
        </div>
        <div className="chat-card__hint">
          {formatMessage(
            t(
              "PF2E.Platform.Dying.RecoveryReminder",
              "{name}: Умирание {dying}. Пора бросить проверку восстановления (КС {dc}).",
            ),
            {
              name:
                card.name ||
                t("PF2E.Platform.Dying.UnnamedActor", "Умирающий персонаж"),
              dying: dying,
              dc: dc,
            },
          )}
        </div>
        <button
          type="button"
          className="chat-card__button chat-card__button--recovery"
          onClick={() => onRoll(card)}
        >
          <UiIcon name="d20" size={14} />{" "}
          {formatMessage(
            t(
              "PF2E.Platform.Dying.RecoveryButton",
              "Проверка восстановления (КС {dc})",
            ),
            { dc: dc },
          )}
        </button>
      </div>
    );
  }
  if (card.type === "recovery-check") {
    const outcome =
      RECOVERY_OUTCOMES[card.outcomeKey] || RECOVERY_OUTCOMES.failure;
    return (
      <div className="chat-card chat-card--recovery-result">
        <div className="chat-card__title">
          <UiIcon name="d20" size={14} />{" "}
          {formatMessage(
            t(
              "PF2E.Platform.Dying.RecoveryResultTitle",
              "Проверка восстановления (КС {dc})",
            ),
            { dc: card.dc },
          )}
        </div>
        <div className="chat-card__hint">
          {formatMessage(
            t(
              "PF2E.Platform.Dying.RecoveryRoll",
              "{name}: d20 {d20} — {outcome}.",
            ),
            {
              name:
                card.name ||
                t("PF2E.Platform.Dying.UnnamedActor", "Умирающий персонаж"),
              d20: card.d20,
              outcome: t(outcome[0], outcome[1]),
            },
          )}
        </div>
        <div className="chat-card__hint">
          {card.dead
            ? t("PF2E.Platform.Dying.Dead", "Мёртв")
            : card.stabilized
              ? formatMessage(
                  t(
                    "PF2E.Platform.Dying.StabilizedWounded",
                    "Стабилизирован (Ранен {value})",
                  ),
                  { value: card.newWounded },
                )
              : formatMessage(
                  t("PF2E.Platform.Dying.DyingValue", "Умирание {value}"),
                  { value: card.newDying },
                )}
        </div>
      </div>
    );
  }
  return null;
}

/**
 * Step 7.4: hazardous-terrain report. The rolled damage itself is rendered by
 * the shared `DamageActions` block below, so this card only explains where the
 * damage came from (movement entry / start of turn).
 */
function SurfaceHazardCard({ card, t }) {
  if (!card || card.type !== "surface-hazard") {
    return null;
  }
  return (
    <div className="chat-card chat-card--hazard">
      <div className="chat-card__title">
        ⚠ {t("PF2E.Platform.Surface.HazardTitle", "Hazardous terrain")}
      </div>
      <div className="chat-card__hint">
        {formatMessage(
          t(
            "PF2E.Platform.Surface.HazardBody",
            "{name} triggered {type} damage.",
          ),
          {
            name:
              card.name ||
              t("PF2E.Platform.Surface.HazardUnnamed", "A token"),
            type: card.damageType || "untyped",
          },
        )}
      </div>
    </div>
  );
}

/**
 * Phase 11.2: expired-effect notice. The server removed the effect from
 * `actor.items[]`; the card only renders the localized expiry line.
 */
function EffectExpiredCard({ card, t }) {
  if (!card || card.type !== "effect-expired" || !card.effectName) {
    return null;
  }
  const actorName =
    card.name ||
    t("PF2E.Platform.EndOfTurn.UnnamedActor", "Безымянный боец");
  return (
    <div className="chat-card chat-card--effect-expired">
      <div className="chat-card__title">
        ⏱️{" "}
        {formatMessage(
          t("PF2E.Platform.Effect.Expired", "Истёк эффект: {effect} ({actor})"),
          { effect: card.effectName, actor: actorName },
        )}
      </div>
    </div>
  );
}

/**
 * Phase 11.4: start-of-turn Fast Healing / Regeneration report. The server
 * already applied the HP change, so this card is read-only.
 */
function FastHealingCard({ card, t }) {
  if (!card || card.type !== "fast-healing") {
    return null;
  }
  const name =
    card.name || t("PF2E.Platform.EndOfTurn.UnnamedActor", "Безымянный боец");
  const isRegeneration =
    String(card.fastHealingType || "").toLowerCase() === "regeneration";
  return (
    <div className="chat-card chat-card--fast-healing">
      <div className="chat-card__title">
        <UiIcon name="heart" size={14} />{" "}
        {formatMessage(
          isRegeneration
            ? t("PF2E.Platform.FastHealing.RegenerationTitle", "Регенерация: {name}")
            : t(
                "PF2E.Platform.FastHealing.Title",
                "Быстрое исцеление: {name}",
              ),
          { name: name },
        )}
      </div>
      <div className="chat-card__hint">
        {formatMessage(
          t(
            "PF2E.Platform.FastHealing.Body",
            "{name} восстанавливает +{amount} ХП ({previous}/{max}).",
          ),
          {
            name: name,
            amount: card.healed || 0,
            previous: card.previousHp ?? 0,
            max: card.maxHp ?? 0,
          },
        )}
      </div>
    </div>
  );
}

/**
 * Phase 10.3: end-of-turn report. The server resolved Frightened decay and
 * Persistent Damage (IWR + DC 15 flat check) for the combatant whose turn just
 * ended, so the card only renders the authoritative result.
 */
function EndOfTurnCard({ card, t }) {
  if (!card || card.type !== "end-of-turn" || !card.endOfTurn) {
    return null;
  }
  const info = card.endOfTurn;
  const name =
    info.name ||
    card.name ||
    t("PF2E.Platform.EndOfTurn.UnnamedActor", "Безымянный боец");
  const persistent = Array.isArray(info.persistent) ? info.persistent : [];

  return (
    <div className="chat-card chat-card--end-of-turn">
      <div className="chat-card__title">
        <UiIcon name="clock" size={14} />{" "}
        {formatMessage(
          t("PF2E.Platform.EndOfTurn.Title", "Конец хода: {name}"),
          { name: name },
        )}
      </div>
      {info.frightened ? (
        <div className="chat-card__hint chat-eot__frightened">
          <UiIcon name="alert" size={14} />{" "}
          {info.frightened.removed
            ? formatMessage(
                t(
                  "PF2E.Platform.EndOfTurn.FrightenedRemoved",
                  "Испуг снят (было {previous})",
                ),
                { previous: info.frightened.previous },
              )
            : formatMessage(
                t(
                  "PF2E.Platform.EndOfTurn.Frightened",
                  "Испуг: {previous} → {next}",
                ),
                {
                  previous: info.frightened.previous,
                  next: info.frightened.next,
                },
              )}
        </div>
      ) : null}
      {persistent.length > 0 ? (
        <ul className="chat-eot__list">
          {persistent.map(function (entry, index) {
            return (
              <li
                key={entry.id || "persistent-" + index}
                className="chat-eot__tick"
              >
                <span className="chat-eot__formula">
                  <UiIcon name="flame" size={14} />{" "}
                  {formatMessage(
                    t(
                      "PF2E.Platform.EndOfTurn.Persistent",
                      "Продолжительный урон: {formula} {type}",
                    ),
                    {
                      formula: entry.formula,
                      type: entry.damageType,
                    },
                  )}
                </span>
                {entry.immune ? (
                  <span className="chat-eot__amount">
                    {t("PF2E.Platform.EndOfTurn.Immune", "Иммунитет")}
                  </span>
                ) : (
                  <span className="chat-eot__amount">
                    {formatMessage(
                      t(
                        "PF2E.Platform.EndOfTurn.PersistentDamage",
                        "Урон: {amount}",
                      ),
                      { amount: entry.finalDamage },
                    )}
                  </span>
                )}
                <span className="chat-eot__flat">
                  {formatMessage(
                    t(
                      "PF2E.Platform.EndOfTurn.FlatCheck",
                      "Плоская проверка КС {dc}: d20 {roll}",
                    ),
                    { dc: entry.dc, roll: entry.flatRoll },
                  )}
                </span>
                <span
                  className={
                    "chat-eot__status " +
                    (entry.recovered
                      ? "chat-eot__status--recovered"
                      : "chat-eot__status--ongoing")
                  }
                >
                  {entry.recovered
                    ? t("PF2E.Platform.EndOfTurn.Recovered", "Снято")
                    : t("PF2E.Platform.EndOfTurn.Continues", "Продолжается")}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      {info.totalDamage > 0 ? (
        <div className="chat-card__hint chat-eot__total">
          {formatMessage(
            t("PF2E.Platform.EndOfTurn.Total", "Всего урона: {amount}"),
            { amount: info.totalDamage },
          )}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Step 7.2: per-target Basic Save results. The server rolled the d20 and the
 * shared damage, so every client sees the same card; the Apply buttons write
 * the final IWR-adjusted HP through `room:update-actor`.
 */
function SaveResultCard({ rollData, t, onApplyTarget, onApplyAll }) {
  if (!rollData || rollData.type !== "save" || !Array.isArray(rollData.targets)) {
    return null;
  }
  const saveLabel = chatSaveLabel(rollData.saveType, t);
  const hasApplicable = rollData.targets.some(
    (target) => target.multiplier !== null && target.multiplier !== undefined,
  );

  return (
    <div className="chat-save-result">
      <div className="chat-save-result__header">
        <UiIcon name="shield" size={14} />{" "}
        {formatMessage(
          t(
            "PF2E.Platform.Chat.Save.CardTitle",
            "Save: {save} DC {dc}",
          ),
          { save: saveLabel, dc: rollData.dc },
        )}
        {rollData.basic ? (
          <span className="chat-save-result__basic">
            {t("PF2E.Platform.Chat.Save.Basic", "Basic save")}
          </span>
        ) : null}
        {rollData.damage ? (
          <span className="chat-save-result__damage">
            {formatMessage(
              t("PF2E.Platform.Chat.Damage.Rolled", "Damage {total} · {type}"),
              {
                total: rollData.damage.total,
                type: rollData.damage.type,
              },
            )}
          </span>
        ) : null}
      </div>
      <ul className="chat-save-result__list">
        {rollData.targets.map((target, index) => {
          const outcomeKey =
            ATTACK_OUTCOMES[target.outcomeKey] !== undefined
              ? target.outcomeKey
              : "failure";
          const outcome = ATTACK_OUTCOMES[outcomeKey];
          const formula =
            (target.modifier >= 0 ? "+" : "") + target.modifier;
          return (
            <li
              key={target.tokenId || "save-" + index}
              className={"chat-save-result__target chat-save-result__target--" + outcomeKey}
            >
              <span className="chat-save-result__name">{target.name}</span>
              <span
                className="chat-save-result__roll"
                title={formatMessage(
                  t(
                    "PF2E.Platform.Chat.Save.RollTitle",
                    "d20 {d20} {formula} = {total} against DC {dc}",
                  ),
                  {
                    d20: target.d20,
                    formula: formula,
                    total: target.total,
                    dc: rollData.dc,
                  },
                )}
              >
                d20 {target.d20} {formula} = {target.total}
              </span>
              <span className={"chat-attack__badge chat-attack__badge--" + outcomeKey}>
                {t(outcome[0], outcome[1])}
              </span>
              {target.degreeAdjusted === true ? (
                <span
                  className="chat-save-result__adjusted"
                  title={t(
                    "PF2E.Platform.Chat.Save.DegreeAdjustedTitle",
                    "The target's AdjustDegreeOfSuccess rule changed this save.",
                  )}
                >
                  {formatMessage(
                    t(
                      "PF2E.Platform.Chat.Save.DegreeAdjusted",
                      "↑ {reasons}",
                    ),
                    {
                      reasons:
                        Array.isArray(target.adjustReasons) &&
                        target.adjustReasons.length > 0
                          ? target.adjustReasons.join(", ")
                          : t(
                              "PF2E.Platform.Chat.Save.DegreeAdjustedFallback",
                              "Adjustment",
                            ),
                    },
                  )}
                </span>
              ) : null}
              {target.scaledDamage !== null &&
              target.scaledDamage !== undefined ? (
                <span className="chat-save-result__scaled">
                  {formatMessage(
                    t(
                      "PF2E.Platform.Chat.Save.ScaledDamage",
                      "{amount} damage",
                    ),
                    { amount: target.scaledDamage },
                  )}
                </span>
              ) : null}
              {target.multiplier !== null &&
              target.multiplier !== undefined ? (
                <button
                  type="button"
                  className="chat-save-result__apply"
                  onClick={() => onApplyTarget(rollData, target)}
                >
                  {t("PF2E.Platform.Chat.Save.Apply", "Apply")}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {hasApplicable ? (
        <button
          type="button"
          className="chat-save-result__apply-all"
          onClick={() => onApplyAll(rollData)}
        >
          {t("PF2E.Platform.Chat.Save.ApplyAll", "Apply to all targets")}
        </button>
      ) : null}
    </div>
  );
}

export default function ChatPanel({ embedded = false }) {
  const {
    networkClient,
    chatLog = [],
    activeRole,
    directories,
    combatState,
    myUserId,
    users,
  } = useStore();
  const { t, language } = useTranslation();
  const [collapsed, setCollapsed] = useState(false);
  // In the Step 4.5 sidebar the icon-bar owns collapse/expand; the chat panel
  // itself fills the tab body instead of being positioned on the right edge.
  const isCollapsed = embedded ? false : collapsed;
  const [text, setText] = useState("");
  const [visibility, setVisibility] = useState("public");
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [contextMenu, setContextMenu] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [pinnedIds, setPinnedIds] = useState(() => new Set());

  const logRef = useRef(null);

  // Surface server-side rejections (e.g. a player trying to clear the chat).
  useEffect(() => {
    if (!networkClient || typeof networkClient.on !== "function") {
      return undefined;
    }
    return networkClient.on("error", (payload) => {
      if (payload && payload.message) {
        setError(payload.message);
      }
    });
  }, [networkClient]);

  const messages = useMemo(
    () => (Array.isArray(chatLog) ? chatLog : []),
    [chatLog],
  );

  // Auto-scroll to the newest message.
  useEffect(() => {
    if (isCollapsed) {
      return;
    }
    const log = logRef.current;
    if (log) {
      log.scrollTop = log.scrollHeight;
    }
  }, [messages, isCollapsed]);

  // Close the context menu on outside click / Escape.
  useEffect(() => {
    if (!contextMenu) {
      return undefined;
    }
    const close = () => setContextMenu(null);
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setContextMenu(null);
      }
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [contextMenu]);

  const sendMessage = (data) => {
    if (!networkClient) {
      setError(
        t("PF2E.Platform.Chat.NoConnection", "No connection to the server."),
      );
      return Promise.reject(new Error("NetworkClient is not connected."));
    }
    return networkClient.sendChatMessage(data).catch((sendError) => {
      setError(
        sendError.message ||
          t("PF2E.Platform.Chat.SendFailed", "Failed to send the message."),
      );
      throw sendError;
    });
  };

  const handleSubmit = (event) => {
    if (event) {
      event.preventDefault();
    }
    const value = text.trim();
    if (value === "") {
      return;
    }
    setError("");
    sendMessage({ text: value, visibility })
      .then(() => setText(""))
      .catch(() => {});
  };

  const handleKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      handleSubmit();
    }
  };

  const uploadImage = async (file) => {
    if (!file) {
      return;
    }
    if (!IMAGE_TYPES.test(file.type) && !/\.(png|jpe?g)$/i.test(file.name || "")) {
      setError(
        t(
          "PF2E.Platform.Chat.ImageOnly",
          "Only PNG or JPEG images can be dropped here.",
        ),
      );
      return;
    }
    if (!networkClient) {
      setError(
        t("PF2E.Platform.Chat.NoConnection", "No connection to the server."),
      );
      return;
    }

    setUploading(true);
    setError("");
    try {
      const uploaded = await networkClient.uploadChatImage(file);
      await sendMessage({
        text: text.trim(),
        image: uploaded.url,
        visibility,
      });
      setText("");
    } catch (uploadError) {
      setError(
        uploadError.message ||
          t("PF2E.Platform.Chat.UploadFailed", "Failed to upload the image."),
      );
    } finally {
      setUploading(false);
    }
  };

  const handleDrop = (event) => {
    event.preventDefault();
    setDragging(false);
    const files = event.dataTransfer && event.dataTransfer.files;
    if (!files || files.length === 0) {
      return;
    }
    uploadImage(files[0]);
  };

  /** Live Pixi token layer (selected tokens + T-targets). */
  const liveTokenLayer = () =>
    typeof window !== "undefined" && window.pf2e
      ? window.pf2e.tokenLayer
      : null;

  /**
   * Step 7.2: targets of a card action. Selected tokens win; when nothing is
   * selected the player's active `T` targets are used instead.
   */
  const currentTargets = () => {
    const memberId =
      myUserId ||
      (typeof window !== "undefined" && window.pf2e?.network
        ? window.pf2e.network.playerId
        : null);
    return collectDamageTargets({
      tokenLayer: liveTokenLayer(),
      memberId: memberId,
      directories,
    });
  };

  const flashHp = (target, text, color) => {
    const layer = liveTokenLayer();
    if (layer && typeof layer.showFloatingText === "function") {
      layer.showFloatingText(
        target.tokenId || target.actorId || target.id || null,
        text,
        color,
      );
    }
  };

  const iwrDetail = (result) => {
    if (result.immune) {
      return t("PF2E.Platform.Chat.Damage.Immune", "immunity");
    }
    const parts = [];
    if (result.weaknessApplied > 0) {
      parts.push(
        "+" +
          result.weaknessApplied +
          " " +
          t("PF2E.Platform.Chat.Damage.Weakness", "weakness"),
      );
    }
    if (result.resistanceApplied > 0) {
      parts.push(
        "-" +
          result.resistanceApplied +
          " " +
          t("PF2E.Platform.Chat.Damage.Resistance", "resistance"),
      );
    }
    return parts.join(", ");
  };

  const deathStatusLabel = (result) => {
    const transition = result && result.transition;
    if (!transition) {
      return "";
    }
    if (transition.dead) {
      return t("PF2E.Platform.Dying.Dead", "Мёртв");
    }
    if (transition.newDying > 0) {
      return formatMessage(
        t("PF2E.Platform.Dying.DyingValue", "Умирание {value}"),
        { value: transition.newDying },
      );
    }
    if (transition.reason === "healed-from-zero") {
      return transition.newWounded > 0
        ? formatMessage(
            t(
              "PF2E.Platform.Dying.AwokeWounded",
              "Очнулся (Ранен {value})",
            ),
            { value: transition.newWounded },
          )
        : t("PF2E.Platform.Dying.Stabilized", "Стабилизирован");
    }
    return "";
  };

  const reportDamage = (results, healing) => {
    const lines = results.map((result) => {
      const status = deathStatusLabel(result);
      const suffix = status === "" ? "" : " · " + status;
      if (healing) {
        return (
          formatMessage(
            t("PF2E.Platform.Chat.Damage.Healed", "{name}: +{amount} HP"),
            { name: result.name, amount: result.healingApplied },
          ) + suffix
        );
      }
      const detail = iwrDetail(result);
      return (detail === ""
        ? formatMessage(
            t("PF2E.Platform.Chat.Damage.AppliedNoIwr", "{name}: -{amount} HP"),
            { name: result.name, amount: result.damageApplied },
          )
        : formatMessage(
            t(
              "PF2E.Platform.Chat.Damage.Applied",
              "{name}: -{amount} HP ({detail})",
            ),
            {
              name: result.name,
              amount: result.damageApplied,
              detail: detail,
            },
          )) + suffix;
    });
    if (lines.length > 0) {
      showToast(lines.join(" · "), {
        kind: healing ? "info" : "warning",
        duration: 4800,
      });
    }
  };

  const commitHp = (target, nextHp, nextSystem) => {
    if (!networkClient || !target.actor) {
      return Promise.resolve(false);
    }
    return networkClient
      .updateActor(target.actor.id, {
        // Phase 9.1: `nextSystem` already carries the HP value *and* the
        // Dying / Wounded / Doomed / Unconscious / Dead conditions, so both are
        // persisted atomically by a single update.
        system: nextSystem || systemWithHp(target.actor, nextHp),
        items: Array.isArray(target.actor?.items) ? target.actor.items : undefined,
      })
      .then(() => true)
      .catch((error) => {
        showToast(
          (error && error.message) ||
            t(
              "PF2E.Platform.Chat.Damage.UpdateFailed",
              "Failed to update the target's hit points.",
            ),
          { kind: "error" },
        );
        return false;
      });
  };

  /**
   * Step 7.2: apply a rolled damage card to the selected/targeted tokens.
   * `heal` switches to healing (amount capped at the target's maximum).
   */
  const applyDamageRoll = (damage, multiplier = 1, heal = false) => {
    const normalized = normalizeDamagePayload(damage);
    if (!normalized) {
      return;
    }
    const targets = currentTargets();
    if (targets.length === 0) {
      setError(
        t(
          "PF2E.Platform.Chat.SelectToken",
          "Select at least one token on the scene to roll a save.",
        ),
      );
      return;
    }
    setError("");
    const results = [];
    let skipped = 0;
    for (const target of targets) {
      if (!target.actor) {
        skipped += 1;
        continue;
      }
      if (heal) {
        const healing = computeTargetHealing({
          target,
          amount: normalized.total,
        });
        flashHp(
          target,
          "+" + healing.healingApplied,
          0x4caf70,
        );
        commitHp(target, healing.nextHp, healing.system);
        results.push(healing);
      } else {
        const applied = computeTargetDamage({
          target,
          damage: normalized,
          multiplier,
        });
        flashHp(
          target,
          applied.damageApplied > 0 ? "-" + applied.damageApplied : "0",
          0xe05252,
        );
        commitHp(target, applied.nextHp, applied.system);
        results.push(applied);
      }
    }
    reportDamage(results, heal);
    if (skipped > 0) {
      showToast(
        formatMessage(
          t(
            "PF2E.Platform.Chat.Damage.UnlinkedSkipped",
            "{count} token(s) have no linked actor and were skipped.",
          ),
          { count: skipped },
        ),
        { kind: "info" },
      );
    }
  };

  const shieldFailureLabel = (reason) => {
    if (reason === "shield-not-raised") {
      return t("PF2E.Platform.Chat.Damage.ShieldNotRaised", "Щит не поднят");
    }
    if (reason === "shield-broken") {
      return t("PF2E.Platform.Chat.Damage.ShieldBroken", "Щит сломан");
    }
    if (reason === "no-permission") {
      return t(
        "PF2E.Platform.Chat.Damage.NoPermission",
        "Нет прав на редактирование",
      );
    }
    if (reason === "no-connection") {
      return t(
        "PF2E.Platform.Chat.Damage.NoConnection",
        "Нет соединения с сервером",
      );
    }
    return t("PF2E.Platform.Chat.Damage.ShieldNoShield", "Нет щита");
  };

  /**
   * Phase 11.4: the Shield Block reaction from the damage card. Hardness is
   * subtracted once and the remainder is written to the actor and the held
   * shield in one `room:update-actor` call. A broken shield loses `raised`.
   */
  const applyShieldBlock = (damage) => {
    const normalized = normalizeDamagePayload(damage);
    if (!normalized) {
      return;
    }
    const targets = currentTargets();
    if (targets.length === 0) {
      setError(
        t(
          "PF2E.Platform.Chat.Shield.SelectToken",
          "Выберите хотя бы один токен на сцене, чтобы использовать «Блок щитом».",
        ),
      );
      return;
    }
    setError("");

    const updates = [];
    const failures = [];
    for (const target of targets) {
      if (!target.actor) {
        failures.push({ target: target, reason: "no-shield" });
        continue;
      }
      if (!canEditActor(target.actor, myUserId, activeRole)) {
        failures.push({ target: target, reason: "no-permission" });
        continue;
      }
      const resolved = computeShieldBlock({
        target: target,
        damage: normalized,
      });
      if (!resolved.ok) {
        failures.push({ target: target, reason: resolved.reason });
        continue;
      }
      flashHp(
        target,
        resolved.damageTaken > 0 ? "-" + resolved.damageTaken : "0",
        0x5aa9e6,
      );
      if (!networkClient) {
        failures.push({ target: target, reason: "no-connection" });
        continue;
      }
      updates.push(
        networkClient
          .updateActor(target.actor.id, {
            system: resolved.system,
            items: resolved.items,
          })
          .then(() => resolved)
          .catch((updateError) => {
            showToast(
              (updateError && updateError.message) ||
                t(
                  "PF2E.Platform.Chat.Damage.UpdateFailed",
                  "Failed to update the target's hit points.",
                ),
              { kind: "error" },
            );
            return null;
          }),
      );
    }

    Promise.all(updates).then((applied) => {
      const lines = [];
      for (const result of applied) {
        if (!result) {
          continue;
        }
        lines.push(
          formatMessage(
            t(
              "PF2E.Platform.Chat.Damage.ShieldBlockReport",
              "{name}: Блок щитом (-{hardness} Твёрдость) → -{amount} ХП персонажу и щиту",
            ),
            {
              name: result.name,
              hardness: result.blocked,
              amount: result.damageTaken,
            },
          ) +
            (result.broken
              ? " " +
                t(
                  "PF2E.Platform.Chat.Damage.ShieldBlockBrokenSuffix",
                  "(щит сломан)",
                )
              : ""),
        );
      }
      for (const failure of failures) {
        lines.push(
          formatMessage(
            t(
              "PF2E.Platform.Chat.Damage.ShieldBlockFailed",
              "{name}: {reason}",
            ),
            {
              name:
                (failure.target && failure.target.name) ||
                t("PF2E.Platform.Chat.Damage.ShieldTarget", "цель"),
              reason: shieldFailureLabel(failure.reason),
            },
          ),
        );
      }
      if (lines.length > 0) {
        showToast(lines.join(" · "), {
          kind: applied.some(Boolean) ? "info" : "warning",
          duration: 5200,
        });
      }
    });
  };

  const saveModifierForTarget = (target, saveType) => {
    if (target.actor) {
      try {
        const prepared = prepareActorData(target.actor, {
          activeAuras: getActorAuras(target.actor.id),
        });
        return saveModifier(prepared.system, saveType);
      } catch (error) {
        return saveModifier(target.actor.system, saveType);
      }
    }
    const combatants = Array.isArray(combatState?.combatants)
      ? combatState.combatants
      : [];
    const combatant = combatants.find(
      (entry) =>
        entry &&
        (entry.id === target.tokenId ||
          (target.actorId && entry.actorId === target.actorId)),
    );
    return combatant ? Number(combatant.saves?.[saveType]) || 0 : 0;
  };

  const rollCardSave = (card) => {
    if (!card || !card.saveType || !card.dc) {
      return;
    }
    const targets = currentTargets();
    if (targets.length === 0) {
      setError(
        t(
          "PF2E.Platform.Chat.SelectToken",
          "Select at least one token on the scene to roll a save.",
        ),
      );
      return;
    }
    setError("");
    const label = chatSaveLabel(card.saveType, t);
    const saveTargets = targets.map((target) => ({
      tokenId: target.tokenId,
      actorId: target.actorId,
      name: target.name,
      modifier: saveModifierForTarget(target, card.saveType),
    }));
    sendMessage({
      text:
        (card.name || label) +
        " — " +
        label +
        " (" +
        t("PF2E.Platform.Chat.DCShort", "DC") +
        " " +
        card.dc +
        ")",
      visibility: "public",
      card,
      // Step 7.2: the server rolls the d20 per target and the card damage once,
      // then attaches `rollData` with the PF2e degree of success.
      roll: {
        kind: "save",
        saveType: card.saveType,
        dc: card.dc,
        basic: Boolean(card.basicSave),
        targets: saveTargets,
      },
    }).catch(() => {});
  };

  /**
   * Step 7.2: apply one save-result row (or every row of the card). Each target
   * keeps its own multiplier while sharing the card's rolled damage total.
   */
  const applySaveResult = (rollData, onlyTarget = null) => {
    if (!rollData || rollData.type !== "save" || !rollData.damage) {
      return;
    }
    const damage = normalizeDamagePayload(rollData.damage);
    if (!damage) {
      return;
    }
    const targets = currentTargets();
    if (targets.length === 0) {
      setError(
        t(
          "PF2E.Platform.Chat.Save.SelectToken",
          "Select at least one token on the scene to apply the save result.",
        ),
      );
      return;
    }

    const rows = Array.isArray(rollData.targets) ? rollData.targets : [];
    const results = [];
    let skipped = 0;
    for (const target of targets) {
      if (onlyTarget && !targetMatchesResult(target, onlyTarget)) {
        continue;
      }
      const row = rows.find((entry) => targetMatchesResult(target, entry));
      if (!row || row.multiplier === null || row.multiplier === undefined) {
        continue;
      }
      if (!target.actor) {
        skipped += 1;
        continue;
      }
      const applied = computeTargetDamage({
        target,
        damage,
        multiplier: row.multiplier,
      });
      flashHp(
        target,
        applied.damageApplied > 0 ? "-" + applied.damageApplied : "0",
        0xe05252,
      );
      commitHp(target, applied.nextHp, applied.system);
      results.push(applied);
    }
    reportDamage(results, false);
    if (skipped > 0) {
      showToast(
        formatMessage(
          t(
            "PF2E.Platform.Chat.Damage.UnlinkedSkipped",
            "{count} token(s) have no linked actor and were skipped.",
          ),
          { count: skipped },
        ),
        { kind: "info" },
      );
    }
  };

  const rollCardDamage = (card) => {
    if (!card || !card.damageFormula) {
      return;
    }
    const match = String(card.damageFormula).match(
      /\d{1,3}\s*d\s*\d{1,4}(?:\s*[+-]\s*\d{1,4})?/i,
    );
    const formula = match ? match[0] : String(card.damageFormula);
    const damageLabel = t("PF2E.Platform.Chat.DamageLabel", "damage");
    setError("");
    sendMessage({
      text:
        "/r " +
        formula +
        " " +
        (card.name || t("PF2E.Platform.Chat.DamageName", "Damage")) +
        " — " +
        damageLabel,
      visibility: "public",
      // Keep the type/traits (but not the formula) so the server can attach the
      // IWR-aware `damage` metadata without rendering a second damage button.
      card: {
        type: "damage-card",
        name: card.name || null,
        damageType: card.damageType || null,
        damageTraits: Array.isArray(card.damageTraits)
          ? card.damageTraits
          : [],
        description: card.description || "",
      },
    }).catch(() => {});
  };

  /**
   * Phase 9.1: the Recovery Check button from a chat reminder or the sheet.
   * One flat d20 (no modifiers) against DC 10 + current Dying, applied through
   * the canonical core resolver, then persisted together with its chat card.
   */
  const performRecoveryCheck = (card) => {
    const actorId = card && card.actorId ? card.actorId : null;
    if (!actorId || !networkClient) {
      setError(
        t(
          "PF2E.Platform.Dying.NoConnection",
          "Нет соединения с сервером или актёр не найден.",
        ),
      );
      return;
    }
    const actor = (directories?.actors?.entries || []).find(
      (entry) => entry && entry.id === actorId,
    );
    if (!actor) {
      setError(
        t(
          "PF2E.Platform.Dying.ActorMissing",
          "Умирающий актёр не найден в директории.",
        ),
      );
      return;
    }
    const state = readDyingState(actor.system);
    if (state.dying <= 0 || state.dead) {
      showToast(
        t(
          "PF2E.Platform.Dying.NotDying",
          "Этот актёр больше не умирает — проверка не требуется.",
        ),
        { kind: "info" },
      );
      return;
    }
    const d20 = rollRecoveryD20();
    const applied = systemWithRecoveryCheck(actor.system, d20);
    const result = applied.result;
    const outcomeEntry =
      RECOVERY_OUTCOMES[result.outcomeKey] || RECOVERY_OUTCOMES.failure;
    const outcomeLabel = t(outcomeEntry[0], outcomeEntry[1]);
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
        outcome: outcomeLabel,
        status: statusLabel,
      },
    );
    setError("");
    networkClient
      .updateActor(actor.id, {
        system: applied.system,
        items: Array.isArray(actor?.items) ? actor.items : undefined,
      })
      .then(() =>
        sendMessage({
          text: text,
          visibility: "public",
          card: {
            type: "recovery-check",
            actorId: actor.id,
            name: actor.name || null,
            dc: result.dc,
            d20: result.d20,
            dying: result.previousDying,
            wounded: result.previousWounded,
            doomed: state.doomed,
            outcomeKey: result.outcomeKey,
            newDying: result.newDying,
            newWounded: result.newWounded,
            stabilized: result.stabilized,
            dead: result.dead,
          },
        }),
      )
      .then(() => {
        showToast(text, {
          kind: result.dead ? "error" : "info",
          duration: 5200,
        });
      })
      .catch((recoveryError) => {
        setError(
          (recoveryError && recoveryError.message) ||
            t(
              "PF2E.Platform.Dying.RecoveryFailed",
              "Не удалось выполнить проверку восстановления.",
            ),
        );
      });
  };

  /**
   * Phase 10.4: resolve the actor whose Hero Point pays for a reroll.
   *
   * The author's linked character wins; a user without a message-linked
   * character can still reroll for the character selected in their profile.
   * Ownership is enforced exactly like every other sheet mutation.
   */
  const heroPointRerollContext = (message) => {
    if (!message || message.hidden || message.heroPoint === true) {
      return null;
    }
    if (message.visibility === "blind") {
      // Hero Point rerolls are Fortune effects and cannot be applied to
      // secret checks.
      return null;
    }
    const dice = message.dice;
    if (
      !dice ||
      Number(dice.sides) !== 20 ||
      Number(dice.count) !== 1 ||
      dice.keep === "higher" ||
      dice.hidden
    ) {
      return null;
    }

    const entries = directories?.actors?.entries || [];
    const profile = (users || []).find((user) => user.id === myUserId);
    const candidates = [
      message.author?.characterId || null,
      profile?.characterId || null,
    ].filter((id) => typeof id === "string" && id !== "");

    for (const actorId of candidates) {
      const actor = entries.find((entry) => entry && entry.id === actorId);
      if (!actor || !canEditActor(actor, myUserId, activeRole)) {
        continue;
      }
      // Hero Points are a player-character resource (Player Core).
      if ((actor.actorType || "character") !== "character") {
        continue;
      }
      const points = HeroPointsAndRest.getHeroPoints(actor);
      if (points.value >= 1) {
        return { actor, points };
      }
      return null;
    }
    return null;
  };

  const performHeroPointReroll = (message) => {
    const context = heroPointRerollContext(message);
    if (!context) {
      return;
    }
    const { actor } = context;
    const spend = HeroPointsAndRest.spendHeroPointForReroll(actor);
    if (!spend.ok) {
      showToast(
        t(
          "PF2E.Platform.HeroPoints.NoHeroPoints",
          "Нет Очков Героя для Героического восстановления.",
        ),
        { kind: "info" },
      );
      return;
    }

    const actorSystem =
      actor.system && typeof actor.system === "object" ? actor.system : {};
    const nextSystem = {
      ...actorSystem,
      resources: {
        ...(actorSystem.resources || {}),
        heroPoints: spend.nextHeroPoints,
      },
    };
    const dice = message.dice;
    const prefix = t(
      "PF2E.Platform.HeroPoints.RerollPrefix",
      "[Очко Героя]",
    );
    const originalText = String(message.text || "").trim();
    // Attack and Basic Action rolls carry the normalized request on the
    // server-owned roll data, so the reroll grades the same targets again.
    const rollRequest =
      message.rollData && message.rollData.request
        ? message.rollData.request
        : null;
    const visibility =
      message.visibility === "gm" ? "gm" : message.visibility || "public";

    setError("");
    networkClient
      .updateActor(actor.id, {
        system: nextSystem,
        items: Array.isArray(actor?.items) ? actor.items : undefined,
      })
      .then(() =>
        sendMessage({
          text:
            prefix +
            " /r " +
            dice.formula +
            (originalText ? " " + originalText : ""),
          visibility,
          heroPoint: true,
          ...(rollRequest ? { roll: rollRequest } : {}),
        }),
      )
      .then(() => {
        showToast(
          formatMessage(
            t(
              "PF2E.Platform.HeroPoints.RerollSpent",
              "{name}: Очко Героя потрачено — бросок переброшен.",
            ),
            { name: actor.name || message.author?.name || "" },
          ),
          { kind: "info" },
        );
      })
      .catch((rerollError) => {
        setError(
          (rerollError && rerollError.message) ||
            t(
              "PF2E.Platform.HeroPoints.RerollFailed",
              "Не удалось перебросить за Очко Героя.",
            ),
        );
      });
  };

  const handleDelete = (message) => {
    setContextMenu(null);
    if (!networkClient) {
      return;
    }
    networkClient.deleteChatMessage(message.id);
  };

  const handleMakePrivate = (message) => {
    setContextMenu(null);
    if (!networkClient) {
      return;
    }
    networkClient.setChatVisibility(message.id, "gm");
  };

  const handleTogglePin = (message) => {
    setContextMenu(null);
    setPinnedIds((current) => {
      const next = new Set(current);
      if (next.has(message.id)) {
        next.delete(message.id);
      } else {
        next.add(message.id);
      }
      return next;
    });
  };

  const handleClear = () => {
    setConfirmClear(false);
    if (!networkClient) {
      return;
    }
    networkClient.clearChat();
  };

  const handleContextMenu = (event, message) => {
    event.preventDefault();
    event.stopPropagation();
    setContextMenu({
      x: Math.min(event.clientX, window.innerWidth - 230),
      y: Math.min(event.clientY, window.innerHeight - 130),
      message,
    });
  };

  const visibilityTitle = (visibilityId) => {
    const entry = VISIBILITIES.find((item) => item.id === visibilityId);
    return entry ? t(entry.titleKey, entry.titleFallback) : visibilityId;
  };

  const menu = contextMenu
    ? createPortal(
        <div
          className="context-menu chat-context-menu"
          style={{
            position: "fixed",
            left: contextMenu.x,
            top: contextMenu.y,
          }}
          onClick={(event) => event.stopPropagation()}
          role="menu"
        >
          <button
            type="button"
            className="context-menu__item"
            onClick={() => handleTogglePin(contextMenu.message)}
            role="menuitem"
          >
            <span className="context-menu__icon" aria-hidden="true">
              <UiIcon name="pin" size={14} />
            </span>
            {t("PF2E.Platform.Chat.Unpin", "Unpin message")}
          </button>
          <button
            type="button"
            className="context-menu__item"
            onClick={() => handleMakePrivate(contextMenu.message)}
            role="menuitem"
          >
            <span className="context-menu__icon" aria-hidden="true">
              <UiIcon name="lock" size={14} />
            </span>
            {t("PF2E.Platform.Chat.MakePrivate", "Make private")}
          </button>
          <button
            type="button"
            className="context-menu__item context-menu__item--danger"
            onClick={() => handleDelete(contextMenu.message)}
            role="menuitem"
          >
            <span className="context-menu__icon" aria-hidden="true">
              <UiIcon name="trash" size={14} />
            </span>
            {t("PF2E.Platform.Chat.DeleteMessage", "Delete message")}
          </button>
        </div>,
        document.body,
      )
    : null;

  const clearDialog = confirmClear
    ? createPortal(
        <div className="modal-backdrop" role="presentation">
          <div
            className="modal-window chat-confirm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="chat-clear-title"
          >
            <div className="modal-window__header">
              <h2 className="modal-window__title" id="chat-clear-title">
                <UiIcon name="trash" size={14} /> {t("PF2E.Platform.Chat.ClearTitle", "Clear Chat")}
              </h2>
            </div>
            <div className="modal-window__body">
              <p className="chat-confirm__question">
                {t(
                  "PF2E.Platform.Chat.ClearQuestion",
                  "Are you sure you want to clear the entire chat?",
                )}
              </p>
            </div>
            <div className="modal-window__footer">
              <button
                type="button"
                className="ui-button"
                onClick={() => setConfirmClear(false)}
              >
                {t("PF2E.Platform.Common.No", "No")}
              </button>
              <button
                type="button"
                className="ui-button ui-button--primary"
                onClick={handleClear}
              >
                {t("PF2E.Platform.Common.Yes", "Yes")}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )
    : null;

  return (
    <aside
      className={
        "chat-panel" +
        (embedded ? " chat-panel--embedded" : "") +
        (isCollapsed ? " chat-panel--collapsed" : "")
      }
      aria-label={t("PF2E.Platform.Chat.Title", "Chat")}
    >
      {!isCollapsed ? (
        <>
          <div className="chat-panel__header">
            <span className="chat-panel__title">
              <UiIcon name="chat" size={14} />{" "}
              {t("PF2E.Platform.Chat.Title", "Chat")}
            </span>
            <span
              className="chat-panel__count"
              title={t("PF2E.Platform.Chat.MessagesTitle", "Messages in the log")}
            >
              {messages.length}
            </span>
          </div>

          <div className="chat-panel__log" ref={logRef}>
            {messages.length === 0 ? (
              <div className="chat-panel__empty">
                {t(
                  "PF2E.Platform.Chat.Empty",
                  "No messages yet. Type a message or roll dice from the HUD.",
                )}
              </div>
            ) : (
              messages.map((message) => {
                const author = message.author || {};
                const isPinned = pinnedIds.has(message.id);
                const heroReroll = heroPointRerollContext(message);
                return (
                  <article
                    key={message.id}
                    className={
                      "chat-message" +
                      (isPinned ? " chat-message--pinned" : "") +
                      (message.hidden ? " chat-message--hidden" : "")
                    }
                    onContextMenu={(event) => handleContextMenu(event, message)}
                  >
                    <MessageAvatar author={author} />
                    <div className="chat-message__body">
                      <div className="chat-message__meta">
                        <span
                          className="chat-message__author"
                          style={{ color: author.color || "#f2d59b" }}
                          title={
                            author.characterName
                              ? t("PF2E.Platform.Chat.CharacterPrefix", "Character") +
                                ": " +
                                author.characterName
                              : author.name
                          }
                        >
                          {author.name ||
                            t("PF2E.Platform.Players.RolePlayer", "Player")}
                        </span>
                        <span className="chat-message__time">
                          {formatTime(message.timestamp, language)}
                        </span>
                        {message.visibility &&
                        message.visibility !== "public" ? (
                          <span
                            className="chat-message__visibility"
                            title={visibilityTitle(message.visibility)}
                          >
                            <UiIcon name={VISIBILITY_LABELS[message.visibility]} size={13} />
                          </span>
                        ) : null}
                        {isPinned ? (
                          <span
                            className="chat-message__pin"
                            title={t("PF2E.Platform.Chat.Pinned", "Pinned")}
                          >
                            <UiIcon name="pin" size={13} />
                          </span>
                        ) : null}
                        <button
                          type="button"
                          className="chat-message__delete"
                          title={t(
                            "PF2E.Platform.Chat.DeleteMessage",
                            "Delete message",
                          )}
                          aria-label={t(
                            "PF2E.Platform.Chat.DeleteMessage",
                            "Delete message",
                          )}
                          onClick={() => handleDelete(message)}
                        >
                          <UiIcon name="trash" size={14} />
                        </button>
                      </div>

                      {message.hidden ? (
                        <div
                          className="chat-message__hidden-text"
                          title={t(
                            "PF2E.Platform.Chat.HiddenContent",
                            "Content hidden by the visibility settings",
                          )}
                        >
                          ?{" "}
                          <span>
                            {t(
                              "PF2E.Platform.Chat.HiddenMessage",
                              "Hidden message",
                            )}
                          </span>
                        </div>
                      ) : (
                        <>
                          {message.text ? (
                            <EnrichedText
                              text={message.text}
                              className="chat-message__text"
                            />
                          ) : null}
                          {message.card &&
                          message.card.description &&
                          !String(message.text || "").includes(
                            message.card.description,
                          ) ? (
                            <EnrichedText
                              text={message.card.description}
                              className="chat-message__text chat-message__text--card"
                            />
                          ) : null}
                          <DiceResult dice={message.dice} />
                          {heroReroll ? (
                            <button
                              type="button"
                              className="chat-hero-reroll"
                              title={t(
                                "PF2E.Platform.HeroPoints.RerollTitle",
                                "Потратить 1 Очко Героя и перебросить проверку (Fortune)",
                              )}
                              onClick={() =>
                                performHeroPointReroll(message)
                              }
                            >
                              ✦{" "}
                              {t(
                                "PF2E.Platform.HeroPoints.RerollButton",
                                "Перебросить (Очко Героя)",
                              )}
                              <span className="chat-hero-reroll__count">
                                {heroReroll.points.value}
                              </span>
                            </button>
                          ) : null}
                          <AttackRollCard rollData={message.rollData} t={t} language={language} />
                          <BasicActionResultCard
                            rollData={message.rollData}
                            t={t}
                            language={language}
                          />
                          <DamageActions
                            damage={damageFromMessage(message)}
                            t={t}
                            onApply={applyDamageRoll}
                            onShieldBlock={applyShieldBlock}
                          />
                          <SaveResultCard
                            rollData={message.rollData}
                            t={t}
                            onApplyTarget={applySaveResult}
                            onApplyAll={(rollData) =>
                              applySaveResult(rollData, null)
                            }
                          />
                          <SurfaceHazardCard card={message.card} t={t} />
                          <EndOfTurnCard card={message.card} t={t} />
                          <FastHealingCard card={message.card} t={t} />
                          <EffectExpiredCard card={message.card} t={t} />
                          <BasicActionUsageCard
                            card={message.card}
                            t={t}
                            language={language}
                          />
                          <RecoveryCard
                            card={message.card}
                            t={t}
                            onRoll={performRecoveryCheck}
                          />
                          <RollNotesCard card={message.card} />
                          {message.card &&
                          !(
                            message.rollData &&
                            message.rollData.type === "save"
                          ) ? (
                            <ChatCard
                              card={message.card}
                              t={t}
                              onSave={() => rollCardSave(message.card)}
                              onDamage={() => rollCardDamage(message.card)}
                            />
                          ) : null}
                          {message.image ? (
                            <a
                              className="chat-message__image-link"
                              href={message.image}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <img
                                className="chat-message__image"
                                src={message.image}
                                alt={t(
                                  "PF2E.Platform.Chat.ImageAlt",
                                  "Chat image",
                                )}
                              />
                            </a>
                          ) : null}
                        </>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </div>

          {error ? (
            <div className="chat-panel__error" role="alert">
              {error}
            </div>
          ) : null}

          <div
            className={
              "chat-panel__composer" +
              (dragging ? " chat-panel__composer--dragover" : "")
            }
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
          >
            <textarea
              className="chat-panel__input"
              rows={2}
              value={text}
              placeholder={t(
                "PF2E.Platform.Chat.Placeholder",
                "Message…  /r 1d20  (Shift+Enter for a new line)",
              )}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={handleKeyDown}
            />
            <div className="chat-panel__hint">
              {uploading
                ? t("PF2E.Platform.Chat.Uploading", "Uploading image…")
                : t(
                    "PF2E.Platform.Chat.DropHint",
                    "Drop a PNG or JPEG here to attach an image.",
                  )}
            </div>
          </div>

          <div className="chat-panel__controls">
            <div
              className="chat-panel__visibility"
              role="group"
              aria-label={t(
                "PF2E.Platform.Chat.VisibilityAria",
                "Message visibility",
              )}
            >
              {VISIBILITIES.map((entry) => {
                const label = t(entry.labelKey, entry.labelFallback);
                const title = t(entry.titleKey, entry.titleFallback);
                return (
                  <button
                    key={entry.id}
                    type="button"
                    className={
                      "chat-panel__visibility-button" +
                      (visibility === entry.id
                        ? " chat-panel__visibility-button--active"
                        : "")
                    }
                    title={title}
                    aria-label={label}
                    aria-pressed={visibility === entry.id}
                    data-visibility={entry.id}
                    onClick={() => setVisibility(entry.id)}
                  >
                    <UiIcon name={entry.icon} size={15} />
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="chat-panel__action chat-panel__action--clear"
              title={
                activeRole === "gm"
                  ? t("PF2E.Platform.Chat.Clear", "Clear chat")
                  : t(
                      "PF2E.Platform.Chat.ClearGmOnly",
                      "Clear the entire chat (GM only)",
                    )
              }
              aria-label={t("PF2E.Platform.Chat.Clear", "Clear chat")}
              onClick={() => setConfirmClear(true)}
            >
              <UiIcon name="trash" size={14} />
            </button>

            <button
              type="button"
              className="chat-panel__action chat-panel__action--send"
              title={t(
                "PF2E.Platform.Chat.SendTitle",
                "Send message (Enter)",
              )}
              aria-label={t("PF2E.Platform.Chat.Send", "Send message")}
              onClick={handleSubmit}
              disabled={text.trim() === ""}
            >
              ➤
            </button>
          </div>
        </>
      ) : null}

      {!embedded ? (
        <button
          type="button"
          className="chat-panel__toggle"
          title={
            collapsed
              ? t("PF2E.Platform.Chat.Expand", "Expand chat")
              : t("PF2E.Platform.Chat.Collapse", "Collapse chat")
          }
          aria-label={
            collapsed
              ? t("PF2E.Platform.Chat.Expand", "Expand chat")
              : t("PF2E.Platform.Chat.Collapse", "Collapse chat")
          }
          onClick={() => setCollapsed((current) => !current)}
        >
          <span aria-hidden="true">{collapsed ? "▲" : "▼"}</span>
          {collapsed ? (
            <span className="chat-panel__toggle-label">
              {t("PF2E.Platform.Chat.Title", "Chat")}
            </span>
          ) : null}
        </button>
      ) : null}

      {menu}
      {clearDialog}
    </aside>
  );
}
