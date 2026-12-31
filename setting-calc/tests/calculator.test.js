import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_INPUTS,
  PLAN_FEES,
  SERVICE_LINKS,
  TARGET_RESPONSE_MINUTES,
  calculateRoi,
  computeDelayExposure,
  convertDelayUnit,
  parseNumericField,
} from '../src/calculator.js';
import {
  STRINGS,
  buildLangUrl,
  formatEur,
  formatSignedEur,
  resolveInitialLang,
} from '../src/i18n.js';
import { buildScopeBrief } from '../src/brief.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function approxEqual(actual, expected, eps = 1e-6, message = '') {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `${message} Expected ${expected}, received ${actual}`
  );
}

test('default scenario computes prorated fresh volume and separates dormant pool without double counting', () => {
  const result = calculateRoi(DEFAULT_INPUTS);
  assert.equal(result.valid, true);
  assert.equal(result.errors && Object.keys(result.errors).length, 0);

  const { model } = result;
  const { pilot, monthOne, postPilotMonthOne, ongoingMonth } = model.scenarios;

  // Fresh proration: 14 / 30 of monthly leads
  approxEqual(pilot.freshLeads, DEFAULT_INPUTS.monthlyLeads * (14 / 30));
  assert.equal(pilot.fee, PLAN_FEES.pilotEur);
  assert.equal(monthOne.fee, PLAN_FEES.monthlyEur);
  assert.equal(ongoingMonth.fee, PLAN_FEES.monthlyEur);

  // Dormant split is exact and non-overlapping
  assert.equal(pilot.dormantLeadsWorked + postPilotMonthOne.dormantLeadsWorked, DEFAULT_INPUTS.dormantLeads);
  assert.equal(pilot.remainingDormantAfter, postPilotMonthOne.dormantLeadsWorked);
  assert.equal(monthOne.dormantLeadsWorked, DEFAULT_INPUTS.dormantLeads);
  assert.equal(monthOne.remainingDormantAfter, 0);

  // Dormant pool is NEVER repeated in ongoing months (2+)
  assert.equal(ongoingMonth.dormantLeadsWorked, 0);
  assert.equal(ongoingMonth.dormantAppointments, 0);
  assert.equal(ongoingMonth.dormantValue, 0);

  // Pilot + post-pilot Month 1 dormant appointments equal standalone Month 1 dormant appointments
  approxEqual(
    pilot.dormantAppointments + postPilotMonthOne.dormantAppointments,
    monthOne.dormantAppointments
  );

  // Appointments and value add up cleanly without double counting
  approxEqual(pilot.totalAppointments, pilot.freshAppointments + pilot.dormantAppointments);
  approxEqual(pilot.totalValue, pilot.freshValue + pilot.dormantValue);
  approxEqual(pilot.netValue, pilot.totalValue - pilot.fee);
  assert.ok(pilot.totalValue > pilot.fee);
  assert.ok(monthOne.totalValue > monthOne.fee);
  assert.ok(ongoingMonth.totalValue > ongoingMonth.fee);
  assert.equal(pilot.status, 'positive');
});

test('response delay exposure is monotonic and zero at or below target 5 minutes', () => {
  assert.equal(computeDelayExposure(0), 0);
  assert.equal(computeDelayExposure(TARGET_RESPONSE_MINUTES), 0);

  const e15 = computeDelayExposure(15);
  const e60 = computeDelayExposure(60);
  const e240 = computeDelayExposure(240);
  const e1440 = computeDelayExposure(1440);

  assert.ok(e15 > 0 && e15 < e60);
  assert.ok(e60 < e240);
  assert.ok(e240 < e1440 && e1440 <= 1);

  const fastResult = calculateRoi({ ...DEFAULT_INPUTS, delayValue: 5, delayUnit: 'minutes' });
  assert.equal(fastResult.valid, true);
  assert.equal(fastResult.model.effectiveFreshUplift, 0);
  assert.equal(fastResult.model.flags.speedAlreadyFast, true);
  assert.equal(fastResult.model.scenarios.pilot.freshAppointments, 0);
  assert.equal(fastResult.model.scenarios.ongoingMonth.freshAppointments, 0);
  assert.equal(fastResult.model.scenarios.ongoingMonth.status, 'noImpact');
  assert.equal(fastResult.model.breakEvenMonthlyFreshLeads, null);
  // Dormant pool still works independently when speed is already fast
  assert.ok(fastResult.model.scenarios.pilot.dormantAppointments > 0);
});

test('effective fresh uplift is capped so baseline plus uplift never exceeds 100%', () => {
  const result = calculateRoi({
    ...DEFAULT_INPUTS,
    baselineBookingRate: 95,
    delaySensitivity: 100,
    appointmentUpliftPp: 20,
    delayValue: 24,
    delayUnit: 'hours',
  });
  assert.equal(result.valid, true);
  assert.equal(result.model.upliftWasCapped, true);
  approxEqual(result.model.projectedFreshBookingRate, 1);
  approxEqual(result.model.effectiveFreshUplift, 0.05);
});

test('zero leads, dormant-only, fresh-only, and zero close rate edge cases are handled honestly', () => {
  const zero = calculateRoi({ ...DEFAULT_INPUTS, monthlyLeads: 0, dormantLeads: 0 });
  assert.equal(zero.valid, true);
  assert.equal(zero.model.flags.zeroAllLeads, true);
  assert.equal(zero.model.scenarios.pilot.totalAppointments, 0);
  assert.equal(zero.model.scenarios.pilot.netValue, -250);
  assert.equal(zero.model.scenarios.pilot.roiPercent, -100);
  assert.equal(zero.model.scenarios.pilot.status, 'zero');
  assert.equal(zero.model.scenarios.monthOne.netValue, -500);
  assert.equal(zero.model.scenarios.ongoingMonth.netValue, -500);

  const dormantOnly = calculateRoi({ ...DEFAULT_INPUTS, monthlyLeads: 0, dormantLeads: 200 });
  assert.equal(dormantOnly.valid, true);
  assert.equal(dormantOnly.model.flags.dormantOnly, true);
  assert.ok(dormantOnly.model.scenarios.monthOne.totalValue > 0);
  assert.equal(dormantOnly.model.scenarios.ongoingMonth.totalValue, 0);
  assert.equal(dormantOnly.model.scenarios.ongoingMonth.status, 'zero');

  const freshOnly = calculateRoi({ ...DEFAULT_INPUTS, monthlyLeads: 80, dormantLeads: 0 });
  assert.equal(freshOnly.valid, true);
  assert.equal(freshOnly.model.flags.freshOnly, true);
  approxEqual(
    freshOnly.model.scenarios.monthOne.totalValue,
    freshOnly.model.scenarios.ongoingMonth.totalValue
  );

  const zeroClose = calculateRoi({ ...DEFAULT_INPUTS, bookingToClientRate: 0 });
  assert.equal(zeroClose.valid, true);
  assert.equal(zeroClose.model.flags.zeroCloseRate, true);
  assert.ok(zeroClose.model.scenarios.pilot.totalAppointments > 0);
  assert.equal(zeroClose.model.scenarios.pilot.totalClients, 0);
  assert.equal(zeroClose.model.scenarios.pilot.totalValue, 0);
  assert.equal(zeroClose.model.scenarios.pilot.breakEvenAppointments, null);
  assert.equal(zeroClose.model.breakEvenMonthlyFreshLeads, null);
});

test('negative ROI and break-even classification work accurately', () => {
  const negative = calculateRoi({
    ...DEFAULT_INPUTS,
    monthlyLeads: 25,
    dormantLeads: 0,
    clientValue: 500,
  });
  assert.equal(negative.valid, true);
  assert.ok(negative.model.scenarios.ongoingMonth.netValue < 0);
  assert.equal(negative.model.scenarios.ongoingMonth.status, 'negative');
  assert.ok(negative.model.scenarios.ongoingMonth.roiPercent < 0);

  // Construct exact break-even for ongoingMonth (€500 fee, clientValue €500, close 100%, 100 fresh leads => need uplift 0.01)
  const delayExposure = computeDelayExposure(60);
  const exactUpliftPp = 1 / delayExposure; // 0.01 = (exactUpliftPp/100) * 1 * delayExposure
  const be = calculateRoi({
    ...DEFAULT_INPUTS,
    monthlyLeads: 100,
    dormantLeads: 0,
    clientValue: 500,
    delayValue: 60,
    delayUnit: 'minutes',
    delaySensitivity: 100,
    appointmentUpliftPp: exactUpliftPp,
    bookingToClientRate: 100,
    baselineBookingRate: 0,
    useMargin: false,
  });
  assert.equal(be.valid, true);
  approxEqual(be.model.scenarios.ongoingMonth.totalValue, 500, 1e-4);
  assert.equal(be.model.scenarios.ongoingMonth.status, 'breakeven');
});

test('gross margin mode scales evaluated value while keeping gross revenue intact', () => {
  const rev = calculateRoi({ ...DEFAULT_INPUTS, useMargin: false });
  const margin = calculateRoi({ ...DEFAULT_INPUTS, useMargin: true, grossMarginRate: 50 });

  assert.equal(rev.valid, true);
  assert.equal(margin.valid, true);
  assert.equal(margin.model.basis, 'margin');
  approxEqual(
    margin.model.scenarios.monthOne.totalGrossRevenue,
    rev.model.scenarios.monthOne.totalGrossRevenue
  );
  approxEqual(
    margin.model.scenarios.monthOne.totalValue,
    rev.model.scenarios.monthOne.totalValue * 0.5
  );
  approxEqual(
    margin.model.scenarios.monthOne.breakEvenClients,
    rev.model.scenarios.monthOne.breakEvenClients * 2
  );
});

test('validation rejects out-of-range client values, negative or fractional leads, and empty inputs', () => {
  const lowVal = calculateRoi({ ...DEFAULT_INPUTS, clientValue: 299 });
  assert.equal(lowVal.valid, false);
  assert.equal(lowVal.errors.clientValue, 'errClientValueRange');

  const highVal = calculateRoi({ ...DEFAULT_INPUTS, clientValue: 3001 });
  assert.equal(highVal.valid, false);
  assert.equal(highVal.errors.clientValue, 'errClientValueRange');

  const fracLeads = calculateRoi({ ...DEFAULT_INPUTS, monthlyLeads: 12.5 });
  assert.equal(fracLeads.valid, false);
  assert.equal(fracLeads.errors.monthlyLeads, 'errWholeNumber');

  const negDormant = calculateRoi({ ...DEFAULT_INPUTS, dormantLeads: -10 });
  assert.equal(negDormant.valid, false);
  assert.equal(negDormant.errors.dormantLeads, 'errDormantLeadsRange');

  const blankDelay = calculateRoi({ ...DEFAULT_INPUTS, delayValue: '' });
  assert.equal(blankDelay.valid, false);
  assert.equal(blankDelay.errors.delayValue, 'errRequiredNumber');

  const badDelayHours = calculateRoi({ ...DEFAULT_INPUTS, delayValue: 900, delayUnit: 'hours' });
  assert.equal(badDelayHours.valid, false);
  assert.equal(badDelayHours.errors.delayValue, 'errDelayHoursRange');

  const badMargin = calculateRoi({ ...DEFAULT_INPUTS, useMargin: true, grossMarginRate: 0 });
  assert.equal(badMargin.valid, false);
  assert.equal(badMargin.errors.grossMarginRate, 'errMarginRange');

  assert.ok(Number.isNaN(parseNumericField('abc')));
  assert.equal(parseNumericField('12,5'), 12.5);
  assert.equal(convertDelayUnit('4', 'hours', 'minutes'), '240');
  assert.equal(convertDelayUnit('30', 'minutes', 'hours'), '0.5');
});

test('language URL helpers and formatters handle EN and ES cleanly', () => {
  assert.equal(resolveInitialLang('?lang=es'), 'es');
  assert.equal(resolveInitialLang('?lang=ES'), 'es');
  assert.equal(resolveInitialLang('?lang=en'), 'en');
  assert.equal(resolveInitialLang('?foo=bar'), 'en');
  assert.equal(resolveInitialLang(''), 'en');

  assert.equal(
    buildLangUrl('https://example.com/setting-calc/', 'es'),
    'https://example.com/setting-calc/?lang=es'
  );
  assert.equal(
    buildLangUrl('https://example.com/setting-calc/?lang=es', 'en'),
    'https://example.com/setting-calc/'
  );

  assert.match(formatEur(1331, 'en'), /1,331/);
  assert.match(formatSignedEur(182, 'en'), /^\+/);
  assert.match(formatSignedEur(-159, 'en'), /^-/);
  assert.match(formatEur(1331, 'es'), /1331|1\.331/);
  assert.match(formatSignedEur(-159, 'es'), /^-/);
});

test('bilingual scope brief contains inputs, assumptions, calculations, boundaries, consent, separate USD pricing, and both links', () => {
  const result = calculateRoi(DEFAULT_INPUTS);
  for (const lang of ['en', 'es']) {
    const { filename, content } = buildScopeBrief(result, lang, '2026-12-31T12:00:00Z');
    assert.equal(filename, `lead-roi-scope-brief-${lang}.txt`);
    assert.ok(content.includes('2026-12-31'));
    assert.ok(content.includes(SERVICE_LINKS.fiverr));
    assert.ok(content.includes(SERVICE_LINKS.contra));
    assert.ok(content.includes('$150 / $350 / $500 USD'));
    assert.ok(content.includes('250'));
    assert.ok(content.includes('500'));
    assert.ok(content.includes('Daniel'));
    assert.ok(content.includes('[ ]'));
    assert.equal(content.includes('\u2014'), false, `Found em dash in ${lang} brief`);
    assert.equal(content.includes('--'), false, `Found double hyphen in ${lang} brief`);
  }

  assert.throws(() => buildScopeBrief({ valid: false, model: null }, 'en'));
});

test('all human copy in i18n, index.html, and README.md contains zero em dashes or double hyphens', () => {
  for (const lang of ['en', 'es']) {
    for (const [key, value] of Object.entries(STRINGS[lang])) {
      assert.equal(value.includes('\u2014'), false, `Em dash found in STRINGS.${lang}.${key}`);
      assert.equal(value.includes('--'), false, `Double hyphen found in STRINGS.${lang}.${key}`);
    }
  }

  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.equal(indexHtml.includes('\u2014'), false, 'Em dash found in index.html');
  assert.equal(indexHtml.includes('<!--'), false, 'HTML comment with -- found in index.html');
  const htmlWithoutAttrs = indexHtml.replace(/<[^>]+>/g, ' ');
  assert.equal(htmlWithoutAttrs.includes('--'), false, 'Double hyphen found in index.html text');

  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.equal(readme.includes('\u2014'), false, 'Em dash found in README.md');
  const readmeWithoutCode = readme.replace(/```[\s\S]*?```/g, '').replace(/`[^`]+`/g, '');
  assert.equal(readmeWithoutCode.includes('--'), false, 'Double hyphen found in README.md prose');
});
