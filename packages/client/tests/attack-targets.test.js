import assert from "node:assert/strict";
import test from "node:test";

import {
  actorCombatSnapshot,
  buildAttackRollPayload,
  buildTacticalContext,
  collectTargetSnapshots,
  normalizeConditionRow,
  normalizeConditions,
  tokenCombatSnapshot,
} from "../src/ui/attack-targets.js";

function makeActor(options) {
  const opts = options || {};
  return {
    id: opts.id || "actor-1",
    name: opts.name || "Hero",
    system: {
      derived: { armorClass: { value: opts.ac === undefined ? 18 : opts.ac } },
      attributes: { ac: { value: opts.ac === undefined ? 18 : opts.ac } },
      conditions: opts.conditions || [],
    },
  };
}

function makeTokenLayer(targetsByUser, tokens) {
  return {
    targetsByUser: targetsByUser || {},
    tokens: new Map(tokens || []),
  };
}

test("condition rows normalize from strings, sheet rows and combatants", function () {
  assert.deepEqual(normalizeConditionRow("Off-Guard"), {
    value: "off-guard",
    value2: 0,
  });
  assert.deepEqual(normalizeConditionRow({ value: "frightened", value2: 2 }), {
    value: "frightened",
    value2: 2,
  });
  assert.deepEqual(normalizeConditionRow({ slug: "prone", value: null }), {
    value: "prone",
    value2: 0,
  });
  assert.deepEqual(normalizeConditionRow({ value: { value: "sickened", value2: 1 } }), {
    value: "sickened",
    value2: 1,
  });
  assert.equal(normalizeConditionRow(null), null);
  assert.deepEqual(normalizeConditions(["", "concealed"]), [
    { value: "concealed", value2: 0 },
  ]);
});

test("actor snapshots carry the prepared AC and normalized conditions", function () {
  const snapshot = actorCombatSnapshot(
    makeActor({ conditions: [{ value: "off-guard", value2: 0 }] }),
  );
  assert.equal(snapshot.id, "actor-1");
  assert.equal(snapshot.name, "Hero");
  assert.equal(snapshot.ac, 18);
  assert.deepEqual(snapshot.conditions, [{ value: "off-guard", value2: 0 }]);
});

test("actor-linked tokens resolve through the actor directory", function () {
  const actor = makeActor({ id: "actor-7", name: "Guard", ac: 16 });
  const token = {
    combatantId: "token-7",
    actorTokenId: "token-7",
    actorId: "actor-7",
  };

  const snapshot = tokenCombatSnapshot(token, {
    actors: { entries: [actor] },
  });
  assert.equal(snapshot.tokenId, "token-7");
  assert.equal(snapshot.actorId, "actor-7");
  assert.equal(snapshot.name, "Guard");
  assert.equal(snapshot.ac, 16);
});

test("combatant tokens fall back to the serialized combatant AC", function () {
  const snapshot = tokenCombatSnapshot({
    combatantId: "combatant-1",
    combatantData: {
      name: "Ogre",
      ac: 17,
      conditions: [{ slug: "frightened", value: 1 }],
    },
  });
  assert.equal(snapshot.tokenId, "combatant-1");
  assert.equal(snapshot.name, "Ogre");
  assert.equal(snapshot.ac, 17);
  assert.deepEqual(snapshot.conditions, [{ value: "frightened", value2: 1 }]);
});

test("collectTargetSnapshots only returns this member's valid targets", function () {
  const actor = makeActor({ id: "actor-1", name: "Hero", ac: 18 });
  const tokenLayer = makeTokenLayer(
    { "player-1": ["token-1", "token-missing"], "player-2": ["token-2"] },
    [
      [
        "token-1",
        {
          combatantId: "token-1",
          actorTokenId: "token-1",
          actorData: actor,
        },
      ],
      [
        "token-2",
        {
          combatantId: "token-2",
          combatantData: { name: "Ally", ac: 20, conditions: [] },
        },
      ],
    ],
  );

  const targets = collectTargetSnapshots(tokenLayer, "player-1");
  assert.equal(targets.length, 1);
  assert.equal(targets[0].tokenId, "token-1");
  assert.equal(targets[0].ac, 18);

  assert.deepEqual(collectTargetSnapshots(tokenLayer, "unknown"), []);
});

test("buildAttackRollPayload is omitted without targets", function () {
  const actor = makeActor();
  const layer = makeTokenLayer({}, []);

  assert.equal(
    buildAttackRollPayload({ actor, tokenLayer: layer, memberId: "player-1" }),
    null,
  );

  layer.targetsByUser = { "player-1": ["token-1"] };
  layer.tokens.set("token-1", {
    combatantId: "token-1",
    actorData: actor,
  });

  const payload = buildAttackRollPayload({
    actor,
    tokenLayer: layer,
    memberId: "player-1",
  });
  assert.equal(payload.kind, "attack");
  assert.equal(payload.attacker.id, "actor-1");
  assert.equal(payload.targets.length, 1);
  assert.equal(payload.targets[0].tokenId, "token-1");
});

function tacticalToken(id, gridX, gridY, actorOverrides) {
  const actor = makeActor(
    Object.assign({ id: id + "-actor", name: id, ac: 15 }, actorOverrides || {}),
  );
  return {
    actorTokenId: id,
    actorData: actor,
    gridX: gridX,
    gridY: gridY,
    disposition: 1,
  };
}

test("buildTacticalContext detects opposite-side flanking", function () {
  const attacker = tacticalToken("attacker", 2, 1);
  const target = tacticalToken("target", 3, 1);
  target.disposition = -1;
  const ally = tacticalToken("ally", 4, 1);

  const tactical = buildTacticalContext({
    attackerToken: attacker,
    targetToken: target,
    tokens: [attacker, target, ally],
    walls: [],
    gridSize: 100,
  });

  assert.equal(tactical.isFlanked, true);
  assert.deepEqual(tactical.flankingAllyIds, ["ally"]);
  assert.equal(tactical.coverBonus, 0);
});

test("buildTacticalContext detects Lesser Cover from an intervening creature", function () {
  const attacker = tacticalToken("attacker", 0, 0);
  const target = tacticalToken("target", 3, 0);
  target.disposition = -1;
  const blocker = tacticalToken("blocker", 1, 0);

  const tactical = buildTacticalContext({
    attackerToken: attacker,
    targetToken: target,
    tokens: [attacker, target, blocker],
    walls: [],
    gridSize: 100,
  });

  assert.equal(tactical.isFlanked, false);
  assert.equal(tactical.coverLevel, "lesser");
  assert.equal(tactical.coverBonus, 1);
  assert.equal(tactical.coverSource, "creature");
});

test("buildTacticalContext detects Standard Cover from a closed wall", function () {
  const attacker = tacticalToken("attacker", 0, 0);
  const target = tacticalToken("target", 2, 0);
  target.disposition = -1;

  const tactical = buildTacticalContext({
    attackerToken: attacker,
    targetToken: target,
    tokens: [attacker, target],
    walls: [{ type: "door", open: false, x1: 150, y1: 0, x2: 150, y2: 100 }],
    gridSize: 100,
  });

  assert.equal(tactical.coverLevel, "standard");
  assert.equal(tactical.coverBonus, 2);
  assert.equal(tactical.coverSource, "wall");
});

test("buildAttackRollPayload attaches tactical context per target", function () {
  const attacker = tacticalToken("token-hero", 2, 1);
  const target = tacticalToken("token-target", 3, 1, { ac: 16 });
  target.disposition = -1;
  const ally = tacticalToken("token-ally", 4, 1);
  const layer = makeTokenLayer(
    { "player-1": ["token-target"] },
    [
      ["token-hero", attacker],
      ["token-target", target],
      ["token-ally", ally],
    ],
  );

  const payload = buildAttackRollPayload({
    actor: attacker.actorData,
    tokenLayer: layer,
    memberId: "player-1",
    tokens: [attacker, target, ally],
    walls: [],
    gridSize: 100,
  });

  assert.equal(payload.targets.length, 1);
  assert.equal(payload.targets[0].tactical.isFlanked, true);
  assert.equal(payload.targets[0].tactical.coverBonus, 0);
  assert.deepEqual(payload.targets[0].tactical.flankingAllyIds, ["token-ally"]);
});

test("buildAttackRollPayload is melee-only for flanking but always checks cover", function () {
  const attacker = tacticalToken("token-hero", 2, 1);
  const target = tacticalToken("token-target", 3, 1, { ac: 16 });
  target.disposition = -1;
  const ally = tacticalToken("token-ally", 4, 1);
  const layer = makeTokenLayer(
    { "player-1": ["token-target"] },
    [
      ["token-hero", attacker],
      ["token-target", target],
      ["token-ally", ally],
    ],
  );

  const payload = buildAttackRollPayload({
    actor: attacker.actorData,
    tokenLayer: layer,
    memberId: "player-1",
    tokens: [attacker, target, ally],
    walls: [],
    gridSize: 100,
    melee: false,
  });

  assert.equal(payload.targets[0].tactical.isFlanked, false);
  assert.equal(payload.targets[0].tactical.coverBonus, 0);
});
