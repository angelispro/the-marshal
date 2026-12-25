globalThis.Marshal ??= {};

// 0.28.0: drawn spell animations. A spell with a drawing plays it on the map as it is cast, in the Gothic or the Nordic
// style, on every screen for itself. The drawings, their list and the engine that lays them on tokens sit in fx/spells
// and load a few seconds after the world does. Chris's Premades' and Automated Animations' own pictures of the same spell
// step aside for that cast; nothing saved on an item ever changes. A spell without a drawing is left alone.
(() => {
  const M = globalThis.Marshal;
  const MAX_TARGETS = 6, MAX_MANY = 8;
  const at = (file) => { try { return new URL(`./fx/spells/${file}`, globalThis.document.currentScript.src).href; } catch { return `/modules/the-marshal/scripts/fx/spells/${file}`; } };
  const LIST_URL = at("spells.js"), ENGINE_URL = at("engine.js"), SOUND_URL = at("sounds.js");
  let L = null, listing = null, E = null, engine = null, S = null;

  M.SPELL_STYLES = Object.freeze(["auto", "gothic", "nordic", "off"]);
  /** The style a setting value and a campaign give: "gothic", "nordic", or null when the drawings are off. Pure. */
  M.spellStyleFor = (choice = "auto", campaign = null) => (choice === "off" ? null : choice === "gothic" || choice === "nordic" ? choice : campaign === "raiders" ? "nordic" : "gothic");
  M.spellStyle = () => M.spellStyleFor(M.setting("spellStyle") ?? "auto", M.campaignNow());
  /** The older module that held these drawings plays them itself while it is on, so nothing is drawn twice. */
  M.spellsElsewhere = () => !!globalThis.game?.modules?.get?.("spell-scenes")?.active;
  /** Whether this table draws spells. */
  M.spellsOn = () => !M.spellsElsewhere() && M.spellStyle() !== null;

  M.SPELL_DETAIL = Object.freeze(["full", "light", "off"]);
  /** How much of a drawn spell this screen shows: "full", "light" or "off". */
  M.spellDetail = () => { const v = M.setting("spellDetail"); return M.SPELL_DETAIL.includes(v) ? v : "full"; };
  /** How loud the spell sounds are on this screen: 1 is as made, 0 is silent. */
  M.spellLoud = () => { const v = Number(M.setting("spellVolume")); return Number.isFinite(v) ? Math.max(0, Math.min(150, v)) / 100 : 1; };

  /** The list of drawn spells, read once. */
  M.spellList = () => (listing ??= Promise.all([import(LIST_URL), import(SOUND_URL)]).then(([m, s]) => { S = s; return (L = m); }).catch((err) => { listing = null; throw err; }));
  M.spellEngine = () => (engine ??= import(ENGINE_URL).then((m) => (E = m)).catch((err) => { engine = null; throw err; }));
  const token = (id) => (id ? globalThis.canvas?.tokens?.get(id) ?? null : null);

  /** The drawing for an item: its id, or null. Eldritch Blast stays with Marshal's own beams while they are on. */
  M.spellIdOf = (item) => {
    if (!L || item?.type !== "spell") return null;
    if (M.blastOn?.() && M.blastParts?.(item)) return null;
    return L.sceneFor(item.name);
  };

  /** The files behind a sound: itself when it is a path, what Sequencer knows a key as, or none when the module that brings it is off. */
  const filesOf = (file) => {
    if (file.startsWith("modules/")) return globalThis.game?.modules?.get?.(file.split("/")[1])?.active ? [file] : [];
    const db = globalThis.Sequencer?.Database;
    if (!db?.entryExists?.(file)) return [];
    return [db.getEntry(file, { softFail: true })].flat(Infinity).flatMap((e) => e?.getAllFiles?.() ?? e?.file ?? []).flat(Infinity).filter((f) => typeof f === "string");
  };
  const heard = new Map(), AGAIN = 300;   // a drawing -> when it was last heard: one cast that draws it many times sounds once
  /** The short sound of a drawing, on this screen only. The sounds belong to PSFX and 5e Animations; without them it is silent. */
  M.spellSound = (id, seen = true) => {
    const snd = S?.soundFor(id), now = Date.now();
    if (!snd || !seen || M.setting("spellSounds") === false || !globalThis.Sequence || now - (heard.get(id) ?? -AGAIN) < AGAIN) return false;
    const loud = M.spellLoud();
    if (!loud) return false;
    const files = filesOf(snd.file), file = files[Math.floor(Math.random() * files.length)];
    if (!file) return false;
    heard.set(id, now);
    const ms = (s) => Math.round(s * 1000), play = () => {
      try { new Sequence({ moduleName: M.ID, softFail: true }).sound().file(file).volume(Math.min(1, snd.volume * loud)).timeRange(ms(snd.from), ms(snd.from + snd.keep)).fadeInAudio(40).fadeOutAudio(Math.min(500, ms(snd.keep) / 3)).locally().play(); } catch (err) { console.warn("Marshal | spell sound", err); }
    };
    // Fetched at once, so that a first cast is not late.
    try { globalThis.foundry?.audio?.AudioHelper?.preloadSound?.(file)?.catch?.(() => {}); } catch { /* it is fetched as it plays */ }
    if (snd.wait > .02) setTimeout(play, ms(snd.wait)); else play();
    return true;
  };
  /** Whether this screen may see any of it: a creature hidden from a player is not heard either. Pure. */
  M.spellSeen = (jobs, caster = null) => jobs.some((j) => !j.target || j.target.visible) || !!caster?.visible;

  /** Free JB2A clips under the drawing, on this screen only, when Sequencer and the clip are both there. */
  function under(id, style, where) {
    const { Sequence, Sequencer } = globalThis;
    if (!Sequence || !Sequencer?.Database) return;
    const grid = canvas.grid?.size || 100;
    for (const row of L.clipsFor(id, style)) {
      const [key, wait, squares, opacity] = row;
      if (!Sequencer.Database.entryExists(key)) continue;
      for (const p of L.clipSpots(row, { ...where, unit: grid / 110 * (L.SPELLS[id].scale ?? 1) })) {
        try { new Sequence({ moduleName: M.ID, softFail: true }).effect().file(key).atLocation({ x: p.x, y: p.y }).delay((wait + p.later) * 1000).size(squares * grid).opacity(opacity).belowTokens().locally().play(); } catch (err) { console.warn("Marshal | spells", err); }
      }
    }
  }

  /** Which drawings a cast needs: one each, one over everyone, or one at a place. Pure but for the tokens' own places. */
  M.spellJobs = (spec, { caster = null, targets = [], point = null, shape = null, shots = 0 } = {}, fromMiddle = (c) => c.map((_, i) => i)) => {
    const how = spec.at;
    const T = how === "self" ? [caster].filter(Boolean) : how === "around" ? targets.filter((t) => t !== caster) : how === "bolts" ? targets
      : how === "many" ? fromMiddle(targets.map((t) => t.center)).slice(0, MAX_MANY).map((i) => targets[i]) : targets.slice(0, MAX_TARGETS);
    const jobs = how === "around" ? [{ point: caster?.center ?? point, others: T, caster }]
      : how === "chain" || how === "many" || how === "bolts" ? [{ target: T[0], point: T[0] ? undefined : point, others: T.slice(1), caster, shots }]
      : how !== "target" && how !== "self" ? [{ point: point ?? T[0]?.center, shape, caster }]
      : !T.length && point ? [{ point, caster }]
      : T.map((target, i) => ({ target, caster, still: i > 0 }));
    return { T, jobs: jobs.filter((j) => j.point || j.target) };
  };

  /** Draws a cast on this screen. Every player's own screen does this for itself. */
  M.spellLocal = async ({ id, style, scene, caster, targets = [], point = null, shape = null, shots = 0, kept = false } = {}) => {
    if (!M.spellsOn() || M.calm() || !M.fxLiveOk() || M.spellDetail() === "off" || scene !== canvas.scene?.id) return false;
    await M.spellList();
    const spec = Object.hasOwn(L.SPELLS, id ?? "") ? L.SPELLS[id] : null;
    if (!spec) return false;
    const theme = style === "nordic" ? "nordic" : "gothic", light = M.spellDetail() === "light";
    // A teleport waits for the token itself to be moved (M.onSpellMoved).
    if (spec.at === "jump") {
      for (const k of spec.aimed ? (Array.isArray(targets) ? targets : []) : [caster]) if (token(k)) armed.set(k, { id, style: theme, kept: !!kept, until: Date.now() + ARMED });
      return true;
    }
    if (spec.at === "wall" && shape?.kind === "circle" && shape.r) {
      await M.spellEngine(); await E.load?.();
      M.spellSound(id);
      for (const q of L.ringWalls(shape)) E.play(id, theme, { point: q.mid, shape: q, caster: token(caster), light }).catch((err) => console.warn("Marshal | spells", err));
      return true;
    }
    const { T, jobs } = M.spellJobs(spec, { caster: token(caster), targets: (Array.isArray(targets) ? targets : []).map(token).filter(Boolean), point, shape, shots }, L.fromMiddle);
    if (!jobs.length) return false;
    await M.spellEngine(); await E.load?.();
    if (scene !== canvas.scene?.id) return false;
    M.spellSound(id, M.spellSeen(jobs, token(caster)));
    if (!light) under(id, theme, { spots: jobs.map((j) => j.point ?? j.target.center), targets: T.map((t) => t.center), line: shape?.b ? shape : null });
    for (const j of jobs) E.play(id, theme, { ...j, light }).catch((err) => console.warn("Marshal | spells", err));
    return true;
  };

  // Teleports: a token on its way -> the drawing waiting for it. Two minutes, for a table that takes its time over where to land.
  const ARMED = 120000, armed = new Map();
  /** The drawing for a token that was just moved: the teleport waiting for it, or its return from a Blink. Pure. */
  M.jumpOf = (waiting, { pasted = false, away = false, now = 0 } = {}) => {
    if (waiting && now < waiting.until && (pasted || !waiting.kept)) return { id: waiting.id, style: waiting.style };
    return pasted && away ? { id: L?.SPELLS.blink?.back ?? "blinkback", style: null } : null;
  };
  /** updateToken, on every screen: a teleporting token is drawn from where it stood to where it stands. */
  M.onSpellMoved = async (doc, change, options) => {
    if (!L || !("x" in (change ?? {}) || "y" in (change ?? {})) || doc.parent?.id !== globalThis.canvas?.scene?.id) return;
    // Chris's Premades sets a teleported token down as a paste; for its spells a plain walk is never taken for the jump.
    const pasted = options?.isPaste === true, wait = armed.get(doc.id);
    const gone = pasted ? null : doc.actor?.effects?.find((e) => e.flags?.["chris-premades"]?.blinkItem), back = !!gone;   // Foundry 14
    const away = back || pasted && !!doc.actor?.effects?.some((e) => e.flags?.["chris-premades"]?.info?.identifier === "blinkBlinkedAway");
    if (!pasted && !wait && !back) return;
    const jump = M.jumpOf(wait, { pasted: pasted || back, away, now: Date.now() }), was = options?.marshalFrom;
    if (!jump || !was) return;
    armed.delete(doc.id);
    if (back && gone.flags.cat && M.spellsOn()) { M.hushSpell({ cat: gone.flags.cat }); M.unhushSpell({ cat: gone.flags.cat }, 5000); }   // its own picture of the return
    if (!M.spellsOn() || M.calm() || !M.fxLiveOk() || M.spellDetail() === "off") return;
    const target = token(doc.id), g = canvas.grid?.size || 100, mid = (p) => ({ x: p.x + (doc.width ?? 1) * g / 2, y: p.y + (doc.height ?? 1) * g / 2 });
    if (!target) return;
    const from = mid(was), point = mid({ x: change.x ?? doc.x, y: change.y ?? doc.y });
    if (Math.hypot(point.x - from.x, point.y - from.y) < g / 2) return;
    await M.spellEngine(); await E.load?.();
    M.spellSound(jump.id, target.visible);
    E.play(jump.id, jump.style ?? M.spellStyle(), { target, from, point, light: M.spellDetail() === "light" }).catch((err) => console.warn("Marshal | spells", err));
  };
  /** Waits until a token that is about to change size has done so: a drawing begun in the middle would hold it at its old one. */
  const settled = async (t) => {
    const pause = (ms) => new Promise((r) => setTimeout(r, ms)), wide = () => t.mesh?.width ?? 0, size = () => `${t.document?.width} ${t.document?.texture?.scaleX} ${Math.round(wide())}`, was = size();
    for (let i = 0; i < 25 && size() === was; i++) await pause(100);
    await pause(100);
    for (let i = 0, last = -1; i < 14 && wide() !== last; i++) { last = wide(); await pause(150); }
  };
  /** The spell an effect came from: through the step that left it, or the concentration it hangs on. */
  const itemBehind = (effect) => {
    let q = effect;
    try { for (let i = 0; q && q.documentName !== "Item" && i < 5; i++) q = q.origin ? fromUuidSync(q.origin) : q.item ?? q.parent; } catch { return null; }
    return q?.documentName === "Item" ? q : null;
  };
  /** createActiveEffect, on every screen: the answer to a question Chris's Premades asked after the cast (Enlarge or Reduce). */
  M.onSpellEffect = async (effect) => {
    // On Foundry 14 nothing is asked: the effect itself is marked enlarge or reduce.
    const f = effect?.flags?.["chris-premades"], mark = effect?.flags?.cat?.identifier;
    if (!L || (!f && !mark) || effect.parent?.documentName !== "Actor" || !globalThis.canvas?.scene) return;
    const id = Object.keys(L.SPELLS).find((k) => L.SPELLS[k].asks && (f?.[L.SPELLS[k].asks] || (mark && (mark === k || mark === L.SPELLS[k].other?.id))));
    if (!id || !M.spellsOn()) return;
    const pick = String(f?.[L.SPELLS[id].asks]?.selection ?? mark ?? ""), t = effect.parent.getActiveTokens()[0];
    let src = null; try { src = fromUuidSync(effect.origin)?.actor?.getActiveTokens?.()[0] ?? null; } catch { /* the spell is out of reach */ }
    if (!t) return;
    // On 14 the effect looks its picture up on the caster's own copy of the spell, on whichever screen runs it.
    const own = mark ? premade(itemBehind(effect)) : null; if (own?.cat) { M.hushSpell(own); M.unhushSpell(own); }
    await settled(t);
    await M.spellLocal({ id: L.castPlan(id, { name: pick }).scene ?? id, style: M.spellStyle(), scene: canvas.scene.id, caster: src?.id ?? null, targets: [t.id] });
  };

  /** Draws it here and tells the other screens. */
  const send = (data) => { game.socket.emit(M.SOCKET, { type: "spell", ...data }); M.guard("spellLooks", M.spellLocal)(data); return true; };

  /** Every template a midi cast placed. */
  const templatesOf = (w) => {
    const all = [...(w.templateUuids ?? [])].map((u) => fromUuidSync(u)).filter(Boolean);
    return all.length ? all : w.template ?? (w.templateUuid ? fromUuidSync(w.templateUuid) : null);
  };

  /** The level cantrips grow by: a character's level, a creature's spellcasting level, else its challenge rating. Pure. */
  M.spellLevelOf = (actor) => { const q = actor?.system ?? {}; return Number(actor?.type === "character" ? q.details?.level : q.attributes?.spell?.level || q.details?.cr) || 0; };
  /** Chris's Premades' own data on a spell. On Foundry 14 it lives with the CAT module instead; then this is { cat }. */
  const premade = (item) => item?.flags?.["chris-premades"] ?? (item?.flags?.cat?.automation?.source === "chris-premades" ? { cat: item.flags.cat } : null);
  // The saved mark: while a spell lasts, an effect shows its hidden steps to the player.
  const followUp = (activity) => (activity?._source ?? activity)?.flags?.cat?.hidden === true;
  /** What this step of a spell draws (castPlan in fx/spells/spells.js). slot: the slot it was cast with. */
  const planOf = (item, activity, slot) => {
    const ids = item?.flags?.["chris-premades"]?.activityIdentifiers ?? {}, key = Object.keys(ids).find((k) => ids[k] === activity?.id) ?? null;
    const id = L.sceneFor(item.name), step = premade(item)?.cat ? L.stepOf(id, item.name, { name: activity?.name ?? "", hidden: followUp(activity), more: [...(item.system?.activities ?? [])].some(followUp) }) : null;
    if (step?.skip) return step;
    const dice = item?.flags?.[M.ID]?.blastCopy ? Number(activity?.damage?.parts?.[0]?.number) || 1 : 0;
    return L.castPlan(id, { key: step ? step.key : key, name: activity?.name, dice, level: M.spellLevelOf(item.actor), slot: Number(slot) || item.system?.level || 1 });
  };
  const lastHit = new Map();   // caster id and spell -> the last creature it reached, for one that leaps on

  /** The caster's screen tells the others. Returns whether the spell has a drawing. */
  M.announceSpell = (item, caster, targets, template, activity = null, slot = 0) => {
    const base = M.spellsOn() ? M.spellIdOf(item) : null;
    if (!base || !globalThis.canvas?.scene) return false;
    const pre = premade(item), kept = !!pre && (!pre.cat || L.SPELLS[base].at !== "jump");
    const plan = planOf(item, activity, slot);
    if (plan.skip || (L.SPELLS[base].asks && kept)) return true;
    const id = plan.scene ?? base, spec = L.SPELLS[id];
    // A smite cast on yourself is drawn by the blow that carries it (M.onSpellHit). Only Chris's Premades leaves the effect that blow is known by.
    if (spec.strike && pre && [...targets].every((t) => t === caster || t.id === caster?.id)) return true;
    const from = plan.leap ? lastHit.get(caster?.id + id) : null;
    // Several templates (Meteor Swarm has four): the drawing stands in the middle of them.
    const perFoot = (canvas.grid?.size || 100) / (canvas.scene.grid?.distance || 5);
    const shapes = [template ?? []].flat().map((t) => L.shapeOf(t?.document ?? t, perFoot)).filter(Boolean);
    // Chris's Premades lays some walls as a region and takes the template away: the first of its regions is the wall itself.
    if (!shapes.length && kept && spec.at === "wall") {
      const wall = canvas.scene.regions?.find((r) => Object.values(r.flags?.["chris-premades"] ?? {}).some((q) => q?.origin === item.uuid) || r.flags?.dnd5e?.item === item.uuid), s = wall && L.regionShape(wall.shapes?.[0]);
      if (s) shapes.push(s);
    }
    const mean = (k) => shapes.reduce((n, q) => n + q.mid[k], 0) / shapes.length;
    const data = { id, style: M.spellStyle(), scene: canvas.scene.id, caster: caster?.id ?? null, targets: [...targets].map((t) => t.id), point: shapes.length ? { x: mean("x"), y: mean("y") } : null, shape: shapes[0] ?? null, shots: plan.shots, kept, from };
    if (spec.at === "jump") return spec.aimed && !data.targets.length ? false : send(data);
    // Chris's Premades asks where a summoned creature lands: it is drawn there as it arrives (M.onSpellArrival), else at the end of the cast.
    if (spec.comes && kept && caster && !data.point) { coming.set(caster.id, data); return true; }
    return M.sendSpell(data, spec, caster);
  };
  const coming = new Map();   // caster id -> a summoning on its way
  /** createToken, on every screen; only the caster's has one waiting. */
  M.onSpellArrival = (doc) => {
    if (!coming.size || doc?.parent?.id !== globalThis.canvas?.scene?.id) return;
    const by = doc.actor?.flags?.["chris-premades"]?.summons?.control?.actor ?? doc.actor?.flags?.cat?.summon?.owner;
    const at = [...coming.keys()].find((k) => by && (token(k)?.actor?.uuid === by || token(k)?.document?.baseActor?.uuid === by));
    if (!at) return;
    const data = coming.get(at), g = canvas.grid?.size || 100;
    coming.delete(at);
    send({ ...data, targets: [], point: { x: doc.x + (doc.width ?? 1) * g / 2, y: doc.y + (doc.height ?? 1) * g / 2 } });
  };
  /** Gives a cast its place and draws it for everyone. */
  M.sendSpell = (data, spec, caster) => {
    const id = data.id, from = data.from;
    delete data.from;
    // A blow that is cast on yourself before it lands is still drawn on the enemy.
    if (spec.foe && caster && data.targets.every((k) => k === caster.id)) data.targets = [...game.user.targets].map((t) => t.id).filter((k) => k !== caster.id);
    if (spec.leap && caster && data.targets.length) lastHit.set(caster.id + id, data.targets[0]);
    if (from && from !== data.targets[0] && token(from)) data.caster = from;
    if (!data.targets.length && !data.point && spec.at !== "around") {
      if (!caster) return false;
      // Nobody and nowhere was picked: a spell on people falls on the caster, a spell on a place opens beside them.
      if (["target", "self", "many"].includes(spec.at) && !spec.foe) data.targets = [caster.id];
      else {
        const g = canvas.grid?.size || 100, d = canvas.dimensions?.sceneRect, side = d && caster.center.x + 4 * g > d.x + d.width ? -1 : 1;
        data.point = { x: caster.center.x + 2.5 * g * side, y: caster.center.y };
      }
    }
    return send(data);
  };

  /** For macros: plays a spell for everyone on this map. targets: tokens; point or shape: a spot or a placed area. */
  M.castSpellLook = async (name, { caster = null, targets = [], point = null, shape = null, shots = 0, style } = {}) => {
    await M.spellList();
    const id = Object.hasOwn(L.SPELLS, name) ? name : L.sceneFor(name);
    if (!id || !M.spellsOn() || !globalThis.canvas?.scene) return false;
    return send({ id, style: style ?? M.spellStyle(), scene: canvas.scene.id, caster: caster?.id ?? null, targets: targets.map((t) => t.id), point: point ?? shape?.mid ?? null, shape, shots: shots || (L.SPELLS[id].volley ? L.castPlan(id, { level: M.spellLevelOf(caster?.actor) }).shots : 0) });
  };

  // ---- Hooks (main.js) ----
  const QUIET = 2000, hushed = new WeakMap();   // a spell's Chris's Premades flags -> what its Play Animation was, and the timer that puts it back
  /** Its switch is read at different points of a cast, some after the roll is done, so it stays off until a moment after the end. */
  const NONE = { source: "none", identifier: "none" }, OWN = ["animation", "areaAnimation", "teleportAnimation", "advancedAnimation", "selectLocationsAnimation", "moveAnimation", "giantAnimation", "celestialAnimation", "feyAnimation", "fiendAnimation"];
  /** The Foundry 14 pictures of a spell, all set to none, in the loaded item only. */
  M.quietCat = (cat) => {
    const none = Object.fromEntries(OWN.map((k) => [k, NONE])), cp = cat.genericConfig?.["chris-premades"] ?? {};
    // Every rule it runs, named or not: one that says nothing about its picture falls back on one of its own.
    const rules = new Set([...Object.keys(cp), "spellAnimation", ...Object.values(cat.macros ?? {}).flat().filter((q) => q?.source === "chris-premades").map((q) => q.identifier)]);
    return { config: { ...cat.config, ...none, playAnimation: false }, genericConfig: { ...cat.genericConfig, "chris-premades": Object.fromEntries([...rules].map((k) => [k, { ...cp[k], ...none }])) } };
  };
  const hushCat = (cat) => {
    const was = hushed.get(cat);
    if (was) { clearTimeout(was.timer); was.timer = null; return; }
    hushed.set(cat, { config: cat.config, generic: cat.genericConfig, timer: null });
    Object.assign(cat, M.quietCat(cat));
  };
  M.hushSpell = (f) => {
    if (f.cat) return hushCat(f.cat);
    const was = hushed.get(f);
    if (was) { clearTimeout(was.timer); was.timer = null; return; }
    if (f.config?.playAnimation === false) return;
    hushed.set(f, { config: f.config, own: f.config ? "playAnimation" in f.config : false, timer: null });
    (f.config ??= {}).playAnimation = false;
  };
  M.unhushSpell = (f, after = QUIET) => {
    if (f.cat) {
      const cat = f.cat, was = hushed.get(cat);
      if (!was) return;
      clearTimeout(was.timer);
      was.timer = setTimeout(() => { hushed.delete(cat); if (was.config) cat.config = was.config; else delete cat.config; if (was.generic) cat.genericConfig = was.generic; else delete cat.genericConfig; }, after);
      return;
    }
    const was = hushed.get(f);
    if (!was) return;
    clearTimeout(was.timer);
    was.timer = setTimeout(() => { hushed.delete(f); if (was.own) f.config.playAnimation = true; else if (was.config) delete f.config.playAnimation; else delete f.config; }, after);
  };
  /** Chris's Premades' own picture of the spell steps aside for this cast on this screen; the saved item is never changed. */
  M.onSpellTargeting = (workflow) => {
    const f = premade(workflow?.item);
    const id = f && M.spellsOn() ? M.spellIdOf(workflow.item) : null;
    if (!id) return;
    M.hushSpell(f);
    const step = f.cat && workflow.activity?.flags?.cat; if (step) M.hushSpell({ cat: step });   // on 14 a step can have a picture too
    // Thunder Step moves its caster before the first roll, so a teleport is made ready here.
    if (L.SPELLS[id].at === "jump") M.onSpellRoll(workflow);
  };
  M.onSpellDone = (workflow) => {
    // Nothing came of the summoning (no creature picked, or none to pick): the spell is still drawn.
    const c = workflow?.token, data = c ? coming.get(c.id) : null;
    if (data && L?.sceneFor(workflow.item?.name) === data.id) { coming.delete(c.id); M.sendSpell(data, L.SPELLS[data.id], c); }
    const f = premade(workflow?.item); if (f) M.unhushSpell(f);
    const step = f?.cat && workflow.activity?.flags?.cat; if (step) M.unhushSpell({ cat: step });
  };
  /** preCreateActiveEffect: on Foundry 14 an effect can bring a picture of its own; one left by a drawn spell comes without it. */
  M.onSpellEffectMade = (effect) => {
    if (!L || !effect?.flags?.cat?.animation || effect.flags.cat.noAnimation || !M.spellsOn()) return;
    const q = itemBehind(effect);
    if (premade(q) && M.spellIdOf(q)) effect.updateSource({ "flags.cat.noAnimation": true });
  };
  const spent = new Set();   // effects whose smite has been drawn
  /** A weapon hit: the smites waiting on the attacker are drawn on the creature it struck. */
  M.onSpellHit = (workflow) => {
    if (!L || workflow?.item?.type !== "weapon" || !workflow.targets?.size || !workflow.actor || !globalThis.canvas?.scene || !M.spellsOn()) return;
    const act = workflow.activity?.actionType ?? workflow.item.system?.actionType ?? "", kind = act.startsWith("m") ? "melee" : act.startsWith("r") ? "ranged" : null;
    if (!kind) return;
    const waiting = workflow.actor.effects.map((e) => ({ name: e.name, uuid: e.uuid, used: e.disabled || Object.values(e.flags?.["chris-premades"] ?? {}).some((q) => q?.used === true) }));
    for (const { id, uuid } of L.struckBy(waiting, kind, spent)) {
      const at = [...(workflow.hitTargets ?? [])][0] ?? (L.SPELLS[id].misses ? [...workflow.targets][0] : null);
      if (!at) continue;
      spent.add(uuid); M.castSpellLook(id, { caster: workflow.token, targets: [at] });
    }
  };
  /** Whether an effect was left by a drawn spell under another name ("Blessed" from Bless). Conditions keep their markers. */
  const leftBy = (effect) => {
    if (CONFIG.statusEffects.some((q) => effect.name === q.name || effect.name === game.i18n.localize(q.name ?? ""))) return false;
    try { return !!L.sceneBehind(effect, fromUuidSync); } catch { return false; }
  };
  /** Drawn once Chris's Premades has asked its questions (which targets, for one) and before the first roll. */
  M.onSpellRoll = (workflow) => {
    if (!workflow || workflow.aborted || workflow.marshalSpell) return;
    if (M.announceSpell(workflow.item, workflow.token, workflow.targets ?? [], templatesOf(workflow), workflow.activity, workflow.castData?.castLevel ?? workflow.itemLevel)) workflow.marshalSpell = true;
  };
  /** Without midi-qol: as the spell is used. */
  M.onSpellUsed = (activity, usage, results) => {
    if (game.modules.get("midi-qol")?.active) return;
    M.announceSpell(activity?.item, activity?.actor?.getActiveTokens?.()[0], game.user.targets, results?.templates, activity, usage?.spell?.slot ? activity.actor?.system?.spells?.[usage.spell.slot]?.level : 0);
  };
  /** Automated Animations stands aside for a spell that has a drawing, and for the effect it leaves. */
  M.onSpellAnimation = (data) => {
    const i = data?.item;
    if (!L || !i || !M.spellsOn()) return;
    if (i.type === "spell" ? M.spellIdOf(i) : i.documentName === "ActiveEffect" && (L.sceneForEffect(i.name) || leftBy(i))) data.stopWorkflow = true;
  };
  M.spellsStop = () => { try { E?.stopAll(); } catch (err) { console.warn("Marshal | spells", err); } };
  /** At ready: the list first, so the first cast is known; the drawings a little later, out of the way of loading. */
  M.spellsReady = async () => {
    // Until 0.37.0 the choice was only on or off: a screen that had it off stays off.
    if (M.setting("spellLooks") === false) { await game.settings.set(M.ID, "spellDetail", "off"); await game.settings.set(M.ID, "spellLooks", true); }
    if (M.spellsElsewhere()) {
      if (game.user.isGM) ui.notifications?.info?.(M.t("MARSHAL.Spells.Elsewhere"));
      return;
    }
    await M.spellList();
    if (M.spellDetail() === "off" || M.calm() || !M.spellsOn()) return;
    setTimeout(() => M.spellEngine().then((m) => m.load()).then(() => M.spellsWarm(game.combat)).catch((err) => M.failed("spellLooks", err)), 4000);
  };

  // 0.38.0: the art is got ready before the fight. The first time a drawing plays, its art is painted and handed to the
  // graphics card, which can be felt as a hitch; done as the creatures join the tracker, nobody notices.
  const MAX_WARM = 40;
  /** The drawings the creatures of a fight can cast, each once: prepared spells and cantrips before the rest. Pure but for the list. */
  M.spellsOf = (actors) => {
    const first = new Set(), rest = new Set();
    for (const a of actors) for (const i of a?.items ?? []) {
      const id = i.type === "spell" ? M.spellIdOf(i) : null;
      if (id) (i.system?.level === 0 || Number(i.system?.prepared ?? i.system?.preparation?.prepared ?? 1) ? first : rest).add(id);
    }
    return [...new Set([...first, ...rest])].slice(0, MAX_WARM);
  };
  let warming = null, again = null;
  M.spellsWarm = async (combat) => {
    if (!combat || !M.spellsOn() || M.calm() || !M.fxLiveOk() || M.spellDetail() === "off") return 0;
    if (warming) { again = combat; return 0; }
    let n = 0;
    warming = (async () => {
      await M.spellList(); await M.spellEngine();
      const theme = M.spellStyle();
      await E.warmTokens([...combat.combatants].map((c) => c.token?.object).filter(Boolean));
      for (const id of M.spellsOf([...combat.combatants].map((c) => c.actor))) { if (M.spellDetail() === "off" || !globalThis.canvas?.ready) break; if (await E.warm(id, theme)) n++; }
    })();
    try { await warming; } finally { warming = null; }
    if (again) { const next = again; again = null; n += await M.spellsWarm(next); }
    return n;
  };
  /** The last fight on this map is over: its art may go. */
  M.onSpellFightOver = () => { if (![...(game.combats ?? [])].some((c) => !c.scene || c.scene.id === globalThis.canvas?.scene?.id)) E?.letGo(); };
  let soon = null;
  /** A creature joined the tracker: once the last of them is in, their spells are got ready. */
  M.onSpellJoin = (combatant) => {
    const combat = combatant?.combat ?? combatant?.parent;
    if (!combat || combat.scene && combat.scene.id !== globalThis.canvas?.scene?.id) return;
    clearTimeout(soon); soon = setTimeout(() => M.guard("spellLooks", M.spellsWarm)(combat), 1500);
  };
  M.spellsApi = () => ({ play: M.castSpellLook, list: async () => Object.keys((await M.spellList()).SPELLS), stop: M.spellsStop, count: () => E?.count?.() ?? 0 });
})();
