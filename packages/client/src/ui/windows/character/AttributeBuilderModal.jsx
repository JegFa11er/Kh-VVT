import { useEffect, useMemo, useRef, useState } from "react";

import {
  ABILITIES,
  ABILITY_BUILDER_LEVELS,
  abilityBuildBreakdown,
  defaultAbilityBuild,
  matchSelectionsToSlots,
  normalizeAbilityBuild,
  readAbilitySource,
  sanitizeAbilityBuild,
  signed,
} from "./character-data.js";
import { formatMessage, useTranslation } from "../../i18n.js";
import { ModalShell } from "./CharacterModals.jsx";
import UiIcon from "../../icons/UiIcon.jsx";

const BUILD_SOURCES = [
  {
    key: "ancestry",
    category: "ancestries",
    label: "Родословная",
    labelKey: "PF2E.Platform.Sheet.Ancestry",
    icon: "🧬",
  },
  {
    key: "background",
    category: "backgrounds",
    label: "Предыстория",
    labelKey: "PF2E.Platform.Sheet.Background",
    icon: "📜",
  },
  {
    key: "class",
    category: "classes",
    label: "Класс",
    labelKey: "PF2E.Platform.Sheet.Class",
    icon: "🛡️",
  },
];

const ABILITY_KEYS = ABILITIES.map((ability) => ability.key);

async function fetchCompendiumDocument(category, id) {
  if (!id) {
    return null;
  }
  const response = await fetch(
    "/api/compendiums/" + encodeURIComponent(category) + "/" + encodeURIComponent(id),
    { headers: { Accept: "application/json" } },
  );
  if (!response.ok) {
    throw new Error("HTTP " + response.status + " " + response.statusText);
  }
  return response.json();
}

/**
 * Turn the compact summary persisted on `system.details` into a document-like
 * object accepted by `readAbilitySource`.
 */
function sourceFromDetails(detail) {
  if (!detail || (detail.boosts === undefined && detail.keyAbility === undefined)) {
    return null;
  }
  return {
    system: {
      boosts: detail.boosts,
      flaws: detail.flaws,
      keyAbility: { value: Array.isArray(detail.keyAbility) ? detail.keyAbility : [] },
    },
  };
}

function hasUsableSource(detail) {
  const source = sourceFromDetails(detail);
  if (!source) {
    return false;
  }
  const parsed = readAbilitySource(source);
  return parsed.boosts.length > 0 || parsed.keyAbility.length > 0;
}

function sourceId(details, key) {
  return details?.[key]?.id || "";
}

function needsSourceFetch(details) {
  return BUILD_SOURCES.some((source) => {
    const id = sourceId(details, source.key);
    return Boolean(id) && !hasUsableSource(details[source.key]);
  });
}

function abilityModsFromSystem(system) {
  return Object.fromEntries(
    ABILITIES.map((ability) => {
      const mod = Number(system?.abilities?.[ability.key]?.mod);
      return [ability.key, Number.isFinite(mod) ? Math.trunc(mod) : 0];
    }),
  );
}

function countFreeSelections(source, selected, fixed) {
  const freeSlots = source.boosts.filter((slot) => slot.length > 1);
  return (Array.isArray(selected) ? selected : []).filter(
    (ability) => !fixed.includes(ability) && freeSlots.some((slot) => slot.includes(ability)),
  ).length;
}

export default function AttributeBuilderModal({
  system,
  onSave,
  onClose,
}) {
  const { t } = useTranslation();
  const details = system?.details || {};
  const level = Math.max(1, Number(details.level?.value) || 1);
  const [sources, setSources] = useState(() => {
    const initial = {};
    for (const source of BUILD_SOURCES) {
      initial[source.key] = sourceFromDetails(details[source.key]);
    }
    return initial;
  });
  const [loading, setLoading] = useState(() => needsSourceFetch(details));
  const [build, setBuild] = useState(() => normalizeAbilityBuild(system?.build));
  const [manual, setManual] = useState(Boolean(system?.build?.manual));
  const [manualValues, setManualValues] = useState(() => abilityModsFromSystem(system));
  const initializedRef = useRef(false);

  const ancestryId = details.ancestry?.id || "";
  const backgroundId = details.background?.id || "";
  const classId = details.class?.id || "";

  // Full compendium documents carry the boost/flaw slots. Legacy actors only
  // have id/name on `system.details`, so fetch the missing documents once.
  useEffect(() => {
    let cancelled = false;
    const missing = BUILD_SOURCES.filter((source) => {
      const id =
        source.key === "ancestry" ? ancestryId : source.key === "background" ? backgroundId : classId;
      if (!id) {
        return false;
      }
      const current = sources[source.key];
      if (!current) {
        return true;
      }
      const parsed = readAbilitySource(current);
      return parsed.boosts.length === 0 && parsed.keyAbility.length === 0;
    });

    if (missing.length === 0) {
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    Promise.all(
      missing.map(async (source) => {
        const id =
          source.key === "ancestry"
            ? ancestryId
            : source.key === "background"
              ? backgroundId
              : classId;
        try {
          const document = await fetchCompendiumDocument(source.category, id);
          return [source.key, document];
        } catch (error) {
          return [source.key, null];
        }
      }),
    ).then((entries) => {
      if (cancelled) {
        return;
      }
      setSources((current) => {
        const next = { ...current };
        for (const [key, document] of entries) {
          if (document) {
            next[key] = document;
          }
        }
        return next;
      });
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
    // The ids are the only inputs that should trigger a new network lookup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ancestryId, backgroundId, classId]);

  // First usable render: reuse the saved grid when present, otherwise
  // reconstruct a plausible distribution from the current modifiers.
  useEffect(() => {
    if (loading || initializedRef.current) {
      return;
    }
    initializedRef.current = true;
    const saved = normalizeAbilityBuild(system?.build);
    // Step 5.6: builds saved by the old auto-distributing builder have no
    // `version` marker. Re-open them on the empty grid instead of reviving the
    // pre-spent free boosts; builds applied by this version (version >= 2) keep
    // the player's explicit choices.
    const savedIsAuthoritative = saved.version >= 2;
    const hasSavedGrid =
      Boolean(system?.build?.manual) ||
      (savedIsAuthoritative &&
        (saved.boosts.ancestry.length > 0 ||
          saved.boosts.background.length > 0 ||
          Boolean(saved.boosts.class) ||
          ABILITY_BUILDER_LEVELS.some(
            (rowLevel) => saved.boosts.levels[rowLevel].length > 0,
          )));
    const next = hasSavedGrid
      ? sanitizeAbilityBuild(saved, sources, level)
      : defaultAbilityBuild(sources, level);
    setBuild(next);
    setManual(Boolean(system?.build?.manual));
    setManualValues(abilityModsFromSystem(system));
  }, [loading, sources, system, level]);

  const computed = useMemo(
    () => abilityBuildBreakdown(sources, build, level),
    [sources, build, level],
  );

  const displayMods = manual
    ? manualValues
    : Object.fromEntries(
        ABILITY_KEYS.map((ability) => [ability, computed.mods[ability] || 0]),
      );

  const applyBuild = (mutator) => {
    setBuild((current) => {
      const normalized = sanitizeAbilityBuild(current, sources, level);
      const next = mutator(normalized);
      return sanitizeAbilityBuild(next, sources, level);
    });
  };

  const toggleBoost = (sourceKey, ability) => {
    if (manual) {
      return;
    }
    applyBuild((current) => {
      const source = readAbilitySource(sources[sourceKey]);
      const fixed = source.boosts
        .filter((slot) => slot.length === 1)
        .map((slot) => slot[0]);
      const selected = Array.isArray(current.boosts[sourceKey])
        ? current.boosts[sourceKey]
        : [];
      if (fixed.includes(ability)) {
        return current;
      }
      if (selected.includes(ability)) {
        return {
          ...current,
          boosts: {
            ...current.boosts,
            [sourceKey]: selected.filter((entry) => entry !== ability),
          },
        };
      }
      const freeSlots = source.boosts.filter((slot) => slot.length > 1);
      const nextSelection = [
        ...selected.filter((entry) => !fixed.includes(entry)),
        ability,
      ];
      if (!matchSelectionsToSlots(freeSlots, nextSelection).includes(ability)) {
        return current;
      }
      return {
        ...current,
        boosts: {
          ...current.boosts,
          [sourceKey]: [...selected, ability],
        },
      };
    });
  };

  const toggleFlaw = (ability) => {
    if (manual) {
      return;
    }
    applyBuild((current) => {
      const source = readAbilitySource(sources.ancestry);
      const fixedFlaws = source.flaws
        .filter((slot) => slot.length === 1)
        .map((slot) => slot[0]);
      if (fixedFlaws.includes(ability)) {
        return current;
      }
      const selected = Array.isArray(current.flaws.ancestry)
        ? current.flaws.ancestry
        : [];
      if (selected.includes(ability)) {
        return {
          ...current,
          flaws: {
            ...current.flaws,
            ancestry: selected.filter((entry) => entry !== ability),
          },
        };
      }
      const freeSlots = source.flaws.filter((slot) => slot.length > 1);
      const nextSelection = [
        ...selected.filter((entry) => !fixedFlaws.includes(entry)),
        ability,
      ];
      if (!matchSelectionsToSlots(freeSlots, nextSelection).includes(ability)) {
        return current;
      }
      return {
        ...current,
        flaws: { ...current.flaws, ancestry: [...selected, ability] },
      };
    });
  };

  const toggleClassAbility = (ability) => {
    if (manual) {
      return;
    }
    applyBuild((current) => {
      const keyOptions = readAbilitySource(sources.class).keyAbility;
      if (!keyOptions.includes(ability)) {
        return current;
      }
      return {
        ...current,
        boosts: {
          ...current.boosts,
          class: current.boosts.class === ability ? null : ability,
        },
      };
    });
  };

  const toggleLevelBoost = (rowLevel, ability) => {
    if (manual || rowLevel > level) {
      return;
    }
    applyBuild((current) => {
      const row = Array.isArray(current.boosts.levels[rowLevel])
        ? current.boosts.levels[rowLevel]
        : [];
      const nextRow = row.includes(ability)
        ? row.filter((entry) => entry !== ability)
        : row.length >= 4
          ? row
          : [...row, ability];
      return {
        ...current,
        boosts: {
          ...current.boosts,
          levels: { ...current.boosts.levels, [rowLevel]: nextRow },
        },
      };
    });
  };

  const toggleManual = (checked) => {
    setManual(checked);
    if (checked) {
      setManualValues(
        Object.fromEntries(
          ABILITY_KEYS.map((ability) => [ability, computed.mods[ability] || 0]),
        ),
      );
    }
  };

  const commit = () => {
    const normalized = sanitizeAbilityBuild(build, sources, level);
    const abilities = manual
      ? Object.fromEntries(
          ABILITIES.map((ability) => [
            ability.key,
            {
              mod: Math.trunc(
                Math.max(-5, Math.min(15, Number(manualValues[ability.key]) || 0)),
              ),
            },
          ]),
        )
      : abilityBuildBreakdown(sources, normalized, level).abilities;
    onSave({ abilities, build: { ...normalized, manual, version: 2 } });
    onClose();
  };

  const renderSourceRow = (sourceMeta) => {
    const source = readAbilitySource(sources[sourceMeta.key]);
    const selected = Array.isArray(build.boosts[sourceMeta.key])
      ? build.boosts[sourceMeta.key]
      : [];
    const fixed = source.boosts
      .filter((slot) => slot.length === 1)
      .map((slot) => slot[0]);
    const freeSlots = source.boosts.filter((slot) => slot.length > 1);
    const freeSelected = countFreeSelections(source, selected, fixed);
    const selectedFlaws = build.flaws.ancestry || [];
    const fixedFlaws = source.flaws
      .filter((slot) => slot.length === 1)
      .map((slot) => slot[0]);
    const detail = details[sourceMeta.key];
    const sourceName =
      detail?.name ||
      detail?.value ||
      t("PF2E.Platform.Sheet.NotSelected", "not selected");
    const hasData =
      source.boosts.length > 0 ||
      source.flaws.length > 0 ||
      source.keyAbility.length > 0;

    if (sourceMeta.key === "class") {
      return (
        <div className="pf2e-builder__row" key={sourceMeta.key}>
          <div className="pf2e-builder__row-label">
            <span className="pf2e-builder__row-icon" aria-hidden="true">
              {sourceMeta.icon}
            </span>
            <span>
              <strong>{t(sourceMeta.labelKey, sourceMeta.label)}</strong>
              <em>{sourceName}</em>
            </span>
            <span className="pf2e-builder__remaining">
              {source.keyAbility.length > 0
                ? t("PF2E.Platform.Sheet.KeyLabel", "key")
                : "—"}
            </span>
          </div>
          {ABILITIES.map((ability) => {
            const offered = source.keyAbility.includes(ability.key);
            const isSelected = build.boosts.class === ability.key;
            return (
              <div className="pf2e-builder__cell" key={ability.key}>
                {offered ? (
                  <button
                    type="button"
                    className={
                      "pf2e-builder__boost pf2e-builder__boost--key" +
                      (isSelected ? " is-selected" : "")
                    }
                    title={formatMessage(
                      t(
                        "PF2E.Platform.Sheet.KeyAbilityTitle",
                        "Key ability: {name}",
                      ),
                      { name: t(ability.labelKey, ability.label) },
                    )}
                    aria-label={formatMessage(
                      t(
                        "PF2E.Platform.Sheet.KeyAbilityTitle",
                        "Key ability: {name}",
                      ),
                      { name: t(ability.labelKey, ability.label) },
                    )}
                    aria-pressed={isSelected}
                    disabled={manual}
                    onClick={() => toggleClassAbility(ability.key)}
                  >
                    ◆
                  </button>
                ) : null}
              </div>
            );
          })}
          {!hasData ? (
            <p className="pf2e-builder__missing">
              {t(
                "PF2E.Platform.Sheet.ClassDocMissing",
                "The class document is not loaded.",
              )}
            </p>
          ) : null}
        </div>
      );
    }

    return (
      <div className="pf2e-builder__row pf2e-builder__row--double" key={sourceMeta.key}>
        <div className="pf2e-builder__row-label">
          <span className="pf2e-builder__row-icon" aria-hidden="true">
            {sourceMeta.icon}
          </span>
          <span>
            <strong>{t(sourceMeta.labelKey, sourceMeta.label)}</strong>
            <em>{sourceName}</em>
          </span>
          <span
            className="pf2e-builder__remaining"
            title={t(
              "PF2E.Platform.Sheet.FreeBoostsTitle",
              "Free ability boosts",
            )}
          >
            {freeSlots.length > 0 ? freeSlots.length - freeSelected + "↑" : "—"}
          </span>
        </div>
        {ABILITIES.map((ability) => {
          const offeredBoost = source.boosts.some((slot) => slot.includes(ability.key));
          const isFixed = fixed.includes(ability.key);
          const isBoostSelected = selected.includes(ability.key);
          const offeredFlaw = source.flaws.some((slot) => slot.includes(ability.key));
          const isFixedFlaw = fixedFlaws.includes(ability.key);
          const isFlawSelected = selectedFlaws.includes(ability.key);
          const selectedFree = selected.filter((entry) => !fixed.includes(entry));
          const selectedFreeFlaws = selectedFlaws.filter(
            (entry) => !fixedFlaws.includes(entry),
          );
          const canAddBoost =
            !isBoostSelected &&
            matchSelectionsToSlots(freeSlots, [...selectedFree, ability.key]).includes(
              ability.key,
            );
          const canAddFlaw = matchSelectionsToSlots(
            source.flaws.filter((slot) => slot.length > 1),
            [...selectedFreeFlaws, ability.key],
          ).includes(ability.key);
          const canBoost =
            !manual && offeredBoost && (isFixed || isBoostSelected || canAddBoost);
          const canFlaw =
            !manual && offeredFlaw && (isFixedFlaw || isFlawSelected || canAddFlaw);
          return (
            <div className="pf2e-builder__cell" key={ability.key}>
              {offeredFlaw ? (
                <button
                  type="button"
                  className={
                    "pf2e-builder__flaw" +
                    (isFlawSelected ? " is-selected" : "") +
                    (isFixedFlaw ? " is-fixed" : "")
                  }
                  title={
                    formatMessage(
                      t("PF2E.Platform.Sheet.FlawTitle", "Flaw: {name}"),
                      { name: t(ability.labelKey, ability.label) },
                    ) +
                    (isFixedFlaw
                      ? " (" +
                        t("PF2E.Platform.Sheet.Fixed", "fixed") +
                        ")"
                      : "")
                  }
                  aria-label={formatMessage(
                    t("PF2E.Platform.Sheet.FlawTitle", "Flaw: {name}"),
                    { name: t(ability.labelKey, ability.label) },
                  )}
                  aria-pressed={isFlawSelected}
                  disabled={!canFlaw || isFixedFlaw}
                  onClick={() => toggleFlaw(ability.key)}
                >
                  −
                </button>
              ) : null}
              {offeredBoost ? (
                <button
                  type="button"
                  className={
                    "pf2e-builder__boost" +
                    (isBoostSelected ? " is-selected" : "") +
                    (isFixed ? " is-fixed" : "")
                  }
                  title={
                    formatMessage(
                      t("PF2E.Platform.Sheet.BoostTitle", "Ability boost: {name}"),
                      { name: t(ability.labelKey, ability.label) },
                    ) +
                    (isFixed
                      ? " (" + t("PF2E.Platform.Sheet.FixedF", "fixed") + ")"
                      : "")
                  }
                  aria-label={formatMessage(
                    t("PF2E.Platform.Sheet.BoostTitle", "Ability boost: {name}"),
                    { name: t(ability.labelKey, ability.label) },
                  )}
                  aria-pressed={isBoostSelected}
                  disabled={!canBoost || isFixed}
                  onClick={() => toggleBoost(sourceMeta.key, ability.key)}
                >
                  ◆
                </button>
              ) : null}
            </div>
          );
        })}
        {!hasData ? (
          <p className="pf2e-builder__missing">
            {t(
              "PF2E.Platform.Sheet.ChooseSource",
              "Choose a source in the Main tab or wait for the document to load.",
            )}
          </p>
        ) : null}
      </div>
    );
  };

  return (
    <ModalShell
      title={t("PF2E.Platform.Sheet.BuilderTitle", "Ability Builder")}
      icon="💪"
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="ui-button" onClick={onClose}>
            {t("PF2E.Platform.Sheet.Cancel", "Cancel")}
          </button>
          <button type="button" className="ui-button ui-button--primary" onClick={commit}>
            {t("PF2E.Platform.Sheet.Apply", "Apply")}
          </button>
        </>
      }
    >
      <div className={"pf2e-builder" + (manual ? " pf2e-builder--manual" : "")}>
        <div className="pf2e-builder__toolbar">
          <div>
            <strong>
              {t(
                "PF2E.Platform.Sheet.BoostsAndFlaws",
                "Ability Boosts and Flaws",
              )}
            </strong>
            <p>
              {t(
                "PF2E.Platform.Sheet.BuilderHint",
                "The boost grid is based on the selected ancestry, background and class. Four free boosts are available at levels 1, 5, 10, 15 and 20.",
              )}
            </p>
          </div>
          <label className="pf2e-builder__manual-toggle">
            <input
              type="checkbox"
              checked={manual}
              onChange={(event) => toggleManual(event.target.checked)}
            />
            {t("PF2E.Platform.Sheet.ManualInput", "Manual input")}
          </label>
        </div>

        {loading ? (
          <div className="pf2e-builder__loading">
            {t(
              "PF2E.Platform.Sheet.LoadingSourceDocs",
              "Loading source documents…",
            )}
          </div>
        ) : null}

        <div className="pf2e-builder__grid">
          <div className="pf2e-builder__head">
            <span className="pf2e-builder__head-label">
              {t("PF2E.Platform.Sheet.Source", "Source")}
            </span>
            {ABILITIES.map((ability) => (
              <span
                key={ability.key}
                title={t(ability.labelKey, ability.label)}
              >
                {t(ability.abbrKey, ability.abbr)}
              </span>
            ))}
          </div>

          {BUILD_SOURCES.map((source) => renderSourceRow(source))}

          {ABILITY_BUILDER_LEVELS.map((rowLevel) => {
            const row = build.boosts.levels[rowLevel] || [];
            const locked = rowLevel > level;
            return (
              <div
                className={
                  "pf2e-builder__row" +
                  (locked ? " pf2e-builder__row--locked" : "") +
                  (manual ? " pf2e-builder__row--disabled" : "")
                }
                key={"level-" + rowLevel}
              >
                <div className="pf2e-builder__row-label">
                  <span className="pf2e-builder__row-icon" aria-hidden="true">
                    <UiIcon name={locked ? "lock" : "check"} size={14} />
                  </span>
                  <span>
                    <strong>
                      {formatMessage(
                        t("PF2E.Platform.Sheet.LevelRow", "Level {level}"),
                        { level: rowLevel },
                      )}
                    </strong>
                    <em>
                      {t(
                        "PF2E.Platform.Sheet.FreeBoostsShort",
                        "free boosts",
                      )}
                    </em>
                  </span>
                  <span
                    className="pf2e-builder__remaining"
                    title={t(
                      "PF2E.Platform.Sheet.RemainingBoosts",
                      "Remaining boosts",
                    )}
                  >
                    {locked ? "—" : 4 - row.length + "↑"}
                  </span>
                </div>
                {ABILITIES.map((ability) => {
                  const isSelected = row.includes(ability.key);
                  return (
                    <div className="pf2e-builder__cell" key={ability.key}>
                      <button
                        type="button"
                        className={
                          "pf2e-builder__boost" + (isSelected ? " is-selected" : "")
                        }
                        title={
                          locked
                            ? formatMessage(
                                t(
                                  "PF2E.Platform.Sheet.AvailableFrom",
                                  "Available from level {level}",
                                ),
                                { level: rowLevel },
                              )
                            : formatMessage(
                                t(
                                  "PF2E.Platform.Sheet.BoostAtLevel",
                                  "Ability boost at level {level}: {name}",
                                ),
                                {
                                  level: rowLevel,
                                  name: t(ability.labelKey, ability.label),
                                },
                              )
                        }
                        aria-label={formatMessage(
                          t(
                            "PF2E.Platform.Sheet.BoostAtLevel",
                            "Ability boost at level {level}: {name}",
                          ),
                          {
                            level: rowLevel,
                            name: t(ability.labelKey, ability.label),
                          },
                        )}
                        aria-pressed={isSelected}
                        disabled={locked || manual || (!isSelected && row.length >= 4)}
                        onClick={() => toggleLevelBoost(rowLevel, ability.key)}
                      >
                        ◆
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}

          <div className="pf2e-builder__summary">
            <div className="pf2e-builder__row-label">
              <span className="pf2e-builder__row-icon" aria-hidden="true">
                Σ
              </span>
              <span>
                <strong>
                  {t(
                    "PF2E.Platform.Sheet.FinalModifiers",
                    "Final Modifiers",
                  )}
                </strong>
                <em>
                  {manual
                    ? t("PF2E.Platform.Sheet.ManualEntry", "manual entry")
                    : t(
                        "PF2E.Platform.Sheet.FromGrid",
                        "from the boost grid",
                      )}
                </em>
              </span>
            </div>
            {ABILITIES.map((ability) => (
              <div className="pf2e-builder__cell" key={ability.key}>
                {manual ? (
                  <input
                    className="pf2e-input pf2e-builder__manual-input"
                    type="number"
                    min="-5"
                    max="15"
                    value={manualValues[ability.key] ?? 0}
                    aria-label={formatMessage(
                      t(
                        "PF2E.Platform.Sheet.AbilityModifierAria",
                        "{name} modifier",
                      ),
                      { name: t(ability.labelKey, ability.label) },
                    )}
                    onChange={(event) =>
                      setManualValues((current) => ({
                        ...current,
                        [ability.key]: event.target.value,
                      }))
                    }
                  />
                ) : (
                  <span className="pf2e-builder__total">
                    {signed(displayMods[ability.key] || 0)}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
