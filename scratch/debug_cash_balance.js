import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(supabaseUrl, supabaseKey);

function isCardPayment(desc) {
    const d = (desc || '').toLowerCase();
    if (/juros|iof|multa|compra/i.test(d)) return false;
    return /pagamento\s*(recebido|efetuado|de\s*fatura|da\s*fatura|fatura|cart[aã]o|do\s*cart[aã]o)|pagto\s*(fatura|cart[aã]o)|pgto\s*(fatura|cart[aã]o)/i.test(d);
}

async function run() {
    const { data: configs } = await supabase.from('master_config').select('*');
    const familyConfig = configs.find(c => c.key.startsWith('family_'));
    const masterConfig = familyConfig ? familyConfig.value : { cards: [] };
    const cardNames = (masterConfig.cards || []).map(c => c.name.toLowerCase().trim());

    const isCard = (t) => {
        const desc = t.description || '';
        const lowerDesc = desc.toLowerCase();
        if (t.category === 'Cartão de Crédito' || isCardPayment(desc) || lowerDesc.includes('[cartão]') || !!t.cardId || !!t.invoiceId) {
            return true;
        }
        const match = lowerDesc.match(/\[conta:\s*([^\]]+)\]/);
        if (match) {
            const accName = match[1].trim();
            if (cardNames.includes(accName)) return true;
        }
        return false;
    };

    const isVale = (t) => t.category === 'Vale Alimentação' || (t.description && t.description.includes(' [VA]'));
    
    const isExcludedFromCash = (t) => {
        if (t.category === 'Pagamento de Fatura') return false;
        return isCard(t);
    };

    const { data: allTxs } = await supabase.from('transactions').select('*').eq('deleted', false).order('date', { ascending: false });

    const dashMonth = 5; // June (0-indexed)
    const dashYear = 2026;

    console.log(`Analyzing for Month: ${dashMonth + 1}/${dashYear}`);

    const txs = allTxs.filter(t => {
        const d = new Date(t.date);
        return d.getMonth() === Number(dashMonth) && d.getFullYear() === Number(dashYear);
    });

    const previousTxs = allTxs.filter(t => {
        const d = new Date(t.date);
        return d.getFullYear() < dashYear || (d.getFullYear() === dashYear && d.getMonth() < dashMonth);
    });

    console.log('\n--- Current Month Cash Transactions ---');
    let currentCashIncome = 0;
    let currentCashExpense = 0;
    txs.forEach(t => {
        const isV = isVale(t);
        const isEx = isExcludedFromCash(t);
        if (!isV && !isEx) {
            if (t.type === 'income' && t.category !== 'Pagamento de Fatura') {
                currentCashIncome += t.amount;
                console.log(`[INCOME] [Amt: ${t.amount}] Desc: "${t.description}"`);
            } else if ((t.type === 'expense' && t.category !== 'Pagamento de Fatura') || t.category === 'Pagamento de Fatura') {
                currentCashExpense += t.amount;
                console.log(`[EXPENSE] [Amt: ${t.amount}] Desc: "${t.description}" (Cat: ${t.category})`);
            }
        }
    });

    console.log(`\nCurrent Month Cash Income: ${currentCashIncome}`);
    console.log(`Current Month Cash Expense: ${currentCashExpense}`);
    console.log(`Current Month Cash Balance: ${currentCashIncome - currentCashExpense}`);

    console.log('\n--- Previous Months Cash Transactions ---');
    let prevCashIncome = 0;
    let prevCashExpense = 0;
    previousTxs.forEach(t => {
        const isV = isVale(t);
        const isEx = isExcludedFromCash(t);
        if (!isV && !isEx) {
            if (t.type === 'income' && t.category !== 'Pagamento de Fatura') {
                prevCashIncome += t.amount;
            } else if (t.type === 'expense' || t.category === 'Pagamento de Fatura') {
                prevCashExpense += t.amount;
            }
        }
    });
    console.log(`Previous Cash Income: ${prevCashIncome}`);
    console.log(`Previous Cash Expense: ${prevCashExpense}`);
    console.log(`Previous Cash Balance: ${prevCashIncome - prevCashExpense}`);
    console.log(`GRAND TOTAL CASH: ${(prevCashIncome - prevCashExpense) + (currentCashIncome - currentCashExpense)}`);
}

run();
