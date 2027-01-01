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

  /** The lines a drawn area stands on, as [x0, y0, x1, y1], none longer than `max` pixels. A straight wall along the grid is moved onto the nearest grid line, so it runs between squares and not through the middle of them. Pure. */
  M.wallLines = ({ t, x, y, direction = 0, distance = 0, points = [] }, { size = 100, ft = 5, max = Infinity, rows = [0, 0] } = {}) => {
    const px = (distance / ft) * size, a = (direction * Math.PI) / 180, r2 = (n) => Math.round(n);
    const cut = (p, q) => { const n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / max) || 1); return Array.from({ length: n }, (_, i) => [p[0] + ((q[0] - p[0]) * i) / n, p[1] + ((q[1] - p[1]) * i) / n, p[0] + ((q[0] - p[0]) * (i + 1)) / n, p[1] + ((q[1] - p[1]) * (i + 1)) / n].map(r2)); };
    const ring = (pts) => pts.flatMap((p, i) => cut(p, pts[(i + 1) % pts.length]));
    if (t === "ray") {
      const cos = Math.cos(a), sin = Math.sin(a), line = (n, off) => Math.round((n - off) / size) * size + off;
      if (Math.abs(sin) < 0.02) y = line(y, rows[1]); else if (Math.abs(cos) < 0.02) x = line(x, rows[0]);
      return cut([x, y], [x + cos * px, y + sin * px]);
    }
    if (t === "poly") return ring(points);
    if (t === "circle") return ring(Array.from({ length: 16 }, (_, i) => [x + Math.cos((i * Math.PI) / 8) * px, y + Math.sin((i * Math.PI) / 8) * px]));
    if (t === "rect") { const w = Math.cos(a) * px, h = Math.sin(a) * px; return ring([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]); }
    return [];
  };

  /** One shape of a Foundry 14 region in a template's words: t, x, y, direction, distance and width in feet; a turned box as its corners. Pure. */
  M.shapeForm = (s, { size = 100, ft = 5 } = {}) => {
    const feet = (px) => (Number(px) / size) * ft, turn = Number(s?.rotation) || 0;
    if (s?.type === "circle") return { t: "circle", x: s.x, y: s.y, direction: 0, distance: feet(s.radius) };
    if (s?.type === "ellipse") return { t: "circle", x: s.x, y: s.y, direction: 0, distance: feet(Math.max(s.radiusX, s.radiusY)) };
    if (s?.type === "ring") return { t: "circle", x: s.x, y: s.y, direction: 0, distance: feet((s.radius ?? 0) + (s.outerWidth ?? 0)) };
    if (s?.type === "line") return { t: "ray", x: s.x, y: s.y, direction: turn, distance: feet(s.length), width: feet(s.width) };
    if (s?.type === "cone") return { t: "cone", x: s.x, y: s.y, direction: turn, distance: feet(s.radius), angle: s.angle };
    if (s?.type === "emanation" && Number.isFinite(s.base?.x)) { const w = (s.base.width ?? 1) * size, h = (s.base.height ?? 1) * size; return { t: "circle", x: s.base.x + w / 2, y: s.base.y + h / 2, direction: 0, distance: feet(s.radius + Math.max(w, h) / 2) }; }
    if (s?.type === "rectangle") {
      const l = -(s.anchorX ?? 0) * s.width, u = -(s.anchorY ?? 0) * s.height;
      if (!(turn % 360)) return { t: "rect", x: s.x + l, y: s.y + u, direction: (Math.atan2(s.height, s.width) * 180) / Math.PI, distance: feet(Math.hypot(s.width, s.height)) };
      const a = (turn * Math.PI) / 180, at = (p, q) => [s.x + p * Math.cos(a) - q * Math.sin(a), s.y + p * Math.sin(a) + q * Math.cos(a)];
      return { t: "poly", x: s.x, y: s.y, direction: turn, distance: feet(Math.hypot(s.width, s.height)), points: [at(l, u), at(l + s.width, u), at(l + s.width, u + s.height), at(l, u + s.height)] };
    }
    if (s?.type === "polygon" && s.points?.length > 5) { const p = Array.from({ length: s.points.length / 2 }, (_, i) => [s.points[2 * i], s.points[2 * i + 1]]), mid = (k) => p.reduce((n, q) => n + q[k], 0) / p.length, x = mid(0), y = mid(1); return { t: "poly", x, y, direction: 0, distance: feet(Math.max(...p.map((q) => Math.hypot(q[0] - x, q[1] - y)))), points: p }; }
    return null;
  };

  /** Whether two straight lines, each [x0, y0, x1, y1], cross. Pure. */
  M.linesCross = (p, q) => { const o = (ax, ay, bx, by, cx, cy) => Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)); return o(p[0], p[1], p[2], p[3], q[0], q[1]) !== o(p[0], p[1], p[2], p[3], q[2], q[3]) && o(q[0], q[1], q[2], q[3], p[0], p[1]) !== o(q[0], q[1], q[2], q[3], p[2], p[3]); };

  /** Feet between two tokens' nearest squares, counting a diagonal as one square; side by side is one square. Pure. */
  M.squaresApart = (a, b, size = 100, ft = 5) => {
    const gap = (p, w, q, v) => Math.max(0, q - (p + w), p - (q + v)), W = (d) => (d.width ?? 1) * size, H = (d) => (d.height ?? 1) * size;
    const over = (p, w, q, v) => p < q + v && q < p + w, dx = gap(a.x, W(a), b.x, W(b)), dy = gap(a.y, H(a), b.y, H(b));
    return over(a.x, W(a), b.x, W(b)) && over(a.y, H(a), b.y, H(b)) ? 0 : (Math.ceil(Math.max(dx, dy) / size - 0.01) + 1) * ft;
  };

  /** The free place beside `target` nearest to `mover` (both { x, y, width, height }), or null. `taken` are the others' places. Pure. */
  M.placeBeside = (mover, target, taken = [], size = 100) => {
    const w = (mover.width ?? 1) * size, h = (mover.height ?? 1) * size, step = Math.min(size, w, h), W = (target.width ?? 1) * size, H = (target.height ?? 1) * size;
    const hit = (p, o) => p.x < o.x + (o.width ?? 1) * size - 1 && p.x + w > o.x + 1 && p.y < o.y + (o.height ?? 1) * size - 1 && p.y + h > o.y + 1;
    let best = null;
    for (let x = target.x - w; x <= target.x + W; x += step) for (let y = target.y - h; y <= target.y + H; y += step) {
      const p = { x, y }; if (hit(p, target) || taken.some((o) => hit(p, o))) continue;
      const d = Math.hypot(x - mover.x, y - mover.y); if (!best || d < best.d) best = { ...p, d };
    }
    return best && { x: best.x, y: best.y };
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

  /** At most `n` words of a text, on one line. Pure. */
  M.ruleWords = (text, n = 25) => String(text ?? "").trim().split(/\s+/).filter(Boolean).slice(0, n).join(" ");
  /** A line of text from this screen. Resolves to the text (maybe empty), or null when closed. */
  M.ruleWrite = async (title, text = "", { to = null } = {}) => {
    const esc = M.escape, who = to ? `<div class="form-group"><label>${esc(M.t("MARSHAL.Spell.To"))}</label><select name="to">${Object.entries(to).map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join("")}</select></div>` : "";
    return (await foundry.applications.api.DialogV2.wait({ window: { title }, content: `${text ? `<p>${esc(text)}</p>` : ""}${who}<textarea name="words" rows="3" autofocus></textarea>`,
      buttons: [{ action: "ok", label: M.t("MARSHAL.Spell.Send"), default: true, callback: (ev, button) => { const f = button.form.elements, words = f.words.value.trim(); return to ? { to: f.to.value, words } : words; } }], rejectClose: false })) ?? null;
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
  /** dnd5e.preCreateMeasuredTemplate: dnd5e 6 hangs a "radius" on its caster and carries it along. Ground that is hallowed, overgrown or walled in stays where it was laid, so it is placed as a circle. */
  M.onRuleShape = (activity, config) => {
    if (!byRegion() || !config?.shapes?.some?.((x) => x.type === "emanation")) return;
    const r = rule(activity?.item); if (!r || r.aura || !(r.zone || r.bar || r.wall || r.rough) || !M.ruleActs(r, activity)) return;
    for (const x of config.shapes) if (x.type === "emanation") x.type = "circle";
  };
  /**
   * dnd5e.createMeasuredTemplate: a wall of ten panels is one region of ten shapes on Foundry 14, but midi-qol 14 waits for ten regions
   * and throws a lone one away. For this one use the panels count as what was laid; `M.panelsBack` puts the number back.
   */
  const panels = new Map();
  M.panelsBack = () => { for (const [t, n] of panels) t.count = n; panels.clear(); };
  M.onRulePanels = (activity, laid) => {
    const t = activity?.target?.template, n = Number(t?.count) || 1;
    if (!byRegion() || !Array.isArray(laid) || !laid.length || laid.length >= n) return;
    const r = rule(activity.item); if (!r || !(r.wall || r.rough || r.zone || r.bar || r.arrows)) return;
    if (laid.reduce((k, d) => k + (d.shapes?.length ?? 0), 0) < n) return; // Placing was cut short: midi-qol is right to undo it.
    panels.set(t, t.count); t.count = laid.length;
  };
  /** midi-qol.preTargeting: a spell cast at a place, not a creature, needs no target even where the world asks for one (`noAim`). */
  M.onRulePreTargeting = ({ activity, config } = {}) => { const r = rule(activity?.item); if ((r?.noAim || r?.to === "self") && config && M.ruleActs(r, activity)) { config.midiOptions ??= {}; config.midiOptions.proceedChecks = { ...(config.midiOptions.proceedChecks ?? {}), checkTargets: false }; } return true; };

  /** midi-qol.targetingComplete (awaited): the choice, and what this one cast leaves to Marshal. */
  M.onRuleTargeting = async (workflow) => {
    const item = workflow?.item, r = rule(item);
    if (!r || !workflow.activity || !M.ruleActs(r, workflow.activity)) return;
    if (!game.users.activeGM) { ui.notifications.warn(M.t("MARSHAL.Spell.NoGM", { spell: item.name })); return; }
    const c = { r, ed: r.ed, old: r.ed === "2014", item, caster: workflow.actor, token: workflow.token, level: castLevel(workflow), targets: placed(workflow.targets), workflow };
    c.up = Math.max(0, c.level - (item.system.level ?? 0)); c.dc = dcOf(item); c.mod = modOf(item);
    if (r.pick && !r.summon) {
      const opts = typeof r.pick === "function" ? await r.pick(c) : r.pick;
      if (typeof opts === "string") c.pick = opts;
      else if (opts) {
        c.pick = await M.ruleAsk(item.name, opts, r.pickText ?? "");
        c.pick ??= Object.keys(opts)[0];
      }
    }
    // The live activity is changed for this cast only; onRuleDone puts the item back.
    c.act = workflow.activity;
    const act = workflow.activity, set = (o, k, v) => { try { Object.defineProperty(o, k, { value: v, writable: true, configurable: true, enumerable: true }); } catch { o[k] = v; } };
    if (!r.keep && (r.fx || r.strip) && act.effects?.length) set(act, "effects", []);
    const bare = typeof r.noDamage === "function" ? r.noDamage(c) : r.noDamage;
    if (bare) { if (act.damage?.parts) set(act.damage, "parts", []); if (act.healing) set(act, "healing", zeroHeal(act.healing)); }
    if (r.save && act.save) { const ab = typeof r.save === "function" ? r.save(c) : r.save; if (ab) set(act.save, "ability", new Set([ab])); }
    if (r.alone) set(act, "otherActivity", undefined);
    if (typeof r.noRoll === "function" ? r.noRoll(c) : r.noRoll) { c.bare = true; workflow.targets.clear?.(); workflow.hitTargets?.clear?.(); }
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
    if (r.summon) return; // Its creatures come after the roll: onRuleSummoned takes it from there.
    const targets = c.bare ? c.targets : placed(workflow.targets);
    c.targets = targets; c.failed = placed(workflow.failedSaves);
    const asked = r.ask ? await r.ask(c) : null;
    if (r.ask && asked === false) return;
    M.ruleSend({ kind: "cast", item: item.uuid, id: r.id, caster: c.caster.uuid, token: c.token?.document?.uuid ?? null, level: c.level, pick: c.pick ?? null, asked: asked ?? null, dealt: c.dealt ?? null,
      targets: uuids(targets), failed: uuids(workflow.failedSaves), saved: uuids(workflow.saves), hits: uuids(workflow.hitTargets), template: workflow.templateUuid ?? [...(workflow.templateUuids ?? [])][0] ?? null, user: game.user.id });
  };

  /** dnd5e.postSummon, on the caster's screen: the creatures stand on the map, so the rest of the spell can start. */
  M.onRuleSummoned = async (activity, profile, tokens) => {
    const item = activity?.item, r = rule(item); if (!r?.summon || !tokens?.length) return;
    if (!game.users.activeGM) { ui.notifications.warn(M.t("MARSHAL.Spell.NoGM", { spell: item.name })); return; }
    const targets = [...game.user.targets].map((t) => t.document.uuid), pick = r.again?.pick && targets.length ? await M.ruleAsk(item.name, r.pick) : null;
    const base = item.actor.items.get(item.id), caster = item.actor.token?.object ?? item.actor.getActiveTokens?.()[0];
    M.ruleSend({ kind: "cast", item: (base ?? item).uuid, id: r.id, caster: item.actor.uuid, token: caster?.document?.uuid ?? null, level: (Number(base?.system.level) || 0) + (Number(item.flags?.dnd5e?.scaling) || 0), pick, asked: null, dealt: null,
      targets, failed: [], saved: [], hits: [], template: null, user: game.user.id });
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
      if (c.r.again?.now && c.effect.parent?.effects?.has(c.effect.id)) await againCard(c.effect);
      return;
    }
    if (msg.template) markInside(msg.template, c);
    await runCast(c);
  };

  const runCast = async (c) => {
    // dnd5e puts summoned creatures down before the caster is concentrating: what follows must end with that, so wait for it.
    if (c.r.summon && c.item.system.properties?.has?.("concentration")) for (let i = 0; i < 25 && !concOf(c); i++) await new Promise((r) => setTimeout(r, 200));
    const { r } = c, first = [...c.item.system.activities ?? []][0]?.type;
    const who = r.to ?? (c.failed.length || c.saved.length || first === "save" ? "failed" : first === "attack" ? "hits" : c.targets.length ? "targets" : "self");
    c.who = who === "self" ? [c.token].filter(Boolean) : c[who] ?? [];
    if (r.fx) for (const t of c.who) {
      const spec = typeof r.fx === "function" ? await r.fx(c, t) : r.fx;
      if (spec) await M.ruleFx(c, t, spec);
    }
    if (r.fxSaved) for (const t of c.saved) await M.ruleFx(c, t, typeof r.fxSaved === "function" ? r.fxSaved(c, t) : r.fxSaved);
    if (r.do) await r.do(c);
    if (r.again && c.token && !c.stop) { const e = await M.ruleFx(c, c.token, { name: c.item.name, dur: r.again.dur ?? 60, k: "again", data: { ...(c.data ?? {}), targets: c.hits.length ? c.hits.map((t) => t.document.uuid) : c.targets.map((t) => t.document.uuid) } }); if (e && r.again.now) await againCard(e); }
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

  /** A round area `ft` across its radius at a point, that goes when the spell does. */
  M.ruleCircle = async (c, p, ft, { pick = null, data = null, hidden = false } = {}) => { const conc = concOf(c);
    if (byRegion()) {
      const [doc] = await canvas.scene.createEmbeddedDocuments("Region", [{ name: c.item.name, color: game.user.color, shapes: [{ type: "circle", x: p.x, y: p.y, radius: (ft / canvas.grid.distance) * canvas.grid.size }], levels: canvas.level?.id ? [canvas.level.id] : [],
        visibility: hidden ? CONST.REGION_VISIBILITY.GAMEMASTER : CONST.REGION_VISIBILITY.ALWAYS, highlightMode: "coverage", flags: { dnd5e: { activity: [...c.item.system.activities][0].uuid, item: c.item.uuid, spellLevel: c.level, ...(conc ? { dependentOn: conc.uuid } : {}) }, ...(pick || data ? { [NS]: { zone: { ...(data ?? {}), pick } } } : {}) } }]);
      return doc ?? null;
    }
    const [doc] = await canvas.scene.createEmbeddedDocuments("MeasuredTemplate", [{ t: "circle", x: p.x, y: p.y, distance: ft, hidden, user: game.user.id, flags: { dnd5e: { origin: [...c.item.system.activities][0].uuid, item: c.item.uuid, spellLevel: c.level, ...(conc ? { dependentOn: conc.uuid } : {}) }, ...(pick || data ? { [NS]: { zone: { ...(data ?? {}), pick } } } : {}) } }]); return doc ?? null; };

  /** Not again this turn for this creature in this area. */
  /** An "instantaneous" spell whose ground stays changed: midi-qol clears the area it saw laid away soon after, so a copy of Marshal's own takes its place. */
  M.ruleLasts = async (doc) => {
    const data = doc.toObject(); delete data._id; if (data.flags?.dnd5e) delete data.flags.dnd5e.dependentOn;
    const [own] = await doc.parent.createEmbeddedDocuments(doc.documentName, [data]); if (!own) return doc;
    await doc.delete().catch(() => null); return own;
  };
  M.ruleOnce = (doc, t) => { seen.set(`${doc.id}.${t.id}`, now()); };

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
   * `spec`: save (ability) or attack (true, or "melee"), damage [[formula, type]], half. Resolves to { failed, saved, hits }.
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
      ...(save ? { save: { ability: [].concat(save), dc: { calculation: "", formula: String(dc ?? c.dc) } } } : {}), ...(attack ? { attack: { type: { value: attack === "melee" ? "melee" : "ranged", classification: "spell" } } } : {}) } };
    const item = new CONFIG.Item.documentClass(data, { parent: c.caster });
    item.prepareData(); item.prepareFinalAttributes?.();
    const w = await MidiQOL.completeActivityUse(item.system.activities.get(id), { consume: false, create: { measuredTemplate: false }, concentration: { begin: false },
      midiOptions: { targetUuids: list.map((t) => t.document.uuid), configureDialog: false, ignoreUserTargets: true, workflowOptions: { autoRollAttack: true, autoRollDamage: "always", autoFastAttack: true, autoFastDamage: true, targetConfirmation: "none" } } }, { configure: false }, {});
    return { failed: placed(w?.failedSaves), saved: placed(w?.saves), hits: placed(w?.hitTargets) };
  };

  /** A plain line in chat; `secret` keeps it to the GM and whoever plays the caster. */
  M.ruleSay = (c, html, { secret = false } = {}) => ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: c.caster, token: c.token?.document }), content: M.frame({ cls: "mar-rule", title: c.item.name, body: `<p>${html}</p>` }),
    ...(secret ? { whisper: game.users.filter((u) => u.isGM || c.caster?.testUserPermission(u, "OWNER")).map((u) => u.id) } : {}) });

  /** The players who play a creature; never the GMs. */
  M.rulePlayers = (actor) => game.users.filter((u) => !u.isGM && actor?.testUserPermission?.(u, "OWNER")).map((u) => u.id);
  /** A line for these users and the GMs only. */
  M.ruleTell = (c, ids, html) => ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: c.caster, token: c.token?.document }), content: M.frame({ cls: "mar-rule", title: c.item.name, body: `<p>${html}</p>` }), whisper: [...new Set([...ids, ...game.users.filter((u) => u.isGM).map((u) => u.id)])] });

  /** Put a creature from a compendium on the map for a spell. `from`: a uuid, or a name to look for. Resolves to its token, or null. */
  M.ruleConjure = async (c, from, p, { name = null, side = null, system = {}, size = null, own = true, img = null } = {}) => {
    let src = String(from).startsWith("Compendium.") ? await fromUuid(from) : null;
    if (!src) for (const pack of game.packs.filter((x) => x.documentName === "Actor")) { const e = (await pack.getIndex()).find((x) => x.name.toLowerCase() === String(name ?? from).toLowerCase()); if (e) { src = await fromUuid(e.uuid); break; } }
    if (!src) { M.ruleSay(c, M.t("MARSHAL.Spell.NoCreature", { name: M.escape(name ?? from) }), { secret: true }); return null; }
    const d = src.toObject(), g = canvas.grid.size; delete d._id; delete d.folder;
    foundry.utils.mergeObject(d, { name: name ?? d.name, ownership: own ? foundry.utils.deepClone(c.caster.ownership) : { default: 0 }, system });
    foundry.utils.setProperty(d, `flags.${NS}.made`, c.item.uuid);
    Object.assign(d.prototypeToken, { name: name ?? d.prototypeToken.name, actorLink: false, disposition: side ?? c.token?.document.disposition ?? 1, ...(size ? { width: size, height: size } : {}) });
    // The system's own summons borrow some art from the paid books: without that book the spell's own icon stands in.
    const lost = /^modules\/([^/]+)\//.exec(d.prototypeToken.texture?.src ?? "")?.[1];
    if (img || (lost && !game.modules.get(lost)?.active)) foundry.utils.setProperty(d, "prototypeToken.texture.src", img ?? c.item.img);
    const face = /^modules\/([^/]+)\//.exec(d.img ?? "")?.[1]; if (face && !game.modules.get(face)?.active) d.img = c.item.img;
    const actor = await Actor.implementation.create(d), w = d.prototypeToken.width ?? 1, h = d.prototypeToken.height ?? 1;
    const s = canvas.grid.getSnappedPoint({ x: p.x - (w * g) / 2, y: p.y - (h * g) / 2 }, { mode: CONST.GRID_SNAPPING_MODES.TOP_LEFT_VERTEX }), doc = (await actor.getTokenDocument({ x: s.x, y: s.y })).toObject();
    delete doc._id; foundry.utils.setProperty(doc, `flags.${NS}.summon`, c.item.uuid);
    const [made] = await canvas.scene.createEmbeddedDocuments("Token", [doc]);
    return made?.object ?? null;
  };
  /** What a spell made stays for good: a later casting does not clear it. */
  M.ruleKeep = (t) => game.actors.get(t.document.actorId)?.unsetFlag(NS, "made");
  /** What a spell put on the map goes, with any actor Marshal made for it. */
  M.ruleDismiss = async (c) => {
    // midi-qol clears dnd5e's own summons a moment after concentration ends: only what is left then is ours to clear.
    await new Promise((r) => setTimeout(r, 1200));
    const l = M.ruleSummons(c).map((t) => t.id).filter((id) => canvas.scene.tokens.has(id)); if (l.length) await canvas.scene.deleteEmbeddedDocuments("Token", l).catch(() => null);
    for (const a of game.actors.filter((x) => x.flags?.[NS]?.made === c.item.uuid)) await a.delete();
  };

  /** Where travellers stand round a point, a square each, on no square `taken` says is full. Pure. */
  M.ruleSpread = (n, p, size, taken = () => false) => { const out = []; for (let r = 0; out.length < n; r++) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (Math.max(Math.abs(i), Math.abs(j)) === r && out.length < n) { const q = { x: p.x + i * size, y: p.y + j * size }; if (r > 20 || !taken(q)) out.push(q); } return out; };
  /** A spell that carries creatures away: the GM says where. Same map: a click. Another map: the tokens move there and their players follow. */
  M.ruleTravel = async (c, tokens, text = "") => {
    const list = tokens.filter((t) => t?.actor); if (!list.length) return;
    const maps = Object.fromEntries(game.scenes.filter((s) => s.navigation && s !== canvas.scene).sort((a, b) => a.name.localeCompare(b.name)).map((s) => [s.id, s.navName || s.name]));
    const to = await M.ruleAsk(c.item.name, { here: M.t("MARSHAL.Spell.Here"), ...maps, none: M.t("MARSHAL.Spell.ByHand") }, text || M.t("MARSHAL.Spell.WhereTo", { names: list.map((t) => t.name).join(", ") }));
    if (!to || to === "none") return;
    if (to === "here") { const p = await M.rulePoint(M.t("MARSHAL.Spell.Arrive")); if (p) await Promise.all(M.ruleSpread(list.length, p, canvas.grid.size, (q) => canvas.tokens.placeables.some((t) => !list.includes(t) && t.bounds.contains(q.x, q.y))).map((q, i) => M.ruleMove(list[i], q, { jump: true }))); return; }
    const scene = game.scenes.get(to), g = scene.grid.size, d = scene.dimensions, at = Number.isFinite(scene.initial?.x) ? scene.initial : { x: d.sceneX + d.sceneWidth / 2, y: d.sceneY + d.sceneHeight / 2 };
    const docs = M.ruleSpread(list.length, { x: Math.floor(at.x / g) * g, y: Math.floor(at.y / g) * g }, g).map((q, i) => { const o = list[i].document.toObject(); delete o._id; return { ...o, ...q }; });
    await scene.createEmbeddedDocuments("Token", docs);
    await canvas.scene.deleteEmbeddedDocuments("Token", list.map((t) => t.id));
    for (const id of new Set(list.flatMap((t) => M.rulePlayers(t.actor)))) if (game.users.get(id)?.active) game.socket.emit("pullToScene", scene.id, id);
  };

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

  /** Move a token without its walking there. A shove stops at whoever stands in the way; `jump` is a teleport, which passes them. */
  M.ruleMove = async (t, p, { jump = false } = {}) => {
    const g = canvas.grid.size, w = t.document.width * g, h = t.document.height * g, s = canvas.grid.getSnappedPoint({ x: p.x - w / 2, y: p.y - h / 2 }, { mode: CONST.GRID_SNAPPING_MODES.TOP_LEFT_VERTEX });
    if (jump) return void (await t.document.move([{ x: s.x, y: s.y, action: "blink" }], { marshalDrag: true, constrainOptions: { ignoreWalls: true, ignoreCost: true, ignoreTokens: true } }));
    await t.document.update({ x: s.x, y: s.y }, { animate: true, marshalDrag: true });
  };

  /** The creatures a casting put on the map: dnd5e marks its own, Marshal the ones it made. */
  M.ruleSummons = (c) => canvas.tokens.placeables.filter((t) => t.actor && (t.document.flags?.[NS]?.summon === c.item.uuid || String(t.actor.flags?.dnd5e?.summon?.origin ?? "").startsWith(c.item.uuid)));

  /** Move a summoned thing up to `ft` feet so it stands beside `target`. Answers whether it is beside it now. */
  M.ruleDrive = async (t, target, ft, { settle = true } = {}) => {
    const size = canvas.grid.size, feet = canvas.grid.distance, near = () => M.squaresApart(t.document, target.document, size, feet) <= feet;
    if (near()) return true;
    const p = M.placeBeside(t.document, target.document, canvas.tokens.placeables.filter((x) => x !== t && x !== target).map((x) => x.document), size);
    if (!p || (Math.max(Math.abs(p.x - t.document.x), Math.abs(p.y - t.document.y)) / size) * feet > ft + 0.1) return false;
    await t.document.update({ x: p.x, y: p.y, elevation: target.document.elevation ?? 0 }, { animate: true, marshalDrag: true, marshalRule: true });
    // midi-qol measures reach from where the token is drawn: let the glide finish first.
    if (settle) await M.ruleSettle(t);
    return true;
  };
  M.ruleSettle = async (t) => { try { await Promise.race([Promise.resolve(t.movementAnimationPromise), new Promise((r) => setTimeout(r, 4000))]); } catch { /* cut short by another move */ } };

  /** Use an attack on a summoned creature's own sheet against `target`. */
  M.ruleStrike = async (t, target) => {
    const act = t.actor.items.contents.flatMap((i) => [...(i.system.activities ?? [])]).find((a) => a.type === "attack"); if (!act) return null;
    return MidiQOL.completeActivityUse(act, { consume: false, midiOptions: { targetUuids: [target.document.uuid], configureDialog: false, ignoreUserTargets: true, workflowOptions: { autoRollAttack: true, autoRollDamage: "onHit", autoFastAttack: true, autoFastDamage: true, targetConfirmation: "none", notReaction: true } } }, { configure: false }, {});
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
    // A creature the spell does nothing to: neither hurt nor healed.
    if (c?.r.spare?.(c, token)) { for (const x of new Set([d.damageDetail, d.rawDamageDetail, ...Object.values(d.damageDetails ?? {})].filter(Array.isArray).flat())) if (x && Number.isFinite(x.value)) x.value = 0; d.hpDamage = d.tempDamage = d.totalDamage = 0; d.healingAdjustedTotalDamage = 0; d.newHP = d.oldHP; d.newTempHP = d.oldTempHP; return; }
    if (c?.r.capHp) { const most = Math.max(0, (d.oldHP ?? actor.system.attributes.hp.value) - c.r.capHp); if (d.hpDamage > most) { const k = most / Math.max(d.hpDamage, Number(d.healingAdjustedTotalDamage ?? d.totalDamage) || 0), all = [d.damageDetail, d.rawDamageDetail, ...Object.values(d.damageDetails ?? {})].filter(Array.isArray); for (const x of new Set(all.flat())) if (x && Number.isFinite(x.value)) x.value = x.value * k + 1e-6; d.hpDamage = most; d.newHP = c.r.capHp; d.totalDamage = d.healingAdjustedTotalDamage = most; } (c.dealt ??= {})[(M.tokenDoc(token) ?? token).uuid] = d.hpDamage; }
    const form = [...actor.effects].find((e) => mark(e)?.k === "form");
    if (form && actor.isPolymorphed) overflow.set(actor.uuid, Math.max(0, (d.totalDamage ?? 0) - (d.oldHP ?? 0) - (d.oldTempHP ?? 0)));
  };
  /** midi-qol.preTargetSave: some creatures are worse at resisting a spell (`badSave`). */
  M.onRuleSaving = (token, workflow, details) => { const c = running.get(workflow); if (c?.r.badSave?.(c, token) && details) details.disadvantage = true; };
  /** midi-qol.RollComplete, on the attacker's screen: an effect that counts its bearer's attacks (`struck`). */
  M.onRuleStruck = async (workflow) => {
    if (!on() || workflow?.activity?.type !== "attack" || workflow.aborted) return;
    for (const e of [...(workflow.actor?.effects ?? [])]) { const f = mark(e), r = f && M.SPELL_RULES[f.id]; if (!r || !(r.struck || r["2014"]?.struck || r["2024"]?.struck)) continue; const c = await contextFx(e); if (c?.r.struck) await c.r.struck(c, e, workflow); }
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
      const c = await contextFx(e); if (c?.r.hurt) await c.r.hurt(c, e, down);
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
    const c = { r, ed: r.ed, old: r.ed === "2014", item, caster: item.actor, token: tokOf(f.from) ?? item.actor.getActiveTokens()[0] ?? null, data: f.data ?? {}, targets: targets.map(tokOf).filter(Boolean) }, asked = r.again.ask ? await r.again.ask(c) : null;
    if (r.again.ask && !asked) return;
    M.ruleSend({ kind: "again", item: f.item, id: f.id, effect: uuid, token: f.from, level: f.level, pick, asked, targets });
  };

  // ---- Zones: an area that acts on who enters it, or starts or ends a turn there ----

  const itemOfTemplate = (doc) => { let d = doc?.flags?.dnd5e?.origin ? fromUuidSync(doc.flags.dnd5e.origin, { strict: false }) : null; if (d && d.documentName !== "Item") d = d.item ?? d.parent; return d?.documentName === "Item" ? d : fromUuidSync(doc?.flags?.dnd5e?.item ?? "", { strict: false }); };
  M.areaItem = itemOfTemplate;
  // Foundry 14 draws a spell's area as a map region; Foundry 13 as a measured template.
  const byRegion = () => (globalThis.game?.release?.generation ?? 13) >= 14;
  /** The spell areas on a map, whichever kind this Foundry draws. */
  M.spellAreas = (scene = canvas.scene) => (byRegion() ? [...(scene?.regions ?? [])].filter((d) => M.isAreaRegion(d)) : [...(scene?.templates ?? [])]);
  M.spellArea = (id, scene = canvas.scene) => (byRegion() ? scene?.regions : scene?.templates)?.get(id) ?? null;
  /** An area in a template's words; a region with several shapes answers for each. */
  const scaleOf = (doc) => { const g = doc.parent?.grid ?? canvas.grid; return { size: g.size, ft: g.distance }; };
  const formsOf = (doc) => (doc?.documentName !== "Region" ? (doc ? [doc] : []) : (doc.toObject().shapes ?? []).filter((s) => !s.hole).map((s) => M.shapeForm(s, scaleOf(doc))).filter(Boolean));
  M.areaForm = (doc) => formsOf(doc)[0] ?? null;
  /** Its point of origin: the middle of a round one, the corner of a square one. */
  M.areaPoint = (doc) => { const f = M.areaForm(doc); return Number.isFinite(f?.x) ? { x: f.x, y: f.y } : null; };
  /** Carries an area along by so many pixels. One that rides on a token stays with it. */
  M.areaShift = (doc, by) => {
    if (doc.documentName !== "Region") return doc.update({ x: doc.x + by.x, y: doc.y + by.y });
    const moved = (s) => (s.type === "polygon" ? { ...s, points: s.points.map((n, i) => n + (i % 2 ? by.y : by.x)) } : Number.isFinite(s.x) ? { ...s, x: s.x + by.x, y: s.y + by.y } : s);
    return doc.update({ shapes: doc.toObject().shapes.map(moved) });
  };
  const zones = (scene) => M.spellAreas(scene).flatMap((doc) => { const item = itemOfTemplate(doc), r = item ? rule(item) : null; return r?.zone ? [{ doc, item, r }] : []; });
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
    const p = M.areaPoint(z.doc); if (!p) return;
    const a = Math.atan2(p.y - t.center.y, p.x - t.center.x); await M.areaShift(z.doc, { x: Math.cos(a) * d, y: Math.sin(a) * d });
  };

  /** updateToken: who walked into (or through) a zone. The place it left comes from `options.marshalFrom`. */
  M.onRuleMoved = async (doc, change, options) => {
    if (isMainGM() && on() && ("x" in change || "y" in change)) await pushed(doc, options);
    if (!isMainGM() || !on() || options?.marshalRule || !("x" in change || "y" in change) || doc.parent !== canvas.scene) return;
    const t = doc.object, from = options?.marshalFrom?.[doc.id]; if (!t?.actor) return;
    if (from) for (const z of zones(canvas.scene)) {
      if (!z.r.zone.on?.includes("enter") || M.ruleInside(z.doc, t, from)) continue;
      const teleport = M.isTeleport?.(doc, options), path = teleport ? [spot(doc)] : M.stepsOf(from, spot(doc), canvas.grid.size);
      if (path.some((p) => M.ruleInside(z.doc, t, p))) await zoneAct(z, t, "enter");
    }
    if (from) await chilled(t, from, options);
    queueAuras();
  };
  M.onRulePreMove = (doc, change, options) => { if (options && ("x" in change || "y" in change)) (options.marshalFrom ??= {})[doc.id] = spot(doc); };

  // ---- Barriers: an area some creatures cannot cross (`bar`: ft for one round its caster, who, out, when) ----

  const light = (item, r, data = {}) => ({ r, ed: r.ed, old: r.ed === "2014", item, caster: item.actor, data });
  const bars = (scene) => {
    const out = [];
    for (const doc of M.spellAreas(scene)) { const item = itemOfTemplate(doc), r = item ? rule(item) : null; if (r?.bar && !r.bar.ft && r.bar.when?.(doc) !== false) out.push({ r, c: light(item, r, doc.flags?.[NS]?.zone), has: (t, at) => M.ruleInside(doc, t, at) }); }
    for (const x of scene?.tokens ?? []) for (const e of x.actor?.effects ?? []) { const f = mark(e); if (f?.k !== "aura" || !M.SPELL_RULES[f.id]?.bar) continue; const item = fromUuidSync(f.item, { strict: false }), r = item ? rule(item) : null; if (r?.bar?.ft) out.push({ r, effect: e, own: x, c: light(item, r, f.data), has: (t, at) => t.document !== x && M.squaresApart({ x: at?.x ?? t.document.x, y: at?.y ?? t.document.y, width: t.document.width, height: t.document.height }, x, scene.grid.size, scene.grid.distance) <= r.bar.ft }); }
    return out;
  };
  /** preUpdateToken, on the mover's screen: false when a barrier stops this move. Teleports and shoves pass; so does a GM holding Alt. */
  M.onRuleBarrier = (doc, change, options) => {
    if (!on() || !doc.actor || !doc.object || doc.parent !== canvas.scene || !("x" in change || "y" in change)) return true;
    if (options?.marshalDrag || options?.marshalRule || options?.teleport || M.isTeleport?.(doc, options) || M.gmOverride?.()) return true;
    const t = doc.object, from = spot(doc), to = { x: change.x ?? from.x, y: change.y ?? from.y };
    for (const b of bars(canvas.scene)) {
      if (b.own === doc || (b.r.bar.who && !b.r.bar.who(b.c, t))) continue;
      const inside = b.has(t, from); if (inside && !b.r.bar.out) continue;
      if (!M.stepsOf(from, to, canvas.grid.size).some((p) => b.has(t, p) !== inside)) continue;
      M.sayWhy?.(doc, M.t("MARSHAL.Spell.Barred", { name: doc.name, spell: b.c.item.name }), b.c.item.name);
      return false;
    }
    return true;
  };
  /** A barrier walked into a creature it keeps out: the spell ends. */
  const pushed = async (doc, options) => {
    const from = options?.marshalFrom?.[doc.id]; if (!from || doc.parent !== canvas.scene) return;
    for (const b of bars(canvas.scene)) {
      if (b.own !== doc) continue;
      const apart = (at, t) => M.squaresApart({ x: at.x, y: at.y, width: doc.width, height: doc.height }, t.document, canvas.grid.size, canvas.grid.distance);
      const hit = canvas.tokens.placeables.find((t) => t.actor && t.document !== doc && !t.actor.statuses.has("dead") && b.r.bar.who(b.c, t) && apart(from, t) > b.r.bar.ft && apart(doc, t) <= b.r.bar.ft);
      if (!hit) continue;
      const c = await contextFx(b.effect); if (c) M.ruleSay(c, M.t("MARSHAL.Spell.Pushed", { name: M.escape(hit.name) }));
      const conc = c && concOf(c); await (conc ?? b.effect).delete();
    }
  };

  // ---- Solid walls: Foundry walls along the area while it lasts (`wall`: sight, light, cold, breaks) ----

  const wallSpec = (doc) => { const item = itemOfTemplate(doc), r = item ? rule(item) : null, w = typeof r?.wall === "function" ? r.wall(doc) : r?.wall; return w ? { item, r, w } : null; };
  const wallsOf = (scene, test) => [...(scene?.walls ?? [])].filter((x) => { const f = x.flags?.[NS]?.spellWall; return !!f && test(f); });
  const queue = new Map(); // One wall job at a time for each template: a quick second change must not leave two walls.
  const wallJob = (id, fn) => { const p = (queue.get(id) ?? Promise.resolve()).then(fn, fn); queue.set(id, p.finally(() => { if (queue.get(id) === p) queue.delete(id); })); return p; };
  M.ruleWalls = (doc) => wallJob(doc.id, async () => {
    const scene = doc.parent, had = wallsOf(scene, (f) => f.doc === doc.id).map((x) => x.id);
    if (had.length) await scene.deleteEmbeddedDocuments("Wall", had, { marshalRule: true });
    const s = M.spellArea(doc.id, scene) ? wallSpec(doc) : null; if (!s) return;
    const size = scene.grid.size, ft = scene.grid.distance, d = scene.dimensions;
    const sense = CONST.EDGE_SENSE_TYPES ?? CONST.WALL_SENSE_TYPES, none = sense.NONE, all = sense.NORMAL;
    // A region is cut off at walls that stop movement: its own must not cut it.
    if (doc.documentName === "Region" && !s.w.open && doc.restriction?.enabled) await doc.update({ "restriction.enabled": false }, { marshalRule: true });
    const lines = formsOf(doc).flatMap((f) => M.wallLines(f, { size, ft, max: (10 / ft) * size, rows: [d.sceneX % size, d.sceneY % size] }));
    await scene.createEmbeddedDocuments("Wall", lines.filter((l) => l[0] !== l[2] || l[1] !== l[3]).map((c) => ({ c, move: s.w.open ? CONST.WALL_MOVEMENT_TYPES.NONE : CONST.WALL_MOVEMENT_TYPES.NORMAL, sight: s.w.sight ? all : none, light: s.w.light ? all : none, sound: none, door: 0, ...(doc.documentName === "Region" ? { levels: [...(doc.levels ?? [])] } : {}), flags: { [NS]: { spellWall: { doc: doc.id, item: s.item.uuid, cold: !!s.w.cold } } } })));
    // The area may have gone while its walls went up: they go with it.
    if (!M.spellArea(doc.id, scene)) { const l = wallsOf(scene, (f) => f.doc === doc.id).map((x) => x.id); if (l.length) await scene.deleteEmbeddedDocuments("Wall", l, { marshalRule: true }); return; }
    if (s.w.breaks) breakCard(s);
  });
  /** One card to the GM for a wall that can be broken: a section is taken away with a click. */
  const cards = new Map();
  const breakCard = (s) => { clearTimeout(cards.get(s.item.uuid)); cards.set(s.item.uuid, setTimeout(M.guard("spellRules", async () => {
    for (const m of game.messages.filter((x) => x.flags?.[NS]?.wall === s.item.uuid)) await m.delete();
    await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: s.item.actor }), whisper: game.users.filter((u) => u.isGM).map((u) => u.id), flags: { [NS]: { wall: s.item.uuid } },
      content: M.frame({ cls: "mar-rule", title: s.item.name, body: `<p>${M.escape(s.w.breaks)}</p><div class="mar-btns"><button type="button" class="mar-btn mar-main" data-mar-break="${M.escape(s.item.uuid)}">${M.escape(M.t("MARSHAL.Spell.Break"))}</button></div>` }) });
  }), 1200)); };
  M.onRuleBreak = async (uuid) => {
    if (!game.user.isGM) return;
    const walls = wallsOf(canvas.scene, (f) => f.item === uuid); if (!walls.length) return ui.notifications.warn(M.t("MARSHAL.Spell.Over"));
    const p = await M.rulePoint(M.t("MARSHAL.Spell.BreakWhere")); if (!p) return;
    const far = (x) => foundry.utils.closestPointToSegment(p, { x: x.c[0], y: x.c[1] }, { x: x.c[2], y: x.c[3] }), off = (x) => { const q = far(x); return Math.hypot(q.x - p.x, q.y - p.y); };
    const w = walls.sort((a, b) => off(a) - off(b))[0];
    if (off(w) > canvas.grid.size) return ui.notifications.warn(M.t("MARSHAL.Spell.BreakMiss"));
    await w.delete();
  };
  /** deleteWall: a broken section of a cold wall leaves its cold behind. */
  M.onRuleWallGone = async (wall, options) => {
    const f = wall.flags?.[NS]?.spellWall; if (!isMainGM() || !on() || !f?.cold || options?.marshalRule) return;
    const doc = wall.parent && M.spellArea(f.doc, wall.parent); if (doc) await doc.setFlag(NS, "cold", [...(doc.flags?.[NS]?.cold ?? []), { c: [...wall.c] }]);
  };
  const chilled = async (t, from, options) => {
    if (M.isTeleport?.(t.document, options)) return;
    const half = { x: (t.document.width * canvas.grid.size) / 2, y: (t.document.height * canvas.grid.size) / 2 }, to = spot(t.document), path = [from.x + half.x, from.y + half.y, to.x + half.x, to.y + half.y];
    for (const doc of M.spellAreas()) {
      const cold = doc.flags?.[NS]?.cold; if (!cold?.some((x) => M.linesCross(path, x.c))) continue;
      const item = itemOfTemplate(doc), r = item ? rule(item) : null; if (!r?.cold || !fresh(doc, t)) continue;
      const c = await zoneContext({ doc, item, r }); if (c) await M.ruleSub(c, [t], r.cold(c));
    }
  };

  /** midi-qol.hitsChecked: an arrow, bolt or thrown weapon does not get through a wall of wind (`arrows`). */
  M.onRuleArrows = async (workflow) => {
    const a = workflow?.activity, me = workflow?.token; if (!on() || a?.type !== "attack" || !me?.center || !workflow.hitTargets?.size) return;
    if (a.actionType !== "rwak" || /\b(rock|boulder)\b/i.test(workflow.item?.name ?? "")) return;
    for (const doc of M.spellAreas()) {
      const item = itemOfTemplate(doc), r = item ? rule(item) : null; if (!r?.arrows) continue;
      const lines = formsOf(doc).flatMap((f) => M.wallLines(f, { size: canvas.grid.size, ft: canvas.grid.distance }));
      for (const t of [...workflow.hitTargets]) if (lines.some((l) => M.linesCross([me.center.x, me.center.y, t.center.x, t.center.y], l))) {
        workflow.hitTargets.delete(t); workflow.hitTargetsEC?.delete?.(t);
        await M.ruleSay({ item, caster: item.actor, token: null }, M.t("MARSHAL.Spell.Deflected", { name: M.escape(t.name) }));
      }
    }
  };

  // ---- Rough ground: a region that slows whoever crosses the area (`rough`: how many feet each foot costs) ----

  /** The shape of a region that covers a drawn area. Pure. */
  M.roughShape = ({ t, x, y, direction = 0, distance = 0, width = 0, angle = 0 }, { size = 100, ft = 5 } = {}) => {
    const px = (distance / ft) * size, a = (direction * Math.PI) / 180, r = Math.round, poly = (pts) => ({ type: "polygon", points: pts.flat().map(r), hole: false });
    if (t === "circle") return { type: "ellipse", x: r(x), y: r(y), radiusX: r(px), radiusY: r(px), rotation: 0, hole: false };
    if (t === "rect") { const w = Math.cos(a) * px, h = Math.sin(a) * px; return { type: "rectangle", x: r(Math.min(x, x + w)), y: r(Math.min(y, y + h)), width: r(Math.abs(w)), height: r(Math.abs(h)), rotation: 0, hole: false }; }
    if (t === "ray") { const w = ((width || ft) / ft) * size / 2, n = [-Math.sin(a) * w, Math.cos(a) * w], q = [x + Math.cos(a) * px, y + Math.sin(a) * px]; return poly([[x + n[0], y + n[1]], [q[0] + n[0], q[1] + n[1]], [q[0] - n[0], q[1] - n[1]], [x - n[0], y - n[1]]]); }
    const half = ((angle || 53.13) * Math.PI) / 360, arc = Array.from({ length: 9 }, (_, i) => a - half + (half * i) / 4);
    return poly([[x, y], ...arc.map((b) => [x + Math.cos(b) * px, y + Math.sin(b) * px])]);
  };
  /** Does this region already slow whoever crosses it, by a behaviour of its own? False for a template. Pure on the document. */
  M.regionSlows = (doc) => doc?.documentName === "Region" && [...(doc.behaviors ?? [])].some((b) => !b?.disabled && ["dnd5e.difficultTerrain", "modifyMovementCost"].includes(b?.type));
  const roughOf = (doc) => { const item = itemOfTemplate(doc), r = item ? rule(item) : null, w = typeof r?.rough === "function" ? r.rough(doc) : r?.rough; return w ? { item, w: typeof w === "number" ? { cost: w } : w } : null; };
  const roughs = (scene, id) => [...(scene?.regions ?? [])].filter((x) => x.flags?.[NS]?.rough === id);
  M.ruleRough = (doc) => wallJob(`${doc.id}.rough`, async () => {
    // 0.45.3: a D&D 5e 6 spell region that slows by itself (its own Difficult Terrain or movement cost behaviour) needs no second one.
    const scene = doc.parent, s = M.spellArea(doc.id, scene) && !M.regionSlows(doc) ? roughOf(doc) : null, had = roughs(scene, doc.id);
    if (had.length && !(s === null && had[0].flags[NS].stays)) await scene.deleteEmbeddedDocuments("Region", had.map((x) => x.id));
    if (!s) return;
    const cost = Math.min(5, s.w.cost), behavior = cost === 2 ? { type: "dnd5e.difficultTerrain", name: s.item.name } : { type: "modifyMovementCost", name: s.item.name, system: { difficulties: { walk: cost } } };
    await scene.createEmbeddedDocuments("Region", [{ name: s.item.name, color: "#7a8a4a", shapes: doc.documentName === "Region" ? doc.toObject().shapes : [M.roughShape(doc.toObject(), { size: scene.grid.size, ft: scene.grid.distance })], ...(doc.documentName === "Region" ? { levels: [...(doc.levels ?? [])] } : {}), behaviors: [behavior], visibility: CONST.REGION_VISIBILITY.LAYER, flags: { [NS]: { rough: doc.id, stays: !!s.w.stays } } }]);
  });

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
        const c = await contextFx(e); if (c?.r.aura) want.push({ c, key: e.id, has: (x) => !!c.r.aura.inside && (x === t ? c.r.aura.self !== false : MidiQOL.computeDistance(t, x, { wallsBlock: false }) <= c.r.aura.ft && MidiQOL.computeDistance(t, x, { wallsBlock: false }) >= 0), spec: c.r.aura.inside });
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
  /** An area laid, moved or gone. A region of the map that no spell drew is none of ours. */
  const wallsHere = (doc) => doc?.documentName !== "Region" || M.isAreaRegion(doc);
  const AREA_KEYS = ["x", "y", "direction", "distance", "t", "shapes"];
  M.onRuleTemplate = (doc) => { if (!isMainGM() || !on()) return; if (rule(itemOfTemplate(doc))?.zone) queueAuras(); if (wallsHere(doc) && roughOf(doc)) M.ruleRough(doc); if (wallsHere(doc) && wallSpec(doc)) return M.ruleWalls(doc); };
  /** An area moved: auras are counted again, and a wall that was moved or turned stands where its area is now. */
  M.onRuleTemplateMoved = (doc, change = {}) => { if (!isMainGM() || !on()) return; if (rule(itemOfTemplate(doc))?.zone) queueAuras(); if (wallsHere(doc) && AREA_KEYS.some((k) => k in change)) { if (roughOf(doc)) M.ruleRough(doc); if (wallSpec(doc)) return M.ruleWalls(doc); } };
  // Walls go with their area even when the switch is off by then, or the spell has left its sheet.
  M.onRuleTemplateGone = (doc) => { if (!isMainGM()) return; if (on()) queueAuras(); if (wallsHere(doc) && roughs(doc.parent, doc.id).length) M.ruleRough(doc); if (wallsHere(doc) && wallsOf(doc.parent, (f) => f.doc === doc.id).length) return M.ruleWalls(doc); };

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
    Hooks.on("dnd5e.preCreateMeasuredTemplate", (activity, config) => { try { M.onRuleShape(activity, config); } catch (err) { M.failed("spellRules", err); } });
    Hooks.on("dnd5e.createMeasuredTemplate", (activity, laid) => { try { M.onRulePanels(activity, laid); } catch (err) { M.failed("spellRules", err); } });
    Hooks.on("dnd5e.preUseActivity", () => { M.panelsBack(); });
    Hooks.on("midi-qol.RollComplete", () => { M.panelsBack(); });
    Hooks.on("midi-qol.preTargeting", (o) => { try { M.onRulePreTargeting(o); } catch (err) { M.failed("spellRules", err); } return true; });
    Hooks.on("midi-qol.targetingComplete", async (workflow) => { try { await M.onRuleTargeting(workflow); } catch (err) { M.failed("spellRules", err); } return true; });
    h("midi-qol.RollComplete", (w) => M.onRuleComplete(w));
    // An attack with no damage of its own never reaches RollComplete: its hits are the end of it.
    h("midi-qol.hitsChecked", (w) => (w?.activity?.type === "attack" && !w.activity.damage?.parts?.length && !w.activity.damage?.includeBase ? M.onRuleComplete(w) : undefined));
    Hooks.on("midi-qol.hitsChecked", async (w) => { try { await M.onRuleArrows(w); } catch (err) { M.failed("spellRules", err); } });
    h("dnd5e.postSummon", (a, p, t) => M.onRuleSummoned(a, p, t));
    h("midi-qol.RollComplete", (w) => M.onRuleStruck(w));
    Hooks.on("midi-qol.preTargetSave", (t, w, d) => { try { M.onRuleSaving(t, w, d); } catch (err) { M.failed("spellRules", err); } return true; });
    h("midi-qol.preTargetDamageApplication", (t, d) => M.onRuleHurt(t, d));
    Hooks.on("preUpdateActor", (a, ch, o) => { M.onRulePreActor(a, ch, o); });
    Hooks.on("preUpdateToken", (d, ch, o) => { M.onRulePreMove(d, ch, o); try { return M.onRuleBarrier(d, ch, o); } catch (err) { M.failed("spellRules", err); return true; } });
    h("updateActor", (a, ch, o) => M.onRuleActor(a, ch, o));
    h("updateToken", (d, ch, o) => M.onRuleMoved(d, ch, o));
    h("combatTurnChange", (c, p, n) => M.onRuleTurn(c, p, n));
    h("deleteActiveEffect", (e, o) => M.onRuleGone(e, o));
    // Both kinds: this runs before Foundry says which version it is, so each call asks.
    for (const kind of ["Region", "MeasuredTemplate"]) {
      const ours = (fn) => (d, ...a) => (byRegion() === (kind === "Region") ? fn(d, ...a) : undefined);
      h(`create${kind}`, ours((d) => M.onRuleTemplate(d))); h(`update${kind}`, ours((d, ch) => M.onRuleTemplateMoved(d, ch))); h(`delete${kind}`, ours((d) => M.onRuleTemplateGone(d)));
    }
    h("deleteWall", (w, o) => M.onRuleWallGone(w, o));
    h("canvasReady", () => M.queueRuleAuras());
    Hooks.on("dnd5e.preLongRest", (actor) => { try { return M.onRuleRest(actor); } catch (err) { M.failed("spellRules", err); return true; } });
    h("dnd5e.restCompleted", (a, r) => M.onRuleRested(a, r));
    h("renderChatMessageHTML", (message, html) => { for (const b of html.querySelectorAll?.("[data-mar-again]") ?? []) b.addEventListener("click", () => M.press(`${message.id}.again`, () => M.onRuleAgain(b.dataset.marAgain))); for (const b of html.querySelectorAll?.("[data-mar-break]") ?? []) b.addEventListener("click", () => M.press(`${message.id}.break`, () => M.onRuleBreak(b.dataset.marBreak))); });
  };
})();
