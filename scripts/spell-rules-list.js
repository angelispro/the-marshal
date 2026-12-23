globalThis.Marshal ??= {};

// 0.33.0: what each spell does, in the 2014 and the 2024 book. Run by spell-rules.js, which explains the fields.
// A spell is here only when dnd5e's own dice and effects leave part of it to the table and no premade covers it.
// Rules in short form, in our own words; numbers are the books'.
(() => {
  const M = globalThis.Marshal, L = (M.SPELL_RULES = {});
  const add = (ids, spec) => { for (const id of [].concat(ids)) L[id] = spec; };

  // ---- Shorthand ----
  const midi = (k, v = 1) => [`flags.midi-qol.${k}`, v, 5];
  const sys = (k, v, mode = 2) => [`system.${k}`, v, mode];
  const MOVES = ["walk", "fly", "swim", "climb", "burrow"];
  const STILL = MOVES.map((m) => sys(`attributes.movement.${m}`, 0, 3));
  const HALF = MOVES.map((m) => sys(`attributes.movement.${m}`, 0.5, 1));
  const ALL = ["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"];
  const EASY = midi("grants.advantage.attack.all"), HARD = midi("grants.disadvantage.attack.all");
  const POOR = midi("disadvantage.attack.all");
  const end = (c, ability, label, more = "") => M.overtime(ability, c.dc, { label, more });
  const DAY = 86400, HOUR = 3600, MIN = 60, ROUND = 6;
  const isType = (t, ...types) => types.includes(M.ruleType(t.actor));
  const hp = (t) => t.actor.system.attributes.hp;
  const has = (t, s) => !!t.actor?.statuses?.has(s);
  const esc = (s) => M.escape(s), names = (l) => l.map((t) => esc(t.name)).join(", ");
  const TYPES = { aberration: "Aberrations", celestial: "Celestials", elemental: "Elementals", fey: "Fey", fiend: "Fiends", undead: "Undead" };
  const OUTSIDERS = Object.keys(TYPES);
  const from = (types) => `["${types.join('","')}"].includes(raceOrType)`;
  const abil = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
  /** Creatures within `ft` of a point on the map. */
  const near = (p, ft) => canvas.tokens.placeables.filter((t) => t.actor && Math.hypot(t.center.x - p.x, t.center.y - p.y) <= (ft / canvas.grid.distance) * canvas.grid.size + 1);
  const at = (c) => { const d = c.template ? fromUuidSync(c.template, { strict: false }) : null; const q = d && !Number.isFinite(d.x) ? d.shapes?.[0] : d; return Number.isFinite(q?.x) ? { x: q.x, y: q.y } : c.token?.center; };
  const light = (bright, dim, color = null) => ({ "light.bright": bright, "light.dim": dim, ...(color ? { "light.color": color, "light.alpha": 0.25 } : {}) });
  const gone = () => ({ hidden: true });

  /** Knocked down as a plain condition, so standing up clears it. */
  const trip = async (t) => { if (!has(t, "prone") && !t.actor.system.traits.ci.value.has("prone")) await t.actor.toggleStatusEffect("prone", { active: true }); };

  // ---- Cantrips ----
  const bonusDie = (key, what) => ({ "2014": { to: "targets", fx: (c) => ({ dur: MIN, ch: [midi(`optional.${key}.label`, c.item.name), midi(`optional.${key}.count`, "1"), ...what.map((w) => midi(`optional.${key}.${w}`, "+1d4"))] , end: [] }) } });
  add("guidance", bonusDie("guidance", ["check.all", "skill.all"]));
  add("resistance", bonusDie("resistance", ["save.all"]));
  add("true-strike", { "2014": { to: "self", fx: (c) => (c.targets[0] ? { name: "True Strike", dur: 2 * ROUND, end: ["1Attack"], ch: [midi("advantage.attack.all", `targetUuid === "${c.targets[0].document.uuid}"`)] } : null) } });
  add("spare-the-dying", { to: "targets", strip: true, noDamage: true, do: async (c) => { for (const t of c.targets) if (hp(t).value <= 0 && !has(t, "dead") && !isType(t, "undead", "construct")) { await t.actor.update({ "system.attributes.death.success": 0, "system.attributes.death.failure": 0 }); if (!has(t, "stable")) await t.actor.toggleStatusEffect("stable", { active: true }); } } });
  add("starry-wisp", { to: "hits", fx: { name: "Lit by Starry Wisp", dur: 2 * ROUND, end: ["turnEndSource"], tok: light(0, 10, "#cfe0ff"), text: "Sheds dim light and gains nothing from being invisible." }, do: async (c) => { for (const t of c.hits) await M.ruleCure(t, ["invisible"]); } });
  add("produce-flame", { "2014": null, "2024": { act: /^cast$/i, to: "self", fx: { name: "Produce Flame", dur: 600, tok: light(20, 40, "#ff9a3c") } } });
  add("frostbite", { to: "failed", fx: { name: "Frostbite", dur: 2 * ROUND, end: ["1Attack", "turnEnd"], ch: [midi("disadvantage.attack.mwak"), midi("disadvantage.attack.rwak")] } });
  add("create-bonfire", { zone: { on: ["enter", "end"], roll: (c) => ({ save: "dex", half: false, damage: [[`${cantrip(c)}d8`, "fire"]] }) } });
  const cantrip = (c) => { const n = c.caster?.system?.details?.level || Math.floor(c.caster?.system?.details?.cr ?? 1); return 1 + (n >= 5) + (n >= 11) + (n >= 17); };
  add("gust", { do: async (c) => { for (const t of c.failed) await push(c, t, 5); } });
  const push = (c, t, ft) => { const a = Math.atan2(t.center.y - c.token.center.y, t.center.x - c.token.center.x), d = (ft / canvas.grid.distance) * canvas.grid.size; return M.ruleMove(t, { x: t.center.x + Math.cos(a) * d, y: t.center.y + Math.sin(a) * d }); };

  // ---- 1st level ----
  add("alarm", { zone: { on: ["enter"], who: (c, t) => t.actor.uuid !== c.caster.uuid, do: (c, t) => M.ruleSay(c, `${esc(t.name)} sets off the alarm.`, { secret: true }) } });
  add("animal-friendship", { "2014": { to: "failed", fx: (c, t) => (isType(t, "beast") && (t.actor.system.abilities.int?.value ?? 0) < 4 ? { st: "charmed", dur: DAY, end: ["isDamaged"] } : null) } });
  add("color-spray", {
    "2014": { to: "targets", strip: true, do: async (c) => {
      const pool = await M.ruleRoll(c, `${6 + 2 * c.up}d10`, "hit points dazzled");
      const list = M.hpPool(c.targets.map((t) => ({ t, hp: hp(t).value, ok: !has(t, "unconscious") && !has(t, "blinded") })), pool);
      for (const { t } of list) await M.ruleFx(c, t, { name: "Color Spray", st: "blinded", dur: 2 * ROUND, end: ["turnEndSource"] });
      if (!list.length) M.ruleSay(c, "No one is dazzled.");
    } },
    "2024": { to: "failed", fx: { name: "Color Spray", st: "blinded", dur: 2 * ROUND, end: ["turnEndSource"] } }
  });
  // What is near, by kind and where, without naming anyone: the spell tells no more than that.
  const sense = (test, what) => ({ keep: true, to: "none", do: (c) => {
    const found = canvas.tokens.placeables.filter((t) => t.actor && t !== c.token && MidiQOL.computeDistance(c.token, t, { wallsBlock: false }) <= 30 && test(t));
    const way = (t) => ["east", "southeast", "south", "southwest", "west", "northwest", "north", "northeast"][(Math.round(Math.atan2(t.center.y - c.token.center.y, t.center.x - c.token.center.x) / (Math.PI / 4)) + 8) % 8];
    return M.ruleSay(c, found.length ? found.map((t) => `${esc(what(t))}, ${Math.round(MidiQOL.computeDistance(c.token, t, { wallsBlock: false }))} ft ${way(t)}`).join("<br>") : "Nothing within 30 feet.", { secret: true });
  } });
  add("detect-evil-and-good", sense((t) => OUTSIDERS.includes(M.ruleType(t.actor)), (t) => M.ruleType(t.actor).replace(/^./, (x) => x.toUpperCase())));
  add("detect-poison-and-disease", sense((t) => has(t, "poisoned") || has(t, "diseased") || [...t.actor.items].some((i) => [...(i.system.activities ?? [])].some((a) => (a.damage?.parts ?? []).some((p) => p.types?.has?.("poison")))), (t) => (has(t, "poisoned") || has(t, "diseased") ? "A poisoned or sick creature" : "A venomous or poison bearing creature")));
  add("divine-favor", { to: "self", fx: { ch: [sys("bonuses.mwak.damage", "+1d4[radiant]"), sys("bonuses.rwak.damage", "+1d4[radiant]")] } });
  add("ensnaring-strike", { "2024": { act: /^(?!start)/i, noDamage: true, to: "failed", fx: (c) => ({ name: "Ensnared", st: "restrained", ot: [`turn=start,damageRoll=${1 + c.up}d6,damageType=piercing,label=Ensnaring Strike`, `turn=start,actionSave=dialog,rollType=skill,saveAbility=ath,saveDC=${c.dc},label=Break free of the vines`] }) } });
  add("goodberry", { to: "self", strip: true, noDamage: true, noRoll: true, do: async (c) => {
    const id = foundry.utils.randomID();
    await c.caster.createEmbeddedDocuments("Item", [{ name: "Goodberry", type: "consumable", img: c.item.img, flags: { "the-marshal": { sub: true } }, system: { type: { value: "food" }, quantity: 10, weight: { value: 0, units: "lb" }, uses: { max: "1", spent: 0, autoDestroy: true, recovery: [] }, description: { value: "<p>Eating one heals 1 hit point and feeds a creature for a day. It loses its magic after 24 hours.</p>" },
      activities: { [id]: { _id: id, type: "heal", name: "Eat", activation: { type: c.old ? "action" : "bonus", value: 1 }, consumption: { targets: [{ type: "itemUses", target: "", value: "1" }] }, range: { units: "touch" }, target: { affects: { type: "creature", count: "1" } }, healing: { custom: { enabled: true, formula: "1" }, types: ["healing"] } } } } }]);
    M.ruleSay(c, `Ten berries are on ${esc(c.caster.name)}'s sheet.`);
  } });
  add("sleep", { "2014": { to: "targets", strip: true, do: async (c) => {
    const pool = await M.ruleRoll(c, `${5 + 2 * c.up}d8`, "hit points put to sleep");
    const list = M.hpPool(c.targets.map((t) => ({ t, hp: hp(t).value, ok: !has(t, "unconscious") && !isType(t, "undead") && !t.actor.system.traits.ci.value.has("charmed") })), pool);
    for (const { t } of list) await M.ruleFx(c, t, { name: "Sleep", st: ["unconscious", "incapacitated"], dur: MIN, end: ["isDamaged"] });
    if (!list.length) M.ruleSay(c, "No one falls asleep.");
  } } });
  add("witch-bolt", { to: "hits", again: { same: true, dur: MIN, text: (c) => `${c.old ? "Use your action" : "Use a bonus action"} to deal 1d12 lightning damage to the target again.`, do: async (c) => { for (const t of c.targets) { if (c.token && MidiQOL.computeDistance(c.token, t, { wallsBlock: true }) < 0) { M.ruleSay(c, "The target is out of reach or behind full cover: the spell ends."); return void (await c.effect.delete()); } await M.ruleHurt(c, t, await M.ruleRoll(c, "1d12", "lightning"), "lightning"); } } } });
  add("snare", { zone: { on: ["enter"], do: async (c, t) => { const { failed } = await M.ruleSub(c, [t], { save: "dex" }); for (const x of failed) await M.ruleFx(c, x, { name: "Snared", st: "restrained", dur: null, ot: M.overtime("dex", c.dc, { label: "Snare" }) }); if (failed.length) await c.zone.delete(); } } });
  add("magnify-gravity", { to: "failed", fx: { name: "Magnified gravity", dur: 2 * ROUND, end: ["turnStartSource"], ch: HALF } });
  add("gift-of-alacrity", { to: "targets", fx: { dur: 8 * HOUR, ch: [sys("attributes.init.bonus", "+1d8")] } });

  // ---- 2nd level ----
  add("aid", { "2014": { to: "targets", noDamage: true, do: async (c) => { const n = 5 * (1 + c.up); for (const t of c.targets) { await M.ruleFx(c, t, { dur: 8 * HOUR, ch: [sys("attributes.hp.tempmax", n)] }); await t.actor.update({ "system.attributes.hp.value": hp(t).value + n }); } } } });
  add("alter-self", { "2014": { to: "self", pick: { water: "Aquatic Adaptation", look: "Change Appearance", claw: "Natural Weapons" }, fx: (c) => ({ water: { name: "Aquatic Adaptation", ch: [sys("attributes.movement.swim", "@attributes.movement.walk", 4)], text: "Breathes underwater." }, look: { name: "Changed Appearance" }, claw: { name: "Natural Weapons", k: "claws" } })[c.pick],
    do: async (c) => { if (c.pick !== "claw") return; const id = foundry.utils.randomID(); await c.caster.createEmbeddedDocuments("Item", [{ name: "Natural Weapons (Alter Self)", type: "weapon", img: c.item.img, flags: { "the-marshal": { claws: true, sub: true } }, system: { type: { value: "natural" }, equipped: true, proficient: 1, properties: ["mgc"], magicalBonus: 1, damage: { base: { number: 1, denomination: 6, bonus: "", types: ["slashing"] } }, range: { reach: 5, units: "ft" }, activities: { [id]: { _id: id, type: "attack", activation: { type: "action", value: 1 }, attack: { type: { value: "melee", classification: "weapon" } }, damage: { includeBase: true, parts: [] } } } } }]); },
    gone: async (c) => { const l = c.caster.items.filter((i) => i.flags?.["the-marshal"]?.claws).map((i) => i.id); if (l.length) await c.caster.deleteEmbeddedDocuments("Item", l); } } });
  add("blindness-deafness", { "2014": { to: "failed", pick: { blinded: "Blindness", deafened: "Deafness" }, fx: (c) => ({ name: c.pick === "blinded" ? "Blindness" : "Deafness", st: c.pick, dur: MIN, ot: end(c, "con", "Blindness/Deafness") }) } });
  add("blur", { "2014": { to: "self", fx: { ch: [HARD], text: "Attackers that rely on sight have disadvantage." } } });
  add("calm-emotions", { "2014": { to: "failed", pick: { calm: "Suppress charm and fear", meek: "Make indifferent" }, do: async (c) => { for (const t of c.failed) c.pick === "calm" ? await suppress(c, t) : await M.ruleFx(c, t, { name: "Indifferent", end: ["isDamaged"], immune: "charmed" }); }, gone: (c, e) => restore(c, e) } });
  const suppress = async (c, t) => { const l = [...t.actor.effects].filter((e) => !e.disabled && (e.statuses.has("charmed") || e.statuses.has("frightened"))); await M.ruleFx(c, t, { name: "Calmed", immune: [], data: { off: l.map((e) => e.id) }, ch: [sys("traits.ci.value", "charmed"), sys("traits.ci.value", "frightened")] }); if (l.length) await t.actor.updateEmbeddedDocuments("ActiveEffect", l.map((e) => ({ _id: e.id, disabled: true }))); };
  const restore = async (c, e) => { const off = (e.flags["the-marshal"].spellRule.data?.off ?? []).filter((id) => e.parent.effects.has(id)); if (off.length) await e.parent.updateEmbeddedDocuments("ActiveEffect", off.map((_id) => ({ _id, disabled: false }))); };
  const enhance = { con: "Bear's Endurance (Constitution)", str: "Bull's Strength (Strength)", dex: "Cat's Grace (Dexterity)", cha: "Eagle's Splendor (Charisma)", int: "Fox's Cunning (Intelligence)", wis: "Owl's Wisdom (Wisdom)" };
  add("enhance-ability", { to: "targets", "2014": { pick: enhance, noDamage: (c) => c.pick !== "con", fx: (c) => ({ name: enhance[c.pick].split(" (")[0], ch: [midi(`advantage.ability.check.${c.pick}`), ...(c.pick === "str" ? [sys("attributes.encumbrance.multipliers.overall", 2, 1)] : [])] }) },
    "2024": { pick: () => { const { con, ...rest } = abil; return rest; }, fx: (c) => ({ name: `Enhanced ${abil[c.pick]}`, ch: [midi(`advantage.ability.check.${c.pick}`)] }) } });
  add("enthrall", { "2014": { to: "failed", fx: { name: "Enthralled", dur: MIN, immune: "charmed", ch: [midi("disadvantage.skill.prc")] } } });
  const unseen = { to: "targets", fx: { st: "invisible", end: ["1Attack", "1Spell"] } };
  add("invisibility", unseen);
  add("mislead", { ...unseen, to: "self", keep: true });
  const doors = (locked) => ({ keep: true, ask: async (c) => {
    const near = canvas.walls.doors.filter((w) => w.document.door === CONST.WALL_DOOR_TYPES.DOOR && (w.document.ds === CONST.WALL_DOOR_STATES.LOCKED) === locked).map((w) => ({ w, d: Math.hypot(w.center.x - c.token.center.x, w.center.y - c.token.center.y) / canvas.grid.size * canvas.grid.distance })).filter((x) => x.d <= (locked ? 65 : 10)).sort((a, b) => a.d - b.d).slice(0, 6);
    if (!near.length) return null;
    const way = (w) => ["east", "southeast", "south", "southwest", "west", "northwest", "north", "northeast"][(Math.round(Math.atan2(w.center.y - c.token.center.y, w.center.x - c.token.center.x) / (Math.PI / 4)) + 8) % 8];
    return M.ruleAsk(c.item.name, { ...Object.fromEntries(near.map(({ w, d }) => [w.document.uuid, `Door ${Math.round(d)} ft ${way(w)}`])), none: "Something else" });
  }, do: async (c) => { const w = c.asked && c.asked !== "none" ? fromUuidSync(c.asked, { strict: false }) : null; if (w?.documentName === "Wall") await w.update({ ds: locked ? CONST.WALL_DOOR_STATES.CLOSED : CONST.WALL_DOOR_STATES.LOCKED }); } });
  add("knock", doors(true)); add("arcane-lock", doors(false));
  /** Which of a target's conditions to end: asked only when there is more than one. */
  const cureOne = (list, extra = null) => async (c) => { const t = c.targets[0]; if (!t) return null; const here = list.filter((s) => has(t, s)), opts = Object.fromEntries(here.map((s) => [s, M.conditionName(s)])); if (extra) Object.assign(opts, extra(t)); const k = Object.keys(opts); return k.length > 1 ? M.ruleAsk(c.item.name, opts) : k[0] ?? null; };
  const cured = (c, t, what) => M.ruleSay(c, what ? `${esc(t.name)}: ${esc(what)} ends.` : `${esc(t.name)} has nothing the spell can end.`);
  add("lesser-restoration", { to: "targets", ask: cureOne(["blinded", "deafened", "paralyzed", "poisoned", "diseased"]), do: async (c) => { const t = c.targets[0]; if (!t) return; if (c.asked) await M.ruleCure(t, [c.asked]); cured(c, t, c.asked && M.conditionName(c.asked)); } });
  add("levitate", { to: "none", fx: null, do: async (c) => { const list = c.targets.length ? c.targets.filter((t) => c.failed.includes(t) || t.document.disposition === c.token?.document.disposition) : [c.token]; for (const t of list) await M.ruleFx(c, t, { name: "Levitating", tok: { elevation: (t.document.elevation ?? 0) + 20 }, ch: [sys("attributes.movement.walk", 0, 3), sys("attributes.movement.hover", "true", 5)], text: "Moves only by pushing or pulling against something fixed." }); } });
  add("phantasmal-force", { act: /^cast$/i, to: "failed", fx: (c) => ({ name: "Phantasmal Force", immune: [], ot: [`turn=start,damageRoll=${c.old ? "1d6" : "2d8"},damageType=psychic,label=Phantasmal Force`, `turn=start,actionSave=dialog,rollType=skill,saveAbility=inv,saveDC=${c.dc},label=See through the phantasm`] }) });
  add("protection-from-poison", { to: "targets", fx: { dur: HOUR, ch: [sys("traits.dr.value", "poison")], text: "Advantage on saving throws against being poisoned." }, do: async (c) => { for (const t of c.targets) await M.ruleCure(t, ["poisoned"]); } });
  add("ray-of-enfeeblement", { "2024": { to: "failed", fx: (c) => ({ name: "Enfeebled", ch: [midi("disadvantage.ability.check.str"), midi("disadvantage.ability.save.str"), sys("bonuses.mwak.damage", "-1d8"), sys("bonuses.rwak.damage", "-1d8"), sys("bonuses.msak.damage", "-1d8"), sys("bonuses.rsak.damage", "-1d8")], ot: end(c, "con", "Ray of Enfeeblement") }), fxSaved: { name: "Briefly enfeebled", link: false, dur: 2 * ROUND, end: ["1Attack", "turnStartSource"], ch: [POOR] } } });
  const seer = { to: "targets", fx: (c, t) => ({ dur: HOUR, tok: { detectionModes: [...t.document.toObject().detectionModes.filter((m) => m.id !== "seeInvisibility"), { id: "seeInvisibility", enabled: true, range: 1000 }] } }) };
  add("see-invisibility", { ...seer, to: "self" });
  add("silence", { zone: { inside: () => ({ name: "Silence", st: ["silenced", "deafened"], immune: [], ch: [sys("traits.di.value", "thunder")] }) } });
  add("spider-climb", { to: "targets", fx: { ch: [sys("attributes.movement.climb", "@attributes.movement.walk", 4)] } });
  add("suggestion", { to: "failed", fx: { name: "Suggestion", st: "charmed", end: ["isDamaged"], dur: 8 * HOUR } });
  add("darkvision", { "2014": { to: "targets", fx: (c, t) => ({ dur: 8 * HOUR, ch: [sys("attributes.senses.darkvision", 60, 4)], tok: { "sight.enabled": true, "sight.range": Math.max(60, t.document.sight.range ?? 0), "sight.visionMode": "darkvision" } }) }, "2024": { to: "targets", fx: (c, t) => ({ dur: 8 * HOUR, ch: [sys("attributes.senses.darkvision", 120, 4)], tok: { "sight.enabled": true, "sight.range": Math.max(120, t.document.sight.range ?? 0), "sight.visionMode": "darkvision" } }) } });
  add("cordon-of-arrows", { zone: { on: ["enter", "end"], who: (c, t) => t.actor.uuid !== c.caster.uuid && t.document.disposition !== c.token?.document.disposition, roll: () => ({ save: "dex", half: false, damage: [["1d6", "piercing"]] }) } });

  // ---- 3rd level ----
  add("daylight", { keep: true, do: async (c) => { const p = at(c); if (!p) return; if (!c.template && c.targets[0]) return void (await M.ruleFx(c, c.targets[0], { dur: HOUR, tok: light(60, 120, "#fff3cf") })); await canvas.scene.createEmbeddedDocuments("AmbientLight", [{ x: p.x, y: p.y, config: { bright: 60, dim: 120, color: "#fff3cf", alpha: 0.2 }, flags: { "the-marshal": { daylight: c.item.uuid } } }]); M.ruleSay(c, "The light is on the map. Delete it with the lighting tools when the hour is up.", { secret: true }); } });
  // Every spell on the target: gone at once up to the slot, a check for each above it.
  const spellOn = (e) => { let d = null; try { d = e.origin ? fromUuidSync(e.origin, { strict: false }) : null; } catch { return null; } while (d && d.documentName !== "Item") d = d.documentName === "ActiveEffect" && d.flags?.dnd5e?.item?.uuid ? fromUuidSync(d.flags.dnd5e.item.uuid, { strict: false }) : d.item ?? d.parent ?? null; return d?.type === "spell" ? d : null; };
  L["dispel-magic"] = { to: "targets",
    ask: async (c) => { if (c.targets.length) return null; const l = [...canvas.scene.templates].filter((t) => t.flags?.dnd5e?.origin); if (!l.length) return null; return M.ruleAsk(c.item.name, Object.fromEntries(l.map((t) => { const o = fromUuidSync(t.flags.dnd5e.origin, { strict: false }); return [t.uuid, (o?.item ?? o)?.name ?? "Spell"]; })), "Which spell on the map?"); },
    do: async (c) => {
      const lines = [], tryEnd = async (name, level, off) => { const dc = M.dispelDC(c.level, level); let ok = true, why = ""; if (dc) { const r = await new Roll(`1d20 + ${c.mod}`).evaluate(); ok = r.total >= dc; why = ` (${r.total} against ${dc})`; } if (ok) await off(); lines.push(`${esc(name)}: ${ok ? "ended" : "holds"}${why}`); };
      if (c.asked) { const d = fromUuidSync(c.asked, { strict: false }), o = d && fromUuidSync(d.flags?.dnd5e?.origin ?? "", { strict: false }), it = o?.item ?? o; if (d?.documentName === "MeasuredTemplate") await tryEnd(it?.name ?? "Spell", d.flags?.dnd5e?.spellLevel ?? it?.system?.level ?? 0, () => d.delete()); }
      for (const t of c.targets) { const by = new Map(); for (const e of t.actor.effects) { if (e.statuses.has("concentrating")) continue; const s = spellOn(e); if (s) by.set(s.uuid, { s, l: [...(by.get(s.uuid)?.l ?? []), e] }); } for (const { s, l } of by.values()) await tryEnd(s.name, Number(l[0].flags?.["midi-qol"]?.castData?.castLevel) || s.system.level, () => t.actor.deleteEmbeddedDocuments("ActiveEffect", l.map((e) => e.id).filter((id) => t.actor.effects.has(id)))); }
      M.ruleSay(c, lines.length ? lines.join("<br>") : "No spell to end here.");
    } };
  add("fear", { to: "failed", fx: { name: "Fear", st: "frightened", text: "Drops what it holds and must Dash away. Saves again at the end of a turn out of the caster's sight." }, turn: { end: async (c) => { if (c.on && c.token && !MidiQOL.canSee(c.on, c.token)) await M.ruleResist(c, "wis"); } } });
  add("haste", { act: /^(?!apply)/i, to: "targets", fx: { name: "Hasted", ch: [sys("attributes.ac.bonus", 2), midi("advantage.ability.save.dex"), ...MOVES.map((m) => sys(`attributes.movement.${m}`, 2, 1))], text: "One more action each turn: one weapon attack, Dash, Disengage, Hide or Use an Object." }, gone: (c, e) => { const t = c.on; if (t?.actor && e.name === "Hasted") return M.ruleFx(c, t, { name: "Lethargic", st: "incapacitated", immune: [], link: false, dur: 2 * ROUND, end: ["turnEnd"], ch: STILL }); } });
  add("magic-circle", { strip: true, pick: { ...TYPES, all: "All of them" }, do: async (c) => { const d = c.template && fromUuidSync(c.template, { strict: false }); if (d) { await d.setFlag("the-marshal", "zone", { pick: c.pick }); await M.ruleAuras(); } },
    zone: { inside: (c) => (c.data.pick ? { name: "Magic Circle", immune: [], ch: [midi("grants.disadvantage.attack.all", from(c.data.pick === "all" ? OUTSIDERS : [c.data.pick]))], text: "The chosen creatures attack those inside with disadvantage and cannot charm, frighten or possess them." } : null) } });
  const resist = { acid: "Acid", cold: "Cold", fire: "Fire", lightning: "Lightning", thunder: "Thunder" };
  add("protection-from-energy", { to: "targets", pick: resist, fx: (c) => ({ name: `Protection from ${resist[c.pick]}`, ch: [sys("traits.dr.value", c.pick)] }) });
  const cursed = (e) => /\bcurse|\bhex\b|cursed/i.test(e.name) || e.statuses?.has?.("cursed") || /curse|^hex$/i.test(spellOn(e)?.name ?? "");
  const uncurse = async (c, t) => { const n = await M.ruleCure(t, ["cursed"], cursed); const worn = t.actor.items.filter((i) => i.system.attuned && /cursed/i.test(i.system.description?.value ?? "")); if (worn.length) await t.actor.updateEmbeddedDocuments("Item", worn.map((i) => ({ _id: i.id, "system.attuned": false }))); return n + worn.length; };
  add("remove-curse", { to: "targets", do: async (c) => { for (const t of c.targets) { const n = await uncurse(c, t); M.ruleSay(c, n ? `${esc(t.name)} is free of ${n === 1 ? "the curse" : `${n} curses`}.` : `Marshal finds no curse on ${esc(t.name)}'s sheet.`); } } });
  const raise = (hpOf, extra) => ({ to: "targets", noDamage: true, strip: true, do: async (c) => { for (const t of c.targets) { if (hp(t).value > 0 && !has(t, "dead")) { M.ruleSay(c, `${esc(t.name)} is not dead.`); continue; } await M.ruleRevive(t, hpOf(t)); await extra?.(c, t); } } });
  const sick = (c, t) => M.ruleFx(c, t, { name: M.t("MARSHAL.Spell.Sick", { n: 4 }), link: false, dur: null, k: "sick", data: { n: 4 }, ch: M.ruleSickness(4).map((x) => [x.key, x.value, 2]) });
  const full = (t) => hp(t).effectiveMax ?? hp(t).max;
  add("revivify", raise(() => 1)); add("raise-dead", raise(() => 1, sick)); add("resurrection", raise(full, sick)); add("true-resurrection", raise(full, (c, t) => M.ruleCure(t, ["poisoned", "diseased", "blinded", "deafened"], cursed))); add("reincarnate", raise(full));
  add("slow", { act: /^(?!use|utility)/i, to: "failed", fx: (c) => ({ name: "Slowed", ch: [...HALF, sys("attributes.ac.bonus", -2), sys("abilities.dex.bonuses.save", "-2")], ot: end(c, "wis", "Slow"), text: "No reactions. An action or a bonus action on a turn, not both, and one attack at most." }) });

  // ---- 4th level ----
  add("compulsion", { to: "failed", fx: (c) => ({ name: "Compelled", st: "charmed", ot: end(c, "wis", "Compulsion") }) });
  add("control-water", { act: /^(save|use|cast|)$/i, "2014": { strip: true, noRoll: true, noDamage: true, pick: { flood: "Flood", part: "Part Water", redirect: "Redirect Flow", whirlpool: "Whirlpool" }, do: async (c) => { const d = c.template && fromUuidSync(c.template, { strict: false }); if (d) await d.setFlag("the-marshal", "zone", { pick: c.pick }); } },
    zone: { on: ["enter", "start"], who: (c) => (c.old ? c.data.pick === "whirlpool" : (c.zone.t ?? c.zone.shapes?.[0]?.type) === "circle"), roll: () => ({ save: "str", damage: [["2d8", "bludgeoning"]] }) } });
  // Charmed under orders, with a new save whenever it is hurt.
  const dominate = (types) => ({ to: "failed", fx: (c, t) => (!types || isType(t, ...types) ? { name: c.item.name, st: "charmed" } : null), hurt: (c) => M.ruleResist(c, "wis") });
  add("dominate-beast", dominate(["beast"])); add("dominate-person", dominate(["humanoid"])); add("dominate-monster", dominate(null));
  add("resilient-sphere", { to: "failed", fx: { name: "Enclosed in the sphere", immune: [], ch: [...ALL.map((d) => sys("traits.di.value", d)), ...HALF, midi("fail.attack.all")] } });
  const becomes = (types, crOf, opt = {}) => ({ to: "none", fx: null, strip: true, noDamage: true,
    ask: async (c) => { const list = opt.self ? [c.token] : c.failed.length || !c.targets.length ? c.failed : c.targets.filter((t) => t.document.disposition === c.token?.document.disposition && !c.workflow?.saves?.has(t)); const out = {}; for (const t of list.slice(0, opt.many ? 99 : 1)) { const u = await M.ruleForm(`${c.item.name}: ${t.name}`, { types, not: opt.not, cr: crOf(t) }); if (u) out[t.document.uuid] = u; } return Object.keys(out).length ? out : false; },
    do: async (c) => { for (const [tok, form] of Object.entries(c.asked ?? {})) { const t = fromUuidSync(tok, { strict: false })?.object; if (!t?.actor || (!opt.self && !c.targets.includes(t))) continue; const src = await fromUuid(form); if (!src?.pack || src.documentName !== "Actor" || (src.system.details?.cr ?? 99) > crOf(t)) continue; await M.ruleTransform(c, t, form, { self: !!opt.self }); } } });
  const mighty = (t) => t.actor.system.details.level || t.actor.system.details.cr || 0;
  add("polymorph", becomes(["beast"], mighty));
  add("animal-shapes", becomes(["beast"], () => 4, { many: true }));
  add("true-polymorph", becomes(null, mighty));
  add("shapechange", becomes(null, mighty, { self: true, not: ["construct", "undead"] }));

  // ---- 5th level ----
  add("contact-other-plane", { to: "failed", fx: { name: "Broken by the contact", st: "incapacitated", immune: [], dur: null, end: ["longRest"], text: "Can take no actions, read nothing and speak only gibberish until a long rest or Greater Restoration." } });
  const plagues = { blinding: ["Blinding Sickness", [midi("disadvantage.ability.check.wis"), midi("disadvantage.ability.save.wis")], ["blinded"]], fever: ["Filth Fever", [midi("disadvantage.ability.check.str"), midi("disadvantage.ability.save.str"), midi("disadvantage.attack.str")], []], rot: ["Flesh Rot", [midi("disadvantage.ability.check.cha"), ...ALL.map((d) => sys("traits.dv.value", d))], []], fire: ["Mindfire", [midi("disadvantage.ability.check.int"), midi("disadvantage.ability.save.int")], []], seizure: ["Seizure", [midi("disadvantage.ability.check.dex"), midi("disadvantage.ability.save.dex"), midi("disadvantage.attack.dex")], []], doom: ["Slimy Doom", [midi("disadvantage.ability.check.con"), midi("disadvantage.ability.save.con")], []] };
  add("contagion", {
    "2014": { act: /^(attack|cast|)$/i, to: "hits", pick: () => Object.fromEntries(Object.entries(plagues).map(([k, v]) => [k, v[0]])), fx: (c) => ({ name: "Contagion", st: "poisoned", dur: 7 * DAY, k: "germ", data: { fail: 0, won: 0 } }),
      turn: { end: async (c, e) => { if (c.k !== "germ" || !c.on) return; const d = { ...c.data }, { saved } = await M.ruleSub(c, [c.on], { save: "con" }); saved.length ? d.won++ : d.fail++; if (d.won >= 3) return void (await e.delete()); if (d.fail >= 3) { const [name, ch, st] = plagues[c.pick] ?? plagues.doom; await e.delete(); return void (await M.ruleFx(c, c.on, { name, ch, st, immune: [], dur: 7 * DAY, link: false })); } await e.setFlag("the-marshal", "spellRule.data", d); } } },
    "2024": { to: "failed", pick: abil, fx: (c) => ({ name: "Contagion", st: "poisoned", dur: 7 * DAY, ch: [midi(`disadvantage.ability.save.${c.pick}`)], ot: end(c, "con", "Contagion", "saveCount=3-") }) }
  });
  const ward = { ch: [midi("grants.disadvantage.attack.all", from(OUTSIDERS))] };
  add("dispel-evil-and-good", { act: /^(cast|utility|)$/i, to: "self", fx: { name: "Dispel Evil and Good", ...ward } });
  add("dream", { "2014": { act: /./, to: "failed", keep: true, fx: { name: "Haunted by nightmares", dur: DAY, k: "norest", immune: [] } } });
  add("geas", { to: "failed", noDamage: true, fx: (c) => ({ name: "Geas", st: "charmed", dur: 30 * DAY, text: "5d10 psychic damage when it acts against the command, once a day." }) });
  add("greater-restoration", { to: "targets",
    ask: cureOne(["charmed", "petrified"], (t) => ({ ...(t.actor.system.attributes.exhaustion > 0 ? { exhaustion: "One level of exhaustion" } : {}), ...([...t.actor.effects].some(cursed) ? { curse: "A curse" } : {}), ...([...t.actor.effects].some(drains) ? { drain: "A lowered ability score or hit point maximum" } : {}) })),
    do: async (c) => { const t = c.targets[0], k = c.asked; if (!t) return; if (k === "exhaustion") await t.actor.update({ "system.attributes.exhaustion": t.actor.system.attributes.exhaustion - 1 }); else if (k === "curse") await uncurse(c, t); else if (k === "drain") { await M.ruleCure(t, [], drains); if ((hp(t).tempmax ?? 0) < 0) await t.actor.update({ "system.attributes.hp.tempmax": 0 }); } else if (k) await M.ruleCure(t, [k]); cured(c, t, { exhaustion: "one level of exhaustion", curse: "the curse", drain: "the draining" }[k] ?? (k && M.conditionName(k))); } });
  const drains = (e) => (e.changes ?? []).some((x) => (/abilities\.\w+\.value/.test(x.key) && (Number(x.value) < 0 || x.mode === 5 || x.mode === 3)) || (/hp\.tempmax/.test(x.key) && Number(x.value) < 0));
  add("hold-monster", { to: "failed", fx: (c, t) => (c.old && isType(t, "undead") ? null : { name: "Hold Monster", st: ["paralyzed", "incapacitated"], ot: end(c, "wis", "Hold Monster") }) });
  add("modify-memory", { to: "failed", fx: { name: "Memory laid open", st: ["charmed", "incapacitated"], end: ["isDamaged"] } });
  const lift = async (c, t) => { const p = c.asked?.[t.document.uuid]; if (p) await M.ruleMove(t, { x: p.x, y: p.y }); };
  const where = async (c, ft, list) => { const out = {}; for (const t of list) { const p = await M.rulePoint(`${c.item.name}: click where ${t.name} goes, up to ${ft} feet. Escape leaves it there.`); if (!p) continue; const max = (ft / canvas.grid.distance) * canvas.grid.size, d = Math.hypot(p.x - t.center.x, p.y - t.center.y), k = d > max ? max / d : 1; out[t.document.uuid] = { x: t.center.x + (p.x - t.center.x) * k, y: t.center.y + (p.y - t.center.y) * k }; } return out; };
  const grip = async (c, list) => { for (const t of list) { await M.ruleFx(c, t, { name: "Held by Telekinesis", st: "restrained", dur: 2 * ROUND, end: ["turnEndSource"] }); await lift(c, t); } };
  const contest = async (c, list) => { const won = []; for (const t of list) { const a = await new Roll(`1d20 + ${c.mod}`).evaluate(), b = await new Roll(`1d20 + ${t.actor.system.abilities.str?.check?.value ?? t.actor.system.abilities.str?.mod ?? 0}`).evaluate(), ok = a.total > b.total; if (ok) won.push(t); await M.ruleSay(c, `${esc(c.caster.name)} ${a.total}, ${esc(t.name)} ${b.total}: ${ok ? "moved" : "it holds its ground"}.`); } return won; };
  const tele = { text: "Use your action to move a creature or an object again.", ask: (c) => where(c, 30, c.targets), dur: 600, do: async (c) => grip(c, c.old ? await contest(c, c.targets) : (await M.ruleSub(c, c.targets, { save: "str" })).failed) };
  add("telekinesis", { to: "none", fx: null, ask: (c) => where(c, 30, c.r.ed === "2014" ? c.targets : c.failed), do: async (c) => grip(c, c.old ? await contest(c, c.targets) : c.failed), again: tele });
  add("swift-quiver", { to: "self", fx: { name: "Swift Quiver" }, again: { free: true, text: "Use a bonus action to make two weapon attacks with ammunition from the quiver.", do: (c) => M.ruleSay(c, "Two attacks with the quiver: roll them from the weapon.") } });

  // ---- 6th level ----
  add("blade-barrier", { "2014": { zone: { on: ["enter", "start"], roll: () => ({ save: "dex", damage: [["6d10", "slashing"]] }) } }, "2024": { zone: { on: ["enter", "end"], roll: () => ({ save: "dex", damage: [["6d10", "force"]] }) } } });
  const eyes = { asleep: "Asleep", panicked: "Panicked", sickened: "Sickened" };
  const eye = (c) => ({ asleep: { name: "Asleep (Eyebite)", st: ["unconscious", "incapacitated"], end: ["isDamaged"] }, panicked: { name: "Panicked (Eyebite)", st: "frightened" }, sickened: c.old ? { name: "Sickened (Eyebite)", immune: [], ch: [POOR, midi("disadvantage.ability.check.all")], ot: end(c, "wis", "Eyebite") } : { name: "Sickened (Eyebite)", st: "poisoned", ot: end(c, "wis", "Eyebite") } })[c.pick];
  add("eyebite", { to: "failed", pick: eyes, fx: eye, again: { pick: true, text: "Use your action to turn your gaze on another creature.", do: async (c) => { for (const t of (await M.ruleSub(c, c.targets.slice(0, 1), { save: "wis" })).failed) await M.ruleFx(c, t, eye(c)); } } });
  add("flesh-to-stone", { to: "failed", fx: (c) => ({ name: "Turning to stone", st: "restrained", immune: "petrified", dur: null, ot: end(c, "con", "Flesh to Stone", "saveCount=3-,failCount=3+petrified") }), fxSaved: null });
  add("flesh-to-stone", { "2014": L["flesh-to-stone"], "2024": { ...L["flesh-to-stone"], fxSaved: { name: "Slowed by stone", link: false, dur: 2 * ROUND, end: ["turnStartSource"], ch: STILL } } });
  add("forbiddance", { act: /^(create ward|cast|utility|)$/i, pick: { "all-radiant": "All five kinds, radiant", "all-necrotic": "All five kinds, necrotic", "fiend-radiant": "Fiends, radiant", "undead-radiant": "Undead, radiant" }, do: async (c) => { const d = c.template && fromUuidSync(c.template, { strict: false }); if (d) return void (await d.setFlag("the-marshal", "zone", { pick: c.pick })); await M.ruleArea(c, 60, c.pick); await M.ruleSay(c, "The ward is a 60 foot square round the caster. Move or resize the template to fit the place.", { secret: true }); },
    zone: { on: ["enter", "start"], who: (c, t) => { const [who] = String(c.data.pick ?? "all-radiant").split("-"); return who === "all" ? isType(t, "celestial", "elemental", "fey", "fiend", "undead") : isType(t, who); }, roll: (c) => ({ damage: [["5d10", String(c.data.pick ?? "all-radiant").split("-")[1]]] }) } });
  // Never kills by itself, and the life it took cannot be healed back for an hour.
  add("harm", { to: "failed", capHp: 1, fx: (c, t) => { const lost = Number(c.dealt?.[t.document.uuid]) || 0; return lost > 0 ? { name: "Harm", dur: HOUR, ch: [sys("attributes.hp.tempmax", -Math.min(lost, hp(t).max - 1))], text: "Hit point maximum lowered." } : null; } });
  const wholesome = { "2014": { to: "targets", do: async (c) => { for (const t of c.targets) if (!isType(t, "undead", "construct")) await M.ruleCure(t, ["blinded", "deafened", "diseased"]); } }, "2024": { to: "targets", do: async (c) => { for (const t of c.targets) await M.ruleCure(t, ["blinded", "deafened", "poisoned"]); } } };
  add("heal", wholesome); add("mass-heal", wholesome);
  const dance = (c) => ({ name: "Irresistible Dance", st: c.old ? [] : "charmed", immune: "charmed", ch: [...STILL, POOR, EASY, midi("disadvantage.ability.save.dex")], ot: `turn=start,actionSave=dialog,rollType=save,saveAbility=wis,saveDC=${c.dc},saveMagic=true,label=Stop dancing` });
  add("irresistible-dance", { "2014": { to: "targets", noRoll: true, fx: dance }, "2024": { to: "failed", fx: dance, fxSaved: { name: "A few steps of dance", link: false, dur: 2 * ROUND, end: ["turnEnd"], ch: STILL } } });
  add("mass-suggestion", { to: "failed", fx: { name: "Mass Suggestion", st: "charmed", dur: DAY, end: ["isDamaged"] } });
  const beam = { name: "Blinded by the sunbeam", st: "blinded", dur: 2 * ROUND, end: ["turnStartSource"] };
  add("sunbeam", { act: /^(cast|initial cast|create new sunbeam|)$/i, to: "failed", fx: beam });
  add("true-seeing", { to: "targets", fx: (c, t) => ({ dur: HOUR, ch: [sys("attributes.senses.truesight", 120, 4)], tok: { "sight.enabled": true, "sight.range": Math.max(120, t.document.sight.range ?? 0), detectionModes: [...t.document.toObject().detectionModes.filter((m) => m.id !== "seeInvisibility"), { id: "seeInvisibility", enabled: true, range: 120 }] } }) });
  add("wall-of-thorns", { act: /^(?!traversal)/i, zone: { on: ["enter", "end"], roll: (c) => ({ save: "dex", damage: [[`${7 + c.up}d8`, "slashing"]] }) } });
  add("wind-walk", { "2014": { to: "targets", fx: { name: "Cloud form", dur: 8 * HOUR, ch: [sys("attributes.movement.fly", 300, 4), sys("traits.dr.value", "bludgeoning"), sys("traits.dr.value", "piercing"), sys("traits.dr.value", "slashing")], text: "Only Dash or turn back, which takes a minute." } } });

  // ---- 7th level ----
  // The bead holds until concentration ends: 1d6 more at the end of each of the caster's turns, then it bursts.
  add("delayed-blast-fireball", { act: /^(cast|create bead|save|)$/i, noDamage: true, noRoll: true, to: "none", fx: null,
    do: async (c) => { const p = at(c); await M.ruleFx(c, c.token, { name: "Delayed Blast Fireball (12d6)", dur: MIN, k: "bead", data: { n: 12 + c.up, x: p.x, y: p.y } }); },
    turn: { end: async (c, e) => { if (c.k !== "bead") return; const n = (c.data.n ?? 12) + 1; await e.update({ name: `Delayed Blast Fireball (${n}d6)`, "flags.the-marshal.spellRule.data.n": n }); } },
    gone: async (c) => { if (c.k === "bead") await M.ruleSub(c, near(c.data, 20), { save: "dex", damage: [[`${c.data.n}d6`, "fire"]] }); } });
  add("divine-word", { strip: true, to: "failed", do: async (c) => { for (const t of c.failed) { const n = hp(t).value; if (n > 50 || n <= 0) continue; if (n <= 20) { await M.ruleKill(t); continue; } await M.ruleFx(c, t, { name: "Divine Word", link: false, immune: [], st: n <= 30 ? ["blinded", "deafened", "stunned", "incapacitated"] : n <= 40 ? ["blinded", "deafened"] : ["deafened"], dur: n <= 30 ? HOUR : n <= 40 ? 600 : MIN }); } const away = c.failed.filter((t) => isType(t, "celestial", "elemental", "fey", "fiend")); if (away.length) M.ruleSay(c, `Sent back to its own plane, if it is not there already: ${names(away)}.`); } });
  add("etherealness", { to: "targets", fx: { name: "Etherealness", st: "ethereal", dur: 8 * HOUR, ch: [...ALL.map((d) => sys("traits.di.value", d)), midi("fail.attack.all")] } });
  const RAYS = { 1: "fire", 2: "acid", 3: "lightning", 4: "poison", 5: "cold" };
  const COLOURS = { 1: "red", 2: "orange", 3: "yellow", 4: "green", 5: "blue", 6: "indigo", 7: "violet" };
  const stoneRay = (c) => ({ name: "Indigo ray", st: "restrained", immune: "petrified", link: false, dur: null, ot: end(c, "con", "Indigo ray", "saveCount=3-,failCount=3+petrified") });
  const violetRay = { name: "Violet ray", st: "blinded", immune: [], link: false, dur: null, k: "violet" };
  const violet = { start: async (c, e) => { if (c.k !== "violet" || !c.on) return; const { failed } = await M.ruleSub(c, [c.on], { save: "wis" }); await e.delete(); if (failed.length) { M.ruleSay(c, `${esc(c.on.name)} is cast onto another plane.`); await c.on.document.update({ hidden: true }); } } };
  const ray = async (c, n, t, dice) => { const { failed } = await M.ruleSub(c, t, RAYS[n] ? { save: "dex", damage: [[dice, RAYS[n]]], name: `${c.item.name} (${COLOURS[n]})` } : { save: "dex", name: `${c.item.name} (${COLOURS[n]})` }); if (n === 6) for (const x of failed) await M.ruleFx(c, x, stoneRay(c)); if (n === 7) for (const x of failed) await M.ruleFx(c, x, violetRay); };
  add("prismatic-spray", { act: /^(cast|save|)$/i, noRoll: true, strip: true, noDamage: true, to: "none", turn: violet, do: async (c) => {
    const struck = {}, one = async (max) => (await new Roll(`1d${max}`).evaluate()).total, lines = [];
    for (const t of c.targets) { const n = await one(8), list = n < 8 ? [n] : [await one(7), await one(7)]; lines.push(`${esc(t.name)}: ${list.map((x) => COLOURS[x]).join(" and ")}`); for (const x of list) (struck[x] ??= []).push(t); }
    if (lines.length) await M.ruleSay(c, lines.join("<br>"));
    for (const [n, list] of Object.entries(struck)) { const twice = [...new Set(list.filter((t, i) => list.indexOf(t) !== i))]; await ray(c, Number(n), [...new Set(list)], c.old ? "10d6" : "12d6"); if (twice.length) await ray(c, Number(n), twice, c.old ? "10d6" : "12d6"); }
  } });
  add("regenerate", { to: "targets", fx: { name: "Regenerating", dur: HOUR, ot: "turn=start,damageRoll=1,damageType=healing,label=Regenerate" } });
  add("reverse-gravity", { to: "failed", fx: (c, t) => ({ name: "Falling upward", immune: [], tok: { elevation: (t.document.elevation ?? 0) + 100 }, data: { ft: 100 } }), gone: async (c) => { if (!c.on?.actor) return; await M.ruleHurt(c, c.on, await M.ruleRoll(c, "10d6", `${c.on.name} falls 100 feet`), "bludgeoning"); await trip(c.on); } });
  add("sequester", { to: "targets", fx: { name: "Sequestered", st: ["invisible", "unconscious", "incapacitated"], immune: [], dur: null } });
  // Casting it inscribes the glyph; with creatures targeted, it goes off on them.
  const glyphs = { death: ["Death", "con"], discord: ["Discord", "con", { name: "Discord", immune: [], ch: [POOR, midi("disadvantage.ability.check.all")] }], fear: ["Fear", "wis", { name: "Fear", st: "frightened" }], hopeless: ["Hopelessness", "cha", { name: "Hopelessness", immune: [], ch: [midi("fail.attack.all")] }], insane: ["Insanity", "int", { name: "Insanity", st: "incapacitated", immune: [] }], pain: ["Pain", "con", { name: "Pain", st: "incapacitated", immune: [] }], sleep: ["Sleep", "wis", { name: "Sleep", st: ["unconscious", "incapacitated"], dur: 600, end: ["isDamaged"] }], stun: ["Stunning", "wis", { name: "Stunning", st: ["stunned", "incapacitated"] }] };
  add("symbol", { "2014": { to: "failed", pick: () => Object.fromEntries(Object.entries(glyphs).map(([k, v]) => [k, v[0]])), save: (c) => glyphs[c.pick]?.[1], noDamage: (c) => c.pick !== "death", fx: (c) => (glyphs[c.pick]?.[2] ? { dur: MIN, ...glyphs[c.pick][2] } : null) },
    "2024": { act: /^(discord|fear|pain|sleep|stunning)$/i, keep: true } });
  add("simulacrum", { to: "none", do: async (c) => { const t = c.targets[0]; if (!t) return; const d = t.actor.toObject(); delete d._id; d.name = `${t.actor.name} (Simulacrum)`; d.ownership = foundry.utils.deepClone(c.caster.ownership); d.effects = []; const half = Math.floor(hp(t).max / 2); d.system.attributes.hp = { ...d.system.attributes.hp, value: half, max: half, temp: 0 }; foundry.utils.setProperty(d, "prototypeToken.actorLink", true); const a = await Actor.implementation.create(d); const g = canvas.grid.size, td = (await a.getTokenDocument({ x: c.token.document.x + g, y: c.token.document.y })).toObject(); await canvas.scene.createEmbeddedDocuments("Token", [td]); M.ruleSay(c, `${esc(a.name)} stands ready with ${half} hit points. Its gear and spent spell slots are yours to set.`, { secret: true }); } });

  // ---- 8th level ----
  add("antimagic-field", { aura: { ft: 10, inside: () => ({ name: "Antimagic", immune: [], ch: [midi("fail.spell.all"), ...["msak", "rsak"].map((k) => midi(`fail.attack.${k}`))], text: "No spell can be cast here." }) } });
  add("antipathy-sympathy", { "2014": { to: "failed", pick: { frightened: "Antipathy", charmed: "Sympathy" }, fx: (c) => ({ name: c.pick === "charmed" ? "Sympathy" : "Antipathy", st: c.pick, dur: 10 * DAY }) } });
  add(["befuddlement", "feeblemind"], { to: "failed", "2014": { fx: { name: "Feeblemind", immune: [], dur: null, ch: [sys("abilities.int.value", 1, 5), sys("abilities.cha.value", 1, 5), midi("fail.spell.all")], text: "Saves again every 30 days. Greater Restoration, Heal or Wish ends it." } }, "2024": { fx: { name: "Befuddled", immune: [], dur: null, ch: [midi("fail.spell.all")], text: "Cannot cast spells or take the Magic action. Saves again every 30 days." } } });
  add("earthquake", { act: /^(cast|save|)$/i, to: "failed", do: async (c) => { for (const t of c.failed) await trip(t); },
    zone: { on: ["end"], who: (c, t) => t.actor.uuid === c.caster.uuid, do: quake } });
  async function quake(c) { const list = canvas.tokens.placeables.filter((t) => t.actor && t.actor.uuid !== c.caster.uuid && M.ruleInside(c.zone, t)); for (const t of (await M.ruleSub(c, list, { save: "dex" })).failed) await trip(t); }
  add("glibness", { to: "self", fx: { dur: HOUR, ch: [midi("min.ability.check.cha", 15), ...["dec", "itm", "prf", "per"].map((s) => midi(`min.skill.${s}`, 15))] } });
  add("incendiary-cloud", { act: /^(?!per turn)/i, zone: { on: ["enter", "end"], drift: 10, roll: () => ({ save: "dex", damage: [["10d8", "fire"]] }) } });
  add("maze", { to: "targets", strip: true, noRoll: true, fx: (c) => ({ name: "In the maze", st: "incapacitated", immune: [], tok: gone(), dur: 600, ot: "turn=start,actionSave=dialog,rollType=check,saveAbility=int,saveDC=20,label=Find the way out of the maze" }) });
  add("mind-blank", { to: "targets", fx: { dur: DAY, ch: [sys("traits.di.value", "psychic"), sys("traits.ci.value", "charmed")] } });
  add("sunburst", { to: "failed", fx: (c) => ({ name: "Blinded by the sunburst", st: "blinded", dur: MIN, ot: end(c, "con", "Sunburst") }) });

  // ---- 9th level ----
  add("astral-projection", { "2014": { to: "targets", fx: { name: "Astral body away", st: ["unconscious", "incapacitated"], immune: [], dur: null } } });
  const prisons = { burial: ["Buried", "restrained", gone], chaining: ["Chained", "restrained"], hedged: ["Hedged prison", [], gone], minimus: ["Minimus containment", "incapacitated"], slumber: ["Slumber", "unconscious"] };
  add("imprisonment", { to: "failed", pick: { burial: "Burial", chaining: "Chaining", hedged: "Hedged Prison", minimus: "Minimus Containment", slumber: "Slumber" }, fx: (c) => { const [name, st, tok] = prisons[c.pick]; return { name, st, immune: [], dur: null, ...(tok ? { tok: tok() } : {}) }; } });
  add("power-word-kill", { "2014": { to: "none", do: async (c) => { for (const t of c.targets.slice(0, 1)) { if (hp(t).value <= 100) await M.ruleKill(t); M.ruleSay(c, hp(t).value <= 0 ? `${esc(t.name)} dies.` : `${esc(t.name)} has too much life in it: nothing happens.`); } } } });
  add("prismatic-wall", { act: /^(cast|save|create wall|create globe|)$/i, noRoll: true, strip: true, noDamage: true, to: "none", turn: violet, zone: { on: ["enter"], who: (c, t) => t.actor.uuid !== c.caster.uuid, do: async (c, t) => { for (const n of [1, 2, 3, 4, 5, 6, 7]) if (hp(t).value > 0) await ray(c, n, [t], c.old ? "10d6" : "12d6"); } } });
  add("storm-of-vengeance", { act: /^(cast|save|create storm|)$/i, to: "failed", fx: (c) => ({ name: "Deafened by thunder", st: "deafened", dur: 300, link: false }),
    do: async (c) => { const p = at(c); await M.ruleFx(c, c.token, { name: "Storm of Vengeance", dur: MIN, k: "storm", data: { n: 1, x: p.x, y: p.y } }); },
    turn: { start: async (c, e) => {
      if (c.k !== "storm") return;
      const n = (c.data.n ?? 1) + 1, under = near(c.data, 360).filter((t) => t !== c.token);
      await e.setFlag("the-marshal", "spellRule.data", { ...c.data, n });
      if (n === 2) return void (await M.ruleSub(c, under, { damage: [[c.old ? "1d6" : "4d6", "acid"]], name: `${c.item.name} (acid rain)` }));
      if (n === 3) { const foes = under.filter((t) => t.document.disposition !== c.token.document.disposition).slice(0, 6); return void (await M.ruleSub(c, foes, { save: "dex", damage: [["10d6", "lightning"]], name: `${c.item.name} (lightning)` })); }
      if (n === 4) return void (await M.ruleSub(c, under, { damage: [["2d6", "bludgeoning"]], name: `${c.item.name} (hail)` }));
      if (n <= 10) await M.ruleSub(c, under, { damage: [["1d6", "cold"]], name: `${c.item.name} (freezing gale)` });
    } } });
  add("time-stop", { "2014": { to: "self", do: async (c) => { const n = await M.ruleRoll(c, "1d4 + 1", "turns in a row"); await M.ruleFx(c, c.token, { name: `Time Stop (${n} turns)`, dur: n * ROUND, k: "stop", data: { n } }); } } });
  add("weird", { "2014": { to: "failed", noDamage: true, fx: (c) => ({ name: "Weird", st: "frightened", ot: end(c, "wis", "Weird", "damageRoll=4d10,damageType=psychic,saveDamage=nodamage") }) }, "2024": { act: /^(?!end of)/i, to: "failed", fx: (c) => ({ name: "Weird", st: "frightened", ot: end(c, "wis", "Weird", "damageRoll=5d10,damageType=psychic,saveDamage=nodamage") }) } });

  // ---- Not in the free books, by name ----
  add("feign-death", { to: "targets", fx: { name: "Feigning death", st: ["blinded", "incapacitated"], immune: [], dur: HOUR, ch: [...STILL, ...ALL.filter((d) => d !== "psychic").map((d) => sys("traits.dr.value", d))] } });
  add("friends", { "2014": { to: "self", fx: { name: "Friends", dur: MIN, ch: [midi("advantage.ability.check.cha", "true")] } }, "2024": { to: "failed", fx: { name: "Friends", st: "charmed", dur: MIN, end: ["isDamaged"] } } });
  add("wall-of-light", { act: /^(?!beam)/i, to: "failed", fx: (c) => ({ name: "Blinded by the wall of light", st: "blinded", ot: end(c, "con", "Wall of Light") }), zone: { on: ["end"], roll: (c) => ({ damage: [[`${4 + c.up}d8`, "radiant"]] }) } });
})();
