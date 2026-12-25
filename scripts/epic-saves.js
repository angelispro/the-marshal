globalThis.Marshal ??= {};

// 0.41.0: big spells as Epic Rolls. When a feature that can turn a fight asks for a save (Hold Person, a breath weapon), the
// save opens on Epic Rolls' banner and the numbers go back to midi-qol, which does everything else as it always did. midi's
// own Epic Rolls option is for every save or none, loses a player's cast and hangs when the banner is closed; this hands
// midi one workflow's saves instead. Closing the banner rolls what is left the normal way.
(() => {
  const M = globalThis.Marshal;

  /** Spells known by name. Anything that paralyses, petrifies, stuns or knocks out on a failed save is found by its own text. */
  M.EPIC_SPELLS = ["hold person", "hold monster", "banishment", "banish", "polymorph", "dominate beast", "dominate person", "dominate monster", "hypnotic pattern", "fear", "confusion", "phantasmal killer", "disintegrate", "finger of death", "flesh to stone", "feeblemind", "befuddlement", "suggestion", "mass suggestion", "hideous laughter", "tasha's hideous laughter", "synaptic static", "plane shift", "magic jar", "imprisonment", "divine word", "geas", "crown of madness"];
  const HEAVY = new Set(["paralyzed", "petrified", "stunned", "unconscious"]);
  /** The most who can stand on a banner; past this the save is rolled the usual way. */
  M.EPIC_MOST = 8;

  /** "Fireball, Web" -> ["fireball", "web"]. Pure. */
  M.epicList = (text) => String(text ?? "").split(/[,;\n]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  /**
   * Is this save worth a banner? Pure.
   * @param {object} f     { name, spell, level, recharge, damage, conditions: string[] }
   * @param {object} rule  { which: "big"|"all", always: string[], never: string[] }
   */
  M.epicWorthy = (f, { which = "big", always = [], never = [] } = {}) => {
    const name = String(f?.name ?? "").trim().toLowerCase();
    if (never.includes(name)) return false;
    if (always.includes(name) || which === "all") return true;
    if (M.EPIC_SPELLS.includes(name)) return true;
    if ((f.conditions ?? []).some((c) => HEAVY.has(c))) return true;
    if (f.spell && Number(f.level) >= 6) return true;
    return !!(f.recharge && f.damage);
  };
  M.epicFacts = (item, activity) => ({
    name: item?.name, spell: item?.type === "spell", level: Number(item?.system?.level) || 0,
    recharge: (item?.system?.uses?.recovery ?? []).some((r) => r.period === "recharge"),
    damage: !!activity?.damage?.parts?.length,
    conditions: [...new Set([...M.promisedConditions(item?.system?.description?.value).filter((c) => c.gate === "save").map((c) => c.condition), ...[...(activity?.effects ?? [])].flatMap((e) => (e.effect ? M.effectStatuses(e.effect) : []))])]
  });

  /** Can the banner be used at all: Epic Rolls on, and a GM here to keep it. */
  M.epicCan = () => typeof globalThis.ui?.EpicRolls5e?.Socket?.dispatchEpicRoll === "function" && !!globalThis.game?.users?.activeGM;

  /** Should this midi-qol workflow's saves go to the banner? */
  M.epicTakes = (workflow) => {
    if (!M.setting("epicOn") || !M.epicCan()) return false;
    const item = workflow?.item, act = workflow?.saveActivity;
    if (!item || !act?.save?.ability?.size) return false;
    // Not for concentration, nor for the save a creature repeats each turn: the moment was the first one.
    if (item.flags?.["midi-qol"]?.isConcentrationCheck || workflow.workflowOptions?.isOverTime || item.flags?.["midi-qol"]?.isOverTime) return false;
    if (typeof workflow.queueTargetSaveRoll !== "function" || typeof workflow.dispatchEpicRollsSaves !== "function" || typeof workflow.createStandardSaveRoll !== "function") return false;
    const count = new Set([...(workflow.hitTargets ?? []), ...(workflow.hitTargetsEC ?? [])]).size;
    if (!count || count > M.EPIC_MOST) return false;
    return M.epicWorthy(M.epicFacts(item, act), { which: M.setting("epicWhich"), always: M.epicList(M.setting("epicAlways")), never: M.epicList(M.setting("epicNever")) });
  };

  /** The request for the banner. `ask` is one per actor: { actor, details, hidden }. Pure over plain objects. */
  M.epicRequest = ({ id, name, ability, abilityName, dc, ask, online }) => {
    const mine = ask.filter((a) => !a.actor.hasPlayerOwner).length;
    return {
      actors: ask.map((a) => a.actor.uuid), contestants: [], type: `save.${ability}`, marshal: { save: id },
      options: {
        DC: dc, showDC: false, formula: "", useAverage: false, allowReroll: false, showRollResults: false, blindRoll: false, hideNames: ask.some((a) => a.hidden), autoColor: true, color: "0", noMessage: true,
        customLabel: abilityName ? `${name}: ${abilityName}` : name,
        // One creature is the GM's own click; a crowd rolls itself, and so does a hero whose player is away.
        rollSettings: ask.map((a) => ({ uuid: a.actor.uuid, advantage: !!a.details?.advantage && !a.details?.disadvantage, disadvantage: !!a.details?.disadvantage && !a.details?.advantage, autoRoll: a.actor.hasPlayerOwner ? !online(a.actor) : mine > 1 }))
      }
    };
  };

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const bannerOf = (id) => [ui.EpicRolls5e._currentRoll, ...(ui.EpicRolls5e._queue ?? [])].find((er) => er?.rollData?.marshal?.save === id) ?? null;
  /** A number from the banner as the roll midi-qol wants. Epic Rolls 5 keeps the roll itself, 7 keeps it under `roll`. */
  M.epicRoll = async (er, uuid) => {
    const value = er._results?.[uuid];
    if (value === null || value === undefined || !Number.isFinite(Number(value))) return null;
    const kept = er._rolls?.[uuid];
    const raw = kept?.roll ?? kept;
    const D20 = CONFIG.Dice.D20Roll;
    try {
      if (raw?.terms) {
        const roll = D20.fromData(JSON.parse(JSON.stringify(raw)));
        if (Number(roll.total) === Number(value)) return roll;
      }
    } catch (err) { console.warn("Marshal | epic save", err); }
    // The number stands even when its dice cannot be read back.
    return new D20(String(value)).evaluate();
  };

  /** midi-qol.preCheckSaves, awaited by midi on the casting screen: this one workflow asks the banner instead. */
  M.onEpicSaves = (workflow) => {
    if (!M.epicTakes(workflow)) return;
    const waiting = new Map(); // actor uuid -> { target, details, display, resolve }
    const proto = Object.getPrototypeOf(workflow);
    const normal = (w) => workflow.createStandardSaveRoll(w.target, w.details, w.display.whisper, w.display.showRoll, w.display.showRollDialog, w.display.simulate);
    const done = () => { delete workflow.queueTargetSaveRoll; delete workflow.dispatchEpicRollsSaves; };
    workflow.queueTargetSaveRoll = function (options) {
      const uuid = options?.target?.actor?.uuid;
      // A friendly spell's own answer, and a second token of one linked actor, go midi's way.
      if (!uuid || waiting.has(uuid) || options.displayOptions?.simulate || this.getFriendlyTargetRoll?.(options.saveDetails)) return proto.queueTargetSaveRoll.call(this, options);
      return { promise: new Promise((resolve) => { waiting.set(uuid, { target: options.target, details: options.saveDetails, display: options.displayOptions ?? {}, resolve }); }), requestCard: undefined };
    };
    workflow.dispatchEpicRollsSaves = function (...args) {
      done();
      proto.dispatchEpicRollsSaves.apply(this, args);
      if (waiting.size) void M.epicAsk(workflow, waiting, normal);
    };
  };

  /** Open the banner, wait for it, and answer every waiting save, whatever happens. */
  M.epicAsk = async (workflow, waiting, normal) => {
    let er = null;
    try {
      const ability = workflow.saveActivity.save.ability.first();
      const id = M.uid();
      const online = (actor) => game.users.some((u) => u.active && !u.isGM && actor.testUserPermission?.(u, "OWNER"));
      const label = CONFIG.DND5E.abilities[ability]?.label ?? "";
      const request = M.epicRequest({ id, name: workflow.item.name, ability, abilityName: label && M.t("MARSHAL.Epic.SaveName", { ability: label }), dc: Number(workflow.saveActivity.save.dc?.value), online,
        ask: [...waiting.values()].map((w) => ({ actor: w.target.actor, details: w.details, hidden: !w.target.actor.hasPlayerOwner && ![30, 50].includes(w.target.document?.displayName) })) });
      // Straight to every screen: the module's own request gives up after 30 seconds in version 5.
      Promise.resolve(ui.EpicRolls5e.Socket.dispatchEpicRoll(request)).catch((err) => console.warn("Marshal | epic save", err));
      for (let i = 0; i < 50 && !(er = bannerOf(id)); i++) await wait(100);
      if (er) await er.promise;
    } catch (err) { console.warn("Marshal | epic save", err); }
    for (const [uuid, w] of waiting) {
      let roll = null;
      try { roll = er ? await M.epicRoll(er, uuid) : null; } catch { roll = null; }
      try { w.resolve(roll ?? await normal(w)); } catch (err) { M.failed("epic", err); w.resolve(undefined); }
    }
  };

  // ---- the tracker switch ----
  M.epicSwitch = (on) => `<button type="button" class="mar-epic-sw${on ? " mar-on" : ""}" data-mar-epic-switch aria-pressed="${on}" title="${M.escape(M.t(on ? "MARSHAL.Epic.TipOn" : "MARSHAL.Epic.TipOff"))}"><i class="fa-solid fa-dice-d20" aria-hidden="true"></i><span>${M.escape(M.t("MARSHAL.Epic.Switch"))}</span><b>${M.escape(M.t(on ? "MARSHAL.Epic.On" : "MARSHAL.Epic.Off"))}</b></button>`;
  M.dressEpicSwitch = (root) => {
    for (const el of root.querySelectorAll(".mar-epic-sw")) el.remove();
    if (!game.user.isGM || !M.epicCan() || !root.querySelector("li.combatant")) return;
    const header = root.querySelector(".combat-tracker-header") ?? root.querySelector("header");
    if (!header) return;
    header.insertAdjacentHTML("beforeend", M.epicSwitch(!!M.setting("epicOn")));
    const b = header.querySelector(".mar-epic-sw");
    b.addEventListener("click", (event) => { event.preventDefault(); event.stopPropagation(); M.press("epicSwitch", () => game.settings.set(M.ID, "epicOn", !M.setting("epicOn"))); });
    b.addEventListener("contextmenu", (event) => { event.preventDefault(); event.stopPropagation(); M.openSettings?.(); });
  };
})();
