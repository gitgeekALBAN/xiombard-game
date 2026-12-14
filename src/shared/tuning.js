// The loop's numbers in one place (Coffin Crew, iteration 1). Every value here is a starting point for playtests:
// change it here, not where it is used. The sim reads them on the host; the view only reads what it draws (gate HP).
export const TUNING = {
  // --- the gates where the road crosses the fence (see GATES in layout.js) ---
  gateHp: 100,            // per gate; does not come back overnight or in the morning
  gateRepair: 25,         // HP one repair gives back
  gateRepairTime: 2,      // seconds of holding F for one repair
  gateRepairCost: { boards: 1, nails: 2 },
  hammerEvery: 0.4,       // seconds between hammer blows while repairing or nailing
  defeatDelay: 2.5,       // seconds from a gate breaking to the "Zombies in town" screen

  // --- supplies ---
  startBoards: 6,
  startNails: 18,
  morningBoards: 3,       // the morning hearse brings these
  morningNails: 6,
  startCoins: 3,          // coins in the sack by the slot machine at the start of a run
  morningCoins: 2,        // ... and the morning hearse drops a couple more in

  // --- day and night ---
  dayLen: (day) => Math.min(480, 150 + 90 * (day - 1)), // 2:30, 4:00, 5:30, 7:00, then 8:00
  nightLen: (day) => 80 + 0 * (day - 1),                // 1:20; raise the 0 to 10..15 if nights prove too short
  sunsetWarn: 60,         // seconds before sunset: red sky, faster music, blinking timer, warnings
  bodies: (day, players) => day + players - 1,          // the hearse's load for the day (plus defeated specials lying about)

  // --- normal zombies (from the old headstones inside the fence) ---
  // iteration 2 (after the first playtest): many more normals from the first night, one hit each
  normals: (day, players) => 14 + 4 * (day - 1) + 4 * (players - 1),
  waves: 4,               // the night's normals come in this many equal waves
  waveGap: 20,            // seconds between waves
  normalHp: 1,            // shovel hits (the spec's start value was 2)
  normalSpeed: 2.1,       // every normal walks at this pace (+-10%), whatever it looks like
  // Gate damage: back to the spec's values after the first playtest (the crew is busy whacking them, so the gates take
  // less than an idle count suggests)
  normalGateDmg: 2,
  specialHp: 3,           // shovel hits (the spec's start value was 5)
  specialSpeed: 1.3,      // times a normal's pace
  specialGateDmg: 5,
  gateHitEvery: 1.5,      // seconds between blows on a gate
  aggro: 4,               // a player closer than this (m) gets attacked
  giveUp: 8,              // past this the zombie goes back to the gate
  knockBack: 1,           // meters a shovel hit sends a zombie back (a digger hit by a shovel flies about as far)
  knockDown: 1.5,         // seconds it lies there, harmless
  crumble: 1,             // seconds a beaten normal lies before it turns to dust
  noSpawnNear: 3,         // normals never come up this close to a player
  digOut: 20,             // seconds a special takes to dig itself out of a bad grave
  nailedDigOut: 2,        // ... times this when its coffin was nailed shut (what nails buy now)
  digHelp: 0.25,          // each normal zombie helping it speeds that up by this much
  helperShare: 0.35,      // share of normals that go and help a grave before heading for a gate
  playerGetUp: 2.5,       // (unused since the knockout below)
  // knocked out (a zombie's blow, a friend's shovel, something thrown): back up by yourself after koTime, sooner by
  // mashing Space koPresses times; a friend's shovel on you wakes you at once
  koTime: 5,
  koPresses: 7,
  // a friend buried alive (a limp digger in a dug grave, filled): digs themselves out after this many seconds
  friendDigOut: 8,
  outsideWarnEvery: 15,   // seconds between "Body outside the fence!" warnings in the last minute

  // --- co-op ---
  pairCoffinSpeed: 6.2 * 0.9, // two carrying a coffin: running speed x 0.9, no stamina
  crewWork: (n) => (n >= 3 ? 2.5 : n === 2 ? 2 : 1), // digging, filling, repairing together: total speed

  // --- coffins: built at the workbench by the shed (a timing game), kept in the stockroom ---
  coffinStock: 2,         // coffins in the stockroom at the start of the run (one more lies on the stock table)
  craftNotes: 8,          // beats in one go at the workbench
  craftHits: 5,           // ... hit in time to finish a coffin
  craftBeat: 0.75,        // seconds between beats
  // --- the fax in the office: every body's delivery note comes in on it (a timing game too) ---
  faxNotes: 6,            // beats: one printed line each
  faxHits: 4,             // ... hit in time to get a readable note
  faxBeat: 0.7,
  windowCoins: 2,         // a coin or two from a clerk for the right thing at the right window
  slotSpin: 2.4,          // seconds the reels spin
  rainChance: 0.4,        // a day (and its night) that turns wet
  gunRange: 26,           // meters a bullet carries
  gunCone: 0.12,          // radians either side of where you look that still hit (aim assist)
  gunCooldown: [0, 0.32, 0.11], // seconds between shots: pistol, tommy gun (held down: it keeps firing)
  snareHp: 10, // a bear trap from the mummy's shop: a zombie caught in it stands and hits it until it breaks
  snareHitEvery: 1.2, // seconds between its blows on the trap (a normal takes 1 HP, a special 2)
  maxSnares: 24, // traps set in the yard at once

  // --- plots ---
  plotsStart: 10,         // marked at the start (2 rows of 5); more rows are marked when the morning needs them
};
