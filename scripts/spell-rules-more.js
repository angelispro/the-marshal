globalThis.Marshal ??= {};

// 0.43.0: the rest of the spells no premade covers: the ones asked and answered, the ones that travel, the ones that change
// the ground, and the spells of other books. Same form as spell-rules-list.js; spell-rules.js explains the fields.
// Rules in short form, in our own words; numbers are the books'.
(() => {
  const M = globalThis.Marshal, L = M.SPELL_RULES, K = M.RULE_KIT;
  const { add, midi, sys, MOVES, STILL, ALL, HARD, POOR, end, DAY, HOUR, MIN, ROUND, isType, hp, has, esc, near, at, light, gone, trip, push, becomes, foe, living, OUTSIDERS } = K;
  const alias = (id, ...more) => { for (const k of more) L[k] = L[id]; };
  const feet = (a, b) => Math.round((Math.hypot(a.x - b.x, a.y - b.y) / canvas.grid.size) * canvas.grid.distance);
  const within = (c, p, ft) => { const max = (ft / canvas.grid.distance) * canvas.grid.size, d = Math.hypot(p.x - c.token.center.x, p.y - c.token.center.y), k = d > max ? max / d : 1; return { x: c.token.center.x + (p.x - c.token.center.x) * k, y: c.token.center.y + (p.y - c.token.center.y) * k }; };
  const WAYS = ["east", "southeast", "south", "southwest", "west", "northwest", "north", "northeast"];
  /** The compass word from one point to another. Pure. */
  M.ruleWay = (from, to) => WAYS[(Math.round(Math.atan2(to.y - from.y, to.x - from.x) / (Math.PI / 4)) + 8) % 8];
  const ownFx = (t, id, k) => [...(t?.actor?.effects ?? [])].find((e) => { const f = e.flags?.["the-marshal"]?.spellRule; return f?.id === id && (!k || f.k === k); });
  const keepData = async (c, data) => c.effect?.parent?.effects.has(c.effect.id) && c.effect.setFlag("the-marshal", "spellRule.data", { ...c.data, ...data });
  const zoneFlag = async (c, pick, more = {}) => { const d = c.template && fromUuidSync(c.template, { strict: false }); if (d) await d.setFlag("the-marshal", "zone", { pick, ...more }); return d; };
  const dice = async (f) => (await new Roll(String(f)).evaluate()).total;
  const TYPED = { acid: "Acid", cold: "Cold", fire: "Fire", lightning: "Lightning", thunder: "Thunder" };
  /** A spell that only marks who is under it, for as long as it lasts. Its rule is read off the token. */
  const mark = (text, more = {}) => ({ to: "targets", ...more, fx: { text, immune: [], ...(more.fx ?? {}) } });
  const old = (spec) => ({ "2014": spec });
  const oldMark = (text, more) => old(mark(text, more));

  // ---- Healing that does nothing for the dead and the made (2014) ----
  const mends = { "2014": { spare: (c, t) => !living(c, t) } };
  for (const id of ["cure-wounds", "healing-word", "mass-healing-word", "prayer-of-healing"]) add(id, mends);

  // ---- Words sent ----
  /** Words to a character's player, or through the GM to anyone else. */
  const letter = (n, text, near = false) => ({ keep: true, noAim: true, to: "none",
    ask: async (c) => {
      const t = near ? c.targets[0] : null; if (t) { const w = await M.ruleWrite(c.item.name, text); return w ? { to: t.actor.uuid, words: w } : false; }
      const who = Object.fromEntries(game.actors.filter((a) => a.type === "character" && a.uuid !== c.caster.uuid && game.users.some((u) => !u.isGM && u.character?.id === a.id)).map((a) => [a.uuid, a.name])), r = await M.ruleWrite(c.item.name, text, { to: { ...who, gm: "Through the GM" } });
      return r?.words ? r : false;
    },
    do: (c) => { const a = c.asked?.to !== "gm" ? fromUuidSync(c.asked?.to ?? "", { strict: false }) : null, words = M.ruleWords(c.asked?.words, n); if (!words) return; const name = a ? esc(a.name) : "someone the GM will find"; return M.ruleTell(c, [...M.rulePlayers(c.caster), ...M.rulePlayers(a)], `To ${name}: “${esc(words)}”${n === 25 ? "<br>An answer may be as long: 25 words." : ""}`); } });
  add("sending", letter(25, "Up to 25 words."));
  add("message", letter(60, "Whisper to your target. It can whisper back.", true));
  add("animal-messenger", old(letter(25, "What does the animal say? Up to 25 words, to someone you have described.")));
  add("illusory-script", letter(200, "What does the writing say to the one you chose?"));

  // ---- Questions the GM answers, in private ----
  /** How many times this spell was asked since the last long rest, and one more. */
  const askedBefore = async (c) => { const e = ownFx(c.token, c.r.id, "omen"), n = e?.flags["the-marshal"].spellRule.data?.n ?? 0; await M.ruleFx(c, c.token, { name: `${c.item.name}: asked today`, dur: null, link: false, immune: [], k: "omen", end: ["longRest"], data: { n: n + 1 } }); return n; };
  const answer = (c, html) => M.ruleTell(c, M.rulePlayers(c.caster), html);
  /** `signs`: fixed answers, else the GM writes one. `fades`: 25% more each time after the first that it fails; `lies`: what a failure does. */
  const oracle = ({ text, signs = null, fades = false, lies = false }) => ({ keep: true, noAim: true, to: "none", ask: async (c) => (await M.ruleWrite(c.item.name, text)) ?? false,
    do: async (c) => {
      const q = c.asked ? `“${esc(c.asked)}”` : "The spell is cast.", n = fades ? await askedBefore(c) : 0, lost = n > 0 && (await dice("1d100")) <= 25 * n, tellGM = (h) => M.ruleTell(c, [], h);
      if (lost && !lies) return answer(c, `${q}<br>No answer comes.`);
      if (lost && signs) { const k = Object.values(signs); const r = k[(await dice(`1d${k.length}`)) - 1]; await answer(c, `${q}<br>${esc(r)}`); return tellGM(`Asked ${n + 1} times since a long rest: that reading was random.`); }
      if (lost) await tellGM(`Asked ${n + 1} times since a long rest: this reading should be false.`);
      const a = signs ? signs[await M.ruleAsk(`${c.item.name}: ${c.caster.name}`, signs, c.asked ?? "")] : await M.ruleWrite(`${c.item.name}: ${c.caster.name}`, c.asked ? `Asked: ${c.asked}` : "What does the caster learn?");
      if (a) await answer(c, `${q}<br>${esc(a)}`);
    } });
  const omens = { weal: "Weal: good results", woe: "Woe: bad results", both: "Weal and woe", none: "Nothing special either way" };
  add("augury", { "2014": oracle({ text: "What do you plan to do in the next 30 minutes?", signs: omens, fades: true, lies: true }), "2024": oracle({ text: "What do you plan to do in the next 30 minutes?", signs: omens, fades: true }) });
  add("divination", { "2014": oracle({ text: "One question about something to happen within 7 days.", fades: true, lies: true }), "2024": oracle({ text: "One question about something to happen within 7 days.", fades: true }) });
  add("commune", oracle({ text: "Up to three questions with yes or no for an answer.", fades: true }));
  add("commune-with-nature", oracle({ text: "Which three things about the land? Terrain and water, plants, minerals, animals or peoples, powerful outsiders, other planes, buildings." }));
  add("legend-lore", oracle({ text: "Which person, place or object?" }));
  add("find-traps", oracle({ text: "Which way do you look?", signs: { yes: "There is a trap within 120 feet, in sight", no: "No trap within 120 feet, in sight" } }));
  add("speak-with-dead", { keep: true, to: "none",
    do: async (c) => { const t = c.targets[0]; c.data = { left: 5 }; if (!t) return; if (ownFx(t, "speak-with-dead")) { c.stop = true; return M.ruleSay(c, `${esc(t.name)} was questioned within the last 10 days: the spell fails.`); } if (hp(t)?.value > 0 && !has(t, "dead")) { c.stop = true; return M.ruleSay(c, `${esc(t.name)} is not dead.`); } await M.ruleFx(c, t, { name: "Questioned in death", dur: 10 * DAY, link: false, immune: [] }); },
    again: { free: true, now: true, dur: 600, text: (c) => `The dead can answer ${c.data.left ?? 5} more question${c.data.left === 1 ? "" : "s"}.`, ask: async (c) => (await M.ruleWrite(c.item.name, "Your question to the dead.")) || null,
      do: async (c) => { const left = (c.data.left ?? 5) - 1; if (left < 0) return; const a = await M.ruleWrite(`${c.item.name}: ${c.caster.name}`, `Asked: ${c.asked}`); if (a === null) return; await answer(c, `“${esc(c.asked)}”<br>${esc(a || "The dead say nothing.")}`); if (left) { c.data = { ...c.data, left }; await keepData(c, { left }); } else await c.effect.delete(); } } });

  // ---- Things found ----
  /** The GM points at it; the caster learns the way, when it is near enough. */
  const seek = (ft, text, line) => ({ keep: true, noAim: true, ask: async (c) => (await M.ruleWrite(c.item.name, text)) || false, to: "none",
    do: async (c) => {
      const k = await M.ruleAsk(`${c.item.name}: ${c.caster.name}`, { map: "Click where it is", no: "Out of reach, or blocked", me: "I'll say it myself" }, `Looking for: ${c.asked}`); if (!k || k === "me") return;
      const p = k === "map" ? await M.rulePoint(`${c.item.name}: click where it is.`) : null; if (k === "map" && !p) return;
      const d = p ? feet(c.token.center, p) : Infinity;
      await answer(c, d <= ft ? `${esc(c.asked)}: ${line ? `${d} feet ` : ""}to the ${M.ruleWay(c.token.center, p)}.` : `${esc(c.asked)}: nothing within reach.`);
    } });
  add("locate-object", seek(1000, "Which object, or what kind of object? Within 1,000 feet.", false));
  add("locate-creature", seek(1000, "Which creature, or what kind? Within 1,000 feet.", false));
  add("locate-animals-or-plants", seek(5 * 5280, "Which kind of beast or plant? Within 5 miles.", true));
  add("find-the-path", seek(Infinity, "Which place do you know, on this plane?", true));

  // ---- Food, water and small things made ----
  const give = (c, name, quantity, text, more = {}) => c.caster.createEmbeddedDocuments("Item", [{ name, type: "consumable", img: c.item.img, flags: { "the-marshal": { sub: true } }, system: { type: { value: "food" }, quantity, description: { value: `<p>${text}</p>` }, ...more } }]);
  add("create-food-and-water", { keep: true, noAim: true, to: "none", do: async (c) => { await give(c, "Created Food", 15, "Bland and filling: feeds one creature for a day. Spoils after 24 hours."); await give(c, "Created Water (2 gallons)", 15, "Clean water: enough for one creature for a day."); M.ruleSay(c, `Food and water for fifteen are on ${esc(c.caster.name)}'s sheet.`); } });
  add("create-or-destroy-water", { keep: true, noAim: true, act: /fog|destroy|^cast$|^utility$|^$/i, to: "none", ask: async (c) => (c.old && /fog/i.test(c.act?.name ?? "") ? "fog" : c.template ? M.ruleAsk(c.item.name, { fog: "Destroy fog", water: "Water" }) : "water"),
    do: async (c) => { if (c.asked !== "fog") return; const p = at(c); if (!p) return; const l = M.spellAreas().filter((d) => { const f = d.uuid === c.template ? null : M.areaForm(d); return !!f && /fog cloud/i.test(M.areaItem(d)?.name ?? "") && feet(p, f) <= f.distance + 15; }); for (const d of l) await d.delete(); M.ruleSay(c, l.length ? "The fog is gone." : "No fog cloud there."); } });

  // ---- Company the 2014 items do not bring: the 2024 book's own tokens ----
  const actor24 = (id) => `Compendium.dnd5e.actors24.Actor.${id}`;
  const company = (ft, choices, more = {}) => old({ keep: true, noAim: true, to: "none", noRoll: true,
    ask: async (c) => { const k = Object.keys(choices), pick = k.length > 1 ? await M.ruleAsk(c.item.name, Object.fromEntries(k.map((x) => [x, choices[x][0]]))) : k[0]; if (!pick) return false; const p = await M.rulePoint(`${c.item.name}: click where it appears, within ${ft} feet. Escape puts it beside you.`); return { pick, ...(p ? within(c, p, ft) : { x: c.token.center.x + canvas.grid.size, y: c.token.center.y }) }; },
    do: async (c) => { const x = choices[c.asked?.pick]; if (!x) return; const t = await M.ruleConjure(c, actor24(x[1]), within(c, c.asked, ft), more.look?.(c) ?? {}); if (t) await M.ruleFx(c, c.token, { name: c.item.name, k: "company", immune: [], dur: more.dur }); },
    gone: (c) => (c.k === "company" ? M.ruleDismiss(c) : null) });
  const IMAGES = { object: ["An object", "phbiluObject0000"], creature: ["A creature", "dmgIllusoryCreat"], sense: ["A sound, a smell or something else", "phbiluSensory000"] };
  const { creature, ...PLAIN } = IMAGES;
  add("minor-illusion", company(30, PLAIN)); add("silent-image", company(60, { object: IMAGES.object, creature: IMAGES.creature })); add("major-image", company(120, IMAGES));
  add("programmed-illusion", company(120, IMAGES, { dur: null }));
  add("project-image", company(5000, { me: ["Your image", "dmgIllusoryCreat"] }, { look: (c) => ({ name: c.token.name, img: c.token.document.texture.src }) }));
  add("floating-disk", company(30, { disk: ["Disk", "phbsplFloatingDi"] })); alias("floating-disk", "tensers-floating-disk");
  add("phantom-steed", company(30, { steed: ["Steed", "phbsumPhantomSte"] }, { look: () => ({ name: "Phantom Steed" }) }));
  add("clairvoyance", company(5280, { sensor: ["Sensor", "phbInvisibleSens"] }));
  add("secret-chest", company(5, { chest: ["Chest", "phbsplSecretChes"] }, { dur: null })); alias("secret-chest", "leomunds-secret-chest");
  add("continual-flame", old({ keep: true, noAim: true, to: "none", do: async (c) => { const t = c.targets[0] ?? c.token; await M.ruleFx(c, t, { name: "Continual Flame", dur: null, link: false, immune: [], tok: light(20, 40, "#ffb366"), text: "Bright light for 20 feet, with no heat. It cannot be put out." }); } }));

  // The dead a spell leaves standing: a humanoid killed by it rises for the caster.
  const rise = async (c, list) => { await new Promise((r) => setTimeout(r, 1500)); for (const t of list) { if (!t.actor || hp(t).value > 0 || !isType(t, "humanoid")) continue; const z = await M.ruleConjure(c, actor24("mmZombie00000000"), t.center, { name: `${t.name} (zombie)` }); if (!z) continue; await M.ruleKeep(z); await t.document.update({ hidden: true }); M.ruleSay(c, `${esc(t.name)} rises as a zombie.`); } };
  add("finger-of-death", { keep: true, act: /^(cast|save|negative energy save|)$/i, to: "none", do: (c) => rise(c, c.targets) });
  add("negative-energy-flood", { to: "none", spare: (c, t) => isType(t, "undead"), do: async (c) => { for (const t of c.targets.filter((x) => isType(x, "undead"))) { const n = Math.floor((await M.ruleRoll(c, "5d12", `temporary hit points for ${t.name}`)) / 2); if (n > (hp(t).temp ?? 0)) await t.actor.update({ "system.attributes.hp.temp": n }); } await rise(c, c.targets.filter((x) => !isType(x, "undead"))); } });

  // ---- Marks: what the token should show ----
  add("water-breathing", oldMark("Breathes underwater.")); add("water-walk", oldMark("Walks on any liquid as if it were solid ground."));
  add("nondetection", oldMark("Hidden from divination: cannot be targeted by it or seen through its sensors.")); add("tongues", oldMark("Understands every spoken language and is understood by all."));
  add("speak-with-plants", oldMark("Plants within 30 feet can answer and act.", { to: "self" }));
  add("gentle-repose", mark("Does not decay and cannot become undead. These days do not count against raising the dead.", { fx: { dur: 10 * DAY, link: false } }));
  add("arcanists-magic-aura", oldMark("Read by divination as the caster chose.", { fx: { dur: DAY } })); alias("arcanists-magic-aura", "nystuls-magic-aura");
  add("telepathic-bond", oldMark("Speaks mind to mind with everyone in the bond, at any distance.")); L["rarys-telepathic-bond"] = mark("Speaks mind to mind with everyone in the bond, at any distance.");
  add("contingency", old({ to: "self", ask: async (c) => (await M.ruleWrite(c.item.name, "Which spell waits, and what sets it off?")) ?? false, fx: (c) => ({ name: "Contingency", dur: 10 * DAY, immune: [], text: c.asked || "A spell waits." }) }));
  add("seeming", old({ to: "none", do: async (c) => { for (const t of c.targets) if (!c.saved.includes(t) || t.document.disposition === c.token?.document.disposition) await M.ruleFx(c, t, { name: "Seeming", immune: [], text: "Wears the look the caster chose. An Investigation check against the spell's DC sees through it." }); } }));
  add("rope-trick", { to: "targets", noAim: true, fx: { name: "In the rope trick", immune: [], tok: gone(), text: "Out of reach in a space between. When the spell ends, whoever is inside drops out." } });
  add("magic-jar", old({ act: /./, to: "failed", fx: { name: "Soul in the jar", st: "incapacitated", immune: [], dur: null, ch: STILL, text: "The caster wears this body." } }));
  add("awaken", { to: "targets", do: async (c) => { for (const t of c.targets) { await M.ruleFx(c, t, { name: "Awakened", dur: null, link: false, immune: [], ch: [sys("abilities.int.value", 10, 4)], text: "Has an Intelligence of 10 and speaks one language the caster knows." }); await M.ruleFx(c, t, { name: "Friend of its awakener", st: "charmed", dur: 30 * DAY, link: false }); } } });
  // Held longer with a higher slot.
  M.BOUND_DAYS = { 5: 1, 6: 10, 7: 30, 8: 180, 9: 366 };
  add("planar-binding", { to: "failed", fx: (c, t) => (isType(t, "celestial", "elemental", "fey", "fiend") ? { name: "Bound to Service", dur: (M.BOUND_DAYS[c.level] ?? 1) * DAY, link: false, immune: [], text: "Must follow the caster's orders to the letter." } : null) });
  const KNOWN = { heard: ["Only heard of", 5], met: ["Met before", 0], well: ["Known well", -5] }, LINK = { none: ["Nothing", 0], likeness: ["A likeness or picture", -2], worn: ["Something it owned or wore", -4], body: ["Hair, a nail, or the like", -10] };
  M.scryDC = (dc, known, link) => dc - (KNOWN[known]?.[1] ?? 0) - (LINK[link]?.[1] ?? 0);
  add("scrying", old({ noRoll: true, to: "none",
    ask: async (c) => { const words = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v[0]])), known = await M.ruleAsk(c.item.name, words(KNOWN), "How well do you know the target?"), link = known && (await M.ruleAsk(c.item.name, words(LINK), "What do you have of it?")); return link ? { known, link } : false; },
    do: async (c) => { const t = c.targets[0]; if (!t) return M.ruleSay(c, `The target makes a Wisdom save against DC ${M.scryDC(c.dc, c.asked.known, c.asked.link)}. On a success it cannot be scried for 24 hours.`, { secret: true }); const { failed } = await M.ruleSub(c, [t], { save: "wis", dc: M.scryDC(c.dc, c.asked.known, c.asked.link) }); if (failed.length) await M.ruleFx(c, c.token, { name: `Scrying on ${t.name}`, immune: [], text: "Sees and hears the target through a sensor within 10 feet of it." }); else await M.ruleFx(c, t, { name: "Cannot be scried", dur: DAY, link: false, immune: [] }); } }));

  // ---- Stone, earth and shelter ----
  const depth = { meld: "Step into the stone", hurt: "The stone was damaged: 6d6", ruin: "The stone was destroyed: 50 damage" };
  add("meld-into-stone", { noAim: true, noRoll: true, noDamage: true, to: "none", ask: (c) => M.ruleAsk(c.item.name, depth),
    do: async (c) => { if (c.asked === "meld") return M.ruleFx(c, c.token, { name: "Melded into stone", immune: [], tok: gone(), dur: 8 * HOUR, text: "Sees nothing outside, and hears with disadvantage. Can cast spells on itself." }); if (!c.asked) return; const e = ownFx(c.token, "meld-into-stone"); if (e) await e.delete(); const kind = c.old ? "bludgeoning" : "force"; await M.ruleHurt(c, c.token, c.asked === "ruin" ? 50 : await M.ruleRoll(c, "6d6", "expelled from the stone"), kind); await trip(c.token); } });
  // The gap is cut out of one wall of the map, and the wall comes back as it was.
  /** A straight wall with a stretch taken out round a point: what is left of it, as [x0, y0, x1, y1]. Pure. */
  M.wallGap = ([x0, y0, x1, y1], p, wide) => { const len = Math.hypot(x1 - x0, y1 - y0) || 1, u = Math.max(0, Math.min(len, ((p.x - x0) * (x1 - x0) + (p.y - y0) * (y1 - y0)) / len)), a = Math.max(0, u - wide / 2), b = Math.min(len, u + wide / 2), pt = (d) => [Math.round(x0 + ((x1 - x0) * d) / len), Math.round(y0 + ((y1 - y0) * d) / len)]; return [a > 1 ? [x0, y0, ...pt(a)] : null, b < len - 1 ? [...pt(b), x1, y1] : null].filter(Boolean); };
  add("passwall", { noAim: true, keep: true, to: "none", ask: async (c) => { const p = await M.rulePoint(`${c.item.name}: click the wall, within 30 feet.`); return p ? { x: p.x, y: p.y } : false; },
    do: async (c) => {
      const p = c.asked, g = canvas.grid.size, off = (w) => { const q = foundry.utils.closestPointToSegment(p, { x: w.c[0], y: w.c[1] }, { x: w.c[2], y: w.c[3] }); return Math.hypot(q.x - p.x, q.y - p.y); };
      const list = [...canvas.scene.walls].filter((w) => !w.door && !w.flags?.["the-marshal"] && w.move && off(w) <= g * 0.75);
      if (!p || feet(c.token.center, p) > 35 || !list.length) return M.ruleSay(c, "No wall of the map is there, within 30 feet. Open the way by hand.", { secret: true });
      const saved = list.map((w) => w.toObject()), rest = list.flatMap((w) => M.wallGap(w.c, p, g).map((line) => { const o = w.toObject(); delete o._id; return { ...o, c: line, flags: { ...o.flags, "the-marshal": { gap: c.item.uuid } } }; }));
      await M.ruleFx(c, c.token, { name: "Passwall", dur: HOUR, k: "gap", immune: [], data: { scene: canvas.scene.id, saved } });
      await canvas.scene.deleteEmbeddedDocuments("Wall", list.map((w) => w.id), { marshalRule: true }); if (rest.length) await canvas.scene.createEmbeddedDocuments("Wall", rest);
    },
    gone: async (c) => { if (c.k !== "gap") return; const s = game.scenes.get(c.data.scene); if (!s) return; const l = [...s.walls].filter((w) => w.flags?.["the-marshal"]?.gap === c.item.uuid).map((w) => w.id); if (l.length) await s.deleteEmbeddedDocuments("Wall", l, { marshalRule: true }); await s.createEmbeddedDocuments("Wall", c.data.saved.filter((w) => !s.walls.has(w._id)), { keepId: true }); } });
  add("plant-growth", { keep: true, noAim: true, act: /^(?!enrich)/i, to: "none", rough: { cost: 4, stays: true }, do: (c) => (c.template ? M.ruleSay(c, "The overgrowth is a region on the map: each foot through it costs 4. Delete the region when it is cleared.", { secret: true }) : null) });
  add("tiny-hut", { keep: true, noAim: true, to: "none", noRoll: true, bar: { who: (c, t) => !!c.data.in && !c.data.in.includes(t.document.uuid) }, do: async (c) => { const d = c.template ? fromUuidSync(c.template, { strict: false }) : null; if (d) await zoneFlag(c, "hut", { in: [c.token.document.uuid, ...canvas.tokens.placeables.filter((t) => M.ruleInside(d, t)).map((t) => t.document.uuid)] }); } });
  alias("tiny-hut", "leomunds-tiny-hut");
  add("private-sanctum", { keep: true, noAim: true, to: "none", noRoll: true, pick: { sight: "Nothing sees in or out", open: "Leave it open to sight" }, wall: (doc) => (doc.flags?.["the-marshal"]?.zone?.pick === "sight" ? { open: true, sight: true } : null), do: async (c) => { const d = await zoneFlag(c, c.pick); if (d) await M.ruleWalls(d); await M.ruleAuras(); },
    zone: { inside: (c) => (c.data.pick ? { name: "Private Sanctum", immune: [], text: "No sound or sight passes the edge, no divination reaches in, and nothing teleports in or out, as the caster chose." } : null) } });
  alias("private-sanctum", "mordenkainens-private-sanctum");

  // Outsiders cannot enter; one more effect holds for those who fail the save.
  const HALLOWED = { courage: ["Courage", [sys("traits.ci.value", "frightened")]], light: ["Daylight", []], dark: ["Darkness", []], rest: ["Peaceful rest", []], fear: ["Fear", [], "frightened"], silence: ["Silence", [], ["silenced", "deafened"]], tongues: ["Tongues", []], still: ["No teleporting", []], ...Object.fromEntries(Object.entries({ ...TYPED, necrotic: "Necrotic", radiant: "Radiant", poison: "Poison", psychic: "Psychic", force: "Force" }).flatMap(([k, v]) => [[`r-${k}`, [`Resistance: ${v}`, [sys("traits.dr.value", k)]]], [`v-${k}`, [`Vulnerability: ${v}`, [sys("traits.dv.value", k)]]]])) };
  M.HALLOWED = HALLOWED;
  const kindly = (k) => k === "courage" || k === "tongues" || k === "rest" || k.startsWith("r-");
  const holy = (c, t) => { const x = HALLOWED[c.data.pick]; return x ? { name: `Hallow: ${x[0]}`, st: x[2] ?? [], immune: x[2] === "frightened" ? "frightened" : [], ch: x[1] } : null; };
  add("hallow", { keep: true, noAim: true, act: /^(cast|use|utility|)$/i, to: "none", noRoll: true, noDamage: true, pick: () => Object.fromEntries(Object.entries(HALLOWED).map(([k, v]) => [k, v[0]])), pickText: "Which effect does the ground hold?",
    bar: { who: (c, t) => !!c.data.pick && isType(t, ...OUTSIDERS.filter((x) => x !== "aberration")) },
    do: async (c) => { const d = c.template && (await zoneFlag(c, c.pick)); if (d && (c.pick === "light" || c.pick === "dark")) await canvas.scene.createEmbeddedDocuments("AmbientLight", [{ ...(M.areaPoint(d) ?? c.token.center), config: { bright: c.pick === "light" ? 60 : 0, dim: 60, negative: c.pick === "dark", color: c.pick === "light" ? "#fff3cf" : null, alpha: 0.2 }, flags: { "the-marshal": { daylight: c.item.uuid } } }]); await M.ruleAuras(); },
    zone: { on: ["enter", "start"], who: (c, t) => foe(c, t) && !!holy(c, t) && !kindly(c.data.pick) && !["light", "dark"].includes(c.data.pick) && !ownFx(t, "hallow", "inside"),
      do: async (c, t) => { const { failed } = await M.ruleSub(c, [t], { save: "cha" }); if (failed.length) await M.ruleFx(c, t, { ...holy(c, t), k: "inside", data: { key: c.zone.id }, dur: null, stack: true }); },
      inside: (c, t) => (kindly(c.data.pick ?? "") && !foe(c, t) ? holy(c, t) : null) } });

  // Glyphs and mouths wait for whoever comes near.
  const RUNES = TYPED;
  add("glyph-of-warding", { keep: true, noAim: true, act: /^(cast|save|explosive rune|)$/i, noRoll: true, noDamage: true, to: "none", pick: () => ({ ...RUNES }), pickText: "What does the glyph burst with?",
    ask: async (c) => { const p = await M.rulePoint(`${c.item.name}: click where the glyph is. Escape puts it under you.`); return p ? { x: p.x, y: p.y } : { x: c.token.center.x, y: c.token.center.y }; },
    do: async (c) => { await M.ruleCircle(c, c.asked, 5, { pick: c.pick, data: { lvl: c.level }, hidden: true }); M.ruleSay(c, "The glyph is on the map, seen by the GM. It bursts when an enemy steps on it; delete it to undo it.", { secret: true }); },
    zone: { on: ["enter"], who: (c, t) => foe(c, t) && !!c.data.pick, do: async (c) => { const p = M.areaPoint(c.zone), up = Math.max(0, (c.data.lvl ?? c.level) - 3), kind = c.data.pick; await c.zone.delete(); await M.ruleSub(c, near(p, 20), { save: "dex", damage: [[`${5 + up}d8`, kind]], name: `${c.item.name} (explosive rune)` }); } } });
  add("magic-mouth", { keep: true, noAim: true, to: "none", ask: async (c) => { const words = await M.ruleWrite(c.item.name, "What does the mouth say? Up to 25 words. It speaks when someone comes within 30 feet."); if (!words) return false; const p = await M.rulePoint(`${c.item.name}: click the object.`); return p ? { words, x: p.x, y: p.y } : false; },
    do: (c) => M.ruleCircle(c, within(c, c.asked, 30), 30, { pick: "mouth", data: { words: M.ruleWords(c.asked.words, 25) }, hidden: true }), zone: { on: ["enter"], who: (c, t) => t.actor.uuid !== c.caster.uuid && !!c.data.words, do: (c) => M.ruleSay(c, `“${esc(c.data.words)}”`) } });

  // ---- Travel ----
  const travel = (text) => ({ keep: true, noAim: true, to: "none", do: (c) => M.ruleTravel(c, [...new Set([c.token, ...c.targets])], text) });
  add("word-of-recall", { ...travel("The sanctuary: where do they arrive?"), act: /^(?!designate)/i });
  add("transport-via-plants", travel("The other plant: where do they come out?")); add("teleportation-circle", travel("The circle they step into opens where?")); add("dream-of-the-blue-veil", travel("Which world do they wake in?"));
  L["plane-shift"]["2024"] = travel("Which plane, and where?");
  add("gate", { keep: true, noAim: true, act: /./, to: "none", ask: async (c) => (await M.ruleAsk(c.item.name, { go: "Step through it", call: "Call a creature by name" })) ?? false, do: (c) => (c.asked === "go" ? M.ruleTravel(c, [...new Set([c.token, ...c.targets])], "Where does the gate open?") : M.ruleSay(c, "The gate opens beside the creature named and pulls it through, if it is on that plane. It acts as the GM decides.")) });
  const stride = async (c) => { const p = await M.rulePoint(`${c.item.name}: click the tree you step out of, within 500 feet.`); return p ? within(c, p, 500) : null; };
  add("tree-stride", { keep: true, noAim: true, to: "none", again: { free: true, now: true, dur: MIN, text: "Once each turn: step into a tree and out of another of its kind within 500 feet.", ask: stride, do: async (c) => { if (c.asked) await M.ruleMove(c.token, within(c, c.asked, 500), { jump: true }); } } });
  // Two rings: who steps onto one stands on the other.
  add("arcane-gate", { keep: true, noAim: true, to: "none", ask: async (c) => { const a = await M.rulePoint(`${c.item.name}: click the near portal.`), b = a && (await M.rulePoint(`${c.item.name}: click the far portal, within 500 feet.`)); return b ? { a: within(c, a, 10), b: within(c, b, 500) } : false; },
    do: async (c) => { const a = await M.ruleCircle(c, c.asked.a, 5, { pick: "gate" }), b = await M.ruleCircle(c, c.asked.b, 5, { pick: "gate" }); if (a && b) { await a.setFlag("the-marshal", "zone.other", b.id); await b.setFlag("the-marshal", "zone.other", a.id); } },
    zone: { on: ["enter"], do: async (c, t) => { const o = M.spellArea(c.data.other); if (!o) return; M.ruleOnce(o, t); await M.ruleMove(t, M.areaPoint(o), { jump: true }); } } });
  add("instant-summons", { keep: true, noAim: true, to: "none", ask: async (c) => { const all = game.actors.contents.flatMap((a) => a.items.filter((i) => i.flags?.["the-marshal"]?.recall === c.item.uuid)); if (all.length && (await M.ruleAsk(c.item.name, { call: `Call back ${all[0].name}`, mark: "Mark another object" })) === "call") return { call: true }; const l = Object.fromEntries(c.caster.items.filter((i) => ["weapon", "equipment", "consumable", "loot", "tool", "container"].includes(i.type)).map((i) => [i.id, i.name])), id = await M.ruleAsk(c.item.name, { ...l }, "Which object do you mark?"); return id ? { id } : false; },
    do: async (c) => { const marked = game.actors.contents.flatMap((a) => a.items.filter((i) => i.flags?.["the-marshal"]?.recall === c.item.uuid)); if (!c.asked.call) { for (const i of marked) await i.unsetFlag("the-marshal", "recall"); const i = c.caster.items.get(c.asked.id); if (i) { await i.setFlag("the-marshal", "recall", c.item.uuid); M.ruleSay(c, `${esc(i.name)} can be called back.`, { secret: true }); } return; }
      const i = marked[0]; if (!i) return; if (i.actor.uuid !== c.caster.uuid) { const d = i.toObject(); delete d._id; foundry.utils.setProperty(d, "system.equipped", false); d.system.container = null; await c.caster.createEmbeddedDocuments("Item", [d]); await i.delete(); } M.ruleSay(c, `${esc(i.name)} is in ${esc(c.caster.name)}'s hand.`); } });
  alias("instant-summons", "drawmijs-instant-summons");

  // ---- Sky ----
  const SKY = { clear: ["Clear", ""], fog: ["Fog", "fog"], rain: ["Rain", "rain"], storm: ["Storm", "rainStorm"], snow: ["Snow", "snow"], blizzard: ["Blizzard", "blizzard"] };
  add("control-weather", { keep: true, noAim: true, act: /./, to: "none", pick: () => Object.fromEntries(Object.entries(SKY).map(([k, v]) => [k, v[0]])),
    do: async (c) => { const was = ownFx(c.token, "control-weather", "sky")?.flags["the-marshal"].spellRule.data, scene = canvas.scene; await M.ruleFx(c, c.token, { name: "Control Weather", k: "sky", immune: [], data: { scene: scene.id, was: was?.scene === scene.id ? was.was : scene.weather ?? "" } }); await scene.update({ weather: SKY[c.pick]?.[1] ?? "" }); M.ruleSay(c, `The sky turns: ${SKY[c.pick]?.[0].toLowerCase()}. In the world it takes 1d4 x 10 minutes a step.`); },
    gone: async (c) => { if (c.k === "sky") await game.scenes.get(c.data.scene)?.update({ weather: c.data.was ?? "" }); } });

  // Constructs and other dead matter shake apart.
  add("shatter", { keep: true, to: "none", badSave: (c, t) => isType(t, "construct") });
  // The one area dnd5e draws, and three more where the caster clicks. Nobody is caught twice.
  add("meteor-swarm", old({ keep: true, to: "none", ask: async () => { const out = []; for (const n of ["second", "third", "fourth"]) { const p = await M.rulePoint(`Meteor Swarm: click where the ${n} meteor falls. Escape stops here.`); if (!p) break; out.push({ x: p.x, y: p.y }); } return { out }; },
    do: async (c) => { const list = [...new Set((c.asked?.out ?? []).slice(0, 3).flatMap((p) => near(p, 40)))].filter((t) => !c.targets.includes(t)); if (list.length) await M.ruleSub(c, list, { save: "dex", damage: [["20d6", "fire"], ["20d6", "bludgeoning"]] }); } })); // The 2024 item draws all four itself.
  add("wish", old({ keep: true, noRoll: true, noDamage: true, noAim: true, to: "none", ask: async (c) => (await M.ruleAsk(c.item.name, { copy: "Copy a spell of 8th level or lower", more: "Anything else" })) ?? false,
    do: async (c) => { if (c.asked !== "more") return; const days = await M.ruleRoll(c, "2d4", "days of weakness"); await M.ruleFx(c, c.token, { name: "Stress of the wish", dur: days * DAY, link: false, immune: [], ch: [sys("abilities.str.value", 3, 5)], text: "Until a long rest, casting a spell deals 1d10 necrotic damage for each of its levels." }); const r = await M.ruleRoll(c, "1d100", "33 or lower: never again"); if (r <= 33) M.ruleSay(c, `${esc(c.caster.name)} can never cast Wish again.`); } }));

  // ======== Other books ========

  // ---- Cantrips and 1st level ----
  const made = (c, t, name, sysData, k) => t.actor.createEmbeddedDocuments("Item", [{ name, img: c.item.img, flags: { "the-marshal": { sub: true, [k]: c.item.uuid } }, ...sysData }]);
  const unmake = async (actor, k, uuid) => { const l = actor?.items.filter((i) => i.flags?.["the-marshal"]?.[k] === uuid).map((i) => i.id) ?? []; if (l.length) await actor.deleteEmbeddedDocuments("Item", l); };
  add("magic-stone", { strip: true, noAim: true, noRoll: true, noDamage: true, to: "none", do: async (c) => { const t = c.targets[0] ?? c.token, id = foundry.utils.randomID(), pb = c.caster.system.attributes.prof ?? 2; await unmake(t.actor, "pebbles", c.item.uuid); await made(c, t, "Magic Stone", { type: "weapon", system: { type: { value: "simpleR" }, equipped: true, quantity: 1, uses: { max: "3", spent: 0, autoDestroy: true }, properties: ["mgc", "thr"], range: { value: 60, long: 60, units: "ft" }, activities: { [id]: { _id: id, type: "attack", activation: { type: "action", value: 1 }, consumption: { targets: [{ type: "itemUses", target: "", value: "1" }] }, attack: { ability: "none", flat: true, bonus: String(pb + c.mod), type: { value: "ranged", classification: "spell" } }, damage: { includeBase: false, parts: [{ number: 1, denomination: 6, bonus: String(c.mod), types: ["bludgeoning"] }] } } } } }, "pebbles"); await M.ruleFx(c, t, { name: "Magic Stone", dur: MIN, link: false, immune: [], k: "pebbles" }); }, gone: (c, e) => (c.k === "pebbles" ? unmake(e.parent, "pebbles", c.item.uuid) : null) });
  add("beast-bond", { to: "targets", fx: { name: "Beast Bond", dur: 600, immune: [], text: "Shares thoughts with the caster, and has advantage on attacks against creatures within 5 feet of the caster that it can see." } });
  const RITES = { age: ["Coming of age", DAY, [midi("optional.ceremony.label", "Coming of age"), midi("optional.ceremony.count", "1"), midi("optional.ceremony.check.all", "1d4"), midi("optional.ceremony.skill.all", "1d4")]], pledge: ["Dedication", DAY, [midi("optional.ceremony.label", "Dedication"), midi("optional.ceremony.count", "1"), midi("optional.ceremony.save.all", "1d4")]], wed: ["Wedding", 7 * DAY, [sys("attributes.ac.bonus", 2)]], dead: ["Funeral rite", 7 * DAY, []], atone: ["Atonement", null, []], water: ["Bless water", null, []] };
  add("ceremony", { noAim: true, strip: true, to: "none", pick: () => Object.fromEntries(Object.entries(RITES).map(([k, v]) => [k, v[0]])), do: async (c) => { const [name, dur, ch] = RITES[c.pick]; if (c.pick === "water") { await give(c, "Holy Water", 1, "A flask of water blessed by the rite.", { type: { value: "potion" } }); return M.ruleSay(c, `A flask of holy water is on ${esc(c.caster.name)}'s sheet.`); } if (c.pick === "atone") return M.ruleSay(c, "A willing creature whose alignment changed makes a DC 20 Insight check by its caster to return to what it was."); for (const t of c.targets) await M.ruleFx(c, t, { name, dur, ch, link: false, immune: [], text: { wed: "While within 30 feet of its partner.", dead: "Cannot become undead by anything less than Wish.", age: "Once on each ability check it chooses, for a day.", pledge: "Once on each saving throw it chooses, for a day." }[c.pick] ?? "" }); } });

  // ---- 2nd level ----
  add("air-bubble", mark("Breathes in any place.", { fx: { dur: DAY } })); add("beast-sense", mark("The caster sees and hears through this beast.")); add("immovable-object", mark("Fixed in place until the password is spoken. A Strength check against the spell's DC moves it.", { fx: { dur: HOUR } }));
  // Falls 60 feet a turn, softly.
  add("earthbind", { to: "failed", fx: { name: "Earthbound", immune: [], ch: [sys("attributes.movement.fly", 0, 5)], text: "Its flying speed is 0. In the air it sinks 60 feet a round." }, do: async (c) => { for (const t of c.failed) await sink(t); }, turn: { end: (c) => (c.on ? sink(c.on) : null) } });
  const sink = async (t) => { const e = t.document.elevation ?? 0; if (e > 0) await t.document.update({ elevation: Math.max(0, e - 60) }, { marshalRule: true }); };
  add(["glowing-coin", "jims-glowing-coin"], { to: "failed", fx: { name: "Dazzled by the coin", dur: MIN, end: ["isDamaged"], immune: [], ch: [midi("disadvantage.skill.prc"), sys("attributes.init.roll.mode", -1)] } });
  const TRICKS = [["the smell of apple pie", "wis", "charmed"], ["flowers and butterflies", "dex", "blinded"], ["a fit of giggles", "wis", "incapacitated"], ["drops of molasses", null, null]];
  const mischief = async (c, list) => { const n = (await M.ruleRoll(c, "1d4", "what the mischief brings")) - 1, [what, save, st] = TRICKS[n]; await M.ruleSay(c, `This turn: ${what}.`); if (save) { for (const t of (await M.ruleSub(c, list, { save })).failed) await M.ruleFx(c, t, { name: "Mischief", st, link: false, dur: 2 * ROUND, end: ["turnStartSource"] }); } else for (const t of list) await M.ruleFx(c, t, { name: "Mischief", link: false, immune: [], dur: 2 * ROUND, end: ["turnStartSource"], ch: K.HALF, text: "Difficult ground." }); };
  add(["nathairs-mischief"], { noRoll: true, noDamage: true, strip: true, to: "none", do: (c) => mischief(c, c.targets), again: { dur: MIN, text: "Use a bonus action to move the area up to 10 feet, target who is in it, and roll again.", do: (c) => mischief(c, c.targets) } });
  add("pyrotechnics", { pick: { burst: "Fireworks", smoke: "Smoke" }, strip: true, to: "none", noRoll: (c) => c.pick === "smoke", wall: (doc) => (doc.flags?.["the-marshal"]?.zone?.pick === "smoke" ? { open: true, sight: true } : null),
    do: async (c) => { if (c.pick === "burst") { for (const t of c.failed) await M.ruleFx(c, t, { name: "Blinded by fireworks", st: "blinded", link: false, dur: 2 * ROUND, end: ["turnEndSource"] }); return; } const p = at(c); if (!p) return; const d = await M.ruleCircle(c, p, 20, { pick: "smoke" }); if (d) await M.ruleFx(c, c.token, { name: "Smoke", dur: MIN, link: false, immune: [], k: "smoke", data: { doc: d.id } }); }, gone: async (c) => { if (c.k === "smoke") await M.spellArea(c.data.doc)?.delete(); } });
  add(["mind-whip", "tashas-mind-whip"], { to: "failed", fx: { name: "Mind Whip", immune: [], link: false, dur: 2 * ROUND, end: ["turnEnd"], text: "No reactions. On its next turn: a move, an action or a bonus action, only one of them." } });
  add("mind-spike", { "2014": { to: "failed", fx: { name: "Spiked", immune: [], text: "The caster always knows where it is, and it cannot hide from them." } } });
  add("warding-wind", { to: "none", aura: { ft: 10, inside: () => ({ name: "Warding Wind", st: "deafened", immune: [], ch: [midi("grants.disadvantage.attack.rwak")], text: "Deafened. Gas and small flames are blown away, and the ground is difficult for others." }) } });

  // ---- 3rd level ----
  add("catnap", { to: "targets", strip: true, noDamage: true, fx: (c, t) => (c.saved.includes(t) && !c.failed.includes(t) && foe(c, t) ? null : { name: "Catnap", st: ["unconscious", "incapacitated"], dur: 600, end: ["isDamaged"], link: false, text: "Sleeping the whole 10 minutes gives a short rest. Once each long rest." }) });
  add("erupting-earth", { keep: true, to: "none", rough: { cost: 2, stays: true } });
  add("fast-friends", { to: "failed", fx: { name: "Fast Friends", st: "charmed", dur: HOUR, end: ["isDamaged"], text: "Does what the caster asks in a friendly way. A new save whenever it is asked for something dangerous or is hurt." } });
  add("incite-greed", { to: "failed", fx: (c) => ({ name: "Greed", st: "charmed", ot: end(c, "wis", "Incite Greed"), text: "On its turn it can only move toward the gem, and does nothing but stare once beside it." }) });
  add("flame-arrows", { to: "targets", noAim: true, fx: { name: "Flame Arrows (12)", k: "quiver", immune: [], data: { n: 12 }, ch: [sys("bonuses.rwak.damage", "+1d6[fire]")] },
    struck: async (c, e, w) => { if (c.k !== "quiver" || w.activity.actionType !== "rwak") return; const n = (c.data.n ?? 12) - 1; if (n < 1) await e.delete(); else await e.update({ name: `Flame Arrows (${n})`, "flags.the-marshal.spellRule.data.n": n }); } });
  // Six meteors and two more a slot; one or two of them at a time.
  const meteors = async (c) => { const out = []; for (const n of ["first", "second"].slice(0, c.data?.left ?? 2)) { const p = await M.rulePoint(`${c.item.name}: click where the ${n} meteor bursts, within 120 feet. Escape stops.`); if (!p) break; out.push({ x: p.x, y: p.y }); } return out.length ? out : null; };
  const burst = async (c, list) => { for (const p of list) await M.ruleSub(c, near(p, 5), { save: "dex", damage: [["2d6", "fire"]] }); };
  add(["minute-meteors", "melfs-minute-meteors"], { noAim: true, strip: true, noRoll: true, noDamage: true, to: "none", ask: async (c) => (await meteors(c)) ?? [], do: async (c) => { const l = (c.asked ?? []).slice(0, 2); c.data = { left: 6 + 2 * c.up - l.length }; await burst(c, l); },
    again: { free: true, dur: 600, text: (c) => `Use a bonus action to send one or two meteors: ${c.data.left} left.`, ask: meteors, do: async (c) => { const l = (c.asked ?? []).slice(0, Math.min(2, c.data.left ?? 0)), left = (c.data.left ?? 0) - l.length; if (!l.length) return; c.data.left = left; await burst(c, l); if (left > 0) await keepData(c, { left }); else if (c.effect?.parent?.effects.has(c.effect.id)) await c.effect.delete(); } } });
  add("pulse-wave", { pick: { away: "Push them away", near: "Pull them in" }, to: "none", do: async (c) => { for (const t of c.failed) await push(c, t, c.pick === "near" ? -Math.min(15, Math.max(0, feet(t.center, c.token.center) - 5)) : 15); } });
  add("wall-of-sand", { keep: true, noAim: true, to: "none", rough: 3, wall: { open: true, sight: true }, zone: { inside: () => ({ name: "Wall of Sand", st: "blinded" }) } });
  add("wall-of-water", { keep: true, noAim: true, to: "none", rough: 2, zone: { inside: () => ({ name: "Wall of Water", immune: [], ch: [midi("grants.disadvantage.attack.rwak"), sys("traits.dr.value", "fire")] }) } });

  // Creatures a spell brings by name.
  const named = (name, dur) => ({ keep: true, noAim: true, to: "none", noRoll: true, do: async (c) => { const p = c.targets[0]?.center ?? { x: c.token.center.x + canvas.grid.size, y: c.token.center.y }; const t = await M.ruleConjure(c, name, p); if (t && dur) await M.ruleFx(c, c.token, { name: c.item.name, k: "company", dur, link: false, immune: [] }); else if (t) await M.ruleKeep(t); }, gone: (c) => (c.k === "company" ? M.ruleDismiss(c) : null) });
  add("tiny-servant", named("Tiny Servant", 8 * HOUR)); add("create-homunculus", named("Homunculus", null));

  // ---- 4th level ----
  add("elemental-bane", { pick: TYPED, to: "failed", fx: (c, t) => ({ name: `Elemental Bane (${c.pick})`, immune: [], ch: [sys(`traits.dm.amount.${c.pick}`, "2d6"), ...(t.actor.system.traits.dr.value.has(c.pick) ? [sys("traits.dv.value", c.pick)] : [])], text: "Loses its resistance to that damage, and takes 2d6 more of it the first time each turn." }) });
  const vine = async (c) => { const t = c.targets[0], v = c.data?.at; if (!t || !v) return; const from = { ...c, token: { ...c.token, center: v, document: c.token.document } }, pull = (ft) => push(from, t, -Math.min(ft, Math.max(0, feet(t.center, v) - 5))); if (feet(t.center, v) > 32) return M.ruleSay(c, `${esc(t.name)} is out of the vine's reach.`); if (c.old) { if ((await M.ruleSub(c, [t], { save: "dex" })).failed.length) await pull(20); return; } if ((await M.ruleSub(c, [t], { attack: "melee", damage: [[`${4 + c.up}d8`, "bludgeoning"]] })).hits.length) { await pull(30); await M.ruleFx(c, t, { name: "Held by the vine", st: "grappled", ch: STILL, text: `Escape DC ${c.dc}.` }); } };
  add("grasping-vine", { noRoll: true, noDamage: true, strip: true, to: "none", ask: async (c) => { const p = await M.rulePoint(`${c.item.name}: click where the vine grows. Escape puts it beside you.`); return p ? within(c, p, c.old ? 30 : 60) : { x: c.token.center.x + canvas.grid.size, y: c.token.center.y }; }, do: async (c) => { c.data = { at: c.asked }; await vine(c); }, again: { dur: MIN, text: "Use a bonus action to send the vine at your target.", do: vine } });
  add("gravity-sinkhole", { to: "none", do: async (c) => { const p = at(c); if (!p) return; const list = c.failed.sort((a, b) => feet(a.center, p) - feet(b.center, p)), spots = M.ruleSpread(list.length, p, canvas.grid.size); for (const [i, t] of list.entries()) await M.ruleMove(t, spots[i]); } });
  add("watery-sphere", { to: "failed", fx: (c, t) => (["huge", "grg"].includes(t.actor.system.traits.size) ? null : { name: "Held in the sphere", st: "restrained", ot: end(c, "str", "Watery Sphere") }) });
  // A fiend that serves only as long as it fails its saves.
  const fiend = (crOf) => ({ keep: true, noAim: true, noRoll: true, to: "none", ask: async (c) => { const form = await M.ruleForm(c.item.name, { types: ["fiend"], cr: crOf(c) }); if (!form) return false; const p = (await M.rulePoint(`${c.item.name}: click where it appears.`)) ?? { x: c.token.center.x + canvas.grid.size, y: c.token.center.y }; return { form, ...within(c, p, 60) }; } });
  add("summon-greater-demon", { ...fiend((c) => 5 + c.up), do: async (c) => { const src = await fromUuid(c.asked.form); if (!src?.pack || (src.system.details?.cr ?? 99) > 5 + c.up) return; const t = await M.ruleConjure(c, c.asked.form, c.asked, { own: false }); if (t) await M.ruleFx(c, c.token, { name: "Holding a demon", k: "demon", immune: [], data: { tok: t.document.uuid } }); },
    turn: { end: async (c, e) => { if (c.k !== "demon") return; const t = fromUuidSync(c.data.tok, { strict: false })?.object; if (!t?.actor) return; const { saved } = await M.ruleSub(c, [t], { save: "cha" }); if (!saved.length) return; await t.document.update({ disposition: CONST.TOKEN_DISPOSITIONS.HOSTILE }); M.ruleSay(c, `${esc(t.name)} breaks free. It fights whoever is nearest, and stays 1d6 rounds after the spell ends.`); await e.update({ "flags.the-marshal.spellRule.k": "loose" }); } },
    gone: async (c) => { if (c.k === "demon") return M.ruleDismiss(c); if (c.k === "loose") M.ruleSay(c, `The demon stays ${await dice("1d6")} more rounds. Take it off the map then.`, { secret: true }); } });
  add("infernal-calling", { ...fiend((c) => 6 + c.up), do: async (c) => { const src = await fromUuid(c.asked.form); if (!src?.pack || (src.system.details?.cr ?? 99) > 6 + c.up) return; const t = await M.ruleConjure(c, c.asked.form, c.asked, { own: false, side: CONST.TOKEN_DISPOSITIONS.NEUTRAL }); if (t) { await M.ruleFx(c, c.token, { name: "A devil called", k: "company", immune: [] }); M.ruleSay(c, `${esc(t.name)} owes nothing. Each turn: Deception, Intimidation or Persuasion against its Insight to have it obey.`); } }, gone: (c) => (c.k === "company" ? M.ruleDismiss(c) : null) });

  // ---- 5th level ----
  const WINDS = { gusts: "Gusts", down: "Downdraft", up: "Updraft" };
  add("control-winds", { keep: true, noAim: true, noRoll: true, to: "none", pick: WINDS, do: async (c) => { const d = await zoneFlag(c, c.pick); await M.ruleAuras(); if (d && c.pick === "down") for (const t of (await M.ruleSub(c, canvas.tokens.placeables.filter((x) => x.actor && M.ruleInside(d, x) && has(x, "flying")), { save: "str" })).failed) await trip(t); },
    zone: { inside: (c) => (c.data.pick ? { name: `Winds: ${WINDS[c.data.pick]}`, immune: [], ch: c.data.pick === "up" ? [] : [midi("grants.disadvantage.attack.rwak"), midi("disadvantage.attack.rwak")], text: { gusts: "Moving against the wind costs 1 more foot each foot.", down: "Flying creatures make a Strength save or are knocked prone.", up: "Falls slowed to nothing, and jumps go 10 feet higher." }[c.data.pick] } : null) } });
  add("immolation", { to: "failed", fx: (c) => ({ name: "Burning", immune: [], tok: light(30, 60, "#ff7a2a"), ot: `turn=end,saveAbility=dex,saveDC=${c.dc},saveMagic=true,damageRoll=4d6,damageType=fire,saveDamage=nodamage,label=Immolation` }) });
  add("maelstrom", { noRoll: true, noDamage: true, strip: true, noAim: true, to: "none", rough: 2, zone: { on: ["enter", "start"], do: async (c, t) => { const { failed } = await M.ruleSub(c, [t], { save: "str", half: false, damage: [["6d6", "bludgeoning"]] }); if (failed.length) await push({ ...c, token: { ...c.token, center: M.areaPoint(c.zone) } }, t, -Math.min(10, feet(t.center, M.areaPoint(c.zone)))); } } });
  const muddy = (d) => d.flags?.["the-marshal"]?.zone?.pick === "mud";
  add("transmute-rock", { noAim: true, strip: true, noRoll: true, noDamage: true, to: "none", pick: { mud: "Rock to mud", rock: "Mud to rock" }, rough: (d) => (muddy(d) ? 4 : d.flags?.["the-marshal"]?.zone?.pick === "rock" ? 2 : 0), do: async (c) => { const laid = await zoneFlag(c, c.pick); if (!laid) return; await M.ruleRough(await M.ruleLasts(laid)); if (c.pick === "rock") for (const t of (await M.ruleSub(c, c.targets, { save: "dex" })).failed) await M.ruleFx(c, t, { name: "Caught in stone", st: "restrained", link: false, dur: null, text: `A Strength check, DC 20, or breaking the stone frees it.` }); else for (const t of (await M.ruleSub(c, c.targets, { save: "str" })).failed) await mired(c, t); },
    zone: { on: ["enter", "end"], who: (c) => c.data.pick === "mud", do: async (c, t) => { for (const x of (await M.ruleSub(c, [t], { save: "str" })).failed) await mired(c, x); } } });
  const mired = (c, t) => M.ruleFx(c, t, { name: "Stuck in the mud", st: "restrained", link: false, dur: null, text: "Uses an action to pull itself free." });
  add("wrath-of-nature", { noAim: true, noRoll: true, noDamage: true, strip: true, to: "none", rough: 2,
    zone: { on: ["start"], who: (c, t) => t.actor.uuid === c.caster.uuid || foe(c, t), do: async (c, t) => { if (t.actor.uuid === c.caster.uuid) return; await M.ruleSub(c, [t], { save: "dex", half: false, damage: [["4d6", "slashing"]], name: `${c.item.name} (trees)` }); } },
    again: { dur: MIN, text: "Use a bonus action to throw a rock at your target in the area. Roots then try to hold it.", do: async (c) => { const t = c.targets[0]; if (!t) return; const { hits } = await M.ruleSub(c, [t], { attack: "ranged", damage: [["3d8", "bludgeoning"]], name: `${c.item.name} (rock)` }); if (hits.length && (await M.ruleSub(c, [t], { save: "str", name: `${c.item.name} (rock)` })).failed.length) await trip(t); if ((await M.ruleSub(c, [t], { save: "str", name: `${c.item.name} (roots)` })).failed.length) await M.ruleFx(c, t, { name: "Held by roots", st: "restrained", text: `An Athletics check, DC ${c.dc}, frees it.` }); } } });

  // ---- 6th level ----
  add("bones-of-the-earth", { to: "failed", fx: null, do: async (c) => { for (const t of c.failed) { await t.document.update({ elevation: (t.document.elevation ?? 0) + 30 }, { marshalRule: true }); } if (c.failed.length) M.ruleSay(c, "Lifted 30 feet on a pillar. Under a lower ceiling it takes 6d6 bludgeoning damage and is restrained."); } });
  add("investiture-of-wind", { act: /^(cast|utility|)$/i, to: "self", fx: { name: "Investiture of Wind", ch: [sys("attributes.movement.fly", 60, 4), midi("grants.disadvantage.attack.rwak")] }, again: { dur: 600, text: "Use your action: target who is in a 15 foot cube within 60 feet. 2d10 damage, and Large or smaller are pushed 10 feet.", do: async (c) => { for (const t of (await M.ruleSub(c, c.targets, { save: "con", damage: [["2d10", "bludgeoning"]] })).failed) if (!["huge", "grg"].includes(t.actor.system.traits.size)) await push(c, t, 10); } } });
  add("primordial-ward", { to: "self", fx: { ch: Object.keys(TYPED).map((d) => sys("traits.dr.value", d)), text: "When hurt by one of these, a reaction gives immunity to it until the end of the next turn; the resistances then end." } });
  const CAGE = { heal: "Steal life: 2d8 hit points", wise: "Borrow experience: advantage on the next roll", ask: "Ask the soul a question", eyes: "See through its eyes at a place it knew" };
  add("soul-cage", { noAim: true, strip: true, to: "none", do: (c) => { c.data = { left: 6 }; }, again: { free: true, now: true, dur: 8 * HOUR, text: (c) => `The caged soul can be used ${c.data.left ?? 6} more times.`, ask: (c) => M.ruleAsk(c.item.name, CAGE), do: async (c) => { const left = (c.data.left ?? 6) - 1; if (left < 0) return; if (c.asked === "heal") await c.caster.applyDamage(-(await M.ruleRoll(c, "2d8", "life stolen from the soul"))); else if (c.asked === "wise") await M.ruleFx(c, c.token, { name: "Borrowed experience", link: false, immune: [], dur: MIN, end: ["1Attack", "isSave", "isCheck", "isSkill"], ch: [midi("advantage.attack.all"), midi("advantage.ability.save.all"), midi("advantage.ability.check.all")] }); else M.ruleSay(c, c.asked === "ask" ? "The soul answers one question, briefly and truthfully." : "A sensor opens where the soul once was, for 10 minutes."); if (left) { c.data.left = left; await keepData(c, { left }); } else await c.effect.delete(); } } });
  add(["transformation", "tensers-transformation"], { to: "self", noDamage: true, fx: { name: "Transformation", k: "war", ch: [midi("advantage.attack.mwak"), midi("advantage.attack.rwak"), sys("bonuses.mwak.damage", "+2d12[force]"), sys("bonuses.rwak.damage", "+2d12[force]"), sys("abilities.str.proficient", 1, 4), sys("abilities.con.proficient", 1, 4), midi("fail.spell.all")], text: "Two attacks with the Attack action. No spells." }, do: async (c) => { if ((hp(c.token).temp ?? 0) < 50) await c.caster.update({ "system.attributes.hp.temp": 50 }); }, gone: async (c) => { if (c.k !== "war" || !c.on?.actor) return; if (hp(c.on).temp) await c.on.actor.update({ "system.attributes.hp.temp": 0 }); if ((await M.ruleSub(c, [c.on], { save: "con", dc: 15 })).failed.length) await c.on.actor.update({ "system.attributes.exhaustion": (c.on.actor.system.attributes.exhaustion ?? 0) + 1 }); } });

  // ---- 7th level ----
  add("draconic-transformation", { act: /^(cast|utility|)$/i, to: "self", noDamage: true, fx: { name: "Draconic Transformation", ch: [sys("attributes.movement.fly", 60, 4), sys("attributes.senses.blindsight", 30, 4)] }, again: { dur: MIN, text: "Use a bonus action to breathe: target who is in a 60 foot cone.", do: (c) => M.ruleSub(c, c.targets, { save: "dex", damage: [["6d8", "force"]], name: `${c.item.name} (breath)` }) } });
  /** Points shared out as evenly as whole numbers allow. Pure. */
  M.ruleShares = (total, n) => Array.from({ length: n }, (_, i) => Math.floor(total / n) + (i < total % n ? 1 : 0));
  add("power-word-fortify", { to: "none", noDamage: true, do: async (c) => { const l = (c.targets.length ? c.targets : [c.token]).slice(0, 6), s = M.ruleShares(120, l.length); for (const [i, t] of l.entries()) if ((hp(t).temp ?? 0) < s[i]) await t.actor.update({ "system.attributes.hp.temp": s[i] }); M.ruleSay(c, l.map((t, i) => `${esc(t.name)}: ${s[i]} temporary hit points`).join("<br>")); } });
  // What hurts one hurts the other. The blow passed on is not passed back.
  let passing = false;
  add("tether-essence", { to: "none", do: async (c) => { if (c.failed.length < 2) return M.ruleSay(c, "The tether does not take hold."); const [a, b] = c.failed; for (const [t, o] of [[a, b], [b, a]]) await M.ruleFx(c, t, { name: `Tethered to ${o.name}`, k: "tether", immune: [], data: { other: o.document.uuid } }); },
    hurt: async (c, e, lost) => { if (c.k !== "tether" || passing || !(lost > 0)) return; const o = fromUuidSync(c.data.other, { strict: false })?.object; if (!o?.actor || hp(o).value <= 0) return; passing = true; try { await o.actor.applyDamage(lost); await M.ruleSay(c, `${esc(o.name)} feels it too: ${lost} damage.`); } finally { passing = false; } } });
  add("whirlwind", { noAim: true, strip: true, to: "none", do: async (c) => { for (const t of c.failed) await caught(c, t); }, zone: { on: ["enter"], do: async (c, t) => { if ((await M.ruleSub(c, [t], { save: "dex", damage: [["10d6", "bludgeoning"]] })).failed.length) await caught(c, t); } } });
  const caught = async (c, t) => { if (["huge", "grg"].includes(t.actor.system.traits.size)) return; if ((await M.ruleSub(c, [t], { save: "str" })).failed.length) await M.ruleFx(c, t, { name: "Caught in the whirlwind", st: "restrained", text: `Rises 5 feet each turn. A Strength or Dexterity check, DC ${c.dc}, throws it clear.` }); };

  // ---- 8th level ----
  add(["horrid-wilting", "abi-dalzims-horrid-wilting"], { keep: true, to: "none", spare: (c, t) => !living(c, t), badSave: (c, t) => isType(t, "plant") || /water elemental/i.test(t.actor.name) });
  add("dark-star", { noRoll: true, noDamage: true, strip: true, noAim: true, to: "none", rough: 2, wall: { open: true, sight: true }, zone: { on: ["enter", "start"], roll: () => ({ save: "con", damage: [["8d10", "force"]] }), inside: () => ({ name: "Dark Star", st: ["blinded", "deafened", "silenced"], immune: [] }) } });
  const DRAGON = { acid: "Acid", cold: "Cold", fire: "Fire", lightning: "Lightning", necrotic: "Necrotic", poison: "Poison" };
  add("illusory-dragon", { act: /^(cast|save|summon|)$/i, noDamage: true, to: "failed", pick: DRAGON, fx: { name: "Fear of the dragon", st: "frightened", dur: MIN }, turn: { end: async (c) => { if (c.on && c.r.id === "illusory-dragon" && !c.k) await M.ruleResist(c, "wis"); } }, again: { pick: true, dur: MIN, text: "Use a bonus action to move the dragon and breathe: target who is in its 60 foot cone.", do: (c) => M.ruleSub(c, c.targets, { save: "int", damage: [["7d6", c.pick]], name: `${c.item.name} (breath)` }) } });
  add("maddening-darkness", { noRoll: true, noDamage: true, strip: true, noAim: true, to: "none", wall: { open: true, sight: true }, zone: { on: ["start"], roll: () => ({ save: "wis", damage: [["8d8", "psychic"]] }), inside: () => ({ name: "Maddening Darkness", st: "blinded", immune: [] }) } });
  add("telepathy", mark("Shares words, images and feelings with the caster at any distance on the same plane."));
  const TORN = { vision: async (c, t) => { if ((await M.ruleSub(c, [t], { save: "wis", damage: [["6d12", "psychic"]], half: false })).failed.length) await M.ruleFx(c, t, { name: "Vision of the Far Realm", st: "stunned", link: false, dur: ROUND, end: ["turnEnd"] }); }, rift: (c, t) => M.ruleSub(c, [t], { save: "dex", damage: [["8d12", "force"]], half: false }), hole: async (c, t) => { if ((await M.ruleSub(c, [t], { save: "str", damage: [["6d12", "force"]], half: false })).failed.length) await trip(t); }, chill: async (c, t) => { if ((await M.ruleSub(c, [t], { save: "con", damage: [["10d12", "cold"]], half: false })).failed.length) await M.ruleFx(c, t, { name: "Chill of the dark", st: "blinded", link: false, dur: ROUND, end: ["turnEnd"] }); } };
  M.tornBy = (n) => (n <= 2 ? "vision" : n <= 5 ? "rift" : n <= 8 ? "hole" : "chill");
  add("reality-break", { to: "failed", noDamage: true, fx: { name: "Reality broken", k: "torn", immune: [], text: "No reactions." }, turn: { start: async (c) => { if (c.k !== "torn" || !c.on) return; await TORN[M.tornBy(await M.ruleRoll(c, "1d10", `reality breaks round ${c.on.name}`))](c, c.on); }, end: async (c) => { if (c.k === "torn") await M.ruleResist(c, "wis"); } } });

  // ---- 9th level ----
  const slash = async (c) => { const t = c.targets[0]; if (!t) return; for (const n of [1, 2]) if (hp(t).value > 0) await M.ruleSub(c, [t], { attack: "melee", damage: [["4d12", "force"]], name: `${c.item.name} (${n})` }); };
  add("blade-of-disaster", { noRoll: true, noDamage: true, strip: true, to: "none", do: slash, again: { dur: MIN, text: "Use a bonus action to move the blade up to 30 feet and strike your target twice. It scores a critical hit on 18 to 20.", do: slash } });
  add("invulnerability", { to: "self", fx: { ch: ALL.map((d) => sys("traits.di.value", d)) } });
  add("mass-polymorph", becomes(["beast"], (t) => t.actor.system.details.level || t.actor.system.details.cr || 0, { many: true }));
  add("psychic-scream", { to: "failed", fx: (c) => ({ name: "Psychic Scream", st: ["stunned", "incapacitated"], immune: "stunned", dur: null, ot: end(c, "int", "Psychic Scream") }) });
  add("ravenous-void", { noRoll: true, noDamage: true, strip: true, noAim: true, to: "none", rough: 2, zone: { on: ["enter", "start"], do: async (c, t) => { const p = M.areaPoint(c.zone); if (feet(t.center, p) <= 20) await M.ruleSub(c, [t], { damage: [["5d10", "force"]] }); if (hp(t).value > 0 && (await M.ruleSub(c, [t], { save: "str" })).failed.length) await M.ruleFx(c, t, { name: "Pulled by the void", st: "restrained", dur: 2 * ROUND, end: ["turnStart"] }); } } });
  add("time-ravage", { to: "failed", fx: { name: "Aged to the brink", immune: [], dur: 30 * DAY, link: false, ch: [...K.HALF, POOR, midi("disadvantage.ability.check.all"), midi("disadvantage.ability.save.all")], text: "Thirty days from death by age. Only Wish, or Greater Restoration with a 9th level slot, undoes it." } });
})();
