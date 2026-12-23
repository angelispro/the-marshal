# Changelog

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
