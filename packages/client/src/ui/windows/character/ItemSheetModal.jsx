import { useEffect, useState } from "react";

import { formatMessage, translateTrait, useTranslation } from "../../i18n.js";
import EnrichedText from "../../EnrichedText.jsx";
import { ModalShell } from "./CharacterModals.jsx";
import { PLACEHOLDER_IMAGE, resolveIconPath } from "../../icon-resolver.js";

/**
 * Step 5.7: read-only item sheet.
 *
 * Every list in the character sheet (feats, inventory, spells) opens this
 * floating window from its pencil button. It renders the complete description,
 * the trait tags and the item's embedded rule elements, mirroring Foundry's
 * item sheet instead of the compact row editor.
 */

const RULE_LABELS = {
  ActiveEffectLike: "PF2E.Platform.Sheet.RuleActiveEffectLike",
  AdjustModifier: "PF2E.Platform.Sheet.RuleAdjustModifier",
  AdjustStrike: "PF2E.Platform.Sheet.RuleAdjustStrike",
  ChoiceSet: "PF2E.Platform.Sheet.RuleChoiceSet",
  DamageDice: "PF2E.Platform.Sheet.RuleDamageDice",
  FlatModifier: "PF2E.Platform.Sheet.RuleFlatModifier",
  GrantItem: "PF2E.Platform.Sheet.RuleGrantItem",
  ItemAlteration: "PF2E.Platform.Sheet.RuleItemAlteration",
  Note: "PF2E.Platform.Sheet.RuleNote",
  RollOption: "PF2E.Platform.Sheet.RuleRollOption",
  Sense: "PF2E.Platform.Sheet.RuleSense",
  SubstituteRoll: "PF2E.Platform.Sheet.RuleSubstituteRoll",
  TokenLight: "PF2E.Platform.Sheet.RuleTokenLight",
  TokenEffectIcon: "PF2E.Platform.Sheet.RuleTokenEffectIcon",
};

const RULE_IGNORED_FIELDS = new Set([
  "key",
  "priority",
  "label",
  "predicate",
  "ignored",
  "requiresEquipped",
]);

function normalizeDescription(value) {
  return String(value || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<\/li>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function itemDescription(item) {
  if (!item) {
    return "";
  }
  const system = item.system && typeof item.system === "object" ? item.system : {};
  const raw =
    item.description !== undefined && item.description !== null
      ? item.description
      : system.description !== undefined
        ? system.description
        : "";
  if (raw && typeof raw === "object") {
    return normalizeDescription(raw.value);
  }
  return normalizeDescription(raw);
}

export function itemTraits(item) {
  if (!item) {
    return [];
  }
  const source =
    item.traits !== undefined && item.traits !== null
      ? item.traits
      : item.system && typeof item.system === "object"
        ? item.system.traits
        : null;
  const values = Array.isArray(source)
    ? source
    : source && typeof source === "object"
      ? Array.isArray(source.value)
        ? source.value
        : []
      : String(source || "").split(",");
  return values
    .map((trait) => String(trait || "").trim())
    .filter((trait) => trait !== "");
}

export function itemRules(item) {
  if (!item) {
    return [];
  }
  const system = item.system && typeof item.system === "object" ? item.system : {};
  const sources = [item.rules, system.rules, item.system?.rules].filter(Array.isArray);
  const seen = new Set();
  const rules = [];
  for (const list of sources) {
    for (const rule of list) {
      if (!rule || typeof rule !== "object") {
        continue;
      }
      const signature = JSON.stringify(rule);
      if (seen.has(signature)) {
        continue;
      }
      seen.add(signature);
      rules.push(rule);
    }
  }
  return rules;
}

function ruleDetail(rule) {
  return Object.entries(rule)
    .filter(([key, value]) => {
      if (RULE_IGNORED_FIELDS.has(key)) {
        return false;
      }
      if (value === undefined || value === null || value === "") {
        return false;
      }
      return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
    })
    .map(([key, value]) => {
      const label = key
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .replace(/^./, (letter) => letter.toUpperCase());
      return label + ": " + String(value);
    })
    .join(" · ");
}

function ruleLabel(rule, t) {
  if (rule.label) {
    return String(rule.label);
  }
  const key = RULE_LABELS[rule.key];
  return key
    ? t(key, String(rule.key))
    : t("PF2E.Platform.Sheet.RuleFallback", "Rule");
}

export default function ItemSheetModal({
  item,
  title,
  onClose,
  onEdit,
  canEdit = false,
  actor = null,
}) {
  const { t } = useTranslation();
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => {
    setImageFailed(false);
  }, [item && item.img]);
  if (!item) {
    return null;
  }
  const imageSrc = imageFailed
    ? PLACEHOLDER_IMAGE
    : resolveIconPath(item && item.img, {
        type: item && item.type,
        traits: itemTraits(item),
      });
  const traits = itemTraits(item);
  const rules = itemRules(item);
  const description = itemDescription(item);
  const system = item.system && typeof item.system === "object" ? item.system : {};
  const levelNode = system.level !== undefined ? system.level : item.level;
  const level =
    levelNode !== null && typeof levelNode === "object"
      ? levelNode.value
      : levelNode;
  const rarity = system.traits?.rarity || item.rarity || "";
  const bulkNode = item.bulk !== undefined ? item.bulk : system.bulk;
  const bulk =
    bulkNode !== null && typeof bulkNode === "object" ? bulkNode.value : bulkNode;
  const meta = [
    { label: t("PF2E.Platform.Sheet.FieldType", "Type"), value: item.type || "—" },
    {
      label: t("PF2E.Platform.Sheet.FieldLevel", "Level"),
      value: level === undefined || level === null ? "—" : String(level),
    },
    {
      label: t("PF2E.Platform.Sheet.FieldRarity", "Rarity"),
      value: rarity || "—",
    },
    {
      label: t("PF2E.Platform.Sheet.FieldMass", "Bulk"),
      value:
        bulk === undefined || bulk === null || bulk === ""
          ? "—"
          : String(bulk),
    },
    {
      label: t("PF2E.Platform.Sheet.FieldQuantity", "Quantity"),
      value: item.quantity === undefined ? "—" : String(item.quantity),
    },
    {
      label: t("PF2E.Platform.Sheet.FieldSource", "Source"),
      value: item.source || system.source?.value || "—",
    },
  ];

  return (
    <ModalShell
      title={title || item.name || t("PF2E.Platform.Sheet.Item", "Item")}
      icon={null}
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="ui-button" onClick={onClose}>
            {t("PF2E.Platform.Sheet.CloseDialog", "Close")}
          </button>
          {canEdit && typeof onEdit === "function" ? (
            <button
              type="button"
              className="ui-button ui-button--primary"
              onClick={() => {
                onClose();
                onEdit(item);
              }}
            >
              {t("PF2E.Platform.Sheet.EditData", "✎ Edit Data")}
            </button>
          ) : null}
        </>
      }
    >
      <article className="pf2e-item-sheet">
        <header className="pf2e-item-sheet__head">
          <span className="pf2e-item-sheet__icon" aria-hidden="true">
            <img
              src={imageSrc}
              alt=""
              loading="lazy"
              onError={() => setImageFailed(true)}
            />
          </span>
          <div className="pf2e-item-sheet__title">
            <h3>{item.name || t("PF2E.Platform.Sheet.Untitled", "Untitled")}</h3>
            <span className="pf2e-item-sheet__subtitle">
              {item.type || t("PF2E.Platform.Sheet.ItemTypeLower", "item")}
              {level !== undefined && level !== null
                ? formatMessage(
                    t(
                      "PF2E.Platform.Sheet.LevelShortSuffix",
                      " · level {level}",
                    ),
                    { level },
                  )
                : ""}
            </span>
          </div>
        </header>

        <dl className="pf2e-item-sheet__meta">
          {meta.map((entry) => (
            <div key={entry.label}>
              <dt>{entry.label}</dt>
              <dd>{entry.value}</dd>
            </div>
          ))}
        </dl>

        <section className="pf2e-item-sheet__section">
          <h4>{t("PF2E.Platform.Sheet.Tags", "Tags")}</h4>
          {traits.length === 0 ? (
            <p className="pf2e-empty-inline">
              {t("PF2E.Platform.Sheet.NoTags", "No tags set.")}
            </p>
          ) : (
            <ul className="pf2e-tag-list pf2e-item-sheet__traits">
              {traits.map((trait, index) => (
                <li className="pf2e-tag" key={trait + ":" + index}>
                  {translateTrait(trait)}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="pf2e-item-sheet__section">
          <h4>{t("PF2E.Platform.Sheet.Description", "Description")}</h4>
          {description ? (
            <EnrichedText
              text={description}
              actor={actor}
              className="pf2e-item-sheet__description"
            />
          ) : (
            <p className="pf2e-empty-inline">
              {t("PF2E.Platform.Sheet.NoDescription", "No description.")}
            </p>
          )}
        </section>

        <section className="pf2e-item-sheet__section">
          <h4>{t("PF2E.Platform.Sheet.ItemRules", "Item Rules")}</h4>
          {rules.length === 0 ? (
            <p className="pf2e-empty-inline">
              {t("PF2E.Platform.Sheet.NoRules", "No rules set.")}
            </p>
          ) : (
            <ol className="pf2e-item-sheet__rules">
              {rules.map((rule, index) => {
                const detail = ruleDetail(rule);
                return (
                  <li key={String(rule.key || "rule") + ":" + index}>
                    <strong>{ruleLabel(rule, t)}</strong>
                    {detail ? <span>{detail}</span> : null}
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </article>
    </ModalShell>
  );
}
