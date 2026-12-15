globalThis.Marshal ??= {};

// What the party saw in a fight: the things a hero at the table would know
// afterwards. Fire did little to it; it cannot be poisoned; its bite can
// knock you prone. Kept per kind of creature, struck by the GM at will, and
// handed to Bestiary when it already has a page for that creature.
(() => {
  const M = globalThis.Marshal;

  /**
   * The observations in one finished action. Pure, from a snapshot.
   * @returns {{kind: string, name: string, key: string, text: string, data: object}[]}  text is a lang key suffix
   */
  M.observe = (snap, promises = []) => {
    const out = [];
    const add = (kind, name, key, text, data) => { if (kind && !out.some((o) => o.kind === kind && o.key === key)) out.push({ kind, name, key, text, data }); };
    const landed = (t) => (snap.hasAttack ? t.hit === true : true);
    if (snap.actor?.playerOwned) {
      // A hero acts on a creature: what its hide shrugged off, and what it cannot suffer.
      for (const t of snap.targets ?? []) {
        if (t.playerOwned || !landed(t)) continue;
        for (const type of snap.damageTypes ?? []) {
          if ((t.di ?? []).includes(type)) add(t.kind, t.kindName, `di:${type}`, "Immune", { type });
          else if ((t.dr ?? []).includes(type)) add(t.kind, t.kindName, `dr:${type}`, "Resists", { type });
          else if ((t.dv ?? []).includes(type)) add(t.kind, t.kindName, `dv:${type}`, "Weak", { type });
        }
        for (const p of promises) {
          const failed = p.gate !== "save" || t.saved === false;
          if (failed && (t.immune ?? []).includes(p.condition)) add(t.kind, t.kindName, `ci:${p.condition}`, "Cannot", { condition: p.condition });
        }
      }
    } else if (snap.actor?.kind) {
      // A creature acts on a hero: what it did to them.
      for (const t of snap.targets ?? []) {
        if (!t.playerOwned) continue;
        for (const p of promises) if ((t.has ?? []).includes(p.condition) && landed(t)) add(snap.actor.kind, snap.actor.kindName, `inflicts:${snap.item.name}:${p.condition}`, "Inflicts", { item: snap.item.name, condition: p.condition });
      }
    }
    return out;
  };

  /** File observations. Pure: the record in, the new record and the lines that are new out. */
  M.seenAdd = (record, observations, at = Date.now()) => {
    const next = foundry.utils.deepClone(record ?? {});
    const fresh = [];
    for (const o of observations ?? []) {
      const kind = (next[o.kind] ??= { name: o.name, lines: [] });
      kind.name = o.name;
      if (kind.lines.some((l) => l.key === o.key)) continue;
      const line = { key: o.key, text: o.text, data: o.data, at, struck: false };
      kind.lines.push(line);
      fresh.push({ ...line, kind: o.kind, name: o.name });
    }
    return { record: next, fresh };
  };

  M.seenMark = (record, kind, key, struck) => {
    const next = foundry.utils.deepClone(record ?? {});
    const line = next[kind]?.lines?.find((l) => l.key === key);
    if (line) line.struck = !!struck;
    return next;
  };

  /** The sentence for a line, as a player would read it. */
  M.seenWords = (line) => {
    const d = { ...line.data };
    if (d.type) d.type = (globalThis.CONFIG?.DND5E?.damageTypes?.[d.type]?.label ?? d.type);
    if (d.condition) d.condition = M.conditionName(d.condition).toLowerCase();
    const s = M.t(`MARSHAL.Seen.${line.text}`, d);
    return s.charAt(0).toUpperCase() + s.slice(1);
  };

  M.seenView = (record) => {
    const kinds = Object.entries(record ?? {}).map(([id, k]) => ({ id, name: k.name, lines: (k.lines ?? []).map((l) => ({ ...l, kind: id, words: M.seenWords(l) })) })).filter((k) => k.lines.length).sort((a, b) => a.name.localeCompare(b.name));
    return { kinds, empty: !kinds.length };
  };

  // ---- world side ----
  M.seen = () => { try { return game.settings.get(M.ID, "seen") ?? {}; } catch { return {}; } };
  const bestiary = () => {
    const B = globalThis.Bestiary;
    return game.modules.get("the-bestiary")?.active && typeof B?.op === "function" && typeof B?.kindNamed === "function" && typeof B?.getBook === "function" ? B : null;
  };
  /** Hand a line to Bestiary, only onto a page it already has: Marshal never makes a page, so nothing unmet is named. */
  const toBestiary = async (name, words) => {
    const B = bestiary();
    if (!B || !M.setting("tellBestiary")) return false;
    try {
      if (!B.kindNamed(B.getBook(), name)) return false;
      await B.op({ kind: "import", entries: [{ name, lore: { folk: [words] } }] });
      return true;
    } catch (err) { console.warn("Marshal | Bestiary", err); return false; }
  };
  /** Take a struck line back out of Bestiary's page. */
  const fromBestiary = async (name, words) => {
    const B = bestiary();
    if (!B) return;
    try {
      const k = B.kindNamed(B.getBook(), name);
      const have = k?.lore?.folk ?? [];
      if (!have.includes(words)) return;
      await B.op({ kind: "import", replace: true, entries: [{ name, lore: { folk: have.filter((l) => l !== words) } }] });
    } catch (err) { console.warn("Marshal | Bestiary", err); }
  };

  /** From the watcher, on the active GM. */
  M.noteSeen = async (snap, promises) => {
    if (!M.setting("noteSeen")) return;
    const { record, fresh } = M.seenAdd(M.seen(), M.observe(snap, promises));
    if (!fresh.length) return;
    await game.settings.set(M.ID, "seen", record);
    for (const line of fresh) await toBestiary(line.name, M.seenWords(line));
    Hooks.callAll("marshal.observed", fresh.map((l) => ({ ...l, words: M.seenWords(l) })));
    M.seenWindow?.rendered && M.seenWindow.render();
  };

  const api = globalThis.foundry?.applications?.api;
  if (!api?.ApplicationV2) return;
  const { ApplicationV2, HandlebarsApplicationMixin } = api;

  class SeenWindow extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "the-marshal-seen", tag: "div", classes: ["the-marshal", "mar-window"],
      window: { title: "MARSHAL.Seen.Title", icon: "fa-solid fa-eye", resizable: true },
      position: { width: 460, height: 520 },
      actions: { strike: SeenWindow.#onStrike, restore: SeenWindow.#onRestore }
    };
    static PARTS = { body: { template: "modules/the-marshal/templates/seen.hbs", scrollable: [""] } };
    async _prepareContext() { return { ...M.seenView(M.seen()), bestiary: !!bestiary() && !!M.setting("tellBestiary") }; }
    static async #set(target, struck) {
      const { kind, key } = target.dataset;
      const before = M.seen();
      const line = before[kind]?.lines?.find((l) => l.key === key);
      if (!line) return;
      await game.settings.set(M.ID, "seen", M.seenMark(before, kind, key, struck));
      if (struck) await fromBestiary(before[kind].name, M.seenWords(line));
      else await toBestiary(before[kind].name, M.seenWords(line));
      this.render();
    }
    // 0.18.1: one press at a time per line (a double click told Bestiary twice), with a plain message if it fails.
    static async #onStrike(event, target) { await M.press(`seen.${target.dataset.kind}.${target.dataset.key}`, () => SeenWindow.#set.call(this, target, true)); }
    static async #onRestore(event, target) { await M.press(`seen.${target.dataset.kind}.${target.dataset.key}`, () => SeenWindow.#set.call(this, target, false)); }
  }
  M.SeenWindow = SeenWindow;
  M.openSeen = () => { M.seenWindow ??= new SeenWindow(); M.seenWindow.render({ force: true }); return M.seenWindow; };
})();
