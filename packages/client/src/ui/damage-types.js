/**
 * Step 6.9: shared PF2e damage types for hazardous surfaces.
 *
 * The toolbar's damage picker, the in-game surface dialog and the canvas layer
 * all read this single table so the stored `damageType` ids cannot drift.
 * `color` is only used by the picker swatch/indicator; it is never persisted.
 */
export const DAMAGE_TYPES = Object.freeze([
  { id: "fire", label: "Огонь", color: "#e25822" },
  { id: "cold", label: "Холод", color: "#5aa9e6" },
  { id: "acid", label: "Кислота", color: "#7fbf3f" },
  { id: "electricity", label: "Электричество", color: "#f2c94c" },
  { id: "sonic", label: "Звук", color: "#a855f7" },
  { id: "poison", label: "Яд", color: "#4caf70" },
  { id: "bludgeoning", label: "Дробящий", color: "#9c7a55" },
  { id: "piercing", label: "Колющий", color: "#c9b79c" },
  { id: "slashing", label: "Рубящий", color: "#b85c5c" },
  { id: "bleed", label: "Кровотечение", color: "#a01f1f" },
  { id: "mental", label: "Ментальный", color: "#c56bd8" },
  { id: "spirit", label: "Дух", color: "#8fd3e8" },
  { id: "void", label: "Пустота", color: "#5b3a8f" },
  { id: "vitality", label: "Жизненность", color: "#e8d36b" },
  { id: "force", label: "Сила", color: "#4f7fd8" },
  { id: "untyped", label: "Без типа", color: "#a0a0a0" },
]);

const DAMAGE_TYPE_BY_ID = new Map(
  DAMAGE_TYPES.map((entry) => [entry.id, entry]),
);

export const DEFAULT_DAMAGE_TYPE = "fire";

export function normalizeDamageType(value) {
  const id = typeof value === "string" ? value.trim().toLowerCase() : "";
  return DAMAGE_TYPE_BY_ID.has(id) ? id : DEFAULT_DAMAGE_TYPE;
}

export function damageTypeLabel(value) {
  const entry = DAMAGE_TYPE_BY_ID.get(normalizeDamageType(value));
  return entry ? entry.label : "";
}

export function damageTypeColor(value) {
  const entry = DAMAGE_TYPE_BY_ID.get(normalizeDamageType(value));
  return entry ? entry.color : "#a0a0a0";
}
