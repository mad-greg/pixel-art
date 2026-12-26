/**
 * How each sound behaves in the open air.
 *
 * [group, level, reach, most]: `level` balances the recordings, `reach` is the distance in metres at which a sound has lost half its strength (a train
 * carries farther than a robin), `most` how many of it may be heard at once. `groups` are what the app reports as its channels.
 */
export const KINDS = {
  // rails
  train_roll: ['train', 1.0, 260, 5], train_brake: ['train', 0.6, 230, 3], train_start: ['train', 0.55, 190, 2], train_air: ['train', 0.6, 140, 2], train_door: ['train', 0.75, 130, 3], station_chime: ['train', 0.62, 150, 1],
  // streets
  car_tyre: ['town_traffic', 0.62, 85, 7], car_wet: ['town_traffic', 0.7, 100, 7], car_engine: ['town_traffic', 0.26, 55, 4], car_door: ['town_traffic', 0.4, 45, 2], car_start: ['town_traffic', 0.4, 50, 2],
  bus_engine: ['bus', 0.62, 110, 4], bus_door: ['bus', 0.6, 75, 2], bus_air: ['bus', 0.42, 80, 2], motorway: ['traffic', 0.62, 330, 3], bike_wheel: ['town_traffic', 0.26, 22, 3], bike_bell: ['town_traffic', 0.4, 60, 1],
  // the lake
  shore: ['lake_waves', 0.62, 95, 4], wave: ['lake_waves', 0.5, 75, 4], boat_motor: ['boat', 0.55, 150, 3], ship_engine: ['boat', 0.6, 210, 2], ship_horn: ['boat', 0.75, 700, 1], rigging: ['boat', 0.4, 70, 3], splash: ['people', 0.45, 60, 3], plop: ['waterfowl', 0.28, 30, 2],
  // people
  steps: ['people', 0.5, 30, 5], steps_snow: ['people', 0.6, 32, 5], people: ['people', 0.45, 48, 3], children: ['people', 0.5, 90, 2], cheer: ['people', 0.6, 170, 1], clap: ['people', 0.45, 110, 1], ball: ['people', 0.5, 80, 2], racket: ['people', 0.5, 85, 3], whistle: ['people', 0.4, 170, 1],
  dog_big: ['people', 0.6, 130, 2], dog_small: ['people', 0.5, 105, 2],
  bang: ['people', 0.9, 900, 4], whoosh: ['people', 0.35, 260, 2], hammer: ['people', 0.4, 110, 2], mower: ['town_traffic', 0.42, 120, 2], moto: ['town_traffic', 0.6, 130, 2],
  fountain: ['fountain', 0.4, 28, 3], bell: ['bells', 0.62, 620, 14],
  // air and weather
  leaves: ['wind', 0.32, 75, 3], wind: ['wind', 0.5, 900, 2], rain: ['rain', 0.55, 900, 2], rain_drip: ['rain', 0.4, 120, 2], thunder: ['rain', 0.95, 2500, 1],
  crickets: ['crickets', 0.3, 60, 4], crickets_far: ['crickets', 0.26, 110, 2], bumblebee: ['insects', 0.2, 14, 1],
  // farm and garden
  cow: ['cattle', 0.6, 150, 2], cowbell: ['cattle', 0.34, 105, 5], sheep: ['cattle', 0.5, 115, 2], cat: ['cattle', 0.4, 45, 1], frog: ['frogs', 0.45, 80, 3],
  // birds
  blackbird: ['birds', 0.6, 105, 4], blackbird_alarm: ['birds', 0.5, 80, 2], robin: ['birds', 0.46, 72, 3], great_tit: ['birds', 0.5, 85, 3], blue_tit: ['birds', 0.42, 60, 3], chaffinch: ['birds', 0.5, 85, 3], goldfinch: ['birds', 0.36, 55, 3], sparrow: ['birds', 0.4, 50, 5],
  wren: ['birds', 0.5, 85, 2], redstart: ['birds', 0.42, 75, 2], crow: ['birds', 0.55, 190, 3], magpie: ['birds', 0.45, 110, 2], jackdaw: ['birds', 0.45, 120, 4], pigeon: ['birds', 0.36, 40, 3], wood_pigeon: ['birds', 0.5, 130, 2], collared_dove: ['birds', 0.42, 95, 2],
  green_woodpecker: ['birds', 0.55, 190, 1], woodpecker: ['birds', 0.5, 150, 2], fieldfare: ['birds', 0.4, 90, 3], owl: ['owls', 0.55, 230, 2], buzzard: ['birds', 0.5, 260, 2], wings: ['birds', 0.2, 26, 3],
  swift: ['swifts', 0.42, 105, 4], swallow: ['swifts', 0.36, 60, 3], gull: ['waterfowl', 0.5, 170, 4], gull_big: ['waterfowl', 0.55, 230, 2], duck: ['waterfowl', 0.5, 95, 4], coot: ['waterfowl', 0.45, 80, 2], heron: ['waterfowl', 0.5, 140, 1],
};
export const GROUPS = [...new Set(Object.values(KINDS).map((k) => k[0]))];
