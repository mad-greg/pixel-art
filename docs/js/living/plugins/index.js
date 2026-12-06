/**
 * Default Plugin Manifest for Kilchberg Pixel-Art Diorama v15.0 Living Layer.
 * Registers all 18 modular living-world plugins in deterministic priority order.
 */

import { createShorelinePlugin } from './shoreline.js';
import { createVesselsPlugin } from './vessels.js';
import { createWildlifePlugin } from './wildlife.js';
import { createWildlifeLandPlugin } from './wildlife_land.js';
import { createSeebadPlugin } from './seebad.js';
import { createTrafficPlugin } from './traffic.js';
import { createSportsPlugin } from './sports.js';
import { createLindenstrasse26Plugin } from './lindenstrasse_26.js';
import { createSportsTeamsPlugin } from './sports_teams.js';
import { createPedestriansPlugin } from './pedestrians.js';
import { createMunicipalEventsPlugin } from './municipal_events.js';
import { createTrainsPlugin } from './trains.js';
import { createLandmarksPlugin } from './landmarks.js';
import { createEasterEggsBigPlugin } from './easter_eggs_big.js';
import { createMicroMagicPlugin } from './micro_magic.js';
import { createNightLightsPlugin } from './night_lights.js';
import { createStreetLightingPlugin } from './street_lighting.js';
import { createAtmospherePlugin } from './atmosphere.js';
import { createWeatherPlugin } from './weather.js';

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
