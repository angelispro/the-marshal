globalThis.Marshal ??= {};

// 0.20.0: the table's potion rule. Drinking a potion yourself is a bonus action; giving one to another creature takes an
// action. midi-qol spends a bonus action (and asks when it is already gone) from the activity's activation type, and
// reads the targets just after its preTargeting hook, so the choice is made there, on the screen of whoever uses it.
// dnd5e then works on a fresh copy of the item (Activity#use clones it), which midi-qol takes up in dnd5e.preUseActivity
// for the card and for marking the action used; the same choice is made again on that copy, from the same targets.
(() => {
  const M = globalThis.Marshal;

  /** A dnd5e consumable of the potion type (oils and the Raiders mead horns count). Pure. */
  M.isPotion = (item) => item?.type === "consumable" && item.system?.type?.value === "potion";

  /**
   * Drink or give. Pure.
   * @param {object} holder        the actor using the potion
   * @param {object[]} targetActors the actors of the user's targeted tokens
   * @returns {"drink"|"give"}     "give" when any target is a creature other than the holder
   */
  M.potionWay = (holder, targetActors = []) => {
    const others = targetActors.filter((a) => a && a !== holder && (!holder?.uuid || a.uuid !== holder.uuid));
    return others.length ? "give" : "drink";
  };

  /** The activation types the rule changes. A potion that takes a minute (an oil) or is special keeps its own. */
  const COSTS = new Set(["action", "bonus"]);
  /** The affects types that are one creature, which a drink turns into the drinker. */
  const ONE = new Set(["", "creature", "ally", "enemy", "any"]);

  /**
   * Set the activity's cost and target for this use. Changes only the prepared copy, never the item's stored data: it is
   * prepared again from the item on its next change (the quantity going down), and this runs again on every use.
   * @returns {null|{way: string, cost: string}} what was set, or null when the rule does not apply
   */
  M.applyPotionRule = (activity, targetActors) => {
    if (!M.isPotion(activity?.item) || !activity.activation || !COSTS.has(activity.activation.type ?? "")) return null;
    const way = M.potionWay(activity.actor ?? activity.item.actor, targetActors);
    const cost = way === "drink" ? "bonus" : "action";
    activity.activation.type = cost;
    const label = CONFIG.DND5E?.activityActivationTypes?.[cost]?.label;
    if (label) {
      const text = game.i18n.localize(label);
      if (activity.activation.labels) { activity.activation.labels.simple = text; activity.activation.labels.legacy = text; }
      if (activity.labels) activity.labels.activation = text;
    }
    const affects = activity.target?.affects;
    if (affects) {
      // Drinking lands on the drinker; giving lands on the one creature given it.
      if (way === "drink" && ONE.has(affects.type ?? "") && !(Number(affects.count) > 1)) affects.type = "self";
      else if (way === "give" && affects.type === "self") { affects.type = "creature"; affects.count = "1"; }
    }
    return { way, cost };
  };

  /** midi-qol.preTargeting: { activity } on the user's own screen, before targets and the bonus-action check. */
  M.onPotionPreTargeting = (data) => {
    if (M.setting("potions") === false) return true;
    const activity = data?.activity;
    if (!M.isPotion(activity?.item)) return true;
    const actors = [...(game.user?.targets ?? [])].map((t) => t.actor).filter(Boolean);
    M.applyPotionRule(activity, actors);
    return true;
  };
  /** dnd5e.preUseActivity: the copy dnd5e uses for the rest of the use. Never stops the use. */
  M.onPotionPreUse = (activity) => M.onPotionPreTargeting({ activity });
})();
