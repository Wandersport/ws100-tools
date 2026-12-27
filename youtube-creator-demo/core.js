(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.CreatorCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const REFERENCE_DATE_ISO = '2026-12-27T12:00:00.000Z';

  const SHEET_COLUMNS = [
    'channel_id',
    'channel_title',
    'handle',
    'niche',
    'country',
    'subscriber_count',
    'hidden_subscribers',
    'video_count_total',
    'recent_videos_checked',
    'recent_videos_with_views',
    'avg_recent_views',
    'total_recent_views',
    'total_recent_likes',
    'total_recent_comments',
    'engagement_rate_pct',
    'engagement_basis',
    'latest_video_date',
    'days_since_upload',
    'data_quality_flags',
    'status',
    'exclusion_reasons',
    'source_pages',
    'duplicate_hits',
    'run_id',
    'ingested_at',
    'channel_url'
  ];

  const ERROR_LOG_COLUMNS = [
    'run_id',
    'timestamp',
    'stage',
    'source',
    'http_status',
    'error_code',
    'retryable',
    'message',
    'suggested_action'
  ];

  const DEFAULT_CONFIG = Object.freeze({
    query: '',
    niche: 'All',
    country: 'All',
    minSubscribers: 10000,
    minAvgViews: 3000,
    minEngagementPct: 2.0,
    maxDaysSinceUpload: 60,
    recentVideosCount: 5,
    maxPages: 3,
    pageSize: 10,
    maxChannels: 100,
    missingStatsPolicy: 'exclude',
    dedupeEnabled: true,
    sheetId: 'REPLACE_WITH_GOOGLE_SHEET_ID',
    sheetTab: 'Creators',
    errorLogTab: 'ErrorLog'
  });

  function normalizeCountryFilter(value) {
    if (value === undefined || value === null) return 'All';
    const trimmed = String(value).trim();
    if (!trimmed || trimmed.toLowerCase() === 'all') return 'All';
    return trimmed.toUpperCase();
  }

  function normalizeChannelCountry(value) {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim().toUpperCase();
    return /^[A-Z]{2}$/.test(trimmed) ? trimmed : null;
  }

  function matchesCountryFilter(channelCountryIso, filterCountry) {
    if (!filterCountry || filterCountry === 'All') return true;
    return Boolean(channelCountryIso && channelCountryIso === filterCountry);
  }

  const FORMULA_START_PATTERN = /^[\s\t\r\n]*[=+\-@\t\r\n]/;
  const DIRECT_FORMULA_CHARS = new Set(['=', '+', '-', '@', '\t', '\r', '\n']);

  function isFiniteNonNegativeNumber(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
  }

  function toNonNegativeInt(value) {
    if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
      return null;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!/^\d+$/.test(trimmed)) {
        return null;
      }
      const parsed = Number(trimmed);
      return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
    }
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      return Math.floor(value);
    }
    return null;
  }

  function parseNumericInput(value, fallback, options) {
    const opts = options || {};
    if (value === undefined || value === null || value === '') {
      return fallback;
    }
    const num = Number(value);
    if (!Number.isFinite(num)) {
      return NaN;
    }
    if (opts.integer && !Number.isInteger(num)) {
      return NaN;
    }
    return num;
  }

  function validateConfig(rawConfig) {
    const input = rawConfig && typeof rawConfig === 'object' ? rawConfig : {};
    const errors = [];

    const query = typeof input.query === 'string' ? input.query.trim() : DEFAULT_CONFIG.query;
    const niche = typeof input.niche === 'string' && input.niche.trim() ? input.niche.trim() : DEFAULT_CONFIG.niche;
    const country = normalizeCountryFilter(input.country);
    const minSubscribers = parseNumericInput(input.minSubscribers, DEFAULT_CONFIG.minSubscribers, { integer: true });
    const minAvgViews = parseNumericInput(input.minAvgViews, DEFAULT_CONFIG.minAvgViews, { integer: false });
    const minEngagementPct = parseNumericInput(input.minEngagementPct, DEFAULT_CONFIG.minEngagementPct, { integer: false });
    const maxDaysSinceUpload = parseNumericInput(input.maxDaysSinceUpload, DEFAULT_CONFIG.maxDaysSinceUpload, { integer: true });
    const recentVideosCount = parseNumericInput(input.recentVideosCount, DEFAULT_CONFIG.recentVideosCount, { integer: true });
    const maxPages = parseNumericInput(input.maxPages, DEFAULT_CONFIG.maxPages, { integer: true });
    const pageSize = parseNumericInput(input.pageSize, DEFAULT_CONFIG.pageSize, { integer: true });
    const maxChannels = parseNumericInput(input.maxChannels, DEFAULT_CONFIG.maxChannels, { integer: true });
    const missingStatsPolicy = input.missingStatsPolicy === undefined ? DEFAULT_CONFIG.missingStatsPolicy : String(input.missingStatsPolicy);
    const dedupeEnabled = input.dedupeEnabled === undefined ? DEFAULT_CONFIG.dedupeEnabled : Boolean(input.dedupeEnabled);
    const sheetId = typeof input.sheetId === 'string' && input.sheetId.trim() ? input.sheetId.trim() : DEFAULT_CONFIG.sheetId;
    const sheetTab = typeof input.sheetTab === 'string' && input.sheetTab.trim() ? input.sheetTab.trim() : DEFAULT_CONFIG.sheetTab;
    const errorLogTab = typeof input.errorLogTab === 'string' && input.errorLogTab.trim() ? input.errorLogTab.trim() : DEFAULT_CONFIG.errorLogTab;

    if (query.length > 200) errors.push('query must be 200 characters or fewer.');
    if (country !== 'All' && !/^[A-Z]{2}$/.test(country)) {
      errors.push('country must be "All" or an ISO 2-letter code (e.g. "US").');
    }
    if (!Number.isInteger(minSubscribers) || minSubscribers < 0) errors.push('minSubscribers must be a non-negative integer.');
    if (!isFiniteNonNegativeNumber(minAvgViews)) errors.push('minAvgViews must be a non-negative finite number.');
    if (!isFiniteNonNegativeNumber(minEngagementPct) || minEngagementPct > 100) errors.push('minEngagementPct must be between 0 and 100.');
    if (!Number.isInteger(maxDaysSinceUpload) || maxDaysSinceUpload < 0 || maxDaysSinceUpload > 3650) errors.push('maxDaysSinceUpload must be an integer between 0 and 3650.');
    if (!Number.isInteger(recentVideosCount) || recentVideosCount < 1 || recentVideosCount > 50) errors.push('recentVideosCount must be an integer between 1 and 50.');
    if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > 10) errors.push('maxPages must be an integer between 1 and 10.');
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50) errors.push('pageSize must be an integer between 1 and 50.');
    if (!Number.isInteger(maxChannels) || maxChannels < 1 || maxChannels > 500) errors.push('maxChannels must be an integer between 1 and 500.');
    if (missingStatsPolicy !== 'exclude' && missingStatsPolicy !== 'review') {
      errors.push('missingStatsPolicy must be either "exclude" or "review".');
    }
    if (sheetTab.length > 100 || /[\[\]*?:\\/]/.test(sheetTab)) errors.push('sheetTab must be a valid Google Sheet tab name.');
    if (errorLogTab.length > 100 || /[\[\]*?:\\/]/.test(errorLogTab)) errors.push('errorLogTab must be a valid Google Sheet tab name.');

    return {
      valid: errors.length === 0,
      errors,
      config: {
        query,
        niche,
        country,
        minSubscribers,
        minAvgViews,
        minEngagementPct,
        maxDaysSinceUpload,
        recentVideosCount,
        maxPages,
        pageSize,
        maxChannels,
        missingStatsPolicy,
        dedupeEnabled,
        sheetId,
        sheetTab,
        errorLogTab
      }
    };
  }

  function isFormulaRisk(value) {
    if (typeof value !== 'string' || value.length === 0) {
      return false;
    }
    if (DIRECT_FORMULA_CHARS.has(value[0])) {
      return true;
    }
    return FORMULA_START_PATTERN.test(value);
  }

  function sanitizeSheetCell(value) {
    if (value === null || value === undefined) {
      return '';
    }
    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : '';
    }
    if (typeof value === 'boolean') {
      return value ? 'true' : 'false';
    }
    const clean = String(value).replace(/\u0000/g, '');
    if (clean.length === 0) {
      return '';
    }
    if (isFormulaRisk(clean)) {
      return "'" + clean;
    }
    return clean;
  }

  function escapeCsvCell(value) {
    const safe = sanitizeSheetCell(value);
    const text = String(safe);
    if (/[",\r\n]/.test(text)) {
      return '"' + text.replace(/"/g, '""') + '"';
    }
    return text;
  }

  function rowsToCsv(columns, rows) {
    const lines = [columns.map(escapeCsvCell).join(',')];
    for (const row of rows) {
      const cells = columns.map(function (col) {
        return escapeCsvCell(row && typeof row === 'object' ? row[col] : '');
      });
      lines.push(cells.join(','));
    }
    return lines.join('\r\n');
  }

  function redactSecrets(text) {
    if (text === null || text === undefined) {
      return '';
    }
    return String(text)
      .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_API_KEY]')
      .replace(/ya29\.[0-9A-Za-z._-]+/g, '[REDACTED_OAUTH_TOKEN]')
      .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[REDACTED_TOKEN]')
      .replace(/([?&](?:key|access_token|token|client_secret)=)[^&\s"']+/gi, '$1[REDACTED]')
      .replace(/("(?:key|apiKey|access_token|token|client_secret)"\s*:\s*")[^"]+(")/gi, '$1[REDACTED]$2');
  }

  function normalizeExistingSheetIds(existingRows) {
    const ids = new Set();
    const byId = new Map();
    let ignoredCount = 0;

    if (!Array.isArray(existingRows)) {
      return { ids, byId, ignoredCount: 0, totalRows: 0 };
    }

    existingRows.forEach(function (row, idx) {
      if (!row || typeof row !== 'object') {
        ignoredCount += 1;
        return;
      }
      const rawId = row.channel_id !== undefined ? row.channel_id : row.channelId;
      if (typeof rawId !== 'string') {
        ignoredCount += 1;
        return;
      }
      const trimmed = rawId.trim().replace(/^'+/, '');
      if (!trimmed) {
        ignoredCount += 1;
        return;
      }
      ids.add(trimmed);
      if (!byId.has(trimmed)) {
        byId.set(trimmed, {
          rowNumber: typeof row.rowNumber === 'number' ? row.rowNumber : idx + 2,
          channel_id: trimmed,
          channel_title: row.channel_title || row.title || '',
          ingested_at: row.ingested_at || ''
        });
      }
    });

    return {
      ids,
      byId,
      ignoredCount,
      totalRows: existingRows.length
    };
  }

  function extractSearchChannelId(item) {
    if (!item || typeof item !== 'object') return '';
    const snippetId = item.snippet && typeof item.snippet.channelId === 'string' ? item.snippet.channelId.trim() : '';
    const idObjId = item.id && typeof item.id.channelId === 'string' ? item.id.channelId.trim() : '';
    const directId = typeof item.channelId === 'string' ? item.channelId.trim() : '';
    return snippetId || idObjId || directId;
  }

  function dedupeSearchItems(searchPages, options) {
    const opts = options || {};
    const maxPages = Number.isInteger(opts.maxPages) && opts.maxPages > 0 ? opts.maxPages : DEFAULT_CONFIG.maxPages;
    const maxChannels = Number.isInteger(opts.maxChannels) && opts.maxChannels > 0 ? opts.maxChannels : DEFAULT_CONFIG.maxChannels;
    const dedupeEnabled = opts.dedupeEnabled !== undefined ? Boolean(opts.dedupeEnabled) : true;
    const boundedPages = Array.isArray(searchPages) ? searchPages.slice(0, maxPages) : [];

    const seen = new Map();
    const candidates = [];
    const duplicates = [];
    let rawCount = 0;
    let missingIdCount = 0;
    let cappedCount = 0;
    let pagesRead = 0;

    for (let p = 0; p < boundedPages.length; p += 1) {
      const pageObj = boundedPages[p];
      const pageNumber = pageObj && Number.isInteger(pageObj.pageNumber) ? pageObj.pageNumber : p + 1;
      const items = pageObj && Array.isArray(pageObj.items) ? pageObj.items : [];
      pagesRead += 1;

      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        rawCount += 1;
        const channelId = extractSearchChannelId(item);
        if (!channelId) {
          missingIdCount += 1;
          continue;
        }
        const title = (item.snippet && item.snippet.channelTitle) || (item.snippet && item.snippet.title) || channelId;

        if (dedupeEnabled && seen.has(channelId)) {
          const existing = seen.get(channelId);
          existing.duplicateHits += 1;
          if (!existing.sourcePages.includes(pageNumber)) {
            existing.sourcePages.push(pageNumber);
          }
          duplicates.push({
            channelId,
            title,
            firstSeenPage: existing.firstSeenPage,
            duplicatePage: pageNumber,
            duplicatePosition: i + 1,
            kind: existing.firstSeenPage === pageNumber ? 'same_page_duplicate' : 'cross_page_duplicate'
          });
          continue;
        }

        if (candidates.length >= maxChannels) {
          cappedCount += 1;
          continue;
        }

        const entry = {
          entryKey: dedupeEnabled ? channelId : channelId + '@p' + pageNumber + 'i' + i,
          channelId,
          searchTitle: title,
          firstSeenPage: pageNumber,
          sourcePages: [pageNumber],
          duplicateHits: 0,
          isUncollapsedDuplicate: !dedupeEnabled && seen.has(channelId)
        };
        candidates.push(entry);
        if (!seen.has(channelId)) {
          seen.set(channelId, entry);
        } else if (!dedupeEnabled) {
          const first = seen.get(channelId);
          first.duplicateHits += 1;
          if (!first.sourcePages.includes(pageNumber)) {
            first.sourcePages.push(pageNumber);
          }
          duplicates.push({
            channelId,
            title,
            firstSeenPage: first.firstSeenPage,
            duplicatePage: pageNumber,
            duplicatePosition: i + 1,
            kind: first.firstSeenPage === pageNumber ? 'same_page_duplicate' : 'cross_page_duplicate'
          });
        }
      }
    }

    return {
      pagesRead,
      rawCount,
      missingIdCount,
      uniqueCount: seen.size,
      candidateCount: candidates.length,
      duplicateCount: duplicates.length,
      cappedCount,
      candidates,
      duplicates
    };
  }

  function computeChannelMetrics(channelObj, videos, config, referenceDateIso, options) {
    const ch = channelObj && typeof channelObj === 'object' ? channelObj : {};
    const snippet = ch.snippet && typeof ch.snippet === 'object' ? ch.snippet : {};
    const stats = ch.statistics && typeof ch.statistics === 'object' ? ch.statistics : {};
    const meta = ch.meta && typeof ch.meta === 'object' ? ch.meta : {};
    const cfg = config || DEFAULT_CONFIG;
    const opts = options || {};
    const statsSkippedForCountry = Boolean(opts.statsSkippedForCountry);
    const refMs = Date.parse(referenceDateIso || REFERENCE_DATE_ISO);
    const flags = [];

    const channelId = typeof ch.id === 'string' ? ch.id.trim() : '';
    const title = typeof snippet.title === 'string' && snippet.title.length > 0 ? snippet.title : channelId;
    const handle = typeof snippet.customUrl === 'string' ? snippet.customUrl : '';
    const description = typeof snippet.description === 'string' ? snippet.description : '';
    const countryIso = normalizeChannelCountry(snippet.country);
    const country = countryIso || 'UNSPEC';
    if (!countryIso) {
      flags.push('missing_channel_country');
    }
    const niche = typeof meta.niche === 'string' && meta.niche ? meta.niche : 'General';
    const keywords = Array.isArray(meta.keywords) ? meta.keywords.slice() : [];
    const note = typeof meta.note === 'string' ? meta.note : '';

    const hiddenSubscribers = stats.hiddenSubscriberCount === true;
    const rawSubCount = hiddenSubscribers ? null : toNonNegativeInt(stats.subscriberCount);
    if (hiddenSubscribers) {
      flags.push('hidden_subscribers');
    } else if (rawSubCount === null) {
      flags.push('missing_subscriber_count');
    }

    const totalChannelVideos = toNonNegativeInt(stats.videoCount);
    const channelUrl = channelId ? 'https://www.youtube.com/channel/' + channelId : '';

    const boundedVideos = Array.isArray(videos)
      ? videos.slice(0, cfg.recentVideosCount || DEFAULT_CONFIG.recentVideosCount)
      : [];

    let videosWithViews = 0;
    let videosWithLikes = 0;
    let videosWithComments = 0;
    let totalViews = 0;
    let totalLikes = 0;
    let totalComments = 0;
    let viewsForInteractionDenominator = 0;
    let latestMs = null;
    let latestVideoDate = null;
    let futureClamped = false;

    const videoBreakdown = boundedVideos.map(function (video) {
      const v = video && typeof video === 'object' ? video : {};
      const vSnippet = v.snippet && typeof v.snippet === 'object' ? v.snippet : {};
      const vStats = v.statistics && typeof v.statistics === 'object' ? v.statistics : {};
      const vId = typeof v.id === 'string' ? v.id : '';
      const vTitle = typeof vSnippet.title === 'string' ? vSnippet.title : vId;
      const publishedAt = typeof vSnippet.publishedAt === 'string' ? vSnippet.publishedAt : null;

      if (publishedAt) {
        const ms = Date.parse(publishedAt);
        if (Number.isFinite(ms) && (latestMs === null || ms > latestMs)) {
          latestMs = ms;
          latestVideoDate = publishedAt;
        }
      }

      const views = toNonNegativeInt(vStats.viewCount);
      const likes = toNonNegativeInt(vStats.likeCount);
      const comments = toNonNegativeInt(vStats.commentCount);
      const videoNotes = [];

      if (views !== null) {
        videosWithViews += 1;
        totalViews += views;
      } else {
        videoNotes.push('missing viewCount');
      }

      if (likes !== null) {
        videosWithLikes += 1;
      } else {
        videoNotes.push('missing likeCount');
      }

      if (comments !== null) {
        videosWithComments += 1;
      } else {
        videoNotes.push('comments disabled or unavailable');
      }

      let videoEngagementPct = null;
      if (views !== null && views > 0) {
        if (likes !== null || comments !== null) {
          viewsForInteractionDenominator += views;
          totalLikes += likes !== null ? likes : 0;
          totalComments += comments !== null ? comments : 0;
          videoEngagementPct = Number((((likes || 0) + (comments || 0)) / views * 100).toFixed(2));
        } else {
          videoNotes.push('no interaction stats');
        }
      } else if (views === 0) {
        videoNotes.push('zero views denominator');
      }

      return {
        videoId: vId,
        title: vTitle,
        publishedAt,
        views,
        likes,
        comments,
        engagementPct: videoEngagementPct,
        note: videoNotes.join('; ') || 'ok'
      };
    });

    if (statsSkippedForCountry) {
      flags.push('stats_skipped_country_filter');
    } else if (boundedVideos.length === 0) {
      flags.push('no_recent_videos');
    } else if (videosWithViews === 0) {
      flags.push('missing_view_stats');
    } else if (videosWithViews < boundedVideos.length) {
      flags.push('partial_view_stats');
    }

    const avgRecentViews = videosWithViews > 0
      ? Number((totalViews / videosWithViews).toFixed(1))
      : null;

    let engagementRatePct = null;
    let engagementBasis = statsSkippedForCountry ? 'not_fetched_country_filter' : 'unavailable_no_videos';

    if (statsSkippedForCountry) {
      engagementBasis = 'not_fetched_country_filter';
    } else if (boundedVideos.length === 0) {
      engagementBasis = 'unavailable_no_videos';
    } else if (videosWithViews === 0) {
      engagementBasis = 'unavailable_missing_views';
    } else if (totalViews === 0) {
      engagementBasis = 'unavailable_zero_views';
      flags.push('zero_view_denominator');
    } else if (viewsForInteractionDenominator === 0) {
      engagementBasis = 'unavailable_missing_interactions';
      flags.push('missing_interaction_stats');
    } else {
      engagementRatePct = Number((((totalLikes + totalComments) / viewsForInteractionDenominator) * 100).toFixed(2));
      if (videosWithComments === 0) {
        engagementBasis = 'likes_only_comments_disabled';
        flags.push('comments_disabled');
      } else if (videosWithLikes === 0) {
        engagementBasis = 'comments_only_likes_hidden';
        flags.push('likes_hidden');
      } else if (videosWithComments < videosWithViews || videosWithLikes < videosWithViews) {
        engagementBasis = 'partial_interactions';
        if (videosWithComments < videosWithViews) flags.push('comments_partial');
        if (videosWithLikes < videosWithViews) flags.push('likes_partial');
      } else {
        engagementBasis = 'likes_plus_comments_over_views';
      }
    }

    let daysSinceUpload = null;
    if (latestMs !== null && Number.isFinite(refMs)) {
      const diffDays = (refMs - latestMs) / 86400000;
      if (diffDays < 0) {
        daysSinceUpload = 0;
        futureClamped = true;
        flags.push('future_timestamp_clamped');
      } else {
        daysSinceUpload = Math.floor(diffDays);
      }
    } else if (!statsSkippedForCountry && boundedVideos.length > 0) {
      flags.push('missing_publish_date');
    }

    const formulaRiskFields = [];
    if (isFormulaRisk(title)) formulaRiskFields.push('channel_title');
    if (isFormulaRisk(handle)) formulaRiskFields.push('handle');
    if (isFormulaRisk(description)) formulaRiskFields.push('description');
    if (isFormulaRisk(niche)) formulaRiskFields.push('niche');
    if (formulaRiskFields.length > 0) {
      flags.push('formula_neutralized');
    }

    if (meta.simulatedPartialWarning) {
      flags.push(meta.simulatedPartialWarning);
    }

    return {
      channel_id: channelId,
      channel_title: title,
      handle,
      description,
      niche,
      keywords,
      note,
      country,
      country_iso: countryIso,
      stats_skipped_for_country: statsSkippedForCountry,
      subscriber_count: rawSubCount,
      hidden_subscribers: hiddenSubscribers,
      video_count_total: totalChannelVideos,
      recent_videos_checked: boundedVideos.length,
      recent_videos_with_views: videosWithViews,
      avg_recent_views: avgRecentViews,
      total_recent_views: videosWithViews > 0 ? totalViews : null,
      total_recent_likes: videosWithLikes > 0 ? totalLikes : null,
      total_recent_comments: videosWithComments > 0 ? totalComments : null,
      engagement_rate_pct: engagementRatePct,
      engagement_views: viewsForInteractionDenominator,
      engagement_basis: engagementBasis,
      latest_video_date: latestVideoDate ? latestVideoDate.slice(0, 10) : null,
      days_since_upload: daysSinceUpload,
      future_clamped: futureClamped,
      data_quality_flags: flags,
      formula_risk_fields: formulaRiskFields,
      channel_url: channelUrl,
      videos: videoBreakdown
    };
  }

  function evaluateChannel(metrics, config, context) {
    const cfg = config || DEFAULT_CONFIG;
    const ctx = context || {};
    const existingIds = ctx.existingIds instanceof Set ? ctx.existingIds : new Set();
    const isUncollapsedDuplicate = Boolean(ctx.isUncollapsedDuplicate);
    const checks = [];
    const failReasons = [];
    const reviewReasons = [];

    if (isUncollapsedDuplicate) {
      failReasons.push('Duplicate channelId across search pages (dedupe toggle is currently off)');
      checks.push({
        rule: 'search_dedupe',
        label: 'Search deduplication',
        actual: 'Duplicate hit',
        threshold: 'Unique channel_id',
        result: 'fail'
      });
    }

    if (existingIds.has(metrics.channel_id)) {
      checks.push({
        rule: 'sheet_dedupe',
        label: 'Existing Sheet check',
        actual: 'Already tracked in Sheet',
        threshold: 'New channel_id only',
        result: 'fail'
      });
      return {
        status: 'duplicate_sheet',
        reasons: ['Already present in existing Google Sheet channel_id column'],
        checks
      };
    }

    const q = (cfg.query || '').trim().toLowerCase();
    if (q && !ctx.youtubeSearch) {
      const haystack = [
        metrics.channel_title,
        metrics.handle,
        metrics.description,
        metrics.niche,
        Array.isArray(metrics.keywords) ? metrics.keywords.join(' ') : ''
      ].join(' ').toLowerCase();
      const matched = haystack.includes(q);
      checks.push({
        rule: 'query',
        label: 'Keyword query',
        actual: matched ? 'Matches "' + cfg.query.trim() + '"' : 'No match for "' + cfg.query.trim() + '"',
        threshold: 'Contains "' + cfg.query.trim() + '"',
        result: matched ? 'pass' : 'fail'
      });
      if (!matched) failReasons.push('Does not match keyword query "' + cfg.query.trim() + '"');
    }

    if (!ctx.youtubeSearch && cfg.niche && cfg.niche !== 'All') {
      const nicheMatch = metrics.niche.toLowerCase() === cfg.niche.toLowerCase();
      checks.push({
        rule: 'niche',
        label: 'Niche',
        actual: metrics.niche,
        threshold: cfg.niche,
        result: nicheMatch ? 'pass' : 'fail'
      });
      if (!nicheMatch) failReasons.push('Niche "' + metrics.niche + '" does not match "' + cfg.niche + '"');
    }

    const filterCountry = normalizeCountryFilter(cfg.country);
    const channelCountryIso = metrics.country_iso !== undefined ? metrics.country_iso : normalizeChannelCountry(metrics.country);
    if (filterCountry !== 'All') {
      if (!channelCountryIso) {
        failReasons.push('Recorded channel country is missing/unknown (excluded because country filter "' + filterCountry + '" requires channels.snippet.country; not inferred from language, title, video, or search region)');
        checks.push({
          rule: 'country',
          label: 'Channel country',
          actual: 'Missing (UNSPEC)',
          threshold: filterCountry + ' (channels.snippet.country only)',
          result: 'fail'
        });
      } else if (channelCountryIso !== filterCountry) {
        failReasons.push('Recorded channel country "' + channelCountryIso + '" does not match selected filter "' + filterCountry + '" (channels.snippet.country only; search restriction not substituted)');
        checks.push({
          rule: 'country',
          label: 'Channel country',
          actual: channelCountryIso,
          threshold: filterCountry + ' (channels.snippet.country only)',
          result: 'fail'
        });
      } else {
        checks.push({
          rule: 'country',
          label: 'Channel country',
          actual: channelCountryIso,
          threshold: filterCountry + ' (channels.snippet.country only)',
          result: 'pass'
        });
      }
    } else {
      checks.push({
        rule: 'country',
        label: 'Channel country',
        actual: channelCountryIso || 'Missing (UNSPEC)',
        threshold: 'All (optional)',
        result: 'pass'
      });
    }

    // Subscribers
    if (metrics.subscriber_count === null) {
      const msg = metrics.hidden_subscribers
        ? 'Subscriber count is hidden by creator'
        : 'Subscriber count is missing';
      if (cfg.missingStatsPolicy === 'review') {
        reviewReasons.push(msg + ' (flagged for manual review)');
        checks.push({ rule: 'subscribers', label: 'Subscribers', actual: msg, threshold: '>= ' + cfg.minSubscribers, result: 'review' });
      } else {
        failReasons.push(msg);
        checks.push({ rule: 'subscribers', label: 'Subscribers', actual: msg, threshold: '>= ' + cfg.minSubscribers, result: 'fail' });
      }
    } else if (metrics.subscriber_count < cfg.minSubscribers) {
      failReasons.push('Subscribers ' + metrics.subscriber_count.toLocaleString('en-US') + ' is below minimum ' + cfg.minSubscribers.toLocaleString('en-US'));
      checks.push({ rule: 'subscribers', label: 'Subscribers', actual: metrics.subscriber_count, threshold: '>= ' + cfg.minSubscribers, result: 'fail' });
    } else {
      checks.push({ rule: 'subscribers', label: 'Subscribers', actual: metrics.subscriber_count, threshold: '>= ' + cfg.minSubscribers, result: 'pass' });
    }

    const skipUploadChecks = Boolean(metrics.stats_skipped_for_country || ctx.statsSkippedForCountry);

    // Recent average views
    if (skipUploadChecks) {
      checks.push({ rule: 'avg_views', label: 'Recent avg views', actual: 'Not fetched (excluded by country filter)', threshold: '>= ' + cfg.minAvgViews, result: 'skipped' });
    } else if (metrics.avg_recent_views === null) {
      const msg = metrics.recent_videos_checked === 0
        ? 'No recent uploads available to compute average views'
        : 'Recent upload view counts are missing';
      if (cfg.missingStatsPolicy === 'review') {
        reviewReasons.push(msg + ' (flagged for manual review)');
        checks.push({ rule: 'avg_views', label: 'Recent avg views', actual: 'Unavailable', threshold: '>= ' + cfg.minAvgViews, result: 'review' });
      } else {
        failReasons.push(msg);
        checks.push({ rule: 'avg_views', label: 'Recent avg views', actual: 'Unavailable', threshold: '>= ' + cfg.minAvgViews, result: 'fail' });
      }
    } else if (metrics.total_recent_views / metrics.recent_videos_with_views < cfg.minAvgViews) {
      failReasons.push('Recent avg views ' + metrics.avg_recent_views.toLocaleString('en-US') + ' is below minimum ' + cfg.minAvgViews.toLocaleString('en-US'));
      checks.push({ rule: 'avg_views', label: 'Recent avg views', actual: metrics.avg_recent_views, threshold: '>= ' + cfg.minAvgViews, result: 'fail' });
    } else {
      checks.push({ rule: 'avg_views', label: 'Recent avg views', actual: metrics.avg_recent_views, threshold: '>= ' + cfg.minAvgViews, result: 'pass' });
    }

    // Engagement rate
    if (skipUploadChecks) {
      checks.push({ rule: 'engagement', label: 'Engagement rate', actual: 'Not fetched (excluded by country filter)', threshold: '>= ' + cfg.minEngagementPct + '%', result: 'skipped' });
    } else if (metrics.engagement_rate_pct === null) {
      let msg = 'Engagement rate unavailable';
      if (metrics.engagement_basis === 'unavailable_zero_views') {
        msg = 'Total recent views is 0 (zero denominator, engagement undefined)';
      } else if (metrics.engagement_basis === 'unavailable_missing_interactions') {
        msg = 'Like and comment counts are both missing';
      } else if (metrics.engagement_basis === 'unavailable_no_videos') {
        msg = 'No recent uploads available for engagement calculation';
      }
      if (cfg.missingStatsPolicy === 'review') {
        reviewReasons.push(msg + ' (flagged for manual review)');
        checks.push({ rule: 'engagement', label: 'Engagement rate', actual: 'Unavailable', threshold: '>= ' + cfg.minEngagementPct + '%', result: 'review' });
      } else {
        failReasons.push(msg);
        checks.push({ rule: 'engagement', label: 'Engagement rate', actual: 'Unavailable', threshold: '>= ' + cfg.minEngagementPct + '%', result: 'fail' });
      }
    } else if ((metrics.total_recent_likes + metrics.total_recent_comments) * 100 / metrics.engagement_views < cfg.minEngagementPct) {
      failReasons.push('Engagement ' + metrics.engagement_rate_pct.toFixed(2) + '% is below minimum ' + cfg.minEngagementPct.toFixed(2) + '%');
      checks.push({ rule: 'engagement', label: 'Engagement rate', actual: metrics.engagement_rate_pct + '%', threshold: '>= ' + cfg.minEngagementPct + '%', result: 'fail' });
    } else {
      checks.push({ rule: 'engagement', label: 'Engagement rate', actual: metrics.engagement_rate_pct + '%', threshold: '>= ' + cfg.minEngagementPct + '%', result: 'pass' });
    }

    // Recency
    if (skipUploadChecks) {
      checks.push({ rule: 'recency', label: 'Latest upload age', actual: 'Not fetched (excluded by country filter)', threshold: '<= ' + cfg.maxDaysSinceUpload + ' days', result: 'skipped' });
    } else if (metrics.days_since_upload === null) {
      const msg = 'Latest upload date is unavailable';
      if (cfg.missingStatsPolicy === 'review') {
        reviewReasons.push(msg + ' (flagged for manual review)');
        checks.push({ rule: 'recency', label: 'Latest upload age', actual: 'Unavailable', threshold: '<= ' + cfg.maxDaysSinceUpload + ' days', result: 'review' });
      } else {
        failReasons.push(msg);
        checks.push({ rule: 'recency', label: 'Latest upload age', actual: 'Unavailable', threshold: '<= ' + cfg.maxDaysSinceUpload + ' days', result: 'fail' });
      }
    } else if (metrics.days_since_upload > cfg.maxDaysSinceUpload) {
      failReasons.push('Latest upload was ' + metrics.days_since_upload + ' days ago (max ' + cfg.maxDaysSinceUpload + ' days)');
      checks.push({ rule: 'recency', label: 'Latest upload age', actual: metrics.days_since_upload + ' days', threshold: '<= ' + cfg.maxDaysSinceUpload + ' days', result: 'fail' });
    } else {
      checks.push({ rule: 'recency', label: 'Latest upload age', actual: metrics.days_since_upload + ' days', threshold: '<= ' + cfg.maxDaysSinceUpload + ' days', result: 'pass' });
    }

    if (failReasons.length > 0) {
      return {
        status: 'excluded',
        reasons: failReasons.concat(reviewReasons),
        checks
      };
    }
    if (reviewReasons.length > 0) {
      return {
        status: 'review',
        reasons: reviewReasons,
        checks
      };
    }
    return {
      status: 'included',
      reasons: [],
      checks
    };
  }

  function buildSheetRow(record, runMeta) {
    const meta = runMeta || {};
    const rawObject = {
      channel_id: record.channel_id || '',
      channel_title: record.channel_title || '',
      handle: record.handle || '',
      niche: record.niche || '',
      country: record.country || '',
      subscriber_count: record.subscriber_count === null ? '' : record.subscriber_count,
      hidden_subscribers: record.hidden_subscribers ? 'true' : 'false',
      video_count_total: record.video_count_total === null ? '' : record.video_count_total,
      recent_videos_checked: record.recent_videos_checked === null ? 0 : record.recent_videos_checked,
      recent_videos_with_views: record.recent_videos_with_views === null ? 0 : record.recent_videos_with_views,
      avg_recent_views: record.avg_recent_views === null ? '' : record.avg_recent_views,
      total_recent_views: record.total_recent_views === null ? '' : record.total_recent_views,
      total_recent_likes: record.total_recent_likes === null ? '' : record.total_recent_likes,
      total_recent_comments: record.total_recent_comments === null ? '' : record.total_recent_comments,
      engagement_rate_pct: record.engagement_rate_pct === null ? '' : record.engagement_rate_pct,
      engagement_basis: record.engagement_basis || '',
      latest_video_date: record.latest_video_date || '',
      days_since_upload: record.days_since_upload === null ? '' : record.days_since_upload,
      data_quality_flags: Array.isArray(record.data_quality_flags) ? record.data_quality_flags.join('; ') : '',
      status: record.status || '',
      exclusion_reasons: Array.isArray(record.reasons) ? record.reasons.join(' | ') : '',
      source_pages: Array.isArray(record.sourcePages) ? record.sourcePages.join(',') : '',
      duplicate_hits: typeof record.duplicateHits === 'number' ? record.duplicateHits : 0,
      run_id: meta.runId || 'offline-demo-run',
      ingested_at: meta.ingestedAt || REFERENCE_DATE_ISO,
      channel_url: record.channel_url || ''
    };

    const sanitizedObject = {};
    const formulaRiskFields = [];
    const valuesArray = SHEET_COLUMNS.map(function (col) {
      const rawVal = rawObject[col];
      if (typeof rawVal === 'string' && isFormulaRisk(rawVal)) {
        formulaRiskFields.push(col);
      }
      const safeVal = sanitizeSheetCell(rawVal);
      sanitizedObject[col] = safeVal;
      return safeVal;
    });

    return {
      rawObject,
      sanitizedObject,
      valuesArray,
      formulaRiskFields
    };
  }

  function planSheetAppend(records, existingIds, runMeta) {
    const known = new Set(existingIds instanceof Set ? existingIds : []);
    const batchSeen = new Set();
    const rowsToAppend = [];
    const skippedExisting = [];
    const skippedBatchDuplicate = [];
    const skippedExcluded = [];
    const skippedReview = [];

    for (const record of Array.isArray(records) ? records : []) {
      if (batchSeen.has(record.channel_id)) {
        skippedBatchDuplicate.push(record);
        continue;
      }
      if (record.status === 'duplicate_sheet' || known.has(record.channel_id)) {
        skippedExisting.push(record);
        continue;
      }
      if (record.status === 'excluded') {
        skippedExcluded.push(record);
        continue;
      }
      if (record.status === 'review') {
        skippedReview.push(record);
        continue;
      }
      if (record.status !== 'included') {
        skippedExcluded.push(record);
        continue;
      }
      batchSeen.add(record.channel_id);
      known.add(record.channel_id);
      rowsToAppend.push(buildSheetRow(record, runMeta));
    }

    return {
      rowsToAppend,
      nextExistingIds: known,
      skipped: {
        existing: skippedExisting,
        batchDuplicate: skippedBatchDuplicate,
        excluded: skippedExcluded,
        review: skippedReview
      },
      summary: {
        wouldAppend: rowsToAppend.length,
        skippedExisting: skippedExisting.length,
        skippedBatchDuplicate: skippedBatchDuplicate.length,
        skippedExcluded: skippedExcluded.length,
        skippedReview: skippedReview.length
      }
    };
  }

  function estimateQuotaUnits(counts) {
    const c = counts || {};
    const searchListCalls = Math.max(0, Number(c.pagesRead) || 0);
    const channelBatchCalls = Math.ceil(Math.max(0, Number(c.uniqueChannels) || 0) / 50);
    const playlistCalls = Math.max(0, Number(c.playlistCalls) || 0);
    const videoBatchCalls = Math.ceil(Math.max(0, Number(c.totalVideoIds) || 0) / 50);
    const channelUnits = channelBatchCalls * 1;
    const playlistUnits = playlistCalls * 1;
    const videoUnits = videoBatchCalls * 1;
    const otherEndpointUnits = channelUnits + playlistUnits + videoUnits;
    return {
      isEstimate: true,
      note: 'Separate YouTube Data API v3 planning buckets (not summed, not live GCP telemetry, excludes retries and Google Sheets API calls). search.list costs 1 call per page from its own default 100/day bucket (additional pages each cost 1 call). channels.list, playlistItems.list, and videos.list cost 1 unit per call from the shared 10,000 units/day bucket. videos.insert (separate 100/day bucket) is unused.',
      buckets: {
        searchList: {
          method: 'search.list',
          calls: searchListCalls,
          costPerCall: 1,
          defaultDailyLimit: 100,
          unitLabel: 'calls'
        },
        otherEndpoints: {
          methods: ['channels.list', 'playlistItems.list', 'videos.list'],
          units: otherEndpointUnits,
          defaultDailyLimit: 10000,
          unitLabel: 'units'
        },
        videosInsert: {
          method: 'videos.insert',
          calls: 0,
          costPerCall: 1,
          defaultDailyLimit: 100,
          unitLabel: 'calls',
          usedByWorkflow: false
        }
      },
      searchListCalls,
      searchCalls: searchListCalls,
      channelBatchCalls,
      playlistCalls,
      videoBatchCalls,
      channelUnits,
      playlistUnits,
      videoUnits,
      otherEndpointUnits
    };
  }

  function formatErrorRecord(errorInput, context) {
    const err = errorInput && typeof errorInput === 'object' ? errorInput : { message: String(errorInput || 'Unknown error') };
    const ctx = context && typeof context === 'object' ? context : {};
    const httpStatus = Number(err.httpStatus || err.status || err.statusCode || (err.response && err.response.status) || 0) || null;
    const rawReason = String(err.reason || err.code || (err.error && err.error.errors && err.error.errors[0] && err.error.errors[0].reason) || '');
    const rawMessage = redactSecrets(err.message || (err.error && err.error.message) || 'Request failed');
    const source = ctx.source || (String(ctx.stage || '').toLowerCase().includes('sheet') ? 'google_sheets' : 'youtube_api');

    let errorCode = rawReason || 'unexpected_error';
    let retryable = false;
    let suggestedAction = 'Inspect execution input and retry once root cause is resolved.';

    if (source === 'youtube_api' && httpStatus === 403 && /quota|dailyLimit|rateLimit/i.test(rawReason + ' ' + rawMessage)) {
      errorCode = 'quotaExceeded';
      retryable = false;
      suggestedAction = 'Wait for the daily YouTube Data API quota reset or reduce maxPages/query frequency before rerunning.';
    } else if (httpStatus === 403 && source === 'google_sheets') {
      errorCode = 'sheets_permission_denied';
      retryable = false;
      suggestedAction = 'Share the target Google Sheet with the configured OAuth account and confirm Editor access.';
    } else if (httpStatus === 403) {
      errorCode = rawReason || 'forbidden';
      retryable = false;
      suggestedAction = 'Verify API enablement, credential scopes, and HTTP referrer or IP restrictions.';
    } else if (httpStatus === 429) {
      errorCode = 'rate_limit_exceeded';
      retryable = true;
      suggestedAction = 'Pause and rerun with backoff; reduce burst concurrency or page size.';
    } else if (httpStatus !== null && httpStatus >= 500) {
      errorCode = 'upstream_server_error';
      retryable = true;
      suggestedAction = 'Check the Sheet for partial writes before rerunning.';
    } else if (rawReason === 'network_error') {
      retryable = true;
      suggestedAction = 'Check connectivity and any partial writes before rerunning.';
    } else if (/malformed|invalid json|unexpected token|missing items|missing .*array|non-object json/i.test(rawReason + ' ' + rawMessage)) {
      errorCode = 'malformed_payload';
      retryable = false;
      suggestedAction = 'Inspect the raw API response shape and confirm YouTube Data API v3 part parameters.';
    } else if (/timeout|abort/i.test(rawReason + ' ' + rawMessage)) {
      errorCode = 'request_timeout';
      retryable = true;
      suggestedAction = 'Upstream request timed out. Retry once connectivity is stable.';
    }

    return {
      run_id: ctx.runId || 'offline-demo-run',
      timestamp: ctx.timestamp || REFERENCE_DATE_ISO,
      stage: ctx.stage || 'unknown_stage',
      source,
      http_status: httpStatus,
      error_code: errorCode,
      retryable,
      message: rawMessage.slice(0, 400),
      suggested_action: suggestedAction
    };
  }

  function runPipelineFromFixtures(bundle, rawConfig, options) {
    const opts = options || {};
    const validation = validateConfig(rawConfig);
    if (!validation.valid) {
      return {
        ok: false,
        errors: validation.errors,
        config: validation.config
      };
    }

    const cfg = validation.config;
    const referenceDateIso = opts.referenceDateIso || (bundle && bundle.referenceDateIso) || REFERENCE_DATE_ISO;
    const runId = opts.runId || 'synthetic-preview-001';
    const ingestedAt = opts.ingestedAt || referenceDateIso;
    const existingRows = opts.existingSheetRows !== undefined
      ? opts.existingSheetRows
      : (bundle && Array.isArray(bundle.existingSheetRows) ? bundle.existingSheetRows : []);

    const sheetState = normalizeExistingSheetIds(existingRows);
    const searchResult = dedupeSearchItems(bundle && bundle.searchPages ? bundle.searchPages : [], {
      maxPages: cfg.maxPages,
      maxChannels: cfg.maxChannels,
      dedupeEnabled: cfg.dedupeEnabled
    });

    const channelsById = new Map();
    const channelList = bundle && Array.isArray(bundle.channels) ? bundle.channels : [];
    for (const ch of channelList) {
      if (ch && typeof ch.id === 'string') {
        channelsById.set(ch.id, ch);
      }
    }

    const videosByChannelId = (bundle && bundle.videosByChannelId && typeof bundle.videosByChannelId === 'object')
      ? bundle.videosByChannelId
      : {};

    const countrySkippedSet = new Set(Array.isArray(opts.countrySkippedIds) ? opts.countrySkippedIds : []);
    const channelsToFetchSet = new Set();
    let playlistCalls = 0;
    const seenVideoIds = new Set();

    const records = searchResult.candidates.map(function (candidate) {
      const ch = channelsById.get(candidate.channelId) || {
        id: candidate.channelId,
        snippet: { title: candidate.searchTitle },
        statistics: {},
        meta: {}
      };
      const chRecord = channelsById.get(candidate.channelId);
      const rawVideos = Array.isArray(videosByChannelId[candidate.channelId])
        ? videosByChannelId[candidate.channelId]
        : [];
      const statsSkippedForCountry = countrySkippedSet.has(candidate.channelId);

      if (!sheetState.ids.has(candidate.channelId) && !channelsToFetchSet.has(candidate.channelId)) {
        channelsToFetchSet.add(candidate.channelId);
        if (chRecord) {
          const chCountryIso = normalizeChannelCountry(chRecord.snippet && chRecord.snippet.country);
          const uploadsId = chRecord.contentDetails && chRecord.contentDetails.relatedPlaylists && chRecord.contentDetails.relatedPlaylists.uploads;
          if (!statsSkippedForCountry && matchesCountryFilter(chCountryIso, cfg.country) && typeof uploadsId === 'string' && uploadsId.trim()) {
            playlistCalls += 1;
            const bounded = rawVideos.slice(0, cfg.recentVideosCount);
            bounded.forEach(function (v, idx) {
              const key = v && typeof v.id === 'string' && v.id ? v.id : candidate.channelId + '#' + idx;
              seenVideoIds.add(key);
            });
          }
        }
      }

      const metrics = computeChannelMetrics(ch, rawVideos, cfg, referenceDateIso, { statsSkippedForCountry });
      const evaluation = evaluateChannel(metrics, cfg, {
        youtubeSearch: opts.youtubeSearch,
        existingIds: sheetState.ids,
        isUncollapsedDuplicate: candidate.isUncollapsedDuplicate,
        statsSkippedForCountry
      });
      const rowBundle = buildSheetRow(
        Object.assign({}, metrics, {
          status: evaluation.status,
          reasons: evaluation.reasons,
          sourcePages: candidate.sourcePages,
          duplicateHits: candidate.duplicateHits
        }),
        { runId, ingestedAt }
      );

      return Object.assign({}, metrics, {
        entryKey: candidate.entryKey,
        sourcePages: candidate.sourcePages,
        firstSeenPage: candidate.firstSeenPage,
        duplicateHits: candidate.duplicateHits,
        isUncollapsedDuplicate: candidate.isUncollapsedDuplicate,
        status: evaluation.status,
        reasons: evaluation.reasons,
        checks: evaluation.checks,
        sheetRow: rowBundle
      });
    });

    const appendPlan = planSheetAppend(records, sheetState.ids, { runId, ingestedAt });
    const statusCounts = {
      included: 0,
      excluded: 0,
      review: 0,
      duplicate_sheet: 0
    };
    let formulaRiskChannels = 0;
    for (const r of records) {
      if (statusCounts[r.status] !== undefined) {
        statusCounts[r.status] += 1;
      }
      if (r.sheetRow.formulaRiskFields.length > 0) {
        formulaRiskChannels += 1;
      }
    }

    const quotaEstimate = estimateQuotaUnits({
      pagesRead: searchResult.pagesRead,
      uniqueChannels: channelsToFetchSet.size,
      playlistCalls,
      totalVideoIds: seenVideoIds.size
    });

    return {
      ok: true,
      config: cfg,
      referenceDateIso,
      runId,
      ingestedAt,
      existingSheetCount: sheetState.ids.size,
      existingSheetRows: sheetState,
      search: searchResult,
      records,
      appendPlan,
      counts: {
        pagesRead: searchResult.pagesRead,
        rawSearchHits: searchResult.rawCount,
        missingIdHits: searchResult.missingIdCount,
        duplicateSearchHits: searchResult.duplicateCount,
        cappedHits: searchResult.cappedCount,
        uniqueChannels: searchResult.uniqueCount,
        candidatesEvaluated: records.length,
        included: statusCounts.included,
        excluded: statusCounts.excluded,
        review: statusCounts.review,
        duplicateSheet: statusCounts.duplicate_sheet,
        formulaRiskChannels
      },
      quotaEstimate
    };
  }

  const ECONOMICS_DEFAULTS = Object.freeze({
    pilotFeeCents: 15000,
    fullEngagementCents: 45000,
    upgradeRemainingCents: 30000,
    maxVerifiedContacts: 100000,
    maxBatchCostCents: 100000000
  });

  function divideCentsHalfUp(totalCents, divisor) {
    const quotient = Math.floor(totalCents / divisor);
    const remainder = totalCents % divisor;
    const roundedCents = remainder * 2 >= divisor ? quotient + 1 : quotient;
    return {
      cents: roundedCents,
      exact: remainder === 0,
      underOneCent: totalCents > 0 && roundedCents === 0
    };
  }

  function formatCentsUsd(cents) {
    if (cents === null || cents === undefined || !Number.isSafeInteger(cents)) {
      return 'N/A';
    }
    const abs = Math.abs(cents);
    const dollars = Math.floor(abs / 100);
    const rem = abs % 100;
    return (cents < 0 ? '-$' : '$') + dollars.toLocaleString('en-US') + '.' + String(rem).padStart(2, '0');
  }

  function formatPerContactUsd(divisionResult) {
    if (!divisionResult || !Number.isSafeInteger(divisionResult.cents)) {
      return 'N/A';
    }
    if (divisionResult.underOneCent) {
      return '<$0.01';
    }
    return formatCentsUsd(divisionResult.cents);
  }

  function parseVerifiedContactsInput(rawInput, eligibleCount) {
    if (rawInput === null || rawInput === undefined || rawInput === '') {
      return { state: 'empty', value: null, error: null };
    }
    if (typeof rawInput === 'boolean') {
      return { state: 'invalid', value: null, error: 'Enter a whole number of verified contacts (digits only).' };
    }
    const trimmed = String(rawInput).trim();
    if (!trimmed) {
      return { state: 'empty', value: null, error: null };
    }
    if (eligibleCount === 0) {
      return {
        state: 'no_eligible',
        value: null,
        error: 'No eligible new channels remain in this batch (0 after filters and dedupe), so no denominator is available.'
      };
    }
    if (trimmed.startsWith('-')) {
      return { state: 'invalid_negative', value: null, error: 'Verified contacts cannot be negative. Enter a whole number from 1 to ' + eligibleCount + '.' };
    }
    if (trimmed.startsWith('+')) {
      return { state: 'invalid_format', value: null, error: 'Enter digits only for verified contacts (no plus sign, symbols, or commas).' };
    }
    if (/[eE]/.test(trimmed)) {
      return { state: 'invalid_scientific', value: null, error: 'Enter a plain whole number (no scientific notation).' };
    }
    if (trimmed.includes('.')) {
      return { state: 'invalid_fractional', value: null, error: 'Enter a whole number of verified contacts (no decimals).' };
    }
    if (/[^\d]/.test(trimmed)) {
      return { state: 'invalid_format', value: null, error: 'Enter digits only for verified contacts (no commas, symbols, or spaces).' };
    }
    const normalized = trimmed.replace(/^0+/, '') || '0';
    if (normalized === '0') {
      return { state: 'zero_verified', value: null, error: 'Zero verified contacts gives no denominator. Enter at least 1 to calculate unit cost.' };
    }
    if (normalized.length > 9) {
      return { state: 'invalid_too_large', value: null, error: 'Count is unreasonably large. Enter a whole number from 1 to ' + eligibleCount + '.' };
    }
    const count = Number(normalized);
    if (!Number.isSafeInteger(count) || count > ECONOMICS_DEFAULTS.maxVerifiedContacts) {
      return { state: 'invalid_too_large', value: null, error: 'Count is unreasonably large. Enter a whole number from 1 to ' + eligibleCount + '.' };
    }
    if (count > eligibleCount) {
      return {
        state: 'exceeds_eligible',
        value: null,
        error: 'Cannot exceed the ' + eligibleCount + ' eligible new ' + (eligibleCount === 1 ? 'channel' : 'channels') + ' in this batch.'
      };
    }
    return { state: 'valid', value: count, error: null };
  }

  function parseBatchCostUsdInput(rawInput) {
    if (rawInput === null || rawInput === undefined || rawInput === '') {
      return { state: 'empty', provided: false, cents: null, error: null };
    }
    if (typeof rawInput === 'boolean') {
      return { state: 'invalid', provided: true, cents: null, error: 'Enter a valid USD amount using digits and an optional decimal point.' };
    }
    const trimmed = String(rawInput).trim();
    if (!trimmed) {
      return { state: 'empty', provided: false, cents: null, error: null };
    }
    if (trimmed.startsWith('-')) {
      return { state: 'invalid_negative', provided: true, cents: null, error: 'Quoted third-party cost cannot be negative.' };
    }
    if (trimmed.startsWith('+')) {
      return { state: 'invalid_format', provided: true, cents: null, error: 'Enter numbers only without a plus sign (for example 25 or 25.50).' };
    }
    if (/[eE]/.test(trimmed)) {
      return { state: 'invalid_scientific', provided: true, cents: null, error: 'Enter a plain USD amount (no scientific notation).' };
    }
    if (trimmed.includes(',')) {
      return { state: 'invalid_comma', provided: true, cents: null, error: 'Enter digits and an optional decimal point only (no commas).' };
    }
    if (trimmed.includes('$')) {
      return { state: 'invalid_symbol', provided: true, cents: null, error: 'Enter numbers only without the $ sign.' };
    }
    const match = trimmed.match(/^(\d+)(?:\.(\d+))?$/);
    if (!match) {
      return { state: 'invalid_format', provided: true, cents: null, error: 'Enter a valid USD amount with digits and up to 2 decimal places.' };
    }
    const dollarsRaw = match[1].replace(/^0+/, '') || '0';
    const fracRaw = match[2] || '';
    if (fracRaw.length > 2) {
      return { state: 'invalid_precision', provided: true, cents: null, error: 'Enter at most 2 decimal places (whole cents).' };
    }
    if (dollarsRaw.length > 7) {
      return { state: 'invalid_too_large', provided: true, cents: null, error: 'Quoted batch cost is unreasonably large. Enter 1000000.00 or less.' };
    }
    const cents = Number(dollarsRaw) * 100 + Number(fracRaw.padEnd(2, '0'));
    if (!Number.isSafeInteger(cents) || cents > ECONOMICS_DEFAULTS.maxBatchCostCents) {
      return { state: 'invalid_too_large', provided: true, cents: null, error: 'Quoted batch cost is unreasonably large. Enter 1000000.00 or less.' };
    }
    return { state: 'valid', provided: true, cents, error: null };
  }

  function estimateVerifiedContactEconomics(input) {
    const opts = input && typeof input === 'object' ? input : {};
    const rawEligible = opts.eligibleChannelCount;
    const eligibleChannelCount = (typeof rawEligible === 'number' && Number.isInteger(rawEligible) && rawEligible >= 0)
      ? rawEligible
      : 0;

    const pilotFeeCents = ECONOMICS_DEFAULTS.pilotFeeCents;
    const fullEngagementCents = ECONOMICS_DEFAULTS.fullEngagementCents;
    const upgradeRemainingCents = ECONOMICS_DEFAULTS.upgradeRemainingCents;

    const costParsed = parseBatchCostUsdInput(opts.thirdPartyCostRaw);
    const verifiedParsed = parseVerifiedContactsInput(opts.verifiedContactsRaw, eligibleChannelCount);

    const base = {
      eligibleChannelCount,
      pilotFeeCents,
      pilotFeeFormatted: formatCentsUsd(pilotFeeCents),
      fullEngagementCents,
      fullEngagementFormatted: formatCentsUsd(fullEngagementCents),
      upgradeRemainingCents,
      upgradeRemainingFormatted: formatCentsUsd(upgradeRemainingCents),
      verifiedState: verifiedParsed.state,
      verifiedCount: null,
      verifiedError: verifiedParsed.error,
      impliedYieldPct: null,
      thirdPartyState: costParsed.state,
      thirdPartyProvided: costParsed.provided,
      thirdPartyBatchCents: null,
      thirdPartyBatchFormatted: null,
      thirdPartyError: costParsed.error,
      pilotPerContact: null,
      incrementalPerContact: null,
      combinedFirstBatchCents: null,
      combinedFirstBatchFormatted: null,
      combinedFirstBatchPerContact: null
    };

    if (eligibleChannelCount === 0) {
      return Object.assign({}, base, {
        status: 'no_eligible',
        canComputePilot: false,
        canComputeIncremental: false,
        verifiedError: null,
        summaryMessage: '0 eligible new channels remain after filters and dedupe. Unit cost is not calculated because there is no denominator.'
      });
    }

    if (verifiedParsed.state !== 'valid') {
      return Object.assign({}, base, {
        status: verifiedParsed.state === 'empty' ? 'awaiting_verified_count' : 'invalid_verified',
        canComputePilot: false,
        canComputeIncremental: false,
        summaryMessage: verifiedParsed.error || (costParsed.error
          ? 'Enter hypothetical verified contacts (1 to ' + eligibleChannelCount + ') and fix the quoted third-party cost.'
          : 'Enter hypothetical verified contacts (1 to ' + eligibleChannelCount + ') to calculate unit costs. No contact count or provider price is prefilled.')
      });
    }

    const verifiedCount = verifiedParsed.value;
    const impliedYieldPct = Number(((verifiedCount / eligibleChannelCount) * 100).toFixed(1));
    const pilotDiv = divideCentsHalfUp(pilotFeeCents, verifiedCount);
    const pilotPerContact = Object.assign({}, pilotDiv, { formatted: formatPerContactUsd(pilotDiv) });

    if (!costParsed.provided) {
      return Object.assign({}, base, {
        status: 'pilot_only',
        canComputePilot: true,
        canComputeIncremental: false,
        verifiedCount,
        impliedYieldPct,
        pilotPerContact,
        summaryMessage: 'Pilot share only (' + formatCentsUsd(pilotFeeCents) + ' one-time / ' + verifiedCount + ' = ' + pilotPerContact.formatted + ' per verified contact). Enter an optional vendor quote in USD to estimate incremental batch spend separately. Hypothetical contact rate: ' + impliedYieldPct.toFixed(1) + '% (' + verifiedCount + ' of ' + eligibleChannelCount + ').'
      });
    }

    if (costParsed.state !== 'valid') {
      return Object.assign({}, base, {
        status: 'invalid_cost',
        canComputePilot: true,
        canComputeIncremental: false,
        verifiedCount,
        impliedYieldPct,
        pilotPerContact,
        summaryMessage: 'Fix the quoted third-party cost to calculate incremental and combined first-batch figures. Pilot share (' + formatCentsUsd(pilotFeeCents) + ' / ' + verifiedCount + ' = ' + pilotPerContact.formatted + ') is shown separately.'
      });
    }

    const thirdPartyBatchCents = costParsed.cents;
    const incDiv = divideCentsHalfUp(thirdPartyBatchCents, verifiedCount);
    const incrementalPerContact = Object.assign({}, incDiv, { formatted: formatPerContactUsd(incDiv) });
    const combinedFirstBatchCents = pilotFeeCents + thirdPartyBatchCents;
    const combDiv = divideCentsHalfUp(combinedFirstBatchCents, verifiedCount);
    const combinedFirstBatchPerContact = Object.assign({}, combDiv, { formatted: formatPerContactUsd(combDiv) });

    return Object.assign({}, base, {
      status: 'complete',
      canComputePilot: true,
      canComputeIncremental: true,
      verifiedCount,
      impliedYieldPct,
      thirdPartyBatchCents,
      thirdPartyBatchFormatted: formatCentsUsd(thirdPartyBatchCents),
      pilotPerContact,
      incrementalPerContact,
      combinedFirstBatchCents,
      combinedFirstBatchFormatted: formatCentsUsd(combinedFirstBatchCents),
      combinedFirstBatchPerContact,
      summaryMessage: 'Combined first-batch outlay incl. one-time ' + formatCentsUsd(pilotFeeCents) + ' pilot: ' + formatCentsUsd(combinedFirstBatchCents) + ' / ' + verifiedCount + ' = ' + combinedFirstBatchPerContact.formatted + ' per verified contact. Incremental third-party spend (' + incrementalPerContact.formatted + ' per contact) is shown separately and is the only part tied to this batch quote; the $150.00 pilot is credited once toward $450.00 ($300.00 remaining if upgraded, not $450.00 extra). Hypothetical contact rate: ' + impliedYieldPct.toFixed(1) + '% (' + verifiedCount + ' of ' + eligibleChannelCount + '). Individual rounded lines may differ by $0.01.'
    });
  }

  return {
    REFERENCE_DATE_ISO,
    SHEET_COLUMNS,
    ERROR_LOG_COLUMNS,
    DEFAULT_CONFIG,
    ECONOMICS_DEFAULTS,
    normalizeCountryFilter,
    normalizeChannelCountry,
    matchesCountryFilter,
    validateConfig,
    isFormulaRisk,
    sanitizeSheetCell,
    escapeCsvCell,
    rowsToCsv,
    redactSecrets,
    normalizeExistingSheetIds,
    extractSearchChannelId,
    dedupeSearchItems,
    computeChannelMetrics,
    evaluateChannel,
    buildSheetRow,
    planSheetAppend,
    estimateQuotaUnits,
    formatCentsUsd,
    estimateVerifiedContactEconomics,
    formatErrorRecord,
    runPipelineFromFixtures
  };
});
