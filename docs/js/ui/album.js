/**
 * The Kilchberg album: a stamp for everything hidden in the diorama. Something is found by tapping it; what cannot be tapped (fireworks, the
 * glow of the Alps, shooting stars) by being there while it happens. The album stays in this browser and is sent nowhere.
 */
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
  schwinget: () => sky('#a9d7ee') + p('M0 22Q12 14 22 19T40 17V40H0Z', '#6fae55') + e(20, 32, 17, 6.4, '#d9b172') + e(20, 32, 14, 4.8, '#e6c48a') + person(15, 32, '#f3f5f6', { legs: '#c79a5b' }) + person(24.5, 32, '#7aa6cf', { legs: '#c79a5b', hair: '#a5763c' }) + l('M16.6 23L22.8 26M16.4 26.4L23 23.6', '#efc39d', 1.7) + r(4, 9, 0.9, 13, '#6b4a2f') + r(4.9, 9, 6.4, 6.4, '#d8302f') + r(7.4, 10.2, 1.4, 4, '#fff') + r(6.1, 11.5, 4, 1.4, '#fff'),
  meyer_lamp: () => sky('#18233f') + NIGHT + r(0, 34, 40, 6, '#1d2b2a') + r(7, 12, 18, 23, '#cbb99a') + p('M5 13L16 4L27 13Z', '#6d4a3a') + r(12, 17, 8, 10, '#ffcf6b') + l('M16 17v10M12 22h8', '#7a5a35', 0.9) + p('M24 17l4-2 1 2.6 4-1.4-3 3.4-4.6.6Z', '#fffaf0') + p('M30 9l3-1.8 1 2 3.4-1-2.6 2.8-3.8.4Z', '#fffaf0') + p('M20 9.6l2.6-1.4.8 1.6 2.8-.8-2 2.2-3 .4Z', '#fffaf0'),
  plater: () => sky('#141d38') + NIGHT + moon(30, 9, 5) + p('M0 30Q20 24 40 30V40H0Z', '#26382f') + p('M13.4 35L15.4 20Q20 17.6 24.6 20L26.6 35Z', '#5b2f4a') + l('M20 20V34', '#c9a24a', 0.9) + c(20, 15.4, 3.4, '#efc39d') + p('M16.8 17.4q3.2 4 6.4 0l-.8 3.4h-4.8Z', '#c9c6c0') + p('M16 12.4l-.4-5 2.6 2.4 1.8-3.2 1.8 3.2 2.6-2.4-.4 5Z', '#f3dc7f') + e(20, 35.6, 8, 1.2, 'rgba(0,0,0,.35)'),
  giacometti: () => sky('#101935') + stars([[5, 6], [34, 5], [36, 14]]) + r(0, 29, 40, 11, '#dfe8f4') + p('M9 30V14Q20 2 31 14V30Z', '#8d8a86') + p('M13 28V15q2.4-4.6 4.8 0V28Z', '#2f6fd0') + p('M18.4 28V12q1.9-4 3.8 0V28Z', '#d5452f') + p('M22.8 28V15q2.4-4.6 4.6 0V28Z', '#e7b03a') + p('M13 30h4.8l-4 9H6Z', '#6f9be0', 'opacity=".75"') + p('M18.4 30h3.8l1 9h-6Z', '#ea8a78', 'opacity=".75"') + p('M22.8 30h4.6l6.6 9h-7Z', '#f2cf7c', 'opacity=".8"'),
  samichlaus: () => sky('#17233f') + flakes + r(0, 34, 40, 6, '#e9eff7') + p('M5 34L8 19Q11.6 16.6 15.2 19L18 34Z', '#c2272d') + r(10.6, 19, 2, 15, '#f7f3ea') + c(11.6, 15, 3, '#efc39d') + p('M8.6 16q3 7 6 0l-.4 5.4q-2.6 2.4-5.2 0Z', '#fff') + p('M8.4 13L11.6 5.4L14.8 13Z', '#c2272d') + r(11, 8, 1.2, 4, '#f0c95a') + l('M19.6 34V12q0-3 2.6-3t1.4 3', '#f0c95a', 1.2) + p('M25 26h9l2-6 2 .6-1 5.4-1 1V34h-1.6v-4h-7V34H25.8Z', '#8b8791') + p('M35.4 20.4l.4-4 1.2 3.6 1.6-2.8-.4 4Z', '#8b8791') + e(29, 25, 3.8, 2.6, '#b98a4c'),
  bells: () => sky('#cfe6f2') + p('M0 33Q20 27 40 33V40H0Z', '#7cb45e') + r(14, 14, 12, 21, '#b9b2a4') + p('M13 14L20 1L27 14Z', '#8a5b3f') + r(16.6, 17, 6.8, 7, '#3c3a3c') + p('M18 23q.2-5 2-5t2 5Z', '#d9a63c') + c(20, 23.4, 0.8, '#8a6420') + l('M11 17q-3 3.5 0 7M8 15q-4.6 5.5 0 11M29 17q3 3.5 0 7M32 15q4.6 5.5 0 11', '#d9a63c', 1.2),
  thomas_mann: () => sky('#c98c6b') + e(20, 16, 26, 6, '#e9b98c') + p('M0 26Q20 21 40 26V40H0Z', '#5f6a55') + r(29, 11, 5, 17, '#8f8577') + p('M28.4 11L31.5 2.5L34.6 11Z', '#5d4436') + person(16, 35, '#4b4f5a', { legs: '#33363f', hat: r(12.6, 20.2, 6.8, 1, '#3a3d46') + p('M13.8 20.4v-2.6q2.2-1 4.4 0v2.6Z', '#3a3d46') }) + l('M19.6 27.4V35', '#7a5230', 1.1) + r(0, 34, 40, 6, 'rgba(236,228,220,.55)'),
  national_day: () => sky('#0f1732') + burst(12, 12, 8, '#ff5a4d') + burst(28, 9, 7, '#ffd25e') + burst(25, 21, 5, '#fff3ea') + lake(29, '#1b2f55') + l('M12 31v5M28 32v5', 'rgba(255,140,110,.6)', 1.4) + r(3, 21, 0.9, 9, '#c9cdd6') + r(3.9, 21, 5, 5, '#d8302f') + r(5.9, 22, 1, 3, '#fff') + r(4.9, 23, 3, 1, '#fff'),
  new_year: () => sky('#101734') + burst(20, 13, 10, '#8fd3ff') + burst(8, 9, 5, '#ffd25e') + burst(33, 10, 5, '#c79bff') + r(0, 31, 40, 9, '#e6edf6') + r(6, 24, 7, 8, '#4a5474') + r(16, 21, 8, 11, '#5b6688') + r(27, 25, 7, 7, '#4a5474') + p('M5 24l4.5-4 4.5 4ZM15 21l5-4.6 5 4.6ZM26 25l4.5-4 4.5 4Z', '#f3f7fc') + [[8, 27], [18, 25], [21, 28], [30, 28]].map(([x, y]) => r(x, y, 1.6, 1.8, '#ffd36a')).join(''),
  raebeliechtli: () => sky('#1a2142') + NIGHT + r(0, 34, 40, 6, '#2b3140') + e(20, 21, 9.5, 9, '#7a3f86') + p('M11 23.5q9 8 18 0q-2 7-9 7t-9-7Z', '#efe3d8') + p('M20 15.5l1.5 3.4 3.7.4-2.8 2.5.8 3.6-3.2-1.9-3.2 1.9.8-3.6-2.8-2.5 3.7-.4Z', '#ffd062') + l('M12 14L20 4L28 14', '#d9d4c4', 0.9) + l('M17 12q3-4 6 0', '#6fa04e', 2),
  chlausmarkt: () => sky('#1b2747') + flakes + r(0, 33, 40, 7, '#e6edf6') + r(7, 21, 26, 13, '#7c5436') + r(9, 22.5, 22, 6, '#ffcf73') + p('M5 21L9 13H31L35 21Z', '#c2272d') + p('M9.2 21L12 13h4.4L15 21ZM20 21V13h4.4L26.4 21Z', '#f7f3ea') + r(12, 25, 3, 3.5, '#a5432c') + r(18, 26, 5, 2.5, '#8b5a2b') + r(26, 25, 2.6, 3.5, '#3e7b4a') + l('M4 12q8 5 16 0t16 0', '#8a7a5a', 0.7) + [[8, 13.8], [14, 13.9], [26, 10.4], [32, 10.4]].map(([x, y]) => c(x, y, 1, '#ffe08a')).join(''),
  ducklings: () => sky('#f4d9b0') + lake(17, '#6ea9b5') + p('M4 25q6-1 8-1 0-6 4-6 3.6 0 3.6 3.2L22 22l-2.4 1.4Q20 30 12 30T4 25Z', '#8a6a48') + c(17, 20.5, 0.6, '#1c1a18') + [[26, 27], [32, 29], [37, 31]].map(([x, y]) => e(x, y + 1.5, 2.6, 1.7, '#f0c541') + c(x - 1.8, y - 0.6, 1.5, '#f0c541') + p(`M${x - 3.2} ${y - 0.8}l-1.3.6 1.3.5Z`, '#d97a2b')).join(''),
  snowman: () => sky('#a8c8e6') + flakes + r(0, 32, 40, 8, '#f3f8fd') + c(20, 29, 7.4, '#fff') + c(20, 18.5, 5.2, '#fff') + c(20, 11, 3.7, '#fff') + r(16, 6.6, 8, 1.3, '#2b3342') + r(17.5, 2.6, 5, 4.4, '#2b3342') + p('M20 11l5.5 1-5.5 1Z', '#e8812f') + c(18.7, 10, 0.6, '#222') + c(21.3, 10, 0.6, '#222') + r(15.8, 14, 8.4, 1.8, '#c2272d') + l('M15 19L8.5 14M25 19L31.5 14', '#6b4a2f', 1.1),
  snowball: () => sky('#b9d4ec') + flakes + r(0, 31, 40, 9, '#f3f8fd') + person(10, 34, '#c2432f', { hat: p('M7.6 21a2.4 2.6 0 0 1 4.8 0Z', '#2f6fb0') }) + person(31, 34, '#2f7f62', { hat: p('M28.6 21a2.4 2.6 0 0 1 4.8 0Z', '#d9a63c') }) + l('M12 25L16 21M29 25L25.5 22', '#efc39d', 1.6) + c(20.5, 15, 2, '#fff', 'stroke="#9bb8d4" stroke-width=".6"') + c(25, 26, 1.5, '#fff', 'stroke="#9bb8d4" stroke-width=".6"'),
  sledding: () => sky('#bcd8ee') + flakes + p('M0 12L40 33V40H0Z', '#f4f9fd') + l('M12 22.5L28 30.9q3 1.4 3-1.4', '#8a5a30', 1.6) + p('M15 22.6l2-7.6q2.6-1.4 4.2.6l2.6 6.4 5 1.4-.8 3.4-8-1Z', '#c2432f') + c(18.6, 12, 2.5, '#efc39d') + p('M16 11.6a2.6 2.7 0 0 1 5.2 0Z', '#2f6fb0') + l('M2 17l5 2.6M3 21.4l6 3', '#c3d6e8', 1),
  mx5: () => sky('#bfe0ee') + p('M0 24Q14 17 40 22V40H0Z', '#76b05c') + r(0, 28, 40, 9, '#6d7178') + l('M2 32.5h6M15 32.5h6M28 32.5h6', '#e9e6da', 0.9) + p('M5 28.5q0-3.6 4-4l5-.6q2-3.4 5-3.4h3l4 3.6 6 .8q3.5.6 3.5 3.6v1.5H5Z', '#9aa1a8') + p('M15.6 23.8q1.6-2.4 4-2.4h1.8l2.8 2.7Z', '#2c3a48') + c(12, 30, 2.9, '#23262b') + c(12, 30, 1.3, '#b9c0c6') + c(29, 30, 2.9, '#23262b') + c(29, 30, 1.3, '#b9c0c6') + e(34.6, 26.6, 1, 0.8, '#fff1b8'),
  cyclist: () => sky('#cfe6f2') + alps(20, '#9dbccb', '#fff') + p('M0 22Q18 17 40 22V40H0Z', '#7cb45e') + r(0, 33, 40, 7, '#7a7e85') + c(12, 30, 4.6, 'none', 'stroke="#23262b" stroke-width="1.1"') + c(28, 30, 4.6, 'none', 'stroke="#23262b" stroke-width="1.1"') + l('M12 30L16 23H25L20 30ZM25 22L28 30M20 30L15.5 21.5', '#d8302f', 1.2) + l('M16 20L20.5 25L19.5 30', '#23262b', 1.9) + l('M16.5 19.5L22 14.5', '#f0b429', 3.4) + l('M22 15.5L25.5 21', '#efc39d', 1.4) + c(24, 11.5, 2.1, '#efc39d') + p('M21.5 11q1-3 4-2.2l1.8 1.7Z', '#fff'),
  chocolatier: () => sky('#f1dfc6') + r(0, 30, 40, 10, '#9c6b45') + person(13, 30, '#f7f8f8', { hat: p('M10.6 16.6v-3.2q-1.6-3.4 1-3.6 1.4-1.8 2.8 0 2.6.2 1 3.6v3.2Z', '#fff') }) + p('M22 21h13l-1.5 9h-10Z', '#c7ced3') + e(28.5, 21, 6.5, 1.9, '#5b331d') + l('M15.5 21.5L24 16.5L27 20.5', '#efc39d', 1.5) + p('M27 20.5q-1.8-4 1-6.5', 'none', 'stroke="#5b331d" stroke-width="1.3"') + [[24, 34], [29, 34], [34, 34]].map(([x, y]) => p(`M${x - 1.8} ${y}l.6-2h2.4l.6 2Z`, '#4a2815')).join(''),
  diver: () => sky('#a7dbee') + alps(22, '#8fb4c6', '#fff') + lake(26, '#2f8db5') + r(3, 7, 2.2, 21, '#d6dde1') + r(3, 7, 13, 1.5, '#eef2f4') + l('M5 12h6M5 16h6M5 20h6', '#d6dde1', 0.8) + l('M27.5 12L25 18.5', '#d8302f', 3) + l('M25.5 18L23.5 24', '#efc39d', 2.2) + l('M27.6 12L29.4 6.5', '#efc39d', 1.9) + c(23.2, 23.6, 1.9, '#efc39d') + l('M20 31q3.5-3.5 7 0', '#fff', 1.2),
  alpenglow: () => sky('#8f7fb4') + r(0, 12, 40, 14, '#e6a294') + p('M0 26L6 15L11 20L19 7L26 18L31 11L40 24V28H0Z', '#e8786b') + p('M19 7L14.6 14L19 16L23 13.5ZM31 11L28 15.5L31 17L34 15ZM6 15L4 19l2.5 1 2-2Z', '#ffd9c2') + lake(27, '#5d5f93') + p('M12 28L19 36L26 28Z', '#e8786b', 'opacity=".4"'),
  meteor: () => sky('#0f1631') + NIGHT + l('M32 6L18 17', '#fff7d6', 1.5) + l('M26.5 10.5L18 17', '#ffffff', 2) + c(17.5, 17.4, 1.4, '#fff') + l('M14 6L8 11', '#cbd9ff', 1) + lake(29, '#172a4d') + p('M0 30Q10 25 18 30Z', '#1b2a2c') + l('M22 33L29 37', 'rgba(255,247,214,.4)', 1),
  cow: () => sky('#bfe3f2') + p('M0 24Q18 17 40 23V40H0Z', '#77b356') + p('M9 21q0-3 4-3h13q3 0 3 4v7H9Z', '#8f7a68') + r(10, 27, 2.3, 7, '#6f5d4f') + r(15, 28, 2.3, 6, '#6f5d4f') + r(22, 28, 2.3, 6, '#6f5d4f') + r(26, 27, 2.3, 7, '#6f5d4f') + p('M27 15.5q5-2 7 1l-1 6.5q-2.5 2-4.5 0Z', '#8f7a68') + e(32, 22.6, 2.3, 1.7, '#e9dccd') + l('M27.5 15l-2-2.5M33.5 15l2-2.5', '#efe6d2', 1.1) + p('M26.5 24.5h4l.8 4h-5.6Z', '#d9a63c') + c(28.5, 29, 0.7, '#8a6420') + l('M9 21l-2 6', '#6f5d4f', 1),
  fox: () => sky('#1b2545') + NIGHT + moon(8, 9, 3) + p('M0 29Q20 24 40 29V40H0Z', '#2c4034') + p('M4 26q-2 5 5 6l4-1.5-3-3.5Z', '#d4692b') + c(4.4, 26.4, 1.6, '#f6efe6') + p('M10 25q6-3 14-1.5l1.5 4.5H10Z', '#d4692b') + r(11, 27, 1.8, 7, '#5b3420') + r(15, 28, 1.8, 6, '#5b3420') + r(20, 28, 1.8, 6, '#5b3420') + r(23, 27, 1.8, 7, '#5b3420') + p('M22 24l2-8 2.4 2.5h3l2-2.5.6 6 3.5 3.5-5 1.8Z', '#d4692b') + p('M27.5 25.5l8 0-5 1.8Z', '#f6efe6') + c(29, 22, 0.7, '#1c1a18') + c(35.4, 25.5, 0.7, '#1c1a18'),
  heron: () => sky('#d9e8e4') + e(20, 15, 28, 5, 'rgba(255,255,255,.6)') + lake(25, '#7fa9ad') + l('M19 24V34M22.5 24V34', '#8a7a4a', 1) + p('M11 25q2-7 10-7.5 5 0 6 3.5-3 4-8 4.5Z', '#8b99a5') + l('M25 19.5q3.5-3.5 1-7t1-6', '#eef2f4', 2.2) + c(27.8, 6.5, 1.7, '#eef2f4') + p('M29 5.8L37 7.5L29 7.8Z', '#d9a63c') + l('M27.5 5.3L22.5 6.2', '#2b3342', 0.9) + l('M5 38V26M8 39V28M35 38V27', '#7d9a5b', 1.2),
  hedgehog: () => sky('#26304b') + stars([[6, 6], [30, 5], [22, 11]]) + p('M0 27Q20 23 40 27V40H0Z', '#4d5a34') + p('M8 32q-1-12 11-12 8 0 11 7l4.5 3.5-1 1.5Z', '#6b5240') + l('M11 25l-2.5-2.5M14 22l-2-3M18 20.5l-.8-3.5M22 21l1-3.5M26 23.5l2.5-2.5M9.5 28.5l-3-1', '#8f7560', 1.3) + p('M27 26q5 0 7.5 4.5l-1 1.5H26Z', '#c9a685') + c(30.5, 28.5, 0.7, '#1c1a18') + c(34.4, 30.6, 0.9, '#1c1a18') + r(12, 31.5, 2.5, 2, '#c9a685') + r(24, 31.5, 2.5, 2, '#c9a685') + p('M4 35l3-1.5 2 2ZM30 36l3-1.5 2 2Z', '#c2702f'),
  umbrellas: () => sky('#8b9bab') + l('M5 4l-1.5 5M14 2l-1.5 5M24 5l-1.5 5M34 3l-1.5 5M9 12l-1.5 5M37 13l-1.5 5', '#d5e2ec', 0.8) + r(0, 33, 40, 7, '#5f6b78') + [['#d8302f', 10, 22], ['#f0b429', 21, 18], ['#2f8f7a', 31, 23]].map(([q, x, y]) => p(`M${x - 7} ${y}a7 6.5 0 0 1 14 0q-1.2-1.3-2.35 0-1.15-1.3-2.35 0-1.15-1.3-2.3 0-1.15-1.3-2.35 0-1.15-1.3-2.3 0-1.15-1.3-2.35 0Z`, q) + l(`M${x} ${y}v10`, '#2b3342', 0.9)).join('') + e(12, 37, 6, 0.9, 'rgba(216,48,47,.5)') + e(29, 37, 6, 0.9, 'rgba(47,143,122,.6)'),
  paddle_steamer: () => sky('#bfe0f0') + alps(21, '#94b5c6', '#fff') + lake(24, '#2f7fa6') + p('M3 24h34l-2.5 5H6Z', '#f7f9fa') + r(3.5, 26, 32, 0.9, '#c9a24a') + r(8, 19, 23, 5, '#f2ead8') + r(8, 18, 23, 1.2, '#fff') + [[10, 20.5], [14, 20.5], [25, 20.5], [28.5, 20.5]].map(([x, y]) => r(x, y, 2, 2, '#4a6b80')).join('') + p('M15 28a5 5.5 0 0 1 10 0Z', '#e6d3a4') + l('M20 28v-4.5M20 28l-3-3.5M20 28l3-3.5', '#a07a34', 0.8) + p('M18.5 18l.6-8h2.8l.6 8Z', '#e8dcc0') + r(18.9, 10, 3.2, 1.9, '#2b3342') + p('M21 9q3-5 8-3.5t7-2.5q-1 5.5-7 5t-8 1Z', '#fff', 'opacity=".75"') + r(34, 17, 0.8, 7, '#8a7a5a') + r(34.8, 17, 4, 3.2, '#d8302f'),
  owl: () => sky('#161f3b') + NIGHT + moon(31, 9, 5) + r(0, 30, 40, 3, '#5b4330') + p('M6 33q4 3 3 7M30 33q-2 3 0 7', 'none', 'stroke="#5b4330" stroke-width="2"') + p('M12 30q-2-16 8-17 10 1 8 17Z', '#8a6a4c') + p('M15.5 30q-1-9 4.5-9.5 5.5.5 4.5 9.5Z', '#d9c3a0') + l('M17.5 25h1M21.5 25h1M19.5 27.5h1', '#8a6a4c', 0.9) + c(16.8, 17.5, 3, '#eadcc2') + c(23.2, 17.5, 3, '#eadcc2') + c(17, 17.5, 1.5, '#1c1a18') + c(23, 17.5, 1.5, '#1c1a18') + p('M19.2 18.5h1.6L20 21Z', '#d9a63c') + l('M17 30.5v1.5M19 30.5v1.5M21.5 30.5v1.5M23.5 30.5v1.5', '#d9a63c', 1),
};

// ---- what there is to find: `date` is [month, day], [month, weekday, which one of the month] or 'full moon'; `is` tells by what was tapped, `seen` by what goes on -------
const day = (id) => (x) => String(x.id || '').startsWith(id);
export const FINDS = [
  { id: 'bells', name: 'Church bells', hint: 'Tap a church tower and its bells will ring.', when: 'At any time', date: null, time: null, at: [0.2904, 0.314, 0.7] },
  { id: 'minerva', name: 'The Minerva', hint: 'The first steamship on Lake Zurich. She sails here on 20 June, the day she was launched in 1835.', when: '20 June', date: [6, 20], time: '10:30', at: [0.62, 0.66, 0.5] },
  { id: 'research_boat', name: 'Research boat', hint: 'A small boat from the university\'s lake station that takes water samples off Kilchberg.', when: 'On certain weekdays', at: [0.6, 0.7, 0.6] },
  { id: 'paddle_steamer', name: 'Paddle steamer', hint: 'An old paddle steamer. It runs on the lake in the warm months.', when: 'Spring to autumn', is: (x) => x.kind === 'boat' && /paddle/i.test(`${x.title} ${x.sub}`), date: [7, 12], time: '14:00', at: [0.6, 0.7, 0.4] },
  { id: 'diver', name: 'Diving tower', hint: 'Someone jumping from the 3 metre tower at the Seebad. Look on a summer day.', when: 'Summer days', is: day('seebad:sprungturm'), date: [7, 12], time: '15:00', at: [0.41, 0.72, 0.9] },
  { id: 'ducklings', name: 'Duck family', hint: 'A duck walking her ducklings to the lake, early in the morning.', when: 'Dry mornings from spring to autumn, 05:45 to 07:30', is: (x) => /duckling_parade/.test(x.id), date: [6, 12], time: '06:30', at: [0.67, 0.505, 0.9] },
  { id: 'heron', name: 'Grey heron', hint: 'A big grey bird that stands still in the reeds by the lake.', when: 'By day, on the shore', is: day('heron:'), date: [6, 12], time: '09:00', at: [0.3349, 0.797, 0.9] },
  { id: 'cow', name: 'Cows with bells', hint: 'The cows at the Stockengut. You can hear their bells when you are close.', when: 'Spring to autumn', is: day('cow:'), date: [6, 12], time: '10:00', at: [0.62, 0.2, 0.8] },
  { id: 'schwinget', name: 'Kilchberger Schwinget', hint: 'Swiss wrestling at the Stockengut, on the first Saturday of September.', when: 'First Saturday of September', date: [9, 6, 1], time: '10:00', at: [0.62, 0.2, 0.7] },
  { id: 'chocolatier', name: 'Chocolatier', hint: 'A chocolatier at work by the chocolate factory.', when: 'While the factory is open', is: (x) => /chocolatier/.test(x.id), date: [6, 12], time: '14:00', at: [0.36, 0.6, 0.9] },
  { id: 'mx5', name: 'Grey MX-5', hint: 'A small grey roadster that drives around Kilchberg. The roof is down when the weather is good.', when: 'Several times a day', is: (x) => x.id === 'own_mx5' },
  { id: 'cyclist', name: 'Cyclist', hint: 'A cyclist on a two-hour ride around Kilchberg.', when: 'Dry days', is: (x) => x.id === 'own_cyclist' },
  { id: 'thomas_mann', name: 'Thomas Mann', hint: 'The writer lived in Kilchberg. He walks to the church around sunset.', when: 'Every evening around sunset', is: (x) => /thomas_mann/.test(`${x.id} ${x.citizenId || ''}`), date: [6, 12], time: '21:20', at: [0.27779, 0.34261, 0.9] },
  { id: 'meyer_lamp', name: 'C. F. Meyer\'s lamp', hint: 'The poet lived in Kilchberg. Look for a lit window late in the evening, with pages flying out of it.', when: 'Every night, 22:45 to 01:15', date: [10, 14], time: '23:05:20', weather: 'sunny', at: [0.3605, 0.4485, 1] },
  { id: 'plater', name: 'Count Plater', hint: 'A Polish count who lived in Kilchberg. He comes out when the moon is bright, with a paper crown.', when: 'Clear nights around full moon, 23:15 to 01:30', date: 'full moon', time: '23:21:15', weather: 'sunny', at: [0.2965, 0.4845, 1], meet: 'egg:plater' },
  { id: 'fox', name: 'Fox', hint: 'Foxes walk through the streets at night.', when: 'At night', is: day('fox:') },
  { id: 'hedgehog', name: 'Hedgehog', hint: 'Hedgehogs are out at night, but not in winter.', when: 'Nights from spring to autumn', is: day('hedgehog:') },
  { id: 'owl', name: 'Tawny owl', hint: 'It sits in the trees at night. You will probably hear it first.', when: 'At night', is: day('owl:') },
  { id: 'umbrellas', name: 'Umbrellas', hint: 'People open their umbrellas when it rains.', when: 'When it rains by day', seen: (s) => s.eggs.includes('umbrellas') && s.close, date: null, time: '12:10', weather: 'rain', at: [0.45, 0.38, 0.8] },
  { id: 'meteor', name: 'Shooting stars', hint: 'You can see them on clear summer nights. Most of them come around 12 August.', when: 'Clear summer nights, most of them 11 to 13 August', seen: (s) => (s.eggs.includes('perseids') || s.eggs.includes('shootingStars')) && !s.eggs.includes('august1Reflections'), date: [8, 12], time: '23:30', weather: 'sunny', at: [0.6, 0.6, 0.16] },
  { id: 'national_day', name: '1 August fireworks', hint: 'Fireworks for the Swiss National Day.', when: '1 August, 21:15 to 23:15', seen: (s) => s.eggs.includes('august1Reflections'), date: [8, 1], time: '22:00', weather: 'sunny', at: [0.5, 0.52, 0.09] },
  { id: 'raebeliechtli', name: 'Räbeliechtli', hint: 'Children walk through the village with turnip lanterns, on the first Thursday of November.', when: 'First Thursday of November, from 18:00', is: day('event:raebeliechtli'), date: [11, 4, 1], time: '18:45', weather: 'sunny', at: [0.55, 0.22, 0.8], meet: 'event:raebeliechtli' },
  { id: 'samichlaus', name: 'Samichlaus', hint: 'Samichlaus, Schmutzli and their donkey walk through the town on the evening of 6 December.', when: '6 December, from dusk to midnight', date: [12, 6], time: '18:36:30', at: [0.525, 0.388, 1], meet: 'samichlaus:samichlaus' },
  { id: 'chlausmarkt', name: 'Chlausmarkt', hint: 'The Christmas market in Kilchberg.', when: 'Advent', is: day('event:chlausmarkt'), at: [0.527, 0.383, 0.9] },
  { id: 'snowman', name: 'Snowman', hint: 'Children build snowmen when there is snow.', when: 'When there is snow', is: (x) => /snowman/i.test(x.title), date: [1, 14], time: '13:00', weather: 'snow' },
  { id: 'snowball', name: 'Snowball fight', hint: 'Children throw snowballs at school during the break, when there is snow.', when: 'School breaks in the snow', is: (x) => /snowball_/.test(x.id), weather: 'snow' },
  { id: 'sledding', name: 'Sledding', hint: 'Children sledding down the hill by the church, when there is snow.', when: 'When there is snow', is: day('event:kirchhuegel'), weather: 'snow' },
  { id: 'giacometti', name: 'Giacometti windows', hint: 'The church windows by Augusto Giacometti light up the snow in colour on winter evenings.', when: 'December to February, from dark until 21:30', date: [1, 15], time: '18:26:30', weather: 'snow', at: [0.2845, 0.322, 1] },
  { id: 'alpenglow', name: 'Alpenglow', hint: 'The Alps turn pink after sunset on some clear evenings.', when: 'Clear evenings, just after sunset', seen: (s) => s.eggs.includes('alpenglow'), date: null, at: [0.6, 0.6, 0.12] },
  { id: 'new_year', name: 'New Year fireworks', hint: 'Fireworks at midnight on 31 December.', when: '31 December, 23:55 to 00:15', seen: (s) => s.eggs.includes('nyeFireworks'), date: [12, 31], time: '23:58', weather: 'sunny', at: [0.5, 0.52, 0.09] },
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** A stamp as a picture; one that is not found yet shows only its shape in the dark. */
export const stampSvg = (id, got = true) => `<svg class="stamp-art${got ? '' : ' is-dark'}" viewBox="0 0 40 40" aria-hidden="true">${ART[id] ? ART[id]() : ''}</svg>`;

export function createAlbum({ storage = null, onNew = () => {} } = {}) {
  let got = {};
  try { const raw = storage && JSON.parse(storage.getItem(KEY) || '{}'); if (raw && typeof raw === 'object') got = raw; } catch { got = {}; }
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

  const stamp = (f) => `<button class="stamp${got[f.id] ? ' is-got' : ''}" type="button" data-stamp="${f.id}"><span class="stamp-paper">${stampSvg(f.id, !!got[f.id])}</span><span class="stamp-name">${esc(f.name)}</span></button>`;
  function page() {
    const n = count();
    return { kind: 'album', id: 'album', title: 'Kilchberg album', sub: n ? `${n} of ${FINDS.length} stamps` : `${FINDS.length} stamps to find`, html: `<p class="lc-note">${n === FINDS.length ? 'You have found them all. Well done!' : 'Things to find in the diorama. Tap one when you see it and you get its stamp. Tap an empty stamp for a hint.'}</p><div class="stamps">${FINDS.map(stamp).join('')}</div>` };
  }
  function one(id) {
    const f = byId.get(id), have = !!got[id];
    return { kind: 'stamp', id, title: f.name, sub: have ? f.when : `Not found yet · ${f.when}`, go: have && f.at && f.time !== undefined, html: `<div class="stamp-big${have ? ' is-got' : ''}"><span class="stamp-paper">${stampSvg(id, have)}</span></div><p class="lc-note lc-story">${esc(f.hint)}</p>${have && typeof got[id] === 'string' ? `<p class="lc-note">Found on ${esc(got[id])}.</p>` : ''}` };
  }
  return { found, tapped, look, page, one, count, has: (id) => !!got[id], get: (id) => byId.get(id), total: FINDS.length };
}
