/**
 * =============================================================================
 * Antigravité — Tests Automatisés : Fluidité & Ergonomie UX v1.3.1
 * =============================================================================
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const rootDir = path.resolve(__dirname, '..');

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

async function it(desc, fn) {
  totalTests++;
  try {
    await fn();
    console.log(` [PASS] ${desc}`);
    passedTests++;
  } catch (err) {
    console.error(` [FAIL] ${desc}`);
    console.error(`        ${err.stack || err.message}\n`);
    failedTests++;
  }
}

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
  };
}

function createMockElement(tag = 'div', id = '') {
  const el = {
    tagName: tag.toUpperCase(),
    id,
    type: 'text',
    value: '',
    innerHTML: '',
    textContent: '',
    disabled: false,
    readOnly: false,
    checked: false,
    children: [],
    options: [],
    selectedIndex: -1,
    style: {},
    dataset: {},
    classList: {
      _set: new Set(),
      add(...c) { c.forEach(x => this._set.add(x)); },
      remove(...c) { c.forEach(x => this._set.delete(x)); },
      toggle(c, f) { const n = f !== undefined ? !!f : !this._set.has(c); if (n) this._set.add(c); else this._set.delete(c); return n; },
      contains(c) { return this._set.has(c); }
    },
    appendChild(child) { this.children.push(child); return child; },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    addEventListener() {},
    focus() {},
    closest() { return null; }
  };
  return el;
}

async function runTests() {
  console.log("==========================================================");
  console.log("   Antigravité - Tests Fluidité & Ergonomie UX v1.3.1");
  console.log("==========================================================");

  global.localStorage = createMemoryStorage();
  global.StorageManager = require('../js/storage.js');

  await it("1. google-sync.js remplace tous les alert() natifs directs par _notifyUser()", () => {
    const code = fs.readFileSync(path.join(rootDir, 'js', 'google-sync.js'), 'utf8');
    assert(code.includes('_notifyUser('), "_notifyUser doit exister sur GoogleSyncManager");
    const nonFallbackAlerts = code.split(/\r?\n/).filter((line, idx) => {
      return /\balert\s*\(/.test(line) && idx > 300 && !line.trim().startsWith('alert(message)');
    });
    assert.strictEqual(nonFallbackAlerts.length, 0, `Aucun alert() brut hors fallback ne doit rester : ${nonFallbackAlerts.join(' | ')}`);
  });

  await it("2. app.js protège la touche Entrée quand #ag-datetime-popover est ouvert et enrichit les empty states", () => {
    const appCode = fs.readFileSync(path.join(rootDir, 'js', 'app.js'), 'utf8');
    assert(appCode.includes("DateTimePickerManager.isOpen()"), "Le gestionnaire Entrée protège le sélecteur Date/Heure");
    assert(appCode.includes("Planifier aujourd'hui"), "L'empty state Tâches de l'accueil propose Planifier aujourd'hui");
    assert(appCode.includes("Créer une note"), "L'empty state Notes de l'accueil propose Créer une note");
  });

  await it("3. Ajout express d'une tâche en 1 ligne (#task-quick-add-input) respecte le projet filtré et réinitialise le champ", () => {
    const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
    const css = fs.readFileSync(path.join(rootDir, 'css', 'styles.css'), 'utf8');
    assert(html.includes('id="task-quick-add-input"'), "Champ d'ajout express présent dans index.html");
    assert(html.includes('id="btn-task-quick-add-submit"'), "Bouton Ajouter express présent dans index.html");
    assert(css.includes('.tasks-quick-add-bar'), "Styles .tasks-quick-add-bar présents");

    global.localStorage.clear();
    StorageManager.clearCache();
    StorageManager.init();
    StorageManager.saveProjects([{ id: 'proj_focus', title: 'Projet Focus', color: '#38bdf8' }]);

    const TasksManager = require('../js/tasks.js');
    const quickInput = createMockElement('input', 'task-quick-add-input');
    quickInput.value = 'Appeler le client';

    const origDoc = global.document;
    global.document = {
      getElementById: (id) => (id === 'task-quick-add-input' ? quickInput : null),
      querySelectorAll: () => []
    };

    try {
      TasksManager.currentProjectFilter = 'proj_focus';
      TasksManager.currentFilter = 'completed';
      const created = TasksManager.quickAddTask();
      assert(created && created.id, "quickAddTask crée bien une tâche");
      assert.strictEqual(created.title, 'Appeler le client');
      assert.strictEqual(created.projectId, 'proj_focus', "Hérite du projet actuellement filtré");
      assert.strictEqual(TasksManager.currentFilter, 'active', "Bascule sur le filtre À faire si on était sur Terminées");
      assert.strictEqual(quickInput.value, '', "Vide le champ après création");
    } finally {
      TasksManager.currentProjectFilter = 'all';
      TasksManager.currentFilter = 'active';
      global.document = origDoc;
    }
  });

  await it("4. AgendaManager préserve automatiquement la durée lors du changement de Début (horaire & journée entière)", () => {
    global.localStorage.clear();
    StorageManager.clearCache();
    StorageManager.init();

    const AgendaManager = require('../js/agenda.js');
    assert.strictEqual(
      AgendaManager._formatLocalInputFromMs(AgendaManager._parseLocalInputMs('2026-12-01T14:30', false) + 90 * 60000, false),
      '2026-12-01T16:00'
    );
    assert.strictEqual(
      AgendaManager._formatLocalInputFromMs(AgendaManager._parseLocalInputMs('2026-12-01', true) + 2 * 86400000, true),
      '2026-12-03'
    );

    const els = {};
    [
      'event-modal', 'event-modal-title', 'event-input-title', 'event-input-desc',
      'event-input-start', 'event-input-end', 'event-input-color', 'event-input-project',
      'event-input-task', 'event-input-note', 'event-input-allday', 'event-input-recurrence',
      'event-modal-save', 'event-modal-delete'
    ].forEach(id => { els[id] = createMockElement(id.includes('input') ? 'input' : 'div', id); });

    const origDoc = global.document;
    const origWin = global.window;
    global.window = {};
    global.document = {
      getElementById: (id) => els[id] || null,
      createElement: (tag) => createMockElement(tag),
      querySelectorAll: () => []
    };

    try {
      AgendaManager.openEventModal(null, { start: '2026-12-01T09:00', end: '2026-12-01T10:30' });
      assert.strictEqual(els['event-input-start'].value, '2026-12-01T09:00');
      assert.strictEqual(els['event-input-end'].value, '2026-12-01T10:30');

      // Changement du début à 14:00 -> fin doit suivre à 15:30 (1h30 préservée)
      els['event-input-start'].value = '2026-12-01T14:00';
      els['event-input-start'].onchange();
      assert.strictEqual(els['event-input-end'].value, '2026-12-01T15:30', "Fin ajustée pour garder la durée de 1h30");

      // Changement manuel de la fin à 17:00 (3h) puis nouveau début 08:00 -> fin devient 11:00
      els['event-input-end'].value = '2026-12-01T17:00';
      els['event-input-end'].onchange();
      els['event-input-start'].value = '2026-12-01T08:00';
      els['event-input-start'].onchange();
      assert.strictEqual(els['event-input-end'].value, '2026-12-01T11:00', "Nouvelle durée de 3h conservée");

      // Mode Journée entière : 2 jours (du 1er au 3 déc) -> déplacer au 10 déc ajuste au 12 déc
      els['event-input-allday'].checked = true;
      els['event-input-allday'].onchange();
      els['event-input-end'].value = '2026-12-03';
      els['event-input-end'].onchange();
      els['event-input-start'].value = '2026-12-10';
      els['event-input-start'].onchange();
      assert.strictEqual(els['event-input-end'].value, '2026-12-12', "Durée multi-jours conservée en mode Journée entière");
    } finally {
      global.document = origDoc;
      global.window = origWin;
    }
  });

  await it("5. Toast 'Annuler' restaure proprement une tâche mise à la corbeille ou un créneau local supprimé", async () => {
    global.localStorage.clear();
    StorageManager.clearCache();
    StorageManager.init();

    const TrashManager = require('../js/trash.js');
    const TasksManager = require('../js/tasks.js');
    const AgendaManager = require('../js/agenda.js');
    global.TrashManager = TrashManager;
    global.TasksManager = TasksManager;
    global.AgendaManager = AgendaManager;

    const toasts = [];
    const origWin = global.window;
    global.window = {
      App: {
        showToast: (msg, type, opts) => toasts.push({ msg, type, opts }),
        updateDashboard: () => {},
        updateSidebarDayProgress: () => {}
      },
      TrashManager,
      TasksManager,
      AgendaManager
    };

    try {
      // A. Tâche -> Corbeille -> Annuler -> Restaurée
      const t = TasksManager.addTask({ title: 'Tâche test undo', plannedDate: '2026-12-10', plannedTime: '11:00' });
      const createdEvt = StorageManager.getEvents().find(e => e.taskId === t.id);
      assert(createdEvt, "Un créneau agenda est créé pour la tâche");

      await TasksManager.deleteTask(t.id);
      assert.strictEqual(TasksManager.getAll().length, 0, "La tâche a quitté la liste active");
      const taskToast = toasts[toasts.length - 1];
      assert(taskToast && taskToast.opts && taskToast.opts.actionLabel === 'Annuler', "Le toast de suppression propose Annuler");
      assert.strictEqual(typeof taskToast.opts.onAction, 'function');

      taskToast.opts.onAction();
      assert.strictEqual(TasksManager.getAll().length, 1, "Annuler restaure la tâche");
      assert.strictEqual(TrashManager.getAll().length, 0, "La corbeille est vidée après annulation");

      // B. Événement local -> Supprimé -> Annuler -> Restauré avec lien note + tâche
      StorageManager.saveNotes([{ id: 'n_undo', title: 'Note liée', linkedEventId: createdEvt.id, content: '' }]);
      AgendaManager.deleteEvent(createdEvt.id);
      assert.strictEqual(AgendaManager.getAll().length, 0, "L'événement a été supprimé");
      assert.strictEqual(TasksManager.getAll().length, 1, "Règle n°6 : la tâche reste intacte");

      const evtToast = toasts[toasts.length - 1];
      assert(evtToast && evtToast.opts && evtToast.opts.actionLabel === 'Annuler', "Le toast de suppression d'événement propose Annuler");
      evtToast.opts.onAction();

      assert.strictEqual(AgendaManager.getAll().length, 1, "Annuler restaure le créneau agenda");
      const restoredNote = StorageManager.getNotes().find(n => n.id === 'n_undo');
      assert.strictEqual(restoredNote.linkedEventId, createdEvt.id, "Le lien vers la note est rétabli");
      const restoredTask = TasksManager.getAll().find(x => x.id === t.id);
      assert.strictEqual(restoredTask.plannedDate, '2026-12-10', "La date prévue de la tâche liée est resynchronisée");
    } finally {
      global.window = origWin;
    }
  });

  console.log("==========================================================");
  console.log(`   RÉSULTATS FLUIDITÉ UX : ${passedTests} passés, ${failedTests} échoués`);
  console.log("==========================================================");

  if (failedTests > 0) {
    process.exit(1);
  }
}

runTests();
