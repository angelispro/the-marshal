globalThis.Marshal ??= {};

// 0.13.0: arrows back after a fight. When a fight starts Marshal counts what each hero carries that a shot or a
// throw uses up (arrows, bolts, sling bullets, needles, and thrown weapons such as javelins and handaxes). When it
// ends, the tally card says what can be picked up: half the ammunition shot, rounded down, and every thrown weapon.
// One press puts it back on the heroes, with an Undo. Firearm bullets and energy cells are spent for good; magic
// ammunition is named but left to the GM.
(() => {
  const M = globalThis.Marshal;
  const e = (s) => M.escape(s);
  const gmIds = () => game.users.filter((u) => u.isGM).map((u) => u.id);
  const SPENT = new Set(["firearmBullet", "energyCell"]);
  const has = (props, key) => (props instanceof Set ? props.has(key) : Array.isArray(props) ? props.includes(key) : false);

  /**
   * What in these items a shot or a throw uses up. Pure over plain item data (toObject()-shaped).
   * @returns {Array<{id, name, qty, kind: "ammo"|"thrown", magic: boolean}>}
   */
  M.shotKinds = (items) => {
    const rows = [];
    for (const it of items ?? []) {
      const sys = it?.system ?? {};
      const qty = Number(sys.quantity) || 0;
      const magic = has(sys.properties, "mgc");
      if (it.type === "consumable" && sys.type?.value === "ammo" && !SPENT.has(sys.type?.subtype)) rows.push({ id: it._id ?? it.id, name: it.name, qty, kind: "ammo", magic });
      else if (it.type === "weapon" && has(sys.properties, "thr") && !has(sys.properties, "ret")) rows.push({ id: it._id ?? it.id, name: it.name, qty, kind: "thrown", magic });
    }
    return rows;
  };

  /**
   * What can be picked up, from the count at the start and the quantities now. Pure.
   * before: {[itemId]: {name, qty, kind, magic}}; now: {[itemId]: qty} (an item gone counts 0).
   * Ammunition comes back by half, rounded down; a thrown weapon comes back whole; magic ammunition is told, not counted.
   * @returns {Array<{id, name, kind, magic, used, back}>} only rows with something to pick up or to tell
   */
  M.shotsBack = (before, now) => {
    const rows = [];
    for (const [id, b] of Object.entries(before ?? {})) {
      const left = Number(now?.[id]) || 0;
      const used = (Number(b?.qty) || 0) - left;
      if (used <= 0) continue;
      const magicAmmo = b.kind === "ammo" && b.magic;
      const back = magicAmmo ? 0 : b.kind === "thrown" ? used : Math.floor(used / 2);
      if (back > 0 || magicAmmo) rows.push({ id, name: b.name, kind: b.kind, magic: !!b.magic, used, back });
    }
    return rows;
  };

  /** What one hero can pick up, for the card: "4 Arrows (of 9 shot), 2 Javelin". Pure. */
  // 0.16.1: the item's name in the number it is: "1 Arrow", "3 Arrows", "3 Javelins" (0.13.0 said "1 Arrows"). Only the
  // last word changes; "+1 Arrows", "Arrow +1" and "Arrows (20)" keep the rest. A word ending in one s is already plural. Pure.
  M.shotWord = (count, name) => {
    const one = Number(count) === 1;
    return String(name ?? "").trim().replace(/([A-Za-z][A-Za-z'-]*)(?=[^A-Za-z]*(\([^)]*\))?[^A-Za-z]*$)/, (w) => {
      const plural = /[^s]s$/i.test(w);
      if (one) return plural ? w.slice(0, -1) : w;
      return plural ? w : M.pluralName(w);
    });
  };
  M.shotsLine = (rows) => {
    const parts = rows.filter((r) => r.back > 0).map((r) => (r.kind === "ammo" && r.back < r.used
      ? M.t("MARSHAL.Shots.Ammo", { back: r.back, used: r.used, name: M.shotWord(r.used, r.name) })
      : M.t("MARSHAL.Shots.Thrown", { back: r.back, name: M.shotWord(r.back, r.name) })));
    for (const r of rows.filter((r) => r.back === 0)) parts.push(M.t("MARSHAL.Shots.Magic", { used: r.used, name: M.shotWord(r.used, r.name) }));
    return parts.join(", ");
  };

  // ---- the count at the start ----
  const isHero = (c) => !!c?.actor?.hasPlayerOwner;
  const countOf = (actor) => {
    const out = {};
    for (const r of M.shotKinds(actor.items.map((i) => i.toObject()))) {
      out[r.id] = { name: r.name, qty: r.qty, kind: r.kind, magic: r.magic };
      // An empty stack of ammunition can delete itself; keep what it was so it can come back.
      if (r.kind === "ammo") out[r.id].src = actor.items.get(r.id)?.toObject();
    }
    return out;
  };
  /** combatStart and a hero joining a started fight, on the active GM: count what each hero can shoot or throw. */
  M.countShots = async (combat, combatants) => {
    if (!game.users.activeGM?.isSelf || !M.setting("shotsBack")) return;
    const known = combat.getFlag(M.ID, "shots") ?? {};
    const update = {};
    for (const c of combatants ?? combat.combatants) {
      if (!isHero(c) || known[c.id]) continue;
      const count = countOf(c.actor);
      if (Object.keys(count).length) update[c.id] = count;
    }
    if (Object.keys(update).length) await combat.update({ [`flags.${M.ID}.shots`]: { ...known, ...update } });
  };

  /** At the fight's end: what each hero can pick up. [{combatantId, actorUuid, hero, rows}] */
  M.shotsPlan = (combat) => {
    const shots = combat.getFlag?.(M.ID, "shots") ?? combat.flags?.[M.ID]?.shots ?? {};
    const plan = [];
    for (const [cid, before] of Object.entries(shots)) {
      const c = combat.combatants.get(cid);
      const actor = c?.actor;
      if (!actor) continue;
      const now = Object.fromEntries(Object.keys(before).map((id) => [id, actor.items.get(id)?.system?.quantity ?? 0]));
      const rows = M.shotsBack(before, now).map((r) => ({ ...r, src: r.back > 0 && !actor.items.get(r.id) ? before[r.id].src ?? null : null }));
      if (rows.length) plan.push({ actorUuid: actor.uuid, hero: actor.name, rows });
    }
    return plan;
  };

  /** The card's lines and button for the plan. Pure. */
  M.shotsHtml = (plan) => {
    if (!plan?.length) return { lines: [], button: "" };
    // One line a hero: "Halvard can pick up 2 Arrows (of 5 shot), 1 Dagger".
    const lines = plan.map((p) => `<b>${e(p.hero)}</b> ${e(M.t(p.rows.some((r) => r.back > 0) ? "MARSHAL.Shots.Line" : "MARSHAL.Shots.LineMagic", { what: M.shotsLine(p.rows) }))}`);
    const count = plan.reduce((n, p) => n + p.rows.reduce((m, r) => m + r.back, 0), 0);
    const button = count ? `<div class="mar-btns mar-shots"><button type="button" class="mar-btn ck-btn" data-mar-shots="pick">${e(M.t("MARSHAL.Shots.Pick", { count }))}</button></div>` : "";
    return { lines, button };
  };

  /** The card's pick-up button, and its Undo. */
  M.onShotsButton = async (message, what) => {
    if (!game.user.isGM) return;
    const flags = message.flags?.[M.ID] ?? {};
    const swap = (html) => message.content.replace(/<div class="mar-btns mar-shots">.*?<\/div>/s, html);
    if (what === "pick" && flags.shots?.length && !flags.picked) {
      const done = [];
      const told = [];
      for (const p of flags.shots) {
        const actor = await fromUuid(p.actorUuid);
        if (!actor) continue;
        const got = [];
        for (const r of p.rows) {
          if (!(r.back > 0)) continue;
          const item = actor.items.get(r.id);
          if (item) {
            const was = Number(item.system.quantity) || 0;
            await item.update({ "system.quantity": was + r.back });
            done.push({ actorUuid: p.actorUuid, id: r.id, was });
          } else if (r.src) {
            const [made] = await actor.createEmbeddedDocuments("Item", [{ ...r.src, system: { ...r.src.system, quantity: r.back } }], { keepId: true });
            if (made) done.push({ actorUuid: p.actorUuid, id: made.id, made: true });
          } else continue;
          got.push(`${r.back} ${r.name}`);
        }
        if (got.length) told.push(`${p.hero}: ${got.join(", ")}`);
      }
      const said = told.length ? await ChatMessage.create({ content: M.frame({ cls: "mar-note", title: M.t("MARSHAL.Shots.Title"), body: `<ul class="mar-lines">${told.map((t) => `<li>${e(t)}</li>`).join("")}</ul>` }), speaker: { alias: M.t("MARSHAL.Title") }, flags: { [M.ID]: { note: true } } }) : null;
      await message.update({ [`flags.${M.ID}.picked`]: done, [`flags.${M.ID}.pickedSaid`]: said?.id ?? null, content: swap(`<div class="mar-btns mar-shots"><button type="button" class="mar-btn ck-btn" data-mar-shots="unpick">${e(M.t("MARSHAL.Do.Undo"))}: ${e(M.t("MARSHAL.Shots.Picked"))}</button></div>`) });
    } else if (what === "unpick" && flags.picked) {
      for (const d of flags.picked) {
        const actor = await fromUuid(d.actorUuid);
        const item = actor?.items?.get(d.id);
        if (!item) continue;
        if (d.made) await item.delete(); else await item.update({ "system.quantity": d.was });
      }
      // The line the table saw goes too.
      await game.messages.get(flags.pickedSaid)?.delete();
      await message.update({ [`flags.${M.ID}.picked`]: null, content: swap(`<p class="mar-said">${e(M.t("MARSHAL.Done.Undone"))}</p>`) });
    }
  };
})();
