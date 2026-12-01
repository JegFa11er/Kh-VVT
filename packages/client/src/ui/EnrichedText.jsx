import { useMemo, useState } from "react";

import { formatMessage, getLanguage, useTranslation } from "./i18n.js";
import { useStore } from "./StoreContext.jsx";
import { parseEnrichedText } from "./text-enricher.js";
import { collectDamageTargets } from "./damage-application.js";
import { getActorAuras } from "./aura-state.js";
import { showToast } from "./toast.js";
import {
  SKILL_BY_KEY,
  iwrLabel,
  perceptionModifier,
  prepareActorData,
  saveModifier,
  skillModifier,
} from "./windows/character/character-data.js";
import ItemSheetModal from "./windows/character/ItemSheetModal.jsx";
import UiIcon from "./icons/UiIcon.jsx";

const SAVE_ALIASES = {
  fort: "fortitude",
  fortitude: "fortitude",
  "fortitude-save": "fortitude",
  ref: "reflex",
  reflex: "reflex",
  "reflex-save": "reflex",
  will: "will",
  "will-save": "will",
};

const SAVE_LABEL_KEYS = {
  fortitude: ["PF2E.Platform.Chat.Save.Fortitude", "Fortitude"],
  reflex: ["PF2E.Platform.Chat.Save.Reflex", "Reflex"],
  will: ["PF2E.Platform.Chat.Save.Will", "Will"],
};

const COMPENDIUM_CATEGORIES = [
  "spells",
  "feats",
  "equipment",
  "monsters",
  "actions",
  "ancestries",
  "backgrounds",
  "classes",
  "heritages",
];

const TEMPLATE_SHAPE_LABEL_KEYS = {
  burst: ["PF2E.Platform.Template.Burst", "Burst"],
  emanation: ["PF2E.Platform.Template.Emanation", "Emanation"],
  cone: ["PF2E.Platform.Template.Cone", "Cone"],
  line: ["PF2E.Platform.Template.Line", "Line"],
};

/** UUID resolution cache shared by every EnrichedText instance. */
const UUID_CACHE = new Map();

function normalizeSlug(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-");
}

function normalizeName(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9а-яё]+/gi, "");
}

function humanizeSlug(value) {
  return String(value || "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function preparedActorSystem(actor) {
  if (!actor || typeof actor !== "object") {
    return null;
  }
  try {
    const prepared = prepareActorData(actor, {
      activeAuras: getActorAuras(actor.id),
    });
    return prepared.system || actor.system || null;
  } catch (error) {
    return actor.system || null;
  }
}

function skillLabel(skillKey, t) {
  if (skillKey === "perception") {
    return t("PF2E.Platform.Npc.Perception", "Perception");
  }
  const meta = SKILL_BY_KEY[skillKey];
  if (!meta) {
    return humanizeSlug(skillKey);
  }
  return t(meta.labelKey, meta.name || meta.label || skillKey);
}

function checkDisplayLabel(token, dc, t, language) {
  const dcLabel = t("PF2E.Platform.Enricher.DC", "DC");
  const normalizedType = normalizeSlug(token.checkType);
  const saveType = SAVE_ALIASES[normalizedType];
  const dcSuffix = Number.isFinite(dc) ? " (" + dcLabel + " " + dc + ")" : "";

  if (token.label) {
    return token.label + dcSuffix;
  }
  if (normalizedType === "flat") {
    const flatLabel = t("PF2E.Platform.Enricher.Check", "Check");
    return Number.isFinite(dc)
      ? flatLabel + " " + dcLabel + " " + dc
      : flatLabel;
  }
  if (saveType) {
    const base = token.basic
      ? t("PF2E.Platform.Enricher.BasicSave", "Basic Save")
      : t("PF2E.Platform.Enricher.Save", "Saving Throw");
    const saveEntry = SAVE_LABEL_KEYS[saveType];
    const saveLabel = t(saveEntry[0], saveEntry[1]);
    return base + " " + saveLabel + dcSuffix;
  }
  const label = skillLabel(normalizedType, t);
  return Number.isFinite(dc)
    ? label + " " + dcLabel + " " + dc
    : label || t("PF2E.Platform.Enricher.Check", "Check");
}

function damageDisplayLabel(token, t, language) {
  if (token.label) {
    return token.label;
  }
  const typeLabel =
    token.damageType && token.damageType !== "untyped"
      ? iwrLabel(token.damageType, language)
      : t("PF2E.Platform.Enricher.Untyped", "untyped");
  return token.formula + " " + typeLabel;
}

function templateDisplayLabel(token, t) {
  if (token.label) {
    return token.label;
  }
  const entry = TEMPLATE_SHAPE_LABEL_KEYS[token.shape] || TEMPLATE_SHAPE_LABEL_KEYS.burst;
  const shapeLabel = t(entry[0], entry[1]);
  const feet = t("PF2E.Platform.Template.Feet", "ft.");
  return shapeLabel + " " + token.distanceFeet + " " + feet;
}

function modifierFormula(modifier) {
  const value = Number(modifier) || 0;
  if (value === 0) {
    return "1d20";
  }
  return "1d20" + (value > 0 ? "+" + value : String(value));
}

function actorCheckModifier(actor, checkType) {
  const system = preparedActorSystem(actor);
  if (!system) {
    return 0;
  }
  const normalizedType = normalizeSlug(checkType);
  const saveType = SAVE_ALIASES[normalizedType];
  if (saveType) {
    return saveModifier(system, saveType);
  }
  if (normalizedType === "perception") {
    return perceptionModifier(system);
  }
  if (normalizedType === "flat") {
    return 0;
  }
  const meta = SKILL_BY_KEY[normalizedType];
  return skillModifier(system, normalizedType, meta ? meta.ability : "int");
}

function selectedTargets({ tokenLayer, memberId, directories }) {
  return collectDamageTargets({
    tokenLayer: tokenLayer || null,
    memberId: memberId || null,
    directories: directories || null,
  });
}

function inferCompendiumCategory(uuid) {
  const parts = String(uuid || "").split(".");
  const pack = parts.length > 1 ? parts.slice(1, -2).join(".").toLowerCase() : "";
  const hints = [
    ["spells", /spell/],
    ["equipment", /equipment|weapon|armor|shield/],
    ["feats", /feat|class-?feature|ancestry-?feature/],
    ["monsters", /bestiary|monster|npc/],
    ["actions", /action/],
    ["ancestries", /ancestr/],
    ["backgrounds", /background/],
    ["classes", /class(?!-?feature)/],
    ["heritages", /heritage/],
  ];
  for (const [category, pattern] of hints) {
    if (pattern.test(pack)) {
      return category;
    }
  }
  return null;
}

function pickCatalogEntry(entries, candidates) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return null;
  }
  const wanted = candidates
    .map(normalizeName)
    .filter((value) => value !== "");
  for (const entry of entries) {
    const name = normalizeName(entry && entry.name);
    if (name !== "" && wanted.includes(name)) {
      return entry;
    }
  }
  return entries[0];
}

async function fetchJson(url) {
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) {
    throw new Error("Request failed: " + response.status);
  }
  return response.json();
}

/**
 * Resolve a Foundry `@UUID[...]` tag to a compendium document (or a directory
 * entry). The compendium build stores documents by hash id, so the readable
 * tail of the UUID is used as a name search rather than as an id lookup.
 */
async function resolveUuid(token, language) {
  const cacheKey = token.uuid + "|" + language;
  if (UUID_CACHE.has(cacheKey)) {
    return UUID_CACHE.get(cacheKey);
  }

  const tail = token.targetSlug || token.uuid;
  const candidates = [tail, token.label].filter(Boolean);
  const inferred = inferCompendiumCategory(token.uuid);
  const categories = inferred
    ? [inferred].concat(COMPENDIUM_CATEGORIES.filter((entry) => entry !== inferred))
    : COMPENDIUM_CATEGORIES;

  for (const category of categories) {
    for (const query of candidates) {
      try {
        const entries = await fetchJson(
          "/api/compendiums/" +
            encodeURIComponent(category) +
            "?search=" +
            encodeURIComponent(query) +
            "&limit=10&lang=" +
            encodeURIComponent(language),
        );
        const entry = pickCatalogEntry(entries, candidates);
        if (!entry) {
          continue;
        }
        try {
          const full = await fetchJson(
            "/api/compendiums/" +
              encodeURIComponent(category) +
              "/" +
              encodeURIComponent(entry.id) +
              "?lang=" +
              encodeURIComponent(language),
          );
          UUID_CACHE.set(cacheKey, full);
          return full;
        } catch (error) {
          UUID_CACHE.set(cacheKey, entry);
          return entry;
        }
      } catch (error) {
        // Category missing in this build — try the next one.
      }
    }
  }

  return null;
}

/**
 * Phase 9.4: render Foundry inline tags (`@Check`, `@Damage`, `@UUID`) as
 * clickable chips without ever injecting raw HTML. `parseEnrichedText` returns
 * plain tokens, so the component stays safe for chat, journals and item sheets.
 */
export default function EnrichedText({
  text,
  actor = null,
  defaultDc = null,
  className = "",
}) {
  const { t, language } = useTranslation();
  const { networkClient, directories, myUserId, setActiveTool, setActiveSubTool } =
    useStore();
  const [openItem, setOpenItem] = useState(null);
  const tokens = useMemo(() => parseEnrichedText(text), [text]);

  const liveTokenLayer = () =>
    typeof window !== "undefined" && window.pf2e
      ? window.pf2e.tokenLayer
      : null;

  const memberId =
    myUserId ||
    (typeof window !== "undefined" && window.pf2e?.network
      ? window.pf2e.network.playerId
      : null);

  const fallbackActor = () => {
    const targets = selectedTargets({
      tokenLayer: liveTokenLayer(),
      memberId,
      directories,
    });
    return targets.find((target) => target.actor)?.actor || null;
  };

  const sendChat = (payload) => {
    if (!networkClient) {
      showToast(
        t(
          "PF2E.Platform.Enricher.NoConnection",
          "No connection to the server.",
        ),
        { kind: "error" },
      );
      return;
    }
    networkClient.sendChatMessage(payload).catch((error) => {
      showToast(
        (error && error.message) ||
          t("PF2E.Platform.Enricher.SendFailed", "Failed to send the roll."),
        { kind: "error" },
      );
    });
  };

  const rollCheck = (token) => {
    const dc = Number.isFinite(token.dc)
      ? token.dc
      : Number.isFinite(defaultDc)
        ? defaultDc
        : null;
    const displayLabel = checkDisplayLabel(token, dc, t, language);
    const normalizedType = normalizeSlug(token.checkType);
    const saveType = SAVE_ALIASES[normalizedType];
    const activeActor = actor || fallbackActor();

    if (saveType && Number.isFinite(dc)) {
      const targets = selectedTargets({
        tokenLayer: liveTokenLayer(),
        memberId,
        directories,
      });
      if (targets.length === 0 && activeActor) {
        targets.push({
          tokenId: null,
          actor: activeActor,
          actorId: activeActor.id || null,
          name: activeActor.name || t("PF2E.Platform.Enricher.Unnamed", "Actor"),
        });
      }
      if (targets.length > 0) {
        const saveEntry = SAVE_LABEL_KEYS[saveType];
        const saveLabel = t(saveEntry[0], saveEntry[1]);
        sendChat({
          text:
            displayLabel +
            " — " +
            saveLabel +
            " (" +
            t("PF2E.Platform.Chat.DCShort", "DC") +
            " " +
            dc +
            ")",
          visibility: "public",
          card: {
            type: "spell-card",
            name: displayLabel,
            saveType: saveType,
            dc: dc,
            basicSave: Boolean(token.basic),
          },
          roll: {
            kind: "save",
            saveType: saveType,
            dc: dc,
            basic: Boolean(token.basic),
            targets: targets.map((target) => ({
              tokenId: target.tokenId,
              actorId: target.actorId,
              name: target.name,
              modifier: actorCheckModifier(target.actor || activeActor, saveType),
            })),
          },
        });
        return;
      }
    }

    const modifier = activeActor
      ? actorCheckModifier(activeActor, normalizedType)
      : 0;
    sendChat({
      text: "/r " + modifierFormula(modifier) + " " + displayLabel,
      visibility: "public",
    });
  };

  const rollDamage = (token) => {
    const displayLabel = damageDisplayLabel(token, t, language);
    const traits = Array.isArray(token.traits) ? token.traits : [];
    const rollLabel =
      token.label || t("PF2E.Platform.Chat.DamageName", "Damage");
    sendChat({
      text: "/r " + token.formula + " " + rollLabel,
      visibility: "public",
      card: {
        type: "damage-card",
        name: displayLabel || token.formula,
        damageType: token.damageType || "untyped",
        damageTraits: traits,
        description: displayLabel,
      },
    });
  };

  const openUuid = async (token) => {
    const label = token.label || token.targetSlug || token.uuid;
    try {
      const resolved = await resolveUuid(token, language || getLanguage());
      if (resolved) {
        setOpenItem(resolved);
        return;
      }
      const entries = ["items", "actors", "journals"].flatMap((kind) =>
        Array.isArray(directories?.[kind]?.entries)
          ? directories[kind].entries
          : [],
      );
      const wanted = [token.targetSlug, token.label]
        .map(normalizeName)
        .filter(Boolean);
      const local = entries.find(
        (entry) =>
          entry &&
          (normalizeName(entry.name) === normalizeName(token.targetSlug) ||
            wanted.includes(normalizeName(entry.name)) ||
            entry.id === token.targetSlug),
      );
      if (local) {
        setOpenItem(local);
        return;
      }
      showToast(
        formatMessage(
          t(
            "PF2E.Platform.Enricher.UuidNotFound",
            'Could not find "{name}" in the compendium.',
          ),
          { name: label },
        ),
        { kind: "error" },
      );
    } catch (error) {
      showToast(
        (error && error.message) ||
          t(
            "PF2E.Platform.Enricher.UuidNotFound",
            'Could not find "{name}" in the compendium.',
          ),
        { kind: "error" },
      );
    }
  };

  const activateTemplate = (token) => {
    const shape = token.shape;
    const distanceFeet = token.distanceFeet;
    // Switch the left HUD to the Template category and select the shape so the
    // toolbar highlight follows the click.
    if (typeof setActiveTool === "function") {
      setActiveTool("template");
    }
    if (typeof setActiveSubTool === "function") {
      setActiveSubTool(shape);
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("pf2e:activate-template", {
          detail: {
            shape: shape,
            distanceFeet: distanceFeet,
            widthFeet: token.widthFeet,
          },
        }),
      );
    }
    showToast(
      t(
        "PF2E.Platform.Template.ReadyToast",
        "Шаблон готов — кликните на карту для размещения.",
      ),
      { kind: "info" },
    );
  };

  if (tokens.length === 0) {
    return null;
  }

  return (
    <>
      <div className={"pf2e-enriched " + className}>
        {tokens.map((token, index) => {
          if (token.type === "text") {
            return <span key={"text-" + index}>{token.text}</span>;
          }
          if (token.type === "check") {
            const dc = Number.isFinite(token.dc)
              ? token.dc
              : Number.isFinite(defaultDc)
                ? defaultDc
                : null;
            const label = checkDisplayLabel(token, dc, t, language);
            return (
              <button
                key={"check-" + index}
                type="button"
                className="pf2e-inline-roll pf2e-inline-roll--check"
                title={formatMessage(
                  t(
                    "PF2E.Platform.Enricher.CheckTitle",
                    "Roll check: {label}",
                  ),
                  { label },
                )}
                onClick={() => rollCheck(token)}
              >
                <UiIcon name="d20" size={14} /> {label}
              </button>
            );
          }
          if (token.type === "damage") {
            const label = damageDisplayLabel(token, t, language);
            return (
              <button
                key={"damage-" + index}
                type="button"
                className="pf2e-inline-roll pf2e-inline-roll--damage"
                title={formatMessage(
                  t(
                    "PF2E.Platform.Enricher.DamageTitle",
                    "Roll damage: {label}",
                  ),
                  { label },
                )}
                onClick={() => rollDamage(token)}
              >
                <UiIcon name="activity" size={14} /> {label}
              </button>
            );
          }
          if (token.type === "template") {
            const label = templateDisplayLabel(token, t);
            return (
              <button
                key={"template-" + index}
                type="button"
                className="pf2e-inline-template"
                title={formatMessage(
                  t(
                    "PF2E.Platform.Enricher.TemplateTitle",
                    "Place template: {label}",
                  ),
                  { label },
                )}
                onClick={() => activateTemplate(token)}
              >
                <UiIcon name="ruler" size={14} /> {label}
              </button>
            );
          }
          const label = token.label || token.targetSlug || token.uuid;
          return (
            <button
              key={"uuid-" + index}
              type="button"
              className="pf2e-inline-uuid"
              title={formatMessage(
                t("PF2E.Platform.Enricher.UuidTitle", "Open: {name}"),
                { name: label },
              )}
              onClick={() => openUuid(token)}
            >
              <UiIcon name="book" size={14} /> {label}
            </button>
          );
        })}
      </div>
      {openItem ? (
        <ItemSheetModal
          item={openItem}
          title={openItem.name}
          canEdit={false}
          onClose={() => setOpenItem(null)}
        />
      ) : null}
    </>
  );
}
