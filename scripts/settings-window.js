globalThis.Marshal ??= {};

// 0.18.0: Marshal's own settings window. Foundry's Configure Settings used to list some thirty switches; now it shows one
// button that opens this window: How much Marshal says as one choice at the top, every switch below under a few headings,
// each folded until opened. The window reads and writes the very same setting keys, so no saved value changes.
(() => {
  const M = globalThis.Marshal;
  const PRESETS = ["quiet", "light", "standard", "everything", "custom"];
  const has = (k) => { try { return !!globalThis.game?.i18n?.has?.(k); } catch { return false; } };

  /** Every key the window shows: the preset, then each group's switches. */
  M.windowKeys = () => ["chatter", ...M.WINDOW_GROUPS.flatMap((g) => g.keys)];
  /** What the window shows now: each key's saved value (or its default). */
  M.settingsValues = () => Object.fromEntries(M.windowKeys().map((k) => [k, M.setting(k)]));
  const kindOf = (cfg) => (cfg.type === Boolean ? "bool" : cfg.choices ? "choice" : "text");

  /** The window's context from the values. Pure apart from M.t. */
  M.settingsView = (values = {}) => {
    const preset = PRESETS.includes(values.chatter) ? values.chatter : "custom";
    const presets = PRESETS.map((key) => ({ key, label: M.t(`MARSHAL.Settings.chatter.${key}`), line: M.t(`MARSHAL.Win.Preset.${key}`), checked: key === preset }));
    const groups = M.WINDOW_GROUPS.map((g) => {
      const rows = g.keys.map((key) => {
        const cfg = M.SETTINGS[key];
        const kind = kindOf(cfg);
        const value = values[key] ?? cfg.default;
        const short = has(`MARSHAL.Short.${key}`) ? M.t(`MARSHAL.Short.${key}`) : "";
        return {
          key, kind, bool: kind === "bool", choice: kind === "choice", text: kind === "text",
          label: M.t(cfg.name), short, full: M.t(cfg.hint), value, checked: kind === "bool" && value === true,
          preset: M.CHATTER_KEYS.includes(key),
          choices: kind === "choice" ? Object.entries(cfg.choices).map(([v, label]) => ({ value: v, label: M.t(label), selected: String(v) === String(value) })) : []
        };
      });
      const bools = rows.filter((r) => r.bool);
      return { id: g.id, label: M.t(`MARSHAL.Group.${g.id}`), rows, on: bools.filter((r) => r.checked).length, total: bools.length, count: M.t("MARSHAL.Win.Count", { on: bools.filter((r) => r.checked).length, total: bools.length }) };
    });
    return { presets, groups, lead: M.t("MARSHAL.Win.Lead"), save: M.t("MARSHAL.Win.Save"), eachLabel: M.t("MARSHAL.Win.Each") };
  };

  /**
   * What a submitted form changes: only the keys whose value differs from `current`. A ticked box is true, an unticked
   * one (missing from the form) false. A preset whose switches were then moved by hand is saved as "custom". Pure.
   */
  M.settingsChanges = (form = {}, current = {}) => {
    const next = {};
    for (const key of M.windowKeys()) {
      const cfg = M.SETTINGS[key];
      if (cfg.type === Boolean) next[key] = form[key] === true || form[key] === "on" || form[key] === "true";
      else if (cfg.choices) next[key] = Object.keys(cfg.choices).includes(String(form[key])) ? String(form[key]) : current[key];
      else next[key] = String(form[key] ?? current[key] ?? "").trim();
    }
    if (next.chatter !== "custom" && !M.chatterMatches(next.chatter, next)) next.chatter = "custom";
    return Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== current[k]));
  };

  /** Write the changes: the switches first, then the preset, so the preset's own check never knocks it to custom. */
  M.saveSettingsChanges = async (changes = {}) => {
    const written = [];
    M.chatterApplying = true;
    try {
      for (const [k, v] of Object.entries(changes)) if (k !== "chatter") { await game.settings.set(M.ID, k, v); written.push(k); }
      if ("chatter" in changes) { await game.settings.set(M.ID, "chatter", changes.chatter); written.push("chatter"); }
    } finally { M.chatterApplying = false; }
    return written;
  };

  const api = globalThis.foundry?.applications?.api;
  if (!api?.ApplicationV2) return;
  const { ApplicationV2, HandlebarsApplicationMixin } = api;

  class SettingsWindow extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "the-marshal-settings", tag: "form", classes: ["the-marshal", "mar-window", "mar-settings"],
      window: { title: "MARSHAL.Win.Title", icon: "fa-solid fa-sliders", resizable: true },
      position: { width: 520, height: 640 },
      form: { handler: SettingsWindow.#onSubmit, submitOnChange: false, closeOnSubmit: true }
    };
    static PARTS = { body: { template: "modules/the-marshal/templates/settings.hbs", scrollable: [".mar-set-body"] } };
    async _prepareContext() { return M.settingsView(M.settingsValues()); }
    /** A preset ticks its boxes on the open form; a box moved by hand sets the preset to As set below. */
    _onRender(context, options) {
      super._onRender?.(context, options);
      const root = this.element;
      const count = () => {
        for (const g of root.querySelectorAll("[data-mar-group]")) {
          const boxes = [...g.querySelectorAll('input[type="checkbox"]')];
          const out = g.querySelector(".mar-set-count");
          if (out) out.textContent = M.t("MARSHAL.Win.Count", { on: boxes.filter((b) => b.checked).length, total: boxes.length });
        }
      };
      for (const r of root.querySelectorAll('input[name="chatter"]')) r.addEventListener("change", () => {
        for (const [k, v] of Object.entries(M.chatterPlan(r.value))) { const box = root.querySelector(`input[type="checkbox"][name="${k}"]`); if (box) box.checked = v; }
        count();
      });
      for (const k of M.CHATTER_KEYS) root.querySelector(`input[type="checkbox"][name="${k}"]`)?.addEventListener("change", () => {
        const custom = root.querySelector('input[name="chatter"][value="custom"]');
        if (custom) custom.checked = true;
      });
      root.addEventListener("change", (ev) => { if (ev.target?.type === "checkbox") count(); });
    }
    static async #onSubmit(event, form, formData) {
      const changes = M.settingsChanges(formData?.object ?? {}, M.settingsValues());
      await M.press("settings", () => M.saveSettingsChanges(changes));
    }
  }
  M.SettingsWindow = SettingsWindow;
  M.openSettings = () => { M.settingsWindow ??= new SettingsWindow(); M.settingsWindow.render({ force: true }); return M.settingsWindow; };
})();
