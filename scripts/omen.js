globalThis.Marshal ??= {};

// Omen ink: the fight's big beats drawn on the map (the owner's pick, 2026-11-21).
//   omen    a shadow pool creeps out under a creature with ink tendrils, then a red pulse:
//           a legendary action is coming.
//   resist  a dark ink shell forms round the creature, cracks in red and closes, with a red
//           rim flash: Legendary Resistance was spent.
//   wave    a dark puddle opens where a held-back token stands and the token rises out of it,
//           at the moment it is revealed.
// Each screen draws for itself, from a socket message (omen, resist) or from the token's own
// update (wave), and only on a token that screen can see. Nothing here is ever waited on.
(() => {
  const M = globalThis.Marshal;
  const TAU = Math.PI * 2;

  // ---------------------------------------------------------------- pure (tested)
  const clamp = (x) => Math.min(1, Math.max(0, x));
  /** 0..1 as s passes from a to b. Pure. */
  M.omenSeg = (s, a, b) => clamp((s - a) / (b - a));
  /** Ease out. Pure. */
  M.omenEase = (x) => 1 - Math.pow(1 - clamp(x), 3);
  /** 0..1..0. Pure. */
  M.omenBell = (x) => Math.sin(Math.PI * clamp(x));
  /** A fixed scatter for shapes, so every screen draws the same tendrils. Pure. */
  M.omenRnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  /** Blend two 0xRRGGBB colours, k 0..1. Pure. */
  M.omenMix = (a, b, k) => {
    k = clamp(k);
    const m = (sh) => Math.round(((a >> sh) & 255) + ((((b >> sh) & 255) - ((a >> sh) & 255)) * k));
    return (m(16) << 16) | (m(8) << 8) | m(0);
  };
  const seg = M.omenSeg, ease = M.omenEase, bell = M.omenBell, rnd = M.omenRnd;

  /** The three beats and how long each runs, in seconds. */
  /** `reach`: how far the ink on the floor spreads from the token's centre, in token radii. */
  M.OMEN = { omen: { dur: 1.8, reach: 3.7 }, resist: { dur: 1.5, reach: 0 }, wave: { dur: 1.5, reach: 1.6 } };
  M.OMEN_NAMES = Object.keys(M.OMEN);
  /** When the red comes in each beat (seconds). */
  M.OMEN_PULSE_AT = 1.15;
  M.OMEN_CRACK_AT = 0.42;

  /**
   * The omen at s seconds. Pure.
   * pool: the pool's radius in token radii; ink: how dark the ink is (1, then fading out);
   * glow: the red gathering under the creature; pulse: the red ring's strength; pulseR: its radius in token radii.
   */
  M.omenPoolAt = (s) => ({
    pool: 1.06 + 1.75 * ease(seg(s, 0, M.OMEN_PULSE_AT)),
    ink: s < 0 ? 0 : 1 - seg(s, 1.35, M.OMEN.omen.dur),
    glow: s < M.OMEN_PULSE_AT ? seg(s, 0.5, M.OMEN_PULSE_AT) : 0,
    pulse: s >= M.OMEN_PULSE_AT ? 1 - seg(s, M.OMEN_PULSE_AT, 1.75) : 0,
    pulseR: 1.12 + 1.5 * ease(seg(s, M.OMEN_PULSE_AT, 1.75))
  });
  /** How far tendril i has crept at s seconds, 0..1: each starts a little apart and all arrive as the pulse fires. Pure. */
  M.omenTendrilAt = (s, i) => ease(seg(s, 0.08 + rnd(i + 4) * 0.28, M.OMEN_PULSE_AT));

  /**
   * The shell at s seconds. Pure.
   * form: how far round the shell is drawn; ink: how dark; crack: the cracks' length (they open, then close);
   * red: the cracks' glow; rim: the red rim flash.
   */
  M.omenShellAt = (s) => {
    const c = M.OMEN_CRACK_AT;
    return {
      form: ease(seg(s, 0, 0.38)),
      ink: clamp(s / 0.12) * (1 - seg(s, 1.05, M.OMEN.resist.dur)),
      crack: s >= c ? ease(seg(s, c, c + 0.1)) * (1 - seg(s, 0.62, 1.05)) : 0,
      red: s >= c ? 1 - seg(s, 0.7, 1.1) : 0,
      rim: s >= c ? 1 - seg(s, c, 1.15) : 0
    };
  };

  /**
   * The rise at s seconds. Pure.
   * puddle: its size 0..1 (opens, then closes); rise: the ink figure, 0 down in the puddle to 1 standing;
   * figure: how dark the ink figure is; token: how much of the token itself shows (0 until the ink has risen).
   */
  M.omenRiseAt = (s) => ({
    puddle: ease(seg(s, 0, 0.45)) * (1 - seg(s, 1.0, M.OMEN.wave.dur)),
    rise: ease(seg(s, 0.3, 0.85)),
    figure: seg(s, 0.3, 0.4) * (1 - seg(s, 0.8, 1.25)),
    token: ease(seg(s, 0.7, 1.15))
  });

  /** Motion is off when this screen may not move things, or the system asks for reduced motion. Pure. */
  M.calmFrom = ({ may = true, reduced = false } = {}) => !!reduced || !may;
  /**
   * The one check every map effect goes through: Marshal's own switch, the combat modules' shared switch,
   * and the system's reduced-motion setting. True means draw nothing.
   */
  M.calm = () => {
    let reduced = false;
    try { reduced = !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches; } catch { /* no media queries here */ }
    const own = M.setting("omens") !== false;
    const kit = globalThis.CombatKit;
    return M.calmFrom({ may: typeof kit?.motion === "function" ? kit.motion(own) : own, reduced });
  };

  /**
   * May this screen draw on the token? Never on one it cannot see (out of sight, in fog), and never on a
   * hidden token for a player, so an effect cannot give away where a creature is. Pure over its inputs.
   */
  M.omenCanSee = (token, isGM = !!globalThis.game?.user?.isGM) => !!token && !token.destroyed && !!token.visible && !(token.document?.hidden && !isGM);

  /**
   * May the other screens be told at all? Not for a hidden token. And the omen before a legendary action
   * stays with the Gamemaster while their rolls are private, since the action's chat card is then private too. Pure.
   */
  M.omenPublic = (kind, { hidden = false, rollMode = "publicroll" } = {}) => !hidden && !(kind === "omen" && rollMode !== "publicroll");

  /** Is this token update a held-back token stepping out (released by round, or by /wave off)? Pure. */
  M.omenWaveReveal = (change) => change?.hidden === false && (change?.flags?.[M.ID]?.wave ?? change?.[`flags.${M.ID}.wave`]) === 0;

  /**
   * The height the ink lies at: the creature's own, or lower when a token within the ink's reach stands
   * lower, so the ink never lies over a token below a flying creature. Pure.
   * @param {number} own  the creature's elevation   @param {number[]} lower  elevations of nearby tokens below it
   */
  M.omenFloor = (own, lower = []) => Math.min(Number(own) || 0, ...(lower ?? []).map((e) => Number(e) || 0));

  /** No more than this many beats at once on one screen; one past it is skipped. */
  M.OMEN_MAX_LIVE = 10;
  /** How much detail a beat may use while `n` others are playing: all, then 60 %, then 35 %. Pure. */
  M.omenBudget = (n) => (n >= 6 ? 0.35 : n >= 3 ? 0.6 : 1);
  /**
   * How much pale, wet edge to give the ink so it still reads: a little on a bright map, more on a dark one.
   * `lum` is the map's average brightness 0..1 (null when unknown), `darkness` the scene's darkness level. Pure.
   */
  M.omenSheen = (lum, darkness = 0) => (lum == null ? 0.25 : Math.round((0.12 + 0.4 * clamp((0.45 - lum * (1 - clamp(darkness))) / 0.35)) * 100) / 100);

  // ---------------------------------------------------------------- drawing
  const INK = 0x05070a, RED = 0xde3e32, HOT = 0xffd9c8, WET = 0x8fa0b8;
  const pixi = () => globalThis.PIXI;
  const now = () => globalThis.performance?.now?.() ?? Date.now();

  /** Soft round textures, made once: "soft" for light and shadow, "pool" with a nearly flat middle, "rim" a ring. */
  const texCache = {};
  const STOPS = {
    soft: [[0, 1], [0.18, 0.8], [0.5, 0.25], [1, 0]],
    pool: [[0, 1], [0.55, 0.95], [0.8, 0.55], [1, 0]],
    rim: [[0, 0], [0.62, 0], [0.84, 0.5], [0.92, 0.85], [1, 0]]
  };
  function tex(kind) {
    const have = texCache[kind];
    if (have && !have.baseTexture?.destroyed) return have;
    const P = pixi();
    try {
      const c = globalThis.document.createElement("canvas"); c.width = c.height = 128;
      const g = c.getContext("2d"), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      for (const [at, a] of STOPS[kind]) gr.addColorStop(at, `rgba(255,255,255,${a})`);
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      texCache[kind] = P.Texture.from(c);
    } catch { texCache[kind] = P.Texture?.WHITE ?? null; }
    return texCache[kind];
  }
  /** A tinted round sprite of the given radius: ink as it is, light added to what lies under it. */
  function blot(kind, tint, radius, light = false) {
    const P = pixi();
    const s = new P.Sprite(tex(kind));
    s.anchor.set(0.5); s.tint = tint; s.width = radius * 2; s.height = radius * 2;
    if (light) s.blendMode = P.BLEND_MODES.ADD;
    return s;
  }
  const size = (sprite, radius) => { sprite.width = radius * 2; sprite.height = radius * 2; };

  /** The map's average brightness, measured once per scene from a 16 x 16 copy of its background. */
  const lumCache = new Map();
  function sceneLum() {
    const cv = globalThis.canvas, P = pixi();
    const scene = cv?.scene;
    if (!scene) return null;
    if (lumCache.has(scene.id)) return lumCache.get(scene.id);
    let lum = null;
    try {
      const texture = cv.primary?.background?.texture;
      if (texture?.valid && cv.app?.renderer?.extract) {
        const rt = P.RenderTexture.create({ width: 16, height: 16 });
        const spr = new P.Sprite(texture); spr.width = 16; spr.height = 16;
        cv.app.renderer.render(spr, { renderTexture: rt });
        const px = cv.app.renderer.extract.pixels(rt);
        let sum = 0; for (let i = 0; i < px.length; i += 4) sum += (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255;
        lum = sum / (px.length / 4);
        spr.destroy(); rt.destroy(true);
      } else {
        const c = Number(globalThis.foundry?.utils?.Color?.from?.(scene.backgroundColor ?? "#999999") ?? 0x999999);
        lum = (0.2126 * ((c >> 16) & 255) + 0.7152 * ((c >> 8) & 255) + 0.0722 * (c & 255)) / 255;
      }
    } catch { lum = null; }
    lumCache.set(scene.id, lum);
    return lum;
  }

  /** Beats playing on this screen, so a scene change can clear them all. */
  const live = new Set();
  const finish = (entry) => {
    live.delete(entry);
    try { globalThis.canvas?.app?.ticker?.remove(entry.tick); } catch { /* the canvas is already gone */ }
    try { entry.restore?.(); } catch { /* the token is already gone */ }
    for (const root of entry.roots) { try { if (!root.destroyed) root.destroy({ children: true }); } catch { /* torn down with its layer */ } }
  };
  /** Clear every beat (on canvasTearDown, and after a test). */
  M.omenClear = () => { for (const entry of [...live]) finish(entry); };
  M.omenLive = () => live.size;

  /**
   * Run one beat on a token. Ink lies on the floor, under the tokens (the primary group); light is drawn
   * above everything (the interface group). Both sit on the token's centre every
   * tick, so the beat moves with it, and both are hidden while this screen cannot see the token. A token
   * removed from the map ends the beat.
   */
  /** Pure: the middle of a token as drawn right now; its own centre when it has no drawn position. */
  M.omenCenter = (token) => {
    const x = Number(token?.position?.x), y = Number(token?.position?.y), w = Number(token?.w), h = Number(token?.h);
    if ([x, y, w, h].every(Number.isFinite)) return { x: x + w / 2, y: y + h / 2 };
    return { x: Number(token?.center?.x) || 0, y: Number(token?.center?.y) || 0 };
  };
  function run(kind, token, build) {
    const cv = globalThis.canvas, P = pixi();
    if (!P || !cv?.ready || !cv.interface || !cv.app?.ticker) return false;
    // A second press restarts the beat on that token instead of stacking.
    const key = `${kind}:${token.id}`;
    for (const old of [...live]) if (old.key === key) finish(old);
    if (live.size >= M.OMEN_MAX_LIVE) return false;
    const budget = M.omenBudget(live.size);
    const many = (n) => Math.max(1, Math.round(n * budget));
    const dur = M.OMEN[kind].dur;
    const under = new P.Container(), over = new P.Container();
    for (const c of [under, over]) { c.eventMode = "none"; c.name = "the-marshal-omen"; }
    const floor = typeof cv.primary?.addChild === "function" ? cv.primary : cv.interface;
    // Above tiles and drawings, below tokens, at the creature's own height: or at the height of a lower
    // token the ink would reach, so it never lies over a creature standing under a flying one.
    under.sortLayer = 690; under.sort = 0;
    const heightOf = (t) => Number(t.document?.elevation) || 0;
    const floorAt = () => {
      const own = heightOf(token), c = token.center, reach = (M.OMEN[kind].reach ?? 0) * (Math.max(token.w, token.h) / 2), lower = [];
      for (const t of cv.tokens?.placeables ?? []) {
        if (t === token || t.destroyed || heightOf(t) >= own) continue;
        const tc = t.center;
        if (Math.hypot(tc.x - c.x, tc.y - c.y) <= reach + Math.max(t.w, t.h) / 2) lower.push(heightOf(t));
      }
      return M.omenFloor(own, lower);
    };
    let stoodAt = heightOf(token);
    under.elevation = floorAt();
    const entry = { key, roots: [under, over], tick: null, restore: null };
    const place = () => {
      // The middle of the token as drawn (token.center is the document's place, which a gliding token has not
      // reached yet), so the ink rides along instead of waiting at the destination.
      const c = M.omenCenter(token);
      under.position.set(c.x, c.y); over.position.set(c.x, c.y);
      if (heightOf(token) !== stoodAt) { stoodAt = heightOf(token); under.elevation = floorAt(); floor.sortDirty = true; }
    };
    let update;
    try {
      const r = Math.max(token.w, token.h) / 2;
      const sheen = M.omenSheen(sceneLum(), Number(cv.environment?.darknessLevel ?? cv.scene?.environment?.darknessLevel ?? 0) || 0);
      update = build({ under, over, r, many, sheen, token, entry });
    } catch (err) {
      console.warn("Marshal | omen", err);
      finish(entry);
      return false;
    }
    // The interface group sorts its children by zIndex (grid 0, tokens 200, drawings 500, controls 1000):
    // with no zIndex the light would be sorted down under the token art on the next frame.
    over.zIndex = (Number(cv.tokens?.zIndex) || 200) + 1;
    floor.addChild(under); cv.interface.addChild(over);
    const start = now();
    entry.tick = () => {
      const s = (now() - start) / 1000;
      if (s >= dur || under.destroyed || over.destroyed || token.destroyed) return finish(entry);
      try {
        place();
        under.visible = over.visible = M.omenCanSee(token);
        update(s);
      } catch { finish(entry); /* a missing token mid-beat simply ends it */ }
    };
    live.add(entry);
    // The first frame is set now, so nothing is ever shown before the beat has placed itself.
    entry.tick();
    if (live.has(entry)) cv.app.ticker.add(entry.tick);
    return live.has(entry);
  }

  /** A tendril's centre line at s seconds: points out from the token's edge, wandering a little. */
  function tendril(i, n, r, s) {
    const grow = M.omenTendrilAt(s, i);
    if (grow <= 0) return null;
    const ang = (i / n) * TAU + 0.3 + (rnd(i + 11) - 0.5) * 0.25;
    const len = r * (1.25 + rnd(i) * 1.45) * grow;
    const cos = Math.cos(ang), sin = Math.sin(ang), pts = [];
    for (let k = 0; k <= 9; k++) {
      const f = k / 9, d = r * 0.9 + len * f;
      const o = (Math.sin(k * 0.9 + i * 2.1) * 0.16 + Math.sin(s * 2.6 + i + k * 0.7) * 0.04) * r * Math.sqrt(f);
      // Thick at the root, thin along its length, with a bead of ink near the tip.
      const hw = r * (0.06 * (1 - f) + 0.014 + (f > 0.78 && f < 1 ? 0.04 * Math.sin(Math.PI * (f - 0.78) / 0.22) : 0));
      pts.push({ x: cos * d - sin * o, y: sin * d + cos * o, nx: -sin * hw, ny: cos * hw });
    }
    return pts;
  }
  const trace = (g, pts) => { g.moveTo(pts[0].x, pts[0].y); for (let k = 1; k < pts.length; k++) g.lineTo(pts[k].x, pts[k].y); };

  const DRAW = {
    /** A legendary action is coming: the pool creeps out with its tendrils (build-up), a red pulse (impact), the ink draws back (settle). */
    omen({ under, over, r, many, sheen }) {
      const P = pixi();
      const halo = blot("rim", WET, r); under.addChild(halo);
      const pool = blot("pool", INK, r); under.addChild(pool);
      const lobes = Array.from({ length: many(5) }, (_, i) => {
        const b = blot("pool", INK, r * (0.7 + rnd(i + 21) * 0.35)); under.addChild(b);
        return { b, a: (i / 5) * TAU + 1.1 + rnd(i + 27) * 0.5, d: 0.75 + rnd(i + 33) * 0.6 };
      });
      const ink = new P.Graphics(); under.addChild(ink);
      const n = Math.max(5, many(9));
      const glow = blot("soft", RED, r * 2.3, true); over.addChild(glow);
      const ring = new P.Graphics(); ring.blendMode = P.BLEND_MODES.ADD; over.addChild(ring);
      return (s) => {
        const a = M.omenPoolAt(s);
        size(pool, r * a.pool); pool.alpha = 0.8 * a.ink;
        size(halo, r * a.pool * 1.04); halo.alpha = sheen * 0.5 * a.ink;
        const creep = ease(seg(s, 0, M.OMEN_PULSE_AT));
        for (const l of lobes) { l.b.position.set(Math.cos(l.a) * r * l.d * creep * 1.5, Math.sin(l.a) * r * l.d * creep * 1.5); l.b.alpha = 0.5 * a.ink * creep; }
        ink.clear();
        const veins = bell(seg(s, M.OMEN_PULSE_AT - 0.05, M.OMEN_PULSE_AT + 0.45));
        for (let i = 0; i < n; i++) {
          const pts = tendril(i, n, r, s);
          if (!pts) continue;
          // One filled ribbon a tendril, so the ink is the same darkness along its length.
          ink.lineStyle({ width: 0 });
          ink.beginFill(INK, 0.92 * a.ink);
          ink.moveTo(pts[0].x + pts[0].nx, pts[0].y + pts[0].ny);
          for (let k = 1; k < pts.length; k++) ink.lineTo(pts[k].x + pts[k].nx, pts[k].y + pts[k].ny);
          for (let k = pts.length - 1; k >= 0; k--) ink.lineTo(pts[k].x - pts[k].nx, pts[k].y - pts[k].ny);
          ink.closePath(); ink.endFill();
          // A wet line along it, so the ink reads on a dark map; red runs down it as the pulse fires.
          ink.lineStyle({ width: Math.max(1, r * 0.022), color: WET, alpha: sheen * 0.7 * a.ink, cap: "round", join: "round" }); trace(ink, pts);
          if (veins > 0) { ink.lineStyle({ width: Math.max(1, r * 0.04), color: RED, alpha: 0.85 * veins, cap: "round", join: "round" }); trace(ink, pts); }
        }
        // The red: it gathers under the creature, then one pulse rolls out over the pool.
        const after = s - M.OMEN_PULSE_AT;
        glow.alpha = after < 0 ? 0.16 * a.glow : (0.16 * (1 - seg(after, 0, 0.2)) + 0.62 * Math.exp(-after * 6)) * (1 - seg(s, 1.5, M.OMEN.omen.dur));
        ring.clear();
        if (a.pulse > 0) {
          const R = r * a.pulseR;
          ring.lineStyle({ width: r * 0.34 * a.pulse + 1, color: RED, alpha: 0.22 * a.pulse }); ring.drawCircle(0, 0, R);
          ring.lineStyle({ width: Math.max(1.5, r * 0.1 * (0.4 + 0.6 * a.pulse)), color: M.omenMix(RED, HOT, 0.35), alpha: 0.95 * a.pulse }); ring.drawCircle(0, 0, R);
          ring.lineStyle({ width: Math.max(1.5, r * 0.07), color: RED, alpha: 0.85 * Math.exp(-after * 5) }); ring.drawCircle(0, 0, r * 1.03);
        }
      };
    },

    /** Legendary Resistance: the shell draws round (build-up), cracks in red with a rim flash (impact), the cracks close and the shell thins away (settle). */
    resist({ over, r, many, sheen }) {
      const P = pixi();
      const veil = blot("pool", INK, r * 1.42); over.addChild(veil);
      const shell = new P.Graphics(); over.addChild(shell);
      const glow = blot("soft", RED, r * 2.2, true); over.addChild(glow);
      const red = new P.Graphics(); red.blendMode = P.BLEND_MODES.ADD; over.addChild(red);
      const cracks = Array.from({ length: 5 }, (_, i) => ({ a: -2.6 + i * 0.5 + (rnd(i + 31) - 0.5) * 0.2, kink: (rnd(i + 47) - 0.5) * 0.34, len: 0.85 + rnd(i + 53) * 0.3 }));
      const motes = Array.from({ length: many(8) }, (_, i) => ({ a: cracks[i % cracks.length].a + (rnd(i + 71) - 0.5) * 0.5, v: r * (2.2 + rnd(i + 83) * 2.4), life: 0.35 + rnd(i + 97) * 0.3 }));
      const at = (a, d) => ({ x: Math.cos(a) * d, y: Math.sin(a) * d });
      const sweep = (g, R, half) => {
        if (half >= Math.PI) { g.drawCircle(0, 0, R); return; }
        const from = Math.PI / 2 - half, p = at(from, R);
        g.moveTo(p.x, p.y); g.arc(0, 0, R, from, Math.PI / 2 + half);
      };
      return (s) => {
        const k = M.omenShellAt(s);
        const after = s - M.OMEN_CRACK_AT;
        // The shell gives a little as it cracks, then closes back.
        const R = r * (1.31 + 0.07 * bell(seg(s, M.OMEN_CRACK_AT, 0.95)));
        veil.alpha = 0.3 * k.ink * k.form;
        shell.clear();
        if (k.ink > 0 && k.form > 0) {
          const half = Math.PI * k.form;
          shell.lineStyle({ width: r * 0.17, color: INK, alpha: 0.92 * k.ink, cap: "round" }); sweep(shell, R, half);
          shell.lineStyle({ width: Math.max(1, r * 0.045), color: INK, alpha: 0.7 * k.ink, cap: "round" }); sweep(shell, R + r * 0.15, half * 0.86);
          // A pale wet edge, stronger on a dark map, and a glint on the shoulder.
          shell.lineStyle({ width: Math.max(1, r * 0.025), color: WET, alpha: sheen * 0.75 * k.ink, cap: "round" }); sweep(shell, R + r * 0.1, half);
          shell.lineStyle({ width: Math.max(1, r * 0.03), color: WET, alpha: sheen * 0.8 * k.ink * k.form, cap: "round" });
          const p = at(-2.5, R - r * 0.04); shell.moveTo(p.x, p.y); shell.arc(0, 0, R - r * 0.04, -2.5, -1.1);
        }
        glow.alpha = after < 0 ? 0 : 0.55 * Math.exp(-after * 7);
        red.clear();
        if (after < 0) return;
        if (k.crack > 0 && k.red > 0) {
          for (const c of cracks) {
            const L = c.len * k.crack;
            const pts = [at(c.a, r * 1.02), at(c.a + c.kink, r * (1.02 + 0.3 * L)), at(c.a - c.kink * 0.6, r * (1.02 + 0.62 * L))];
            for (const [w, color, alpha] of [[r * 0.2, RED, 0.2], [r * 0.09, RED, 0.5], [Math.max(1.2, r * 0.04), M.omenMix(RED, HOT, 0.6), 1]]) {
              red.lineStyle({ width: w, color, alpha: alpha * k.red, cap: "round", join: "round" }); trace(red, pts);
            }
          }
        }
        if (k.rim > 0) {
          red.lineStyle({ width: r * 0.3 * k.rim + 1, color: RED, alpha: 0.2 * k.rim }); red.drawCircle(0, 0, R);
          red.lineStyle({ width: Math.max(1.5, r * 0.07), color: M.omenMix(RED, HOT, 0.3), alpha: 0.9 * k.rim }); red.drawCircle(0, 0, R + r * 0.02);
        }
        // A few red flecks thrown from the cracks.
        for (const m of motes) {
          if (after >= m.life) continue;
          const heat = 1 - after / m.life, d = (q) => r * 1.3 + (m.v * (1 - Math.exp(-5 * q))) / 5;
          const p0 = at(m.a, d(Math.max(0, after - 0.04))), p1 = at(m.a, d(after));
          red.lineStyle({ width: Math.max(1, r * 0.04 * (0.5 + heat)), color: M.omenMix(RED, HOT, heat * 0.7), alpha: Math.min(1, heat * 1.5), cap: "round" });
          red.moveTo(p0.x, p0.y); red.lineTo(p1.x, p1.y);
        }
      };
    },

    /**
     * A token stepping out of a wave: the puddle opens (build-up), an ink figure rises out of it and runs
     * off the creature (impact), the puddle closes (settle). The token itself is faded in under the ink,
     * and is always given back whole when the beat ends, however it ends.
     */
    wave({ under, over, r, many, sheen, token, entry }) {
      const P = pixi();
      const shade = blot("soft", INK, r * 1.9); shade.y = r * 0.5; under.addChild(shade);
      const puddle = new P.Graphics(); under.addChild(puddle);
      const figure = new P.Graphics(); over.addChild(figure);
      figure.beginFill(INK, 1); figure.drawCircle(0, 0, r * 0.98); figure.endFill();
      figure.lineStyle({ width: Math.max(1, r * 0.04), color: WET, alpha: sheen * 0.8, cap: "round" });
      figure.moveTo(Math.cos(-2.5) * r * 0.8, Math.sin(-2.5) * r * 0.8); figure.arc(0, 0, r * 0.8, -2.5, -1.3);
      // An uneven edge: a few blots of different sizes sitting on the rim.
      const lobes = Array.from({ length: Math.max(3, many(6)) }, (_, i) => ({ a: (i / 6) * TAU + 0.4 + rnd(i + 61) * 0.7, d: 0.62 + rnd(i + 67) * 0.3, z: 0.3 + rnd(i + 73) * 0.24 }));
      const cy = r * 0.55, rx = r * 1.5, ry = r * 0.8;
      const fade = (k) => {
        if (token.destroyed) return;
        let base = 1;
        try { base = Number(token._getTargetAlpha?.() ?? 1) || 1; } catch { base = 1; }
        token.alpha = base * k;
        if (token.mesh && !token.mesh.destroyed) token.mesh.alpha = base * (Number(token.document?.alpha ?? 1)) * k;
      };
      entry.restore = () => { if (token.destroyed) return; fade(1); token.renderFlags?.set?.({ refreshState: true }); };
      return (s) => {
        const k = M.omenRiseAt(s);
        shade.alpha = 0.55 * k.puddle; shade.width = rx * 2.5 * Math.max(0.01, k.puddle); shade.height = ry * 2.5 * Math.max(0.01, k.puddle);
        puddle.clear();
        if (k.puddle > 0) {
          puddle.lineStyle({ width: 0 });
          puddle.beginFill(INK, 0.94);
          puddle.drawEllipse(0, cy, rx * k.puddle, ry * k.puddle);
          for (const l of lobes) puddle.drawEllipse(Math.cos(l.a) * rx * l.d * k.puddle, cy + Math.sin(l.a) * ry * l.d * k.puddle, rx * l.z * k.puddle, ry * l.z * k.puddle);
          puddle.endFill();
          // A pale wet edge, stronger on a dark map, and a ripple as the figure breaks the surface.
          puddle.lineStyle({ width: Math.max(1, r * 0.025), color: WET, alpha: sheen * 0.45 }); puddle.drawEllipse(0, cy, rx * 0.9 * k.puddle, ry * 0.86 * k.puddle);
          const rip = seg(s, 0.3, 0.85);
          if (rip > 0 && rip < 1) { puddle.lineStyle({ width: Math.max(1, r * 0.03), color: WET, alpha: sheen * (1 - rip) }); puddle.drawEllipse(0, cy, rx * (0.35 + 0.6 * rip) * k.puddle, ry * (0.35 + 0.6 * rip) * k.puddle); }
        }
        figure.visible = k.figure > 0;
        figure.alpha = 0.95 * k.figure;
        figure.scale.set(1, 0.2 + 0.8 * k.rise);
        figure.y = r * 0.8 * (1 - k.rise);
        fade(k.token);
      };
    }
  };

  // ---------------------------------------------------------------- looks (0.19.0)
  // The owner's pick from the review page (docs/aplus-motion, 2026-12-05): 1B Burning sigil for the Raiders world. Strahd
  // and Vecna looks come later from a new design round, so the look is picked per campaign: the "Omen look" world setting,
  // By campaign (the default) or a named look. By campaign gives Burning sigil in the Raiders world, The swarm in Strahd's,
  // Rings and rift in Vecna's, and the omen ink above in any other. The campaign is read the way the kit's other modules read it (Ancestral Weapons 1.21.0,
  // Table Dock's banner): Lorekeeper's shared theme, else its campaign pack or the pack's tone, else the campaign modules
  // that are on, else the world's name.
  /** The named looks, by the setting's values. "ink" is the omen ink above (Marshal's look since 0.6.0). */
  M.OMEN_LOOKS = Object.freeze(["auto", "sigil", "swarm", "rift", "ink"]);
  /** Each campaign's look under By campaign (the owner's picks: 1B, 3A, 4C). */
  M.OMEN_BY_CAMPAIGN = Object.freeze({ raiders: "sigil", strahd: "swarm", vecna: "rift" });
  /**
   * The campaign this world plays, from what the kit tells us. Pure.
   * theme: Lorekeeper's api.theme() (norse, gothic, lich, scholar); pack / tone: its campaign pack's id and tone;
   * modules: ids of the active modules; names: the world's id and title. Returns "raiders", "strahd", "vecna" or null.
   */
  M.campaignOf = ({ theme = null, pack = null, tone = null, modules = [], names = [] } = {}) => {
    const byTheme = { norse: "raiders", gothic: "strahd", lich: "vecna" };
    if (byTheme[theme]) return byTheme[theme];
    if (["raiders", "strahd", "vecna"].includes(pack)) return pack;
    if (byTheme[tone]) return byTheme[tone];
    const on = new Set(modules ?? []);
    if (on.has("rotss-suite") || on.has("raiders-campaign-journals")) return "raiders";
    if (on.has("consecration-forge") || on.has("relics-of-barovia")) return "strahd";
    const name = (names ?? []).map((n) => String(n ?? "")).join(" ");
    if (/raiders|serpent sea/i.test(name)) return "raiders";
    if (/strahd|barovia|ravenloft/i.test(name)) return "strahd";
    if (/vecna/i.test(name)) return "vecna";
    return null;
  };
  /** The look a setting value and a campaign give. Pure. */
  M.omenLookFor = (choice = "auto", campaign = null) => (choice !== "auto" && M.OMEN_LOOKS.includes(choice) ? choice : M.OMEN_BY_CAMPAIGN[campaign] ?? "ink");
  /** The campaign this world plays now. */
  M.campaignNow = () => {
    let theme = null, pack = null, tone = null;
    const lk = globalThis.game?.modules?.get?.("the-lorekeeper");
    if (lk?.active) {
      try { theme = lk.api?.theme?.() ?? null; } catch { theme = null; }
      try { const p = lk.api?.packById?.(lk.api?.campaignNow?.()); pack = p?.id ?? null; tone = p?.tone ?? null; } catch { /* no pack */ }
    }
    let modules = [];
    try { modules = [...(globalThis.game?.modules ?? [])].filter((m) => m?.active).map((m) => m.id); } catch { modules = []; }
    return M.campaignOf({ theme, pack, tone, modules, names: [globalThis.game?.world?.id, globalThis.game?.world?.title] });
  };
  /** The look this world draws now. */
  M.omenLook = () => M.omenLookFor(M.setting("omenLook") ?? "auto", M.campaignNow());

  // The live engine for the drawn looks (scripts/fx/live, a copy of Table Dock 0.16.0's), loaded on the first omen.
  const ENGINE_URL = (() => { try { return new URL("./fx/live/engine.js", globalThis.document.currentScript.src).href; } catch { return "/modules/the-marshal/scripts/fx/live/engine.js"; } })();
  let engine = null, engineDown = false;
  M.fxEngine = () => (engine ??= import(ENGINE_URL).catch((err) => { engineDown = true; engine = null; console.warn("Marshal | omen looks unavailable, drawing the omen ink", err); throw err; }));
  /** Whether this screen can draw the live looks: a real canvas in a browser, and the engine has not failed to load. */
  M.fxLiveOk = () => !engineDown && !M.fxNoLive && typeof globalThis.document?.createElement === "function" && !!globalThis.canvas?.ready && !!globalThis.canvas?.app?.renderer && typeof globalThis.PIXI?.RenderTexture?.create === "function";
  /** How far a drawn look reaches over the floor, in token radii (for the height the floor part lies at). */
  const LIVE_REACH = 3.2;
  /** The height the floor part lies at: the creature's own, or a lower token's within reach. */
  const floorFor = (token, reach) => {
    const heightOf = (t) => Number(t.document?.elevation) || 0, own = heightOf(token), c = token.center, R = reach * (Math.max(token.w, token.h) / 2), lower = [];
    for (const t of globalThis.canvas?.tokens?.placeables ?? []) {
      if (t === token || t.destroyed || heightOf(t) >= own) continue;
      const tc = t.center; if (Math.hypot(tc.x - c.x, tc.y - c.y) <= R + Math.max(t.w, t.h) / 2) lower.push(heightOf(t));
    }
    return M.omenFloor(own, lower);
  };
  /** Plays a beat in a drawn look; if the engine cannot load, the ink plays instead. Never waited on. */
  const runLive = (kind, tok, look) => {
    const isGM = !!game.user?.isGM;
    M.fxEngine().then((E) => E.drawBeat(kind, tok, { look, canSee: (t) => M.omenCanSee(t, isGM), elevation: floorFor(tok, LIVE_REACH), max: M.OMEN_MAX_LIVE - live.size }))
      .catch((err) => { if (engineDown) run(kind, tok, DRAW[kind]); else console.warn("Marshal | omen", err); });
    return true;
  };
  const clearAll = M.omenClear;
  /** Clear every beat, the drawn looks too (on canvasTearDown, and after a test). */
  M.omenClear = () => { clearAll(); try { engine?.then?.((E) => E.stopAll()).catch(() => {}); } catch { /* none loaded */ } };

  // ---------------------------------------------------------------- playing
  /**
   * Play a beat on this screen only. { kind, scene, token }: the token's id on that scene.
   * Nothing is drawn with motion off, on another scene, or on a token this screen cannot see.
   * @returns {boolean} whether it started
   */
  M.omenLocal = ({ kind, scene = null, token = null } = {}) => {
    try {
      if (!M.OMEN[kind] || !DRAW[kind] || M.calm()) return false;
      const cv = globalThis.canvas;
      if (!cv?.ready || (scene && cv.scene?.id !== scene)) return false;
      const tok = token ? cv.tokens?.get?.(token) : null;
      if (!tok || tok.destroyed) return false;
      const isGM = !!game.user?.isGM;
      if (tok.document?.hidden && !isGM) return false;
      // A token stepping out comes into sight a frame after its update, so the wave waits for it tick by tick.
      if (kind !== "wave" && !M.omenCanSee(tok, isGM)) return false;
      // 0.19.0: the world's omen look; the ink when that is the look, or when this screen cannot draw the others.
      const look = M.omenLook();
      if (look !== "ink" && M.fxLiveOk()) return runLive(kind, tok, look);
      return run(kind, tok, DRAW[kind]);
    } catch (err) { console.warn("Marshal | omen", err); return false; }
  };

  /**
   * Play a beat for the table: here at once, and on every other screen showing that scene. Never waited on.
   * `on` is a token or its document. The other screens are not told about a hidden token, nor about the
   * omen while the Gamemaster's rolls are private (`rollMode` overrides the roll mode read from the settings).
   */
  M.omen = (kind, on, { table = true, rollMode = null } = {}) => {
    try {
      if (!M.OMEN[kind]) return false;
      const doc = on?.document ?? on;
      if (!doc?.id) return false;
      const data = { kind, scene: doc.parent?.id ?? null, token: doc.id };
      const played = M.omenLocal(data);
      if (table) {
        let mode = rollMode;
        if (!mode) mode = M.chatMode();
        if (M.omenPublic(kind, { hidden: !!doc.hidden, rollMode: mode })) game.socket?.emit?.(M.SOCKET, { type: "omen", ...data });
      }
      return played;
    } catch (err) { console.warn("Marshal | omen", err); return false; }
  };

  /** The token a beat belongs on: by uuid, else the combatant's, else the actor's own or its first on this scene. */
  M.omenTokenOf = ({ tokenUuid = "", combatant = "", actor = null } = {}) => {
    try {
      const byUuid = tokenUuid ? globalThis.fromUuidSync?.(tokenUuid) : null;
      if (byUuid) return byUuid;
      // 0.18.0: the viewed fight first, then any other (two fights on two scenes).
      const c = combatant ? [ui.combat?.viewed ?? game.combat, ...(game.combats ?? [])].map((f) => f?.combatants?.get?.(combatant)).find(Boolean) ?? null : null;
      return c?.token ?? actor?.token ?? actor?.getActiveTokens?.()?.[0]?.document ?? null;
    } catch { return null; }
  };
  /** Play a beat from what the caller has to hand (a combatant id, an actor, a token uuid). Never throws, never waited on. */
  M.omenFor = (kind, from) => {
    try { const doc = M.omenTokenOf(from); return doc ? M.omen(kind, doc) : false; } catch { return false; }
  };

  /** updateToken, on every screen: a held-back token stepping out rises from its puddle, at the moment it is revealed. */
  M.omenOnTokenUpdate = (doc, change) => {
    if (!M.omenWaveReveal(change)) return false;
    return M.omenLocal({ kind: "wave", scene: doc?.parent?.id ?? null, token: doc?.id });
  };

  /**
   * Replay a beat on demand, changing nothing in the game. Gamemaster only.
   *   game.modules.get("the-marshal").api.motion.demo("omen" | "resist" | "wave", token, { table: true })
   * `token` is a token or its document; left out, the first selected token. With `table: true` the players'
   * screens play it too (never for a hidden token). Says what happened: "played", or why not.
   */
  M.omenDemo = (name, token = null, { table = false } = {}) => {
    if (!game.user?.isGM) return "gm-only";
    if (!M.OMEN[name]) return "unknown-name";
    const tok = token?.object ?? token ?? globalThis.canvas?.tokens?.controlled?.[0] ?? null;
    const doc = tok?.document ?? null;
    if (!doc?.id) return "no-token";
    if (M.calm()) return "motion-off";
    const played = table ? M.omen(name, doc, { rollMode: "publicroll" }) : M.omenLocal({ kind: name, scene: doc.parent?.id ?? null, token: doc.id });
    return played ? "played" : "skipped";
  };
})();
