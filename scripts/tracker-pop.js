globalThis.Marshal ??= {};

/**
 * 0.25.4, the owner's ask: the combat tracker pops out by itself. As a fight starts, Foundry's own popped-out tracker opens on
 * this screen (GM or player), where this screen last left it, and closes when the fight ends. One a player closes during a
 * fight stays closed until the next one. Each screen's own choice (trackerPop); nothing about the tracker itself changes.
 */
(() => {
  const M = globalThis.Marshal;
  const WIDTH = 300, GAP = 16, TOP = 64;

  /** Where it opens: where it was left, kept on the screen, else beside the sidebar. Pure. */
  M.trackerSpot = (saved, { width = 1400, height = 900, sidebar = 300 } = {}) => {
    const fits = (n, max) => Math.max(0, Math.min(Number(n) || 0, Math.max(0, max)));
    if (Number.isFinite(saved?.left) && Number.isFinite(saved?.top)) return { left: fits(saved.left, width - WIDTH), top: fits(saved.top, height - 120) };
    return { left: fits(width - sidebar - WIDTH - GAP, width - WIDTH), top: TOP };
  };
  /** Whether this change is the fight starting: the first round of a fight that had none. Pure. */
  M.fightBegan = (combat, changes) => !!combat?.started && Number(changes?.round) >= 1 && !M._popped.has(combat.id);

  M._popped = new Set();          // the fights this screen has popped a tracker for
  let opened = null;              // the fight whose tracker this screen opened by itself

  M.popTracker = async (combat) => {
    if (!combat?.started || M._popped.has(combat.id) || M.setting("trackerPop") === false) return false;
    // another scene's fight is not this screen's: only the one its tracker shows
    if (game.combat && game.combat.id !== combat.id) return false;
    M._popped.add(combat.id);
    if (!ui.combat?.renderPopout || ui.combat.popout?.rendered) return false;
    await ui.combat.renderPopout();
    const app = ui.combat.popout;
    const side = ui.sidebar?.element?.getBoundingClientRect?.().width || 300;
    app?.setPosition?.(M.trackerSpot(M.setting("trackerSpot"), { width: window.innerWidth, height: window.innerHeight, sidebar: side }));
    opened = combat.id;
    return true;
  };
  /** The fight is over: the tracker this screen opened by itself closes; one the user popped out stays. */
  M.unpopTracker = async (combat) => {
    M._popped.delete(combat?.id);
    if (opened !== combat?.id) return false;
    opened = null;
    await ui.combat?.popout?.close?.();
    return true;
  };
  /** Closing it, by hand or as the fight ends, keeps its place for next time. */
  M.keepTrackerSpot = (app) => {
    if (!app?.isPopout) return;
    const { left, top } = app.position ?? {};
    if (Number.isFinite(left) && Number.isFinite(top)) game.settings.set(M.ID, "trackerSpot", { left: Math.round(left), top: Math.round(top) });
  };
})();
