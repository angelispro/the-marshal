globalThis.Marshal ??= {};

// The trace. Pure: a snapshot of one finished action in, one finding per
// (promised condition, target) out. A finding walks the action step by step
// and names the first step that broke.
//
// Snapshot shape (built by watch.js from a midi-qol workflow):
//   { item: {name, uuid}, actor: {name}, hasAttack, attackTotal, dc, ability,
//     autoEffects: boolean,                      midi applies item effects by itself
//     effects: [{id, name, statuses: [], linked}] the item's effects; linked = offered by the activity that ran
//     targets: [{name, uuid, ac, hit, saved, saveTotal, immune: [], has: []}] }
//   hit: true | false | null (no attack roll). saved: true | false | null (no save rolled).
(() => {
  const M = globalThis.Marshal;

  /** Causes that are a fault in the item or the table's setup, in the order the card explains them. */
  M.CAUSES = ["no-save", "no-effect", "not-linked", "auto-off", "immune", "unknown"];
  /** What the GM can do about each cause. */
  M.FIXES = {
    "no-save": ["apply"],
    "no-effect": ["apply", "mend"],
    "not-linked": ["apply", "mend"],
    "auto-off": ["apply"],
    "immune": [],
    "unknown": ["apply"]
  };

  /** Can Marshal mend this? A missing save only when the text gives both the DC and the ability. Pure. */
  M.canMend = ({ cause, dc, ability, recharge }) => cause === "no-effect" || cause === "not-linked" || cause === "no-uses" || (cause === "no-save" && Number(dc) > 0 && !!ability) || (cause === "no-recharge" && Number(recharge) >= 2);

  /**
   * One finding for one promise on one target, or null when nothing went wrong
   * (a miss, a made save, or the condition is on the target).
   */
  M.traceOne = (snap, promise, target) => {
    const steps = [];
    const push = (key, state, data = {}) => steps.push({ key, state, ...data });
    const cond = promise.condition;
    const finish = (cause) => {
      // Every step after the broken one is shown as not reached.
      const order = ["hit", "save", "effect", "landed"];
      const have = new Set(steps.map((s) => s.key));
      for (const key of order) {
        if (have.has(key)) continue;
        if (key === "hit" && !snap.hasAttack) continue;
        if (key === "save" && promise.gate !== "save") continue;
        steps.push({ key, state: "skip" });
      }
      steps.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
      const broke = steps.findIndex((s) => s.state === "bad" || s.state === "info");
      return {
        condition: cond, cause, fault: cause !== "immune", qualified: !!promise.qualified, phrase: promise.phrase,
        target: { name: target.name, uuid: target.uuid }, steps, brokeAt: broke + 1, of: steps.length,
        dc: promise.dc ?? null, ability: promise.ability ?? null, repeat: promise.repeat ?? null, escapeDc: promise.escapeDc ?? null,
        fixes: M.canMend({ cause, dc: promise.dc, ability: promise.ability }) ? ["apply", "mend"] : (M.FIXES[cause] ?? []).filter((f) => f !== "mend")
      };
    };

    if (snap.hasAttack) {
      if (target.hit === false) return null;
      if (target.hit === true) push("hit", "ok", { total: snap.attackTotal ?? null, ac: target.ac ?? null });
    }
    if (promise.gate === "save") {
      if (target.saved === true) return null;
      if (target.saved === null || target.saved === undefined) { push("save", "bad", { none: true }); return finish("no-save"); }
      push("save", "ok", { total: target.saveTotal ?? null, dc: snap.dc ?? promise.dc ?? null, ability: snap.ability ?? promise.ability ?? null });
    }
    if ((target.has ?? []).includes(cond)) return null;
    if ((target.immune ?? []).includes(cond)) {
      const carried = (snap.effects ?? []).some((e) => (e.statuses ?? []).includes(cond));
      push("effect", carried ? "ok" : "skip");
      push("landed", "info", { immune: true });
      return finish("immune");
    }
    const carrying = (snap.effects ?? []).filter((e) => (e.statuses ?? []).includes(cond));
    if (!carrying.length) { push("effect", "bad", { none: true }); return finish("no-effect"); }
    if (!carrying.some((e) => e.linked)) { push("effect", "bad", { unlinked: true, effect: carrying[0].name }); return finish("not-linked"); }
    push("effect", "ok", { effect: carrying.find((e) => e.linked).name });
    if (snap.autoEffects === false) { push("landed", "bad", { autoOff: true }); return finish("auto-off"); }
    push("landed", "bad", {});
    return finish("unknown");
  };

  /** Every finding for a snapshot: promises read from the text, crossed with the targets. */
  M.trace = (snap, promises) => {
    const out = [];
    for (const promise of promises ?? []) {
      for (const target of snap.targets ?? []) {
        const finding = M.traceOne(snap, promise, target);
        if (finding) out.push(finding);
      }
    }
    return out;
  };

  /**
   * The findings worth telling the GM about. Stays quiet where Marshal
   * cannot know: saves midi was told not to check, and a save the item keeps
   * as a separate action that simply has not been used yet.
   */
  M.judge = (snap, promises) => {
    const fair = (promises ?? []).filter((p) => {
      if (p.gate !== "save") return true;
      if (snap.savesUnchecked) return false;
      if (!snap.ranSave && snap.itemHasSave) return false;
      return true;
    });
    return M.trace(snap, fair);
  };

  /** One card per (condition, cause): the first target's trace, with every target it covers. */
  M.groupFindings = (findings) => {
    const groups = new Map();
    for (const f of findings ?? []) {
      const key = `${f.condition}|${f.cause}`;
      const g = groups.get(key);
      if (g) g.targets.push(f.target);
      else groups.set(key, { finding: f, targets: [f.target] });
    }
    return [...groups.values()];
  };

  /** "Leif", "Leif and Hagen", "Leif and 2 more". */
  M.namesOf = (targets) => {
    const names = (targets ?? []).map((t) => t.name);
    if (names.length <= 1) return names[0] ?? "";
    if (names.length === 2) return `${names[0]} and ${names[1]}`;
    return `${names[0]} and ${names.length - 1} more`;
  };

  /** "for 1 minute" as an effect duration; empty when the text gives none Marshal trusts. */
  M.durationOf = (phrase) => {
    const low = String(phrase ?? "").toLowerCase();
    const span = /\bfor (\d+|a|an|one) (round|minute|hour|day)s?\b/.exec(low);
    if (span) {
      const n = /^\d+$/.test(span[1]) ? Number(span[1]) : 1;
      if (span[2] === "round") return { rounds: n };
      return { seconds: n * { minute: 60, hour: 3600, day: 86400 }[span[2]] };
    }
    if (/\buntil the (?:end|start) of (?:its|their|the target's|your|the \w+'s) next turn\b/.test(low)) return { rounds: 1 };
    return {};
  };

  /**
   * What a mended effect carries beyond the condition, so it ends the way the text says. Pure.
   * A repeat save becomes midi-qol's own over-time save (a made save removes the effect); an escape DC is written on the effect.
   */
  M.effectExtras = ({ condition, repeat, dc, ability, escapeDc }) => {
    const out = { changes: [], description: "" };
    if (repeat && Number(dc) > 0 && ability) {
      const label = String(condition).charAt(0).toUpperCase() + String(condition).slice(1);
      out.changes.push({ key: "flags.midi-qol.OverTime", mode: 5, value: `turn=${repeat},saveAbility=${ability},saveDC=${dc},label=${label}`, priority: 20 });
    }
    if (Number(escapeDc) > 0) out.description = `Escape DC ${escapeDc}.`;
    return out;
  };

  /**
   * What mending writes. Pure: the item's source data in, the documents to
   * create and the activity update out, plus what Undo needs.
   * @param {object} itemData   item.toObject()
   * @param {object} o          { activityId, condition, cause, effectId, name, img, duration }
   * @returns {null | { create: object|null, activityId: string, effects: object[], before: object[], effectId: string, linkedOnly: boolean }}
   */
  M.mendPlan = (itemData, { activityId, condition, cause, effectId, name, img, duration = {}, changes = [], description = "" }) => {
    const activity = itemData?.system?.activities?.[activityId];
    if (!activity) return null;
    const before = (activity.effects ?? []).map((e) => ({ ...e }));
    const entry = (id) => (activity.type === "save" ? { _id: id, onSave: false } : { _id: id });
    if (cause === "not-linked") {
      const carried = (itemData.effects ?? []).find((e) => e.transfer !== true && (e.statuses ?? []).includes(condition));
      if (!carried) return null;
      if (before.some((e) => e._id === carried._id)) return null;
      return { create: null, activityId, effects: [...before, entry(carried._id)], before, effectId: carried._id, linkedOnly: true };
    }
    if (cause !== "no-effect" || !effectId) return null;
    const create = { _id: effectId, name, img, statuses: [condition], transfer: false, disabled: false, duration, changes, description, flags: { "the-marshal": { mended: true } } };
    return { create, activityId, effects: [...before, entry(effectId)], before, effectId, linkedOnly: false };
  };

  /** A stable key for "this item, this condition": what Not a fault silences and what the to-mend list files under. */
  M.faultKey = (itemUuid, condition) => `${itemUuid}|${condition}`;

  // ---- The tally: one card a fault a fight ----
  /** The key a card is tallied under in a fight: the world actor's item, the condition and the cause. Pure. */
  M.tallyKey = (kindUuid, condition, cause) => `${kindUuid}|${condition}|${cause}`;

  /**
   * A repeat merged into the card already posted for the same fault in this fight. Pure: returns a new card.
   * The repeat's targets join the card's, so Apply reaches whoever was just missed (Apply skips anyone who already
   * has the condition). A repeat means the condition is not on its target, so Apply is offered again; an earlier
   * Apply stays where it landed, but its Undo goes.
   * @param {object} card   the posted card's flag data
   * @param {{name: string, round: number, targets?: object[], seen?: number}} repeat
   */
  M.tallyAdd = (card, { name, round, targets, seen }) => {
    const next = { ...card, repeats: [...(card?.repeats ?? []), { name: String(name ?? ""), round: Number(round) || 0 }] };
    if (targets?.length) {
      const have = [...(card?.targets ?? [])].map((t) => ({ ...t }));
      for (const t of targets) if (!have.some((h) => (h.uuid ?? h.name) === (t.uuid ?? t.name))) have.push({ ...t });
      next.targets = have;
      next.applied = null;
      if (card?.applied) next.note = "";
    }
    if (Number(seen) > Number(card?.seen ?? 0)) next.seen = Number(seen);
    return next;
  };

  /** "Wolf 2", "Wolf 2 and Wolf 3", "Wolf 2, Wolf 3 and Wolf 4", "Wolf 2, Wolf 3, Wolf 4 and 2 more". Names deduped. Pure. */
  M.tallyNames = (names) => {
    const list = [...new Set((names ?? []).map((n) => String(n ?? "").trim()).filter(Boolean))];
    if (list.length <= 1) return list[0] ?? "";
    if (list.length <= 3) return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
    return `${list.slice(0, 3).join(", ")} and ${list.length - 3} more`;
  };

  /** What the tally line says: who did it again and how many times in all this fight; null before any repeat. Pure. */
  M.tallyLine = (card) => {
    const repeats = card?.repeats ?? [];
    if (!repeats.length) return null;
    return { names: M.tallyNames(repeats.map((r) => r.name)), count: repeats.length + 1 };
  };
})();
