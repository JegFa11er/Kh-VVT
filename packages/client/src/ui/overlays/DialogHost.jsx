import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { CONFIRM_EVENT, PROMPT_EVENT, SURFACE_EVENT } from "./dialog-service.js";
import { DAMAGE_TYPES, normalizeDamageType } from "../damage-types.js";

function dialogTitle(entry) {
  return entry && entry.title ? entry.title : "Подтверждение";
}

/**
 * Step 5.8: game-styled confirmation dialog.
 *
 * Replaces every `window.confirm` call with a React modal rendered on top of
 * the canvas. The promise-based API lives in `dialog-service.js`, so canvas
 * layers and directory panels share exactly one implementation.
 */
export function ConfirmModal({ request, onResolve }) {
  if (!request) {
    return null;
  }
  return createPortal(
    <div className="modal-backdrop pf2e-dialog-backdrop" role="presentation">
      <div
        className={"modal-window pf2e-confirm" + (request.danger ? " pf2e-confirm--danger" : "")}
        role="dialog"
        aria-modal="true"
        aria-labelledby={"pf2e-confirm-" + request.id}
      >
        <header className="modal-window__header">
          <h2 className="modal-window__title" id={"pf2e-confirm-" + request.id}>
            <span className="pf2e-confirm__icon" aria-hidden="true">
              {request.danger ? "⚠" : "❔"}
            </span>
            {dialogTitle(request)}
          </h2>
        </header>
        <div className="modal-window__body pf2e-confirm__body">
          {String(request.message || "")
            .split("\n")
            .map((line, index) => (
              <p className="pf2e-confirm__text" key={index}>
                {line}
              </p>
            ))}
        </div>
        <footer className="modal-window__footer">
          <button
            type="button"
            className="ui-button"
            onClick={() => onResolve(false)}
          >
            {request.cancelLabel || "Отмена"}
          </button>
          <button
            type="button"
            className={
              "ui-button " +
              (request.danger ? "ui-button--danger" : "ui-button--primary")
            }
            autoFocus
            onClick={() => onResolve(true)}
          >
            {request.confirmLabel || "ОК"}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

/**
 * In-game replacement for `window.prompt`.
 */
export function PromptModal({ request, onResolve }) {
  const [draft, setDraft] = useState("");
  const inputRef = useRef(null);

  useEffect(() => {
    if (!request) {
      return;
    }
    setDraft(request.defaultValue || "");
    const timer = window.setTimeout(() => {
      if (inputRef.current) {
        inputRef.current.focus();
        inputRef.current.select();
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [request]);

  if (!request) {
    return null;
  }

  const submit = (event) => {
    event.preventDefault();
    onResolve(draft);
  };

  return createPortal(
    <div className="modal-backdrop pf2e-dialog-backdrop" role="presentation">
      <form
        className="modal-window pf2e-confirm pf2e-prompt"
        role="dialog"
        aria-modal="true"
        aria-labelledby={"pf2e-prompt-" + request.id}
        onSubmit={submit}
      >
        <header className="modal-window__header">
          <h2 className="modal-window__title" id={"pf2e-prompt-" + request.id}>
            <span className="pf2e-confirm__icon" aria-hidden="true">
              ✎
            </span>
            {request.title || "Ввод"}
          </h2>
        </header>
        <div className="modal-window__body pf2e-confirm__body">
          {request.message ? (
            <p className="pf2e-confirm__text">{request.message}</p>
          ) : null}
          <input
            ref={inputRef}
            className="ui-input"
            type={request.inputType || "text"}
            value={draft}
            placeholder={request.placeholder || ""}
            aria-label={request.title || "Ввод"}
            onChange={(event) => setDraft(event.target.value)}
          />
        </div>
        <footer className="modal-window__footer">
          <button
            type="button"
            className="ui-button"
            onClick={() => onResolve(null)}
          >
            {request.cancelLabel || "Отмена"}
          </button>
          <button type="submit" className="ui-button ui-button--primary">
            {request.confirmLabel || "ОК"}
          </button>
        </footer>
      </form>
    </div>,
    document.body,
  );
}

/**
 * Step 6.9: in-game editor for a terrain/effect surface. The formula is a
 * free-form dice expression (validated again by the server) and the type is a
 * PF2e damage select, so hazardous zones can carry e.g. `1d6` + `fire`.
 */
export function SurfaceModal({ request, onResolve }) {
  const [formula, setFormula] = useState("");
  const [damageType, setDamageType] = useState("fire");
  const inputRef = useRef(null);

  useEffect(() => {
    if (!request) {
      return;
    }
    setFormula(request.formula || "");
    setDamageType(normalizeDamageType(request.damageType));
    const timer = window.setTimeout(() => {
      if (inputRef.current) {
        inputRef.current.focus();
        inputRef.current.select();
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [request]);

  if (!request) {
    return null;
  }

  const submit = (event) => {
    event.preventDefault();
    onResolve({
      formula: formula.trim(),
      damageType: normalizeDamageType(damageType),
    });
  };

  return createPortal(
    <div className="modal-backdrop pf2e-dialog-backdrop" role="presentation">
      <form
        className="modal-window pf2e-confirm pf2e-surface-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={"pf2e-surface-" + request.id}
        onSubmit={submit}
      >
        <header className="modal-window__header">
          <h2 className="modal-window__title" id={"pf2e-surface-" + request.id}>
            <span className="pf2e-confirm__icon" aria-hidden="true">
              ⚠
            </span>
            {request.title || "Поверхность"}
          </h2>
        </header>
        <div className="modal-window__body pf2e-confirm__body">
          {request.message ? (
            <p className="pf2e-confirm__text">{request.message}</p>
          ) : null}
          <div className="pf2e-surface-dialog__fields">
            <label className="pf2e-surface-dialog__field">
              <span>Формула урона</span>
              <input
                ref={inputRef}
                className="ui-input"
                type="text"
                value={formula}
                placeholder="1d6"
                aria-label="Формула урона"
                onChange={(event) => setFormula(event.target.value)}
              />
            </label>
            <label className="pf2e-surface-dialog__field">
              <span>Тип урона</span>
              <select
                className="ui-input"
                value={damageType}
                aria-label="Тип урона"
                onChange={(event) => setDamageType(event.target.value)}
              >
                {DAMAGE_TYPES.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        <footer className="modal-window__footer">
          <button
            type="button"
            className="ui-button"
            onClick={() => onResolve(null)}
          >
            {request.cancelLabel || "Отмена"}
          </button>
          <button type="submit" className="ui-button ui-button--primary">
            {request.confirmLabel || "Сохранить"}
          </button>
        </footer>
      </form>
    </div>,
    document.body,
  );
}

/**
 * Mounts both dialog queues. Requests are processed in arrival order so rapid
 * canvas gestures never swallow a confirmation.
 */
export default function DialogHost() {
  const [confirmQueue, setConfirmQueue] = useState([]);
  const [promptQueue, setPromptQueue] = useState([]);
  const [surfaceQueue, setSurfaceQueue] = useState([]);

  useEffect(() => {
    const handleConfirm = (event) => {
      if (event && event.detail) {
        setConfirmQueue((current) => [...current, event.detail]);
      }
    };
    const handlePrompt = (event) => {
      if (event && event.detail) {
        setPromptQueue((current) => [...current, event.detail]);
      }
    };
    const handleSurface = (event) => {
      if (event && event.detail) {
        setSurfaceQueue((current) => [...current, event.detail]);
      }
    };
    window.addEventListener(CONFIRM_EVENT, handleConfirm);
    window.addEventListener(PROMPT_EVENT, handlePrompt);
    window.addEventListener(SURFACE_EVENT, handleSurface);
    return () => {
      window.removeEventListener(CONFIRM_EVENT, handleConfirm);
      window.removeEventListener(PROMPT_EVENT, handlePrompt);
      window.removeEventListener(SURFACE_EVENT, handleSurface);
    };
  }, []);

  const confirmRequest = confirmQueue[0] || null;
  const promptRequest = promptQueue[0] || null;
  const surfaceRequest = surfaceQueue[0] || null;

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key !== "Escape") {
        return;
      }
      if (confirmRequest) {
        confirmRequest.resolve(false);
        setConfirmQueue((current) => current.slice(1));
        event.preventDefault();
      } else if (promptRequest) {
        promptRequest.resolve(null);
        setPromptQueue((current) => current.slice(1));
        event.preventDefault();
      } else if (surfaceRequest) {
        surfaceRequest.resolve(null);
        setSurfaceQueue((current) => current.slice(1));
        event.preventDefault();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [confirmRequest, promptRequest, surfaceRequest]);

  const settleConfirm = (answer) => {
    if (confirmRequest) {
      confirmRequest.resolve(answer);
    }
    setConfirmQueue((current) => current.slice(1));
  };

  const settlePrompt = (value) => {
    if (promptRequest) {
      promptRequest.resolve(value);
    }
    setPromptQueue((current) => current.slice(1));
  };

  const settleSurface = (value) => {
    if (surfaceRequest) {
      surfaceRequest.resolve(value);
    }
    setSurfaceQueue((current) => current.slice(1));
  };

  return (
    <>
      <ConfirmModal request={confirmRequest} onResolve={settleConfirm} />
      <PromptModal request={promptRequest} onResolve={settlePrompt} />
      <SurfaceModal request={surfaceRequest} onResolve={settleSurface} />
    </>
  );
}
