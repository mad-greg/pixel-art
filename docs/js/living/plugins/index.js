/**
 * Default Plugin Manifest for Kilchberg Pixel-Art Diorama v15.0 Living Layer.
 * Registers all modular living-world plugins in deterministic priority order.
 */

import { createShorelinePlugin } from './shoreline.js?v=29.2';
import { createVesselsPlugin } from './vessels.js?v=29.2';
import { createWildlifePlugin } from './wildlife.js?v=29.2';
import { createWildlifeLandPlugin } from './wildlife_land.js?v=29.2';
import { createNaturePlugin } from './nature.js?v=29.2';
import { createFountainsPlugin } from './fountains.js?v=29.2';
import { createSeebadPlugin } from './seebad.js?v=29.2';
import { createParkBathingPlugin } from './park_bathing.js?v=29.2';
import { createTrafficPlugin } from './traffic.js?v=29.2';
import { createSportsPlugin } from './sports.js?v=29.2';
import { createRoadsterPlugin } from './roadster.js?v=29.2';
import { createSportsTeamsPlugin } from './sports_teams.js?v=29.2';
import { createPedestriansPlugin } from './pedestrians.js?v=29.2';
import { createMunicipalEventsPlugin } from './municipal_events.js?v=29.2';
import { createChristmasPlugin } from './christmas.js?v=29.2';
import { createRaebeliechtliPlugin } from './raebeliechtli.js?v=29.2';
import { createSamichlausPlugin } from './samichlaus.js?v=29.2';
import { createLakeEventsPlugin } from './lake_events.js?v=29.2';
import { createLakeCrossingPlugin } from './lake_crossing.js?v=29.2';
import { createRowingPlugin } from './rowing.js?v=29.2';
import { createSleddingPlugin } from './sledding.js?v=29.2';
import { createSchwingetPlugin } from './schwinget.js?v=29.2';
import { createDorffestPlugin } from './dorffest.js?v=29.2';
import { createSprintPlugin } from './sprint.js?v=29.2';
import { createTrainsPlugin } from './trains.js?v=29.2';
import { createLandmarksPlugin } from './landmarks.js?v=29.2';
import { createEasterEggsBigPlugin } from './easter_eggs_big.js?v=29.2';
import { createMicroMagicPlugin } from './micro_magic.js?v=29.2';
import { createNightTalesPlugin } from './night_tales.js?v=29.2';
import { createNightLightsPlugin } from './night_lights.js?v=29.2';
import { createStreetLightingPlugin } from './street_lighting.js?v=29.2';
import { createAtmospherePlugin } from './atmosphere.js?v=29.2';
import { createWeatherPlugin } from './weather.js?v=29.2';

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
