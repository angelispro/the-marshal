// Marshal's aura clasps (0.36.0, the owner's pick G of docs/aura-fx, 2026-12-23): small mounts on the token's own rim, one
// for each aura it gives, always in the same place (Protection top, the Sentinel right, Courage bottom, the Executioner
// left); a creature inside an aura has one small clasp at the bottom, its glass shared among the auras it stands in.
//
// Built to cost next to nothing: one picture sheet per style, a sprite per clasp (they all go to the screen in one call),
// nothing redrawn, no filter, no mask. The only thing that moves is one light going round, however many auras are on: it
// is a single extra sprite whose brightness changes ten times a second. Allies' clasps never move. Written to no document.
import { CLASPS, EDGE } from "./clasps.js";

export const LAP = 6, STEP_MS = 100, LAND_MS = 420, NAME = "the-marshal-aura";
const TAU = Math.PI * 2;
/** How bright the going-round light is on a clasp at `place` (0 to 3, quarter turns from the top), 0 to 1. Pure. */
export const lightAt = (seconds, place, lap = LAP) => { const d = Math.abs((((seconds / lap - place / 4) % 1) + 1.5) % 1 - 0.5) * TAU; return Math.exp(-((d / 0.36) ** 2)); };
/** The clasp the light is on or nearest to: { i (index into places), a }. Pure. */
export const lit = (seconds, places) => places.reduce((best, p, i) => { const a = lightAt(seconds, p); return a > best.a ? { i, a } : best; }, { i: 0, a: -1 });
/** An ally's clasp cut into equal shares of its glass: [[x, width]] on a clasp `w` wide; the metal ends go with the outer shares. Pure. */
export const shares = (w, n, glass = 126) => Array.from({ length: n }, (_, j) => { const cut = (k) => (k <= 0 ? 0 : k >= n ? w : Math.round(w / 2 - glass / 2 + glass * k / n)); return [cut(j), cut(j + 1) - cut(j)]; });
/** Scale and brightness of a landing clasp, u from 0 to 1. Pure. */
export const landing = (u) => ({ s: 1 + 0.6 * (1 - u) ** 2, a: Math.min(1, u * 2) });

const sheets = new Map(), marks = new Map();
let ticker = null, last = 0, calm = false;

async function sheet(style) {
  let s = sheets.get(style);
  if (s && !s.base?.destroyed && s.base?.valid !== false) return s;
  const load = globalThis.foundry?.canvas?.loadTexture ?? globalThis.loadTexture;
  const tex = await load(new URL(`./clasps-${style}.webp`, import.meta.url).href), base = tex.baseTexture;
  // A token is far smaller than the painting: without smaller copies of it the edges would crawl.
  if (PIXI.MIPMAP_MODES) { base.mipmap = PIXI.MIPMAP_MODES.ON; base.update?.(); }
  const cut = ([x, y, w, h]) => new PIXI.Texture(base, new PIXI.Rectangle(x, y, w, h)), box = CLASPS[style];
  s = { base, own: box.own.map((b) => ({ tex: cut(b), x: b[4], y: b[5] })), box, cut };
  sheets.set(style, s);
  return s;
}

class Mark {
  constructor(token, plan, style, art) {
    this.token = token; this.style = style; this.key = keyOf(plan, style); this.own = plan.own; this.at = plan.at; this.born = performance.now(); this.landed = calm;
    const c = (this.box = new PIXI.Container()); c.eventMode = "none"; c.name = NAME;
    const put = (tex, x, y) => { const s = new PIXI.Sprite(tex); s.position.set(x, y); c.addChild(s); return s; };
    if (plan.own) {
      this.clasps = plan.at.map((i) => art.own[i]);
      for (const k of this.clasps) put(k.tex, k.x, k.y);
      if (!calm) { this.light = put(this.clasps[0].tex, this.clasps[0].x, this.clasps[0].y); this.light.blendMode = PIXI.BLEND_MODES.ADD; this.light.alpha = 0; this.on = 0; }
    } else {
      const w = art.box.ally[0][2];
      this.cuts = shares(w, plan.at.length).map(([x, width], j) => { const b = art.box.ally[plan.at[j]], t = art.cut([b[0] + x, b[1], width, b[3]]); put(t, b[4] + x, b[5]); return t; });
    }
    c.sortLayer = globalThis.foundry?.canvas?.groups?.PrimaryCanvasGroup?.SORT_LAYERS?.TOKENS ?? 700;
    canvas.primary.addChild(c); this.place(); if (!calm) this.show(0);
  }
  /** Lays the clasps on the token as it is drawn now, at its height and just over it. */
  place() {
    const t = this.token, m = t.mesh, c = this.box, d = t.document;
    if (!m || m.destroyed || c.destroyed) return;
    const fit = Math.min(1.6, Math.max(0.6, Math.min(Math.abs(Number(d.texture?.scaleX) || 1), Math.abs(Number(d.texture?.scaleY) || 1))));
    this.k = Math.min(t.w, t.h) / 2 * fit / EDGE;
    c.position.set(m.position.x, m.position.y); c.scale.set(this.k * (this.s ?? 1));
    c.visible = !!t.visible && m.visible !== false;
    const z = (Number(m.zIndex) || 0) + 0.1, sort = Number(m.sort) || 0, el = Number(m.elevation ?? d.elevation) || 0;
    if (c.zIndex !== z || c.sort !== sort || c.elevation !== el) { c.zIndex = z; c.sort = sort; c.elevation = el; canvas.primary.sortDirty = true; }
  }
  show(u) { const l = landing(u); this.s = l.s; this.box.alpha = l.a; this.box.scale.set(this.k * l.s); }
  step(now, tick) {
    if (!this.landed) { const u = Math.min(1, (now - this.born) / LAND_MS); this.show(u); if (u >= 1) this.landed = true; }
    if (!tick || !this.light) return;
    const h = lit(now / 1000, this.at), flash = this.landed ? Math.exp(-(now - this.born - LAND_MS) / 260) : 0, a = Math.max(h.a * 0.75, flash * 0.6);
    if (h.i !== this.on) { const k = this.clasps[h.i]; this.on = h.i; this.light.texture = k.tex; this.light.position.set(k.x, k.y); }
    this.light.visible = a > 0.02; this.light.alpha = a;
  }
  end() { if (!this.box.destroyed) this.box.destroy({ children: true }); for (const t of this.cuts ?? []) t.destroy?.(false); }
}
const keyOf = (p, style) => `${style}|${p.own ? "own" : "in"}|${p.at.join()}`;

function run() {
  const need = !calm && [...marks.values()].some((m) => m.light || !m.landed);
  if (need && !ticker) { ticker = () => { const now = performance.now(), tick = now - last >= STEP_MS; if (tick) last = now; let busy = false; for (const m of marks.values()) { if (tick || !m.landed) m.step(now, tick); busy ||= !!m.light || !m.landed; } if (!busy) stop(); }; canvas.app.ticker.add(ticker); }
  else if (!need) stop();
}
function stop() { if (ticker) { canvas.app?.ticker?.remove(ticker); ticker = null; } }

let turn = 0;
/** Makes the clasps on this screen what the plan says. plan: Map(token id -> { own, at }). Unchanged ones are left alone. */
export async function reconcile(plan, { style = "gothic", calm: still = false } = {}) {
  const mine = ++turn, art = plan.size ? await sheet(style) : null;
  if (mine !== turn || !globalThis.canvas?.ready) return;
  calm = still;
  for (const [id, m] of marks) { const p = plan.get(id); if (!p || m.key !== keyOf(p, style) || m.token.destroyed || m.box.destroyed || canvas.tokens.get(id) !== m.token) { m.end(); marks.delete(id); } }
  for (const [id, p] of plan) { const t = canvas.tokens.get(id); if (!t || t.destroyed || !t.mesh) continue; const m = marks.get(id); if (m) m.place(); else marks.set(id, new Mark(t, p, style, art)); }
  run();
}
/** A token was drawn somewhere else (or everything may have come in or out of sight): its clasps go with it. */
export function follow(token) { if (token) marks.get(token.id)?.place(); else for (const m of marks.values()) m.place(); }
export function clear() { turn++; stop(); for (const m of marks.values()) m.end(); marks.clear(); }
/** For the tests and the leak check. */
export const state = () => ({ marks: marks.size, running: !!ticker, sprites: [...marks.values()].reduce((n, m) => n + (m.box.children?.length ?? 0), 0) });
