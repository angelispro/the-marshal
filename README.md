# Marshal

Combat help for the Gamemaster, for Foundry VTT 13 and 14 with dnd5e 5 and 6. It works best with midi-qol (13.0.55 or newer on Foundry 13).

## Install and first use

1. On Foundry's setup screen, open **Add-on Modules**, press **Install Module**, and paste this into **Manifest URL**:
   `https://github.com/angelispro/the-marshal/releases/latest/download/module.json`
2. Launch your world, open **Manage Modules**, turn on Marshal (and midi-qol, for everything past initiative), and save.
3. As GM you get one private card saying what Marshal does. In a world new to Marshal, How much Marshal says starts on Light: the notes that stop a rule going wrong, your turn notes and the fight summary, with no immunity, reach or forgotten-trait reminders and no turn lines to the players. Change it in Configure Settings, Marshal settings.
4. Open the dry run (from the card, or the clipboard button among the Token tools, then its foot): it reads the creatures on the scene and mends what is clear, with Undo.
5. With a player online, run the rehearsal once (`/marshal rehearse`) to see every part work in your world.

## What it does

**Rolls initiative as creatures join.** Any combatant the players do not own gets its initiative the moment it is added to the tracker. The rolls can be kept private, and creatures of the same kind can share one roll.

**Tells you when a condition did not land.** After each action, Marshal reads the feature's own text. When the text promises a condition (prone, poisoned, grappled and so on) and a target that was hit or failed its save did not get it, you get a private card. The card walks the action step by step and marks the step that broke:

1. The attack hit.
2. The target failed the save.
3. The item has an effect for the condition, and the action offers it.
4. The condition is on the target.

Under the steps is one plain sentence saying why, and up to three buttons:

- **Apply** puts the condition on the target for this fight.
- **Mend** changes the item so the action delivers the condition from now on: it adds the missing effect and links it, or, when the item has no save and the text gives the DC and the ability, adds that save. For a creature on the map it mends the world actor and every token that already holds its own copy.
- **Not a fault** tells Marshal to stop asking about that condition on that item.

Apply and Mend each turn into an Undo button on the same card. Undo reaches the copies that existed when you mended; a token that took its own copy afterwards keeps the mend.

In a fight there is one card a fault. When another creature of the same kind breaks the same way, the first card gains a line under its buttons, such as "Again on Wolf 2 and Wolf 3 (3 times this fight)", and the new targets join it so Apply reaches them. An earlier Apply stays where it landed, but its Undo goes once a repeat comes in.

When two fights run at once on two scenes, each card, blow, template and note goes to the fight the acting creature is in, not the one you happen to be looking at.

**Quiet mode.** With Quiet switched on, a condition that does not land goes on the mend list and the end-of-fight tally with no card in chat. It suits the first sessions, while many features are still unmended.

**Shows legendary actions in the combat tracker.** Each legendary creature's row carries a bar and a count. When another creature's turn ends, the creature's choices open under its row. Each has its cost and a reason: who is in reach, or why it cannot be used now (no one in reach, costs more than is left). Press one to use it; dnd5e asks its usual "Consume Legendary Action?" and keeps the count. A cost that the statblock keeps only in the name, such as "(Costs 2 Actions)", is read from the name. A last call shows as the creature's own turn starts, and Pass closes the offer. To fix the count by hand, click it for one spent or right-click it for one back. After Marshal uses an action, an Undo beside the count puts back what it spent, until the creature's own turn ends.

**Potions: drink with a bonus action, give with an action.** A common house rule, off in a new world (Potions, under Watching actions). Using a potion with no one else targeted drinks it: a bonus action, landing on the drinker. Target another creature first to give it to them: an action, landing on them. midi-qol spends the bonus action (and asks when it is already gone); the card shows the cost. A potion that takes longer, such as an oil, keeps its own time. Switch it there.

**Class check.** Open it from Marshal's settings or with /marshal classes. Each player's character's class is read against dnd5e's own 2014 or 2024 book (the world's rules, or pick one). Bring up to the book adds the steps a class lacks to the class item itself, so the next level-up offers them: the feats, Extra Attack, later features. Features already on the sheet are linked, never given twice; past ones missing are listed with Add it. A class on the other rules is switched to the book's class, carrying hit points, subclass, ability increases and proficiencies. Undo puts it back, until the hero levels up. It can also run by itself as you load the world, once a class (Bring classes up to the book by themselves, off in a new world, because it edits your heroes), with one private card saying what changed; classes in the Items sidebar are brought up too.

**Offers Legendary Resistance.** When a creature with Legendary Resistance fails a save, you are asked before the result stands, whoever rolled. A player's screen can ask only about its own roll, only while that creature's save is pending (rolled on your screen after the roll's card, within the last minute), and once per roll. Turn this off if another module already asks.

**Sends short private notes through the fight.** Each has its own switch.

- On deck: a line to the player whose character acts next.
- Conditions: at the start of a hero's turn, what each condition on them does.
- A creature's turn: anything its features do at the start of its turn, who it is holding, what it is concentrating on.
- The lair's turn, when initiative passes the lair's count.
- Opportunity attacks: when a hero leaves the reach of a creature that still has its reaction.
- Stale effects, at each new round: effects whose time has run out, and holds by a creature that is down. One press clears them, with Undo.
- Forgotten traits: Pack Tactics on a miss rolled without advantage, and Magic Resistance on a failed save against a spell.

In a fight, the notes for you go into one private card a round, "Round 3", one dot a turn on a line in initiative order, that fills in as turns pass. Effects that should have ended and the check at the start keep their own cards, for their buttons. Switch off "One card a round for your notes" for a card a note.

**Runs a dry run before the session.** It reads every feature of the creatures on the scene, in the fight, or in the whole world against its own text and lists the ones that would not deliver: a condition with no effect behind it, an effect the action does not offer, a save the item lacks, a feature stored with no uses left (dnd5e refuses those). Nothing is fired, so no uses are spent. Mend one row, or mend every clear one in a single press. A feature with no uses is freed: its limit is lifted and nothing spends it. What the dry run mends is kept in the world, so its Undo is still there after you close the window. Rows whose text sets a catch or offers a choice are left for you to check by hand.

**Helps as creatures arrive.** A difficulty line at the top of the tracker, by the 2014 thresholds or the 2024 budget, whichever rules the world uses or you pick; either is a rough guide. It counts hostile and secret tokens as foes, not neutral bystanders. Hit points rolled for creature tokens as they join, if you switch it on. Waves: select tokens and type `/wave 3` to hide them until round 3, when they step out and join the tracker; `/wave off` releases them.

**Draws the fight's big beats on the map.** Three short moments, each about two seconds, drawn on the token for everyone who can see it. The look follows the style picked in Lorekeeper (the world setting Omen look, By style at first): the **Burning sigil** for Norse, **The swarm** for Gothic, **Rings and rift** for The Lich, and the **omen ink** for anything else or without Lorekeeper. Or pick one look for your world.

Burning sigil (Norse):

- A legendary action is coming: a running flame traces a circle of runes round the creature, the runes catch one by one, the sigil flares and a column of fire lifts off it. Nearby heroes' rims light as the ring passes.
- Legendary Resistance: a ring of runes closes round the creature, a strike hits it, the ward holds and one rune breaks.
- A wave arrives: a sigil burns open where the held-back token stands, and the token steps up out of the fire.

The swarm (Gothic): bats pour in from the dark and wheel tighter round the creature, then burst away on a red pulse before a legendary action; for a spent resistance they are a living cloak that a strike scatters; a wave's token steps out as the swarm breaks.

Rings and rift (The Lich): rings of the lich's script write themselves round the creature, the floor cracks open on the void between the planes, and the script flares and flies apart; a spent resistance is a strike the rings catch and one ring breaks; a wave's token rises out of the rift.

Omen ink (any other style):

- A legendary action is coming: when you take one of Marshal's offers in the tracker, a shadow pool creeps out under the creature with ink tendrils, then a red pulse. The action itself goes ahead at once and never waits for it.
- Legendary Resistance: when a resistance is spent, a dark ink shell forms round the creature, cracks in red and closes, with a red rim flash.
- A wave arrives: where a held-back token stands, a dark puddle opens and the token rises out of it, at the moment it is revealed (by round, or by `/wave off`).

The pool before a legendary action waits until you say yes to dnd5e's "Consume Legendary Action?", so an action you cancel shows nothing. Nobody is shown anything on a token they cannot see, and nothing is sent to the players about a hidden creature. While your rolls are set to private, the pool before a legendary action shows on your screen only, because the action's chat card is private too. Each screen can switch the three off with "Show the fight's big beats on the map"; the shared motion switch for the combat modules and the system's reduced-motion setting switch them off as well, and then tokens simply appear. On a busy screen the beats thin out, and past ten at once a new one is skipped.

To replay one without changing anything, as the Gamemaster, select a token and run a script macro with `game.modules.get("the-marshal").api.motion.demo("omen")`, `"resist"` or `"wave"`. Pass a token as the second argument instead of selecting one, and `{ table: true }` as the third to play it on the players' screens too. It answers `"played"`, or says why not.

**Tallies the fight when it ends.** A private card with the rounds, what fell, the biggest blow (by the hit points it took, so a hit a boss's damage pool soaked up does not count) and how many actions broke. One press sweeps the templates laid during the fight and the effects timed in rounds or turns off the field, with Undo. If you set a harvest page address in the settings, the card links to it when creatures fell.

**Arrows back after a fight.** When a fight starts, Marshal counts what each hero carries that a shot or a throw uses up. When it ends, the tally card says what they can pick up: half the arrows, bolts, sling bullets and blowgun needles they shot (rounded down) and every javelin, handaxe or other thrown weapon they threw. Pick them up puts it all back on the heroes, posts one line everyone can see ("Erling: 4 Arrows"), and turns into an Undo. Firearm bullets and energy cells are spent for good. Magic ammunition is named on the card but left to you. A hero who joins a fight already started is counted when they join. Switch it off with Arrows back after a fight.

**One card when a fight ends.** Angel's Emporium (0.176.0 or later) and Party Stash (0.8.0 or later) add their own rows to the tally card instead of opening pop-ups: the bodies the party may harvest, and the spoils to share out or loot. Press a row's button and it turns into a line saying what was done. Switch it off with One card when a fight ends, and each module asks in its own window again. For other modules: push a part to `ask.parts` on the hook `marshal.afterFight` ({ id, module, title, line, buttons: [{ key, label, main }], data }), and on `marshal.afterFightPress` set `press.result` to a promise of the line to show; `api.hostsAfterFight(combat)` says whether the card will come.

**Keeps what the party has seen.** What the heroes learn about a creature by fighting it: a damage type that did nothing, little or a lot, a condition it cannot suffer, a condition its attack leaves on a hero. Strike any line. With Bestiary on, each line goes onto that creature's page there, only when Bestiary already has the page, and a struck line comes back off.

**For other modules.** `game.modules.get("the-marshal").api` gives `fights()`, `seen()`, `dryRun(scope)` and `motion.demo(name, token, { table })`. Hooks: `marshal.fightEnded(record)` and `marshal.observed(lines)`.

**Rehearses itself.** From the mend list's foot, or `/marshal rehearse`, Marshal makes two hidden throwaway creatures on the scene, plays the actions a real fight would bring, presses its own buttons and reports each check, including whether a connected player's screen answers. It rolls nothing through midi-qol, puts your mend list and settings back, and removes everything it made. Run it once after installing, with a player online.

**Makes mended effects end properly.** When the text says the target can repeat the save at the end or start of its turns, the effect Mend adds carries that repeat save for midi-qol, and a made save removes it. An escape DC is written on the effect.

**Reads the heroes too.** The dry run's "The heroes" button reads every feature and spell of the players' characters for the conditions its text promises. A mend there changes a hero's sheet, so it is one row at a time. Features that a module's script runs (Chris's Premades, a midi-qol or DAE macro) are left alone, for creatures and heroes alike, and the window says how many.

**Keeps Recharge honest.** A feature named "(Recharge 5-6)" that is not set to recharge is listed, and Mend sets it: one use, won back on the number at the start of the creature's turn. The setup check says when dnd5e's own "Recharge Abilities" setting is off.

**Keeps surprise by the book.** Mark creatures Surprised (the token's status, or select them and type `/surprise`). Under the 2014 rules each one's first turn starts with a word: no move, no action, no reaction until that turn ends. Under the 2024 rules dnd5e rolls their initiative with disadvantage. Marshal takes the status off when that first turn ends, or when the fight does.

**Keeps the condition rules, and says why.** dnd5e and midi-qol give the dice for each condition (advantage, disadvantage, speed 0) but leave the rest to the table. Marshal blocks what a condition forbids and says why on the screen of whoever tried, in a notice and a line over the token: a creature that is incapacitated, paralyzed, petrified, stunned or unconscious uses nothing (attacks, spells, features, reactions); a charmed one does not attack or harm its charmer; a frightened one does not move closer to what it fears while it can see it; a grappled, restrained or helpless one does not move by itself. A grappler that walks drags the creature it holds (the grapple ends at a wall, or when the grappler can no longer act); one that teleports or is shoved drags nobody, and the grapple ends when the two end up past the grappler's reach. A rule note about a hidden token goes to the GM only, and a prone creature's turn starts with a Stand up button. The GM holds Alt to do it anyway. Charmed, frightened and grappled need the effect's origin to name who did it, as midi-qol, Chris's Premades and the dry run's mends all set it.

**Shows each condition on the token while it lasts.** Every condition is a painted object in the same comic ink as the drawn spells: it lands on the token as the condition arrives, stays on it while it lasts and comes away as it goes. Gothic and Nordic have different objects (Gothic first): restrained, an iron chain and lock or tarred rope; grappled, a cell cuff or a grapnel, on a line to whoever holds them; poisoned, a serpent dagger or a venomed seax; frightened, a lantern or a torch going out; stunned, a church bell or a war helm; blinded, black silk or marked linen; charmed, a rose or amber beads; deafened, a cracked bell or a split war horn; exhaustion, six candles or six lamps, one put out for each level; incapacitated, a stopped hourglass or a stopped spindle; invisible, an empty robe or an empty cloak; paralyzed, coffin nails or spears of ice; petrified, a tomb effigy or a carved standing stone; prone, a fallen gravestone or a fallen rune stone; unconscious, poppies or a sleep thorn. The style follows the "Animation style" setting. Grappled, frightened and charmed point at who did it, read from the effect's origin. A token shows at most two holds, the most serious first; a dozen at most move at once on a screen and the rest stand still; the dead show none. Each screen draws for itself, only on tokens it can see, and writes nothing; reduced motion keeps them still. Switch: "Condition looks" in Configure Settings, each player's own.

**Draws spells on the map as they are cast.** A spell Marshal has a drawing for plays it on every screen, each spell with its own picture and movement, in a Gothic or a Nordic style (by the style picked in Lorekeeper, or the GM's choice of Gothic or Nordic under Configure Settings, Marshal, Animation style; No drawn spells leaves every spell to your other modules). Each player chooses for their own screen, under *Spell animations* in Configure Settings: Full, Light (the same art without the glow, the camera shake and most of the sparks, for a slower computer) or Off. A fight's spells are got ready as creatures join the tracker, so the first cast does not hitch. Chris's Premades and Automated Animations step aside for those spells only, and nothing saved on an item changes. With the free JB2A pack and Sequencer on, a few drawings add its clips on the floor; neither is needed. Each drawing also makes one short, quiet sound when the PSFX and 5e Animations modules are on; *Play spell sounds* in Configure Settings turns that off for one screen, and *Spell sound volume* sets how loud they are. For macros: `game.modules.get("the-marshal").api.spells.play("Fireball", { caster, targets })`.

**Runs the rules of spells nothing else runs.** With midi-qol on, about 260 spells that Chris's Premades and Gambit's Premades have no version of do what their text says, in the 2014 and the 2024 rules: the condition lands on whoever failed and is saved against again, the area hurts whoever walks in, the new shape goes back when the spell ends. A spell with a choice asks its caster; one used again on later turns posts a card with a button. Walls stand on the map as real walls while the spell lasts, a barrier stops whoever it keeps out, and summoned objects, hands and swords strike from a button. A question put to the powers above opens a private box on the GM's screen, a trip to another place moves the party there, and rough ground slows whoever crosses it. The GM's screen does the changing, so a player needs no rights over the target, and a player's screen can only ask for spells of a character that player owns. Spells another module or macro runs are left alone, and nothing saved on an item changes. The switch is *Run the rules of spells no premade covers*, under Watching actions.

**Checks the fight as it starts.** One private line when creatures in the fight have features that would not deliver, with a way straight to the dry run for them.

**Reads promised damage.** The dry run also lists creature features whose text gives dice for a damage type that no action on the item rolls. These are told, not mended, and spells are left out.

**Offers the lair's turn and mythic actions in the tracker.** When initiative passes a lair's count, the lair's own row opens under its creature with what the lair can do. Mythic actions are listed with the legendary ones.

**Keeps a mend list.** Every action that broke is filed for after the session. Open it with the clipboard button in the token controls, with `/marshal` in chat, or from Configure Settings. The dry run, what the party has seen and the setup check open from its foot.

**Checks the table's setup.** It reads your midi-qol settings and module versions and names what is known to cause trouble, such as a midi-qol build that fails on dnd5e 5.3 or item effects set not to apply by themselves.

**Counts four paladin auras at the roll.** Aura of Protection, Aura of the Sentinel, Aura of Courage and Aura of the Executioner are read from the paladin's own features, and the bonus is added to the one roll being made, from where the tokens stand: 10 feet edge to edge (30 from paladin level 18, or what the feature's own aura effect says), height counted, walls in the way on the scene in view, the same side only, and not while the paladin is down. The better of two counts; a creature that already has the bonus from an effect does not get it twice. Courage stops the frightened condition as it lands (the GM holds Alt to allow it). No effect is written, so nobody's screen stops at the edge of an aura. Chris's Premades', Aura Effects' and Active Auras' copies of these four are stopped while the switch is on; an aura with a filter or a script of its own is left to its module. The Executioner needs its bonus set on an aura effect, since the feature is not in the core rules. The paladin's token wears a small clasp on its rim for each aura, an ally inside wears one; players see only their own side's. The shield button on the token's right-click menu hides or shows one character's clasps for everyone, once for battle maps and once for Mass Edit scenescapes, where they start hidden.

**Lets an Epic Roll deal what it costs.** With Epic Rolls 5e, write the price of failing in the roll's custom label, such as `Rockfall: 4d10 bludgeoning, half, prone`, or name a spell or feature. The damage and conditions land as the roll ends, and one private card has Undo. The roll needs a DC; a label Marshal cannot read in full deals nothing.

**Opens an Epic Roll for the big spells.** Hold Person and its like ask for their save on the banner, and midi-qol carries on with the numbers. A switch in the combat tracker turns it on and off.

## What it cannot do

Marshal reads English, so it guesses. On a spread sample of 40 findings from one large world, 35 were right, 2 were wrong and 3 were spells that offer a choice of condition; the pattern behind the 2 is fixed and choices are now left for a hand check. It is tuned to stay quiet when unsure, and it never changes anything by itself: every change waits for your press. When the text sets a catch on a condition (a size limit, a creature type, failing by 5 or more) the card says so and asks you to check.

It stays quiet about saves when midi-qol is set not to check them, and about a save the item keeps as a separate action.

## Settings

Configure Settings, under Marshal, shows the buttons and one switch for your own screen (the map beats). Press **Marshal settings** for the rest, in one window:

- **How much Marshal says**, one choice at the top. Quiet keeps only what stops a rule going wrong (the start check, the lair, effects that should have ended, the record of what the party has seen). Light adds your turn notes and the fight summary. Standard also tells players when they are up next and what their conditions do. Everything also turns on immunities, leaving reach and forgotten traits.
- **Each switch** below, folded under seven headings (watching actions, as creatures arrive, legendary creatures, Epic Rolls, notes for you, notes for the players, after the fight), each with one short line and a ? for the whole explanation. Move a note switch by hand and the choice above goes to As set below. Nothing changes until you press Save.
- **Omen look**, under legendary creatures: By style (Burning sigil for Norse, The swarm for Gothic, Rings and rift for The Lich, the omen ink for anything else), or one look for every world: Burning sigil, The swarm, Rings and rift, or Omen ink.

A world new to Marshal starts on Light; a world that has run Marshal before keeps every switch exactly as it was. The first time the module runs in a world it posts one private card saying what it does and where things are.

## Beta, help and license

This is a public beta: back up your world before you install it. Marshal was built with a lot of help from an AI assistant (Claude), code and words both. Report a problem on the repository's Issues page with your Foundry, dnd5e and midi-qol versions and any red lines from the console (F12).

MIT license, see LICENSE. Marshal is unofficial Fan Content permitted under the Wizards of the Coast Fan Content Policy. Not approved or endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
