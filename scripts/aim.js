globalThis.Marshal ??= {};

/**
 * 0.46.0, aim from the middle: a cone or line that starts from the caster (a breath weapon, Burning Hands, Lightning Bolt)
 * stands on the centre of their token and swings after the pointer, one click to lay it. midi-qol, left alone, hangs it on the
 * token's border or the nearest grid corner. Only the placing changes: what is in the area, the saves and the drawing go on as before.
 * The length still counts from the token's edge, so a Huge dragon loses nothing of its breath inside its own body.
 * Foundry 14 only (areas are regions there).
 */
(() => {
  const M = globalThis.Marshal;
  const SHAPES = new Set(["cone", "ray", "line"]);

  /**
   * Does this activity's area start from its caster? `shapes` is dnd5e's placement list. Pure.
   * A cone always does, spell or breath, whatever range is written on it. A line does when its range is self or blank, or no longer than the line
   * itself (a breath imported as "60 ft"); one laid farther off (Tidal Wave) and a wall do not.
   */
  M.aimsFromCaster = (activity, shapes) => {
    if (!shapes?.length || !shapes.every((s) => SHAPES.has(s?.type)) || activity?.target?.template?.type === "wall") return false;
    const { units, value, long } = activity?.range ?? {}, far = Math.max(Number(value) || 0, Number(long) || 0);
    if (units === "any") return false;
    if (shapes.every((s) => s.type === "cone") || units === "self" || units === "none") return true;
    return units !== "touch" && far <= (Number(activity?.target?.template?.size) || 0);
  };

  /**
   * The area for a pointer: its start on the token's centre, turned to the pointer, as long as `reach` past the token's edge. Pure, in pixels.
   * A pointer on the centre itself gives no direction: the last one stays.
   */
  M.aimAt = (box, pointer, reach, was = 0) => {
    const x = box.x + box.w / 2, y = box.y + box.h / 2, dx = pointer.x - x, dy = pointer.y - y, far = Math.hypot(dx, dy);
    const a = far > 1 ? Math.atan2(dy, dx) : (was * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    const edge = Math.min(c > 1e-9 ? box.w / 2 / c : Infinity, s > 1e-9 ? box.h / 2 / s : Infinity);
    return { x, y, rotation: (((a * 180) / Math.PI) % 360 + 360) % 360, size: reach + edge };
  };

  /** The caster's token on this map: the one in hand when a hero has several. */
  const tokenOf = (activity) => {
    const all = (activity?.actor?.getActiveTokens?.() ?? []).filter((t) => t?.document);
    return all.find((t) => t.controlled) ?? all[0] ?? null;
  };
  const boxOf = (token) => { const g = canvas.grid.size, d = token.document; return { x: token.center.x - (d.width * g) / 2, y: token.center.y - (d.height * g) / 2, w: d.width * g, h: d.height * g }; };

  /** midi-qol leaves the caster out of an area marked "-self". Kept in memory only, and taken back when the switch goes off. */
  const spared = new WeakMap();
  const spare = (activity, on) => {
    const affects = activity?.target?.affects; if (!affects) return;
    if (!on) { if (spared.has(affects)) { affects.special = spared.get(affects); spared.delete(affects); } return; }
    const now = String(affects.special ?? "");
    if (now.split(";").includes("-self")) return;
    spared.set(affects, affects.special); affects.special = now ? `${now};-self` : "-self";
  };

  /** dnd5e.preCreateMeasuredTemplate */
  M.onAim = (activity, config) => {
    const on = (globalThis.game?.release?.generation ?? 13) >= 14 && M.setting("aimCentre") && M.aimsFromCaster(activity, config?.shapes);
    const token = on ? tokenOf(activity) : null;
    spare(activity, !!token);
    if (token) config.marshalAim = token;
  };

  /** The caster's token while dnd5e is placing for it. A new placing takes over from one cut short, whose end then changes nothing. */
  let now = null;
  /** Around dnd5e's placing (TemplatePlacement#_place). */
  M.aimPlace = async (placement, wrapped) => {
    const mine = now = placement?.config?.marshalAim ? { token: placement.config.marshalAim } : null;
    try { return await wrapped(); }
    finally { if (mine && now === mine) now = null; }
  };

  /** Around the map's own placing of one area (RegionLayer#placeRegion): midi-qol has put its pointer step in by then, so this one stands in its place. */
  M.aimRegion = (data, options, place) => {
    const token = now?.token, first = data?.shapes?.[0], key = first?.type === "cone" ? "radius" : first?.type === "line" ? "length" : null;
    if (!token || !key) return place(data, options);
    const reach = first[key], perFoot = canvas.grid.size / canvas.grid.distance;
    const onMove = ({ shape, position, preview, event }) => {
      // Alt held: placed freely, at the book's own length (Dragon's Breath from an ally's mouth).
      if (token.destroyed || event?.altKey) {
        if (preview) preview.marshalReach = null;
        shape.updateSource({ [key]: reach });
        return; // Foundry's own step: under the pointer, turned with the wheel.
      }
      const to = M.aimAt(boxOf(token), position, reach, shape.rotation ?? 0);
      shape.updateSource({ x: to.x, y: to.y, rotation: to.rotation, [key]: to.size });
      // The distance written on the area is the spell's own, not the part under the token as well.
      if (preview && preview.marshalReach === undefined) {
        const say = preview._formatMeasuredDistance;
        if (typeof say === "function") preview._formatMeasuredDistance = function (d) { return say.call(this, this.marshalReach && Math.abs(d - this.marshalReach) < 1e-6 ? reach / perFoot : d); };
      }
      if (preview) preview.marshalReach = to.size / perFoot;
      return false;
    };
    return place(data, { ...options, onMove });
  };

  /** At setup: the scripts run before there is a game to ask, and dnd5e's own placing is there by then. */
  M.registerAim = () => Hooks.once("setup", () => { try { M.startAim(); } catch (err) { M.failed("aim", err); } });
  M.startAim = () => {
    if ((globalThis.game?.release?.generation ?? 13) < 14) return;
    Hooks.on("dnd5e.preCreateMeasuredTemplate", (activity, config) => { try { M.onAim(activity, config); } catch (err) { M.failed("aim", err); } });
    const proto = game.dnd5e?.canvas?.TemplatePlacement?.prototype, layer = CONFIG.Canvas?.layers?.regions?.layerClass?.prototype;
    if (!proto?._place || !layer?.placeRegion) return;
    const wrap = (owner, name, path, fn) => {
      if (globalThis.libWrapper && game.modules.get("lib-wrapper")?.active) return globalThis.libWrapper.register(M.ID, path, function (wrapped, ...args) { return fn(this, wrapped, args); }, "WRAPPER");
      const was = owner[name];
      owner[name] = function (...args) { return fn(this, (...a) => was.apply(this, a), args); };
    };
    wrap(proto, "_place", "game.dnd5e.canvas.TemplatePlacement.prototype._place", (self, wrapped, args) => M.aimPlace(self, () => wrapped(...args)));
    wrap(layer, "placeRegion", "CONFIG.Canvas.layers.regions.layerClass.prototype.placeRegion", (self, wrapped, [data, options = {}]) => M.aimRegion(data, options, wrapped));
  };
})();
