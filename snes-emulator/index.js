(() => {
  // snes-emulator/vendor/snes9x/engine-specs.js
  var EventEmitter = class {
    #listeners = /* @__PURE__ */ new Map();
    /** @param listeners Registered immediately — what `EngineInit.on` carries. */
    constructor(listeners) {
      for (const type of Object.keys(listeners ?? {})) {
        const listener = listeners?.[type];
        if (listener)
          this.on(type, listener);
      }
    }
    /** Registering the same listener twice registers it once, as `EventTarget` does. */
    on(type, listener) {
      let set = this.#listeners.get(type);
      if (!set)
        this.#listeners.set(type, set = /* @__PURE__ */ new Set());
      set.add(listener);
      return this;
    }
    /**
     * The listener is required, as in `EventTarget`. A convenience `off(type)` dropping
     * every listener for a type is a footgun on a page where two components subscribed
     * independently: one unsubscribing would silence the other.
     */
    off(type, listener) {
      const set = this.#listeners.get(type);
      if (set?.delete(listener) && set.size === 0) {
        this.#listeners.delete(type);
      }
      return this;
    }
    /**
     * Takes the **detail**, and wraps it. The rest tuple is what lets an event with no
     * detail be emitted as `emit('exit')` while still checking the ones that have one.
     */
    emit(type, ...[detail]) {
      const set = this.#listeners.get(type);
      if (!set)
        return;
      const event = Object.freeze({ type, detail });
      for (const listener of [...set]) {
        try {
          listener(event);
        } catch (thrown) {
          queueMicrotask(() => {
            throw thrown;
          });
        }
      }
    }
  };
  function hydratePlay(inner, events) {
    const chain = (step) => hydratePlay(inner.then(async (play) => {
      await step(play);
      return play;
    }), events);
    const hydrated = {
      then: (onfulfilled, onrejected) => inner.then(onfulfilled, onrejected),
      catch: (onrejected) => inner.catch(onrejected),
      finally: (onfinally) => inner.finally(onfinally),
      [Symbol.toStringTag]: "PromisePlay",
      config: (patch) => patch === void 0 ? inner.then((play) => play.config()) : chain((play) => play.config(patch)),
      options: (patch) => patch === void 0 ? inner.then((play) => play.options()) : chain((play) => play.options(patch)),
      assets: (patch) => patch === void 0 ? inner.then((play) => play.assets()) : chain((play) => play.assets(patch)),
      storage: (patch) => patch === void 0 ? inner.then((play) => play.storage()) : chain((play) => play.storage(patch)),
      mount: (target) => chain((play) => play.mount(target)),
      on: (type, listener) => {
        events.on(type, listener);
        return hydrated;
      },
      off: (type, listener) => {
        events.off(type, listener);
        return hydrated;
      },
      restart: (options) => chain((play) => play.restart(options)),
      destroy: () => inner.then((play) => play.destroy())
    };
    return hydrated;
  }
  var EnginePlayBase = class {
    #spec;
    #state;
    #events;
    #target;
    /** The target {@link EnginePlayBase.mounted} has already been told about. */
    #attached;
    /**
     * @param events The factory's channel. Omitted only when a play is built on its
     * own; the factory always passes its own, which is what makes `sdk.on(…)` and
     * `play.on(…)` one channel rather than two.
     */
    constructor(spec, init, events) {
      this.#spec = spec;
      this.#events = events ?? new EventEmitter(init?.on);
      this.#state = {
        config: seed(spec.config, init?.config),
        options: seed(spec.options, init?.options),
        assets: seed(spec.assets, init?.assets),
        storage: seed(spec.storage, init?.storage)
      };
      this.#target = init?.mount;
    }
    /** The element is already recorded when this runs. */
    mounted(target) {
    }
    /** A payload changed on a running engine — apply what is `live`, ignore the rest. */
    patched(kind, patch) {
    }
    /**
     * Emit one of this engine's own events.
     *
     * `protected`, so a typed host cannot forge an engine event — but be exact about
     * what that buys: TypeScript erases `protected`, so this is a compile-time guard,
     * not a capability boundary. Plain JavaScript can still reach it. Only the `#`
     * fields below — the channel and the state — are unreachable at runtime.
     */
    emit(type, ...detail) {
      this.#events.emit(type, ...detail);
    }
    /** Where the picture is, for a subclass that needs the element after `mounted()`. */
    get target() {
      return this.#target;
    }
    config(patch) {
      if (arguments.length === 0)
        return Promise.resolve(this.#describe("config"));
      return this.#patch("config", patch);
    }
    options(patch) {
      if (arguments.length === 0)
        return Promise.resolve(this.#describe("options"));
      return this.#patch("options", patch);
    }
    assets(patch) {
      if (arguments.length === 0)
        return Promise.resolve(this.#describe("assets"));
      return this.#patch("assets", patch);
    }
    storage(patch) {
      if (arguments.length === 0)
        return Promise.resolve(this.#describe("storage"));
      return this.#patch("storage", patch);
    }
    mount(target) {
      this.#target = target;
      return this.#run(() => this.#attach());
    }
    on(type, listener) {
      this.#events.on(type, listener);
      return hydratePlay(Promise.resolve(this), this.#events);
    }
    off(type, listener) {
      this.#events.off(type, listener);
      return hydratePlay(Promise.resolve(this), this.#events);
    }
    restart(options) {
      return this.#run(async () => {
        if (options)
          Object.assign(this.#state.options, options);
        await this.#attach();
        const opened = { ...this.#state.options };
        await this.open(opened);
        this.#emitCore("start", opened);
      });
    }
    async destroy() {
      await this.#guard(async () => {
        await this.close();
        this.#target = void 0;
        this.#attached = void 0;
        this.#emitCore("exit", void 0);
      });
    }
    /** Tell the engine where it is, once per distinct target. Reparenting is legal. */
    async #attach() {
      if (!this.#target || this.#target === this.#attached)
        return;
      this.#attached = this.#target;
      await this.mounted(this.#target);
    }
    // ---- Shared machinery ----
    /** One getter's answer: the spec, with the current value written into each entry. */
    #describe(kind) {
      const spec = this.#spec[kind];
      const state2 = this.#state[kind];
      const out = {};
      for (const key of Object.keys(spec)) {
        out[key] = { ...spec[key], value: state2[key] };
      }
      return out;
    }
    /** Cumulative, merged flat, one level — `undefined` is a value, not "leave alone". */
    #patch(kind, patch) {
      Object.assign(this.#state[kind], patch);
      return this.#run(async () => {
        await this.patched(kind, patch ?? {});
      });
    }
    /** A step, as a link in the chain — and as an `error` event if it throws. */
    #run(step) {
      return hydratePlay(this.#guard(step), this.#events);
    }
    /**
     * The rule that errors reach a host **both ways**: the promise rejects *and*
     * `error` is emitted. Written once here rather than at every throw site.
     */
    async #guard(step) {
      try {
        await step();
        return this;
      } catch (thrown) {
        const error = thrown instanceof Error ? thrown : new Error(String(thrown));
        this.#emitCore("error", error);
        throw error;
      }
    }
    /**
     * The core events, emitted from here rather than by a subclass.
     *
     * The cast is the one thing TypeScript will not check here: `emit` takes a rest
     * tuple that is conditional on the detail type, and that conditional stays
     * unresolved while `P` is still a type parameter. It is sound — `EventsOf<P>`
     * always contains `CoreEvents<P>` by construction — and confining it to this one
     * method is why the three call sites above read plainly.
     */
    #emitCore(type, detail) {
      const events = this.#events;
      events.emit(type, detail);
    }
  };
  function seed(spec, patch) {
    const state2 = {};
    for (const [key, property] of Object.entries(spec)) {
      if (property.default !== void 0)
        state2[key] = property.default;
    }
    return Object.assign(state2, patch);
  }
  var EngineSDKBase = class {
    #init;
    #play;
    /**
     * Created before any engine exists and handed to every carrier downstream. That is
     * what lets a host subscribe to an error thrown while the first session opens.
     */
    events;
    constructor(init) {
      this.#init = { ...init };
      this.events = new EventEmitter(init?.on);
    }
    config(patch) {
      if (arguments.length === 0)
        return this.#pending().config();
      return this.#patch("config", patch);
    }
    options(patch) {
      if (arguments.length === 0)
        return this.#pending().options();
      return this.#patch("options", patch);
    }
    assets(patch) {
      if (arguments.length === 0)
        return this.#pending().assets();
      return this.#patch("assets", patch);
    }
    storage(patch) {
      if (arguments.length === 0)
        return this.#pending().storage();
      return this.#patch("storage", patch);
    }
    /** Recorded now, applied when the engine exists — same call as `new Sdk({ mount })`. */
    mount(target) {
      this.#init.mount = target;
      this.#play?.mount(target);
      return this;
    }
    on(type, listener) {
      this.events.on(type, listener);
      return this;
    }
    off(type, listener) {
      this.events.off(type, listener);
      return this;
    }
    /**
     * The only way in. On a live engine it reopens the session rather than building a
     * second one: a factory governs at most one engine.
     */
    start(options) {
      this.#play ??= this.createPlay(this.#init, this.events);
      return this.#play.restart(options);
    }
    /** Answers a read before there is an engine: the settings the next one will use. */
    #pending() {
      return this.#play ?? this.createPlay(this.#init, this.events);
    }
    #patch(kind, patch) {
      this.#init[kind] = { ...this.#init[kind], ...patch };
      if (this.#play && patch)
        this.#play[kind](patch);
      return this;
    }
  };
  var UI_KEYMAP = Object.freeze({
    ArrowUp: "up",
    ArrowDown: "down",
    ArrowLeft: "left",
    ArrowRight: "right",
    Enter: "accept",
    " ": "accept",
    Escape: "back",
    Backspace: "back",
    Tab: "more",
    v: "more",
    V: "more",
    ContextMenu: "more",
    q: "prev",
    Q: "prev",
    e: "next",
    E: "next",
    F1: "menu"
  });
  var UI_PADMAP = Object.freeze({
    0: "accept",
    1: "back",
    2: "more",
    3: "more",
    4: "prev",
    5: "next",
    9: "menu",
    12: "up",
    13: "down",
    14: "left",
    15: "right"
  });
  var UI_REPEAT = Object.freeze({ delay: 380, interval: 110, axis: 0.6 });
  var UI_TOKENS = Object.freeze({
    "--wg-bg": "#07080c",
    "--wg-surface": "rgb(18 20 28 / 0.78)",
    "--wg-line": "rgb(255 255 255 / 0.12)",
    "--wg-text": "#f4f6fb",
    "--wg-muted": "#8e97a9",
    "--wg-ok": "#4ade80",
    "--wg-danger": "#f87171",
    "--wg-focus": "#ffffff",
    "--wg-focus-ring": "0 0 0 3px #ffffff",
    "--wg-radius": "22px",
    "--wg-radius-small": "12px",
    "--wg-gap": "16px",
    "--wg-font-display": "'Unbounded Variable', 'Unbounded', system-ui, sans-serif",
    "--wg-font-ui": "'Inter Variable', 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif",
    "--wg-ease": "cubic-bezier(0.2, 0.8, 0.2, 1)",
    "--wg-safe-top": "env(safe-area-inset-top, 0px)",
    "--wg-safe-bottom": "env(safe-area-inset-bottom, 0px)"
  });
  var PAD = Object.freeze({ up: 12, down: 13, left: 14, right: 15 });
  var PAD_BUTTONS = 17;
  var PAD_AXES = 4;
  var TOUCH_LAYOUTS = Object.freeze({
    megadrive: {
      system: "megadrive",
      title: "Mega Drive",
      aspect: 4 / 3,
      faces: [
        { label: "X", index: 2, x: 0.18, y: 0.32, size: 0.25 },
        { label: "Y", index: 3, x: 0.5, y: 0.26, size: 0.25 },
        { label: "Z", index: 4, x: 0.82, y: 0.2, size: 0.25 },
        { label: "A", index: 0, x: 0.18, y: 0.7, size: 0.3 },
        { label: "B", index: 1, x: 0.5, y: 0.64, size: 0.3 },
        { label: "C", index: 5, x: 0.82, y: 0.58, size: 0.3 }
      ],
      start: { label: "Start", index: 9 }
    },
    neogeo: {
      system: "neogeo",
      title: "Neo Geo",
      aspect: 4 / 3,
      faces: [
        // The Neo Geo CD pad's diamond: D top, C left, B right, A bottom.
        { label: "D", index: 3, x: 0.5, y: 0.18, size: 0.32, color: "#3b82f6" },
        { label: "C", index: 2, x: 0.18, y: 0.5, size: 0.32, color: "#22c55e" },
        { label: "B", index: 1, x: 0.82, y: 0.5, size: 0.32, color: "#facc15" },
        { label: "A", index: 0, x: 0.5, y: 0.82, size: 0.32, color: "#ef4444" }
      ],
      select: { label: "Select", index: 8 },
      start: { label: "Start", index: 9 }
    },
    snes: {
      system: "snes",
      title: "Super Nintendo",
      aspect: 4 / 3,
      faces: [
        { label: "X", index: 3, x: 0.5, y: 0.18, size: 0.32, color: "#3b82f6" },
        { label: "Y", index: 2, x: 0.18, y: 0.5, size: 0.32, color: "#22c55e" },
        { label: "A", index: 1, x: 0.82, y: 0.5, size: 0.32, color: "#ef4444" },
        { label: "B", index: 0, x: 0.5, y: 0.82, size: 0.32, color: "#facc15" }
      ],
      l: { label: "L", index: 4 },
      r: { label: "R", index: 5 },
      select: { label: "Select", index: 8 },
      start: { label: "Start", index: 9 }
    },
    gba: {
      system: "gba",
      title: "Game Boy Advance",
      aspect: 3 / 2,
      faces: [
        { label: "B", index: 1, x: 0.28, y: 0.64, size: 0.38 },
        { label: "A", index: 0, x: 0.72, y: 0.4, size: 0.38 }
      ],
      l: { label: "L", index: 4 },
      r: { label: "R", index: 5 },
      select: { label: "Select", index: 8 },
      start: { label: "Start", index: 9 }
    },
    gbc: {
      system: "gbc",
      title: "Game Boy Color",
      aspect: 10 / 9,
      faces: [
        { label: "B", index: 1, x: 0.28, y: 0.64, size: 0.38 },
        { label: "A", index: 0, x: 0.72, y: 0.4, size: 0.38 }
      ],
      select: { label: "Select", index: 8 },
      start: { label: "Start", index: 9 }
    },
    gb: {
      system: "gb",
      title: "Game Boy",
      aspect: 10 / 9,
      faces: [
        { label: "B", index: 1, x: 0.28, y: 0.64, size: 0.38 },
        { label: "A", index: 0, x: 0.72, y: 0.4, size: 0.38 }
      ],
      select: { label: "Select", index: 8 },
      start: { label: "Start", index: 9 }
    }
  });
  var TOUCH_MIN = 48;
  var DPAD_SCALE = 0.8;
  var shrink = (slot, fraction) => {
    const side = Math.round(slot.width * fraction);
    return rect(slot.x + (slot.width - side) / 2, slot.y + (slot.height - side) / 2, side, side);
  };
  var clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  var rect = (x, y, width, height) => ({
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height)
  });
  function placeTouchPad(layout, viewport, options = {}) {
    const scale = clamp(options.scale ?? 1, 0.75, 1.4);
    const minGameScale = options.minGameScale ?? 0.7;
    const { width: W, height: H } = viewport;
    const safe = viewport.safe ?? { top: 0, right: 0, bottom: 0, left: 0 };
    const faces = (cluster2) => layout.faces.map((face) => ({
      label: face.label,
      index: face.index,
      cx: Math.round(cluster2.x + face.x * cluster2.width),
      cy: Math.round(cluster2.y + face.y * cluster2.height),
      r: Math.round(face.size * cluster2.width / 2),
      ...face.color ? { color: face.color } : {}
    }));
    const key = (id, spec, at) => spec ? [{ id, label: spec.label, index: spec.index, rect: at }] : [];
    if (H >= W) {
      const half = Math.round(H / 2);
      const zone = rect(0, half, W, H - half);
      const inner = rect(safe.left, half, W - safe.left - safe.right, H - half - safe.bottom);
      const m2 = Math.round(clamp(inner.width * 0.04, 10, 24));
      const rowH2 = TOUCH_MIN;
      const top2 = inner.y + m2;
      const bottom2 = inner.y + inner.height - m2 - rowH2;
      const middleTop2 = top2 + rowH2 + Math.round(m2 / 2);
      const middleH2 = bottom2 - Math.round(m2 / 2) - middleTop2;
      const side2 = Math.round(Math.min(middleH2, inner.width * 0.47, Math.min(middleH2, inner.width * 0.44, 240) * scale));
      const dpad2 = shrink(rect(inner.x + m2, middleTop2 + (middleH2 - side2) / 2, side2, side2), DPAD_SCALE);
      const cluster2 = rect(inner.x + inner.width - m2 - side2, middleTop2 + (middleH2 - side2) / 2, side2, side2);
      const shoulderW2 = clamp(inner.width * 0.28, 88, 160);
      const pillW2 = clamp(inner.width * 0.2, 72, 112);
      const pauseW2 = 56;
      const centre = inner.x + inner.width / 2;
      return {
        orientation: "portrait",
        overlay: false,
        gameArea: rect(safe.left, safe.top, W - safe.left - safe.right, half - safe.top),
        zones: [zone],
        dpad: dpad2,
        cluster: cluster2,
        faces: faces(cluster2),
        keys: [
          ...key("l", layout.l, rect(inner.x + m2, top2, shoulderW2, rowH2)),
          ...key("r", layout.r, rect(inner.x + inner.width - m2 - shoulderW2, top2, shoulderW2, rowH2)),
          { id: "pause", label: "Pause", index: null, rect: rect(centre - pauseW2 / 2, top2, pauseW2, rowH2) },
          ...key("select", layout.select, rect(centre - 8 - pillW2, bottom2, pillW2, rowH2)),
          ...key("start", layout.start, rect(layout.select ? centre + 8 : centre - pillW2 / 2, bottom2, pillW2, rowH2))
        ]
      };
    }
    const fullH = H - safe.top - safe.bottom;
    const usableW = W - safe.left - safe.right;
    const m = Math.round(clamp(fullH * 0.035, 8, 20));
    const rowH = TOUCH_MIN;
    const control = Math.round(clamp(Math.min(fullH * 0.42, 200), 112, 200) * scale);
    const sideNeeded = control + 2 * m;
    const gameWFull = Math.min(usableW, fullH * layout.aspect);
    let gameW = gameWFull;
    let overlay = false;
    if ((usableW - gameWFull) / 2 < sideNeeded) {
      const shrunkW = usableW - 2 * sideNeeded;
      const shrunkScale = shrunkW / layout.aspect / fullH;
      if (shrunkScale >= minGameScale)
        gameW = shrunkW;
      else
        overlay = true;
    }
    const sideW = overlay ? sideNeeded : (usableW - gameW) / 2;
    const gameH = overlay ? fullH : Math.min(fullH, gameW / layout.aspect);
    const gameArea = overlay ? rect(safe.left, safe.top, usableW, fullH) : rect(safe.left + sideW, safe.top + (fullH - gameH) / 2, gameW, gameH);
    const leftX = safe.left;
    const rightX = W - safe.right - sideW;
    const top = safe.top + m;
    const bottom = H - safe.bottom - m - rowH;
    const middleTop = top + rowH + m;
    const middleH = bottom - m - middleTop;
    const side = Math.round(Math.min(control, middleH, sideW - 2 * m));
    const dpad = shrink(rect(leftX + (sideW - side) / 2, middleTop + (middleH - side) / 2, side, side), DPAD_SCALE);
    const cluster = rect(rightX + (sideW - side) / 2, middleTop + (middleH - side) / 2, side, side);
    const pauseW = 48;
    const shoulderW = clamp(sideW - 2 * m - (pauseW + m), 64, 140);
    const pillW = clamp(sideW * 0.5, 72, 112);
    return {
      orientation: "landscape",
      overlay,
      gameArea,
      zones: [rect(0, 0, leftX + sideW, H), rect(rightX, 0, W - rightX, H)],
      dpad,
      cluster,
      faces: faces(cluster),
      keys: [
        ...key("l", layout.l, rect(leftX + m, top, shoulderW, rowH)),
        ...key("r", layout.r, rect(rightX + m, top, shoulderW, rowH)),
        { id: "pause", label: "Pause", index: null, rect: rect(rightX + sideW - m - pauseW, top, pauseW, rowH) },
        ...key("select", layout.select, rect(leftX + (sideW - pillW) / 2, bottom, pillW, rowH)),
        ...key("start", layout.start, rect(rightX + (sideW - pillW) / 2, bottom, pillW, rowH))
      ]
    };
  }
  var TOUCH_PAD_ID = "wasm-gaming touch pad (STANDARD GAMEPAD)";
  var KEY_SLOP = 8;
  function touchDpadAt(dpad, x, y) {
    const dx = x - (dpad.x + dpad.width / 2);
    const dy = y - (dpad.y + dpad.height / 2);
    if (Math.hypot(dx, dy) < dpad.width * 0.11)
      return [];
    const sector = (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8;
    return [
      [PAD.right],
      [PAD.right, PAD.down],
      [PAD.down],
      [PAD.down, PAD.left],
      [PAD.left],
      [PAD.left, PAD.up],
      [PAD.up],
      [PAD.up, PAD.right]
    ][sector];
  }
  function touchFacesAt(placement, x, y) {
    const out = [];
    for (const face of placement.faces) {
      const reach = Math.max(face.r * 1.18, TOUCH_MIN / 2);
      if (Math.hypot(x - face.cx, y - face.cy) <= reach)
        out.push(face.index);
    }
    return out;
  }
  var inside = (r, x, y, slop = 0) => x >= r.x - slop && x <= r.x + r.width + slop && y >= r.y - slop && y <= r.y + r.height + slop;
  var grow = (r, by) => ({
    x: r.x - r.width * by,
    y: r.y - r.height * by,
    width: r.width * (1 + 2 * by),
    height: r.height * (1 + 2 * by)
  });
  function createTouchPadCore(options = {}) {
    const now = options.now ?? (() => globalThis.performance?.now() ?? Date.now());
    const minHold = options.minHold ?? 50;
    const gamepad = {
      id: TOUCH_PAD_ID,
      index: 0,
      connected: false,
      mapping: "standard",
      timestamp: 0,
      buttons: Array.from({ length: PAD_BUTTONS }, () => ({ pressed: false, touched: false, value: 0 })),
      axes: Array.from({ length: PAD_AXES }, () => 0),
      vibrationActuator: null
    };
    let placement = null;
    const fingers = /* @__PURE__ */ new Map();
    const since = /* @__PURE__ */ new Map();
    const latched = /* @__PURE__ */ new Map();
    const changeListeners = /* @__PURE__ */ new Set();
    const pauseListeners = /* @__PURE__ */ new Set();
    const live = () => {
      const set = /* @__PURE__ */ new Set();
      for (const finger of fingers.values())
        for (const index of finger.indices)
          set.add(index);
      return set;
    };
    const sync = () => {
      const t = now();
      const held = live();
      for (const [index, until] of [...latched])
        if (until <= t || held.has(index))
          latched.delete(index);
      for (const index of [...since.keys()]) {
        if (held.has(index))
          continue;
        const start = since.get(index) ?? t;
        if (t < start + minHold)
          latched.set(index, start + minHold);
        since.delete(index);
      }
      const effective = /* @__PURE__ */ new Set([...held, ...latched.keys()]);
      const wentDown = [];
      let changed = false;
      gamepad.buttons.forEach((button, index) => {
        const on = effective.has(index);
        if (on === button.pressed)
          return;
        changed = true;
        button.pressed = on;
        button.touched = on;
        button.value = on ? 1 : 0;
        if (on)
          wentDown.push(index);
      });
      for (const index of held)
        if (!since.has(index))
          since.set(index, t);
      if (!changed)
        return;
      gamepad.timestamp = t;
      for (const listener of [...changeListeners])
        listener(wentDown);
    };
    const indicesFor = (control, x, y) => {
      if (!placement)
        return [];
      if (control === "dpad")
        return touchDpadAt(placement.dpad, x, y);
      if (control === "cluster")
        return touchFacesAt(placement, x, y);
      const key = placement.keys.find((k) => k.id === control);
      if (!key || key.index === null)
        return [];
      return inside(key.rect, x, y, KEY_SLOP) ? [key.index] : [];
    };
    const controlAt = (x, y) => {
      if (!placement)
        return null;
      for (const key of placement.keys)
        if (inside(key.rect, x, y, KEY_SLOP))
          return key.id;
      const { dpad, cluster } = placement;
      const nearDpad = inside(grow(dpad, 0.2), x, y);
      const nearCluster = inside(grow(cluster, 0.12), x, y) || touchFacesAt(placement, x, y).length > 0;
      if (nearDpad && nearCluster) {
        const reach = (r) => Math.hypot(x - (r.x + r.width / 2), y - (r.y + r.height / 2)) / (r.width / 2);
        return reach(dpad) <= reach(cluster) ? "dpad" : "cluster";
      }
      if (nearDpad)
        return "dpad";
      if (nearCluster)
        return "cluster";
      return null;
    };
    return {
      gamepad,
      get placement() {
        return placement;
      },
      place(next) {
        placement = next;
        fingers.clear();
        latched.clear();
        since.clear();
        sync();
      },
      down(pointerId, x, y) {
        const control = controlAt(x, y);
        if (!control)
          return null;
        fingers.set(pointerId, { control, indices: indicesFor(control, x, y) });
        if (control === "pause")
          for (const listener of [...pauseListeners])
            listener();
        sync();
        return control;
      },
      move(pointerId, x, y) {
        const finger = fingers.get(pointerId);
        if (!finger || finger.control === "pause")
          return;
        finger.indices = indicesFor(finger.control, x, y);
        sync();
      },
      up(pointerId) {
        if (!fingers.delete(pointerId))
          return;
        sync();
      },
      releaseAll() {
        fingers.clear();
        latched.clear();
        since.clear();
        sync();
      },
      pressed() {
        const set = /* @__PURE__ */ new Set();
        gamepad.buttons.forEach((button, index) => button.pressed && set.add(index));
        return set;
      },
      get deadline() {
        return latched.size ? Math.min(...latched.values()) : null;
      },
      tick: sync,
      onChange(listener) {
        changeListeners.add(listener);
        return () => changeListeners.delete(listener);
      },
      onPause(listener) {
        pauseListeners.add(listener);
        return () => pauseListeners.delete(listener);
      }
    };
  }
  function exposeAsGamepad(source, options = {}) {
    const pad = "gamepad" in source ? source.gamepad : source;
    const nav = options.navigator ?? globalThis.navigator;
    const target = options.target ?? globalThis;
    if (!nav)
      return () => {
      };
    const own = Object.getOwnPropertyDescriptor(nav, "getGamepads");
    const original = nav.getGamepads ? nav.getGamepads.bind(nav) : () => [];
    const announce = (type) => {
      const event = new Event(type);
      Object.defineProperty(event, "gamepad", { value: pad, enumerable: true });
      target.dispatchEvent(event);
    };
    const physical = () => Array.from(original() ?? [], (entry) => entry === pad ? null : entry ?? null);
    const freeIndex = (pads) => {
      let index = 0;
      while (pads[index])
        index++;
      return index;
    };
    let moving = false;
    const wrapped = () => {
      const pads = physical();
      if (pads[pad.index] && !moving) {
        moving = true;
        queueMicrotask(() => {
          announce("gamepaddisconnected");
          pad.index = freeIndex(physical());
          moving = false;
          announce("gamepadconnected");
        });
      }
      const out = pads.slice();
      if (!moving) {
        while (out.length <= pad.index)
          out.push(null);
        out[pad.index] = pad;
      }
      return out;
    };
    pad.index = freeIndex(physical());
    pad.connected = true;
    Object.defineProperty(nav, "getGamepads", { value: wrapped, configurable: true, writable: true });
    announce("gamepadconnected");
    let released = false;
    return () => {
      if (released)
        return;
      released = true;
      if (own)
        Object.defineProperty(nav, "getGamepads", own);
      else
        delete nav.getGamepads;
      pad.connected = false;
      announce("gamepaddisconnected");
    };
  }
  var TOUCH_STYLE_ID = "wg-touch-pad-style";
  var TOUCH_CSS = `
.wg-tp { position: fixed; inset: 0; z-index: 9000; pointer-events: none; display: none;
  -webkit-user-select: none; user-select: none; -webkit-touch-callout: none;
  font-family: var(--wg-font-ui, system-ui, sans-serif); color: #fff; }
.wg-tp.is-visible { display: block; }
.wg-tp-zone { position: absolute; pointer-events: auto; touch-action: none; overscroll-behavior: none;
  -webkit-tap-highlight-color: transparent; }
.wg-tp-art { position: absolute; inset: 0; opacity: var(--wg-tp-opacity, 0.6); }
.wg-tp.is-overlay .wg-tp-art { opacity: calc(var(--wg-tp-opacity, 0.6) * 0.75); }
.wg-tp-face, .wg-tp-key, .wg-tp-arm, .wg-tp-hub { position: absolute; box-sizing: border-box;
  background: rgb(255 255 255 / 0.12); border: 1.5px solid rgb(255 255 255 / 0.55);
  display: grid; place-items: center; font-weight: 700; letter-spacing: 0.02em;
  text-shadow: 0 1px 2px rgb(0 0 0 / 0.6); }
.wg-tp-face { border-radius: 50%; --c: #ffffff; border-color: color-mix(in srgb, var(--c) 70%, white);
  background: color-mix(in srgb, var(--c) 22%, transparent); }
.wg-tp-key { border-radius: 999px; font-size: 13px; font-weight: 600; }
.wg-tp-key.is-shoulder { border-radius: 14px; font-size: 16px; font-weight: 700; }
.wg-tp-key.is-pause::before, .wg-tp-key.is-pause::after { content: ''; position: absolute; top: 34%; bottom: 34%;
  width: 4px; border-radius: 2px; background: currentColor; }
.wg-tp-key.is-pause::before { left: calc(50% - 7px); }
.wg-tp-key.is-pause::after { right: calc(50% - 7px); }
.wg-tp-arm { border-radius: 6px; }
.wg-tp-hub { border-radius: 4px; border-width: 0; background: rgb(255 255 255 / 0.12); }
.wg-tp .is-on { background: rgb(255 255 255 / 0.55); transform: scale(0.96); color: #0b0d12; text-shadow: none; }
.wg-tp-face.is-on { background: color-mix(in srgb, var(--c) 70%, white); }
`;
  function createTouchPad(target, options) {
    const doc = target.ownerDocument;
    const win = doc.defaultView ?? globalThis;
    const resolve = (layout2) => typeof layout2 === "string" ? TOUCH_LAYOUTS[layout2] : layout2;
    let layout = resolve(options.layout);
    const haptics = options.haptics ?? true;
    const mode = options.mode ?? "auto";
    const placeOptions = {
      ...options.scale !== void 0 ? { scale: options.scale } : {},
      ...options.minGameScale !== void 0 ? { minGameScale: options.minGameScale } : {}
    };
    const core = createTouchPadCore(options.minHold !== void 0 ? { minHold: options.minHold } : {});
    if (!doc.getElementById(TOUCH_STYLE_ID)) {
      const style = doc.createElement("style");
      style.id = TOUCH_STYLE_ID;
      style.textContent = TOUCH_CSS;
      doc.head.appendChild(style);
    }
    const root = doc.createElement("div");
    root.className = "wg-tp";
    root.style.setProperty("--wg-tp-opacity", String(clamp(options.opacity ?? 0.6, 0.2, 1)));
    const art = doc.createElement("div");
    art.className = "wg-tp-art";
    const probe = doc.createElement("div");
    probe.style.cssText = "position:fixed;inset:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)";
    root.append(art, probe);
    target.appendChild(root);
    let shown = options.shown ?? false;
    let active = mode === "always" || (win.matchMedia?.("(pointer: coarse)").matches ?? false);
    let destroyed = false;
    let zones = [];
    let arms = null;
    const parts = /* @__PURE__ */ new Map();
    const layoutListeners = /* @__PURE__ */ new Set();
    let timer = null;
    const visible = () => shown && active && !destroyed;
    const viewport = () => {
      const css = win.getComputedStyle(probe);
      const px = (value) => Number.parseFloat(value) || 0;
      return {
        width: win.innerWidth,
        height: win.innerHeight,
        safe: { top: px(css.paddingTop), right: px(css.paddingRight), bottom: px(css.paddingBottom), left: px(css.paddingLeft) }
      };
    };
    const gameArea = () => core.placement?.gameArea ?? { x: 0, y: 0, width: win.innerWidth, height: win.innerHeight };
    const box = (el, r) => {
      el.style.left = `${r.x}px`;
      el.style.top = `${r.y}px`;
      el.style.width = `${r.width}px`;
      el.style.height = `${r.height}px`;
    };
    const register = (index, el) => {
      parts.set(index, [...parts.get(index) ?? [], el]);
    };
    const paint = () => {
      const on = core.pressed();
      for (const [index, els] of parts)
        for (const el of els)
          el.classList.toggle("is-on", on.has(index));
      if (arms) {
        arms.up.classList.toggle("is-on", on.has(PAD.up));
        arms.down.classList.toggle("is-on", on.has(PAD.down));
        arms.left.classList.toggle("is-on", on.has(PAD.left));
        arms.right.classList.toggle("is-on", on.has(PAD.right));
      }
    };
    const build = (placement) => {
      for (const zone of zones)
        zone.remove();
      art.replaceChildren();
      parts.clear();
      root.classList.toggle("is-overlay", placement.overlay);
      const d = placement.dpad;
      const third = d.width / 3;
      const arm = (dir, x, y) => {
        const el = doc.createElement("div");
        el.className = "wg-tp-arm";
        box(el, rect(d.x + x * third, d.y + y * third, third, third));
        art.appendChild(el);
        return el;
      };
      arms = { up: arm("up", 1, 0), left: arm("left", 0, 1), right: arm("right", 2, 1), down: arm("down", 1, 2) };
      const hub = doc.createElement("div");
      hub.className = "wg-tp-hub";
      box(hub, rect(d.x + third, d.y + third, third, third));
      art.appendChild(hub);
      for (const face of placement.faces) {
        const el = doc.createElement("div");
        el.className = "wg-tp-face";
        el.textContent = face.label;
        el.style.fontSize = `${Math.round(clamp(face.r * 0.7, 14, 28))}px`;
        if (face.color)
          el.style.setProperty("--c", face.color);
        box(el, rect(face.cx - face.r, face.cy - face.r, face.r * 2, face.r * 2));
        art.appendChild(el);
        register(face.index, el);
      }
      for (const key of placement.keys) {
        const el = doc.createElement("div");
        el.className = `wg-tp-key is-${key.id}${key.id === "l" || key.id === "r" ? " is-shoulder" : ""}`;
        if (key.id === "pause")
          el.setAttribute("aria-label", key.label);
        else
          el.textContent = key.label;
        box(el, key.rect);
        art.appendChild(el);
        if (key.index !== null)
          register(key.index, el);
      }
      zones = placement.zones.map((r) => {
        const zone = doc.createElement("div");
        zone.className = "wg-tp-zone";
        box(zone, r);
        zone.addEventListener("pointerdown", onDown);
        zone.addEventListener("touchstart", cancelTouch, { passive: false });
        zone.addEventListener("touchmove", cancelTouch, { passive: false });
        zone.addEventListener("touchend", cancelTouch, { passive: false });
        zone.addEventListener("pointermove", onMove);
        zone.addEventListener("pointerup", onUp);
        zone.addEventListener("pointercancel", onUp);
        zone.addEventListener("lostpointercapture", onUp);
        root.appendChild(zone);
        return zone;
      });
    };
    const relayout = () => {
      if (destroyed)
        return;
      root.classList.toggle("is-visible", visible());
      if (visible()) {
        const placement = placeTouchPad(layout, viewport(), placeOptions);
        core.place(placement);
        build(placement);
      } else {
        core.place(null);
      }
      paint();
      const area = gameArea();
      for (const listener of [...layoutListeners])
        listener(area, core.placement);
    };
    const schedule = () => {
      if (timer)
        clearTimeout(timer);
      timer = null;
      const due = core.deadline;
      if (due === null)
        return;
      timer = setTimeout(() => {
        timer = null;
        core.tick();
        paint();
        schedule();
      }, Math.max(0, due - (win.performance?.now() ?? Date.now())));
    };
    let lastTouch = { at: -Infinity, x: 0, y: 0 };
    const now = () => win.performance?.now() ?? Date.now();
    const remember = (event) => {
      lastTouch = { at: now(), x: event.clientX, y: event.clientY };
    };
    const cancelTouch = (event) => {
      if (event.cancelable)
        event.preventDefault();
    };
    const dropGhostClick = (event) => {
      if (now() - lastTouch.at > 400)
        return;
      if (Math.hypot(event.clientX - lastTouch.x, event.clientY - lastTouch.y) > TOUCH_MIN)
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    function onDown(event) {
      event.preventDefault();
      remember(event);
      const zone = event.currentTarget;
      if (core.down(event.pointerId, event.clientX, event.clientY) === null)
        return;
      try {
        zone.setPointerCapture(event.pointerId);
      } catch {
      }
      paint();
      schedule();
    }
    function onMove(event) {
      core.move(event.pointerId, event.clientX, event.clientY);
      paint();
    }
    function onUp(event) {
      remember(event);
      core.up(event.pointerId);
      paint();
      schedule();
    }
    const releaseAll = () => {
      core.releaseAll();
      paint();
    };
    const onVisibility = () => {
      if (doc.visibilityState === "hidden")
        releaseAll();
    };
    const onAnyPointer = (event) => {
      if (mode === "auto" && event.pointerType === "touch" && !active) {
        active = true;
        relayout();
      }
    };
    const onAnyKey = (event) => {
      if (event?.type === "keydown" && !event.isTrusted)
        return;
      if (mode === "auto" && active) {
        active = false;
        relayout();
      }
    };
    const onPadConnected = (event) => {
      if (event.gamepad !== core.gamepad)
        onAnyKey();
    };
    let frame = 0;
    const onResize = () => {
      if (frame)
        return;
      frame = win.requestAnimationFrame(() => {
        frame = 0;
        if (visible())
          relayout();
      });
    };
    const preventMenu = (event) => event.preventDefault();
    core.onChange((wentDown) => {
      if (haptics && wentDown.length)
        win.navigator.vibrate?.(8);
    });
    win.addEventListener("blur", releaseAll);
    win.addEventListener("click", dropGhostClick, { capture: true });
    doc.addEventListener("visibilitychange", onVisibility);
    win.addEventListener("pointerdown", onAnyPointer, { capture: true, passive: true });
    win.addEventListener("keydown", onAnyKey, { capture: true, passive: true });
    win.addEventListener("gamepadconnected", onPadConnected);
    win.addEventListener("resize", onResize);
    win.addEventListener("orientationchange", onResize);
    root.addEventListener("contextmenu", preventMenu);
    relayout();
    return {
      gamepad: core.gamepad,
      get layout() {
        return layout;
      },
      setLayout(next) {
        layout = resolve(next);
        relayout();
      },
      show() {
        if (shown)
          return;
        shown = true;
        relayout();
      },
      hide() {
        if (!shown)
          return;
        shown = false;
        relayout();
      },
      get visible() {
        return visible();
      },
      get placement() {
        return core.placement;
      },
      get gameArea() {
        return gameArea();
      },
      onLayout(listener) {
        layoutListeners.add(listener);
        return () => layoutListeners.delete(listener);
      },
      onPause: (listener) => core.onPause(listener),
      destroy() {
        if (destroyed)
          return;
        destroyed = true;
        core.place(null);
        if (timer)
          clearTimeout(timer);
        if (frame)
          win.cancelAnimationFrame(frame);
        win.removeEventListener("blur", releaseAll);
        win.removeEventListener("click", dropGhostClick, { capture: true });
        doc.removeEventListener("visibilitychange", onVisibility);
        win.removeEventListener("pointerdown", onAnyPointer, { capture: true });
        win.removeEventListener("keydown", onAnyKey, { capture: true });
        win.removeEventListener("gamepadconnected", onPadConnected);
        win.removeEventListener("resize", onResize);
        win.removeEventListener("orientationchange", onResize);
        layoutListeners.clear();
        root.remove();
      }
    };
  }
  var UI_STRINGS = Object.freeze({
    "settings.title": { en: "Settings", es: "Ajustes" },
    "settings.group.video": { en: "Video", es: "V\xEDdeo" },
    "settings.group.audio": { en: "Audio", es: "Audio" },
    "settings.group.emulation": { en: "Emulation", es: "Emulaci\xF3n" },
    "settings.group.game": { en: "Game", es: "Juego" },
    "settings.group.controls": { en: "Controls", es: "Controles" },
    "settings.yes": { en: "Yes", es: "S\xED" },
    "settings.no": { en: "No", es: "No" },
    "settings.restart": { en: "Applies on restart", es: "Se aplica al reiniciar" },
    "settings.reset": { en: "Reset to defaults", es: "Restablecer" },
    "settings.resetAsk": { en: "Put every setting back to its default?", es: "\xBFVolver a dejar todos los ajustes como ven\xEDan?" },
    "settings.hints": { en: "A / \u25C0 \u25B6 Change \xB7 Y Details \xB7 B Back", es: "A / \u25C0 \u25B6 Cambiar \xB7 Y Detalles \xB7 B Volver" },
    "controls.capture": { en: "Press a key or a button\u2026 (Escape cancels)", es: "Pulsa una tecla o un bot\xF3n\u2026 (Escape cancela)" },
    "controls.none": { en: "\u2014", es: "\u2014" },
    "fullscreen.toggle": { en: "Fullscreen", es: "Pantalla completa" },
    "perf.fps": { en: "{fps} fps", es: "{fps} fps" },
    "perf.frame": { en: "{avg} ms (worst {worst})", es: "{avg} ms (peor {worst})" },
    "perf.dropped": { en: "{dropped} dropped", es: "{dropped} perdidos" }
  });
  var SHARED_SETTINGS = Object.freeze({
    keepScreenOn: {
      default: true,
      live: true,
      group: "video",
      label: { en: "Keep the screen on", es: "Mantener la pantalla encendida" },
      description: "Holds a screen Wake Lock while the game runs, released when it is paused or hidden."
    },
    showPerformance: {
      default: false,
      live: true,
      group: "video",
      label: { en: "Show performance", es: "Mostrar rendimiento" },
      description: "An overlay with frames per second, frame time and dropped frames."
    }
  });
  var FRAME_SYNC_SETTING = Object.freeze({
    frameSync: {
      default: "display",
      enum: ["display", "audio"],
      valueLabels: [
        { en: "Display", es: "Pantalla" },
        { en: "Audio", es: "Audio" }
      ],
      live: true,
      group: "emulation",
      label: { en: "Sync", es: "Sincronizaci\xF3n" },
      description: "What paces the frames: the display refresh, or the audio clock (steady on 120 Hz screens)."
    }
  });
  var PAD_BUTTON_NAMES = Object.freeze([
    "A",
    "B",
    "X",
    "Y",
    "LB",
    "RB",
    "LT",
    "RT",
    "Select",
    "Start",
    "L3",
    "R3",
    "\u2191",
    "\u2193",
    "\u2190",
    "\u2192",
    "Home"
  ]);
  var KEY_NAMES = Object.freeze({
    " ": "Space",
    ArrowUp: "\u2191",
    ArrowDown: "\u2193",
    ArrowLeft: "\u2190",
    ArrowRight: "\u2192",
    Escape: "Esc"
  });
  var CODE_NAMES = Object.freeze({
    ArrowUp: "\u2191",
    ArrowDown: "\u2193",
    ArrowLeft: "\u2190",
    ArrowRight: "\u2192",
    Escape: "Esc",
    ShiftLeft: "Shift (L)",
    ShiftRight: "Shift (R)",
    ControlLeft: "Ctrl (L)",
    ControlRight: "Ctrl (R)",
    AltLeft: "Alt (L)",
    AltRight: "Alt (R)",
    MetaLeft: "Meta (L)",
    MetaRight: "Meta (R)"
  });
  var FULLSCREEN_PAD_COMBO = Object.freeze([8, 3]);

  // snes-emulator/vendor/snes9x/snes9x.options.js
  var DEFAULT_SNES9X_OPTIONS = {
    region: "auto",
    interpolation: "gaussian",
    renderFilter: "pixelated",
    cropOverscan: true,
    aspect: "4:3",
    multitap: false,
    maxSpriteTilesPerLine: 34,
    superFXClockMultiplier: 100,
    volume: 1,
    gamepads: true,
    logLevel: "error",
    escMenu: true
  };
  var SNES9X_REGION_IDS = {
    auto: 0,
    ntsc: 1,
    pal: 2
  };
  var SNES9X_INTERPOLATION_IDS = {
    none: 0,
    linear: 1,
    gaussian: 2,
    cubic: 3,
    sinc: 4
  };
  var SNES9X_LOG_LEVEL_IDS = {
    off: 0,
    error: 1,
    debug: 2
  };
  var SNES9X_OPTION_GROUPS = [
    {
      id: "video",
      label: "Video",
      options: [
        {
          key: "renderFilter",
          label: "Image filtering",
          description: "Scaling filter applied when the picture is stretched to the canvas. Pixelated keeps pixel art crisp; smooth softens it.",
          type: "enum",
          default: DEFAULT_SNES9X_OPTIONS.renderFilter,
          values: [
            { value: "pixelated", label: "Pixelated" },
            { value: "smooth", label: "Smooth" }
          ]
        },
        {
          key: "aspect",
          label: "Aspect ratio",
          description: "Presented aspect ratio: 4:3 is the picture as it looked on a CRT; 1:1 shows square pixels.",
          type: "enum",
          default: DEFAULT_SNES9X_OPTIONS.aspect,
          values: [
            { value: "4:3", label: "4:3" },
            { value: "1:1", label: "1:1" }
          ]
        },
        {
          key: "cropOverscan",
          label: "Crop overscan",
          description: "Crop the picture to 224 lines. Off shows the full 239-line output, including the rows many games leave as garbage.",
          type: "boolean",
          default: DEFAULT_SNES9X_OPTIONS.cropOverscan
        }
      ]
    },
    {
      id: "audio",
      label: "Audio",
      options: [
        {
          key: "volume",
          label: "Volume",
          description: "Master audio volume.",
          type: "number",
          default: DEFAULT_SNES9X_OPTIONS.volume,
          values: [
            { value: 0, label: "Mute" },
            { value: 0.25, label: "25%" },
            { value: 0.5, label: "50%" },
            { value: 0.75, label: "75%" },
            { value: 1, label: "100%" }
          ],
          range: { minimum: 0, maximum: 1 }
        },
        {
          key: "interpolation",
          label: "DSP interpolation",
          description: "How the DSP resamples its 8-bit samples. Gaussian is what the real hardware does; the others trade accuracy for sharpness.",
          type: "enum",
          default: DEFAULT_SNES9X_OPTIONS.interpolation,
          values: [
            { value: "none", label: "None" },
            { value: "linear", label: "Linear" },
            { value: "gaussian", label: "Gaussian" },
            { value: "cubic", label: "Cubic" },
            { value: "sinc", label: "Sinc" }
          ]
        }
      ]
    },
    {
      id: "emulation",
      label: "Emulation",
      options: [
        {
          key: "region",
          label: "Region",
          description: "Video standard: auto follows the cartridge header, or force NTSC (60.098Hz) / PAL (50.007Hz). The core reads it while mapping the cartridge, so the game restarts to apply it.",
          type: "enum",
          default: DEFAULT_SNES9X_OPTIONS.region,
          requiresReset: true,
          values: [
            { value: "auto", label: "Auto" },
            { value: "ntsc", label: "NTSC" },
            { value: "pal", label: "PAL" }
          ]
        },
        {
          key: "maxSpriteTilesPerLine",
          label: "Sprite limit",
          description: "Sprite tiles drawn per scanline. 34 matches hardware, flicker included; 128 removes sprite dropout.",
          type: "number",
          default: DEFAULT_SNES9X_OPTIONS.maxSpriteTilesPerLine,
          integer: true,
          values: [
            { value: 34, label: "Hardware" },
            { value: 128, label: "No limit" }
          ]
        },
        {
          key: "superFXClockMultiplier",
          label: "Super FX clock",
          description: "Super FX clock as a percentage of stock. Above 100 speeds up Star Fox / Yoshi\u2019s Island; it is a hack, not accuracy.",
          type: "number",
          default: DEFAULT_SNES9X_OPTIONS.superFXClockMultiplier,
          integer: true,
          values: [
            { value: 50, label: "50%" },
            { value: 100, label: "100%" },
            { value: 200, label: "200%" },
            { value: 400, label: "400%" }
          ],
          range: { minimum: 50, maximum: 400 }
        }
      ]
    },
    {
      id: "controllers",
      label: "Controllers",
      options: [
        {
          key: "multitap",
          label: "Multitap",
          description: "Emulate the 5-player Multitap in controller port 2, giving pads 2-5. Only a handful of games support it.",
          type: "boolean",
          default: DEFAULT_SNES9X_OPTIONS.multitap
        },
        {
          key: "gamepads",
          label: "Gamepads",
          description: "Poll connected gamepads (standard mapping) each frame.",
          type: "boolean",
          default: DEFAULT_SNES9X_OPTIONS.gamepads
        }
      ]
    },
    {
      id: "debug",
      label: "Debug",
      options: [
        {
          key: "logLevel",
          label: "Core logging",
          description: "Core messages printed to the browser console: errors and warnings, or also its informational ones.",
          type: "enum",
          default: DEFAULT_SNES9X_OPTIONS.logLevel,
          values: [
            { value: "off", label: "Off" },
            { value: "error", label: "Errors" },
            { value: "debug", label: "Debug" }
          ]
        }
      ]
    }
  ];
  var SNES9X_ENGINE_OPTIONS = SNES9X_OPTION_GROUPS.flatMap((group) => group.options);
  var OPTION_BY_KEY = new Map(SNES9X_ENGINE_OPTIONS.map((option) => [option.key, option]));
  function snes9xOption(key) {
    return OPTION_BY_KEY.get(key);
  }
  function coerceOptionValue(option, value) {
    if (option.type === "boolean") {
      return typeof value === "boolean" ? value : void 0;
    }
    if (option.type === "enum") {
      const next2 = String(value);
      return option.values.some((choice) => choice.value === next2) ? next2 : void 0;
    }
    const next = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(next))
      return void 0;
    if (option.range) {
      return Math.min(option.range.maximum, Math.max(option.range.minimum, next));
    }
    return option.values.some((choice) => choice.value === next) ? next : void 0;
  }
  var SNES9X_VIDEO = { width: 256, height: 224, aspect: "4:3" };
  var SETTING_GROUP = {
    video: "video",
    audio: "audio",
    emulation: "emulation",
    controllers: "emulation"
  };
  var SPANISH = {
    renderFilter: { label: "Suavizado", values: { pixelated: "P\xEDxeles n\xEDtidos", smooth: "Suavizado" } },
    aspect: { label: "Proporci\xF3n" },
    cropOverscan: { label: "Recortar el overscan" },
    volume: { label: "Volumen", values: { Mute: "Silencio" } },
    interpolation: { label: "Interpolaci\xF3n del DSP", values: { none: "Ninguna", linear: "Lineal", gaussian: "Gaussiana", cubic: "C\xFAbica" } },
    region: { label: "Regi\xF3n", values: { auto: "Autom\xE1tica" } },
    maxSpriteTilesPerLine: { label: "L\xEDmite de sprites", values: { Hardware: "El de la consola", "No limit": "Sin l\xEDmite" } },
    superFXClockMultiplier: { label: "Reloj del Super FX" },
    multitap: { label: "Multitap" },
    gamepads: { label: "Mandos" }
  };
  var groupOf = (key) => SNES9X_OPTION_GROUPS.find((group) => group.options.some((option) => option.key === key))?.id;
  function settingFields(option) {
    const group = SETTING_GROUP[groupOf(option.key) ?? ""];
    if (!group)
      return {};
    const es = SPANISH[option.key];
    const label = es ? { en: option.label, es: es.label } : option.label;
    if (option.type === "boolean")
      return { label, group };
    const valueLabels = option.values.map((choice) => {
      const spanish = es?.values?.[String(choice.value)] ?? es?.values?.[choice.label];
      return spanish ? { en: choice.label, es: spanish } : choice.label;
    });
    return { label, group, valueLabels };
  }
  function specForOption(option) {
    return {
      default: option.default,
      description: option.description,
      live: !option.requiresReset,
      ...option.type === "boolean" ? { enum: [true, false] } : { enum: option.values.map((choice) => choice.value) },
      ...settingFields(option)
    };
  }
  var SNES9X_SPEC = {
    config: {
      jsUrl: { live: false, description: "Emscripten glue URL. Defaults to ./snes9x.js." },
      wasmUrl: { live: false, description: "WASM URL. Defaults to ./snes9x.wasm." }
    },
    options: {
      ...Object.fromEntries(SNES9X_ENGINE_OPTIONS.map((option) => [option.key, specForOption(option)])),
      escMenu: {
        default: true,
        enum: [true, false],
        live: false,
        description: "The built-in settings overlay on Escape. Off when the engine app runs the game (its pause menu has Escape)."
      }
    },
    assets: {
      rom: {
        allowedTypes: [".sfc", ".smc", ".fig", ".swc"],
        live: false,
        description: "The Super Nintendo / Super Famicom cartridge. Required to start."
      }
    },
    storage: {
      namespace: {
        default: "default",
        live: false,
        description: "Namespace for the game data in Pluggeding storage."
      },
      persist: {
        enum: ["pluggedin", null],
        live: false,
        description: "null keeps nothing; otherwise saves are persisted through Pluggeding storage."
      }
    }
  };

  // snes-emulator/vendor/snes9x/snes9x.config.js
  function bindConfig(state2, appliers) {
    const applierFor = (key) => appliers[key];
    const supports = (key) => Boolean(snes9xOption(key)) && applierFor(key) !== void 0;
    const read = (key) => snes9xOption(key) ? state2[key] : void 0;
    const write = (key, value) => {
      const option = snes9xOption(key);
      const apply = applierFor(key);
      if (!option || !apply)
        return false;
      const next = coerceOptionValue(option, value);
      if (next === void 0)
        return false;
      state2[key] = next;
      apply(next);
      return true;
    };
    return {
      supports,
      read,
      write,
      values() {
        const snapshot = {};
        for (const option of SNES9X_ENGINE_OPTIONS) {
          if (supports(option.key))
            snapshot[option.key] = state2[option.key];
        }
        return snapshot;
      },
      restoreDefaults() {
        for (const option of SNES9X_ENGINE_OPTIONS) {
          write(option.key, option.default);
        }
      }
    };
  }
  function createSettingsStore(namespace) {
    const storageKey = `snes9x:options:${namespace}`;
    const storage = () => globalThis.pluggeding?.storage;
    return {
      async load() {
        try {
          const parsed = await storage()?.get(storageKey);
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
          const values = {};
          for (const [key, value] of Object.entries(parsed)) {
            const option = snes9xOption(key);
            if (!option) continue;
            const coerced = coerceOptionValue(option, value);
            if (coerced !== void 0) values[key] = coerced;
          }
          return values;
        } catch {
          return {};
        }
      },
      async save(values) {
        try {
          await storage()?.set(storageKey, values);
        } catch {
        }
      },
      async clear() {
        try {
          await storage()?.remove(storageKey);
        } catch {
        }
      }
    };
  }

  // snes-emulator/vendor/snes9x/snes9x.menu.js
  var STYLES = `
:host {
  --accent: var(--snes9x-menu-accent, var(--demo-accent, #6657b2));
  --accent-2: var(--snes9x-menu-accent-2, var(--demo-accent2, #c44a5c));
  --text: var(--snes9x-menu-text, #ececf2);
  --muted: var(--snes9x-menu-muted, #9494a6);
  --panel: var(--snes9x-menu-panel, rgba(18, 17, 25, 0.96));

  position: absolute;
  inset: 0;
  z-index: 30;
  display: none;
  font-family: var(--demo-font-sans, system-ui, -apple-system, "Segoe UI", sans-serif);
  color: var(--text);
}

:host([open]) { display: block; }

.scrim {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  padding: clamp(0.5rem, 3vh, 2rem);
  background: rgba(0, 0, 0, 0.62);
  backdrop-filter: blur(3px);
}

.panel {
  display: flex;
  flex-direction: column;
  width: min(34rem, 100%);
  max-height: 100%;
  background: var(--panel);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-top: 2px solid var(--accent);
  border-radius: 4px;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.7);
  overflow: hidden;
}

/* The panel only takes focus to keep keystrokes off the game; the row
   highlight is what tracks the selection, so a ring around the whole dialog
   would just be noise. */
.panel:focus { outline: none; }

header {
  display: flex;
  align-items: baseline;
  gap: 0.6rem;
  padding: 0.85rem 1rem 0.7rem;
  border-bottom: 1px solid rgba(255, 255, 255, 0.09);
}

h2 {
  margin: 0;
  font-size: 0.85rem;
  font-weight: 800;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: var(--accent);
}

.system {
  margin-left: auto;
  font-family: var(--demo-font-mono, ui-monospace, monospace);
  font-size: 0.65rem;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--muted);
}

.body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0.35rem 0.35rem 0.6rem;
  scrollbar-width: thin;
}

h3 {
  margin: 0.7rem 0 0.25rem;
  padding: 0 0.65rem;
  font-family: var(--demo-font-mono, ui-monospace, monospace);
  font-size: 0.62rem;
  font-weight: 700;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--muted);
}

.row {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.4rem 0.65rem;
  border-left: 2px solid transparent;
  border-radius: 2px;
  cursor: default;
}

.row[data-active="true"] {
  background: rgba(255, 255, 255, 0.06);
  border-left-color: var(--accent);
}

.label {
  flex: 1;
  min-width: 0;
  font-size: 0.82rem;
}

.tag {
  margin-left: 0.4rem;
  padding: 0.05rem 0.3rem;
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 2px;
  font-family: var(--demo-font-mono, ui-monospace, monospace);
  font-size: 0.55rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--muted);
  vertical-align: middle;
}

.control {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0.2rem;
}

.chip {
  padding: 0.2rem 0.5rem;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.03);
  color: var(--muted);
  font: inherit;
  font-size: 0.72rem;
  cursor: pointer;
}

.chip:hover { border-color: rgba(255, 255, 255, 0.32); color: var(--text); }

.chip[aria-checked="true"] {
  background: rgba(255, 255, 255, 0.1);
  border-color: var(--accent-2);
  color: var(--text);
  font-weight: 600;
}

footer {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
  padding: 0.7rem 1rem 0.85rem;
  border-top: 1px solid rgba(255, 255, 255, 0.09);
}

.desc {
  min-height: 2.2em;
  margin: 0;
  font-size: 0.7rem;
  line-height: 1.35;
  color: var(--muted);
}

.actions { display: flex; gap: 0.4rem; }

.action {
  flex: 1;
  padding: 0.4rem 0.5rem;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.04);
  color: var(--text);
  font: inherit;
  font-size: 0.72rem;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  cursor: pointer;
}

.action:hover { border-color: rgba(255, 255, 255, 0.34); }

.action[data-active="true"] {
  border-color: var(--accent);
  background: rgba(255, 255, 255, 0.1);
}

.keys {
  font-family: var(--demo-font-mono, ui-monospace, monospace);
  font-size: 0.6rem;
  letter-spacing: 0.06em;
  color: var(--muted);
  text-align: center;
}

@media (prefers-reduced-motion: no-preference) {
  :host([open]) .panel { animation: rise 120ms ease-out; }
  @keyframes rise {
    from { opacity: 0; transform: translateY(6px); }
    to { opacity: 1; transform: none; }
  }
}
`;
  var BOOLEAN_CHOICES = [
    { value: false, label: "Off" },
    { value: true, label: "On" }
  ];
  function choicesOf(option) {
    return option.type === "boolean" ? BOOLEAN_CHOICES : option.values;
  }
  function createMenu(config) {
    const { mount, config: engineConfig } = config;
    const host = document.createElement("div");
    host.className = "snes9x-menu";
    const root = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = STYLES;
    const panel = document.createElement("div");
    panel.className = "panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", "Emulator settings");
    panel.tabIndex = -1;
    const scrim = document.createElement("div");
    scrim.className = "scrim";
    scrim.appendChild(panel);
    root.append(style, scrim);
    if (mount === document.body) {
      host.style.position = "fixed";
    } else if (getComputedStyle(mount).position === "static") {
      mount.style.position = "relative";
    }
    mount.appendChild(host);
    const items = [];
    let activeIndex = 0;
    let isOpen = false;
    let lastFocused = null;
    const description = document.createElement("p");
    description.className = "desc";
    function setActive(index) {
      if (items.length === 0)
        return;
      activeIndex = (index % items.length + items.length) % items.length;
      items.forEach((item, i) => {
        const el2 = item.kind === "option" ? item.row : item.el;
        el2.dataset.active = String(i === activeIndex);
      });
      const active = items[activeIndex];
      description.textContent = active.kind === "option" ? active.option.description : active.description;
      const el = active.kind === "option" ? active.row : active.el;
      el.scrollIntoView({ block: "nearest" });
    }
    function currentValue(option) {
      const value = engineConfig.read(option.key);
      return String(value === void 0 ? option.default : value);
    }
    function syncRow(item) {
      const value = currentValue(item.option);
      for (const chip of item.chips) {
        chip.setAttribute("aria-checked", String(chip.dataset.value === value));
      }
    }
    function applyValue(option, value) {
      if (!engineConfig.write(option.key, value))
        return;
      const item = items.find((candidate) => candidate.kind === "option" && candidate.option.key === option.key);
      if (item)
        syncRow(item);
      config.onChange?.(engineConfig.values());
    }
    function cycle(option, direction) {
      const choices = choicesOf(option);
      const current = choices.findIndex((choice) => String(choice.value) === currentValue(option));
      const next = (current + direction + choices.length) % choices.length;
      applyValue(option, choices[next].value);
    }
    function buildRow(option) {
      const row = document.createElement("div");
      row.className = "row";
      const label = document.createElement("div");
      label.className = "label";
      label.textContent = option.label;
      if (option.requiresReset) {
        const tag = document.createElement("span");
        tag.className = "tag";
        tag.textContent = "needs reset";
        label.appendChild(tag);
      }
      const control = document.createElement("div");
      control.className = "control";
      const chips = choicesOf(option).map((choice) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "chip";
        chip.setAttribute("role", "radio");
        chip.dataset.value = String(choice.value);
        chip.textContent = choice.label;
        chip.addEventListener("click", () => {
          setActive(items.findIndex((item) => item.kind === "option" && item.option === option));
          applyValue(option, choice.value);
        });
        control.appendChild(chip);
        return chip;
      });
      row.append(label, control);
      const index = items.length;
      row.addEventListener("mouseenter", () => setActive(index));
      items.push({ kind: "option", option, row, chips });
      body.appendChild(row);
    }
    const body = document.createElement("div");
    body.className = "body";
    const header = document.createElement("header");
    const title = document.createElement("h2");
    title.textContent = "Settings";
    const systemLabel = document.createElement("span");
    systemLabel.className = "system";
    systemLabel.textContent = "Super Nintendo";
    header.append(title, systemLabel);
    for (const group of SNES9X_OPTION_GROUPS) {
      const supported2 = group.options.filter((option) => engineConfig.supports(option.key));
      if (supported2.length === 0)
        continue;
      const heading = document.createElement("h3");
      heading.textContent = group.label;
      body.appendChild(heading);
      supported2.forEach(buildRow);
    }
    const footer = document.createElement("footer");
    const actions = document.createElement("div");
    actions.className = "actions";
    function buildAction(label, desc, run) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "action";
      button.textContent = label;
      const index = items.length;
      button.addEventListener("click", () => {
        setActive(index);
        run();
      });
      button.addEventListener("mouseenter", () => setActive(index));
      actions.appendChild(button);
      items.push({ kind: "action", description: desc, el: button, run });
    }
    buildAction("Resume", "Close this menu and return to the game.", () => close());
    buildAction("Restore defaults", "Reset every setting above to its default.", () => {
      engineConfig.restoreDefaults();
      for (const item of items) {
        if (item.kind === "option")
          syncRow(item);
      }
      config.onRestoreDefaults?.();
      config.onChange?.(engineConfig.values());
    });
    buildAction("Reset game", "Reboot the console. Unsaved progress is lost.", () => {
      config.onReset();
      close();
    });
    const keys = document.createElement("p");
    keys.className = "keys";
    keys.textContent = "\u2191 \u2193 select \xB7 \u2190 \u2192 change \xB7 Enter apply \xB7 Esc close";
    footer.append(description, actions, keys);
    panel.append(header, body, footer);
    scrim.addEventListener("mousedown", (event) => {
      if (event.target === scrim)
        close();
    });
    function open() {
      if (isOpen)
        return;
      isOpen = true;
      for (const item of items) {
        if (item.kind === "option")
          syncRow(item);
      }
      host.setAttribute("open", "");
      lastFocused = document.activeElement;
      setActive(activeIndex);
      panel.focus({ preventScroll: true });
    }
    function close() {
      if (!isOpen)
        return;
      isOpen = false;
      host.removeAttribute("open");
      if (lastFocused instanceof HTMLElement)
        lastFocused.focus({ preventScroll: true });
      lastFocused = null;
    }
    function toggle() {
      if (isOpen)
        close();
      else
        open();
    }
    function handleNavigation(event) {
      const item = items[activeIndex];
      switch (event.key) {
        case "ArrowDown":
          setActive(activeIndex + 1);
          return true;
        case "ArrowUp":
          setActive(activeIndex - 1);
          return true;
        case "ArrowRight":
          if (item?.kind === "option")
            cycle(item.option, 1);
          return true;
        case "ArrowLeft":
          if (item?.kind === "option")
            cycle(item.option, -1);
          return true;
        case "Home":
          setActive(0);
          return true;
        case "End":
          setActive(items.length - 1);
          return true;
        case "Enter":
        case " ":
          if (item?.kind === "action")
            item.run();
          else if (item?.kind === "option")
            cycle(item.option, 1);
          return true;
        default:
          return false;
      }
    }
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        toggle();
        return;
      }
      if (!isOpen)
        return;
      event.stopImmediatePropagation();
      if (handleNavigation(event))
        event.preventDefault();
    };
    const onKeyPress = (event) => {
      if (isOpen)
        event.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keypress", onKeyPress, true);
    setActive(0);
    return {
      get isOpen() {
        return isOpen;
      },
      open,
      close,
      toggle,
      destroy() {
        window.removeEventListener("keydown", onKeyDown, true);
        window.removeEventListener("keypress", onKeyPress, true);
        host.remove();
      }
    };
  }

  // snes-emulator/vendor/snes9x/snes9x.core.js
  var SNES_HEIGHT = 224;
  var SNES_HEIGHT_EXTENDED = 239;
  var PAD_BITS = {
    b: 0,
    y: 1,
    select: 2,
    start: 3,
    up: 4,
    down: 5,
    left: 6,
    right: 7,
    a: 8,
    x: 9,
    l: 10,
    r: 11
  };
  var DEFAULT_KEYMAP = {
    "p1.up": "ArrowUp",
    "p1.down": "ArrowDown",
    "p1.left": "ArrowLeft",
    "p1.right": "ArrowRight",
    "p1.a": "KeyS",
    "p1.b": "KeyX",
    "p1.x": "KeyA",
    "p1.y": "KeyZ",
    "p1.l": "KeyQ",
    "p1.r": "KeyW",
    "p1.start": "Enter",
    "p1.select": "ShiftRight",
    "p2.up": "KeyI",
    "p2.down": "KeyK",
    "p2.left": "KeyJ",
    "p2.right": "KeyL",
    "p2.a": "KeyH",
    "p2.b": "KeyN",
    "p2.x": "KeyG",
    "p2.y": "KeyB",
    "p2.l": "KeyT",
    "p2.r": "KeyY",
    "p2.start": "Digit2",
    "p2.select": "Digit1"
  };
  var WORKLET_SOURCE = `
class Snes9xSink extends AudioWorkletProcessor {
  constructor() {
    super();
    this.cap = 32768; // frames
    this.buf = new Float32Array(this.cap * 2);
    this.r = 0;
    this.w = 0;
    this.consumed = 0;
    this.lastPost = 0;
    this.port.onmessage = (e) => {
      const s = e.data; // Int16Array, interleaved stereo
      const frames = s.length >> 1;
      for (let i = 0; i < frames; i++) {
        if (this.w - this.r >= this.cap) break; // full: drop excess
        const idx = (this.w % this.cap) * 2;
        this.buf[idx] = s[i * 2] / 32768;
        this.buf[idx + 1] = s[i * 2 + 1] / 32768;
        this.w++;
      }
    };
  }
  process(inputs, outputs) {
    const out = outputs[0];
    const L = out[0];
    const R = out[1] || out[0];
    const n = L.length;
    for (let i = 0; i < n; i++) {
      if (this.r < this.w) {
        const idx = (this.r % this.cap) * 2;
        L[i] = this.buf[idx];
        R[i] = this.buf[idx + 1];
        this.r++;
      } else {
        L[i] = 0;
        R[i] = 0;
      }
    }
    this.consumed += n;
    if (this.consumed - this.lastPost >= 1024) {
      this.port.postMessage(this.consumed);
      this.lastPost = this.consumed;
    }
    return true;
  }
}
registerProcessor('snes9x-sink', Snes9xSink);
`;
  var scriptLoadCache = /* @__PURE__ */ new Map();
  function loadClassicScriptOnce(src) {
    const cached = scriptLoadCache.get(src);
    if (cached)
      return cached;
    const p = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error(`snes9x: failed to load script: ${src}`));
      document.head.appendChild(script);
    });
    scriptLoadCache.set(src, p);
    return p;
  }
  function heapAlloc(mod, bytes) {
    const ptr = mod._malloc(bytes.length);
    mod.HEAPU8.set(bytes, ptr);
    return ptr;
  }
  var DEFAULT_PADMAP = Object.freeze({
    b: 0,
    a: 1,
    y: 2,
    x: 3,
    l: 4,
    r: 5,
    select: 8,
    start: 9,
    up: 12,
    down: 13,
    left: 14,
    right: 15
  });
  async function createSnes9xCore(init) {
    const { canvas, rom: romBytes } = init;
    const settingsStore = createSettingsStore(init.settingsKey);
    const requested = init.options;
    const opts = { ...DEFAULT_SNES9X_OPTIONS };
    const state2 = opts;
    const persisted = await settingsStore.load();
    for (const option of SNES9X_ENGINE_OPTIONS) {
      const stored = persisted[option.key];
      if (stored !== void 0)
        state2[option.key] = stored;
      const asked = requested[option.key];
      if (asked === void 0)
        continue;
      const value = coerceOptionValue(option, asked);
      if (value !== void 0)
        state2[option.key] = value;
    }
    if (typeof requested.escMenu === "boolean")
      opts.escMenu = requested.escMenu;
    canvas.style.imageRendering = opts.renderFilter === "pixelated" ? "pixelated" : "auto";
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d)
      throw new Error("snes9x: could not acquire a 2d canvas context");
    const audioCtx = new AudioContext();
    const sampleRate = Math.round(audioCtx.sampleRate);
    const workletUrl = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: "application/javascript" }));
    await audioCtx.audioWorklet.addModule(workletUrl);
    URL.revokeObjectURL(workletUrl);
    const sink = new AudioWorkletNode(audioCtx, "snes9x-sink", {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2]
    });
    const gain = audioCtx.createGain();
    gain.gain.value = Math.max(0, Math.min(1, opts.volume));
    sink.connect(gain).connect(audioCtx.destination);
    let enqueuedFrames = 0;
    let consumedFrames = 0;
    sink.port.onmessage = (e) => {
      consumedFrames = e.data;
    };
    const jsUrl = init.jsUrl;
    if (typeof jsUrl !== "string" || !jsUrl) throw new Error("snes9x: config.jsUrl is required");
    const wasmUrl = init.wasmUrl ?? new URL("./snes9x.wasm", jsUrl).href;
    await loadClassicScriptOnce(jsUrl);
    const g = globalThis;
    if (typeof g.createSnes9xModule !== "function") {
      throw new Error("snes9x: unable to initialize runtime module from snes9x.js");
    }
    const mod = await g.createSnes9xModule({
      locateFile(path) {
        if (path.endsWith(".wasm"))
          return wasmUrl;
        return new URL(path, jsUrl).href;
      }
    });
    mod._s9xwasm_set_loglevel(SNES9X_LOG_LEVEL_IDS[opts.logLevel]);
    if (!mod._s9xwasm_setup(sampleRate, SNES9X_REGION_IDS[opts.region], SNES9X_INTERPOLATION_IDS[opts.interpolation])) {
      throw new Error("snes9x: core initialization failed");
    }
    mod._s9xwasm_set_multitap(opts.multitap ? 1 : 0);
    mod._s9xwasm_set_sprite_tiles_per_line?.(opts.maxSpriteTilesPerLine);
    mod._s9xwasm_set_superfx_multiplier?.(opts.superFXClockMultiplier);
    const romPtr = heapAlloc(mod, romBytes);
    const romOk = mod._s9xwasm_load_rom(romPtr, romBytes.length);
    mod._free(romPtr);
    if (!romOk) {
      throw new Error("snes9x: ROM load failed \u2014 is this a valid .sfc/.smc cartridge image?");
    }
    let framerate = mod._s9xwasm_framerate_micro() / 1e6;
    let framesPerExec = sampleRate / framerate;
    const persistEnabled = init.persist && typeof navigator !== "undefined";
    const sramSize = mod._s9xwasm_sram_size();
    const storageKey = `${init.storagePath}/sram.bin`;
    const hostStorage = () => globalThis.pluggeding?.storage;
    let lastSram = null;
    const restoreSram = async () => {
      if (!persistEnabled || !sramSize) return;
      try {
        const stored = await hostStorage()?.get(storageKey);
        const bytes = stored instanceof Uint8Array ? stored : stored instanceof ArrayBuffer ? new Uint8Array(stored) : null;
        if (bytes && bytes.length === sramSize) {
          mod.HEAPU8.set(bytes, mod._s9xwasm_sram_ptr());
          lastSram = bytes;
        }
      } catch {
      }
    };
    const persistSram = async () => {
      if (!persistEnabled || !sramSize) return false;
      const ptr = mod._s9xwasm_sram_ptr();
      const bytes = mod.HEAPU8.slice(ptr, ptr + sramSize);
      if (lastSram && lastSram.length === bytes.length && lastSram.every((b, i) => b === bytes[i])) return false;
      try {
        const storage = hostStorage();
        if (!storage) return false;
        await storage.set(storageKey, bytes);
        lastSram = bytes;
        return true;
      } catch {
        return false;
      }
    };
    mod._s9xwasm_reset();
    await restoreSram();
    const keyMasks = [0, 0, 0, 0, 0];
    const padMasks = [0, 0, 0, 0, 0];
    const sentMasks = [-1, -1, -1, -1, -1];
    let codeToControl = /* @__PURE__ */ new Map();
    const pushInputs = () => {
      for (let p = 0; p < 5; p++) {
        const mask = keyMasks[p] | padMasks[p];
        if (mask !== sentMasks[p]) {
          sentMasks[p] = mask;
          mod._s9xwasm_input(p, mask);
        }
      }
    };
    const buildKeymap = (map) => {
      codeToControl = /* @__PURE__ */ new Map();
      for (const [action, code] of Object.entries(map)) {
        const dot = action.indexOf(".");
        if (dot < 0 || !code)
          continue;
        const pad = { p1: 0, p2: 1, p3: 2, p4: 3, p5: 4 }[action.slice(0, dot)];
        const bit = PAD_BITS[action.slice(dot + 1)];
        if (pad !== void 0 && bit !== void 0)
          codeToControl.set(code, { pad, bit });
      }
    };
    buildKeymap(DEFAULT_KEYMAP);
    let padTable = { ...DEFAULT_PADMAP };
    const setControls = (controls) => {
      const keys = { ...DEFAULT_KEYMAP };
      for (const [control, code] of Object.entries(controls.keys ?? {})) {
        if (typeof code !== "string" || !code)
          continue;
        for (const [action, other] of Object.entries(keys))
          if (other === code)
            delete keys[action];
        keys[`p1.${control}`] = code;
      }
      buildKeymap(keys);
      padTable = { ...DEFAULT_PADMAP };
      for (const [control, button] of Object.entries(controls.buttons ?? {})) {
        if (Number.isInteger(button) && control in padTable)
          padTable[control] = button;
      }
      keyMasks.fill(0);
      pushInputs();
    };
    const applyKey = (code, down) => {
      const ctl = codeToControl.get(code);
      if (!ctl)
        return false;
      const bit = 1 << ctl.bit;
      keyMasks[ctl.pad] = down ? keyMasks[ctl.pad] | bit : keyMasks[ctl.pad] & ~bit;
      pushInputs();
      return true;
    };
    const onKeyDown = (e) => {
      if (e.repeat)
        return;
      if (applyKey(e.code, true))
        e.preventDefault();
    };
    const onKeyUp = (e) => {
      if (applyKey(e.code, false))
        e.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    const pollGamepads = () => {
      if (!opts.gamepads || !navigator.getGamepads)
        return;
      const pads = navigator.getGamepads();
      const maxPads = opts.multitap ? 5 : 2;
      let changed = false;
      for (let p = 0; p < maxPads; p++) {
        const pad = pads[p];
        let mask = 0;
        if (pad && pad.connected) {
          const btn = (control) => !!pad.buttons[padTable[control]]?.pressed;
          const ax = (i) => pad.axes[i] ?? 0;
          for (const control of ["b", "a", "y", "x", "l", "r", "select", "start"]) {
            if (btn(control))
              mask |= 1 << PAD_BITS[control];
          }
          if (btn("up") || ax(1) < -0.4)
            mask |= 1 << PAD_BITS.up;
          if (btn("down") || ax(1) > 0.4)
            mask |= 1 << PAD_BITS.down;
          if (btn("left") || ax(0) < -0.4)
            mask |= 1 << PAD_BITS.left;
          if (btn("right") || ax(0) > 0.4)
            mask |= 1 << PAD_BITS.right;
        }
        if (mask !== padMasks[p]) {
          padMasks[p] = mask;
          changed = true;
        }
      }
      if (changed)
        pushInputs();
    };
    const resumeAudio = () => {
      if (audioCtx.state === "suspended")
        void audioCtx.resume();
    };
    window.addEventListener("pointerdown", resumeAudio);
    window.addEventListener("keydown", resumeAudio);
    let imageData = null;
    let lastW = 0;
    let lastH = 0;
    const applyAspect = () => {
      if (!lastW)
        return;
      canvas.style.aspectRatio = opts.aspect === "4:3" ? "4 / 3" : `${lastW} / ${lastH}`;
      init.onResize?.();
    };
    const renderFrame = () => {
      const w = mod._s9xwasm_frame_width();
      const h = mod._s9xwasm_frame_height();
      if (w <= 0 || h <= 0)
        return;
      let srcY = 0;
      let outH = h;
      if (opts.cropOverscan) {
        if (h === SNES_HEIGHT_EXTENDED) {
          srcY = 7;
          outH = SNES_HEIGHT;
        } else if (h === SNES_HEIGHT_EXTENDED * 2) {
          srcY = 14;
          outH = SNES_HEIGHT * 2;
        }
      }
      if (w !== lastW || outH !== lastH || !imageData) {
        canvas.width = w;
        canvas.height = outH;
        imageData = ctx2d.createImageData(w, outH);
        lastW = w;
        lastH = outH;
        applyAspect();
      }
      const ptr = mod._s9xwasm_frame_rgba() + srcY * w * 4;
      imageData.data.set(mod.HEAPU8.subarray(ptr, ptr + w * outH * 4));
      ctx2d.putImageData(imageData, 0, 0);
    };
    const TARGET_BUFFER = Math.round(sampleRate * 0.09);
    const MAX_FRAMES_PER_TICK = 5;
    let rafId = 0;
    let running = false;
    let paused = false;
    let wallClockFrames = 0;
    let wallClockStart = 0;
    let persistTimer = null;
    const AUDIO_STALL_MS = 500;
    let audioClockTime = -1;
    let audioClockWall = 0;
    let audioStalled = false;
    const audioClockAdvancing = (now) => {
      const t = audioCtx.currentTime;
      if (t !== audioClockTime) {
        audioClockTime = t;
        audioClockWall = now;
        audioStalled = false;
      } else if (now - audioClockWall > AUDIO_STALL_MS) {
        audioStalled = true;
      }
      return !audioStalled;
    };
    const runFrames = (count) => {
      for (let i = 0; i < count; i++) {
        mod._s9xwasm_skip_render(i < count - 1 ? 1 : 0);
        const samps = mod._s9xwasm_exec();
        if (samps > 0) {
          const ptr = mod._s9xwasm_audio_ptr();
          const chunk = mod.HEAP16.slice(ptr >> 1, (ptr >> 1) + samps);
          sink.port.postMessage(chunk, [chunk.buffer]);
          enqueuedFrames += samps >> 1;
        }
      }
    };
    const tick = (now) => {
      if (!running || paused)
        return;
      rafId = requestAnimationFrame(tick);
      pollGamepads();
      let frames = 0;
      if (audioCtx.state === "running" && audioClockAdvancing(now)) {
        const buffered = enqueuedFrames - consumedFrames;
        const deficit = TARGET_BUFFER - buffered;
        if (deficit > 0)
          frames = Math.ceil(deficit / framesPerExec);
        wallClockStart = 0;
      } else {
        if (!wallClockStart) {
          wallClockStart = now;
          wallClockFrames = 0;
        }
        const due = Math.floor((now - wallClockStart) / 1e3 * framerate);
        frames = due - wallClockFrames;
        wallClockFrames = due;
      }
      frames = Math.max(0, Math.min(MAX_FRAMES_PER_TICK, frames));
      if (frames > 0) {
        runFrames(frames);
        renderFrame();
        init.onFrames?.(frames);
      }
    };
    const startLoop = () => {
      if (rafId)
        cancelAnimationFrame(rafId);
      wallClockStart = 0;
      rafId = requestAnimationFrame(tick);
    };
    let mappedRegion = opts.region;
    const remapCartridge = () => {
      const sramPtr = mod._s9xwasm_sram_ptr();
      const sram = sramSize ? mod.HEAPU8.slice(sramPtr, sramPtr + sramSize) : null;
      mod._s9xwasm_set_region?.(SNES9X_REGION_IDS[opts.region]);
      const ptr = heapAlloc(mod, romBytes);
      const ok = mod._s9xwasm_load_rom(ptr, romBytes.length);
      mod._free(ptr);
      if (!ok)
        throw new Error("snes9x: ROM re-load failed while changing region");
      mappedRegion = opts.region;
      framerate = mod._s9xwasm_framerate_micro() / 1e6;
      framesPerExec = sampleRate / framerate;
      mod._s9xwasm_reset();
      if (sram)
        mod.HEAPU8.set(sram, mod._s9xwasm_sram_ptr());
    };
    const appliers = {
      renderFilter: (value) => {
        canvas.style.imageRendering = value === "pixelated" ? "pixelated" : "auto";
      },
      aspect: () => applyAspect(),
      cropOverscan: () => {
        lastH = 0;
        renderFrame();
      },
      volume: (value) => {
        gain.gain.value = Math.max(0, Math.min(1, Number(value)));
      },
      gamepads: (value) => {
        if (!value) {
          padMasks.fill(0);
          pushInputs();
        }
      },
      multitap: (value) => mod._s9xwasm_set_multitap(value ? 1 : 0),
      logLevel: (value) => mod._s9xwasm_set_loglevel(SNES9X_LOG_LEVEL_IDS[value])
    };
    const setInterpolation = mod._s9xwasm_set_interpolation;
    if (setInterpolation) {
      appliers.interpolation = (value) => setInterpolation.call(mod, SNES9X_INTERPOLATION_IDS[value]);
    }
    const setSpriteTiles = mod._s9xwasm_set_sprite_tiles_per_line;
    if (setSpriteTiles) {
      appliers.maxSpriteTilesPerLine = (value) => setSpriteTiles.call(mod, Number(value));
    }
    const setSuperFX = mod._s9xwasm_set_superfx_multiplier;
    if (setSuperFX) {
      appliers.superFXClockMultiplier = (value) => setSuperFX.call(mod, Number(value));
    }
    if (mod._s9xwasm_set_region) {
      appliers.region = () => {
      };
    }
    const engineConfig = bindConfig(state2, appliers);
    const menu = opts.escMenu ? createMenu({
      mount: init.menuMount,
      config: engineConfig,
      onReset: () => core.reset(),
      onChange: (values) => settingsStore.save(values),
      onRestoreDefaults: () => settingsStore.clear()
    }) : null;
    const reset = () => {
      if (opts.region !== mappedRegion)
        remapCartridge();
      else
        mod._s9xwasm_reset();
    };
    const core = {
      config: engineConfig,
      menu,
      aspect: () => opts.aspect === "4:3" || !lastW ? 4 / 3 : lastW / lastH,
      start() {
        if (running)
          return;
        running = true;
        paused = false;
        resumeAudio();
        startLoop();
        if (persistEnabled && sramSize) {
          persistTimer = setInterval(() => void persistSram(), 15e3);
        }
      },
      pause() {
        if (!running || paused)
          return;
        paused = true;
        cancelAnimationFrame(rafId);
        rafId = 0;
        void audioCtx.suspend();
        void persistSram();
      },
      resume() {
        if (!running || !paused)
          return;
        paused = false;
        void audioCtx.resume();
        startLoop();
      },
      reset,
      saveState() {
        const size = mod._s9xwasm_state_size();
        const ptr = mod._s9xwasm_state_save();
        if (!ptr || !size)
          throw new Error("snes9x: failed to save state");
        return mod.HEAPU8.slice(ptr, ptr + size);
      },
      loadState(data) {
        const ptr = heapAlloc(mod, data);
        const ok = mod._s9xwasm_state_load(ptr, data.length);
        mod._free(ptr);
        if (ok) {
          mod._s9xwasm_skip_render(0);
          renderFrame();
        }
        return !!ok;
      },
      snapshot() {
        if (!lastW)
          return Promise.resolve(null);
        return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/png"));
      },
      persistSram,
      setControls,
      async destroy() {
        running = false;
        paused = false;
        if (rafId)
          cancelAnimationFrame(rafId);
        rafId = 0;
        if (persistTimer)
          clearInterval(persistTimer);
        persistTimer = null;
        await persistSram();
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("pointerdown", resumeAudio);
        window.removeEventListener("keydown", resumeAudio);
        menu?.destroy();
        sink.disconnect();
        gain.disconnect();
        await audioCtx.close().catch(() => {
        });
      }
    };
    return core;
  }

  // snes-emulator/vendor/snes9x/snes9x.sdk.js
  var ENGINE_ID = "snes9x";
  var DEFAULT_STORAGE_NAMESPACE = "default";
  function storagePath(engineId, namespace) {
    const segments = typeof namespace === "string" ? namespace.split("/").map((segment) => segment.trim()).filter((segment) => segment && segment !== "." && segment !== "..").map((segment) => segment.replace(/[^A-Za-z0-9._-]/g, "_")) : [];
    const prefixed = segments.length > 1 && segments[0] === engineId;
    if (prefixed)
      segments.shift();
    const cleaned = segments.join("/") || DEFAULT_STORAGE_NAMESPACE;
    return { namespace: cleaned, path: `${engineId}/${cleaned}`, prefixed };
  }
  async function resolveAsset(asset) {
    const value = typeof asset === "function" ? await asset() : asset;
    if (value == null)
      return null;
    if (value instanceof Uint8Array)
      return value;
    if (value instanceof ArrayBuffer)
      return new Uint8Array(value);
    throw new TypeError("snes9x: an asset must be a Uint8Array, an ArrayBuffer or a thunk returning one");
  }
  var STATE_SLOTS = 4;
  var AUTO_STATE_SLOT = 9;
  var Snes9xPlay = class extends EnginePlayBase {
    #core = null;
    #destroyed = false;
    #controls = null;
    #frameListeners = /* @__PURE__ */ new Set();
    #pauseOwner = null;
    #canvas = null;
    #ownsCanvas = false;
    #box = null;
    #boxObserver = null;
    #namespace = DEFAULT_STORAGE_NAMESPACE;
    #storagePath = `${ENGINE_ID}/${DEFAULT_STORAGE_NAMESPACE}`;
    #persist = true;
    /** The slot files of this namespace, read at start and written through. */
    #files = /* @__PURE__ */ new Map();
    #onHidden = () => {
      if (document.visibilityState === "hidden")
        void this.flushSaves();
    };
    constructor(init, events) {
      super(SNES9X_SPEC, init, events);
    }
    /** The normalised namespace this session uses. */
    get namespace() {
      return this.#namespace;
    }
    /** Where this session's files live, relative to the OPFS root: `snes9x/<namespace>`. */
    get storagePath() {
      return this.#storagePath;
    }
    /** Who holds the pause, or null while running. */
    get pausedBy() {
      return this.#pauseOwner;
    }
    /** The live settings (the options catalog); writes apply to the running game. */
    get settings() {
      return this.#requireCore().config;
    }
    /**
     * Rebind the pad's controls: player 1's physical keys (`KeyboardEvent.code`) and every
     * pad's buttons (standard mapping). What is left out keeps its default. Live.
     */
    setControls(controls) {
      this.#controls = controls;
      this.#core?.setControls(controls);
    }
    /** Hear every batch of emulated frames (for a performance counter); returns the unsubscribe. */
    onFrames(listener) {
      this.#frameListeners.add(listener);
      return () => this.#frameListeners.delete(listener);
    }
    /** The current frame as a PNG (the 2D canvas keeps the last one, paused or not). */
    async snapshot() {
      return this.#core ? this.#core.snapshot() : null;
    }
    /** Save states — see {@link Snes9xStates}. */
    get states() {
      const core = this.#requireCore();
      const name = {
        state: (slot) => `slot_${slot}.state`,
        png: (slot) => `slot_${slot}.png`,
        lock: (slot) => `slot_${slot}.lock`
      };
      const checkSlot = (slot) => {
        if (slot === AUTO_STATE_SLOT || Number.isInteger(slot) && slot >= 0 && slot < STATE_SLOTS)
          return slot;
        throw new RangeError(`snes9x: a state slot is 0-${STATE_SLOTS - 1} or ${AUTO_STATE_SLOT}, not ${slot}`);
      };
      const isLocked = (slot) => this.#files.has(name.lock(slot));
      const refuseLocked = (slot) => {
        if (isLocked(slot))
          throw new Error(`snes9x: state slot ${slot} is locked`);
      };
      const get = (slot) => {
        checkSlot(slot);
        const state2 = this.#files.get(name.state(slot));
        const png = state2 ? this.#files.get(name.png(slot)) : void 0;
        return {
          slot,
          savedAt: state2 ? new Date(state2.at) : null,
          thumbnail: png ? new Blob([png.bytes], { type: "image/png" }) : null,
          locked: isLocked(slot)
        };
      };
      return {
        list: () => Array.from({ length: STATE_SLOTS }, (_, slot) => get(slot)),
        get,
        save: async (slot, options = {}) => {
          checkSlot(slot);
          refuseLocked(slot);
          const bytes = core.saveState();
          const thumbnail = options.thumbnail ? new Uint8Array(await options.thumbnail.arrayBuffer()) : null;
          await this.#write(name.state(slot), bytes);
          if (thumbnail)
            await this.#write(name.png(slot), thumbnail);
          else
            await this.#forget([name.png(slot)]);
          this.emit("saves", { files: [name.state(slot), name.png(slot)] });
        },
        load: (slot) => {
          checkSlot(slot);
          const state2 = this.#files.get(name.state(slot));
          return state2 ? core.loadState(state2.bytes) : false;
        },
        copy: async (from, to) => {
          checkSlot(from);
          checkSlot(to);
          refuseLocked(to);
          const state2 = this.#files.get(name.state(from));
          if (!state2)
            throw new Error(`snes9x: state slot ${from} is empty`);
          const png = this.#files.get(name.png(from));
          await this.#write(name.state(to), state2.bytes);
          if (png)
            await this.#write(name.png(to), png.bytes);
          else
            await this.#forget([name.png(to)]);
          this.emit("saves", { files: [name.state(to), name.png(to)] });
        },
        lock: async (slot, locked) => {
          checkSlot(slot);
          if (locked) {
            if (!this.#files.has(name.state(slot)))
              throw new Error(`snes9x: state slot ${slot} is empty`);
            await this.#write(name.lock(slot), new Uint8Array([1]));
          } else
            await this.#forget([name.lock(slot)]);
          this.emit("saves", { files: [name.lock(slot)] });
        },
        remove: async (slot) => {
          checkSlot(slot);
          refuseLocked(slot);
          const names = [name.state(slot), name.png(slot)];
          await this.#forget(names);
          this.emit("saves", { files: names });
        }
      };
    }
    /**
     * Freeze emulation and sound. The first caller owns the pause, and only that owner's
     * {@link resume} lifts it, so an overlay cannot resume a game the host had already
     * frozen. Battery RAM is flushed, since a paused game is often a closed one.
     */
    pause(owner = "host") {
      const core = this.#core;
      if (!core || this.#pauseOwner)
        return;
      this.#pauseOwner = owner;
      core.pause();
      void this.flushSaves();
      this.emit("pause", { owner });
    }
    resume(owner = "host") {
      const core = this.#core;
      if (!core || this.#pauseOwner !== owner)
        return;
      this.#pauseOwner = null;
      core.resume();
      this.emit("resume", { owner });
    }
    /** Battery RAM to OPFS `snes9x/<namespace>/sram.bin`, when it changed. Emits `saves`. */
    async flushSaves() {
      if (!this.#core || !this.#persist)
        return;
      if (await this.#core.persistSram())
        this.emit("saves", { files: ["sram.bin"] });
    }
    // ---- Contract hooks ----
    mounted(target) {
      if (target instanceof HTMLCanvasElement) {
        this.#canvas = target;
        this.#ownsCanvas = false;
        this.#box = target.parentElement;
      } else {
        this.#canvas = document.createElement("canvas");
        this.#ownsCanvas = true;
        this.#box = target;
        target.appendChild(this.#canvas);
      }
      const canvas = this.#canvas;
      canvas.width = SNES9X_VIDEO.width;
      canvas.height = SNES9X_VIDEO.height;
      canvas.tabIndex = 0;
      canvas.style.display = "block";
      canvas.addEventListener("contextmenu", (event) => event.preventDefault());
      if (this.#box && this.#ownsCanvas) {
        this.#boxObserver?.disconnect();
        this.#boxObserver = new ResizeObserver(() => this.#fit());
        this.#boxObserver.observe(this.#box);
        this.#fit();
      }
    }
    async open(_options) {
      if (this.#destroyed) {
        throw new Error("snes9x: this engine has been destroyed and cannot be started again \u2014 build a new Snes9xSDK");
      }
      if (this.#core) {
        if (this.#pauseOwner)
          this.resume(this.#pauseOwner);
        this.#core.reset();
        return;
      }
      await this.#boot();
    }
    patched(kind, patch) {
      if (kind !== "options" || !this.#core)
        return;
      for (const [key, value] of Object.entries(patch)) {
        this.#core.config.write(key, value);
      }
    }
    async close() {
      document.removeEventListener("visibilitychange", this.#onHidden);
      window.removeEventListener("pagehide", this.#onHidden);
      const core = this.#core;
      if (core)
        await core.destroy();
      this.#boxObserver?.disconnect();
      this.#boxObserver = null;
      if (this.#ownsCanvas)
        this.#canvas?.remove();
      this.#canvas = null;
      this.#core = null;
      this.#pauseOwner = null;
      this.#destroyed = true;
    }
    // ---- Boot ----
    async #boot() {
      const config = await this.#values("config");
      const options = await this.#values("options");
      const assets = await this.#values("assets");
      const storage = await this.#values("storage");
      const canvas = this.#canvas;
      if (!canvas)
        throw new Error("snes9x: mount() an element (or a canvas) before start()");
      const rom = await resolveAsset(assets.rom);
      if (!rom)
        throw new Error("snes9x: no ROM \u2014 hand one over as assets.rom (bytes or a thunk)");
      const resolved = storagePath(ENGINE_ID, storage.namespace);
      this.#namespace = resolved.namespace;
      this.#storagePath = resolved.path;
      this.#persist = storage.persist !== null;
      if (this.#persist)
        await this.#readFiles();
      this.#core = await createSnes9xCore({
        canvas,
        rom,
        storagePath: this.#storagePath,
        settingsKey: this.#namespace,
        persist: this.#persist,
        options,
        jsUrl: config.jsUrl,
        wasmUrl: config.wasmUrl,
        menuMount: this.#box ?? document.body,
        onResize: () => this.#fit(),
        onFrames: (count) => {
          for (const listener of this.#frameListeners)
            listener(count);
        }
      });
      if (this.#controls)
        this.#core.setControls(this.#controls);
      this.#core.start();
      if (this.#persist) {
        document.addEventListener("visibilitychange", this.#onHidden);
        window.addEventListener("pagehide", this.#onHidden);
      }
      this.#fit();
    }
    /** The plain values behind one payload's descriptors. */
    async #values(kind) {
      const described = await this[kind]();
      const out = {};
      for (const [key, property] of Object.entries(described)) {
        if (property.value !== void 0)
          out[key] = property.value;
      }
      return out;
    }
    #requireCore() {
      if (!this.#core)
        throw new Error("snes9x: the engine is not running \u2014 start() it first");
      return this.#core;
    }
    // ---- Files ----
    /** The slot files of this namespace into memory (battery RAM is the core's). */
    async #readFiles() {
      const storage = globalThis.pluggeding?.storage;
      if (!storage) throw new Error("snes9x: Pluggeding storage is unavailable");
      for (const slot of [0, 1, 2, 3, 9]) {
        for (const suffix of ["state", "png", "lock"]) {
          const fileName = `slot_${slot}.${suffix}`;
          const stored = await storage.get(`${this.#storagePath}/${fileName}`);
          if (!stored || typeof stored !== "object") continue;
          const bytes = stored.bytes instanceof Uint8Array ? stored.bytes : stored.bytes instanceof ArrayBuffer ? new Uint8Array(stored.bytes) : null;
          if (!bytes) continue;
          this.#files.set(fileName, { bytes, at: Number(stored.at) || Date.now() });
        }
      }
    }
    async #write(fileName, bytes) {
      const at = Date.now();
      this.#files.set(fileName, { bytes, at });
      if (!this.#persist) return;
      await globalThis.pluggeding.storage.set(`${this.#storagePath}/${fileName}`, { bytes, at });
    }
    async #forget(fileNames) {
      for (const fileName of fileNames) this.#files.delete(fileName);
      if (!this.#persist) return;
      await Promise.all(fileNames.map(
        (fileName) => globalThis.pluggeding.storage.remove(`${this.#storagePath}/${fileName}`)
      ));
    }
    // ---- Picture ----
    #fit() {
      const canvas = this.#canvas;
      const box = this.#box;
      if (!canvas || !box || !this.#ownsCanvas)
        return;
      const { width, height } = box.getBoundingClientRect();
      if (!width || !height)
        return;
      const aspect = this.#core?.aspect() ?? 4 / 3;
      const w = Math.min(width, height * aspect);
      canvas.style.width = `${Math.floor(w)}px`;
      canvas.style.height = `${Math.floor(w / aspect)}px`;
    }
  };
  var Snes9xSDK = class extends EngineSDKBase {
    static id = ENGINE_ID;
    /** Kept in step with package.json. */
    static version = "0.1.1";
    static name = "Snes9x";
    static description = "Snes9x, the Super Nintendo / Super Famicom emulator, compiled to WebAssembly \u2014 enhancement chips included. Ships no games: the player provides the ROM, and it never leaves their browser.";
    createPlay(init, events) {
      return new Snes9xPlay(init, events);
    }
  };
  var snes9x_sdk_default = Snes9xSDK;

  // snes-emulator/src/index.js
  var ROM_EXTENSIONS = [".sfc", ".smc", ".fig", ".swc"];
  var state = {
    file: null,
    play: null,
    touchPad: null,
    releaseGamepad: null,
    starting: false
  };
  var currentScript = document.currentScript;
  var assetBase = currentScript?.src ? new URL(".", currentScript.src).href : new URL("./", document.baseURI).href;
  function element(tag, attributes = {}, text = "") {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attributes)) {
      if (key === "class") node.className = value;
      else node.setAttribute(key, value);
    }
    if (text) node.textContent = text;
    return node;
  }
  function status(message, error = false) {
    const node = document.querySelector(".snes-status");
    if (!node) return;
    node.textContent = message;
    node.classList.toggle("is-error", error);
  }
  function errorDetails(error, seen = /* @__PURE__ */ new Set()) {
    if (error instanceof Error) {
      if (seen.has(error)) return "[Circular error cause]";
      seen.add(error);
      const stack = error.stack || `${error.name}: ${error.message}`;
      return error.cause ? `${stack}

Caused by:
${errorDetails(error.cause, seen)}` : stack;
    }
    if (typeof error === "string") return error;
    try {
      return JSON.stringify(error, null, 4) ?? String(error);
    } catch {
      return String(error);
    }
  }
  async function copyText(text) {
    const attempts = [
      async () => {
        if (!navigator.clipboard?.writeText) {
          throw new Error("Clipboard.writeText is unavailable.");
        }
        await navigator.clipboard.writeText(text);
      },
      async () => {
        if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
          throw new Error("Clipboard.write is unavailable.");
        }
        const item = new ClipboardItem({
          "text/plain": new Blob([text], { type: "text/plain" })
        });
        await navigator.clipboard.write([item]);
      },
      async () => {
        if (typeof document.execCommand !== "function") {
          throw new Error("document.execCommand is unavailable.");
        }
        const textarea = element("textarea", {
          "aria-hidden": "true",
          tabindex: "-1"
        });
        textarea.value = text;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        textarea.style.pointerEvents = "none";
        document.body.append(textarea);
        textarea.focus();
        textarea.select();
        try {
          if (!document.execCommand("copy")) {
            throw new Error("document.execCommand(copy) failed.");
          }
        } finally {
          textarea.remove();
        }
      },
      async () => {
        if (!window.clipboardData?.setData) {
          throw new Error("The legacy Microsoft clipboard API is unavailable.");
        }
        if (!window.clipboardData.setData("Text", text)) {
          throw new Error("The legacy Microsoft clipboard API failed.");
        }
      }
    ];
    let lastError;
    for (const attempt of attempts) {
      try {
        await attempt();
        return;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error("All clipboard methods failed.");
  }
  function showDebugError(error) {
    const panel = document.querySelector(".snes-debug");
    const output = document.querySelector(".snes-debug-output");
    if (!panel || !output) return;
    output.textContent = errorDetails(error);
    panel.hidden = false;
  }
  function supported(file) {
    const name = file.name.toLowerCase();
    return ROM_EXTENSIONS.some((extension) => name.endsWith(extension));
  }
  function namespaceFor(file) {
    return file.name.replace(/\\.[^.]+$/, "").normalize("NFKD").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80) || "default";
  }
  async function startGame() {
    if (!state.file || state.starting || state.play) return;
    const start = document.querySelector(".snes-start");
    const stage = document.querySelector(".snes-stage");
    state.starting = true;
    start.disabled = true;
    stage.hidden = false;
    status("Starting Snes9x\u2026");
    try {
      const rom = new Uint8Array(await state.file.arrayBuffer());
      state.touchPad = createTouchPad(stage, {
        layout: "snes",
        shown: true,
        mode: "always",
        opacity: 0.78
      });
      state.releaseGamepad = exposeAsGamepad(state.touchPad);
      state.play = await new snes9x_sdk_default().config({
        jsUrl: new URL("snes9x.js", assetBase).href,
        wasmUrl: new URL("snes9x.wasm", assetBase).href
      }).assets({ rom }).storage({ namespace: namespaceFor(state.file), persist: "pluggedin" }).options({ gamepads: true, escMenu: true }).mount(stage).start();
      document.querySelector(".snes-controls").hidden = true;
      status(`Running: ${state.file.name}`);
    } catch (error) {
      state.releaseGamepad?.();
      state.releaseGamepad = null;
      state.touchPad?.destroy();
      state.touchPad = null;
      state.play = null;
      stage.hidden = true;
      start.disabled = false;
      showDebugError(error);
      status("Startup failed. Full error details are shown in the debug panel.");
    } finally {
      state.starting = false;
    }
  }
  function initialize() {
    const root = document.querySelector('[id^="app-"]') || document.body;
    const input = element("input", {
      class: "snes-file-input",
      type: "file",
      accept: ROM_EXTENSIONS.join(",")
    });
    const choose = element("button", {
      class: "snes-button snes-button-primary",
      type: "button"
    }, "Choose ROM");
    const start = element("button", {
      class: "snes-button snes-start",
      type: "button",
      disabled: "disabled"
    }, "Start game");
    const controls = element("section", { class: "snes-controls" });
    controls.append(
      element("div", { class: "snes-brand" }, "SUPER NINTENDO"),
      element("h1", {}, "SNES Emulator"),
      element("p", { class: "snes-description" }, "Select a game ROM from your device to start playing."),
      element("div", { class: "snes-actions" }),
      element("p", { class: "snes-formats" }, "Supported formats: SFC, SMC, FIG and SWC.")
    );
    controls.querySelector(".snes-actions").append(choose, start);
    const debug = element("section", {
      class: "snes-debug",
      hidden: "hidden",
      "aria-label": "Emulator debugging details"
    });
    const debugHeader = element("div", { class: "snes-debug-header" });
    const copy = element("button", {
      class: "snes-button snes-debug-copy",
      type: "button"
    }, "Copy error");
    debugHeader.append(
      element("strong", {}, "Debugging details"),
      copy
    );
    const output = element("pre", {
      class: "snes-debug-output",
      tabindex: "0"
    });
    debug.append(debugHeader, output);
    controls.append(debug);
    controls.insertBefore(debug, controls.querySelector(".snes-formats"));
    const stage = element("div", { class: "snes-stage", hidden: "hidden" });
    const message = element("p", { class: "snes-status", role: "status", "aria-live": "polite" }, "Ready. No ROM selected.");
    const app = element("main", { class: "snes-app" });
    app.append(controls, stage, message, input);
    root.replaceChildren(app);
    choose.addEventListener("click", () => input.click());
    copy.addEventListener("click", async () => {
      try {
        await copyText(output.textContent);
        copy.textContent = "Copied";
      } catch {
        copy.textContent = "Copy failed";
      }
    });
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) return;
      if (!supported(file)) {
        state.file = null;
        start.disabled = true;
        status("Unsupported ROM format. Use SFC, SMC, FIG or SWC.", true);
        return;
      }
      state.file = file;
      start.disabled = false;
      debug.hidden = true;
      output.textContent = "";
      copy.textContent = "Copy error";
      status(`Selected: ${file.name}`);
    });
    start.addEventListener("click", startGame);
  }
  async function cleanup() {
    state.releaseGamepad?.();
    state.releaseGamepad = null;
    state.touchPad?.destroy();
    state.touchPad = null;
    if (state.play) {
      const play = state.play;
      state.play = null;
      await play.destroy().catch(() => {
      });
    }
  }
  document.addEventListener("pluggeding:init", initialize, { once: true });
  window.addEventListener("pagehide", () => {
    void cleanup();
  }, { once: true });
  if (window.pluggeding?.initialized) initialize();
})();
/**
 * @file index.js
 * @description SNES emulator plugin entry source, bundled as a classic script.
 * @license The MIT License (MIT) - https://github.com/subversivo58/pluggeding-plugins/blob/main/LICENSE
 * @copyright Copyright (c) 2026 Lauro Moraes - https://github.com/subversivo58
 */
