globalThis.Marshal ??= {};

// 0.41.0: orders on an Epic Roll. Write what a failure costs in the roll's custom label ("Rockfall: 8d6 bludgeoning, half,
// prone") or name a spell or feature ("Fireball 5"), and as the roll ends Marshal deals it: damage by who passed, conditions
// on who failed, one private card with Undo. Works on the Epic Rolls 5e module (theripper93); without it nothing here runs.
(() => {
  const M = globalThis.Marshal;

  // ---- reading the label ----
  const NUMBER = { a: 1, an: 1, one: 1, two: 2, three: 3, ten: 10 };
  /** "for 1 minute", "1 round", "for ten rounds" as an effect duration, else null. Pure. */
  M.epicSpan = (text) => {
    const m = /\b(?:for )?(\d+|a|an|one|two|three|ten) (round|minute|min|hour)s?\b/i.exec(String(text ?? ""));
    if (!m) return null;
    const n = NUMBER[m[1].toLowerCase()] ?? Number(m[1]);
    const unit = m[2].toLowerCase();
    return unit === "round" ? { rounds: n } : { seconds: n * (unit === "hour" ? 3600 : 60) };
  };

  const HALF = /^(?:save (?:for )?half|half(?: damage)?(?: (?:on|if|with) (?:a |an )?(?:success(?:ful)?(?: save)?|save|saved|pass(?:ed)?))?|1\/2)$/;
  const NONE = /^(?:(?:no|none|nothing|no damage|negates?)(?: (?:on|if) (?:a )?(?:success|save|saved|pass))?|save negates)$/;
  const FULL = /^(?:full|full damage)(?: (?:on|either way|always).*)?$/;

  /**
   * The parts of an order: damage, what a pass takes, conditions. Pure.
   * @returns {{damage: {formula, type}[], onSave: "half"|"none"|"full", conditions: {id, duration}[], unread: string[]}}
   */
  M.epicParts = (text) => {
    const types = M.DAMAGE_TYPES.join("|");
    const conds = [...M.CONDITIONS, "paralysed"].join("|");
    const out = { damage: [], onSave: "none", conditions: [], unread: [] };
    const bits = String(text ?? "").toLowerCase().replace(/[.!]+$/, "")
      // "8d6 fire + 2d4 poison" is two parts; "8d6 + 3 fire" is one.
      .replace(new RegExp(`\\b(${types})( damage)?\\s*(?:\\+|plus)\\s*(?=\\d)`, "g"), "$1,")
      .split(/\s*(?:[,;]|\band\b)\s*/).map((b) => b.trim()).filter(Boolean);
    for (const bit of bits) {
      const d = new RegExp(`^((?:\\d*d\\d+|\\d+)(?:\\s*[+-]\\s*(?:\\d*d\\d+|\\d+))*)\\s+(?:points? of )?(${types})(?: damage)?(?:\\s+(half.*|save half))?$`).exec(bit);
      if (d) { out.damage.push({ formula: d[1].replace(/\s+/g, ""), type: d[2] }); if (d[3]) out.onSave = "half"; continue; }
      if (HALF.test(bit)) { out.onSave = "half"; continue; }
      if (FULL.test(bit)) { out.onSave = "full"; continue; }
      if (NONE.test(bit)) continue;
      const c = new RegExp(`^(?:(?:is|are|be|knocked|falls?|becomes?|or be) )*(${conds})(?: condition)?((?:\\s+(?:for )?(?:\\d+|a|an|one|two|three|ten) (?:round|minute|min|hour)s?)?)$`).exec(bit);
      if (c) { out.conditions.push({ id: c[1] === "paralysed" ? "paralyzed" : c[1], duration: M.epicSpan(c[2]) }); continue; }
      out.unread.push(bit);
    }
    return out;
  };

  /** "Fireball 5", "Fireball at 5th level", "level 5 Fireball" -> { name, level }. Pure. */
  M.epicNameLevel = (text) => {
    const s = String(text ?? "").trim();
    const a = /^(.+?)[,\s]+(?:\(?(?:at |cast at )?(?:level )?([1-9])(?:st|nd|rd|th)?(?: level)?\)?)$/i.exec(s);
    if (a) return { name: a[1].trim(), level: Number(a[2]) };
    const b = /^(?:level )?([1-9])(?:st|nd|rd|th)?(?:[- ]level)? (.+)$/i.exec(s);
    if (b) return { name: b[2].trim(), level: Number(b[1]) };
    return { name: s, level: null };
  };

  /** The GM's own names: "Rockfall = 4d10 bludgeoning, half, prone; Web = restrained" -> Map(lower name -> {name, text}). Pure. */
  M.epicSaved = (text) => {
    const out = new Map();
    for (const row of String(text ?? "").split(/[;\n]+/)) {
      const at = row.indexOf("=");
      if (at < 1) continue;
      const name = row.slice(0, at).trim(), order = row.slice(at + 1).trim();
      if (name && order) out.set(name.toLowerCase(), { name, text: order });
    }
    return out;
  };

  /**
   * What a label asks for. Pure.
   *   { kind: "order", title, order }   something to deal
   *   { kind: "unread", title, unread } dice or damage in it, and a part nobody can read: nothing is dealt, the GM is told
   *   { kind: "name", title }           no order in it: a title, or a spell or feature to look up
   * A label whose only sense is one stray condition word among others ("Do not fall prone") is a title.
   */
  M.epicOrder = (label, saved = new Map()) => {
    const text = String(label ?? "").trim();
    if (!text) return null;
    const own = saved.get(text.toLowerCase());
    if (own) {
      const order = M.epicParts(own.text);
      return order.unread.length || !(order.damage.length || order.conditions.length) ? { kind: "unread", title: own.name, unread: order.unread.length ? order.unread : [own.text] } : { kind: "order", title: own.name, order };
    }
    const colon = /^([^:=]{1,80})[:=]\s*(.+)$/.exec(text);
    const title = colon ? colon[1].trim() : "", body = colon ? colon[2] : text;
    const order = M.epicParts(body);
    const has = order.damage.length || order.conditions.length;
    if (has && !order.unread.length) return { kind: "order", title, order };
    const meant = order.damage.length || /\d*d\d+/i.test(body) || (colon && order.conditions.length);
    if (meant) return { kind: "unread", title, unread: order.unread };
    return { kind: "name", title: text };
  };

  // ---- the world side: names, damage, conditions ----
  const conditionsOf = (html) => M.promisedConditions(html).filter((c) => !c.qualified && c.gate !== "hit");
  const saveActivity = (item) => {
    const all = [...(item?.system?.activities ?? [])];
    return all.find((a) => a.type === "save") ?? all.find((a) => a.type === "damage") ?? null;
  };
  /** What one spell or feature does to those who fail: read from its own save action, then its text. Null when it has nothing to deal. */
  M.epicFromItem = (item, level = null) => {
    const act = saveActivity(item);
    if (!act) return null;
    const base = Number(item.system?.level) || 0;
    const scaling = level && base ? Math.max(0, level - base) : 0;
    let damage = [];
    try {
      const cfg = act.getDamageConfig?.({ scaling }) ?? { rolls: [] };
      damage = (cfg.rolls ?? []).filter((r) => r.parts?.length).map((r) => ({ formula: Roll.replaceFormulaData(r.parts.join(" + "), r.data ?? {}, { missing: "0" }), type: r.options?.type ?? "" }));
    } catch (err) { console.warn("Marshal | epic damage", err); }
    const effects = [...(act.effects ?? [])].filter((e) => e.effect).map((e) => ({ uuid: e.effect.uuid, name: e.effect.name, onSave: !!e.onSave, statuses: M.effectStatuses(e.effect) }));
    const given = new Set(effects.flatMap((e) => e.statuses));
    const conditions = conditionsOf(item.system?.description?.value).filter((c) => !given.has(c.condition)).map((c) => ({ id: c.condition, duration: Object.keys(M.durationOf(c.phrase) ?? {}).length ? M.durationOf(c.phrase) : null }));
    if (!damage.length && !effects.length && !conditions.length) return null;
    const onSave = act.type === "save" ? act.damage?.onSave || "none" : "none";
    return { damage, onSave, conditions, effects, unread: [], item: item.uuid };
  };
  /** Find a spell or feature by name: on the creatures of this scene, among the world's items, then the spell compendiums. */
  M.epicFind = async (label) => {
    const { name, level } = M.epicNameLevel(label);
    const tries = level ? [{ name: label, level: null }, { name, level }] : [{ name, level }];
    for (const want of tries) {
      const key = want.name.trim().toLowerCase();
      const is = (i) => i?.name?.trim().toLowerCase() === key;
      const near = [...(canvas?.tokens?.controlled ?? []), ...(canvas?.tokens?.placeables ?? [])];
      for (const t of near) for (const item of t.actor?.items ?? []) if (is(item)) { const order = M.epicFromItem(item, want.level); if (order) return { title: item.name, order }; }
      for (const item of game.items ?? []) if (is(item)) { const order = M.epicFromItem(item, want.level); if (order) return { title: item.name, order }; }
      for (const pack of game.packs ?? []) {
        if (pack.documentName !== "Item") continue;
        const hit = [...(pack.index ?? [])].find((i) => i.type === "spell" && is(i));
        if (!hit) continue;
        const item = await pack.getDocument(hit._id).catch(() => null);
        const order = item && M.epicFromItem(item, want.level);
        if (order) return { title: item.name, order };
      }
    }
    return null;
  };

  /** What share of the damage one roller takes. Evasion turns half into nothing, and a failure into half, on Dexterity saves. Pure. */
  M.epicShare = ({ passed, onSave = "none", evasion = false }) => {
    if (evasion && onSave === "half") return passed ? 0 : 0.5;
    if (!passed) return 1;
    return onSave === "full" ? 1 : onSave === "half" ? 0.5 : 0;
  };
  /** Does Evasion count for this actor and roll? */
  M.epicEvasion = (actor, type) => type === "save.dex" && !actor?.statuses?.has?.("incapacitated") && [...(actor?.items ?? [])].some((i) => /^evasion$/i.test(i.name?.trim() ?? ""));

  /** Hit points now, after taking back what this card did, kept within 0..max. Pure. */
  M.epicGiveBack = (hp, { hp: lost = 0, temp = 0 } = {}) => ({
    value: Math.min(Math.max(Number(hp?.max) || 0, Number(hp?.value) || 0), (Number(hp?.value) || 0) + lost),
    temp: Math.max(0, (Number(hp?.temp) || 0) + temp)
  });

  const immuneTo = (actor, id) => !!actor?.system?.traits?.ci?.value?.has?.(id);
  /** Put one condition on an actor: { made } for Undo, or why it did not go on. */
  const giveCondition = async (actor, { id, duration }) => {
    if (immuneTo(actor, id)) return { immune: true };
    if (actor.statuses?.has?.(id)) return { already: true };
    const Effect = ActiveEffect.implementation ?? ActiveEffect;
    const effect = await Effect.fromStatusEffect(id);
    if (duration) effect.updateSource({ duration });
    const made = await Effect.create(effect, { parent: actor, keepId: true });
    return made ? { made: { actorUuid: actor.uuid, effectId: made.id } } : {};
  };
  const giveEffect = async (actor, ref) => {
    const source = await fromUuid(ref.uuid);
    if (!source) return {};
    if (ref.statuses?.length && ref.statuses.every((s) => immuneTo(actor, s))) return { immune: true };
    const data = source.toObject();
    delete data._id;
    const [made] = await actor.createEmbeddedDocuments("ActiveEffect", [{ ...data, disabled: false, transfer: false, origin: source.uuid }]);
    return made ? { made: { actorUuid: actor.uuid, effectId: made.id } } : {};
  };

  /** Deal a card's order to its rows. Each row keeps what it lost and what was put on it, for Undo. */
  M.epicDeal = async (data) => {
    const rows = [];
    for (const row of data.rows) {
      const actor = await fromUuid(row.uuid);
      const out = { ...row, dealt: 0, back: { hp: 0, temp: 0 }, given: [], got: [], immune: [] };
      rows.push(out);
      if (!actor) continue;
      try {
        const share = M.epicShare({ passed: row.passed, onSave: data.order.onSave, evasion: row.evasion });
        if (data.damage.length && share > 0) {
          const read = () => { const h = actor.system?.attributes?.hp ?? {}; return { value: Number(h.value) || 0, temp: Number(h.temp) || 0 }; };
          const before = read();
          await actor.applyDamage(data.damage.map((d) => ({ value: d.total, type: d.type, properties: new Set(data.order.item ? ["mgc"] : []) })), { multiplier: share });
          const after = read();
          out.back = { hp: before.value - after.value, temp: before.temp - after.temp };
          out.dealt = Math.max(0, out.back.hp + out.back.temp);
        }
        for (const e of data.order.effects ?? []) if (!row.passed || e.onSave) {
          const r = await giveEffect(actor, e);
          if (r.made) { out.given.push(r.made); out.got.push(e.name); } else if (r.immune) out.immune.push(e.name);
        }
        if (!row.passed) for (const c of data.order.conditions ?? []) {
          const r = await giveCondition(actor, c);
          if (r.made) { out.given.push(r.made); out.got.push(M.conditionName(c.id)); } else if (r.immune) out.immune.push(M.conditionName(c.id));
        }
      } catch (err) { out.failed = true; console.warn("Marshal | epic roll", err); }
    }
    return { ...data, rows, state: "done" };
  };
  M.epicUndo = async (data) => {
    for (const row of data.rows) {
      const actor = await fromUuid(row.uuid);
      if (!actor) continue;
      await M.undoApply(row.given);
      if (row.back?.hp || row.back?.temp) {
        const next = M.epicGiveBack(actor.system.attributes.hp, row.back);
        await actor.update({ "system.attributes.hp.value": next.value, "system.attributes.hp.temp": next.temp });
      }
    }
    return { ...data, state: "undone", rows: data.rows.map(({ uuid, name, value, passed, evasion }) => ({ uuid, name, value, passed, evasion })) };
  };

  // ---- the card ----
  M.epicRowWords = (row, data) => {
    if (row.failed) return M.t("MARSHAL.Epic.RowTrouble");
    if (data.state !== "done") return "";
    const said = [];
    if (data.damage.length) said.push(M.t("MARSHAL.Epic.RowDamage", { n: row.dealt ?? 0 }));
    if (row.got?.length) said.push(row.got.join(", ").toLowerCase());
    if (row.immune?.length) said.push(M.t("MARSHAL.Epic.RowImmune", { what: row.immune.join(", ").toLowerCase() }));
    if (row.evasion && data.order.onSave === "half") said.push(M.t("MARSHAL.Epic.RowEvasion"));
    return said.join("; ");
  };
  M.epicCard = (data) => {
    const e = M.escape;
    const dice = data.damage.map((d) => `${d.total} ${d.type}`.trim()).join(" + ");
    const line = [dice ? M.t("MARSHAL.Epic.Dealt", { dice }) : "", dice && data.order.onSave === "half" ? M.t("MARSHAL.Epic.Half") : ""].filter(Boolean).join(" ");
    const rows = data.rows.map((r) => {
      const words = M.epicRowWords(r, data);
      return `<li><b>${e(r.name)}</b> <span class="mar-d">${e(M.t(r.passed ? "MARSHAL.Epic.Passed" : "MARSHAL.Epic.Failed", { n: r.value }))}</span>${words ? ` ${e(words)}` : ""}</li>`;
    }).join("");
    const button = data.state === "done" ? ["undo", "MARSHAL.Do.Undo", ""] : ["apply", data.state === "undone" ? "MARSHAL.Epic.Again" : "MARSHAL.Epic.Apply", " mar-main ck-main"];
    return M.frame({ cls: "mar-epic", kicker: M.t("MARSHAL.Epic.Kicker", { dc: data.dc }), title: data.title || M.t("MARSHAL.Epic.Title"),
      body: `${line ? `<p class="mar-why">${e(line)}</p>` : ""}<ul class="mar-lines">${rows}</ul>${data.state === "undone" ? `<p class="mar-said">${e(M.t("MARSHAL.Epic.Undone"))}</p>` : ""}<div class="mar-btns"><button type="button" class="mar-btn ck-btn${button[2]}" data-mar-epic="${button[0]}">${e(M.t(button[1]))}</button></div>` });
  };
  /** Apply or Undo on the card. */
  M.onEpicButton = async (message, what) => {
    const data = message.getFlag(M.ID, "epic");
    if (!game.user.isGM || !data || (what === "undo") !== (data.state === "done")) return;
    const next = what === "undo" ? await M.epicUndo(data) : await M.epicDeal(data);
    await message.update({ content: M.epicCard(next), [`flags.${M.ID}.epic`]: next });
  };

  // ---- the roll itself ----
  const tell = (key, data) => globalThis.ui?.notifications?.warn?.(M.t(key, data));
  /** Who rolled and how it went. A result that says success itself (Epic Rolls 7) is believed; else the total against the DC. Pure. */
  M.epicRows = (er, dc) => (er?.actors ?? []).filter((a) => a && Number.isFinite(Number(er._results?.[a.uuid]))).map((a) => {
    const value = Number(er._results[a.uuid]);
    const said = er._rolls?.[a.uuid]?.success;
    return { uuid: a.uuid, name: a.token?.name ?? a.name, value, passed: typeof said === "boolean" ? said : value >= dc, evasion: M.epicEvasion(a, er.type) };
  });

  /** On the active GM's screen, as an Epic Roll ends with every number in. */
  M.onEpicEnd = async (er) => {
    const label = er?.rollData?.marshal?.order;
    const mode = M.setting("epicOrders");
    if (!label || mode === "off" || !game.users.activeGM?.isSelf) return;
    const read = M.epicOrder(label, M.epicSaved(M.setting("epicNames")));
    if (!read) return;
    if (read.kind === "unread") { tell("MARSHAL.Epic.Unread", { what: read.unread.join(", ") || label }); return; }
    const found = read.kind === "order" ? read : await M.epicFind(label);
    if (!found) return; // a plain title
    const raw = er.rollOptions?.DC;
    const dc = raw === "" || raw === null || raw === undefined ? NaN : Number(raw);
    if (er.contestants?.length || !Number.isFinite(dc)) { tell("MARSHAL.Epic.NoDc", { name: found.title || label }); return; }
    const rows = M.epicRows(er, dc);
    if (!rows.length) return;
    const damage = [];
    const rolls = [];
    const wanted = rows.some((r) => M.epicShare({ passed: r.passed, onSave: found.order.onSave, evasion: r.evasion }) > 0);
    if (wanted) for (const d of found.order.damage) {
      const roll = await new Roll(d.formula).evaluate();
      rolls.push(roll);
      damage.push({ type: d.type, total: roll.total, formula: d.formula });
    }
    const secret = er.rollOptions?.blindRoll || er.rollOptions?.privateRoll;
    const gms = game.users.filter((u) => u.isGM).map((u) => u.id);
    // The dice go to the table, as the banner did; a blind roll keeps them with the GM.
    if (rolls.length) await ChatMessage.create({ rolls, sound: CONFIG.sounds?.dice, speaker: { alias: found.title || M.t("MARSHAL.Epic.Title") }, flavor: M.escape(damage.map((d) => d.type).filter(Boolean).join(", ")), ...(secret ? { whisper: gms } : {}) });
    let data = { title: found.title, dc, order: found.order, damage, rows, state: "ready" };
    if (mode !== "ask") data = await M.epicDeal(data);
    await ChatMessage.create({ content: M.epicCard(data), whisper: gms, speaker: { alias: M.t("MARSHAL.Title") }, flags: { [M.ID]: { epic: data } } });
  };

  /**
   * Before a banner opens: the order leaves the label, so the players read "Rockfall", not its dice. The request's own object is
   * left alone (Epic Rolls keeps it for its recent rolls). Pure over the request.
   */
  M.epicDress = (rollData, saved = new Map()) => {
    const label = rollData?.options?.customLabel;
    if (!label || rollData.marshal) return rollData;
    const read = M.epicOrder(label, saved);
    const title = read?.kind === "name" ? label : read?.title ?? "";
    return { ...rollData, marshal: { order: label }, options: { ...rollData.options, customLabel: title } };
  };

  /** Stand in front of Epic Rolls: dress the label as a banner opens, deal as it ends. Every screen, once. */
  M.epicReady = () => {
    const Epic = globalThis.ui?.EpicRolls5e?.EpicRoll;
    const proto = Epic?.prototype;
    if (!proto?.init || !proto.resolveRoll || proto.marshalDressed) return false;
    proto.marshalDressed = true;
    const init = proto.init, resolve = proto.resolveRoll;
    proto.init = function (...args) {
      try { if (M.setting("epicOrders") !== "off") this.rollData = M.epicDress(this.rollData, M.epicSaved(M.setting("epicNames"))); } catch (err) { console.warn("Marshal | epic label", err); }
      return init.apply(this, args);
    };
    proto.resolveRoll = function (abort, ...rest) {
      const out = resolve.call(this, abort, ...rest);
      if (!abort) M.guard("epic", M.onEpicEnd)(this);
      return out;
    };
    return true;
  };
})();
