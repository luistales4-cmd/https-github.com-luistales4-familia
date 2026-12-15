import { createClient } from '@supabase/supabase-js';
import { config } from 'dotenv';
config();

const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY);
const familyId = 'luistales4@gmail.com';

const { data: cfg } = await sb.from('master_config').select('value').eq('key', `family_${familyId}`).single();
const masterConfig = cfg.value;
const { data: allTxs } = await sb.from('transactions').select('*').eq('family_email', familyId).eq('deleted', false);

const cardNames = (masterConfig.cards || []).map(c => c.name.toLowerCase().trim());
function isCardPayment(desc) {
  if (!desc) return false;
  const d = desc.toLowerCase();
  return d.includes('pagamento de fatura') || d.includes('pag fatura');
}
function isCardTransaction(t) {
  const desc = t.description || '';
  const lowerDesc = desc.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const categoryLower = (t.category || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (categoryLower.includes('cartao de credito') || isCardPayment(desc) || /\[cart[aã]o\]/i.test(desc)) return true;
  const match = lowerDesc.match(/\[conta:\s*([^\]]+)\]/);
  if (match) {
    const accName = match[1].trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const normalizedCardNames = cardNames.map(n => n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim());
    if (normalizedCardNames.includes(accName)) return true;
    if (accName.includes('cartao') || accName.includes('credit') || accName.includes('nubank') || accName.includes('nuback')) return true;
  }
  return false;
}
const isVale = t => t.category === 'Vale Alimentação' || (t.description && t.description.includes(' [VA]'));
const isExcludedFromCash = t => t.category === 'Pagamento de Fatura' ? false : isCardTransaction(t);

const sortedAccountsList = [...(masterConfig.accounts || [])].sort();
console.log('sortedAccountsList:', sortedAccountsList);

const bankBalances = {};
const bankTxCount = {};
sortedAccountsList.forEach(a => { bankBalances[a] = 0; bankTxCount[a] = 0; });

allTxs.forEach(t => {
  if (isVale(t) || isExcludedFromCash(t)) return;
  const isPoupanca = t.category === 'Investimento/Poupança' || t.category === 'Resgate de Investimento';
  const desc = t.description || '';
  const mAcc = desc.match(/\[conta:\s*([^\]]+)\]/i);
  const mOrigem = desc.match(/\[origem:\s*([^\]]+)\]/i);
  let targetAcc = null;
  if (mOrigem) {
    const ot = mOrigem[1].trim().toLowerCase();
    const found = sortedAccountsList.find(a => a.toLowerCase() === ot);
    if (found) targetAcc = found;
  }
  if (!targetAcc && mAcc) {
    const tag = mAcc[1].trim().toLowerCase();
    const found = sortedAccountsList.find(a => a.toLowerCase() === tag);
    if (found) {
      targetAcc = found;
      if (!isPoupanca) bankTxCount[found]++;
    } else {
      targetAcc = sortedAccountsList[0];
    }
  }
  if (!targetAcc) targetAcc = sortedAccountsList[0];
  const val = t.type === 'income' && t.category !== 'Pagamento de Fatura' ? t.amount
            : (t.type === 'expense' && t.category !== 'Pagamento de Fatura') || t.category === 'Pagamento de Fatura' ? -t.amount : 0;
  bankBalances[targetAcc] += val;
});

console.log('bankBalances:', bankBalances);
console.log('bankTxCount:', bankTxCount);

// Wait: let's also simulate Dec 2026 cashTxsMonth and grandTotalCash
const dashMonth = 11, dashYear = 2026;
const txs = allTxs.filter(t => { const d = new Date(t.date); return d.getMonth() === dashMonth && d.getFullYear() === dashYear; });
const previousTxs = allTxs.filter(t => { const d = new Date(t.date); return d.getFullYear() < dashYear || (d.getFullYear() === dashYear && d.getMonth() < dashMonth); });
const cashIncomeMonth = txs.filter(t => !isVale(t) && !isExcludedFromCash(t) && t.type === 'income' && t.category !== 'Pagamento de Fatura').reduce((s,t) => s+t.amount, 0);
const cashExpenseMonth = txs.filter(t => !isVale(t) && !isExcludedFromCash(t) && ((t.type === 'expense' && t.category !== 'Pagamento de Fatura') || t.category === 'Pagamento de Fatura')).reduce((s,t) => s+t.amount, 0);
const prevCashIncome = previousTxs.filter(t => !isVale(t) && !isExcludedFromCash(t) && t.type === 'income' && t.category !== 'Pagamento de Fatura').reduce((s,t) => s+t.amount, 0);
const prevCashExpense = previousTxs.filter(t => !isVale(t) && !isExcludedFromCash(t) && (t.type === 'expense' || t.category === 'Pagamento de Fatura')).reduce((s,t) => s+t.amount, 0);
console.log('grandTotalCash:', (prevCashIncome - prevCashExpense) + (cashIncomeMonth - cashExpenseMonth));
console.log('Dec 2026 txs:', txs.map(t => ({ id: t.id, cat: t.category, type: t.type, amt: t.amount, desc: t.description })));
