// api/investments.js — Backend seguro do módulo Investimentos Inteligentes
// Fontes públicas oficiais: Banco Central (SGS), BrasilAPI, Tesouro Transparente, CVM Dados Abertos
// IA: Gemini (chave protegida no servidor via GEMINI_API_KEY)

import { createClient } from '@supabase/supabase-js';
import zlib from 'zlib';

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const supabase = (supabaseUrl && supabaseKey) ? createClient(supabaseUrl, supabaseKey) : null;

const ALLOWED_ORIGINS = new Set([
  'https://familia-chi-lac.netlify.app',
  'https://dist-omega-rust-79.vercel.app',
  'http://localhost:5173',
  'http://localhost:4173',
  'http://localhost:4179',
  'http://localhost:8888'
]);

const rateLimitMap = new Map();
function checkRateLimit(ip) {
  const now = Date.now();
  const entry = rateLimitMap.get(ip) || { count: 0, start: now };
  if (now - entry.start > 60000) {
    entry.count = 1;
    entry.start = now;
  } else {
    entry.count++;
  }
  rateLimitMap.set(ip, entry);
  return entry.count <= 60;
}

const TESOURO_CSV_URL = 'https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/precotaxatesourodireto.csv';
const CVM_CAD_FI_URL = 'https://dados.cvm.gov.br/dados/FI/CAD/DADOS/registro_fundo_classe.zip';
const BRASILAPI_TAXAS_URL = 'https://brasilapi.com.br/api/taxas/v1';

function parsePtBrNumber(str) {
  if (str === null || str === undefined) return null;
  const s = String(str).trim();
  if (!s) return null;
  // Se contém vírgula (ex: "1.234,56" ou "0,07"), converte pt-BR -> dot; senão aceita dot padrão ("257593.04")
  const clean = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  const num = parseFloat(clean);
  return Number.isFinite(num) ? num : null;
}

function slugifyId(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

async function fetchJsonWithTimeout(url, ms = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchOfficialIndicators() {
  const indicators = [];
  const errors = [];

  // 1. BrasilAPI (Selic, CDI, IPCA)
  let brasilApiOk = false;
  try {
    const taxas = await fetchJsonWithTimeout(BRASILAPI_TAXAS_URL, 5000);
    if (Array.isArray(taxas)) {
      brasilApiOk = true;
      const todayBr = new Date().toLocaleDateString('pt-BR');
      for (const item of taxas) {
        const nome = String(item.nome || '').toUpperCase();
        const val = Number(item.valor);
        if (!Number.isFinite(val)) continue;
        if (nome === 'SELIC') {
          indicators.push({
            code: 'SELIC_META',
            name: 'Taxa Selic Meta',
            value: val,
            unit: '% a.a.',
            reference_date: todayBr,
            source_name: 'BrasilAPI / Banco Central',
            source_url: BRASILAPI_TAXAS_URL
          });
        } else if (nome === 'CDI') {
          indicators.push({
            code: 'CDI',
            name: 'Taxa CDI',
            value: val,
            unit: '% a.a.',
            reference_date: todayBr,
            source_name: 'BrasilAPI / B3',
            source_url: BRASILAPI_TAXAS_URL
          });
        } else if (nome === 'IPCA') {
          indicators.push({
            code: 'IPCA_12M',
            name: 'IPCA Acumulado (Referência)',
            value: val,
            unit: '% a.a.',
            reference_date: todayBr,
            source_name: 'BrasilAPI / IBGE',
            source_url: BRASILAPI_TAXAS_URL
          });
        }
      }
    }
  } catch (e) {
    errors.push(`BrasilAPI: ${e.message}`);
  }

  // 2. Banco Central SGS (datas oficiais exatas + Poupança + IPCA mensal + Selic Meta)
  const sgsSeries = [
    { id: 432, code: 'SELIC_META', name: 'Taxa Selic Meta', unit: '% a.a.', url: 'https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/1?formato=json' },
    { id: 433, code: 'IPCA_MENSAL', name: 'IPCA Mensal Oficial', unit: '% a.m.', url: 'https://api.bcb.gov.br/dados/serie/bcdata.sgs.433/dados/ultimos/1?formato=json' },
    { id: 195, code: 'POUPANCA_MENSAL', name: 'Poupança (Rendimento Mensal)', unit: '% a.m.', url: 'https://api.bcb.gov.br/dados/serie/bcdata.sgs.195/dados/ultimos/1?formato=json' }
  ];

  await Promise.all(sgsSeries.map(async (s) => {
    try {
      const data = await fetchJsonWithTimeout(s.url, 5500);
      if (Array.isArray(data) && data[0]) {
        const val = parseFloat(String(data[0].valor).replace(',', '.'));
        if (Number.isFinite(val)) {
          const existingIdx = indicators.findIndex(x => x.code === s.code);
          const item = {
            code: s.code,
            name: s.name,
            value: val,
            unit: s.unit,
            reference_date: data[0].data,
            source_name: `Banco Central do Brasil (SGS ${s.id})`,
            source_url: s.url
          };
          if (existingIdx !== -1) indicators[existingIdx] = item;
          else indicators.push(item);
        }
      }
    } catch (e) {
      errors.push(`BCB SGS ${s.id}: ${e.message}`);
    }
  }));

  if (!brasilApiOk && !indicators.some(i => i.code === 'CDI')) {
    const selic = indicators.find(i => i.code === 'SELIC_META');
    if (selic) {
      indicators.push({
        code: 'CDI_ESTIMADO_SELIC',
        name: 'CDI (Estimativa via Selic Over)',
        value: Number((selic.value - 0.10).toFixed(2)),
        unit: '% a.a.',
        reference_date: selic.reference_date,
        source_name: 'Estimativa Selic Meta - 0,10 p.p. (BCB)',
        source_url: selic.source_url
      });
    }
  }

  return { indicators, errors };
}

async function fetchLatestTesouroDireto() {
  // O CSV oficial do Tesouro Transparente está ordenado do dia mais recente para o mais antigo.
  // Lemos em stream apenas os primeiros registros da Data Base mais recente (~15-30 KB) e abortamos!
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(TESOURO_CSV_URL, { signal: controller.signal });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    const lines = [];
    let newestDate = null;
    let stopStream = false;

    while (!stopStream) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split(/\r?\n/);
      buffer = parts.pop() || '';
      for (const line of parts) {
        if (!line.trim()) continue;
        lines.push(line);
        if (lines.length > 1) {
          const cols = line.split(';');
          const dataBase = (cols[2] || '').trim();
          if (!newestDate && dataBase) newestDate = dataBase;
          // Assim que mudar para um dia anterior, já temos todos os títulos do dia mais recente
          if (newestDate && dataBase && dataBase !== newestDate) {
            stopStream = true;
            reader.cancel().catch(() => {});
            break;
          }
        }
        if (lines.length > 220) {
          stopStream = true;
          reader.cancel().catch(() => {});
          break;
        }
      }
    }

    const header = lines[0]?.split(';') || [];
    if (header.length < 7) return { products: [], referenceDate: newestDate };

    const products = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(';');
      if (cols.length < 7) continue;
      const tipo = (cols[0] || '').trim();
      const vencimento = (cols[1] || '').trim();
      const dataBase = (cols[2] || '').trim();
      if (newestDate && dataBase !== newestDate) continue;

      const taxaCompra = parsePtBrNumber(cols[3]);
      const puCompra = parsePtBrNumber(cols[5]);
      if (taxaCompra === null && puCompra === null) continue;

      let category = 'TESOURO_DIRETO';
      let rateType = 'IPCA_PLUS';
      let rateDisplay = `${taxaCompra !== null ? taxaCompra.toFixed(2).replace('.', ',') : '--'}% a.a.`;

      if (/Selic/i.test(tipo)) {
        category = 'TESOURO_SELIC';
        rateType = 'SELIC_PLUS';
        rateDisplay = `SELIC + ${taxaCompra !== null ? taxaCompra.toFixed(2).replace('.', ',') : '0,00'}% a.a.`;
      } else if (/Prefixado/i.test(tipo)) {
        rateType = 'PREFIXADO';
        rateDisplay = `${taxaCompra !== null ? taxaCompra.toFixed(2).replace('.', ',') : '--'}% a.a. (Prefixado)`;
      } else if (/IPCA|Renda\+|Educa\+/i.test(tipo)) {
        rateType = 'IPCA_PLUS';
        rateDisplay = `IPCA + ${taxaCompra !== null ? taxaCompra.toFixed(2).replace('.', ',') : '--'}% a.a.`;
      } else if (/IGPM/i.test(tipo)) {
        rateType = 'IGPM_PLUS';
        rateDisplay = `IGP-M + ${taxaCompra !== null ? taxaCompra.toFixed(2).replace('.', ',') : '--'}% a.a.`;
      }

      // Fração mínima oficial no Tesouro Direto (~1% do PU ou ~R$ 1, conforme regra de fração 0,01 título)
      const minInv = puCompra ? Number(Math.max(puCompra * 0.01, 1).toFixed(2)) : null;
      const riskLevel = category === 'TESOURO_SELIC' ? 'BAIXO' : 'MEDIO';

      products.push({
        id: `td_${slugifyId(tipo)}_${slugifyId(vencimento)}`,
        category,
        name: `${tipo} ${vencimento.slice(-4)}`,
        institution: 'Tesouro Nacional',
        rate_type: rateType,
        rate_value: taxaCompra,
        rate_display: rateDisplay,
        unit_price: puCompra,
        min_investment: minInv,
        liquidity: 'D+1 útil (horário comercial)',
        maturity_date: vencimento,
        tax_rule: 'IR_REGRESSIVO',
        risk_level: riskLevel,
        is_reference_simulation: false,
        family_email: null,
        source_name: 'Tesouro Transparente (Dados Abertos)',
        source_url: TESOURO_CSV_URL,
        reference_date: dataBase,
        metadata: {
          tipo_completo: tipo,
          vencimento_exato: vencimento,
          pu_compra: puCompra,
          taxa_compra_aa: taxaCompra,
          observacao: 'Títulos prefixados e IPCA+ têm marcação a mercado se resgatados antes do vencimento.'
        }
      });
    }

    return { products, referenceDate: newestDate };
  } finally {
    clearTimeout(timer);
  }
}

function extractZipCsvTexts(zipBuffer, wantedFiles = []) {
  let eocd = -1;
  for (let i = zipBuffer.length - 22; i >= Math.max(0, zipBuffer.length - 65557); i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd === -1) throw new Error('ZIP inválido da CVM');
  const cdSize = zipBuffer.readUInt32LE(eocd + 12);
  const cdOffset = zipBuffer.readUInt32LE(eocd + 16);
  const files = {};
  let pos = cdOffset;
  while (pos < cdOffset + cdSize) {
    if (zipBuffer.readUInt32LE(pos) !== 0x02014b50) break;
    const compSize = zipBuffer.readUInt32LE(pos + 20);
    const fnLen = zipBuffer.readUInt16LE(pos + 28);
    const exLen = zipBuffer.readUInt16LE(pos + 30);
    const cmLen = zipBuffer.readUInt16LE(pos + 32);
    const lfhOff = zipBuffer.readUInt32LE(pos + 42);
    const name = zipBuffer.subarray(pos + 46, pos + 46 + fnLen).toString('utf8');
    if (wantedFiles.length === 0 || wantedFiles.includes(name)) {
      const lfhFn = zipBuffer.readUInt16LE(lfhOff + 26);
      const lfhEx = zipBuffer.readUInt16LE(lfhOff + 28);
      const dataStart = lfhOff + 30 + lfhFn + lfhEx;
      const raw = zlib.inflateRawSync(zipBuffer.subarray(dataStart, dataStart + compSize));
      files[name] = new TextDecoder('latin1').decode(raw);
    }
    pos += 46 + fnLen + exLen + cmLen;
  }
  return files;
}

async function searchCvmFundsStream(queryText = '', classeFilter = '') {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  const qNorm = String(queryText || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const cNorm = String(classeFilter || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  try {
    const res = await fetch(CVM_CAD_FI_URL, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const zipBuf = Buffer.from(await res.arrayBuffer());
    const csvMap = extractZipCsvTexts(zipBuf, ['registro_fundo.csv', 'registro_classe.csv']);

    // Mapeia ID_Registro_Fundo -> { admin, gestor }
    const fundoAdminMap = new Map();
    const fundoLines = (csvMap['registro_fundo.csv'] || '').split(/\r?\n/);
    if (fundoLines.length > 1) {
      const fh = {};
      fundoLines[0].split(';').forEach((c, i) => { fh[c.trim()] = i; });
      for (let i = 1; i < fundoLines.length; i++) {
        const cols = fundoLines[i].split(';');
        const idF = cols[fh['ID_Registro_Fundo']]?.trim();
        if (!idF) continue;
        fundoAdminMap.set(idF, {
          admin: (cols[fh['Administrador']] || '').trim(),
          gestor: (cols[fh['Gestor']] || '').trim()
        });
      }
    }

    const classeLines = (csvMap['registro_classe.csv'] || '').split(/\r?\n/);
    const ch = {};
    if (classeLines.length > 0) {
      classeLines[0].split(';').forEach((c, i) => { ch[c.trim()] = i; });
    }

    const results = [];
    for (let i = 1; i < classeLines.length; i++) {
      const line = classeLines[i];
      if (!line) continue;
      const cols = line.split(';');
      const sit = (cols[ch['Situacao']] || '').trim();
      if (sit !== 'Em Funcionamento Normal') continue;

      const pubAlvo = (cols[ch['Publico_Alvo']] || '').trim();
      const exclusivo = (cols[ch['Exclusivo']] || '').trim();
      if (exclusivo === 'S') continue;
      if (!qNorm && pubAlvo && !/Geral/i.test(pubAlvo)) continue;

      const cond = (cols[ch['Forma_Condominio']] || '').trim();
      if (!qNorm && cond && cond !== 'Aberto') continue;

      const idFundo = (cols[ch['ID_Registro_Fundo']] || '').trim();
      const fundoInfo = fundoAdminMap.get(idFundo) || {};
      const cnpj = (cols[ch['CNPJ_Classe']] || '').trim();
      const nome = (cols[ch['Denominacao_Social']] || '').trim();
      const classe = (cols[ch['Classificacao']] || cols[ch['Tipo_Classe']] || '').trim();
      const indicador = (cols[ch['Indicador_Desempenho']] || '').trim();
      const pl = parsePtBrNumber(cols[ch['Patrimonio_Liquido']]);
      const dtPl = (cols[ch['Data_Patrimonio_Liquido']] || '').trim();
      const admin = fundoInfo.gestor || fundoInfo.admin || (cols[ch['Controlador']] || '').trim() || 'Administrador CVM';

      if (!qNorm && (!pl || pl < 5000000)) continue;

      const classeNorm = classe.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (cNorm && !classeNorm.includes(cNorm)) continue;

      if (qNorm) {
        const hay = `${cnpj} ${nome} ${admin} ${classe} ${indicador}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (!hay.includes(qNorm)) continue;
      }

      results.push({
        id: `cvm_${slugifyId(cnpj || cols[ch['ID_Registro_Classe']])}`,
        category: 'FUNDO',
        name: nome,
        institution: admin,
        rate_type: 'CVM_CADASTRO',
        rate_value: null,
        rate_display: indicador
          ? `Benchmark: ${indicador}${pl ? ` · PL ${Number(pl / 1e6).toFixed(1).replace('.', ',')}M` : ''}`
          : (classe || 'Fundo RCVM 175 CVM'),
        unit_price: null,
        min_investment: null,
        liquidity: cond === 'Aberto' ? 'Fundo Aberto (ver lâmina/regulamento)' : (cond || 'Consultar regulamento'),
        maturity_date: null,
        tax_rule: /A[ÇC][ÕO]ES/i.test(classe) ? 'IR_15_ACOES' : 'COME_COTAS',
        risk_level: /Renda Fixa/i.test(classe) ? 'BAIXO' : (/A[ÇC][ÕO]ES|Cambial/i.test(classe) ? 'ALTO' : 'MEDIO'),
        is_reference_simulation: false,
        source_name: 'CVM Dados Abertos (RCVM 175)',
        source_url: CVM_CAD_FI_URL,
        reference_date: dtPl || new Date().toLocaleDateString('pt-BR'),
        metadata: {
          cnpj,
          classe,
          indicador_desempenho: indicador || null,
          publico_alvo: pubAlvo || 'Não informado',
          patrimonio_liquido: pl
        }
      });

      if (results.length >= 20) break;
    }

    return { funds: results, scannedRows: classeLines.length - 1 };
  } finally {
    clearTimeout(timer);
  }
}

function buildReferenceBenchmarks(indicators = []) {
  const cdiObj = indicators.find(i => i.code === 'CDI') || indicators.find(i => i.code === 'CDI_ESTIMADO_SELIC');
  const selicObj = indicators.find(i => i.code === 'SELIC_META');
  const poupObj = indicators.find(i => i.code === 'POUPANCA_MENSAL');
  const cdiRate = cdiObj ? Number(cdiObj.value) : null;
  const selicRate = selicObj ? Number(selicObj.value) : null;
  const refDate = (cdiObj || selicObj || {}).reference_date || new Date().toLocaleDateString('pt-BR');

  const refs = [];
  if (selicRate !== null) {
    // Regra oficial da Poupança: Selic > 8,5% -> 0,5% a.m. + TR (~6,17% a.a. base sem TR); Selic <= 8,5% -> 70% Selic
    const poupAnualEstimada = selicRate > 8.5 ? (poupObj ? Number((((1 + poupObj.value / 100) ** 12 - 1) * 100).toFixed(2)) : 6.17) : Number((selicRate * 0.7).toFixed(2));
    refs.push({
      id: 'ref_poupanca_oficial',
      category: 'POUPANCA',
      name: 'Poupança (Regra Oficial do Banco Central)',
      institution: 'Bancos Comerciais (Regra Única Federal)',
      rate_type: 'REGRA_POUPANCA',
      rate_value: poupAnualEstimada,
      rate_display: poupObj
        ? `${Number(poupObj.value).toFixed(4).replace('.', ',')}% no último mês (~${poupAnualEstimada.toFixed(2).replace('.', ',')}% a.a.)`
        : `~${poupAnualEstimada.toFixed(2).replace('.', ',')}% a.a. (0,5% a.m. + TR)`,
      unit_price: null,
      min_investment: 1,
      liquidity: 'Imediata (rende apenas no aniversário mensal)',
      maturity_date: null,
      tax_rule: 'ISENTO_IR',
      risk_level: 'BAIXO',
      is_reference_simulation: false,
      family_email: null,
      source_name: poupObj ? poupObj.source_name : 'Regra Oficial BCB',
      source_url: poupObj ? poupObj.source_url : 'https://www.bcb.gov.br',
      reference_date: (poupObj && poupObj.reference_date) || refDate,
      metadata: { obs: 'Isenta de IR para Pessoa Física; rende apenas a cada 30 dias (data de aniversário).' }
    });
  }

  if (cdiRate !== null) {
    refs.push(
      {
        id: 'ref_cdb_100_cdi',
        category: 'CDB',
        name: 'Referência CDB 100% do CDI (Simulação Base)',
        institution: 'Referência de Mercado (não é oferta bancária)',
        rate_type: 'PCT_CDI',
        rate_value: 100,
        rate_display: `100% do CDI (~${cdiRate.toFixed(2).replace('.', ',')}% a.a. bruto)`,
        unit_price: null,
        min_investment: null,
        liquidity: 'Típico: Liquidez diária ou no vencimento (varia por banco)',
        maturity_date: null,
        tax_rule: 'IR_REGRESSIVO',
        risk_level: 'BAIXO',
        is_reference_simulation: true,
        family_email: null,
        source_name: `Cálculo s/ ${cdiObj.source_name}`,
        source_url: cdiObj.source_url,
        reference_date: refDate,
        metadata: { observacao: 'Simulação transparente sobre o CDI oficial. Consulte seu banco para taxas reais.' }
      },
      {
        id: 'ref_lci_lca_85_cdi',
        category: 'LCI',
        name: 'Referência LCI/LCA 85% do CDI (Isento de IR)',
        institution: 'Referência de Mercado (não é oferta bancária)',
        rate_type: 'PCT_CDI',
        rate_value: 85,
        rate_display: `85% do CDI (~${(cdiRate * 0.85).toFixed(2).replace('.', ',')}% a.a. líquido de IR)`,
        unit_price: null,
        min_investment: null,
        liquidity: 'Carência legal mínima (9 a 12 meses conforme regra vigente)',
        maturity_date: null,
        tax_rule: 'ISENTO_IR',
        risk_level: 'BAIXO',
        is_reference_simulation: true,
        family_email: null,
        source_name: `Cálculo s/ ${cdiObj.source_name}`,
        source_url: cdiObj.source_url,
        reference_date: refDate,
        metadata: { observacao: 'Simulação educacional para comparação com CDB tributado. Sem garantia de oferta.' }
      }
    );
  }

  return refs;
}

// Persistência híbrida: usa tabelas dedicadas se existirem no Supabase; senão, usa master_config sem quebrar nada
async function tryUpsertMarketCache(indicators, products) {
  if (!supabase) return { mode: 'none' };
  let dedicatedOk = true;
  try {
    if (indicators.length > 0) {
      const { error } = await supabase.from('market_indicators').upsert(
        indicators.map(i => ({ ...i, updated_at: new Date().toISOString() })),
        { onConflict: 'code' }
      );
      if (error) dedicatedOk = false;
    }
    if (dedicatedOk && products.length > 0) {
      const { error } = await supabase.from('investment_products').upsert(
        products.map(p => ({ ...p, updated_at: new Date().toISOString() })),
        { onConflict: 'id' }
      );
      if (error) dedicatedOk = false;
    }
  } catch (e) {
    dedicatedOk = false;
  }

  // Salva também em master_config como espelho de cache público para leitura rápida caso SQL ainda não tenha sido rodado
  try {
    await supabase.from('master_config').upsert({
      key: 'investments_market_cache',
      value: {
        indicators,
        products,
        updated_at: new Date().toISOString()
      }
    });
  } catch (e) {
    console.warn('Falha ao salvar espelho investments_market_cache:', e.message);
  }

  return { mode: dedicatedOk ? 'dedicated_tables' : 'master_config_cache' };
}

async function readMarketAndUserState(familyEmail) {
  let indicators = [];
  let products = [];
  let profile = null;
  let simulations = [];
  let storageMode = 'dedicated_tables';

  if (!supabase) return { indicators, products, profile, simulations, storageMode: 'none' };

  try {
    const [indRes, prodRes] = await Promise.all([
      supabase.from('market_indicators').select('*').order('code'),
      supabase.from('investment_products').select('*').or(
        familyEmail ? `family_email.is.null,family_email.eq.${familyEmail}` : 'family_email.is.null'
      ).order('category')
    ]);

    if (indRes.error || prodRes.error) {
      storageMode = 'master_config_cache';
    } else {
      indicators = indRes.data || [];
      products = prodRes.data || [];
    }
  } catch (e) {
    storageMode = 'master_config_cache';
  }

  if (storageMode === 'dedicated_tables' && familyEmail) {
    try {
      const [profRes, simRes] = await Promise.all([
        supabase.from('investor_profiles').select('*').eq('family_email', familyEmail).maybeSingle(),
        supabase.from('investment_simulations').select('*').eq('family_email', familyEmail).order('created_at', { ascending: false }).limit(10)
      ]);
      if (!profRes.error) profile = profRes.data;
      if (!simRes.error) simulations = simRes.data || [];
    } catch (e) {
      storageMode = 'master_config_cache';
    }
  }

  if (storageMode === 'master_config_cache') {
    const { data: cacheRow } = await supabase.from('master_config').select('value').eq('key', 'investments_market_cache').maybeSingle();
    if (cacheRow?.value) {
      indicators = cacheRow.value.indicators || [];
      products = cacheRow.value.products || [];
    }
    if (familyEmail) {
      const { data: famRow } = await supabase.from('master_config').select('value').eq('key', `family_${familyEmail}`).maybeSingle();
      const invMod = famRow?.value?.investmentsModule || {};
      profile = invMod.profile || null;
      simulations = invMod.simulations || [];
      if (Array.isArray(invMod.customProducts)) {
        products = [...products, ...invMod.customProducts];
      }
    }
  }

  return { indicators, products, profile, simulations, storageMode };
}

function buildFallbackAdvice(question, ctx) {
  const q = String(question || '').toLowerCase();
  const fmt = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const renda = Number(ctx?.monthlyIncome || 0);
  const desp = Number(ctx?.monthlyExpenses || 0);
  const sobra = Number(ctx?.availableCash || 0);
  const reservaAtual = Number(ctx?.currentReserve || 0);
  const reservaAlvo = Number(ctx?.recommendedEmergencyFund || 0);
  const selic = ctx?.selic ? `${ctx.selic}% a.a.` : 'taxa atual do BCB';
  const cdi = ctx?.cdi ? `${ctx.cdi}% a.a.` : 'CDI atual';

  if (/(diferen[çc]a|cdb|lci|lca|tesouro|poupan[çc]a)/.test(q)) {
    return `📚 **Diferenças principais (educativo, sem recomendação de compra):**\n\n` +
      `• **Tesouro Selic:** título público federal, liquidez D+1 útil, menor risco de mercado, tem IR regressivo (22,5% a 15%).\n` +
      `• **CDB:** título bancário coberto pelo FGC (até R$ 250 mil por instituição/CPF); tem IR regressivo. Liquidez depende do contrato (diária ou só no vencimento).\n` +
      `• **LCI / LCA:** títulos bancários ligados ao setor imobiliário/agronegócio com cobertura do FGC e **isentos de IR para Pessoa Física**, mas possuem carência mínima obrigatória antes do resgate.\n` +
      `• **Poupança:** isenta de IR, porém com Selic em ${selic}, tende a render bem menos que opções pós-fixadas em 100% do CDI (${cdi}) ou Tesouro Selic.`;
  }

  if (/\b(risco|riscos|imposto|impostos|ir|iof|fgc)\b/.test(q)) {
    return `🛡️ **Riscos e Impostos:**\n\n` +
      `• **Risco de crédito:** Tesouro Direto tem risco soberano (Governo Federal); CDB/LCI/LCA têm risco do banco emissor (com proteção FGC dentro dos limites); Fundos dependem da carteira (sem FGC).\n` +
      `• **Impostos:** CDB, Tesouro Direto e vários Fundos RF seguem o **IR Regressivo** (22,5% até 180 dias; 20% até 360; 17,5% até 720; 15% acima de 720 dias) + **IOF** nos primeiros 29 dias. LCI, LCA e Poupança são isentas de IR.\n` +
      `• **Importante:** investimentos como Tesouro Prefixado ou IPCA+ oscilam se resgatados antes do vencimento (marcação a mercado).`;
  }

  if (sobra <= 0 && renda > 0) {
    return `⚠️ Com base nos seus dados reais deste mês (**Receita ${fmt(renda)}** vs **Despesas ${fmt(desp)}**), o saldo do mês está em **${fmt(sobra)}**.\n\nAntes de pensar em investir em prazos mais longos, vale focar em equilibrar o orçamento e manter sua reserva (**${fmt(reservaAtual)}**) protegida com liquidez diária.`;
  }

  const faltamReserva = Math.max(reservaAlvo - reservaAtual, 0);
  if (faltamReserva > 0) {
    return `🧭 **Diagnóstico Educativo com seus números reais:**\n\n` +
      `• Sobra mensal estimada: **${fmt(sobra)}** | Reserva atual: **${fmt(reservaAtual)}** | Meta sugerida (6 meses de gastos essenciais): **${fmt(reservaAlvo)}**.\n` +
      `• Prioridade sugerida na teoria financeira: completar primeiro os **${fmt(faltamReserva)}** da reserva de emergência em opções de **liquidez imediata e baixo risco** (como Tesouro Selic ou CDB de liquidez diária de banco sólido, usando o CDI de ${cdi} como referência), sem prometer rentabilidade futura.`;
  }

  return `✅ Sua reserva atual (**${fmt(reservaAtual)}**) já atende à meta estimada (**${fmt(reservaAlvo)}**) e sua sobra mensal está em **${fmt(sobra)}**.\n\nVocê pode simular na aba **Comparador** diferentes prazos entre Tesouro Selic, Tesouro IPCA+/Prefixado e referências em CDI/LCI/LCA de acordo com seus objetivos de curto, médio e longo prazo. *(Simulações não garantem retorno futuro e não realizam aplicações automáticas.)*`;
}

export default async function handler(req, res) {
  const origin = req.headers.origin || '';
  const corsOrigin = ALLOWED_ORIGINS.has(origin) ? origin : 'https://familia-chi-lac.netlify.app';
  res.setHeader('Access-Control-Allow-Origin', corsOrigin);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Api-Token');
  res.setHeader('Vary', 'Origin');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const clientIp = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || 'unknown';
  if (!checkRateLimit(clientIp)) {
    return res.status(429).json({ error: 'Muitas requisições. Aguarde 1 minuto.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) {}
  } else if (Buffer.isBuffer(body)) {
    try { body = JSON.parse(body.toString()); } catch (e) {}
  }

  const { action, familyEmail, data } = body || {};
  const cleanEmail = familyEmail ? String(familyEmail).toLowerCase().trim() : null;

  try {
    if (action === 'syncMarketData') {
      const [{ indicators, errors: indErrors }, tesouroRes] = await Promise.all([
        fetchOfficialIndicators(),
        fetchLatestTesouroDireto().catch(err => ({ products: [], error: err.message }))
      ]);

      const refs = buildReferenceBenchmarks(indicators);
      const allProducts = [...(tesouroRes.products || []), ...refs];
      const persistInfo = await tryUpsertMarketCache(indicators, allProducts);

      return res.status(200).json({
        success: true,
        indicators,
        products: allProducts,
        storageMode: persistInfo.mode,
        warnings: [...indErrors, ...(tesouroRes.error ? [`Tesouro Transparente: ${tesouroRes.error}`] : [])],
        updated_at: new Date().toISOString()
      });
    }

    if (action === 'searchCvmFunds') {
      const query = data?.query || '';
      const classe = data?.classe || '';
      const result = await searchCvmFundsStream(query, classe);
      return res.status(200).json({
        success: true,
        funds: result.funds,
        scannedRows: result.scannedRows,
        source_name: 'CVM Dados Abertos (CAD_FI)',
        source_url: CVM_CAD_FI_URL
      });
    }

    if (action === 'getState') {
      const state = await readMarketAndUserState(cleanEmail);
      return res.status(200).json({ success: true, ...state });
    }

    if (action === 'saveProfile') {
      if (!cleanEmail) return res.status(400).json({ error: 'familyEmail obrigatório' });
      const payload = {
        family_email: cleanEmail,
        user_id: data?.userId || cleanEmail,
        objective: data?.objective || 'RESERVA_EMERGENCIA',
        risk_tolerance: data?.riskTolerance || 'CONSERVADOR',
        emergency_months_target: parseInt(data?.emergencyMonthsTarget, 10) || 6,
        budget_rules: data?.budgetRules || { moradia: 30, alimentacao: 20, transporte: 15, saude: 10, lazer: 10, dividas: 15 },
        updated_at: new Date().toISOString()
      };

      const { error } = await supabase.from('investor_profiles').upsert(payload, { onConflict: 'family_email' });
      if (error) {
        // Fallback em master_config
        const { data: famRow } = await supabase.from('master_config').select('value').eq('key', `family_${cleanEmail}`).single();
        const cfg = famRow?.value || {};
        cfg.investmentsModule = { ...(cfg.investmentsModule || {}), profile: payload };
        await supabase.from('master_config').upsert({ key: `family_${cleanEmail}`, value: cfg });
      }
      return res.status(200).json({ success: true, profile: payload });
    }

    if (action === 'addCustomProduct') {
      if (!cleanEmail) return res.status(400).json({ error: 'familyEmail obrigatório' });
      const p = data?.product || {};
      if (!p.name || !p.institution) return res.status(400).json({ error: 'Nome e instituição são obrigatórios' });

      const product = {
        id: `usr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        category: p.category || 'CDB',
        name: String(p.name).trim(),
        institution: String(p.institution).trim(),
        rate_type: p.rateType || 'PCT_CDI',
        rate_value: Number(p.rateValue) || 100,
        rate_display: p.rateDisplay || `${Number(p.rateValue) || 100}% do CDI`,
        unit_price: null,
        min_investment: p.minInvestment ? Number(p.minInvestment) : null,
        liquidity: p.liquidity || 'Consultar emissor',
        maturity_date: p.maturityDate || null,
        tax_rule: p.taxRule || (['LCI', 'LCA', 'POUPANCA'].includes(p.category) ? 'ISENTO_IR' : 'IR_REGRESSIVO'),
        risk_level: p.riskLevel || 'BAIXO',
        is_reference_simulation: false,
        family_email: cleanEmail,
        source_name: 'Informado pelo usuário',
        source_url: null,
        reference_date: new Date().toLocaleDateString('pt-BR'),
        metadata: { nota: p.note || 'Taxa observada diretamente na instituição pelo usuário' },
        updated_at: new Date().toISOString()
      };

      const { error } = await supabase.from('investment_products').insert([product]);
      if (error) {
        const { data: famRow } = await supabase.from('master_config').select('value').eq('key', `family_${cleanEmail}`).single();
        const cfg = famRow?.value || {};
        const invMod = cfg.investmentsModule || {};
        invMod.customProducts = [...(invMod.customProducts || []), product];
        cfg.investmentsModule = invMod;
        await supabase.from('master_config').upsert({ key: `family_${cleanEmail}`, value: cfg });
      }
      return res.status(200).json({ success: true, product });
    }

    if (action === 'deleteCustomProduct') {
      if (!cleanEmail || !data?.id) return res.status(400).json({ error: 'Dados inválidos' });
      const { error } = await supabase.from('investment_products').delete().eq('id', data.id).eq('family_email', cleanEmail);
      if (error) {
        const { data: famRow } = await supabase.from('master_config').select('value').eq('key', `family_${cleanEmail}`).single();
        const cfg = famRow?.value || {};
        if (cfg.investmentsModule?.customProducts) {
          cfg.investmentsModule.customProducts = cfg.investmentsModule.customProducts.filter(x => x.id !== data.id);
          await supabase.from('master_config').upsert({ key: `family_${cleanEmail}`, value: cfg });
        }
      }
      return res.status(200).json({ success: true });
    }

    if (action === 'askAssistant') {
      const { question, history = [], context = {} } = data || {};
      if (!question) return res.status(400).json({ error: 'Pergunta obrigatória' });

      const geminiApiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
      if (!geminiApiKey) {
        return res.status(200).json({
          reply: buildFallbackAdvice(question, context),
          source: 'fallback_rules'
        });
      }

      const systemPrompt = `Você é o módulo educativo "Investimentos Inteligentes" do sistema AL Financeiro.
Responda em português brasileiro claro, didático e objetivo (máximo 8 linhas, podendo usar bullets).

REGRAS ÉTICAS E TÉCNICAS OBRIGATÓRIAS:
1. NUNCA execute aplicações financeiras automaticamente e deixe claro que esta é uma ferramenta educativa e informativa.
2. NUNCA prometa ou garanta rentabilidade futura. Use sempre termos como "estimativa", "referência atual" e "com base nas taxas informadas".
3. NUNCA invente taxas de bancos específicos. Cite apenas os dados reais recebidos abaixo.
4. Explique diferenças, riscos (crédito, liquidez, marcação a mercado), liquidez e impostos (IOF, IR regressivo, come-cotas ou isenção) de forma simples.
5. NUNCA fale de senhas, tokens, chaves ou dados pessoais sensíveis.

DADOS FINANCEIROS AGREGADOS DO USUÁRIO:
- Renda mensal atual: R$ ${Number(context.monthlyIncome || 0).toFixed(2)}
- Despesas mensais (consumo): R$ ${Number(context.monthlyExpenses || 0).toFixed(2)}
- Sobra / capacidade estimada no mês: R$ ${Number(context.availableCash || 0).toFixed(2)}
- Reserva atual registrada: R$ ${Number(context.currentReserve || 0).toFixed(2)}
- Meta sugerida de reserva de emergência: R$ ${Number(context.recommendedEmergencyFund || 0).toFixed(2)}
- Fatura total em aberto: R$ ${Number(context.openDebt || 0).toFixed(2)}
- Objetivo declarado: ${context.objective || 'Não informado'} | Perfil: ${context.riskTolerance || 'Conservador'}

TAXAS REAIS DE REFERÊNCIA DO MERCADO:
- Selic Meta: ${context.selic || '--'}% a.a.
- CDI: ${context.cdi || '--'}% a.a.
- IPCA 12m: ${context.ipca || '--'}% a.a.
- Títulos Tesouro Direto disponíveis na consulta: ${context.treasurySummary || 'consulte a aba Taxas & Mercado'}`;

      const contents = [];
      for (const m of history.slice(-6)) {
        contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] });
      }
      contents.push({ role: 'user', parts: [{ text: question }] });

      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${geminiApiKey}`;
      const gRes = await fetch(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: { temperature: 0.4, maxOutputTokens: 650 }
        })
      });

      if (!gRes.ok) {
        return res.status(200).json({ reply: buildFallbackAdvice(question, context), source: 'fallback_rules' });
      }
      const gData = await gRes.json();
      const text = gData.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      return res.status(200).json({
        reply: text || buildFallbackAdvice(question, context),
        source: text ? 'gemini' : 'fallback_rules'
      });
    }

    return res.status(400).json({ error: `Ação desconhecida: ${action}` });
  } catch (err) {
    console.error('[api/investments] Erro:', err);
    return res.status(500).json({ error: err.message || 'Erro interno no servidor de investimentos' });
  }
}
