'use strict';

(function (globalScope) {
  const MAX_DATA_ROWS = 15;
  const MAX_BYTES = 65536;
  const MAX_INT_DIGITS = 12;
  const EXPECTED_HEADER_LABEL = 'SKU,Price';

  const utf8Encoder = new TextEncoder();

  const SAMPLE_PREVIOUS_CSV = [
    'SKU,Price',
    'A17,12.00',
    'B24,9.50',
    'D08,14.00',
    '0042,8.50',
    'F12,24.00',
  ].join('\n');

  const SAMPLE_NEW_CSV = [
    'SKU,Price',
    'A17,15.00',
    'C31,6.75',
    'D08,14.00',
    'D08,15.50',
    '0042,8.50',
    'F12,19.20',
  ].join('\n');

  function makeError(listId, listLabel, message, rowNumber) {
    return {
      listId,
      listLabel,
      rowNumber: rowNumber || null,
      message,
    };
  }

  function formatByteSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    const kb = (bytes / 1024).toFixed(1);
    return kb.endsWith('.0') ? kb.slice(0, -2) + ' KB' : kb + ' KB';
  }

  function hasControlChars(text) {
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (
        code <= 0x08 ||
        code === 0x0b ||
        code === 0x0c ||
        (code >= 0x0e && code <= 0x1f) ||
        code === 0x7f
      ) {
        return true;
      }
    }
    return false;
  }

  function addThousands(digitStr) {
    let out = '';
    for (let i = 0; i < digitStr.length; i++) {
      const posFromEnd = digitStr.length - i;
      if (i > 0 && posFromEnd % 3 === 0) out += ',';
      out += digitStr[i];
    }
    return out;
  }

  function formatCents(cents) {
    const negative = cents < 0n;
    const abs = negative ? -cents : cents;
    const whole = (abs / 100n).toString();
    const frac = (abs % 100n).toString().padStart(2, '0');
    return (negative ? '-' : '') + '$' + addThousands(whole) + '.' + frac;
  }

  function formatSignedCents(cents) {
    if (cents === 0n) return '$0.00';
    if (cents > 0n) return '+' + formatCents(cents);
    return formatCents(cents);
  }

  function parseUsdToCents(raw) {
    const trimmed = raw.trim();
    if (!trimmed) {
      return { ok: false, message: 'Price is blank. Enter a decimal USD amount such as 12.00.' };
    }
    if (/^[+-]?\$?-/.test(trimmed) || trimmed.startsWith('-')) {
      return { ok: false, message: 'Price must be zero or positive (received "' + trimmed + '").' };
    }
    if (trimmed.includes(',')) {
      return {
        ok: false,
        message: 'Remove commas from price "' + trimmed + '". Use plain decimal USD such as 1234.56.',
      };
    }
    if (/^\$?\d+\.\d{3,}$/.test(trimmed)) {
      return {
        ok: false,
        message:
          'Price "' +
          trimmed +
          '" has more than 2 decimal places. Amounts are not rounded silently.',
      };
    }
    if (!/^\$?\d+(?:\.\d{1,2})?$/.test(trimmed)) {
      return {
        ok: false,
        message:
          'Invalid price "' +
          trimmed +
          '". Expected a decimal USD amount with 0 to 2 decimal places (for example 12, 12.5, 12.00, or $12.00).',
      };
    }

    const unsigned = trimmed.startsWith('$') ? trimmed.slice(1) : trimmed;
    const parts = unsigned.split('.');
    const intPartRaw = parts[0];
    const fracPartRaw = parts[1] || '';
    const intPartNorm = intPartRaw.replace(/^0+(?=\d)/, '');

    if (intPartNorm.length > MAX_INT_DIGITS) {
      return {
        ok: false,
        message:
          'Price "' +
          trimmed +
          '" exceeds the maximum supported value of $999,999,999,999.99.',
      };
    }

    const dollars = BigInt(intPartNorm);
    const cents = BigInt(fracPartRaw.padEnd(2, '0'));
    return {
      ok: true,
      cents: dollars * 100n + cents,
      raw: trimmed,
    };
  }

  function formatPercentChange(oldCents, newCents) {
    const diff = newCents - oldCents;
    if (oldCents === 0n) {
      if (diff === 0n) {
        return { display: '0%', exact: true, fromZero: false, approx: false };
      }
      return { display: 'n/a (from $0.00)', exact: false, fromZero: true, approx: false };
    }
    if (diff === 0n) {
      return { display: '0%', exact: true, fromZero: false, approx: false };
    }

    const negative = diff < 0n;
    const sign = negative ? '-' : '+';
    const absDiff = negative ? -diff : diff;

    // Hundredths of a percent: absDiff * 10000 / oldCents
    const scaled = absDiff * 10000n;
    const base = scaled / oldCents;
    const rem = scaled % oldCents;

    let hundredths = base;
    let approx = false;
    if (rem !== 0n) {
      approx = true;
      if (rem * 2n >= oldCents) {
        hundredths = base + 1n;
      }
    }

    if (approx && hundredths === 0n) {
      return {
        display: negative ? '>-0.01%' : '<+0.01%',
        exact: false,
        fromZero: false,
        approx: true,
      };
    }

    const whole = (hundredths / 100n).toString();
    const fracRaw = (hundredths % 100n).toString().padStart(2, '0');
    let fracTrimmed = fracRaw;
    if (fracTrimmed === '00') fracTrimmed = '';
    else if (fracTrimmed.endsWith('0')) fracTrimmed = fracTrimmed.slice(0, 1);

    const core = sign + addThousands(whole) + (fracTrimmed ? '.' + fracTrimmed : '') + '%';
    return {
      display: approx ? '~' + core : core,
      exact: !approx,
      fromZero: false,
      approx,
    };
  }

  function parseCsvRecords(rawText, listId, listLabel) {
    if (rawText.length > MAX_BYTES || utf8Encoder.encode(rawText).length > MAX_BYTES) {
      return {
        ok: false,
        errors: [
          makeError(
            listId,
            listLabel,
            'Input exceeds the 64 KB (65,536 bytes) limit per list. Shorten the file or use the US$149 service for larger exports.',
            null
          ),
        ],
      };
    }

    // Strip UTF-8 BOM if present at the very start of the text.
    const text = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;

    if (hasControlChars(text)) {
      return {
        ok: false,
        errors: [
          makeError(
            listId,
            listLabel,
            'Input contains unsupported control characters. Use a plain UTF-8 CSV file.',
            null
          ),
        ],
      };
    }

    if (!text.trim()) {
      return {
        ok: false,
        errors: [
          makeError(
            listId,
            listLabel,
            'This list is empty. Paste CSV text or choose a UTF-8 CSV file with header ' +
              EXPECTED_HEADER_LABEL +
              '.',
            null
          ),
        ],
      };
    }

    const records = [];
    const errors = [];
    let fields = [];
    let field = '';
    let inQuotes = false;
    let fieldClosed = false;
    let fieldStartedQuoted = false;
    let rowHasDelimiter = false;
    let rowHasQuotedField = false;
    let currentLine = 1;
    let recordStartLine = 1;

    function finishField() {
      fields.push(field);
      field = '';
      fieldClosed = false;
      fieldStartedQuoted = false;
    }

    function finishRecord() {
      finishField();
      const isCompletelyEmptyLine =
        !rowHasDelimiter && !rowHasQuotedField && fields.length === 1 && fields[0].trim() === '';
      if (!isCompletelyEmptyLine) {
        records.push({ lineNumber: recordStartLine, fields });
      }
      fields = [];
      rowHasDelimiter = false;
      rowHasQuotedField = false;
    }

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];

      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
            fieldClosed = true;
          }
        } else if (ch === '\r') {
          field += '\n';
          if (text[i + 1] === '\n') i++;
          currentLine++;
        } else if (ch === '\n') {
          field += '\n';
          currentLine++;
        } else {
          field += ch;
        }
        continue;
      }

      if (fieldClosed) {
        if (ch === ' ' || ch === '\t') {
          continue;
        }
        if (ch === ',') {
          rowHasDelimiter = true;
          finishField();
          continue;
        }
        if (ch === '\r' || ch === '\n') {
          finishRecord();
          if (ch === '\r' && text[i + 1] === '\n') i++;
          currentLine++;
          recordStartLine = currentLine;
          continue;
        }
        errors.push(
          makeError(
            listId,
            listLabel,
            'Unexpected character "' + ch + '" after a closing quote.',
            recordStartLine
          )
        );
        return { ok: false, errors };
      }

      if (ch === '"') {
        if (field.trim() !== '') {
          errors.push(
            makeError(
              listId,
              listLabel,
              'Unexpected quote inside an unquoted value. Wrap the field in quotes and double internal quotes.',
              recordStartLine
            )
          );
          return { ok: false, errors };
        }
        field = '';
        inQuotes = true;
        fieldStartedQuoted = true;
        rowHasQuotedField = true;
        continue;
      }

      if (ch === ',') {
        rowHasDelimiter = true;
        finishField();
        continue;
      }

      if (ch === '\r' || ch === '\n') {
        finishRecord();
        if (ch === '\r' && text[i + 1] === '\n') i++;
        currentLine++;
        recordStartLine = currentLine;
        continue;
      }

      field += ch;
    }

    if (inQuotes) {
      errors.push(
        makeError(
          listId,
          listLabel,
          'Unclosed double quote. Close every quoted field before the end of the file.',
          recordStartLine
        )
      );
      return { ok: false, errors };
    }

    if (rowHasDelimiter || field !== '' || fieldStartedQuoted || fields.length > 0) {
      finishRecord();
    }

    if (records.length === 0) {
      errors.push(
        makeError(
          listId,
          listLabel,
          'No CSV rows found. Include the header ' + EXPECTED_HEADER_LABEL + ' and 1 to 15 data rows.',
          null
        )
      );
      return { ok: false, errors };
    }

    return { ok: true, records, errors: [] };
  }

  function parsePriceListCsv(rawText, listId, listLabel) {
    const parsed = parseCsvRecords(rawText, listId, listLabel);
    if (!parsed.ok) return parsed;

    const records = parsed.records;
    const header = records[0];
    const errors = [];

    if (header.fields.length !== 2) {
      errors.push(
        makeError(
          listId,
          listLabel,
          'Expected exactly 2 header columns (' +
            EXPECTED_HEADER_LABEL +
            '), found ' +
            header.fields.length +
            '.',
          header.lineNumber
        )
      );
      return { ok: false, errors };
    }

    const col0 = header.fields[0].trim();
    const col1 = header.fields[1].trim();
    if (col0.toLowerCase() !== 'sku' || col1.toLowerCase() !== 'price') {
      errors.push(
        makeError(
          listId,
          listLabel,
          'Header must be exactly ' +
            EXPECTED_HEADER_LABEL +
            ' (found "' +
            col0 +
            ',' +
            col1 +
            '").',
          header.lineNumber
        )
      );
      return { ok: false, errors };
    }

    const dataRecords = records.slice(1);
    if (dataRecords.length === 0) {
      errors.push(
        makeError(
          listId,
          listLabel,
          'Add at least 1 data row below the ' + EXPECTED_HEADER_LABEL + ' header.',
          null
        )
      );
      return { ok: false, errors };
    }

    if (dataRecords.length > MAX_DATA_ROWS) {
      errors.push(
        makeError(
          listId,
          listLabel,
          'Free demo supports up to ' +
            MAX_DATA_ROWS +
            ' data rows per list (found ' +
            dataRecords.length +
            '). Use the US$149 service for up to 5,000 rows per file.',
          null
        )
      );
      return { ok: false, errors };
    }

    const rows = [];
    for (let i = 0; i < dataRecords.length; i++) {
      const rec = dataRecords[i];
      if (rec.fields.length !== 2) {
        errors.push(
          makeError(
            listId,
            listLabel,
            'Expected 2 columns (' +
              EXPECTED_HEADER_LABEL +
              '), found ' +
              rec.fields.length +
              '. Wrap SKUs containing commas in double quotes.',
            rec.lineNumber
          )
        );
        continue;
      }

      const sku = rec.fields[0];
      const rawPrice = rec.fields[1];
      const priceResult = parseUsdToCents(rawPrice);
      if (!priceResult.ok) {
        errors.push(makeError(listId, listLabel, priceResult.message, rec.lineNumber));
        continue;
      }

      rows.push({
        listId,
        listLabel,
        lineNumber: rec.lineNumber,
        sku,
        isBlankKey: sku.trim() === '',
        priceCents: priceResult.cents,
        priceDisplay: formatCents(priceResult.cents),
      });
    }

    if (errors.length > 0) {
      return { ok: false, errors };
    }

    return {
      ok: true,
      headerLine: header.lineNumber,
      byteLength: utf8Encoder.encode(rawText).length,
      rows,
      errors: [],
    };
  }

  function compareSku(a, b) {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  }

  function comparePriceLists(previousCsv, newCsv) {
    const prevParsed = parsePriceListCsv(previousCsv, 'previous', 'Previous list');
    const newParsed = parsePriceListCsv(newCsv, 'new', 'New list');

    const allErrors = [];
    if (!prevParsed.ok) allErrors.push(...prevParsed.errors);
    if (!newParsed.ok) allErrors.push(...newParsed.errors);

    if (allErrors.length > 0) {
      return { ok: false, errors: allErrors };
    }

    const prevMap = new Map();
    const newMap = new Map();
    const prevBlankRows = [];
    const newBlankRows = [];

    for (const row of prevParsed.rows) {
      if (row.isBlankKey) {
        prevBlankRows.push(row);
      } else {
        if (!prevMap.has(row.sku)) prevMap.set(row.sku, []);
        prevMap.get(row.sku).push(row);
      }
    }

    for (const row of newParsed.rows) {
      if (row.isBlankKey) {
        newBlankRows.push(row);
      } else {
        if (!newMap.has(row.sku)) newMap.set(row.sku, []);
        newMap.get(row.sku).push(row);
      }
    }

    const allKeys = [...new Set([...prevMap.keys(), ...newMap.keys()])].sort(compareSku);

    const increased = [];
    const decreased = [];
    const removed = [];
    const added = [];
    const unchanged = [];
    const duplicateExceptions = [];

    let prevMatchedCount = 0;
    let newMatchedCount = 0;
    let prevDuplicateRowCount = 0;
    let newDuplicateRowCount = 0;

    for (const sku of allKeys) {
      const pRows = prevMap.get(sku) || [];
      const nRows = newMap.get(sku) || [];

      if (pRows.length > 1 || nRows.length > 1) {
        prevDuplicateRowCount += pRows.length;
        newDuplicateRowCount += nRows.length;

        let reason;
        if (pRows.length > 1 && nRows.length > 1) {
          reason =
            'Repeated in both lists (' +
            pRows.length +
            ' in previous, ' +
            nRows.length +
            ' in new); neither side matched.';
        } else if (pRows.length > 1) {
          reason =
            nRows.length > 0
              ? 'Repeated in previous list (' + pRows.length + ' rows); neither side matched.'
              : 'Repeated in previous list (' + pRows.length + ' rows); excluded from matching.';
        } else {
          reason =
            pRows.length > 0
              ? 'Repeated in new list (' + nRows.length + ' rows); neither side matched.'
              : 'Repeated in new list (' + nRows.length + ' rows); excluded from matching.';
        }

        const combinedRows = [...pRows, ...nRows].map((r) => ({
          listId: r.listId,
          listLabel: r.listLabel,
          lineNumber: r.lineNumber,
          priceCents: r.priceCents,
          priceDisplay: r.priceDisplay,
        }));

        duplicateExceptions.push({
          type: 'duplicate',
          typeLabel: 'Duplicate key',
          sku,
          previousCount: pRows.length,
          newCount: nRows.length,
          totalRows: combinedRows.length,
          reason,
          rows: combinedRows,
        });
        continue;
      }

      if (pRows.length === 1 && nRows.length === 1) {
        const oldRow = pRows[0];
        const newRow = nRows[0];
        const deltaCents = newRow.priceCents - oldRow.priceCents;
        const pct = formatPercentChange(oldRow.priceCents, newRow.priceCents);
        prevMatchedCount++;
        newMatchedCount++;

        const entry = {
          sku,
          oldCents: oldRow.priceCents,
          newCents: newRow.priceCents,
          oldPrice: oldRow.priceDisplay,
          newPrice: newRow.priceDisplay,
          deltaCents,
          deltaDisplay: formatSignedCents(deltaCents),
          percentDisplay: pct.display,
          percentApprox: pct.approx,
          percentFromZero: pct.fromZero,
          sourceRef: 'Prev row ' + oldRow.lineNumber + ', New row ' + newRow.lineNumber,
          prevLine: oldRow.lineNumber,
          newLine: newRow.lineNumber,
        };

        if (deltaCents > 0n) {
          entry.outcome = 'increased';
          entry.outcomeLabel = 'Increased';
          entry.symbol = '▲';
          increased.push(entry);
        } else if (deltaCents < 0n) {
          entry.outcome = 'decreased';
          entry.outcomeLabel = 'Decreased';
          entry.symbol = '▼';
          decreased.push(entry);
        } else {
          entry.outcome = 'unchanged';
          entry.outcomeLabel = 'Unchanged';
          entry.symbol = '=';
          unchanged.push(entry);
        }
      } else if (pRows.length === 1) {
        const oldRow = pRows[0];
        removed.push({
          sku,
          outcome: 'removed',
          outcomeLabel: 'Removed',
          symbol: '−',
          oldCents: oldRow.priceCents,
          newCents: null,
          oldPrice: oldRow.priceDisplay,
          newPrice: 'Not in new',
          deltaCents: null,
          deltaDisplay: 'n/a',
          percentDisplay: 'n/a',
          percentApprox: false,
          percentFromZero: false,
          sourceRef: 'Prev row ' + oldRow.lineNumber,
          prevLine: oldRow.lineNumber,
          newLine: null,
        });
      } else if (nRows.length === 1) {
        const newRow = nRows[0];
        added.push({
          sku,
          outcome: 'added',
          outcomeLabel: 'Added',
          symbol: '+',
          oldCents: null,
          newCents: newRow.priceCents,
          oldPrice: 'Not in prev',
          newPrice: newRow.priceDisplay,
          deltaCents: null,
          deltaDisplay: 'n/a',
          percentDisplay: 'n/a',
          percentApprox: false,
          percentFromZero: false,
          sourceRef: 'New row ' + newRow.lineNumber,
          prevLine: null,
          newLine: newRow.lineNumber,
        });
      }
    }

    const blankExceptions = [...prevBlankRows, ...newBlankRows].map((r) => ({
      type: 'blank',
      typeLabel: 'Blank key',
      sku: '',
      totalRows: 1,
      reason: 'Blank SKU in ' + r.listLabel.toLowerCase() + '; isolated and never matched.',
      rows: [
        {
          listId: r.listId,
          listLabel: r.listLabel,
          lineNumber: r.lineNumber,
          priceCents: r.priceCents,
          priceDisplay: r.priceDisplay,
        },
      ],
    }));

    const comparisonRows = [...increased, ...decreased, ...removed, ...added, ...unchanged];
    const exceptions = [...duplicateExceptions, ...blankExceptions];
    const hasApproxPercent = comparisonRows.some((r) => r.percentApprox);

    const accounting = {
      previous: {
        totalDataRows: prevParsed.rows.length,
        matched: prevMatchedCount,
        removed: removed.length,
        duplicateRows: prevDuplicateRowCount,
        blankRows: prevBlankRows.length,
      },
      new: {
        totalDataRows: newParsed.rows.length,
        matched: newMatchedCount,
        added: added.length,
        duplicateRows: newDuplicateRowCount,
        blankRows: newBlankRows.length,
      },
    };

    const counts = {
      increased: increased.length,
      decreased: decreased.length,
      changed: increased.length + decreased.length,
      added: added.length,
      removed: removed.length,
      unchanged: unchanged.length,
      duplicateKeys: duplicateExceptions.length,
      duplicateRows: prevDuplicateRowCount + newDuplicateRowCount,
      blankRows: prevBlankRows.length + newBlankRows.length,
      exceptionEntries: exceptions.length,
      exceptionRows:
        prevDuplicateRowCount +
        newDuplicateRowCount +
        prevBlankRows.length +
        newBlankRows.length,
      matchedSkus: prevMatchedCount,
    };

    return {
      ok: true,
      errors: [],
      comparisonRows,
      exceptions,
      counts,
      accounting,
      hasApproxPercent,
      previousBytes: prevParsed.byteLength,
      newBytes: newParsed.byteLength,
    };
  }

  function buildAggregateSummary(report, isSample) {
    const c = report.counts;
    const prev = report.accounting.previous;
    const next = report.accounting.new;
    const sourceLabel = isSample ? 'sample data' : 'user CSV input';

    return [
      'Price Diff summary (free browser check, ' + sourceLabel + ')',
      'Row accounting:',
      '- Previous list: ' +
        prev.totalDataRows +
        ' data rows (' +
        prev.matched +
        ' matched, ' +
        prev.removed +
        ' removed, ' +
        prev.duplicateRows +
        ' duplicate-key, ' +
        prev.blankRows +
        ' blank-key)',
      '- New list: ' +
        next.totalDataRows +
        ' data rows (' +
        next.matched +
        ' matched, ' +
        next.added +
        ' added, ' +
        next.duplicateRows +
        ' duplicate-key, ' +
        next.blankRows +
        ' blank-key)',
      'Comparison counts:',
      '- Price increased: ' + c.increased,
      '- Price decreased: ' + c.decreased,
      '- Unchanged: ' + c.unchanged,
      '- Removed: ' + c.removed,
      '- Added: ' + c.added,
      'Exceptions (excluded from matching):',
      '- Duplicate keys: ' + c.duplicateKeys + ' (' + c.duplicateRows + ' total rows)',
      '- Blank-key rows: ' + c.blankRows,
      'Privacy note: Aggregate counts only. No SKU IDs, prices, filenames, or row contents included.',
      'Full report option: Fixed US$149 reconciliation service for CSV or Excel up to 5,000 rows and 5 MB per file.',
    ].join('\n');
  }

  const api = {
    MAX_DATA_ROWS,
    MAX_BYTES,
    EXPECTED_HEADER_LABEL,
    SAMPLE_PREVIOUS_CSV,
    SAMPLE_NEW_CSV,
    formatByteSize,
    formatCents,
    formatSignedCents,
    formatPercentChange,
    parseUsdToCents,
    parsePriceListCsv,
    comparePriceLists,
    buildAggregateSummary,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    globalScope.PriceDiffEngine = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
