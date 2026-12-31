export const PLAN_FEES = Object.freeze({
  pilotEur: 250,
  pilotDays: 14,
  monthDays: 30,
  monthlyEur: 500,
});

export const LIMITS = Object.freeze({
  monthlyLeads: { min: 0, max: 100000, integer: true },
  clientValue: { min: 300, max: 3000, integer: false },
  delayMinutes: { min: 0, max: 43200, integer: false },
  dormantLeads: { min: 0, max: 500000, integer: true },
  baselineBookingRate: { min: 0, max: 100, integer: false },
  delaySensitivity: { min: 0, max: 100, integer: false },
  appointmentUpliftPp: { min: 0, max: 40, integer: false },
  dormantRecoveryRate: { min: 0, max: 30, integer: false },
  bookingToClientRate: { min: 0, max: 100, integer: false },
  pilotDormantShare: { min: 0, max: 100, integer: false },
  grossMarginRate: { min: 1, max: 100, integer: false },
});

export const TARGET_RESPONSE_MINUTES = 5;
export const DELAY_DECAY_SCALE_MINUTES = 180;

export const DEFAULT_INPUTS = Object.freeze({
  monthlyLeads: 80,
  clientValue: 900,
  delayValue: 4,
  delayUnit: 'hours',
  dormantLeads: 300,
  baselineBookingRate: 12,
  delaySensitivity: 65,
  appointmentUpliftPp: 8,
  dormantRecoveryRate: 3,
  bookingToClientRate: 25,
  pilotDormantShare: 50,
  useMargin: false,
  grossMarginRate: 60,
});

export const SERVICE_LINKS = Object.freeze({
  fiverr:
    'https://www.fiverr.com/wandersport/provide-bilingual-english-and-spanish-inbound-appointment-setting',
  contra: 'https://contra.com/daniel_vazquez_oqpny466/work',
});

export function parseNumericField(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : NaN;
  }
  if (typeof raw !== 'string') {
    return NaN;
  }
  const normalized = raw.trim().replace(',', '.');
  if (normalized === '') {
    return NaN;
  }
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) {
    return NaN;
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : NaN;
}

export function toDelayMinutes(delayValue, delayUnit) {
  if (!Number.isFinite(delayValue)) {
    return NaN;
  }
  return delayUnit === 'hours' ? delayValue * 60 : delayValue;
}

export function convertDelayUnit(rawValue, fromUnit, toUnit) {
  if (fromUnit === toUnit) {
    return rawValue;
  }
  const numeric = parseNumericField(rawValue);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return rawValue;
  }
  const converted = toUnit === 'hours' ? numeric / 60 : numeric * 60;
  const rounded = toUnit === 'hours' ? Math.round(converted * 100) / 100 : Math.round(converted);
  return String(rounded);
}

export function validateInputs(rawInputs) {
  const errors = {};
  const delayUnit = rawInputs?.delayUnit === 'minutes' ? 'minutes' : 'hours';
  const useMargin = Boolean(rawInputs?.useMargin);

  const checkField = (key, value, rule, errorCodes) => {
    const num = parseNumericField(value);
    if (!Number.isFinite(num)) {
      errors[key] = errorCodes.required;
      return NaN;
    }
    if (rule.integer && !Number.isInteger(num)) {
      errors[key] = errorCodes.integer;
      return num;
    }
    if (num < rule.min || num > rule.max) {
      errors[key] = errorCodes.range;
      return num;
    }
    return num;
  };

  const monthlyLeads = checkField('monthlyLeads', rawInputs?.monthlyLeads, LIMITS.monthlyLeads, {
    required: 'errRequiredNumber',
    integer: 'errWholeNumber',
    range: 'errMonthlyLeadsRange',
  });

  const clientValue = checkField('clientValue', rawInputs?.clientValue, LIMITS.clientValue, {
    required: 'errRequiredNumber',
    integer: 'errWholeNumber',
    range: 'errClientValueRange',
  });

  const delayRaw = parseNumericField(rawInputs?.delayValue);
  let delayMinutes = NaN;
  if (!Number.isFinite(delayRaw)) {
    errors.delayValue = 'errRequiredNumber';
  } else {
    delayMinutes = toDelayMinutes(delayRaw, delayUnit);
    if (delayMinutes < LIMITS.delayMinutes.min || delayMinutes > LIMITS.delayMinutes.max) {
      errors.delayValue = delayUnit === 'hours' ? 'errDelayHoursRange' : 'errDelayMinutesRange';
    }
  }

  const dormantLeads = checkField('dormantLeads', rawInputs?.dormantLeads, LIMITS.dormantLeads, {
    required: 'errRequiredNumber',
    integer: 'errWholeNumber',
    range: 'errDormantLeadsRange',
  });

  const baselineBookingRate = checkField(
    'baselineBookingRate',
    rawInputs?.baselineBookingRate,
    LIMITS.baselineBookingRate,
    {
      required: 'errRequiredNumber',
      integer: 'errWholeNumber',
      range: 'errPercentRange',
    }
  );

  const delaySensitivity = checkField(
    'delaySensitivity',
    rawInputs?.delaySensitivity,
    LIMITS.delaySensitivity,
    {
      required: 'errRequiredNumber',
      integer: 'errWholeNumber',
      range: 'errPercentRange',
    }
  );

  const appointmentUpliftPp = checkField(
    'appointmentUpliftPp',
    rawInputs?.appointmentUpliftPp,
    LIMITS.appointmentUpliftPp,
    {
      required: 'errRequiredNumber',
      integer: 'errWholeNumber',
      range: 'errUpliftRange',
    }
  );

  const dormantRecoveryRate = checkField(
    'dormantRecoveryRate',
    rawInputs?.dormantRecoveryRate,
    LIMITS.dormantRecoveryRate,
    {
      required: 'errRequiredNumber',
      integer: 'errWholeNumber',
      range: 'errDormantRateRange',
    }
  );

  const bookingToClientRate = checkField(
    'bookingToClientRate',
    rawInputs?.bookingToClientRate,
    LIMITS.bookingToClientRate,
    {
      required: 'errRequiredNumber',
      integer: 'errWholeNumber',
      range: 'errPercentRange',
    }
  );

  const pilotDormantShare = checkField(
    'pilotDormantShare',
    rawInputs?.pilotDormantShare,
    LIMITS.pilotDormantShare,
    {
      required: 'errRequiredNumber',
      integer: 'errWholeNumber',
      range: 'errPercentRange',
    }
  );

  let grossMarginRate = DEFAULT_INPUTS.grossMarginRate;
  if (useMargin) {
    grossMarginRate = checkField(
      'grossMarginRate',
      rawInputs?.grossMarginRate,
      LIMITS.grossMarginRate,
      {
        required: 'errRequiredNumber',
        integer: 'errWholeNumber',
        range: 'errMarginRange',
      }
    );
  } else {
    const parsedMargin = parseNumericField(rawInputs?.grossMarginRate);
    grossMarginRate = Number.isFinite(parsedMargin) ? parsedMargin : DEFAULT_INPUTS.grossMarginRate;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    values: {
      monthlyLeads,
      clientValue,
      delayValue: delayRaw,
      delayUnit,
      delayMinutes,
      dormantLeads,
      baselineBookingRate,
      delaySensitivity,
      appointmentUpliftPp,
      dormantRecoveryRate,
      bookingToClientRate,
      pilotDormantShare,
      useMargin,
      grossMarginRate,
    },
  };
}

export function computeDelayExposure(delayMinutes) {
  if (!Number.isFinite(delayMinutes) || delayMinutes <= TARGET_RESPONSE_MINUTES) {
    return 0;
  }
  const excess = delayMinutes - TARGET_RESPONSE_MINUTES;
  return 1 - Math.exp(-excess / DELAY_DECAY_SCALE_MINUTES);
}

export function classifyStatus({
  fee,
  netValue,
  totalLeadsWorked,
  totalAppointments,
  unitValue,
}) {
  if (totalLeadsWorked === 0) {
    return 'zero';
  }
  if (unitValue > 0 && Math.abs(netValue) < 1) {
    return 'breakeven';
  }
  if (totalAppointments === 0 && fee > 0) {
    return 'noImpact';
  }
  if (netValue >= 1) {
    return 'positive';
  }
  return 'negative';
}

function buildScenario({
  id,
  days,
  fee,
  freshLeads,
  dormantLeadsWorked,
  remainingDormantAfter,
  effectiveFreshUplift,
  dormantRecoveryRateDec,
  bookingToClientDec,
  unitValue,
  grossRevenueUnitValue,
}) {
  const freshAppointments = freshLeads * effectiveFreshUplift;
  const dormantAppointments = dormantLeadsWorked * dormantRecoveryRateDec;
  const totalAppointments = freshAppointments + dormantAppointments;

  const freshClients = freshAppointments * bookingToClientDec;
  const dormantClients = dormantAppointments * bookingToClientDec;
  const totalClients = freshClients + dormantClients;

  const freshGrossRevenue = freshClients * grossRevenueUnitValue;
  const dormantGrossRevenue = dormantClients * grossRevenueUnitValue;
  const totalGrossRevenue = freshGrossRevenue + dormantGrossRevenue;

  const freshValue = freshClients * unitValue;
  const dormantValue = dormantClients * unitValue;
  const totalValue = freshValue + dormantValue;

  const netValue = totalValue - fee;
  const roiPercent = fee > 0 ? (netValue / fee) * 100 : null;
  const returnMultiple = fee > 0 ? totalValue / fee : null;

  const breakEvenClients = unitValue > 0 ? fee / unitValue : null;
  const breakEvenWholeClients =
    breakEvenClients !== null ? Math.ceil(breakEvenClients) : null;
  const breakEvenAppointments =
    breakEvenClients !== null && bookingToClientDec > 0
      ? breakEvenClients / bookingToClientDec
      : null;

  const status = classifyStatus({
    fee,
    netValue,
    totalLeadsWorked: freshLeads + dormantLeadsWorked,
    totalAppointments,
    unitValue,
  });

  return {
    id,
    days,
    fee,
    freshLeads,
    dormantLeadsWorked,
    remainingDormantAfter,
    freshAppointments,
    dormantAppointments,
    totalAppointments,
    freshClients,
    dormantClients,
    totalClients,
    freshGrossRevenue,
    dormantGrossRevenue,
    totalGrossRevenue,
    freshValue,
    dormantValue,
    totalValue,
    netValue,
    roiPercent,
    returnMultiple,
    breakEvenClients,
    breakEvenWholeClients,
    breakEvenAppointments,
    status,
  };
}

export function calculateRoi(rawInputs) {
  const validation = validateInputs(rawInputs);
  if (!validation.valid) {
    return {
      valid: false,
      errors: validation.errors,
      inputs: validation.values,
      model: null,
    };
  }

  const v = validation.values;
  const baselineDec = v.baselineBookingRate / 100;
  const sensitivityDec = v.delaySensitivity / 100;
  const maxUpliftDec = v.appointmentUpliftPp / 100;
  const dormantRecoveryDec = v.dormantRecoveryRate / 100;
  const bookingToClientDec = v.bookingToClientRate / 100;
  const pilotDormantShareDec = v.pilotDormantShare / 100;
  const marginDec = v.useMargin ? v.grossMarginRate / 100 : 1;

  const delayExposure = computeDelayExposure(v.delayMinutes);
  const rawFreshUplift = maxUpliftDec * sensitivityDec * delayExposure;
  const maxHeadroom = Math.max(0, 1 - baselineDec);
  const effectiveFreshUplift = Math.min(rawFreshUplift, maxHeadroom);
  const upliftWasCapped = rawFreshUplift > maxHeadroom + 1e-12;
  const projectedFreshBookingRate = baselineDec + effectiveFreshUplift;

  const unitValue = v.clientValue * marginDec;
  const prorationRatio = PLAN_FEES.pilotDays / PLAN_FEES.monthDays;
  const pilotFreshLeads = v.monthlyLeads * prorationRatio;

  // Integer non-overlapping dormant split: worked once, never double counted or repeated.
  const pilotDormantLeads = Math.round(v.dormantLeads * pilotDormantShareDec);
  const remainingDormantAfterPilot = Math.max(0, v.dormantLeads - pilotDormantLeads);

  const pilot = buildScenario({
    id: 'pilot',
    days: PLAN_FEES.pilotDays,
    fee: PLAN_FEES.pilotEur,
    freshLeads: pilotFreshLeads,
    dormantLeadsWorked: pilotDormantLeads,
    remainingDormantAfter: remainingDormantAfterPilot,
    effectiveFreshUplift,
    dormantRecoveryRateDec: dormantRecoveryDec,
    bookingToClientDec,
    unitValue,
    grossRevenueUnitValue: v.clientValue,
  });

  // Standalone Month 1 starting directly on the monthly plan (full dormant pool worked once).
  const monthOne = buildScenario({
    id: 'monthOne',
    days: PLAN_FEES.monthDays,
    fee: PLAN_FEES.monthlyEur,
    freshLeads: v.monthlyLeads,
    dormantLeadsWorked: v.dormantLeads,
    remainingDormantAfter: 0,
    effectiveFreshUplift,
    dormantRecoveryRateDec: dormantRecoveryDec,
    bookingToClientDec,
    unitValue,
    grossRevenueUnitValue: v.clientValue,
  });

  // Post-pilot Month 1 only works the untouched remainder of the dormant pool (zero double counting).
  const postPilotMonthOne = buildScenario({
    id: 'postPilotMonthOne',
    days: PLAN_FEES.monthDays,
    fee: PLAN_FEES.monthlyEur,
    freshLeads: v.monthlyLeads,
    dormantLeadsWorked: remainingDormantAfterPilot,
    remainingDormantAfter: 0,
    effectiveFreshUplift,
    dormantRecoveryRateDec: dormantRecoveryDec,
    bookingToClientDec,
    unitValue,
    grossRevenueUnitValue: v.clientValue,
  });

  // Ongoing monthly plan (Months 2+): fresh inbound only. Dormant pool is never repeated monthly.
  const ongoingMonth = buildScenario({
    id: 'ongoingMonth',
    days: PLAN_FEES.monthDays,
    fee: PLAN_FEES.monthlyEur,
    freshLeads: v.monthlyLeads,
    dormantLeadsWorked: 0,
    remainingDormantAfter: 0,
    effectiveFreshUplift,
    dormantRecoveryRateDec: dormantRecoveryDec,
    bookingToClientDec,
    unitValue,
    grossRevenueUnitValue: v.clientValue,
  });

  const breakEvenMonthlyFreshLeads =
    effectiveFreshUplift > 0 && bookingToClientDec > 0 && unitValue > 0
      ? Math.ceil(
          PLAN_FEES.monthlyEur / (effectiveFreshUplift * bookingToClientDec * unitValue)
        )
      : null;

  const zeroAllLeads = v.monthlyLeads === 0 && v.dormantLeads === 0;
  const speedAlreadyFast = v.delayMinutes <= TARGET_RESPONSE_MINUTES;
  const noFreshSpeedUplift = effectiveFreshUplift === 0;

  return {
    valid: true,
    errors: {},
    inputs: v,
    model: {
      basis: v.useMargin ? 'margin' : 'revenue',
      marginDec,
      unitValue,
      prorationRatio,
      targetResponseMinutes: TARGET_RESPONSE_MINUTES,
      delayExposure,
      rawFreshUplift,
      effectiveFreshUplift,
      upliftWasCapped,
      projectedFreshBookingRate,
      pilotDormantLeads,
      remainingDormantAfterPilot,
      breakEvenMonthlyFreshLeads,
      flags: {
        zeroAllLeads,
        freshOnly: v.monthlyLeads > 0 && v.dormantLeads === 0,
        dormantOnly: v.monthlyLeads === 0 && v.dormantLeads > 0,
        speedAlreadyFast,
        noFreshSpeedUplift,
        zeroCloseRate: bookingToClientDec === 0,
      },
      scenarios: {
        pilot,
        monthOne,
        postPilotMonthOne,
        ongoingMonth,
      },
    },
  };
}
