/**
 * Default Plugin Manifest for Kilchberg Pixel-Art Diorama v15.0 Living Layer.
 * Registers all modular living-world plugins in deterministic priority order.
 */

import { createShorelinePlugin } from './shoreline.js?v=33.14';
import { createVesselsPlugin } from './vessels.js?v=33.14';
import { createWildlifePlugin } from './wildlife.js?v=33.14';
import { createWildlifeLandPlugin } from './wildlife_land.js?v=33.14';
import { createNaturePlugin } from './nature.js?v=33.14';
import { createFountainsPlugin } from './fountains.js?v=33.14';
import { createSeebadPlugin } from './seebad.js?v=33.14';
import { createParkBathingPlugin } from './park_bathing.js?v=33.14';
import { createTrafficPlugin } from './traffic.js?v=33.14';
import { createSportsPlugin } from './sports.js?v=33.14';
import { createRoadsterPlugin } from './roadster.js?v=33.14';
import { createSportsTeamsPlugin } from './sports_teams.js?v=33.14';
import { createPedestriansPlugin } from './pedestrians.js?v=33.14';
import { createMunicipalEventsPlugin } from './municipal_events.js?v=33.14';
import { createChristmasPlugin } from './christmas.js?v=33.14';
import { createRaebeliechtliPlugin } from './raebeliechtli.js?v=33.14';
import { createSamichlausPlugin } from './samichlaus.js?v=33.14';
import { createLakeEventsPlugin } from './lake_events.js?v=33.14';
import { createLakeCrossingPlugin } from './lake_crossing.js?v=33.14';
import { createRowingPlugin } from './rowing.js?v=33.14';
import { createSleddingPlugin } from './sledding.js?v=33.14';
import { createSchwingetPlugin } from './schwinget.js?v=33.14';
import { createDorffestPlugin } from './dorffest.js?v=33.14';
import { createSprintPlugin } from './sprint.js?v=33.14';
import { createTrainsPlugin } from './trains.js?v=33.14';
import { createLandmarksPlugin } from './landmarks.js?v=33.14';
import { createEasterEggsBigPlugin } from './easter_eggs_big.js?v=33.14';
import { createMicroMagicPlugin } from './micro_magic.js?v=33.14';
import { createNightTalesPlugin } from './night_tales.js?v=33.14';
import { createNightLightsPlugin } from './night_lights.js?v=33.14';
import { createStreetLightingPlugin } from './street_lighting.js?v=33.14';
import { createAtmospherePlugin } from './atmosphere.js?v=33.14';
import { createWeatherPlugin } from './weather.js?v=33.14';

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
    createParkBathingPlugin(),     // 29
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
    createLakeCrossingPlugin(),    // 39
    createRowingPlugin(),          // 39
    createSchwingetPlugin(),       // 38
    createDorffestPlugin(),        // 38
    createSprintPlugin(),          // 38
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
