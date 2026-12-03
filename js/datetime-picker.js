/**
 * =============================================================================
 * Antigravité — Composant Date & Horaire sur mesure (v1.3.1)
 * =============================================================================
 * Remplace les sélecteurs natifs <input type="date"> / <input type="datetime-local">
 * par un mini-calendrier et sélecteur d'horaire ergonomique, fluide et intégré
 * à la charte graphique (thèmes Sombre, Clair, OLED, accentuation dynamique).
 *
 * Préserve 100 % la valeur et le type des <input> d'origine (YYYY-MM-DD /
 * YYYY-MM-DDTHH:MM) pour une compatibilité totale avec Agenda, Tâches et Tests.
 */

var _t = (typeof _t === 'function') ? _t : function (s, v) { if (typeof I18nManager !== 'undefined' && typeof I18nManager.t === 'function') return I18nManager.t(s, v); if (!v || typeof s !== 'string') return s; return s.replace(/\{([a-zA-Z0-9_]+)\}/g, function (_, k) { return (v[k] !== undefined && v[k] !== null) ? String(v[k]) : _; }); };

const AG_DT_MONTHS_FULL = [
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'
];

const AG_DT_MONTHS_SHORT = [
  'janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin',
  'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'
];

const AG_DT_MONTHS_PICKER = [
  'Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin',
  'Juil', 'Août', 'Sept', 'Oct', 'Nov', 'Déc'
];

const AG_DT_WEEKDAYS_SHORT = ['Dim.', 'Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.'];
const AG_DT_WEEKDAYS_HEAD = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

const AG_DT_TARGET_CONFIGS = {
  'agenda-jump-date': {
    title: 'Aller à une date',
    placeholder: 'Aller au...',
    allowClear: false,
    compact: true,
    autoApplyOnDateClick: true,
    defaultTime: '09:00'
  },
  'task-input-planned': {
    title: 'Date & heure prévues',
    placeholder: 'Choisir date et heure...',
    allowClear: true,
    compact: false,
    autoApplyOnDateClick: false,
    defaultTime: '09:00'
  },
  'task-input-deadline': {
    title: 'Échéance limite',
    placeholder: 'Aucune échéance...',
    allowClear: true,
    compact: false,
    autoApplyOnDateClick: false,
    defaultTime: '18:00'
  },
  'event-input-start': {
    title: 'Début du créneau',
    placeholder: 'Début...',
    allowClear: false,
    compact: false,
    autoApplyOnDateClick: false,
    defaultTime: '09:00'
  },
  'event-input-end': {
    title: 'Fin du créneau',
    placeholder: 'Fin...',
    allowClear: false,
    compact: false,
    autoApplyOnDateClick: false,
    defaultTime: '10:00',
    pairedStartId: 'event-input-start'
  },
  'event-input-recurrence-end': {
    title: 'Fin de récurrence',
    placeholder: 'Choisir une date...',
    allowClear: false,
    compact: true,
    autoApplyOnDateClick: true,
    defaultTime: '09:00'
  }
};

const DateTimePickerManager = {
  _initialized: false,
  _globalBound: false,
  _bindings: new Map(),
  _activeState: null,
  _monthGridMode: false,

  init() {
    if (typeof document === 'undefined') return;
    this.ensurePopoverElement();
    this.bindGlobalEvents();
    this.bindAllTargets();
    this._initialized = true;
  },

  bindAllTargets() {
    if (typeof document === 'undefined') return;
    Object.keys(AG_DT_TARGET_CONFIGS).forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        this.bindInput(el, AG_DT_TARGET_CONFIGS[id]);
      }
    });
  },

  getInputMode(inputEl) {
    if (!inputEl) return 'date';
    const rawType = (inputEl.getAttribute && inputEl.getAttribute('data-dt-type')) || inputEl.type || '';
    return rawType === 'datetime-local' ? 'datetime' : 'date';
  },

  pad2(n) {
    return String(Math.max(0, Math.floor(Number(n) || 0))).padStart(2, '0');
  },

  formatIsoDate(dateObj) {
    if (!(dateObj instanceof Date) || isNaN(dateObj.getTime())) return '';
    const y = dateObj.getFullYear();
    const m = this.pad2(dateObj.getMonth() + 1);
    const d = this.pad2(dateObj.getDate());
    return `${y}-${m}-${d}`;
  },

  parseIsoDate(dateStr) {
    if (typeof dateStr !== 'string') return null;
    const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return null;
    const y = Number(match[1]);
    const m = Number(match[2]) - 1;
    const d = Number(match[3]);
    const dt = new Date(y, m, d, 0, 0, 0, 0);
    if (dt.getFullYear() !== y || dt.getMonth() !== m || dt.getDate() !== d) return null;
    return dt;
  },

  parseValue(rawValue, mode = 'datetime', defaultTime = '09:00') {
    const raw = typeof rawValue === 'string' ? rawValue.trim() : '';
    const defParts = (defaultTime || '09:00').split(':');
    const defHour = Math.min(23, Math.max(0, Number(defParts[0]) || 9));
    const defMinute = Math.min(59, Math.max(0, Number(defParts[1]) || 0));

    if (!raw) {
      return {
        dateStr: '',
        timeStr: `${this.pad2(defHour)}:${this.pad2(defMinute)}`,
        hour: defHour,
        minute: defMinute
      };
    }

    const dateObj = this.parseIsoDate(raw);
    const dateStr = dateObj ? this.formatIsoDate(dateObj) : '';
    let hour = defHour;
    let minute = defMinute;

    const timeMatch = raw.match(/[T\s](\d{2}):(\d{2})/);
    if (timeMatch) {
      hour = Math.min(23, Math.max(0, Number(timeMatch[1]) || 0));
      minute = Math.min(59, Math.max(0, Number(timeMatch[2]) || 0));
    } else if (mode === 'date') {
      hour = defHour;
      minute = defMinute;
    }

    return {
      dateStr,
      timeStr: `${this.pad2(hour)}:${this.pad2(minute)}`,
      hour,
      minute
    };
  },

  composeValue(dateStr, hour, minute, mode = 'datetime') {
    if (!dateStr) return '';
    if (mode === 'date') return dateStr;
    const hh = this.pad2(Math.min(23, Math.max(0, Number(hour) || 0)));
    const mm = this.pad2(Math.min(59, Math.max(0, Number(minute) || 0)));
    return `${dateStr}T${hh}:${mm}`;
  },

  addDays(dateObj, days) {
    const d = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate(), 0, 0, 0, 0);
    d.setDate(d.getDate() + days);
    return d;
  },

  getPresets(referenceDate = new Date()) {
    const today = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate(), 0, 0, 0, 0);
    const tomorrow = this.addDays(today, 1);
    const dow = today.getDay(); // 0=Dim, 1=Lun ... 6=Sam
    const daysUntilNextMon = dow === 1 ? 7 : ((8 - dow) % 7 || 7);
    const nextMonday = this.addDays(today, daysUntilNextMon);
    const nextWeek = this.addDays(today, 7);

    return [
      { id: 'today', label: _t("Aujourd'hui"), dateStr: this.formatIsoDate(today) },
      { id: 'tomorrow', label: _t('Demain'), dateStr: this.formatIsoDate(tomorrow) },
      { id: 'nextMonday', label: _t('Lundi pro.'), dateStr: this.formatIsoDate(nextMonday) },
      { id: 'nextWeek', label: _t('+1 sem.'), dateStr: this.formatIsoDate(nextWeek) }
    ];
  },

  computeDurationTarget(startRaw, addMinutes, mode = 'datetime') {
    const parsed = this.parseValue(startRaw, 'datetime', '09:00');
    const baseDate = this.parseIsoDate(parsed.dateStr) || new Date();
    const dt = new Date(
      baseDate.getFullYear(),
      baseDate.getMonth(),
      baseDate.getDate(),
      parsed.hour,
      parsed.minute,
      0,
      0
    );
    dt.setMinutes(dt.getMinutes() + Number(addMinutes || 0));
    const dateStr = this.formatIsoDate(dt);
    return this.composeValue(dateStr, dt.getHours(), dt.getMinutes(), mode);
  },

  buildMonthGrid(year, monthIndex, todayDate = new Date()) {
    const todayStr = this.formatIsoDate(todayDate);
    const firstOfMonth = new Date(year, monthIndex, 1);
    const firstDow = firstOfMonth.getDay(); // 0=Dim .. 6=Sam
    const mondayOffset = (firstDow === 0) ? 6 : (firstDow - 1);
    const gridStart = new Date(year, monthIndex, 1 - mondayOffset);

    const cells = [];
    for (let i = 0; i < 42; i++) {
      const cellDate = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      const dateStr = this.formatIsoDate(cellDate);
      cells.push({
        dateStr,
        day: cellDate.getDate(),
        month: cellDate.getMonth(),
        year: cellDate.getFullYear(),
        inMonth: cellDate.getMonth() === monthIndex && cellDate.getFullYear() === year,
        isToday: dateStr === todayStr
      });
    }
    return cells;
  },

  formatTriggerLabel(rawValue, mode = 'datetime', options = {}) {
    const placeholder = options.placeholder ? _t(options.placeholder) : (mode === 'datetime' ? _t('Choisir date et heure...') : _t('Choisir une date...'));
    const parsed = this.parseValue(rawValue, mode, options.defaultTime || '09:00');
    if (!parsed.dateStr) {
      return { isEmpty: true, dateLabel: placeholder, timeLabel: '' };
    }
    const dt = this.parseIsoDate(parsed.dateStr);
    if (!dt) {
      return { isEmpty: true, dateLabel: placeholder, timeLabel: '' };
    }
    const dayNum = dt.getDate();
    const monthLabel = _t(AG_DT_MONTHS_SHORT[dt.getMonth()] || '');
    const year = dt.getFullYear();

    if (options.compact) {
      return {
        isEmpty: false,
        dateLabel: `${dayNum} ${monthLabel} ${year}`,
        timeLabel: mode === 'datetime' ? parsed.timeStr : ''
      };
    }

    const weekdayLabel = _t(AG_DT_WEEKDAYS_SHORT[dt.getDay()] || '');
    return {
      isEmpty: false,
      dateLabel: `${weekdayLabel} ${dayNum} ${monthLabel} ${year}`,
      timeLabel: mode === 'datetime' ? parsed.timeStr : ''
    };
  },

  bindInput(inputEl, config = {}) {
    if (!inputEl || typeof document === 'undefined') return null;
    if (inputEl.dataset && inputEl.dataset.agDtBound === '1') {
      this.syncElement(inputEl);
      return this._bindings.get(inputEl.id) || null;
    }

    const mergedConfig = {
      title: 'Choisir une date',
      placeholder: 'Choisir...',
      allowClear: false,
      compact: false,
      autoApplyOnDateClick: false,
      defaultTime: '09:00',
      pairedStartId: null,
      ...config
    };

    if (inputEl.dataset) inputEl.dataset.agDtBound = '1';
    if (inputEl.classList) inputEl.classList.add('ag-dt-native-input');
    inputEl.tabIndex = -1;
    if (typeof inputEl.setAttribute === 'function') {
      inputEl.setAttribute('aria-hidden', 'true');
    }

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.id = `${inputEl.id}-trigger`;
    trigger.className = `ag-dt-trigger${mergedConfig.compact ? ' ag-dt-compact' : ''}`;
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-expanded', 'false');
    if (inputEl.title) trigger.title = _t(inputEl.title);

    if (inputEl.parentNode) {
      inputEl.parentNode.insertBefore(trigger, inputEl.nextSibling);
    }

    const binding = { inputEl, trigger, config: mergedConfig, rawTitle: inputEl.title || '' };
    this._bindings.set(inputEl.id, binding);

    trigger.addEventListener('click', (e) => {
      if (e.target && e.target.closest && e.target.closest('.ag-dt-clear-btn')) {
        e.preventDefault();
        e.stopPropagation();
        if (inputEl.disabled || inputEl.readOnly) return;
        this.applyValueToInput(inputEl, '');
        if (this._activeState && this._activeState.inputEl === inputEl) {
          this.close(false);
        }
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (inputEl.disabled || inputEl.readOnly) return;

      if (this._activeState && this._activeState.inputEl === inputEl) {
        this.close(false);
      } else {
        this.openForInput(inputEl, trigger);
      }
    });

    // Intercepter les changements programmatiques .value et .type sans casser HTMLInputElement
    this._hookInputProperties(inputEl);

    // Observer style / type / disabled / readonly (ex: Journée entière ou fin de récurrence)
    if (typeof MutationObserver !== 'undefined') {
      const obs = new MutationObserver(() => {
        this.syncElement(inputEl);
      });
      obs.observe(inputEl, {
        attributes: true,
        attributeFilter: ['style', 'type', 'disabled', 'readonly', 'class', 'data-dt-type']
      });
      binding.observer = obs;
    }

    inputEl.addEventListener('input', () => this.syncElement(inputEl));
    inputEl.addEventListener('change', () => this.syncElement(inputEl));

    this.syncElement(inputEl);
    return binding;
  },

  _hookInputProperties(inputEl) {
    if (!inputEl || inputEl._agDtPropsHooked) return;
    if (typeof HTMLInputElement === 'undefined' || !HTMLInputElement.prototype) return;

    const valueDesc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    const typeDesc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'type');

    if (valueDesc && valueDesc.configurable && typeof valueDesc.get === 'function' && typeof valueDesc.set === 'function') {
      Object.defineProperty(inputEl, 'value', {
        configurable: true,
        enumerable: true,
        get: () => valueDesc.get.call(inputEl),
        set: (nextVal) => {
          valueDesc.set.call(inputEl, nextVal);
          this.syncElement(inputEl);
        }
      });
    }

    if (typeDesc && typeDesc.configurable && typeof typeDesc.get === 'function' && typeof typeDesc.set === 'function') {
      Object.defineProperty(inputEl, 'type', {
        configurable: true,
        enumerable: true,
        get: () => typeDesc.get.call(inputEl),
        set: (nextType) => {
          typeDesc.set.call(inputEl, nextType);
          this.syncElement(inputEl);
        }
      });
    }

    inputEl._agDtPropsHooked = true;
  },

  syncAll() {
    this._bindings.forEach((_, id) => this.syncElement(id));
  },

  syncElement(inputOrId) {
    if (typeof document === 'undefined') return;
    const inputEl = typeof inputOrId === 'string' ? document.getElementById(inputOrId) : inputOrId;
    if (!inputEl) return;

    const binding = this._bindings.get(inputEl.id);
    if (!binding || !binding.trigger) return;

    const { trigger, config } = binding;
    const mode = this.getInputMode(inputEl);
    const isHidden = inputEl.style && inputEl.style.display === 'none';

    trigger.style.display = isHidden ? 'none' : '';
    trigger.disabled = !!inputEl.disabled;
    trigger.classList.toggle('is-disabled', !!(inputEl.disabled || inputEl.readOnly));
    if (binding.rawTitle) trigger.title = _t(binding.rawTitle);

    const formatted = this.formatTriggerLabel(inputEl.value, mode, config);
    trigger.classList.toggle('is-empty', formatted.isEmpty);

    const calIcon = '<svg class="ag-dt-trigger-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>';

    const clearBtnHtml = (config.allowClear && !formatted.isEmpty && !inputEl.disabled && !inputEl.readOnly)
      ? `<span class="ag-dt-clear-btn" role="button" title="${this.escapeHtml(_t('Effacer la date'))}" aria-label="${this.escapeHtml(_t('Effacer la date'))}">×</span>`
      : '';

    const timePillHtml = formatted.timeLabel
      ? `<span class="ag-dt-time-pill">${this.escapeHtml(formatted.timeLabel)}</span>`
      : '';

    const caretHtml = config.compact
      ? ''
      : '<svg class="ag-dt-trigger-caret" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';

    trigger.innerHTML = `
      <span class="ag-dt-trigger-main">
        ${calIcon}
        <span class="${formatted.isEmpty ? 'ag-dt-placeholder' : 'ag-dt-date-text'}">${this.escapeHtml(formatted.dateLabel)}</span>
      </span>
      <span class="ag-dt-trigger-right">
        ${timePillHtml}
        ${clearBtnHtml}
        ${caretHtml}
      </span>
    `;
  },

  ensurePopoverElement() {
    if (typeof document === 'undefined') return null;
    let popover = document.getElementById('ag-datetime-popover');
    if (popover) return popover;

    popover = document.createElement('div');
    popover.id = 'ag-datetime-popover';
    popover.className = 'ag-dt-popover';
    popover.style.display = 'none';
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-label', _t('Sélecteur de date et horaire'));
    if (document.body) document.body.appendChild(popover);
    return popover;
  },

  openForInput(inputEl, triggerEl) {
    if (!inputEl || typeof document === 'undefined') return;
    this.init();

    // Si un autre sélecteur est ouvert, le valider proprement avant de basculer
    if (this._activeState && this._activeState.inputEl !== inputEl) {
      this.close(false);
    }

    const binding = this._bindings.get(inputEl.id);
    const config = (binding && binding.config) || AG_DT_TARGET_CONFIGS[inputEl.id] || {};
    const mode = this.getInputMode(inputEl);
    const parsed = this.parseValue(inputEl.value, mode, config.defaultTime || '09:00');

    const refDate = this.parseIsoDate(parsed.dateStr) || new Date();
    this._monthGridMode = false;

    this._activeState = {
      inputEl,
      triggerEl: triggerEl || (binding && binding.trigger) || inputEl,
      config,
      mode,
      initialValue: inputEl.value || '',
      selectedDateStr: parsed.dateStr,
      selectedHour: parsed.hour,
      selectedMinute: parsed.minute,
      viewYear: refDate.getFullYear(),
      viewMonth: refDate.getMonth()
    };

    if (this._activeState.triggerEl && this._activeState.triggerEl.classList) {
      this._activeState.triggerEl.classList.add('is-open');
      this._activeState.triggerEl.setAttribute('aria-expanded', 'true');
    }

    const popover = this.ensurePopoverElement();
    if (!popover) return;
    popover.classList.toggle('is-date-only', mode === 'date');
    popover.classList.toggle('is-datetime', mode === 'datetime');

    this.renderPopoverContent();
    this.positionPopover(popover, this._activeState.triggerEl);

    if (mode === 'datetime') {
      this.scrollSelectedTimeIntoView();
    }
  },

  close(revert = false) {
    if (typeof document === 'undefined') return;
    const state = this._activeState;
    if (state) {
      if (revert && state.inputEl && state.inputEl.value !== state.initialValue) {
        this.applyValueToInput(state.inputEl, state.initialValue);
      }
      if (state.triggerEl && state.triggerEl.classList) {
        state.triggerEl.classList.remove('is-open');
        state.triggerEl.setAttribute('aria-expanded', 'false');
      }
      this._activeState = null;
    }
    this._monthGridMode = false;

    const popover = document.getElementById('ag-datetime-popover');
    if (popover) popover.style.display = 'none';
  },

  isOpen() {
    if (typeof document === 'undefined') return false;
    const popover = document.getElementById('ag-datetime-popover');
    return !!(popover && popover.style.display !== 'none' && this._activeState);
  },

  applyValueToInput(inputEl, nextValue) {
    if (!inputEl) return;
    const normalized = typeof nextValue === 'string' ? nextValue : '';
    if (inputEl.value !== normalized) {
      inputEl.value = normalized;
    }
    this.syncElement(inputEl);

    if (typeof Event === 'function' && typeof inputEl.dispatchEvent === 'function') {
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      inputEl.dispatchEvent(new Event('change', { bubbles: true }));
    }
  },

  commitActiveSelection() {
    const state = this._activeState;
    if (!state || !state.inputEl) return;
    if (!state.selectedDateStr) {
      this.applyValueToInput(state.inputEl, '');
      return;
    }
    const nextVal = this.composeValue(
      state.selectedDateStr,
      state.selectedHour,
      state.selectedMinute,
      state.mode
    );
    this.applyValueToInput(state.inputEl, nextVal);
  },

  renderPopoverContent() {
    const popover = document.getElementById('ag-datetime-popover');
    const state = this._activeState;
    if (!popover || !state) return;

    const presets = this.getPresets();
    const presetsHtml = presets.map(p => {
      const isSelected = state.selectedDateStr === p.dateStr;
      return `<button type="button" class="ag-dt-preset-chip${isSelected ? ' active' : ''}" data-ag-dt-preset="${p.dateStr}">${this.escapeHtml(p.label)}</button>`;
    }).join('');

    const monthName = _t(AG_DT_MONTHS_FULL[state.viewMonth] || '');
    const leftBodyHtml = this._monthGridMode
      ? this._renderMonthYearGridHtml(state.viewYear, state.viewMonth)
      : this._renderCalendarGridHtml(state.viewYear, state.viewMonth, state.selectedDateStr);

    const timeColHtml = state.mode === 'datetime'
      ? this._renderTimePanelHtml(state)
      : '';

    const clearFooterBtn = state.config && state.config.allowClear
      ? `<button type="button" class="btn btn-secondary btn-sm ag-dt-btn-clear" data-ag-dt-action="clear">${this.escapeHtml(_t('Effacer'))}</button>`
      : '';

    const nowLabel = state.mode === 'datetime' ? _t('Maintenant') : _t("Aujourd'hui");

    popover.innerHTML = `
      <div class="ag-dt-popover-header">
        <div class="ag-dt-popover-title-wrap">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: var(--accent); flex-shrink: 0;"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          <span class="ag-dt-popover-title">${this.escapeHtml(_t((state.config && state.config.title) || 'Date'))}</span>
        </div>
        <button type="button" class="btn-icon ag-dt-close-btn" data-ag-dt-action="cancel" title="${this.escapeHtml(_t('Fermer (Échap)'))}" aria-label="${this.escapeHtml(_t('Fermer'))}">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>

      <div class="ag-dt-presets-row">${presetsHtml}</div>

      <div class="ag-dt-body">
        <div class="ag-dt-calendar-col">
          <div class="ag-dt-cal-nav">
            <button type="button" class="btn-icon ag-dt-nav-btn" data-ag-dt-action="prev-month" title="${this.escapeHtml(_t('Mois précédent'))}" aria-label="${this.escapeHtml(_t('Mois précédent'))}">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
            </button>
            <button type="button" class="ag-dt-month-toggle" data-ag-dt-action="toggle-month-picker" title="${this.escapeHtml(_t('Choisir rapidement un mois ou une année'))}">
              <span>${this.escapeHtml(monthName)} ${state.viewYear}</span>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
            </button>
            <button type="button" class="ag-dt-today-mini" data-ag-dt-action="jump-view-today" title="${this.escapeHtml(_t('Revenir au mois en cours'))}">${this.escapeHtml(_t('Auj.'))}</button>
            <button type="button" class="btn-icon ag-dt-nav-btn" data-ag-dt-action="next-month" title="${this.escapeHtml(_t('Mois suivant'))}" aria-label="${this.escapeHtml(_t('Mois suivant'))}">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          </div>
          ${leftBodyHtml}
        </div>
        ${timeColHtml}
      </div>

      <div class="ag-dt-popover-footer">
        <div class="ag-dt-footer-left">
          ${clearFooterBtn}
          <button type="button" class="btn btn-secondary btn-sm ag-dt-btn-now" data-ag-dt-action="now">${this.escapeHtml(nowLabel)}</button>
        </div>
        <button type="button" class="btn btn-primary btn-sm ag-dt-btn-apply" data-ag-dt-action="confirm">${this.escapeHtml(_t('Appliquer'))}</button>
      </div>
    `;

    this.bindPopoverEvents(popover);
  },

  _renderCalendarGridHtml(viewYear, viewMonth, selectedDateStr) {
    const weekdaysHtml = AG_DT_WEEKDAYS_HEAD.map((d, idx) => {
      const label = (typeof I18nManager !== 'undefined' && typeof I18nManager.getLanguage === 'function' && I18nManager.getLanguage() !== 'fr')
        ? _t('dt.weekday.head.' + idx)
        : d;
      return `<div class="ag-dt-weekday">${label}</div>`;
    }).join('');
    const cells = this.buildMonthGrid(viewYear, viewMonth);
    const daysHtml = cells.map(c => {
      const classes = [
        'ag-dt-day-cell',
        c.inMonth ? 'in-month' : 'outside-month',
        c.isToday ? 'is-today' : '',
        c.dateStr === selectedDateStr ? 'is-selected' : ''
      ].filter(Boolean).join(' ');
      return `<button type="button" class="${classes}" data-ag-dt-date="${c.dateStr}">${c.day}</button>`;
    }).join('');

    return `
      <div class="ag-dt-weekdays">${weekdaysHtml}</div>
      <div class="ag-dt-days-grid">${daysHtml}</div>
    `;
  },

  _renderMonthYearGridHtml(viewYear, viewMonth) {
    const monthsHtml = AG_DT_MONTHS_PICKER.map((mLabel, idx) => `
      <button type="button" class="ag-dt-month-chip${idx === viewMonth ? ' active' : ''}" data-ag-dt-month="${idx}">${this.escapeHtml(_t(mLabel))}</button>
    `).join('');

    return `
      <div class="ag-dt-month-year-panel">
        <div class="ag-dt-year-stepper">
          <button type="button" class="btn-icon ag-dt-nav-btn" data-ag-dt-action="prev-year" title="${this.escapeHtml(_t('Année précédente'))}">◀</button>
          <span class="ag-dt-year-label">${viewYear}</span>
          <button type="button" class="btn-icon ag-dt-nav-btn" data-ag-dt-action="next-year" title="${this.escapeHtml(_t('Année suivante'))}">▶</button>
        </div>
        <div class="ag-dt-months-grid">${monthsHtml}</div>
      </div>
    `;
  },

  _renderTimePanelHtml(state) {
    const hhStr = this.pad2(state.selectedHour);
    const mmStr = this.pad2(state.selectedMinute);
    const activeSlot = `${hhStr}:${mmStr}`;

    let durationHtml = '';
    if (state.config && state.config.pairedStartId && typeof document !== 'undefined') {
      const startEl = document.getElementById(state.config.pairedStartId);
      if (startEl && startEl.value) {
        durationHtml = `
          <div class="ag-dt-duration-row" title="${this.escapeHtml(_t("Calculer automatiquement depuis l'heure de début"))}">
            <button type="button" class="ag-dt-dur-chip" data-ag-dt-dur="30">+30m</button>
            <button type="button" class="ag-dt-dur-chip" data-ag-dt-dur="60">+1h</button>
            <button type="button" class="ag-dt-dur-chip" data-ag-dt-dur="90">+1h30</button>
            <button type="button" class="ag-dt-dur-chip" data-ag-dt-dur="120">+2h</button>
          </div>
        `;
      }
    }

    const slotsHtml = [];
    for (let h = 0; h < 24; h++) {
      for (let m = 0; m < 60; m += 30) {
        const slot = `${this.pad2(h)}:${this.pad2(m)}`;
        const isCurrent = slot === activeSlot;
        slotsHtml.push(
          `<button type="button" class="ag-dt-time-slot${isCurrent ? ' active' : ''}" data-ag-dt-time="${slot}">${slot}</button>`
        );
      }
    }

    return `
      <div class="ag-dt-time-col">
        <div class="ag-dt-time-header">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: var(--accent);"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
          <span>${this.escapeHtml(_t('Horaire'))}</span>
        </div>

        <div class="ag-dt-time-stepper">
          <div class="ag-dt-spin-unit">
            <button type="button" class="ag-dt-spin-btn" data-ag-dt-spin="hour:+1" title="${this.escapeHtml(_t('+1 heure'))}">▲</button>
            <input type="text" id="ag-dt-hour-input" class="ag-dt-spin-input" inputmode="numeric" maxlength="2" value="${hhStr}" aria-label="${this.escapeHtml(_t('Heures'))}">
            <button type="button" class="ag-dt-spin-btn" data-ag-dt-spin="hour:-1" title="${this.escapeHtml(_t('-1 heure'))}">▼</button>
          </div>
          <span class="ag-dt-spin-sep">:</span>
          <div class="ag-dt-spin-unit">
            <button type="button" class="ag-dt-spin-btn" data-ag-dt-spin="min:+5" title="${this.escapeHtml(_t('+5 minutes'))}">▲</button>
            <input type="text" id="ag-dt-min-input" class="ag-dt-spin-input" inputmode="numeric" maxlength="2" value="${mmStr}" aria-label="${this.escapeHtml(_t('Minutes'))}">
            <button type="button" class="ag-dt-spin-btn" data-ag-dt-spin="min:-5" title="${this.escapeHtml(_t('-5 minutes'))}">▼</button>
          </div>
        </div>

        ${durationHtml}

        <div id="ag-dt-time-slots" class="ag-dt-time-slots">
          ${slotsHtml.join('')}
        </div>
      </div>
    `;
  },

  bindPopoverEvents(popover) {
    if (!popover || !this._activeState) return;

    popover.onclick = (e) => {
      const target = e.target && e.target.closest ? e.target.closest('button') : null;
      if (!target || !this._activeState) return;
      e.preventDefault();
      e.stopPropagation();

      const state = this._activeState;

      if (target.dataset.agDtDate) {
        const pickedStr = target.dataset.agDtDate;
        const pickedDate = this.parseIsoDate(pickedStr);
        state.selectedDateStr = pickedStr;
        if (pickedDate) {
          state.viewYear = pickedDate.getFullYear();
          state.viewMonth = pickedDate.getMonth();
        }
        this.commitActiveSelection();
        if (state.mode === 'date' && state.config && state.config.autoApplyOnDateClick) {
          this.close(false);
          return;
        }
        this.renderPopoverContent();
        if (state.mode === 'datetime') this.scrollSelectedTimeIntoView();
        return;
      }

      if (target.dataset.agDtPreset) {
        const pickedStr = target.dataset.agDtPreset;
        const pickedDate = this.parseIsoDate(pickedStr);
        state.selectedDateStr = pickedStr;
        if (pickedDate) {
          state.viewYear = pickedDate.getFullYear();
          state.viewMonth = pickedDate.getMonth();
        }
        this._monthGridMode = false;
        this.commitActiveSelection();
        if (state.mode === 'date' && state.config && state.config.autoApplyOnDateClick) {
          this.close(false);
          return;
        }
        this.renderPopoverContent();
        if (state.mode === 'datetime') this.scrollSelectedTimeIntoView();
        return;
      }

      if (target.dataset.agDtMonth !== undefined) {
        state.viewMonth = Math.min(11, Math.max(0, Number(target.dataset.agDtMonth) || 0));
        this._monthGridMode = false;
        this.renderPopoverContent();
        return;
      }

      if (target.dataset.agDtTime) {
        const parts = target.dataset.agDtTime.split(':');
        state.selectedHour = Math.min(23, Math.max(0, Number(parts[0]) || 0));
        state.selectedMinute = Math.min(59, Math.max(0, Number(parts[1]) || 0));
        if (!state.selectedDateStr) {
          state.selectedDateStr = this.formatIsoDate(new Date());
        }
        this.commitActiveSelection();
        this.renderPopoverContent();
        this.scrollSelectedTimeIntoView();
        return;
      }

      if (target.dataset.agDtDur && state.config && state.config.pairedStartId) {
        const startEl = document.getElementById(state.config.pairedStartId);
        if (startEl && startEl.value) {
          const nextVal = this.computeDurationTarget(startEl.value, Number(target.dataset.agDtDur), state.mode);
          const parsedNext = this.parseValue(nextVal, state.mode, state.config.defaultTime || '10:00');
          state.selectedDateStr = parsedNext.dateStr;
          state.selectedHour = parsedNext.hour;
          state.selectedMinute = parsedNext.minute;
          const nextDt = this.parseIsoDate(parsedNext.dateStr);
          if (nextDt) {
            state.viewYear = nextDt.getFullYear();
            state.viewMonth = nextDt.getMonth();
          }
          this.commitActiveSelection();
          this.renderPopoverContent();
          this.scrollSelectedTimeIntoView();
        }
        return;
      }

      if (target.dataset.agDtSpin) {
        const [unit, deltaRaw] = target.dataset.agDtSpin.split(':');
        const delta = Number(deltaRaw) || 0;
        if (unit === 'hour') {
          state.selectedHour = (state.selectedHour + delta + 24) % 24;
        } else {
          state.selectedMinute = (state.selectedMinute + delta + 60) % 60;
        }
        if (!state.selectedDateStr) {
          state.selectedDateStr = this.formatIsoDate(new Date());
        }
        this.commitActiveSelection();
        this.renderPopoverContent();
        this.scrollSelectedTimeIntoView();
        return;
      }

      const action = target.dataset.agDtAction;
      switch (action) {
        case 'prev-month': {
          const d = new Date(state.viewYear, state.viewMonth - 1, 1);
          state.viewYear = d.getFullYear();
          state.viewMonth = d.getMonth();
          this.renderPopoverContent();
          break;
        }
        case 'next-month': {
          const d = new Date(state.viewYear, state.viewMonth + 1, 1);
          state.viewYear = d.getFullYear();
          state.viewMonth = d.getMonth();
          this.renderPopoverContent();
          break;
        }
        case 'prev-year':
          state.viewYear -= 1;
          this.renderPopoverContent();
          break;
        case 'next-year':
          state.viewYear += 1;
          this.renderPopoverContent();
          break;
        case 'toggle-month-picker':
          this._monthGridMode = !this._monthGridMode;
          this.renderPopoverContent();
          break;
        case 'jump-view-today': {
          const now = new Date();
          state.viewYear = now.getFullYear();
          state.viewMonth = now.getMonth();
          this._monthGridMode = false;
          this.renderPopoverContent();
          break;
        }
        case 'now': {
          const now = new Date();
          state.selectedDateStr = this.formatIsoDate(now);
          state.selectedHour = now.getHours();
          state.selectedMinute = now.getMinutes();
          state.viewYear = now.getFullYear();
          state.viewMonth = now.getMonth();
          this._monthGridMode = false;
          this.commitActiveSelection();
          if (state.mode === 'date' && state.config && state.config.autoApplyOnDateClick) {
            this.close(false);
            return;
          }
          this.renderPopoverContent();
          if (state.mode === 'datetime') this.scrollSelectedTimeIntoView();
          break;
        }
        case 'clear':
          state.selectedDateStr = '';
          this.commitActiveSelection();
          this.close(false);
          break;
        case 'cancel':
          this.close(true);
          break;
        case 'confirm':
          if (!state.selectedDateStr) {
            const now = new Date();
            state.selectedDateStr = this.formatIsoDate(now);
          }
          this.commitActiveSelection();
          this.close(false);
          break;
      }
    };

    const hourInput = document.getElementById('ag-dt-hour-input');
    const minInput = document.getElementById('ag-dt-min-input');

    const bindTimeNumberInput = (el, unit, maxVal) => {
      if (!el) return;
      el.addEventListener('focus', () => {
        if (typeof el.select === 'function') el.select();
      });
      el.addEventListener('input', () => {
        if (!this._activeState) return;
        const clean = el.value.replace(/\D/g, '').slice(0, 2);
        if (el.value !== clean) el.value = clean;
        if (clean === '') return;
        const num = Math.min(maxVal, Math.max(0, Number(clean)));
        if (unit === 'hour') this._activeState.selectedHour = num;
        else this._activeState.selectedMinute = num;
        if (!this._activeState.selectedDateStr) {
          this._activeState.selectedDateStr = this.formatIsoDate(new Date());
        }
        this.commitActiveSelection();
      });
      el.addEventListener('blur', () => {
        if (!this._activeState) return;
        const val = el.value === '' ? (unit === 'hour' ? this._activeState.selectedHour : this._activeState.selectedMinute) : Number(el.value);
        const clamped = Math.min(maxVal, Math.max(0, Number.isFinite(val) ? val : 0));
        if (unit === 'hour') this._activeState.selectedHour = clamped;
        else this._activeState.selectedMinute = clamped;
        el.value = this.pad2(clamped);
        if (this._activeState.selectedDateStr) {
          this.commitActiveSelection();
        }
      });
      el.addEventListener('keydown', (ev) => {
        if (!this._activeState) return;
        if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          if (unit === 'hour') this._activeState.selectedHour = (this._activeState.selectedHour + 1) % 24;
          else this._activeState.selectedMinute = (this._activeState.selectedMinute + 5) % 60;
          if (!this._activeState.selectedDateStr) this._activeState.selectedDateStr = this.formatIsoDate(new Date());
          this.commitActiveSelection();
          this.renderPopoverContent();
          this.scrollSelectedTimeIntoView();
          const ref = document.getElementById(el.id);
          if (ref && typeof ref.focus === 'function') {
            ref.focus();
            if (typeof ref.select === 'function') ref.select();
          }
        } else if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          if (unit === 'hour') this._activeState.selectedHour = (this._activeState.selectedHour + 23) % 24;
          else this._activeState.selectedMinute = (this._activeState.selectedMinute + 55) % 60;
          if (!this._activeState.selectedDateStr) this._activeState.selectedDateStr = this.formatIsoDate(new Date());
          this.commitActiveSelection();
          this.renderPopoverContent();
          this.scrollSelectedTimeIntoView();
          const ref = document.getElementById(el.id);
          if (ref && typeof ref.focus === 'function') {
            ref.focus();
            if (typeof ref.select === 'function') ref.select();
          }
        } else if (ev.key === 'Enter') {
          ev.preventDefault();
          if (!this._activeState.selectedDateStr) this._activeState.selectedDateStr = this.formatIsoDate(new Date());
          this.commitActiveSelection();
          this.close(false);
        }
      });
      el.addEventListener('wheel', (ev) => {
        if (!this._activeState) return;
        ev.preventDefault();
        const dir = ev.deltaY < 0 ? 1 : -1;
        if (unit === 'hour') {
          this._activeState.selectedHour = (this._activeState.selectedHour + dir + 24) % 24;
        } else {
          this._activeState.selectedMinute = (this._activeState.selectedMinute + dir * 5 + 60) % 60;
        }
        if (!this._activeState.selectedDateStr) this._activeState.selectedDateStr = this.formatIsoDate(new Date());
        this.commitActiveSelection();
        this.renderPopoverContent();
        this.scrollSelectedTimeIntoView();
      }, { passive: false });
    };

    bindTimeNumberInput(hourInput, 'hour', 23);
    bindTimeNumberInput(minInput, 'minute', 59);
  },

  scrollSelectedTimeIntoView() {
    const slotsContainer = document.getElementById('ag-dt-time-slots');
    if (!slotsContainer) return;
    const activeSlot = slotsContainer.querySelector('.ag-dt-time-slot.active');
    if (activeSlot && typeof activeSlot.offsetTop === 'number') {
      slotsContainer.scrollTop = Math.max(0, activeSlot.offsetTop - 72);
      return;
    }
    const targetHourSlot = slotsContainer.querySelector('[data-ag-dt-time="08:00"]');
    if (targetHourSlot && typeof targetHourSlot.offsetTop === 'number') {
      slotsContainer.scrollTop = Math.max(0, targetHourSlot.offsetTop - 16);
    }
  },

  positionPopover(popover, triggerEl) {
    if (!popover || typeof window === 'undefined') return;

    const winW = window.innerWidth || 1200;
    const winH = window.innerHeight || 800;
    const margin = 12;

    let rect = null;
    if (triggerEl && typeof triggerEl.getBoundingClientRect === 'function') {
      const r = triggerEl.getBoundingClientRect();
      if ((r.width > 0 || r.height > 0) && (r.top !== 0 || r.left !== 0 || r.bottom !== 0 || r.right !== 0)) {
        rect = r;
      }
    }

    popover.style.display = 'block';
    popover.style.visibility = 'hidden';

    const popRect = typeof popover.getBoundingClientRect === 'function' ? popover.getBoundingClientRect() : null;
    const fallbackW = popover.classList.contains('is-date-only') ? 276 : 444;
    const popW = Math.max(250, Math.ceil((popRect && popRect.width) || fallbackW));
    const popH = Math.max(260, Math.ceil((popRect && popRect.height) || 355));

    let left = margin;
    let top = margin;

    if (rect) {
      left = rect.left;
      if (left + popW > winW - margin) {
        left = rect.right - popW;
      }
      if (left + popW > winW - margin) {
        left = winW - popW - margin;
      }
      if (left < margin) left = margin;

      const spaceBelow = winH - rect.bottom - margin;
      const spaceAbove = rect.top - margin;

      if (spaceBelow >= popH || spaceBelow >= spaceAbove) {
        top = rect.bottom + 6;
      } else {
        top = rect.top - popH - 6;
      }

      if (top + popH > winH - margin) {
        top = winH - popH - margin;
      }
      if (top < margin) {
        top = margin;
      }
    } else {
      left = Math.max(margin, Math.round((winW - popW) / 2));
      top = Math.max(margin, Math.round((winH - popH) / 2));
    }

    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
    popover.style.visibility = 'visible';
  },

  wasRecentlyDismissed() {
    return typeof this._lastOutsideCloseAt === 'number' && (Date.now() - this._lastOutsideCloseAt) < 350;
  },

  bindGlobalEvents() {
    if (this._globalBound || typeof document === 'undefined') return;
    this._globalBound = true;

    document.addEventListener('mousedown', (e) => {
      if (!this.isOpen()) return;
      const popover = document.getElementById('ag-datetime-popover');
      const state = this._activeState;
      if (popover && popover.contains(e.target)) return;
      if (state && state.triggerEl && state.triggerEl.contains(e.target)) return;
      this._lastOutsideCloseAt = Date.now();
      this.close(false);
    }, true);

    document.addEventListener('keydown', (e) => {
      if (!this.isOpen()) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        this.close(true);
      }
    }, true);

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', () => {
        if (!this.isOpen() || !this._activeState) return;
        const popover = document.getElementById('ag-datetime-popover');
        this.positionPopover(popover, this._activeState.triggerEl);
      });
    }

    document.addEventListener('scroll', (e) => {
      if (!this.isOpen() || !this._activeState) return;
      const popover = document.getElementById('ag-datetime-popover');
      if (popover && e && e.target && (e.target === popover || (typeof popover.contains === 'function' && popover.contains(e.target)))) {
        return;
      }
      this.positionPopover(popover, this._activeState.triggerEl);
    }, true);
  },

  escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
};

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => DateTimePickerManager.init());
  } else {
    DateTimePickerManager.init();
  }
}

if (typeof window !== 'undefined') {
  window.DateTimePickerManager = DateTimePickerManager;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = DateTimePickerManager;
}
