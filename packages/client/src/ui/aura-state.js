/**
 * Step 7.4: client-side aura registry.
 *
 * The token layer computes aura memberships discretely (after a token moves,
 * a token is added/removed, or actor effects change) and publishes them here.
 * React consumers (character sheet / chat) read the registry when they prepare
 * an actor, instead of recomputing geometry on every render.
 *
 * The registry stores:
 *   - memberships by token id (the exact shape returned by
 *     `Rules.SurfacesAndAuras.evaluateSceneAuras`);
 *   - actor id -> memberships, resolved from the token snapshot;
 *   - the active aura circles for canvas/hover consumers.
 */

let membershipsByTokenId = {};
let membershipsByActorId = {};
let activeAuras = [];
let revision = 0;

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

/**
 * Publish a new aura evaluation.
 *
 * @param {{
 *   membershipsByTokenId?: Record<string, object[]>,
 *   activeAuras?: object[],
 *   tokenActorIds?: Record<string, string|null>
 * }} state
 * @returns {{revision:number, membershipsByActorId:Record<string, object[]>}}
 */
export function setAuraState(state) {
  const source = state && typeof state === "object" ? state : {};
  membershipsByTokenId =
    source.membershipsByTokenId &&
    typeof source.membershipsByTokenId === "object"
      ? source.membershipsByTokenId
      : {};
  activeAuras = asArray(source.activeAuras);

  const tokenActorIds =
    source.tokenActorIds && typeof source.tokenActorIds === "object"
      ? source.tokenActorIds
      : {};
  const byActor = {};
  for (const [tokenId, memberships] of Object.entries(
    membershipsByTokenId,
  )) {
    const actorId = tokenActorIds[tokenId];
    if (!actorId) {
      continue;
    }
    if (!byActor[actorId]) {
      byActor[actorId] = [];
    }
    byActor[actorId].push(...asArray(memberships));
  }
  membershipsByActorId = byActor;
  revision += 1;

  if (typeof window !== "undefined" && typeof CustomEvent === "function") {
    window.dispatchEvent(
      new CustomEvent("pf2e:auras-updated", {
        detail: {
          revision: revision,
          activeAuras: activeAuras,
          membershipsByTokenId: membershipsByTokenId,
          membershipsByActorId: membershipsByActorId,
        },
      }),
    );
  }
  return { revision: revision, membershipsByActorId: membershipsByActorId };
}

/** Memberships currently affecting one actor. */
export function getActorAuras(actorId) {
  if (typeof actorId !== "string" || actorId === "") {
    return [];
  }
  return asArray(membershipsByActorId[actorId]);
}

/** Memberships currently affecting one token. */
export function getTokenAuras(tokenId) {
  if (typeof tokenId !== "string" || tokenId === "") {
    return [];
  }
  return asArray(membershipsByTokenId[tokenId]);
}

/** Active aura circles (source token, radius in feet, affected token ids). */
export function getActiveAuras() {
  return activeAuras;
}

/** Monotonic revision used by React effects to refresh prepared data. */
export function getAuraRevision() {
  return revision;
}

/** Test/debug helper; never called by production code. */
export function resetAuraState() {
  membershipsByTokenId = {};
  membershipsByActorId = {};
  activeAuras = [];
  revision += 1;
}
