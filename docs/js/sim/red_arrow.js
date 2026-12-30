/**
 * The Churchill Red Arrow (RAe 4/8 1021, built in 1939): when it passes Kilchberg.
 *
 * Winston Churchill travelled through Switzerland in it in September 1946; on 19 September he gave his speech at the university in Zürich. SBB still runs it for
 * round trips with a meal: Zürich, Thalwil, Pfäffikon, Rapperswil, Bollingen and the same way back, so it passes here twice. In the diorama it does so every year on
 * the day of the speech, at noon and in the evening, between the S-Bahn trains and without a stop. The minutes are made up.
 */
export const isArrowDay = (c) => !!c && c.month === 9 && c.dayOfMonth === 19;

const STORY = 'This train was built in 1939 for the national exhibition. In September 1946 Winston Churchill travelled through Switzerland in it, and on 19 September he told the students in Zürich that Europe must unite. Since then people call it the Churchill Arrow. SBB still runs it for round trips with a meal along Lake Zurich, and on the way it passes Kilchberg twice.';
const pass = (id, south, name, minute, hours) => Object.freeze({
  id, line: 'Red Arrow', operator: 'SBB', name, egg: 'red_arrow', story: STORY, origin: south ? 'Zürich HB' : 'Rapperswil', destination: south ? 'Rapperswil' : 'Zürich HB',
  trackId: south ? 'gleis_1_se' : 'gleis_2_nw', trackRank: south ? 1 : 0, animTrackId: south ? 'sbb_s8_south' : 'sbb_ic_north',
  rollingStock: 'red_arrow', carriages: 2, bodyM: 23.0, pitchM: 23.2, stops: Object.freeze([]),
  timetable: Object.freeze({ mode: 'clock_minutes', minutesPastHour: Object.freeze([minute]), hours: Object.freeze(hours) }), periodicFallback: Object.freeze({ speedMps: 19 }),
});

export const ARROWS = Object.freeze([
  pass('red_arrow_south', true, 'Churchill Red Arrow', 12, [12, 19]),
  pass('red_arrow_north', false, 'Churchill Red Arrow', 16, [14, 21]),
]);
