import {
  DEFAULT_INPUTS,
  LIMITS,
  calculateRoi,
  convertDelayUnit,
} from './calculator.js';
import {
  buildLangUrl,
  formatCount,
  formatEur,
  formatMultiple,
  formatPercent,
  formatSignedEur,
  formatSignedPercent,
  resolveInitialLang,
  t,
} from './i18n.js';
import { buildScopeBrief } from './brief.js';

const FIELD_META = [
  { key: 'monthlyLeads', inputId: 'input-monthly-leads', errorId: 'err-monthly-leads' },
  { key: 'clientValue', inputId: 'input-client-value', errorId: 'err-client-value' },
  { key: 'delayValue', inputId: 'input-delay-value', errorId: 'err-delay-value' },
  { key: 'dormantLeads', inputId: 'input-dormant-leads', errorId: 'err-dormant-leads' },
  {
    key: 'baselineBookingRate',
    inputId: 'input-baseline-booking',
    errorId: 'err-baseline-booking',
  },
  {
    key: 'delaySensitivity',
    inputId: 'input-delay-sensitivity',
    errorId: 'err-delay-sensitivity',
  },
  { key: 'appointmentUpliftPp', inputId: 'input-uplift', errorId: 'err-uplift' },
  {
    key: 'dormantRecoveryRate',
    inputId: 'input-dormant-recovery',
    errorId: 'err-dormant-recovery',
  },
  { key: 'bookingToClientRate', inputId: 'input-close-rate', errorId: 'err-close-rate' },
  { key: 'pilotDormantShare', inputId: 'input-pilot-share', errorId: 'err-pilot-share' },
  { key: 'grossMarginRate', inputId: 'input-margin-rate', errorId: 'err-margin-rate' },
];

const state = {
  lang: resolveInitialLang(window.location.search),
  inputs: {
    monthlyLeads: String(DEFAULT_INPUTS.monthlyLeads),
    clientValue: String(DEFAULT_INPUTS.clientValue),
    delayValue: String(DEFAULT_INPUTS.delayValue),
    delayUnit: DEFAULT_INPUTS.delayUnit,
    dormantLeads: String(DEFAULT_INPUTS.dormantLeads),
    baselineBookingRate: String(DEFAULT_INPUTS.baselineBookingRate),
    delaySensitivity: String(DEFAULT_INPUTS.delaySensitivity),
    appointmentUpliftPp: String(DEFAULT_INPUTS.appointmentUpliftPp),
    dormantRecoveryRate: String(DEFAULT_INPUTS.dormantRecoveryRate),
    bookingToClientRate: String(DEFAULT_INPUTS.bookingToClientRate),
    pilotDormantShare: String(DEFAULT_INPUTS.pilotDormantShare),
    useMargin: DEFAULT_INPUTS.useMargin,
    grossMarginRate: String(DEFAULT_INPUTS.grossMarginRate),
  },
  lastResult: null,
};

const els = {
  langEn: document.getElementById('lang-en'),
  langEs: document.getElementById('lang-es'),
  resetBtn: document.getElementById('reset-btn'),
  rangeClientValue: document.getElementById('range-client-value'),
  clientValueChip: document.getElementById('client-value-chip'),
  delayUnitSelect: document.getElementById('select-delay-unit'),
  toggleMargin: document.getElementById('toggle-margin'),
  marginFieldWrap: document.getElementById('margin-field-wrap'),
  readoutExposureDetail: document.getElementById('readout-exposure-detail'),
  readoutEffectiveUplift: document.getElementById('readout-effective-uplift'),
  readoutProjectedRate: document.getElementById('readout-projected-rate'),
  readoutCappedNote: document.getElementById('readout-capped-note'),
  readoutPilotSplit: document.getElementById('readout-pilot-split'),
  basisReadout: document.getElementById('basis-readout'),
  statusBanner: document.getElementById('status-banner'),
  statusBannerTitle: document.getElementById('status-banner-title'),
  statusBannerBody: document.getElementById('status-banner-body'),
  breakevenFreshLeads: document.getElementById('breakeven-fresh-leads'),
  continuityNote: document.getElementById('continuity-note'),
  continuityBody: document.getElementById('continuity-body'),
  ledgerBody: document.getElementById('ledger-body'),
  downloadBtn: document.getElementById('download-btn'),
  downloadStatus: document.getElementById('download-status'),
  downloadDisabledNote: document.getElementById('download-disabled-note'),
  briefPreview: document.getElementById('brief-preview'),
  previewDetails: document.getElementById('preview-details'),
  liveAnnouncer: document.getElementById('live-announcer'),
};

function announce(message) {
  els.liveAnnouncer.textContent = '';
  window.setTimeout(() => {
    els.liveAnnouncer.textContent = message;
  }, 10);
}

function getStatusText(status) {
  const keys = {
    positive: 'statusPositive',
    breakeven: 'statusBreakeven',
    negative: 'statusNegative',
    zero: 'statusZero',
    noImpact: 'statusNoImpact',
    invalid: 'statusInvalid',
  };
  return t(state.lang, keys[status] || 'statusInvalid');
}

function applyTranslations() {
  const lang = state.lang;
  document.documentElement.lang = lang;
  document.title = t(lang, 'pageTitle');
  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc) {
    metaDesc.setAttribute('content', t(lang, 'metaDescription'));
  }

  document.querySelectorAll('[data-i18n]').forEach((node) => {
    const key = node.getAttribute('data-i18n');
    if (key) {
      node.textContent = t(lang, key);
    }
  });

  document.querySelectorAll('[data-i18n-aria]').forEach((node) => {
    const key = node.getAttribute('data-i18n-aria');
    if (key) {
      node.setAttribute('aria-label', t(lang, key));
    }
  });

  els.langEn.setAttribute('aria-pressed', String(lang === 'en'));
  els.langEs.setAttribute('aria-pressed', String(lang === 'es'));

  const ticks = document.querySelectorAll('.range-ticks span');
  if (ticks.length === 2) {
    ticks[0].textContent = formatEur(LIMITS.clientValue.min, lang);
    ticks[1].textContent = formatEur(LIMITS.clientValue.max, lang);
  }
}

function syncFormFromState() {
  for (const meta of FIELD_META) {
    const input = document.getElementById(meta.inputId);
    if (input) {
      input.value = state.inputs[meta.key];
    }
  }
  els.delayUnitSelect.value = state.inputs.delayUnit;
  els.toggleMargin.checked = Boolean(state.inputs.useMargin);
  els.marginFieldWrap.hidden = !state.inputs.useMargin;

  const numericValue = Number(state.inputs.clientValue);
  if (
    Number.isFinite(numericValue) &&
    numericValue >= LIMITS.clientValue.min &&
    numericValue <= LIMITS.clientValue.max
  ) {
    els.rangeClientValue.value = String(numericValue);
  }
}

function clearValidationUi() {
  for (const meta of FIELD_META) {
    const input = document.getElementById(meta.inputId);
    const err = document.getElementById(meta.errorId);
    if (input) {
      input.removeAttribute('aria-invalid');
    }
    if (err) {
      err.hidden = true;
      err.textContent = '';
    }
  }
}

function renderValidationErrors(errors) {
  clearValidationUi();
  for (const meta of FIELD_META) {
    const code = errors[meta.key];
    if (!code) {
      continue;
    }
    const input = document.getElementById(meta.inputId);
    const err = document.getElementById(meta.errorId);
    if (input) {
      input.setAttribute('aria-invalid', 'true');
    }
    if (err) {
      err.textContent = t(state.lang, code);
      err.hidden = false;
    }
  }
}

function setPillClass(el, status) {
  el.classList.remove('is-negative', 'is-danger', 'is-breakeven', 'is-neutral');
  if (status === 'negative' || status === 'zero' || status === 'invalid') {
    el.classList.add('is-negative');
  } else if (status === 'breakeven' || status === 'noImpact') {
    el.classList.add('is-breakeven');
  }
}

function formatBreakEvenLine(scenario) {
  const lang = state.lang;
  if (scenario.breakEvenClients === null) {
    return t(lang, 'breakEvenUnreachable');
  }
  const clientWord =
    scenario.breakEvenWholeClients === 1
      ? t(lang, 'breakEvenClientSingle')
      : t(lang, 'breakEvenClientsUnit');
  const clientLabel = `${formatCount(scenario.breakEvenWholeClients, lang, 0)} ${clientWord}`;
  if (scenario.breakEvenAppointments === null) {
    return `${clientLabel} (${t(lang, 'breakEvenZeroClose')})`;
  }
  return `${clientLabel} (${formatCount(scenario.breakEvenAppointments, lang, 1)} ${t(lang, 'breakEvenApptsUnit')})`;
}

function renderScenarioCard(prefix, scenario) {
  const lang = state.lang;
  const statusEl = document.getElementById(`${prefix}-status`);
  const valEl = document.getElementById(`${prefix}-value`);
  const netEl = document.getElementById(`${prefix}-net`);
  const roiEl = document.getElementById(`${prefix}-roi`);
  const freshEl = document.getElementById(`${prefix}-fresh-appts`);
  const dormantEl = document.getElementById(`${prefix}-dormant-appts`);
  const clientsEl = document.getElementById(`${prefix}-clients`);
  const beEl = document.getElementById(`${prefix}-breakeven`);

  statusEl.textContent = getStatusText(scenario.status);
  setPillClass(statusEl, scenario.status);

  valEl.textContent = formatEur(scenario.totalValue, lang);
  netEl.textContent = formatSignedEur(scenario.netValue, lang);
  netEl.classList.toggle('is-negative', Math.round(scenario.netValue) < 0);
  netEl.classList.toggle('is-positive', scenario.netValue >= 1);

  const roiStr =
    scenario.roiPercent === null ? '-' : formatSignedPercent(scenario.roiPercent, lang);
  const multStr =
    scenario.returnMultiple === null ? '-' : formatMultiple(scenario.returnMultiple, lang);
  roiEl.textContent = `${roiStr} · ${multStr}`;
  roiEl.classList.toggle('is-negative', Math.round(scenario.roiPercent) < 0);
  roiEl.classList.toggle('is-positive', scenario.netValue >= 1);

  freshEl.textContent = formatCount(scenario.freshAppointments, lang, 1);
  dormantEl.textContent = formatCount(scenario.dormantAppointments, lang, 1);
  clientsEl.textContent = formatCount(scenario.totalClients, lang, 1);
  beEl.textContent = formatBreakEvenLine(scenario);
}

function renderInvalidScenarioCard(prefix) {
  const na = t(state.lang, 'noDataValue');
  const statusEl = document.getElementById(`${prefix}-status`);
  statusEl.textContent = getStatusText('invalid');
  setPillClass(statusEl, 'invalid');
  document.getElementById(`${prefix}-value`).textContent = na;
  const netEl = document.getElementById(`${prefix}-net`);
  netEl.textContent = '-';
  netEl.classList.remove('is-negative', 'is-positive');
  const roiEl = document.getElementById(`${prefix}-roi`);
  roiEl.textContent = '-';
  roiEl.classList.remove('is-negative', 'is-positive');
  document.getElementById(`${prefix}-fresh-appts`).textContent = '-';
  document.getElementById(`${prefix}-dormant-appts`).textContent = '-';
  document.getElementById(`${prefix}-clients`).textContent = '-';
  document.getElementById(`${prefix}-breakeven`).textContent = '-';
}

function renderBars(scenarios) {
  const lang = state.lang;
  const maxScale = Math.max(
    scenarios.pilot.totalValue,
    scenarios.monthOne.totalValue,
    scenarios.ongoingMonth.totalValue,
    scenarios.monthOne.fee,
    1
  );

  const items = [
    { prefix: 'pilot', scenario: scenarios.pilot, labelKey: 'colPilot' },
    { prefix: 'month1', scenario: scenarios.monthOne, labelKey: 'colMonthOne' },
    { prefix: 'ongoing', scenario: scenarios.ongoingMonth, labelKey: 'colOngoing' },
  ];

  for (const item of items) {
    const s = item.scenario;
    const freshPct = Math.max(0, Math.min(100, (s.freshValue / maxScale) * 100));
    const dormantPct = Math.max(0, Math.min(100 - freshPct, (s.dormantValue / maxScale) * 100));
    const feePct = Math.max(0, Math.min(99.5, (s.fee / maxScale) * 100));

    document.getElementById(`bar-${item.prefix}-total`).textContent = formatEur(s.totalValue, lang);
    document.getElementById(`bar-${item.prefix}-fresh`).style.width = `${freshPct}%`;
    document.getElementById(`bar-${item.prefix}-dormant`).style.width = `${dormantPct}%`;
    document.getElementById(`bar-${item.prefix}-fee`).style.left = `${feePct}%`;
    document.getElementById(`bar-${item.prefix}-track`).setAttribute(
      'aria-label',
      `${t(lang, item.labelKey)}: ${formatEur(s.freshValue, lang)} ${t(lang, 'barAriaFresh')}, ${formatEur(s.dormantValue, lang)} ${t(lang, 'barAriaDormant')}, ${formatEur(s.fee, lang)} ${t(lang, 'barAriaFee')}`
    );
  }
}

function renderEmptyBars() {
  for (const prefix of ['pilot', 'month1', 'ongoing']) {
    document.getElementById(`bar-${prefix}-total`).textContent = '-';
    document.getElementById(`bar-${prefix}-track`).setAttribute('aria-label', t(state.lang, 'statusInvalid'));
    document.getElementById(`bar-${prefix}-fresh`).style.width = '0%';
    document.getElementById(`bar-${prefix}-dormant`).style.width = '0%';
    document.getElementById(`bar-${prefix}-fee`).style.left = '0%';
  }
}

function renderLedger(scenarios) {
  const lang = state.lang;
  const cols = [
    { key: 'pilot', label: t(lang, 'colPilot'), data: scenarios.pilot },
    { key: 'monthOne', label: t(lang, 'colMonthOne'), data: scenarios.monthOne },
    { key: 'postPilotMonthOne', label: t(lang, 'colPostPilot'), data: scenarios.postPilotMonthOne },
    { key: 'ongoingMonth', label: t(lang, 'colOngoing'), data: scenarios.ongoingMonth },
  ];

  const rows = [
    { label: t(lang, 'rowFreshLeads'), fmt: (s) => formatCount(s.freshLeads, lang, 1) },
    { label: t(lang, 'rowDormantWorked'), fmt: (s) => formatCount(s.dormantLeadsWorked, lang, 0) },
    {
      label: t(lang, 'rowRemainingDormant'),
      fmt: (s) => formatCount(s.remainingDormantAfter, lang, 0),
    },
    { label: t(lang, 'rowFreshAppts'), fmt: (s) => formatCount(s.freshAppointments, lang, 1) },
    { label: t(lang, 'rowDormantAppts'), fmt: (s) => formatCount(s.dormantAppointments, lang, 1) },
    { label: t(lang, 'rowTotalAppts'), fmt: (s) => formatCount(s.totalAppointments, lang, 1) },
    { label: t(lang, 'rowClients'), fmt: (s) => formatCount(s.totalClients, lang, 1) },
    { label: t(lang, 'rowGrossRev'), fmt: (s) => formatEur(s.totalGrossRevenue, lang) },
    { label: t(lang, 'rowEvaluatedVal'), fmt: (s) => formatEur(s.totalValue, lang) },
    { label: t(lang, 'rowFee'), fmt: (s) => formatEur(s.fee, lang) },
    {
      label: t(lang, 'rowNet'),
      fmt: (s) => formatSignedEur(s.netValue, lang),
      emphasis: true,
      negCheck: (s) => Math.round(s.netValue) < 0,
    },
    {
      label: t(lang, 'rowRoi'),
      fmt: (s) => (s.roiPercent === null ? '-' : formatSignedPercent(s.roiPercent, lang)),
      negCheck: (s) => Math.round(s.roiPercent) < 0,
    },
  ];

  const frag = document.createDocumentFragment();
  for (const row of rows) {
    const tr = document.createElement('tr');
    if (row.emphasis) {
      tr.className = 'is-emphasis';
    }
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = row.label;
    tr.appendChild(th);

    for (const col of cols) {
      const td = document.createElement('td');
      td.setAttribute('data-label', col.label);
      td.textContent = row.fmt(col.data);
      if (row.negCheck && row.negCheck(col.data)) {
        td.classList.add('is-negative');
      }
      tr.appendChild(td);
    }
    frag.appendChild(tr);
  }
  els.ledgerBody.replaceChildren(frag);
}

function renderBanner(result) {
  const lang = state.lang;
  if (!result.valid) {
    els.statusBanner.hidden = false;
    els.statusBanner.classList.add('is-danger');
    els.statusBannerTitle.textContent = t(lang, 'bannerInvalidTitle');
    els.statusBannerBody.textContent = t(lang, 'bannerInvalidBody');
    return;
  }

  const { flags, scenarios } = result.model;
  let titleKey = '';
  let bodyKey = '';
  let isDanger = false;

  if (flags.zeroAllLeads) {
    titleKey = 'bannerZeroTitle';
    bodyKey = 'bannerZeroBody';
    isDanger = true;
  } else if (flags.zeroCloseRate) {
    titleKey = 'bannerZeroCloseTitle';
    bodyKey = 'bannerZeroCloseBody';
    isDanger = true;
  } else if (flags.dormantOnly) {
    titleKey = 'bannerDormantOnlyTitle';
    bodyKey = 'bannerDormantOnlyBody';
  } else if (flags.speedAlreadyFast) {
    titleKey = 'bannerSpeedFastTitle';
    bodyKey = 'bannerSpeedFastBody';
  } else if (flags.noFreshSpeedUplift) {
    titleKey = 'bannerNoFreshUpliftTitle';
    bodyKey = 'bannerNoFreshUpliftBody';
  } else if (scenarios.ongoingMonth.status === 'negative') {
    titleKey = 'bannerNegativeOngoingTitle';
    bodyKey = 'bannerNegativeOngoingBody';
    isDanger = true;
  }

  if (!titleKey) {
    els.statusBanner.hidden = true;
    els.statusBanner.classList.remove('is-danger');
    return;
  }

  els.statusBanner.hidden = false;
  els.statusBanner.classList.toggle('is-danger', isDanger);
  els.statusBannerTitle.textContent = t(lang, titleKey);
  els.statusBannerBody.textContent = t(lang, bodyKey);
}

function renderContinuity(model) {
  const lang = state.lang;
  els.continuityNote.hidden = false;
  els.continuityBody.textContent = [
    t(lang, 'continuityBodyPrefix'),
    formatCount(model.pilotDormantLeads, lang, 0),
    t(lang, 'continuityBodyMid'),
    formatCount(model.remainingDormantAfterPilot, lang, 0),
    t(lang, 'continuityBodyMid2'),
    formatEur(model.scenarios.postPilotMonthOne.totalValue, lang),
    t(lang, 'continuityBodySuffix'),
  ].join(' ');
}

function render() {
  applyTranslations();
  const result = calculateRoi(state.inputs);
  state.lastResult = result;

  els.marginFieldWrap.hidden = !state.inputs.useMargin;
  els.basisReadout.textContent = state.inputs.useMargin
    ? t(state.lang, 'basisMargin')
    : t(state.lang, 'basisRevenue');

  if (!result.valid) {
    renderValidationErrors(result.errors);
    els.clientValueChip.textContent = '-';
    els.readoutExposureDetail.textContent = '-';
    els.readoutEffectiveUplift.textContent = '-';
    els.readoutProjectedRate.textContent = '-';
    els.readoutCappedNote.hidden = true;
    els.readoutPilotSplit.textContent = '-';
    els.breakevenFreshLeads.textContent = '-';
    els.continuityNote.hidden = true;
    els.ledgerBody.replaceChildren();
    renderInvalidScenarioCard('pilot');
    renderInvalidScenarioCard('month1');
    renderInvalidScenarioCard('ongoing');
    renderEmptyBars();
    renderBanner(result);
    els.downloadBtn.disabled = true;
    els.downloadDisabledNote.hidden = false;
    els.briefPreview.textContent = t(state.lang, 'bannerInvalidBody');
    return;
  }

  clearValidationUi();
  const { inputs, model } = result;
  const lang = state.lang;

  els.clientValueChip.textContent = formatEur(inputs.clientValue, lang);
  els.rangeClientValue.value = String(inputs.clientValue);

  const exposureText = formatPercent(model.delayExposure * 100, lang, 0);
  els.readoutExposureDetail.textContent = exposureText;
  els.readoutEffectiveUplift.textContent = `+${formatCount(model.effectiveFreshUplift * 100, lang, 1)} pp`;
  els.readoutProjectedRate.textContent = formatPercent(model.projectedFreshBookingRate * 100, lang, 1);
  els.readoutCappedNote.hidden = !model.upliftWasCapped;
  els.readoutPilotSplit.textContent = `${formatCount(model.pilotDormantLeads, lang, 0)} / ${formatCount(model.remainingDormantAfterPilot, lang, 0)}`;

  if (model.basis === 'margin') {
    els.basisReadout.textContent = `${t(lang, 'basisMargin')} (${formatPercent(inputs.grossMarginRate, lang, 0)})`;
  } else {
    els.basisReadout.textContent = t(lang, 'basisRevenue');
  }

  renderBanner(result);
  renderScenarioCard('pilot', model.scenarios.pilot);
  renderScenarioCard('month1', model.scenarios.monthOne);
  renderScenarioCard('ongoing', model.scenarios.ongoingMonth);

  if (model.breakEvenMonthlyFreshLeads === null) {
    els.breakevenFreshLeads.textContent = t(lang, 'breakEvenFreshLeadsUnreachable');
  } else {
    els.breakevenFreshLeads.textContent = `${formatCount(model.breakEvenMonthlyFreshLeads, lang, 0)} ${t(lang, 'leadsUnit')}`;
  }

  renderBars(model.scenarios);
  renderContinuity(model);
  renderLedger(model.scenarios);

  els.downloadBtn.disabled = false;
  els.downloadDisabledNote.hidden = true;

  const brief = buildScopeBrief(result, lang);
  els.briefPreview.textContent = brief.content;
}

function setLanguage(nextLang) {
  const safeLang = nextLang === 'es' ? 'es' : 'en';
  if (state.lang === safeLang) {
    return;
  }
  state.lang = safeLang;
  const nextUrl = buildLangUrl(window.location.href, safeLang);
  window.history.replaceState(null, '', nextUrl);
  els.downloadStatus.textContent = '';
  render();
  announce(t(safeLang, 'langSwitched'));
}

function bindEvents() {
  els.langEn.addEventListener('click', () => setLanguage('en'));
  els.langEs.addEventListener('click', () => setLanguage('es'));

  for (const meta of FIELD_META) {
    const input = document.getElementById(meta.inputId);
    if (!input) {
      continue;
    }
    input.addEventListener('input', () => {
      state.inputs[meta.key] = input.value;
      els.downloadStatus.textContent = '';
      render();
    });
  }

  els.rangeClientValue.addEventListener('input', () => {
    state.inputs.clientValue = els.rangeClientValue.value;
    document.getElementById('input-client-value').value = els.rangeClientValue.value;
    els.downloadStatus.textContent = '';
    render();
  });

  els.delayUnitSelect.addEventListener('change', () => {
    const prevUnit = state.inputs.delayUnit;
    const nextUnit = els.delayUnitSelect.value === 'minutes' ? 'minutes' : 'hours';
    state.inputs.delayValue = convertDelayUnit(state.inputs.delayValue, prevUnit, nextUnit);
    state.inputs.delayUnit = nextUnit;
    document.getElementById('input-delay-value').value = state.inputs.delayValue;
    els.downloadStatus.textContent = '';
    render();
  });

  els.toggleMargin.addEventListener('change', () => {
    state.inputs.useMargin = els.toggleMargin.checked;
    els.downloadStatus.textContent = '';
    render();
  });

  els.resetBtn.addEventListener('click', () => {
    state.inputs = {
      monthlyLeads: String(DEFAULT_INPUTS.monthlyLeads),
      clientValue: String(DEFAULT_INPUTS.clientValue),
      delayValue: String(DEFAULT_INPUTS.delayValue),
      delayUnit: DEFAULT_INPUTS.delayUnit,
      dormantLeads: String(DEFAULT_INPUTS.dormantLeads),
      baselineBookingRate: String(DEFAULT_INPUTS.baselineBookingRate),
      delaySensitivity: String(DEFAULT_INPUTS.delaySensitivity),
      appointmentUpliftPp: String(DEFAULT_INPUTS.appointmentUpliftPp),
      dormantRecoveryRate: String(DEFAULT_INPUTS.dormantRecoveryRate),
      bookingToClientRate: String(DEFAULT_INPUTS.bookingToClientRate),
      pilotDormantShare: String(DEFAULT_INPUTS.pilotDormantShare),
      useMargin: DEFAULT_INPUTS.useMargin,
      grossMarginRate: String(DEFAULT_INPUTS.grossMarginRate),
    };
    syncFormFromState();
    els.downloadStatus.textContent = '';
    render();
    announce(t(state.lang, 'resetDone'));
  });

  els.downloadBtn.addEventListener('click', () => {
    if (!state.lastResult || !state.lastResult.valid) {
      return;
    }
    const { filename, content } = buildScopeBrief(state.lastResult, state.lang);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    els.downloadStatus.textContent = t(state.lang, 'downloadSuccess');
  });
}

if (window.matchMedia('(max-width: 979px)').matches) {
  document.querySelector('.assumptions-card').open = false;
}
syncFormFromState();
bindEvents();
render();
