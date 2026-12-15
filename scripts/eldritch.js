globalThis.Marshal ??= {};

// 0.22.0: Eldritch Blast, cast cleanly (moved here from Raiders Suite 1.91.0, as it is the same in every world).
// Chris's Premades builds the spell as a cast ("Use") that fires its hidden beam attack once per beam. Automated Animations
// drew the cast and every beam again on top of CPR's own beam, each with a sound, so one beam was three draws and two
// sounds, and more again for each target. Marshal takes the cast over on the caster's screen: one question at most (one
// target, several beams: all together or each on its own), several targets get one beam each in targeting order, each
// beam is rolled through midi-qol once (CPR still draws it and adds Agonizing and Repelling Blast), Automated Animations
// stays off it, and the cast plays one sound.
(() => {
  const M = globalThis.Marshal;
  const CPR = "chris-premades";

  // ---- Pure ----

  /** CPR's Eldritch Blast on a sheet: { castId, beamId } (activity ids), or null for any other item. Pure. */
  M.blastParts = (item) => {
    const f = item?.flags?.[CPR];
    if (f?.info?.identifier !== "eldritchBlast") return null;
    const ids = f.activityIdentifiers ?? {};
    const acts = [...(item.system?.activities ?? [])];
    const beam = acts.find((a) => a.id === ids.eldritchBlastBeam) ?? acts.find((a) => a.type === "attack");
    const cast = acts.find((a) => a.id === ids.eldritchBlast) ?? acts.find((a) => a !== beam && a.type === "utility");
    return beam && cast ? { castId: cast.id, beamId: beam.id } : null;
  };

  /** Beams at a caster level (CPR's count): 1, then 2 at 5th, 3 at 11th, 4 at 17th. Pure. */
  M.beamCount = (level) => 1 + Math.floor((Math.max(0, Number(level) || 0) + 1) / 6);

  /** The level that counts the beams: a character's level, a creature's spellcasting level, else its challenge rating. Pure. */
  M.casterLevel = (actor) => {
    const s = actor?.system ?? {};
    if (actor?.type === "character") return Number(s.details?.level) || 0;
    return Number(s.attributes?.spell?.level) || Number(s.details?.spellLevel) || Math.floor(Number(s.details?.cr) || 0);
  };

  /**
   * Where the beams go. `targets` in the order they were targeted, `together` the answer to the one question. Pure.
   *   one target:      all beams at it, rolled together (one roll for all) or one roll each
   *   several targets: one beam per target in order, round again while beams are left; never asked, never together
   * Returns [{ target, beams, together }] with no empty rows.
   */
  M.planBeams = (beams, targets, together = false) => {
    const n = Math.max(1, Math.trunc(Number(beams) || 1));
    const list = [...(targets ?? [])];
    if (!list.length) return [];
    if (list.length === 1) return [{ target: list[0], beams: n, together: !!together && n > 1 }];
    const rows = list.map((target) => ({ target, beams: 0, together: false }));
    for (let i = 0; i < n; i++) rows[i % rows.length].beams++;
    return rows.filter((r) => r.beams > 0);
  };

  /** Whether to put the one question: only one target and more than one beam. Pure. */
  M.blastAsks = (beams, targetCount) => targetCount === 1 && beams > 1;

  /** The rolls a plan makes: one per beam, or one per row rolled together. Pure. */
  M.blastRolls = (plan) => plan.reduce((sum, r) => sum + (r.together ? 1 : r.beams), 0);

  /**
   * "All together": the extra damage the other beams carry in the one roll, beyond the 1d10 each (the dice go in the part's
   * number). Agonizing Blast, which CPR adds once per roll, is added again for every other beam. Pure.
   *   legacy: true when the caster has CPR's 2014 Agonizing Blast (adds the Charisma modifier)
   *   modern: CPR's 2024 Agonizing Blast formula when it is set to Eldritch Blast, else null
   */
  M.togetherBonus = (beams, { legacy = false, modern = null } = {}) => {
    const extra = Math.max(0, Math.trunc(Number(beams) || 1) - 1);
    if (!extra) return "";
    if (legacy) return `${extra} * @abilities.cha.mod`;
    if (modern) return `${extra} * (${modern})`;
    return "";
  };

  /**
   * The one sound a cast plays: CPR's own Eldritch Blast sound when one is set (CPR would play it on every beam, so Marshal
   * takes it off the beams), else the sound on Automated Animations' "Eldritch Blast" match, else none. Pure.
   */
  M.castSound = ({ cprSound = null, autorec = [] } = {}) => {
    if (typeof cprSound === "string" && cprSound.trim()) return { file: cprSound.trim(), volume: 0.75, fromCpr: true };
    for (const e of autorec ?? []) {
      if (!/^\s*eldritch blast\s*$/i.test(String(e?.label ?? ""))) continue;
      const s = e?.primary?.sound ?? e?.sound;
      if (s?.enable && s.file) return { file: String(s.file), volume: Number(s.volume) || 0.75, fromCpr: false };
    }
    return null;
  };

  /** The line on the cast card: "Sea Hag: 3 beams, one roll for all" or "Sea Hag 1, Kraken spawn 1". Pure. */
  M.planLine = (plan, nameOf = (t) => t?.name ?? "?") => {
    if (plan.length === 1) {
      const r = plan[0];
      if (r.beams === 1) return M.t("MARSHAL.Eldritch.LineOne", { name: nameOf(r.target) });
      return M.t(r.together ? "MARSHAL.Eldritch.LineTogether" : "MARSHAL.Eldritch.LineEach", { name: nameOf(r.target), count: r.beams });
    }
    return plan.map((r) => `${nameOf(r.target)} ${r.beams}`).join(", ");
  };

  // ---- In Foundry ----

  const cprSetting = (k) => { try { return game.settings.get(CPR, k); } catch { return undefined; } };
  /** Raiders Suite 1.91.0 did this itself; while its switch is there and on, Marshal leaves the spell to it. */
  const suiteHasIt = () => { try { return game.settings.settings.has("rotss-suite.eldritchBlast") && game.settings.get("rotss-suite", "eldritchBlast") !== false; } catch { return false; } };
  M.blastOn = () => M.setting("eldritch") !== false && !!globalThis.MidiQOL && !suiteHasIt();

  /** Whether CPR draws the beam itself (its own check: animations on, Sequencer there, the spell's Play Animation on). */
  M.cprDraws = (item) => {
    if (cprSetting("enableAnimations") === false || !game.modules.get("sequencer")?.active) return false;
    return item?.flags?.[CPR]?.config?.playAnimation !== false;
  };

  /** Automated Animations' world matches, for the sound on its "Eldritch Blast" match. */
  const autorec = () => { try { return [...(game.settings.get("autoanimations", "aaAutorec-range") ?? [])]; } catch { return []; } };

  const playSound = (snd) => {
    if (!snd?.file || !globalThis.Sequence) return;
    try { new Sequence({ moduleName: M.ID, softFail: true }).sound().file(snd.file).volume(snd.volume ?? 0.75).play(); } catch (err) { console.warn("Marshal | eldritch sound", err); }
  };

  /** A copy of the spell for this cast only (never saved): the beams' dice and extra damage, or CPR's sound taken off. */
  M.blastCopy = (item, beamId, { beams = 1, bonus = "", silent = false } = {}) => {
    const data = item.toObject();
    const beam = data.system?.activities?.[beamId];
    const part = beam?.damage?.parts?.[0];
    if (beams > 1 && part) {
      part.number = (Number(part.number) || 1) * beams;
      if (part.custom?.enabled && part.custom.formula) part.custom.formula = `(${part.custom.formula}) * ${beams}`;
      if (bonus) part.bonus = part.bonus ? `${part.bonus} + ${bonus}` : bonus;
    }
    if (silent) foundry.utils.setProperty(data, `flags.${CPR}.config.sound`, "");
    foundry.utils.setProperty(data, `flags.${M.ID}.blastCopy`, true);
    const copy = new CONFIG.Item.documentClass(data, { parent: item.actor });
    copy.prepareData?.();
    copy.prepareFinalAttributes?.();
    return copy;
  };

  /** Agonizing Blast for the beams rolled together: CPR's 2014 one, or its 2024 one set to this spell. */
  const agonizingOf = (actor, item) => {
    const ag = actor.items.find((i) => i.flags?.[CPR]?.info?.identifier === "agonizingBlast");
    if (!ag) return {};
    if (ag.flags[CPR].info.rules !== "modern") return { legacy: true };
    const spells = ag.flags[CPR]?.agonizingBlast?.spells ?? [];
    if (!spells.includes(item.name)) return {};
    return { modern: String(ag.flags[CPR]?.config?.formula ?? "@abilities.cha.mod") };
  };

  const rollBeam = (activity, target) => {
    let autoRollDamage = globalThis.MidiQOL.configSettings?.()?.autoRollDamage;
    if (!["always", "onHit"].includes(autoRollDamage)) autoRollDamage = "onHit";
    return globalThis.MidiQOL.completeActivityUse(activity, {
      consumeUsage: false, consume: { resources: false, spellSlot: false },
      midiOptions: { targetUuids: [M.tokenDoc(target).uuid], configureDialog: false, targetConfirmation: "none", workflowOptions: { autoRollDamage, autoFastDamage: true, autoRollAttack: true, targetConfirmation: "none" } }
    }, { configure: false }, {});
  };

  /** The one question, on the caster's own screen, in the combat kit's line. Resolves "together", "each" or null (closed). */
  const WORDS = ["", "one", "two", "three", "four", "five", "six"];
  /** "three" for 3, up to six; the figure past that. Pure. */
  M.beamWord = (n) => WORDS[n] ?? String(n);
  M.askBlast = (beams, name) => {
    const word = M.beamWord(beams);
    const Word = word.charAt(0).toUpperCase() + word.slice(1);
    const open = () => foundry.applications.api.DialogV2.wait({
      window: { title: M.t("MARSHAL.Eldritch.Title") },
      content: `<p>${M.t("MARSHAL.Eldritch.Ask", { count: Word, name: M.escape(name) })}</p><p>${M.t("MARSHAL.Eldritch.AskHow", { count: word })}</p>`,
      buttons: [
        { action: "together", label: M.t("MARSHAL.Eldritch.Together") },
        { action: "each", label: M.t("MARSHAL.Eldritch.Each"), default: true }
      ],
      rejectClose: false
    }).then((v) => (v === "together" || v === "each" ? v : null));
    const kit = globalThis.CombatKit;
    return kit?.inTurn ? kit.inTurn(open, { fallback: null, label: M.t("MARSHAL.Eldritch.Title") }) : open();
  };

  M.castBlast = async (item, parts, targets = [...(game.user?.targets ?? [])]) => {
    const actor = item.actor;
    if (!targets.length) { ui.notifications.warn(M.t("MARSHAL.Eldritch.NoTarget")); return null; }
    const beams = M.beamCount(M.casterLevel(actor));
    let together = false;
    if (M.blastAsks(beams, targets.length)) {
      const answer = await M.askBlast(beams, targets[0].name);
      if (!answer) return null;
      together = answer === "together";
    }
    const plan = M.planBeams(beams, targets, together);
    await ChatMessage.create({
      content: M.frame({ cls: "mar-blast", title: item.name, body: `<p>${M.escape(M.planLine(plan))}</p>` }),
      speaker: ChatMessage.getSpeaker({ actor }), flags: { [M.ID]: { note: true } }
    });
    const snd = M.cprDraws(item) ? M.castSound({ cprSound: item.flags?.[CPR]?.config?.sound, autorec: autorec() }) : null;
    playSound(snd);
    const silent = !!snd?.fromCpr;
    const plain = silent ? M.blastCopy(item, parts.beamId, { silent }) : item;
    for (const row of plan) {
      if (row.together) {
        const copy = M.blastCopy(item, parts.beamId, { beams: row.beams, bonus: M.togetherBonus(row.beams, agonizingOf(actor, item)), silent });
        await rollBeam(copy.system.activities.get(parts.beamId), row.target);
      } else {
        for (let i = 0; i < row.beams; i++) await rollBeam(plain.system.activities.get(parts.beamId), row.target);
      }
    }
    return plan;
  };

  /** dnd5e.preUseActivity: stop CPR's own beam loop and run the beams here, on the caster's screen. False stops the use. */
  M.onBlastPreUse = (activity) => {
    if (!M.blastOn()) return true;
    const item = activity?.item;
    const parts = M.blastParts(item);
    if (!parts || activity.id !== parts.castId || item.flags?.[M.ID]?.blastCopy) return true;
    M.castBlast(item, parts).catch((err) => M.failed("eldritch", err));
    return false;
  };

  /** Automated Animations: CPR draws each beam already. */
  M.onBlastAnimation = (data) => {
    if (!M.blastOn() || !M.blastParts(data?.item) || !M.cprDraws(data.item)) return;
    data.stopWorkflow = true;
  };
})();
