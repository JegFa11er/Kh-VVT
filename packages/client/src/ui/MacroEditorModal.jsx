import { useEffect, useMemo, useState } from "react";

import { useStore } from "./StoreContext.jsx";
import { formatMessage, useTranslation } from "./i18n.js";
import { MACRO_PRESETS, buildMacroApi, runScriptMacro } from "./macro-runner.js";
import { showToast } from "./toast.js";
import UiIcon from "./icons/UiIcon.jsx";
import useWindowShade from "./windows/useWindowShade.js";

const PRESET_KEYS = {
  "heal-party": "PF2E.Platform.Macro.Preset.HealParty",
  "night-light": "PF2E.Platform.Macro.Preset.NightLight",
  "secret-perception": "PF2E.Platform.Macro.Preset.SecretPerception",
};

const DEFAULT_ICON = "⚡";

/**
 * Step 9.5: editor for a programmable JavaScript macro bound to one of the ten
 * hotbar slots. Existing roll macros are untouched: saving here replaces only
 * the selected slot with a `type: "script"` macro.
 */
export default function MacroEditorModal({
  slot,
  macro,
  onSave,
  onDelete,
  onClose,
}) {
  const { shaded, toggleShade, headerDoubleClickProps, headerDragProps } = useWindowShade();
  const { networkClient, directories, activeRole, myUserId } = useStore();
  const { t, language } = useTranslation();

  const tr = (key, fallback, values) =>
    formatMessage(t(key, fallback), values);

  const existing = macro && macro.type === "script" ? macro : null;
  const [name, setName] = useState(existing ? existing.name : "");
  const [icon, setIcon] = useState(existing ? existing.icon || DEFAULT_ICON : DEFAULT_ICON);
  const [code, setCode] = useState(existing ? existing.code || "" : "");
  const [status, setStatus] = useState(null);
  const [running, setRunning] = useState(false);

  const apiContext = useMemo(
    () => ({
      networkClient,
      directories,
      role: activeRole,
      myUserId,
      showToast,
      pf2eGlobal:
        typeof window !== "undefined" && window.pf2e ? window.pf2e : null,
    }),
    [networkClient, directories, activeRole, myUserId],
  );

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const presetName = (preset) =>
    t(
      PRESET_KEYS[preset.id] || "",
      language === "en" ? preset.nameEn : preset.nameRu,
    );

  const applyPreset = (preset) => {
    setName(presetName(preset));
    setIcon(preset.icon);
    setCode(preset.code);
    setStatus(null);
  };

  const handleRun = async () => {
    if (code.trim() === "") {
      setStatus({
        kind: "error",
        text: t("PF2E.Platform.Macro.EmptyCode", "Enter the macro code."),
      });
      return;
    }
    setRunning(true);
    setStatus(null);
    const api = buildMacroApi(apiContext);
    const outcome = await runScriptMacro(code, api);
    setRunning(false);
    if (outcome.ok) {
      const text = t(
        "PF2E.Platform.Macro.RunSuccess",
        "The script ran without errors.",
      );
      setStatus({ kind: "success", text });
      showToast(text, { kind: "info" });
      return;
    }
    const text = tr(
      "PF2E.Platform.Macro.RunFailed",
      "Error: {error}",
      { error: outcome.error },
    );
    setStatus({ kind: "error", text });
    showToast(text, { kind: "error" });
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    const trimmedName = name.trim();
    if (trimmedName === "") {
      setStatus({
        kind: "error",
        text: t("PF2E.Platform.Macro.EmptyName", "Enter the macro name."),
      });
      return;
    }
    onSave({
      type: "script",
      name: trimmedName,
      icon: icon.trim() || DEFAULT_ICON,
      code,
      text: trimmedName,
      plain: true,
    });
  };

  const handleDelete = () => {
    if (typeof onDelete !== "function") {
      return;
    }
    if (typeof window !== "undefined" && typeof window.confirm === "function") {
      const question = tr(
        "PF2E.Platform.Macro.ConfirmDelete",
        "Remove the macro “{name}” from slot {slot}?",
        {
          name: (macro && macro.name) || name || t("PF2E.Platform.Macro.DefaultName", "Script Macro"),
          slot,
        },
      );
      if (!window.confirm(question)) {
        return;
      }
    }
    onDelete();
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <section
        className={"modal-window macro-editor" + (shaded ? " is-window-shaded window--shaded" : "")}
        role="dialog"
        aria-modal="true"
        aria-labelledby="macro-editor-title"
      >
        <header className="modal-window__header" {...headerDragProps} {...headerDoubleClickProps}>
          <h2 className="modal-window__title" id="macro-editor-title">
            <UiIcon name="file" size={14} />{" "}
            {t("PF2E.Platform.Macro.EditorTitle", "Macro Editor")}
            <span className="macro-editor__slot-badge">
              {t("PF2E.Platform.Macro.Slot", "Slot")} {slot}
            </span>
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
            onClick={onClose}
            title={t("PF2E.Platform.Macro.Close", "Close the macro editor")}
            aria-label={t(
              "PF2E.Platform.Macro.Close",
              "Close the macro editor",
            )}
          >
            ×
          </button>
        </header>

        <form className="modal-window__body" onSubmit={handleSubmit}>
          <div className="macro-editor__row">
            <label className="modal-field macro-editor__name-field">
              <span className="modal-field__label">
                {t("PF2E.Platform.Macro.NameLabel", "Name")}
              </span>
              <input
                className="ui-input"
                type="text"
                value={name}
                maxLength={80}
                placeholder={t(
                  "PF2E.Platform.Macro.NamePlaceholder",
                  "e.g. “Night Darkness”",
                )}
                onChange={(event) => setName(event.target.value)}
              />
            </label>

            <label className="modal-field macro-editor__icon-field">
              <span className="modal-field__label">
                {t("PF2E.Platform.Macro.IconLabel", "Icon")}
              </span>
              <input
                className="ui-input"
                type="text"
                value={icon}
                maxLength={120}
                placeholder={t(
                  "PF2E.Platform.Macro.IconPlaceholder",
                  "Emoji or icon path (⚡)",
                )}
                onChange={(event) => setIcon(event.target.value)}
              />
            </label>
          </div>

          <div className="macro-editor__presets">
            <span className="modal-field__label">
              {t("PF2E.Platform.Macro.Presets", "Quick presets")}
            </span>
            <div className="macro-editor__preset-list">
              {MACRO_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="macro-editor__preset"
                  onClick={() => applyPreset(preset)}
                >
                  <span aria-hidden="true">{preset.icon}</span>
                  <span>{presetName(preset)}</span>
                </button>
              ))}
            </div>
          </div>

          <label className="modal-field">
            <span className="modal-field__label">
              {t("PF2E.Platform.Macro.CodeLabel", "JavaScript code")}
            </span>
            <textarea
              className="ui-input macro-editor__code"
              value={code}
              spellCheck={false}
              rows={13}
              placeholder={t(
                "PF2E.Platform.Macro.CodePlaceholder",
                "api.toast('Hello, table!');",
              )}
              onChange={(event) => setCode(event.target.value)}
            />
          </label>

          <details className="macro-editor__cheatsheet" open>
            <summary>
              {t("PF2E.Platform.Macro.Cheatsheet", "Available API")}
            </summary>
            <pre>
              {t(
                "PF2E.Platform.Macro.CheatsheetText",
                "api.chat(text, { visibility })\napi.roll(formula, label, { visibility })\napi.toast(message)\napi.tokens.selected() / api.tokens.targeted() / api.tokens.all()\napi.actors.list() / api.actors.get(id) / api.actors.setHp(id, hp)\napi.scene.getDarkness() / api.scene.setDarkness('light' | 'dim' | 'dark')",
              )}
            </pre>
          </details>

          {status ? (
            <div
              className={
                "macro-editor__status macro-editor__status--" + status.kind
              }
              role={status.kind === "error" ? "alert" : "status"}
            >
              {status.text}
            </div>
          ) : null}

          <footer className="modal-window__footer macro-editor__footer">
            <button
              type="button"
              className="ui-button macro-editor__delete"
              onClick={handleDelete}
              disabled={!macro}
            >
              <UiIcon name="trash" size={14} /> {t("PF2E.Platform.Macro.Delete", "Delete Macro")}
            </button>
            <button
              type="button"
              className="ui-button"
              onClick={handleRun}
              disabled={running}
            >
              {running
                ? "…"
                : t("PF2E.Platform.Macro.Run", "▶ Run")}
            </button>
            <button type="button" className="ui-button" onClick={onClose}>
              {t("PF2E.Platform.Common.Cancel", "Cancel")}
            </button>
            <button type="submit" className="ui-button ui-button--primary">
              {t("PF2E.Platform.Macro.Save", "Save")}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
