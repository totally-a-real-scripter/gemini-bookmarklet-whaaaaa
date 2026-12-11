/*
 * Gemini Chat bookmarklet  v2
 * Your API key is NOT stored in this file. The loader bookmarklet passes it in
 * as window.GQ_KEY; this script copies it into private scope and deletes it.
 */
(function () {
  'use strict';
  var W = window, D = document;
  function dropKey() { ['GQ_KEY', 'GQ_KEYS'].forEach(function (k) { try { delete W[k]; } catch (e) { W[k] = undefined; } }); }
  if (W.__gq && W.__gq.toggle) { dropKey(); W.__gq.toggle(); return; }

  // ---------- keys (closure only; several are allowed so we can fall back when one is rate-limited) ----------
  var KEYS = [], ki = 0;
  (function () {
    var raw = W.GQ_KEYS || W.GQ_KEY || '';
    var arr = Array.isArray(raw) ? raw : String(raw).split(/[\s,]+/);
    var seen = {};
    arr.forEach(function (k) { k = String(k).trim(); if (k && !seen[k]) { seen[k] = 1; KEYS.push(k); } });
  })();
  dropKey();
  if (!KEYS.length) { var k0 = (W.prompt('Gemini API key (used for this page only, not saved). Separate several with commas to fall back when one is rate-limited:') || '').trim(); if (k0) KEYS = k0.split(/[\s,]+/).filter(Boolean); }
  if (!KEYS.length) return;
  function curKey() { return KEYS[ki]; }

  var API = 'https://generativelanguage.googleapis.com/v1beta/';
  var AUTO = ['gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-3.8-flash'];
  var nativeFetch = W.fetch.bind(W);
  // Helper window for strict sites (like MATHia) that block calls to Gemini from the page.
  var RELAY = W.GQ_RELAY || 'https://totally-a-real-scripter.github.io/gemini-bookmarklet-whaaaaa/relay.html';
  try { delete W.GQ_RELAY; } catch (e) { W.GQ_RELAY = undefined; }
  // Stand-alone mode: the chat runs in its own window (chat.html) for sites that block everything.
  // It can't read or click the other tab, only see it through screen sharing.
  var SOLO = !!W.GQ_STANDALONE;
  var SOLO_SYS = 'You are Gemini, running in a separate chat window next to the user\u2019s browser tab. You cannot read or click that tab, but you can see it: call look_at_screen (the user shares the tab once, then it stays shared). ' +
    'When the user says "this", "here", "my problem" or refers to anything they are looking at, call look_at_screen instead of asking them to describe or paste it. ' +
    'If the screen shows MATHia (Carnegie Learning): give exact answers in the form each box asks for (simplified fractions unless a decimal is asked, no units unless asked), put each thing to enter in `backticks` followed by one short line on why, and for Equation Solver steps name the menu action and the value. Use LaTeX ($...$) only in explanations.';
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
  S.tools = S.tools !== false;
  S.control = S.control !== false;
  S.persist = S.persist !== false;
  function saveS() { save('settings', S); }

  var TOOL_SYS = 'You are an assistant running INSIDE the user\'s web browser, in a panel on top of the page they have open right now. You are already on that page, in their logged-in session, so you DO have access to it (including school portals like Canvas). Never say you lack access to their device, browser, accounts or page. You have tools: read_page (text of the page), ' +
    'get_selection (text the user highlighted) and look_at_screen (a screenshot of what they see). When the user refers to "this", "here", ' +
    'the page, their screen, or anything they are looking at, call a tool instead of asking them to paste or send a screenshot. ' +
    'Prefer read_page for text; use look_at_screen for visual things (images, layout, games, video, charts, colors) or when text is not enough.';
  var CONTROL_SYS = ' You CAN click, type and press keys on this page through your tools; never tell the user you are unable to interact with the page or to do it themselves. You can act on the page for the user: call list_elements to get element ids, then click, type_text, select_option, press_key or scroll. ' +
    'For code editors (shown as "code editor"), call read_code first, then type_text with clear:true and the complete new code. If something you need is not listed, use look_at_screen and click_at. ' +
    'Editors that draw to a canvas (Google Docs, and some slides or whiteboards) are not normal text boxes and usually will not appear as one in list_elements: to type in them, first put the cursor where the text should go with look_at_screen then click_at, then call type_text (no id needed) and the text is inserted at the cursor. To replace a selection, select it on the page first, then type_text with clear:true. ' +
    'Every action (except scrolling) asks the user for approval first; if they deny one, do not retry it unless they ask. Work step by step and check ' +
    'the result (read_page or list_elements) after actions that change the page. {NAV}' +
    'Never type passwords, payment details or other secrets, and never submit purchases, payments, posts or messages unless the user clearly asked for exactly that.';
  var CONTROL_TOOLS = [
    { name: 'list_elements', description: 'List the interactive elements (buttons, links, inputs, dropdowns, checkboxes) visible on screen, each with an id for the action tools. Ids change when the page changes.' },
    { name: 'click', description: 'Click an element.', parameters: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] } },
    { name: 'type_text', description: 'Type text into an input, text box, editable area or code editor. For a code editor, clear:true replaces all of its code; clear:false inserts at the cursor.',
      parameters: { type: 'object', properties: { id: { type: 'integer' }, text: { type: 'string' }, clear: { type: 'boolean', description: 'Replace existing text (default true)' }, submit: { type: 'boolean', description: 'Press Enter afterwards' } }, required: ['id', 'text'] } },
    { name: 'select_option', description: 'Choose an option in a dropdown (<select>).', parameters: { type: 'object', properties: { id: { type: 'integer' }, option: { type: 'string', description: 'Visible text or value of the option' } }, required: ['id', 'option'] } },
    { name: 'press_key', description: 'Press a key such as Enter, Tab, Escape or ArrowDown, on an element or the focused element.', parameters: { type: 'object', properties: { key: { type: 'string' }, id: { type: 'integer' } }, required: ['key'] } },
    { name: 'read_code', description: 'Read all the code in a code editor on the page. Omit id to use the first editor.', parameters: { type: 'object', properties: { id: { type: 'integer' } } } },
    { name: 'click_at', description: 'Click a point in the most recent look_at_screen screenshot, using that image\'s pixel coordinates. Use when list_elements does not list the thing to click.',
      parameters: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'] } },
    { name: 'scroll', description: 'Scroll the page, or scroll an element into view.', parameters: { type: 'object', properties: { direction: { type: 'string', enum: ['up', 'down', 'top', 'bottom'] }, id: { type: 'integer' } } } }
  ];
  var VERSION = '4.9';
  // ---------- MATHia (Carnegie Learning) ----------
  var MATHIA_RE = /carnegielearning|mathia/i;
  var MATHIA_Q = /\b(this|it|problem|question|step|solve|answer|help|next|stuck|hint|wrong|why|what|how|explain|check|graph|table|equation|box|blank)\b/i;
  var MATHIA_SYS = '\n\nThis page is MATHia, Carnegie Learning’s math tutor. Call read_mathia first: it returns the problem with the math written out, every answer box and dropdown (with ids for type_text, click and select_option), tables, buttons, and any hint or feedback messages. ' +
    'If it says part of the page could not be read, or there is a graph, number line or drawing, call look_at_screen too. ' +
    'MATHia is strict about answer format: give exact answers in the form the box asks for (simplified fractions like 3/4 unless a decimal is asked for, no units unless asked, a negative sign right before the number, / for fractions and ^ for exponents when typed). ' +
    'In the Equation Solver, steps are picked from menus (like "Add to both sides", "Divide both sides", "Combine like terms", "Distribute"), so give the next step as the menu action plus the value to enter. For graphs and number lines, give the exact points to plot. ' +
    'If a box is marked wrong or a hint/feedback message is showing, read it and fix that specific step. ' +
    'Go box by box: for each blank, put the exact thing to enter in `backticks` (e.g. `3/4`, `-2.5`, `x = 7`), then one short line on why. Use LaTeX ($...$) only in explanations, never inside the backticks. ' +
    'Only type answers into the page if the user asks you to.';
  var MATHIA_TOOL = { name: 'read_mathia', description: 'Read the current MATHia problem: problem text with math written out, each answer box/dropdown with its id, current value and whether it is marked wrong, table cells, buttons (Hint, Submit, Done…) and hint/feedback messages. Ids work with click, type_text and select_option until read_mathia or list_elements is called again.' };
  function isMathia() {
    if (MATHIA_RE.test(location.hostname) || MATHIA_RE.test(pageURL())) return true;
    var d = PD();
    try { return !!(d && (/\bMATHia\b/i.test(d.title) || d.querySelector('iframe[src*="carnegielearning"],iframe[src*="mathia" i]'))); } catch (e) { return false; }
  }
  var ACTION_RE = /\b(click|tap|press|hit|type|enter|fill|write|paste|select|choose|pick|check|uncheck|tick|toggle|scroll|open|submit|run|play|start|stop|close|expand|go to|go into|navigate|sign in|log in|search|find|look (at|for|in)|show me|bring up|pull up|switch to|do (it|this|that|my)|complete|finish|answer (it|this|the)|put|add|delete|remove|change|edit|fix (it|this|the|my)|turn in|upload|download|reply)\b/i;
  // replies that mean the model forgot it has tools
  var REFUSE_RE = /(I wish I could|I (can(no|\u2019|')t|am unable to|\u2019m unable to|'m unable to|am not able to|\u2019m not able to|'m not able to|do(n\u2019|n')t have (the ability|access|a way))|as an AI|(not|unable to) (click|type|interact|access|browse|control|see your)|(personal device|your device|your accounts?|log in yourself))/i;
  var TOOLS = [{ functionDeclarations: [
    { name: 'read_page', description: 'Read the text of the web page the user is currently viewing.',
      parameters: { type: 'object', properties: { scope: { type: 'string', enum: ['visible', 'full'], description: '"visible" = only what is on screen now, "full" = the whole page' } }, required: ['scope'] } },
    { name: 'get_selection', description: 'Get the text the user has highlighted on the page.' },
    { name: 'look_at_screen', description: 'Take a screenshot of what the user currently sees in this browser tab and look at it.' }
  ] }];
  var TOOL_LABEL = {
    read_page: ['page', 'Reading the page…', 'Read the page'],
    get_selection: ['quote', 'Reading your selection…', 'Read your selection'],
    look_at_screen: ['eye', 'Looking at your screen\u2026', 'Looked at your screen'],
    list_elements: ['list', 'Scanning the page\u2026', 'Scanned the page'],
    click: ['cursor', 'Waiting for approval\u2026', 'Clicked'],
    type_text: ['keyboard', 'Waiting for approval\u2026', 'Typed'],
    select_option: ['list', 'Waiting for approval\u2026', 'Chose an option'],
    press_key: ['keyboard', 'Waiting for approval\u2026', 'Pressed a key'],
    scroll: ['scroll', 'Scrolling\u2026', 'Scrolled'],
    read_code: ['page', 'Reading the code\u2026', 'Read the code'],
    click_at: ['cursor', 'Waiting for approval\u2026', 'Clicked'],
    read_mathia: ['sigma', 'Reading the problem\u2026', 'Read the problem']
  };

  var H = S.remember ? load('hist', []) : [];
  var avail = [], busy = false, ctrl = null, lastPrompt = '', pendingImgs = [];
  var selText = String(W.getSelection ? W.getSelection() : '').trim();
  var pageSel = selText;                       // last thing highlighted on the page (for get_selection)
  var screen = { stream: null, video: null };  // live screen share, kept open once allowed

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
    image: ['M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'C9 9 2', 'M21 15l-3.1-3.1a2 2 0 0 0-2.8 0L6 21'],
    eye: ['M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0', 'C12 12 3'],
    monitor: ['M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M8 21h8', 'M12 17v4'],
    cursor: ['M4.04 4.65a.5.5 0 0 1 .61-.61l15.5 6a.5.5 0 0 1-.05.95l-6.1 1.53a2 2 0 0 0-1.45 1.45L11 20.07a.5.5 0 0 1-.95.05z'],
    keyboard: ['M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z', 'M6 9h.01', 'M10 9h.01', 'M14 9h.01', 'M18 9h.01', 'M7 15h10'],
    list: ['M3 6h.01', 'M8 6h13', 'M3 12h.01', 'M8 12h13', 'M3 18h.01', 'M8 18h13'],
    scroll: ['M12 3v18', 'M8 7l4-4 4 4', 'M8 17l4 4 4-4'],
    sigma: ['M18 7V4H6l6 8-6 8h12v-3'],
    shield: ['M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z']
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
  // hover info boxes: name (from title) + short description
  var TIPS = new WeakMap();
  function tip(el, desc, name) {
    TIPS.set(el, desc);
    var t = name || el.getAttribute('title') || el.textContent.trim();
    if (t) el.setAttribute('data-tn', t);
    el.removeAttribute('title');            // no native tooltip on top of ours
    return el;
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
  var IR = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|\*\*(?=\S)([\s\S]+?)\*\*|__(?=\S)([\s\S]+?)__|~~(?=\S)([\s\S]+?)~~|!?\[([^\]]+)\]\((https?:\/\/[^\s)]+)(?:\s+"[^"]*")?\)|<(https?:\/\/[^>\s]+)>|(https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"*_~)\]])|\*(?=[^\s*])([^*\n]+?)\*|(?<![\w\\])_(?=[^\s_])([^_\n]+?)_(?!\w)|\$\$([^$]+?)\$\$|\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]|(?<![\w$\\])\$(?=[^\s$])([^$\n]*?[^\s$\\])\$(?![\w$])/g;

  // ---------- LaTeX -> DOM (fractions, roots, powers, symbols) ----------
  var TEXSYM = { times: '×', div: '÷', cdot: '·', pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
    approx: '≈', pi: 'π', theta: 'θ', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', lambda: 'λ', mu: 'μ', sigma: 'σ',
    infty: '∞', degree: '°', circ: '°', angle: '∠', triangle: '△', perp: '⊥', parallel: '∥', cong: '≅', sim: '∼', to: '→',
    rightarrow: '→', Rightarrow: '⇒', implies: '⇒', leftarrow: '←', in: '∈', cup: '∪', cap: '∩', ldots: '…', cdots: '⋯', dots: '…',
    lt: '<', gt: '>', quad: ' ', qquad: '  ', ',': ' ', ';': ' ', ':': ' ', ' ': ' ', '%': '%', '$': '$', '{': '{', '}': '}', '#': '#', '&': '&', '_': '_',
    left: '', right: '', displaystyle: '', textstyle: '', big: '', Big: '', bigg: '', limits: '', '!': '' };
  function tex(s) {
    var f = D.createDocumentFragment(), i = 0;
    function cmd() { var m = /^\\([A-Za-z]+|.)/.exec(s.slice(i)); i += m ? m[0].length : 1; return m ? m[1] : ''; }
    function group() {
      while (s[i] === ' ') i++;
      if (s[i] === '{') { var d = 0, st = i; for (; i < s.length; i++) { if (s[i] === '\\') { i++; continue; } if (s[i] === '{') d++; else if (s[i] === '}' && !--d) { i++; return s.slice(st + 1, i - 1); } } return s.slice(st + 1); }
      if (s[i] === '\\') { var st2 = i; cmd(); return s.slice(st2, i); }
      return s[i++] || '';
    }
    while (i < s.length) {
      var ch = s[i];
      if (ch === '\\') {
        if (s[i + 1] === '\\') { i += 2; f.appendChild(E('br')); continue; }
        var c = cmd();
        if (/^[dt]?frac$/.test(c)) { var nu = group(), de = group(); f.appendChild(E('span', { className: 'fr' }, [E('span', null, [tex(nu)]), E('span', null, [tex(de)])])); }
        else if (c === 'sqrt') {
          var idx = ''; if (s[i] === '[') { var e2 = s.indexOf(']', i); idx = s.slice(i + 1, e2); i = e2 + 1; }
          if (idx) f.appendChild(E('sup', { className: 'ri' }, [idx]));
          f.appendChild(T('√')); f.appendChild(E('span', { className: 'rt' }, [tex(group())]));
        }
        else if (/^(text|textrm|mathrm|mathbf|textbf|mathit|operatorname|mbox)$/.test(c)) f.appendChild(T(group()));
        else if (/^(overline|bar)$/.test(c)) f.appendChild(E('span', { className: 'rt' }, [tex(group())]));
        else if (TEXSYM[c] != null) f.appendChild(T(TEXSYM[c]));
        else f.appendChild(T(c));
      }
      else if (ch === '^' || ch === '_') { i++; f.appendChild(E(ch === '^' ? 'sup' : 'sub', null, [tex(group())])); }
      else if (ch === '{') f.appendChild(tex(group()));
      else if (ch === '}') i++;
      else if (ch === '~' || ch === '&') { i++; f.appendChild(T(' ')); }
      else { var m2 = /^[^\\^_{}~&]+/.exec(s.slice(i)); f.appendChild(T(m2[0])); i += m2[0].length; }
    }
    return f;
  }
  function mathEl(src, display) { var el = E(display ? 'div' : 'span', { className: display ? 'mx mxd' : 'mx', title: src.trim() }); el.appendChild(tex(src.trim())); return el; }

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
      else if (m[12] != null || m[14] != null) n = mathEl(m[12] != null ? m[12] : m[14], true);
      else if (m[13] != null || m[15] != null) n = mathEl(m[13] != null ? m[13] : m[15], false);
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
    var btn = tip(ibtn('copy', 'Copy code', 'sm'), 'Copy this code block to your clipboard.');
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
      if ((m = L.match(/^\s*(\$\$|\\\[)(.*)$/)) && !/(\$\$|\\\])\s*$/.test(m[2])) {   // display math over several lines
        var endRe = m[1] === '$$' ? /^(.*?)\$\$\s*$/ : /^(.*?)\\\]\s*$/, mth = [m[2]], em;
        i++;
        while (i < lines.length && !(em = lines[i].match(endRe))) { mth.push(lines[i]); i++; }
        if (em) { mth.push(em[1]); i++; }
        root.appendChild(mathEl(mth.join(' '), true));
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
    '@property --ang{syntax:"<angle>";inherits:false;initial-value:0deg}',
    // panel: aurora glass with a slowly turning gradient rim
    '.p{position:fixed;z-index:2147483647;display:flex;flex-direction:column;width:440px;height:620px;min-width:320px;min-height:240px;max-width:96vw;max-height:96vh;overflow:hidden;isolation:isolate;color:var(--fg);background:var(--bg);-webkit-backdrop-filter:blur(30px) saturate(1.8);backdrop-filter:blur(30px) saturate(1.8);font:14px/1.6 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased;border-radius:22px;box-shadow:0 0 0 1px var(--bd),0 1px 0 var(--hi) inset,0 30px 80px -20px rgba(0,0,0,.7),0 0 60px -20px var(--glow);text-align:left;animation:pop .35s cubic-bezier(.2,1.1,.3,1)}',
    '.p:before{content:"";position:absolute;inset:0;z-index:8;border-radius:inherit;padding:1px;background:conic-gradient(from var(--ang),transparent 0 15%,#4f8cff 30%,#9b6bff 42%,#ff6fae 54%,transparent 70%);-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;pointer-events:none;opacity:.55;animation:spin 9s linear infinite}',
    '.p.busy:before{opacity:1;animation-duration:2.6s}',
    '.p:after{content:"";position:absolute;z-index:-1;inset:-30% -20% auto;height:70%;background:radial-gradient(40% 50% at 25% 40%,rgba(79,140,255,var(--au)),transparent 70%),radial-gradient(35% 45% at 70% 30%,rgba(155,107,255,var(--au)),transparent 70%),radial-gradient(30% 40% at 55% 75%,rgba(255,111,174,calc(var(--au) * .7)),transparent 70%);filter:blur(30px);pointer-events:none;animation:drift 18s ease-in-out infinite alternate}',
    '@keyframes spin{to{--ang:360deg}}',
    '@keyframes drift{0%{transform:translate3d(-4%,0,0) scale(1)}50%{transform:translate3d(5%,4%,0) scale(1.08)}100%{transform:translate3d(-2%,-3%,0) scale(.96)}}',
    '@keyframes pop{from{opacity:0;transform:translateY(16px) scale(.94);filter:blur(6px)}to{opacity:1;transform:none;filter:none}}',
    '.p.min{height:auto!important;min-height:0}',
    '.p.solo{inset:0!important;width:auto!important;height:auto!important;max-width:none;max-height:none;border-radius:0;animation:none;box-shadow:none}',
    '.p.solo .rz,.p.solo .ib[hidden]{display:none}',
    '.p.solo .hd{cursor:default}',
    '.p.solo .log,.p.solo .ft{width:100%;max-width:760px;margin-left:auto;margin-right:auto}',
    '.rz{position:absolute;z-index:9;touch-action:none}',
    '.rz.n{top:0;left:14px;right:14px;height:6px;cursor:ns-resize}.rz.s{bottom:0;left:14px;right:14px;height:6px;cursor:ns-resize}',
    '.rz.e{right:0;top:14px;bottom:14px;width:6px;cursor:ew-resize}.rz.w{left:0;top:14px;bottom:14px;width:6px;cursor:ew-resize}',
    '.rz.ne,.rz.nw,.rz.se,.rz.sw{width:16px;height:16px}',
    '.rz.ne{top:0;right:0;cursor:nesw-resize}.rz.sw{bottom:0;left:0;cursor:nesw-resize}.rz.nw{top:0;left:0;cursor:nwse-resize}.rz.se{bottom:0;right:0;cursor:nwse-resize}',
    '.rz.se:after{content:"";position:absolute;right:5px;bottom:5px;width:7px;height:7px;border-right:2px solid var(--mut);border-bottom:2px solid var(--mut);border-bottom-right-radius:3px;opacity:.4;transition:opacity .2s}',
    '.rz.se:hover:after{opacity:1}',
    '.p.min .rz{display:none}',
    '.p.rsz,.p.rsz *{user-select:none!important}',
    '.p.min .bd{display:none}',
    '.dark{--bg:rgba(12,11,22,.9);--bg2:rgba(255,255,255,.055);--bg3:rgba(0,0,0,.35);--fg:#eeeef6;--mut:#9393a8;--bd:rgba(255,255,255,.09);--hi:rgba(255,255,255,.07);--hov:rgba(255,255,255,.09);--ub:rgba(120,130,255,.14);--ubd:rgba(140,150,255,.35);--er:#ff7f8f;--ac:#9db8ff;--glow:rgba(120,110,255,.45);--au:.34;--code:rgba(0,0,0,.4)}',
    '.light{--bg:rgba(252,252,255,.86);--bg2:rgba(20,20,60,.045);--bg3:rgba(20,20,60,.035);--fg:#1a1a2a;--mut:#6b6b85;--bd:rgba(20,20,60,.1);--hi:rgba(255,255,255,.9);--hov:rgba(20,20,60,.07);--ub:rgba(90,100,255,.1);--ubd:rgba(90,100,255,.3);--er:#e0344b;--ac:#4a5cf0;--glow:rgba(120,110,255,.25);--au:.14;--code:rgba(20,20,60,.04)}',
    '.grad{background:linear-gradient(135deg,#4f8cff 0%,#9b6bff 50%,#ff6fae 100%);background-size:200% 200%;animation:flow 6s ease infinite}',
    '@keyframes flow{0%,100%{background-position:0% 50%}50%{background-position:100% 50%}}',
    '.gt{background:linear-gradient(100deg,var(--fg) 0%,var(--fg) 30%,#8fb0ff 55%,#c39bff 75%,#ff8fc0 100%);-webkit-background-clip:text;background-clip:text;color:transparent}',
    // header
    '.hd{position:relative;display:flex;align-items:center;gap:6px;padding:12px 10px 12px 14px;cursor:grab;user-select:none;touch-action:none}',
    '.hd:after{content:"";position:absolute;left:14px;right:14px;bottom:0;height:1px;background:linear-gradient(90deg,transparent,var(--bd) 15%,var(--bd) 85%,transparent)}',
    '.hd:active{cursor:grabbing}',
    '.p.min .hd:after{display:none}',
    '.logo{position:relative;width:28px;height:28px;border-radius:9px;display:grid;place-items:center;color:#fff;flex:none;box-shadow:0 4px 14px -4px rgba(130,100,255,.8),inset 0 1px 0 rgba(255,255,255,.35)}',
    '.logo svg{filter:drop-shadow(0 1px 2px rgba(0,0,0,.25))}',
    '.ti{font-weight:700;font-size:15px;letter-spacing:-.02em}',
    '.tb{display:flex;flex-direction:column;line-height:1.15;gap:2px}',
    '.cn{display:flex;align-items:center;gap:5px;font-size:10.5px;font-weight:650;color:#3ee0a0;letter-spacing:.01em}',
    '.light .cn{color:#10a46a}',
    '.cn i{width:6px;height:6px;border-radius:50%;background:currentColor;box-shadow:0 0 0 3px rgba(62,224,160,.15),0 0 8px currentColor;animation:pl 2.4s ease-in-out infinite}',
    '.mp{position:relative;display:flex;align-items:center;min-width:0;margin-left:4px}',
    '.mp select{appearance:none;-webkit-appearance:none;font:600 11.5px/1 inherit;font-family:inherit;color:var(--mut);background:var(--bg2);border:1px solid var(--bd);border-radius:999px;padding:6px 24px 6px 11px;max-width:170px;min-width:0;text-overflow:ellipsis;cursor:pointer;outline:none;transition:color .2s,border-color .2s,background .2s}',
    '.mp select:hover,.mp select:focus{color:var(--fg);border-color:var(--ubd);background:var(--ub)}',
    '.mp select option{background:#1a1a24;color:#eeeef6}',
    '.light .mp select option{background:#fff;color:#1a1a2a}',
    '.mp svg{position:absolute;right:8px;pointer-events:none;color:var(--mut)}',
    '.sp{flex:1}',
    '.ib{position:relative;display:inline-grid;place-items:center;width:32px;height:32px;flex:none;background:none;border:0;border-radius:10px;color:var(--mut);cursor:pointer;transition:background .2s,color .2s,transform .15s cubic-bezier(.3,1.6,.5,1)}',
    '.ib:hover{background:var(--hov);color:var(--fg);transform:translateY(-1px)}',
    '.ib:active{transform:scale(.88)}',
    '.ib.on{color:var(--ac);background:var(--ub);box-shadow:inset 0 0 0 1px var(--ubd)}',
    '.ib.ok{color:#3ee0a0}',
    '.ib.sm{width:26px;height:26px;border-radius:8px}',
    '.ib.sm svg{width:13px;height:13px}',
    '.ib.x:hover{background:rgba(255,90,110,.16);color:var(--er)}',
    // body + settings
    '.bd{display:flex;flex-direction:column;flex:1;min-height:0}',
    '.set{display:grid;grid-template-rows:0fr;transition:grid-template-rows .3s cubic-bezier(.3,1,.3,1)}',
    '.set.on{grid-template-rows:1fr}',
    '.set>div{overflow:hidden}',
    '.sin{display:flex;flex-direction:column;gap:12px;margin:10px 12px 4px;padding:14px;font-size:13px;background:var(--bg2);border:1px solid var(--bd);border-radius:16px}',
    '.lbl{font-size:10.5px;font-weight:700;color:var(--mut);text-transform:uppercase;letter-spacing:.08em}',
    '.sin textarea{width:100%;min-height:64px;resize:vertical;padding:9px 11px;font:inherit;font-size:13px;color:var(--fg);background:var(--bg3);border:1px solid var(--bd);border-radius:11px;outline:none;transition:border-color .2s,box-shadow .2s}',
    '.sin textarea:focus{border-color:var(--ubd);box-shadow:0 0 0 3px var(--ub)}',
    '.sw{display:flex;align-items:center;justify-content:space-between;cursor:pointer;gap:10px}',
    '.sw input{display:none}',
    '.tog{width:36px;height:21px;border-radius:999px;background:var(--hov);position:relative;transition:background .25s;flex:none;box-shadow:inset 0 1px 2px rgba(0,0,0,.25)}',
    '.tog:after{content:"";position:absolute;top:2.5px;left:2.5px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 2px 5px rgba(0,0,0,.35);transition:transform .3s cubic-bezier(.3,1.5,.5,1)}',
    '.sw input:checked+.tog{background:linear-gradient(135deg,#4f8cff,#9b6bff)}',
    '.sw input:checked+.tog:after{transform:translateX(15px)}',
    // log
    '.log{flex:1;overflow-y:auto;padding:18px 16px 8px;min-height:0;scrollbar-width:thin;scrollbar-color:var(--hov) transparent;-webkit-mask:linear-gradient(transparent,#000 14px);mask:linear-gradient(transparent,#000 14px)}',
    '.log::-webkit-scrollbar{width:8px}.log::-webkit-scrollbar-thumb{background:var(--hov);border-radius:8px}',
    '.empty{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;color:var(--mut)}',
    '.empty .logo{width:58px;height:58px;border-radius:50%;box-shadow:0 0 0 8px rgba(130,110,255,.08),0 0 0 18px rgba(130,110,255,.04),0 12px 40px -6px rgba(130,100,255,.7);animation:flow 6s ease infinite,float 4s ease-in-out infinite}',
    '.empty .logo:before{content:"";position:absolute;inset:-8px;border-radius:50%;border:1px solid rgba(160,140,255,.35);animation:ring 2.8s ease-out infinite}',
    '.empty .logo svg{width:26px;height:26px}',
    '@keyframes float{50%{transform:translateY(-6px)}}',
    '@keyframes ring{from{transform:scale(.9);opacity:.9}to{transform:scale(1.6);opacity:0}}',
    '.hi{font-size:21px;font-weight:700;letter-spacing:-.025em}',
    '.m{margin:0 0 20px;animation:up .4s cubic-bezier(.2,1,.3,1) both}',
    '@keyframes up{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}',
    '.m.u{display:flex;flex-direction:column;align-items:flex-end;gap:6px}',
    '.m.u .bb{color:#fff;background:linear-gradient(135deg,#4f7dff,#7d5cff 60%,#a55cf0);white-space:pre-wrap;max-width:85%;padding:9px 14px;border-radius:18px 18px 6px 18px;box-shadow:0 8px 22px -10px rgba(110,90,255,.75),inset 0 1px 0 rgba(255,255,255,.2)}',
    '.bb{overflow-wrap:anywhere}',
    '.imgs{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}',
    '.imgs img{max-width:150px;max-height:110px;border-radius:14px;border:1px solid var(--bd);cursor:zoom-in;object-fit:cover;box-shadow:0 6px 18px -8px rgba(0,0,0,.5);transition:transform .2s}',
    '.imgs img:hover{transform:scale(1.04) rotate(-.5deg)}',
    '.tags{display:flex;gap:5px}',
    '.tag{display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--mut);background:var(--bg2);border:1px solid var(--bd);border-radius:999px;padding:2px 9px 2px 7px}',
    '.tag svg{width:11px;height:11px}',
    '.m.a{display:flex;gap:11px}',
    '.m.a>.logo{width:26px;height:26px;border-radius:50%;margin-top:1px}',
    '.m.a>.logo svg{width:13px;height:13px}',
    '.m.a.busy>.logo:before{content:"";position:absolute;inset:-3px;border-radius:50%;background:conic-gradient(from var(--ang),transparent 40%,#9db8ff,#ff8fc0);-webkit-mask:radial-gradient(closest-side,transparent calc(100% - 2px),#000 calc(100% - 1.5px));mask:radial-gradient(closest-side,transparent calc(100% - 2px),#000 calc(100% - 1.5px));animation:spin 1.1s linear infinite}',
    '.col{flex:1;min-width:0}',
    '.meta{display:flex;gap:2px;margin:6px 0 0 -6px;align-items:center;opacity:0;transform:translateY(-2px);transition:opacity .2s,transform .2s}',
    '.m.a:hover .meta,.m.a.last .meta{opacity:1;transform:none}',
    '.meta .mn{font-size:10.5px;font-weight:600;color:var(--mut);margin-left:6px;padding:1px 7px;border-radius:999px;background:var(--bg2)}',
    '.st{font-size:12.5px;color:var(--mut);display:flex;align-items:center;gap:6px}',
    '.note{display:flex;align-items:flex-start;gap:9px;font-size:13px;color:var(--er);background:rgba(255,90,110,.08);border:1px solid rgba(255,90,110,.22);padding:10px 12px;border-radius:14px;margin:0 0 16px;animation:up .3s ease both}',
    '.note svg{flex:none;margin-top:2px}',
    '.note .lk{margin-left:auto;flex:none}',
    '.lk{background:none;border:0;color:var(--ac);cursor:pointer;font-size:12.5px;font-weight:700;padding:0}',
    '.lk:hover{text-decoration:underline}',
    '.think{display:inline-flex;gap:5px;padding:8px 0}',
    '.think i{width:8px;height:8px;border-radius:50%;background:linear-gradient(135deg,#6f9bff,#b07bff);box-shadow:0 0 10px rgba(140,120,255,.7);animation:b 1.2s infinite cubic-bezier(.5,0,.5,1)}',
    '.think i:nth-child(2){animation-delay:.15s;background:linear-gradient(135deg,#9b7bff,#e07bd8)}.think i:nth-child(3){animation-delay:.3s;background:linear-gradient(135deg,#d77bff,#ff7fb0)}',
    '@keyframes b{0%,80%,100%{opacity:.3;transform:translateY(0) scale(.7)}40%{opacity:1;transform:translateY(-5px) scale(1)}}',
    // markdown
    '.dc{display:contents}',
    '.md p{margin:0 0 10px}',
    '.md>.dc:last-child>:last-child{margin-bottom:0}',
    '.md .h{font-weight:720;margin:18px 0 6px;line-height:1.3;letter-spacing:-.015em}',
    '.md>.dc:first-child>.h:first-child{margin-top:0}',
    '.h1{font-size:19px}.h2{font-size:17px}.h3{font-size:15.5px}.h4,.h5,.h6{font-size:14px}',
    '.md ul,.md ol{margin:0 0 10px;padding-left:22px}',
    '.md li{margin:4px 0}',
    '.md li::marker{color:var(--ac)}',
    '.md li>ul,.md li>ol{margin:3px 0}',
    '.md li.task{list-style:none;margin-left:-20px;display:flex;gap:7px;align-items:baseline}',
    '.box{display:inline-grid;place-items:center;width:15px;height:15px;border:1.5px solid var(--mut);border-radius:5px;flex:none;position:relative;top:2px}',
    '.done .box{background:linear-gradient(135deg,#4f8cff,#9b6bff);border-color:transparent;color:#fff}',
    '.md blockquote{margin:0 0 10px;padding:4px 12px;border-left:3px solid;border-image:linear-gradient(#4f8cff,#ff6fae) 1;color:var(--mut)}',
    '.md hr{border:0;height:1px;background:linear-gradient(90deg,transparent,var(--bd),transparent);margin:16px 0}',
    '.md a{color:var(--ac);text-decoration:none;background:linear-gradient(currentColor,currentColor) 0 100%/0 1px no-repeat;transition:background-size .25s}',
    '.md a:hover{background-size:100% 1px}',
    '.md b{font-weight:680}',
    '.md code{font:12.5px/1.5 "JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:var(--ub);color:var(--fg);border:1px solid var(--ubd);padding:1px 6px;border-radius:7px}',
    '.mx{font-family:"Cambria Math","STIX Two Math",Cambria,"Times New Roman",serif;font-size:1.06em}',
    '.mxd{display:block;text-align:center;margin:2px 0 10px;overflow-x:auto;padding:8px 4px;border-radius:12px;background:var(--bg2)}',
    '.fr{display:inline-flex;flex-direction:column;vertical-align:middle;text-align:center;font-size:.88em;line-height:1.2;margin:0 .12em}',
    '.fr>span:first-child{border-bottom:1px solid currentColor;padding:0 .25em}',
    '.fr>span:last-child{padding:0 .25em}',
    '.rt{border-top:1px solid currentColor;padding:0 .1em}',
    '.ri{font-size:.65em;margin-right:-.35em}',
    '.mx sup,.mx sub{font-size:.72em}',
    '.qa{position:relative;display:inline-flex;align-items:center;gap:7px;margin-top:2px;padding:9px 16px;border-radius:999px;border:0;background:var(--bg2);color:var(--fg);font-size:13px;font-weight:650;cursor:pointer;box-shadow:inset 0 0 0 1px var(--ubd),0 8px 24px -12px var(--glow);transition:transform .2s cubic-bezier(.3,1.6,.5,1),box-shadow .2s}',
    '.qa:hover{transform:translateY(-2px);box-shadow:inset 0 0 0 1px var(--ac),0 12px 28px -10px var(--glow)}',
    '.qa svg{width:14px;height:14px;color:var(--ac)}',
    '.ib.mth[hidden]{display:none}',
    '.tip{position:fixed;z-index:2147483647;display:none;max-width:250px;padding:8px 11px 9px;border-radius:12px;border:1px solid var(--bd);box-shadow:0 14px 34px -10px rgba(0,0,0,.6),0 0 24px -12px var(--glow);font:12px/1.45 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased;pointer-events:none;text-align:left;animation:tipin .16s cubic-bezier(.2,1,.3,1)}',
    '@keyframes tipin{from{opacity:0;transform:translateY(3px) scale(.97)}}',
    '.tip.dark{background:rgba(24,24,34,.96)}.tip.light{background:rgba(255,255,255,.97)}',
    '.tip b{display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden;font-weight:700;font-size:12.5px;color:var(--fg);overflow-wrap:anywhere}',
    '.tip span{display:block;margin-top:2px;color:var(--mut)}',
    '.tip span:empty{display:none}',
    '.cb{margin:0 0 12px;border:1px solid var(--bd);border-radius:14px;overflow:hidden;background:var(--code);box-shadow:0 8px 24px -14px rgba(0,0,0,.6)}',
    '.cbh{display:flex;justify-content:space-between;align-items:center;padding:4px 5px 4px 12px;font:600 11px/1 inherit;font-family:inherit;color:var(--mut);background:var(--bg2);border-bottom:1px solid var(--bd);letter-spacing:.03em}',
    '.cbh span:before{content:"";display:inline-block;width:6px;height:6px;border-radius:50%;margin-right:7px;vertical-align:1px;background:linear-gradient(135deg,#4f8cff,#ff6fae)}',
    '.cb pre{margin:0;padding:12px 14px;overflow-x:auto;scrollbar-width:thin}',
    '.cb code{background:none;border:0;padding:0;white-space:pre;display:block;color:var(--fg)}',
    '.tw{overflow-x:auto;margin:0 0 12px;border:1px solid var(--bd);border-radius:12px}',
    'table{border-collapse:collapse;font-size:13px;width:100%}',
    'th,td{padding:7px 11px;vertical-align:top;border-bottom:1px solid var(--bd)}',
    'tr:last-child td{border-bottom:0}',
    'tbody tr:hover td{background:var(--bg2)}',
    'th{background:var(--bg2);font-weight:650;font-size:12px}',
    '.dark .k{color:#d4a6ff}.dark .s{color:#9ee6a0}.dark .c{color:#6e7189;font-style:italic}.dark .n{color:#ffb38a}.dark .f{color:#8fb6ff}.dark .t{color:#ffd580}',
    '.light .k{color:#8e24aa}.light .s{color:#2e7d32}.light .c{color:#8a8f98;font-style:italic}.light .n{color:#d84315}.light .f{color:#1565c0}.light .t{color:#b26a00}',
    // composer
    '.ft{padding:6px 12px 12px}',
    '.comp{position:relative;border:1px solid var(--bd);background:var(--bg2);border-radius:20px;padding:6px;transition:border-color .25s,box-shadow .25s,background .25s}',
    '.comp:focus-within{border-color:transparent;background:var(--bg3);box-shadow:0 0 0 1.5px rgba(140,130,255,.65),0 0 0 4px var(--ub),0 10px 30px -12px var(--glow)}',
    '.p.drop .comp{border-color:var(--ac);border-style:dashed;background:var(--ub)}',
    '.chips{display:flex;flex-wrap:wrap;gap:6px;padding:2px 2px 6px}',
    '.chips:empty{display:none}',
    '.chip{display:inline-flex;align-items:center;gap:6px;background:var(--bg3);border:1px solid var(--bd);border-radius:12px;padding:3px 3px 3px 9px;font-size:12px;max-width:100%;animation:up .25s ease both}',
    '.chip.im{padding:3px;gap:0;position:relative}',
    '.chip.im img{width:46px;height:46px;object-fit:cover;border-radius:9px;display:block}',
    '.chip.im .ib{position:absolute;top:-6px;right:-6px;width:19px;height:19px;border-radius:50%;background:var(--fg);color:var(--bg);opacity:0;transition:opacity .2s}',
    '.chip.im:hover .ib{opacity:1}',
    '.chip.im .ib svg{width:10px;height:10px}',
    '.chip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:240px;color:var(--mut)}',
    '.chip>svg{color:var(--ac);flex:none}',
    '.comp textarea{display:block;width:100%;resize:none;border:0;outline:none;background:none;color:var(--fg);font:inherit;padding:7px 9px;min-height:36px;max-height:180px;line-height:1.45}',
    '.comp textarea::placeholder{color:var(--mut);opacity:.8}',
    '.bar{display:flex;align-items:center;gap:2px}',
    '.go{position:relative;display:grid;place-items:center;width:34px;height:34px;border:0;border-radius:12px;color:#fff;cursor:pointer;box-shadow:0 6px 18px -6px rgba(130,100,255,.9),inset 0 1px 0 rgba(255,255,255,.3);transition:opacity .2s,transform .2s cubic-bezier(.3,1.6,.5,1),filter .2s,box-shadow .2s}',
    '.go:hover{filter:brightness(1.12);transform:translateY(-1px) scale(1.04);box-shadow:0 10px 24px -6px rgba(130,100,255,1),inset 0 1px 0 rgba(255,255,255,.3)}',
    '.go:active{transform:scale(.9)}',
    '.go:disabled{opacity:.3;cursor:default;filter:grayscale(.4);transform:none;box-shadow:none}',
    '.go.stop{background:var(--fg);color:var(--bg);box-shadow:0 0 0 4px var(--ub)}',
    // tools
    '.tools{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}',
    '.tools:empty{display:none}',
    '.tc{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:550;color:var(--mut);background:var(--bg2);border:1px solid var(--bd);border-radius:999px;padding:4px 11px 4px 9px;animation:up .3s ease both}',
    '.tc svg{width:13px;height:13px;flex:none;color:var(--ac)}',
    '.tc.pic{cursor:zoom-in}',
    '.tc.pic:hover{color:var(--fg);border-color:var(--ubd)}',
    '.tc.run{border-color:var(--ubd);background:var(--ub)}',
    '.tc.run svg{animation:b 1.2s infinite ease-in-out}',
    '.tc.run span{background:linear-gradient(90deg,var(--mut) 0%,var(--fg) 50%,var(--mut) 100%);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:sh 1.4s linear infinite}',
    '@keyframes sh{from{background-position:100% 0}to{background-position:-100% 0}}',
    '.ask{position:relative;display:flex;align-items:center;gap:9px;padding:11px 11px 11px 14px;border:1px solid var(--ubd);background:var(--ub);border-radius:14px;margin-bottom:8px;font-size:13px;overflow:hidden;animation:up .3s ease both;box-shadow:0 10px 26px -14px var(--glow)}',
    '.ask:before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:linear-gradient(#4f8cff,#9b6bff,#ff6fae)}',
    '.ask>svg{flex:none;color:var(--ac)}',
    '.btn{border:0;border-radius:9px;padding:7px 13px;font-weight:650;font-size:12.5px;cursor:pointer;transition:filter .2s,transform .15s}',
    '.btn:hover{filter:brightness(1.15);transform:translateY(-1px)}',
    '.btn:active{transform:scale(.95)}',
    '.btn.grad{color:#fff;box-shadow:0 6px 16px -6px rgba(130,100,255,.9)}',
    '.btn.ghost{background:var(--hov);color:var(--fg)}',
    '.btn.danger{background:rgba(255,90,110,.13);color:var(--er)}',
    '.vr{display:flex;align-items:center;justify-content:space-between;gap:10px;padding-top:4px}',
    '.live{display:inline-flex;align-items:center;gap:6px;height:27px;padding:0 8px 0 10px;margin-left:4px;border-radius:999px;border:1px solid rgba(255,90,110,.4);background:rgba(255,90,110,.12);color:var(--er);font-size:11.5px;font-weight:700;cursor:pointer}',
    '.live[hidden]{display:none}',
    '.live i{width:7px;height:7px;border-radius:50%;background:var(--er);box-shadow:0 0 8px var(--er);animation:pl 1.6s infinite}',
    '@keyframes pl{50%{opacity:.3}}',
    '.live svg{width:11px;height:11px}',
    '.hl{position:fixed;display:none;pointer-events:none;z-index:2147483646;border:2px solid #8f8cff;border-radius:10px;box-shadow:0 0 0 4px rgba(140,130,255,.25),0 0 32px rgba(140,130,255,.6);transition:left .25s,top .25s,width .25s,height .25s;animation:pl 1.2s infinite}',
    '.ask{flex-wrap:wrap}','.ask .acts{display:flex;gap:6px;flex:none;margin-left:auto}',
    '.ask .dsc{flex:1 1 200px;min-width:0;overflow-wrap:anywhere}',
    '.ask .dsc b{font-weight:650}',
    // lightbox
    '.lb{position:fixed;inset:0;z-index:2147483647;background:rgba(5,5,12,.78);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);display:grid;place-items:center;cursor:zoom-out;animation:fd .2s ease}',
    '@keyframes fd{from{opacity:0}}',
    '.lb img{max-width:92vw;max-height:92vh;border-radius:16px;box-shadow:0 30px 80px rgba(0,0,0,.6);animation:pop .3s cubic-bezier(.2,1.1,.3,1)}',
    '@media (prefers-reduced-motion:reduce){*,:before,:after{animation:none!important;transition:none!important}}'

  ].join('\n');

  // ---------- build UI (shadow DOM keeps site CSS out) ----------
  var host = E('div', { id: 'gq-host' });
  host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;top:0;left:0;width:0;height:0';
  var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
  // Constructable stylesheets aren't blocked by a site's Content Security Policy; <style> tags can be.
  var styled = false;
  try {
    if (root.adoptedStyleSheets !== undefined && W.CSSStyleSheet && CSSStyleSheet.prototype.replaceSync) {
      var sheet = new CSSStyleSheet(); sheet.replaceSync(CSS);
      root.adoptedStyleSheets = [sheet]; styled = true;
    }
  } catch (e) {}
  if (!styled) root.appendChild(E('style', { textContent: CSS }));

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
  var header = E('div', { className: 'hd' }, [logo(), tip(E('div', { className: 'tb' }, [E('span', { className: 'ti gt' }, ['Gemini']), E('span', { className: 'cn' }, [E('i'), 'Connected'])]), 'You\u2019re connected to Google Gemini.', 'Connected'), modelPill, E('span', { className: 'sp' }), newBtn, setBtn, minBtn, xBtn]);

  var remRow, ctlRow, themeRow, persistRow;
  var resetBtn = E('button', { className: 'btn danger', type: 'button', textContent: 'Reset this site' });
  resetBtn.title = 'Clear the chat, settings, size and position saved for this site';
  var resetArm = 0;
  on(resetBtn, 'click', function () {
    if (!resetArm) {                                   // first click arms it, second click resets
      resetBtn.textContent = 'Click again to reset';
      resetArm = setTimeout(function () { resetArm = 0; resetBtn.textContent = 'Reset this site'; }, 3000);
      return;
    }
    clearTimeout(resetArm); resetArm = 0; resetBtn.textContent = 'Reset this site';
    resetSite();
  });
  function toggleRow(label, checked, onChange) {
    var cb = E('input', { type: 'checkbox', checked: checked });
    on(cb, 'change', function () { onChange(cb.checked); });
    var row = E('label', { className: 'sw' }, [E('span', null, [label]), cb, E('span', { className: 'tog' })]);
    row.cb = cb; return row;
  }
  var sysIn = E('textarea', { value: S.sys, placeholder: 'e.g. Answer briefly. I write Luau for Roblox.' });
  on(sysIn, 'input', function () { S.sys = sysIn.value; saveS(); });
  var setPanel = E('div', { className: 'set' }, [E('div', null, [E('div', { className: 'sin' }, [
    E('div', { className: 'lbl' }, ['Custom instructions']), sysIn,
    remRow = toggleRow('Remember chat on this site', S.remember, function (v) { S.remember = v; saveS(); persist(); }),
    ctlRow = toggleRow('Let Gemini use this page (asks first)', S.control, function (v) { S.control = v; saveS(); }),
    persistRow = toggleRow('Stay open when the page changes', S.persist, function (v) { S.persist = v; saveS(); if (v) startPersist(); }),
    themeRow = toggleRow('Light theme', S.theme === 'light', function (v) { S.theme = v ? 'light' : 'dark'; panel.classList.remove('dark', 'light'); panel.classList.add(S.theme); saveS(); }),
    E('div', { className: 'vr' }, [E('span', { className: 'lbl', style: 'text-transform:none;letter-spacing:0;font-weight:500' }, ['Version ' + VERSION]), resetBtn])
  ])])]);

  var log = E('div', { className: 'log' });
  var input = E('textarea', { rows: 1, placeholder: 'Message Gemini' });
  var chips = E('div', { className: 'chips' });
  var fileIn = E('input', { type: 'file', accept: 'image/*', multiple: true, style: 'display:none' });
  var toolsBtn = ibtn('eye', S.tools ? 'Screen reading on' : 'Screen reading off', S.tools ? 'on' : '');
  var mathBtn = ibtn('sigma', 'Help with this MATHia problem', 'mth');
  mathBtn.hidden = true;
  var clipBtn = ibtn('clip', 'Attach image');
  var camBtn = ibtn('camera', 'Screenshot this tab');
  var livePill = E('button', { className: 'live', type: 'button', title: 'Stop sharing your screen', hidden: true }, [E('i'), 'Sharing', icon('x', 11)]);
  var goBtn = E('button', { className: 'go grad', type: 'button', title: 'Send' }, [icon('up', 17)]);
  goBtn.setAttribute('aria-label', 'Send');
  var comp = E('div', { className: 'comp' }, [chips, input, E('div', { className: 'bar' }, [toolsBtn, mathBtn, clipBtn, camBtn, livePill, E('span', { className: 'sp' }), goBtn])]);
  var body = E('div', { className: 'bd' }, [setPanel, log, E('div', { className: 'ft' }, [comp, fileIn])]);
  var panel = E('div', { className: 'p ' + S.theme }, [header, body]);
  root.appendChild(panel);
  D.documentElement.appendChild(host);

  // ---------- position / size ----------
  var pos = SOLO ? null : load('pos', null), size = SOLO ? null : load('size', null);
  if (SOLO) { panel.classList.add('solo'); minBtn.hidden = true; xBtn.hidden = true; D.title = 'Gemini'; }
  function place(x, y) {
    x = Math.min(Math.max(0, x), Math.max(0, W.innerWidth - 120));
    y = Math.min(Math.max(0, y), Math.max(0, W.innerHeight - 48));
    panel.style.left = x + 'px'; panel.style.top = y + 'px'; panel.style.right = 'auto'; panel.style.bottom = 'auto';
  }
  if (size && (size.w < 360 || size.h < 300)) size = null;   // ignore bad saved sizes from older versions
  if (size) { panel.style.width = Math.min(size.w, W.innerWidth - 16) + 'px'; panel.style.height = Math.min(size.h, W.innerHeight - 16) + 'px'; }
  if (pos) place(pos.x, pos.y); else { panel.style.right = '20px'; panel.style.bottom = '20px'; }
  if (W.ResizeObserver) {
    var rsT;
    new ResizeObserver(function () {
      if (panel.classList.contains('min') || host.style.display === 'none' || !panel.offsetWidth) return;   // hidden = size 0, don't save that
      clearTimeout(rsT);
      rsT = setTimeout(function () {
        if (panel.classList.contains('min') || host.style.display === 'none' || panel.offsetWidth < 320) return;
        save('size', { w: panel.offsetWidth, h: panel.offsetHeight });
      }, 300);
    }).observe(panel);
  }
  // ---------- resize from any edge or corner ----------
  var MIN_W = 320, MIN_H = 240;
  ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].forEach(function (dir) {
    var hnd = E('div', { className: 'rz ' + dir });
    panel.appendChild(hnd);
    on(hnd, 'pointerdown', function (e) {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      var r = panel.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
      place(r.left, r.top);                       // switch to left/top anchoring while resizing
      panel.style.width = r.width + 'px'; panel.style.height = r.height + 'px';
      panel.classList.add('rsz');
      hnd.setPointerCapture(e.pointerId);
      function mv(ev) {
        var dx = ev.clientX - sx, dy = ev.clientY - sy, L = r.left, T = r.top, Wd = r.width, Ht = r.height;
        if (dir.indexOf('e') >= 0) Wd = r.width + dx;
        if (dir.indexOf('s') >= 0) Ht = r.height + dy;
        if (dir.indexOf('w') >= 0) { Wd = r.width - dx; L = r.left + dx; }
        if (dir.indexOf('n') >= 0) { Ht = r.height - dy; T = r.top + dy; }
        var maxW = W.innerWidth - 8, maxH = W.innerHeight - 8;
        if (Wd < MIN_W) { if (dir.indexOf('w') >= 0) L -= MIN_W - Wd; Wd = MIN_W; }
        if (Ht < MIN_H) { if (dir.indexOf('n') >= 0) T -= MIN_H - Ht; Ht = MIN_H; }
        Wd = Math.min(Wd, maxW); Ht = Math.min(Ht, maxH);
        L = Math.max(0, Math.min(L, W.innerWidth - Wd)); T = Math.max(0, Math.min(T, W.innerHeight - Ht));
        panel.style.width = Wd + 'px'; panel.style.height = Ht + 'px';
        panel.style.left = L + 'px'; panel.style.top = T + 'px';
      }
      function up() {
        hnd.removeEventListener('pointermove', mv); hnd.removeEventListener('pointerup', up); hnd.removeEventListener('pointercancel', up);
        panel.classList.remove('rsz');
        var rr = panel.getBoundingClientRect();
        save('pos', { x: rr.left, y: rr.top }); save('size', { w: rr.width, h: rr.height });
      }
      on(hnd, 'pointermove', mv); on(hnd, 'pointerup', up); on(hnd, 'pointercancel', up);
    });
  });
  // never open as a tiny box, whatever caused it
  function ensureSize() {
    if (panel.classList.contains('min') || host.style.display === 'none') return;
    if (panel.offsetWidth < MIN_W - 10 || panel.offsetHeight < MIN_H - 10) {
      panel.style.width = Math.min(440, W.innerWidth - 16) + 'px'; panel.style.height = Math.min(600, W.innerHeight - 16) + 'px';
    }
  }
  ensureSize();

  // ---------- hover info boxes ----------
  tip(newBtn, 'Clear this conversation and start a fresh one.');
  tip(setBtn, 'Custom instructions, theme, and what Gemini is allowed to do on this page.');
  tip(minBtn, function () { return panel.classList.contains('min') ? 'Expand the chat back to full size.' : 'Shrink the chat to just its title bar. Double-clicking the bar does this too.'; });
  tip(xBtn, 'Hide the panel. Your chat is kept \u2014 press Alt+G or run the bookmark to bring it back.');
  tip(modelSel, 'Which Gemini model answers. Auto starts with the lightest one and moves up if it\u2019s busy.');
  tip(toolsBtn, function () { return S.tools ? 'Gemini can read this page, your highlighted text and your screen. Click to turn it off.' : 'Gemini only sees what you type and attach. Click to let it read the page.'; });
  tip(mathBtn, 'Gemini reads the MATHia problem on screen and walks you through each answer.');
  tip(clipBtn, 'Attach images from your computer. You can also paste or drag them in.');
  tip(camBtn, 'Screenshot this tab and attach it. Asks to share your screen the first time.');
  tip(livePill, 'Gemini can see this tab right now. Click to stop sharing.');
  tip(goBtn, function () { return busy ? 'Stop the reply that\u2019s being written.' : 'Send your message (Enter). Shift+Enter starts a new line.'; });
  tip(resetBtn, 'Erase this site\u2019s saved chat, settings, size and position. Click twice to confirm.');

  var tipBox = E('div', { className: 'tip', role: 'tooltip' }, [E('b'), E('span')]), tipEl = null, tipT = 0;
  root.appendChild(tipBox);
  function hideTip() { clearTimeout(tipT); tipT = 0; tipEl = null; tipBox.style.display = 'none'; }
  function showTip() {
    if (!tipEl || !tipEl.isConnected || host.style.display === 'none') return hideTip();
    var t = tipEl.getAttribute('title');                 // code may have changed the label since
    if (t) { tipEl.setAttribute('data-tn', t); tipEl.removeAttribute('title'); }
    var d = TIPS.get(tipEl); if (typeof d === 'function') d = d();
    tipBox.className = 'tip ' + S.theme;
    tipBox.firstChild.textContent = tipEl.getAttribute('data-tn') || '';
    tipBox.lastChild.textContent = d || '';
    tipBox.style.display = 'block'; tipBox.style.left = '0px'; tipBox.style.top = '0px';
    var r = tipEl.getBoundingClientRect(), tw = tipBox.offsetWidth, th = tipBox.offsetHeight;
    var x = Math.max(6, Math.min(r.left + r.width / 2 - tw / 2, W.innerWidth - tw - 6));
    var y = r.bottom + 8; if (y + th > W.innerHeight - 6) y = Math.max(6, r.top - th - 8);
    tipBox.style.left = x + 'px'; tipBox.style.top = y + 'px';
  }
  on(root, 'pointerover', function (e) {
    if (e.pointerType === 'touch') return;
    var el = e.target.closest && e.target.closest('[title],[data-tn]');
    if (el === tipEl) return;
    hideTip();
    if (!el || el.closest('.tip')) return;
    var t = el.getAttribute('title'); if (t) { el.setAttribute('data-tn', t); el.removeAttribute('title'); }
    tipEl = el; tipT = setTimeout(showTip, 350);
  });
  on(root, 'pointerout', function (e) { if (tipEl && !(e.relatedTarget && tipEl.contains(e.relatedTarget))) hideTip(); });
  on(root, 'pointerdown', hideTip, true);
  on(root, 'keydown', hideTip, true);

  on(header, 'pointerdown', function (e) {
    if (SOLO) return;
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
  on(header, 'dblclick', function (e) { if (!SOLO && !e.target.closest('button,select')) toggleMin(); });

  // ---------- reset everything saved for this site ----------
  function resetSite() {
    if (busy && ctrl) { var c = ctrl; ctrl = null; setBusy(false); c.abort(); }
    stopShare();
    ['settings', 'hist', 'pos', 'size'].forEach(function (k) { try { if (LS) LS.removeItem('gq_' + k); } catch (e) {} });
    S = { model: 'auto', sys: '', theme: 'dark', remember: true, tools: true, control: true, persist: true };
    H = []; allowAll = false; pendingImgs = []; selText = ''; lastPrompt = '';
    sysIn.value = ''; remRow.cb.checked = true; ctlRow.cb.checked = true; persistRow.cb.checked = true; themeRow.cb.checked = false;
    panel.classList.remove('light'); panel.classList.add('dark');
    toolsBtn.classList.add('on'); toolsBtn.title = 'Screen reading on'; toolsBtn.setAttribute('aria-label', toolsBtn.title);
    fillModels();
    ['width', 'height', 'left', 'top'].forEach(function (k) { panel.style[k] = ''; });
    panel.style.right = '20px'; panel.style.bottom = '20px';
    if (panel.classList.contains('min')) toggleMin();
    setPanel.classList.remove('on'); setBtn.classList.remove('on');
    input.value = ''; autoGrow(); renderChips(); renderAll();
    input.focus();
  }

  // ---------- show / hide ----------
  function toggleMin() {
    var m = panel.classList.toggle('min');
    setIcon(minBtn, m ? 'restore' : 'minus');
    minBtn.title = m ? 'Restore' : 'Minimize';
    if (!m) { input.focus(); scrollDown(true); }
  }
  function show() { host.style.display = ''; if (panel.classList.contains('min')) toggleMin(); ensureSize(); input.focus(); }
  function hide() { if (!SOLO) host.style.display = 'none'; }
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
    H = []; allowAll = false; persist(); renderAll(); input.focus();
  });
  on(toolsBtn, 'click', function () {
    S.tools = !S.tools; saveS();
    toolsBtn.classList.toggle('on', S.tools);
    toolsBtn.title = S.tools ? 'Screen reading on' : 'Screen reading off';
    toolsBtn.setAttribute('aria-label', toolsBtn.title);
    if (!S.tools) stopShare();
  });
  on(livePill, 'click', stopShare);
  on(clipBtn, 'click', function () { fileIn.click(); });
  on(fileIn, 'change', function () { addFiles(fileIn.files); fileIn.value = ''; });
  on(camBtn, 'click', captureTab);
  function askMathia() { if (busy) return; input.value = 'Help me with this MATHia problem.'; autoGrow(); send(); }
  on(mathBtn, 'click', askMathia);
  function updateMathia() {
    var m = isMathia();
    mathBtn.hidden = !m;
    if (!H.length && !busy) renderAll();
  }

  on(D, 'keydown', function (e) { if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyG') { e.preventDefault(); toggle(); } }, true);
  on(D, 'mouseup', function (e) {
    if (host.style.display === 'none' || e.composedPath().indexOf(host) >= 0) return;
    setTimeout(function () { var s = String(W.getSelection()).trim(); if (s) { pageSel = s.slice(0, 20000); setSel(s); } }, 0);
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

  // ---------- live screen share (asked once, then reused) ----------
  // Must be called directly from a click: browsers only allow screen sharing after a user action.
  function startShare() {
    if (screen.stream) return Promise.resolve();
    var md = navigator.mediaDevices;
    if (!md || !md.getDisplayMedia) return Promise.reject(new Error('Screen capture isn’t available on this page.'));
    return md.getDisplayMedia({ video: { displaySurface: 'browser', frameRate: 5 }, audio: false, preferCurrentTab: !SOLO, selfBrowserSurface: SOLO ? 'exclude' : 'include' })
      .then(function (stream) {
        var v = E('video'); v.muted = true; v.playsInline = true; v.srcObject = stream;
        return v.play().then(function () {
          screen.stream = stream; screen.video = v;
          stream.getVideoTracks().forEach(function (t) { t.addEventListener('ended', stopShare); });
          livePill.hidden = false;
        }, function (e) { stream.getTracks().forEach(function (t) { t.stop(); }); throw e; });
      });
  }
  function stopShare() {
    if (screen.stream) screen.stream.getTracks().forEach(function (t) { t.stop(); });
    screen.stream = null; screen.video = null; livePill.hidden = true;
  }
  function grabFrame() {
    var v = screen.video;
    if (!v) return Promise.reject(new Error('Screen sharing is off.'));
    if (!SOLO) host.style.visibility = 'hidden';    // keep the chat out of the picture
    return new Promise(function (r) { setTimeout(r, SOLO ? 0 : 220); }).then(function () {
      var sc = Math.min(1, MAX_SIDE / Math.max(v.videoWidth, v.videoHeight));
      var cv = E('canvas'); cv.width = Math.round(v.videoWidth * sc); cv.height = Math.round(v.videoHeight * sc);
      cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
      host.style.visibility = '';
      lastShot = { w: cv.width, h: cv.height, vw: W.innerWidth, vh: W.innerHeight };
      return canvasToImg(cv);
    }, function (e) { host.style.visibility = ''; throw e; });
  }
  function captureTab() {
    startShare().then(grabFrame).then(function (im) { pendingImgs.push(im); renderChips(); input.focus(); })
      .catch(function (e) { host.style.visibility = ''; if (e && e.name !== 'NotAllowedError' && e.name !== 'AbortError') note(e.message || String(e)); });
  }

  // ---------- page reading ----------
  function visibleText() {
    var out = [], n = 0, vw = W.innerWidth, vh = W.innerHeight, lastEl = null, ok = false, node, cur = '';
    var pd = PD(); if (!pd) return '(the page is on another site, so its text can\u2019t be read; use look_at_screen)';
    var tw = pd.createTreeWalker(pd.body || pd.documentElement, NodeFilter.SHOW_TEXT, null);
    while ((node = tw.nextNode())) {
      var el = node.parentElement, t = node.nodeValue;
      if (!el || !t.trim() || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName)) continue;
      if (el !== lastEl) {
        lastEl = el;
        var r = el.getBoundingClientRect(), cs;
        ok = r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw &&
          (cs = winOf(el).getComputedStyle(el)).visibility !== 'hidden' && cs.opacity !== '0';
        if (cur) { out.push(cur); cur = ''; }
      }
      if (!ok) continue;
      t = t.replace(/\s+/g, ' ').trim();
      cur += (cur ? ' ' : '') + t; n += t.length;
      if (n > 20000) break;
    }
    if (cur) out.push(cur);
    return out.join('\n');
  }
  // Google Docs draws the document on a canvas, so its text isn't in the page. Ask Docs for a plain-text export instead.
  function gdocsText() {
    var m = /\/document\/(?:u\/\d+\/)?d\/([\w-]+)/.exec(pageURL()); if (!m) return Promise.resolve('');
    var w = PW() || W, f = (w.fetch && w.fetch.bind(w)) || nativeFetch;
    return f(w.location.origin + '/document/d/' + m[1] + '/export?format=txt', { credentials: 'include' })
      .then(function (r) { return r.ok ? r.text() : ''; })
      .then(function (t) { return t.replace(/^\uFEFF/, '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').slice(0, 60000); })
      .catch(function () { return ''; });
  }
  function fullText() { var pd = PD(); if (!pd) return '(the page is on another site, so its text can\u2019t be read; use look_at_screen)'; return ((pd.body && pd.body.innerText) || '').replace(/\n{3,}/g, '\n\n').slice(0, 40000); }

  function askScreen(col, before, signal) {
    return new Promise(function (res) {
      var allow = tip(E('button', { className: 'btn grad', type: 'button', textContent: 'Allow' }), 'Share this tab so Gemini can see it. Stays on until you stop it.', 'Share screen');
      var no = tip(E('button', { className: 'btn ghost', type: 'button', textContent: 'Not now' }), 'Don\u2019t share. Gemini will answer from the page text instead.');
      var card = E('div', { className: 'ask' }, [icon('monitor', 16), E('span', null, ['Gemini wants to see your screen']), E('span', { className: 'sp' }), no, allow]);
      col.insertBefore(card, before); scrollDown(true);
      function done(v) { card.remove(); res(v); }
      on(allow, 'click', function () { startShare().then(function () { done(true); }, function () { done(false); }); });
      on(no, 'click', function () { done(false); });
      signal.addEventListener('abort', function () { done(false); });
    });
  }

  // Runs one tool call. Resolves to { response, image? }.
  function runTool(call, col, before, signal) {
    var fc = call.functionCall, args = fc.args || {};
    if (fc.name === 'read_page') {
      var full = args.scope === 'full';
      if (isGDocs()) return gdocsText().then(function (t) {
        return { response: { title: pageTitle(), url: pageURL(), scope: 'full', source: 'Google Docs text export (the whole document; Docs does not expose what is on screen)',
          text: t || '(could not read this Google Doc as text; use look_at_screen)' } };
      });
      return Promise.resolve({ response: { title: pageTitle(), url: pageURL(), scope: full ? 'full' : 'visible', text: (full ? fullText() : visibleText()) || '(no readable text)' } });
    }
    if (fc.name === 'get_selection') {
      var s = pageSelection() || pageSel;
      return Promise.resolve({ response: { text: s || '(nothing is highlighted)' } });
    }
    if (fc.name === 'look_at_screen') {
      var ready = screen.stream ? Promise.resolve(true) : askScreen(col, before, signal);
      return ready.then(function (yes) {
        if (!yes) return { response: { error: 'The user did not allow screen access. Use read_page instead, or answer without it.' }, label: 'Screen access declined' };
        return grabFrame().then(function (im) { return { response: { ok: true, width: lastShot.w, height: lastShot.h, note: 'The screenshot is attached after this result. Use these pixel coordinates with click_at.' }, image: im }; });
      }).catch(function (e) { return { response: { error: String(e.message || e) } }; });
    }
    if (fc.name === 'list_elements') return Promise.resolve({ response: { url: pageURL(), elements: listElements() } });
    if (fc.name === 'read_mathia') { try { return Promise.resolve({ response: readMathia() }); } catch (e) { return Promise.resolve({ response: { error: 'Could not read the problem (' + (e.message || e) + '). Use read_page or look_at_screen.' } }); } }
    if (/^(click|click_at|type_text|select_option|press_key|scroll|read_code)$/.test(fc.name)) return act(fc.name, args, col, before, signal);
    return Promise.resolve({ response: { error: 'Unknown tool: ' + fc.name } });
  }

  function toolChip(box, name, done, img) {
    var L = TOOL_LABEL[name] || ['monitor', name, name];
    var c = E('div', { className: 'tc' + (done ? '' : ' run') }, [icon(L[0]), E('span', null, [done ? L[2] : L[1]])]);
    c.finish = function (im, label) {
      c.classList.remove('run'); c.lastChild.textContent = label || L[2];
      if (im) { c.classList.add('pic'); tip(c, 'Open the screenshot Gemini looked at.', 'View screenshot'); on(c, 'click', function () { lightbox(im.url); }); }
    };
    if (done) c.finish(img, typeof done === 'string' ? done : null);
    box.appendChild(c);
    return c;
  }

  function lightbox(src) {
    var lb = E('div', { className: 'lb' }, [E('img', { src: src })]);
    on(lb, 'click', function () { lb.remove(); });
    root.appendChild(lb);
  }

  // ---------- stay open across page changes ----------
  // The site is reopened inside a full-screen same-origin frame; links, redirects and form posts then
  // only change the frame, so this script (and the chat) keeps running on top.
  var frameEl = null, frameLoads = 0, navigating = false;
  function PD() {                       // the page's document (null if the frame is on another site)
    if (!frameEl) return D;
    try { var d = frameEl.contentDocument; if (d && d.documentElement) return d; } catch (e) {}
    return null;
  }
  function PW() { if (!frameEl) return W; try { var w = frameEl.contentWindow; void w.document; return w; } catch (e) { return null; } }
  function pageTitle() { var d = PD(); return (d ? d.title : D.title) || '(untitled)'; }
  function pageURL() { var w = PW(); try { return w ? w.location.href : '(a page on another site)'; } catch (e) { return '(a page on another site)'; } }
  function pageSelection() { var w = PW(); try { return w && w.getSelection ? String(w.getSelection()).trim() : ''; } catch (e) { return ''; } }

  function onFrameLoad() {
    frameLoads++; navigating = false;
    var d = PD(), w = PW();
    if (!d || !w) { D.title = 'Another site'; return; }
    try { if (w.location.href !== 'about:blank') history.replaceState(history.state, '', w.location.href); } catch (e) {}
    D.title = d.title || D.title;
    try {
      new (w.MutationObserver)(function () { D.title = d.title || D.title; }).observe(d.querySelector('title') || d.head || d.documentElement, { childList: true, subtree: true, characterData: true });
    } catch (e) {}
    w.addEventListener('beforeunload', function () { navigating = true; });
    w.addEventListener('pagehide', function () { navigating = true; });
    // links/forms that would replace the whole tab now stay inside the frame
    function retarget(e) { var t = e.target && e.target.closest && e.target.closest('a[target],form[target]'); if (t && /^_(top|parent)$/i.test(t.getAttribute('target'))) t.setAttribute('target', '_self'); }
    d.addEventListener('click', retarget, true); d.addEventListener('submit', retarget, true);
    d.addEventListener('mouseup', function () { setTimeout(function () { var s = pageSelection(); if (s && host.style.display !== 'none') { pageSel = s.slice(0, 20000); setSel(s); } }, 0); }, true);
    d.addEventListener('keydown', function (e) { if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyG') { e.preventDefault(); toggle(); } }, true);
    updateMathia();
  }

  function enterFrameMode() {
    if (frameEl) return Promise.resolve(true);
    if (W.top !== W || !/^https?:/.test(location.protocol)) return Promise.resolve(false);
    var f = E('iframe');
    f.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;border:0;margin:0;padding:0;z-index:2147483646;background:#fff;display:block';
    f.setAttribute('allow', 'clipboard-read; clipboard-write; fullscreen; autoplay; microphone; camera; display-capture; geolocation');
    f.src = location.href;
    D.documentElement.appendChild(f);
    return new Promise(function (res) {
      var t = setTimeout(function () { done(false); }, 20000), settled = false;
      function first() { f.removeEventListener('load', first); clearTimeout(t); var ok = false; try { ok = !!(f.contentDocument && f.contentDocument.body && f.contentWindow.location.href !== 'about:blank'); } catch (e) {} done(ok); }
      f.addEventListener('load', first);
      function done(ok) {
        if (settled) return; settled = true;
        if (!ok) { f.remove(); return res(false); }      // the site refuses to be framed
        frameEl = f;
        var nb = D.createElement('body'); nb.style.cssText = 'margin:0;overflow:hidden';
        if (D.body) D.body.replaceWith(nb); else D.documentElement.appendChild(nb);   // stop the old copy of the page
        D.documentElement.style.overflow = 'hidden';
        onFrameLoad(); f.addEventListener('load', onFrameLoad);
        elMap = [];
        res(true);
      }
    });
  }
  // after an action, wait for any page change in the frame to finish loading
  function settle() {
    return wait(600).then(function () {
      if (!frameEl || !navigating) return;
      return new Promise(function (r) {
        var t = setTimeout(r, 15000);
        frameEl.addEventListener('load', function l() { frameEl.removeEventListener('load', l); clearTimeout(t); setTimeout(r, 500); });
      });
    });
  }
  function startPersist() {
    if (SOLO || !S.persist || frameEl || W.top !== W) return;
    enterFrameMode().then(function (ok) {
      if (!ok) { S.persist = false; saveS(); if (persistRow) persistRow.cb.checked = false; note('This site doesn’t allow the chat to stay open across pages, so it will close if the page changes.'); }
    });
  }

  // ---------- page control (every action needs approval) ----------
  var elMap = [], allowAll = false, lastTarget = null, lastShot = null;
  var hlBox = E('div', { className: 'hl' });
  root.appendChild(hlBox);
  var EDITOR_SEL = '.monaco-editor, .CodeMirror, .cm-editor, .ace_editor';

  function winOf(el) { return (el.ownerDocument && el.ownerDocument.defaultView) || W; }
  // element rect in top-window coordinates (works inside same-origin iframes)
  function absRect(el) {
    var r = el.getBoundingClientRect(), x = r.left, y = r.top, w = winOf(el);
    while (w && w !== W) {
      var fe; try { fe = w.frameElement; } catch (e) { fe = null; }
      if (!fe) break;
      var fr = fe.getBoundingClientRect(); x += fr.left + fe.clientLeft; y += fr.top + fe.clientTop;
      w = winOf(fe);
    }
    return { left: x, top: y, width: r.width, height: r.height, right: x + r.width, bottom: y + r.height };
  }
  function docs() {
    var first = PD(), out = first ? [first] : [];
    for (var i = 0; i < out.length && out.length < 12; i++) {
      var fr = out[i].querySelectorAll('iframe,frame');
      for (var j = 0; j < fr.length; j++) { try { var d = fr[j].contentDocument; if (d && d.body && inView(fr[j])) out.push(d); } catch (e) {} }
    }
    return out;
  }
  function highlightEl(el) {
    if (!el || !el.isConnected) { hlBox.style.display = 'none'; return; }
    var r = absRect(el);
    hlBox.style.display = 'block';
    hlBox.style.left = (r.left - 4) + 'px'; hlBox.style.top = (r.top - 4) + 'px';
    hlBox.style.width = (r.width + 8) + 'px'; hlBox.style.height = (r.height + 8) + 'px';
  }
  function inView(el) { var r = absRect(el); return r.bottom > 0 && r.right > 0 && r.top < W.innerHeight && r.left < W.innerWidth; }
  function bringIntoView(el) { if (!inView(el)) el.scrollIntoView({ block: 'center', inline: 'nearest' }); }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  // ---- code editors: drive them through their own APIs ----
  function editorAPI(c) {
    var w = winOf(c), ed, view, ta;
    if (c.classList.contains('CodeMirror') && c.CodeMirror) {
      var cm = c.CodeMirror;
      return { kind: 'CodeMirror', get: function () { return cm.getValue(); }, set: function (t) { cm.setValue(t); }, insert: function (t) { cm.replaceSelection(t); }, focus: function () { cm.focus(); } };
    }
    if (c.classList.contains('ace_editor')) {
      ed = (c.env && c.env.editor) || (w.ace && w.ace.edit ? (function () { try { return w.ace.edit(c); } catch (e) { return null; } })() : null);
      if (ed) return { kind: 'Ace', get: function () { return ed.getValue(); }, set: function (t) { ed.setValue(t, 1); }, insert: function (t) { ed.insert(t); }, focus: function () { ed.focus(); } };
    }
    if (c.classList.contains('monaco-editor')) {
      var m = w.monaco, eds = m && m.editor && m.editor.getEditors ? m.editor.getEditors() : [];
      ed = eds.filter(function (e) { var n = e.getDomNode && e.getDomNode(); return n && (n === c || c.contains(n) || n.contains(c)); })[0];
      if (ed) return { kind: 'Monaco',
        get: function () { return ed.getValue(); },
        set: function (t) { ed.pushUndoStop(); ed.executeEdits('gemini', [{ range: ed.getModel().getFullModelRange(), text: t, forceMoveMarkers: true }]); ed.pushUndoStop(); },
        insert: function (t) { ed.executeEdits('gemini', [{ range: ed.getSelection(), text: t, forceMoveMarkers: true }]); },
        focus: function () { ed.focus(); } };
      ta = c.querySelector('textarea');
      if (ta) return { kind: 'Monaco', get: function () { var v = c.querySelector('.view-lines'); return v ? v.innerText : ''; }, set: null,
        insert: function (t) { ta.focus(); insertText(ta, t); }, focus: function () { ta.focus(); } };
    }
    if (c.classList.contains('cm-editor')) {
      var content = c.querySelector('.cm-content');
      view = content && ((content.cmView && content.cmView.view) || (content.cmTile && content.cmTile.view));
      if (view && view.dispatch) return { kind: 'CodeMirror',
        get: function () { return view.state.doc.toString(); },
        set: function (t) { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: t } }); },
        insert: function (t) { view.dispatch(view.state.replaceSelection(t)); },
        focus: function () { view.focus(); } };
      if (content) return { kind: 'CodeMirror', get: function () { return content.innerText; },
        set: function (t) { content.focus(); winOf(c).document.execCommand('selectAll', false, null); insertText(content, t); },
        insert: function (t) { content.focus(); insertText(content, t); }, focus: function () { content.focus(); } };
    }
    return null;
  }
  function isEditor(el) { return el && el.matches && el.matches(EDITOR_SEL); }
  function insertText(el, t) {
    var d = el.ownerDocument;
    var ok = false; try { ok = d.execCommand('insertText', false, t); } catch (e) {}
    return ok;
  }

  function labelOf(el) {
    var t = el.getAttribute('aria-label') || (el.labels && el.labels[0] && el.labels[0].innerText) || '';
    if (!t && el.tagName !== 'SELECT' && !isEditor(el)) t = el.innerText || '';
    if (!t) t = el.getAttribute('placeholder') || el.title || el.getAttribute('alt') || '';
    if (!t && el.tagName === 'INPUT' && /submit|button|reset/.test(el.type)) t = el.value;
    if (!t) { var img = el.querySelector && el.querySelector('img[alt],svg[aria-label],[aria-label]'); if (img) t = img.getAttribute('alt') || img.getAttribute('aria-label'); }
    if (!t) t = el.name || el.id || (typeof el.className === 'string' ? el.className.split(' ')[0] : '') || '';
    return t.replace(/\s+/g, ' ').trim().slice(0, 80);
  }
  function kindOf(el) {
    if (isEditor(el)) return 'code editor';
    var tag = el.tagName, role = el.getAttribute('role'), type = (el.getAttribute('type') || 'text').toLowerCase();
    if (tag === 'A') return 'link';
    if (tag === 'BUTTON' || role === 'button' || tag === 'SUMMARY') return 'button';
    if (tag === 'SELECT') return 'dropdown';
    if (tag === 'TEXTAREA' || el.isContentEditable) return 'text box';
    if (tag === 'INPUT') return /checkbox|radio/.test(type) ? type : /submit|button|reset/.test(type) ? 'button' : type + ' field';
    if (el.__gqClick || el.hasAttribute('onclick')) return 'clickable';
    return role || tag.toLowerCase();
  }
  function isSecret(el) {
    if (isEditor(el)) return false;
    var ac = (el.getAttribute('autocomplete') || '').toLowerCase(), nm = ((el.name || '') + ' ' + (el.id || '')).toLowerCase();
    return el.type === 'password' || /cc-|card|current-password|new-password|one-time-code/.test(ac) || /passw|cvv|cvc|card.?num|ssn/.test(nm);
  }
  function visibleEl(el) {
    if (el.disabled || !inView(el)) return false;
    var r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false;
    var cs = winOf(el).getComputedStyle(el); return cs.visibility !== 'hidden' && cs.opacity !== '0';
  }
  var CTRL_SEL = 'a[href],button,input:not([type=hidden]),textarea,select,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=option],[role=switch],[role=combobox],[role=textbox],[contenteditable=""],[contenteditable=true],[onclick]';

  function listElements() {
    elMap = [];
    var lines = [], seen = new Set();
    function add(el) {
      if (seen.has(el) || elMap.length >= 160) return;
      seen.add(el);
      var id = elMap.push(el) - 1, kind = kindOf(el), extra = '';
      if (kind === 'code editor') {
        var api = editorAPI(el), code = api ? api.get() : '';
        extra = (api ? api.kind : 'editor') + ', ' + code.split('\n').length + ' lines; use read_code to read it';
      } else if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        if (/checkbox|radio/.test(el.type)) extra = el.checked ? 'checked' : 'unchecked';
        else if (el.value) extra = 'value: ' + (isSecret(el) ? '(hidden)' : JSON.stringify(el.value.slice(0, 60)));
      } else if (el.tagName === 'SELECT') {
        extra = 'selected: ' + JSON.stringify((el.options[el.selectedIndex] || {}).text || '') + ', options: ' +
          Array.prototype.slice.call(el.options, 0, 12).map(function (o) { return JSON.stringify(o.text.trim()); }).join(', ');
      } else if (el.tagName === 'A') extra = (el.getAttribute('href') || '').slice(0, 80);
      if (winOf(el) !== (PW() || W)) extra += (extra ? '; ' : '') + 'inside a frame';
      lines.push('[' + id + '] ' + kind + ' ' + JSON.stringify(labelOf(el)) + (extra ? ' (' + extra + ')' : ''));
    }
    docs().forEach(function (doc) {
      var eds = doc.querySelectorAll(EDITOR_SEL), i;
      for (i = 0; i < eds.length; i++) if (visibleEl(eds[i]) && !(eds[i].parentElement && eds[i].parentElement.closest(EDITOR_SEL))) add(eds[i]);
      var nodes = doc.querySelectorAll(CTRL_SEL);
      for (i = 0; i < nodes.length; i++) { var el = nodes[i]; if (el.closest(EDITOR_SEL) || !visibleEl(el)) continue; add(el); }
      // things that act like buttons without being buttons (cursor: pointer)
      var all = doc.body ? doc.body.getElementsByTagName('*') : [], n = 0;
      for (i = 0; i < all.length && n < 5000; i++, n++) {
        var x = all[i];
        if (seen.has(x) || x.closest(EDITOR_SEL) || /^(HTML|BODY|SCRIPT|STYLE|PATH|G|svg)$/i.test(x.tagName)) continue;
        var cs = winOf(x).getComputedStyle(x);
        if (cs.cursor !== 'pointer') continue;
        var p = x.parentElement; if (p && winOf(p).getComputedStyle(p).cursor === 'pointer') continue;   // parent is the real target
        if (x.querySelector(CTRL_SEL)) continue;
        if (!visibleEl(x)) continue;
        x.__gqClick = true; add(x);
      }
    });
    if (!PD()) return '(the page is on another site, so its elements can\u2019t be listed; use look_at_screen and click_at)';
    return lines.join('\n') || '(no interactive elements visible; try scrolling)';
  }

  // ---- MATHia: structured problem reader ----
  // MathML (also inside MathJax / KaTeX) -> plain text like (3x+1)/2, x^2, √(5)
  function mml(n) {
    if (n.nodeType === 3) return n.nodeValue;
    if (n.nodeType !== 1) return '';
    var t = (n.localName || '').toLowerCase();
    var k = Array.prototype.filter.call(n.childNodes, function (c) { return c.nodeType === 1 || (c.nodeType === 3 && c.nodeValue.trim()); });
    function g(i) { var s = k[i] ? mml(k[i]).replace(/\s+/g, ' ').trim() : ''; return /^[\w.Ͱ-Ͽ]+$/.test(s) ? s : '(' + s + ')'; }
    function all(sep) { return k.map(mml).join(sep || ''); }
    switch (t) {
      case 'mfrac': return g(0) + '/' + g(1);
      case 'msup': return g(0) + '^' + g(1);
      case 'msub': return g(0) + '_' + g(1);
      case 'msubsup': return g(0) + '_' + g(1) + '^' + g(2);
      case 'msqrt': return '√(' + all() + ')';
      case 'mroot': return 'root' + g(1) + g(0);
      case 'mfenced': return (n.getAttribute('open') || '(') + all(n.getAttribute('separators') || ',') + (n.getAttribute('close') || ')');
      case 'mtable': return k.map(mml).join('; ');
      case 'mtr': case 'mlabeledtr': return k.map(mml).join(' | ');
      case 'semantics': return k[0] ? mml(k[0]) : '';
      case 'annotation': case 'annotation-xml': return '';
      case 'mspace': return ' ';
      default: return all();
    }
  }
  var MATH_SEL = 'mjx-container,.MathJax,.MathJax_Display,.MathJax_SVG,.MathJax_CHTML,.katex,math,.mq-math-mode:not(.mq-editable-field)';
  var BOX_SEL = 'input:not([type=hidden]):not([type=button]):not([type=submit]):not([type=reset]):not([type=image]),textarea,select,[contenteditable=""],[contenteditable=true],[role=textbox],[role=combobox],[role=spinbutton],.mq-editable-field';
  var BTN_SEL = 'button,[role=button],input[type=button],input[type=submit],a[role=button]';
  var FB_RE = /hint|feedback|message|incorrect|error|\bbug|tutor|toast|notif|alert|callout|popup|dialog/i;
  function mathText(el) {
    var m = el.localName === 'math' ? el : el.querySelector('math');
    var s = m ? mml(m).replace(/\s+/g, ' ').trim() : '';
    if (!s) { var tx = el.querySelector('annotation[encoding*="tex" i]'); s = tx ? tx.textContent.trim() : ''; }
    return s || (el.getAttribute('aria-label') || el.getAttribute('alttext') || el.textContent || '').replace(/\s+/g, ' ').trim();
  }
  function mqField(el) {
    var w = winOf(el), MQ = w.MathQuill;
    try { if (MQ && MQ.getInterface) MQ = MQ.getInterface(2); } catch (e) {}
    try { var f = MQ && (MQ(el) || (MQ.MathField && MQ.MathField(el))); if (f && f.latex) return f; } catch (e) {}
    return null;
  }
  function boxMark(el) {
    var p = el.parentElement, cls = [el, p, p && p.parentElement].map(function (x) { return x && typeof x.className === 'string' ? x.className : ''; }).join(' ').toLowerCase();
    if (el.getAttribute('aria-invalid') === 'true' || /incorrect|wrong|error|invalid|\bbug/.test(cls)) return 'marked WRONG';
    if (/\bcorrect|success|\bright\b/.test(cls)) return 'marked correct';
    var cs = winOf(el).getComputedStyle(el), re = /rgba?\((\d+),\s*(\d+),\s*(\d+)/g, c = cs.borderTopColor + ' ' + cs.backgroundColor + ' ' + cs.outlineColor, m;
    while ((m = re.exec(c))) {
      var r = +m[1], gg = +m[2], b = +m[3];
      if (r > 170 && gg < 120 && b < 120) return 'shown in red (probably wrong)';
      if (gg > 130 && r < 120 && b < 140) return 'shown in green (probably correct)';
    }
    return '';
  }
  function readMathia() {
    var d0 = PD();
    if (!d0 || !d0.body) return { error: 'The MATHia page is on another site, so it can’t be read. Use look_at_screen.' };
    elMap = [];
    var out = '', boxes = [], buttons = [], msgs = [], blocked = 0, gfx = 0, count = 0;
    var BLOCK = /^(DIV|P|LI|UL|OL|TR|TABLE|TBODY|THEAD|TFOOT|CAPTION|H[1-6]|SECTION|ARTICLE|HEADER|FOOTER|FORM|FIELDSET|LEGEND|DL|DT|DD|BLOCKQUOTE|PRE|MAIN|ASIDE|NAV|FIGURE|FIGCAPTION|BR|HR)$/;
    function shown(el) {
      var cs = winOf(el).getComputedStyle(el);
      if (cs.display === 'contents') return true;
      return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
    }
    function big(el) { var r = el.getBoundingClientRect(); return r.width > 80 && r.height > 60; }
    function addBox(el) {
      var target = el, val = '', kind = kindOf(el), extra = [];
      if (el.matches('.mq-editable-field')) {
        var f = mqField(el); target = el.querySelector('textarea') || el; kind = 'math box';
        val = f ? f.latex() : (el.querySelector('.mq-root-block') || el).innerText;
      } else if (el.tagName === 'SELECT') {
        val = (el.options[el.selectedIndex] || {}).text || '';
        extra.push('choices: ' + Array.prototype.slice.call(el.options, 0, 20).map(function (o) { return JSON.stringify(o.text.trim()); }).join(', '));
      } else if (/checkbox|radio/.test(el.type)) val = el.checked ? 'checked' : 'unchecked';
      else if (el.isContentEditable || !('value' in el)) val = el.innerText || el.getAttribute('aria-valuetext') || '';
      else val = el.value;
      var id = elMap.push(target) - 1, mk = boxMark(el), lb = labelOf(el);
      if (el.disabled || el.readOnly || el.getAttribute('aria-readonly') === 'true') extra.push('locked');
      if (mk) extra.push(mk);
      boxes.push('[#' + id + '] ' + kind + (lb && !/^(mq-|ng-|css-)/.test(lb) ? ' "' + lb + '"' : '') + ': ' + (String(val).trim() ? JSON.stringify(String(val).trim().slice(0, 120)) : '(empty)') + (extra.length ? ' (' + extra.join('; ') + ')' : ''));
      return id;
    }
    function walk(n, inFb) {
      if (out.length > 16000 || ++count > 25000) return;
      if (n.nodeType === 3) { var t = n.nodeValue.replace(/\s+/g, ' '); if (t.trim()) out += t; return; }
      if (n.nodeType === 11) { Array.prototype.forEach.call(n.childNodes, function (c) { walk(c, inFb); }); return; }
      if (n.nodeType !== 1 || n === host) return;
      var tag = n.tagName.toUpperCase();
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|HEAD|META|LINK)$/.test(tag) || n.classList.contains('MathJax_Preview')) return;
      if (!shown(n)) return;
      if (n.matches(BOX_SEL) && !(n.parentElement && n.parentElement.closest('.mq-editable-field'))) { out += ' [#' + addBox(n) + '] '; return; }
      if (n.matches(MATH_SEL)) { out += ' ' + mathText(n) + ' '; return; }
      if (tag === 'IFRAME' || tag === 'FRAME') {
        var fd = null; try { fd = n.contentDocument; } catch (e) {}
        if (fd && fd.body) { out += '\n'; walk(fd.body, inFb); out += '\n'; } else if (big(n)) blocked++;
        return;
      }
      if (tag === 'CANVAS') { if (big(n)) { gfx++; out += ' [graph/drawing area] '; } return; }
      if (tag === 'SVG') {
        if (big(n)) {
          gfx++;
          var labels = Array.prototype.map.call(n.querySelectorAll('text'), function (x) { return x.textContent.trim(); }).filter(Boolean).slice(0, 60);
          out += ' [graph/drawing' + (labels.length ? ', labels: ' + labels.join(' ') : '') + '] ';
        }
        return;
      }
      if (n.matches(BTN_SEL)) {
        if (elMap.length < 200) { var bl = labelOf(n); if (bl) buttons.push('[#' + (elMap.push(n) - 1) + '] "' + bl + '"' + (n.disabled || n.getAttribute('aria-disabled') === 'true' ? ' (disabled)' : '')); }
        return;
      }
      if (!inFb) {
        var key = (typeof n.className === 'string' ? n.className : '') + ' ' + n.id + ' ' + (n.getAttribute('role') || '');
        if ((FB_RE.test(key) || /alert|status/.test(n.getAttribute('role') || '') || n.hasAttribute('aria-live')) && (n.innerText || n.textContent)) {
          var ft = (n.innerText || n.textContent).replace(/\s+/g, ' ').trim();
          if (ft && ft.length < 1500) { msgs.push(ft); inFb = true; }
        }
      }
      var block = BLOCK.test(tag);
      if (block) out += '\n';
      if (tag === 'TD' || tag === 'TH') out += ' | ';
      var kids = n.shadowRoot ? n.shadowRoot.childNodes : tag === 'SLOT' ? (n.assignedNodes({ flatten: true }).length ? n.assignedNodes({ flatten: true }) : n.childNodes) : n.childNodes;
      Array.prototype.forEach.call(kids, function (c) { walk(c, inFb); });
      if (block) out += '\n';
    }
    walk(d0.body, false);
    var text = out.split('\n').map(function (l) { return l.replace(/\s+/g, ' ').trim(); }).filter(function (l, i, a) { return l || (a[i - 1] && a[i - 1].trim()); }).join('\n').trim();
    var notes = [];
    if (blocked) notes.push('Part of the page is in a frame from another site and could not be read. Call look_at_screen to see it.');
    if (gfx) notes.push('There is a graph, number line or drawing on the page. Call look_at_screen to see it exactly.');
    if (text.length < 40 && !boxes.length) notes.push('Almost nothing could be read here. Call look_at_screen.');
    var res = { title: pageTitle(), url: pageURL(), problem: text.slice(0, 16000) || '(no text)', answerBoxes: boxes.length ? boxes : '(none found)', buttons: buttons.slice(0, 40) };
    if (msgs.length) res.hintsAndFeedback = msgs.filter(function (x, i) { return msgs.indexOf(x) === i; }).slice(0, 10);
    if (notes.length) res.notes = notes;
    return res;
  }

  function approve(desc, el, col, before, signal) {
    if (el) { bringIntoView(el); highlightEl(el); }
    if (allowAll) return wait(350).then(function () { return true; });
    return new Promise(function (res) {
      var deny = tip(E('button', { className: 'btn ghost', type: 'button', textContent: 'Deny' }), 'Block this action. Gemini won\u2019t try it again unless you ask.');
      var all = tip(E('button', { className: 'btn ghost', type: 'button', textContent: 'Allow all' }), 'Allow every action for the rest of this chat without asking.');
      var ok = tip(E('button', { className: 'btn grad', type: 'button', textContent: 'Allow' }), 'Let Gemini do just this one action.');
      var card = E('div', { className: 'ask' }, [icon('shield', 16), E('span', { className: 'dsc' }, [desc]), E('span', { className: 'acts' }, [deny, all, ok])]);
      col.insertBefore(card, before); scrollDown(true);
      var follow = setInterval(function () { if (el) highlightEl(el); }, 250);
      function done(v) { clearInterval(follow); card.remove(); if (!v) highlightEl(null); res(v); }
      on(ok, 'click', function () { done(true); });
      on(all, 'click', function () { allowAll = true; done(true); });
      on(deny, 'click', function () { done(false); });
      if (signal.aborted) done(false); else signal.addEventListener('abort', function () { done(false); });
    });
  }

  function fire(el, type, ctorName, init) {
    var w = winOf(el), C = (ctorName && w[ctorName]) || w.Event;
    el.dispatchEvent(new C(type, Object.assign({ bubbles: true, cancelable: true, composed: true }, init || {})));
  }
  function setValue(el, v) {
    var w = winOf(el);
    var proto = el.tagName === 'TEXTAREA' ? w.HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? w.HTMLSelectElement.prototype : w.HTMLInputElement.prototype;
    var d = Object.getOwnPropertyDescriptor(proto, 'value');
    if (d && d.set) d.set.call(el, v); else el.value = v;   // native setter so React/Vue notice
    fire(el, 'input', 'InputEvent', { inputType: 'insertText', data: v }); fire(el, 'change');
  }
  function doClick(el, pt) {
    var r = el.getBoundingClientRect();
    var init = { clientX: pt ? pt.x : r.left + r.width / 2, clientY: pt ? pt.y : r.top + r.height / 2, button: 0, buttons: 1, view: winOf(el) };
    fire(el, 'pointerover', 'PointerEvent', init); fire(el, 'mouseover', 'MouseEvent', init);
    fire(el, 'pointerdown', 'PointerEvent', init); fire(el, 'mousedown', 'MouseEvent', init);
    if (el.focus && !(isGDocs() && el.closest && el.closest('.kix-appview-editor'))) try { el.focus({ preventScroll: true }); } catch (e) {}
    init.buttons = 0;
    fire(el, 'pointerup', 'PointerEvent', init); fire(el, 'mouseup', 'MouseEvent', init);
    if (typeof el.click === 'function') el.click(); else fire(el, 'click', 'MouseEvent', init);
  }
  function keyInit(key) {
    var code = key.length === 1 ? (/[a-z]/i.test(key) ? 'Key' + key.toUpperCase() : /\d/.test(key) ? 'Digit' + key : key === ' ' ? 'Space' : '') : key;
    return { key: key, code: code, keyCode: { Enter: 13, Tab: 9, Escape: 27, Backspace: 8, Delete: 46, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, ' ': 32 }[key] || (key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0) };
  }
  function doKey(el, key) {
    var init = keyInit(key);
    fire(el, 'keydown', 'KeyboardEvent', init); fire(el, 'keypress', 'KeyboardEvent', init); fire(el, 'keyup', 'KeyboardEvent', init);
    // synthetic key events don't trigger browser defaults, so do the common ones by hand
    if (key === 'Enter' && el.form && el.tagName === 'INPUT') { if (el.form.requestSubmit) el.form.requestSubmit(); else el.form.submit(); }
    if (key === 'Tab') {
      var f = Array.prototype.filter.call(el.ownerDocument.querySelectorAll('a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])'), function (x) { return !x.disabled && x.offsetParent; });
      var i = f.indexOf(el); if (f[i + 1]) { f[i + 1].focus(); lastTarget = f[i + 1]; }
    }
  }
  // ---- rich editors & Google Docs: insert text the way the editor expects, without clobbering it ----
  function isGDocs() {
    try { var w = PW(); if (w && /(^|\.)docs\.google\.com$/.test(w.location.hostname)) return true; } catch (e) {}
    var d = PD(); try { return !!(d && d.querySelector('.kix-appview-editor,.docs-texteventtarget-iframe')); } catch (e) { return false; }
  }
  function gdocsEditable() {                 // Docs captures typing on a hidden iframe, not the visible page
    var d = PD(); if (!d) return null;
    var ifr = d.querySelector('.docs-texteventtarget-iframe');
    if (ifr) { try { var id = ifr.contentDocument; if (id) return id.querySelector('[contenteditable=true],[contenteditable=""]') || id.body; } catch (e) {} }
    return null;
  }
  function pasteInto(target, text) {         // a synthetic paste is what most rich editors accept most reliably
    try {
      var w = winOf(target), DT = w.DataTransfer || DataTransfer, CE = w.ClipboardEvent || ClipboardEvent;
      var dt = new DT(); dt.setData('text/plain', text);
      var ev = new CE('paste', { clipboardData: dt, bubbles: true, cancelable: true, composed: true });
      if (!ev.clipboardData) { try { Object.defineProperty(ev, 'clipboardData', { value: dt }); } catch (e) {} }
      try { target.focus({ preventScroll: true }); } catch (e) {}
      target.dispatchEvent(ev);
      return ev.defaultPrevented;          // an editor that took the paste cancels the browser's own handling
    } catch (e) { return false; }
  }
  function inputEvt(el, type, inputType, data) {
    var w = winOf(el), C = w.InputEvent || InputEvent, ev;
    try { ev = new C(type, { bubbles: true, cancelable: true, composed: true, inputType: inputType, data: data }); }
    catch (e) { ev = new (w.Event || Event)(type, { bubbles: true, cancelable: true }); }
    return el.dispatchEvent(ev);
  }
  // Insert into any contenteditable (ProseMirror, Lexical, Quill, Slate, Draft, Google Docs ...) in order of reliability.
  function editableInsert(el, text, clear) {
    var d = el.ownerDocument;
    try { el.focus({ preventScroll: true }); } catch (e) {}
    if (clear) { try { d.execCommand('selectAll', false, null); } catch (e) {} }
    inputEvt(el, 'beforeinput', clear ? 'insertReplacementText' : 'insertText', text);
    var did = false;
    try { did = d.execCommand('insertText', false, text); } catch (e) {}   // fires the editor's own input handling
    if (!did) did = pasteInto(el, text);
    inputEvt(el, 'input', 'insertText', text);
    return did;
  }

  // Type into anything: editors via API, inputs via insertText (falls back to the native setter), others via key events.
  function typeInto(el, text, clear) {
    var mqBox = el.closest && el.closest('.mq-editable-field');   // MathQuill math boxes
    if (mqBox) {
      var mf = mqField(mqBox);
      if (mf) { if (clear) mf.latex(text); else mf.write(text); if (mf.focus) mf.focus(); return ''; }
      var ta = mqBox.querySelector('textarea');
      if (ta) { ta.focus(); if (clear) for (var b = 0; b < 40; b++) doKey(ta, 'Backspace'); insertText(ta, text); return 'Typed into a math box; check it with read_mathia.'; }
    }
    if (isEditor(el)) {
      var api = editorAPI(el);
      if (!api) return 'Could not reach this code editor.';
      api.focus();
      if (clear && api.set) api.set(text); else api.insert(text);
      return clear && !api.set ? 'Could not clear the editor, so the text was inserted at the cursor.' : '';
    }
    // Google Docs (and other canvas editors): route to the hidden editing surface, never the page element
    if (isGDocs() && el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA' && !el.isContentEditable) {
      var gt = gdocsEditable();
      if (gt) {
        var gw = gt.ownerDocument.defaultView;
        try { gw.focus(); gt.focus({ preventScroll: true }); } catch (e) {}
        // clear:true replaces only what the user has selected in the doc; with nothing selected it just inserts
        var ok = pasteInto(gt, text);
        if (!ok) { try { ok = gt.ownerDocument.execCommand('insertText', false, text); } catch (e) {} }
        if (!ok) { for (var gi = 0; gi < text.length; gi++) doKey(gt, text[gi] === '\n' ? 'Enter' : text[gi]); }
        return 'Inserted into the Google Doc at the cursor' + (clear ? ' (replacing any selected text)' : '') + '. Check it with read_page. If it landed in the wrong place, click where it should go first, then try again.';
      }
      return 'Could not find the Google Docs typing surface. Click into the document first, then try again.';
    }
    el.focus({ preventScroll: true });
    var d = el.ownerDocument;
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      var want = (clear ? '' : el.value) + text;
      if (clear) el.select(); else { try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} }
      insertText(el, text);
      if (el.value !== want) setValue(el, want);
      return '';
    }
    if (el.isContentEditable) {
      if (!editableInsert(el, text, clear)) { el.textContent = (clear ? '' : el.textContent) + text; fire(el, 'input', 'InputEvent'); }
      return '';
    }
    // not a text field: send key presses one by one (for games and custom widgets)
    for (var i = 0; i < text.length; i++) doKey(el, text[i] === '\n' ? 'Enter' : text[i]);
    return 'This element is not a text field, so key presses were sent instead.';
  }

  function act(name, args, col, before, signal) {
    var el = null, pt = null;
    if (name === 'click_at') {
      if (!lastShot) return Promise.resolve({ response: { error: 'No screenshot yet. Call look_at_screen first.' } });
      var vx = args.x / lastShot.w * lastShot.vw, vy = args.y / lastShot.h * lastShot.vh;
      host.style.visibility = 'hidden';
      el = D.elementFromPoint(vx, vy);
      // descend into same-origin iframes
      var fx = vx, fy = vy;
      while (el && /^(IFRAME|FRAME)$/.test(el.tagName)) {
        var idoc; try { idoc = el.contentDocument; } catch (e) { idoc = null; }
        if (!idoc) break;
        var fr = el.getBoundingClientRect(); fx -= fr.left + el.clientLeft; fy -= fr.top + el.clientTop;
        el = idoc.elementFromPoint(fx, fy);
      }
      host.style.visibility = '';
      if (!el) return Promise.resolve({ response: { error: 'Nothing at that point.' } });
      pt = { x: fx, y: fy };
      name = 'click';
    } else if (args.id != null) {
      el = elMap[args.id];
      if (!el || !el.isConnected) return Promise.resolve({ response: { error: 'No element with id ' + args.id + ' (the page may have changed). Call list_elements again.' } });
    }
    if (name === 'read_code') {
      var target = el || docs().map(function (d) { return d.querySelector(EDITOR_SEL); }).filter(Boolean)[0];
      if (!target || !isEditor(target)) return Promise.resolve({ response: { error: 'No code editor found. Call list_elements to find one.' } });
      var api = editorAPI(target);
      var code = api ? api.get() : target.innerText;
      return Promise.resolve({ response: { editor: api ? api.kind : 'unknown', code: code.slice(0, 60000) } });
    }
    if (name === 'scroll') {
      var sw = PW(), sd = PD();
      if (!sw || !sd) return Promise.resolve({ response: { error: 'The page is on another site; scrolling it isn\u2019t possible from here.' } });
      if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      else if (args.direction === 'top') sw.scrollTo({ top: 0, behavior: 'smooth' });
      else if (args.direction === 'bottom') sw.scrollTo({ top: sd.documentElement.scrollHeight, behavior: 'smooth' });
      else sw.scrollBy({ top: (args.direction === 'up' ? -1 : 1) * sw.innerHeight * 0.8, behavior: 'smooth' });
      return wait(500).then(function () { return { response: { ok: true, scrollY: Math.round(sw.scrollY), pageHeight: sd.documentElement.scrollHeight } }; });
    }
    if (!el && name === 'type_text') {
      var pdA = PD(), ae = pdA && pdA.activeElement;
      var focused = ae && ae !== host && ae !== pdA.body && ae !== frameEl ? ae : lastTarget;
      if (focused) el = focused;
    }
    if (!el && name === 'type_text' && isGDocs()) el = (PD() && PD().querySelector('.docs-texteventtarget-iframe')) || null;
    if (!el && name !== 'press_key') return Promise.resolve({ response: { error: 'An element id is required. Call list_elements first.' } });
    if (name === 'type_text' && args.clear == null && isGDocs() && !isEditor(el) && el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') args.clear = false;
    var lbl = el ? labelOf(el) : '', kind = el ? kindOf(el) : '', desc = D.createDocumentFragment(), done = '';
    function dd(a, b, c) { desc.appendChild(T(a)); if (b) desc.appendChild(E('b', null, [b])); if (c) desc.appendChild(T(c)); }
    var lblq = lbl ? ' “' + lbl + '”' : '';
    if (name === 'click') {
      var leaves = el.closest && el.closest('a[href]'), a = leaves && leaves.target !== '_blank' && leaves.href && leaves.href.split('#')[0] !== pageURL().split('#')[0] && !frameEl;
      dd('Click the ' + kind + ' ', lbl ? '“' + lbl + '”' : '(unlabeled)', a ? ' (opens another page and closes this chat)' : '');
      done = 'Clicked “' + (lbl || kind) + '”';
    } else if (name === 'type_text') {
      if (isSecret(el)) return Promise.resolve({ response: { error: 'Typing into password, payment or security-code fields is not allowed. Ask the user to fill it in.' } });
      var tx = String(args.text), short = tx.length > 140 ? tx.slice(0, 140) + '… (' + tx.split('\n').length + ' lines)' : tx;
      dd(args.clear !== false ? (isEditor(el) ? 'Replace the code in the ' : 'Type ') : 'Insert ', isEditor(el) && args.clear !== false ? null : '“' + short + '”',
        isEditor(el) && args.clear !== false ? kind + lblq + ' with: ' : ' into the ' + kind + lblq + (args.submit ? ', then press Enter' : ''));
      if (isEditor(el) && args.clear !== false) desc.appendChild(E('b', null, ['“' + short + '”']));
      done = (isEditor(el) ? 'Edited the code' : 'Typed into “' + (lbl || kind) + '”');
    } else if (name === 'select_option') { dd('Choose ', '“' + args.option + '”', ' in the dropdown' + lblq); done = 'Chose “' + args.option + '”'; }
    else if (name === 'press_key') { dd('Press ', args.key, el ? ' on the ' + kind + lblq : ''); done = 'Pressed ' + args.key; }

    return approve(desc, el, col, before, signal).then(function (yes) {
      if (!yes) return { response: { error: 'The user denied this action. Do not try it again unless they ask.' }, label: 'Denied' };
      var extraNote = '';
      try {
        if (name === 'click') doClick(el, pt);
        else if (name === 'type_text') { extraNote = typeInto(el, String(args.text), args.clear !== false); if (args.submit) doKey(isEditor(el) ? (el.querySelector('textarea,[contenteditable]') || el) : el, 'Enter'); }
        else if (name === 'select_option') {
          var want = String(args.option).toLowerCase().trim(), opt = null;
          Array.prototype.forEach.call(el.options || [], function (o) { if (!opt && (o.text.trim().toLowerCase() === want || o.value.toLowerCase() === want)) opt = o; });
          if (!opt) Array.prototype.forEach.call(el.options || [], function (o) { if (!opt && o.text.toLowerCase().indexOf(want) >= 0) opt = o; });
          if (!opt) { highlightEl(null); return { response: { error: 'No option matching "' + args.option + '".' } }; }
          setValue(el, opt.value);
        }
        else if (name === 'press_key') {
          var pdK = PD(), aeK = pdK && pdK.activeElement;
          var tgt = el || (aeK && aeK !== host && aeK !== pdK.body && aeK !== frameEl ? aeK : lastTarget) || (pdK && pdK.body);
          if (!tgt) { highlightEl(null); return { response: { error: 'Nothing to press keys on.' } }; }
          doKey(tgt, args.key);
        }
        if (el) lastTarget = el;
      } catch (e) { highlightEl(null); return { response: { error: 'Action failed: ' + (e.message || e) } }; }
      var loadsBefore = frameLoads;
      return settle().then(function () {
        highlightEl(null);
        var res = { ok: true, title: pageTitle(), url: pageURL() };
        if (frameLoads !== loadsBefore) { res.pageChanged = true; res.note = 'The page changed. Element ids are no longer valid; call list_elements or read_page.'; }
        if (name === 'type_text' && !isEditor(el) && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) res.valueNow = el.value.slice(0, 200);
        if (name === 'type_text' && isEditor(el)) { var ap = editorAPI(el); if (ap) res.codeNow = ap.get().slice(0, 400); }
        if (extraNote) res.note = (res.note ? res.note + ' ' : '') + extraNote;
        return { response: res, label: done };
      });
    });
  }

  // ---------- chips ----------
  function setSel(s) { selText = s.slice(0, 20000); renderChips(); }
  function renderChips() {
    chips.textContent = '';
    if (selText) {
      var x = tip(ibtn('x', 'Remove', 'sm'), 'Take this off your message so it isn\u2019t sent.');
      on(x, 'click', function () { selText = ''; renderChips(); });
      chips.appendChild(E('div', { className: 'chip', title: selText.slice(0, 600) }, [icon('quote', 13), E('span', null, [selText.replace(/\s+/g, ' ').slice(0, 70)]), x]));
    }
    pendingImgs.forEach(function (im, idx) {
      var x = tip(ibtn('x', 'Remove', 'sm'), 'Take this off your message so it isn\u2019t sent.');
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
  function isToolResp(c) { return c.role === 'user' && c.parts.some(function (p) { return p.functionResponse; }); }
  function isRealUser(c) { return c.role === 'user' && !isToolResp(c); }

  function modelShell() {
    clearEmpty();
    var bb = E('div', { className: 'bb md' }), tools = E('div', { className: 'tools' });
    var col = E('div', { className: 'col' }, [tools, bb]);
    var wrap = E('div', { className: 'm a' }, [logo(13), col]);
    log.appendChild(wrap);
    return { wrap: wrap, col: col, bb: bb, tools: tools };
  }

  function metaBar(text, modelName) {
    var cp = tip(ibtn('copy', 'Copy', 'sm'), 'Copy this whole reply to your clipboard.'), rg = tip(ibtn('redo', 'Regenerate', 'sm rg'), 'Throw this reply away and get a new one.');
    on(cp, 'click', function () { copy(text, cp); });
    on(rg, 'click', regenerate);
    return E('div', { className: 'meta' }, [text ? cp : null, rg, modelName ? E('span', { className: 'mn' }, [modelName]) : null]);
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
      var em = E('div', { className: 'empty' }, [logo(26), E('div', { className: 'hi gt' }, ['How can I help?'])]);
      if (isMathia()) { var qa = tip(E('button', { className: 'qa', type: 'button' }, [icon('sigma'), 'Help with this problem']), 'Gemini reads the MATHia problem on screen and walks you through each answer.'); on(qa, 'click', askMathia); em.appendChild(qa); }
      log.appendChild(em); return;
    }
    var cur = null;
    H.forEach(function (c, i) {
      if (isRealUser(c)) { cur = null; renderUser(c); return; }
      if (isToolResp(c)) {                         // attach in-memory screenshots to their chips
        var im = c.parts.filter(function (p) { return p.inlineData; })[0];
        if (im && cur && cur.look) { var u = 'data:' + im.inlineData.mimeType + ';base64,' + im.inlineData.data; cur.look.finish({ url: u }); }
        return;
      }
      if (!cur) { cur = modelShell(); cur.text = ''; }
      c.parts.forEach(function (p) {
        if (p.functionCall) { var ch = toolChip(cur.tools, p.functionCall.name, true); if (p.functionCall.name === 'look_at_screen') cur.look = ch; }
        else if (p.text && !p.thought) cur.text = cur.text ? cur.text + '\n\n' + p.text : p.text;
      });
      var next = H[i + 1];
      if (!(next && isToolResp(next))) { renderMD(cur.text, cur.bb); cur.col.appendChild(metaBar(cur.text, (c._m || '').replace(/^gemini-/, ''))); cur = null; }
    });
    markLast();
    scrollDown(true);
  }

  function persist() {
    if (!S.remember) { save('hist', []); return; }
    var slim = H.map(function (c) {
      return { role: c.role, _m: c._m, parts: c.parts.map(function (p) {
        if (p.inlineData) return { text: IMG_GONE };
        if (p.functionResponse) {
          var r = JSON.stringify(p.functionResponse.response || {});
          return { functionResponse: { name: p.functionResponse.name, id: p.functionResponse.id, response: r.length > 3000 ? { result: r.slice(0, 3000) + '… (trimmed)' } : p.functionResponse.response } };
        }
        if (p.functionCall) return p;
        return { text: p.text };
      }) };
    });
    var json = JSON.stringify(slim);
    while (json.length > 1500000 && slim.length > 2) { slim.splice(0, 2); json = JSON.stringify(slim); }
    try { if (LS) LS.setItem('gq_hist', json); } catch (e) {}
  }

  // ---------- API ----------
  // ---------- relay window (for sites that block outside requests) ----------
  var RELAY_MSG = 'This site won\u2019t let the chat reach Gemini directly. Click Retry to connect through a small helper window.';
  var relay = { need: false, win: null, ready: null, origin: '', n: 0, pend: {}, err: '', watch: 0 };
  try { relay.origin = new URL(RELAY, location.href).origin; } catch (e) {}
  function relayFail(msg) {
    relay.ready = null; relay.err = msg;
    Object.keys(relay.pend).forEach(function (id) { relay.pend[id].error(msg); });
  }
  // Must be called from a click or key press, or the browser blocks the pop-up.
  function openRelay() {
    if (relay.ready && relay.win && !relay.win.closed) return relay.ready;
    var w = null;
    try { w = W.open(RELAY, 'gq_relay', 'popup,width=380,height=150,left=40,top=40'); } catch (e) {}
    if (!w) { relayFail('Pop-ups are blocked here. Allow pop-ups for this site, then click Retry.'); return Promise.reject(new Error(relay.err)); }
    relay.win = w; relay.err = '';
    var p = relay.ready = new Promise(function (res, rej) {
      relay.onReady = res;
      setTimeout(function () { rej(new Error('The helper window didn\u2019t connect. This site may be cutting it off.')); }, 15000);
    });
    p.then(function () { if (!avail.length) loadModels(); }, function (e) { if (relay.ready === p) relayFail(e.message); });
    clearInterval(relay.watch);
    relay.watch = setInterval(function () { if (relay.win && relay.win.closed) { clearInterval(relay.watch); relayFail('The helper window was closed. Click Retry to reopen it.'); } }, 1000);
    try { W.focus(); } catch (e) {}
    return p;
  }
  W.addEventListener('message', function (e) {
    var m = e.data;
    if (!m || m.gq !== 1 || !relay.win || e.source !== relay.win || e.origin !== relay.origin) return;
    if (m.type === 'ready') { if (relay.onReady) relay.onReady(); return; }
    var p = relay.pend[m.id]; if (!p) return;
    if (m.type === 'head') p.head(m.status);
    else if (m.type === 'chunk') p.chunk(m.data);
    else if (m.type === 'end') p.end();
    else if (m.type === 'error') p.error(m.message, m.abort);
  });
  function relayFetch(url, opts) {
    if (!relay.ready) { var er = new Error(relay.err || RELAY_MSG); er.relay = true; return Promise.reject(er); }
    return relay.ready.then(function () {
      return new Promise(function (res, rej) {
        var id = ++relay.n, enc = new TextEncoder(), ctl = null, started = false, finished = false;
        var body = new ReadableStream({ start: function (c) { ctl = c; } });
        var p = relay.pend[id] = {
          head: function (st) { started = true; res(new Response(body, { status: st >= 200 && st <= 599 && st !== 204 && st !== 205 && st !== 304 ? st : 502 })); },
          chunk: function (d) { if (!finished) ctl.enqueue(enc.encode(d)); },
          end: function () { if (finished) return; finished = true; delete relay.pend[id]; ctl.close(); },
          error: function (msg, aborted) {
            if (finished) return; finished = true; delete relay.pend[id];
            var e = aborted ? new DOMException('Stopped', 'AbortError') : Object.assign(new Error(msg || RELAY_MSG), { relay: true });
            if (started) ctl.error(e); else rej(e);
          }
        };
        if (opts.signal) {
          if (opts.signal.aborted) return p.error('', true);
          opts.signal.addEventListener('abort', function () { try { relay.win.postMessage({ gq: 1, type: 'abort', id: id }, relay.origin); } catch (e) {} p.error('', true); });
        }
        relay.win.postMessage({ gq: 1, type: 'fetch', id: id, url: url, method: opts.method || 'GET', headers: opts.headers, body: opts.body }, relay.origin);
      });
    });
  }
  // a blocked request shows up as a CSP violation
  D.addEventListener('securitypolicyviolation', function (e) { if (/googleapis\.com/.test(e.blockedURI || '')) relay.need = true; }, true);

  function apiFetch(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign({ 'x-goog-api-key': curKey() }, opts.headers || {});
    if (relay.need) return relayFetch(API + path, opts);
    return nativeFetch(API + path, opts).catch(function (e) {
      if (e && e.name === 'AbortError') throw e;
      relay.need = true;                   // the site blocked it: use the helper window from now on
      return relayFetch(API + path, opts);
    });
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

  function parseSSE(chunk, h) {
    chunk.split('\n').forEach(function (line) {
      if (line.indexOf('data:') !== 0) return;
      var s = line.slice(5).trim(), j;
      if (!s || s === '[DONE]') return;
      try { j = JSON.parse(s); } catch (e) { return; }
      if (j.error) { var er = new Error(j.error.message || 'Error'); er.status = j.error.code; throw er; }
      var c = j.candidates && j.candidates[0], parts = (c && c.content && c.content.parts) || [];
      parts.forEach(function (p) {
        if (p.functionCall) h.call(p);                       // keep the raw part (it may carry a thoughtSignature)
        else if (p.text && !p.thought) h.text(p.text, p.thoughtSignature);
      });
      if (c && c.finishReason && /SAFETY|RECITATION|BLOCKLIST|PROHIBITED/.test(c.finishReason)) h.text('\n\n*[Response stopped: ' + c.finishReason.toLowerCase() + ']*');
      if (j.promptFeedback && j.promptFeedback.blockReason) h.text('*[Blocked: ' + j.promptFeedback.blockReason.toLowerCase() + ']*');
    });
  }

  function stream(model, signal, h, useTools, force) {
    var body = { contents: apiContents() }, sys = S.sys.trim();
    if (useTools && SOLO) {
      body.tools = [{ functionDeclarations: TOOLS[0].functionDeclarations.filter(function (d) { return d.name === 'look_at_screen'; }) }];
      sys = SOLO_SYS + (sys ? '\n\n' + sys : '');
    } else if (useTools) {
      var math = isMathia();
      var decl = TOOLS[0].functionDeclarations.concat(math ? [MATHIA_TOOL] : [], S.control ? CONTROL_TOOLS : []);
      body.tools = [{ functionDeclarations: decl }];
      var nav = frameEl ? 'Links and redirects are fine: you stay open when the page changes; after one, call list_elements or read_page again. ' : 'Clicking a link that opens a different page closes this chat, so say so first. ';
      sys = TOOL_SYS + (S.control ? CONTROL_SYS.replace('{NAV}', nav) : '') + (math ? MATHIA_SYS : '') + '\n\nThe user is on this page right now: ' + pageTitle() + ' \u2014 ' + pageURL() + (sys ? '\n\n' + sys : '');
      // the user asked for an action (or about a MATHia problem): make the model start with a tool instead of guessing
      if (force) body.toolConfig = { functionCallingConfig: Array.isArray(force) ? { mode: 'ANY', allowedFunctionNames: force } : { mode: 'ANY' } };
    }
    if (sys) body.systemInstruction = { parts: [{ text: sys }] };
    return apiFetch('models/' + encodeURIComponent(model) + ':streamGenerateContent?alt=sse', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: signal
    }).then(function (r) {
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { var e = new Error((j.error && j.error.message) || ('HTTP ' + r.status)); e.status = r.status; throw e; });
      if (!r.body || !r.body.getReader) return r.text().then(function (t) { parseSSE(t.replace(/\r/g, ''), h); });
      var rd = r.body.getReader(), dec = new TextDecoder(), buf = '';
      function pump() {
        return rd.read().then(function (x) {
          if (x.done) { if (buf.trim()) parseSSE(buf, h); return; }
          buf += dec.decode(x.value, { stream: true }).replace(/\r/g, '');
          var i;
          while ((i = buf.indexOf('\n\n')) >= 0) { var chunk = buf.slice(0, i); buf = buf.slice(i + 2); parseSSE(chunk, h); }
          return pump();
        });
      }
      return pump();
    });
  }

  // ---------- send / receive (with tool loop) ----------
  function setBusy(b) {
    busy = b;
    panel.classList.toggle('busy', b);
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
    var startLen = H.length, models = chain(), mi = 0, tries = 0, used = models[0], useTools = S.tools, round = 0, keyRots = 0;
    var lastQ = ''; for (var qi = H.length - 1; qi >= 0; qi--) if (isRealUser(H[qi])) { lastQ = textOf({ parts: H[qi].parts.filter(function (p) { return p.text && !isCtx(p.text); }) }); break; }
    var onMathia = S.tools && isMathia();
    var wantsAction = !SOLO && S.tools && ((S.control && ACTION_RE.test(lastQ)) || (onMathia && MATHIA_Q.test(lastQ))), forced = false;
    var shell = modelShell(), bb = shell.bb;
    shell.wrap.classList.add('busy');
    var think = E('div', { className: 'think' }, [E('i'), E('i'), E('i')]), status = E('div', { className: 'st' });
    bb.appendChild(think); shell.col.appendChild(status);
    scrollDown(true);

    var shown = '', rText = '', rSig = null, rCalls = [];
    function disp() { return shown && rText ? shown + '\n\n' + rText : shown + rText; }

    var draw = null, timer = 0, lastPaint = 0;
    function paint() {
      timer = 0; lastPaint = Date.now();
      var t = disp(); if (!t) return;
      var stick = nearBottom();
      if (!draw) { bb.textContent = ''; draw = Streamer(bb); }
      draw(t, false);
      if (stick) log.scrollTop = log.scrollHeight;
    }
    function schedule() { if (!timer) timer = setTimeout(function () { requestAnimationFrame(paint); }, Math.max(0, 50 - (Date.now() - lastPaint))); }
    var h = {
      text: function (t, sig) { rText += t; if (sig) rSig = sig; if (status.textContent) status.textContent = ''; schedule(); },
      call: function (p) { rCalls.push(p); }
    };

    function endRun(errMsg) {          // undefined = ok, 'stopped', null = stopped with nothing, string = error
      if (timer) { clearTimeout(timer); timer = 0; }
      if (myCtrl !== ctrl) return;
      setBusy(false); ctrl = null; shell.wrap.classList.remove('busy');
      status.remove(); highlightEl(null);
      var full = disp();
      if (full) {
        if (errMsg !== undefined) { H.splice(startLen); H.push({ role: 'model', parts: [{ text: full }], _m: used }); }
        if (!draw) { bb.textContent = ''; draw = Streamer(bb); }
        draw(full, true);
        shell.col.appendChild(metaBar(full, used.replace(/^gemini-/, '') + (errMsg ? ' · stopped' : '')));
        if (errMsg && errMsg !== 'stopped') note(errMsg);
      } else if (errMsg === undefined && round) {
        think.remove();                 // tools ran but no final words
        shell.col.appendChild(metaBar('', used.replace(/^gemini-/, '')));
      } else {
        H.splice(startLen); shell.wrap.remove();
        var lastUser = H.pop();
        if (errMsg === null) {
          var us = log.querySelectorAll('.m.u'); if (us.length) us[us.length - 1].remove();
          if (lastUser && !input.value) input.value = lastUser.parts.filter(function (p) { return p.text && !isCtx(p.text); }).map(function (p) { return p.text; }).join('\n');
          autoGrow();
          if (!H.length) renderAll();
        } else note(errMsg, function () { if (lastUser && !busy) { if (relay.need) openRelay().catch(function () {}); H.push(lastUser); run(); } });
      }
      persist(); markLast(); scrollDown();
    }

    function execTools(calls) {
      var out = [], imgs = [];
      return calls.reduce(function (pr, call) {
        return pr.then(function () {
          if (myCtrl.signal.aborted) return;
          var name = call.functionCall.name, chip = toolChip(shell.tools, name, false);
          return runTool(call, shell.col, bb, myCtrl.signal).then(function (r) {
            chip.finish(r.image, r.label);
            var fr = { name: name, response: r.response };
            if (call.functionCall.id) fr.id = call.functionCall.id;
            out.push({ functionResponse: fr });
            if (r.image) imgs.push(r.image);
          });
        });
      }, Promise.resolve()).then(function () {
        imgs.forEach(function (im) { out.push({ text: '[Screenshot from look_at_screen]' }); out.push({ inlineData: { mimeType: im.mime, data: im.data } }); });
        return out;
      });
    }

    function attempt() {
      if (myCtrl.signal.aborted) return endRun(disp() ? 'stopped' : null);
      rText = ''; rSig = null; rCalls = []; used = models[mi];
      stream(used, myCtrl.signal, h, useTools, wantsAction && round === 0 ? (onMathia ? ['read_mathia', 'look_at_screen'] : true) : false).then(function () {
        keyRots = 0;                     // this key worked; let a later rate-limit rotate again
        if (rCalls.length && round < 8) {
          var parts = [];
          if (rText) { var tp = { text: rText }; if (rSig) tp.thoughtSignature = rSig; parts.push(tp); }
          rCalls.forEach(function (p) { parts.push(p); });
          H.push({ role: 'model', parts: parts, _m: used });
          shown = disp(); rText = ''; round++;
          if (draw || shown) paint();
          think.style.display = 'none';
          return execTools(rCalls).then(function (resp) {
            if (myCtrl.signal.aborted) return endRun(disp() ? 'stopped' : null);
            H.push({ role: 'user', parts: resp });
            think.style.display = ''; if (!shown) { bb.textContent = ''; bb.appendChild(think); }
            tries = 0; attempt();
          });
        }
        if (!rCalls.length && round === 0 && useTools && !forced && rText.length < 2500 && REFUSE_RE.test(rText)) {
          forced = true; wantsAction = true;            // it forgot it has tools: retry, and this time it must use one
          rText = ''; draw = null; bb.textContent = ''; bb.appendChild(think);
          status.textContent = 'Using its page tools\u2026';
          attempt(); return;
        }
        if (!rText && !shown) rText = '*[Empty response]*';
        if (rText) { var tp2 = { text: rText }; if (rSig) tp2.thoughtSignature = rSig; H.push({ role: 'model', parts: [tp2], _m: used }); }
        else H.push({ role: 'model', parts: [{ text: '✓' }], _m: used });
        endRun();
      }).catch(function (e) {
        if (e.name === 'AbortError') return endRun(disp() ? 'stopped' : null);
        var st = e.status, msg = e.message || String(e), retryable = st === 429 || st === 500 || st === 502 || st === 503 || st === 504;
        if (!rText && st === 400 && wantsAction && round === 0 && /tool_?config|function_?calling|allowed|mode/i.test(msg)) { wantsAction = false; attempt(); return; }
        if (!rText && st === 400 && useTools && /function|tool/i.test(msg)) { useTools = false; note('The model ' + used.replace(/^gemini-/, '') + ' can\u2019t use tools, so it can\u2019t see or control the page. Pick a Flash model from the menu.'); status.textContent = 'This model can’t use tools; answering without them…'; attempt(); return; }
        var why = st === 429 ? 'hit its limit' : 'got a busy reply';
        // busy or rate-limited: try each of the other keys first, right away
        if (!rText && retryable && KEYS.length > 1 && keyRots < KEYS.length - 1) {
          ki = (ki + 1) % KEYS.length; keyRots++; tries = 0;
          status.textContent = 'Key ' + (ki + 1) + '/' + KEYS.length + ' (last one ' + why + ')\u2026';
          attempt(); return;
        }
        // every key tried: wait and retry (longer after a rate limit, since limits reset per minute)
        if (!rText && retryable && tries < 2) {
          tries++; keyRots = 0;
          status.textContent = st === 429 ? 'Rate-limited on ' + (KEYS.length > 1 ? 'all keys' : 'your key') + ', waiting\u2026' : 'Gemini is overloaded, retrying\u2026';
          setTimeout(attempt, (st === 429 ? 4000 : 1200) * tries); return;
        }
        if (!rText && (retryable || st === 404 || (st === 400 && /model/i.test(msg))) && mi < models.length - 1) {
          mi++; tries = 0; keyRots = 0; status.textContent = 'Trying ' + models[mi].replace(/^gemini-/, '') + '…'; attempt(); return;
        }
        if (st === 429 && KEYS.length > 1) msg = 'All ' + KEYS.length + ' keys are rate-limited right now. Wait a bit and try again.';
        else if (retryable && st !== 429) msg = 'Gemini is overloaded right now' + (KEYS.length > 1 ? ' on all ' + KEYS.length + ' keys' : '') + ' and every model was busy. Try again in a minute.';
        if (!e.relay && /fetch|network|load failed/i.test(msg)) msg = RELAY_MSG;
        endRun(msg);
      });
    }
    attempt();
  }

  function regenerate() {
    if (busy || !H.length || H[H.length - 1].role !== 'model') return;
    var i = H.length - 1; while (i >= 0 && !isRealUser(H[i])) i--;
    if (i < 0) return;
    H.splice(i + 1);
    var ms = log.querySelectorAll('.m.a'); if (ms.length) ms[ms.length - 1].remove();
    run();
  }

  function send() {
    if (busy) { if (ctrl) ctrl.abort(); return; }
    var q = input.value.trim();
    if (!q && !pendingImgs.length) return;
    if (relay.need) openRelay().catch(function () {});   // inside the key press / click, so the pop-up is allowed
    var parts = [];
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
  mathBtn.hidden = !isMathia();
  for (var i = H.length - 1; i >= 0; i--) if (isRealUser(H[i])) { lastPrompt = H[i].parts.filter(function (p) { return p.text && !isCtx(p.text); }).map(function (p) { return p.text; }).join('\n'); break; }
  loadModels();
  startPersist();
  input.focus();
})();
