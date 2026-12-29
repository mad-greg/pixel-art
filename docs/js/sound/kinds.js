/**
 * How loud things are when one stands two metres away.
 *
 * [group, loudness, most]: the loudness in dB(A) at two metres in the open air, from measurements and guide values: a passing train is loud there, a car
 * a good deal less, a robin on the next branch surprisingly much, a dripping fountain hardly anything; what a person's feet do is not heard at all.
 * Recordings hold no such order, each is made as loud as it can be; so every one is corrected by its measured level (`db` in the index). Whatever has
 * `wide` in world.js (rain, wind, the hum) is all around and has its loudness at the ear. `most`: how many of a kind may be heard at once. The groups
 * are what the app reports as its channels.
 */
export const KINDS = {
  // rails: a modern S-Bahn is a good deal quieter than a train that passes through
  s_bahn: ['train', 84, 3], emu: ['train', 68, 3], depart: ['train', 79, 2], door_beep: ['train', 70, 1], train_roll: ['train', 91, 2], train_brake: ['train', 74, 2], train_air: ['train', 75, 2], train_door: ['train', 68, 3], station_chime: ['train', 75, 1],
  // streets
  car_tyre: ['town_traffic', 78, 7], car_wet: ['town_traffic', 81, 7], car_engine: ['town_traffic', 65, 4], car_door: ['town_traffic', 70, 2], car_start: ['town_traffic', 68, 2],
  bus_engine: ['bus', 79, 4], bus_door: ['bus', 67, 2], bus_air: ['bus', 76, 2], motorway: ['traffic', 68, 3], bike_wheel: ['town_traffic', 50, 3], bike_bell: ['town_traffic', 78, 1], mower: ['town_traffic', 84, 2], moto: ['town_traffic', 85, 2],
  // the lake: small waves on a gravel shore; a source stands for a stretch of it
  shore: ['lake_waves', 64, 4], wave: ['lake_waves', 60, 3], boat_motor: ['boat', 80, 3], ship_engine: ['boat', 80, 2], ship_horn: ['boat', 106, 1], rigging: ['boat', 60, 3],
  // the paddle steamer of 1835 with her slow wheels, her bell; the oars of the Weidlinge
  paddle_beat: ['boat', 74, 1], ship_steam: ['boat', 64, 1], ship_bell: ['boat', 90, 2], oar: ['boat', 56, 3], megaphone: ['people', 92, 1],
  splash: ['people', 72, 3], plop: ['waterfowl', 54, 2],
  // people; the whistle is a pure high tone, which pierces at any level: far below what it measures
  // a dozen people who talk, eight children who play, two hundred people; there are several recordings of each, and two play at a time (see CROWDS)
  people: ['people', 66, 6], children: ['people', 74, 6], crowd: ['people', 78, 4],
  // a class of 22 children that hums and sings along, in four recordings
  humming0: ['people', 82, 4], humming1: ['people', 82, 4], humming2: ['people', 82, 4], humming3: ['people', 82, 4],
  // three alphorns; and some thousand people who cheer at a throw, or clap
  alphorn: ['people', 90, 2], crowd_cheer: ['people', 88, 3], crowd_clap: ['people', 82, 2],
  // the Dorffest: a band over loudspeakers, a dozen brass players, the organ of the carousel, dodgems that bump and their horn
  fest_band: ['people', 97, 3], fest_brass: ['people', 93, 3], fest_waltz: ['people', 80, 3], fest_bump: ['people', 80, 3], fest_horn: ['people', 86, 1],
  cheer: ['people', 76, 1], clap: ['people', 70, 1], ball: ['people', 66, 2], racket: ['people', 70, 3], whistle: ['people', 59, 1],
  dog_big: ['people', 88, 2], dog_small: ['people', 82, 2], hammer: ['people', 88, 2], bang: ['people', 122, 4], whoosh: ['people', 92, 2],
  fountain: ['fountain', 54, 3], bell: ['bells', 104, 14],
  // at the ear; `hum` is the town from high above
  hum: ['hum', 46, 1], wind: ['wind', 47, 2], rain: ['rain', 50, 2], rain_drip: ['rain', 46, 2], thunder: ['rain', 71, 1],
  // a whole meadow, a whole wood
  leaves: ['wind', 58, 3], crickets: ['crickets', 73, 4], crickets_far: ['crickets', 67, 2], bumblebee: ['insects', 48, 1],
  // farm and garden; a big cowbell has been measured at some 100 dB right beside it; `cowbells` is a herd that grazes
  cow: ['cattle', 88, 2], cowbell: ['cattle', 84, 3], cowbells: ['cattle', 80, 2], hoofs: ['cattle', 50, 1], sheep: ['cattle', 86, 2], cat: ['cattle', 71, 1], frog: ['frogs', 77, 3],
  // birds
  blackbird: ['birds', 78, 4], blackbird_alarm: ['birds', 80, 2], robin: ['birds', 73, 3], great_tit: ['birds', 75, 3], blue_tit: ['birds', 70, 3], chaffinch: ['birds', 75, 3], goldfinch: ['birds', 68, 3], sparrow: ['birds', 70, 5],
  wren: ['birds', 78, 2], redstart: ['birds', 72, 2], crow: ['birds', 86, 3], magpie: ['birds', 81, 2], jackdaw: ['birds', 78, 4], pigeon: ['birds', 65, 3], wood_pigeon: ['birds', 75, 2], collared_dove: ['birds', 73, 2],
  green_woodpecker: ['birds', 85, 1], woodpecker: ['birds', 83, 2], fieldfare: ['birds', 75, 3], owl: ['owls', 83, 2], buzzard: ['birds', 84, 2], wings: ['birds', 56, 3], paper: ['birds', 43, 2],
  swift: ['swifts', 78, 4], swallow: ['swifts', 69, 3], gull: ['waterfowl', 80, 4], gull_big: ['waterfowl', 85, 2], duck: ['waterfowl', 76, 4], coot: ['waterfowl', 73, 2], heron: ['waterfowl', 85, 1],
};
/** Voices are never heard one by one but as a crowd, and so are the bells of a herd: how many recordings of crowds there are of each kind (people0, people1, …). */
export const CROWDS = { people: 5, crowd: 3, children: 5, cowbells: 3 };
export const GROUPS = [...new Set(Object.values(KINDS).map((k) => k[0]))];

const FULL = 79, LOUD = 62;
/** What so many dB(A) at the ear are in the mix: decibel for decibel. Only what is louder than a loudspeaker can play, a bell or a horn close by, is held back. */
export const strength = (dB) => 10 ** (((dB > LOUD ? LOUD + (dB - LOUD) * 0.4 : dB) - FULL) / 20);
