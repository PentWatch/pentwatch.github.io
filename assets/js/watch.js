/* ==========================================================
   PentWatch — simulateur Wear OS
   Tout est simulé côté navigateur : aucune requête réseau.
   Données : _data/sim.yml (injectées dans window.PW_DATA)
   API publique : window.PentWatchSim.open('nmap'|'searchsploit'|'hid'|'nfc')
   ========================================================== */
(function () {
  'use strict';

  var DATA = window.PW_DATA || {};
  var CONF = window.PW_CONF || {};
  var PKG = CONF.package || 'com.pentwatch.app';
  var NMAP_V = CONF.nmap_version || '7.95';
  var DEV_IP = CONF.device_ip || '192.168.1.57';
  var BIN = '/data/data/' + PKG + '/files/bin';
  var LOGO = window.PW_LOGO || '';
  var HOSTS = ((DATA.network || {}).hosts) || [];
  var EXPLOITS = DATA.exploits || [];
  var NS = 'http://www.w3.org/2000/svg';

  var root = document.getElementById('pw-screen');
  if (!root) return;
  var fitBox = document.getElementById('pw-fit');
  var watchEl = document.getElementById('pw-watch');
  var crown = document.getElementById('pw-crown');
  var sideBtn = document.getElementById('pw-side');
  var cons = document.getElementById('pw-console');

  /* ---------------- utilitaires ---------------- */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, k) {
    if (k == null || k === false) return;
    if (Array.isArray(k)) { k.forEach(function (x) { append(el, x); }); return; }
    el.append(k.nodeType ? k : document.createTextNode(String(k)));
  }
  function icon(id) {
    var s = document.createElementNS(NS, 'svg');
    var u = document.createElementNS(NS, 'use');
    u.setAttribute('href', '#i-' + id);
    s.appendChild(u);
    return s;
  }
  function pad(s, n) { s = String(s); while (s.length < n) s += ' '; return s; }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function fmtTime(d) {
    d = d || new Date();
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]\.?M\.?$/i, '');
  }
  function stamp() { var d = new Date(); return d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate()) + '_' + two(d.getHours()) + two(d.getMinutes()); }

  /* ---------------- console « coulisses » ---------------- */
  function log(kind, text) {
    if (!cons) return;
    var ts = new Date().toTimeString().slice(0, 8);
    cons.appendChild(h('div', { class: 'ln ' + kind }, h('span', { class: 'ts' }, ts), text));
    while (cons.children.length > 500) cons.removeChild(cons.firstChild);
    cons.scrollTop = cons.scrollHeight;
  }
  var clr = document.getElementById('pw-console-clear');
  if (clr) clr.addEventListener('click', function () { cons.innerHTML = ''; });

  /* ---------------- pile d'écrans ---------------- */
  var stack = [];
  function top() { return stack[stack.length - 1]; }

  function makeScreen(cls) {
    var s = { el: h('div', { class: 'scr ' + (cls || '') }), timers: [], scroller: null };
    s.after = function (fn, ms) { var id = setTimeout(fn, ms); s.timers.push(function () { clearTimeout(id); }); return id; };
    s.every = function (fn, ms) { var id = setInterval(fn, ms); s.timers.push(function () { clearInterval(id); }); return id; };
    return s;
  }
  function destroy(s) {
    s.timers.forEach(function (f) { f(); });
    if (s.onDestroy) s.onDestroy();
    if (s.el.parentNode) s.el.parentNode.removeChild(s.el);
  }
  function show(s, animate) {
    var prev = top();
    if (prev) prev.el.style.display = 'none';
    stack.push(s);
    root.appendChild(s.el);
    if (animate !== false) {
      s.el.classList.add('enter');
      s.el.addEventListener('animationend', function () { s.el.classList.remove('enter'); }, { once: true });
    }
    refresh(s);
    return s;
  }
  function push(builder, arg) { return show(builder(arg)); }
  function replace(builder, arg) {
    var old = stack.pop();
    var s = builder(arg);
    show(s);
    destroy(old);
    return s;
  }
  function back() {
    if (stack.length <= 1) return false;
    var t = stack.pop();
    var b = top();
    b.el.style.display = '';
    t.el.classList.add('leave');
    setTimeout(function () { destroy(t); }, 260);
    if (b.onResume) b.onResume();
    refresh(b);
    return true;
  }
  function resetTo(builders) {
    while (stack.length) destroy(stack.pop());
    builders.forEach(function (b, i) { show(b(), i === builders.length - 1); });
  }
  function goHome() {
    if (stack.length === 1) return;
    resetTo([Face]);
    log('ui', 'ui: KEYCODE_HOME → watch face');
  }

  /* ---------------- toast ---------------- */
  var toastTimer;
  function toast(msg) {
    var t = root.querySelector('.w-toast');
    if (!t) { t = h('p', { class: 'w-toast', role: 'status' }); root.appendChild(t); }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 1800);
  }

  /* ---------------- listes courbes (ScalingLazyColumn) ---------------- */
  function listScreen(cls) {
    var s = makeScreen(cls);
    var list = h('div', { class: 'w-list' });
    s.list = list; s.scroller = list;
    s.el.appendChild(list);
    s.el.appendChild(h('div', { class: 'w-time' }, fmtTime()));
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'w-indicator');
    svg.setAttribute('viewBox', '0 0 380 380');
    svg.innerHTML = '<path class="trk"/><path class="thm"/>';
    s.el.appendChild(svg);
    s.indicator = svg;
    var raf = 0;
    list.addEventListener('scroll', function () {
      if (raf) return;
      raf = requestAnimationFrame(function () { raf = 0; curve(s); });
    }, { passive: true });
    return s;
  }
  function arcPath(a0, a1, r) {
    var c = 190, rad = Math.PI / 180;
    var x0 = c + r * Math.cos(a0 * rad), y0 = c + r * Math.sin(a0 * rad);
    var x1 = c + r * Math.cos(a1 * rad), y1 = c + r * Math.sin(a1 * rad);
    return 'M' + x0.toFixed(1) + ' ' + y0.toFixed(1) + ' A' + r + ' ' + r + ' 0 0 1 ' + x1.toFixed(1) + ' ' + y1.toFixed(1);
  }
  function curve(s) {
    var L = s.list;
    if (!L) return;
    var H = L.clientHeight, R = H / 2, st = L.scrollTop;
    var kids = L.children;
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      var cy = k.offsetTop + k.offsetHeight / 2 - st;
      var d = (cy - R) / R, ad = Math.abs(d);
      if (k.offsetHeight < R && ad > 0.42 && ad < 1.6) {
        var t = Math.min(1, (ad - 0.42) / 0.58);
        var sc = 1 - 0.3 * t * t;
        var ty = -Math.sign(d) * 14 * t * t;
        k.style.transform = 'translateY(' + ty.toFixed(1) + 'px) scale(' + sc.toFixed(3) + ')';
        k.style.opacity = (1 - 0.55 * t).toFixed(2);
      } else if (k.style.transform) {
        k.style.transform = ''; k.style.opacity = '';
      }
    }
    // indicateur de défilement en arc, côté droit
    var ind = s.indicator, max = L.scrollHeight - H;
    if (max <= 4) { ind.style.opacity = 0; return; }
    ind.style.opacity = 1;
    var A0 = -26, A1 = 26, span = A1 - A0;
    var len = Math.max(8, span * H / L.scrollHeight);
    var start = A0 + (span - len) * (st / max);
    ind.querySelector('.trk').setAttribute('d', arcPath(A0, A1, 178));
    ind.querySelector('.thm').setAttribute('d', arcPath(start, start + len, 178));
  }
  function refresh(s) { if (s && s.list) requestAnimationFrame(function () { curve(s); }); }
  function scrollToEl(s, el, smooth) {
    if (!s.list || !el) return;
    var y = el.offsetTop - s.list.clientHeight / 2 + el.offsetHeight / 2;
    s.list.scrollTo({ top: y, behavior: smooth === false ? 'auto' : 'smooth' });
  }

  /* ---------------- composants Wear ---------------- */
  function title(t) { return h('div', { class: 'w-title' }, t); }
  function section(t, small) { return h('div', { class: 'w-section' + (small ? ' small' : '') }, t); }
  function chip(label, opts) {
    opts = opts || {};
    var lbl = h('span', { class: 'lbl' }, opts.clamp ? h('span', { class: 'clamp' }, label) : label, opts.sub ? h('small', null, opts.sub) : null);
    var ic = null;
    if (opts.img) ic = h('span', { class: 'ic' }, h('img', { src: opts.img, alt: '' }));
    else if (opts.icon) ic = h('span', { class: 'ic', style: opts.iconStyle || null }, icon(opts.icon));
    var b = h('button', { type: 'button', class: 'w-chip ' + (opts.cls || '') }, ic, lbl);
    if (opts.onclick) b.addEventListener('click', opts.onclick);
    return b;
  }
  function toggle(label, obj, key, sub, onChange) {
    var b = h('button', { type: 'button', class: 'w-chip' + (obj[key] ? ' on' : ''), role: 'switch', 'aria-checked': String(!!obj[key]) },
      h('span', { class: 'lbl' }, label, sub ? h('small', null, sub) : null),
      h('span', { class: 'w-check' }, icon('check')));
    b.addEventListener('click', function () {
      obj[key] = !obj[key];
      b.classList.toggle('on', obj[key]);
      b.setAttribute('aria-checked', String(obj[key]));
      if (onChange) onChange(obj[key]);
    });
    return b;
  }
  function radios(items, get, set) {
    var btns = items.map(function (it, i) {
      var b = h('button', { type: 'button', class: 'w-chip' + (get() === i ? ' on' : ''), role: 'radio' },
        h('span', { class: 'lbl' }, it.label, it.sub ? h('small', null, it.sub) : null),
        h('span', { class: 'w-radio' }));
      b.addEventListener('click', function () {
        set(i);
        btns.forEach(function (x, j) { x.classList.toggle('on', j === i); });
      });
      return b;
    });
    return btns;
  }
  function inputRow(value, onInput, label) {
    var inp = h('input', { type: 'text', value: value, spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off', 'aria-label': label || 'input' });
    inp.addEventListener('input', function () { onInput(inp.value); });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') inp.blur(); e.stopPropagation(); });
    return h('label', { class: 'w-input-row' }, '>', inp);
  }
  function kv(k, v, mono) { return h('div', { class: 'w-kv' }, h('b', null, k), h('span', { class: mono ? 'm' : '' }, v)); }
  function pulse(ic) { return h('div', { class: 'w-pulse' }, h('div', { class: 'disc' }, icon(ic))); }
  function ring() {
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'w-ring');
    svg.setAttribute('viewBox', '0 0 380 380');
    var C = 2 * Math.PI * 184;
    svg.innerHTML = '<circle class="bg" cx="190" cy="190" r="184"/><circle class="fg" cx="190" cy="190" r="184" stroke-dasharray="' + C + '" stroke-dashoffset="' + C + '"/>';
    svg.set = function (p) { svg.querySelector('.fg').setAttribute('stroke-dashoffset', String(C * (1 - Math.max(0, Math.min(1, p))))); };
    return svg;
  }

  /* ==========================================================
     Écrans système
     ========================================================== */
  function Face() {
    var s = makeScreen('face');
    s.isFace = true;
    s.el.innerHTML =
      '<svg viewBox="0 0 454 454" style="font-family:Roboto Flex,Roboto,sans-serif">' +
      '<circle cx="227" cy="98" r="54" fill="#141416"/>' +
      '<text x="227" y="88" text-anchor="middle" font-size="17" font-weight="700" fill="#fff">BPM</text>' +
      '<text class="bpm" x="227" y="121" text-anchor="middle" font-size="29" font-weight="700" fill="#fff">93</text>' +
      '<circle cx="227" cy="356" r="54" fill="#141416"/>' +
      '<use href="#i-cal" x="213" y="316" width="28" height="28" fill="#7aa7ff"/>' +
      '<text class="date" x="227" y="378" text-anchor="middle" font-size="22" font-weight="700" fill="#fff">Dec 7</text>' +
      '<line class="hh" x1="227" y1="227" x2="227" y2="122" stroke="#2c5ec4" stroke-width="24" stroke-linecap="round"/>' +
      '<line class="mh" x1="227" y1="227" x2="227" y2="72" stroke="#bcd0fb" stroke-width="20" stroke-linecap="round"/>' +
      '<line class="sh" x1="227" y1="262" x2="227" y2="58" stroke="#f2f2f2" stroke-width="4" stroke-linecap="round"/>' +
      '<circle cx="227" cy="227" r="6" fill="#000" stroke="#f2f2f2" stroke-width="2.5"/>' +
      '</svg>';
    var hh = s.el.querySelector('.hh'), mh = s.el.querySelector('.mh'), sh = s.el.querySelector('.sh');
    var bpm = s.el.querySelector('.bpm'), date = s.el.querySelector('.date');
    var b = 93;
    function tick() {
      var d = new Date();
      var sec = d.getSeconds() + d.getMilliseconds() / 1000;
      var min = d.getMinutes() + sec / 60;
      var hr = (d.getHours() % 12) + min / 60;
      hh.setAttribute('transform', 'rotate(' + (hr * 30) + ' 227 227)');
      mh.setAttribute('transform', 'rotate(' + (min * 6) + ' 227 227)');
      sh.setAttribute('transform', 'rotate(' + (sec * 6) + ' 227 227)');
      date.textContent = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }
    tick();
    s.every(tick, 100);
    s.every(function () { b = Math.max(68, Math.min(112, b + Math.round((Math.random() - 0.5) * 4))); bpm.textContent = b; }, 2500);
    s.el.addEventListener('click', function () { push(Launcher); });
    return s;
  }

  function Launcher() {
    var s = listScreen();
    s.list.style.justifyContent = 'center';
    s.list.style.padding = '40px 0';
    s.list.append(
      title('Recents'),
      chip('PentWatch', { img: LOGO, onclick: launchPentWatch }),
      chip('Flashlight', { icon: 'flash', iconStyle: 'color:#1a73e8', onclick: function () { push(Flashlight); } }),
      chip('All apps', { cls: 'blue', onclick: function () { push(AllApps); } })
    );
    return s;
  }

  function AllApps() {
    var s = listScreen('w-applist');
    var na = function () { toast('Not available in this demo'); };
    s.list.append(
      title('Apps'),
      chip('Flashlight', { icon: 'flash', onclick: function () { push(Flashlight); } }),
      chip('Heart rate', { icon: 'heart', onclick: na }),
      chip('PentWatch', { img: LOGO, onclick: launchPentWatch }),
      chip('Play Store', { icon: 'play', onclick: na }),
      chip('Settings', { icon: 'tune', onclick: na }),
      chip('Timer', { icon: 'timer', onclick: na })
    );
    return s;
  }

  function Flashlight() {
    var s = makeScreen('flash');
    s.el.textContent = 'tap to turn off';
    s.el.addEventListener('click', function () { back(); });
    return s;
  }

  function launchPentWatch() {
    log('info', 'I/ActivityTaskManager: START u0 {cmp=' + PKG + '/.MainActivity}');
    push(Splash);
  }

  function Splash() {
    var s = makeScreen('splash');
    s.el.appendChild(h('img', { src: LOGO, alt: 'PentWatch' }));
    s.after(function () { replace(Menu); }, 950);
    return s;
  }

  /* ==========================================================
     PentWatch — menu
     ========================================================== */
  var APPS = [
    { id: 'nmap', name: 'Nmap Scan', icon: 'wifi' },
    { id: 'searchsploit', name: 'Searchsploit', icon: 'search' },
    { id: 'hid', name: 'HID', icon: 'hid' },
    { id: 'nfc', name: 'NFC', icon: 'nfc' }
  ];
  function builderFor(id) { return { nmap: Nmap, searchsploit: Searchsploit, hid: Hid, nfc: Nfc }[id]; }

  function Menu() {
    var s = listScreen();
    s.list.append(title('PentWatch'));
    APPS.forEach(function (a) {
      var b = h('button', { type: 'button', class: 'w-app' }, h('span', { class: 'disc' }, icon(a.icon)), h('span', null, a.name));
      b.addEventListener('click', function () { log('ui', 'ui: open ' + a.name); push(builderFor(a.id)); });
      s.list.append(b);
    });
    s.list.append(h('div', { class: 'w-sub', style: 'margin-top:14px' }, 'v1.0 · demo build'));
    return s;
  }

  /* ==========================================================
     Nmap
     ========================================================== */
  var nm = {
    target: '192.168.1.1', root: true,
    A: false, sn: false, sV: false,
    v6: false, Pn: false, sS: false, sU: false, n: false, open: false,
    ports: 0, T: 3, vuln: false, sC: false, v: false,
    oN: false, oX: false, oG: false
  };
  var lastExports = [];
  var PORT_MODES = [
    { label: 'All default ports', arg: null, count: 1000 },
    { label: 'Fast · top 100 (-F)', arg: '-F', count: 100 },
    { label: 'Web · 80,443,8080', arg: '-p 80,443,8080', count: 3 },
    { label: 'All ports (-p-)', arg: '-p-', count: 65535 }
  ];
  var TOP100 = [7, 9, 13, 21, 22, 23, 25, 26, 37, 53, 79, 80, 81, 88, 106, 110, 111, 113, 119, 135, 139, 143, 144, 179, 199, 389, 427, 443, 444, 445, 465, 513, 514, 515, 543, 544, 548, 554, 587, 631, 646, 873, 990, 993, 995, 1025, 1026, 1027, 1028, 1029, 1110, 1433, 1720, 1723, 1755, 1900, 2000, 2001, 2049, 2121, 2717, 3000, 3128, 3306, 3389, 3986, 4899, 5000, 5009, 5051, 5060, 5101, 5190, 5357, 5432, 5631, 5666, 5800, 5900, 6000, 6001, 6646, 7070, 8000, 8008, 8009, 8080, 8081, 8443, 8888, 9100, 9999, 10000, 32768, 49152, 49153, 49154, 49155, 49156, 49157];
  var TIMINGS = ['Paranoid', 'Sneaky', 'Polite', 'Normal', 'Aggressive', 'Insane'];
  var T_DELAY = [1100, 650, 380, 190, 90, 40];

  function nmapArgs() {
    var a = [];
    if (nm.A) a.push('-A');
    if (nm.sn) a.push('-sn');
    if (nm.sV) a.push('-sV');
    if (nm.v6) a.push('-6');
    if (nm.Pn) a.push('-Pn');
    if (nm.sS) a.push('-sS');
    if (nm.sU) a.push('-sU');
    if (nm.n) a.push('-n');
    if (nm.open) a.push('--open');
    var pm = PORT_MODES[nm.ports].arg;
    if (pm) a.push(pm);
    a.push('-T' + nm.T);
    if (nm.sC) a.push('-sC');
    if (nm.vuln) a.push('--script vuln');
    if (nm.v) a.push('-v');
    if (nm.oN) a.push('-oN scan.nmap');
    if (nm.oX) a.push('-oX scan.xml');
    if (nm.oG) a.push('-oG scan.gnmap');
    return a;
  }
  function nmapCmd() { return ['nmap'].concat(nmapArgs()).join(' ') + (nm.target ? ' ' + nm.target : ''); }

  function Nmap() {
    var s = listScreen();
    var L = s.list;
    var cmdEl, out, startBtn, after;
    function upd() { cmdEl.textContent = nmapCmd(); }
    function t(label, key, sub) { return toggle(label, nm, key, sub, upd); }

    L.append(
      h('div', { class: 'w-sub', style: 'margin:0 0 4px' }, 'Nmap Scan'),
      section('Target (IP or CIDR)'),
      inputRow(nm.target, function (v) { nm.target = v.trim(); upd(); }, 'Target'),
      t('Use root (su)', 'root'),
      section('Scan Type'),
      t('OS detect, scripts, traceroute (-A)', 'A'),
      t('Ping Scan (-sn)', 'sn'),
      t('Service/Version detection (-sV)', 'sV'),
      section('Additional Options'),
      t('Enable IPv6 (-6)', 'v6'),
      t('Skip host discovery (-Pn)', 'Pn'),
      t('SYN scan (-sS, needs root)', 'sS'),
      t('UDP scan (-sU, needs root)', 'sU'),
      t('No DNS resolution (-n)', 'n'),
      t('Only show open ports (--open)', 'open'),
      section('Ports')
    );
    var portChip = chip(PORT_MODES[nm.ports].label, {
      cls: 'primary', onclick: function () {
        nm.ports = (nm.ports + 1) % PORT_MODES.length;
        portChip.querySelector('.lbl').textContent = PORT_MODES[nm.ports].label;
        upd();
      }
    });
    L.append(portChip, section('Timing Template'));
    append(L, radios(TIMINGS.map(function (n, i) { return { label: 'T' + i + ' · ' + n }; }),
      function () { return nm.T; }, function (i) { nm.T = i; upd(); }));
    L.append(
      section('Scripts (NSE)'),
      t('Vulnerability scan (--script vuln)', 'vuln'),
      t('Default scripts (-sC)', 'sC'),
      section('Output'),
      t('Verbose (-v)', 'v'),
      section('Export'),
      t('Normal (-oN)', 'oN'),
      t('XML (-oX)', 'oX'),
      t('Grepable (-oG)', 'oG'),
      chip('Share via Web', { cls: 'primary', onclick: function () { push(ShareWeb); } }),
      section('Command')
    );
    cmdEl = h('div', { class: 'w-cmd' });
    L.append(cmdEl);
    startBtn = chip('Start Scan', { cls: 'center', onclick: toggleScan });
    out = h('div', { class: 'w-out' }, h('span', { class: 'cursor' }, '_'));
    after = h('div', { style: 'display:flex;flex-direction:column;gap:6px;align-items:center' });
    L.append(startBtn, out, after);
    s.startBtn = startBtn;
    upd();

    var running = false, lines = [], idx = 0, t0 = 0, res = null;
    function setBtn(label, cls) {
      startBtn.querySelector('.lbl').textContent = label;
      startBtn.className = 'w-chip center ' + (cls || '');
    }
    function toggleScan() {
      if (running) { stopScan(true); return; }
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      res = simulateNmap();
      lines = res.lines; idx = 0; t0 = Date.now();
      out.innerHTML = ''; after.innerHTML = '';
      running = true;
      setBtn('Stop Scan', 'danger');
      var args = nmapArgs().join(' ');
      log('info', 'I/PentWatch: NmapRunner.start(target="' + nm.target + '")');
      if (nm.root) {
        log('cmd', 'su -c "' + BIN + '/nmap --datadir ' + BIN + '/../share/nmap ' + args + ' ' + nm.target + '"');
        log('info', 'I/su: root access granted to ' + PKG);
      } else {
        log('cmd', BIN + '/nmap --unprivileged ' + args + ' ' + nm.target);
        log('warn', 'W/PentWatch: no root → raw sockets unavailable, TCP connect() scan');
      }
      log('info', 'I/PentWatch: nmap pid=' + (3000 + Math.floor(Math.random() * 6000)));
      s.after(step, 120);
    }
    function step() {
      if (!running) return;
      if (idx >= lines.length) { finish(); return; }
      var ln = lines[idx++];
      var nearBottom = L.scrollHeight - L.scrollTop - L.clientHeight < 220;
      var span = h('span', { class: ln.c || '' }, ln.t + '\n');
      out.appendChild(span);
      log(ln.c === 'e' ? 'err' : 'out', 'stdout│ ' + ln.t);
      if (nearBottom) L.scrollTop = L.scrollHeight;
      curve(s);
      s.after(step, T_DELAY[nm.T] * (ln.slow || 1) * (ln.t ? 1 : 0.3));
    }
    function finish() {
      running = false;
      setBtn('Start Scan');
      out.appendChild(h('span', { class: 'cursor' }, '_'));
      var code = res.error ? 1 : 0;
      log(code ? 'err' : 'info', 'I/PentWatch: nmap exited code=' + code + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
      if (!res.error) {
        lastExports = res.exports.slice();
        res.exports.forEach(function (f) { log('cmd', 'cp ' + f.name + ' /sdcard/PentWatch/scans/' + f.saved); });
        if (res.exports.length) toast('Saved to /sdcard/PentWatch/scans');
        res.searches.slice(0, 3).forEach(function (q) {
          after.appendChild(chip('Searchsploit', { icon: 'search', sub: q, cls: 'primary', onclick: function () { push(Searchsploit, { q: q, run: true }); } }));
        });
      }
      curve(s);
    }
    function stopScan(user) {
      if (!running) return;
      running = false;
      out.appendChild(h('span', { class: 'e' }, '^C\n'));
      setBtn('Start Scan');
      if (user) log('warn', 'W/PentWatch: SIGTERM → nmap');
    }
    s.onDestroy = function () { if (running) { running = false; log('warn', 'W/PentWatch: activity destroyed, nmap killed'); } };
    return s;
  }

  /* ----- moteur de sortie Nmap fictif ----- */
  function ipToInt(ip) {
    var p = ip.split('.');
    if (p.length !== 4) return null;
    var n = 0;
    for (var i = 0; i < 4; i++) {
      if (!/^\d{1,3}$/.test(p[i]) || +p[i] > 255) return null;
      n = n * 256 + (+p[i]);
    }
    return n;
  }
  function parseTarget(t) {
    t = (t || '').trim();
    if (!t) return { err: 'empty' };
    var m = t.match(/^(\d+\.\d+\.\d+\.\d+)(?:\/(\d{1,2}))?$/);
    if (m) {
      var base = ipToInt(m[1]);
      var bits = m[2] != null ? +m[2] : 32;
      if (base == null || bits > 32) return { err: 'resolve' };
      var size = Math.pow(2, 32 - bits);
      return { start: base - (base % size), count: size };
    }
    m = t.match(/^(\d+\.\d+\.\d+)\.(\d+)-(\d+)$/);
    if (m) {
      var a = ipToInt(m[1] + '.' + m[2]), b = +m[3];
      if (a == null || b > 255 || b < +m[2]) return { err: 'resolve' };
      return { start: a, count: b - (+m[2]) + 1 };
    }
    var low = t.toLowerCase();
    var host = HOSTS.filter(function (x) { return x.hostname === low || x.hostname.split('.')[0] === low; })[0];
    if (low === 'localhost') host = HOSTS.filter(function (x) { return x.self; })[0];
    if (host) return { start: ipToInt(host.ip), count: 1 };
    return { err: 'resolve' };
  }
  function nowStr() {
    var d = new Date(), tz = '';
    try { tz = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(d).filter(function (p) { return p.type === 'timeZoneName'; })[0].value; } catch (e) { /* noop */ }
    return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' ' + two(d.getHours()) + ':' + two(d.getMinutes()) + (tz ? ' ' + tz : '');
  }
  function hhmm() { var d = new Date(); return two(d.getHours()) + ':' + two(d.getMinutes()); }

  function simulateNmap() {
    var L = [], searches = [], exports = [];
    function o(t, c, slow) { L.push({ t: t, c: c, slow: slow }); }
    var res = { lines: L, searches: searches, exports: exports, error: false };
    var P = PORT_MODES[nm.ports];

    o('Starting Nmap ' + NMAP_V + ' ( https://nmap.org ) at ' + nowStr(), 'h', 4);
    if (!nm.root && (nm.sS || nm.sU)) {
      o('You requested a scan type which requires root privileges.', 'e'); o('QUITTING!', 'e'); res.error = true; return res;
    }
    if (!nm.root && nm.A) {
      o('TCP/IP fingerprinting (for OS scan) requires root privileges.', 'e'); o('QUITTING!', 'e'); res.error = true; return res;
    }
    var tg = parseTarget(nm.target);
    if (tg.err || nm.v6) {
      if (tg.err !== 'empty') o('Failed to resolve "' + nm.target + '".', 'e');
      o('WARNING: No targets were specified, so 0 hosts scanned.', 'e');
      o('Nmap done: 0 IP addresses (0 hosts up) scanned in 0.04 seconds');
      return res;
    }
    var inRange = HOSTS.filter(function (x) { var n = ipToInt(x.ip); return n >= tg.start && n < tg.start + tg.count; });
    var deep = nm.sV || nm.A || nm.sC || nm.vuln;
    if (nm.sC || nm.A || nm.vuln) o('NSE: Loaded ' + (nm.vuln ? 105 : 156) + ' scripts for scanning.', 'd');
    if (nm.v) {
      if (!nm.Pn) {
        o('Initiating ' + (nm.root ? 'ARP Ping Scan' : 'Ping Scan') + ' at ' + hhmm(), 'd');
        o('Scanning ' + tg.count + ' host' + (tg.count > 1 ? 's' : '') + ' [' + (nm.root ? '1 port' : '2 ports') + '/host]', 'd', 3);
        o('Completed Ping Scan at ' + hhmm() + ', ' + (0.2 + tg.count / 900).toFixed(2) + 's elapsed (' + tg.count + ' total hosts)', 'd');
      }
      if (!nm.n && inRange.length) o('Initiating Parallel DNS resolution of ' + inRange.length + ' host. at ' + hhmm(), 'd');
      if (!nm.sn && inRange.length) {
        o('Initiating ' + (nm.root ? 'SYN Stealth Scan' : 'Connect Scan') + ' at ' + hhmm(), 'd');
        o('Scanning ' + inRange.length + ' hosts [' + P.count + ' ports/host]', 'd', 3);
        inRange.forEach(function (x) {
          (x.tcp || []).forEach(function (p) { if (portIn(p)) o('Discovered open port ' + p.port + '/tcp on ' + x.ip, 'd'); });
        });
      }
    } else {
      L[L.length - 1].slow = 8;
    }

    var up = 0, totalTime = 0;
    function portIn(p) {
      if (P.arg === '-F') return TOP100.indexOf(p.port) >= 0;
      if (P.arg === '-p 80,443,8080') return [80, 443, 8080].indexOf(p.port) >= 0;
      if (p.allports) return P.arg === '-p-';
      return true;
    }
    function name(x) { return nm.n ? x.ip : x.hostname + ' (' + x.ip + ')'; }

    if (tg.count === 1 && !inRange.length) {
      var ipStr = nm.target;
      if (!nm.Pn) {
        o('Note: Host seems down. If it is really up, but blocking our ping probes, try -Pn', 'd');
        o('Nmap done: 1 IP address (0 hosts up) scanned in 3.08 seconds');
        return res;
      }
      o(''); o('Nmap scan report for ' + ipStr, 'h'); o('Host is up.');
      o('All ' + P.count + ' scanned ports on ' + ipStr + ' are in ignored states.');
      o('Not shown: ' + P.count + ' filtered tcp ports (no-response)');
      o(''); o('Nmap done: 1 IP address (1 host up) scanned in 21.47 seconds');
      return res;
    }

    inRange.forEach(function (x) {
      up++;
      o('', null, 2);
      o('Nmap scan report for ' + name(x), 'h');
      o('Host is up (' + x.latency.toFixed(4) + 's latency).');
      if (nm.sn) {
        if (nm.root && !x.self) o('MAC Address: ' + x.mac + ' (' + x.vendor + ')');
        return;
      }
      var tcp = (x.tcp || []).filter(portIn);
      var closedWhy = nm.root ? 'reset' : 'conn-refused';
      if (!tcp.length) {
        o('All ' + P.count + ' scanned ports on ' + name(x) + ' are in ignored states.');
        o('Not shown: ' + P.count + ' closed tcp ports (' + closedWhy + ')');
      } else {
        if (!nm.open || P.count - tcp.length > 0) o('Not shown: ' + (P.count - tcp.length) + ' closed tcp ports (' + closedWhy + ')');
        var w = Math.max(8, Math.max.apply(null, tcp.map(function (p) { return p.service.length; })) + 1);
        var showVer = nm.sV || nm.A;
        o(pad('PORT', 9) + pad('STATE', 6) + pad('SERVICE', w) + (showVer ? 'VERSION' : ''), 'h');
        tcp.forEach(function (p) {
          o(pad(p.port + '/tcp', 9) + pad('open', 6) + pad(p.service, w) + (showVer && p.version ? p.version : ''));
          if ((nm.sC || nm.A) && p.script) p.script.forEach(function (l) { o(l, 'd'); });
          if (nm.vuln && p.vuln) p.vuln.forEach(function (l) { o(l, 'v'); });
          if (showVer && p.search && searches.indexOf(p.search) < 0) searches.push(p.search);
        });
      }
      if (nm.sU && x.udp && x.udp.length) {
        x.udp.forEach(function (p) { o(pad(p.port + '/udp', 9) + pad('open|filtered', 14) + p.service); });
      }
      if (nm.root && !x.self) o('MAC Address: ' + x.mac + ' (' + x.vendor + ')');
      if (nm.A && x.os) {
        o('Device type: ' + x.os.type);
        o('Running: ' + x.os.running);
        o('OS details: ' + x.os.details);
        o('Network Distance: ' + (x.self ? '0 hops' : '1 hop'));
        if (!x.self) {
          o(''); o('TRACEROUTE', 'h'); o('HOP RTT     ADDRESS');
          o('1   ' + pad((x.latency * 1000).toFixed(2) + ' ms', 8) + name(x));
        }
      }
      totalTime += (nm.sV || nm.A ? 6 : 1.2) + (nm.vuln ? 9 : 0) + (nm.sU ? 14 : 0);
    });

    o('');
    if (nm.A) o('OS and Service detection performed. Please report any incorrect results at https://nmap.org/submit/ .', 'd');
    else if (nm.sV) o('Service detection performed. Please report any incorrect results at https://nmap.org/submit/ .', 'd');
    var secs = (1.5 + totalTime + tg.count / 40) * [8, 4, 2, 1, 0.7, 0.5][nm.T];
    o('Nmap done: ' + tg.count + ' IP address' + (tg.count > 1 ? 'es' : '') + ' (' + up + ' host' + (up === 1 ? '' : 's') + ' up) scanned in ' + secs.toFixed(2) + ' seconds', 'h');

    var st = stamp();
    if (nm.oN) exports.push({ name: 'scan.nmap', saved: 'scan_' + st + '.nmap' });
    if (nm.oX) exports.push({ name: 'scan.xml', saved: 'scan_' + st + '.xml' });
    if (nm.oG) exports.push({ name: 'scan.gnmap', saved: 'scan_' + st + '.gnmap' });
    exports.forEach(function (f) { o('→ /sdcard/PentWatch/scans/' + f.saved, 'd'); });
    if (deep && !searches.length) { /* rien à rechercher */ }
    return res;
  }

  function ShareWeb() {
    var s = listScreen();
    var url = 'http://' + DEV_IP + ':8080/';
    s.list.append(
      title('Share via Web'),
      pulse('share'),
      h('div', { class: 'w-status ok' }, h('i'), 'Server running'),
      h('div', { class: 'w-cmd', style: 'text-align:center;font-size:15px' }, url),
      h('div', { class: 'w-sub' }, 'Open this address from any device on the same Wi-Fi'),
      section('Files', true)
    );
    if (lastExports.length) lastExports.forEach(function (f) { s.list.append(kv('scan', f.saved, true)); });
    else s.list.append(h('div', { class: 'w-sub' }, 'No export yet — tick -oN / -oX / -oG and run a scan'));
    s.list.append(chip('Stop server', { cls: 'danger center', onclick: function () { back(); } }));
    log('info', 'I/WebShare: HTTP server listening on 0.0.0.0:8080 (root=/sdcard/PentWatch/scans)');
    s.onDestroy = function () { log('info', 'I/WebShare: server stopped'); };
    return s;
  }

  /* ==========================================================
     Searchsploit
     ========================================================== */
  var ss = { q: 'vsftpd 2.3.4', t: false, e: false, w: false };
  function ssArgs() { return (ss.t ? '-t ' : '') + (ss.e ? '-e ' : '') + (ss.w ? '-w ' : ''); }
  function ssSearch() {
    var q = ss.q.trim().toLowerCase();
    if (!q) return [];
    var terms = q.split(/\s+/);
    return EXPLOITS.filter(function (x) {
      var hay = (ss.t ? x.title : x.title + ' ' + x.path).toLowerCase();
      if (ss.e) return hay.indexOf(q) >= 0;
      return terms.every(function (t) { return hay.indexOf(t) >= 0; });
    });
  }
  function Searchsploit(preset) {
    if (preset && preset.q) ss.q = preset.q;
    var s = listScreen();
    var L = s.list, cmdEl, results;
    function upd() { cmdEl.textContent = 'searchsploit ' + ssArgs() + ss.q; }
    L.append(
      h('div', { class: 'w-sub', style: 'margin:0 0 4px' }, 'Searchsploit'),
      section('Search term'),
      inputRow(ss.q, function (v) { ss.q = v; upd(); }, 'Search term'),
      toggle('Title only (-t)', ss, 't', null, upd),
      toggle('Exact match (-e)', ss, 'e', null, upd),
      toggle('Show URLs (-w)', ss, 'w', null, upd),
      section('Command')
    );
    cmdEl = h('div', { class: 'w-cmd' });
    var go = chip('Search', { cls: 'center', onclick: run });
    results = h('div', { style: 'display:flex;flex-direction:column;gap:6px;align-items:center' });
    L.append(cmdEl, go, results);
    upd();

    function run() {
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      var r = ssSearch();
      results.innerHTML = '';
      log('cmd', BIN + '/searchsploit ' + ssArgs() + ss.q);
      var line = '-'.repeat(46) + ' ' + '-'.repeat(26);
      log('out', line);
      log('out', pad(' Exploit Title', 46) + '|  ' + (ss.w ? 'URL' : 'Path'));
      log('out', line);
      r.forEach(function (x) {
        var tt = x.title.length > 45 ? x.title.slice(0, 42) + '...' : x.title;
        log('out', pad(tt, 46) + '| ' + (ss.w ? 'https://www.exploit-db.com/exploits/' + x.id : x.path));
      });
      log('out', line);
      if (!r.length) log('out', 'Exploits: No Results');
      results.append(section(r.length + ' result' + (r.length === 1 ? '' : 's'), true));
      if (!r.length) results.append(h('div', { class: 'w-sub' }, 'Exploits: No Results'));
      r.forEach(function (x) {
        results.append(chip(x.title, { clamp: true, sub: 'EDB ' + x.id + ' · ' + x.type + ' · ' + x.platform, onclick: function () { push(ExploitDetail, x); } }));
      });
      curve(s);
      s.after(function () { scrollToEl(s, results.firstChild); }, 60);
    }
    if (preset && preset.run) s.after(run, 450);
    return s;
  }
  function ExploitDetail(x) {
    var s = listScreen();
    var path = '/sdcard/PentWatch/exploitdb/exploits/' + x.path;
    s.list.append(
      h('div', { class: 'w-sub', style: 'margin:0 0 4px' }, 'Exploit'),
      h('div', { class: 'w-section', style: 'font-size:16px;max-width:280px;margin-top:4px' }, x.title),
      kv('EDB-ID', String(x.id), true),
      kv('CVE', x.cve || '—', true),
      kv('Type', x.type),
      kv('Platform', x.platform),
      kv('Published', String(x.date || '—')),
      kv('Path', path, true)
    );
    if (ss.w) s.list.append(kv('URL', 'https://www.exploit-db.com/exploits/' + x.id, true));
    s.list.append(chip('Mirror (-m)', {
      cls: 'primary', icon: 'save', onclick: function () {
        log('cmd', BIN + '/searchsploit -m ' + x.id);
        log('out', '  Exploit: ' + x.title);
        log('out', '     Path: ' + path);
        log('out', 'Copied to: /sdcard/PentWatch/' + x.path.split('/').pop());
        toast('Copied to /sdcard/PentWatch/');
      }
    }));
    return s;
  }

  /* ==========================================================
     HID
     ========================================================== */
  var hid = { host: null, layout: 0, payload: 0 };
  var LAYOUTS = [['us', 'US (QWERTY)'], ['fr', 'FR (AZERTY)'], ['de', 'DE (QWERTZ)']];
  var PAYLOADS = DATA.hid_payloads || [];
  var KEYS = { 'GUI r': '[mod=0x08 key=0x15]', 'GUI l': '[mod=0x08 key=0x0f]', 'ENTER': '[mod=0x00 key=0x28]' };

  function Hid() {
    var s = listScreen();
    var L = s.list, status, pairChip, preview;
    function paint() {
      status.className = 'w-status' + (hid.host ? ' ok' : '');
      status.lastChild.textContent = hid.host ? 'Connected · ' + hid.host.name : 'Not connected';
      pairChip.querySelector('.lbl').firstChild.textContent = hid.host ? 'Disconnect' : 'Pair host';
      var p = PAYLOADS[hid.payload];
      preview.textContent = p ? p.script.join('\n') : '';
    }
    status = h('div', { class: 'w-status' }, h('i'), h('span'));
    pairChip = chip('Pair host', {
      icon: 'bt', onclick: function () {
        if (hid.host) {
          log('info', 'I/BluetoothHidDevice: disconnect(' + hid.host.name + ')');
          hid.host = null; paint(); toast('Disconnected');
        } else push(HidPair);
      }
    });
    var layoutChip = chip(LAYOUTS[hid.layout][1], {
      cls: 'primary', onclick: function () {
        hid.layout = (hid.layout + 1) % LAYOUTS.length;
        layoutChip.querySelector('.lbl').textContent = LAYOUTS[hid.layout][1];
      }
    });
    preview = h('div', { class: 'w-out', style: 'color:#9e9aa8' });
    L.append(h('div', { class: 'w-sub', style: 'margin:0 0 4px' }, 'HID'), title('Bluetooth keyboard'), status, pairChip, section('Keyboard layout'), layoutChip, section('Payload'));
    append(L, radios(PAYLOADS.map(function (p) { return { label: p.name, sub: p.desc }; }), function () { return hid.payload; }, function (i) { hid.payload = i; paint(); }));
    L.append(section('Script'), preview, chip('Run payload', {
      cls: 'center', icon: 'play', onclick: function () {
        if (!hid.host) { toast('Pair a host first'); return; }
        push(HidRun);
      }
    }));
    paint();
    s.onResume = paint;
    return s;
  }
  function HidPair() {
    var s = listScreen();
    s.list.append(title('Pair host'), pulse('bt'), h('div', { class: 'w-sub' }, 'Discoverable as “PentWatch Keyboard”…'));
    log('info', 'I/BluetoothHidDevice: registerApp(sdp="PentWatch Keyboard", subclass=KEYBOARD)');
    s.after(function () {
      s.list.append(section('Nearby', true));
      (DATA.hid_hosts || []).forEach(function (d) {
        var c = chip(d.name, {
          sub: d.mac, icon: 'bt', onclick: function () {
            c.querySelector('small').textContent = 'Pairing…';
            log('info', 'I/BluetoothHidDevice: connect(' + d.mac + ')');
            s.after(function () {
              hid.host = d;
              log('info', 'I/BluetoothHidDevice: onConnectionStateChanged(' + d.name + ', CONNECTED)');
              toast('Connected');
              back();
            }, 1100);
          }
        });
        s.list.append(c);
      });
      curve(s);
    }, 1300);
    return s;
  }
  function HidRun() {
    var s = makeScreen();
    var p = PAYLOADS[hid.payload] || { name: '—', script: [] };
    var rg = ring();
    var cur = h('div', { class: 'w-cmd', style: 'text-align:center;min-height:38px' });
    var cnt = h('div', { class: 'w-sub' });
    var stop = chip('Stop', { cls: 'danger center', onclick: function () { back(); } });
    stop.style.width = '150px';
    s.el.append(h('div', { class: 'w-time' }, fmtTime()), rg,
      h('div', { style: 'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:40px' },
        h('div', { class: 'w-section', style: 'margin:0' }, 'Injecting…'),
        h('div', { class: 'w-sub', style: 'margin:0' }, p.name + ' → ' + (hid.host ? hid.host.name : '')),
        cur, cnt, stop));
    var lines = p.script, i = 0;
    log('info', 'I/HidKeyboard: payload "' + p.name + '" layout=' + LAYOUTS[hid.layout][0] + ' (' + lines.length + ' lines)');
    function next() {
      rg.set(i / lines.length);
      cnt.textContent = i + ' / ' + lines.length;
      if (i >= lines.length) {
        s.el.querySelector('.w-section').textContent = 'Done';
        cur.textContent = '✓ payload complete';
        stop.className = 'w-chip center primary';
        stop.querySelector('.lbl').textContent = 'OK';
        log('info', 'I/HidKeyboard: payload complete');
        return;
      }
      var ln = lines[i++];
      cur.textContent = ln;
      var m;
      if ((m = ln.match(/^DELAY (\d+)/))) {
        log('out', 'D/HidKeyboard: sleep ' + m[1] + 'ms');
        s.after(next, Math.min(+m[1], 900));
      } else if ((m = ln.match(/^STRING (.*)$/))) {
        var str = m[1], j = 0;
        log('out', 'D/HidKeyboard: sendString("' + str + '") → ' + (str.length * 2) + ' reports');
        var tick = function () {
          j++;
          cur.textContent = 'STRING ' + str.slice(0, j) + (j < str.length ? '▌' : '');
          if (j < str.length) s.after(tick, 35); else s.after(next, 150);
        };
        tick();
      } else {
        log('out', 'D/HidKeyboard: sendReport ' + (KEYS[ln] || '[' + ln + ']') + '  (' + ln + ')');
        s.after(next, 320);
      }
    }
    s.after(next, 500);
    return s;
  }

  /* ==========================================================
     NFC
     ========================================================== */
  var TAGS = DATA.nfc_tags || [];
  var nfcIdx = 0, saved = [];
  function Nfc() {
    var s = listScreen();
    var savedChip = chip('Saved tags', { icon: 'save', sub: saved.length + ' saved', onclick: function () { push(NfcSaved); } });
    s.list.append(
      h('div', { class: 'w-sub', style: 'margin:0 0 4px' }, 'NFC'),
      title('RFID / NFC'),
      h('div', { class: 'w-status ok' }, h('i'), 'NFC adapter on'),
      chip('Read tag', { icon: 'nfc', cls: 'primary', onclick: function () { push(NfcRead); } }),
      chip('Write NDEF', { icon: 'edit', onclick: function () { push(NfcWrite); } }),
      chip('Emulate (HCE)', { icon: 'share', onclick: function () { push(NfcEmulate, saved[saved.length - 1]); } }),
      savedChip
    );
    s.onResume = function () { savedChip.querySelector('small').textContent = saved.length + ' saved'; };
    return s;
  }
  function NfcRead() {
    var s = listScreen();
    s.list.style.justifyContent = 'center';
    s.list.style.padding = '40px 0';
    var p = pulse('nfc');
    s.list.append(p, section('Hold a tag near the watch'), h('div', { class: 'w-sub' }, 'Simulation: a tag will be detected'));
    log('info', 'I/NfcService: enableReaderMode(NFC_A|NFC_B|NFC_F|NFC_V)');
    function detect() {
      var tag = TAGS[nfcIdx++ % TAGS.length];
      if (!tag) return;
      log('info', 'I/NfcService: Tag discovered: TAG: Tech [' + tag.tech.map(function (t) { return 'android.nfc.tech.' + t; }).join(', ') + ']');
      log('out', 'D/PentWatch: uid=' + tag.uid + ' atqa=' + tag.atqa + ' sak=' + tag.sak);
      if (navigator.vibrate) try { navigator.vibrate(60); } catch (e) { /* noop */ }
      replace(NfcTag, tag);
    }
    p.addEventListener('click', detect);
    s.after(detect, 2300);
    return s;
  }
  function NfcTag(tag) {
    var s = listScreen();
    s.list.append(
      h('div', { class: 'w-sub', style: 'margin:0 0 4px' }, tag.name),
      title(tag.type),
      kv('UID', tag.uid, true),
      kv('ATQA / SAK', tag.atqa + ' / ' + tag.sak, true),
      kv('Technologies', tag.tech.join(', ')),
      kv('Memory', tag.memory),
      kv('NDEF', tag.ndef && tag.ndef.length ? tag.ndef.join('\n') : 'No NDEF message')
    );
    s.list.append(chip('Save tag', {
      icon: 'save', cls: 'primary', onclick: function () {
        if (saved.indexOf(tag) < 0) saved.push(tag);
        log('cmd', 'echo \'' + JSON.stringify({ uid: tag.uid, type: tag.type }) + '\' > /sdcard/PentWatch/nfc/' + tag.uid.replace(/:/g, '') + '.json');
        toast('Tag saved');
      }
    }));
    if (tag.classic) s.list.append(chip('Dump memory', { icon: 'terminal', onclick: function () { push(NfcDump, tag); } }));
    s.list.append(chip('Emulate', { icon: 'share', onclick: function () { push(NfcEmulate, tag); } }));
    return s;
  }
  function NfcDump(tag) {
    var s = listScreen();
    var rg = ring();
    s.el.appendChild(rg);
    var tbl = h('table', { class: 'w-table' });
    var info = h('div', { class: 'w-sub' }, 'Trying default keys…');
    s.list.append(h('div', { class: 'w-sub', style: 'margin:0 0 4px' }, tag.uid), title('Memory dump'), info, tbl);
    var KEYSET = { 0: 'A0A1A2A3A4A5' };
    var n = 0, ok = 0;
    function row() {
      if (n >= 16) {
        info.textContent = ok + '/16 sectors read';
        rg.style.opacity = 0;
        log('info', 'I/PentWatch: dump saved /sdcard/PentWatch/nfc/' + tag.uid.replace(/:/g, '') + '.mfd');
        curve(s);
        return;
      }
      var unknown = n === 9 || n === 10;
      var key = unknown ? '????????????' : (KEYSET[n] || 'FFFFFFFFFFFF');
      if (!unknown) ok++;
      log('out', 'D/MifareClassic: authenticateSectorWithKeyA(' + n + ', ' + (unknown ? 'FFFFFFFFFFFF' : key) + ') → ' + !unknown);
      tbl.appendChild(h('tr', null, h('td', null, 'S' + two(n)), h('td', { class: unknown ? 'ko' : 'ok' }, 'A ' + key), h('td', { class: unknown ? 'ko' : '' }, unknown ? 'locked' : 'read')));
      n++;
      rg.set(n / 16);
      curve(s);
      s.after(row, 140);
    }
    s.after(row, 400);
    return s;
  }
  function NfcWrite() {
    var s = listScreen();
    var st = { val: 'https://pentwatch.github.io', kind: 0 };
    var area = h('div', { style: 'display:flex;flex-direction:column;gap:6px;align-items:center' });
    s.list.append(
      h('div', { class: 'w-sub', style: 'margin:0 0 4px' }, 'NFC'),
      title('Write NDEF'),
      section('Record type', true)
    );
    append(s.list, radios([{ label: 'URI' }, { label: 'Text' }], function () { return st.kind; }, function (i) { st.kind = i; }));
    s.list.append(section('Content', true), inputRow(st.val, function (v) { st.val = v; }, 'NDEF content'), area);
    var btn = chip('Write', {
      cls: 'center', icon: 'nfc', onclick: function () {
        btn.style.display = 'none';
        area.innerHTML = '';
        area.append(pulse('nfc'), h('div', { class: 'w-sub' }, 'Hold a writable tag…'));
        curve(s);
        scrollToEl(s, area);
        var api = st.kind ? 'NdefRecord.createTextRecord("en", "' + st.val + '")' : 'NdefRecord.createUri("' + st.val + '")';
        s.after(function () {
          var bytes = st.val.length + (st.kind ? 7 : 5);
          log('out', 'D/Ndef: connect() NTAG215 uid=04:5E:91:1A:C2:6B:80');
          log('out', 'D/Ndef: writeNdefMessage(' + api + ') → ' + bytes + ' bytes');
          area.innerHTML = '';
          area.append(h('div', { class: 'w-status ok' }, h('i'), 'Written ' + bytes + ' bytes'));
          btn.style.display = '';
          toast('Tag written');
          curve(s);
        }, 2000);
      }
    });
    area.before(btn);
    return s;
  }
  function NfcEmulate(tag) {
    var s = listScreen();
    s.list.style.justifyContent = 'center';
    s.list.style.padding = '40px 0';
    if (!tag) {
      s.list.append(title('Emulate (HCE)'), h('div', { class: 'w-sub' }, 'No saved tag yet.'), chip('Read a tag', { cls: 'primary center', onclick: function () { replace(NfcRead); } }));
      return s;
    }
    s.list.append(pulse('share'), section('Emulating'), h('div', { class: 'w-cmd', style: 'text-align:center' }, tag.uid), h('div', { class: 'w-sub' }, tag.type));
    var stop = chip('Stop', { cls: 'danger center', onclick: function () { back(); } });
    stop.style.width = '150px';
    s.list.append(stop);
    log('info', 'I/HostApduService: PentWatchHceService bound (AID F0504E5457)');
    log('warn', 'W/PentWatch: UID cloning needs root + NFC controller support; HCE uses a random UID otherwise');
    s.every(function () { log('out', 'D/HostApduService: processCommandApdu(00A4040007F0504E5457) → 9000'); }, 2600);
    s.onDestroy = function () { log('info', 'I/HostApduService: emulation stopped'); };
    return s;
  }
  function NfcSaved() {
    var s = listScreen();
    s.list.append(title('Saved tags'));
    if (!saved.length) s.list.append(h('div', { class: 'w-sub' }, 'Nothing saved yet'), chip('Read tag', { cls: 'primary center', onclick: function () { replace(NfcRead); } }));
    saved.forEach(function (t) { s.list.append(chip(t.type, { sub: t.uid, icon: 'nfc', onclick: function () { push(NfcTag, t); } })); });
    return s;
  }

  /* ==========================================================
     Gestes : glisser pour défiler / glisser à droite = retour
     ========================================================== */
  var scale = 1, drag = null, suppress = false;
  root.addEventListener('pointerdown', function (e) {
    if (e.button !== 0 || e.target.closest('input')) return;
    var t = top();
    drag = { x: e.clientX, y: e.clientY, t: performance.now(), mode: null, id: e.pointerId, type: e.pointerType, st: t && t.scroller ? t.scroller.scrollTop : 0 };
  });
  window.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    var dx = (e.clientX - drag.x) / scale, dy = (e.clientY - drag.y) / scale;
    if (!drag.mode) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2 && dx > 0 && stack.length > 1) {
        drag.mode = 'swipe';
        var b = stack[stack.length - 2];
        b.el.style.display = ''; b.el.classList.add('under');
        top().el.style.transition = 'none';
      } else if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) drag.mode = 'v';
      else return;
    }
    if (drag.mode === 'swipe') {
      var x = Math.max(0, dx);
      top().el.style.transform = 'translateX(' + x + 'px)';
      top().el.style.opacity = String(1 - x / 700);
    } else if (drag.mode === 'v' && drag.type === 'mouse') {
      var sc = top().scroller;
      if (sc) sc.scrollTop = drag.st - dy;
    }
  });
  function endDrag(e) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    var dx = e ? (e.clientX - drag.x) / scale : 0, dy = e ? (e.clientY - drag.y) / scale : 0;
    var v = dx / Math.max(1, performance.now() - drag.t);
    if (drag.mode === 'swipe') {
      var t = top(), b = stack[stack.length - 2];
      b.el.classList.remove('under');
      t.el.style.transition = 'transform .2s, opacity .2s';
      if (dx > 110 || v > 0.6) {
        stack.pop();
        t.el.style.transform = 'translateX(100%)'; t.el.style.opacity = '0';
        setTimeout(function () { destroy(t); }, 210);
        if (b.onResume) b.onResume();
        refresh(b);
        log('ui', 'ui: swipe-to-dismiss');
      } else {
        t.el.style.transform = ''; t.el.style.opacity = '';
        setTimeout(function () { if (top() === t) b.el.style.display = 'none'; t.el.style.transition = ''; }, 210);
      }
    } else if (drag.mode === 'v' && top().isFace && dy < -40) {
      push(Launcher);
    }
    if (drag.mode) { suppress = true; setTimeout(function () { suppress = false; }, 60); }
    drag = null;
  }
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', function (e) {
    if (drag && drag.mode === 'swipe') endDrag(e); else drag = null;
  });
  root.addEventListener('click', function (e) {
    if (suppress) { e.stopPropagation(); e.preventDefault(); suppress = false; }
  }, true);

  /* ---------- couronne & bouton ---------- */
    crown.addEventListener('wheel', function (e) {
    e.preventDefault();
    var sc = top().scroller;
    if (sc) sc.scrollTop += e.deltaY;
  }, { passive: false });
  var crownDrag = null;
  crown.addEventListener('pointerdown', function (e) { crownDrag = { y: e.clientY, moved: false }; crown.setPointerCapture(e.pointerId); });
  crown.addEventListener('pointermove', function (e) {
    if (!crownDrag) return;
    var dy = e.clientY - crownDrag.y;
    if (Math.abs(dy) > 3) crownDrag.moved = true;
    if (crownDrag.moved) {
      var sc = top().scroller;
      if (sc) sc.scrollTop += dy * 4;
      crownDrag.y = e.clientY;
    }
  });
  crown.addEventListener('pointerup', function () {
    var moved = crownDrag && crownDrag.moved;
    crownDrag = null;
    if (moved) return;
    if (top().isFace) { push(Launcher); log('ui', 'ui: top button → launcher'); }
    else goHome();
  });
  sideBtn.addEventListener('click', function () { if (back()) log('ui', 'ui: KEYCODE_BACK'); });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (document.activeElement && root.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') { document.activeElement.blur(); return; }
    var r = root.getBoundingClientRect();
    if (r.bottom > 0 && r.top < window.innerHeight) back();
  });

  /* ---------- mise à l'échelle ---------- */
  var W_BOX = 580, H_BOX = 760;
  function fit() {
    var avail = fitBox.parentElement.clientWidth;
    scale = Math.min(1, avail / W_BOX);
    watchEl.style.transform = 'scale(' + scale + ')';
    fitBox.style.width = (W_BOX * scale) + 'px';
    fitBox.style.height = (H_BOX * scale) + 'px';
  }
  window.addEventListener('resize', fit);
  fit();

  /* ---------- horloge des écrans ---------- */
  setInterval(function () {
    var t = fmtTime();
    root.querySelectorAll('.w-time').forEach(function (el) { el.textContent = t; });
  }, 10000);

  /* ==========================================================
     API publique + scénarios du site
     ========================================================== */
  function openApp(id, preset) {
    var b = builderFor(id);
    if (!b) return;
    resetTo([Face, Menu]);
    var s = push(b, preset);
    log('ui', 'ui: open ' + id);
    var sim = document.getElementById('demo');
    var r = root.getBoundingClientRect();
    if (sim && (r.top < 0 || r.bottom > window.innerHeight)) sim.scrollIntoView({ behavior: 'smooth' });
    return s;
  }
  var SCENARIOS = {
    nmap: function () {
      Object.assign(nm, { target: '192.168.1.0/24', root: true, A: false, sn: false, sV: true, vuln: false, sC: false, sS: false, sU: false, Pn: false, v6: false, T: 4 });
      var s = openApp('nmap');
      s.after(function () { scrollToEl(s, s.startBtn); }, 350);
    },
    vuln: function () {
      Object.assign(nm, { target: '192.168.1.42', root: true, A: false, sn: false, sV: true, vuln: true, sC: false, sS: true, sU: false, Pn: false, v6: false, T: 4 });
      var s = openApp('nmap');
      s.after(function () { scrollToEl(s, s.startBtn); }, 350);
    },
    searchsploit: function () { openApp('searchsploit', { q: 'vsftpd 2.3.4', run: true }); },
    hid: function () { openApp('hid'); },
    nfc: function () { openApp('nfc'); push(NfcRead); }
  };
  document.querySelectorAll('[data-scenario]').forEach(function (b) {
    b.addEventListener('click', function () { var f = SCENARIOS[b.getAttribute('data-scenario')]; if (f) f(); });
  });
  document.querySelectorAll('[data-open]').forEach(function (b) {
    b.addEventListener('click', function () { openApp(b.getAttribute('data-open')); });
  });
  window.PentWatchSim = { open: openApp, back: back, home: goHome, scenario: function (n) { if (SCENARIOS[n]) SCENARIOS[n](); } };

  /* ---------- démarrage ---------- */
  resetTo([Face]);
  log('cmd', 'adb connect ' + DEV_IP + ':5555');
  log('out', 'connected to ' + DEV_IP + ':5555');
  log('cmd', 'adb logcat -s PentWatch NmapRunner HidKeyboard NfcService su');
  log('info', 'I/PentWatch: app ready — Wear OS · ' + DEV_IP);
})();
