/**
 * Thin WebSocket client for the @pf2e/server protocol.
 *
 * The socket always uses a same-origin URL (`/ws`) by default. In development
 * Vite proxies that path to the backend (see vite.config.js); in production the
 * Node server serves both the client build and the WebSocket endpoint on the
 * same port.
 *
 * Server messages come in two shapes:
 *  - envelope: `{ type, payload, requestId }` (session / compendium messages)
 *  - combat:   `{ type, state, logEntries, ... }` (room:* messages)
 * Both are normalised so listeners receive the message body directly.
 */
export class NetworkClient {
  constructor(options = {}) {
    this.url = options.url || NetworkClient.defaultUrl();
    this.sessionId = options.sessionId || NetworkClient.defaultSessionId();
    this.name = options.name || null;
    this.autoReconnect = options.autoReconnect !== false;
    this.reconnectDelay = options.reconnectDelay || 2000;

    /** @type {WebSocket|null} */
    this.socket = null;
    this.connected = false;
    this.role = options.role || "player";
    this.playerId = options.playerId || null;

    this._listeners = new Map();
    this._pending = new Map();
    this._requestCounter = 0;
    this._shouldReconnect = true;

    // Step 6.4: a world import is authoritative for every client. Reloading
    // the page re-runs the lobby/session bootstrap and pulls the new world.
    this.on("room:reload", () => {
      if (typeof window !== "undefined" && window.location) {
        window.location.reload();
      }
    });
  }

  static defaultSessionId() {
    if (typeof window === "undefined") {
      return "default";
    }
    return new URLSearchParams(window.location.search).get("session") || "default";
  }

  static defaultUrl() {
    if (typeof window === "undefined" || !window.location || !window.location.host) {
      return "ws://localhost:3000/ws";
    }

    // Escape hatch for advanced setups: ?server=ws://192.168.1.20:3000/ws
    const override = new URLSearchParams(window.location.search).get("server");
    if (override) {
      return override;
    }

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    return protocol + "//" + window.location.host + "/ws";
  }

  /**
   * Open the WebSocket (idempotent) and join the session as `role`.
   *
   * @param {"gm"|"player"} role
   * @param {string} [playerId] stable member id, useful for reconnect + token control
   * @returns {WebSocket}
   */
  connect(role = "player", playerId) {
    this.role = role === "gm" ? "gm" : "player";
    if (playerId) {
      this.playerId = playerId;
    }

    if (
      this.socket &&
      (this.socket.readyState === WebSocket.OPEN ||
        this.socket.readyState === WebSocket.CONNECTING)
    ) {
      return this.socket;
    }

    this._shouldReconnect = true;
    this.socket = new WebSocket(this.url);

    this.socket.addEventListener("open", () => {
      this.connected = true;
      this.emit("open", { url: this.url });

      const name =
        this.name || (this.role === "gm" ? "Game Master" : "Player");
      this.join({
        sessionId: this.sessionId,
        memberId: this.playerId,
        name,
        role: this.role,
      }).catch((error) => {
        this.emit("error", { message: error.message });
      });
    });

    this.socket.addEventListener("message", (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch (error) {
        this.emit("error", { error: error, raw: event.data });
        return;
      }

      // Room messages carry their fields at the top level, envelopes do not.
      let body = message.payload;
      if (body === undefined || body === null) {
        body = {};
        for (const key of Object.keys(message)) {
          if (key === "type" || key === "payload" || key === "requestId") {
            continue;
          }
          body[key] = message[key];
        }
      }

      if (message.requestId && this._pending.has(message.requestId)) {
        const pending = this._pending.get(message.requestId);
        this._pending.delete(message.requestId);
        if (message.type === "error") {
          pending.reject(
            new Error(
              message.payload && message.payload.message
                ? message.payload.message
                : "Server error",
            ),
          );
        } else {
          pending.resolve(body);
        }
      }

      this.emit(message.type, body);
    });

    this.socket.addEventListener("close", (event) => {
      this.connected = false;
      // Nobody will ever answer these requests; surface the failure to callers
      // instead of leaving them pending forever.
      this._rejectPending(
        new Error("NetworkClient connection closed before the server replied."),
      );
      this.emit("close", { code: event.code, reason: event.reason });
      if (this.autoReconnect && this._shouldReconnect) {
        setTimeout(() => this.connect(this.role, this.playerId), this.reconnectDelay);
      }
    });

    this.socket.addEventListener("error", (event) => {
      this.emit("socket-error", event);
    });

    return this.socket;
  }

  /** Send an action intent to the server (Step 2 action pipeline). */
  sendIntent(action, payload = {}) {
    return this.send(
      "room:action",
      { intent: { action, payload } },
      { expectReply: false },
    );
  }

  /** Subscribe to authoritative combat state broadcasts. */
  onStateUpdate(callback) {
    return this.on("room:state-update", callback);
  }

  /** Subscribe to per-client action rejections (permission / turn errors). */
  onActionError(callback) {
    return this.on("room:action-error", callback);
  }

  /**
   * Subscribe to the room roster (Step 4.3). The callback always receives the
   * array of user profiles, regardless of whether the server sent a bare array
   * or a `{ sessionId, users }` payload.
   */
  onUsersUpdate(callback) {
    return this.on("room:users-update", (payload) => {
      if (Array.isArray(payload)) {
        callback(payload);
        return;
      }
      callback(payload && Array.isArray(payload.users) ? payload.users : []);
    });
  }

  /**
   * Chat (Step 4.4). Messages are sent to the room and the server broadcasts a
   * viewer-filtered `room:chat-update` to every connected client.
   */
  sendChatMessage(data = {}) {
    return this.send(
      "room:chat-message",
      {
        text: typeof data.text === "string" ? data.text : "",
        image: data.image || null,
        visibility: data.visibility || "public",
        card:
          data.card !== null && typeof data.card === "object" ? data.card : null,
        // Step 7.2: typed damage metadata and server-resolved save requests.
        damage:
          data.damage !== null && typeof data.damage === "object"
            ? data.damage
            : null,
        save:
          data.save !== null && typeof data.save === "object" ? data.save : null,
        // Step 7.1: attack macros carry the attacker/target snapshots so the
        // server can resolve the PF2e degree of success for every target.
        roll:
          data.roll !== null && typeof data.roll === "object" ? data.roll : null,
        // Phase 10.4: a Hero Point reroll is a Fortune effect and may not be
        // rerolled again; the server persists this marker with the message.
        heroPoint: data.heroPoint === true,
      },
      { expectReply: false },
    );
  }

  deleteChatMessage(id) {
    return this.send("room:chat-delete", { id: id }, { expectReply: false });
  }

  clearChat() {
    return this.send("room:chat-clear", {}, { expectReply: false });
  }

  /** Change the visibility of an existing message (author or GM). */
  setChatVisibility(id, visibility) {
    return this.send(
      "room:chat-visibility",
      { id: id, visibility: visibility },
      { expectReply: false },
    );
  }

  /**
   * Upload a PNG/JPEG for the chat. Returns `{ url, filename, size, mimetype }`.
   * The upload endpoint is same-origin, so Vite's `/api` proxy handles dev.
   */
  async uploadChatImage(file) {
    const formData = new FormData();
    formData.append("file", file, file.name || "chat-image.png");

    const response = await fetch("/api/upload", {
      method: "POST",
      body: formData,
    });
    let payload = null;
    try {
      payload = await response.json();
    } catch (error) {
      payload = null;
    }

    if (!response.ok) {
      throw new Error(
        (payload && (payload.message || payload.error)) || "Image upload failed.",
      );
    }
    if (!payload || !payload.url) {
      throw new Error("Image upload did not return a URL.");
    }
    return payload;
  }

  /** Subscribe to the viewer-specific chat history. */
  onChatUpdate(callback) {
    return this.on("room:chat-update", (payload) => {
      if (Array.isArray(payload)) {
        callback(payload);
        return;
      }
      callback(payload && Array.isArray(payload.chatLog) ? payload.chatLog : []);
    });
  }

  /**
   * Directory state (Step 4.5). The server broadcasts the complete tree after
   * every create/reorder call, so the UI never needs to merge deltas.
   */
  onDirectoriesUpdate(callback) {
    return this.on("room:directories-update", (payload) => {
      if (payload && payload.directories) {
        callback(payload.directories);
        return;
      }
      callback(payload || null);
    });
  }

  createFolder(kind, data = {}) {
    // Resolve only when the server acknowledges the creation so failures
    // (permission/validation/socket loss) reach the caller's toast handler.
    return this.send("room:create-folder", {
      kind,
      name: data.name,
      color: data.color,
      sortMode: data.sortMode,
    });
  }

  updateDirectoryFolder(kind, folderId, patch = {}) {
    return this.send("room:update-folder", { kind, folderId, patch });
  }

  reorderDirectory(kind, payload = {}) {
    return this.send(
      "room:reorder-directory",
      {
        kind,
        folderIds: payload.folderIds,
        entryIds: payload.entryIds,
        moveEntry: payload.moveEntry,
      },
      { expectReply: false },
    );
  }

  createDirectoryEntry(kind, data = {}) {
    const events = {
      scenes: "room:create-scene",
      actors: "room:create-actor",
      items: "room:create-item",
      journals: "room:create-journal",
    };
    const type = events[kind];
    if (!type) {
      return Promise.reject(new Error("Unknown directory kind: " + kind));
    }
    // The server replies with `room:directory-created` (or `error`) carrying
    // the same requestId; awaiting it turns silent rejections into toasts.
    return this.send(type, data);
  }

  updateDirectoryItem(itemId, data = {}) {
    return this.send("room:update-item", {
      itemId,
      name: data.name,
      itemType: data.itemType,
      level: data.level,
      img: data.img,
      system: data.system,
      description: data.description,
      traits: data.traits,
    });
  }

  /**
   * Remove a directory entry (Step 5.5). The server falls back to the actor
   * ownership check for actors; other kinds are shared directory management.
   */
  deleteDirectoryEntry(kind, entryId) {
    return this.send(
      "room:delete-entry",
      { kind, entryId },
      { expectReply: false },
    );
  }

  /**
   * Persist a player-character sheet (Step 4.8). The server replaces the
   * actor's `system` payload atomically and broadcasts the updated directory.
   * Phase 6.1: `ownership` (or any other omitted field) may be sent on its own;
   * the server only accepts ownership changes from the GM.
   */
  updateActor(actorId, data = {}) {
    return this.send(
      "room:update-actor",
      {
        actorId,
        name: data.name,
        system: data.system,
        items: data.items,
        ownership: data.ownership,
      },
      { expectReply: false },
    );
  }

  /**
   * Step 4.8.5: bind a directory actor to a scene token. The server stores the
   * token inside `scenes[sceneId].tokens` and rebroadcasts the scene canvas.
   */
  createToken(data = {}) {
    return this.send(
      "room:create-token",
      {
        actorId: data.actorId,
        sceneId: data.sceneId || null,
        x: data.x,
        y: data.y,
      },
      { expectReply: false },
    );
  }

  /** Step 7.1: replace this player's target list (`[]` clears it). */
  setTargets(tokenIds) {
    return this.send(
      "room:set-targets",
      { targets: Array.isArray(tokenIds) ? tokenIds : [] },
      { expectReply: false },
    );
  }

  /**
   * Step 7.1: subscribe to the room-wide target map
   * `{ [memberId]: [tokenId, ...] }`. Also fired when a token is deleted.
   */
  onTargetsUpdate(callback) {
    return this.on("room:targets-update", (payload) => {
      callback(payload && payload.targetsByUser ? payload.targetsByUser : {}, payload);
    });
  }

  /**
   * Subscribe to the focused actor-sheet update (`room:update-actor`). The
   * payload carries the complete actor entry, so canvas layers can refresh HP
   * bars without walking the directory tree.
   */
  onActorUpdate(callback) {
    return this.on("room:update-actor", (payload) => {
      if (payload && payload.actor) {
        callback(payload.actor, payload);
        return;
      }
      callback(payload || null, payload || null);
    });
  }

  addJournalPage(journalId, data = {}) {    return this.send(
      "room:journal-page-add",
      { journalId, name: data.name, content: data.content },
      { expectReply: false },
    );
  }

  updateJournalPage(journalId, pageId, data = {}) {
    return this.send(
      "room:journal-page-update",
      { journalId, pageId, name: data.name, content: data.content },
      { expectReply: false },
    );
  }

  deleteJournalPage(journalId, pageId) {
    return this.send(
      "room:journal-page-delete",
      { journalId, pageId },
      { expectReply: false },
    );
  }

  reorderJournalPages(journalId, pageIds) {
    return this.send(
      "room:journal-page-reorder",
      { journalId, pageIds },
      { expectReply: false },
    );
  }

  /**
   * Active-scene manager (Step 4.8). Activating a scene broadcasts
   * `room:scene-activated` with the scene canvas payload.
   */
  activateScene(sceneId) {
    return this.send(
      "room:activate-scene",
      { sceneId: sceneId || null },
      { expectReply: false },
    );
  }

  /**
   * Replace the canvas arrays of a scene. The server stores them on the scene
   * directory entry (`scenes[id].walls/drawings/lights`) and persists
   * `data/session.json`.
   */
  updateSceneCanvas(sceneId, canvas = {}) {
    return this.send(
      "room:scene-canvas-update",
      {
        sceneId: sceneId || null,
        canvas: {
          walls: Array.isArray(canvas.walls) ? canvas.walls : [],
          drawings: Array.isArray(canvas.drawings) ? canvas.drawings : [],
          lights: Array.isArray(canvas.lights) ? canvas.lights : [],
          tokens: Array.isArray(canvas.tokens) ? canvas.tokens : [],
          surfaces: Array.isArray(canvas.surfaces) ? canvas.surfaces : [],
          templates: Array.isArray(canvas.templates) ? canvas.templates : [],
        },
      },
      { expectReply: false },
    );
  }

  onSceneActivated(callback) {
    return this.on("room:scene-activated", callback);
  }

  /**
   * Step 6.9: granular surface mutations. The server stores
   * `scenes[id].surfaces` and rebroadcasts the whole canvas through
   * `room:scene-canvas-update`, so every client repaints the Pixi layer without
   * a React root re-render.
   */
  createSurface(sceneId, surface = {}) {
    return this.send(
      "room:create-surface",
      { sceneId: sceneId || null, surface },
      { expectReply: false },
    );
  }

  updateSurface(sceneId, surface = {}) {
    return this.send(
      "room:update-surface",
      { sceneId: sceneId || null, surface },
      { expectReply: false },
    );
  }

  /** `surfaceId` omitted/null clears every surface on the scene. */
  deleteSurface(sceneId, surfaceId = null) {
    return this.send(
      "room:delete-surface",
      { sceneId: sceneId || null, surfaceId: surfaceId || null },
      { expectReply: false },
    );
  }

  /**
   * Step 8.2: measured template mutations. The server stores
   * `scenes[id].templates` and rebroadcasts the whole canvas via
   * `room:scene-canvas-update`.
   */
  createTemplate(sceneId, template = {}) {
    return this.send(
      "room:create-template",
      { sceneId: sceneId || null, template },
      { expectReply: false },
    );
  }

  updateTemplate(sceneId, template = {}) {
    return this.send(
      "room:update-template",
      { sceneId: sceneId || null, template },
      { expectReply: false },
    );
  }

  /** `templateId` omitted/null clears every template on the scene. */
  deleteTemplate(sceneId, templateId = null) {
    return this.send(
      "room:delete-template",
      { sceneId: sceneId || null, templateId: templateId || null },
      { expectReply: false },
    );
  }

  /**
   * Step 6.8: ask the server to tell every client to warm the browser cache for
   * one scene image. The server resolves `scene.img` from the directory entry
   * and broadcasts `room:preload-scene` with `{ sceneId, img }`.
   */
  preloadScene(sceneId) {
    return this.send(
      "room:preload-scene",
      { sceneId: sceneId || null },
      { expectReply: false },
    );
  }

  onPreloadScene(callback) {
    return this.on("room:preload-scene", callback);
  }

  /** Save a scene configuration patch; fields not present are left untouched. */
  updateScene(sceneId, patch = {}) {
    const settings = patch && typeof patch === "object" ? patch : {};
    return this.send(
      "room:update-scene",
      Object.assign({ sceneId: sceneId || null }, settings),
      { expectReply: false },
    );
  }

  onSceneCanvasUpdate(callback) {
    return this.on("room:scene-canvas-update", callback);
  }

  /**
   * Step 5.3/5.4: persist the accumulated fog-of-war texture for one actor.
   * The payload is a `data:image/png;base64,…` string produced by
   * `renderer.extract.base64()`.
   *
   * @param {string|null} sceneId
   * @param {string|null} fogExploration
   * @param {string|null} [actorId] per-token exploration owner
   */
  updateFog(sceneId, fogExploration, actorId = null) {
    return this.send(
      "room:update-fog",
      {
        sceneId: sceneId || null,
        fogExploration: fogExploration || null,
        actorId: actorId || null,
      },
      { expectReply: false },
    );
  }

  /** Step 5.3: wipe the server copy of the fog and broadcast the reset. */
  resetFog(sceneId) {
    return this.send(
      "room:reset-fog",
      { sceneId: sceneId || null },
      { expectReply: false },
    );
  }

  /** Subscribe to fog texture updates from other clients. */
  onFogUpdate(callback) {
    return this.on("room:fog-update", callback);
  }

  /** Subscribe to fog resets from other clients / the GM. */
  onFogReset(callback) {
    return this.on("room:fog-reset", callback);
  }

  /** Step 4.8.5: acknowledgement of a successfully created scene token. */
  onTokenCreated(callback) {
    return this.on("room:token-created", (payload) => {
      callback(payload && payload.token ? payload.token : payload);
    });
  }

  removeCombatant(combatantId) {
    return this.send(
      "room:remove-combatant",
      { combatantId },
      { expectReply: false },
    );
  }

  /** Combat Tracker controls (Step 4.5). */
  startEncounter(initiative = {}) {    return this.send("room:start", { initiative }, { expectReply: false });
  }

  nextTurn(options = {}) {
    return this.send("room:next-turn", options, { expectReply: false });
  }

  previousTurn() {
    return this.send("room:previous-turn", {}, { expectReply: false });
  }

  nextRound() {
    return this.send("room:next-round", {}, { expectReply: false });
  }

  finishEncounter() {
    return this.send("room:finish-encounter", {}, { expectReply: false });
  }

  /** Update the local player's profile; the server broadcasts the roster. */
  updateProfile(profileData = {}) {
    return this.send(
      "room:update-profile",
      {
        name: profileData.name,
        color: profileData.color,
        pronouns: profileData.pronouns,
        characterId: profileData.characterId ?? null,
      },
      { expectReply: false },
    );
  }

  /**
   * Send a message. When `expectReply` is true, returns a promise resolved by
   * the matching response envelope.
   */
  send(type, payload = {}, options = {}) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error("NetworkClient is not connected."));
    }

    const requestId = options.requestId || "req-" + ++this._requestCounter;
    const envelope = { type, payload, requestId };

    return new Promise((resolve, reject) => {
      if (options.expectReply !== false) {
        this._pending.set(requestId, { resolve, reject });
      } else {
        resolve(null);
      }
      this.socket.send(JSON.stringify(envelope));
    });
  }

  join(options = {}) {
    return this.send("join", {
      sessionId: options.sessionId || this.sessionId || "default",
      memberId: options.memberId,
      name: options.name || this.name || "Player",
      role: options.role || this.role || "player",
      controlledIds: options.controlledIds || [],
    });
  }

  /** Subscribe to a message type ("open", "close" and "error" also work). */
  on(type, handler) {
    if (!this._listeners.has(type)) {
      this._listeners.set(type, new Set());
    }
    this._listeners.get(type).add(handler);
    return () => this.off(type, handler);
  }

  off(type, handler) {
    const set = this._listeners.get(type);
    if (set) {
      set.delete(handler);
    }
  }

  emit(type, payload) {
    const set = this._listeners.get(type);
    if (!set || set.size === 0) {
      return;
    }
    // Copy so a handler may subscribe/unsubscribe while the event dispatches.
    for (const handler of Array.from(set)) {
      try {
        handler(payload);
      } catch (error) {
        // A single broken listener (for example a canvas layer) must never stop
        // the other subscribers: the React store receives its directories
        // through the same `room:directories-update` broadcast.
        this._reportListenerError(type, error);
      }
    }
  }

  /** Log a broken listener and notify `error` subscribers without recursing. */
  _reportListenerError(type, error) {
    if (typeof console !== "undefined" && typeof console.error === "function") {
      console.error('[NetworkClient] "' + type + '" listener failed:', error);
    }
    if (type === "error") {
      return;
    }
    this.emit("error", {
      type: type,
      message: error && error.message ? error.message : String(error),
      error: error,
    });
  }

  /** Reject every in-flight request; their replies can no longer arrive. */
  _rejectPending(error) {
    for (const requestId of Array.from(this._pending.keys())) {
      const pending = this._pending.get(requestId);
      this._pending.delete(requestId);
      if (pending && typeof pending.reject === "function") {
        try {
          pending.reject(error);
        } catch (handled) {
          // An unhandled rejection must not break the socket pipeline.
        }
      }
    }
  }

  close() {
    this._shouldReconnect = false;
    if (this.socket) {
      this.socket.close();
    }
  }
}
