globalThis.Marshal ??= {};

// Acting on a finding. Apply puts the condition on the targets for this
// fight; Mend changes the item so the action delivers it from now on. Each
// returns what Undo needs, kept on the chat card.
(() => {
  const M = globalThis.Marshal;

  /** The item's own effect for a condition, if it carries one that is meant for targets. */
  const carriedEffect = (item, condition) => [...(item?.effects ?? [])].find((e) => e.transfer !== true && M.effectStatuses(e).includes(condition));

  /**
   * Put the condition on every target of a card. Uses the item's own effect
   * when it has one (so duration and extras come along), else the plain status.
   * @returns {{actorUuid: string, effectId?: string, status?: string}[]}
   */
  M.applyNow = async (card) => {
    const condition = card.finding.condition;
    const item = card.itemUuid ? await fromUuid(card.itemUuid) : null;
    const source = carriedEffect(item, condition);
    const done = [];
    // 0.19.2: how many targets already had the condition, so the card can say so rather than "no longer here" (seen live).
    done.already = 0;
    for (const target of card.targets ?? []) {
      const actor = target.uuid ? (await fromUuid(target.uuid))?.actor : null;
      if (!actor) continue;
      if (actor.statuses?.has?.(condition)) { done.already++; continue; }
      if (source) {
        const data = source.toObject();
        delete data._id;
        const [made] = await actor.createEmbeddedDocuments("ActiveEffect", [{ ...data, disabled: false, transfer: false, origin: source.uuid }]);
        if (made) done.push({ actorUuid: actor.uuid, effectId: made.id });
      } else {
        await actor.toggleStatusEffect(condition, { active: true });
        done.push({ actorUuid: actor.uuid, status: condition });
      }
    }
    return done;
  };

  M.undoApply = async (applied) => {
    for (const a of applied ?? []) {
      const actor = await fromUuid(a.actorUuid);
      if (!actor) continue;
      if (a.effectId) { if (actor.effects.get(a.effectId)) await actor.deleteEmbeddedDocuments("ActiveEffect", [a.effectId]); }
      else if (a.status) await actor.toggleStatusEffect(a.status, { active: false });
    }
  };

  /**
   * The items to mend for one used item. A creature on the map is usually an
   * unlinked token: its item is a view of the world actor's, until the token
   * uses it, when Foundry gives the token its own copy. So mending means the
   * world actor's item (every token of that kind, now and later) plus every
   * token on any scene that already holds its own copy.
   */
  M.mendTargets = (item) => {
    const actor = item?.parent;
    const base = actor?.isToken ? actor.token?.baseActor : actor;
    const baseItem = base?.items?.get?.(item.id);
    if (!baseItem) return [item];
    const out = [baseItem];
    for (const scene of game.scenes ?? []) {
      for (const tok of scene.tokens ?? []) {
        if (tok.actorLink || tok.actorId !== base.id) continue;
        if (!(tok.delta?._source?.items ?? []).some((i) => i._id === item.id)) continue;
        const copy = tok.actor?.items?.get?.(item.id);
        if (copy && copy !== baseItem) out.push(copy);
      }
    }
    return out;
  };

  const effectFor = (condition, phrase, id, more = {}) => {
    const status = CONFIG.statusEffects.find((s) => s.id === condition);
    const extra = M.effectExtras({ condition, ...more });
    return { _id: id, name: M.conditionName(condition), img: status?.img ?? "icons/svg/aura.svg", statuses: [condition], transfer: false, disabled: false, duration: M.durationOf(phrase), changes: extra.changes, description: extra.description, flags: { [M.ID]: { mended: true } } };
  };

  /** What freeing an item writes: no limit of its own, and no activity that spends one. Pure over item source data. */
  M.freePlan = (itemData) => {
    const before = { uses: foundry.utils.deepClone(itemData?.system?.uses ?? {}), targets: {} };
    const update = { "system.uses": { max: "", spent: 0, recovery: [] } };
    for (const [id, a] of Object.entries(itemData?.system?.activities ?? {})) {
      const have = a.consumption?.targets ?? [];
      const kept = have.filter((c) => !(c.type === "itemUses" && !c.target));
      if (kept.length !== have.length) { before.targets[id] = have; update[`system.activities.${id}.consumption.targets`] = kept; }
    }
    return { before, update };
  };

  /**
   * 0.23.0: what setting a feature to recharge writes: one use, won back on a d6 of `n` or more (dnd5e rolls it as the
   * creature's turn starts), and every action on the item spends that use. Pure over item source data.
   */
  M.rechargePlan = (itemData, n) => {
    const before = { uses: foundry.utils.deepClone(itemData?.system?.uses ?? {}), targets: {} };
    const update = { "system.uses": { max: "1", spent: 0, recovery: [{ period: "recharge", type: "recoverAll", formula: String(n) }] } };
    for (const [id, a] of Object.entries(itemData?.system?.activities ?? {})) {
      const have = a.consumption?.targets ?? [];
      if (have.some((c) => c.type === "itemUses" && !c.target)) continue;
      before.targets[id] = have;
      update[`system.activities.${id}.consumption.targets`] = [...have, { type: "itemUses", target: "", value: "1", scaling: { mode: "", formula: "" } }];
    }
    return { before, update };
  };
  /** Is a recharge mend still as the mend left it (one use, a recharge roll)? Else Undo leaves the GM's later change alone. Pure. */
  M.rechargeUntouched = (itemData) => {
    const uses = itemData?.system?.uses ?? {};
    return String(uses.max ?? "") === "1" && (uses.recovery ?? []).length === 1 && uses.recovery[0]?.period === "recharge";
  };

  /**
   * Mend the item. @returns {null | object[]} what Undo needs for each item touched, null when nothing could be done.
   *   no-effect / not-linked: the condition's effect, linked to the action that should offer it.
   *   no-save: a save added from the DC and ability in the text, carrying the effect.
   *   no-uses: the stuck limit lifted.
   */
  M.mendItem = async ({ itemUuid, activityId, condition, cause, phrase, dc, ability, repeat, escapeDc, recharge }) => {
    const more = { repeat, dc, ability, escapeDc };
    try {
      const used = itemUuid ? await fromUuid(itemUuid) : null;
      if (!used) return null;
      const done = [];
      for (const item of M.mendTargets(used)) {
        // Never on what the Warband delivers: a second grapple on top of its Cauldron auto-grapple, say.
        const wired = M.suiteOf(item);
        if (wired.all || M.suiteOwns(wired, condition)) continue;
        if (cause === "no-uses") {
          const plan = M.freePlan(item.toObject());
          await item.update(plan.update);
          done.push({ itemUuid: item.uuid, kind: "uses", before: plan.before });
        } else if (cause === "no-recharge") {
          if (!M.canMend({ cause, recharge })) continue;
          const plan = M.rechargePlan(item.toObject(), Number(recharge));
          await item.update(plan.update);
          done.push({ itemUuid: item.uuid, kind: "recharge", before: plan.before });
        } else if (cause === "no-save") {
          if (!M.canMend({ cause, dc, ability })) continue;
          const effectId = foundry.utils.randomID(16);
          const had = new Set([...item.system.activities].map((a) => a.id));
          await item.createEmbeddedDocuments("ActiveEffect", [effectFor(condition, phrase, effectId, more)], { keepId: true });
          await item.createActivity("save", { name: M.conditionName(condition), save: { ability: [ability], dc: { calculation: "", formula: String(dc) } }, effects: [{ _id: effectId, onSave: false }] }, { renderSheet: false });
          const made = [...item.system.activities].find((a) => !had.has(a.id));
          done.push({ itemUuid: item.uuid, kind: "save", activityCreated: made?.id ?? null, created: effectId, linkedOnly: false });
        } else {
          const plan = M.mendPlan(item.toObject(), { activityId, condition, cause, effectId: foundry.utils.randomID(16), ...(({ name, img, duration, changes, description }) => ({ name, img, duration, changes, description }))(effectFor(condition, phrase, "", more)) });
          if (!plan) continue;
          if (plan.create) await item.createEmbeddedDocuments("ActiveEffect", [plan.create], { keepId: true });
          await item.update({ [`system.activities.${plan.activityId}.effects`]: plan.effects });
          done.push({ itemUuid: item.uuid, kind: "effect", activityId: plan.activityId, before: plan.before, created: plan.create ? plan.effectId : null, linkedOnly: plan.linkedOnly });
        }
      }
      return done.length ? done : null;
    } catch (err) {
      console.warn("Marshal | could not mend", err);
      return null;
    }
  };

  /**
   * 0.19.4: is a "uses" mend still as the mend left it? The mend writes no limit (max "", spent 0, no recovery) and drops
   * the activities' empty item-uses costs. When the GM has set a limit or a cost since, Undo leaves the item alone rather
   * than writing the old limit over their change. Pure over the item's data.
   */
  M.usesUntouched = (itemData, m) => {
    const uses = itemData?.system?.uses ?? {};
    if (String(uses.max ?? "") !== "" || (Number(uses.spent) || 0) !== 0 || (uses.recovery?.length ?? 0) > 0) return false;
    const key = (c) => `${c?.type ?? ""}|${c?.target ?? ""}|${c?.value ?? ""}`;
    for (const [id, had] of Object.entries(m?.before?.targets ?? {})) {
      const now = itemData?.system?.activities?.[id]?.consumption?.targets;
      if (!Array.isArray(now)) continue; // the activity is gone: nothing of it to put back
      const left = (had ?? []).filter((c) => !(c.type === "itemUses" && !c.target)).map(key);
      if (now.length !== left.length || now.some((c, i) => key(c) !== left[i])) return false;
    }
    return true;
  };

  /** Undo what a mend did. @returns {Promise<{kept: number}>} how many items were left alone because they changed since. */
  M.undoMend = async (mended) => {
    let kept = 0;
    // Newest first, so a token's copy is restored before the world actor's.
    for (const m of [...(mended ?? [])].reverse()) {
      try {
        const item = await fromUuid(m.itemUuid);
        if (!item) continue;
        if (m.kind === "uses") {
          if (!M.usesUntouched(item.toObject(), m)) { kept++; continue; }
          const update = { "system.uses": m.before.uses };
          for (const [id, targets] of Object.entries(m.before.targets ?? {})) update[`system.activities.${id}.consumption.targets`] = targets;
          await item.update(update);
          continue;
        }
        if (m.kind === "recharge") {
          if (!M.rechargeUntouched(item.toObject())) { kept++; continue; }
          const update = { "system.uses": m.before.uses };
          for (const [id, targets] of Object.entries(m.before.targets ?? {})) if (item.system.activities.get(id)) update[`system.activities.${id}.consumption.targets`] = targets;
          await item.update(update);
          continue;
        }
        if (m.kind === "save") { if (m.activityCreated && item.system.activities.get(m.activityCreated)) await item.deleteActivity(m.activityCreated); }
        else await item.update({ [`system.activities.${m.activityId}.effects`]: m.before });
        if (m.created && item.effects.get(m.created)) await item.deleteEmbeddedDocuments("ActiveEffect", [m.created]);
      } catch (err) {
        console.warn("Marshal | could not undo a mend", err);
      }
    }
    return { kept };
  };

  /**
   * 0.42.0: take back what Marshal mended on a misreading. Until now "doesn't have the Incapacitated condition" read as a
   * promise, so Mend put Incapacitated on Sneak Attack for good. Only Marshal's own effect goes, and only where the item's
   * text says no more than that the condition is absent. @returns {Promise<string[]>} the items put right, by name
   */
  M.unmendMisread = async (items) => {
    const fixed = [];
    for (const item of items) {
      const wrong = [...(item?.effects ?? [])].filter((e) => e.flags?.[M.ID]?.mended && [...M.effectStatuses(e)].some((s) => M.onlyAbsent(item.system?.description?.value, s)));
      if (!wrong.length) continue;
      const gone = new Set(wrong.map((e) => e.id)), update = {};
      for (const [id, a] of Object.entries(item.toObject().system?.activities ?? {})) if ((a.effects ?? []).some((x) => gone.has(x._id))) update[`system.activities.${id}.effects`] = a.effects.filter((x) => !gone.has(x._id));
      if (Object.keys(update).length) await item.update(update);
      await item.deleteEmbeddedDocuments("ActiveEffect", [...gone]);
      fixed.push(`${item.parent?.name ?? ""}, ${item.name}`);
    }
    return fixed;
  };
  /** At login, on the active GM: the items above wherever they stand, and the same misreadings off the mend list. */
  M.sweepMisread = async () => {
    if (!game.users.activeGM?.isSelf) return;
    const items = [...game.items, ...game.actors.contents.flatMap((a) => a.items.contents)];
    // 0.43.2: the saved token, never tok.delta: asking for that builds the whole creature, thousands of them at every GM load.
    for (const scene of game.scenes) for (const tok of scene.tokens) {
      if (!tok.actorLink && (tok._source?.delta?.items ?? []).some((i) => (i.effects ?? []).some((e) => e.flags?.[M.ID]?.mended))) items.push(...(tok.actor?.items.contents ?? []));
    }
    const fixed = await M.unmendMisread(items);
    const list = M.mendList(), kept = list.filter((e) => !M.onlyAbsent(e.phrase, e.condition));
    if (kept.length !== list.length) await M.saveMendList(kept);
    if (fixed.length) ui.notifications?.info?.(M.t("MARSHAL.Done.Unmended", { items: fixed.join("; ") }), { permanent: true });
  };

  /** Mend straight from the list, with no card to hold an Undo: the list row can be put back, the item is opened to show the change. */
  M.mendFromList = async (entry) => {
    const done = await M.mendItem({ itemUuid: entry.itemUuid, activityId: entry.activityId, condition: entry.condition, cause: entry.cause, phrase: entry.phrase, dc: entry.dc, ability: entry.ability, repeat: entry.repeat, escapeDc: entry.escapeDc });
    if (!done) { ui.notifications?.warn?.(M.t("MARSHAL.Done.CannotMend", { item: entry.item })); return false; }
    ui.notifications?.info?.(M.t(done.some((d) => !d.linkedOnly) ? "MARSHAL.Done.Mended" : "MARSHAL.Done.MendedLinked", { item: entry.item, condition: M.conditionName(entry.condition).toLowerCase() }));
    return true;
  };
})();
