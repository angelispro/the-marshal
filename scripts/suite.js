globalThis.Marshal ??= {};

// The Raiders Suite's Warband wires many Raiders features itself: item flags
// under flags.rotss-suite (trait, reaction, runner, multiattack, coop,
// riposte, swallow) that its engine runs at the table, and Cauldron of
// Plentiful Resources (chris-premades) generic features such as the
// auto-grapple. Marshal's reader cannot see those, so it called them broken,
// and mending one would deliver the condition twice. Marshal leaves them
// alone. Boss recipes (flags.rotss-suite.boss.recipe) can also turn a
// legendary action off for a fight; Marshal does not offer one that is off.
(() => {
  const M = globalThis.Marshal;
  const SUITE = "rotss-suite";
  const CPR = "chris-premades";
  /** Item flags the Warband's engine runs from: an item with one is the Warband's to deliver. */
  M.SUITE_ITEM_FLAGS = ["trait", "reaction", "runner", "multiattack", "coop", "riposte", "swallow"];

  /** A flag the suite may store as JSON text or as an object. Pure. */
  M.suiteParse = (v) => {
    if (typeof v !== "string") return v ?? null;
    try { return JSON.parse(v); } catch { return null; }
  };

  const filled = (v) => v != null && v !== "" && !(typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length);

  /**
   * What the Warband delivers on one item, from its flags. Pure.
   * @param {object} flags  item.flags
   * @param {object|null} bossRule  the boss recipe's rule for this item (M.bossRule), whose actions the boss engine runs
   * @returns {{all: boolean, conditions: string[], why: string|null}}
   *   all: the whole item is the Warband's; conditions: the ones a CPR feature it set puts on.
   */
  M.suiteHandles = (flags, bossRule = null) => {
    const mine = flags?.[SUITE] ?? {};
    const key = M.SUITE_ITEM_FLAGS.find((k) => filled(M.suiteParse(mine[k])));
    if (key) return { all: true, conditions: [], why: key };
    if (bossRule?.actions?.length) return { all: true, conditions: [], why: "boss" };
    const cpr = flags?.[CPR] ?? {};
    const grapple = cpr.config?.generic?.autoGrapple;
    const listed = Object.values(cpr.macros ?? {}).some((v) => (Array.isArray(v) ? v : Object.values(v ?? {}).flat()).includes?.("autoGrapple"));
    if (grapple?.applied || listed) {
      const conditions = ["grappled"];
      if (grapple?.restrained === true) conditions.push("restrained");
      return { all: false, conditions, why: "autoGrapple" };
    }
    return { all: false, conditions: [], why: null };
  };

  /** Is this condition on this item the Warband's to deliver? Pure. */
  M.suiteOwns = (handles, condition) => !!handles && (handles.all || (!!condition && handles.conditions.includes(condition)));

  /** The promises Marshal should judge, without the ones the Warband delivers. Pure. */
  M.suiteLeave = (promises, handles) => (promises ?? []).filter((p) => !M.suiteOwns(handles, p.condition));

  /**
   * 0.23.0: is this feature run by a script Marshal cannot read? Chris's Premades (an identifier or a macro list), a
   * midi-qol on-use macro, a DAE item macro, or an effect whose change runs a macro. Such a feature delivers its
   * conditions in code, so the dry run leaves it alone: its text would look undelivered, and a mend would deliver twice.
   * A hero's sheet is full of these. Pure.
   * @param {object} flags    item.flags
   * @param {{changes?: {key: string}[]}[]} effects  the item's effects
   * @returns {"cpr"|"midi"|"dae"|"effect"|null}
   */
  M.scriptedBy = (flags, effects = []) => {
    const cpr = flags?.[CPR] ?? {};
    const some = (v) => (Array.isArray(v) ? v.length > 0 : v && typeof v === "object" ? Object.values(v).some(some) : false);
    if (filled(cpr.info?.identifier) || some(cpr.macros)) return "cpr";
    if (String(flags?.["midi-qol"]?.onUseMacroName ?? "").trim()) return "midi";
    if (String(flags?.dae?.macro?.command ?? "").trim()) return "dae";
    if ((effects ?? []).some((e) => (e?.changes ?? []).some((c) => /^macro\./i.test(String(c?.key ?? ""))))) return "effect";
    return null;
  };

  // ---- boss recipes ----

  /** A boss recipe's rule for one item, by its name (flags.rotss-suite.boss.recipe.items), or null. Pure. */
  M.bossRule = (actorFlags, itemName) => {
    const recipe = M.suiteParse(actorFlags?.[SUITE]?.boss?.recipe ?? null);
    return recipe?.items?.[itemName] ?? null;
  };

  /** What the Warband delivers on a world item: its own flags and its actor's boss recipe. */
  M.suiteOf = (item) => M.suiteHandles(item?.flags, M.bossRule(item?.parent?.flags, item?.name));

  /** The toggles a recipe boss fights with now: the tier's preset under the GM's own switches. Pure (same rule as the suite's togglesOf). */
  M.bossToggles = (recipe, state) => {
    const preset = recipe?.tiers?.[String(Number(state?.tier) || 1)];
    const base = Object.fromEntries((recipe?.toggles ?? []).map((t) => [t.key, preset ? !!preset[t.key] : t.default !== false]));
    return { ...base, ...(state?.toggles ?? {}) };
  };

  /**
   * Is this item turned off for the fight by the boss recipe? Pure.
   * @param {object} actorFlags  actor.flags (flags.rotss-suite.boss.recipe and flags.rotss-suite.fight)
   * @param {string} itemName
   */
  M.bossItemOff = (actorFlags, itemName) => {
    const mine = actorFlags?.[SUITE] ?? {};
    const recipe = M.suiteParse(mine.boss?.recipe ?? null);
    const rule = recipe?.items?.[itemName];
    if (!rule?.toggle) return false;
    const state = M.suiteParse(mine.fight ?? null) ?? {};
    return M.bossToggles(recipe, state)[rule.toggle] === false;
  };
})();
