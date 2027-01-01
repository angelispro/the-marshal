globalThis.Marshal ??= {};

// 0.45.2: loose tokens (not linked to their actor) keep their own hit points, name and picture on Foundry 14.
// Its server holds a new loose token with an empty place (`delta: null`) where the token's own data goes. Hit points are saved
// to disk but never reach the copy in the server's memory, and the first condition or item writes that empty copy over them:
// the screen looks right until a reload, then the monster is whole again. A token that starts with `delta: {}` is never hit by
// this, so nothing is read back or repaired: every new token gets its place filled as it is made, and one that came another
// way (a copied scene, an import, a token unlinked later) gets it before anything happens to it. Once per token.
(() => {
  const M = globalThis.Marshal;
  const needed = () => (globalThis.game?.release?.generation ?? 0) >= 14;

  /** A loose token of a known actor whose own place is still empty. One with data of its own is never touched. Pure. */
  M.looseEmpty = (doc) => !!doc && !doc.actorLink && !!doc.actorId && !!doc.baseActor && doc._source?.delta === null;

  /** preCreateToken, on the screen that places it: no extra save. */
  M.onLoosePreCreate = (doc) => { if (needed() && M.looseEmpty(doc)) doc.updateSource({ delta: {} }); };

  /**
   * Fills the empty places of tokens already there, in one save per scene. `diff: false` because Foundry sees no difference
   * between null and {} and would send nothing. It touches no actor, so no hit point or actor hook runs.
   */
  M.looseFill = async (scene, docs) => {
    if (!needed() || !scene) return 0;
    const updates = [...(docs ?? [])].filter(M.looseEmpty).map((d) => ({ _id: d.id, delta: {} }));
    if (updates.length) await scene.updateEmbeddedDocuments("Token", updates, { diff: false, render: false });
    return updates.length;
  };

  M.registerLoose = (g) => {
    const mine = () => !!game.users.activeGM?.isSelf;
    Hooks.on("preCreateToken", (doc) => { g("loose", M.onLoosePreCreate)(doc); });
    Hooks.on("createToken", (doc) => { if (mine()) g("loose", M.looseFill)(doc.parent, [doc]); });
    // Never in the same save as the unlinking: the server then keeps no data for the token at all.
    Hooks.on("updateToken", (doc, change) => { if (change?.actorLink === false && mine()) g("loose", M.looseFill)(doc.parent, [doc]); });
    // Any Gamemaster, as the one in charge may be looking at another scene.
    Hooks.on("canvasReady", () => { if (game.user.isGM) g("loose", M.looseFill)(canvas.scene, canvas.scene?.tokens); });
  };
})();
