(function () {
  'use strict';

  const core = globalThis.CreatorCore;
  const dataset = globalThis.CreatorSyntheticDataset;
  const workflowJsonText = globalThis.CreatorWorkflowJson || '';

  if (!core || !dataset) {
    return;
  }

  const state = {
    activeTab: 'discover',
    segment: 'all',
    sort: 'status',
    config: Object.assign({}, core.DEFAULT_CONFIG),
    simulatedSheetRows: cloneInitialSheetRows(),
    runCounter: 0,
    runHistory: [],
    lastBatchSnapshot: null,
    lastResult: null,
    lastFocusedTrigger: null,
    economicsBatchKey: null,
    economicsInvalidatedMessage: ''
  };

  function cloneInitialSheetRows() {
    return dataset.existingSheetRows.map(function (r, idx) {
      return {
        rowNumber: typeof r.rowNumber === 'number' ? r.rowNumber : idx + 2,
        channel_id: r.channel_id,
        channel_title: r.channel_title,
        handle: r.handle || '',
        ingested_at: r.ingested_at || '',
        run_id: 'pre-seeded-sheet'
      };
    });
  }

  function qs(id) {
    return document.getElementById(id);
  }

  function clearNode(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'className') node.className = v;
        else if (k === 'hidden') node.hidden = Boolean(v);
        else if (v !== null && v !== undefined) node.setAttribute(k, String(v));
      }
    }
    if (text !== undefined && text !== null) {
      node.textContent = String(text);
    }
    return node;
  }

  function announce(message) {
    const region = qs('live-announcer');
    if (!region) return;
    region.textContent = '';
    window.setTimeout(function () {
      region.textContent = message;
    }, 30);
  }

  function formatInt(val) {
    if (val === null || val === undefined || val === '') return 'N/A';
    return Number(val).toLocaleString('en-US', { maximumFractionDigits: 0 });
  }

  function formatAvg(val) {
    if (val === null || val === undefined || val === '') return 'N/A';
    return Number(val).toLocaleString('en-US', { maximumFractionDigits: 1 });
  }

  function formatPct(val) {
    if (val === null || val === undefined || val === '') return 'N/A';
    return Number(val).toFixed(2) + '%';
  }

  function statusMeta(status) {
    switch (status) {
      case 'included':
        return { label: 'Included', cls: 'badge badge-pass', order: 0 };
      case 'review':
        return { label: 'Review', cls: 'badge badge-review', order: 1 };
      case 'duplicate_sheet':
        return { label: 'In Sheet', cls: 'badge badge-dup', order: 2 };
      default:
        return { label: 'Excluded', cls: 'badge badge-excluded', order: 3 };
    }
  }

  const COUNTRY_LABELS = {
    AU: 'Australia',
    CA: 'Canada',
    DE: 'Germany',
    ES: 'Spain',
    FR: 'France',
    GB: 'United Kingdom',
    IE: 'Ireland',
    JP: 'Japan',
    NL: 'Netherlands',
    SE: 'Sweden',
    US: 'United States'
  };

  function humanFlag(flag) {
    const map = {
      hidden_subscribers: 'Hidden subs',
      missing_subscriber_count: 'Missing subs',
      missing_channel_country: 'Missing country',
      stats_skipped_country_filter: 'Stats skipped (country)',
      no_recent_videos: '0 uploads',
      missing_view_stats: 'No view stats',
      partial_view_stats: 'Partial views',
      zero_view_denominator: '0 views (no div)',
      missing_interaction_stats: 'No likes/comments',
      comments_disabled: 'Comments off',
      likes_hidden: 'Likes hidden',
      comments_partial: 'Partial comments',
      likes_partial: 'Partial likes',
      formula_neutralized: 'Formula guarded',
      missing_publish_date: 'No upload date',
      future_timestamp_clamped: 'Future date clamped'
    };
    return map[flag] || flag;
  }

  function sortRecords(records, sortKey) {
    const copy = records.slice();
    copy.sort(function (a, b) {
      if (sortKey === 'title_asc') {
        return a.channel_title.localeCompare(b.channel_title);
      }
      if (sortKey === 'subscribers_desc') {
        return (b.subscriber_count === null ? -1 : b.subscriber_count) - (a.subscriber_count === null ? -1 : a.subscriber_count);
      }
      if (sortKey === 'avg_views_desc') {
        return (b.avg_recent_views === null ? -1 : b.avg_recent_views) - (a.avg_recent_views === null ? -1 : a.avg_recent_views);
      }
      if (sortKey === 'engagement_desc') {
        return (b.engagement_rate_pct === null ? -1 : b.engagement_rate_pct) - (a.engagement_rate_pct === null ? -1 : a.engagement_rate_pct);
      }
      if (sortKey === 'recency_asc') {
        return (a.days_since_upload === null ? 99999 : a.days_since_upload) - (b.days_since_upload === null ? 99999 : b.days_since_upload);
      }
      const orderDiff = statusMeta(a.status).order - statusMeta(b.status).order;
      if (orderDiff !== 0) return orderDiff;
      return (b.avg_recent_views || 0) - (a.avg_recent_views || 0);
    });
    return copy;
  }

  function computeCurrentResult() {
    const result = core.runPipelineFromFixtures(dataset, state.config, {
      runId: 'offline-preview',
      referenceDateIso: dataset.referenceDateIso,
      existingSheetRows: state.simulatedSheetRows
    });
    state.lastResult = result;
    return result;
  }

  function renderKpis(res) {
    qs('kpi-raw').textContent = formatInt(res.counts.rawSearchHits);
    qs('kpi-pages-note').textContent = 'Across ' + res.counts.pagesRead + ' bounded ' + (res.counts.pagesRead === 1 ? 'page' : 'pages');
    qs('kpi-unique').textContent = formatInt(res.counts.uniqueChannels);
    qs('kpi-dupes-note').textContent = res.config.dedupeEnabled
      ? res.counts.duplicateSearchHits + ' duplicate ' + (res.counts.duplicateSearchHits === 1 ? 'hit' : 'hits') + ' collapsed'
      : res.counts.duplicateSearchHits + ' uncollapsed dupes visible';
    qs('kpi-included').textContent = formatInt(res.counts.included);
    qs('kpi-included-note').textContent = res.appendPlan.summary.wouldAppend + ' ready to append';
    qs('kpi-excluded').textContent = formatInt(res.counts.excluded);
    qs('kpi-review-note').textContent = res.counts.review + ' flagged for review';
    qs('kpi-existing').textContent = formatInt(res.counts.duplicateSheet);
    const titleRisks = res.records.filter(function (r) {
      return r.sheetRow.formulaRiskFields.includes('channel_title');
    }).length;
    qs('kpi-formula-note').textContent = titleRisks + ' title' + (titleRisks === 1 ? '' : 's') + ' + @handles guarded';
    const q = res.quotaEstimate;
    qs('kpi-quota-search').textContent = formatInt(q.searchListCalls) + ' search ' + (q.searchListCalls === 1 ? 'call' : 'calls');
    qs('kpi-quota-units').textContent = formatInt(q.otherEndpointUnits) + ' other ' + (q.otherEndpointUnits === 1 ? 'unit' : 'units');
    qs('kpi-quota-note').textContent = q.channelBatchCalls + 'ch + ' + q.playlistCalls + 'pl + ' + q.videoBatchCalls + 'vid | 100/d search, 10k/d other (not summed)';
    qs('tab-sheets-count').textContent = formatInt(res.appendPlan.summary.wouldAppend);
  }

  function renderSegments(res) {
    qs('seg-all-count').textContent = formatInt(res.records.length);
    qs('seg-included-count').textContent = formatInt(res.counts.included);
    qs('seg-excluded-count').textContent = formatInt(res.counts.excluded);
    qs('seg-review-count').textContent = formatInt(res.counts.review);
    qs('seg-sheet-count').textContent = formatInt(res.counts.duplicateSheet);
    qs('seg-dupes-count').textContent = formatInt(res.search.duplicateCount);

    document.querySelectorAll('.seg-btn').forEach(function (btn) {
      const active = btn.getAttribute('data-segment') === state.segment;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function updateAriaSort() {
    document.querySelectorAll('#channels-table thead th').forEach(function (th) {
      const btn = th.querySelector('.sort-btn');
      if (!btn) return;
      const col = btn.getAttribute('data-sort-col');
      if (col === state.sort) {
        th.setAttribute('aria-sort', col.endsWith('_desc') ? 'descending' : 'ascending');
      } else {
        th.setAttribute('aria-sort', 'none');
      }
    });
  }

  function renderChannelsTable(res) {
    const mainTable = qs('channels-table');
    const dupesRegion = qs('duplicates-region');
    const emptyState = qs('empty-state');

    if (state.segment === 'duplicates') {
      mainTable.hidden = true;
      dupesRegion.hidden = false;
      const tbody = qs('duplicates-tbody');
      clearNode(tbody);
      if (res.search.duplicates.length === 0) {
        emptyState.hidden = false;
        qs('results-subtitle').textContent = '0 duplicate hits within the selected search page limit.';
        return;
      }
      emptyState.hidden = true;
      qs('results-subtitle').textContent = 'Showing ' + res.search.duplicates.length + ' duplicate channelId collision hits removed during search pagination.';
      res.search.duplicates.forEach(function (d) {
        const tr = el('tr');
        tr.appendChild(el('td', { 'data-label': 'Channel ID', className: 'mono' }, d.channelId));
        tr.appendChild(el('td', { 'data-label': 'Title' }, d.title));
        const kindLabel = d.kind === 'same_page_duplicate' ? 'Same page repeat' : 'Cross-page repeat';
        tr.appendChild(el('td', { 'data-label': 'Collision Type' }, kindLabel));
        tr.appendChild(el('td', { 'data-label': 'First Seen', className: 'num' }, 'Page ' + d.firstSeenPage));
        tr.appendChild(el('td', { 'data-label': 'Duplicate Page', className: 'num' }, 'Page ' + d.duplicatePage));
        tr.appendChild(el('td', { 'data-label': 'Position', className: 'num' }, '#' + d.duplicatePosition));
        tbody.appendChild(tr);
      });
      return;
    }

    mainTable.hidden = false;
    dupesRegion.hidden = true;

    const filtered = res.records.filter(function (rec) {
      if (state.segment === 'all') return true;
      return rec.status === state.segment;
    });
    const sorted = sortRecords(filtered, state.sort);

    const tbody = qs('channels-tbody');
    clearNode(tbody);
    updateAriaSort();

    if (sorted.length === 0) {
      emptyState.hidden = false;
      qs('results-subtitle').textContent = '0 rows in this view. Try switching segments or relaxing filters.';
      return;
    }

    emptyState.hidden = true;
    qs('results-subtitle').textContent = 'Showing ' + sorted.length + ' of ' + res.records.length + ' evaluated channels. Select Inspect to view formulas and exclusion checks.';

    sorted.forEach(function (rec) {
      const tr = el('tr');

      // Channel cell
      const tdChannel = el('td', { 'data-label': 'Channel' });
      tdChannel.appendChild(el('div', { className: 'channel-cell-title' }, rec.channel_title));
      tdChannel.appendChild(el('div', { className: 'channel-cell-meta' }, (rec.handle || rec.channel_id) + ' (' + rec.country + ')'));
      const hasTitleFormulaRisk = rec.sheetRow.formulaRiskFields.includes('channel_title');
      const visibleFlags = rec.data_quality_flags.filter(function (flag) {
        if (flag === 'formula_neutralized' && !hasTitleFormulaRisk) return false;
        return true;
      });
      if (visibleFlags.length > 0 || rec.duplicateHits > 0) {
        const flagRow = el('div', { className: 'flag-row' });
        if (rec.duplicateHits > 0) {
          flagRow.appendChild(el('span', { className: 'badge badge-dup' }, 'p' + rec.sourcePages.join(', p') + ' (' + rec.duplicateHits + ' dupe)'));
        }
        visibleFlags.slice(0, 3).forEach(function (flag) {
          const cls = flag === 'formula_neutralized' ? 'badge badge-safe' : 'badge badge-review';
          const label = flag === 'formula_neutralized' ? 'Title formula guarded' : humanFlag(flag);
          flagRow.appendChild(el('span', { className: cls }, label));
        });
        tdChannel.appendChild(flagRow);
      }
      tr.appendChild(tdChannel);

      tr.appendChild(el('td', { 'data-label': 'Niche' }, rec.niche));
      tr.appendChild(el('td', { 'data-label': 'Subscribers', className: 'num' }, rec.hidden_subscribers ? 'Hidden' : formatInt(rec.subscriber_count)));
      tr.appendChild(el('td', { 'data-label': 'Avg Recent Views', className: 'num' }, formatAvg(rec.avg_recent_views)));
      tr.appendChild(el('td', { 'data-label': 'Engagement', className: 'num' }, formatPct(rec.engagement_rate_pct)));
      tr.appendChild(el('td', { 'data-label': 'Last Upload', className: 'num' }, rec.days_since_upload === null ? 'N/A' : rec.days_since_upload + 'd ago'));

      const tdStatus = el('td', { 'data-label': 'Status & Notes' });
      const meta = statusMeta(rec.status);
      tdStatus.appendChild(el('span', { className: meta.cls }, meta.label));
      if (rec.reasons.length > 0) {
        tdStatus.appendChild(el('div', { className: 'reason-summary' }, rec.reasons.slice(0, 2).join('; ') + (rec.reasons.length > 2 ? ' (+' + (rec.reasons.length - 2) + ' more)' : '')));
      } else if (rec.engagement_basis === 'likes_only_comments_disabled') {
        tdStatus.appendChild(el('div', { className: 'reason-summary' }, 'Likes only (comments disabled).'));
      } else if (hasTitleFormulaRisk) {
        tdStatus.appendChild(el('div', { className: 'reason-summary' }, 'Leading title symbol neutralized for Sheet RAW mode.'));
      } else {
        tdStatus.appendChild(el('div', { className: 'reason-summary' }, 'Passed all checks.'));
      }
      tr.appendChild(tdStatus);

      const tdAction = el('td', { 'data-label': 'Inspect' });
      const btn = el('button', {
        type: 'button',
        className: 'btn btn-quiet btn-sm',
        'aria-label': 'Inspect ' + rec.channel_title
      }, 'Inspect');
      btn.addEventListener('click', function () {
        openInspector(rec, btn);
      });
      tdAction.appendChild(btn);
      tr.appendChild(tdAction);

      tbody.appendChild(tr);
    });
  }

  function getEligibleBatchKey(res) {
    return res.appendPlan.rowsToAppend
      .map(function (rowBundle) {
        return rowBundle.sanitizedObject.channel_id;
      })
      .sort()
      .join('|');
  }

  function clearEconomicsAssumptions(reason, options) {
    const opts = options || {};
    const verifiedInput = qs('econ-verified-input');
    const costInput = qs('econ-cost-input');
    if (!verifiedInput || !costInput) return;
    const hadInput = verifiedInput.value.trim() !== '' || costInput.value.trim() !== '';
    verifiedInput.value = '';
    costInput.value = '';
    if (opts.clearNotice) {
      state.economicsInvalidatedMessage = '';
    } else if (hadInput && reason) {
      state.economicsInvalidatedMessage = reason;
    } else if (opts.forceClearNoticeWhenEmpty) {
      state.economicsInvalidatedMessage = '';
    }
  }

  function renderEconomicsPanel(res) {
    const details = qs('econ-details');
    if (!details) return;
    const eligibleCount = res.appendPlan.summary.wouldAppend;
    const nextBatchKey = getEligibleBatchKey(res);
    if (state.economicsBatchKey !== null && state.economicsBatchKey !== nextBatchKey) {
      clearEconomicsAssumptions(
        'Previous planning assumptions were cleared because the eligible batch changed (now '
        + eligibleCount + ' eligible new ' + (eligibleCount === 1 ? 'channel' : 'channels') + ').'
      );
    }
    state.economicsBatchKey = nextBatchKey;

    const verifiedInput = qs('econ-verified-input');
    const costInput = qs('econ-cost-input');
    const clearBtn = qs('btn-econ-clear');
    const statusNote = qs('econ-status-note');
    const verifiedErr = qs('econ-verified-error');
    const costErr = qs('econ-cost-error');

    qs('econ-summary-count').textContent = 'Optional planning tool (' + formatInt(eligibleCount) + ' eligible)';
    qs('econ-eligible-count').textContent = formatInt(eligibleCount);

    const noEligible = eligibleCount === 0;
    verifiedInput.disabled = noEligible;
    costInput.disabled = noEligible;
    verifiedInput.placeholder = noEligible ? '0 eligible channels' : 'Whole number, 1 to ' + eligibleCount;
    costInput.placeholder = noEligible ? '0 eligible channels' : 'Leave blank or enter USD';

    if (noEligible) {
      verifiedInput.value = '';
      costInput.value = '';
    }

    const hasAnyValue = verifiedInput.value !== '' || costInput.value !== '';
    clearBtn.disabled = noEligible || !hasAnyValue;

    const econ = core.estimateVerifiedContactEconomics({
      eligibleChannelCount: eligibleCount,
      verifiedContactsRaw: verifiedInput.value,
      thirdPartyCostRaw: costInput.value
    });

    if (state.economicsInvalidatedMessage) {
      statusNote.textContent = state.economicsInvalidatedMessage;
      statusNote.hidden = false;
    } else {
      statusNote.textContent = '';
      statusNote.hidden = true;
    }

    if (econ.verifiedError) {
      verifiedErr.textContent = econ.verifiedError;
      verifiedErr.hidden = false;
      verifiedInput.setAttribute('aria-invalid', 'true');
    } else {
      verifiedErr.textContent = '';
      verifiedErr.hidden = true;
      verifiedInput.removeAttribute('aria-invalid');
    }

    if (econ.thirdPartyError) {
      costErr.textContent = econ.thirdPartyError;
      costErr.hidden = false;
      costInput.setAttribute('aria-invalid', 'true');
    } else {
      costErr.textContent = '';
      costErr.hidden = true;
      costInput.removeAttribute('aria-invalid');
    }

    const pilotUnit = qs('econ-pilot-unit');
    const pilotDetail = qs('econ-pilot-detail');
    if (econ.canComputePilot && econ.pilotPerContact) {
      pilotUnit.textContent = econ.pilotPerContact.formatted;
      pilotDetail.textContent = econ.pilotFeeFormatted + ' / ' + econ.verifiedCount + ' = '
        + econ.pilotPerContact.formatted
        + (econ.pilotPerContact.exact ? ' (exact).' : (econ.pilotPerContact.underOneCent ? ' (under one cent).' : ' (rounded half-up to nearest cent).'));
    } else {
      pilotUnit.textContent = 'Not calculated';
      pilotDetail.textContent = noEligible
        ? 'No eligible new channels remain; cannot divide without a denominator.'
        : (econ.verifiedError ? 'Fix the verified contact count above.' : 'Enter hypothetical verified contacts above.');
    }

    const incUnit = qs('econ-incremental-unit');
    const incDetail = qs('econ-incremental-detail');
    if (econ.canComputeIncremental && econ.incrementalPerContact) {
      incUnit.textContent = econ.incrementalPerContact.formatted;
      incDetail.textContent = econ.thirdPartyBatchFormatted + ' / ' + econ.verifiedCount + ' = '
        + econ.incrementalPerContact.formatted
        + (econ.incrementalPerContact.exact ? ' (exact).' : (econ.incrementalPerContact.underOneCent ? ' (under one cent).' : ' (rounded half-up to nearest cent).'));
    } else if (noEligible) {
      incUnit.textContent = 'Not calculated';
      incDetail.textContent = 'No eligible new channels remain; cannot divide without a denominator.';
    } else if (!econ.thirdPartyProvided) {
      incUnit.textContent = 'Not entered';
      incDetail.textContent = 'Optional. Leave blank if you have no vendor quote yet; blank does not assume $0.';
    } else if (econ.thirdPartyError) {
      incUnit.textContent = 'Not calculated';
      incDetail.textContent = 'Fix the quoted third-party cost above.';
    } else {
      incUnit.textContent = 'Not calculated';
      incDetail.textContent = econ.verifiedError
        ? 'Fix the verified contact count above.'
        : 'Enter hypothetical verified contacts above to calculate spend per contact.';
    }

    qs('econ-combined-note').textContent = econ.summaryMessage;
  }

  function renderSheetsPanel(res) {
    qs('sim-sheet-total').textContent = formatInt(state.simulatedSheetRows.length);
    qs('sheet-tab-count').textContent = formatInt(state.simulatedSheetRows.length);
    qs('sim-ready-count').textContent = formatInt(res.appendPlan.summary.wouldAppend);
    qs('sim-skipped-existing').textContent = formatInt(res.appendPlan.summary.skippedExisting);

    const guardedInBatch = res.appendPlan.rowsToAppend.filter(function (row) {
      return row.formulaRiskFields.includes('channel_title');
    }).length;
    qs('sim-formula-count').textContent = formatInt(guardedInBatch) + ' (+@)';

    renderEconomicsPanel(res);

    const appendTbody = qs('append-preview-tbody');
    clearNode(appendTbody);
    if (res.appendPlan.rowsToAppend.length === 0) {
      const tr = el('tr');
      const td = el('td', { colspan: '4' }, '0 new rows queued. Every included channel is already present in the simulated Sheet or excluded by filters.');
      tr.appendChild(td);
      appendTbody.appendChild(tr);
    } else {
      res.appendPlan.rowsToAppend.forEach(function (rowBundle) {
        const s = rowBundle.sanitizedObject;
        const tr = el('tr');
        tr.appendChild(el('td', { className: 'mono' }, s.channel_id));
        tr.appendChild(el('td', {}, s.channel_title));
        tr.appendChild(el('td', { className: 'num' }, formatAvg(s.avg_recent_views)));
        const tdSafe = el('td');
        if (rowBundle.formulaRiskFields.includes('channel_title')) {
          tdSafe.appendChild(el('span', { className: 'badge badge-safe' }, "Title + @ guarded"));
        } else if (rowBundle.formulaRiskFields.length > 0) {
          tdSafe.appendChild(el('span', { className: 'badge badge-pass' }, "@handle guarded"));
        } else {
          tdSafe.appendChild(el('span', { className: 'badge badge-pass' }, 'Safe text'));
        }
        tr.appendChild(tdSafe);
        appendTbody.appendChild(tr);
      });
    }

    const existingTbody = qs('existing-sheet-tbody');
    clearNode(existingTbody);
    state.simulatedSheetRows.forEach(function (row) {
      const tr = el('tr');
      tr.appendChild(el('td', { className: 'num' }, String(row.rowNumber)));
      tr.appendChild(el('td', { className: 'mono' }, row.channel_id));
      tr.appendChild(el('td', {}, row.channel_title));
      tr.appendChild(el('td', {}, row.run_id || 'pre-seeded'));
      existingTbody.appendChild(tr);
    });

    const histTbody = qs('run-history-tbody');
    clearNode(histTbody);
    if (state.runHistory.length === 0) {
      const tr = el('tr');
      tr.appendChild(el('td', { colspan: '6' }, 'No simulated runs yet. Click Simulate Append Run above to append the current batch, then Replay Same Batch to test duplicate skipping.'));
      histTbody.appendChild(tr);
    } else {
      state.runHistory.slice().reverse().forEach(function (item) {
        const tr = el('tr');
        tr.appendChild(el('td', { className: 'mono' }, item.runId));
        tr.appendChild(el('td', {}, item.action));
        tr.appendChild(el('td', { className: 'num' }, formatInt(item.appended)));
        tr.appendChild(el('td', { className: 'num' }, formatInt(item.skippedExisting)));
        tr.appendChild(el('td', { className: 'num' }, formatInt(item.excluded)));
        tr.appendChild(el('td', {}, item.note));
        histTbody.appendChild(tr);
      });
    }
  }

  function renderAll(announceMsg) {
    const res = computeCurrentResult();
    if (!res.ok) {
      announce('Invalid filter values: ' + res.errors.join(' '));
      return;
    }
    renderKpis(res);
    renderSegments(res);
    renderChannelsTable(res);
    renderSheetsPanel(res);
    if (announceMsg) {
      announce(announceMsg);
    }
  }

  function openInspector(rec, triggerEl) {
    state.lastFocusedTrigger = triggerEl || document.activeElement;
    const dialog = qs('inspector-dialog');
    qs('inspector-channel-id').textContent = rec.channel_id + ' (Synthetic record)';
    qs('inspector-title').textContent = rec.channel_title;

    const body = qs('inspector-body');
    clearNode(body);

    const statusLine = el('div', { className: 'flag-row' });
    const meta = statusMeta(rec.status);
    statusLine.appendChild(el('span', { className: meta.cls }, meta.label));
    statusLine.appendChild(el('span', { className: 'badge badge-dup' }, rec.niche));
    statusLine.appendChild(el('span', { className: rec.country_iso ? 'badge badge-dup' : 'badge badge-review' }, 'Country: ' + (rec.country_iso || 'Missing (UNSPEC)')));
    statusLine.appendChild(el('span', { className: 'badge badge-dup' }, 'Pages: ' + rec.sourcePages.join(', ')));
    if (rec.duplicateHits > 0) {
      statusLine.appendChild(el('span', { className: 'badge badge-dup' }, rec.duplicateHits + ' search duplicate hit(s) removed'));
    }
    body.appendChild(statusLine);

    if (rec.description) {
      body.appendChild(el('p', { className: 'section-desc' }, rec.description));
    }

    const metricsGrid = el('div', { className: 'inspector-metrics' });
    [
      ['Subscribers', rec.hidden_subscribers ? 'Hidden' : formatInt(rec.subscriber_count)],
      ['Avg Recent Views', formatAvg(rec.avg_recent_views)],
      ['Engagement Rate', formatPct(rec.engagement_rate_pct)],
      ['Days Since Upload', rec.days_since_upload === null ? 'N/A' : rec.days_since_upload + ' days']
    ].forEach(function (pair) {
      const box = el('div', { className: 'mini-stat' });
      box.appendChild(el('span', { className: 'mini-stat-label' }, pair[0]));
      box.appendChild(el('strong', { className: 'mini-stat-value' }, pair[1]));
      metricsGrid.appendChild(box);
    });
    body.appendChild(metricsGrid);

    // Formula explanation
    const basisMap = {
      likes_plus_comments_over_views: 'Formula: (total likes + total comments) / total views x 100 across videos with views > 0.',
      likes_only_comments_disabled: 'Comments are disabled on all checked uploads. Formula fell back to total likes / total views x 100.',
      comments_only_likes_hidden: 'Likes are hidden on all checked uploads. Formula fell back to total comments / total views x 100.',
      partial_interactions: 'Some videos omitted like or comment counts. Calculated over available interaction counts and flagged.',
      unavailable_zero_views: 'Total recent views is 0. Division skipped so engagement is N/A instead of NaN or Infinity.',
      unavailable_missing_interactions: 'Both likes and comments are missing across checked videos.',
      unavailable_missing_views: 'View counts are missing on checked videos.',
      unavailable_no_videos: 'Uploads playlist returned 0 recent videos.',
      not_fetched_country_filter: 'Recent uploads were skipped because recorded channels.snippet.country did not match the selected country filter.'
    };
    const formulaBox = el('div', { className: 'raw-cell-preview' });
    formulaBox.appendChild(el('strong', {}, 'Calculation basis: '));
    formulaBox.appendChild(document.createTextNode(basisMap[rec.engagement_basis] || rec.engagement_basis));
    if (rec.total_recent_views !== null && rec.total_recent_views > 0) {
      formulaBox.appendChild(el('div', { className: 'channel-cell-meta' }, 'Totals across ' + rec.recent_videos_with_views + ' video(s) with views: ' + formatInt(rec.total_recent_views) + ' views, ' + formatInt(rec.total_recent_likes || 0) + ' likes, ' + formatInt(rec.total_recent_comments || 0) + ' comments.'));
    }
    body.appendChild(formulaBox);

    // Rule checks
    const checksHeading = el('h3', { className: 'subsection-title' }, 'Rule Evaluation Checks');
    body.appendChild(checksHeading);
    const checksList = el('ul', { className: 'inspector-checks' });
    rec.checks.forEach(function (chk) {
      const li = el('li');
      const left = el('div');
      left.appendChild(el('strong', {}, chk.label + ': '));
      left.appendChild(document.createTextNode(String(chk.actual) + ' (rule: ' + chk.threshold + ')'));
      li.appendChild(left);
      const badgeCls = chk.result === 'pass'
        ? 'badge badge-pass'
        : (chk.result === 'review' ? 'badge badge-review' : (chk.result === 'skipped' ? 'badge badge-dup' : 'badge badge-excluded'));
      const badgeTxt = chk.result === 'pass'
        ? 'Pass'
        : (chk.result === 'review' ? 'Review' : (chk.result === 'skipped' ? 'Skipped' : 'Fail'));
      li.appendChild(el('span', { className: badgeCls }, badgeTxt));
      checksList.appendChild(li);
    });
    body.appendChild(checksList);

    // Video breakdown
    body.appendChild(el('h3', { className: 'subsection-title' }, 'Recent Uploads Checked (' + rec.videos.length + ')'));
    if (rec.videos.length === 0) {
      body.appendChild(el('p', { className: 'section-desc' }, 'No recent uploads were returned for this channel. It is retained for transparency instead of silently dropped.'));
    } else {
      const wrap = el('div', { className: 'table-scroll', tabindex: '0', role: 'region', 'aria-label': 'Recent uploads breakdown' });
      const vt = el('table', { className: 'compact-table' });
      const thead = el('thead');
      const htr = el('tr');
      ['Video', 'Published', 'Views', 'Likes', 'Comments', 'Eng %'].forEach(function (h, i) {
        htr.appendChild(el('th', { scope: 'col', className: i >= 2 ? 'num' : '' }, h));
      });
      thead.appendChild(htr);
      vt.appendChild(thead);
      const vbody = el('tbody');
      rec.videos.forEach(function (v) {
        const vtr = el('tr');
        const tdTitle = el('td');
        tdTitle.appendChild(el('div', {}, v.title));
        if (v.note && v.note !== 'ok') {
          tdTitle.appendChild(el('div', { className: 'channel-cell-meta' }, v.note));
        }
        vtr.appendChild(tdTitle);
        vtr.appendChild(el('td', {}, v.publishedAt ? v.publishedAt.slice(0, 10) : 'N/A'));
        vtr.appendChild(el('td', { className: 'num' }, formatInt(v.views)));
        vtr.appendChild(el('td', { className: 'num' }, formatInt(v.likes)));
        vtr.appendChild(el('td', { className: 'num' }, formatInt(v.comments)));
        vtr.appendChild(el('td', { className: 'num' }, formatPct(v.engagementPct)));
        vbody.appendChild(vtr);
      });
      vt.appendChild(vbody);
      wrap.appendChild(vt);
      body.appendChild(wrap);
    }

    // Sheet row preview
    body.appendChild(el('h3', { className: 'subsection-title' }, 'Google Sheet Row Preview (RAW + Formula Guard)'));
    const rawPreview = el('div', { className: 'raw-cell-preview' });
    rawPreview.appendChild(el('div', {}, 'Raw title: ' + rec.sheetRow.rawObject.channel_title));
    rawPreview.appendChild(el('div', {}, 'Sanitized cell: ' + rec.sheetRow.sanitizedObject.channel_title));
    if (rec.sheetRow.formulaRiskFields.length > 0) {
      rawPreview.appendChild(el('div', { className: 'flag-row' }));
      rawPreview.lastChild.appendChild(el('span', { className: 'badge badge-safe' }, 'Neutralized fields: ' + rec.sheetRow.formulaRiskFields.join(', ')));
    }
    const urlLine = el('div', { className: 'channel-cell-meta' }, 'Synthetic reference URL (non-navigating preview): ');
    urlLine.appendChild(el('code', {}, rec.channel_url));
    rawPreview.appendChild(urlLine);
    body.appendChild(rawPreview);

    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
    } else {
      dialog.setAttribute('open', 'open');
    }
    qs('inspector-close').focus();
  }

  function closeInspector() {
    const dialog = qs('inspector-dialog');
    if (typeof dialog.close === 'function' && dialog.open) {
      dialog.close();
    } else {
      dialog.removeAttribute('open');
    }
    if (state.lastFocusedTrigger && typeof state.lastFocusedTrigger.focus === 'function') {
      state.lastFocusedTrigger.focus();
    }
  }

  function activateTab(tabName) {
    state.activeTab = tabName;
    ['discover', 'sheets', 'workflow'].forEach(function (name) {
      const btn = qs('tab-' + name);
      const panel = qs('panel-' + name);
      const isActive = name === tabName;
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      btn.setAttribute('tabindex', isActive ? '0' : '-1');
      panel.hidden = !isActive;
    });
  }

  function applyConfigToInputs() {
    qs('filter-query').value = state.config.query;
    qs('filter-niche').value = state.config.niche;
    qs('filter-country').value = state.config.country;
    qs('filter-subs').value = state.config.minSubscribers;
    qs('filter-views').value = state.config.minAvgViews;
    qs('filter-engagement').value = state.config.minEngagementPct;
    qs('filter-days').value = state.config.maxDaysSinceUpload;
    qs('filter-max-pages').value = String(state.config.maxPages);
    qs('filter-missing').value = state.config.missingStatsPolicy;
    qs('filter-dedupe').checked = state.config.dedupeEnabled;
    qs('filter-sort').value = state.sort;
  }

  function readInputsIntoConfig() {
    state.config = Object.assign({}, state.config, {
      query: qs('filter-query').value,
      niche: qs('filter-niche').value,
      country: qs('filter-country').value,
      minSubscribers: Number(qs('filter-subs').value || 0),
      minAvgViews: Number(qs('filter-views').value || 0),
      minEngagementPct: Number(qs('filter-engagement').value || 0),
      maxDaysSinceUpload: Number(qs('filter-days').value || 0),
      maxPages: Number(qs('filter-max-pages').value || 3),
      missingStatsPolicy: qs('filter-missing').value,
      dedupeEnabled: qs('filter-dedupe').checked
    });
    state.sort = qs('filter-sort').value;
  }

  function runSimulatedAppend(isReplay) {
    const batchRecords = isReplay && state.lastBatchSnapshot
      ? state.lastBatchSnapshot
      : (state.lastResult ? state.lastResult.records.filter(function (r) { return r.status === 'included'; }) : []);

    if (batchRecords.length === 0 && !isReplay) {
      qs('sim-last-outcome').textContent = 'No included channels in the current filter view to append.';
      announce('No included channels to append.');
      return;
    }

    if (!isReplay) {
      state.lastBatchSnapshot = batchRecords.slice();
    }

    state.runCounter += 1;
    const runId = 'sim-run-' + String(state.runCounter).padStart(3, '0');
    const existingInfo = core.normalizeExistingSheetIds(state.simulatedSheetRows);
    const plan = core.planSheetAppend(batchRecords, existingInfo.ids, {
      runId,
      ingestedAt: dataset.referenceDateIso
    });

    plan.rowsToAppend.forEach(function (rowBundle) {
      state.simulatedSheetRows.push({
        rowNumber: state.simulatedSheetRows.length + 2,
        channel_id: rowBundle.sanitizedObject.channel_id,
        channel_title: rowBundle.sanitizedObject.channel_title,
        handle: rowBundle.sanitizedObject.handle,
        ingested_at: rowBundle.sanitizedObject.ingested_at,
        run_id: runId
      });
    });

    const note = isReplay
      ? 'Replayed previous batch against updated Sheet; duplicate channel_id check blocked repeats.'
      : 'Appended new unique rows using RAW mode and formula-injection neutralization.';

    state.runHistory.push({
      runId,
      action: isReplay ? 'Replay same batch' : 'Simulate append',
      appended: plan.summary.wouldAppend,
      skippedExisting: plan.summary.skippedExisting,
      excluded: state.lastResult ? state.lastResult.counts.excluded : 0,
      note
    });

    const summaryText = runId + ' (' + (isReplay ? 'Replay' : 'Append') + '): '
      + plan.summary.wouldAppend + ' appended, '
      + plan.summary.skippedExisting + ' skipped as already in Sheet. '
      + 'Total simulated Sheet rows: ' + state.simulatedSheetRows.length + '.';
    qs('sim-last-outcome').textContent = summaryText;
    clearEconomicsAssumptions(
      isReplay
        ? 'Previous planning assumptions were cleared after replaying the batch.'
        : 'Previous planning assumptions were cleared after the simulated append run.'
    );
    renderAll(summaryText);
  }

  function downloadPreviewCsv() {
    const res = state.lastResult || computeCurrentResult();
    const rows = res.appendPlan.rowsToAppend.map(function (b) { return b.rawObject; });
    const csv = core.rowsToCsv(core.SHEET_COLUMNS, rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'youtube-creators-preview-sanitized.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    announce('Downloaded formula-safe CSV preview.');
  }

  function simulateErrorScenario() {
    const scenario = qs('error-scenario').value;
    const fakeErrors = {
      quota403: {
        error: {
          httpStatus: 403,
          reason: 'quotaExceeded',
          message: 'Request to https://www.googleapis.com/youtube/v3/search?key=AIzaSyDummySyntheticKey000000000000000 failed: daily quotaExceeded.'
        },
        stage: 'YouTube search.list',
        source: 'youtube_api'
      },
      rate429: {
        error: {
          httpStatus: 429,
          reason: 'rateLimitExceeded',
          message: 'Too many requests while fetching playlistItems.list with Bearer ya29.SyntheticTokenExampleValue.'
        },
        stage: 'YouTube playlistItems.list',
        source: 'youtube_api'
      },
      server500: {
        error: {
          httpStatus: 503,
          reason: 'backendError',
          message: 'YouTube Data API v3 is temporarily unavailable.'
        },
        stage: 'YouTube videos.list',
        source: 'youtube_api'
      },
      sheets403: {
        error: {
          httpStatus: 403,
          reason: 'forbidden',
          message: 'The caller does not have permission to append to spreadsheet.'
        },
        stage: 'Append Creators to Sheet',
        source: 'google_sheets'
      },
      malformed: {
        error: {
          httpStatus: 200,
          reason: 'malformed_payload',
          message: 'Malformed YouTube search.list payload: missing items array.'
        },
        stage: 'Update Pagination & Dedupe',
        source: 'youtube_api'
      }
    };
    const chosen = fakeErrors[scenario] || fakeErrors.quota403;
    const formatted = core.formatErrorRecord(chosen.error, {
      runId: 'error-sim-001',
      timestamp: dataset.referenceDateIso,
      stage: chosen.stage,
      source: chosen.source
    });
    qs('error-sim-output').textContent = JSON.stringify(formatted, null, 2);
    announce('Simulated ' + formatted.error_code + ' error branch output. Secrets redacted.');
  }

  function copyWorkflowJson() {
    if (!workflowJsonText) return;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(workflowJsonText).then(function () {
        announce('Copied canonical n8n workflow JSON to clipboard.');
        qs('btn-copy-workflow').textContent = 'Copied JSON';
        window.setTimeout(function () {
          qs('btn-copy-workflow').textContent = 'Copy JSON';
        }, 1800);
      }).catch(function () {
        fallbackCopy(workflowJsonText);
      });
      return;
    }
    fallbackCopy(workflowJsonText);
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'readonly');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      announce('Copied canonical n8n workflow JSON to clipboard.');
    } catch (_err) {
      announce('Copy failed. Use the Download Workflow JSON button instead.');
    }
    document.body.removeChild(ta);
  }

  function init() {
    // Populate niches
    const nicheSelect = qs('filter-niche');
    dataset.niches.forEach(function (niche) {
      nicheSelect.appendChild(el('option', { value: niche }, niche));
    });

    // Populate ISO 2-letter creator countries (channels.snippet.country only; never UNSPEC)
    const countrySelect = qs('filter-country');
    const countryCodes = new Set(Object.keys(COUNTRY_LABELS));
    dataset.channels.forEach(function (ch) {
      const code = core.normalizeChannelCountry(ch && ch.snippet && ch.snippet.country);
      if (code) countryCodes.add(code);
    });
    Array.from(countryCodes).sort().forEach(function (code) {
      const label = COUNTRY_LABELS[code] ? code + ' (' + COUNTRY_LABELS[code] + ')' : code;
      countrySelect.appendChild(el('option', { value: code }, label));
    });

    // Workflow JSON preview
    qs('workflow-json-preview').textContent = workflowJsonText || 'Workflow JSON unavailable.';

    // Tabs keyboard navigation (ArrowLeft/Right/Home/End)
    const tabOrder = ['discover', 'sheets', 'workflow'];
    tabOrder.forEach(function (name, idx) {
      const btn = qs('tab-' + name);
      btn.addEventListener('click', function () {
        activateTab(name);
      });
      btn.addEventListener('keydown', function (ev) {
        let nextIdx = null;
        if (ev.key === 'ArrowRight') nextIdx = (idx + 1) % tabOrder.length;
        else if (ev.key === 'ArrowLeft') nextIdx = (idx - 1 + tabOrder.length) % tabOrder.length;
        else if (ev.key === 'Home') nextIdx = 0;
        else if (ev.key === 'End') nextIdx = tabOrder.length - 1;
        if (nextIdx !== null) {
          ev.preventDefault();
          const nextName = tabOrder[nextIdx];
          activateTab(nextName);
          qs('tab-' + nextName).focus();
        }
      });
    });

    // Filter listeners
    let debounceTimer = null;
    qs('filter-form').addEventListener('input', function () {
      window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(function () {
        readInputsIntoConfig();
        renderAll(state.lastResult ? (state.lastResult.counts.included + ' included, ' + state.lastResult.counts.excluded + ' excluded.') : '');
      }, 60);
    });
    qs('filter-form').addEventListener('change', function () {
      readInputsIntoConfig();
      renderAll();
    });
    qs('filter-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      readInputsIntoConfig();
      renderAll();
    });

    // Presets
    document.querySelectorAll('[data-preset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const preset = btn.getAttribute('data-preset');
        if (preset === 'engagement') {
          state.config = Object.assign({}, core.DEFAULT_CONFIG, { minEngagementPct: 5.0, minSubscribers: 10000, minAvgViews: 3000 });
        } else if (preset === 'strict') {
          state.config = Object.assign({}, core.DEFAULT_CONFIG, { minSubscribers: 25000, minAvgViews: 10000, minEngagementPct: 3.5, maxDaysSinceUpload: 30 });
        } else {
          state.config = Object.assign({}, core.DEFAULT_CONFIG);
        }
        state.sort = 'status';
        state.segment = 'all';
        applyConfigToInputs();
        renderAll('Preset applied.');
      });
    });

    // Segment buttons
    document.querySelectorAll('.seg-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.segment = btn.getAttribute('data-segment');
        renderSegments(state.lastResult);
        renderChannelsTable(state.lastResult);
      });
    });

    // Sort buttons
    document.querySelectorAll('.sort-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.sort = btn.getAttribute('data-sort-col');
        qs('filter-sort').value = state.sort;
        renderChannelsTable(state.lastResult);
      });
    });

    // Sheet simulator actions
    qs('btn-simulate-append').addEventListener('click', function () { runSimulatedAppend(false); });
    qs('btn-replay-batch').addEventListener('click', function () { runSimulatedAppend(true); });
    qs('btn-download-csv').addEventListener('click', downloadPreviewCsv);
    qs('btn-reset-sheet').addEventListener('click', function () {
      state.simulatedSheetRows = cloneInitialSheetRows();
      state.runHistory = [];
      state.runCounter = 0;
      state.lastBatchSnapshot = null;
      clearEconomicsAssumptions('Previous planning assumptions were cleared because the simulation was reset.', {
        forceClearNoticeWhenEmpty: true
      });
      qs('sim-last-outcome').textContent = 'Simulation reset. Pre-seeded Sheet contains 3 synthetic rows.';
      renderAll('Sheet simulation reset to 3 pre-seeded rows.');
    });

    // Optional verified-contact planning panel listeners (local memory only; no storage or network)
    ['econ-verified-input', 'econ-cost-input'].forEach(function (id) {
      qs(id).addEventListener('input', function () {
        state.economicsInvalidatedMessage = '';
        if (state.lastResult) {
          renderEconomicsPanel(state.lastResult);
        }
      });
    });
    qs('btn-econ-clear').addEventListener('click', function () {
      clearEconomicsAssumptions('', { clearNotice: true });
      if (state.lastResult) {
        renderEconomicsPanel(state.lastResult);
      }
      if (!qs('econ-verified-input').disabled) {
        qs('econ-verified-input').focus();
      }
      announce('Cleared verified-contact planning assumptions.');
    });

    // Workflow actions
    qs('btn-copy-workflow').addEventListener('click', copyWorkflowJson);
    qs('btn-simulate-error').addEventListener('click', simulateErrorScenario);

    // Inspector close handlers
    qs('inspector-close').addEventListener('click', closeInspector);
    qs('inspector-dialog').addEventListener('cancel', function (ev) {
      ev.preventDefault();
      closeInspector();
    });
    qs('inspector-dialog').addEventListener('click', function (ev) {
      if (ev.target === qs('inspector-dialog')) {
        closeInspector();
      }
    });

    applyConfigToInputs();
    renderAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
