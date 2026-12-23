// Marshal | spells: the few canvas helpers it needs (after an earlier module's fx/live/lib.js).
export const MOD = "marshal-spells";

/** The light's layer: over the tokens in the interface group (just above them, as Marshal's omens always were). */
export function fxLayer() {
  const parent = canvas.interface ?? canvas.stage;
  let c = parent.children.find((ch) => ch.name === "marshal-spells-fx-layer" && !ch.destroyed);
  if (!c) {
    c = new PIXI.Container();
    c.name = "marshal-spells-fx-layer";
    c.eventMode = "none";
    c.zIndex = (Number(canvas.tokens?.zIndex) || 200) + 1;
    parent.addChild(c);
    parent.sortDirty = true;
  }
  return c;
}
export function spawn() {
  const c = new PIXI.Container();
  c.eventMode = "none";
  fxLayer().addChild(c);
  return c;
}
/** Under the tokens: a container in the primary group, sorted just under them, at the height the omen lies at. */
export function spawnBack(token) {
  const primary = canvas.primary;
  if (!primary) return spawn();
  const c = new PIXI.Container();
  c.eventMode = "none";
  const tokens = globalThis.foundry?.canvas?.groups?.PrimaryCanvasGroup?.SORT_LAYERS?.TOKENS ?? 700;
  c.elevation = token?.document?.elevation ?? 0;
  c.sortLayer = tokens - 1;
  c.name = "marshal-spells-fx-floor";
  primary.addChild(c);
  primary.sortDirty = true;
  return c;
}
export function kill(obj) { if (obj && !obj.destroyed) obj.destroy({ children: true }); }
/** How many of Marshal's live containers are on the canvas now (the leak check counts them). */
export function liveCount() {
  const front = (canvas?.interface ?? canvas?.stage)?.children?.find?.((ch) => ch.name === "marshal-spells-fx-layer" && !ch.destroyed);
  const floor = (canvas?.primary?.children ?? []).filter((ch) => ch.name === "marshal-spells-fx-floor" && !ch.destroyed).length;
  return (front?.children?.length ?? 0) + floor;
}
