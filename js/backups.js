/**
 * Antigravité - Module de Sauvegardes Locales
 * 
 * Principes impératifs :
 * - Les données personnelles doivent être conservées localement sur le PC.
 * - Système de sauvegarde locale dès la première phase.
 * - Sauvegardes physiques complètes sur le disque (%APPDATA%/Antigravite/backups/).
 * - Allègement du localStorage (seules les métadonnées sont conservées par défaut pour éviter QuotaExceededError).
 * - Rétrocompatibilité totale avec les sauvegardes existantes et le mode hors-ligne.
 */

var _t = (typeof _t === 'function') ? _t : function (s, v) { if (typeof I18nManager !== 'undefined' && typeof I18nManager.t === 'function') return I18nManager.t(s, v); if (!v || typeof s !== 'string') return s; return s.replace(/\{([a-zA-Z0-9_]+)\}/g, function (_, k) { return (v[k] !== undefined && v[k] !== null) ? String(v[k]) : _; }); };
var _tp = (typeof _tp === 'function') ? _tp : function (c, sFr, pFr, v) { if (typeof I18nManager !== 'undefined' && typeof I18nManager.tp === 'function') return I18nManager.tp(c, sFr, pFr, v); var r = (Math.abs(Number(c) || 0) >= 2) ? (pFr || sFr) : sFr; var m = Object.assign({ count: c }, v || {}); return r.replace(/\{([a-zA-Z0-9_]+)\}/g, function (_, k) { return (m[k] !== undefined && m[k] !== null) ? String(m[k]) : _; }); };
var _tl = (typeof _tl === 'function') ? _tl : function () { return (typeof I18nManager !== 'undefined' && typeof I18nManager.getLocale === 'function') ? I18nManager.getLocale() : 'fr-FR'; };

const BackupManager = {
  _autoBackupPendingOnWake: false,

  init(options = {}) {
    if (this.initialized) {
      this.render();
      return;
    }
    this.initialized = true;
    const deferStartupIO = !!(options && options.deferStartupIO);
    if (!deferStartupIO) {
      this.render();
    }
    this.bindEvents();
    if (!deferStartupIO) {
      this.migrateLegacyBackups();
      this.checkAutoBackup();
    }
    this.setupAutoBackupScheduler();
  },

  async runStartupMaintenance() {
    await this.migrateLegacyBackups();
    await this.checkAutoBackup();
  },

  onAppResume() {
    if (this._autoBackupPendingOnWake) {
      this._autoBackupPendingOnWake = false;
      this.checkAutoBackup();
    }
  },

  getStorage() {
    if (typeof StorageManager !== 'undefined') return StorageManager;
    if (typeof window !== 'undefined' && window.StorageManager) return window.StorageManager;
    return null;
  },

  bindEvents() {
    if (typeof document === 'undefined') return;

    // Bouton de sauvegarde manuelle immédiate
    const btnCreate = document.getElementById('btn-create-backup');
    if (btnCreate) {
      btnCreate.addEventListener('click', () => this.createManualBackup());
    }

    // Bouton dans la barre latérale
    const btnQuick = document.getElementById('sidebar-quick-backup');
    if (btnQuick) {
      btnQuick.addEventListener('click', () => this.createManualBackup());
    }

    // Bouton exporter JSON complet
    const btnExport = document.getElementById('btn-export-backup-file');
    if (btnExport) {
      btnExport.addEventListener('click', () => this.exportCurrentDataAsFile());
    }

    // Input fichier import
    const inputImport = document.getElementById('backup-file-input');
    if (inputImport) {
      inputImport.addEventListener('change', (e) => this.handleFileImport(e));
    }
  },

  getAll() {
    const storage = this.getStorage();
    return storage ? storage.getBackups() : [];
  },

  saveAll(backups) {
    const storage = this.getStorage();
    if (storage) storage.saveBackups(backups);
    this.render();
  },

  // Récupération sécurisée et rétrocompatible du contenu d'une sauvegarde
  async getBackupPayload(backup) {
    if (!backup) throw new Error(_t("Sauvegarde non spécifiée ou introuvable."));

    // 1. Si le payload est présent en mémoire locale (anciennes sauvegardes ou mode secours navigateur)
    if (backup.payload && typeof backup.payload === 'object') {
      return backup.payload;
    }

    // 2. Si une sauvegarde physique existe sur le disque et qu'Electron est disponible
    const api = (typeof window !== 'undefined' && window.AntigraviteAPI) ? window.AntigraviteAPI : null;
    if (api && typeof api.readBackup === 'function') {
      const target = backup.diskPath || backup.filename;
      if (target) {
        try {
          const diskData = await api.readBackup(target);
          if (diskData && typeof diskData === 'object') {
            return diskData;
          }
        } catch (err) {
          console.warn("[BackupManager] Impossible de lire la sauvegarde sur disque via", target, err);
        }
      }
    }

    throw new Error(_t("Le contenu complet de cette sauvegarde est indisponible (fichier physique introuvable et payload absent)."));
  },

  // Création d'une sauvegarde
  async createManualBackup(label = null) {
    const resolvedLabel = label || _t("Sauvegarde manuelle");
    const btnQuick = (typeof document !== 'undefined') ? document.getElementById('sidebar-quick-backup') : null;
    if (btnQuick) {
      btnQuick.classList.add('backup-saving');
    }

    const storage = this.getStorage();
    const fullData = storage ? storage.getFullExport() : { tasks: [], projects: [], events: [], notes: [], settings: {} };
    const now = new Date();
    const id = 'backup-' + now.getTime();
    const timestampStr = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `antigravite_backup_${timestampStr}.json`;
    const dataString = JSON.stringify(fullData);
    const sizeKb = (typeof Blob !== 'undefined') ? (new Blob([dataString]).size / 1024).toFixed(1) : (Buffer.byteLength(dataString, 'utf8') / 1024).toFixed(1);

    const backupRecord = {
      id: id,
      filename: filename,
      label: resolvedLabel,
      createdAt: now.toISOString(),
      size: _t('{size} Ko', { size: sizeKb }),
      counts: {
        tasks: (fullData.tasks || []).length,
        projects: (fullData.projects || []).length,
        events: (fullData.events || []).length,
        notes: (fullData.notes || []).length
      },
      diskPath: null,
      hasPhysicalBackup: false,
      payload: null // Allégé dès lors que le fichier physique prend le relais
    };

    let physicalSaved = false;
    let diskErrorMsg = null;
    const api = (typeof window !== 'undefined' && window.AntigraviteAPI) ? window.AntigraviteAPI : null;
    try {
      if (api && typeof api.saveBackup === 'function') {
        const result = await api.saveBackup(fullData);
        if (result && result.path) {
          if (result.filename) {
            backupRecord.filename = result.filename;
          }
          backupRecord.diskPath = result.path;
          backupRecord.hasPhysicalBackup = true;
          physicalSaved = true;
        } else {
          throw new Error((result && result.error) || _t("Chemin de sauvegarde manquant dans la réponse."));
        }
      }
    } catch (diskErr) {
      console.warn("[BackupManager] Échec de sauvegarde physique sur le disque :", diskErr);
      diskErrorMsg = diskErr && diskErr.message ? diskErr.message : String(diskErr);
      // Fallback : si l'écriture disque échoue, conserver le payload dans localStorage pour éviter toute perte
      backupRecord.payload = fullData;
      backupRecord.hasPhysicalBackup = false;
    }

    // Si nous ne sommes pas dans Electron ou si la sauvegarde physique a échoué, conserver le payload en secours
    if (!physicalSaved) {
      backupRecord.payload = fullData;
      backupRecord.hasPhysicalBackup = false;
    }

    try {
      const storage = this.getStorage();
      const settings = storage && typeof storage.getSettings === 'function' ? storage.getSettings() : {};
      const maxRetention = Math.max(1, Number(settings.backupRetentionCount) || 20);

      const backups = this.getAll();
      backups.unshift(backupRecord);

      // Appliquer la rétention configurée (localStorage + disque)
      while (backups.length > maxRetention) {
        backups.pop();
      }

      this.saveAll(backups);

      if (api && typeof api.pruneBackups === 'function') {
        try {
          await api.pruneBackups(maxRetention);
        } catch (pruneErr) {
          console.warn("[BackupManager] Purge physique des anciens instantanés :", pruneErr);
        }
      }

      if (btnQuick) {
        btnQuick.classList.remove('backup-saving');
        btnQuick.classList.add('backup-success');
        setTimeout(() => {
          btnQuick.classList.remove('backup-success');
        }, 1200);
      }

      if (typeof window !== 'undefined' && window.App && typeof window.App.showToast === 'function') {
        if (physicalSaved) {
          window.App.showToast(
            _t('Sauvegarde "{filename}" créée avec succès ({size} Ko)', { filename: backupRecord.filename, size: sizeKb }),
            "success"
          );
        } else {
          window.App.showToast(
            _t('Avertissement : la sauvegarde physique sur le disque a échoué{err}. Les données restent préservées en mémoire locale.', { err: diskErrorMsg ? ` (${diskErrorMsg})` : '' }),
            "warning"
          );
        }
      }

      return backupRecord;
    } catch (err) {
      if (physicalSaved && backupRecord.diskPath && api && typeof api.deleteBackupFile === 'function') {
        try { await api.deleteBackupFile(backupRecord.diskPath); } catch (_) {}
      }
      if (btnQuick) {
        btnQuick.classList.remove('backup-saving');
      }
      console.error("Erreur lors de l'enregistrement de l'instantané :", err);

      if (typeof window !== 'undefined' && window.App && typeof window.App.showToast === 'function') {
        window.App.showToast(
          _t("Échec de l'enregistrement de la sauvegarde : {error}", { error: err.message }),
          "error"
        );
      }

      throw err;
    }
  },

  // Restauration d'une sauvegarde
  async restoreBackup(id) {
    const backup = this.getAll().find(b => b.id === id);
    if (!backup) {
      if (typeof alert === 'function') alert(_t("Sauvegarde introuvable."));
      return;
    }

    const confirmMsg = _t("Êtes-vous certain de vouloir restaurer la sauvegarde du {date} ?\n\nAttention : les données actuelles seront remplacées par celles de la sauvegarde.", { date: new Date(backup.createdAt).toLocaleString(_tl()) });
    let canConfirm = true;
    if (typeof window !== 'undefined' && window.App && typeof window.App.confirm === 'function') {
      canConfirm = await window.App.confirm({
        title: _t("Restauration de sauvegarde"),
        message: confirmMsg,
        confirmText: _t("Restaurer les données"),
        danger: true,
        icon: "⏪"
      });
    } else if (typeof confirm === 'function') {
      canConfirm = confirm(confirmMsg);
    }
    if (!canConfirm) return;

    try {
      const payload = await this.getBackupPayload(backup);
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new Error(_t("Le contenu de la sauvegarde est invalide ou corrompu."));
      }
      const storage = this.getStorage();
      if (storage) storage.restoreFullExport(payload);

      if (typeof window !== 'undefined') {
        if (window.TasksManager) TasksManager.render();
        if (window.ProjectsManager) ProjectsManager.render();
        if (window.AgendaManager) AgendaManager.render();
        if (window.NotesManager) NotesManager.render();
        if (window.TrashManager && typeof window.TrashManager.render === 'function') window.TrashManager.render();
        if (window.SettingsManager && typeof window.SettingsManager.render === 'function') window.SettingsManager.render();
        if (window.App) {
          if (typeof window.App.applyAppearanceSettings === 'function') window.App.applyAppearanceSettings();
          if (typeof window.App.applySidebarTabsVisibility === 'function') window.App.applySidebarTabsVisibility();
          window.App.updateDashboard();
          window.App.showToast(_t("Restauration réussie !"), "success");
        }
        this.render();
      }
    } catch (err) {
      if (typeof window !== 'undefined' && window.App && typeof window.App.alert === 'function') {
        window.App.alert({ title: _t("Erreur de restauration"), message: err.message, type: "error" });
      } else if (typeof alert === 'function') {
        alert(_t("Erreur lors de la restauration : {error}", { error: err.message }));
      } else {
        console.error("Erreur lors de la restauration :", err.message);
      }
    }
  },

  // Télécharger le fichier JSON de la sauvegarde sur le PC
  async downloadBackupFile(id) {
    const backup = this.getAll().find(b => b.id === id);
    if (!backup) return;

    try {
      const payload = await this.getBackupPayload(backup);
      if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof document !== 'undefined') {
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = backup.filename;
        a.click();
        URL.revokeObjectURL(url);
      }
      if (typeof window !== 'undefined' && window.App && typeof window.App.showToast === 'function') {
        window.App.showToast(_t("Fichier de sauvegarde téléchargé"), "info");
      }
    } catch (err) {
      if (typeof alert === 'function') alert(_t("Impossible de télécharger le fichier de sauvegarde : {error}", { error: err.message }));
      else console.error("Impossible de télécharger :", err.message);
    }
  },

  // Exporter directement les données actuelles
  exportCurrentDataAsFile() {
    const storage = this.getStorage();
    const fullData = storage ? storage.getFullExport() : {};
    const timestampStr = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `antigravite_donnees_${timestampStr}.json`;
    if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof document !== 'undefined') {
      const blob = new Blob([JSON.stringify(fullData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    }
    if (typeof window !== 'undefined' && window.App && typeof window.App.showToast === 'function') {
      window.App.showToast(_t("Export complet terminé"), "success");
    }
  },

  // Importer un fichier JSON de sauvegarde externe
  async handleFileImport(event) {
    const file = event.target && event.target.files && event.target.files[0];
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);

      if (
        !parsed ||
        typeof parsed !== 'object' ||
        !Array.isArray(parsed.tasks) ||
        !Array.isArray(parsed.projects) ||
        !Array.isArray(parsed.events) ||
        !Array.isArray(parsed.notes)
      ) {
        throw new Error(_t("La structure du fichier de sauvegarde est invalide."));
      }

      const confirmMsg = _t('Confirmez-vous l\'import du fichier "{name}" ?\n\nAttention : les données actuelles seront remplacées.', { name: file.name });
      let canConfirm = true;
      if (typeof window !== 'undefined' && window.App && typeof window.App.confirm === 'function') {
        canConfirm = await window.App.confirm({
          title: _t("Import de sauvegarde"),
          message: confirmMsg,
          confirmText: _t("Importer les données"),
          danger: true,
          icon: "📥"
        });
      } else if (typeof confirm === 'function') {
        canConfirm = confirm(confirmMsg);
      }
      if (!canConfirm) return;

      // Étape 1 : sauvegarder l'état actuel AVANT de le remplacer.
      // Si cette sauvegarde échoue, l'import est interrompu.
      await this.createManualBackup(_t('Avant import de {name}', { name: file.name }));

      // Étape 2 : importer les données seulement après la sauvegarde.
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error(_t("Format de fichier JSON de sauvegarde invalide."));
      }
      const storage = this.getStorage();
      if (storage) storage.restoreFullExport(parsed);

      // Étape 3 : actualiser l'interface complète.
      if (typeof window !== 'undefined') {
        if (window.TasksManager) TasksManager.render();
        if (window.ProjectsManager) ProjectsManager.render();
        if (window.AgendaManager) AgendaManager.render();
        if (window.NotesManager) NotesManager.render();
        if (window.TrashManager && typeof window.TrashManager.render === 'function') window.TrashManager.render();
        if (window.SettingsManager && typeof window.SettingsManager.render === 'function') window.SettingsManager.render();

        if (window.App) {
          if (typeof window.App.applyAppearanceSettings === 'function') window.App.applyAppearanceSettings();
          if (typeof window.App.applySidebarTabsVisibility === 'function') window.App.applySidebarTabsVisibility();
          window.App.updateDashboard();
          window.App.showToast(
            _t("Import réussi ! L'état précédent a été sauvegardé sur le disque."),
            "success"
          );
        }
        this.render();
      }
    } catch (err) {
      console.error("Erreur lors de l'import ou de la sauvegarde :", err);
      if (typeof window !== 'undefined' && window.App && typeof window.App.alert === 'function') {
        window.App.alert({ title: _t("Échec de l'import"), message: err.message, type: "error" });
      } else if (typeof alert === 'function') {
        alert(_t("L'import ou la sauvegarde a échoué : {error}", { error: err.message }));
      }
    } finally {
      if (event.target) event.target.value = '';
    }
  },

  async deleteBackup(id) {
    const confirmMsg = _t("Voulez-vous supprimer cet instantané de sauvegarde ?");
    let canConfirm = true;
    if (typeof window !== 'undefined' && window.App && typeof window.App.confirm === 'function') {
      canConfirm = await window.App.confirm({
        title: _t("Supprimer l'instantané"),
        message: confirmMsg,
        confirmText: _t("Supprimer"),
        danger: true,
        icon: "🗑️"
      });
    } else if (typeof confirm === 'function') {
      canConfirm = confirm(confirmMsg);
    }
    if (!canConfirm) return;

    const existingBackups = this.getAll();
    const targetBackup = existingBackups.find(b => b.id === id);
    const backups = existingBackups.filter(b => b.id !== id);
    this.saveAll(backups);

    const api = (typeof window !== 'undefined' && window.AntigraviteAPI) ? window.AntigraviteAPI : null;
    if (targetBackup && api && typeof api.deleteBackupFile === 'function') {
      const target = targetBackup.diskPath || targetBackup.filename;
      if (target) {
        api.deleteBackupFile(target).catch(() => {});
      }
    }
    if (typeof window !== 'undefined' && window.App && typeof window.App.showToast === 'function') {
      window.App.showToast(_t("Instantané supprimé"), "info");
    }
  },

  getConfiguredFrequencyHours(settingsObj = null) {
    const storage = this.getStorage();
    const settings = settingsObj || (storage && typeof storage.getSettings === 'function' ? storage.getSettings() : {});
    if (settings.autoBackupFrequencyHours !== undefined && settings.autoBackupFrequencyHours !== null) {
      const n = Number(settings.autoBackupFrequencyHours);
      if (!isNaN(n) && n >= 0) return n;
    }
    return settings.autoBackupOnLaunch === false ? 0 : 24;
  },

  getConfiguredRetentionCount(settingsObj = null) {
    const storage = this.getStorage();
    const settings = settingsObj || (storage && typeof storage.getSettings === 'function' ? storage.getSettings() : {});
    return Math.max(1, parseInt(settings.backupRetentionCount, 10) || 20);
  },

  async applyRetentionCount(maxCount, shouldPruneDisk = true) {
    const limit = Math.max(1, parseInt(maxCount, 10) || 20);
    const backups = this.getAll();
    let trimmed = false;
    if (backups.length > limit) {
      this.saveAll(backups.slice(0, limit));
      trimmed = true;
    }
    const api = (typeof window !== 'undefined' && window.AntigraviteAPI) ? window.AntigraviteAPI : null;
    if (shouldPruneDisk && api && typeof api.pruneBackups === 'function') {
      try {
        const res = await api.pruneBackups(limit);
        return { trimmed, removedCount: (res && res.removedCount) || 0 };
      } catch (err) {
        console.warn("[BackupManager] Erreur purge rétention disque :", err);
      }
    }
    return { trimmed, removedCount: 0 };
  },

  setupAutoBackupScheduler() {
    if (this._autoBackupTimer) {
      clearInterval(this._autoBackupTimer);
      this._autoBackupTimer = null;
    }
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const freqHours = this.getConfiguredFrequencyHours();
    if (freqHours <= 0) return;

    // Vérification périodique légère (toutes les 15 min minimum, ou moitié de l'intervalle configuré)
    const checkEveryMs = Math.max(15 * 60 * 1000, Math.min(60 * 60 * 1000, (freqHours * 3600 * 1000) / 2));
    this._autoBackupTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden === true) {
        // En veille / tray, différer la sérialisation JSON et les I/O disque au réveil
        this._autoBackupPendingOnWake = true;
        return;
      }
      this.checkAutoBackup();
    }, checkEveryMs);
    if (this._autoBackupTimer && typeof this._autoBackupTimer.unref === 'function') {
      this._autoBackupTimer.unref();
    }
    if (!this._wakeListenerBound && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      this._wakeListenerBound = true;
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
          this.onAppResume();
        }
      });
    }
  },

  // Migration douce et prudente des anciennes sauvegardes pour alléger localStorage
  async migrateLegacyBackups() {
    try {
      const backups = this.getAll();
      if (!Array.isArray(backups) || backups.length === 0) return;

      let diskFilenames = new Set();
      const api = (typeof window !== 'undefined' && window.AntigraviteAPI) ? window.AntigraviteAPI : null;
      if (api && typeof api.listBackups === 'function') {
        try {
          const diskList = await api.listBackups();
          if (Array.isArray(diskList)) {
            diskList.forEach(f => diskFilenames.add(f.filename));
          }
        } catch (_e) {}
      }

      let modified = false;
      const updated = backups.map(b => {
        if (!b) return b;
        const hasDiskConfirmation = b.hasPhysicalBackup || 
          (diskFilenames.size > 0 && (
            (b.filename && diskFilenames.has(b.filename)) ||
            (b.diskPath && Array.from(diskFilenames).some(fn => b.diskPath.endsWith(fn)))
          ));
        if (b.payload && hasDiskConfirmation) {
          const copy = Object.assign({}, b);
          copy.hasPhysicalBackup = true;
          delete copy.payload;
          modified = true;
          return copy;
        }
        return b;
      });

      if (modified) {
        console.log("[BackupManager] Allègement réussi des anciennes sauvegardes du localStorage.");
        this.saveAll(updated);
      }
    } catch (e) {
      console.warn("[BackupManager] Erreur lors de la vérification de migration des sauvegardes :", e);
    }
  },

  async checkAutoBackup() {
    try {
      const storage = this.getStorage();
      const settings = storage && typeof storage.getSettings === 'function' ? storage.getSettings() : {};
      const freqHours = this.getConfiguredFrequencyHours(settings);

      // Si fréquence à 0 : aucune sauvegarde automatique (y compris initiale) ; manuel uniquement
      if (freqHours <= 0) {
        return;
      }

      const intervalMs = freqHours * 3600 * 1000;
      const nowMs = Date.now();
      const label = freqHours === 24 ? _t("Sauvegarde quotidienne automatique") : _t("Sauvegarde planifiée automatique");

      // Vérifier les sauvegardes réellement présentes sur le disque.
      let diskBackups = [];
      const api = (typeof window !== 'undefined' && window.AntigraviteAPI) ? window.AntigraviteAPI : null;

      if (api && typeof api.listBackups === 'function') {
        try {
          diskBackups = await api.listBackups();
        } catch (e) {
          console.warn("[BackupManager] Dossier de sauvegarde inaccessible, vérification ignorée :", e);
          return;
        }

        if (!Array.isArray(diskBackups) || diskBackups.length === 0) {
          await this.createManualBackup(_t("Sauvegarde initiale automatique"));
          return;
        }

        const latestBackup = diskBackups[0];
        const latestMs = new Date(latestBackup.createdAt).getTime();
        if (isNaN(latestMs) || (nowMs - latestMs) >= intervalMs) {
          await this.createManualBackup(label);
        }
      } else {
        // Hors environnement Electron / IPC disque (ex: mode web direct)
        const localBackups = this.getAll();
        if (localBackups.length === 0) {
          await this.createManualBackup(_t("Sauvegarde initiale automatique"));
          return;
        }
        const latestLocalMs = new Date(localBackups[0].createdAt).getTime();
        if (isNaN(latestLocalMs) || (nowMs - latestLocalMs) >= intervalMs) {
          await this.createManualBackup(label);
        }
      }
    } catch (err) {
      console.error("Erreur lors de la vérification des sauvegardes :", err);
    }
  },

  renderIfNeeded() {
    if (typeof document === 'undefined') return;
    const tbody = document.getElementById('backups-table-body');
    if (!tbody) return;
    const storage = this.getStorage();
    const rev = storage && typeof storage.getRevision === 'function' ? storage.getRevision('backups') : -1;
    const lang = (typeof I18nManager !== 'undefined' && typeof I18nManager.getLanguage === 'function') ? I18nManager.getLanguage() : 'fr';
    const cacheSig = `${rev}:${lang}`;
    if (rev !== -1 && this._lastRenderedRev === cacheSig && tbody.childElementCount > 0) return;
    this.render();
  },

  render() {
    if (typeof document === 'undefined') return;
    const tbody = document.getElementById('backups-table-body');
    const lastBackupEl = document.getElementById('last-backup-info');
    if (!tbody) return;
    const storage = this.getStorage();
    if (storage && typeof storage.getRevision === 'function') {
      const lang = (typeof I18nManager !== 'undefined' && typeof I18nManager.getLanguage === 'function') ? I18nManager.getLanguage() : 'fr';
      this._lastRenderedRev = `${storage.getRevision('backups')}:${lang}`;
    }

    const backups = this.getAll();
    if (lastBackupEl) {
      if (backups.length > 0) {
        const last = backups[0];
        lastBackupEl.textContent = _t("Dernière sauvegarde : {date} ({filename})", { date: new Date(last.createdAt).toLocaleString(_tl()), filename: last.filename });
      } else {
        lastBackupEl.textContent = _t("Aucune sauvegarde effectuée pour le moment.");
      }
    }

    if (backups.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding: 20px; color: var(--text-dim);">${this.escapeHtml(_t("Aucun instantané disponible."))}</td></tr>`;
      return;
    }

    if (!tbody._backupDelegated && typeof tbody.addEventListener === 'function') {
      tbody._backupDelegated = true;
      tbody.addEventListener('click', (e) => {
        const btn = e.target && typeof e.target.closest === 'function' ? e.target.closest('[data-backup-action]') : null;
        if (!btn) return;
        const action = btn.dataset.backupAction;
        const bId = btn.dataset.backupId;
        if (!bId) return;
        if (action === 'restore') this.restoreBackup(bId);
        else if (action === 'download') this.downloadBackupFile(bId);
        else if (action === 'delete') this.deleteBackup(bId);
      });
    }

    tbody.innerHTML = '';
    backups.forEach(b => {
      const tr = document.createElement('tr');
      const dateStr = new Date(b.createdAt).toLocaleString(_tl());
      const safeId = this.escapeHtml(b.id);
      const countsBadge = b.counts
        ? _t('{tasks} tâche(s), {events} créneau(x)', { tasks: b.counts.tasks, events: b.counts.events })
        : _t('Complet');
      tr.innerHTML = `
        <td><strong>${this.escapeHtml(_t(b.label))}</strong><br><span style="font-size:0.75rem; color:var(--text-dim);">${this.escapeHtml(b.filename)}</span></td>
        <td>${this.escapeHtml(dateStr)}</td>
        <td><span class="badge badge-priority-low">${this.escapeHtml(countsBadge)}</span></td>
        <td>${this.escapeHtml(b.size)}</td>
        <td>
          <div style="display:flex; gap:6px;">
            <button class="btn btn-secondary btn-sm" data-backup-action="restore" data-backup-id="${safeId}" title="${this.escapeHtml(_t('Restaurer cette version'))}"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 4v6h6"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg><span>${this.escapeHtml(_t('Restaurer'))}</span></button>
            <button class="btn btn-secondary btn-sm" data-backup-action="download" data-backup-id="${safeId}" title="${this.escapeHtml(_t('Télécharger le fichier'))}"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg><span>${this.escapeHtml(_t('Télécharger'))}</span></button>
            <button class="btn-icon" data-backup-action="delete" data-backup-id="${safeId}" title="${this.escapeHtml(_t('Supprimer'))}"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></button>
          </div>
        </td>
      `;
      tbody.appendChild(tr);
    });
  },

  escapeHtml(str) {
    if (!str) return '';
    return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
  }
};

if (typeof window !== 'undefined') {
  window.BackupManager = BackupManager;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = BackupManager;
}
