import { SERVICE_LINKS, PLAN_FEES } from './calculator.js';
import {
  formatCount,
  formatEur,
  formatMultiple,
  formatPercent,
  formatSignedEur,
  formatSignedPercent,
  t,
} from './i18n.js';

function statusLabel(lang, status) {
  const map = {
    positive: t(lang, 'statusPositive'),
    breakeven: t(lang, 'statusBreakeven'),
    negative: t(lang, 'statusNegative'),
    zero: t(lang, 'statusZero'),
    noImpact: t(lang, 'statusNoImpact'),
  };
  return map[status] || status;
}

function formatScenarioBlock(lang, title, scenario, noteLines = []) {
  const es = lang === 'es';
  const lines = [
    title,
    `  ${es ? 'Tarifa' : 'Fee'}: ${formatEur(scenario.fee, lang)} EUR (${scenario.days} ${es ? 'días' : 'days'})`,
    `  ${es ? 'Estado' : 'Status'}: ${statusLabel(lang, scenario.status)}`,
    `  ${es ? 'Leads recientes incluidos' : 'Fresh inbound leads included'}: ${formatCount(scenario.freshLeads, lang, 1)}`,
    `  ${es ? 'Leads dormidos trabajados (una sola vez)' : 'Dormant opt-in leads worked (one-time)'}: ${formatCount(scenario.dormantLeadsWorked, lang, 0)}`,
    `  ${es ? 'Leads dormidos restantes sin tocar' : 'Remaining untouched dormant leads'}: ${formatCount(scenario.remainingDormantAfter, lang, 0)}`,
    `  ${es ? 'Citas incrementales recientes' : 'Incremental fresh appointments'}: ${formatCount(scenario.freshAppointments, lang, 1)}`,
    `  ${es ? 'Citas recuperadas dormidos' : 'Recovered dormant appointments'}: ${formatCount(scenario.dormantAppointments, lang, 1)}`,
    `  ${es ? 'Total de citas incrementales' : 'Total incremental appointments'}: ${formatCount(scenario.totalAppointments, lang, 1)}`,
    `  ${es ? 'Clientes de pago estimados' : 'Estimated paying clients'}: ${formatCount(scenario.totalClients, lang, 1)}`,
    `  ${es ? 'Ingresos brutos estimados' : 'Estimated gross revenue'}: ${formatEur(scenario.totalGrossRevenue, lang)}`,
    `  ${es ? 'Valor evaluado (según base elegida)' : 'Evaluated value (selected basis)'}: ${formatEur(scenario.totalValue, lang)}`,
    `  ${es ? 'Resultado neto frente a tarifa' : 'Net return vs fee'}: ${formatSignedEur(scenario.netValue, lang)}`,
    `  ${es ? 'ROI estimado' : 'Estimated ROI'}: ${scenario.roiPercent === null ? '-' : formatSignedPercent(scenario.roiPercent, lang)} (${scenario.returnMultiple === null ? '-' : formatMultiple(scenario.returnMultiple, lang)})`,
  ];

  if (scenario.breakEvenClients !== null) {
    const apptsText =
      scenario.breakEvenAppointments === null
        ? es
          ? 'no alcanzable con conversión 0%'
          : 'not reachable at 0% close rate'
        : `${formatCount(scenario.breakEvenAppointments, lang, 1)} ${es ? 'citas' : 'appointments'}`;
    lines.push(
      `  ${es ? 'Punto de equilibrio' : 'Break-even'}: ${formatCount(scenario.breakEvenClients, lang, 1)} ${es ? 'clientes' : 'clients'} (${scenario.breakEvenWholeClients} ${es ? 'cliente(s) entero(s)' : 'whole client(s)'}) / ${apptsText}`
    );
  }

  for (const line of noteLines) {
    lines.push(`  ${line}`);
  }
  return lines;
}

export function buildScopeBrief(result, lang = 'en', dateOverride = null) {
  if (!result || !result.valid || !result.model) {
    throw new Error('Cannot generate a scope brief from invalid inputs.');
  }

  const safeLang = lang === 'es' ? 'es' : 'en';
  const es = safeLang === 'es';
  const { inputs, model } = result;
  const isoDate = (dateOverride || new Date().toISOString()).slice(0, 10);
  const unitText =
    inputs.delayUnit === 'hours'
      ? es
        ? 'horas'
        : 'hours'
      : es
        ? 'minutos'
        : 'minutes';
  const basisLabel =
    model.basis === 'margin'
      ? es
        ? `Margen bruto (${formatPercent(inputs.grossMarginRate, safeLang, 0)})`
        : `Gross margin (${formatPercent(inputs.grossMarginRate, safeLang, 0)})`
      : es
        ? 'Ingresos brutos (100% del valor del cliente)'
        : 'Gross revenue (100% of client value)';

  const warnings = [];
  if (model.flags.zeroAllLeads) {
    warnings.push(t(safeLang, 'bannerZeroBody'));
  } else {
    if (model.flags.dormantOnly) {
      warnings.push(t(safeLang, 'bannerDormantOnlyBody'));
    }
    if (model.flags.speedAlreadyFast) {
      warnings.push(t(safeLang, 'bannerSpeedFastBody'));
    } else if (model.flags.noFreshSpeedUplift) {
      warnings.push(t(safeLang, 'bannerNoFreshUpliftBody'));
    }
    if (model.flags.zeroCloseRate) {
      warnings.push(t(safeLang, 'bannerZeroCloseBody'));
    }
    if (model.scenarios.ongoingMonth.status === 'negative' && !model.flags.dormantOnly) {
      warnings.push(t(safeLang, 'bannerNegativeOngoingBody'));
    }
  }

  const breakEvenFreshText =
    model.breakEvenMonthlyFreshLeads === null
      ? t(safeLang, 'breakEvenFreshLeadsUnreachable')
      : `${formatCount(model.breakEvenMonthlyFreshLeads, safeLang, 0)} ${es ? 'leads recientes al mes' : 'fresh monthly leads'}`;

  const lines = [
    es
      ? 'RESUMEN DE ALCANCE: REACTIVACIÓN DE LEADS Y VELOCIDAD DE RESPUESTA B2C'
      : 'SCOPE BRIEF: B2C LEAD REACTIVATION & SPEED-TO-LEAD PLANNING MODEL',
    '========================================================================',
    `${es ? 'Fecha de generación (local)' : 'Generated date (local)'}: ${isoDate}`,
    `${es ? 'Idioma' : 'Language'}: ${es ? 'Español' : 'English'}`,
    `${es ? 'Contacto del servicio' : 'Service contact'}: Daniel (${es ? 'concertación bilingüe EN/ES de citas entrantes' : 'bilingual EN/ES inbound appointment setting'})`,
    `${es ? 'Aviso' : 'Notice'}: ${es ? 'Estimaciones de planificación ilustrativas y sin garantías. No contiene datos personales.' : 'Illustrative planning estimates with no guarantees. Contains no personal data.'}`,
    '',
    es ? '1. ENTRADAS SELECCIONADAS' : '1. SELECTED INPUTS',
    '=========================',
    `- ${t(safeLang, 'labelMonthlyLeads')}: ${formatCount(inputs.monthlyLeads, safeLang, 0)}`,
    `- ${t(safeLang, 'labelClientValue')}: ${formatEur(inputs.clientValue, safeLang)}`,
    `- ${t(safeLang, 'labelDelay')}: ${formatCount(inputs.delayValue, safeLang, 2)} ${unitText} (${formatCount(inputs.delayMinutes, safeLang, 0)} min)`,
    `- ${t(safeLang, 'labelDormantLeads')}: ${formatCount(inputs.dormantLeads, safeLang, 0)}`,
    `- ${es ? 'Base de valoración' : 'Valuation basis'}: ${basisLabel}`,
    '',
    es ? '2. SUPUESTOS EDITABLES (ILUSTRATIVOS, NO ESTADÍSTICAS CITADAS)' : '2. EDITABLE ASSUMPTIONS (ILLUSTRATIVE, NOT CITED STATISTICS)',
    '==============================================================',
    `- ${t(safeLang, 'labelBaselineBooking')}: ${formatPercent(inputs.baselineBookingRate, safeLang, 1)}`,
    `- ${es ? 'Objetivo de respuesta rápida' : 'Target fast response'}: ${model.targetResponseMinutes} min`,
    `- ${t(safeLang, 'labelDelaySensitivity')}: ${formatPercent(inputs.delaySensitivity, safeLang, 0)} (${t(safeLang, 'readoutDelayExposure')}: ${formatPercent(model.delayExposure * 100, safeLang, 0)})`,
    `- ${t(safeLang, 'labelUplift')}: ${formatCount(inputs.appointmentUpliftPp, safeLang, 1)} pp`,
    `- ${t(safeLang, 'readoutEffectiveUplift')}: +${formatCount(model.effectiveFreshUplift * 100, safeLang, 1)} pp (${t(safeLang, 'readoutProjectedRate')}: ${formatPercent(model.projectedFreshBookingRate * 100, safeLang, 1)})${model.upliftWasCapped ? ` [${t(safeLang, 'readoutCappedNote')}]` : ''}`,
    `- ${t(safeLang, 'labelDormantRecovery')}: ${formatPercent(inputs.dormantRecoveryRate, safeLang, 1)}`,
    `- ${t(safeLang, 'labelCloseRate')}: ${formatPercent(inputs.bookingToClientRate, safeLang, 1)}`,
    `- ${t(safeLang, 'labelPilotDormantShare')}: ${formatPercent(inputs.pilotDormantShare, safeLang, 0)} (${formatCount(model.pilotDormantLeads, safeLang, 0)} ${es ? 'en piloto' : 'in pilot'} / ${formatCount(model.remainingDormantAfterPilot, safeLang, 0)} ${es ? 'restantes' : 'remaining'})`,
    `- ${es ? 'Prorrateo del piloto' : 'Pilot fresh proration'}: ${PLAN_FEES.pilotDays}/${PLAN_FEES.monthDays} (${formatCount(model.scenarios.pilot.freshLeads, safeLang, 1)} ${es ? 'leads recientes' : 'fresh leads'})`,
    '',
    es ? '3. CÁLCULOS Y ESCENARIOS (SIN DOBLE CONTEO)' : '3. CALCULATIONS & SCENARIOS (NO DOUBLE COUNTING)',
    '================================================',
    ...formatScenarioBlock(
      safeLang,
      es ? 'A) Piloto de 14 días (€250 EUR)' : 'A) 14-day pilot (€250 EUR)',
      model.scenarios.pilot
    ),
    '',
    ...formatScenarioBlock(
      safeLang,
      es ? 'B) Mes 1 directo (€500 EUR, bolsa dormida completa una vez)' : 'B) Month 1 direct (€500 EUR, full dormant pool worked once)',
      model.scenarios.monthOne
    ),
    '',
    ...formatScenarioBlock(
      safeLang,
      es ? 'C) Mes 1 tras piloto (€500 EUR, solo dormidos restantes)' : 'C) Month 1 after pilot (€500 EUR, remaining dormant leads only)',
      model.scenarios.postPilotMonthOne,
      [
        es
          ? 'Nota: evita contar dos veces el lote dormido ya trabajado en el piloto.'
          : 'Note: excludes the dormant batch already worked during the pilot to prevent double counting.',
      ]
    ),
    '',
    ...formatScenarioBlock(
      safeLang,
      es ? 'D) Mes continuo 2+ (€500 EUR/mes, solo leads recientes)' : 'D) Ongoing month 2+ (€500 EUR/mo, fresh inbound only)',
      model.scenarios.ongoingMonth,
      [
        es
          ? 'Nota: la bolsa dormida nunca se repite mensualmente.'
          : 'Note: the dormant opt-in pool is never repeated monthly.',
      ]
    ),
    '',
    `${t(safeLang, 'breakEvenFreshLeadsLabel')}: ${breakEvenFreshText}`,
  ];

  if (warnings.length > 0) {
    lines.push('', es ? 'NOTAS DEL ESCENARIO' : 'SCENARIO NOTES');
    for (const w of warnings) {
      lines.push(`- ${w}`);
    }
  }

  lines.push(
    '',
    es ? '4. OPCIONES DE SERVICIO Y ENLACES (USD SEPARADO DE EUR)' : '4. SERVICE OPTIONS & LINKS (SEPARATE USD PRICING)',
    '=======================================================',
    `- ${es ? 'Escenarios en EUR de este modelo' : 'Direct EUR planning scenarios in this model'}: €250 (14 ${es ? 'días' : 'days'}) / €500 (${es ? 'mensual' : 'monthly'})`,
    `- Fiverr Gig 5 (${es ? 'precios separados en USD: $150 / $350 / $500 USD, sin conversión de divisa' : 'separate USD pricing: $150 / $350 / $500 USD, no currency conversion'}):`,
    `  ${SERVICE_LINKS.fiverr}`,
    `- Contra (${es ? 'portafolio y consultas de alcance' : 'portfolio and scope inquiries'}):`,
    `  ${SERVICE_LINKS.contra}`,
    '',
    es ? '5. LÍMITES DE ALCANCE Y EXCLUSIONES' : '5. SCOPE BOUNDARIES & EXCLUSIONS',
    '===================================',
    `- ${es ? 'Sin garantías de citas, ingresos, asistencia ni ROI.' : 'No guarantees of appointments, revenue, show-up rates, or ROI.'}`,
    `- ${es ? 'Todos los valores iniciales son supuestos editables ilustrativos, no estadísticas reales citadas.' : 'All default figures are illustrative editable assumptions, not cited factual statistics.'}`,
    `- ${es ? 'Sin spam en frío ni contacto con listas sin consentimiento verificable.' : 'No cold spam or outreach to contacts without verifiable consent.'}`,
    `- ${es ? 'Sin asesoría legal, médica ni financiera.' : 'No legal, medical, or financial advice.'}`,
    `- ${es ? 'Este archivo no almacena ni transmite datos personales ni listas de contactos.' : 'This file stores and transmits no personal data or contact lists.'}`,
    '',
    es ? '6. LISTA DE VERIFICACIÓN DE CONSENTIMIENTO (COMPLETAR ANTES DE INICIAR)' : '6. CONSENT CHECKLIST (CONFIRM BEFORE STARTING)',
    '======================================================================',
    `[ ] ${es ? 'Todos los leads recientes y dormidos tienen base legal u opt-in verificable.' : 'All fresh and dormant leads have verifiable opt-in or legal basis.'}`,
    `[ ] ${es ? 'Las solicitudes de baja y exclusión se respetan de forma inmediata.' : 'Opt-out and suppression requests are honored immediately.'}`,
    `[ ] ${es ? 'Las plantillas de WhatsApp o mensajería cumplen las normas vigentes del canal.' : 'WhatsApp or messaging templates comply with current channel rules.'}`,
    `[ ] ${es ? 'Las listas de leads recientes y dormidos están deduplicadas antes de empezar.' : 'Fresh and dormant lead lists are deduplicated before kickoff.'}`,
    `[ ] ${es ? 'Los datos de clientes finales no se envían por herramientas públicas ni en este resumen.' : 'End-customer personal data is not placed in public tools or this brief.'}`,
    ''
  );

  return {
    filename: `lead-roi-scope-brief-${safeLang}.txt`,
    content: lines.join('\n'),
  };
}
