# Changelog

## 0.46.0 (public beta)

From 0.45.3 a reload is enough. Needs midi-qol. The new aiming works on Foundry 14; on Foundry 13 nothing changes.

- **Cones and lines are aimed from the middle of the token.** Every cone, spell or breath weapon, and every line that starts from the caster, stands on the center of their token and turns to follow the pointer. One click places it. Its length still counts from the edge of the token, and the caster is not caught in it. Hold Alt to place it freely. Spells placed at a distance, walls, cubes and circles are as before. The switch is in Marshal's settings, under Watching.

## 0.45.3 (public beta)

From 0.45.1, relaunch the world once (a new script file). Needs midi-qol.

- **Fixed on Foundry 14: a monster back at full health after a reload.** Foundry's server forgot a loose token's own hit points, name and picture the first time it got a condition or an item, if it was placed since the last launch. Marshal now places tokens so that this cannot happen, and looks after the ones already on a map when the Gamemaster opens it. Hit points already lost do not come back.
- **No doubling with D&D 5e 6's own rules.** While its Roll Once per Creature is on, Marshal's pack initiative leaves the shared roll to the system. A spell region that already slows by its own Difficult Terrain gets no second rough ground from Marshal.

## 0.45.1 (public beta)

From 0.28.0 a reload is enough. Needs midi-qol.

- **Typing /marshal, /wave and /surprise in chat works again on Foundry 14.** Its chat box hands the line over with formatting round it, so the command was not recognised.

## 0.45.0 (public beta)

From 0.28.0 a reload is enough. From anything older, relaunch the world once. Needs midi-qol.

- **Fixed: the map going black or freezing when a condition came off**, or when a creature with conditions died. Marshal threw away a colour filter the token could still be wearing, and that stopped Foundry drawing until a reload.
- **Who draws conditions**: a new choice in Marshal's settings. Both (as before), Marshal only, or Automated Animations only, where you pick each condition's animation yourself under Active Effects.

## 0.44.0 (public beta)

From 0.35.1 a reload is enough. From 0.31.0 or older, relaunch the world once. Needs midi-qol.

- **A button for the aura clasps.** Right-click a token with a paladin's aura and press the shield: its clasps go, or come back, for everyone. The character remembers it, once for battle maps and once for Mass Edit scenescapes. The aura's bonus counts either way.
- **Scenescapes start without clasps.** A clasp sits on a round token's rim; a cut-out has none, so they hung in the air over the head. Press the shield to have them there anyway.
- **Fixed:** a long freeze after the GM loads a world with many tokens. A check at login built every creature on every scene; it reads the saved tokens now.
- **Fixed:** an error in the log when concentration on the Minute Meteors spell broke in the middle of a burst.

## 0.43.0 (public beta)

From 0.35.1 a reload is enough. From 0.31.0 or older, relaunch the world once. Needs midi-qol.

**124 more spells run by themselves**, in the 2014 and the 2024 rules: what was left of the core lists, and the spells of the other books that no premade covers. Spells that are only a story, or only dice that dnd5e already rolls, stay as they are.

- **Questions.** Augury, Divination, Commune, Legend Lore, Speak with Dead and their like ask the caster for the question and open a private box on the GM's screen for the answer. Asking again before a long rest risks a false or an empty reading. The locating spells tell the way to the place the GM clicks.
- **Words.** Sending, Message, Animal Messenger and Illusory Script reach the right player, or the GM.
- **Travel.** Gate, Word of Recall, Teleportation Circle, Transport via Plants and Plane Shift (2024) ask the GM where, on this map or another, and move the party there. Tree Stride and Arcane Gate jump across the map.
- **Places.** Tiny Hut keeps out whoever was not inside. Hallow bars its creatures and holds the effect you choose. Passwall opens a wall of the map and closes it again. Glyph of Warding and Magic Mouth wait, unseen by the players, for someone to come near.
- **Rough ground.** Plant Growth, Erupting Earth, Transmute Rock, Maelstrom and others slow whoever crosses the area.
- **Company.** The 2014 images, Floating Disk, Phantom Steed, Clairvoyance and Secret Chest now put a token on the map. Finger of Death raises the slain.
- **Fixed:** the 2024 whirlpool of Control Water pulls again on later turns.
- **Fixed:** the ground Transmute Rock changes stays changed. midi-qol cleared it away with other instantaneous spells.
- **On Foundry 14 too.** Spell areas there now raise their walls, slow whoever crosses them, bar the way, drift and end just as on 13. That includes the older ones, such as Wall of Force, Wall of Stone and Forcecage. Ground that is hallowed, overgrown or closed in stays where it was laid instead of following its caster. Wall of Force and Wall of Stone laid as panels keep their area, which midi-qol took away there.

## 0.42.1 (public beta)

From 0.35.1 a reload is enough. From 0.31.0 or older relaunch the world once. Needs midi-qol.

- **Quicker turns.** The combat tracker was drawn again on every turn, in the sidebar and in its own window. Now that happens only with a legendary creature in the fight, or an offer to take away.
- **Quicker fight start.** The outlines of the tokens' pictures are read from the pictures themselves, not back from the graphics card, which made the whole screen wait. Videos are read as before.

- **A familiar delivers its master's touch spells.** Target someone out of your reach and cast: if your familiar is next to them, within 100 feet of you and has its reaction, the spell goes through it. Your own spell does the rolling, with your slots and bonuses. If it cannot, you are told why.
- **An echo swings its fighter's weapons** the same way, melee and ranged, with no button to press first.
- **Both carry the hero's own.** Select the familiar or echo and its sheet lists the hero's touch spells or weapons; using one there plays the hero's own from where it stands. Works with summons from Chris's Premades and from dnd5e.
- **Chris's Premades' "Touch" no longer stays behind** after a touch spell without an attack roll, where it stopped the caster's next spell.
- **Sneak Attack no longer asks for Incapacitated.** Marshal misread "the ally doesn't have the Incapacitated condition". If Mend had put that condition on the feature, it comes off by itself at the next login, and the entry leaves the mend list.
- Switch: Marshal settings, Watching actions, "Familiars and echoes use the hero's own spells and weapons" (on).

- **Epic Rolls deal their own damage and conditions.** In a roll with a DC, write in its custom label what a failure costs, `Rockfall: 4d10 bludgeoning, half, prone`, or only name a spell or feature, `Fireball 5`. As the roll ends the damage is rolled once and dealt, half on a success only when you wrote half, conditions go on whoever failed, and you get one private card with Undo. Evasion, resist
- **Your own names** for orders you use often: `Rockfall = 4d10 bludgeoning, half, prone`, in Marshal settings, Epic Rolls.
- **Big spells become Epic Rolls.** Hold Person, Banishment, a breath weapon and the like open the banner for their save, and midi-qol goes on with the numbers. Players roll their own; one creature waits for the GM's click, several roll themselves. Closing the banner rolls what is left the usual way. Never for concentration or the save repeated each turn, nor past 8 targets.
- **A switch in the combat tracker** turns that on and off with one click; right-click opens the settings, with lists of spells that always or never open the banner, or every save.
- A save Spellwright lets a willing ally skip opens no banner and asks for no Legendary Resistance.

- **The conditions' own objects are new too.** All twenty (helm, manacle, coffin nail, effigy, blindfolds, poppies, rose, lur horn, grapnel, rune stone and the rest) are sculpted and inked like the spells' objects. Where they sit and how they move is as it was.
- **The aura clasps are sculpted to match**: iron and stained glass, or bronze and knotwork. Same places, same size, same colours.

- **Every object in the spell animations is new.** All of them, cantrip to 9th level, are sculpted, lit and inked again in one look, with scars and history on them: chipped blades, a mended goblet, a skull knocker on the door. The movement, timing and sounds are as they were.
- **Condition looks that share those objects** (bell, hourglass, lock, chain, lantern, candle, dagger, gravestone, robe, rune stone, ice) wear the new art too.

- **Spell animations: Full, Light or Off, on each screen.** Light is for a slower computer: the same art and the same hit, without the glow, the darkening, the camera shake and most of the small sparks. A screen that had spell animations off stays off.
- **No more hitch as a spell starts.** Every cast worked out the outline of each token near it all over again, which could stop the screen for about a tenth of a second. Outlines are kept now.
- **The art is ready before the fight.** As creatures join the combat tracker, their spells' drawings are got ready one at a time, out of sight, and kept until the fight is over.
- **Spell sounds have their own volume**, from 0 to 150, on each screen.

- **The leftover spells of a fight follow their rules too.** Same switch as before: "Run the rules of spells no premade covers".
- **Walls are solid.** Wall of Force, Wall of Stone, Wall of Ice and the small Forcecage put real walls on the map under their area: nothing walks or shoots through, and stone blocks sight. They go when the spell does, and move if you move the area. For stone and ice the GM gets a card, Break a section: press it and click the part that breaks. Whoever crosses a gap in Wall of Ice meets the cold it
- **Barriers hold.** Antilife Shell keeps the living out and ends if it is pushed against someone; the barred Forcecage lets nobody in or out on foot; Magic Circle keeps out the kinds you chose. A GM holding Alt moves a token through anyway.
- **Things you command.** Animate Objects (the 2014 one now asks which objects and makes them), Arcane Hand and Arcane Sword post a card each turn: target a creature, press the button, and they move up and strike. The hand also pushes, grabs and crushes, or stands in the way.
- **Faithful Hound** bites an enemy beside it as each of its caster's turns starts. **Conjure Elemental** (2024) seizes a creature that starts its turn beside it, and hurts it while it holds. **Tsunami** rolls 50 feet each turn, carries creatures along and loses a die each time.
- **Acid Arrow** deals its second dose at the end of the target's next turn, and half on a miss. **Plane Shift** (2014) against a foe rolls its save and takes the token off the map. **Wind Wall** turns arrows, bolts and thrown weapons aside. Expeditious Retreat and Feather Fall (2024) show on the token.

- **Fixed: Aura of the Sentinel could count twice on initiative.** When the feature's Active Auras effect has a longer name ("Aura of the Sentinel - Constant"), 0.36.0 did not see it was the same aura and added the bonus on top of it. It is one bonus now, and that module's copy is stopped like the others.
- A roll made while a token is still gliding uses the place it is going to.

- **Paladin auras without the freeze.** Aura of Protection, Aura of the Sentinel, Aura of Courage and Aura of the Executioner are counted as someone rolls, from where the tokens stand. Walking in or out of one no longer adds and removes effects, which froze the screen for up to half a second each time. The bonus shows in the roll with the aura's name.
- **Aura clasps.** A paladin's token wears one small clasp on its rim for each aura it gives, always in the same place: Protection blue at the top, the Sentinel green on the right, Courage amber at the bottom, the Executioner red on the left. An ally inside gets one small clasp in the same colours. Iron with stained glass (Gothic) or bronze with coloured knotwork (Nordic), by the "Animation style"
- While this is on, the copies Chris's Premades, Aura Effects and Active Auras would put on allies for these four auras are stopped. Their other auras, and every aura with a filter or a script of its own, are left to them. Nothing on a character is changed.
- Switches: "Paladin auras without the slowdown" in Marshal settings, under watching actions, and "Aura clasps" in Configure Settings, each player's own.

## 0.35.1 (public beta)

From 0.35.0 a reload is enough. From 0.31.0 or older relaunch the world once.

- **Fixed: a spell that surrounds its caster (such as Antimagic Field) could go on for ever.** When two tokens shared one character, one inside the area and one outside, Marshal put the effect on and took it off again without end, which slows the whole server. Tokens that share a character now get one answer: it stands inside when any of them does.

## 0.35.0 (public beta)

From 0.31.0 relaunch the world once (Return to Setup, then Launch World).

- **Pick Gothic or Nordic.** Configure Settings, Marshal, Animation style: one choice for the drawn spells and the conditions, for everyone at the table. It changes at once.
- **All fifteen conditions are redrawn to the standard of the spells.** Each is a painted object in comic ink that lands on the token, stays on it while the condition lasts and comes away when it ends. Gothic and Nordic have their own objects: a church bell or a war helm for stunned, an iron chain and lock or tarred rope for restrained, a lantern or a pine torch for frightened, and so on. Exhaustion shows its level: six candles or lamps, one put out for each.
- **Drawn spells have a sound.** One short, quiet sound each, timed to the moment it strikes. The sounds come from two free modules, PSFX and 5e Animations; without them spells are silent. "Play spell sounds" turns them off for one screen, and the Interface volume sets how loud they are.
- **Spells no other module runs now follow their rules by themselves**, with midi-qol on: about 120, in the 2014 and 2024 rules. Conditions land on those who failed and are saved against again, areas act on whoever enters or stays, shapes change back, and what a spell did ends with it. A spell with a choice asks its caster. Spells that Chris's Premades, Gambit's Premades or a macro already runs are left alone, and no sheet is changed. One switch turns it off: "Run the rules of spells no premade covers".

## 0.31.0 (public beta)

Relaunch the world once (Return to Setup, then Launch World).

- **Spells are drawn on the map as they are cast**, on every screen: over 400 drawings, cantrips to 9th level, for the 2014 and the 2024 rules, each with its own picture and movement, in a Gothic and a Nordic style. Pick the style, or Off, in Marshal's settings; each player can turn it off for their own screen.
- **Nothing plays twice.** Cauldron of Plentiful Resources (Chris's Premades) and Automated Animations keep quiet for a spell Marshal draws, and draw everything else as before. Eldritch Blast keeps Marshal's own beams.
- **Teleports and summons are drawn where they land.** Misty Step runs from where the token stood to where it is set down; a summoned creature is drawn as it arrives.
- **No other module needed.** The pictures come ready-made with Marshal (5 MB, read when a spell is first drawn).
- **Foundry 13 and 14.** On 14 a spell is drawn over the area you place there, and Marshal follows the newer Cauldron of Plentiful Resources step by step.

## 0.27.0 (public beta)

From 0.26.1, a reload is enough.

- **The combat tracker pops out.** When a fight starts, Foundry's tracker opens in its own window on every screen, and closes when the fight ends. It comes back where you last left it. Each player can turn it off with **Pop out the combat tracker** in Configure Settings.

## 0.26.1 (public beta)

- **Plainer settings and help.** The map looks are named by style (Norse, Gothic, The Lich) and follow the style picked in Lorekeeper, or the one you choose. The shared window says which modules it covers.
- Install steps with the link to paste.

## 0.26.0 (public beta)

Relaunch the world (Return to Setup, then Launch World).

- **One build for Foundry 13 and 14.** The Foundry 14 work of 0.24.0 is now in the main line, with everything since.
- **Quieter in a new world.** Bringing classes up to the book by itself, and the potion house rule, start switched off in a world that has never run Marshal. Worlds that already run it keep their settings.
- **MIT license** included.

Earlier versions were private.
