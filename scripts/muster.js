globalThis.Marshal ??= {};

// Mustering: a creature the players do not own gets its initiative the
// moment it joins the tracker. Combatants added together are rolled together.
(() => {
  const M = globalThis.Marshal;
  const WAIT_MS = 200;
  const waiting = new Map(); // combat id -> Set of combatant ids
  let timer = null;

  /**
   * Which combatants to roll and which to hand a shared result. Pure.
   * @param {{id, actorId, initiative, playerOwned, defeated}[]} combatants  the ones that just joined
   * @param {{shared: boolean}} opts
   * @returns {{roll: string[], follow: Record<string, string[]>}} follow maps a rolled id to the ids that copy it
   */
  M.musterPlan = (combatants, { shared = false } = {}) => {
    const due = (combatants ?? []).filter((c) => c && c.initiative == null && !c.playerOwned && !c.defeated);
    if (!shared) return { roll: due.map((c) => c.id), follow: {} };
    const roll = [];
    const follow = {};
    const leader = new Map();
    for (const c of due) {
      const kind = c.actorId ?? c.id;
      if (!leader.has(kind)) { leader.set(kind, c.id); roll.push(c.id); }
      else (follow[leader.get(kind)] ??= []).push(c.id);
    }
    return { roll, follow };
  };

  /** Does the D&D system itself give identical creatures one initiative roll (dnd5e 6's Roll Once per Creature)? */
  M.systemSharesInitiative = () => {
    try { return game.settings.settings?.has?.("dnd5e.initiativeGroupRoll") === true && game.settings.get("dnd5e", "initiativeGroupRoll") === true; } catch { return false; }
  };

  const flush = async () => {
    timer = null;
    const batches = [...waiting.entries()];
    waiting.clear();
    for (const [combatId, ids] of batches) {
      const combat = game.combats.get(combatId);
      if (!combat) continue;
      const joined = [...ids].map((id) => combat.combatants.get(id)).filter(Boolean)
        .map((c) => ({ id: c.id, actorId: c.actorId, initiative: c.initiative, playerOwned: !!(c.hasPlayerOwner ?? c.actor?.hasPlayerOwner), defeated: !!c.isDefeated }));
      // 0.45.3: D&D 5e 6's own Roll Once per Creature (on by default) already gives identical creatures one roll inside
      // rollInitiative; Marshal's copying then only doubles it, so it stands aside.
      const plan = M.musterPlan(joined, { shared: !!M.setting("autoRollShared") && !M.systemSharesInitiative() });
      if (!plan.roll.length) continue;
      try {
        // Hidden rolls go to the Gamemaster only: messageMode "gm" on Foundry 14, rollMode "gmroll" on Foundry 13.
        const options = { updateTurn: false };
        if (M.setting("autoRollHidden")) { if (globalThis.CONFIG?.ChatMessage?.modes?.gm) options.messageMode = "gm"; else options.messageOptions = { rollMode: CONST.DICE_ROLL_MODES.PRIVATE }; }
        await combat.rollInitiative(plan.roll, options);
        const copies = [];
        for (const [lead, ids2] of Object.entries(plan.follow)) {
          const initiative = combat.combatants.get(lead)?.initiative;
          if (initiative == null) continue;
          for (const id of ids2) copies.push({ _id: id, initiative });
        }
        if (copies.length) await combat.updateEmbeddedDocuments("Combatant", copies);
      } catch (err) {
        console.warn("Marshal | could not roll initiative", err);
      }
    }
  };

  /** createCombatant, on every client; only the active GM acts. */
  M.onCombatantCreated = (combatant) => {
    if (!game.users.activeGM?.isSelf) return;
    if (!M.setting("autoRoll")) return;
    const combat = combatant?.combat ?? combatant?.parent;
    if (!combat) return;
    if (!waiting.has(combat.id)) waiting.set(combat.id, new Set());
    waiting.get(combat.id).add(combatant.id);
    clearTimeout(timer);
    timer = setTimeout(flush, WAIT_MS);
  };
})();
