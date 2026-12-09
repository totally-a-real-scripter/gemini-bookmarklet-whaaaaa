/*
 * Gemini Chat bookmarklet
 * Your API key is NOT stored in this file. The loader bookmarklet passes it in
 * as window.GQ_KEY; this script copies it into private scope and deletes it.
 */
(function () {
  'use strict';
  var W = window, D = document;
  if (W.__gq && W.__gq.toggle) { try { delete W.GQ_KEY; } catch (e) { W.GQ_KEY = undefined; } W.__gq.toggle(); return; }

  // ---------- key handling (kept in closure only) ----------
  var KEY = W.GQ_KEY || '';
  try { delete W.GQ_KEY; } catch (e) { W.GQ_KEY = undefined; }
  if (!KEY) KEY = (W.prompt('Gemini API key (used for this page only, not saved):') || '').trim();
  if (!KEY) return;

  var API = 'https://generativelanguage.googleapis.com/v1beta/';
  var AUTO = ['gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-3.8-flash'];
  var nativeFetch = W.fetch.bind(W);

  // ---------- storage (per site, never holds the key) ----------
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

  var H = S.remember ? load('hist', []) : [];   // Gemini "contents" array
  var avail = [];                                // models from the API
  var busy = false, ctrl = null, lastPrompt = '';
  var pendingImgs = [];                          // {mime,data,url}
  var selText = String(W.getSelection ? W.getSelection() : '').trim();

  // ---------- tiny DOM helpers ----------
  function E(tag, props, kids) {
    var el = D.createElement(tag);
    if (props) for (var k in props) {
      if (k === 'style') el.style.cssText = props[k];
      else if (k === 'on') for (var ev in props.on) el.addEventListener(ev, props.on[ev]);
      else if (k in el) el[k] = props[k];
      else el.setAttribute(k, props[k]);
    }
    (kids || []).forEach(function (c) { if (c != null) el.appendChild(typeof c === 'string' ? D.createTextNode(c) : c); });
    return el;
  }
  function T(s) { return D.createTextNode(s); }
  function copy(text, btn) {
    function done() { if (btn) { var o = btn.textContent; btn.textContent = 'Copied'; setTimeout(function () { btn.textContent = o; }, 1200); } }
    function fallback() {
      var ta = E('textarea', { value: text, style: 'position:fixed;left:-9999px' });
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
   'true True False try type typeof undefined until use var void when where while with yield continue export')
    .split(' ').forEach(function (k) { KW[k] = 1; });

  function highlight(code, lang) {
    var f = D.createDocumentFragment();
    lang = (lang || '').toLowerCase();
    if (/^(text|txt|plain|plaintext|output|console)$/.test(lang) || code.length > 80000) { f.appendChild(T(code)); return f; }
    var lua = /^(lua|luau|sql|hs|haskell|roblox)$/.test(lang);
    var hash = /^(py|python|sh|bash|shell|zsh|rb|ruby|ya?ml|toml|r|perl|ps1|powershell|dockerfile|makefile|ini|conf|nim|elixir|ex)$/.test(lang);
    var py = /^(py|python)$/.test(lang);
    var com = [];
    if (lua) com.push('--\\[\\[[\\s\\S]*?\\]\\]', '--[^\\n]*');
    else com.push('\\/\\*[\\s\\S]*?\\*\\/', '\\/\\/[^\\n]*');
    if (hash) com.push('#[^\\n]*');
    if (/^(html|xml|svg|vue|md|markdown)$/.test(lang)) com.push('<!--[\\s\\S]*?-->');
    var str = (py ? '"""[\\s\\S]*?"""|\'\'\'[\\s\\S]*?\'\'\'|' : '') +
      '"(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'|`(?:\\\\.|[^`\\\\])*`' +
      (lua ? '|\\[\\[[\\s\\S]*?\\]\\]' : '');
    var num = '\\b(?:0[xX][\\da-fA-F_]+|\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)\\b';
    var re = new RegExp('(' + com.join('|') + ')|(' + str + ')|(' + num + ')|([A-Za-z_$][\\w$]*)(?=\\s*\\()|([A-Za-z_$][\\w$]*)', 'g');
    var last = 0, m, cls;
    while ((m = re.exec(code))) {
      if (m.index > last) f.appendChild(T(code.slice(last, m.index)));
      if (m[1]) cls = 'c';
      else if (m[2]) cls = 's';
      else if (m[3]) cls = 'n';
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
    var f = D.createDocumentFragment(), last = 0, m, n;
    var re = new RegExp(IR.source, 'g');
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

  function isTable(lines, i) { return lines[i].indexOf('|') >= 0 && i + 1 < lines.length && SEP.test(lines[i + 1]) && lines[i + 1].indexOf('-') >= 0; }
  function isBlock(lines, i) {
    var L = lines[i];
    return FENCE.test(L) || /^#{1,6}\s/.test(L) || /^\s*([-*_])(\s*\1){2,}\s*$/.test(L) || /^\s*>/.test(L) || LIST.test(L) || isTable(lines, i);
  }
  function cells(row) {
    row = row.trim().replace(/^\|/, '').replace(/\|$/, '');
    return row.split(/(?<!\\)\|/).map(function (c) { return c.trim().replace(/\\\|/g, '|'); });
  }

  function codeBlock(code, lang) {
    var btn = E('button', { className: 'lk', textContent: 'Copy' });
    btn.addEventListener('click', function () { copy(code, btn); });
    var c = E('code'); c.appendChild(highlight(code, lang));
    return E('div', { className: 'cb' }, [
      E('div', { className: 'cbh' }, [E('span', null, [lang || 'code']), btn]),
      E('pre', null, [c])
    ]);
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
      if (tm) { li.className = 'task'; li.appendChild(T(tm[1] === ' ' ? '☐ ' : '☑ ')); text = tm[2]; }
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
      if ((m = L.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/))) {
        var h = E('div', { className: 'h h' + m[1].length }); h.appendChild(inline(m[2])); root.appendChild(h); i++; continue;
      }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(L)) { root.appendChild(E('hr')); i++; continue; }

      if (isTable(lines, i)) {
        var head = cells(L), al = cells(lines[i + 1]).map(function (c) {
          return /^:-+:$/.test(c) ? 'center' : /-+:$/.test(c) ? 'right' : 'left';
        });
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

  // ---------- styles ----------
  var CSS = [
    ':host{all:initial}',
    '*{box-sizing:border-box}',
    '.p{position:fixed;z-index:2147483647;display:flex;flex-direction:column;width:430px;height:580px;min-width:300px;min-height:220px;max-width:96vw;max-height:96vh;resize:both;overflow:hidden;background:var(--bg);color:var(--fg);font:14px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;border:1px solid var(--bd);border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.45);text-align:left}',
    '.p.min{height:auto!important;min-height:0;resize:none}',
    '.p.min .bd{display:none}',
    '.dark{--bg:#1b1b1f;--bg2:#26262c;--bg3:#121215;--fg:#e8e8ea;--mut:#9a9aa3;--bd:#34343c;--ac:#7ab7ff;--ub:#2c3a55;--er:#ff7676}',
    '.light{--bg:#ffffff;--bg2:#f1f2f4;--bg3:#f7f8fa;--fg:#1d1d1f;--mut:#6b6b73;--bd:#dcdce0;--ac:#0b62d6;--ub:#e2ecff;--er:#c62828}',
    '.hd{display:flex;align-items:center;gap:2px;padding:5px 5px 5px 12px;background:var(--bg2);border-bottom:1px solid var(--bd);cursor:move;user-select:none;touch-action:none}',
    '.p.min .hd{border-bottom:0}',
    '.ti{font-weight:650;margin-right:6px}',
    'select,input[type=text],textarea{font:inherit;color:var(--fg);background:var(--bg);border:1px solid var(--bd);border-radius:6px}',
    '.hd select{flex:1;min-width:0;max-width:180px;font-size:12px;padding:2px 4px;cursor:pointer}',
    '.sp{flex:1}',
    '.ib{background:none;border:0;color:var(--mut);cursor:pointer;font:15px/1 system-ui,sans-serif;padding:5px 7px;border-radius:6px}',
    '.ib:hover{background:var(--bd);color:var(--fg)}',
    '.ib.on{color:var(--ac)}',
    '.bd{display:flex;flex-direction:column;flex:1;min-height:0}',
    '.set{display:none;flex-direction:column;gap:8px;padding:10px 12px;border-bottom:1px solid var(--bd);background:var(--bg2);font-size:13px}',
    '.set.on{display:flex}',
    '.set textarea{width:100%;min-height:60px;resize:vertical;padding:6px}',
    '.set label{display:flex;align-items:center;gap:6px;cursor:pointer}',
    '.set .r{display:flex;gap:14px;flex-wrap:wrap}',
    '.log{flex:1;overflow-y:auto;padding:12px;min-height:0}',
    '.m{margin:0 0 12px}',
    '.m.u{display:flex;flex-direction:column;align-items:flex-end}',
    '.m.u .bb{background:var(--ub);white-space:pre-wrap;max-width:88%;padding:7px 11px;border-radius:12px 12px 4px 12px}',
    '.bb{overflow-wrap:anywhere}',
    '.m.u .imgs{display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;margin-bottom:4px}',
    '.m.u .imgs img{max-width:120px;max-height:90px;border-radius:8px;border:1px solid var(--bd)}',
    '.tags{display:flex;gap:4px;margin-bottom:3px}',
    '.tag{font-size:11px;color:var(--mut);border:1px solid var(--bd);border-radius:999px;padding:0 7px}',
    '.meta{font-size:11px;color:var(--mut);display:flex;gap:10px;margin-top:4px;align-items:center;flex-wrap:wrap}',
    '.lk{background:none;border:0;color:var(--mut);cursor:pointer;font:11px system-ui,sans-serif;padding:0}',
    '.lk:hover{color:var(--fg);text-decoration:underline}',
    '.st{font-size:12px;color:var(--mut);font-style:italic}',
    '.err{color:var(--er)}',
    '.dots span{display:inline-block;width:6px;height:6px;margin-right:3px;border-radius:50%;background:var(--mut);animation:b 1.2s infinite ease-in-out}',
    '.dots span:nth-child(2){animation-delay:.15s}.dots span:nth-child(3){animation-delay:.3s}',
    '@keyframes b{0%,80%,100%{opacity:.25;transform:scale(.8)}40%{opacity:1;transform:scale(1)}}',
    '.md p{margin:0 0 8px}',
    '.md>*:last-child{margin-bottom:0}',
    '.md .h{font-weight:700;margin:12px 0 4px;line-height:1.3}',
    '.md>.h:first-child{margin-top:0}',
    '.h1{font-size:18px}.h2{font-size:16.5px}.h3{font-size:15.5px}.h4,.h5,.h6{font-size:14px}',
    '.md ul,.md ol{margin:0 0 8px;padding-left:22px}',
    '.md li{margin:2px 0}',
    '.md li>ul,.md li>ol{margin:2px 0}',
    '.md li.task{list-style:none;margin-left:-16px}',
    '.md blockquote{margin:0 0 8px;padding:2px 10px;border-left:3px solid var(--bd);color:var(--mut)}',
    '.md hr{border:0;border-top:1px solid var(--bd);margin:10px 0}',
    '.md a{color:var(--ac);text-decoration:underline}',
    '.md b{font-weight:700}',
    '.md code{font:12.5px/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:var(--bg2);padding:1px 5px;border-radius:4px}',
    '.cb{margin:0 0 8px;border:1px solid var(--bd);border-radius:8px;overflow:hidden;background:var(--bg3)}',
    '.cbh{display:flex;justify-content:space-between;align-items:center;padding:3px 10px;font-size:11px;color:var(--mut);background:var(--bg2);border-bottom:1px solid var(--bd)}',
    '.cb pre{margin:0;padding:10px 12px;overflow-x:auto}',
    '.cb code{background:none;padding:0;white-space:pre;display:block}',
    '.tw{overflow-x:auto;margin:0 0 8px}',
    'table{border-collapse:collapse;font-size:13px}',
    'th,td{border:1px solid var(--bd);padding:4px 8px;vertical-align:top}',
    'th{background:var(--bg2);font-weight:650}',
    '.dark .k{color:#c792ea}.dark .s{color:#c3e88d}.dark .c{color:#7f8792;font-style:italic}.dark .n{color:#f78c6c}.dark .f{color:#82aaff}.dark .t{color:#ffcb6b}',
    '.light .k{color:#8e24aa}.light .s{color:#2e7d32}.light .c{color:#8a8f98;font-style:italic}.light .n{color:#d84315}.light .f{color:#1565c0}.light .t{color:#b26a00}',
    '.ft{border-top:1px solid var(--bd);padding:8px;display:flex;flex-direction:column;gap:6px}',
    '.chips{display:flex;flex-wrap:wrap;gap:6px}',
    '.chips:empty{display:none}',
    '.chip{display:inline-flex;align-items:center;gap:5px;background:var(--bg2);border:1px solid var(--bd);border-radius:999px;padding:2px 4px 2px 8px;font-size:12px;max-width:100%}',
    '.chip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:220px}',
    '.chip img{width:22px;height:22px;object-fit:cover;border-radius:4px;margin-left:-4px}',
    '.chip button{background:none;border:0;color:var(--mut);cursor:pointer;font-size:13px;padding:0 3px}',
    '.row{display:flex;gap:4px;align-items:flex-end}',
    '.row textarea{flex:1;resize:none;padding:7px 9px;min-height:36px;max-height:160px;line-height:1.4;outline:none}',
    '.row textarea:focus{border-color:var(--ac)}',
    '.go{background:var(--ac);color:#fff;border:0;border-radius:8px;cursor:pointer;font:600 13px system-ui,sans-serif;padding:0 12px;height:36px}',
    '.go.stop{background:var(--er)}',
    '.go:disabled{opacity:.5;cursor:default}',
    '.drop{outline:2px dashed var(--ac);outline-offset:-6px}'
  ].join('\n');

  // ---------- build UI (shadow DOM keeps site CSS out) ----------
  var host = E('div', { id: 'gq-host' });
  host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;top:0;left:0;width:0;height:0';
  var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
  var style = E('style'); style.textContent = CSS; root.appendChild(style);

  var modelSel = E('select', { title: 'Model' });
  function fillModels() {
    var cur = S.model;
    modelSel.textContent = '';
    modelSel.appendChild(E('option', { value: 'auto', textContent: 'Auto (lightest first)' }));
    var list = avail.length ? avail.slice() : AUTO.slice();
    if (cur !== 'auto' && list.indexOf(cur) < 0) list.unshift(cur);
    list.forEach(function (n) { modelSel.appendChild(E('option', { value: n, textContent: n })); });
    modelSel.value = cur;
  }
  fillModels();
  modelSel.addEventListener('change', function () { S.model = modelSel.value; saveS(); });

  var log = E('div', { className: 'log' });
  var input = E('textarea', { rows: 1, placeholder: 'Ask anything' });
  var goBtn = E('button', { className: 'go', textContent: 'Send' });
  var chips = E('div', { className: 'chips' });
  var fileIn = E('input', { type: 'file', accept: 'image/*', multiple: true, style: 'display:none' });

  var pageBtn = E('button', { className: 'ib' + (S.page ? ' on' : ''), title: 'Include this page\'s text', textContent: '📄' });
  var imgBtn = E('button', { className: 'ib', title: 'Attach image', textContent: '📎' });

  var sysIn = E('textarea', { value: S.sys, placeholder: 'System instructions (optional)' });
  var remIn = E('input', { type: 'checkbox', checked: S.remember });
  var themeIn = E('input', { type: 'checkbox', checked: S.theme === 'light' });
  var setPanel = E('div', { className: 'set' }, [
    E('div', null, ['System instructions']), sysIn,
    E('div', { className: 'r' }, [
      E('label', null, [remIn, 'Remember chat on this site']),
      E('label', null, [themeIn, 'Light theme'])
    ])
  ]);
  sysIn.addEventListener('input', function () { S.sys = sysIn.value; saveS(); });
  remIn.addEventListener('change', function () { S.remember = remIn.checked; saveS(); persist(); });
  themeIn.addEventListener('change', function () { S.theme = themeIn.checked ? 'light' : 'dark'; panel.className = 'p ' + S.theme + (panel.classList.contains('min') ? ' min' : ''); saveS(); });

  var setBtn = E('button', { className: 'ib', title: 'Settings', textContent: '⚙' });
  var newBtn = E('button', { className: 'ib', title: 'New chat', textContent: '✎' });
  var minBtn = E('button', { className: 'ib', title: 'Minimize', textContent: '–' });
  var xBtn = E('button', { className: 'ib', title: 'Hide (chat is kept)', textContent: '×' });

  var header = E('div', { className: 'hd' }, [E('span', { className: 'ti' }, ['Gemini']), modelSel, E('span', { className: 'sp' }), setBtn, newBtn, minBtn, xBtn]);
  var body = E('div', { className: 'bd' }, [
    setPanel, log,
    E('div', { className: 'ft' }, [chips, E('div', { className: 'row' }, [pageBtn, imgBtn, input, goBtn]), fileIn])
  ]);
  var panel = E('div', { className: 'p ' + S.theme }, [header, body]);
  root.appendChild(panel);
  D.documentElement.appendChild(host);

  // position + size
  var pos = load('pos', null), size = load('size', null);
  function clampPos() {
    var r = panel.getBoundingClientRect();
    var x = Math.min(Math.max(0, r.left), Math.max(0, W.innerWidth - 80));
    var y = Math.min(Math.max(0, r.top), Math.max(0, W.innerHeight - 40));
    panel.style.left = x + 'px'; panel.style.top = y + 'px'; panel.style.right = 'auto'; panel.style.bottom = 'auto';
  }
  if (size) { panel.style.width = size.w + 'px'; panel.style.height = size.h + 'px'; }
  if (pos) { panel.style.left = pos.x + 'px'; panel.style.top = pos.y + 'px'; clampPos(); }
  else { panel.style.right = '16px'; panel.style.bottom = '16px'; }

  if (W.ResizeObserver) {
    var rsT;
    new ResizeObserver(function () {
      if (panel.classList.contains('min')) return;
      clearTimeout(rsT);
      rsT = setTimeout(function () { save('size', { w: panel.offsetWidth, h: panel.offsetHeight }); }, 300);
    }).observe(panel);
  }

  // dragging
  header.addEventListener('pointerdown', function (e) {
    if (e.button !== 0 || e.target.closest('button,select')) return;
    var r = panel.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    header.setPointerCapture(e.pointerId);
    function mv(ev) {
      var x = Math.min(Math.max(0, ev.clientX - dx), W.innerWidth - 80);
      var y = Math.min(Math.max(0, ev.clientY - dy), W.innerHeight - 40);
      panel.style.left = x + 'px'; panel.style.top = y + 'px'; panel.style.right = 'auto'; panel.style.bottom = 'auto';
    }
    function up() {
      header.removeEventListener('pointermove', mv); header.removeEventListener('pointerup', up);
      var rr = panel.getBoundingClientRect(); save('pos', { x: rr.left, y: rr.top });
    }
    header.addEventListener('pointermove', mv); header.addEventListener('pointerup', up);
  });
  header.addEventListener('dblclick', function (e) { if (!e.target.closest('button,select')) toggleMin(); });

  // ---------- show / hide ----------
  function toggleMin() {
    var m = panel.classList.toggle('min');
    minBtn.textContent = m ? '□' : '–';
    minBtn.title = m ? 'Restore' : 'Minimize';
    if (!m) { input.focus(); scrollDown(true); }
  }
  function show() { host.style.display = ''; if (panel.classList.contains('min')) toggleMin(); input.focus(); }
  function hide() { host.style.display = 'none'; }
  function toggle() {
    var s = String(W.getSelection ? W.getSelection() : '').trim();
    if (s) setSel(s);
    if (host.style.display === 'none' || !host.isConnected) { if (!host.isConnected) D.documentElement.appendChild(host); show(); }
    else hide();
  }
  W.__gq = { toggle: toggle };

  minBtn.addEventListener('click', toggleMin);
  xBtn.addEventListener('click', hide);
  setBtn.addEventListener('click', function () { setBtn.classList.toggle('on', setPanel.classList.toggle('on')); });
  newBtn.addEventListener('click', function () {
    if (busy && ctrl) { var c = ctrl; ctrl = null; setBusy(false); c.abort(); }
    H = []; persist(); log.textContent = ''; input.focus();
  });
  pageBtn.addEventListener('click', function () { S.page = !S.page; pageBtn.classList.toggle('on', S.page); saveS(); });
  imgBtn.addEventListener('click', function () { fileIn.click(); });
  fileIn.addEventListener('change', function () { addFiles(fileIn.files); fileIn.value = ''; });

  D.addEventListener('keydown', function (e) {
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyG') { e.preventDefault(); toggle(); }
  }, true);
  D.addEventListener('mouseup', function (e) {
    if (host.style.display === 'none' || e.composedPath().indexOf(host) >= 0) return;
    setTimeout(function () { var s = String(W.getSelection()).trim(); if (s) setSel(s); }, 0);
  }, true);

  // ---------- attachments ----------
  function setSel(s) { selText = s.slice(0, 20000); renderChips(); }
  function renderChips() {
    chips.textContent = '';
    if (selText) {
      var x = E('button', { textContent: '×', title: 'Remove' });
      x.addEventListener('click', function () { selText = ''; renderChips(); });
      chips.appendChild(E('div', { className: 'chip', title: selText.slice(0, 500) }, [E('span', null, ['“' + selText.replace(/\s+/g, ' ').slice(0, 60) + '”']), x]));
    }
    pendingImgs.forEach(function (im, idx) {
      var x = E('button', { textContent: '×', title: 'Remove' });
      x.addEventListener('click', function () { pendingImgs.splice(idx, 1); renderChips(); });
      chips.appendChild(E('div', { className: 'chip' }, [E('img', { src: im.url }), E('span', null, ['image']), x]));
    });
  }
  function addFiles(files) {
    Array.prototype.forEach.call(files || [], function (f) {
      if (!/^image\//.test(f.type)) return;
      if (f.size > 15 * 1024 * 1024) { sysNote('Image too large (max 15 MB).', true); return; }
      var rd = new FileReader();
      rd.onload = function () {
        var url = String(rd.result), comma = url.indexOf(',');
        pendingImgs.push({ mime: f.type, data: url.slice(comma + 1), url: url });
        renderChips();
      };
      rd.readAsDataURL(f);
    });
  }
  input.addEventListener('paste', function (e) {
    var items = (e.clipboardData && e.clipboardData.items) || [], files = [];
    for (var i = 0; i < items.length; i++) if (items[i].kind === 'file') { var f = items[i].getAsFile(); if (f) files.push(f); }
    if (files.length) { e.preventDefault(); addFiles(files); }
  });
  panel.addEventListener('dragover', function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') >= 0) { e.preventDefault(); panel.classList.add('drop'); } });
  panel.addEventListener('dragleave', function (e) { if (e.target === panel || !panel.contains(e.relatedTarget)) panel.classList.remove('drop'); });
  panel.addEventListener('drop', function (e) { panel.classList.remove('drop'); if (e.dataTransfer && e.dataTransfer.files.length) { e.preventDefault(); addFiles(e.dataTransfer.files); } });

  // ---------- rendering messages ----------
  var PAGE_TAG = '[Page context]', SEL_TAG = '[Selected text]';

  function nearBottom() { return log.scrollHeight - log.scrollTop - log.clientHeight < 60; }
  function scrollDown(force) { if (force || nearBottom()) log.scrollTop = log.scrollHeight; }

  function sysNote(text, isErr) {
    var n = E('div', { className: 'm st' + (isErr ? ' err' : '') }, [text]);
    log.appendChild(n); scrollDown(true); return n;
  }

  function renderUser(content) {
    var wrap = E('div', { className: 'm u' }), tags = E('div', { className: 'tags' }), imgs = E('div', { className: 'imgs' }), txt = [];
    content.parts.forEach(function (p) {
      if (p.inlineData) imgs.appendChild(E('img', { src: 'data:' + p.inlineData.mimeType + ';base64,' + p.inlineData.data }));
      else if (p.text === '[image omitted]') tags.appendChild(E('span', { className: 'tag' }, ['image']));
      else if (p.text && p.text.indexOf(PAGE_TAG) === 0) tags.appendChild(E('span', { className: 'tag', title: p.text.split('\n')[1] || '' }, ['page']));
      else if (p.text && p.text.indexOf(SEL_TAG) === 0) tags.appendChild(E('span', { className: 'tag', title: p.text.slice(SEL_TAG.length, 400) }, ['selection']));
      else if (p.text) txt.push(p.text);
    });
    if (tags.childNodes.length) wrap.appendChild(tags);
    if (imgs.childNodes.length) wrap.appendChild(imgs);
    if (txt.length) wrap.appendChild(E('div', { className: 'bb' }, [txt.join('\n')]));
    log.appendChild(wrap);
    return wrap;
  }

  function textOf(content) { return content.parts.map(function (p) { return p.text || ''; }).join(''); }

  function renderModel(text, modelName, isLast) {
    var wrap = E('div', { className: 'm a' }), bb = E('div', { className: 'bb md' });
    renderMD(text, bb);
    wrap.appendChild(bb);
    wrap.appendChild(metaBar(text, modelName, isLast));
    log.appendChild(wrap);
    return wrap;
  }

  function metaBar(text, modelName, isLast) {
    var meta = E('div', { className: 'meta' });
    var cp = E('button', { className: 'lk', textContent: 'Copy' });
    cp.addEventListener('click', function () { copy(text, cp); });
    meta.appendChild(cp);
    if (isLast) {
      var rg = E('button', { className: 'lk rg', textContent: 'Regenerate' });
      rg.addEventListener('click', regenerate);
      meta.appendChild(rg);
    }
    if (modelName) meta.appendChild(E('span', null, [modelName]));
    return meta;
  }

  function clearRegen() { var r = log.querySelectorAll('.rg'); for (var i = 0; i < r.length; i++) r[i].remove(); }

  function renderAll() {
    log.textContent = '';
    H.forEach(function (c, i) {
      if (c.role === 'user') renderUser(c);
      else renderModel(textOf(c), c._m || '', i === H.length - 1);
    });
    scrollDown(true);
  }

  function persist() {
    if (!S.remember) { save('hist', []); return; }
    var slim = H.map(function (c) {
      return { role: c.role, _m: c._m, parts: c.parts.map(function (p) { return p.inlineData ? { text: '[image omitted]' } : { text: p.text }; }) };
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
        function rank(n) { return /lite/.test(n) ? 0 : /flash/.test(n) ? 1 : /pro/.test(n) ? 2 : 3; }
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
    return H.map(function (c) {
      return { role: c.role, parts: c.parts.filter(function (p) { return p.text !== '[image omitted]'; }) };
    }).filter(function (c) { return c.parts.length; });
  }

  function parseSSE(chunk, onText) {
    chunk.split('\n').forEach(function (line) {
      if (line.indexOf('data:') !== 0) return;
      var s = line.slice(5).trim(), j;
      if (!s || s === '[DONE]') return;
      try { j = JSON.parse(s); } catch (e) { return; }
      if (j.error) { var er = new Error(j.error.message || 'Error'); er.status = j.error.code; throw er; }
      var c = j.candidates && j.candidates[0];
      var parts = (c && c.content && c.content.parts) || [];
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
      if (!r.ok) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          var e = new Error((j.error && j.error.message) || ('HTTP ' + r.status)); e.status = r.status; throw e;
        });
      }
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
    goBtn.textContent = b ? 'Stop' : 'Send';
    goBtn.classList.toggle('stop', b);
  }

  function run() {
    clearRegen();
    setBusy(true);
    ctrl = new AbortController();
    var myCtrl = ctrl;
    var models = chain(), mi = 0, tries = 0, text = '', used = models[0];
    var wrap = E('div', { className: 'm a' }), bb = E('div', { className: 'bb md' });
    var dots = E('span', { className: 'dots' }, [E('span'), E('span'), E('span')]);
    var status = E('div', { className: 'st' });
    bb.appendChild(dots);
    wrap.appendChild(bb); wrap.appendChild(status);
    log.appendChild(wrap); scrollDown(true);

    var raf = 0, lastPaint = 0;
    function paint() {
      raf = 0; lastPaint = Date.now();
      var stick = nearBottom();
      bb.textContent = ''; renderMD(text, bb);
      if (stick) log.scrollTop = log.scrollHeight;
    }
    function onText(t) {
      text += t;
      if (status.textContent) status.textContent = '';
      if (!raf) raf = setTimeout(function () { requestAnimationFrame(paint); }, Math.max(0, 40 - (Date.now() - lastPaint)));
    }

    function finish(errMsg) {
      if (raf) { clearTimeout(raf); raf = 0; }
      if (myCtrl !== ctrl) return;   // a newer request took over
      setBusy(false); ctrl = null;
      status.remove();
      if (text) {
        bb.textContent = ''; renderMD(text, bb);
        H.push({ role: 'model', parts: [{ text: text }], _m: used });
        wrap.appendChild(metaBar(text, used + (errMsg ? ' · stopped' : ''), true));
        persist();
      } else {
        wrap.remove();
        var lastUser = H.pop();
        persist();
        if (errMsg !== null) {
          var n = sysNote('Error: ' + errMsg + ' ', true);
          var rb = E('button', { className: 'lk', textContent: 'Retry' });
          rb.addEventListener('click', function () { n.remove(); if (lastUser && !busy) { H.push(lastUser); run(); } });
          n.appendChild(rb);
        }
        if (lastUser && errMsg === null) {
          // stopped before any text: put the question back in the box
          var q = lastUser.parts.filter(function (p) { return p.text && p.text.indexOf(PAGE_TAG) && p.text.indexOf(SEL_TAG) && p.text !== '[image omitted]'; }).map(function (p) { return p.text; }).join('\n');
          var us = log.querySelectorAll('.m.u'); if (us.length) us[us.length - 1].remove();
          if (!input.value) input.value = q;
        }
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
        var st = e.status, retryable = st === 429 || st === 500 || st === 503 || st === 502 || st === 504;
        if (!text && retryable && tries < 2) {
          tries++; status.textContent = 'Busy, retrying…';
          setTimeout(attempt, 1200 * tries); return;
        }
        if (!text && (retryable || st === 404 || (st === 400 && /model/i.test(e.message))) && mi < models.length - 1) {
          mi++; tries = 0; status.textContent = 'Trying ' + models[mi] + '…';
          attempt(); return;
        }
        if (!text && /fetch|network|load failed/i.test(e.message)) e.message = 'Network blocked. This site may not allow outside requests; try another tab.';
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
    lastPrompt = q;
    input.value = ''; autoGrow();
    selText = ''; pendingImgs = []; renderChips();
    scrollDown(true);
    run();
  }

  goBtn.addEventListener('click', send);
  function autoGrow() { input.style.height = 'auto'; input.style.height = Math.min(160, input.scrollHeight + 2) + 'px'; }
  input.addEventListener('input', autoGrow);
  input.addEventListener('keydown', function (e) {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    else if (e.key === 'Escape') { e.preventDefault(); hide(); }
    else if (e.key === 'ArrowUp' && !input.value && lastPrompt) { e.preventDefault(); input.value = lastPrompt; autoGrow(); }
  });
  ['keyup', 'keypress'].forEach(function (t) { input.addEventListener(t, function (e) { e.stopPropagation(); }); });
  [sysIn].forEach(function (el) { ['keydown', 'keyup', 'keypress'].forEach(function (t) { el.addEventListener(t, function (e) { e.stopPropagation(); }); }); });

  // ---------- start ----------
  renderChips();
  renderAll();
  for (var i = H.length - 1; i >= 0; i--) if (H[i].role === 'user') { lastPrompt = textOf({ parts: H[i].parts.filter(function (p) { return p.text && p.text.indexOf(PAGE_TAG) && p.text.indexOf(SEL_TAG); }) }); break; }
  loadModels();
  input.focus();
})();
