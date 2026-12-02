/**
 * =============================================================================
 * Antigravité — Tests Automatisés : Sélecteur Date & Horaire sur mesure (v1.3.1)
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

async function runTests() {
  console.log("==========================================================");
  console.log("   Antigravité - Tests du Sélecteur Date & Horaire");
  console.log("==========================================================");

  await it("1. index.html conserve les 6 champs natifs, injecte #ag-datetime-popover et charge datetime-picker.js avant tasks.js", () => {
    const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
    [
      'id="agenda-jump-date"',
      'id="task-input-planned"',
      'id="task-input-deadline"',
      'id="event-input-start"',
      'id="event-input-end"',
      'id="event-input-recurrence-end"',
      'id="ag-datetime-popover"'
    ].forEach((token) => {
      assert(html.includes(token), `index.html doit contenir ${token}`);
    });

    const dtIdx = html.indexOf('./js/datetime-picker.js');
    const tasksIdx = html.indexOf('./js/tasks.js');
    assert(dtIdx !== -1 && tasksIdx !== -1 && dtIdx < tasksIdx, "datetime-picker.js doit être chargé avant tasks.js");
  });

  await it("2. css/styles.css définit la charte graphique complète (sombre, clair, OLED, potato) du mini-calendrier", () => {
    const css = fs.readFileSync(path.join(rootDir, 'css', 'styles.css'), 'utf8');
    assert(css.includes('.ag-dt-native-input'), "Classe .ag-dt-native-input présente");
    assert(css.includes('.ag-dt-trigger'), "Classe .ag-dt-trigger présente");
    assert(css.includes('.ag-dt-popover'), "Classe .ag-dt-popover présente");
    assert(css.includes('[data-theme="light"] .ag-dt-popover'), "Support thème clair sur .ag-dt-popover");
    assert(css.includes('[data-theme="oled"] .ag-dt-popover'), "Support thème OLED sur .ag-dt-popover");
    assert(css.includes('[data-perf-mode="potato"] .ag-dt-popover'), "Support mode performance potato sur .ag-dt-popover");
    assert(css.includes('.ag-dt-time-stepper') && css.includes('.ag-dt-time-slots'), "Contrôles horaires stepper & grille présents");
  });

  await it("3. parseValue, composeValue et formatTriggerLabel gèrent date et datetime en format FR", () => {
    const DT = require('../js/datetime-picker.js');

    const p1 = DT.parseValue('2026-11-30T14:45', 'datetime', '09:00');
    assert.strictEqual(p1.dateStr, '2026-11-30');
    assert.strictEqual(p1.timeStr, '14:45');
    assert.strictEqual(p1.hour, 14);
    assert.strictEqual(p1.minute, 45);

    const pEmpty = DT.parseValue('', 'datetime', '08:30');
    assert.strictEqual(pEmpty.dateStr, '');
    assert.strictEqual(pEmpty.timeStr, '08:30');

    assert.strictEqual(DT.composeValue('2026-11-30', 9, 5, 'datetime'), '2026-11-30T09:05');
    assert.strictEqual(DT.composeValue('2026-11-30', 9, 5, 'date'), '2026-11-30');
    assert.strictEqual(DT.composeValue('', 9, 5, 'datetime'), '');

    const lblFull = DT.formatTriggerLabel('2026-11-30T14:30', 'datetime', { compact: false });
    assert.strictEqual(lblFull.isEmpty, false);
    assert(lblFull.dateLabel.includes('30 nov. 2026'), "Libellé complet lisible en français");
    assert.strictEqual(lblFull.timeLabel, '14:30');

    const lblCompact = DT.formatTriggerLabel('2026-11-30', 'date', { compact: true });
    assert.strictEqual(lblCompact.dateLabel, '30 nov. 2026');
    assert.strictEqual(lblCompact.timeLabel, '');
  });

  await it("4. buildMonthGrid démarre toujours le lundi sur 42 cases, getPresets et computeDurationTarget sont exacts", () => {
    const DT = require('../js/datetime-picker.js');

    // Novembre 2026 commence un dimanche 1er novembre -> la semaine du lundi démarre le 26 octobre 2026
    const grid = DT.buildMonthGrid(2026, 10, new Date(2026, 10, 30));
    assert.strictEqual(grid.length, 42, "La grille contient toujours 42 cases (6 semaines)");
    assert.strictEqual(grid[0].dateStr, '2026-10-26');
    assert.strictEqual(grid[0].inMonth, false);
    assert.strictEqual(grid[6].dateStr, '2026-11-01');
    assert.strictEqual(grid[6].inMonth, true);
    const todayCell = grid.find(c => c.dateStr === '2026-11-30');
    assert(todayCell && todayCell.isToday === true, "Marque le jour courant");

    // Lundi 30 nov 2026 -> Lundi pro. doit viser le 7 décembre 2026
    const presets = DT.getPresets(new Date(2026, 10, 30));
    assert.strictEqual(presets.find(p => p.id === 'today').dateStr, '2026-11-30');
    assert.strictEqual(presets.find(p => p.id === 'tomorrow').dateStr, '2026-12-01');
    assert.strictEqual(presets.find(p => p.id === 'nextMonday').dateStr, '2026-12-07');
    assert.strictEqual(presets.find(p => p.id === 'nextWeek').dateStr, '2026-12-07');

    // Passage minuit pour durée événement
    assert.strictEqual(DT.computeDurationTarget('2026-11-30T23:15', 90, 'datetime'), '2026-12-01T00:45');
    assert.strictEqual(DT.computeDurationTarget('2026-11-30T23:15', 60, 'date'), '2026-12-01');
  });

  await it("5. Binding DOM, bascule date/datetime, visibilité, sélection et Escape revert fonctionnent sans Native Popup", () => {
    const DT = require('../js/datetime-picker.js');
    DT._bindings.clear();
    DT._activeState = null;

    const makeClassList = (initial = []) => {
      const set = new Set(initial);
      return {
        add: (...cls) => cls.forEach(c => set.add(c)),
        remove: (...cls) => cls.forEach(c => set.delete(c)),
        toggle: (c, force) => {
          const next = (force !== undefined) ? !!force : !set.has(c);
          if (next) set.add(c); else set.delete(c);
          return next;
        },
        contains: (c) => set.has(c)
      };
    };

    const makeEl = (tag, id = '') => {
      const listeners = {};
      const attrs = {};
      const el = {
        tagName: tag.toUpperCase(),
        id,
        type: tag === 'input' ? 'datetime-local' : 'button',
        value: '',
        title: '',
        disabled: false,
        readOnly: false,
        dataset: {},
        style: {},
        classList: makeClassList(),
        innerHTML: '',
        children: [],
        parentNode: null,
        setAttribute: (k, v) => { attrs[k] = String(v); },
        getAttribute: (k) => attrs[k] || null,
        addEventListener: (ev, fn) => {
          listeners[ev] = listeners[ev] || [];
          listeners[ev].push(fn);
        },
        dispatchEvent: (ev) => {
          (listeners[ev.type] || []).forEach(fn => fn(ev));
          return true;
        },
        insertBefore: (newNode, refNode) => {
          newNode.parentNode = el;
          const idx = el.children.indexOf(refNode);
          if (idx >= 0) el.children.splice(idx, 0, newNode);
          else el.children.push(newNode);
        },
        appendChild: (child) => {
          child.parentNode = el;
          el.children.push(child);
          return child;
        },
        querySelector: () => null,
        getBoundingClientRect: () => ({ left: 100, top: 100, right: 300, bottom: 136, width: 200, height: 36 })
      };
      return el;
    };

    const parent = makeEl('div', 'wrap');
    const plannedInput = makeEl('input', 'task-input-planned');
    plannedInput.type = 'datetime-local';
    plannedInput.value = '2026-12-03T10:15';
    parent.appendChild(plannedInput);

    const popoverEl = makeEl('div', 'ag-datetime-popover');
    popoverEl.style.display = 'none';

    const origDoc = global.document;
    const origWin = global.window;
    global.window = { innerWidth: 1200, innerHeight: 800, addEventListener: () => {} };
    global.document = {
      getElementById: (id) => {
        if (id === 'task-input-planned') return plannedInput;
        if (id === 'task-input-planned-trigger') return binding.trigger;
        if (id === 'ag-datetime-popover') return popoverEl;
        return null;
      },
      createElement: (tag) => makeEl(tag),
      addEventListener: () => {},
      body: makeEl('body')
    };

    let binding;
    try {
      binding = DT.bindInput(plannedInput, {
        title: 'Date & heure prévues',
        allowClear: true,
        defaultTime: '09:00'
      });

      assert(plannedInput.classList.contains('ag-dt-native-input'), "L'input natif est masqué proprement");
      assert(binding.trigger.innerHTML.includes('3 déc. 2026') && binding.trigger.innerHTML.includes('10:15'), "Le trigger affiche date et heure initiales");

      // Ouverture + sélection + Échap revert
      DT.openForInput(plannedInput, binding.trigger);
      assert.strictEqual(DT.isOpen(), true);
      assert(popoverEl.innerHTML.includes('Horaire'), "Le panneau horaire est rendu en mode datetime");

      DT._activeState.selectedDateStr = '2026-12-20';
      DT._activeState.selectedHour = 16;
      DT._activeState.selectedMinute = 45;
      DT.commitActiveSelection();
      assert.strictEqual(plannedInput.value, '2026-12-20T16:45');

      // Échap annule la saisie en cours
      DT.close(true);
      assert.strictEqual(plannedInput.value, '2026-12-03T10:15');
      assert.strictEqual(DT.isOpen(), false);

      // Changement dynamique de type -> 'date' (comme Journée entière) + display:none
      plannedInput.type = 'date';
      plannedInput.value = '2026-12-03';
      plannedInput.style.display = 'none';
      DT.syncElement(plannedInput);
      assert.strictEqual(binding.trigger.style.display, 'none', "Le trigger suit display:none de l'input d'origine");
    } finally {
      global.document = origDoc;
      global.window = origWin;
      DT._bindings.clear();
      DT._activeState = null;
    }
  });

  await it("6. app.js, tasks.js et agenda.js intègrent proprement DateTimePickerManager et Constellation reste sans arbre décisionnel", () => {
    const appJs = fs.readFileSync(path.join(rootDir, 'js', 'app.js'), 'utf8');
    const tasksJs = fs.readFileSync(path.join(rootDir, 'js', 'tasks.js'), 'utf8');
    const agendaJs = fs.readFileSync(path.join(rootDir, 'js', 'agenda.js'), 'utf8');
    const constellationJs = fs.readFileSync(path.join(rootDir, 'js', 'constellation.js'), 'utf8');

    assert(appJs.includes('DateTimePickerManager.init()'), "App.init initialise DateTimePickerManager");
    assert(appJs.includes('DateTimePickerManager.isOpen()'), "Échap dans app.js ferme le sélecteur avant la modale");
    assert(appJs.includes('DateTimePickerManager.wasRecentlyDismissed()'), "Clic hors popover ne ferme pas la modale sous-jacente");
    assert(tasksJs.includes('DateTimePickerManager.syncAll()'), "TasksManager resynchronise le trigger à l'ouverture");
    assert(tasksJs.includes('DateTimePickerManager.close(false)'), "TasksManager ferme le popover à la fermeture");
    assert(agendaJs.includes("DateTimePickerManager.syncElement('event-input-recurrence-end')"), "AgendaManager synchronise fin de récurrence");
    assert(agendaJs.includes("DateTimePickerManager.syncElement('event-input-start')"), "AgendaManager synchronise Journée entière");
    assert(!constellationJs.includes('computeTreeLayout'), "computeTreeLayout supprimé de js/constellation.js");
  });

  console.log("==========================================================");
  console.log(`   RÉSULTATS SÉLECTEUR DATE/HEURE : ${passedTests} passés, ${failedTests} échoués`);
  console.log("==========================================================");

  if (failedTests > 0) {
    process.exit(1);
  }
}

runTests();
