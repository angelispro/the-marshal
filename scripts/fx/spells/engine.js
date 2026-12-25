// Lays a scene over the real map: the page's caster is the real caster and its target the real target, wherever they stand.
import { frameFor, reviewRadius, nearest, cleanup } from "./live/frame.js";
import { LiveStage, Ref, phantom, centreOf } from "./live/live-stage.js";
import { rimTake, rimGive } from "./live/rim.js";
import { SPELLS, castFrom, coneSpot, lineSpot } from "./spells.js";

let bundle = null;
export const load = () => (bundle ??= Promise.all([import("./live/moments.js"), pictures()]).then(([B, pics]) => { if (pics) B.Baked.pics = new Map([...(B.Baked.pics ?? []), ...pics]); return B; }));

/** The painted pictures, ready-made (tools/bake.mjs) in one file: name -> a function that gives the picture. Without the file each is painted when first needed. */
export async function pictures(url = new URL("./live/pictures.bin", import.meta.url)) {
  try {
    const r = await fetch(url); if (!r.ok) return null;
    const buf = await r.arrayBuffer(), n = new DataView(buf).getUint32(0, true), list = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), out = new Map();
    await Promise.all(list.map((e) => new Promise((done) => {
      const img = new Image(), url = URL.createObjectURL(new Blob([new Uint8Array(buf, 4 + n + e.at, e.size)], { type: "image/webp" }));
      let known = false;
      img.onload = () => {
        // Some pictures hold more pixels than their size on the map: PIXI is told, as the painter does.
        out.set(e.key, () => { if (!known && e.oldW) globalThis.PIXI?.Texture.from(img, { resolution: e.w / e.oldW, mipmap: PIXI.MIPMAP_MODES.ON }); known = true; img.oldW = e.oldW; return img; });
        done();
      };
      img.onerror = () => { URL.revokeObjectURL(url); done(); };
      img.src = url;
    })));
    return out;
  } catch (err) { console.warn("Marshal | spells: pictures", err); return null; }
}
// The parts a scene can give to tokens: A stands at the spot, F is the same token as a friend, C casts.
const SEATS = "ABDGIJKL";
const playing = new Set();
export const count = () => playing.size;
export function stopAll() { for (const end of [...playing]) end(); }

/** Plays one scene on this screen. caster, target: tokens (either may be missing); point: canvas spot when there is no target. */
export async function play(id, theme, { caster = null, target = null, point = null, still = false, others = [], shape = null, shots = 0, from: left = null, light = false } = {}) {
  const B = await load(), FX = B.SpellFX, spec = SPELLS[id];
  const line = shape?.kind === "ray" || shape?.kind === "cone" ? shape : null;
  const spot = (spec?.at === "cone" && line ? coneSpot(line) : spec?.at === "line" && line ? lineSpot(line, spec.past) : null) ?? point ?? (target ? centreOf(target) : null);
  if (!spec || !FX?.FX?.[theme]?.[id] || !spot || !canvas?.ready || playing.size >= 8) return false;
  const grid = canvas.grid?.size || 100, frame = frameFor(spot, FX.P, grid * (spec.scale ?? 1)), from = left ?? (caster ? centreOf(caster) : null);
  const at = castFrom(from ? frame.toReview(from) : { x: FX.P.x - 300, y: FX.P.y + 60 }, FX.P);
  if (spec.at === "wall") {
    let a = line?.a, b = line?.b;
    // no line was placed: the wall stands across the way from the caster to the spot, 30 feet of it
    if (!line) { const dx = from ? spot.x - from.x : 1, dy = from ? spot.y - from.y : 0, d = Math.hypot(dx, dy) || 1, h = 3 * grid; a = { x: spot.x - dy / d * h, y: spot.y + dx / d * h }; b = { x: spot.x + dy / d * h, y: spot.y - dx / d * h }; }
    at.wall = { a: frame.toReview(a), b: frame.toReview(b) };
  }
  if (spec.at === "jump") at.wall = { a: at.caster, b: { ...FX.P } };
  const ref = (t, spotR) => new Ref(t, spotR ?? frame.toReview(centreOf(t)), reviewRadius(t.w, frame.k), frame), cast = {};
  for (const k of ["C", "F", ...SEATS]) cast[k] = phantom(frame);
  // A jump: the token already stands at its new spot and is every part of the scene.
  if (spec.at === "jump") { if (!target || !left) return false; cast.C = cast.A = cast.F = ref(target, { ...FX.P }); }
  else if (caster) { cast.C = ref(caster); cast.C.still = still; }
  if (spec.at === "jump") { /* seated above */ }
  else if (spec.at === "chain") [target, ...others].slice(0, 4).forEach((t, i) => { if (t && t !== caster) cast["ABDG"[i]] = ref(t); });
  else if (spec.at === "bolts") [target, ...others].slice(0, SEATS.length).forEach((t, i) => { if (t) cast[SEATS[i]] = t === caster ? cast.C : ref(t); });
  // A burst round the caster: those it was aimed at, else whoever stands near.
  else if (spec.at === "around") { const near = others.length ? others : nearest(spot, (canvas.tokens?.placeables ?? []).filter((t) => t !== caster && !t.destroyed && t.visible).map((t) => Object.assign(centreOf(t), { t })), (spec.reach ?? 1.6) * grid).map((e) => e.t); near.slice(0, SEATS.length).forEach((t, i) => { cast[SEATS[i]] = ref(t); }); }
  else if (spec.at === "many") { [target, ...others].slice(0, SEATS.length).forEach((t, i) => { if (t) cast[SEATS[i]] = t === caster ? cast.C : ref(t); }); cast.F = cast.A; }
  else if (spec.at !== "target" && spec.at !== "self") {
    const seen = (canvas.tokens?.placeables ?? []).filter((t) => t !== caster && !t.destroyed && t.visible).map((t) => Object.assign(centreOf(t), { t }));
    const mid = seen.find((e) => Math.hypot(e.x - spot.x, e.y - spot.y) <= grid * 0.6), rest = nearest(spot, seen.filter((e) => e !== mid), (spec.reach ?? 3) * grid).map((e) => e.t);
    [mid?.t, ...rest].slice(0, 5).forEach((t, i) => { if (t) cast[SEATS[i]] = ref(t); });
  } else if (target && target !== caster) cast.A = cast.F = ref(target);
  else if (target) cast.A = cast.F = cast.C;
  const bag = cleanup();
  let st, draw;
  try {
    st = new LiveStage(B, { frame, cast, anchor: target ?? caster, light }); st.shots = shots;
    bag.add(() => st.destroy());
    for (const k of Object.keys(cast)) { st.token(k); cast[k].shadow = { visible: false }; }
    st.focus = { x: (at.caster.x + FX.P.x) / 2, y: (at.caster.y + FX.P.y) / 2 };
    st.reach = Math.min(4, Math.max(1, Math.abs(at.caster.x - FX.P.x) / 900 + .35, Math.abs(at.caster.y - FX.P.y) / 600 + .4));
    draw = FX.begin(st, theme, id, at);
  } catch (err) { bag.end(); throw err; }
  return new Promise((resolve) => {
    const ticker = canvas.app.ticker, rate = FX.speed?.(id) ?? 1, dur = FX.lenOf?.(id) ?? FX.dur; let s = 0;
    const end = () => { ticker.remove(tick); playing.delete(end); bag.end(); resolve(true); };
    const tick = () => {
      const hold = globalThis.CONFIG?.debug?.spellScenesHold;
      if (Number.isFinite(hold)) s = Math.min(dur, hold); else s += Math.min(100, Number(ticker.elapsedMS) || 16) / 1000 * rate;
      const see = (!target || !target.destroyed && target.visible) || !!(caster && !caster.destroyed && caster.visible);
      st.back.visible = st.front.visible = see;
      try { FX.aim(at); draw(Math.min(s, dur)); if (still) st.dim(0); st.frameDone({ apply: true, glow: see, shake: see }); } catch (err) { console.error("Marshal | spells:", err); return end(); }
      if (s >= dur && !Number.isFinite(hold)) end();
    };
    playing.add(end); ticker.add(tick); tick();
  });
}

const warmed = new Set();
// The art of a fight stays on the graphics card until the fight is over: PIXI throws out what was not drawn for a minute.
const held = new Set(), HOLD = 20000;
let beat = null;
const touch = () => { const n = canvas?.app?.renderer?.textureGC?.count; for (const t of held) { if (t.destroyed) held.delete(t); else if (Number.isFinite(n)) t.touched = n; } };
const hold = (c) => { const t = c.texture?.baseTexture; if (t && !t.framebuffer && t !== PIXI.Texture.EMPTY.baseTexture) held.add(t); for (const k of c.children ?? []) hold(k); };
export function letGo() { clearInterval(beat); beat = null; const n = held.size; held.clear(); warmed.clear(); return n; }
export const holding = () => held.size;
/** For tests: which drawings are ready. */
export const ready = () => [...warmed];
const idle = () => new Promise((r) => (globalThis.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 400 }) : setTimeout(r, 30)));
/**
 * Gets a drawing ready before its first cast: the scene is built out of sight, with nobody in it, and drawn at a few of
 * its moments onto a tiny picture, so its art is painted and handed to the graphics card and its light is worked out.
 * One moment at a time, and never while a spell is on the map. Returns false when it was ready, or cannot be.
 */
export async function warm(id, theme) {
  const key = `${theme} ${id}`;
  if (warmed.has(key)) return false;
  const B = await load(), FX = B.SpellFX, spec = SPELLS[id], R = canvas?.app?.renderer;
  if (!spec || !FX?.FX?.[theme]?.[id] || !R || !canvas.ready) return false;
  warmed.add(key);
  const scene = canvas.scene, free = async () => { do await idle(); while (playing.size && canvas.scene === scene); return canvas.ready && canvas.scene === scene; };
  const bag = cleanup(), small = PIXI.RenderTexture.create({ width: 96, height: 54, resolution: 1 }), m = new PIXI.Matrix(.1, 0, 0, .1, 0, 0);
  bag.add(() => small.destroy(true));
  try {
    if (!await free()) { warmed.delete(key); return false; }
    const P = FX.P, frame = frameFor({ x: 0, y: 0 }, P, canvas.grid?.size || 100), at = castFrom({ x: P.x - 300, y: P.y + 60 }, P), cast = {};
    at.wall = spec.at === "jump" ? { a: at.caster, b: { ...P } } : { a: { x: P.x, y: P.y - 150 }, b: { x: P.x, y: P.y + 150 } };
    for (const k of ["C", "F", ...SEATS]) cast[k] = phantom(frame);
    const st = new LiveStage(B, { frame, cast, glow: false });
    bag.add(() => st.destroy());
    st.back.visible = st.front.visible = false;
    for (const k of Object.keys(cast)) { st.token(k); cast[k].shadow = { visible: false }; }
    st.focus = { ...P };
    const draw = FX.begin(st, theme, id, at), dur = FX.lenOf?.(id) ?? FX.dur;
    for (const u of [.12, .25, .38, .5, .65, .8]) {
      if (!await free()) { warmed.delete(key); return false; }
      // A cast in between has moved the places the scenes share (FX.aim), so they are laid down again each time.
      FX.aim(at); draw(dur * u);
      for (const c of [st.back, st.front]) { c.visible = true; try { R.render(c, { renderTexture: small, clear: true, transform: m }); } finally { c.visible = false; } }
    }
    hold(st.back); hold(st.front); touch(); beat ??= setInterval(touch, HOLD);
    return true;
  } catch (err) { console.warn("Marshal | spells: getting ready", id, err); return false; }
  finally { bag.end(); }
}
/** The outlines of these tokens' pictures, got ready the same way: one at a time, never while a spell is on the map. */
export async function warmTokens(tokens) {
  let n = 0;
  for (const t of tokens) {
    do await idle(); while (playing.size);
    const tex = t?.destroyed ? null : t?.mesh?.texture;
    if (tex) { rimTake(tex); rimGive(tex); n++; }
  }
  return n;
}
