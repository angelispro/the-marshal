globalThis.Marshal ??= {};

// Wiring. Every hook hands off to one function elsewhere; nothing is decided here.
(() => {
  const M = globalThis.Marshal;

  /**
   * Whether a player's snapshot may be judged: Foundry's own sender id (never a user named inside the
   * message) must own the actor that acted. The GM's own rolls never come over the wire.
   */
  M.snapFrom = (snap, senderId) => {
    const user = senderId ? game.users.get(senderId) : null;
    if (!user || !snap?.actor?.uuid) return false;
    const actor = globalThis.fromUuidSync?.(snap.actor.uuid, { strict: false });
    const owns = actor?.testUserPermission?.(user, "OWNER");
    return user.isGM || owns === true;
  };

  M.onSocket = (data, senderId) => {
    // 0.18.1: what the snapshot says about the feature, the actor and the targets is read again from the world (M.trustSnap).
    if (data?.type === "snap" && game.users.activeGM?.isSelf && M.snapFrom(data.snap, senderId)) { const snap = M.trustSnap(data.snap); if (snap) M.guard("watch", M.onSnapshot)(snap); }
    // A beat on the map (omen.js): every screen draws it for itself, and only on a token it can see.
    // 0.18.0: only a GM's screen starts a beat (its legendary action or resistance), so a player's client cannot paint the map.
    if (data?.type === "omen" && game.users.get(senderId)?.isGM) M.omenLocal?.(data);
    // Legendary Resistance from a player's roll (legend.js): the question goes to the active GM, the answer back to the asker.
    if (data?.type === "legres" && game.users.activeGM?.isSelf) M.guard("legres", M.onLegresAsk)(data, senderId);
    if (data?.type === "legresAnswer") M.onLegresAnswer(data, senderId);
    // 0.28.0: a spell was cast on another screen; this one draws it for itself (spell-looks.js).
    if (data?.type === "spell" && game.users.get(senderId)) M.guard("spellLooks", M.spellLocal)(data);
    // 0.33.0: a spell cast on a player's screen, for the GM's screen to apply (spell-rules.js).
    if (data?.type === "spellRule") M.guard("spellRules", M.onRuleMessage)(data, senderId);
    M.onEcho?.(data, senderId);
  };

  M.registerHooks = () => {
    Hooks.once("init", () => {
      M.registerSettings();
      // The shared combat kit: one question at a time per screen, and who is being waited on.
      globalThis.CombatKit?.register(M.ID);
    });
    Hooks.once("ready", () => {
      // For other modules: the fights and what the party has seen. Hooks: marshal.fightEnded(record), marshal.observed(lines). legendaryOn() tells Raiders Suite whether Marshal offers legendary actions. motion.demo(name, token, { table }) replays a map beat ("omen", "resist", "wave") for the Gamemaster without changing anything. A record's `moves` lists Downtime techniques used (Raiders Suite).
      const mod = game.modules.get(M.ID);
      if (mod) mod.api = { fights: () => M.setting("fights") ?? [], seen: () => M.seenView(M.seen()).kinds, dryRun: (scope = "scene") => M.dryRun(scope), hostsAfterFight: (combat) => M.hostsAfterFight(combat), legendaryOn: () => M.setting("legend") === true, motion: { demo: (name, token, options) => M.omenDemo(name, token, options), names: [...M.OMEN_NAMES] }, spells: M.spellsApi() };
      game.socket.on(M.SOCKET, M.onSocket);
      M.guard("spellLooks", M.spellsReady)();
      // 0.41.0: orders on an Epic Roll (epic.js).
      M.guard("epic", M.epicReady)();
      if (game.user.isGM && !game.modules.get("midi-qol")?.active) ui.notifications?.warn?.(game.i18n.localize("MARSHAL.NeedsMidi"));
      // After the other modules' ready hooks, so their settings are there to read.
      // 0.18.0: a world new to Marshal gets the quieter start before the welcome card marks it as run.
      setTimeout(async () => {
        try { await M.quietStart(); await M.welcome(); await M.setupAtLogin(); } catch (err) { console.warn("Marshal | login", err); }
        // 0.42.0: a condition mended onto Sneak Attack by a misreading comes off again (mend.js).
        await g("watch", M.sweepMisread)();
        // 0.21.1: classes brought up to the book by themselves, once each.
        try { await M.classAutoRun?.(); } catch (err) { console.warn("Marshal | class check", err); }
      }, 2500);
    });
    // 0.18.1: every step Marshal runs by itself goes through M.guard: a failure is caught, logged, and told to the GM once in plain words.
    const g = M.guard;
    // The last midi-qol hook after effects are applied, on the client that rolled.
    Hooks.on("midi-qol.RollComplete", g("watch", (workflow) => { M.onRollComplete(workflow); }));
    // 0.20.0: a potion drunk is a bonus action, a potion given an action. midi-qol reads both just after this hook.
    Hooks.on("midi-qol.preTargeting", g("potions", (data) => M.onPotionPreTargeting(data)));
    Hooks.on("dnd5e.preUseActivity", (activity) => { g("potions", M.onPotionPreUse)(activity); return true; });
    // 0.42.0: familiar and echo (deliver.js). Before the drawn spells, so those start from the right token.
    M.registerDeliver(g);
    // 0.22.0: Chris's Premades' Eldritch Blast cast cleanly (eldritch.js): its own hook, as it stops the cast to run the beams.
    Hooks.on("dnd5e.preUseActivity", (activity) => { try { return M.onBlastPreUse(activity); } catch (err) { M.failed("eldritch", err); return true; } });
    // 0.25.0: condition rules (conditions.js): a creature that cannot act uses nothing; a charmed one spares its charmer.
    Hooks.on("dnd5e.preUseActivity", (activity) => { try { return M.onConditionPreUse(activity); } catch (err) { M.failed("conditions", err); return true; } });
    Hooks.on("preUpdateToken", (doc, change, options) => { try { return M.onConditionPreMove(doc, change, options); } catch (err) { M.failed("conditions", err); return true; } });
    Hooks.on("updateToken", (doc, change, options) => { g("conditions", M.onConditionMoved)(doc, change, options); g("spellLooks", M.onSpellMoved)(doc, change, options); });
    Hooks.on("preCreateActiveEffect", (effect) => { g("spellLooks", M.onSpellEffectMade)(effect); });
    Hooks.on("createActiveEffect", (effect) => { g("conditions", M.onConditionEffect)(effect); g("spellLooks", M.onSpellEffect)(effect); });
    // 0.28.0: drawn spells (spell-looks.js). The midi-qol hooks can cancel a cast, so neither ever returns anything.
    Hooks.on("createCombatant", (combatant) => { g("spellLooks", M.onSpellJoin)(combatant); });
    Hooks.on("deleteCombat", () => { g("spellLooks", M.onSpellFightOver)(); });
    Hooks.on("midi-qol.targetingComplete", (workflow) => { g("spellLooks", M.onSpellTargeting)(workflow); });
    Hooks.on("midi-qol.preWaitForAttackRoll", (workflow) => { g("spellLooks", M.onSpellRoll)(workflow); });
    Hooks.on("midi-qol.postCleanup", (workflow) => { g("spellLooks", M.onSpellDone)(workflow); });
    Hooks.on("createToken", (doc) => { g("spellLooks", M.onSpellArrival)(doc); });
    Hooks.on("midi-qol.hitsChecked", (workflow) => { g("spellLooks", M.onSpellHit)(workflow); });
    Hooks.on("dnd5e.postUseActivity", (activity, usage, results) => { g("spellLooks", M.onSpellUsed)(activity, usage, results); });
    Hooks.on("AutomatedAnimations-WorkflowStart", (data) => { g("spellLooks", M.onSpellAnimation)(data); });
    Hooks.on("canvasTearDown", () => M.spellsStop());
    Hooks.on("AutomatedAnimations-WorkflowStart", g("conditionLooks", (data) => { M.onConditionAnimation(data); }));
    Hooks.on("AutomatedAnimations-WorkflowStart", g("eldritch", (data) => { M.onBlastAnimation(data); }));
    // 0.45.2: loose tokens keep their own hit points on Foundry 14 (loose.js).
    M.registerLoose(g);
    // 0.33.0: the rules of spells no premade covers (spell-rules.js, spell-rules-list.js).
    M.registerSpellRules(g);
    M.registerAim();
    // 0.36.0: four paladin auras, counted at the roll and shown as clasps on the token's rim (auras.js).
    M.registerAuras(g);
    // 0.41.0: a big spell's saves go to Epic Rolls' banner (epic-saves.js); it only sets the workflow up, midi-qol waits on the saves.
    Hooks.on("midi-qol.preCheckSaves", (workflow) => { g("epic", M.onEpicSaves)(workflow); });
    // A failed save can be turned by Legendary Resistance; midi-qol waits for the answer.
    Hooks.on("midi-qol.postCheckSaves", g("legres", (workflow) => M.onPostCheckSaves(workflow)));
    // midi-qol rolls an NPC's save on the GM's screen; the time is the proof a save is pending (M.legresPending).
    Hooks.on("dnd5e.rollSavingThrow", (rolls, data) => { if (game.user.isGM) M.noteSave(data?.subject); });
    // Each turn boundary: legendary offers in the tracker, and the turn's notes.
    Hooks.on("combatTurnChange", (combat, previous, current) => { g("legend", M.onTurnForLegend)(combat, previous, current); g("turn", M.onTurnForNotes)(combat, previous, current); g("conditions", M.onTurnForConditions)(combat, previous, current); });
    // 0.21.2: a level-up saves only the items it changed, so spells an item casts stay (classes.js).
    Hooks.on("dnd5e.preAdvancementManagerComplete", (manager, updates, toCreate, toUpdate, toDelete) => { g("levelUp", M.onLevelUpComplete)(manager, updates, toCreate, toUpdate, toDelete); return true; });
    Hooks.on("combatStart", (combat) => { g("reach", M.seedPositions)(combat); g("shots", M.countShots)(combat); });
    Hooks.on("renderCombatTracker", (app, html) => {
      try {
        M.dressTracker(app, html);
        const root = typeof html?.querySelector === "function" ? html : html?.[0];
        if (root && game.user.isGM) M.dressDifficulty(app, root);
        if (root) M.dressEpicSwitch(root);
      } catch (err) { console.warn("Marshal | tracker", err); }
    });
    // 0.25.4: the tracker pops out as a fight starts (or on a reload during one) and closes with it.
    Hooks.on("updateCombat", (combat, changes) => { if (M.fightBegan(combat, changes)) g("trackerPop", M.popTracker)(combat); });
    Hooks.on("deleteCombat", (combat) => { g("trackerPop", M.unpopTracker)(combat); });
    Hooks.on("closeCombatTracker", (app) => { g("trackerPop", M.keepTrackerSpot)(app); });
    Hooks.once("ready", () => { if (game.combat?.started) g("trackerPop", M.popTracker)(game.combat); });
    Hooks.on("updateActor", (actor, change) => { if (game.user.isGM && foundry.utils.hasProperty(change ?? {}, "system.resources.legact")) ui.combat?.render(); });
    Hooks.on("updateToken", (doc, change) => { g("reach", M.onTokenMoved)(doc, change); M.omenOnTokenUpdate?.(doc, change); });
    Hooks.on("canvasTearDown", () => { M.omenClear?.(); g("conditionLooks", M.lookStopAll)(); });
    // 0.25.0: condition looks (condition-looks.js): each screen draws from the status changes it sees.
    Hooks.on("canvasReady", g("conditionLooks", () => M.lookSyncAll()));
    for (const h of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) Hooks.on(h, g("conditionLooks", (effect) => M.onLookEffect(effect)));
    Hooks.on("updateActor", g("conditionLooks", (actor, change) => M.onLookActor(actor, change)));
    Hooks.on("createToken", g("conditionLooks", (doc) => M.onLookToken(doc)));
    Hooks.on("deleteToken", g("conditionLooks", (doc) => M.onLookTokenGone(doc)));
    Hooks.on("deleteCombat", (combat) => { g("surprise", M.clearSurprise)(combat); g("fightEnd", M.onFightEnded)(combat); M.forgetTally?.(combat.id); M.forgetDigest?.(combat.id); });
    Hooks.on("rotss-suite.signatureMove", g("fightRecord", (data) => { M.onSignatureMove(data); }));
    Hooks.on("createMeasuredTemplate", g("fightRecord", (doc) => { M.onTemplateCreated(doc); }));
    // Foundry 14 + dnd5e 6 lay spell areas as Regions; createMeasuredTemplate no longer fires for them.
    Hooks.on("createRegion", g("fightRecord", (doc) => { M.onRegionCreated(doc); }));
    Hooks.on("createChatMessage", g("digest", (message) => { M.onDigestCreated(message); }));
    Hooks.on("combatRound", (combat, update) => { if (game.users.activeGM?.isSelf && update?.round) g("wave", M.releaseWaves)(combat, update.round); });
    // Initiative for creatures as they join the tracker.
    Hooks.on("createCombatant", (combatant) => {
      g("initiative", M.onCombatantCreated)(combatant);
      g("hp", M.rollHpOnArrival)(combatant);
      if (combatant.combat?.started) g("shots", M.countShots)(combatant.combat, [combatant]);
    });
    // The trace card is drawn from the message's flags; the setup note's link opens the check.
    Hooks.on("renderChatMessageHTML", (message, html) => {
      // 0.18.0: a card Marshal cannot draw (an old or damaged flag) is left as it is; the chat log never breaks on it.
      try { M.decorateCard(message, html); M.foldDigest(message, html); M.tintCards(html); } catch (err) { console.warn("Marshal | card", err); }
      html.querySelector?.("[data-mar-note]")?.addEventListener("click", (event) => {
        if (!game.user.isGM) return;
        const what = event.currentTarget.dataset.marNote;
        // 0.18.0: one press at a time on a card (M.press), with a plain message if it fails.
        M.press(message.id, () => (what === "sweep" || what === "unsweep" ? M.onSweepButton(message, what) : M.onNoteButton(message, what)));
      });
      // 0.41.0: Apply and Undo on an Epic Roll's card.
      html.querySelector?.("[data-mar-epic]")?.addEventListener("click", (event) => { const what = event.currentTarget.dataset.marEpic; M.press(`${message.id}.epic`, () => M.onEpicButton(message, what)); });
      // 0.25.0: Stand up, for whoever plays the prone creature.
      html.querySelector?.("[data-mar-stand]")?.addEventListener("click", (event) => { const uuid = event.currentTarget.dataset.marStand; M.press(`${message.id}.stand`, () => M.onStandUp(message, uuid)); });
      html.querySelector?.("[data-mar-shots]")?.addEventListener("click", (event) => { const what = event.currentTarget.dataset.marShots; M.press(`${message.id}.shots`, () => M.onShotsButton(message, what)); });
      for (const b of html.querySelectorAll?.("[data-mar-part]") ?? []) b.addEventListener("click", (event) => { const { marPart, marKey } = event.currentTarget.dataset; M.press(`${message.id}.${marPart}`, () => M.onPartPress(message, marPart, marKey)); });
      for (const b of html.querySelectorAll?.("[data-mar-open]") ?? []) b.addEventListener("click", () => ({ setup: M.showSetup, list: M.openMendList, dry: () => M.openDryRun(), dryfight: () => M.openDryRun("fight"), seen: M.openSeen, rehearse: M.openRehearsal, classes: M.openClasses })[b.dataset.marOpen]?.());
    });
    Hooks.on("renderSettingsConfig", (app, html) => { try { M.dressSettings(html); } catch (err) { console.warn("Marshal | settings", err); } });
    // /marshal opens the mend list.
    /** What was typed in chat, as plain text. Foundry 14 hands the line over as HTML ("<p>/items</p>"), Foundry 13 as typed. */
    const plainChat = (text) => {
      const s = String(text ?? "");
      if (!/^\s*<p[\s>]/i.test(s)) return s.trim();
      return s.replace(/<br\b[^>]*>|<\/p>\s*<p\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;|\u00a0/g, " ")
        .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&").trim();
    };
    Hooks.on("chatMessage", (log, text) => {
      const said = plainChat(text);
      // 0.18.1: a player who types /wave is told it is the GM's (it used to vanish without a word).
      if (/^\/wave\b/i.test(said)) { if (game.user.isGM) g("wave", M.onWaveCommand)(said); else ui.notifications?.info?.(game.i18n.localize("MARSHAL.Wave.GMOnly")); return false; }
      // 0.23.0: /surprise marks the selected tokens surprised, /surprise off clears it.
      if (/^\/surprise\b/i.test(said)) { if (game.user.isGM) g("surprise", M.onSurpriseCommand)(said); else ui.notifications?.info?.(game.i18n.localize("MARSHAL.GMOnly")); return false; }
      if (!/^\/marshal\b/i.test(said)) return true;
      if (game.user.isGM) { if (/\brehears/i.test(said)) M.openRehearsal(); else if (/\bclass/i.test(said)) M.openClasses(); else M.openMendList(); }
      else ui.notifications?.info?.(game.i18n.localize("MARSHAL.GMOnly"));
      return false;
    });
    Hooks.on("getSceneControlButtons", (controls) => {
      const group = controls?.tokens;
      if (!group || !game.user.isGM) return;
      group.tools[M.ID] = { name: M.ID, title: "MARSHAL.Mend.Tool", icon: "fa-solid fa-clipboard-list", order: Object.keys(group.tools).length + 1, button: true, visible: true, onChange: () => M.openMendList() };
    });
  };

  M.registerHooks();
})();
