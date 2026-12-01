import test from "node:test";
import assert from "node:assert/strict";

import { isTargetingShortcut } from "../src/ui/targeting-shortcut.js";

test("physical KeyT works with English and Russian keyboard layouts", () => {
  assert.equal(isTargetingShortcut({ code: "KeyT", key: "t" }), true);
  assert.equal(isTargetingShortcut({ code: "KeyT", key: "T", shiftKey: true }), true);
  assert.equal(isTargetingShortcut({ code: "KeyT", key: "т" }), true);
  assert.equal(isTargetingShortcut({ code: "KeyT", key: "Т", shiftKey: true }), true);
  assert.equal(isTargetingShortcut({ code: "KeyY", key: "н" }), false);
});

test("targeting shortcut ignores text inputs and contenteditable focus", () => {
  for (const tagName of ["INPUT", "TEXTAREA", "SELECT"]) {
    assert.equal(
      isTargetingShortcut({ code: "KeyT", target: { tagName } }),
      false,
      tagName + " focus is ignored",
    );
  }
  assert.equal(
    isTargetingShortcut({
      code: "KeyT",
      target: { tagName: "DIV", isContentEditable: true },
    }),
    false,
  );
  assert.equal(isTargetingShortcut({ code: "KeyT", ctrlKey: true }), false);
  assert.equal(isTargetingShortcut({ code: "KeyT", metaKey: true }), false);
});

test("Shift and Alt modifiers remain available on physical KeyT", () => {
  assert.equal(isTargetingShortcut({ code: "KeyT", shiftKey: true }), true);
  assert.equal(isTargetingShortcut({ code: "KeyT", altKey: true }), true);
  assert.equal(
    isTargetingShortcut({ code: "KeyT", altKey: true, shiftKey: true }),
    true,
  );
});
