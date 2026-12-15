globalThis.Marshal ??= {};

// Watching. midi-qol fires RollComplete on the client that rolled, after it
// has applied the item's effects. That client takes a plain snapshot of the
// action and hands it to the active GM, who judges it and posts the card.
(() => {
  const M = globalThis.Marshal;

  const midiConfig = () => { try { return game.settings.get("midi-qol", "ConfigSettings") ?? {}; } catch { return {}; } };
  const setOf = (v) => (v instanceof Set ? v : new Set(v ?? []));
  /** The conditions an effect carries: its statuses, plus a status handed over by a DAE change. */
  M.effectStatuses = (effect) => {
    const out = new Set([...(effect?.statuses ?? [])].map((s) => String(s).toLowerCase()));
    for (const c of M.changesOf(effect)) {
      if (/StatusEffect$/i.test(String(c?.key ?? ""))) out.add(String(c.value ?? "").toLowerCase().replace(/^convenient effect:\s*/, "").trim());
    }
    return [...out].filter(Boolean);
  };

  /** The kind of creature an actor is: the world actor behind a token, by id and name. */
  M.kindOf = (actor) => {
    const base = actor?.isToken ? actor.token?.baseActor ?? actor : actor;
    return { kind: base?.id ?? null, kindName: base?.name ?? actor?.name ?? "" };
  };

  /** The item a token's item is a view of: the world actor's own, when there is one. */
  M.kindUuid = (item) => {
    const actor = item?.parent;
    if (!actor?.isToken) return item?.uuid ?? null;
    return actor.token?.baseActor?.items?.get?.(item.id)?.uuid ?? item.uuid;
  };

  /** A plain, sendable picture of one finished workflow; null when there is nothing to judge. */
  M.snapshotOf = (workflow, config = midiConfig()) => {
    const item = workflow?.item;
    const activity = workflow?.activity;
    if (!item || !activity) return null;
    const targets = [...setOf(workflow.targets)];
    if (!targets.length) return null;
    const saveActivity = workflow.saveActivity ?? (activity.type === "save" ? activity : null);
    const hasAttack = !!workflow.attackRoll;
    const hits = setOf(workflow.hitTargets);
    const saves = setOf(workflow.saves);
    const failed = setOf(workflow.failedSaves);
    const savesChecked = !!saveActivity && config.autoCheckSaves !== "none";
    const ran = [activity, saveActivity, workflow.otherActivity].filter(Boolean);
    const linked = new Set(ran.flatMap((a) => (a.effects ?? []).map((e) => e._id)));
    const all = [...(item.system?.activities ?? [])];
    const display = workflow.saveDisplayData ?? [];
    const ability = saveActivity?.save?.ability;
    return {
      // kind: the world actor's copy of the item, so six wolf tokens are one fault, not six.
      item: { name: item.name, uuid: item.uuid, kind: M.kindUuid(item) },
      actor: { name: workflow.token?.name ?? workflow.actor?.name ?? "", uuid: workflow.actor?.uuid ?? null, playerOwned: !!workflow.actor?.hasPlayerOwner, ...M.kindOf(workflow.actor),
        // 0.18.0: the acting token and its scene, so the fault lands on the fight it happened in.
        tokenId: M.tokenDoc(workflow.token)?.id ?? workflow.token?.id ?? null, sceneId: M.tokenDoc(workflow.token)?.parent?.id ?? workflow.token?.scene?.id ?? null },
      text: item.system?.description?.value ?? "",
      suite: M.suiteOf(item),
      activityId: activity.id ?? activity._id,
      saveActivityId: saveActivity ? saveActivity.id ?? saveActivity._id : null,
      hasAttack,
      advantage: !!workflow.advantage,
      damageTotal: Number(workflow.damageTotal) || 0,
      // What the hit points took (0.11.4): a roll can go into a boss's damage pool instead (the Raiders Suite's Mantle of Beetles).
      hpTaken: M.hpTaken(workflow.damageList),
      // midi 14.7 still names these on the workflow (only damage entries renamed them); the rolls' own types if they go.
      damageTypes: [...new Set((workflow.damageDetail ?? workflow.rawDamageDetail ?? (workflow.damageRolls ?? []).map((r) => ({ type: r?.options?.type }))).map((d) => d?.type).filter(Boolean))],
      isSpell: item.type === "spell",
      packTactics: [...(workflow.actor?.items ?? [])].some((i) => /^pack tactics$/i.test(i.name ?? "")),
      attackTotal: hasAttack ? workflow.attackRoll.total ?? null : null,
      dc: workflow.saveDC ?? saveActivity?.save?.dc?.value ?? null,
      ability: ability ? [...ability][0] ?? null : null,
      ranSave: savesChecked,
      savesUnchecked: !!saveActivity && !savesChecked,
      itemHasSave: all.some((a) => a.type === "save"),
      autoEffects: config.autoItemEffects !== "off",
      effects: [...(item.effects ?? [])].filter((e) => e.transfer !== true).map((e) => ({ id: e.id, name: e.name, statuses: M.effectStatuses(e), linked: linked.has(e.id) })),
      targets: targets.map((t) => {
        const actor = t.actor;
        const shown = display.find((d) => d.target === t || d.id === t.id);
        const total = Number(shown?.rollTotal);
        return {
          name: t.name ?? actor?.name ?? "",
          uuid: M.tokenDoc(t)?.uuid ?? null,
          ac: actor?.system?.attributes?.ac?.value ?? null,
          hit: hasAttack ? hits.has(t) : null,
          saved: !savesChecked ? null : failed.has(t) ? false : saves.has(t) ? true : null,
          saveTotal: Number.isFinite(total) ? total : null,
          immune: [...(actor?.system?.traits?.ci?.value ?? [])],
          has: [...(actor?.statuses ?? [])],
          playerOwned: !!actor?.hasPlayerOwner,
          kind: M.kindOf(actor).kind, kindName: M.kindOf(actor).kindName,
          dr: [...(actor?.system?.traits?.dr?.value ?? [])], di: [...(actor?.system?.traits?.di?.value ?? [])], dv: [...(actor?.system?.traits?.dv?.value ?? [])],
          magicResistance: [...(actor?.items ?? [])].some((i) => /^magic resistance$/i.test(i.name ?? "")),
          allyNear: M.allyNear?.(workflow.token, t) ?? false
        };
      })
    };
  };

  /**
   * The hit points a blow took across its targets, from midi's damageList: old HP and old temp HP, less new HP and new temp HP.
   * Healing counts as none, and so does a target the attack missed: midi set to roll damage "always" lists a miss with the
   * hit points it would have taken, and does not apply them. Null when midi gave no list (no damage step ran). Pure.
   */
  M.hpTaken = (list) => {
    const n = (v) => Number(v) || 0;
    const rows = (Array.isArray(list) ? list : []).filter((d) => d && Number.isFinite(Number(d.oldHP)) && Number.isFinite(Number(d.newHP)));
    if (!rows.length) return null;
    return rows.filter((d) => d.wasHit !== false && d.isHit !== false)
      .reduce((sum, d) => sum + Math.max(0, n(d.oldHP) + n(d.oldTempHP) - n(d.newHP) - n(d.newTempHP)), 0);
  };

  /** True when a friend of the attacker, on its feet, stands within 5 feet of the target. */
  M.allyNear = (attacker, target) => {
    const me = M.tokenDoc(attacker); const them = M.tokenDoc(target);
    if (!me || !them || !globalThis.canvas?.grid) return false;
    return them.parent.tokens.some((t) => t.id !== me.id && t.id !== them.id && !t.hidden && t.disposition === me.disposition && t.actor
      && (t.actor.system?.attributes?.hp?.value ?? 1) > 0 && !["incapacitated", "paralyzed", "petrified", "stunned", "unconscious"].some((s) => t.actor.statuses?.has?.(s))
      && M.gapFeet(M.rectOf(t), M.rectOf(them), canvas.grid.size, canvas.grid.distance) <= 5);
  };

  /** midi-qol.RollComplete, on the client that rolled. */
  M.onRollComplete = (workflow) => {
    try {
      if (!M.setting("watch")) return;
      const snap = M.snapshotOf(workflow);
      if (!snap) return;
      if (snap.actor.playerOwned && !M.setting("watchPlayers")) return;
      if (game.users.activeGM?.isSelf) M.onSnapshot(snap);
      else game.socket.emit(M.SOCKET, { type: "snap", snap });
    } catch (err) {
      console.warn("Marshal | could not read that action", err);
    }
  };

  const lookup = (find, uuid) => { try { return uuid ? find?.(String(uuid), { strict: false }) ?? null : null; } catch { return null; } };
  /**
   * The targets as they stand now, read from the world by each target's uuid: effects applied over a socket may land a beat
   * after the roll, and (0.18.1) what a target is, resists or shrugs off is never taken from a player's message. A target
   * the world does not know keeps what it showed for the GM's card, but names no creature, so nothing is filed or told
   * about it. `find` is fromUuidSync.
   */
  M.rereadTargets = (snap, find = globalThis.fromUuidSync) => {
    for (const t of snap?.targets ?? []) {
      const doc = lookup(find, t.uuid);
      const actor = doc?.actor ?? null;
      if (!actor) { Object.assign(t, { kind: null, kindName: "", dr: [], di: [], dv: [], magicResistance: false }); continue; }
      const traits = actor.system?.traits ?? {};
      Object.assign(t, {
        name: doc.name ?? actor.name ?? t.name,
        has: [...(actor.statuses ?? [])],
        immune: [...(traits.ci?.value ?? [])],
        playerOwned: !!actor.hasPlayerOwner,
        ...M.kindOf(actor),
        dr: [...(traits.dr?.value ?? [])], di: [...(traits.di?.value ?? [])], dv: [...(traits.dv?.value ?? [])],
        magicResistance: [...(actor.items ?? [])].some((i) => /^magic resistance$/i.test(i.name ?? ""))
      });
    }
    return snap;
  };
  /**
   * 0.18.1: a snapshot from a player's client, rebuilt from the world. The sender owns the actor (M.snapFrom); who acted, with
   * what feature and its words are read again from the actor and the item, and the item must be that actor's own. The rolls
   * (hit, saved, damage) are the player's own and stay as sent. Null when the feature is not on the actor.
   */
  M.trustSnap = (snap, find = globalThis.fromUuidSync) => {
    const actor = lookup(find, snap?.actor?.uuid);
    const item = lookup(find, snap?.item?.uuid);
    if (!actor || actor.documentName !== "Actor" || !item || item.documentName !== "Item" || item.parent?.uuid !== actor.uuid) return null;
    const all = [...(item.system?.activities ?? [])];
    const ran = [snap.activityId, snap.saveActivityId].filter(Boolean).map((id) => all.find((a) => (a.id ?? a._id) === id)).filter(Boolean);
    const linked = new Set(ran.flatMap((a) => (a.effects ?? []).map((x) => x._id)));
    const sent = new Map((snap.effects ?? []).map((x) => [x?.id, !!x?.linked]));
    const token = snap.actor.tokenId ? globalThis.game?.scenes?.get?.(snap.actor.sceneId)?.tokens?.get?.(snap.actor.tokenId) : null;
    return M.rereadTargets({
      ...snap,
      item: { name: item.name, uuid: item.uuid, kind: M.kindUuid(item) },
      actor: { ...snap.actor, name: (token?.actor?.uuid === actor.uuid ? token.name : null) ?? actor.name ?? "", uuid: actor.uuid, playerOwned: !!actor.hasPlayerOwner, ...M.kindOf(actor) },
      text: item.system?.description?.value ?? "",
      suite: M.suiteOf?.(item) ?? snap.suite,
      isSpell: item.type === "spell",
      packTactics: [...(actor.items ?? [])].some((i) => /^pack tactics$/i.test(i.name ?? "")),
      itemHasSave: all.some((a) => a.type === "save"),
      // An effect counts as linked when one of the activities that ran links it, or the roll's own client saw a third one do so.
      effects: [...(item.effects ?? [])].filter((x) => x.transfer !== true).map((x) => ({ id: x.id, name: x.name, statuses: M.effectStatuses(x), linked: linked.has(x.id) || sent.get(x.id) === true })),
      targets: (Array.isArray(snap.targets) ? snap.targets : []).map((t) => ({ ...t }))
    }, find);
  };

  /** The active GM judges a snapshot and posts one private card per broken promise. */
  M.onSnapshot = async (snap) => {
    if (!game.users.activeGM?.isSelf) return;
    if (!M.rehearsing) M.postTraitNudges?.(snap);
    const promises = M.promisedConditions(snap.text, { hasAttack: snap.hasAttack });
    await new Promise((r) => setTimeout(r, 300));
    M.rereadTargets(snap);
    if (!M.rehearsing) M.noteSeen?.(snap, promises);
    if (!promises.length) { if (!M.rehearsing) M.fightNote?.(snap, 0); return; }
    let list = M.mendList();
    let changed = false;
    let faults = 0;
    // What the Warband delivers itself is left to it: no card, no mend list entry.
    for (const group of M.groupFindings(M.judge(snap, M.suiteLeave(promises, snap.suite)))) {
      const f = group.finding;
      const kind = snap.item.kind ?? snap.item.uuid;
      const key = M.faultKey(kind, f.condition);
      if (M.listQuiet(list, key)) continue;
      if (!f.fault && !M.setting("tellImmune")) continue;
      const promise = promises.find((p) => p.condition === f.condition);
      const activityId = promise?.gate === "save" ? snap.saveActivityId ?? snap.activityId : snap.activityId;
      let seen = 1;
      if (f.fault) {
        faults++;
        const added = M.listAdd(list, { key, actor: snap.actor.name, item: snap.item.name, itemUuid: kind, condition: f.condition, cause: f.cause, activityId, phrase: f.phrase, dc: f.dc, ability: f.ability, repeat: f.repeat, escapeDc: f.escapeDc });
        list = added.list;
        seen = added.entry.count;
        changed = true;
      }
      // Quiet: the fault is on the mend list; the table is not interrupted.
      if (M.setting("quiet")) continue;
      const card = { finding: f, targets: group.targets, actor: snap.actor.name, item: snap.item.name, itemUuid: snap.item.uuid, key, activityId, seen, applied: null, mended: null, quiet: false, note: "" };
      // In a fight, the same fault again bumps the card already posted for it (never during the rehearsal, whose checks want fresh cards).
      const combat = M.combatFor(M.whereOf(snap));
      if (combat?.started && !M.rehearsing) await M.tallyPost(combat, { ...card, combatId: combat.id, round: combat.round, tallyKey: M.tallyKey(kind, f.condition, f.cause) });
      else await M.postCard(card);
    }
    if (changed) await M.saveMendList(list);
    if (!M.rehearsing) M.fightNote?.(snap, faults);
  };

  M.postCard = (card) => ChatMessage.create({
    content: `<p>${M.escape(M.t("MARSHAL.Card.Kicker", { actor: card.actor, item: card.item, targets: M.namesOf(card.targets) }))}</p>`,
    whisper: game.users.filter((u) => u.isGM).map((u) => u.id),
    speaker: { alias: M.t("MARSHAL.Title") },
    flags: { [M.ID]: { card, ...(M.rehearsing ? { rehearsal: true } : {}) } }
  });

  // ---- The tally: one card a fault a fight ----
  // combat id -> tally key -> message id. Rebuilt from the cards' own flags when missing (after a reload).
  const tallies = new Map();
  let tallyChain = Promise.resolve();
  /** The card already posted for this fault in this fight, if it is still in chat. */
  M.tallyMessage = (combatId, key) => {
    let byKey = tallies.get(combatId);
    if (!byKey) {
      byKey = new Map();
      tallies.set(combatId, byKey);
      // Oldest first, so the first card of the fight wins.
      for (const m of game.messages ?? []) {
        const c = m.flags?.[M.ID]?.card;
        if (c?.combatId === combatId && c.tallyKey && !byKey.has(c.tallyKey)) byKey.set(c.tallyKey, m.id);
      }
    }
    const id = byKey.get(key);
    const message = id ? game.messages.get(id) : null;
    if (id && !message) byKey.delete(key);
    return { byKey, message };
  };
  /** Post the card, or add the repeat to the one already posted. One at a time, so two quick repeats never post twice or lose one. Active GM only. */
  M.tallyPost = (combat, card) => {
    const run = tallyChain.then(async () => {
      const { byKey, message } = M.tallyMessage(combat.id, card.tallyKey);
      const posted = message?.flags?.[M.ID]?.card;
      if (posted) return message.update({ [`flags.${M.ID}.card`]: M.tallyAdd(posted, { name: card.actor, round: combat.round, targets: card.targets, seen: card.seen }) });
      const made = await M.postCard(card);
      if (made?.id) byKey.set(card.tallyKey, made.id);
      return made;
    });
    tallyChain = run.catch(() => {});
    return run;
  };
  M.forgetTally = (combatId) => tallies.delete(combatId);

  /** Every Marshal card takes its palette from the surface it is on: light text means a dark chat (a skin). */
  M.tintCards = (html) => {
    const cards = html.querySelectorAll?.(".mar-card") ?? [];
    if (!cards.length) return;
    requestAnimationFrame(() => {
      for (const el of cards) {
        const rgb = (getComputedStyle(el.parentElement ?? el).color.match(/[\d.]+/g) ?? []).map(Number);
        el.classList.toggle("mar-on-dark", rgb.length >= 3 && M.isLight(rgb));
      }
    });
  };

  /** Draw the card from the message's flags, and answer its buttons. */
  M.decorateCard = (message, html) => {
    const card = message?.flags?.[M.ID]?.card;
    if (!card || !game.user.isGM) return;
    const slot = html.querySelector?.(".message-content");
    if (!slot) return;
    slot.innerHTML = M.cardHtml(card);

    slot.addEventListener("click", (event) => {
      const button = event.target.closest?.("[data-mar]");
      if (!button) return;
      event.preventDefault();
      M.press(message.id, () => M.onCardButton(message, button.dataset.mar));
    });
  };

  const saveCard = (message, card) => message.update({ [`flags.${M.ID}.card`]: card });

  M.onCardButton = async (message, what) => {
    const card = foundry.utils.deepClone(message.flags[M.ID].card);
    const f = card.finding;
    const words = { item: card.item, target: f.target.name, targets: M.namesOf(card.targets), condition: M.conditionName(f.condition) };
    if (what === "list") return M.openMendList();
    if (what === "apply") {
      const done = await M.applyNow(card);
      card.applied = done.length ? done : null;
      card.note = done.length ? "" : done.already ? M.t("MARSHAL.Done.Already", { ...words, condition: words.condition.toLowerCase() }) : M.t("MARSHAL.Done.Gone");
    } else if (what === "undoApply") {
      await M.undoApply(card.applied);
      card.applied = null;
      card.note = M.t("MARSHAL.Done.Undone");
    } else if (what === "mend") {
      const done = await M.mendItem({ itemUuid: card.itemUuid, activityId: card.activityId, condition: f.condition, cause: f.cause, phrase: f.phrase, dc: f.dc, ability: f.ability, repeat: f.repeat, escapeDc: f.escapeDc });
      if (done) {
        card.mended = done;
        card.note = M.t(done.some((d) => !d.linkedOnly) ? "MARSHAL.Done.Mended" : "MARSHAL.Done.MendedLinked", { ...words, condition: words.condition.toLowerCase() });
        await M.saveMendList(M.listMark(M.mendList(), (card.key ?? M.faultKey(card.itemUuid, f.condition)), "mended"));
      } else card.note = M.t("MARSHAL.Done.CannotMend", words);
    } else if (what === "undoMend") {
      const { kept = 0 } = (await M.undoMend(card.mended)) ?? {};
      card.mended = null;
      card.note = kept ? M.t("MARSHAL.Dry.UndoKept", { count: kept }) : M.t("MARSHAL.Done.Undone");
      await M.saveMendList(M.listMark(M.mendList(), (card.key ?? M.faultKey(card.itemUuid, f.condition)), null));
    } else if (what === "quiet") {
      card.quiet = true;
      card.note = M.t("MARSHAL.Done.Quiet", { ...words, condition: words.condition.toLowerCase() });
      await M.saveMendList(M.listMark(M.mendList(), (card.key ?? M.faultKey(card.itemUuid, f.condition)), "quiet"));
    } else return;
    await saveCard(message, card);
  };
})();
