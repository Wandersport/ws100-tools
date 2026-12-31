export const SUPPORTED_LANGS = Object.freeze(['en', 'es']);

export function resolveInitialLang(search = '') {
  try {
    const params = new URLSearchParams(search);
    const param = (params.get('lang') || '').trim().toLowerCase();
    return param === 'es' ? 'es' : 'en';
  } catch {
    return 'en';
  }
}

export function buildLangUrl(href, lang) {
  const safeLang = lang === 'es' ? 'es' : 'en';
  const url = new URL(href);
  if (safeLang === 'es') {
    url.searchParams.set('lang', 'es');
  } else {
    url.searchParams.delete('lang');
  }
  return url.toString();
}

export function getLocaleTag(lang) {
  return lang === 'es' ? 'es-ES' : 'en-IE';
}

export function formatEur(amount, lang) {
  if (!Number.isFinite(amount)) {
    return '-';
  }
  const rounded = Math.round(amount);
  const absFormatted = new Intl.NumberFormat(getLocaleTag(lang), {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
    useGrouping: 'always',
  }).format(Math.abs(rounded));
  if (rounded < 0) {
    return `-${absFormatted}`;
  }
  return absFormatted;
}

export function formatSignedEur(amount, lang) {
  if (!Number.isFinite(amount)) {
    return '-';
  }
  const rounded = Math.round(amount);
  if (rounded === 0) {
    return formatEur(0, lang);
  }
  if (rounded > 0) {
    return `+${formatEur(rounded, lang)}`;
  }
  return formatEur(rounded, lang);
}

export function formatCount(value, lang, maxDecimals = 1) {
  if (!Number.isFinite(value)) {
    return '-';
  }
  return new Intl.NumberFormat(getLocaleTag(lang), {
    minimumFractionDigits: maxDecimals === 0 ? 0 : 0,
    maximumFractionDigits: maxDecimals,
  }).format(value);
}

export function formatPercent(value, lang, decimals = 0) {
  if (!Number.isFinite(value)) {
    return '-';
  }
  return (
    new Intl.NumberFormat(getLocaleTag(lang), {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(value) + '%'
  );
}

export function formatSignedPercent(value, lang) {
  if (!Number.isFinite(value)) {
    return '-';
  }
  const rounded = Math.round(value);
  if (rounded > 0) {
    return `+${formatPercent(rounded, lang, 0)}`;
  }
  return formatPercent(rounded || 0, lang, 0);
}

export function formatMultiple(value, lang) {
  if (!Number.isFinite(value)) {
    return '-';
  }
  const formatted = new Intl.NumberFormat(getLocaleTag(lang), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value);
  return `${formatted}x`;
}

export const STRINGS = Object.freeze({
  en: {
    pageTitle: 'B2C Lead Reactivation & Speed-to-Lead ROI Calculator | Daniel',
    metaDescription:
      'Client-side bilingual planning calculator comparing incremental appointments and estimated value against a €250 14-day pilot and €500 monthly plan. No personal data stored.',
    skipToMain: 'Skip to calculator',
    brandName: 'Daniel',
    brandRole: 'B2C Appointment Setting',
    langGroupLabel: 'Language selector',
    langEn: 'EN',
    langEs: 'ES',
    langSwitched: 'Language switched to English. Your inputs were kept.',
    eyebrow: 'Bilingual planning model · Client-side only',
    heroTitle: 'Estimate what faster replies and opt-in reactivation could recover.',
    heroLede:
      'Model incremental appointments and expected value from fresh inbound speed-to-lead plus a one-time dormant opt-in pool against a €250 14-day pilot and a €500 monthly plan.',
    heroPrivacyNote:
      'Illustrative planning model. Editable assumptions, zero guarantees, no personal data collected or sent.',
    inputsHeading: 'Your lead flow',
    inputsHint: 'Keep fresh monthly leads and dormant opt-in leads separate so no contact is counted twice.',
    resetBtn: 'Reset defaults',
    resetDone: 'Inputs and assumptions reset to default illustrative values.',
    labelMonthlyLeads: 'Monthly fresh inbound leads',
    helpMonthlyLeads: 'New inquiries per 30-day month (forms, WhatsApp, DMs, calls). Prorated to 14/30 for the pilot.',
    labelClientValue: 'Average paying client value (EUR)',
    helpClientValue: 'Supported model range: €300 to €3,000 per paying client.',
    labelClientValueRange: 'Adjust average paying client value slider',
    labelDelay: 'Current average response delay',
    helpDelay: 'Typical time before a first reply during working hours. Target fast response in this model is 5 minutes.',
    labelDelayUnit: 'Delay unit',
    unitMinutes: 'Minutes',
    unitHours: 'Hours',
    labelDormantLeads: 'Dormant unconverted opt-in leads',
    helpDormantLeads: 'Older CRM or WhatsApp opt-in contacts excluded from your monthly queue. Worked once, never repeated monthly.',
    assumptionsSummary: 'Editable assumptions',
    assumptionsSub: 'Illustrative planning inputs, not cited industry averages. Adjust every figure to reflect your offer.',
    labelBaselineBooking: 'Baseline fresh booking rate (%)',
    helpBaselineBooking: 'Share of fresh leads that already book at your current delay. Incremental uplift sits on top of this baseline.',
    labelDelaySensitivity: 'Response delay sensitivity (%)',
    helpDelaySensitivity: 'How strongly slow replies reduce bookings for your service (0% disables speed-to-lead uplift).',
    readoutDelayExposure: 'Current delay exposure factor',
    labelUplift: 'Max appointment uplift (percentage points)',
    helpUplift: 'Upper-bound fresh booking-rate gain when moving from very slow replies to 5 minutes at 100% sensitivity.',
    readoutEffectiveUplift: 'Effective fresh uplift',
    readoutProjectedRate: 'Projected fresh rate',
    readoutCappedNote: 'Capped at 100% total booking rate.',
    labelDormantRecovery: 'Dormant opt-in recovery rate (%)',
    helpDormantRecovery: 'Share of the one-time dormant opt-in pool expected to book an appointment.',
    labelCloseRate: 'Booking-to-client conversion (%)',
    helpCloseRate: 'Share of booked appointments that show up and become paying clients.',
    labelPilotDormantShare: 'Dormant pool worked in 14-day pilot (%)',
    helpPilotDormantShare: 'Initial batch contacted during the pilot. Remaining untouched contacts carry over only if you continue.',
    readoutPilotSplit: 'Pilot split',
    labelUseMargin: 'Evaluate ROI on gross margin instead of revenue',
    helpUseMargin: 'Off by default (gross revenue basis). Enable to deduct delivery costs before comparing against plan fees.',
    labelMarginRate: 'Gross margin (%)',
    helpMarginRate: 'Share of client value remaining after direct delivery costs.',
    formulaBoxTitle: 'How the math works',
    formulaLine1:
      'Delay exposure = 1 - exp(-max(0, delay min - 5) / 180). Effective fresh uplift = max uplift × sensitivity × exposure, capped so baseline + uplift stays at or below 100%.',
    formulaLine2:
      'Pilot fresh volume = monthly leads × (14 / 30). Dormant leads are split once and never counted again in ongoing months (Months 2+).',
    resultsHeading: 'Live scenario breakdown',
    basisRevenue: 'Basis: Gross revenue (100% of client value)',
    basisMargin: 'Basis: Gross margin',
    roundingNote: 'Rounded planning estimates (not forecasts or guarantees).',
    statusPositive: 'Above fee',
    statusBreakeven: 'Near break-even',
    statusNegative: 'Negative ROI',
    statusZero: 'Zero leads',
    statusNoImpact: 'Zero uplift',
    statusInvalid: 'Check inputs',
    bannerInvalidTitle: 'Update highlighted fields to calculate scenarios.',
    bannerInvalidBody: 'No estimates are shown while an input is outside the supported range or incomplete.',
    bannerZeroTitle: 'Zero inbound and dormant leads entered.',
    bannerZeroBody: 'No incremental appointments or value are modeled. Fixed plan fees produce negative net return (-€250 pilot, -€500 monthly).',
    bannerSpeedFastTitle: 'Current delay is already at or below 5 minutes.',
    bannerSpeedFastBody: 'No speed-to-lead uplift is added for fresh leads. Only the one-time dormant opt-in pool (if above 0) contributes.',
    bannerNoFreshUpliftTitle: 'Effective fresh speed-to-lead uplift is 0%.',
    bannerNoFreshUpliftBody: 'Check delay sensitivity, max appointment uplift, or baseline booking rate if you expected fresh-lead gains.',
    bannerZeroCloseTitle: 'Booking-to-client conversion is 0%.',
    bannerZeroCloseBody: 'Appointments can still be modeled, yet estimated paying clients and value remain €0.',
    bannerNegativeOngoingTitle: 'Ongoing fresh-only monthly plan is below break-even.',
    bannerNegativeOngoingBody: 'Once the one-time dormant pool is worked, current fresh-lead assumptions do not cover the €500 monthly fee.',
    bannerDormantOnlyTitle: 'Dormant-only scenario.',
    bannerDormantOnlyBody: 'Fresh inbound leads are 0, so Months 2+ show €0 incremental value because the dormant pool is never repeated monthly.',
    cardPilotTitle: '14-day pilot',
    cardPilotMeta: '€250 EUR fee · 14/30 prorated fresh + pilot batch',
    cardMonthOneTitle: 'Month 1 direct',
    cardMonthOneMeta: '€500 EUR fee · 30 days fresh + full dormant pool once',
    cardOngoingTitle: 'Ongoing month (2+)',
    cardOngoingMeta: '€500 EUR/mo · Fresh inbound only, no dormant repeat',
    metricEstValue: 'Est. incremental value',
    metricNetVsFee: 'Net vs fee',
    metricRoi: 'ROI / multiple',
    metricFreshAppts: 'Fresh appts',
    metricDormantAppts: 'Dormant appts',
    metricClients: 'Est. clients',
    metricBreakEven: 'Break-even',
    breakEvenUnreachable: 'Not reachable under current assumptions',
    breakEvenClientsUnit: 'paying clients',
    breakEvenClientSingle: 'paying client',
    breakEvenApptsUnit: 'appts',
    breakEvenZeroClose: '0% close',
    barAriaFresh: 'fresh',
    barAriaDormant: 'dormant',
    barAriaFee: 'fee',
    breakEvenFreshLeadsLabel: 'Estimated monthly fresh leads needed to break even on €500/mo (fresh only)',
    breakEvenFreshLeadsUnreachable: 'Cannot break even on fresh leads alone with 0% uplift, 0% close rate, or 0% margin.',
    barsHeading: 'Fresh vs dormant value mix',
    barsSub: 'Visual comparison against each plan fee (not guarantees).',
    barFreshLegend: 'Fresh speed-to-lead',
    barDormantLegend: 'Dormant opt-in (one-time)',
    barFeeLegend: 'Plan fee marker',
    ledgerHeading: 'Complete scenario ledger',
    ledgerCaption: 'Comparison of 14-day pilot, Month 1 direct, post-pilot Month 1, and ongoing monthly fresh-only scenarios',
    colMetric: 'Line item',
    colPilot: '14-day pilot (€250)',
    colMonthOne: 'Month 1 direct (€500)',
    colPostPilot: 'Month 1 after pilot (€500)',
    colOngoing: 'Ongoing mo. (€500)',
    rowFreshLeads: 'Fresh inbound leads',
    rowDormantWorked: 'Dormant leads worked',
    rowRemainingDormant: 'Dormant leads untouched',
    rowFreshAppts: 'Incremental fresh appts',
    rowDormantAppts: 'Recovered dormant appts',
    rowTotalAppts: 'Total incremental appts',
    rowClients: 'Est. paying clients',
    rowGrossRev: 'Est. gross revenue',
    rowEvaluatedVal: 'Evaluated value',
    rowFee: 'Plan fee (EUR)',
    rowNet: 'Net return',
    rowRoi: 'ROI (%)',
    continuityTitle: 'No double counting after the pilot',
    continuityBodyPrefix: 'If you run the €250 pilot first with',
    continuityBodyMid: 'dormant leads, only the remaining',
    continuityBodyMid2: 'untouched dormant leads carry into Month 1 (€500). Month 1 after pilot estimates',
    continuityBodySuffix: 'in value, then Months 2+ return strictly to fresh inbound leads only.',
    ctaHeading: 'Take these numbers into a plain-text scope brief',
    ctaBody:
      'Download a bilingual plain-text summary containing your selected inputs, editable assumptions, calculations, scope boundaries, consent checklist, and booking links. No personal data is added.',
    downloadBtn: 'Download scope brief (.txt)',
    downloadDisabledNote: 'Fix invalid inputs above to enable scope brief download.',
    downloadSuccess: 'Scope brief generated locally and downloaded.',
    previewSummary: 'Preview brief text before downloading',
    pricingCardTitle: 'Separate platform pricing & links',
    pricingEurNote: 'Calculator scenarios above are direct EUR planning benchmarks (€250 14-day pilot / €500 monthly plan).',
    fiverrTitle: 'Fiverr Gig 5 (separate USD pricing)',
    fiverrPricing: '$150 / $350 / $500 USD',
    fiverrDesc:
      'Order bilingual English and Spanish inbound appointment setting directly on Fiverr. USD packages are separate from the EUR scenarios above (no currency conversion applied).',
    fiverrLinkLabel: 'View appointment setting on Fiverr (new tab)',
    contraTitle: 'Contra portfolio & inquiries',
    contraDesc: 'Review selected work and discuss a scoped bilingual appointment-setting engagement.',
    contraLinkLabel: 'Visit Contra profile (new tab)',
    footerMethodTitle: 'Methodology & proration',
    footerMethodBody:
      'Fresh monthly leads are prorated linearly (14/30) for the 14-day pilot. Baseline booking rate ensures only incremental gains are counted. Dormant opt-in leads are modeled strictly once and never repeated across ongoing months. All default figures are illustrative placeholders, not factual benchmarks.',
    footerConsentTitle: 'Consent & privacy',
    footerConsentBody:
      'Use only opted-in CRM or WhatsApp contacts who may legally be contacted in your jurisdiction, honoring opt-outs immediately. This calculator runs 100% locally in your browser with zero external requests, cookies, analytics, or personal data collection.',
    footerDisclaimerTitle: 'Boundaries & no guarantees',
    footerDisclaimerBody:
      'All outputs are non-guaranteed planning estimates prepared for initial scoping with Daniel. Actual bookings and revenue depend on lead quality, offer fit, show-up rates, seasonality, and channel compliance. EUR plan scenarios and Fiverr USD packages ($150/$350/$500) are priced separately.',
    errRequiredNumber: 'Enter a valid number.',
    errWholeNumber: 'Enter a whole number.',
    errMonthlyLeadsRange: 'Enter between 0 and 100,000 monthly leads.',
    errClientValueRange: 'Enter a client value between €300 and €3,000.',
    errDelayMinutesRange: 'Enter between 0 and 43,200 minutes.',
    errDelayHoursRange: 'Enter between 0 and 720 hours.',
    errDormantLeadsRange: 'Enter between 0 and 500,000 dormant leads.',
    errPercentRange: 'Enter between 0% and 100%.',
    errUpliftRange: 'Enter between 0 and 40 percentage points.',
    errDormantRateRange: 'Enter between 0% and 30%.',
    errMarginRange: 'Enter a gross margin between 1% and 100%.',
    noDataValue: 'No estimate',
    leadsUnit: 'leads',
  },
  es: {
    pageTitle: 'Calculadora de ROI de Reactivación y Velocidad de Respuesta B2C | Daniel',
    metaDescription:
      'Calculadora bilingüe en el navegador que estima citas incrementales y valor frente a un piloto de €250 (14 días) y un plan mensual de €500. Sin datos personales.',
    skipToMain: 'Saltar a la calculadora',
    brandName: 'Daniel',
    brandRole: 'Concertación de citas B2C',
    langGroupLabel: 'Selector de idioma',
    langEn: 'EN',
    langEs: 'ES',
    langSwitched: 'Idioma cambiado a español. Se conservaron tus valores.',
    eyebrow: 'Planificación bilingüe · Local',
    heroTitle: 'Estima qué podrían recuperar respuestas rápidas y la reactivación opt-in.',
    heroLede:
      'Modela citas incrementales y valor estimado con leads entrantes recientes más una bolsa única de leads dormidos opt-in frente a un piloto de €250 (14 días) y un plan mensual de €500.',
    heroPrivacyNote:
      'Modelo ilustrativo de planificación. Supuestos editables, sin garantías ni recopilación o envío de datos personales.',
    inputsHeading: 'Tu flujo de leads',
    inputsHint: 'Mantén separados los leads mensuales recientes y los dormidos opt-in para no contar ningún contacto dos veces.',
    resetBtn: 'Restablecer valores',
    resetDone: 'Entradas y supuestos restablecidos a los valores ilustrativos iniciales.',
    labelMonthlyLeads: 'Leads entrantes mensuales recientes',
    helpMonthlyLeads: 'Consultas nuevas por mes de 30 días (formularios, WhatsApp, DMs, llamadas). Prorrateado a 14/30 en el piloto.',
    labelClientValue: 'Valor medio por cliente de pago (EUR)',
    helpClientValue: 'Rango admitido por el modelo: €300 a €3.000 por cliente de pago.',
    labelClientValueRange: 'Ajustar control deslizante de valor medio por cliente',
    labelDelay: 'Retraso medio actual de respuesta',
    helpDelay: 'Tiempo habitual hasta la primera respuesta en horario laboral. El objetivo rápido del modelo es 5 minutos.',
    labelDelayUnit: 'Unidad de retraso',
    unitMinutes: 'Minutos',
    unitHours: 'Horas',
    labelDormantLeads: 'Leads dormidos opt-in sin convertir',
    helpDormantLeads: 'Contactos antiguos opt-in de CRM o WhatsApp fuera de tu cola mensual. Se trabajan una sola vez, sin repetirse cada mes.',
    assumptionsSummary: 'Supuestos editables',
    assumptionsSub: 'Supuestos ilustrativos de planificación, no estadísticas sectoriales citadas. Ajusta cada dato según tu oferta.',
    labelBaselineBooking: 'Tasa base de reserva reciente (%)',
    helpBaselineBooking: 'Parte de leads recientes que ya reservan con tu retraso actual. La mejora incremental se suma sobre esta base.',
    labelDelaySensitivity: 'Sensibilidad al retraso de respuesta (%)',
    helpDelaySensitivity: 'Peso de la lentitud de respuesta en la pérdida de citas en tu servicio (0% desactiva la mejora por velocidad).',
    readoutDelayExposure: 'Factor actual de exposición al retraso',
    labelUplift: 'Mejora máxima de citas (puntos porcentuales)',
    helpUplift: 'Tope máximo de aumento en tasa de reserva reciente al pasar de respuesta muy lenta a 5 minutos con sensibilidad del 100%.',
    readoutEffectiveUplift: 'Mejora efectiva reciente',
    readoutProjectedRate: 'Tasa reciente proyectada',
    readoutCappedNote: 'Limitada al 100% de tasa total de reserva.',
    labelDormantRecovery: 'Tasa de recuperación dormidos opt-in (%)',
    helpDormantRecovery: 'Parte de la bolsa única de leads dormidos opt-in que podría reservar una cita.',
    labelCloseRate: 'Conversión de cita a cliente (%)',
    helpCloseRate: 'Parte de citas reservadas que asisten y pasan a ser clientes de pago.',
    labelPilotDormantShare: 'Porcentaje de dormidos en piloto de 14 días (%)',
    helpPilotDormantShare: 'Lote inicial contactado durante el piloto. El resto sin tocar pasa al primer mes solo si continúas.',
    readoutPilotSplit: 'Reparto del piloto',
    labelUseMargin: 'Evaluar el ROI sobre margen bruto en vez de ingresos',
    helpUseMargin: 'Desactivado por defecto (base ingresos brutos). Actívalo para descontar costes de entrega antes de comparar con la tarifa.',
    labelMarginRate: 'Margen bruto (%)',
    helpMarginRate: 'Porcentaje del valor del cliente que queda tras descontar costes directos de entrega.',
    formulaBoxTitle: 'Cómo funciona el cálculo',
    formulaLine1:
      'Exposición al retraso = 1 - exp(-max(0, retraso min - 5) / 180). Mejora efectiva reciente = mejora máx × sensibilidad × exposición, con tope de base + mejora <= 100%.',
    formulaLine2:
      'Volumen reciente del piloto = leads mensuales × (14 / 30). Los leads dormidos se reparten una sola vez y nunca se repiten en meses continuos (mes 2+).',
    resultsHeading: 'Desglose de escenarios en vivo',
    basisRevenue: 'Base: Ingresos brutos (100% del valor del cliente)',
    basisMargin: 'Base: Margen bruto',
    roundingNote: 'Estimaciones redondeadas de planificación (no son previsiones ni garantías).',
    statusPositive: 'Por encima de tarifa',
    statusBreakeven: 'Cerca de punto de equilibrio',
    statusNegative: 'ROI negativo',
    statusZero: 'Cero leads',
    statusNoImpact: 'Sin mejora',
    statusInvalid: 'Revisa los datos',
    bannerInvalidTitle: 'Corrige los campos marcados para calcular escenarios.',
    bannerInvalidBody: 'No se muestran estimaciones mientras exista un valor incompleto o fuera del rango admitido.',
    bannerZeroTitle: 'Has indicado cero leads entrantes y cero dormidos.',
    bannerZeroBody: 'No se modelan citas ni valor incremental. Las tarifas fijas generan un resultado neto negativo (-€250 piloto, -€500 mensual).',
    bannerSpeedFastTitle: 'El retraso actual ya es de 5 minutos o menos.',
    bannerSpeedFastBody: 'No se añade mejora por velocidad en leads recientes. Solo aporta la bolsa única de leads dormidos opt-in (si es mayor que 0).',
    bannerNoFreshUpliftTitle: 'La mejora efectiva por velocidad en leads recientes es 0%.',
    bannerNoFreshUpliftBody: 'Revisa sensibilidad al retraso, mejora máxima o tasa base si esperabas efecto en leads recientes.',
    bannerZeroCloseTitle: 'La conversión de cita a cliente es 0%.',
    bannerZeroCloseBody: 'Las citas siguen calculándose, pero los clientes de pago y el valor estimado permanecen en €0.',
    bannerNegativeOngoingTitle: 'El plan mensual continuo (solo recientes) no cubre la tarifa.',
    bannerNegativeOngoingBody: 'Una vez trabajada la bolsa única de dormidos, los supuestos de leads recientes no alcanzan los €500 mensuales.',
    bannerDormantOnlyTitle: 'Escenario solo con leads dormidos.',
    bannerDormantOnlyBody: 'Los leads recientes son 0, por lo que desde el mes 2 el valor incremental es €0 al no repetir nunca los dormidos.',
    cardPilotTitle: 'Piloto de 14 días',
    cardPilotMeta: 'Tarifa €250 EUR · Recientes 14/30 + lote piloto',
    cardMonthOneTitle: 'Mes 1 directo',
    cardMonthOneMeta: 'Tarifa €500 EUR · 30 días recientes + bolsa dormida una vez',
    cardOngoingTitle: 'Mes continuo (2+)',
    cardOngoingMeta: '€500 EUR/mes · Solo leads recientes, sin repetir dormidos',
    metricEstValue: 'Valor incremental est.',
    metricNetVsFee: 'Neto frente a tarifa',
    metricRoi: 'ROI / múltiplo',
    metricFreshAppts: 'Citas recientes',
    metricDormantAppts: 'Citas dormidos',
    metricClients: 'Clientes est.',
    metricBreakEven: 'Punto de equilibrio',
    breakEvenUnreachable: 'No alcanzable con los supuestos actuales',
    breakEvenClientsUnit: 'clientes de pago',
    breakEvenClientSingle: 'cliente de pago',
    breakEvenApptsUnit: 'citas',
    breakEvenZeroClose: '0% cierre',
    barAriaFresh: 'recientes',
    barAriaDormant: 'dormidos',
    barAriaFee: 'tarifa',
    breakEvenFreshLeadsLabel: 'Leads recientes mensuales estimados para cubrir €500/mes (solo recientes)',
    breakEvenFreshLeadsUnreachable: 'No es posible equilibrar solo con recientes con mejora 0%, cierre 0% o margen 0%.',
    barsHeading: 'Mezcla de valor reciente frente a dormido',
    barsSub: 'Comparación visual frente a cada tarifa (sin garantías).',
    barFreshLegend: 'Velocidad en recientes',
    barDormantLegend: 'Reactivación opt-in (única vez)',
    barFeeLegend: 'Marca de tarifa',
    ledgerHeading: 'Tabla completa de escenarios',
    ledgerCaption: 'Comparativa entre piloto de 14 días, mes 1 directo, mes 1 tras piloto y mes continuo solo con leads recientes',
    colMetric: 'Concepto',
    colPilot: 'Piloto 14 días (€250)',
    colMonthOne: 'Mes 1 directo (€500)',
    colPostPilot: 'Mes 1 tras piloto (€500)',
    colOngoing: 'Mes continuo (€500)',
    rowFreshLeads: 'Leads entrantes recientes',
    rowDormantWorked: 'Leads dormidos trabajados',
    rowRemainingDormant: 'Leads dormidos sin tocar',
    rowFreshAppts: 'Citas incrementales recientes',
    rowDormantAppts: 'Citas recuperadas dormidos',
    rowTotalAppts: 'Total de citas incrementales',
    rowClients: 'Clientes de pago est.',
    rowGrossRev: 'Ingresos brutos est.',
    rowEvaluatedVal: 'Valor evaluado',
    rowFee: 'Tarifa del plan (EUR)',
    rowNet: 'Retorno neto',
    rowRoi: 'ROI (%)',
    continuityTitle: 'Sin doble conteo tras el piloto',
    continuityBodyPrefix: 'Si ejecutas primero el piloto de €250 con',
    continuityBodyMid: 'leads dormidos, solo los',
    continuityBodyMid2: 'leads dormidos restantes pasan al mes 1 (€500). Ese mes 1 tras piloto estima',
    continuityBodySuffix: 'en valor y desde el mes 2 solo cuenta leads entrantes recientes.',
    ctaHeading: 'Convierte estos datos en un resumen de alcance en texto plano',
    ctaBody:
      'Descarga un resumen bilingüe en texto plano con tus entradas, supuestos editables, cálculos, límites de alcance, lista de consentimiento y enlaces. No se añaden datos personales.',
    downloadBtn: 'Descargar resumen (.txt)',
    downloadDisabledNote: 'Corrige las entradas no válidas arriba para habilitar la descarga.',
    downloadSuccess: 'Resumen de alcance generado localmente y descargado.',
    previewSummary: 'Previsualizar el texto antes de descargar',
    pricingCardTitle: 'Precios separados por plataforma y enlaces',
    pricingEurNote: 'Los escenarios de la calculadora usan importes directos en EUR (€250 piloto de 14 días / €500 plan mensual).',
    fiverrTitle: 'Fiverr Gig 5 (precios separados en USD)',
    fiverrPricing: '$150 / $350 / $500 USD',
    fiverrDesc:
      'Contrata concertación bilingüe de citas entrantes en inglés y español directamente en Fiverr. Estos paquetes en USD están separados de los escenarios en EUR (sin conversión de divisa).',
    fiverrLinkLabel: 'Ver el servicio de citas en Fiverr (nueva pestaña)',
    contraTitle: 'Portafolio y consultas en Contra',
    contraDesc: 'Revisa trabajos seleccionados y comenta un alcance bilingüe de concertación de citas.',
    contraLinkLabel: 'Visitar perfil en Contra (nueva pestaña)',
    footerMethodTitle: 'Metodología y prorrateo',
    footerMethodBody:
      'Los leads mensuales recientes se prorratean linealmente (14/30) en el piloto de 14 días. La tasa base asegura que solo se cuenten mejoras incrementales. Los leads dormidos opt-in se modelan una sola vez y no se repiten en meses continuos. Todos los valores iniciales son ilustrativos, no estadísticas reales.',
    footerConsentTitle: 'Consentimiento y privacidad',
    footerConsentBody:
      'Contacta únicamente a leads opt-in de CRM o WhatsApp que puedan ser contactados legalmente según tu normativa, respetando las bajas de inmediato. Esta calculadora funciona 100% en tu navegador, sin peticiones externas, cookies, analítica ni datos personales.',
    footerDisclaimerTitle: 'Límites y ausencia de garantías',
    footerDisclaimerBody:
      'Todos los resultados son estimaciones de planificación sin garantía para preparar un alcance inicial con Daniel. Las citas e ingresos reales dependen de la calidad de los leads, el encaje de la oferta, asistencia, estacionalidad y cumplimiento del canal. Los planes en EUR y los paquetes de Fiverr en USD ($150/$350/$500) son precios independientes.',
    errRequiredNumber: 'Introduce un número válido.',
    errWholeNumber: 'Introduce un número entero.',
    errMonthlyLeadsRange: 'Introduce entre 0 y 100.000 leads mensuales.',
    errClientValueRange: 'Introduce un valor de cliente entre €300 y €3.000.',
    errDelayMinutesRange: 'Introduce entre 0 y 43.200 minutos.',
    errDelayHoursRange: 'Introduce entre 0 y 720 horas.',
    errDormantLeadsRange: 'Introduce entre 0 y 500.000 leads dormidos.',
    errPercentRange: 'Introduce entre 0% y 100%.',
    errUpliftRange: 'Introduce entre 0 y 40 puntos porcentuales.',
    errDormantRateRange: 'Introduce entre 0% y 30%.',
    errMarginRange: 'Introduce un margen bruto entre 1% y 100%.',
    noDataValue: 'Sin estimación',
    leadsUnit: 'leads',
  },
});

export function t(lang, key) {
  const dict = STRINGS[lang === 'es' ? 'es' : 'en'];
  return dict[key] ?? STRINGS.en[key] ?? key;
}
