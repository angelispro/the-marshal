globalThis.Marshal ??= {};

// The setup check: reads the table's midi-qol settings and module versions
// and names what is known to cause trouble. Pure findings, then a window and
// a once-per-problem note at login.
(() => {
  const M = globalThis.Marshal;
  /** midi-qol older than this fails on dnd5e 5.3: rolls throw, effects do not land. */
  M.MIDI_FLOOR = "13.0.55";
  /** Effect Macro builds known to break combat-start triggers. */
  M.EFFECTMACRO_BAD = ["13.0.3"];

  /**
   * @param {object} facts { modules: {id: {active, version}}, midi: ConfigSettings|null, system: {id, version}, gms: number,
   *   legend: Marshal's legend setting, suite: {legendaryWindow, defers} from Raiders Suite }
   * @returns {{id: string, level: "stop"|"warn"|"note", data: object}[]} worst first
   */
  M.setupFindings = (facts) => {
    const out = [];
    const add = (id, level, data = {}) => out.push({ id, level, data });
    const mod = (id) => facts?.modules?.[id] ?? { active: false, version: null };
    const midi = mod("midi-qol");
    if (!midi.active) add("midi-missing", "stop");
    else {
      const on53 = facts?.system?.id === "dnd5e" && M.versionCompare(facts.system.version, "5.3.0") >= 0;
      if (on53 && M.versionCompare(midi.version, M.MIDI_FLOOR) < 0) add("midi-old", "stop", { have: midi.version, want: M.MIDI_FLOOR });
      if (!mod("dae").active) add("dae-missing", "stop");
      const cfg = facts?.midi ?? {};
      if (cfg.autoItemEffects === "off") add("effects-off", "warn");
      if (cfg.autoCheckSaves === "none") add("saves-off", "warn");
      if (cfg.autoTarget === "none") add("target-off", "note");
      if (cfg.autoApplyDamage === "none") add("damage-off", "note");
      if (!mod("times-up").active) add("timesup-missing", "note");
    }
    const em = mod("effectmacro");
    if (em.active && M.EFFECTMACRO_BAD.includes(String(em.version))) add("effectmacro-bad", "warn", { have: em.version });
    if ((facts?.gms ?? 1) > 1) add("two-gms", "warn");
    // 0.23.0: dnd5e rolls a creature's Recharge as its turn starts only when its own setting says so; it ships off.
    if (facts?.recharge === "no") add("recharge-off", "warn");
    // Raiders Suite's own legendary window and Marshal's would both offer, unless the suite stands down for Marshal.
    if (facts?.legend === true && mod("rotss-suite").active && facts?.suite?.legendaryWindow === true && facts?.suite?.defers !== true) add("legend-twice", "warn");
    const rank = { stop: 0, warn: 1, note: 2 };
    return out.sort((a, b) => rank[a.level] - rank[b.level]);
  };

  /** What the login note remembers, so the same problems are told once. Notes do not count. */
  M.setupSignature = (findings) => (findings ?? []).filter((f) => f.level !== "note").map((f) => `${f.id}:${f.data?.have ?? ""}`).sort().join("|");

  // ---- world side ----
  M.setupFacts = () => {
    const modules = {};
    for (const id of ["midi-qol", "dae", "times-up", "effectmacro", "chris-premades", "rotss-suite"]) {
      const m = game.modules.get(id);
      modules[id] = { active: !!m?.active, version: m?.version ?? null };
    }
    let midi = null;
    try { midi = modules["midi-qol"].active ? game.settings.get("midi-qol", "ConfigSettings") : null; } catch { midi = null; }
    const suite = { legendaryWindow: false, defers: false };
    if (modules["rotss-suite"].active) {
      try { suite.legendaryWindow = game.settings.get("rotss-suite", "legendaryWindow") === true; } catch { suite.legendaryWindow = false; }
      suite.defers = game.modules.get("rotss-suite")?.api?.warbandDefersLegendary === true;
    }
    let recharge = null;
    try { recharge = game.system.id === "dnd5e" ? game.settings.get("dnd5e", "autoRecharge") ?? null : null; } catch { recharge = null; }
    return { modules, midi, recharge, system: { id: game.system.id, version: game.system.version }, gms: game.users.filter((u) => u.isGM && u.active).length, legend: M.setting("legend") === true, suite };
  };

  M.setupSummary = (count) => (!count ? M.t("MARSHAL.Setup.Good", { count: 12 }) : count === 1 ? M.t("MARSHAL.Setup.FoundOne") : M.t("MARSHAL.Setup.Found", { count }));
  M.setupView = (findings) => {
    const worth = findings.length;
    const mark = { stop: "&#10005;", warn: "!", note: "i" };
    return {
      good: !worth,
      summary: M.setupSummary(worth),
      rows: findings.map((f) => ({ ...f, mark: mark[f.level], label: M.t(`MARSHAL.Setup.Level.${f.level}`), text: M.t(`MARSHAL.Setup.${f.id}`, f.data) }))
    };
  };

  const api = globalThis.foundry?.applications?.api;
  if (!api?.ApplicationV2) return;
  const { ApplicationV2, HandlebarsApplicationMixin } = api;

  class SetupWindow extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "the-marshal-setup", tag: "div", classes: ["the-marshal", "mar-window"],
      window: { title: "MARSHAL.Setup.Title", icon: "fa-solid fa-list-check", resizable: true },
      position: { width: 460, height: "auto" },
      actions: { again: SetupWindow.#onAgain }
    };
    static PARTS = { body: { template: "modules/the-marshal/templates/setup.hbs" } };
    async _prepareContext() { return M.setupView(M.setupFindings(M.setupFacts())); }
    static #onAgain() { this.render(); }
  }
  M.SetupWindow = SetupWindow;
  M.showSetup = () => { M.setupWindow ??= new SetupWindow(); M.setupWindow.render({ force: true }); return M.setupWindow; };

  /** The welcome card in the family frame. Pure. */
  M.welcomeHtml = () => {
    const e = M.escape;
    const lines = ["Watch", "Tracker", "Notes", "Quiet"].map((k) => `<li>${e(M.t(`MARSHAL.Welcome.${k}`))}</li>`).join("");
    const links = [["dry", "MARSHAL.Dry.Open"], ["list", "MARSHAL.Do.OpenList"], ["setup", "MARSHAL.Setup.Open"]].map(([k, label]) => `<button type="button" class="mar-link" data-mar-open="${k}">${e(M.t(label))}</button>`).join("");
    return M.frame({ cls: "mar-note", title: M.t("MARSHAL.Welcome.Title"), kicker: M.t("MARSHAL.Welcome.Kicker"), body: `<ul class="mar-lines">${lines}</ul><p>${e(M.t("MARSHAL.Welcome.Start"))}</p><div class="mar-links">${links}</div>` });
  };
  /** The setup note in the family frame: the problems found, and a link to the check. Pure. */
  M.setupNoteHtml = (findings) => {
    const e = M.escape;
    const shown = (findings ?? []).filter((f) => f.level !== "note");
    const rows = shown.map((f) => `<li>${e(M.t(`MARSHAL.Setup.${f.id}`, f.data))}</li>`).join("");
    return M.frame({ title: M.setupSummary(shown.length), kicker: M.t("MARSHAL.Setup.Title"), body: `<ul class="mar-setup-list">${rows}</ul><div class="mar-links"><button type="button" class="mar-link" data-mar-open="setup">${e(M.t("MARSHAL.Setup.Open"))}</button></div>` });
  };

  /** The first time the module runs in a world: one private card saying what it does and where things are. */
  M.welcome = async () => {
    if (!game.users.activeGM?.isSelf || M.setting("welcomed")) return;
    await game.settings.set(M.ID, "welcomed", "1");
    await ChatMessage.create({
      content: M.welcomeHtml(),
      whisper: game.users.filter((u) => u.isGM).map((u) => u.id), speaker: { alias: M.t("MARSHAL.Title") }, flags: { [M.ID]: { note: true } }
    });
  };

  /** At login: one private note when there is a problem the GM has not been told about. */
  M.setupAtLogin = async () => {
    if (!game.users.activeGM?.isSelf || !M.setting("setupAtLogin")) return;
    const findings = M.setupFindings(M.setupFacts());
    const signature = M.setupSignature(findings);
    if (signature === (M.setting("setupSeen") ?? "")) return;
    await game.settings.set(M.ID, "setupSeen", signature);
    if (!signature) return;
    await ChatMessage.create({
      content: M.setupNoteHtml(findings),
      whisper: game.users.filter((u) => u.isGM).map((u) => u.id),
      speaker: { alias: M.t("MARSHAL.Title") },
      flags: { [M.ID]: { setup: true } }
    });
  };
})();
