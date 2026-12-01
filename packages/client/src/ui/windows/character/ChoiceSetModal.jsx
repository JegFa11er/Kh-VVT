import { useState } from "react";

import { formatMessage, useTranslation } from "../../i18n.js";
import { ModalShell } from "./CharacterModals.jsx";

/**
 * Phase 9.3 — ChoiceSet rule-element prompt.
 *
 * A `ChoiceSet` on a feat / class / ancestry / heritage stores the player's
 * answer in `flags.pf2e.rulesSelections[flag]`. The modal is opened by the
 * character sheet immediately after the source document is added; the chosen
 * value is then written to both the actor flags and (when available) the item
 * flags, and the optional `rollOption` becomes an active RollOption.
 */
export default function ChoiceSetModal({ choiceSet, onSelect, onCancel }) {
  const { t } = useTranslation();
  const choices = Array.isArray(choiceSet?.choices) ? choiceSet.choices : [];
  const [selected, setSelected] = useState(
    choices.length > 0 ? String(choices[0].value) : "",
  );

  if (!choiceSet) {
    return null;
  }

  const title = t("PF2E.Platform.ChoiceSet.Title", "Choose an Option");
  const defaultPrompt = t(
    "PF2E.Platform.ChoiceSet.DefaultPrompt",
    "Choose an option.",
  );
  const rawPrompt = choiceSet.prompt || defaultPrompt;
  const prompt = String(rawPrompt).startsWith("PF2E.")
    ? t(rawPrompt, defaultPrompt)
    : rawPrompt;

  return (
    <ModalShell
      title={title}
      icon="⚖️"
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="ui-button" onClick={onCancel}>
            {t("PF2E.Platform.ChoiceSet.Cancel", "Cancel")}
          </button>
          <button
            type="button"
            className="ui-button ui-button--primary"
            disabled={selected === ""}
            onClick={() => onSelect(selected)}
          >
            {t("PF2E.Platform.ChoiceSet.Select", "Select")}
          </button>
        </>
      }
    >
      <div className="pf2e-choice-set">
        <p className="pf2e-choice-set__prompt">{prompt}</p>
        <p className="pf2e-choice-set__hint">
          {formatMessage(
            t(
              "PF2E.Platform.ChoiceSet.Hint",
              "The choice is saved in the character's rules selections.",
            ),
            { flag: choiceSet.flag || "" },
          )}
        </p>
        <div
          className="pf2e-choice-set__list"
          role="radiogroup"
          aria-label={prompt}
        >
          {choices.map((choice) => {
            const value = String(choice.value);
            const active = selected === value;
            const rawLabel = String(choice.label || value);
            const label = rawLabel.startsWith("PF2E.")
              ? t(rawLabel, value)
              : rawLabel;
            return (
              <label
                key={value}
                className={
                  "pf2e-choice-set__option" + (active ? " is-selected" : "")
                }
              >
                <input
                  type="radio"
                  name={"choice-" + (choiceSet.flag || "choice")}
                  value={value}
                  checked={active}
                  onChange={() => setSelected(value)}
                />
                <span className="pf2e-choice-set__label">{label}</span>
              </label>
            );
          })}
        </div>
      </div>
    </ModalShell>
  );
}
