import { useCallback, useRef, useState } from "react";

const INTERACTIVE_HEADER_TARGET =
  "button, input, select, textarea, a, [contenteditable='true'], [data-no-window-shade]";

/** Adds Foundry-style titlebar double-click shading without owning window drag. */
export default function useWindowShade() {
  const [shaded, setShaded] = useState(false);
  const savedStyles = useRef(null);
  const dragState = useRef(null);

  const toggleShade = useCallback((event) => {
    const root = event?.currentTarget?.closest?.(
      ".pf2e-sheet, .ui-window, .modal-window, .pf2e-prep-window",
    );
    setShaded((current) => {
      if (root && !current) {
        const bounds = root.getBoundingClientRect();
        savedStyles.current = {
          height: root.style.height,
          width: root.style.width,
          minWidth: root.style.minWidth,
          measuredHeight: bounds.height,
          measuredWidth: bounds.width,
        };
        if (!root.style.height) root.style.height = `${bounds.height}px`;
        if (!root.style.width) root.style.width = `${Math.max(260, bounds.width)}px`;
      } else if (root && current && savedStyles.current) {
        root.style.height = savedStyles.current.height;
        root.style.width = savedStyles.current.width;
        root.style.minWidth = savedStyles.current.minWidth;
        savedStyles.current = null;
      }
      return !current;
    });
  }, []);

  const onHeaderDoubleClick = useCallback((event) => {
    if (event.target.closest(INTERACTIVE_HEADER_TARGET)) return;
    event.preventDefault();
    toggleShade(event);
  }, [toggleShade]);

  const onHeaderPointerDown = useCallback((event) => {
    if (
      event.button !== 0 ||
      event.target.closest(INTERACTIVE_HEADER_TARGET)
    ) {
      return;
    }
    const root = event.currentTarget.closest(
      ".pf2e-sheet, .ui-window, .modal-window, .pf2e-prep-window",
    );
    if (!root) return;

    const bounds = root.getBoundingClientRect();
    root.style.position = "fixed";
    root.style.left = `${bounds.left}px`;
    root.style.top = `${bounds.top}px`;
    root.style.right = "auto";
    root.style.bottom = "auto";
    root.style.transform = "none";
    dragState.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left: bounds.left,
      top: bounds.top,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch (error) {
      // Synthetic pointer events may not have an active pointer id.
    }
    event.preventDefault();
  }, []);

  const onHeaderPointerMove = useCallback((event) => {
    const drag = dragState.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const root = event.currentTarget.closest(
      ".pf2e-sheet, .ui-window, .modal-window, .pf2e-prep-window",
    );
    if (!root) return;
    const bounds = root.getBoundingClientRect();
    const maxX = Math.max(0, window.innerWidth - bounds.width);
    const maxY = Math.max(0, window.innerHeight - Math.min(bounds.height, 40));
    root.style.left = `${Math.min(maxX, Math.max(0, drag.left + event.clientX - drag.startX))}px`;
    root.style.top = `${Math.min(maxY, Math.max(0, drag.top + event.clientY - drag.startY))}px`;
  }, []);

  const onHeaderPointerUp = useCallback((event) => {
    if (!dragState.current || event.pointerId !== dragState.current.pointerId) {
      return;
    }
    dragState.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch (error) {
      // Synthetic pointer events may not have an active pointer id.
    }
  }, []);

  return {
    shaded,
    toggleShade,
    headerDoubleClickProps: { onDoubleClick: onHeaderDoubleClick },
    headerDragProps: {
      onPointerDown: onHeaderPointerDown,
      onPointerMove: onHeaderPointerMove,
      onPointerUp: onHeaderPointerUp,
      onPointerCancel: onHeaderPointerUp,
    },
  };
}
