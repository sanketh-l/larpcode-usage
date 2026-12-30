import * as UI from '../core.js';
import * as Charts from '../charts.js';

const RANGE_LABELS = Object.freeze({
  all: 'All time',
  '30d': 'Last 30 days',
  '7d': 'Last 7 days',
  today: 'Today'
});

const TONE_CYCLE = ['clay', 'clay-mid', 'clay-light', 'clay-deep', 'indigo-soft', 'neutral'];
const OTHER_TONE = 'ink';
const TOKEN_KEYS = ['input', 'output', 'reasoning', 'cacheRead', 'cacheWrite'];
const SORT_OPTIONS = [
  { value: 'tokens', label: 'Tokens' },
  { value: 'responses', label: 'Responses' },
  { value: 'cache', label: 'Cache hit' },
  { value: 'speed', label: 'Speed' }
];

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function numOrNull(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function num(value, fallback = 0) {
  const n = numOrNull(value);
  return n === null ? fallback : n;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function clampPct(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

function idCompare(a, b) {
  const x = String(a ?? '');
  const y = String(b ?? '');
  return x < y ? -1 : x > y ? 1 : 0;
}

function rangeLabelOf(range) {
  return RANGE_LABELS[range] || 'Selected range';
}

function shareFraction(part, whole) {
  const p = numOrNull(part);
  const w = numOrNull(whole);
  return p !== null && w !== null && w > 0 ? p / w : null;
}

function fractionPct(fraction, digits = 1) {
  const f = numOrNull(fraction);
  return f === null ? '—' : UI.fmtPct(f * 100, digits);
}

function rateText(tps) {
  const n = numOrNull(tps);
  if (n === null) return '—';
  const rounded = Math.round(n * 10) / 10;
  return `${Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)} tok/s`;
}

function modelTotal(model) {
  return numOrNull(model && model.total) ?? numOrNull(model && model.tokens && model.tokens.total) ?? 0;
}

function sumTokenBuckets(mix) {
  if (!mix || typeof mix !== 'object') return 0;
  return TOKEN_KEYS.reduce((sum, key) => sum + Math.max(0, num(mix[key], 0)), 0);
}

function finishBadgeTone(finish, errors) {
  const key = String(finish ?? '').toLowerCase();
  if (key === 'error' || (!key && errors > 0)) return 'danger';
  if (key === 'length') return 'warn';
  if (key === 'stop') return 'good';
  return 'clay';
}

/* ------------------------------------------------------------------ */
/* Offline banner                                                      */
/* ------------------------------------------------------------------ */

function buildOfflineBanner(ctx) {
  const banner = document.createElement('div');
  banner.className = 'banner banner--warn';
  banner.setAttribute('role', 'status');
  banner.innerHTML = `${UI.icon('alert', 16)}<span>LarpCode source is offline — showing the saved ledger.</span><button type="button" class="link" data-open-settings>Open Settings</button>`;
  const btn = banner.querySelector('button');
  if (btn) btn.addEventListener('click', () => ctx.navigate('settings'));
  return banner;
}

/* ------------------------------------------------------------------ */
/* 1. Range summary ledger strip                                       */
/* ------------------------------------------------------------------ */

function statCell({ label, value, meta = '', title = '', tone = '' }) {
  let toneCls = '';
  if (tone === 'primary') toneCls = ' mo-stat--primary';
  else if (tone === 'alert') toneCls = ' mo-stat--alert';
  const titleAttr = title ? ` title="${UI.esc(title)}"` : '';
  const metaHtml = meta ? `<span class="stat__meta mo-stat__meta">${UI.esc(meta)}</span>` : '';
  return `
    <div class="stat mo-stat${toneCls}">
      <span class="stat__label">${UI.esc(label)}</span>
      <span class="stat__value mo-stat__value"${titleAttr}>${UI.esc(value)}</span>
      ${metaHtml}
    </div>`;
}

function buildStats(data, range, hitPct) {
  const totals = data.totals && typeof data.totals === 'object' ? data.totals : {};
  const rangeLabel = rangeLabelOf(range);
  const lowerRange = rangeLabel.toLowerCase();
  const totalTokens = numOrNull(totals.tokens && totals.tokens.total);
  const records = numOrNull(totals.records);
  const errors = numOrNull(totals.errors);
  const cost = numOrNull(totals.cost);
  const modelCount = Array.isArray(data.models) ? data.models.length : null;
  const cells = [];

  if (totalTokens !== null) {
    cells.push(statCell({
      label: 'Total tokens',
      value: UI.fmtTokens(totalTokens),
      meta: rangeLabel,
      title: `${UI.fmtTokensFull(totalTokens)} total tokens · ${rangeLabel}`,
      tone: 'primary'
    }));
  }

  if (records !== null) {
    cells.push(statCell({
      label: 'Responses',
      value: UI.fmtInt(records),
      meta: 'assistant responses',
      title: `${UI.fmtInt(records)} assistant ${UI.pluralize(records, 'response')} · ${rangeLabel}`
    }));
  }

  if (modelCount !== null) {
    cells.push(statCell({
      label: 'Models',
      value: UI.fmtInt(modelCount),
      meta: 'with usage in range',
      title: `${UI.fmtInt(modelCount)} ${UI.pluralize(modelCount, 'model')} with recorded usage · ${rangeLabel}`
    }));
  }

  if (errors !== null) {
    const errorCount = Math.max(0, Math.round(errors));
    let errorMeta = 'no responses in range';
    if (records !== null && records > 0) {
      errorMeta = `${UI.fmtPct((errorCount / records) * 100, 1)} of responses`;
    }
    cells.push(statCell({
      label: 'Error responses',
      value: UI.fmtInt(errorCount),
      meta: errorMeta,
      title: `${UI.fmtInt(errorCount)} error ${UI.pluralize(errorCount, 'response')} · ${lowerRange}`,
      tone: errorCount > 0 ? 'alert' : ''
    }));
  }

  if (cost !== null) {
    cells.push(statCell({
      label: 'Recorded cost',
      value: UI.fmtCost(cost),
      meta: 'reported by LarpCode',
      title: `${UI.fmtCost(cost)} recorded cost · ${rangeLabel}`
    }));
  }

  if (hitPct !== null) {
    cells.push(statCell({
      label: 'Cache hit rate',
      value: UI.fmtPct(hitPct, 1),
      meta: 'cache read / total tokens',
      title: `${UI.fmtPct(hitPct, 1)} cache hit rate · cache read tokens / total tokens`
    }));
  }

  if (!cells.length) return null;
  const strip = document.createElement('section');
  strip.className = 'stat-row mo-stats';
  strip.setAttribute('aria-label', `${rangeLabel} summary`);
  strip.innerHTML = cells.join('');
  return strip;
}

/* ------------------------------------------------------------------ */
/* 2. Token mix plate                                                  */
/* ------------------------------------------------------------------ */

function buildTokenMix(data, hitPct) {
  const totals = data.totals && typeof data.totals === 'object' ? data.totals : {};
  const tokenSource = data.tokenMix && typeof data.tokenMix === 'object' ? data.tokenMix : {};
  const totalTokens = numOrNull(totals.tokens && totals.tokens.total) ?? sumTokenBuckets(tokenSource);
  const sourceTokens = totals.tokens && typeof totals.tokens === 'object' ? totals.tokens : tokenSource;

  const metaParts = [];
  if (totalTokens > 0) metaParts.push(`${UI.fmtTokens(totalTokens)} tokens`);
  if (hitPct !== null) metaParts.push(`${UI.fmtPct(hitPct, 1)} cache hit`);

  const plate = document.createElement('section');
  plate.className = 'card mo-section mo-mix';
  plate.setAttribute('aria-labelledby', 'mo-mix-title');
  plate.innerHTML = `
    <div class="card__head mo-section-head">
      <h2 class="card__title" id="mo-mix-title">Token mix</h2>
      ${metaParts.length ? `<span class="mo-card-meta">${UI.esc(metaParts.join(' · '))}</span>` : ''}
    </div>
    <div class="mo-mix__chart mo-chart"></div>
    <p class="mo-mix__caption">Input + output + reasoning + cache read + cache write = total tokens. Cache reads dominate agentic coding sessions.</p>`;

  const host = plate.querySelector('.mo-mix__chart');
  if (host) {
    Charts.stackedBar(host, {
      segments: UI.splitTokenMix(sourceTokens),
      height: 14,
      showLegend: true,
      formatValue: (v) => UI.fmtTokens(v),
      ariaLabel: 'Token mix across the selected range'
    });
  }
  return plate;
}

/* ------------------------------------------------------------------ */
/* 3. Model register plates                                            */
/* ------------------------------------------------------------------ */

function sortModels(models, mode) {
  const copy = models.slice();
  const byTokens = (a, b) => (modelTotal(b) - modelTotal(a))
    || (num(b.records, 0) - num(a.records, 0))
    || idCompare(a.id, b.id);

  if (mode === 'responses') {
    return copy.sort((a, b) => (num(b.records, 0) - num(a.records, 0)) || byTokens(a, b));
  }
  if (mode === 'cache') {
    return copy.sort((a, b) => {
      const x = numOrNull(a.cacheHitRate);
      const y = numOrNull(b.cacheHitRate);
      if (x === null && y === null) return byTokens(a, b);
      if (x === null) return 1;
      if (y === null) return -1;
      return (y - x) || byTokens(a, b);
    });
  }
  if (mode === 'speed') {
    return copy.sort((a, b) => {
      const x = numOrNull(a.outputTps);
      const y = numOrNull(b.outputTps);
      if (x === null && y === null) return byTokens(a, b);
      if (x === null) return 1;
      if (y === null) return -1;
      return (y - x) || byTokens(a, b);
    });
  }
  return copy.sort(byTokens);
}

function buildModelCard(model, grandTotal, ctx) {
  const id = String(model.id ?? 'unknown');
  const provider = String(model.provider ?? 'unknown');
  const total = modelTotal(model);
  const share = numOrNull(model.share) ?? shareFraction(total, grandTotal);
  const sharePct = fractionPct(share, 1);

  const records = numOrNull(model.records);
  const sessions = numOrNull(model.sessions);
  const cost = numOrNull(model.cost);
  const firstAt = numOrNull(model.firstAt);
  const lastAt = numOrNull(model.lastAt);
  const cacheHit = numOrNull(model.cacheHitRate);
  const tps = numOrNull(model.outputTps);
  const avgDuration = numOrNull(model.avgDurationMs);
  const avgTtft = numOrNull(model.avgTtftMs);

  const facts = [
    {
      label: 'Responses',
      value: UI.fmtInt(records),
      title: records !== null ? `${UI.fmtInt(records)} ${UI.pluralize(records, 'response')}` : 'No response count'
    },
    {
      label: 'Sessions',
      value: UI.fmtInt(sessions),
      title: sessions !== null ? `${UI.fmtInt(sessions)} ${UI.pluralize(sessions, 'session')}` : 'No session count'
    },
    {
      label: 'Avg duration',
      value: UI.fmtMs(avgDuration),
      title: avgDuration !== null ? `Average response duration ${UI.fmtMs(avgDuration)}` : 'No duration data'
    },
    {
      label: 'Avg TTFT',
      value: UI.fmtMs(avgTtft),
      title: avgTtft !== null ? `Average time to first token ${UI.fmtMs(avgTtft)}` : 'No time-to-first-token data'
    },
    {
      label: 'Output speed',
      value: rateText(tps),
      title: tps !== null ? `${rateText(tps)} · (output + reasoning tokens) / positive response duration` : 'No positive-duration responses'
    },
    {
      label: 'Cache hit',
      value: cacheHit !== null ? UI.fmtPct(cacheHit * 100, 1) : '—',
      title: cacheHit !== null ? `${UI.fmtPct(cacheHit * 100, 1)} of this model's tokens were read from cache` : 'No token usage'
    }
  ];

  const factsHtml = facts.map((fact) => `
    <div class="mo-fact">
      <dt class="mo-fact__label">${UI.esc(fact.label)}</dt>
      <dd class="mo-fact__value" title="${UI.esc(fact.title)}">${UI.esc(fact.value)}</dd>
    </div>`).join('');

  const variants = asArray(model.variants).filter((v) => v && typeof v === 'object');
  let variantsHtml = '';
  if (variants.length) {
    const bars = variants.map((v) => {
      const vName = String(v.variant ?? 'default');
      const vTotal = num(v.total, 0);
      const vRecords = numOrNull(v.records);
      const vShare = numOrNull(v.share) ?? shareFraction(vTotal, total);
      const vSharePct = fractionPct(vShare, 1);
      const vWidth = clampPct(vShare === null ? 0 : vShare * 100);
      const tip = `${id} · variant ${vName} · ${UI.fmtTokensFull(vTotal)} tokens (${vSharePct} of model tokens)${vRecords !== null ? ` across ${UI.fmtInt(vRecords)} ${UI.pluralize(vRecords, 'response')}` : ''}`;
      return `
        <li class="mo-agent mo-model__vbar" title="${UI.esc(tip)}">
          <div class="mo-agent__row">
            <span class="mo-agent__name">${UI.esc(vName)}</span>
            <span class="mo-agent__tokenline">
              <span class="mo-agent__tokenval num">${UI.esc(UI.fmtTokens(vTotal))}</span>
              <span class="mo-agent__share num">${UI.esc(vSharePct)}</span>
            </span>
          </div>
          <div class="meter mo-agent__meter" role="img" aria-label="${UI.esc(`${vName} variant: ${vSharePct} of ${id} tokens`)}">
            <span class="meter__fill" style="width:${vWidth.toFixed(2)}%" aria-hidden="true"></span>
          </div>
        </li>`;
    }).join('');
    variantsHtml = `
      <div class="mo-model__variants">
        <div class="mo-model__variants-head">
          <span class="mo-label">Variants</span>
          <span class="mo-model__variants-meta">${UI.esc(`${UI.fmtInt(variants.length)} ${UI.pluralize(variants.length, 'variant')} · by tokens`)}</span>
        </div>
        <ul class="mo-model__vlist">${bars}</ul>
      </div>`;
  }

  const firstDate = firstAt !== null ? UI.fmtDateShort(firstAt) : '—';
  const lastDate = lastAt !== null ? UI.fmtDateShort(lastAt) : '—';
  const firstFull = firstAt !== null ? `${UI.fmtDate(firstAt)} ${UI.fmtTime(firstAt)}` : '—';
  const lastFull = lastAt !== null ? `${UI.fmtDate(lastAt)} ${UI.fmtTime(lastAt)}` : '—';
  const seenTitle = `First seen ${firstFull} · Last seen ${lastFull}`;
  const costText = cost !== null ? UI.fmtCost(cost) : '—';
  const costTitle = `Recorded cost ${costText}`;

  const card = document.createElement('article');
  card.className = 'mo-model';
  card.dataset.modelId = id;
  card.innerHTML = `
    <header class="mo-model__head">
      <div class="mo-model__identity">
        <h3 class="mo-model__label">${UI.esc(id)}</h3>
        <p class="mo-model__meta">
          <span class="mo-model__id">${UI.esc(id)}</span>
          <span class="mo-model__dot" aria-hidden="true">·</span>
          <span class="mo-model__provider" title="${UI.esc(`Provider: ${provider}`)}">${UI.esc(provider)}</span>
          ${variants.length ? `<span class="mo-model__dot" aria-hidden="true">·</span><span class="mo-model__variantnum">${UI.esc(`${UI.fmtInt(variants.length)} ${UI.pluralize(variants.length, 'variant')}`)}</span>` : ''}
        </p>
      </div>
      <div class="mo-model__figure">
        <span class="mo-model__share" title="${UI.esc(`${sharePct} of range tokens`)}"><span class="mo-share__pct">${UI.esc(sharePct)}</span></span>
        <span class="mo-model__total" title="${UI.esc(`${UI.fmtTokensFull(total)} tokens`)}">
          <span class="mo-model__tokens num">${UI.esc(UI.fmtTokens(total))}</span>
          <span class="mo-model__unit">tokens</span>
        </span>
      </div>
    </header>

    <div class="mo-model__mix">
      <div class="mo-model__mix-head">
        <span class="mo-label">Token mix</span>
        <span class="mo-model__mix-meta">${UI.esc(`${UI.fmtInt(records ?? 0)} ${UI.pluralize(records ?? 0, 'response')}`)}</span>
      </div>
      <div class="mo-model__mixbar"></div>
    </div>

    <dl class="mo-model__facts">${factsHtml}</dl>

    ${variantsHtml}

    <footer class="mo-model__foot">
      <div class="mo-model__metas">
        <span class="mo-model__seen" title="${UI.esc(seenTitle)}">
          <span class="mo-label">First seen</span>
          <span class="mo-model__seen-val num">${UI.esc(firstDate)}</span>
          <span class="mo-model__arrow" aria-hidden="true">→</span>
          <span class="mo-label">Last seen</span>
          <span class="mo-model__seen-val num">${UI.esc(lastDate)}</span>
        </span>
        <span class="mo-model__cost" title="${UI.esc(costTitle)}">
          <span class="mo-label">Cost</span>
          <span class="mo-model__cost-val num">${UI.esc(costText)}</span>
        </span>
      </div>
      <button type="button" class="mo-model__open" aria-label="${UI.esc(`View ${id} responses in Records`)}">
        <span>View responses</span>
        <span class="mo-model__arrow" aria-hidden="true">→</span>
      </button>
    </footer>`;

  const mixHost = card.querySelector('.mo-model__mixbar');
  if (mixHost) {
    const buckets = model.tokens && typeof model.tokens === 'object' ? model.tokens : {};
    Charts.stackedBar(mixHost, {
      segments: UI.splitTokenMix(buckets),
      height: 10,
      showLegend: true,
      formatValue: (v) => UI.fmtTokens(v),
      ariaLabel: `${id} token mix`
    });
  }

  const openBtn = card.querySelector('.mo-model__open');
  if (openBtn) {
    openBtn.addEventListener('click', () => {
      if (ctx && typeof ctx.navigate === 'function') ctx.navigate('records', { model: id });
    });
  }
  return card;
}

function buildModelsSection(data, ctx, range) {
  const raw = asArray(data.models).filter((m) => m && typeof m === 'object');
  const rangeLabel = rangeLabelOf(range);
  const section = document.createElement('section');
  section.className = 'mo-models';
  section.setAttribute('aria-labelledby', 'mo-models-title');

  if (!raw.length) {
    section.innerHTML = `
      <div class="section-head mo-models__head">
        <div class="mo-models__heading">
          <h2 class="mo-section-title" id="mo-models-title">Model register</h2>
          <p class="mo-models__sub">${UI.esc(`${rangeLabel} · no models`)}</p>
        </div>
      </div>`;
    const options = {
      icon: 'models',
      title: 'No model usage in this range',
      message: `No assistant responses with model metadata were recorded for ${rangeLabel.toLowerCase()}. Widen the range or sync your LarpCode source to see model usage.`
    };
    if (range !== 'all' && typeof ctx.setRange === 'function') {
      options.actionLabel = 'Show all time';
      options.onAction = () => ctx.setRange('all');
    }
    const empty = UI.emptyState(options);
    empty.classList.add('mo-models__empty');
    section.appendChild(empty);
    return section;
  }

  const grandTotal = numOrNull(data.totals && data.totals.tokens && data.totals.tokens.total)
    ?? numOrNull(data.totals && data.totals.total)
    ?? 0;
  const sorted = sortModels(raw, 'tokens');
  const count = sorted.length;

  section.innerHTML = `
    <div class="section-head mo-models__head">
      <div class="mo-models__heading">
        <h2 class="mo-section-title" id="mo-models-title">Model register</h2>
        <p class="mo-models__sub">${UI.esc(`${UI.fmtInt(count)} ${UI.pluralize(count, 'model')} · ${rangeLabel} · ${UI.fmtTokens(grandTotal)} tokens`)}</p>
      </div>
      <div class="mo-sort">
        <label class="mo-sort__label" for="mo-sort">Sort by</label>
        <select class="select select--sm mo-sort__select" id="mo-sort" aria-controls="mo-model-grid"></select>
      </div>
    </div>
    <div class="mo-model-grid${count === 1 ? ' mo-model-grid--single' : ''}" id="mo-model-grid" data-sort="tokens"></div>`;

  const grid = section.querySelector('.mo-model-grid');
  const select = section.querySelector('.mo-sort__select');
  const sortWrap = section.querySelector('.mo-sort');
  if (!grid || !select || !sortWrap) return section;

  const status = document.createElement('span');
  status.className = 'sr-only';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.textContent = 'Sorted by Tokens';
  sortWrap.appendChild(status);

  const cards = new Map();
  for (const model of sorted) {
    const card = buildModelCard(model, grandTotal, ctx);
    cards.set(model, card);
    grid.appendChild(card);
  }

  for (const option of SORT_OPTIONS) {
    const opt = document.createElement('option');
    opt.value = option.value;
    opt.textContent = option.label;
    select.appendChild(opt);
  }
  select.value = 'tokens';

  select.addEventListener('change', () => {
    const option = SORT_OPTIONS.find((o) => o.value === select.value) || SORT_OPTIONS[0];
    const ordered = sortModels(raw, option.value);
    const frag = document.createDocumentFragment();
    for (const model of ordered) {
      const card = cards.get(model);
      if (card) frag.appendChild(card);
    }
    grid.appendChild(frag);
    grid.dataset.sort = option.value;
    status.textContent = `Sorted by ${option.label}`;
  });

  return section;
}

/* ------------------------------------------------------------------ */
/* 4. Lower plates — agents, variants, finishes                        */
/* ------------------------------------------------------------------ */

function buildAgentPlate(data, grandTotal) {
  const rows = asArray(data.byAgent).filter((a) => a && typeof a === 'object');
  const plate = document.createElement('section');
  plate.className = 'card mo-section mo-agent-card';
  plate.setAttribute('aria-labelledby', 'mo-agent-title');

  const count = rows.length;
  const meta = count ? `${UI.fmtInt(count)} ${UI.pluralize(count, 'agent')}` : 'No agents in range';
  let bodyHtml;
  if (!count) {
    bodyHtml = '<p class="mo-empty">No agent usage in this range.</p>';
  } else {
    const items = rows.map((a) => {
      const agent = String(a.agent ?? 'unknown');
      const total = numOrNull(a.total) ?? numOrNull(a.tokens && a.tokens.total) ?? 0;
      const share = numOrNull(a.share) ?? shareFraction(total, grandTotal);
      const sharePct = fractionPct(share, 1);
      const shareWidth = clampPct(share === null ? 0 : share * 100);
      const records = numOrNull(a.records);
      const sessions = numOrNull(a.sessions);
      const errorsVal = numOrNull(a.errors);
      const errorCount = errorsVal !== null ? Math.max(0, Math.round(errorsVal)) : 0;
      const errorsClass = errorCount > 0 ? ' mo-agent__alert' : '';
      const errorsTitle = `${UI.fmtInt(errorCount)} ${UI.pluralize(errorCount, 'error')} responses`;
      return `
        <li class="mo-agent" title="${UI.esc(`${agent} · ${UI.fmtTokensFull(total)} tokens (${sharePct} of range tokens)`)}">
          <div class="mo-agent__row">
            <span class="mo-agent__name">${UI.esc(agent)}</span>
            <span class="mo-agent__tokenline">
              <span class="mo-agent__tokenval num">${UI.esc(UI.fmtTokens(total))}</span>
              <span class="mo-agent__share num">${UI.esc(sharePct)}</span>
            </span>
          </div>
          <div class="meter mo-agent__meter" role="img" aria-label="${UI.esc(`${agent}: ${sharePct} of range tokens`)}">
            <span class="meter__fill" style="width:${shareWidth.toFixed(2)}%" aria-hidden="true"></span>
          </div>
          <dl class="mo-agent__stats">
            <div class="mo-agent__stat"><dt class="mo-label">Responses</dt><dd class="mo-agent__statval num">${UI.esc(UI.fmtInt(records))}</dd></div>
            <div class="mo-agent__stat"><dt class="mo-label">Sessions</dt><dd class="mo-agent__statval num">${UI.esc(UI.fmtInt(sessions))}</dd></div>
            <div class="mo-agent__stat"><dt class="mo-label">Avg duration</dt><dd class="mo-agent__statval num">${UI.esc(UI.fmtMs(a.avgDurationMs))}</dd></div>
            <div class="mo-agent__stat"><dt class="mo-label">Avg TTFT</dt><dd class="mo-agent__statval num">${UI.esc(UI.fmtMs(a.avgTtftMs))}</dd></div>
            <div class="mo-agent__stat"><dt class="mo-label">Output tok/s</dt><dd class="mo-agent__statval num">${UI.esc(rateText(a.outputTps))}</dd></div>
            <div class="mo-agent__stat" title="${UI.esc(errorsTitle)}"><dt class="mo-label">Errors</dt><dd class="mo-agent__statval num${errorsClass}">${UI.esc(UI.fmtInt(errorCount))}</dd></div>
          </dl>
        </li>`;
    }).join('');
    bodyHtml = `<ul class="mo-agents__list">${items}</ul>`;
  }

  plate.innerHTML = `
    <div class="card__head mo-section-head">
      <h2 class="card__title" id="mo-agent-title">By agent</h2>
      <span class="mo-card-meta">${UI.esc(meta)}</span>
    </div>
    ${bodyHtml}`;
  return plate;
}

function buildVariantPlate(data, grandTotal) {
  const rows = asArray(data.byVariant).filter((v) => v && typeof v === 'object');
  const plate = document.createElement('section');
  plate.className = 'card mo-section mo-variant-card';
  plate.setAttribute('aria-labelledby', 'mo-variant-title');

  const count = rows.length;
  const meta = count ? `${UI.fmtInt(count)} ${UI.pluralize(count, 'variant')} · by tokens` : 'No variants in range';
  let bodyHtml;
  if (!count) {
    bodyHtml = '<p class="mo-empty">No model variant usage in this range.</p>';
  } else {
    const items = rows.map((v) => {
      const modelId = String(v.id ?? 'unknown');
      const variant = String(v.variant ?? 'default');
      const total = num(v.total, 0);
      const records = numOrNull(v.records);
      const share = numOrNull(v.share) ?? shareFraction(total, grandTotal);
      const sharePct = fractionPct(share, 1);
      const shareWidth = clampPct(share === null ? 0 : share * 100);
      const tip = `${modelId} · variant ${variant} · ${UI.fmtTokensFull(total)} tokens (${sharePct} of range tokens)${records !== null ? ` across ${UI.fmtInt(records)} ${UI.pluralize(records, 'response')}` : ''}`;
      return `
        <li class="mo-variant" title="${UI.esc(tip)}">
          <div class="mo-variant__head">
            <span class="mo-variant__name">${UI.esc(variant)}</span>
            <span class="mo-variant__model">${UI.esc(modelId)}</span>
          </div>
          <span class="mo-variant__nums">
            <span class="mo-variant__num num">${UI.esc(UI.fmtTokens(total))}</span>
            <span class="mo-variant__sep" aria-hidden="true">·</span>
            <span class="mo-variant__num num">${UI.esc(sharePct)}</span>
          </span>
          <div class="mo-variant__meterrow">
            <div class="meter mo-variant__meter" role="img" aria-label="${UI.esc(`${modelId} ${variant}: ${sharePct} of range tokens`)}">
              <span class="meter__fill" style="width:${shareWidth.toFixed(2)}%" aria-hidden="true"></span>
            </div>
            ${records !== null ? `<span class="mo-variant__rec num">${UI.esc(`${UI.fmtInt(records)} resp.`)}</span>` : ''}
          </div>
        </li>`;
    }).join('');
    bodyHtml = `<ul class="mo-variants__list">${items}</ul>`;
  }

  plate.innerHTML = `
    <div class="card__head mo-section-head">
      <h2 class="card__title" id="mo-variant-title">By variant</h2>
      <span class="mo-card-meta">${UI.esc(meta)}</span>
    </div>
    ${bodyHtml}`;
  return plate;
}

function buildFinishPlate(data) {
  const rows = asArray(data.finishReasons).filter((f) => f && typeof f === 'object');
  const plate = document.createElement('section');
  plate.className = 'card mo-section mo-finish';
  plate.setAttribute('aria-labelledby', 'mo-finish-title');

  const count = rows.length;
  const errorFinishes = rows.filter((f) => num(f.errors, 0) > 0 || String(f.finish ?? '').toLowerCase() === 'error').length;
  let meta = 'No finishes in range';
  if (count) {
    meta = `${UI.fmtInt(count)} ${UI.pluralize(count, 'finish reason')}`;
    if (errorFinishes > 0) meta += ` · ${UI.fmtInt(errorFinishes)} with errors`;
  }

  let bodyHtml;
  if (!count) {
    bodyHtml = '<p class="mo-empty">No finish reasons recorded in this range.</p>';
  } else {
    const totalResponses = rows.reduce((sum, f) => sum + Math.max(0, num(f.count, 0)), 0);
    const totalTokens = rows.reduce((sum, f) => sum + Math.max(0, num(f.total, 0)), 0);
    const body = rows.map((f) => {
      const finish = String(f.finish ?? 'unknown');
      const responses = Math.max(0, num(f.count, 0));
      const tokens = Math.max(0, num(f.total, 0));
      const errors = Math.max(0, Math.round(num(f.errors, 0)));
      const share = shareFraction(responses, totalResponses);
      const sharePct = fractionPct(share, 1);
      const tone = finishBadgeTone(finish, errors);
      const tip = `${finish} · ${UI.fmtInt(responses)} ${UI.pluralize(responses, 'response')} · ${UI.fmtInt(errors)} ${UI.pluralize(errors, 'error')} · ${UI.fmtTokensFull(tokens)} tokens`;
      return `
        <tr title="${UI.esc(tip)}">
          <td class="mo-finish__reason"><span class="badge badge--${tone}">${UI.esc(finish)}</span></td>
          <td class="num">${UI.esc(UI.fmtInt(responses))}</td>
          <td class="num">${UI.esc(sharePct)}</td>
          <td class="num">${UI.esc(UI.fmtTokens(tokens))}</td>
          <td class="num${errors > 0 ? ' mo-finish__errors' : ''}">${UI.esc(UI.fmtInt(errors))}</td>
        </tr>`;
    }).join('');
    bodyHtml = `
      <div class="table-wrap mo-finish__wrap">
        <table class="table mo-finish-table" aria-label="Finish reasons">
          <thead>
            <tr>
              <th scope="col">Finish</th>
              <th scope="col" class="num">Responses</th>
              <th scope="col" class="num">Share</th>
              <th scope="col" class="num">Tokens</th>
              <th scope="col" class="num">Errors</th>
            </tr>
          </thead>
          <tbody>${body}</tbody>
          <tfoot>
            <tr class="mo-finish__total">
              <td>Total</td>
              <td class="num">${UI.esc(UI.fmtInt(totalResponses))}</td>
              <td class="num">100.0%</td>
              <td class="num">${UI.esc(UI.fmtTokens(totalTokens))}</td>
              <td class="num"></td>
            </tr>
          </tfoot>
        </table>
      </div>`;
  }

  plate.innerHTML = `
    <div class="card__head mo-section-head">
      <h2 class="card__title" id="mo-finish-title">Finish reasons</h2>
      <span class="mo-card-meta">${UI.esc(meta)}</span>
    </div>
    ${bodyHtml}`;
  return plate;
}

function buildSplit(data, grandTotal, hitPct) {
  const wrap = document.createElement('div');
  wrap.className = 'mo-split';
  wrap.appendChild(buildAgentPlate(data, grandTotal));

  const side = document.createElement('div');
  side.className = 'mo-side';
  side.appendChild(buildTokenMix(data, hitPct));
  side.appendChild(buildVariantPlate(data, grandTotal));
  wrap.appendChild(side);
  return wrap;
}

/* ------------------------------------------------------------------ */
/* 5. Daily by model                                                   */
/* ------------------------------------------------------------------ */

function buildDailyPlate(data, range, models, grandTotal) {
  const rangeLabel = rangeLabelOf(range);
  const daily = asArray(data.dailyByModel)
    .filter((d) => d && typeof d === 'object')
    .slice()
    .sort((a, b) => String(a.date ?? '').localeCompare(String(b.date ?? '')));

  const hasUsage = daily.some((d) => (numOrNull(d.total) ?? 0) > 0);
  const plate = document.createElement('section');
  plate.className = 'card mo-section mo-daily';
  plate.setAttribute('aria-labelledby', 'mo-daily-title');

  let metaText = rangeLabel;
  if (hasUsage) {
    const activeDays = daily.filter((d) => (numOrNull(d.total) ?? 0) > 0).length;
    metaText = `${UI.fmtInt(activeDays)} active ${UI.pluralize(activeDays, 'day')} · ${rangeLabel}`;
  }
  plate.innerHTML = `
    <div class="card__head mo-section-head">
      <h2 class="card__title" id="mo-daily-title">Daily by model</h2>
      <span class="mo-card-meta">${UI.esc(metaText)}</span>
    </div>`;

  if (!hasUsage) {
    const empty = document.createElement('p');
    empty.className = 'mo-empty mo-daily__empty';
    empty.textContent = 'No daily model usage in this range';
    plate.appendChild(empty);
    return plate;
  }

  const topModels = models
    .slice()
    .sort((a, b) => (modelTotal(b) - modelTotal(a)) || idCompare(a.id, b.id))
    .slice(0, 6);
  const toneById = new Map();
  topModels.forEach((m, i) => {
    toneById.set(String(m.id ?? 'unknown'), TONE_CYCLE[i % TONE_CYCLE.length]);
  });
  const topIds = new Set(toneById.keys());

  let otherTotal = 0;
  for (const day of daily) {
    const byModel = day.byModel && typeof day.byModel === 'object' ? day.byModel : {};
    for (const [modelId, rawValue] of Object.entries(byModel)) {
      if (topIds.has(modelId)) continue;
      otherTotal += Math.max(0, num(rawValue, 0));
    }
  }

  const host = document.createElement('div');
  host.className = 'mo-daily__chart mo-chart';
  plate.appendChild(host);

  const items = daily.map((day, index) => {
    const date = String(day.date ?? '');
    const byModel = day.byModel && typeof day.byModel === 'object' ? day.byModel : {};
    let total = numOrNull(day.total);
    if (total === null) {
      total = Object.values(byModel).reduce((sum, v) => sum + Math.max(0, num(v, 0)), 0);
    }
    total = Math.max(0, total);

    const segments = [];
    const parts = [];

    for (const model of topModels) {
      const modelId = String(model.id ?? 'unknown');
      const value = Math.max(0, num(byModel[modelId], 0));
      if (value > 0) {
        segments.push({ value, tone: toneById.get(modelId) || 'clay' });
        parts.push({ id: modelId, value });
      }
    }

    let other = 0;
    for (const [modelId, rawValue] of Object.entries(byModel)) {
      if (topIds.has(modelId)) continue;
      other += Math.max(0, num(rawValue, 0));
    }
    if (other > 0) {
      segments.push({ value: other, tone: OTHER_TONE });
      parts.push({ id: 'Other models', value: other });
    }

    parts.sort((a, b) => (b.value - a.value) || idCompare(a.id, b.id));
    const dateLabel = date ? UI.formatDateKey(date, { weekday: true, year: true }) : 'Unknown date';
    const totalText = total > 0 ? `${UI.fmtTokensFull(total)} tokens` : 'no tokens';
    const breakdown = parts.length
      ? parts.map((p) => `${p.id}: ${UI.fmtTokens(p.value)}`).join(' · ')
      : 'no model breakdown';
    return {
      key: date || String(index),
      label: date ? UI.fmtDateShort(date) : '—',
      value: total,
      segments,
      title: `${dateLabel} · ${totalText} · ${breakdown}`
    };
  });

  Charts.columnChart(host, {
    items,
    height: 190,
    formatValue: (v) => UI.fmtTokens(v),
    ariaLabel: 'Daily tokens stacked by model'
  });

  const legend = document.createElement('div');
  legend.className = 'legend mo-legend';
  legend.setAttribute('role', 'list');
  legend.setAttribute('aria-label', 'Daily chart legend');

  const addLegendItem = (tone, name, title) => {
    const item = document.createElement('span');
    item.className = 'legend__item mo-legend__item';
    item.setAttribute('role', 'listitem');
    item.title = title;
    const swatch = document.createElement('span');
    swatch.className = `legend__swatch mo-swatch mo-swatch--${tone}`;
    swatch.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.className = 'legend__label mo-legend__name';
    label.textContent = name;
    item.append(swatch, label);
    legend.appendChild(item);
  };

  for (const model of topModels) {
    const modelId = String(model.id ?? 'unknown');
    const total = modelTotal(model);
    if (total <= 0) continue;
    const share = numOrNull(model.share) ?? shareFraction(total, grandTotal);
    const sharePct = fractionPct(share, 1);
    addLegendItem(
      toneById.get(modelId) || 'clay',
      modelId,
      `${modelId} · ${UI.fmtTokensFull(total)} tokens (${sharePct} of range tokens)`
    );
  }
  if (otherTotal > 0) {
    const sharePct = fractionPct(shareFraction(otherTotal, grandTotal), 1);
    addLegendItem(
      OTHER_TONE,
      'Other models',
      `Other models · ${UI.fmtTokensFull(otherTotal)} tokens (${sharePct} of range tokens)`
    );
  }

  if (legend.childElementCount) plate.appendChild(legend);
  return plate;
}

/* ------------------------------------------------------------------ */
/* Root + page render                                                  */
/* ------------------------------------------------------------------ */

function buildRoot(data, ctx, range) {
  const root = document.createElement('div');
  root.className = 'page-stack';
  root.dataset.page = 'models';

  const status = typeof ctx.getStatus === 'function' ? ctx.getStatus() : null;
  if (status && status.source && status.source.readable === false && status.source.syncing !== true) {
    root.appendChild(buildOfflineBanner(ctx));
  }

  const totals = data.totals && typeof data.totals === 'object' ? data.totals : {};
  const tokenMix = data.tokenMix && typeof data.tokenMix === 'object'
    ? data.tokenMix
    : (totals.tokens && typeof totals.tokens === 'object' ? totals.tokens : null);
  const cacheRead = tokenMix && numOrNull(tokenMix.cacheRead) !== null
    ? Math.max(0, num(tokenMix.cacheRead))
    : null;
  const mixTotal = tokenMix ? sumTokenBuckets(tokenMix) : 0;
  const hitPct = cacheRead !== null && mixTotal > 0 ? (cacheRead / mixTotal) * 100 : null;
  const grandTotal = numOrNull(totals.tokens && totals.tokens.total) ?? numOrNull(totals.total) ?? mixTotal;
  const models = asArray(data.models).filter((m) => m && typeof m === 'object');

  const stats = buildStats(data, range, hitPct);
  if (stats) root.appendChild(stats);
  root.appendChild(buildModelsSection(data, ctx, range));

  const figures = document.createElement('div');
  figures.className = 'mo-figures';
  figures.appendChild(buildDailyPlate(data, range, models, grandTotal));
  figures.appendChild(buildFinishPlate(data));
  root.appendChild(figures);

  root.appendChild(buildSplit(data, grandTotal, hitPct));
  return root;
}

export async function render(container, ctx) {
  ctx.setActions(UI.rangeSegment(ctx));
  const range = typeof ctx.getRange === 'function' ? ctx.getRange() : 'all';

  const loading = document.createElement('div');
  loading.className = 'page-stack';
  loading.dataset.page = 'models';
  loading.appendChild(UI.skeleton('dashboard'));
  container.replaceChildren(loading);

  let data;
  try {
    data = await ctx.api(`/api/models?range=${encodeURIComponent(range)}`, { signal: ctx.signal });
  } catch (err) {
    if (!ctx.isCurrent() || (err && err.name === 'AbortError')) return;
    throw err;
  }
  if (!ctx.isCurrent()) return;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Models response was empty.');
  }

  container.replaceChildren(buildRoot(data, ctx, range));
}
