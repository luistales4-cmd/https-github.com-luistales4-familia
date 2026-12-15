import { createClient } from '@supabase/supabase-js';
import { config } from 'dotenv';
config();

const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY);

const { data: txs } = await sb.from('transactions')
  .select('type,amount,description,category,date')
  .eq('family_email', 'luistales4@gmail.com')
  .eq('deleted', false)
  .order('date', { ascending: false })
  .limit(20);

console.log('=== ÚLTIMAS 20 TXS ===');
txs.forEach(t => {
  const hasCartaoTag = /\[cart[aã]o\]/i.test(t.description || '');
  const hasContaTag = /\[conta:/i.test(t.description || '');
  const contaMatch = (t.description || '').match(/\[conta:\s*([^\]]+)\]/i);
  const conta = contaMatch ? contaMatch[1] : '—';
  console.log(`[${t.type}] R$${t.amount} | cat:${t.category} | cartãoTag:${hasCartaoTag} | conta:${conta} | desc:${(t.description||'').substring(0,60)}`);
});

// Verificar cartões vs contas
const { data: cfg } = await sb.from('master_config').select('value').eq('key', 'family_luistales4@gmail.com').single();
const cards = (cfg.value.cards || []).map(c => c.name.toLowerCase().trim());
const accounts = (cfg.value.accounts || []).map(a => typeof a === 'string' ? a.toLowerCase().trim() : a.name.toLowerCase().trim());
console.log('\nCartões cadastrados (lowercase):', cards);
console.log('Contas cadastradas (lowercase):', accounts);

// Ver txs que TEM [conta:] mas NÃO é cartão
console.log('\n=== TXS COM [conta:] mas que não seriam reconhecidas como cartão ===');
txs.forEach(t => {
  const contaMatch = (t.description || '').match(/\[conta:\s*([^\]]+)\]/i);
  if (!contaMatch) return;
  const tag = contaMatch[1].trim().toLowerCase();
  const isKnownCard = cards.includes(tag);
  const isKnownAccount = accounts.includes(tag);
  if (!isKnownCard && !isKnownAccount) {
    console.log(`  DESCONHECIDA: [conta: ${contaMatch[1]}] | ${t.description}`);
  }
});
