import { useMemo, useState } from "react";
import { createPortal } from "react-dom";

import {
  formatMessage,
  t as translate,
  useTranslation,
} from "../../i18n.js";
import {
  SPELL_RANKS,
  iwrLabel,
  signed,
  spellcastingEntryDisplayName,
} from "./character-data.js";
import { setPreparedSpellDragData } from "./spell-drag.js";
import { handleIconError, resolveIconPath } from "../../icon-resolver.js";
import UiIcon from "../../icons/UiIcon.jsx";
import useWindowShade from "../useWindowShade.js";

function spellRankValue(spell) {
  const raw = spell && spell.rank !== undefined ? spell.rank : spell && spell.level;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.max(0, Math.min(10, Math.trunc(value))) : 1;
}

export function spellRankLabel(rank) {
  if (rank === 0 || rank === "cantrip") {
    return translate("PF2E.Platform.Sheet.SpellRankCantrip", "Cantrip");
  }
  const entry = SPELL_RANKS.find((value) => value.value === String(rank));
  return (
    (entry && translate(entry.labelKey, entry.label)) ||
    formatMessage(
      translate("PF2E.Platform.Sheet.SpellRankDynamic", "Rank {rank}"),
      { rank },
    )
  );
}

function plainDescription(value) {
  return String(value || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function groupSpells(spells) {
  const map = new Map();
  for (const spell of Array.isArray(spells) ? spells : []) {
    const rank = spellRankValue(spell);
    if (!map.has(rank)) {
      map.set(rank, []);
    }
    map.get(rank).push(spell);
  }
  return [...map.entries()].sort((a, b) => a[0] - b[0]);
}

/**
 * Step 5.9: a Foundry-style preparation book window.
 *
 * Unlike a modal dialog it has no full-screen backdrop: the character sheet
 * stays interactive behind it, so the player can drag a spell straight from the
 * book onto an empty rank slot. The window itself is the only pointer target.
 */
export default function SpellPreparationModal({
  entry,
  spells = [],
  maxRank = 10,
  level = 1,
  editable = false,
  onClose,
}) {
  const { shaded, toggleShade, headerDoubleClickProps, headerDragProps } = useWindowShade();
  const { t, language } = useTranslation();
  const [expandedId, setExpandedId] = useState("");
  const groups = useMemo(() => groupSpells(spells), [spells]);
  const entryName =
    spellcastingEntryDisplayName(entry, language) ||
    t("PF2E.Platform.Sheet.SpellbookName", "Spellcasting Set");

  return createPortal(
    <section
      className={"pf2e-prep-window" + (shaded ? " is-window-shaded window--shaded" : "")}
      role="dialog"
      aria-label={formatMessage(
        t("PF2E.Platform.Sheet.PreparationBookAria", "Preparation book: {name}"),
        { name: entryName },
      )}
    >
      <header className="pf2e-prep-window__header" {...headerDragProps} {...headerDoubleClickProps}>
        <span className="pf2e-prep-window__icon" aria-hidden="true">
          <UiIcon name="book" size={15} />
        </span>
        <div className="pf2e-prep-window__title">
          <h2>{t("PF2E.Platform.Sheet.PreparationBook", "Preparation Book")}</h2>
          <span>{entryName}</span>
        </div>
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
          title={t(
            "PF2E.Platform.Sheet.ClosePreparationBook",
            "Close preparation book",
          )}
          aria-label={t(
            "PF2E.Platform.Sheet.ClosePreparationBook",
            "Close preparation book",
          )}
          onClick={onClose}
        >
          ×
        </button>
      </header>

      <p className="pf2e-prep-window__hint">
        {editable
          ? t(
              "PF2E.Platform.Sheet.PreparationHintEditable",
              "Drag a spell into an empty slot of the matching rank on the character sheet.",
            )
          : t(
              "PF2E.Platform.Sheet.PreparationHintReadOnly",
              "View only: editing is unavailable.",
            )}{" "}
        {formatMessage(
          t(
            "PF2E.Platform.Sheet.PreparationMaxRank",
            "Maximum rank for level {level}: {maxRank}.",
          ),
          { level, maxRank },
        )}
      </p>

      <div className="pf2e-prep-window__body">
        {groups.length === 0 ? (
          <p className="pf2e-empty pf2e-empty--small">
            {t(
              "PF2E.Platform.Sheet.PreparationEmpty",
              "No spells have been added to this set yet. Drag a spell from the compendium onto the set.",
            )}
          </p>
        ) : (
          groups.map(([rank, rankSpells]) => (
            <section className="pf2e-prep-rank" key={rank}>
              <header className="pf2e-prep-rank__header">
                <span>{spellRankLabel(rank)}</span>
                <span className="pf2e-prep-rank__count">
                  {formatMessage(
                    t("PF2E.Platform.Sheet.SpellCount", "{count} entries"),
                    { count: rankSpells.length },
                  )}
                </span>
              </header>
              <ol className="pf2e-prep-list">
                {rankSpells.map((spell) => {
                  const expanded = expandedId === spell.id;
                  const attack =
                    spell.spellAttack !== null && spell.spellAttack !== undefined
                      ? spell.spellAttack
                      : null;
                  return (
                    <li
                      className={
                        "pf2e-prep-spell" +
                        (editable ? " pf2e-prep-spell--draggable" : "")
                      }
                      key={spell.id}
                      draggable={editable}
                      onDragStart={
                        editable
                          ? (event) =>
                              setPreparedSpellDragData(event, {
                                spellId: spell.id,
                                entryId: entry?.id || "",
                                rank,
                                name: spell.name,
                              })
                          : undefined
                      }
                    >
                      <span className="pf2e-prep-spell__img" aria-hidden="true">
                        {spell.img ? (
                          <img
                            src={resolveIconPath(spell.img, {
                              type: "spell",
                              traits: spell.traits,
                            })}
                            alt=""
                            loading="lazy"
                            onError={handleIconError}
                          />
                        ) : (
                          "✦"
                        )}
                      </span>
                      <button
                        type="button"
                        className="pf2e-prep-spell__name"
                        title={t(
                          "PF2E.Platform.Sheet.ShowDescription",
                          "Show or hide the description",
                        )}
                        aria-expanded={expanded}
                        onClick={() =>
                          setExpandedId((current) =>
                            current === spell.id ? "" : spell.id,
                          )
                        }
                      >
                        {spell.name}
                      </button>
                      <span className="pf2e-prep-spell__meta">
                        {spell.damageType
                          ? iwrLabel(spell.damageType, language)
                          : attack !== null
                            ? formatMessage(
                                t(
                                  "PF2E.Platform.Sheet.SpellAttackLower",
                                  "attack {value}",
                                ),
                                { value: signed(attack) },
                              )
                            : formatMessage(
                                t(
                                  "PF2E.Platform.Sheet.RankLower",
                                  "rank {rank}",
                                ),
                                { rank },
                              )}
                      </span>
                      <span className="pf2e-prep-spell__grip" aria-hidden="true">
                        ⠿
                      </span>
                      {expanded ? (
                        <p className="pf2e-prep-spell__description">
                          {plainDescription(spell.description) ||
                            t(
                              "PF2E.Platform.Sheet.NoDescription",
                              "No description.",
                            )}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            </section>
          ))
        )}
      </div>
    </section>,
    document.body,
  );
}
