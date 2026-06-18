import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(supabaseUrl, supabaseKey);

const cardNames = ['excard']; // from master_config

function isCardPayment(desc) {
    if (!desc) return false;
    const d = desc.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (/juros|iof|multa|compra/i.test(d)) return false;
    if (/salario|provento|folha|honorarios|fornecedor|resgate|aplicacao|investimento/i.test(d)) return false;
    const hasCardWord = /fatura|cartao|credit|c\.cred|nubank|itaucard|bradescard|visa|mastercard|elo|hipercard/i.test(d);
    if (hasCardWord) {
        if (/pagamento|pagto|pgto|pag\b|liquidacao|recebido|efetuado|debito|credito|deb\.?aut/i.test(d)) {
            return true;
        }
        if (/^(pagamento|pagto|pgto|pgto\.|pagto\.)\b/i.test(d.trim())) return true;
    }
    return /pagamento\s*(recebido|efetuado|de\s*fatura|da\s*fatura|fatura|cartao|do\s*cartao)|pagto\s*(fatura|cartao)|pgto\s*(fatura|cartao)/i.test(d) ||
           /pgto\.?\s*fatura|pagto\.?\s*fatura|pgto\.?\s*cartao|pagto\.?\s*cartao/i.test(d) ||
           /credito\s*pagamento|pagamento\s*credito/i.test(d);
}

function isCardTransaction(t, cardNames = []) {
    if (!t) return false;
    const desc = t.description || '';
    const lowerDesc = desc.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const categoryLower = (t.category || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const isCardCat = categoryLower.includes('cartao de credito');
    if (isCardCat || isCardPayment(desc) || lowerDesc.includes('[cartao]') || !!t.cardId || !!t.invoiceId) {
        return true;
    }
    const match = lowerDesc.match(/\[conta:\s*([^\]]+)\]/);
    if (match) {
        const accName = match[1].trim();
        const normalizedCardNames = cardNames.map(name => name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim());
        if (normalizedCardNames.includes(accName)) {
            return true;
        }
        if (accName.includes('cartao') || accName.includes('credit') || accName.includes('nubank') || accName.includes('digio') || accName.includes('neon')) {
            return true;
        }
    }
    return false;
}

async function run() {
    const { data: allTxs } = await supabase
        .from('transactions')
        .select('*')
        .eq('family_email', 'dudu@uol.com.br')
        .eq('deleted', false);

    const isCardTx = (t) => {
        if (t.category === 'Pagamento de Fatura') return true;
        return isCardTransaction(t, cardNames);
    };

    const allCardTxs = allTxs.filter(isCardTx);

    // Let's run calculations for both May (4) and June (5)
    for (const month of [4, 5]) {
        const year = 2026;
        const monthName = month === 4 ? 'May' : 'June';
        console.log(`\n=================== ${monthName} ${year} ===================`);

        // Filtra transações acumuladas ATÉ o mês selecionado
        const accumTxs = allCardTxs.filter(t => {
            const d = new Date(t.date);
            return d.getFullYear() < year || (d.getFullYear() === year && d.getMonth() <= month);
        });

        // 1. Overall calculations
        const accumPayments = accumTxs.filter(t => t.category === 'Pagamento de Fatura' || t.type === 'income');
        const accumExpenses = accumTxs.filter(t => t.type === 'expense' && t.category !== 'Pagamento de Fatura');
        const totalAccumPayments = accumPayments.reduce((s, t) => s + t.amount, 0);
        const totalAccumExpenses = accumExpenses.reduce((s, t) => s + t.amount, 0);
        const owes = totalAccumExpenses - totalAccumPayments;

        console.log(`Overall accum expenses: ${totalAccumExpenses}`);
        console.log(`Overall accum payments: ${totalAccumPayments}`);
        console.log(`Overall owes: ${owes}`);

        // 2. Breakdown calculations (same as openMultiPayModal)
        const accSet = new Set();
        let hasGenericTxs = false;
        allCardTxs.forEach(t => {
            const m = (t.description || '').match(/\[conta:\s*([^\]]+)\]/i);
            if (m) {
                accSet.add(m[1].trim());
            } else {
                hasGenericTxs = true;
            }
        });
        if (hasGenericTxs) accSet.add('');

        console.log('Detected accounts in allCardTxs:', Array.from(accSet));

        Array.from(accSet).sort().forEach(cardName => {
            const cardAccumTxs = accumTxs.filter(t => {
                const m = (t.description || '').match(/\[conta:\s*([^\]]+)\]/i);
                if (cardName === '') {
                    return !m;
                }
                return m && m[1].trim().toLowerCase() === cardName.toLowerCase();
            });
            const cardPayments = cardAccumTxs.filter(t => t.category === 'Pagamento de Fatura' || t.type === 'income');
            const cardExpenses = cardAccumTxs.filter(t => t.type === 'expense' && t.category !== 'Pagamento de Fatura');
            
            const expSum = cardExpenses.reduce((s, t) => s + t.amount, 0);
            const pmtSum = cardPayments.reduce((s, t) => s + t.amount, 0);
            const cardOwes = Math.max(0, expSum - pmtSum);

            console.log(`- Account "${cardName || 'Generic'}": Expenses=${expSum}, Payments=${pmtSum}, cardOwes=${cardOwes}`);
        });
    }
}

run();
