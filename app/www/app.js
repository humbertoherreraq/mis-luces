/* Mis Luces - interfaz y logica de la app. Habla con la parte nativa (main.m). */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (t) {
    return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var native = function (msg) {
    try { window.webkit.messageHandlers.native.postMessage(msg); } catch (e) { /* fuera de la app */ }
  };

  /* ---------- Datos guardados ---------- */
  var lights = [];
  try { lights = JSON.parse(window.__saved || '{}').lights || []; } catch (e) { lights = []; }
  lights = lights.filter(function (l) { return l && l.id && Proto.P[l.proto]; });
  lights.forEach(function (l) { if (!Effects.ANIMS[l.anim]) l.anim = null; });
  var saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 250);
  }
  function saveNow() {
    clearTimeout(saveTimer);
    native({ cmd: 'save', data: JSON.stringify({ v: 1, lights: lights }) });
  }
  var byId = function (id) { return lights.filter(function (l) { return l.id === id; })[0]; };
  var sameName = function (a, b) {
    var n = function (t) { return t.trim().replace(/\s+/g, ' ').toLocaleLowerCase('es'); };
    return n(a) === n(b);
  };
  function nameProblem(name, exceptId) {
    if (!name.trim()) return 'Escribe un nombre.';
    var taken = lights.some(function (l) { return l.id !== exceptId && sameName(l.name, name); });
    return taken ? 'Ya tienes una luz con ese nombre. Elige otro.' : '';
  }

  /* ---------- Conexiones ---------- */
  var bt = 'wait', background = false;
  var conn = {};      // id -> { status: 'connecting' | 'ready' | 'unknown', chars: [] }
  var found = {};     // id -> { id, name, rssi, guess }
  var view = { name: 'home' };
  var wiz = null;

  function connect(id) {
    conn[id] = { status: 'connecting', chars: [] };
    if (bt === 'on') native({ cmd: 'connect', id: id });
  }
  function connectAll() {
    lights.forEach(function (l) { if (!isReady(l.id)) connect(l.id); });
  }
  function isReady(id) { return !!conn[id] && conn[id].status === 'ready'; }

  // Envio por turnos: al arrastrar un control solo viaja el ultimo valor de cada tipo.
  var outbox = {};
  function tx(id, profileId, kind, frames) {
    if (!isReady(id) || !frames.length) return;
    var box = outbox[id] || (outbox[id] = { items: [], timer: null });
    var item = { kind: kind, frames: frames, profile: profileId }, at = box.items.map(function (x) { return x.kind; }).indexOf(kind);
    if (at >= 0 && kind !== 'power') box.items[at] = item;
    else { if (at >= 0) box.items.splice(at, 1); box.items.push(item); }
    if (!box.timer) pump(id);
  }
  function pump(id) {
    var box = outbox[id], item = box.items.shift();
    if (!item || !isReady(id)) { box.timer = null; box.items = []; return; }
    var ch = Proto.pickChar(item.profile, conn[id].chars);
    if (ch) item.frames.forEach(function (f) { native({ cmd: 'write', id: id, s: ch.s, c: ch.c, hex: Proto.hex(f) }); });
    box.timer = setTimeout(function () { pump(id); }, 60);
  }

  /* ---------- Acciones sobre las luces ---------- */
  var powerOf = function (l) { return Proto.P[l.power] ? l.power : l.proto; };
  function sendColor(l) {
    var k = Proto.P[l.proto].scaled ? l.bri / 100 : 1;
    var c = hsToRgb(l.h, l.s).map(function (v) { return Math.round(v * k); });
    var o = Proto.reorder(l.order, c[0], c[1], c[2]);
    tx(l.id, l.proto, 'mode', Proto.P[l.proto].color(o[0], o[1], o[2]));
  }
  function setPower(l, on) {
    l.on = on; delete frame[l.id];
    tx(l.id, l.proto, 'power', Proto.P[powerOf(l)][on ? 'on' : 'off']());
    syncTicker();
  }
  function wake(l) { if (!l.on) setPower(l, true); }
  function setColor(l, h, s) {
    wake(l); l.h = h; l.s = s; l.fx = null;
    if (l.anim) { stopAnim(l); tx(l.id, l.proto, 'bri', Proto.P[l.proto].brightness(l.bri)); }
    sendColor(l);
  }
  function setBri(l, v) {
    wake(l); l.bri = v;
    var p = Proto.P[l.proto];
    if (l.anim) { if (!p.scaled && !p.noDim) tx(l.id, l.proto, 'bri', p.brightness(v)); return; } // el resto lo atenúa el propio modo
    if (p.scaled) { l.fx = null; sendColor(l); } else tx(l.id, l.proto, 'bri', p.brightness(v));
  }
  function setFx(l, n, rev) {
    var p = Proto.P[l.proto], e = Effects.find(l.proto, n), wasAnim = !!l.anim;
    wake(l); stopAnim(l); l.fx = n; l.rev = !!rev;
    if (wasAnim) tx(l.id, l.proto, 'bri', p.brightness(l.bri));
    tx(l.id, l.proto, 'mode', p.effect(l.rev && e && e.rev != null ? e.rev : n, l.speed));
    if (p.reverse) tx(l.id, l.proto, 'dir', p.reverse(l.rev));
    if (!p.speedInEffect) tx(l.id, l.proto, 'speed', p.speed(l.speed));
  }
  function setSpeed(l, v) {
    l.speed = v;
    var p = Proto.P[l.proto];
    if (l.anim) return;
    if (p.speedInEffect) { if (l.fx != null) setFx(l, l.fx, l.rev); } else tx(l.id, l.proto, 'speed', p.speed(v));
  }

  /* ---------- Modos que dibuja la app ---------- */
  var phase = {}, frame = {}, ticker = null, lastTick = 0, TICK = 110;
  function stopAnim(l) { l.anim = null; delete phase[l.id]; delete frame[l.id]; syncTicker(); }
  function setAnim(l, id) { wake(l); l.fx = null; l.anim = id; phase[l.id] = 0; delete frame[l.id]; syncTicker(); }
  function syncTicker() {
    var need = !background && lights.some(function (l) { return l.anim && l.on; });
    if (need === !!ticker) return;
    native({ cmd: 'awake', on: need });   // la pantalla no se apaga sola mientras un modo esté corriendo
    if (need) { lastTick = Date.now(); ticker = setInterval(tick, TICK); } else { clearInterval(ticker); ticker = null; }
  }
  function tick() {
    var now = Date.now(), dt = Math.min(1, (now - lastTick) / 1000); lastTick = now;
    lights.forEach(function (l) {
      if (!l.anim || !l.on) return;
      phase[l.id] = (phase[l.id] || 0) + dt * Effects.rate(l.anim, l.speed);
      var c = Effects.ANIMS[l.anim].at(phase[l.id], l), rgb = hsToRgb(c[0], c[1]), p = Proto.P[l.proto];
      paintLive(l, rgb, c[2]);
      if (!isReady(l.id)) { delete frame[l.id]; return; }
      var k = p.noDim ? 1 : c[2] * (p.scaled ? l.bri / 100 : 1);
      var v = rgb.map(function (x) { return Math.round(x * k); }), o = Proto.reorder(l.order, v[0], v[1], v[2]);
      var bri = p.noDim ? Math.max(1, Math.round(l.bri * c[2])) : 0, f = frame[l.id] || (frame[l.id] = {});
      if (f.c !== o.join()) { f.c = o.join(); tx(l.id, l.proto, 'mode', p.color(o[0], o[1], o[2])); }
      if (p.noDim && f.b !== bri) { f.b = bri; tx(l.id, l.proto, 'bri', p.brightness(bri)); }
    });
  }
  // Los puntos de la tarjeta laten igual que la luz.
  function paintLive(l, rgb, k) {
    $$('[data-card]').forEach(function (card) {
      if (card.getAttribute('data-card') !== l.id) return;
      var el = $('.leds', card);
      el.style.setProperty('--c', 'rgb(' + rgb.join(',') + ')'); el.style.setProperty('--k', (.25 + .75 * k).toFixed(2));
    });
  }

  function hsToRgb(h, s) {
    var f = function (n) { var k = (n + h / 60) % 6; return Math.round(255 * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)))); };
    return [f(5), f(3), f(1)];
  }
  var css = function (l) { return 'rgb(' + hsToRgb(l.h, l.s).join(',') + ')'; };

  /* ---------- Piezas de pantalla ---------- */
  var LEDS = 18;
  function ledsHtml(l) {
    var lit = l.on ? Math.max(1, Math.round(l.bri / 100 * LEDS)) : 0, out = '';
    var e = l.fx != null && l.proto ? Effects.find(l.proto, l.fx) : null, pal = l.fx != null ? Effects.palette(e ? e.code : '7') : null;
    for (var i = 0; i < LEDS; i++) {
      var c = pal ? pal[Math.floor(i * pal.length / LEDS)] : css(l);
      out += '<b' + (i < lit ? ' class="lit"' + (l.anim ? '' : ' style="--c:' + c + ';--k:1"') : '') + '></b>';
    }
    return out;
  }
  function stripHtml(l, big, ready) {
    return '<div class="strip' + (big ? ' big' : '') + (ready ? '' : ' off') + '"><div class="leds">' + ledsHtml(l) + '</div>' +
      '<input type="range" min="1" max="100" value="' + l.bri + '" data-bri="' + esc(l.id) + '" aria-label="Brillo de ' +
      esc(l.name) + '"' + (ready ? '' : ' disabled') + '></div>';
  }
  function switchHtml(l, ready) {
    return '<button class="switch" role="switch" aria-checked="' + !!l.on + '" data-power="' + esc(l.id) + '" aria-label="' +
      esc(l.name) + '"' + (ready ? '' : ' disabled') + '><i></i></button>';
  }
  function stateText(l) {
    var c = conn[l.id];
    if (bt === 'off' || bt === 'denied') return 'Sin Bluetooth';
    if (!c || c.status === 'connecting') return 'Buscando la luz…';
    if (c.status === 'unknown') return 'No la encuentro. Acércate y revísala';
    if (!l.on) return 'Apagada';
    return modeName(l) + ' · ' + l.bri + ' %';
  }
  function modeName(l) {
    if (l.anim) return Effects.ANIMS[l.anim].name;
    var e = l.fx != null ? Effects.find(l.proto, l.fx) : null;
    if (!e) return l.fx != null ? 'Patrón' : 'Encendida';
    return e.style === 'num' ? Effects.title(e) : e.style === 'auto' ? Effects.STYLES.auto : Effects.STYLES[e.style] + ': ' + Effects.title(e).toLowerCase();
  }
  var ICON = {
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'
  };
  function head(title, back) {
    return (back ? '<button class="back" data-go="' + back + '">' + ICON.back + 'Volver</button>' : '') +
      '<div class="top"><h1>' + esc(title) + '</h1>' +
      (back ? '' : '<button class="round" data-go="add" aria-label="Agregar una luz">' + ICON.plus + '</button>') + '</div>';
  }

  /* ---------- Pantallas ---------- */
  function go(name, extra) {
    if (view.name === 'add' && name !== 'add') native({ cmd: 'scan', on: false });
    view = Object.assign({ name: name }, extra || {});
    if (name === 'add') { found = {}; native({ cmd: 'scan', on: true }); }
    if (name === 'all') group.bri = Math.round(lights.reduce(function (t, l) { return t + l.bri; }, 0) / lights.length);
    render();
    window.scrollTo(0, 0);
  }

  function render() {
    var app = $('#app');
    if (view.name === 'home') app.innerHTML = homeHtml();
    else if (view.name === 'light') app.innerHTML = lightHtml(byId(view.id));
    else if (view.name === 'all') app.innerHTML = allHtml();
    else if (view.name === 'add') { app.innerHTML = addHtml(); paintFound(); }
    else if (view.name === 'wiz') app.innerHTML = wizHtml();
    if ($('.wheel')) setupWheel();
    paintBanner();
  }

  function paintBanner() {
    var b = $('#banner'), t = '';
    if (bt === 'off') t = 'El Bluetooth está apagado. Enciéndelo para controlar tus luces.';
    if (bt === 'denied') t = 'Mis Luces no tiene permiso para usar el Bluetooth. <button data-act="settings">Abrir Ajustes</button>';
    if (bt === 'unsupported') t = 'Este aparato no tiene Bluetooth compatible.';
    b.innerHTML = t; b.hidden = !t;
  }

  function homeHtml() {
    if (!lights.length) {
      var demo = { id: '', name: '', on: true, bri: 100, fx: 0, h: 0, s: 1 };
      return '<div class="empty"><div class="strip"><div class="leds">' + ledsHtml(demo) + '</div></div>' +
        '<h1>Mis Luces</h1><p class="muted">Agrega tu primera luz. Debe estar enchufada y cerca del iPhone.</p>' +
        '<button class="btn primary" data-go="add">Agregar una luz</button></div>';
    }
    return head('Mis Luces') +
      '<div class="all"><div class="two"><button class="btn" data-act="allon">Encender todas</button>' +
      '<button class="btn" data-act="alloff">Apagar todas</button></div>' +
      (lights.length > 1 ? '<button class="btn" data-go="all">Color y modos para todas</button>' : '') + '</div>' +
      '<div class="lights">' + lights.map(function (l) {
        var ready = isReady(l.id);
        return '<section class="light" data-card="' + esc(l.id) + '"><div class="row">' +
          '<button class="open" data-open="' + esc(l.id) + '"><span class="name">' + esc(l.name) + '</span>' +
          '<span class="state">' + esc(stateText(l)) + '</span></button>' + switchHtml(l, ready) + '</div>' +
          stripHtml(l, false, ready) + '</section>';
      }).join('') + '</div>';
  }

  // Repinta una tarjeta o el detalle sin interrumpir un deslizamiento en curso.
  function refresh(l) {
    var ready = isReady(l.id);
    $$('[data-card]').forEach(function (card) {
      if (card.getAttribute('data-card') !== l.id) return;
      $('.state', card).textContent = stateText(l);
      $('.leds', card).innerHTML = ledsHtml(l);
      $('.strip', card).classList.toggle('off', !ready);
      var sw = $('.switch', card), r = $('input', card);
      sw.setAttribute('aria-checked', !!l.on); sw.disabled = !ready;
      r.disabled = !ready; if (document.activeElement !== r) r.value = l.bri;
      var val = $('[data-value="bri"]', card); if (val) val.textContent = l.bri + ' %';
    });
    if (view.name === 'light' && view.id === l.id) { var sp = $('#speedrow'); if (sp) sp.hidden = l.fx == null && !l.anim; }
  }

  var PRESETS = [['Blanco', 0, 0], ['Blanco cálido', 30, .45], ['Ámbar', 33, 1], ['Rojo', 0, 1], ['Rosado', 330, .75],
    ['Magenta', 300, 1], ['Violeta', 268, 1], ['Azul', 240, 1], ['Celeste', 186, 1], ['Verde', 120, 1]];
  function colorPanel(l) {
    return '<section class="panel"><h2>Color</h2><div class="wheel" tabindex="0" role="slider" aria-label="Color" aria-valuemin="0" aria-valuemax="359" aria-valuenow="' +
      Math.round(l.h) + '"><span></span></div><div class="swatches">' + PRESETS.map(function (p, i) {
        return '<button data-preset="' + i + '" aria-label="' + p[0] + '" style="background:rgb(' + hsToRgb(p[1], p[2]).join(',') + ')"></button>';
      }).join('') + '</div></section>';
  }

  function tabs() {
    return '<div class="tabs" role="tablist">' + [['color', 'Color'], ['modes', 'Modos']].map(function (t) {
      return '<button role="tab" data-tab="' + t[0] + '" aria-selected="' + (tab() === t[0]) + '">' + t[1] + '</button>';
    }).join('') + '</div>';
  }
  function tab() { return view.tab || 'color'; }
  function speedRow(speed, show) {
    return '<div id="speedrow"' + (show ? '' : ' hidden') + '><div class="line"><h2>Velocidad</h2><span class="value" id="spdval">' + speed +
      ' %</span></div><input class="plain" id="spd" type="range" min="1" max="100" value="' + speed + '" aria-label="Velocidad"></div>';
  }
  function bar(colors, hard) {
    var n = colors.length;
    return 'linear-gradient(90deg,' + colors.map(function (c, i) {
      return hard ? c + ' ' + (i * 100 / n).toFixed(1) + '% ' + ((i + 1) * 100 / n).toFixed(1) + '%' : c + ' ' + (n > 1 ? i * 100 / (n - 1) : 0).toFixed(1) + '%';
    }).join(',') + (n === 1 ? ',' + colors[0] + ' 100%' : '') + ')';
  }
  function tile(attr, on, title, hint, bg) {
    return '<button class="tile" ' + attr + ' aria-pressed="' + !!on + '"><i style="background-image:' + bg + '"></i><b>' + esc(title) + '</b>' +
      (hint ? '<span class="muted small">' + esc(hint) + '</span>' : '') + '</button>';
  }
  var SOLID = '<button class="btn" data-act="solid" style="margin-bottom:12px">Volver al color fijo</button>';

  // Patrones grabados en la luz, agrupados por estilo.
  function patternsHtml(l) {
    var list = Effects.listFor(l.proto), now = l.fx != null ? Effects.find(l.proto, l.fx) : null, styles = [], p = Proto.P[l.proto];
    list.forEach(function (e) { if (styles.indexOf(e.style) < 0) styles.push(e.style); });
    var cur = styles.indexOf(view.style) >= 0 ? view.style : now ? now.style : styles.indexOf('fade') >= 0 ? 'fade' : styles[0];
    view.style = cur;
    var shown = list.filter(function (e) { return e.style === cur; });
    var can = (p.reverse && Effects.MOVES[cur]) || shown.some(function (e) { return e.rev != null; });
    return '<section class="panel"><h2 style="margin-bottom:4px">Patrones de la luz</h2><p class="muted small">Siguen funcionando aunque cierres la app.</p>' +
      (styles.length > 1 ? '<div class="chips">' + styles.map(function (k) {
        return '<button class="chip" data-style="' + k + '" aria-pressed="' + (k === cur) + '">' + Effects.STYLES[k] + '</button>';
      }).join('') + '</div>' : '<div style="height:12px"></div>') +
      '<div class="tiles">' + shown.map(function (e) {
        return tile('data-fx="' + e.n + '"', l.fx === e.n, Effects.title(e), '', bar(Effects.palette(e.code), cur === 'jump' || cur === 'strobe'));
      }).join('') + '</div>' +
      (can ? '<div class="line" style="margin-top:12px"><h2>Invertir el sentido</h2><button class="switch" role="switch" data-act="reverse" aria-label="Invertir el sentido" aria-checked="' + !!l.rev + '"><i></i></button></div>' : '') +
      (p.scaled ? '<p class="muted small" style="margin-top:12px">En esta luz, mover el brillo detiene el patrón.</p>' : '') + '</section>';
  }
  function animsHtml(active, own) {
    return '<section class="panel"><h2 style="margin-bottom:4px">Modos de la app</h2><p class="muted small" style="margin-bottom:12px">Iguales en todas tus luces. Necesitan la app abierta.</p><div class="tiles">' +
      Object.keys(Effects.ANIMS).map(function (id) {
        var a = Effects.ANIMS[id], c = css(own), off = '#3a3e47';
        var bg = a.own ? bar(a.hard ? [c, off, c, off] : [off, c, off], a.hard) : bar(a.css || a.colors.map(function (k) { return Effects.HUE[k]; }), a.hard);
        return tile('data-anim="' + id + '"', active === id, a.name, a.hint, bg);
      }).join('') + '</div></section>';
  }

  function lightHtml(l) {
    if (!l) return head('Luz', 'home');
    var p = Proto.P[l.proto], ready = isReady(l.id), busy = l.fx != null || !!l.anim;
    return head(l.name, 'home') +
      '<section class="panel light" data-card="' + esc(l.id) + '"><div class="row"><div class="open"><span class="state">' +
      esc(stateText(l)) + '</span></div>' + switchHtml(l, ready) + '</div>' +
      '<div class="line"><h2>Brillo</h2><span class="value" data-value="bri">' + l.bri + ' %</span></div>' + stripHtml(l, true, ready) +
      speedRow(l.speed, busy) + '</section>' + tabs() +
      (tab() === 'color' ? colorPanel(l) : (busy ? SOLID : '') + patternsHtml(l) + animsHtml(l.anim, l)) +
      '<section class="panel"><h2>Esta luz</h2><p class="muted small" style="margin-bottom:12px">' + esc(p.app) + ' · ' + esc(l.bt || 'sin nombre Bluetooth') +
      '</p><div class="stack"><button class="btn" data-act="rename">Cambiar nombre</button>' +
      '<button class="btn" data-act="retest"' + (ready ? '' : ' disabled') + '>No responde bien: repetir la prueba</button>' +
      '<button class="btn" data-act="report">Copiar informe técnico</button>' +
      '<button class="btn danger" data-act="remove">Quitar esta luz</button></div></section>';
  }

  var group = { h: 0, s: 0, bri: 100, speed: 50, anim: null };
  function allHtml() {
    var n = lights.filter(function (l) { return isReady(l.id); }).length;
    return head('Todas las luces', 'home') + '<p class="muted" style="margin:-8px 0 14px">' + n + ' de ' + lights.length + ' conectadas</p>' +
      '<section class="panel"><div class="line"><h2>Brillo</h2><span class="value" id="allval">' + group.bri + ' %</span></div>' +
      '<input class="plain" id="allbri" type="range" min="1" max="100" value="' + group.bri + '" aria-label="Brillo de todas">' +
      speedRow(group.speed, group.anim) + '</section>' + tabs() +
      (tab() === 'color' ? colorPanel(group) : (group.anim ? SOLID : '') + animsHtml(group.anim, group));
  }

  /* ---------- Agregar: busqueda ---------- */
  function addHtml() {
    return head('Agregar una luz', 'home') +
      '<p class="muted" style="margin:-8px 0 16px">Enchufa la luz y cierra del todo las apps anteriores: cada luz acepta un solo control a la vez.</p>' +
      '<div class="stack" id="known"></div><details id="others" hidden><summary></summary><div class="stack" id="otherlist"></div></details>';
  }
  function bars(rssi) {
    var n = rssi > -60 ? 4 : rssi > -72 ? 3 : rssi > -84 ? 2 : 1, out = '';
    for (var i = 1; i <= 4; i++) out += '<i class="' + (i <= n ? 'on' : '') + '" style="height:' + (i * 4 + 2) + 'px"></i>';
    return '<span class="bars" role="img" aria-label="Señal ' + n + ' de 4">' + out + '</span>';
  }
  function foundItem(f) {
    return '<button class="item" data-found="' + esc(f.id) + '"><span class="grow"><b>' + esc(f.name || 'Luz sin nombre') + '</b><span class="muted small">' +
      esc(f.guess ? Proto.P[f.guess].app : 'Tipo desconocido') + '</span></span>' + bars(f.rssi) + '</button>';
  }
  var paintTimer = null;
  function paintFound() {
    paintTimer = null;
    if (view.name !== 'add' || !$('#known')) return;
    var list = Object.keys(found).map(function (k) { return found[k]; }).filter(function (f) { return !byId(f.id); });
    var known = list.filter(function (f) { return f.guess; }), other = list.filter(function (f) { return !f.guess && f.name; });
    $('#known').innerHTML = known.length ? known.map(foundItem).join('') : '<p class="panel">Buscando luces cerca…</p>';
    $('#others').hidden = !other.length;
    $('#others summary').textContent = '¿No está tu luz? Otros aparatos (' + other.length + ')';
    $('#otherlist').innerHTML = other.map(foundItem).join('');
  }

  /* ---------- Agregar: prueba guiada ---------- */
  var COLORS = { r: ['Rojo', '#ff2a2a'], g: ['Verde', '#1fd14b'], b: ['Azul', '#2f62ff'] };
  function startWizard(id, btName, guess, existing) {
    if (existing) stopAnim(byId(id));
    wiz = { id: id, bt: btName, guess: guess, existing: !!existing, step: 'connecting', index: 0, list: [], order: '', powers: [], pindex: 0 };
    go('wiz');
    if (isReady(id)) wizReady();
    else {
      connect(id);
      var mine = wiz;
      setTimeout(function () { if (wiz === mine && wiz.step === 'connecting') { wiz.step = 'noconnect'; render(); } }, 15000);
    }
  }
  function wizReady() {
    wiz.list = Proto.candidates(wiz.guess, conn[wiz.id].chars);
    wiz.index = 0;
    wiz.step = wiz.list.length ? 'color1' : 'unsupported';
    if (wiz.list.length) wizTest();
    render();
  }
  function wizProfile() { return wiz.list[wiz.index]; }
  function wizTest() {
    var id = wiz.id, pid = wizProfile(), p = Proto.P[pid];
    if (wiz.step === 'color1' || wiz.step === 'color2') {
      if (p.init.length) tx(id, pid, 'init', p.init);
      tx(id, pid, 'power', p.on());
      tx(id, pid, 'bri', p.brightness(100));
      tx(id, pid, 'mode', wiz.step === 'color1' ? p.color(255, 0, 0) : p.color(0, 255, 0));
    } else if (wiz.step === 'off') {
      tx(id, pid, 'power', Proto.P[wiz.powers[wiz.pindex]].off());
    }
  }
  function answers(keys, last) {
    return '<div class="answers">' + keys.map(function (k) {
      return '<button class="btn" data-ans="' + k + '"><i class="dot" style="background:' + COLORS[k][1] + '"></i>' + COLORS[k][0] + '</button>';
    }).join('') + '<button class="btn" data-ans="no">' + last + '</button></div>' +
      '<p style="margin-top:14px;text-align:center"><button data-act="again" class="muted">Repetir la prueba</button></p>';
  }
  function wizHtml() {
    var back = 'cancelwiz', body = '', title = 'Probar la luz';
    if (wiz.step === 'connecting') body = '<p class="panel">Conectando con ' + esc(wiz.bt || 'la luz') + '…</p>';
    if (wiz.step === 'noconnect') {
      title = 'No se pudo conectar';
      body = '<p>Casi siempre es porque otra app o teléfono la tiene ocupada. Cierra las apps anteriores, desenchufa la luz 5 segundos y vuelve a intentarlo.</p>' +
        '<div class="answers"><button class="btn primary" data-act="retry">Intentar de nuevo</button></div>';
    }
    if (wiz.step === 'color1') {
      title = '¿De qué color está la luz?';
      body = '<p class="muted">Mira cuál de tus luces cambió: esa es la que estás agregando. Prueba ' + (wiz.index + 1) + ' de ' + wiz.list.length + '.</p>' + answers(['r', 'g', 'b'], 'No cambió nada');
    }
    if (wiz.step === 'color2') {
      title = '¿Y ahora, de qué color?';
      body = '<p class="muted">Con esto los colores de la app saldrán iguales en la luz.</p>' +
        answers(['r', 'g', 'b'].filter(function (k) { return k !== wiz.order[0]; }), 'No estoy seguro');
    }
    if (wiz.step === 'off') {
      title = '¿Se apagó?';
      body = '<div class="answers"><button class="btn primary" data-ans="yes">Sí, se apagó</button><button class="btn" data-ans="no">No, sigue encendida</button></div>';
    }
    if (wiz.step === 'unsupported') {
      title = 'No reconozco esta luz';
      body = '<p>Ninguno de los tipos que conoce la app funcionó. Copia el informe y pégaselo a Claude para agregar su soporte.</p>' +
        '<div class="answers"><button class="btn primary" data-act="report">Copiar informe técnico</button><button class="btn" data-act="restart">Probar otra vez</button></div>';
    }
    if (wiz.step === 'name') {
      title = 'Ponle un nombre';
      body = '<p class="muted" style="margin-bottom:14px">Cada luz tiene un nombre único.</p>' +
        '<form id="nameform"><input class="text" id="name" maxlength="40" autocomplete="off" placeholder="Ej.: Repisa de la sala" aria-label="Nombre de la luz">' +
        '<p class="error" id="nameerr" role="alert"></p><button class="btn primary">Guardar luz</button></form>';
    }
    return head(title, back) + body;
  }
  function wizAnswer(a) {
    if (wiz.step === 'color1') {
      if (a === 'no') {
        wiz.index++;
        if (wiz.index >= wiz.list.length) wiz.step = 'unsupported';
      } else { wiz.order = a; wiz.step = 'color2'; }
    } else if (wiz.step === 'color2') {
      var rest = ['r', 'g', 'b'].filter(function (k) { return k !== wiz.order[0]; });
      if (a === 'no') a = rest[0];
      wiz.order = wiz.order[0] + a + rest.filter(function (k) { return k !== a; })[0];
      wiz.powers = Proto.powerOptions(wizProfile()); wiz.pindex = 0; wiz.step = 'off';
    } else if (wiz.step === 'off') {
      if (a === 'no' && wiz.pindex + 1 < wiz.powers.length) wiz.pindex++;
      else {
        if (a === 'no') wiz.pindex = 0;
        if (wiz.existing) return wizSave();
        wiz.step = 'name';
      }
    }
    if (wiz.step !== 'unsupported' && wiz.step !== 'name') wizTest();
    render();
    if (wiz.step === 'name') $('#name').focus();
  }
  function wizSave(name) {
    var l = wiz.existing ? byId(wiz.id) : { id: wiz.id, name: name.trim().replace(/\s+/g, ' '), bt: wiz.bt, h: 30, s: .45, bri: 100, speed: 50 };
    l.proto = wizProfile(); l.power = wiz.powers[wiz.pindex]; l.order = wiz.order; l.fx = null;
    if (!wiz.existing) lights.push(l);
    l.on = false; setColor(l, l.h, l.s); setBri(l, l.bri);
    saveNow(); wiz = null;
    go('home'); toast(l.name + ' está lista');
  }
  function cancelWizard() {
    var w = wiz; wiz = null;
    if (!w.existing) { native({ cmd: 'disconnect', id: w.id }); delete conn[w.id]; go('add'); } else go('light', { id: w.id });
  }

  function report() {
    var l = view.name === 'light' ? byId(view.id) : null, id = l ? l.id : wiz.id, c = conn[id];
    var text = ['Informe de Mis Luces', 'Nombre Bluetooth: ' + ((l ? l.bt : wiz.bt) || '(sin nombre)'),
      'Tipo detectado: ' + ((l ? l.proto : wiz.guess) || 'ninguno'),
      l ? 'Apagado: ' + powerOf(l) + ', orden de color: ' + l.order : 'Tipos probados: ' + (wiz.list.join(', ') || 'ninguno'),
      'Canales:'].concat(((c && c.chars) || []).map(function (x) {
        return '  ' + x.s + ' / ' + x.c + (x.w ? ' [escritura]' : '') + (x.n ? ' [escritura sin respuesta]' : '');
      })).join('\n');
    native({ cmd: 'copy', text: text });
    toast('Informe copiado');
  }

  /* ---------- Avisos ---------- */
  var toastTimer;
  function toast(t) {
    var el = $('#toast'); el.textContent = t; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }
  function closeSheet() { $('#sheet').hidden = true; $('#sheet').innerHTML = ''; }
  function openSheet(html) { $('#sheet').innerHTML = '<div role="dialog" aria-modal="true">' + html + '</div>'; $('#sheet').hidden = false; }

  /* ---------- Rueda de color ---------- */
  function setupWheel() {
    var w = $('.wheel'), k = $('span', w);
    var target = function () { return view.name === 'all' ? group : byId(view.id); };
    w.place = function () {
      var t = target(); if (!t) return;
      var a = t.h * Math.PI / 180, r = t.s * 50;
      k.style.left = 50 + Math.sin(a) * r + '%'; k.style.top = 50 - Math.cos(a) * r + '%';
      k.style.background = css(t); w.setAttribute('aria-valuenow', Math.round(t.h));
    };
    var pick = function (e) {
      var b = w.getBoundingClientRect(), x = e.clientX - b.left - b.width / 2, y = e.clientY - b.top - b.height / 2;
      applyColor((Math.atan2(x, -y) * 180 / Math.PI + 360) % 360, Math.min(1, Math.hypot(x, y) / (b.width / 2)));
    };
    var down = false;
    w.addEventListener('pointerdown', function (e) { down = true; w.setPointerCapture(e.pointerId); pick(e); });
    w.addEventListener('pointermove', function (e) { if (down) pick(e); });
    ['pointerup', 'pointercancel'].forEach(function (n) { w.addEventListener(n, function () { down = false; }); });
    w.addEventListener('keydown', function (e) {
      var d = { ArrowRight: 6, ArrowUp: 6, ArrowLeft: -6, ArrowDown: -6 }[e.key], t = target();
      if (d && t) { e.preventDefault(); applyColor((t.h + d + 360) % 360, t.s || 1); }
    });
    w.place();
  }
  function applyColor(h, s) {
    if (view.name === 'all') {
      group.h = h; group.s = s; group.anim = null; $('#speedrow').hidden = true;
      lights.forEach(function (l) { if (isReady(l.id)) setColor(l, h, s); });
    } else {
      var l = byId(view.id);
      if (!isReady(l.id)) return toast('La luz no está conectada');
      setColor(l, h, s); refresh(l);
    }
    if ($('.wheel')) $('.wheel').place();
    save();
  }

  /* ---------- Toques ---------- */
  document.addEventListener('click', function (e) {
    var el = e.target.closest('button'); if (!el) return;
    var d = el.dataset, l = byId(view.id);
    if (d.go === 'cancelwiz') return cancelWizard();
    if (d.go) return go(d.go);
    if (d.open) return go('light', { id: d.open });
    if (d.found) { var f = found[d.found]; return startWizard(f.id, f.name, f.guess); }
    if (d.ans) { native({ cmd: 'haptic' }); return wizAnswer(d.ans); }
    if (d.power) { var t = byId(d.power); native({ cmd: 'haptic' }); setPower(t, !t.on); refresh(t); return save(); }
    if (d.preset) { var p = PRESETS[+d.preset]; return applyColor(p[1], p[2]); }
    if (d.tab) { view.tab = d.tab; return redraw(); }
    if (d.style) { view.style = d.style; return redraw(); }
    if (d.fx) return useFx(l, +d.fx, l.rev);
    if (d.anim) return useAnim(l, d.anim);
    switch (d.act) {
      case 'allon': case 'alloff':
        var ready = lights.filter(function (x) { return isReady(x.id); });
        native({ cmd: 'haptic' });
        ready.forEach(function (x) { setPower(x, d.act === 'allon'); refresh(x); });
        if (ready.length < lights.length) toast(ready.length ? ready.length + ' de ' + lights.length + ' luces respondieron' : 'Ninguna luz está conectada');
        return save();
      case 'reverse':
        if (l.fx != null) return useFx(l, l.fx, !l.rev);
        l.rev = !l.rev; save(); return redraw();
      case 'solid': var t0 = view.name === 'all' ? group : l; applyColor(t0.h, t0.s); return redraw();
      case 'settings': return native({ cmd: 'settings' });
      case 'again': return wizTest();
      case 'retry': case 'restart': return startWizard(wiz.id, wiz.bt, wiz.guess, wiz.existing);
      case 'report': return report();
      case 'retest': return startWizard(l.id, l.bt, l.proto, true);
      case 'close': return closeSheet();
      case 'rename':
        openSheet('<h2>Cambiar nombre</h2><form id="renameform"><input class="text" id="name" maxlength="40" autocomplete="off" aria-label="Nombre de la luz" value="' +
          esc(l.name) + '"><p class="error" id="nameerr" role="alert"></p><div class="two"><button type="button" class="btn" data-act="close">Cancelar</button>' +
          '<button class="btn primary">Guardar</button></div></form>');
        return $('#name').focus();
      case 'remove':
        openSheet('<h2>¿Quitar “' + esc(l.name) + '”?</h2><p class="muted">Desaparece de la app. Puedes volver a agregarla cuando quieras.</p>' +
          '<div class="two"><button class="btn" data-act="close">Cancelar</button><button class="btn danger" data-act="doremove">Quitar</button></div>');
        return;
      case 'doremove':
        lights = lights.filter(function (x) { return x !== l; }); syncTicker();
        native({ cmd: 'disconnect', id: l.id }); delete conn[l.id];
        closeSheet(); saveNow(); go('home'); return toast(l.name + ' se quitó');
    }
  });
  document.addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('#name').value, renaming = e.target.id === 'renameform';
    var problem = nameProblem(name, renaming ? view.id : null);
    if (problem) { $('#nameerr').textContent = problem; return; }
    if (document.activeElement) document.activeElement.blur();
    if (renaming) { byId(view.id).name = name.trim().replace(/\s+/g, ' '); saveNow(); closeSheet(); render(); } else wizSave(name);
  });
  document.addEventListener('input', function (e) {
    var el = e.target, l = byId(view.id);
    if (el.dataset.bri) { var t = byId(el.dataset.bri); setBri(t, +el.value); refresh(t); return save(); }
    if (el.id === 'allbri') {
      group.bri = +el.value; $('#allval').textContent = group.bri + ' %';
      lights.forEach(function (x) { if (isReady(x.id)) setBri(x, group.bri); }); return save();
    }
    if (el.id === 'spd') {
      $('#spdval').textContent = el.value + ' %';
      if (view.name !== 'all') setSpeed(l, +el.value);
      else { group.speed = +el.value; lights.forEach(function (x) { if (x.anim && x.anim === group.anim) setSpeed(x, group.speed); }); }
      return save();
    }
  });
  // La tira de LEDs se puede tocar o arrastrar en cualquier punto (no hace falta atinarle al control).
  var drag = null;
  function dragTo(x) {
    var b = drag.el.getBoundingClientRect(), v = Math.max(1, Math.min(100, Math.round((x - b.left) / b.width * 100)));
    var input = $('input', drag.el), t = byId(input.dataset.bri);
    if (!t || input.disabled) return;
    input.value = v; setBri(t, v); refresh(t); save();
  }
  document.addEventListener('pointerdown', function (e) {
    var el = e.target.closest('.strip');
    drag = el && $('input', el) ? { el: el, x: e.clientX, moving: false } : null;
  });
  document.addEventListener('pointermove', function (e) {
    if (!drag) return;
    if (!drag.moving && Math.abs(e.clientX - drag.x) > 6) drag.moving = true;
    if (drag.moving) dragTo(e.clientX);
  });
  document.addEventListener('pointerup', function (e) { if (drag) dragTo(e.clientX); drag = null; });
  document.addEventListener('pointercancel', function () { drag = null; });   // el dedo estaba desplazando la lista
  // Vuelve a dibujar la pantalla sin perder el punto donde estabas.
  function redraw() { var y = window.scrollY; render(); window.scrollTo(0, y); }
  function useFx(l, n, rev) {
    if (!isReady(l.id)) return toast('La luz no está conectada');
    native({ cmd: 'haptic' }); setFx(l, n, rev); redraw(); save();
  }
  function useAnim(l, id) {
    var all = view.name === 'all', targets = (all ? lights : [l]).filter(function (x) { return isReady(x.id); });
    if (!targets.length) return toast(all ? 'Ninguna luz está conectada' : 'La luz no está conectada');
    native({ cmd: 'haptic' });
    if (all) group.anim = id;
    targets.forEach(function (x) {
      if (all) { x.h = group.h; x.s = group.s; x.speed = group.speed; }
      setAnim(x, id);
    });
    redraw(); save();
  }

  /* ---------- Avisos desde la parte nativa ---------- */
  window.onNative = function (m) {
    if (m.ev === 'state') {
      bt = m.state; paintBanner();
      if (bt === 'on') connectAll(); else conn = {};
      lights.forEach(refresh);
    } else if (m.ev === 'found') {
      var f = found[m.id] || (found[m.id] = { id: m.id });
      f.name = m.name || f.name || ''; f.rssi = m.rssi;
      f.guess = Proto.detect(f.name, m.services) || f.guess || null;
      if (!paintTimer) paintTimer = setTimeout(paintFound, 700);
    } else if (m.ev === 'ready') {
      if (!byId(m.id) && !(wiz && wiz.id === m.id)) return native({ cmd: 'disconnect', id: m.id });
      conn[m.id] = { status: 'ready', chars: m.chars };
      var l = byId(m.id);
      if (wiz && wiz.id === m.id && (wiz.step === 'connecting' || wiz.step === 'noconnect')) return wizReady();
      if (l) { delete frame[l.id]; tx(l.id, l.proto, 'init', Proto.P[l.proto].init); refresh(l); if (view.name === 'light' && view.id === l.id) redraw(); }
    } else if (m.ev === 'lost' || m.ev === 'unknown') {
      var light = byId(m.id);
      if (!light && !(wiz && wiz.id === m.id)) { delete conn[m.id]; return; }
      conn[m.id] = { status: m.ev === 'unknown' ? 'unknown' : 'connecting', chars: [] };
      if (light) refresh(light);
      // Se reintenta con una pausa; iOS deja el pedido pendiente hasta que la luz aparezca.
      setTimeout(function () {
        var wanted = byId(m.id) || (wiz && wiz.id === m.id);
        if (!background && bt === 'on' && wanted && !isReady(m.id)) native({ cmd: 'connect', id: m.id });
      }, m.ev === 'unknown' ? 5000 : 1000);
    } else if (m.ev === 'background') {
      background = true; saveNow(); syncTicker();
    } else if (m.ev === 'foreground') {
      background = false; syncTicker();
      if (bt === 'on') connectAll();
      lights.forEach(refresh);
    }
  };

  render();
  syncTicker();
  native({ cmd: 'ready' });
})();
