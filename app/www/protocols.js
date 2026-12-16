/* Mis Luces - los "idiomas" Bluetooth de cada familia de controladores LED.
 *
 * Magic Lantern, duoCo StripX y LotusLamp X -> tramas 7E ... EF  (ELK-*, MELK-*)
 * LED LAMP                                  -> tramas 7B ... BF  (LEDDMX, LEDCAR) y 7E FF ... EF (LEDBLE)
 * MR Star                                   -> tramas BC ... 55
 * bojialed                                  -> tramas 69 96 ...  (BJ_LED)
 *
 * Fuentes: proyectos publicos dave-code-ruiz/elkbledom, Rxflex/LotusLantern,
 * 8none1/bj_led, 8none1/ledble-ledlamp, nukemberg/cheap-leds (mr-star-ble)
 * y JENSLINJEMZ/ScreenSYNC (LEDDMX).
 */
(function (root) {
  'use strict';

  var clamp = function (v, lo, hi) { return Math.max(lo, Math.min(hi, Math.round(v))); };
  var pct = function (v) { return clamp(v, 1, 100); };

  // Rellena una plantilla: los textos 'r','g','b','i','v' se cambian por su valor.
  function fill(tpl, vars) {
    return tpl.map(function (x) { return typeof x === 'string' ? (vars[x] & 255) : x; });
  }

  // Crea un perfil de la familia 7E..EF a partir de plantillas de bytes.
  function elk(o) {
    return {
      fam: 'elk', app: o.app, chars: o.chars || ['fff3'],
      init: o.init || [],
      on: function () { return [o.on]; },
      off: function () { return [o.off]; },
      color: function (r, g, b) { return [fill(o.color, { r: r, g: g, b: b })]; },
      brightness: function (p) { return [fill(o.bri, { i: pct(p) })]; },
      effect: function (n) { return [fill(o.fx, { v: n })]; },
      speed: function (p) { return [fill(o.spd, { v: pct(p) })]; }
    };
  }

  var ON_A = [0x7e, 0, 4, 0xf0, 0, 1, 0xff, 0, 0xef], OFF_A = [0x7e, 0, 4, 0, 0, 0, 0xff, 0, 0xef];
  var ON_4 = [0x7e, 4, 4, 0xf0, 0, 1, 0xff, 0, 0xef], OFF_4 = [0x7e, 4, 4, 0, 0, 0, 0xff, 0, 0xef];
  var ON_7 = [0x7e, 7, 4, 0xff, 0, 1, 2, 1, 0xef], OFF_7 = [0x7e, 7, 4, 0, 0, 0, 2, 1, 0xef];
  var ON_1 = [0x7e, 0, 4, 1, 0, 0, 0, 0, 0xef];
  var COL_0 = [0x7e, 0, 5, 3, 'r', 'g', 'b', 0, 0xef];
  var COL_7 = [0x7e, 7, 5, 3, 'r', 'g', 'b', 0x0a, 0xef];
  var BRI_4 = [0x7e, 4, 1, 'i', 0xff, 0, 0xff, 0, 0xef];
  var FX_0 = [0x7e, 0, 3, 'v', 3, 0, 0, 0, 0xef];
  var FX_7 = [0x7e, 7, 3, 'v', 3, 0xff, 0xff, 0, 0xef];
  var FX_M = [0x7e, 5, 3, 'v', 6, 0xff, 0xff, 0, 0xef];
  var SP_0 = [0x7e, 0, 2, 'v', 0, 0, 0, 0, 0xef];
  var SP_7 = [0x7e, 7, 2, 'v', 0, 0, 0, 0, 0xef];
  var SP_M = [0x7e, 4, 2, 'v', 0xff, 0xff, 0xff, 0, 0xef];
  var MELK_INIT = [[0x7e, 0x07, 0x83], [0x7e, 0x04, 0x04]];
  var LOTUS = 'duoCo StripX / LotusLamp X';

  var P = {
    elk: elk({ app: LOTUS, on: ON_A, off: OFF_A, color: COL_0,
      bri: [0x7e, 0, 1, 'i', 0xff, 0, 0xff, 0, 0xef], fx: FX_0, spd: SP_0 }),
    bledom4: elk({ app: LOTUS, on: ON_4, off: OFF_4, color: COL_7,
      bri: [0x7e, 4, 1, 'i', 1, 0xff, 2, 1, 0xef], fx: FX_7, spd: SP_7 }),
    bledob: elk({ app: LOTUS, on: ON_7, off: OFF_7, color: COL_7,
      bri: [0x7e, 4, 1, 'i', 1, 0xff, 2, 1, 0xef], fx: FX_7, spd: SP_7 }),
    bleddm: elk({ app: LOTUS, on: ON_4, off: OFF_4, color: COL_0, bri: BRI_4, fx: FX_0, spd: SP_0 }),
    btc: elk({ app: LOTUS, on: ON_A, off: OFF_A, color: [0x7e, 0, 5, 3, 'r', 'g', 'b', 0x0a, 0xef],
      bri: [0x7e, 0, 1, 'i', 0, 0, 0, 0, 0xef], fx: [0x7e, 0, 3, 'v', 3, 0xff, 0xff, 0, 0xef], spd: SP_0 }),
    lampl: elk({ app: 'LotusLamp X', on: ON_1, off: OFF_A, color: COL_0, bri: BRI_4, fx: FX_0, spd: SP_0 }),
    bulb2: elk({ app: LOTUS, on: ON_A, off: ON_1, color: COL_0, bri: BRI_4, fx: FX_0, spd: SP_0 }),
    melk: elk({ app: 'Magic Lantern', init: MELK_INIT, on: ON_1, off: OFF_A, color: COL_0,
      bri: BRI_4, fx: FX_M, spd: SP_M }),
    melkoa21: elk({ app: 'Magic Lantern', init: MELK_INIT, on: ON_4, off: OFF_4, color: COL_0,
      bri: [0x7e, 4, 1, 'i', 1, 0xff, 0xff, 0, 0xef], fx: FX_M, spd: SP_M }),
    melkog10: elk({ app: 'Magic Lantern', init: MELK_INIT, on: ON_7,
      off: [0x7e, 7, 4, 0, 0, 0, 2, 0, 0xef], color: COL_0,
      bri: BRI_4, fx: FX_M, spd: SP_M }),
    ledgen: elk({ app: 'LED LAMP', chars: ['ffe1'], on: [0x7e, 4, 4, 1, 0xff, 0xff, 0xff, 0, 0xef],
      off: [0x7e, 4, 4, 0, 0, 0, 0, 0, 0xef], color: [0x7e, 7, 5, 3, 'r', 'b', 'g', 0, 0xef],
      bri: [0x7e, 4, 1, 'i', 0xff, 0xff, 0xff, 0, 0xef],
      fx: [0x7e, 5, 3, 'v', 3, 0xff, 0xff, 0, 0xef], spd: SP_0 }),
    ledble: elk({ app: 'LED LAMP', chars: ['ffe1'], on: [0x7e, 0xff, 4, 1, 0xff, 0xff, 0xff, 0xff, 0xef],
      off: [0x7e, 0xff, 4, 0, 0xff, 0xff, 0xff, 0xff, 0xef],
      color: [0x7e, 0xff, 5, 3, 'r', 'g', 'b', 0xff, 0xef],
      bri: [0x7e, 0xff, 1, 'i', 0, 0xff, 0xff, 0xff, 0xef],
      fx: [0x7e, 0xff, 3, 'v', 3, 0xff, 0xff, 0xff, 0xef],
      spd: [0x7e, 0xff, 2, 'v', 0, 0xff, 0xff, 0xff, 0xef] })
  };
  P.ledble.fam = 'ledble';
  P.ledgen.fam = 'ledgen';

  // Variante cifrada: solo para controladores cuyo nombre incluye "ELK-*" literal.
  var PRESET = [0x2a, 0x7f, 0xc1, 0x94, 0x33, 0xde, 0x45, 0xe0, 0x8b, 0x11, 0x5c, 0xa6, 0x09, 0xf2, 0x7d, 0xb8];
  function encrypt(frame, rnd) {
    var f = frame.slice(), out = [], i;
    f[0] = 0xaa; f[8] = 0x55;
    if (!rnd) { rnd = []; for (i = 0; i < 12; i++) rnd.push(Math.floor(Math.random() * 256)); }
    for (i = 0; i < 9; i++) {
      var ks = ((rnd[i] * 27) & 255) ^ ((rnd[(i + 3) % 12] + 55) & 255) ^ (rnd[(i + 7) % 12] >> 2) ^ ((i * 85) & 255);
      out.push((f[i] ^ ks) & 255);
    }
    for (i = 0; i < 12; i++) out.push(rnd[i] ^ PRESET[i % 16]);
    return out;
  }
  P.elkenc = elk({ app: LOTUS, on: [0x7e, 4, 4, 1, 0, 1, 0xff, 0, 0xef], off: [0x7e, 4, 4, 0, 0, 0, 0xff, 0, 0xef],
    color: [0x7e, 7, 5, 3, 'r', 'g', 'b', 0x10, 0xef], bri: [0x7e, 4, 1, 'i', 0, 0xff, 0xff, 0, 0xef],
    fx: [0x7e, 5, 3, 'v', 3, 0xff, 0xff, 0, 0xef], spd: SP_M });
  P.elkenc.fam = 'elkenc';
  ['on', 'off', 'brightness', 'effect'].forEach(function (k) {
    var plain = P.elkenc[k];
    P.elkenc[k] = function (x) { return plain(x).map(function (f) { return encrypt(f); }); };
  });

  // LED LAMP con controlador LEDDMX / LEDCAR.
  function dmx(on, off) {
    return {
      fam: 'leddmx', app: 'LED LAMP', chars: ['ffe1'], init: [],
      on: function () { return [on]; },
      off: function () { return [off]; },
      color: function (r, g, b) { return [[0x7b, 0xff, 7, r, g, b, 0, 0xff, 0xbf]]; },
      // El nivel nunca baja de 1: con 0 algunos controladores saltan al maximo.
      brightness: function (p) { p = pct(p); return [[0x7b, 0xff, 1, Math.max(1, Math.floor(p * 32 / 100)), p, 0, 0xff, 0xff, 0xbf]]; },
      effect: function (n) { return [[0x7b, 0xff, 3, n & 255, 0xff, 0xff, 0xff, 0xff, 0xbf]]; },
      speed: function (p) { return [[0x7b, 0xff, 2, pct(p), 0xff, 0, 0xff, 0xff, 0xbf]]; }
    };
  }
  P.leddmx = dmx([0x7b, 0xff, 4, 3, 0xff, 0xff, 0xff, 0xff, 0xbf], [0x7b, 0xff, 4, 2, 0xff, 0xff, 0xff, 0xff, 0xbf]);
  P.leddmxb = dmx([0x7b, 4, 4, 1, 0xff, 0xff, 0xff, 0xff, 0xbf], [0x7b, 4, 4, 0, 0xff, 0xff, 0xff, 0xff, 0xbf]);

  function rgbToHs(r, g, b) {
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, h = 0;
    if (d) {
      if (mx === r) h = ((g - b) / d + 6) % 6;
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
    }
    return { h: Math.round(h * 60) % 360, s: mx ? d / mx : 0 };
  }

  P.mrstar = {
    fam: 'mrstar', app: 'MR Star', chars: ['fff3'], init: [],
    on: function () { return [[0xbc, 1, 1, 1, 0x55]]; },
    off: function () { return [[0xbc, 1, 1, 0, 0x55]]; },
    color: function (r, g, b) {
      var c = rgbToHs(r, g, b), s = Math.round(c.s * 1000);
      return [[0xbc, 4, 6, c.h >> 8, c.h & 255, s >> 8, s & 255, 0, 0, 0x55]];
    },
    brightness: function (p) {
      var v = Math.round(pct(p) * 1024 / 100);
      return [[0xbc, 5, 6, v >> 8, v & 255, 0, 0, 0, 0, 0x55]];
    },
    effect: function (n) { return [[0xbc, 6, 2, n >> 8, n & 255, 0x55]]; },
    speed: function (p) { return [[0xbc, 8, 1, pct(p), 0x55]]; },
    reverse: function (on) { return [[0xbc, 7, 1, on ? 1 : 0, 0x55]]; },   // el sentido es una orden aparte
    noDim: true                                                           // el color no lleva intensidad: se atenua con el brillo
  };

  P.bj = {
    fam: 'bj', app: 'bojialed', chars: ['ee01', 'ee02'], init: [], scaled: true,
    on: function () { return [[0x69, 0x96, 6, 1, 1]]; },
    off: function () { return [[0x69, 0x96, 2, 1, 0]]; },
    color: function (r, g, b) { return [[0x69, 0x96, 5, 2, r, g, b]]; },
    brightness: function () { return []; },           // no existe: se atenua el color
    effect: function (n, speed) { return [[0x69, 0x96, 3, 3, clamp(n, 0, 21), clamp(10 - (speed - 1) * 9 / 99, 1, 10)]]; },
    speed: function () { return []; },                // va dentro del efecto
    speedInEffect: true
  };

  // Que perfil parece usar un aparato segun su nombre y los servicios que anuncia.
  function detect(name, services) {
    var n = (name || '').toUpperCase().trim();
    var s = (services || []).map(function (x) { return String(x).toUpperCase(); });
    var rules = [
      [/ELK-\*/, 'elkenc'],
      [/^MELK-OA21/, 'melkoa21'], [/^MELK-OG10/, 'melkog10'], [/^MELK/, 'melk'],
      [/^ELK-BLEDOB/, 'bledob'], [/^ELK-BLEDDM/, 'bleddm'], [/^ELK-BTC/, 'btc'],
      [/^ELK-BULB2/, 'bulb2'], [/^ELK-(LAMPL|BULB)/, 'lampl'],
      [/^ELK[-~_ ]|^LED LIGHT STRIP|^XSL-|^DUOCO/, 'elk'],
      [/^BJ[_-]?LED|^BOJIA/, 'bj'],
      [/^LED(DMX|CAR)/, 'leddmx'], [/^LEDBLE/, 'ledble'], [/^LED(LIGHT|STAGE)|^LED-/, 'ledgen'],
      [/MR[ ._-]?STAR/, 'mrstar']
    ];
    for (var i = 0; i < rules.length; i++) if (rules[i][0].test(n)) return rules[i][1];
    if (s.indexOf('2022') >= 0) return 'mrstar';
    if (s.indexOf('EEA0') >= 0) return 'bj';
    return null;
  }

  var ORDER = ['elk', 'mrstar', 'leddmx', 'ledble', 'bj', 'ledgen', 'bledob', 'bledom4', 'melk', 'lampl'];

  function shortUuid(u) {
    u = String(u).toLowerCase();
    var m = /^0000([0-9a-f]{4})-0000-1000-8000-00805f9b34fb$/.exec(u);
    return m ? m[1] : u;
  }

  // Elige por donde escribir. chars: [{s, c, w, n}] (servicio, caracteristica, write, writeWithoutResponse)
  function pickChar(profileId, chars) {
    var writable = chars.filter(function (c) { return c.w || c.n; });
    var want = P[profileId].chars;
    for (var i = 0; i < want.length; i++)
      for (var j = 0; j < writable.length; j++)
        if (shortUuid(writable[j].c) === want[i]) return writable[j];
    return null;
  }

  // Perfiles que vale la pena probar con este aparato, el mas probable primero.
  // Solo se prueban los que encajan con los canales que el aparato ofrece de verdad.
  function candidates(detected, chars) {
    var list = (detected ? [detected] : []).concat(ORDER.filter(function (p) { return p !== detected; }));
    return list.filter(function (p) { return !!pickChar(p, chars); });
  }

  // Otras formas de apagar dentro de la misma familia (para cuando "apagar" no responde).
  function powerOptions(profileId) {
    var fam = P[profileId].fam, seen = {}, out = [];
    [profileId].concat(Object.keys(P)).forEach(function (id) {
      if (P[id].fam !== fam) return;
      var key = fam === 'elkenc' ? 'x' : JSON.stringify([P[id].on(), P[id].off()]);
      if (!seen[key]) { seen[key] = 1; out.push(id); }
    });
    return out;
  }

  // order: 'rgb','grb'... indica que color real enciende cada canal del controlador.
  function reorder(order, r, g, b) {
    var v = { r: r, g: g, b: b };
    return (order || 'rgb').split('').map(function (k) { return v[k]; });
  }

  var hex = function (a) { return a.map(function (x) { return ('0' + (x & 255).toString(16)).slice(-2); }).join(''); };

  var api = { P: P, detect: detect, candidates: candidates, pickChar: pickChar, powerOptions: powerOptions,
    reorder: reorder, hex: hex, encrypt: encrypt, shortUuid: shortUuid, rgbToHs: rgbToHs };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Proto = api;
})(typeof window !== 'undefined' ? window : globalThis);
