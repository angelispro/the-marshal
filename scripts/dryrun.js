globalThis.Marshal ??= {};

// The dry run: before a session, read every feature of the creatures on the
// scene, in the fight, or in the whole world, and say which would not deliver
// what their text promises. Nothing is fired, so no uses are spent and no
// dialogs open; it is the same trace the card runs, with a target that is
// always hit and always fails its save.
(() => {
  const M = globalThis.Marshal;
  const SHOWN = 150;

  /**
   * 0.23.0: the number a feature recharges on, from "(Recharge 5-6)" or "(Recharge 6)" in its name, else in its text.
   * "Recharges after a Short or Long Rest" has no number and is no recharge roll. Pure. @returns {number|null}
   */
  M.rechargeIn = (name, html = "") => {
    const find = (s) => String(s ?? "").match(/\(\s*recharge\s*(\d)(?:\s*[-\u2013\u2014]\s*\d)?\s*\)/i);
    const hit = find(name) ?? find(M.plainText(html ?? ""));
    const n = hit ? Number(hit[1]) : 0;
    return n >= 2 && n <= 6 ? n : null;
  };

  /**
   * What would break on one item. Pure.
   * @param {object} item { text, activities: [{id, type, effects: [ids], spendsOwn}], effects: [{id, name, statuses, transfer}], uses: {max, spent, recovers} }
   * @returns {{condition, cause, qualified, phrase, activityId, dc, ability}[]}
   */
  M.dryItem = (item, { autoEffects = true } = {}) => {
    const out = [];
    // The Warband delivers this item itself (or this condition, through a Cauldron feature it set): not Marshal's to judge.
    if (item.suite?.all) return out;
    // 0.23.0: a script runs it (Chris's Premades, a midi-qol or DAE macro): its conditions land in code Marshal cannot read.
    if (item.scripted) return out;
    const acts = item.activities ?? [];
    const uses = item.uses ?? {};
    // 0.23.0: a hero's sheet is read for conditions only. A hero's spent feature is the hero's business, and a hero's
    // extra dice (Sneak Attack, a smite) ride on other attacks.
    const hero = item.hero === true;
    // 0.23.0: named "(Recharge 5-6)" and not set to recharge: dnd5e never limits it and never rolls for it.
    const recharge = hero ? null : M.rechargeIn(item.name, item.text);
    const lacksRecharge = !!recharge && !(uses.periods ?? []).includes("recharge");
    if (lacksRecharge) out.push({ condition: null, cause: "no-recharge", recharge, qualified: (uses.periods ?? []).length > 0, phrase: "", activityId: null, dc: null, ability: null });
    // Stored "1 of 1 use, already spent" with nothing to bring it back, on a feature that spends its own uses: dnd5e refuses it.
    else if (!hero && acts.some((a) => a.spendsOwn) && Number(uses.max) > 0 && Number(uses.spent) >= Number(uses.max) && !uses.recovers) out.push({ condition: null, cause: "no-uses", qualified: false, phrase: "", activityId: null, dc: null, ability: null });
    const attack = acts.find((a) => a.type === "attack");
    const save = acts.find((a) => a.type === "save");
    const promises = M.suiteLeave(M.promisedConditions(item.text, { hasAttack: !!attack }), item.suite);
    const linked = new Set(acts.flatMap((a) => a.effects ?? []));
    for (const p of promises) {
      const row = { condition: p.condition, qualified: p.qualified, phrase: p.phrase, dc: p.dc ?? null, ability: p.ability ?? null, repeat: p.repeat ?? null, escapeDc: p.escapeDc ?? null };
      const home = p.gate === "save" ? save : attack ?? acts[0];
      if (p.gate === "save" && !save) { out.push({ ...row, cause: "no-save", activityId: null }); continue; }
      if (!home) continue;
      const carrying = (item.effects ?? []).filter((e) => e.transfer !== true && (e.statuses ?? []).includes(p.condition));
      let cause = null;
      if (!carrying.length) cause = "no-effect";
      else if (!carrying.some((e) => linked.has(e.id))) cause = "not-linked";
      else if (!autoEffects) cause = "auto-off";
      if (cause) out.push({ ...row, cause, activityId: home.id });
    }
    // Damage the text gives dice for and no action on the item rolls. Told, not mended: adding damage changes the numbers.
    // Spells are left out: their extra damage is often a rider on other attacks, or one choice of several.
    if (!hero && !item.damageOpen && item.kind !== "spell") for (const type of M.promisedDamage(item.text)) {
      if (!(item.damageTypes ?? []).includes(type)) out.push({ condition: null, cause: "no-damage", type, qualified: false, phrase: "", activityId: null, dc: null, ability: null });
    }
    return out;
  };

  /** Rows the one-press mend may touch: a clear promise Marshal can mend, not yet mended. Pure. */
  M.dryClear = (rows) => (rows ?? []).filter((r) => !r.qualified && !r.mended && M.canMend(r));

  // ---- world side ----
  const summary = (item) => ({
    name: item.name ?? "",
    text: item.system?.description?.value ?? "",
    activities: [...(item.system?.activities ?? [])].map((a) => ({ id: a.id, type: a.type, effects: (a.effects ?? []).map((e) => e._id), spendsOwn: (a.consumption?.targets ?? []).some((c) => c.type === "itemUses" && !c.target) })),
    effects: [...(item.effects ?? [])].map((e) => ({ id: e.id, name: e.name, statuses: M.effectStatuses(e), transfer: e.transfer })),
    uses: { max: item.system?.uses?.max, spent: item.system?.uses?.spent, recovers: (item.system?.uses?.recovery ?? []).length > 0, periods: [...(item.system?.uses?.recovery ?? []), ...[...(item.system?.activities ?? [])].flatMap((a) => a.uses?.recovery ?? [])].map((r) => r?.period).filter(Boolean) },
    kind: item.type,
    hero: item.parent?.type === "character",
    suite: M.suiteOf(item),
    scripted: M.scriptedBy(item.flags, [...(item.effects ?? [])].map((e) => ({ changes: M.changesOf(e) }))),
    ...damageOf(item)
  });
  /** The damage types an item's actions roll. damageOpen: a part with a formula of its own or no type, which could be anything. */
  const damageOf = (item) => {
    const types = new Set([...(item.system?.damage?.base?.types ?? [])]);
    let open = false;
    for (const a of item.system?.activities ?? []) for (const part of a.damage?.parts ?? []) {
      const have = [...(part.types ?? [])];
      if (part.custom?.enabled || !have.length) open = true;
      for (const t of have) types.add(t);
    }
    return { damageTypes: [...types], damageOpen: open };
  };

  /** The world actors behind a scope: the viewed scene's creature tokens, the fight's, or every creature in the world. */
  M.dryActors = (scope) => {
    const creature = (a) => a && a.type === "npc" && !a.hasPlayerOwner;
    // 0.23.0: the players' characters, read for the conditions their own features and spells promise.
    if (scope === "heroes") return game.actors.filter((a) => a?.type === "character" && a.hasPlayerOwner).sort((a, b) => a.name.localeCompare(b.name));
    if (scope === "world") return game.actors.filter(creature).sort((a, b) => a.name.localeCompare(b.name));
    const docs = scope === "fight" ? (game.combat?.combatants ?? []).map((c) => c.token).filter(Boolean) : [...(canvas.scene?.tokens ?? [])];
    const seen = new Map();
    for (const t of docs) {
      const actor = t.actorLink ? t.actor : t.baseActor ?? t.actor;
      if (creature(actor)) seen.set(actor.uuid, actor);
    }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  };

  M.dryRun = (scope) => {
    let cfg = {};
    try { cfg = game.settings.get("midi-qol", "ConfigSettings") ?? {}; } catch { cfg = {}; }
    const quiet = M.mendList();
    const groups = [];
    let read = 0, scripted = 0;
    const opts = { autoEffects: cfg.autoItemEffects !== "off" };
    for (const actor of M.dryActors(scope)) {
      read++;
      const rows = [];
      for (const item of actor.items) {
        if (item.flags?.[M.ID]?.loan) continue; // 0.42.0: a copy a familiar or echo carries (deliver.js)
        if (![...(item.system?.activities ?? [])].length) continue;
        const facts = summary(item);
        // 0.23.0: a feature a script runs is left alone, and counted when its text would otherwise have been listed.
        if (facts.scripted && !facts.suite?.all) { if (M.dryItem({ ...facts, scripted: null }, opts).some((f) => f.condition)) scripted++; continue; }
        for (const f of M.dryItem(facts, opts)) {
          if (f.condition && M.listQuiet(quiet, M.faultKey(item.uuid, f.condition))) continue;
          rows.push({ ...f, id: `${item.uuid}|${f.condition ?? (f.type ? `dmg:${f.type}` : f.cause)}`, item: item.name, itemUuid: item.uuid, actor: actor.name });
        }
      }
      if (rows.length) groups.push({ actor: actor.name, rows });
    }
    return { read, groups, scripted, heroes: scope === "heroes" };
  };

  /** What this world has mended from the dry run and can still undo: [{id, undo}]. Kept in the world, so it outlives the window. */
  /**
   * 0.19.4: what Mend all mended, for Undo all. The world setting is written every 25 mends; each mend in between goes at
   * once into this browser's storage (a quick, synchronous write), so a page closed mid-run loses nothing Undo all needs.
   * M.mendRun() reads both; M.saveRun() writes the setting and empties the journal.
   */
  const JOURNAL = () => `${M.ID}.mendJournal.${globalThis.game?.world?.id ?? ""}`;
  M.journalRead = () => { try { const list = JSON.parse(globalThis.localStorage?.getItem(JOURNAL()) ?? "[]"); return Array.isArray(list) ? list : []; } catch { return []; } };
  M.journalAdd = (done) => { try { globalThis.localStorage?.setItem(JOURNAL(), JSON.stringify([...M.journalRead(), done])); } catch { /* storage full or off: the setting still has the run every 25 */ } };
  M.journalClear = () => { try { globalThis.localStorage?.removeItem(JOURNAL()); } catch { /* nothing kept */ } };
  M.mendRun = () => {
    let saved = [];
    try { saved = game.settings.get(M.ID, "mendRun") ?? []; } catch { saved = []; }
    const have = new Set(saved.map((m) => m?.id));
    return [...saved, ...M.journalRead().filter((m) => m?.id && !have.has(m.id))];
  };
  M.saveRun = async (run) => { await game.settings.set(M.ID, "mendRun", run); M.journalClear(); };
  /** The Undo all button's words. */
  M.undoAllLabel = (count) => (count === 1 ? M.t("MARSHAL.Dry.UndoOne") : M.t("MARSHAL.Dry.UndoAll", { count }));

  /** "5-6" for 5, "6" for 6: how a stat block writes a recharge. Pure. */
  M.rechargeWords = (n) => (Number(n) >= 6 ? "6" : `${Number(n)}-6`);

  /**
   * 0.19.5: rows mended from this window stay in its list, marked mended, after the list is read again. A fresh read no
   * longer finds a mended feature (that is the point of mending it), so its row used to vanish with its "Mended." line.
   * `kept` are the rows as read before they were mended; each one the fresh read lacks goes back under its creature (a new
   * heading at the end if the creature has no other row). Pure.
   */
  M.keepMended = (result, kept) => {
    if (!result || !kept?.length) return result;
    const ids = new Set(result.groups.flatMap((g) => g.rows.map((r) => r.id)));
    const groups = result.groups.map((g) => ({ ...g, rows: [...g.rows] }));
    for (const row of kept) {
      if (!row?.id || ids.has(row.id)) continue;
      ids.add(row.id);
      let group = groups.find((g) => g.actor === row.actor);
      if (!group) { group = { actor: row.actor, rows: [] }; groups.push(group); }
      // Where it stood when it was mended (`at`, its place under its creature), so the list does not shuffle.
      const at = Number.isInteger(row.at) ? Math.min(row.at, group.rows.length) : group.rows.length;
      group.rows.splice(at, 0, { ...row, kept: true });
    }
    return { ...result, groups };
  };
  /** 0.19.5: a mended row says what was wrong in the past tense ("It had no uses left; mended."), not what is wrong now. */
  M.mendedWhy = (cause) => {
    const key = `MARSHAL.Was.${cause}`;
    const said = M.t(key);
    return said && said !== key ? said : M.t("MARSHAL.Was.other");
  };

  const api = globalThis.foundry?.applications?.api;
  if (!api?.ApplicationV2) return;
  const { ApplicationV2, HandlebarsApplicationMixin } = api;

  class DryRunWindow extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "the-marshal-dry-run", tag: "div", classes: ["the-marshal", "mar-window"],
      window: { title: "MARSHAL.Dry.Title", icon: "fa-solid fa-vial", resizable: true },
      position: { width: 520, height: 600 },
      actions: { scope: DryRunWindow.#onScope, mend: DryRunWindow.#onMend, mendAll: DryRunWindow.#onMendAll, stopMend: DryRunWindow.#onStop, undoAll: DryRunWindow.#onUndoAll, openItem: DryRunWindow.#onOpenItem }
    };
    static PARTS = { body: { template: "modules/the-marshal/templates/dry-run.hbs", scrollable: [""] } };
    scope = "scene";
    result = null;
    busy = "";
    /** 0.19.3: Mend all over a whole world is thousands of writes; Stop ends it after the item in hand, and what was mended stays undoable. */
    stopping = false;
    mending = false;
    /** 0.19.5: rows mended from this window since it was opened on this scope, as read before mending: id to row. */
    mendedHere = new Map();
    #read() { this.result ??= M.keepMended(M.dryRun(this.scope), [...this.mendedHere.values()]); return this.result; }
    async _prepareContext() {
      const { read, groups, scripted } = this.#read();
      const heroes = this.scope === "heroes";
      const done = new Set(M.mendRun().map((m) => m.id));
      const all = groups.flatMap((g) => g.rows);
      const view = (r) => ({
        ...r, mended: done.has(r.id), mendedWhy: done.has(r.id) ? M.mendedWhy(r.cause) : "",
        title: r.condition ? M.t("MARSHAL.Dry.Row", { item: r.item, condition: M.conditionName(r.condition).toLowerCase() }) : r.cause === "no-damage" ? M.t("MARSHAL.Dry.RowDamage", { item: r.item, type: r.type }) : r.cause === "no-recharge" ? M.t("MARSHAL.Dry.RowRecharge", { item: r.item, n: M.rechargeWords(r.recharge) }) : M.t("MARSHAL.Dry.RowUses", { item: r.item }),
        why: ((w) => w.charAt(0).toUpperCase() + w.slice(1))(M.t(`MARSHAL.Cause.${r.cause}`)),
        canMend: !done.has(r.id) && M.canMend(r), mendLabel: M.t(r.cause === "no-uses" ? "MARSHAL.Do.Free" : "MARSHAL.Do.Mend", { item: r.item })
      });
      // A world can hold thousands of rows: show the first screens of them, mend them all.
      let room = SHOWN;
      const shown = [];
      for (const g of groups) { if (room <= 0) break; const rows = g.rows.slice(0, room); room -= rows.length; shown.push({ actor: g.actor, rows: rows.map(view) }); }
      // 0.23.0: a hero's sheet is mended one row at a time, never in one press.
      const clear = heroes ? 0 : M.dryClear(all.map((r) => ({ ...r, mended: done.has(r.id) }))).length;
      const words = heroes ? "Heroes" : "";
      return {
        scene: this.scope === "scene", fight: this.scope === "fight", world: this.scope === "world", heroes,
        intro: M.t(`MARSHAL.Dry.Intro${words}`), scriptedNote: scripted ? M.t(scripted === 1 ? "MARSHAL.Dry.ScriptedOne" : "MARSHAL.Dry.Scripted", { count: scripted }) : "",
        hasFight: !!game.combat, busy: this.busy, canStop: this.busy && (this.mending || this.undoing) && !this.stopping, stopLabel: M.t("MARSHAL.Dry.Stop"),
        // 0.19.5: rows kept after their mend are not counted as features that would not deliver.
        summary: !read ? M.t(`MARSHAL.Dry.None${words}`) : all.some((r) => !r.kept) ? M.t(`MARSHAL.Dry.Found${words}`, { read, count: all.filter((r) => !r.kept).length }) : M.t(`MARSHAL.Dry.Clean${words}`, { read }),
        more: all.length > SHOWN ? M.t("MARSHAL.Dry.More", { shown: SHOWN, count: all.length }) : "",
        groups: shown, clear, clearLabel: M.t("MARSHAL.Dry.MendAll", { count: clear }), undo: done.size, undoLabel: M.undoAllLabel(done.size)
      };
    }
    #row(id) {
      for (const g of this.#read().groups) { const at = g.rows.findIndex((r) => r.id === id); if (at >= 0) return { ...g.rows[at], at }; }
      return undefined;
    }
    static async #mendRow(row) {
      const undo = await M.mendItem({ itemUuid: row.itemUuid, activityId: row.activityId, condition: row.condition, cause: row.cause, phrase: row.phrase, dc: row.dc, ability: row.ability, repeat: row.repeat, escapeDc: row.escapeDc, recharge: row.recharge });
      return undo ? { id: row.id, undo } : null;
    }
    static #onScope(event, target) { this.scope = target.dataset.scope; this.result = null; this.mendedHere.clear(); this.render(); }
    // 0.18.0: one thing at a time. Mend all is busy from the moment it is pressed (a second press, even while its
    // question is open, does nothing), a row's Mend runs once however often it is clicked, and a failure part-way
    // says so plainly and leaves the window usable, with what was mended still undoable.
    static async #onMend(event, target) {
      if (this.busy) return;
      const row = this.#row(target.dataset.id);
      if (!row) return;
      await M.press(`dry.${row.id}`, async () => {
        const done = await DryRunWindow.#mendRow(row);
        if (done) { await M.saveRun([...M.mendRun(), done]); this.mendedHere.set(row.id, row); }
        else ui.notifications?.warn?.(M.t("MARSHAL.Done.CannotMend", { item: row.item }));
      });
      this.result = null;
      this.render();
    }
    static async #onMendAll() {
      if (this.busy) return;
      const have = new Set(M.mendRun().map((m) => m.id));
      const rows = M.dryClear(this.#read().groups.flatMap((g) => g.rows.map((r, at) => ({ ...r, at }))).map((r) => ({ ...r, mended: have.has(r.id) })));
      if (!rows.length) return;
      this.busy = M.t("MARSHAL.Dry.Busy", { done: 0, count: rows.length });
      let run = M.mendRun(), failed = 0;
      try {
        const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: M.t("MARSHAL.Dry.Title") }, content: `<p>${M.escape(M.t("MARSHAL.Dry.Confirm", { count: rows.length }))}</p>`, rejectClose: false });
        if (!yes) return;
        this.mending = true;
        this.render();
        for (let i = 0; i < rows.length; i++) {
          if (this.stopping) { await M.saveRun(run); ui.notifications?.info?.(M.t("MARSHAL.Dry.Stopped", { done: i, count: rows.length })); break; }
          let done = null;
          try { done = await DryRunWindow.#mendRow(rows[i]); } catch (err) { console.warn("Marshal | mend", rows[i].item, err); }
          if (done) { run = [...run, done]; M.journalAdd(done); this.mendedHere.set(rows[i].id, rows[i]); } else failed++;
          // Saved as it goes: a run cut short can still be undone (and the journal holds the mends since the last save).
          if ((i + 1) % 25 === 0 || i === rows.length - 1) {
            await M.saveRun(run);
            this.busy = M.t("MARSHAL.Dry.Busy", { done: i + 1, count: rows.length });
            this.render();
          }
        }
        if (failed) ui.notifications?.warn?.(M.t("MARSHAL.Dry.SomeFailed", { count: failed }));
      } catch (err) {
        console.warn("Marshal | mend all", err);
        try { await M.saveRun(run); } catch { /* the journal in this browser still holds the mends since the last save */ }
        ui.notifications?.warn?.(M.t("MARSHAL.Do.Failed"));
      } finally {
        this.busy = "";
        this.mending = false;
        this.stopping = false;
        this.result = null;
        this.render();
      }
    }
    static #onStop() { if (this.mending || this.undoing) { this.stopping = true; this.render(); } }
    // 0.19.4: Undo all has a Stop too. Undoing a mend twice is harmless (a page closed mid-run leaves a few listed that are
    // already undone), and a "uses" mend the GM changed since is left as it is and counted.
    static async #onUndoAll() {
      if (this.busy) return;
      const run = M.mendRun();
      if (!run.length) return;
      this.busy = M.t("MARSHAL.Dry.BusyUndo", { left: run.length });
      let i = run.length - 1, kept = 0;
      try {
        await M.saveRun(run);
        this.undoing = true;
        this.render();
        for (; i >= 0; i--) {
          if (this.stopping) {
            await M.saveRun(run.slice(0, i + 1));
            ui.notifications?.info?.(M.t("MARSHAL.Dry.UndoStopped", { done: run.length - i - 1, left: i + 1 }));
            break;
          }
          kept += (await M.undoMend(run[i].undo))?.kept ?? 0;
          if (i % 25 === 0) { await M.saveRun(run.slice(0, i)); this.busy = M.t("MARSHAL.Dry.BusyUndo", { left: i }); this.render(); }
        }
        if (i < 0) await M.saveRun([]);
        // Undone rows are problems again: the fresh read shows them as such.
        this.mendedHere.clear();
        if (kept) ui.notifications?.info?.(M.t("MARSHAL.Dry.UndoKept", { count: kept }));
      } catch (err) {
        // What is not undone yet stays listed, so Undo all can be pressed again.
        console.warn("Marshal | undo all", err);
        try { await M.saveRun(run.slice(0, i + 1)); } catch { /* left as it was */ }
        ui.notifications?.warn?.(M.t("MARSHAL.Do.Failed"));
      } finally {
        this.busy = "";
        this.undoing = false;
        this.stopping = false;
        this.result = null;
        this.render();
      }
    }
    static async #onOpenItem(event, target) { (await fromUuid(target.dataset.uuid))?.sheet?.render(true); }
  }
  M.DryRunWindow = DryRunWindow;
  M.openDryRun = (scope) => { M.dryWindow ??= new DryRunWindow(); if (scope) { M.dryWindow.scope = scope; } M.dryWindow.result = null; M.dryWindow.mendedHere.clear(); M.dryWindow.render({ force: true }); return M.dryWindow; };
})();
