const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

export const MACRO_PRESETS = [
  {
    id: "heal-party",
    nameRu: "Вылечить всю партию",
    nameEn: "Heal Full Party",
    icon: "💚",
    code: [
      "const pcs = api.actors.list().filter((a) => (a.actorType || a.type) === 'character');",
      "let count = 0;",
      "for (const pc of pcs) {",
      "  const maxHp = pc.system?.attributes?.hp?.max ?? pc.system?.derived?.hp?.max ?? 0;",
      "  if (maxHp > 0) {",
      "    await api.actors.setHp(pc.id, maxHp);",
      "    count += 1;",
      "  }",
      "}",
      "api.toast(`Вылечено персонажей: ${count}`);"
    ].join("\n")
  },
  {
    id: "night-light",
    nameRu: "Ночное освещение",
    nameEn: "Toggle Night Darkness",
    icon: "🌙",
    code: [
      "const current = api.scene.getDarkness();",
      "const next = current === 'dark' ? 'light' : 'dark';",
      "api.scene.setDarkness(next);",
      "api.toast(next === 'dark' ? 'Наступила ночь' : 'Наступил день');"
    ].join("\n")
  },
  {
    id: "secret-perception",
    nameRu: "Тайное Восприятие партии",
    nameEn: "Secret Party Perception",
    icon: "👁️",
    code: [
      "const pcs = api.actors.list().filter((a) => (a.actorType || a.type) === 'character');",
      "for (const pc of pcs) {",
      "  const mod = pc.system?.perception?.mod ?? 0;",
      "  const sign = mod >= 0 ? `+${mod}` : String(mod);",
      "  api.roll(`1d20${sign}`, `${pc.name} — Восприятие`, { visibility: 'blind' });",
      "}"
    ].join("\n")
  }
];

/**
 * Создаёт безопасный объект API стола для пользовательских JS-макросов.
 *
 * Every method is a thin, frozen facade over the regular client APIs:
 * actor HP writes go through `networkClient.updateActor` and rolls/chat go
 * through `networkClient.sendChatMessage`, so the server ownership matrix and
 * GM permissions stay authoritative.
 */
export function buildMacroApi({
  networkClient,
  directories,
  role,
  myUserId,
  showToast,
  pf2eGlobal
} = {}) {
  const getActors = () => {
    const entries = directories?.actors?.entries;
    return Array.isArray(entries) ? entries : [];
  };

  const tokenLayer = pf2eGlobal?.tokenLayer || null;
  const lightLayer = pf2eGlobal?.lightLayer || null;
  const visionLayer = pf2eGlobal?.visionLayer || null;

  return Object.freeze({
    role: role || "player",
    userId: myUserId || null,
    toast(message, kind = "info") {
      if (typeof showToast === "function") showToast(String(message ?? ""), { kind });
    },
    chat(text, { visibility = "public" } = {}) {
      if (!networkClient?.sendChatMessage) return Promise.resolve(false);
      return Promise.resolve(
        networkClient.sendChatMessage({ text: String(text ?? ""), visibility }),
      ).catch(() => false);
    },
    roll(formula, label = "", { visibility = "public" } = {}) {
      if (!networkClient?.sendChatMessage) return Promise.resolve(false);
      const suffix = label ? ` ${label}` : "";
      return Promise.resolve(
        networkClient.sendChatMessage({
          text: `/r ${String(formula).trim()}${suffix}`,
          visibility,
        }),
      ).catch(() => false);
    },
    tokens: Object.freeze({
      selected() {
        if (!tokenLayer?.selectedIds) return [];
        const ids = Array.from(tokenLayer.selectedIds);
        return ids.map((id) => tokenLayer.tokens?.get(id)).filter(Boolean);
      },
      targeted() {
        const map = tokenLayer?.targetsByUser || {};
        const ids = Array.isArray(map[myUserId]) ? map[myUserId] : [];
        return ids.map((id) => tokenLayer?.tokens?.get(id)).filter(Boolean);
      },
      all() {
        return tokenLayer?.tokens ? Array.from(tokenLayer.tokens.values()) : [];
      }
    }),
    actors: Object.freeze({
      list: () => getActors(),
      get: (actorId) => getActors().find((a) => a.id === actorId) || null,
      async setHp(actorId, newValue) {
        const actor = getActors().find((a) => a.id === actorId);
        if (!actor || !networkClient?.updateActor) return false;
        const maxHp = Number(actor.system?.attributes?.hp?.max ?? actor.system?.derived?.hp?.max ?? 10) || 10;
        const clamped = Math.max(0, Math.min(maxHp, Math.floor(Number(newValue) || 0)));
        const nextSystem = structuredClone(actor.system || {});
        if (!nextSystem.attributes) nextSystem.attributes = {};
        if (!nextSystem.attributes.hp) nextSystem.attributes.hp = { value: clamped, max: maxHp, temp: 0 };
        nextSystem.attributes.hp.value = clamped;
        if (nextSystem.derived?.hp) nextSystem.derived.hp.value = clamped;
        const request = networkClient.updateActor(actor.id, { system: nextSystem });
        if (request && typeof request.catch === "function") {
          request.catch(() => false);
        }
        return true;
      }
    }),
    scene: Object.freeze({
      getDarkness: () => lightLayer?.darknessLevel || "light",
      setDarkness(level) {
        const valid = ["light", "dim", "dark"].includes(level) ? level : "light";
        if (lightLayer?.setDarknessLevel) lightLayer.setDarknessLevel(valid);
        else if (lightLayer?.setDarkness) lightLayer.setDarkness(valid);
        else if (lightLayer) lightLayer.darknessLevel = valid;
        if (visionLayer?.refresh) visionLayer.refresh();
      }
    })
  });
}

/**
 * Безопасно выполняет код пользовательского макроса с контролем ошибок.
 *
 * The user script receives exactly one argument — the frozen `api` facade —
 * and runs inside an async function so `await` works naturally. Syntax and
 * runtime errors are converted into a result object instead of escaping.
 */
export async function runScriptMacro(code, api) {
  const source = String(code || "").trim();
  if (!source) return { ok: false, error: "Empty macro script" };
  try {
    const fn = new AsyncFunction("api", `"use strict";\n${source}`);
    const result = await fn(api);
    return { ok: true, result };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message };
  }
}
