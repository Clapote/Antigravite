const { contextBridge, ipcRenderer } = require('electron');

let _currentLang = 'fr';
const _SUPPORTED_LANGS = ['fr', 'en', 'de', 'es'];
const _PRELOAD_I18N = {
  en: {
    'Erreur Google Agenda': 'Google Calendar Error',
    'Les données de sauvegarde sont invalides.': 'Backup data is invalid.',
    'Nom de fichier ou chemin de sauvegarde invalide.': 'Invalid backup file name or path.',
    'Identifiants requis.': 'Credentials required.',
    'ID calendrier requis.': 'Calendar ID required.'
  },
  de: {
    'Erreur Google Agenda': 'Google-Kalender-Fehler',
    'Les données de sauvegarde sont invalides.': 'Die Sicherungsdaten sind ungültig.',
    'Nom de fichier ou chemin de sauvegarde invalide.': 'Ungültiger Sicherungsdateiname oder -pfad.',
    'Identifiants requis.': 'Zugangsdaten erforderlich.',
    'ID calendrier requis.': 'Kalender-ID erforderlich.'
  },
  es: {
    'Erreur Google Agenda': 'Error de Google Calendar',
    'Les données de sauvegarde sont invalides.': 'Los datos de respaldo no son válidos.',
    'Nom de fichier ou chemin de sauvegarde invalide.': 'Nombre de archivo o ruta de respaldo no válidos.',
    'Identifiants requis.': 'Credenciales obligatorias.',
    'ID calendrier requis.': 'ID de calendario obligatorio.'
  }
};

function _normalizeLang(lang) {
  if (!lang || typeof lang !== 'string') return 'fr';
  const base = lang.trim().toLowerCase().replace('_', '-').split('-')[0];
  return _SUPPORTED_LANGS.includes(base) ? base : 'fr';
}

function _t(frKey) {
  const dict = _PRELOAD_I18N[_currentLang];
  return (dict && dict[frKey]) ? dict[frKey] : frKey;
}

ipcRenderer.on('antigravite:language-changed', (_event, lang) => {
  _currentLang = _normalizeLang(lang);
});

ipcRenderer.invoke('antigravite:get-desktop-prefs')
  .then((prefs) => {
    if (prefs && prefs.language) {
      _currentLang = _normalizeLang(prefs.language);
    }
  })
  .catch(() => {});

async function invokeStructuredGoogle(channel, payload) {
  const res = await ipcRenderer.invoke(channel, payload);
  if (res && res.__ipcError) {
    const err = new Error(res.message || _t('Erreur Google Agenda'));
    if (res.code) err.code = res.code;
    if (res.status) err.status = res.status;
    throw err;
  }
  return res;
}

contextBridge.exposeInMainWorld('AntigraviteAPI', Object.freeze({
  getAppVersion: () => ipcRenderer.invoke('antigravite:get-app-version'),

  // Mises à jour automatiques (Services / electron-updater)
  updater: Object.freeze({
    getVersion: () => ipcRenderer.invoke('antigravite:get-app-version'),
    getStatus: () => ipcRenderer.invoke('antigravite:updater-get-status'),
    checkForUpdates: (force) => ipcRenderer.invoke('antigravite:updater-check', !!force),
    downloadUpdate: () => ipcRenderer.invoke('antigravite:updater-download'),
    installUpdate: () => ipcRenderer.invoke('antigravite:updater-install'),
    enableMockMode: () => ipcRenderer.invoke('antigravite:updater-enable-mock'),
    onStatusChanged: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const handler = (_event, data) => callback(data);
      ipcRenderer.on('antigravite:updater-status-changed', handler);
      return () => {
        ipcRenderer.removeListener('antigravite:updater-status-changed', handler);
      };
    },
    onTriggerMockUpdate: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const handler = () => callback();
      ipcRenderer.on('antigravite:trigger-mock-update', handler);
      return () => {
        ipcRenderer.removeListener('antigravite:trigger-mock-update', handler);
      };
    }
  }),

  // Sauvegardes locales physiques
  saveBackup: (data) => {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return Promise.reject(new Error(_t('Les données de sauvegarde sont invalides.')));
    }
    return ipcRenderer.invoke('antigravite:save-backup', data);
  },

  readBackup: (filenameOrPath) => {
    if (!filenameOrPath || typeof filenameOrPath !== 'string') {
      return Promise.reject(new Error(_t('Nom de fichier ou chemin de sauvegarde invalide.')));
    }
    return ipcRenderer.invoke('antigravite:read-backup', filenameOrPath);
  },

  listBackups: () => {
    return ipcRenderer.invoke('antigravite:list-backups');
  },

  deleteBackupFile: (filenameOrPath) => {
    if (!filenameOrPath || typeof filenameOrPath !== 'string') {
      return Promise.resolve({ deleted: false });
    }
    return ipcRenderer.invoke('antigravite:delete-backup-file', filenameOrPath);
  },

  pruneBackups: (maxCount) => {
    return ipcRenderer.invoke('antigravite:prune-backups', Number(maxCount));
  },

  getBackupDirectory: () => {
    return ipcRenderer.invoke('antigravite:get-backup-directory');
  },

  selectBackupDirectory: () => {
    return ipcRenderer.invoke('antigravite:select-backup-directory');
  },

  resetBackupDirectory: () => {
    return ipcRenderer.invoke('antigravite:reset-backup-directory');
  },

  openBackupDirectory: () => {
    return ipcRenderer.invoke('antigravite:open-backup-directory');
  },

  copyBackupsToDirectory: (fromDir, toDir) => {
    return ipcRenderer.invoke('antigravite:copy-backups-to-directory', { fromDir, toDir });
  },

  system: Object.freeze({
    getDesktopPrefs: () => ipcRenderer.invoke('antigravite:get-desktop-prefs'),
    setDesktopPrefs: (prefs) => {
      const safePrefs = {};
      if (prefs && typeof prefs === 'object' && !Array.isArray(prefs)) {
        if (prefs.language !== undefined) {
          _currentLang = _normalizeLang(prefs.language);
          safePrefs.language = _currentLang;
        }
        if (prefs.runInBackgroundOnClose !== undefined) safePrefs.runInBackgroundOnClose = !!prefs.runInBackgroundOnClose;
        if (prefs.performanceMode !== undefined) safePrefs.performanceMode = String(prefs.performanceMode);
        if (prefs.gpuCompatibilityMode !== undefined) safePrefs.gpuCompatibilityMode = !!prefs.gpuCompatibilityMode;
        if (prefs.backupDirectory === null) safePrefs.backupDirectory = null;
      }
      return ipcRenderer.invoke('antigravite:set-desktop-prefs', safePrefs);
    },
    onLanguageChanged: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const handler = (_event, lang) => callback(lang);
      ipcRenderer.on('antigravite:language-changed', handler);
      return () => {
        ipcRenderer.removeListener('antigravite:language-changed', handler);
      };
    },
    setStartupSetting: (enabled) => ipcRenderer.invoke('antigravite:set-startup-setting', !!enabled),
    getCacheStats: () => ipcRenderer.invoke('antigravite:get-cache-stats'),
    clearCache: () => ipcRenderer.invoke('antigravite:clear-cache'),
    getPerfDiagnostics: () => ipcRenderer.invoke('antigravite:get-perf-diagnostics')
  }),

  wallpaper: Object.freeze({
    save: (dataUrl) => ipcRenderer.invoke('antigravite:save-custom-wallpaper', dataUrl),
    load: () => ipcRenderer.invoke('antigravite:load-custom-wallpaper'),
    clear: () => ipcRenderer.invoke('antigravite:clear-custom-wallpaper')
  }),

  openExternal: (url) => {
    return ipcRenderer.invoke('antigravite:open-external', url);
  },

  quitApp: () => {
    return ipcRenderer.invoke('antigravite:quit-app');
  },

  toggleWindow: () => {
    return ipcRenderer.invoke('antigravite:toggle-window-visibility');
  },

  // Contrôles de fenêtre intégrés
  windowControls: Object.freeze({
    minimize: () => ipcRenderer.invoke('antigravite:window-minimize'),
    maximize: () => ipcRenderer.invoke('antigravite:window-maximize'),
    close: () => ipcRenderer.invoke('antigravite:window-close'),
    isMaximized: () => ipcRenderer.invoke('antigravite:window-is-maximized'),
    onMaximizeChanged: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const handler = (_event, isMaximized) => callback(isMaximized);
      ipcRenderer.on('antigravite:window-maximize-changed', handler);
      return () => {
        ipcRenderer.removeListener('antigravite:window-maximize-changed', handler);
      };
    },
    onVisibilityChanged: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const handler = (_event, payload) => callback(payload);
      ipcRenderer.on('antigravite:window-visibility', handler);
      return () => {
        ipcRenderer.removeListener('antigravite:window-visibility', handler);
      };
    }
  }),

  setTitleBarOverlay: (options) => {
    return ipcRenderer.invoke('antigravite:set-title-bar-overlay', options);
  },

  // Notifications Windows
  showNotification: (options) => {
    if (!options || typeof options !== 'object') {
      return Promise.resolve(false);
    }
    return ipcRenderer.invoke('antigravite:show-notification', options);
  },

  onNotificationClicked: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, action) => callback(action);
    ipcRenderer.on('antigravite:notification-clicked', handler);
    return () => {
      ipcRenderer.removeListener('antigravite:notification-clicked', handler);
    };
  },

  // Gestionnaire de Musique & Ambiance
  music: Object.freeze({
    listLocalTracks: (options) => ipcRenderer.invoke('antigravite:list-local-music', options || {}),
    openMusicFolder: () => ipcRenderer.invoke('antigravite:open-music-folder'),
    selectAndCopyMusic: () => ipcRenderer.invoke('antigravite:select-and-copy-music'),
    copyMusicFiles: (filePaths) => ipcRenderer.invoke('antigravite:copy-music-files', filePaths),
    openPersonalMusicFolder: () => ipcRenderer.invoke('antigravite:open-personal-music-folder'),
    getPersonalMusicPath: () => ipcRenderer.invoke('antigravite:get-personal-music-path')
  }),

  // Intégration Google Agenda sécurisée (Phase 2)
  google: Object.freeze({
    getStatus: () => ipcRenderer.invoke('antigravite:google-get-status'),
    saveCredentials: (clientId, clientSecret) => {
      if (!clientId || !clientSecret) return Promise.reject(new Error(_t('Identifiants requis.')));
      return ipcRenderer.invoke('antigravite:google-save-credentials', { clientId, clientSecret });
    },
    startLogin: () => ipcRenderer.invoke('antigravite:google-start-login'),
    disconnect: () => ipcRenderer.invoke('antigravite:google-disconnect'),
    listCalendars: () => ipcRenderer.invoke('antigravite:google-list-calendars'),
    selectCalendar: (calendarId, calendarSummary) => {
      if (!calendarId) return Promise.reject(new Error(_t('ID calendrier requis.')));
      return ipcRenderer.invoke('antigravite:google-select-calendar', { calendarId, calendarSummary });
    },
    fetchEvents: (options) => ipcRenderer.invoke('antigravite:google-fetch-events', options || {}),
    createEvent: (eventData) => invokeStructuredGoogle('antigravite:google-create-event', eventData),
    updateEvent: (googleId, eventData, calendarId, expectedEtag) => invokeStructuredGoogle('antigravite:google-update-event', { googleId, eventData, calendarId, expectedEtag }),
    deleteEvent: (googleId, calendarId) => invokeStructuredGoogle('antigravite:google-delete-event', { googleId, calendarId })
  })
}));
