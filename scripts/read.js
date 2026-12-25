globalThis.Marshal ??= {};

// Reading a feature's own words. Pure: text in, promises out. A promise is a
// condition the text says a target gets ("or be knocked prone"), with the gate
// it sits behind: a failed save, a hit, or nothing at all.
//
// This is a reader of English, so it guesses. It is tuned to stay quiet when
// unsure: a condition is only a promise when a promising verb governs it and
// nothing in the same clause turns it into a test ("if the target is prone").
(() => {
  const M = globalThis.Marshal;

  M.CONDITIONS = ["blinded", "charmed", "deafened", "frightened", "grappled", "incapacitated", "invisible", "paralyzed", "petrified", "poisoned", "prone", "restrained", "stunned", "unconscious"];
  const ABILITIES = { strength: "str", dexterity: "dex", constitution: "con", intelligence: "int", wisdom: "wis", charisma: "cha", str: "str", dex: "dex", con: "con", int: "int", wis: "wis", cha: "cha" };
  const ABILITY_WORD = "strength|dexterity|constitution|intelligence|wisdom|charisma|str|dex|con|int|wis|cha";

  /** A description as plain lower-case-safe text: tags gone, dnd5e's enrichers turned back into the words they stand for. */
  M.plainText = (html) => {
    let s = String(html ?? "");
    // [[/save ability=str dc=14]] or [[/save str 14]] reads as "DC 14 str saving throw".
    s = s.replace(/\[\[\/save([^\]]*)\]\](?:\{[^}]*\})?/gi, (_, body) => {
      const dc = /(?:dc=)?(\d{1,2})\b/i.exec(body)?.[1];
      const ab = new RegExp(`(?:ability=)?\\b(${ABILITY_WORD})\\b`, "i").exec(body)?.[1];
      return ` ${dc ? `DC ${dc} ` : ""}${ab ? `${ab} ` : ""}saving throw `;
    });
    s = s.replace(/\[\[\/(?:attack|damage|heal|check|skill|tool|r|roll)[^\]]*\]\](?:\{([^}]*)\})?/gi, (_, label) => ` ${label ?? ""} `);
    // &Reference[prone], &Reference[condition=prone]{Prone}, @UUID[...]{Prone}
    s = s.replace(/&(?:amp;)?Reference\[([^\]]*)\](?:\{([^}]*)\})?/gi, (_, body, label) => {
      if (label) return ` ${label} `;
      const named = /(?:condition=)?([a-z]+)/i.exec(body)?.[1];
      return ` ${named ?? ""} `;
    });
    s = s.replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, " $1 ").replace(/@\w+\[[^\]]*\]/g, " ");
    s = s.replace(/<\/(p|li|div|h\d|tr)>|<br\s*\/?>/gi, ". ").replace(/<[^>]*>/g, " ");
    s = s.replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&#39;|&rsquo;|[’‘]/g, "'").replace(/&quot;/gi, '"');
    // "[[/save ...]] saving throw" would otherwise read "saving throw saving throw".
    return s.replace(/\s+/g, " ").replace(/(saving throw)(?: saving throws?)+/gi, "$1").replace(/(\s*\.)+/g, ".").trim();
  };

  // Words that make a condition a promise when they govern it, and words that
  // turn the clause into a test, a cure or a ban instead ("a creature that has
  // the poisoned condition", "for as long as it is grappled").
  const PROMISE = /\b(is|are|be|becomes?|falls?|knocked|has|have|gains?|rendered|left)\b/;
  // 0.42.0: "the ally doesn't have the Incapacitated condition" (Sneak Attack) names a condition nobody gets.
  const BLOCK = /\b(if|while|unless|whenever|when|already|not|never|can't|cannot|isn't|aren't|wasn't|weren't|don't|doesn't|didn't|hasn't|haven't|won't|lacks?|lacking|without|neither|nor|immune|immunity|against|being|ends?|ending|ended|removes?|removing|cures?|suppress(?:es|ed|ing)?|can be|instead|that is|who is|which is|that are|who are|that has|who has|which has|that have|who have|which have|as long as|so long as|longer|other than|except)\b/;
  const JOINER = /^\s*(?:,|and|or|,\s*and|,\s*or|and also|and is|and it is)\s*$/;
  const CHOICE = new RegExp(`\\b(?:${M.CONDITIONS.join("|")})\\b,? or (?:the |be |become )?\\b(?:${M.CONDITIONS.join("|")})\\b`);
  const SAVE_WORD = /\b(saving throws?|saves?)\b/;
  const FAIL_WORD = /\bfail(?:s|ed|ure|ing)?\b/;

  /** Does the text only say a condition is absent ("doesn't have the Incapacitated condition"), and never promise it? Pure. */
  M.onlyAbsent = (html, condition, opts) => {
    if (!M.CONDITIONS.includes(condition)) return false;
    const absent = new RegExp(`\\b(?:don't|doesn't|didn't|hasn't|haven't|isn't|aren't|not|lacks?|without)\\b[^.;:,]{0,40}\\b${condition}\\b`, "i");
    return absent.test(M.plainText(html)) && !M.promisedConditions(html, opts).some((p) => p.condition === condition);
  };

  /**
   * The conditions a text promises.
   * @param {string} html  the item's or activity's description
   * @param {{hasAttack?: boolean}} [opts]
   * @returns {{condition: string, gate: "save"|"hit"|"auto", qualified: boolean, phrase: string, dc: number|null, ability: string|null}[]}
   */
  M.promisedConditions = (html, { hasAttack = false } = {}) => {
    const text = M.plainText(html);
    if (!text) return [];
    const found = new Map();
    const condRe = new RegExp(`\\b(${M.CONDITIONS.join("|")}|paralysed)\\b`, "g");
    let saveSeen = false;
    let lastDc = null;
    let lastAbility = null;
    let pendingDc = false;
    let section = null; // "failure" | "success" | "hit" from 2024 statblock labels
    for (const raw of text.split(/(?<=[.;!?:])\s+/)) {
      const sentence = raw.trim();
      if (!sentence) continue;
      const low = sentence.toLowerCase();
      const label = /^(failure or success|failure|success|hit or miss|hit|miss|trigger|response)\s*:$/.exec(low)?.[1];
      if (label) { section = label; continue; }
      const dcHit = new RegExp(`dc\\s*(\\d{1,2})\\s+(${ABILITY_WORD})\\b`).exec(low);
      if (dcHit) { lastDc = Number(dcHit[1]); lastAbility = ABILITIES[dcHit[2]]; }
      // The 2024 statblock form: "Strength Saving Throw: DC 14, one creature."
      const head = new RegExp(`^(${ABILITY_WORD}) saving throw:$`).exec(low);
      if (head) { lastAbility = ABILITIES[head[1]]; saveSeen = true; pendingDc = true; continue; }
      if (pendingDc) { pendingDc = false; const n = /^dc\s*(\d{1,2})\b/.exec(low); if (n) lastDc = Number(n[1]); }
      const mentionsSave = SAVE_WORD.test(low);
      if (mentionsSave) saveSeen = true;
      if (section === "success" || section === "miss") continue;

      let prev = null; // { end, accepted }
      condRe.lastIndex = 0;
      for (let m; (m = condRe.exec(low)); ) {
        const condition = m[1] === "paralysed" ? "paralyzed" : m[1];
        const before = low.slice(0, m.index);
        const after = low.slice(m.index + m[0].length);
        let accepted;
        if (prev && JOINER.test(low.slice(prev.end, m.index))) accepted = prev.accepted;
        else {
          // Only the clause the word sits in: "until this grapple ends, the target is restrained".
          const clause = before.slice(Math.max(before.lastIndexOf(","), before.lastIndexOf("(")) + 1).split(/\s+/).slice(-9).join(" ");
          const byVerb = PROMISE.test(clause);
          // "...immune to psychic damage, Divination spells, and the charmed condition": named, not given.
          const bySuffix = !byVerb && /^\s+condition\b/.test(after) && !/\b(immune|immunity|against|ends?|ending|removes?|cures?)\b/.test(before)
            // "a creature with the Prone condition has disadvantage": who it is, not what it gets.
            && !/\bwith(?: the| a)?\s*$/.test(before);
          const governed = byVerb || bySuffix;
          // "you fall prone": the user of the feature, not a target.
          accepted = governed && !BLOCK.test(clause) && !/\byou (?:fall|are|become|have|gain|also)\b/.test(clause)
            // "the messenger is incapacitated": the one who uses the feature, not its target.
            && !/\b(?:messenger|caster)\b/.test(clause);
        }
        prev = { end: m.index + m[0].length, accepted };
        if (!accepted) continue;
        let gate;
        if (section === "failure" || mentionsSave || (saveSeen && FAIL_WORD.test(low))) gate = "save";
        else if (section === "hit" || hasAttack) gate = "hit";
        else gate = saveSeen ? "save" : "auto";
        // A promise with a catch: a size limit, "by 5 or more", a second failure, a creature type.
        const qualified = /\bby \d+ or more\b|\b(?:large|medium|huge|small|tiny|gargantuan) or (?:smaller|larger)\b|\bsecond (?:time|save|saving throw)\b|\bthree times\b|\bif the target is (?!a creature\b)|\bother than\b/.test(low)
          || (gate !== "save" && saveSeen && !hasAttack)
          // One of several: "the Blinded or Deafened condition (your choice)". Only the bracketed pick: "each creature of
          // your choice ... or be frightened" names who is affected, not which condition, so it is plain (0.19.4).
          || /\((?:your|its|the caster's) choice\)/.test(low) || CHOICE.test(low)
          // A sentence that opens on its own condition ("If the neothelid takes 30 damage...") is a later event, not this action.
          // 0.23.0: "creatures are deafened while entirely inside it": only for as long as something else holds.
          || /^\s+while\b/.test(after)
          || (/^if\b/.test(low) && !/^if (?:the target is a creature\b|it fails\b|the (?:target|creature) fails\b|the (?:saving throw|save) fails\b|a (?:target|creature) fails\b)/.test(low));
        const escape = /\(escape dc\s*(\d{1,2})\s*\)/.exec(low);
        const entry = { condition, gate, qualified, escapeDc: escape && (condition === "grappled" || condition === "restrained") ? Number(escape[1]) : null, repeat: null, phrase: sentence.length > 180 ? `${sentence.slice(0, 177)}...` : sentence, dc: gate === "save" ? lastDc : null, ability: gate === "save" ? lastAbility : null };
        const old = found.get(condition);
        if (!old || (old.qualified && !qualified)) found.set(condition, entry);
      }
    }
    // "The target can repeat the saving throw at the end of each of its turns": every save-gated promise ends that way.
    const again = /\brepeat(?:s|ing)? th(?:e|is) sav(?:e|ing throw) at the (end|start) of each of (?:its|their|his|her) turns?\b/.exec(text.toLowerCase());
    if (again) for (const p of found.values()) if (p.gate === "save") p.repeat = again[1];
    return [...found.values()];
  };

  M.DAMAGE_TYPES = ["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"];
  /**
   * The damage types a text gives dice for: "plus 7 (2d6) poison damage", or a [[/damage 2d6 poison]] enricher.
   * A number with no dice and a bare "( ) damage" promise nothing the Marshal can check.
   * @returns {string[]}
   */
  M.promisedDamage = (html) => {
    const raw = String(html ?? "");
    const out = new Set();
    const types = M.DAMAGE_TYPES.join("|");
    for (const m of raw.matchAll(/\[\[\/damage([^\]]*)\]\]/gi)) {
      if (!/\d+d\d+/i.test(m[1])) continue;
      for (const t of m[1].toLowerCase().matchAll(new RegExp(`\\b(${types})\\b`, "g"))) out.add(t[1]);
    }
    const text = M.plainText(raw.replace(/\[\[\/damage[^\]]*\]\](?:\{[^}]*\})?/gi, " ")).toLowerCase();
    for (const m of text.matchAll(new RegExp(`\\d+d\\d+(?:\\s*[+-]\\s*\\d+)?\\s*\\)?\\s*(${types}) damage`, "g"))) out.add(m[1]);
    return [...out];
  };
})();
