// =============================================================================
// tests/test_i18n.js - Tests d'Internationalisation (FR / EN / DE / ES)
// =============================================================================

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const os = require('node:os');

let passed = 0;
let failed = 0;

async function it(desc, fn) {
  try {
    await fn();
    console.log(` [PASS] ${desc}`);
    passed++;
  } catch (err) {
    console.error(` [FAIL] ${desc} : ${err.message}`);
    failed++;
  }
}

console.log('==========================================================');
console.log('   Antigravité - Tests i18n (FR / EN / DE / ES)');
console.log('==========================================================');

const rootDir = path.join(__dirname, '..');

// Minimal HTML + JS key extractor mirroring js/i18n.js behavior cleanly
const HAS_LETTERS_RE = /[A-Za-z\u00C0-\u024F]/;
const IGNORED_TAGS = new Set(['script', 'style', 'noscript', 'svg', 'textarea']);
const TRANSLATABLE_ATTRS = ['placeholder', 'data-placeholder', 'title', 'aria-label', 'alt'];
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", '#x27': "'",
  nbsp: '\u00A0', laquo: '«', raquo: '»', hellip: '…', ndash: '–', mdash: '—',
  rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
  eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë',
  agrave: 'à', acirc: 'â', auml: 'ä', ccedil: 'ç',
  icirc: 'î', iuml: 'ï', ocirc: 'ô', ouml: 'ö', oe: 'œ',
  ugrave: 'ù', ucirc: 'û', uuml: 'ü',
  Eacute: 'É', Egrave: 'È', Ecirc: 'Ê', Agrave: 'À', Acirc: 'Â', Ccedil: 'Ç', Ouml: 'Ö', Uuml: 'Ü',
  rarr: '→', larr: '←', uarr: '↑', darr: '↓', bull: '•', middot: '·', times: '×', copy: '©', reg: '®', deg: '°'
};

function normKey(text) {
  return typeof text === 'string' ? text.replace(/[\r\n\t ]+/g, ' ').trim() : '';
}

function decodeEntities(str) {
  if (!str || !str.includes('&')) return str;
  return str.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z0-9]+);/g, (m, code) => {
    if (code.startsWith('#x') || code.startsWith('#X')) return String.fromCodePoint(parseInt(code.slice(2), 16));
    if (code.startsWith('#')) return String.fromCodePoint(parseInt(code.slice(1), 10));
    return NAMED_ENTITIES[code] !== undefined ? NAMED_ENTITIES[code] : m;
  });
}

function parseAttrs(attrStr) {
  const attrs = {};
  const re = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(attrStr)) !== null) {
    const val = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : ''));
    attrs[m[1].toLowerCase()] = decodeEntities(val);
  }
  return attrs;
}

function extractHtmlEntries(htmlContent) {
  const plainKeys = new Set();
  const htmlKeys = {};
  const stack = [];
  const n = htmlContent.length;
  let i = 0;

  while (i < n) {
    if (htmlContent.startsWith('<!--', i)) {
      const end = htmlContent.indexOf('-->', i + 4);
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (htmlContent.startsWith('<!DOCTYPE', i) || htmlContent.startsWith('<!doctype', i)) {
      const end = htmlContent.indexOf('>', i);
      i = end === -1 ? n : end + 1;
      continue;
    }
    if (htmlContent[i] === '<') {
      if (htmlContent[i + 1] === '/') {
        const end = htmlContent.indexOf('>', i + 2);
        if (end === -1) break;
        const closeTag = htmlContent.slice(i + 2, end).trim().toLowerCase();
        for (let idx = stack.length - 1; idx >= 0; idx--) {
          if (stack[idx].tag === closeTag) {
            if (stack[idx].inHtmlKey) {
              htmlKeys['__html:' + stack[idx].inHtmlKey] = htmlContent.slice(stack[idx].htmlStart, i);
            }
            stack.length = idx;
            break;
          }
        }
        i = end + 1;
        continue;
      }
      let j = i + 1;
      let quote = null;
      while (j < n) {
        const c = htmlContent[j];
        if (quote) { if (c === quote) quote = null; }
        else { if (c === '"' || c === "'") quote = c; else if (c === '>') break; }
        j++;
      }
      if (j >= n) break;
      const tagRaw = htmlContent.slice(i + 1, j);
      const selfClosing = tagRaw.endsWith('/') || VOID_TAGS.has(tagRaw.trim().split(/[\s/]/)[0].toLowerCase());
      const tagBody = selfClosing && tagRaw.endsWith('/') ? tagRaw.slice(0, -1) : tagRaw;
      const sp = tagBody.search(/\s/);
      const tagName = (sp === -1 ? tagBody : tagBody.slice(0, sp)).toLowerCase();
      const attrs = parseAttrs(sp === -1 ? '' : tagBody.slice(sp + 1));

      const parentBlocked = stack.some(s => s.blocked);
      const ownSkip = Object.prototype.hasOwnProperty.call(attrs, 'data-i18n-skip');
      const ownDynamic = Object.prototype.hasOwnProperty.call(attrs, 'data-i18n-dynamic');
      const ownSkipChildren = Object.prototype.hasOwnProperty.call(attrs, 'data-i18n-skip-children') || attrs.contenteditable === 'true';
      const ownHtmlKey = attrs['data-i18n-html'] || null;
      const ownIgnored = IGNORED_TAGS.has(tagName);

      if (!parentBlocked && !ownSkip && !ownDynamic && !ownIgnored) {
        for (const a of TRANSLATABLE_ATTRS) {
          if (attrs[a] && HAS_LETTERS_RE.test(attrs[a])) plainKeys.add(attrs[a]);
        }
      }

      if (tagName === 'script' || tagName === 'style' || tagName === 'svg' || tagName === 'textarea') {
        const m = new RegExp(`</${tagName}\\s*>`, 'i').exec(htmlContent.slice(j + 1));
        i = m ? j + 1 + m.index + m[0].length : n;
        continue;
      }

      if (!selfClosing) {
        stack.push({
          tag: tagName,
          blocked: parentBlocked || ownSkip || ownDynamic || ownSkipChildren || ownIgnored || !!ownHtmlKey,
          inHtmlKey: (!parentBlocked && !ownSkip && !ownDynamic && ownHtmlKey) ? ownHtmlKey : null,
          htmlStart: j + 1
        });
      }
      i = j + 1;
      continue;
    }
    const nextTag = htmlContent.indexOf('<', i);
    const chunk = nextTag === -1 ? htmlContent.slice(i) : htmlContent.slice(i, nextTag);
    if (!stack.some(s => s.blocked)) {
      const nk = normKey(decodeEntities(chunk));
      if (nk && HAS_LETTERS_RE.test(nk)) plainKeys.add(nk);
    }
    i = nextTag === -1 ? n : nextTag;
  }
  return { plainKeys, htmlKeys };
}

function unescapeJs(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[++i];
      if (next === 'n') out += '\n';
      else if (next === 'r') out += '\r';
      else if (next === 't') out += '\t';
      else if (next === '\\' || next === "'" || next === '"' || next === '`') out += next;
      else if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(raw.slice(i + 1, i + 5))) {
        out += String.fromCharCode(parseInt(raw.slice(i + 1, i + 5), 16));
        i += 4;
      } else out += next;
    } else out += ch;
  }
  return out;
}

function extractJsCallKeys(code) {
  const keys = new Set();
  const n = code.length;

  function scanStr(pos) {
    const q = code[pos];
    let j = pos + 1;
    let hasInterp = false;
    while (j < n) {
      if (code[j] === '\\') { j += 2; continue; }
      if (q === '`' && code[j] === '$' && code[j + 1] === '{') {
        hasInterp = true;
        j = scanRange(j + 2, true);
        continue;
      }
      if (code[j] === q) return { ok: !hasInterp, val: hasInterp ? '' : unescapeJs(code.slice(pos + 1, j)), end: j + 1 };
      j++;
    }
    return { ok: false, val: '', end: pos + 1 };
  }

  function readArgs(openPos) {
    const args = [];
    let p = openPos + 1, start = p, paren = 1, brace = 0, bracket = 0, prevTok = 'op';
    while (p < n && paren > 0) {
      const c = code[p];
      if (/\s/.test(c)) { p++; continue; }
      if (c === '/' && code[p + 1] === '/') { const nl = code.indexOf('\n', p + 2); p = nl === -1 ? n : nl + 1; continue; }
      if (c === '/' && code[p + 1] === '*') { const end = code.indexOf('*/', p + 2); p = end === -1 ? n : end + 2; continue; }
      if (c === "'" || c === '"' || c === '`') { p = scanStr(p).end; prevTok = 'val'; continue; }
      if (c === '/' && prevTok === 'op') {
        let rj = p + 1, inClass = false, closed = false;
        while (rj < n && code[rj] !== '\n') {
          if (code[rj] === '\\') { rj += 2; continue; }
          if (code[rj] === '[') inClass = true;
          else if (code[rj] === ']') inClass = false;
          else if (code[rj] === '/' && !inClass) { closed = true; rj++; break; }
          rj++;
        }
        if (closed) { while (rj < n && /[a-z]/i.test(code[rj])) rj++; p = rj; prevTok = 'val'; continue; }
      }
      if (c === '(') paren++;
      else if (c === ')') { paren--; if (paren === 0) { args.push(code.slice(start, p).trim()); break; } }
      else if (c === '{') brace++;
      else if (c === '}') brace--;
      else if (c === '[') bracket++;
      else if (c === ']') bracket--;
      else if (c === ',' && paren === 1 && brace === 0 && bracket === 0) { args.push(code.slice(start, p).trim()); start = p + 1; }
      prevTok = (c === ')' || c === ']' || /[a-zA-Z0-9_$]/.test(c)) ? 'val' : 'op';
      p++;
    }
    return args;
  }

  function evalStrExpr(expr) {
    const trimmed = expr.trim();
    if (!trimmed) return [];
    let k = 0, paren = 0, brace = 0, bracket = 0, qPos = -1, cPos = -1;
    while (k < trimmed.length) {
      const ch = trimmed[k];
      if (ch === "'" || ch === '"' || ch === '`') {
        let m = k + 1;
        while (m < trimmed.length) { if (trimmed[m] === '\\') m += 2; else if (trimmed[m] === ch) { m++; break; } else m++; }
        k = m; continue;
      }
      if (ch === '(') paren++; else if (ch === ')') paren--;
      else if (ch === '{') brace++; else if (ch === '}') brace--;
      else if (ch === '[') bracket++; else if (ch === ']') bracket--;
      else if (ch === '?' && !paren && !brace && !bracket && qPos === -1) qPos = k;
      else if (ch === ':' && !paren && !brace && !bracket && qPos !== -1 && cPos === -1) { cPos = k; break; }
      k++;
    }
    if (qPos !== -1 && cPos !== -1) {
      return [...evalStrExpr(trimmed.slice(qPos + 1, cPos)), ...evalStrExpr(trimmed.slice(cPos + 1))];
    }
    const chunks = [];
    let start = 0; k = 0; paren = 0; brace = 0; bracket = 0;
    while (k < trimmed.length) {
      const ch = trimmed[k];
      if (ch === "'" || ch === '"' || ch === '`') {
        let m = k + 1;
        while (m < trimmed.length) { if (trimmed[m] === '\\') m += 2; else if (trimmed[m] === ch) { m++; break; } else m++; }
        k = m; continue;
      }
      if (ch === '(') paren++; else if (ch === ')') paren--;
      else if (ch === '{') brace++; else if (ch === '}') brace--;
      else if (ch === '[') bracket++; else if (ch === ']') bracket--;
      else if (ch === '+' && !paren && !brace && !bracket) { chunks.push(trimmed.slice(start, k).trim()); start = k + 1; }
      k++;
    }
    chunks.push(trimmed.slice(start).trim());
    let joined = '';
    for (const chunk of chunks) {
      if ((chunk.startsWith("'") && chunk.endsWith("'")) || (chunk.startsWith('"') && chunk.endsWith('"')) || (chunk.startsWith('`') && chunk.endsWith('`') && !chunk.includes('${'))) {
        joined += unescapeJs(chunk.slice(1, -1));
      } else if (chunk.startsWith('(') && chunk.endsWith(')') && chunks.length === 1) {
        return evalStrExpr(chunk.slice(1, -1));
      } else {
        return [];
      }
    }
    return [joined];
  }

  function scanRange(startPos, stopOnClosingBrace) {
    let i = startPos;
    let braceDepth = 0;
    let prev = 'op';
    while (i < n) {
      const ch = code[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === '/' && code[i + 1] === '/') { const nl = code.indexOf('\n', i + 2); i = nl === -1 ? n : nl + 1; continue; }
      if (ch === '/' && code[i + 1] === '*') { const end = code.indexOf('*/', i + 2); i = end === -1 ? n : end + 2; continue; }
      if (ch === "'" || ch === '"' || ch === '`') { i = scanStr(i).end; prev = 'val'; continue; }
      if (ch === '/' && prev === 'op') {
        let j = i + 1, inClass = false, closed = false;
        while (j < n && code[j] !== '\n') {
          if (code[j] === '\\') { j += 2; continue; }
          if (code[j] === '[') inClass = true;
          else if (code[j] === ']') inClass = false;
          else if (code[j] === '/' && !inClass) { closed = true; j++; break; }
          j++;
        }
        if (closed) { while (j < n && /[a-z]/i.test(code[j])) j++; i = j; prev = 'val'; continue; }
      }
      if (ch === '{') { braceDepth++; prev = 'op'; i++; continue; }
      if (ch === '}') {
        if (stopOnClosingBrace && braceDepth === 0) return i + 1;
        if (braceDepth > 0) braceDepth--;
        prev = 'op';
        i++;
        continue;
      }
      if (/[a-zA-Z_$]/.test(ch)) {
        let j = i + 1;
        while (j < n && /[a-zA-Z0-9_$]/.test(code[j])) j++;
        const ident = code.slice(i, j);
        let kind = (ident === '_t' || ident === '_tp') ? ident : null;
        if (!kind && (ident === 'I18nManager' || ident === 'i18n' || ident === 'window' || ident === 'this' || ident === 'root') && code[j] === '.') {
          let p = j + 1;
          while (p < n && /[a-zA-Z0-9_$]/.test(code[p])) p++;
          const prop = code.slice(j + 1, p);
          if (prop === 't' || prop === '_t' || prop === 'tp' || prop === '_tp') {
            kind = (prop === 'tp' || prop === '_tp') ? '_tp' : '_t';
            j = p;
          }
        }
        if (kind) {
          let ws = j;
          while (ws < n && /\s/.test(code[ws])) ws++;
          const before = code.slice(Math.max(0, i - 15), i);
          if (code[ws] === '(' && !/function\s+$/.test(before) && !(ident === 'I18nManager' && code.slice(ws + 1, ws + 7) === 'frText')) {
            const args = readArgs(ws);
            if (kind === '_t' && args.length >= 1) {
              evalStrExpr(args[0]).forEach(s => { if (s) keys.add(s); });
            } else if (kind === '_tp' && args.length >= 3 && args[1] !== 'sFr' && args[1] !== 'singularFr') {
              evalStrExpr(args[1]).forEach(s => { if (s) keys.add(s); });
              evalStrExpr(args[2]).forEach(s => { if (s) keys.add(s); });
            }
          }
        }
        i = j;
        prev = (ident === 'return' || ident === 'typeof' || ident === 'else' || ident === 'case' || ident === 'throw' || ident === 'new') ? 'op' : 'val';
        continue;
      }
      prev = (ch === ')' || ch === ']' || /[0-9]/.test(ch)) ? 'val' : 'op';
      i++;
    }
    return i;
  }

  scanRange(0, false);
  return keys;
}

function extractArrayLiteralStrings(code, arrayPattern) {
  const m = arrayPattern.exec(code);
  if (!m) return [];
  const openChar = m[0].slice(-1);
  const closeChar = openChar === '[' ? ']' : '}';
  let depth = 1;
  let i = m.index + m[0].length;
  const n = code.length;
  const strings = [];
  while (i < n && depth > 0) {
    const c = code[i];
    if (c === '/' && code[i + 1] === '/') { const nl = code.indexOf('\n', i + 2); i = nl === -1 ? n : nl + 1; continue; }
    if (c === '/' && code[i + 1] === '*') { const end = code.indexOf('*/', i + 2); i = end === -1 ? n : end + 2; continue; }
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < n) { if (code[j] === '\\') j += 2; else if (code[j] === c) { j++; break; } else j++; }
      const lit = unescapeJs(code.slice(i + 1, j - 1));
      if (HAS_LETTERS_RE.test(lit)) strings.push(lit);
      i = j;
      continue;
    }
    if (c === openChar) depth++;
    else if (c === closeChar) depth--;
    i++;
  }
  return strings;
}

function extractTagsSummary(html) {
  const tags = [];
  const re = /<\/?([a-zA-Z0-9-]+)(?=[\s>/])[^>]*>/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const tag = m[1].toLowerCase();
    if (['svg', 'kbd', 'strong', 'em', 'code', 'a', 'button', 'span', 'br'].includes(tag)) {
      tags.push((m[0].startsWith('</') ? '/' : '') + tag);
    }
  }
  return tags;
}

(async () => {
  // Stub localStorage for StorageManager
  const lsStore = new Map();
  global.localStorage = {
    getItem: (k) => lsStore.has(k) ? lsStore.get(k) : null,
    setItem: (k, v) => lsStore.set(k, String(v)),
    removeItem: (k) => lsStore.delete(k),
    clear: () => lsStore.clear()
  };

  const I18nManager = require('../js/i18n.js');
  const StorageManager = require('../js/storage.js');

  await it('1. I18nManager normalizes supported languages and locales cleanly', () => {
    assert.deepStrictEqual(I18nManager.SUPPORTED_LANGUAGES, ['fr', 'en', 'de', 'es']);
    assert.strictEqual(I18nManager.normalizeLanguage('fr'), 'fr');
    assert.strictEqual(I18nManager.normalizeLanguage('en-US'), 'en');
    assert.strictEqual(I18nManager.normalizeLanguage('de_DE'), 'de');
    assert.strictEqual(I18nManager.normalizeLanguage('ES'), 'es');
    assert.strictEqual(I18nManager.normalizeLanguage('ja-JP'), 'fr');
    assert.strictEqual(I18nManager.normalizeLanguage(null), 'fr');

    assert.strictEqual(I18nManager.getLocale('fr'), 'fr-FR');
    assert.strictEqual(I18nManager.getLocale('en'), 'en-US');
    assert.strictEqual(I18nManager.getLocale('de'), 'de-DE');
    assert.strictEqual(I18nManager.getLocale('es'), 'es-ES');
    assert.deepStrictEqual(I18nManager.getSpellcheckLanguages('fr'), ['fr-FR', 'fr']);
    assert.deepStrictEqual(I18nManager.getSpellcheckLanguages('de'), ['de-DE', 'de']);
  });

  await it('2. I18nManager t() and tp() handle interpolation, plural rules and fallback', () => {
    assert.strictEqual(I18nManager.t('Paramètres', null, 'fr'), 'Paramètres');
    assert.strictEqual(I18nManager.t('Paramètres', null, 'en'), 'Settings');
    assert.strictEqual(I18nManager.t('Paramètres', null, 'de'), 'Einstellungen');
    assert.strictEqual(I18nManager.t('Paramètres', null, 'es'), 'Ajustes');

    // French: 0 and 1 are singular
    assert.strictEqual(I18nManager.tp(0, '{count} tâche', '{count} tâches', null, 'fr'), '0 tâche');
    assert.strictEqual(I18nManager.tp(1, '{count} tâche', '{count} tâches', null, 'fr'), '1 tâche');
    assert.strictEqual(I18nManager.tp(3, '{count} tâche', '{count} tâches', null, 'fr'), '3 tâches');

    // English / German / Spanish: 0 is plural, only 1 is singular
    assert.strictEqual(I18nManager.tp(0, '{count} tâche', '{count} tâches', null, 'en'), '0 tasks');
    assert.strictEqual(I18nManager.tp(1, '{count} tâche', '{count} tâches', null, 'en'), '1 task');
    assert.strictEqual(I18nManager.tp(2, '{count} tâche', '{count} tâches', null, 'en'), '2 tasks');
    assert.strictEqual(I18nManager.tp(0, '{count} tâche', '{count} tâches', null, 'de'), '0 Aufgaben');
    assert.strictEqual(I18nManager.tp(1, '{count} tâche', '{count} tâches', null, 'de'), '1 Aufgabe');
    assert.strictEqual(I18nManager.tp(0, '{count} tâche', '{count} tâches', null, 'es'), '0 tareas');
    assert.strictEqual(I18nManager.tp(1, '{count} tâche', '{count} tâches', null, 'es'), '1 tarea');

    // Unknown string falls back safely
    assert.strictEqual(I18nManager.t('Chaîne inconnue XYZ {x}', { x: 42 }, 'en'), 'Chaîne inconnue XYZ 42');
  });

  await it('3. StorageManager defaults language to fr and migrates settings safely', () => {
    assert.strictEqual(StorageManager.DEFAULT_SETTINGS.language, 'fr');
    const defMigrated = StorageManager.migrateSettings({});
    assert.strictEqual(defMigrated.language, 'fr');
    assert.strictEqual(StorageManager.migrateSettings({ language: 'en' }).language, 'en');
    assert.strictEqual(StorageManager.migrateSettings({ language: 'de-DE' }).language, 'de');
    assert.strictEqual(StorageManager.migrateSettings({ language: 'es' }).language, 'es');
    assert.strictEqual(StorageManager.migrateSettings({ language: 'pt-BR' }).language, 'fr');
  });

  await it('4. applyToDom round-trips fr -> en -> de -> es -> fr without loss', () => {
    function makeEl(tag, attrs = {}, children = []) {
      return {
        nodeType: 1,
        tagName: tag.toUpperCase(),
        _attrs: { ...attrs },
        _innerHTML: '',
        childNodes: children,
        hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k); },
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
        setAttribute(k, v) { this._attrs[k] = String(v); }
      };
    }
    function makeText(val) {
      return { nodeType: 3, nodeValue: val, childNodes: [] };
    }

    const txtSettings = makeText('  Paramètres  ');
    const btnInput = makeEl('input', { placeholder: 'Rechercher...', title: 'Effacer' });
    const htmlNode = makeEl('div', { 'data-i18n-html': 'html.block.1' });
    htmlNode.innerHTML = '<kbd>Espace</kbd> : Démarrer / Pause';
    const skipText = makeText('Texte utilisateur intact');
    const skipEl = makeEl('div', { 'data-i18n-skip': '' }, [skipText]);
    const dynInput = makeEl('input', { 'data-i18n-dynamic': '', placeholder: 'Dynamique intact' });
    const bodyEl = makeEl('body', {}, [txtSettings, btnInput, htmlNode, skipEl, dynInput]);

    const origDocument = global.document;
    global.document = {
      documentElement: { lang: 'fr', nodeType: 1, tagName: 'HTML', childNodes: [] },
      body: bodyEl,
      title: 'Antigravité - Gestion Personnelle'
    };

    try {
      I18nManager.setLanguage('en');
      I18nManager.applyToDom(bodyEl, 'en');
      assert.strictEqual(global.document.documentElement.lang, 'en');
      assert.strictEqual(global.document.title, 'Antigravité - Personal Management');
      assert.strictEqual(txtSettings.nodeValue, '  Settings  ');
      assert.strictEqual(btnInput.getAttribute('title'), 'Clear');
      assert.ok(htmlNode.innerHTML.includes('<kbd>') && (htmlNode.innerHTML.includes('Play') || htmlNode.innerHTML.includes('Start')));
      assert.strictEqual(skipText.nodeValue, 'Texte utilisateur intact');
      assert.strictEqual(dynInput.getAttribute('placeholder'), 'Dynamique intact');

      I18nManager.applyToDom(bodyEl, 'de');
      assert.strictEqual(txtSettings.nodeValue, '  Einstellungen  ');
      assert.strictEqual(global.document.documentElement.lang, 'de');

      I18nManager.applyToDom(bodyEl, 'es');
      assert.strictEqual(txtSettings.nodeValue, '  Ajustes  ');
      assert.strictEqual(global.document.documentElement.lang, 'es');

      I18nManager.setLanguage('fr');
      I18nManager.applyToDom(bodyEl, 'fr');
      assert.strictEqual(global.document.documentElement.lang, 'fr');
      assert.strictEqual(global.document.title, 'Antigravité - Gestion Personnelle');
      assert.strictEqual(txtSettings.nodeValue, '  Paramètres  ');
      assert.strictEqual(btnInput.getAttribute('title'), 'Effacer');
      assert.strictEqual(htmlNode.innerHTML, '<kbd>Espace</kbd> : Démarrer / Pause');
    } finally {
      global.document = origDocument;
    }
  });

  await it('5. Node services (UpdateService, GoogleAuthService, GoogleCalendarService) honor setLanguage', async () => {
    const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-i18n-test-'));
    const origLoad = Module._load;
    Module._load = function (request, parent, isMain) {
      if (request === 'electron') {
        return {
          app: { getPath: () => tmpUserData },
          shell: { openExternal: () => {} },
          safeStorage: { isEncryptionAvailable: () => false }
        };
      }
      return origLoad.apply(this, arguments);
    };

    try {
      const updateMod = require('../services/update-service');
      const { UpdateService } = updateMod;
      const updEn = new UpdateService({ mock: true, language: 'en' });
      const resEn = await updEn.checkForUpdates();
      assert.ok(resEn.updateInfo.releaseNotes && !resEn.updateInfo.releaseNotes.includes('Améliorations de la fluidité'), 'EN update releaseNotes translated');
      updEn.setLanguage('fr');
      const resFr = await updEn.checkForUpdates();
      assert.ok(resFr.updateInfo.releaseNotes.includes('Améliorations de la fluidité'), 'FR update releaseNotes restored');

      const googleAuth = require('../services/google-auth-service');
      const googleCal = require('../services/google-calendar-service');
      assert.strictEqual(typeof googleAuth.setLanguage, 'function');
      assert.strictEqual(typeof googleCal.setLanguage, 'function');

      googleCal.setLanguage('de');
      const dePayload = googleCal.buildGooglePayload({ title: '', isAllDay: true, start: '2026-05-01' });
      assert.notStrictEqual(dePayload.summary, '(Sans titre)', 'DE fallback title should be translated');
      googleCal.setLanguage('es');
      const esPayload = googleCal.buildGooglePayload({ title: '', isAllDay: true, start: '2026-05-01' });
      assert.notStrictEqual(esPayload.summary, '(Sans titre)', 'ES fallback title should be translated');
      googleCal.setLanguage('fr');
      const frPayload = googleCal.buildGooglePayload({ title: '', isAllDay: true, start: '2026-05-01' });
      assert.strictEqual(frPayload.summary, '(Sans titre)');
    } finally {
      Module._load = origLoad;
      try { fs.rmSync(tmpUserData, { recursive: true, force: true }); } catch {}
    }
  });

  await it('6. index.html, main.js, and preload.js wire language selector, script order, and native desktop locales', () => {
    const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
    assert.ok(html.includes('id="settings-section-language"'), 'Section sélection de langue présente');
    ['fr', 'en', 'de', 'es'].forEach(code => {
      assert.ok(html.includes(`data-lang-val="${code}"`), `Carte de langue ${code} présente`);
      assert.ok(html.includes(`./js/locales/${code}.js`) || code === 'fr', `Locale script ${code} chargé`);
    });
    const idxI18n = html.indexOf('./js/i18n.js');
    const idxStorage = html.indexOf('./js/storage.js');
    assert.ok(idxI18n !== -1 && idxStorage !== -1 && idxI18n < idxStorage, 'i18n.js doit être chargé avant storage.js');

    const mainJs = fs.readFileSync(path.join(rootDir, 'main.js'), 'utf8');
    assert.ok(mainJs.includes("setSpellCheckerLanguages(['fr-FR', 'fr'])"), 'Compatibilité test spellchecker fr-FR préservée');
    assert.ok(mainJs.includes('applyDesktopLanguage') && mainJs.includes('refreshTrayMenu'), 'Helpers langue Electron présents');
    assert.ok(mainJs.includes("antigravite:language-changed"), 'Broadcast IPC changement de langue présent');

    const preloadJs = fs.readFileSync(path.join(rootDir, 'preload.js'), 'utf8');
    assert.ok(preloadJs.includes('_PRELOAD_I18N') && preloadJs.includes('onLanguageChanged'), 'Preload i18n et écouteur présents');
  });

  await it('7. Every UI key in index.html, js/, services/, and main.js is 100% translated cleanly in EN, DE, and ES', () => {
    const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
    const { plainKeys: htmlPlain, htmlKeys } = extractHtmlEntries(html);

    const jsFiles = [
      ...fs.readdirSync(path.join(rootDir, 'js')).filter(f => f.endsWith('.js') && f !== 'i18n.js').map(f => path.join('js', f)),
      ...fs.readdirSync(path.join(rootDir, 'services')).filter(f => f.endsWith('.js')).map(f => path.join('services', f)),
      'main.js'
    ];

    const jsPlain = new Set();
    const doubleWraps = [];
    const brokenAttrs = [];
    const brokenAttrRe = /<[a-zA-Z0-9-]+[^>]*=[a-zA-Z0-9_$.]*_t\s*\(/;
    for (const rel of jsFiles) {
      const src = fs.readFileSync(path.join(rootDir, rel), 'utf8');
      if (/_t\s*\(\s*_t\s*\(/.test(src)) doubleWraps.push(rel);
      if (brokenAttrRe.test(src)) brokenAttrs.push(rel);
      extractJsCallKeys(src).forEach(k => jsPlain.add(k));
    }
    if (brokenAttrRe.test(html)) brokenAttrs.push('index.html');
    const scriptRe = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
    let sm;
    while ((sm = scriptRe.exec(html)) !== null) {
      extractJsCallKeys(sm[1]).forEach(k => jsPlain.add(k));
    }
    assert.deepStrictEqual(doubleWraps, [], 'Aucun appel _t(_t(...)) imbriqué autorisé');
    assert.deepStrictEqual(brokenAttrs, [], 'Aucun attribut HTML mal interpolé (=_t(...)) autorisé');

    const appSrc = fs.readFileSync(path.join(rootDir, 'js/app.js'), 'utf8');
    const notifSrc = fs.readFileSync(path.join(rootDir, 'js/notifications.js'), 'utf8');
    const debriefSrc = fs.readFileSync(path.join(rootDir, 'js/debrief.js'), 'utf8');
    const dtSrc = fs.readFileSync(path.join(rootDir, 'js/datetime-picker.js'), 'utf8');
    const focusSrc = fs.readFileSync(path.join(rootDir, 'js/focus.js'), 'utf8');

    const dtTargetUiStrings = [];
    const dtTargetMatch = dtSrc.match(/AG_DT_TARGET_CONFIGS\s*=\s*\{([\s\S]*?)\n\}\s*;/);
    if (dtTargetMatch) {
      const uiFieldRe = /(?:title|placeholder)\s*:\s*(['"`])((?:\\.|(?!\1).)*)\1/g;
      let fm;
      while ((fm = uiFieldRe.exec(dtTargetMatch[1])) !== null) {
        const val = unescapeJs(fm[2]);
        if (val && HAS_LETTERS_RE.test(val)) dtTargetUiStrings.push(val);
      }
    }

    const requiredPlain = new Set([
      ...htmlPlain,
      ...jsPlain,
      ...extractArrayLiteralStrings(appSrc, /LOADING_PHRASES\s*:\s*\[/),
      ...extractArrayLiteralStrings(appSrc, /GREETING_QUOTES\s*:\s*\{/),
      ...extractArrayLiteralStrings(notifSrc, /MESSAGES\s*:\s*\{/),
      ...extractArrayLiteralStrings(debriefSrc, /DAILY_PHRASES\s*:\s*\[/),
      ...extractArrayLiteralStrings(debriefSrc, /WEEKLY_PHRASES\s*:\s*\[/),
      ...extractArrayLiteralStrings(debriefSrc, /CALM_PHRASES\s*:\s*\[/),
      ...extractArrayLiteralStrings(dtSrc, /AG_DT_MONTHS_FULL\s*=\s*\[/),
      ...extractArrayLiteralStrings(dtSrc, /AG_DT_MONTHS_SHORT\s*=\s*\[/),
      ...extractArrayLiteralStrings(dtSrc, /AG_DT_MONTHS_PICKER\s*=\s*\[/),
      ...extractArrayLiteralStrings(dtSrc, /AG_DT_WEEKDAYS_SHORT\s*=\s*\[/),
      ...extractArrayLiteralStrings(focusSrc, /MODES\s*:\s*\{/),
      ...dtTargetUiStrings,
      'Antigravité - Gestion Personnelle', 'Antigravité', 'Date',
      'Tableau de bord', 'Gestionnaire de tâches', 'Gestion des projets', 'Agenda hebdomadaire',
      'Notes personnelles', 'Constellation & Mind Map', 'Mode Focus & Pomodoro', 'Espace Musique & Ambiance',
      'Bilan & Débriefing', 'Corbeille', 'Sauvegardes locales', 'Paramètres & Apparence',
      'Général', 'Bilans', 'Musique personnelle', 'Antigravité Lofi', 'Antigravité Musique',
      'Ambiance Nébuleuse', 'Mes morceaux', 'Principal', 'En retard',
      'Haute', 'Moyenne', 'Basse', 'Urgente', 'Normale',
      'Haute priorité', 'Priorité moyenne', 'Priorité basse',
      'Téléchargement en cours...', 'Mise à jour prête',
      'Choisir une date et heure', 'Échéance de la tâche', 'Début du créneau', 'Fin du créneau',
      'Modifier la date', "Modifier l'heure", 'Début', 'Fin',
      'Sauvegarde manuelle', 'Sauvegarde quotidienne automatique', 'Sauvegarde planifiée automatique', 'Sauvegarde initiale automatique',
      'dt.weekday.head.0', 'dt.weekday.head.1', 'dt.weekday.head.2',
      'dt.weekday.head.3', 'dt.weekday.head.4', 'dt.weekday.head.5', 'dt.weekday.head.6'
    ]);

    const locales = {
      en: require('../js/locales/en.js'),
      de: require('../js/locales/de.js'),
      es: require('../js/locales/es.js')
    };

    for (const [lang, dict] of Object.entries(locales)) {
      const normMap = Object.create(null);
      for (const [k, v] of Object.entries(dict)) {
        normMap[normKey(k)] = v;
      }

      const missing = [];
      const empty = [];
      const placeholderMismatch = [];
      const htmlTagMismatch = [];

      for (const key of requiredPlain) {
        const direct = Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : normMap[normKey(key)];
        if (direct === undefined) { missing.push(key); continue; }
        if (typeof direct !== 'string' || !direct.trim()) { empty.push(key); continue; }
        const srcPh = JSON.stringify(Array.from(new Set(key.match(/\{[a-zA-Z0-9_]+\}/g) || [])).sort());
        const dstPh = JSON.stringify(Array.from(new Set(direct.match(/\{[a-zA-Z0-9_]+\}/g) || [])).sort());
        if (srcPh !== dstPh) placeholderMismatch.push({ key, srcPh, dstPh });
      }

      for (const [hKey, srcHtml] of Object.entries(htmlKeys)) {
        const val = dict[hKey];
        if (val === undefined) { missing.push(hKey); continue; }
        if (typeof val !== 'string' || !val.trim()) { empty.push(hKey); continue; }
        if (JSON.stringify(extractTagsSummary(srcHtml)) !== JSON.stringify(extractTagsSummary(val))) {
          htmlTagMismatch.push(hKey);
        }
      }

      assert.deepStrictEqual(missing, [], `[${lang}] Clés manquantes (${missing.length}): ${missing.slice(0, 5).join(' | ')}`);
      assert.deepStrictEqual(empty, [], `[${lang}] Traductions vides (${empty.length})`);
      assert.deepStrictEqual(placeholderMismatch, [], `[${lang}] Variables {var} incohérentes: ${JSON.stringify(placeholderMismatch.slice(0, 3))}`);
      assert.deepStrictEqual(htmlTagMismatch, [], `[${lang}] Balises HTML divergentes: ${htmlTagMismatch.slice(0, 5).join(', ')}`);

      // Weekday headers unambiguous and keyboard letters preserved
      assert.strictEqual(dict['dt.weekday.head.1'], lang === 'en' ? 'T' : (lang === 'de' ? 'D' : 'M'));
      assert.strictEqual(dict['dt.weekday.head.2'], lang === 'en' ? 'W' : (lang === 'de' ? 'M' : 'X'));
      ['A', 'B', 'F', 'G', 'I', 'K', 'S', 'T', 'U', 'Y', 'Z'].forEach(letter => {
        assert.strictEqual(dict[letter], letter, `[${lang}] Raccourci clavier <kbd>${letter}</kbd> doit rester identique`);
      });
    }
  });

  await it('8. Cached dashboard greeting quotes and manager render signatures invalidate on language switch', () => {
    const origDocument = global.document;
    const origStorage = global.StorageManager;
    const origI18nMgr = global.I18nManager;
    const subtitleEl = { textContent: '' };

    global.document = {
      documentElement: { lang: 'fr', nodeType: 1, tagName: 'HTML', childNodes: [] },
      getElementById: (id) => (id === 'dashboard-subtitle' ? subtitleEl : null),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {}
    };
    global.StorageManager = StorageManager;
    global.I18nManager = I18nManager;

    try {
      const App = require('../js/app.js');
      const AgendaManager = require('../js/agenda.js');
      const TasksManager = require('../js/tasks.js');
      const ProjectsManager = require('../js/projects.js');
      const NotesManager = require('../js/notes.js');
      const DebriefManager = require('../js/debrief.js');
      const MusicManager = require('../js/music.js');

      I18nManager.setLanguage('fr');
      App._currentQuoteRaw = null;
      App._currentQuote = null;
      App._currentQuoteKey = null;
      App.updateDashboardQuote(true);

      const rawQuote = App._currentQuoteRaw;
      const frSubtitle = subtitleEl.textContent;
      assert.ok(rawQuote && typeof rawQuote === 'string', 'Raw greeting quote stored');
      assert.strictEqual(frSubtitle, rawQuote);

      for (const targetLang of ['en', 'de', 'es']) {
        I18nManager.setLanguage(targetLang);
        App.updateDashboardQuote(false);
        assert.strictEqual(App._currentQuoteRaw, rawQuote, 'Raw greeting quote preserved without reshuffle');
        assert.strictEqual(subtitleEl.textContent, I18nManager.t(rawQuote, null, targetLang), `Cached quote re-translated in ${targetLang}`);
        assert.notStrictEqual(subtitleEl.textContent, frSubtitle, `Quote in ${targetLang} must differ from French`);
      }

      I18nManager.setLanguage('fr');
      App.updateDashboardQuote(false);
      assert.strictEqual(subtitleEl.textContent, frSubtitle);

      const renderManagers = [
        ['AgendaManager', AgendaManager],
        ['TasksManager', TasksManager],
        ['ProjectsManager', ProjectsManager],
        ['NotesManager', NotesManager],
        ['DebriefManager', DebriefManager],
        ['MusicManager', MusicManager]
      ];
      for (const [name, mgr] of renderManagers) {
        I18nManager.setLanguage('fr');
        const sigFr = mgr._getRenderSig();
        I18nManager.setLanguage('en');
        const sigEn = mgr._getRenderSig();
        I18nManager.setLanguage('de');
        const sigDe = mgr._getRenderSig();
        assert.notStrictEqual(sigFr, sigEn, `${name}._getRenderSig() changes on FR->EN`);
        assert.notStrictEqual(sigEn, sigDe, `${name}._getRenderSig() changes on EN->DE`);
      }
    } finally {
      I18nManager.setLanguage('fr');
      global.document = origDocument;
      global.StorageManager = origStorage;
      global.I18nManager = origI18nMgr;
    }
  });

  console.log(`\nBilan i18n : ${passed} réussis, ${failed} échoués.`);
  if (failed > 0) process.exit(1);
})();
