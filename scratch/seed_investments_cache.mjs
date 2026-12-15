import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import handler from '../api/investments.js';

const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

// 1. Executa syncMarketData
let marketRes = null;
await handler(
  { method: 'POST', headers: { origin: 'https://familia-chi-lac.netlify.app' }, body: { action: 'syncMarketData' } },
  {
    status() { return this; },
    setHeader() { return this; },
    json(d) { marketRes = d; return this; },
    end() { return this; }
  }
);

// 2. Busca até 12 fundos reais de Renda Fixa da CVM (Dados Abertos) para cache inicial
let cvmRes = null;
await handler(
  { method: 'POST', headers: { origin: 'https://familia-chi-lac.netlify.app' }, body: { action: 'searchCvmFunds', data: { query: 'RENDA FIXA', classe: '' } } },
  {
    status() { return this; },
    setHeader() { return this; },
    json(d) { cvmRes = d; return this; },
    end() { return this; }
  }
);

const mergedProducts = [
  ...(marketRes?.products || []),
  ...((cvmRes?.funds || []).slice(0, 10))
];

await sb.from('master_config').upsert({
  key: 'investments_market_cache',
  value: {
    indicators: marketRes?.indicators || [],
    products: mergedProducts,
    updated_at: new Date().toISOString()
  }
});

console.log('✅ Cache atualizado:', {
  indicators: (marketRes?.indicators || []).length,
  totalProducts: mergedProducts.length,
  cvmIncluded: (cvmRes?.funds || []).slice(0, 10).length,
  sampleCvm: (cvmRes?.funds || []).slice(0, 2).map(f => ({ name: f.name, inst: f.institution, ref: f.reference_date }))
});
