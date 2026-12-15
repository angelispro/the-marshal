globalThis.Marshal ??= {};

// The card: look C, the trace. Built as a string from the finding kept on the
// chat message's flags, so the card always shows the message's present state
// (applied, mended, undone) and an old card redraws in today's words.
(() => {
  const M = globalThis.Marshal;
  const ABILITY = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
  const MARK = { bad: "&#10005;", info: "i" };

  /** One step's two pieces of text: what the step is, and what was found. */
  M.stepWords = (step, ctx) => {
    const { item, target, condition } = ctx;
    const reached = step.state !== "skip";
    switch (step.key) {
      case "hit":
        return [M.t("MARSHAL.Step.Hit", { item }), step.total != null && step.ac != null ? M.t("MARSHAL.Step.HitDetail", { total: step.total, ac: step.ac }) : ""];
      case "save":
        if (!reached) return [M.t("MARSHAL.Step.SaveSkip"), M.t("MARSHAL.Step.NotReached")];
        if (step.none) return [M.t("MARSHAL.Step.SaveNone"), M.t("MARSHAL.Step.SaveNoneDetail")];
        return [
          M.t("MARSHAL.Step.SaveFailed", { target }),
          step.total != null && step.dc != null
            ? M.t("MARSHAL.Step.SaveDetail", { ability: ABILITY[step.ability] ?? "", total: step.total, dc: step.dc }).trim()
            : step.dc != null ? M.t("MARSHAL.Step.SaveDetailShort", { dc: step.dc }) : ""
        ];
      case "effect":
        return [
          M.t("MARSHAL.Step.Effect", { condition, item }),
          !reached ? M.t("MARSHAL.Step.NotReached") : step.none ? M.t("MARSHAL.Step.EffectNone") : step.unlinked ? M.t("MARSHAL.Step.EffectUnlinked") : M.t("MARSHAL.Step.EffectOk")
        ];
      default:
        if (step.immune) return [M.t("MARSHAL.Step.Landed", { condition, target }), M.t("MARSHAL.Step.LandedImmune")];
        if (step.autoOff) return [M.t("MARSHAL.Step.Landed", { condition, target }), M.t("MARSHAL.Step.LandedAutoOff")];
        // 0.19.3: said plainly, "Grey Wolf was not frightened", not "Frightened on Grey Wolf did not happen".
        return [/exhaust/i.test(String(condition)) ? M.t("MARSHAL.Step.LandedNotExhaustion", { target }) : M.t("MARSHAL.Step.LandedNot", { target, condition: String(condition ?? "").toLowerCase() }), ""];
    }
  };

  /**
   * The card's inner HTML.
   * @param {object} data   the message flag: { finding, actor, item, itemUuid, seen, applied, mended, quiet, note }
   */
  M.cardHtml = (data) => {
    const f = data?.finding;
    if (!f) return "";
    const e = M.escape;
    const ctx = { item: data.item, target: f.target.name, targets: M.namesOf(data.targets?.length ? data.targets : [f.target]), condition: M.conditionName(f.condition) };
    const lower = { ...ctx, condition: ctx.condition.toLowerCase() };
    const steps = (f.steps ?? []).map((s, i) => {
      const [what, found] = M.stepWords(s, ctx);
      // 0.19.4: a step that went as it should shows its number, not a tick: a tick beside "Grey Wolf failed the save" read
      // like a contradiction. Only the step that broke wears a mark.
      const mark = s.state === "skip" || s.state === "ok" ? String(i + 1) : MARK[s.state];
      return `<li class="mar-step mar-${s.state}"><span class="mar-mk" aria-hidden="true">${mark}</span><div><b>${e(what)}</b>${found ? ` <span class="mar-d">${e(found)}</span>` : ""}</div></li>`;
    }).join("");
    const title = f.cause === "immune" ? M.t("MARSHAL.Card.Immune", { target: ctx.target }) : M.t("MARSHAL.Card.Broke", { n: f.brokeAt, of: f.of });
    const again = (data.seen ?? 0) > 1;
    const trace = `<ol class="mar-trace">${steps}</ol>`;
    const settled = !!(data.quiet);
    const buttons = [];
    if (!settled) {
      if (f.fixes.includes("apply")) {
        buttons.push(data.applied
          ? `<button type="button" class="mar-btn ck-btn" data-mar="undoApply">${e(M.t("MARSHAL.Do.Undo"))}: ${e(M.t("MARSHAL.Done.Applied", ctx))}</button>`
          : `<button type="button" class="mar-btn mar-main ck-btn ck-main" data-mar="apply">${e(M.t("MARSHAL.Do.Apply", ctx))}</button>`);
      }
      if (f.fixes.includes("mend")) {
        buttons.push(data.mended
          ? `<button type="button" class="mar-btn ck-btn" data-mar="undoMend">${e(M.t("MARSHAL.Do.Undo"))}: ${e(M.t("MARSHAL.Do.Mend", ctx))}</button>`
          : `<button type="button" class="mar-btn ck-btn" data-mar="mend">${e(M.t("MARSHAL.Do.Mend", ctx))}</button>`);
      }
    }
    // The tally: the same fault again in this fight, by whom and how often.
    const tally = M.tallyLine?.(data);
    const links = [];
    if (!settled && f.fault && !data.mended) links.push(`<button type="button" class="mar-link" data-mar="quiet">${e(M.t("MARSHAL.Do.NotAFault"))}</button>`);
    if (f.fault) links.push(`<button type="button" class="mar-link" data-mar="list">${e(M.t("MARSHAL.Do.OpenList"))}</button>`);
    // The family frame: the title in the header, who did what to whom small under it.
    return [
      `<div class="mar-card ck-card mar-cause-${e(f.cause)}" style="--ck-acc:${M.accent()}">`,
      M.head(title),
      `<p class="mar-kick">${e(M.t("MARSHAL.Card.Kicker", { actor: data.actor, item: data.item, targets: ctx.targets }))}${again ? ` <span class="mar-again">${e(M.t("MARSHAL.Card.Again", { count: data.seen }))}</span>` : ""}</p>`,
      // A fault seen before folds its steps away: the GM knows the story, they want the buttons.
      again ? `<details class="mar-fold"><summary>${e(M.t("MARSHAL.Card.Steps"))}</summary>${trace}</details>` : trace,
      `<p class="mar-why">${e(M.t(`MARSHAL.Why.${f.cause}`, lower))}</p>`,
      f.qualified ? `<p class="mar-catch">${e(M.t("MARSHAL.Card.Qualified"))}</p>` : "",
      f.phrase && f.qualified ? `<p class="mar-quote"><span>${e(M.t("MARSHAL.Card.TextSays"))}:</span> ${e(f.phrase)}</p>` : "",
      buttons.length ? `<div class="mar-btns">${buttons.join("")}</div>` : "",
      tally ? `<p class="mar-tally">${e(M.t("MARSHAL.Card.Tally", { names: tally.names }))} <span class="mar-d">${e(M.t("MARSHAL.Card.TallyCount", { count: tally.count }))}</span></p>` : "",
      data.note ? `<p class="mar-said">${e(data.note)}</p>` : "",
      links.length ? `<div class="mar-links">${links.join("")}</div>` : "",
      `</div>`
    ].join("");
  };
})();
