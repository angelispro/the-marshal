globalThis.Marshal ??= {};

(() => {
  const M = globalThis.Marshal;
  // 0.18.0: the world switches live in Marshal's own settings window (M.SettingsWindow), not in Foundry's list, which keeps
  // only this screen's own choices, the animation style and the buttons. Keys, types, defaults and saved values are exactly as before.
  const shown = (key, def) => ({ name: `MARSHAL.Settings.${key}.Name`, hint: `MARSHAL.Settings.${key}.Hint`, scope: "world", config: false, type: Boolean, default: def });
  const SETTINGS = {
    // How much Marshal says: a preset that writes the note switches below.
    chatter: { name: "MARSHAL.Settings.chatter.Name", hint: "MARSHAL.Settings.chatter.Hint", scope: "world", config: false, type: String, default: "custom", choices: { custom: "MARSHAL.Settings.chatter.custom", quiet: "MARSHAL.Settings.chatter.quiet", light: "MARSHAL.Settings.chatter.light", standard: "MARSHAL.Settings.chatter.standard", everything: "MARSHAL.Settings.chatter.everything" }, onChange: (v) => M.applyChatter?.(v) },
    // Watching
    watch: shown("watch", true),
    watchPlayers: shown("watchPlayers", true),
    tellImmune: shown("tellImmune", true),
    quiet: shown("quiet", false),
    // As creatures arrive
    autoRoll: shown("autoRoll", true),
    autoRollHidden: shown("autoRollHidden", true),
    autoRollShared: shown("autoRollShared", false),
    rollHp: shown("rollHp", false),
    difficulty: shown("difficulty", true),
    difficultyRules: { name: "MARSHAL.Settings.difficultyRules.Name", hint: "MARSHAL.Settings.difficultyRules.Hint", scope: "world", config: false, type: String, default: "auto", choices: { auto: "MARSHAL.Settings.difficultyRules.auto", 2014: "MARSHAL.Settings.difficultyRules.2014", 2024: "MARSHAL.Settings.difficultyRules.2024" } },
    startCheck: shown("startCheck", true),
    // 0.23.0: surprise kept by the book: a word on a surprised creature's first turn (2014), the status off when it ends.
    surprise: shown("surprise", true),
    // 0.25.0: the condition rules kept by the book (conditions.js): blocks what a condition forbids and says why.
    conditionRules: shown("conditionRules", true),
    // 0.34.1: Gothic or Nordic, for the drawn spells and the condition looks. In Foundry's list as well as Marshal's window: it is the GM's choice to find first.
    spellStyle: { name: "MARSHAL.Settings.spellStyle.Name", hint: "MARSHAL.Settings.spellStyle.Hint", scope: "world", config: true, type: String, default: "auto", choices: { auto: "MARSHAL.Settings.spellStyle.auto", gothic: "MARSHAL.Settings.spellStyle.gothic", nordic: "MARSHAL.Settings.spellStyle.nordic", off: "MARSHAL.Settings.spellStyle.off" }, onChange: () => { M.lookStopAll?.(); M.lookSyncAll?.(); M.auraSync?.(); } },
    // 0.25.0: the owner's condition looks on the map, on this screen (condition-looks.js). Its own choice, like the omens.
    conditionLooks: { name: "MARSHAL.Settings.conditionLooks.Name", hint: "MARSHAL.Settings.conditionLooks.Hint", scope: "client", config: true, type: Boolean, default: true, onChange: (v) => M.onLookSetting?.(v) },
    // Who draws conditions for the table: Marshal, Automated Animations, or both as before (condition-looks.js).
    conditionArt: { name: "MARSHAL.Settings.conditionArt.Name", hint: "MARSHAL.Settings.conditionArt.Hint", scope: "world", config: false, type: String, default: "both", choices: { both: "MARSHAL.Settings.conditionArt.both", marshal: "MARSHAL.Settings.conditionArt.marshal", aa: "MARSHAL.Settings.conditionArt.aa" }, onChange: () => M.onConditionArt?.() },
    // 0.36.0: the auras' clasps on the token's rim, on this screen (auras.js).
    auraMarks: { name: "MARSHAL.Settings.auraMarks.Name", hint: "MARSHAL.Settings.auraMarks.Hint", scope: "client", config: true, type: Boolean, default: true, onChange: (v) => M.onAuraSetting?.(v) },
    // 0.28.0: drawn spell animations (spell-looks.js): each screen's own switch.
    // 0.38.0: full, light or off. The old on or off is read once and carried over (spellsReady).
    spellDetail: { name: "MARSHAL.Settings.spellDetail.Name", hint: "MARSHAL.Settings.spellDetail.Hint", scope: "client", config: true, type: String, default: "full", choices: { full: "MARSHAL.Settings.spellDetail.full", light: "MARSHAL.Settings.spellDetail.light", off: "MARSHAL.Settings.spellDetail.off" }, onChange: (v) => { if (v === "off") M.spellsStop?.(); } },
    spellLooks: { scope: "client", config: false, type: Boolean, default: true },
    // 0.32.0: the short sound of a drawn spell, on this screen.
    spellSounds: { name: "MARSHAL.Settings.spellSounds.Name", hint: "MARSHAL.Settings.spellSounds.Hint", scope: "client", config: true, type: Boolean, default: true },
    // 0.38.0: their own loudness, so Foundry's slider need not be moved for them. 100 is as made.
    spellVolume: { name: "MARSHAL.Settings.spellVolume.Name", hint: "MARSHAL.Settings.spellVolume.Hint", scope: "client", config: true, type: Number, range: { min: 0, max: 150, step: 5 }, default: 100 },
    // 0.25.4: the combat tracker pops out as a fight starts (tracker-pop.js), and where this screen left it.
    trackerPop: { name: "MARSHAL.Settings.trackerPop.Name", hint: "MARSHAL.Settings.trackerPop.Hint", scope: "client", config: true, type: Boolean, default: true },
    trackerSpot: { scope: "client", config: false, type: Object, default: {} },
    // Legendary creatures
    legend: shown("legend", true),
    legendSpend: shown("legendSpend", true),
    legres: shown("legres", true),
    // 0.19.0: how the omens look on the map: by campaign (Burning sigil for Raiders), or one look everywhere.
    omenLook: { name: "MARSHAL.Settings.omenLook.Name", hint: "MARSHAL.Settings.omenLook.Hint", scope: "world", config: false, type: String, default: "auto", choices: { auto: "MARSHAL.Settings.omenLook.auto", sigil: "MARSHAL.Settings.omenLook.sigil", swarm: "MARSHAL.Settings.omenLook.swarm", rift: "MARSHAL.Settings.omenLook.rift", ink: "MARSHAL.Settings.omenLook.ink" } },
    // Notes for you
    turnNotes: shown("turnNotes", true),
    lairNote: shown("lairNote", true),
    staleNote: shown("staleNote", true),
    reachNote: shown("reachNote", true),
    traitNote: shown("traitNote", true),
    digest: shown("digest", true),
    // Notes for the players
    onDeck: shown("onDeck", true),
    explain: shown("explain", true),
    // After the fight
    afterFight: shown("afterFight", true),
    shotsBack: shown("shotsBack", true),
    oneCard: shown("oneCard", true),
    noteSeen: shown("noteSeen", true),
    tellBestiary: shown("tellBestiary", true),
    harvestUrl: { name: "MARSHAL.Settings.harvestUrl.Name", hint: "MARSHAL.Settings.harvestUrl.Hint", scope: "world", config: false, type: String, default: "" },
    // On the map: this screen's own choice, like the shared motion switch.
    omens: { name: "MARSHAL.Settings.omens.Name", hint: "MARSHAL.Settings.omens.Hint", scope: "client", config: true, type: Boolean, default: true },
    // The table
    setupAtLogin: shown("setupAtLogin", true),
    // 0.20.0, house rules: drinking a potion yourself is a bonus action, giving one takes an action (potions.js).
    potions: shown("potions", true),
    // 0.22.0: Chris's Premades' Eldritch Blast, each beam rolled and drawn once, one sound (eldritch.js).
    eldritch: shown("eldritch", true),
    // 0.42.0: a familiar delivers touch spells, an echo swings the hero's weapons (deliver.js).
    deliver: { ...shown("deliver", true), onChange: () => M.dressAll?.() },
    // 0.33.0: the rules of spells no premade covers (spell-rules.js).
    spellRules: shown("spellRules", true),
    // 0.46.0: cones and lines from the caster stand on the centre of their token (aim.js).
    aimCentre: shown("aimCentre", true),
    // 0.36.0: Aura of Protection, the Sentinel, Courage and the Executioner, counted at the roll (auras.js).
    // 0.41.0: Epic Rolls (epic.js, epic-saves.js): orders in a roll's label, and big spells as Epic Rolls (epicOn is the tracker's switch).
    epicOn: { ...shown("epicOn", true), onChange: () => { if (globalThis.game?.user?.isGM) globalThis.ui?.combat?.render(); } },
    epicWhich: { name: "MARSHAL.Settings.epicWhich.Name", hint: "MARSHAL.Settings.epicWhich.Hint", scope: "world", config: false, type: String, default: "big", choices: { big: "MARSHAL.Settings.epicWhich.big", all: "MARSHAL.Settings.epicWhich.all" } },
    epicAlways: { name: "MARSHAL.Settings.epicAlways.Name", hint: "MARSHAL.Settings.epicAlways.Hint", scope: "world", config: false, type: String, default: "" },
    epicNever: { name: "MARSHAL.Settings.epicNever.Name", hint: "MARSHAL.Settings.epicNever.Hint", scope: "world", config: false, type: String, default: "" },
    epicOrders: { name: "MARSHAL.Settings.epicOrders.Name", hint: "MARSHAL.Settings.epicOrders.Hint", scope: "world", config: false, type: String, default: "now", choices: { now: "MARSHAL.Settings.epicOrders.now", ask: "MARSHAL.Settings.epicOrders.ask", off: "MARSHAL.Settings.epicOrders.off" } },
    epicNames: { name: "MARSHAL.Settings.epicNames.Name", hint: "MARSHAL.Settings.epicNames.Hint", scope: "world", config: false, type: String, default: "" },
    auraRules: { ...shown("auraRules", true), onChange: (v) => M.onAuraRules?.(v) },
    // 0.21.1: the class check by itself, as the GM loads the world (classes.js).
    classAuto: shown("classAuto", true),
    // Kept by the module, never shown.
    mendList: { scope: "world", config: false, type: Array, default: [] },
    setupSeen: { scope: "world", config: false, type: String, default: "" },
    seen: { scope: "world", config: false, type: Object, default: {} },
    fights: { scope: "world", config: false, type: Array, default: [] },
    mendRun: { scope: "world", config: false, type: Array, default: [] },
    // 0.21.0: the rules the class check reads against: "auto" (the world's dnd5e rules), "2014" or "2024".
    classRules: { scope: "world", config: false, type: String, default: "auto" },
    welcomed: { scope: "world", config: false, type: String, default: "" }
  };
  /** 0.18.0: the settings window's headings, each with its switches in order. The preset (chatter) sits above them all. */
  M.WINDOW_GROUPS = [
    { id: "Watching", keys: ["spellStyle", "conditionArt", "watch", "watchPlayers", "tellImmune", "quiet", "setupAtLogin", "potions", "eldritch", "deliver", "aimCentre", "spellRules", "auraRules", "classAuto", "conditionRules"] },
    { id: "Arrival", keys: ["autoRoll", "autoRollHidden", "autoRollShared", "rollHp", "difficulty", "difficultyRules", "startCheck", "surprise"] },
    { id: "Epic", keys: ["epicOn", "epicWhich", "epicAlways", "epicNever", "epicOrders", "epicNames"] },
    { id: "Legendary", keys: ["legend", "legendSpend", "legres", "omenLook"] },
    { id: "NotesYou", keys: ["turnNotes", "lairNote", "staleNote", "reachNote", "traitNote", "digest"] },
    { id: "NotesPlayers", keys: ["onDeck", "explain"] },
    { id: "After", keys: ["afterFight", "shotsBack", "oneCard", "noteSeen", "tellBestiary", "harvestUrl"] }
  ];
  M.SETTINGS = SETTINGS;

  // ---- How much Marshal says ----
  /** The note switches a chatter preset writes. */
  M.CHATTER_KEYS = ["tellImmune", "startCheck", "turnNotes", "lairNote", "staleNote", "reachNote", "traitNote", "onDeck", "explain", "afterFight", "noteSeen"];
  /** Quiet keeps only the notes that stop a rule going wrong at the table; the courtesies and summaries go. */
  // Quiet keeps only what stops a mistake (start check, lair, stale effects) and the silent record.
  const QUIET_OFF = ["tellImmune", "turnNotes", "reachNote", "traitNote", "onDeck", "explain", "afterFight"];
  // Standard drops the chattiest reminders: immunity notes, left reach, missed traits.
  const STANDARD_OFF = ["tellImmune", "reachNote", "traitNote"];
  // 0.18.0, Light: Standard without the players' turn lines (up next, conditions explained). A new world starts here.
  const LIGHT_OFF = [...STANDARD_OFF, "onDeck", "explain"];
  /**
   * What a preset sets each note switch to. Pure. "custom" (or anything unknown) sets nothing.
   * 0.18.0: a world new to Marshal starts on Standard (M.freshPlan); the switches' registered defaults stay all on, so a
   * world that has run Marshal before, with switches it never saved, reads exactly as it did.
   * @returns {Record<string, boolean>}
   */
  M.chatterPlan = (preset) => {
    const out = {};
    if (preset === "everything") for (const k of M.CHATTER_KEYS) out[k] = true;
    else if (preset === "standard") for (const k of M.CHATTER_KEYS) out[k] = !STANDARD_OFF.includes(k);
    else if (preset === "light") for (const k of M.CHATTER_KEYS) out[k] = !LIGHT_OFF.includes(k);
    else if (preset === "quiet") for (const k of M.CHATTER_KEYS) out[k] = !QUIET_OFF.includes(k);
    return out;
  };
  /** True when the switches as they stand are what the preset would set. Pure. Custom always matches. */
  M.chatterMatches = (preset, values) => Object.entries(M.chatterPlan(preset)).every(([k, v]) => (values?.[k] === true) === v);

  /** The preset changed: write its switches. Only the active GM writes, and the switches' own checks wait until it is done. */
  M.applyChatter = async (preset) => {
    const plan = M.chatterPlan(preset);
    if (!Object.keys(plan).length || !game.users?.activeGM?.isSelf) return;
    M.chatterApplying = true;
    try {
      for (const [k, v] of Object.entries(plan)) if (M.setting(k) !== v) await game.settings.set(M.ID, k, v);
    } catch (err) { console.warn("Marshal | chatter", err); }
    finally { M.chatterApplying = false; }
  };
  /**
   * A note switch changed. When it no longer matches the chosen preset, the preset goes back to "As set below".
   * Checked a moment later against every switch, so a settings form saving several at once, the preset's own
   * writes and the rehearsal's borrowed switches never knock the preset off.
   */
  M.onChatterSwitch = () => {
    if (!game.users?.activeGM?.isSelf) return;
    clearTimeout(M.chatterTimer);
    M.chatterTimer = setTimeout(() => {
      if (M.chatterApplying || M.rehearsing) return M.onChatterSwitch();
      const preset = M.setting("chatter");
      const values = Object.fromEntries(M.CHATTER_KEYS.map((k) => [k, M.setting(k)]));
      if (!M.chatterMatches(preset, values)) game.settings.set(M.ID, "chatter", "custom").catch((err) => console.warn("Marshal | chatter", err));
    }, 600);
  };
  for (const k of M.CHATTER_KEYS) SETTINGS[k].onChange = () => M.onChatterSwitch();

  /**
   * 0.18.0, a quieter first night: a world that has never run Marshal starts on the Light preset (no immunity notes, no
   * left-reach or forgotten-trait reminders, no turn lines to the players) instead of every note on. `storedKeys` are the world's saved setting keys.
   * A world with any Marshal setting saved has run Marshal before: nothing is written there, so no saved choice ever
   * changes. Pure. Returns the settings to write, or {} for a world that has run Marshal before.
   */
  M.FRESH_PRESET = "light";
  // 0.26.0, the public beta: what edits heroes or changes a rule by itself starts off in a new world, for its GM to switch
  // on. The registered defaults stay on, so a world that has run Marshal before reads exactly as it did.
  M.FRESH_OFF = Object.freeze({ classAuto: false, potions: false });
  M.freshPlan = (storedKeys = []) => {
    const mine = [...(storedKeys ?? [])].some((k) => String(k).startsWith(`${M.ID}.`));
    return mine ? {} : { chatter: M.FRESH_PRESET, ...M.chatterPlan(M.FRESH_PRESET), ...M.FRESH_OFF };
  };
  /** The world's saved setting keys (world scope only; each user's own choices are not looked at). */
  M.storedWorldKeys = () => {
    try {
      const world = game.settings.storage?.get?.("world");
      return [...(world?.contents ?? world ?? [])].map((s) => s?.key).filter(Boolean);
    } catch { return null; }
  };
  /** On the active GM at the first ready: a world new to Marshal gets the quieter start. Never throws. */
  M.quietStart = async () => {
    if (!game.users?.activeGM?.isSelf) return {};
    const keys = M.storedWorldKeys();
    if (!keys) return {};
    const plan = M.freshPlan(keys);
    if (!Object.keys(plan).length) return {};
    M.chatterApplying = true;
    try {
      for (const [k, v] of Object.entries(plan)) await game.settings.set(M.ID, k, v);
    } catch (err) { console.warn("Marshal | quieter start", err); }
    finally { M.chatterApplying = false; }
    return plan;
  };

  M.registerSettings = () => {
    for (const [key, data] of Object.entries(SETTINGS)) game.settings.register(M.ID, key, { ...data });
    // 0.18.0: first, so it heads Marshal's part of Configure Settings.
    if (M.SettingsWindow) game.settings.registerMenu(M.ID, "settingsMenu", { name: "MARSHAL.Win.Title", label: "MARSHAL.Win.Open", hint: "MARSHAL.Win.MenuHint", icon: "fa-solid fa-sliders", type: M.SettingsWindow, restricted: true });
    if (M.MendListWindow) game.settings.registerMenu(M.ID, "mendMenu", { name: "MARSHAL.Mend.Title", label: "MARSHAL.Do.OpenList", hint: "MARSHAL.Mend.MenuHint", icon: "fa-solid fa-clipboard-list", type: M.MendListWindow, restricted: true });
    if (M.DryRunWindow) game.settings.registerMenu(M.ID, "dryMenu", { name: "MARSHAL.Dry.Title", label: "MARSHAL.Dry.Open", hint: "MARSHAL.Dry.MenuHint", icon: "fa-solid fa-vial", type: M.DryRunWindow, restricted: true });
    if (M.SeenWindow) game.settings.registerMenu(M.ID, "seenMenu", { name: "MARSHAL.Seen.Title", label: "MARSHAL.Seen.Open", hint: "MARSHAL.Seen.MenuHint", icon: "fa-solid fa-eye", type: M.SeenWindow, restricted: true });
    if (M.RehearsalWindow) game.settings.registerMenu(M.ID, "rehearseMenu", { name: "MARSHAL.Rehearse.Title", label: "MARSHAL.Rehearse.Open", hint: "MARSHAL.Rehearse.MenuHint", icon: "fa-solid fa-masks-theater", type: M.RehearsalWindow, restricted: true });
    if (M.ClassWindow) game.settings.registerMenu(M.ID, "classMenu", { name: "MARSHAL.Class.Title", label: "MARSHAL.Class.Open", hint: "MARSHAL.Class.MenuHint", icon: "fa-solid fa-user-shield", type: M.ClassWindow, restricted: true });
    if (M.SetupWindow) game.settings.registerMenu(M.ID, "setupMenu", { name: "MARSHAL.Setup.Title", label: "MARSHAL.Setup.Open", hint: "MARSHAL.Setup.MenuHint", icon: "fa-solid fa-list-check", type: M.SetupWindow, restricted: true });
  };
  /**
   * 0.14.0 (the kit's settings trim, after Bestiary 0.54.0): each Marshal setting in Foundry's list shows one short line
   * (MARSHAL.Short.<name>) and keeps its whole explanation behind a ? that opens under it. A setting with no short line is left.
   * The name is the one in the hint's key; a hint written out in full (the combat kit's switch) goes by the setting's own key.
   */
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  M.helpHtml = (short, full) => `${esc(short)} <details class="mar-help"><summary title="${esc(M.t("MARSHAL.Short.Help"))}" aria-label="${esc(M.t("MARSHAL.Short.Help"))}">?</summary><span class="mar-help-full">${esc(full)}</span></details>`;
  M.shortenHints = (root) => {
    for (const [id, cfg] of game.settings.settings) {
      if (cfg.namespace !== M.ID || !cfg.config || typeof cfg.hint !== "string") continue;
      const name = cfg.hint.match(/^MARSHAL\.Settings\.(\w+)\.Hint$/)?.[1] ?? cfg.key;
      const shortKey = `MARSHAL.Short.${name}`;
      if (!game.i18n.has(shortKey)) continue;
      const hint = root.querySelector(`[name="${id}"]`)?.closest(".form-group")?.querySelector(".hint");
      if (!hint || hint.dataset.marShort) continue;
      hint.dataset.marShort = "1";
      hint.innerHTML = M.helpHtml(M.t(shortKey), M.t(cfg.hint));
    }
    // 0.16.0: the menu buttons too (MARSHAL.Short.<menu key>), the combat kit's At the table among them when Marshal holds it.
    for (const [id, cfg] of game.settings.menus ?? []) {
      if (cfg.namespace !== M.ID || typeof cfg.hint !== "string") continue;
      const shortKey = `MARSHAL.Short.${String(id).split(".").pop()}`; // Foundry keeps a menu's key as "the-marshal.dryMenu"
      if (!game.i18n.has(shortKey)) continue;
      const hint = root.querySelector(`button[data-key="${id}"]`)?.closest(".form-group")?.querySelector(".hint");
      if (!hint || hint.dataset.marShort) continue;
      hint.dataset.marShort = "1";
      hint.innerHTML = M.helpHtml(M.t(shortKey), M.t(cfg.hint));
    }
  };
  M.dressSettings = (html) => {
    const root = typeof html?.querySelector === "function" ? html : html?.[0];
    if (!root) return;
    // 0.14.0: one short line a setting, the whole explanation behind a ?. Players' own rows too.
    M.shortenHints(root);
  };

  /** A setting's value, or its default when the world cannot answer. */
  M.setting = (key) => {
    try { const v = game.settings.get(M.ID, key); return v === undefined || v === null ? SETTINGS[key]?.default : v; } catch { return SETTINGS[key]?.default; }
  };
})();
