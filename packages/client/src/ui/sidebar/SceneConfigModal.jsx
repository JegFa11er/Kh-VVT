import { useEffect, useMemo, useState } from "react";

import { useTranslation } from "../i18n.js";
import { ModalShell } from "../windows/character/CharacterModals.jsx";
import useWindowShade from "../windows/useWindowShade.js";

const DEFAULTS = Object.freeze({
  name: "",
  img: "",
  gridType: "square",
  gridSize: 100,
  gridDistance: 5,
  gridUnits: "ft",
  gridLineWidth: 1,
  gridColor: "#000000",
  gridAlpha: 0.2,
  width: 1920,
  height: 1080,
  padding: 0,
  offsetX: 0,
  offsetY: 0,
  backgroundColor: "#0b0d11",
});

const clamp = (value, min, max, fallback, integer = false) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  const rounded = integer ? Math.round(parsed) : parsed;
  return Math.max(min, Math.min(max, rounded));
};
const hexColor = (value, fallback) =>
  /^#[0-9a-f]{6}$/i.test(String(value || "").trim())
    ? String(value).trim().toLowerCase()
    : fallback;

export default function SceneConfigModal({ scene, canEdit = false, onUpload, onSave, onClose }) {
  const { t } = useTranslation();
  const { shaded, headerDoubleClickProps } = useWindowShade();
  const [tab, setTab] = useState("basic");
  const [draft, setDraft] = useState(() => ({ ...DEFAULTS, ...scene }));
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [aspectLocked, setAspectLocked] = useState(false);
  const [naturalSize, setNaturalSize] = useState(null);
  const aspectRatio = useMemo(() => {
    const width = Number(draft.width) || DEFAULTS.width;
    const height = Number(draft.height) || DEFAULTS.height;
    return width / height;
  }, [draft.width, draft.height]);

  useEffect(() => {
    const settings = { ...DEFAULTS, ...(scene || {}) };
    settings.gridColor = hexColor(settings.gridColor, DEFAULTS.gridColor);
    settings.backgroundColor = hexColor(settings.backgroundColor, DEFAULTS.backgroundColor);
    setDraft(settings);
    setTab("basic");
    setError("");
    setNaturalSize(null);
    // Same-scene directory broadcasts must not overwrite edits in progress.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene?.id]);

  const set = (key, value) => setDraft((current) => ({ ...current, [key]: value }));

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || typeof onUpload !== "function") return;
    setUploading(true);
    setError("");
    try {
      const uploaded = await onUpload(file);
      if (uploaded?.url) set("img", uploaded.url);
    } catch (uploadError) {
      setError(uploadError.message || t("PF2E.Platform.Scene.UploadFailed", "Image upload failed."));
    } finally {
      setUploading(false);
    }
  };

  const submit = (event) => {
    event.preventDefault();
    if (!canEdit || typeof onSave !== "function") return;
    onSave({
      name: String(draft.name || "").trim(),
      img: String(draft.img || "").trim() || null,
      gridType: ["square", "gridless", "hex-odd", "hex-even"].includes(draft.gridType) ? draft.gridType : DEFAULTS.gridType,
      gridSize: clamp(draft.gridSize, 20, 400, DEFAULTS.gridSize, true),
      gridDistance: clamp(draft.gridDistance, 1, 100, DEFAULTS.gridDistance),
      gridUnits: String(draft.gridUnits || "").slice(0, 16),
      gridLineWidth: clamp(draft.gridLineWidth, 1, 4, DEFAULTS.gridLineWidth, true),
      gridColor: hexColor(draft.gridColor, DEFAULTS.gridColor),
      gridAlpha: clamp(draft.gridAlpha, 0, 1, DEFAULTS.gridAlpha),
      width: clamp(draft.width, 200, 16000, DEFAULTS.width, true),
      height: clamp(draft.height, 200, 16000, DEFAULTS.height, true),
      padding: clamp(draft.padding, 0, 0.5, DEFAULTS.padding),
      offsetX: clamp(draft.offsetX, -4000, 4000, DEFAULTS.offsetX, true),
      offsetY: clamp(draft.offsetY, -4000, 4000, DEFAULTS.offsetY, true),
      backgroundColor: hexColor(draft.backgroundColor, DEFAULTS.backgroundColor),
    });
  };

  const title = t("PF2E.Platform.Scene.ConfigTitle", "Scene Configuration");
  const fieldLabel = (label, child, className = "") => (
    <label className={`scene-config-field ${className}`}>
      <span className="scene-config-field__label">{label}</span>
      {child}
    </label>
  );
  const colorRow = (key, fallback, label) => (
    <span className="scene-config-color-row">
      <input
        className="scene-config-color-picker"
        type="color"
        value={hexColor(draft[key], fallback)}
        disabled={!canEdit}
        aria-label={label}
        onChange={(event) => set(key, event.target.value)}
      />
      <input
        className="ui-input"
        value={draft[key] || ""}
        maxLength={7}
        disabled={!canEdit}
        aria-label={label + " HEX"}
        onChange={(event) => set(key, event.target.value)}
      />
    </span>
  );
  const numeric = (key, min, max, step = 1, extra = {}) => (
    <input
      className="ui-input"
      type="number"
      min={min}
      max={max}
      step={step}
      value={draft[key] ?? DEFAULTS[key]}
      disabled={!canEdit}
      onChange={(event) => set(key, event.target.value === "" ? "" : Number(event.target.value))}
      {...extra}
    />
  );

  return (
    <ModalShell
      title={title}
      icon="settings"
      onClose={onClose}
      wide
      className="scene-config-shell"
      shaded={shaded}
      headerProps={headerDoubleClickProps}
      footer={(
        <>
          <button type="button" className="ui-button" onClick={onClose}>
            {t("PF2E.Platform.Scene.ConfigCancel", "Cancel")}
          </button>
          <button
            type="submit"
            form="scene-config-form"
            className="ui-button ui-button--primary"
            disabled={!canEdit || uploading}
          >
            {t("PF2E.Platform.Scene.ConfigSave", "Save")}
          </button>
        </>
      )}
    >
      <form id="scene-config-form" className="scene-config-modal" onSubmit={submit}>
        <nav className="scene-config-tabs" aria-label={title}>
          <button type="button" className={tab === "basic" ? "is-active" : ""} onClick={() => setTab("basic")}>
            {t("PF2E.Platform.Scene.ConfigBasicTab", "Basic")}
          </button>
          <button type="button" className={tab === "grid" ? "is-active" : ""} onClick={() => setTab("grid")}>
            {t("PF2E.Platform.Scene.ConfigGridTab", "Grid")}
          </button>
        </nav>

        {tab === "basic" ? (
          <div className="scene-config-page">
            <div className="scene-config-preview">
              {draft.img ? (
                <img
                  src={draft.img}
                  alt=""
                  onLoad={(event) => setNaturalSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
                  onError={() => setNaturalSize(null)}
                />
              ) : <span>{t("PF2E.Platform.Scene.ConfigNoImage", "No image")}</span>}
            </div>
            {fieldLabel(t("PF2E.Platform.Scene.ConfigName", "Scene Name"),
              <input className="ui-input" value={draft.name || ""} maxLength={120} disabled={!canEdit} onChange={(event) => set("name", event.target.value)} />)}
            {fieldLabel(t("PF2E.Platform.Scene.ConfigImage", "Background Image"),
              <>
                <span className="scene-config-image-row">
                  <input className="ui-input" value={draft.img || ""} placeholder="/uploads/map.png" disabled={!canEdit || uploading} onChange={(event) => set("img", event.target.value)} />
                  <label className="ui-button scene-config-upload">
                    {uploading ? "…" : t("PF2E.Platform.Scene.ConfigUpload", "Upload File")}
                    <input type="file" accept="image/png,image/jpeg" hidden disabled={!canEdit || uploading} onChange={handleFile} />
                  </label>
                </span>
              </>)}
            {fieldLabel(t("PF2E.Platform.Scene.ConfigBackgroundColor", "Background Color Outside Map"),
              colorRow("backgroundColor", DEFAULTS.backgroundColor, t("PF2E.Platform.Scene.ConfigBackgroundColor", "Background Color Outside Map")))}

            <div className="scene-config-field-row scene-config-dimensions">
              {fieldLabel(t("PF2E.Platform.Scene.ConfigWidth", "Width (px)"), numeric("width", 200, 16000, 1, {
                onChange: (event) => {
                  const width = event.target.value === "" ? "" : Number(event.target.value);
                  setDraft((current) => ({
                    ...current,
                    width,
                    ...(aspectLocked && Number.isFinite(Number(width)) ? { height: Math.round(Number(width) / aspectRatio) } : {}),
                  }));
                },
              }))}
              <button
                type="button"
                className={`scene-config-lock${aspectLocked ? " is-active" : ""}`}
                title={t("PF2E.Platform.Scene.ConfigAspectLock", "Lock Aspect Ratio")}
                aria-label={t("PF2E.Platform.Scene.ConfigAspectLock", "Lock Aspect Ratio")}
                aria-pressed={aspectLocked}
                disabled={!canEdit}
                onClick={() => setAspectLocked((locked) => !locked)}
              >🔗</button>
              {fieldLabel(t("PF2E.Platform.Scene.ConfigHeight", "Height (px)"), numeric("height", 200, 16000, 1, {
                onChange: (event) => {
                  const height = event.target.value === "" ? "" : Number(event.target.value);
                  setDraft((current) => ({
                    ...current,
                    height,
                    ...(aspectLocked && Number.isFinite(Number(height)) ? { width: Math.round(Number(height) * aspectRatio) } : {}),
                  }));
                },
              }))}
              <button
                type="button"
                className="ui-button scene-config-image-dimensions"
                disabled={!canEdit || !naturalSize}
                onClick={() => {
                  if (naturalSize) setDraft((current) => ({ ...current, width: naturalSize.width, height: naturalSize.height }));
                }}
              >{t("PF2E.Platform.Scene.ConfigImageDimensions", "From Image")}</button>
            </div>
            {aspectLocked ? (
              <div className="scene-config-aspect-hint">{Math.round(aspectRatio * 1000) / 1000}:1</div>
            ) : null}

            {fieldLabel(`${t("PF2E.Platform.Scene.ConfigPadding", "Image Padding")} · ${Math.round(Number(draft.padding || 0) * 100)}%`,
              <input className="scene-config-range" type="range" min="0" max="0.5" step="0.05" value={draft.padding ?? 0} disabled={!canEdit} onChange={(event) => set("padding", Number(event.target.value))} />,
              "scene-config-field--range")}
            <div className="scene-config-field-row">
              {fieldLabel(t("PF2E.Platform.Scene.ConfigOffsetX", "X (px)"), numeric("offsetX", -4000, 4000))}
              {fieldLabel(t("PF2E.Platform.Scene.ConfigOffsetY", "Y (px)"), numeric("offsetY", -4000, 4000))}
            </div>
          </div>
        ) : (
          <div className="scene-config-page">
            {fieldLabel(t("PF2E.Platform.Scene.ConfigGridType", "Grid Type"),
              <select className="ui-input" value={draft.gridType || DEFAULTS.gridType} disabled={!canEdit} onChange={(event) => set("gridType", event.target.value)}>
                <option value="square">{t("PF2E.Platform.Scene.GridSquare", "Square")}</option>
                <option value="gridless">{t("PF2E.Platform.Scene.Gridless", "Gridless")}</option>
                <option value="hex-odd">{t("PF2E.Platform.Scene.GridHexOdd", "Hexagonal — Odd")}</option>
                <option value="hex-even">{t("PF2E.Platform.Scene.GridHexEven", "Hexagonal — Even")}</option>
              </select>)}
            {fieldLabel(t("PF2E.Platform.Scene.ConfigGridSize", "Grid Size (px)"), numeric("gridSize", 20, 400))}
            <div className="scene-config-field-row">
              {fieldLabel(t("PF2E.Platform.Scene.ConfigGridDistance", "Distance"), numeric("gridDistance", 1, 100, "any"))}
              {fieldLabel(t("PF2E.Platform.Scene.ConfigGridUnits", "Units"),
                <input className="ui-input" value={draft.gridUnits ?? DEFAULTS.gridUnits} maxLength={16} disabled={!canEdit} onChange={(event) => set("gridUnits", event.target.value.slice(0, 16))} />)}
            </div>
            {fieldLabel(t("PF2E.Platform.Scene.ConfigGridLineWidth", "Grid Line Width (px)"),
              <select className="ui-input" value={draft.gridLineWidth ?? DEFAULTS.gridLineWidth} disabled={!canEdit} onChange={(event) => set("gridLineWidth", Number(event.target.value))}>
                {[1, 2, 3, 4].map((width) => <option value={width} key={width}>{width} px</option>)}
              </select>)}
            {fieldLabel(t("PF2E.Platform.Scene.ConfigGridColor", "Grid Color"),
              colorRow("gridColor", DEFAULTS.gridColor, t("PF2E.Platform.Scene.ConfigGridColor", "Grid Color")))}
            {fieldLabel(`${t("PF2E.Platform.Scene.ConfigGridAlpha", "Grid Opacity")} · ${Math.round(Number(draft.gridAlpha ?? DEFAULTS.gridAlpha) * 100)}%`,
              <input className="scene-config-range" type="range" min="0" max="1" step="0.05" value={draft.gridAlpha ?? DEFAULTS.gridAlpha} disabled={!canEdit} onChange={(event) => set("gridAlpha", Number(event.target.value))} />,
              "scene-config-field--range")}
          </div>
        )}

        {error ? <p className="directory-panel__error" role="alert">{error}</p> : null}
      </form>
    </ModalShell>
  );
}
