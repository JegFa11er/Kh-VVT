import { useEffect, useMemo, useState } from "react";

import { formatMessage, useTranslation } from "../i18n.js";
import UiIcon from "../icons/UiIcon.jsx";

/**
 * Compendium categories map onto tabs in the existing Compendium Browser.
 * The sidebar itself only lists the catalogs; opening one focuses the shared
 * browser window.
 */
const CATEGORY_TABS = {
  equipment: "equipment",
  spells: "spells",
  feats: "feats",
  actions: "actions",
  monsters: "bestiary",
  effects: "effects",
};

const CATEGORY_LABEL_KEYS = {
  equipment: "PF2E.Platform.Library.Category.Equipment",
  spells: "PF2E.Platform.Library.Category.Spells",
  feats: "PF2E.Platform.Library.Category.Feats",
  actions: "PF2E.Platform.Library.Category.Actions",
  monsters: "PF2E.Platform.Library.Category.Bestiary",
  effects: "PF2E.Platform.Library.Category.Effects",
};

const BUILTIN_FOLDERS = [
  {
    id: "builtin-character-creation",
    labelKey: "PF2E.Platform.Library.FolderCharacterCreation",
    color: "#3b5f8a",
    categories: ["actions", "spells", "feats", "equipment"],
  },
  {
    id: "builtin-gm-tools",
    labelKey: "PF2E.Platform.Library.FolderGmTools",
    color: "#6b3f8a",
      categories: ["monsters", "equipment", "effects"],
  },
];

export default function LibraryPanel({ onOpenCompendium }) {
  const { t } = useTranslation();
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch("/api/compendiums", { headers: { Accept: "application/json" } })
      .then((response) => {
        if (!response.ok) {
          throw new Error("HTTP " + response.status + " " + response.statusText);
        }
        return response.json();
      })
      .then((payload) => {
        if (cancelled) {
          return;
        }
        setCategories(Array.isArray(payload && payload.categories) ? payload.categories : []);
        setLoading(false);
      })
      .catch((fetchError) => {
        if (cancelled) {
          return;
        }
        setError(fetchError.message || t("PF2E.Platform.Library.LoadError"));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // The error fallback is resolved at render time; re-fetching on a language
    // change is unnecessary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const byId = useMemo(() => {
    const map = new Map();
    for (const category of categories) {
      map.set(category.id, category);
    }
    return map;
  }, [categories]);

  return (
    <div className="directory-panel library-panel">
      <div className="directory-panel__header">
        <span className="directory-panel__title">
          <UiIcon name="book" size={15} />{" "}
          {t("PF2E.Platform.Library.Title", "Compendium Packs")}
        </span>
        <span className="directory-panel__count">{categories.length}</span>
      </div>

      {loading ? (
        <div className="directory-panel__empty">
          {t("PF2E.Platform.Library.Loading", "Loading compendium packs…")}
        </div>
      ) : null}

      {error ? (
        <div className="directory-panel__error" role="alert">
          {formatMessage(t("PF2E.Platform.Library.ErrorPrefix"), {
            error,
          })}
        </div>
      ) : null}

      {!loading && !error
        ? BUILTIN_FOLDERS.map((folder) => (
            <section className="directory-folder" key={folder.id}>
              <div
                className="directory-folder__header"
                style={{ backgroundColor: folder.color }}
              >
                <span className="directory-folder__icon" aria-hidden="true">
                  <UiIcon name="folder" size={14} />
                </span>
                <span className="directory-folder__name">
                  {t(folder.labelKey)}
                </span>
                <span className="directory-folder__count">
                  {folder.categories.length}
                </span>
              </div>
              <div className="directory-folder__body">
                {folder.categories.map((categoryId) => {
                  const category = byId.get(categoryId);
                  return (
                    <button
                      key={folder.id + "-" + categoryId}
                      type="button"
                      className="library-entry"
                      onClick={() =>
                        onOpenCompendium(CATEGORY_TABS[categoryId] || "spells")
                      }
                      title={t("PF2E.Platform.Library.Open", "Open pack")}
                    >
                      <span className="library-entry__icon" aria-hidden="true">
                        <UiIcon name="book" size={15} />
                      </span>
                      <span className="library-entry__body">
                        <span className="library-entry__name">
                          {t(
                            CATEGORY_LABEL_KEYS[categoryId],
                            categoryId,
                          )}
                        </span>
                        <span className="library-entry__meta">
                          {category
                            ? formatMessage(
                                t(
                                  "PF2E.Platform.Library.Entries",
                                  "{count} entries",
                                ),
                                { count: category.count },
                              )
                            : t(
                                "PF2E.Platform.Library.Unavailable",
                                "Pack unavailable",
                              )}
                        </span>
                      </span>
                      <span className="library-entry__open" aria-hidden="true">
                        ↗
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))
        : null}
    </div>
  );
}
