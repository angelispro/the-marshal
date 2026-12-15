globalThis.Marshal ??= {};

// The rehearsal: Marshal checks itself in the world it is running in. It
// makes two throwaway creatures, feeds its own watcher the actions a real
// fight would, presses its own buttons, and reports each check. Everything it
// makes it removes, and the mend list and settings are put back as they were.
// No dice are rolled through midi-qol, so no other module's dialog can stall it.
(() => {
  const M = globalThis.Marshal;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const TEXT = {
    bite: "<p>Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 5 piercing damage. The target must succeed on a DC 12 Strength saving throw or be knocked prone.</p>",
    sting: "<p>Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 3 piercing damage, and the target must succeed on a DC 12 Constitution saving throw or be poisoned for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.</p>",
    web: "<p>Ranged Weapon Attack: +5 to hit, range 30 ft., one target. Hit: The target must succeed on a DC 12 Dexterity saving throw or be restrained.</p>"
  };
  const act = (id, type, more = {}) => ({ [id]: { _id: id, type, ...more } });
  const ID = { atk: "marshalattack001", save: "marshalsave00001", fx: "marshaleffect001", leg: "marshallegend001" };

  /**
   * Remove the rehearsal's tokens from the scene it made them on, not the scene in view:
   * the GM may have moved to another scene during the run. @returns {Promise<string[]>} the ids removed
   */
  M.strikeTokens = async (scene, ids) => {
    if (!scene || (scene.id && globalThis.game?.scenes?.get && !game.scenes.get(scene.id))) return [];
    const left = (ids ?? []).filter((id) => scene.tokens?.get(id));
    if (left.length) await scene.deleteEmbeddedDocuments("Token", left);
    return left;
  };

  /** The pieces of a check list, so a failed step says what it expected. */
  const outcome = (name, ok, note = "") => ({ name, ok: !!ok, note: ok ? "" : note });

  /**
   * Run every check. @returns {{name, ok, note, skipped?}[]}
   */
  M.rehearse = async () => {
    const results = [];
    const pass = (name, ok, note) => results.push(outcome(name, ok, note));
    const skip = (name, note) => results.push({ name, ok: true, skipped: true, note });
    const step = async (name, fn) => { try { const r = await fn(); if (r !== undefined) pass(name, r === true, typeof r === "string" ? r : "it did not"); } catch (err) { pass(name, false, String(err?.message ?? err).slice(0, 160)); } };
    if (!game.user.isGM || !game.users.activeGM?.isSelf) return [outcome(M.t("MARSHAL.Rehearse.NeedGM"), false, "")];
    const scene = canvas.scene;
    if (!scene) return [outcome(M.t("MARSHAL.Rehearse.NeedScene"), false, "")];

    const keep = {};
    for (const k of ["mendList", "seen", "quiet", "watch", "tellImmune", "fights"]) keep[k] = foundry.utils.deepClone(M.setting(k));
    const made = { actors: [], tokens: [], folder: null, combat: null };
    const had = new Set(game.messages.map((m) => m.id));
    const cfg = { autoCheckSaves: "all", autoItemEffects: "applyRemove" };
    M.rehearsing = true;
    try {
      await game.settings.set(M.ID, "quiet", false); await game.settings.set(M.ID, "watch", true); await game.settings.set(M.ID, "tellImmune", true);
      await game.settings.set(M.ID, "mendList", []);

      // ---- the cast ----
      made.folder = await Folder.create({ name: M.t("MARSHAL.Rehearse.Folder"), type: "Actor" });
      const feat = (name, text, activities, effects = []) => ({ name, type: "feat", system: { description: { value: text }, activities }, effects });
      const wolf = await Actor.create({
        name: M.t("MARSHAL.Rehearse.Wolf"), type: "npc", folder: made.folder.id,
        system: { resources: { legact: { max: 3, spent: 1 } } },
        items: [
          feat("Rehearsal Bite", TEXT.bite, { ...act(ID.atk, "attack"), ...act(ID.save, "save", { save: { ability: ["str"], dc: { calculation: "", formula: "12" } } }) }),
          feat("Rehearsal Sting", TEXT.sting, act(ID.atk, "attack")),
          feat("Rehearsal Web", TEXT.web, { ...act(ID.atk, "attack"), ...act(ID.save, "save", { save: { ability: ["dex"], dc: { calculation: "", formula: "12" } } }) }, [{ _id: ID.fx, name: "Restrained", img: "icons/svg/net.svg", statuses: ["restrained"], transfer: false }]),
          feat("Rehearsal Tail", "<p>The wolf makes one tail attack.</p>", act(ID.leg, "utility", { activation: { type: "legendary", value: 1 } }))
        ]
      });
      const dummy = await Actor.create({ name: M.t("MARSHAL.Rehearse.Dummy"), type: "npc", folder: made.folder.id });
      made.actors.push(wolf, dummy);
      const at = { x: scene.dimensions?.sceneX ?? 0, y: scene.dimensions?.sceneY ?? 0 };
      const size = canvas.grid.size;
      const docs = await scene.createEmbeddedDocuments("Token", [
        { ...(await wolf.getTokenDocument({ x: at.x, y: at.y })).toObject(), hidden: true, actorLink: true },
        { ...(await dummy.getTokenDocument({ x: at.x + size, y: at.y })).toObject(), hidden: true, actorLink: true }
      ]);
      made.tokens = docs.map((d) => d.id);
      await wait(600);
      const wolfTok = canvas.tokens.get(docs[0].id); const dummyTok = canvas.tokens.get(docs[1].id);
      if (!wolfTok || !dummyTok) throw new Error("the rehearsal tokens did not reach the map");
      const item = (name) => wolf.items.getName(name);
      const flow = (it, { save = true, failed = true } = {}) => ({
        item: it, activity: it.system.activities.get(ID.atk), saveActivity: save ? it.system.activities.get(ID.save) : undefined, actor: wolf, token: wolfTok,
        targets: new Set([dummyTok]), hitTargets: new Set([dummyTok]), saves: new Set(failed ? [] : [dummyTok]), failedSaves: new Set(failed ? [dummyTok] : []),
        attackRoll: { total: 17 }, saveDC: 12, saveDisplayData: [{ target: dummyTok, rollTotal: "8" }], damageTotal: 5, damageDetail: [{ type: "piercing" }]
      });
      /** Feed one action through the watcher and return the card it posted, if any. */
      const play = async (it, opts) => {
        const before = new Set(game.messages.map((m) => m.id));
        await M.onSnapshot(M.snapshotOf(flow(it, opts), cfg));
        return game.messages.find((m) => !before.has(m.id) && m.flags?.[M.ID]?.card) ?? null;
      };
      const causeOf = (m) => m?.flags?.[M.ID]?.card?.finding?.cause ?? "no card";
      const clearStatus = async (id) => { for (const f of dummy.effects.filter((f) => f.statuses.has(id))) { try { await f.delete(); } catch { /* another module removed it first */ } } await wait(250); };

      // ---- reading ----
      await step(M.t("MARSHAL.Rehearse.Reads"), () => {
        const p = M.promisedConditions(TEXT.sting, { hasAttack: true })[0];
        return p?.condition === "poisoned" && p.gate === "save" && p.dc === 12 && p.ability === "con" && p.repeat === "end" ? true : `read ${JSON.stringify(p)}`;
      });

      // ---- a condition with no effect behind it ----
      let card = null;
      await step(M.t("MARSHAL.Rehearse.CardNoEffect"), async () => { card = await play(item("Rehearsal Bite")); const f = card?.flags[M.ID].card.finding; return f?.cause === "no-effect" && f.brokeAt === 3 && f.of === 4 ? true : `got ${causeOf(card)}`; });
      if (card) {
        await step(M.t("MARSHAL.Rehearse.Apply"), async () => { await M.onCardButton(card, "apply"); await wait(400); return dummy.statuses.has("prone") ? true : "the dummy is not prone"; });
        await step(M.t("MARSHAL.Rehearse.ApplyUndo"), async () => { await M.onCardButton(game.messages.get(card.id), "undoApply"); await wait(400); return !dummy.statuses.has("prone") ? true : "the dummy is still prone"; });
        await step(M.t("MARSHAL.Rehearse.Mend"), async () => {
          await M.onCardButton(game.messages.get(card.id), "mend"); await wait(300);
          const it = item("Rehearsal Bite"); const fx = it.effects.find((f) => f.statuses.has("prone"));
          return fx && it.system.activities.get(ID.save).effects.some((x) => x._id === fx.id) ? true : "no linked Prone effect on the item";
        });
        await step(M.t("MARSHAL.Rehearse.MendUndo"), async () => { await M.onCardButton(game.messages.get(card.id), "undoMend"); await wait(300); return item("Rehearsal Bite").effects.size === 0 ? true : "the effect is still on the item"; });
      }

      // ---- a save the item lacks, with a repeat save in the text ----
      let sting = null;
      await step(M.t("MARSHAL.Rehearse.CardNoSave"), async () => { sting = await play(item("Rehearsal Sting"), { save: false }); const f = sting?.flags[M.ID].card.finding; return f?.cause === "no-save" && f.fixes.includes("mend") ? true : `got ${causeOf(sting)}`; });
      if (sting) {
        await step(M.t("MARSHAL.Rehearse.MendSave"), async () => {
          await M.onCardButton(sting, "mend"); await wait(400);
          const it = item("Rehearsal Sting"); const sv = [...it.system.activities].find((a) => a.type === "save"); const fx = it.effects.find((f) => f.statuses.has("poisoned"));
          if (!sv) return "no save was added";
          if (!M.changesOf(fx).some((c) => c.key === "flags.midi-qol.OverTime" && /turn=end/.test(c.value))) return "the effect has no repeat save";
          return Number(fx.duration?.seconds) === 60 ? true : "the effect has no one-minute duration";
        });
        await step(M.t("MARSHAL.Rehearse.MendSaveUndo"), async () => { await M.onCardButton(game.messages.get(sting.id), "undoMend"); await wait(400); const it = item("Rehearsal Sting"); return [...it.system.activities].length === 1 && it.effects.size === 0 ? true : "the save or the effect is still there"; });
      }

      // ---- an effect the action does not offer ----
      await step(M.t("MARSHAL.Rehearse.CardUnlinked"), async () => { const c = await play(item("Rehearsal Web")); return causeOf(c) === "not-linked" ? true : `got ${causeOf(c)}`; });

      // ---- an immune target, and a condition that landed ----
      await step(M.t("MARSHAL.Rehearse.CardImmune"), async () => {
        await dummy.update({ "system.traits.ci.value": ["prone"] });
        const c = await play(item("Rehearsal Bite"));
        await dummy.update({ "system.traits.ci.value": [] });
        return causeOf(c) === "immune" ? true : `got ${causeOf(c)}`;
      });
      await step(M.t("MARSHAL.Rehearse.Landed"), async () => {
        await dummy.toggleStatusEffect("prone", { active: true }); await wait(300);
        const c = await play(item("Rehearsal Bite"));
        await clearStatus("prone"); if (dummy.statuses.has("prone")) await dummy.toggleStatusEffect("prone", { active: false });
        return c ? `a card was posted (${causeOf(c)})` : true;
      });
      await step(M.t("MARSHAL.Rehearse.MadeSave"), async () => { const c = await play(item("Rehearsal Bite"), { failed: false }); return c ? `a card was posted (${causeOf(c)})` : true; });

      // ---- quiet ----
      await step(M.t("MARSHAL.Rehearse.Quiet"), async () => {
        await game.settings.set(M.ID, "mendList", []); await game.settings.set(M.ID, "quiet", true);
        const c = await play(item("Rehearsal Bite"));
        await game.settings.set(M.ID, "quiet", false);
        return !c && M.mendList().length === 1 ? true : c ? "a card was posted" : "nothing was filed";
      });

      // ---- the dry run ----
      await step(M.t("MARSHAL.Rehearse.Dry"), () => {
        const rows = [wolf].flatMap((a) => [...a.items].flatMap((it) => M.dryItem({ text: it.system.description.value, activities: [...it.system.activities].map((x) => ({ id: x.id, type: x.type, effects: (x.effects ?? []).map((e) => e._id) })), effects: [...it.effects].map((f) => ({ id: f.id, statuses: M.effectStatuses(f), transfer: f.transfer })), uses: {}, damageOpen: true })));
        const causes = rows.map((r) => r.cause).sort().join(",");
        return causes === "no-effect,no-save,not-linked" ? true : `found ${causes || "nothing"}`;
      });

      // ---- a player's roll: the same snapshot, sent the way a player's client sends it ----
      const players = game.users.filter((u) => u.active && !u.isGM);
      if (!players.length) skip(M.t("MARSHAL.Rehearse.Player"), M.t("MARSHAL.Rehearse.NoPlayer"));
      else await step(M.t("MARSHAL.Rehearse.Player"), async () => {
        const id = M.uid();
        const heard = new Promise((resolve) => { M.echoes[id] = resolve; setTimeout(() => resolve(null), 6000); });
        game.socket.emit(M.SOCKET, { type: "echo", id });
        const who = await heard;
        delete M.echoes[id];
        return who ? true : "no player's screen answered within 6 seconds";
      });

      // ---- the tracker ----
      if (game.combat) skip(M.t("MARSHAL.Rehearse.Tracker"), M.t("MARSHAL.Rehearse.FightOn"));
      else {
        await step(M.t("MARSHAL.Rehearse.Initiative"), async () => {
          if (!M.setting("autoRoll")) return undefined;
          made.combat = await Combat.create({ scene: scene.id });
          await made.combat.createEmbeddedDocuments("Combatant", [{ tokenId: wolfTok.id, sceneId: scene.id, actorId: wolf.id, hidden: true }]);
          await wait(1500);
          return made.combat.combatants.contents[0]?.initiative != null ? true : "no initiative was rolled";
        });
        if (made.combat) await step(M.t("MARSHAL.Rehearse.Tracker"), async () => {
          const acts = M.legendActions(wolf);
          const { max, left } = M.legendOf(wolf);
          return acts.length === 1 && max === 3 && left === 2 ? true : `read ${acts.length} actions, ${left} of ${max}`;
        });
      }

      // ---- the setup check ----
      await step(M.t("MARSHAL.Rehearse.Setup"), () => (Array.isArray(M.setupFindings(M.setupFacts())) ? true : "it did not answer"));
    } catch (err) {
      pass(M.t("MARSHAL.Rehearse.Ran"), false, String(err?.message ?? err).slice(0, 200));
    } finally {
      // ---- strike the set ----
      try {
        if (made.combat && game.combats.get(made.combat.id)) await made.combat.delete();
        // Its own cards, and whatever other modules said in chat about the rehearsal's creatures.
        const cast = new Set(made.actors.map((a) => a.id));
        const named = made.actors.map((a) => a.name).filter(Boolean);
        const names = (m) => { const text = `${m.content ?? ""} ${m.flavor ?? ""} ${m.speaker?.alias ?? ""}`; return named.some((n) => text.includes(n)); };
        const cards = game.messages.filter((m) => !had.has(m.id) && (m.flags?.[M.ID]?.rehearsal || (made.combat && m.flags?.[M.ID]?.digest?.combatId === made.combat.id) || cast.has(m.speaker?.actor) || names(m))).map((m) => m.id);
        if (cards.length) await ChatMessage.deleteDocuments(cards);
        await M.strikeTokens(scene, made.tokens);
        for (const a of made.actors) if (game.actors.get(a.id)) await a.delete();
        if (made.folder && game.folders.get(made.folder.id)) await made.folder.delete();
        for (const [k, v] of Object.entries(keep)) await game.settings.set(M.ID, k, v);
      } catch (err) {
        pass(M.t("MARSHAL.Rehearse.Cleanup"), false, String(err?.message ?? err).slice(0, 200));
      }
      M.rehearsing = false;
    }
    return results;
  };

  /** Echoes awaited by a rehearsal: id -> resolve. A player's client answers an "echo" so the GM knows the wire works. */
  M.echoes = {};
  M.onEcho = (data, senderId) => {
    // Only a GM's rehearsal asks; the answer names its sender by Foundry's own sender id.
    if (data?.type === "echo" && !game.user.isGM && game.users.get(senderId)?.isGM) game.socket.emit(M.SOCKET, { type: "echoed", id: data.id });
    if (data?.type === "echoed" && M.echoes[data.id] && senderId) M.echoes[data.id](senderId);
  };

  M.rehearsalView = (results) => {
    const failed = results.filter((r) => !r.ok).length;
    const skipped = results.filter((r) => r.skipped).length;
    return {
      ran: results.length > 0, results: results.map((r) => ({ ...r, mark: r.skipped ? "-" : r.ok ? "&#10003;" : "&#10005;", state: r.skipped ? "skip" : r.ok ? "ok" : "bad" })),
      summary: !results.length ? "" : failed ? M.t(failed === 1 ? "MARSHAL.Rehearse.FailedOne" : "MARSHAL.Rehearse.Failed", { count: failed }) : M.t("MARSHAL.Rehearse.Passed", { count: results.length - skipped }),
      failed
    };
  };

  const api = globalThis.foundry?.applications?.api;
  if (!api?.ApplicationV2) return;
  const { ApplicationV2, HandlebarsApplicationMixin } = api;

  class RehearsalWindow extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "the-marshal-rehearsal", tag: "div", classes: ["the-marshal", "mar-window"],
      window: { title: "MARSHAL.Rehearse.Title", icon: "fa-solid fa-masks-theater", resizable: true },
      position: { width: 480, height: "auto" },
      actions: { run: RehearsalWindow.#onRun }
    };
    static PARTS = { body: { template: "modules/the-marshal/templates/rehearsal.hbs", scrollable: [""] } };
    results = [];
    running = false;
    async _prepareContext() { return { ...M.rehearsalView(this.results), running: this.running }; }
    static async #onRun() {
      if (this.running) return;
      this.running = true; this.results = [];
      // 0.18.0: a rehearsal that throws says so and frees the button (it used to stay on "running" until a reload).
      try {
        await this.render();
        this.results = await M.rehearse();
      } catch (err) {
        console.warn("Marshal | rehearsal", err);
        ui.notifications?.warn?.(M.t("MARSHAL.Rehearse.Stopped"));
      } finally { this.running = false; this.render(); }
    }
  }
  M.RehearsalWindow = RehearsalWindow;
  M.openRehearsal = () => { M.rehearsalWindow ??= new RehearsalWindow(); M.rehearsalWindow.render({ force: true }); return M.rehearsalWindow; };
})();
