import { createClient } from '@supabase/supabase-js';
import { config } from 'dotenv';
config();

const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY);
const familyId = 'luistales4@gmail.com';

const { data: cfg } = await sb.from('master_config').select('value').eq('key', `family_${familyId}`).single();
const master = cfg.value;

const { data: allTxs } = await sb.from('transactions')
  .select('*')
  .eq('family_email', familyId)
  .eq('deleted', false)
  .order('date', { ascending: false });

console.log('Total active txs:', allTxs.length);
console.log('Cards:', (master.cards || []).map(c => c.name));
console.log('Accounts:', master.accounts);
console.log('SavingsGoals:', master.savingsGoals);

console.log('\n=== ALL SAVINGS TXS ===');
allTxs.filter(t => t.category === 'Investimento/Poupança' || t.category === 'Resgate de Investimento').forEach(t => {
  console.log({ id: t.id, date: t.date, type: t.type, amount: t.amount, category: t.category, desc: t.description });
});

console.log('\n=== ALL TXS WITH [conta:] ===');
allTxs.filter(t => /\[conta:/i.test(t.description || '')).forEach(t => {
  console.log(`${t.date.slice(0,10)} | ${t.type} | R$${t.amount} | ${t.category} | ${t.description}`);
});
