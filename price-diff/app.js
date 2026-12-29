'use strict';

(function () {
  const engine = window.PriceDiffEngine;
  if (!engine) return;

  const byId = (id) => document.getElementById(id);

  const prevInput = byId('prev-csv');
  const newInput = byId('new-csv');
  const prevFile = byId('prev-file');
  const newFile = byId('new-file');
  const prevFileMeta = byId('prev-file-meta');
  const newFileMeta = byId('new-file-meta');
  const prevError = byId('prev-error');
  const newError = byId('new-error');

  const compareBtn = byId('compare-btn');
  const sampleBtn = byId('sample-btn');
  const clearBtn = byId('clear-btn');
  const copyBtn = byId('copy-summary-btn');
  const copyStatus = byId('copy-status');
  const executive = byId('executive');
  const htmlBtn = byId('export-html');
  const csvBtn = byId('export-csv');

  const reportSection = byId('report-panel');
  const modeBadge = byId('mode-badge');
  const statusBanner = byId('report-status');
  const errorBox = byId('error-summary');
  const errorList = byId('error-list');
  const errorCta = byId('error-cta');

  const kpiGrid = byId('kpi-grid');
  const accountingBox = byId('row-accounting');
  const comparisonWrap = byId('comparison-wrap');
  const comparisonBody = byId('comparison-body');
  const comparisonEmpty = byId('comparison-empty');
  const approxNote = byId('approx-note');

  const exceptionsWrap = byId('exceptions-wrap');
  const exceptionsBody = byId('exceptions-body');
  const exceptionsEmpty = byId('exceptions-empty');

  const summaryDetails = byId('summary-details');
  const summaryPreview = byId('summary-preview');

  const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

  let currentReport = null;
  let currentIsSample = false;
  let currentSummaryText = '';
  let fileReadToken = { previous: 0, new: 0 };
  const fileState = { previous: 'idle', new: 'idle' };

  function updateCompareAvailability() {
    compareBtn.disabled = Object.values(fileState).some((state) => state !== 'idle');
  }

  function displaySku(sku) {
    return /^\s|\s$|[\t\r\n"\\]/u.test(sku)
      ? JSON.stringify(sku).replace(/\s/gu, (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'))
      : sku;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clearListErrors() {
    prevError.textContent = '';
    newError.textContent = '';
    prevError.hidden = true;
    newError.hidden = true;
    prevInput.removeAttribute('aria-invalid');
    newInput.removeAttribute('aria-invalid');
  }

  function clearErrorBanner() {
    errorList.replaceChildren();
    errorCta.hidden = true;
    errorBox.hidden = true;
  }

  function setStatus(state, message) {
    statusBanner.dataset.state = state;
    statusBanner.textContent = message;
  }

  function setModeBadge(kind, label) {
    modeBadge.dataset.mode = kind;
    modeBadge.textContent = label;
  }

  function clearReportOutputs() {
    currentReport = null;
    executive.hidden = true;
    htmlBtn.disabled = csvBtn.disabled = true;
    byId('impact-values').replaceChildren();
    byId('impact-basis').textContent = '';
    byId('impact-action').textContent = '';
    currentSummaryText = '';
    copyBtn.disabled = true;
    copyStatus.textContent = '';
    summaryPreview.textContent = '';
    summaryDetails.open = false;
    summaryDetails.hidden = true;

    kpiGrid.replaceChildren();
    kpiGrid.hidden = true;
    accountingBox.replaceChildren();
    accountingBox.hidden = true;

    comparisonBody.replaceChildren();
    comparisonWrap.hidden = true;
    comparisonEmpty.hidden = true;
    approxNote.hidden = true;

    exceptionsBody.replaceChildren();
    exceptionsWrap.hidden = true;
    exceptionsEmpty.hidden = true;
  }

  function invalidateResults(message, state) {
    clearErrorBanner();
    clearReportOutputs();
    currentIsSample = false;
    const nextState = state || 'stale';
    reportSection.dataset.state = nextState;
    if (nextState === 'empty') {
      setModeBadge('empty', 'No report loaded');
    } else {
      setModeBadge('stale', 'Inputs changed');
    }
    if (Object.values(fileState).includes('failed')) {
      message = 'A file could not be loaded. Edit the existing text or choose another file before comparing.';
    } else if (Object.values(fileState).includes('loading')) {
      message = 'A file is loading. Wait for all selected files before comparing.';
    }
    setStatus(nextState, message);
  }

  function showValidationErrors(errors) {
    clearListErrors();
    clearReportOutputs();
    errorList.replaceChildren();

    const prevMsgs = [];
    const newMsgs = [];

    for (const err of errors) {
      const prefix = err.rowNumber
        ? err.listLabel + ', row ' + err.rowNumber + ': '
        : err.listLabel + ': ';
      const fullText = prefix + err.message;
      errorList.appendChild(el('li', '', fullText));
      if (err.listId === 'previous') prevMsgs.push(fullText);
      if (err.listId === 'new') newMsgs.push(fullText);
    }

    if (prevMsgs.length > 0) {
      prevError.textContent = prevMsgs.join(' ');
      prevError.hidden = false;
      prevInput.setAttribute('aria-invalid', 'true');
    }
    if (newMsgs.length > 0) {
      newError.textContent = newMsgs.join(' ');
      newError.hidden = false;
      newInput.setAttribute('aria-invalid', 'true');
    }

    const hasLimitError = errors.some((err) => /US\$149|5,000 rows|5 MB|64 KB/i.test(err.message));
    errorCta.hidden = !hasLimitError;
    errorBox.hidden = false;
    reportSection.dataset.state = 'error';
    setModeBadge('error', 'Action needed');
    setStatus(
      'error',
      'Comparison stopped due to ' +
        errors.length +
        ' input ' +
        (errors.length === 1 ? 'issue' : 'issues') +
        '. Fix the highlighted item and select Compare lists.'
    );
    errorBox.focus();
  }

  function buildKpiCard(label, value, tone, detail) {
    const card = el('div', 'kpi-card');
    card.dataset.tone = tone;
    card.appendChild(el('dt', 'kpi-label', label));
    card.appendChild(el('dd', 'kpi-value', String(value)));
    if (detail) {
      card.appendChild(el('dd', 'kpi-detail', detail));
    }
    return card;
  }

  function buildAccountingRow(label, stats, fifthLabel, fifthVal) {
    const row = el('div', 'acct-row');
    row.appendChild(el('span', 'acct-title', label));
    const breakdown = el('span', 'acct-breakdown');
    breakdown.appendChild(el('strong', '', stats.totalDataRows + ' data rows'));
    const parts = [
      stats.matched + ' matched',
      fifthVal + ' ' + fifthLabel,
      stats.duplicateRows + ' duplicate-key',
      stats.blankRows + ' blank-key',
    ];
    breakdown.appendChild(el('span', '', ' = ' + parts.join(' + ')));
    row.appendChild(breakdown);
    return row;
  }

  function renderCell(text, label, className) {
    const td = el('td', className || '');
    td.setAttribute('data-label', label);
    td.textContent = text;
    return td;
  }

  const basis = 'One unit per SKU, unique matches only. With selling prices unchanged, margin change equals cost before minus cost after. Not a sales forecast.';
  const exclusions = 'Added, removed, duplicate and blank keys are excluded from both cost totals and margin.';

  function marginImpact(report) {
    const c = report.counts;
    if (!c.matchedSkus) {
      return { values: ['N/A', 'N/A', 'Not measurable'], tone: 'neutral',
        action: 'No unique matches. Check exact SKU spelling and resolve missing or repeated keys before comparing costs.' };
    }
    let before = 0n;
    let after = 0n;
    let increases = 0n;
    for (const row of report.comparisonRows) {
      if (row.deltaCents === null) continue;
      before += row.oldCents;
      after += row.newCents;
      if (row.deltaCents > 0n) increases += row.deltaCents;
    }
    const gain = before - after;
    const tone = gain > 0n ? 'favorable' : gain < 0n ? 'adverse' : 'flat';
    const action = increases > 0n
      ? `Review ${engine.formatCents(increases)} in increases before approval. Reductions total ${engine.formatCents(increases + gain)}.`
      : gain > 0n ? 'Confirm the lower costs on your next invoice.' : 'No matched prices changed.';
    return {
      values: [engine.formatCents(before), engine.formatCents(after), `${engine.formatSignedCents(gain)} ${tone}`],
      tone, action,
    };
  }

  const labels = ['Cost before', 'Cost after', 'Margin change'];

  function renderExecutive(report) {
    const impact = marginImpact(report);
    const values = byId('impact-values');
    values.dataset.tone = impact.tone;
    labels.forEach((label, index) => {
      const pair = el('div');
      pair.append(el('dt', '', label), el('dd', '', impact.values[index]));
      values.append(pair);
    });
    byId('impact-basis').textContent = `${matchesLabel(report.counts)}. ${basis} ${exclusions}`;
    byId('impact-action').textContent = impact.action;
    executive.hidden = false;
    htmlBtn.disabled = csvBtn.disabled = false;
  }

  // Both formats use the same source references and leave missing amounts empty.
  function exportRows(report) {
    const rows = [];
    for (const r of report.comparisonRows) {
      rows.push([r.outcomeLabel, r.sku, r.oldCents, r.newCents, r.deltaCents,
        r.deltaCents === null ? null : -r.deltaCents, r.prevLine, r.newLine]);
    }
    for (const issue of report.exceptions) {
      for (const r of issue.rows) {
        const prev = r.listId === 'previous';
        rows.push([issue.typeLabel, issue.sku, prev ? r.priceCents : null, prev ? null : r.priceCents,
          null, null, prev ? r.lineNumber : null, prev ? null : r.lineNumber]);
      }
    }
    return rows;
  }

  function matchesLabel(counts) {
    return `${counts.matchedSkus} matched SKU${counts.matchedSkus === 1 ? '' : 's'}`;
  }

  function exportNotes(report, impact) {
    const c = report.counts;
    return [
      `Source rows: ${report.accounting.previous.totalDataRows} previous, ${report.accounting.new.totalDataRows} new · ${matchesLabel(c)} · ${c.changed} changed (${c.increased} up, ${c.decreased} down) · ${c.unchanged} unchanged · ${c.added} added · ${c.removed} removed`,
      `Exception rows: ${c.exceptionRows} · Duplicate keys: ${c.duplicateKeys} (${c.duplicateRows} rows) · Blank keys: ${c.blankRows}.` + (c.exceptionRows ? ' Resolve these before approval.' : ''),
      basis, exclusions, impact.action,
      'Amounts in USD. Row numbers refer to source lines including the header. Missing amounts are not zero.',
    ];
  }

  const headers = ['Outcome', 'SKU', 'Before', 'After', 'Cost change', 'Margin change', 'Prev row', 'New row'];

  function spreadsheetLikeSku(sku) {
    // Inspect past whitespace and invisible formatting without changing the source key.
    const key = sku.replace(/^[\s\p{Cf}]+/u, '');
    if (/^[\t\r\n]/.test(sku) || /^['=+@＠＝＋－−-]|^0\d/.test(key)) return true;
    if (/^(?:true|false)[\s\p{Cf}]*$/iu.test(key)) return true;
    // Numeric punctuation covers grouped amounts, fractions, dates and clock times.
    return /^(?:\p{Sc}\s*|\()?[.,]?\d[\d.,:/%()\s\p{Cf}\p{Sc}-]*$/u.test(key)
      || /^(?:\d+(?:[.,]\d*)?|[.,]\d+)e[+-]?\d+%?[\s\p{Cf}]*$/iu.test(key)
      || /^\d[\d.:/\s-]*(?:am|pm|t\d[\d.:+-]*z?)[\s\p{Cf}]*$/iu.test(key);
  }

  function csvSummary(title, impact, notes, rows) {
    function quote(value, column) {
      if (value === null) return '""';
      if (typeof value === 'bigint') return engine.formatCents(value).replace(/[$,]/g, '');
      let text = String(value);
      // Escape literal leading apostrophes too, so protected keys cannot collide.
      if (column === 3 ? spreadsheetLikeSku(text) : /^[=+@-]/.test(text)) text = "'" + text;
      return '"' + text.replaceAll('"', '""') + '"';
    }
    const records = [
      ['Section', 'Summary', ...headers],
      ['Report', title],
      ...labels.map((label, i) => [label, impact.values[i]]),
      ...notes.map(note => ['Note', note]),
      ['Note', byId('csv-import-note').textContent],
      ...rows.map(row => ['Detail', '', ...row]),
    ];
    return '\uFEFF' + records.map(row => row.map(quote).join(',') + ','.repeat(records[0].length - row.length)).join('\r\n') + '\r\n';
  }

  function printableSummary(title, impact, notes, rows) {
    const escape = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    const cells = rows.map(row => '<tr>' + row.map((value, i) => {
      const text = value === null ? 'N/A' : typeof value === 'bigint' ? engine.formatCents(value)
        : i === 1 ? displaySku(value) || '(Blank SKU)' : value;
      return `<td data-label="${headers[i]}">${escape(text)}</td>`;
    }).join('') + '</tr>').join('');
    return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${escape(title)}</title><style>
body{margin:2rem auto;padding:0 4%;max-width:65rem;color:#182c27;font:15px/1.45 system-ui;overflow-wrap:anywhere}
h1{font: bold 2em Georgia;border-top:4px solid;padding-top:.5em}dl{display:flex;flex-wrap:wrap;gap:1em;background:#eef2ec;padding:1em}
dl div{flex:1 1 10em}dd{margin:0;font-size:1.35em;font-weight:bold}section{overflow:auto}
table{width:100%;border-collapse:collapse;font-size:.88em;font-variant-numeric:tabular-nums}th,td{border-bottom:1px solid #bac9c1;padding:.55em;text-align:right}
th:nth-child(-n+2),td:nth-child(-n+2){text-align:left;white-space:pre-wrap}tr{break-inside:avoid}caption{text-align:left;font-weight:bold;font-size:1.2em}
@media screen and (max-width:48rem){
thead{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
table,caption,tbody,tr{display:block}tr{margin-top:1em;border-top:2px solid}
td,td:nth-child(-n+2){display:grid;grid-template-columns:8em minmax(0,1fr);gap:.5em;text-align:right}
td:before{content:attr(data-label);font-weight:bold;text-align:left}}
@media print{body{margin:0;padding:0;font-size:10pt}section{overflow:visible}table{table-layout:fixed}td,th{padding:.35em}thead{display:table-header-group}}
</style></head><body><main><strong>Price Diff · Daniel Vazquez</strong><h1>${escape(title)}</h1>
<dl>${labels.map((label, i) => `<div><dt>${label}</dt><dd>${escape(impact.values[i])}</dd></div>`).join('')}</dl>
${notes.map(note => `<p>${escape(note)}</p>`).join('')}
<section aria-label="Source detail"><table><caption>Price changes and exceptions</caption>
<thead><tr>${headers.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${cells}</tbody></table></section>
</main></body></html>`;
  }

  function download(format) {
    if (!currentReport) return;
    const mode = currentIsSample ? 'sample' : 'custom';
    const title = `Executive Discrepancy Summary · ${currentIsSample ? 'Fictional sample' : 'Custom CSVs'}`;
    const impact = marginImpact(currentReport);
    const serialize = format === 'csv' ? csvSummary : printableSummary;
    const content = serialize(title, impact, exportNotes(currentReport, impact), exportRows(currentReport));
    const link = el('a');
    link.download = `price-diff-${mode}-summary.${format}`;
    link.href = URL.createObjectURL(new Blob([content], { type: `text/${format};charset=utf-8` }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }

  function renderReport(report, isSample) {
    clearErrorBanner();
    clearListErrors();
    clearReportOutputs();

    currentReport = report;
    currentIsSample = isSample;
    currentSummaryText = engine.buildAggregateSummary(report, isSample);
    renderExecutive(report);

    reportSection.dataset.state = 'ready';
    setModeBadge(
      isSample ? 'sample' : 'live',
      isSample ? 'Sample data (precomputed in browser)' : 'Your CSV comparison'
    );

    const c = report.counts;
    const summaryLine =
      c.changed +
      ' price ' +
      (c.changed === 1 ? 'change' : 'changes') +
      ', ' +
      c.added +
      ' added, ' +
      c.removed +
      ' removed, ' +
      c.unchanged +
      ' unchanged, ' +
      c.exceptionRows +
      ' exception ' +
      (c.exceptionRows === 1 ? 'row' : 'rows') +
      '.';
    setStatus('ready', (isSample ? 'Sample report ready: ' : 'Comparison ready: ') + summaryLine);

    // KPI summary cards
    kpiGrid.appendChild(
      buildKpiCard(
        'Changed',
        c.changed,
        c.changed > 0 ? 'increase' : 'neutral',
        c.increased + ' up, ' + c.decreased + ' down'
      )
    );
    kpiGrid.appendChild(buildKpiCard('Added', c.added, c.added > 0 ? 'added' : 'neutral', 'New list only'));
    kpiGrid.appendChild(
      buildKpiCard('Removed', c.removed, c.removed > 0 ? 'removed' : 'neutral', 'Previous list only')
    );
    kpiGrid.appendChild(buildKpiCard('Unchanged', c.unchanged, 'neutral', 'Exact same price'));
    kpiGrid.appendChild(
      buildKpiCard(
        'Exceptions',
        c.exceptionRows,
        c.exceptionRows > 0 ? 'exception' : 'neutral',
        c.duplicateKeys + ' dup. key, ' + c.blankRows + ' blank'
      )
    );
    kpiGrid.hidden = false;

    // Row accounting
    accountingBox.appendChild(
      buildAccountingRow(
        'Previous list',
        report.accounting.previous,
        'removed',
        report.accounting.previous.removed
      )
    );
    accountingBox.appendChild(
      buildAccountingRow(
        'New list',
        report.accounting.new,
        'added',
        report.accounting.new.added
      )
    );
    accountingBox.hidden = false;

    // Matched / added / removed comparison rows
    if (report.comparisonRows.length === 0) {
      comparisonWrap.hidden = true;
      comparisonEmpty.hidden = false;
    } else {
      for (const item of report.comparisonRows) {
        const tr = el('tr', 'row-' + item.outcome);

        const skuCell = el('th', 'cell-sku mono', displaySku(item.sku));
        skuCell.style.whiteSpace = 'pre-wrap';
        skuCell.scope = 'row';
        skuCell.setAttribute('data-label', 'SKU');
        tr.appendChild(skuCell);

        const outcomeCell = el('td', 'cell-outcome');
        outcomeCell.setAttribute('data-label', 'Outcome');
        const badge = el('span', 'badge badge-' + item.outcome);
        const sym = el('span', 'badge-sym', item.symbol);
        sym.setAttribute('aria-hidden', 'true');
        badge.appendChild(sym);
        badge.appendChild(el('span', '', item.outcomeLabel));
        outcomeCell.appendChild(badge);
        tr.appendChild(outcomeCell);

        tr.appendChild(
          renderCell(
            item.oldPrice,
            'Old price',
            item.oldCents === null ? 'cell-num cell-muted' : 'cell-num mono'
          )
        );
        tr.appendChild(
          renderCell(
            item.newPrice,
            'New price',
            item.newCents === null ? 'cell-num cell-muted' : 'cell-num mono'
          )
        );
        tr.appendChild(
          renderCell(
            item.deltaDisplay,
            'Change ($)',
            item.deltaCents === null
              ? 'cell-num cell-muted'
              : 'cell-num mono delta-' + item.outcome
          )
        );
        tr.appendChild(
          renderCell(
            item.percentDisplay,
            'Change (%)',
            item.percentDisplay === 'n/a'
              ? 'cell-num cell-muted'
              : 'cell-num mono delta-' + item.outcome
          )
        );
        tr.appendChild(renderCell(item.sourceRef, 'Source rows', 'cell-source'));

        comparisonBody.appendChild(tr);
      }
      comparisonWrap.hidden = false;
      comparisonEmpty.hidden = true;
      approxNote.hidden = !report.hasApproxPercent;
    }

    // Separate exceptions register
    if (report.exceptions.length === 0) {
      exceptionsWrap.hidden = true;
      exceptionsEmpty.hidden = false;
    } else {
      for (const exc of report.exceptions) {
        const tr = el('tr', 'row-exception');

        const keyCell = el('th', 'cell-sku', exc.type === 'blank' ? '(Blank SKU)' : displaySku(exc.sku));
        keyCell.style.whiteSpace = 'pre-wrap';
        if (exc.type !== 'blank') keyCell.classList.add('mono');
        keyCell.scope = 'row';
        keyCell.setAttribute('data-label', 'Key');
        tr.appendChild(keyCell);

        const typeCell = el('td', 'cell-outcome');
        typeCell.setAttribute('data-label', 'Issue');
        const badge = el('span', 'badge badge-exception');
        const sym = el('span', 'badge-sym', exc.type === 'blank' ? '∅' : '!');
        sym.setAttribute('aria-hidden', 'true');
        badge.appendChild(sym);
        badge.appendChild(el('span', '', exc.typeLabel));
        typeCell.appendChild(badge);
        tr.appendChild(typeCell);

        const refCell = el('td', 'cell-source');
        refCell.setAttribute('data-label', 'Source rows & prices');
        const refList = el('ul', 'exc-rows');
        for (const r of exc.rows) {
          refList.appendChild(
            el('li', 'mono', r.listLabel + ' row ' + r.lineNumber + ': ' + r.priceDisplay)
          );
        }
        refCell.appendChild(refList);
        tr.appendChild(refCell);

        tr.appendChild(renderCell(exc.reason, 'Disposition', 'cell-reason'));
        exceptionsBody.appendChild(tr);
      }
      exceptionsWrap.hidden = false;
      exceptionsEmpty.hidden = true;
    }

    summaryPreview.textContent = currentSummaryText;
    summaryDetails.hidden = false;
    copyBtn.disabled = false;
  }

  function runComparison(isSample, scrollToReport) {
    if (Object.values(fileState).some((state) => state !== 'idle')) return;
    const result = engine.comparePriceLists(prevInput.value, newInput.value);
    if (!result.ok) {
      showValidationErrors(result.errors);
      return;
    }
    renderReport(result, Boolean(isSample));
    if (
      scrollToReport &&
      (window.matchMedia('(max-width: 66rem)').matches || reportSection.getBoundingClientRect().top < 0)
    ) {
      reportSection.scrollIntoView({ behavior: 'instant', block: 'start' });
    }
  }

  function loadSample() {
    fileReadToken.previous++;
    fileReadToken.new++;
    fileState.previous = fileState.new = 'idle';
    updateCompareAvailability();
    prevFile.value = '';
    newFile.value = '';
    prevFileMeta.textContent = 'Sample CSV loaded (5 data rows).';
    newFileMeta.textContent = 'Sample CSV loaded (6 data rows).';
    prevInput.value = engine.SAMPLE_PREVIOUS_CSV;
    newInput.value = engine.SAMPLE_NEW_CSV;
    runComparison(true);
  }

  function clearAll() {
    fileReadToken.previous++;
    fileReadToken.new++;
    fileState.previous = fileState.new = 'idle';
    updateCompareAvailability();
    prevFile.value = '';
    newFile.value = '';
    prevInput.value = '';
    newInput.value = '';
    prevFileMeta.textContent = '';
    newFileMeta.textContent = '';
    clearListErrors();
    invalidateResults(
      'Inputs cleared. Paste two SKU,Price CSVs, pick local files, or load the sample.',
      'empty'
    );
  }

  function showSingleFileError(listId, listLabel, message) {
    clearReportOutputs();
    currentIsSample = false;
    const errObj = { listId, listLabel, rowNumber: null, message };
    showValidationErrors([errObj]);
  }

  function handleFileSelect(inputEl, targetTextarea, metaEl, listId, listLabel) {
    const file = inputEl.files && inputEl.files[0];
    if (!file) return;

    const myToken = ++fileReadToken[listId];
    fileState[listId] = 'loading';
    updateCompareAvailability();
    metaEl.textContent = 'Loading selected file…';
    clearListErrors();
    invalidateResults(
      'Loading ' + listLabel.toLowerCase() + ' file. Select Compare lists once loaded.',
      'stale'
    );

    if (file.size > engine.MAX_BYTES) {
      fileState[listId] = 'failed';
      updateCompareAvailability();
      metaEl.textContent = 'File not loaded. Edit the text or choose another file.';
      inputEl.value = '';
      showSingleFileError(
        listId,
        listLabel,
        'Selected file exceeds the 64 KB (65,536 bytes) limit (' +
          engine.formatByteSize(file.size) +
          '). Use the US$149 service for files up to 5 MB.'
      );
      return;
    }

    if (!/\.(csv|txt)$/i.test(file.name) ||
        (file.type && !['text/csv', 'text/plain', 'application/vnd.ms-excel'].includes(file.type))) {
      fileState[listId] = 'failed';
      updateCompareAvailability();
      metaEl.textContent = 'File not loaded. Edit the text or choose another file.';
      inputEl.value = '';
      showSingleFileError(listId, listLabel, 'Choose a CSV or plain text file. Edit the existing text or choose another file to continue.');
      return;
    }

    const reader = new FileReader();
    reader.onerror = function () {
      if (myToken !== fileReadToken[listId]) return;
      fileState[listId] = 'failed';
      updateCompareAvailability();
      metaEl.textContent = 'File not loaded. Edit the text or choose another file.';
      inputEl.value = '';
      showSingleFileError(
        listId,
        listLabel,
        'Could not read the selected file. Check file permissions and try a plain UTF-8 CSV.'
      );
    };
    reader.onload = function () {
      if (myToken !== fileReadToken[listId]) return;
      let decoded;
      try {
        decoded = utf8Decoder.decode(new Uint8Array(reader.result));
      } catch (_err) {
        fileState[listId] = 'failed';
        updateCompareAvailability();
        metaEl.textContent = 'File not loaded. Edit the text or choose another file.';
        inputEl.value = '';
        showSingleFileError(
          listId,
          listLabel,
          'File is not valid UTF-8 text. Save or export it as UTF-8 CSV and try again.'
        );
        return;
      }

      targetTextarea.value = decoded;
      fileState[listId] = 'idle';
      updateCompareAvailability();
      metaEl.textContent =
        'Loaded local file (' + engine.formatByteSize(file.size) + '). Not uploaded.';
      inputEl.value = '';
      invalidateResults(
        listLabel + ' file loaded. Select Compare lists to generate the updated report.',
        'stale'
      );
    };
    reader.readAsArrayBuffer(file);
  }

  function fallbackCopy(text) {
    const temp = document.createElement('textarea');
    temp.value = text;
    temp.setAttribute('readonly', '');
    temp.className = 'sr-copy-buffer';
    document.body.appendChild(temp);
    temp.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (_err) {
      ok = false;
    }
    document.body.removeChild(temp);
    return ok;
  }

  async function copySummary() {
    if (!currentReport || !currentSummaryText) return;
    const reportAtStart = currentReport;
    let copied = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(currentSummaryText);
        copied = true;
      } catch (_err) {
        copied = fallbackCopy(currentSummaryText);
      }
    } else {
      copied = fallbackCopy(currentSummaryText);
    }

    if (currentReport !== reportAtStart) return;
    if (copied) {
      copyStatus.textContent = 'Copied aggregate summary (counts only, no row data).';
    } else {
      summaryDetails.open = true;
      copyStatus.textContent =
        'Clipboard access was blocked. Open the preview below and copy the summary manually.';
    }
  }

  function onTextareaEdit(listId, metaEl) {
    fileReadToken[listId]++;
    fileState[listId] = 'idle';
    updateCompareAvailability();
    metaEl.textContent = '';
    clearListErrors();
    if (prevInput.value.trim() === '' && newInput.value.trim() === '') {
      invalidateResults(
        'Inputs are empty. Paste two SKU,Price CSVs, pick local files, or load the sample.',
        'empty'
      );
      return;
    }
    invalidateResults('Inputs changed. Select Compare lists to refresh the report.', 'stale');
  }

  prevInput.addEventListener('input', () => onTextareaEdit('previous', prevFileMeta));
  newInput.addEventListener('input', () => onTextareaEdit('new', newFileMeta));

  prevFile.addEventListener('change', () =>
    handleFileSelect(prevFile, prevInput, prevFileMeta, 'previous', 'Previous list')
  );
  newFile.addEventListener('change', () =>
    handleFileSelect(newFile, newInput, newFileMeta, 'new', 'New list')
  );

  compareBtn.addEventListener('click', () => runComparison(currentIsSample, true));
  htmlBtn.addEventListener('click', () => download('html'));
  csvBtn.addEventListener('click', () => download('csv'));
  sampleBtn.addEventListener('click', loadSample);
  clearBtn.addEventListener('click', clearAll);
  copyBtn.addEventListener('click', copySummary);

  // First paint: compute the real fictional sample through the same engine.
  loadSample();
})();
