globalThis.Marshal ??= {};

// Legendary actions, inside the combat tracker (look C). A bar and a count on
// the creature's row; when another creature's turn ends, the choices open
// under the row with a reason beside each. dnd5e keeps the count itself
// (system.resources.legact, reset as the creature's own turn ends); the
// Marshal shows it, offers it, and never spends anything unasked.
(() => {
  const M = globalThis.Marshal;

  /**
   * Feet between two tokens, edge to edge: adjacent is one square. Pure.
   * @param {{x,y,w,h}} a  @param {{x,y,w,h}} b  rectangles in pixels
   */
  M.gapFeet = (a, b, gridSize, gridDistance = 5) => {
    const dx = Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w));
    const dy = Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h));
    return (Math.max(Math.round(dx / gridSize), Math.round(dy / gridSize)) + 1) * gridDistance;
  };

  /**
   * The choices for one offer, likeliest first. Pure.
   * @param {object} o { left, actions: [{id, name, cost, reach}], foes: [{id, name, feet}] }
   *   reach: feet the action can strike at, or null when it is not an attack.
   * @returns {{id, name, cost, ok, why, data, target}[]}
   */
  M.legendOptions = ({ left = 0, actions = [], foes = [] }) => {
    const near = [...foes].sort((a, b) => a.feet - b.feet);
    const rows = actions.map((a, i) => {
      const cost = Math.max(1, Number(a.cost) || 1);
      if (a.off) return { ...a, cost, ok: false, why: "Off", data: {}, target: null, rank: 10, i };
      if (left <= 0) return { ...a, cost, ok: false, why: "None", data: {}, target: null, rank: 9, i };
      if (cost > left) return { ...a, cost, ok: false, why: "TooDear", data: {}, target: null, rank: 8, i };
      if (a.reach == null) return { ...a, cost, ok: true, why: "", data: {}, target: null, rank: 2, i };
      const inReach = near.filter((f) => f.feet <= a.reach);
      if (!inReach.length) return { ...a, cost, ok: false, why: "NoReach", data: { feet: a.reach }, target: null, rank: 7, i };
      return { ...a, cost, ok: true, why: inReach.length > 1 ? "InReachMany" : "InReach", data: { name: inReach[0].name, others: inReach.length - 1 }, target: inReach[0].id, rank: 1, i };
    });
    return rows.sort((a, b) => a.rank - b.rank || a.i - b.i).map(({ rank, i, ...row }) => row);
  };

  /**
   * Which creatures get an offer as a turn passes. Pure.
   * @param {{id, name, left, defeated}[]} bosses  combatants with legendary actions
   * @param {{combatantId}} previous  the turn that just ended   @param {{combatantId}} current  the turn starting
   * @returns {Record<string, {after: string|null, last: boolean}>}
   */
  M.legendOffers = (bosses, previous, current, nameOf = () => null) => {
    const out = {};
    if (!previous?.combatantId) return out;
    for (const b of bosses ?? []) {
      if (b.defeated || b.left <= 0) continue;
      // Its own turn ending is not a moment to act; dnd5e gives the actions back there.
      if (previous.combatantId === b.id) continue;
      out[b.id] = { after: nameOf(previous.combatantId), last: current?.combatantId === b.id };
    }
    return out;
  };

  // ---- world side ----
  M.offers = {};
  /** Lairs acting now: combatant id -> { init }. Set by the turn notes as initiative passes the lair's count, cleared at the next turn. */
  M.lairOffers = {};
  /** What a lair can do: every activity whose activation is "lair". */
  M.lairActions = (actor) => {
    const out = [];
    for (const item of actor?.items ?? []) {
      if (M.bossItemOff?.(actor.flags, item.name)) continue; // turned off by the boss recipe for this fight
      for (const a of item.system?.activities ?? []) if (a.activation?.type === "lair") out.push({ id: a.uuid, name: item.name });
    }
    return out;
  };

  /**
   * The spent count after moving it by `delta` (+1 spends one, -1 gives one back), kept within 0..max. Pure.
   * @param {{max, spent}} legact  system.resources.legact
   */
  M.legendAdjust = (legact, delta) => {
    const max = Math.max(0, Number(legact?.max) || 0);
    return Math.min(max, Math.max(0, (Number(legact?.spent) || 0) + (Number(delta) || 0)));
  };
  /** The last legendary use Marshal made for each combatant: combatant id -> spent count it added. Undo gives it back. */
  M.legendSpent = {};

  /** Move a combatant's spent count by hand (the tracker count) or for Undo. */
  M.adjustLegend = async (combat, combatantId, delta) => {
    const actor = combat?.combatants?.get(combatantId)?.actor;
    const legact = actor?.system?.resources?.legact;
    if (!legact) return;
    const spent = M.legendAdjust(legact, delta);
    if (spent !== (Number(legact.spent) || 0)) await actor.update({ "system.resources.legact.spent": spent });
    else ui.combat?.render();
  };

  M.legendOf = (actor) => {
    const r = actor?.system?.resources?.legact;
    const max = Number(r?.max) || 0;
    return { max, left: Math.max(0, max - (Number(r?.spent) || 0)) };
  };

  /** "Wing Attack (Costs 2 Actions)" -> { name: "Wing Attack", cost: 2 }. Imported statblocks often keep the cost only in the name. Pure. */
  M.legendName = (name, stored) => {
    const m = /\s*\(costs (\d+) actions?\)\s*/i.exec(String(name ?? ""));
    const cost = Math.max(Number(stored) || 1, m ? Number(m[1]) : 1);
    return { name: m ? String(name).replace(m[0], " ").trim() : String(name ?? ""), cost };
  };
  /** Reach in feet from a feature's own words ("reach 15 ft."), else null. Pure. */
  M.reachInText = (html) => { const m = /\breach (\d+) ?(?:ft|feet)/i.exec(M.plainText(html)); return m ? Number(m[1]) : null; };

  /** The creature's legendary actions: every activity whose activation is "legendary". */
  M.legendActions = (actor) => {
    const out = [];
    for (const item of actor?.items ?? []) {
      // Mythic actions are spent from the same count once the creature's mythic trait has woken.
      const acts = [...(item.system?.activities ?? [])].filter((a) => a.activation?.type === "legendary" || a.activation?.type === "mythic");
      for (const a of acts) {
        const attack = a.type === "attack";
        const melee = a.attack?.type?.value !== "ranged";
        const reach = !attack ? null : Number(a.range?.reach ?? item.system?.range?.reach) || M.reachInText(item.system?.description?.value) || (melee ? 5 : Number(a.range?.value ?? item.system?.range?.value) || 5);
        const { name, cost } = M.legendName(acts.length > 1 && a.name ? `${item.name}: ${a.name}` : item.name, a.activation?.value);
        // A boss recipe (Raiders Suite) can turn the action off for this fight: shown ruled out, never offered.
        const off = M.bossItemOff?.(actor.flags, item.name) || M.bossItemOff?.(actor.flags, M.legendName(item.name).name) || false;
        out.push({ id: a.uuid, name: a.activation.type === "mythic" ? `${name} (${M.t("MARSHAL.Legend.Mythic")})` : name, cost, reach, ...(off ? { off: true } : {}) });
      }
    }
    return out;
  };

  const rectOf = (doc) => { const s = canvas.grid.size; return { x: doc.x, y: doc.y, w: (doc.width ?? 1) * s, h: (doc.height ?? 1) * s }; };
  M.rectOf = rectOf;

  /** Every creature on the other side of a token, with its distance. */
  M.foesOf = (tokenDoc) => {
    if (!tokenDoc?.parent) return [];
    const mine = tokenDoc.disposition;
    const out = [];
    for (const t of tokenDoc.parent.tokens) {
      if (t.id === tokenDoc.id || t.hidden || !t.actor) continue;
      if (t.disposition === mine || t.disposition === CONST.TOKEN_DISPOSITIONS.NEUTRAL) continue;
      if ((t.actor.system?.attributes?.hp?.value ?? 1) <= 0) continue;
      out.push({ id: t.id, name: t.name, feet: M.gapFeet(rectOf(tokenDoc), rectOf(t), canvas.grid.size, canvas.grid.distance) });
    }
    return out;
  };

  const bossesOf = (combat) => combat.combatants.filter((c) => M.legendOf(c.actor).max > 0)
    .map((c) => ({ id: c.id, name: c.name, left: M.legendOf(c.actor).left, defeated: !!c.isDefeated }));

  /** combatTurnChange: open the offers for this turn boundary; the ones from the last boundary close. */
  M.onTurnForLegend = (combat, previous, current) => {
    if (!game.user.isGM || !M.setting("legend")) return;
    const shown = Object.keys(M.offers ?? {}).length + Object.keys(M.lairOffers ?? {}).length;
    M.lairOffers = {};
    // dnd5e gives the actions back as the creature's own turn ends, so there is nothing left to undo.
    if (previous?.combatantId) delete M.legendSpent[previous.combatantId];
    const bosses = bossesOf(combat);
    M.offers = M.legendOffers(bosses, previous, current, (id) => combat.combatants.get(id)?.name ?? null);
    // 0.42.1: Foundry has just drawn the tracker for this turn. It is drawn again only with a legendary creature in the fight or an offer to
    // take away: every fight had it drawn twice a turn, in the sidebar and in its own window.
    if (shown || bosses.length) ui.combat?.render();
  };

  const pips = (max, left) => `<span class="mar-pips" role="img" aria-label="${M.escape(M.t("MARSHAL.Legend.Left", { left, max }))}">${Array.from({ length: max }, (_, i) => `<i class="${i < left ? "" : "mar-spent"}"></i>`).join("")}</span>`;

  /**
   * A button in an offer row. 0.18.1: one press at a time per creature (M.press). A double click used to use the action twice
   * (two dnd5e prompts, two omens); a failure says so in plain words. `data` is the button's dataset.
   */
  M.onOfferPress = (data) => {
    const { marLegend: what, combatant, uuid } = data ?? {};
    if (what === "pass") { delete M.offers[combatant]; ui.combat?.render(); return Promise.resolve(true); }
    if (what === "lairpass") { delete M.lairOffers[combatant]; ui.combat?.render(); return Promise.resolve(true); }
    if (what === "lair") return M.press(`lair.${combatant}`, () => M.useLair(uuid));
    return M.press(`legend.${combatant}`, () => M.useLegend(data));
  };

  /** renderCombatTracker: the bar and count on each legendary creature's row, and the open offer under it. GM only. */
  M.dressTracker = (app, html) => {
    const root = typeof html?.querySelector === "function" ? html : html?.[0];
    if (!root || !game.user.isGM) return;
    root.querySelectorAll(".mar-trk, .mar-offer-row").forEach((el) => el.remove());
    if (!M.setting("legend")) return;
    const combat = app?.viewed ?? game.combat;
    if (!combat) return;
    const e = M.escape;
    const onRow = (row) => row.addEventListener("click", (event) => {
      const b = event.target.closest?.("[data-mar-legend]");
      if (!b || b.disabled) return;
      event.preventDefault(); event.stopPropagation();
      M.onOfferPress({ ...b.dataset });
    });
    for (const li of root.querySelectorAll("li.combatant[data-combatant-id]")) {
      const c = combat.combatants.get(li.dataset.combatantId);
      if (!c?.actor || c.isDefeated) continue;
      let after = li;
      const { max, left } = M.legendOf(c.actor);
      if (max) {
        const line = document.createElement("div");
        line.className = "mar-trk";
        line.title = M.t("MARSHAL.Legend.CountTip");
        line.tabIndex = 0;
        line.setAttribute("role", "button");
        const undo = M.legendSpent[c.id] ? `<button type="button" class="mar-link" data-mar-legend="undo">${e(M.t("MARSHAL.Do.Undo"))}</button>` : "";
        line.innerHTML = `${pips(max, left)}<span class="mar-count">${e(M.t("MARSHAL.Legend.Count", { left, max }))}</span>${undo}`;
        // The row under it opens the sheet or picks the token on a click; the count keeps its clicks to itself.
        const own = (event) => { event.stopPropagation(); };
        // 0.18.1: a change to the count waits for the one before it (two quick clicks read the same count and moved it once),
        // and a failed save to the actor says so in plain words.
        const count = (delta) => M.press(`count.${c.id}`, () => M.adjustLegend(combat, c.id, delta));
        for (const type of ["pointerdown", "mousedown", "dblclick"]) line.addEventListener(type, own);
        line.addEventListener("click", (event) => {
          event.preventDefault(); event.stopPropagation();
          if (event.target.closest?.("[data-mar-legend=\"undo\"]")) {
            const spent = M.legendSpent[c.id];
            delete M.legendSpent[c.id];
            if (spent) count(-spent);
            return;
          }
          count(1);
        });
        line.addEventListener("contextmenu", (event) => { event.preventDefault(); event.stopPropagation(); count(-1); });
        line.addEventListener("keydown", (event) => {
          if (event.target !== line || (event.key !== "Enter" && event.key !== " ")) return;
          event.preventDefault(); event.stopPropagation();
          count(event.shiftKey ? -1 : 1);
        });
        (li.querySelector(".token-name") ?? li).appendChild(line);
        const offer = M.offers[c.id];
        const options = offer ? M.legendOptions({ left, actions: M.legendActions(c.actor), foes: M.foesOf(c.token) }) : [];
        if (options.length) {
          const row = document.createElement("li");
          row.className = "mar-offer-row";
          row.innerHTML = [
            `<p class="mar-offer-h">${e(offer.after ? M.t("MARSHAL.Legend.After", { name: offer.after }) : M.t("MARSHAL.Legend.Now"))}</p>`,
            ...options.map((o) => `<button type="button" class="mar-act" data-mar-legend="use" data-combatant="${e(c.id)}" data-uuid="${e(o.id)}" data-target="${e(o.target ?? "")}" data-cost="${o.cost}"${o.ok ? "" : " disabled"}><span class="mar-an">${e(o.name)}</span><span class="mar-ar">${e(o.why ? M.t(`MARSHAL.Legend.Why.${o.why}`, o.data) : "")}</span><span class="mar-chip">${o.cost}</span></button>`),
            `<p class="mar-offer-f"><span>${e(left <= 0 ? M.t("MARSHAL.Legend.NoneLeft") : offer.last ? M.t("MARSHAL.Legend.LastCall", { name: c.name }) : "")}</span><button type="button" class="mar-link" data-mar-legend="pass" data-combatant="${e(c.id)}">${e(M.t("MARSHAL.Legend.Pass"))}</button></p>`
          ].join("");
          onRow(row);
          after.insertAdjacentElement("afterend", row);
          after = row;
        }
      }
      // The lair's turn: its own row, with what the lair can do.
      const lair = M.lairOffers[c.id];
      if (lair) {
        const row = document.createElement("li");
        row.className = "mar-offer-row mar-lair-row";
        row.innerHTML = [
          `<p class="mar-offer-h">${e(M.t("MARSHAL.Legend.LairNow", { init: lair.init }))}</p>`,
          ...M.lairActions(c.actor).map((a) => `<button type="button" class="mar-act" data-mar-legend="lair" data-combatant="${e(c.id)}" data-uuid="${e(a.id)}"><span class="mar-an">${e(a.name)}</span><span class="mar-ar"></span></button>`),
          `<p class="mar-offer-f"><span></span><button type="button" class="mar-link" data-mar-legend="lairpass" data-combatant="${e(c.id)}">${e(M.t("MARSHAL.Legend.Pass"))}</button></p>`
        ].join("");
        onRow(row);
        after.insertAdjacentElement("afterend", row);
      }
    }
  };

  /** Use one of the lair's actions (its row in the tracker). */
  M.useLair = async (uuid) => {
    const activity = await fromUuid(uuid);
    if (!activity?.use) throw new Error(`no lair action at ${uuid}`);
    await activity.use();
  };

  /** Use one legendary action. dnd5e spends the count when the activity is used; if it did not, Marshal does. */
  M.useLegend = async ({ uuid, target, cost, combatant }) => {
    const activity = await fromUuid(uuid);
    const actor = activity?.actor ?? activity?.item?.actor;
    if (!activity || !actor) return;
    const before = Number(actor.system.resources.legact.spent) || 0;
    if (target && !game.user.targets.size) canvas.tokens.get(target)?.setTarget(true, { releaseOthers: true });
    // The omen on the map, on every screen that can see the creature. 0.18.1: only once the use goes ahead (the GM said yes to
    // dnd5e's prompt and the cost was paid), so a cancelled action shows nothing; if that moment never came, once the use is done.
    let shown = false;
    const omen = () => { if (shown) return; shown = true; M.omenFor?.("omen", { combatant, actor }); };
    const paid = Hooks.on("dnd5e.postActivityConsumption", (a) => { if (a?.uuid === activity.uuid) omen(); });
    let used = null;
    try { used = await activity.use(); } catch (err) { console.warn("Marshal | legendary action", err); } finally { Hooks.off?.("dnd5e.postActivityConsumption", paid); }
    // Cancelled, or refused by the system (no uses left on the item): nothing was done, so nothing is counted.
    if (!used) { ui.combat?.render(); return; }
    omen();
    // The count should now stand at before + cost. A statblock that stores "Costs 2 Actions" as 1 comes up short.
    const want = Math.min(Number(actor.system.resources.legact.max) || 0, before + (Number(cost) || 1));
    const after = Number(actor.system.resources.legact.spent) || 0;
    if (after < want && M.setting("legendSpend")) await actor.update({ "system.resources.legact.spent": want });
    // What this use spent, so the tracker can offer Undo.
    const now = Number(actor.system.resources.legact.spent) || 0;
    if (combatant && now > before) M.legendSpent[combatant] = now - before;
    ui.combat?.render();
  };

  // ---- Legendary Resistance ----
  M.legresOf = (actor) => {
    const r = actor?.system?.resources?.legres;
    const max = Number(r?.max) || 0;
    return { max, left: Math.max(0, max - (Number(r?.spent) || 0)) };
  };

  /** The GM's answer, on the GM's client. Registered as a Foundry user query so a player's roll can wait on it. */
  /** How long the question stays open. Under the 45 s a player's roll waits on the query, so the box always closes before
   * the roll goes on, and a late Yes can never spend a resistance on a save that already failed. Also keeps a GM's own roll
   * from waiting forever. */
  M.LEGRES_WAIT_MS = 40000;
  M.askLegres = async ({ actorUuid, name, item, left, max, img = "", tokenUuid = "" }) => {
    // The 40 s run from the moment of asking: a question that waits behind another one and never shows counts as No.
    const ends = Date.now() + M.LEGRES_WAIT_MS;
    const kit = globalThis.CombatKit;
    const open = () => M.openLegres({ name, item, left, max, img }, ends);
    // A timeout closes the box, and a closed confirm gives null: the same answer when the question never opens.
    const yes = kit?.inTurn ? await kit.inTurn(open, { deadline: ends, fallback: null, label: M.t("MARSHAL.Legres.Title") }) : await open();
    if (!yes) return false;
    const actor = await fromUuid(actorUuid);
    // 0.18.1: two failed saves asked at once cannot spend more resistances than the creature has.
    if (!actor || !M.legresOf(actor).left) return false;
    await actor.update({ "system.resources.legres.spent": (Number(actor.system.resources.legres.spent) || 0) + 1 });
    // The ink shell on the map, as the public line posts. Not waited on.
    M.omenFor?.("resist", { tokenUuid, actor });
    await ChatMessage.create({ content: M.legresUsedHtml(name), speaker: { alias: name } });
    return true;
  };

  /**
   * 0.18.1: a player's roll asks the GM's screen (since 0.19.4 over Marshal's socket, M.legresFromWire). Nothing in the question is
   * taken as sent: the creature must be a real actor no player owns, with a resistance left; its name, picture and count are
   * read here, and a token named with it must stand for that same creature. Only the active GM answers.
   * 0.19.2: and only while a save is pending against that creature: the question names the item card of the roll (midi's
   * workflow card), which must be one of the latest chat messages, from an actor's use, aimed at that creature when the
   * card lists targets. Each card asks once per creature, and the feature's name is read from the card's item.
   * Returns the question to ask, or null. `find` is fromUuidSync; `recent` the latest chat messages.
   */
  M.LEGRES_RECENT = 50;
  M.LEGRES_SEEN_MAX = 200;
  M.legresSeen = new Set();
  M.legresCard = (data, actor, token, find, recent) => {
    let card = null;
    try { card = find?.(String(data?.cardUuid ?? ""), { strict: false }) ?? null; } catch { card = null; }
    if (!card || card.documentName !== "ChatMessage" || !(recent ?? []).includes(card)) return null;
    if (!card.speaker?.actor) return null;
    // dnd5e 6 keeps the card's targets in message.system.targets, each naming `actor`; dnd5e 5 in flags.dnd5e.targets, naming `uuid`.
    const targets = card.system?.targets ?? card.flags?.dnd5e?.targets;
    const names = (t) => [t?.actor, t?.uuid].filter(Boolean);
    if (Array.isArray(targets) && targets.length && !targets.some((t) => names(t).some((u) => u === actor.uuid || (token && u === token.uuid)))) return null;
    return card;
  };
  M.legresAsked = (data, find = globalThis.fromUuidSync, recent = (globalThis.game?.messages?.contents ?? []).slice(-M.LEGRES_RECENT)) => {
    if (!globalThis.game?.users?.activeGM?.isSelf) return null;
    let actor = null, token = null;
    try { actor = find?.(String(data?.actorUuid ?? ""), { strict: false }) ?? null; } catch { actor = null; }
    if (!actor || actor.documentName !== "Actor" || actor.hasPlayerOwner) return null;
    const { max, left } = M.legresOf(actor);
    if (!left) return null;
    if (data?.tokenUuid) {
      try { token = find?.(String(data.tokenUuid), { strict: false }) ?? null; } catch { token = null; }
      if (token && token.actor?.uuid !== actor.uuid) return null;
    }
    const card = M.legresCard(data, actor, token, find, recent);
    if (!card) return null;
    const key = `${card.uuid ?? card.id}|${actor.uuid}`;
    if (M.legresSeen.has(key)) return null;
    M.legresSeen.add(key);
    // 0.19.3: kept to the newest few hundred, like the other id maps; a card that old is long past the recent-card check.
    while (M.legresSeen.size > M.LEGRES_SEEN_MAX) M.legresSeen.delete(M.legresSeen.values().next().value);
    let itemName = "";
    try { itemName = find?.(String(card.system?.item?.uuid ?? card.flags?.dnd5e?.item?.uuid ?? ""), { strict: false })?.name ?? ""; } catch { itemName = ""; }
    const name = token?.name ?? actor.name ?? "";
    return { actorUuid: actor.uuid, name, item: String(itemName || data?.item || "").slice(0, 120), left, max, img: M.legresImg(token, actor), tokenUuid: token?.uuid ?? "" };
  };
  /**
   * 0.19.4: a player's roll asks over Marshal's own socket, not Foundry's user query, because the socket says who sent it
   * (the query's handler is never told). On the active GM's screen a question is weighed only when Foundry's sender wrote
   * the card it names, and only while that creature's save is really pending: the save was rolled on this screen (midi-qol
   * hands an NPC's save to the GM's screen) after the card was posted, in the last minute. Then M.legresAsked's checks.
   */
  M.LEGRES_SAVE_MS = 60000;
  M.LEGRES_SAVES_MAX = 200;
  /** When each creature last rolled a save on this screen, by actor uuid (dnd5e.rollSavingThrow). */
  M.legresSaves = new Map();
  M.noteSave = (actor, now = Date.now()) => {
    if (!actor?.uuid || actor.hasPlayerOwner) return;
    M.legresSaves.delete(actor.uuid);
    M.legresSaves.set(actor.uuid, now);
    while (M.legresSaves.size > M.LEGRES_SAVES_MAX) M.legresSaves.delete(M.legresSaves.keys().next().value);
  };
  /** Is a save pending against this creature for that card: rolled here, after the card, within the last minute? Pure. */
  M.legresPending = (actorUuid, card, now = Date.now(), saves = M.legresSaves) => {
    const at = saves.get(String(actorUuid ?? ""));
    if (!at || now - at > M.LEGRES_SAVE_MS) return false;
    const posted = Number(card?.timestamp) || 0;
    return at >= posted - 1000;
  };
  /** The asker wrote the card: Foundry's sender id against the card's author (v13 `author`, older `user`). Pure. */
  M.legresByAsker = (card, senderId) => {
    const author = card?.author?.id ?? card?.author ?? card?.user?.id ?? card?.user ?? null;
    return Boolean(senderId) && typeof author === "string" && author === senderId;
  };
  /** The checked question from a player's screen, or null. `senderId` is Foundry's, never a field of the message. */
  M.legresFromWire = (data, senderId, find = globalThis.fromUuidSync, now = Date.now()) => {
    if (!globalThis.game?.users?.activeGM?.isSelf || !globalThis.game?.users?.get?.(senderId)) return null;
    let card = null;
    try { card = find?.(String(data?.cardUuid ?? ""), { strict: false }) ?? null; } catch { card = null; }
    if (!card || card.documentName !== "ChatMessage" || !M.legresByAsker(card, senderId)) return null;
    if (!M.legresPending(data?.actorUuid, card, now)) return null;
    return M.legresAsked(data, find);
  };
  /** The active GM's side: weigh the question, ask, and send the answer back to the asker alone. */
  M.onLegresAsk = async (data, senderId) => {
    const id = String(data?.id ?? "").slice(0, 64);
    if (!id) return;
    const asked = M.legresFromWire(data, senderId);
    const yes = asked ? await M.askLegres(asked) : false;
    game.socket.emit(M.SOCKET, { type: "legresAnswer", id, to: senderId, yes: yes === true });
  };
  /** The asker's side: the questions waiting on the GM, by id. An answer counts only from a GM (Foundry's sender id). */
  M.legresWaiting = new Map();
  M.onLegresAnswer = (data, senderId) => {
    if (data?.to !== game.user?.id || !game.users.get(senderId)?.isGM) return;
    const done = M.legresWaiting.get(String(data.id ?? ""));
    if (done) done(data.yes === true);
  };
  /** Ask the active GM from a player's screen; false after `ms` with no answer. */
  M.askGmLegres = (data, ms = 45000) => new Promise((resolve) => {
    const id = `${game.user?.id ?? ""}.${M.uid()}`;
    const timer = setTimeout(() => finish(false), ms);
    function finish(yes) { clearTimeout(timer); M.legresWaiting.delete(id); resolve(yes); }
    M.legresWaiting.set(id, finish);
    try { game.socket.emit(M.SOCKET, { type: "legres", id, ...data }); } catch { finish(false); }
  });

  /** The public line when a creature spends Legendary Resistance, in the family frame. Pure. */
  M.legresUsedHtml = (name) => M.frame({ cls: "mar-legres", title: M.t("MARSHAL.Legres.Title"), body: `<p>${M.escape(M.t("MARSHAL.Legres.Used", { name }))}</p>` });

  /** The question itself, open until the GM answers or `ends` (ms timestamp) passes. Resolves true, false or null (closed). */
  M.openLegres = async ({ name, item, left, max, img = "" }, ends) => {
    const kit = globalThis.CombatKit;
    const id = `${M.ID}.legres.${M.uid()}`;
    let box = null;
    let stopClock = null;
    const timer = setTimeout(() => box?.close(), Math.max(0, ends - Date.now()));
    try {
      return await foundry.applications.api.DialogV2.confirm({
        window: { title: M.t("MARSHAL.Legres.Title") },
        content: `<p>${M.escape(M.t("MARSHAL.Legres.Ask", { name, item, left, max }))}</p>`,
        rejectClose: false,
        render: (event, dialog) => {
          box = dialog;
          if (Date.now() >= ends) { dialog.close(); return; }
          // The shared clock: a bar that drains to the 40 s mark, seconds in the title.
          stopClock = kit?.clock?.(dialog.element, { asked: ends - M.LEGRES_WAIT_MS, ends }) ?? null;
          // The wait shows the creature's picture and drains from the moment of asking.
          kit?.waitStart?.({ id, module: M.ID, who: game.user?.name || M.t("MARSHAL.Legres.GM"), what: M.t("MARSHAL.Legres.Title"), img: img || undefined, asked: ends - M.LEGRES_WAIT_MS, ends, skip: () => box?.close() });
        }
      });
    } finally {
      clearTimeout(timer);
      stopClock?.();
      kit?.waitEnd?.(id);
    }
  };

  /** The picture for the GM's wait: the token's image, else the actor's. Pure over plain objects. */
  M.legresImg = (token, actor) => String(token?.document?.texture?.src ?? token?.texture?.src ?? actor?.img ?? "");

  /** midi-qol.postCheckSaves, awaited by midi on the rolling client: a failed save can be turned by Legendary Resistance. */
  M.onPostCheckSaves = async (workflow) => {
    try {
      if (!M.setting("legres")) return;
      const gm = game.users.activeGM;
      if (!gm) return;
      for (const token of [...(workflow?.failedSaves ?? [])]) {
        const actor = token?.actor;
        const { max, left } = M.legresOf(actor);
        if (!left || actor.hasPlayerOwner) continue;
        // 0.41.0: Spellwright's willing ally gave up the save on purpose.
        if (workflow.spellwrightWilling?.has?.(actor.uuid)) continue;
        const data = { actorUuid: actor.uuid, name: token.name, item: workflow.item?.name ?? "", left, max, img: M.legresImg(token, actor), tokenUuid: M.tokenDoc(token)?.uuid ?? "",
          cardUuid: workflow.itemCardUuid ?? workflow.chatCard?.uuid ?? "" };
        const yes = gm.isSelf ? await M.askLegres(data) : await M.askGmLegres(data);
        if (!yes) continue;
        workflow.failedSaves.delete(token);
        workflow.saves?.add(token);
      }
    } catch (err) {
      console.warn("Marshal | legendary resistance", err);
    }
  };
})();
