import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_TYPE_ICONS,
  ICON_THEMES,
  PLACEHOLDER_IMAGE,
  resolveIconPath,
} from "../src/ui/icon-resolver.js";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(TEST_DIR, "..", "public");

/** Step 6.12 strict rule: every mapped icon must exist on disk. */
function assertExists(iconPath) {
  assert.match(iconPath, /^\/systems\/pf2e\/icons\//);
  const absolute = path.join(PUBLIC_DIR, iconPath.replace(/^\//, ""));
  assert.equal(
    fs.existsSync(absolute),
    true,
    `mapped icon does not exist: ${iconPath} (${absolute})`,
  );
}

test("keeps shipped systems/pf2e/icons paths and anchors them", () => {
  assert.equal(
    resolveIconPath("systems/pf2e/icons/spells/fireball.webp"),
    "/systems/pf2e/icons/spells/fireball.webp",
  );
  assert.equal(
    resolveIconPath("/systems/pf2e/icons/spells/fireball.webp"),
    "/systems/pf2e/icons/spells/fireball.webp",
  );
  assert.equal(
    resolveIconPath("  systems/pf2e/icons/actions/OneAction.webp  "),
    "/systems/pf2e/icons/actions/OneAction.webp",
  );
});

test("redirects core fire paths to a real PF2e spell icon", () => {
  const resolved = resolveIconPath(
    "icons/magic/fire/beam-jet-stream-embers.webp",
  );
  assert.equal(resolved, "/systems/pf2e/icons/spells/fireball.webp");
  assertExists(resolved);
});

test("redirects core potion paths to a real equipment icon", () => {
  const resolved = resolveIconPath(
    "icons/consumables/potions/bottle-bubbling-blue.webp",
  );
  assert.equal(
    resolved,
    "/systems/pf2e/icons/equipment/consumables/potions/healing-potion.webp",
  );
  assertExists(resolved);
});

test("redirects core weapon paths to a real weapon icon", () => {
  const resolved = resolveIconPath("icons/weapons/swords/sword-guard.webp");
  assert.equal(
    resolved,
    "/systems/pf2e/icons/equipment/weapons/longsword.webp",
  );
  assertExists(resolved);
});

test("uses traits when the core path itself is thematically neutral", () => {
  const cold = resolveIconPath("icons/magic/unknown/effect.webp", {
    type: "spell",
    traits: ["cold", "water"],
  });
  assert.equal(cold, "/systems/pf2e/icons/spells/ray-of-frost.webp");
  assertExists(cold);

  const lightning = resolveIconPath("icons/unknown/effect.webp", {
    type: "spell",
    traits: { value: ["air", "electricity"] },
  });
  assert.equal(lightning, "/systems/pf2e/icons/spells/lightning-bolt.webp");
  assertExists(lightning);
});

test("falls back to default-icons by document type", () => {
  const cases = [
    ["spell", "spell.svg"],
    ["weapon", "weapon.svg"],
    ["armor", "armor.svg"],
    ["shield", "shield.svg"],
    ["equipment", "equipment.svg"],
    ["consumable", "consumable.svg"],
    ["feat", "feat.svg"],
    ["action", "action.svg"],
    ["ancestry", "ancestry.svg"],
    ["heritage", "heritage.svg"],
    ["background", "background.svg"],
    ["class", "class.svg"],
    ["npc", "npc.svg"],
    ["hazard", "hazard.svg"],
  ];
  for (const [type, file] of cases) {
    const resolved = resolveIconPath("icons/unknown/mystery.webp", { type });
    assert.equal(resolved, `/systems/pf2e/icons/default-icons/${file}`);
    assertExists(resolved);
  }
});

test("empty and Foundry placeholder images fall back by type", () => {
  assert.equal(
    resolveIconPath("", { type: "spell" }),
    "/systems/pf2e/icons/default-icons/spell.svg",
  );
  assert.equal(
    resolveIconPath(null, { type: "weapon" }),
    "/systems/pf2e/icons/default-icons/weapon.svg",
  );
  assert.equal(
    resolveIconPath("systems/pf2e/icons/default-icons/mystery-man.svg", {
      type: "npc",
    }),
    "/systems/pf2e/icons/default-icons/npc.svg",
  );
  assert.equal(
    resolveIconPath("icons/svg/item-placeholder.svg", { type: "equipment" }),
    "/systems/pf2e/icons/default-icons/equipment.svg",
  );
});

test("unknown document type and unknown core path use the final placeholder", () => {
  assert.equal(resolveIconPath(""), PLACEHOLDER_IMAGE);
  assert.equal(
    resolveIconPath("icons/unknown/mystery.webp", { type: "starship" }),
    PLACEHOLDER_IMAGE,
  );
});

test("does not rewrite absolute URLs or root-anchored project paths", () => {
  assert.equal(
    resolveIconPath("https://example.com/icon.webp"),
    "https://example.com/icon.webp",
  );
  assert.equal(
    resolveIconPath("data:image/svg+xml;base64,AAAA"),
    "data:image/svg+xml;base64,AAAA",
  );
  assert.equal(resolveIconPath("/assets/ui/item-placeholder.svg"), "/assets/ui/item-placeholder.svg");
});

test("every theme icon exists in packages/client/public", () => {
  assert.ok(ICON_THEMES.length > 0);
  for (const theme of ICON_THEMES) {
    assertExists(theme.icon);
  }
});

test("every document-type fallback exists in packages/client/public", () => {
  for (const icon of Object.values(DEFAULT_TYPE_ICONS)) {
    assertExists(icon);
  }
});

test("every mapped core path queried by the UI resolves to an existing file", () => {
  const samples = [
    ["icons/magic/fire/beam-jet-stream-embers.webp", "spell"],
    ["icons/magic/water/ball-ice-blue.webp", "spell"],
    ["icons/magic/lightning/bolt-strike-blue.webp", "spell"],
    ["icons/magic/nature/leaf-glow-green.webp", "spell"],
    ["icons/magic/water/wave-water-blue.webp", "spell"],
    ["icons/magic/life/heart-glowing-red.webp", "spell"],
    ["icons/magic/light/beam-rays-yellow.webp", "spell"],
    ["icons/magic/death/skull-humanoid-white.webp", "spell"],
    ["icons/magic/control/mind-blast-purple.webp", "spell"],
    ["icons/consumables/potions/bottle-bubbling-blue.webp", "consumable"],
    ["icons/consumables/scrolls/scroll-worn-tan.webp", "consumable"],
    ["icons/containers/chests/wooden/treasure-chest.webp", "equipment"],
    ["icons/weapons/swords/sword-guard.webp", "weapon"],
    ["icons/weapons/axes/axe-battle-black.webp", "weapon"],
    ["icons/weapons/bows/bow-longbow-brown.webp", "weapon"],
    ["icons/weapons/daggers/dagger-straight-blue.webp", "weapon"],
    ["icons/weapons/polearms/spear-hooked.webp", "weapon"],
    ["icons/weapons/hammers/hammer-war-spiked.webp", "weapon"],
    ["icons/equipment/chest/breastplate-banded-steel.webp", "armor"],
    ["icons/equipment/head/helm-barbute-grey.webp", "armor"],
    ["icons/equipment/feet/boots-armored-steel.webp", "equipment"],
    ["icons/equipment/finger/ring-band-gold.webp", "equipment"],
    ["icons/equipment/neck/amulet-round-gold.webp", "equipment"],
    ["icons/equipment/back/cloak-heavy-black.webp", "equipment"],
    ["icons/equipment/shield/heater-steel-boss.webp", "shield"],
  ];
  for (const [sample, type] of samples) {
    assertExists(resolveIconPath(sample, { type }));
  }
});
