import assert from "node:assert/strict";
import test from "node:test";

import {
  applyHazardDamage,
  buildHazardCard,
  buildHazardDamage,
  rollHazardTriggers,
} from "../src/ui/surface-hazards.js";
import {
  getActorAuras,
  getActiveAuras,
  getAuraRevision,
  getTokenAuras,
  resetAuraState,
  setAuraState,
} from "../src/ui/aura-state.js";

function makeActor(options) {
  const opts = options || {};
  const hp = opts.hp === undefined ? 20 : opts.hp;
  const max = opts.maxHp === undefined ? 30 : opts.maxHp;
  return {
    id: opts.id || "actor-1",
    name: "Hero",
    system: {
      attributes: {
        hp: { value: hp, max: max },
        immunities: opts.immunities || [],
        weaknesses: opts.weaknesses || [],
        resistances: opts.resistances || [],
      },
      derived: { hp: { value: hp, max: max } },
    },
  };
}

test("hazard triggers are grouped by damage type and rolled", function () {
  const groups = rollHazardTriggers([
    { damageFormula: "1d1", damageType: "fire", surfaceId: "a" },
    { damageFormula: "1d1", damageType: "fire", surfaceId: "b" },
    { damageFormula: "1d1", damageType: "cold", surfaceId: "c" },
  ]);
  assert.equal(groups.length, 2);
  const fire = groups.find((group) => group.type === "fire");
  const cold = groups.find((group) => group.type === "cold");
  assert.equal(fire.total, 2);
  assert.deepEqual(fire.surfaceIds, ["a", "b"]);
  assert.equal(cold.total, 1);
});

test("hazard damage applies the IWR weakness pipeline before HP loss", function () {
  const actor = makeActor({ hp: 20, weaknesses: [{ type: "fire", value: 5 }] });
  const applied = applyHazardDamage(actor, 10, "fire");
  assert.equal(applied.finalDamage, 15);
  assert.equal(applied.previousHp, 20);
  assert.equal(applied.nextHp, 5);
});

test("hazard damage respects immunity and floors HP at zero", function () {
  const immune = makeActor({ hp: 12, immunities: [{ type: "fire" }] });
  const applied = applyHazardDamage(immune, 100, "fire");
  assert.equal(applied.finalDamage, 0);
  assert.equal(applied.nextHp, 12);

  const plain = makeActor({ hp: 3 });
  assert.equal(applyHazardDamage(plain, 100, "slashing").nextHp, 0);
});

test("hazard chat card and damage metadata keep the surface identifiers", function () {
  const card = buildHazardCard({
    name: "Hero",
    damageType: "acid",
    surfaceIds: ["surface-1"],
  });
  assert.equal(card.type, "surface-hazard");
  assert.equal(card.name, "Hero");
  assert.equal(card.damageType, "acid");
  assert.deepEqual(card.surfaceIds, ["surface-1"]);

  const damage = buildHazardDamage({ total: 7, type: "acid" });
  assert.deepEqual(damage, { total: 7, type: "acid", traits: [] });
});

test("aura registry maps token memberships to actors and bumps the revision", function () {
  resetAuraState();
  const before = getAuraRevision();
  const state = setAuraState({
    membershipsByTokenId: {
      "token-source": [],
      "token-ally": [
        {
          sourceTokenId: "token-source",
          auraSlug: "bless",
          label: "Bless",
          rules: [{ key: "FlatModifier", selector: "ac", type: "status", value: 1 }],
        },
      ],
    },
    activeAuras: [{ sourceTokenId: "token-source", slug: "bless", radius: 15 }],
    tokenActorIds: { "token-source": "actor-source", "token-ally": "actor-ally" },
  });
  assert.equal(state.revision, before + 1);
  assert.equal(getActorAuras("actor-ally").length, 1);
  assert.equal(getActorAuras("actor-source").length, 0);
  assert.equal(getTokenAuras("token-ally").length, 1);
  assert.equal(getActiveAuras().length, 1);
});
