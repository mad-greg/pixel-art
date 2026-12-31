/**
 * Default Sports Venue Schedule Specifications for Kilchberg (ZH).
 *
 * Venue IDs align with `docs/data/kilchberg_animations.json`:
 *   - `ambient.vignettes.tc_kilchberg` (3 clay courts)
 *   - `ambient.vignettes.sportplatz_hochweid` (main FC Kilchberg pitch)
 *   - `network.extra_sports[]`:
 *       * `sports_lakeside_tennis`
 *       * `sports_hochweid_upper_football`
 *       * `sports_brunnenmoos_football`
 *       * `sports_brunnenmoos_multisport`
 *       * `sports_gemeindehaus_multisport`
 */

export const KILCHBERG_SPORTS_SCHEDULES = Object.freeze([
  Object.freeze({
    id: 'tc_kilchberg_court_0',
    venueId: 'tc_kilchberg',
    courtIndex: 0,
    name: 'TC Kilchberg · Clay Court 1 (Center)',
    sport: 'tennis',
    club: 'TC Kilchberg',
    floodlit: true,
    activeMonths: Object.freeze([4, 5, 6, 7, 8, 9, 10]),
    diurnal: Object.freeze({ day: true, sunset: true, night: true }),
    sessions: Object.freeze([
      Object.freeze({ days: Object.freeze([1, 2, 3, 4, 5]), startMin: 480, endMin: 1260, label: 'Club Singles & Interclub', intensity: 1.0 }),
      Object.freeze({ days: Object.freeze([0, 6]), startMin: 510, endMin: 1200, label: 'Weekend Club Tournament', intensity: 1.0 }),
    ]),
  }),

  Object.freeze({
    id: 'tc_kilchberg_court_1',
    venueId: 'tc_kilchberg',
    courtIndex: 1,
    name: 'TC Kilchberg · Clay Court 2',
    sport: 'tennis',
    club: 'TC Kilchberg',
    floodlit: true,
    activeMonths: Object.freeze([4, 5, 6, 7, 8, 9, 10]),
    diurnal: Object.freeze({ day: true, sunset: true, night: true }),
    sessions: Object.freeze([
      Object.freeze({ days: Object.freeze([1, 2, 3, 4, 5]), startMin: 510, endMin: 1230, label: 'Junior Coaching & Club Play', intensity: 0.95 }),
      Object.freeze({ days: Object.freeze([0, 6]), startMin: 540, endMin: 1170, label: 'Weekend Club Rally', intensity: 0.95 }),
    ]),
  }),

  Object.freeze({
    id: 'tc_kilchberg_court_2',
    venueId: 'tc_kilchberg',
    courtIndex: 2,
    name: 'TC Kilchberg · Clay Court 3',
    sport: 'tennis',
    club: 'TC Kilchberg',
    floodlit: false,
    activeMonths: Object.freeze([4, 5, 6, 7, 8, 9, 10]),
    diurnal: Object.freeze({ day: true, sunset: true, night: false }),
    sessions: Object.freeze([
      Object.freeze({ days: Object.freeze([0, 1, 2, 3, 4, 5, 6]), startMin: 540, endMin: 1170, label: 'Daylight Clay Court Play', intensity: 0.9 }),
    ]),
  }),

  Object.freeze({
    id: 'sports_lakeside_tennis',
    venueId: 'sports_lakeside_tennis',
    name: 'Kilchberg Lakeside Clay Court',
    sport: 'tennis',
    club: 'Lakeside Private Court',
    floodlit: false,
    activeMonths: Object.freeze([4, 5, 6, 7, 8, 9, 10]),
    diurnal: Object.freeze({ day: true, sunset: true, night: false }),
    sessions: Object.freeze([
      Object.freeze({ days: Object.freeze([0, 1, 2, 3, 4, 5, 6]), startMin: 540, endMin: 1140, label: 'Lakeside Singles Rally', intensity: 0.85 }),
    ]),
  }),

  Object.freeze({
    id: 'sportplatz_hochweid',
    venueId: 'sportplatz_hochweid',
    name: 'Sportplatz Hochweid · Main Pitch',
    sport: 'football',
    club: 'FC Kilchberg-Rüschlikon',
    floodlit: true,
    activeMonths: Object.freeze([3, 4, 5, 6, 7, 8, 9, 10, 11]),
    diurnal: Object.freeze({ day: true, sunset: true, night: true }),
    sessions: Object.freeze([
      Object.freeze({ days: Object.freeze([1, 2, 3, 4, 5]), startMin: 960, endMin: 1290, label: 'FC Kilchberg Evening Training', intensity: 1.0 }),
      Object.freeze({ days: Object.freeze([0, 6]), startMin: 600, endMin: 1140, label: 'Regional League Matchday', intensity: 1.0 }),
    ]),
  }),

  Object.freeze({
    id: 'sports_hochweid_upper_football',
    venueId: 'sports_hochweid_upper_football',
    name: 'Sportanlage Hochweid · Upper Pitch',
    sport: 'football',
    club: 'FC Kilchberg-Rüschlikon',
    floodlit: false,
    activeMonths: Object.freeze([3, 4, 5, 6, 7, 8, 9, 10, 11]),
    diurnal: Object.freeze({ day: true, sunset: true, night: false }),
    sessions: Object.freeze([
      Object.freeze({ days: Object.freeze([1, 2, 3, 4, 5]), startMin: 900, endMin: 1170, label: 'Youth Academy Scrimmage', intensity: 0.9 }),
      Object.freeze({ days: Object.freeze([0, 6]), startMin: 600, endMin: 1080, label: 'Junior Matches', intensity: 0.95 }),
    ]),
  }),

  Object.freeze({
    id: 'sports_brunnenmoos_football',
    venueId: 'sports_brunnenmoos_football',
    name: 'Schulhaus Brunnenmoos · Football Field',
    sport: 'football',
    club: 'Schule Kilchberg',
    floodlit: false,
    activeMonths: Object.freeze([3, 4, 5, 6, 7, 8, 9, 10, 11]),
    diurnal: Object.freeze({ day: true, sunset: true, night: false }),
    sessions: Object.freeze([
      Object.freeze({ days: Object.freeze([1, 2, 3, 4, 5]), startMin: 540, endMin: 720, requiresLessons: true, label: 'Morning School PE', intensity: 0.9 }),
      Object.freeze({ days: Object.freeze([1, 2, 4, 5]), startMin: 810, endMin: 945, requiresLessons: true, label: 'Afternoon School PE', intensity: 0.9 }),
      Object.freeze({ days: Object.freeze([3]), startMin: 810, endMin: 1080, pickup: true, label: 'Wednesday Afternoon Kickabout', intensity: 0.85 }),
      Object.freeze({ days: Object.freeze([1, 2, 4, 5]), startMin: 945, endMin: 1080, pickup: true, label: 'After-School Kickabout', intensity: 0.85 }),
      Object.freeze({ days: Object.freeze([0, 6]), startMin: 630, endMin: 1065, pickup: true, label: 'Neighbourhood Match', intensity: 0.85 }),
    ]),
  }),

  Object.freeze({
    id: 'sports_brunnenmoos_multisport',
    venueId: 'sports_brunnenmoos_multisport',
    name: 'Schulhaus Brunnenmoos · Multisport Court',
    sport: 'multisport',
    club: 'Schule Kilchberg',
    floodlit: false,
    activeMonths: Object.freeze([3, 4, 5, 6, 7, 8, 9, 10, 11]),
    diurnal: Object.freeze({ day: true, sunset: true, night: false }),
    sessions: Object.freeze([
      Object.freeze({ days: Object.freeze([1, 2, 3, 4, 5]), startMin: 540, endMin: 720, requiresLessons: true, label: 'Morning Recess & PE', intensity: 0.9 }),
      Object.freeze({ days: Object.freeze([1, 2, 4, 5]), startMin: 810, endMin: 945, requiresLessons: true, label: 'Afternoon Recess & PE', intensity: 0.9 }),
      Object.freeze({ days: Object.freeze([3]), startMin: 810, endMin: 1080, pickup: true, label: 'Wednesday Afternoon 4v4', intensity: 0.8 }),
      Object.freeze({ days: Object.freeze([1, 2, 4, 5]), startMin: 945, endMin: 1080, pickup: true, label: 'After-School 4v4 Court Games', intensity: 0.8 }),
      Object.freeze({ days: Object.freeze([0, 6]), startMin: 630, endMin: 1065, pickup: true, label: 'Weekend 4v4 Pickup', intensity: 0.8 }),
    ]),
  }),

  Object.freeze({
    id: 'sports_gemeindehaus_multisport',
    venueId: 'sports_gemeindehaus_multisport',
    name: 'Schulhaus Alte Landstrasse · Multisport Court',
    sport: 'multisport',
    club: 'Schule Kilchberg',
    floodlit: false,
    activeMonths: Object.freeze([3, 4, 5, 6, 7, 8, 9, 10, 11]),
    diurnal: Object.freeze({ day: true, sunset: true, night: false }),
    sessions: Object.freeze([
      Object.freeze({ days: Object.freeze([1, 2, 3, 4, 5]), startMin: 540, endMin: 720, requiresLessons: true, label: 'Morning Village School Recess', intensity: 0.9 }),
      Object.freeze({ days: Object.freeze([1, 2, 4, 5]), startMin: 810, endMin: 945, requiresLessons: true, label: 'Afternoon Village School Sport', intensity: 0.9 }),
      Object.freeze({ days: Object.freeze([3]), startMin: 810, endMin: 1080, pickup: true, label: 'Wednesday Afternoon Pickup', intensity: 0.8 }),
      Object.freeze({ days: Object.freeze([1, 2, 4, 5]), startMin: 945, endMin: 1080, pickup: true, label: 'After-School Pickup', intensity: 0.8 }),
      Object.freeze({ days: Object.freeze([0, 6]), startMin: 630, endMin: 1065, pickup: true, label: 'Weekend Village Court', intensity: 0.8 }),
    ]),
  }),
]);
