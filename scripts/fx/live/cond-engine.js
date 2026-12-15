// Marshal condition looks (0.25.0): the owner's fifteen picks from docs/hero-fx/conditions.html (fx-conditions.js, bundled
// as cond-moments.js) played on the real canvas for as long as a token has the condition. Each look runs one clock in
// three beats: Land as the status arrives (0 to 2.4 s), Hold for as long as it stays, Release as it goes (1.9 s). The
// hold is the page's own hold carried on: the clock keeps running and the release is set only when the status goes
// (cond-moments.js moves R0, RP and DUR per look), so nothing jumps back as a loop would.
//
// The looks write to the token only what the owner allows: where it sits (a small offset), an even scale, its fade and its
// colour (the page's colour matrix). Every look on a token adds its part to one writer per token (Comp), which notices
// when Foundry moves or redraws the token and builds on that, and puts the token back exactly as Foundry has it when the
// last look ends. Nothing is written to any document; this file draws for this screen only.
import { MOD } from "./lib.js";
import { REVIEW_GRID, reviewRadius } from "./frame.js";
import { LiveStage, meshOf, centreOf, pt } from "./live-stage.js";

/** The beats, in seconds (the page's PK, H0 and DUR - R0). */
export const PEAK = 0.8, LAND = 2.4, RELEASE = 1.9;
/** A release that is not set yet lies this far off (the page's R0 moves here while the status stays). */
export const FAR = 1e6;
/** A look that steps back for a more serious one fades out over this long. */
export const FADE = 0.4;
/** Holds animate at most this often (ms), and their glow is redrawn every few of those frames. */
export const HOLD_MS = 1000 / 30, GLOW_EVERY = 3;
/** How many holds animate at once on this screen; the rest stand still. */
export const CAP = 12;
/** How far (squares) a grappler, a feared or a charming creature may stand and still be pointed at. */
export const REACH = { grappled: 3, frightened: 12, charmed: 12 };

/** Where the page stands its tokens (review units): the one with the condition, and the one it points at. */
export const HOMES = Object.freeze({ T: { x: 480, y: 300 }, Tg: { x: 610, y: 300 }, G: { x: 330, y: 300 }, Tf: { x: 390, y: 330 }, F: { x: 700, y: 214 } });
/** The token with the condition, by the page's name for it. Pure. */
export const mainKey = (cond) => (cond === "grappled" ? "Tg" : cond === "frightened" || cond === "charmed" ? "Tf" : "T");
/** The page's name for the token a look points at, or null. Pure. */
export const sourceKey = (cond) => (cond === "grappled" ? "G" : cond === "frightened" || cond === "charmed" ? "F" : null);
/** A look grows with a Large or bigger creature (never smaller than the page's, at most three times). Pure. */
export const lookScale = (width, grid) => Math.min(3, Math.max(1, (Number(width) || grid) / (Number(grid) || 100)));

/**
 * Where the look's pointing parts aim, in review units. hero, src: canvas points (src null when nobody is pointed at);
 * k: canvas units per review unit. Grappled lays the page's row (grappler left, target right) along the line from the
 * grappler to the target: `angle` turns the stage. Frightened and charmed keep the page's hero spot and put what it fears
 * where it really stands. `bound`: a real token stands at the source spot. Pure.
 */
export function aimFor(cond, hero, src, k, grid = 100) {
  const reach = (REACH[cond] ?? 0) * grid;
  const d = src ? Math.hypot(src.x - hero.x, src.y - hero.y) : 0;
  const near = !!src && d > 1 && d <= reach;
  if (cond === "grappled") {
    const TP = HOMES.Tg;
    if (!near) return { GP: { ...HOMES.G }, TP: { ...TP }, angle: 0, bound: false };
    return { GP: { x: TP.x - d / k, y: TP.y }, TP: { ...TP }, angle: Math.atan2(hero.y - src.y, hero.x - src.x), bound: true };
  }
  if (cond === "frightened" || cond === "charmed") {
    const FT = { ...HOMES.Tf };
    if (!src || d <= 1) return { FT, FF: { ...HOMES.F }, angle: 0, bound: false };
    // Beyond reach the look still points the right way, from the page's own distance, with nobody standing there.
    const u = { x: (src.x - hero.x) / d, y: (src.y - hero.y) / d }, gap = near ? d / k : Math.hypot(HOMES.F.x - FT.x, HOMES.F.y - FT.y);
    return { FT, FF: { x: FT.x + u.x * gap, y: FT.y + u.y * gap }, angle: 0, bound: near };
  }
  return { angle: 0, bound: false };
}

/**
 * Which holds animate: the most serious first (rank, then the oldest), at most `cap`; the rest stand still. Pure.
 * holds: [{ rank, order }]. Returns a Set of the holds that animate.
 */
export function animated(holds, cap = CAP) {
  return new Set([...holds].sort((a, b) => a.rank - b.rank || a.order - b.order).slice(0, Math.max(0, cap)));
}

/** The time a released look ends at: its release starts now, or at the end of its land if that is still playing. Pure. */
export const releaseAt = (s) => Math.max(s, LAND);

/* ---------------------------------------------------------------- the writer, one per token */

const comps = new Map();
/** The token's writer: what Foundry has (base), what the looks add (parts), what was last written (wrote). */
class Comp {
  constructor(token) { this.token = token; this.parts = new Map(); this.base = null; this.wrote = null; this.filter = null; this.arr = null; }
  /** Builds on whatever Foundry set since the last write. */
  sync() {
    const m = meshOf(this.token);
    if (!m) return null;
    if (!this.base) { this.base = { x: m.position.x, y: m.position.y, sx: m.scale.x, sy: m.scale.y, a: m.alpha, f: m.filters }; return m; }
    const W = this.wrote, b = this.base;
    if (!W) return m;
    if (m.position.x !== W.x || m.position.y !== W.y) { b.x = m.position.x; b.y = m.position.y; }
    if (m.scale.x !== W.sx || m.scale.y !== W.sy) { b.sx = m.scale.x; b.sy = m.scale.y; }
    if (m.alpha !== W.a) b.a = m.alpha;
    if (m.filters !== W.f) { b.f = m.filters; this.arr = null; }
    // Foundry pushes a filter of its own into the token's list (invisibility does): it is Foundry's, kept when the look ends.
    else if (this.arr && m.filters === this.arr) {
      const extra = this.arr.filter((f) => f !== this.filter && !(b.f ?? []).includes(f));
      if (extra.length) { b.f = [...(b.f ?? []), ...extra]; this.arr = null; }
    }
    return m;
  }
  /** Where Foundry has the token (the looks lay their stage there, not where a tremble put it). */
  centre() { const m = this.sync(); return m && this.base ? { x: this.base.x, y: this.base.y } : centreOf(this.token); }
  apply() {
    const m = this.sync(), b = this.base;
    if (!m || !b) return;
    let dx = 0, dy = 0, k = 1, a = 1, cm = null, best = Infinity;
    for (const p of this.parts.values()) {
      dx += p.dx; dy += p.dy; k *= p.k; a *= p.a;
      if (p.cm && p.rank < best) { best = p.rank; cm = p.cm; }
    }
    m.position.set(b.x + dx, b.y + dy);
    m.scale.set(b.sx * k, b.sy * k);
    m.alpha = b.a * a;
    let f = b.f ?? null;
    if (cm && globalThis.PIXI?.ColorMatrixFilter) {
      this.filter ??= new PIXI.ColorMatrixFilter();
      this.filter.matrix = cm;
      this.arr ??= [...(b.f ?? []), this.filter];
      f = this.arr;
    }
    if (m.filters !== f) m.filters = f;
    this.wrote = { x: m.position.x, y: m.position.y, sx: m.scale.x, sy: m.scale.y, a: m.alpha, f: m.filters };
  }
  /** Puts the token back as Foundry has it. */
  restore() {
    const m = this.sync(), b = this.base;
    if (m && b) {
      m.position.set(b.x, b.y); m.scale.set(b.sx, b.sy); m.alpha = b.a;
      if (m.filters !== (b.f ?? null)) m.filters = b.f ?? null;
    }
    try { this.filter?.destroy?.(); } catch { /* gone */ }
    this.filter = null; this.arr = null; this.base = null; this.wrote = null;
    try { this.token?.renderFlags?.set?.({ refreshState: true, refreshMesh: true }); } catch { /* older core, or gone */ }
  }
}
const compOf = (token) => { let c = comps.get(token.id); if (!c || c.token !== token) { c?.restore(); c = new Comp(token); comps.set(token.id, c); } return c; };
function dropPart(token, look) {
  const c = comps.get(token?.id);
  if (!c) return;
  c.parts.delete(look);
  if (!c.parts.size) { c.restore(); comps.delete(token.id); } else c.apply();
}
/** How many tokens the looks write to now (the leak check reads it). */
export const writing = () => comps.size;

/* ---------------------------------------------------------------- the tokens as a look sees them */

/** The token with the condition: the look's writes collect here, and the engine hands them to the token's writer. */
class MainRef {
  constructor(token, home, r, k, comp) {
    this.token = token; this.k = k;
    this.home = { x: home.x, y: home.y, r };
    this.position = pt(home.x, home.y); this.scale = pt(r / 118, r / 118);
    this.rotation = 0; this.alpha = 1; this.visible = true; this.tint = 0xffffff; this.filters = null;
    const m = meshOf(token);
    this.texture = m?.texture ?? globalThis.PIXI?.Texture?.EMPTY ?? null;
    const tw = Number(this.texture?.width) || 0, mw = comp?.base ? tw * Math.abs(comp.base.sx) : Number(m?.width) || Number(token?.w) || 0;
    this.fit = tw && mw ? (mw / (tw * k)) / (r / 118) : 1;
  }
  get x() { return this.position.x; } set x(v) { this.position.x = v; }
  get y() { return this.position.y; } set y(v) { this.position.y = v; }
  apply() { /* the engine collects the writes (part) */ }
  restore() { /* the token's writer puts it back */ }
  /** The look's writes as canvas changes: an offset (turned with the stage), an even scale, a fade and a colour. */
  part(angle, rank) {
    const n = this.home.r / 118, ox = (this.position.x - this.home.x) * this.k, oy = (this.position.y - this.home.y) * this.k;
    const c = Math.cos(angle), s = Math.sin(angle);
    return { dx: c * ox - s * oy, dy: s * ox + c * oy, k: (Number(this.scale.x) || n) / n, a: this.visible === false ? 0 : Math.max(0, Math.min(1, Number(this.alpha) || 0)),
      cm: this.filters?.[0]?.matrix ?? null, rank };
  }
}

/** The token a look points at: read only, never written. With nobody there it stands far off the map. */
class SourceRef {
  constructor(home, r) {
    // The look may write where it stands (the page sways its grappler); those writes go nowhere: it stays where it is.
    const fixed = (x, y) => ({ x, y, set() { return this; }, copyFrom() { return this; } });
    this.home = { x: home.x, y: home.y, r }; this.at = fixed(home.x, home.y); this.away = fixed(FAR, FAR);
    this.scale = pt(r / 118, r / 118); this.rotation = 0; this.alpha = 1; this.visible = true; this.tint = 0xffffff; this.filters = null;
    this.bound = null; this.texture = globalThis.PIXI?.Texture?.EMPTY ?? null; this.fit = 1;
  }
  /** Stand in for this token (or nobody), at r review units. */
  bind(token, k) {
    this.bound = token ?? null;
    const m = meshOf(token);
    if (m && this.texture === globalThis.PIXI?.Texture?.EMPTY) {
      this.texture = m.texture;
      const tw = Number(m.texture?.width) || 0, mw = Number(m.width) || Number(token.w) || 0, r = reviewRadius(token.w, k);
      this.home.r = r; this.scale.set(r / 118, r / 118);
      this.fit = tw && mw ? (mw / (tw * k)) / (r / 118) : 1;
    }
  }
  /** Where it really stands, in review units. */
  place(p) { if (p) { this.at.x = p.x; this.at.y = p.y; } }
  get token() { return this.bound; }
  get position() { return this.bound ? this.at : this.away; }
  get x() { return this.position.x; } set x(v) { /* read only */ }
  get y() { return this.position.y; } set y(v) { /* read only */ }
  apply() {} restore() {}
}

/** The page's stage over the canvas, laid on the token and (grappled) turned along the line from the grappler. */
class CondStage extends LiveStage {
  constructor(B, opts) {
    super(B, opts);
    this.ambient = { tint: 0, alpha: 0 };
    // Copies of a token's picture (rims): kept upright with the real token when the stage turns.
    this.pictures = [];
    const wrap = this.sprite;
    this.sprite = (t, layer, o = {}) => { const s = wrap(t, layer, o); if (this.isTokenPicture(t)) this.pictures.push(s); return s; };
  }
  place(c, home, k, angle) {
    for (const box of [this.back, this.front]) { box.pivot.set(home.x, home.y); box.position.set(c.x, c.y); box.scale.set(k, k); box.rotation = angle; }
    if (angle) for (const s of this.pictures) if (!s.destroyed) s.rotation = -angle;
  }
}

/* ---------------------------------------------------------------- the looks */

let bundle = null, B = null;
/** The looks, loaded once, when the first plays. */
export const loadLooks = () => (bundle ??= import("./cond-moments.js").then((m) => (B = m)));

const tokens = new Map(); // token id -> { token, looks: Map(cond -> Look), leaving: Set(Look), known: Set(cond) }
let order = 0, ticker = null, options = { canSee: () => true };

const entryOf = (token) => {
  let e = tokens.get(token.id);
  if (!e || e.token !== token) { if (e) dropToken(token.id); e = { token, looks: new Map(), leaving: new Set(), known: new Set() }; tokens.set(token.id, e); }
  return e;
};

/** Builds a look on a token. mode: "land" (it just arrived) or "hold" (it was already there). */
function start(token, cond, plan, mode) {
  const CF = B?.CondFX, dir = plan.picks?.[cond], make = CF?.D?.[cond]?.[dir];
  if (!make || !token || token.destroyed || !canvas?.ready) return null;
  const grid = canvas.grid?.size || 100, k = (grid / REVIEW_GRID) * lookScale(token.w, grid);
  const mk = mainKey(cond), sk = sourceKey(cond), home = HOMES[mk], comp = compOf(token);
  comp.sync();
  const main = new MainRef(token, home, reviewRadius(token.w, k), k, comp);
  const src = sk ? new SourceRef(HOMES[sk], 54) : null;
  const look = { token, cond, dir, camp: plan.camp, mode, s: mode === "land" ? 0 : LAND, r0: FAR, k, home, main, src, srcId: plan.sources?.[cond] ?? null,
    level: plan.level ?? 0, levelAt: mode === "land" ? PEAK : null, wantHold: true, fadeAt: null, rank: plan.rank?.(cond) ?? 99, order: ++order,
    last: -Infinity, drawn: 0, still: false, aim: null, st: null, at: null };
  const aim = aimNow(look);
  if (src) src.bind(aim.bound ? canvas.tokens?.get?.(look.srcId) : null, k);
  const st = new CondStage(B, { frame: { k, origin: { x: 0, y: 0 } }, cast: { [mk]: main, ...(src ? { [sk]: src } : {}) }, anchor: token });
  try {
    CF.SCN[cond](st);
    prime(look, aim);
    look.at = make(st, CF.PAL[plan.camp] ?? CF.PAL.raiders, CF.PAL[plan.camp] ? plan.camp : "raiders");
  } catch (err) { try { st.destroy(); } catch { /* half built */ } throw err; }
  look.st = st;
  comp.parts.set(look, { dx: 0, dy: 0, k: 1, a: 1, cm: null, rank: look.rank });
  return look;
}

/** The handles the bundle reads, set for this look before it draws. */
function prime(look, aim) {
  const C = B.Cond;
  C.release(look.r0);
  C.level = look.cond === "exhaustion" ? look.level : null;
  C.wisp = look.cond === "exhaustion" && look.levelAt != null && look.s < look.r0 ? look.s - look.levelAt : -1;
  if (aim.GP || aim.FF) C.aim(aim);
  look.src?.place(aim.GP ?? aim.FF);
}

/** Where the look points now (its source moves, comes into sight or goes). */
function aimNow(look) {
  const sk = sourceKey(look.cond);
  if (!sk) return { angle: 0, bound: false };
  const hero = comps.get(look.token.id)?.centre() ?? centreOf(look.token);
  const t = look.srcId ? canvas.tokens?.get?.(look.srcId) : null;
  const seen = t && !t.destroyed && t !== look.token && options.canSee(t);
  return aimFor(look.cond, hero, seen ? (comps.get(t.id)?.centre() ?? centreOf(t)) : null, look.k, canvas.grid?.size || 100);
}

/** Draws one frame of a look at its clock. */
function draw(look, { glow = true, shake = false } = {}) {
  const { st, token } = look;
  const comp = comps.get(token.id);
  const aim = aimNow(look);
  if (look.src) look.src.bind(aim.bound ? canvas.tokens?.get?.(look.srcId) : null, look.k);
  prime(look, aim);
  look.at(look.s);
  // No dark wash while a condition lasts (a dozen of them would darken the map); the land and release keep it.
  if (look.mode === "hold" || look.mode === "fade") st.dimV = 0;
  const c = comp?.centre() ?? centreOf(token);
  st.place(c, look.home, look.k, aim.angle);
  st.frameDone({ apply: false, glow, shake });
  const see = !!options.canSee(token);
  const fade = look.fadeAt != null ? Math.max(0, 1 - (look.s - look.fadeAt) / FADE) : 1;
  st.back.visible = st.front.visible = see && fade > 0;
  st.back.alpha = st.front.alpha = fade;
  const part = look.main.part(aim.angle, look.rank);
  if (fade < 1) { part.dx *= fade; part.dy *= fade; part.k = 1 + (part.k - 1) * fade; part.a = 1 - (1 - part.a) * fade; }
  comp?.parts.set(look, part);
  look.drawn++;
}

/** Ends a look at once: its stage down, its part off the token. */
function end(look) {
  const e = tokens.get(look.token?.id);
  if (e) { if (e.looks.get(look.cond) === look) e.looks.delete(look.cond); e.leaving.delete(look); }
  try { look.st?.destroy(); } catch (err) { console.warn(`${MOD} | condition look`, err); }
  look.st = null;
  dropPart(look.token, look);
}

/** The status went: the release plays (or, calm, the look just ends). */
function release(look, calm) {
  const e = tokens.get(look.token.id);
  if (e?.looks.get(look.cond) === look) e.looks.delete(look.cond);
  if (calm || look.fadeAt != null) return end(look);
  e?.leaving.add(look);
  look.r0 = releaseAt(look.s);
  look.mode = "release";
}

/** One tick for every look on this screen. */
function tick() {
  const ms = Math.min(250, Number(canvas?.app?.ticker?.elapsedMS) || 16), dt = ms / 1000, now = performance.now();
  const dbg = globalThis.CONFIG?.debug ?? {}, speed = Number(dbg.marshalCondSpeed) || 1, hold = dbg.marshalCondHold;
  const all = [];
  for (const e of [...tokens.values()]) {
    if (!e.token || e.token.destroyed) { dropToken(e.token?.id); continue; }
    for (const l of [...e.looks.values(), ...e.leaving]) all.push(l);
  }
  const holds = all.filter((l) => l.mode === "hold" && !l.calm);
  const live = animated(holds, CAP);
  for (const look of all) {
    if (!look.st) continue;
    try {
      if (look.mode === "hold") {
        look.still = look.calm || !live.has(look);
        // A still hold draws once, then only follows its token.
        if (look.still) {
          if (look.drawn) { const c = comps.get(look.token.id)?.centre() ?? centreOf(look.token); look.st.place(c, look.home, look.k, aimNow(look).angle); look.st.back.visible = look.st.front.visible = !!options.canSee(look.token); continue; }
          draw(look, { glow: true }); continue;
        }
        if (hold != null && Number.isFinite(Number(hold))) look.s = Number(hold);
        else look.s += dt * speed;
        if (now - look.last < HOLD_MS - 0.5) continue;
        look.last = now;
        draw(look, { glow: look.drawn % GLOW_EVERY === 0 });
        continue;
      }
      if (hold != null && Number.isFinite(Number(hold))) look.s = Number(hold);
      else look.s += dt * speed;
      if (look.mode === "land" && look.s >= LAND) {
        if (look.wantHold) { look.mode = "hold"; look.s = LAND; }
        else { look.mode = "fade"; look.fadeAt = LAND; }
      }
      draw(look, { glow: true, shake: look.mode === "land" || look.mode === "release" });
      if (look.mode === "fade" && look.s - look.fadeAt >= FADE) end(look);
      else if (look.mode === "release" && look.s >= look.r0 + RELEASE) end(look);
    } catch (err) { console.error(`${MOD} | condition look ${look.cond}`, err); end(look); }
  }
  for (const c of comps.values()) { try { c.apply(); } catch { /* the token went */ } }
  if (!tokens.size && !comps.size) stopTicker();
}
function startTicker() { if (ticker || !canvas?.app?.ticker) return; ticker = canvas.app.ticker; ticker.add(tick); }
function stopTicker() { try { ticker?.remove(tick); } catch { /* gone */ } ticker = null; }

/**
 * Makes a token's looks match its statuses on this screen. plan: { conds (in order, most serious first), holds (the ones
 * that stay), fresh (statuses this screen has not seen yet just arrived: they land), dead, level (exhaustion), sources
 * ({ cond: token id }), camp, picks, rank(cond), calm (reduced motion: no land or release, holds stand still), canSee }.
 */
export async function reconcile(token, plan = {}) {
  await loadLooks();
  if (!token || token.destroyed || !canvas?.ready) return 0;
  if (plan.canSee) options.canSee = plan.canSee;
  const e = entryOf(token), present = new Set(plan.dead ? [] : plan.conds ?? []), holds = new Set(plan.holds ?? []), calm = !!plan.calm;
  if (plan.dead) { dropToken(token.id); return 0; }
  // Gone: the release plays. Still there but stepped aside (unconscious brought prone with it): it fades quietly.
  const still = new Set(plan.statuses ?? []);
  for (const [c, look] of [...e.looks]) {
    if (present.has(c)) continue;
    if (still.has(c) && look.mode !== "release") { if (look.fadeAt == null) { look.mode = "fade"; look.fadeAt = look.s; } look.wantHold = false; continue; }
    release(look, calm);
  }
  for (const c of [...e.known]) if (!present.has(c)) e.known.delete(c);
  let started = 0;
  for (const cond of plan.conds ?? []) {
    const wantHold = holds.has(cond);
    let look = e.looks.get(cond);
    if (!look) {
      const isNew = !e.known.has(cond) && !!plan.fresh;
      e.known.add(cond);
      if (!wantHold && (!isNew || calm)) continue;
      look = start(token, cond, plan, isNew && !calm ? "land" : "hold");
      if (!look) continue;
      look.calm = calm; look.wantHold = wantHold;
      e.looks.set(cond, look); started++;
      continue;
    }
    look.wantHold = wantHold; look.calm = calm;
    // Back in front (a more serious one went): it holds again; stepped back: it fades out.
    if (wantHold && look.mode === "fade") { look.mode = look.s < LAND ? "land" : "hold"; look.fadeAt = null; }
    if (!wantHold && look.mode === "hold") { look.mode = "fade"; look.fadeAt = look.s; }
    look.srcId = plan.sources?.[cond] ?? null;
    if (cond === "exhaustion" && plan.level !== look.level) { if (plan.level > look.level) look.levelAt = look.s; look.level = plan.level; look.drawn = 0; }
  }
  if (tokens.size) startTicker();
  return started;
}

/** Every look on a token ends at once (it was deleted, died, or left this screen). */
export function dropToken(id) {
  const e = tokens.get(id);
  if (!e) return;
  tokens.delete(id);
  for (const look of [...e.looks.values(), ...e.leaving]) end(look);
  const c = comps.get(id);
  if (c) { c.restore(); comps.delete(id); }
}
/** Every look ends at once and every token is put back (the canvas is going away, or the switch went off). */
export function stopAll() {
  for (const id of [...tokens.keys()]) dropToken(id);
  for (const c of comps.values()) c.restore();
  comps.clear();
  stopTicker();
}
/** What plays now, for the live check: [{ token, cond, mode, s, still }]. */
export const playing = () => [...tokens.values()].flatMap((e) => [...e.looks.values(), ...e.leaving].map((l) => ({ token: e.token.id, cond: l.cond, mode: l.mode, s: l.s, still: !!l.still })));
