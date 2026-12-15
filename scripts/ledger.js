globalThis.Marshal ??= {};

// The mend list: every action that broke at the table, kept for after the
// session. The list ops are pure (list in, new list out); the window is a
// thin view over the world setting `mendList`.
(() => {
  const M = globalThis.Marshal;
  const KEEP = 200;

  /**
   * File a finding. One entry per (item, condition): a second sighting bumps
   * the count and reopens nothing the GM already dealt with by mending.
   * @returns {{list: object[], entry: object, fresh: boolean}}
   */
  M.listAdd = (list, { key, actor, item, itemUuid, condition, cause, at = Date.now(), ...more }) => {
    const next = (list ?? []).map((e) => ({ ...e }));
    let entry = next.find((e) => e.key === key);
    if (entry) {
      entry.count = (entry.count ?? 1) + 1;
      entry.last = at;
      entry.cause = cause;
      // Struck or mended, then seen again: it is not dealt with after all, so it is back on the list.
      if (entry.done === "struck" || entry.done === "mended") entry.done = null;
      return { list: next, entry, fresh: false };
    }
    entry = { id: M.uid(), key, actor, item, itemUuid, condition, cause, ...more, at, last: at, count: 1, done: null };
    next.unshift(entry);
    return { list: next.slice(0, KEEP), entry, fresh: true };
  };

  /** Mark an entry: done is null (open), "mended", "struck" or "quiet". */
  M.listMark = (list, key, done) => (list ?? []).map((e) => (e.key === key || e.id === key ? { ...e, done } : { ...e }));
  /** Drop everything dealt with, keeping "quiet" ones: those are what Not a fault remembers. */
  M.listClear = (list) => (list ?? []).filter((e) => !e.done || e.done === "quiet");
  /** True when the GM said this item and condition is not a fault. */
  M.listQuiet = (list, key) => (list ?? []).some((e) => e.key === key && e.done === "quiet");
  /** How many times this fault was seen before, 0 when new. */
  M.listSeen = (list, key) => (list ?? []).find((e) => e.key === key)?.count ?? 0;

  /** The window's view of the list: open first, newest first, words ready to print. */
  M.listView = (list) => {
    const row = (e) => ({
      ...e,
      title: M.t("MARSHAL.Mend.Row", { condition: M.conditionName(e.condition) }),
      from: `${e.actor}, ${e.item}`,
      why: M.t(`MARSHAL.Cause.${e.cause}`),
      seen: e.count > 1 ? M.t("MARSHAL.Mend.Seen", { count: e.count }) : M.t("MARSHAL.Mend.SeenOnce"),
      state: e.done === "mended" ? M.t("MARSHAL.Mend.Mended") : e.done === "struck" ? M.t("MARSHAL.Mend.Struck") : e.done === "quiet" ? M.t("MARSHAL.Mend.Quieted") : "",
      canMend: !e.done && M.canMend(e)
    });
    const sorted = [...(list ?? [])].sort((a, b) => (b.last ?? b.at) - (a.last ?? a.at));
    const open = sorted.filter((e) => !e.done).map(row);
    const closed = sorted.filter((e) => e.done).map(row);
    return { open, closed, empty: !open.length && !closed.length, hasClosed: closed.some((e) => e.done !== "quiet") };
  };

  // ---- world side ----
  M.mendList = () => { try { return game.settings.get(M.ID, "mendList") ?? []; } catch { return []; } };
  M.saveMendList = async (list) => { await game.settings.set(M.ID, "mendList", list); M.mendWindow?.rendered && M.mendWindow.render(); };

  const api = globalThis.foundry?.applications?.api;
  if (!api?.ApplicationV2) return;
  const { ApplicationV2, HandlebarsApplicationMixin } = api;

  class MendListWindow extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "the-marshal-mend-list", tag: "div", classes: ["the-marshal", "mar-window"],
      window: { title: "MARSHAL.Mend.Title", icon: "fa-solid fa-clipboard-list", resizable: true },
      position: { width: 460, height: 520 },
      actions: { mend: MendListWindow.#onMend, strike: MendListWindow.#onStrike, restore: MendListWindow.#onRestore, clear: MendListWindow.#onClear, openItem: MendListWindow.#onOpenItem, setup: MendListWindow.#onSetup, dry: MendListWindow.#onDry, seen: MendListWindow.#onSeen, rehearse: MendListWindow.#onRehearse }
    };
    static PARTS = { body: { template: "modules/the-marshal/templates/mend-list.hbs", scrollable: [""] } };
    async _prepareContext() { return M.listView(M.mendList()); }
    static async #onMend(event, target) {
      const entry = M.mendList().find((e) => e.id === target.dataset.id);
      if (!entry) return;
      // 0.18.0: one mend per row however often it is clicked, and a plain message if it fails.
      await M.press(`list.${entry.id}`, async () => {
        const done = await M.mendFromList(entry);
        if (done) await M.saveMendList(M.listMark(M.mendList(), entry.key, "mended"));
      });
    }
    // 0.18.1: Strike, Put back and Clear also go one press at a time, with a plain message if the save fails.
    static async #onStrike(event, target) { await M.press(`list.${target.dataset.id}`, () => M.saveMendList(M.listMark(M.mendList(), target.dataset.id, "struck"))); }
    static async #onRestore(event, target) { await M.press(`list.${target.dataset.id}`, () => M.saveMendList(M.listMark(M.mendList(), target.dataset.id, null))); }
    static async #onClear() { await M.press("list.clear", () => M.saveMendList(M.listClear(M.mendList()))); }
    static async #onOpenItem(event, target) { (await fromUuid(target.dataset.uuid))?.sheet?.render(true); }
    static async #onSetup() { M.showSetup?.({ always: true }); }
    static async #onDry() { M.openDryRun?.(); }
    static async #onSeen() { M.openSeen?.(); }
    static async #onRehearse() { M.openRehearsal?.(); }
  }
  M.MendListWindow = MendListWindow;
  M.openMendList = () => { M.mendWindow ??= new MendListWindow(); M.mendWindow.render({ force: true }); return M.mendWindow; };
})();
