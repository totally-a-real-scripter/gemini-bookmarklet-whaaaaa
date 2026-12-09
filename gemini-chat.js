/*
 * Gemini Chat bookmarklet  v2
 * Your API key is NOT stored in this file. The loader bookmarklet passes it in
 * as window.GQ_KEY; this script copies it into private scope and deletes it.
 */
(function () {
  'use strict';
  var W = window, D = document;
  function dropKey() { try { delete W.GQ_KEY; } catch (e) { W.GQ_KEY = undefined; } }
  if (W.__gq && W.__gq.toggle) { dropKey(); W.__gq.toggle(); return; }

  // ---------- key (closure only) ----------
  var KEY = W.GQ_KEY || '';
  dropKey();
  if (!KEY) KEY = (W.prompt('Gemini API key (used for this page only, not saved):') || '').trim();
  if (!KEY) return;

  var API = 'https://generativelanguage.googleapis.com/v1beta/';
  var AUTO = ['gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-3.8-flash'];
  var nativeFetch = W.fetch.bind(W);
  var MAX_SIDE = 2048;              // screenshots are scaled down to this
  var PAGE_TAG = '[Page context]', SEL_TAG = '[Selected text]', IMG_GONE = '[image omitted]';

  // ---------- storage (per site; never holds the key) ----------
  var LS = null;
  try { localStorage.setItem('gq__t', '1'); localStorage.removeItem('gq__t'); LS = localStorage; } catch (e) {}
  function load(k, d) { try { var v = LS && LS.getItem('gq_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function save(k, v) { try { if (LS) LS.setItem('gq_' + k, JSON.stringify(v)); } catch (e) {} }

  var S = load('settings', {});
  S.model = S.model || 'auto';
  S.sys = S.sys || '';
  S.theme = S.theme || 'dark';
  S.remember = S.remember !== false;
  S.page = !!S.page;
  function saveS() { save('settings', S); }

  var H = S.remember ? load('hist', []) : [];
  var avail = [], busy = false, ctrl = null, lastPrompt = '', pendingImgs = [];
  var selText = String(W.getSelection ? W.getSelection() : '').trim();

  // ---------- DOM helpers ----------
  function E(tag, props, kids) {
    var el = D.createElement(tag);
    if (props) for (var k in props) {
      if (k === 'style') el.style.cssText = props[k];
      else if (k in el) el[k] = props[k];
      else el.setAttribute(k, props[k]);
    }
    if (kids) kids.forEach(function (c) { if (c != null) el.appendChild(typeof c === 'string' ? D.createTextNode(c) : c); });
    return el;
  }
  function T(s) { return D.createTextNode(s); }
  function on(el, ev, fn, opt) { el.addEventListener(ev, fn, opt); return el; }

  // ---------- icons (Lucide-style line icons, built with DOM APIs) ----------
  var ICONS = {
    spark: ['M12 3c.4 3.9 1.6 6.4 3.4 7.6C17 11.6 19 12 21 12c-2 0-4 .4-5.6 1.4C13.6 14.6 12.4 17.1 12 21c-.4-3.9-1.6-6.4-3.4-7.6C7 12.4 5 12 3 12c2 0 4-.4 5.6-1.4C10.4 9.4 11.6 6.9 12 3z'],
    sliders: ['M21 4h-7', 'M10 4H3', 'M21 12h-9', 'M8 12H3', 'M21 20h-5', 'M12 20H3', 'M14 2v4', 'M8 10v4', 'M16 18v4'],
    newchat: ['M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7', 'M18.4 2.6a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z'],
    minus: ['M5 12h14'],
    restore: ['M8 3H5a2 2 0 0 0-2 2v3', 'M21 8V5a2 2 0 0 0-2-2h-3', 'M3 16v3a2 2 0 0 0 2 2h3', 'M16 21h3a2 2 0 0 0 2-2v-3'],
    x: ['M18 6 6 18', 'M6 6l12 12'],
    page: ['M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z', 'M14 2v4a2 2 0 0 0 2 2h4', 'M16 13H8', 'M16 17H8', 'M10 9H8'],
    clip: ['M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l8.6-8.6a4 4 0 1 1 5.7 5.7l-8.6 8.6a2 2 0 0 1-2.8-2.8l8.5-8.5'],
    camera: ['M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z', 'C12 13 3'],
    up: ['M5 12l7-7 7 7', 'M12 19V5'],
    stop: ['F7 7h10v10H7z'],
    copy: ['M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z', 'M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2'],
    check: ['M20 6 9 17l-5-5'],
    redo: ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5'],
    chev: ['M6 9l6 6 6-6'],
    quote: ['M17 6H3', 'M21 12H8', 'M21 18H8', 'M3 12v6'],
    alert: ['C12 12 10', 'M12 8v4', 'M12 16h.01'],
    image: ['M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'C9 9 2', 'M21 15l-3.1-3.1a2 2 0 0 0-2.8 0L6 21']
  };
  var NS = 'http://www.w3.org/2000/svg';
  function icon(name, size) {
    var s = D.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size || 16); s.setAttribute('height', size || 16);
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2');
    s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
    ICONS[name].forEach(function (d) {
      var n;
      if (d[0] === 'C') { var a = d.slice(1).trim().split(' '); n = D.createElementNS(NS, 'circle'); n.setAttribute('cx', a[0]); n.setAttribute('cy', a[1]); n.setAttribute('r', a[2]); }
      else { n = D.createElementNS(NS, 'path'); if (d[0] === 'F') { d = 'M' + d.slice(1); n.setAttribute('fill', 'currentColor'); } n.setAttribute('d', d); }
      s.appendChild(n);
    });
    return s;
  }
  function ibtn(name, title, cls) {
    var b = E('button', { className: 'ib' + (cls ? ' ' + cls : ''), title: title, type: 'button' });
    b.setAttribute('aria-label', title);
    b.appendChild(icon(name));
    return b;
  }
  function setIcon(btn, name) { btn.replaceChild(icon(name, btn.firstChild.getAttribute('width')), btn.firstChild); }

  function copy(text, btn) {
    function done() { if (!btn) return; setIcon(btn, 'check'); btn.classList.add('ok'); setTimeout(function () { setIcon(btn, 'copy'); btn.classList.remove('ok'); }, 1300); }
    function fallback() {
      var ta = E('textarea', { value: text, style: 'position:fixed;left:-9999px;opacity:0' });
      D.body.appendChild(ta); ta.select();
      try { D.execCommand('copy'); done(); } catch (e) {}
      ta.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  }

  // ---------- syntax highlighting ----------
  var KW = {};
  ('and as async await break case catch class const continue def default del do elif else elseif end enum export extends ' +
   'false finally fn for from func function goto if impl import in instanceof interface is lambda let local loop match mod ' +
   'mut new nil none None not null or pass pub raise repeat return self Self static struct super switch then this throw ' +
   'true True False try type typeof undefined until use var void when where while with yield')
    .split(' ').forEach(function (k) { KW[k] = 1; });
  var reCache = {};

  function hlRegex(lang) {
    if (reCache[lang]) return reCache[lang];
    var lua = /^(lua|luau|sql|hs|haskell|roblox)$/.test(lang);
    var hash = /^(py|python|sh|bash|shell|zsh|rb|ruby|ya?ml|toml|r|perl|ps1|powershell|dockerfile|makefile|ini|conf|nim|elixir|ex)$/.test(lang);
    var py = /^(py|python)$/.test(lang);
    var com = lua ? ['--\\[\\[[\\s\\S]*?\\]\\]', '--[^\\n]*'] : ['\\/\\*[\\s\\S]*?\\*\\/', '\\/\\/[^\\n]*'];
    if (hash) com.push('#[^\\n]*');
    if (/^(html|xml|svg|vue|md|markdown)$/.test(lang)) com.push('<!--[\\s\\S]*?-->');
    var str = (py ? '"""[\\s\\S]*?"""|\'\'\'[\\s\\S]*?\'\'\'|' : '') +
      '"(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'|`(?:\\\\.|[^`\\\\])*`' + (lua ? '|\\[\\[[\\s\\S]*?\\]\\]' : '');
    var num = '\\b(?:0[xX][\\da-fA-F_]+|\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)\\b';
    return (reCache[lang] = new RegExp('(' + com.join('|') + ')|(' + str + ')|(' + num + ')|([A-Za-z_$][\\w$]*)(?=\\s*\\()|([A-Za-z_$][\\w$]*)', 'g'));
  }

  function highlight(code, lang) {
    var f = D.createDocumentFragment();
    lang = (lang || '').toLowerCase();
    if (/^(text|txt|plain|plaintext|output|console)$/.test(lang) || code.length > 80000) { f.appendChild(T(code)); return f; }
    var re = hlRegex(lang), last = 0, m, cls;
    re.lastIndex = 0;
    while ((m = re.exec(code))) {
      if (m.index > last) f.appendChild(T(code.slice(last, m.index)));
      if (m[1]) cls = 'c'; else if (m[2]) cls = 's'; else if (m[3]) cls = 'n';
      else if (m[4]) cls = KW[m[4]] ? 'k' : 'f';
      else cls = KW[m[5]] ? 'k' : (/^[A-Z][a-z]/.test(m[5]) ? 't' : '');
      f.appendChild(cls ? E('span', { className: cls }, [m[0]]) : T(m[0]));
      last = re.lastIndex;
    }
    if (last < code.length) f.appendChild(T(code.slice(last)));
    return f;
  }

  // ---------- markdown -> DOM (no innerHTML anywhere) ----------
  var IR = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|\*\*(?=\S)([\s\S]+?)\*\*|__(?=\S)([\s\S]+?)__|~~(?=\S)([\s\S]+?)~~|!?\[([^\]]+)\]\((https?:\/\/[^\s)]+)(?:\s+"[^"]*")?\)|<(https?:\/\/[^>\s]+)>|(https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"*_~)\]])|\*(?=[^\s*])([^*\n]+?)\*|(?<![\w\\])_(?=[^\s_])([^_\n]+?)_(?!\w)/g;

  function link(u) { var a = E('a', { href: u, target: '_blank' }); a.rel = 'noopener noreferrer'; return a; }

  function inline(s) {
    var f = D.createDocumentFragment(), last = 0, m, n, re = new RegExp(IR.source, 'g');
    while ((m = re.exec(s))) {
      if (m[0] === '') { re.lastIndex++; continue; }
      if (m.index > last) f.appendChild(T(s.slice(last, m.index)));
      if (m[2] != null) n = E('code', null, [m[2].replace(/^ (.+) $/, '$1')]);
      else if (m[3] != null || m[4] != null) { n = E('b'); n.appendChild(inline(m[3] != null ? m[3] : m[4])); }
      else if (m[5] != null) { n = E('s'); n.appendChild(inline(m[5])); }
      else if (m[6] != null) { n = link(m[7]); n.appendChild(inline(m[6])); }
      else if (m[8] != null || m[9] != null) { n = link(m[8] || m[9]); n.textContent = m[8] || m[9]; }
      else if (m[10] != null || m[11] != null) { n = E('i'); n.appendChild(inline(m[10] != null ? m[10] : m[11])); }
      else n = T(m[0]);
      f.appendChild(n);
      last = re.lastIndex;
    }
    if (last < s.length) f.appendChild(T(s.slice(last)));
    return f;
  }

  var LIST = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
  var FENCE = /^\s*(`{3,}|~{3,})\s*([\w+#.-]*)/;
  var SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
  var HR = /^\s*([-*_])(\s*\1){2,}\s*$/;

  function isTable(lines, i) { return lines[i].indexOf('|') >= 0 && i + 1 < lines.length && SEP.test(lines[i + 1]) && lines[i + 1].indexOf('-') >= 0; }
  function isBlock(lines, i) { var L = lines[i]; return FENCE.test(L) || /^#{1,6}\s/.test(L) || HR.test(L) || /^\s*>/.test(L) || LIST.test(L) || isTable(lines, i); }
  function cells(row) {
    row = row.trim().replace(/^\|/, '').replace(/\|$/, '');
    return row.split(/(?<!\\)\|/).map(function (c) { return c.trim().replace(/\\\|/g, '|'); });
  }

  function codeBlock(code, lang) {
    var btn = ibtn('copy', 'Copy code', 'sm');
    on(btn, 'click', function () { copy(code, btn); });
    var c = E('code'); c.appendChild(highlight(code, lang));
    return E('div', { className: 'cb' }, [E('div', { className: 'cbh' }, [E('span', null, [lang || 'code']), btn]), E('pre', null, [c])]);
  }

  function renderList(items, root) {
    var stack = [];
    items.forEach(function (it) {
      var ordered = /\d/.test(it.mark);
      while (stack.length && it.ind < stack[stack.length - 1].ind) stack.pop();
      var top = stack[stack.length - 1], swap = false;
      if (top && top.ind === it.ind && top.ordered !== ordered) { stack.pop(); top = stack[stack.length - 1]; swap = true; }
      if (!top || it.ind > top.ind || swap) {
        var list = E(ordered ? 'ol' : 'ul');
        if (ordered) list.start = parseInt(it.mark, 10);
        if (top) (top.el.lastChild || top.el).appendChild(list); else root.appendChild(list);
        stack.push({ ind: it.ind, el: list, ordered: ordered });
        top = stack[stack.length - 1];
      }
      var li = E('li'), text = it.text, tm = text.match(/^\[([ xX])\]\s+([\s\S]*)$/);
      if (tm) { li.className = 'task' + (tm[1] === ' ' ? '' : ' done'); li.appendChild(E('span', { className: 'box' }, tm[1] === ' ' ? [] : [icon('check', 11)])); text = tm[2]; }
      text.split('\n').forEach(function (t, k) { if (k) li.appendChild(E('br')); li.appendChild(inline(t)); });
      top.el.appendChild(li);
    });
  }

  function renderMD(src, root) {
    var lines = src.replace(/\r/g, '').split('\n'), i = 0, m;
    while (i < lines.length) {
      var L = lines[i];
      if (/^\s*$/.test(L)) { i++; continue; }
      if ((m = L.match(FENCE))) {
        var ch = m[1][0], len = m[1].length, lang = m[2], code = [];
        var close = new RegExp('^\\s*\\' + ch + '{' + len + ',}\\s*$');
        i++;
        while (i < lines.length && !close.test(lines[i])) { code.push(lines[i]); i++; }
        i++;
        root.appendChild(codeBlock(code.join('\n'), lang));
        continue;
      }
      if ((m = L.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/))) { var h = E('div', { className: 'h h' + m[1].length }); h.appendChild(inline(m[2])); root.appendChild(h); i++; continue; }
      if (HR.test(L)) { root.appendChild(E('hr')); i++; continue; }
      if (isTable(lines, i)) {
        var head = cells(L), al = cells(lines[i + 1]).map(function (c) { return /^:-+:$/.test(c) ? 'center' : /-+:$/.test(c) ? 'right' : 'left'; });
        i += 2;
        var tr = E('tr');
        head.forEach(function (c, k) { var th = E('th'); th.style.textAlign = al[k] || 'left'; th.appendChild(inline(c)); tr.appendChild(th); });
        var tb = E('tbody');
        while (i < lines.length && lines[i].indexOf('|') >= 0 && !/^\s*$/.test(lines[i])) {
          var r = E('tr');
          cells(lines[i]).forEach(function (c, k) { var td = E('td'); td.style.textAlign = al[k] || 'left'; td.appendChild(inline(c)); r.appendChild(td); });
          tb.appendChild(r); i++;
        }
        root.appendChild(E('div', { className: 'tw' }, [E('table', null, [E('thead', null, [tr]), tb])]));
        continue;
      }
      if (/^\s*>/.test(L)) {
        var q = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) { q.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
        var bq = E('blockquote'); renderMD(q.join('\n'), bq); root.appendChild(bq); continue;
      }
      if (LIST.test(L)) {
        var items = [];
        while (i < lines.length) {
          var l2 = lines[i], lm = l2.match(LIST);
          if (lm && !FENCE.test(l2)) { items.push({ ind: lm[1].replace(/\t/g, '    ').length, mark: lm[2], text: lm[3] }); i++; }
          else if (items.length && /^\s+\S/.test(l2) && !FENCE.test(l2)) { items[items.length - 1].text += '\n' + l2.trim(); i++; }
          else if (/^\s*$/.test(l2) && i + 1 < lines.length && LIST.test(lines[i + 1])) i++;
          else break;
        }
        renderList(items, root);
        continue;
      }
      var p = [];
      while (i < lines.length && !/^\s*$/.test(lines[i]) && (!p.length || !isBlock(lines, i))) { p.push(lines[i]); i++; }
      var pe = E('p');
      p.forEach(function (t, k) { if (k) pe.appendChild(E('br')); pe.appendChild(inline(t)); });
      root.appendChild(pe);
    }
  }

  // Incremental renderer: finished blocks are rendered once, only the tail re-renders while streaming.
  function Streamer(el) {
    var stable = E('div', { className: 'dc' }), tail = E('div', { className: 'dc' }), done = 0;
    el.appendChild(stable); el.appendChild(tail);
    return function (text, final) {
      var cut = done;
      if (final) cut = text.length;
      else {
        var re = /^.*$/gm, m, open = false, fch = '';
        while ((m = re.exec(text))) {
          if (m.index >= text.length) break;
          var f = m[0].match(/^\s*(`{3,}|~{3,})/);
          if (f) { if (!open) { open = true; fch = f[1][0]; } else if (f[1][0] === fch && /^\s*(`{3,}|~{3,})\s*$/.test(m[0])) open = false; }
          else if (!open && m[0].trim() === '' && m.index > done) {
            var next = text.charAt(re.lastIndex + 1);
            if (next && !/[ \t\d*+-]/.test(next)) cut = re.lastIndex + 1;   // don't split lists
          }
          if (re.lastIndex === m.index) re.lastIndex++;
        }
      }
      if (cut > done) { renderMD(text.slice(done, cut), stable); done = cut; }
      tail.textContent = '';
      if (done < text.length) renderMD(text.slice(done), tail);
    };
  }

  // ---------- styles ----------
  var CSS = [
    ':host{all:initial}',
    '*{box-sizing:border-box}',
    'button{font:inherit;color:inherit}',
    '.p{position:fixed;z-index:2147483647;display:flex;flex-direction:column;width:440px;height:600px;min-width:320px;min-height:240px;max-width:96vw;max-height:96vh;resize:both;overflow:hidden;color:var(--fg);background:var(--bg);-webkit-backdrop-filter:blur(24px) saturate(1.5);backdrop-filter:blur(24px) saturate(1.5);font:14px/1.55 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased;border:1px solid var(--bd);border-radius:18px;box-shadow:0 1px 0 var(--hi) inset,0 24px 64px -12px rgba(0,0,0,.55),0 8px 24px -8px rgba(0,0,0,.35);text-align:left;animation:pop .22s cubic-bezier(.2,.9,.3,1.2)}',
    '@keyframes pop{from{opacity:0;transform:translateY(10px) scale(.97)}to{opacity:1;transform:none}}',
    '.p.min{height:auto!important;min-height:0;resize:none}',
    '.p.min .bd{display:none}',
    '.dark{--bg:rgba(20,20,24,.9);--bg2:rgba(255,255,255,.05);--bg3:rgba(0,0,0,.32);--fg:#ececf1;--mut:#8e8ea0;--bd:rgba(255,255,255,.09);--hi:rgba(255,255,255,.06);--hov:rgba(255,255,255,.08);--ub:rgba(110,140,255,.16);--ubd:rgba(130,160,255,.22);--er:#ff7b7b;--ac:#8ab4ff}',
    '.light{--bg:rgba(255,255,255,.93);--bg2:rgba(0,0,0,.04);--bg3:rgba(0,0,0,.035);--fg:#1c1c22;--mut:#6e6e80;--bd:rgba(0,0,0,.09);--hi:rgba(255,255,255,.8);--hov:rgba(0,0,0,.06);--ub:rgba(70,110,255,.1);--ubd:rgba(70,110,255,.18);--er:#d93636;--ac:#2b62e3}',
    '.grad{background:linear-gradient(135deg,#4f8cff 0%,#9b6bff 55%,#ff6fae 100%)}',
    // header
    '.hd{display:flex;align-items:center;gap:6px;padding:10px 8px 10px 12px;border-bottom:1px solid var(--bd);cursor:grab;user-select:none;touch-action:none}',
    '.hd:active{cursor:grabbing}',
    '.p.min .hd{border-bottom:0}',
    '.logo{width:26px;height:26px;border-radius:8px;display:grid;place-items:center;color:#fff;flex:none;box-shadow:0 2px 8px -2px rgba(120,100,255,.6)}',
    '.ti{font-weight:650;font-size:14.5px;letter-spacing:-.01em}',
    '.mp{position:relative;display:flex;align-items:center;min-width:0;margin-left:2px}',
    '.mp select{appearance:none;-webkit-appearance:none;font:500 12px/1 system-ui,sans-serif;font-family:inherit;color:var(--mut);background:var(--bg2);border:1px solid var(--bd);border-radius:999px;padding:5px 24px 5px 10px;max-width:170px;min-width:0;text-overflow:ellipsis;cursor:pointer;outline:none;transition:color .15s,border-color .15s}',
    '.mp select:hover,.mp select:focus{color:var(--fg);border-color:var(--ubd)}',
    '.mp select option{background:#202024;color:#ececf1}',
    '.light .mp select option{background:#fff;color:#1c1c22}',
    '.mp svg{position:absolute;right:8px;pointer-events:none;color:var(--mut)}',
    '.sp{flex:1}',
    '.ib{display:inline-grid;place-items:center;width:30px;height:30px;flex:none;background:none;border:0;border-radius:9px;color:var(--mut);cursor:pointer;transition:background .15s,color .15s,transform .1s}',
    '.ib:hover{background:var(--hov);color:var(--fg)}',
    '.ib:active{transform:scale(.92)}',
    '.ib.on{color:var(--ac);background:var(--ub)}',
    '.ib.ok{color:#3ecf8e}',
    '.ib.sm{width:24px;height:24px;border-radius:7px}',
    '.ib.sm svg{width:13px;height:13px}',
    '.ib.x:hover{background:rgba(255,90,90,.15);color:var(--er)}',
    // body
    '.bd{display:flex;flex-direction:column;flex:1;min-height:0}',
    '.set{display:grid;grid-template-rows:0fr;transition:grid-template-rows .22s ease;border-bottom:1px solid transparent}',
    '.set.on{grid-template-rows:1fr;border-bottom-color:var(--bd)}',
    '.set>div{overflow:hidden}',
    '.sin{display:flex;flex-direction:column;gap:10px;padding:12px 14px 14px;font-size:13px}',
    '.lbl{font-size:11.5px;font-weight:600;color:var(--mut);text-transform:uppercase;letter-spacing:.04em}',
    '.sin textarea{width:100%;min-height:64px;resize:vertical;padding:8px 10px;font:inherit;font-size:13px;color:var(--fg);background:var(--bg2);border:1px solid var(--bd);border-radius:10px;outline:none}',
    '.sin textarea:focus{border-color:var(--ubd)}',
    '.sw{display:flex;align-items:center;justify-content:space-between;cursor:pointer;gap:10px}',
    '.sw input{display:none}',
    '.tog{width:34px;height:20px;border-radius:999px;background:var(--hov);position:relative;transition:background .2s;flex:none}',
    '.tog:after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.3);transition:transform .2s}',
    '.sw input:checked+.tog{background:#5b7cff}',
    '.sw input:checked+.tog:after{transform:translateX(14px)}',
    // log
    '.log{flex:1;overflow-y:auto;padding:16px 16px 8px;min-height:0;scroll-behavior:auto;scrollbar-width:thin;scrollbar-color:var(--hov) transparent}',
    '.log::-webkit-scrollbar{width:8px}.log::-webkit-scrollbar-thumb{background:var(--hov);border-radius:8px}',
    '.empty{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;color:var(--mut);font-size:15px;font-weight:500}',
    '.empty .logo{width:44px;height:44px;border-radius:14px}',
    '.m{margin:0 0 18px;animation:up .25s ease both}',
    '@keyframes up{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}',
    '.m.u{display:flex;flex-direction:column;align-items:flex-end;gap:6px}',
    '.m.u .bb{background:var(--ub);border:1px solid var(--ubd);white-space:pre-wrap;max-width:85%;padding:8px 13px;border-radius:16px 16px 5px 16px}',
    '.bb{overflow-wrap:anywhere}',
    '.imgs{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}',
    '.imgs img{max-width:150px;max-height:110px;border-radius:12px;border:1px solid var(--bd);cursor:zoom-in;object-fit:cover;transition:transform .15s}',
    '.imgs img:hover{transform:scale(1.03)}',
    '.tags{display:flex;gap:5px}',
    '.tag{display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--mut);background:var(--bg2);border:1px solid var(--bd);border-radius:999px;padding:1px 8px 1px 6px}',
    '.tag svg{width:11px;height:11px}',
    '.m.a{display:flex;gap:10px}',
    '.m.a>.logo{width:24px;height:24px;border-radius:8px;margin-top:1px}',
    '.m.a>.logo svg{width:13px;height:13px}',
    '.col{flex:1;min-width:0}',
    '.meta{display:flex;gap:2px;margin:4px 0 0 -6px;align-items:center;opacity:0;transition:opacity .15s}',
    '.m.a:hover .meta,.m.a.last .meta{opacity:1}',
    '.meta .mn{font-size:11px;color:var(--mut);margin-left:6px}',
    '.st{font-size:12.5px;color:var(--mut);display:flex;align-items:center;gap:6px}',
    '.note{display:flex;align-items:flex-start;gap:8px;font-size:13px;color:var(--er);background:rgba(255,90,90,.08);border:1px solid rgba(255,90,90,.2);padding:9px 11px;border-radius:12px;margin:0 0 16px;animation:up .2s ease both}',
    '.note svg{flex:none;margin-top:2px}',
    '.note .lk{margin-left:auto;flex:none}',
    '.lk{background:none;border:0;color:var(--ac);cursor:pointer;font-size:12.5px;font-weight:600;padding:0}',
    '.lk:hover{text-decoration:underline}',
    '.think{display:inline-flex;gap:4px;padding:6px 0}',
    '.think i{width:7px;height:7px;border-radius:50%;background:linear-gradient(135deg,#4f8cff,#9b6bff);animation:b 1.1s infinite ease-in-out}',
    '.think i:nth-child(2){animation-delay:.15s}.think i:nth-child(3){animation-delay:.3s}',
    '@keyframes b{0%,80%,100%{opacity:.25;transform:scale(.75)}40%{opacity:1;transform:scale(1)}}',
    // markdown
    '.dc{display:contents}',
    '.md p{margin:0 0 10px}',
    '.md>.dc:last-child>:last-child{margin-bottom:0}',
    '.md .h{font-weight:680;margin:16px 0 6px;line-height:1.3;letter-spacing:-.01em}',
    '.md>.dc:first-child>.h:first-child{margin-top:0}',
    '.h1{font-size:19px}.h2{font-size:17px}.h3{font-size:15.5px}.h4,.h5,.h6{font-size:14px}',
    '.md ul,.md ol{margin:0 0 10px;padding-left:22px}',
    '.md li{margin:3px 0}',
    '.md li::marker{color:var(--mut)}',
    '.md li>ul,.md li>ol{margin:3px 0}',
    '.md li.task{list-style:none;margin-left:-20px;display:flex;gap:7px;align-items:baseline}',
    '.box{display:inline-grid;place-items:center;width:15px;height:15px;border:1.5px solid var(--mut);border-radius:4px;flex:none;position:relative;top:2px}',
    '.done .box{background:#5b7cff;border-color:#5b7cff;color:#fff}',
    '.md blockquote{margin:0 0 10px;padding:2px 12px;border-left:3px solid var(--ubd);color:var(--mut)}',
    '.md hr{border:0;border-top:1px solid var(--bd);margin:14px 0}',
    '.md a{color:var(--ac);text-decoration:none;border-bottom:1px solid currentColor}',
    '.md a:hover{opacity:.8}',
    '.md b{font-weight:650}',
    '.md code{font:12.5px/1.5 "JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:var(--bg2);border:1px solid var(--bd);padding:1px 5px;border-radius:6px}',
    '.cb{margin:0 0 12px;border:1px solid var(--bd);border-radius:12px;overflow:hidden;background:var(--bg3)}',
    '.cbh{display:flex;justify-content:space-between;align-items:center;padding:3px 4px 3px 12px;font:500 11.5px/1 system-ui,sans-serif;font-family:inherit;color:var(--mut);border-bottom:1px solid var(--bd)}',
    '.cb pre{margin:0;padding:12px 14px;overflow-x:auto;scrollbar-width:thin}',
    '.cb code{background:none;border:0;padding:0;white-space:pre;display:block}',
    '.tw{overflow-x:auto;margin:0 0 12px;border:1px solid var(--bd);border-radius:10px}',
    'table{border-collapse:collapse;font-size:13px;width:100%}',
    'th,td{padding:6px 10px;vertical-align:top;border-bottom:1px solid var(--bd)}',
    'tr:last-child td{border-bottom:0}',
    'th{background:var(--bg2);font-weight:620;font-size:12.5px}',
    '.dark .k{color:#c792ea}.dark .s{color:#a5e075}.dark .c{color:#6b7280;font-style:italic}.dark .n{color:#f9a66c}.dark .f{color:#82aaff}.dark .t{color:#ffcb6b}',
    '.light .k{color:#8e24aa}.light .s{color:#2e7d32}.light .c{color:#8a8f98;font-style:italic}.light .n{color:#d84315}.light .f{color:#1565c0}.light .t{color:#b26a00}',
    // composer
    '.ft{padding:8px 12px 12px}',
    '.comp{border:1px solid var(--bd);background:var(--bg2);border-radius:16px;padding:6px;transition:border-color .15s,box-shadow .15s}',
    '.comp:focus-within{border-color:var(--ubd);box-shadow:0 0 0 3px var(--ub)}',
    '.p.drop .comp{border-color:var(--ac);border-style:dashed}',
    '.chips{display:flex;flex-wrap:wrap;gap:6px;padding:2px 2px 6px}',
    '.chips:empty{display:none}',
    '.chip{display:inline-flex;align-items:center;gap:6px;background:var(--bg3);border:1px solid var(--bd);border-radius:10px;padding:3px 3px 3px 8px;font-size:12px;max-width:100%;animation:up .18s ease both}',
    '.chip.im{padding:3px;gap:0;position:relative}',
    '.chip.im img{width:44px;height:44px;object-fit:cover;border-radius:7px;display:block}',
    '.chip.im .ib{position:absolute;top:-6px;right:-6px;width:18px;height:18px;border-radius:50%;background:var(--fg);color:var(--bg);opacity:0;transition:opacity .15s}',
    '.chip.im:hover .ib{opacity:1}',
    '.chip.im .ib svg{width:10px;height:10px}',
    '.chip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:240px;color:var(--mut)}',
    '.chip>svg{color:var(--mut);flex:none}',
    '.comp textarea{display:block;width:100%;resize:none;border:0;outline:none;background:none;color:var(--fg);font:inherit;padding:6px 8px;min-height:34px;max-height:180px;line-height:1.45}',
    '.comp textarea::placeholder{color:var(--mut)}',
    '.bar{display:flex;align-items:center;gap:2px}',
    '.go{display:grid;place-items:center;width:32px;height:32px;border:0;border-radius:10px;color:#fff;cursor:pointer;transition:opacity .15s,transform .1s,filter .15s}',
    '.go:hover{filter:brightness(1.1)}',
    '.go:active{transform:scale(.92)}',
    '.go:disabled{opacity:.35;cursor:default;filter:none;transform:none}',
    '.go.stop{background:var(--fg);color:var(--bg)}',
    // lightbox
    '.lb{position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.75);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);display:grid;place-items:center;cursor:zoom-out;animation:fd .15s ease}',
    '@keyframes fd{from{opacity:0}}',
    '.lb img{max-width:92vw;max-height:92vh;border-radius:12px;box-shadow:0 20px 60px rgba(0,0,0,.5)}',
    '@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}'
  ].join('\n');

  // ---------- build UI (shadow DOM keeps site CSS out) ----------
  var host = E('div', { id: 'gq-host' });
  host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;top:0;left:0;width:0;height:0';
  var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
  root.appendChild(E('style', { textContent: CSS }));

  function logo(size) { var l = E('div', { className: 'logo grad' }); l.appendChild(icon('spark', size || 15)); return l; }

  var modelSel = E('select', { title: 'Model' });
  function fillModels() {
    var cur = S.model;
    modelSel.textContent = '';
    modelSel.appendChild(E('option', { value: 'auto', textContent: 'Auto · lightest first' }));
    var list = avail.length ? avail.slice() : AUTO.slice();
    if (cur !== 'auto' && list.indexOf(cur) < 0) list.unshift(cur);
    list.forEach(function (n) { modelSel.appendChild(E('option', { value: n, textContent: n.replace(/^gemini-/, '') })); });
    modelSel.value = cur;
  }
  fillModels();
  on(modelSel, 'change', function () { S.model = modelSel.value; saveS(); });
  var modelPill = E('div', { className: 'mp' }, [modelSel, icon('chev', 12)]);

  var newBtn = ibtn('newchat', 'New chat'), setBtn = ibtn('sliders', 'Settings');
  var minBtn = ibtn('minus', 'Minimize'), xBtn = ibtn('x', 'Hide (chat is kept)', 'x');
  var header = E('div', { className: 'hd' }, [logo(), E('span', { className: 'ti' }, ['Gemini']), modelPill, E('span', { className: 'sp' }), newBtn, setBtn, minBtn, xBtn]);

  function toggleRow(label, checked, onChange) {
    var cb = E('input', { type: 'checkbox', checked: checked });
    on(cb, 'change', function () { onChange(cb.checked); });
    return E('label', { className: 'sw' }, [E('span', null, [label]), cb, E('span', { className: 'tog' })]);
  }
  var sysIn = E('textarea', { value: S.sys, placeholder: 'e.g. Answer briefly. I write Luau for Roblox.' });
  on(sysIn, 'input', function () { S.sys = sysIn.value; saveS(); });
  var setPanel = E('div', { className: 'set' }, [E('div', null, [E('div', { className: 'sin' }, [
    E('div', { className: 'lbl' }, ['Custom instructions']), sysIn,
    toggleRow('Remember chat on this site', S.remember, function (v) { S.remember = v; saveS(); persist(); }),
    toggleRow('Light theme', S.theme === 'light', function (v) { S.theme = v ? 'light' : 'dark'; panel.classList.remove('dark', 'light'); panel.classList.add(S.theme); saveS(); })
  ])])]);

  var log = E('div', { className: 'log' });
  var input = E('textarea', { rows: 1, placeholder: 'Message Gemini' });
  var chips = E('div', { className: 'chips' });
  var fileIn = E('input', { type: 'file', accept: 'image/*', multiple: true, style: 'display:none' });
  var pageBtn = ibtn('page', 'Include this page', S.page ? 'on' : '');
  var clipBtn = ibtn('clip', 'Attach image');
  var camBtn = ibtn('camera', 'Screenshot this tab');
  var goBtn = E('button', { className: 'go grad', type: 'button', title: 'Send' }, [icon('up', 17)]);
  goBtn.setAttribute('aria-label', 'Send');
  var comp = E('div', { className: 'comp' }, [chips, input, E('div', { className: 'bar' }, [pageBtn, clipBtn, camBtn, E('span', { className: 'sp' }), goBtn])]);
  var body = E('div', { className: 'bd' }, [setPanel, log, E('div', { className: 'ft' }, [comp, fileIn])]);
  var panel = E('div', { className: 'p ' + S.theme }, [header, body]);
  root.appendChild(panel);
  D.documentElement.appendChild(host);

  // ---------- position / size ----------
  var pos = load('pos', null), size = load('size', null);
  function place(x, y) {
    x = Math.min(Math.max(0, x), Math.max(0, W.innerWidth - 120));
    y = Math.min(Math.max(0, y), Math.max(0, W.innerHeight - 48));
    panel.style.left = x + 'px'; panel.style.top = y + 'px'; panel.style.right = 'auto'; panel.style.bottom = 'auto';
  }
  if (size) { panel.style.width = Math.min(size.w, W.innerWidth - 16) + 'px'; panel.style.height = Math.min(size.h, W.innerHeight - 16) + 'px'; }
  if (pos) place(pos.x, pos.y); else { panel.style.right = '20px'; panel.style.bottom = '20px'; }
  if (W.ResizeObserver) {
    var rsT;
    new ResizeObserver(function () {
      if (panel.classList.contains('min')) return;
      clearTimeout(rsT);
      rsT = setTimeout(function () { save('size', { w: panel.offsetWidth, h: panel.offsetHeight }); }, 300);
    }).observe(panel);
  }
  on(header, 'pointerdown', function (e) {
    if (e.button !== 0 || e.target.closest('button,select')) return;
    var r = panel.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    header.setPointerCapture(e.pointerId);
    function mv(ev) { place(ev.clientX - dx, ev.clientY - dy); }
    function up() {
      header.removeEventListener('pointermove', mv); header.removeEventListener('pointerup', up);
      var rr = panel.getBoundingClientRect(); save('pos', { x: rr.left, y: rr.top });
    }
    on(header, 'pointermove', mv); on(header, 'pointerup', up);
  });
  on(header, 'dblclick', function (e) { if (!e.target.closest('button,select')) toggleMin(); });

  // ---------- show / hide ----------
  function toggleMin() {
    var m = panel.classList.toggle('min');
    setIcon(minBtn, m ? 'restore' : 'minus');
    minBtn.title = m ? 'Restore' : 'Minimize';
    if (!m) { input.focus(); scrollDown(true); }
  }
  function show() { host.style.display = ''; if (panel.classList.contains('min')) toggleMin(); input.focus(); }
  function hide() { host.style.display = 'none'; }
  function toggle() {
    var s = String(W.getSelection ? W.getSelection() : '').trim();
    if (s) setSel(s);
    if (!host.isConnected) D.documentElement.appendChild(host);
    if (host.style.display === 'none') show(); else hide();
  }
  W.__gq = { toggle: toggle };

  on(minBtn, 'click', toggleMin);
  on(xBtn, 'click', hide);
  on(setBtn, 'click', function () { setBtn.classList.toggle('on', setPanel.classList.toggle('on')); });
  on(newBtn, 'click', function () {
    if (busy && ctrl) { var c = ctrl; ctrl = null; setBusy(false); c.abort(); }
    H = []; persist(); renderAll(); input.focus();
  });
  on(pageBtn, 'click', function () { S.page = !S.page; pageBtn.classList.toggle('on', S.page); saveS(); });
  on(clipBtn, 'click', function () { fileIn.click(); });
  on(fileIn, 'change', function () { addFiles(fileIn.files); fileIn.value = ''; });
  on(camBtn, 'click', captureTab);

  on(D, 'keydown', function (e) { if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyG') { e.preventDefault(); toggle(); } }, true);
  on(D, 'mouseup', function (e) {
    if (host.style.display === 'none' || e.composedPath().indexOf(host) >= 0) return;
    setTimeout(function () { var s = String(W.getSelection()).trim(); if (s) setSel(s); }, 0);
  }, true);

  // ---------- images: paste, drop, pick, capture (auto-shrunk) ----------
  function blobToDataURL(blob) {
    return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(String(r.result)); }; r.onerror = rej; r.readAsDataURL(blob); });
  }
  function canvasToImg(cv) {
    return new Promise(function (res) {
      function fin(blob) { if (!blob) { var u = cv.toDataURL('image/jpeg', 0.9); return res(mkImg(u)); } blobToDataURL(blob).then(function (u) { res(mkImg(u)); }); }
      if (cv.toBlob) cv.toBlob(function (b) { if (b && b.type === 'image/webp') fin(b); else cv.toBlob(fin, 'image/jpeg', 0.9); }, 'image/webp', 0.9);
      else fin(null);
    });
  }
  function mkImg(url) { var c = url.indexOf(','); return { mime: url.slice(5, url.indexOf(';')), data: url.slice(c + 1), url: url }; }
  function shrink(file) {
    var small = file.size < 1.5 * 1024 * 1024;
    if (/gif|svg/.test(file.type) || !W.createImageBitmap) return blobToDataURL(file).then(mkImg);
    return createImageBitmap(file).then(function (bmp) {
      var sc = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
      if (sc === 1 && small) { bmp.close && bmp.close(); return blobToDataURL(file).then(mkImg); }
      var cv = E('canvas'); cv.width = Math.round(bmp.width * sc); cv.height = Math.round(bmp.height * sc);
      cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
      bmp.close && bmp.close();
      return canvasToImg(cv);
    }).catch(function () { return blobToDataURL(file).then(mkImg); });
  }
  function addFiles(files) {
    Array.prototype.forEach.call(files || [], function (f) {
      if (!/^image\//.test(f.type)) return;
      if (f.size > 25 * 1024 * 1024) { note('That image is too large (25 MB max).'); return; }
      shrink(f).then(function (im) { pendingImgs.push(im); renderChips(); input.focus(); });
    });
  }
  function imagesFrom(dt) {
    var out = [];
    if (!dt) return out;
    if (dt.items) for (var i = 0; i < dt.items.length; i++) if (dt.items[i].kind === 'file' && /^image\//.test(dt.items[i].type)) { var f = dt.items[i].getAsFile(); if (f) out.push(f); }
    if (!out.length && dt.files) for (var j = 0; j < dt.files.length; j++) if (/^image\//.test(dt.files[j].type)) out.push(dt.files[j]);
    return out;
  }
  // paste anywhere inside the panel (screenshots from clipboard)
  on(root, 'paste', function (e) { var f = imagesFrom(e.clipboardData); if (f.length) { e.preventDefault(); addFiles(f); } });
  // paste on the page while the panel is open and nothing editable is focused
  on(D, 'paste', function (e) {
    if (host.style.display === 'none' || e.composedPath().indexOf(host) >= 0) return;
    var a = D.activeElement;
    if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
    var f = imagesFrom(e.clipboardData); if (f.length) { e.preventDefault(); addFiles(f); }
  }, true);
  on(panel, 'dragover', function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') >= 0) { e.preventDefault(); panel.classList.add('drop'); } });
  on(panel, 'dragleave', function (e) { if (!panel.contains(e.relatedTarget)) panel.classList.remove('drop'); });
  on(panel, 'drop', function (e) { panel.classList.remove('drop'); var f = imagesFrom(e.dataTransfer); if (f.length) { e.preventDefault(); addFiles(f); } });

  function captureTab() {
    var md = navigator.mediaDevices;
    if (!md || !md.getDisplayMedia) { note('Screen capture isn’t available on this page. Paste a screenshot instead.'); return; }
    md.getDisplayMedia({ video: { displaySurface: 'browser' }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include' })
      .then(function (stream) {
        var v = E('video'); v.muted = true; v.playsInline = true; v.srcObject = stream;
        function stopAll() { stream.getTracks().forEach(function (t) { t.stop(); }); host.style.visibility = ''; }
        return v.play().then(function () {
          host.style.visibility = 'hidden';
          return new Promise(function (r) { setTimeout(r, 300); });
        }).then(function () {
          var sc = Math.min(1, MAX_SIDE / Math.max(v.videoWidth, v.videoHeight));
          var cv = E('canvas'); cv.width = Math.round(v.videoWidth * sc); cv.height = Math.round(v.videoHeight * sc);
          cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
          stopAll();
          return canvasToImg(cv);
        }).then(function (im) { pendingImgs.push(im); renderChips(); input.focus(); }, function (e) { stopAll(); throw e; });
      })
      .catch(function (e) { host.style.visibility = ''; if (e && e.name !== 'NotAllowedError' && e.name !== 'AbortError') note('Screenshot failed: ' + (e.message || e)); });
  }

  function lightbox(src) {
    var lb = E('div', { className: 'lb' }, [E('img', { src: src })]);
    on(lb, 'click', function () { lb.remove(); });
    root.appendChild(lb);
  }

  // ---------- chips ----------
  function setSel(s) { selText = s.slice(0, 20000); renderChips(); }
  function renderChips() {
    chips.textContent = '';
    if (selText) {
      var x = ibtn('x', 'Remove', 'sm');
      on(x, 'click', function () { selText = ''; renderChips(); });
      chips.appendChild(E('div', { className: 'chip', title: selText.slice(0, 600) }, [icon('quote', 13), E('span', null, [selText.replace(/\s+/g, ' ').slice(0, 70)]), x]));
    }
    pendingImgs.forEach(function (im, idx) {
      var x = ibtn('x', 'Remove', 'sm');
      on(x, 'click', function () { pendingImgs.splice(idx, 1); renderChips(); });
      var img = E('img', { src: im.url, alt: 'Attached image' });
      on(img, 'error', function () { img.replaceWith(icon('image', 22)); });
      on(img, 'click', function () { lightbox(im.url); });
      chips.appendChild(E('div', { className: 'chip im' }, [img, x]));
    });
    updateGo();
  }
  function updateGo() { goBtn.disabled = !busy && !input.value.trim() && !pendingImgs.length; }

  // ---------- messages ----------
  function nearBottom() { return log.scrollHeight - log.scrollTop - log.clientHeight < 80; }
  function scrollDown(force) { if (force || nearBottom()) log.scrollTop = log.scrollHeight; }
  function clearEmpty() { var e = log.querySelector('.empty'); if (e) e.remove(); }

  function note(text, retry) {
    clearEmpty();
    var n = E('div', { className: 'note' }, [icon('alert', 15), E('span', null, [text])]);
    if (retry) { var rb = E('button', { className: 'lk', textContent: 'Retry', type: 'button' }); on(rb, 'click', function () { n.remove(); retry(); }); n.appendChild(rb); }
    log.appendChild(n); scrollDown(true);
    return n;
  }

  function isCtx(t) { return t.indexOf(PAGE_TAG) === 0 || t.indexOf(SEL_TAG) === 0 || t === IMG_GONE; }

  function renderUser(content) {
    clearEmpty();
    var wrap = E('div', { className: 'm u' }), tags = E('div', { className: 'tags' }), imgs = E('div', { className: 'imgs' }), txt = [];
    content.parts.forEach(function (p) {
      if (p.inlineData) {
        var src = 'data:' + p.inlineData.mimeType + ';base64,' + p.inlineData.data, img = E('img', { src: src, alt: 'Image' });
        on(img, 'click', function () { lightbox(src); });
        imgs.appendChild(img);
      } else if (p.text === IMG_GONE) tags.appendChild(E('span', { className: 'tag' }, [icon('image'), 'image']));
      else if (p.text && p.text.indexOf(PAGE_TAG) === 0) tags.appendChild(E('span', { className: 'tag', title: p.text.split('\n')[1] || '' }, [icon('page'), 'page']));
      else if (p.text && p.text.indexOf(SEL_TAG) === 0) tags.appendChild(E('span', { className: 'tag', title: p.text.slice(SEL_TAG.length + 1, 500) }, [icon('quote'), 'selection']));
      else if (p.text) txt.push(p.text);
    });
    if (tags.childNodes.length) wrap.appendChild(tags);
    if (imgs.childNodes.length) wrap.appendChild(imgs);
    if (txt.length) wrap.appendChild(E('div', { className: 'bb' }, [txt.join('\n')]));
    log.appendChild(wrap);
    return wrap;
  }

  function textOf(c) { return c.parts.map(function (p) { return p.text || ''; }).join(''); }

  function modelShell() {
    clearEmpty();
    var bb = E('div', { className: 'bb md' }), col = E('div', { className: 'col' }, [bb]);
    var wrap = E('div', { className: 'm a' }, [logo(13), col]);
    log.appendChild(wrap);
    return { wrap: wrap, col: col, bb: bb };
  }

  function metaBar(text, modelName) {
    var cp = ibtn('copy', 'Copy', 'sm'), rg = ibtn('redo', 'Regenerate', 'sm rg');
    on(cp, 'click', function () { copy(text, cp); });
    on(rg, 'click', regenerate);
    return E('div', { className: 'meta' }, [cp, rg, modelName ? E('span', { className: 'mn' }, [modelName]) : null]);
  }

  function markLast() {
    var all = log.querySelectorAll('.m.a');
    for (var i = 0; i < all.length; i++) {
      var isLast = i === all.length - 1 && H.length && H[H.length - 1].role === 'model';
      all[i].classList.toggle('last', isLast);
      var rg = all[i].querySelector('.rg'); if (rg) rg.style.display = isLast ? '' : 'none';
    }
  }

  function renderAll() {
    log.textContent = '';
    if (!H.length) {
      log.appendChild(E('div', { className: 'empty' }, [logo(22), E('div', null, ['How can I help?'])]));
      return;
    }
    H.forEach(function (c) {
      if (c.role === 'user') renderUser(c);
      else { var s = modelShell(), t = textOf(c); renderMD(t, s.bb); s.col.appendChild(metaBar(t, c._m)); }
    });
    markLast();
    scrollDown(true);
  }

  function persist() {
    if (!S.remember) { save('hist', []); return; }
    var slim = H.map(function (c) {
      return { role: c.role, _m: c._m, parts: c.parts.map(function (p) { return p.inlineData ? { text: IMG_GONE } : { text: p.text }; }) };
    });
    var json = JSON.stringify(slim);
    while (json.length > 1500000 && slim.length > 2) { slim.splice(0, 2); json = JSON.stringify(slim); }
    try { if (LS) LS.setItem('gq_hist', json); } catch (e) {}
  }

  // ---------- API ----------
  function apiFetch(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign({ 'x-goog-api-key': KEY }, opts.headers || {});
    return nativeFetch(API + path, opts);
  }

  function loadModels() {
    apiFetch('models?pageSize=200').then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.models) return;
      avail = j.models.filter(function (m) {
        return (m.supportedGenerationMethods || []).indexOf('generateContent') >= 0 &&
          /gemini|gemma/.test(m.name) && !/(embed|tts|image|audio|live|native|robotics|computer-use|aqa)/.test(m.name);
      }).map(function (m) { return m.name.replace(/^models\//, ''); });
      avail.sort(function (a, b) {
        function rank(n) { return /gemma/.test(n) ? 4 : /lite/.test(n) ? 0 : /flash/.test(n) ? 1 : /pro/.test(n) ? 2 : 3; }
        return rank(a) - rank(b) || (b > a ? 1 : -1);
      });
      fillModels();
    }).catch(function () {});
  }

  function chain() {
    if (S.model !== 'auto') return [S.model];
    var c = AUTO.slice();
    if (avail.length) {
      var f = c.filter(function (x) { return avail.indexOf(x) >= 0; });
      avail.filter(function (x) { return /flash-lite/.test(x) && !/preview|exp/.test(x); })
        .concat(avail.filter(function (x) { return /flash/.test(x) && !/lite|preview|exp/.test(x); }))
        .forEach(function (x) { if (f.indexOf(x) < 0) f.push(x); });
      if (f.length) c = f;
    }
    return c.slice(0, 6);
  }

  function apiContents() {
    return H.map(function (c) { return { role: c.role, parts: c.parts.filter(function (p) { return p.text !== IMG_GONE; }) }; })
      .filter(function (c) { return c.parts.length; });
  }

  function parseSSE(chunk, onText) {
    chunk.split('\n').forEach(function (line) {
      if (line.indexOf('data:') !== 0) return;
      var s = line.slice(5).trim(), j;
      if (!s || s === '[DONE]') return;
      try { j = JSON.parse(s); } catch (e) { return; }
      if (j.error) { var er = new Error(j.error.message || 'Error'); er.status = j.error.code; throw er; }
      var c = j.candidates && j.candidates[0], parts = (c && c.content && c.content.parts) || [];
      parts.forEach(function (p) { if (p.text && !p.thought) onText(p.text); });
      if (c && c.finishReason && /SAFETY|RECITATION|BLOCKLIST|PROHIBITED/.test(c.finishReason)) onText('\n\n*[Response stopped: ' + c.finishReason.toLowerCase() + ']*');
      if (j.promptFeedback && j.promptFeedback.blockReason) onText('*[Blocked: ' + j.promptFeedback.blockReason.toLowerCase() + ']*');
    });
  }

  function stream(model, signal, onText) {
    var body = { contents: apiContents() };
    if (S.sys.trim()) body.systemInstruction = { parts: [{ text: S.sys.trim() }] };
    return apiFetch('models/' + encodeURIComponent(model) + ':streamGenerateContent?alt=sse', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: signal
    }).then(function (r) {
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { var e = new Error((j.error && j.error.message) || ('HTTP ' + r.status)); e.status = r.status; throw e; });
      if (!r.body || !r.body.getReader) return r.text().then(function (t) { parseSSE(t.replace(/\r/g, ''), onText); });
      var rd = r.body.getReader(), dec = new TextDecoder(), buf = '';
      function pump() {
        return rd.read().then(function (x) {
          if (x.done) { if (buf.trim()) parseSSE(buf, onText); return; }
          buf += dec.decode(x.value, { stream: true }).replace(/\r/g, '');
          var i;
          while ((i = buf.indexOf('\n\n')) >= 0) { var chunk = buf.slice(0, i); buf = buf.slice(i + 2); parseSSE(chunk, onText); }
          return pump();
        });
      }
      return pump();
    });
  }

  // ---------- send / receive ----------
  function setBusy(b) {
    busy = b;
    goBtn.replaceChild(icon(b ? 'stop' : 'up', b ? 15 : 17), goBtn.firstChild);
    goBtn.classList.toggle('stop', b);
    goBtn.classList.toggle('grad', !b);
    goBtn.title = b ? 'Stop' : 'Send';
    goBtn.setAttribute('aria-label', goBtn.title);
    updateGo();
  }

  function run() {
    var rgs = log.querySelectorAll('.rg'); for (var k = 0; k < rgs.length; k++) rgs[k].style.display = 'none';
    var old = log.querySelectorAll('.m.a.last'); for (var q = 0; q < old.length; q++) old[q].classList.remove('last');
    setBusy(true);
    var myCtrl = ctrl = new AbortController();
    var models = chain(), mi = 0, tries = 0, text = '', used = models[0];
    var shell = modelShell(), bb = shell.bb;
    var think = E('div', { className: 'think' }, [E('i'), E('i'), E('i')]), status = E('div', { className: 'st' });
    bb.appendChild(think); shell.col.appendChild(status);
    scrollDown(true);

    var draw = null, timer = 0, lastPaint = 0;
    function paint() {
      timer = 0; lastPaint = Date.now();
      var stick = nearBottom();
      if (!draw) { bb.textContent = ''; draw = Streamer(bb); }
      draw(text, false);
      if (stick) log.scrollTop = log.scrollHeight;
    }
    function onText(t) {
      text += t;
      if (status.textContent) status.textContent = '';
      if (!timer) timer = setTimeout(function () { requestAnimationFrame(paint); }, Math.max(0, 50 - (Date.now() - lastPaint)));
    }

    function finish(errMsg) {
      if (timer) { clearTimeout(timer); timer = 0; }
      if (myCtrl !== ctrl) return;
      setBusy(false); ctrl = null;
      status.remove();
      if (text) {
        if (!draw) { bb.textContent = ''; draw = Streamer(bb); }
        draw(text, true);
        H.push({ role: 'model', parts: [{ text: text }], _m: used });
        shell.col.appendChild(metaBar(text, used.replace(/^gemini-/, '') + (errMsg ? ' · stopped' : '')));
        persist(); markLast();
      } else {
        shell.wrap.remove();
        var lastUser = H.pop(); persist();
        if (errMsg !== null) {
          note(errMsg, function () { if (lastUser && !busy) { H.push(lastUser); run(); } });
        } else if (lastUser) {
          var us = log.querySelectorAll('.m.u'); if (us.length) us[us.length - 1].remove();
          if (!input.value) input.value = lastUser.parts.filter(function (p) { return p.text && !isCtx(p.text); }).map(function (p) { return p.text; }).join('\n');
          autoGrow();
          if (!H.length) renderAll();
        }
        markLast();
      }
      scrollDown();
    }

    function attempt() {
      if (myCtrl.signal.aborted) return finish(null);
      text = ''; used = models[mi];
      stream(used, myCtrl.signal, onText).then(function () {
        if (!text) text = '*[Empty response]*';
        finish();
      }).catch(function (e) {
        if (e.name === 'AbortError') return finish(text ? 'stopped' : null);
        var st = e.status, retryable = st === 429 || st === 500 || st === 502 || st === 503 || st === 504;
        if (!text && retryable && tries < 2) {
          tries++; status.textContent = 'Busy, retrying…';
          setTimeout(attempt, 1200 * tries); return;
        }
        if (!text && (retryable || st === 404 || (st === 400 && /model/i.test(e.message))) && mi < models.length - 1) {
          mi++; tries = 0; status.textContent = 'Trying ' + models[mi].replace(/^gemini-/, '') + '…';
          attempt(); return;
        }
        if (!text && /fetch|network|load failed/i.test(e.message)) e.message = 'This site blocks outside requests. Open the chat in another tab.';
        finish(e.message || String(e));
      });
    }
    attempt();
  }

  function regenerate() {
    if (busy || !H.length || H[H.length - 1].role !== 'model') return;
    H.pop();
    var ms = log.querySelectorAll('.m.a'); if (ms.length) ms[ms.length - 1].remove();
    run();
  }

  function send() {
    if (busy) { if (ctrl) ctrl.abort(); return; }
    var q = input.value.trim();
    if (!q && !pendingImgs.length) return;
    var parts = [];
    if (S.page) {
      var txt = (D.body ? D.body.innerText : '').replace(/\n{3,}/g, '\n\n').slice(0, 30000);
      parts.push({ text: PAGE_TAG + '\nTitle: ' + D.title + '\nURL: ' + location.href + '\n\n' + txt });
    }
    if (selText) parts.push({ text: SEL_TAG + '\n' + selText });
    pendingImgs.forEach(function (im) { parts.push({ inlineData: { mimeType: im.mime, data: im.data } }); });
    if (q) parts.push({ text: q });
    var msg = { role: 'user', parts: parts };
    H.push(msg);
    renderUser(msg);
    if (q) lastPrompt = q;
    input.value = ''; autoGrow();
    selText = ''; pendingImgs = []; renderChips();
    scrollDown(true);
    run();
  }

  on(goBtn, 'click', send);
  function autoGrow() { input.style.height = 'auto'; input.style.height = Math.min(180, input.scrollHeight) + 'px'; updateGo(); }
  on(input, 'input', autoGrow);
  on(input, 'keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    else if (e.key === 'Escape') { e.preventDefault(); hide(); }
    else if (e.key === 'ArrowUp' && !input.value && lastPrompt) { e.preventDefault(); input.value = lastPrompt; autoGrow(); }
  });
  // keep the site's keyboard shortcuts from firing while typing in the panel
  ['keydown', 'keyup', 'keypress'].forEach(function (t) { on(panel, t, function (e) { e.stopPropagation(); }); });

  // ---------- start ----------
  renderChips();
  renderAll();
  for (var i = H.length - 1; i >= 0; i--) if (H[i].role === 'user') { lastPrompt = H[i].parts.filter(function (p) { return p.text && !isCtx(p.text); }).map(function (p) { return p.text; }).join('\n'); break; }
  loadModels();
  input.focus();
})();
