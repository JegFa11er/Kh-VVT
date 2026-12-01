import { useCallback, useEffect, useRef, useState } from "react";

import { useStore } from "../StoreContext.jsx";
import UiIcon from "../icons/UiIcon.jsx";
import {
  CONDITIONS,
  clampHpToMax,
  nextEntryId,
  parseHpInput,
} from "../windows/character/character-data.js";
import {
  conditionIcon,
  conditionStage,
  initialConditionStage,
} from "../conditions.js";
import { useTranslation } from "../i18n.js";
import { showToast } from "../toast.js";
import { systemWithHpChange, synchronizeDyingConditions } from "../dying-state.js";
import { TOKEN_HUD_EVENT, promptText } from "./dialog-service.js";

function tokenWorld(payload) {
  const layer =
    typeof window !== "undefined" && window.pf2e ? window.pf2e.tokenLayer : null;
  const tokenId = payload && payload.tokenId ? payload.tokenId : null;
  const token = tokenId && layer && layer.tokens ? layer.tokens.get(tokenId) : null;
  if (token) {
    return { x: token.x, y: token.y };
  }
  return payload && payload.world ? payload.world : null;
}

function screenForToken(world) {
  const debug = typeof window !== "undefined" ? window.pf2e : null;
  const viewport = debug && debug.viewport ? debug.viewport : null;
  const canvas = debug && debug.app ? debug.app.canvas : null;
  const zoom = viewport && Number.isFinite(viewport.zoom) ? viewport.zoom : 1;
  const cellSize =
    debug && debug.tokenLayer && Number.isFinite(debug.tokenLayer.cellSize)
      ? debug.tokenLayer.cellSize
      : 70;
  const radius = cellSize * 0.38 * zoom;
  if (!viewport || !canvas || !world) {
    return { x: window.innerWidth / 2, y: window.innerHeight / 2, radius };
  }
  const point = viewport.worldToScreen(world);
  const rect = canvas.getBoundingClientRect();
  return {
    x: rect.left + point.x,
    y: rect.top + point.y,
    radius,
  };
}

/** "Person with an aura" glyph used by the conditions button. */
function AuraPersonIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="7" r="3" fill="currentColor" />
      <path
        d="M12 11c-3.2 0-5.4 1.9-5.9 4.8l-.3 1.7h12.4l-.3-1.7C17.4 12.9 15.2 11 12 11Z"
        fill="currentColor"
      />
      <path
        d="M4.6 5.2C3.6 6.7 3 8.3 3 10c0 1.7.6 3.3 1.6 4.8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path
        d="M19.4 5.2c1 1.5 1.6 3.1 1.6 4.8 0 1.7-.6 3.3-1.6 4.8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Open / crossed eye used by the GM visibility toggle (Step 8.3). */
function EyeIcon({ open }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M2.4 12C4.9 7.7 8.2 5.5 12 5.5S19.1 7.7 21.6 12c-2.5 4.3-5.8 6.5-9.6 6.5S4.9 16.3 2.4 12Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="3" fill="currentColor" />
      {open ? null : (
        <path
          d="M4 20 20 4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

function readTokenLayer() {
  return typeof window !== "undefined" && window.pf2e
    ? window.pf2e.tokenLayer
    : null;
}

function readToken(tokenId) {
  const layer = readTokenLayer();
  return layer && layer.tokens && tokenId ? layer.tokens.get(tokenId) : null;
}

/**
 * Step 5.8 token HUD. Anchored to the token in screen space and kept in sync
 * with the camera while it is open.
 */
export default function TokenHUD({ payload, onClose }) {
  const { directories, networkClient, activeRole } = useStore();
  const { t } = useTranslation();
  const initialToken = readToken(payload && payload.tokenId);
  const [hpDraft, setHpDraft] = useState("");
  const [conditionsOpen, setConditionsOpen] = useState(false);
  const [elevation, setElevation] = useState(() =>
    Math.trunc(Number(initialToken && initialToken.elevation) || 0),
  );
  const [elevationDraft, setElevationDraft] = useState(() =>
    String(Math.trunc(Number(initialToken && initialToken.elevation) || 0)),
  );
  const [hidden, setHidden] = useState(() =>
    Boolean(initialToken && initialToken.hidden),
  );
  const [screen, setScreen] = useState(() =>
    screenForToken(tokenWorld(payload)),
  );
  const hudRef = useRef(null);
  const inputRef = useRef(null);

  const tokenId = payload && payload.tokenId ? payload.tokenId : null;
  const isGM = activeRole === "gm";
  const actorId = payload && payload.actorId ? payload.actorId : null;
  const actor = actorId
    ? (directories?.actors?.entries || []).find((entry) => entry.id === actorId) ||
      null
    : null;
  const actorSystem = actor && actor.system ? actor.system : {};
  const hp =
    (actorSystem.derived && actorSystem.derived.hp) ||
    (actorSystem.attributes && actorSystem.attributes.hp) ||
    {};
  const currentHp = Number.isFinite(Number(hp.value)) ? Number(hp.value) : 0;
  const maxHp = Number.isFinite(Number(hp.max)) ? Number(hp.max) : 0;
  const activeConditions = Array.isArray(actorSystem.conditions)
    ? actorSystem.conditions
    : [];
  const activeValues = new Set(
    activeConditions.map((condition) => String(condition && condition.value)),
  );

  // Re-anchor the HUD every frame so panning/zooming keeps it on the token.
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const next = screenForToken(tokenWorld(payload));
      setScreen((previous) =>
        previous &&
        Math.abs(previous.x - next.x) < 0.5 &&
        Math.abs(previous.y - next.y) < 0.5 &&
        Math.abs(previous.radius - next.radius) < 0.5
          ? previous
          : next,
      );
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [payload]);

  // Close on outside click / Escape, like Foundry's token HUD.
  useEffect(() => {
    const handlePointerDown = (event) => {
      if (hudRef.current && hudRef.current.contains(event.target)) {
        return;
      }
      onClose();
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, []);

  const commitHp = () => {
    const next = parseHpInput(hpDraft, currentHp);
    if (next === null) {
      onClose();
      return;
    }
    if (!actor || !networkClient) {
      showToast("Нет соединения с сервером.");
      onClose();
      return;
    }
    const bounded = clampHpToMax(next, maxHp);
    const delta = bounded - currentHp;
    // Step 5.8.1: floating combat text above the token. Positive changes are
    // green, damage is red, and the label rises/fades in the token layer.
    if (delta !== 0) {
      const layer =
        typeof window !== "undefined" && window.pf2e
          ? window.pf2e.tokenLayer
          : null;
      if (layer && typeof layer.showFloatingText === "function") {
        layer.showFloatingText(
          payload.tokenId || actor.id,
          (delta > 0 ? "+" : "") + delta,
          delta > 0 ? 0x4caf70 : 0xe05252,
        );
      }
    }
    // Phase 9.1: a manual HP entry follows the same dying transition as the
    // damage cards. Entering 0 from positive HP applies Dying + Wounded +
    // Unconscious; healing from 0 removes Dying and adds Wounded 1.
    const applied = systemWithHpChange(actorSystem, bounded, {
      isCritical: false,
    });
    networkClient
      .updateActor(actor.id, {
        system: applied.system,
        items: Array.isArray(actor?.items) ? actor.items : undefined,
      })
      .catch((error) => {
        showToast(error.message || "Не удалось изменить хиты.");
      });
    onClose();
  };

  const toggleCondition = async (definition) => {
    if (!actor || !networkClient) {
      showToast("Нет соединения с сервером.");
      return;
    }
    const isActive = activeValues.has(definition.value);
    let nextConditions;
    if (isActive) {
      nextConditions = activeConditions.filter(
        (condition) => condition && condition.value !== definition.value,
      );
    } else {
      let value2 = initialConditionStage(definition.value);
      let formula;
      // Phase 10.3: Persistent Damage needs its formula and type before the
      // condition can tick at the end of the turn.
      if (definition.value === "persistent-damage") {
        const spec = await promptText({
          title: t(
            "PF2E.Platform.Token.PersistentPromptTitle",
            "Продолжительный урон",
          ),
          message: t(
            "PF2E.Platform.Token.PersistentPromptMessage",
            "Формула и тип урона (например: 1d6 fire)",
          ),
          defaultValue: "1d6 bleed",
          placeholder: "1d6 fire",
          confirmLabel: t("PF2E.Platform.Common.Create", "Создать"),
          cancelLabel: t("PF2E.Platform.Common.Cancel", "Отмена"),
        });
        if (spec === null) {
          return;
        }
        const trimmed = spec.trim();
        if (trimmed === "") {
          return;
        }
        value2 = trimmed;
        formula = trimmed;
      }
      nextConditions = [
        ...activeConditions,
        {
          id: nextEntryId("condition"),
          value: definition.value,
          label: definition.label,
          value2: value2,
          ...(formula ? { formula: formula } : {}),
        },
      ];
    }
    let nextSystem = { ...actorSystem, conditions: nextConditions };
    // Phase 9.1: toggling Dying / Wounded / Doomed / Unconscious / Dead from
    // the 30-condition grid must keep the numeric attributes in lockstep.
    if (
      ["dying", "wounded", "doomed", "unconscious", "dead"].includes(
        definition.value,
      )
    ) {
      nextSystem = synchronizeDyingConditions(nextSystem);
    }
    networkClient
      .updateActor(actor.id, {
        system: nextSystem,
        items: Array.isArray(actor?.items) ? actor.items : undefined,
      })
      .catch((error) => {
        showToast(error.message || "Не удалось изменить состояния.");
      });
  };

  /**
   * Step 8.3: elevation is committed directly on the Pixi token. The layer
   * repaints the badge, recomputes auras and dispatches the scene-save event.
   */
  const applyElevation = (rawValue) => {
    const numeric = Number(String(rawValue === undefined ? "" : rawValue).trim().replace(",", "."));
    if (!Number.isFinite(numeric)) {
      setElevationDraft(String(elevation));
      return;
    }
    const next = Math.trunc(numeric);
    if (next === elevation) {
      setElevationDraft(String(next));
      return;
    }
    const layer = readTokenLayer();
    if (layer && typeof layer.setTokenElevation === "function") {
      try {
        layer.setTokenElevation(tokenId, next);
      } catch (error) {
        showToast(
          t(
            "PF2E.Platform.Token.ElevationUpdateFailed",
            "Не удалось изменить высоту.",
          ),
          { kind: "error" },
        );
      }
    }
    setElevation(next);
    setElevationDraft(String(next));
  };

  const adjustElevation = (delta) => {
    const parsed = Number(
      String(elevationDraft === undefined ? "" : elevationDraft)
        .trim()
        .replace(",", "."),
    );
    const base = Number.isFinite(parsed) ? Math.trunc(parsed) : elevation;
    applyElevation(base + delta);
  };

  /** Step 8.3: GM-only "eye" toggle. Players never see hidden tokens. */
  const toggleVisibility = () => {
    if (!isGM) {
      return;
    }
    const layer = readTokenLayer();
    let next = !hidden;
    if (layer && typeof layer.toggleTokenHidden === "function") {
      const result = layer.toggleTokenHidden(tokenId);
      if (result === null || result === undefined) {
        showToast(
          t(
            "PF2E.Platform.Token.VisibilityUpdateFailed",
            "Не удалось изменить видимость токена.",
          ),
          { kind: "error" },
        );
        return;
      }
      next = Boolean(result);
    } else {
      const token = readToken(tokenId);
      if (token) {
        token.hidden = next;
      }
    }
    setHidden(next);
    // Players lose/gain the token immediately after the LOS rebuild.
    const visionLayer =
      typeof window !== "undefined" && window.pf2e
        ? window.pf2e.visionLayer
        : null;
    if (visionLayer && typeof visionLayer.refresh === "function") {
      visionLayer.refresh();
    }
  };

  return (
    <div
      ref={hudRef}
      className="token-hud"
      style={{ left: screen.x + "px", top: screen.y + "px" }}
      role="dialog"
      aria-label={t("PF2E.Platform.Token.HudAria", "Панель токена")}
    >
      {actor ? (
        <div
          className="token-hud__hp"
          style={{ top: screen.radius + 22 + "px" }}
        >
          <input
            ref={inputRef}
            className="token-hud__hp-input"
            type="text"
            inputMode="text"
            value={hpDraft}
            placeholder={currentHp + "/" + maxHp}
            aria-label="Хиты токена: введите 15, +10 или -10"
            onChange={(event) => setHpDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                commitHp();
              } else if (event.key === "Escape") {
                event.preventDefault();
                onClose();
              }
            }}
          />
        </div>
      ) : null}

      <div
        className="token-hud__elevation"
        style={{ top: screen.radius + 54 + "px" }}
        title={t(
          "PF2E.Platform.Token.Elevation",
          "Высота полёта (фт.)",
        )}
      >
        <button
          type="button"
          className="token-hud__elevation-step"
          title={t(
            "PF2E.Platform.Token.ElevationDecrease",
            "Уменьшить высоту на 5 фт.",
          )}
          aria-label={t(
            "PF2E.Platform.Token.ElevationDecrease",
            "Уменьшить высоту на 5 фт.",
          )}
          onClick={() => adjustElevation(-5)}
        >
          −5
        </button>
        <input
          className="token-hud__elevation-input"
          type="text"
          inputMode="numeric"
          value={elevationDraft}
          placeholder="0"
          aria-label={t(
            "PF2E.Platform.Token.ElevationAria",
            "Высота полёта в футах",
          )}
          onChange={(event) => setElevationDraft(event.target.value)}
          onBlur={() => applyElevation(elevationDraft)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              applyElevation(elevationDraft);
            } else if (event.key === "Escape") {
              event.preventDefault();
              onClose();
            }
          }}
        />
        <button
          type="button"
          className="token-hud__elevation-step"
          title={t(
            "PF2E.Platform.Token.ElevationIncrease",
            "Увеличить высоту на 5 фт.",
          )}
          aria-label={t(
            "PF2E.Platform.Token.ElevationIncrease",
            "Увеличить высоту на 5 фт.",
          )}
          onClick={() => adjustElevation(5)}
        >
          +5
        </button>
        <span className="token-hud__elevation-unit">
          {t("PF2E.Platform.Token.Feet", "фт.")}
        </span>
      </div>

      <button
        type="button"
        className={
          "token-hud__conditions" + (conditionsOpen ? " is-active" : "")
        }
        style={{ left: screen.radius + 12 + "px", top: -18 + "px" }}
        title="Состояния (Conditions)"
        aria-label="Открыть состояния токена"
        aria-expanded={conditionsOpen}
        onClick={() => setConditionsOpen((current) => !current)}
      >
        <AuraPersonIcon />
      </button>

      {isGM ? (
        <button
          type="button"
          className={
            "token-hud__visibility" + (hidden ? " is-hidden" : "")
          }
          style={{ left: screen.radius + 12 + "px", top: 16 + "px" }}
          title={
            hidden
              ? t("PF2E.Platform.Token.ShowToPlayers", "Показать игрокам")
              : t(
                  "PF2E.Platform.Token.ToggleVisibility",
                  "Скрыть от игроков",
                )
          }
          aria-label={
            hidden
              ? t(
                  "PF2E.Platform.Token.HiddenAria",
                  "Токен скрыт от игроков",
                )
              : t(
                  "PF2E.Platform.Token.VisibleAria",
                  "Токен виден игрокам",
                )
          }
          aria-pressed={hidden}
          onClick={toggleVisibility}
        >
          <EyeIcon open={!hidden} />
        </button>
      ) : null}

      {conditionsOpen ? (
        <div
          className="token-hud__conditions-panel"
          style={{
            left: screen.radius + 12 + "px",
            top: screen.radius * 0.3 + "px",
          }}
        >
          <div className="token-hud__conditions-grid">
            {CONDITIONS.map((condition) => {
              const active = activeValues.has(condition.value);
              const activeEntry = active
                ? activeConditions.find(
                    (entry) => entry && entry.value === condition.value,
                  )
                : null;
              const stage = active ? conditionStage(activeEntry) : 0;
              const title =
                condition.value === "persistent-damage" &&
                active &&
                activeEntry &&
                (activeEntry.formula || activeEntry.value2)
                  ? condition.label +
                    " (" +
                    (activeEntry.formula || activeEntry.value2) +
                    ")"
                  : stage > 0
                    ? condition.label + " " + stage
                    : condition.label;
              return (
                <button
                  type="button"
                  key={condition.value}
                  className={
                    "token-hud__condition" + (active ? " is-active" : "")
                  }
                  title={title}
                  aria-label={condition.label}
                  aria-pressed={active}
                  onClick={() => toggleCondition(condition)}
                >
                  <UiIcon name={condition.value} size={16} aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Listens for `pf2e:token-hud-open` events emitted by the canvas interaction
 * layer and renders one HUD at a time.
 */
export function TokenHUDHost() {
  const [payload, setPayload] = useState(null);
  const close = useCallback(() => setPayload(null), []);

  useEffect(() => {
    const handleOpen = (event) => {
      if (event && event.detail) {
        setPayload(event.detail);
      }
    };
    window.addEventListener(TOKEN_HUD_EVENT, handleOpen);
    return () => window.removeEventListener(TOKEN_HUD_EVENT, handleOpen);
  }, []);

  if (!payload) {
    return null;
  }

  return (
    <TokenHUD
      key={payload.tokenId || "token"}
      payload={payload}
      onClose={close}
    />
  );
}
