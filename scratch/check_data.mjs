import { createClient } from '@supabase/supabase-js';
import { config } from 'dotenv';
config();

const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY);
const familyId = 'luistales4@gmail.com';
const masterKey = `family_${familyId}`;

// Buscar config
const { data: cfg, error: cfgErr } = await sb.from('master_config').select('value').eq('key', masterKey).single();
if (cfgErr) { console.error('Erro config:', cfgErr.message); process.exit(1); }
const c = cfg.value;

console.log('=== ACCOUNTS ===');
console.log(JSON.stringify(c.accounts || [], null, 2));
console.log('\n=== SAVINGS GOALS ===');
console.log(JSON.stringify(c.savingsGoals || [], null, 2));

// Buscar transações de poupança
const { data: txs, error: txErr } = await sb.from('transactions').select('type,amount,description,category').eq('family_id', familyId).in('category', ['Investimento/Poupança', 'Resgate de Investimento']);
if (txErr) { console.error('Erro txs:', txErr.message); process.exit(1); }

console.log('\n=== SAVINGS TXS ===');
txs.forEach(t => console.log(`[${t.type}] ${t.category} R$${t.amount} | ${t.description}`));

// Calcular saldos por conta
const { data: allTxs } = await sb.from('transactions').select('type,amount,description,category').eq('family_id', familyId);
const accounts = (c.accounts || []).map(a => typeof a === 'string' ? a : a.name);
console.log('\n=== SALDOS POR CONTA ===');
for (const acc of accounts) {
  const accTxs = allTxs.filter(t => {
    const m = (t.description || '').match(/\[conta:\s*([^\]]+)\]/i);
    return m && m[1].trim().toLowerCase() === acc.toLowerCase();
  });
  const inc = accTxs.filter(t => t.type === 'income').reduce((s,t) => s+t.amount, 0);
  const exp = accTxs.filter(t => t.type === 'expense').reduce((s,t) => s+t.amount, 0);
  console.log(`${acc}: income=${inc.toFixed(2)}, expense=${exp.toFixed(2)}, saldo=${(inc-exp).toFixed(2)}, txs=${accTxs.length}`);
}
