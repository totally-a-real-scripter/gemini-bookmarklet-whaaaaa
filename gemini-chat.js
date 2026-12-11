/*
 * Sigmund:AI bookmarklet (chat on Google Gemini, study tools, Sigmund:re games)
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
  var SOLO_SYS = 'You are Sigmund:AI, running in a separate chat window next to the user\u2019s browser tab. You cannot read or click that tab, but you can see it: call look_at_screen (the user shares the tab once, then it stays shared). ' +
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
  // Sigmund:re themes: paper, paper-2, surface, ink, line, shadow, muted, dots
  var SG_THEMES = [
    ['black', 'Black', 1, ['#0b0b0c', '#151517', '#18181b', '#f2f0ea', '#34343a', '#000', '#9a9aa3', 'rgba(255,255,255,.055)']],
    ['paper', 'Paper', 0, ['#f4efe6', '#ebe4d7', '#fffaf1', '#17130f', '#17130f', '#17130f', '#6f655a', 'rgba(23,19,15,.09)']],
    ['oled', 'OLED', 1, ['#000000', '#000000', '#000000', '#ffffff', '#262626', '#000000', '#8c8c8c', 'transparent']],
    ['midnight', 'Midnight', 1, ['#0d1321', '#141c2f', '#18223a', '#e8ecf6', '#2c3a5c', '#05080f', '#8b97b3', 'rgba(140,170,255,.07)']],
    ['slate', 'Slate', 1, ['#1e2226', '#262b30', '#2c3238', '#eceff2', '#444c55', '#111417', '#9aa4ad', 'rgba(255,255,255,.05)']],
    ['frost', 'Frost', 1, ['#1f2430', '#262c3a', '#2c3344', '#e5ecf6', '#434c60', '#11141b', '#96a3b8', 'rgba(180,210,255,.06)']],
    ['forest', 'Forest', 1, ['#0e1712', '#142019', '#19281f', '#e7f0e6', '#2d4435', '#050a07', '#8fa596', 'rgba(150,220,170,.06)']],
    ['mocha', 'Mocha', 1, ['#1a1411', '#231b17', '#2a211c', '#f3e9df', '#4a3a31', '#0c0806', '#b09c8c', 'rgba(255,220,190,.06)']],
    ['vampire', 'Vampire', 1, ['#16111c', '#1e1726', '#241b2e', '#f4ecff', '#4a3560', '#07040a', '#a894c0', 'rgba(255,90,120,.06)']],
    ['arcade', 'Arcade', 1, ['#140a24', '#1d1033', '#231440', '#fbeaff', '#ff4fd8', '#05010c', '#b69bd6', 'rgba(255,79,216,.08)']],
    ['terminal', 'Terminal', 1, ['#000000', '#04100a', '#07150b', '#7dff9b', '#1f5a2d', '#000000', '#3fae5c', 'rgba(125,255,155,.07)']],
    ['candy', 'Candy', 0, ['#fff0f6', '#ffe1ee', '#fffafc', '#3a1030', '#3a1030', '#3a1030', '#8a5a78', 'rgba(58,16,48,.08)']],
    ['lavender', 'Lavender', 0, ['#efe9fb', '#e2d8f7', '#faf7ff', '#2a1d45', '#2a1d45', '#2a1d45', '#6d5e8e', 'rgba(42,29,69,.08)']],
    ['matcha', 'Matcha', 0, ['#e7efd9', '#d9e5c6', '#f6f9ef', '#1f2e14', '#1f2e14', '#1f2e14', '#5a6b48', 'rgba(31,46,20,.08)']],
    ['seafoam', 'Seafoam', 0, ['#e9f6f4', '#d8eeea', '#f7fdfc', '#0d2b33', '#0d2b33', '#0d2b33', '#4f6f75', 'rgba(13,43,51,.08)']],
    ['sunset', 'Sunset', 0, ['#ffe9d6', '#ffd9bd', '#fff6ee', '#3a1a0c', '#3a1a0c', '#3a1a0c', '#8a5a42', 'rgba(58,26,12,.08)']],
    ['retro-98', 'Retro 98', 0, ['#008080', '#c0c0c0', '#c0c0c0', '#000000', '#000000', '#000000', '#404040', 'transparent']],
    ['gold', 'Gold', 1, ['#0d0a04', '#17120a', '#1c160b', '#fff3cf', '#d4a82a', '#000', '#c4ab6c', 'rgba(255,204,51,.09)']],
    ['rainbow', 'Rainbow', 1, ['#0c0c12', '#14141d', '#181822', '#f5f3ff', 'hsl(var(--hue) 90% 62%)', 'hsl(calc(var(--hue) + 180) 80% 35%)', '#a3a0b8', 'hsl(var(--hue) 90% 70% / .12)']]
  ];
  var SG_ACCENTS = [['mustard', '#ffc93c'], ['tomato', '#ff5a36'], ['teal', '#1fc7b2'], ['lilac', '#b39cff'], ['sky', '#57b7ff'], ['lime', '#b8e05a'], ['pink', '#ff8ad8']];
  if (!S.th) S.th = S.theme === 'light' ? 'paper' : 'black';
  if (!S.acc) S.acc = 'mustard';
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
  var VERSION = '7.0';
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
    // ---------- study tools ----------
    '[hidden]{display:none!important}',
    '.tabs{display:flex;gap:2px;margin:8px 10px 0;padding:3px;flex:none;background:var(--bg2);border:1px solid var(--bd);border-radius:13px;container-type:inline-size}',
    '.tab{flex:1;min-width:0;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:30px;padding:0 3px;border:0;border-radius:10px;background:none;color:var(--mut);font-size:11.5px;letter-spacing:-.01em;font-weight:620;cursor:pointer;transition:background .2s,color .2s,box-shadow .2s}',
    '.tab svg{width:14px;height:14px;flex:none;transition:color .2s}',
    '.tab span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.tab:hover{color:var(--fg);background:var(--hov)}',
    '.tab.on{color:var(--fg);background:var(--hi);box-shadow:0 1px 4px rgba(0,0,0,.18),inset 0 0 0 1px var(--bd)}',
    '.tab.on svg{color:var(--ac)}',
    '@container (max-width:372px){.tab span{display:none}.tab{gap:0}}',
    '.hd{container-type:inline-size}',
    '@container (max-width:400px){.mp{display:none}}',
    '@container (max-width:330px){.cn{display:none}}',
    '.tvh{display:none;flex:1;min-height:0;flex-direction:column}',
    '.p.tv .log,.p.tv .ft{display:none}',
    '.p.tv .tvh{display:flex}',
    '.pane{flex:1;min-height:0;display:flex;flex-direction:column;gap:9px;padding:10px 12px 12px;overflow:auto;scrollbar-width:thin;scrollbar-color:var(--hov) transparent;animation:up .25s ease both}',
    '.sp{flex:1}',
    '.tchip{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;padding:0 12px;border-radius:999px;border:1px solid var(--bd);background:var(--bg2);color:var(--mut);font-size:12px;font-weight:620;cursor:pointer;white-space:nowrap;transition:color .2s,background .2s,border-color .2s,transform .15s}',
    '.tchip svg{flex:none}',
    '.tchip:hover{color:var(--fg);border-color:var(--ubd)}',
    '.tchip:active{transform:scale(.95)}',
    '.tchip.on{color:var(--fg);background:var(--ub);border-color:var(--ubd)}',
    '.tchip.on svg{color:var(--ac)}',
    '.tchip.sm{height:26px;padding:0 10px;font-size:11.5px}',
    '.tchip.warn{color:var(--er);border-color:var(--er);background:rgba(255,90,110,.1)}',
    '.shake{animation:shake .32s}',
    '@keyframes shake{20%{transform:translateX(-6px)}40%{transform:translateX(5px)}60%{transform:translateX(-3px)}80%{transform:translateX(2px)}}',
    // calculator
    '.chh{display:flex;align-items:center;gap:6px;min-height:26px;flex:none}',
    '.chist{flex:1 1 0;min-height:40px;overflow-y:auto;display:flex;flex-direction:column;gap:1px;margin:0 -4px;scrollbar-width:thin;scrollbar-color:var(--hov) transparent}',
    '.chist .emp{margin:auto;color:var(--mut);font-size:12px;opacity:.75}',
    '.hrow{position:relative;display:flex;flex-direction:column;align-items:flex-end;gap:1px;padding:6px 10px;border-radius:11px;cursor:pointer;text-align:right;transition:background .15s}',
    '.hrow:first-child{margin-top:auto}',
    '.hrow:hover{background:var(--hov)}',
    '.hrow .he{font-size:12px;color:var(--mut);overflow-wrap:anywhere;font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace}',
    '.hrow .hr{font-size:16px;font-weight:650;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}',
    '.hrow .hf{font-size:12px;color:var(--ac);font-weight:650}',
    '.hrow .ha{position:absolute;left:4px;top:50%;transform:translateY(-50%);display:none;gap:2px}',
    '.hrow:hover .ha{display:flex}',
    '@media (hover:none){.hrow .ha{display:flex}}',
    '.cdisp{position:relative;flex:none;padding:10px 12px 8px;background:var(--bg3);border:1px solid var(--bd);border-radius:15px;transition:border-color .2s,box-shadow .2s}',
    '.cdisp:focus-within{border-color:var(--ubd);box-shadow:0 0 0 3px var(--ub)}',
    '.cexp{width:100%;border:0;outline:0;background:none;color:var(--fg);font-size:22px;font-weight:560;text-align:right;font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace;padding:6px 0 0;caret-color:var(--ac)}',
    '.cexp::placeholder{color:var(--mut);opacity:.6}',
    '.cprev{min-height:18px;margin-top:2px;text-align:right;font-size:13px;font-weight:550;color:var(--mut);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.cprev.er{color:var(--er)}',
    '.cmode{position:absolute;left:11px;top:8px;font-size:9.5px;font-weight:750;letter-spacing:.08em;color:var(--mut);opacity:.8}',
    '.keys{display:grid;grid-template-columns:repeat(5,1fr);grid-template-rows:repeat(7,1fr);gap:5px;flex:0 1 310px;min-height:226px}',
    '.ck{border:0;border-radius:12px;background:var(--bg2);color:var(--fg);font-size:15.5px;font-weight:560;cursor:pointer;box-shadow:inset 0 0 0 1px var(--bd);transition:background .15s,transform .1s,color .15s;user-select:none;-webkit-user-select:none;touch-action:manipulation}',
    '.ck:hover{background:var(--hov)}',
    '.ck:active{transform:scale(.93)}',
    '.ck.fn{font-size:13px;color:var(--mut);font-weight:620}',
    '.ck.fn:hover{color:var(--fg)}',
    '.ck.op{color:var(--ac);font-size:18px;font-weight:600}',
    '.ck.ac{color:var(--er);font-weight:750;font-size:12.5px}',
    '.ck.md{font-size:11px;font-weight:750;letter-spacing:.06em;color:var(--ac)}',
    '.ck.eq{grid-row:span 2;color:#fff;font-size:22px;background:linear-gradient(135deg,#4f8cff 0%,#9b6bff 50%,#ff6fae 100%);background-size:200% 200%;animation:flow 6s ease infinite;box-shadow:0 8px 20px -8px rgba(130,100,255,.9)}',
    '.ck.eq:hover{background:linear-gradient(135deg,#4f8cff 0%,#9b6bff 50%,#ff6fae 100%);background-size:200% 200%;filter:brightness(1.1)}',
    // grapher
    '.gbox{position:relative;flex:1;min-height:170px;border-radius:15px;overflow:hidden;background:var(--bg3);border:1px solid var(--bd);touch-action:none}',
    '.gbox canvas,.gcard canvas{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:crosshair}',
    '.gbox.pan canvas{cursor:grabbing}',
    '.gctl{position:absolute;right:8px;top:8px;display:flex;flex-direction:column;gap:4px;z-index:2}',
    '.gctl .ib{width:30px;height:30px;color:var(--fg);background:var(--bg);box-shadow:inset 0 0 0 1px var(--bd),0 4px 12px -6px rgba(0,0,0,.5);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}',
    '.gtip{position:absolute;z-index:3;pointer-events:none;display:none;padding:4px 9px;border-radius:9px;font-size:11.5px;font-weight:600;white-space:nowrap;color:var(--fg);background:var(--bg);border:1px solid var(--bd);box-shadow:0 8px 20px -8px rgba(0,0,0,.55);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);font-variant-numeric:tabular-nums}',
    '.gtip b{font-weight:750;color:var(--ac)}',
    '.gfns{display:flex;flex-direction:column;gap:5px;flex:none;max-height:42%;overflow-y:auto;scrollbar-width:thin}',
    '.gfn{display:flex;align-items:center;gap:7px;padding:3px 3px 3px 9px;background:var(--bg2);border:1px solid var(--bd);border-radius:12px;transition:border-color .2s,box-shadow .2s}',
    '.gfn:focus-within{border-color:var(--ubd);box-shadow:0 0 0 3px var(--ub)}',
    '.gfn.bad{border-color:var(--er)}',
    '.ger{font-size:11px;color:var(--er);padding:2px 0 0 12px}',
    '.ger:empty{display:none}',
    '.gdot{width:14px;height:14px;border-radius:50%;flex:none;padding:0;cursor:pointer;border:2px solid currentColor;background:currentColor;box-shadow:0 0 8px -1px currentColor;transition:background .2s,box-shadow .2s}',
    '.gdot.off{background:transparent;box-shadow:none}',
    '.gfn .lab{font:italic 13px Georgia,"Times New Roman",serif;color:var(--mut);flex:none}',
    '.gfn input{flex:1;min-width:0;border:0;outline:0;background:none;color:var(--fg);font-size:14px;font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace;padding:5px 0}',
    '.gfn input::placeholder{color:var(--mut);opacity:.55}',
    '.gbar{display:flex;align-items:center;gap:6px;flex:none}',
    '.gcard{margin:2px 0 10px;border:1px solid var(--bd);border-radius:15px;overflow:hidden;background:var(--bg3);animation:up .3s ease both}',
    '.gcard .gc{position:relative;height:220px}',
    '.gleg{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;padding:8px 10px;border-top:1px solid var(--bd);font-size:12px}',
    '.gleg>span{display:inline-flex;align-items:center;gap:6px}',
    '.gleg i{display:inline-block;width:12px;height:3px;border-radius:2px}',
    '.gleg code{font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace;font-size:11.5px}',
    '.gleg .tchip{margin-left:auto}',
    // timer
    '.tmr{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;min-height:0}',
    '.ring{position:relative;width:min(220px,100%);aspect-ratio:1;flex:none}',
    '.ring svg{width:100%;height:100%;transform:rotate(-90deg);overflow:visible}',
    '.ring .trk{stroke:var(--hov)}',
    '.ring .arc{transition:stroke-dashoffset .35s linear;filter:drop-shadow(0 0 6px rgba(140,120,255,.45))}',
    '.ring .tt{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px}',
    '.ring .tv{font-size:46px;font-weight:720;letter-spacing:-.03em;font-variant-numeric:tabular-nums;line-height:1.1}',
    '.ring .tm{font-size:10.5px;font-weight:750;letter-spacing:.12em;text-transform:uppercase;color:var(--mut)}',
    '.ring.ding{animation:ding .9s cubic-bezier(.3,1.6,.5,1)}',
    '@keyframes ding{30%{transform:scale(1.06)}60%{transform:scale(.98)}}',
    '.presets{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px}',
    '.mins{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--mut);font-weight:600}',
    '.cmin{width:58px;height:30px;border-radius:999px;border:1px solid var(--bd);background:var(--bg2);color:var(--fg);text-align:center;font-size:12.5px;font-weight:650;outline:0;-moz-appearance:textfield}',
    '.cmin::-webkit-inner-spin-button{opacity:.4}',
    '.cmin:focus{border-color:var(--ubd);box-shadow:0 0 0 3px var(--ub)}',
    '.tbtns{display:flex;align-items:center;gap:8px}',
    '.tbtns .btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-width:104px;padding:11px 16px;font-size:13.5px;border-radius:12px}',
    '.sess{display:flex;align-items:center;gap:6px;font-size:11.5px;color:var(--mut)}',
    '.sess i{width:8px;height:8px;border-radius:50%;background:var(--hov);box-shadow:inset 0 0 0 1px var(--bd)}',
    '.sess i.on{background:linear-gradient(135deg,#4f8cff,#ff6fae);box-shadow:0 0 6px rgba(160,120,255,.6)}',
    '.sess span{margin-left:4px}',
    '.tpill{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 10px 0 8px;margin-right:2px;border-radius:999px;border:1px solid var(--ubd);background:var(--ub);color:var(--fg);font-size:11.5px;font-weight:750;font-variant-numeric:tabular-nums;cursor:pointer;flex:none;animation:up .25s ease both}',
    '.tpill svg{color:var(--ac)}',
    '.tpill.brk{border-color:rgba(47,211,154,.45);background:rgba(47,211,154,.12)}',
    '.tpill.brk svg{color:#2fd39a}',
    // notes
    '.notes{flex:1;min-height:120px;width:100%;resize:none;padding:12px 14px;border-radius:15px;border:1px solid var(--bd);background:var(--bg3);color:var(--fg);font:inherit;font-size:13.5px;line-height:1.6;outline:0;transition:border-color .2s,box-shadow .2s;scrollbar-width:thin}',
    '.notes:focus{border-color:var(--ubd);box-shadow:0 0 0 3px var(--ub)}',
    '.notes::placeholder{color:var(--mut);opacity:.6}',
    '.nbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;flex:none}',
    '.nbar .tchip{flex:1 1 auto}',
    '.nst{font-size:11.5px;color:var(--mut);margin-right:auto;font-variant-numeric:tabular-nums}',
    // games
    '.gmenu{display:grid;grid-template-columns:repeat(auto-fill,minmax(128px,1fr));gap:10px;align-content:start}',
    '.gcm{display:flex;flex-direction:column;align-items:flex-start;gap:3px;padding:8px 8px 10px;border-radius:17px;border:1px solid var(--bd);background:var(--bg2);color:var(--fg);cursor:pointer;text-align:left;font:inherit;transition:transform .25s cubic-bezier(.3,1.5,.5,1),border-color .2s,box-shadow .25s}',
    '.gcm:hover{transform:translateY(-3px);border-color:var(--ubd);box-shadow:0 16px 32px -18px var(--glow)}',
    '.gcm:active{transform:scale(.97)}',
    '.gcm b{font-size:13.5px;font-weight:700;padding:4px 4px 0}',
    '.gcm small{font-size:11.5px;color:var(--mut);padding:0 4px}',
    '.gart{width:100%;height:84px;border-radius:12px;display:grid;place-items:center;color:#fff;position:relative;overflow:hidden;box-shadow:inset 0 1px 0 rgba(255,255,255,.3)}',
    '.gart:after{content:"";position:absolute;inset:0;background:radial-gradient(80% 60% at 20% 0%,rgba(255,255,255,.35),transparent 60%)}',
    '.gart span{font-size:27px;font-weight:850;letter-spacing:-.03em;text-shadow:0 2px 10px rgba(0,0,0,.25)}',
    '.gart svg{filter:drop-shadow(0 3px 8px rgba(0,0,0,.25))}',
    '.gcm:hover .gart svg,.gcm:hover .gart span{animation:float 1.6s ease-in-out infinite}',
    '.game{flex:1;min-height:0;display:flex;flex-direction:column;gap:9px}',
    '.ghead,.gsub{display:flex;align-items:center;gap:7px;flex:none}',
    '.ghead .gt2{font-weight:720;font-size:14.5px;letter-spacing:-.01em;white-space:nowrap}',
    '.score{display:flex;flex-direction:column;align-items:center;justify-content:center;min-width:54px;height:36px;padding:0 9px;border-radius:11px;background:var(--bg2);border:1px solid var(--bd)}',
    '.score small{font-size:8.5px;font-weight:750;letter-spacing:.1em;color:var(--mut);text-transform:uppercase;line-height:1.2}',
    '.score b{font-size:14.5px;font-weight:720;font-variant-numeric:tabular-nums;line-height:1.2}',
    '.gstage{position:relative;flex:1;min-height:200px;display:grid;place-items:center;outline:0;border-radius:16px}',
    '.gover{position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;border-radius:16px;color:var(--fg);background:rgba(12,11,22,.55);-webkit-backdrop-filter:blur(5px);backdrop-filter:blur(5px);animation:fd .25s ease}',
    '.light .gover{background:rgba(250,250,255,.6)}',
    '.gover b{font-size:24px;font-weight:820;letter-spacing:-.02em}',
    '.gover .gs{font-size:13px;color:var(--mut);font-weight:600}',
    '.gob{display:flex;gap:8px;margin-top:4px}',
    '.gob .btn{padding:10px 18px;font-size:13.5px;border-radius:12px}',
    '.bigplay{width:68px;height:68px;border-radius:50%;border:0;color:#fff;display:grid;place-items:center;cursor:pointer;box-shadow:0 12px 34px -8px rgba(130,100,255,.95),inset 0 1px 0 rgba(255,255,255,.35);transition:transform .2s cubic-bezier(.3,1.6,.5,1)}',
    '.bigplay:hover{transform:scale(1.07)}',
    '.bigplay:active{transform:scale(.94)}',
    '.bigplay svg{margin-left:4px}',
    '.cvs{display:block;border-radius:14px;background:var(--bg3);border:1px solid var(--bd);touch-action:none}',
    // 2048
    '.b2{position:relative;border-radius:14px;background:var(--bg3);border:1px solid var(--bd);touch-action:none;user-select:none;-webkit-user-select:none}',
    '.b2 .cell{position:absolute;left:0;top:0;border-radius:10px;background:var(--hov)}',
    '.t2{position:absolute;left:0;top:0;z-index:1;transition:transform .11s ease-in-out}',
    '.b2.nt .t2{transition:none}',
    '.t2 span{display:grid;place-items:center;width:100%;height:100%;border-radius:10px;font-weight:800;letter-spacing:-.02em;background:#34375c;color:#dfe1ff;box-shadow:inset 0 1px 0 rgba(255,255,255,.12)}',
    '.t2.new span{animation:pop2 .2s cubic-bezier(.3,1.4,.5,1) .06s both}',
    '.t2.mg span{animation:bump .22s ease}',
    '@keyframes pop2{from{transform:scale(0)}to{transform:scale(1)}}',
    '@keyframes bump{50%{transform:scale(1.16)}}',
    '.t2.v4 span{background:#3f3d78;color:#e6e4ff}',
    '.t2.v8 span{background:#5148b8;color:#fff}',
    '.t2.v16 span{background:#6250e6;color:#fff}',
    '.t2.v32 span{background:#7f55f2;color:#fff}',
    '.t2.v64 span{background:#9d57ee;color:#fff}',
    '.t2.v128 span{background:#bd58db;color:#fff;box-shadow:0 0 18px -4px rgba(189,88,219,.8)}',
    '.t2.v256 span{background:#d95cc0;color:#fff;box-shadow:0 0 20px -4px rgba(217,92,192,.8)}',
    '.t2.v512 span{background:#ec64a0;color:#fff;box-shadow:0 0 22px -4px rgba(236,100,160,.85)}',
    '.t2.v1024 span{background:#f5787f;color:#fff;box-shadow:0 0 24px -4px rgba(245,120,127,.9)}',
    '.t2.v2048 span{background:linear-gradient(135deg,#ffb547,#ff6fae);color:#fff;box-shadow:0 0 30px -2px rgba(255,160,90,.9)}',
    '.t2.vbig span{background:#1f1d33;color:#ffd27a;box-shadow:inset 0 0 0 2px #ffb547}',
    '.light .t2 span{background:#e8e9ff;color:#3b3e6b}',
    '.light .t2.v4 span{background:#d9d5ff;color:#3b3e6b}',
    '.light .t2.v8 span{background:#7d72f0;color:#fff}.light .t2.v16 span{background:#6250e6;color:#fff}.light .t2.v32 span{background:#7f55f2;color:#fff}.light .t2.v64 span{background:#9d57ee;color:#fff}',
    '.light .t2.v128 span{background:#bd58db;color:#fff}.light .t2.v256 span{background:#d95cc0;color:#fff}.light .t2.v512 span{background:#ec64a0;color:#fff}.light .t2.v1024 span{background:#f5787f;color:#fff}',
    '.light .t2.v2048 span{background:linear-gradient(135deg,#ffb547,#ff6fae);color:#fff}',
    // minesweeper
    '.gsub .tchip{height:28px}',
    '.ms{display:grid;padding:6px;border-radius:14px;background:var(--bg3);border:1px solid var(--bd);user-select:none;-webkit-user-select:none;touch-action:manipulation;-webkit-touch-callout:none}',
    '.mc{display:grid;place-items:center;border-radius:6px;font-weight:820;line-height:1;cursor:pointer;background:linear-gradient(180deg,rgba(255,255,255,.1),rgba(255,255,255,.04));box-shadow:inset 0 0 0 1px var(--bd),inset 0 1px 0 rgba(255,255,255,.08);transition:background .12s,transform .1s}',
    '.light .mc{background:linear-gradient(180deg,#fff,#eceefb);box-shadow:inset 0 0 0 1px rgba(20,20,60,.12)}',
    '.mc:hover{background:var(--ub)}',
    '.mc:active{transform:scale(.92)}',
    '.mc.o{background:rgba(0,0,0,.12);box-shadow:none;cursor:default;transform:none;animation:fd .15s ease}',
    '.light .mc.o{background:rgba(20,20,60,.04)}',
    '.mc.o.n1,.mc.o.n2,.mc.o.n3,.mc.o.n4,.mc.o.n5,.mc.o.n6,.mc.o.n7,.mc.o.n8{cursor:pointer}',
    '.mc svg{width:62%;height:62%}',
    '.mc.f svg{color:#ff6fae;filter:drop-shadow(0 0 4px rgba(255,111,174,.6))}',
    '.mc.o svg{color:var(--fg)}',
    '.mc.boom{background:rgba(255,90,110,.5)!important}',
    '.mc.wf{background:rgba(255,90,110,.18)}',
    '.mc.wf svg{color:var(--mut);filter:none;opacity:.6}',
    '.n1{color:#6b9bff}.n2{color:#2fd39a}.n3{color:#ff6b7f}.n4{color:#b18cff}.n5{color:#ffaa33}.n6{color:#33c4e0}.n7{color:var(--fg)}.n8{color:var(--mut)}',
    '.light .n1{color:#3557e0}.light .n2{color:#0f9a68}.light .n3{color:#e0344b}.light .n4{color:#7a48e0}.light .n5{color:#c77700}.light .n6{color:#0e8fa8}',
    // math sprint
    '.sprint{width:min(100%,340px);display:flex;flex-direction:column;align-items:center;gap:18px}',
    '.spbar{width:100%;height:6px;border-radius:999px;background:var(--hov);overflow:hidden}',
    '.spbar i{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,#4f8cff,#9b6bff,#ff6fae);transform-origin:left center}',
    '.spbar.low i{background:linear-gradient(90deg,#ff8a5b,#ff5f73)}',
    '.spq{font-size:46px;font-weight:820;letter-spacing:-.02em;font-variant-numeric:tabular-nums;transition:color .15s;white-space:nowrap}',
    '.spq.in{animation:qin .28s cubic-bezier(.2,1.3,.4,1)}',
    '.spq.ok{color:#2fd39a}',
    '@keyframes qin{from{opacity:0;transform:translateY(10px) scale(.95)}}',
    '.spi{width:170px;text-align:center;font-size:28px;font-weight:720;padding:10px;border-radius:15px;border:1px solid var(--bd);background:var(--bg3);color:var(--fg);outline:0;font-variant-numeric:tabular-nums;transition:border-color .2s,box-shadow .2s}',
    '.spi:focus{border-color:var(--ubd);box-shadow:0 0 0 3px var(--ub)}',
    // game library + player
    '.seg{display:flex;gap:2px;padding:3px;flex:none;border-radius:12px;background:var(--bg2);border:1px solid var(--bd)}',
    '.seg button{flex:1;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:28px;border:0;border-radius:9px;background:none;color:var(--mut);font-size:12px;font-weight:650;cursor:pointer;transition:background .2s,color .2s}',
    '.seg button:hover{color:var(--fg)}',
    '.seg button.on{background:var(--hi);color:var(--fg);box-shadow:0 1px 4px rgba(0,0,0,.18),inset 0 0 0 1px var(--bd)}',
    '.seg button.on svg{color:var(--ac)}',
    '.seg small{font-size:10.5px;font-weight:650;color:var(--mut);font-variant-numeric:tabular-nums}',
    '.seg small:empty{display:none}',
    '.lib{flex:1;min-height:0;display:flex;flex-direction:column;gap:7px}',
    '.lsr{display:flex;gap:6px;flex:none}',
    '.lsi{flex:1;min-width:0;display:flex;align-items:center;gap:7px;height:34px;padding:0 11px;border-radius:12px;border:1px solid var(--bd);background:var(--bg3);color:var(--mut);cursor:text;transition:border-color .2s,box-shadow .2s}',
    '.lsi:focus-within{border-color:var(--ubd);box-shadow:0 0 0 3px var(--ub)}',
    '.lsi svg{flex:none}',
    '.lsi input{flex:1;min-width:0;border:0;outline:0;background:none;color:var(--fg);font-size:13px;font-family:inherit}',
    '.lsi input::placeholder{color:var(--mut);opacity:.7}',
    '.lsi input::-webkit-search-cancel-button{opacity:.5}',
    '.lsr .tchip{height:34px}',
    '.lfl{display:flex;gap:5px;overflow-x:auto;flex:none;scrollbar-width:none;-webkit-mask:linear-gradient(90deg,#000 88%,transparent);mask:linear-gradient(90deg,#000 88%,transparent);padding-right:24px}',
    '.lfl::-webkit-scrollbar{display:none}',
    '.lfl .tchip{height:26px;padding:0 10px;font-size:11.5px;flex:none}',
    '.lcount{font-size:11px;color:var(--mut);flex:none;padding:0 2px;font-variant-numeric:tabular-nums}',
    '.lcount:empty{display:none}',
    '.lgrid{flex:1;min-height:0;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(122px,1fr));gap:10px 9px;align-content:start;padding:2px 2px 6px;margin:0 -2px;scrollbar-width:thin;scrollbar-color:var(--hov) transparent}',
    '.lc{position:relative;display:flex;flex-direction:column;gap:5px;cursor:pointer;outline:0;border-radius:12px;min-width:0}',
    '.lc:focus-visible .lth{box-shadow:0 0 0 2px var(--ac)}',
    '.lth{position:relative;aspect-ratio:16/9;border-radius:11px;overflow:hidden;background:linear-gradient(135deg,#2c2a56,#55305f);box-shadow:inset 0 0 0 1px var(--bd);transition:transform .22s cubic-bezier(.3,1.5,.5,1),box-shadow .2s}',
    '.lth>span{position:absolute;inset:0;display:grid;place-items:center;font-size:19px;font-weight:800;color:rgba(255,255,255,.8);letter-spacing:.02em}',
    '.lth img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;opacity:0;transition:opacity .3s}',
    '.lth img.in{opacity:1}',
    '.lc:hover .lth{transform:translateY(-2px);box-shadow:inset 0 0 0 1px var(--ubd),0 14px 26px -16px var(--glow)}',
    '.lc:active .lth{transform:scale(.97)}',
    '.lc b{font-size:12px;font-weight:650;line-height:1.25;padding:0 2px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow-wrap:anywhere}',
    '.lc small{font-size:10.5px;color:var(--mut);padding:0 2px;margin-top:-3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.lst{position:absolute;top:5px;right:5px;z-index:1;width:26px;height:26px;padding:0;border:0;border-radius:8px;display:grid;place-items:center;background:rgba(10,10,20,.55);color:#fff;cursor:pointer;opacity:0;transition:opacity .15s,transform .15s;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}',
    '.lc:hover .lst,.lst.on,.lc:focus-within .lst{opacity:1}',
    '.lst:hover{transform:scale(1.1)}',
    '.lst.on{color:#ffc247}',
    '@media (hover:none){.lst{opacity:1}}',
    '.lmsg{grid-column:1/-1;display:flex;flex-direction:column;align-items:center;gap:12px;padding:48px 10px;text-align:center;color:var(--mut);font-size:12.5px}',
    '.lmore{grid-column:1/-1;height:1px}',
    '.gp{position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;background:rgba(6,6,14,.82);animation:fd .2s ease;font:14px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}',
    '.gpw{width:min(1280px,94vw);height:min(860px,90vh);display:flex;flex-direction:column;border-radius:18px;overflow:hidden;background:#0c0b16;border:1px solid rgba(255,255,255,.1)}',
    '.gp.max{background:#000}',
    '.gpw.max,.gpw.max:fullscreen{width:100vw;height:100vh;border-radius:0;border:0;box-shadow:none}',
    '.gpb{display:flex;align-items:center;gap:8px;padding:7px 8px 7px 16px;color:#eeeef6;background:rgba(255,255,255,.035);border-bottom:1px solid rgba(255,255,255,.08);flex:none}',
    '.gpb .ib{color:#b4b4c8}',
    '.gpb .ib:hover{color:#fff;background:rgba(255,255,255,.1)}',
    '.gpb .ib.x:hover{background:rgba(255,90,110,.2);color:#ff7f8f}',
    '.gpt{font-weight:680;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}',
    '.gpp{flex:none;font-size:11px;font-weight:650;color:#a3a3ba;padding:2px 9px;border-radius:999px;background:rgba(255,255,255,.08)}',
    '.gpf{position:relative;flex:1;min-height:0;background:#000}',
    '.gpf iframe{position:absolute;inset:0;width:100%;height:100%;border:0;display:block;background:#000}',
    '.gpmsg{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:20px;color:#c9c9d8;text-align:center}',
    '.gpmsg b{font-size:15px;color:#eeeef6}',
    '.gspin{width:30px;height:30px;border-radius:50%;border:3px solid rgba(255,255,255,.12);border-top-color:#9b6bff;animation:gsr .8s linear infinite}',
    '@keyframes gsr{to{transform:rotate(360deg)}}',
    // ================= Sigmund:AI look (matches Sigmund:re: flat paper, mustard + tomato, hard shadows) =================
    '.dark{--bg:#111113;--bg2:#1b1b1f;--bg3:#0b0b0c;--fg:#f2f0ea;--mut:#9a9aa3;--bd:#34343a;--hi:#26262b;--hov:rgba(255,255,255,.07);--ub:rgba(255,201,60,.12);--ubd:#ffc93c;--er:#ff5a36;--ac:#ffc93c;--glow:rgba(0,0,0,.6);--au:0;--sh:#000;--line:#3a3a41;--mus:#ffc93c;--tom:#ff5a36;--tea:#1fc7b2;--dots:rgba(255,255,255,.05)}',
    '.light{--bg:#f6f1e6;--bg2:#fffdf7;--bg3:#efe8d9;--fg:#17130f;--mut:#6d665c;--bd:#cfc6b4;--hi:#fffdf7;--hov:rgba(23,19,15,.07);--ub:rgba(255,201,60,.28);--ubd:#17130f;--er:#d63c18;--ac:#d63c18;--glow:rgba(23,19,15,.35);--au:0;--sh:#17130f;--line:#17130f;--mus:#ffc93c;--tom:#ff5a36;--tea:#15a08f;--dots:rgba(23,19,15,.07)}',
    '.p{font-family:"Space Grotesk",Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--bg);background-image:radial-gradient(var(--dots) 1px,transparent 1.2px);background-size:22px 22px;-webkit-backdrop-filter:none;backdrop-filter:none;border:2px solid var(--line);border-radius:16px;box-shadow:7px 7px 0 var(--sh)}',
    '.p:before,.p:after{display:none}',
    '.p.solo{border:0;box-shadow:none}',
    '.grad{background:var(--mus);color:#17130f!important;animation:none}',
    '.gt{background:none;-webkit-background-clip:border-box;background-clip:border-box;color:var(--fg)}',
    '.hd:after{background:var(--line);height:2px;left:0;right:0}',
    '.sgb{display:inline-flex;align-items:baseline;line-height:1;font-weight:700;letter-spacing:-.5px;font-size:17px;padding:6px 10px 7px;white-space:nowrap;border:2px solid #17130f;border-radius:9px;background:var(--mus);color:#17130f;box-shadow:3px 3px 0 var(--sh);transform:rotate(-2deg);transition:transform .15s;flex:none;cursor:grab}',
    '.sgb:hover{transform:rotate(0)}',
    '.sgb b{font-weight:700;color:var(--tom);-webkit-text-stroke:.6px #17130f;margin-left:1px}',
    '.sgb i{width:7px;height:7px;border-radius:50%;background:#15a08f;border:1.5px solid #17130f;margin-left:7px;align-self:center;font-style:normal}',
    '.logo{border-radius:9px;border:2px solid #17130f;color:#17130f;box-shadow:2px 2px 0 var(--sh);font:800 12px/1 "Space Grotesk",system-ui,sans-serif;letter-spacing:-.3px}',
    '.logo svg{filter:none}',
    '.logo span{color:#17130f}.logo span b{color:var(--tom);-webkit-text-stroke:.5px #17130f}',
    '.empty .logo{width:64px;height:64px;border-radius:16px;font-size:26px;box-shadow:5px 5px 0 var(--sh);transform:rotate(-4deg);animation:float 4s ease-in-out infinite}',
    '.empty .logo:before{display:none}',
    '.m.a.busy>.logo:before{display:none}',
    '.m.a.busy>.logo{animation:sgbob .9s ease-in-out infinite}',
    '@keyframes sgbob{50%{transform:translate(-1px,-2px) rotate(-6deg)}}',
    '.m.u .bb{color:#17130f;background:var(--mus);border:2px solid #17130f;border-radius:14px 14px 4px 14px;box-shadow:3px 3px 0 var(--sh)}',
    '.think i,.think i:nth-child(2),.think i:nth-child(3){background:var(--mus);box-shadow:none;border:1.5px solid #17130f}',
    '.done .box{background:var(--mus);border-color:#17130f;color:#17130f}',
    '.md blockquote{border-image:none;border-left:3px solid var(--tom)}',
    '.md hr{background:var(--bd)}',
    '.md code{font-family:"JetBrains Mono",ui-monospace,Menlo,Consolas,monospace}',
    '.sw input:checked+.tog{background:var(--mus);box-shadow:inset 0 0 0 2px #17130f}',
    '.sw input:checked+.tog:after{background:#17130f}',
    '.comp{border:2px solid var(--line);border-radius:14px;background:var(--bg2);box-shadow:3px 3px 0 var(--sh)}',
    '.comp:focus-within{border-color:var(--line);background:var(--bg2);box-shadow:5px 5px 0 var(--tom);transform:translate(-1px,-1px)}',
    '.comp{transition:transform .12s,box-shadow .12s}',
    '.go{color:#17130f;border:2px solid #17130f;border-radius:10px;box-shadow:2px 2px 0 var(--sh)}',
    '.go:hover{filter:none;transform:translate(-1px,-1px);box-shadow:3px 3px 0 var(--sh)}',
    '.go:active{transform:translate(1px,1px);box-shadow:0 0 0 var(--sh)}',
    '.ask{border:2px solid var(--line);background:var(--bg2);box-shadow:3px 3px 0 var(--sh)}',
    '.ask:before{background:var(--tom);width:4px}',
    '.btn{border-radius:10px;font-family:inherit}',
    '.btn.grad,.btn.ghost,.btn.danger{border:2px solid var(--line);box-shadow:2px 2px 0 var(--sh);transition:transform .12s,box-shadow .12s}',
    '.btn.grad{border-color:#17130f;color:#17130f}',
    '.btn:hover{filter:none;transform:translate(-1px,-1px);box-shadow:3px 3px 0 var(--sh)}',
    '.btn:active{transform:translate(1px,1px);box-shadow:0 0 0 var(--sh)}',
    '.tip{border:2px solid var(--line);border-radius:10px;box-shadow:4px 4px 0 var(--sh);font-family:"Space Grotesk",Inter,system-ui,sans-serif}',
    '.hl{border-color:var(--tom);box-shadow:0 0 0 4px rgba(255,90,54,.25),0 0 28px rgba(255,90,54,.5)}',
    '.qa{border:2px solid var(--line);box-shadow:3px 3px 0 var(--sh)}',
    '.mp select{border:2px solid var(--line);font-family:inherit}',
    '.mp select:hover,.mp select:focus{border-color:var(--line);background:var(--ub)}',
    '.ib:hover{transform:none}',
    '.ib.on{color:#17130f;background:var(--mus);box-shadow:inset 0 0 0 2px #17130f}',
    '.hd:has(.tpill:not([hidden])) .mp{display:none}',
    '@container (max-width:372px){.sgb{font-size:14.5px;padding:5px 8px 6px}.sgb i{display:none}.tpill{padding:0 8px}.tpill svg{display:none}.hd .ib{width:28px}}',
    '.light .ib.on{color:#17130f}',
    // tabs, chips, panes
    '.tabs{border:2px solid var(--line);border-radius:12px;background:var(--bg2);box-shadow:3px 3px 0 var(--sh)}',
    '.tab{font-family:inherit;font-weight:650}',
    '.tab.on{background:var(--mus);color:#17130f;box-shadow:inset 0 0 0 2px #17130f}',
    '.tab.on svg{color:#17130f}',
    '.seg{border:2px solid var(--line);background:var(--bg2);box-shadow:2px 2px 0 var(--sh)}',
    '.seg button{font-family:inherit}',
    '.seg button.on{background:var(--mus);color:#17130f;box-shadow:inset 0 0 0 2px #17130f}',
    '.seg button.on svg,.seg button.on small{color:#17130f}',
    '.tchip{border:2px solid var(--line);font-family:inherit;font-weight:650}',
    '.tchip:hover{border-color:var(--line);color:var(--fg);background:var(--hov)}',
    '.tchip.on{background:var(--mus);color:#17130f;border-color:#17130f}',
    '.tchip.on svg{color:#17130f}',
    '.lbl,.lcount,.nst,.score small,.cmode,.ring .tm,.gpp,.lc small{font-family:"JetBrains Mono",ui-monospace,Menlo,Consolas,monospace;letter-spacing:.06em}',
    '.lc small{text-transform:uppercase;font-size:9.5px}',
    // calculator + graph + inputs
    '.cdisp,.gbox,.notes,.lsi,.gfn,.gcard,.cmin,.spi{border:2px solid var(--line)}',
    '.cdisp:focus-within,.notes:focus,.lsi:focus-within,.gfn:focus-within,.spi:focus,.cmin:focus{border-color:var(--line);box-shadow:4px 4px 0 var(--tom)}',
    '.gbox,.gcard{box-shadow:4px 4px 0 var(--sh)}',
    '.cexp,.gfn input,.hrow .he{font-family:"JetBrains Mono",ui-monospace,Menlo,Consolas,monospace}',
    '.ck{font-family:inherit;box-shadow:inset 0 0 0 1.5px var(--bd)}',
    '.ck:active{transform:translateY(1px)}',
    '.ck.op,.ck.md{color:var(--tom)}',
    '.light .ck.op,.light .ck.md{color:#d63c18}',
    '.ck.eq,.ck.eq:hover{background:var(--mus);color:#17130f;animation:none;border:2px solid #17130f;box-shadow:3px 3px 0 var(--sh);filter:none}',
    '.hrow .hf{color:var(--tom)}',
    '.gtip b{color:var(--tom)}',
    '.gctl .ib{border-radius:9px;box-shadow:inset 0 0 0 2px var(--line),2px 2px 0 var(--sh)}',
    // timer
    '.ring .arc{filter:none}',
    '.sess i.on{background:var(--mus);box-shadow:inset 0 0 0 1.5px #17130f}',
    '.tpill{border:2px solid #17130f;background:var(--mus);color:#17130f;box-shadow:2px 2px 0 var(--sh)}',
    '.tpill svg{color:#17130f}',
    '.tpill.brk{border-color:#17130f;background:var(--tea)}',
    '.tpill.brk svg{color:#17130f}',
    // games
    '.gcm{border:2px solid var(--line);box-shadow:4px 4px 0 var(--sh);transition:transform .12s,box-shadow .12s}',
    '.gcm:hover{transform:translate(-2px,-2px);box-shadow:6px 6px 0 var(--sh);border-color:var(--line)}',
    '.gcm:active{transform:translate(2px,2px);box-shadow:1px 1px 0 var(--sh)}',
    '.gart{border:2px solid #17130f;box-shadow:none;color:#17130f}',
    '.gart:after{display:none}',
    '.gart span{text-shadow:none}',
    '.gart svg{filter:none}',
    '.score{border:2px solid var(--line)}',
    '.bigplay{color:#17130f;border:2px solid #17130f;box-shadow:4px 4px 0 var(--sh)}',
    '.bigplay:hover{transform:translate(-2px,-2px);box-shadow:6px 6px 0 var(--sh)}',
    '.gover b{font-weight:700}',
    '.lth{border:2px solid var(--line);box-shadow:3px 3px 0 var(--sh);background:linear-gradient(135deg,#2a2620,#3a2a22)}',
    '.lc:hover .lth{transform:translate(-2px,-2px);box-shadow:5px 5px 0 var(--sh)}',
    '.lc:active .lth{transform:translate(2px,2px);box-shadow:1px 1px 0 var(--sh)}',
    '.lst.on{color:var(--mus)}',
    '.b2,.ms,.cvs{border:2px solid var(--line);box-shadow:4px 4px 0 var(--sh)}',
    '.t2 span{background:#2a2a30;color:#f2f0ea;box-shadow:none;border:2px solid #17130f}',
    '.t2.v4 span{background:#3b3630;color:#f2f0ea}',
    '.t2.v8 span,.light .t2.v8 span{background:#ffc93c;color:#17130f}',
    '.t2.v16 span,.light .t2.v16 span{background:#ffa53c;color:#17130f}',
    '.t2.v32 span,.light .t2.v32 span{background:#ff7a3c;color:#17130f}',
    '.t2.v64 span,.light .t2.v64 span{background:#ff5a36;color:#fff}',
    '.t2.v128 span,.light .t2.v128 span{background:#1fc7b2;color:#17130f;box-shadow:none}',
    '.t2.v256 span,.light .t2.v256 span{background:#15a08f;color:#fff;box-shadow:none}',
    '.t2.v512 span,.light .t2.v512 span{background:#57b7ff;color:#17130f;box-shadow:none}',
    '.t2.v1024 span,.light .t2.v1024 span{background:#b39cff;color:#17130f;box-shadow:none}',
    '.t2.v2048 span,.light .t2.v2048 span{background:#ff8ad8;color:#17130f;box-shadow:3px 3px 0 #17130f}',
    '.t2.vbig span{background:#17130f;color:#ffc93c;box-shadow:inset 0 0 0 2px #ffc93c}',
    '.light .t2 span{background:#fffdf7;color:#17130f}',
    '.light .t2.v4 span{background:#efe3c8;color:#17130f}',
    '.mc{background:var(--bg2);box-shadow:inset 0 0 0 1.5px var(--bd)}',
    '.light .mc{background:#fffdf7;box-shadow:inset 0 0 0 1.5px #cfc6b4}',
    '.mc:hover{background:var(--ub)}',
    '.mc.f svg{color:var(--tom);filter:none}',
    '.spbar{border:2px solid var(--line);height:10px}',
    '.spbar i{background:var(--mus)}',
    '.spbar.low i{background:var(--tom)}',
    '.gspin{border-top-color:#ffc93c}',
    '.gp{font-family:"Space Grotesk",Inter,system-ui,sans-serif}',
    '.gpw{background:#0b0b0c;border:2px solid #3a3a41;border-radius:16px;box-shadow:9px 9px 0 #000}',
    '.gpb{border-bottom:2px solid #3a3a41;background:#151517}',
    '.gpp{background:#ffc93c;color:#17130f;border:1.5px solid #17130f}',
    '.gpnote{display:flex;align-items:center;gap:9px;padding:8px 8px 8px 14px;background:#ffc93c;color:#17130f;font-size:12.5px;font-weight:600;border-bottom:2px solid #17130f;flex:none}',
    '.gpnote span{flex:1}',
    '.gpmain{flex:1;min-height:0;display:flex}',
    '.gpmain .gpf{flex:1;min-width:0}',
    '.gpcb{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 11px;border-radius:999px;border:2px solid #17130f;background:#ffc93c;color:#17130f;font:700 12px/1 "Space Grotesk",system-ui,sans-serif;cursor:pointer;margin-right:4px}',
    '.gpcb.on{background:#ff5a36;color:#fff}',
    '.gch{width:min(360px,42%);flex:none;display:flex;flex-direction:column;min-height:0;background:#111113;color:#f2f0ea;border-left:2px solid #3a3a41;font:13px/1.45 "Space Grotesk",system-ui,sans-serif}',
    '.gchh{display:flex;align-items:center;gap:7px;padding:10px 12px 6px;color:#ffc93c}',
    '.gchh b{color:#f2f0ea;font-size:14px}',
    '.gchn{margin-left:auto;font:600 10.5px "JetBrains Mono",ui-monospace,monospace;color:#9a9aa3;text-transform:uppercase;letter-spacing:.05em}',
    '.gcht{display:flex;gap:3px;padding:3px;margin:0 10px 6px;border:2px solid #3a3a41;border-radius:10px;background:#1b1b1f}',
    '.gcht button{flex:1;border:0;border-radius:7px;background:none;color:#9a9aa3;font:650 11.5px "Space Grotesk",system-ui,sans-serif;padding:6px 2px;cursor:pointer;white-space:nowrap}',
    '.gcht button.on{background:#ffc93c;color:#17130f}',
    '.gche{margin:0 10px 6px;padding:7px 10px;border-radius:9px;background:rgba(255,90,54,.15);color:#ff8a6e;font-size:12px}',
    '.gchb{flex:1;overflow-y:auto;padding:2px 10px 12px;display:flex;flex-direction:column;gap:7px;scrollbar-width:thin;scrollbar-color:#34343a transparent}',
    '.gchrow{display:flex;align-items:center;gap:6px}',
    '.gchrow.wrap{flex-wrap:wrap}',
    '.gchi{flex:1;min-width:0;height:32px;padding:0 10px;border-radius:9px;border:2px solid #3a3a41;background:#0b0b0c;color:#f2f0ea;font:13px "Space Grotesk",system-ui,sans-serif;outline:0}',
    '.gchi:focus{border-color:#ffc93c}',
    'textarea.gchi{height:auto;padding:8px 10px;font:12px/1.45 "JetBrains Mono",ui-monospace,monospace;resize:vertical}',
    'select.gchi{cursor:pointer}',
    '.gch .tchip{color:#f2f0ea;border-color:#3a3a41;background:#1b1b1f;font-family:"Space Grotesk",system-ui,sans-serif}',
    '.gch .tchip.go,.gch .tchip.on{background:#ffc93c;color:#17130f;border-color:#17130f}',
    '.gch .tchip:disabled{opacity:.4;cursor:default}',
    '.gch .tchip{flex:none}',
    '.gchr{flex:1;accent-color:#ffc93c}',
    '.gchp{flex:1;height:10px;border-radius:999px;border:2px solid #3a3a41;overflow:hidden}',
    '.gchp i{display:block;height:100%;width:0;background:#ffc93c;transition:width .2s}',
    '.gchs{font-size:12px;color:#9a9aa3;padding:2px 0}',
    '.gchtab{display:flex;flex-direction:column;border:2px solid #3a3a41;border-radius:10px;overflow:hidden}',
    '.gchth,.gchtr{display:grid;grid-template-columns:1fr 70px 80px 34px;align-items:center;gap:6px;padding:4px 8px}',
    '.gchth{font:700 10px "JetBrains Mono",monospace;text-transform:uppercase;letter-spacing:.06em;color:#9a9aa3;background:#1b1b1f}',
    '.gchtr{border-top:1px solid #26262b;font-size:12px}',
    '.gchtr label{display:flex;align-items:center;gap:6px;min-width:0}',
    '.gchtr code,.gchsub code{font:11px "JetBrains Mono",monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.gchtr .now,.gchit .now{color:#ffc93c;font-weight:700;font-variant-numeric:tabular-nums}',
    '.gchtr .tchip{height:24px;padding:0 8px}',
    '.gchit{display:flex;flex-direction:column;gap:5px;padding:8px;border:2px solid #3a3a41;border-radius:11px;background:#1b1b1f}',
    '.gchit.frz{border-color:#57b7ff}',
    '.gchnm{height:28px}',
    '.gchsub{display:flex;gap:8px;align-items:center;color:#9a9aa3}',
    '.gchf{display:inline-flex;align-items:center;gap:4px;font-size:12px;white-space:nowrap;cursor:pointer}',
    '.gchf input,.gchtr input{accent-color:#ffc93c}',
    '.gchit .ib{color:#9a9aa3}',
    '.gchsv{display:flex;flex-direction:column;gap:5px}',
    '.gchsave{border:2px solid #3a3a41;border-radius:10px;padding:6px 8px;background:#1b1b1f}',
    '.gchsave summary{display:flex;align-items:center;gap:7px;cursor:pointer;list-style:none}',
    '.gchsave summary code{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:11.5px "JetBrains Mono",monospace}',
    '.gchsave em{font-style:normal;font-size:10px;font-weight:700;color:#17130f;background:#ffc93c;border-radius:5px;padding:1px 5px}',
    '.gchsave small{color:#9a9aa3;font-size:10.5px}',
    '.gchsave textarea{width:100%;margin:6px 0}',
    '.gchcode code{font:12px "JetBrains Mono",monospace;color:#ffc93c}',
    '.gchcode span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;color:#9a9aa3;font-size:12px}',
    '.thw{display:flex;flex-direction:column;gap:8px}',
    '.thn{color:var(--fg);text-transform:none;letter-spacing:0;font-weight:650}',
    '.thg{display:flex;flex-wrap:wrap;gap:6px}',
    '.ths{position:relative;width:34px;height:26px;padding:0;border-radius:8px;border:2px solid var(--line);cursor:pointer;overflow:hidden;transition:transform .12s,box-shadow .12s}',
    '.ths i{position:absolute;left:5px;top:5px;right:5px;bottom:5px;border:1.5px solid;border-radius:4px}',
    '.ths b{position:absolute;left:9px;top:10px;width:12px;height:3px;border-radius:2px}',
    '.ths:hover{transform:translate(-1px,-1px);box-shadow:2px 2px 0 var(--sh)}',
    '.ths.on{outline:2.5px solid var(--mus);outline-offset:2px}',
    '.tha{width:24px;height:24px;border-radius:50%;padding:0;border:2px solid #17130f;cursor:pointer;transition:transform .12s}',
    '.tha:hover{transform:scale(1.1)}',
    '.tha.on{outline:2.5px solid var(--fg);outline-offset:2px}',
    '.p[data-th="terminal"],.tip[data-th="terminal"]{font-family:"JetBrains Mono",ui-monospace,Menlo,Consolas,monospace}',
    '.p[data-th="terminal"]:after{content:"";display:block!important;position:absolute;inset:0;z-index:20;pointer-events:none;background:repeating-linear-gradient(0deg,rgba(0,0,0,.18) 0 1px,transparent 1px 3px)}',
    '.p[data-th="oled"]{background-image:none;box-shadow:none}',
    '.p[data-th="retro-98"]{border-radius:0;background-image:none}',
    '.p[data-th="retro-98"] .tabs,.p[data-th="retro-98"] .comp,.p[data-th="retro-98"] .gcm,.p[data-th="retro-98"] .ck{box-shadow:inset -2px -2px 0 #808080,inset 2px 2px 0 #fff;border-radius:0}',
    '.p[data-th="arcade"]{box-shadow:7px 7px 0 #05010c,0 0 30px rgba(255,79,216,.25)}',
    '.p[data-th="gold"] .sgb{background:linear-gradient(110deg,#b8860b 20%,#ffe27a 40%,#fff6c9 50%,#ffe27a 60%,#b8860b 80%);background-size:250% 100%;animation:gshine 3.5s linear infinite}',
    '@keyframes gshine{from{background-position:100% 0}to{background-position:-150% 0}}',
    '.mf{position:relative;display:flex;align-items:center;min-width:0;cursor:text;font-family:"Cambria Math","STIX Two Math",Cambria,"Times New Roman",serif;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;-webkit-user-select:none;user-select:none}',
    '.mf::-webkit-scrollbar{display:none}',
    '.mfv{display:inline-flex;align-items:center;white-space:nowrap;padding:2px 1px}',
    '.mfi{position:absolute;left:0;top:0;width:1px;height:1px;opacity:0;border:0;padding:0;margin:0;resize:none;overflow:hidden;font-size:16px;pointer-events:none}',
    '.mfr{display:inline-flex;align-items:center;white-space:nowrap}',
    '.mfe:not(.mft){min-width:.6em;min-height:.9em;border:1px dashed var(--mut);border-radius:2px;opacity:.6;margin:0 1px}',
    '.mfl{font-style:italic;padding:0 .02em}',
    '.mfu,.mfn{font-style:normal}',
    '.mfo{padding:0 .22em}',
    '.mfsup{display:inline-flex;font-size:.7em;align-self:center;transform:translateY(-.62em);margin-left:.04em}',
    '.mffr{display:inline-flex;flex-direction:column;align-items:center;vertical-align:middle;margin:0 .12em;font-size:.9em}',
    '.mfnu{border-bottom:1.5px solid currentColor;padding:0 .2em .08em}',
    '.mfde{padding:.08em .2em 0}',
    '.mfsq{display:inline-flex;align-items:stretch}',
    '.mfrs{font-size:1.1em;line-height:1;align-self:center}',
    '.mfrb{border-top:1.5px solid currentColor;padding:.06em .12em 0 .08em;margin-top:.08em}',
    '.mfc{display:inline-block;width:0;height:1.1em;border-left:1.5px solid var(--fg);margin:0 -.75px;animation:mfb 1s steps(1) infinite;align-self:center}',
    '@keyframes mfb{50%{opacity:0}}',
    '.mfall{background:var(--ub);border-radius:3px}',
    '.mfph{color:var(--mut);opacity:.6}',
    '.cmf{justify-content:flex-end;font-size:27px;min-height:52px;padding:14px 0 4px}',
    '.cmf .mfv{margin-left:auto}',
    '.gmf{flex:1;font-size:16.5px;min-height:32px;padding:2px 0}',
    '.mv{font-family:"Cambria Math","STIX Two Math",Cambria,"Times New Roman",serif;font-size:1.06em;white-space:nowrap}',
    '.mv .fr{display:inline-flex;flex-direction:column;vertical-align:middle;text-align:center;margin:0 2px;font-size:.92em}',
    '.mv .fr>span:first-child{border-bottom:1.5px solid currentColor;padding:0 3px 1px}',
    '.mv .fr>span:last-child{padding:1px 3px 0}',
    '.mv sup{font-size:.68em;vertical-align:.62em;line-height:0}',
    '.mv sub{font-size:.68em;vertical-align:-.3em;line-height:0}',
    '.mv .rt{border-top:1.5px solid currentColor;padding:0 2px;margin-left:1px}',
    '.mv.raw{font-family:"JetBrains Mono",ui-monospace,Menlo,Consolas,monospace;font-size:.85em;opacity:.7}',
    '.mv.ph{opacity:.35}',
    '.hrow .he .mv{font-size:13.5px;color:var(--mut)}',
    '.gin{position:relative;flex:1;min-width:0;display:flex}',
    '.gin input{flex:1}',
    '.gleg .mv{font-size:13px}',
    '.gpnote .ib{color:#17130f}',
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
  try { if (!D.getElementById('gq-fonts')) { var fl = D.createElement('link'); fl.id = 'gq-fonts'; fl.rel = 'stylesheet'; fl.href = 'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=JetBrains+Mono:wght@500;700&display=swap'; (D.head || D.documentElement).appendChild(fl); } } catch (e) {}

  function logo() { return E('div', { className: 'logo grad' }, [E('span', null, ['S', E('b', null, [':'])])]); }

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
  var header = E('div', { className: 'hd' }, [tip(E('span', { className: 'sgb' }, ['Sigmund', E('b', null, [':AI']), E('i')]), 'Your study sidekick, powered by Google\u2019s Gemini models. The green dot means it\u2019s connected.', 'Sigmund:AI'), modelPill, E('span', { className: 'sp' }), newBtn, setBtn, minBtn, xBtn]);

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
    ctlRow = toggleRow('Let Sigmund use this page (asks first)', S.control, function (v) { S.control = v; saveS(); }),
    persistRow = toggleRow('Stay open when the page changes', S.persist, function (v) { S.persist = v; saveS(); if (v) startPersist(); }),
    themeRow = buildThemePicker(),
    E('div', { className: 'vr' }, [E('span', { className: 'lbl', style: 'text-transform:none;letter-spacing:0;font-weight:500' }, ['Version ' + VERSION]), resetBtn])
  ])])]);

  var log = E('div', { className: 'log' });
  var input = E('textarea', { rows: 1, placeholder: 'Message Sigmund:AI' });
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
  if (SOLO) { panel.classList.add('solo'); minBtn.hidden = true; xBtn.hidden = true; D.title = 'Sigmund:AI'; }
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
  tip(setBtn, 'Custom instructions, theme, and what Sigmund is allowed to do on this page.');
  tip(minBtn, function () { return panel.classList.contains('min') ? 'Expand the chat back to full size.' : 'Shrink the chat to just its title bar. Double-clicking the bar does this too.'; });
  tip(xBtn, 'Hide the panel. Your chat is kept \u2014 press Alt+G or run the bookmark to bring it back.');
  tip(modelSel, 'Which AI model answers. Auto starts with the lightest one and moves up if it\u2019s busy.');
  tip(toolsBtn, function () { return S.tools ? 'Sigmund can read this page, your highlighted text and your screen. Click to turn it off.' : 'Sigmund only sees what you type and attach. Click to let it read the page.'; });
  tip(mathBtn, 'Sigmund reads the MATHia problem on screen and walks you through each answer.');
  tip(clipBtn, 'Attach images from your computer. You can also paste or drag them in.');
  tip(camBtn, 'Screenshot this tab and attach it. Asks to share your screen the first time.');
  tip(livePill, 'Sigmund can see this tab right now. Click to stop sharing.');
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
    tipBox.className = 'tip ' + S.theme; themeVars(tipBox);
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
    sysIn.value = ''; remRow.cb.checked = true; ctlRow.cb.checked = true; persistRow.cb.checked = true; S.th = 'black'; S.acc = 'mustard'; applyTheme();
    toolsBtn.classList.add('on'); toolsBtn.title = 'Screen reading on'; toolsBtn.setAttribute('aria-label', toolsBtn.title);
    fillModels();
    ['width', 'height', 'left', 'top'].forEach(function (k) { panel.style[k] = ''; });
    panel.style.right = '20px'; panel.style.bottom = '20px';
    if (panel.classList.contains('min')) toggleMin();
    setPanel.classList.remove('on'); setBtn.classList.remove('on');
    input.value = ''; autoGrow(); renderChips(); renderAll();
    input.focus();
  }


  // ======================================================================
  // ---------- study tools: calculator, grapher, focus timer, notes, games ----------
  // Built only with DOM APIs and canvas (no innerHTML, no eval), so it also runs on strict sites like Google Docs.
  // ======================================================================
  Object.assign(ICONS, {
    chat: ['M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'],
    calc: ['M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z', 'M8 6h8', 'M8 10h.01', 'M12 10h.01', 'M16 10h.01', 'M8 14h.01', 'M12 14h.01', 'M16 14h.01', 'M8 18h.01', 'M12 18h.01', 'M16 18h.01'],
    graph: ['M3 3v16a2 2 0 0 0 2 2h16', 'M7 16c1.5-3 2.5-8 5-8s3 6 5.5 6c1.5 0 2.5-2 3.5-4'],
    timer: ['M10 2h4', 'M12 14l3-3', 'C12 14 8'],
    note: ['M15.5 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5z', 'M15 3v5a1 1 0 0 0 1 1h5', 'M7 13h10', 'M7 17h6'],
    game: ['M6 11h4', 'M8 9v4', 'M15 12h.01', 'M18 10h.01', 'M17.32 5H6.68a4 4 0 0 0-3.98 3.59C2.6 9.42 2 14.46 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.41-1.41A2 2 0 0 1 9.83 16h4.34a2 2 0 0 1 1.41.59L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.55-.6-6.58-.69-7.26A4 4 0 0 0 17.32 5z'],
    plus: ['M12 5v14', 'M5 12h14'],
    zin: ['C11 11 7', 'M21 21l-4.6-4.6', 'M11 8v6', 'M8 11h6'],
    zout: ['C11 11 7', 'M21 21l-4.6-4.6', 'M8 11h6'],
    home: ['M3 10.5 12 3l9 7.5', 'M5 9v11h14V9'],
    play: ['F8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z'],
    pause: ['F7 4h3.5v16H7z', 'F13.5 4H17v16h-3.5z'],
    back: ['M15 18l-6-6 6-6'],
    flag: ['F5 3h13l-2.5 4.5L18 12H5z', 'M5 3v19'],
    mine: ['F6 12a6 6 0 1 0 12 0a6 6 0 1 0-12 0z', 'M12 2v3', 'M12 19v3', 'M2 12h3', 'M19 12h3', 'M4.9 4.9l2.1 2.1', 'M17 17l2.1 2.1', 'M4.9 19.1 7 17', 'M17 7l2.1-2.1'],
    trash: ['M3 6h18', 'M8 6V4h8v2', 'M6 6l1 14a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-14'],
    snake: ['M4 17c0-3 2.5-4 4.5-4S13 14 15 14s3.5-1.5 3.5-3.5S17 7 15 7h-2', 'C19 5.5 1.5'],
    bolt: ['M13 2 3 14h9l-1 8 10-12h-9z'],
    cards: ['M4 6h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z', 'M6 2h12a4 4 0 0 1 4 4v10']
  });

  // ---- math engine: lexer + recursive-descent parser compiled to closures ----
  var MX = (function () {
    var FNS = { sin: 1, cos: 1, tan: 1, sec: 1, csc: 1, cot: 1, asin: 1, acos: 1, atan: 1, arcsin: 1, arccos: 1, arctan: 1, sinh: 1, cosh: 1, tanh: 1,
      sqrt: 1, cbrt: 1, abs: 1, ln: 1, log: 1, exp: 1, floor: 1, ceil: 1, round: 1, sign: 1, min: 1, max: 1, gcd: 1, lcm: 1, ncr: 1, npr: 1, mod: 1, root: 1, fact: 1 };
    var CONSTS = { pi: Math.PI, e: Math.E, tau: 2 * Math.PI, phi: (1 + Math.sqrt(5)) / 2 };
    var NAMES = Object.keys(FNS).concat(Object.keys(CONSTS), ['ans', 'theta']).sort(function (a, b) { return b.length - a.length; });
    function gamma(z) {
      if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
      z -= 1;
      var c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
      var x = c[0]; for (var i = 1; i < 9; i++) x += c[i] / (z + i);
      var t = z + 7.5; return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
    }
    function fact(n) {
      if (n === Math.floor(n)) { if (n < 0) return NaN; if (n > 170) return Infinity; var r = 1; for (var i = 2; i <= n; i++) r *= i; return r; }
      return gamma(n + 1);
    }
    function gcd(a, b) { a = Math.abs(Math.round(a)); b = Math.abs(Math.round(b)); while (b) { var t = b; b = a % b; a = t; } return a; }
    function ncr(n, r) {
      if (n === Math.floor(n) && r === Math.floor(r)) { if (r < 0 || r > n) return 0; r = Math.min(r, n - r); var v = 1; for (var i = 1; i <= r; i++) v = v * (n - r + i) / i; return Math.round(v); }
      return fact(n) / (fact(r) * fact(n - r));
    }
    function split(w) {                      // "2xsin" style runs: longest known name first, else one letter
      var r = [];
      while (w) {
        var hit = null;
        for (var k = 0; k < NAMES.length; k++) if (w.indexOf(NAMES[k]) === 0) { hit = NAMES[k]; break; }
        if (!hit) hit = w[0];
        r.push(hit); w = w.slice(hit.length);
      }
      return r;
    }
    function lex(s) {
      s = String(s).replace(/\*\*/g, '^').replace(/[×·∙⋅]/g, '*').replace(/[÷∶]/g, '/').replace(/[−–—]/g, '-')
        .replace(/π/g, 'pi').replace(/[θ]/g, 'theta').replace(/√/g, 'sqrt').replace(/²/g, '^2').replace(/³/g, '^3');
      var out = [], i = 0, m;
      while (i < s.length) {
        var c = s[i], rest = s.slice(i);
        if (/\s/.test(c)) { i++; continue; }
        if ((m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(rest))) { out.push({ t: 'n', v: parseFloat(m[0]) }); i += m[0].length; continue; }
        if ((m = /^[a-z]+/i.exec(rest))) { split(m[0].toLowerCase()).forEach(function (w) { out.push({ t: 'id', v: w }); }); i += m[0].length; continue; }
        if ('+-*/^!%(),|[]{}'.indexOf(c) >= 0) { out.push({ t: c === '[' || c === '{' ? '(' : c === ']' || c === '}' ? ')' : c }); i++; continue; }
        throw new Error('Unexpected “' + c + '”');
      }
      return out;
    }
    function parse(src) {
      var tk = lex(src), p = 0;
      if (!tk.length) throw new Error('Empty expression');
      function is(t) { return tk[p] && tk[p].t === t; }
      function show(t) { return t.t === 'n' || t.t === 'id' ? String(t.v) : t.t; }
      function expr() { var a = term(); while (is('+') || is('-')) { var o = tk[p++].t; a = [o, a, term()]; } return a; }
      function starts() { var t = tk[p]; return t && (t.t === 'n' || t.t === 'id' || t.t === '('); }
      function term() {
        var a = unary();
        for (;;) {
          if (is('*') || is('/')) { var o = tk[p++].t; a = [o, a, unary()]; }
          else if (starts()) a = ['*', a, power()];                 // implicit: 2x, 3(x+1), (a)(b)
          else return a;
        }
      }
      function unary() { if (is('-')) { p++; return ['neg', unary()]; } if (is('+')) { p++; return unary(); } return power(); }
      function power() { var b = post(); if (is('^')) { p++; return ['^', b, unary()]; } return b; }
      function post() { var a = primary(); for (;;) { if (is('!')) { p++; a = ['!', a]; } else if (is('%')) { p++; a = ['%', a]; } else return a; } }
      function primary() {
        var t = tk[p];
        if (!t) throw new Error('Incomplete expression');
        if (t.t === 'n') { p++; return ['n', t.v]; }
        if (t.t === '(') { p++; var e = expr(); if (is(')')) p++; return e; }          // a missing ")" is forgiven
        if (t.t === '|') { p++; var a = expr(); if (!is('|')) throw new Error('Missing closing |'); p++; return ['f', 'abs', [a]]; }
        if (t.t === 'id') {
          p++;
          var name = t.v;
          if (FNS[name]) {
            var pw = null;
            if (is('^') && tk[p + 1] && tk[p + 1].t === '-' && tk[p + 2] && tk[p + 2].t === 'n' && tk[p + 2].v === 1 && /^(sin|cos|tan)$/.test(name)) { p += 3; name = 'a' + name; }
            else if (is('^')) { p++; pw = post(); }                                       // sin^2(x)
            var args;
            if (is('(')) { p++; args = [expr()]; while (is(',')) { p++; args.push(expr()); } if (is(')')) p++; }
            else args = [power()];                                                          // sin x, ln 2
            var f = ['f', name, args];
            return pw ? ['^', f, pw] : f;
          }
          if (Object.prototype.hasOwnProperty.call(CONSTS, name)) return ['c', name];
          return ['v', name];
        }
        throw new Error('Unexpected “' + show(t) + '”');
      }
      var ast = expr();
      if (p < tk.length) throw new Error('Unexpected “' + show(tk[p]) + '”');
      return ast;
    }
    function vars(ast, out) {
      out = out || [];
      if (ast[0] === 'v') { if (out.indexOf(ast[1]) < 0) out.push(ast[1]); }
      else if (ast[0] === 'f') ast[2].forEach(function (a) { vars(a, out); });
      else for (var i = 1; i < ast.length; i++) if (Array.isArray(ast[i])) vars(ast[i], out);
      return out;
    }
    function compile(ast, opt) {
      var deg = !!(opt && opt.deg), K = deg ? Math.PI / 180 : 1;
      var TWO = { gcd: 1, lcm: 1, ncr: 1, npr: 1, mod: 1, root: 1 };
      function fn(name, A) {
        var a = A[0], b = A[1];
        if (TWO[name] && A.length < 2) throw new Error(name + ' needs two inputs, like ' + name + '(a, b)');
        function U(f) { return function (s) { return f(a(s)); }; }
        function TR(f) { return function (s) { var v = f(a(s) * K); return Math.abs(v) < 1e-14 ? 0 : v; }; }
        function IT(f) { return function (s) { return f(a(s)) / K; }; }
        switch (name) {
          case 'sin': return TR(Math.sin);
          case 'cos': return TR(Math.cos);
          case 'tan': return function (s) { var x = a(s) * K, c = Math.cos(x); if (Math.abs(c) < 1e-14) return NaN; var v = Math.sin(x) / c; return Math.abs(v) < 1e-14 ? 0 : v; };
          case 'sec': return function (s) { var c = Math.cos(a(s) * K); return Math.abs(c) < 1e-14 ? NaN : 1 / c; };
          case 'csc': return function (s) { var v = Math.sin(a(s) * K); return Math.abs(v) < 1e-14 ? NaN : 1 / v; };
          case 'cot': return function (s) { var x = a(s) * K, v = Math.sin(x); return Math.abs(v) < 1e-14 ? NaN : Math.cos(x) / v; };
          case 'asin': case 'arcsin': return IT(Math.asin);
          case 'acos': case 'arccos': return IT(Math.acos);
          case 'atan': case 'arctan': return IT(Math.atan);
          case 'sinh': return U(Math.sinh);
          case 'cosh': return U(Math.cosh);
          case 'tanh': return U(Math.tanh);
          case 'sqrt': return U(Math.sqrt);
          case 'cbrt': return U(Math.cbrt);
          case 'abs': return U(Math.abs);
          case 'exp': return U(Math.exp);
          case 'floor': return U(Math.floor);
          case 'ceil': return U(Math.ceil);
          case 'sign': return U(Math.sign);
          case 'fact': return U(fact);
          case 'ln': return U(Math.log);
          case 'round': return b ? function (s) { var m = Math.pow(10, Math.round(b(s))); return Math.round(a(s) * m) / m; } : U(Math.round);
          case 'log': return b ? function (s) { return Math.log(a(s)) / Math.log(b(s)); } : U(Math.log10);
          case 'min': return function (s) { return Math.min.apply(null, A.map(function (f) { return f(s); })); };
          case 'max': return function (s) { return Math.max.apply(null, A.map(function (f) { return f(s); })); };
          case 'gcd': return function (s) { return gcd(a(s), b(s)); };
          case 'lcm': return function (s) { var x = Math.round(a(s)), y = Math.round(b(s)), g = gcd(x, y); return g ? Math.abs(x * y) / g : 0; };
          case 'ncr': return function (s) { return ncr(a(s), b(s)); };
          case 'npr': return function (s) { var n = a(s), r = b(s); return ncr(n, r) * fact(r); };
          case 'mod': return function (s) { var x = a(s), y = b(s); return y === 0 ? NaN : ((x % y) + y) % y; };
          case 'root': return function (s) { var x = a(s), n = b(s); return x < 0 && Math.abs(Math.round(n) % 2) === 1 ? -Math.pow(-x, 1 / n) : Math.pow(x, 1 / n); };
        }
        throw new Error('Unknown function ' + name);
      }
      function c(n) {
        switch (n[0]) {
          case 'n': var v = n[1]; return function () { return v; };
          case 'c': var cv = CONSTS[n[1]]; return function () { return cv; };
          case 'v': var name = n[1]; return function (s) { var x = s[name]; if (typeof x !== 'number') throw new Error(name + ' has no value'); return x; };
          case 'neg': var a0 = c(n[1]); return function (s) { return -a0(s); };
          case '!': var a1 = c(n[1]); return function (s) { return fact(a1(s)); };
          case '%': var a2 = c(n[1]); return function (s) { return a2(s) / 100; };
          case 'f': return fn(n[1], n[2].map(c));
          case '^':
            var B = c(n[1]), X = c(n[2]);
            return function (s) {
              var x = B(s), y = X(s);
              if (x < 0 && y !== Math.round(y)) { var r = 1 / y, rr = Math.round(r); if (Math.abs(r - rr) < 1e-9 && Math.abs(rr % 2) === 1) return -Math.pow(-x, y); }
              return Math.pow(x, y);
            };
        }
        var L = c(n[1]), R = c(n[2]);
        switch (n[0]) {
          case '+': return function (s) { return L(s) + R(s); };
          case '-': return function (s) { return L(s) - R(s); };
          case '*': return function (s) { return L(s) * R(s); };
          case '/': return function (s) { var d = R(s); return d === 0 ? NaN : L(s) / d; };
        }
        throw new Error('Bad expression');
      }
      return c(ast);
    }
    function safe(f, x) { try { var v = f(x); return typeof v === 'number' ? v : NaN; } catch (e) { return NaN; } }
    // real roots of f(x) = 0, searched from near zero outwards
    function roots(f) {
      var out = [];
      function add(r) {
        r = +r.toPrecision(12); if (Math.abs(r) < 1e-12) r = 0;
        for (var i = 0; i < out.length; i++) if (Math.abs(out[i] - r) <= 1e-9 * Math.max(1, Math.abs(r))) return;
        out.push(r);
      }
      function scan(a, b, n) {
        var dx = (b - a) / n, xs = [], vs = [];
        for (var i = 0; i <= n; i++) { var x = a + i * dx; xs.push(x); vs.push(safe(f, x)); }
        for (var j = 1; j <= n; j++) {
          var pv = vs[j - 1], v = vs[j];
          if (!isFinite(v) || !isFinite(pv)) continue;
          if (Math.abs(v) < 1e-13) { add(xs[j]); continue; }
          if (pv !== 0 && (v < 0) !== (pv < 0)) {
            var lo = xs[j - 1], hi = xs[j], flo = pv;
            for (var k = 0; k < 100; k++) { var m = (lo + hi) / 2, fm = safe(f, m); if (!isFinite(fm)) break; if (fm === 0) { lo = hi = m; break; } if ((fm < 0) === (flo < 0)) { lo = m; flo = fm; } else hi = m; }
            var r = (lo + hi) / 2, fr = safe(f, r);
            if (isFinite(fr) && Math.abs(fr) < 1e-7) add(r);                 // a sign flip across an asymptote isn't a root
          } else if (j < n && isFinite(vs[j + 1]) && Math.abs(v) < Math.abs(pv) && Math.abs(v) <= Math.abs(vs[j + 1]) && Math.abs(v) < 1e-3 * (1 + Math.abs(pv))) {
            var l2 = xs[j - 1], h2 = xs[j + 1], g = 0.6180339887;           // roots that only touch zero, like (x-3)^2
            for (var q = 0; q < 80; q++) { var m1 = h2 - g * (h2 - l2), m2 = l2 + g * (h2 - l2); if (Math.abs(safe(f, m1)) < Math.abs(safe(f, m2))) h2 = m2; else l2 = m1; }
            var rt = (l2 + h2) / 2; if (Math.abs(safe(f, rt)) < 1e-10) add(rt);
          }
        }
      }
      scan(-10, 10, 4000);
      if (out.length < 8) scan(-1000, 1000, 20000);
      if (!out.length) scan(-1e6, 1e6, 20000);
      out.sort(function (a, b) { return Math.abs(a) - Math.abs(b); });
      return out.slice(0, 10).sort(function (a, b) { return a - b; });
    }
    function trimE(s) { return s.indexOf('.') >= 0 ? s.replace(/0+$/, '').replace(/\.$/, '') : s; }
    function fmt(v) {                        // display form
      if (typeof v !== 'number' || isNaN(v)) return 'Undefined';
      if (!isFinite(v)) return v > 0 ? '∞' : '−∞';
      if (Math.abs(v) < 1e-15) return '0';
      var a = Math.abs(v), s;
      if (a >= 1e12 || a < 1e-6) { var ex = v.toExponential(9).split('e'); s = trimE(ex[0]) + ' × 10^' + (+ex[1]); }
      else s = String(+v.toPrecision(12));
      return s.replace(/^-/, '−');
    }
    function plain(v) {                      // form the parser reads back, and that the model gets
      if (typeof v !== 'number' || !isFinite(v)) return String(v);
      if (Math.abs(v) < 1e-15) return '0';
      return String(+v.toPrecision(12));
    }
    function frac(v, maxD) {
      maxD = maxD || 100000;
      if (!isFinite(v) || Math.abs(v) > 1e9) return null;
      var sg = v < 0 ? -1 : 1, x = Math.abs(v), h0 = 0, h1 = 1, k0 = 1, k1 = 0, b = x;
      for (var i = 0; i < 40; i++) {
        var an = Math.floor(b), h2 = an * h1 + h0, k2 = an * k1 + k0;
        h0 = h1; h1 = h2; k0 = k1; k1 = k2;
        if (k1 > maxD) return null;
        if (Math.abs(x - h1 / k1) < 1e-10 * Math.max(1, x)) return { n: sg * h1, d: k1 };
        b = 1 / (b - an); if (!isFinite(b)) break;
      }
      return null;
    }
    function exact(v) {                      // "3/4", "π/2", "√3/2" when the value is one of those
      if (typeof v !== 'number' || !isFinite(v) || Math.abs(v) < 1e-12 || Math.abs(v - Math.round(v)) < 1e-12) return '';
      var sg = v < 0 ? '−' : '', f = frac(v, 10000);
      if (f && f.d > 1) return sg + Math.abs(f.n) + '/' + f.d;
      var p = frac(v / Math.PI, 12);
      if (p && Math.abs(p.n) <= 48) { var pn = Math.abs(p.n); return sg + (pn === 1 ? '' : pn) + 'π' + (p.d === 1 ? '' : '/' + p.d); }
      var q = frac(v * v, 1000);
      if (q && q.n <= 100000) {
        var k = q.n * q.d, den = q.d, s = Math.floor(Math.sqrt(k));
        while (s > 1 && k % (s * s)) s--;
        var rad = k / (s * s);
        if (rad > 1) {
          var g = gcd(s, den); s /= g; den /= g;
          if (Math.abs(s * Math.sqrt(rad) / den - Math.abs(v)) < 1e-9 * Math.max(1, Math.abs(v))) return sg + (s === 1 ? '' : s) + '√' + rad + (den === 1 ? '' : '/' + den);
        }
      }
      return '';
    }
    function toTex(ast) {
      var PR = { '+': 1, '-': 1, '*': 2, '/': 3, neg: 2, '^': 4, '!': 5, '%': 5 };
      var NAMEF = { asin: 'sin^{-1}', acos: 'cos^{-1}', atan: 'tan^{-1}', arcsin: 'sin^{-1}', arccos: 'cos^{-1}', arctan: 'tan^{-1}', ncr: 'C', npr: 'P' };
      function pr(n) { return n[0] === 'f' || n[0] === 'n' || n[0] === 'c' || n[0] === 'v' ? 9 : PR[n[0]] || 9; }
      function num(v) { var s = String(v); if (/e/i.test(s)) { var m = s.split(/e/i); return m[0] + '\\times 10^{' + (+m[1]) + '}'; } return s; }
      function wrap(n, min) { var t = T(n); return pr(n) < min ? '(' + t + ')' : t; }
      function startsNum(n) {                // would this, written right after something, read as one number?
        if (pr(n) < 2) return false;           // shown in parentheses
        switch (n[0]) {
          case 'n': case 'neg': case '/': return true;
          case '*': return startsNum(n[1]);
          case '^': return pr(n[1]) < 9 || n[1][0] === 'f' ? false : startsNum(n[1]);
          case '!': case '%': return pr(n[1]) < 9 ? false : startsNum(n[1]);
        }
        return false;
      }
      function T(n) {
        switch (n[0]) {
          case 'n': return num(n[1]);
          case 'c': return { pi: '\u03c0', e: 'e', tau: '\u03c4', phi: '\u03c6' }[n[1]] || n[1];
          case 'v': return n[1] === 'theta' ? '\u03b8' : n[1].length > 1 ? '\\text{' + n[1] + '}' : n[1];
          case 'neg': return '\u2212' + wrap(n[1], 2);
          case '+': return T(n[1]) + ' + ' + T(n[2]);
          case '-': return T(n[1]) + ' \u2212 ' + wrap(n[2], 2);
          case '*':
            var l = wrap(n[1], 2), r = wrap(n[2], 2);
            if (n[2][0] === 'neg') return l + '(' + T(n[2]) + ')';
            return startsNum(n[2]) ? l + ' \\times ' + r : l + r;          // 2x, 3(x+1), 2πx; but 2 × 3
          case '/': return '\\frac{' + T(n[1]) + '}{' + T(n[2]) + '}';
          case '^':
            if (n[1][0] === 'f' && /^(sin|cos|tan|sec|csc|cot|sinh|cosh|tanh|ln|log)$/.test(n[1][1]) && n[1][2].length === 1) return '\\text{' + n[1][1] + '}^{' + T(n[2]) + '}(' + T(n[1][2][0]) + ')';
            return (pr(n[1]) < 9 || n[1][0] === 'f' ? '(' + T(n[1]) + ')' : T(n[1])) + '^{' + T(n[2]) + '}';
          case '!': return wrap(n[1], 9) + '!';
          case '%': return wrap(n[1], 9) + '%';
          case 'f':
            var a = n[2].map(T), nm = n[1];
            if (nm === 'sqrt') return '\\sqrt{' + a[0] + '}';
            if (nm === 'cbrt') return '\\sqrt[3]{' + a[0] + '}';
            if (nm === 'root') return '\\sqrt[' + (a[1] || 2) + ']{' + a[0] + '}';
            if (nm === 'abs') return '|' + a[0] + '|';
            if (nm === 'exp') return 'e^{' + a[0] + '}';
            if (nm === 'fact') return wrap(n[2][0], 9) + '!';
            if (nm === 'log' && a.length > 1) return '\\text{log}_{' + a[1] + '}(' + a[0] + ')';
            return '\\text{' + (NAMEF[nm] ? NAMEF[nm].replace(/\^\{-1\}/, '') : nm) + '}' + (/\^\{-1\}/.test(NAMEF[nm] || '') ? '^{\u22121}' : '') + '(' + a.join(', ') + ')';
        }
        return '';
      }
      return T(ast);
    }
    return { parse: parse, compile: compile, vars: vars, roots: roots, tex: toTex, fmt: fmt, plain: plain, frac: frac, exact: exact, safe: safe, CONSTS: CONSTS };
  })();

  function mathView(src, cls) {
    var s = String(src || '').trim().replace(/==/g, '=');
    if (!s) return null;
    try {
      var tx = s.split('=').map(function (p) { return MX.tex(MX.parse(p)); }).join(' = ');
      var el = E('span', { className: 'mx mv' + (cls ? ' ' + cls : '') }); el.appendChild(tex(tx)); return el;
    } catch (e) { return null; }
  }
  // evaluate a calculator line: a value, "a = 5" (store), an equation to solve, or a true/false check
  function calcRun(src, deg, scope) {
    var s = String(src || '').trim().replace(/==/g, '=');
    if (!s) throw new Error('Type something to calculate');
    var parts = s.split('=');
    if (parts.length > 2) throw new Error('Use only one “=”');
    function known(n) { return typeof scope[n] === 'number'; }
    if (parts.length === 2) {
      var L = parts[0].trim(), R = parts[1].trim();
      if (!L || !R) throw new Error('Incomplete equation');
      var Ra = MX.parse(R), La = MX.parse(L), unR = MX.vars(Ra).filter(function (n) { return !known(n); });
      var lname = L.toLowerCase();
      if (/^[a-z]$/.test(lname) && !(lname in MX.CONSTS) && !unR.length) return { kind: 'set', name: lname, v: MX.compile(Ra, { deg: deg })(scope) };
      var un = MX.vars(La).concat(unR).filter(function (n, i, a) { return !known(n) && a.indexOf(n) === i; });
      var fL = MX.compile(La, { deg: deg }), fR = MX.compile(Ra, { deg: deg });
      if (!un.length) { var l = fL(scope), r = fR(scope); return { kind: 'check', ok: Math.abs(l - r) <= 1e-9 * Math.max(1, Math.abs(l), Math.abs(r)) }; }
      if (un.length > 1) throw new Error('Can only solve for one unknown (found ' + un.join(', ') + ')');
      var nm = un[0];
      var f = function (x) { var sc = Object.assign({}, scope); sc[nm] = x; return fL(sc) - fR(sc); };
      return { kind: 'solve', name: nm, roots: MX.roots(f) };
    }
    return { kind: 'value', v: MX.compile(MX.parse(s), { deg: deg })(scope) };
  }

  // ---- graphing ----
  var GCOL = ['#5b8cff', '#ff5fa8', '#2fd39a', '#ffaa33', '#a77dff', '#33c4e0'];
  var KP = { 'x-intercept': 'x-intercept', 'y-intercept': 'y-intercept', maximum: 'Maximum', minimum: 'Minimum', intersection: 'Intersection' };
  function niceStep(raw) { if (!(raw > 0) || !isFinite(raw)) return 1; var p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; }
  function cf(v) { if (Math.abs(v) < 1e-9) return '0'; var a = Math.abs(v), s = a >= 1e5 || a < 1e-4 ? v.toExponential(3) : String(+v.toFixed(4)); return s.replace(/^-/, '−'); }
  function tickLab(v, step) {
    if (Math.abs(v) < step / 1e6) return '0';
    var a = Math.abs(v), s;
    if (a >= 1e6 || a < 1e-4) s = v.toExponential(Math.max(0, Math.min(3, -Math.floor(Math.log10(step / a) + 1e-9)))).replace('e+', 'e');
    else s = String(+v.toFixed(Math.min(12, Math.max(0, -Math.floor(Math.log10(step) + 1e-9)))));
    return s.replace(/^-/, '−');
  }
  function compileFn(src) {
    var s = String(src || '').trim().replace(/^(y|[fgh]\s*\(\s*x\s*\))\s*=/i, '').trim();
    if (!s) return { f: null };
    try {
      var m = /^x\s*=\s*(.+)$/i.exec(s);
      if (m) { var v = MX.compile(MX.parse(m[1]))({}); if (!isFinite(v)) throw new Error('Not a number'); return { f: null, vx: v }; }
      if (s.indexOf('=') >= 0) throw new Error('Write it as y = …');
      var ast = MX.parse(s), vs = MX.vars(ast).filter(function (n) { return n !== 'x'; });
      if (vs.length) throw new Error('Use x as the variable (found ' + vs.join(', ') + ')');
      var fn = MX.compile(ast), sc = { x: 0 };
      return { f: function (x) { sc.x = x; return fn(sc); } };
    } catch (e) { return { f: null, err: e.message }; }
  }
  function keyPoints(fns, V) {
    var pts = [], N = 800, dx = (V.x1 - V.x0) / N, sf = MX.safe, yr = V.y1 - V.y0;
    var vis = fns.filter(function (F) { return !F.off && (F.f || F.vx != null); });
    function add(x, y, kind, color, of) {
      var eps = (V.x1 - V.x0) * 1e-7;
      if (Math.abs(x) < eps) x = 0; if (Math.abs(y) < eps) y = 0;
      if (!isFinite(x) || !isFinite(y) || y < V.y0 || y > V.y1 || x < V.x0 || x > V.x1) return;
      for (var i = 0; i < pts.length; i++) if (pts[i].kind === kind && Math.abs(pts[i].x - x) < dx * 0.75 && Math.abs(pts[i].y - y) < yr / 300) return;
      pts.push({ x: x, y: y, kind: kind, color: color, of: of });
    }
    function bis(g, a, b, ga) {
      for (var i = 0; i < 64; i++) { var m = (a + b) / 2, gm = sf(g, m); if (!isFinite(gm)) return NaN; if (gm === 0) return m; if ((gm < 0) === (ga < 0)) { a = m; ga = gm; } else b = m; }
      return (a + b) / 2;
    }
    function crossings(g, cb) {
      var pv = sf(g, V.x0), px = V.x0;
      for (var i = 1; i <= N; i++) {
        var x = V.x0 + i * dx, v = sf(g, x);
        if (isFinite(v) && isFinite(pv)) {
          if (v === 0) cb(x);
          else if (pv !== 0 && (v < 0) !== (pv < 0)) { var r = bis(g, px, x, pv), gr = sf(g, r); if (isFinite(gr) && Math.abs(gr) < 1e-6) cb(r); }
        }
        pv = v; px = x;
      }
    }
    vis.forEach(function (F) {
      if (!F.f) return;
      crossings(F.f, function (r) { add(r, 0, 'x-intercept', F.color, F.src); });
      if (V.x0 <= 0 && V.x1 >= 0) add(0, sf(F.f, 0), 'y-intercept', F.color, F.src);
      var ys = []; for (var i = 0; i <= N; i++) ys.push(sf(F.f, V.x0 + i * dx));
      for (var j = 1; j < N; j++) {
        var a = ys[j - 1], b = ys[j], c = ys[j + 1];
        if (!isFinite(a) || !isFinite(b) || !isFinite(c)) continue;
        var mx = b > a && b > c, mn = b < a && b < c;
        if (!mx && !mn) continue;
        var lo = V.x0 + (j - 1) * dx, hi = V.x0 + (j + 1) * dx, g = 0.6180339887;
        for (var k = 0; k < 60; k++) { var m1 = hi - g * (hi - lo), m2 = lo + g * (hi - lo), f1 = sf(F.f, m1), f2 = sf(F.f, m2); if (mx ? f1 < f2 : f1 > f2) lo = m1; else hi = m2; }
        var xm = (lo + hi) / 2, ym = sf(F.f, xm);
        if (!isFinite(ym) || Math.abs(ym - b) > yr / 4) continue;          // a jump, not a turning point
        add(xm, ym, mx ? 'maximum' : 'minimum', F.color, F.src);
      }
    });
    for (var i = 0; i < vis.length; i++) for (var j = i + 1; j < vis.length; j++) {
      var A = vis[i], B = vis[j], of = (A.src || '') + ' and ' + (B.src || '');
      if (A.vx != null && B.vx != null) continue;
      if (A.vx != null || B.vx != null) { var vl = A.vx != null ? A : B, fu = A.vx != null ? B : A; add(vl.vx, sf(fu.f, vl.vx), 'intersection', 'ink', of); continue; }
      crossings(function (x) { return A.f(x) - B.f(x); }, function (r) { add(r, sf(A.f, r), 'intersection', 'ink', of); });
    }
    return pts.slice(0, 80);
  }
  function autoY(fns, x0, x1) {
    var ys = [];
    fns.forEach(function (F) { if (!F.f || F.off) return; for (var i = 0; i <= 400; i++) { var y = MX.safe(F.f, x0 + (x1 - x0) * i / 400); if (isFinite(y)) ys.push(y); } });
    if (!ys.length) return [-10, 10];
    ys.sort(function (a, b) { return a - b; });
    var lo = ys[Math.floor(ys.length * 0.03)], hi = ys[Math.ceil(ys.length * 0.97) - 1];
    if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
    var sp = hi - lo;
    if (lo > 0 && lo < sp * 0.6) lo = 0; if (hi < 0 && -hi < sp * 0.6) hi = 0;
    sp = hi - lo;
    return [lo - sp * 0.12, hi + sp * 0.12];
  }
  function fitY(fns, x0, x1) {
    var kp = keyPoints(fns, { x0: x0, x1: x1, y0: -1e9, y1: 1e9 });
    if (!kp.length) return autoY(fns, x0, x1);
    var lo = Math.min.apply(null, kp.map(function (p) { return p.y; })), hi = Math.max.apply(null, kp.map(function (p) { return p.y; }));
    var span = Math.max(hi - lo, (x1 - x0) * 0.5), mid = (lo + hi) / 2;
    lo = mid - span / 2; hi = mid + span / 2;
    var pad = span * 0.3; lo -= pad; hi += pad;
    var full = autoY(fns, x0, x1);                         // never zoom out further than the whole curve needs
    return [Math.max(lo, full[0]), Math.min(hi, full[1])];
  }
  function plotGraph(cv, fns, V, pts, hover) {
    var w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
    var dpr = Math.min(W.devicePixelRatio || 1, 3), bw = Math.round(w * dpr), bh = Math.round(h * dpr);
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
    var g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    var dk = S.theme !== 'light', ink = dk ? '238,238,246' : '26,26,42';
    var kx = w / (V.x1 - V.x0), ky = h / (V.y1 - V.y0);
    function X(x) { return (x - V.x0) * kx; }
    function Y(y) { return (V.y1 - y) * ky; }
    var sx = niceStep(80 / kx), sy = niceStep(60 / ky), i, x, y, px, py;
    function lines(stx, sty, a) {
      g.strokeStyle = 'rgba(' + ink + ',' + a + ')'; g.lineWidth = 1; g.beginPath();
      for (i = Math.ceil(V.x0 / stx); i * stx <= V.x1; i++) { px = Math.round(X(i * stx)) + 0.5; g.moveTo(px, 0); g.lineTo(px, h); }
      for (i = Math.ceil(V.y0 / sty); i * sty <= V.y1; i++) { py = Math.round(Y(i * sty)) + 0.5; g.moveTo(0, py); g.lineTo(w, py); }
      g.stroke();
    }
    lines(sx / 5, sy / 5, dk ? 0.028 : 0.035); lines(sx, sy, dk ? 0.07 : 0.085);
    var ax = Y(0), ay = X(0);
    g.strokeStyle = 'rgba(' + ink + ',' + (dk ? 0.42 : 0.5) + ')'; g.lineWidth = 1.25; g.beginPath();
    if (ax >= 0 && ax <= h) { g.moveTo(0, Math.round(ax) + 0.5); g.lineTo(w, Math.round(ax) + 0.5); }
    if (ay >= 0 && ay <= w) { g.moveTo(Math.round(ay) + 0.5, 0); g.lineTo(Math.round(ay) + 0.5, h); }
    g.stroke();
    g.font = '500 10.5px Inter, ui-sans-serif, system-ui, sans-serif'; g.lineJoin = 'round'; g.lineWidth = 3;
    g.fillStyle = dk ? '#8d8da3' : '#6b6b85'; g.strokeStyle = dk ? 'rgba(14,13,24,.85)' : 'rgba(250,250,255,.92)';
    function label(t, lx, ly) { g.strokeText(t, lx, ly); g.fillText(t, lx, ly); }
    g.textAlign = 'center'; g.textBaseline = 'top';
    var ly = Math.min(Math.max(ax + 5, 4), h - 16);
    for (i = Math.ceil(V.x0 / sx); i * sx <= V.x1; i++) { if (i === 0) continue; px = X(i * sx); if (px < 14 || px > w - 14) continue; label(tickLab(i * sx, sx), px, ly); }
    g.textBaseline = 'middle';
    var lx = ay - 6; g.textAlign = 'right';
    if (lx < 30) { lx = Math.max(ay + 6, 4); g.textAlign = 'left'; } else if (lx > w - 4) { lx = w - 4; }
    for (i = Math.ceil(V.y0 / sy); i * sy <= V.y1; i++) { if (i === 0) continue; py = Y(i * sy); if (py < 10 || py > h - 10) continue; label(tickLab(i * sy, sy), lx, py); }
    if (ax >= 0 && ax <= h && ay >= 0 && ay <= w) { g.textAlign = 'right'; g.textBaseline = 'top'; label('0', ay - 5, ax + 5); }
    fns.forEach(function (F) {
      if (F.off || (!F.f && F.vx == null)) return;
      g.save(); g.strokeStyle = F.color; g.lineWidth = 2.5; g.lineJoin = 'round'; g.lineCap = 'round';
      if (dk) { g.shadowColor = F.color; g.shadowBlur = 6; }
      g.beginPath();
      if (F.vx != null) { px = X(F.vx); g.moveTo(px, 0); g.lineTo(px, h); }
      else {
        var pen = false, last = 0, lim = h * 4;
        for (px = 0; px <= w; px += 0.5) {
          y = MX.safe(F.f, V.x0 + px / kx);
          if (!isFinite(y)) { pen = false; continue; }
          py = Y(y);
          if (pen && ((py < -h && last > 2 * h) || (py > 2 * h && last < -h))) pen = false;    // jump across an asymptote
          var cy = Math.max(-lim, Math.min(lim, py));
          if (pen) g.lineTo(px, cy); else g.moveTo(px, cy);
          pen = true; last = py;
        }
      }
      g.stroke(); g.restore();
    });
    (pts || []).forEach(function (p) {
      px = X(p.x); py = Y(p.y); if (px < -5 || py < -5 || px > w + 5 || py > h + 5) return;
      g.beginPath(); g.arc(px, py, 4, 0, 7); g.fillStyle = dk ? '#15141f' : '#fff'; g.fill();
      g.lineWidth = 2; g.strokeStyle = p.color === 'ink' ? (dk ? '#fff' : '#1a1a2a') : p.color; g.stroke();
    });
    if (hover) {
      px = X(hover.x); py = Y(hover.y);
      g.save(); g.setLineDash([3, 4]); g.strokeStyle = 'rgba(' + ink + ',.28)'; g.lineWidth = 1; g.beginPath();
      if (ax >= 0 && ax <= h) { g.moveTo(px, py); g.lineTo(px, ax); }
      if (ay >= 0 && ay <= w) { g.moveTo(px, py); g.lineTo(ay, py); }
      g.stroke(); g.restore();
      g.beginPath(); g.arc(px, py, 5.5, 0, 7); g.fillStyle = hover.color === 'ink' ? (dk ? '#fff' : '#1a1a2a') : hover.color; g.fill();
      g.lineWidth = 2.5; g.strokeStyle = dk ? '#0c0b16' : '#fff'; g.stroke();
    }
  }
  var GVIEWS = [];
  function GraphView(box, o) {
    o = o || {};
    var cv = E('canvas'), tp = E('div', { className: 'gtip' });
    box.appendChild(cv); box.appendChild(tp);
    var me = { fns: [], V: { x0: -10, x1: 10, y0: -10, y1: 10 }, eq: o.eq !== false, pts: [], showPts: o.pts !== false, hover: null, box: box };
    var raf = 0, anT = 0;
    function render() { plotGraph(cv, me.fns, me.V, me.showPts ? me.pts : [], me.hover); }
    me.draw = function () { if (!raf) raf = requestAnimationFrame(function () { raf = 0; render(); }); };
    me.analyze = function (now) {
      clearTimeout(anT);
      function run() { me.pts = keyPoints(me.fns, me.V); me.draw(); }
      if (now) run(); else anT = setTimeout(run, 140);
    };
    me.fit = function () {
      var w = cv.clientWidth, h = cv.clientHeight; if (!w || !h || !me.eq) return;
      var cy = (me.V.y0 + me.V.y1) / 2, hy = (me.V.x1 - me.V.x0) * h / w / 2;
      me.V.y0 = cy - hy; me.V.y1 = cy + hy;
    };
    me.setFns = function (f) { me.fns = f; me.hover = null; tp.style.display = 'none'; me.draw(); me.analyze(); };
    me.reset = function () { me.V = { x0: -10, x1: 10, y0: -10, y1: 10 }; me.eq = true; me.fit(); me.draw(); me.analyze(); };
    function zoomAt(px, py, k) {
      var w = cv.clientWidth, h = cv.clientHeight, V = me.V, nw = (V.x1 - V.x0) * k;
      if (nw < 1e-7 || nw > 1e8) return;
      var x = V.x0 + px / w * (V.x1 - V.x0), y = V.y1 - py / h * (V.y1 - V.y0);
      me.V = { x0: x - (x - V.x0) * k, x1: x + (V.x1 - x) * k, y0: y - (y - V.y0) * k, y1: y + (V.y1 - y) * k };
      me.draw(); me.analyze();
    }
    me.zoom = function (k) { zoomAt(cv.clientWidth / 2, cv.clientHeight / 2, k); };
    function rel(e) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    function hoverAt(px, py) {
      var w = cv.clientWidth, h = cv.clientHeight, V = me.V, kx = w / (V.x1 - V.x0), ky = h / (V.y1 - V.y0), best = null, bd = 14;
      if (me.showPts) me.pts.forEach(function (p) { var d = Math.hypot((p.x - V.x0) * kx - px, (V.y1 - p.y) * ky - py); if (d < bd) { bd = d; best = { x: p.x, y: p.y, color: p.color, label: KP[p.kind] }; } });
      if (!best) {
        bd = 44; var x = V.x0 + px / kx;
        me.fns.forEach(function (F) { if (F.off || !F.f) return; var y = MX.safe(F.f, x); if (!isFinite(y)) return; var d = Math.abs((V.y1 - y) * ky - py); if (d < bd) { bd = d; best = { x: x, y: y, color: F.color, label: '' }; } });
      }
      me.hover = best; me.draw();
      if (!best) { tp.style.display = 'none'; return; }
      tp.textContent = '';
      if (best.label) tp.appendChild(E('b', null, [best.label + ' ']));
      tp.appendChild(T('(' + cf(best.x) + ', ' + cf(best.y) + ')'));
      tp.style.display = 'block';
      var bx = (best.x - V.x0) * kx, by = (V.y1 - best.y) * ky, tw = tp.offsetWidth, th = tp.offsetHeight;
      tp.style.left = Math.max(4, Math.min(bx + 12, w - tw - 4)) + 'px';
      tp.style.top = Math.max(4, Math.min(by - th - 10, h - th - 4)) + 'px';
    }
    function clearHover() { if (me.hover) { me.hover = null; me.draw(); } tp.style.display = 'none'; }
    var ptrs = {}, drag = null, pinch = null, moved = false;
    on(cv, 'pointerdown', function (e) {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      var p = rel(e); ptrs[e.pointerId] = p; moved = false;
      if (!o.interactive) { hoverAt(p.x, p.y); return; }
      try { cv.setPointerCapture(e.pointerId); } catch (er) {}
      var ids = Object.keys(ptrs);
      if (ids.length === 1) drag = { x: p.x, y: p.y, V: Object.assign({}, me.V) };
      else if (ids.length === 2) {
        var a = ptrs[ids[0]], b = ptrs[ids[1]];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, V: Object.assign({}, me.V) }; drag = null;
      }
    });
    on(cv, 'pointermove', function (e) {
      var p = rel(e);
      if (ptrs[e.pointerId]) ptrs[e.pointerId] = p;
      var w = cv.clientWidth, h = cv.clientHeight;
      if (pinch) {
        var ids = Object.keys(ptrs); if (ids.length < 2) return;
        var a = ptrs[ids[0]], b = ptrs[ids[1]], k = pinch.d / (Math.hypot(a.x - b.x, a.y - b.y) || 1), V0 = pinch.V;
        var x = V0.x0 + pinch.cx / w * (V0.x1 - V0.x0), y = V0.y1 - pinch.cy / h * (V0.y1 - V0.y0);
        me.V = { x0: x - (x - V0.x0) * k, x1: x + (V0.x1 - x) * k, y0: y - (y - V0.y0) * k, y1: y + (V0.y1 - y) * k };
        clearHover(); me.draw(); return;
      }
      if (drag) {
        var dx = p.x - drag.x, dy = p.y - drag.y;
        if (!moved && Math.hypot(dx, dy) < 3) return;
        moved = true; box.classList.add('pan');
        var ux = (drag.V.x1 - drag.V.x0) / w, uy = (drag.V.y1 - drag.V.y0) / h;
        me.V = { x0: drag.V.x0 - dx * ux, x1: drag.V.x1 - dx * ux, y0: drag.V.y0 + dy * uy, y1: drag.V.y1 + dy * uy };
        clearHover(); me.draw(); return;
      }
      if (e.pointerType === 'mouse') hoverAt(p.x, p.y);
    });
    function up(e) {
      var p = ptrs[e.pointerId]; delete ptrs[e.pointerId];
      if (pinch) { if (Object.keys(ptrs).length < 2) { pinch = null; me.analyze(); } return; }
      if (drag) { drag = null; box.classList.remove('pan'); if (moved) me.analyze(); else if (p) hoverAt(p.x, p.y); }
    }
    on(cv, 'pointerup', up); on(cv, 'pointercancel', up);
    on(cv, 'pointerleave', function (e) { if (e.pointerType === 'mouse' && !drag) clearHover(); });
    if (o.interactive) {
      on(cv, 'wheel', function (e) { e.preventDefault(); var p = rel(e); zoomAt(p.x, p.y, Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.004)); }, { passive: false });
      on(cv, 'dblclick', function (e) { var p = rel(e); zoomAt(p.x, p.y, 0.5); });
    }
    if (W.ResizeObserver) {
      var lw = 0, lh = 0;
      new ResizeObserver(function () {
        var w = cv.clientWidth, h = cv.clientHeight; if (!w || !h || (w === lw && h === lh)) return;
        lw = w; lh = h; me.fit(); render(); me.analyze();
      }).observe(box);
    }
    GVIEWS.push(me);
    return me;
  }
  function redrawGraphs() { GVIEWS = GVIEWS.filter(function (g) { return g.box.isConnected; }); GVIEWS.forEach(function (g) { g.draw(); }); }
  if (W.MutationObserver) new MutationObserver(redrawGraphs).observe(panel, { attributes: true, attributeFilter: ['class'] });

  // ---- shared bits ----
  function tchip(name, label, desc, cls) {
    var b = E('button', { className: 'tchip' + (cls ? ' ' + cls : ''), type: 'button' }, [name ? icon(name, 13) : null, label]);
    if (desc) tip(b, desc, label);
    return b;
  }
  function armed(btn, label, fn) {              // first click arms, second click acts
    var t = 0;
    on(btn, 'click', function () {
      if (!t) { btn.lastChild.textContent = 'Sure?'; btn.classList.add('warn'); t = setTimeout(function () { t = 0; btn.lastChild.textContent = label; btn.classList.remove('warn'); }, 2500); return; }
      clearTimeout(t); t = 0; btn.lastChild.textContent = label; btn.classList.remove('warn'); fn();
    });
  }
  function bump(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
  function askChat(text) {
    setTab('chat');
    input.value = text; autoGrow();
    if (!busy) send();
  }

  // ---- tabs ----
  var TABS = [
    ['chat', 'chat', 'Chat', 'Talk with Sigmund:AI.'],
    ['calc', 'calc', 'Calc', 'Scientific calculator with exact answers and an equation solver.'],
    ['graph', 'graph', 'Graph', 'Graph functions and find zeros, peaks and intersections.'],
    ['timer', 'timer', 'Timer', 'Focus timer for study sessions and breaks.'],
    ['notes', 'note', 'Notes', 'A notepad Sigmund can quiz you on or turn into flashcards.'],
    ['games', 'game', 'Games', 'Your Sigmund:re game library, plus quick games for a break.']
  ];
  var tabBar = E('div', { className: 'tabs', role: 'tablist' }), tabBtns = {}, panes = {}, toolHost = E('div', { className: 'tvh' });
  TABS.forEach(function (t) {
    var b = E('button', { className: 'tab', type: 'button', role: 'tab' }, [icon(t[1]), E('span', null, [t[2]])]);
    tip(b, t[3], t[2]);
    on(b, 'click', function () { setTab(t[0]); });
    tabBtns[t[0]] = b; tabBar.appendChild(b);
  });
  body.insertBefore(tabBar, log);
  body.appendChild(toolHost);
  var BUILD = { calc: buildCalc, graph: buildGraph, timer: buildTimer, notes: buildNotes, games: buildGames };
  function setTab(id) {
    if (!tabBtns[id]) id = 'chat';
    if (S.tab !== id) { S.tab = id; saveS(); }
    Object.keys(tabBtns).forEach(function (k) { tabBtns[k].classList.toggle('on', k === id); tabBtns[k].setAttribute('aria-selected', String(k === id)); });
    panel.classList.toggle('tv', id !== 'chat');
    if (id !== 'chat' && !panes[id]) { panes[id] = BUILD[id](); toolHost.appendChild(panes[id].el); }
    Object.keys(panes).forEach(function (k) {
      var p = panes[k], vis = k === id;
      p.el.hidden = !vis;
      if (vis && p.show) p.show();
      if (!vis && p.hide) p.hide();
    });
    updatePill();
    if (id === 'chat') { try { input.focus({ preventScroll: true }); } catch (e) {} scrollDown(true); }
  }

  // ---- math editor: typing ^ goes up into an exponent, / builds a stacked fraction, sqrt makes a root ----
  // The content is a tree: a "row" is an array of items; an item is a character {t:'c', v}, or a block
  // {t:'sup', a:row}, {t:'frac', a:numerator, b:denominator}, {t:'sqrt', a:row}. The cursor is a row and a position.
  var MF_FN = ['arcsin', 'arccos', 'arctan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'sin', 'cos', 'tan', 'sec', 'csc', 'cot', 'ln', 'log', 'exp', 'abs', 'cbrt', 'root', 'floor', 'ceil', 'round', 'sign', 'min', 'max', 'gcd', 'lcm', 'mod', 'ncr', 'npr', 'fact', 'ans'];
  var MF_OPS = /^[+−×÷=<>≤≥,]$/;
  function mfKeys(b) { return b.t === 'frac' ? ['a', 'b'] : ['a']; }
  function mfSer(row) {
    var s = '';
    row.forEach(function (it) {
      if (it.t === 'c') s += { '×': '*', '÷': '/', '−': '-', '·': '*' }[it.v] || it.v;
      else if (it.t === 'sup') s += '^(' + mfSer(it.a) + ')';
      else if (it.t === 'frac') s += '((' + mfSer(it.a) + ')/(' + mfSer(it.b) + '))';
      else if (it.t === 'sqrt') s += 'sqrt(' + mfSer(it.a) + ')';
    });
    return s;
  }
  function mfNice(row) {
    var s = '';
    function g(r) { var t = mfNice(r); return r.length > 1 ? '(' + t + ')' : t; }
    row.forEach(function (it) {
      if (it.t === 'c') s += { '×': '*', '÷': '/', '−': '-', '·': '*' }[it.v] || it.v;
      else if (it.t === 'sup') s += '^' + g(it.a);
      else if (it.t === 'frac') s += g(it.a) + '/' + g(it.b);
      else if (it.t === 'sqrt') s += 'sqrt(' + mfNice(it.a) + ')';
    });
    return s;
  }
  function mfChars(str, out) { Array.from(String(str)).forEach(function (ch) { out.push({ t: 'c', v: ch }); }); return out; }
  // linear text (what the parser reads, or what was saved) -> editor rows
  function mfFromText(text) {
    var out = [];
    var src = String(text || '').trim();
    if (!src) return out;
    var parts = src.replace(/==/g, '=').split('=');
    try {
      parts.forEach(function (p, i) { if (i) mfChars('=', out); mfBuild(MX.parse(p), out); });
      return out;
    } catch (e) { return mfChars(src.replace(/\*/g, '×').replace(/-/g, '−'), []); }
  }
  function mfBuild(n, out) {
    var PR = { '+': 1, '-': 1, '*': 2, '/': 3, neg: 2, '^': 4, '!': 5, '%': 5 };
    function pr(m) { return m[0] === 'f' || m[0] === 'n' || m[0] === 'c' || m[0] === 'v' ? 9 : PR[m[0]] || 9; }
    function startsNum(m) {
      if (pr(m) < 2) return false;
      if (m[0] === 'n' || m[0] === 'neg') return true;
      if (m[0] === '*') return startsNum(m[1]);
      if (m[0] === '^' || m[0] === '!' || m[0] === '%') return pr(m[1]) < 9 ? false : startsNum(m[1]);
      return false;
    }
    function wrap(m, min) { if (pr(m) < min) { mfChars('(', out); B(m); mfChars(')', out); } else B(m); }
    function B(m) {
      switch (m[0]) {
        case 'n': mfChars(String(m[1]).replace('e+', 'e'), out); return;
        case 'c': mfChars({ pi: 'π', tau: 'τ', phi: 'φ' }[m[1]] || m[1], out); return;
        case 'v': mfChars(m[1] === 'theta' ? 'θ' : m[1], out); return;
        case 'neg': mfChars('−', out); wrap(m[1], 2); return;
        case '+': B(m[1]); mfChars('+', out); B(m[2]); return;
        case '-': B(m[1]); mfChars('−', out); wrap(m[2], 2); return;
        case '*': wrap(m[1], 2); if (m[2][0] === 'neg') { mfChars('(', out); B(m[2]); mfChars(')', out); return; } if (startsNum(m[2])) mfChars('×', out); wrap(m[2], 2); return;
        case '/': var f = { t: 'frac', a: [], b: [] }; mfBuild(m[1], f.a); mfBuild(m[2], f.b); out.push(f); return;
        case '^': if (pr(m[1]) < 9 || m[1][0] === 'f' && m[1][1] !== 'sqrt') { mfChars('(', out); B(m[1]); mfChars(')', out); } else B(m[1]); var s = { t: 'sup', a: [] }; mfBuild(m[2], s.a); out.push(s); return;
        case '!': wrap(m[1], 9); mfChars('!', out); return;
        case '%': wrap(m[1], 9); mfChars('%', out); return;
        case 'f':
          if (m[1] === 'sqrt') { var q = { t: 'sqrt', a: [] }; mfBuild(m[2][0], q.a); out.push(q); return; }
          if (m[1] === 'abs') { mfChars('|', out); B(m[2][0]); mfChars('|', out); return; }
          if (m[1] === 'exp') { mfChars('e', out); var x = { t: 'sup', a: [] }; mfBuild(m[2][0], x.a); out.push(x); return; }
          mfChars(m[1] + '(', out);
          m[2].forEach(function (a, i) { if (i) mfChars(',', out); B(a); });
          mfChars(')', out); return;
      }
    }
    B(n);
    return out;
  }
  function MathField(o) {
    o = o || {};
    var el = E('div', { className: 'mf' + (o.cls ? ' ' + o.cls : '') });
    var view = E('span', { className: 'mfv' });
    var ta = E('textarea', { className: 'mfi', rows: 1, spellcheck: false, autocomplete: 'off' });
    ta.setAttribute('autocapitalize', 'off'); ta.setAttribute('autocorrect', 'off'); ta.setAttribute('aria-label', o.label || 'Math');
    el.appendChild(view); el.appendChild(ta);
    var row = [], cur = { s: row, i: 0 }, focused = false, all = false;
    function owner(s, r, ps) {               // which block (and which part of it) holds row s
      r = r || row;
      for (var i = 0; i < r.length; i++) {
        var it = r[i]; if (it.t === 'c') continue;
        var ks = mfKeys(it);
        for (var k = 0; k < ks.length; k++) {
          if (it[ks[k]] === s) return { blk: it, key: ks[k], ps: r, pi: i };
          var f = owner(s, it[ks[k]]); if (f) return f;
        }
      }
      return null;
    }
    function empty(b) { return mfKeys(b).every(function (k) { return !b[k].length; }); }
    function changed() { all = false; render(); if (o.onChange) o.onChange(); }
    function insertItem(it) { cur.s.splice(cur.i, 0, it); cur.i++; }
    function supOpen() {                   // inside an exponent with no unclosed "(" before the cursor?
      var ow = owner(cur.s); if (!ow || !(ow.blk.t === 'sup' || (ow.blk.t === 'frac' && ow.key === 'b'))) return false;
      var d = 0; for (var i = 0; i < cur.i; i++) { var v = cur.s[i].v; if (v === '(') d++; else if (v === ')') d--; }
      return d <= 0 && cur.s.length > 0;
    }
    function exitBlock() { var ow = owner(cur.s); if (ow) cur = { s: ow.ps, i: ow.pi + 1 }; }
    function makeFrac() {
      var s = cur.s, i = cur.i, j = i, d = 0;
      while (j > 0) {
        var it = s[j - 1];
        if (it.t !== 'c') { j--; continue; }
        if (it.v === ')') { d++; j--; continue; }
        if (it.v === '(') { if (!d) break; d--; j--; continue; }
        if (!d && (MF_OPS.test(it.v) || it.v === '−')) break;
        j--;
      }
      var num = s.splice(j, i - j), f = { t: 'frac', a: num, b: [] };
      s.splice(j, 0, f);
      cur = num.length ? { s: f.b, i: 0 } : { s: f.a, i: 0 };
    }
    function typeChar(ch) {
      if (all) { row.length = 0; cur = { s: row, i: 0 }; all = false; }
      if (ch === '*') ch = '×';
      if (ch === '-') ch = '−';
      if (ch === '^') { var sp = { t: 'sup', a: [] }; insertItem(sp); cur = { s: sp.a, i: 0 }; return; }
      if (ch === '/') { makeFrac(); return; }
      if ((/^[+−=,]$/.test(ch) || ch === ')') && supOpen() && cur.i === cur.s.length) exitBlock();   // x^2+1 leaves the exponent
      insertItem({ t: 'c', v: ch });
      if (/[a-z]/i.test(ch)) {              // typed "sqrt" or "pi": turn it into the real thing
        var tail = cur.s.slice(Math.max(0, cur.i - 4), cur.i).map(function (it) { return it.t === 'c' ? it.v : '\u0000'; }).join('');
        if (/sqrt$/i.test(tail)) { cur.s.splice(cur.i - 4, 4); cur.i -= 4; var q = { t: 'sqrt', a: [] }; insertItem(q); cur = { s: q.a, i: 0 }; }
        else if (/pi$/i.test(tail) && !/[a-z]pi$/i.test(tail)) { cur.s.splice(cur.i - 2, 2, { t: 'c', v: 'π' }); cur.i -= 1; }
      }
    }
    function insertText(t) {                // from buttons and history
      if (all) { row.length = 0; cur = { s: row, i: 0 }; all = false; }
      if (t === '^2') { var s2 = { t: 'sup', a: [{ t: 'c', v: '2' }] }; insertItem(s2); }
      else if (t === '^') typeChar('^');
      else if (t === '√(' || t === 'sqrt(') { var q = { t: 'sqrt', a: [] }; insertItem(q); cur = { s: q.a, i: 0 }; }
      else if (/^[a-z]+\($/i.test(t)) { mfChars(t, []).forEach(insertItem); cur.s.splice(cur.i, 0, { t: 'c', v: ')' }); }
      else if (/^[\d.]+$|^[a-z]$|^[π+−×÷(),%!]$|^ans$/i.test(t)) Array.from(t).forEach(function (ch) { insertItem({ t: 'c', v: ch }); });
      else mfFromText(t).forEach(insertItem);
      changed();
    }
    function backspace() {
      if (all) { clear(); return; }
      var s = cur.s, i = cur.i;
      if (i > 0) {
        var it = s[i - 1];
        if (it.t === 'c') { s.splice(i - 1, 1); cur.i--; }
        else if (empty(it)) { s.splice(i - 1, 1); cur.i--; }
        else { var ks = mfKeys(it), k = ks[ks.length - 1]; cur = { s: it[k], i: it[k].length }; }
      } else {
        var ow = owner(s); if (!ow) return;
        if (ow.blk.t === 'frac' && ow.key === 'b') { cur = { s: ow.blk.a, i: ow.blk.a.length }; render(); return; }
        var items = [], before = 0, ks2 = mfKeys(ow.blk);
        ks2.forEach(function (k) { if (k === ow.key) before = items.length; items = items.concat(ow.blk[k]); });
        ow.ps.splice.apply(ow.ps, [ow.pi, 1].concat(items));
        cur = { s: ow.ps, i: ow.pi + before };
      }
      changed();
    }
    function left() {
      var s = cur.s, i = cur.i;
      if (i > 0) { var it = s[i - 1]; if (it.t === 'c') cur.i--; else { var ks = mfKeys(it), k = ks[ks.length - 1]; cur = { s: it[k], i: it[k].length }; } }
      else { var ow = owner(s); if (!ow) return; var ks2 = mfKeys(ow.blk), ki = ks2.indexOf(ow.key); cur = ki > 0 ? { s: ow.blk[ks2[ki - 1]], i: ow.blk[ks2[ki - 1]].length } : { s: ow.ps, i: ow.pi }; }
    }
    function right() {
      var s = cur.s, i = cur.i;
      if (i < s.length) { var it = s[i]; if (it.t === 'c') cur.i++; else cur = { s: it[mfKeys(it)[0]], i: 0 }; }
      else { var ow = owner(s); if (!ow) return; var ks = mfKeys(ow.blk), ki = ks.indexOf(ow.key); cur = ki < ks.length - 1 ? { s: ow.blk[ks[ki + 1]], i: 0 } : { s: ow.ps, i: ow.pi + 1 }; }
    }
    function vert(up) {
      var ow = owner(cur.s);
      while (ow && ow.blk.t !== 'frac') ow = owner(ow.ps);
      if (ow && ((up && ow.key === 'b') || (!up && ow.key === 'a'))) { var t = ow.blk[up ? 'a' : 'b']; cur = { s: t, i: Math.min(cur.i, t.length) }; return true; }
      var o2 = owner(cur.s);
      if (o2 && o2.blk.t === 'sup' && !up) { cur = { s: o2.ps, i: o2.pi + 1 }; return true; }
      return false;
    }
    function clear() { row.length = 0; cur = { s: row, i: 0 }; changed(); }
    function caretEl() { return E('span', { className: 'mfc' }); }
    function upright(s) {                   // letters that spell a function name are upright, variables italic
      var flags = new Array(s.length), i = 0;
      while (i < s.length) {
        if (s[i].t === 'c' && /[a-z]/i.test(s[i].v)) {
          var j = i, w = ''; while (j < s.length && s[j].t === 'c' && /[a-z]/i.test(s[j].v)) { w += s[j].v; j++; }
          var up = w.length > 1 && MF_FN.some(function (f) { return w.toLowerCase().indexOf(f) >= 0; });
          for (var k = i; k < j; k++) flags[k] = up; i = j;
        } else i++;
      }
      return flags;
    }
    function rrow(s, top) {
      var sp = E('span', { className: 'mfr' + (s.length ? '' : ' mfe') + (top ? ' mft' : '') }), up = upright(s);
      sp._s = s;
      s.forEach(function (it, i) {
        if (focused && cur.s === s && cur.i === i) sp.appendChild(caretEl());
        var e;
        if (it.t === 'c') {
          var v = it.v, cls = /[a-zθ]/i.test(v) && v !== 'e' ? (up[i] ? 'mfu' : 'mfl') : MF_OPS.test(v) || v === '−' ? 'mfo' : 'mfn';
          e = E('span', { className: cls }, [v === ',' ? ', ' : v]);
        } else if (it.t === 'sup') e = E('span', { className: 'mfsup' }, [rrow(it.a)]);
        else if (it.t === 'frac') e = E('span', { className: 'mffr' }, [E('span', { className: 'mfnu' }, [rrow(it.a)]), E('span', { className: 'mfde' }, [rrow(it.b)])]);
        else e = E('span', { className: 'mfsq' }, [E('span', { className: 'mfrs' }, ['√']), E('span', { className: 'mfrb' }, [rrow(it.a)])]);
        e._s = s; e._i = i;
        sp.appendChild(e);
      });
      if (focused && cur.s === s && cur.i === s.length) sp.appendChild(caretEl());
      return sp;
    }
    function render() {
      view.textContent = '';
      if (!row.length && !focused) { view.appendChild(E('span', { className: 'mfph' }, [o.placeholder || ''])); return; }
      var r = rrow(row, true);
      if (all) r.classList.add('mfall');
      view.appendChild(r);
      var c = view.querySelector('.mfc');
      if (c && c.scrollIntoView && focused) { try { c.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {} }
    }
    function focusIn() { try { ta.focus({ preventScroll: true }); } catch (e) { ta.focus(); } }
    on(ta, 'focus', function () { focused = true; el.classList.add('on'); render(); });
    on(ta, 'blur', function () { focused = false; el.classList.remove('on'); all = false; render(); if (o.onBlur) o.onBlur(); });
    on(ta, 'input', function () {
      var v = ta.value; ta.value = '';
      if (!v) return;
      if (o.beforeType && o.beforeType(v) === false) return;
      Array.from(v).forEach(function (ch) { if (ch !== '\n') typeChar(ch); });
      changed();
    });
    on(ta, 'paste', function (e) {
      var t = (e.clipboardData || W.clipboardData).getData('text'); e.preventDefault();
      if (t) insertText(t.replace(/\s+/g, ' '));
    });
    on(ta, 'copy', function (e) { e.preventDefault(); try { e.clipboardData.setData('text/plain', mfSer(row)); } catch (er) {} });
    on(ta, 'keydown', function (e) {
      if (o.onKey && o.onKey(e) === true) { e.preventDefault(); return; }
      var k = e.key, mod = e.ctrlKey || e.metaKey;
      if (mod && (k === 'a' || k === 'A')) { e.preventDefault(); all = true; render(); return; }
      if (mod) return;
      if (k === 'Enter') { e.preventDefault(); if (o.onEnter) o.onEnter(); return; }
      if (k === 'Backspace') { e.preventDefault(); backspace(); return; }
      if (k === 'Delete') { e.preventDefault(); if (cur.i < cur.s.length) { right(); backspace(); } return; }
      if (k === 'ArrowLeft') { e.preventDefault(); all = false; left(); render(); return; }
      if (k === 'ArrowRight') { e.preventDefault(); all = false; right(); render(); return; }
      if (k === 'ArrowUp' || k === 'ArrowDown') { if (vert(k === 'ArrowUp')) { e.preventDefault(); render(); } return; }
      if (k === 'Home') { e.preventDefault(); cur = { s: row, i: 0 }; render(); return; }
      if (k === 'End') { e.preventDefault(); cur = { s: row, i: row.length }; render(); return; }
    });
    on(el, 'mousedown', function (e) {
      e.preventDefault();
      var t = e.target, hit = null;
      while (t && t !== el) { if (t._s && t._i != null) { hit = t; break; } if (t._s && t.classList.contains('mfe')) { cur = { s: t._s, i: 0 }; focusIn(); render(); return; } t = t.parentNode; }
      if (hit) { var r = hit.getBoundingClientRect(); cur = { s: hit._s, i: hit._i + (e.clientX > r.left + r.width / 2 ? 1 : 0) }; }
      else cur = { s: row, i: row.length };
      all = false; focusIn(); render();
    });
    on(el, 'touchend', function () { focusIn(); });
    render();
    return {
      el: el,
      get value() { return mfSer(row); },
      get text() { return mfNice(row); },
      setText: function (t) { row.length = 0; mfFromText(t).forEach(function (it) { row.push(it); }); cur = { s: row, i: row.length }; render(); },
      insert: insertText,
      backspace: backspace,
      clear: clear,
      focus: focusIn,
      isEmpty: function () { return !row.length; },
      focused: function () { return focused; }
    };
  }

  // ---- calculator ----
  var CALC = { ans: 0, vars: {}, hist: load('calc', []) };
  function buildCalc() {
    var el = E('div', { className: 'pane calc' });
    var histBox = E('div', { className: 'chist' });
    var prev = E('div', { className: 'cprev' }), mode = E('span', { className: 'cmode' });
    var fresh = false;
    var exp = MathField({ cls: 'cmf', placeholder: '0', label: 'Calculation',
      onChange: function () { live(); },
      onEnter: function () { run(); },
      beforeType: function (v) { if (fresh) { fresh = false; if (/^[+\-*/^%!×÷−]/.test(v)) exp.setText('ans'); else exp.clear(); } },
      onKey: function (e) {
        if (e.key === 'Escape') { e.stopPropagation(); exp.clear(); fresh = false; return true; }
        if (e.key === 'ArrowUp' && CALC.hist.length && (exp.isEmpty() || fresh)) { exp.setText(CALC.hist[CALC.hist.length - 1].e); fresh = false; live(); return true; }
        if (e.key === 'Backspace' && fresh) { exp.clear(); fresh = false; return true; }
      } });
    var disp = E('div', { className: 'cdisp' }, [mode, exp.el, prev]);
    var keys = E('div', { className: 'keys' }), modeBtn = null;
    var K = [
      ['RAD', 'md'], ['(', 'fn', '('], [')', 'fn', ')'], ['%', 'fn', '%'], ['AC', 'ac'],
      ['sin', 'fn', 'sin('], ['cos', 'fn', 'cos('], ['tan', 'fn', 'tan('], ['ln', 'fn', 'ln('], ['log', 'fn', 'log('],
      ['x²', 'fn', '^2'], ['xʸ', 'fn', '^'], ['√', 'fn', '√('], ['π', 'fn', 'π'], ['x', 'fn', 'x'],
      ['7'], ['8'], ['9'], ['÷', 'op', '÷'], ['⌫', 'fn bk'],
      ['4'], ['5'], ['6'], ['×', 'op', '×'], ['ans', 'fn', 'ans'],
      ['1'], ['2'], ['3'], ['−', 'op', '−'], ['=', 'eq grad'],
      ['0'], ['.'], [',', 'fn', ','], ['+', 'op', '+']
    ];
    var KTIP = { RAD: 'Angle unit for sin, cos and tan. Click to switch between radians and degrees.', AC: 'Clear', '⌫': 'Delete', ans: 'The last answer', x: 'Unknown for equations, like 2x + 3 = 11', '=': 'Equals' };
    K.forEach(function (k, i) {
      var b = E('button', { className: 'ck' + (k[1] ? ' ' + k[1] : ''), type: 'button', textContent: k[0] });
      if (i === 32) tip(b, 'For functions with two inputs, like log(8, 2) or nCr(5, 2).', 'Comma');
      else if (KTIP[k[0]] && k[1] !== 'eq grad') tip(b, KTIP[k[0]], k[0] === 'RAD' ? 'Angle unit' : k[0]);
      on(b, 'pointerdown', function (e) { if (e.pointerType === 'mouse') e.preventDefault(); });   // keep the caret where it is
      on(b, 'click', function () { press(k, i); });
      keys.appendChild(b);
      if (k[1] === 'md') modeBtn = b;
    });
    var clr = tchip('trash', 'Clear', 'Clear the history.');
    var hHead = E('div', { className: 'chh' }, [E('span', { className: 'lbl' }, ['History']), E('span', { className: 'sp' }), clr]);
    on(clr, 'click', function () { CALC.hist = []; save('calc', []); renderHist(); });
    el.appendChild(hHead); el.appendChild(histBox); el.appendChild(disp); el.appendChild(keys);
    function setMode() { var d = !!S.deg; mode.textContent = d ? 'DEG' : 'RAD'; modeBtn.textContent = d ? 'DEG' : 'RAD'; }
    function scope() { return Object.assign({ ans: CALC.ans }, CALC.vars); }
    function insert(t) {
      if (fresh) { fresh = false; if (/^[+−\-×÷*/^%!]/.test(t)) exp.setText('ans'); else exp.clear(); }
      exp.insert(t);
    }
    function press(k, i) {
      var lab = k[0];
      if (lab === 'AC') { fresh = false; exp.clear(); return; }
      if (lab === '⌫') { if (fresh) { fresh = false; exp.clear(); } else exp.backspace(); return; }
      if (k[1] === 'eq grad') { run(); return; }
      if (k[1] === 'md') { S.deg = !S.deg; saveS(); setMode(); live(); return; }
      insert(k[2] || lab);
    }
    function live() {
      prev.classList.remove('er');
      var s = exp.value.trim();
      if (!s || s.indexOf('=') >= 0 || fresh) { if (!fresh) prev.textContent = ''; return; }
      try { var r = calcRun(s, !!S.deg, scope()); prev.textContent = r.kind === 'value' && !(s === MX.plain(r.v)) ? '= ' + MX.fmt(r.v) : ''; }
      catch (e) { prev.textContent = ''; }
    }
    function run() {
      var src = exp.value.trim(); if (!src || fresh) return;
      var r, err = null;
      try { r = calcRun(src, !!S.deg, scope()); }
      catch (e) {
        err = e;
        if (src.indexOf('=') < 0 && / has no value$/.test(e.message)) { try { r = calcRun(src + ' = 0', !!S.deg, scope()); src += ' = 0'; err = null; } catch (e2) {} }
      }
      if (err) { prev.textContent = err.message; prev.classList.add('er'); bump(disp, 'shake'); return; }
      var item = { e: src };
      if (r.kind === 'value') { CALC.ans = r.v; item.r = MX.fmt(r.v); item.x = MX.exact(r.v); item.v = MX.plain(r.v); }
      else if (r.kind === 'set') { CALC.vars[r.name] = r.v; item.r = r.name + ' = ' + MX.fmt(r.v); item.v = r.name; }
      else if (r.kind === 'check') item.r = r.ok ? 'True' : 'False';
      else {
        item.r = r.roots.length ? r.roots.map(function (v) { return r.name + ' = ' + MX.fmt(v); }).join(',  ') : 'No real solution';
        item.x = r.roots.map(MX.exact).filter(Boolean).join(',  ');
        if (r.roots.length) { CALC.ans = r.roots[r.roots.length === 1 ? 0 : 0]; item.v = MX.plain(r.roots[0]); }
      }
      CALC.hist.push(item); if (CALC.hist.length > 60) CALC.hist.splice(0, CALC.hist.length - 60);
      save('calc', CALC.hist); renderHist();
      if (r.kind === 'value') { exp.setText(item.v); fresh = true; prev.textContent = item.x ? '= ' + item.x : ''; }
      else { exp.clear(); fresh = false; prev.textContent = ''; }
    }
    function renderHist() {
      histBox.textContent = '';
      clr.hidden = !CALC.hist.length;
      if (!CALC.hist.length) { histBox.appendChild(E('div', { className: 'emp' }, ['No calculations yet'])); return; }
      CALC.hist.forEach(function (it) {
        var cp = ibtn('copy', 'Copy', 'sm'), ex = ibtn('spark', 'Explain', 'sm');
        tip(cp, 'Copy the answer.'); tip(ex, 'Ask Sigmund to explain this step by step.');
        var row = E('div', { className: 'hrow' }, [E('div', { className: 'ha' }, [cp, ex]), E('div', { className: 'he' }, [mathView(it.e) || it.e]), E('div', { className: 'hr' }, [it.r]), it.x ? E('div', { className: 'hf' }, ['= ' + it.x]) : null]);
        on(cp, 'click', function (e) { e.stopPropagation(); copy(it.v || it.r, cp); });
        on(ex, 'click', function (e) { e.stopPropagation(); askChat((/=/.test(it.e) ? 'Explain step by step how to solve ' : 'Explain step by step how to work out ') + it.e + (S.deg && /sin|cos|tan/.test(it.e) ? ' (angles in degrees)' : '') + '. The answer is ' + it.r + (it.x ? ' (' + it.x + ')' : '') + '.'); });
        on(row, 'click', function () { if (fresh) { fresh = false; exp.clear(); } insert(it.v != null ? it.v : it.e); exp.focus(); });
        histBox.appendChild(row);
      });
      histBox.scrollTop = histBox.scrollHeight;
    }
    setMode(); renderHist();
    return { el: el, show: function () { histBox.scrollTop = histBox.scrollHeight; if (W.matchMedia && W.matchMedia('(pointer:fine)').matches) setTimeout(function () { exp.focus(); }, 30); } };
  }

  // ---- grapher ----
  var grapher = null;
  function buildGraph() {
    var el = E('div', { className: 'pane graph' }), box = E('div', { className: 'gbox' });
    var gv = GraphView(box, { interactive: true, eq: true, pts: S.gpts !== false });
    var zi = ibtn('zin', 'Zoom in', 'sm'), zo = ibtn('zout', 'Zoom out', 'sm'), hm = ibtn('home', 'Reset view', 'sm');
    tip(zi, 'Zoom in. You can also scroll or pinch.'); tip(zo, 'Zoom out.'); tip(hm, 'Back to the standard view.');
    box.appendChild(E('div', { className: 'gctl' }, [zi, zo, hm]));
    on(zi, 'click', function () { gv.zoom(0.6); }); on(zo, 'click', function () { gv.zoom(1 / 0.6); }); on(hm, 'click', function () { gv.reset(); });
    var list = E('div', { className: 'gfns' }), rows = [];
    var add = tchip('plus', 'Add', 'Add another function.');
    var ptsB = tchip('mine', 'Points', 'Mark zeros, intercepts, peaks, valleys and intersections. Hover one to read it.', S.gpts !== false ? 'on' : '');
    var exB = tchip('spark', 'Explain', 'Ask Sigmund to explain these graphs.');
    var bar = E('div', { className: 'gbar' }, [add, ptsB, E('span', { className: 'sp' }), exB]);
    el.appendChild(box); el.appendChild(list); el.appendChild(bar);
    var svT = 0;
    function sync() {
      gv.setFns(rows.map(function (r) { return r.F; }));
      add.hidden = rows.length >= 6;
      clearTimeout(svT); svT = setTimeout(function () { save('graph', rows.map(function (r) { return { s: r.mf.value, o: !!r.F.off }; })); }, 300);
    }
    function compile(r, quiet) {
      var c = compileFn(r.mf.value);
      r.F.src = r.mf.text.trim(); r.F.f = c.f; r.F.vx = c.vx; r.F.err = c.err;
      clearTimeout(r.t);
      var show = function () { r.el.classList.toggle('bad', !!c.err); r.er.textContent = c.err || ''; };
      if (!c.err || quiet === false) show(); else { r.el.classList.remove('bad'); r.er.textContent = ''; r.t = setTimeout(show, 700); }
    }
    function addRow(src, off, focus) {
      if (rows.length >= 6) return;
      var used = rows.map(function (r) { return r.F.color; }), color = GCOL.filter(function (c) { return used.indexOf(c) < 0; })[0] || GCOL[0];
      var dot = E('button', { className: 'gdot' + (off ? ' off' : ''), type: 'button' }); dot.style.color = color;
      tip(dot, 'Show or hide this graph.', 'Show/hide');
      var r;
      var mf = MathField({ cls: 'gmf', label: 'Function', placeholder: rows.length ? '2x + 1' : 'x\u00b2 \u2212 4',
        onChange: function () { compile(r); sync(); },
        onBlur: function () { compile(r, false); },
        onEnter: function () { var i = rows.indexOf(r); if (i === rows.length - 1) { if (!mf.isEmpty()) addRow('', false, true); } else rows[i + 1].mf.focus(); } });
      if (src) mf.setText(src);
      var del = ibtn('x', 'Remove', 'sm'); tip(del, 'Remove this function.');
      var er = E('div', { className: 'ger' });
      var rowEl = E('div', { className: 'gfn' }, [dot, E('span', { className: 'lab' }, ['y =']), E('div', { className: 'gin' }, [mf.el]), del]);
      r = { el: rowEl, wrap: E('div', { className: 'gfw' }, [rowEl, er]), mf: mf, er: er, F: { color: color, off: !!off } };
      on(dot, 'click', function () { r.F.off = !r.F.off; dot.classList.toggle('off', r.F.off); sync(); });
      on(del, 'click', function () { var i = rows.indexOf(r); rows.splice(i, 1); r.wrap.remove(); if (!rows.length) addRow('', false, true); sync(); });
      rows.push(r); list.appendChild(r.wrap); compile(r, true);
      if (focus) setTimeout(function () { mf.focus(); }, 0);
      sync();
    }
    on(add, 'click', function () { addRow('', false, true); });
    on(ptsB, 'click', function () { gv.showPts = !gv.showPts; S.gpts = gv.showPts; saveS(); ptsB.classList.toggle('on', gv.showPts); gv.draw(); });
    on(exB, 'click', function () {
      var fs = rows.filter(function (r) { return r.F.f || r.F.vx != null; }).map(function (r) { return (r.F.vx != null ? '' : 'y = ') + r.F.src; });
      if (!fs.length) { bump(list, 'shake'); return; }
      askChat('Explain ' + (fs.length > 1 ? 'these graphs' : 'this graph') + ': ' + fs.join(';  ') + '. Describe the shape and the key features (intercepts, turning points' + (fs.length > 1 ? ', where they intersect' : '') + ').');
    });
    (load('graph', null) || [{ s: '' }]).slice(0, 6).forEach(function (s) { addRow(s.s, s.o); });
    grapher = {
      el: el,
      show: function () { gv.fit(); gv.draw(); },
      load: function (srcs, V) {
        rows.slice().forEach(function (r) { r.wrap.remove(); }); rows = [];
        srcs.slice(0, 6).forEach(function (s) { addRow(s, false); });
        if (V) { gv.V = Object.assign({}, V); gv.eq = false; }
        gv.draw(); gv.analyze();
      }
    };
    return grapher;
  }
  function graphSpec(args) {
    var srcs = (Array.isArray(args.functions) ? args.functions : [args.functions]).filter(function (s) { return s != null && String(s).trim(); }).slice(0, 6).map(String);
    var fns = [], errors = [];
    srcs.forEach(function (s, i) {
      var c = compileFn(s);
      if (c.err || (!c.f && c.vx == null)) errors.push({ function: s, error: c.err || 'empty' });
      else fns.push({ src: s.replace(/^\s*y\s*=\s*/i, ''), f: c.f, vx: c.vx, color: GCOL[fns.length % GCOL.length] });
    });
    var x0 = isFinite(+args.xmin) ? +args.xmin : -10, x1 = isFinite(+args.xmax) ? +args.xmax : 10;
    if (!(x1 > x0)) { x0 = -10; x1 = 10; }
    var yr = isFinite(+args.ymin) && isFinite(+args.ymax) && +args.ymax > +args.ymin ? [+args.ymin, +args.ymax] : fitY(fns, x0, x1);
    return { fns: fns, errors: errors, V: { x0: x0, x1: x1, y0: yr[0], y1: yr[1] } };
  }
  function graphCard(args, col, before) {
    var sp = graphSpec(args || {});
    if (!sp.fns.length) return sp;
    var gc = E('div', { className: 'gc' });
    var leg = E('div', { className: 'gleg' });
    sp.fns.forEach(function (F) { var i = E('i'); i.style.background = F.color; leg.appendChild(E('span', null, [i, mathView((F.vx != null ? '' : 'y = ') + F.src) || E('code', null, [(F.vx != null ? '' : 'y = ') + F.src])])); });
    var open = tchip('graph', 'Open in Graph', 'Open these in the Graph tab to zoom, pan and trace.', 'sm');
    leg.appendChild(open);
    var card = E('div', { className: 'gcard' }, [gc, leg]);
    col.insertBefore(card, before);
    var gv = GraphView(gc, { interactive: false, eq: false });
    gv.V = sp.V; gv.setFns(sp.fns);
    on(open, 'click', function () {
      if (!panes.graph) { panes.graph = buildGraph(); toolHost.appendChild(panes.graph.el); }
      setTab('graph');
      grapher.load(sp.fns.map(function (F) { return F.vx != null ? 'x = ' + F.src.replace(/^\s*x\s*=\s*/i, '') : F.src; }), sp.V);
    });
    return sp;
  }

  // ---- tools Gemini can call ----
  var STUDY_TOOLS = [
    { name: 'calculate', description: 'Work out a math expression exactly, or solve a one-variable equation. Use this for any arithmetic or numeric checking instead of doing it in your head. Plain syntax only (no LaTeX): + - * / ^, parentheses, sqrt(), cbrt(), root(x,n), abs(), sin cos tan sec csc cot, asin acos atan, ln(), log() (base 10) or log(x, base), exp(), n!, nCr(n,r), nPr(n,r), gcd(a,b), lcm(a,b), mod(a,b), round(x,digits), pi, e. 2x and 3(x+1) mean multiplication. For an equation include one "=", e.g. "2x + 3 = 11" or "x^2 - 5x + 6 = 0".',
      parameters: { type: 'object', properties: { expression: { type: 'string' }, angle: { type: 'string', enum: ['radians', 'degrees'], description: 'Unit for trig functions. Default radians.' } }, required: ['expression'] } },
    { name: 'graph', description: 'Draw functions of x on a graph inside the chat, where the user can hover to trace them. Returns the x-intercepts, y-intercepts, maximums, minimums and intersections inside the view. Use it when seeing the graph helps: the shape of a function, its zeros or turning points, where two graphs meet, or how a change transforms a graph. Plain syntax, same as calculate; a vertical line is written "x = 3".',
      parameters: { type: 'object', properties: { functions: { type: 'array', items: { type: 'string' }, description: 'Up to 6 expressions in x, e.g. ["x^2 - 4", "2x + 1"]' },
        xmin: { type: 'number' }, xmax: { type: 'number' }, ymin: { type: 'number' }, ymax: { type: 'number' } }, required: ['functions'] } }
  ];
  TOOLS[0].functionDeclarations = TOOLS[0].functionDeclarations.concat(STUDY_TOOLS);
  var STUDY_SYS = ' You also have calculate (exact arithmetic and solving one-variable equations; use it rather than doing arithmetic in your head) and graph (draws functions in the chat for the user; use it when seeing a graph would help).';
  TOOL_SYS += STUDY_SYS; SOLO_SYS += STUDY_SYS;
  TOOL_LABEL.calculate = ['calc', 'Calculating…', 'Calculated'];
  TOOL_LABEL.graph = ['graph', 'Graphing…', 'Graphed'];
  function calcTool(a) {
    var src = String(a.expression || ''), deg = /^deg/i.test(String(a.angle || ''));
    try {
      var r = calcRun(src, deg, {});
      if (r.kind === 'value') { var o = { expression: src, result: MX.plain(r.v) }, x = MX.exact(r.v); if (x) o.exact = x.replace(/−/g, '-'); if (!isFinite(r.v)) o.note = 'undefined (division by zero or outside the domain)'; return o; }
      if (r.kind === 'set') return { expression: src, result: MX.plain(r.v) };
      if (r.kind === 'check') return { expression: src, result: r.ok ? 'true' : 'false' };
      var res = { equation: src, variable: r.name, solutions: r.roots.map(MX.plain) };
      var ex = r.roots.map(MX.exact); if (ex.some(Boolean)) res.exact = ex.map(function (e, i) { return (e || MX.plain(r.roots[i])).replace(/−/g, '-'); });
      if (!r.roots.length) res.note = 'No real solutions found.';
      else if (r.roots.length >= 10) res.note = 'Showing the 10 solutions nearest 0; there may be more.';
      return res;
    } catch (e) { return { error: e.message }; }
  }
  function graphTool(a, col, before) {
    var sp = graphCard(a, col, before);
    if (!sp.fns.length) return { error: sp.errors.length ? 'Could not read: ' + sp.errors.map(function (e) { return e.function + ' (' + e.error + ')'; }).join('; ') : 'No functions given.' };
    var pts = keyPoints(sp.fns, sp.V).slice(0, 30).map(function (p) { return { type: p.kind, of: p.of, x: +p.x.toPrecision(6), y: +p.y.toPrecision(6) }; });
    var out = { ok: true, shown_to_user: true, plotted: sp.fns.map(function (F) { return F.src; }), view: { xmin: sp.V.x0, xmax: sp.V.x1, ymin: +sp.V.y0.toPrecision(4), ymax: +sp.V.y1.toPrecision(4) }, key_points: pts };
    if (sp.errors.length) out.errors = sp.errors;
    return out;
  }

  // ---- focus timer ----
  var TM = { mode: 'focus', mins: Object.assign({ focus: 25, short: 5, long: 15 }, load('tm_mins', {})), left: 0, total: 0, end: 0, run: false, t: 0, day: load('tm_day', { d: '', n: 0 }) };
  TM.total = TM.left = TM.mins.focus * 60;
  var TMN = { focus: 'Focus', short: 'Short break', long: 'Long break' };
  var timerUI = null, actx = null;
  var tpill = E('button', { className: 'tpill', type: 'button', hidden: true }, [icon('timer', 12), E('span')]);
  tip(tpill, 'Your focus timer. Click to open it.', 'Timer');
  on(tpill, 'click', function () { setTab('timer'); });
  header.insertBefore(tpill, newBtn);
  function mmss(s) { s = Math.max(0, Math.ceil(s)); var m = Math.floor(s / 60); return m + ':' + ('0' + (s % 60)).slice(-2); }
  function updatePill() {
    tpill.hidden = !(TM.run && S.tab !== 'timer');
    if (!tpill.hidden) { tpill.lastChild.textContent = mmss(TM.left); tpill.classList.toggle('brk', TM.mode !== 'focus'); }
  }
  function tmTick() {
    if (TM.run) { TM.left = Math.max(0, (TM.end - Date.now()) / 1000); if (TM.left <= 0) { tmDone(); return; } }
    if (timerUI) timerUI.update(); updatePill();
  }
  function audio() { try { if (!actx) actx = new (W.AudioContext || W.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) { actx = null; } return actx; }
  function chime() {
    var a = audio(); if (!a) return;
    var t = a.currentTime;
    [659.25, 783.99, 1046.5].forEach(function (f, i) {
      var o = a.createOscillator(), g = a.createGain(), s = t + i * 0.18;
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.2, s + 0.02); g.gain.exponentialRampToValueAtTime(0.001, s + 1.1);
      o.connect(g); g.connect(a.destination); o.start(s); o.stop(s + 1.2);
    });
  }
  var flashT = 0;
  function flashTitle(msg) {
    clearInterval(flashT); var orig = D.title, n = 0;
    flashT = setInterval(function () { D.title = n % 2 ? orig : '⏰ ' + msg; if (++n > 11) { clearInterval(flashT); D.title = orig; } }, 1000);
  }
  function tmStart() { audio(); if (TM.left <= 0) TM.left = TM.total; TM.end = Date.now() + TM.left * 1000; TM.run = true; clearInterval(TM.t); TM.t = setInterval(tmTick, 250); tmTick(); }
  function tmPause() { if (TM.run) TM.left = Math.max(0, (TM.end - Date.now()) / 1000); TM.run = false; clearInterval(TM.t); tmTick(); }
  function tmSet(mode) { tmPause(); TM.mode = mode; TM.total = TM.left = TM.mins[mode] * 60; tmTick(); }
  function tmDone() {
    clearInterval(TM.t); TM.run = false; TM.left = 0;
    chime();
    var was = TM.mode;
    if (was === 'focus') { var today = new Date().toDateString(); if (TM.day.d !== today) TM.day = { d: today, n: 0 }; TM.day.n++; save('tm_day', TM.day); }
    flashTitle(was === 'focus' ? 'Break time' : 'Time to focus');
    var next = was === 'focus' ? (TM.day.n % 4 === 0 ? 'long' : 'short') : 'focus';
    TM.mode = next; TM.total = TM.left = TM.mins[next] * 60;
    if (host.style.display === 'none') show();
    if (S.tab !== 'timer') setTab('timer');
    if (timerUI) timerUI.update(true);
    updatePill();
  }
  function buildTimer() {
    var el = E('div', { className: 'pane' }), NSV = 'http://www.w3.org/2000/svg', C = 2 * Math.PI * 88;
    function sv(tag, at) { var n = D.createElementNS(NSV, tag); for (var k in at) n.setAttribute(k, at[k]); return n; }
    var svg = sv('svg', { viewBox: '0 0 200 200' }), defs = sv('defs', {});
    [['gqtf', '#ffc93c', '#ffa53c', '#ff5a36'], ['gqtb', '#1fc7b2', '#15a08f', '#57b7ff']].forEach(function (gd) {
      var lg = sv('linearGradient', { id: gd[0], x1: '0', y1: '0', x2: '1', y2: '1' });
      [0, 0.5, 1].forEach(function (o, i) { lg.appendChild(sv('stop', { offset: String(o), 'stop-color': gd[i + 1] })); });
      defs.appendChild(lg);
    });
    var trk = sv('circle', { cx: 100, cy: 100, r: 88, fill: 'none', 'stroke-width': 9, class: 'trk' });
    var arc = sv('circle', { cx: 100, cy: 100, r: 88, fill: 'none', 'stroke-width': 9, 'stroke-linecap': 'round', class: 'arc', 'stroke-dasharray': C.toFixed(2) });
    svg.appendChild(defs); svg.appendChild(trk); svg.appendChild(arc);
    var tv = E('div', { className: 'tv' }), tmL = E('div', { className: 'tm' });
    var ring = E('div', { className: 'ring' }, [svg, E('div', { className: 'tt' }, [tmL, tv])]);
    var pre = {}, presets = E('div', { className: 'presets' });
    ['focus', 'short', 'long'].forEach(function (m) { var b = tchip(null, TMN[m]); pre[m] = b; on(b, 'click', function () { tmSet(m); }); presets.appendChild(b); });
    var mins = E('input', { className: 'cmin', type: 'number', min: 1, max: 180 });
    tip(mins, 'Minutes for this timer.', 'Minutes');
    on(mins, 'change', function () { var v = Math.round(+mins.value); if (!(v >= 1 && v <= 180)) { mins.value = TM.mins[TM.mode]; return; } TM.mins[TM.mode] = v; save('tm_mins', TM.mins); tmSet(TM.mode); });
    presets.appendChild(E('label', { className: 'mins' }, [mins, 'min']));
    var go = E('button', { className: 'btn grad', type: 'button' }, [icon('play', 15), E('span', null, ['Start'])]);
    var rs = E('button', { className: 'btn ghost', type: 'button' }, [icon('redo', 15), E('span', null, ['Reset'])]);
    var skip = tchip(null, 'Skip', 'Skip to the next session.');
    on(go, 'click', function () { if (TM.run) tmPause(); else tmStart(); });
    on(rs, 'click', function () { tmSet(TM.mode); });
    on(skip, 'click', function () { tmPause(); var next = TM.mode === 'focus' ? 'short' : 'focus'; tmSet(next); });
    var dots = E('div', { className: 'sess' });
    el.appendChild(E('div', { className: 'tmr' }, [ring, presets, E('div', { className: 'tbtns' }, [rs, go, skip]), dots]));
    var lastMode = '';
    timerUI = {
      el: el,
      show: function () { this.update(); },
      update: function (done) {
        var f = TM.total ? TM.left / TM.total : 0;
        arc.setAttribute('stroke-dashoffset', (C * (1 - f)).toFixed(2));
        arc.setAttribute('stroke', 'url(#' + (TM.mode === 'focus' ? 'gqtf' : 'gqtb') + ')');
        tv.textContent = mmss(TM.left); tmL.textContent = TMN[TM.mode];
        go.replaceChild(icon(TM.run ? 'pause' : 'play', 15), go.firstChild);
        go.lastChild.textContent = TM.run ? 'Pause' : TM.left < TM.total ? 'Resume' : 'Start';
        Object.keys(pre).forEach(function (m) { pre[m].classList.toggle('on', m === TM.mode); });
        if (D.activeElement !== mins && root.activeElement !== mins) mins.value = TM.mins[TM.mode];
        if (lastMode !== TM.mode || done) { lastMode = TM.mode; if (done) bump(ring, 'ding'); }
        var today = new Date().toDateString(), n = TM.day.d === today ? TM.day.n : 0;
        dots.textContent = '';
        for (var i = 0; i < 4; i++) dots.appendChild(E('i', { className: i < (n % 4 || (n && n % 4 === 0 ? 4 : 0)) ? 'on' : '' }));
        dots.appendChild(E('span', null, [n + ' focus session' + (n === 1 ? '' : 's') + ' today']));
      }
    };
    return timerUI;
  }

  // ---- notes ----
  function buildNotes() {
    var el = E('div', { className: 'pane' });
    var ta = E('textarea', { className: 'notes', placeholder: 'Notes, formulas, vocab…', spellcheck: true });
    ta.value = load('notes', '') || '';
    var st = E('span', { className: 'nst' }), svT = 0;
    function stat(saved) { var w = (ta.value.trim().match(/\S+/g) || []).length; st.textContent = w + ' word' + (w === 1 ? '' : 's') + (saved ? ' · Saved' : ''); }
    on(ta, 'input', function () { stat(false); clearTimeout(svT); svT = setTimeout(function () { save('notes', ta.value); stat(true); }, 400); });
    function need() { if (ta.value.trim()) return true; bump(ta, 'shake'); ta.focus(); return false; }
    var quiz = tchip('spark', 'Quiz me', 'Sigmund asks you questions on your notes, one at a time.');
    var cards = tchip('cards', 'Flashcards', 'Turn your notes into flashcards.');
    var sum = tchip('list', 'Summarize', 'Boil your notes down to the key points.');
    var cp = ibtn('copy', 'Copy', 'sm'), clr = tchip('trash', 'Clear', 'Erase these notes.');
    tip(cp, 'Copy your notes.');
    on(quiz, 'click', function () { if (need()) askChat('Quiz me on my notes below. Ask one question at a time and wait for my answer, then tell me if I was right and explain briefly before the next question.\n\n' + ta.value); });
    on(cards, 'click', function () { if (need()) askChat('Make flashcards from my notes below, as a table with a Front column (term or question) and a Back column (definition or answer).\n\n' + ta.value); });
    on(sum, 'click', function () { if (need()) askChat('Summarize my notes below into the key points I need to remember.\n\n' + ta.value); });
    on(cp, 'click', function () { copy(ta.value, cp); });
    armed(clr, 'Clear', function () { ta.value = ''; save('notes', ''); stat(true); ta.focus(); });
    el.appendChild(ta);
    el.appendChild(E('div', { className: 'nbar' }, [st, cp, clr]));
    el.appendChild(E('div', { className: 'nbar' }, [quiz, cards, sum]));
    stat(true);
    return { el: el, show: function () { if (W.matchMedia && W.matchMedia('(pointer:fine)').matches) setTimeout(function () { ta.focus({ preventScroll: true }); }, 30); } };
  }

  // ---- games ----
  function scoreBox(label) {
    var b = E('b', null, ['0']), el = E('div', { className: 'score' }, [E('small', null, [label]), b]);
    el.set = function (v) { if (b.textContent !== String(v)) b.textContent = v; };
    return el;
  }
  function gameShell(title, extra, sub) {
    var back = ibtn('back', 'Back to games', 'sm');
    var head = E('div', { className: 'ghead' }, [back, E('span', { className: 'gt2' }, [title]), E('span', { className: 'sp' })].concat(extra || []));
    var stage = E('div', { className: 'gstage', tabIndex: 0 });
    var over = E('div', { className: 'gover', hidden: true });
    stage.appendChild(over);
    var me = { back: back, head: head, stage: stage, over: over, el: E('div', { className: 'game' }, [head, sub || null, stage]) };
    me.showOver = function (t, s, btns, big) {
      over.textContent = '';
      if (big) { var pb = E('button', { className: 'bigplay grad', type: 'button' }, [icon('play', 26)]); tip(pb, 'Play', 'Play'); on(pb, 'click', big); over.appendChild(pb); }
      if (t) over.appendChild(E('b', null, [t]));
      if (s) over.appendChild(E('span', { className: 'gs' }, [s]));
      if (btns && btns.length) {
        var row = E('div', { className: 'gob' });
        btns.forEach(function (b, i) { var bt = E('button', { className: 'btn ' + (i ? 'ghost' : 'grad'), type: 'button', textContent: b[0] }); on(bt, 'click', b[1]); row.appendChild(bt); });
        over.appendChild(row);
        setTimeout(function () { try { row.firstChild.focus({ preventScroll: true }); } catch (e) {} }, 50);
      }
      over.hidden = false;
    };
    me.hideOver = function () { over.hidden = true; };
    return me;
  }
  function onSwipe(el, cb) {
    var s = null;
    on(el, 'pointerdown', function (e) { s = { x: e.clientX, y: e.clientY }; });
    on(el, 'pointerup', function (e) {
      if (!s) return; var dx = e.clientX - s.x, dy = e.clientY - s.y; s = null;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
      cb(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
    });
    on(el, 'pointercancel', function () { s = null; });
  }
  var DIRKEY = { ArrowUp: 0, KeyW: 0, ArrowRight: 1, KeyD: 1, ArrowDown: 2, KeyS: 2, ArrowLeft: 3, KeyA: 3 };

  function Game2048() {
    var sc = scoreBox('Score'), bs = scoreBox('Best'), nw = ibtn('redo', 'New game', 'sm');
    tip(nw, 'Start a new game.');
    var G = gameShell('2048', [sc, bs, nw]);
    var board = E('div', { className: 'b2' }), cells = [], grid = [], score = 0, best = load('best_2048', 0) || 0, won = false, cont = false, pend = null, cell = 0, gap = 0;
    G.stage.appendChild(board);
    for (var i = 0; i < 16; i++) { var c = E('div', { className: 'cell' }); board.appendChild(c); cells.push(c); }
    function pos(x, y) { return 'translate(' + (gap + x * (cell + gap)) + 'px,' + (gap + y * (cell + gap)) + 'px)'; }
    function paint(t, cls) {
      t.el.className = 't2 v' + (t.v > 2048 ? 'big' : t.v);
      if (cls) { void t.el.offsetWidth; t.el.classList.add(cls); }
      t.el.style.width = t.el.style.height = cell + 'px'; t.el.style.transform = pos(t.x, t.y);
      var s = t.el.firstChild; s.textContent = t.v;
      s.style.fontSize = Math.round(cell * (t.v < 100 ? 0.46 : t.v < 1000 ? 0.38 : t.v < 10000 ? 0.3 : 0.24)) + 'px';
    }
    function layout() {
      var w = G.stage.clientWidth - 8, h = G.stage.clientHeight - 8; if (w <= 0 || h <= 0) return;
      var size = Math.max(160, Math.min(w, h, 460)); gap = Math.round(size * 0.028); cell = (size - gap * 5) / 4;
      board.style.width = board.style.height = size + 'px';
      cells.forEach(function (c, i) { c.style.width = c.style.height = cell + 'px'; c.style.transform = pos(i % 4, Math.floor(i / 4)); });
      board.classList.add('nt');
      for (var y = 0; y < 4; y++) for (var x = 0; x < 4; x++) if (grid[y][x]) paint(grid[y][x]);
      void board.offsetWidth; board.classList.remove('nt');
    }
    function mk(v, x, y, cls) { var t = { v: v, x: x, y: y, el: E('div', null, [E('span')]) }; board.appendChild(t.el); grid[y][x] = t; paint(t, cls); return t; }
    function empties() { var e = []; for (var y = 0; y < 4; y++) for (var x = 0; x < 4; x++) if (!grid[y][x]) e.push([x, y]); return e; }
    function spawn() { var e = empties(); if (!e.length) return; var p = e[Math.floor(Math.random() * e.length)]; mk(Math.random() < 0.9 ? 2 : 4, p[0], p[1], 'new'); }
    function store() { var g = []; for (var y = 0; y < 4; y++) for (var x = 0; x < 4; x++) g.push(grid[y][x] ? grid[y][x].v : 0); save('g2048', { g: g, s: score, w: won, c: cont }); }
    function upd() { sc.set(score); if (score > best) { best = score; save('best_2048', best); } bs.set(best); }
    function canMove() {
      for (var y = 0; y < 4; y++) for (var x = 0; x < 4; x++) {
        var t = grid[y][x]; if (!t) return true;
        if (x < 3 && grid[y][x + 1] && grid[y][x + 1].v === t.v) return true;
        if (y < 3 && grid[y + 1][x] && grid[y + 1][x].v === t.v) return true;
      }
      return false;
    }
    function reset(st) {
      if (pend) { clearTimeout(pend.t); pend = null; }
      Array.prototype.slice.call(board.querySelectorAll('.t2')).forEach(function (n) { n.remove(); });
      grid = [[null, null, null, null], [null, null, null, null], [null, null, null, null], [null, null, null, null]];
      score = 0; won = cont = false; G.hideOver();
      if (st && st.g && st.g.length === 16 && st.g.some(Boolean)) { st.g.forEach(function (v, i) { if (v) mk(v, i % 4, Math.floor(i / 4)); }); score = st.s || 0; won = !!st.w; cont = !!st.c; }
      else { spawn(); spawn(); }
      upd(); store();
      if (!canMove()) G.showOver('Game over', 'Score ' + score, [['Try again', function () { reset(); focus(); }]]);
    }
    function finish() {
      if (!pend) return; var p = pend; pend = null; clearTimeout(p.t);
      p.m.forEach(function (m) { m[0].el.remove(); paint(m[1], 'mg'); });
      spawn(); store();
      var hi = 0; for (var y = 0; y < 4; y++) for (var x = 0; x < 4; x++) if (grid[y][x]) hi = Math.max(hi, grid[y][x].v);
      if (hi >= 2048 && !won) { won = true; store(); G.showOver('You made 2048!', 'Score ' + score, [['Keep going', function () { cont = true; store(); G.hideOver(); focus(); }], ['New game', function () { reset(); focus(); }]]); return; }
      if (!canMove()) G.showOver('Game over', 'Score ' + score, [['Try again', function () { reset(); focus(); }]]);
    }
    function move(dir) {
      if (!G.over.hidden) return;
      finish();
      var v = [[0, -1], [1, 0], [0, 1], [-1, 0]][dir], xs = [0, 1, 2, 3], ys = [0, 1, 2, 3], moved = false, merges = [], merged = {};
      if (v[0] === 1) xs.reverse(); if (v[1] === 1) ys.reverse();
      ys.forEach(function (y) {
        xs.forEach(function (x) {
          var t = grid[y][x]; if (!t) return;
          var cx = x, cy = y;
          for (;;) {
            var nx = cx + v[0], ny = cy + v[1];
            if (nx < 0 || ny < 0 || nx > 3 || ny > 3) break;
            var o = grid[ny][nx];
            if (!o) { cx = nx; cy = ny; continue; }
            if (o.v === t.v && !merged[ny * 4 + nx]) {
              merged[ny * 4 + nx] = 1; grid[y][x] = null; t.x = nx; t.y = ny; t.el.style.transform = pos(nx, ny); t.el.style.zIndex = 0;
              o.v *= 2; score += o.v; merges.push([t, o]); moved = true; return;
            }
            break;
          }
          if (cx !== x || cy !== y) { grid[y][x] = null; grid[cy][cx] = t; t.x = cx; t.y = cy; t.el.style.transform = pos(cx, cy); moved = true; }
        });
      });
      if (!moved) return;
      upd();
      pend = { m: merges, t: setTimeout(finish, 115) };
    }
    function focus() { try { G.stage.focus({ preventScroll: true }); } catch (e) {} }
    on(G.stage, 'keydown', function (e) { var d = DIRKEY[e.code]; if (d == null || e.ctrlKey || e.metaKey || e.altKey) return; e.preventDefault(); move(d); });
    onSwipe(board, move);
    on(nw, 'click', function () { reset(); focus(); });
    var ro = W.ResizeObserver ? new ResizeObserver(layout) : null;
    if (ro) ro.observe(G.stage);
    reset(load('g2048', null));
    return { el: G.el, back: G.back, show: function () { layout(); focus(); }, hide: function () { finish(); } };
  }

  function GameSnake() {
    var sc = scoreBox('Score'), bs = scoreBox('Best'), best = load('best_snake', 0) || 0;
    var G = gameShell('Snake', [sc, bs]);
    var cv = E('canvas', { className: 'cvs' }); G.stage.appendChild(cv);
    var N = 17, snake, prev, dir, q, food, score = 0, state = 'ready', step = 135, acc = 0, last = 0, raf = 0, sz = 0, deadAt = 0, eatAt = -1e9;
    function init() { var m = Math.floor(N / 2); snake = [[m - 2, m], [m - 3, m], [m - 4, m]]; prev = snake.map(function (p) { return p.slice(); }); dir = [1, 0]; q = []; score = 0; step = 135; acc = 0; place(); upd(); }
    function place() {
      var free = [];
      for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) if (!snake.some(function (p) { return p[0] === x && p[1] === y; })) free.push([x, y]);
      food = free.length ? free[Math.floor(Math.random() * free.length)] : null;
    }
    function upd() { sc.set(score); if (score > best) { best = score; save('best_snake', best); } bs.set(best); }
    function tick() {
      if (q.length) dir = q.shift();
      var h = snake[0], nh = [h[0] + dir[0], h[1] + dir[1]], eat = food && nh[0] === food[0] && nh[1] === food[1];
      var body = eat ? snake : snake.slice(0, -1);
      if (nh[0] < 0 || nh[1] < 0 || nh[0] >= N || nh[1] >= N || body.some(function (p) { return p[0] === nh[0] && p[1] === nh[1]; })) { die(); return; }
      prev = snake.map(function (p) { return p.slice(); });
      snake.unshift(nh);
      if (eat) { prev.push(prev[prev.length - 1].slice()); score++; step = Math.max(68, step - 3); eatAt = performance.now(); place(); upd(); }
      else snake.pop();
    }
    function die() {
      state = 'over'; deadAt = performance.now(); prev = snake.map(function (p) { return p.slice(); });
      setTimeout(function () { if (state === 'over') G.showOver('Game over', 'Score ' + score + (score && score >= best ? ' · New best' : ''), [['Play again', start]]); }, 650);
    }
    function start() { init(); state = 'run'; acc = 0; G.hideOver(); focus(); }
    function pause() { if (state !== 'run') return; state = 'pause'; G.showOver('Paused', '', null, resume); }
    function resume() { state = 'run'; acc = 0; G.hideOver(); focus(); }
    function turn(d) {
      var v = [[0, -1], [1, 0], [0, 1], [-1, 0]][d], ref = q.length ? q[q.length - 1] : dir;
      if (state === 'ready' || state === 'over') { if (state === 'over' && G.over.hidden) return; start(); if (v[0] === -dir[0] && v[1] === -dir[1]) return; }
      else if (state === 'pause') resume();
      if ((v[0] === ref[0] && v[1] === ref[1]) || (v[0] === -ref[0] && v[1] === -ref[1])) return;
      if (q.length < 3) q.push(v);
    }
    function layout() {
      var w = G.stage.clientWidth - 8, h = G.stage.clientHeight - 8; if (w <= 0 || h <= 0) return;
      sz = Math.max(150, Math.min(w, h, 460)); cv.style.width = cv.style.height = sz + 'px';
      var dpr = Math.min(W.devicePixelRatio || 1, 3); cv.width = cv.height = Math.round(sz * dpr);
    }
    function mix(a, b, t) { return 'rgb(' + [0, 1, 2].map(function (i) { return Math.round(a[i] + (b[i] - a[i]) * t); }).join(',') + ')'; }
    function draw(k, now) {
      if (!sz) return;
      var g = cv.getContext('2d'), dpr = cv.width / sz, c = sz / N, dk = S.theme !== 'light';
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, sz, sz);
      g.fillStyle = dk ? 'rgba(255,255,255,.028)' : 'rgba(20,20,60,.04)';
      for (var y = 0; y < N; y++) for (var x = (y % 2); x < N; x += 2) g.fillRect(x * c, y * c, c, c);
      if (food) {
        var pr = c * (0.3 + 0.04 * Math.sin(now / 160)), fx = (food[0] + 0.5) * c, fy = (food[1] + 0.5) * c;
        g.save(); g.shadowColor = '#ffb547'; g.shadowBlur = 16; g.fillStyle = '#ffb547'; g.beginPath(); g.arc(fx, fy, pr, 0, 7); g.fill(); g.restore();
        g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.arc(fx - pr * 0.3, fy - pr * 0.3, pr * 0.28, 0, 7); g.fill();
      }
      var pts = snake.map(function (p, i) { var o = prev[i] || p; return [(o[0] + (p[0] - o[0]) * k + 0.5) * c, (o[1] + (p[1] - o[1]) * k + 0.5) * c]; });
      var A = [255, 201, 60], B = [255, 90, 54], n = pts.length, grow = Math.max(0, 1 - (now - eatAt) / 260);
      g.lineCap = 'round'; g.lineJoin = 'round';
      for (var i = n - 1; i > 0; i--) {
        g.strokeStyle = mix(A, B, i / Math.max(1, n - 1)); g.lineWidth = c * (0.72 - 0.18 * i / Math.max(1, n - 1));
        g.beginPath(); g.moveTo(pts[i][0], pts[i][1]); g.lineTo(pts[i - 1][0], pts[i - 1][1]); g.stroke();
      }
      var hx = pts[0][0], hy = pts[0][1], hr = c * (0.42 + 0.08 * grow), dead = state === 'over';
      g.fillStyle = dead && Math.floor((now - deadAt) / 120) % 2 === 0 ? '#ff5a36' : '#ffc93c';
      g.beginPath(); g.arc(hx, hy, hr, 0, 7); g.fill();
      var px = -dir[1], py = dir[0];
      [-1, 1].forEach(function (s) {
        var ex = hx + dir[0] * c * 0.14 + px * s * c * 0.18, ey = hy + dir[1] * c * 0.14 + py * s * c * 0.18;
        g.fillStyle = '#fff'; g.beginPath(); g.arc(ex, ey, c * 0.11, 0, 7); g.fill();
        g.fillStyle = '#15141f'; g.beginPath(); g.arc(ex + dir[0] * c * 0.04, ey + dir[1] * c * 0.04, c * 0.055, 0, 7); g.fill();
      });
    }
    function frame(now) {
      raf = requestAnimationFrame(frame);
      var dt = Math.min(100, now - (last || now)); last = now;
      if (state === 'run') { acc += dt; while (acc >= step && state === 'run') { acc -= step; tick(); } }
      draw(state === 'run' ? Math.min(1, acc / step) : 1, now);
    }
    function focus() { try { G.stage.focus({ preventScroll: true }); } catch (e) {} }
    on(G.stage, 'keydown', function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      var d = DIRKEY[e.code];
      if (d != null) { e.preventDefault(); turn(d); return; }
      if (e.code === 'Space' || e.code === 'KeyP') { e.preventDefault(); if (state === 'run') pause(); else if (state === 'pause') resume(); else if (state === 'ready') start(); }
    });
    onSwipe(cv, turn);
    on(G.stage, 'blur', function () { setTimeout(function () { if (!G.stage.matches(':focus-within')) pause(); }, 0); });
    var ro = W.ResizeObserver ? new ResizeObserver(layout) : null;
    if (ro) ro.observe(G.stage);
    init(); G.showOver('', '', null, start); upd();
    return {
      el: G.el, back: G.back,
      show: function () { layout(); if (!raf) { last = 0; raf = requestAnimationFrame(frame); } focus(); },
      hide: function () { pause(); if (raf) { cancelAnimationFrame(raf); raf = 0; } }
    };
  }

  function GameMines() {
    var LV = { easy: [9, 9, 10], medium: [16, 16, 40] }, lv = LV[load('ms_lv', 'easy')] ? load('ms_lv', 'easy') : 'easy';
    var left = scoreBox('Mines'), tm = scoreBox('Time'), nw = ibtn('redo', 'New game', 'sm');
    tip(nw, 'Start a new game.');
    var bE = tchip(null, 'Easy', '9 × 9, 10 mines'), bM = tchip(null, 'Medium', '16 × 16, 40 mines'), fl = tchip('flag', 'Flag', 'Flag mode: taps place flags instead of digging.');
    var sub = E('div', { className: 'gsub' }, [bE, bM, E('span', { className: 'sp' }), fl]);
    var G = gameShell('Minesweeper', [left, tm, nw], sub);
    var grid = E('div', { className: 'ms' }); G.stage.appendChild(grid);
    var R, C, M, cells, started, done, open, flags, t0 = 0, tT = 0, flagMode = false, lp = 0, lpFired = false;
    function nb(i) { var r = Math.floor(i / C), c = i % C, o = []; for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) { if (!dr && !dc) continue; var rr = r + dr, cc = c + dc; if (rr >= 0 && cc >= 0 && rr < R && cc < C) o.push(rr * C + cc); } return o; }
    function newGame() {
      var L = LV[lv]; R = L[0]; C = L[1]; M = L[2];
      grid.textContent = ''; cells = []; started = done = false; open = flags = 0; clearInterval(tT); tm.set(0); left.set(M); G.hideOver();
      for (var i = 0; i < R * C; i++) { var el = E('div', { className: 'mc' }); el.setAttribute('data-i', i); grid.appendChild(el); cells.push({ m: false, n: 0, o: false, f: false, el: el }); }
      bE.classList.toggle('on', lv === 'easy'); bM.classList.toggle('on', lv === 'medium');
      layout();
    }
    function layout() {
      if (!C) return;
      var w = G.stage.clientWidth - 16, h = G.stage.clientHeight - 16; if (w <= 0 || h <= 0) return;
      var gp = C > 12 ? 2 : 3, s = Math.floor(Math.min((w - 12 - (C - 1) * gp) / C, (h - 12 - (R - 1) * gp) / R));
      s = Math.max(15, Math.min(s, 40));
      grid.style.gap = gp + 'px'; grid.style.gridTemplateColumns = 'repeat(' + C + ',' + s + 'px)'; grid.style.gridAutoRows = s + 'px';
      grid.style.fontSize = Math.round(s * 0.55) + 'px';
    }
    function plant(safe) {
      var ban = nb(safe).concat([safe]), pool = [];
      for (var i = 0; i < R * C; i++) if (ban.indexOf(i) < 0) pool.push(i);
      for (var k = 0; k < M && pool.length; k++) { var j = Math.floor(Math.random() * pool.length); cells[pool[j]].m = true; pool.splice(j, 1); }
      cells.forEach(function (c, i) { c.n = nb(i).filter(function (j) { return cells[j].m; }).length; });
    }
    function paint(c) {
      c.el.className = 'mc' + (c.o ? ' o' : '') + (c.f ? ' f' : '') + (c.o && c.n && !c.m ? ' n' + c.n : '');
      c.el.textContent = '';
      if (c.f) c.el.appendChild(icon('flag'));
      else if (c.o && c.m) c.el.appendChild(icon('mine'));
      else if (c.o && c.n) c.el.textContent = c.n;
    }
    function reveal(i) {
      var c = cells[i]; if (done || c.o || c.f) return;
      if (!started) { started = true; plant(i); t0 = Date.now(); tT = setInterval(function () { tm.set(Math.floor((Date.now() - t0) / 1000)); }, 250); }
      if (c.m) { lose(i); return; }
      var st = [i];
      while (st.length) {
        var j = st.pop(), d = cells[j]; if (d.o || d.f) continue;
        d.o = true; open++; paint(d);
        if (d.n === 0) nb(j).forEach(function (k) { if (!cells[k].o && !cells[k].m) st.push(k); });
      }
      if (open === R * C - M) win();
    }
    function chord(i) {
      var c = cells[i]; if (!c.o || !c.n) return;
      var ns = nb(i);
      if (ns.filter(function (k) { return cells[k].f; }).length === c.n) ns.forEach(function (k) { reveal(k); });
    }
    function flag(i) { var c = cells[i]; if (done || c.o) return; c.f = !c.f; flags += c.f ? 1 : -1; left.set(M - flags); paint(c); }
    function lose(i) {
      done = true; clearInterval(tT);
      cells.forEach(function (c, j) {
        if (c.m && !c.f) { c.o = true; paint(c); if (j === i) c.el.classList.add('boom'); }
        else if (!c.m && c.f) c.el.classList.add('wf');
      });
      setTimeout(function () { G.showOver('Game over', '', [['Try again', newGame]]); }, 900);
    }
    function win() {
      done = true; clearInterval(tT);
      var secs = Math.max(1, Math.round((Date.now() - t0) / 1000)), key = 'best_ms_' + lv, b = load(key, 0) || 0, nb2 = !b || secs < b;
      if (nb2) save(key, secs);
      tm.set(secs);
      cells.forEach(function (c) { if (c.m && !c.f) { c.f = true; paint(c); } });
      left.set(0);
      setTimeout(function () { G.showOver('Cleared!', secs + ' s' + (nb2 ? ' · New best' : ' · Best ' + b + ' s'), [['Play again', newGame]]); }, 400);
    }
    function idx(e) { var t = e.target.closest && e.target.closest('.mc'); return t ? +t.getAttribute('data-i') : -1; }
    on(grid, 'click', function (e) {
      if (lpFired) { lpFired = false; return; }
      var i = idx(e); if (i < 0) return;
      var c = cells[i];
      if (c.o) chord(i); else if (flagMode) flag(i); else reveal(i);
    });
    on(grid, 'contextmenu', function (e) { e.preventDefault(); var i = idx(e); if (i < 0) return; if (cells[i].o) chord(i); else flag(i); });
    on(grid, 'pointerdown', function (e) {
      if (e.pointerType === 'mouse') return;
      var i = idx(e); if (i < 0) return;
      lpFired = false; clearTimeout(lp);
      lp = setTimeout(function () { lpFired = true; flag(i); if (navigator.vibrate) navigator.vibrate(15); }, 380);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (t) { on(grid, t, function () { clearTimeout(lp); }); });
    on(bE, 'click', function () { lv = 'easy'; save('ms_lv', lv); newGame(); });
    on(bM, 'click', function () { lv = 'medium'; save('ms_lv', lv); newGame(); });
    on(fl, 'click', function () { flagMode = !flagMode; fl.classList.toggle('on', flagMode); });
    on(nw, 'click', newGame);
    var ro = W.ResizeObserver ? new ResizeObserver(layout) : null;
    if (ro) ro.observe(G.stage);
    newGame();
    return { el: G.el, back: G.back, show: layout, hide: function () {} };
  }

  function GameSprint() {
    var sc = scoreBox('Score'), bs = scoreBox('Best'), best = load('best_sprint', 0) || 0;
    var G = gameShell('Math Sprint', [sc, bs]);
    var barI = E('i'), bar = E('div', { className: 'spbar' }, [barI]), qEl = E('div', { className: 'spq' }, [' ']);
    var inp = E('input', { className: 'spi', type: 'text', autocomplete: 'off', spellcheck: false });
    inp.setAttribute('inputmode', 'numeric'); inp.setAttribute('aria-label', 'Answer');
    var skip = tchip(null, 'Skip', 'Skip this one.');
    G.stage.appendChild(E('div', { className: 'sprint' }, [bar, qEl, inp, skip]));
    var DUR = 60, end = 0, raf = 0, score = 0, cur = null, state = 'ready';
    function r(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }
    function gen() {
      var lv = Math.min(4, Math.floor(score / 5)), ops = ['+', '−'].concat(lv >= 1 ? ['×'] : [], lv >= 2 ? ['÷'] : []);
      var op = ops[r(0, ops.length - 1)], hi = [12, 25, 50, 99, 199][lv], a, b, ans;
      if (op === '+') { a = r(2, hi); b = r(2, hi); ans = a + b; }
      else if (op === '−') { a = r(4, hi); b = r(2, a); ans = a - b; }
      else if (op === '×') { var m = [9, 9, 12, 12, 15][lv]; a = r(2, m); b = r(2, m); ans = a * b; }
      else { b = r(2, [9, 9, 9, 12, 12][lv]); ans = r(2, 12); a = b * ans; }
      if (cur && cur.t === a + ' ' + op + ' ' + b) return gen();
      cur = { t: a + ' ' + op + ' ' + b, a: ans };
      qEl.textContent = cur.t; qEl.classList.remove('ok'); bump(qEl, 'in');
      inp.value = '';
    }
    function loop() {
      raf = requestAnimationFrame(loop);
      var f = Math.max(0, (end - Date.now()) / (DUR * 1000));
      barI.style.transform = 'scaleX(' + f + ')';
      bar.classList.toggle('low', f < 0.17);
      if (f <= 0) over();
    }
    function start() { score = 0; sc.set(0); state = 'run'; end = Date.now() + DUR * 1000; cur = null; gen(); G.hideOver(); if (!raf) raf = requestAnimationFrame(loop); setTimeout(function () { inp.focus(); }, 30); }
    function over() {
      cancelAnimationFrame(raf); raf = 0; state = 'over'; inp.blur();
      var nb = score > best; if (nb) { best = score; save('best_sprint', best); bs.set(best); }
      G.showOver('Time!', score + ' correct' + (nb && score ? ' · New best' : ''), [['Play again', start]]);
    }
    on(inp, 'input', function () {
      var v = inp.value.replace(/[^\d\-]/g, ''); if (v !== inp.value) inp.value = v;
      if (state === 'run' && v !== '' && v !== '-' && +v === cur.a) { score++; sc.set(score); qEl.classList.add('ok'); setTimeout(gen, 140); }
    });
    on(inp, 'keydown', function (e) { if (e.key === 'Enter' && state === 'run' && inp.value !== '' && +inp.value !== cur.a) { bump(inp, 'shake'); inp.select(); } });
    on(skip, 'click', function () { if (state === 'run') { gen(); inp.focus(); } });
    G.showOver('', '', null, start); bs.set(best);
    return {
      el: G.el, back: G.back,
      show: function () {},
      hide: function () { if (state === 'run') { cancelAnimationFrame(raf); raf = 0; state = 'ready'; G.showOver('', '', null, start); } }
    };
  }

  // ---- Sigmund:re library: the games in github.com/totally-a-real-scripter/games ----
  // The catalog, thumbnails and game pages load from the public repo. Each game runs right here, in a sandboxed
  // frame built from its page (no outside site needed); its own files come from the CDNs the page points to.
  var LIB_RAW = 'https://raw.githubusercontent.com/totally-a-real-scripter/games/main/';
  var LIB = { list: null, loading: null };
  var LIB_CATS = ['Puzzle', 'Platformer', 'Racing', 'Sports', 'Shooter', 'Fighting', 'Adventure & RPG', 'Strategy & Defense', 'Horror', 'Arcade', 'Simulation', 'Idle & Clicker', '.io & Multiplayer', 'Casual'];
  Object.assign(ICONS, {
    search: ['C11 11 7', 'M21 21l-4.3-4.3'],
    star: ['M12 2.5l2.94 5.96 6.56.95-4.75 4.63 1.12 6.54L12 17.5l-5.87 3.08 1.12-6.54L2.5 9.41l6.56-.95z'],
    starf: ['F12 2.5l2.94 5.96 6.56.95-4.75 4.63 1.12 6.54L12 17.5l-5.87 3.08 1.12-6.54L2.5 9.41l6.56-.95z'],
    shuffle: ['M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22', 'M18 2l4 4-4 4', 'M2 6h1.9c1.5 0 2.9.9 3.6 2.2', 'M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8', 'M18 14l4 4-4 4'],
    expand: ['M15 3h6v6', 'M9 21H3v-6', 'M21 3l-7 7', 'M3 21l7-7'],
    shrink: ['M4 14h6v6', 'M20 10h-6V4', 'M14 10l7-7', 'M3 21l7-7'],
    ext: ['M15 3h6v6', 'M10 14 21 3', 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6'],
    lib: ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h6v6h-6z']
  });
  function rawURL(path) { return LIB_RAW + String(path).split('/').map(encodeURIComponent).join('/'); }
  function loadLib() {
    if (LIB.list) return Promise.resolve(LIB.list);
    if (!LIB.loading) {
      LIB.loading = nativeFetch(LIB_RAW + 'games.json', { cache: 'no-cache' })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (list) {
          LIB.list = (Array.isArray(list) ? list : []).filter(function (g) { return g && g.t && /^UGS-Files\//.test(g.p || ''); });
          LIB.list.forEach(function (g) { g.q = (g.t + ' ' + (g.pl || '') + ' ' + (g.g || []).join(' ')).toLowerCase(); });
          return LIB.list;
        }, function (e) { throw e; })
        .catch(function (e) { LIB.loading = null; throw e; });
    }
    return LIB.loading;
  }
  var player = null, gameTT;
  function gamePolicy() {                   // sites that enforce Trusted Types need a policy to set srcdoc
    if (gameTT !== undefined) return gameTT;
    gameTT = null;
    if (W.trustedTypes && W.trustedTypes.createPolicy) ['gq-games', 'gq-games2', 'default'].some(function (n) { try { gameTT = W.trustedTypes.createPolicy(n, { createHTML: function (s) { return s; } }); return true; } catch (e) { return false; } });
    return gameTT;
  }
  function savesKey(p) { return 'save:' + p; }
  function storeSave(p, data) {             // keep game saves for the 15 most recent games, up to 1 MB each
    if (typeof data !== 'string' || data.length > 1e6) return;
    save(savesKey(p), data);
    var idx = (load('save_idx', []) || []).filter(function (x) { return x !== p; }); idx.unshift(p);
    idx.slice(15).forEach(function (old) { try { if (LS) LS.removeItem('gq_' + savesKey(old)); } catch (e) {} });
    save('save_idx', idx.slice(0, 15));
  }
  // Runs first inside the game frame: the sandbox has no storage or cookies of its own, so give the game
  // in-memory ones and hand localStorage changes back to the panel to keep between visits.
  // In-memory IndexedDB (fake-indexeddb, Apache-2.0) and Cache API for the game sandbox, where the browser's own are blocked.
  var GAME_IDB = "(()=>{var S={AbortError:\"A request was aborted, for example through a call to IDBTransaction.abort.\",ConstraintError:\"A mutation operation in the transaction failed because a constraint was not satisfied. For example, an object such as an object store or index already exists and a request attempted to create a new one.\",DataCloneError:\"The data being stored could not be cloned by the internal structured cloning algorithm.\",DataError:\"Data provided to an operation does not meet requirements.\",InvalidAccessError:\"An invalid operation was performed on an object. For example transaction creation attempt was made, but an empty scope was provided.\",InvalidStateError:\"An operation was called on an object on which it is not allowed or at a time when it is not allowed. Also occurs if a request is made on a source object that has been deleted or removed. Use TransactionInactiveError or ReadOnlyError when possible, as they are more specific variations of InvalidStateError.\",NotFoundError:\"The operation failed because the requested database object could not be found. For example, an object store did not exist but was being opened.\",ReadOnlyError:'The mutating operation was attempted in a \"readonly\" transaction.',TransactionInactiveError:\"A request was placed against a transaction which is currently not active, or which is finished.\",SyntaxError:\"The keypath argument contains an invalid key path\",VersionError:\"An attempt was made to open a database using a lower version than the existing version.\"},ee=(n,e)=>{Object.defineProperty(n,\"code\",{value:e,writable:!1,enumerable:!0,configurable:!1})},V=class extends DOMException{constructor(e=S.AbortError){super(e,\"AbortError\")}},b=class extends DOMException{constructor(e=S.ConstraintError){super(e,\"ConstraintError\")}};var w=class extends DOMException{constructor(e=S.DataError){super(e,\"DataError\"),ee(this,0)}},j=class extends DOMException{constructor(e=S.InvalidAccessError){super(e,\"InvalidAccessError\")}},d=class extends DOMException{constructor(e=S.InvalidStateError){super(e,\"InvalidStateError\"),ee(this,11)}},x=class extends DOMException{constructor(e=S.NotFoundError){super(e,\"NotFoundError\")}},I=class extends DOMException{constructor(e=S.ReadOnlyError){super(e,\"ReadOnlyError\")}},P=class extends DOMException{constructor(e=S.VersionError){super(e,\"SyntaxError\"),ee(this,12)}},F=class extends DOMException{constructor(e=S.TransactionInactiveError){super(e,\"TransactionInactiveError\"),ee(this,0)}},J=class extends DOMException{constructor(e=S.VersionError){super(e,\"VersionError\")}};function te(n){return typeof SharedArrayBuffer<\"u\"&&n instanceof SharedArrayBuffer}var M=Symbol(\"INVALID_TYPE\"),R=Symbol(\"INVALID_VALUE\"),Ke=(n,e)=>{if(typeof n==\"number\")return isNaN(n)?R:n;if(Object.prototype.toString.call(n)===\"[object Date]\"){let t=n.valueOf();return isNaN(t)?R:new Date(t)}else{if(typeof n==\"string\")return n;if(n instanceof ArrayBuffer||te(n)||typeof ArrayBuffer<\"u\"&&ArrayBuffer.isView&&ArrayBuffer.isView(n)){if(\"detached\"in n?n.detached:n.byteLength===0)return R;let t,r=0,u=0;return n instanceof ArrayBuffer||te(n)?(t=n,u=n.byteLength):(t=n.buffer,r=n.byteOffset,u=n.byteLength),t.slice(r,r+u)}else if(Array.isArray(n)){if(e===void 0)e=new Set;else if(e.has(n))return R;e.add(n);let t=!1,r=Array.from({length:n.length},(u,s)=>{if(t)return;if(!Object.hasOwn(n,s)){t=!0;return}let i=n[s],o=Ke(i,e);if(o===R||o===M){t=!0;return}return o});return t?R:r}else return M}},re=Ke;var nt=(n,e)=>{let t=re(n,e);if(t===R||t===M)throw new w;return t},f=nt;var Ve=n=>{if(typeof n==\"number\")return\"Number\";if(Object.prototype.toString.call(n)===\"[object Date]\")return\"Date\";if(Array.isArray(n))return\"Array\";if(typeof n==\"string\")return\"String\";if(n instanceof ArrayBuffer)return\"Binary\";throw new w},h=(n,e)=>{let t=Ve(n),r=Ve(e);if(t!==r)return t===\"Array\"||t===\"Binary\"&&(r===\"String\"||r===\"Date\"||r===\"Number\")||t===\"String\"&&(r===\"Date\"||r===\"Number\")||t===\"Date\"&&r===\"Number\"?1:-1;if(t===\"Binary\"){let u=new Uint8Array(n),s=new Uint8Array(e),a=u.length,i=s.length,o=Math.min(a,i);for(let c=0;c<o;c++){if(u[c]>s[c])return 1;if(u[c]<s[c])return-1}return a>i?1:a<i?-1:0}if(t===\"Array\"){let u=Math.min(n.length,e.length);for(let s=0;s<u;s++){let a=h(n[s],e[s]);if(a!==0)return a}return n.length>e.length?1:n.length<e.length?-1:0}if(t===\"Date\"){if(n.getTime()===e.getTime())return 0}else if(n===e)return 0;return n>e?1:-1},st=(n,e)=>{if(e===void 0)throw new TypeError;return h(f(n),f(e))},ue=st;var de=class n{static only(e){if(arguments.length===0)throw new TypeError;return e=f(e),new n(e,e,!1,!1)}static lowerBound(e,t=!1){if(arguments.length===0)throw new TypeError;return e=f(e),new n(e,void 0,t,!0)}static upperBound(e,t=!1){if(arguments.length===0)throw new TypeError;return e=f(e),new n(void 0,e,!0,t)}static bound(e,t,r=!1,u=!1){if(arguments.length<2)throw new TypeError;e=f(e),t=f(t);let s=h(e,t);if(s===1||s===0&&(r||u))throw new w;return new n(e,t,r,u)}constructor(e,t,r,u){this.lower=e,this.upper=t,this.lowerOpen=r,this.upperOpen=u}includes(e){if(arguments.length===0)throw new TypeError;if(e=f(e),this.lower!==void 0){let t=h(this.lower,e);if(t===1||t===0&&this.lowerOpen)return!1}if(this.upper!==void 0){let t=h(this.upper,e);if(t===-1||t===0&&this.upperOpen)return!1}return!0}get[Symbol.toStringTag](){return\"IDBKeyRange\"}},l=de;var Pe=(n,e)=>{if(Array.isArray(n)){let u=[];for(let s of n){s!=null&&typeof s!=\"string\"&&s.toString&&(s=s.toString());let a=Pe(s,e).key;u.push(f(a))}return{type:\"found\",key:u}}if(n===\"\")return{type:\"found\",key:e};let t=n,r=e;for(;t!==null;){let u,s=t.indexOf(\".\");if(s>=0?(u=t.slice(0,s),t=t.slice(s+1)):(u=t,t=null),!(u===\"length\"&&(typeof r==\"string\"||Array.isArray(r))||(u===\"size\"||u===\"type\")&&typeof Blob<\"u\"&&r instanceof Blob||(u===\"name\"||u===\"lastModified\")&&typeof File<\"u\"&&r instanceof File)&&(typeof r!=\"object\"||r===null||!Object.hasOwn(r,u)))return{type:\"notFound\"};r=r[u]}return{type:\"found\",key:r}},q=Pe;function ne(n,e){if(e._state!==\"active\")throw new Error(\"Assert: transaction state is active\");e._state=\"inactive\";try{return structuredClone(n)}finally{e._state=\"active\"}}var H=n=>n.source instanceof B?n.source:n.source.objectStore,se=(n,e,t)=>{let r=n!==void 0?n.lower:void 0,u=n!==void 0?n.upper:void 0;for(let s of e)s!==void 0&&(r===void 0||h(r,s)===1)&&(r=s);for(let s of t)s!==void 0&&(u===void 0||h(u,s)===-1)&&(u=s);if(r!==void 0&&u!==void 0)return l.bound(r,u);if(r!==void 0)return l.lowerBound(r);if(u!==void 0)return l.upperBound(u)},le=class{_gotValue=!1;_position=void 0;_objectStorePosition=void 0;_keyOnly=!1;_key=void 0;_primaryKey=void 0;constructor(e,t,r=\"next\",u,s=!1){this._range=t,this._source=e,this._direction=r,this._request=u,this._keyOnly=s}get source(){return this._source}set source(e){}get request(){return this._request}set request(e){}get direction(){return this._direction}set direction(e){}get key(){return this._key}set key(e){}get primaryKey(){return this._primaryKey}set primaryKey(e){}_iterate(e,t){let r=this.source instanceof B,u=this.source instanceof B?this.source._rawObjectStore.records:this.source._rawIndex.records,s;if(this.direction===\"next\"){let i=se(this._range,[e,this._position],[]);for(let o of u.values(i)){let c=e!==void 0?h(o.key,e):void 0,A=this._position!==void 0?h(o.key,this._position):void 0;if(!(e!==void 0&&c===-1)){if(t!==void 0){if(c===-1)continue;let p=h(o.value,t);if(c===0&&p===-1)continue}if(!(this._position!==void 0&&r&&A!==1)&&!(this._position!==void 0&&!r&&(A===-1||A===0&&h(o.value,this._objectStorePosition)!==1))&&!(this._range!==void 0&&!this._range.includes(o.key))){s=o;break}}}}else if(this.direction===\"nextunique\"){let i=se(this._range,[e,this._position],[]);for(let o of u.values(i))if(!(e!==void 0&&h(o.key,e)===-1)&&!(this._position!==void 0&&h(o.key,this._position)!==1)&&!(this._range!==void 0&&!this._range.includes(o.key))){s=o;break}}else if(this.direction===\"prev\"){let i=se(this._range,[],[e,this._position]);for(let o of u.values(i,\"prev\")){let c=e!==void 0?h(o.key,e):void 0,A=this._position!==void 0?h(o.key,this._position):void 0;if(!(e!==void 0&&c===1)){if(t!==void 0){if(c===1)continue;let p=h(o.value,t);if(c===0&&p===1)continue}if(!(this._position!==void 0&&r&&A!==-1)&&!(this._position!==void 0&&!r&&(A===1||A===0&&h(o.value,this._objectStorePosition)!==-1))&&!(this._range!==void 0&&!this._range.includes(o.key))){s=o;break}}}}else if(this.direction===\"prevunique\"){let i,o=se(this._range,[],[e,this._position]);for(let c of u.values(o,\"prev\"))if(!(e!==void 0&&h(c.key,e)===1)&&!(this._position!==void 0&&h(c.key,this._position)!==-1)&&!(this._range!==void 0&&!this._range.includes(c.key))){i=c;break}i&&(s=u.get(i.key))}let a;if(!s)this._key=void 0,r||(this._objectStorePosition=void 0),!this._keyOnly&&this.toString()===\"[object IDBCursorWithValue]\"&&(this.value=void 0),a=null;else{if(this._position=s.key,r||(this._objectStorePosition=s.value),this._key=s.key,r)this._primaryKey=structuredClone(s.key),!this._keyOnly&&this.toString()===\"[object IDBCursorWithValue]\"&&(this.value=structuredClone(s.value));else if(this._primaryKey=structuredClone(s.value),!this._keyOnly&&this.toString()===\"[object IDBCursorWithValue]\"){if(this.source instanceof B)throw new Error(\"This should never happen\");let i=this.source.objectStore._rawObjectStore.getValue(s.value);this.value=structuredClone(i)}this._gotValue=!0,a=this}return a}update(e){if(e===void 0)throw new TypeError;let t=H(this),r=Object.hasOwn(this.source,\"_rawIndex\")?this.primaryKey:this._position,u=t.transaction;if(u._state!==\"active\")throw new F;if(u.mode===\"readonly\")throw new I;if(t._rawObjectStore.deleted)throw new d;if(!(this.source instanceof B)&&this.source._rawIndex.deleted)throw new d;if(!this._gotValue||!Object.hasOwn(this,\"value\"))throw new d;let s=ne(e,u);if(t.keyPath!==null){let i;try{i=q(t.keyPath,s).key}catch{}if(ue(i,r)!==0)throw new w}let a={key:r,value:s};return u._execRequestAsync({operation:t._rawObjectStore.storeRecord.bind(t._rawObjectStore,a,!1,u._rollbackLog),source:this})}advance(e){if(!Number.isInteger(e)||e<=0)throw new TypeError;let t=H(this),r=t.transaction;if(r._state!==\"active\")throw new F;if(t._rawObjectStore.deleted)throw new d;if(!(this.source instanceof B)&&this.source._rawIndex.deleted)throw new d;if(!this._gotValue)throw new d;this._request&&(this._request.readyState=\"pending\"),r._execRequestAsync({operation:()=>{let u;for(let s=0;s<e&&(u=this._iterate(),!!u);s++);return u},request:this._request,source:this.source}),this._gotValue=!1}continue(e){let t=H(this),r=t.transaction;if(r._state!==\"active\")throw new F;if(t._rawObjectStore.deleted)throw new d;if(!(this.source instanceof B)&&this.source._rawIndex.deleted)throw new d;if(!this._gotValue)throw new d;if(e!==void 0){e=f(e);let u=h(e,this._position);if(u<=0&&(this.direction===\"next\"||this.direction===\"nextunique\")||u>=0&&(this.direction===\"prev\"||this.direction===\"prevunique\"))throw new w}this._request&&(this._request.readyState=\"pending\"),r._execRequestAsync({operation:this._iterate.bind(this,e),request:this._request,source:this.source}),this._gotValue=!1}continuePrimaryKey(e,t){let r=H(this),u=r.transaction;if(u._state!==\"active\")throw new F;if(r._rawObjectStore.deleted)throw new d;if(!(this.source instanceof B)&&this.source._rawIndex.deleted)throw new d;if(this.source instanceof B||this.direction!==\"next\"&&this.direction!==\"prev\")throw new j;if(!this._gotValue)throw new d;if(e===void 0||t===void 0)throw new w;e=f(e);let s=h(e,this._position);if(s===-1&&this.direction===\"next\"||s===1&&this.direction===\"prev\")throw new w;t=f(t);let a=h(t,this._objectStorePosition);if(s===0&&(a<=0&&this.direction===\"next\"||a>=0&&this.direction===\"prev\"))throw new w;this._request&&(this._request.readyState=\"pending\"),u._execRequestAsync({operation:this._iterate.bind(this,e,t),request:this._request,source:this.source}),this._gotValue=!1}delete(){let e=H(this),t=Object.hasOwn(this.source,\"_rawIndex\")?this.primaryKey:this._position,r=e.transaction;if(r._state!==\"active\")throw new F;if(r.mode===\"readonly\")throw new I;if(e._rawObjectStore.deleted)throw new d;if(!(this.source instanceof B)&&this.source._rawIndex.deleted)throw new d;if(!this._gotValue||!Object.hasOwn(this,\"value\"))throw new d;return r._execRequestAsync({operation:e._rawObjectStore.deleteRecord.bind(e._rawObjectStore,t,r._rollbackLog),source:this})}get[Symbol.toStringTag](){return\"IDBCursor\"}},O=le;var fe=class extends O{value=void 0;constructor(e,t,r,u){super(e,t,r,u)}get[Symbol.toStringTag](){return\"IDBCursorWithValue\"}},L=fe;var Le=(n,e)=>n.immediatePropagationStopped||n.eventPhase===n.CAPTURING_PHASE&&e.capture===!1||n.eventPhase===n.BUBBLING_PHASE&&e.capture===!0,he=(n,e)=>{n.currentTarget=e;let t=[],r=i=>{try{(typeof i==\"function\"?i:i.handleEvent).call(n.currentTarget,n)}catch(o){t.push(o)}};for(let i of e.listeners.slice())n.type!==i.type||Le(n,i)||r(i.callback);let s={abort:\"onabort\",blocked:\"onblocked\",close:\"onclose\",complete:\"oncomplete\",error:\"onerror\",success:\"onsuccess\",upgradeneeded:\"onupgradeneeded\",versionchange:\"onversionchange\"}[n.type];if(s===void 0)throw new Error(`Unknown event type: \"${n.type}\"`);let a=n.currentTarget[s];if(a){let i={callback:a,capture:!1,type:n.type};Le(n,i)||r(i.callback)}if(t.length)throw new AggregateError(t)},Ae=class{listeners=[];addEventListener(e,t,r){let u=!!(typeof r==\"object\"&&r?r.capture:r);this.listeners.push({callback:t,capture:u,type:e})}removeEventListener(e,t,r){let u=!!(typeof r==\"object\"&&r?r.capture:r),s=this.listeners.findIndex(a=>a.type===e&&a.callback===t&&a.capture===u);this.listeners.splice(s,1)}dispatchEvent(e){if(e.dispatched||!e.initialized)throw new d(\"The object is in an invalid state.\");e.isTrusted=!1,e.dispatched=!0,e.target=this,e.eventPhase=e.CAPTURING_PHASE;for(let t of e.eventPath)e.propagationStopped||he(e,t);if(e.eventPhase=e.AT_TARGET,e.propagationStopped||he(e,e.target),e.bubbles){e.eventPath.reverse(),e.eventPhase=e.BUBBLING_PHASE;for(let t of e.eventPath)e.propagationStopped||he(e,t)}return e.dispatched=!1,e.eventPhase=e.NONE,e.currentTarget=null,!e.canceled}},G=Ae;var pe=class extends G{_result=null;_error=null;source=null;transaction=null;readyState=\"pending\";onsuccess=null;onerror=null;get error(){if(this.readyState===\"pending\")throw new d;return this._error}set error(e){this._error=e}get result(){if(this.readyState===\"pending\")throw new d;return this._result}set result(e){this._result=e}get[Symbol.toStringTag](){return\"IDBRequest\"}},g=pe;var we=class{constructor(...e){this._values=e;for(let t=0;t<e.length;t++)this[t]=e[t]}contains(e){return this._values.includes(e)}item(e){return e<0||e>=this._values.length?null:this._values[e]}get length(){return this._values.length}[Symbol.iterator](){return this._values[Symbol.iterator]()}_push(...e){for(let t=0;t<e.length;t++)this[this._values.length+t]=e[t];this._values.push(...e)}_sort(...e){this._values.sort(...e);for(let t=0;t<this._values.length;t++)this[t]=this._values[t];return this}},_=we;var ot=(n,e=!1)=>{if(n instanceof l)return n;if(n==null){if(e)throw new w;return new l(void 0,void 0,!1,!1)}let t=f(n);return l.only(t)},k=ot;var Me=n=>typeof n==\"object\"&&n?n+\"\":n;function oe(n){return Array.isArray(n)?n.map(Me):Me(n)}var it=n=>n instanceof l?!0:re(n)!==M,Ge=it;var at=(n,e)=>{let r=e===\"unsigned long\"?4294967295:9007199254740991;if(isNaN(n)||n<0||n>r)throw new TypeError;if(n>=0)return Math.floor(n)},T=at;var ct=(n,e,t)=>{let r,u;if(n==null||Ge(n))r=n,t>1&&e!==void 0&&(e=T(e,\"unsigned long\"));else{let s=n;s.query!==void 0&&(r=s.query),s.count!==void 0&&(e=T(s.count,\"unsigned long\")),s.direction!==void 0&&(u=s.direction)}return{query:r,count:e,direction:u}},z=ct;var N=n=>{if(n._rawIndex.deleted||n.objectStore._rawObjectStore.deleted)throw new d;if(n.objectStore.transaction._state!==\"active\")throw new F},me=class{constructor(e,t){this._rawIndex=t,this._name=t.name,this.objectStore=e,this.keyPath=oe(t.keyPath),this.multiEntry=t.multiEntry,this.unique=t.unique}get name(){return this._name}set name(e){let t=this.objectStore.transaction;if(!t.db._runningVersionchangeTransaction)throw t._state===\"active\"?new d:new F;if(t._state!==\"active\")throw new F;if(this._rawIndex.deleted||this.objectStore._rawObjectStore.deleted)throw new d;if(e=String(e),e===this._name)return;if(this.objectStore.indexNames.contains(e))throw new b;let r=this._name,u=[...this.objectStore.indexNames];this._name=e,this._rawIndex.name=e,this.objectStore._indexesCache.delete(r),this.objectStore._indexesCache.set(e,this),this.objectStore._rawObjectStore.rawIndexes.delete(r),this.objectStore._rawObjectStore.rawIndexes.set(e,this._rawIndex),this.objectStore.indexNames=new _(...Array.from(this.objectStore._rawObjectStore.rawIndexes.keys()).filter(s=>{let a=this.objectStore._rawObjectStore.rawIndexes.get(s);return a&&!a.deleted}).sort()),this.objectStore.transaction._createdIndexes.has(this._rawIndex)||t._rollbackLog.push(()=>{this._name=r,this._rawIndex.name=r,this.objectStore._indexesCache.delete(e),this.objectStore._indexesCache.set(r,this),this.objectStore._rawObjectStore.rawIndexes.delete(e),this.objectStore._rawObjectStore.rawIndexes.set(r,this._rawIndex),this.objectStore.indexNames=new _(...u)})}openCursor(e,t){N(this),e===null&&(e=void 0),e!==void 0&&!(e instanceof l)&&(e=l.only(f(e)));let r=new g;r.source=this,r.transaction=this.objectStore.transaction;let u=new L(this,e,t,r);return this.objectStore.transaction._execRequestAsync({operation:u._iterate.bind(u),request:r,source:this})}openKeyCursor(e,t){N(this),e===null&&(e=void 0),e!==void 0&&!(e instanceof l)&&(e=l.only(f(e)));let r=new g;r.source=this,r.transaction=this.objectStore.transaction;let u=new O(this,e,t,r,!0);return this.objectStore.transaction._execRequestAsync({operation:u._iterate.bind(u),request:r,source:this})}get(e){return N(this),e instanceof l||(e=f(e)),this.objectStore.transaction._execRequestAsync({operation:this._rawIndex.getValue.bind(this._rawIndex,e),source:this})}getAll(e,t){let r=z(e,t,arguments.length);N(this);let u=k(r.query);return this.objectStore.transaction._execRequestAsync({operation:this._rawIndex.getAllValues.bind(this._rawIndex,u,r.count,r.direction),source:this})}getKey(e){return N(this),e instanceof l||(e=f(e)),this.objectStore.transaction._execRequestAsync({operation:this._rawIndex.getKey.bind(this._rawIndex,e),source:this})}getAllKeys(e,t){let r=z(e,t,arguments.length);N(this);let u=k(r.query);return this.objectStore.transaction._execRequestAsync({operation:this._rawIndex.getAllKeys.bind(this._rawIndex,u,r.count,r.direction),source:this})}getAllRecords(e){let t,r,u;e!==void 0&&(e.query!==void 0&&(t=e.query),e.count!==void 0&&(r=T(e.count,\"unsigned long\")),e.direction!==void 0&&(u=e.direction)),N(this);let s=k(t);return this.objectStore.transaction._execRequestAsync({operation:this._rawIndex.getAllRecords.bind(this._rawIndex,s,r,u),source:this})}count(e){return N(this),e===null&&(e=void 0),e!==void 0&&!(e instanceof l)&&(e=l.only(f(e))),this.objectStore.transaction._execRequestAsync({operation:()=>this._rawIndex.count(e),source:this})}get[Symbol.toStringTag](){return\"IDBIndex\"}},U=me;var dt=(n,e)=>{if(Array.isArray(n))throw new Error(\"The key paths used in this section are always strings and never sequences, since it is not possible to create a object store which has a key generator and also has a key path that is a sequence.\");let t=n.split(\".\");if(t.length===0)throw new Error(\"Assert: identifiers is not empty\");t.pop();for(let r of t){if(typeof e!=\"object\"&&!Array.isArray(e))return!1;if(!Object.hasOwn(e,r))return!0;e=e[r]}return typeof e==\"object\"||Array.isArray(e)},ze=dt;var _e=class{constructor(e,t,r){this._key=e,this._primaryKey=t,this._value=r}get key(){return this._key}set key(e){}get primaryKey(){return this._primaryKey}set primaryKey(e){}get value(){return this._value}set value(e){}get[Symbol.toStringTag](){return\"IDBRecord\"}},Y=_e;var lt=2/3,ft=new l(void 0,void 0,!1,!1),W=class{_numTombstones=0;_numNodes=0;constructor(e){this._keysAreUnique=!!e}size(){return this._numNodes-this._numTombstones}get(e){return this._getByComparator(this._root,t=>this._compare(e,t))}contains(e){return!!this.get(e)}_compare(e,t){let r=h(e.key,t.key);return r!==0?r:this._keysAreUnique?0:h(e.value,t.value)}_getByComparator(e,t){let r=e;for(;r;){let u=t(r.record);if(u<0)r=r.left;else if(u>0)r=r.right;else return r.record}}put(e,t=!1){if(!this._root){this._root={record:e,left:void 0,right:void 0,parent:void 0,deleted:!1,red:!1},this._numNodes++;return}return this._put(this._root,e,t)}_put(e,t,r){let u=this._compare(t,e.record);if(u<0){if(e.left)return this._put(e.left,t,r);e.left={record:t,left:void 0,right:void 0,parent:e,deleted:!1,red:!0},this._onNewNodeInserted(e.left)}else if(u>0){if(e.right)return this._put(e.right,t,r);e.right={record:t,left:void 0,right:void 0,parent:e,deleted:!1,red:!0},this._onNewNodeInserted(e.right)}else if(e.deleted)e.deleted=!1,e.record=t,this._numTombstones--;else{if(r)throw new b;{let s=e.record;return e.record=t,s}}}delete(e){if(this._root&&(this._delete(this._root,e),this._numTombstones>this._numNodes*lt)){let t=[...this.getAllRecords()];this._root=this._rebuild(t,void 0,!1),this._numNodes=t.length,this._numTombstones=0}}_delete(e,t){if(!e)return;let r=this._compare(t,e.record);r<0?this._delete(e.left,t):r>0?this._delete(e.right,t):e.deleted||(this._numTombstones++,e.deleted=!0)}*getAllRecords(e=!1){yield*this.getRecords(ft,e)}*getRecords(e,t=!1){yield*this._getRecordsForNode(this._root,e,t)}*_getRecordsForNode(e,t,r=!1){e&&(yield*this._findRecords(e,t,r))}*_findRecords(e,t,r=!1){let{lower:u,upper:s,lowerOpen:a,upperOpen:i}=t,{record:{key:o}}=e,c=u===void 0?-1:h(u,o),A=s===void 0?1:h(s,o),p=this._keysAreUnique?c<0:c<=0,y=this._keysAreUnique?A>0:A>=0,D=r?y:p,K=r?p:y,ke=r?\"right\":\"left\",Ne=r?\"left\":\"right\",rt=a?c<0:c<=0,ut=i?A>0:A>=0;D&&e[ke]&&(yield*this._findRecords(e[ke],t,r)),rt&&ut&&!e.deleted&&(yield e.record),K&&e[Ne]&&(yield*this._findRecords(e[Ne],t,r))}_onNewNodeInserted(e){this._numNodes++,this._rebalanceTree(e)}_rebalanceTree(e){let t=e.parent;do{if(!t.red)return;let r=t.parent;if(!r){t.red=!1;return}let u=t===r.right,s=u?r.left:r.right;if(!s||!s.red){e===(u?t.left:t.right)&&(this._rotateSubtree(t,u),e=t,t=u?r.right:r.left),this._rotateSubtree(r,!u),t.red=!1,r.red=!0;return}t.red=!1,s.red=!1,r.red=!0,e=r}while(e.parent&&(t=e.parent))}_rotateSubtree(e,t){let r=e.parent,u=t?e.left:e.right,s=t?u.right:u.left;return e[t?\"left\":\"right\"]=s,s&&(s.parent=e),u[t?\"right\":\"left\"]=e,u.parent=r,e.parent=u,r?r[e===r.right?\"right\":\"left\"]=u:this._root=u,u}_rebuild(e,t,r,u=0,s=e.length){let a=s-u;if(a<=0)return;let i=u+(a>>>1),o={record:e[i],left:void 0,right:void 0,parent:t,deleted:!1,red:r},c=this._rebuild(e,o,!r,u,i),A=this._rebuild(e,o,!r,i+1,s);return o.left=c,o.right=A,o}};var De=class{constructor(e){this.keysAreUnique=e,this.records=new W(this.keysAreUnique)}get(e){let t=e instanceof l?e:l.only(e);return this.records.getRecords(t).next().value}put(e,t=!1){return this.records.put(e,t)}delete(e){let t=e instanceof l?e:l.only(e),r=[...this.records.getRecords(t)];for(let u of r)this.records.delete(u);return r}deleteByKeyAndValue(e,t){let r=this.records.get({key:e,value:t});r!==void 0&&h(r.value,t)===0&&this.records.delete(r)}clear(){let e=[...this.records.getAllRecords()];return this.records=new W(this.keysAreUnique),e}values(e,t=\"next\"){let r=t===\"prev\"||t===\"prevunique\",u=e?this.records.getRecords(e,r):this.records.getAllRecords(r);return{[Symbol.iterator]:()=>{let s=()=>u.next();if(t===\"next\"||t===\"prev\")return{next:s};if(t===\"nextunique\"){let o;return{next:()=>{let c=s();for(;!c.done&&o!==void 0&&h(o.key,c.value.key)===0;)c=s();return o=c.value,c}}}let a=s(),i=s();return{next:()=>{for(;!i.done&&h(a.value.key,i.value.key)===0;)a=i,i=s();let o=a;return a=i,i=s(),o}}}}}size(){return this.records.size()}},ie=De;var Fe=class{deleted=!1;initialized=!1;constructor(e,t,r,u,s){this.rawObjectStore=e,this.name=t,this.keyPath=r,this.multiEntry=u,this.unique=s,this.records=new ie(s)}getKey(e){let t=this.records.get(e);return t!==void 0?t.value:void 0}getAllKeys(e,t,r){(t===void 0||t===0)&&(t=1/0);let u=[];for(let s of this.records.values(e,r))if(u.push(structuredClone(s.value)),u.length>=t)break;return u}getValue(e){let t=this.records.get(e);return t!==void 0?this.rawObjectStore.getValue(t.value):void 0}getAllValues(e,t,r){(t===void 0||t===0)&&(t=1/0);let u=[];for(let s of this.records.values(e,r))if(u.push(this.rawObjectStore.getValue(s.value)),u.length>=t)break;return u}getAllRecords(e,t,r){(t===void 0||t===0)&&(t=1/0);let u=[];for(let s of this.records.values(e,r))if(u.push(new Y(structuredClone(s.key),structuredClone(this.rawObjectStore.getKey(s.value)),this.rawObjectStore.getValue(s.value))),u.length>=t)break;return u}getIndexKey(e){let t;try{t=q(this.keyPath,e).key}catch(u){if(u.name===\"DataError\")return;throw u}if(!this.multiEntry||!Array.isArray(t))try{return f(t)}catch{return}let r=[];for(let u of t)if(r.indexOf(u)<0)try{r.push(f(u))}catch{}return r}storeRecord(e){let t=this.getIndexKey(e.value);if(t!==void 0)if(!this.multiEntry||!Array.isArray(t)){if(this.unique&&this.records.get(t))throw new b;this.records.put({key:t,value:e.key})}else{if(this.unique){for(let r of t)if(this.records.get(r))throw new b}for(let r of t)this.records.put({key:r,value:e.key})}}deleteRecord(e){let t=this.getIndexKey(e.value);if(t!==void 0)if(!this.multiEntry||!Array.isArray(t))this.records.deleteByKeyAndValue(t,e.key);else for(let r of t)this.records.deleteByKeyAndValue(r,e.key)}initialize(e){if(this.initialized)throw new Error(\"Index already initialized\");e._execRequestAsync({operation:()=>{try{for(let t of this.rawObjectStore.records.values())this.storeRecord(t);this.initialized=!0}catch(t){e._abort(t.name)}},source:null})}count(e){let t=0;for(let r of this.records.values(e))t+=1;return t}},Ue=Fe;var ye=(n,e)=>{if(n!=null&&typeof n!=\"string\"&&n.toString&&(e===\"array\"||!Array.isArray(n))&&(n=n.toString()),typeof n==\"string\"){if(n===\"\"&&e!==\"string\")return;try{let t=/^(?:[$A-Z_a-z\\xAA\\xB5\\xBA\\xC0-\\xD6\\xD8-\\xF6\\xF8-\\u02C1\\u02C6-\\u02D1\\u02E0-\\u02E4\\u02EC\\u02EE\\u0370-\\u0374\\u0376\\u0377\\u037A-\\u037D\\u037F\\u0386\\u0388-\\u038A\\u038C\\u038E-\\u03A1\\u03A3-\\u03F5\\u03F7-\\u0481\\u048A-\\u052F\\u0531-\\u0556\\u0559\\u0561-\\u0587\\u05D0-\\u05EA\\u05F0-\\u05F2\\u0620-\\u064A\\u066E\\u066F\\u0671-\\u06D3\\u06D5\\u06E5\\u06E6\\u06EE\\u06EF\\u06FA-\\u06FC\\u06FF\\u0710\\u0712-\\u072F\\u074D-\\u07A5\\u07B1\\u07CA-\\u07EA\\u07F4\\u07F5\\u07FA\\u0800-\\u0815\\u081A\\u0824\\u0828\\u0840-\\u0858\\u08A0-\\u08B2\\u0904-\\u0939\\u093D\\u0950\\u0958-\\u0961\\u0971-\\u0980\\u0985-\\u098C\\u098F\\u0990\\u0993-\\u09A8\\u09AA-\\u09B0\\u09B2\\u09B6-\\u09B9\\u09BD\\u09CE\\u09DC\\u09DD\\u09DF-\\u09E1\\u09F0\\u09F1\\u0A05-\\u0A0A\\u0A0F\\u0A10\\u0A13-\\u0A28\\u0A2A-\\u0A30\\u0A32\\u0A33\\u0A35\\u0A36\\u0A38\\u0A39\\u0A59-\\u0A5C\\u0A5E\\u0A72-\\u0A74\\u0A85-\\u0A8D\\u0A8F-\\u0A91\\u0A93-\\u0AA8\\u0AAA-\\u0AB0\\u0AB2\\u0AB3\\u0AB5-\\u0AB9\\u0ABD\\u0AD0\\u0AE0\\u0AE1\\u0B05-\\u0B0C\\u0B0F\\u0B10\\u0B13-\\u0B28\\u0B2A-\\u0B30\\u0B32\\u0B33\\u0B35-\\u0B39\\u0B3D\\u0B5C\\u0B5D\\u0B5F-\\u0B61\\u0B71\\u0B83\\u0B85-\\u0B8A\\u0B8E-\\u0B90\\u0B92-\\u0B95\\u0B99\\u0B9A\\u0B9C\\u0B9E\\u0B9F\\u0BA3\\u0BA4\\u0BA8-\\u0BAA\\u0BAE-\\u0BB9\\u0BD0\\u0C05-\\u0C0C\\u0C0E-\\u0C10\\u0C12-\\u0C28\\u0C2A-\\u0C39\\u0C3D\\u0C58\\u0C59\\u0C60\\u0C61\\u0C85-\\u0C8C\\u0C8E-\\u0C90\\u0C92-\\u0CA8\\u0CAA-\\u0CB3\\u0CB5-\\u0CB9\\u0CBD\\u0CDE\\u0CE0\\u0CE1\\u0CF1\\u0CF2\\u0D05-\\u0D0C\\u0D0E-\\u0D10\\u0D12-\\u0D3A\\u0D3D\\u0D4E\\u0D60\\u0D61\\u0D7A-\\u0D7F\\u0D85-\\u0D96\\u0D9A-\\u0DB1\\u0DB3-\\u0DBB\\u0DBD\\u0DC0-\\u0DC6\\u0E01-\\u0E30\\u0E32\\u0E33\\u0E40-\\u0E46\\u0E81\\u0E82\\u0E84\\u0E87\\u0E88\\u0E8A\\u0E8D\\u0E94-\\u0E97\\u0E99-\\u0E9F\\u0EA1-\\u0EA3\\u0EA5\\u0EA7\\u0EAA\\u0EAB\\u0EAD-\\u0EB0\\u0EB2\\u0EB3\\u0EBD\\u0EC0-\\u0EC4\\u0EC6\\u0EDC-\\u0EDF\\u0F00\\u0F40-\\u0F47\\u0F49-\\u0F6C\\u0F88-\\u0F8C\\u1000-\\u102A\\u103F\\u1050-\\u1055\\u105A-\\u105D\\u1061\\u1065\\u1066\\u106E-\\u1070\\u1075-\\u1081\\u108E\\u10A0-\\u10C5\\u10C7\\u10CD\\u10D0-\\u10FA\\u10FC-\\u1248\\u124A-\\u124D\\u1250-\\u1256\\u1258\\u125A-\\u125D\\u1260-\\u1288\\u128A-\\u128D\\u1290-\\u12B0\\u12B2-\\u12B5\\u12B8-\\u12BE\\u12C0\\u12C2-\\u12C5\\u12C8-\\u12D6\\u12D8-\\u1310\\u1312-\\u1315\\u1318-\\u135A\\u1380-\\u138F\\u13A0-\\u13F4\\u1401-\\u166C\\u166F-\\u167F\\u1681-\\u169A\\u16A0-\\u16EA\\u16EE-\\u16F8\\u1700-\\u170C\\u170E-\\u1711\\u1720-\\u1731\\u1740-\\u1751\\u1760-\\u176C\\u176E-\\u1770\\u1780-\\u17B3\\u17D7\\u17DC\\u1820-\\u1877\\u1880-\\u18A8\\u18AA\\u18B0-\\u18F5\\u1900-\\u191E\\u1950-\\u196D\\u1970-\\u1974\\u1980-\\u19AB\\u19C1-\\u19C7\\u1A00-\\u1A16\\u1A20-\\u1A54\\u1AA7\\u1B05-\\u1B33\\u1B45-\\u1B4B\\u1B83-\\u1BA0\\u1BAE\\u1BAF\\u1BBA-\\u1BE5\\u1C00-\\u1C23\\u1C4D-\\u1C4F\\u1C5A-\\u1C7D\\u1CE9-\\u1CEC\\u1CEE-\\u1CF1\\u1CF5\\u1CF6\\u1D00-\\u1DBF\\u1E00-\\u1F15\\u1F18-\\u1F1D\\u1F20-\\u1F45\\u1F48-\\u1F4D\\u1F50-\\u1F57\\u1F59\\u1F5B\\u1F5D\\u1F5F-\\u1F7D\\u1F80-\\u1FB4\\u1FB6-\\u1FBC\\u1FBE\\u1FC2-\\u1FC4\\u1FC6-\\u1FCC\\u1FD0-\\u1FD3\\u1FD6-\\u1FDB\\u1FE0-\\u1FEC\\u1FF2-\\u1FF4\\u1FF6-\\u1FFC\\u2071\\u207F\\u2090-\\u209C\\u2102\\u2107\\u210A-\\u2113\\u2115\\u2119-\\u211D\\u2124\\u2126\\u2128\\u212A-\\u212D\\u212F-\\u2139\\u213C-\\u213F\\u2145-\\u2149\\u214E\\u2160-\\u2188\\u2C00-\\u2C2E\\u2C30-\\u2C5E\\u2C60-\\u2CE4\\u2CEB-\\u2CEE\\u2CF2\\u2CF3\\u2D00-\\u2D25\\u2D27\\u2D2D\\u2D30-\\u2D67\\u2D6F\\u2D80-\\u2D96\\u2DA0-\\u2DA6\\u2DA8-\\u2DAE\\u2DB0-\\u2DB6\\u2DB8-\\u2DBE\\u2DC0-\\u2DC6\\u2DC8-\\u2DCE\\u2DD0-\\u2DD6\\u2DD8-\\u2DDE\\u2E2F\\u3005-\\u3007\\u3021-\\u3029\\u3031-\\u3035\\u3038-\\u303C\\u3041-\\u3096\\u309D-\\u309F\\u30A1-\\u30FA\\u30FC-\\u30FF\\u3105-\\u312D\\u3131-\\u318E\\u31A0-\\u31BA\\u31F0-\\u31FF\\u3400-\\u4DB5\\u4E00-\\u9FCC\\uA000-\\uA48C\\uA4D0-\\uA4FD\\uA500-\\uA60C\\uA610-\\uA61F\\uA62A\\uA62B\\uA640-\\uA66E\\uA67F-\\uA69D\\uA6A0-\\uA6EF\\uA717-\\uA71F\\uA722-\\uA788\\uA78B-\\uA78E\\uA790-\\uA7AD\\uA7B0\\uA7B1\\uA7F7-\\uA801\\uA803-\\uA805\\uA807-\\uA80A\\uA80C-\\uA822\\uA840-\\uA873\\uA882-\\uA8B3\\uA8F2-\\uA8F7\\uA8FB\\uA90A-\\uA925\\uA930-\\uA946\\uA960-\\uA97C\\uA984-\\uA9B2\\uA9CF\\uA9E0-\\uA9E4\\uA9E6-\\uA9EF\\uA9FA-\\uA9FE\\uAA00-\\uAA28\\uAA40-\\uAA42\\uAA44-\\uAA4B\\uAA60-\\uAA76\\uAA7A\\uAA7E-\\uAAAF\\uAAB1\\uAAB5\\uAAB6\\uAAB9-\\uAABD\\uAAC0\\uAAC2\\uAADB-\\uAADD\\uAAE0-\\uAAEA\\uAAF2-\\uAAF4\\uAB01-\\uAB06\\uAB09-\\uAB0E\\uAB11-\\uAB16\\uAB20-\\uAB26\\uAB28-\\uAB2E\\uAB30-\\uAB5A\\uAB5C-\\uAB5F\\uAB64\\uAB65\\uABC0-\\uABE2\\uAC00-\\uD7A3\\uD7B0-\\uD7C6\\uD7CB-\\uD7FB\\uF900-\\uFA6D\\uFA70-\\uFAD9\\uFB00-\\uFB06\\uFB13-\\uFB17\\uFB1D\\uFB1F-\\uFB28\\uFB2A-\\uFB36\\uFB38-\\uFB3C\\uFB3E\\uFB40\\uFB41\\uFB43\\uFB44\\uFB46-\\uFBB1\\uFBD3-\\uFD3D\\uFD50-\\uFD8F\\uFD92-\\uFDC7\\uFDF0-\\uFDFB\\uFE70-\\uFE74\\uFE76-\\uFEFC\\uFF21-\\uFF3A\\uFF41-\\uFF5A\\uFF66-\\uFFBE\\uFFC2-\\uFFC7\\uFFCA-\\uFFCF\\uFFD2-\\uFFD7\\uFFDA-\\uFFDC])(?:[$0-9A-Z_a-z\\xAA\\xB5\\xBA\\xC0-\\xD6\\xD8-\\xF6\\xF8-\\u02C1\\u02C6-\\u02D1\\u02E0-\\u02E4\\u02EC\\u02EE\\u0300-\\u0374\\u0376\\u0377\\u037A-\\u037D\\u037F\\u0386\\u0388-\\u038A\\u038C\\u038E-\\u03A1\\u03A3-\\u03F5\\u03F7-\\u0481\\u0483-\\u0487\\u048A-\\u052F\\u0531-\\u0556\\u0559\\u0561-\\u0587\\u0591-\\u05BD\\u05BF\\u05C1\\u05C2\\u05C4\\u05C5\\u05C7\\u05D0-\\u05EA\\u05F0-\\u05F2\\u0610-\\u061A\\u0620-\\u0669\\u066E-\\u06D3\\u06D5-\\u06DC\\u06DF-\\u06E8\\u06EA-\\u06FC\\u06FF\\u0710-\\u074A\\u074D-\\u07B1\\u07C0-\\u07F5\\u07FA\\u0800-\\u082D\\u0840-\\u085B\\u08A0-\\u08B2\\u08E4-\\u0963\\u0966-\\u096F\\u0971-\\u0983\\u0985-\\u098C\\u098F\\u0990\\u0993-\\u09A8\\u09AA-\\u09B0\\u09B2\\u09B6-\\u09B9\\u09BC-\\u09C4\\u09C7\\u09C8\\u09CB-\\u09CE\\u09D7\\u09DC\\u09DD\\u09DF-\\u09E3\\u09E6-\\u09F1\\u0A01-\\u0A03\\u0A05-\\u0A0A\\u0A0F\\u0A10\\u0A13-\\u0A28\\u0A2A-\\u0A30\\u0A32\\u0A33\\u0A35\\u0A36\\u0A38\\u0A39\\u0A3C\\u0A3E-\\u0A42\\u0A47\\u0A48\\u0A4B-\\u0A4D\\u0A51\\u0A59-\\u0A5C\\u0A5E\\u0A66-\\u0A75\\u0A81-\\u0A83\\u0A85-\\u0A8D\\u0A8F-\\u0A91\\u0A93-\\u0AA8\\u0AAA-\\u0AB0\\u0AB2\\u0AB3\\u0AB5-\\u0AB9\\u0ABC-\\u0AC5\\u0AC7-\\u0AC9\\u0ACB-\\u0ACD\\u0AD0\\u0AE0-\\u0AE3\\u0AE6-\\u0AEF\\u0B01-\\u0B03\\u0B05-\\u0B0C\\u0B0F\\u0B10\\u0B13-\\u0B28\\u0B2A-\\u0B30\\u0B32\\u0B33\\u0B35-\\u0B39\\u0B3C-\\u0B44\\u0B47\\u0B48\\u0B4B-\\u0B4D\\u0B56\\u0B57\\u0B5C\\u0B5D\\u0B5F-\\u0B63\\u0B66-\\u0B6F\\u0B71\\u0B82\\u0B83\\u0B85-\\u0B8A\\u0B8E-\\u0B90\\u0B92-\\u0B95\\u0B99\\u0B9A\\u0B9C\\u0B9E\\u0B9F\\u0BA3\\u0BA4\\u0BA8-\\u0BAA\\u0BAE-\\u0BB9\\u0BBE-\\u0BC2\\u0BC6-\\u0BC8\\u0BCA-\\u0BCD\\u0BD0\\u0BD7\\u0BE6-\\u0BEF\\u0C00-\\u0C03\\u0C05-\\u0C0C\\u0C0E-\\u0C10\\u0C12-\\u0C28\\u0C2A-\\u0C39\\u0C3D-\\u0C44\\u0C46-\\u0C48\\u0C4A-\\u0C4D\\u0C55\\u0C56\\u0C58\\u0C59\\u0C60-\\u0C63\\u0C66-\\u0C6F\\u0C81-\\u0C83\\u0C85-\\u0C8C\\u0C8E-\\u0C90\\u0C92-\\u0CA8\\u0CAA-\\u0CB3\\u0CB5-\\u0CB9\\u0CBC-\\u0CC4\\u0CC6-\\u0CC8\\u0CCA-\\u0CCD\\u0CD5\\u0CD6\\u0CDE\\u0CE0-\\u0CE3\\u0CE6-\\u0CEF\\u0CF1\\u0CF2\\u0D01-\\u0D03\\u0D05-\\u0D0C\\u0D0E-\\u0D10\\u0D12-\\u0D3A\\u0D3D-\\u0D44\\u0D46-\\u0D48\\u0D4A-\\u0D4E\\u0D57\\u0D60-\\u0D63\\u0D66-\\u0D6F\\u0D7A-\\u0D7F\\u0D82\\u0D83\\u0D85-\\u0D96\\u0D9A-\\u0DB1\\u0DB3-\\u0DBB\\u0DBD\\u0DC0-\\u0DC6\\u0DCA\\u0DCF-\\u0DD4\\u0DD6\\u0DD8-\\u0DDF\\u0DE6-\\u0DEF\\u0DF2\\u0DF3\\u0E01-\\u0E3A\\u0E40-\\u0E4E\\u0E50-\\u0E59\\u0E81\\u0E82\\u0E84\\u0E87\\u0E88\\u0E8A\\u0E8D\\u0E94-\\u0E97\\u0E99-\\u0E9F\\u0EA1-\\u0EA3\\u0EA5\\u0EA7\\u0EAA\\u0EAB\\u0EAD-\\u0EB9\\u0EBB-\\u0EBD\\u0EC0-\\u0EC4\\u0EC6\\u0EC8-\\u0ECD\\u0ED0-\\u0ED9\\u0EDC-\\u0EDF\\u0F00\\u0F18\\u0F19\\u0F20-\\u0F29\\u0F35\\u0F37\\u0F39\\u0F3E-\\u0F47\\u0F49-\\u0F6C\\u0F71-\\u0F84\\u0F86-\\u0F97\\u0F99-\\u0FBC\\u0FC6\\u1000-\\u1049\\u1050-\\u109D\\u10A0-\\u10C5\\u10C7\\u10CD\\u10D0-\\u10FA\\u10FC-\\u1248\\u124A-\\u124D\\u1250-\\u1256\\u1258\\u125A-\\u125D\\u1260-\\u1288\\u128A-\\u128D\\u1290-\\u12B0\\u12B2-\\u12B5\\u12B8-\\u12BE\\u12C0\\u12C2-\\u12C5\\u12C8-\\u12D6\\u12D8-\\u1310\\u1312-\\u1315\\u1318-\\u135A\\u135D-\\u135F\\u1380-\\u138F\\u13A0-\\u13F4\\u1401-\\u166C\\u166F-\\u167F\\u1681-\\u169A\\u16A0-\\u16EA\\u16EE-\\u16F8\\u1700-\\u170C\\u170E-\\u1714\\u1720-\\u1734\\u1740-\\u1753\\u1760-\\u176C\\u176E-\\u1770\\u1772\\u1773\\u1780-\\u17D3\\u17D7\\u17DC\\u17DD\\u17E0-\\u17E9\\u180B-\\u180D\\u1810-\\u1819\\u1820-\\u1877\\u1880-\\u18AA\\u18B0-\\u18F5\\u1900-\\u191E\\u1920-\\u192B\\u1930-\\u193B\\u1946-\\u196D\\u1970-\\u1974\\u1980-\\u19AB\\u19B0-\\u19C9\\u19D0-\\u19D9\\u1A00-\\u1A1B\\u1A20-\\u1A5E\\u1A60-\\u1A7C\\u1A7F-\\u1A89\\u1A90-\\u1A99\\u1AA7\\u1AB0-\\u1ABD\\u1B00-\\u1B4B\\u1B50-\\u1B59\\u1B6B-\\u1B73\\u1B80-\\u1BF3\\u1C00-\\u1C37\\u1C40-\\u1C49\\u1C4D-\\u1C7D\\u1CD0-\\u1CD2\\u1CD4-\\u1CF6\\u1CF8\\u1CF9\\u1D00-\\u1DF5\\u1DFC-\\u1F15\\u1F18-\\u1F1D\\u1F20-\\u1F45\\u1F48-\\u1F4D\\u1F50-\\u1F57\\u1F59\\u1F5B\\u1F5D\\u1F5F-\\u1F7D\\u1F80-\\u1FB4\\u1FB6-\\u1FBC\\u1FBE\\u1FC2-\\u1FC4\\u1FC6-\\u1FCC\\u1FD0-\\u1FD3\\u1FD6-\\u1FDB\\u1FE0-\\u1FEC\\u1FF2-\\u1FF4\\u1FF6-\\u1FFC\\u200C\\u200D\\u203F\\u2040\\u2054\\u2071\\u207F\\u2090-\\u209C\\u20D0-\\u20DC\\u20E1\\u20E5-\\u20F0\\u2102\\u2107\\u210A-\\u2113\\u2115\\u2119-\\u211D\\u2124\\u2126\\u2128\\u212A-\\u212D\\u212F-\\u2139\\u213C-\\u213F\\u2145-\\u2149\\u214E\\u2160-\\u2188\\u2C00-\\u2C2E\\u2C30-\\u2C5E\\u2C60-\\u2CE4\\u2CEB-\\u2CF3\\u2D00-\\u2D25\\u2D27\\u2D2D\\u2D30-\\u2D67\\u2D6F\\u2D7F-\\u2D96\\u2DA0-\\u2DA6\\u2DA8-\\u2DAE\\u2DB0-\\u2DB6\\u2DB8-\\u2DBE\\u2DC0-\\u2DC6\\u2DC8-\\u2DCE\\u2DD0-\\u2DD6\\u2DD8-\\u2DDE\\u2DE0-\\u2DFF\\u2E2F\\u3005-\\u3007\\u3021-\\u302F\\u3031-\\u3035\\u3038-\\u303C\\u3041-\\u3096\\u3099\\u309A\\u309D-\\u309F\\u30A1-\\u30FA\\u30FC-\\u30FF\\u3105-\\u312D\\u3131-\\u318E\\u31A0-\\u31BA\\u31F0-\\u31FF\\u3400-\\u4DB5\\u4E00-\\u9FCC\\uA000-\\uA48C\\uA4D0-\\uA4FD\\uA500-\\uA60C\\uA610-\\uA62B\\uA640-\\uA66F\\uA674-\\uA67D\\uA67F-\\uA69D\\uA69F-\\uA6F1\\uA717-\\uA71F\\uA722-\\uA788\\uA78B-\\uA78E\\uA790-\\uA7AD\\uA7B0\\uA7B1\\uA7F7-\\uA827\\uA840-\\uA873\\uA880-\\uA8C4\\uA8D0-\\uA8D9\\uA8E0-\\uA8F7\\uA8FB\\uA900-\\uA92D\\uA930-\\uA953\\uA960-\\uA97C\\uA980-\\uA9C0\\uA9CF-\\uA9D9\\uA9E0-\\uA9FE\\uAA00-\\uAA36\\uAA40-\\uAA4D\\uAA50-\\uAA59\\uAA60-\\uAA76\\uAA7A-\\uAAC2\\uAADB-\\uAADD\\uAAE0-\\uAAEF\\uAAF2-\\uAAF6\\uAB01-\\uAB06\\uAB09-\\uAB0E\\uAB11-\\uAB16\\uAB20-\\uAB26\\uAB28-\\uAB2E\\uAB30-\\uAB5A\\uAB5C-\\uAB5F\\uAB64\\uAB65\\uABC0-\\uABEA\\uABEC\\uABED\\uABF0-\\uABF9\\uAC00-\\uD7A3\\uD7B0-\\uD7C6\\uD7CB-\\uD7FB\\uF900-\\uFA6D\\uFA70-\\uFAD9\\uFB00-\\uFB06\\uFB13-\\uFB17\\uFB1D-\\uFB28\\uFB2A-\\uFB36\\uFB38-\\uFB3C\\uFB3E\\uFB40\\uFB41\\uFB43\\uFB44\\uFB46-\\uFBB1\\uFBD3-\\uFD3D\\uFD50-\\uFD8F\\uFD92-\\uFDC7\\uFDF0-\\uFDFB\\uFE00-\\uFE0F\\uFE20-\\uFE2D\\uFE33\\uFE34\\uFE4D-\\uFE4F\\uFE70-\\uFE74\\uFE76-\\uFEFC\\uFF10-\\uFF19\\uFF21-\\uFF3A\\uFF3F\\uFF41-\\uFF5A\\uFF66-\\uFFBE\\uFFC2-\\uFFC7\\uFFCA-\\uFFCF\\uFFD2-\\uFFD7\\uFFDA-\\uFFDC])*$/;if(n.length>=1&&t.test(n))return}catch(t){throw new P(t.message)}if(n.indexOf(\" \")>=0)throw new P(\"The keypath argument contains an invalid key path (no spaces allowed).\")}if(Array.isArray(n)&&n.length>0){if(e)throw new P(\"The keypath argument contains an invalid key path (nested arrays).\");for(let t of n)ye(t,\"array\");return}else if(typeof n==\"string\"&&n.indexOf(\".\")>=0){n=n.split(\".\");for(let t of n)ye(t,\"string\");return}throw new P},ae=ye;var E=n=>{if(n._rawObjectStore.deleted)throw new d;if(n.transaction._state!==\"active\")throw new F},We=(n,e,t)=>{if(E(n),n.transaction.mode===\"readonly\")throw new I;if(n.keyPath!==null&&t!==void 0)throw new w;let r=ne(e,n.transaction);if(n.keyPath!==null){let u=q(n.keyPath,r);if(u.type===\"found\")f(u.key);else if(n._rawObjectStore.keyGenerator){if(!ze(n.keyPath,r))throw new w}else throw new w}if(n.keyPath===null&&n._rawObjectStore.keyGenerator===null&&t===void 0)throw new w;return t!==void 0&&(t=f(t)),{key:t,value:r}},be=class{_indexesCache=new Map;constructor(e,t){this._rawObjectStore=t,this._name=t.name,this.keyPath=oe(t.keyPath),this.autoIncrement=t.autoIncrement,this.transaction=e,this.indexNames=new _(...Array.from(t.rawIndexes.keys()).sort())}get name(){return this._name}set name(e){let t=this.transaction;if(!t.db._runningVersionchangeTransaction)throw t._state===\"active\"?new d:new F;if(E(this),e=String(e),e===this._name)return;if(this._rawObjectStore.rawDatabase.rawObjectStores.has(e))throw new b;let r=this._name,u=[...t.db.objectStoreNames];this._name=e,this._rawObjectStore.name=e,this.transaction._objectStoresCache.delete(r),this.transaction._objectStoresCache.set(e,this),this._rawObjectStore.rawDatabase.rawObjectStores.delete(r),this._rawObjectStore.rawDatabase.rawObjectStores.set(e,this._rawObjectStore),t.db.objectStoreNames=new _(...Array.from(this._rawObjectStore.rawDatabase.rawObjectStores.keys()).filter(i=>{let o=this._rawObjectStore.rawDatabase.rawObjectStores.get(i);return o&&!o.deleted}).sort());let s=new Set(t._scope),a=[...t.objectStoreNames];this.transaction._scope.delete(r),t._scope.add(e),t.objectStoreNames=new _(...Array.from(t._scope).sort()),this.transaction._createdObjectStores.has(this._rawObjectStore)||t._rollbackLog.push(()=>{this._name=r,this._rawObjectStore.name=r,this.transaction._objectStoresCache.delete(e),this.transaction._objectStoresCache.set(r,this),this._rawObjectStore.rawDatabase.rawObjectStores.delete(e),this._rawObjectStore.rawDatabase.rawObjectStores.set(r,this._rawObjectStore),t.db.objectStoreNames=new _(...u),t._scope=s,t.objectStoreNames=new _(...a)})}put(e,t){if(arguments.length===0)throw new TypeError;let r=We(this,e,t);return this.transaction._execRequestAsync({operation:this._rawObjectStore.storeRecord.bind(this._rawObjectStore,r,!1,this.transaction._rollbackLog),source:this})}add(e,t){if(arguments.length===0)throw new TypeError;let r=We(this,e,t);return this.transaction._execRequestAsync({operation:this._rawObjectStore.storeRecord.bind(this._rawObjectStore,r,!0,this.transaction._rollbackLog),source:this})}delete(e){if(arguments.length===0)throw new TypeError;if(E(this),this.transaction.mode===\"readonly\")throw new I;return e instanceof l||(e=f(e)),this.transaction._execRequestAsync({operation:this._rawObjectStore.deleteRecord.bind(this._rawObjectStore,e,this.transaction._rollbackLog),source:this})}get(e){if(arguments.length===0)throw new TypeError;return E(this),e instanceof l||(e=f(e)),this.transaction._execRequestAsync({operation:this._rawObjectStore.getValue.bind(this._rawObjectStore,e),source:this})}getAll(e,t){let r=z(e,t,arguments.length);E(this);let u=k(r.query);return this.transaction._execRequestAsync({operation:this._rawObjectStore.getAllValues.bind(this._rawObjectStore,u,r.count,r.direction),source:this})}getKey(e){if(arguments.length===0)throw new TypeError;return E(this),e instanceof l||(e=f(e)),this.transaction._execRequestAsync({operation:this._rawObjectStore.getKey.bind(this._rawObjectStore,e),source:this})}getAllKeys(e,t){let r=z(e,t,arguments.length);E(this);let u=k(r.query);return this.transaction._execRequestAsync({operation:this._rawObjectStore.getAllKeys.bind(this._rawObjectStore,u,r.count,r.direction),source:this})}getAllRecords(e){let t,r,u;e!==void 0&&(e.query!==void 0&&(t=e.query),e.count!==void 0&&(r=T(e.count,\"unsigned long\")),e.direction!==void 0&&(u=e.direction)),E(this);let s=k(t);return this.transaction._execRequestAsync({operation:this._rawObjectStore.getAllRecords.bind(this._rawObjectStore,s,r,u),source:this})}clear(){if(E(this),this.transaction.mode===\"readonly\")throw new I;return this.transaction._execRequestAsync({operation:this._rawObjectStore.clear.bind(this._rawObjectStore,this.transaction._rollbackLog),source:this})}openCursor(e,t){E(this),e===null&&(e=void 0),e!==void 0&&!(e instanceof l)&&(e=l.only(f(e)));let r=new g;r.source=this,r.transaction=this.transaction;let u=new L(this,e,t,r);return this.transaction._execRequestAsync({operation:u._iterate.bind(u),request:r,source:this})}openKeyCursor(e,t){E(this),e===null&&(e=void 0),e!==void 0&&!(e instanceof l)&&(e=l.only(f(e)));let r=new g;r.source=this,r.transaction=this.transaction;let u=new O(this,e,t,r,!0);return this.transaction._execRequestAsync({operation:u._iterate.bind(u),request:r,source:this})}createIndex(e,t,r={}){if(arguments.length<2)throw new TypeError;let u=r.multiEntry!==void 0?r.multiEntry:!1,s=r.unique!==void 0?r.unique:!1;if(this.transaction.mode!==\"versionchange\")throw new d;if(E(this),this.indexNames.contains(e))throw new b;if(ae(t),Array.isArray(t)&&u)throw new j;let a=[...this.indexNames],i=new Ue(this._rawObjectStore,e,t,u,s);return this.indexNames._push(e),this.indexNames._sort(),this.transaction._createdIndexes.add(i),this._rawObjectStore.rawIndexes.set(e,i),i.initialize(this.transaction),this.transaction._rollbackLog.push(()=>{i.deleted=!0,this.indexNames=new _(...a),this._rawObjectStore.rawIndexes.delete(i.name)}),new U(this,i)}index(e){if(arguments.length===0)throw new TypeError;if(this._rawObjectStore.deleted||this.transaction._state===\"finished\")throw new d;let t=this._indexesCache.get(e);if(t!==void 0)return t;let r=this._rawObjectStore.rawIndexes.get(e);if(!this.indexNames.contains(e)||r===void 0)throw new x;let u=new U(this,r);return this._indexesCache.set(e,u),u}deleteIndex(e){if(arguments.length===0)throw new TypeError;if(this.transaction.mode!==\"versionchange\")throw new d;E(this);let t=this._rawObjectStore.rawIndexes.get(e);if(t===void 0)throw new x;this.transaction._rollbackLog.push(()=>{t.deleted=!1,this._rawObjectStore.rawIndexes.set(t.name,t),this.indexNames._push(t.name),this.indexNames._sort()}),this.indexNames=new _(...Array.from(this.indexNames).filter(r=>r!==e)),t.deleted=!0,this.transaction._execRequestAsync({operation:()=>{let r=this._rawObjectStore.rawIndexes.get(e);t===r&&this._rawObjectStore.rawIndexes.delete(e)},source:this})}count(e){return E(this),e===null&&(e=void 0),e!==void 0&&!(e instanceof l)&&(e=l.only(f(e))),this.transaction._execRequestAsync({operation:()=>this._rawObjectStore.count(e),source:this})}get[Symbol.toStringTag](){return\"IDBObjectStore\"}},B=be;var Be=class{eventPath=[];NONE=0;CAPTURING_PHASE=1;AT_TARGET=2;BUBBLING_PHASE=3;propagationStopped=!1;immediatePropagationStopped=!1;canceled=!1;initialized=!0;dispatched=!1;target=null;currentTarget=null;eventPhase=0;defaultPrevented=!1;isTrusted=!1;timeStamp=Date.now();constructor(e,t={}){this.type=e,this.bubbles=t.bubbles!==void 0?t.bubbles:!1,this.cancelable=t.cancelable!==void 0?t.cancelable:!1}preventDefault(){this.cancelable&&(this.canceled=!0)}stopPropagation(){this.propagationStopped=!0}stopImmediatePropagation(){this.propagationStopped=!0,this.immediatePropagationStopped=!0}},C=Be;function ht(){if(typeof navigator<\"u\"&&/jsdom/.test(navigator.userAgent)){let n=Node.constructor;return new n(\"return setImmediate\")()}else return}var At=typeof scheduler<\"u\"&&(n=>scheduler.postTask(n)),pt=n=>setTimeout(n,0),m=n=>{(globalThis.setImmediate||ht()||At||pt)(n)};var wt=[\"error\",\"abort\",\"complete\"],ge=class extends G{_state=\"active\";_started=!1;_rollbackLog=[];_objectStoresCache=new Map;_openRequest=null;error=null;onabort=null;oncomplete=null;onerror=null;_prioritizedListeners=new Map;_requests=[];_createdIndexes=new Set;_createdObjectStores=new Set;constructor(e,t,r,u){super(),this._scope=new Set(e),this.mode=t,this.durability=r,this.db=u,this.objectStoreNames=new _(...Array.from(this._scope).sort());for(let s of wt)this.addEventListener(s,()=>{this._prioritizedListeners.get(s)?.()})}_abort(e){for(let t of this._rollbackLog.reverse())t();if(e!==null){let t=new DOMException(void 0,e);this.error=t}for(let{request:t}of this._requests)t.readyState!==\"done\"&&(t.readyState=\"done\",t.source&&m(()=>{t.result=void 0,t.error=new V;let r=new C(\"error\",{bubbles:!0,cancelable:!0});r.eventPath=[this.db,this];try{t.dispatchEvent(r)}catch{this._state===\"active\"&&this._abort(\"AbortError\")}}));m(()=>{let t=this.mode===\"versionchange\";t&&(this.db._rawDatabase.connections=this.db._rawDatabase.connections.filter(u=>!u._rawDatabase.transactions.includes(this)));let r=new C(\"abort\",{bubbles:!0,cancelable:!1});if(r.eventPath=[this.db],this.dispatchEvent(r),t){let u=this._openRequest;u.transaction=null,u.result=void 0}}),this._markFinished()}abort(){if(this._state===\"committing\"||this._state===\"finished\")throw new d;this._state=\"active\",this._abort(null)}objectStore(e){if(this._state!==\"active\")throw new d;let t=this._objectStoresCache.get(e);if(t!==void 0)return t;let r=this.db._rawDatabase.rawObjectStores.get(e);if(!this._scope.has(e)||r===void 0)throw new x;let u=new B(this,r);return this._objectStoresCache.set(e,u),u}_execRequestAsync(e){let t=e.source,r=e.operation,u=Object.hasOwn(e,\"request\")?e.request:null;if(this._state!==\"active\")throw new F;return u||(t?(u=new g,u.source=t,u.transaction=t.transaction):u=new g),this._requests.push({operation:r,request:u}),u}_start(){this._started=!0;let e,t;for(;this._requests.length>0;){let r=this._requests.shift();if(r&&r.request.readyState!==\"done\"){t=r.request,e=r.operation;break}}if(t&&e){if(!t.source)e();else{let r,u;try{let s=e();t.readyState=\"done\",t.result=s,t.error=void 0,this._state===\"inactive\"&&(this._state=\"active\"),u=new C(\"success\",{bubbles:!1,cancelable:!1})}catch(s){t.readyState=\"done\",t.result=void 0,t.error=s,this._state===\"inactive\"&&(this._state=\"active\"),u=new C(\"error\",{bubbles:!0,cancelable:!0}),r=this._abort.bind(this,s.name)}try{u.eventPath=[this.db,this],t.dispatchEvent(u)}catch{this._state===\"active\"&&(this._abort(\"AbortError\"),r=void 0)}u.canceled||r&&r()}m(this._start.bind(this));return}if(this._state!==\"finished\"&&(this._markFinished(),!this.error)){let r=new C(\"complete\");this.dispatchEvent(r)}}_markFinished(){this._state=\"finished\",m(()=>{let{transactions:e}=this.db._rawDatabase,t=e.indexOf(this);t!==-1&&e.splice(t,1)})}commit(){if(this._state!==\"active\")throw new d;this._state=\"committing\"}get[Symbol.toStringTag](){return\"IDBTransaction\"}},Q=ge;var $e=9007199254740992,Ee=class{num=0;next(){if(this.num>=$e)throw new b;return this.num+=1,this.num}setIfLarger(e){let t=Math.floor(Math.min(e,$e))-1;t>=this.num&&(this.num=t+1)}},He=Ee;var Ce=class{deleted=!1;records=new ie(!0);rawIndexes=new Map;constructor(e,t,r,u){this.rawDatabase=e,this.keyGenerator=u===!0?new He:null,this.deleted=!1,this.name=t,this.keyPath=r,this.autoIncrement=u}getKey(e){let t=this.records.get(e);return t!==void 0?structuredClone(t.key):void 0}getAllKeys(e,t,r){(t===void 0||t===0)&&(t=1/0);let u=[];for(let s of this.records.values(e,r))if(u.push(structuredClone(s.key)),u.length>=t)break;return u}getValue(e){let t=this.records.get(e);return t!==void 0?structuredClone(t.value):void 0}getAllValues(e,t,r){(t===void 0||t===0)&&(t=1/0);let u=[];for(let s of this.records.values(e,r))if(u.push(structuredClone(s.value)),u.length>=t)break;return u}getAllRecords(e,t,r){(t===void 0||t===0)&&(t=1/0);let u=[];for(let s of this.records.values(e,r))if(u.push(new Y(structuredClone(s.key),structuredClone(s.key),structuredClone(s.value))),u.length>=t)break;return u}storeRecord(e,t,r){if(this.keyPath!==null){let o=q(this.keyPath,e.value).key;o!==void 0&&(e.key=f(o))}let u=[];if(this.keyGenerator!==null&&e.key===void 0){let o=!1,c=this.keyGenerator.num,A=()=>{o||(o=!0,this.keyGenerator&&(this.keyGenerator.num=c))};if(u.push(A),r&&r.push(A),e.key=this.keyGenerator.next(),this.keyPath!==null){if(Array.isArray(this.keyPath))throw new Error(\"Cannot have an array key path in an object store with a key generator\");let p=this.keyPath,y=e.value,D,K=0;for(;K>=0;){if(typeof y!=\"object\")throw new w;K=p.indexOf(\".\"),K>=0&&(D=p.slice(0,K),p=p.slice(K+1),Object.hasOwn(y,D)||Object.defineProperty(y,D,{configurable:!0,enumerable:!0,writable:!0,value:{}}),y=y[D])}D=p,Object.defineProperty(y,D,{configurable:!0,enumerable:!0,writable:!0,value:e.key})}}else this.keyGenerator!==null&&typeof e.key==\"number\"&&this.keyGenerator.setIfLarger(e.key);let s=this.records.put(e,t),a=!1,i=()=>{a||(a=!0,s?this.storeRecord(s,!1):this.deleteRecord(e.key))};if(u.push(i),r&&r.push(i),s)for(let o of this.rawIndexes.values())o.deleteRecord(s);try{for(let o of this.rawIndexes.values())o.initialized&&o.storeRecord(e)}catch(o){if(o.name===\"ConstraintError\")for(let c of u)c();throw o}return e.key}deleteRecord(e,t){let r=this.records.delete(e);if(t)for(let u of r)t.push(()=>{this.storeRecord(u,!0)});for(let u of this.rawIndexes.values())for(let s of r)u.deleteRecord(s)}clear(e){let t=this.records.clear();if(e)for(let r of t)e.push(()=>{this.storeRecord(r,!0)});for(let r of this.rawIndexes.values())r.records.clear()}count(e){if(e===void 0||e.lower===void 0&&e.upper===void 0)return this.records.size();let t=0;for(let r of this.records.values(e))t+=1;return t}},Ye=Ce;var Qe=(n,e=!1)=>{if(n._closePending=!0,n._rawDatabase.transactions.every(r=>r._state===\"finished\")){if(n._closed=!0,n._rawDatabase.connections=n._rawDatabase.connections.filter(r=>n!==r),e){let r=new C(\"close\",{bubbles:!1,cancelable:!1});r.eventPath=[],n.dispatchEvent(r)}}else m(()=>{Qe(n,e)})},xe=Qe;var Xe=n=>{let e;if(n._runningVersionchangeTransaction&&(e=n._rawDatabase.transactions.findLast(t=>t.mode===\"versionchange\")),!e)throw new d;if(e._state!==\"active\")throw new F;return e},Se=class extends G{_closePending=!1;_closed=!1;_runningVersionchangeTransaction=!1;constructor(e){super(),this._rawDatabase=e,this._rawDatabase.connections.push(this),this.name=e.name,this.version=e.version,this.objectStoreNames=new _(...Array.from(e.rawObjectStores.keys()).sort())}createObjectStore(e,t={}){if(e===void 0)throw new TypeError;let r=Xe(this),u=t!==null&&t.keyPath!==void 0?t.keyPath:null,s=t!==null&&t.autoIncrement!==void 0?t.autoIncrement:!1;if(u!==null&&ae(u),this._rawDatabase.rawObjectStores.has(e))throw new b;if(s&&(u===\"\"||Array.isArray(u)))throw new j;let a=[...this.objectStoreNames],i=[...r.objectStoreNames],o=new Ye(this._rawDatabase,e,u,s);return this.objectStoreNames._push(e),this.objectStoreNames._sort(),r._scope.add(e),r._createdObjectStores.add(o),this._rawDatabase.rawObjectStores.set(e,o),r.objectStoreNames=new _(...this.objectStoreNames),r._rollbackLog.push(()=>{o.deleted=!0,this.objectStoreNames=new _(...a),r.objectStoreNames=new _(...i),r._scope.delete(o.name),this._rawDatabase.rawObjectStores.delete(o.name)}),r.objectStore(e)}deleteObjectStore(e){if(e===void 0)throw new TypeError;let t=Xe(this),r=this._rawDatabase.rawObjectStores.get(e);if(r===void 0)throw new x;this.objectStoreNames=new _(...Array.from(this.objectStoreNames).filter(a=>a!==e)),t.objectStoreNames=new _(...this.objectStoreNames);let u=t._objectStoresCache.get(e),s;u&&(s=[...u.indexNames],u.indexNames=new _),t._rollbackLog.push(()=>{r.deleted=!1,this._rawDatabase.rawObjectStores.set(r.name,r),this.objectStoreNames._push(r.name),t.objectStoreNames._push(r.name),this.objectStoreNames._sort(),u&&s&&(u.indexNames=new _(...s))}),r.deleted=!0,this._rawDatabase.rawObjectStores.delete(e),t._objectStoresCache.delete(e)}transaction(e,t,r){let u=typeof e==\"object\"&&e!==null&&e[Symbol.iterator]!=null?Array.from(e,i=>`${i}`):[`${e}`];if(t=t!==void 0?t:\"readonly\",t!==\"readonly\"&&t!==\"readwrite\"&&t!==\"versionchange\")throw new TypeError(\"Invalid mode: \"+t);if(this._rawDatabase.transactions.some(i=>i._state===\"active\"&&i.mode===\"versionchange\"&&i.db===this))throw new d;if(this._closePending)throw new d;for(let i of u)if(!this.objectStoreNames.contains(i))throw new x(\"No objectStore named \"+i+\" in this database\");if(u.length===0)throw new j;if(t!==\"readonly\"&&t!==\"readwrite\")throw new TypeError(\"Invalid mode: \"+t);let a=r?.durability??\"default\";if(a!==\"default\"&&a!==\"strict\"&&a!==\"relaxed\")throw new TypeError(`'${a}' (value of 'durability' member of IDBTransactionOptions) is not a valid value for enumeration IDBTransactionDurability`);return this._createTransaction(u,t,a)}_createTransaction(e,t,r){let u=new Q(e,t,r,this);return this._rawDatabase.transactions.push(u),this._rawDatabase.processTransactions(),u}close(){xe(this)}get[Symbol.toStringTag](){return\"IDBDatabase\"}},X=Se;var ve=class extends g{onupgradeneeded=null;onblocked=null;get[Symbol.toStringTag](){return\"IDBOpenDBRequest\"}},$=ve;var je=class extends C{constructor(e,t={}){super(e),this.newVersion=t.newVersion!==void 0?t.newVersion:null,this.oldVersion=t.oldVersion!==void 0?t.oldVersion:0}get[Symbol.toStringTag](){return\"IDBVersionChangeEvent\"}},v=je;function Ie(n,e){return\"intersection\"in n?n.intersection(e):new Set([...n].filter(t=>e.has(t)))}var Oe=class{transactions=[];rawObjectStores=new Map;connections=[];constructor(e,t){this.name=e,this.version=t,this.processTransactions=this.processTransactions.bind(this)}processTransactions(){m(()=>{let e=this.transactions.filter(u=>u._started&&u._state!==\"finished\"),t=this.transactions.filter(u=>!u._started&&u._state!==\"finished\"),r=t.find((u,s)=>e.some(o=>!(u.mode===\"readonly\"&&o.mode===\"readonly\")&&Ie(o._scope,u._scope).size>0)?!1:!t.slice(0,s).some(o=>Ie(o._scope,u._scope).size>0));r&&(r.addEventListener(\"complete\",this.processTransactions),r.addEventListener(\"abort\",this.processTransactions),r._start())})}},Ze=Oe;function ce(n,e,t){if(n<e)throw new TypeError(`${t}: At least ${e} ${e===1?\"argument\":\"arguments\"} required, but only ${arguments.length} passed`)}var Je=(n,e,t)=>{let r=n.get(e)??Promise.resolve();n.set(e,r.then(t))},et=(n,e,t,r)=>{if(t.some(s=>!s._closed&&!s._closePending)){m(()=>et(n,e,t,r));return}n.delete(e),r(null)},mt=(n,e,t,r,u)=>{Je(e,t,()=>new Promise(a=>{let i=n.get(t),o=i!==void 0?i.version:0,c=A=>{try{A?u(A):u(null,o)}finally{a()}};try{let A=n.get(t);if(A===void 0){c(null);return}let p=A.connections.filter(y=>!y._closed);for(let y of p)y._closePending||m(()=>{let D=new v(\"versionchange\",{newVersion:null,oldVersion:A.version});y.dispatchEvent(D)});m(()=>{p.some(D=>!D._closed&&!D._closePending)&&m(()=>{let D=new v(\"blocked\",{newVersion:null,oldVersion:A.version});r.dispatchEvent(D)}),et(n,t,p,c)})}catch(A){c(A)}}))},_t=(n,e,t,r)=>{n._runningVersionchangeTransaction=!0;let u=n._oldVersion=n.version,s=n._rawDatabase.connections.filter(a=>n!==a);for(let a of s)!a._closed&&!a._closePending&&m(()=>{let i=new v(\"versionchange\",{newVersion:e,oldVersion:u});a.dispatchEvent(i)});m(()=>{s.some(o=>!o._closed&&!o._closePending)&&m(()=>{let o=new v(\"blocked\",{newVersion:e,oldVersion:u});t.dispatchEvent(o)});let i=()=>{if(s.some(D=>!D._closed&&!D._closePending)){m(i);return}n._rawDatabase.version=e,n.version=e;let c=n._createTransaction(Array.from(n.objectStoreNames),\"versionchange\",\"default\");c._openRequest=t,t.result=n,t.readyState=\"done\",t.transaction=c,c._rollbackLog.push(()=>{n._rawDatabase.version=u,n.version=u}),c._state=\"active\";let A=new v(\"upgradeneeded\",{newVersion:e,oldVersion:u}),p=!1;try{t.dispatchEvent(A)}catch{p=!0}let y=()=>{c._state===\"active\"&&(c._state=\"inactive\",p&&c._abort(\"AbortError\"))};p?y():m(y),c._prioritizedListeners.set(\"error\",()=>{n._runningVersionchangeTransaction=!1,n._oldVersion=void 0}),c._prioritizedListeners.set(\"abort\",()=>{n._runningVersionchangeTransaction=!1,n._oldVersion=void 0,m(()=>{t.transaction=null,r(new V)})}),c._prioritizedListeners.set(\"complete\",()=>{n._runningVersionchangeTransaction=!1,n._oldVersion=void 0,m(()=>{t.transaction=null,n._closePending?r(new V):r(null)})})};i()})},Dt=(n,e,t,r,u,s)=>{Je(e,t,()=>new Promise(i=>{let o=p=>{try{p?s(p):s(null,A)}finally{i()}},c=n.get(t);if(c===void 0&&(c=new Ze(t,0),n.set(t,c)),r===void 0&&(r=c.version!==0?c.version:1),c.version>r)return o(new J);let A=new X(c);c.version<r?_t(A,r,u,p=>{o(p)}):o(null)}))},Te=class{_databases=new Map;_connectionQueues=new Map;cmp(e,t){return ce(arguments.length,2,\"IDBFactory.cmp\"),ue(e,t)}deleteDatabase(e){ce(arguments.length,1,\"IDBFactory.deleteDatabase\");let t=new $;return t.source=null,m(()=>{mt(this._databases,this._connectionQueues,e,t,(r,u)=>{if(r){t.error=new DOMException(r.message,r.name),t.readyState=\"done\";let a=new C(\"error\",{bubbles:!0,cancelable:!0});a.eventPath=[],t.dispatchEvent(a);return}t.result=void 0,t.readyState=\"done\";let s=new v(\"success\",{newVersion:null,oldVersion:u});t.dispatchEvent(s)})}),t}open(e,t){if(ce(arguments.length,1,\"IDBFactory.open\"),arguments.length>1&&t!==void 0&&(t=T(t,\"MAX_SAFE_INTEGER\")),t===0)throw new TypeError(\"Database version cannot be 0\");let r=new $;return r.source=null,m(()=>{Dt(this._databases,this._connectionQueues,e,t,r,(u,s)=>{if(u){r.result=void 0,r.readyState=\"done\",r.error=new DOMException(u.message,u.name);let i=new C(\"error\",{bubbles:!0,cancelable:!0});i.eventPath=[],r.dispatchEvent(i);return}r.result=s,r.readyState=\"done\";let a=new C(\"success\");a.eventPath=[],r.dispatchEvent(a)})}),r}databases(){return Promise.resolve(Array.from(this._databases.entries(),([e,t])=>{let r=t.connections.find(s=>s._runningVersionchangeTransaction),u=r?r._oldVersion:t.version;return{name:e,version:u}}).filter(({version:e})=>e>0))}get[Symbol.toStringTag](){return\"IDBFactory\"}},Z=Te;var Ft=new Z,Re=Ft;var tt={indexedDB:Re,IDBKeyRange:l,IDBFactory:Z,IDBDatabase:X,IDBTransaction:Q,IDBObjectStore:B,IDBIndex:U,IDBCursor:O,IDBCursorWithValue:L,IDBRequest:g,IDBOpenDBRequest:$,IDBVersionChangeEvent:v};for(qe in tt)try{Object.defineProperty(window,qe,{configurable:!0,writable:!0,value:tt[qe]})}catch{}var qe;})();";
  var GAME_CACHE = "(function(){var S={};function K(r){try{return new URL(typeof r===\"string\"?r:r.url,document.baseURI).href}catch(e){return String(r&&r.url||r)}}function C(){this.m=new Map()}C.prototype.match=function(r){var v=this.m.get(K(r));return Promise.resolve(v?v.clone():undefined)};C.prototype.matchAll=function(r){var a=[];this.m.forEach(function(v,k){if(!r||k===K(r))a.push(v.clone())});return Promise.resolve(a)};C.prototype.put=function(r,res){this.m.set(K(r),res.clone());return Promise.resolve()};C.prototype.add=function(r){var t=this;return fetch(r).then(function(res){return t.put(r,res)})};C.prototype.addAll=function(a){var t=this;return Promise.all(a.map(function(r){return t.add(r)})).then(function(){})};C.prototype[\"delete\"]=function(r){return Promise.resolve(this.m[\"delete\"](K(r)))};C.prototype.keys=function(){return Promise.resolve(Array.from(this.m.keys()).map(function(u){return new Request(u)}))};var CS={open:function(n){return Promise.resolve(S[n]||(S[n]=new C()))},has:function(n){return Promise.resolve(n in S)},\"delete\":function(n){var h=n in S;delete S[n];return Promise.resolve(h)},keys:function(){return Promise.resolve(Object.keys(S))},match:function(r){var ks=Object.keys(S),i=0;function nx(){if(i>=ks.length)return Promise.resolve(undefined);return S[ks[i++]].match(r).then(function(v){return v||nx()})}return nx()}};try{Object.defineProperty(window,\"caches\",{configurable:true,get:function(){return CS}})}catch(e){}})();";
  var GAME_CSP = "(function(){var seen={};document.addEventListener(\"securitypolicyviolation\",function(e){var u=String(e.blockedURI||\"\");var h=u;try{h=new URL(u).host}catch(x){}if(seen[h])return;seen[h]=1;try{parent.postMessage({gqcsp:1,host:h,dir:e.effectiveDirective||e.violatedDirective||\"\"},\"*\")}catch(x){}},true)})();";
  function shimSource(saved) {
    return '(function(){' +
      'var mem=' + (saved || '{}') + ',ss={},ck="",T=0;' +
      'function push(){clearTimeout(T);T=setTimeout(function(){try{parent.postMessage({gqsave:1,data:JSON.stringify(mem)},"*")}catch(e){}},400)}' +
      'function mk(m,p){var api={getItem:function(k){k=String(k);return Object.prototype.hasOwnProperty.call(m(),k)?m()[k]:null},setItem:function(k,v){m()[String(k)]=String(v);p&&push()},removeItem:function(k){delete m()[String(k)];p&&push()},clear:function(){var o=m();for(var k in o)delete o[k];p&&push()},key:function(i){return Object.keys(m())[i]||null}};' +
      'return typeof Proxy==="function"?new Proxy(api,{get:function(t,k){if(k==="length")return Object.keys(m()).length;if(k in t)return t[k];return typeof k==="string"?t.getItem(k)===null?undefined:t.getItem(k):undefined},set:function(t,k,v){t.setItem(k,v);return true},deleteProperty:function(t,k){t.removeItem(k);return true},has:function(t,k){return k in t||Object.prototype.hasOwnProperty.call(m(),k)},ownKeys:function(){return Object.keys(m())},getOwnPropertyDescriptor:function(t,k){if(Object.prototype.hasOwnProperty.call(m(),k))return{value:m()[k],enumerable:true,configurable:true,writable:true}}}):api}' +
      'var L=mk(function(){return mem},1),S2=mk(function(){return ss},0);' +
      'try{Object.defineProperty(window,"localStorage",{configurable:true,get:function(){return L}})}catch(e){}' +
      'try{Object.defineProperty(window,"sessionStorage",{configurable:true,get:function(){return S2}})}catch(e){}' +
      'try{Object.defineProperty(document,"cookie",{configurable:true,get:function(){return ck},set:function(v){var kv=String(v).split(";")[0],n=kv.split("=")[0].trim();var parts=ck?ck.split("; ").filter(function(c){return c.split("=")[0]!==n}):[];parts.push(kv.trim());ck=parts.join("; ")}})}catch(e){}' +
      'try{if(window.trustedTypes&&trustedTypes.createPolicy)trustedTypes.createPolicy("default",{createHTML:function(s){return s},createScript:function(s){return s},createScriptURL:function(s){return s}})}catch(e){}' +
      '})();';
  }
  // ---- cheat engine (ported from Sigmund:re). This function runs INSIDE the game's sandbox, before the game's own
  // code, and the player's Cheats drawer talks to it with postMessage. ----
  function cheatAgent() {
    var W2 = window, par = W2.parent;
    var MT = { i32: [4, Int32Array, '4-byte number'], f32: [4, Float32Array, 'Decimal (float)'], f64: [8, Float64Array, 'Decimal (double)'], i16: [2, Int16Array, '2-byte number'], u8: [1, Uint8Array, '1-byte number'] };
    var ANY = ['i32', 'f32', 'f64'], MAX_HITS = 5e6, MAX_SNAP = 256 << 20, MAX_SHOWN = 300;
    var BASE = {}; try { Object.getOwnPropertyNames(W2).forEach(function (k) { BASE[k] = 1; }); } catch (e) {}
    // a controllable clock
    var P = W2.performance, rn = P.now.bind(P), dn = Date.now.bind(Date), st = { s: 1, rb: rn(), vb: rn(), drb: dn(), dvb: dn() };
    function vnow() { return st.vb + (rn() - st.rb) * st.s; }
    function vdate() { return st.dvb + (dn() - st.drb) * st.s; }
    try { P.now = vnow; } catch (e) {}
    try { Date.now = vdate; } catch (e) {}
    var raf = W2.requestAnimationFrame.bind(W2), sto = W2.setTimeout.bind(W2), sin = W2.setInterval.bind(W2);
    W2.requestAnimationFrame = function (cb) { return raf(function () { cb(vnow()); }); };
    W2.setTimeout = function (fn, d) { var a = Array.prototype.slice.call(arguments, 2); return sto.apply(W2, [fn, (+d || 0) / st.s].concat(a)); };
    W2.setInterval = function (fn, d) { var a = Array.prototype.slice.call(arguments, 2); return sin.apply(W2, [fn, (+d || 0) / st.s].concat(a)); };
    // catch WebAssembly memory as the game creates it
    try {
      var WA = W2.WebAssembly, mems = [], OM = WA.Memory;
      var grab = function (r) { try { var ex = (r.instance || r).exports || {}; for (var k in ex) if (ex[k] instanceof OM) mems.push(ex[k]); } catch (e) {} return r; };
      WA.Memory = function (d) { var m = new OM(d); mems.push(m); return m; }; WA.Memory.prototype = OM.prototype;
      var oi = WA.instantiate; WA.instantiate = function () { return oi.apply(this, arguments).then(grab); };
      if (WA.instantiateStreaming) { var os = WA.instantiateStreaming; WA.instantiateStreaming = function () { return os.apply(this, arguments).then(grab); }; }
      var OI = WA.Instance; WA.Instance = function (m, i) { var r = new OI(m, i); grab(r); return r; }; WA.Instance.prototype = OI.prototype;
    } catch (e) {}
    function wins() {
      var out = [];
      (function walk(w, d) { try { void w.document; } catch (e) { return; } out.push(w); if (d < 3) for (var i = 0; i < w.frames.length; i++) walk(w.frames[i], d + 1); })(W2, 0);
      return out;
    }
    function findEmu() { var ws = wins(); for (var i = 0; i < ws.length; i++) { try { if (ws[i].EJS_emulator && ws[i].EJS_emulator.gameManager) return ws[i].EJS_emulator; } catch (e) {} } return null; }
    function findMem() {
      var bufs = [];
      function add(x) { try { var b = x && x.buffer, t = b && Object.prototype.toString.call(b); if ((t === '[object ArrayBuffer]' || t === '[object SharedArrayBuffer]') && b.byteLength > 1 << 20 && bufs.indexOf(b) < 0) bufs.push(b); } catch (e) {} }
      mems.forEach(add);
      wins().forEach(function (w) {
        ['Module', 'unityInstance', 'gameInstance', 'myGameInstance', 'engine', 'instance', 'game', 'wasmMemory', 'HEAPU8'].forEach(function (n) {
          var o; try { o = w[n]; } catch (e) { return; }
          if (!o) return;
          add(o); try { add(o.HEAPU8); add(o.wasmMemory); add(o.Module && o.Module.HEAPU8); add(o.asm && o.asm.memory); add(o.Module && o.Module.asm && o.Module.asm.memory); } catch (e) {}
        });
      });
      return bufs.sort(function (a, b) { return b.byteLength - a.byteLength; })[0] || null;
    }
    function engine() {
      if (findEmu()) return 'Emulated retro game';
      var ws = wins();
      for (var i = 0; i < ws.length; i++) {
        try {
          var w = ws[i];
          if (w.createUnityInstance || w.UnityLoader || w.document.querySelector('#unity-canvas,#unityContainer,#gameContainer')) return 'Unity game';
          if (w.RufflePlayer || w.document.querySelector('ruffle-player,ruffle-embed')) return 'Flash game (Ruffle)';
        } catch (e) {}
      }
      return findMem() ? 'WebAssembly game' : 'JavaScript game';
    }
    function setSpeed(s) {
      var r = rn(), v = vnow(), dr = dn(), dv = vdate(); st.rb = r; st.vb = v; st.drb = dr; st.dvb = dv; st.s = s;
      var emu = findEmu();
      if (emu) try {
        var gm = emu.gameManager;
        if (s > 1 && gm.setFastForwardRatio) { gm.setFastForwardRatio(s); gm.toggleFastForward(1); if (gm.toggleSlowMotion) gm.toggleSlowMotion(0); }
        else if (s < 1 && gm.setSlowMotionRatio) { gm.setSlowMotionRatio(1 / s); gm.toggleSlowMotion(1); if (gm.toggleFastForward) gm.toggleFastForward(0); }
        else { if (gm.toggleFastForward) gm.toggleFastForward(0); if (gm.toggleSlowMotion) gm.toggleSlowMotion(0); }
      } catch (e) {}
    }
    // scanner
    var S = { scan: null, hist: [], list: [], next: 1, cancel: false, codes: [], snap: {} };
    try { for (var si = 0; si < localStorage.length; si++) { var sk = localStorage.key(si); S.snap[sk] = localStorage.getItem(sk); } } catch (e) {}
    function tick() { return new Promise(function (r) { sto(r, 0); }); }
    function cancelled() { var e = new Error('Scan cancelled'); e.cancelled = true; return e; }
    function progress(x) { try { par.postMessage({ gqc: 1, progress: x }, '*'); } catch (e) {} }
    function test(mode, loose, a, b) {
      var eq = loose ? function (v, x) { return x === Math.round(x) ? Math.abs(v - x) < 0.5 : Math.abs(v - x) < 1e-3; } : function (v, x) { return v === x; };
      var lo = Math.min(a, b), hi = Math.max(a, b);
      switch (mode) {
        case 'exact': return function (v) { return eq(v, a); };
        case 'bigger': return function (v) { return v > a; };
        case 'smaller': return function (v) { return v < a; };
        case 'between': return function (v) { return v >= lo && v <= hi; };
        case 'up': return function (v, p) { return v > p; };
        case 'down': return function (v, p) { return v < p; };
        case 'upBy': return function (v, p) { return eq(v - p, a); };
        case 'downBy': return function (v, p) { return eq(p - v, a); };
        case 'changed': return function (v, p) { return v !== p && (v === v || p === p); };
        case 'same': return function (v, p) { return v === p || (v !== v && p !== p); };
      }
      throw new Error('Unknown scan type');
    }
    function memScan(parts, extra) { var o = { kind: 'mem', parts: parts, count: 0, dense: false, capped: false }; parts.forEach(function (p) { o.count += p.count; if (p.dense) o.dense = true; if (p.capped) o.capped = true; }); for (var k in extra) o[k] = extra[k]; return o; }
    async function memFirst(type, mode, a, b, group) {
      var buf = findMem(); if (!buf) throw new Error('No game memory found yet. Wait for the game to finish loading.');
      var mb = Math.round(buf.byteLength / 1048576), types = type === 'any' ? ANY : [type];
      if (mode === 'unknown') {
        if (type === 'any') throw new Error('Pick a value type for an unknown-value scan.');
        if (buf.byteLength > MAX_SNAP) throw new Error('This game uses ' + mb + ' MB of memory, too much to remember. Scan for a value instead.');
        var v0 = new MT[type][1](buf);
        return memScan([{ type: type, dense: true, snap: v0.slice(), mask: null, count: v0.length }], { type: type, mb: mb });
      }
      var parts = [], CH = 1 << 22;
      for (var t = 0; t < types.length; t++) {
        var ty = types[t], view = new MT[ty][1](buf), n = view.length, loose = ty[0] === 'f';
        var hits = new Uint32Array(1 << 16), c = 0;
        var push = function (i) { if (c === hits.length) { var h = new Uint32Array(c * 2); h.set(hits); hits = h; } hits[c++] = i; };
        if (group) {
          var tests = group.map(function (x) { return test('exact', loose, x, x); }), g = group.length;
          for (var s = 0; s < n - g && c < MAX_HITS; s += CH) {
            var e = Math.min(n - g, s + CH);
            for (var i = s; i < e; i++) { if (!tests[0](view[i])) continue; var k = 1; while (k < g && tests[k](view[i + k])) k++; if (k === g) for (k = 0; k < g; k++) push(i + k); }
            progress((t + e / n) / types.length); await tick(); if (S.cancel) throw cancelled();
          }
        } else {
          var tf = test(mode, loose, a, b), fast = mode === 'exact' && !loose;
          for (var s2 = 0; s2 < n && c < MAX_HITS; s2 += CH) {
            var e2 = Math.min(n, s2 + CH);
            for (var i2 = s2; i2 < e2; i2++) { if (fast ? view[i2] !== a : !tf(view[i2])) continue; push(i2); if (c >= MAX_HITS) break; }
            progress((t + e2 / n) / types.length); await tick(); if (S.cancel) throw cancelled();
          }
        }
        hits = hits.slice(0, c);
        var prev = new MT[ty][1](c); for (var j = 0; j < c; j++) prev[j] = view[hits[j]];
        parts.push({ type: ty, hits: hits, prev: prev, count: c, capped: c >= MAX_HITS });
      }
      return memScan(parts, { type: type, mb: mb });
    }
    async function memNext(scan, mode, a, b) {
      var buf = findMem(); if (!buf) throw new Error('The game memory is gone. Did the game reload? Press New scan.');
      var CH = 1 << 22, parts = [];
      for (var t = 0; t < scan.parts.length; t++) {
        var pt = scan.parts[t], T = MT[pt.type][1], view = new T(buf), tf = test(mode, pt.type[0] === 'f', a, b);
        if (pt.dense) {
          var snap = pt.snap, mask = pt.mask, n = Math.min(view.length, snap.length), nmask = new Uint8Array(n), hits = new Uint32Array(1 << 16), c = 0, total = 0;
          for (var s = 0; s < n; s += CH) {
            var e = Math.min(n, s + CH);
            for (var i = s; i < e; i++) {
              if (mask && !mask[i]) continue;
              if (!tf(view[i], snap[i])) continue;
              nmask[i] = 1; total++;
              if (c <= MAX_HITS) { if (c === hits.length) { var h = new Uint32Array(c * 2); h.set(hits); hits = h; } hits[c++] = i; }
            }
            progress((t + e / n) / scan.parts.length); await tick(); if (S.cancel) throw cancelled();
          }
          if (total > MAX_HITS) { parts.push({ type: pt.type, dense: true, snap: view.slice(0, n), mask: nmask, count: total }); continue; }
          hits = hits.slice(0, c);
          var prev = new T(c); for (var j = 0; j < c; j++) prev[j] = view[hits[j]];
          parts.push({ type: pt.type, hits: hits, prev: prev, count: c });
          continue;
        }
        var keep = new Uint32Array(pt.count), np = new T(pt.count), c2 = 0;
        for (var j2 = 0; j2 < pt.count; j2++) {
          var ix = pt.hits[j2]; if (ix >= view.length) continue;
          var v = view[ix];
          if (tf(v, pt.prev[j2])) { keep[c2] = ix; np[c2] = v; c2++; }
          if ((j2 & 0x3fffff) === 0x3fffff) { await tick(); if (S.cancel) throw cancelled(); }
        }
        parts.push({ type: pt.type, hits: keep.slice(0, c2), prev: np.slice(0, c2), count: c2 });
      }
      return memScan(parts, { type: scan.type, mb: scan.mb });
    }
    var SKIP = { window: 1, self: 1, top: 1, parent: 1, frames: 1, opener: 1, globalThis: 1, document: 1, location: 1, navigator: 1, history: 1, screen: 1, performance: 1, localStorage: 1, sessionStorage: 1, indexedDB: 1, caches: 1, crypto: 1, console: 1, WebAssembly: 1 };
    async function varFirst(mode, a, b) {
      var tf = mode === 'unknown' ? function () { return true; } : test(mode, true, a, b);
      var hits = [], seen = new WeakSet(), q = [], nodes = 0, head = 0;
      wins().forEach(function (w) { var ks = []; try { ks = Object.keys(w); } catch (e) {} ks.forEach(function (k) { if (!SKIP[k] && !BASE[k] && k.indexOf('on') !== 0) q.push([w, k, k, 0]); }); });
      while (head < q.length && nodes < 400000 && hits.length < 200000) {
        var it = q[head++], o = it[0], k = it[1], path = it[2], d = it[3]; nodes++;
        var v; try { v = o[k]; } catch (e) { continue; }
        if (typeof v === 'number') { if (tf(v)) hits.push({ o: o, k: k, path: path, prev: v }); continue; }
        if (!v || typeof v !== 'object' || d >= 6 || seen.has(v)) continue;
        seen.add(v);
        try { if (v.nodeType || v.window === v || ArrayBuffer.isView(v) || /ArrayBuffer\]$/.test(Object.prototype.toString.call(v))) continue; } catch (e) { continue; }
        var ks2; try { ks2 = Array.isArray(v) ? (v.length > 5000 ? [] : Object.keys(v)) : Object.keys(v); } catch (e) { continue; }
        ks2.slice(0, 2000).forEach(function (kk) { if (!SKIP[kk]) q.push([v, kk, Array.isArray(v) ? path + '[' + kk + ']' : path + '.' + kk, d + 1]); });
        if ((nodes & 16383) === 0) { progress(Math.min(0.95, nodes / 400000)); await tick(); if (S.cancel) throw cancelled(); }
      }
      return { kind: 'var', type: 'var', hits: hits, count: hits.length, capped: nodes >= 400000 || hits.length >= 200000 };
    }
    function varNext(scan, mode, a, b) {
      var tf = test(mode, true, a, b), hits = [];
      scan.hits.forEach(function (h) { var v; try { v = h.o[h.k]; } catch (e) { return; } if (typeof v === 'number' && tf(v, h.prev)) hits.push({ o: h.o, k: h.k, path: h.path, prev: v }); });
      return { kind: 'var', type: 'var', hits: hits, count: hits.length };
    }
    function partAt(sc, j) { for (var i = 0; i < sc.parts.length; i++) { var p = sc.parts[i]; if (j < p.count) return [p, j]; j -= p.count; } return [sc.parts[0], 0]; }
    function hitEntry(sc, j) { if (sc.kind === 'mem') { var pk = partAt(sc, j); return { kind: 'mem', type: pk[0].type, i: pk[0].hits[pk[1]] }; } var h = sc.hits[j]; return { kind: 'var', type: 'var', o: h.o, k: h.k, path: h.path }; }
    function hitPrev(sc, j) { if (sc.kind === 'mem') { var pk = partAt(sc, j); return pk[0].prev[pk[1]]; } return sc.hits[j].prev; }
    function key(e) { return e.kind === 'mem' ? 'm:' + e.type + ':' + e.i : 'v:' + e.path; }
    function read(e) {
      if (e.kind === 'mem') { var b = findMem(); if (!b) return NaN; var v = new MT[e.type][1](b); return e.i < v.length ? v[e.i] : NaN; }
      try { var x = e.o[e.k]; return typeof x === 'number' ? x : NaN; } catch (er) { return NaN; }
    }
    function write(e, x) {
      if (e.kind === 'mem') { var b = findMem(); if (!b) return; var v = new MT[e.type][1](b); if (e.i < v.length) v[e.i] = x; }
      else try { e.o[e.k] = x; } catch (er) {}
    }
    function addr(e) { return e.kind === 'mem' ? '0x' + (e.i * MT[e.type][0]).toString(16).toUpperCase().padStart(8, '0') : e.path; }
    function fmt(v) { return typeof v !== 'number' || v !== v ? '?' : v === Math.round(v) ? String(v) : String(Math.round(v * 10000) / 10000); }
    function addList(e, name) {
      var k = key(e), item = S.list.filter(function (x) { return key(x) === k; })[0];
      if (!item) { item = { id: S.next++, name: name || 'Value ' + (S.next - 1), frozen: false, fx: 0, kind: e.kind, type: e.type, i: e.i, o: e.o, k: e.k, path: e.path }; S.list.push(item); }
      return item;
    }
    sin(function () { S.list.forEach(function (e) { if (e.frozen) try { write(e, e.fx); } catch (er) {} }); }, 100);
    function applyCodes() {
      var emu = findEmu(); if (!emu) return;
      var gm = emu.gameManager;
      if (gm.resetCheat) gm.resetCheat();
      S.codes.forEach(function (c, i) { gm.setCheat(i, c.on ? 1 : 0, c.code); });
    }
    function view() {
      var sc = S.scan, out = { engine: engine(), mem: 0, speed: st.s, emu: !!findEmu(), codes: S.codes, scan: null };
      var m = findMem(); if (m) out.mem = Math.round(m.byteLength / 1048576);
      if (sc) {
        var rows = [];
        if (!sc.dense && sc.count <= MAX_SHOWN) for (var j = 0; j < sc.count; j++) {
          var e = hitEntry(sc, j), k = key(e);
          rows.push({ j: j, addr: addr(e), type: e.type, now: fmt(read(e)), before: fmt(hitPrev(sc, j)), inList: S.list.some(function (x) { return key(x) === k; }) });
        }
        out.scan = { n: sc.n || 1, kind: sc.kind, type: sc.type, count: sc.count, dense: !!sc.dense, capped: !!sc.capped, rows: rows, undo: S.hist.length > 0 };
      }
      out.list = S.list.map(function (e) { return { id: e.id, name: e.name, addr: addr(e), type: e.kind === 'mem' ? MT[e.type][2] : 'Variable', now: fmt(read(e)), frozen: e.frozen, fx: fmt(e.fx) }; });
      return out;
    }
    function saves() {
      var keys = [];
      try { for (var i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i)); } catch (e) {}
      return keys.map(function (k) { var v = localStorage.getItem(k) || ''; return { k: k, len: v.length, v: v.length > 200000 ? null : v, changed: S.snap[k] === undefined || S.snap[k] !== v }; })
        .sort(function (a, b) { return (b.changed - a.changed) || (a.k < b.k ? -1 : 1); });
    }
    async function handle(m) {
      var a = m.a || {};
      switch (m.op) {
        case 'view': return view();
        case 'speed': setSpeed(+a.s || 1); return view();
        case 'cancel': S.cancel = true; return null;
        case 'first': case 'next':
          var grp = a.mode === 'group' ? String(a.val).split(/[\s,;]+/).filter(Boolean).map(Number) : null;
          var va = grp ? grp[0] : a.val === '' || a.val == null ? NaN : +a.val, vb = a.val2 === '' || a.val2 == null ? NaN : +a.val2;
          if (grp && (grp.length < 2 || grp.some(function (x) { return !isFinite(x); }))) throw new Error('Type two or more numbers, separated by spaces.');
          if (!grp && /^(exact|bigger|smaller|between|upBy|downBy)$/.test(a.mode) && !isFinite(va)) throw new Error('Type the number you see in the game.');
          if (a.mode === 'between' && !isFinite(vb)) throw new Error('Type both ends of the range.');
          S.cancel = false;
          var res;
          if (m.op === 'first') { res = findMem() ? await memFirst(a.type || 'any', a.mode, va, vb, grp) : await varFirst(a.mode, va, vb); res.n = 1; S.hist = []; }
          else { if (!S.scan) throw new Error('Do a first scan.'); res = S.scan.kind === 'mem' ? await memNext(S.scan, a.mode, va, vb) : varNext(S.scan, a.mode, va, vb); res.n = (S.scan.n || 1) + 1; S.hist.push(S.scan); if (S.hist.length > 3) S.hist.shift(); }
          S.scan = res; return view();
        case 'undo': if (S.hist.length) S.scan = S.hist.pop(); return view();
        case 'reset': S.scan = null; S.hist = []; return view();
        case 'add': if (S.scan) addList(hitEntry(S.scan, a.j)); return view();
        case 'bulk':
          if (!S.scan) return view();
          var js = a.js && a.js.length ? a.js : Array.from({ length: Math.min(S.scan.count, MAX_SHOWN) }, function (_, i) { return i; });
          js.forEach(function (j) {
            var e = hitEntry(S.scan, j);
            if (a.how === 'set' || a.how === 'freeze') write(e, +a.v);
            if (a.how === 'add' || a.how === 'freeze') { var it = addList(e); if (a.how === 'freeze') { it.frozen = true; it.fx = +a.v; } }
          });
          return view();
        case 'lset': S.list.forEach(function (e) { if (e.id === a.id) { write(e, +a.v); e.fx = +a.v; } }); return view();
        case 'lfreeze': S.list.forEach(function (e) { if (e.id === a.id) { e.frozen = !!a.on; e.fx = read(e); } }); return view();
        case 'lname': S.list.forEach(function (e) { if (e.id === a.id) e.name = String(a.name).slice(0, 40); }); return view();
        case 'ldel': S.list = S.list.filter(function (e) { return e.id !== a.id; }); return view();
        case 'lclear': S.list = []; return view();
        case 'unfreeze': S.list.forEach(function (e) { e.frozen = false; }); return view();
        case 'saves': return saves();
        case 'sput': localStorage.setItem(a.k, String(a.v)); return saves();
        case 'sdel': localStorage.removeItem(a.k); return saves();
        case 'emuAdd': S.codes.push({ code: String(a.code).trim(), desc: String(a.desc || ''), on: true }); applyCodes(); return view();
        case 'emuOn': if (S.codes[a.i]) S.codes[a.i].on = !!a.on; applyCodes(); return view();
        case 'emuDel': S.codes.splice(a.i, 1); applyCodes(); return view();
      }
      throw new Error('Unknown command');
    }
    W2.addEventListener('message', function (e) {
      if (e.source !== par) return;
      var m = e.data; if (!m || m.gqc !== 1 || !m.op) return;
      handle(m).then(function (r) { par.postMessage({ gqc: 1, id: m.id, r: r }, '*'); },
        function (er) { par.postMessage({ gqc: 1, id: m.id, err: String((er && er.message) || er), cancelled: !!(er && er.cancelled) }, '*'); });
    });
  }
  // The Cheats drawer beside the game. call(op, args) sends a command to cheatAgent inside the game.
  function cheatDrawer(call, restart) {
    var el = E('div', { className: 'gch' }), tabsEl = E('div', { className: 'gcht' }), body = E('div', { className: 'gchb' }), errEl = E('div', { className: 'gche' });
    var eng = E('span', { className: 'gchn' });
    el.appendChild(E('div', { className: 'gchh' }, [icon('bolt', 15), E('b', null, ['Cheats']), eng]));
    el.appendChild(tabsEl); el.appendChild(errEl); el.appendChild(body);
    var T = { tab: 'speed', form: { mode: 'exact', type: 'any', val: '', val2: '' }, picked: {}, busy: false, prog: 0, v: null, saves: null, filter: '', open: {} }, poll = 0;
    var FIRST = [['exact', 'Exact value'], ['group', 'Several numbers in a row'], ['bigger', 'Bigger than'], ['smaller', 'Smaller than'], ['between', 'Between'], ['unknown', 'Unknown initial value']];
    var NEXT = [['exact', 'Exact value'], ['up', 'Increased'], ['down', 'Decreased'], ['changed', 'Changed'], ['same', 'Unchanged'], ['upBy', 'Increased by'], ['downBy', 'Decreased by'], ['bigger', 'Bigger than'], ['smaller', 'Smaller than'], ['between', 'Between']];
    var NEEDS = /^(exact|group|bigger|smaller|between|upBy|downBy)$/;
    var TYPES = [['any', 'Any number'], ['i32', '4-byte number'], ['f32', 'Decimal (float)'], ['f64', 'Decimal (double)'], ['i16', '2-byte number'], ['u8', '1-byte number']];
    function err(msg) { errEl.textContent = msg || ''; errEl.hidden = !msg; if (msg) setTimeout(function () { if (errEl.textContent === msg) { errEl.textContent = ''; errEl.hidden = true; } }, 5000); }
    err('');
    function btn(label, cls, fn, ico) { var b = E('button', { className: 'tchip sm' + (cls ? ' ' + cls : ''), type: 'button' }, [ico ? icon(ico, 13) : null, label]); on(b, 'click', fn); return b; }
    function sel(opts, val, fn) { var s = E('select', { className: 'gchi' }); opts.forEach(function (o) { s.appendChild(E('option', { value: o[0], textContent: o[1] })); }); s.value = val; on(s, 'change', function () { fn(s.value); }); return s; }
    function num(ph, val, fn, text) { var i = E('input', { className: 'gchi', type: text ? 'text' : 'number', placeholder: ph, value: val == null ? '' : val }); i.step = 'any'; on(i, 'input', function () { fn(i.value); }); return i; }
    function go(op, a, after) {
      return call(op, a).then(function (r) { if (op !== 'saves' && op !== 'sput' && op !== 'sdel') T.v = r; else T.saves = r; if (after) after(r); render(); return r; },
        function (e) { if (!/cancel/i.test(e.message)) err(e.message); render(); });
    }
    function scan(next) {
      var f = T.form;
      T.busy = true; T.prog = 0; render();
      go(next ? 'next' : 'first', { mode: f.mode, type: f.type, val: f.val, val2: f.val2 }, function () { T.picked = {}; if (!next) f.mode = 'exact'; })
        .then(function () { T.busy = false; render(); });
    }
    function picked() { return Object.keys(T.picked).map(Number); }
    function render() {
      var v = T.v || {};
      eng.textContent = v.engine ? v.engine + (v.mem ? ' · ' + v.mem + ' MB' : '') : '';
      tabsEl.textContent = '';
      [['speed', 'Speed'], ['scan', 'Scanner'], ['list', 'List' + (v.list && v.list.length ? ' (' + v.list.length + ')' : '')], ['save', 'Save data'], ['emu', 'Codes']].forEach(function (t) {
        var b = E('button', { className: T.tab === t[0] ? 'on' : '', type: 'button', textContent: t[1] });
        on(b, 'click', function () { T.tab = t[0]; if (t[0] === 'save') go('saves'); render(); });
        tabsEl.appendChild(b);
      });
      body.textContent = '';
      if (T.tab === 'speed') {
        var sp = E('div', { className: 'gchrow wrap' });
        [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4].forEach(function (s) { sp.appendChild(btn(s + '×', v.speed === s ? 'on' : '', function () { go('speed', { s: s }); })); });
        var rg = E('input', { type: 'range', min: 0.1, max: 8, step: 0.05, value: v.speed || 1, className: 'gchr' }), out = E('b', null, [(v.speed || 1) + '×']);
        on(rg, 'input', function () { out.textContent = rg.value + '×'; });
        on(rg, 'change', function () { go('speed', { s: +rg.value }); });
        body.appendChild(sp); body.appendChild(E('label', { className: 'gchrow' }, [E('span', null, ['Custom']), rg, out]));
      }
      if (T.tab === 'scan') {
        var s = v.scan, f = T.form, modes = s ? NEXT : FIRST;
        if (!modes.some(function (m) { return m[0] === f.mode; })) f.mode = 'exact';
        var r1 = E('div', { className: 'gchrow' }, [sel(modes, f.mode, function (x) { f.mode = x; render(); })]);
        if (v.mem && !s) r1.appendChild(sel(TYPES, f.type, function (x) { f.type = x; }));
        body.appendChild(r1);
        if (NEEDS.test(f.mode)) {
          var vi = num(f.mode === 'group' ? 'e.g. 90 100 5 58' : f.mode === 'between' ? 'From' : /By$/.test(f.mode) ? 'By how much' : 'Value', f.val, function (x) { f.val = x; }, f.mode === 'group');
          on(vi, 'keydown', function (e) { if (e.key === 'Enter') scan(!!s); });
          var r2 = E('div', { className: 'gchrow' }, [vi]);
          if (f.mode === 'between') r2.appendChild(num('To', f.val2, function (x) { f.val2 = x; }));
          body.appendChild(r2);
          if (!T.busy) setTimeout(function () { try { vi.focus({ preventScroll: true }); } catch (e) {} }, 0);
        }
        if (T.busy) {
          var bar = E('div', { className: 'gchp' }, [E('i')]); bar.firstChild.style.width = Math.round(T.prog * 100) + '%'; T.barEl = bar.firstChild;
          body.appendChild(E('div', { className: 'gchrow' }, [bar, btn('Cancel', '', function () { call('cancel'); })]));
        } else if (s) {
          var und = btn('Undo', '', function () { go('undo'); }); und.disabled = !s.undo;
          body.appendChild(E('div', { className: 'gchrow' }, [btn('Next scan', 'go', function () { scan(true); }), und, btn('New scan', '', function () { T.picked = {}; go('reset'); })]));
        } else body.appendChild(E('div', { className: 'gchrow' }, [btn('First scan', 'go', function () { scan(false); })]));
        if (s) {
          body.appendChild(E('div', { className: 'gchs' }, ['Scan ' + s.n + ': ' + s.count.toLocaleString() + ' result' + (s.count === 1 ? '' : 's') + (s.dense ? ' (remembering every value)' : '') + (s.capped ? ' · stopped early, too many' : '')]));
          if (s.rows.length) {
            var bv = num('Set to', '', function () {});
            var pk = picked();
            body.appendChild(E('div', { className: 'gchrow wrap' }, [
              btn('Add ' + (pk.length || s.rows.length) + ' to List', '', function () { go('bulk', { how: 'add', js: picked() }); }),
              bv, btn('Set', 'go', function () { if (bv.value !== '') go('bulk', { how: 'set', js: picked(), v: +bv.value }); }),
              btn('Freeze', '', function () { if (bv.value !== '') go('bulk', { how: 'freeze', js: picked(), v: +bv.value }); })]));
            var tb = E('div', { className: 'gchtab' }, [E('div', { className: 'gchth' }, [E('span', null, ['Address']), E('span', null, ['Now']), E('span', null, ['Before']), E('span')])]);
            s.rows.forEach(function (r) {
              var cb = E('input', { type: 'checkbox', checked: !!T.picked[r.j] });
              on(cb, 'change', function () { if (cb.checked) T.picked[r.j] = 1; else delete T.picked[r.j]; render(); });
              var add = btn(r.inList ? '✓' : '+', '', function () { go('add', { j: r.j }); }); add.disabled = r.inList;
              tb.appendChild(E('div', { className: 'gchtr' }, [E('label', null, [cb, E('code', null, [r.addr])]), E('span', { className: 'now' }, [r.now]), E('span', null, [r.before + (s.type === 'any' ? ' ' + (r.type === 'i32' ? 'int' : r.type === 'f32' ? 'float' : 'double') : '')]), add]));
            });
            body.appendChild(tb);
          }
        }
      }
      if (T.tab === 'list') {
        var L = v.list || [];
        if (!L.length) body.appendChild(E('div', { className: 'gchs' }, ['Nothing in your List yet']));
        L.forEach(function (e) {
          var nm = E('input', { className: 'gchi gchnm', value: e.name, maxLength: 40 });
          on(nm, 'change', function () { go('lname', { id: e.id, name: nm.value }); });
          var nv = num('New value', '', function () {});
          on(nv, 'keydown', function (ev) { if (ev.key === 'Enter' && nv.value !== '') go('lset', { id: e.id, v: +nv.value }); });
          var fz = E('input', { type: 'checkbox', checked: e.frozen });
          on(fz, 'change', function () { go('lfreeze', { id: e.id, on: fz.checked }); });
          var del = ibtn('x', 'Remove', 'sm'); on(del, 'click', function () { go('ldel', { id: e.id }); });
          body.appendChild(E('div', { className: 'gchit' + (e.frozen ? ' frz' : '') }, [
            E('div', { className: 'gchrow' }, [nm, E('b', { className: 'now' }, [e.now])]),
            E('div', { className: 'gchsub' }, [E('code', null, [e.addr]), E('small', null, [e.type])]),
            E('div', { className: 'gchrow' }, [nv, btn('Set', 'go', function () { if (nv.value !== '') go('lset', { id: e.id, v: +nv.value }); }), E('label', { className: 'gchf' }, [fz, 'Freeze' + (e.frozen ? ' at ' + e.fx : '')]), del])
          ]));
        });
        if (L.length) body.appendChild(E('div', { className: 'gchrow' }, [btn('Clear list', '', function () { go('lclear'); }), L.some(function (e) { return e.frozen; }) ? btn('Unfreeze all', '', function () { go('unfreeze'); }) : null]));
      }
      if (T.tab === 'save') {
        var fl = num('Filter keys', T.filter, function (x) { T.filter = x; renderSaves(); }, true);
        var box = E('div', { className: 'gchsv' });
        body.appendChild(E('div', { className: 'gchrow' }, [fl, btn('Restart game', '', function () { setTimeout(restart, 500); }, 'redo')]));
        body.appendChild(box);
        var renderSaves = function () {
          box.textContent = '';
          var list = (T.saves || []).filter(function (s) { return !T.filter || s.k.toLowerCase().indexOf(T.filter.toLowerCase()) >= 0; });
          if (!list.length) { box.appendChild(E('div', { className: 'gchs' }, [T.saves ? 'No saved game data' : 'Loading…'])); return; }
          list.forEach(function (s) {
            var d = E('details', { className: 'gchsave' }); if (T.open[s.k]) d.open = true;
            on(d, 'toggle', function () { T.open[s.k] = d.open; });
            d.appendChild(E('summary', null, [E('code', null, [s.k]), s.changed ? E('em', null, ['changed']) : null, E('small', null, [s.len.toLocaleString() + ' chars'])]));
            if (s.v == null) d.appendChild(E('div', { className: 'gchs' }, ['Too big to edit here']));
            else {
              var ta = E('textarea', { className: 'gchi', rows: 5, spellcheck: false, value: s.v });
              d.appendChild(ta);
              d.appendChild(E('div', { className: 'gchrow' }, [btn('Save', 'go', function () { go('sput', { k: s.k, v: ta.value }); }), btn('Delete', '', function () { go('sdel', { k: s.k }); })]));
            }
            box.appendChild(d);
          });
        };
        renderSaves();
      }
      if (T.tab === 'emu') {
        if (!v.emu) body.appendChild(E('div', { className: 'gchs' }, [v.engine ? 'Codes are for emulated retro games' : 'Waiting for the game…']));
        else {
          var code = num('Code, e.g. SXIOPO', '', function () {}, true), desc = num('What it does', '', function () {}, true);
          body.appendChild(E('div', { className: 'gchrow' }, [code, desc]));
          body.appendChild(E('div', { className: 'gchrow' }, [btn('Add code', 'go', function () { if (code.value.trim()) go('emuAdd', { code: code.value, desc: desc.value }); })]));
          (v.codes || []).forEach(function (c, i) {
            var cb = E('input', { type: 'checkbox', checked: c.on });
            on(cb, 'change', function () { go('emuOn', { i: i, on: cb.checked }); });
            body.appendChild(E('div', { className: 'gchrow gchcode' }, [E('code', null, [c.code]), E('span', null, [c.desc]), E('label', { className: 'gchf' }, [cb, 'On']), btn('Remove', '', function () { go('emuDel', { i: i }); })]));
          });
        }
      }
    }
    function refresh() { if (!T.busy && el.isConnected && !el.hidden && (T.tab === 'scan' || T.tab === 'list') && !el.contains(root.activeElement)) go('view'); }
    render();
    return {
      el: el,
      show: function () { go('view'); clearInterval(poll); poll = setInterval(refresh, 1200); },
      hide: function () { clearInterval(poll); },
      progress: function (x) { T.prog = x; if (T.barEl) T.barEl.style.width = Math.round(x * 100) + '%'; },
      reset: function () { T.v = null; T.saves = null; T.picked = {}; T.busy = false; render(); }
    };
  }
  function closePlayer() {
    if (!player) return;
    try { if (D.fullscreenElement) D.exitFullscreen(); } catch (e) {}
    player.off(); player.ov.remove(); player = null;
  }
  function playGame(g) {
    closePlayer();
    var rec = (load('lib_recent', []) || []).filter(function (p) { return p !== g.p; }); rec.unshift(g.p); save('lib_recent', rec.slice(0, 40));
    var box = E('div', { className: 'gpf' });
    var spin = E('div', { className: 'gpmsg' }, [E('div', { className: 'gspin' }), E('span', null, ['Loading ' + g.t + '…'])]);
    box.appendChild(spin);
    var rl = ibtn('redo', 'Restart'), fs = ibtn('expand', 'Fill the tab'), cl = ibtn('x', 'Close', 'x'), chb = E('button', { className: 'gpcb', type: 'button' }, [icon('bolt', 14), 'Cheats']);
    tip(chb, 'Speed up the game, change numbers like coins and health, edit save data, or add retro cheat codes.', 'Cheats');
    tip(rl, 'Reload the game from the start. Your saved progress is kept.'); tip(fs, function () { return win.classList.contains('max') ? 'Back to the smaller player.' : 'Make the game fill this whole tab.'; }); tip(cl, 'Close the game.');
    var main = E('div', { className: 'gpmain' }, [box]);
    var win = E('div', { className: 'gpw' }, [E('div', { className: 'gpb' }, [E('span', { className: 'gpt' }, [g.t]), g.pl ? E('span', { className: 'gpp' }, [g.pl]) : null, E('span', { className: 'sp' }), chb, rl, fs, cl]), main]);
    var ov = E('div', { className: 'gp' }, [win]), fr = null, html = null, gone = false, blockedNote = null, drawer = null, calls = {}, callN = 0;
    function call(op, a) {
      return new Promise(function (res, rej) {
        if (!fr || !fr.contentWindow) { rej(new Error('Start the game first.')); return; }
        var id = ++callN; calls[id] = { res: res, rej: rej };
        fr.contentWindow.postMessage({ gqc: 1, id: id, op: op, a: a || {} }, '*');
        setTimeout(function () { if (calls[id]) { delete calls[id]; rej(new Error('The game didn\u2019t answer. It may still be loading.')); } }, op === 'first' || op === 'next' ? 600000 : 8000);
      });
    }
    function restartGame() { if (html) { box.appendChild(spin); mount(); } }
    on(chb, 'click', function () {
      if (!drawer) { drawer = cheatDrawer(call, restartGame); main.appendChild(drawer.el); drawer.el.hidden = true; }
      var open = drawer.el.hidden; drawer.el.hidden = !open; chb.classList.toggle('on', open);
      if (open) drawer.show(); else drawer.hide();
    });
    function fail(text) {
      if (gone) return;
      box.textContent = '';
      var again = E('button', { className: 'btn ghost', type: 'button', textContent: 'Try again' });
      on(again, 'click', function () { box.textContent = ''; box.appendChild(spin); start(); });
      box.appendChild(E('div', { className: 'gpmsg' }, [E('b', null, [text]), again]));
    }
    function mount() {
      if (gone) return;
      var ns = D.querySelector('script[nonce]'), nonce = ns && (ns.nonce || ns.getAttribute('nonce')), na = nonce ? ' nonce="' + String(nonce).replace(/"/g, '') + '"' : '';
      var saved = load(savesKey(g.p), null);
      var safeSaved = typeof saved === 'string' && /^\{/.test(saved) ? saved.replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029') : '{}';
      // the site's script nonce lets the game's scripts run on pages with a strict Content Security Policy
      var doc = '<script' + na + '>' + GAME_CSP + shimSource(safeSaved) + GAME_CACHE + GAME_IDB + '(' + cheatAgent + ')();<\/script>' + (na ? html.replace(/<script\b(?![^>]*\bnonce=)/gi, '<script' + na) : html);
      if (fr) fr.remove();
      fr = E('iframe', { title: g.t });
      fr.setAttribute('sandbox', 'allow-scripts allow-pointer-lock allow-forms allow-modals allow-popups allow-downloads allow-orientation-lock');
      fr.setAttribute('allow', 'autoplay; fullscreen; gamepad');
      on(fr, 'load', function () { spin.remove(); try { fr.focus(); } catch (e) {} if (drawer) { drawer.reset(); if (!drawer.el.hidden) setTimeout(drawer.show, 300); } });
      try { var P = gamePolicy(); fr.srcdoc = P ? P.createHTML(doc) : doc; }
      catch (e) { fail('This site won’t let games run inside it.'); return; }
      box.appendChild(fr);
    }
    function start() {
      if (html) { mount(); return; }
      nativeFetch(rawURL(g.p)).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
        .then(function (t) { html = t; mount(); })
        .catch(function (e) { fail('Couldn’t load ' + g.t + ' (' + (e.message || e) + ').'); });
    }
    function onMsg(e) {
      if (!fr || e.source !== fr.contentWindow) return;
      var m = e.data; if (m && m.gqsave === 1) storeSave(g.p, m.data);
      if (m && m.gqc === 1) {
        if (m.progress != null) { if (drawer) drawer.progress(m.progress); return; }
        var c = calls[m.id]; if (!c) return; delete calls[m.id];
        if (m.err) { var er = new Error(m.err); er.cancelled = m.cancelled; c.rej(er); } else c.res(m.r);
        return;
      }
      if (m && m.gqcsp === 1 && !blockedNote) {
        blockedNote = E('div', { className: 'gpnote' }, [icon('alert', 15), E('span', null, ['This website blocks some of this game\u2019s files' + (m.host ? ' (' + String(m.host).slice(0, 60) + ')' : '') + ', so it may not load here. Games work on most other sites.']), ibtn('x', 'Dismiss', 'sm')]);
        on(blockedNote.lastChild, 'click', function () { blockedNote.remove(); });
        win.insertBefore(blockedNote, box);
      }
    }
    W.addEventListener('message', onMsg);
    on(ov, 'pointerdown', function (e) { if (e.target === ov) closePlayer(); });
    on(ov, 'keydown', function (e) { e.stopPropagation(); if (e.key !== 'Escape') return; if (win.classList.contains('max')) setMax(false); else closePlayer(); });
    on(cl, 'click', closePlayer);
    on(rl, 'click', restartGame);
    function setMax(m) { win.classList.toggle('max', m); ov.classList.toggle('max', m); setIcon(fs, m ? 'shrink' : 'expand'); S.gmax = m; saveS(); try { if (fr) fr.focus(); } catch (e) {} }
    on(fs, 'click', function () { setMax(!win.classList.contains('max')); });
    root.appendChild(ov);
    if (S.gmax) setMax(true);
    player = { ov: ov, off: function () { gone = true; if (drawer) drawer.hide(); W.removeEventListener('message', onMsg); } };
    start();
  }
  function initials(t) { var w = String(t).replace(/[^\w\s]/g, ' ').trim().split(/\s+/); return ((w[0] || '?')[0] + (w[1] ? w[1][0] : '')).toUpperCase(); }
  function buildLibrary(onCount) {
    var el = E('div', { className: 'lib' });
    var q = E('input', { type: 'search', placeholder: 'Search games', spellcheck: false, autocomplete: 'off' });
    q.setAttribute('aria-label', 'Search games');
    var rnd = tchip('shuffle', 'Surprise me', 'Play a random game from the ones shown.');
    var fl = S.libf || 'all', cat = S.libc || '', fbtn = {}, cbtn = {};
    var fbar = E('div', { className: 'lfl' }), cbar = E('div', { className: 'lfl' });
    [['all', 'All'], ['fav', 'Favorites'], ['recent', 'Recent'], ['Web', 'Web'], ['Flash', 'Flash'], ['Retro', 'Retro']].forEach(function (f) {
      var b = tchip(f[0] === 'fav' ? 'star' : f[0] === 'recent' ? 'timer' : null, f[1]);
      on(b, 'click', function () { fl = f[0]; S.libf = fl; saveS(); apply(); });
      fbtn[f[0]] = b; fbar.appendChild(b);
    });
    LIB_CATS.forEach(function (c) {
      var b = tchip(null, c);
      on(b, 'click', function () { cat = cat === c ? '' : c; S.libc = cat; saveS(); apply(); });
      cbtn[c] = b; cbar.appendChild(b);
    });
    var count = E('div', { className: 'lcount' }), grid = E('div', { className: 'lgrid' }), sentinel = E('div', { className: 'lmore' });
    el.appendChild(E('div', { className: 'lsr' }, [E('label', { className: 'lsi' }, [icon('search', 14), q]), rnd]));
    el.appendChild(fbar); el.appendChild(cbar); el.appendChild(count); el.appendChild(grid);
    var shown = [], n = 0, PAGE = 48;
    function favs() { return load('lib_fav', []) || []; }
    function filtered() {
      var L = LIB.list || [], s = q.value.trim().toLowerCase(), words = s.split(/\s+/).filter(Boolean), F = favs(), out;
      if (fl === 'fav') out = L.filter(function (g) { return F.indexOf(g.p) >= 0; });
      else if (fl === 'recent') { var by = {}; L.forEach(function (g) { by[g.p] = g; }); out = (load('lib_recent', []) || []).map(function (p) { return by[p]; }).filter(Boolean); }
      else out = fl === 'all' ? L : L.filter(function (g) { return g.k === fl; });
      if (cat) out = out.filter(function (g) { return (g.g || []).indexOf(cat) >= 0; });
      if (words.length) {
        out = out.filter(function (g) { return words.every(function (w) { return g.q.indexOf(w) >= 0; }); });
        out = out.map(function (g, i) { var t = g.t.toLowerCase(); return { g: g, r: t === s ? 0 : t.indexOf(s) === 0 ? 1 : t.indexOf(s) >= 0 ? 2 : 3, i: i }; })
          .sort(function (a, b) { return a.r - b.r || a.i - b.i; }).map(function (x) { return x.g; });
      }
      return out;
    }
    function card(g) {
      var th = E('div', { className: 'lth' }, [E('span', null, [initials(g.t)])]);
      if (g.i) { var img = E('img', { alt: '', loading: 'lazy', decoding: 'async' }); on(img, 'error', function () { img.remove(); }); on(img, 'load', function () { img.classList.add('in'); }); img.src = rawURL(g.i); th.appendChild(img); }
      var isFav = favs().indexOf(g.p) >= 0;
      var star = E('button', { className: 'lst' + (isFav ? ' on' : ''), type: 'button' }, [icon(isFav ? 'starf' : 'star', 14)]);
      tip(star, 'Add to or remove from your favorites.', 'Favorite');
      th.appendChild(star);
      var c = E('div', { className: 'lc', role: 'button', tabIndex: 0 }, [th, E('b', null, [g.t]), E('small', null, [(g.pl || g.k || '') + (g.g && g.g[0] ? ' · ' + g.g[0] : '')])]);
      c.title = g.t;
      on(star, 'click', function (e) {
        e.stopPropagation();
        var F = favs(), i = F.indexOf(g.p), now = i < 0;
        if (now) F.unshift(g.p); else F.splice(i, 1);
        save('lib_fav', F);
        star.classList.toggle('on', now); setIcon(star, now ? 'starf' : 'star');
        if (fl === 'fav' && !now) apply(true);
      });
      on(c, 'click', function () { playGame(g); });
      on(c, 'keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); playGame(g); } });
      return c;
    }
    function more() { var end = Math.min(shown.length, n + PAGE); for (; n < end; n++) grid.insertBefore(card(shown[n]), sentinel); }
    function msg(text, btn) { grid.textContent = ''; var m = E('div', { className: 'lmsg' }, [text]); if (btn) m.appendChild(btn); grid.appendChild(m); }
    function apply(keepScroll) {
      Object.keys(fbtn).forEach(function (k) { fbtn[k].classList.toggle('on', k === fl); });
      Object.keys(cbtn).forEach(function (k) { cbtn[k].classList.toggle('on', k === cat); });
      if (!LIB.list) return;
      var top = grid.scrollTop;
      shown = filtered(); n = 0; grid.textContent = '';
      count.textContent = shown.length.toLocaleString() + (shown.length === 1 ? ' game' : ' games');
      if (!shown.length) { msg(fl === 'fav' && !q.value && !cat ? 'No favorites yet' : fl === 'recent' && !q.value && !cat ? 'Nothing played yet' : 'No games match'); return; }
      grid.appendChild(sentinel); more();
      if (keepScroll) { while (n < shown.length && grid.scrollHeight < top + grid.clientHeight) more(); grid.scrollTop = top; } else grid.scrollTop = 0;
    }
    if (W.IntersectionObserver) new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) more(); }, { root: grid, rootMargin: '400px' }).observe(sentinel);
    on(grid, 'scroll', function () { if (grid.scrollTop + grid.clientHeight > grid.scrollHeight - 500) more(); });
    var qT = 0;
    on(q, 'input', function () { clearTimeout(qT); qT = setTimeout(function () { apply(); }, 110); });
    on(q, 'keydown', function (e) { if (e.key === 'Enter' && shown.length) { e.preventDefault(); playGame(shown[0]); } });
    on(rnd, 'click', function () {
      if (!LIB.list) return;
      var pool = shown.length ? shown : LIB.list, good = pool.filter(function (g) { return g.c === 'good'; });
      if (good.length >= 5) pool = good;
      playGame(pool[Math.floor(Math.random() * pool.length)]);
    });
    function start() {
      if (LIB.list) { apply(); return; }
      count.textContent = '';
      msg('Loading the library…');
      loadLib().then(function (L) { if (onCount) onCount(L.length); q.placeholder = 'Search ' + L.length.toLocaleString() + ' games'; apply(); })
        .catch(function (e) {
          var again = E('button', { className: 'btn ghost', type: 'button', textContent: 'Try again' });
          on(again, 'click', start);
          msg('Couldn’t load the library (' + (e.message || e) + ').', again);
        });
    }
    apply();
    return { el: el, show: function () { if (!LIB.list || !grid.childElementCount) start(); if (W.matchMedia && W.matchMedia('(pointer:fine)').matches && !q.value) setTimeout(function () { try { q.focus({ preventScroll: true }); } catch (e) {} }, 30); } };
  }

  function buildGames() {
    var el = E('div', { className: 'pane games' }), menu = E('div', { className: 'gmenu' }), cur = null;
    var segL = E('button', { type: 'button' }, [icon('lib', 13), 'Library', E('small')]), segQ = E('button', { type: 'button' }, [icon('game', 13), 'Quick games']);
    var seg = E('div', { className: 'seg' }, [segL, segQ]);
    var lib = buildLibrary(function (n) { segL.lastChild.textContent = n.toLocaleString(); });
    if (LIB.list) segL.lastChild.textContent = LIB.list.length.toLocaleString();
    var GAMES = [
      { id: '2048', name: '2048', art: '#ffc93c', glyph: '2048', make: Game2048, best: function () { var b = load('best_2048', 0); return b ? 'Best ' + b : ''; } },
      { id: 'snake', name: 'Snake', art: '#1fc7b2', icon: 'snake', make: GameSnake, best: function () { var b = load('best_snake', 0); return b ? 'Best ' + b : ''; } },
      { id: 'mines', name: 'Minesweeper', art: '#ff5a36', icon: 'mine', make: GameMines, best: function () { var b = load('best_ms_easy', 0); return b ? 'Best ' + b + ' s' : ''; } },
      { id: 'sprint', name: 'Math Sprint', art: '#b39cff', icon: 'bolt', make: GameSprint, best: function () { var b = load('best_sprint', 0); return b ? 'Best ' + b : ''; } }
    ];
    var made = {};
    function renderMenu() {
      menu.textContent = '';
      GAMES.forEach(function (gm) {
        var art = E('div', { className: 'gart' }); art.style.background = gm.art;
        if (gm.glyph) art.appendChild(E('span', null, [gm.glyph])); else art.appendChild(icon(gm.icon, 34));
        var card = E('button', { className: 'gcm', type: 'button' }, [art, E('b', null, [gm.name]), E('small', null, [gm.best() || ' '])]);
        on(card, 'click', function () { open(gm); });
        menu.appendChild(card);
      });
    }
    function mode(m) {
      S.gmode = m; saveS();
      segL.classList.toggle('on', m === 'lib'); segQ.classList.toggle('on', m === 'quick');
      menu.hidden = m !== 'quick'; lib.el.hidden = m !== 'lib';
      if (m === 'lib') lib.show();
    }
    function open(gm) {
      if (!made[gm.id]) { made[gm.id] = gm.make(); on(made[gm.id].back, 'click', close); }
      cur = made[gm.id]; S.game = gm.id; saveS();
      seg.hidden = true; menu.hidden = true; lib.el.hidden = true;
      if (cur.el.parentNode !== el) el.appendChild(cur.el);
      cur.el.hidden = false; cur.show();
    }
    function close() { if (cur) { cur.hide(); cur.el.hidden = true; } cur = null; S.game = ''; saveS(); renderMenu(); seg.hidden = false; mode('quick'); }
    on(segL, 'click', function () { mode('lib'); });
    on(segQ, 'click', function () { mode('quick'); });
    el.appendChild(seg); el.appendChild(lib.el); el.appendChild(menu); renderMenu();
    var initial = S.game && GAMES.filter(function (g) { return g.id === S.game; })[0];
    var first = true;
    return {
      el: el,
      show: function () {
        if (initial) { var g = initial; initial = null; first = false; open(g); return; }
        if (cur) { cur.show(); return; }
        if (first) { first = false; mode(S.gmode === 'quick' ? 'quick' : 'lib'); } else if (!lib.el.hidden) lib.show();
      },
      hide: function () { if (cur) cur.hide(); }
    };
  }

  setTab(S.tab || 'chat');

  // ---------- themes (the Sigmund:re set) ----------
  function curTheme() { return SG_THEMES.filter(function (t) { return t[0] === S.th; })[0] || SG_THEMES[0]; }
  function themeVars(el) {
    var t = curTheme(), c = t[3], d = !!t[2], acc = (SG_ACCENTS.filter(function (a) { return a[0] === S.acc; })[0] || SG_ACCENTS[0])[1];
    if (S.th === 'gold') acc = '#ffcc33';
    var V = { '--bg': c[0], '--bg3': c[1], '--bg2': c[2], '--hi': c[2], '--fg': c[3], '--line': c[4], '--sh': c[5], '--mut': c[6], '--dots': c[7],
      '--bd': d ? c[4] : 'color-mix(in srgb,' + c[4] + ' 28%,transparent)', '--hov': d ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.06)',
      '--mus': acc, '--ub': 'color-mix(in srgb,' + acc + ' 18%,transparent)', '--ubd': d ? acc : c[4],
      '--ac': d ? acc : 'color-mix(in srgb,' + acc + ' 55%,#000)', '--glow': d ? 'rgba(0,0,0,.6)' : 'rgba(0,0,0,.3)' };
    if (S.th === 'rainbow') V['--mus'] = 'hsl(calc(var(--hue) + 60) 95% 62%)';
    Object.keys(V).forEach(function (k) { el.style.setProperty(k, V[k]); });
    el.classList.remove('dark', 'light'); el.classList.add(d ? 'dark' : 'light');
    el.setAttribute('data-th', S.th);
  }
  var hueT = 0;
  function applyTheme() {
    S.theme = curTheme()[2] ? 'dark' : 'light';
    themeVars(panel);
    clearInterval(hueT);
    if (S.th === 'rainbow') { var h = 0; hueT = setInterval(function () { h = (h + 1) % 360; panel.style.setProperty('--hue', h); tipBox.style.setProperty('--hue', h); }, 28); }
    if (themeUI) themeUI();
    if (typeof redrawGraphs === 'function') redrawGraphs();
  }
  var themeUI;
  function buildThemePicker() {
    var grid = E('div', { className: 'thg' }), accs = E('div', { className: 'thg acc' }), name = E('span', { className: 'thn' });
    SG_THEMES.forEach(function (t) {
      var c = t[3], b = E('button', { className: 'ths', type: 'button' }, [E('i'), E('b')]);
      b.style.background = c[0]; b.firstChild.style.background = c[2]; b.firstChild.style.borderColor = /var\(/.test(c[4]) ? '#ff4fd8' : c[4]; b.lastChild.style.background = c[3];
      if (t[0] === 'rainbow') b.style.background = 'conic-gradient(#ff5a5a,#ffc93c,#b8e05a,#1fc7b2,#57b7ff,#b39cff,#ff8ad8,#ff5a5a)';
      tip(b, t[2] ? 'Dark theme' : 'Light theme', t[1]);
      b._id = t[0];
      on(b, 'click', function () { S.th = t[0]; saveS(); applyTheme(); });
      grid.appendChild(b);
    });
    SG_ACCENTS.forEach(function (a) {
      var b = E('button', { className: 'tha', type: 'button' }); b.style.background = a[1]; b._id = a[0];
      tip(b, 'Accent color', a[0][0].toUpperCase() + a[0].slice(1));
      on(b, 'click', function () { S.acc = a[0]; saveS(); applyTheme(); });
      accs.appendChild(b);
    });
    themeUI = function () {
      Array.prototype.forEach.call(grid.children, function (b) { b.classList.toggle('on', b._id === S.th); });
      Array.prototype.forEach.call(accs.children, function (b) { b.classList.toggle('on', b._id === S.acc); });
      name.textContent = curTheme()[1];
    };
    return E('div', { className: 'thw' }, [E('div', { className: 'lbl' }, ['Theme · ', name]), grid, E('div', { className: 'lbl' }, ['Accent']), accs]);
  }
  applyTheme();

  // ---------- show / hide ----------
  function toggleMin() {
    var m = panel.classList.toggle('min');
    setIcon(minBtn, m ? 'restore' : 'minus');
    minBtn.title = m ? 'Restore' : 'Minimize';
    if (!m) { input.focus(); scrollDown(true); }
  }
  function show() { host.style.display = ''; if (panel.classList.contains('min')) toggleMin(); ensureSize(); input.focus(); }
  function hide() { if (!SOLO) { host.style.display = 'none'; closePlayer(); } }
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
      var allow = tip(E('button', { className: 'btn grad', type: 'button', textContent: 'Allow' }), 'Share this tab so Sigmund can see it. Stays on until you stop it.', 'Share screen');
      var no = tip(E('button', { className: 'btn ghost', type: 'button', textContent: 'Not now' }), 'Don\u2019t share. Sigmund will answer from the page text instead.');
      var card = E('div', { className: 'ask' }, [icon('monitor', 16), E('span', null, ['Sigmund wants to see your screen']), E('span', { className: 'sp' }), no, allow]);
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
    if (fc.name === 'calculate') return Promise.resolve({ response: calcTool(args) });
    if (fc.name === 'graph') return Promise.resolve({ response: graphTool(args, col, before) });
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
      if (im) { c.classList.add('pic'); tip(c, 'Open the screenshot Sigmund looked at.', 'View screenshot'); on(c, 'click', function () { lightbox(im.url); }); }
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
      var deny = tip(E('button', { className: 'btn ghost', type: 'button', textContent: 'Deny' }), 'Block this action. Sigmund won\u2019t try it again unless you ask.');
      var all = tip(E('button', { className: 'btn ghost', type: 'button', textContent: 'Allow all' }), 'Allow every action for the rest of this chat without asking.');
      var ok = tip(E('button', { className: 'btn grad', type: 'button', textContent: 'Allow' }), 'Let Sigmund do just this one action.');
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
      if (isMathia()) { var qa = tip(E('button', { className: 'qa', type: 'button' }, [icon('sigma'), 'Help with this problem']), 'Sigmund reads the MATHia problem on screen and walks you through each answer.'); on(qa, 'click', askMathia); em.appendChild(qa); }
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
        if (p.functionCall) { var ch = toolChip(cur.tools, p.functionCall.name, true); if (p.functionCall.name === 'look_at_screen') cur.look = ch; if (p.functionCall.name === 'graph') graphCard(p.functionCall.args || {}, cur.col, cur.bb); }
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
  var RELAY_MSG = 'This site won\u2019t let the chat reach the AI directly. Click Retry to connect through a small helper window.';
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
      body.tools = [{ functionDeclarations: TOOLS[0].functionDeclarations.filter(function (d) { return /^(look_at_screen|calculate|graph)$/.test(d.name); }) }];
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
    sys = 'You are Sigmund:AI, a friendly study and productivity assistant built into the user\u2019s browser (part of Sigmund, alongside the Sigmund:re game site). If asked who or what you are, say you are Sigmund:AI, running on Google\u2019s Gemini models.' + (sys ? '\n\n' + sys : '');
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
          status.textContent = st === 429 ? 'Rate-limited on ' + (KEYS.length > 1 ? 'all keys' : 'your key') + ', waiting\u2026' : 'The AI is overloaded, retrying\u2026';
          setTimeout(attempt, (st === 429 ? 4000 : 1200) * tries); return;
        }
        if (!rText && (retryable || st === 404 || (st === 400 && /model/i.test(msg))) && mi < models.length - 1) {
          mi++; tries = 0; keyRots = 0; status.textContent = 'Trying ' + models[mi].replace(/^gemini-/, '') + '…'; attempt(); return;
        }
        if (st === 429 && KEYS.length > 1) msg = 'All ' + KEYS.length + ' keys are rate-limited right now. Wait a bit and try again.';
        else if (retryable && st !== 429) msg = 'The AI is overloaded right now' + (KEYS.length > 1 ? ' on all ' + KEYS.length + ' keys' : '') + ' and every model was busy. Try again in a minute.';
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
