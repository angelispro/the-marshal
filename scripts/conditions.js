globalThis.Marshal ??= {};

// 0.25.0: the condition rules dnd5e and midi-qol leave to the table, kept by the book. Each one BLOCKS what the rule forbids
// and says why, on the screen of whoever tried (a notice and a line over the token), so nobody wonders why nothing moved.
//   - Can't act: incapacitated, paralyzed, petrified, stunned or unconscious creatures use nothing (attacks, spells,
//     features, reactions). midi-qol's own incapacitated rule ships off, and nothing else stops them.
//   - Charmed: no attack or harmful spell aimed at the charmer.
//   - Frightened: no move that ends closer to what it fears while it can see it.
//   - No speed: grappled, restrained, paralyzed, petrified, stunned or unconscious creatures do not move by themselves.
//   - Grappled: the grappler drags the creature it holds; the grapple ends when the grappler can no longer act.
//   - Prone: a Stand up button as the creature's turn starts (half its speed).
// The GM holds Alt while dropping or using to do it anyway. Switch: Watching, "Condition rules by the book".
(() => {
  const M = globalThis.Marshal;

  // ---- Pure ----

  /** Conditions that stop a creature acting at all (each includes incapacitated in the rules). */
  M.CANT_ACT = ["dead", "unconscious", "petrified", "paralyzed", "stunned", "incapacitated"];
  /** Conditions that leave a creature no speed of its own. */
  M.NO_SPEED = ["unconscious", "petrified", "paralyzed", "stunned", "restrained", "grappled"];
  /** Activity types that harm their target. */
  M.HARMFUL = ["attack", "save", "damage"];

  /** The first condition in `list` the statuses hold, or null. Pure. */
  M.firstOf = (statuses, list) => list.find((s) => statuses?.has?.(s)) ?? null;

  /** Whether an activity is used as an action at all: one with no activation (a passive) is never stopped. Pure. */
  M.isUsed = (activity) => { const t = activity?.activation?.type; return !!t && t !== "none"; };

  /** Whether an activity harms the one it aims at. Pure. */
  M.isHarmful = (activity) => M.HARMFUL.includes(activity?.type) || !!activity?.damage?.parts?.length && activity?.type !== "heal";

  /**
   * The actor an effect came from: its origin resolved with `find` and walked up to the Actor (an item's or activity's
   * origin names its owner). Null when the effect names no one. Pure with `find`.
   */
  M.originActor = (effect, find) => {
    let doc = null;
    try { doc = effect?.origin ? find?.(effect.origin, { strict: false }) ?? null : null; } catch { doc = null; }
    while (doc && doc.documentName !== "Actor") doc = doc.parent ?? null;
    return doc;
  };

  /** Uuids of the actors behind `status` on `actor` (who frightens, charms or grapples it). Pure with `find`. */
  M.sourcesOf = (actor, status, find) => {
    const out = new Set();
    for (const fx of actor?.appliedEffects ?? actor?.effects ?? []) {
      if (fx.disabled || !fx.statuses?.has?.(status)) continue;
      const src = M.originActor(fx, find);
      if (src && src.uuid !== actor.uuid) out.add(src.uuid);
    }
    return [...out];
  };

  /** Whether `uuid` names this actor, as itself or as the sidebar actor a token copies. Pure. */
  M.isActor = (uuid, actor) => !!uuid && !!actor && (uuid === actor.uuid || uuid === `Actor.${actor.id}` || uuid === actor.baseActor?.uuid);

  /** True when a move from `from` to `to` ends closer to `source` (points; `dist` measures). Pure. */
  M.movesCloser = (from, to, source, dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)) => dist(to, source) < dist(from, source) - 0.5;

  /** Where a grappled creature goes when its grappler moves by (dx, dy): the same step. Pure. */
  M.dragTo = (held, dx, dy) => ({ x: held.x + dx, y: held.y + dy });

  /**
   * 0.25.1: whether a move is a teleport (Misty Step and the like): `teleport` in the options, or a waypoint whose
   * movement action teleports (Foundry 13's blink and displace). Nothing is walked, so nothing is dragged. Pure.
   */
  M.isTeleport = (doc, options, actions = globalThis.CONFIG?.Token?.movement?.actions) => {
    if (options?.teleport) return true;
    const w = options?.movement?.[doc?.id]?.waypoints;
    return Array.isArray(w) && w.some((p) => p?.action === "blink" || p?.action === "displace" || !!actions?.[p?.action]?.teleport);
  };

  /** 0.25.1: whether two token rectangles (pixels) stand farther apart than `reach` feet. Pure. */
  M.pastReach = (a, b, reach, gridSize, gridDistance = 5) => M.gapFeet(a, b, gridSize, gridDistance) > (Number(reach) || 5);

  /**
   * 0.25.1: the scenes where `actor` stands, without building every token's actor: an unlinked creature's own scene,
   * or the scenes holding a linked token of it. Pure.
   */
  M.scenesOf = (actor, scenes) => {
    if (!actor) return [];
    if (actor.isToken || actor.token) return actor.token?.parent ? [actor.token.parent] : [];
    return [...(scenes ?? [])].filter((s) => (s?.tokens ?? []).some((t) => t.actorLink && t.actorId === actor.id));
  };

  // ---- The world ----

  const on = () => M.setting("conditionRules") !== false;
  const find = (uuid, o) => globalThis.fromUuidSync?.(uuid, o);
  /** The GM holding Alt does it anyway. */
  const overridden = () => {
    if (!game.user?.isGM) return false;
    try { return !!game.keyboard?.isModifierActive?.(foundry.helpers?.interaction?.KeyboardManager?.MODIFIER_KEYS?.ALT ?? "Alt"); } catch { return false; }
  };
  M.gmOverride = overridden;
  const tokenOf = (actor) => actor?.token?.object ?? actor?.getActiveTokens?.()[0] ?? null;
  const cname = (id) => { const s = CONFIG.statusEffects?.find?.((e) => e.id === id); return s?.name ? game.i18n.localize(s.name) : id; };

  /** Say why on this screen: a notice, and a short line over the token. */
  M.sayWhy = (token, line, short) => {
    ui.notifications?.warn?.(line + (game.user.isGM ? ` ${M.t("MARSHAL.Rule.Override")}` : ""));
    try {
      const t = token?.object ?? token;
      if (t?.center && canvas?.interface?.createScrollingText) canvas.interface.createScrollingText(t.center, short ?? line, { anchor: CONST.TEXT_ANCHOR_POINTS.TOP, direction: CONST.TEXT_ANCHOR_POINTS.TOP, fontSize: 26, fill: "#ffb27a", stroke: 0x1d1206, strokeThickness: 5, jitter: 0, duration: 2600 });
    } catch { /* the notice is enough */ }
  };

  /** dnd5e.preUseActivity: a creature that cannot act uses nothing; a charmed one does not harm its charmer. */
  M.onConditionPreUse = (activity) => {
    if (!on() || !M.isUsed(activity) || overridden()) return true;
    const actor = activity.actor;
    if (!actor) return true;
    const stop = M.firstOf(actor.statuses, M.CANT_ACT);
    if (stop) {
      M.sayWhy(tokenOf(actor), M.t("MARSHAL.Rule.CantAct", { name: actor.name, condition: cname(stop), item: activity.item?.name ?? "" }), M.t("MARSHAL.Rule.CantActShort", { condition: cname(stop) }));
      return false;
    }
    if (actor.statuses?.has?.("charmed") && M.isHarmful(activity)) {
      const charmers = M.sourcesOf(actor, "charmed", find);
      const hit = [...(game.user?.targets ?? [])].find((t) => charmers.some((u) => M.isActor(u, t.actor)));
      if (hit) {
        M.sayWhy(tokenOf(actor), M.t("MARSHAL.Rule.Charmed", { name: actor.name, charmer: hit.name }), M.t("MARSHAL.Rule.CharmedShort", { charmer: hit.name }));
        return false;
      }
    }
    return true;
  };

  /** Whether `options` say this move was forced (dragged by a grappler, shoved, teleported): never stopped. */
  const forced = (doc, options) => {
    if (options?.marshalDrag || options?.teleport) return true;
    const w = options?.movement?.[doc.id]?.waypoints;
    return Array.isArray(w) && w.length > 0 && w.every((p) => p?.action === "displace");
  };

  /** preUpdateToken: a creature with no speed stays put; a frightened one does not close on what it fears in sight. */
  M.onConditionPreMove = (doc, change, options) => {
    if (!("x" in (change ?? {}) || "y" in (change ?? {}))) return true;
    // Where it stood, for the grappler's drag (read by every screen in updateToken).
    options.marshalFrom = { x: doc.x, y: doc.y };
    // 0.25.1: a grappler that teleports or is shoved drags nobody (read by the active GM in updateToken).
    if (forced(doc, options) || M.isTeleport(doc, options)) options.marshalNoDrag = true;
    if (!on() || forced(doc, options) || overridden()) return true;
    const actor = doc.actor;
    if (!actor) return true;
    const stuck = M.firstOf(actor.statuses, M.NO_SPEED);
    if (stuck) {
      M.sayWhy(doc, M.t("MARSHAL.Rule.NoSpeed", { name: doc.name, condition: cname(stuck) }), M.t("MARSHAL.Rule.NoSpeedShort", { condition: cname(stuck) }));
      return false;
    }
    // 0.36.0: inside an ally's Aura of Courage, fright has no hold (auras.js).
    if (actor.statuses?.has?.("frightened") && doc.parent && !M.auraFor?.(actor, "courage")) {
      const sources = M.sourcesOf(actor, "frightened", find);
      if (!sources.length) return true;
      const size = doc.parent.grid?.size ?? 100;
      const centre = (d, at = d) => ({ x: at.x + (d.width * size) / 2, y: at.y + (d.height * size) / 2 });
      const from = centre(doc), to = centre(doc, { x: change.x ?? doc.x, y: change.y ?? doc.y });
      for (const t of doc.parent.tokens) {
        if (t.id === doc.id || !sources.some((u) => M.isActor(u, t.actor))) continue;
        const src = centre(t);
        let blocked = false;
        try { blocked = !!CONFIG.Canvas?.polygonBackends?.sight?.testCollision?.(to, src, { type: "sight", mode: "any" }); } catch { blocked = false; }
        if (blocked || t.hidden) continue;
        if (M.movesCloser(from, to, src)) {
          M.sayWhy(doc, M.t("MARSHAL.Rule.Frightened", { name: doc.name, source: t.name }), M.t("MARSHAL.Rule.FrightenedShort", { source: t.name }));
          return false;
        }
      }
    }
    return true;
  };

  /** Tokens on `scene` whose creature `actor` holds grappled. */
  const heldBy = (scene, actor) => (scene?.tokens ?? []).filter((t) => t.actor?.statuses?.has?.("grappled") && M.sourcesOf(t.actor, "grappled", find).some((u) => M.isActor(u, actor)));

  /** A note's privacy: only the GMs when either token is hidden from the players. */
  const secretly = (...tokens) => tokens.some((t) => t?.hidden);
  const rect = (t, size) => ({ x: t.x, y: t.y, w: (t.width ?? 1) * size, h: (t.height ?? 1) * size });

  /**
   * updateToken, the active GM: a grappler that walked drags whoever it holds the same way. 0.25.1: one that
   * teleported or was shoved drags nobody, and lets go of whoever is now past its reach; a held creature moved past
   * its grappler's reach (shoved, teleported, or by the GM) is free too.
   */
  M.onConditionMoved = async (doc, change, options) => {
    if (!on() || !game.users.activeGM?.isSelf || options?.marshalDrag) return;
    if (!("x" in (change ?? {}) || "y" in (change ?? {})) || !options?.marshalFrom || !doc.actor) return;
    const dx = doc.x - options.marshalFrom.x, dy = doc.y - options.marshalFrom.y;
    if (!dx && !dy) return;
    const size = doc.parent?.grid?.size ?? 100, feet = doc.parent?.grid?.distance ?? 5;
    const noDrag = !!options.marshalNoDrag || M.isTeleport(doc, options);
    if (doc.actor.statuses?.has?.("grappled")) {
      const grapplers = M.sourcesOf(doc.actor, "grappled", find);
      for (const g of doc.parent?.tokens ?? []) {
        if (g.id === doc.id || !g.actor || !grapplers.some((u) => M.isActor(u, g.actor))) continue;
        if (M.pastReach(rect(g, size), rect(doc, size), M.reachOf(g.actor), size, feet)) {
          await M.endGrapple(doc, g.actor, M.t("MARSHAL.Rule.GrappleReach", { name: doc.name, grappler: g.name }), secretly(doc, g));
        }
      }
    }
    for (const held of heldBy(doc.parent, doc.actor)) {
      if (noDrag) {
        if (M.pastReach(rect(doc, size), rect(held, size), M.reachOf(doc.actor), size, feet)) {
          await M.endGrapple(held, doc.actor, M.t("MARSHAL.Rule.GrappleReach", { name: held.name, grappler: doc.name }), secretly(doc, held));
        }
        continue;
      }
      const dest = M.dragTo(held, dx, dy);
      let blocked = false;
      try { blocked = !!held.object?.checkCollision?.({ x: dest.x + (held.width * doc.parent.grid.size) / 2, y: dest.y + (held.height * doc.parent.grid.size) / 2 }, { type: "move", mode: "any" }); } catch { blocked = false; }
      if (blocked) { await M.endGrapple(held, doc.actor, M.t("MARSHAL.Rule.GrappleWall", { name: held.name, grappler: doc.name }), secretly(doc, held)); continue; }
      await held.update(dest, { marshalDrag: true, teleport: false });
      await M.ruleNote(M.t("MARSHAL.Rule.Dragged", { grappler: doc.name, name: held.name }), held.actor, secretly(doc, held));
    }
  };

  /** Take off the grappled status the grappler put on `held`, and say so. */
  M.endGrapple = async (held, grappler, line, secret = false) => {
    for (const fx of [...(held.actor?.effects ?? [])]) {
      if (!fx.statuses?.has?.("grappled")) continue;
      const src = M.originActor(fx, find);
      if (src && (src.uuid === grappler.uuid || M.isActor(src.uuid, grappler))) { try { await fx.delete(); } catch { /* already gone */ } }
    }
    // midi-qol keeps a plain Grappled status beside the sourced one and may drop it by itself; either way it ends.
    if (held.actor?.statuses?.has?.("grappled") && !M.sourcesOf(held.actor, "grappled", find).length) {
      try { await held.actor.toggleStatusEffect("grappled", { active: false }); } catch { /* already gone */ }
    }
    await M.ruleNote(line, held.actor, secret);
  };

  /** createActiveEffect, the active GM: a grappler that can no longer act lets go of everyone it holds. */
  M.onConditionEffect = async (effect) => {
    if (!on() || !game.users.activeGM?.isSelf) return;
    const actor = effect?.parent;
    if (actor?.documentName !== "Actor") return;
    const stop = M.firstOf(effect.statuses, M.CANT_ACT);
    if (!stop) return;
    // 0.25.1: only the scenes where the grappler stands, so a kill does not build every token's actor in the world;
    // the grappler is named as its token shows it, so a disguised creature's real name stays hidden.
    for (const scene of M.scenesOf(actor, game.scenes)) {
      const own = (scene.tokens ?? []).find((t) => (actor.token ? t.id === actor.token.id : t.actorLink && t.actorId === actor.id)) ?? null;
      for (const held of heldBy(scene, actor)) {
        await M.endGrapple(held, actor, M.t("MARSHAL.Rule.GrappleEnds", { name: held.name, grappler: own?.name ?? actor.name, condition: cname(stop) }), secretly(own, held));
      }
    }
  };

  /** A short public line in chat that says what a rule did. */
  M.ruleNote = (line, actor, secret = false) => ChatMessage.create({ content: `<p class="mar-said">${M.escape(line)}</p>`, speaker: { alias: M.t("MARSHAL.Title") }, whisper: secret ? game.users.filter((u) => u.isGM).map((u) => u.id) : [], flags: { [M.ID]: { note: true, rule: true, actor: actor?.uuid ?? null } } });

  /** combatTurnChange: a prone creature's turn starts with a Stand up button for whoever plays it. */
  M.onTurnForConditions = async (combat, previous, current) => {
    if (!on() || !game.users.activeGM?.isSelf || !combat?.started) return;
    if (previous && current && previous.round === current.round && previous.turn === current.turn) return;
    const now = combat.combatant;
    const actor = now?.actor;
    if (!actor?.statuses?.has?.("prone") || M.firstOf(actor.statuses, M.CANT_ACT)) return;
    const owners = game.users.filter((u) => !u.isGM && u.active && actor.testUserPermission(u, "OWNER")).map((u) => u.id);
    const gm = game.users.filter((u) => u.isGM).map((u) => u.id);
    const body = `<p>${M.escape(M.t("MARSHAL.Rule.ProneLine"))}</p><div class="mar-btns"><button type="button" class="mar-btn mar-main ck-btn ck-main" data-mar-stand="${M.escape(actor.uuid)}">${M.escape(M.t("MARSHAL.Rule.StandUp"))}</button></div>`;
    await ChatMessage.create({ content: M.frame({ kicker: M.t("MARSHAL.Turn.Kicker"), title: M.t("MARSHAL.Rule.ProneTitle", { name: now.name }), body }), speaker: { alias: M.t("MARSHAL.Title") }, whisper: [...new Set([...owners, ...gm])], flags: { [M.ID]: { note: true, stand: actor.uuid } } });
  };

  /** The Stand up button: the prone status comes off (whoever owns the creature may press it). */
  M.onStandUp = async (message, uuid) => {
    const actor = find(uuid);
    if (!actor || !(game.user.isGM || actor.isOwner)) return;
    if (actor.statuses?.has?.("prone")) await actor.toggleStatusEffect("prone", { active: false });
    const done = `<p class="mar-said">${M.escape(M.t("MARSHAL.Rule.StoodUp", { name: actor.name }))}</p>`;
    if (message.isOwner) await message.update({ content: message.content.replace(/<div class="mar-btns">.*?<\/div>/s, done) });
  };
})();
