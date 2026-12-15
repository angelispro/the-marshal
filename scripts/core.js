globalThis.Marshal ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Marshal`.
(() => {
  const M = globalThis.Marshal;
  M.ID = "the-marshal";
  M.SOCKET = "module.the-marshal";
  M.escape = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  // ---- The family frame (combat kit, owner's pick): accent rule on top, wax seal, small-caps title, module name ----
  M.MARK = "⚖";
  M.accent = () => globalThis.CombatKit?.ACCENT?.[M.ID] ?? "#2f4a66";
  /** The card header, from the combat kit; an equivalent local one when the kit is missing. Pure. */
  M.head = (title) => {
    const opts = { title, mark: M.MARK, module: "Marshal" };
    const kit = globalThis.CombatKit;
    if (typeof kit?.head === "function") return kit.head(opts);
    return `<div class="ck-head"><span class="ck-seal" aria-hidden="true">${M.escape(M.MARK)}</span><span class="ck-title">${M.escape(title)}</span><span class="ck-mod">Marshal</span></div>`;
  };
  /**
   * A whole Marshal chat card in the family frame. `body` is HTML (escaped by the caller); `kicker` is plain text
   * shown small under the header. Pure.
   */
  M.frame = ({ cls = "", title = "", kicker = "", body = "" } = {}) =>
    `<div class="mar-card ck-card${cls ? ` ${cls}` : ""}" style="--ck-acc:${M.accent()}">${M.head(title)}${kicker ? `<p class="mar-kick">${M.escape(kicker)}</p>` : ""}${body}</div>`;
  /**
   * The TokenDocument behind a member of a midi-qol token set: a canvas Token up to midi 14.7, a TokenDocument from
   * 14.8 (where `.document` on it goes in 14.9). Null when there is none.
   */
  M.tokenDoc = (t) => {
    const Doc = globalThis.foundry?.abstract?.Document;
    return (Doc && t instanceof Doc ? t : t?.document) ?? null;
  };
  /**
   * The roll visibility the Gamemaster's chat is set to, in the old words (publicroll, gmroll, blindroll, selfroll):
   * Foundry 14 keeps it in core.messageMode (public, gm, blind, self), Foundry 13 in core.rollMode.
   */
  M.chatMode = () => {
    const legacy = { public: "publicroll", gm: "gmroll", blind: "blindroll", self: "selfroll" };
    try {
      if (globalThis.game?.settings?.settings?.has?.("core.messageMode")) { const m = game.settings.get("core", "messageMode"); return legacy[m] ?? m ?? "publicroll"; }
      return game.settings.get("core", "rollMode") || "publicroll";
    } catch { return "publicroll"; }
  };
  /** An effect's changes: `system.changes` on Foundry 14 (where `changes` is a shim that warns), `changes` on Foundry 13. */
  M.changesOf = (effect) => { const c = effect?.system?.changes ?? effect?.changes; return Array.isArray(c) ? c : [...(c ?? [])]; };
  /**
   * Whether an effect has a duration at all. Foundry 14 keeps the kind in duration.units with a number in duration.value
   * (duration.type is a shim that warns); Foundry 13 says duration.type "none" for one without.
   */
  M.hasDuration = (effect) => { const d = effect?.duration; if (!d) return false; return "units" in d ? typeof d.value === "number" && Number.isFinite(d.value) : d.type !== "none"; };
  /** Whether an effect is timed in rounds or turns: duration.rounds / turns on Foundry 13, units "rounds" / "turns" on Foundry 14. */
  M.timedInFight = (effect) => { const d = effect?.duration ?? {}; return Number(d.rounds) > 0 || Number(d.turns) > 0 || (["rounds", "turns"].includes(d.units) && Number.isFinite(d.value) && d.value > 0); };
  /** A short random id, safe as an element id and a list key. */
  M.uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  /** Localise with fallbacks, so pure code can run in tests without Foundry's i18n. */
  M.t = (key, data) => {
    const i18n = globalThis.game?.i18n;
    if (!i18n) return key;
    return data ? i18n.format(key, data) : i18n.localize(key);
  };
  /** "Prone" for "prone": the condition's name as the system prints it, else the id with a capital. */
  M.conditionName = (id) => {
    const label = globalThis.CONFIG?.DND5E?.conditionTypes?.[id]?.name ?? globalThis.CONFIG?.DND5E?.conditionTypes?.[id]?.label;
    if (label) return globalThis.game?.i18n?.localize?.(label) ?? label;
    return String(id).charAt(0).toUpperCase() + String(id).slice(1);
  };
  /** True when an [r, g, b] colour is light: used to tell what kind of surface text sits on. */
  M.isLight = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.6;
  /**
   * 0.18.0: the started fight something happened in, so a fault, a blow or a template lands on its own fight when two run
   * on two scenes (it used to land on the fight the GM was looking at). By the acting token, then the actor, then a name,
   * then the scene; failing all of those, the viewed fight if it has started, or the only started fight. Pure.
   * `where` is { tokenId, actorUuid, name, sceneId }; `combats` is game.combats; `viewed` is game.combat.
   */
  M.combatFor = (where = {}, combats = globalThis.game?.combats ?? [], viewed = globalThis.game?.combat ?? null) => {
    const started = [...(combats ?? [])].filter((c) => c?.started);
    const has = (c, test) => [...(c.combatants ?? [])].some(test);
    const by = (test) => started.find((c) => has(c, test)) ?? null;
    const { tokenId = null, actorUuid = null, name = "", sceneId = null } = where ?? {};
    return (tokenId && by((x) => x.tokenId === tokenId))
      || (actorUuid && by((x) => x.actor?.uuid === actorUuid))
      || (name && by((x) => x.name === name || x.actor?.name === name))
      || (sceneId && started.find((c) => (c.scene?.id ?? c.sceneId ?? null) === sceneId))
      || (viewed?.started ? viewed : started.length === 1 ? started[0] : null);
  };
  /** Where a snapshot's action happened, for M.combatFor. Pure. */
  M.whereOf = (snap) => ({ tokenId: snap?.actor?.tokenId ?? null, actorUuid: snap?.actor?.uuid ?? null, sceneId: snap?.actor?.sceneId ?? null });
  /**
   * 0.18.0: one press at a time on a card. A double click on Apply, Pick them up, Sweep or Clear used to run twice (two
   * conditions, twice the arrows, an Undo that put back nothing); a second press while the first works is ignored. A
   * press that fails says so in plain words. `key` names the card (its message id).
   */
  const pressing = new Set();
  M.press = async (key, fn) => {
    if (pressing.has(key)) return false;
    pressing.add(key);
    try { await fn(); return true; } catch (err) {
      console.warn("Marshal | a button", err);
      globalThis.ui?.notifications?.warn?.(M.t("MARSHAL.Do.Failed"));
      return false;
    } finally { pressing.delete(key); }
  };
  /**
   * 0.18.1: a hook handler that cannot fail loudly. A step Marshal runs by itself (a fight's end, a wave, hit points, a turn's
   * notes) that throws or rejects is caught: the console has the details, and the GM is told once a session for each step, in
   * plain words. A promise handed back stays a promise, so midi-qol still waits on a hook it awaits. `what` names the step
   * (MARSHAL.Oops.<what>).
   */
  const told = new Set();
  M.failed = (what, err) => {
    console.warn(`Marshal | ${what}`, err);
    if (!globalThis.game?.user?.isGM || told.has(what)) return;
    told.add(what);
    globalThis.ui?.notifications?.warn?.(M.t("MARSHAL.Oops.Failed", { what: M.t(`MARSHAL.Oops.${what}`) }));
  };
  M.guard = (what, fn) => (...args) => {
    try {
      const out = fn(...args);
      return typeof out?.then === "function" ? out.then(undefined, (err) => { M.failed(what, err); return undefined; }) : out;
    } catch (err) { M.failed(what, err); return undefined; }
  };
  /** Compare two version strings: negative when a is older than b. */
  M.versionCompare = (a, b) => {
    const pa = String(a ?? "0").split(/[.\-+]/).map((n) => parseInt(n, 10) || 0);
    const pb = String(b ?? "0").split(/[.\-+]/).map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] ?? 0) - (pb[i] ?? 0);
      if (d) return d;
    }
    return 0;
  };
})();
