(() => {
  'use strict';

  const DATA = window.DASHBOARD_DATA;
  const params = new URLSearchParams(location.search);
  const company = DATA.companies.find((item) => item.slug === (params.get('empresa') || '').toLowerCase()) || null;
  const bonds = company ? DATA.bonds.filter((bond) => bond.company === company.slug) : [];

  const GROUPS = ['DI+', '%DI', 'IPCA+', 'IGP-M+', 'DOLAR+', 'PREFIXADO', 'Outros'];
  const GROUP_LABEL = { 'DI+': 'DI+', '%DI': '% do DI', 'IPCA+': 'IPCA+', 'IGP-M+': 'IGP-M+', 'DOLAR+': 'Dólar+', PREFIXADO: 'Prefixado', Outros: 'Outros' };
  const GROUP_COLOR = { 'DI+': '#18a9c8', '%DI': '#4f8fd6', 'IPCA+': '#0d4161', 'IGP-M+': '#7a5cc2', 'DOLAR+': '#c27a2c', PREFIXADO: '#2f9b6a', Outros: '#8ba3af' };

  const fmtBRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 2 });
  const fmtDate = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC' });
  const fmtNumber = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const isNum = Number.isFinite;

  const firstWithHistory = bonds.find((bond) => (DATA.live[bond.ticker]?.history || []).some((p) => isNum(p.indicativePU)));
  const state = { selected: (firstWithHistory || bonds[0])?.ticker, period: 6, imported: loadImported(), collapsed: new Set() };

  // ---------- formatação ----------
  function formatCompact(value) {
    if (!isNum(value)) return '—';
    if (value >= 1e9) return `R$ ${(value / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} bi`;
    if (value >= 1e6) return `R$ ${(value / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
    return fmtBRL.format(value);
  }
  function formatDate(iso) { return iso ? fmtDate.format(new Date(`${iso}T00:00:00Z`)) : '—'; }
  function pct(value, digits = 2) { return isNum(value) ? `${value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}%` : '—'; }
  function discountOf(bond) { return isNum(bond.indicativePU) && isNum(bond.parPU) && bond.parPU !== 0 ? (1 - bond.indicativePU / bond.parPU) * 100 : null; }
  function formatPU(value) { return isNum(value) ? fmtBRL.format(value) : '—'; }
  function num(value) { return isNum(value) ? fmtNumber.format(value) : '—'; }
  function esc(value) { return String(value ?? '—').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function rateLabel(group, value) {
    if (!isNum(value)) return '—';
    switch (group) {
      case 'DI+': return `DI + ${pct(value)}`;
      case '%DI': return `${pct(value)} do DI`;
      case 'IPCA+': return `IPCA + ${pct(value)}`;
      case 'IGP-M+': return `IGP-M + ${pct(value)}`;
      case 'DOLAR+': return `Dólar + ${pct(value)}`;
      default: return pct(value);
    }
  }
  function deltaOf(bond) { return isNum(bond.indicativeRate) && isNum(bond.issueRate) ? bond.indicativeRate - bond.issueRate : null; }
  function deltaText(delta, suffix = '') {
    if (!isNum(delta)) return '—';
    return `${delta >= 0 ? '+' : '−'}${pct(Math.abs(delta))}${suffix}`;
  }
  function refMark(bond, field) {
    if (field === 'price' && bond.priceSource === 'carteira') return '<span class="ref-mark" title="Valor da planilha de referência">*</span>';
    if (field === 'rate' && bond.rateSource === 'carteira') return '<span class="ref-mark" title="Valor da planilha de referência">*</span>';
    return '';
  }
  function weighted(list, valueOf) {
    const items = list.filter((bond) => isNum(valueOf(bond)) && isNum(bond.outstanding) && bond.outstanding > 0);
    const total = items.reduce((sum, bond) => sum + bond.outstanding, 0);
    if (total) return { value: items.reduce((sum, bond) => sum + valueOf(bond) * bond.outstanding, 0) / total, count: items.length, weighted: true };
    // Sem estoque cadastrado: média simples.
    const plain = list.map(valueOf).filter(isNum);
    return plain.length ? { value: plain.reduce((a, b) => a + b, 0) / plain.length, count: plain.length, weighted: false } : null;
  }

  // ---------- navegação ----------
  function renderNav() {
    $('#companyNav').innerHTML = [`<a href="./" class="${company ? '' : 'active'}">Visão geral</a>`]
      .concat(DATA.companies.map((item) => `<a href="?empresa=${item.slug}" class="${company?.slug === item.slug ? 'active' : ''}">${esc(item.name)}</a>`))
      .join('');
    const updated = DATA.meta.tableReferenceDate ? `Preços ANBIMA até ${formatDate(DATA.meta.tableReferenceDate)}` : 'Fonte primária: ANBIMA';
    $('#footerUpdated').textContent = `Uso analítico · ${updated}`;
  }

  // ---------- visão geral ----------
  function renderOverview() {
    document.title = 'Monitor de Debêntures';
    $('#overviewView').hidden = false;
    const total = DATA.bonds.length;
    $('#overviewLede').textContent = `${total} debêntures de ${DATA.companies.length} emissores, com preços indicativos ANBIMA${DATA.meta.tableReferenceDate ? ` até ${formatDate(DATA.meta.tableReferenceDate)}` : ''}. Escolha uma empresa para ver o detalhe.`;
    $('#companyCards').innerHTML = DATA.companies.map((item) => {
      const list = DATA.bonds.filter((bond) => bond.company === item.slug);
      const outstanding = list.reduce((sum, bond) => sum + (isNum(bond.outstanding) ? bond.outstanding : 0), 0);
      const discount = weighted(list, discountOf);
      const groups = GROUPS.map((group) => {
        const g = list.filter((bond) => bond.group === group);
        if (!g.length) return '';
        const rate = weighted(g, (bond) => bond.indicativeRate);
        return `<li><span class="group-dot" style="background:${GROUP_COLOR[group]}"></span>${GROUP_LABEL[group]} <b>${g.length}</b>${rate ? `<em>${rateLabel(group, rate.value)}</em>` : ''}</li>`;
      }).join('');
      return `<a class="company-card panel" href="?empresa=${item.slug}">
        <div class="company-card-head"><h2>${esc(item.name)}</h2><span>${list.length} debêntures</span></div>
        <p>${esc(item.description)}</p>
        <div class="company-card-stats">
          <div><small>Estoque</small><strong>${formatCompact(outstanding || null)}</strong></div>
          <div><small>Desconto médio PU</small><strong>${discount ? pct(discount.value) : '—'}</strong></div>
        </div>
        <ul class="company-card-groups">${groups}</ul>
        <span class="text-link">Abrir página</span>
      </a>`;
    }).join('');
  }

  // ---------- página da empresa ----------
  function initHeader() {
    document.title = `${company.name} | Monitor de Debêntures`;
    $('#companyView').hidden = false;
    $('#heroEyebrow').textContent = `Monitor de crédito · ${company.name}`;
    $('#heroTitle').textContent = company.name;
    const priced = bonds.filter((bond) => bond.priceSource === 'anbima').length;
    $('#heroLede').textContent = `${company.description} ${bonds.length} emissões acompanhadas, ${priced} com preço indicativo ANBIMA.`;
    const ref = bonds.map((bond) => bond.priceReferenceDate).filter(Boolean).sort().at(-1);
    $('#tableReference').textContent = ref ? `Preços ANBIMA de ${formatDate(ref)}` : 'Sem preços ANBIMA';
  }

  function initMetrics() {
    const outstanding = bonds.reduce((sum, bond) => sum + (isNum(bond.outstanding) ? bond.outstanding : 0), 0);
    $('#metricOutstanding').textContent = formatCompact(outstanding || null);
    $('#metricOutstandingSub').textContent = `${bonds.length} emissões monitoradas`;

    // Taxa ponderada no indexador com maior estoque (taxas de indexadores diferentes não se somam).
    const byGroup = GROUPS.map((group) => {
      const list = bonds.filter((bond) => bond.group === group);
      const w = weighted(list, (bond) => bond.indicativeRate);
      const stock = list.filter((bond) => isNum(bond.indicativeRate)).reduce((sum, bond) => sum + (bond.outstanding || 0), 0);
      return { group, w, stock };
    }).filter((item) => item.w).sort((a, b) => b.stock - a.stock);
    const main = byGroup[0];
    $('#metricRateLabel').textContent = main ? `Taxa indicativa ponderada · ${GROUP_LABEL[main.group]}` : 'Taxa indicativa ponderada';
    $('#metricRate').textContent = main ? rateLabel(main.group, main.w.value) : '—';
    $('#metricRateSub').textContent = main ? `${main.w.count} emissões ${GROUP_LABEL[main.group]} · ${main.w.weighted ? 'ponderada pelo estoque' : 'média simples (sem estoque)'}` : 'sem taxas disponíveis';

    const discount = weighted(bonds, discountOf);
    $('#metricDiscount').textContent = discount ? pct(discount.value) : '—';
    $('#metricDiscountSub').textContent = discount && !discount.weighted ? 'versus PU par · média simples (sem estoque)' : 'versus PU par · ponderado pelo estoque';
    const durations = bonds.map((bond) => bond.duration).filter(isNum);
    $('#metricDuration').textContent = durations.length ? `${fmtNumber.format(durations.reduce((a, b) => a + b, 0) / durations.length)} anos` : '—';
    const today = new Date().toISOString().slice(0, 10);
    const next = bonds.filter((bond) => bond.maturityDate && bond.maturityDate >= today).sort((a, b) => a.maturityDate.localeCompare(b.maturityDate))[0];
    $('#metricMaturity').textContent = next ? formatDate(next.maturityDate) : '—';
    $('#metricMaturitySub').textContent = next ? next.ticker : '—';
  }

  function renderTable() {
    const rows = [];
    for (const group of GROUPS) {
      const list = bonds.filter((bond) => bond.group === group);
      if (!list.length) continue;
      const collapsed = state.collapsed.has(group);
      rows.push(`<tr class="group-row" data-group="${group}"><td colspan="14"><span class="caret">${collapsed ? '▶' : '▼'}</span> ${GROUP_LABEL[group]} (${list.length})</td></tr>`);
      if (collapsed) continue;
      for (const bond of list) {
        const delta = deltaOf(bond);
        rows.push(`
      <tr tabindex="0" data-ticker="${bond.ticker}" class="${bond.ticker === state.selected ? 'selected' : ''}" aria-label="Selecionar ${bond.ticker}">
        <td><span class="ticker-cell" style="--dot:${GROUP_COLOR[group]}">${bond.ticker}</span></td>
        <td class="center">${esc(bond.incentivized)}</td>
        <td class="center">${esc(bond.guarantee)}</td>
        <td>${formatDate(bond.issueDate)}</td>
        <td>${formatDate(bond.maturityDate)}</td>
        <td>${num(bond.duration)}</td>
        <td>${formatCompact(bond.issueValue)}</td>
        <td>${formatCompact(bond.outstanding)}</td>
        <td>${formatPU(bond.indicativePU)}${refMark(bond, 'price')}</td>
        <td>${formatPU(bond.parPU)}${refMark(bond, 'price')}</td>
        <td class="discount-value">${pct(discountOf(bond))}</td>
        <td>${rateLabel(group, bond.issueRate)}</td>
        <td><strong>${rateLabel(group, bond.indicativeRate)}</strong>${refMark(bond, 'rate')}</td>
        <td class="${isNum(delta) ? (delta >= 0 ? 'positive' : 'negative') : ''}">${deltaText(delta)}</td>
      </tr>`);
      }
    }
    $('#bondTableBody').innerHTML = rows.join('');

    $$('#bondTableBody tr[data-ticker]').forEach((row) => {
      row.addEventListener('click', () => selectTicker(row.dataset.ticker));
      row.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectTicker(row.dataset.ticker); }
      });
    });
    $$('#bondTableBody tr.group-row').forEach((row) => row.addEventListener('click', () => {
      const group = row.dataset.group;
      if (state.collapsed.has(group)) state.collapsed.delete(group); else state.collapsed.add(group);
      renderTable();
    }));
  }

  function renderTabs() {
    $('#tickerTabs').innerHTML = bonds.map((bond) => `<button type="button" role="tab" aria-selected="${bond.ticker === state.selected}" class="${bond.ticker === state.selected ? 'active' : ''}" data-ticker="${bond.ticker}">${bond.ticker}</button>`).join('');
    $$('#tickerTabs button').forEach((button) => button.addEventListener('click', () => selectTicker(button.dataset.ticker)));
  }

  function renderSelected() {
    const bond = bonds.find((item) => item.ticker === state.selected);
    const delta = deltaOf(bond);
    $('#assetTitle').textContent = bond.ticker;
    $('#selectedRateLabel').textContent = `Taxa indicativa · ${GROUP_LABEL[bond.group]}`;
    $('#selectedRate').textContent = rateLabel(bond.group, bond.indicativeRate);
    $('#selectedDelta').textContent = isNum(delta) ? `${deltaText(delta)} vs. emissão` : 'sem taxa indicativa';
    $('#selectedDelta').classList.toggle('negative', isNum(delta) && delta < 0);
    $('#anbimaLink').href = `https://data.anbima.com.br/debentures/${bond.ticker}/precos`;
    const facts = [
      ['Emissão', formatDate(bond.issueDate)],
      ['Vencimento', formatDate(bond.maturityDate)],
      ['Duration', isNum(bond.duration) ? `${num(bond.duration)} anos` : '—'],
      ['Estoque', formatCompact(bond.outstanding)],
      ['PU indicativo', formatPU(bond.indicativePU)],
      ['PU par', formatPU(bond.parPU)],
      ['Desconto do PU', pct(discountOf(bond))],
      ['Garantia', esc(bond.guarantee)],
      ['Data do preço', bond.priceReferenceDate ? formatDate(bond.priceReferenceDate) : bond.priceSource === 'carteira' ? 'planilha' : '—'],
    ];
    $('#assetFacts').innerHTML = facts.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('');

    const values = [['Na emissão', bond.issueRate], ['Indicativa', bond.indicativeRate]];
    const max = Math.max(...values.map(([, v]) => (isNum(v) ? v : 0)), 0.01) * 1.08;
    $('#selectedRateChart').innerHTML = values.map(([label, value]) => `<div class="rate-column"><strong>${pct(value)}</strong><div class="bar" style="height:${isNum(value) ? Math.max(4, value / max * 132) : 0}px"></div><span>${label}</span></div>`).join('');
    $('#selectedRateNote').textContent = `Taxas em % a.a. · ${GROUP_LABEL[bond.group]}${bond.indexer ? ` (ANBIMA: ${bond.indexer})` : ''}`;
  }

  function selectTicker(ticker) {
    state.selected = ticker;
    renderTable(); renderTabs(); renderSelected(); renderRateBars(); renderHistory(); renderMonthly(); renderScatter();
  }

  function renderRateBars() {
    const list = bonds.filter((bond) => isNum(bond.indicativeRate));
    if (!list.length) { $('#rateChart').innerHTML = '<p class="chart-note">Sem taxas indicativas.</p>'; return; }
    const max = Math.max(...list.map((bond) => bond.indicativeRate), 0.01);
    $('#rateChart').innerHTML = GROUPS.flatMap((group) => list.filter((bond) => bond.group === group).sort((a, b) => b.indicativeRate - a.indicativeRate)).map((bond) => `
      <div class="bar-row ${bond.ticker === state.selected ? 'selected' : ''}">
        <span>${bond.ticker}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(0, bond.indicativeRate) / max * 100}%;--bar:${GROUP_COLOR[bond.group]}"></div></div><strong>${pct(bond.indicativeRate)}<small>${GROUP_LABEL[bond.group]}</small></strong>
      </div>`).join('');
  }

  function getHistory() {
    const imported = state.imported[state.selected];
    if (imported?.length) return imported;
    return (DATA.live[state.selected]?.history || []).filter((point) => isNum(point.indicativePU) || isNum(point.parPU));
  }

  function renderHistory() {
    const all = getHistory();
    const wrap = $('#historyChart');
    const empty = $('#historyEmpty');
    if (!all.some((point) => isNum(point.indicativePU))) { wrap.hidden = true; empty.hidden = false; $('#historyReference').textContent = `${state.selected} · sem série`; return; }
    wrap.hidden = false; empty.hidden = true;
    const cutoff = state.period ? new Date(all.at(-1).date + 'T00:00:00Z') : null;
    if (cutoff) cutoff.setUTCMonth(cutoff.getUTCMonth() - state.period);
    const points = cutoff ? all.filter((point) => new Date(point.date + 'T00:00:00Z') >= cutoff) : all;
    $('#historyReference').textContent = `${state.selected} · ${formatDate(points[0].date)} — ${formatDate(points.at(-1).date)} · ${points.length} pregões`;
    drawLineChart(wrap, points);
  }

  function drawLineChart(container, points) {
    const W = 1120, H = 360, pad = { l: 66, r: 24, t: 18, b: 45 };
    const values = points.flatMap((point) => [point.parPU, point.indicativePU]).filter(isNum);
    let min = Math.min(...values), max = Math.max(...values);
    const spread = Math.max(1, max - min); min -= spread * .08; max += spread * .08;
    const x = (i) => pad.l + i / Math.max(1, points.length - 1) * (W - pad.l - pad.r);
    const y = (value) => pad.t + (max - value) / (max - min) * (H - pad.t - pad.b);
    const pathFor = (key) => { let started = false; return points.map((point, i) => { if (!isNum(point[key])) return ''; const cmd = started ? 'L' : 'M'; started = true; return `${cmd} ${x(i).toFixed(1)} ${y(point[key]).toFixed(1)}`; }).join(' '); };
    const dots = (key, color) => points.length > 30 ? '' : points.map((point, i) => isNum(point[key]) ? `<circle cx="${x(i)}" cy="${y(point[key])}" r="3.5" fill="${color}"/>` : '').join('');
    const ticks = Array.from({ length: 5 }, (_, i) => min + (max - min) * i / 4);
    const tickDigits = max - min < 8 ? 2 : max - min < 40 ? 1 : 0;
    const dateIndexes = [...new Set([0, Math.round((points.length - 1) * .25), Math.round((points.length - 1) * .5), Math.round((points.length - 1) * .75), points.length - 1])];
    container.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Histórico de PU indicativo e PU par">
        ${ticks.map((tick) => `<line x1="${pad.l}" x2="${W-pad.r}" y1="${y(tick)}" y2="${y(tick)}" stroke="#e4ecef"/><text x="${pad.l-12}" y="${y(tick)+4}" text-anchor="end" fill="#6c7f8c" font-size="12">${tick.toLocaleString('pt-BR',{minimumFractionDigits:tickDigits,maximumFractionDigits:tickDigits})}</text>`).join('')}
        ${dateIndexes.map((i) => `<text x="${x(i)}" y="${H-13}" text-anchor="middle" fill="#6c7f8c" font-size="12">${points.length > 60 ? formatDate(points[i].date).slice(3) : formatDate(points[i].date).slice(0,5)}</text>`).join('')}
        <path d="${pathFor('parPU')}" fill="none" stroke="#071c2f" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="${pathFor('indicativePU')}" fill="none" stroke="#18a9c8" stroke-width="3" stroke-linejoin="round"/>
        ${dots('parPU', '#071c2f')}${dots('indicativePU', '#18a9c8')}
        <line class="hover-line" x1="0" x2="0" y1="${pad.t}" y2="${H-pad.b}" stroke="#8ba3af" stroke-dasharray="4 4" visibility="hidden"/>
        <rect x="${pad.l}" y="${pad.t}" width="${W-pad.l-pad.r}" height="${H-pad.t-pad.b}" fill="transparent" class="hover-surface"/>
      </svg><div class="chart-tooltip" hidden></div>`;
    const svg = container.querySelector('svg');
    const surface = container.querySelector('.hover-surface');
    const guide = container.querySelector('.hover-line');
    const tooltip = container.querySelector('.chart-tooltip');
    surface.addEventListener('pointermove', (event) => {
      const rect = svg.getBoundingClientRect();
      const localX = (event.clientX - rect.left) / rect.width * W;
      const index = Math.max(0, Math.min(points.length - 1, Math.round((localX - pad.l) / (W-pad.l-pad.r) * (points.length - 1))));
      const point = points[index]; const px = x(index);
      guide.setAttribute('x1', px); guide.setAttribute('x2', px); guide.setAttribute('visibility', 'visible');
      const yRef = [point.indicativePU, point.parPU].filter(isNum).map(y);
      tooltip.hidden = false; tooltip.style.left = `${px / W * 100}%`; tooltip.style.top = `${Math.min(...yRef) / H * 100}%`;
      const disc = isNum(point.indicativePU) && isNum(point.parPU) ? `<br>Desconto: ${pct((1 - point.indicativePU / point.parPU) * 100)}` : '';
      tooltip.innerHTML = `<strong>${formatDate(point.date)}</strong>Indicativo: ${formatPU(point.indicativePU)}<br>PU par: ${formatPU(point.parPU)}${disc}`;
    });
    surface.addEventListener('pointerleave', () => { guide.setAttribute('visibility', 'hidden'); tooltip.hidden = true; });
  }

  function renderMonthly() {
    const withData = bonds.filter((bond) => (DATA.live[bond.ticker]?.monthly || []).length);
    if (!withData.length) { $('#monthlyTableHead').innerHTML = ''; $('#monthlyTableBody').innerHTML = '<tr><td>Sem dados mensais.</td></tr>'; return; }
    const months = [...new Set(withData.flatMap((bond) => DATA.live[bond.ticker].monthly.map((point) => point.month)))].sort().slice(-12).reverse();
    const lookups = Object.fromEntries(withData.map((bond) => [bond.ticker, new Map(DATA.live[bond.ticker].monthly.map((point) => [point.month, point]))]));
    $('#monthlyTableHead').innerHTML = `<tr><th>Mês</th>${withData.map((bond) => `<th>${bond.ticker}</th>`).join('')}</tr>`;
    $('#monthlyTableBody').innerHTML = months.map((month) => {
      const label = new Intl.DateTimeFormat('pt-BR', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`)).replace('.', '');
      const cells = withData.map((bond) => {
        const point = lookups[bond.ticker].get(month);
        if (!point) return '<td><div class="monthly-cell na">—</div></td>';
        const series = DATA.live[bond.ticker].monthly;
        const index = series.findIndex((item) => item.month === month);
        const previous = index > 0 ? series[index - 1] : null;
        const change = previous ? point.discount - previous.discount : null;
        const changeText = change == null ? `dia ${point.date.slice(8,10)}` : `${change >= 0 ? '+' : ''}${change.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} p.p.`;
        const selected = bond.ticker === state.selected ? 'box-shadow:inset 0 0 0 2px #0d4161;' : '';
        return `<td><div class="monthly-cell" style="background:${heatColor(point.discount)};${selected}" title="${bond.ticker} · ${formatDate(point.date)} · PU ${fmtNumber.format(point.indicativePU)} / Par ${fmtNumber.format(point.parPU)}">${pct(point.discount, 1)}<small>${changeText}</small></div></td>`;
      }).join('');
      return `<tr><td>${label}</td>${cells}</tr>`;
    }).join('');
  }

  function heatColor(discount) {
    if (discount < 5) return '#e6f4ed';
    if (discount < 15) return '#d6edcf';
    if (discount < 25) return '#ffe5a8';
    if (discount < 35) return '#ffd2a8';
    return '#ffc6a7';
  }

  function niceTicks(min, max, count = 4) {
    const step0 = (max - min) / count;
    const mag = 10 ** Math.floor(Math.log10(step0 || 1));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) || step0;
    const ticks = [];
    for (let t = Math.ceil(min / step) * step; t <= max + 1e-9; t += step) ticks.push(Number(t.toFixed(6)));
    return ticks;
  }

  function renderScatter() {
    const container = $('#scatterChart');
    const list = bonds.filter((bond) => isNum(bond.duration) && isNum(bond.indicativeRate));
    if (!list.length) { container.innerHTML = '<div class="chart-empty">Sem duration e taxa disponíveis.</div>'; $('#scatterLegend').innerHTML = ''; return; }
    const W = 610, H = 310, pad = { l: 50, r: 25, t: 26, b: 44 };
    const durs = list.map((bond) => bond.duration), rates = list.map((bond) => bond.indicativeRate);
    const minX = 0, maxX = Math.max(...durs) * 1.12 || 1;
    const spanY = Math.max(1, Math.max(...rates) - Math.min(...rates));
    const minY = Math.min(...rates) - spanY * .15, maxY = Math.max(...rates) + spanY * .2;
    const x = (value) => pad.l + (value-minX)/(maxX-minX)*(W-pad.l-pad.r);
    const y = (value) => pad.t + (maxY-value)/(maxY-minY)*(H-pad.t-pad.b);
    const maxStock = Math.max(...list.map((bond) => bond.outstanding || 0), 1);
    container.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Duration no eixo horizontal e taxa indicativa no vertical">
      ${niceTicks(minY, maxY).map((tick) => `<line x1="${pad.l}" x2="${W-pad.r}" y1="${y(tick)}" y2="${y(tick)}" stroke="#e4ecef"/><text x="${pad.l-10}" y="${y(tick)+4}" text-anchor="end" fill="#6c7f8c" font-size="11">${tick.toLocaleString('pt-BR')}%</text>`).join('')}
      ${niceTicks(minX, maxX).filter((t) => t > 0).map((tick) => `<text x="${x(tick)}" y="${H-15}" text-anchor="middle" fill="#6c7f8c" font-size="11">${tick.toLocaleString('pt-BR')}a</text>`).join('')}
      ${list.map((bond) => { const r=6+Math.sqrt((bond.outstanding||0)/maxStock)*12; const sel = bond.ticker===state.selected; return `<g><circle cx="${x(bond.duration)}" cy="${y(bond.indicativeRate)}" r="${r}" fill="${sel?'#b7db41':GROUP_COLOR[bond.group]}" fill-opacity=".78" stroke="white" stroke-width="2"><title>${bond.ticker}: ${rateLabel(bond.group, bond.indicativeRate)} · ${num(bond.duration)} anos</title></circle><text x="${x(bond.duration)}" y="${y(bond.indicativeRate)-r-5}" text-anchor="middle" fill="#18384b" font-size="10" font-weight="700">${bond.ticker}</text></g>`; }).join('')}
    </svg>`;
    const groups = [...new Set(list.map((bond) => bond.group))];
    $('#scatterLegend').innerHTML = groups.map((group) => `<span><i class="group-dot" style="background:${GROUP_COLOR[group]}"></i>${GROUP_LABEL[group]}</span>`).join('');
  }

  function exportCsv() {
    const headers = ['Ticker','Indexador','Incentivada','Garantia','Data emissão','Data vencimento','Duration','Valor emissão','Estoque atual','PU indicativo','PU par','Desconto PU (%)','Taxa emissão','Taxa indicativa','Data do preço'];
    const cell = (v) => (v == null ? '' : typeof v === 'number' ? String(v).replace('.', ',') : String(v));
    const rows = bonds.map((b) => [b.ticker, GROUP_LABEL[b.group], b.incentivized, b.guarantee, b.issueDate, b.maturityDate, b.duration, b.issueValue, b.outstanding, b.indicativePU, b.parPU, discountOf(b), b.issueRate, b.indicativeRate, b.priceReferenceDate].map(cell));
    const csv = '﻿' + [headers, ...rows].map((row) => row.join(';')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8'})); a.download = `debentures-${company.slug}.csv`; a.click(); URL.revokeObjectURL(a.href);
    toast('Tabela exportada.');
  }

  function importCsv(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const lines = String(reader.result).replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
        const delimiter = lines[0].includes(';') ? ';' : ',';
        const headers = lines[0].split(delimiter).map(normalizeHeader);
        const dateIndex = headers.findIndex((h) => h.includes('data'));
        const parIndex = headers.findIndex((h) => h.includes('pupar') || h.includes('puhistorico'));
        const indicativeIndex = headers.findIndex((h) => h.includes('puindicativo'));
        if (dateIndex < 0 || (parIndex < 0 && indicativeIndex < 0)) throw new Error('Cabeçalhos não reconhecidos');
        const parsed = lines.slice(1).map((line) => {
          const cols = line.split(delimiter).map((value) => value.replace(/^"|"$/g, '').trim());
          return { date: parseDate(cols[dateIndex]), parPU: parsePtNumber(cols[parIndex]), indicativePU: parsePtNumber(cols[indicativeIndex]), events: [] };
        }).filter((point) => point.date && (isNum(point.parPU) || isNum(point.indicativePU))).sort((a,b) => a.date.localeCompare(b.date));
        if (!parsed.length) throw new Error('Nenhuma linha válida');
        state.imported[state.selected] = parsed; localStorage.setItem('hapv-imported-series', JSON.stringify(state.imported)); renderHistory();
        toast(`${parsed.length} pontos importados para ${state.selected}.`);
      } catch (error) { toast(`Não foi possível importar: ${error.message}`); }
    };
    reader.readAsText(file, 'utf-8');
  }

  function normalizeHeader(value) { return value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]/g,''); }
  function parsePtNumber(value) { if (value == null || value === '') return null; const clean=value.replace(/R\$|%|\s/g,'').replace(/\.(?=\d{3}(?:\D|$))/g,'').replace(',','.'); const number=Number(clean); return isNum(number)?number:null; }
  function parseDate(value) { const match=value?.match(/(\d{1,4})[\/-](\d{1,2})[\/-](\d{1,4})/); if(!match)return null; if(match[1].length===4)return `${match[1]}-${match[2].padStart(2,'0')}-${match[3].padStart(2,'0')}`; return `${match[3]}-${match[2].padStart(2,'0')}-${match[1].padStart(2,'0')}`; }
  function loadImported() { try { return JSON.parse(localStorage.getItem('hapv-imported-series') || '{}'); } catch { return {}; } }
  let toastTimer; function toast(message) { const el=$('#toast'); el.textContent=message; el.classList.add('show'); clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove('show'),3200); }

  renderNav();
  if (!company) { renderOverview(); return; }

  $$('.period-controls button').forEach((button) => button.addEventListener('click', () => { state.period=Number(button.dataset.period); $$('.period-controls button').forEach((item)=>item.classList.toggle('active',item===button)); renderHistory(); }));
  $('#exportButton').addEventListener('click', exportCsv);
  $('#importButton').addEventListener('click', () => $('#csvInput').click());
  $('#csvInput').addEventListener('change', (event) => { const [file]=event.target.files; if(file)importCsv(file); event.target.value=''; });

  initHeader(); initMetrics(); renderTable(); renderTabs(); renderSelected(); renderRateBars(); renderHistory(); renderMonthly(); renderScatter();
})();
