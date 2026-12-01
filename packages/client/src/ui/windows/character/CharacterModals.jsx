import { useMemo, useState } from "react";
import { createPortal } from "react-dom";

import { formatMessage, useTranslation } from "../../i18n.js";
import UiIcon from "../../icons/UiIcon.jsx";
import {
  ABILITIES,
  ACTION_COSTS,
  CARRIED_STATUSES,
  FEAT_SECTIONS,
  IWR_TYPE_LISTS,
  LANGUAGE_OPTIONS,
  LANGUAGE_SLUGS,
  normalizeLanguageValue,
  RANKS,
  SPEED_TYPES,
  SPELL_RANKS,
  SPELLCASTING_MODES,
  SPELLCASTING_TRADITIONS,
  SPELLCASTING_TYPES,
  TRADITIONS,
  iwrLabel,
  languageLabel,
  nextEntryId,
  signed,
} from "./character-data.js";

export function ModalShell({ title, icon, onClose, children, footer, wide = false, shaded = false, headerProps = {}, className = "" }) {
  const { t } = useTranslation();
  return createPortal(
    <div
      className="modal-backdrop pf2e-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <section
        className={"modal-window pf2e-modal" + (wide ? " pf2e-modal--wide" : "") + (shaded ? " is-window-shaded window--shaded" : "") + (className ? " " + className : "")}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header className="modal-window__header" {...headerProps}>
          <h2 className="modal-window__title">
            {icon ? <UiIcon name={icon} size={15} /> : null} {title}
          </h2>
          <button
            type="button"
            className="ui-window__close"
            onClick={onClose}
            title={t("PF2E.Platform.Sheet.CloseDialog", "Close")}
            aria-label={t("PF2E.Platform.Sheet.CloseDialog", "Close")}
          >
            ×
          </button>
        </header>
        <div className="modal-window__body pf2e-modal__body">{children}</div>
        {footer ? <footer className="modal-window__footer">{footer}</footer> : null}
      </section>
    </div>,
    document.body,
  );
}

const IWR_CATEGORY_META = {
  immunities: {
    title: "Иммунитеты",
    titleKey: "PF2E.Platform.Sheet.Immunities",
    icon: "🛡️",
  },
  weaknesses: {
    title: "Слабости",
    titleKey: "PF2E.Platform.Sheet.Weaknesses",
    icon: "💔",
  },
  resistances: {
    title: "Сопротивления",
    titleKey: "PF2E.Platform.Sheet.Resistances",
    icon: "🧱",
  },
};

/** `templates/actors/iwr-editor.hbs` ported to React. */
export function IwrEditorModal({ category, entries, onSave, onClose }) {
  const { t, language } = useTranslation();
  const meta = IWR_CATEGORY_META[category] || IWR_CATEGORY_META.immunities;
  const options = IWR_TYPE_LISTS[category] || [];
  const [rows, setRows] = useState(() =>
    (Array.isArray(entries) ? entries : []).map((entry) => ({
      type: entry.type || "",
      value: Number.isFinite(Number(entry.value)) ? Number(entry.value) : 1,
      exceptions: typeof entry.exceptions === "string" ? entry.exceptions : "",
      doubleVs: typeof entry.doubleVs === "string" ? entry.doubleVs : "",
    })),
  );
  const [draft, setDraft] = useState({ type: "", value: 1, exceptions: "", doubleVs: "" });

  const isImmunity = category === "immunities";
  const isResistance = category === "resistances";

  const addDraft = () => {
    if (!draft.type) {
      return;
    }
    setRows((current) => [
      ...current,
      {
        type: draft.type,
        value: isImmunity ? undefined : Math.max(1, Number(draft.value) || 1),
        exceptions: draft.exceptions,
        doubleVs: isResistance ? draft.doubleVs : undefined,
      },
    ]);
    setDraft({ type: "", value: 1, exceptions: "", doubleVs: "" });
  };

  const updateRow = (index, patch) => {
    setRows((current) =>
      current.map((row, rowIndex) =>
        rowIndex === index ? { ...row, ...patch } : row,
      ),
    );
  };

  const removeRow = (index) => {
    setRows((current) => current.filter((_, rowIndex) => rowIndex !== index));
  };

  const commit = () => {
    onSave(
      rows
        .filter((row) => row.type)
        .map((row) => ({
          type: row.type,
          ...(isImmunity ? {} : { value: Math.max(1, Number(row.value) || 1) }),
          ...(row.exceptions ? { exceptions: row.exceptions } : {}),
          ...(isResistance && row.doubleVs ? { doubleVs: row.doubleVs } : {}),
        })),
    );
    onClose();
  };

  return (
    <ModalShell
      title={t(meta.titleKey, meta.title)}
      icon={meta.icon}
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="ui-button" onClick={onClose}>
            {t("PF2E.Platform.Sheet.Cancel", "Cancel")}
          </button>
          <button type="button" className="ui-button ui-button--primary" onClick={commit}>
            {t("PF2E.Platform.Sheet.Save", "Save")}
          </button>
        </>
      }
    >
      <div className="pf2e-iwr-editor">
        <div className="pf2e-iwr-editor__new">
          <label className="pf2e-field">
            <span>{t("PF2E.Platform.Sheet.FieldType", "Type")}</span>
            <select
              className="ui-input"
              value={draft.type}
              onChange={(event) =>
                setDraft((current) => ({ ...current, type: event.target.value }))
              }
            >
              <option value="">
                {t("PF2E.Platform.Sheet.SelectType", "— choose a type —")}
              </option>
              {options.map((option) => (
                <option key={option.value} value={option.value}>
                  {iwrLabel(option.value, language)}
                </option>
              ))}
            </select>
          </label>
          {!isImmunity ? (
            <label className="pf2e-field pf2e-field--narrow">
              <span>{t("PF2E.Platform.Sheet.Value", "Value")}</span>
              <input
                className="ui-input"
                type="number"
                min="1"
                value={draft.value}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    value: event.target.value,
                  }))
                }
              />
            </label>
          ) : null}
          <label className="pf2e-field">
            <span>{t("PF2E.Platform.Sheet.Exceptions", "Exceptions")}</span>
            <input
              className="ui-input"
              value={draft.exceptions}
              placeholder={t(
                "PF2E.Platform.Sheet.ExceptionsPlaceholder",
                "e.g. cold-iron",
              )}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  exceptions: event.target.value,
                }))
              }
            />
          </label>
          {isResistance ? (
            <label className="pf2e-field">
              <span>{t("PF2E.Platform.Sheet.DoubleVs", "Double against")}</span>
              <input
                className="ui-input"
                value={draft.doubleVs}
                placeholder={t(
                  "PF2E.Platform.Sheet.DoubleVsPlaceholder",
                  "e.g. fire",
                )}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    doubleVs: event.target.value,
                  }))
                }
              />
            </label>
          ) : null}
          <button
            type="button"
            className="ui-button ui-button--primary pf2e-iwr-editor__add"
            onClick={addDraft}
            disabled={!draft.type}
          >
            {t("PF2E.Platform.Sheet.Add", "+ Add")}
          </button>
        </div>

        {rows.length > 0 ? (
          <div className="pf2e-iwr-editor__entries">
            {rows.map((row, index) => (
              <div className="pf2e-iwr-editor__entry" key={index}>
                <label className="pf2e-field">
                  <span>{t("PF2E.Platform.Sheet.FieldType", "Type")}</span>
                  <select
                    className="ui-input"
                    value={row.type}
                    onChange={(event) => updateRow(index, { type: event.target.value })}
                  >
                    {options.map((option) => (
                      <option key={option.value} value={option.value}>
                        {iwrLabel(option.value, language)}
                      </option>
                    ))}
                  </select>
                </label>
                {!isImmunity ? (
                  <label className="pf2e-field pf2e-field--narrow">
                    <span>{t("PF2E.Platform.Sheet.Value", "Value")}</span>
                    <input
                      className="ui-input"
                      type="number"
                      min="1"
                      value={row.value}
                      onChange={(event) =>
                        updateRow(index, { value: event.target.value })
                      }
                    />
                  </label>
                ) : null}
                <label className="pf2e-field">
                  <span>{t("PF2E.Platform.Sheet.Exceptions", "Exceptions")}</span>
                  <input
                    className="ui-input"
                    value={row.exceptions || ""}
                    placeholder={`${iwrLabel(row.type, language)}…`}
                    onChange={(event) =>
                      updateRow(index, { exceptions: event.target.value })
                    }
                  />
                </label>
                {isResistance ? (
                  <label className="pf2e-field">
                    <span>{t("PF2E.Platform.Sheet.DoubleVs", "Double against")}</span>
                    <input
                      className="ui-input"
                      value={row.doubleVs || ""}
                      onChange={(event) =>
                        updateRow(index, { doubleVs: event.target.value })
                      }
                    />
                  </label>
                ) : null}
                <button
                  type="button"
                  className="pf2e-icon-button pf2e-icon-button--danger"
                  title={t("PF2E.Platform.Sheet.Delete", "Delete")}
                  aria-label={t("PF2E.Platform.Sheet.Delete", "Delete")}
                  onClick={() => removeRow(index)}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="pf2e-empty">
            {t("PF2E.Platform.Sheet.NoEntries", "No entries yet.")}
          </p>
        )}
      </div>
    </ModalShell>
  );
}

/**
 * `src/module/system/tag-selector/languages.ts` ported to React.
 *
 * The reference selector renders one checkbox per entry of
 * `CONFIG.PF2E.languages` (119 PF2e languages, grouped by rarity). Selected
 * languages are listed first so a long roster stays usable.
 */
export function LanguagesEditorModal({ languages, details, onSave, onClose }) {
  const { t, language } = useTranslation();
  const [values, setValues] = useState(() => {
    const seen = new Set();
    for (const value of Array.isArray(languages) ? languages : []) {
      const slug = normalizeLanguageValue(value);
      if (slug !== "") {
        seen.add(slug);
      }
    }
    return LANGUAGE_SLUGS.filter((slug) => seen.has(slug)).concat(
      [...seen].filter((slug) => !LANGUAGE_SLUGS.includes(slug)),
    );
  });
  const [search, setSearch] = useState("");
  const [notes, setNotes] = useState(typeof details === "string" ? details : "");

  const selected = useMemo(() => new Set(values), [values]);
  const options = useMemo(() => {
    const query = search.trim().toLowerCase();
    const localized = LANGUAGE_OPTIONS.map((entry) => ({
      ...entry,
      displayLabel: languageLabel(entry.value, language),
    }));
    const matches = query === ""
      ? localized
      : localized.filter(
          (entry) =>
            entry.displayLabel.toLowerCase().includes(query) ||
            entry.value.includes(query),
        );
    return [...matches].sort((a, b) => {
      const selectedA = selected.has(a.value) ? 0 : 1;
      const selectedB = selected.has(b.value) ? 0 : 1;
      return (
        selectedA - selectedB ||
        a.displayLabel.localeCompare(b.displayLabel, language === "en" ? "en" : "ru")
      );
    });
  }, [search, selected, language]);

  const toggleLanguage = (slug) => {
    setValues((current) =>
      current.includes(slug)
        ? current.filter((entry) => entry !== slug)
        : [...current, slug],
    );
  };

  return (
    <ModalShell
      title={t("PF2E.Platform.Sheet.Languages", "Languages")}
      icon="chat"
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="ui-button" onClick={onClose}>
            {t("PF2E.Platform.Sheet.Cancel", "Cancel")}
          </button>
          <button
            type="button"
            className="ui-button ui-button--primary"
            onClick={() => {
              onSave({
                value: LANGUAGE_SLUGS.filter((slug) => selected.has(slug)).concat(
                  values.filter((slug) => !LANGUAGE_SLUGS.includes(slug)),
                ),
                details: notes,
              });
              onClose();
            }}
          >
            {t("PF2E.Platform.Sheet.Save", "Save")}
          </button>
        </>
      }
    >
      <div className="pf2e-language-editor">
        <div className="pf2e-row">
          <input
            className="ui-input"
            value={search}
            placeholder={t(
              "PF2E.Platform.Sheet.SearchLanguage",
              "Search languages…",
            )}
            aria-label={t(
              "PF2E.Platform.Sheet.SearchLanguageAria",
              "Search languages",
            )}
            onChange={(event) => setSearch(event.target.value)}
          />
          <span className="pf2e-muted">
            {formatMessage(
              t(
                "PF2E.Platform.Sheet.LanguageSelectedCount",
                "Selected: {count} / {total}",
              ),
              { count: values.length, total: LANGUAGE_OPTIONS.length },
            )}
          </span>
        </div>

        <ul
          className="pf2e-language-grid"
          aria-label={t(
            "PF2E.Platform.Sheet.AvailableLanguages",
            "Available languages",
          )}
        >
          {options.map((option) => (
            <li key={option.value}>
              <label
                className={
                  "pf2e-language-option" +
                  (selected.has(option.value) ? " pf2e-language-option--selected" : "")
                }
              >
                <input
                  type="checkbox"
                  checked={selected.has(option.value)}
                  onChange={() => toggleLanguage(option.value)}
                />
                <span>{option.displayLabel || option.label}</span>
                <span
                  className={
                    "pf2e-language-option__rarity pf2e-language-option__rarity--" +
                    option.rarity
                  }
                >
                  {option.rarity === "common"
                    ? t("PF2E.Platform.Sheet.RarityCommon", "common")
                    : option.rarity === "uncommon"
                      ? t(
                          "PF2E.Platform.Sheet.RarityUncommon",
                          "uncommon",
                        )
                      : option.rarity === "rare"
                        ? t("PF2E.Platform.Sheet.RarityRare", "rare")
                        : t("PF2E.Platform.Sheet.RaritySecret", "secret")}
                </span>
              </label>
            </li>
          ))}
        </ul>

        <label className="pf2e-field">
          <span>
            {t(
              "PF2E.Platform.Sheet.AdditionalDetails",
              "Additional details",
            )}
          </span>
          <textarea
            className="ui-input"
            rows={3}
            value={notes}
            placeholder={t(
              "PF2E.Platform.Sheet.LanguagesPlaceholder",
              "Languages granted by the background, class feats…",
            )}
            onChange={(event) => setNotes(event.target.value)}
          />
        </label>
      </div>
    </ModalShell>
  );
}

export function SpeedsEditorModal({ speeds, onSave, onClose }) {
  const { t } = useTranslation();
  const [values, setValues] = useState(() =>
    Object.fromEntries(
      SPEED_TYPES.map((type) => [
        type.key,
        Number.isFinite(Number(speeds?.[type.key]?.value))
          ? Number(speeds[type.key].value)
          : type.key === "land"
            ? 25
            : 0,
      ]),
    ),
  );

  return (
    <ModalShell
      title={t("PF2E.Platform.Sheet.Speeds", "Speeds")}
      icon="arrow"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="ui-button" onClick={onClose}>
            {t("PF2E.Platform.Sheet.Cancel", "Cancel")}
          </button>
          <button
            type="button"
            className="ui-button ui-button--primary"
            onClick={() => {
              onSave(
                Object.fromEntries(
                  SPEED_TYPES.map((type) => [
                    type.key,
                    { value: Math.max(0, Number(values[type.key]) || 0) },
                  ]),
                ),
              );
              onClose();
            }}
          >
            {t("PF2E.Platform.Sheet.Save", "Save")}
          </button>
        </>
      }
    >
      <div className="pf2e-speed-editor">
        {SPEED_TYPES.map((type) => (
          <label className="pf2e-field" key={type.key}>
            <span>
              {t(type.labelKey, type.label)},{" "}
              {t("PF2E.Platform.Sheet.Feet", "ft.")}
            </span>
            <input
              className="ui-input"
              type="number"
              min="0"
              step="5"
              value={values[type.key]}
              onChange={(event) =>
                setValues((current) => ({
                  ...current,
                  [type.key]: event.target.value,
                }))
              }
            />
          </label>
        ))}
      </div>
    </ModalShell>
  );
}

export function AttributesEditorModal({ abilities, onSave, onClose }) {
  const { t } = useTranslation();
  const [values, setValues] = useState(() =>
    Object.fromEntries(
      ABILITIES.map((ability) => {
        const entry = abilities?.[ability.key] || {};
        const mod = Number(entry.mod);
        return [ability.key, Number.isFinite(mod) ? Math.trunc(mod) : 0];
      }),
    ),
  );

  return (
    <ModalShell
      title={t("PF2E.Platform.Sheet.CharacterAttributes", "Character Attributes")}
      icon="activity"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="ui-button" onClick={onClose}>
            {t("PF2E.Platform.Sheet.Cancel", "Cancel")}
          </button>
          <button
            type="button"
            className="ui-button ui-button--primary"
            onClick={() => {
              onSave(
                Object.fromEntries(
                  ABILITIES.map((ability) => [
                    ability.key,
                    { mod: Math.trunc(Number(values[ability.key]) || 0) },
                  ]),
                ),
              );
              onClose();
            }}
          >
            {t("PF2E.Platform.Sheet.Save", "Save")}
          </button>
        </>
      }
    >
      <div className="pf2e-attribute-editor">
        {ABILITIES.map((ability) => (
          <label className="pf2e-field pf2e-attribute-editor__row" key={ability.key}>
            <span>
              {t(ability.abbrKey, ability.abbr)} ·{" "}
              {t(ability.labelKey, ability.label)}
            </span>
            <span className="pf2e-attribute-editor__controls">
              <input
                className="ui-input"
                type="number"
                min="-5"
                max="15"
                value={values[ability.key]}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    [ability.key]: event.target.value,
                  }))
                }
              />
              <em
                title={t(
                  "PF2E.Platform.Sheet.PureModifierTitle",
                  "Raw ability modifier (PF2e Remastered)",
                )}
              >
                {t("PF2E.Platform.Sheet.ModShort", "mod.")}{" "}
                {signed(values[ability.key])}
              </em>
            </span>
          </label>
        ))}
      </div>
    </ModalShell>
  );
}

/** Foundry-style spellcasting entry setup ("Add spellcasting"). */
export function SpellcastingSetupModal({ onSave, onClose }) {
  const { t } = useTranslation();
  const [values, setValues] = useState({
    name: "",
    prepared: "prepared",
    mode: "attack",
    tradition: "arcane",
    ability: "int",
  });

  const typeEntry = SPELLCASTING_TYPES.find(
    (entry) => entry.value === values.prepared,
  );
  const traditionEntry = SPELLCASTING_TRADITIONS.find(
    (entry) => entry.value === values.tradition,
  );
  const derivedName =
    values.name.trim() !== ""
      ? values.name.trim()
      : (typeEntry ? t(typeEntry.labelKey, typeEntry.label) : t(
          "PF2E.Platform.Library.Category.Spells",
          "Spells",
        )) +
        " · " +
        (traditionEntry
          ? t(traditionEntry.labelKey, traditionEntry.label)
          : values.tradition);

  return (
    <ModalShell
      title={t(
        "PF2E.Platform.Sheet.NewSpellcastingSet",
        "New Spellcasting Set",
      )}
      icon="sparkles"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="ui-button" onClick={onClose}>
            {t("PF2E.Platform.Sheet.Cancel", "Cancel")}
          </button>
          <button
            type="button"
            className="ui-button ui-button--primary"
            onClick={() => {
              onSave({
                id: nextEntryId("spellcastingEntry"),
                name: derivedName,
                type: "spellcastingEntry",
                img: null,
                system: {
                  prepared: values.prepared,
                  // Step 6.3.1: Focus sets carry `mode: "focus"` so the sheet
                  // and Foundry imports agree that ranks/slots do not apply.
                  mode: values.prepared === "focus" ? "focus" : values.mode,
                  tradition: values.tradition,
                  ability: values.ability,
                  proficiency: { value: 1 },
                  slots: [],
                },
              });
              onClose();
            }}
          >
            {t("PF2E.Platform.Sheet.Create", "Create")}
          </button>
        </>
      }
    >
      <form
        className="pf2e-entry-editor"
        onSubmit={(event) => event.preventDefault()}
      >
        <label className="pf2e-field">
          <span>{t("PF2E.Platform.Sheet.NameOptional", "Name (optional)")}</span>
          <input
            className="ui-input"
            value={values.name}
            placeholder={derivedName}
            onChange={(event) =>
              setValues((current) => ({ ...current, name: event.target.value }))
            }
          />
        </label>
        <label className="pf2e-field">
          <span>{t("PF2E.Platform.Sheet.FieldType", "Type")}</span>
          <select
            className="ui-input"
            value={values.prepared}
            onChange={(event) =>
              setValues((current) => ({ ...current, prepared: event.target.value }))
            }
          >
            {SPELLCASTING_TYPES.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {t(entry.labelKey, entry.label)}
              </option>
            ))}
          </select>
        </label>
        <label className="pf2e-field">
          <span>
            {t("PF2E.Platform.Sheet.SpellcastingProfMode", "Proficiency")}
          </span>
          <select
            className="ui-input"
            value={values.mode}
            disabled={values.prepared === "focus"}
            title={
              values.prepared === "focus"
                ? t(
                    "PF2E.Platform.Sheet.FocusSetModeHint",
                    "A focus set uses the shared focus pool instead of attack/DC proficiency",
                  )
                : undefined
            }
            onChange={(event) =>
              setValues((current) => ({ ...current, mode: event.target.value }))
            }
          >
            {SPELLCASTING_MODES.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {t(entry.labelKey, entry.label)}
              </option>
            ))}
          </select>
        </label>
        <label className="pf2e-field">
          <span>
            {t("PF2E.Platform.Sheet.MagicTradition", "Magical Tradition")}
          </span>
          <select
            className="ui-input"
            value={values.tradition}
            onChange={(event) =>
              setValues((current) => ({ ...current, tradition: event.target.value }))
            }
          >
            {SPELLCASTING_TRADITIONS.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {t(entry.labelKey, entry.label)}
              </option>
            ))}
          </select>
        </label>
        <label className="pf2e-field">
          <span>{t("PF2E.Platform.Sheet.KeyAbility", "Key Ability")}</span>
          <select
            className="ui-input"
            value={values.ability}
            onChange={(event) =>
              setValues((current) => ({ ...current, ability: event.target.value }))
            }
          >
            {ABILITIES.map((ability) => (
              <option key={ability.key} value={ability.key}>
                {t(ability.labelKey, ability.label)}
              </option>
            ))}
          </select>
        </label>
      </form>
    </ModalShell>
  );
}

const DEFAULT_FIELDS = {
  item: [
    {
      key: "name",
      label: "Название",
      labelKey: "PF2E.Platform.Sheet.FieldName",
      type: "text",
      required: true,
    },
    {
      key: "type",
      label: "Тип",
      labelKey: "PF2E.Platform.Sheet.FieldType",
      type: "select",
      options: [
        {
          value: "weapon",
          label: "Оружие",
          labelKey: "PF2E.Platform.Sheet.ItemTypeWeapon",
        },
        {
          value: "armor",
          label: "Броня",
          labelKey: "PF2E.Platform.Sheet.ItemTypeArmor",
        },
        {
          value: "equipment",
          label: "Снаряжение",
          labelKey: "PF2E.Platform.Sheet.ItemTypeEquipment",
        },
        {
          value: "consumable",
          label: "Расходник",
          labelKey: "PF2E.Platform.Sheet.ItemTypeConsumable",
        },
        {
          value: "treasure",
          label: "Сокровище",
          labelKey: "PF2E.Platform.Sheet.ItemTypeTreasure",
        },
        {
          value: "misc",
          label: "Прочее",
          labelKey: "PF2E.Platform.Sheet.ItemTypeMisc",
        },
      ],
    },
    {
      key: "carried",
      label: "Ношение",
      labelKey: "PF2E.Platform.Sheet.FieldCarried",
      type: "select",
      options: CARRIED_STATUSES,
      defaultValue: "stowed",
    },
    {
      key: "quantity",
      label: "Количество",
      labelKey: "PF2E.Platform.Sheet.FieldQuantity",
      type: "number",
      min: 0,
      defaultValue: 1,
    },
    {
      key: "bulk",
      label: "Масса (L / число)",
      labelKey: "PF2E.Platform.Sheet.FieldBulk",
      type: "text",
      defaultValue: "1",
    },
    {
      key: "category",
      label: "Категория брони",
      labelKey: "PF2E.Platform.Sheet.FieldArmorCategory",
      type: "select",
      options: [
        { value: "", label: "—" },
        {
          value: "unarmored",
          label: "Без брони",
          labelKey: "PF2E.Platform.Sheet.ArmorUnarmoredShort",
        },
        {
          value: "light",
          label: "Лёгкая",
          labelKey: "PF2E.Platform.Sheet.ArmorLightShort",
        },
        {
          value: "medium",
          label: "Средняя",
          labelKey: "PF2E.Platform.Sheet.ArmorMediumShort",
        },
        {
          value: "heavy",
          label: "Тяжёлая",
          labelKey: "PF2E.Platform.Sheet.ArmorHeavyShort",
        },
      ],
      defaultValue: "",
    },
    {
      key: "acBonus",
      label: "Бонус КБ брони",
      labelKey: "PF2E.Platform.Sheet.FieldAcBonus",
      type: "number",
      min: 0,
      defaultValue: 0,
    },
    {
      key: "dexCap",
      label: "Лимит ЛВК (пусто = нет)",
      labelKey: "PF2E.Platform.Sheet.FieldDexCap",
      type: "text",
      defaultValue: "",
    },
    {
      key: "weaponCategory",
      label: "Категория оружия",
      labelKey: "PF2E.Platform.Sheet.FieldWeaponCategory",
      type: "select",
      options: [
        {
          value: "simple",
          label: "Простое",
          labelKey: "PF2E.Platform.Sheet.WeaponSimple",
        },
        {
          value: "martial",
          label: "Воинское",
          labelKey: "PF2E.Platform.Sheet.WeaponMartial",
        },
        {
          value: "advanced",
          label: "Экзотическое",
          labelKey: "PF2E.Platform.Sheet.WeaponAdvanced",
        },
        {
          value: "unarmed",
          label: "Без оружия",
          labelKey: "PF2E.Platform.Sheet.WeaponUnarmed",
        },
      ],
      defaultValue: "simple",
    },
    {
      key: "damage",
      label: "Урон оружия",
      labelKey: "PF2E.Platform.Sheet.FieldWeaponDamage",
      type: "text",
      defaultValue: "1d6",
    },
    {
      key: "damageType",
      label: "Тип урона",
      labelKey: "PF2E.Platform.Sheet.FieldDamageType",
      type: "text",
      defaultValue: "slashing",
    },
    {
      key: "traits",
      label: "Черты",
      labelKey: "PF2E.Platform.Sheet.FieldTraits",
      type: "text",
    },
  ],
  strike: [
    {
      key: "name",
      label: "Название атаки",
      labelKey: "PF2E.Platform.Sheet.FieldAttackName",
      type: "text",
      required: true,
    },
    {
      key: "attack",
      label: "Бонус атаки",
      labelKey: "PF2E.Platform.Sheet.FieldAttackBonus",
      type: "number",
      defaultValue: 0,
    },
    {
      key: "damage",
      label: "Урон",
      labelKey: "PF2E.Platform.Sheet.FieldDamage",
      type: "text",
      defaultValue: "1d6",
    },
    {
      key: "damageType",
      label: "Тип урона",
      labelKey: "PF2E.Platform.Sheet.FieldDamageType",
      type: "text",
      defaultValue: "slashing",
    },
    {
      key: "traits",
      label: "Черты",
      labelKey: "PF2E.Platform.Sheet.FieldTraits",
      type: "text",
    },
  ],
  action: [
    {
      key: "name",
      label: "Название",
      labelKey: "PF2E.Platform.Sheet.FieldName",
      type: "text",
      required: true,
    },
    {
      key: "section",
      label: "Раздел",
      labelKey: "PF2E.Platform.Sheet.FieldSection",
      type: "select",
      options: [
        {
          value: "encounter",
          label: "Столкновение",
          labelKey: "PF2E.Platform.Sheet.ActionEncounter",
        },
        {
          value: "exploration",
          label: "Исследование",
          labelKey: "PF2E.Platform.Sheet.ActionExploration",
        },
        {
          value: "downtime",
          label: "Свободное время",
          labelKey: "PF2E.Platform.Sheet.ActionDowntime",
        },
      ],
      defaultValue: "encounter",
    },
    {
      key: "cost",
      label: "Стоимость",
      labelKey: "PF2E.Platform.Sheet.FieldCost",
      type: "select",
      options: ACTION_COSTS,
      defaultValue: "1",
    },
    {
      key: "traits",
      label: "Черты",
      labelKey: "PF2E.Platform.Sheet.FieldTraits",
      type: "text",
    },
    {
      key: "description",
      label: "Описание",
      labelKey: "PF2E.Platform.Sheet.FieldDescription",
      type: "textarea",
    },
  ],
  spell: [
    {
      key: "name",
      label: "Название",
      labelKey: "PF2E.Platform.Sheet.FieldName",
      type: "text",
      required: true,
    },
    {
      key: "rank",
      label: "Круг",
      labelKey: "PF2E.Platform.Sheet.FieldSpellRank",
      type: "select",
      options: SPELL_RANKS,
      defaultValue: "1",
    },
    {
      key: "tradition",
      label: "Традиция",
      labelKey: "PF2E.Platform.Sheet.FieldTradition",
      type: "select",
      options: TRADITIONS,
      defaultValue: "arcane",
    },
    {
      key: "actions",
      label: "Стоимость",
      labelKey: "PF2E.Platform.Sheet.FieldCost",
      type: "text",
      defaultValue: "2",
    },
    {
      key: "description",
      label: "Описание",
      labelKey: "PF2E.Platform.Sheet.FieldDescription",
      type: "textarea",
    },
  ],
  feat: [
    {
      key: "name",
      label: "Название",
      labelKey: "PF2E.Platform.Sheet.FieldName",
      type: "text",
      required: true,
    },
    {
      key: "section",
      label: "Раздел",
      labelKey: "PF2E.Platform.Sheet.FieldSection",
      type: "select",
      options: FEAT_SECTIONS.map((section) => ({
        value: section.id,
        label: section.label,
        labelKey: section.labelKey,
      })),
      defaultValue: "class",
    },
    {
      key: "level",
      label: "Уровень",
      labelKey: "PF2E.Platform.Sheet.FieldLevel",
      type: "number",
      min: 1,
      defaultValue: 1,
    },
    {
      key: "traits",
      label: "Черты",
      labelKey: "PF2E.Platform.Sheet.FieldTraits",
      type: "text",
    },
  ],
  effect: [
    {
      key: "name",
      label: "Название",
      labelKey: "PF2E.Platform.Sheet.FieldName",
      type: "text",
      required: true,
    },
    {
      key: "description",
      label: "Описание",
      labelKey: "PF2E.Platform.Sheet.FieldDescription",
      type: "textarea",
    },
  ],
  lore: [
    {
      key: "name",
      label: "Название знания",
      labelKey: "PF2E.Platform.Sheet.FieldLoreName",
      type: "text",
      required: true,
    },
    {
      key: "rank",
      label: "Владение",
      labelKey: "PF2E.Platform.Sheet.FieldProficiency",
      type: "select",
      options: RANKS.map((rank) => ({
        value: String(rank.value),
        label: rank.label,
        labelKey: rank.labelKey,
      })),
      defaultValue: "1",
    },
  ],
};

/** Generic add/edit dialog reused by the nine sheet tabs. */
export function EntryEditorModal({ kind, title, initial, onSave, onClose }) {
  const { t } = useTranslation();
  const fields = DEFAULT_FIELDS[kind] || DEFAULT_FIELDS.item;
  const [values, setValues] = useState(() => {
    const next = {};
    for (const field of fields) {
      const initialValue = initial?.[field.key];
      next[field.key] =
        initialValue === undefined || initialValue === null
          ? field.defaultValue ?? ""
          : String(initialValue);
    }
    return next;
  });
  const [error, setError] = useState("");

  const submit = (event) => {
    if (event) {
      event.preventDefault();
    }
    for (const field of fields) {
      if (field.required && String(values[field.key] || "").trim() === "") {
        setError(
          formatMessage(
            t(
              "PF2E.Platform.Sheet.FillField",
              "Fill in the “{field}” field.",
            ),
            { field: t(field.labelKey, field.label) },
          ),
        );
        return;
      }
    }
    const result = {};
    for (const field of fields) {
      const raw = values[field.key];
      if (field.type === "number") {
        result[field.key] = Math.max(
          field.min ?? -999,
          Number(raw) || 0,
        );
      } else {
        result[field.key] = String(raw ?? "").trim();
      }
    }
    onSave({ ...result, id: initial?.id || nextEntryId(kind) });
    onClose();
  };

  return (
    <ModalShell
      title={title || t("PF2E.Platform.Sheet.NewRecord", "New Entry")}
      icon="plus"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="ui-button" onClick={onClose}>
            {t("PF2E.Platform.Sheet.Cancel", "Cancel")}
          </button>
          <button type="button" className="ui-button ui-button--primary" onClick={submit}>
            {t("PF2E.Platform.Sheet.Save", "Save")}
          </button>
        </>
      }
    >
      <form className="pf2e-entry-editor" onSubmit={submit}>
        {fields.map((field) => (
          <label className="pf2e-field" key={field.key}>
            <span>{t(field.labelKey, field.label)}</span>
            {field.type === "select" ? (
              <select
                className="ui-input"
                value={values[field.key]}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    [field.key]: event.target.value,
                  }))
                }
              >
                {field.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.labelKey
                      ? t(option.labelKey, option.label)
                      : option.label}
                  </option>
                ))}
              </select>
            ) : field.type === "textarea" ? (
              <textarea
                className="ui-input"
                rows={3}
                value={values[field.key]}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    [field.key]: event.target.value,
                  }))
                }
              />
            ) : (
              <input
                className="ui-input"
                type={field.type === "number" ? "number" : "text"}
                min={field.min}
                value={values[field.key]}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    [field.key]: event.target.value,
                  }))
                }
              />
            )}
          </label>
        ))}
        {error ? (
          <div className="modal-error" role="alert">
            {error}
          </div>
        ) : null}
        <button type="submit" hidden aria-hidden="true" />
      </form>
    </ModalShell>
  );
}
