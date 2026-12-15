globalThis.Marshal ??= {};

// Notes during the fight. Each has its own switch. In a started fight the
// notes for the GM go into one card a round (the digest), one line a turn;
// the players' notes and the cards with buttons stay their own cards. The
// deciding parts are pure; the world side gathers the facts and posts.
(() => {
  const M = globalThis.Marshal;
  const OUT_OF_IT = ["incapacitated", "paralyzed", "petrified", "stunned", "unconscious"];

  /** The combatant who acts after the current one, skipping the fallen. Pure over a turn order. */
  M.nextUp = (turns, currentId) => {
    const live = (turns ?? []).filter((t) => !t.defeated || t.id === currentId);
    const at = live.findIndex((t) => t.id === currentId);
    if (at < 0 || live.length < 2) return null;
    return live[(at + 1) % live.length];
  };

  /**
   * Does the lair act now? It acts on its initiative count, losing ties: after
   * every creature at or above the count, before the first one below it. Pure.
   */
  M.lairActsNow = ({ lairInit = 20, previousInit, currentInit, newRound }) => {
    if (currentInit == null || currentInit >= lairInit) return false;
    if (newRound) return true;
    return previousInit != null && previousInit >= lairInit;
  };

  /**
   * Who may strike as a creature moves away. Pure.
   * @param {{x,y,w,h}} from  @param {{x,y,w,h}} to  the mover before and after
   * @param {{id, name, rect, reach, ready}[]} threats
   */
  M.leftReach = (from, to, threats, gridSize, gridDistance = 5) => (threats ?? []).filter((t) => t.ready
    && M.gapFeet(from, t.rect, gridSize, gridDistance) <= t.reach
    && M.gapFeet(to, t.rect, gridSize, gridDistance) > t.reach);

  /** Sentences in a feature that happen as the creature's turn starts. Pure. */
  M.turnStartLines = (html) => M.plainText(html).split(/(?<=[.!?])\s+/)
    .filter((s) => /\bat the start of (?:each of )?(?:its|his|her|their|the [\w' -]{2,30}?'s) turns?\b/i.test(s))
    .map((s) => (s.length > 170 ? `${s.slice(0, 167)}...` : s));

  /**
   * Traits the roll forgot. Pure, from a snapshot.
   * pack: a miss without advantage while an ally stood beside the target.
   * magic: a failed save against a spell by a creature with Magic Resistance.
   */
  M.traitNudges = (snap) => {
    const out = [];
    for (const t of snap?.targets ?? []) {
      if (snap.hasAttack && snap.packTactics && !snap.advantage && t.hit === false && t.allyNear) out.push({ kind: "pack", target: t.name });
      if (snap.isSpell && t.saved === false && t.magicResistance) out.push({ kind: "magic", target: t.name });
    }
    return out;
  };

  /**
   * Effects that have outstayed their cause. Pure.
   * @param {{actor, effect, id, actorUuid, statuses: [], expired, sourceDown}[]} effects
   */
  M.staleEffects = (effects) => (effects ?? []).filter((e) => e.expired || (e.sourceDown && e.statuses.some((s) => s === "grappled" || s === "restrained")))
    .map((e) => ({ ...e, why: e.expired ? "Expired" : "SourceDown" }));

  /**
   * The holds an effect stands for. Some modules move an effect's status into a
   * separate status effect, so the name counts too. Pure over {name, statuses, changes}.
   */
  M.holdsOf = (effect) => {
    const have = new Set(M.effectStatuses ? M.effectStatuses(effect) : [...(effect?.statuses ?? [])]);
    if (/grappl/i.test(effect?.name ?? "")) have.add("grappled");
    if (/restrain/i.test(effect?.name ?? "")) have.add("restrained");
    return ["grappled", "restrained"].filter((s) => have.has(s));
  };

  // ---- surprise (0.23.0) ----
  /** The rules the world plays by, as dnd5e has them: "2024" or "2014". */
  M.rulesNow = () => { try { return game.settings.get("dnd5e", "rulesVersion") === "modern" ? "2024" : "2014"; } catch { return "2014"; } };
  /**
   * What a turn boundary means for surprise. Pure.
   * 2014: a surprised creature cannot move or act on its first turn, and has no reaction until that turn ends, so its
   * turn starts with a word (`tell`). 2024: surprise is only disadvantage on initiative, which dnd5e rolls from the
   * Surprised status; nothing to say on the turn. Either way the status has done its work once that creature's turn
   * ends (`clear`), and only when the tracker moved forward.
   * @param {{rules: string, nowSurprised: boolean, beforeSurprised: boolean, forward: boolean}} facts
   */
  M.surprisePlan = ({ rules, nowSurprised, beforeSurprised, forward }) => ({ tell: rules === "2014" && !!nowSurprised, clear: !!beforeSurprised && forward !== false });
  /** Did the tracker move forward between two turn states ({round, turn})? Pure. */
  M.movedForward = (previous, current) => {
    const pr = Number(previous?.round) || 0, cr = Number(current?.round) || 0;
    return cr > pr || (cr === pr && (Number(current?.turn) || 0) > (Number(previous?.turn) || 0));
  };
  /**
   * What /surprise should do with the selected tokens. Pure.
   * @param {{id, name, surprised, hero, inFight, rolled}[]} tokens  @param {{rules: string, off: boolean, started: boolean}} opts
   * @returns {{mark: string[], clear: string[], reroll: string[], rollAgain: string[]}} token ids, and heroes' names to roll again
   */
  M.surpriseCommand = (tokens, { rules = "2014", off = false, started = false } = {}) => {
    const out = { mark: [], clear: [], reroll: [], rollAgain: [] };
    for (const t of tokens ?? []) {
      if (off) { if (t.surprised) out.clear.push(t.id); continue; }
      if (t.surprised) continue;
      out.mark.push(t.id);
      // 2024: an initiative already rolled was rolled without the disadvantage.
      if (rules === "2024" && t.inFight && t.rolled && !started) (t.hero ? out.rollAgain : out.reroll).push(t.hero ? t.name : t.id);
    }
    return out;
  };

  // ---- The round digest: one GM card a round, one line a turn ----
  /**
   * A note added to a round's digest. Pure: returns new digest data. Lines stay in initiative order (by `order`,
   * the combatant's place in the turn order); a line already there gains the note, and the same note twice is kept once.
   * @param {{combatId, round, lines: {turnId, name, order, notes: string[]}[]}} digest
   * @param {{turnId: string, name: string, order?: number, notes: string[]}} add   notes are HTML, escaped by the caller
   */
  M.digestAdd = (digest, { turnId, name, order = 999, notes = [] }) => {
    const lines = (digest?.lines ?? []).map((l) => ({ ...l, notes: [...(l.notes ?? [])] }));
    let line = lines.find((l) => l.turnId === turnId);
    if (!line) {
      line = { turnId, name: String(name ?? ""), order: Number.isFinite(order) && order >= 0 ? order : 999, notes: [] };
      lines.push(line);
      lines.sort((a, b) => a.order - b.order);
    }
    for (const n of notes) if (n && !line.notes.includes(n)) line.notes.push(n);
    return { ...digest, lines };
  };

  /**
   * The digest card, look B "Trace line": "Round 3" in the family header, then one dot a turn on a line.
   * Short notes for one turn share its entry; longer ones sit under it. Pure.
   */
  M.digestHtml = (digest) => {
    const e = M.escape;
    const rows = (digest?.lines ?? []).filter((l) => l.notes?.length).map((l) => {
      const name = `<b>${e(l.name)}</b>`;
      const entry = (inner) => `<li class="mar-step mar-turn"><span class="mar-mk" aria-hidden="true"></span><div>${inner}</div></li>`;
      if (l.notes.length === 1) return entry(`${name} ${l.notes[0]}`);
      const bare = l.notes.map((n) => n.replace(/\.(\s*)$/, "$1").trim());
      if (bare.map((n) => M.plainText(n)).join("; ").length <= 90) return entry(`${name} ${bare.join("; ")}`);
      return entry(`${name}<ul class="mar-sub">${l.notes.map((n) => `<li>${n}</li>`).join("")}</ul>`);
    });
    return M.frame({ cls: "mar-note mar-digest", title: M.t("MARSHAL.Digest.Title", { round: digest?.round ?? "" }), body: rows.length ? `<ol class="mar-trace mar-turns">${rows.join("")}</ol>` : "" });
  };

  // ---- world side ----
  const gmIds = () => game.users.filter((u) => u.isGM).map((u) => u.id);
  const ownersOf = (actor) => game.users.filter((u) => !u.isGM && u.active && actor?.testUserPermission?.(u, "OWNER")).map((u) => u.id);
  /** A note card in the family frame: kicker and title are plain text, lines and extra are HTML. Pure. */
  M.noteHtml = (kicker, title, lines, extra = "") => M.frame({ cls: "mar-note", title, kicker, body: `${lines?.length ? `<ul class="mar-lines">${lines.map((l) => `<li>${l}</li>`).join("")}</ul>` : ""}${extra}` });
  const card = M.noteHtml;
  const post = (content, whisper, flags = {}) => ChatMessage.create({ content, whisper, speaker: { alias: M.t("MARSHAL.Title") }, flags: { [M.ID]: { note: true, ...flags } } });
  const e = (s) => M.escape(s);

  // combat id and round -> the digest message id. Rebuilt from the messages' flags when missing (after a reload).
  const digests = new Map();
  let digestChain = Promise.resolve();
  /** Notes go into the round's digest during a started fight when the switch is on. */
  M.digestOn = (combat) => !!combat?.started && M.setting("digest") === true;
  const digestMessage = (combatId, round) => {
    const key = `${combatId}:${round}`;
    let message = digests.has(key) ? game.messages.get(digests.get(key)) : null;
    if (!message) {
      message = [...(game.messages ?? [])].reverse().find((m) => { const d = m.flags?.[M.ID]?.digest; return d?.combatId === combatId && d.round === round; }) ?? null;
      if (message) digests.set(key, message.id); else digests.delete(key);
    }
    return { key, message };
  };
  /**
   * Add notes to this round's digest card under one combatant's line, making the card when it is the round's first.
   * One at a time, so notes landing together are all kept. Active GM only.
   */
  M.digestNote = (combat, combatantId, notes) => {
    if (!game.users.activeGM?.isSelf || !notes?.length) return Promise.resolve();
    const run = digestChain.then(async () => {
      const c = combat.combatants.get(combatantId);
      const round = combat.round;
      const { key, message } = digestMessage(combat.id, round);
      const before = message?.flags?.[M.ID]?.digest ?? { combatId: combat.id, round, lines: [] };
      const digest = M.digestAdd(before, { turnId: combatantId, name: c?.name ?? "", order: combat.turns.findIndex((t) => t.id === combatantId), notes });
      const content = M.digestHtml(digest);
      if (message) return message.update({ content, [`flags.${M.ID}.digest`]: digest });
      const made = await post(content, gmIds(), { digest, ...(M.rehearsing ? { rehearsal: true } : {}) });
      if (made?.id) digests.set(key, made.id);
      return made;
    });
    // A failed write is logged and never breaks the next note.
    digestChain = run.catch((err) => console.warn("Marshal | round notes", err));
    return digestChain;
  };
  // ---- older rounds fold (owner's pick, 2026-11-20): only the newest round's card stays open ----
  /** Is this digest an older round of its fight, given the digests in chat? Pure. */
  M.isOldDigest = (digest, all = []) => !!digest && (all ?? []).some((d) => d?.combatId === digest.combatId && Number(d.round) > Number(digest.round));
  /** How many notes a digest holds. Pure. */
  M.digestCount = (digest) => (digest?.lines ?? []).reduce((n, l) => n + (l.notes?.length ?? 0), 0);
  const allDigests = () => [...(game.messages ?? [])].map((m) => m.flags?.[M.ID]?.digest).filter(Boolean);
  /** Fold (or not) one rendered digest card; its header opens and closes it. */
  M.foldDigest = (message, html) => {
    const digest = message?.flags?.[M.ID]?.digest;
    const card = html?.querySelector?.(".mar-digest");
    if (!digest || !card) return;
    const head = card.querySelector(".ck-head");
    const old = M.isOldDigest(digest, allDigests());
    card.classList.toggle("mar-folded", old);
    if (!head) return;
    // A label of its own beside the module's name, shown only while folded.
    const n = M.digestCount(digest);
    let note = head.querySelector(".mar-fold-note");
    if (!note) { note = globalThis.document.createElement("span"); note.className = "mar-fold-note"; head.querySelector(".ck-mod")?.before(note); }
    note.textContent = n === 1 ? M.t("MARSHAL.Digest.FoldedOne") : M.t("MARSHAL.Digest.Folded", { n });
    if (!old || head.dataset.marFold) return;
    head.dataset.marFold = "1";
    head.tabIndex = 0;
    head.setAttribute("role", "button");
    head.setAttribute("aria-expanded", "false");
    const toggle = () => { const open = card.classList.toggle("mar-open"); head.setAttribute("aria-expanded", String(open)); };
    head.addEventListener("click", toggle);
    head.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
  };
  /** A new round's card: fold the older ones already on screen. */
  M.onDigestCreated = (message) => {
    const digest = message?.flags?.[M.ID]?.digest;
    if (!digest) return;
    for (const m of game.messages ?? []) {
      const d = m.flags?.[M.ID]?.digest;
      if (!d || m.id === message.id || d.combatId !== digest.combatId || !(Number(d.round) < Number(digest.round))) continue;
      for (const el of globalThis.document?.querySelectorAll?.(`[data-message-id="${m.id}"]`) ?? []) M.foldDigest(m, el);
    }
  };
  M.forgetDigest = (combatId) => { for (const k of [...digests.keys()]) if (k.startsWith(`${combatId}:`)) digests.delete(k); };

  M.reachOf = (actor) => {
    let reach = 5;
    for (const item of actor?.items ?? []) for (const a of item.system?.activities ?? []) {
      if (a.type !== "attack" || a.attack?.type?.value === "ranged") continue;
      reach = Math.max(reach, Number(a.range?.reach ?? item.system?.range?.reach) || 5);
    }
    return reach;
  };
  const reactionSpent = (actor) => [...(actor?.effects ?? [])].some((f) => /reaction/i.test(f.name ?? "")) || !!actor?.flags?.["midi-qol"]?.actions?.reactionCombatRound;

  /** combatTurnChange, on the active GM. */
  M.onTurnForNotes = async (combat, previous, current) => {
    if (!game.users.activeGM?.isSelf || !combat?.started) return;
    const now = combat.combatants.get(current?.combatantId);
    if (!now) return;
    const before = combat.combatants.get(previous?.combatantId);
    try {
      // Once, as the fight starts: what in it would not deliver.
      if (!started.has(combat.id)) { started.add(combat.id); if (M.setting("startCheck") && !M.rehearsing) await M.startCheck(); }
      // On deck: a word to whoever acts next.
      if (M.setting("onDeck")) {
        const next = M.nextUp(combat.turns.map((c) => ({ id: c.id, defeated: !!c.isDefeated })), now.id);
        const up = next ? combat.combatants.get(next.id) : null;
        const to = up?.actor?.hasPlayerOwner ? ownersOf(up.actor) : [];
        if (to.length) await post(card(M.t("MARSHAL.Deck.Kicker"), M.t("MARSHAL.Deck.Title", { name: up.name }), [e(now.hidden ? M.t("MARSHAL.Deck.AfterHidden") : M.t("MARSHAL.Deck.After", { name: now.name }))]), to);
      }
      // The lair's turn.
      if (M.setting("lairNote")) {
        for (const c of combat.combatants) {
          const lair = c.actor?.system?.resources?.lair;
          if (!lair?.value || c.isDefeated) continue;
          const lairInit = Number(lair.initiative) || 20;
          if (!M.lairActsNow({ lairInit, previousInit: before?.initiative ?? null, currentInit: now.initiative, newRound: previous?.round !== current?.round })) continue;
          const acts = [...c.actor.items].filter((i) => [...(i.system?.activities ?? [])].some((a) => a.activation?.type === "lair")).map((i) => e(i.name));
          if (M.setting("legend")) { M.lairOffers[c.id] = { init: lairInit }; ui.combat?.render(); }
          if (M.digestOn(combat)) await M.digestNote(combat, c.id, [`${e(M.t("MARSHAL.Digest.Lair", { init: lairInit, name: now.name }))}${acts.length ? `: ${acts.join(", ")}` : ""}`]);
          else await post(card(M.t("MARSHAL.Lair.Kicker", { init: lairInit }), M.t("MARSHAL.Lair.Title", { name: c.name }), [e(M.t("MARSHAL.Lair.Before", { name: now.name })), ...acts]), gmIds());
        }
      }
      // 0.23.0, surprise: a word as a surprised creature's first turn starts (2014), and the status off once it ends.
      if (M.setting("surprise")) {
        const has = (c) => !!c?.actor?.statuses?.has?.("surprised");
        const plan = M.surprisePlan({ rules: M.rulesNow(), nowSurprised: has(now), beforeSurprised: !!before && before.id !== now.id && has(before), forward: M.movedForward(previous, current) });
        if (plan.clear) await before.actor.toggleStatusEffect("surprised", { active: false });
        if (plan.tell) {
          const to = now.actor.hasPlayerOwner ? ownersOf(now.actor) : [];
          if (to.length) await post(card(M.t("MARSHAL.Explain.Kicker"), M.t("MARSHAL.Surprise.Title", { name: now.name }), [e(M.t("MARSHAL.Surprise.Line"))]), to);
          if (M.digestOn(combat)) await M.digestNote(combat, now.id, [e(M.t("MARSHAL.Surprise.Digest"))]);
          else await post(card(M.t("MARSHAL.Turn.Kicker"), M.t("MARSHAL.Surprise.Title", { name: now.name }), [e(M.t("MARSHAL.Surprise.Line"))]), gmIds());
        }
      }
      // A hero's turn: what each condition on them does.
      if (now.actor?.hasPlayerOwner && M.setting("explain")) {
        const have = M.CONDITIONS.filter((c) => now.actor.statuses?.has?.(c));
        const to = ownersOf(now.actor);
        if (have.length && to.length) {
          const lines = have.map((c) => {
            const fx = [...now.actor.effects].find((f) => f.statuses?.has?.(c) && f.duration?.label && M.hasDuration(f));
            return `<b>${e(M.conditionName(c))}.</b> ${e(M.t(`MARSHAL.Condition.${c}`))}${fx ? ` <span class="mar-d">${e(M.t("MARSHAL.Explain.Ends", { when: fx.duration.label }))}</span>` : ""}`;
          });
          await post(card(M.t("MARSHAL.Explain.Kicker"), M.t("MARSHAL.Explain.Title", { name: now.name }), lines), to);
        }
      }
      // A creature's turn: what it is easy to forget.
      if (!now.actor?.hasPlayerOwner && now.actor && M.setting("turnNotes")) {
        const lines = [];
        for (const item of now.actor.items) for (const s of M.turnStartLines(item.system?.description?.value ?? "")) lines.push(`<b>${e(item.name)}.</b> ${e(s)}`);
        for (const c of combat.combatants) {
          if (c.id === now.id || !c.actor) continue;
          for (const f of c.actor.effects) {
            const held = M.holdsOf(f);
            if (held.length && String(f.origin ?? "").includes(now.actor.uuid)) lines.push(e(M.t("MARSHAL.Turn.Holding", { name: c.name, condition: M.conditionName(held[0]).toLowerCase() })));
          }
        }
        for (const item of now.actor.concentration?.items ?? []) lines.push(e(M.t("MARSHAL.Turn.Concentrating", { item: item.name })));
        // Only alongside something else: a count alone is not worth a card every round.
        const lr = M.legresOf(now.actor);
        if (lr.max && lines.length) lines.push(e(M.t("MARSHAL.Turn.Legres", lr)));
        if (lines.length && M.digestOn(combat)) await M.digestNote(combat, now.id, lines);
        else if (lines.length) await post(card(M.t("MARSHAL.Turn.Kicker"), M.t("MARSHAL.Turn.Title", { name: now.name }), lines), gmIds());
      }
      // A new round: effects that have outstayed their cause.
      if (previous?.round !== current?.round && M.setting("staleNote")) await M.staleNote(combat);
    } catch (err) {
      console.warn("Marshal | turn notes", err);
    }
    M.seedPositions(combat);
  };

  const started = new Set();
  /** The fight's creatures, read before the first blow: one private line when some features would not deliver. */
  M.startCheck = async () => {
    const groups = M.dryRun("fight").groups.map((g) => ({ actor: g.actor, count: g.rows.filter((r) => r.cause !== "no-damage").length })).filter((g) => g.count);
    const count = groups.reduce((a, g) => a + g.count, 0);
    if (!count) return;
    const lines = groups.slice(0, 6).map((g) => e(M.t("MARSHAL.Start.Line", g)));
    if (groups.length > 6) lines.push(e(M.t("MARSHAL.Start.More", { count: groups.length - 6 })));
    await post(card(M.t("MARSHAL.Start.Kicker"), M.t(count === 1 ? "MARSHAL.Start.TitleOne" : "MARSHAL.Start.Title", { count }), lines, `<div class="mar-links"><button type="button" class="mar-link" data-mar-open="dryfight">${e(M.t("MARSHAL.Start.Open"))}</button></div>`), gmIds());
  };

  M.staleNote = async (combat) => {
    const down = new Set(combat.combatants.filter((c) => c.isDefeated || (c.actor?.system?.attributes?.hp?.value ?? 1) <= 0).map((c) => c.actor?.uuid).filter(Boolean));
    const seen = [];
    for (const c of combat.combatants) for (const f of c.actor?.effects ?? []) {
      const remaining = f.duration?.remaining;
      seen.push({ actor: c.name, effect: f.name, id: f.id, actorUuid: c.actor.uuid, statuses: [...new Set([...(f.statuses ?? []), ...M.holdsOf(f)])], expired: M.hasDuration(f) && remaining != null && remaining <= 0, sourceDown: [...down].some((u) => String(f.origin ?? "").includes(u)) });
    }
    const stale = M.staleEffects(seen);
    if (!stale.length) return;
    const lines = stale.map((s) => e(M.t(`MARSHAL.Stale.${s.why}`, { effect: s.effect, actor: s.actor })));
    await post(card(M.t("MARSHAL.Stale.Kicker"), M.t(stale.length === 1 ? "MARSHAL.Stale.TitleOne" : "MARSHAL.Stale.Title", { count: stale.length }), lines, `<div class="mar-btns"><button type="button" class="mar-btn mar-main ck-btn ck-main" data-mar-note="clear">${e(M.t("MARSHAL.Stale.Clear"))}</button></div>`), gmIds(), { stale: stale.map((s) => ({ actorUuid: s.actorUuid, id: s.id })), cleared: null });
  };

  /** The stale card's button: clear them, or put them back. */
  M.onNoteButton = async (message, what) => {
    const flags = message.flags?.[M.ID] ?? {};
    if (what === "clear" && flags.stale) {
      const kept = [];
      for (const s of flags.stale) {
        const actor = await fromUuid(s.actorUuid);
        const fx = actor?.effects?.get?.(s.id);
        if (!fx) continue;
        kept.push({ actorUuid: s.actorUuid, data: fx.toObject() });
        await fx.delete();
      }
      await message.update({ [`flags.${M.ID}.cleared`]: kept, content: message.content.replace(/<div class="mar-btns">.*?<\/div>/s, `<div class="mar-btns"><button type="button" class="mar-btn ck-btn" data-mar-note="restore">${e(M.t("MARSHAL.Do.Undo"))}: ${e(M.t("MARSHAL.Stale.Clear"))}</button></div>`) });
    } else if (what === "restore" && flags.cleared) {
      for (const k of flags.cleared) { const actor = await fromUuid(k.actorUuid); if (actor) await actor.createEmbeddedDocuments("ActiveEffect", [k.data], { keepId: true }); }
      await message.update({ [`flags.${M.ID}.cleared`]: null, content: message.content.replace(/<div class="mar-btns">.*?<\/div>/s, `<p class="mar-said">${e(M.t("MARSHAL.Done.Undone"))}</p>`) });
    }
  };

  /** 0.23.0: a fight over, nobody in it stays surprised. Active GM only. */
  M.clearSurprise = async (combat) => {
    if (!game.users.activeGM?.isSelf || !M.setting("surprise")) return;
    for (const c of combat?.combatants ?? []) if (c.actor?.statuses?.has?.("surprised")) await c.actor.toggleStatusEffect("surprised", { active: false });
  };
  /** /surprise marks the selected tokens surprised; /surprise off takes it away again. GM only. */
  M.onSurpriseCommand = async (said) => {
    const off = /\boff\b/i.test(said);
    const picked = [...(canvas?.tokens?.controlled ?? [])].filter((t) => t.actor);
    if (!picked.length) return ui.notifications?.info?.(M.t("MARSHAL.Surprise.Select"));
    const rules = M.rulesNow();
    // The fight these tokens are in (not the one the GM happens to be looking at).
    // Started or not: surprise is mostly set while the tracker is still filling.
    const ids = new Set(picked.map((t) => t.id));
    const fight = [...(game.combats ?? [])].find((c) => [...(c.combatants ?? [])].some((x) => ids.has(x.tokenId))) ?? null;
    const fighter = (t) => fight?.combatants?.find?.((c) => c.tokenId === t.id) ?? null;
    const plan = M.surpriseCommand(picked.map((t) => { const c = fighter(t); return { id: t.id, name: t.name, surprised: !!t.actor.statuses?.has?.("surprised"), hero: !!t.actor.hasPlayerOwner, inFight: !!c, rolled: c?.initiative != null }; }), { rules, off, started: !!fight?.started });
    const byId = new Map(picked.map((t) => [t.id, t]));
    for (const id of plan.clear) await byId.get(id).actor.toggleStatusEffect("surprised", { active: false });
    for (const id of plan.mark) await byId.get(id).actor.toggleStatusEffect("surprised", { active: true });
    if (plan.reroll.length) {
      const again = plan.reroll.map((id) => fighter(byId.get(id))?.id).filter(Boolean);
      // Hidden rolls go to the Gamemaster only: messageMode "gm" on Foundry 14, rollMode "gmroll" on Foundry 13.
      const options = { updateTurn: false };
      if (M.setting("autoRollHidden")) { if (globalThis.CONFIG?.ChatMessage?.modes?.gm) options.messageMode = "gm"; else options.messageOptions = { rollMode: CONST.DICE_ROLL_MODES.PRIVATE }; }
      if (again.length) await fight.rollInitiative(again, options);
    }
    if (off) return ui.notifications?.info?.(M.t("MARSHAL.Surprise.Cleared", { count: plan.clear.length }));
    const words = [M.t(plan.mark.length === 1 ? "MARSHAL.Surprise.MarkedOne" : "MARSHAL.Surprise.Marked", { count: plan.mark.length }), M.t(`MARSHAL.Surprise.Means${rules}`)];
    if (plan.reroll.length) words.push(M.t("MARSHAL.Surprise.Rerolled", { count: plan.reroll.length }));
    if (plan.rollAgain.length) words.push(M.t("MARSHAL.Surprise.RollAgain", { names: plan.rollAgain.join(", ") }));
    ui.notifications?.info?.(words.join(" "));
  };

  // ---- opportunity attacks ----
  const lastSpot = new Map();
  const told = new Set();
  M.seedPositions = (combat) => { for (const c of combat?.combatants ?? []) if (c.token) lastSpot.set(c.token.id, M.rectOf(c.token)); };

  /** updateToken, on the active GM: a hero stepping out of a creature's reach. */
  M.onTokenMoved = async (doc, change) => {
    if (!("x" in change || "y" in change)) return;
    const to = M.rectOf({ x: change.x ?? doc.x, y: change.y ?? doc.y, width: doc.width, height: doc.height });
    const from = lastSpot.get(doc.id);
    lastSpot.set(doc.id, to);
    if (!game.users.activeGM?.isSelf || !from || !M.setting("reachNote")) return;
    // 0.18.0: the fight this token is in (it used to be the fight the GM was looking at).
    const combat = M.combatFor({ tokenId: doc.id, sceneId: doc.parent?.id ?? null });
    if (!combat?.started) return;
    if (!doc.actor?.hasPlayerOwner || !combat.combatants.some((c) => c.tokenId === doc.id)) return;
    // Disengaged, when another module marks it: no opportunity attacks this turn.
    if ([...(doc.actor.effects ?? [])].some((f) => /disengag/i.test(f.name ?? "")) || [...(doc.actor.statuses ?? [])].some((s) => /disengag/i.test(s))) return;
    const threats = combat.combatants.filter((c) => c.token && c.tokenId !== doc.id && !c.isDefeated && !c.actor?.hasPlayerOwner && c.token.disposition !== doc.disposition && !c.token.hidden)
      .map((c) => ({ id: c.id, name: c.name, rect: M.rectOf(c.token), reach: M.reachOf(c.actor), ready: !reactionSpent(c.actor) && !OUT_OF_IT.some((s) => c.actor.statuses?.has?.(s)) }));
    const strikers = M.leftReach(from, to, threats, canvas.grid.size, canvas.grid.distance).filter((t) => {
      const key = `${combat.id}:${combat.round}:${combat.turn}:${doc.id}:${t.id}`;
      if (told.has(key)) return false;
      told.add(key);
      return true;
    });
    if (!strikers.length) return;
    const mover = combat.combatants.find((c) => c.tokenId === doc.id);
    if (mover && M.digestOn(combat)) return M.digestNote(combat, mover.id, strikers.map((s) => e(M.t("MARSHAL.Digest.Reach", { name: s.name }))));
    await post(card(M.t("MARSHAL.Reach.Kicker"), M.t("MARSHAL.Reach.Title", { name: doc.name }), [...strikers.map((s) => e(M.t("MARSHAL.Reach.Line", { name: s.name }))), `<span class="mar-d">${e(M.t("MARSHAL.Reach.Unless"))}</span>`]), gmIds());
  };

  /** From the watcher: a trait the roll forgot. */
  M.postTraitNudges = async (snap) => {
    if (!M.setting("traitNote")) return;
    const nudges = M.traitNudges(snap);
    const combat = M.combatFor(M.whereOf(snap));
    if (nudges.length && M.digestOn(combat)) {
      // On the attacker's line: the combatant whose actor rolled, else whoever's turn it is.
      const who = combat.combatants.find((c) => c.actor?.uuid && c.actor.uuid === snap.actor?.uuid) ?? combat.combatant;
      if (who) return M.digestNote(combat, who.id, nudges.map((n) => e(M.t(`MARSHAL.Digest.${n.kind}`, { target: n.target, item: snap.item.name }))));
    }
    for (const n of nudges) {
      await post(card(M.t("MARSHAL.Trait.Kicker"), M.t(`MARSHAL.Trait.${n.kind}.Title`), [e(M.t(`MARSHAL.Trait.${n.kind}.Line`, { actor: snap.actor.name, target: n.target, item: snap.item.name }))]), gmIds());
    }
  };
})();
