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

  const reportSection = byId('report-panel');
  const modeBadge = byId('mode-badge');
  const statusBanner = byId('report-status');
  const errorBox = byId('error-summary');
  const errorList = byId('error-list');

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

  function renderReport(report, isSample) {
    clearErrorBanner();
    clearListErrors();
    clearReportOutputs();

    currentReport = report;
    currentIsSample = isSample;
    currentSummaryText = engine.buildAggregateSummary(report, isSample);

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

  function runComparison(isSample) {
    if (Object.values(fileState).some((state) => state !== 'idle')) return;
    const result = engine.comparePriceLists(prevInput.value, newInput.value);
    if (!result.ok) {
      showValidationErrors(result.errors);
      return;
    }
    renderReport(result, Boolean(isSample));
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

  compareBtn.addEventListener('click', () => runComparison(false));
  sampleBtn.addEventListener('click', loadSample);
  clearBtn.addEventListener('click', clearAll);
  copyBtn.addEventListener('click', copySummary);

  // First paint: compute the real fictional sample through the same engine.
  loadSample();
})();
