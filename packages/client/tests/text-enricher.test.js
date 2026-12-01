import assert from "node:assert/strict";
import test from "node:test";

import { parseEnrichedText } from "../src/ui/text-enricher.js";

test("@Check parses a basic saving throw with a DC", function () {
  const tokens = parseEnrichedText("@Check[type:reflex|dc:22|basic]");
  assert.equal(tokens.length, 1);
  assert.deepEqual(tokens[0], {
    type: "check",
    checkType: "reflex",
    dc: 22,
    basic: true,
    label: null,
    raw: "type:reflex|dc:22|basic",
  });
});

test("@Check parses a skill check with a custom label", function () {
  const tokens = parseEnrichedText("@Check[athletics|dc:15]{Залезть}");
  assert.equal(tokens.length, 1);
  assert.equal(tokens[0].type, "check");
  assert.equal(tokens[0].checkType, "athletics");
  assert.equal(tokens[0].dc, 15);
  assert.equal(tokens[0].basic, false);
  assert.equal(tokens[0].label, "Залезть");
});

test("@Damage parses a type-only formula", function () {
  const tokens = parseEnrichedText("@Damage[6d6[fire]]");
  assert.equal(tokens.length, 1);
  assert.deepEqual(tokens[0], {
    type: "damage",
    formula: "6d6",
    damageType: "fire",
    traits: [],
    label: null,
    raw: "6d6[fire]",
  });
});

test("@Damage parses parenthesised formulas and extra traits", function () {
  const tokens = parseEnrichedText("@Damage[(1d8+4)[slashing,magical]]");
  assert.equal(tokens.length, 1);
  assert.equal(tokens[0].type, "damage");
  assert.equal(tokens[0].formula, "1d8+4");
  assert.equal(tokens[0].damageType, "slashing");
  assert.deepEqual(tokens[0].traits, ["magical"]);
});

test("@UUID parses the pack id, slug and custom label", function () {
  const tokens = parseEnrichedText(
    "@UUID[Compendium.pf2e.spells-srd.Item.Fireball]{Огненный шар}",
  );
  assert.equal(tokens.length, 1);
  assert.deepEqual(tokens[0], {
    type: "uuid",
    uuid: "Compendium.pf2e.spells-srd.Item.Fireball",
    targetSlug: "Fireball",
    label: "Огненный шар",
    raw: "Compendium.pf2e.spells-srd.Item.Fireball",
  });
});

test("@Template parses the typed burst format", function () {
  const tokens = parseEnrichedText("@Template[type:burst|distance:20]");
  assert.equal(tokens.length, 1);
  assert.deepEqual(tokens[0], {
    type: "template",
    shape: "burst",
    distanceFeet: 20,
    widthFeet: null,
    label: null,
    raw: "type:burst|distance:20",
  });
});

test("@Template parses a cone with a custom label", function () {
  const tokens = parseEnrichedText("@Template[cone|distance:15]{Конус}");
  assert.equal(tokens.length, 1);
  assert.equal(tokens[0].type, "template");
  assert.equal(tokens[0].shape, "cone");
  assert.equal(tokens[0].distanceFeet, 15);
  assert.equal(tokens[0].label, "Конус");
});

test("@Template parses emanation, line and a width", function () {
  const emanation = parseEnrichedText("@Template[emanation|distance:10]")[0];
  assert.equal(emanation.shape, "emanation");
  assert.equal(emanation.distanceFeet, 10);

  const line = parseEnrichedText("@Template[line|distance:30|width:5]")[0];
  assert.equal(line.shape, "line");
  assert.equal(line.distanceFeet, 30);
  assert.equal(line.widthFeet, 5);
});

test("mixed text keeps every plain-text fragment between tags", function () {
  const input =
    "Нанесите @Damage[2d6[fire]] урон и попросите @Check[type:will|dc:18] " +
    "или прочитайте @UUID[Compendium.pf2e.spells-srd.Item.Fireball]{Огненный шар}!";
  const tokens = parseEnrichedText(input);

  assert.deepEqual(
    tokens.map((token) => token.type),
    ["text", "damage", "text", "check", "text", "uuid", "text"],
  );
  assert.equal(tokens[0].text, "Нанесите ");
  assert.equal(tokens[2].text, " урон и попросите ");
  assert.equal(tokens[4].text, " или прочитайте ");
  assert.equal(tokens[6].text, "!");
  assert.equal(tokens[1].formula, "2d6");
  assert.equal(tokens[3].checkType, "will");
  assert.equal(tokens[3].dc, 18);
  assert.equal(tokens[5].label, "Огненный шар");
});

test("empty and null input produce no tokens", function () {
  assert.deepEqual(parseEnrichedText(""), []);
  assert.deepEqual(parseEnrichedText(null), []);
  assert.deepEqual(parseEnrichedText(undefined), []);
});
