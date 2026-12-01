// Foundry damage tags embed a second bracket (`@Damage[2d6[fire]]`), so the
// outer capture must accept one nested bracket level instead of stopping at the
// first `]`.
const ENRICHER_REGEX = /@(Check|Damage|UUID|Template)\[((?:[^\[\]]|\[[^\]]*\])*)\](?:\{([^}]+)\})?/gi;

const TEMPLATE_SHAPES = new Set(["burst", "emanation", "cone", "line"]);

const TEMPLATE_DEFAULT_FEET = {
  burst: 20,
  emanation: 15,
  cone: 15,
  line: 30,
};

function parseCheckParams(rawInside, customLabel) {
  const parts = String(rawInside || "").split("|").map((p) => p.trim()).filter(Boolean);
  let checkType = "";
  let dc = null;
  let basic = false;

  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === "basic") {
      basic = true;
      continue;
    }
    const colonIdx = part.indexOf(":");
    if (colonIdx !== -1) {
      const key = part.slice(0, colonIdx).trim().toLowerCase();
      const val = part.slice(colonIdx + 1).trim();
      if (key === "type") checkType = val.toLowerCase();
      else if (key === "dc") {
        const parsed = Number(val);
        if (Number.isFinite(parsed)) dc = parsed;
      } else if (key === "basic") {
        basic = val.toLowerCase() !== "false";
      }
    } else if (!checkType) {
      checkType = lower;
    }
  }

  return {
    type: "check",
    checkType: checkType || "flat",
    dc,
    basic,
    label: customLabel || null,
    raw: rawInside
  };
}

function parseDamageParams(rawInside, customLabel) {
  const clean = String(rawInside || "").trim();
  // Примеры: 2d6[fire], (1d8+4)[slashing], 4d6[vitality,healing], 1d10
  const typeMatch = clean.match(/\[([^\]]+)\]/);
  const formula = clean.replace(/\[[^\]]+\]/g, "").replace(/[()]/g, "").trim() || "1d4";
  const rawTraits = typeMatch
    ? typeMatch[1].split(",").map((t) => t.trim().toLowerCase()).filter(Boolean)
    : [];

  const damageType = rawTraits[0] || "untyped";
  const traits = rawTraits.slice(1);

  return {
    type: "damage",
    formula,
    damageType,
    traits,
    label: customLabel || null,
    raw: rawInside
  };
}

function parseUuidParams(rawInside, customLabel) {
  const uuid = String(rawInside || "").trim();
  const segments = uuid.split(".");
  const tail = segments[segments.length - 1] || uuid;
  return {
    type: "uuid",
    uuid,
    targetSlug: tail,
    label: customLabel || tail,
    raw: rawInside
  };
}

/**
 * Разбирает Foundry-тег `@Template[...]` на форму, дистанцию и опциональную
 * ширину. Поддерживаются оба формата: `@Template[type:burst|distance:20]` и
 * `@Template[cone|distance:15]{Конус}` (а также `emanation`, `line`, `width:5`).
 */
function parseTemplateParams(rawInside, customLabel) {
  const parts = String(rawInside || "")
    .split("|")
    .map((p) => p.trim())
    .filter(Boolean);

  let shape = "";
  let distanceFeet = null;
  let widthFeet = null;

  for (const part of parts) {
    const lower = part.toLowerCase();
    const colonIdx = part.indexOf(":");
    if (colonIdx !== -1) {
      const key = part.slice(0, colonIdx).trim().toLowerCase();
      const val = part.slice(colonIdx + 1).trim();
      if (key === "type" || key === "shape") {
        const candidate = val.toLowerCase();
        if (TEMPLATE_SHAPES.has(candidate)) {
          shape = candidate;
        }
      } else if (key === "distance") {
        const parsed = Number(val);
        if (Number.isFinite(parsed)) {
          distanceFeet = parsed;
        }
      } else if (key === "width") {
        const parsed = Number(val);
        if (Number.isFinite(parsed)) {
          widthFeet = parsed;
        }
      }
    } else if (!shape && TEMPLATE_SHAPES.has(lower)) {
      shape = lower;
    }
  }

  if (!shape) {
    shape = "burst";
  }
  if (distanceFeet === null) {
    distanceFeet = TEMPLATE_DEFAULT_FEET[shape];
  }

  return {
    type: "template",
    shape,
    distanceFeet,
    widthFeet,
    label: customLabel || null,
    raw: rawInside
  };
}

/**
 * Разбирает строку текста на массив безопасных токенов:
 * { type: "text", text } | { type: "check", ... } | { type: "damage", ... } | { type: "uuid", ... } | { type: "template", ... }
 */
export function parseEnrichedText(input) {
  const text = String(input ?? "");
  if (!text) return [];

  const tokens = [];
  let lastIndex = 0;
  ENRICHER_REGEX.lastIndex = 0;

  let match;
  while ((match = ENRICHER_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: "text", text: text.slice(lastIndex, match.index) });
    }

    const kind = match[1].toLowerCase();
    const inside = match[2];
    const customLabel = match[3] ? match[3].trim() : null;

    if (kind === "check") tokens.push(parseCheckParams(inside, customLabel));
    else if (kind === "damage") tokens.push(parseDamageParams(inside, customLabel));
    else if (kind === "uuid") tokens.push(parseUuidParams(inside, customLabel));
    else if (kind === "template") tokens.push(parseTemplateParams(inside, customLabel));

    lastIndex = ENRICHER_REGEX.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: "text", text: text.slice(lastIndex) });
  }

  return tokens;
}
