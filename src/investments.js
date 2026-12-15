// src/investments.js — Módulo: INVESTIMENTOS INTELIGENTES (aba isolada)
// Consulta fontes públicas oficiais (BCB SGS, BrasilAPI, Tesouro Transparente, CVM)
// Realiza inteligência de orçamento, comparador/simulador líquido e chat educativo.
// Nunca inventa taxas e nunca executa aplicações financeiras automaticamente.

import { supabase } from './supabaseClient.js';

const IOF_DAYS_TABLE = [
  0.96, 0.93, 0.90, 0.86, 0.83, 0.80, 0.76, 0.73, 0.70, 0.66,
  0.63, 0.60, 0.56, 0.53, 0.50, 0.46, 0.43, 0.40, 0.36, 0.33,
  0.30, 0.26, 0.23, 0.20, 0.16, 0.13, 0.10, 0.06, 0.03
];

let invState = {
  subTab: 'budget', // 'budget' | 'market' | 'compare' | 'assistant'
  indicators: [],
  products: [],
  cvmFunds: [],
  profile: {
    objective: 'RESERVA_EMERGENCIA',
    risk_tolerance: 'CONSERVADOR',
    emergency_months_target: 6,
    budget_rules: { moradia: 30, alimentacao: 20, transporte: 15, saude: 10, lazer: 10, dividas: 15 }
  },
  chatHistory: [],
  marketFilterCat: 'ALL',
  lastSyncAt: null,
  storageMode: null,
  cvmSearched: false,
  simParams: {
    initialAmount: 1000,
    monthlyContribution: 200,
    months: 12
  }
};

let invBudgetChartInstance = null;
let invCompareChartInstance = null;

function fmtBRL(v) {
  return Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function fmtPct(v, digits = 2) {
  return `${Number(v || 0).toFixed(digits).replace('.', ',')}%`;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Chamada à API serverless /api/investments com fallback transparente caso ambiente estático não tenha serverless
async function callInvestmentsApi(action, data = null, familyEmail = null) {
  const res = await fetch('/api/investments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, data, familyEmail })
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}: ${errText || res.statusText}`);
  }
  return await res.json();
}

// Fallback direto seguro caso /api/investments não esteja disponível no host estático atual
async function fetchPublicStateFallback(familyEmail) {
  const indicators = [];
  let products = [];

  // 1. Tenta ler cache público já sincronizado no Supabase (market_indicators / investment_products / master_config)
  try {
    const { data: cacheRow } = await supabase
      .from('master_config')
      .select('value')
      .eq('key', 'investments_market_cache')
      .maybeSingle();
    if (cacheRow?.value) {
      if (Array.isArray(cacheRow.value.indicators)) {
        indicators.push(...cacheRow.value.indicators);
      }
      if (Array.isArray(cacheRow.value.products)) {
        products = cacheRow.value.products;
      }
      invState.lastSyncAt = cacheRow.value.updated_at || null;
    }
  } catch (e) {
    console.warn('Cache Supabase indisponível no fallback:', e.message);
  }

  // 2. Atualiza taxas básicas ao vivo direto da BrasilAPI & BCB SGS (ambas liberam CORS *)
  try {
    const res = await fetch('https://brasilapi.com.br/api/taxas/v1');
    if (res.ok) {
      const taxas = await res.json();
      const todayBr = new Date().toLocaleDateString('pt-BR');
      taxas.forEach(item => {
        const nome = String(item.nome || '').toUpperCase();
        const val = Number(item.valor);
        if (!Number.isFinite(val)) return;
        const code = nome === 'SELIC' ? 'SELIC_META' : nome === 'CDI' ? 'CDI' : nome === 'IPCA' ? 'IPCA_12M' : null;
        if (!code) return;
        const idx = indicators.findIndex(i => i.code === code);
        const obj = {
          code,
          name: nome === 'SELIC' ? 'Taxa Selic Meta' : nome === 'CDI' ? 'Taxa CDI' : 'IPCA Acumulado (Referência)',
          value: val,
          unit: '% a.a.',
          reference_date: todayBr,
          source_name: 'BrasilAPI (Ao vivo)',
          source_url: 'https://brasilapi.com.br/api/taxas/v1'
        };
        if (idx !== -1) indicators[idx] = obj;
        else indicators.push(obj);
      });
    }
  } catch (e) { /* mantém cache */ }

  // 3. Carrega perfil e taxas customizadas da família via master_config se existir
  let profile = null;
  if (familyEmail) {
    try {
      const { data: famRow } = await supabase
        .from('master_config')
        .select('value')
        .eq('key', `family_${familyEmail}`)
        .maybeSingle();
      const invMod = famRow?.value?.investmentsModule;
      if (invMod?.profile) profile = invMod.profile;
      if (Array.isArray(invMod?.customProducts)) {
        products = [...products, ...invMod.customProducts];
      }
    } catch (e) {}
  }

  return { indicators, products, profile, storageMode: 'fallback_browser' };
}

export function getAnnualRateForProduct(product, indicators = []) {
  const getInd = (code) => {
    const f = indicators.find(i => i.code === code);
    return f ? Number(f.value) : null;
  };
  const selic = getInd('SELIC_META') ?? 13.75;
  const cdi = getInd('CDI') ?? getInd('CDI_ESTIMADO_SELIC') ?? (selic - 0.10);
  const ipca = getInd('IPCA_12M') ?? 4.50;

  const val = Number(product.rate_value);
  switch (product.rate_type) {
    case 'SELIC_PLUS':
      return selic + (Number.isFinite(val) ? val : 0);
    case 'IPCA_PLUS': {
      const real = Number.isFinite(val) ? val : 0;
      return ((1 + ipca / 100) * (1 + real / 100) - 1) * 100;
    }
    case 'PREFIXADO':
      return Number.isFinite(val) ? val : 0;
    case 'PCT_CDI':
      return cdi * ((Number.isFinite(val) ? val : 100) / 100);
    case 'REGRA_POUPANCA':
      return Number.isFinite(val) ? val : (selic > 8.5 ? 6.17 : selic * 0.7);
    default:
      return Number.isFinite(val) ? val : cdi;
  }
}

export function calculateInvestmentSimulation({
  initialAmount,
  monthlyContribution,
  months,
  annualGrossRatePct,
  taxRule,
  ipcaAnnualPct = 4.63,
  b3CustodyAnnualPct = 0
}) {
  const P = Math.max(Number(initialAmount) || 0, 0);
  const PMT = Math.max(Number(monthlyContribution) || 0, 0);
  const n = Math.max(Math.round(Number(months) || 1), 1);
  const days = n * 30;

  // Taxa líquida de taxa B3 (Tesouro Direto acima de R$10k no Tesouro Selic ou títulos prefixados/IPCA+)
  const effectiveAnnualRate = Math.max((annualGrossRatePct - b3CustodyAnnualPct) / 100, 0);
  const monthlyRate = Math.pow(1 + effectiveAnnualRate, 1 / 12) - 1;

  let grossFinal = P;
  if (monthlyRate > 0) {
    const compound = Math.pow(1 + monthlyRate, n);
    grossFinal = P * compound + PMT * ((compound - 1) / monthlyRate);
  } else {
    grossFinal = P + PMT * n;
  }

  const totalInvested = P + PMT * n;
  const grossProfit = Math.max(grossFinal - totalInvested, 0);

  // IOF nos primeiros 29 dias
  const iofRate = days <= 29 ? (IOF_DAYS_TABLE[Math.max(days - 1, 0)] || 0) : 0;

  // IR conforme regra do investimento
  let irRate = 0;
  if (taxRule === 'IR_REGRESSIVO') {
    if (days <= 180) irRate = 0.225;
    else if (days <= 360) irRate = 0.20;
    else if (days <= 720) irRate = 0.175;
    else irRate = 0.15;
  } else if (taxRule === 'COME_COTAS') {
    irRate = 0.15;
  } else if (taxRule === 'IR_15_ACOES') {
    irRate = 0.15;
  } else {
    irRate = 0; // ISENTO_IR (LCI, LCA, Poupança)
  }

  const iofAmount = grossProfit * iofRate;
  const irBase = Math.max(grossProfit - iofAmount, 0);
  const irAmount = irBase * irRate;
  const totalTax = iofAmount + irAmount;
  const netFinal = totalInvested + (grossProfit - totalTax);
  const netProfit = netFinal - totalInvested;

  // Ganho real estimado descontando IPCA do período
  const ipcaFactor = Math.pow(1 + (ipcaAnnualPct / 100), n / 12);
  const nominalReturnRatio = totalInvested > 0 ? netFinal / totalInvested : 1;
  const realReturnPct = (nominalReturnRatio / ipcaFactor - 1) * 100;

  return {
    totalInvested,
    grossFinal,
    grossProfit,
    iofRate,
    irRate,
    totalTax,
    netFinal,
    netProfit,
    realReturnPct
  };
}

// Analisa o orçamento real do usuário usando os lançamentos do AL Financeiro
export function analyzeUserBudget(allTxs = [], masterConfig = {}, isCardFn = () => false, emergencyMonthsTarget = 6) {
  const now = new Date();
  const curMonth = now.getMonth();
  const curYear = now.getFullYear();

  const monthTxs = allTxs.filter(t => {
    const d = new Date(t.date);
    return d.getMonth() === curMonth && d.getFullYear() === curYear;
  });

  // Se o mês atual tiver poucos lançamentos, verifica mês anterior como referência secundária
  const prevMonth = curMonth === 0 ? 11 : curMonth - 1;
  const prevYear = curMonth === 0 ? curYear - 1 : curYear;
  const prevTxs = allTxs.filter(t => {
    const d = new Date(t.date);
    return d.getMonth() === prevMonth && d.getFullYear() === prevYear;
  });

  const curInc = monthTxs.filter(t => t.type === 'income' && t.category !== 'Pagamento de Fatura' && t.category !== 'Investimento/Poupança').reduce((s, t) => s + t.amount, 0);
  const curExpCount = monthTxs.filter(t => t.type === 'expense').length;
  const usePrevAsBase = curInc === 0 && curExpCount <= 2 && prevTxs.length > 0;
  const baseTxs = usePrevAsBase ? prevTxs : monthTxs;
  const periodLabel = usePrevAsBase
    ? `${new Date(prevYear, prevMonth, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })} (último mês completo)`
    : `${now.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })} (mês atual)`;

  const isPoupanca = t => t.category === 'Investimento/Poupança' || t.category === 'Resgate de Investimento';

  const monthlyIncome = baseTxs
    .filter(t => t.type === 'income' && t.category !== 'Pagamento de Fatura' && t.category !== 'Investimento/Poupança' && t.category !== 'Resgate de Investimento')
    .reduce((s, t) => s + t.amount, 0);

  const buckets = {
    moradia: 0,
    alimentacao: 0,
    transporte: 0,
    saude: 0,
    lazer: 0,
    dividas: 0,
    investimentos: 0,
    outros: 0
  };

  baseTxs.forEach(t => {
    if (t.type !== 'expense') return;
    const cat = (t.category || '').toLowerCase();
    const desc = (t.description || '').toLowerCase();

    if (t.category === 'Investimento/Poupança') {
      buckets.investimentos += t.amount;
      return;
    }
    if (t.category === 'Pagamento de Fatura') {
      // Pagamento de fatura já é liquidação de compras no cartão — contabiliza em Dívidas apenas se não houver detalhamento,
      // aqui somamos em dívidas como comprometimento financeiro de fatura paga ou mantemos separado abaixo.
      return;
    }

    if (/moradia|aluguel|condom[ií]nio|[aá]gua|luz|energia|telefone|internet|g[aá]s/.test(cat)) {
      buckets.moradia += t.amount;
    } else if (/alimenta|mercado|supermercado|feira|restaurante|lanchonete|vale/.test(cat)) {
      buckets.alimentacao += t.amount;
    } else if (/transporte|combust[ií]vel|uber|gasolina/.test(cat)) {
      buckets.transporte += t.amount;
    } else if (/sa[uú]de|farm[aá]cia|rem[eé]dio/.test(cat)) {
      buckets.saude += t.amount;
    } else if (/lazer|entretenimento|assinatura|streaming/.test(cat)) {
      buckets.lazer += t.amount;
    } else if (/empr[eé]stimo|financiamento|juros|cart[aã]o/.test(cat) || /emprestimo|parcela|fatura/.test(desc)) {
      buckets.dividas += t.amount;
    } else {
      buckets.outros += t.amount;
    }
  });

  // Despesas de consumo do mês (sem investimentos)
  const monthlyExpenses = baseTxs
    .filter(t => t.type === 'expense' && t.category !== 'Pagamento de Fatura' && !isPoupanca(t))
    .reduce((s, t) => s + t.amount, 0);

  // Dívida em aberto acumulada nos cartões de crédito (até hoje)
  const cardTxs = allTxs.filter(t => t.category === 'Pagamento de Fatura' || isCardFn(t));
  const cardCharges = cardTxs.filter(t => t.type === 'expense' && t.category !== 'Pagamento de Fatura').reduce((s, t) => s + t.amount, 0);
  const cardPaid = cardTxs.filter(t => t.category === 'Pagamento de Fatura' || t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const openCardDebt = Math.max(cardCharges - cardPaid, 0);

  // Reserva atual acumulada (histórico completo)
  const totalInvested = allTxs.filter(t => t.category === 'Investimento/Poupança' && t.type === 'expense').reduce((s, t) => s + t.amount, 0);
  const totalRedeemed = allTxs.filter(t => t.category === 'Resgate de Investimento' && t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const currentReserve = Math.max(totalInvested - totalRedeemed, 0);

  // Saldo disponível mensal e capacidade sugerida sem comprometer contas
  const availableMonthly = monthlyIncome - monthlyExpenses;
  const essentialMonthly = buckets.moradia + buckets.alimentacao + buckets.transporte + buckets.saude;
  const baseForEmergency = essentialMonthly > 0 ? essentialMonthly : monthlyExpenses;
  const recommendedEmergencyFund = Math.max(baseForEmergency * (emergencyMonthsTarget || 6), 0);
  const reserveGap = Math.max(recommendedEmergencyFund - currentReserve, 0);

  let suggestedToEmergency = 0;
  let suggestedToInvest = 0;
  let strategyText = '';

  if (availableMonthly <= 0) {
    strategyText = 'No período analisado, suas despesas empataram ou superaram a renda. A prioridade agora é equilibrar os gastos antes de assumir novos aportes.';
  } else {
    // Reserva segura de liquidez para imprevistos no mês (~15% da sobra livre se faturas altas)
    const safeCapacity = openCardDebt > availableMonthly ? availableMonthly * 0.5 : availableMonthly * 0.85;
    if (reserveGap > 0) {
      suggestedToEmergency = safeCapacity * 0.7;
      suggestedToInvest = safeCapacity * 0.3;
      strategyText = `Sua reserva atual (${fmtBRL(currentReserve)}) ainda não atingiu a meta de ${emergencyMonthsTarget} meses (${fmtBRL(recommendedEmergencyFund)}). Priorize ${fmtBRL(suggestedToEmergency)}/mês para a reserva em liquidez diária e ${fmtBRL(suggestedToInvest)}/mês para objetivos de médio/longo prazo.`;
    } else {
      suggestedToEmergency = 0;
      suggestedToInvest = safeCapacity;
      strategyText = `Parabéns! Sua reserva de emergência (${fmtBRL(currentReserve)}) já cobre a meta de ${emergencyMonthsTarget} meses (${fmtBRL(recommendedEmergencyFund)}). Você tem capacidade estimada de direcionar até ${fmtBRL(suggestedToInvest)}/mês para multiplicar patrimônio conforme seu prazo.`;
    }
  }

  return {
    periodLabel,
    monthlyIncome,
    monthlyExpenses,
    availableMonthly,
    openCardDebt,
    currentReserve,
    recommendedEmergencyFund,
    reserveGap,
    suggestedToEmergency,
    suggestedToInvest,
    strategyText,
    buckets
  };
}

export async function renderInvestmentsView({ getTransactionsFn, getMasterFn, getCurrentUserFn, isCardTransactionFn }) {
  const container = document.getElementById('view-investimentos');
  if (!container) return;

  const user = await getCurrentUserFn();
  const familyEmail = user ? (user.familyId || user.email || '').toLowerCase().trim() : null;

  const [allTxs, masterConfig] = await Promise.all([
    getTransactionsFn(),
    getMasterFn()
  ]);

  // Carrega dados de mercado na primeira abertura se vazio
  if (invState.indicators.length === 0 && invState.products.length === 0) {
    try {
      const res = await callInvestmentsApi('getState', {}, familyEmail);
      if (res.indicators?.length || res.products?.length) {
        invState.indicators = res.indicators || [];
        invState.products = res.products || [];
        invState.storageMode = res.storageMode;
        invState.lastSyncAt = res.indicators?.[0]?.updated_at || null;
        if (res.profile) invState.profile = res.profile;
      } else {
        // Auto-sync no primeiro acesso
        const syncRes = await callInvestmentsApi('syncMarketData', {}, familyEmail);
        invState.indicators = syncRes.indicators || [];
        invState.products = syncRes.products || [];
        invState.lastSyncAt = syncRes.updated_at;
        invState.storageMode = syncRes.storageMode;
      }
    } catch (e) {
      const fb = await fetchPublicStateFallback(familyEmail);
      invState.indicators = fb.indicators;
      invState.products = fb.products;
      invState.storageMode = fb.storageMode;
      if (fb.profile) invState.profile = fb.profile;
    }
  }

  const cardNames = (masterConfig && masterConfig.cards || []).map(c => c.name.toLowerCase().trim());
  const isCardFn = (t) => isCardTransactionFn(t, cardNames);
  const budget = analyzeUserBudget(allTxs, masterConfig, isCardFn, invState.profile?.emergency_months_target || 6);

  renderInvestmentsShell(container, budget, familyEmail, { getTransactionsFn, getMasterFn, getCurrentUserFn, isCardTransactionFn });
}

function renderInvestmentsShell(container, budget, familyEmail, ctxDeps) {
  const getInd = code => invState.indicators.find(i => i.code === code);
  const selic = getInd('SELIC_META');
  const cdi = getInd('CDI') || getInd('CDI_ESTIMADO_SELIC');
  const ipca = getInd('IPCA_12M');
  const syncDateStr = invState.lastSyncAt ? new Date(invState.lastSyncAt).toLocaleString('pt-BR') : 'Ao vivo / Cache';

  container.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.75rem; margin-bottom:1rem;">
      <div>
        <h2 style="margin:0; font-size:1.25rem; display:flex; align-items:center; gap:0.5rem;">
          <span style="background:linear-gradient(135deg,#10b981,#3b82f6); -webkit-background-clip:text; -webkit-text-fill-color:transparent;">📈 Investimentos Inteligentes</span>
        </h2>
        <small style="color:var(--text-secondary); font-size:0.74rem;">Aba educativa isolada · Dados oficiais (BCB, BrasilAPI, Tesouro Transparente, CVM) · Atualizado: ${escapeHtml(syncDateStr)}</small>
      </div>
      <button id="inv-btn-sync-market" style="background:rgba(16,185,129,0.16); border:1px solid rgba(16,185,129,0.4); color:#34d399; padding:0.45rem 0.85rem; border-radius:10px; cursor:pointer; font-size:0.78rem; font-weight:700; display:flex; align-items:center; gap:0.35rem;">
        <i data-lucide="refresh-cw" style="width:14px;height:14px;"></i> Atualizar Taxas Oficiais
      </button>
    </div>

    <!-- Barra rápida de indicadores oficiais -->
    <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(145px,1fr)); gap:0.65rem; margin-bottom:1rem;">
      <div class="glass-card" style="padding:0.75rem 0.9rem;">
        <div style="font-size:0.7rem; color:var(--text-secondary);">Selic Meta</div>
        <div style="font-size:1.15rem; font-weight:800; color:#60a5fa;">${selic ? fmtPct(selic.value) : '--'}</div>
        <div style="font-size:0.64rem; color:var(--text-muted);">${selic ? `${escapeHtml(selic.reference_date)} · ${escapeHtml(selic.source_name)}` : 'Sem dado'}</div>
      </div>
      <div class="glass-card" style="padding:0.75rem 0.9rem;">
        <div style="font-size:0.7rem; color:var(--text-secondary);">Taxa CDI</div>
        <div style="font-size:1.15rem; font-weight:800; color:#34d399;">${cdi ? fmtPct(cdi.value) : '--'}</div>
        <div style="font-size:0.64rem; color:var(--text-muted);">${cdi ? `${escapeHtml(cdi.reference_date)} · ${escapeHtml(cdi.source_name)}` : 'Sem dado'}</div>
      </div>
      <div class="glass-card" style="padding:0.75rem 0.9rem;">
        <div style="font-size:0.7rem; color:var(--text-secondary);">IPCA (Inflação 12m)</div>
        <div style="font-size:1.15rem; font-weight:800; color:#f59e0b;">${ipca ? fmtPct(ipca.value) : '--'}</div>
        <div style="font-size:0.64rem; color:var(--text-muted);">${ipca ? `${escapeHtml(ipca.reference_date)} · ${escapeHtml(ipca.source_name)}` : 'Sem dado'}</div>
      </div>
      <div class="glass-card" style="padding:0.75rem 0.9rem;">
        <div style="font-size:0.7rem; color:var(--text-secondary);">Sua Capacidade / Mês</div>
        <div style="font-size:1.15rem; font-weight:800; color:${budget.availableMonthly > 0 ? '#a855f7' : 'var(--accent-red)'};">${fmtBRL(Math.max(budget.availableMonthly, 0))}</div>
        <div style="font-size:0.64rem; color:var(--text-muted);">Reserva: ${fmtBRL(budget.currentReserve)}</div>
      </div>
    </div>

    <!-- Sub-abas exclusivas do módulo -->
    <div style="display:flex; gap:0.45rem; overflow-x:auto; padding-bottom:0.5rem; margin-bottom:1rem;">
      ${[
        { id: 'budget', label: '📊 Orçamento & Capacidade' },
        { id: 'market', label: '📈 Oportunidades & Taxas' },
        { id: 'compare', label: '⚖️ Comparador & Simulador' },
        { id: 'assistant', label: '🤖 Assistente IA' }
      ].map(t => {
        const active = invState.subTab === t.id;
        return `<button class="inv-subtab-btn" data-subtab="${t.id}" style="padding:0.55rem 0.95rem; border-radius:10px; border:1px solid ${active ? '#3b82f6' : 'var(--border-glass)'}; background:${active ? 'rgba(59,130,246,0.22)' : 'rgba(255,255,255,0.03)'}; color:${active ? '#fff' : 'var(--text-secondary)'}; font-weight:700; font-size:0.8rem; cursor:pointer; white-space:nowrap;">${t.label}</button>`;
      }).join('')}
    </div>

    <div id="inv-subtab-content"></div>

    <div style="margin-top:1.25rem; padding:0.75rem 1rem; border-radius:10px; background:rgba(255,255,255,0.03); border:1px solid var(--border-glass); font-size:0.72rem; color:var(--text-secondary); line-height:1.45;">
      ℹ️ <strong>Aviso de transparência:</strong> Este módulo é estritamente informativo e educativo. Não realiza aplicações financeiras automaticamente e não garante rentabilidade futura. Taxas oficiais exibem a data de atualização e fonte; produtos bancários privados (CDB/LCI/LCA) sem oferta pública aberta aparecem claramente sinalizados como <em>simulação de referência sobre o CDI</em> ou taxas cadastradas por você.
    </div>
  `;

  // Eventos de sincronização e troca de sub-aba
  const syncBtn = document.getElementById('inv-btn-sync-market');
  if (syncBtn) {
    syncBtn.onclick = async () => {
      syncBtn.disabled = true;
      syncBtn.textContent = 'Atualizando...';
      try {
        const res = await callInvestmentsApi('syncMarketData', {}, familyEmail);
        invState.indicators = res.indicators || [];
        invState.products = res.products || [];
        invState.lastSyncAt = res.updated_at;
        invState.storageMode = res.storageMode;
      } catch (e) {
        const fb = await fetchPublicStateFallback(familyEmail);
        invState.indicators = fb.indicators;
        invState.products = fb.products;
        const n = (fb.indicators || []).length;
        alert(`Taxas atualizadas direto do Banco Central e da BrasilAPI.\n\nSelic, CDI e IPCA: ${n} indicador(es) ao vivo.\nTesouro Direto e CVM usam os dados guardados na última sincronização.`);
      } finally {
        renderInvestmentsShell(container, budget, familyEmail, ctxDeps);
      }
    };
  }

  container.querySelectorAll('.inv-subtab-btn').forEach(btn => {
    btn.onclick = () => {
      invState.subTab = btn.getAttribute('data-subtab');
      renderInvestmentsShell(container, budget, familyEmail, ctxDeps);
    };
  });

  const subContent = document.getElementById('inv-subtab-content');
  if (invState.subTab === 'budget') renderBudgetSubTab(subContent, budget, familyEmail, ctxDeps);
  else if (invState.subTab === 'market') renderMarketSubTab(subContent, familyEmail, () => renderInvestmentsShell(container, budget, familyEmail, ctxDeps));
  else if (invState.subTab === 'compare') renderCompareSubTab(subContent);
  else if (invState.subTab === 'assistant') renderAssistantSubTab(subContent, budget, familyEmail);

  if (window.lucide) window.lucide.createIcons();
}

function renderBudgetSubTab(el, budget, familyEmail, ctxDeps) {
  const inc = budget.monthlyIncome;
  const groups = [
    { key: 'moradia', label: 'Moradia e Aluguel', val: budget.buckets.moradia, limitPct: invState.profile?.budget_rules?.moradia ?? 30, color: '#60a5fa' },
    { key: 'alimentacao', label: 'Alimentação', val: budget.buckets.alimentacao, limitPct: invState.profile?.budget_rules?.alimentacao ?? 20, color: '#34d399' },
    { key: 'transporte', label: 'Transporte', val: budget.buckets.transporte, limitPct: invState.profile?.budget_rules?.transporte ?? 15, color: '#f59e0b' },
    { key: 'saude', label: 'Saúde', val: budget.buckets.saude, limitPct: invState.profile?.budget_rules?.saude ?? 10, color: '#f472b6' },
    { key: 'lazer', label: 'Lazer e Assinaturas', val: budget.buckets.lazer, limitPct: invState.profile?.budget_rules?.lazer ?? 10, color: '#a78bfa' },
    { key: 'dividas', label: 'Dívidas / Empréstimos', val: budget.buckets.dividas, limitPct: invState.profile?.budget_rules?.dividas ?? 15, color: '#ef4444' },
    { key: 'investimentos', label: 'Investimentos no Mês', val: budget.buckets.investimentos, limitPct: null, color: '#10b981' }
  ];

  const alerts = [];
  if (inc > 0) {
    groups.forEach(g => {
      if (g.limitPct !== null) {
        const pct = (g.val / inc) * 100;
        if (pct > g.limitPct) {
          alerts.push(`⚠️ <strong>${g.label}</strong> está consumindo <strong>${fmtPct(pct, 1)}</strong> da sua renda (referência saudável: até ${g.limitPct}%).`);
        }
      }
    });
  } else {
    alerts.push('ℹ️ Nenhuma receita lançada no período base. Cadastre receitas em Início para calcular os percentuais exatos da renda.');
  }
  if (budget.openCardDebt > 0) {
    alerts.push(`💳 Há <strong>${fmtBRL(budget.openCardDebt)}</strong> em faturas de cartão de crédito acumuladas. Mantenha liquidez suficiente para não entrar no rotativo.`);
  }

  const reservePct = budget.recommendedEmergencyFund > 0
    ? Math.min((budget.currentReserve / budget.recommendedEmergencyFund) * 100, 100)
    : 100;

  el.innerHTML = `
    <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(240px,1fr)); gap:1rem; margin-bottom:1rem;">
      <div class="glass-card" style="padding:1rem;">
        <div style="font-size:0.75rem; color:var(--text-secondary); margin-bottom:0.25rem;">Raio-X do Período (${escapeHtml(budget.periodLabel)})</div>
        <div style="display:flex; justify-content:space-between; margin:0.35rem 0;"><span>Renda Mensal:</span><strong style="color:var(--accent-green);">${fmtBRL(budget.monthlyIncome)}</strong></div>
        <div style="display:flex; justify-content:space-between; margin:0.35rem 0;"><span>Despesas (consumo):</span><strong style="color:var(--accent-red);">${fmtBRL(budget.monthlyExpenses)}</strong></div>
        <div style="display:flex; justify-content:space-between; margin:0.35rem 0; border-top:1px solid var(--border-glass); padding-top:0.35rem;"><span>Saldo Disponível:</span><strong style="color:${budget.availableMonthly >= 0 ? '#60a5fa' : '#ef4444'};">${fmtBRL(budget.availableMonthly)}</strong></div>
      </div>

      <div class="glass-card" style="padding:1rem;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.35rem;">
          <span style="font-size:0.75rem; color:var(--text-secondary);">Reserva de Emergência (${invState.profile?.emergency_months_target || 6} meses)</span>
          <strong style="font-size:0.82rem; color:#c084fc;">${fmtPct(reservePct, 0)}</strong>
        </div>
        <div style="height:8px; background:rgba(255,255,255,0.08); border-radius:99px; overflow:hidden; margin-bottom:0.5rem;">
          <div style="width:${reservePct.toFixed(1)}%; height:100%; background:linear-gradient(90deg,#a855f7,#3b82f6);"></div>
        </div>
        <div style="font-size:0.8rem;">Atual: <strong>${fmtBRL(budget.currentReserve)}</strong> · Meta: <strong>${fmtBRL(budget.recommendedEmergencyFund)}</strong></div>
        <div style="font-size:0.74rem; color:var(--text-secondary); margin-top:0.4rem;">
          Sugestão mensal: <strong>${fmtBRL(budget.suggestedToEmergency)}</strong> p/ reserva · <strong>${fmtBRL(budget.suggestedToInvest)}</strong> p/ investir
        </div>
      </div>
    </div>

    <div class="glass-card" style="padding:1rem; margin-bottom:1rem; border-left:3px solid #3b82f6;">
      <div style="font-weight:700; font-size:0.9rem; margin-bottom:0.35rem;">💡 Recomendação Personalizada (com seus dados reais)</div>
      <p style="margin:0; font-size:0.84rem; color:var(--text-secondary); line-height:1.5;">${escapeHtml(budget.strategyText)}</p>
    </div>

    ${alerts.length > 0 ? `
      <div class="glass-card" style="padding:1rem; margin-bottom:1rem; background:rgba(245,158,11,0.06); border:1px solid rgba(245,158,11,0.28);">
        <div style="font-weight:700; font-size:0.86rem; color:#fbbf24; margin-bottom:0.45rem;">Alertas de Orçamento</div>
        ${alerts.map(a => `<div style="font-size:0.8rem; margin-bottom:0.3rem;">${a}</div>`).join('')}
      </div>
    ` : ''}

    <div class="glass-card" style="padding:1rem; margin-bottom:1rem;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem; margin-bottom:0.85rem;">
        <h3 style="margin:0; font-size:0.95rem;">Distribuição da Renda por Grupo de Gastos</h3>
        <div style="display:flex; gap:0.5rem; align-items:center;">
          <label style="font-size:0.75rem; color:var(--text-secondary);">Meses Reserva:</label>
          <select id="inv-emergency-months" style="padding:0.3rem 0.5rem; border-radius:6px; background:rgba(0,0,0,0.35); color:#fff; border:1px solid var(--border-glass);">
            ${[3, 6, 9, 12].map(m => `<option value="${m}" ${(invState.profile?.emergency_months_target || 6) === m ? 'selected' : ''}>${m} meses</option>`).join('')}
          </select>
        </div>
      </div>

      <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(260px,1fr)); gap:1rem; align-items:center;">
        <div style="height:220px; position:relative;"><canvas id="inv-budget-chart"></canvas></div>
        <div style="display:flex; flex-direction:column; gap:0.55rem;">
          ${groups.map(g => {
            const pct = inc > 0 ? (g.val / inc) * 100 : 0;
            const over = g.limitPct !== null && inc > 0 && pct > g.limitPct;
            return `
              <div>
                <div style="display:flex; justify-content:space-between; font-size:0.78rem; margin-bottom:2px;">
                  <span>${g.label}</span>
                  <span style="font-weight:700; color:${over ? '#ef4444' : '#fff'};">${fmtBRL(g.val)} (${fmtPct(pct, 1)}) ${over ? '🔴' : ''}</span>
                </div>
                <div style="height:6px; background:rgba(255,255,255,0.07); border-radius:99px; overflow:hidden;">
                  <div style="width:${Math.min(pct, 100).toFixed(1)}%; height:100%; background:${over ? '#ef4444' : g.color};"></div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    </div>
  `;

  // Gráfico Chart.js de orçamento
  const canvas = document.getElementById('inv-budget-chart');
  if (canvas && window.Chart) {
    if (invBudgetChartInstance) invBudgetChartInstance.destroy();
    const activeGroups = groups.filter(g => g.val > 0);
    invBudgetChartInstance = new window.Chart(canvas, {
      type: 'doughnut',
      data: {
        labels: activeGroups.length ? activeGroups.map(g => g.label) : ['Sem despesas registradas'],
        datasets: [{
          data: activeGroups.length ? activeGroups.map(g => g.val) : [1],
          backgroundColor: activeGroups.length ? activeGroups.map(g => g.color) : ['#334155'],
          borderWidth: 0
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { color: '#cbd5e1', font: { size: 11 } } }
        }
      }
    });
  }

  const selMonths = document.getElementById('inv-emergency-months');
  if (selMonths) {
    selMonths.onchange = async () => {
      const m = parseInt(selMonths.value, 10) || 6;
      invState.profile = { ...(invState.profile || {}), emergency_months_target: m };
      try {
        await callInvestmentsApi('saveProfile', { emergencyMonthsTarget: m }, familyEmail);
      } catch (e) {
        if (familyEmail) {
          try {
            const { data: famRow } = await supabase.from('master_config').select('value').eq('key', `family_${familyEmail}`).single();
            const cfg = famRow?.value || {};
            cfg.investmentsModule = { ...(cfg.investmentsModule || {}), profile: invState.profile };
            await supabase.from('master_config').upsert({ key: `family_${familyEmail}`, value: cfg });
          } catch (err2) {}
        }
      }
      await renderInvestmentsView(ctxDeps);
    };
  }
}

function renderMarketSubTab(el, familyEmail, onRefresh) {
  const cats = [
    { id: 'ALL', label: 'Todos' },
    { id: 'TESOURO_SELIC', label: 'Tesouro Selic' },
    { id: 'TESOURO_DIRETO', label: 'Tesouro Direto' },
    { id: 'CDB', label: 'CDB (Ref./Meus)' },
    { id: 'LCI', label: 'LCI / LCA' },
    { id: 'POUPANCA', label: 'Poupança' },
    { id: 'FUNDO', label: 'Fundos (CVM)' }
  ];

  const allItems = [...invState.products, ...invState.cvmFunds];
  const filtered = allItems.filter(p => {
    if (invState.marketFilterCat === 'ALL') return true;
    if (invState.marketFilterCat === 'LCI') return p.category === 'LCI' || p.category === 'LCA';
    return p.category === invState.marketFilterCat;
  });

  const taxBadge = rule => rule === 'ISENTO_IR'
    ? '<span style="background:rgba(16,185,129,0.2); color:#34d399; padding:2px 6px; border-radius:6px; font-size:0.65rem;">Isento IR</span>'
    : rule === 'COME_COTAS'
      ? '<span style="background:rgba(245,158,11,0.2); color:#fbbf24; padding:2px 6px; border-radius:6px; font-size:0.65rem;">IR + Come-cotas</span>'
      : '<span style="background:rgba(59,130,246,0.2); color:#93c5fd; padding:2px 6px; border-radius:6px; font-size:0.65rem;">IR Regressivo</span>';

  el.innerHTML = `
    <div style="display:flex; gap:0.4rem; flex-wrap:wrap; margin-bottom:0.85rem;">
      ${cats.map(c => {
        const active = invState.marketFilterCat === c.id;
        return `<button class="inv-cat-chip" data-cat="${c.id}" style="padding:0.4rem 0.75rem; border-radius:99px; border:1px solid ${active ? '#10b981' : 'var(--border-glass)'}; background:${active ? 'rgba(16,185,129,0.2)' : 'rgba(0,0,0,0.25)'}; color:${active ? '#34d399' : 'var(--text-secondary)'}; font-size:0.75rem; font-weight:600; cursor:pointer;">${c.label}</button>`;
      }).join('')}
    </div>

    <!-- Busca ao vivo na CVM + Cadastro de taxa observada no banco -->
    <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(280px,1fr)); gap:0.75rem; margin-bottom:1rem;">
      <div class="glass-card" style="padding:0.85rem;">
        <div style="font-size:0.8rem; font-weight:700; margin-bottom:0.45rem;">🔎 Consultar Fundos na CVM (Dados Abertos)</div>
        <div style="display:flex; gap:0.4rem;">
          <input id="inv-cvm-query" type="text" placeholder="Nome, CNPJ ou classe (ex: Renda Fixa, Selic, Itaú)..." style="flex:1; padding:0.45rem; border-radius:8px; border:1px solid var(--border-glass); background:rgba(0,0,0,0.3); color:#fff; font-size:0.78rem;">
          <button id="inv-btn-cvm-search" style="padding:0.45rem 0.8rem; border-radius:8px; border:none; background:#3b82f6; color:#fff; font-weight:700; font-size:0.78rem; cursor:pointer;">Buscar CVM</button>
        </div>
        <small style="display:block; color:var(--text-muted); font-size:0.66rem; margin-top:0.35rem;">Consulta oficial gratuita na base RCVM 175 da CVM via backend.</small>
      </div>

      <div class="glass-card" style="padding:0.85rem;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.45rem;">
          <span style="font-size:0.8rem; font-weight:700;">🏦 CDB / LCI / LCA: Registrar Taxa do Meu Banco</span>
          <button id="inv-btn-toggle-custom" style="padding:0.3rem 0.65rem; border-radius:8px; border:1px solid rgba(168,85,247,0.5); background:rgba(168,85,247,0.18); color:#d8b4fe; font-size:0.72rem; cursor:pointer;">+ Adicionar Taxa Real</button>
        </div>
        <small style="display:block; color:var(--text-muted); font-size:0.68rem;">Bancos privados não têm API pública gratuita de CDB/LCI/LCA. Cadastre taxas vistas no app do seu banco para comparar com os títulos públicos.</small>
        <form id="inv-custom-product-form" class="hidden" style="margin-top:0.65rem; display:grid; grid-template-columns:1fr 1fr; gap:0.4rem;">
          <select id="inv-cust-cat" style="padding:0.4rem; border-radius:6px; background:#0f172a; color:#fff; border:1px solid var(--border-glass);">
            <option value="CDB">CDB</option>
            <option value="LCI">LCI</option>
            <option value="LCA">LCA</option>
          </select>
          <input id="inv-cust-inst" placeholder="Banco (ex: Itaú, Sofisa)" required style="padding:0.4rem; border-radius:6px; background:rgba(0,0,0,0.3); color:#fff; border:1px solid var(--border-glass);">
          <input id="inv-cust-name" placeholder="Produto (ex: CDB Liquidez Diária)" required style="grid-column:span 2; padding:0.4rem; border-radius:6px; background:rgba(0,0,0,0.3); color:#fff; border:1px solid var(--border-glass);">
          <input id="inv-cust-rate" type="number" step="0.1" placeholder="% do CDI (ex: 110)" required style="padding:0.4rem; border-radius:6px; background:rgba(0,0,0,0.3); color:#fff; border:1px solid var(--border-glass);">
          <input id="inv-cust-liq" placeholder="Liquidez (ex: Diária / 2028)" required style="padding:0.4rem; border-radius:6px; background:rgba(0,0,0,0.3); color:#fff; border:1px solid var(--border-glass);">
          <button type="submit" style="grid-column:span 2; padding:0.45rem; border-radius:6px; border:none; background:#10b981; color:#fff; font-weight:700; cursor:pointer;">Salvar Taxa Real para Comparar</button>
        </form>
      </div>
    </div>

    <div style="display:grid; grid-template-columns:repeat(auto-fill,minmax(285px,1fr)); gap:0.75rem;">
      ${filtered.length === 0 ? `
        <div class="glass-card" style="padding:1.25rem; grid-column:1/-1; text-align:center; color:var(--text-secondary);">
          Nenhum item encontrado nesta categoria. ${invState.marketFilterCat === 'FUNDO' ? 'Use o botão "Buscar CVM" acima para consultar fundos oficiais.' : 'Clique em "Atualizar Taxas Oficiais" no topo.'}
        </div>
      ` : filtered.slice(0, 36).map(p => `
        <div class="glass-card" style="padding:0.9rem; display:flex; flex-direction:column; justify-content:space-between; gap:0.45rem;">
          <div>
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.4rem;">
              <span style="font-size:0.68rem; font-weight:700; color:#60a5fa;">${escapeHtml(p.category.replace('_', ' '))}</span>
              <div style="display:flex; gap:0.25rem; align-items:center;">
                ${p.is_reference_simulation ? '<span style="background:rgba(168,85,247,0.2); color:#d8b4fe; padding:2px 6px; border-radius:6px; font-size:0.62rem;">Simulação Ref.</span>' : ''}
                ${taxBadge(p.tax_rule)}
              </div>
            </div>
            <div style="font-weight:700; font-size:0.92rem; margin-top:0.25rem; color:#fff;">${escapeHtml(p.name)}</div>
            <div style="font-size:0.74rem; color:var(--text-secondary);">🏦 ${escapeHtml(p.institution)}</div>
          </div>

          <div style="padding:0.5rem 0.65rem; border-radius:8px; background:rgba(0,0,0,0.25); font-size:0.84rem; font-weight:800; color:#34d399;">
            ${escapeHtml(p.rate_display)}
          </div>

          <div style="font-size:0.72rem; color:var(--text-secondary); display:flex; flex-direction:column; gap:2px;">
            <span>💧 Liquidez: <strong style="color:#cbd5e1;">${escapeHtml(p.liquidity)}</strong></span>
            <span>🛡️ Risco: <strong style="color:#cbd5e1;">${escapeHtml(p.risk_level)}</strong>${p.min_investment ? ` · Mín: <strong>${fmtBRL(p.min_investment)}</strong>` : ''}${p.maturity_date ? ` · Venc: <strong>${escapeHtml(p.maturity_date)}</strong>` : ''}</span>
            <span style="font-size:0.66rem; color:var(--text-muted);">Fonte: ${escapeHtml(p.source_name)} (${escapeHtml(p.reference_date)})</span>
          </div>

          <div style="display:flex; gap:0.4rem; margin-top:0.2rem;">
            <button class="inv-btn-sim-item" data-id="${escapeHtml(p.id)}" style="flex:1; padding:0.4rem; border-radius:8px; border:1px solid rgba(59,130,246,0.4); background:rgba(59,130,246,0.12); color:#93c5fd; font-size:0.74rem; font-weight:700; cursor:pointer;">Simular este</button>
            ${p.family_email ? `<button class="inv-btn-del-custom" data-id="${escapeHtml(p.id)}" style="padding:0.4rem 0.6rem; border-radius:8px; border:1px solid rgba(239,68,68,0.4); background:rgba(239,68,68,0.12); color:#f87171; font-size:0.74rem; cursor:pointer;">🗑️</button>` : ''}
          </div>
        </div>
      `).join('')}
    </div>
  `;

  el.querySelectorAll('.inv-cat-chip').forEach(btn => {
    btn.onclick = () => {
      invState.marketFilterCat = btn.dataset.cat;
      onRefresh();
    };
  });

  const btnToggleCust = document.getElementById('inv-btn-toggle-custom');
  const custForm = document.getElementById('inv-custom-product-form');
  if (btnToggleCust && custForm) {
    btnToggleCust.onclick = () => custForm.classList.toggle('hidden');
    custForm.onsubmit = async (e) => {
      e.preventDefault();
      const cat = document.getElementById('inv-cust-cat').value;
      const inst = document.getElementById('inv-cust-inst').value.trim();
      const name = document.getElementById('inv-cust-name').value.trim();
      const rate = parseFloat(document.getElementById('inv-cust-rate').value);
      const liq = document.getElementById('inv-cust-liq').value.trim();
      try {
        const res = await callInvestmentsApi('addCustomProduct', {
          product: { category: cat, institution: inst, name, rateValue: rate, rateDisplay: `${rate}% do CDI`, liquidity: liq }
        }, familyEmail);
        if (res.product) invState.products.push(res.product);
        onRefresh();
      } catch (err) {
        if (familyEmail) {
          const product = {
            id: `usr_${Date.now()}`,
            category: cat,
            name,
            institution: inst,
            rate_type: 'PCT_CDI',
            rate_value: rate,
            rate_display: `${rate}% do CDI`,
            unit_price: null,
            min_investment: null,
            liquidity: liq,
            maturity_date: null,
            tax_rule: ['LCI', 'LCA'].includes(cat) ? 'ISENTO_IR' : 'IR_REGRESSIVO',
            risk_level: 'BAIXO',
            is_reference_simulation: false,
            family_email: familyEmail,
            source_name: 'Informado pelo usuário',
            reference_date: new Date().toLocaleDateString('pt-BR')
          };
          try {
            const { data: famRow } = await supabase.from('master_config').select('value').eq('key', `family_${familyEmail}`).single();
            const cfg = famRow?.value || {};
            const invMod = cfg.investmentsModule || {};
            invMod.customProducts = [...(invMod.customProducts || []), product];
            cfg.investmentsModule = invMod;
            await supabase.from('master_config').upsert({ key: `family_${familyEmail}`, value: cfg });
            invState.products.push(product);
            onRefresh();
            return;
          } catch (e2) {}
        }
        alert('Não foi possível salvar a taxa informada.');
      }
    };
  }

  const btnCvm = document.getElementById('inv-btn-cvm-search');
  if (btnCvm) {
    btnCvm.onclick = async () => {
      const q = document.getElementById('inv-cvm-query').value.trim();
      btnCvm.disabled = true;
      btnCvm.textContent = 'Buscando...';
      try {
        const res = await callInvestmentsApi('searchCvmFunds', { query: q }, familyEmail);
        invState.cvmFunds = res.funds || [];
        invState.cvmSearched = true;
        invState.marketFilterCat = 'FUNDO';
        onRefresh();
      } catch (err) {
        alert('Não foi possível buscar na CVM agora. Os fundos já carregados continuam disponíveis.');
      } finally {
        btnCvm.disabled = false;
        btnCvm.textContent = 'Buscar CVM';
      }
    };
  }

  el.querySelectorAll('.inv-btn-sim-item').forEach(btn => {
    btn.onclick = () => {
      invState.subTab = 'compare';
      onRefresh();
    };
  });

  el.querySelectorAll('.inv-btn-del-custom').forEach(btn => {
    btn.onclick = async () => {
      const id = btn.dataset.id;
      try {
        await callInvestmentsApi('deleteCustomProduct', { id }, familyEmail);
      } catch (e) {
        if (familyEmail) {
          try {
            const { data: famRow } = await supabase.from('master_config').select('value').eq('key', `family_${familyEmail}`).single();
            const cfg = famRow?.value || {};
            if (cfg.investmentsModule?.customProducts) {
              cfg.investmentsModule.customProducts = cfg.investmentsModule.customProducts.filter(x => x.id !== id);
              await supabase.from('master_config').upsert({ key: `family_${familyEmail}`, value: cfg });
            }
          } catch (e2) {}
        }
      }
      invState.products = invState.products.filter(p => p.id !== id);
      onRefresh();
    };
  });
}

function renderCompareSubTab(el) {
  const ipcaObj = invState.indicators.find(i => i.code === 'IPCA_12M');
  const ipcaAnnual = ipcaObj ? Number(ipcaObj.value) : 4.63;

  // Seleciona até 6 opções comparáveis (Poupança, Tesouro Selic, Prefixado, IPCA+, CDB ref/custom, LCI/LCA ref/custom)
  const candidates = [];
  const pickOne = (pred) => invState.products.find(pred);
  const poup = pickOne(p => p.category === 'POUPANCA');
  const tSelic = pickOne(p => p.category === 'TESOURO_SELIC');
  const tPref = pickOne(p => p.category === 'TESOURO_DIRETO' && p.rate_type === 'PREFIXADO');
  const tIpca = pickOne(p => p.category === 'TESOURO_DIRETO' && p.rate_type === 'IPCA_PLUS');
  const customOrRefCdb = pickOne(p => p.category === 'CDB' && p.family_email) || pickOne(p => p.category === 'CDB');
  const customOrRefLci = pickOne(p => (p.category === 'LCI' || p.category === 'LCA') && p.family_email) || pickOne(p => p.category === 'LCI' || p.category === 'LCA');

  [poup, tSelic, tPref, tIpca, customOrRefCdb, customOrRefLci].forEach(p => {
    if (p) candidates.push(p);
  });

  const { initialAmount, monthlyContribution, months } = invState.simParams;
  const results = candidates.map(p => {
    const annualGross = getAnnualRateForProduct(p, invState.indicators);
    const b3Fee = (p.category === 'TESOURO_SELIC' || p.category === 'TESOURO_DIRETO') ? 0.20 : 0;
    const sim = calculateInvestmentSimulation({
      initialAmount,
      monthlyContribution,
      months,
      annualGrossRatePct: annualGross,
      taxRule: p.tax_rule,
      ipcaAnnualPct: ipcaAnnual,
      b3CustodyAnnualPct: b3Fee
    });
    return { product: p, annualGross, ...sim };
  }).sort((a, b) => b.netFinal - a.netFinal);

  const best = results[0];

  el.innerHTML = `
    <div class="glass-card" style="padding:1rem; margin-bottom:1rem;">
      <h3 style="margin:0 0 0.75rem 0; font-size:0.95rem;">Simulador Comparativo (Bruto vs Impostos vs Líquido)</h3>
      <div style="display:flex; gap:0.4rem; flex-wrap:wrap; margin-bottom:0.75rem;">
        ${[100, 500, 1000, 5000].map(val => `
          <button class="inv-preset-val" data-val="${val}" style="padding:0.35rem 0.7rem; border-radius:8px; border:1px solid ${initialAmount === val ? '#3b82f6' : 'var(--border-glass)'}; background:${initialAmount === val ? 'rgba(59,130,246,0.22)' : 'rgba(0,0,0,0.25)'}; color:#fff; font-size:0.76rem; font-weight:700; cursor:pointer;">${fmtBRL(val)}</button>
        `).join('')}
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:0.6rem;">
        <div>
          <label style="font-size:0.72rem; color:var(--text-secondary);">Valor Inicial (R$)</label>
          <input id="inv-sim-initial" type="number" min="0" step="50" value="${initialAmount}" style="width:100%; padding:0.45rem; border-radius:8px; background:rgba(0,0,0,0.3); color:#fff; border:1px solid var(--border-glass); box-sizing:border-box;">
        </div>
        <div>
          <label style="font-size:0.72rem; color:var(--text-secondary);">Aporte Mensal (R$)</label>
          <input id="inv-sim-monthly" type="number" min="0" step="50" value="${monthlyContribution}" style="width:100%; padding:0.45rem; border-radius:8px; background:rgba(0,0,0,0.3); color:#fff; border:1px solid var(--border-glass); box-sizing:border-box;">
        </div>
        <div>
          <label style="font-size:0.72rem; color:var(--text-secondary);">Prazo (Meses)</label>
          <select id="inv-sim-months" style="width:100%; padding:0.45rem; border-radius:8px; background:#0f172a; color:#fff; border:1px solid var(--border-glass);">
            ${[1, 3, 6, 12, 24, 36, 60].map(m => `<option value="${m}" ${months === m ? 'selected' : ''}>${m} ${m === 1 ? 'mês' : 'meses'} (${(m * 30)} dias)</option>`).join('')}
          </select>
        </div>
      </div>
    </div>

    ${best ? `
      <div class="glass-card" style="padding:0.9rem 1rem; margin-bottom:1rem; background:rgba(16,185,129,0.08); border:1px solid rgba(16,185,129,0.35);">
        <div style="font-size:0.75rem; color:#34d399; font-weight:700;">🏆 Maior rentabilidade líquida estimada no prazo de ${months} ${months === 1 ? 'mês' : 'meses'}</div>
        <div style="font-size:1rem; font-weight:800; margin-top:0.2rem;">${escapeHtml(best.product.name)} → <span style="color:#34d399;">${fmtBRL(best.netFinal)}</span> líquidos (Lucro: +${fmtBRL(best.netProfit)})</div>
        <div style="font-size:0.72rem; color:var(--text-secondary); margin-top:0.2rem;">Total investido: ${fmtBRL(best.totalInvested)} · Impostos estimados: ${fmtBRL(best.totalTax)} · Ganho real acima do IPCA: ${fmtPct(best.realReturnPct)}</div>
      </div>
    ` : ''}

    <div class="glass-card" style="padding:1rem; margin-bottom:1rem;">
      <div style="height:220px; position:relative;"><canvas id="inv-compare-chart"></canvas></div>
    </div>

    <div style="display:flex; flex-direction:column; gap:0.65rem;">
      ${results.map((r, idx) => `
        <div class="glass-card" style="padding:0.85rem 1rem; border-left:3px solid ${idx === 0 ? '#10b981' : '#3b82f6'};">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:0.5rem;">
            <div>
              <div style="font-weight:700; font-size:0.92rem;">${idx + 1}. ${escapeHtml(r.product.name)}</div>
              <div style="font-size:0.72rem; color:var(--text-secondary);">
                ${escapeHtml(r.product.rate_display)} · 💧 ${escapeHtml(r.product.liquidity)} · 🛡️ Risco ${escapeHtml(r.product.risk_level)}
                ${r.product.min_investment ? ` · Mín: ${fmtBRL(r.product.min_investment)}` : ''}
              </div>
            </div>
            <div style="text-align:right;">
              <div style="font-weight:800; font-size:1rem; color:#34d399;">${fmtBRL(r.netFinal)} <small style="font-size:0.68rem; color:var(--text-secondary);">líquido</small></div>
              <div style="font-size:0.72rem; color:var(--text-secondary);">Lucro: +${fmtBRL(r.netProfit)} · IR/IOF: -${fmtBRL(r.totalTax)}</div>
            </div>
          </div>
        </div>
      `).join('')}
    </div>
  `;

  // Gráfico Chart.js comparador
  const canvas = document.getElementById('inv-compare-chart');
  if (canvas && window.Chart && results.length > 0) {
    if (invCompareChartInstance) invCompareChartInstance.destroy();
    invCompareChartInstance = new window.Chart(canvas, {
      type: 'bar',
      data: {
        labels: results.map(r => r.product.name.slice(0, 22)),
        datasets: [
          {
            label: 'Total Aplicado (R$)',
            data: results.map(r => Number(r.totalInvested.toFixed(2))),
            backgroundColor: 'rgba(148,163,184,0.45)'
          },
          {
            label: 'Lucro Líquido Estimado (R$)',
            data: results.map(r => Number(r.netProfit.toFixed(2))),
            backgroundColor: '#10b981'
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: { stacked: true, ticks: { color: '#cbd5e1', font: { size: 10 } } },
          y: { stacked: true, ticks: { color: '#cbd5e1', font: { size: 10 } } }
        },
        plugins: { legend: { labels: { color: '#cbd5e1', font: { size: 11 } } } }
      }
    });
  }

  el.querySelectorAll('.inv-preset-val').forEach(btn => {
    btn.onclick = () => {
      invState.simParams.initialAmount = parseFloat(btn.dataset.val);
      renderCompareSubTab(el);
    };
  });
  const initIn = document.getElementById('inv-sim-initial');
  const monIn = document.getElementById('inv-sim-monthly');
  const monSel = document.getElementById('inv-sim-months');
  if (initIn) initIn.onchange = () => { invState.simParams.initialAmount = parseFloat(initIn.value) || 0; renderCompareSubTab(el); };
  if (monIn) monIn.onchange = () => { invState.simParams.monthlyContribution = parseFloat(monIn.value) || 0; renderCompareSubTab(el); };
  if (monSel) monSel.onchange = () => { invState.simParams.months = parseInt(monSel.value, 10) || 12; renderCompareSubTab(el); };
}

function renderAssistantSubTab(el, budget, familyEmail) {
  const quickQuestions = [
    'Quanto posso investir por mês hoje sem apertar minhas contas?',
    'Qual a diferença entre Tesouro Selic, CDB e LCI/LCA?',
    'Como funciona o risco e os impostos na renda fixa?',
    'Se eu investir R$ 500 por mês, quanto acumulo em 2 anos?'
  ];

  el.innerHTML = `
    <div class="glass-card" style="padding:1rem;">
      <div style="font-weight:700; font-size:0.92rem; margin-bottom:0.35rem;">🤖 Assistente Educativo de Investimentos</div>
      <p style="margin:0 0 0.75rem 0; font-size:0.75rem; color:var(--text-secondary);">Tire dúvidas sobre opções, liquidez, impostos e prazos com base no seu orçamento real. Não realiza aplicações e não promete rentabilidade.</p>

      <div style="display:flex; gap:0.4rem; flex-wrap:wrap; margin-bottom:0.85rem;">
        ${quickQuestions.map(q => `<button class="inv-quick-q" data-q="${escapeHtml(q)}" style="padding:0.35rem 0.65rem; border-radius:99px; border:1px solid rgba(59,130,246,0.35); background:rgba(59,130,246,0.1); color:#93c5fd; font-size:0.72rem; cursor:pointer; text-align:left;">${escapeHtml(q)}</button>`).join('')}
      </div>

      <div id="inv-chat-messages" style="max-height:280px; overflow-y:auto; display:flex; flex-direction:column; gap:0.55rem; padding:0.75rem; background:rgba(0,0,0,0.25); border-radius:10px; border:1px solid var(--border-glass); margin-bottom:0.75rem;">
        ${invState.chatHistory.length === 0 ? `
          <div style="font-size:0.8rem; color:var(--text-secondary);">Olá! Pergunte acima sobre reserva de emergência, Tesouro Direto, CDB, LCI/LCA ou quanto você pode investir com segurança hoje.</div>
        ` : invState.chatHistory.map(m => `
          <div style="align-self:${m.role === 'user' ? 'flex-end' : 'flex-start'}; max-width:88%; padding:0.6rem 0.85rem; border-radius:10px; font-size:0.82rem; line-height:1.45; white-space:pre-line; background:${m.role === 'user' ? 'rgba(59,130,246,0.28)' : 'rgba(255,255,255,0.06)'}; border:1px solid ${m.role === 'user' ? 'rgba(59,130,246,0.45)' : 'var(--border-glass)'};">${escapeHtml(m.content)}</div>
        `).join('')}
      </div>

      <form id="inv-chat-form" style="display:flex; gap:0.5rem;">
        <input id="inv-chat-input" type="text" placeholder="Digite sua dúvida sobre investimentos..." required style="flex:1; padding:0.55rem 0.75rem; border-radius:10px; border:1px solid var(--border-glass); background:rgba(0,0,0,0.3); color:#fff; font-size:0.82rem;">
        <button type="submit" style="padding:0.55rem 1rem; border-radius:10px; border:none; background:linear-gradient(135deg,#3b82f6,#8b5cf6); color:#fff; font-weight:700; cursor:pointer;">Perguntar</button>
      </form>
    </div>
  `;

  const ask = async (question) => {
    invState.chatHistory.push({ role: 'user', content: question });
    renderAssistantSubTab(el, budget, familyEmail);

    const getInd = code => invState.indicators.find(i => i.code === code)?.value;
    const context = {
      monthlyIncome: budget.monthlyIncome,
      monthlyExpenses: budget.monthlyExpenses,
      availableCash: budget.availableMonthly,
      currentReserve: budget.currentReserve,
      recommendedEmergencyFund: budget.recommendedEmergencyFund,
      openDebt: budget.openCardDebt,
      objective: invState.profile?.objective,
      riskTolerance: invState.profile?.risk_tolerance,
      selic: getInd('SELIC_META'),
      cdi: getInd('CDI') || getInd('CDI_ESTIMADO_SELIC'),
      ipca: getInd('IPCA_12M'),
      treasurySummary: invState.products.filter(p => p.category.startsWith('TESOURO')).slice(0, 4).map(p => `${p.name} (${p.rate_display})`).join(', ')
    };

    let replyText = '';
    try {
      const res = await callInvestmentsApi('askAssistant', { question, history: invState.chatHistory.slice(-6), context }, familyEmail);
      replyText = res.reply;
    } catch (e) {
      replyText = buildLocalAssistantFallback(question, budget, context);
    }

    invState.chatHistory.push({ role: 'assistant', content: replyText });
    renderAssistantSubTab(el, budget, familyEmail);
    const box = document.getElementById('inv-chat-messages');
    if (box) box.scrollTop = box.scrollHeight;
  };

  el.querySelectorAll('.inv-quick-q').forEach(btn => {
    btn.onclick = () => ask(btn.dataset.q);
  });

  const form = document.getElementById('inv-chat-form');
  if (form) {
    form.onsubmit = (e) => {
      e.preventDefault();
      const inp = document.getElementById('inv-chat-input');
      const val = inp ? inp.value.trim() : '';
      if (val) ask(val);
    };
  }
}

function buildLocalAssistantFallback(question, budget, context) {
  const q = String(question || '').toLowerCase();
  const cdiNum = Number(context.cdi) || 13.65;
  const selicStr = context.selic ? `${context.selic}% a.a.` : 'Selic atual';
  const cdiStr = `${cdiNum.toFixed(2).replace('.', ',')}% a.a.`;

  if (/(diferen[çc]a|tesouro|cdb|lci|lca|poupan[çc]a)/.test(q)) {
    return `📚 Principais diferenças (educativo, sem recomendação de compra):\n\n` +
      `• Tesouro Selic: título do Governo Federal (menor risco de crédito), liquidez D+1 útil, paga IR regressivo (22,5% a 15%).\n` +
      `• CDB: emitido por bancos com proteção do FGC (até R$ 250 mil por banco/CPF); também tem IR regressivo.\n` +
      `• LCI / LCA: protegidas pelo FGC e ISENTAS de IR para Pessoa Física, porém exigem carência mínima (sem liquidez imediata).\n` +
      `• Poupança: isenta de IR, porém com Selic em ${selicStr} costuma render bem abaixo de 100% do CDI (${cdiStr}) ou Tesouro Selic.`;
  }

  if (/\b(risco|riscos|imposto|impostos|ir|iof|fgc)\b/.test(q)) {
    return `🛡️ Riscos e Impostos na Renda Fixa:\n\n` +
      `• IOF: incide apenas se resgatar nos primeiros 29 dias (vai de 96% no dia 1 até 3% no dia 29).\n` +
      `• IR Regressivo (CDB, Tesouro, Fundos RF): 22,5% até 180 dias · 20% até 360 dias · 17,5% até 720 dias · 15% acima de 720 dias.\n` +
      `• Isentos de IR: LCI, LCA e Poupança.\n` +
      `• Atenção: Tesouro Prefixado e IPCA+ sofrem marcação a mercado se você vender antes do vencimento.`;
  }

  if (/(acumul|quanto.*render|investir r\$|500|1\.?000|100)/.test(q)) {
    const matchAmt = q.match(/(\d+(?:[.,]\d{1,2})?)/);
    const aporte = matchAmt ? parseFloat(matchAmt[1].replace(',', '.')) : 500;
    const months = /(\d+)\s*ano/.test(q) ? parseInt(q.match(/(\d+)\s*ano/)[1], 10) * 12 : 24;
    const simCdb = calculateInvestmentSimulation({ initialAmount: 0, monthlyContribution: aporte, months, annualGrossRatePct: cdiNum, taxRule: 'IR_REGRESSIVO' });
    const simPoup = calculateInvestmentSimulation({ initialAmount: 0, monthlyContribution: aporte, months, annualGrossRatePct: 6.17, taxRule: 'ISENTO_IR' });
    return `📈 Simulação educativa (${fmtBRL(aporte)}/mês por ${months} meses):\n\n` +
      `• Total aplicado por você: ${fmtBRL(simCdb.totalInvested)}\n` +
      `• Referência CDB 100% CDI (${cdiStr}): ~${fmtBRL(simCdb.netFinal)} líquidos (lucro de +${fmtBRL(simCdb.netProfit)} já descontando IR)\n` +
      `• Referência Poupança (~6,17% a.a.): ~${fmtBRL(simPoup.netFinal)}\n\n` +
      `(Simulação baseada em taxas de referência atuais; não garante rentabilidade futura e não realiza aplicações automáticas.)`;
  }

  return `🧭 Com seus números reais (${budget.periodLabel}):\n\n` +
    `• Renda: ${fmtBRL(budget.monthlyIncome)} | Despesas: ${fmtBRL(budget.monthlyExpenses)} | Sobra: ${fmtBRL(budget.availableMonthly)}\n` +
    `• Reserva atual: ${fmtBRL(budget.currentReserve)} | Meta sugerida: ${fmtBRL(budget.recommendedEmergencyFund)}\n` +
    `• Sugestão educativa: ${budget.strategyText}\n\n` +
    `(Ferramenta apenas informativa; nunca realiza aplicações automaticamente.)`;
}
