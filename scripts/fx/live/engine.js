// Marshal live engine (0.19.0): the omen looks from the review page (docs/aplus-motion, fx-omen.js) over the real canvas.
// The owner picked 1B Burning sigil for the Raiders world, 3A The swarm for Strahd and 4C Rings and rift for Vecna
// (2026-12-05; the last two from docs/aplus-motion-2). drawBeat() lays one beat (omen, resist, wave) on a creature's token: the page's boss stands at (480, 272) on its
// stage, so the stage is laid on with that spot on the token's centre, scaled with the creature (frame.js omenScale); the
// page's three heroes are the nearest tokens this screen sees (their rims light as the ring passes), and the wave's token
// is the revealed token itself (it fades and grows in under the fire). The looks load on the first omen (moments.js,
// generated from tools/fx-src), never at load.
import { MOD, liveCount } from "./lib.js";
import { frameFor, reviewRadius, omenScale, nearest, cleanup } from "./frame.js";
import { LiveStage, Ref, phantom, centreOf } from "./live-stage.js";

let bundle = null;
/** The looks, loaded once on the first omen. */
export const loadMoments = () => (bundle ??= import("./moments.js"));
/** The named looks this engine draws: the bundle's set and the page's own key (1B Burning sigil is the first page's
 * "fire"; 3A The swarm and 4C Rings and rift are the campaign page's Strahd "swarm" and Vecna "rift"). */
export const LOOK_KEYS = Object.freeze({ sigil: ["AplusOmen", "fire"], swarm: ["OmenStrahd", "swarm"], rift: ["OmenVecna", "rift"] });
/** The look's drawing from the bundle, or null for a look this engine does not draw. */
export const lookOf = (B, look) => { const k = LOOK_KEYS[look]; return k ? B?.[k[0]]?.[k[1]] ?? null : null; };
/** The page's boss spot on its stage, and how far its heroes may stand from it. */
export const C = Object.freeze({ x: 480, y: 272 });
const HERO_REACH = 6, HEROES = ["R", "L", "K"];

const playing = new Map(); // key -> end()
/** How many beats are playing on this screen now. */
export const count = () => playing.size;
/** Stops every beat at once (the canvas is going away). */
export function stopAll() { for (const end of [...playing.values()]) end(); playing.clear(); }

/**
 * Draws one beat on a token, on this screen. opts: { look: "sigil" | "swarm" | "rift", canSee(token) -> bool, elevation, max }.
 * Resolves true once it has played and everything is put back, false when it could not start.
 */
export async function drawBeat(beat, token, { look = "sigil", canSee = () => true, elevation = null, max = 10 } = {}) {
  const B = await loadMoments();
  const fx = lookOf(B, look);
  if (!fx || !token || token.destroyed || !canvas?.ready) return false;
  const key = `${beat}:${token.id}`;
  playing.get(key)?.();
  if (playing.size >= max) return false;
  const grid = canvas.grid?.size || 100, scale = omenScale(reviewRadius(token.w, grid / 110));
  const frame = frameFor(centreOf(token), C, grid * scale), r = reviewRadius(token.w, frame.k);
  // Who plays which part: the creature is the boss (B), or the wave's token (D); the heroes are the nearest tokens seen.
  const cast = { B: beat === "wave" ? phantom(frame) : new Ref(token, C, r, frame), D: beat === "wave" ? new Ref(token, C, r, frame) : phantom(frame) };
  const seen = (canvas.tokens?.placeables ?? []).filter((t) => t !== token && !t.destroyed && t.visible !== false && !(t.document?.hidden && !game.user?.isGM)).map((t) => Object.assign(centreOf(t), { t }));
  nearest(centreOf(token), seen, HERO_REACH * grid * scale).slice(0, 3).forEach((t, i) => { cast[HEROES[i]] = new Ref(t, frame.toReview(centreOf(t)), reviewRadius(t.w, frame.k), frame); });
  const bag = cleanup();
  let st, at;
  try {
    st = new LiveStage(B, { frame, cast, anchor: token, elevation });
    bag.add(() => st.destroy());
    fx.scene(st);
    at = fx.play(st, beat);
  } catch (err) { bag.end(); throw err; }
  const dur = fx.durOf?.[beat] ?? fx.dur;
  return new Promise((resolve) => {
    const ticker = canvas.app.ticker;
    let s = 0;
    const end = () => { ticker.remove(tick); if (playing.get(key) === end) playing.delete(key); bag.end(); resolve(true); };
    const tick = () => {
      const dbg = globalThis.CONFIG?.debug ?? {}, hold = dbg.marshalFxHold;
      if (hold != null && Number.isFinite(Number(hold))) s = Math.min(dur, Number(hold));
      else s += ((Number(ticker.elapsedMS) || Number(ticker.deltaMS) || 16) / 1000) * (Number(dbg.marshalFxSpeed) || 1);
      if (token.destroyed) return end();
      // The beat rides along with a token that glides, and hides while this screen cannot see it.
      const c = centreOf(token), ox = c.x - frame.k * C.x, oy = c.y - frame.k * C.y;
      for (const box of [st.back, st.front]) box.position.set(ox, oy);
      const see = !!canSee(token); st.back.visible = st.front.visible = see;
      try { at(Math.min(s, dur)); st.frameDone({ apply: true, glow: see }); } catch (err) { console.error(`${MOD} | omen`, err); return end(); }
      if (s >= dur && hold == null) end();
    };
    playing.set(key, end);
    ticker.add(tick);
    tick();
  });
}

export { liveCount };
