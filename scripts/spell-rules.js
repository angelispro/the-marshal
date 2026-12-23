globalThis.Marshal ??= {};

// 0.33.0: the rules of spells no premade covers. The list is spell-rules-list.js (one entry a spell, each written for the
// 2014 and the 2024 book); this file runs it. Nothing on a sheet is changed: the spell is known by its name as it is cast.
//   1. The caster's screen (midi-qol.targetingComplete, awaited): asks any choice the spell offers, and takes the item's own
//      effects or damage off this one cast where the entry applies the full rule itself (in memory only, put back after).
//   2. The caster's screen (midi-qol.RollComplete): sends who was hit and who failed to the active GM.
//   3. The GM's screen: applies it all, and keeps the lasting parts (turns, zones, endings) for as long as they last.
// A spell another module already runs (Chris's Premades, Gambit's, an item macro, a hand-built one) is left alone.
(() => {
  const M = globalThis.Marshal;
  M.SPELL_RULES ??= {};
  const NS = "the-marshal", FLAG = "spellRule";

  // ---- Pure ----

  M.spellSlug = (name) => String(name ?? "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  /** Whether something else already runs this spell, so Marshal stays out. Pure. */
  M.ruleBusy = (item) => {
    const f = item?.flags ?? {}, has = (o) => !!o && Object.keys(o).length > 0;
    if (f[NS]?.sub) return true;
    if (has(f["chris-premades"]) || has(f.cat) || has(f["gambits-premades"])) return true;
    if (String(f["midi-qol"]?.onUseMacroName ?? "").trim() || f.world?.auto20261203) return true;
    if (f.dae?.macro?.command || f.itemacro?.macro?.command) return true;
    return [...(item?.effects ?? [])].some((e) => (M.changesOf?.(e) ?? e.changes ?? []).some((c) => /OverTime|macro\./i.test(c.key ?? "")));
  };

  /** "2014" or "2024" for an item: its own book, else the world's. Pure with `world`. */
  M.ruleEdition = (item, world = "2024") => (["2014", "2024"].includes(String(item?.system?.source?.rules)) ? String(item.system.source.rules) : world);

  /** The entry for a spell item in its edition, or null. An entry may hold a part for each book. Pure. */
  M.ruleFor = (item, world) => {
    if (item?.type !== "spell") return null;
    const id = [item.system?.identifier, M.spellSlug(item.name)].find((k) => k && M.SPELL_RULES[k]);
    if (!id) return null;
    const ed = M.ruleEdition(item, world), r = M.SPELL_RULES[id], part = r[ed];
    if (part === undefined && (r["2014"] || r["2024"])) return null;
    return part === null ? null : { ...r, ...(part ?? {}), id, ed };
  };

  /** Lowest hit points first, until the pool runs out (Sleep and Color Spray, 2014). `list` is [{hp, ok}]. Pure. */
  M.hpPool = (list, pool) => {
    const out = []; let left = pool;
    for (const t of list.filter((x) => x.ok && x.hp > 0).sort((a, b) => a.hp - b.hp)) { if (t.hp > left) break; left -= t.hp; out.push(t); }
    return out;
  };

  /** Whether the dispeller's slot ends a spell with no roll, else the DC of the check. Pure. */
  M.dispelDC = (slot, level) => (level <= slot ? null : 10 + level);

  /** Points a token covers when standing at (x, y): the middle of each square under it. Pure. */
  M.squaresOf = ({ x, y, width = 1, height = 1 }, size) => {
    const out = [];
    for (let i = 0; i < Math.max(1, Math.round(width)); i++) for (let j = 0; j < Math.max(1, Math.round(height)); j++) out.push({ x: x + (i + 0.5) * size, y: y + (j + 0.5) * size });
    return out;
  };

  /** Steps along a move, so a wall crossed in one stride still counts. Pure. */
  M.stepsOf = (from, to, size) => {
    const n = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / (size / 2)));
    return Array.from({ length: n }, (_, i) => ({ x: from.x + ((to.x - from.x) * (i + 1)) / n, y: from.y + ((to.y - from.y) * (i + 1)) / n }));
  };

  /** The overtime line midi-qol reads: a save as each turn starts or ends. Pure. */
  M.overtime = (ability, dc, { turn = "end", label = "", more = "" } = {}) =>
    `turn=${turn},${ability ? `saveAbility=${ability},saveDC=${dc},saveMagic=true,` : ""}label=${label}${more ? `,${more}` : ""}`;

  // ---- Shared reading ----

  const worldRules = () => (game.settings.get("dnd5e", "rulesVersion") === "legacy" ? "2014" : "2024");
  const on = () => M.setting("spellRules") !== false && !!game.modules.get("midi-qol")?.active;
  const rule = (item) => (on() && item && !M.ruleBusy(item) ? M.ruleFor(item, worldRules()) : null);
  M.liveSpellRule = rule;
  const isMainGM = () => !!game.users.activeGM?.isSelf;
  const tokOf = (uuid) => { const d = uuid ? fromUuidSync(uuid, { strict: false }) : null; return d?.object ?? null; };
  const typeOf = (actor) => String(globalThis.MidiQOL?.typeOrRace?.(actor) ?? actor?.system?.details?.type?.value ?? "").toLowerCase();
  M.ruleType = typeOf;
  const immune = (actor, status) => !!actor?.system?.traits?.ci?.value?.has?.(status);
  const dcOf = (item) => { for (const a of item?.system?.activities ?? []) if (a.save?.dc?.value) return a.save.dc.value; return item?.actor?.system?.attributes?.spell?.dc ?? 10; };
  const modOf = (item) => { const ab = item?.system?.ability || item?.actor?.system?.attributes?.spellcasting; return item?.actor?.system?.abilities?.[ab]?.mod ?? 0; };
  M.ruleActs = (r, activity) => !r.act || r.act.test(activity?.name ?? "") || [...(activity?.item?.system?.activities ?? [])].length < 2;

  // ---- Asking (on the caster's screen) ----

  /** A choice between buttons, or a drop-down when there are many. Resolves to the key, or null when closed. */
  M.ruleAsk = async (title, options, text = "") => {
    const list = Object.entries(options), D = foundry.applications.api.DialogV2, esc = M.escape;
    if (!list.length) return null;
    const window = { title };
    if (list.length <= 6) return (await D.wait({ window, content: text ? `<p>${esc(text)}</p>` : "", buttons: list.map(([action, label], i) => ({ action, label: String(label), default: i === 0 })), rejectClose: false })) ?? null;
    const content = `${text ? `<p>${esc(text)}</p>` : ""}<div class="form-group"><select name="pick" autofocus>${list.map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join("")}</select></div>`;
    return (await D.wait({ window, content, buttons: [{ action: "ok", label: M.t("MARSHAL.Spell.Choose"), default: true, callback: (ev, button) => button.form.elements.pick.value }], rejectClose: false })) ?? null;
  };

  /** Wait for a click on the map. Resolves to a point, or null on Escape or a right click. */
  M.rulePoint = (text) => new Promise((resolve) => {
    ui.notifications.info(text);
    const view = canvas.app.view ?? canvas.app.canvas;
    const done = (p) => { view.removeEventListener("pointerdown", click, true); document.removeEventListener("keydown", key, true); resolve(p); };
    const click = (ev) => { ev.preventDefault(); ev.stopPropagation(); if (ev.button !== 0) return done(null); const b = view.getBoundingClientRect(), p = canvas.stage.worldTransform.applyInverse({ x: ev.clientX - b.left, y: ev.clientY - b.top }); done({ x: p.x, y: p.y }); };
    const key = (ev) => { if (ev.key === "Escape") { ev.stopPropagation(); done(null); } };
    view.addEventListener("pointerdown", click, true); document.addEventListener("keydown", key, true);
  });

  /** The creatures a shape spell may become: every Actor compendium, filtered. Resolves to a uuid. */
  M.ruleForm = async (title, { types = null, not = [], cr = 0 }) => {
    const found = [];
    for (const pack of game.packs.filter((p) => p.documentName === "Actor" && p.testUserPermission(game.user, "OBSERVER"))) {
      const index = await pack.getIndex({ fields: ["system.details.cr", "system.details.type.value", "system.source.rules"] });
      for (const e of index) {
        const type = e.system?.details?.type?.value, c = Number(e.system?.details?.cr);
        if (e.type !== "npc" || !Number.isFinite(c) || c > cr || (types && !types.includes(type)) || not.includes(type)) continue;
        found.push({ uuid: e.uuid, name: e.name, cr: c, own: e.system?.source?.rules === worldRules() });
      }
    }
    // One line a creature: the world's own book wins over the other printing.
    const by = new Map();
    for (const f of found.sort((a, b) => Number(b.own) - Number(a.own))) if (!by.has(f.name)) by.set(f.name, f);
    const best = [...by.values()].sort((a, b) => b.cr - a.cr || a.name.localeCompare(b.name));
    if (!best.length) { ui.notifications.warn(M.t("MARSHAL.Spell.NoForms")); return null; }
    const cl = (n) => ({ 0.125: "1/8", 0.25: "1/4", 0.5: "1/2" })[n] ?? String(n);
    return M.ruleAsk(title, Object.fromEntries([...best.map((f) => [f.uuid, `${f.name} (CR ${cl(f.cr)})`]), ["", ""]].filter(([k]) => k)));
  };

  // ---- 1 and 2: the caster's screen ----

  const running = new WeakMap();
  /** The tokens on the canvas behind a midi-qol set, which on Foundry 14 may hold their documents. */
  const placed = (set) => [...(set ?? [])].map((t) => (t?.documentName === "Token" ? t.object : t)).filter(Boolean);
  /** Healing of 0: midi-qol waits for ever on a heal with nothing to roll. */
  const zeroHeal = (h) => { const z = h.clone ? h.clone({ number: null, denomination: null, bonus: "", custom: { enabled: true, formula: "0" }, scaling: { mode: "", number: null, formula: "" } }) : h; return z; };

  /** dnd5e.preUseActivity: its own transform step (midi-qol's too) would ask for a creature as well, and on Foundry 14 the cast waits for that answer. Marshal asks once. */
  M.onRuleUse = (activity) => {
    const r = activity?.type === "transform" ? rule(activity.item) : null;
    if (r?.ask && M.ruleActs(r, activity) && game.users.activeGM) for (const k of ["queryActor", "transformActor"]) Object.defineProperty(activity, k, { value: async () => null, configurable: true, writable: true });
  };

  /** midi-qol.targetingComplete (awaited): the choice, and what this one cast leaves to Marshal. */
  M.onRuleTargeting = async (workflow) => {
    const item = workflow?.item, r = rule(item);
    if (!r || !workflow.activity || !M.ruleActs(r, workflow.activity)) return;
    if (!game.users.activeGM) { ui.notifications.warn(M.t("MARSHAL.Spell.NoGM", { spell: item.name })); return; }
    const c = { r, item, caster: workflow.actor, token: workflow.token, level: castLevel(workflow), targets: placed(workflow.targets), workflow };
    c.up = Math.max(0, c.level - (item.system.level ?? 0)); c.dc = dcOf(item); c.mod = modOf(item);
    if (r.pick) {
      const opts = typeof r.pick === "function" ? await r.pick(c) : r.pick;
      if (typeof opts === "string") c.pick = opts;
      else if (opts) {
        c.pick = await M.ruleAsk(item.name, opts, r.pickText ?? "");
        c.pick ??= Object.keys(opts)[0];
      }
    }
    // The live activity is changed for this cast only; onRuleDone puts the item back.
    const act = workflow.activity, set = (o, k, v) => { try { Object.defineProperty(o, k, { value: v, writable: true, configurable: true, enumerable: true }); } catch { o[k] = v; } };
    if (!r.keep && (r.fx || r.strip) && act.effects?.length) set(act, "effects", []);
    const bare = typeof r.noDamage === "function" ? r.noDamage(c) : r.noDamage;
    if (bare) { if (act.damage?.parts) set(act.damage, "parts", []); if (act.healing) set(act, "healing", zeroHeal(act.healing)); }
    if (r.save && act.save) { const ab = typeof r.save === "function" ? r.save(c) : r.save; if (ab) set(act.save, "ability", new Set([ab])); }
    if (r.noRoll) { workflow.targets.clear?.(); workflow.hitTargets?.clear?.(); }
    running.set(workflow, c);
  };

  const castLevel = (w) => Number(w?.castData?.castLevel) || Number(w?.spellLevel) || Number(w?.item?.system?.level) || 0;

  /** midi-qol.RollComplete on the caster's screen: ask what is only known now, and hand the result to the GM. */
  M.onRuleComplete = async (workflow) => {
    const c = running.get(workflow);
    if (!c) return;
    running.delete(workflow);
    const { r, item } = c, uuids = (s) => [...(s ?? [])].map((t) => t.document?.uuid ?? t.uuid).filter(Boolean);
    try { item.reset?.(); } catch { /* the sheet's own data was never touched */ }
    if (workflow.aborted) return;
    const targets = r.noRoll ? c.targets : placed(workflow.targets);
    c.targets = targets; c.failed = placed(workflow.failedSaves);
    const asked = r.ask ? await r.ask(c) : null;
    if (r.ask && asked === false) return;
    M.ruleSend({ kind: "cast", item: item.uuid, id: r.id, caster: c.caster.uuid, token: c.token?.document?.uuid ?? null, level: c.level, pick: c.pick ?? null, asked: asked ?? null, dealt: c.dealt ?? null,
      targets: uuids(targets), failed: uuids(workflow.failedSaves), saved: uuids(workflow.saves), hits: uuids(workflow.hitTargets), template: workflow.templateUuid ?? [...(workflow.templateUuids ?? [])][0] ?? null, user: game.user.id });
  };

  /** To the active GM: here when this is that screen, else over the socket. */
  M.ruleSend = (msg) => { if (isMainGM()) M.guard("spellRules", M.onRuleMessage)(msg, game.user.id); else game.socket.emit(M.SOCKET, { type: "spellRule", ...msg }); };

  // ---- 3: the GM's screen ----

  /** Build what an entry works with, from uuids. */
  const contextOf = async (m) => {
    const item = await fromUuid(m.item), r = item ? rule(item) : null;
    if (!r || (m.id && r.id !== m.id)) return null;
    const caster = item.actor, level = Math.min(9, Math.max(Number(item.system.level) || 0, Number(m.level) || 0));
    const all = (l) => (l ?? []).map(tokOf).filter((t) => t?.actor);
    const token = tokOf(m.token) ?? caster?.getActiveTokens?.()[0] ?? null;
    return { r, ed: r.ed, old: r.ed === "2014", item, caster, token, level, up: level - (item.system.level ?? 0), dc: dcOf(item), mod: modOf(item), pick: m.pick ?? null, asked: m.asked ?? null, dealt: m.dealt ?? {},
      targets: all(m.targets), failed: all(m.failed), saved: all(m.saved), hits: all(m.hits), template: m.template ?? null, data: m.data ?? {} };
  };

  /** A message from a caster's screen. The sender must own the caster and the caster must hold the spell. */
  M.onRuleMessage = async (msg, senderId) => {
    if (!isMainGM() || !on()) return;
    const user = game.users.get(senderId), item = fromUuidSync(msg?.item ?? "", { strict: false }) ?? (msg?.item ? await fromUuid(msg.item) : null);
    if (!user || !item?.actor || !(user.isGM || item.actor.testUserPermission(user, "OWNER"))) return;
    const c = await contextOf(msg);
    if (!c) return;
    if (msg.kind === "again") {
      const fx = await fromUuid(msg.effect);
      if (!fx || fx.parent?.uuid !== c.caster.uuid || fx.flags?.[NS]?.[FLAG]?.item !== msg.item) return;
      c.data = fx.flags[NS][FLAG].data ?? {}; c.effect = fx;
      await c.r.again?.do?.(c);
      return;
    }
    if (msg.template) markInside(msg.template, c);
    await runCast(c);
  };

  const runCast = async (c) => {
    const { r } = c, first = [...c.item.system.activities ?? []][0]?.type;
    const who = r.to ?? (c.failed.length || c.saved.length || first === "save" ? "failed" : first === "attack" ? "hits" : c.targets.length ? "targets" : "self");
    c.who = who === "self" ? [c.token].filter(Boolean) : c[who] ?? [];
    if (r.fx) for (const t of c.who) {
      const spec = typeof r.fx === "function" ? await r.fx(c, t) : r.fx;
      if (spec) await M.ruleFx(c, t, spec);
    }
    if (r.fxSaved) for (const t of c.saved) await M.ruleFx(c, t, typeof r.fxSaved === "function" ? r.fxSaved(c, t) : r.fxSaved);
    if (r.do) await r.do(c);
    if (r.again && c.token) await M.ruleFx(c, c.token, { name: c.item.name, dur: r.again.dur ?? 60, k: "again", data: { ...(c.data ?? {}), targets: c.hits.length ? c.hits.map((t) => t.document.uuid) : c.targets.map((t) => t.document.uuid) } });
    if (r.aura && c.token) { await M.ruleFx(c, c.token, { name: c.item.name, k: "aura" }); await M.ruleAuras(); }
  };

  /** The caster's concentration on this spell, so what it holds up ends with it. */
  const concOf = (c) => [...(c.caster?.effects ?? [])].find((e) => e.statuses?.has?.("concentrating") && (e.flags?.dnd5e?.item?.id === c.item.id || e.flags?.dnd5e?.item?.uuid === c.item.uuid || e.flags?.dnd5e?.item === c.item.id)) ?? null;
  M.ruleConc = concOf;

  /**
   * Put an effect of a spell on a creature. `spec`: name, st (conditions), ch ([key, value, mode]), dur (seconds), end (DAE's
   * special durations), ot (midi-qol overtime lines), immune (conditions that shrug it off), tok (changes to its token while it lasts), k and data (kept for turns and endings).
   */
  M.ruleFx = async (c, t, spec) => {
    const actor = t?.actor; if (!actor) return null;
    const st = [].concat(spec.st ?? []), blocks = spec.immune ? [].concat(spec.immune) : st.filter((s) => !["incapacitated", "prone"].includes(s)).slice(0, 1);
    if (blocks.length && blocks.every((s) => immune(actor, s))) { M.ruleSay(c, M.t("MARSHAL.Spell.Immune", { name: M.escape(t.name), spell: M.escape(spec.name ?? c.item.name) })); return null; }
    const conc = spec.link === false ? null : concOf(c), name = spec.name ?? c.item.name;
    const again = actor.effects.filter((e) => e.flags?.[NS]?.[FLAG]?.item === c.item.uuid && e.name === name && !spec.stack);
    // Cast again on the same creature: the token's own light, height and sight are those from before the first cast.
    const first = again.map((e) => mark(e)?.before).find((b) => b && Object.keys(b).length) ?? null;
    if (again.length) await actor.deleteEmbeddedDocuments("ActiveEffect", again.map((e) => e.id), { marshalReplace: true });
    const changes = (spec.ch ?? []).map(([key, value, mode = 5]) => ({ key, value: String(value), mode, priority: 20 }));
    [].concat(spec.ot ?? []).forEach((v, i) => changes.push({ key: i ? `flags.midi-qol.OverTime.m${i}` : "flags.midi-qol.OverTime", value: v, mode: 0, priority: 20 }));
    const units = c.item.system.duration, secs = spec.dur === undefined ? ({ round: 6, minute: 60, hour: 3600, day: 86400 })[units?.units] * (Number(units?.value) || 1) || null : spec.dur;
    const before = {};
    if (spec.tok) for (const k of Object.keys(spec.tok)) before[k] = foundry.utils.getProperty(first ?? {}, k) ?? foundry.utils.getProperty(t.document.toObject(), k);
    const data = { name, img: spec.img ?? c.item.img, origin: c.item.uuid, statuses: st, changes, transfer: false, description: spec.text ? `<p>${M.escape(spec.text)}</p>` : "",
      duration: secs ? { seconds: secs, startTime: game.time.worldTime } : {},
      flags: { dae: { specialDuration: [].concat(spec.end ?? []), showIcon: true, transfer: false }, "midi-qol": { castData: { baseLevel: c.item.system.level, castLevel: c.level, itemUuid: c.item.uuid } },
        ...(conc ? { dnd5e: { dependentOn: conc.uuid } } : {}),
        [NS]: { [FLAG]: { id: c.r.id, item: c.item.uuid, level: c.level, pick: c.pick, k: spec.k ?? "", token: t.document.uuid, from: c.token?.document?.uuid ?? null, data: spec.data ?? {}, before } } } };
    const [made] = await actor.createEmbeddedDocuments("ActiveEffect", [data]);
    if (spec.tok) await t.document.update(spec.tok, { marshalRule: true, animate: false });
    return made ?? null;
  };

  /** Take away effects that give any of these conditions; answers how many. */
  M.ruleCure = async (t, statuses, also = () => false) => {
    const list = [...(t?.actor?.effects ?? [])].filter((e) => statuses.some((s) => e.statuses?.has?.(s)) || also(e));
    if (list.length) await t.actor.deleteEmbeddedDocuments("ActiveEffect", list.map((e) => e.id));
    return list.length;
  };

  /** An area for a spell whose item draws none: a square round the caster, which the GM can move or resize. */
  M.ruleArea = async (c, ft, pick) => {
    const p = c.token?.center; if (!p) return null;
    const half = (ft / 2 / canvas.grid.distance) * canvas.grid.size, act = [...c.item.system.activities][0];
    if (byRegion()) {
      const [doc] = await canvas.scene.createEmbeddedDocuments("Region", [{ name: `${c.item.name} [${game.user.name}]`, color: game.user.color, shapes: [{ type: "rectangle", x: p.x - half, y: p.y - half, width: half * 2, height: half * 2 }], levels: canvas.level?.id ? [canvas.level.id] : [],
        visibility: CONST.REGION_VISIBILITY.ALWAYS, highlightMode: "coverage", flags: { dnd5e: { activity: act.uuid, item: c.item.uuid, spellLevel: c.level }, [NS]: { zone: { pick } } } }]);
      return doc ?? null;
    }
    const [doc] = await canvas.scene.createEmbeddedDocuments("MeasuredTemplate", [{ t: "rect", x: p.x - half, y: p.y - half, distance: Math.hypot(ft, ft), direction: 45, user: game.user.id, flags: { dnd5e: { origin: act.uuid, item: c.item.uuid, spellLevel: c.level }, "the-marshal": { zone: { pick } } } }]);
    return doc ?? null;
  };

  /** Roll dice openly for a spell. */
  M.ruleRoll = async (c, formula, flavor) => {
    const roll = await new Roll(String(formula)).evaluate();
    await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor: c.caster, token: c.token?.document }), flavor: `${c.item.name}: ${flavor}` });
    return roll.total;
  };

  /** Damage (or "healing") with no save. */
  M.ruleHurt = async (c, tokens, amount, type) => {
    const list = [].concat(tokens).filter((t) => t?.actor);
    if (list.length && amount > 0) await MidiQOL.applyTokenDamage([{ value: amount, damage: amount, type }], amount, new Set(list), c.item, new Set(), { flavor: c.item.name, existingDamage: [], superSavers: new Set(), semiSuperSavers: new Set() });
  };

  /**
   * One more roll of a spell already cast: a save or an attack of its own against `tokens`, from the caster, at no cost.
   * `spec`: save (ability) or attack (true), damage [[formula, type]], half. Resolves to { failed, saved, hits }.
   */
  M.ruleSub = async (c, tokens, { save = null, attack = false, damage = [], half = true, name = null, dc = null }) => {
    const list = [].concat(tokens).filter((t) => t?.actor);
    if (!list.length) return { failed: [], saved: [], hits: [] };
    const data = c.item.toObject(), id = foundry.utils.randomID();
    data._id = foundry.utils.randomID(); data.name = name ?? c.item.name; data.effects = [];
    data.system.properties = (data.system.properties ?? []).filter((p) => p !== "concentration"); data.system.uses = {}; data.system.target = {};
    foundry.utils.setProperty(data, `flags.${NS}.sub`, true);
    delete data.flags["midi-qol"];
    const parts = damage.map(([formula, type]) => ({ custom: { enabled: true, formula: String(formula) }, types: [type], scaling: { mode: "", number: null } }));
    data.system.activities = { [id]: { _id: id, type: save ? "save" : attack ? "attack" : "damage", name: "", activation: { type: "special", override: true }, consumption: { targets: [], spellSlot: false }, duration: { units: "inst", concentration: false, override: true },
      range: { units: "any", override: true }, target: { template: {}, affects: { type: "creature" }, override: true, prompt: false }, effects: [], damage: { onSave: half ? "half" : "none", parts, includeBase: false },
      ...(save ? { save: { ability: [].concat(save), dc: { calculation: "", formula: String(dc ?? c.dc) } } } : {}), ...(attack ? { attack: { type: { value: "ranged", classification: "spell" } } } : {}) } };
    const item = new CONFIG.Item.documentClass(data, { parent: c.caster });
    item.prepareData(); item.prepareFinalAttributes?.();
    const w = await MidiQOL.completeActivityUse(item.system.activities.get(id), { consume: false, create: { measuredTemplate: false }, concentration: { begin: false },
      midiOptions: { targetUuids: list.map((t) => t.document.uuid), configureDialog: false, ignoreUserTargets: true, workflowOptions: { autoRollAttack: true, autoRollDamage: "always", autoFastAttack: true, autoFastDamage: true, targetConfirmation: "none" } } }, { configure: false }, {});
    return { failed: placed(w?.failedSaves), saved: placed(w?.saves), hits: placed(w?.hitTargets) };
  };

  /** A plain line in chat; `secret` keeps it to the GM and whoever plays the caster. */
  M.ruleSay = (c, html, { secret = false } = {}) => ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: c.caster, token: c.token?.document }), content: M.frame({ cls: "mar-rule", title: c.item.name, body: `<p>${html}</p>` }),
    ...(secret ? { whisper: game.users.filter((u) => u.isGM || c.caster?.testUserPermission(u, "OWNER")).map((u) => u.id) } : {}) });

  /** Back from the dead with `hp` hit points. */
  M.ruleRevive = async (t, hp) => {
    await M.ruleCure(t, ["dead", "unconscious", "stable"]);
    await t.actor.update({ "system.attributes.hp.value": Math.min(hp, t.actor.system.attributes.hp.effectiveMax ?? t.actor.system.attributes.hp.max), "system.attributes.death.success": 0, "system.attributes.death.failure": 0 });
    if (t.combatant?.defeated) await t.combatant.update({ defeated: false });
  };
  /** Dead at once. */
  M.ruleKill = async (t) => {
    await t.actor.update({ "system.attributes.hp.value": 0, "system.attributes.hp.temp": 0, ...(t.actor.type === "character" ? { "system.attributes.death.failure": 3 } : {}) });
    // midi-qol marks the fallen by itself, a moment later: only fill in when it has not.
    await new Promise((r) => setTimeout(r, 600));
    if (!t.actor.statuses.has("dead")) await t.actor.toggleStatusEffect("dead", { active: true, overlay: true }).catch(() => null);
  };

  /** Move a token without its walking there. */
  M.ruleMove = async (t, p) => {
    const g = canvas.grid.size, w = t.document.width * g, h = t.document.height * g, s = canvas.grid.getSnappedPoint({ x: p.x - w / 2, y: p.y - h / 2 }, { mode: CONST.GRID_SNAPPING_MODES.TOP_LEFT_VERTEX });
    await t.document.update({ x: s.x, y: s.y }, { animate: true, marshalDrag: true });
  };

  /** Turn a creature into another. The original comes back when the marker effect ends or the new form drops. */
  M.ruleTransform = async (c, t, uuid, { self = false } = {}) => {
    const source = await fromUuid(uuid); if (!source) return;
    const S = dnd5e.dataModels.settings.TransformationSetting, preset = CONFIG.DND5E.transformation.presets.polymorph.settings;
    const settings = new S(c.old
      ? { effects: ["otherOrigin", "origin", "spell"], keep: self ? ["mental", "bio", "feats", "languages", "class"] : ["bio"], merge: self ? ["saves", "skills"] : [], transformTokens: true, preset: null }
      : { effects: [...preset.effects], keep: self ? [...preset.keep, "mental", "bio", "feats", "languages", "class", "spells"] : [...preset.keep, "bio"], merge: self ? ["saves", "skills"] : [], tempFormula: preset.tempFormula, transformTokens: true, preset: "polymorph" });
    const doc = t.document, scene = doc.parent, id = doc.id;
    // dnd5e cannot keep scores a creature does not have (an extra ability score the world added, or a sparse stat block).
    const own = t.actor.toObject().system.abilities ?? {};
    if (Object.keys(source.toObject().system.abilities ?? {}).some((k) => !own[k])) settings.updateSource({ keep: [...settings.keep].filter((k) => k !== "mental"), merge: [] });
    if (t.actor.isPolymorphed) await t.actor.revertOriginalForm({ renderSheet: false });
    // The caster in a new shape keeps concentrating: the shape ends when that does.
    const held = self ? concOf(c)?.toObject() : null;
    await t.actor.transformInto(source, settings, { renderSheet: false });
    const now = scene.tokens.get(id)?.object ?? t;
    if (held && now.actor && ![...now.actor.effects].some((e) => e.statuses.has("concentrating"))) { delete held._id; await now.actor.createEmbeddedDocuments("ActiveEffect", [held]); }
    await M.ruleFx(c, now, { name: c.item.name, st: ["transformed"], immune: [], k: "form", data: { self }, link: !self });
  };
  const revert = async (actor, over = 0) => {
    if (!actor?.isPolymorphed) return;
    const tok = actor.token ?? actor.getActiveTokens(false, true)[0], scene = tok?.parent, base = actor.getFlag("dnd5e", "originalActor"), before = new Set(scene?.tokens.map((k) => k.id));
    const at = tok ? { x: tok.x, y: tok.y, elevation: tok.elevation, hidden: tok.hidden } : null;
    // A creature that is not linked to its actor comes back as a new token: its place in the fight goes with it.
    const seats = tok ? game.combats.contents.flatMap((combat) => combat.combatants.filter((k) => k.tokenId === tok.id).map((k) => ({ combat, data: { initiative: k.initiative, hidden: k.hidden, defeated: false }, now: combat.combatant?.id === k.id }))) : [];
    await actor.revertOriginalForm({ renderSheet: false });
    const back = scene?.tokens.get(tok.id) ?? scene?.tokens.find((k) => !before.has(k.id) && k.actorId === (base ?? tok.actorId)) ?? scene?.tokens.find((k) => !before.has(k.id));
    if (!back) return;
    if (back.id !== tok.id) for (const { combat, data, now } of seats) {
      const empty = combat.combatants.filter((k) => k.tokenId === tok.id).map((k) => k.id);
      if (empty.length) await combat.deleteEmbeddedDocuments("Combatant", empty);
      if (combat.combatants.some((k) => k.tokenId === back.id)) continue;
      const [seat] = await combat.createEmbeddedDocuments("Combatant", [{ tokenId: back.id, sceneId: scene.id, actorId: back.actorId, ...data }]);
      if (now && seat) await combat.update({ turn: Math.max(0, combat.turns.findIndex((k) => k.id === seat.id)) }, { turnEvents: false });
    }
    if (back.x !== at.x || back.y !== at.y || back.elevation !== at.elevation) await back.update(at, { animate: false, marshalRule: true });
    if (over > 0 && back.actor) await back.actor.applyDamage(over);
  };

  // ---- Lasting parts, on the GM's screen ----

  const mark = (e) => e?.flags?.[NS]?.[FLAG] ?? null;
  /** What an entry works with, for an effect already on a creature. */
  const contextFx = async (effect) => {
    const f = mark(effect); if (!f) return null;
    const c = await contextOf({ item: f.item, id: f.id, token: f.from, level: f.level, pick: f.pick, data: f.data });
    if (c) { c.effect = effect; c.on = tokOf(f.token) ?? effect.parent?.getActiveTokens?.()[0] ?? null; c.k = f.k; }
    return c;
  };

  /** A turn ends for one creature and starts for the next. */
  M.onRuleTurn = async (combat, previous, current) => {
    if (!isMainGM() || !on()) return;
    const at = (x) => (x?.combatantId ? combat.combatants.get(x.combatantId) : null);
    for (const [when, who] of [["end", at(previous)], ["start", at(current)]]) {
      const t = who?.token?.object; if (!t?.actor) continue;
      for (const e of [...t.actor.effects]) {
        const f = mark(e); if (!f || e.disabled) continue;
        const r = M.SPELL_RULES[f.id];
        if (when === "start" && f.k === "again") await againCard(e);
        const c = r?.turn || r?.["2014"]?.turn || r?.["2024"]?.turn ? await contextFx(e) : null;
        if (c?.r.turn?.[when]) await c.r.turn[when](c, e);
      }
      await zoneTurn(t, when);
    }
  };

  /** An effect of a spell ended: put its token back, end a shape, and let the entry finish. */
  M.onRuleGone = async (effect, options) => {
    if (!isMainGM()) return;
    const actor = effect.parent;
    if (effect.statuses?.has?.("concentrating") && actor?.isPolymorphed) { const own = [...actor.effects].find((e) => mark(e)?.k === "form" && mark(e).data?.self); if (own) await own.delete(); return; }
    const f = mark(effect); if (!f || options?.marshalReplace) return;
    const doc = fromUuidSync(f.token, { strict: false });
    if (doc && f.before && Object.keys(f.before).length) await doc.update(foundry.utils.deepClone(f.before), { marshalRule: true, animate: false });
    if (f.k === "form") return revert(actor);
    if (!on()) return;
    const c = await contextFx(effect);
    if (c?.r.gone) await c.r.gone(c, effect);
    // Only the end of the aura itself asks for another look. What it gave ending must not, or a pass would call the next for ever.
    if (c?.r.aura && f.k === "aura") M.ruleAuras();
  };

  /** Hit points went down: some spells end or call for a save then. */
  M.onRuleHurt = async (token, { damageItem, ditem, workflow } = {}) => {
    const d = damageItem ?? ditem, actor = token?.actor; if (!d || !actor) return;
    // Harm: never below 1 hit point, and what it took is kept for the lowered maximum.
    const c = running.get(workflow);
    if (c?.r.capHp) { const most = Math.max(0, (d.oldHP ?? actor.system.attributes.hp.value) - c.r.capHp); if (d.hpDamage > most) { const k = most / Math.max(d.hpDamage, Number(d.healingAdjustedTotalDamage ?? d.totalDamage) || 0), all = [d.damageDetail, d.rawDamageDetail, ...Object.values(d.damageDetails ?? {})].filter(Array.isArray); for (const x of new Set(all.flat())) if (x && Number.isFinite(x.value)) x.value = x.value * k + 1e-6; d.hpDamage = most; d.newHP = c.r.capHp; d.totalDamage = d.healingAdjustedTotalDamage = most; } (c.dealt ??= {})[(M.tokenDoc(token) ?? token).uuid] = d.hpDamage; }
    const form = [...actor.effects].find((e) => mark(e)?.k === "form");
    if (form && actor.isPolymorphed) overflow.set(actor.uuid, Math.max(0, (d.totalDamage ?? 0) - (d.oldHP ?? 0) - (d.oldTempHP ?? 0)));
  };
  const overflow = new Map();
  M.onRuleActor = async (actor, change, options) => {
    if (!isMainGM() || !on()) return;
    const hp = change?.system?.attributes?.hp; if (!hp) return;
    const form = [...actor.effects].find((e) => mark(e)?.k === "form");
    if (form && actor.isPolymorphed) {
      const old = M.ruleEdition(fromUuidSync(mark(form).item, { strict: false }), worldRules()) === "2014", h = actor.system.attributes.hp;
      if (old ? h.value <= 0 : (h.temp ?? 0) <= 0 && "temp" in hp) { const over = old ? overflow.get(actor.uuid) ?? 0 : 0; overflow.delete(actor.uuid); await revert(actor, over); }
      return;
    }
    const down = Number(foundry.utils.getProperty(options ?? {}, "marshalHp")) - (actor.system.attributes.hp.value + (actor.system.attributes.hp.temp ?? 0));
    if (!(down > 0)) return;
    for (const e of [...actor.effects]) {
      const f = mark(e), r = f && M.SPELL_RULES[f.id]; if (!r || !(r.hurt || r["2014"]?.hurt || r["2024"]?.hurt)) continue;
      const c = await contextFx(e); if (c?.r.hurt) await c.r.hurt(c, e);
    }
  };
  /** preUpdateActor: what the hit points were, for the reading above. */
  M.onRulePreActor = (actor, change, options) => { if (change?.system?.attributes?.hp && options) options.marshalHp = (actor.system.attributes?.hp?.value ?? 0) + (actor.system.attributes?.hp?.temp ?? 0); };

  /** A repeat save against an effect; ends it on a success. */
  M.ruleResist = async (c, ability) => { if (!c.on) return; const { saved } = await M.ruleSub(c, [c.on], { save: ability }); if (saved.length) await c.effect.delete(); };

  // ---- The card for a spell used again on later turns ----

  const againCard = async (effect) => {
    const c = await contextFx(effect); if (!c?.r.again) return;
    for (const m of game.messages.filter((x) => x.flags?.[NS]?.again === effect.uuid)) await m.delete();
    const text = typeof c.r.again.text === "function" ? c.r.again.text(c) : c.r.again.text;
    await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: c.caster, token: c.token?.document }), whisper: game.users.filter((u) => u.isGM || c.caster.testUserPermission(u, "OWNER")).map((u) => u.id), flags: { [NS]: { again: effect.uuid } },
      content: M.frame({ cls: "mar-rule", title: c.item.name, body: `<p>${M.escape(text)}</p><div class="mar-btns"><button type="button" class="mar-btn mar-main" data-mar-again="${M.escape(effect.uuid)}">${M.escape(M.t("MARSHAL.Spell.Again"))}</button></div>` }) });
  };
  /** The button: aims at whoever this user targets now (or the first targets, when the entry says so). */
  M.onRuleAgain = async (uuid) => {
    const effect = await fromUuid(uuid), f = mark(effect), item = f ? await fromUuid(f.item) : null, r = item ? rule(item) : null;
    if (!r?.again) return ui.notifications.warn(M.t("MARSHAL.Spell.Over"));
    const same = r.again.same, targets = same ? f.data?.targets ?? [] : [...game.user.targets].map((t) => t.document.uuid);
    if (!targets.length && !r.again.free) return ui.notifications.warn(M.t("MARSHAL.Spell.Target"));
    let pick = f.pick; if (r.again.pick) pick = await M.ruleAsk(item.name, r.pick); if (pick === null && r.again.pick) return;
    const c = { r, item, caster: item.actor, targets: targets.map(tokOf).filter(Boolean) }, asked = r.again.ask ? await r.again.ask(c) : null;
    if (r.again.ask && !asked) return;
    M.ruleSend({ kind: "again", item: f.item, id: f.id, effect: uuid, token: f.from, level: f.level, pick, asked, targets });
  };

  // ---- Zones: an area that acts on who enters it, or starts or ends a turn there ----

  const itemOfTemplate = (doc) => { let d = doc?.flags?.dnd5e?.origin ? fromUuidSync(doc.flags.dnd5e.origin, { strict: false }) : null; if (d && d.documentName !== "Item") d = d.item ?? d.parent; return d?.documentName === "Item" ? d : fromUuidSync(doc?.flags?.dnd5e?.item ?? "", { strict: false }); };
  // Foundry 14 draws a spell's area as a map region; Foundry 13 as a measured template.
  const byRegion = () => (globalThis.game?.release?.generation ?? 13) >= 14;
  const zones = (scene) => [...((byRegion() ? scene?.regions : scene?.templates) ?? [])].flatMap((doc) => { const item = itemOfTemplate(doc), r = item ? rule(item) : null; return r?.zone ? [{ doc, item, r }] : []; });
  const covers = (doc, pts) => { if (doc.documentName === "Region") return pts.some((p) => !!doc.polygonTree?.testPoint(p)); const s = doc.object?.shape; return !!s && pts.some((p) => s.contains(p.x - doc.x, p.y - doc.y)); };
  /** Where a token stands. On Foundry 14 its x and y follow the walking animation; the place it was moved to is the saved one. */
  const spot = (d) => ({ x: d._source?.x ?? d.x, y: d._source?.y ?? d.y });
  M.ruleInside = (doc, t, at = spot(t.document)) => covers(doc, M.squaresOf({ x: at.x, y: at.y, width: t.document.width, height: t.document.height }, canvas.grid.size));
  const seen = new Map(), now = () => (game.combat?.started ? `${game.combat.id}.${game.combat.round}.${game.combat.turn}` : `t${Math.floor(Date.now() / 6000)}`);
  const fresh = (doc, t) => { const k = `${doc.id}.${t.id}`; if (seen.get(k) === now()) return false; seen.set(k, now()); return true; };
  // Those the cast itself already rolled for are not rolled for again this turn.
  const markInside = (uuid, c) => { const id = String(uuid).split(".").pop(); for (const t of c.targets) seen.set(`${id}.${t.id}`, now()); };
  const zoneContext = async (z) => { const cast = z.doc.flags?.dnd5e ?? {}, c = await contextOf({ item: z.item.uuid, level: cast.spellLevel }); if (c) { c.template = z.doc.uuid; c.zone = z.doc; c.data = z.doc.flags?.[NS]?.zone ?? {}; } return c; };
  const zoneAct = async (z, t, when) => {
    const on = z.r.zone.on ?? [];
    if (!on.includes(when) || t.document.hidden && t.actor.statuses.has("ethereal")) return;
    if (!fresh(z.doc, t)) return;
    const c = await zoneContext(z); if (!c) return;
    if (z.r.zone.who && !z.r.zone.who(c, t)) return;
    if (z.r.zone.do) return z.r.zone.do(c, t, when);
    const spec = z.r.zone.roll(c, t), res = await M.ruleSub(c, [t], spec);
    if (z.r.zone.fx) for (const x of spec.save ? res.failed : [t]) await M.ruleFx(c, x, z.r.zone.fx(c, x));
  };
  const zoneTurn = async (t, when) => {
    for (const z of zones(canvas.scene)) {
      if (when === "start" && z.r.zone.drift && z.item.actor?.uuid === t.actor.uuid) await drift(z, t);
      if (M.ruleInside(z.doc, t)) await zoneAct(z, t, when);
    }
  };
  /** A cloud that rolls away from its caster at the start of the caster's turn. */
  const drift = async (z, t) => {
    const d = (z.r.zone.drift / canvas.grid.distance) * canvas.grid.size;
    if (z.doc.documentName === "Region") { const s = z.doc.toObject().shapes, m = s[0]; if (!Number.isFinite(m?.x)) return; const w = Math.atan2(m.y - t.center.y, m.x - t.center.x); await z.doc.update({ shapes: s.map((q) => ({ ...q, x: q.x + Math.cos(w) * d, y: q.y + Math.sin(w) * d })) }); return; }
    const a = Math.atan2(z.doc.y - t.center.y, z.doc.x - t.center.x); await z.doc.update({ x: z.doc.x + Math.cos(a) * d, y: z.doc.y + Math.sin(a) * d });
  };

  /** updateToken: who walked into (or through) a zone. The place it left comes from `options.marshalFrom`. */
  M.onRuleMoved = async (doc, change, options) => {
    if (!isMainGM() || !on() || options?.marshalRule || !("x" in change || "y" in change) || doc.parent !== canvas.scene) return;
    const t = doc.object, from = options?.marshalFrom?.[doc.id]; if (!t?.actor) return;
    if (from) for (const z of zones(canvas.scene)) {
      if (!z.r.zone.on?.includes("enter") || M.ruleInside(z.doc, t, from)) continue;
      const teleport = M.isTeleport?.(doc, options), path = teleport ? [spot(doc)] : M.stepsOf(from, spot(doc), canvas.grid.size);
      if (path.some((p) => M.ruleInside(z.doc, t, p))) await zoneAct(z, t, "enter");
    }
    queueAuras();
  };
  M.onRulePreMove = (doc, change, options) => { if (options && ("x" in change || "y" in change)) (options.marshalFrom ??= {})[doc.id] = spot(doc); };

  // ---- Presence: an effect on whoever stands in an area or near the caster, gone when they leave ----

  let timer = null;
  const queueAuras = () => { clearTimeout(timer); timer = setTimeout(() => M.guard("spellRules", M.ruleAuras)(), 250); };
  M.queueRuleAuras = queueAuras;
  let busy = false;
  M.ruleAuras = async () => {
    if (!isMainGM() || !on() || !canvas?.ready) return;
    if (busy) return queueAuras();
    busy = true;
    try {
      // A presence round a token is measured from where it is drawn, so on 14 it waits for the walk to finish.
      if (byRegion()) await Promise.race([Promise.all(canvas.tokens.placeables.map((t) => t.movementAnimationPromise).filter(Boolean)), new Promise((r) => setTimeout(r, 5000))]);
      const want = [];
      for (const z of zones(canvas.scene)) if (z.r.zone.inside) { const c = await zoneContext(z); if (c) want.push({ c, key: z.doc.id, has: (t) => M.ruleInside(z.doc, t), spec: z.r.zone.inside }); }
      for (const t of canvas.tokens.placeables) for (const e of t.actor?.effects ?? []) {
        const f = mark(e); if (f?.k !== "aura") continue;
        const c = await contextFx(e); if (c?.r.aura) want.push({ c, key: e.id, has: (x) => (x === t ? c.r.aura.self !== false : MidiQOL.computeDistance(t, x, { wallsBlock: false }) <= c.r.aura.ft && MidiQOL.computeDistance(t, x, { wallsBlock: false }) >= 0), spec: c.r.aura.inside });
      }
      // One answer per creature: tokens that share an actor share its effects, so it stands inside when any of them does.
      const who = new Map();
      for (const t of canvas.tokens.placeables) if (t.actor) who.set(t.actor, [...(who.get(t.actor) ?? []), t]);
      for (const [actor, tokens] of who) {
        const have = [...actor.effects].filter((e) => mark(e)?.k === "inside");
        for (const w of want) {
          const mine = have.find((e) => mark(e).data?.key === w.key), t = mine ? null : tokens.find((x) => w.has(x)), spec = t ? w.spec(w.c, t) : null;
          if (spec) await M.ruleFx(w.c, t, { ...spec, k: "inside", data: { key: w.key }, dur: null, stack: true });
        }
        const drop = have.filter((e) => !want.some((w) => w.key === mark(e).data?.key && tokens.some((t) => w.has(t)))).map((e) => e.id).filter((id) => actor.effects.has(id));
        if (drop.length) await actor.deleteEmbeddedDocuments("ActiveEffect", drop);
      }
    } finally { busy = false; }
  };
  /** An area laid or moved, and its going. */
  M.onRuleTemplate = (doc) => { if (isMainGM() && on() && rule(itemOfTemplate(doc))?.zone) queueAuras(); };
  M.onRuleTemplateGone = () => { if (isMainGM() && on()) queueAuras(); };

  /** dnd5e.preLongRest: a sleeper whose rest a spell spoiled gains nothing from it. */
  M.onRuleRest = (actor) => { const e = [...(actor?.effects ?? [])].find((x) => mark(x)?.k === "norest"); if (!e) return true; ui.notifications.warn(M.t("MARSHAL.Spell.NoRest", { name: actor.name, spell: e.name })); e.delete(); return false; };
  /** dnd5e.restCompleted: the penalty of coming back from the dead eases by one each long rest. */
  M.onRuleRested = async (actor, result) => {
    if (!result?.longRest || !actor.isOwner) return;
    for (const e of [...actor.effects]) if (mark(e)?.k === "sick") { const n = (mark(e).data?.n ?? 4) - 1; if (n < 1) await e.delete(); else await e.update({ name: M.t("MARSHAL.Spell.Sick", { n }), changes: M.ruleSickness(n), [`flags.${NS}.${FLAG}.data.n`]: n }); }
  };
  M.ruleSickness = (n) => ["bonuses.abilities.check", "bonuses.abilities.save", "bonuses.mwak.attack", "bonuses.rwak.attack", "bonuses.msak.attack", "bonuses.rsak.attack"].map((k) => ({ key: `system.${k}`, value: `-${n}`, mode: 2, priority: 20 }));

  M.registerSpellRules = (g) => {
    const h = (name, fn) => Hooks.on(name, (...a) => { g("spellRules", fn)(...a); });
    Hooks.on("dnd5e.preUseActivity", (activity) => { try { M.onRuleUse(activity); } catch (err) { M.failed("spellRules", err); } });
    Hooks.on("midi-qol.targetingComplete", async (workflow) => { try { await M.onRuleTargeting(workflow); } catch (err) { M.failed("spellRules", err); } return true; });
    h("midi-qol.RollComplete", (w) => M.onRuleComplete(w));
    // An attack with no damage of its own never reaches RollComplete: its hits are the end of it.
    h("midi-qol.hitsChecked", (w) => (w?.activity?.type === "attack" && !w.activity.damage?.parts?.length && !w.activity.damage?.includeBase ? M.onRuleComplete(w) : undefined));
    h("midi-qol.preTargetDamageApplication", (t, d) => M.onRuleHurt(t, d));
    Hooks.on("preUpdateActor", (a, ch, o) => { M.onRulePreActor(a, ch, o); });
    Hooks.on("preUpdateToken", (d, ch, o) => { M.onRulePreMove(d, ch, o); });
    h("updateActor", (a, ch, o) => M.onRuleActor(a, ch, o));
    h("updateToken", (d, ch, o) => M.onRuleMoved(d, ch, o));
    h("combatTurnChange", (c, p, n) => M.onRuleTurn(c, p, n));
    h("deleteActiveEffect", (e, o) => M.onRuleGone(e, o));
    for (const kind of byRegion() ? ["Region"] : ["MeasuredTemplate"]) {
      h(`create${kind}`, (d) => M.onRuleTemplate(d)); h(`update${kind}`, (d) => M.onRuleTemplate(d)); h(`delete${kind}`, () => M.onRuleTemplateGone());
    }
    h("canvasReady", () => M.queueRuleAuras());
    Hooks.on("dnd5e.preLongRest", (actor) => { try { return M.onRuleRest(actor); } catch (err) { M.failed("spellRules", err); return true; } });
    h("dnd5e.restCompleted", (a, r) => M.onRuleRested(a, r));
    h("renderChatMessageHTML", (message, html) => { for (const b of html.querySelectorAll?.("[data-mar-again]") ?? []) b.addEventListener("click", () => M.press(`${message.id}.again`, () => M.onRuleAgain(b.dataset.marAgain))); });
  };
})();
