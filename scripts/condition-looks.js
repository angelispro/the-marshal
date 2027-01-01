globalThis.Marshal ??= {};

// 0.25.0: condition looks, redrawn in 0.34.0 (docs/cond-fx, the owner's pick "on the body", 2026-12-22): every condition
// has a Gothic thing and a different Nordic one, in the spells' comic ink. They play on a token for as long as it has the condition: a land as it arrives, a quiet hold while it lasts, a
// release as it goes. Every screen draws for itself from the status changes it sees, only on tokens it can see; nothing
// is written to any document and nothing waits on it. The drawing lives in scripts/fx/live/cond-engine.js and its looks
// in cond-moments.js, both loaded only when the first condition shows. This screen's switch: "Condition looks".
(() => {
  const M = globalThis.Marshal;

  // ---- Pure ----

  /** Most serious first: a token shows the holds of the first two it has. */
  M.LOOK_ORDER = Object.freeze(["unconscious", "petrified", "paralyzed", "stunned", "incapacitated", "restrained", "grappled", "prone",
    "frightened", "charmed", "poisoned", "blinded", "exhaustion", "deafened", "invisible"]);
  /** A condition another brings with it shows nothing of its own (unconscious brings prone; the helpless are incapacitated). */
  M.LOOK_IMPLIED = Object.freeze({ incapacitated: ["unconscious", "petrified", "paralyzed", "stunned"], prone: ["unconscious"] });
  /** Holds on one token, at most. */
  M.LOOK_HOLDS = 2;
  /** Conditions whose look points at who did it. */
  M.LOOK_SOURCED = Object.freeze(["grappled", "frightened", "charmed"]);

  /** The looks a token shows for its statuses, most serious first; none at all when it is dead. Pure. */
  M.looksFor = (statuses) => {
    const has = (s) => !!statuses?.has?.(s);
    if (has("dead")) return [];
    return M.LOOK_ORDER.filter((c) => has(c) && !(M.LOOK_IMPLIED[c] ?? []).some(has));
  };
  /** Which of those hold: the first two. Pure. */
  M.lookHolds = (looks, n = M.LOOK_HOLDS) => (looks ?? []).slice(0, n);
  /** A condition's place in the order (lower is more serious). Pure. */
  M.lookRank = (cond) => { const i = M.LOOK_ORDER.indexOf(cond); return i < 0 ? 99 : i; };
  /** The exhaustion level to show, 1 to 6 (dnd5e's system.attributes.exhaustion; at least 1 while the status is on). Pure. */
  M.exhaustionOf = (actor) => {
    const n = Math.round(Number(actor?.system?.attributes?.exhaustion) || 0);
    return Math.max(actor?.statuses?.has?.("exhaustion") ? 1 : 0, Math.min(6, n));
  };
  /** Gothic or Nordic, as the drawn spells are: their setting, or the campaign's when they are off or on automatic. Pure. */
  M.lookStyle = (choice, campaign) => M.spellStyleFor(choice === "off" ? "auto" : choice ?? "auto", campaign);
  /**
   * The token a look points at: the first of the condition's sources (M.sourcesOf, from the effect's origin) standing on
   * this scene where this screen can see it, never the token itself. Null when there is none. Pure with its arguments.
   */
  M.lookSourceOf = (token, cond, find, placeables = [], canSee = () => true) => {
    const actor = token?.actor;
    if (!actor || !M.LOOK_SOURCED.includes(cond)) return null;
    for (const uuid of M.sourcesOf(actor, cond, find)) {
      const hit = placeables.find((t) => t && t !== token && !t.destroyed && t.actor && t.actor !== actor && M.isActor(uuid, t.actor) && canSee(t));
      if (hit) return hit;
    }
    return null;
  };
  /**
   * Everything the engine needs to draw a token's looks. ctx: { fresh, find, placeables, canSee, choice (the spell style), campaign, calm }. Pure
   * with its arguments.
   */
  M.lookPlan = (token, ctx = {}) => {
    const actor = token?.actor, statuses = actor?.statuses ?? new Set();
    const conds = M.looksFor(statuses), sources = {};
    for (const c of conds) if (M.LOOK_SOURCED.includes(c)) sources[c] = M.lookSourceOf(token, c, ctx.find, ctx.placeables, ctx.canSee)?.id ?? null;
    return { conds, holds: M.lookHolds(conds), statuses: M.LOOK_ORDER.filter((c) => statuses.has?.(c)), fresh: !!ctx.fresh, dead: statuses.has?.("dead") ?? false, level: M.exhaustionOf(actor), sources,
      style: M.lookStyle(ctx.choice, ctx.campaign ?? null), rank: M.lookRank, calm: !!ctx.calm, canSee: ctx.canSee };
  };

  // ---- This screen ----

  const ENGINE_URL = (() => { try { return new URL("./fx/live/cond-engine.js", globalThis.document.currentScript.src).href; } catch { return "/modules/the-marshal/scripts/fx/live/cond-engine.js"; } })();
  let engine = null, loaded = false;
  /** The drawing, loaded once (when the first condition shows). */
  M.lookEngine = () => (engine ??= import(ENGINE_URL).then((E) => { loaded = true; return E; }).catch((err) => { engine = null; throw err; }));
  /** Who draws conditions, for the whole table: "both", "marshal" or "aa" (Automated Animations; "both" when it is not on). */
  M.conditionArt = () => { const v = M.setting("conditionArt") ?? "both"; return v === "aa" && !globalThis.game?.modules?.get?.("autoanimations")?.active ? "both" : v; };
  /** A plain condition Marshal has a look for, by its status and by its name: a spell's own effect is not one. Pure. */
  M.isLookCondition = (effect, known = [], say = (x) => x) => {
    const has = [...(effect?.statuses ?? [])].filter((s) => M.LOOK_ORDER.includes(s));
    return has.some((id) => { const k = known.find((e) => e.id === id), name = k?.name ?? k?.label; return !!name && (effect.name === name || effect.name === say(name)); });
  };
  /** Marshal alone: Automated Animations leaves the plain conditions be. */
  M.onConditionAnimation = (data) => {
    if (data?.item?.documentName === "ActiveEffect" && M.conditionArt() === "marshal" && M.isLookCondition(data.item, Object.values(CONFIG.statusEffects ?? {}), (x) => game.i18n.localize(x))) data.stopWorkflow = true;
  };
  /** Whether this screen draws condition looks now: its switch, a real canvas, and a renderer to draw with. */
  M.looksOn = () => M.conditionArt() !== "aa" && M.setting("conditionLooks") !== false && !!globalThis.canvas?.ready && M.fxLiveOk?.() !== false;
  /** Reduced motion (the system's, or the combat kit's motion switch off): holds stand still, no land or release. */
  const calmNow = () => {
    let reduced = false;
    try { reduced = !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches; } catch { /* no media queries */ }
    const kit = globalThis.CombatKit;
    return reduced || (typeof kit?.motion === "function" && !kit.motion(true));
  };

  M.lookCalm = calmNow;
  const pending = new Map();
  let timer = null;
  /** Brings a token's looks up to date on this screen, soon (several effects in one change are taken together). */
  M.lookSync = (token, fresh = false) => {
    if (!token?.id || !M.looksOn()) return;
    pending.set(token.id, (pending.get(token.id) ?? false) || fresh);
    // A short wait: dnd5e adds a condition's riders (unconscious brings prone) just after the condition itself.
    timer ??= setTimeout(flush, 60);
  };
  /** The same for every token of an actor on this scene. */
  M.lookSyncActor = (actor, fresh = false) => {
    if (!actor) return;
    let list = [];
    try { list = actor.getActiveTokens?.(false, false) ?? []; } catch { list = []; }
    for (const t of list) M.lookSync(t, fresh);
  };
  function flush() {
    timer = null;
    const jobs = [...pending]; pending.clear();
    if (!M.looksOn()) return;
    const isGM = !!game.user?.isGM, canSee = (t) => M.omenCanSee(t, isGM), placeables = canvas.tokens?.placeables ?? [];
    const ctx = { find: (u, o) => globalThis.fromUuidSync?.(u, o), placeables, canSee, choice: M.setting("spellStyle"), campaign: M.campaignNow?.() ?? null, calm: calmNow() };
    for (const [id, fresh] of jobs) {
      const token = canvas.tokens?.get?.(id);
      if (!token || token.destroyed) continue;
      const plan = M.lookPlan(token, { ...ctx, fresh });
      // Nothing to draw and nothing drawn yet: the drawing is not even loaded.
      if (!plan.conds.length && !loaded) continue;
      M.lookEngine().then((E) => E.reconcile(token, plan)).catch((err) => M.failed("conditionLooks", err));
    }
  }
  /** Every token on the scene, as it stands (on a new canvas, and when the switch comes on): no lands. */
  M.lookSyncAll = () => { for (const t of globalThis.canvas?.tokens?.placeables ?? []) M.lookSync(t, false); };
  /** Every look ends and every token is put back. */
  M.lookStopAll = () => { pending.clear(); if (engine) engine.then((E) => E.stopAll()).catch(() => {}); };

  /** The actor an effect counts on (its own, or the actor of the item that carries it). */
  const actorOf = (effect) => { const p = effect?.parent; return p?.documentName === "Actor" ? p : p?.parent?.documentName === "Actor" ? p.parent : null; };
  /** An effect came, went or changed: the statuses it carries arrived (they land) or left. */
  M.onLookEffect = (effect) => { if (effect?.statuses?.size || effect?.statuses?.length) M.lookSyncActor(actorOf(effect), true); };
  /** dnd5e keeps the exhaustion level on the actor. */
  M.onLookActor = (actor, change) => { if (foundry.utils.hasProperty(change ?? {}, "system.attributes.exhaustion")) M.lookSyncActor(actor, true); };
  /** A token arrived on the scene (or was dropped back on it): its looks hold without landing. */
  M.onLookToken = (doc) => { setTimeout(() => M.lookSync(doc?.object, false), 50); };
  M.onLookTokenGone = (doc) => { if (engine && doc?.id) engine.then((E) => E.dropToken(doc.id)).catch(() => {}); };
  /** The switch: off puts every token back at once; on shows what stands. */
  M.onConditionArt = () => { if (M.looksOn()) M.lookSyncAll(); else M.lookStopAll(); };
  M.onLookSetting = (on) => { if (on === false) M.lookStopAll(); else M.lookSyncAll(); };
})();
