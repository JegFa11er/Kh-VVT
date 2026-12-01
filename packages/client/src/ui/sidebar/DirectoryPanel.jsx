import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { formatMessage, useTranslation } from "../i18n.js";
import { handleIconError, PLACEHOLDER_IMAGE, resolveIconPath } from "../icon-resolver.js";
import { useStore } from "../StoreContext.jsx";
import {
  ACTOR_TOKEN_PAYLOAD_TYPE,
  COMPENDIUM_PAYLOAD_TYPE,
  canAcceptDrag,
  readDragPayload,
  setDragPayload,
} from "../drag-payloads.js";
import { confirmAction } from "../overlays/dialog-service.js";
import { canEditActor, canViewActor } from "../permissions.js";
import { showToast } from "../toast.js";
import OwnershipModal from "./OwnershipModal.jsx";
import SceneConfigModal from "./SceneConfigModal.jsx";
import UiIcon from "../icons/UiIcon.jsx";
import DirectoryItemModal from "../windows/DirectoryItemModal.jsx";

const DEFAULT_FOLDER_COLOR = "#3a4356";
const FOLDER_COLOR_PALETTE = [
  "#e88d4f", "#e03131", "#a61e4d", "#862e9c", "#5f3dc4", "#364fc7",
  "#1971c2", "#0c8599", "#099268", "#2f9e44", "#8c6d1f", "#495057",
];
const DIRECTORY_REORDER_MIME = "application/x-pf2e-dir-reorder";

const DIRECTORY_CONFIG = {
  scenes: {
    icon: "map",
    titleKey: "PF2E.Platform.Directory.Scenes",
    titleFallback: "Scenes",
    createLabelKey: "PF2E.Platform.Directory.CreateScene",
    createLabelFallback: "Create Scene",
    createTitleKey: "PF2E.Platform.Directory.CreateScene",
    createTitleFallback: "Create Scene",
    searchKey: "PF2E.Platform.Directory.SearchScenes",
    searchFallback: "Search scenes…",
    emptyKey: "PF2E.Platform.Directory.EmptyScenes",
    emptyFallback: "No scenes yet.",
  },
  actors: {
    icon: "user",
    titleKey: "PF2E.Platform.Directory.Actors",
    titleFallback: "Actors",
    createLabelKey: "PF2E.Platform.Directory.CreateActor",
    createLabelFallback: "Create Actor",
    createTitleKey: "PF2E.Platform.Directory.CreateActor",
    createTitleFallback: "Create Actor",
    searchKey: "PF2E.Platform.Directory.SearchActors",
    searchFallback: "Search actors…",
    emptyKey: "PF2E.Platform.Directory.EmptyActors",
    emptyFallback: "No actors yet.",
  },
  items: {
    icon: "package",
    titleKey: "PF2E.Platform.Directory.Items",
    titleFallback: "Items",
    createLabelKey: "PF2E.Platform.Directory.CreateItem",
    createLabelFallback: "Create Item",
    createTitleKey: "PF2E.Platform.Directory.CreateItem",
    createTitleFallback: "Create Item",
    searchKey: "PF2E.Platform.Directory.SearchItems",
    searchFallback: "Search items…",
    emptyKey: "PF2E.Platform.Directory.EmptyItems",
    emptyFallback: "No items yet.",
  },
  journals: {
    icon: "book",
    titleKey: "PF2E.Platform.Directory.Journals",
    titleFallback: "Journals",
    createLabelKey: "PF2E.Platform.Directory.CreateJournal",
    createLabelFallback: "Create Journal Entry",
    createTitleKey: "PF2E.Platform.Directory.CreateJournal",
    createTitleFallback: "Create Journal Entry",
    searchKey: "PF2E.Platform.Directory.SearchJournals",
    searchFallback: "Search journals…",
    emptyKey: "PF2E.Platform.Directory.EmptyJournals",
    emptyFallback: "No journal entries yet.",
  },
};

function localizeDirectoryConfig(config, t) {
  return {
    ...config,
    title: t(config.titleKey, config.titleFallback),
    createLabel: t(config.createLabelKey, config.createLabelFallback),
    createTitle: t(config.createTitleKey, config.createTitleFallback),
    searchPlaceholder: t(config.searchKey, config.searchFallback),
    emptyLabel: t(config.emptyKey, config.emptyFallback),
  };
}

/**
 * Read the actor level defensively. Older worlds store it at the directory
 * entry root, while imported Foundry data can only carry the nested
 * `system.details.level.value` path. A missing level must never break the
 * directory render.
 */
function actorLevel(entry) {
  const nestedLevel = entry?.system?.details?.level;
  const rawLevel =
    entry?.level !== undefined && entry?.level !== null
      ? entry.level
      : nestedLevel !== null && typeof nestedLevel === "object"
        ? nestedLevel.value
        : nestedLevel;
  const level = Number(rawLevel);
  return Number.isFinite(level) ? level : 1;
}

function actorSubtitle(entry, t) {
  const level = actorLevel(entry);
  if (entry?.actorType === "npc") {
    return formatMessage(
      t("PF2E.Platform.Directory.CreatureLevel", "Creature {level}"),
      { level },
    );
  }
  if (entry?.actorType === "hazard") {
    return formatMessage(
      t("PF2E.Platform.Directory.HazardLevel", "Hazard {level}"),
      { level },
    );
  }
  return formatMessage(
    t("PF2E.Platform.Directory.LevelSuffix", "Level {level}"),
    { level },
  );
}

function entrySubtitle(kind, entry, t) {
  if (kind === "actors") {
    return actorSubtitle(entry, t);
  }
  if (kind === "items") {
    return entry?.itemType || t("PF2E.Platform.Directory.Item", "Item");
  }
  if (kind === "scenes") {
    return t("PF2E.Platform.Directory.Scene", "Scene");
  }
  if (kind === "journals") {
    const count = Array.isArray(entry?.pages) ? entry.pages.length : 0;
    return count === 0
      ? t("PF2E.Platform.Directory.NoPages", "No pages")
      : count + " " + t("PF2E.Platform.Directory.Pages", "pages");
  }
  return "";
}

function FolderModal({ folder, onCancel, onCreate, onSave, t }) {
  const [name, setName] = useState(folder?.name || "");
  const [color, setColor] = useState(folder?.color || "");
  const [sortMode, setSortMode] = useState(folder?.sortMode || "manual");

  const submit = (event) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed === "") {
      return;
    }
    (folder ? onSave : onCreate)({
      name: trimmed,
      color: /^#[0-9a-fA-F]{6}$/.test(color) ? color : null,
      sortMode,
    });
  };

  return createPortal(
    <div className="modal-backdrop" role="presentation">
      <form
        className="modal-window directory-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="folder-modal-title"
        onSubmit={submit}
      >
        <header className="modal-window__header">
          <h2 className="modal-window__title" id="folder-modal-title">
            <UiIcon name="folder" size={14} /> {folder
              ? t("PF2E.Platform.Directory.EditFolder", "Edit folder")
              : t("PF2E.Platform.Directory.CreateFolder", "Create Folder")}
          </h2>
        </header>
        <div className="modal-window__body">
          <label className="modal-field">
            <span className="modal-field__label">
              {t("PF2E.Platform.Common.Name", "Name")}
            </span>
            <input
              className="ui-input"
              value={name}
              autoFocus
              placeholder={t(
                "PF2E.Platform.Directory.FolderNamePlaceholder",
                "Folder name",
              )}
              onChange={(event) => setName(event.target.value)}
            />
          </label>

          <label className="modal-field">
            <span className="modal-field__label">
              {t("PF2E.Platform.Directory.ColorHex", "Color (HEX)")}
            </span>
            <span className="modal-color-controls">
              <span className="modal-color-row">
              <input
                type="color"
                className="modal-color-picker"
                value={/^#[0-9a-fA-F]{6}$/.test(color) ? color : DEFAULT_FOLDER_COLOR}
                onChange={(event) => setColor(event.target.value)}
                aria-label={t(
                  "PF2E.Platform.Directory.FolderColor",
                  "Folder color",
                )}
              />
              <input
                className="ui-input modal-color-hex"
                value={color}
                maxLength={7}
                placeholder={t("PF2E.Platform.Directory.DefaultFolderColor", "Default")}
                onChange={(event) => setColor(event.target.value)}
              />
              </span>
              <span className="modal-color-palette" role="group" aria-label={t("PF2E.Platform.Directory.QuickColors", "Quick colors")}>
                {FOLDER_COLOR_PALETTE.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    className="modal-color-swatch"
                    style={{ backgroundColor: swatch }}
                    aria-label={swatch}
                    aria-pressed={color.toLowerCase() === swatch}
                    onClick={() => setColor(swatch)}
                  />
                ))}
              </span>
              <button type="button" className="ui-button modal-color-reset" onClick={() => setColor("")}>
                {t("PF2E.Platform.Directory.ResetFolderColor", "Reset color")}
              </button>
            </span>
          </label>

          <fieldset className="directory-radio-group">
            <legend className="modal-field__label">
              {t("PF2E.Platform.Directory.Sort", "Sorting")}
            </legend>
            <label className="directory-radio">
              <input
                type="radio"
                name="folder-sort"
                value="alpha"
                checked={sortMode === "alpha"}
                onChange={() => setSortMode("alpha")}
              />
              {t("PF2E.Platform.Directory.SortAlpha", "Alphabetical")}
            </label>
            <label className="directory-radio">
              <input
                type="radio"
                name="folder-sort"
                value="manual"
                checked={sortMode === "manual"}
                onChange={() => setSortMode("manual")}
              />
              {t("PF2E.Platform.Directory.SortManual", "Manual order")}
            </label>
          </fieldset>
        </div>
        <footer className="modal-window__footer">
          <button type="button" className="ui-button" onClick={onCancel}>
            {t("PF2E.Platform.Common.Cancel", "Cancel")}
          </button>
          <button
            type="submit"
            className="ui-button ui-button--primary"
            disabled={name.trim() === ""}
          >
            {folder
              ? t("PF2E.Platform.Common.Save", "Save")
              : t("PF2E.Platform.Directory.CreateFolder", "Create Folder")}
          </button>
        </footer>
      </form>
    </div>,
    document.body,
  );
}

function CreateEntryModal({ kind, folders, initialFolderId, onCancel, onCreate, t }) {
  const config = DIRECTORY_CONFIG[kind];
  const [name, setName] = useState("");
  const [folderId, setFolderId] = useState(initialFolderId || "");
  const [actorType, setActorType] = useState("character");
  const [itemType, setItemType] = useState("misc");

  const submit = (event) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed === "") {
      return;
    }
    const data = {
      name: trimmed,
      folderId: folderId || null,
    };
    if (kind === "actors") {
      data.actorType = actorType;
      data.level = 1;
    }
    if (kind === "items") {
      data.itemType = itemType;
    }
    onCreate(data);
  };

  return createPortal(
    <div className="modal-backdrop" role="presentation">
      <form
        className="modal-window directory-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-entry-title"
        onSubmit={submit}
      >
        <header className="modal-window__header">
          <h2 className="modal-window__title" id="create-entry-title">
            <UiIcon name={config.icon} size={14} /> {config.createTitle}
          </h2>
        </header>
        <div className="modal-window__body">
          <label className="modal-field">
            <span className="modal-field__label">
              {t("PF2E.Platform.Common.Name", "Name")}
            </span>
            <input
              className="ui-input"
              value={name}
              autoFocus
              placeholder={t("PF2E.Platform.Common.Name", "Name")}
              onChange={(event) => setName(event.target.value)}
            />
          </label>

          {kind === "actors" ? (
            <label className="modal-field">
              <span className="modal-field__label">
                {t("PF2E.Platform.Directory.Type", "Type")}
              </span>
              <select
                className="ui-input"
                value={actorType}
                onChange={(event) => setActorType(event.target.value)}
              >
                <option value="character">
                  {t(
                    "PF2E.Platform.Directory.PlayerCharacter",
                    "Player Character",
                  )}
                </option>
                <option value="npc">
                  {t("PF2E.Platform.Directory.GmCharacter", "GM Character")}
                </option>
                <option value="hazard">
                  {t("PF2E.Platform.Directory.Hazard", "Hazard")}
                </option>
              </select>
            </label>
          ) : null}

          {kind === "items" ? (
            <label className="modal-field">
              <span className="modal-field__label">
                {t("PF2E.Platform.Directory.ItemType", "Item type")}
              </span>
              <select
                className="ui-input"
                value={itemType}
                onChange={(event) => setItemType(event.target.value)}
              >
                <option value="weapon">
                  {t("PF2E.Platform.Option.ItemType.Weapon", "Weapon")}
                </option>
                <option value="armor">
                  {t("PF2E.Platform.Option.ItemType.Armor", "Armor")}
                </option>
                <option value="equipment">
                  {t("PF2E.Platform.Option.ItemType.Equipment", "Equipment")}
                </option>
                <option value="consumable">
                  {t("PF2E.Platform.Option.ItemType.Consumable", "Consumable")}
                </option>
                <option value="treasure">
                  {t("PF2E.Platform.Option.ItemType.Treasure", "Treasure")}
                </option>
                <option value="misc">
                  {t("PF2E.Platform.Directory.Misc", "Miscellaneous")}
                </option>
              </select>
            </label>
          ) : null}

          <label className="modal-field">
            <span className="modal-field__label">
              {t("PF2E.Platform.Common.Folder", "Folder")}
            </span>
            <select
              className="ui-input"
              value={folderId}
              onChange={(event) => setFolderId(event.target.value)}
            >
              <option value="">
                {t("PF2E.Platform.Directory.RootFolder", "Root")}
              </option>
              {folders.map((folder) => (
                <option key={folder.id} value={folder.id}>
                  {folder.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <footer className="modal-window__footer">
          <button type="button" className="ui-button" onClick={onCancel}>
            {t("PF2E.Platform.Common.Cancel", "Cancel")}
          </button>
          <button
            type="submit"
            className="ui-button ui-button--primary"
            disabled={name.trim() === ""}
          >
            {t("PF2E.Platform.Common.Create", "Create")}
          </button>
        </footer>
      </form>
    </div>,
    document.body,
  );
}

function EntryRow({
  kind,
  entry,
  t,
  onOpenJournal,
  onOpenActor,
  onActorContextMenu,
  onSceneContextMenu,
  activeSceneId,
  viewedSceneId,
  onActivateScene,
  onConfigureScene,
  canConfigureScene = false,
  canDragActor = false,
  canViewActorEntry = true,
  onOpenItem,
  onDirectoryDragStart,
  onDirectoryDragOver,
  onDirectoryDrop,
  onDirectoryDragEnd,
  dropPosition = null,
}) {
  const handleDragStart = (event) => {
    if (typeof onDirectoryDragStart === "function") {
      onDirectoryDragStart(event, entry);
    }
    if (kind === "actors" && canDragActor) {
      setDragPayload(event, {
        type: ACTOR_TOKEN_PAYLOAD_TYPE,
        actorId: entry?.id,
        name: entry?.name || "",
        img: entry?.img || null,
      }, "copyMove");
    } else if (kind === "items") {
      setDragPayload(event, {
        type: COMPENDIUM_PAYLOAD_TYPE,
        category: "directory-items",
        entry,
      }, "copyMove");
    }
  };
  const reorderClass = dropPosition
    ? " directory-entry--drop-" + dropPosition
    : "";
  if (kind === "scenes") {
    const isActive = entry.id === activeSceneId;
    const isViewed = entry.id === viewedSceneId;
    const activate = () => {
      if (typeof onActivateScene === "function") {
        onActivateScene(entry.id);
      }
    };
    return (
      <div
        className={
          "directory-scene-card" + reorderClass +
          (isActive ? " directory-scene-card--active" : "") +
          (isViewed ? " directory-scene-card--viewed" : "")
        }
        title={entry.name}
        draggable
        onDragStart={handleDragStart}
        onDragOver={onDirectoryDragOver}
        onDrop={onDirectoryDrop}
        onDragEnd={onDirectoryDragEnd}
        role="button"
        tabIndex={0}
        aria-pressed={isActive}
        onClick={activate}
        onContextMenu={(event) => {
          if (typeof onSceneContextMenu === "function") {
            onSceneContextMenu(event, entry);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            activate();
          }
        }}
      >
        <img
          className="directory-scene-card__image"
          src={entry.img || PLACEHOLDER_IMAGE}
          alt=""
          loading="lazy"
          onError={(event) => {
            event.currentTarget.src = PLACEHOLDER_IMAGE;
          }}
        />
        <span className="directory-scene-card__body">
          <span className="directory-scene-card__name">{entry.name}</span>
          <span className="directory-scene-card__meta">
            {isViewed
              ? t(
                  "PF2E.Platform.Scene.Viewing",
                  "Viewing scene (GM only)",
                )
              : isActive
                ? t("PF2E.Platform.Scene.Active", "Active scene")
                : entry.folderId
                  ? t("PF2E.Platform.Scene.InFolder", "In folder")
                  : t("PF2E.Platform.Directory.Scene", "Scene")}
          </span>
        </span>
        <button
          type="button"
          className="ui-button directory-scene-card__configure"
          title={formatMessage(
            t("PF2E.Platform.Scene.Configure", 'Configure scene "{name}"'),
            { name: entry.name },
          )}
          aria-label={formatMessage(
            t(
              "PF2E.Platform.Scene.ConfigureAria",
              "Configure scene {name}",
            ),
            { name: entry.name },
          )}
          hidden={!canConfigureScene}
          onClick={(event) => {
            event.stopPropagation();
            if (typeof onConfigureScene === "function") {
              onConfigureScene(entry);
            }
          }}
        >
          ⚙
        </button>
        <button
          type="button"
          className="ui-button directory-scene-card__activate"
          title={
            isActive
              ? formatMessage(
                  t(
                    "PF2E.Platform.Scene.AlreadyActive",
                    '"{name}" is already active',
                  ),
                  { name: entry.name },
                )
              : formatMessage(
                  t(
                    "PF2E.Platform.Scene.Activate",
                    'Activate scene "{name}"',
                  ),
                  { name: entry.name },
                )
          }
          aria-label={
            isActive
              ? formatMessage(
                  t(
                    "PF2E.Platform.Scene.AlreadyActiveAria",
                    "Scene {name} is already active",
                  ),
                  { name: entry.name },
                )
              : formatMessage(
                  t(
                    "PF2E.Platform.Scene.ActivateAria",
                    "Activate scene {name}",
                  ),
                  { name: entry.name },
                )
          }
          onClick={(event) => {
            event.stopPropagation();
            activate();
          }}
        >
          {isActive
            ? t("PF2E.Platform.Scene.ActiveBadge", "✓ Active")
            : t("PF2E.Platform.Scene.ActivateButton", "Activate")}
        </button>
      </div>
    );
  }

  const isJournal = kind === "journals";
  const isActor = kind === "actors";
  const isItem = kind === "items";
  const entryId = entry?.id;
  const entryName = entry?.name || "";
  const openEntry = isJournal
    ? () => onOpenJournal(entryId)
    : isItem && typeof onOpenItem === "function"
      ? () => onOpenItem(entry)
    : isActor && typeof onOpenActor === "function"
      ? () => onOpenActor(entryId)
      : undefined;
  return (
    <button
      type="button"
      className={
        "directory-entry" +
        reorderClass +
        (isJournal ? " directory-entry--journal" : "") +
        (isActor ? " directory-entry--actor" : "") +
        (isItem ? " directory-entry--item" : "") +
        (isActor && canDragActor ? " directory-entry--draggable" : "") +
        (isActor && !canViewActorEntry ? " directory-entry--locked" : "")
      }
      title={
        isActor
          ? entryName +
            (!canViewActorEntry
              ? " — " + t("PF2E.Platform.Sidebar.AccessDenied", "Access denied")
              : canDragActor
                ? " — " +
                  t(
                    "PF2E.Platform.Directory.DragActorHint",
                    "drag onto the canvas to create a token; right-click for the menu",
                  )
                : " — " +
                  t(
                    "PF2E.Platform.Directory.ReadOnlyHint",
                    "sheet is read-only",
                  ))
          : entryName
      }
      onClick={openEntry}
      draggable
      onDragStart={handleDragStart}
      onDragOver={onDirectoryDragOver}
      onDrop={onDirectoryDrop}
      onDragEnd={onDirectoryDragEnd}
      onContextMenu={
        isActor && typeof onActorContextMenu === "function"
          ? (event) => onActorContextMenu(event, entry)
          : undefined
      }
    >
      <span className="directory-entry__icon" aria-hidden="true">
        {entry?.img ? (
          <img
            src={resolveIconPath(entry.img, {
              type: isActor
                ? entry.actorType || entry.type || "character"
                : entry.type || "equipment",
              traits: entry.traits,
            })}
            alt=""
            loading="lazy"
            onError={handleIconError}
          />
        ) : kind === "actors" ? (
          entry?.actorType === "hazard" ? (
            <UiIcon name="alert" size={17} />
          ) : entry?.actorType === "npc" ? (
            <UiIcon name="skull" size={17} />
          ) : (
            <UiIcon name="user" size={17} />
          )
        ) : kind === "items" ? (
          <UiIcon name="package" size={17} />
        ) : (
          <UiIcon name="book" size={17} />
        )}
      </span>
      <span className="directory-entry__body">
        <span className="directory-entry__name">{entryName}</span>
        <span className="directory-entry__meta">
          {entrySubtitle(kind, entry, t)}
        </span>
      </span>
      {isJournal || isActor ? (
        <span className="directory-entry__open" aria-hidden="true">
          ↗
        </span>
      ) : null}
    </button>
  );
}

/**
 * Shared Foundry-style directory tree used by Scenes, Actors, Items and
 * Journals. Folders carry their own colour and sort mode; each folder header
 * has a "+" shortcut that pre-selects that folder in the creation modal.
 */
export default function DirectoryPanel({ kind, onOpenJournal, onOpenActor }) {
  const {
    directories,
    networkClient,
    activeSceneId,
    viewedSceneId,
    setViewedSceneId,
    myUserId,
    activeRole,
  } = useStore();
  const { t, language } = useTranslation();
  const config = useMemo(
    () => localizeDirectoryConfig(DIRECTORY_CONFIG[kind], t),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kind, language],
  );
  const directory = useMemo(() => {
    const source = directories?.[kind];
    return {
      folders: Array.isArray(source?.folders) ? source.folders : [],
      entries: Array.isArray(source?.entries) ? source.entries : [],
    };
  }, [directories, kind]);
  const [search, setSearch] = useState("");
  const [collapsedFolders, setCollapsedFolders] = useState(() => new Set());
  const [createState, setCreateState] = useState(null);
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState(null);
  const [dropIndicator, setDropIndicator] = useState(null);
  const [dropActive, setDropActive] = useState(false);
  const [error, setError] = useState("");
  const [actorMenu, setActorMenu] = useState(null);
  const [sceneMenu, setSceneMenu] = useState(null);
  const [ownershipActor, setOwnershipActor] = useState(null);
  const [sceneConfig, setSceneConfig] = useState(null);
  const [editingItem, setEditingItem] = useState(null);
  const menuRef = useRef(null);
  const sceneMenuRef = useRef(null);
  const directoryDragPayloadRef = useRef(null);
  const fileInputRef = useRef(null);
  const sceneImportRef = useRef(null);
  const importTargetRef = useRef(null);
  const sceneImportTargetRef = useRef(null);

  useEffect(() => {
    const resetDrag = () => {
      setDropActive(false);
      setDropIndicator(null);
      directoryDragPayloadRef.current = null;
    };
    window.addEventListener("dragend", resetDrag);
    window.addEventListener("drop", resetDrag);
    return () => {
      window.removeEventListener("dragend", resetDrag);
      window.removeEventListener("drop", resetDrag);
    };
  }, []);

  useEffect(() => {
    if (!actorMenu && !sceneMenu) {
      return undefined;
    }
    const handlePointerDown = (event) => {
      if (menuRef.current && menuRef.current.contains(event.target)) {
        return;
      }
      if (sceneMenuRef.current && sceneMenuRef.current.contains(event.target)) {
        return;
      }
      setActorMenu(null);
      setSceneMenu(null);
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setActorMenu(null);
        setSceneMenu(null);
      }
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [actorMenu, sceneMenu]);

  const query = search.trim().toLowerCase();
  const filteredEntries = useMemo(() => {
    if (query === "") {
      return directory.entries;
    }
    return directory.entries.filter((entry) =>
      String(entry.name || "").toLowerCase().includes(query),
    );
  }, [directory.entries, query]);

  const folders = useMemo(() => {
    const list = [...directory.folders];
    if (query !== "") {
      return list.filter(
        (folder) =>
          String(folder.name || "").toLowerCase().includes(query) ||
          filteredEntries.some((entry) => entry.folderId === folder.id),
      );
    }
    return list;
  }, [directory.folders, filteredEntries, query]);

  const unfiled = useMemo(() => {
    return filteredEntries.filter((entry) => !entry.folderId);
  }, [filteredEntries]);

  const entriesForFolder = (folder) => {
    return filteredEntries.filter((entry) => entry.folderId === folder.id);
  };

  const toggleFolder = (folderId) => {
    setCollapsedFolders((current) => {
      const next = new Set(current);
      if (next.has(folderId)) {
        next.delete(folderId);
      } else {
        next.add(folderId);
      }
      return next;
    });
  };

  /**
   * Report a failed directory mutation in all three places: the inline panel
   * error, a toast (the sidebar may be scrolled away or on another tab) and the
   * browser console for debugging.
   */
  const reportDirectoryError = (fallbackKey, fallbackText, requestError) => {
    const message =
      requestError && requestError.message
        ? requestError.message
        : t(fallbackKey, fallbackText);
    setError(message);
    showToast(message, { kind: "error" });
    if (typeof console !== "undefined" && typeof console.error === "function") {
      console.error("[pf2e] directory request failed:", requestError || message);
    }
    return message;
  };

  const requireClient = () => {
    if (!networkClient || networkClient.connected === false) {
      const message = t(
        "PF2E.Platform.Directory.NoConnection",
        "No connection to the server.",
      );
      setError(message);
      showToast(message, { kind: "error" });
      if (typeof console !== "undefined" && typeof console.error === "function") {
        console.error("[pf2e] directory request failed: " + message);
      }
      return false;
    }
    return true;
  };

  const createFolder = (data) => {
    setFolderModalOpen(false);
    if (!requireClient()) {
      return;
    }
    networkClient.createFolder(kind, data).catch((createError) => {
      reportDirectoryError(
        "PF2E.Platform.Directory.ErrorCreateFolder",
        "Failed to create the folder.",
        createError,
      );
    });
  };

  const createEntry = (data) => {
    setCreateState(null);
    if (!requireClient()) {
      return;
    }
    networkClient.createDirectoryEntry(kind, data).catch((createError) => {
      reportDirectoryError(
        "PF2E.Platform.Directory.ErrorCreateEntry",
        "Failed to create the entry.",
        createError,
      );
    });
  };

  // ------------------------------------------- Bestiary drop (Phase 9.2)

  const importMonster = async (entry) => {
    if (!entry || !entry.id) {
      return;
    }
    if (!requireClient()) {
      return;
    }
    const response = await fetch(
      "/api/compendiums/monsters/" +
        encodeURIComponent(entry.id) +
        "?lang=" +
        encodeURIComponent(language),
      { headers: { Accept: "application/json" } },
    );
    if (!response.ok) {
      throw new Error("HTTP " + response.status + " " + response.statusText);
    }
    const document = await response.json();
    const rawType = String(
      document.actorType || document.type || entry.actorType || entry.type || "npc",
    ).toLowerCase();
    const actorType = rawType === "hazard" ? "hazard" : "npc";
    const levelValue =
      document.system?.details?.level?.value ??
      document.level ??
      entry.level ??
      1;
    const level = Number.isFinite(Number(levelValue))
      ? Math.trunc(Number(levelValue))
      : 1;
    const system =
      document.system &&
      typeof document.system === "object" &&
      !Array.isArray(document.system)
        ? document.system
        : {};
    const items = Array.isArray(document?.items) ? document.items : [];
    const name = document.name || entry.name || "Monster";

    await networkClient.createDirectoryEntry("actors", {
      name,
      actorType,
      level,
      img: document.img || entry.img || null,
      system,
      items,
    });
    showToast(
      formatMessage(
        t(
          "PF2E.Platform.Directory.MonsterImported",
          'Bestiary entry "{name}" added to Actors.',
        ),
        { name },
      ),
    );
  };

  const handleDirectoryDragOver = (event) => {
    if (kind !== "actors" || !canAcceptDrag(event)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setDropActive(true);
  };

  const handleDirectoryDragLeave = (event) => {
    if (event.currentTarget.contains(event.relatedTarget)) {
      return;
    }
    setDropActive(false);
  };

  const handleDirectoryDrop = (event) => {
    setDropActive(false);
    if (kind !== "actors") {
      return;
    }
    const payload = readDragPayload(event.dataTransfer);
    if (!payload || payload.type !== COMPENDIUM_PAYLOAD_TYPE) {
      return;
    }
    if (payload.category !== "monsters" || !payload.entry) {
      return;
    }
    event.preventDefault();
    importMonster(payload.entry).catch((importError) => {
      reportDirectoryError(
        "PF2E.Platform.Directory.MonsterImportFailed",
        "Failed to import the Bestiary entry.",
        importError,
      );
    });
  };

  // ------------------------------------------------ actor permissions (6.1)

  const actorAccess = (entry) =>
    kind === "actors" ? canViewActor(entry, myUserId, activeRole) : true;

  const actorEdit = (entry) =>
    kind === "actors" ? canEditActor(entry, myUserId, activeRole) : false;

  const requestOpenActor = (actorId) => {
    const entry = (directory.entries || []).find((item) => item.id === actorId);
    if (!entry) {
      showToast(
        t(
          "PF2E.Platform.Sidebar.ActorNotSynced",
          "Actor is not synchronized yet.",
        ),
        { kind: "error" },
      );
      return;
    }
    if (!actorAccess(entry)) {
      showToast(t("PF2E.Platform.Sidebar.AccessDenied", "Access denied"), {
        kind: "error",
      });
      return;
    }
    if (typeof onOpenActor === "function") {
      onOpenActor(actorId);
    }
  };

  // ------------------------------------------------ actor context menu (5.5)

  const openActorContextMenu = (event, entry) => {
    if (kind !== "actors") {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const menuWidth = 232;
    const menuHeight = 5 * 38 + 12;
    setActorMenu({
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - menuWidth - 8)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - menuHeight - 8)),
      actorId: entry.id,
    });
  };

  const activeMenuActor = actorMenu
    ? (directory.entries || []).find((entry) => entry.id === actorMenu.actorId) ||
      null
    : null;

  // ---------------------------------------------------- scene context menu (6.8)

  const openSceneContextMenu = (event, entry) => {
    if (kind !== "scenes") {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const menuWidth = 236;
    const menuHeight = 7 * 34 + 12;
    setSceneMenu({
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - menuWidth - 8)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - menuHeight - 8)),
      sceneId: entry.id,
    });
  };

  const activeMenuScene = sceneMenu
    ? (directory.entries || []).find((entry) => entry.id === sceneMenu.sceneId) ||
      null
    : null;

  const viewScene = (entry) => {
    setSceneMenu(null);
    if (!entry || activeRole !== "gm") {
      return;
    }
    setViewedSceneId(entry.id);
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("pf2e:view-scene", {
          detail: { sceneId: entry.id, scene: entry },
        }),
      );
    }
  };

  const preloadScene = (entry) => {
    setSceneMenu(null);
    if (!entry || !requireClient()) {
      return;
    }
    networkClient.preloadScene(entry.id);
    showToast(
      formatMessage(
        t(
          "PF2E.Platform.Scene.Preloaded",
          'Scene "{name}" is preloading for all participants.',
        ),
        { name: entry.name },
      ),
    );
  };

  const sceneFilePayload = (entry) => ({
    name: entry.name,
    img: entry.img || null,
    gridSize: entry.gridSize,
    backgroundColor: entry.backgroundColor,
    folderId: entry.folderId || null,
    walls: Array.isArray(entry.walls) ? entry.walls : [],
    drawings: Array.isArray(entry.drawings) ? entry.drawings : [],
    lights: Array.isArray(entry.lights) ? entry.lights : [],
    tokens: Array.isArray(entry.tokens) ? entry.tokens : [],
  });

  const exportSceneData = (entry) => {
    setSceneMenu(null);
    if (!entry) {
      return;
    }
    const blob = new Blob([JSON.stringify(sceneFilePayload(entry), null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    const safeName =
      String(entry.name || "scene")
        .trim()
        .replace(/[^\w\u0400-\u04FF-]+/g, "-")
        .replace(/^-+|-+$/g, "") || "scene";
    anchor.href = url;
    anchor.download = safeName + ".scene.json";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const requestSceneImport = (entry) => {
    setSceneMenu(null);
    sceneImportTargetRef.current = entry || null;
    if (sceneImportRef.current) {
      sceneImportRef.current.value = "";
      sceneImportRef.current.click();
    }
  };

  const handleSceneImport = (event) => {
    const file = event.target.files && event.target.files[0];
    const entry = sceneImportTargetRef.current;
    event.target.value = "";
    sceneImportTargetRef.current = null;
    if (!file || !entry || !requireClient()) {
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ""));
        if (
          !parsed ||
          typeof parsed !== "object" ||
          Array.isArray(parsed)
        ) {
          throw new Error(
            t(
              "PF2E.Platform.Scene.ExportEmpty",
              "The file does not contain valid scene data.",
            ),
          );
        }
        const canvas = {
          walls: Array.isArray(parsed.walls) ? parsed.walls : [],
          drawings: Array.isArray(parsed.drawings) ? parsed.drawings : [],
          lights: Array.isArray(parsed.lights) ? parsed.lights : [],
          tokens: Array.isArray(parsed.tokens) ? parsed.tokens : [],
        };
        networkClient
          .updateSceneCanvas(entry.id, canvas)
          .then(() =>
            networkClient.updateScene(entry.id, {
              img: typeof parsed.img === "string" ? parsed.img : undefined,
              gridSize:
                parsed.gridSize === undefined ? undefined : parsed.gridSize,
              backgroundColor:
                typeof parsed.backgroundColor === "string"
                  ? parsed.backgroundColor
                  : undefined,
            }),
          )
          .then(() => {
            // Importing into the scene currently being previewed must refresh
            // the local Pixi canvas as well.
            if (viewedSceneId === entry.id && typeof window !== "undefined") {
              window.dispatchEvent(
                new CustomEvent("pf2e:view-scene", {
                  detail: {
                    sceneId: entry.id,
                    scene: Object.assign({}, entry, canvas, parsed),
                  },
                }),
              );
            }
          })
          .catch((importError) => {
            setError(
              importError.message ||
                t(
                  "PF2E.Platform.Scene.ImportFailed",
                  "Failed to import the scene.",
                ),
            );
          });
      } catch (importError) {
        setError(
          importError.message ||
            t(
              "PF2E.Platform.Scene.ImportFailed",
              "Failed to import the scene.",
            ),
        );
      }
    };
    reader.onerror = () => {
      setError(
        t("PF2E.Platform.Scene.ImportFailed", "Failed to import the scene."),
      );
    };
    reader.readAsText(file);
  };

  const copyScene = (entry) => {
    setSceneMenu(null);
    if (!entry || !requireClient()) {
      return;
    }
    const payload = sceneFilePayload(entry);
    payload.name =
      entry.name + t("PF2E.Platform.Scene.CopySuffix", " (Copy)");
    networkClient
      .createDirectoryEntry("scenes", payload)
      .then(() =>
        showToast(t("PF2E.Platform.Scene.Copied", "Scene duplicated.")),
      )
      .catch((copyError) => {
        reportDirectoryError(
          "PF2E.Platform.Directory.ErrorCopyScene",
          "Failed to duplicate the scene.",
          copyError,
        );
      });
  };

  const deleteScene = (entry) => {
    setSceneMenu(null);
    if (!entry || !requireClient()) {
      return;
    }
    confirmAction({
      title: t("PF2E.Platform.Scene.DeleteTitle", "Delete Scene"),
      message: formatMessage(
        t(
          "PF2E.Platform.Scene.DeleteMessage",
          'Delete scene "{name}"? All walls, drawings, lights and tokens on this scene will be lost.',
        ),
        { name: entry.name },
      ),
      confirmLabel: t("PF2E.Platform.Common.Delete", "Delete"),
      cancelLabel: t("PF2E.Platform.Common.Cancel", "Cancel"),
      danger: true,
    }).then((confirmed) => {
      if (!confirmed) {
        return;
      }
      networkClient
        .deleteDirectoryEntry("scenes", entry.id)
        .then(() => {
          if (viewedSceneId === entry.id) {
            setViewedSceneId(null);
            if (typeof window !== "undefined") {
              window.dispatchEvent(
                new CustomEvent("pf2e:view-scene", {
                  detail: { sceneId: null },
                }),
              );
            }
          }
          showToast(t("PF2E.Platform.Scene.Deleted", "Scene deleted."));
        })
        .catch((deleteError) => {
          setError(
            deleteError.message ||
              t(
                "PF2E.Platform.Scene.ImportFailed",
                "Failed to import the scene.",
              ),
          );
        });
    });
  };

  const exportActorData = (entry) => {
    setActorMenu(null);
    if (!entry) {
      return;
    }
    const payload = {
      system:
        entry.system !== null &&
        typeof entry.system === "object" &&
        !Array.isArray(entry.system)
          ? entry.system
          : {},
      items: Array.isArray(entry?.items) ? entry.items : [],
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    const safeName =
      String(entry.name || "actor")
        .trim()
        .replace(/[^\w\u0400-\u04FF-]+/g, "-")
        .replace(/^-+|-+$/g, "") || "actor";
    anchor.href = url;
    anchor.download = safeName + ".json";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const requestActorImport = (entry) => {
    setActorMenu(null);
    importTargetRef.current = entry || null;
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
      fileInputRef.current.click();
    }
  };

  const handleActorImport = (event) => {
    const file = event.target.files && event.target.files[0];
    const entry = importTargetRef.current;
    event.target.value = "";
    importTargetRef.current = null;
    if (!file || !entry || !requireClient()) {
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ""));
        const data =
          parsed && parsed.actor && typeof parsed.actor === "object"
            ? parsed.actor
            : parsed;
        const system =
          data && typeof data === "object" && data.system !== undefined
            ? data.system
            : data;
        const items = Array.isArray(data?.items) ? data.items : [];
        if (
          system === null ||
          typeof system !== "object" ||
          Array.isArray(system)
        ) {
          throw new Error(
            t(
              "PF2E.Platform.Scene.ImportInvalid",
              "The file does not contain a valid actor.system object.",
            ),
          );
        }
        networkClient
          .updateActor(entry.id, { system, items })
          .catch((importError) => {
            setError(
              importError.message ||
                t(
                  "PF2E.Platform.Directory.ErrorImportActor",
                  "Failed to import the actor data.",
                ),
            );
          });
      } catch (importError) {
        setError(
          importError.message ||
            t(
              "PF2E.Platform.Directory.ErrorReadActor",
              "Failed to read the actor JSON file.",
            ),
        );
      }
    };
    reader.onerror = () => {
      setError(
        t("PF2E.Platform.Directory.ErrorReadFile", "Failed to read the file."),
      );
    };
    reader.readAsText(file);
  };

  const copyActor = (entry) => {
    setActorMenu(null);
    if (!entry || !requireClient()) {
      return;
    }
    networkClient
      .createDirectoryEntry("actors", {
        name:
          entry.name + t("PF2E.Platform.Directory.CopySuffix", " (Copy)"),
        actorType: entry.actorType,
        level: entry.level,
        img: entry.img,
        folderId: entry.folderId,
        system: entry.system || {},
        items: Array.isArray(entry?.items) ? entry.items : [],
      })
      .catch((copyError) => {
        reportDirectoryError(
          "PF2E.Platform.Directory.ErrorCopyActor",
          "Failed to duplicate the actor.",
          copyError,
        );
      });
  };

  const deleteActor = (entry) => {
    setActorMenu(null);
    if (!entry || !requireClient()) {
      return;
    }
    confirmAction({
      title: t(
        "PF2E.Platform.Directory.DeleteActorTitle",
        "Delete Actor",
      ),
      message: formatMessage(
        t(
          "PF2E.Platform.Directory.DeleteActorMessage",
          'Delete actor "{name}"? The character sheet and all of its data will be lost.',
        ),
        { name: entry.name },
      ),
      confirmLabel: t("PF2E.Platform.Common.Delete", "Delete"),
      cancelLabel: t("PF2E.Platform.Common.Cancel", "Cancel"),
      danger: true,
    }).then((confirmed) => {
      if (!confirmed) {
        return;
      }
      networkClient
        .deleteDirectoryEntry("actors", entry.id)
        .catch((deleteError) => {
          setError(
            deleteError.message ||
              t(
                "PF2E.Platform.Directory.ErrorDeleteActor",
                "Failed to delete the actor.",
              ),
          );
        });
    });
  };

  const openOwnership = (entry) => {
    setActorMenu(null);
    if (activeRole !== "gm") {
      showToast(
        t(
          "PF2E.Platform.Scene.OwnershipGmOnly",
          "Only the GM can configure ownership.",
        ),
        { kind: "error" },
      );
      return;
    }
    setOwnershipActor(entry || null);
  };

  const activateScene = (sceneId) => {
    if (!requireClient()) {
      return;
    }
    // Activation is authoritative for everyone; drop any local GM preview.
    setViewedSceneId(null);
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("pf2e:view-scene", { detail: { sceneId: null } }),
      );
    }
    networkClient.activateScene(sceneId).catch((activateError) => {
      setError(
        activateError.message ||
          t(
            "PF2E.Platform.Scene.ActivateFailed",
            "Failed to activate the scene.",
          ),
      );
    });
  };

  const openSceneConfig = (entry) => {
    if (activeRole !== "gm") {
      showToast(
        t(
          "PF2E.Platform.Scene.ConfigGmOnly",
          "Only the GM can configure scenes.",
        ),
        { kind: "error" },
      );
      return;
    }
    setSceneConfig(entry || null);
  };

  const saveSceneConfig = (settings) => {
    if (!sceneConfig || !requireClient()) {
      return;
    }
    networkClient
      .updateScene(sceneConfig.id, settings)
      .then(() => setSceneConfig(null))
      .catch((saveError) => {
        setError(
          saveError.message ||
            t(
              "PF2E.Platform.Scene.ConfigFailed",
              "Failed to save the scene settings.",
            ),
        );
      });
  };

  const saveFolder = (data) => {
    if (!editingFolder || !requireClient()) return;
    networkClient
      .updateDirectoryFolder(kind, editingFolder.id, data)
      .then(() => setEditingFolder(null))
      .catch((saveError) => {
        reportDirectoryError(
          "PF2E.Platform.Directory.ErrorUpdateFolder",
          "Failed to update the folder.",
          saveError,
        );
      });
  };

  const readDirectoryReorder = (dataTransfer) => {
    if (!dataTransfer) return null;
    const raw = dataTransfer.getData(DIRECTORY_REORDER_MIME);
    if (!raw) {
      const currentPayload = directoryDragPayloadRef.current;
      return currentPayload?.kind === kind ? currentPayload : null;
    }
    try {
      const payload = JSON.parse(raw);
      return payload && payload.kind === kind ? payload : null;
    } catch (error) {
      return null;
    }
  };

  const hasDirectoryReorder = (event) =>
    Boolean(
      event?.dataTransfer &&
        Array.from(event.dataTransfer.types || []).includes(DIRECTORY_REORDER_MIME),
    );

  const handleDirectoryDragStart = (event, entry) => {
    const payload = { kind, type: "entry", entryId: entry.id };
    directoryDragPayloadRef.current = payload;
    event.dataTransfer.effectAllowed = "copyMove";
    event.dataTransfer.setData(
      DIRECTORY_REORDER_MIME,
      JSON.stringify(payload),
    );
  };

  const handleEntryDragOver = (event, entry) => {
    if (!hasDirectoryReorder(event)) return;
    const payload = readDirectoryReorder(event.dataTransfer);
    if (!payload || payload.type !== "entry" || payload.entryId === entry.id) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    const rect = event.currentTarget.getBoundingClientRect();
    const position = event.clientY < rect.top + rect.height / 2 ? "before" : "after";
    setDropIndicator({ type: "entry", id: entry.id, position });
  };

  const reorderEntry = (payload, targetFolderId, targetEntry, position) => {
    const targetEntries = directory.entries.filter(
      (entry) => (entry.folderId || null) === (targetFolderId || null),
    );
    let targetIndex = targetEntries.length;
    if (targetEntry) {
      const index = targetEntries.findIndex((entry) => entry.id === targetEntry.id);
      if (index >= 0) targetIndex = index + (position === "after" ? 1 : 0);
    }
    if (!requireClient()) return;
    networkClient
      .reorderDirectory(kind, {
        moveEntry: {
          entryId: payload.entryId,
          targetFolderId: targetFolderId || null,
          targetIndex,
        },
      })
      .catch((reorderError) => {
        reportDirectoryError(
          "PF2E.Platform.Directory.ErrorReorder",
          "Failed to reorder directory entries.",
          reorderError,
        );
      });
  };

  const handleEntryDrop = (event, targetFolderId, targetEntry) => {
    const payload = readDirectoryReorder(event.dataTransfer);
    if (!payload || payload.type !== "entry") return;
    event.preventDefault();
    event.stopPropagation();
    if (targetEntry && targetEntry.id === payload.entryId) {
      setDropIndicator(null);
      return;
    }
    const position =
      dropIndicator?.type === "entry" && dropIndicator.id === targetEntry?.id
        ? dropIndicator.position
        : "after";
    reorderEntry(payload, targetFolderId, targetEntry, position);
    setDropIndicator(null);
  };

  const handleRootDragOver = (event) => {
    const payload = readDirectoryReorder(event.dataTransfer);
    if (!payload || payload.type !== "entry") return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    setDropIndicator({ type: "root" });
  };

  const handleRootDrop = (event) => {
    const payload = readDirectoryReorder(event.dataTransfer);
    if (!payload || payload.type !== "entry") return;
    event.preventDefault();
    event.stopPropagation();
    reorderEntry(payload, null, null, "after");
    setDropIndicator(null);
  };

  const handleFolderDragStart = (event, folder) => {
    const payload = { kind, type: "folder", folderId: folder.id };
    directoryDragPayloadRef.current = payload;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(
      DIRECTORY_REORDER_MIME,
      JSON.stringify(payload),
    );
  };

  const handleFolderDragOver = (event, folder) => {
    if (!hasDirectoryReorder(event)) return;
    const payload = readDirectoryReorder(event.dataTransfer);
    if (!payload) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = payload.type === "folder" ? "move" : "move";
    if (payload.type === "entry") {
      setDropIndicator({ type: "folder-target", id: folder.id });
      return;
    }
    if (payload.type !== "folder" || payload.folderId === folder.id) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setDropIndicator({
      type: "folder",
      id: folder.id,
      position: event.clientY < rect.top + rect.height / 2 ? "before" : "after",
    });
  };

  const handleFolderDrop = (event, folder) => {
    const payload = readDirectoryReorder(event.dataTransfer);
    if (!payload) return;
    event.preventDefault();
    event.stopPropagation();
    if (payload.type === "entry") {
      reorderEntry(payload, folder.id, null, "after");
    } else if (payload.type === "folder" && payload.folderId !== folder.id) {
      const ids = directory.folders.map((item) => item.id);
      const sourceIndex = ids.indexOf(payload.folderId);
      const targetIndex = ids.indexOf(folder.id);
      if (sourceIndex >= 0 && targetIndex >= 0) {
        ids.splice(sourceIndex, 1);
        const adjustedTarget = targetIndex - (sourceIndex < targetIndex ? 1 : 0);
        const insertIndex = adjustedTarget + (dropIndicator?.position === "after" ? 1 : 0);
        ids.splice(Math.max(0, Math.min(insertIndex, ids.length)), 0, payload.folderId);
        if (!requireClient()) return;
        networkClient.reorderDirectory(kind, { folderIds: ids }).catch((reorderError) => {
          reportDirectoryError(
            "PF2E.Platform.Directory.ErrorReorder",
            "Failed to reorder directory folders.",
            reorderError,
          );
        });
      }
    }
    setDropIndicator(null);
  };

  const handleDirectoryDragEnd = () => setDropIndicator(null);

  const saveDirectoryItem = (data) => {
    if (!editingItem || !requireClient()) return;
    networkClient
      .updateDirectoryItem(editingItem.id, data)
      .then(() => setEditingItem(null))
      .catch((saveError) => {
        reportDirectoryError(
          "PF2E.Platform.Directory.ErrorUpdateItem",
          "Failed to save the item.",
          saveError,
        );
      });
  };

  const openCreate = (folderId = null) => {
    setCreateState({ folderId });
  };

  const renderEntry = (entry, targetFolderId) => (
    <EntryRow
      key={entry.id}
      kind={kind}
      entry={entry}
      t={t}
      onOpenJournal={onOpenJournal}
      onOpenActor={requestOpenActor}
      onActorContextMenu={openActorContextMenu}
      onSceneContextMenu={openSceneContextMenu}
      activeSceneId={activeSceneId}
      viewedSceneId={viewedSceneId}
      onActivateScene={activateScene}
      onConfigureScene={openSceneConfig}
      canConfigureScene={kind === "scenes" && activeRole === "gm"}
      canDragActor={actorEdit(entry)}
      canViewActorEntry={actorAccess(entry)}
      onOpenItem={setEditingItem}
      onDirectoryDragStart={handleDirectoryDragStart}
      onDirectoryDragOver={(event) => handleEntryDragOver(event, entry)}
      onDirectoryDrop={(event) => handleEntryDrop(event, targetFolderId, entry)}
      onDirectoryDragEnd={handleDirectoryDragEnd}
      dropPosition={
        dropIndicator?.type === "entry" && dropIndicator.id === entry.id
          ? dropIndicator.position
          : null
      }
    />
  );

  const renderFolder = (folder) => {
    const folderEntries = entriesForFolder(folder);
    const collapsed = collapsedFolders.has(folder.id);
    const headerDropClass =
      dropIndicator?.id === folder.id && dropIndicator.type === "folder"
        ? " directory-folder__header--drop-" + dropIndicator.position
        : dropIndicator?.id === folder.id && dropIndicator.type === "folder-target"
          ? " directory-folder__header--drop-target"
          : "";
    return (
      <section className="directory-folder" key={folder.id}>
        <div
          className={"directory-folder__header" + headerDropClass}
          style={folder.color ? { backgroundColor: folder.color } : undefined}
          draggable
          onDragStart={(event) => handleFolderDragStart(event, folder)}
          onDragOver={(event) => handleFolderDragOver(event, folder)}
          onDrop={(event) => handleFolderDrop(event, folder)}
          onDragEnd={handleDirectoryDragEnd}
          onClick={() => toggleFolder(folder.id)}
          role="button"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return;
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              toggleFolder(folder.id);
            }
          }}
        >
          <button
            type="button"
            className="directory-folder__toggle"
            aria-label={
              collapsed
                ? t("PF2E.Platform.Directory.ExpandFolder", "Expand folder")
                : t(
                    "PF2E.Platform.Directory.CollapseFolder",
                    "Collapse folder",
                  )
            }
            onClick={(event) => {
              event.stopPropagation();
              toggleFolder(folder.id);
            }}
          >
            {collapsed ? "▸" : "▾"}
          </button>
          <span className="directory-folder__icon" aria-hidden="true">
            <UiIcon name="folder" size={14} />
          </span>
          <span className="directory-folder__name">{folder.name}</span>
          <span className="directory-folder__count">{folderEntries.length}</span>
          <button
            type="button"
            className="directory-folder__edit"
            title={t("PF2E.Platform.Directory.EditFolder", "Edit folder")}
            aria-label={t("PF2E.Platform.Directory.EditFolder", "Edit folder")}
            onClick={(event) => {
              event.stopPropagation();
              setEditingFolder(folder);
            }}
          >
            ✎
          </button>
          <button
            type="button"
            className="directory-folder__add"
            title={formatMessage(
              t(
                "PF2E.Platform.Directory.CreateInFolder",
                'Create in folder "{name}"',
              ),
              { name: folder.name },
            )}
            aria-label={formatMessage(
              t(
                "PF2E.Platform.Directory.CreateInFolder",
                'Create in folder "{name}"',
              ),
              { name: folder.name },
            )}
            onClick={(event) => {
              event.stopPropagation();
              openCreate(folder.id);
            }}
          >
            +
          </button>
        </div>
        {!collapsed ? (
          <div className="directory-folder__body">
            {folderEntries.length === 0 ? (
              <div className="directory-folder__empty">
                {t("PF2E.Platform.Directory.FolderEmpty", "Folder is empty")}
              </div>
            ) : (
              folderEntries.map((entry) => renderEntry(entry, folder.id))
            )}
          </div>
        ) : null}
      </section>
    );
  };

  const visibleCount = filteredEntries.length;

  return (
    <div
      className={
        "directory-panel" +
        (dropActive && kind === "actors" ? " directory-panel--drop-target" : "")
      }
      onDragOver={handleDirectoryDragOver}
      onDragLeave={handleDirectoryDragLeave}
      onDrop={handleDirectoryDrop}
    >
      <div className="directory-panel__header">
        <span className="directory-panel__title">
          <UiIcon name={config.icon} size={16} /> {config.title}
        </span>
        <span className="directory-panel__count">{visibleCount}</span>
      </div>

      <div className="directory-panel__actions">
        <button
          type="button"
          className="ui-button ui-button--primary directory-panel__create"
          onClick={() => openCreate(null)}
        >
          {config.createLabel}
        </button>
        <button
          type="button"
          className="ui-button"
          onClick={() => setFolderModalOpen(true)}
        >
          {t("PF2E.Platform.Directory.CreateFolder", "Create Folder")}
        </button>
      </div>

      <input
        type="search"
        className="ui-input directory-panel__search"
        placeholder={config.searchPlaceholder}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        aria-label={config.searchPlaceholder}
      />

      {error ? (
        <div className="directory-panel__error" role="alert">
          {error}
        </div>
      ) : null}

      {dropActive && kind === "actors" ? (
        <div className="directory-panel__drop-hint">
          {t(
            "PF2E.Platform.Directory.DropMonsterHint",
            "Drop the Bestiary card to create an actor.",
          )}
        </div>
      ) : null}

      <div className="directory-panel__tree">
        {folders.map(renderFolder)}
        <div
          className="directory-root-list"
          onDragOver={handleRootDragOver}
          onDrop={handleRootDrop}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setDropIndicator(null);
          }}
        >
          {unfiled.map((entry) => renderEntry(entry, null))}
          {unfiled.length === 0 && folders.length === 0 && query === "" ? (
            <div className="directory-panel__empty">{config.emptyLabel}</div>
          ) : null}
        </div>

        {query !== "" && visibleCount === 0 && folders.length === 0 ? (
          <div className="directory-panel__empty">
            {t("PF2E.Platform.Common.NothingFound", "Nothing found.")}
          </div>
        ) : null}
      </div>

      {folderModalOpen ? (
        <FolderModal
          t={t}
          onCancel={() => setFolderModalOpen(false)}
          onCreate={createFolder}
        />
      ) : null}

      {editingFolder ? (
        <FolderModal
          folder={editingFolder}
          t={t}
          onCancel={() => setEditingFolder(null)}
          onSave={saveFolder}
        />
      ) : null}

      {createState ? (
        <CreateEntryModal
          kind={kind}
          folders={directory.folders}
          t={t}
          initialFolderId={createState.folderId}
          onCancel={() => setCreateState(null)}
          onCreate={createEntry}
        />
      ) : null}

      {sceneConfig && kind === "scenes" && activeRole === "gm" ? (
        <SceneConfigModal
          scene={sceneConfig}
          canEdit={activeRole === "gm"}
          onUpload={
            networkClient
              ? (file) => networkClient.uploadChatImage(file)
              : undefined
          }
          onSave={saveSceneConfig}
          onClose={() => setSceneConfig(null)}
        />
      ) : null}

      {editingItem && kind === "items" ? (
        <DirectoryItemModal
          item={editingItem}
          onClose={() => setEditingItem(null)}
          onSave={saveDirectoryItem}
        />
      ) : null}

      {kind === "actors" ? (
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          style={{ display: "none" }}
          onChange={handleActorImport}
        />
      ) : null}

      {kind === "actors" && actorMenu && activeMenuActor
        ? createPortal(
            <div
              ref={menuRef}
              className="context-menu directory-actor-menu"
              style={{
                position: "fixed",
                left: actorMenu.x,
                top: actorMenu.y,
              }}
              role="menu"
              onContextMenu={(event) => event.preventDefault()}
            >
              <button
                type="button"
                className="context-menu__item"
                role="menuitem"
                onClick={() => openOwnership(activeMenuActor)}
                hidden={activeRole !== "gm"}
              >
                <span className="context-menu__icon" aria-hidden="true">
                  <UiIcon name="lock" size={14} />
                </span>
                {t(
                  "PF2E.Platform.Directory.Ownership",
                  "Ownership Configuration",
                )}
              </button>
              <button
                type="button"
                className="context-menu__item"
                role="menuitem"
                onClick={() => exportActorData(activeMenuActor)}
              >
                <span className="context-menu__icon" aria-hidden="true">
                  ⬇️
                </span>
                {t("PF2E.Platform.Scene.Menu.Export", "Export Data")}
              </button>
              <button
                type="button"
                className="context-menu__item"
                role="menuitem"
                onClick={() => requestActorImport(activeMenuActor)}
              >
                <span className="context-menu__icon" aria-hidden="true">
                  ⬆️
                </span>
                {t("PF2E.Platform.Scene.Menu.Import", "Import Data")}
              </button>
              <button
                type="button"
                className="context-menu__item"
                role="menuitem"
                onClick={() => copyActor(activeMenuActor)}
              >
                <span className="context-menu__icon" aria-hidden="true">
                  <UiIcon name="file" size={14} />
                </span>
                {t("PF2E.Platform.Scene.Menu.Copy", "Duplicate")}
              </button>
              <button
                type="button"
                className="context-menu__item context-menu__item--danger"
                role="menuitem"
                onClick={() => deleteActor(activeMenuActor)}
              >
                <span className="context-menu__icon" aria-hidden="true">
                  <UiIcon name="trash" size={14} />
                </span>
                {t("PF2E.Platform.Scene.Menu.Delete", "Delete")}
              </button>
            </div>,
            document.body,
          )
        : null}

      {kind === "scenes" ? (
        <input
          ref={sceneImportRef}
          type="file"
          accept=".json,.scene.json,application/json"
          style={{ display: "none" }}
          onChange={handleSceneImport}
        />
      ) : null}

      {kind === "scenes" && sceneMenu && activeMenuScene
        ? createPortal(
            <div
              ref={sceneMenuRef}
              className="context-menu directory-scene-menu"
              style={{
                position: "fixed",
                left: sceneMenu.x,
                top: sceneMenu.y,
              }}
              role="menu"
              onContextMenu={(event) => event.preventDefault()}
            >
              <button
                type="button"
                className="context-menu__item"
                role="menuitem"
                onClick={() => viewScene(activeMenuScene)}
                hidden={activeRole !== "gm"}
              >
                <span className="context-menu__icon" aria-hidden="true">
                  <UiIcon name="eye" size={14} />
                </span>
                {t("PF2E.Platform.Scene.Menu.View", "View")}
              </button>
              <button
                type="button"
                className="context-menu__item"
                role="menuitem"
                onClick={() => {
                  setSceneMenu(null);
                  activateScene(activeMenuScene.id);
                }}
              >
                <span className="context-menu__icon" aria-hidden="true">
                  ▶
                </span>
                {t("PF2E.Platform.Scene.Menu.Activate", "Activate")}
              </button>
              <button
                type="button"
                className="context-menu__item"
                role="menuitem"
                onClick={() => preloadScene(activeMenuScene)}
              >
                <span className="context-menu__icon" aria-hidden="true">
                  ☁️
                </span>
                {t("PF2E.Platform.Scene.Menu.Preload", "Preload")}
              </button>
              <button
                type="button"
                className="context-menu__item"
                role="menuitem"
                onClick={() => exportSceneData(activeMenuScene)}
                hidden={activeRole !== "gm"}
              >
                <span className="context-menu__icon" aria-hidden="true">
                  ⬇️
                </span>
                {t("PF2E.Platform.Scene.Menu.Export", "Export Data")}
              </button>
              <button
                type="button"
                className="context-menu__item"
                role="menuitem"
                onClick={() => requestSceneImport(activeMenuScene)}
                hidden={activeRole !== "gm"}
              >
                <span className="context-menu__icon" aria-hidden="true">
                  ⬆️
                </span>
                {t("PF2E.Platform.Scene.Menu.Import", "Import Data")}
              </button>
              <button
                type="button"
                className="context-menu__item"
                role="menuitem"
                onClick={() => copyScene(activeMenuScene)}
                hidden={activeRole !== "gm"}
              >
                <span className="context-menu__icon" aria-hidden="true">
                  <UiIcon name="file" size={14} />
                </span>
                {t("PF2E.Platform.Scene.Menu.Copy", "Duplicate")}
              </button>
              <button
                type="button"
                className="context-menu__item context-menu__item--danger"
                role="menuitem"
                onClick={() => deleteScene(activeMenuScene)}
                hidden={activeRole !== "gm"}
              >
                <span className="context-menu__icon" aria-hidden="true">
                  <UiIcon name="trash" size={14} />
                </span>
                {t("PF2E.Platform.Scene.Menu.Delete", "Delete")}
              </button>
            </div>,
            document.body,
          )
        : null}

      {ownershipActor ? (
        <OwnershipModal
          key={ownershipActor.id}
          actor={ownershipActor}
          onClose={() => setOwnershipActor(null)}
        />
      ) : null}
    </div>
  );
}
