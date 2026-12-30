/**
 * The Kilchberg album: a stamp for everything hidden in the diorama. Something is found by tapping it; what cannot be tapped (fireworks,
 * shooting stars) by being there while it happens. The album stays in this browser and is sent nowhere.
 */
import { weekStart } from '../town/calendar.js?v=28.2';

const KEY = 'kilchberg.album';

// ---- drawing: every stamp is a small picture of 40 x 40 made of a few shapes --------------------------------------------------------------------------------
const r = (x, y, w, h, c, o = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}" ${o}/>`;
const c = (x, y, q, col, o = '') => `<circle cx="${x}" cy="${y}" r="${q}" fill="${col}" ${o}/>`;
const e = (x, y, a, b, col, o = '') => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${col}" ${o}/>`;
const p = (d, col, o = '') => `<path d="${d}" fill="${col}" ${o}/>`;
const l = (d, col, w = 1, o = '') => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${o}/>`;
const sky = (col) => r(0, 0, 40, 40, col);
const lake = (y, col = '#3f7fa8') => r(0, y, 40, 40 - y, col) + l(`M3 ${y + 5}h7M19 ${y + 8}h8M31 ${y + 4}h5M8 ${y + 11}h6`, 'rgba(255,255,255,.35)', 0.8);
const alps = (y, col, snow) => p(`M0 ${y}L6 ${y - 6}L11 ${y - 2}L18 ${y - 9}L25 ${y - 3}L31 ${y - 8}L40 ${y}Z`, col) + (snow ? p(`M18 ${y - 9}L15 ${y - 6}L18 ${y - 5}L21 ${y - 6.4}ZM31 ${y - 8}L28.6 ${y - 5.6}L31 ${y - 5}L33.6 ${y - 6}Z`, snow) : '');
const stars = (list) => list.map(([x, y]) => c(x, y, 0.55, '#fff7d6')).join('');
const NIGHT = stars([[5, 6], [12, 3], [20, 8], [29, 4], [35, 10], [9, 13], [33, 17]]);
const moon = (x, y, q = 4) => c(x, y, q, '#fdf0bf') + c(x + q * 0.35, y - q * 0.25, q * 0.18, '#e6d290');
const person = (x, y, coat, o = {}) => (o.back || '') + r(x - 1.9, y - 4.6, 1.5, 4.6, o.legs || '#2b3342') + r(x + 0.4, y - 4.6, 1.5, 4.6, o.legs || '#2b3342') + p(`M${x - 2.8} ${y - 4}L${x - 2.1} ${y - 10.4}Q${x} ${y - 11.6} ${x + 2.1} ${y - 10.4}L${x + 2.8} ${y - 4}Z`, coat) + c(x, y - 13, 2.2, o.skin || '#efc39d') + (o.hat || p(`M${x - 2.3} ${y - 13.2}a2.3 2.3 0 0 1 4.6 0Z`, o.hair || '#4a3324'));
const burst = (x, y, q, col) => l(Array.from({ length: 10 }, (_, i) => { const a = i * 0.6283; return `M${(x + Math.cos(a) * q * 0.35).toFixed(1)} ${(y + Math.sin(a) * q * 0.35).toFixed(1)}L${(x + Math.cos(a) * q).toFixed(1)} ${(y + Math.sin(a) * q).toFixed(1)}`; }).join(''), col, 1.1) + c(x, y, 1, '#fff');
const flakes = [[5, 7], [13, 4], [22, 9], [31, 5], [36, 14], [8, 17], [28, 19]].map(([x, y]) => c(x, y, 0.8, '#fff')).join('');

const ART = {
  minerva: () => sky('#cfe3ea') + alps(20, '#9db8c4', '#f4fafb') + lake(24, '#4f8aa6') + p('M5 25h30l-3 5H9Z', '#20262e') + r(6, 24, 28, 1.6, '#f1e6cf') + r(18.4, 9, 3, 15, '#2a2d33') + r(18.4, 11, 3, 1.6, '#b8423a') + l('M10 24V11M30 24V12M10 12L19 20', '#6b4a2f', 1) + p('M25 24a5 5 0 0 1 10 0Z', '#d9c69c', 'transform="translate(-6 1.4)"') + p('M20 8q3-5 8-4t8-3q-1 6-8 6t-7 2Z', '#8f969c', 'opacity=".8"'),
  research_boat: () => sky('#bfe0ee') + alps(19, '#93b3c4', '#fff') + lake(23, '#3a86ab') + p('M7 24h26l-4 5H10Z', '#e9eef1') + r(9, 26, 21, 1.2, '#d8892e') + r(12, 17, 9, 7, '#f7fafb') + r(13.2, 18.4, 2.6, 2.6, '#3c637c') + r(17, 18.4, 2.6, 2.6, '#3c637c') + l('M27 24V13l5 3v14', '#596772', 1.1) + r(30.6, 29, 2.8, 5, '#c7ced3') + r(31.2, 27.6, 1.6, 1.4, '#596772'),
  schwinget: () => sky('#a9d7ee') + p('M0 22Q12 14 22 19T40 17V40H0Z', '#6fae55') + e(20, 32, 17, 6.4, '#d9b172') + e(20, 32, 14, 4.8, '#e6c48a') + person(15, 32, '#f3f5f6', { legs: '#c79a5b' }) + person(24.5, 32, '#7aa6cf', { legs: '#c79a5b', hair: '#a5763c' }) + l('M16.6 23L23.0 26M16.4 26.4L23 23.6', '#efc39d', 1.7) + r(4, 9, 0.9, 13, '#6b4a2f') + r(4.9, 9, 6.4, 6.4, '#d8302f') + r(7.4, 10.2, 1.4, 4, '#fff') + r(6.1, 11.5, 4, 1.4, '#fff'),
  meyer_lamp: () => sky('#18233f') + NIGHT + r(0, 34, 40, 6, '#1d2b2a') + r(7, 12, 18, 23, '#cbb99a') + p('M5 13L16 4L27 13Z', '#6d4a3a') + r(12, 17, 8, 10, '#ffcf6b') + l('M16 17v10M12 22h8', '#7a5a35', 0.9) + p('M24 17l4-2 1 2.6 4-1.4-3 3.4-4.6.6Z', '#fffaf0') + p('M30 9l3-1.8 1 2 3.4-1-2.6 2.8-3.8.4Z', '#fffaf0') + p('M20 9.6l2.6-1.4.8 1.6 2.8-.8-2 2.2-3 .4Z', '#fffaf0'),
  plater: () => sky('#141d38') + NIGHT + moon(6.5, 8, 4) + p('M0 31Q20 25 40 31V40H0Z', '#26382f') + l('M28.6 36V5', '#b9a27a', 0.9) + p('M28.6 5.4q3.6-1.8 5.4 0t5 0v4.4q-3 1.6-5 0t-5.4 0Z', '#f6f6f4') + p('M28.6 9.8q3.6-1.8 5.4 0t5 0v4.4q-3 1.6-5 0t-5.4 0Z', '#d4213d') + p('M12.6 37L14.8 21.4Q19 18.6 23.2 21.4L25.6 37Z', '#c3d2ea', 'opacity=".9"') + p('M14.6 27.4h9.2l.3 2.2h-9.8Z', '#d9b95c') + l('M23 22.8L28.4 24.6', '#c3d2ea', 2.2) + p('M14.4 21.8Q19 17.6 23.6 21.8L22 24Q19 21.6 16 24Z', '#8d9cba') + c(19, 16.4, 3.2, '#e9e4ea') + l('M17 18q2 1.2 4 0', '#ffffff', 1) + p('M15.2 14.2L14.4 10.8L19 9.2L23.6 10.8L22.8 14.2Z', '#aebfdd') + p('M22.4 11.4q3.4-3 2-6.4q-3.6 2-2 6.4Z', '#ffffff'),
  giacometti: () => sky('#101935') + stars([[5, 6], [34, 5], [36, 14]]) + r(0, 29, 40, 11, '#dfe8f4') + p('M9 30V14Q20 2 31 14V30Z', '#8d8a86') + p('M13 28V15q2.4-4.6 4.8 0V28Z', '#2f6fd0') + p('M18.4 28V12q1.9-4 3.8 0V28Z', '#d5452f') + p('M23.0 28V15q2.4-4.6 4.6 0V28Z', '#e7b03a') + p('M13 30h4.8l-4 9H6Z', '#6f9be0', 'opacity=".75"') + p('M18.4 30h3.8l1 9h-6Z', '#ea8a78', 'opacity=".75"') + p('M23.0 30h4.6l6.6 9h-7Z', '#f2cf7c', 'opacity=".8"'),
  samichlaus: () => sky('#17233f') + flakes + r(0, 34, 40, 6, '#e9eff7') + p('M5 34L8 19Q11.6 16.6 15.2 19L18 34Z', '#c2272d') + r(10.6, 19, 2, 15, '#f7f3ea') + c(11.6, 15, 3, '#efc39d') + p('M8.6 16q3 7 6 0l-.4 5.4q-2.6 2.4-5.2 0Z', '#fff') + p('M8.4 13L11.6 5.4L14.8 13Z', '#c2272d') + r(11, 8, 1.2, 4, '#f0c95a') + l('M19.6 34V12q0-3 2.6-3t1.4 3', '#f0c95a', 1.2) + p('M25 26h9l2-6 2 .6-1 5.4-1 1V34h-1.6v-4h-7V34H25.8Z', '#8b8791') + p('M35.4 20.4l.4-4 1.2 3.6 1.6-2.8-.4 4Z', '#8b8791') + e(29, 25, 3.8, 2.6, '#b98a4c'),
  bells: () => sky('#cfe6f2') + p('M0 33Q20 27 40 33V40H0Z', '#7cb45e') + r(14, 14, 12, 21, '#b9b2a4') + p('M13 14L20 1L27 14Z', '#8a5b3f') + r(16.6, 17, 6.8, 7, '#3c3a3c') + p('M18 23q.2-5 2-5t2 5Z', '#d9a63c') + c(20, 23.4, 0.8, '#8a6420') + l('M11 17q-3 3.5 0 7M8 15q-4.6 5.5 0 11M29 17q3 3.5 0 7M32 15q4.6 5.5 0 11', '#d9a63c', 1.2),
  thomas_mann: () => sky('#c98c6b') + e(20, 16, 26, 6, '#e9b98c') + p('M0 26Q20 21 40 26V40H0Z', '#5f6a55') + r(29, 11, 5, 17, '#8f8577') + p('M28.4 11L31.5 2.5L34.6 11Z', '#5d4436') + person(16, 35, '#4b4f5a', { legs: '#33363f', hat: r(12.6, 20.2, 6.8, 1, '#3a3d46') + p('M13.8 20.4v-2.6q2.2-1 4.4 0v2.6Z', '#3a3d46') }) + l('M19.6 27.4V35', '#7a5230', 1.1) + r(0, 34, 40, 6, 'rgba(236,228,220,.55)'),
  national_day: () => sky('#0f1732') + burst(12, 12, 8, '#ff5a4d') + burst(28, 9, 7, '#ffd25e') + burst(25, 21, 5, '#fff3ea') + lake(29, '#1b2f55') + l('M12 31v5M28 32v5', 'rgba(255,140,110,.6)', 1.4) + r(3, 21, 0.9, 9, '#c9cdd6') + r(3.9, 21, 5, 5, '#d8302f') + r(5.9, 22, 1, 3, '#fff') + r(4.9, 23, 3, 1, '#fff'),
  new_year: () => sky('#101734') + burst(20, 13, 10, '#8fd3ff') + burst(8, 9, 5, '#ffd25e') + burst(33, 10, 5, '#c79bff') + r(0, 31, 40, 9, '#e6edf6') + r(6, 24, 7, 8, '#4a5474') + r(16, 21, 8, 11, '#5b6688') + r(27, 25, 7, 7, '#4a5474') + p('M5 24l4.5-4 4.5 4ZM15 21l5-4.6 5 4.6ZM26 25l4.5-4 4.5 4Z', '#f3f7fc') + [[8, 27], [18, 25], [21, 28], [30, 28]].map(([x, y]) => r(x, y, 1.6, 1.8, '#ffd36a')).join(''),
  raebeliechtli: () => sky('#1a2142') + NIGHT + r(0, 34, 40, 6, '#2b3140') + e(20, 21, 9.5, 9, '#7a3f86') + p('M11 23.5q9 8 18 0q-2 7-9 7t-9-7Z', '#efe3d8') + p('M20 15.5l1.5 3.4 3.7.4-2.8 2.5.8 3.6-3.2-1.9-3.2 1.9.8-3.6-2.8-2.5 3.7-.4Z', '#ffd062') + l('M12 14L20 4L28 14', '#d9d4c4', 0.9) + l('M17 12q3-4 6 0', '#6fa04e', 2),
  chlausmarkt: () => sky('#1b2747') + flakes + r(0, 33, 40, 7, '#e6edf6') + r(7, 21, 26, 13, '#7c5436') + r(9, 22.5, 22, 6, '#ffcf73') + p('M5 21L9 13H31L35 21Z', '#c2272d') + p('M9.2 21L12 13h4.4L15 21ZM20 21V13h4.4L26.4 21Z', '#f7f3ea') + r(12, 25, 3, 3.5, '#a5432c') + r(18, 26, 5, 2.5, '#8b5a2b') + r(26, 25, 2.6, 3.5, '#3e7b4a') + l('M4 12q8 5 16 0t16 0', '#8a7a5a', 0.7) + [[8, 13.8], [14, 13.9], [26, 10.4], [32, 10.4]].map(([x, y]) => c(x, y, 1, '#ffe08a')).join(''),
  ducklings: () => sky('#f4d9b0') + lake(17, '#6ea9b5') + p('M4 25q6-1 8-1 0-6 4-6 3.6 0 3.6 3.2L22 22l-2.4 1.4Q20 30 12 30T4 25Z', '#8a6a48') + c(17, 20.5, 0.6, '#1c1a18') + [[26, 27], [32, 29], [37, 31]].map(([x, y]) => e(x, y + 1.5, 2.6, 1.7, '#f0c541') + c(x - 1.8, y - 0.6, 1.5, '#f0c541') + p(`M${x - 3.2} ${y - 0.8}l-1.3.6 1.3.5Z`, '#d97a2b')).join(''),
  snowball: () => sky('#b9d4ec') + flakes + r(0, 31, 40, 9, '#f3f8fd') + person(10, 34, '#c2432f', { hat: p('M7.6 21a2.4 2.6 0 0 1 4.8 0Z', '#2f6fb0') }) + person(31, 34, '#2f7f62', { hat: p('M28.6 21a2.4 2.6 0 0 1 4.8 0Z', '#d9a63c') }) + l('M12 25L16 21M29 25L25.5 22', '#efc39d', 1.6) + c(20.5, 15, 2, '#fff', 'stroke="#9bb8d4" stroke-width=".6"') + c(25, 26, 1.5, '#fff', 'stroke="#9bb8d4" stroke-width=".6"'),
  sledding: () => sky('#bcd8ee') + flakes + p('M0 12L40 33V40H0Z', '#f4f9fd') + l('M12 22.5L28 30.9q3 1.4 3-1.4', '#8a5a30', 1.6) + p('M15 22.6l2-7.6q2.6-1.4 4.2.6l2.6 6.4 5 1.4-.8 3.4-8-1Z', '#c2432f') + c(18.6, 12, 2.5, '#efc39d') + p('M16 11.6a2.6 2.7 0 0 1 5.2 0Z', '#2f6fb0') + l('M2 17l5 2.6M3 21.4l6 3', '#c3d6e8', 1),
  chocolatier: () => sky('#f1dfc6') + r(0, 30, 40, 10, '#9c6b45') + person(13, 30, '#f7f8f8', { hat: p('M10.6 16.6v-3.2q-1.6-3.4 1-3.6 1.4-1.8 2.8 0 2.6.2 1 3.6v3.2Z', '#fff') }) + p('M22 21h13l-1.5 9h-10Z', '#c7ced3') + e(28.5, 21, 6.5, 1.9, '#5b331d') + l('M15.5 21.5L24 16.5L27 20.5', '#efc39d', 1.5) + p('M27 20.5q-1.8-4 1-6.5', 'none', 'stroke="#5b331d" stroke-width="1.3"') + [[24, 34], [29, 34], [34, 34]].map(([x, y]) => p(`M${x - 1.8} ${y}l.6-2h2.4l.6 2Z`, '#4a2815')).join(''),
  diver: () => sky('#a7dbee') + alps(22, '#8fb4c6', '#fff') + lake(26, '#2f8db5') + r(3, 7, 2.2, 21, '#d6dde1') + r(3, 7, 13, 1.5, '#eef2f4') + l('M5 12h6M5 16h6M5 20h6', '#d6dde1', 0.8) + l('M27.5 12L25 18.5', '#d8302f', 3) + l('M25.5 18L23.5 24', '#efc39d', 2.2) + l('M27.6 12L29.4 6.5', '#efc39d', 1.9) + c(23.2, 23.6, 1.9, '#efc39d') + l('M20 31q3.5-3.5 7 0', '#fff', 1.2),
  dorffest: () => sky('#26305a') + stars([[6, 5], [14, 9], [27, 4], [35, 8]]) + r(0, 30, 40, 10, '#5a5f70') + e(20, 32, 15, 4.4, '#d9b172') + r(5, 30.4, 30, 1.8, '#b8423a') + [[9, '#f4f0e6'], [30, '#bc804c'], [19.5, '#fff7ea']].map(([x, col], i) => l(`M${x} 13V31`, '#f0ce6e', 1.1) + p(`M${x - 4} ${24 + i}q1-3 4-3h2l2.2-3.4 2 1.2-1.2 2.6-1.2.6.2 3 1 3.4-1.2.2-1.6-3h-3l-1.8 3.2-1.2-.4z`, col) + r(x - 0.8, 20.6 + i, 2.6, 1.4, ['#ca3a32', '#3670b8', '#4e945c'][i])).join('') + p('M3 14L20 4L37 14Z', '#f6f3ea') + p('M3 14L9.8 14L20 4ZM16.6 14H23.4L20 4ZM30.2 14H37L20 4Z', '#ca3a32') + [5, 11, 17, 23, 29, 35].map((x) => c(x, 15.4, 1.1, '#ffe28c')).join('') + l('M20 4V1.6', '#f0ce6e', 1),
  snow_globe: () => r(0, 0, 40, 40, '#33527a') + r(0, 31, 40, 9, '#274060') + p('M9 30H31L33.5 37H6.5Z', '#8a4b2c') + p('M9 30H31L31.8 32.2H8.2Z', '#b0683e') + c(20, 18, 13.4, '#a9d3ea') + p('M7.6 22.5Q14 19 20 21.4T32.4 22.5A13.4 13.4 0 0 1 7.6 22.5Z', '#f4f8fc') + r(17.4, 13, 4.6, 9.6, '#f1e8d6') + p('M16.8 13.2L19.7 5.8L22.6 13.2Z', '#b0412f') + c(19.7, 15.6, 1.2, '#36425a') + r(22, 17, 6, 5.6, '#e6c79a') + p('M21.4 17.2L25 13.8L28.6 17.2Z', '#fdfefe') + r(11.4, 18.6, 4.6, 4.2, '#d9b28a') + p('M10.8 18.8L13.7 15.8L16.6 18.8Z', '#fdfefe') + [[11, 12], [14.5, 8.6], [25.6, 9], [28.6, 12.4], [24, 12.6], [12.6, 14.6], [30, 17], [9.6, 17.4], [26.4, 25.6], [15, 11.8]].map(([x, y]) => c(x, y, 0.8, '#fff')).join('') + l('M9.6 13.4Q11.6 8.6 15.8 6.6', '#fff', 1.2) + l('M3 12Q1.4 18 3 24M37 12Q38.6 18 37 24', '#dfeaf5', 1.2),
  red_arrow: () => sky('#f7c99a') + alps(20, '#8ea6bb', '#fdf3ea') + lake(21, '#4f8fae') + p('M0 26Q20 23 40 25V40H0Z', '#6fa357') + r(0, 34, 40, 2, '#8b8378') + r(0, 35, 40, 0.8, '#5a4a40') + p('M11 13.6Q12 11.6 15 11.4H40V15H11Z', '#c6ccd4') + p('M11.4 15H40V32H4Q2 32 2 29Q2 23.4 5 22Q8 21 10.4 21Z', '#e2301f') + p('M12.4 16H16V21H11.2Z', '#40566c') + r(17.2, 16, 3.4, 5, '#40566c') + [23, 30.6, 38].map((x) => r(x, 16, 5.6, 5, '#ffe2a0') + r(x + 0.6, 18.6, 1.2, 2.4, '#fff') + c(x + 3.9, 18.4, 0.9, '#7a4f34') + r(x + 3, 19.2, 1.8, 1.8, '#36506e')).join('') + r(10, 28.4, 30, 0.9, '#d6dae0') + l('M7.4 25h1.6M7.4 26.6h1.6M10.4 25h1.6M10.4 26.6h1.6', '#8c1a16', 0.8) + c(4, 25.4, 1.2, '#fff6cf') + r(0.8, 28, 2.4, 1.4, '#c6ccd4') + p('M3 32H12L11 34H4Z', '#eef0f2') + [14, 19, 34].map((x) => c(x, 33, 1.7, '#3c3f48')).join('') + l('M17 11.4L21 8.4L25 11.4M18 7.8h6', '#5b6270', 0.8),
  sprint: () => sky('#a9d7ee') + p('M0 17Q12 11 24 15T40 13V22H0Z', '#5f9f58') + r(0, 19, 40, 21, '#78b45c') + p('M13 19H27L40 40H0Z', '#c04b3e') + l('M16.5 19L10 40M20 19V40M23.5 19L30 40', '#f6efe4', 0.8) + r(6, 7, 1.2, 17, '#a9afb8') + r(32.8, 7, 1.2, 17, '#a9afb8') + r(6, 7, 28, 5, '#3670b8') + [8, 10, 28.6, 30.6].map((x, i) => r(x, i % 2 ? 9.4 : 7.6, 2, 1.8, '#fff')).join('') + l('M13.4 8H16L13.4 11H16M18 7.6V11.4M22.4 8H20V11H22.4M20 9.5H22M24.4 7.6V11H26.6', '#fff', 0.7) + [[13, 33, '#facc46', 1], [26.5, 30, '#e23e38', -1]].map(([x, y, col, d]) => l(`M${x} ${y - 6}l${2.6 * d} 2.4l${-0.4 * d} 3.4M${x} ${y - 6}l${-1.6 * d} 2.8l${-2.6 * d} 1`, '#efc39d', 1.8) + l(`M${x} ${y - 11}l${2.8 * d} 2.2M${x} ${y - 11}l${-2.6 * d} 1.8`, '#efc39d', 1.3) + r(x - 1.9, y - 12, 3.8, 6, col) + r(x - 1.2, y - 10.6, 2.4, 2, '#fff') + r(x - 1.9, y - 6.6, 3.8, 1.8, '#262c3e') + c(x, y - 14.2, 2.2, '#efc39d') + p(`M${x - 2.3} ${y - 14.4}a2.3 2.3 0 0 1 4.6 0Z`, '#4a3324')).join(''),
  rowing: () => sky('#f6cf9e') + c(31, 12, 4, '#fff1c4') + p('M0 17Q10 11 20 15T40 13V20H0Z', '#7f8fa0') + r(0, 18, 40, 22, '#4f8aa0') + l('M2 21h7M27 20.5h9M4 37h8M26 37.5h9', 'rgba(255,255,255,.4)', 0.8) + [9, 16, 23].map((x) => l(`M${x + 1} 28.4L${x + 6.5} 34.4`, '#30343c', 0.8) + l(`M${x + 5} 33L${x + 6.8} 35`, '#b22630', 1.7)).join('') + p('M1 28Q18 31.6 36 27.4L37 28.4Q18 34 1 28.8Z', '#f4f2ea') + [9, 16, 23].map((x) => l(`M${x} 28.6L${x + 1.6} 24.6`, '#fff', 2.6) + l(`M${x + 1.4} 25.4L${x + 4} 27.2`, '#ecc29c', 1.1) + c(x + 2, 22.6, 1.6, '#5a3d2a')).join('') + p('M27 23.4h12.4l-1 3.2H28.4Z', '#fdfdfb') + person(34.6, 24.6, '#ce3e30', { legs: '#2c3448' }) + p('M32.6 13.4L26.8 10.4V17.2Z', '#f7f7f2') + l('M26.8 10.4V17.2', '#c4282c', 1.3),
  lake_crossing: () => sky('#bfe0f0') + p('M0 15L9 10L17 13L26 8.5L40 14V20H0Z', '#7fa08a') + r(0, 16, 40, 24, '#3a86a8') + [[29, 20.5, 0.62, '#ffd23f'], [22, 24.6, 0.8, '#ff4f7b'], [10, 32, 1.25, '#ff7a2f']].map(([x, y, q, cap]) => p(`M${x + 2 * q} ${y + 1.4 * q}Q${x + 6 * q} ${y - 0.4 * q} ${x + 11 * q} ${y + 1.2 * q}L${x + 11 * q} ${y + 2.4 * q}L${x + 2 * q} ${y + 2.4 * q}Z`, '#e9b98f') + l(`M${x + 3 * q} ${y + 1.2 * q}Q${x + 0.4 * q} ${y - 5 * q} ${x - 3.4 * q} ${y + 1.4 * q}`, '#e9b98f', 1.7 * q) + c(x, y + 0.6 * q, 1.9 * q, cap) + l(`M${x - 5 * q} ${y + 2.8 * q}h${17 * q}`, 'rgba(255,255,255,.75)', 0.8 * q)).join('') + l('M4 21h6M31 27h6M27 36h8M3 26h5', 'rgba(255,255,255,.35)', 0.8),
  meteor: () => sky('#0f1631') + NIGHT + l('M32 6L18 17', '#fff7d6', 1.5) + l('M26.5 10.5L18 17', '#ffffff', 2) + c(17.5, 17.4, 1.4, '#fff') + l('M14 6L8 11', '#cbd9ff', 1) + lake(29, '#172a4d') + p('M0 30Q10 25 18 30Z', '#1b2a2c') + l('M22 33L29 37', 'rgba(255,247,214,.4)', 1),
  cow: () => sky('#bfe3f2') + p('M0 24Q18 17 40 23V40H0Z', '#77b356') + p('M9 21q0-3 4-3h13q3 0 3 4v7H9Z', '#8f7a68') + r(10, 27, 2.3, 7, '#6f5d4f') + r(15, 28, 2.3, 6, '#6f5d4f') + r(22, 28, 2.3, 6, '#6f5d4f') + r(26, 27, 2.3, 7, '#6f5d4f') + p('M27 15.5q5-2 7 1l-1 6.5q-2.5 2-4.5 0Z', '#8f7a68') + e(32, 22.6, 2.3, 1.7, '#e9dccd') + l('M27.5 15l-2-2.5M33.5 15l2-2.5', '#efe6d2', 1.1) + p('M26.5 24.5h4l.8 4h-5.6Z', '#d9a63c') + c(28.5, 29, 0.7, '#8a6420') + l('M9 21l-2 6', '#6f5d4f', 1),
  paddle_steamer: () => sky('#bfe0f0') + alps(21, '#94b5c6', '#fff') + lake(24, '#2f7fa6') + p('M3 24h34l-2.5 5H6Z', '#f7f9fa') + r(3.5, 26, 32, 0.9, '#c9a24a') + r(8, 19, 23, 5, '#f2ead8') + r(8, 18, 23, 1.2, '#fff') + [[10, 20.5], [14, 20.5], [25, 20.5], [28.5, 20.5]].map(([x, y]) => r(x, y, 2, 2, '#4a6b80')).join('') + p('M15 28a5 5.5 0 0 1 10 0Z', '#e6d3a4') + l('M20 28v-4.5M20 28l-3-3.5M20 28l3-3.5', '#a07a34', 0.8) + p('M18.5 18l.6-8h2.8l.6 8Z', '#e8dcc0') + r(18.9, 10, 3.2, 1.9, '#2b3342') + p('M21 9q3-5 8-3.5t7-2.5q-1 5.5-7 5t-8 1Z', '#fff', 'opacity=".75"') + r(34, 17, 0.8, 7, '#8a7a5a') + r(34.8, 17, 4, 3.2, '#d8302f'),
};

// ---- what there is to find. Before it is found the album shows only a `riddle`, and on request two hints: who or what it is, and what is needed to get there. A riddle
// may tell the hour or the place, never both: at least one of them has to be worked out. The name, the story and the exact time and place come afterwards.
// The album is about Kilchberg: the roadster, the cyclist, the fox, the owl, the heron, the hedgehog, the snowman and the umbrellas are in the diorama, but on purpose not listed here. `date` is [month, day], [month, weekday, which one of the month] or 'full moon'; `is` tells by what was tapped, `seen` by what goes on -------
const day = (id) => (x) => String(x.id || '').startsWith(id);
export const FINDS = [
  { id: 'bells', name: 'Church bells',
    riddle: 'I weigh more than three tonnes and hang above your heads. The whole village hears me. You don\'t have to wait for the hour, one tap is enough.',
    hint: ['A church bell.', 'Tap the tower of the Reformed church, at any time.'],
    story: 'The Reformed church has five bells. The biggest weighs 3,327 kg and was cast in 1898, like three of the others. The fifth came in 1956. In the diorama each church has its own sound.', when: 'At any time', where: 'Reformed church, St. Elisabeth and the bell tower in the Ghei',
    date: null, time: null, at: [0.2904, 0.314, 0.7] },
  { id: 'minerva', name: 'The Minerva',
    riddle: 'I was the first on this lake to move without wind or oars. Now I am a ghost. I come back every year on the day I was launched and on the day of my first trip. Four times that day I stop on the lake, far from the shore of Bendlikon.',
    hint: ['The Minerva, a steamship.', 'She was launched on 20 June 1835 and made her first trip on 19 July 1835. She stops at 09:20, 13:20, 14:42 and 17:20.'],
    story: 'The Minerva was the first steamship on Lake Zurich. She was launched on 20 June 1835 and made her first trip on 19 July 1835. Every year on these two days her ghost sails here again, with her passengers. The villages had no landing stages then, so rowing boats bring the passengers to her.', when: '20 June and 19 July, 09:00 to 18:30', where: 'On the lake, far from the shore of Bendlikon',
    date: [6, 20], or: [7, 19], time: '09:21:30', weather: 'sunny', at: [0.568, 0.78, 1], meet: 'event:minerva' },
  { id: 'research_boat', name: 'Research boat',
    riddle: 'I go fishing, but I only bring home water. The university sends me out on the second and the fourth day of the week. At 08:50 I am already at work.',
    hint: ['A research boat.', 'It goes out on Tuesday and Thursday mornings. Look on the lake between the Seebad and Bendlikon.'],
    story: 'The university has had a station for lake research in Kilchberg since 1977. Its boat goes out to take water from different depths and to check how clear the lake is.', when: 'Tuesday and Thursday, 08:15 to 11:35, not in a storm', where: 'On the lake between the Seebad and Bendlikon',
    date: [6, 2, 2], time: '08:50', weather: 'sunny', at: [0.481, 0.7987, 1], meet: 'event:research_boat' },
  { id: 'paddle_steamer', name: 'Paddle steamer',
    riddle: 'I was built in Zurich in 1909, and I still walk on water with two big wheels. When the leaves fall, I stay in the harbour. On a weekday in summer I pass the village at 12:50.',
    hint: ['The paddle steamer Stadt Zürich.', 'It runs from April to October. Look on the lake, further out than Bendlikon pier.'],
    story: 'Two old paddle steamers still run on Lake Zurich: the Stadt Zürich from 1909 and the Stadt Rapperswil from 1914. Both were built in Zurich by Escher Wyss.', when: 'May to September, at 12:50 and 16:18, on Sundays in summer at 11:43, 15:28 and 17:43', where: 'On the lake off Bendlikon',
    is: (x) => x.kind === 'boat' && /paddle/i.test(`${x.title} ${x.sub}`), date: [7, 1, 2], time: '12:50', at: [0.612, 0.661, 0.6], meet: /^zsg_ds_/ },
  { id: 'diver', name: 'Diving tower',
    riddle: 'Three metres up, less than a second down, and then I am in the lake. On a hot day in July I still do it at 15:00.',
    hint: ['Someone jumping from the diving tower.', 'The tower is at the Seebad, across the road from the chocolate factory.'],
    story: 'The Seebad is the lido of Kilchberg, across the road from the chocolate factory. Its diving tower is about 3 metres high. How high exactly depends on the level of the lake.', when: 'Warm summer days when the Seebad is open', where: 'Diving tower at the Seebad',
    is: day('seebad:sprungturm'), date: [7, 12], time: '15:00', at: [0.41, 0.731, 0.9], meet: /^seebad:sprungturm/ },
  { id: 'ducklings', name: 'Duck family',
    riddle: 'We can swim but not fly. We follow our mother in a line, one behind the other. On dry days in June we swim off the Navillepark, but by the time you have breakfast we are gone.',
    hint: ['A duck with her ducklings.', 'They are there from 05:45 to 07:30.'],
    story: 'Ducklings can swim when they are one day old. They stay close to their mother for about two months, until they can fly. Two families live in the diorama.', when: 'Dry mornings from spring to autumn, 05:45 to 07:30', where: 'Off the Navillepark and off the Sulzergut',
    is: (x) => /duckling_parade/.test(x.id), date: [6, 12], time: '06:30', at: [0.4887, 0.6487, 1], meet: /^micro_magic:dawn_duckling_parade/ },
  { id: 'cow', name: 'Cows with bells',
    riddle: 'We all wear a bell, but nobody ever opens the door. On a dry day in June at 10:00 we are having breakfast. We are still having it at noon.',
    hint: ['Cows.', 'They are on the meadow at the Stockengut.'],
    story: 'The Stockengut keeps cows with their calves. The farm no longer milks them, so the calves can stay with their mothers. The farm is open to visitors all year.', when: 'May to October by day, and some dry winter days around noon', where: 'Meadow at the Stockengut',
    is: day('cow:'), date: [6, 12], time: '10:00', at: [0.525, 0.178, 0.8], meet: /^cow:/ },
  { id: 'schwinget', name: 'Kilchberger Schwinget',
    riddle: 'We shake hands, grab each other by the shorts and end up in the sawdust. We meet where the cows live, on the first Saturday after the last day of August. Come at 16:30 for the last fight.',
    hint: ['The Kilchberger Schwinget, Swiss wrestling.', 'It is on the first Saturday of September, at the Stockengut.'],
    story: 'Schwingen is Swiss wrestling. Emil Huber started the Kilchberger Schwinget in 1927. Since 1932 it has taken place at the Stockengut, every six years. There are no tickets: wrestlers and spectators are invited. In the diorama it happens every year. Helpers build the stands early in the morning and take them down again in the evening.', when: 'First Saturday of September, 05:40 to 19:50', where: 'Meadow at the Stockengut',
    date: [9, 6, 1], time: '16:33', weather: 'sunny', at: [0.478, 0.2135, 1] },
  { id: 'chocolatier', name: 'Chocolatier',
    riddle: 'All day I make something brown and sweet. In my break I want something brown and bitter. I come out at 10:15 and at 15:00, but not in the rain.',
    hint: ['A chocolatier with a cup of coffee.', 'Look beside the chocolate factory, near the lake.'],
    story: 'Chocolate has been made in Kilchberg since 1899. The chocolatier in the diorama comes out for a coffee twice a day and then goes back to work.', when: 'Dry days, 10:15 to 10:30 and 15:00 to 15:15', where: 'Beside the chocolate factory',
    is: (x) => /chocolatier/.test(x.id), date: [6, 12], time: '10:18', at: [0.3805, 0.6525, 1], meet: /chocolatier/ },
  { id: 'thomas_mann', name: 'Thomas Mann',
    riddle: 'I wrote about a magic mountain, but I am buried on this hill. I walk there every day and arrive when the sun goes down.',
    hint: ['The writer Thomas Mann.', 'He is buried next to the Reformed church. Be there at sunset.'],
    story: 'Thomas Mann wrote Buddenbrooks and The Magic Mountain and won the Nobel Prize in 1929. He lived in Kilchberg from April 1954 until he died in August 1955. He is buried next to the Reformed church. In the diorama he gets there every evening at sunset.', when: 'Every evening around sunset', where: 'Alte Landstrasse and the Reformed church',
    is: (x) => /thomas_mann/.test(`${x.id} ${x.citizenId || ''}`), date: [6, 12], time: '21:20', at: [0.27779, 0.34261, 0.9] },
  { id: 'meyer_lamp', name: 'C. F. Meyer\'s lamp',
    riddle: 'I wrote a poem about a fountain in Rome. My house is a museum now, but at 23:00 I am still writing, and my pages learn to fly.',
    hint: ['The poet Conrad Ferdinand Meyer.', 'Look for a lit window in the Conrad Ferdinand Meyer-Haus.'],
    story: 'Conrad Ferdinand Meyer was one of the great Swiss poets. He lived in this house from 1877 until he died in 1898. You can visit his study in the museum. In the diorama his pages turn into paper birds and fly to the lake.', when: 'Every night, 22:45 to 01:15', where: 'Conrad Ferdinand Meyer-Haus',
    date: [10, 14], time: '23:05:20', weather: 'sunny', at: [0.3605, 0.4485, 1] },
  { id: 'plater', name: 'Count Plater',
    riddle: 'I fought for my country and had to leave it. I found a home on a hill here, and in Rapperswil I opened a museum for my people. When the moon is full and the sky is clear, I carry our flag. Look for me at 23:20.',
    hint: ['Count Władysław Plater.', 'He walks in the park of the Broelberg, in the nights around full moon, for example on 24 December 2026.'],
    story: 'Count Władysław Plater was a Polish patriot. He fought in the uprising of 1830 against the Russian rule and then had to leave his country. He lived at the Broelberg and founded the Polish Museum in Rapperswil in 1870. He died in Kilchberg in 1889. His ghost walks only in this diorama.', when: 'Clear nights around full moon, 23:15 to 01:30', where: 'Park of the Broelberg',
    date: 'full moon', time: '23:21:15', weather: 'sunny', at: [0.2965, 0.4845, 1], meet: 'egg:plater' },
  { id: 'rowing', name: 'The rowing eight',
    riddle: 'Eight of us travel backwards and trust the ninth, who can see the way but never helps to pull. A very loud voice drives along beside us. Look for us at 06:26 on a summer morning.',
    hint: ['Eight rowers and a cox. Their trainer has a megaphone.', 'They row past the moored boats off Bendlikon, from April to September.'],
    story: 'The rowing clubs of Zurich are at the Mythenquai, right beside Wollishofen, and their crews train on the lake early in the morning. The oldest club, the Seeclub Zürich, was founded in 1863. The trainer follows in a motorboat. The rules of the lake say that the megaphone may only be used towards the open water, because of the noise. This is why the motorboat drives between the crew and the shore.', when: 'April to September, every morning from 06:20 to 07:05, not in fog or a storm', where: 'On the lake, from the right edge to the Seebad and back',
    date: [6, 13], time: '06:26', weather: 'sunny', at: [0.571, 0.6165, 1], meet: 'rowing:eight:0' },
  { id: 'lake_crossing', name: 'Seeüberquerung',
    riddle: 'A boat takes us to the other side. We leave our clothes here and come back without the boat. We do it on the second Sunday of August. Look for us at 09:30.',
    hint: ['Swimmers who cross the whole lake.', 'They come from Küsnacht and climb out at the Seebad.'],
    story: 'Every August the diving club Glaukos organises a swim across the lake. Early in the morning boats take the swimmers to Küsnacht. Then they swim 1.8 kilometres back to the Seebad Kilchberg. In 2022 all 250 places were taken, and the water had 26 degrees.', when: 'Second Sunday of August, 07:30 to 09:50', where: 'On the lake and at the Seebad',
    date: [8, 0, 2], time: '09:30', weather: 'sunny', at: [0.4105, 0.732, 1] },
  { id: 'sprint', name: 'Schnällschte Chilchberger',
    riddle: 'I am over in ten seconds, and then everybody waits a year for the next one. My road is red, sixty metres long and leads nowhere. Only the children of the village may use it that day. Come at 18:30, shortly before summer.',
    hint: ['The Schnällschte Chilchberger, the race for the fastest child in Kilchberg.', 'It is on the first Friday of June, on the running track at the Schulhaus Brunnenmoos.'],
    story: 'Every year the children of Kilchberg race over 60 metres at the Schulhaus Brunnenmoos. The three fastest of each age get a medal, and the fastest may run in the final of the canton. More than 270 children took part in 2023, and the gummy snakes sold out. In the diorama 57 children run, because the town is smaller.', when: 'First Friday of June, 16:30 to 20:30', where: 'Running track at the Schulhaus Brunnenmoos',
    date: [6, 5, 1], time: '18:29', weather: 'sunny', at: [0.3695, 0.3655, 1] },
  { id: 'red_arrow', name: 'The Churchill Red Arrow',
    riddle: 'I have a long red nose at both ends. A guest with a cigar once travelled in me, and in Zürich he told the students that Europe must unite. Every year on the day of that speech I come by at 19:12. I don\'t stop.',
    hint: ['The Churchill Red Arrow, a train from 1939.', 'Winston Churchill gave his speech in Zürich on 19 September 1946. The train passes the station.'],
    story: 'This train was built in 1939 for the national exhibition. In September 1946 Winston Churchill travelled through Switzerland in it, and on 19 September he spoke at the university in Zürich. SBB still runs it for round trips with a meal along Lake Zurich, and on the way it passes Kilchberg twice. In the diorama it comes every year on the day of the speech.', when: '19 September, 12:12, 14:16, 19:12 and 21:16', where: 'On the railway line, at the station',
    date: [9, 19], time: '19:11:20', weather: 'sunny', at: [0.5591, 0.5025, 1.2], meet: 'red_arrow_south' },
  { id: 'snow_globe', name: 'Snow globe', how: 'Do the right thing and you get the stamp.',
    riddle: 'You hold a whole village in your hand, as if it were under glass. Everybody has had such a thing as a child, and nobody could leave it alone. It works at any time, even in July. So don\'t be too gentle with me.',
    hint: ['A glass globe with snow in it.', 'Shake your phone. On a computer, take the map and drag it quickly left and right a few times.'],
    story: 'A snow globe is a small world under glass, and one has to shake it. When you shake Kilchberg, the snow whirls through the whole village, sinks down slowly and lies on the roofs for a while. Then it thaws. You can do it again as often as you like.', when: 'At any time', where: 'Everywhere',
    date: null, time: null },
  { id: 'dorffest', name: 'Dorffest',
    riddle: 'My horses run all evening and never get anywhere. Next week the children go back to school, but now they stay up late. Look for us at 20:30.',
    hint: ['The village festival of Kilchberg, with a carousel and dodgems.', 'It is on the last three days of the summer holidays, on the school grounds by the Alte Landstrasse.'],
    story: 'Every two years the clubs of Kilchberg run the Dorffest on the school grounds. There is music, dancing, dodgems and food from the clubs. The next real one is from 19 to 21 August 2027. In the diorama it takes place every year. Helpers start to build on Wednesday morning and clear up on Sunday.', when: 'Thursday to Saturday in the last week of the summer holidays', where: 'School grounds by the Alte Landstrasse',
    date: (year) => { const n = new Date((weekStart(year, 33) + 5) * 86400000); return [n.getUTCMonth() + 1, n.getUTCDate()]; }, time: '20:45', weather: 'sunny', at: [0.5475, 0.373, 0.8] },
  { id: 'meteor', name: 'Shooting stars',
    riddle: 'A comet left its dust behind, and once a year we fly through it. It happens a few days after the birthday of the country. Zoom out at 23:30 and make a wish.',
    hint: ['Shooting stars, the Perseids.', 'The best nights are 11 to 13 August, over the lake. The sky must be clear.'],
    story: 'Every August the Earth flies through the dust of the comet Swift-Tuttle. The dust burns up in the air, and we see shooting stars, the Perseids. Most of them come around 12 August.', when: 'Clear nights, 11 to 13 August', where: 'Over the lake',
    seen: (s) => s.eggs.includes('perseids') && !s.close, date: [8, 12], time: '23:30', weather: 'sunny', at: [0.6, 0.6, 0.16] },
  { id: 'national_day', name: '1 August fireworks',
    riddle: 'My country is more than 700 years old. On its birthday it gets rockets instead of candles, at 22:00.',
    hint: ['The fireworks for the Swiss National Day.', 'It is on 1 August.'],
    story: 'Switzerland celebrates on 1 August because the Federal Charter, one of its oldest treaties, dates from early August 1291. People light bonfires and rockets. Here the fireworks start from three places.', when: '1 August, 21:15 to 23:15', where: 'Sulzergut, harbour of Bendlikon and Breitloo',
    seen: (s) => s.eggs.includes('august1Reflections'), date: [8, 1], time: '22:00', weather: 'sunny', at: [0.5, 0.52, 0.09] },
  { id: 'raebeliechtli', name: 'Räbeliechtli',
    riddle: 'I grew in a field. Then a child hollowed me out and put a light in me. We go for a walk one autumn night. Look for us at 18:45.',
    hint: ['A Räbeliechtli, a lantern made from a turnip.', 'The walk is on the first Thursday of November. They walk from the Stockengut to the Schulhaus Brunnenmoos.'],
    story: 'A Räbeliechtli is a hollow turnip with a candle inside. Children cut stars and moons into the skin and carry the lights through the dark. The turnips are the last harvest before winter. The custom is strongest around Zurich.', when: 'First Thursday of November, 18:00 to 20:05', where: 'From the Stockengut to the Schulhaus Brunnenmoos',
    is: day('event:raebeliechtli'), date: [11, 4, 1], time: '18:45', weather: 'sunny', at: [0.3985, 0.3717, 0.8], meet: 'event:raebeliechtli' },
  { id: 'samichlaus', name: 'Samichlaus',
    riddle: 'I come on my name day, not at Christmas. I bring a donkey and a full sack, and I want to hear a verse. At 18:42 I pass the house where the village is run.',
    hint: ['Samichlaus, the Swiss St Nicholas.', 'He comes on 6 December. At 18:42 he is at the Gemeindehaus.'],
    story: 'Samichlaus is the Swiss St Nicholas. He comes on 6 December, the day of the saint, and not at Christmas. His helper is Schmutzli. Children say a verse and get peanuts, mandarins and gingerbread.', when: '6 December, 16:45 to midnight', where: 'On the streets of the whole village',
    date: [12, 6], time: '18:36:30', at: [0.525, 0.388, 1], meet: 'samichlaus:samichlaus' },
  { id: 'chlausmarkt', name: 'Chlausmarkt',
    riddle: 'In summer you find cows here. In December you find hot wine and chestnuts, but only at weekends and only until Christmas Eve. Come at 17:30, when the lights are on.',
    hint: ['The Chlausmarkt, a Christmas market.', 'It is at the Stockengut, on weekends in December.'],
    story: 'Chlaus is Swiss German for Nicholas, so this is the market of St Nicholas. People meet here for mulled wine, hot chestnuts and biscuits.', when: 'Weekends from 1 to 24 December, 14:00 to 21:00', where: 'Yard of the Stockengut',
    is: (x) => /^(event:)?chlausmarkt/.test(x.id || ''), at: [0.5186, 0.2085, 0.9], date: [12, 12], time: '17:30', weather: 'sunny', meet: 'event:chlausmarkt' },
  { id: 'snowball', name: 'Snowball fight',
    riddle: 'We are cold and round, and each of us flies only once. Children make us when the ground is white and the teachers drink their coffee.',
    hint: ['A snowball fight.', 'It needs snow and a school day. Look at the Schulhaus Dorfstrasse from 09:50 to 10:15.'],
    story: 'When there is snow, the children go out and throw snowballs in the break. In the diorama this happens in three school yards at the same time.', when: 'School days with snow, 09:50 to 10:15 and 14:30 to 14:50', where: 'School yards',
    is: (x) => /snowball_/.test(x.id), date: [1, 14], time: '10:00', weather: 'snow', at: [0.5, 0.42, 0.4], meet: /snowball_/ },
  { id: 'sledding', name: 'Sledding',
    riddle: 'First we pull it up, then it carries us down. It only works when the hill is white. Ours is next to a street named after the Christmas tree, and at 13:30 we are all there.',
    hint: ['Children on sledges.', 'When there is snow, look at the meadow beside the Tannenweg.'],
    story: 'This meadow is 84 metres long and drops 17 metres. Fifteen children go down on wooden sledges here. The classic Swiss sledge is called the Davoser, after the town of Davos.', when: 'When there is snow, 09:00 to 17:00', where: 'Meadow beside the Tannenweg',
    is: (x) => /^(event:sledding|sledding:)/.test(x.id), date: [1, 14], time: '13:30', weather: 'snow', at: [0.291, 0.551, 0.8], meet: 'event:sledding' },
  { id: 'giacometti', name: 'Giacometti windows',
    riddle: 'A Giacometti made us, but not the one with the thin figures. When winter evenings get dark, we paint the ground outside the building we are in: blue, red and yellow.',
    hint: ['Church windows by Augusto Giacometti.', 'They are in the Reformed church. Come between December and February, from 18:00 to 21:30.'],
    story: 'The Reformed church has three windows by Augusto Giacometti, given in 1923. He was a relative of the sculptor Alberto Giacometti and is known for his strong colours. The windows are in the entrance hall, so from here you only see their light.', when: 'December to February, from dark until 21:30', where: 'Reformed church',
    date: [1, 15], time: '18:26:30', weather: 'snow', at: [0.2845, 0.322, 1] },
  { id: 'new_year', name: 'New Year fireworks',
    riddle: 'I am the last night and the first morning. People count backwards for me, and then the sky gets loud. Be there at 23:58 and zoom out.',
    hint: ['The New Year fireworks.', 'Be there on 31 December just before midnight, and zoom out.'],
    story: 'At midnight the new year begins, and people watch the fireworks from the shore. The rockets start from the Sulzergut, from a raft off Bendlikon and from the Breitloo, the highest of the three places.', when: '31 December, 23:55 to 00:15', where: 'Sulzergut, harbour of Bendlikon and Breitloo',
    seen: (s) => s.eggs.includes('nyeFireworks'), date: [12, 31], time: '23:58', weather: 'sunny', at: [0.5, 0.52, 0.09] },
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** A stamp as a picture; one that is not found yet shows only a blurred shape in the dark. */
export const stampSvg = (id, got = true) => `<svg class="stamp-art${got ? '' : ' is-dark'}" viewBox="0 0 40 40" aria-hidden="true">${ART[id] ? ART[id]() : ''}</svg>`;

export function createAlbum({ storage = null, onNew = () => {} } = {}) {
  let got = {};
  try { const raw = storage && JSON.parse(storage.getItem(KEY) || '{}'); if (raw && typeof raw === 'object') got = raw; } catch { got = {}; }
  let asked = {};                                                     // how many hints were asked for
  try { const raw = storage && JSON.parse(storage.getItem(`${KEY}.hints`) || '{}'); if (raw && typeof raw === 'object') asked = raw; } catch { asked = {}; }
  const byId = new Map(FINDS.map((f) => [f.id, f])), since = new Map();
  const count = () => FINDS.reduce((n, f) => n + (got[f.id] ? 1 : 0), 0);

  function found(id, when = '') {
    if (!byId.has(id) || got[id]) return false;
    got = { ...got, [id]: when || 1 };
    try { if (storage) storage.setItem(KEY, JSON.stringify(got)); } catch { /* private window: the album lasts as long as the page */ }
    onNew(byId.get(id), count(), FINDS.length);
    return true;
  }
  /** Something was tapped. */
  function tapped(ent, when) { const f = ent.egg ? byId.get(ent.egg) : FINDS.find((q) => q.is && q.is(ent)); return f ? found(f.id, when) : false; }
  /** Called about once a second with what goes on: what is there for four seconds counts as seen. */
  function look(state, sec, when) {
    for (const f of FINDS) {
      if (!f.seen || got[f.id]) continue;
      if (!f.seen(state)) { since.delete(f.id); continue; }
      if (!since.has(f.id)) since.set(f.id, sec); else if (sec - since.get(f.id) >= 4) found(f.id, when);
    }
  }

  const label = (f) => (got[f.id] ? f.name : `Riddle ${FINDS.indexOf(f) + 1}`);
  const facts = (list) => `<dl class="lc-facts">${list.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
  const stamp = (f) => `<button class="stamp${got[f.id] ? ' is-got' : ''}" type="button" data-stamp="${f.id}"><span class="stamp-paper">${stampSvg(f.id, !!got[f.id])}</span><span class="stamp-name">${esc(label(f))}</span></button>`;
  function page() {
    const n = count(), all = FINDS.length;
    const text = n === all ? 'You have solved them all. Well done! Tap a stamp to read its story.' : 'Every dark stamp is a riddle. Solve it, then set the date, the time and the weather and go there. When you have found it, you get the stamp and its story.';
    return { kind: 'album', id: 'album', title: 'Kilchberg album', sub: `${n} of ${all} found`, html: `<p class="lc-note">${text}</p><div class="stamps">${FINDS.map(stamp).join('')}</div>` };
  }
  function one(id) {
    const f = byId.get(id), have = !!got[id], n = Math.min(f.hint.length, asked[id] | 0);
    const big = `<div class="stamp-big${have ? ' is-got' : ''}"><span class="stamp-paper">${stampSvg(id, have)}</span></div>`;
    if (!have) {
      const more = n < f.hint.length ? `<button class="lc-act lc-hint" type="button" data-hint="${id}">${n ? 'One more hint' : 'Give me a hint'}</button>` : '';
      return { kind: 'stamp', id, title: label(f), sub: 'Not found yet', html: `${big}<p class="lc-note lc-story lc-riddle">${esc(f.riddle)}</p>${n ? facts([[f.how ? 'What' : 'Who', f.hint[0]], [f.how ? 'Do this' : 'Go there', f.hint[1]]].slice(0, n)) : ''}${more}<p class="lc-note">${f.how ? f.how : f.seen ? 'Watch it for a few seconds and you get the stamp.' : 'Tap it when you see it and you get the stamp.'}</p>` };
    }
    return { kind: 'stamp', id, title: f.name, sub: typeof got[id] === 'string' ? `Found on ${got[id]}` : 'Found', go: f.at && f.time !== undefined, html: `${big}<p class="lc-note lc-story">${esc(f.story)}</p>${facts([['When', f.when], ['Where', f.where]])}` };
  }
  /** Shows one more hint for this riddle. */
  function hint(id) {
    if (!byId.has(id)) return;
    asked = { ...asked, [id]: Math.min(2, (asked[id] | 0) + 1) };
    try { if (storage) storage.setItem(`${KEY}.hints`, JSON.stringify(asked)); } catch { /* private window */ }
  }
  return { found, tapped, look, hint, page, one, count, has: (id) => !!got[id], get: (id) => byId.get(id), total: FINDS.length };
}
