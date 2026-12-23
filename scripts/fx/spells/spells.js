// Which spells have a scene, and how each is laid on the map. Nothing here touches Foundry.
//   at     where the scene stands: "area" (the template, else the first target), "target" (each target in turn),
//          "chain" (one scene that runs from target to target), "cone" (along a cone from the caster), "line" (to the end of a placed line), "wall" (along a line),
//          "self" (on the caster, whoever is targeted), "many" (one scene over everyone the spell touches),
//          "around" (a burst round the caster) or "bolts" (one scene, each bolt to its own target; see volley)
//   foe    aimed at an enemy: with nobody to aim at it opens beside the caster, never on them
//   volley how a spell of many bolts is counted: count({ level, slot }) bolts when one cast fires them all. Chris's Premades fires each
//          bolt as its own activity instead: those in opens draw nothing, those in one draw a single bolt
//   quiet  the steps CPR adds to the spell (its ids for them) that are part of an earlier cast, so they draw nothing.
//   strike a spell cast on yourself that waits for your next hit ("melee", "ranged" or any "weapon"): it is drawn on the creature that hit
//          strikes, not on the cast. When the caster aims the spell itself at an enemy (2024 smites), it is drawn at once as usual.
//   leap   the Chris's Premades activity that jumps on to another creature: it is drawn from the last one hit
//          misses: it is drawn even when that hit misses.
//   other  a step drawn as another scene: { id, when } where when is matched against the step's name.
//   comes  Chris's Premades summons a creature where the caster points: the scene is drawn on it as it arrives.
//   asks   Chris's Premades asks a question after the cast (its flag on the effect it leaves): drawn when that effect lands, as the answer.
//   "jump" a creature that vanishes and appears elsewhere: nothing is drawn until the token itself is moved (the caster's, or the
//          targets' when aimed), and then from the old spot to the new. back: the scene for each later return (Blink).
//   past   a line drawn this much further than the spot it aims at, so the spot sits that much short of the end
//   scale  how much bigger than one-square size the scene is drawn (an area spell fills its area)
//   under  free JB2A clips laid beneath the drawn scene, by theme: [key, seconds in, size in squares, opacity, where]. Missing clips are
//          skipped. Only clips without a ring or disc: the free explosions, healing burst and scorched earth all draw one. where (optional): { off: [[dx, dy, later], ...] } spots in scene units round the middle, { jump: [later, ...] } one
//          for each target in turn, { line: [[part of the way, later], ...] } along a placed line. Without it: on the spot itself.
const IMPACTS = [[-112, 34, 0], [104, -46, 0.2], [-20, -78, 0.38], [40, 66, 0.63]];   // where fx-high.js drops the four stones
export const SPELLS = {
  fireball: { names: ["fireball"], at: "area", scale: 1.9, reach: 4, under: { both: [["jb2a.impact.ground_crack.orange.02", 1.42, 6.5, 0.8]] } },
  hold: { names: ["hold person"], at: "target" },
  disintegrate: { names: ["disintegrate"], at: "target" },
  chain: { names: ["chain lightning"], at: "chain", leap: "chainLightningLeap", under: { nordic: [["jb2a.static_electricity.03.blue", 1.05, 1.6, 0.8, { jump: [0, 0.26, 0.42, 0.58] }]] } },
  icewall: { names: ["wall of ice"], at: "wall", scale: 1.2, under: { nordic: [["jb2a.impact.ground_crack.frost.01.white", 1.05, 3, 0.7, { line: [[0.08, 0], [0.5, 0.35], [0.92, 0.7]] }]] } },
  finger: { names: ["finger of death"], at: "target" },
  spray: { names: ["prismatic spray"], at: "cone", scale: 1.7, reach: 9 },
  sunburst: { names: ["sunburst"], at: "area", scale: 2.4, reach: 12 },
  meteor: { names: ["meteor swarm"], at: "area", scale: 3, reach: 9, under: { both: [["jb2a.impact.ground_crack.orange.02", 1.42, 6, 0.8, { off: IMPACTS }]] } },
  kill: { names: ["power word kill"], at: "target" },
  cure: { names: ["cure wounds"], at: "target", under: { gothic: [["jb2a.healing_generic.400px.yellow", 1.6, 2, 0.45]] } },
  // Sixth level.
  bladebarrier: { names: ["blade barrier"], at: "wall", scale: 1.1 },
  circledeath: { names: ["circle of death"], at: "area", scale: 2.6, reach: 12 },
  conjurefey: { names: ["conjure fey"], at: "area", comes: true, scale: 1.2, quiet: ["conjureFeyTeleport", "conjureFeyAttack"] },
  contingency: { names: ["contingency"], at: "self", scale: 1.4 },
  createundead: { names: ["create undead"], at: "area", scale: 1.1 },
  eyebite: { names: ["eyebite"], at: "target" },
  findpath: { names: ["find the path"], at: "self", scale: 1.3 },
  fleshstone: { names: ["flesh to stone"], at: "target" },
  forbiddance: { names: ["forbiddance"], at: "area", scale: 1.8 },
  freezesphere: { names: ["freezing sphere", "otilukes freezing sphere"], at: "area", scale: 2.6, reach: 12, under: { both: [["jb2a.impact.ground_crack.frost.01.white", 1.7, 7, 0.7]] } },
  globe: { names: ["globe of invulnerability"], at: "self", scale: 1.6 },
  guards: { names: ["guards and wards"], at: "area", scale: 1.6 },
  harm: { names: ["harm"], at: "target" },
  heal: { names: ["heal"], at: "target" },
  feast: { names: ["heroes feast"], at: "area", scale: 1.2 },
  summons: { names: ["instant summons", "drawmijs instant summons"], at: "self", scale: 1.3 },
  investflame: { names: ["investiture of flame"], at: "self", scale: 1.1, quiet: ["investitureOfFlameFire", "investitureOfFlameHeat"] },
  investice: { names: ["investiture of ice"], at: "self", scale: 1.1, quiet: ["investitureOfIceCone"] },
  investstone: { names: ["investiture of stone"], at: "self", scale: 1.1, quiet: ["investitureOfStoneEarthquake"] },
  dance: { names: ["irresistible dance", "ottos irresistible dance"], at: "target" },
  magicjar: { names: ["magic jar"], at: "self", scale: 1.2 },
  masssuggest: { names: ["mass suggestion"], at: "many" },
  moveearth: { names: ["move earth"], at: "area", scale: 1.6 },
  planarally: { names: ["planar ally"], at: "area", scale: 1.3 },
  summonfiend: { names: ["summon fiend"], at: "area", comes: true, scale: 1.3 },
  progillusion: { names: ["programmed illusion"], at: "area", scale: 1.2 },
  sunbeam: { names: ["sunbeam"], at: "line", scale: 1.2 },
  guise: { names: ["tashas otherworldly guise", "otherworldly guise"], at: "self", scale: 1.1 },
  transportplants: { names: ["transport via plants"], at: "self", scale: 1.1 },
  trueseeing: { names: ["true seeing"], at: "target" },
  thornwall: { names: ["wall of thorns"], at: "wall", scale: 1.1 },
  windwalk: { names: ["wind walk"], at: "many" },
  recall: { names: ["word of recall"], at: "many" },
  // Seventh level.
  arcanesword: { names: ["arcane sword", "mordenkainens sword"], at: "target" },
  conjurecelestial: { names: ["conjure celestial"], at: "area", comes: true, scale: 1.4, quiet: ["conjureCelestialMove", "conjureCelestialHeal", "conjureCelestialDamage"] },
  crownstars: { names: ["crown of stars"], at: "self", quiet: ["attack"] },
  delayfireball: { names: ["delayed blast fireball"], at: "area", scale: 1.9, reach: 4, under: { both: [["jb2a.impact.ground_crack.orange.02", 3.02, 7, 0.8]] } },
  divineword: { names: ["divine word"], at: "area", scale: 1.8, reach: 6 },
  ethereal: { names: ["etherealness"], at: "self" },
  firestorm: { names: ["fire storm"], at: "area", scale: 2.2, reach: 7, under: { gothic: [["jb2a.impact.ground_crack.orange.02", 1.35, 6, 0.7]] } },
  forcecage: { names: ["forcecage"], at: "area", scale: 1.5, reach: 2 },
  mansion: { names: ["magnificent mansion", "mordenkainens magnificent mansion"], at: "area", scale: 1.1 },
  mirage: { names: ["mirage arcane"], at: "area", scale: 2 },
  planeshift: { names: ["plane shift"], at: "target" },
  projectimage: { names: ["project image"], at: "area" },
  regenerate: { names: ["regenerate"], at: "target" },
  resurrection: { names: ["resurrection"], at: "target" },
  reversegravity: { names: ["reverse gravity"], at: "area", scale: 2.4, reach: 10 },
  sequester: { names: ["sequester"], at: "target" },
  simulacrum: { names: ["simulacrum"], at: "self" },
  symbol: { names: ["symbol"], at: "area", scale: 1.2 },
  teleport: { names: ["teleport"], at: "many", quiet: ["teleportDamage"] },
  // Eighth level.
  animalshapes: { names: ["animal shapes"], at: "many" },
  antimagic: { names: ["antimagic field"], at: "self", scale: 1.2 },
  antipathy: { names: ["antipathy/sympathy", "antipathy", "sympathy"], at: "area" },
  befuddle: { names: ["befuddlement", "feeblemind"], at: "target" },
  clone: { names: ["clone"], at: "self", scale: 1.2 },
  controlweather: { names: ["control weather"], at: "self", scale: 2 },
  demiplane: { names: ["demiplane"], at: "area" },
  dominate: { names: ["dominate monster"], at: "target" },
  earthquake: { names: ["earthquake"], at: "area", scale: 3, reach: 20, under: { gothic: [["jb2a.impact.ground_crack.orange.02", 1.1, 8, 0.6]], nordic: [["jb2a.impact.ground_crack.frost.01.white", 1.1, 8, 0.6]] } },
  glibness: { names: ["glibness"], at: "self" },
  holyaura: { names: ["holy aura"], at: "many" },
  incendiary: { names: ["incendiary cloud"], at: "area", scale: 1.9, reach: 4 },
  maze: { names: ["maze"], at: "target" },
  mindblank: { names: ["mind blank"], at: "target" },
  powerstun: { names: ["power word stun"], at: "target", under: { nordic: [["jb2a.static_electricity.03.blue", 1.5, 1.6, 0.7]] } },
  tsunami: { names: ["tsunami"], at: "wall", scale: 1.4 },
  gloomwall: { names: ["wall of gloom"], at: "wall", scale: 1.2 },
  // Ninth level.
  astral: { names: ["astral projection"], at: "many" },
  foresight: { names: ["foresight"], at: "target" },
  gate: { names: ["gate"], at: "area", scale: 1.2 },
  imprison: { names: ["imprisonment"], at: "target", under: { nordic: [["jb2a.impact.ground_crack.frost.01.white", 3.1, 3, 0.6]] } },
  massheal: { names: ["mass heal"], at: "many" },
  powerheal: { names: ["power word heal"], at: "target" },
  prismwall: { names: ["prismatic wall"], at: "wall", scale: 1.2 },
  shapechange: { names: ["shapechange"], at: "self", scale: 1.2 },
  vengeance: { names: ["storm of vengeance"], at: "area", scale: 3, reach: 20 },
  timestop: { names: ["time stop"], at: "self", scale: 1.3 },
  truepoly: { names: ["true polymorph"], at: "target", scale: 1.1 },
  trueresurrection: { names: ["true resurrection"], at: "target" },
  weird: { names: ["weird"], at: "many" },
  wish: { names: ["wish"], at: "self", scale: 1.2, quiet: ["stressDamage"] },
  // Cantrips.
  acidsplash: { names: ["acid splash"], at: "many", foe: true },
  bladeward: { names: ["blade ward"], at: "self" },
  bonfire: { names: ["create bonfire"], at: "area", reach: 1.2 },
  boomingblade: { names: ["booming blade"], at: "target", foe: true, quiet: ["boomingBladeMoved"] },
  chilltouch: { names: ["chill touch"], at: "target", foe: true },
  controlflames: { names: ["control flames"], at: "area", reach: 1.2 },
  dancinglights: { names: ["dancing lights"], at: "area", reach: 1.2 },
  dissolution: { names: ["dissolution"], at: "target", foe: true },
  druidcraft: { names: ["druidcraft"], at: "area", reach: 1.2 },
  eldritch: { names: ["eldritch blast"], at: "bolts", foe: true, volley: { opens: ["eldritchBlast"], one: ["eldritchBlastBeam"], count: ({ level }) => 1 + Math.floor((level + 1) / 6) } },
  elementalism: { names: ["elementalism"], at: "area", reach: 1.2 },
  encodethoughts: { names: ["encode thoughts"], at: "self" },
  firebolt: { names: ["fire bolt"], at: "target", foe: true },
  friends: { names: ["friends"], at: "target" },
  frostbite: { names: ["frostbite"], at: "target", foe: true },
  greenflame: { names: ["green-flame blade", "green flame blade"], at: "many", foe: true, leap: "greenFlameBladeLeap" },
  guidance: { names: ["guidance"], at: "target" },
  gust: { names: ["gust"], at: "target", foe: true },
  infestation: { names: ["infestation"], at: "target", foe: true },
  light: { names: ["light"], at: "target" },
  lightninglure: { names: ["lightning lure"], at: "target", foe: true },
  magehand: { names: ["mage hand"], at: "area", comes: true, reach: 1.2, quiet: ["move"] },
  magicstone: { names: ["magic stone"], at: "self" },
  mending: { names: ["mending"], at: "area", reach: 1.2 },
  message: { names: ["message"], at: "target" },
  mindsliver: { names: ["mind sliver"], at: "target", foe: true },
  minorillusion: { names: ["minor illusion"], at: "area", reach: 1.2 },
  moldearth: { names: ["mold earth"], at: "area", reach: 1.2 },
  poisonspray: { names: ["poison spray"], at: "target", foe: true },
  prestidigitation: { names: ["prestidigitation"], at: "self" },
  primalsavagery: { names: ["primal savagery"], at: "target", foe: true },
  produceflame: { names: ["produce flame"], at: "target", foe: true },
  rayfrost: { names: ["ray of frost"], at: "target", foe: true },
  resistance: { names: ["resistance"], at: "target" },
  sacredflame: { names: ["sacred flame"], at: "target", foe: true },
  sappingsting: { names: ["sapping sting"], at: "target", foe: true },
  shapewater: { names: ["shape water"], at: "area", reach: 1.2 },
  shillelagh: { names: ["shillelagh"], at: "self" },
  shockinggrasp: { names: ["shocking grasp"], at: "target", foe: true },
  sorcerousburst: { names: ["sorcerous burst"], at: "target", foe: true },
  sparedying: { names: ["spare the dying"], at: "target" },
  starrywisp: { names: ["starry wisp"], at: "target", foe: true },
  swordburst: { names: ["sword burst"], at: "around" },
  thaumaturgy: { names: ["thaumaturgy"], at: "self" },
  thornwhip: { names: ["thorn whip"], at: "target", foe: true },
  thunderclap: { names: ["thunderclap"], at: "around" },
  tolldead: { names: ["toll the dead"], at: "target", foe: true },
  truestrike: { names: ["true strike"], at: "target", foe: true },
  viciousmockery: { names: ["vicious mockery"], at: "target", foe: true },
  wordradiance: { names: ["word of radiance"], at: "around" },
  // First level (Cure Wounds is at the top).
  absorbelements: { names: ["absorb elements"], at: "self" },
  agathys: { names: ["armor of agathys"], at: "self", quiet: ["armorOfAgathysReflect"] },
  alacrity: { names: ["gift of alacrity"], at: "target" },
  alarm: { names: ["alarm"], at: "area", scale: 1.2 },
  animalfriend: { names: ["animal friendship"], at: "target", foe: true },
  bane: { names: ["bane"], at: "many", foe: true },
  beastbond: { names: ["beast bond"], at: "target" },
  bless: { names: ["bless"], at: "many" },
  burninghands: { names: ["burning hands"], at: "cone" },
  catapult: { names: ["catapult"], at: "target", foe: true },
  causefear: { names: ["cause fear"], at: "target", foe: true },
  causticbrew: { names: ["tashas caustic brew", "caustic brew"], at: "line" },
  ceremony: { names: ["ceremony"], at: "target" },
  chaosbolt: { names: ["chaos bolt"], at: "target", foe: true, leap: "chaosBoltBounce" },
  charm: { names: ["charm person"], at: "target", foe: true },
  chromaticorb: { names: ["chromatic orb"], at: "target", foe: true, leap: "chromaticOrbBounce" },
  colorspray: { names: ["color spray"], at: "cone" },
  command: { names: ["command"], at: "target", foe: true },
  comprehend: { names: ["comprehend languages"], at: "self" },
  createwater: { names: ["create or destroy water", "create water", "destroy water"], at: "area", scale: 1.4 },
  detectevil: { names: ["detect evil and good"], at: "self" },
  detectmagic: { names: ["detect magic"], at: "self" },
  detectpoison: { names: ["detect poison and disease"], at: "self" },
  disguise: { names: ["disguise self"], at: "self" },
  dissonant: { names: ["dissonant whispers"], at: "target", foe: true },
  distortvalue: { names: ["distort value"], at: "area", reach: 1.2 },
  divinefavor: { names: ["divine favor"], at: "self" },
  divinesmite: { names: ["divine smite"], at: "target", foe: true },
  duel: { names: ["compelled duel"], at: "target", foe: true, quiet: ["compelledDuelMoved"] },
  earthtremor: { names: ["earth tremor"], at: "around", scale: 1.3, reach: 2.4 },
  ensnaring: { names: ["ensnaring strike"], at: "target", foe: true, strike: "weapon" },
  entangle: { names: ["entangle"], at: "area", scale: 1.2 },
  expeditious: { names: ["expeditious retreat"], at: "self" },
  faeriefire: { names: ["faerie fire"], at: "area", scale: 1.2 },
  falselife: { names: ["false life"], at: "self" },
  familiar: { names: ["find familiar"], at: "area", comes: true, reach: 1.2, quiet: ["findFamiliarTouch", "findFamiliarPocketDimension"] },
  featherfall: { names: ["feather fall"], at: "many" },
  floatingdisk: { names: ["floating disk", "tensers floating disk"], at: "area", reach: 1.2 },
  fogcloud: { names: ["fog cloud"], at: "area", scale: 2.1, reach: 4 },
  forestguard: { names: ["forest guard"], at: "target", foe: true, quiet: ["moveOrStart"] },
  frostfingers: { names: ["frost fingers"], at: "cone" },
  goodberry: { names: ["goodberry"], at: "self" },
  grease: { names: ["grease"], at: "area", reach: 1.6, quiet: ["greaseFall"] },
  guidingbolt: { names: ["guiding bolt"], at: "target", foe: true },
  hadar: { names: ["arms of hadar"], at: "around", scale: 1.3, reach: 2.4 },
  hailthorns: { names: ["hail of thorns"], at: "many", foe: true, quiet: ["hailOfThorns"] },
  healingword: { names: ["healing word"], at: "target" },
  heroism: { names: ["heroism"], at: "target" },
  hex: { names: ["hex"], at: "target", foe: true },
  huntersmark: { names: ["hunters mark"], at: "target", foe: true },
  iceknife: { names: ["ice knife"], at: "many", foe: true },
  identify: { names: ["identify"], at: "self" },
  illusoryscript: { names: ["illusory script"], at: "self" },
  inflictwounds: { names: ["inflict wounds"], at: "target", foe: true },
  jimsmissile: { names: ["jims magic missile"], at: "bolts", foe: true, volley: { count: ({ slot }) => 2 + slot } },
  jump: { names: ["jump"], at: "target" },
  laughter: { names: ["hideous laughter", "tashas hideous laughter"], at: "target", foe: true },
  longstrider: { names: ["longstrider"], at: "target" },
  magearmor: { names: ["mage armor"], at: "target" },
  magicmissile: { names: ["magic missile"], at: "bolts", foe: true, volley: { opens: ["magicMissile"], one: ["magicMissileBolt", "magicMissileFlat"], count: ({ slot }) => 2 + slot } },
  magnifygravity: { names: ["magnify gravity"], at: "area", scale: 1.2 },
  protevil: { names: ["protection from evil and good"], at: "target" },
  purify: { names: ["purify food and drink"], at: "area", reach: 1.2 },
  raysickness: { names: ["ray of sickness"], at: "target", foe: true },
  rebuke: { names: ["hellish rebuke"], at: "target", foe: true },
  sanctuary: { names: ["sanctuary"], at: "target", quiet: ["sanctuarySave"] },
  searingsmite: { names: ["searing smite"], at: "target", foe: true, strike: "melee" },
  shield: { names: ["shield"], at: "self" },
  shieldfaith: { names: ["shield of faith"], at: "target" },
  silentimage: { names: ["silent image"], at: "area", reach: 1.2 },
  silverybarbs: { names: ["silvery barbs"], at: "target", foe: true },
  sleep: { names: ["sleep"], at: "area", scale: 1.3 },
  snare: { names: ["snare"], at: "area", reach: 1.2 },
  speakanimals: { names: ["speak with animals"], at: "self" },
  spellfire: { names: ["spellfire flare"], at: "target", foe: true },
  sproutfoliage: { names: ["sprout foliage"], at: "self", quiet: ["attack"] },
  thundersmite: { names: ["thunderous smite"], at: "target", foe: true, strike: "melee", quiet: ["thunderousSmitePush"] },
  thunderwave: { names: ["thunderwave"], at: "area", reach: 2 },
  unseenservant: { names: ["unseen servant"], at: "area", reach: 1.2 },
  veildusk: { names: ["veil of dusk"], at: "area", scale: 1.4 },
  wardaway: { names: ["wardaway", "ward away"], at: "target", foe: true },
  witchbolt: { names: ["witch bolt"], at: "target", foe: true },
  wrathfulsmite: { names: ["wrathful smite"], at: "target", foe: true, strike: "melee", quiet: ["wrathfulSmiteFrighten"] },
  zephyr: { names: ["zephyr strike"], at: "self" },
  // Second level (Hold Person is at the top).
  aid: { names: ["aid"], at: "many" },
  alterself: { names: ["alter self"], at: "self" },
  messenger: { names: ["animal messenger"], at: "area", reach: 1.2 },
  arcanelock: { names: ["arcane lock"], at: "area", reach: 1.2 },
  arcanevigor: { names: ["arcane vigor"], at: "self" },
  magicaura: { names: ["arcanists magic aura", "nystuls magic aura", "magic aura"], at: "target" },
  augury: { names: ["augury"], at: "self" },
  barkskin: { names: ["barkskin"], at: "target" },
  beastsense: { names: ["beast sense"], at: "target" },
  blindness: { names: ["blindness/deafness", "blindness", "deafness"], at: "target", foe: true },
  bloodsacrifice: { names: ["blood sacrifice"], at: "self" },
  blur: { names: ["blur"], at: "self" },
  borrowedknowledge: { names: ["borrowed knowledge"], at: "self" },
  brandingsmite: { names: ["branding smite"], at: "target", foe: true, strike: "weapon" },
  calm: { names: ["calm emotions"], at: "area", scale: 1.6, reach: 4 },
  daggers: { names: ["cloud of daggers"], at: "area", reach: 1.2 },
  continualflame: { names: ["continual flame"], at: "area", reach: 1.2 },
  cordonarrows: { names: ["cordon of arrows"], at: "area", reach: 1.2 },
  crownmadness: { names: ["crown of madness"], at: "target", foe: true },
  darkbolt: { names: ["darkbolt"], at: "target", foe: true, quiet: ["use", "save"] },
  darkvision: { names: ["darkvision"], at: "target" },
  deatharmor: { names: ["death armor"], at: "self" },
  detectthoughts: { names: ["detect thoughts"], at: "target", foe: true, quiet: ["probeDeeper"] },
  dragonsbreath: { names: ["dragons breath"], at: "target" },
  enhanceability: { names: ["enhance ability"], at: "target" },
  enthrall: { names: ["enthrall"], at: "many", foe: true },
  findsteed: { names: ["find steed"], at: "area", comes: true, reach: 1.2, quiet: ["findSteedDismiss"] },
  findtraps: { names: ["find traps"], at: "area", scale: 1.2 },
  flameblade: { names: ["flame blade"], at: "self", quiet: ["flameBladeScimitar"] },
  flamingsphere: { names: ["flaming sphere"], at: "area", comes: true, reach: 1.6, quiet: ["flamingSphereMove"] },
  flockfamiliars: { names: ["flock of familiars"], at: "area", reach: 1.2, quiet: ["flockOfFamiliarsTouch"] },
  gentlerepose: { names: ["gentle repose"], at: "target" },
  gustwind: { names: ["gust of wind"], at: "line", scale: 1.2, reach: 6, past: 1.85, quiet: ["gustOfWindPush"] },
  heatmetal: { names: ["heat metal"], at: "target", foe: true, quiet: ["heatMetalDamage", "heatMetalHeld"] },
  invisibility: { names: ["invisibility"], at: "target" },
  knock: { names: ["knock"], at: "area", reach: 1.2 },
  lesserrestoration: { names: ["lesser restoration"], at: "target" },
  levitate: { names: ["levitate"], at: "target" },
  locateanimals: { names: ["locate animals or plants"], at: "area", reach: 1.2 },
  locateobject: { names: ["locate object"], at: "self" },
  magicmouth: { names: ["magic mouth"], at: "area", reach: 1.2 },
  magicweapon: { names: ["magic weapon"], at: "target" },
  earthengrasp: { names: ["maximilians earthen grasp", "earthen grasp"], at: "target", foe: true, quiet: ["maximiliansEarthenGrasp", "maximiliansEarthenGraspCrush"] },
  mindspike: { names: ["mind spike"], at: "target", foe: true },
  mirrorimage: { names: ["mirror image"], at: "self" },
  moonbeam: { names: ["moonbeam"], at: "area", reach: 1.4, quiet: ["moonbeamMove", "moonbeamDamage"] },
  passwithouttrace: { names: ["pass without trace"], at: "many" },
  phantasmalforce: { names: ["phantasmal force"], at: "target", foe: true },
  prayerhealing: { names: ["prayer of healing"], at: "many" },
  protectionpoison: { names: ["protection from poison"], at: "target" },
  rayenfeeblement: { names: ["ray of enfeeblement"], at: "target", foe: true },
  ropetrick: { names: ["rope trick"], at: "area", reach: 1.2 },
  seeinvisibility: { names: ["see invisibility"], at: "self" },
  shadowblade: { names: ["shadow blade"], at: "self" },
  shatter: { names: ["shatter"], at: "area", scale: 1.1, reach: 2 },
  shiningsmite: { names: ["shining smite"], at: "target", foe: true, strike: "weapon" },
  silence: { names: ["silence"], at: "area", scale: 1.8, reach: 4 },
  spiderclimb: { names: ["spider climb"], at: "target" },
  spikegrowth: { names: ["spike growth"], at: "area", scale: 1.7, reach: 4, quiet: ["spikeGrowthDamage"] },
  spiritualweapon: { names: ["spiritual weapon"], at: "target", foe: true, quiet: ["spiritualWeaponAttack"] },
  spraycards: { names: ["spray of cards"], at: "cone" },
  suggestion: { names: ["suggestion"], at: "target", foe: true },
  summonbeast: { names: ["summon beast"], at: "area", comes: true, reach: 1.2 },
  wardingbond: { names: ["warding bond"], at: "target", quiet: ["wardingBondDamage", "wardingBondDismiss"] },
  web: { names: ["web"], at: "area", scale: 1.2, reach: 2 },
  witherbloom: { names: ["wither and bloom"], at: "area", scale: 1.1, reach: 2, quiet: ["witherAndBloomHeal"] },
  zonetruth: { names: ["zone of truth"], at: "area", scale: 1.4, reach: 3, quiet: ["zoneOfTruthSave"] },
  // Third level (Fireball is at the top).
  animatedead: { names: ["animate dead"], at: "area", comes: true, reach: 1.2, quiet: ["animateDeadCommand"] },
  antagonize: { names: ["antagonize"], at: "target", foe: true },
  auravitality: { names: ["aura of vitality"], at: "many", quiet: ["auraOfVitalityHealing"] },
  beaconhope: { names: ["beacon of hope"], at: "many" },
  bestowcurse: { names: ["bestow curse"], at: "target", foe: true },
  blindingsmite: { names: ["blinding smite"], at: "target", foe: true, strike: "melee", quiet: ["blindingSmiteBlind"] },
  calllightning: { names: ["call lightning"], at: "area", reach: 1.6 },
  clairvoyance: { names: ["clairvoyance"], at: "self" },
  conjureanimals: { names: ["conjure animals"], at: "area", comes: true, scale: 1.1, reach: 2, quiet: ["conjureAnimalsSave"] },
  conjurebarrage: { names: ["conjure barrage"], at: "cone", scale: 1.7, reach: 9 },
  counterspell: { names: ["counterspell"], at: "target", foe: true },
  createfood: { names: ["create food and water"], at: "area", reach: 1.2 },
  crusadersmantle: { names: ["crusaders mantle"], at: "many" },
  daylight: { names: ["daylight"], at: "area", scale: 2.2, reach: 12 },
  dispelmagic: { names: ["dispel magic"], at: "target" },
  elementalweapon: { names: ["elemental weapon"], at: "target" },
  fear: { names: ["fear"], at: "cone", scale: 1.4, reach: 6 },
  feigndeath: { names: ["feign death"], at: "target" },
  gaseousform: { names: ["gaseous form"], at: "target" },
  glyphwarding: { names: ["glyph of warding"], at: "area", reach: 1.2 },
  haste: { names: ["haste"], at: "target" },
  hungerhadar: { names: ["hunger of hadar"], at: "area", scale: 1.8, reach: 4, quiet: ["hungerOfHadarCold", "hungerOfHadarTentacles"] },
  hypnotic: { names: ["hypnotic pattern"], at: "area", scale: 1.5, reach: 3 },
  lifetransference: { names: ["life transference"], at: "target" },
  lightningbolt: { names: ["lightning bolt"], at: "line", scale: 1.2, reach: 10, past: 1.85 },
  magiccircle: { names: ["magic circle"], at: "area", scale: 1.3, reach: 2 },
  majorimage: { names: ["major image"], at: "area", scale: 1.2, reach: 2 },
  masshealingword: { names: ["mass healing word"], at: "many" },
  meldstone: { names: ["meld into stone"], at: "self" },
  nondetection: { names: ["nondetection"], at: "target" },
  phantomsteed: { names: ["phantom steed"], at: "area", reach: 1.2 },
  plantgrowth: { names: ["plant growth"], at: "area", scale: 2.4, reach: 12 },
  protectionenergy: { names: ["protection from energy"], at: "target" },
  removecurse: { names: ["remove curse"], at: "target" },
  revivify: { names: ["revivify"], at: "target" },
  sending: { names: ["sending"], at: "area", reach: 1.2 },
  sleetstorm: { names: ["sleet storm"], at: "area", scale: 1.9, reach: 5, quiet: ["sleetStormProne"] },
  slow: { names: ["slow"], at: "area", scale: 1.7, reach: 4 },
  speakdead: { names: ["speak with dead"], at: "target" },
  speakplants: { names: ["speak with plants"], at: "self", scale: 1.1 },
  spiritshroud: { names: ["spirit shroud"], at: "self" },
  stinkingcloud: { names: ["stinking cloud"], at: "area", scale: 1.8, reach: 4 },
  summonfey: { names: ["summon fey"], at: "area", comes: true, reach: 1.2 },
  summonshadow: { names: ["summon shadowspawn"], at: "area", comes: true, reach: 1.2 },
  summonundead: { names: ["summon undead"], at: "area", comes: true, reach: 1.2 },
  tidalwave: { names: ["tidal wave"], at: "area", scale: 1.3, reach: 3 },
  tinyhut: { names: ["tiny hut", "leomunds tiny hut"], at: "area", scale: 1.2, reach: 2 },
  tongues: { names: ["tongues"], at: "target" },
  vampirictouch: { names: ["vampiric touch"], at: "target", foe: true, quiet: ["vampiricTouch"] },
  waterbreathing: { names: ["water breathing"], at: "many" },
  waterwalk: { names: ["water walk"], at: "many" },
  windwall: { names: ["wind wall"], at: "wall", scale: 1.2 },
  // Fourth level.
  arcaneeye: { names: ["arcane eye"], at: "self" },
  auralife: { names: ["aura of life"], at: "many" },
  aurapurity: { names: ["aura of purity"], at: "many" },
  banishment: { names: ["banishment"], at: "target", foe: true },
  blacktentacles: { names: ["black tentacles", "evards black tentacles"], at: "area", scale: 1.2, reach: 2 },
  blight: { names: ["blight"], at: "target", foe: true },
  charmmonster: { names: ["charm monster"], at: "target", foe: true },
  compulsion: { names: ["compulsion"], at: "many", foe: true },
  confusion: { names: ["confusion"], at: "area", scale: 1.1, reach: 2 },
  minorelementals: { names: ["conjure minor elementals"], at: "area", comes: true, reach: 1.6 },
  woodlandbeings: { names: ["conjure woodland beings"], at: "area", comes: true, reach: 1.6, quiet: ["conjureWoodlandBeingsDamage"] },
  controlwater: { names: ["control water"], at: "area", scale: 2.2, reach: 8 },
  deathward: { names: ["death ward"], at: "target" },
  dimensiondoor: { names: ["dimension door"], at: "self" },
  divination: { names: ["divination"], at: "self" },
  dominatebeast: { names: ["dominate beast"], at: "target", foe: true },
  fabricate: { names: ["fabricate"], at: "area", reach: 1.2 },
  faithfulhound: { names: ["faithful hound", "mordenkainens faithful hound"], at: "area", reach: 1.2 },
  greatersteed: { names: ["find greater steed"], at: "area", reach: 1.2, quiet: ["findSteedDismiss"] },
  freedommove: { names: ["freedom of movement"], at: "target" },
  giantinsect: { names: ["giant insect"], at: "area", reach: 1.2 },
  graspingvine: { names: ["grasping vine"], at: "target", foe: true },
  greaterinvis: { names: ["greater invisibility"], at: "target" },
  guardiannature: { names: ["guardian of nature"], at: "self" },
  hallucterrain: { names: ["hallucinatory terrain"], at: "area", scale: 2.4, reach: 12 },
  locatecreature: { names: ["locate creature"], at: "self" },
  phantasmalkiller: { names: ["phantasmal killer"], at: "target", foe: true },
  polymorph: { names: ["polymorph"], at: "target" },
  privatesanctum: { names: ["private sanctum", "mordenkainens private sanctum"], at: "area", scale: 1.8, reach: 6 },
  psychiclance: { names: ["psychic lance", "raulothims psychic lance"], at: "target", foe: true },
  resilientsphere: { names: ["resilient sphere", "otilukes resilient sphere"], at: "target" },
  secretchest: { names: ["secret chest", "leomunds secret chest"], at: "self" },
  shadowmoil: { names: ["shadow of moil"], at: "self", quiet: ["shadowOfMoilDamage"] },
  sickradiance: { names: ["sickening radiance"], at: "area", scale: 2, reach: 6, quiet: ["sickeningRadianceDamage"] },
  spiritdeath: { names: ["spirit of death"], at: "target", foe: true },
  staggersmite: { names: ["staggering smite"], at: "target", foe: true, strike: "melee", quiet: ["staggeringSmiteStagger"] },
  stoneshape: { names: ["stone shape"], at: "area", reach: 1.2 },
  stoneskin: { names: ["stoneskin"], at: "target" },
  summonaberration: { names: ["summon aberration"], at: "area", comes: true, reach: 1.2 },
  summonconstruct: { names: ["summon construct"], at: "area", comes: true, reach: 1.2 },
  summonelemental: { names: ["summon elemental"], at: "area", comes: true, reach: 1.2 },
  vitriolic: { names: ["vitriolic sphere"], at: "area", scale: 1.8, reach: 4 },
  // Fifth level.
  animateobjects: { names: ["animate objects"], at: "area", reach: 1.2 },
  arcanehand: { names: ["arcane hand", "bigbys hand"], at: "target", foe: true, quiet: ["bigbysHandMove"] },
  awaken: { names: ["awaken"], at: "area", reach: 1.2 },
  banishingsmite: { names: ["banishing smite"], at: "target", foe: true, strike: "weapon", quiet: ["banish"] },
  circlepower: { names: ["circle of power"], at: "many" },
  commune: { names: ["commune"], at: "self" },
  communenature: { names: ["commune with nature"], at: "self", scale: 1.2 },
  conecold: { names: ["cone of cold"], at: "cone", scale: 1.8, reach: 9 },
  conjureelemental: { names: ["conjure elemental"], at: "area", comes: true, scale: 1.2, reach: 1.6 },
  conjurevolley: { names: ["conjure volley"], at: "area", scale: 2.4, reach: 8 },
  contactplane: { names: ["contact other plane"], at: "self" },
  contagion: { names: ["contagion"], at: "target", foe: true },
  creation: { names: ["creation"], at: "area", reach: 1.2 },
  dansemacabre: { names: ["danse macabre"], at: "area", scale: 1.2, reach: 2, quiet: ["danseMacabreCommandUndead"] },
  dawn: { names: ["dawn"], at: "area", scale: 2, reach: 6, quiet: ["dawnMove", "dawnEndTurn"] },
  dispelevil: { names: ["dispel evil and good"], at: "self" },
  dominateperson: { names: ["dominate person"], at: "target", foe: true },
  dream: { names: ["dream"], at: "target" },
  flamestrike: { names: ["flame strike"], at: "area", scale: 1.2, reach: 2 },
  geas: { names: ["geas"], at: "target", foe: true },
  greaterrestoration: { names: ["greater restoration"], at: "target" },
  hallow: { names: ["hallow"], at: "area", scale: 2, reach: 8 },
  holdmonster: { names: ["hold monster"], at: "target", foe: true },
  holyweapon: { names: ["holy weapon"], at: "target", quiet: ["holyWeaponDismiss", "holyWeaponBurst"] },
  insectplague: { names: ["insect plague"], at: "area", scale: 1.8, reach: 4, quiet: ["insectPlagueDamage"] },
  legendlore: { names: ["legend lore"], at: "self" },
  masscure: { names: ["mass cure wounds"], at: "many" },
  mislead: { names: ["mislead"], at: "self" },
  modifymemory: { names: ["modify memory"], at: "target", foe: true },
  passwall: { names: ["passwall"], at: "area", reach: 1.2 },
  planarbinding: { names: ["planar binding"], at: "target", foe: true },
  raisedead: { names: ["raise dead"], at: "target" },
  reincarnate: { names: ["reincarnate"], at: "target" },
  scrying: { names: ["scrying"], at: "self" },
  seeming: { names: ["seeming"], at: "many" },
  skillempower: { names: ["skill empowerment"], at: "target" },
  summoncelestial: { names: ["summon celestial"], at: "area", comes: true, reach: 1.2 },
  summondragon: { names: ["summon dragon", "summon draconic spirit"], at: "area", comes: true, reach: 1.2 },
  swiftquiver: { names: ["swift quiver"], at: "self" },
  synapticstatic: { names: ["synaptic static"], at: "area", scale: 1.8, reach: 4 },
  telekinesis: { names: ["telekinesis"], at: "target", foe: true },
  telepathicbond: { names: ["telepathic bond", "rarys telepathic bond"], at: "many" },
  telecircle: { names: ["teleportation circle"], at: "area", reach: 1.4 },
  treestride: { names: ["tree stride"], at: "self" },
  wallforce: { names: ["wall of force"], at: "wall", scale: 1.2 },
  walllight: { names: ["wall of light"], at: "wall", scale: 1.2 },
  wallstone: { names: ["wall of stone"], at: "wall", scale: 1.2 },
  // Redrawn 2026-12-22: the ones first left to Chris's Premades
  cloudkill: { names: ["cloudkill"], at: "area", scale: 1.8, reach: 4, quiet: ["cloudkillDamage"] },
  icestorm: { names: ["ice storm"], at: "area", scale: 1.8, reach: 4 },
  fireshield: { names: ["fire shield"], at: "self", quiet: ["fireShieldDamage", "fireShieldDismiss"], other: { id: "frostshield", when: /chill|cold/i } },
  frostshield: { names: [], at: "self" },
  healingspirit: { names: ["healing spirit"], at: "area", comes: true, quiet: ["healingSpiritMove"] },
  rimebinding: { names: ["rimes binding ice"], at: "cone", scale: 1.3, reach: 6 },
  enlarge: { names: ["enlarge/reduce", "enlarge", "enlarge / reduce"], at: "target", asks: "enlargeReduce", other: { id: "reduce", when: /reduc/i } },
  reduce: { names: ["reduce"], at: "target" },
  fly: { names: ["fly"], at: "many" },
  steelwind: { names: ["steel wind strike"], at: "many", foe: true, quiet: ["attack"] },
  stormsphere: { names: ["storm sphere"], at: "area", scale: 1.7, reach: 4, quiet: ["stormSphereTurn"], other: { id: "stormbolt", when: /bolt/i } },
  stormbolt: { names: [], at: "target", foe: true },
  lightningarrow: { names: ["lightning arrow"], at: "area", foe: true, strike: "ranged", misses: true, reach: 2.6, quiet: ["lightningArrowBurst"] },
  spiritguardians: { names: ["spirit guardians"], at: "around", scale: 1.6, reach: 3.6, quiet: ["spiritGuardiansDamage"] },
  guardianfaith: { names: ["guardian of faith"], at: "area", comes: true },
  antilife: { names: ["antilife shell"], at: "around", scale: 1.3, reach: 2.6 },
  lesserdemons: { names: ["summon lesser demons"], at: "area", comes: true, reach: 2 },
  destructivewave: { names: ["destructive wave"], at: "around", scale: 2.2, reach: 6.6 },
  cacophonic: { names: ["cacophonic shield"], at: "around", scale: 1.3, reach: 2.6, quiet: ["cacophonicShieldDamage"] },
  scorchingray: { names: ["scorching ray"], at: "bolts", foe: true, volley: { opens: ["scorchingRay"], one: ["scorchingRayBolt"], count: ({ slot }) => 1 + slot } },
  acidarrow: { names: ["acid arrow", "melfs acid arrow"], at: "target", foe: true },
  dustdevil: { names: ["dust devil"], at: "area", comes: true, quiet: ["dustDevilMove"] },
  darkness: { names: ["darkness"], at: "area", scale: 1.7, reach: 4 },
  wallfire: { names: ["wall of fire"], at: "wall", scale: 1.2, quiet: ["wallOfFireDamage"] },
  mistystep: { names: ["misty step"], at: "jump" },
  farstep: { names: ["far step"], at: "jump" },
  thunderstep: { names: ["thunder step"], at: "jump" },
  vortexwarp: { names: ["vortex warp"], at: "jump", foe: true, aimed: true },
  blink: { names: ["blink"], at: "self", back: "blinkback" },
  blinkback: { names: [], at: "jump" }
};
export const plain = (name) => String(name ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f\u2019']/g, "").replace(/\s*\(.*?\)\s*$/, "").replace(/\s+/g, " ").trim();
const byName = new Map(Object.entries(SPELLS).flatMap(([id, s]) => s.names.map((n) => [plain(n), id])));
/** The scene for an item's name, or null. */
export const sceneFor = (name) => byName.get(plain(name)) ?? null;
/** The scene for an effect's name, also when it is the concentration on a spell ("Concentrating: Fly"). */
export const sceneForEffect = (name) => sceneFor(name) ?? sceneFor(String(name ?? "").replace(/^[^:]*:\s*/, ""));
/** The scene of the spell an effect came from: its origin is the spell, or the concentration on it, or an effect on the spell. Pure. */
export function sceneBehind(effect, find) {
  for (let o = effect?.origin ? find(effect.origin) : null, n = 0; o && n < 4; n++) {
    if (o.documentName === "Item") return o.type === "spell" ? sceneFor(o.name) : null;
    if (o.documentName !== "ActiveEffect") return null;
    const own = sceneForEffect(o.name); if (own) return own;
    o = o.parent?.documentName === "Item" ? o.parent : o.origin ? find(o.origin) : null;
  }
  return null;
}
/** The spells waiting on an attacker that this hit sets off. effects: [{ name, uuid, used }]; kind: "melee" or "ranged"; done: uuids already drawn. Pure. */
export function struckBy(effects, kind, done = new Set()) {
  return effects.flatMap((e) => { const id = sceneFor(e.name), k = SPELLS[id]?.strike; return k && (k === "weapon" || k === kind) && !e.used && !done.has(e.uuid) ? [{ id, uuid: e.uuid }] : []; });
}
/** The clips under a scene for a theme. */
export const clipsFor = (id, theme) => [...(SPELLS[id]?.under?.both ?? []), ...(SPELLS[id]?.under?.[theme] ?? [])];
/** What a template covers, in canvas pixels: its middle, and for a cone or a line its two ends. Pure. */
export function shapeOf(t, perFoot) {
  // Foundry 14 places a spell's area as a region, measured in pixels.
  const own = t?.shapes?.[0] ?? null;
  if (own) {
    // A ball that spreads round corners is kept as a many-sided outline, with the ball it was beside it.
    const ball = t.flags?.cat?.spreadAroundCorners;
    return Number.isFinite(ball?.x) && Number.isFinite(ball?.y) ? { kind: "circle", mid: { x: ball.x, y: ball.y }, r: ball.radius ?? 0 } : regionShape(own);
  }
  if (!t || !Number.isFinite(t.x) || !Number.isFinite(t.y)) return null;
  const a = { x: t.x, y: t.y }, L = (Number(t.distance) || 0) * perFoot, r = (Number(t.direction) || 0) * Math.PI / 180;
  if (t.t === "cone" || t.t === "ray") { const b = { x: a.x + Math.cos(r) * L, y: a.y + Math.sin(r) * L }; return { kind: t.t, a, b, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }; }
  if (t.t === "rect") { const b = { x: a.x + Math.cos(r) * L, y: a.y + Math.sin(r) * L }; return { kind: "rect", mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }; }
  return { kind: "circle", mid: a };
}
/** What a map region covers, for a wall Chris's Premades lays as one (Wall of Fire): the same answer as shapeOf, with r for a ring. Pure. */
export function regionShape(s) {
  if (s?.type === "ellipse") return { kind: "circle", mid: { x: s.x, y: s.y }, r: (s.radiusX + s.radiusY) / 2 };
  if (s?.type === "circle") return { kind: "circle", mid: { x: s.x, y: s.y }, r: s.radius };
  if (s?.type === "ring") return { kind: "circle", mid: { x: s.x, y: s.y }, r: s.radius ?? s.outerRadius ?? 0 };
  if (s?.type === "emanation") {
    const q = s.base ?? {}, g = q.type === "token" ? globalThis.canvas?.grid?.size ?? 100 : 1, mid = "radius" in q || q.type === "ellipse" ? { x: q.x, y: q.y } : { x: q.x + (q.width ?? 0) * g / 2, y: q.y + (q.height ?? 0) * g / 2 };
    return Number.isFinite(mid.x) && Number.isFinite(mid.y) ? { kind: "circle", mid } : null;
  }
  if (s?.type === "cone" || s?.type === "line") {
    const w = (s.rotation || 0) * Math.PI / 180, l = s.type === "cone" ? s.radius : s.length, a = { x: s.x, y: s.y }, b = { x: a.x + Math.cos(w) * l, y: a.y + Math.sin(w) * l };
    return { kind: s.type === "cone" ? "cone" : "ray", a, b, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  }
  if (s?.type === "rectangle" && s.width > 0) {
    const w = (s.rotation || 0) * Math.PI / 180, x = (0.5 - (s.anchorX || 0)) * s.width, y = (0.5 - (s.anchorY || 0)) * s.height;
    return { kind: "rect", mid: { x: s.x + x * Math.cos(w) - y * Math.sin(w), y: s.y + x * Math.sin(w) + y * Math.cos(w) } };
  }
  if (s?.type !== "polygon" || !(s.points?.length >= 8)) return null;
  const P = []; for (let i = 0; i + 1 < s.points.length; i += 2) P.push({ x: s.points[i], y: s.points[i + 1] });
  if (P.length > 4 && Math.hypot(P[0].x - P.at(-1).x, P[0].y - P.at(-1).y) < 1) P.pop();
  const mean = (Q) => ({ x: Q.reduce((n, p) => n + p.x, 0) / Q.length, y: Q.reduce((n, p) => n + p.y, 0) / Q.length }), mid = mean(P);
  // Its two ends: the middle of the corners that lie furthest along it, each way.
  const far = P.reduce((a, p) => (Math.hypot(p.x - mid.x, p.y - mid.y) > Math.hypot(a.x - mid.x, a.y - mid.y) ? p : a)), along = (p) => (p.x - mid.x) * (far.x - mid.x) + (p.y - mid.y) * (far.y - mid.y);
  return { kind: "ray", mid, a: mean(P.filter((p) => along(p) < 0)), b: mean(P.filter((p) => along(p) > 0)) };
}
/** A ring-shaped wall as straight stretches. Pure. */
export const ringWalls = ({ mid, r }, n = 4) => Array.from({ length: n }, (_, i) => {
  const at = (k) => ({ x: mid.x + r * Math.cos((k + 0.5) / n * 2 * Math.PI), y: mid.y + r * Math.sin((k + 0.5) / n * 2 * Math.PI) }), a = at(i), b = at(i + 1);
  return { kind: "ray", a, b, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
});
/** Prismatic rays reach 1.36 times past the scene's own target spot, so the spot sits that much short of the cone's end. */
export const coneSpot = ({ a, b }) => ({ x: a.x + (b.x - a.x) / 1.36, y: a.y + (b.y - a.y) / 1.36 });
/** Where a line spell aims: its end, or that much short of it for a drawing that runs on past its spot. Pure. */
export const lineSpot = ({ a, b }, past = 1) => ({ x: a.x + (b.x - a.x) / past, y: a.y + (b.y - a.y) / past });
/**
 * Where and when one clip row plays, in canvas pixels: [{ x, y, later }]. spots: the scene's own spots; targets: the spell's
 * targets in order; line: the placed line; unit: canvas pixels to one scene unit. Pure.
 */
export function clipSpots(row, { spots = [], targets = [], line = null, unit = 1 }) {
  const w = row[4];
  if (w?.off) return spots.flatMap((p) => w.off.map(([dx, dy, later]) => ({ x: p.x + dx * unit, y: p.y + dy * unit, later })));
  if (w?.jump) return targets.slice(0, w.jump.length).map((p, i) => ({ x: p.x, y: p.y, later: w.jump[i] }));
  if (w?.line) return line ? w.line.map(([u, later]) => ({ x: line.a.x + (line.b.x - line.a.x) * u, y: line.a.y + (line.b.y - line.a.y) * u, later })) : [];
  return spots.map((p) => ({ x: p.x, y: p.y, later: 0 }));
}
/** Tokens in the order a scene over many wants them: the one nearest the middle of them all first. centres: [{ x, y }]. Pure. */
export function fromMiddle(centres) {
  const n = centres.length || 1, mx = centres.reduce((a, c) => a + c.x, 0) / n, my = centres.reduce((a, c) => a + c.y, 0) / n;
  return centres.map((c, i) => ({ i, d: Math.hypot(c.x - mx, c.y - my) })).sort((a, b) => a.d - b.d).map((e) => e.i);
}
/** Where the caster stands and holds the spell, in review units: the hand is on the side facing the target. */
export function castFrom(caster, target) {
  const dx = target.x - caster.x, dy = target.y - caster.y, d = Math.hypot(dx, dy);
  if (d < 1) return { caster: { ...caster }, hand: { x: caster.x + 30, y: caster.y - 30 } };
  const out = Math.min(44, d * 0.45);
  return { caster: { x: caster.x, y: caster.y }, hand: { x: caster.x + dx / d * out, y: caster.y + dy / d * out - 22 } };
}
// Follow-up steps that are a new blow or a fresh cast, so they are drawn again. Every other follow-up belongs to the cast before it.
const AGAIN = /storm bolt|storm sphere: bolt|flare bolt|ram$|gust of wind: move|(hex|mark) move$|evoke flame|vampiric touch: attack|grasp: (grasp|move)$/i;
const LATER = /end turn|destroy outer/i;   // steps left in plain sight that are not a cast of their own
/**
 * On Foundry 14 Chris's Premades hides a spell's follow-up steps instead of naming them. The name castPlan knows this step by, or
 * { skip }. hidden: whether this step is a follow-up; more: whether the spell has any. Pure.
 */
export function stepOf(id, item = "", { name = "", hidden = false, more = false } = {}) {
  const s = SPELLS[id], v = s?.volley, quiet = s?.quiet ?? [], full = `${item} ${name}`;
  const camel = (t) => t.replace(/['\u2019]/g, "").split(/[^A-Za-z0-9]+/).filter(Boolean).map((w, i) => (i ? w[0].toUpperCase() : w[0].toLowerCase()) + w.slice(1)).join("");
  if (LATER.test(name)) return { skip: true };
  if (hidden) {
    if (v?.one) return { key: v.one[0] };
    if (s?.leap) return { key: s.leap };
    if (/bolt$/i.test(name) && quiet.includes("use")) return { key: null };
    return AGAIN.test(full) ? { key: null } : { skip: true };
  }
  if (more && v?.opens) return { key: v.opens[0] };
  if (more && ((/^cast$/i.test(name) && quiet.includes("use")) || (name && quiet.includes(camel(name))))) return { skip: true };
  return { key: null };
}
/**
 * What one activity of a spell draws. key: the activity's name in Chris's Premades (null for anything else); dice: a beam rolled for
 * several at once says how many. Returns { skip }, or { shots, leap }: shots is 0 for a spell that has no bolts. Pure.
 */
export function castPlan(id, { key = null, name = "", dice = 0, level = 0, slot = 1 } = {}) {
  const s = SPELLS[id], v = s?.volley;
  if (key && (v?.opens?.includes(key) || s?.quiet?.includes(key))) return { skip: true };
  const shots = !v ? 0 : key && v.one?.includes(key) ? Math.max(1, dice) : Math.max(1, v.count({ level, slot }) || 1);
  const plan = { shots, leap: !!key && s?.leap === key };
  if (s?.other?.when.test(`${key ?? ""} ${name ?? ""}`)) plan.scene = s.other.id;
  return plan;
}
