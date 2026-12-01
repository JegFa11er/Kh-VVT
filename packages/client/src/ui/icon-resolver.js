/**
 * Step 6.12 — Icon Path Resolver.
 *
 * Foundry compendium exports reference core image paths (`icons/...`) that are
 * not shipped with this project. The project ships the PF2e system art under
 * `packages/client/public/systems/pf2e/icons/`, so every core path has to be
 * redirected to a real, on-disk file before the browser requests it.
 *
 * The map below is curated from the actual directory tree. Every target was
 * verified to exist under `packages/client/public/`; the unit tests repeat that
 * verification with `fs.existsSync` so a future asset cleanup cannot silently
 * reintroduce broken images.
 */

export const PLACEHOLDER_IMAGE = "/assets/ui/item-placeholder.svg";

/** Root-anchored prefix served by Vite from `packages/client/public`. */
export const ICON_PREFIX = "/systems/pf2e/icons/";

const STORED_ICON_PREFIX = "systems/pf2e/icons/";
const DEFAULT_ICON_PREFIX = ICON_PREFIX + "default-icons/";
const ABSOLUTE_URL_PATTERN = /^(?:data:|blob:|https?:|\/\/)/i;
const CORE_ICON_PATTERN = /^\/?icons\//i;
const ROOT_ANCHORED_PATTERN = /^\//;
const DEFAULT_IMAGE_NAMES = /(?:^|\/)(?:mystery-man|item-placeholder)\.(?:svg|webp|png)$/i;

/**
 * Thematic redirects. Ordered deliberately: magic elements are matched before
 * mundane item categories, and specific weapon forms before the generic
 * "protect/ward" bucket (so `icons/weapons/swords/sword-guard.webp` becomes a
 * sword, not a shield).
 */
export const ICON_THEMES = [
  {
    id: "acid",
    pattern: /\b(?:acid|corrosive|vitriol)\b/,
    icon: ICON_PREFIX + "spells/acid-splash.webp",
  },
  {
    id: "cold",
    pattern: /\b(?:ice|icy|frost|frosted|cold|freezing|frozen|winter|snow|blizzard)\b/,
    icon: ICON_PREFIX + "spells/ray-of-frost.webp",
  },
  {
    id: "fire",
    pattern: /\b(?:fire|fires|flame|flames|flaming|burn|burning|ember|embers|inferno|magma|lava|pyre)\b/,
    icon: ICON_PREFIX + "spells/fireball.webp",
  },
  {
    id: "lightning",
    pattern: /\b(?:lightning|electric|electrical|electricity|storm|thunder|air|wind|windy)\b/,
    icon: ICON_PREFIX + "spells/lightning-bolt.webp",
  },
  {
    id: "nature",
    pattern: /\b(?:nature|natural|vine|vines|plant|plants|earth|stone|rock|forest|thorn|thorns|bramble|leaf|leaves|fungus|fungal)\b/,
    icon: ICON_PREFIX + "spells/entangle.webp",
  },
  {
    id: "water",
    pattern: /\b(?:water|wave|waves|ocean|sea|aqua|aquatic|tide|tidal)\b/,
    icon: ICON_PREFIX + "spells/pillar-of-water.webp",
  },
  {
    id: "healing",
    pattern: /\b(?:heal|healing|restore|restoration|rejuvenate|rejuvenation|vital|vitality|life)\b/,
    icon: ICON_PREFIX + "spells/heal.webp",
  },
  {
    id: "light",
    pattern: /\b(?:holy|radiant|divine|light|sun|sunlight|dawn|glow|glowing)\b/,
    icon: ICON_PREFIX + "spells/searing-light.webp",
  },
  {
    id: "shadow",
    pattern: /\b(?:death|dead|necro|necromancy|necrotic|shadow|shadows|unholy|undead|void|doom|grave)\b/,
    icon: ICON_PREFIX + "spells/shadow-blast.webp",
  },
  {
    id: "mental",
    pattern: /\b(?:mental|mind|psychic|psionic|eye|eyes|illusion|illusions|dream|dreams|fear|charm)\b/,
    icon: ICON_PREFIX + "spells/mindlink.webp",
  },
  {
    id: "potion",
    pattern: /\b(?:potion|potions|elixir|elixirs|flask|flasks|bottle|bottles|vial|vials|tonic|serum|brew|consumable)\b/,
    icon: ICON_PREFIX + "equipment/consumables/potions/healing-potion.webp",
  },
  {
    id: "scroll",
    pattern: /\b(?:scroll|scrolls|parchment|tablet|tablets|tome|tomes|grimoire|journal|manual|codex)\b/,
    icon: ICON_PREFIX + "equipment/consumables/other-consumables/spell-scroll.webp",
  },
  {
    id: "book",
    pattern: /\b(?:book|books|spellbook|spellbooks)\b/,
    icon: ICON_PREFIX + "equipment/adventuring-gear/spellbook.webp",
  },
  {
    id: "wand",
    pattern: /\b(?:wand|wands|rod|rods|scepter|sceptre)\b/,
    icon: ICON_PREFIX + "equipment/wands/magic-wands/magic-wand.webp",
  },
  {
    id: "staff",
    pattern: /\b(?:staff|stave|quarterstaff)\b/,
    icon: ICON_PREFIX + "equipment/staves/staff-of-power.webp",
  },
  {
    id: "sword",
    pattern: /\b(?:sword|swords|blade|blades|saber|sabre|rapier|katana|scimitar|glaive|falchion|longsword|shortsword|greatsword)\b/,
    icon: ICON_PREFIX + "equipment/weapons/longsword.webp",
  },
  {
    id: "axe",
    pattern: /\b(?:axe|axes|hatchet|cleaver|halberd|bardiche)\b/,
    icon: ICON_PREFIX + "equipment/weapons/battle-axe.webp",
  },
  {
    id: "ammo",
    pattern: /\b(?:ammo|ammunition|arrow|arrows|bolt|bolts|bullet|bullets|shot|shots)\b/,
    icon: ICON_PREFIX + "equipment/consumables/ammunition/rounds-small.webp",
  },
  {
    id: "bow",
    pattern: /\b(?:bow|bows|crossbow|crossbows|sling)\b/,
    icon: ICON_PREFIX + "equipment/weapons/longbow.webp",
  },
  {
    id: "dagger",
    pattern: /\b(?:dagger|daggers|knife|knives|kukri|stiletto|dirk)\b/,
    icon: ICON_PREFIX + "equipment/weapons/dagger.webp",
  },
  {
    id: "spear",
    pattern: /\b(?:spear|spears|lance|lances|pike|pikes|javelin|javelins|trident|tridents)\b/,
    icon: ICON_PREFIX + "equipment/weapons/spear.webp",
  },
  {
    id: "mace",
    pattern: /\b(?:mace|maces|hammer|hammers|club|clubs|flail|flails|maul|morningstar)\b/,
    icon: ICON_PREFIX + "equipment/weapons/mace.webp",
  },
  {
    id: "armor",
    pattern: /\b(?:armor|armour|plate|mail|breastplate|cuirass|chainmail)\b/,
    icon: ICON_PREFIX + "equipment/armor/leather-armor.webp",
  },
  {
    id: "helm",
    pattern: /\b(?:helm|helmet|helmets|hat|hats|cap|caps|crown|crowns|circlet)\b/,
    icon: ICON_PREFIX + "equipment/armor/heavy-helmet.webp",
  },
  {
    id: "boots",
    pattern: /\b(?:boot|boots|shoe|shoes|sandal|sandals|slipper|slippers|greave|greaves)\b/,
    icon: ICON_PREFIX + "equipment/worn-items/other-worn-items/boots-of-speed.webp",
  },
  {
    id: "ring",
    pattern: /\b(?:ring|rings|band|bands|signet)\b/,
    icon: ICON_PREFIX + "equipment/worn-items/other-worn-items/ring-of-wizardry.webp",
  },
  {
    id: "amulet",
    pattern: /\b(?:amulet|amulets|necklace|necklaces|pendant|pendants|talisman|talismans|brooch|brooches|medallion)\b/,
    icon: ICON_PREFIX +
      "equipment/worn-items/other-worn-items/channel-protection-amulet.webp",
  },
  {
    id: "cloak",
    pattern: /\b(?:cloak|cloaks|cape|capes|mantle|mantles|robe|robes)\b/,
    icon: ICON_PREFIX +
      "equipment/worn-items/other-worn-items/cloak-of-elvenkind.webp",
  },
  {
    id: "protection",
    pattern: /\b(?:shield|shields|ward|wards|protect|protection|protective|guard|aegis|barrier)\b/,
    icon: ICON_PREFIX + "spells/shield.webp",
  },
];

/**
 * Document-type fallbacks. Keys are lower-cased document types; every value is
 * a shipped file in `systems/pf2e/icons/default-icons/`.
 */
export const DEFAULT_TYPE_ICONS = {
  spell: DEFAULT_ICON_PREFIX + "spell.svg",
  weapon: DEFAULT_ICON_PREFIX + "weapon.svg",
  strike: DEFAULT_ICON_PREFIX + "weapon.svg",
  macro: DEFAULT_ICON_PREFIX + "action.svg",
  skill: DEFAULT_ICON_PREFIX + "lore.svg",
  armor: DEFAULT_ICON_PREFIX + "armor.svg",
  shield: DEFAULT_ICON_PREFIX + "shield.svg",
  equipment: DEFAULT_ICON_PREFIX + "equipment.svg",
  consumable: DEFAULT_ICON_PREFIX + "consumable.svg",
  ammo: DEFAULT_ICON_PREFIX + "ammo.svg",
  ammunition: DEFAULT_ICON_PREFIX + "ammo.svg",
  feat: DEFAULT_ICON_PREFIX + "feat.svg",
  action: DEFAULT_ICON_PREFIX + "action.svg",
  ancestry: DEFAULT_ICON_PREFIX + "ancestry.svg",
  heritage: DEFAULT_ICON_PREFIX + "heritage.svg",
  background: DEFAULT_ICON_PREFIX + "background.svg",
  class: DEFAULT_ICON_PREFIX + "class.svg",
  npc: DEFAULT_ICON_PREFIX + "npc.svg",
  monster: DEFAULT_ICON_PREFIX + "npc.svg",
  creature: DEFAULT_ICON_PREFIX + "npc.svg",
  hazard: DEFAULT_ICON_PREFIX + "hazard.svg",
  condition: DEFAULT_ICON_PREFIX + "condition.svg",
  effect: DEFAULT_ICON_PREFIX + "effect.svg",
  deity: DEFAULT_ICON_PREFIX + "deity.svg",
  familiar: DEFAULT_ICON_PREFIX + "familiar.svg",
  vehicle: DEFAULT_ICON_PREFIX + "vehicle.svg",
  loot: DEFAULT_ICON_PREFIX + "loot.svg",
  treasure: DEFAULT_ICON_PREFIX + "treasure.svg",
  backpack: DEFAULT_ICON_PREFIX + "backpack.svg",
  container: DEFAULT_ICON_PREFIX + "backpack.svg",
  book: DEFAULT_ICON_PREFIX + "book.svg",
  character: DEFAULT_ICON_PREFIX + "character.svg",
  party: DEFAULT_ICON_PREFIX + "party.svg",
  kit: DEFAULT_ICON_PREFIX + "kit.svg",
  spellcastingentry: DEFAULT_ICON_PREFIX + "spellcastingEntry.svg",
  campaignfeature: DEFAULT_ICON_PREFIX + "campaignFeature.svg",
  army: DEFAULT_ICON_PREFIX + "army.svg",
  kingdom: DEFAULT_ICON_PREFIX + "kingdom.svg",
  lore: DEFAULT_ICON_PREFIX + "lore.svg",
  martial: DEFAULT_ICON_PREFIX + "martial.svg",
  melee: DEFAULT_ICON_PREFIX + "melee.svg",
  affliction: DEFAULT_ICON_PREFIX + "affliction.svg",
};

function normalizeType(type) {
  return typeof type === "string" ? type.trim().toLowerCase() : "";
}

function collectTraitStrings(value, output) {
  if (typeof value === "string") {
    output.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      collectTraitStrings(entry, output);
    }
    return;
  }
  if (value && typeof value === "object") {
    // Foundry `system.traits` keeps the list in `value`; compendium exports
    // sometimes keep extra words in `otherTags`.
    if (value.value !== undefined) {
      collectTraitStrings(value.value, output);
    }
    if (value.otherTags !== undefined) {
      collectTraitStrings(value.otherTags, output);
    }
  }
}

/** Flatten trait lists into a single lower-case search string. */
function traitSearchText(traits) {
  const words = [];
  collectTraitStrings(traits, words);
  return words
    .join(" ")
    .toLowerCase()
    .replace(/[,;|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function typeFallback(type) {
  return DEFAULT_TYPE_ICONS[normalizeType(type)] || PLACEHOLDER_IMAGE;
}

/** Redirect a core Foundry `icons/...` path by path/trait keywords. */
function resolveCoreIcon(rawPath, type, traits) {
  const haystack = (rawPath + " " + traitSearchText(traits)).toLowerCase();
  for (const theme of ICON_THEMES) {
    if (theme.pattern.test(haystack)) {
      return theme.icon;
    }
  }
  return typeFallback(type);
}

/**
 * Turn a stored document `img` value into a browser-ready URL.
 *
 * - Empty values and Foundry placeholders (`mystery-man.svg`,
 *   `item-placeholder.svg`) fall back by document type.
 * - `systems/pf2e/icons/...` paths are normalized to a leading slash.
 * - Core Foundry `icons/...` paths are redirected to shipped PF2e art using
 *   path keywords and traits, then the document type, then the final
 *   placeholder.
 *
 * @param {unknown} rawImg
 * @param {{ type?: unknown, traits?: unknown }} [options]
 * @returns {string}
 */
export function resolveIconPath(rawImg, options = {}) {
  const { type, traits } = options || {};

  if (typeof rawImg !== "string") {
    return typeFallback(type);
  }
  const trimmed = rawImg.trim();
  if (trimmed === "" || DEFAULT_IMAGE_NAMES.test(trimmed)) {
    return typeFallback(type);
  }

  if (trimmed.startsWith(STORED_ICON_PREFIX)) {
    return ICON_PREFIX + trimmed.slice(STORED_ICON_PREFIX.length);
  }
  if (trimmed.startsWith(ICON_PREFIX)) {
    return trimmed;
  }
  if (CORE_ICON_PATTERN.test(trimmed)) {
    return resolveCoreIcon(trimmed, type, traits);
  }
  if (ABSOLUTE_URL_PATTERN.test(trimmed)) {
    return trimmed;
  }
  if (ROOT_ANCHORED_PATTERN.test(trimmed)) {
    return trimmed;
  }
  return "/" + trimmed.replace(/^\.?\//, "");
}

/**
 * `onError` handler that swaps a broken icon for the placeholder exactly once,
 * so a missing placeholder cannot trigger an infinite request loop.
 *
 * @param {Event} event
 * @param {string} [fallback]
 */
export function handleIconError(event, fallback = PLACEHOLDER_IMAGE) {
  const image = event && event.currentTarget;
  if (!image || typeof image.getAttribute !== "function") {
    return;
  }
  if (image.getAttribute("src") === fallback) {
    return;
  }
  image.src = fallback;
}
