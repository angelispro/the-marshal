globalThis.Marshal ??= {};

// 0.42.0: a familiar delivers its master's touch spells, and an echo swings its fighter's weapons. Chris's Premades
// summons both as creatures of their own, so their sheets hold nothing of the hero's, and the hero's own spell or
// weapon is measured from the hero and refused. Here the hero's own item always does the rolling (slots, bonuses,
// ammunition and every automation on it); only the spot it is measured from and drawn from changes.
//   1. A touch spell or weapon aimed past the hero's reach goes through the familiar or echo that does reach.
//   2. The familiar or echo carries a copy of each one, so selecting it shows them. Pressing a copy plays the hero's own.
(() => {
  const M = globalThis.Marshal;
  const CPR = "chris-premades";
  /** Chris's Premades' names for the effect on the hero, and dnd5e's for the feature that summoned. */
  const KINDS = { findFamiliar: "familiar", flockOfFamiliars: "familiar", manifestEcho: "echo", "find-familiar": "familiar", "manifest-echo": "echo" };
  const TOUCH = "findFamiliarTouch";
  const FAR = 100; // feet between a caster and the familiar that delivers
  const on = () => M.setting("deliver") !== false;
  const list = (c) => (c ? [...(c.contents ?? c)] : []);

  /** Which kind of stand-in this effect on a hero stands for, and the tokens it lists. Null for anything else. Pure. */
  M.standInOf = (effect) => {
    const f = effect?.flags?.[CPR];
    const kind = KINDS[f?.info?.identifier];
    if (!kind) return null;
    const tokens = Object.entries(f.summons?.ids ?? {}).flatMap(([name, ids]) => (ids ?? []).map((id, i) => ({ id, scene: f.summons?.scenes?.[name]?.[i] ?? null })));
    return tokens.length ? { kind, tokens } : null;
  };

  /** What the stand-in may carry out for its hero: a touch spell for a familiar, an attack that is no spell for an echo. Pure. */
  M.deliverable = (kind, item, activity) => {
    if (!item || !activity || item.flags?.[M.ID]?.loan) return false;
    if (kind === "familiar") return item.type === "spell" && (activity.range?.units ?? item.system?.range?.units) === "touch" && activity.target?.affects?.type !== "self";
    if (kind !== "echo" || activity.type !== "attack" || activity.attack?.type?.classification === "spell") return false;
    return item.type === "weapon" || (item.type === "feat" && !!activity.attack?.type?.value);
  };

  /** Is this on the stand-in's sheet as well? Weapons in hand, spells ready to cast. Pure. */
  M.lendable = (kind, item) => {
    if (item?.type === "weapon" && !item.system?.equipped) return false;
    if (item?.type === "spell") {
      const s = item.system ?? {};
      if (item.flags?.dnd5e?.cachedFor) return false;
      if (Number(s.level) > 0 && (s.method ?? "spell") === "spell" && !Number(s.prepared ?? 1)) return false;
    }
    return list(item?.system?.activities).some((a) => M.deliverable(kind, item, a));
  };

  /** The copy a stand-in carries: how it reads, with nothing that could cost or apply anything by itself. Pure over item source data. */
  M.loanData = (src, { hero, item, note = "" }) => {
    const system = structuredClone(src.system ?? {});
    system.uses = { max: "", spent: 0, recovery: [] };
    if ("container" in system) system.container = null;
    if ("attunement" in system) system.attunement = "";
    if (src.type === "spell") { system.method = "atwill"; system.prepared = 2; }
    system.description = { ...system.description, value: `${note ? `<p><em>${note}</em></p>` : ""}${system.description?.value ?? ""}` };
    for (const a of Object.values(system.activities ?? {})) {
      a.consumption = { ...a.consumption, targets: [], spellSlot: false };
      a.effects = [];
      a.visibility = { level: { min: null, max: null }, requireAttunement: false, requireIdentification: false, requireMagic: false };
      if (a.uses) a.uses = { max: "", spent: 0, recovery: [] };
    }
    const data = { name: src.name, img: src.img, type: src.type, system, effects: [] };
    let sig = 7;
    for (const c of JSON.stringify(data)) sig = (sig * 31 + c.charCodeAt(0)) | 0;
    return { ...data, flags: { [M.ID]: { loan: { hero, item, sig } } } };
  };

  /** What to take off a stand-in's sheet and what to put on it, so it matches its hero. Pure. */
  M.loanPlan = (have, want) => {
    const key = (d) => { const l = d.flags[M.ID].loan; return `${l.hero}|${l.item}|${l.sig}`; };
    const wanted = new Map(want.map((d) => [key(d), d]));
    const drop = [];
    for (const i of have) { if (!i.flags?.[M.ID]?.loan) continue; if (!wanted.delete(key(i))) drop.push(i.id ?? i._id); }
    return { drop, add: [...wanted.values()] };
  };

  /** Every stand-in of this hero that is standing: [{kind, doc}]. */
  M.standIns = (hero) => {
    const out = new Map();
    if (!hero) return [];
    for (const effect of hero.effects ?? []) {
      const s = M.standInOf(effect);
      for (const t of s?.tokens ?? []) {
        const doc = (t.scene ? game.scenes.get(t.scene) : canvas.scene)?.tokens.get(t.id);
        if (doc) out.set(doc.uuid, { kind: s.kind, doc });
      }
    }
    // Summoned by dnd5e itself: the creature names the feature it came from.
    for (const doc of list(canvas.scene?.tokens)) {
      const origin = doc.actor?.flags?.dnd5e?.summon?.origin;
      if (!origin || out.has(doc.uuid) || !origin.startsWith(`${hero.uuid}.`)) continue;
      const kind = KINDS[fromUuidSync(origin.split(".Activity.")[0], { strict: false })?.system?.identifier];
      if (kind) out.set(doc.uuid, { kind, doc });
    }
    return [...out.values()];
  };

  // ---- the hero's own item, from the stand-in's spot ----
  // midi-qol lets an attack start from any token whose creature carries this flag. It is put there in memory only, for
  // the moment between choosing targets and the first roll: no effect is written, so none can be left behind.
  const lent = new Map(); // actor -> {timer}
  const lay = (actor) => { const f = (actor.flags["midi-qol"] ??= {}); ((f.rangeOverride ??= {}).attack ??= {}).all = 1; };
  const giveBack = (actor) => {
    const l = lent.get(actor);
    if (!l) return;
    clearTimeout(l.timer); lent.delete(actor);
    delete actor.prepareData;
    const f = actor.flags["midi-qol"]?.rangeOverride?.attack;
    if (f && !l.had) delete f.all;
  };
  const lend = (actor) => {
    giveBack(actor);
    const had = !!actor.flags["midi-qol"]?.rangeOverride?.attack?.all;
    actor.prepareData = function () { Object.getPrototypeOf(this).prepareData.call(this); lay(this); };
    lay(actor);
    lent.set(actor, { had, timer: setTimeout(() => giveBack(actor), 120000) });
  };
  const loans = new Map(); // hero uuid -> {pair}: what is on loan for a use not rolled yet
  const settle = (heroUuid) => { for (const a of loans.get(heroUuid) ?? []) giveBack(a); loans.delete(heroUuid); };
  const asked = new Map(); // hero uuid -> {item, token, at}: a copy was pressed, so the use starts from that token

  const say = (key, data) => ui.notifications?.info?.(M.t(`MARSHAL.Deliver.${key}`, data));
  // Spellwright asks for a level and starts the use again, so the same words can come twice in a row.
  let told = { text: "", at: 0 };
  const warn = (key, data) => { const text = M.t(`MARSHAL.Deliver.${key}`, data); if (told.text !== text || Date.now() - told.at > 6000) ui.notifications?.warn?.(text); told = { text, at: Date.now() }; };
  const reach = (activity, token, targets) => globalThis.MidiQOL.checkActivityRange(activity, token, targets, false)?.result;
  const near = (a, b) => { const d = globalThis.MidiQOL.computeDistance(a, b); return d >= 0 && d <= FAR; };
  const spent = (actor) => !!globalThis.MidiQOL.hasUsedReaction?.(actor);
  const touchEffects = (actor) => list(actor?.effects).filter((e) => e.flags?.[CPR]?.macros?.midi?.actor?.includes?.(TOUCH));

  /** midi-qol.preTargeting: a copy on a stand-in's sheet was pressed. False stops the copy; the hero's own plays instead. */
  M.onDeliverPress = async ({ activity, config }) => {
    const item = activity?.item, loan = item?.flags?.[M.ID]?.loan;
    if (!loan) {
      const hero = activity?.actor;
      if (!hero) return true;
      settle(hero.uuid);
      if (asked.get(hero.uuid)?.item !== item.id) asked.delete(hero.uuid);
      // Chris's Premades' "Touch" stays on the caster when the spell it was pressed for rolled no attack, and then stops
      // the next thing they do. It is only ever meant for a touch spell.
      if (on() && !M.deliverable("familiar", item, activity) && !item.flags?.[CPR]?.info?.identifier?.startsWith("findFamiliar")) for (const e of touchEffects(hero)) await e.delete();
      return true;
    }
    const hero = fromUuidSync(loan.hero, { strict: false });
    const own = hero?.items?.get(loan.item);
    const act = own?.system?.activities?.get(activity.id);
    const token = item.actor?.token;
    if (!act || !token) { warn("Gone", { item: item.name }); return false; }
    if (!hero.isOwner) { warn("NotYours", { hero: hero.name }); return false; }
    asked.set(hero.uuid, { item: own.id, token: token.uuid, at: Date.now() });
    act.use({ event: config?.event }).catch((err) => M.failed("deliver", err));
    return false;
  };

  /** midi-qol.preItemRoll: targets are chosen, nothing is spent yet. Decide where the hero's item starts from. */
  M.onDeliverStart = async ({ activity, token, config }) => {
    const hero = activity?.actor, workflow = config?.workflow, MQ = globalThis.MidiQOL;
    if (!hero || !workflow || !on() || !MQ?.checkActivityRange) return true;
    const ask = asked.get(hero.uuid);
    asked.delete(hero.uuid);
    const from = ask && ask.item === activity.item.id && Date.now() - ask.at < 120000 ? ask.token : null;
    const targets = workflow.targets;
    if (!targets?.size) return true;
    const own = token?.actor === hero ? token : hero.getActiveTokens?.()[0];
    if (!own) return true;
    // Chris's Premades' own Attack or Touch button is already at work. It refuses in silence, so say why.
    if (hero.flags["midi-qol"]?.rangeOverride?.attack?.all) {
      const reaches = canvas.tokens.ownedTokens.some((t) => t.actor?.flags?.["midi-qol"]?.rangeOverride?.attack?.all && reach(activity, t, targets) === "normal");
      if (!reaches) warn("NoneReach", { item: activity.item.name });
      return true;
    }
    if (!from && MQ.configSettings?.()?.optionalRules?.checkRange === "none") return true; // this table does not judge range
    const mine = reach(activity, own, targets);
    if (!from && mine === "normal") return true;
    const helpers = M.standIns(hero).filter((s) => s.doc.object && s.doc.parent === canvas.scene && M.deliverable(s.kind, activity.item, activity) && (!from || s.doc.uuid === from));
    if (!helpers.length) { if (from) { warn("Gone", { item: activity.item.name }); return false; } return true; }
    const no = { far: null, tired: null, long: null, short: null };
    let pick = null;
    for (const s of helpers) {
      const r = reach(activity, s.doc.object, targets);
      if (r === "dis") no.long ??= s;
      else if (r !== "normal") no.short ??= s;
      else if (s.kind === "familiar" && !near(own, s.doc.object)) no.far ??= s;
      else if (s.kind === "familiar" && spent(s.doc.actor)) no.tired ??= s;
      else { pick = s; break; }
    }
    if (!pick) {
      const why = no.tired ? "Tired" : no.far ? "Far" : no.long ? "Long" : "Short";
      if (from || (why !== "Short" && mine === "fail")) warn(why, { name: (no.tired ?? no.far ?? no.long ?? no.short).doc.name, hero: hero.name, item: activity.item.name });
      return !from;
    }
    const pair = [own.actor, pick.doc.actor];
    pair.forEach(lend);
    loans.set(hero.uuid, pair);
    workflow.marshalFrom = { kind: pick.kind, uuid: pick.doc.uuid };
    return true;
  };

  /** midi-qol.targetingComplete: the range has been judged. From here the use is drawn and rolled from the stand-in. */
  M.onDeliverSet = async (workflow) => {
    const f = workflow?.marshalFrom;
    if (!f) return;
    delete workflow.marshalFrom;
    settle(workflow.actor.uuid);
    const doc = fromUuidSync(f.uuid, { strict: false });
    if (!doc?.object) return;
    workflow.token = doc.object;
    await workflow.activity?.setupCanSeeSense?.({ workflow });
    say(f.kind === "familiar" ? "Familiar" : "Echo", { name: doc.name, item: workflow.item.name });
    if (f.kind === "familiar") await globalThis.MidiQOL.setReactionUsed(doc.actor);
  };

  /** midi-qol.RollComplete: the touch spell is delivered, so Chris's Premades' "Touch" is done, attack or not. */
  M.onDeliverDone = async (workflow) => {
    if (!workflow?.actor || !on() || !M.deliverable("familiar", workflow.item, workflow.activity)) return;
    for (const e of touchEffects(workflow.actor)) if (workflow.actor.effects.has(e.id)) await e.delete();
  };

  // ---- the copies on the stand-in's sheet, written by the active GM and only on the token's own creature ----
  M.dressStandIn = async (hero, { kind, doc }) => {
    const actor = doc.actor;
    if (!actor?.isToken) return;
    const want = on() ? list(hero.items).filter((i) => M.lendable(kind, i)).map((i) => M.loanData(i.toObject(), { hero: hero.uuid, item: i.id, note: M.escape(M.t(kind === "familiar" ? "MARSHAL.Deliver.NoteFamiliar" : "MARSHAL.Deliver.NoteEcho", { hero: hero.name })) })) : [];
    const plan = M.loanPlan(list(actor.items), want);
    if (plan.drop.length) await actor.deleteEmbeddedDocuments("Item", plan.drop);
    if (plan.add.length) await actor.createEmbeddedDocuments("Item", plan.add);
  };
  const due = new Set();
  let timer = null, queue = Promise.resolve();
  const dress = (hero) => {
    if (!hero || !game.users.activeGM?.isSelf) return;
    due.add(hero);
    clearTimeout(timer);
    // A summon writes its effect several times in a row, and a long rest touches many items at once.
    timer = setTimeout(() => {
      const now = [...due]; due.clear();
      queue = queue.then(async () => { for (const h of now) for (const s of M.standIns(h)) await M.dressStandIn(h, s); }).catch((err) => M.failed("deliver", err));
    }, 400);
  };
  M.dressAll = () => { for (const a of game.actors ?? []) if (M.standIns(a).length) dress(a); };

  M.registerDeliver = (g) => {
    // Both can stop a use: a failure in here must let it go on, so they answer true when anything goes wrong.
    const ask = (fn) => async (data) => { try { return await fn(data); } catch (err) { M.failed("deliver", err); return true; } };
    Hooks.on("midi-qol.preTargeting", ask((d) => M.onDeliverPress(d)));
    Hooks.on("midi-qol.preItemRoll", ask((d) => M.onDeliverStart(d)));
    Hooks.on("midi-qol.targetingComplete", async (workflow) => { await g("deliver", M.onDeliverSet)(workflow); });
    Hooks.on("midi-qol.RollComplete", (workflow) => { g("deliver", M.onDeliverDone)(workflow); });
    const byEffect = (effect) => { if (M.standInOf(effect)) dress(effect.parent?.documentName === "Item" ? effect.parent.actor : effect.parent); };
    Hooks.on("createActiveEffect", byEffect);
    Hooks.on("updateActiveEffect", byEffect);
    Hooks.on("createToken", (doc) => { const o = doc.actor?.flags?.dnd5e?.summon?.origin; if (o) dress(fromUuidSync(o.split(".Item.")[0], { strict: false })); });
    const byItem = (item) => { const a = item.parent; if (a?.documentName === "Actor" && !item.flags?.[M.ID]?.loan && ["weapon", "spell", "feat"].includes(item.type) && game.users.activeGM?.isSelf && M.standIns(a).length) dress(a); };
    for (const h of ["createItem", "updateItem", "deleteItem"]) Hooks.on(h, byItem);
    Hooks.on("canvasReady", () => M.dressAll());
  };
})();
