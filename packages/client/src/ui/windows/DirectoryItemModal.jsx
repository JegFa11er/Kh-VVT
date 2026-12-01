import { useMemo, useState } from "react";

import { handleIconError, PLACEHOLDER_IMAGE, resolveIconPath } from "../icon-resolver.js";
import { ModalShell } from "./character/CharacterModals.jsx";
import useWindowShade from "./useWindowShade.js";

const ITEM_TYPES = ["weapon", "armor", "shield", "equipment", "consumable", "feat", "spell", "action"];

function plainObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function copyObject(value) {
  return JSON.parse(JSON.stringify(plainObject(value)));
}

function setNested(source, path, value) {
  let node = source;
  for (const part of path.slice(0, -1)) {
    node[part] = plainObject(node[part]);
    node = node[part];
  }
  node[path[path.length - 1]] = value;
}

export default function DirectoryItemModal({ item, onSave, onClose }) {
  const { shaded, headerDoubleClickProps, headerDragProps } = useWindowShade();
  const system = plainObject(item?.system);
  const initialRules = Array.isArray(system.rules) ? system.rules : [];
  const [name, setName] = useState(item?.name || "");
  const [itemType, setItemType] = useState(item?.itemType || item?.type || "equipment");
  const [level, setLevel] = useState(String(item?.level ?? system.level?.value ?? 0));
  const [img, setImg] = useState(item?.img || "");
  const [traits, setTraits] = useState((Array.isArray(item?.traits) ? item.traits : Array.isArray(system.traits?.value) ? system.traits.value : []).join(", "));
  const [description, setDescription] = useState(item?.description || system.description?.value || "");
  const [bulk, setBulk] = useState(String(system.bulk?.value ?? system.bulk ?? ""));
  const [price, setPrice] = useState(String(system.price?.value ?? system.price ?? ""));
  const [damageDie, setDamageDie] = useState(system.damage?.die || "");
  const [damageType, setDamageType] = useState(system.damage?.damageType || "");
  const [acBonus, setAcBonus] = useState(String(system.acBonus?.value ?? system.acBonus ?? ""));
  const [hardness, setHardness] = useState(String(system.hardness?.value ?? system.hardness ?? ""));
  const [hp, setHp] = useState(String(system.hp?.max ?? system.hp?.value ?? ""));
  const [rulesText, setRulesText] = useState(() => JSON.stringify(initialRules, null, 2));
  const [error, setError] = useState("");
  const iconPath = useMemo(() => resolveIconPath(img, { type: itemType, traits: traits.split(",").map((value) => value.trim()) }), [img, itemType, traits]);

  const addRule = (key) => {
    const next = [...(parseRules(rulesText) || [])];
    next.push(key === "FlatModifier"
      ? { key: "FlatModifier", selector: "ac", value: 1 }
      : { key: "RollOption", option: "custom:item-option", value: true });
    setRulesText(JSON.stringify(next, null, 2));
    setError("");
  };

  function parseRules(text) {
    try {
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed) || parsed.some((rule) => !rule || typeof rule !== "object" || Array.isArray(rule))) {
        throw new Error("Правила должны быть JSON-массивом объектов.");
      }
      return parsed;
    } catch (parseError) {
      setError(parseError.message || "Некорректный JSON.");
      return null;
    }
  }

  const submit = (event) => {
    event.preventDefault();
    const rules = parseRules(rulesText);
    if (!rules) return;
    setError("");
    if (!name.trim()) {
      setError("Укажите название предмета.");
      return;
    }
    const nextSystem = copyObject(system);
    setNested(nextSystem, ["level", "value"], Number(level) || 0);
    setNested(nextSystem, ["traits", "value"], traits.split(",").map((value) => value.trim()).filter(Boolean));
    setNested(nextSystem, ["description", "value"], description);
    setNested(nextSystem, ["bulk", "value"], bulk);
    setNested(nextSystem, ["price", "value"], price);
    if (itemType === "weapon") {
      setNested(nextSystem, ["damage", "die"], damageDie);
      setNested(nextSystem, ["damage", "damageType"], damageType);
    }
    if (["armor", "shield"].includes(itemType)) {
      setNested(nextSystem, ["acBonus", "value"], Number(acBonus) || 0);
      setNested(nextSystem, ["hardness", "value"], Number(hardness) || 0);
      setNested(nextSystem, ["hp", "max"], Number(hp) || 0);
      setNested(nextSystem, ["hp", "value"], Math.min(Number(system.hp?.value ?? hp) || 0, Number(hp) || 0));
    }
    nextSystem.rules = rules;
    onSave({
      name: name.trim(),
      itemType,
      level: Number(level) || 0,
      img: img.trim(),
      system: nextSystem,
      description,
      traits: traits.split(",").map((value) => value.trim()).filter(Boolean),
    });
  };

  const field = (label, value, setValue, type = "text") => (
    <label className="modal-field directory-item-field" key={label}>
      <span className="modal-field__label">{label}</span>
      <input className="ui-input" type={type} value={value} onChange={(event) => setValue(event.target.value)} />
    </label>
  );

  return (
      <ModalShell
        title="Редактирование предмета"
        icon="package"
        onClose={onClose}
        wide
        shaded={shaded}
        headerProps={{ ...headerDragProps, ...headerDoubleClickProps }}
        footer={(
          <>
            <button type="button" className="ui-button" onClick={onClose}>Отмена</button>
            <button type="submit" form="directory-item-edit-form" className="ui-button ui-button--primary">Сохранить</button>
          </>
        )}
      >
        <form id="directory-item-edit-form" onSubmit={submit}>
        <div className="directory-item-editor">
          <div className="directory-item-editor__grid">
            {field("Название", name, setName)}
            <label className="modal-field directory-item-field">
              <span className="modal-field__label">Тип предмета</span>
              <select className="ui-input" value={itemType} onChange={(event) => setItemType(event.target.value)}>
                {ITEM_TYPES.map((type) => <option value={type} key={type}>{type}</option>)}
              </select>
            </label>
            {field("Уровень", level, setLevel, "number")}
            {field("Иконка (путь)", img, setImg)}
            {field("Признаки (через запятую)", traits, setTraits)}
            {field("Масса (Bulk)", bulk, setBulk)}
            {field("Цена", price, setPrice)}
            {itemType === "weapon" ? <>
              {field("Кость урона", damageDie, setDamageDie)}
              {field("Тип урона", damageType, setDamageType)}
            </> : null}
            {["armor", "shield"].includes(itemType) ? <>
              {field("Бонус КБ", acBonus, setAcBonus, "number")}
              {field("Твёрдость", hardness, setHardness, "number")}
              {field("ХП", hp, setHp, "number")}
            </> : null}
          </div>
          <div className="directory-item-editor__preview">
            <img src={iconPath || PLACEHOLDER_IMAGE} alt="Предпросмотр предмета" onError={handleIconError} />
          </div>
        </div>
        <label className="modal-field directory-item-field">
          <span className="modal-field__label">Описание</span>
          <textarea className="ui-input directory-item-editor__description" value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <label className="modal-field directory-item-field">
          <span className="modal-field__label">Правила system.rules (JSON-массив)</span>
          <textarea className="ui-input directory-item-editor__rules" spellCheck="false" value={rulesText} onChange={(event) => setRulesText(event.target.value)} />
        </label>
        <div className="directory-item-editor__rule-actions">
          <button type="button" className="ui-button" onClick={() => addRule("FlatModifier")}>+ Добавить правило FlatModifier</button>
          <button type="button" className="ui-button" onClick={() => addRule("RollOption")}>+ Добавить правило RollOption</button>
        </div>
        {error ? <div className="modal-error" role="alert">{error}</div> : null}
        </form>
      </ModalShell>
  );
}
