globalThis.Marshal ??= {};

// 0.36.0: paladin auras without the drag (measured on the owner's table 2026-12-22: every aura edge crossed froze the
// screen 60 to 290 ms, because an effect was written to the creature and taken off again). Four auras: Protection, the
// Sentinel (Oath of the Watchers), Courage and the Executioner.
//   - The rules: nothing is ever written. Whoever rolls, their screen looks at where the tokens stand and adds the bonus to
//     that one roll. Courage stops the frightened effect as it is about to land.
//   - Other modules' copies of these four (Chris's Premades, Aura Effects, Active Auras) are stopped before they are saved.
//     No item, feature or source effect is changed, so with the switch off everything is as it was. A copy that is there
//     anyway (or a bonus the character already has from its own effect) always wins: nothing counts twice.
//   - The look: small clasps on the token's rim (scripts/fx/aura/aura-marks.js), the owner's pick G, 2026-12-23.
(() => {
  const M = globalThis.Marshal;
  const ATTACKS = ["mwak", "rwak", "msak", "rsak"];

  // ---- Pure ----

  /** The four auras, in the order of their places on the rim (top, right, bottom, left). keys: what each may change. */
  M.AURAS = Object.freeze({
    protection: { at: 0, name: "aura of protection", keys: ["system.bonuses.abilities.save"], ids: ["auraOfProtectionAura"] },
    sentinel: { at: 1, name: "aura of the sentinel", keys: ["system.attributes.init.bonus"], ids: ["auraOfTheSentinelAura"] },
    courage: { at: 2, name: "aura of courage", keys: ["system.traits.ci.value"], ids: ["auraOfCourageAura"] },
    executioner: { at: 3, name: "aura of the executioner", keys: ["system.bonuses.All-Attacks", ...ATTACKS.map((t) => `system.bonuses.${t}.attack`)], ids: [] }
  });
  /** Which of the four a name means, or null: "Aura of Courage (10 ft.)" and "Aura of the Sentinel - Constant" too. Pure. */
  M.auraKind = (name) => {
    const n = String(name ?? "").replace(/\s*(?:[([]|\s[-–:]\s).*$/, "").trim().toLowerCase();
    return Object.keys(M.AURAS).find((k) => M.AURAS[k].name === n) ?? null;
  };
  /** An effect's changes, wherever Foundry keeps them; Aura Effects puts them aside when the source itself does not get them. Pure. */
  const changesOf = (e) => { for (const l of [e?.changes, e?.system?.changes, e?.system?.stashedChanges]) { const a = [...(l ?? [])]; if (a.length) return a; } return []; };
  /** Whether an effect changes this aura's own numbers and nothing else. Pure. */
  M.auraOnly = (e, kind) => { const c = changesOf(e); return c.length > 0 && c.every((x) => M.AURAS[kind].keys.includes(x.key)); };
  /** The aura an effect another module laid on a creature is a copy of, or null. Pure. */
  M.auraCopy = (e) => {
    const f = e?.flags ?? {}, cpr = f["chris-premades"];
    if (!(cpr?.aura || f.auraeffects?.fromAura || f.ActiveAuras?.applied)) return null;
    const id = cpr?.info?.identifier;
    return Object.keys(M.AURAS).find((k) => M.AURAS[k].ids.includes(id)) ?? M.auraKind(e.name);
  };
  /** An aura effect from an old Chris's Premades: only notes to itself, which today's version no longer reads. Pure. */
  const oldNotes = (e) => { const c = changesOf(e); return c.length > 0 && c.every((x) => String(x.key).startsWith("flags.chris-premades.aura.")); };
  /** The effect that makes another module spread an aura (Aura Effects' own type, or an Active Auras source), or null. Pure. */
  M.auraSource = (actor, kind) => {
    const all = [...(actor?.effects ?? []), ...[...(actor?.items ?? [])].flatMap((i) => [...(i.effects ?? [])])];
    return all.find((e) => !e.disabled && !oldNotes(e) && (e.type === "auraeffects.aura" || e.flags?.ActiveAuras?.isAura) && M.auraKind(e.system?.overrideName || e.name) === kind) ?? null;
  };
  /** Whether that source is one Marshal can stand in for: a plain bonus to allies, with no script of its own. Pure. */
  M.auraPlain = (src, kind) => {
    if (!src) return true;
    if (!M.auraOnly(src, kind)) return false;
    if (src.type !== "auraeffects.aura") {
      // Active Auras can narrow an aura (a creature type, an alignment, only on the turn, once, its own check): those stay with it.
      const f = src.flags?.ActiveAuras ?? {}, set = (v) => (typeof v === "string" ? !!v.trim() : !!v);
      return !["customCheck", "type", "alignment", "hostile", "onlyOnce", "Paused", "wildcard", "extra"].some((k) => set(f[k])) && String(f.aura || "Allies") === "Allies";
    }
    return !String(src.system?.script ?? "").trim() && Number(src.system?.disposition) === 1 && !src.system?.canStack;
  };
  /** The auras an actor's features give it: [{ kind, item }], one of each. Pure. */
  M.aurasOf = (actor) => {
    const out = [];
    for (const item of actor?.items ?? []) {
      if (item.type !== "feat") continue;
      const kind = M.auraKind(item.name);
      if (kind && !out.some((a) => a.kind === kind)) out.push({ kind, item });
    }
    return out;
  };
  /** Whether an aura is up: its owner conscious (and in the 2024 rules not incapacitated), and in a fight if it is set so. Pure. */
  M.auraUp = (actor, item, { fighting = false } = {}) => {
    const s = actor?.statuses, has = (x) => !!s?.has?.(x);
    if (!(Number(actor?.system?.attributes?.hp?.value) > 0) || has("dead") || has("unconscious")) return false;
    if (String(item?.system?.source?.rules) === "2024" && ["incapacitated", "paralyzed", "petrified", "stunned"].some(has)) return false;
    return !(item?.flags?.["chris-premades"]?.config?.combatOnly && !fighting);
  };
  /** How far it reaches, in feet: what its source effect says, else 10, and 30 from paladin level 18. Pure. */
  M.auraReach = (actor, src = null) => {
    let d = 0; try { d = Number(src?.type === "auraeffects.aura" ? src.system?.distance : src?.flags?.ActiveAuras?.radius) || 0; } catch { d = 0; }
    return d > 0 ? d : (Number(actor?.classes?.paladin?.system?.levels) >= 18 ? 30 : 10);
  };
  /** The bonus the book gives: Charisma (at least 1) to saves, proficiency to initiative. Pure. */
  M.auraBonus = (actor, kind, item = null) => {
    const a = actor?.system ?? {};
    if (kind === "protection") return Math.max(1, Number(a.abilities?.[item?.flags?.["chris-premades"]?.config?.ability ?? "cha"]?.mod) || 0);
    if (kind === "sentinel") return Number(a.attributes?.prof) || 0;
    return 0;
  };
  /** The attack bonus formulas a source effect's changes give an attack of this type, read with `fill` (the owner's numbers). Pure. */
  M.auraAttack = (src, type, fill = (v) => v) => changesOf(src)
    .filter((c) => c.key === "system.bonuses.All-Attacks" || c.key === `system.bonuses.${type}.attack`).map((c) => String(fill(String(c.value))).trim()).filter((v) => v && v !== "0");
  /** A bonus as one part of a roll, with its name when it is a plain number. Pure. */
  M.auraPart = (v, name) => (/^[+-]?\s*\d+$/.test(String(v)) ? `${Number(String(v).replace(/\s/g, ""))}[${name}]` : `(${String(v).replace(/^\+\s*/, "")})`);
  /** Feet between two tokens, counting height, 5 for neighbours. rect: { x, y, w, h, z }. Pure. */
  M.auraGap = (a, b, size, feet = 5) => Math.max(M.gapFeet(a, b, size, feet), Math.abs((a.z || 0) - (b.z || 0)));

  // ---- Where the tokens stand ----

  const rulesOn = () => M.setting("auraRules") !== false;
  // Where a token stands is where it is going: while it glides, Foundry 13 gives the document each place in between.
  const rectOf = (doc) => { const g = doc.parent.grid.size, at = (k) => Number(doc._source?.[k] ?? doc[k]) || 0; return { x: at("x"), y: at("y"), w: doc.width * g, h: doc.height * g, z: at("elevation") }; };
  const tokenDoc = (actor) => actor?.token ?? actor?.getActiveTokens?.(false, true)?.[0] ?? null;
  const fighting = () => !!globalThis.game?.combat?.started;
  /** Whether walls stand between two tokens whole (only on the scene this screen shows; elsewhere the distance decides). */
  const walled = (a, b, scene) => {
    if (scene !== globalThis.canvas?.scene) return false;
    const test = globalThis.CONFIG?.Canvas?.polygonBackends?.move?.testCollision;
    if (!test) return false;
    const from = { x: a.x + a.w / 2, y: a.y + a.h / 2, elevation: a.z }, spots = [[.5, .5], [.1, .1], [.9, .1], [.1, .9], [.9, .9]];
    try { return spots.every(([u, v]) => CONFIG.Canvas.polygonBackends.move.testCollision(from, { x: b.x + b.w * u, y: b.y + b.h * v, elevation: b.z }, { type: "move", mode: "any" })); } catch { return false; }
  };
  /** Every token on a scene that has an aura up: [{ doc, actor, rect, auras: [{ kind, item, src, reach }] }]. */
  M.auraSources = (scene) => {
    const out = [], fight = fighting();
    for (const doc of scene?.tokens ?? []) {
      if (doc.hidden || !doc.actor) continue;
      const auras = M.aurasOf(doc.actor).filter((a) => M.auraUp(doc.actor, a.item, { fighting: fight }))
        .map((a) => { const src = M.auraSource(doc.actor, a.kind); return { ...a, src, reach: M.auraReach(doc.actor, src) }; })
        .filter((a) => !(a.src?.type === "auraeffects.aura" && a.src.isSuppressed));
      if (auras.length) out.push({ doc, actor: doc.actor, rect: rectOf(doc), auras });
    }
    return out;
  };
  /** The auras a token stands in: [{ kind, from (token document), actor, item, src }]; its own are among them. */
  M.aurasOn = (doc, sources = M.auraSources(doc?.parent)) => {
    const out = [];
    if (!doc?.parent || !doc.actor) return out;
    const me = rectOf(doc), g = doc.parent.grid;
    for (const s of sources) {
      const self = s.actor === doc.actor;
      if (!self && s.doc.disposition !== doc.disposition) continue;
      const gap = self ? 0 : M.auraGap(s.rect, me, g.size, g.distance);
      const near = s.auras.filter((a) => gap <= a.reach);
      if (!near.length || (!self && walled(s.rect, me, doc.parent))) continue;
      for (const a of near) out.push({ kind: a.kind, from: s.doc, actor: s.actor, item: a.item, src: a.src, self });
    }
    return out;
  };
  // An aura's source under Active Auras gives its owner nothing by itself: that module lays a copy on the owner too.
  const spreads = (e) => !!e.flags?.ActiveAuras?.isAura && !e.flags.ActiveAuras.applied && !!globalThis.game?.modules?.get?.("ActiveAuras")?.active;
  /** Whether the creature already has this aura's bonus from an effect of its own or another module's copy. */
  M.auraHeld = (actor, kind) => [...(actor?.appliedEffects ?? [])].some((e) => !spreads(e) && (M.auraCopy(e) ?? M.auraKind(e.system?.overrideName || e.name)) === kind && [...(e.changes ?? e.system?.changes ?? [])].some((c) => M.AURAS[kind].keys.includes(c.key)));
  /** The aura of one kind that counts for an actor now, the highest bonus of several (they never add up); null for none. */
  M.auraFor = (actor, kind) => {
    if (!rulesOn() || M.auraHeld(actor, kind)) return null;
    // A source set to leave its own owner out is respected.
    const spares = (h) => h.self && (h.src?.system?.applyToSelf === false || h.src?.flags?.ActiveAuras?.ignoreSelf);
    const hits = M.aurasOn(tokenDoc(actor)).filter((h) => h.kind === kind && !spares(h) && M.auraPlain(h.src, kind));
    return hits.sort((a, b) => M.auraBonus(b.actor, kind, b.item) - M.auraBonus(a.actor, kind, a.item))[0] ?? null;
  };

  // ---- At the roll ----

  const addPart = (config, part) => { for (const r of config?.rolls?.length ? config.rolls : [config]) if (r) (r.parts ??= []).push(part); };
  const once = (config, kind) => { const s = (config.marshalAuras ??= []); if (s.includes(kind)) return false; s.push(kind); return true; };
  /** dnd5e.preRollSavingThrow (concentration and death saves come through it too): Aura of Protection. */
  M.onAuraSave = (config) => {
    const hit = config?.subject && M.auraFor(config.subject, "protection");
    if (hit && once(config, "protection")) addPart(config, M.auraPart(M.auraBonus(hit.actor, "protection", hit.item), hit.item.name));
  };
  /** dnd5e.preConfigureInitiative: Aura of the Sentinel. */
  M.onAuraInitiative = (actor, config) => {
    const hit = actor && M.auraFor(actor, "sentinel"), v = hit ? M.auraBonus(hit.actor, "sentinel") : 0;
    if (v && once(config, "sentinel")) addPart({ rolls: [config] }, M.auraPart(v, hit.item.name));
  };
  /** dnd5e.preRollAttack: Aura of the Executioner, by the numbers on its own effect. */
  M.onAuraAttack = (config) => {
    const actor = config?.subject?.actor, hit = actor && M.auraFor(actor, "executioner");
    if (!hit?.src || !once(config, "executioner")) return;
    const data = hit.actor.getRollData?.() ?? {}, fill = (v) => String(globalThis.Roll?.replaceFormulaData?.(v, data, { missing: "0" }) ?? v).replaceAll("##", "@");
    for (const v of M.auraAttack(hit.src, config.subject.actionType, fill)) addPart(config, M.auraPart(v, hit.item.name));
  };

  // ---- Effects about to land ----

  const actorOf = (effect) => (effect?.parent?.documentName === "Actor" ? effect.parent : null);
  /** Whether an effect is another module's copy of an aura Marshal counts itself. */
  M.auraStandsIn = (effect) => {
    const kind = M.auraCopy(effect);
    if (!kind || !M.auraOnly(effect, kind)) return false;
    let from = null; try { from = globalThis.fromUuidSync?.(effect.origin, { strict: false }) ?? null; } catch { from = null; }
    let src = from?.documentName === "ActiveEffect" ? from : null;
    while (from && from.documentName !== "Actor") from = from.parent ?? null;
    // Active Auras names the item, not the effect on it.
    if (from && !src) src = M.auraSource(from, kind);
    // Its owner must have the feature Marshal reads; a copy Marshal would not replace is left alone.
    if (!from || !M.aurasOf(from).some((a) => a.kind === kind)) return false;
    return kind === "executioner" ? !!src && M.auraPlain(src, kind) : M.auraPlain(src, kind);
  };
  /** preCreateActiveEffect: false stops it. Copies of the four auras are never saved; Courage turns fright away. */
  M.onAuraPreEffect = (effect) => {
    const actor = actorOf(effect);
    if (!actor || !rulesOn()) return true;
    if (M.auraStandsIn(effect)) return false;
    if (effect.statuses?.has?.("frightened") && !effect.disabled) {
      const hit = M.auraFor(actor, "courage");
      if (hit && !M.gmOverride?.()) {
        M.sayWhy(tokenDoc(actor), M.t("MARSHAL.Aura.Courage", { name: actor.name, owner: hit.actor.name }), hit.item.name);
        const rest = [...effect.statuses].filter((s) => s !== "frightened");
        if (!rest.length && !changesOf(effect).length) return false;
        effect.updateSource({ statuses: rest });
      }
    }
    return true;
  };
  /** The GM's screen takes off copies that were there before Marshal counted these auras. */
  M.auraTidy = async (scene = globalThis.canvas?.scene) => {
    if (!rulesOn() || !game.users?.activeGM?.isSelf) return 0;
    const actors = new Set([...(game.actors ?? [])].filter((a) => a.hasPlayerOwner)); let n = 0;
    for (const t of scene?.tokens ?? []) if (t.actor) actors.add(t.actor);
    for (const a of actors) {
      const ids = [...(a.effects ?? [])].filter((e) => M.auraStandsIn(e)).map((e) => e.id);
      if (ids.length) { n += ids.length; await a.deleteEmbeddedDocuments("ActiveEffect", ids, { animate: false }); }
    }
    return n;
  };

  // ---- The clasps, on this screen ----

  const MARKS_URL = (() => { try { return new URL("./fx/aura/aura-marks.js", globalThis.document.currentScript.src).href; } catch { return "/modules/the-marshal/scripts/fx/aura/aura-marks.js"; } })();
  let marks = null, loaded = false, timer = null;
  M.auraEngine = () => (marks ??= import(MARKS_URL).then((E) => { loaded = true; return E; }).catch((err) => { marks = null; throw err; }));
  M.auraMarksOn = () => M.setting("auraMarks") !== false && !!globalThis.canvas?.ready && M.fxLiveOk?.() !== false;
  /** Whether this screen may know of a token's aura: the GM always; a player for their own side. Pure with its arguments. */
  M.auraShown = (doc, isGM) => !!isGM || !!doc?.isOwner || Number(doc?.disposition) === 1;
  // 0.44.0 (the owner, 2026-12-27): a clasp is made for a round token's rim. On a scenescape (Mass Edit) heroes stand as
  // cut-outs, so the clasps hung in the air over the head; they stay off there unless asked for. A button on the token's
  // menu puts them away or brings them back, kept on the character once for battle maps and once for scenescapes.
  /** Whether a scene is a Mass Edit scenescape. */
  M.auraScape = (scene) => !!scene?.flags?.["multi-token-edit"]?.scenescape && !!globalThis.game?.modules?.get?.("multi-token-edit")?.active;
  /** Which of the character's two choices counts on a scene. */
  const lookKey = (scene) => (M.auraScape(scene) ? "scape" : "map");
  /** Whether a token's own auras are drawn on its scene: the button's last word there, else yes on a map, no on a scenescape. */
  M.auraWorn = (doc) => { const key = lookKey(doc?.parent), v = doc?.actor?.flags?.["the-marshal"]?.auraLook?.[key]; return typeof v === "boolean" ? v : key === "map"; };
  /** Shows or puts away the clasps of a token's character on this kind of scene, for every screen. */
  M.auraWear = (doc, on) => doc.actor.update({ [`flags.the-marshal.auraLook.${lookKey(doc.parent)}`]: !!on });
  /** The button on the token's menu, for a token with an aura of the four, when this screen shows clasps at all. */
  M.auraHud = (app, html) => {
    const doc = app?.object?.document ?? app?.document ?? null;
    if (!doc?.actor?.isOwner || !M.auraMarksOn() || !M.aurasOf(doc.actor).length) return;
    const el = typeof html?.querySelector === "function" ? html : html?.[0], col = el?.querySelector?.(".col.right");
    if (!col || col.querySelector(".marshal-aura")) return;
    const b = globalThis.document.createElement("button");
    b.type = "button"; b.innerHTML = '<i class="fa-solid fa-shield-halved" inert></i>';
    const paint = () => { const on = M.auraWorn(doc), say = M.t(on ? "MARSHAL.Aura.Hide" : "MARSHAL.Aura.Show"); b.className = `control-icon marshal-aura${on ? " active" : ""}`; b.dataset.tooltip = say; b.setAttribute("aria-label", say); };
    paint();
    b.addEventListener("click", M.guard("auras", async (ev) => {
      ev.preventDefault(); if (b.disabled) return;
      b.disabled = true; try { await M.auraWear(doc, !M.auraWorn(doc)); } finally { b.disabled = false; }
      paint(); M.auraSync();
    }));
    col.appendChild(b);
  };
  /** What to draw: Map(token id -> { own: bool, at: [places] }). A token with auras of its own shows those only. */
  M.auraPlan = (scene, isGM) => {
    const plan = new Map(), all = M.auraSources(scene).filter((s) => M.auraShown(s.doc, isGM)), sources = all.filter((s) => M.auraWorn(s.doc));
    if (!sources.length) return plan;
    for (const s of sources) plan.set(s.doc.id, { own: true, at: s.auras.map((a) => M.AURAS[a.kind].at).sort() });
    if (M.auraScape(scene)) return plan; // no grid and no rim there: nobody wears an ally's clasp
    const put = new Set(all.map((s) => s.doc.id));
    for (const doc of scene.tokens) {
      if (put.has(doc.id) || doc.hidden || !doc.actor || doc.actor.statuses?.has?.("dead")) continue;
      const at = [...new Set(M.aurasOn(doc, sources).map((h) => M.AURAS[h.kind].at))].sort();
      if (at.length) plan.set(doc.id, { own: false, at });
    }
    return plan;
  };
  /** Brings the clasps up to date soon; many changes at once are one look. */
  M.auraSync = () => { if (M.auraMarksOn()) timer ??= setTimeout(M.guard("auras", draw), 80); };
  async function draw() {
    timer = null;
    if (!M.auraMarksOn()) return;
    const plan = M.auraPlan(canvas.scene, !!game.user?.isGM);
    if (!plan.size && !loaded) return;
    const E = await M.auraEngine();
    await E.reconcile(plan, { style: M.lookStyle(M.setting("spellStyle"), M.campaignNow?.() ?? null), calm: !!M.lookCalm?.() });
  }
  M.auraStop = () => { clearTimeout(timer); timer = null; if (marks) marks.then((E) => E.clear()).catch(() => {}); };
  M.onAuraSetting = (on) => { if (on === false) M.auraStop(); else M.auraSync(); };
  /** The rules came on: old copies go. */
  M.onAuraRules = (on) => { if (on !== false) M.guard("auras", M.auraTidy)(); };
  /** A token moved: the clasps change when it has arrived, as the eye expects. */
  M.onAuraToken = (doc, change) => {
    if (doc?.parent !== globalThis.canvas?.scene) return;
    if ("x" in (change ?? {}) || "y" in (change ?? {})) { const p = doc.object?.movementAnimationPromise; if (p?.then) p.then(M.auraSync, M.auraSync); else M.auraSync(); return; }
    if (["elevation", "hidden", "disposition", "width", "height", "texture"].some((k) => k in (change ?? {}))) M.auraSync();
  };
  const HP = ["system.attributes.hp", "system.abilities", "system.details", "flags.the-marshal.auraLook"];
  M.onAuraActor = (actor, change) => { if (HP.some((k) => foundry.utils.hasProperty(change ?? {}, k))) M.auraSync(); };
  M.onAuraItem = (item) => { if (item?.type === "class" || M.auraKind(item?.name)) M.auraSync(); };
  M.onAuraEffect = (effect) => { if (effect?.statuses?.size || effect?.type === "auraeffects.aura" || effect?.flags?.ActiveAuras?.isAura) M.auraSync(); };
  /** The token's picture moved or was redrawn: its clasps stay on it. */
  M.onAuraRefresh = (token) => { if (loaded) marks.then((E) => E.follow(token)); };

  M.registerAuras = (g) => {
    const h = (name, fn) => Hooks.on(name, (...a) => { g("auras", fn)(...a); });
    h("dnd5e.preRollSavingThrow", (c) => M.onAuraSave(c));
    h("dnd5e.preConfigureInitiative", (a, c) => M.onAuraInitiative(a, c));
    h("dnd5e.preRollAttack", (c) => M.onAuraAttack(c));
    Hooks.on("preCreateActiveEffect", (effect) => { try { return M.onAuraPreEffect(effect); } catch (err) { M.failed("auras", err); return true; } });
    h("canvasReady", () => { M.auraSync(); return M.auraTidy(); });
    Hooks.on("canvasTearDown", () => M.auraStop());
    h("updateToken", (d, c) => M.onAuraToken(d, c));
    for (const n of ["createToken", "deleteToken", "combatStart", "deleteCombat"]) h(n, () => M.auraSync());
    h("updateActor", (a, c) => M.onAuraActor(a, c));
    for (const n of ["createItem", "updateItem", "deleteItem"]) h(n, (i) => M.onAuraItem(i));
    for (const n of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) h(n, (e) => M.onAuraEffect(e));
    h("refreshToken", (t) => M.onAuraRefresh(t));
    h("renderTokenHUD", (app, html) => M.auraHud(app, html));
    h("updateScene", (s, c) => { if (s === globalThis.canvas?.scene && c?.flags?.["multi-token-edit"]) M.auraSync(); });
    h("sightRefresh", () => { if (loaded) marks.then((E) => E.follow()); });
  };
})();
