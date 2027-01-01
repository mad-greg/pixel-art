/**
 * Who lives in Kilchberg: how they move, where they feel at home, when they are about and how they sound.
 *
 * `n`: how many by season [spring, summer, autumn, winter]. `song`: how readily they sing by season (0..1), `call` likewise.
 * `shy`: metres at which a person, a dog or a cat makes them leave. Speeds in metres per second.
 */
import { KIND } from './land.js?v=33.11';

const { SHORE, BAY, LAKE, LAWN, MEADOW, WOOD } = KIND;

/** On the water. `up`: how they feed; `family`: young ones that follow in spring and summer. */
export const WATER = {
  swan: { n: [14, 14, 17, 20], name: 'Mute swan', de: 'Höckerschwan', latin: 'Cygnus olor', v: 0.62, home: [SHORE, BAY], group: 2, family: [0, 5], feed: 'neck', shy: 0, size: 0.8, fly: 'swan', bold: 0.8 },
  mallard: { n: [54, 54, 64, 74], name: 'Mallard', de: 'Stockente', latin: 'Anas platyrhynchos', v: 0.55, home: [SHORE, BAY], group: 2, family: [1, 7], feed: 'dabble', shy: 0, size: 0.4, fly: 'duck', call: 'duck', bold: 1 },
  coot: { n: [24, 24, 37, 58], name: 'Eurasian coot', de: 'Blässhuhn', latin: 'Fulica atra', v: 0.5, home: [SHORE, BAY], group: 3, family: [0, 3], feed: 'dive', under: 6, shy: 3, size: 0.35, call: 'coot', bold: 0.5 },
  tufted: { n: [0, 0, 14, 36], name: 'Tufted duck', de: 'Reiherente', latin: 'Aythya fuligula', v: 0.5, home: [BAY, LAKE], group: 9, feed: 'dive', under: 13, shy: 8, size: 0.35, fly: 'duck' },
  grebe: { n: [10, 10, 10, 12], name: 'Great crested grebe', de: 'Haubentaucher', latin: 'Podiceps cristatus', v: 0.7, home: [BAY, LAKE], group: 2, family: [1, 2], feed: 'dive', under: 22, shy: 10, size: 0.4 },
};

/** Birds of tree, roof and lawn. `look` is the drawing in render/animals.js, `wing` the one in render/birds.js. */
export const LAND = {
  blackbird: { n: [24, 24, 20, 16], name: 'Blackbird', de: 'Amsel', latin: 'Turdus merula', look: 'blackbird', size: 1, song: [1, 0.6, 0, 0.05], call: [0.15, 0.2, 0.3, 0.3], sounds: ['blackbird', 'blackbird_alarm'], ground: [LAWN], lawn: 0.5, range: 55, shy: 5, dawn: 1, dusk: 1, gap: [5, 11] },
  robin: { n: [14, 14, 16, 16], name: 'Robin', de: 'Rotkehlchen', latin: 'Erithacus rubecula', look: 'robin', size: 0.8, song: [0.8, 0.4, 0.7, 0.35], sounds: ['robin'], ground: [LAWN, WOOD], lawn: 0.35, range: 35, shy: 3.5, dawn: 1, dusk: 1, gap: [6, 14] },
  great_tit: { n: [18, 16, 16, 16], name: 'Great tit', de: 'Kohlmeise', latin: 'Parus major', look: 'great_tit', size: 0.8, song: [1, 0.35, 0.2, 0.35], sounds: ['great_tit'], ground: [LAWN], lawn: 0.1, range: 45, shy: 4, dawn: 0.7, dusk: 0.3, gap: [5, 13] },
  blue_tit: { n: [14, 14, 14, 14], name: 'Blue tit', de: 'Blaumeise', latin: 'Cyanistes caeruleus', look: 'blue_tit', size: 0.7, song: [0.8, 0.3, 0.25, 0.3], sounds: ['blue_tit'], ground: [LAWN], lawn: 0.05, range: 40, shy: 4, dawn: 0.6, dusk: 0.3, gap: [6, 15] },
  chaffinch: { n: [16, 16, 14, 10], name: 'Chaffinch', de: 'Buchfink', latin: 'Fringilla coelebs', look: 'chaffinch', size: 0.85, song: [1, 0.6, 0, 0], sounds: ['chaffinch'], ground: [LAWN, WOOD], lawn: 0.3, range: 45, shy: 5, dawn: 0.7, dusk: 0.4, gap: [6, 12] },
  wren: { n: [8, 8, 8, 8], name: 'Wren', de: 'Zaunkönig', latin: 'Troglodytes troglodytes', look: 'wren', size: 0.6, song: [1, 0.6, 0.3, 0.2], sounds: ['wren'], ground: [WOOD], lawn: 0.3, range: 28, shy: 4, dawn: 0.8, dusk: 0.6, gap: [9, 20] },
  redstart: { n: [8, 10, 4, 0], name: 'Black redstart', de: 'Hausrotschwanz', latin: 'Phoenicurus ochruros', look: 'redstart', size: 0.8, song: [1, 0.7, 0.4, 0], sounds: ['redstart'], ground: [LAWN], lawn: 0.15, range: 50, shy: 5, roofs: true, dawn: 1, dusk: 0.6, gap: [7, 15] },
  goldfinch: { n: [12, 15, 15, 8], name: 'Goldfinch', de: 'Distelfink', latin: 'Carduelis carduelis', look: 'goldfinch', size: 0.7, song: [0.7, 0.6, 0.3, 0.15], sounds: ['goldfinch'], ground: [MEADOW, LAWN], lawn: 0.4, range: 90, shy: 6, group: 5, dawn: 0.3, dusk: 0.2, gap: [7, 18] },
  sparrow: { n: [42, 46, 44, 40], name: 'House sparrow', de: 'Haussperling', latin: 'Passer domesticus', look: 'sparrow', size: 0.8, song: [0.8, 0.8, 0.6, 0.5], sounds: ['sparrow'], ground: [LAWN], lawn: 0.5, range: 35, shy: 2.5, group: 6, roofs: true, dawn: 0.4, dusk: 0.4, gap: [3, 9] },
  crow: { n: [18, 18, 22, 30], name: 'Carrion crow', de: 'Rabenkrähe', latin: 'Corvus corone', look: 'crow', wing: 'crow', size: 1.8, song: [0.5, 0.4, 0.5, 0.5], sounds: ['crow'], ground: [MEADOW, LAWN], lawn: 0.5, range: 200, shy: 9, group: 2, dawn: 0.3, dusk: 0.5, gap: [9, 30], bold: 1 },
  magpie: { n: [12, 12, 12, 12], name: 'Magpie', de: 'Elster', latin: 'Pica pica', look: 'magpie', wing: 'magpie', size: 1.5, song: [0.5, 0.5, 0.4, 0.4], sounds: ['magpie'], ground: [LAWN, MEADOW], lawn: 0.5, range: 90, shy: 8, group: 2, dawn: 0.3, dusk: 0.2, gap: [10, 28] },
  jackdaw: { n: [10, 10, 14, 12], name: 'Jackdaw', de: 'Dohle', latin: 'Corvus monedula', look: 'jackdaw', wing: 'crow', size: 1.3, song: [0.7, 0.6, 0.7, 0.5], sounds: ['jackdaw'], ground: [MEADOW], lawn: 0.3, range: 160, shy: 8, group: 6, at: 'church', roofs: true, dawn: 0.3, dusk: 0.6, gap: [6, 16] },
  pigeon: { n: [18, 18, 18, 18], name: 'Feral pigeon', de: 'Stadttaube', latin: 'Columba livia', look: 'pigeon', wing: 'pigeon', size: 1.3, song: [0.6, 0.6, 0.4, 0.3], sounds: ['pigeon'], ground: [LAWN], lawn: 0.3, range: 70, shy: 2, group: 9, at: 'church', roofs: true, dawn: 0.2, dusk: 0.2, gap: [12, 30] },
  wood_pigeon: { n: [10, 10, 8, 4], name: 'Wood pigeon', de: 'Ringeltaube', latin: 'Columba palumbus', look: 'wood_pigeon', wing: 'pigeon', size: 1.5, song: [1, 0.8, 0.1, 0], sounds: ['wood_pigeon'], ground: [LAWN, MEADOW], lawn: 0.35, range: 110, shy: 8, dawn: 0.6, dusk: 0.5, gap: [9, 24] },
  collared_dove: { n: [8, 8, 8, 6], name: 'Collared dove', de: 'Türkentaube', latin: 'Streptopelia decaocto', look: 'dove', wing: 'pigeon', size: 1.2, song: [1, 0.9, 0.4, 0.2], sounds: ['collared_dove'], ground: [LAWN], lawn: 0.25, range: 60, shy: 5, group: 2, roofs: true, dawn: 0.6, dusk: 0.4, gap: [9, 22] },
  green_woodpecker: { n: [3, 3, 3, 3], name: 'Green woodpecker', de: 'Grünspecht', latin: 'Picus viridis', look: 'green_woodpecker', wing: 'woodpecker', size: 1.4, song: [0.6, 0.3, 0.2, 0.2], sounds: ['green_woodpecker'], ground: [MEADOW, LAWN], lawn: 0.5, range: 170, shy: 12, dawn: 0.2, dusk: 0.1, gap: [16, 45] },
  woodpecker: { n: [5, 5, 5, 5], name: 'Great spotted woodpecker', de: 'Buntspecht', latin: 'Dendrocopos major', look: 'woodpecker', wing: 'woodpecker', size: 1.1, song: [0.8, 0.2, 0.15, 0.4], sounds: ['woodpecker'], ground: [WOOD], lawn: 0, range: 120, shy: 8, dawn: 0.4, dusk: 0.1, gap: [10, 30] },
  fieldfare: { n: [0, 0, 8, 22], name: 'Fieldfare', de: 'Wacholderdrossel', latin: 'Turdus pilaris', look: 'fieldfare', size: 1.05, song: [0, 0, 0.6, 0.6], sounds: ['fieldfare'], ground: [MEADOW, LAWN], lawn: 0.6, range: 130, shy: 10, group: 11, dawn: 0.2, dusk: 0.3, gap: [5, 14] },
  owl: { n: [4, 4, 4, 4], name: 'Tawny owl', de: 'Waldkauz', latin: 'Strix aluco', look: 'owl', wing: 'owl', size: 1.6, song: [0.7, 0.4, 0.9, 0.9], sounds: ['owl'], ground: [WOOD], lawn: 0, range: 130, shy: 0, night: true, dawn: 0, dusk: 0, gap: [12, 38] },
};

/** Birds that spend the day in the air. */
export const SKY = {
  gull: { n: [25, 22, 36, 56], name: 'Black-headed gull', de: 'Lachmöwe', latin: 'Chroicocephalus ridibundus', wing: 'gull', v: 7.5, group: 1, call: 'gull', gap: [6, 18] },
  big_gull: { n: [5, 5, 7, 8], name: 'Yellow-legged gull', de: 'Mittelmeermöwe', latin: 'Larus michahellis', wing: 'gull', v: 8.5, big: 1.4, group: 1, call: 'gull_big', gap: [12, 34] },
  kite: { n: [4, 4, 3, 3], name: 'Red kite', de: 'Rotmilan', latin: 'Milvus milvus', wing: 'kite', v: 7.2, soar: [35, 90], group: 1 },
  buzzard: { n: [3, 3, 3, 3], name: 'Buzzard', de: 'Mäusebussard', latin: 'Buteo buteo', wing: 'buzzard', v: 7, soar: [45, 110], group: 1, call: 'buzzard', gap: [11, 32] },
  swift: { n: [16, 44, 0, 0], name: 'Common swift', de: 'Mauersegler', latin: 'Apus apus', wing: 'swift', v: 16, group: 11, low: [12, 34], call: 'swift', gap: [2.5, 7] },
  swallow: { n: [10, 18, 6, 0], name: 'Barn swallow', de: 'Rauchschwalbe', latin: 'Hirundo rustica', wing: 'swallow', v: 10, group: 6, low: [1.2, 9], call: 'swallow', gap: [4, 11] },
  starling: { n: [0, 0, 120, 0], name: 'Starling', de: 'Star', latin: 'Sturnus vulgaris', wing: 'starling', v: 12, group: 120, low: [22, 60], swarm: true },
};

/** On four feet. */
export const FEET = {
  cow: { name: 'Brown Swiss cow', de: 'Braunvieh', latin: 'Bos taurus', v: 0.55, home: [MEADOW], group: 9, n: [9, 9, 9, 9], call: 'cow', gap: [40, 130], shy: 0, size: 1.2 },
  sheep: { name: 'Sheep', de: 'Schaf', latin: 'Ovis aries', v: 0.6, home: [MEADOW], group: 12, n: [12, 12, 12, 0], call: 'sheep', gap: [30, 90], shy: 6, size: 0.7 },
  deer: { name: 'Roe deer', de: 'Reh', latin: 'Capreolus capreolus', v: 0.9, run: 9, home: [MEADOW, LAWN], group: 3, n: [6, 6, 6, 8], shy: 32, size: 0.7, dusk: true, edge: true },
  fox: { name: 'Red fox', de: 'Rotfuchs', latin: 'Vulpes vulpes', v: 1.7, run: 8, home: [LAWN, MEADOW, WOOD], group: 1, n: [4, 4, 5, 5], shy: 18, size: 0.5, night: true },
  hedgehog: { name: 'Hedgehog', de: 'Igel', latin: 'Erinaceus europaeus', v: 0.35, home: [LAWN], group: 1, n: [8, 8, 8, 0], shy: 0, size: 0.3, night: true },
  squirrel: { name: 'Red squirrel', de: 'Eichhörnchen', latin: 'Sciurus vulgaris', v: 2.6, run: 5, home: [LAWN, WOOD], group: 1, n: [12, 12, 14, 8], shy: 9, size: 0.3, climbs: true },
  cat: { name: 'Cat', de: 'Hauskatze', latin: 'Felis catus', v: 0.8, run: 6, home: [LAWN], group: 1, n: [18, 18, 18, 12], call: 'cat', gap: [45, 150], shy: 0, size: 0.35, hunts: true },
};
