/**
 * Default Plugin Manifest for Kilchberg Pixel-Art Diorama v15.0 Living Layer.
 * Registers all 18 modular living-world plugins in deterministic priority order.
 */

import { createShorelinePlugin } from './shoreline.js?v=17.4';
import { createVesselsPlugin } from './vessels.js?v=17.4';
import { createWildlifePlugin } from './wildlife.js?v=17.4';
import { createWildlifeLandPlugin } from './wildlife_land.js?v=17.4';
import { createSeebadPlugin } from './seebad.js?v=17.4';
import { createTrafficPlugin } from './traffic.js?v=17.4';
import { createSportsPlugin } from './sports.js?v=17.4';
import { createLindenstrasse26Plugin } from './lindenstrasse_26.js?v=17.4';
import { createSportsTeamsPlugin } from './sports_teams.js?v=17.4';
import { createPedestriansPlugin } from './pedestrians.js?v=17.4';
import { createMunicipalEventsPlugin } from './municipal_events.js?v=17.4';
import { createTrainsPlugin } from './trains.js?v=17.4';
import { createLandmarksPlugin } from './landmarks.js?v=17.4';
import { createEasterEggsBigPlugin } from './easter_eggs_big.js?v=17.4';
import { createMicroMagicPlugin } from './micro_magic.js?v=17.4';
import { createNightLightsPlugin } from './night_lights.js?v=17.4';
import { createStreetLightingPlugin } from './street_lighting.js?v=17.4';
import { createAtmospherePlugin } from './atmosphere.js?v=17.4';
import { createWeatherPlugin } from './weather.js?v=17.4';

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
