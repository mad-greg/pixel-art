/**
 * Default Plugin Manifest for Kilchberg Pixel-Art Diorama v15.0 Living Layer.
 * Registers all modular living-world plugins in deterministic priority order.
 */

import { createShorelinePlugin } from './shoreline.js?v=23.9';
import { createVesselsPlugin } from './vessels.js?v=23.9';
import { createWildlifePlugin } from './wildlife.js?v=23.9';
import { createWildlifeLandPlugin } from './wildlife_land.js?v=23.9';
import { createNaturePlugin } from './nature.js?v=23.9';
import { createFountainsPlugin } from './fountains.js?v=23.9';
import { createSeebadPlugin } from './seebad.js?v=23.9';
import { createTrafficPlugin } from './traffic.js?v=23.9';
import { createSportsPlugin } from './sports.js?v=23.9';
import { createRoadsterPlugin } from './roadster.js?v=23.9';
import { createSportsTeamsPlugin } from './sports_teams.js?v=23.9';
import { createPedestriansPlugin } from './pedestrians.js?v=23.9';
import { createMunicipalEventsPlugin } from './municipal_events.js?v=23.9';
import { createChristmasPlugin } from './christmas.js?v=23.9';
import { createRaebeliechtliPlugin } from './raebeliechtli.js?v=23.9';
import { createSamichlausPlugin } from './samichlaus.js?v=23.9';
import { createLakeEventsPlugin } from './lake_events.js?v=23.9';
import { createSleddingPlugin } from './sledding.js?v=23.9';
import { createSchwingetPlugin } from './schwinget.js?v=23.9';
import { createTrainsPlugin } from './trains.js?v=23.9';
import { createLandmarksPlugin } from './landmarks.js?v=23.9';
import { createEasterEggsBigPlugin } from './easter_eggs_big.js?v=23.9';
import { createMicroMagicPlugin } from './micro_magic.js?v=23.9';
import { createNightTalesPlugin } from './night_tales.js?v=23.9';
import { createNightLightsPlugin } from './night_lights.js?v=23.9';
import { createStreetLightingPlugin } from './street_lighting.js?v=23.9';
import { createAtmospherePlugin } from './atmosphere.js?v=23.9';
import { createWeatherPlugin } from './weather.js?v=23.9';

export function registerDefaultPlugins(engine) {
  if (!engine || typeof engine.register !== 'function') {
    throw new Error('registerDefaultPlugins: valid LivingEngine instance required');
  }
  const plugins = [
    createShorelinePlugin(),       // 10
    createVesselsPlugin(),         // 20
    createWildlifePlugin(),        // 25
    createWildlifeLandPlugin(),    // 26
    createFountainsPlugin(),       // 27
    createSeebadPlugin(),          // 28
    createTrafficPlugin(),         // 30
    createSportsPlugin(),          // 32
    createRoadsterPlugin(),        // 32
    createSportsTeamsPlugin(),     // 34
    createNaturePlugin(),          // 32
    createPedestriansPlugin(),     // 35
    createMunicipalEventsPlugin(), // 35
    createChristmasPlugin(),       // 36
    createRaebeliechtliPlugin(),   // 37
    createSamichlausPlugin(),      // 38
    createLakeEventsPlugin(),      // 39
    createSchwingetPlugin(),       // 38
    createSleddingPlugin(),        // 38
    createTrainsPlugin(),          // 40
    createLandmarksPlugin(),       // 40
    createEasterEggsBigPlugin(),   // 42
    createNightTalesPlugin(),      // 43
    createMicroMagicPlugin(),      // 44
    createNightLightsPlugin(),     // 45
    createStreetLightingPlugin(),  // 46
    createAtmospherePlugin(),      // 50
    createWeatherPlugin(),         // 60
  ];
  for (let i = 0; i < plugins.length; i++) {
    engine.register(plugins[i]);
  }
  return engine;
}
