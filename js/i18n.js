/**
 * Antigravité - Module d'Internationalisation (i18n)
 * Langues supportées : Français ('fr', défaut), English ('en'), Deutsch ('de'), Español ('es').
 * Compatible Browser (Renderer) & Node.js / Electron (Processus Principal & Tests).
 */
(function (root) {
  'use strict';

  const SUPPORTED_LANGUAGES = ['fr', 'en', 'de', 'es'];

  const LANGUAGE_META = {
    fr: { code: 'fr', nativeName: 'Français', intlLocale: 'fr-FR', spellcheck: ['fr-FR', 'fr'] },
    en: { code: 'en', nativeName: 'English', intlLocale: 'en-US', spellcheck: ['en-US', 'en-GB', 'en'] },
    de: { code: 'de', nativeName: 'Deutsch', intlLocale: 'de-DE', spellcheck: ['de-DE', 'de'] },
    es: { code: 'es', nativeName: 'Español', intlLocale: 'es-ES', spellcheck: ['es-ES', 'es'] }
  };

  function loadNodeLocales() {
    const map = {};
    if (typeof require === 'function') {
      ['en', 'de', 'es'].forEach((lang) => {
        try {
          const loaded = require('./locales/' + lang + '.js');
          if (loaded && typeof loaded === 'object') {
            map[lang] = loaded;
          }
        } catch (_err) {
          // Dictionnaire optionnel absent en test isolé
        }
      });
    }
    return map;
  }

  function normalizeLanguage(lang) {
    if (!lang || typeof lang !== 'string') return 'fr';
    const clean = lang.trim().toLowerCase().replace('_', '-');
    const base = clean.split('-')[0];
    return SUPPORTED_LANGUAGES.includes(base) ? base : 'fr';
  }

  function normalizeKey(text) {
    if (typeof text !== 'string') return '';
    return text.replace(/[\r\n\t ]+/g, ' ').trim();
  }

  function buildNormalizedIndex(dict) {
    const normMap = Object.create(null);
    if (!dict || typeof dict !== 'object') return normMap;
    const keys = Object.keys(dict);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const nk = normalizeKey(k);
      if (nk && normMap[nk] === undefined) {
        normMap[nk] = dict[k];
      }
    }
    return normMap;
  }

  const HAS_LETTERS_RE = /[A-Za-z\u00C0-\u024F]/;
  const IGNORED_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'TEXTAREA', 'TEMPLATE']);
  const TRANSLATABLE_ATTRS = ['placeholder', 'data-placeholder', 'title', 'aria-label', 'alt'];

  const I18nManager = {
    SUPPORTED_LANGUAGES,
    LANGUAGE_META,
    currentLanguage: 'fr',
    dictionaries: {
      en: {},
      de: {},
      es: {}
    },
    _normalizedCache: {},
    _origTextNodes: typeof WeakMap === 'function' ? new WeakMap() : null,
    _origAttrs: typeof WeakMap === 'function' ? new WeakMap() : null,
    _origHtmls: typeof WeakMap === 'function' ? new WeakMap() : null,

    _syncExternalDictionaries() {
      const browserLocales = (root && root.__ANTIGRAVITE_LOCALES) ? root.__ANTIGRAVITE_LOCALES : null;
      if (browserLocales && typeof browserLocales === 'object') {
        ['en', 'de', 'es'].forEach((lang) => {
          if (browserLocales[lang] && typeof browserLocales[lang] === 'object') {
            this.dictionaries[lang] = browserLocales[lang];
            delete this._normalizedCache[lang];
          }
        });
      }
    },

    registerDictionary(lang, dict) {
      const code = normalizeLanguage(lang);
      if (code === 'fr' || !dict || typeof dict !== 'object') return;
      this.dictionaries[code] = Object.assign(this.dictionaries[code] || {}, dict);
      delete this._normalizedCache[code];
    },

    normalizeLanguage,
    normalizeKey,

    setLanguage(lang) {
      const normalized = normalizeLanguage(lang);
      this.currentLanguage = normalized;
      if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.lang = normalized;
      }
      return normalized;
    },

    getLanguage() {
      return this.currentLanguage || 'fr';
    },

    getLanguageMeta(lang) {
      const code = normalizeLanguage(lang || this.currentLanguage);
      return LANGUAGE_META[code] || LANGUAGE_META.fr;
    },

    getLocale(lang) {
      return this.getLanguageMeta(lang).intlLocale;
    },

    getSpellcheckLanguages(lang) {
      return [...this.getLanguageMeta(lang).spellcheck];
    },

    _getNormalizedMap(lang) {
      if (!this._normalizedCache[lang]) {
        this._normalizedCache[lang] = buildNormalizedIndex(this.dictionaries[lang]);
      }
      return this._normalizedCache[lang];
    },

    lookupRaw(frKey, langOverride) {
      const lang = normalizeLanguage(langOverride || this.currentLanguage);
      if (lang === 'fr' || typeof frKey !== 'string') return frKey;

      const dict = this.dictionaries[lang];
      if (!dict) return null;

      if (Object.prototype.hasOwnProperty.call(dict, frKey)) {
        return dict[frKey];
      }
      const norm = normalizeKey(frKey);
      if (!norm) return null;
      const normMap = this._getNormalizedMap(lang);
      if (normMap[norm] !== undefined) {
        return normMap[norm];
      }
      return null;
    },

    interpolate(template, vars) {
      if (typeof template !== 'string' || !vars || typeof vars !== 'object') return template;
      return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => {
        return (vars[key] !== undefined && vars[key] !== null) ? String(vars[key]) : match;
      });
    },

    t(frText, vars, langOverride) {
      if (frText === null || frText === undefined) return '';
      const str = String(frText);
      const lang = normalizeLanguage(langOverride || this.currentLanguage);
      let resolved = str;

      if (lang !== 'fr') {
        const direct = this.lookupRaw(str, lang);
        if (typeof direct === 'string') {
          const leadMatch = str.match(/^\s*/);
          const trailMatch = str.match(/\s*$/);
          const lead = leadMatch ? leadMatch[0] : '';
          const trail = trailMatch ? trailMatch[0] : '';
          if (lead || trail) {
            const trimmedRes = direct.trim();
            resolved = (Object.prototype.hasOwnProperty.call(this.dictionaries[lang] || {}, str))
              ? direct
              : `${lead}${trimmedRes}${trail}`;
          } else {
            resolved = direct;
          }
        }
      }

      return vars ? this.interpolate(resolved, vars) : resolved;
    },

    tp(count, singularFr, pluralFr, vars, langOverride) {
      const n = Math.abs(Number(count) || 0);
      const lang = normalizeLanguage(langOverride || this.currentLanguage);
      const useSingular = (lang === 'fr') ? (n < 2) : (n === 1);
      const sourceFr = useSingular ? singularFr : (pluralFr || singularFr);
      const mergedVars = Object.assign({ count }, vars || {});
      return this.t(sourceFr, mergedVars, lang);
    },

    translateHtmlKey(htmlKey, fallbackHtml, langOverride) {
      const lang = normalizeLanguage(langOverride || this.currentLanguage);
      if (lang === 'fr') return fallbackHtml;
      const lookupKey = '__html:' + htmlKey;
      const translated = this.lookupRaw(lookupKey, lang);
      return (typeof translated === 'string') ? translated : fallbackHtml;
    },

    applyToDom(rootEl, langOverride) {
      if (typeof document === 'undefined') return;
      const targetRoot = rootEl || document.body;
      if (!targetRoot) return;

      const lang = normalizeLanguage(langOverride || this.currentLanguage);
      if (targetRoot === document || targetRoot === document.body || targetRoot === document.documentElement) {
        if (document.documentElement) document.documentElement.lang = lang;
        document.title = this.t('Antigravité - Gestion Personnelle', null, lang);
      }

      const walk = (node) => {
        if (!node) return;
        const nodeType = node.nodeType;

        if (nodeType === 3) {
          // TEXT_NODE
          if (!this._origTextNodes) return;
          let orig = this._origTextNodes.get(node);
          if (!orig) {
            const rawVal = node.nodeValue || '';
            const trimmed = normalizeKey(rawVal);
            if (!trimmed || !HAS_LETTERS_RE.test(trimmed)) return;
            const leadMatch = rawVal.match(/^[\s]*/);
            const trailMatch = rawVal.match(/[\s]*$/);
            orig = {
              raw: rawVal,
              lead: leadMatch ? leadMatch[0] : '',
              core: trimmed,
              trail: trailMatch ? trailMatch[0] : ''
            };
            this._origTextNodes.set(node, orig);
          }

          if (lang === 'fr') {
            if (node.nodeValue !== orig.raw) node.nodeValue = orig.raw;
          } else {
            const tr = this.lookupRaw(orig.core, lang);
            const nextVal = (typeof tr === 'string') ? `${orig.lead}${tr}${orig.trail}` : orig.raw;
            if (node.nodeValue !== nextVal) node.nodeValue = nextVal;
          }
          return;
        }

        if (nodeType !== 1 && nodeType !== 11 && nodeType !== 9) return;

        if (nodeType === 1) {
          const tagName = (node.tagName || '').toUpperCase();
          if (IGNORED_TAGS.has(tagName)) return;
          if (typeof node.hasAttribute === 'function' && node.hasAttribute('data-i18n-skip')) return;

          const isDynamicEl = typeof node.hasAttribute === 'function' && node.hasAttribute('data-i18n-dynamic');
          const skipChildren = (typeof node.hasAttribute === 'function' && node.hasAttribute('data-i18n-skip-children'))
            || (typeof node.getAttribute === 'function' && node.getAttribute('contenteditable') === 'true');

          // Attributs traduisibles (sauf sur nœuds à état dynamique gérés en JS)
          if (!isDynamicEl && this._origAttrs && typeof node.getAttribute === 'function' && typeof node.setAttribute === 'function') {
            let attrCache = this._origAttrs.get(node);
            if (!attrCache) {
              attrCache = {};
              for (let i = 0; i < TRANSLATABLE_ATTRS.length; i++) {
                const attrName = TRANSLATABLE_ATTRS[i];
                const val = node.getAttribute(attrName);
                if (val && HAS_LETTERS_RE.test(val)) {
                  attrCache[attrName] = val;
                }
              }
              this._origAttrs.set(node, attrCache);
            }
            const cachedKeys = Object.keys(attrCache);
            for (let i = 0; i < cachedKeys.length; i++) {
              const attrName = cachedKeys[i];
              const origVal = attrCache[attrName];
              let nextAttr = origVal;
              if (lang !== 'fr') {
                const trAttr = this.lookupRaw(origVal, lang);
                if (typeof trAttr === 'string') nextAttr = trAttr;
              }
              if (node.getAttribute(attrName) !== nextAttr) {
                node.setAttribute(attrName, nextAttr);
              }
            }
          }

          // Contenu HTML atomique explicitement balisé par data-i18n-html
          const htmlKey = typeof node.getAttribute === 'function' ? node.getAttribute('data-i18n-html') : null;
          if (htmlKey) {
            if (!this._appliedHtmlLangs && typeof WeakMap === 'function') {
              this._appliedHtmlLangs = new WeakMap();
            }
            const alreadyLang = this._appliedHtmlLangs ? this._appliedHtmlLangs.get(node) : null;
            if (alreadyLang === lang) {
              return;
            }
            if (this._origHtmls) {
              let origHtml = this._origHtmls.get(node);
              if (origHtml === undefined) {
                origHtml = node.innerHTML;
                this._origHtmls.set(node, origHtml);
              }
              const nextHtml = (lang === 'fr') ? origHtml : this.translateHtmlKey(htmlKey, origHtml, lang);
              if (node.innerHTML !== nextHtml) {
                node.innerHTML = nextHtml;
              }
              if (this._appliedHtmlLangs) {
                this._appliedHtmlLangs.set(node, lang);
              }
            }
            return;
          }

          if (isDynamicEl || skipChildren) return;
        }

        const children = node.childNodes;
        if (!children || !children.length) return;
        for (let i = 0; i < children.length; i++) {
          walk(children[i]);
        }
      };

      walk(targetRoot);
    }
  };

  // Charger automatiquement les dictionnaires en environnement Node.js ou navigateur
  const nodeLoaded = loadNodeLocales();
  Object.keys(nodeLoaded).forEach((lang) => {
    I18nManager.dictionaries[lang] = nodeLoaded[lang];
  });
  I18nManager._syncExternalDictionaries();

  const _t = function (frText, vars) {
    return I18nManager.t(frText, vars);
  };
  const _tp = function (count, singularFr, pluralFr, vars) {
    return I18nManager.tp(count, singularFr, pluralFr, vars);
  };
  const _tl = function () {
    return I18nManager.getLocale();
  };

  if (root) {
    root.I18nManager = I18nManager;
    root._t = _t;
    root._tp = _tp;
    root._tl = _tl;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = I18nManager;
  }
})(typeof window !== 'undefined' ? window : globalThis);
