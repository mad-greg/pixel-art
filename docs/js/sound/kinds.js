/**
 * How loud things are in the open air.
 *
 * [group, loudness, most]: the loudness in dB(A) ten metres away, from measurements and guide values: a church bell is far louder than a train, a
 * train louder than a car, a car louder than a robin, and footsteps are hardly heard. Recordings hold no such order, each is made as loud as it can
 * be; so every one is corrected by its measured level (`db` in the index). `most`: how many of a kind may be heard at once. The groups are what the
 * app reports as its channels.
 */
export const KINDS = {
  // rails: a modern S-Bahn is a good deal quieter than a train that passes through
  s_bahn: ['train', 73, 3], emu: ['train', 58, 3], depart: ['train', 68, 2], door_beep: ['train', 62, 1], train_roll: ['train', 80, 2], train_brake: ['train', 62, 2], train_air: ['train', 62, 2], train_door: ['train', 60, 3], station_chime: ['train', 66, 1],
  // streets
  car_tyre: ['town_traffic', 68, 7], car_wet: ['town_traffic', 71, 7], car_engine: ['town_traffic', 55, 4], car_door: ['town_traffic', 61, 2], car_start: ['town_traffic', 59, 2],
  bus_engine: ['bus', 69, 4], bus_door: ['bus', 59, 2], bus_air: ['bus', 66, 2], motorway: ['traffic', 73, 3], bike_wheel: ['town_traffic', 43, 3], bike_bell: ['town_traffic', 66, 1], mower: ['town_traffic', 72, 2], moto: ['town_traffic', 76, 2],
  // the lake
  shore: ['lake_waves', 57, 4], wave: ['lake_waves', 60, 4], boat_motor: ['boat', 69, 3], ship_engine: ['boat', 68, 2], ship_horn: ['boat', 95, 1], rigging: ['boat', 51, 3], splash: ['people', 62, 3], plop: ['waterfowl', 44, 2],
  // people
  steps: ['people', 45, 5], steps_snow: ['people', 46, 5], people: ['people', 56, 3], children: ['people', 67, 2], cheer: ['people', 77, 1], clap: ['people', 67, 1], ball: ['people', 64, 2], racket: ['people', 65, 3], whistle: ['people', 82, 1],
  dog_big: ['people', 79, 2], dog_small: ['people', 74, 2], hammer: ['people', 74, 2], bang: ['people', 102, 4], whoosh: ['people', 78, 2],
  fountain: ['fountain', 51, 3], bell: ['bells', 90, 14],
  // air and weather; `hum` is the town from high above
  hum: ['hum', 56, 1], leaves: ['wind', 47, 3], wind: ['wind', 57, 2], rain: ['rain', 62, 2], rain_drip: ['rain', 56, 2], thunder: ['rain', 92, 1],
  crickets: ['crickets', 50, 4], crickets_far: ['crickets', 46, 2], bumblebee: ['insects', 36, 1],
  // farm and garden
  cow: ['cattle', 75, 2], cowbell: ['cattle', 59, 5], sheep: ['cattle', 73, 2], cat: ['cattle', 58, 1], frog: ['frogs', 63, 3],
  // birds
  blackbird: ['birds', 64, 4], blackbird_alarm: ['birds', 66, 2], robin: ['birds', 59, 3], great_tit: ['birds', 61, 3], blue_tit: ['birds', 56, 3], chaffinch: ['birds', 61, 3], goldfinch: ['birds', 54, 3], sparrow: ['birds', 56, 5],
  wren: ['birds', 65, 2], redstart: ['birds', 58, 2], crow: ['birds', 73, 3], magpie: ['birds', 67, 2], jackdaw: ['birds', 65, 4], pigeon: ['birds', 51, 3], wood_pigeon: ['birds', 61, 2], collared_dove: ['birds', 59, 2],
  green_woodpecker: ['birds', 71, 1], woodpecker: ['birds', 69, 2], fieldfare: ['birds', 61, 3], owl: ['owls', 69, 2], buzzard: ['birds', 70, 2], wings: ['birds', 46, 3],
  swift: ['swifts', 64, 4], swallow: ['swifts', 55, 3], gull: ['waterfowl', 66, 4], gull_big: ['waterfowl', 71, 2], duck: ['waterfowl', 62, 4], coot: ['waterfowl', 59, 2], heron: ['waterfowl', 71, 1],
};
export const GROUPS = [...new Set(Object.values(KINDS).map((k) => k[0]))];

/** Loudness as strength in the mix. The range from a footstep to a bell is wider outdoors than a phone can play: 10 dB there are 7 dB here. */
export const strength = (dB) => 10 ** ((-19 + (dB - 76) * 0.7) / 20);
