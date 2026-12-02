/**
 * Declarative Swiss Post (Die Post) Delivery Route Specifications for Kilchberg ZH (8802).
 *
 * All 5 routes start and finish at `poi_post_kilchberg` (Post Filiale 8802, Bahnhofstrasse 3)
 * and operate Monday–Saturday (activeDays: [1, 2, 3, 4, 5, 6]; no Sunday delivery per Swiss law).
 * Every waypoint `poiId` references a verified POI in `kilchberg_animations.json` or `kilchberg_places.json`.
 */

const ACTIVE_MON_SAT = Object.freeze([1, 2, 3, 4, 5, 6]);
const LETTER_WINDOWS = Object.freeze([
  Object.freeze({ startMin: 450, endMin: 720, days: Object.freeze([1, 2, 3, 4, 5]) }),
  Object.freeze({ startMin: 510, endMin: 720, days: Object.freeze([6]) }),
]);
const PARCEL_WINDOWS = Object.freeze([
  Object.freeze({ startMin: 510, endMin: 780 }),
  Object.freeze({ startMin: 930, endMin: 1020 }),
]);

export const SWISS_POST_KILCHBERG_ROUTES = Object.freeze([
  Object.freeze({
    id: 'post_letter_lakeside',
    name: 'Die Post 8802 · Letter Tour Lakeside & Bendlikon',
    operator: 'Die Post',
    vehicleType: 'post_scooter',
    color: '#ffcc00',
    sector: 'Lakeside & Bendlikon',
    depotPoi: 'poi_post_kilchberg',
    activeDays: ACTIVE_MON_SAT,
    weekdayWindow: Object.freeze({ startMin: 450, endMin: 720 }),
    saturdayWindow: Object.freeze({ startMin: 510, endMin: 720 }),
    windows: LETTER_WINDOWS,
    waypoints: Object.freeze([
      Object.freeze({ poiId: 'poi_post_kilchberg', label: 'Post Filiale 8802 (Departure)', dwellSec: 6 }),
      Object.freeze({ poiId: 'poi_res_bendlikon', label: 'Bendlikon Quartier', dwellSec: 8 }),
      Object.freeze({ poiId: 'poi_bendlikon_pier', label: 'Badweg & Bendlikon Pier', dwellSec: 6 }),
      Object.freeze({ poiId: 'poi_navillepark', label: 'Seestrasse / Navillepark', dwellSec: 7 }),
      Object.freeze({ poiId: 'poi_cafe_chez_fritz', label: 'Seestrasse 195b (Chez Fritz)', dwellSec: 7 }),
      Object.freeze({ poiId: 'poi_res_schooren', label: 'Schooren Quartier', dwellSec: 9 }),
      Object.freeze({ poiId: 'poi_morfanlage', label: 'Morfanlage / Seestrasse', dwellSec: 7 }),
      Object.freeze({ poiId: 'poi_res_moenchhof', label: 'Mönchhof Quartier', dwellSec: 9 }),
      Object.freeze({ poiId: 'poi_res_horn', label: 'Horn / Seestrasse Nord', dwellSec: 8 }),
      Object.freeze({ poiId: 'poi_post_kilchberg', label: 'Post Filiale 8802 (Return)', dwellSec: 6 }),
    ]),
  }),

  Object.freeze({
    id: 'post_letter_village',
    name: 'Die Post 8802 · Letter Tour Village & Schwelle',
    operator: 'Die Post',
    vehicleType: 'post_scooter',
    color: '#ffcc00',
    sector: 'Village & Schwelle',
    depotPoi: 'poi_post_kilchberg',
    activeDays: ACTIVE_MON_SAT,
    weekdayWindow: Object.freeze({ startMin: 450, endMin: 720 }),
    saturdayWindow: Object.freeze({ startMin: 510, endMin: 720 }),
    windows: LETTER_WINDOWS,
    waypoints: Object.freeze([
      Object.freeze({ poiId: 'poi_post_kilchberg', label: 'Post Filiale 8802 (Departure)', dwellSec: 6 }),
      Object.freeze({ poiId: 'poi_schulhaus_dorf', label: 'Dorfstrasse / Schulhaus Dorf', dwellSec: 7 }),
      Object.freeze({ poiId: 'poi_bakery_dorf', label: 'Dorfplatz / Weihersteig', dwellSec: 7 }),
      Object.freeze({ poiId: 'poi_res_schwelle', label: 'Schwelle Quartier', dwellSec: 9 }),
      Object.freeze({ poiId: 'poi_cf_meyer_haus', label: 'Alte Landstrasse 170 (C.F. Meyer)', dwellSec: 6 }),
      Object.freeze({ poiId: 'poi_schulhaus_alte_landstr', label: 'Alte Landstrasse 120', dwellSec: 7 }),
      Object.freeze({ poiId: 'poi_gemeindehaus', label: 'Gemeindehaus Kilchberg', dwellSec: 8 }),
      Object.freeze({ poiId: 'poi_sanatorium', label: 'Sanatorium Kilchberg', dwellSec: 8 }),
      Object.freeze({ poiId: 'poi_res_boendler', label: 'Böndler Quartier', dwellSec: 9 }),
      Object.freeze({ poiId: 'poi_post_kilchberg', label: 'Post Filiale 8802 (Return)', dwellSec: 6 }),
    ]),
  }),

  Object.freeze({
    id: 'post_letter_hilltop',
    name: 'Die Post 8802 · Letter Tour Hilltop & Stocken',
    operator: 'Die Post',
    vehicleType: 'post_scooter',
    color: '#ffcc00',
    sector: 'Hilltop & Stocken',
    depotPoi: 'poi_post_kilchberg',
    activeDays: ACTIVE_MON_SAT,
    weekdayWindow: Object.freeze({ startMin: 450, endMin: 720 }),
    saturdayWindow: Object.freeze({ startMin: 510, endMin: 720 }),
    windows: LETTER_WINDOWS,
    waypoints: Object.freeze([
      Object.freeze({ poiId: 'poi_post_kilchberg', label: 'Post Filiale 8802 (Departure)', dwellSec: 6 }),
      Object.freeze({ poiId: 'poi_res_stocken', label: 'Stocken Quartier', dwellSec: 9 }),
      Object.freeze({ poiId: 'poi_stockengut', label: 'Uf Stocken 86.1 (Stockengut)', dwellSec: 7 }),
      Object.freeze({ poiId: 'poi_res_im_breitloo', label: 'Im Breitloo Quartier', dwellSec: 9 }),
      Object.freeze({ poiId: 'poi_hallenbad_hochweid', label: 'Hochweidstrasse / Hallenbad', dwellSec: 7 }),
      Object.freeze({ poiId: 'poi_res_lebern', label: 'Lebern Quartier', dwellSec: 9 }),
      Object.freeze({ poiId: 'poi_kirche', label: 'Reformierte Kirche / Kirchenweg', dwellSec: 7 }),
      Object.freeze({ poiId: 'poi_st_elisabeth', label: 'St. Elisabeth Quartier', dwellSec: 7 }),
      Object.freeze({ poiId: 'poi_schulhaus_brunnenmoos', label: 'Brunnenmoos / Schulhaus', dwellSec: 8 }),
      Object.freeze({ poiId: 'poi_post_kilchberg', label: 'Post Filiale 8802 (Return)', dwellSec: 6 }),
    ]),
  }),

  Object.freeze({
    id: 'post_parcel_commercial',
    name: 'Die Post 8802 · Parcel Van Commercial & Village',
    operator: 'Die Post',
    vehicleType: 'post_van',
    color: '#ffcc00',
    sector: 'Commercial & Village Parcels',
    depotPoi: 'poi_post_kilchberg',
    activeDays: ACTIVE_MON_SAT,
    windows: PARCEL_WINDOWS,
    waypoints: Object.freeze([
      Object.freeze({ poiId: 'poi_post_kilchberg', label: 'Post Filiale 8802 (Loading)', dwellSec: 10 }),
      Object.freeze({ poiId: 'poi_coop_kilchberg', label: 'Coop Kilchberg (Bahnhofstrasse 11)', dwellSec: 12 }),
      Object.freeze({ poiId: 'poi_lindt_plaza', label: 'Lindt & Sprüngli (Schokoladenplatz)', dwellSec: 12 }),
      Object.freeze({ poiId: 'poi_cafe_chez_fritz', label: 'Chez Fritz (Seestrasse 195b)', dwellSec: 8 }),
      Object.freeze({ poiId: 'poi_bakery_dorf', label: 'Dorfplatz / Bäckerei', dwellSec: 9 }),
      Object.freeze({ poiId: 'poi_gemeindehaus', label: 'Gemeindehaus Kilchberg', dwellSec: 10 }),
      Object.freeze({ poiId: 'poi_sanatorium', label: 'Sanatorium Kilchberg', dwellSec: 12 }),
      Object.freeze({ poiId: 'poi_stockengut', label: 'Stockengut Hofladen', dwellSec: 9 }),
      Object.freeze({ poiId: 'poi_post_kilchberg', label: 'Post Filiale 8802 (Return)', dwellSec: 10 }),
    ]),
  }),

  Object.freeze({
    id: 'post_parcel_residential',
    name: 'Die Post 8802 · Parcel Van Hillside Residential',
    operator: 'Die Post',
    vehicleType: 'post_van',
    color: '#ffcc00',
    sector: 'Hillside Residential Parcels',
    depotPoi: 'poi_post_kilchberg',
    activeDays: ACTIVE_MON_SAT,
    windows: PARCEL_WINDOWS,
    waypoints: Object.freeze([
      Object.freeze({ poiId: 'poi_post_kilchberg', label: 'Post Filiale 8802 (Loading)', dwellSec: 10 }),
      Object.freeze({ poiId: 'poi_res_bendlikon', label: 'Bendlikon Residential', dwellSec: 10 }),
      Object.freeze({ poiId: 'poi_res_schooren', label: 'Schooren Residential', dwellSec: 10 }),
      Object.freeze({ poiId: 'poi_res_boendler', label: 'Böndler Residential', dwellSec: 10 }),
      Object.freeze({ poiId: 'poi_campus_kilchberg', label: 'Campus Kilchberg', dwellSec: 9 }),
      Object.freeze({ poiId: 'poi_tc_kilchberg', label: 'Villa Spinnergut / Tüchel', dwellSec: 8 }),
      Object.freeze({ poiId: 'poi_res_lebern', label: 'Lebern Residential', dwellSec: 10 }),
      Object.freeze({ poiId: 'poi_res_stocken', label: 'Stocken Residential', dwellSec: 10 }),
      Object.freeze({ poiId: 'poi_res_im_breitloo', label: 'Im Breitloo Residential', dwellSec: 10 }),
      Object.freeze({ poiId: 'poi_res_moenchhof', label: 'Mönchhof Residential', dwellSec: 10 }),
      Object.freeze({ poiId: 'poi_res_horn', label: 'Horn Residential', dwellSec: 10 }),
      Object.freeze({ poiId: 'poi_post_kilchberg', label: 'Post Filiale 8802 (Return)', dwellSec: 10 }),
    ]),
  }),
]);
