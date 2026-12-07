/**
 * Default Plugin Manifest for Kilchberg Pixel-Art Diorama v15.0 Living Layer.
 * Registers all 18 modular living-world plugins in deterministic priority order.
 */

import { createShorelinePlugin } from './shoreline.js?v=16.10';
import { createVesselsPlugin } from './vessels.js?v=16.10';
import { createWildlifePlugin } from './wildlife.js?v=16.10';
import { createWildlifeLandPlugin } from './wildlife_land.js?v=16.10';
import { createSeebadPlugin } from './seebad.js?v=16.10';
import { createTrafficPlugin } from './traffic.js?v=16.10';
import { createSportsPlugin } from './sports.js?v=16.10';
import { createLindenstrasse26Plugin } from './lindenstrasse_26.js?v=16.10';
import { createSportsTeamsPlugin } from './sports_teams.js?v=16.10';
import { createPedestriansPlugin } from './pedestrians.js?v=16.10';
import { createMunicipalEventsPlugin } from './municipal_events.js?v=16.10';
import { createTrainsPlugin } from './trains.js?v=16.10';
import { createLandmarksPlugin } from './landmarks.js?v=16.10';
import { createEasterEggsBigPlugin } from './easter_eggs_big.js?v=16.10';
import { createMicroMagicPlugin } from './micro_magic.js?v=16.10';
import { createNightLightsPlugin } from './night_lights.js?v=16.10';
import { createStreetLightingPlugin } from './street_lighting.js?v=16.10';
import { createAtmospherePlugin } from './atmosphere.js?v=16.10';
import { createWeatherPlugin } from './weather.js?v=16.10';

export function registerDefaultPlugins(engine) {
  if (!engine || typeof engine.register !== 'function') {
    throw new Error('registerDefaultPlugins: valid LivingEngine instance required');
  }
  const plugins = [
    createShorelinePlugin(),       // 10
    createVesselsPlugin(),         // 20
    createWildlifePlugin(),        // 25
    createWildlifeLandPlugin(),    // 26
    createSeebadPlugin(),          // 28
    createTrafficPlugin(),         // 30
    createSportsPlugin(),          // 32
    createLindenstrasse26Plugin(), // 32
    createSportsTeamsPlugin(),     // 34
    createPedestriansPlugin(),     // 35
    createMunicipalEventsPlugin(), // 35
    createTrainsPlugin(),          // 40
    createLandmarksPlugin(),       // 40
    createEasterEggsBigPlugin(),   // 42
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
