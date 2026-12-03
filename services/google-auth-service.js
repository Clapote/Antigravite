/**
 * Antigravité - Service d'Authentification Google OAuth 2.0 (Processus Principal)
 * 
 * Normes respectées :
 * - RFC 8252 (OAuth 2.0 for Native Apps) : serveur local loopback sur 127.0.0.1
 * - Navigateur par défaut du système via shell.openExternal (Google Disallowed User-Agent compliant)
 * - Chiffrement DPAPI des jetons via Electron safeStorage dans userData/google_auth/
 * - Zéro jeton ni secret exposé au Renderer
 */

const { app, shell, safeStorage } = require('electron');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');

let i18n = null;
try { i18n = require('../js/i18n.js'); } catch (_) {}

function _t(s, v, lang) {
  if (i18n && typeof i18n.t === 'function') return i18n.t(s, v, lang);
  if (!v || typeof s !== 'string') return s;
  return s.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, k) => (v[k] !== undefined && v[k] !== null) ? String(v[k]) : _);
}

function _tl(lang) {
  if (i18n && typeof i18n.getLanguage === 'function') {
    return lang ? i18n.normalizeLanguage(lang) : i18n.getLanguage();
  }
  return lang || 'fr';
}

const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile'
].join(' ');

class GoogleAuthService {
  constructor() {
    this._resolvePaths();
    this.authCache = this._defaultAuthCache();
    this.activeServer = null;
    this._activeCancel = null;
    this._refreshPromise = null;
    this._savePromise = Promise.resolve();
    this.language = null;
  }

  setLanguage(lang) {
    this.language = i18n ? i18n.normalizeLanguage(lang) : (lang || 'fr');
  }

  _defaultAuthCache() {
    return {
      clientId: null,
      clientSecret: null,
      tokens: null,
      user: null,
      selectedCalendarId: 'primary',
      selectedCalendarSummary: 'Principal',
      lastSyncAt: null,
      lastFullRefreshAt: null,
      syncToken: null
    };
  }

  _escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  _resolvePaths() {
    const userDataPath = (app && typeof app.getPath === 'function')
      ? app.getPath('userData')
      : path.join(process.env.APPDATA || process.cwd(), 'Antigravite');

    this.authDir = path.join(userDataPath, 'google_auth');
    this.authFile = path.join(this.authDir, 'auth_data.enc');
  }

  // =========================================================================
  // PERSISTANCE ET CHIFFREMENT DES JETONS (DPAPI)
  // =========================================================================

  async init() {
    this._resolvePaths();
    await fs.mkdir(this.authDir, { recursive: true });
    await this.loadAuthData();
  }

  async loadAuthData() {
    let buffer = null;
    let loadedFromAlt = false;
    try {
      buffer = await fs.readFile(this.authFile);
    } catch {
      // Tentative de migration transparente depuis l'autre casse du nom d'application (antigravite vs Antigravite)
      try {
        const altDir = this.authDir.includes('Antigravite')
          ? this.authDir.replace('Antigravite', 'antigravite')
          : this.authDir.replace('antigravite', 'Antigravite');
        const altFile = path.join(altDir, 'auth_data.enc');
        buffer = await fs.readFile(altFile);
        loadedFromAlt = true;
      } catch {
        buffer = null;
      }
    }

    if (buffer) {
      try {
        let decryptedStr = '';
        if (safeStorage && safeStorage.isEncryptionAvailable()) {
          try {
            decryptedStr = safeStorage.decryptString(buffer);
          } catch {
            decryptedStr = buffer.toString('utf8');
          }
        } else {
          decryptedStr = buffer.toString('utf8');
        }

        this.authCache = JSON.parse(decryptedStr);
        // Persister uniquement lors d'une migration depuis l'ancien dossier (évite une ré-encryption DPAPI à chaque boot)
        if (loadedFromAlt) {
          await this.saveAuthData().catch(() => {});
        }
        return this.authCache;
      } catch (err) {
        console.warn('[GoogleAuth] Échec de désérialisation du trousseau chiffré:', err.message);
        await fs.copyFile(this.authFile, `${this.authFile}.corrupt`).catch(() => {});
      }
    }

    this.authCache = this._defaultAuthCache();
    return this.authCache;
  }

  async saveAuthData() {
    const writeOp = async () => {
      await fs.mkdir(this.authDir, { recursive: true });
      const rawStr = JSON.stringify(this.authCache || this._defaultAuthCache(), null, 2);

      let outputBuffer;
      if (safeStorage && safeStorage.isEncryptionAvailable()) {
        outputBuffer = safeStorage.encryptString(rawStr);
      } else {
        outputBuffer = Buffer.from(rawStr, 'utf8');
      }

      const tmpFile = `${this.authFile}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(tmpFile, outputBuffer);
      await fs.rename(tmpFile, this.authFile);
    };

    const next = this._savePromise.then(writeOp, writeOp);
    this._savePromise = next.catch(() => {});
    return next;
  }

  // =========================================================================
  // STATUT PUBLIC POUR L'INTERFACE (Zéro secret transmis)
  // =========================================================================

  getStatus() {
    const hasCreds = !!(this.authCache?.clientId && this.authCache?.clientSecret);
    const hasTokens = !!(this.authCache?.tokens?.refresh_token || this.authCache?.tokens?.access_token);

    return {
      hasCredentials: hasCreds,
      clientIdMasked: this.authCache?.clientId ? `${this.authCache.clientId.slice(0, 14)}...` : null,
      isConnected: hasTokens,
      userEmail: this.authCache?.user?.email || null,
      userName: this.authCache?.user?.name || null,
      selectedCalendarId: this.authCache?.selectedCalendarId || 'primary',
      selectedCalendarSummary: this.authCache?.selectedCalendarSummary || 'Principal',
      lastSyncAt: this.authCache?.lastSyncAt || null
    };
  }

  async saveCredentials(clientId, clientSecret) {
    const cleanId = typeof clientId === 'string' ? clientId.trim() : '';
    const cleanSecret = typeof clientSecret === 'string' ? clientSecret.trim() : '';
    if (!cleanId || !cleanSecret) {
      throw new Error(_t("L'identifiant Client ID et le Client Secret sont requis.", null, this.language));
    }
    if (!this.authCache) {
      this.authCache = this._defaultAuthCache();
    }
    this.authCache.clientId = cleanId;
    this.authCache.clientSecret = cleanSecret;
    await this.saveAuthData();
    return this.getStatus();
  }

  // =========================================================================
  // FLUX D'AUTHENTIFICATION OAUTH 2.0 (Loopback HTTP Server RFC 8252)
  // =========================================================================

  async startLogin() {
    if (!this.authCache?.clientId || !this.authCache?.clientSecret) {
      throw new Error(_t("Veuillez d'abord renseigner vos identifiants Google Cloud (Client ID et Client Secret).", null, this.language));
    }

    // Fermer proprement toute tentative OAuth précédente (et son timer) avant d'ouvrir la nouvelle
    if (typeof this._activeCancel === 'function') {
      try {
        this._activeCancel(_t('Nouvelle tentative de connexion lancée.', null, this.language));
      } catch {}
    } else if (this.activeServer) {
      try { this.activeServer.close(); } catch {}
      this.activeServer = null;
    }

    return new Promise((resolve, reject) => {
      // 1. Démarrer un serveur HTTP local temporaire sur 127.0.0.1 avec port automatique
      const server = http.createServer();
      this.activeServer = server;

      const state = crypto.randomBytes(16).toString('hex');
      let timeoutHandle = null;
      let settled = false;

      const cleanup = () => {
        if (timeoutHandle) {
          clearTimeout(timeoutHandle);
          timeoutHandle = null;
        }
        try { server.close(); } catch {}
        if (typeof server.closeAllConnections === 'function') {
          try { server.closeAllConnections(); } catch {}
        }
        if (this.activeServer === server) {
          this.activeServer = null;
        }
        if (this._activeCancel === cancelSession) {
          this._activeCancel = null;
        }
      };

      const cancelSession = (reason = _t('Authentification annulée.', null, this.language)) => {
        cleanup();
        if (!settled) {
          settled = true;
          reject(new Error(reason));
        }
      };
      this._activeCancel = cancelSession;

      const finishResolve = (status) => {
        cleanup();
        if (!settled) {
          settled = true;
          resolve(status);
        }
      };

      const finishReject = (err) => {
        cleanup();
        if (!settled) {
          settled = true;
          reject(err);
        }
      };

      // Expiration au bout de 5 minutes
      timeoutHandle = setTimeout(() => {
        finishReject(new Error(_t("Délai de connexion Google dépassé (5 minutes).", null, this.language)));
      }, 300000);

      server.on('request', async (req, res) => {
        try {
          const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
          if (!reqUrl.pathname.startsWith('/oauth2callback')) {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('Not Found');
            return;
          }

          const code = reqUrl.searchParams.get('code');
          const returnedState = reqUrl.searchParams.get('state');
          const error = reqUrl.searchParams.get('error');

          if (error) {
            const safeErr = this._escapeHtml(error);
            const htmlLang = _tl(this.language);
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`
              <!DOCTYPE html>
              <html lang="${htmlLang}">
              <head><meta charset="utf-8"><title>${this._escapeHtml(_t('Antigravité - Annulation', null, this.language))}</title></head>
              <body style="font-family: system-ui, -apple-system, sans-serif; background: #0b0f17; color: #f1f5f9; display: flex; align-items: center; justify-content: center; height: 90vh; margin: 0;">
                <div style="background: #131926; border: 1px solid rgba(255,255,255,0.1); padding: 36px 48px; border-radius: 12px; text-align: center; max-width: 480px;">
                  <h2 style="color: #f43f5e; margin-top: 0;">⚠️ ${this._escapeHtml(_t('Connexion annulée', null, this.language))}</h2>
                  <p style="color: #94a3b8; line-height: 1.5;">${this._escapeHtml(_t("L'autorisation a été interrompue ({error}). Vous pouvez fermer cet onglet et réessayer depuis Antigravité.", { error: safeErr }, this.language))}</p>
                </div>
              </body>
              </html>
            `);
            finishReject(new Error(_t("Autorisation refusée par Google : {error}", { error }, this.language)));
            return;
          }

          if (!code || returnedState !== state) {
            res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(_t('Paramètres de sécurité invalides.', null, this.language));
            finishReject(new Error(_t("Vérification d'état (CSRF) échouée lors du retour Google.", null, this.language)));
            return;
          }

          const redirectUri = `http://127.0.0.1:${server.address().port}/oauth2callback`;

          // 2. Échanger le code contre les jetons AVANT d'afficher le succès au navigateur
          const tokenData = await this.exchangeCodeForTokens(code, redirectUri);
          if (settled) {
            try { res.writeHead(409, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Session expired'); } catch {}
            return;
          }
          const prevUserEmail = this.authCache?.user?.email || null;

          // 3. Récupérer l'identité de l'utilisateur connecté
          const userInfo = await this.fetchUserInfo(tokenData.access_token);
          if (settled) {
            try { res.writeHead(409, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Session expired'); } catch {}
            return;
          }

          this.authCache.tokens = tokenData;
          this.authCache.user = userInfo;
          this.authCache.lastSyncAt = null;
          if (prevUserEmail && userInfo && userInfo.email && prevUserEmail !== userInfo.email) {
            this.authCache.selectedCalendarId = 'primary';
            this.authCache.selectedCalendarSummary = 'Principal';
            this.authCache.syncToken = null;
            this.authCache.lastFullRefreshAt = null;
          }

          await this.saveAuthData();

          const successLang = _tl(this.language);
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(`
            <!DOCTYPE html>
            <html lang="${successLang}">
            <head><meta charset="utf-8"><title>${this._escapeHtml(_t('Antigravité - Connexion réussie', null, this.language))}</title></head>
            <body style="font-family: system-ui, -apple-system, sans-serif; background: #0b0f17; color: #f1f5f9; display: flex; align-items: center; justify-content: center; height: 90vh; margin: 0;">
              <div style="background: #131926; border: 1px solid rgba(255,255,255,0.1); padding: 36px 48px; border-radius: 12px; text-align: center; max-width: 480px; box-shadow: 0 12px 30px rgba(0,0,0,0.5);">
                <div style="font-size: 3rem; margin-bottom: 12px;">✅</div>
                <h2 style="color: #38bdf8; margin: 0 0 10px 0;">${this._escapeHtml(_t('Connexion réussie !', null, this.language))}</h2>
                <p style="color: #94a3b8; line-height: 1.5; margin-bottom: 24px;">${this._escapeHtml(_t("Antigravité est désormais connecté à votre compte Google Agenda.", null, this.language))}</p>
                <div style="font-size: 0.85rem; color: #64748b;">${this._escapeHtml(_t("Vous pouvez fermer cet onglet et revenir dans votre application.", null, this.language))}</div>
              </div>
            </body>
            </html>
          `);

          finishResolve(this.getStatus());
        } catch (err) {
          try {
            if (!res.headersSent) {
              const safeMsg = this._escapeHtml(err && err.message ? err.message : _t('Erreur interne', null, this.language));
              const errLang = _tl(this.language);
              res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
              res.end(`
                <!DOCTYPE html>
                <html lang="${errLang}">
                <head><meta charset="utf-8"><title>${this._escapeHtml(_t('Antigravité - Échec de connexion', null, this.language))}</title></head>
                <body style="font-family: system-ui, -apple-system, sans-serif; background: #0b0f17; color: #f1f5f9; display: flex; align-items: center; justify-content: center; height: 90vh; margin: 0;">
                  <div style="background: #131926; border: 1px solid rgba(255,255,255,0.1); padding: 36px 48px; border-radius: 12px; text-align: center; max-width: 480px;">
                    <h2 style="color: #f43f5e; margin-top: 0;">${this._escapeHtml(_t('Échec de la connexion Google', null, this.language))}</h2>
                    <p style="color: #94a3b8; line-height: 1.5;">${this._escapeHtml(_t("Impossible de finaliser l'authentification ({msg}). Veuillez réessayer depuis Antigravité.", { msg: safeMsg }, this.language))}</p>
                  </div>
                </body>
                </html>
              `);
            }
          } catch {}
          finishReject(err);
        }
      });

      // Écouter sur un port aléatoire libre de 127.0.0.1
      server.listen(0, '127.0.0.1', () => {
        const port = server.address().port;
        const redirectUri = `http://127.0.0.1:${port}/oauth2callback`;

        const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        authUrl.searchParams.set('client_id', this.authCache.clientId);
        authUrl.searchParams.set('redirect_uri', redirectUri);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', SCOPES);
        authUrl.searchParams.set('access_type', 'offline');
        authUrl.searchParams.set('prompt', 'consent');
        authUrl.searchParams.set('state', state);

        // Ouvrir dans le véritable navigateur de l'utilisateur
        shell.openExternal(authUrl.toString());
      });

      server.on('error', (err) => {
        finishReject(new Error(_t("Impossible de démarrer le serveur local d'authentification : {msg}", { msg: err.message }, this.language)));
      });
    });
  }

  _timeoutSignal(ms = 15000) {
    return (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function')
      ? AbortSignal.timeout(ms)
      : undefined;
  }

  async exchangeCodeForTokens(code, redirectUri) {
    const params = new URLSearchParams({
      code,
      client_id: this.authCache.clientId,
      client_secret: this.authCache.clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code'
    });

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
      signal: this._timeoutSignal()
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(_t("Erreur échange jetons ({status}) : {errText}", { status: res.status, errText }, this.language));
    }

    const json = await res.json();
    const expiresIn = Number(json.expires_in) || 3600;
    return {
      access_token: json.access_token,
      refresh_token: json.refresh_token || this.authCache?.tokens?.refresh_token,
      expiry_date: Date.now() + (expiresIn * 1000),
      scope: json.scope,
      token_type: json.token_type
    };
  }

  async fetchUserInfo(accessToken) {
    const res = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: this._timeoutSignal()
    });
    if (!res.ok) return { email: 'compte-connecte@google.com', name: _t('Utilisateur Google', null, this.language) };
    const json = await res.json();
    return {
      id: json.id,
      email: json.email,
      name: json.name,
      picture: json.picture
    };
  }

  // =========================================================================
  // GESTION DU JETON ACTIF & RENOUVELLEMENT AUTOMATIQUE
  // =========================================================================

  async getValidAccessToken() {
    if (!this.authCache?.tokens) {
      const err = new Error(_t("Aucun compte Google n'est actuellement connecté.", null, this.language));
      err.code = 'NOT_CONNECTED';
      throw err;
    }

    const { tokens } = this.authCache;
    // Si le jeton est valide encore au moins 5 minutes, on le réutilise
    if (tokens.access_token && tokens.expiry_date && (Date.now() < tokens.expiry_date - 300000)) {
      return tokens.access_token;
    }

    // Mutualiser tout renouvellement concurrent via un verrou partagé
    if (this._refreshPromise) {
      return this._refreshPromise;
    }

    this._refreshPromise = (async () => {
      const currentTokens = this.authCache?.tokens;
      if (!currentTokens) {
        const err = new Error(_t("Aucun compte Google n'est actuellement connecté.", null, this.language));
        err.code = 'NOT_CONNECTED';
        throw err;
      }
      if (currentTokens.access_token && currentTokens.expiry_date && (Date.now() < currentTokens.expiry_date - 300000)) {
        return currentTokens.access_token;
      }
      if (!currentTokens.refresh_token) {
        const err = new Error(_t("Jeton expiré et aucun jeton de renouvellement disponible. Veuillez vous reconnecter.", null, this.language));
        err.code = 'AUTH_EXPIRED';
        throw err;
      }

      const params = new URLSearchParams({
        client_id: this.authCache.clientId,
        client_secret: this.authCache.clientSecret,
        refresh_token: currentTokens.refresh_token,
        grant_type: 'refresh_token'
      });

      const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
        signal: this._timeoutSignal()
      });

      if (!res.ok) {
        const errText = await res.text();
        let errJson = null;
        try { errJson = JSON.parse(errText); } catch {}
        const isInvalidGrant = (errJson && errJson.error === 'invalid_grant') || /invalid_grant/i.test(errText);

        if (isInvalidGrant || res.status === 401) {
          this.authCache.tokens = null;
          this.authCache.syncToken = null;
          await this.saveAuthData().catch(() => {});
        }

        const err = new Error(_t("Échec du renouvellement de session ({status}). Veuillez vous reconnecter : {errText}", { status: res.status, errText }, this.language));
        err.status = res.status;
        err.code = isInvalidGrant ? 'INVALID_GRANT' : 'AUTH_EXPIRED';
        throw err;
      }

      const json = await res.json();
      const expiresIn = Number(json.expires_in) || 3600;
      currentTokens.access_token = json.access_token;
      currentTokens.expiry_date = Date.now() + (expiresIn * 1000);
      if (json.refresh_token) currentTokens.refresh_token = json.refresh_token;

      await this.saveAuthData();
      return currentTokens.access_token;
    })();

    try {
      return await this._refreshPromise;
    } finally {
      this._refreshPromise = null;
    }
  }

  // =========================================================================
  // DÉCONNEXION & RÉVOCATION
  // =========================================================================

  async disconnect() {
    if (!this.authCache) this.authCache = this._defaultAuthCache();
    const revokeToken = this.authCache?.tokens?.refresh_token || this.authCache?.tokens?.access_token;
    if (revokeToken) {
      try {
        await fetch('https://oauth2.googleapis.com/revoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: revokeToken }).toString(),
          signal: this._timeoutSignal()
        });
      } catch (err) {
        console.warn("Révocation distante échouée :", err.message);
      }
    }

    // Conserver clientId et clientSecret pour simplifier une future reconnexion
    this.authCache.tokens = null;
    this.authCache.user = null;
    this.authCache.selectedCalendarId = 'primary';
    this.authCache.selectedCalendarSummary = 'Principal';
    this.authCache.syncToken = null;
    this.authCache.lastSyncAt = null;
    this.authCache.lastFullRefreshAt = null;

    await this.saveAuthData();
    return this.getStatus();
  }

  // =========================================================================
  // GESTION DES CALENDRIERS
  // =========================================================================

  async listCalendars() {
    const accessToken = await this.getValidAccessToken();

    const res = await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList', {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: this._timeoutSignal()
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(_t("Impossible de lister les calendriers ({status}) : {errText}", { status: res.status, errText }, this.language));
    }

    const json = await res.json();
    return (json.items || []).map(cal => ({
      id: cal.id,
      summary: cal.summary || _t('(Sans titre)', null, this.language),
      description: cal.description || '',
      primary: !!cal.primary,
      backgroundColor: cal.backgroundColor || '#3b82f6',
      accessRole: cal.accessRole
    }));
  }

  async selectCalendar(calendarId, calendarSummary = '') {
    if (!this.authCache) this.authCache = this._defaultAuthCache();
    this.authCache.selectedCalendarId = calendarId;
    this.authCache.selectedCalendarSummary = calendarSummary || calendarId;
    // Réinitialiser le syncToken et l'horodatage de rafraîchissement complet car le calendrier cible change
    this.authCache.syncToken = null;
    this.authCache.lastFullRefreshAt = null;
    await this.saveAuthData();
    return this.getStatus();
  }
}

module.exports = new GoogleAuthService();
