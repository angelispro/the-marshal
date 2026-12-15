globalThis.Marshal ??= {};

// Around the fight: hit points and waves as creatures arrive, a difficulty
// line in the tracker, and when the fight ends a private card with the tally,
// what fell, and one press to sweep the field.
(() => {
  const M = globalThis.Marshal;

  // Encounter thresholds by character level (easy, medium, hard, deadly) and the
  // multiplier for the number of creatures: the 2014 method, used as a rough guide.
  const THRESHOLDS = [
    [25, 50, 75, 100], [50, 100, 150, 200], [75, 150, 225, 400], [125, 250, 375, 500], [250, 500, 750, 1100],
    [300, 600, 900, 1400], [350, 750, 1100, 1700], [450, 900, 1400, 2100], [550, 1100, 1600, 2400], [600, 1200, 1900, 2800],
    [800, 1600, 2400, 3600], [1000, 2000, 3000, 4500], [1100, 2200, 3400, 5100], [1250, 2500, 3800, 5700], [1400, 2800, 4300, 6400],
    [1600, 3200, 4800, 7200], [2000, 3900, 5900, 8800], [2100, 4200, 6300, 9500], [2400, 4900, 7300, 10900], [2800, 5700, 8500, 12700]
  ];
  const multiplier = (n) => (n <= 1 ? 1 : n === 2 ? 1.5 : n <= 6 ? 2 : n <= 10 ? 2.5 : n <= 14 ? 3 : 4);

  // The 2024 budget for each character by level (low, moderate, high). No multiplier for numbers.
  const BUDGET = [
    [50, 75, 100], [100, 150, 200], [150, 225, 400], [250, 375, 500], [500, 750, 1100],
    [600, 1000, 1400], [750, 1300, 1700], [1000, 1700, 2100], [1300, 2000, 2600], [1600, 2300, 3100],
    [1900, 2900, 4100], [2200, 3700, 4700], [2600, 4200, 5400], [2900, 4900, 6200], [3300, 5400, 7800],
    [3800, 6100, 9800], [4500, 7200, 11700], [5000, 8700, 14200], [5500, 10700, 17200], [6400, 13200, 22000]
  ];

  /** How hard a fight is. Pure. rules: "2014" (thresholds and a multiplier) or "2024" (a budget). @returns {null | {tier, xp, adjusted, heroes}} */
  M.difficulty = (levels, xps, rules = "2014") => {
    const heroes = (levels ?? []).filter((l) => Number(l) > 0);
    const foes = (xps ?? []).filter((x) => Number(x) > 0);
    if (!heroes.length || !foes.length) return null;
    if (rules === "2024") {
      const budget = [0, 0, 0];
      for (const l of heroes) BUDGET[Math.min(20, Math.max(1, Math.round(l))) - 1].forEach((v, i) => { budget[i] += v; });
      const total = foes.reduce((a, b) => a + Number(b), 0);
      const tier = total > budget[2] ? "deadly" : total > budget[1] ? "hard" : total > budget[0] ? "medium" : total > budget[0] / 2 ? "easy" : "trivial";
      return { tier, xp: total, adjusted: total, heroes: heroes.length };
    }
    const party = [0, 0, 0, 0];
    for (const l of heroes) THRESHOLDS[Math.min(20, Math.max(1, Math.round(l))) - 1].forEach((v, i) => { party[i] += v; });
    const xp = foes.reduce((a, b) => a + Number(b), 0);
    const adjusted = Math.round(xp * multiplier(foes.length));
    const tier = adjusted >= party[3] ? "deadly" : adjusted >= party[2] ? "hard" : adjusted >= party[1] ? "medium" : adjusted >= party[0] ? "easy" : "trivial";
    return { tier, xp, adjusted, heroes: heroes.length };
  };

  /**
   * The lang key for a fight's difficulty. 0.19.1: under the 2024 rules the words are 2024's (Low, Moderate, High, and
   * over High), not 2014's easy, medium, hard and deadly. Pure.
   */
  M.diffLabelKey = (tier, rules = "2014") => (rules === "2024" ? `MARSHAL.Diff2024.${tier}` : `MARSHAL.Diff.${tier}`);

  /** Tokens held back in any wave (their wave flag is above 0). Pure. */
  M.heldInWave = (tokens) => (tokens ?? []).filter((t) => Number(t.wave) > 0).map((t) => t.id);

  /** Tokens held back as a wave whose round has come. Pure. */
  M.waveDue = (tokens, round) => (tokens ?? []).filter((t) => Number(t.wave) > 0 && Number(t.wave) <= round).map((t) => t.id);

  /** What fell, from the combatants as the fight ends. Pure. */
  M.fallen = (combatants) => {
    const heroes = [];
    const creatures = new Map();
    for (const c of combatants ?? []) {
      if (!c.down) continue;
      if (c.hero) heroes.push(c.name);
      else creatures.set(c.name, (creatures.get(c.name) ?? 0) + 1);
    }
    return { heroes, creatures: [...creatures.entries()].map(([name, count]) => ({ name, count })) };
  };

  // 0.16.0: "two Wolves", not "2 Wolf". Pure.
  const WORDS = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
  const IRREGULAR = {
    wolf: "wolves", dwarf: "dwarves", elf: "elves", thief: "thieves", wolfman: "wolfmen", man: "men",
    woman: "women", mouse: "mice", louse: "lice", goose: "geese", ox: "oxen", child: "children", foot: "feet",
    tooth: "teeth", knife: "knives", leaf: "leaves", werewolf: "werewolves", "dire wolf": "dire wolves",
    ice: "ice", fish: "fish", sheep: "sheep", deer: "deer", moose: "moose", elk: "elk", swine: "swine",
    undead: "undead", draugr: "draugr", fey: "fey"
  };
  M.pluralName = (name) => {
    const n = String(name ?? "").trim();
    const m = n.match(/^(.*?)(\S+)$/);
    if (!m) return n;
    const [, head, last] = m;
    const lower = last.toLowerCase();
    const keep = (w) => (last[0] === last[0].toUpperCase() ? w[0].toUpperCase() + w.slice(1) : w);
    if (IRREGULAR[lower]) return head + keep(IRREGULAR[lower]);
    if (/(s|x|z|ch|sh)$/i.test(last)) return `${head}${last}es`;
    if (/[^aeiou]y$/i.test(last)) return `${head}${last.slice(0, -1)}ies`;
    return `${head}${last}s`;
  };
  M.countOf = (count, name) => (count > 1 ? `${WORDS[count] ?? count} ${M.pluralName(name)}` : name);

  /** Downtime moves used in the fight (Raiders Suite 1.39.0), one row per hero and move, with the foes named. Pure. */
  M.signatureMoves = (uses) => {
    const rows = new Map();
    for (const u of uses ?? []) {
      if (!u?.actor || !u?.name) continue;
      const key = `${u.actor}|${u.name}`;
      const row = rows.get(key) ?? { actor: u.actor, name: u.name, weapon: u.weapon ?? null, count: 0, targets: [] };
      row.count += 1;
      for (const t of u.targets ?? []) if (!row.targets.includes(t)) row.targets.push(t);
      rows.set(key, row);
    }
    return [...rows.values()];
  };

  /** One line for the card: "Hagen: Shield-Biter's Rush on the Draugr (twice)". Pure. */
  M.signatureLine = (rows) => (rows ?? []).map((r) => {
    let move = r.targets?.length ? M.t("MARSHAL.After.MoveOn", { moves: r.name, targets: r.targets.join(", ") }) : r.name;
    if (r.count === 2) move = M.t("MARSHAL.After.MoveTwice", { move });
    else if (r.count > 2) move = M.t("MARSHAL.After.MoveTimes", { move, count: r.count });
    return `${r.actor}: ${move}`;
  }).join("; ");

  // ---- world side ----
  const gmIds = () => game.users.filter((u) => u.isGM).map((u) => u.id);
  const e = (s) => M.escape(s);

  /** 0.19.2: a foe for the difficulty line is a hostile token or a secret one (a foe in hiding); neutral bystanders and friends add no XP. Pure. */
  M.countsAsFoe = (disposition) => disposition === -1 || disposition === -2;

  /** The difficulty line at the top of the tracker. GM only. */
  M.dressDifficulty = (app, root) => {
    root.querySelectorAll(".mar-diff").forEach((el) => el.remove());
    if (!M.setting("difficulty")) return;
    const combat = app?.viewed ?? game.combat;
    const list = root.querySelector("ol.combat-tracker, .combat-tracker");
    if (!combat || !list) return;
    const levels = [], xps = [];
    for (const c of combat.combatants) {
      if (!c.actor || c.isDefeated) continue;
      if (c.actor.hasPlayerOwner) levels.push(c.actor.system?.details?.level);
      else if (M.countsAsFoe(c.token?.disposition)) xps.push(c.actor.system?.details?.xp?.value);
    }
    const pick = M.setting("difficultyRules");
    const rules = pick === "2014" || pick === "2024" ? pick : game.settings.get("dnd5e", "rulesVersion") === "modern" ? "2024" : "2014";
    const d = M.difficulty(levels, xps, rules);
    if (!d) return;
    const line = document.createElement("li");
    line.className = `mar-diff mar-diff-${d.tier}`;
    line.innerHTML = `<b>${e(M.t(M.diffLabelKey(d.tier, rules)))}</b><span>${e(M.t(d.heroes === 1 ? "MARSHAL.Diff.LineOne" : "MARSHAL.Diff.Line", { xp: d.xp.toLocaleString(), heroes: d.heroes }))}</span>`;
    list.insertAdjacentElement("afterbegin", line);
  };

  /** A creature token joining the fight rolls its hit points instead of taking the average. */
  M.rollHpOnArrival = async (combatant) => {
    if (!game.users.activeGM?.isSelf || !M.setting("rollHp")) return;
    const token = combatant?.token; const actor = combatant?.actor;
    if (!token || !actor || token.actorLink || actor.hasPlayerOwner || actor.getFlag(M.ID, "hpRolled")) return;
    const hp = actor.system?.attributes?.hp;
    const formula = hp?.formula;
    if (!formula || hp.value !== hp.max) return;
    try {
      const roll = await new Roll(formula).evaluate();
      const total = Math.max(1, roll.total);
      await actor.update({ "system.attributes.hp.max": total, "system.attributes.hp.value": total, [`flags.${M.ID}.hpRolled`]: true });
    } catch (err) { console.warn("Marshal | hit points", err); }
  };

  /** /wave 3 holds the selected tokens back until round 3; /wave off releases them. */
  M.onWaveCommand = async (text) => {
    const arg = String(text).trim().split(/\s+/)[1] ?? "";
    const tokens = canvas.tokens.controlled.map((t) => t.document);
    if (!tokens.length) { ui.notifications?.warn?.(M.t("MARSHAL.Wave.Select")); return; }
    const scene = tokens[0].parent;
    if (/^off$/i.test(arg)) {
      // 0.19.1: only tokens held back in a wave step out; a selected token that was never in one is left as it is.
      const held = M.heldInWave(tokens.map((t) => ({ id: t.id, wave: t.getFlag(M.ID, "wave") })));
      if (!held.length) { ui.notifications?.warn?.(M.t("MARSHAL.Wave.NoneHeld")); return; }
      await scene.updateEmbeddedDocuments("Token", held.map((id) => ({ _id: id, hidden: false, [`flags.${M.ID}.wave`]: 0 })));
      ui.notifications?.info?.(M.t("MARSHAL.Wave.Off", { count: held.length }));
      return;
    }
    const round = Number(arg);
    if (!Number.isInteger(round) || round < 1) { ui.notifications?.warn?.(M.t("MARSHAL.Wave.Usage")); return; }
    await scene.updateEmbeddedDocuments("Token", tokens.map((t) => ({ _id: t.id, hidden: true, [`flags.${M.ID}.wave`]: round })));
    ui.notifications?.info?.(M.t("MARSHAL.Wave.Set", { count: tokens.length, round }));
  };

  /** A new round: any wave whose round has come steps onto the field and into the tracker. */
  M.releaseWaves = async (combat, round) => {
    const scene = combat?.scene ?? canvas.scene;
    if (!scene) return;
    const due = M.waveDue(scene.tokens.map((t) => ({ id: t.id, wave: t.getFlag(M.ID, "wave") })), round);
    if (!due.length) return;
    // 0.19.1: one update for the whole wave, so a big wave steps out together.
    const names = due.map((id) => scene.tokens.get(id)?.name ?? "");
    await scene.updateEmbeddedDocuments("Token", due.map((id) => ({ _id: id, hidden: false, [`flags.${M.ID}.wave`]: 0 })));
    const fresh = due.filter((id) => !combat.combatants.some((c) => c.tokenId === id)).map((id) => ({ tokenId: id, sceneId: scene.id, actorId: scene.tokens.get(id).actorId }));
    if (fresh.length) await combat.createEmbeddedDocuments("Combatant", fresh);
    const title = M.t(names.length === 1 ? "MARSHAL.Wave.TitleOne" : "MARSHAL.Wave.Title", { count: names.length });
    await ChatMessage.create({
      content: M.frame({ cls: "mar-note", title, kicker: M.t("MARSHAL.Wave.Kicker", { round }), body: `<p>${e(names.join(", "))}</p>` }),
      whisper: gmIds(), speaker: { alias: M.t("MARSHAL.Title") }, flags: { [M.ID]: { note: true } }
    });
  };

  // ---- the fight's record ----
  // 0.18.0: one record a running fight (it used to be one slot, so a second fight on another scene wiped the first).
  // 0.18.1: it is also kept on the fight's own flags (flags.the-marshal.record), written at most every 1.5 s and only when it
  // changed, so a GM who reloads mid-fight still gets the misfires, the biggest blow, the templates to sweep and the moves.
  const records = new Map();
  const saving = new Map();
  M.RECORD_SAVE_MS = 1500;
  M.fightOf = (combatId) => records.get(combatId) ?? null;
  M.forgetFights = () => { records.clear(); for (const t of saving.values()) clearTimeout(t); saving.clear(); };
  const blank = (id) => ({ id, misfires: 0, biggest: null, templates: [], regions: [], moves: [] });
  /** The record kept on a fight's flags, in the record's shape; null when there is none. Pure. */
  M.recordFrom = (combat) => {
    const kept = combat?.flags?.[M.ID]?.record;
    if (!kept || typeof kept !== "object") return null;
    const list = (v) => (Array.isArray(v) ? [...v] : []);
    return { id: combat.id, misfires: Number(kept.misfires) || 0, biggest: kept.biggest ?? null, templates: list(kept.templates), regions: list(kept.regions), moves: list(kept.moves) };
  };
  const begin = (combat) => {
    let f = records.get(combat.id);
    if (!f) { f = M.recordFrom(combat) ?? blank(combat.id); records.set(combat.id, f); }
    return f;
  };
  /** Write the fight's record onto its flags, once the changes have settled. */
  const keep = (combat) => {
    clearTimeout(saving.get(combat.id));
    const timer = setTimeout(() => {
      saving.delete(combat.id);
      const f = records.get(combat.id);
      if (!f || !globalThis.game?.combats?.get?.(combat.id)) return;
      const { id, ...data } = f;
      Promise.resolve(combat.update({ [`flags.${M.ID}.record`]: data })).catch((err) => M.failed("fightRecord", err));
    }, M.RECORD_SAVE_MS);
    timer?.unref?.();
    saving.set(combat.id, timer);
  };
  /** Raiders Suite tells the active GM when a hero uses a Downtime technique or ability in a fight. */
  M.onSignatureMove = (data) => {
    const combat = game.users.activeGM?.isSelf ? M.combatFor({ name: String(data?.actor ?? "") }) : null;
    if (!combat?.started) return;
    const f = begin(combat);
    (f.moves ??= []).push({ actor: String(data?.actor ?? ""), name: String(data?.name ?? ""), weapon: data?.weapon ?? null, targets: Array.isArray(data?.targets) ? data.targets.map(String) : [] });
    keep(combat);
  };
  /**
   * The fight's biggest blow so far, after this snapshot. `hp` is what the hit points took when midi said (0.11.4: a 30 that went
   * into a boss's damage pool took 0); blows are weighed by `hp` when known, else by the rolled `total`. Pure.
   */
  M.biggerBlow = (prev, snap) => {
    const total = Number(snap?.damageTotal) || 0;
    const hp = Number.isFinite(snap?.hpTaken) ? snap.hpTaken : null;
    if (!total && !(hp > 0)) return prev ?? null;
    const blow = { total, actor: snap.actor?.name ?? "", item: snap.item?.name ?? "", ...(hp !== null ? { hp } : {}) };
    const size = (b) => (Number.isFinite(b?.hp) ? b.hp : Number(b?.total) || 0);
    // Even (two blows a pool soaked up, both hp 0): the bigger roll.
    return !prev || size(blow) > size(prev) || (size(blow) === size(prev) && total > (Number(prev.total) || 0)) ? blow : prev;
  };
  M.fightNote = (snap, misfires) => {
    const combat = M.combatFor(M.whereOf(snap));
    if (!combat?.started) return;
    const f = begin(combat);
    const was = f.biggest;
    f.misfires += misfires;
    f.biggest = M.biggerBlow(f.biggest, snap);
    if (misfires || f.biggest !== was) keep(combat);
  };
  M.onTemplateCreated = (doc) => {
    if (!game.users.activeGM?.isSelf) return;
    const combat = M.combatFor({ sceneId: doc?.parent?.id ?? null });
    if (combat?.started) { begin(combat).templates.push(doc.id); keep(combat); }
  };
  /**
   * A spell's or feature's area as a Region (Foundry 14 + dnd5e 6 place areas as Regions, not templates): dnd5e marks
   * the ones an activity places with flags.dnd5e.activity / item, and Foundry marks a template made the old way with
   * flags.core.MeasuredTemplate. A region drawn on the map has neither. Pure.
   */
  M.isAreaRegion = (doc) => { const f = doc?.flags ?? {}; return !!(f.dnd5e?.activity || f.dnd5e?.item || f.core?.MeasuredTemplate); };
  M.onRegionCreated = (doc) => {
    if (!game.users.activeGM?.isSelf || !M.isAreaRegion(doc)) return;
    const combat = M.combatFor({ sceneId: doc?.parent?.id ?? null });
    if (combat?.started) { (begin(combat).regions ??= []).push(doc.id); keep(combat); }
  };

  // ---- one card when a fight ends (0.15.0, the owner's pick A) ----
  /**
   * Whether Marshal's card will carry the other modules' parts for this fight: the tally is on, one card is on, and the
   * fight had a round (Marshal posts no card for a fight that never began). Angel's Emporium and Party Stash ask this
   * (api.hostsAfterFight) before showing their own pop-ups.
   */
  M.hostsAfterFight = (combat = null) => !!M.setting("afterFight") && M.setting("oneCard") !== false && (!combat || Number(combat.round) >= 1);
  /**
   * The parts other modules hand in, kept to a safe shape (pure): { id, module, title, line, buttons: [{ key, label, main }],
   * data }. Parts with no id or no title are dropped; a second part with the same id is dropped.
   */
  M.afterParts = (parts) => {
    const seen = new Set(), out = [];
    for (const p of Array.isArray(parts) ? parts : []) {
      const id = String(p?.id ?? "").replace(/[^\w-]/g, "");
      if (!id || !p?.title || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, module: String(p.module ?? ""), title: String(p.title), line: String(p.line ?? ""),
        buttons: (Array.isArray(p.buttons) ? p.buttons : []).filter((b) => b?.key && b?.label).slice(0, 3).map((b) => ({ key: String(b.key).replace(/[^\w-]/g, ""), label: String(b.label), main: !!b.main })),
        data: p.data ?? null, done: p.done ? String(p.done) : null });
    }
    return out;
  };
  /** The parts as rows on the card (pure): a heading with the module's name, its line, and its buttons or what was done. */
  const partButton = (p, b) => `<button type="button" class="mar-btn ck-btn${b.main ? " mar-main ck-main" : ""}"`
    + ` data-mar-part="${e(p.id)}" data-mar-key="${e(b.key)}">${e(b.label)}</button>`;
  const partRow = (p) => {
    const head = `<h5 class="mar-part-head">${e(p.title)}${p.module ? ` <small>${e(p.module)}</small>` : ""}</h5>`;
    const line = p.line ? `<p class="mar-part-line">${e(p.line)}</p>` : "";
    const foot = p.done
      ? `<p class="mar-said">${e(p.done)}</p>`
      : `<div class="mar-btns mar-part-btns">${p.buttons.map((b) => partButton(p, b)).join("")}</div>`;
    return `<div class="mar-part" data-mar-part-id="${e(p.id)}">${head}${line}${foot}</div>`;
  };
  M.partsHtml = (parts) => (parts ?? []).map(partRow).join("");
  /** Ask the other modules for their parts of this fight's card; each may hand in a promise, waited on for 4 seconds at most. */
  M.gatherParts = async (combat) => {
    const ask = { combat, parts: [], wait: [] };
    try { Hooks.callAll("marshal.afterFight", ask); } catch (err) { console.warn("Marshal | a module's part of the fight's card", err); }
    if (ask.wait.length) await Promise.race([Promise.allSettled(ask.wait), new Promise((r) => setTimeout(r, 4000))]);
    return M.afterParts(ask.parts);
  };
  /** A part's button, on the GM's client: the module that owns the part does the work and says what was done. */
  M.onPartPress = async (message, id, key) => {
    if (!game.user.isGM) return;
    const flags = message.flags?.[M.ID] ?? {};
    const part = (flags.parts ?? []).find((p) => p.id === id);
    if (!part || part.done) return;
    const press = { message, part: id, key, data: part.data, result: null };
    try { Hooks.callAll("marshal.afterFightPress", press); } catch (err) { console.warn("Marshal | a part's button", err); }
    let said = null;
    try { said = await press.result; } catch (err) { console.warn("Marshal | a part's button", err); }
    if (!said) return;
    const parts = (flags.parts ?? []).map((p) => (p.id === id ? { ...p, done: String(said) } : p));
    const block = new RegExp(`(<div class="mar-part" data-mar-part-id="${id}">[\\s\\S]*?)<div class="mar-btns mar-part-btns">[\\s\\S]*?</div>`);
    await message.update({ content: message.content.replace(block, `$1<p class="mar-said">${e(String(said))}</p>`), [`flags.${M.ID}.parts`]: parts });
  };

  /** The after-fight card in the family frame. `lines`, `buttons` and `links` are HTML. Pure. */
  M.afterHtml = ({ scene = "", lines = [], buttons = "", links = "" } = {}) =>
    M.frame({ cls: "mar-note", title: M.t("MARSHAL.After.Title"), kicker: scene, body: `<ul class="mar-lines">${lines.map((l) => `<li>${l}</li>`).join("")}</ul>${buttons}${links}` });

  /** deleteCombat, on the active GM: the tally card. */
  M.onFightEnded = async (combat) => {
    M.offers = {};
    if (!game.users.activeGM?.isSelf || !(combat?.round >= 1)) return;
    // The record in this page, else the one kept on the fight's flags (the GM reloaded during the fight).
    const f = records.get(combat.id) ?? M.recordFrom(combat) ?? blank(combat.id);
    records.delete(combat.id);
    clearTimeout(saving.get(combat.id)); saving.delete(combat.id);
    const fell = M.fallen(combat.combatants.map((c) => ({ name: c.name, hero: !!c.actor?.hasPlayerOwner, down: !!c.isDefeated || (c.actor?.system?.attributes?.hp?.value ?? 1) <= 0 })));
    const record = { at: Date.now(), scene: combat.scene?.name ?? "", rounds: combat.round, heroesFell: fell.heroes, creaturesFell: fell.creatures, misfires: f.misfires, biggest: f.biggest, moves: M.signatureMoves(f.moves) };
    try {
      const kept = [record, ...(M.setting("fights") ?? [])].slice(0, 30);
      await game.settings.set(M.ID, "fights", kept);
    } catch (err) { console.warn("Marshal | fight record", err); }
    Hooks.callAll("marshal.fightEnded", record);
    if (!M.setting("afterFight")) return;
    const actors = combat.combatants.map((c) => c.actor?.uuid).filter(Boolean);
    const sweep = await M.sweepPlan(combat.scene, actors, f.templates, f.regions);
    const lines = [e(M.t(record.rounds === 1 ? "MARSHAL.After.RoundsOne" : "MARSHAL.After.Rounds", { rounds: record.rounds }))];
    if (fell.creatures.length) lines.push(`<b>${e(M.t("MARSHAL.After.Fell"))}</b> ${e(fell.creatures.map((c) => M.countOf(c.count, c.name)).join(", "))}`);
    if (fell.heroes.length) lines.push(`<b>${e(M.t("MARSHAL.After.HeroesDown"))}</b> ${e(fell.heroes.join(", "))}`);
    // The card tells the hit points taken when known, and leaves out a blow that took none (as Lorekeeper does).
    // 0.16.0: a blow under 5 hit points is no "biggest blow" on the card (as Lorekeeper's saga); the record keeps it.
    if (record.biggest && (record.biggest.hp ?? record.biggest.total) >= 5) lines.push(e(M.t("MARSHAL.After.Biggest", { ...record.biggest, total: record.biggest.hp ?? record.biggest.total })));
    if (record.moves.length) lines.push(`<b>${e(M.t("MARSHAL.After.Moves"))}</b> ${e(M.signatureLine(record.moves))}`);
    if (record.misfires) lines.push(e(M.t(record.misfires === 1 ? "MARSHAL.After.MisfiresOne" : "MARSHAL.After.Misfires", { count: record.misfires })));
    // 0.13.0: what the heroes can pick up (counted when the fight started).
    const shotsPlan = M.setting("shotsBack") && M.shotsPlan ? M.shotsPlan(combat) : [];
    const shots = M.shotsHtml?.(shotsPlan) ?? { lines: [], button: "" };
    lines.push(...shots.lines);
    // 0.15.0: the other modules' parts (the bodies from Angel's Emporium, the spoils from Party Stash) as rows.
    const parts = M.setting("oneCard") !== false ? await M.gatherParts(combat) : [];
    const url = String(M.setting("harvestUrl") ?? "").trim();
    const areas = sweep.templates.length + sweep.regions.length;
    const count = areas + sweep.effects.length;
    const sweepLabel = e(M.t("MARSHAL.After.Sweep", { templates: areas, effects: sweep.effects.length }));
    const buttons = count
      ? `<div class="mar-btns"><button type="button" class="mar-btn mar-main ck-btn ck-main" data-mar-note="sweep">${sweepLabel}</button></div>`
      : "";
    const harvest = fell.creatures.length && /^https:\/\//.test(url)
      ? `<a class="mar-link" href="${e(url)}" target="_blank" rel="noopener">${e(M.t("MARSHAL.After.Harvest"))}</a>`
      : "";
    const links = `<div class="mar-links"><button type="button" class="mar-link" data-mar-open="list">${e(M.t("MARSHAL.Do.OpenList"))}</button>${harvest}</div>`;
    await ChatMessage.create({
      content: M.afterHtml({ scene: record.scene, lines, buttons: M.partsHtml(parts) + buttons + shots.button, links }),
      whisper: gmIds(), speaker: { alias: M.t("MARSHAL.Title") }, flags: { [M.ID]: { note: true, fight: record, sweep, swept: null, shots: shotsPlan, picked: null, parts } }
    });
  };

  /** What a sweep would clear: templates (Foundry 13) and area regions (Foundry 14) laid during the fight, and effects timed in rounds or turns on those who fought. */
  M.sweepPlan = async (scene, actorUuids, templateIds, regionIds) => {
    // Scene#templates is a deprecated shim on Foundry 14: touched only when a template was actually tracked.
    const templates = (templateIds ?? []).filter((id) => scene?.templates?.get?.(id));
    const regions = [...new Set(regionIds ?? [])].filter((id) => !templates.includes(id) && scene?.regions?.get?.(id));
    const effects = [];
    for (const uuid of actorUuids ?? []) {
      const actor = await fromUuid(uuid);
      for (const f of actor?.effects ?? []) if (M.timedInFight(f)) effects.push({ actorUuid: uuid, id: f.id });
    }
    return { sceneId: scene?.id ?? null, templates, regions, effects };
  };

  /** The tally card's button: sweep, or put it all back. */
  M.onSweepButton = async (message, what) => {
    const flags = message.flags?.[M.ID] ?? {};
    const swap = (html) => message.content.replace(/<div class="mar-btns">.*?<\/div>/s, html);
    if (what === "sweep" && flags.sweep) {
      const scene = game.scenes.get(flags.sweep.sceneId);
      const kept = { sceneId: flags.sweep.sceneId, templates: [], regions: [], effects: [] };
      for (const id of flags.sweep.templates ?? []) { const t = scene?.templates?.get(id); if (t) { kept.templates.push(t.toObject()); await t.delete(); } }
      for (const id of flags.sweep.regions ?? []) { const r = scene?.regions?.get(id); if (r) { kept.regions.push(r.toObject()); await r.delete(); } }
      for (const s of flags.sweep.effects) { const actor = await fromUuid(s.actorUuid); const fx = actor?.effects?.get?.(s.id); if (fx) { kept.effects.push({ actorUuid: s.actorUuid, data: fx.toObject() }); await fx.delete(); } }
      game.user.targets.forEach((t) => t.setTarget(false, { releaseOthers: false }));
      const label = `${e(M.t("MARSHAL.Do.Undo"))}: ${e(M.t("MARSHAL.After.Swept", { count: kept.templates.length + kept.regions.length + kept.effects.length }))}`;
      const undo = `<div class="mar-btns"><button type="button" class="mar-btn ck-btn" data-mar-note="unsweep">${label}</button></div>`;
      await message.update({ [`flags.${M.ID}.swept`]: kept, content: swap(undo) });
    } else if (what === "unsweep" && flags.swept) {
      const scene = game.scenes.get(flags.swept.sceneId);
      if (scene && flags.swept.templates?.length) await scene.createEmbeddedDocuments("MeasuredTemplate", flags.swept.templates, { keepId: true });
      if (scene && flags.swept.regions?.length) await scene.createEmbeddedDocuments("Region", flags.swept.regions, { keepId: true });
      for (const k of flags.swept.effects) { const actor = await fromUuid(k.actorUuid); if (actor) await actor.createEmbeddedDocuments("ActiveEffect", [k.data], { keepId: true }); }
      await message.update({ [`flags.${M.ID}.swept`]: null, content: swap(`<p class="mar-said">${e(M.t("MARSHAL.Done.Undone"))}</p>`) });
    }
  };
})();
