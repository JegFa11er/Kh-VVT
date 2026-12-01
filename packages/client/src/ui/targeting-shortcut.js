/** Return whether a key event should invoke the physical T targeting key. */
export function isTargetingShortcut(event) {
  if (
    !event ||
    event.code !== "KeyT" ||
    event.ctrlKey ||
    event.metaKey
  ) {
    return false;
  }

  const target = event.target;
  const tagName = target && target.tagName
    ? String(target.tagName).toUpperCase()
    : "";
  if (
    tagName === "INPUT" ||
    tagName === "TEXTAREA" ||
    tagName === "SELECT" ||
    (target && target.isContentEditable)
  ) {
    return false;
  }

  return true;
}
