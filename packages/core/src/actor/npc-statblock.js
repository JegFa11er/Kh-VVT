(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PF2ENpcStatblock = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const ABILITY_KEYS = ["str", "dex", "con", "int", "wis", "cha"];

  function toInt(val, fallback = 0) {
    const n = Number(val);
    return Number.isFinite(n) ? Math.trunc(n) : fallback;
  }

  function readActionGlyph(item) {
    const actionType = String(item?.system?.actionType?.value || "passive").toLowerCase();
    const actionsVal = item?.system?.actions?.value;
    if (actionType === "reaction") return "R";
    if (actionType === "free") return "F";
    if (actionType === "action") {
      const count = toInt(actionsVal, 1);
      if (count >= 1 && count <= 3) return String(count);
      return "1";
    }
    return null;
  }

  function normalizeIwrList(list) {
    if (!Array.isArray(list)) return [];
    return list
      .map((entry) => {
        if (typeof entry === "string") return { type: entry, value: null, exceptions: [] };
        const type = String(entry?.type || entry?.slug || "").trim();
        if (!type) return null;
        return {
          type,
          value: entry?.value != null ? toInt(entry.value, 0) : null,
          exceptions: Array.isArray(entry?.exceptions) ? entry.exceptions.map(String) : []
        };
      })
      .filter(Boolean);
  }

  function normalizeSenses(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) {
      return raw
        .map((s) => {
          if (typeof s === "string") return { type: s, range: null, acuity: null };
          const type = String(s?.type || s?.slug || s?.label || "").trim();
          if (!type) return null;
          return {
            type,
            range: s?.range != null ? toInt(s.range, null) : null,
            acuity: s?.acuity || null
          };
        })
        .filter(Boolean);
    }
    if (typeof raw === "object") {
      return Object.entries(raw)
        .filter(([, v]) => Boolean(v))
        .map(([k, v]) => ({
          type: k,
          range: typeof v === "object" && v?.range != null ? toInt(v.range, null) : null,
          acuity: typeof v === "object" ? v?.acuity || null : null
        }));
    }
    return [];
  }

  function extractSkills(system) {
    const rawSkills = system?.skills;
    if (!rawSkills || typeof rawSkills !== "object") return [];
    const list = [];
    for (const [slug, data] of Object.entries(rawSkills)) {
      if (!data || typeof data !== "object") continue;
      const mod = data.base ?? data.mod ?? data.value;
      if (mod == null) continue;
      list.push({
        slug,
        label: data.label || slug,
        mod: toInt(mod, 0),
        special: Array.isArray(data.special) ? data.special : []
      });
    }
    return list.sort((a, b) => a.slug.localeCompare(b.slug));
  }

  function extractStrikes(items) {
    if (!Array.isArray(items)) return [];
    const strikes = [];

    for (const item of items) {
      if (!item || item.type !== "melee") continue;
      const traits = Array.isArray(item.system?.traits?.value)
        ? item.system.traits.value.map((t) => String(t).toLowerCase())
        : [];
      const weaponType = String(item.system?.weaponType?.value || "").toLowerCase();
      const isRanged =
        weaponType === "ranged" ||
        traits.some((t) => t.startsWith("range-") || t.startsWith("thrown"));

      const bonus = toInt(item.system?.bonus?.value ?? item.system?.bonus, 0);
      const isAgile = traits.includes("agile");
      const mapStep = isAgile ? 4 : 5;

      const rawRolls = item.system?.damageRolls;
      const damageRolls = [];
      if (rawRolls && typeof rawRolls === "object") {
        const values = Array.isArray(rawRolls) ? rawRolls : Object.values(rawRolls);
        for (const r of values) {
          if (!r?.damage) continue;
          damageRolls.push({
            formula: String(r.damage).trim(),
            damageType: String(r.damageType || "untyped").toLowerCase(),
            category: r.category || null
          });
        }
      }

      const attackEffects = Array.isArray(item.system?.attackEffects?.value)
        ? item.system.attackEffects.value.map(String)
        : [];

      strikes.push({
        id: item.id || item._id || item.name,
        name: item.name || "Strike",
        kind: isRanged ? "ranged" : "melee",
        glyph: "1",
        bonus,
        map2: bonus - mapStep,
        map3: bonus - mapStep * 2,
        isAgile,
        traits,
        damageRolls,
        attackEffects,
        description: item.system?.description?.value || ""
      });
    }

    return strikes;
  }

  function extractAbilities(items) {
    const groups = { interaction: [], defensive: [], offensive: [] };
    if (!Array.isArray(items)) return groups;

    for (const item of items) {
      if (!item || item.type !== "action") continue;
      const rawCat = String(item.system?.category || "").toLowerCase();
      const glyph = readActionGlyph(item);
      const traits = Array.isArray(item.system?.traits?.value) ? item.system.traits.value.map(String) : [];

      let targetGroup = "offensive";
      if (rawCat === "interaction") targetGroup = "interaction";
      else if (rawCat === "defensive") targetGroup = "defensive";
      else if (rawCat === "offensive") targetGroup = "offensive";
      else if (glyph === "R") targetGroup = "defensive";

      groups[targetGroup].push({
        id: item.id || item._id || item.name,
        name: item.name || "Ability",
        glyph,
        category: targetGroup,
        traits,
        description: item.system?.description?.value || ""
      });
    }

    return groups;
  }

  function extractSpellcasting(items) {
    if (!Array.isArray(items)) return [];
    const entries = items.filter((i) => i && i.type === "spellcastingEntry");
    const spells = items.filter((i) => i && i.type === "spell");

    return entries.map((entry) => {
      const entryId = entry.id || entry._id;
      const dc = toInt(entry.system?.spelldc?.dc ?? entry.system?.spelldc?.value, 10);
      const attack = toInt(entry.system?.spelldc?.value, dc - 10);
      const tradition = String(entry.system?.tradition?.value || "").toLowerCase();
      const preparedType = String(entry.system?.prepared?.value || "innate").toLowerCase();

      const linkedSpells = spells
        .filter((sp) => (sp.system?.location?.value || sp.entryId) === entryId)
        .map((sp) => ({
          id: sp.id || sp._id || sp.name,
          name: sp.name || "Spell",
          rank: toInt(sp.system?.level?.value ?? sp.level, 0),
          glyph: sp.system?.time?.value ? String(sp.system.time.value) : null,
          traits: Array.isArray(sp.system?.traits?.value) ? sp.system.traits.value : [],
          save: sp.system?.defense?.save || sp.system?.save || null,
          description: sp.system?.description?.value || ""
        }))
        .sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name));

      return {
        id: entryId,
        name: entry.name || "Spells",
        tradition,
        preparedType,
        dc,
        attack,
        spells: linkedSpells
      };
    });
  }

  function extractEquipment(items) {
    if (!Array.isArray(items)) return [];
    const equipTypes = new Set(["weapon", "armor", "shield", "equipment", "consumable", "treasure", "backpack"]);
    return items
      .filter((i) => i && equipTypes.has(i.type))
      .map((i) => ({
        id: i.id || i._id || i.name,
        name: i.name || "Item",
        type: i.type,
        quantity: toInt(i.system?.quantity, 1),
        description: i.system?.description?.value || ""
      }));
  }

  /**
   * Подготавливает компактный статблок NPC или Hazard из документа pf2e-reference / директории актёров.
   */
  function prepareNpcStatblock(actor) {
    const sys = actor?.system || {};
    const items = Array.isArray(actor?.items) ? actor.items : [];
    const actorType = String(actor?.actorType || actor?.type || "npc").toLowerCase();
    const isHazard = actorType === "hazard";

    const level = toInt(sys.details?.level?.value ?? actor?.level, 0);
    const rarity = String(sys.traits?.rarity || "common").toLowerCase();
    const size = String(sys.traits?.size?.value || "med").toLowerCase();
    const traits = Array.isArray(sys.traits?.value) ? sys.traits.value.map(String) : [];

    const acVal = toInt(sys.attributes?.ac?.value ?? sys.derived?.armorClass?.value, 10);
    const hpMax = Math.max(0, toInt(sys.attributes?.hp?.max ?? sys.derived?.hp?.max, 10));
    const hpVal = Math.max(0, toInt(sys.attributes?.hp?.value ?? sys.derived?.hp?.value, hpMax));
    const hpTemp = Math.max(0, toInt(sys.attributes?.hp?.temp, 0));

    const saves = {
      fortitude: {
        value: toInt(sys.saves?.fortitude?.value ?? sys.saves?.fortitude?.mod, 0),
        detail: sys.saves?.fortitude?.saveDetail || ""
      },
      reflex: {
        value: toInt(sys.saves?.reflex?.value ?? sys.saves?.reflex?.mod, 0),
        detail: sys.saves?.reflex?.saveDetail || ""
      },
      will: {
        value: toInt(sys.saves?.will?.value ?? sys.saves?.will?.mod, 0),
        detail: sys.saves?.will?.saveDetail || ""
      }
    };

    const abilities = {};
    for (const k of ABILITY_KEYS) {
      abilities[k] = toInt(sys.abilities?.[k]?.mod, 0);
    }

    const otherSpeeds = Array.isArray(sys.attributes?.speed?.otherSpeeds)
      ? sys.attributes.speed.otherSpeeds.map((s) => ({
          type: String(s.type || ""),
          value: toInt(s.value, 0)
        }))
      : [];

    const speed = {
      land: toInt(sys.attributes?.speed?.value ?? sys.speeds?.land, isHazard ? 0 : 25),
      other: otherSpeeds,
      details: sys.attributes?.speed?.details || ""
    };

    const abilityGroups = extractAbilities(items);

    const base = {
      id: actor?.id || null,
      name: actor?.name || (isHazard ? "Hazard" : "Creature"),
      img: actor?.img || "",
      actorType: isHazard ? "hazard" : "npc",
      isHazard,
      level,
      rarity,
      size,
      traits,
      ac: { value: acVal, details: sys.attributes?.ac?.details || "" },
      hp: {
        value: hpVal,
        max: hpMax,
        temp: hpTemp,
        details: sys.attributes?.hp?.details || ""
      },
      hardness: toInt(sys.attributes?.hardness, 0),
      immunities: normalizeIwrList(sys.attributes?.immunities),
      weaknesses: normalizeIwrList(sys.attributes?.weaknesses),
      resistances: normalizeIwrList(sys.attributes?.resistances),
      saves,
      abilities,
      perception: {
        mod: toInt(sys.perception?.mod ?? sys.attributes?.perception?.value, 0),
        senses: normalizeSenses(sys.perception?.senses || sys.traits?.senses),
        details: sys.perception?.details || ""
      },
      languages: {
        list: Array.isArray(sys.details?.languages?.value) ? sys.details.languages.value.map(String) : [],
        details: sys.details?.languages?.details || ""
      },
      skills: extractSkills(sys),
      speed,
      strikes: extractStrikes(items),
      interactionAbilities: abilityGroups.interaction,
      defensiveAbilities: abilityGroups.defensive,
      offensiveAbilities: abilityGroups.offensive,
      spellcasting: extractSpellcasting(items),
      equipment: extractEquipment(items),
      blurb: sys.details?.blurb || "",
      publicNotes: sys.details?.publicNotes || ""
    };

    if (isHazard) {
      const stealthMod = toInt(sys.attributes?.stealth?.value, 0);
      base.hazard = {
        isComplex: Boolean(sys.details?.isComplex),
        stealthMod,
        stealthDc: 10 + stealthMod,
        stealthDetails: sys.attributes?.stealth?.details || "",
        disable: sys.details?.disable || "",
        routine: sys.details?.routine || "",
        reset: sys.details?.reset || "",
        description: sys.details?.description || ""
      };
    }

    return base;
  }

  return {
    readActionGlyph,
    prepareNpcStatblock
  };
});
