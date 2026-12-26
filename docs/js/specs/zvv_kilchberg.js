/**
 * The ZVV bus lines of Kilchberg (ZH) with their real stops and times. Written by pipeline/bus_timetable.py; do not edit by hand.
 *
 * Times: Swiss public timetable valid from 13 December 2026, read through transport.opendata.ch. Courses: OpenStreetMap contributors (ODbL).
 * `trips`: per kind of day (wd Monday to Friday, sa Saturday, su Sunday and public holidays, night the nights after Friday and Saturday) a list of
 * [minutes from the first stop to every stop, departures at the first stop as hhmm]. 2424 is 00:24 of the same service day.
 * The course on the streets and the places of the stops are `buses[roadId]` in data/kilchberg_town.json.
 */

const freeze = (o) => { for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v); return Object.freeze(o); };

export const ZVV_KILCHBERG_ROUTES = freeze([
  {
    id: "zvv_161", line: "161", operator: "ZVV", name: "Zürich, Bürkliplatz – Kilchberg, Neuweid", vehicleType: "bus_artic",
    corridorSegments: [{"roadId": "zvv_161", "fromFrac": 0, "toFrac": 1}],
    stops: [
      {"poiId": "poi_bus_weinberg", "name": "Weinbergstrasse", "dwellSec": 5},
      {"poiId": "poi_bus_hornhalden", "name": "Hornhaldenstrasse", "dwellSec": 5},
      {"poiId": "poi_bus_paradiessteig", "name": "Paradiessteig", "dwellSec": 5},
      {"poiId": "poi_bus_sanatorium", "name": "Sanatorium", "dwellSec": 5},
      {"poiId": "poi_bus_gemeindehaus", "name": "Gemeindehaus", "dwellSec": 5},
      {"poiId": "poi_bus_schwelle", "name": "Schwelle", "dwellSec": 8},
      {"poiId": "poi_bus_auf_brunnen", "name": "Auf Brunnen", "dwellSec": 5},
      {"poiId": "poi_bus_kirche", "name": "Kirche", "dwellSec": 5},
      {"poiId": "poi_bus_neuweid", "name": "Neuweid", "dwellSec": 5},
    ],
    legs: [
      {
        to: "Kilchberg, Neuweid",
        stops: ["poi_bus_weinberg", "poi_bus_hornhalden", "poi_bus_paradiessteig", "poi_bus_sanatorium", "poi_bus_gemeindehaus", "poi_bus_schwelle", "poi_bus_auf_brunnen", "poi_bus_kirche", "poi_bus_neuweid"],
        trips: {
          wd: [
            ["0 1 2 3 3 4 5 6 7", "0608 0638 0700 0715 0730 0745 0800 0815 0830 2108 2138 2208 2238 2308 2338 2408"],
            ["0 1 2 3 4 4 5 6 7", "0845 0900 0915 0930 0945 1009 1039 1109 1139 1209 1239 1309 1339 1409 1439 1509 1530 1545 1600 1843 1858 1913 1928 1943 2009 2039"],
            ["0 1 2 2 3 4 5 6 7", "1616 1631 1646 1701 1716 1731 1746 1801 1816 1831"],
          ],
          sa: [
            ["0 1 2 3 3 4 5 6 7", "0608 0638 0708 0738 2108 2138 2208 2238 2308 2338 2408"],
            ["0 1 1 2 3 4 5 5 6", "0809 0839 0909 0939 1009"],
            ["0 1 2 3 4 4 5 6 7", "1038 1108 1138 1208 1238 1308 1338 1408 1438 1508 1538 1608 1638 1708 1738 1808 1839 1909 1939 2009 2039"],
          ],
          su: [
            ["0 1 2 3 3 4 5 6 7", "0638 0708 0738 0808 0838 0908 0938 1007 2108 2138 2208 2238 2308 2338 2408"],
            ["0 1 1 2 3 4 5 5 6", "1038 1108 1138 1208 1238 1308 1338 1408 1438 1508 1538 1608 1638 1708 1738 1808 1839 1909 1939 2009 2039"],
          ],
        },
      },
      {
        to: "Zürich, Bürkliplatz",
        stops: ["poi_bus_neuweid", "poi_bus_kirche", "poi_bus_auf_brunnen", "poi_bus_schwelle", "poi_bus_gemeindehaus", "poi_bus_sanatorium", "poi_bus_paradiessteig", "poi_bus_hornhalden", "poi_bus_weinberg"],
        trips: {
          wd: [
            ["0 1 2 2 3 4 5 5 6", "0558 0624 1957 2058 2128 2158 2228 2258 2328 2358"],
            ["0 1 2 3 4 4 5 6 7", "0639 0654 0709 0724 0739 0754 0809 0824 0839 0854 0909 0924 0939 0957 1027 1057 1127 1157 1227 1257 1327 1357 1427 1457 1527 1539 1554 1609 1624 1639 1654 1709 1724 1739 1754 1809 1824 1839 1854 1909 1927 2027"],
          ],
          sa: [
            ["0 1 2 2 3 4 5 5 6", "0558 0628 0658 0728 2058 2128 2158 2228 2258 2328 2358"],
            ["0 1 2 3 4 4 5 6 7", "0757 0827 0857 0927 0957 1027 1057 1127 1157 1227 1257 1327 1357 1427 1457 1527 1557 1627 1657 1727 1757 1827 1857 1927 1957 2027"],
          ],
          su: [
            ["0 1 2 2 3 4 5 5 6", "0628 0658 0728 0758 0828 0858 0928 0958 2058 2128 2158 2228 2258 2328 2358"],
            ["0 1 2 3 4 4 5 6 7", "1027 1057 1127 1157 1227 1257 1329 1357 1427 1457 1527 1557 1627 1657 1727 1757 1827 1857 1927 1957 2027"],
          ],
        },
      },
    ],
  },
  {
    id: "zvv_162", line: "162", operator: "ZVV", name: "Kilchberg, Bahnhof – Asp", vehicleType: "bus_rigid",
    corridorSegments: [{"roadId": "zvv_162", "fromFrac": 0, "toFrac": 1}],
    stops: [
      {"poiId": "poi_bus_neuweid", "name": "Neuweid", "dwellSec": 5},
      {"poiId": "poi_bus_kirche", "name": "Kirche", "dwellSec": 5},
      {"poiId": "poi_bus_auf_brunnen", "name": "Auf Brunnen", "dwellSec": 5},
      {"poiId": "poi_bus_schwelle", "name": "Schwelle", "dwellSec": 8},
      {"poiId": "poi_bus_schulhaus_dorf", "name": "Schulhaus Dorfstrasse", "dwellSec": 5},
      {"poiId": "poi_bus_bahnhof", "name": "Bahnhof", "dwellSec": 9},
    ],
    legs: [
      {
        to: "Kilchberg, Bahnhof",
        stops: ["poi_bus_neuweid", "poi_bus_kirche", "poi_bus_auf_brunnen", "poi_bus_schwelle", "poi_bus_schulhaus_dorf", "poi_bus_bahnhof"],
        trips: {
          wd: [
            ["0 1 2 3 4 6", "0528 0558 0628 0658 1629 1659 1729 1759 1829 1858 1928 1958 2028 2058 2128 2158 2228 2258 2328 2358"],
            ["0 1 2 3 5 6", "0729 0759 0829"],
            ["0 0 1 2 4 5", "0859 0929 0959 1029 1059 1129 1159 1229 1259 1329 1359 1429 1459 1529 1559"],
          ],
          sa: [
            ["0 1 2 3 4 6", "0658 0728 0758 0828 0858 0928 0958 1028 1058 1128 1158 1228 1258 1328 1358 1428 1458 1528 1558 1628 1658 1728 1758 1828 1858 1928 1958 2028 2058 2128 2158 2228 2258 2328 2358"],
          ],
        },
      },
      {
        to: "Kilchberg, Asp",
        stops: ["poi_bus_bahnhof", "poi_bus_schulhaus_dorf", "poi_bus_schwelle", "poi_bus_auf_brunnen", "poi_bus_kirche", "poi_bus_neuweid"],
        trips: {
          wd: [
            ["0 1 3 4 4 5", "0544 0614 0644 1844 1914 1944 2014 2044 2114 2144 2214 2244 2314 2344 2414"],
            ["0 1 3 4 5 6", "0714 0744 0814 1614 1644 1714 1744 1814"],
            ["0 1 2 3 4 5", "0844 0914 0944 1014 1044 1114 1144 1214 1244 1314 1344 1414 1444 1514 1544"],
          ],
          sa: [
            ["0 1 3 4 4 5", "0714 0744 0814 0844 0914 0944 1014 1044 1114 1144 1214 1244 1314 1344 1414 1444 1514 1544 1614 1644 1714 1744 1814 1844 1914 1944 2014 2044 2114 2144 2214 2244 2314 2344 2414"],
          ],
        },
      },
    ],
  },
  {
    id: "zvv_163", line: "163", operator: "ZVV", name: "Kilchberg, Bahnhof – Schlimbergstrasse", vehicleType: "bus_rigid",
    corridorSegments: [{"roadId": "zvv_163", "fromFrac": 0, "toFrac": 1}],
    stops: [
      {"poiId": "poi_bus_bahnhof", "name": "Bahnhof", "dwellSec": 9},
      {"poiId": "poi_bus_bendlikon", "name": "Bendlikon", "dwellSec": 7},
      {"poiId": "poi_bus_lindt", "name": "Lindt & Sprüngli", "dwellSec": 8},
      {"poiId": "poi_bus_schoorenstrasse", "name": "Schoorenstrasse", "dwellSec": 5},
      {"poiId": "poi_bus_schulhaus_dorf", "name": "Schulhaus Dorfstrasse", "dwellSec": 5},
      {"poiId": "poi_bus_schwelle", "name": "Schwelle", "dwellSec": 8},
      {"poiId": "poi_bus_gemeindehaus", "name": "Gemeindehaus", "dwellSec": 5},
      {"poiId": "poi_bus_gottlieb_binder", "name": "Gottlieb-Binder", "dwellSec": 5},
      {"poiId": "poi_bus_stockengut", "name": "Stockengut", "dwellSec": 5},
      {"poiId": "poi_bus_breitloo", "name": "Breitloo", "dwellSec": 5},
      {"poiId": "poi_bus_schlimberg", "name": "Schlimbergstrasse", "dwellSec": 5},
    ],
    legs: [
      {
        to: "Kilchberg, Schlimbergstrasse",
        stops: ["poi_bus_bahnhof", "poi_bus_bendlikon", "poi_bus_lindt", "poi_bus_schoorenstrasse", "poi_bus_schulhaus_dorf", "poi_bus_schwelle", "poi_bus_gemeindehaus", "poi_bus_gottlieb_binder", "poi_bus_stockengut", "poi_bus_breitloo", "poi_bus_schlimberg"],
        trips: {
          wd: [
            ["0 1 2 3 5 7 8 9 10 11 12", "0558 0628 0658 0728 0758 0828 0858 0928 0958 1028 1058 1128 1158 1228 1258 1328 1358 1428 1458 1528 1558 1858 1928 1958 2028 2058 2128 2158 2228 2258 2328 2358 2428"],
            ["0 1 2 4 5 8 8 10 11 12 13", "1628 1658 1728 1758 1828"],
          ],
          sa: [
            ["0 1 2 3 5 7 8 9 10 11 12", "0728 0758 0828 0858 0928 0958 1028 1058 1128 1158 1228 1258 1328 1358 1428 1458 1528 1558 1628 1658 1728 1758 1828 1858 1928 1958 2028 2058 2128 2158 2228 2258 2328 2358 2428"],
          ],
          su: [
            ["0 1 2 3 5 7 8 9 10 11 12", "0758 0828 0858 0928 0958 1028 1058 1128 1158 1228 1258 1328 1358 1428 1458 1528 1558 1628 1658 1728 1758 1828 1858 1928 1958"],
          ],
        },
      },
      {
        to: "Kilchberg, Bahnhof",
        stops: ["poi_bus_schlimberg", "poi_bus_gemeindehaus", "poi_bus_schwelle", "poi_bus_schulhaus_dorf", "poi_bus_schoorenstrasse", "poi_bus_lindt", "poi_bus_bendlikon", "poi_bus_bahnhof"],
        trips: {
          wd: [
            ["0 1 2 4 5 6 8 9", "0541 0611 0641 1841 1911 1941 2011 2041 2111 2141 2211 2241 2311 2341 2411"],
            ["0 1 2 4 6 7 8 10", "0711 0741 0811"],
            ["0 1 2 4 5 7 8 9", "0841 0911 0941 1011 1041 1111 1141 1211 1241 1311 1341 1411 1441 1511 1541 1611 1641 1711 1741 1811"],
          ],
          sa: [
            ["0 1 2 4 5 6 8 9", "0711 0741 0811 0841 0911 0941 1011 1041 1111 1141 1211 1241 1311 1341 1411 1441 1511 1541 1611 1641 1711 1741 1811 1841 1911 1941 2011 2041 2111 2141 2211 2241 2311 2341 2411"],
          ],
          su: [
            ["0 1 2 4 5 6 8 9", "0741 0811 0841 0911 0941 1011 1041 1111 1141 1211 1241 1311 1341 1411 1441 1511 1541 1611 1641 1711 1741 1811 1841 1911 1941"],
          ],
        },
      },
    ],
  },
  {
    id: "zvv_165_sb", line: "165", operator: "ZVV", name: "Zürich, Bürkliplatz – Rüschlikon, Park im Grüene", vehicleType: "bus_artic",
    corridorSegments: [{"roadId": "zvv_165_sb", "fromFrac": 0, "toFrac": 1}],
    stops: [
      {"poiId": "poi_bus_paradies", "name": "Paradiesstrasse", "dwellSec": 5},
      {"poiId": "poi_bus_bendlikon", "name": "Bendlikon", "dwellSec": 7},
      {"poiId": "poi_bus_lindt", "name": "Lindt & Sprüngli", "dwellSec": 8},
      {"poiId": "poi_bus_schooren", "name": "Schooren", "dwellSec": 5},
    ],
    legs: [
      {
        to: "Rüschlikon, Park im Grüene",
        stops: ["poi_bus_paradies", "poi_bus_bendlikon", "poi_bus_lindt", "poi_bus_schooren"],
        trips: {
          wd: [
            ["0 1 1 2", "0554 0624 2054 2124 2154 2224 2254 2324 2354 2424"],
            ["0 1 2 3", "0653 0708 0723 0738 0753 0808 0823 0838"],
            ["0 2 2 3", "0853 0908 0923 0953 1023 1053 1123 1153 1223 1253 1323 1353 1423 1453 1523 1538 1553 1608 1851 1906 1921 1936 1954 2024"],
            ["0 1 2 2", "1624 1639 1654 1709 1724 1739 1754 1809 1824 1839"],
          ],
          sa: [
            ["0 1 1 2", "0624 0654 0724 2054 2124 2154 2224 2254 2324 2354 2424"],
            ["0 1 2 3", "0754 0824 0854 0924 0954"],
            ["0 2 2 3", "1023 1053 1123 1153 1223 1253 1323 1353 1423 1453 1523 1553 1623 1653 1723 1753 1824 1854 1924 1954 2024"],
          ],
          su: [
            ["0 1 1 2", "0654 0724 0754 0824 0854 0924 0954 2054 2124 2154 2224 2254 2324 2354 2424"],
            ["0 1 2 3", "1023 1053 1123 1153 1223 1253 1323 1353 1423 1453 1523 1553 1623 1653 1723 1753 1824 1854 1924 1954 2024"],
          ],
        },
      },
    ],
  },
  {
    id: "zvv_165_nb", line: "165", operator: "ZVV", name: "Rüschlikon, Park im Grüene – Zürich, Bürkliplatz", vehicleType: "bus_artic",
    corridorSegments: [{"roadId": "zvv_165_nb", "fromFrac": 0, "toFrac": 1}],
    stops: [
      {"poiId": "poi_bus_schooren", "name": "Schooren", "dwellSec": 5},
      {"poiId": "poi_bus_lindt", "name": "Lindt & Sprüngli", "dwellSec": 8},
      {"poiId": "poi_bus_bendlikon", "name": "Bendlikon", "dwellSec": 7},
      {"poiId": "poi_bus_paradies", "name": "Paradiesstrasse", "dwellSec": 5},
    ],
    legs: [
      {
        to: "Zürich, Bürkliplatz",
        stops: ["poi_bus_schooren", "poi_bus_lindt", "poi_bus_bendlikon", "poi_bus_paradies"],
        trips: {
          wd: [
            ["0 1 2 3", "0546 0616 0635 0650 0705 0720 0735 0750 0805 0820 0835 2046 2116 2146 2216 2246 2316 2346 2416"],
            ["0 1 1 3", "0849 0904 0919 0934 0949 1017 1047 1117 1147 1217 1247 1317 1347 1417 1447 1517 1537 1549 1604 1849 1904 1919 1947 2017"],
            ["0 0 1 2", "1620 1635 1650 1705 1720 1735 1750 1805 1820 1835"],
          ],
          sa: [
            ["0 1 2 3", "0616 0646 0716 2046 2116 2146 2216 2246 2316 2346 2416"],
            ["0 0 1 2", "0747 0817 0847 0917 0947"],
            ["0 1 1 3", "1017 1047 1117 1147 1217 1247 1317 1347 1417 1447 1517 1547 1617 1647 1717 1747 1817 1847 1917 1947 2017"],
          ],
          su: [
            ["0 1 2 3", "0646 0716 0746 0816 0846 0916 0946 2046 2116 2146 2216 2246 2316 2346 2416"],
            ["0 0 1 2", "1017 1047 1117 1147 1217 1247 1317 1347 1417 1447 1517 1547 1617 1647 1717 1747 1817 1847 1917 1947 2017"],
          ],
        },
      },
    ],
  },
  {
    id: "zvv_165_lindt", line: "165", operator: "ZVV", name: "Zürich, Bürkliplatz – Kilchberg, Lindt & Sprüngli", vehicleType: "bus_artic",
    corridorSegments: [{"roadId": "zvv_165_lindt", "fromFrac": 0, "toFrac": 1}],
    stops: [
      {"poiId": "poi_bus_paradies", "name": "Paradiesstrasse", "dwellSec": 5},
      {"poiId": "poi_bus_bendlikon", "name": "Bendlikon", "dwellSec": 7},
      {"poiId": "poi_bus_lindt", "name": "Lindt & Sprüngli", "dwellSec": 8},
    ],
    legs: [
      {
        to: "Kilchberg, Lindt & Sprüngli",
        stops: ["poi_bus_paradies", "poi_bus_bendlikon", "poi_bus_lindt"],
        trips: {
          wd: [
            ["0 2 2", "0938 1001 1016 1031 1046 1101 1116 1131 1146 1201 1216 1231 1246 1301 1316 1331 1346 1401 1416 1431 1446 1501 1516"],
          ],
          sa: [
            ["0 1 2", "0946 1001"],
            ["0 2 2", "1016 1031 1046 1101 1116 1131 1146 1201 1216 1231 1246 1301 1316 1331 1346 1401 1416 1431 1446 1501 1516 1531 1546 1601 1616 1631 1646 1701 1716 1731 1746 1801 1816 1831 1846 1901"],
          ],
          su: [
            ["0 1 1", "0946 1001"],
            ["0 1 2", "1016 1031 1046 1101 1116 1131 1146 1201 1216 1231 1246 1301 1316 1331 1346 1401 1416 1431 1446 1501 1516 1531 1546 1601 1616 1631 1646 1701 1716 1731 1746 1801 1816 1831 1846 1901"],
          ],
        },
      },
      {
        to: "Zürich, Bürkliplatz",
        stops: ["poi_bus_lindt", "poi_bus_bendlikon", "poi_bus_paradies"],
        trips: {
          wd: [
            ["0 1 2", "0956 1010 1025 1040 1055 1110 1125 1140 1155 1210 1225 1240 1255 1310 1325 1340 1355 1410 1425 1440 1455 1510 1525"],
          ],
          sa: [
            ["0 1 2", "0956 1010 1025 1040 1055 1110 1125 1140 1155 1210 1225 1240 1255 1310 1325 1340 1355 1410 1425 1440 1455 1510 1525 1540 1555 1610 1625 1640 1655 1710 1725 1740 1755 1810 1825 1840 1855 1910"],
          ],
          su: [
            ["0 1 2", "0956 1010 1025 1040 1055 1110 1125 1140 1155 1210 1225 1240 1255 1310 1325 1340 1355 1410 1425 1440 1455 1510 1525 1540 1555 1610 1625 1640 1655 1710 1725 1740 1755 1810 1825 1840 1855 1910"],
          ],
        },
      },
    ],
  },
  {
    id: "zvv_66", line: "66", operator: "ZVV", name: "Zürich – Kilchberg, Kirche", vehicleType: "bus_rigid",
    corridorSegments: [{"roadId": "zvv_66", "fromFrac": 0, "toFrac": 1}],
    stops: [
      {"poiId": "poi_bus_laetten", "name": "Lätten", "dwellSec": 5},
      {"poiId": "poi_bus_breitloo", "name": "Breitloo", "dwellSec": 5},
      {"poiId": "poi_bus_stockengut", "name": "Stockengut", "dwellSec": 5},
      {"poiId": "poi_bus_alterszentrum", "name": "Alterszentrum", "dwellSec": 5},
      {"poiId": "poi_bus_kirche", "name": "Kirche", "dwellSec": 5},
      {"poiId": "poi_bus_baechler", "name": "Bächlerstrasse", "dwellSec": 5},
    ],
    legs: [
      {
        to: "Kilchberg, Kirche",
        stops: ["poi_bus_laetten", "poi_bus_breitloo", "poi_bus_stockengut", "poi_bus_alterszentrum", "poi_bus_kirche"],
        trips: {
          wd: [
            ["0 1 2 3 5", "0543 0558 0613 0628 0646 0847 0902 0917 0932 0947 1002 1017 1032 1047 1102 1117 1132 1147 1202 1217 1232 1247 1302 1317 1332 1347 1402 1417 1432 1447 1502 1517 1532 1547 1602 2016"],
            ["0 2 3 4 5", "0701 0716 0731 0746 0801 0816 0831"],
            ["0 1 2 4 5", "1618 1633 1648 1703 1718 1733 1748 1803 1818 1833 1847 1902 1917 1932 1947 2002"],
            ["0 1 2 3 4", "2030 2045 2100 2115 2130 2145 2200 2215 2230 2248 2303 2318 2333 2348 2403 2418"],
          ],
          sa: [
            ["0 1 2 3 5", "0602 0617 1017 1032 1047 1102 1117 1132 1147 1202 1217 1232 1247 1302 1317 1332 1347 1402 1417 1432 1447 1502 1517 1532 1547 1602 1617 1632 1647 1702 1717 1732 1747 1802 2016"],
            ["0 1 2 3 4", "0633 0648 0703 0718 0733 0748 0803 0818 0833 0848 0903 0917 0932 0947 1002 1817 1832 1847 1902 1917 1932 1947 2002 2030 2045 2100 2115 2130 2145 2200 2215 2230 2248 2303 2318 2333 2348 2403 2418"],
          ],
          su: [
            ["0 1 2 3 5", "0617"],
            ["0 1 2 3 4", "0648 0718 0748 0818 0848 0918 0933 0948 1003 1018 1033 1048 1103 1118 1133 1148 1203 1218 1233 1248 1303 1318 1333 1348 1403 1418 1433 1448 1503 1518 1533 1548 1603 1618 1633 1648 1703 1718 1733 1748 1803 1818 1833 1848 1903 1918 1933 1948 2002 2016 2030 2045 2100 2115 2130 2145 2200 2215 2230 2248 2303 2318 2333 2348 2403 2418"],
            ["0 1 2 4 5", "0902"],
          ],
        },
      },
      {
        to: "Zürich, Morgental",
        stops: ["poi_bus_kirche", "poi_bus_alterszentrum", "poi_bus_stockengut", "poi_bus_breitloo", "poi_bus_baechler"],
        trips: {
          wd: [
            ["0 1 2 3 4", "0538 0553 0838 0853 0908 0923 0938 0953 1008 1023 1038 1053 1108 1123 1138 1153 1208 1223 1238 1253 1308 1323 1338 1353 1408 1423 1438 1453 1508 1523 1538 1553 1838 1853 1908 1923 1938 1953 2008"],
            ["0 0 2 3 4", "0607 0622 0637 0652 0707 0722 0737 0752 0807 0822 1608 1623 1638 1653 1708 1723 1738 1753 1808 1823"],
            ["0 0 2 2 3", "2022 2037 2052 2107 2122 2137 2152 2207 2222 2238 2254 2309 2324 2339 2354 2409 2424"],
          ],
          sa: [
            ["0 0 2 2 3", "0609 0624 0639 0654 0709 0724 0739 0754 0809 0824 0839 0854 0909 0924 0939 0954 1809 1824 1839 1854 1909 1924 1939 1954 2008 2022 2037 2052 2107 2122 2137 2152 2207 2222 2238 2254 2309 2324 2339 2354 2409 2424"],
            ["0 1 2 3 4", "1008 1023 1038 1053 1108 1123 1138 1153 1208 1223 1238 1253 1308 1323 1338 1353 1408 1423 1438 1453 1508 1523 1538 1553 1608 1623 1638 1653 1708 1723 1738 1753"],
          ],
          su: [
            ["0 0 2 2 3", "0624 0654 0724 0754 0824 0854 0909 0924 0939 0954 1009 1024 1039 1054 1109 1124 1139 1154 1209 1224 1239 1254 1309 1324 1339 1354 1409 1424 1439 1454 1509 1524 1539 1554 1609 1624 1639 1654 1709 1724 1739 1754 1809 1824 1839 1854 1909 1924 1939 1954 2008 2022 2037 2052 2107 2122 2137 2152 2207 2222 2238 2254 2309 2324 2339 2354 2409 2424"],
          ],
        },
      },
    ],
  },
  {
    id: "zvv_n16_sb", line: "N16", operator: "ZVV", name: "Zürich – Thalwil, night bus", vehicleType: "bus_artic",
    corridorSegments: [{"roadId": "zvv_n16_sb", "fromFrac": 0, "toFrac": 1}],
    stops: [
      {"poiId": "poi_bus_weinberg", "name": "Weinbergstrasse", "dwellSec": 5},
      {"poiId": "poi_bus_hornhalden", "name": "Hornhaldenstrasse", "dwellSec": 5},
      {"poiId": "poi_bus_paradiessteig", "name": "Paradiessteig", "dwellSec": 5},
      {"poiId": "poi_bus_sanatorium", "name": "Sanatorium", "dwellSec": 5},
      {"poiId": "poi_bus_gemeindehaus", "name": "Gemeindehaus", "dwellSec": 5},
      {"poiId": "poi_bus_schwelle", "name": "Schwelle", "dwellSec": 8},
    ],
    legs: [
      {
        to: "Thalwil, Zentrum",
        stops: ["poi_bus_weinberg", "poi_bus_hornhalden", "poi_bus_paradiessteig", "poi_bus_sanatorium", "poi_bus_gemeindehaus", "poi_bus_schwelle"],
        trips: {
          night: [
            ["0 0 1 1 2 3", "2528 2558 2628 2658 2728 2758 2828"],
          ],
        },
      },
    ],
  },
  {
    id: "zvv_n16_nb", line: "N16", operator: "ZVV", name: "Thalwil – Zürich, night bus", vehicleType: "bus_artic",
    corridorSegments: [{"roadId": "zvv_n16_nb", "fromFrac": 0, "toFrac": 1}],
    stops: [
      {"poiId": "poi_bus_schooren", "name": "Schooren", "dwellSec": 5},
      {"poiId": "poi_bus_lindt", "name": "Lindt & Sprüngli", "dwellSec": 8},
      {"poiId": "poi_bus_bendlikon", "name": "Bendlikon", "dwellSec": 7},
      {"poiId": "poi_bus_paradies", "name": "Paradiesstrasse", "dwellSec": 5},
    ],
    legs: [
      {
        to: "Zürich, Bahnhofstrasse/HB",
        stops: ["poi_bus_schooren", "poi_bus_lindt", "poi_bus_bendlikon", "poi_bus_paradies"],
        trips: {
          night: [
            ["0 0 1 2", "2555 2625 2655 2725 2755 2825"],
          ],
        },
      },
    ],
  },
]);
