globalThis.Marshal ??= {};

// 0.21.0: the class check. Each hero's class is read against the same class in dnd5e's own book (2014: dnd5e.classes,
// 2024: dnd5e.classes24) and brought up to it: the steps it lacks are added to the class item itself, so dnd5e's own
// level-up window offers them (a feat or ability scores, Extra Attack, the subclass). Features the hero already has are
// linked to their step, never given twice; features the book gives at a level the hero has passed and the sheet lacks are
// listed, one press each. A class on the other rules (2014 in a 2024 world) is switched to the book's class for those rules.
// Every change is kept on the class item for Undo.
(() => {
  const M = globalThis.Marshal;
  const FLAG = "classCheck";

  /** A feature name for matching: case, brackets, apostrophes and punctuation dropped. Pure. */
  M.className = (s) => String(s ?? "").toLowerCase().replace(/\(.*?\)/g, " ").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  /** A compendium uuid with and without its ".Item." part read alike. Pure. */
  const sameUuid = (a, b) => !!a && !!b && String(a).replace(".Item.", ".") === String(b).replace(".Item.", ".");
  const clone = (o) => JSON.parse(JSON.stringify(o ?? null));
  const list = (adv) => (Array.isArray(adv) ? adv : Object.values(adv ?? {}));
  const levelOf = (a) => Number(a.level ?? 0) || 0;
  const byLevel = (a, b) => levelOf(a) - levelOf(b);

  /** Which rules a class follows: "2024" or "2014". Pure. */
  M.classRulesOf = (cls) => (String(cls?.system?.source?.rules ?? "") === "2024" ? "2024" : "2014");
  /** The rules to check against: the setting, or the world's dnd5e rules on "auto". Pure. */
  M.classTarget = (pick, worldRules) => (pick === "2014" || pick === "2024" ? pick : worldRules === "modern" ? "2024" : "2014");

  /** The levels a step's choices fall at (an ItemChoice keeps them by level). Pure. */
  const choiceLevels = (a) => (a.type === "ItemChoice" ? Object.keys(a.configuration?.choices ?? {}).map(Number).filter(Boolean) : [levelOf(a)]);
  /** A scale value's name, by its identifier or its title. Pure. */
  const scaleKey = (a) => a.configuration?.identifier || M.className(a.title).replace(/ /g, "-");

  /**
   * What it takes to bring a class up to the book. Pure.
   * cls: the class item's data; ref: the book's class data; names: uuid -> name for the book's features; items: the hero's
   * items [{ _id, name, type, origin, source }]; subclass: the hero's subclass item for this class, or null; target: "2014"
   * or "2024"; traits: the hero's proficiencies { skills, saves, armor, weapon, mastery, tool }; newId(): a fresh id.
   * Returns { status, adds, advancement, linked, missing, old, picks, early, next, rules, target }.
   *   status: "right" (nothing to do), "short" (steps to add), "switch" (to the other rules' class).
   */
  M.classPlan = ({ cls, ref, names = {}, items = [], subclass = null, target, traits = {}, newId, ownNames = [], bare = false }) => {
    // 0.21.1: a bare class (in the Items sidebar, on no hero) is read as level 0: every step is ahead, and none holds a value.
    const L = bare ? 0 : Number(cls.system?.levels ?? 0) || 0;
    const rules = M.classRulesOf(cls);
    const tgt = target ?? M.classRulesOf(ref);
    const sw = rules !== tgt;
    const have = list(cls.system?.advancement);
    const book = list(ref.system?.advancement).slice().sort(byLevel);
    const nameOf = (u) => names[u] ?? null;
    const byId = new Map(items.map((i) => [i._id, i]));
    // A step whose feature only says "pick your subclass" (Ranger Archetype, Primal Path): the Subclass step does that.
    const placeholders = new Set(book.filter((a) => a.type === "Subclass").map((a) => M.className(a.title)).filter(Boolean));
    const isPlaceholder = (n) => placeholders.has(M.className(n));
    // What the class already gives: the hero's items its own steps added, and those that say they came from it.
    const given = new Set();
    if (!sw) {
      // 0.21.1: and the features the class's own grants name (a D&D Beyond class names its own copies).
      for (const n of ownNames) if (n) given.add(M.className(n));
      for (const a of have) for (const id of Object.keys(a.value?.added ?? {})) { const it = byId.get(id); if (it) given.add(M.className(it.name)); }
      for (const it of items) if (String(it.origin ?? "").startsWith(`${cls._id}.`)) given.add(M.className(it.name));
    }
    // A hero's item for a book feature: by its compendium source, else by name. A feat, never a weapon of that name.
    const featureFor = (uuid, name) => items.find((i) => ["feat", "class", "subclass"].includes(i.type ?? "feat") && sameUuid(i.source, uuid))
      ?? items.find((i) => (i.type ?? "feat") === "feat" && M.className(i.name) === M.className(name));
    const out = { status: "right", rules, target: tgt, adds: [], advancement: null, linked: [], missing: [], old: [], picks: [], early: false, next: [] };
    const pick = (kind, level, title, extra = {}) => out.picks.push({ kind, level, title: title || "", ...extra });
    const future = (a, words) => { const lv = Math.min(...choiceLevels(a)); if (lv > L) out.next.push({ level: lv, words }); };

    // The grant of book features: past levels linked to the hero's own items, the rest listed as missing.
    const grant = (a, entries) => {
      const step = { ...clone(a), _id: sw ? a._id : newId(), configuration: { ...clone(a.configuration), items: entries.map((e) => clone(e)) } };
      delete step.value;
      if (levelOf(a) <= L) {
        const added = {};
        for (const e of entries) {
          const n = nameOf(e.uuid);
          const it = featureFor(e.uuid, n);
          if (it) { added[it._id] = e.uuid; out.linked.push({ itemId: it._id, advId: step._id, name: it.name }); }
          else out.missing.push({ level: levelOf(a), name: n, uuid: e.uuid, advId: step._id });
        }
        step.value = { added };
      } else for (const e of entries) out.next.push({ level: levelOf(a), words: nameOf(e.uuid) });
      return step;
    };

    if (!sw) {
      const ids = new Set(have.map((a) => a._id));
      for (const a of book) {
        if (ids.has(a._id)) continue; // the class came from this book: the step is there
        const lv = levelOf(a);
        if (a.type === "ItemGrant") {
          const entries = (a.configuration?.items ?? []).filter((e) => { const n = nameOf(e.uuid); return n && !isPlaceholder(n) && !given.has(M.className(n)); });
          if (entries.length) out.adds.push(grant(a, entries));
        } else if (a.type === "AbilityScoreImprovement") {
          if (have.some((h) => h.type === a.type && levelOf(h) === lv)) continue;
          const step = { ...clone(a), _id: newId(), value: { type: "asi" } };
          out.adds.push(step);
          if (lv <= L) pick("asi", lv, a.title); else out.next.push({ level: lv, words: "feat" });
        } else if (a.type === "Subclass") {
          if (have.some((h) => h.type === "Subclass")) continue;
          const step = { ...clone(a), _id: newId() };
          delete step.value;
          if (subclass) step.value = { document: subclass._id, uuid: subclass.source || subclass.uuid || "" };
          else if (lv <= L) pick("subclass", lv, a.title);
          else out.next.push({ level: lv, words: "subclass" });
          out.adds.push(step);
        } else if (a.type === "ScaleValue") {
          if (have.some((h) => h.type === "ScaleValue" && scaleKey(h) === scaleKey(a))) continue;
          out.adds.push({ ...clone(a), _id: newId() });
        } else if (a.type === "ItemChoice") {
          if (have.some((h) => h.type === "ItemChoice" && M.className(h.title) === M.className(a.title))) continue;
          const step = { ...clone(a), _id: newId() };
          delete step.value;
          out.adds.push(step);
          if (choiceLevels(a).some((lv2) => lv2 <= L)) pick("choice", Math.min(...choiceLevels(a)), a.title);
          future(a, a.title);
        } else if (a.type === "Trait") {
          // A trait the hero passed was set when the class was made; only ones still ahead are added (2024's masteries).
          if (lv > L && !have.some((h) => h.type === "Trait" && levelOf(h) === lv && (bare || M.className(h.title) === M.className(a.title)))) { out.adds.push({ ...clone(a), _id: newId() }); out.next.push({ level: lv, words: a.title }); }
        } else if (a.type === "HitPoints") {
          if (!have.some((h) => h.type === "HitPoints")) out.adds.push({ ...clone(a), _id: newId() });
        }
      }
      out.status = out.adds.length ? "short" : "right";
    } else {
      // The other rules' class: the book's steps whole, with what the hero has carried over onto them.
      const advancement = {};
      const oldAsi = have.filter((a) => a.type === "AbilityScoreImprovement" && levelOf(a) <= L && (a.value?.feat || Object.keys(a.value?.assignments ?? {}).length)).sort(byLevel);
      const used = new Set();
      const own = (kind) => (traits[kind] ?? []).map(String);
      for (const a of book) {
        const lv = levelOf(a);
        let step = clone(a);
        if (a.type === "ItemGrant") {
          const entries = (a.configuration?.items ?? []).filter((e) => { const n = nameOf(e.uuid); return n && !isPlaceholder(n); });
          step = grant(a, entries);
        } else if (a.type === "HitPoints") {
          step.value = clone(have.find((h) => h.type === "HitPoints")?.value ?? {});
        } else if (a.type === "Subclass") {
          delete step.value;
          if (subclass) { step.value = { document: subclass._id, uuid: subclass.source || subclass.uuid || "" }; }
          else if (lv <= L) pick("subclass", lv, a.title);
        } else if (a.type === "AbilityScoreImprovement") {
          if (lv <= L) { const was = oldAsi.shift(); step.value = was ? clone(was.value) : { type: "asi" }; if (!was) pick("asi", lv, a.title); }
          else { step.value = { type: "asi" }; out.next.push({ level: lv, words: "feat" }); }
        } else if (a.type === "ItemChoice") {
          delete step.value;
          const was = have.find((h) => h.type === "ItemChoice" && M.className(h.title) === M.className(a.title));
          if (was?.value) step.value = clone(was.value);
          else if (choiceLevels(a).some((lv2) => lv2 <= L)) pick("choice", Math.min(...choiceLevels(a)), a.title);
          future(a, a.title);
        } else if (a.type === "Trait") {
          delete step.value;
          if (lv <= L) {
            const mastery = a.configuration?.mode === "mastery";
            const chosen = [...(a.configuration?.grants ?? [])];
            let short = 0;
            for (const c of a.configuration?.choices ?? []) {
              const pool = c.pool ?? [];
              const fits = (k) => pool.some((p) => p === k || (p.endsWith("*") && k.startsWith(p.slice(0, -1))) || (p.endsWith(":*") && k.startsWith(p.slice(0, -2))));
              const kind = mastery ? "mastery" : String(pool[0] ?? "").split(":")[0];
              const mine = own(mastery ? "mastery" : kind === "skills" ? "skills" : kind === "tool" ? "tool" : kind).map((k) => (mastery ? `weapon:${k}` : k.includes(":") ? k : `${kind}:${k}`));
              const take = mine.filter((k) => fits(k) && !used.has(k) && !chosen.includes(k)).slice(0, c.count ?? 1);
              take.forEach((k) => used.add(k));
              chosen.push(...take);
              short += Math.max(0, (c.count ?? 1) - take.length);
            }
            step.value = { chosen };
            if (short) pick("trait", lv, a.title, { count: short });
          } else out.next.push({ level: lv, words: a.title });
        }
        advancement[step._id] = step;
      }
      out.advancement = advancement;
      // Features the old class gave that the new one does not.
      const keep = new Set(book.flatMap((a) => (a.configuration?.items ?? []).map((e) => M.className(nameOf(e.uuid)))));
      // The old class's own "pick your subclass" feature (Primal Path) is no feature to take off.
      for (const a of have) if (a.type === "Subclass" && a.title) keep.add(M.className(a.title));
      for (const it of items) if (String(it.origin ?? "").startsWith(`${cls._id}.`) && it.type === "feat" && !keep.has(M.className(it.name))) out.old.push({ itemId: it._id, name: it.name });
      out.status = "switch";
    }
    // A subclass taken before the book's level for it.
    const subAt = book.find((a) => a.type === "Subclass");
    if (subclass && subAt && levelOf(subAt) > L) out.early = true;
    out.next.sort((a, b) => a.level - b.level);
    return out;
  };

  /** One line of what the next levels now bring: "Extra Attack at 5; a feat or ability scores at 8, 12, 16, 19". Pure. */
  M.classNextWords = (next, t = (k, d) => d) => {
    const feats = [...new Set(next.filter((n) => n.words === "feat").map((n) => n.level))];
    const sub = next.find((n) => n.words === "subclass");
    const seen = new Set();
    const named = next.filter((n) => n.words && !["feat", "subclass"].includes(n.words)).map((n) => ({ ...n, words: String(n.words).replace(/\s*\(.*?\)\s*/g, " ").trim() })).filter((n) => !seen.has(n.words) && seen.add(n.words)).slice(0, 3);
    const parts = named.map((n) => t("MARSHAL.Class.At", { what: n.words, level: n.level }));
    if (sub) parts.push(t("MARSHAL.Class.SubAt", { level: sub.level }));
    if (feats.length) parts.push(t("MARSHAL.Class.FeatAt", { levels: feats.join(", ") }));
    return parts.join("; ");
  };

  // ---- In Foundry ----
  const t = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));
  const PACK = { 2014: "dnd5e.classes", 2024: "dnd5e.classes24" };

  /** The book's class for this identifier and rules, with its features' names. */
  M.classBook = async (identifier, rules) => {
    M._classBooks ??= new Map();
    const key = `${rules}.${identifier}`;
    if (M._classBooks.has(key)) return M._classBooks.get(key);
    const pack = game.packs.get(PACK[rules]);
    let found = null;
    if (pack) {
      const idx = await pack.getIndex({ fields: ["system.identifier", "type"] });
      const e = idx.find((x) => x.type === "class" && x.system?.identifier === identifier);
      if (e) {
        const doc = await pack.getDocument(e._id);
        const data = doc.toObject();
        const names = {};
        for (const a of list(data.system.advancement)) for (const it of [...(a.configuration?.items ?? []), ...(a.configuration?.pool ?? [])]) {
          if (names[it.uuid] === undefined) names[it.uuid] = (await fromUuid(it.uuid).catch(() => null))?.name ?? null;
        }
        found = { data, names, uuid: doc.uuid };
      }
    }
    M._classBooks.set(key, found);
    return found;
  };

  /** The heroes the check reads: characters a player owns, with a class. */
  M.classHeroes = () => (game.actors?.contents ?? []).filter((a) => a.type === "character" && a.hasPlayerOwner && a.items.some((i) => i.type === "class"));

  const heroTraits = (actor) => {
    const s = actor.system ?? {};
    return {
      skills: Object.entries(s.skills ?? {}).filter(([, v]) => v.value > 0).map(([k]) => `skills:${k}`),
      saves: Object.entries(s.abilities ?? {}).filter(([, v]) => v.proficient).map(([k]) => `saves:${k}`),
      armor: [...(s.traits?.armorProf?.value ?? [])].map((k) => `armor:${k}`),
      weapon: [...(s.traits?.weaponProf?.value ?? [])].map((k) => `weapon:${k}`),
      mastery: [...(s.traits?.weaponProf?.mastery?.value ?? [])],
      tool: Object.keys(s.tools ?? {}).map((k) => `tool:${k}`)
    };
  };
  const heroItems = (actor) => actor.items.map((i) => ({ _id: i.id, name: i.name, type: i.type, origin: i.flags?.dnd5e?.advancementOrigin ?? null, source: i._stats?.compendiumSource ?? null }));

  /** The names of the features a class's own grants give (resolved from their uuids, a relative one from the class). */
  const ownNames = async (cls) => {
    const out = [];
    for (const a of list(cls.toObject().system.advancement)) if (a.type === "ItemGrant") for (const e of a.configuration?.items ?? []) {
      const doc = await fromUuid(e.uuid, { relative: cls }).catch(() => null);
      if (doc?.name) out.push(doc.name);
    }
    return out;
  };

  /** The check of one class: the plan, with the book found (or why not). actor is null for a class in the Items sidebar. */
  M.classRow = async (actor, cls, target) => {
    const done = cls.getFlag?.(M.ID, FLAG) ?? null;
    const book = await M.classBook(cls.system.identifier, target);
    const sub = actor?.items.find((i) => i.type === "subclass" && i.system?.classIdentifier === cls.system.identifier) ?? null;
    const base = { actor, cls, done, sub };
    if (!book) return { ...base, plan: null };
    const plan = M.classPlan({ cls: cls.toObject(), ref: book.data, names: book.names, items: actor ? heroItems(actor) : [], subclass: sub ? { _id: sub.id, source: sub._stats?.compendiumSource ?? null, uuid: sub.uuid } : null, target, traits: actor ? heroTraits(actor) : {}, newId: () => foundry.utils.randomID(), ownNames: await ownNames(cls), bare: !actor });
    return { ...base, plan, book };
  };

  const toSet = (map) => Object.fromEntries(Object.entries(map).map(([id, step]) => [`system.advancement.${id}`, step]));

  /** Bring one class up to the book (or switch it), keeping everything Undo needs on the class item. */
  M.fixClass = async (actor, cls, target) => {
    const row = await M.classRow(actor, cls, target);
    const plan = row.plan;
    if (!plan || plan.status === "right") return null;
    const before = cls.toObject();
    const undo = { at: Date.now(), levels: cls.system.levels, status: plan.status, advancement: before.system.advancement, source: before.system.source, hd: before.system.hd, spellcasting: before.system.spellcasting, primaryAbility: before.system.primaryAbility ?? null, origins: {}, created: [], removed: [], picks: plan.picks, missing: plan.missing, old: plan.old, next: plan.next, early: plan.early };
    const update = { [`flags.${M.ID}.${FLAG}`]: undo, [`flags.${M.ID}.-=classKept`]: null };
    if (plan.status === "short") Object.assign(update, toSet(Object.fromEntries(plan.adds.map((a) => [a._id, a]))));
    else {
      for (const id of Object.keys(before.system.advancement ?? {})) update[`system.advancement.-=${id}`] = null;
      await cls.update(update);
      const b = row.book.data.system;
      const next = { "system.source": { ...b.source, book: b.source?.book || "SRD 5.2" }, "system.hd.denomination": b.hd?.denomination ?? before.system.hd?.denomination, "system.spellcasting": b.spellcasting ?? before.system.spellcasting, ...toSet(plan.advancement) };
      if (b.primaryAbility) next["system.primaryAbility"] = b.primaryAbility;
      for (const k of Object.keys(update)) delete update[k];
      Object.assign(update, next);
    }
    await cls.update(update);
    // Each linked feature says which step gave it, as dnd5e's own level-up does (and takes it off on a level down).
    const items = [];
    for (const l of actor ? plan.linked : []) {
      const it = actor.items.get(l.itemId);
      if (!it) continue;
      undo.origins[l.itemId] = it.flags?.dnd5e?.advancementOrigin ?? null;
      items.push({ _id: l.itemId, "flags.dnd5e.advancementOrigin": `${cls.id}.${l.advId}` });
    }
    if (items.length) await actor.updateEmbeddedDocuments("Item", items);
    await cls.setFlag(M.ID, FLAG, undo);
    // A switch rewrites the steps in two updates; the class keeps the second's flags. A run by itself is marked so Undo says so.
    return plan;
  };

  /** Add one missing book feature to the hero, on the step that gives it. */
  M.addClassFeature = async (actor, cls, advId, uuid) => {
    const src = await fromUuid(uuid);
    if (!src) return null;
    const data = src.toObject();
    data.flags = foundry.utils.mergeObject(data.flags ?? {}, { dnd5e: { advancementOrigin: `${cls.id}.${advId}` } });
    data._stats = { ...(data._stats ?? {}), compendiumSource: uuid };
    const [made] = await actor.createEmbeddedDocuments("Item", [data]);
    if (!made) return null;
    const undo = cls.getFlag(M.ID, FLAG) ?? { created: [] };
    await cls.update({ [`system.advancement.${advId}.value.added.${made.id}`]: uuid, [`flags.${M.ID}.${FLAG}`]: { ...undo, created: [...(undo.created ?? []), made.id], missing: (undo.missing ?? []).filter((m) => m.uuid !== uuid) } });
    return made;
  };

  /** Leave a missing feature out: it stops being listed. */
  M.skipClassFeature = async (cls, uuid) => {
    const undo = cls.getFlag(M.ID, FLAG);
    if (!undo) return;
    await cls.setFlag(M.ID, FLAG, { ...undo, missing: (undo.missing ?? []).filter((m) => m.uuid !== uuid), skipped: [...(undo.skipped ?? []), uuid] });
  };

  /** Take off a feature the old rules' class gave, kept for Undo. */
  M.removeOldFeature = async (actor, cls, itemId) => {
    const it = actor.items.get(itemId);
    if (!it) return;
    const undo = cls.getFlag(M.ID, FLAG) ?? {};
    await cls.setFlag(M.ID, FLAG, { ...undo, removed: [...(undo.removed ?? []), it.toObject()] });
    await it.delete();
  };

  /** Put a class back as it was before the check. */
  M.undoClass = async (actor, cls) => {
    const undo = cls.getFlag(M.ID, FLAG);
    if (!undo) return false;
    const update = {};
    for (const id of Object.keys(cls.toObject().system.advancement ?? {})) update[`system.advancement.-=${id}`] = null;
    await cls.update(update);
    // 0.21.1: an undone class is kept as it is: the check by itself leaves it alone from then on.
    await cls.update({ ...toSet(undo.advancement ?? {}), "system.source": undo.source, "system.hd": undo.hd, "system.spellcasting": undo.spellcasting, ...(undo.primaryAbility ? { "system.primaryAbility": undo.primaryAbility } : {}), [`flags.${M.ID}.-=${FLAG}`]: null, [`flags.${M.ID}.classKept`]: true });
    if (!actor) return true;
    const back = Object.entries(undo.origins ?? {}).filter(([id]) => actor.items.has(id)).map(([id, o]) => (o ? { _id: id, "flags.dnd5e.advancementOrigin": o } : { _id: id, "flags.dnd5e.-=advancementOrigin": null }));
    if (back.length) await actor.updateEmbeddedDocuments("Item", back);
    const made = (undo.created ?? []).filter((id) => actor.items.has(id));
    if (made.length) await actor.deleteEmbeddedDocuments("Item", made);
    if (undo.removed?.length) await actor.createEmbeddedDocuments("Item", undo.removed, { keepId: true });
    return true;
  };

  /** Every class the check reads: each hero's, then those in the Items sidebar. [actor or null, class item] */
  M.classPairs = () => [
    ...M.classHeroes().flatMap((a) => a.items.filter((i) => i.type === "class").map((c) => [a, c])),
    ...(game.items?.contents ?? []).filter((i) => i.type === "class").map((c) => [null, c])
  ];

  /**
   * 0.21.2: a level-up keeps the spells an item casts. dnd5e 5.3 ends a level-up by saving every item on the hero again,
   * changed or not. Saving an item that casts a spell (Hel's Quiver) makes dnd5e drop that spell's copy from the
   * spellbook and then update the copy it just dropped: red "Item ... does not exist!" notices, and the spell gone
   * from the sheet. Items the level-up left exactly as they were are taken out of that save; nothing else changes.
   */
  const same = (a, b) => {
    if (a === b) return true;
    if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    return ka.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]));
  };
  M.levelUpUnchanged = (current, toUpdate) => {
    const out = [];
    for (const data of toUpdate ?? []) {
      const was = current(data?._id);
      if (!was) continue;
      const { _stats: s1, ...a } = was; const { _stats: s2, ...b } = data;
      if (same(a, b)) out.push(data._id);
    }
    return out;
  };
  M.onLevelUpComplete = (manager, updates, toCreate, toUpdate) => {
    const actor = manager?.actor;
    if (!actor || !Array.isArray(toUpdate)) return;
    const drop = new Set(M.levelUpUnchanged((id) => actor.items.get(id)?.toObject(), toUpdate));
    for (let i = toUpdate.length - 1; i >= 0; i--) if (drop.has(toUpdate[i]?._id)) toUpdate.splice(i, 1);
  };

  /**
   * 0.21.1: the check by itself, as the GM loads the world: every class short of the book (or on the other rules) is
   * brought up to it, once. A class you undid is kept as it is. One private card says what changed. Missing features
   * from levels a hero has passed are never added by themselves: the window lists them.
   */
  M.classAutoRun = async () => {
    if (!game.users.activeGM?.isSelf || !game.settings.get(M.ID, "classAuto")) return [];
    const target = M.classCheckTarget();
    const done = [];
    for (const [actor, cls] of M.classPairs()) {
      if (cls.getFlag(M.ID, FLAG) || cls.getFlag(M.ID, "classKept")) continue;
      const plan = await M.fixClass(actor, cls, target);
      if (plan) done.push({ who: actor?.name ?? t("MARSHAL.Class.Sidebar"), cls: cls.name, plan });
    }
    if (!done.length) return done;
    const e = foundry.utils.escapeHTML ?? ((x) => x);
    const lines = done.map((d) => `<li>${e(t(d.plan.status === "switch" ? "MARSHAL.Class.AutoSwitch" : "MARSHAL.Class.AutoShort", { who: d.who, cls: d.cls, count: d.plan.adds.length, rules: target }))}</li>`).join("");
    const missing = done.reduce((n, d) => n + d.plan.missing.length, 0);
    const more = missing ? `<p>${e(t("MARSHAL.Class.AutoMissing", { count: missing }))}</p>` : "";
    await ChatMessage.create({
      content: M.frame({ cls: "mar-note", kicker: t("MARSHAL.Class.Title"), title: t("MARSHAL.Class.AutoTitle", { count: done.length }), body: `<ul class="mar-lines">${lines}</ul>${more}<div class="mar-links"><button type="button" class="mar-link" data-mar-open="classes">${e(t("MARSHAL.Class.Open"))}</button></div>` }),
      whisper: game.users.filter((u) => u.isGM).map((u) => u.id), speaker: { alias: t("MARSHAL.Title") }, flags: { [M.ID]: { note: true } }
    });
    return done;
  };

  /** The rules to check against in this world. */
  M.classCheckTarget = () => M.classTarget(game.settings.get(M.ID, "classRules"), game.settings.get("dnd5e", "rulesVersion"));

  /** What the window shows, one row a class. */
  M.classView = async () => {
    const target = M.classCheckTarget();
    const rows = [];
    for (const [actor, cls] of M.classPairs()) {
      const r = await M.classRow(actor, cls, target);
      const plan = r.plan;
      const d = r.done;
      const lv = cls.system.levels;
      const picks = (d?.picks ?? plan?.picks ?? []).map((p) => (p.kind === "asi" ? t("MARSHAL.Class.PickAsi", { level: p.level }) : p.kind === "subclass" ? t("MARSHAL.Class.PickSub", { level: p.level }) : p.kind === "trait" ? t("MARSHAL.Class.PickTrait", { title: p.title || t("MARSHAL.Class.AProficiency"), count: p.count, level: p.level }) : t("MARSHAL.Class.PickChoice", { title: p.title, level: p.level })));
      const status = d ? "done" : !plan ? "nobook" : plan.status;
      const nextWords = M.classNextWords((d?.next ?? plan?.next ?? []).filter((n) => n.level > lv), t);
      rows.push({
        actorId: actor?.id ?? "", clsId: cls.id, hero: actor?.name ?? t("MARSHAL.Class.Sidebar"), cls: cls.name, level: lv, rules: M.classRulesOf(cls), status,
        right: status === "right", short: status === "short", switching: status === "switch", done: !!d, nobook: status === "nobook",
        steps: plan?.adds?.length ?? 0,
        say: status === "short" ? t("MARSHAL.Class.Short", { count: plan.adds.length }) : status === "switch" ? t("MARSHAL.Class.Switch", { from: plan.rules, to: plan.target }) : status === "right" ? t("MARSHAL.Class.Right") : status === "done" ? t(d.status === "switch" ? "MARSHAL.Class.DoneSwitch" : "MARSHAL.Class.Done") : t("MARSHAL.Class.NoBook", { rules: target }),
        next: nextWords ? t(d ? "MARSHAL.Class.NextNow" : "MARSHAL.Class.Next", { what: nextWords }) : "",
        missing: (d?.missing ?? (status === "right" ? [] : plan?.missing ?? [])).map((m) => ({ ...m, label: t("MARSHAL.Class.Missing", { name: m.name, level: m.level }) })),
        canAdd: !!d,
        canUndo: !!d && Number(d.levels ?? lv) === Number(lv),
        levelled: !!d && Number(d.levels ?? lv) !== Number(lv) ? t("MARSHAL.Class.Levelled") : "",
        old: (d ? (d.old ?? []).filter((o) => actor?.items.has(o.itemId)) : status === "switch" ? plan.old : []).map((o) => ({ ...o, label: o.name })),
        oldDone: !!d,
        picks, early: (d?.early ?? plan?.early) ? t("MARSHAL.Class.Early", { level: lv }) : ""
      });
    }
    const todo = rows.filter((r) => r.short || r.switching);
    return { rows, target, worldRules: game.settings.get("dnd5e", "rulesVersion") === "modern" ? "2024" : "2014", pick: game.settings.get(M.ID, "classRules"), todo: todo.length, undoable: rows.filter((r) => r.done).length, empty: !rows.length };
  };

  const api = globalThis.foundry?.applications?.api;
  if (!api?.ApplicationV2) return;
  const { ApplicationV2, HandlebarsApplicationMixin } = api;
  class ClassWindow extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "the-marshal-classes", tag: "div", classes: ["the-marshal", "mar-window"],
      window: { title: "MARSHAL.Class.Title", icon: "fa-solid fa-user-shield", resizable: true },
      position: { width: 520, height: 640 },
      actions: { fix: ClassWindow.#onFix, fixAll: ClassWindow.#onFixAll, undo: ClassWindow.#onUndo, undoAll: ClassWindow.#onUndoAll, add: ClassWindow.#onAdd, skip: ClassWindow.#onSkip, takeOff: ClassWindow.#onTakeOff, rules: ClassWindow.#onRules, openSheet: ClassWindow.#onOpen }
    };
    static PARTS = { body: { template: "modules/the-marshal/templates/classes.hbs", scrollable: [""] } };
    async _prepareContext() { return M.classView(); }
    static #pair(target) { const actor = game.actors.get(target.dataset.actor) ?? null; return { actor, cls: actor ? actor.items.get(target.dataset.cls) : game.items.get(target.dataset.cls) }; }
    static async #run(key, fn) { await M.press(`classes.${key}`, async () => { try { await fn(); } catch (err) { console.error("Marshal | class check", err); ui.notifications?.error?.(t("MARSHAL.Class.Failed")); } }); this.render(); }
    static async #onFix(e, target) { const { actor, cls } = ClassWindow.#pair(target); if (cls) await ClassWindow.#run.call(this, cls.id, () => M.fixClass(actor, cls, M.classCheckTarget())); }
    static async #onUndo(e, target) { const { actor, cls } = ClassWindow.#pair(target); if (cls) await ClassWindow.#run.call(this, cls.id, () => M.undoClass(actor, cls)); }
    static async #onAdd(e, target) { const { actor, cls } = ClassWindow.#pair(target); if (cls) await ClassWindow.#run.call(this, `${cls.id}.${target.dataset.uuid}`, () => M.addClassFeature(actor, cls, target.dataset.adv, target.dataset.uuid)); }
    static async #onSkip(e, target) { const { cls } = ClassWindow.#pair(target); if (cls) await ClassWindow.#run.call(this, `${cls.id}.${target.dataset.uuid}`, () => M.skipClassFeature(cls, target.dataset.uuid)); }
    static async #onTakeOff(e, target) { const { actor, cls } = ClassWindow.#pair(target); if (cls) await ClassWindow.#run.call(this, `${cls.id}.${target.dataset.item}`, () => M.removeOldFeature(actor, cls, target.dataset.item)); }
    static async #onOpen(e, target) { const { actor, cls } = ClassWindow.#pair(target); (actor ?? cls)?.sheet?.render(true); }
    static async #onRules(e, target) { await game.settings.set(M.ID, "classRules", target.dataset.rules); this.render(); }
    static async #onFixAll() {
      const ok = await api.DialogV2.confirm({ window: { title: "MARSHAL.Class.Title" }, content: `<p>${t("MARSHAL.Class.FixAllAsk")}</p>`, rejectClose: false });
      if (!ok) return;
      await ClassWindow.#run.call(this, "all", async () => { const target = M.classCheckTarget(); for (const [actor, cls] of M.classPairs()) if (!cls.getFlag(M.ID, FLAG)) await M.fixClass(actor, cls, target); });
    }
    static async #onUndoAll() {
      const ok = await api.DialogV2.confirm({ window: { title: "MARSHAL.Class.Title" }, content: `<p>${t("MARSHAL.Class.UndoAllAsk")}</p>`, rejectClose: false });
      if (!ok) return;
      await ClassWindow.#run.call(this, "all", async () => { for (const [actor, cls] of M.classPairs()) { const d = cls.getFlag(M.ID, FLAG); if (d && Number(d.levels ?? cls.system.levels) === Number(cls.system.levels)) await M.undoClass(actor, cls); } });
    }
  }
  M.ClassWindow = ClassWindow;
  M.openClasses = () => { M.classWindow ??= new ClassWindow(); M.classWindow.render({ force: true }); return M.classWindow; };
})();
