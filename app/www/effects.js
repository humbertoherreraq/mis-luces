/* Mis Luces - catalogo de modos.
 *
 * 1) Patrones de la luz: los que cada controlador trae grabados. Siguen solos sin el telefono.
 *    Numeros y nombres: clienthax (MELK-OA21), nukemberg/cheap-leds (MR Star),
 *    vetalkordyak/ha-ledlamp-garland y user154lt/LEDDMX-00 (LED LAMP).
 * 2) Modos de la app: los dibuja el telefono, iguales en cualquier luz, mientras la app esta abierta.
 *
 * Colores: R rojo, G verde, B azul, Y amarillo, C celeste, P morado, W blanco, K apagado, 7 = siete colores.
 *   'RG' rojo y verde | '6R' varios colores y rojo | 'R>W' rojo sobre blanco | 'W<R' blanco con rojo en medio
 */
(function (root) {
  'use strict';
  var HUE = { R: '#ff2626', G: '#1fe04b', B: '#2c5bff', Y: '#ffd21f', C: '#1fe0ee', P: '#b23bff', W: '#ffffff', K: '#23262d' };
  var NAME = { R: 'rojo', G: 'verde', B: 'azul', Y: 'amarillo', C: 'celeste', P: 'morado', W: 'blanco', K: 'apagado' };
  var STYLES = {
    auto: 'Automático', fade: 'Fundido', breath: 'Respirar', jump: 'Saltos', strobe: 'Destellos', dark: 'Claroscuro',
    magic: 'Mágico', run: 'Recorrido', tail: 'Estela', water: 'Agua', flow: 'Flujo', trans: 'Transición', race: 'Carrera',
    marquee: 'Marquesina', wave: 'Ondas', brush: 'Barrido', center: 'Barrido al centro', curtain: 'Telón', num: 'Por número'
  };
  var MOVES = { magic: 1, run: 1, tail: 1, water: 1, flow: 1, trans: 1, race: 1, marquee: 1, wave: 1, brush: 1, center: 1, curtain: 1, dark: 1 };

  function join(list) {
    return list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + (/^i/.test(list[list.length - 1]) ? ' e ' : ' y ') + list[list.length - 1];
  }
  function colorName(code) {
    var t;
    if (!code) t = '';
    else if (code === '7') t = 'siete colores';
    else if (code[0] === '6') t = 'varios y ' + NAME[code[1]];
    else if (code[1] === '>') t = (code[0] === '7' ? 'siete colores' : NAME[code[0]]) + ' sobre ' + NAME[code[2]];
    else if (code[1] === '<') t = NAME[code[0]] + ' con ' + NAME[code[2]];
    else t = join(code.split('').map(function (k) { return NAME[k]; }));
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  // Muestra de color del patron, para pintar su vista previa.
  function palette(code) {
    var all = 'RYGCBPW';
    var keys = !code || code === '7' ? all
      : code[0] === '6' ? code[1] + 'YGCBP'.replace(code[1], '') + code[1]
      : code[1] === '>' ? code[2] + code[2] + (code[0] === '7' ? 'RYGCBP' : code[0]) + code[2] + code[2]
      : code[1] === '<' ? code[0] + code[2] + code[0] : code;
    return keys.split('').map(function (k) { return HUE[k]; });
  }

  var T3 = ['7', 'RGB', 'YCP'], ONE = ['R', 'G', 'B', 'Y', 'C', 'P', 'W'], PAIRS = ['RG', 'GB', 'YB', 'YC'];
  var DOT = ['R>W', 'G>R', 'B>G', 'Y>B', 'C>Y', 'P>C', 'W>P', 'W>R'], SEVEN = ONE.map(function (k) { return '7>' + k; });
  var IN = ['R', 'G', 'B', 'Y', 'C', 'P'].map(function (k) { return 'W<' + k; }), OUT = ['R', 'G', 'B', 'Y', 'C', 'P'].map(function (k) { return k + '<W'; });
  var DOT2 = ['G>B', 'G>R', 'R>B', 'C>Y', 'Y>P', 'W>Y', 'Y>W'];
  var FADES = ['7', 'RY', 'RP', 'GC', 'GY', 'BP'];

  // add(estilo, primer numero, colores, paso, distancia al mismo patron en sentido contrario)
  function book() {
    var list = [];
    return {
      list: list,
      add: function (style, start, codes, step, rev) {
        codes.forEach(function (code, i) {
          if (list.some(function (e) { return e.style === style && e.code === code; })) return;
          var n = start + i * (step || 1);
          list.push({ n: n, style: style, code: code, rev: rev ? n + rev : null });
        });
        return this;
      }
    };
  }
  var pair = function (b, style, start, codes) { b.add(style, start, codes, 2, 1); };

  var elk = book()
    .add('fade', 0x89, ['RGB', '7']).add('fade', 0x92, ['RG', 'RB', 'GB']).add('breath', 0x8b, ONE)
    .add('jump', 0x87, ['RGB', '7']).add('strobe', 0x95, ['7'].concat(ONE));

  var melk = book().add('auto', 0, ['']);
  melk.add('fade', 199, FADES).add('jump', 193, T3).add('strobe', 196, T3);
  pair(melk, 'magic', 1, ['7']);
  pair(melk, 'run', 89, ONE.concat(['7', 'RGB', 'YCP', 'BPCY', 'BGCY'])); pair(melk, 'run', 113, DOT.concat(SEVEN)); pair(melk, 'run', 167, DOT2);
  pair(melk, 'tail', 23, ['7'].concat(ONE));
  pair(melk, 'water', 39, T3.concat(PAIRS, ['CP', 'KW']));
  pair(melk, 'flow', 143, IN.concat(OUT));
  pair(melk, 'trans', 3, T3.concat(['6R', '6G', '6B', '6C', '6Y', '6P', '6W']));
  pair(melk, 'race', 77, T3); pair(melk, 'wave', 83, T3);
  melk.add('marquee', 205, ONE);
  pair(melk, 'brush', 181, T3); pair(melk, 'center', 187, T3); pair(melk, 'curtain', 57, T3.concat(ONE));

  var dmx = book().add('auto', 255, ['']);
  dmx.add('fade', 81, FADES).add('jump', 75, T3).add('strobe', 78, T3);
  pair(dmx, 'magic', 1, ['7']);
  pair(dmx, 'run', 108, ONE.concat(T3)); dmx.add('run', 128, ['BYP'], 1, 2).add('run', 129, ['GBY']);
  pair(dmx, 'run', 131, DOT.concat(SEVEN)); pair(dmx, 'run', 185, DOT2);
  pair(dmx, 'tail', 23, ['7'].concat(ONE));
  pair(dmx, 'water', 39, T3.concat(PAIRS, ['CP', 'KW']));
  pair(dmx, 'flow', 161, IN.concat(OUT));
  pair(dmx, 'trans', 3, T3.concat(['6R', '6G', '6B', '6C', '6Y', '6P', '6W']));
  pair(dmx, 'race', 63, T3); pair(dmx, 'wave', 69, T3);
  dmx.add('marquee', 101, ONE);
  pair(dmx, 'brush', 199, T3); pair(dmx, 'center', 205, T3); pair(dmx, 'curtain', 57, T3); dmx.add('curtain', 87, ONE, 1, 7);

  var mr = book().add('auto', 1, ['']).add('fade', 10, ['7']).add('jump', 4, ['7']).add('strobe', 7, ['7'])
    .add('strobe', 9, ['YCP']).add('dark', 45, ['7', 'BRG', 'PGY', 'R', 'G', 'B', 'C', 'Y', 'P', 'W']).add('magic', 2, ['7'])
    .add('run', 84, ONE.concat(T3, ['BPCY', 'BGCY'])).add('tail', 76, ['7'].concat(ONE))
    .add('water', 55, ['7', 'BGR', 'PGY', 'RG', 'GB', 'YB', 'YC', 'BP']).add('race', 3, ['7']).add('wave', 26, ['7', 'RGB', 'YCP'])
    .add('brush', 29, T3).add('center', 32, ['7']).add('curtain', 35, T3.concat(ONE));

  var bj = book(); for (var i = 0; i < 22; i++) bj.list.push({ n: i, style: 'num', code: '', rev: null });

  var LISTS = { elk: elk.list, elkenc: elk.list, ledgen: elk.list, ledble: elk.list, leddmx: dmx.list, mrstar: mr.list, bj: bj.list };
  var isMelk = /^melk/;
  function listFor(profileId) { return isMelk.test(profileId) ? melk.list : LISTS[root.Proto.P[profileId].fam] || []; }
  function find(profileId, n) { return listFor(profileId).filter(function (e) { return e.n === n; })[0] || null; }
  function title(e) { return e.style === 'num' ? 'Patrón ' + (e.n + 1) : e.style === 'auto' ? 'Todos, uno tras otro' : colorName(e.code); }

  /* ---------- Modos de la app ---------- */
  var wrap = function (x) { return ((x % 1) + 1) % 1; };
  var cyc = [0, 33, 60, 120, 180, 235, 290];
  var rnd = function (n) { var x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
  // slow / fast: segundos por ciclo con la velocidad al minimo y al maximo. at(fase, luz) -> tono, saturacion, intensidad.
  // Los cambios bruscos nunca pasan de 2,5 por segundo: mas rapido puede provocar crisis en personas fotosensibles.
  var ANIMS = {
    breathe: { name: 'Respirar', hint: 'Tu color sube y baja', slow: 12, fast: 1.6, own: true,
      at: function (p, l) { var w = .5 - .5 * Math.cos(2 * Math.PI * p); return [l.h, l.s, .06 + .94 * w * w]; } },
    fade: { name: 'Fundido', hint: 'Pasa suave por todos los colores', slow: 90, fast: 5, colors: ['R', 'Y', 'G', 'C', 'B', 'P', 'R'],
      at: function (p) { return [wrap(p) * 360, 1, 1]; } },
    jump: { name: 'Saltos', hint: 'Cambia de color de golpe', slow: 35, fast: 2.8, colors: ['R', 'R', 'Y', 'Y', 'G', 'G', 'B', 'B', 'P', 'P'], hard: true,
      at: function (p) { return [cyc[Math.floor(wrap(p) * 7) % 7], 1, 1]; } },
    flash: { name: 'Destello', hint: 'Tu color se enciende y se apaga', slow: 3, fast: .8, own: true, hard: true,
      at: function (p, l) { return [l.h, l.s, wrap(p) < .5 ? 1 : .02]; } },
    candle: { name: 'Vela', hint: 'Luz cálida que tiembla', slow: 1.4, fast: .35, css: ['#ff7a1a', '#ffb050', '#ff8a26', '#ffc06a', '#ff7a1a'],
      at: function (p) { var i = Math.floor(p), f = p - i, a = rnd(i), b = rnd(i + 1), v = a + (b - a) * f; return [24 + v * 9, .88, .5 + .5 * v]; } },
    xmas: { name: 'Navidad', hint: 'Rojo, verde y blanco cálido', slow: 24, fast: 3, css: ['#ff2020', '#ff2020', '#12d63f', '#12d63f', '#ffd9a0', '#ffd9a0'],
      at: function (p) { var x = wrap(p) * 3, i = Math.floor(x), f = x - i, e = Math.sin(Math.PI * f), k = .12 + .88 * Math.min(1, e * 2.2); return [[0, 1, k], [125, 1, k], [30, .5, k]][i]; } }
  };
  function rate(id, speed) { var a = ANIMS[id]; return 1 / (a.slow * Math.pow(a.fast / a.slow, (speed - 1) / 99)); }

  var api = { STYLES: STYLES, MOVES: MOVES, HUE: HUE, listFor: listFor, find: find, title: title, colorName: colorName, palette: palette, ANIMS: ANIMS, rate: rate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Effects = api;
})(typeof window !== 'undefined' ? window : globalThis);
