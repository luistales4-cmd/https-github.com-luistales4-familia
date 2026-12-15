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

// Buscar transações via API key
const { data: allTxs, error: txErr } = await sb.from('transactions').select('type,amount,description,category,family_email').eq('family_email', familyId).eq('deleted', false);
if (txErr) { console.error('Erro txs:', txErr.message); process.exit(1); }

console.log(`\n=== TOTAL TXS: ${allTxs.length} ===`);

// Verificar tags de conta
const withTag = allTxs.filter(t => /\[conta:/i.test(t.description || ''));
const withoutTag = allTxs.filter(t => !/\[conta:/i.test(t.description || ''));
console.log(`Com tag [conta:]: ${withTag.length}`);
console.log(`Sem tag [conta:]: ${withoutTag.length}`);

// Tags encontradas
const tagCounts = {};
withTag.forEach(t => {
  const m = (t.description || '').match(/\[conta:\s*([^\]]+)\]/i);
  if (m) {
    const tag = m[1].trim();
    tagCounts[tag] = (tagCounts[tag] || 0) + 1;
  }
});
console.log('\n=== TAGS DE CONTA ENCONTRADAS ===');
Object.entries(tagCounts).sort((a,b) => b[1]-a[1]).forEach(([k,v]) => console.log(`  "${k}": ${v} txs`));

// Saldo por conta (com as 2 contas)
const accounts = (c.accounts || []).map(a => typeof a === 'string' ? a : a.name);
const cards = c.cards ? c.cards.map(c => typeof c === 'string' ? c : c.name) : [];

console.log('\n=== SALDO POR CONTA (calculado) ===');
for (const acc of accounts) {
  const accTxs = allTxs.filter(t => {
    const desc = t.description || '';
    const mAcc = desc.match(/\[conta:\s*([^\]]+)\]/i);
    if (!mAcc) return false;
    const tag = mAcc[1].trim().toLowerCase();
    return tag === acc.toLowerCase();
  });
  const inc = accTxs.filter(t => t.type === 'income').reduce((s,t) => s+t.amount, 0);
  const exp = accTxs.filter(t => t.type === 'expense').reduce((s,t) => s+t.amount, 0);
  console.log(`  ${acc}: income=${inc.toFixed(2)}, expense=${exp.toFixed(2)}, saldo=${(inc-exp).toFixed(2)}, txs=${accTxs.length}`);
}

// Txs de poupança
const savTxs = allTxs.filter(t => t.category === 'Investimento/Poupança' || t.category === 'Resgate de Investimento');
console.log('\n=== TXS DE POUPANÇA ===');
savTxs.forEach(t => console.log(`  [${t.type}] R$${t.amount} ${t.category} | ${t.description}`));
const invested = savTxs.filter(t => t.category === 'Investimento/Poupança' && t.type === 'expense').reduce((s,t) => s+t.amount, 0);
const redeemed = savTxs.filter(t => t.category === 'Resgate de Investimento' && t.type === 'income').reduce((s,t) => s+t.amount, 0);
console.log(`\nTotal investido (expense): R$${invested.toFixed(2)}`);
console.log(`Total resgatado (income): R$${redeemed.toFixed(2)}`);
console.log(`Saldo poupança correto: R$${(invested - redeemed).toFixed(2)}`);
