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
    // Get master config
    const { data: configs } = await supabase.from('master_config').select('*');
    const familyConfig = configs.find(c => c.key.startsWith('family_'));
    const masterConfig = familyConfig ? familyConfig.value : { cards: [] };
    const cardNames = (masterConfig.cards || []).map(c => c.name.toLowerCase().trim());
    console.log('Registered cards in master config:', cardNames);

    const isCard = (t) => {
        const desc = t.description || '';
        const lowerDesc = desc.toLowerCase();
        
        // Match the logic in app.js:
        const condCategory = t.category === 'Cartão de Crédito';
        const condCardPayment = isCardPayment(desc);
        const condIncludeCartao = lowerDesc.includes('[cartão]');
        
        let cardId = null;
        let invoiceId = null;
        let cleanDesc = desc;
        const matchC = desc.match(/^\[C:([^\|]+)\|I:([^\]]+)\]\s*(.*)$/);
        if (matchC) {
            cardId = matchC[1];
            invoiceId = matchC[2];
            cleanDesc = matchC[3];
        }
        
        const condCardId = !!cardId;
        const condInvoiceId = !!invoiceId;

        if (condCategory || condCardPayment || condIncludeCartao || condCardId || condInvoiceId) {
            return { result: true, reason: `category=${condCategory}, cardPayment=${condCardPayment}, includeCartao=${condIncludeCartao}, cardId=${condCardId}, invoiceId=${condInvoiceId}` };
        }

        const match = lowerDesc.match(/\[conta:\s*([^\]]+)\]/);
        if (match) {
            const accName = match[1].trim();
            const inCardNames = cardNames.includes(accName);
            if (inCardNames) {
                return { result: true, reason: `matchAccount=${accName}` };
            }
            return { result: false, reason: `matchAccount=${accName} but not in cardNames: ${JSON.stringify(cardNames)}` };
        }
        return { result: false, reason: 'none' };
    };

    // Get last 50 transactions
    const { data: txs } = await supabase.from('transactions').select('*').eq('deleted', false).order('date', { ascending: false });
    
    console.log('\n--- Transaction Analysis ---');
    txs.forEach(t => {
        const { result, reason } = isCard(t);
        // Only print those that seem related to cards or have [cartão]/[conta:] but we want to see their outcome
        if (t.description.includes('cartão') || t.description.includes('cartao') || t.description.includes('conta:') || t.category === 'Cartão de Crédito' || result) {
            console.log(`[isCard=${result ? 'TRUE ' : 'FALSE'}] [Reason: ${reason}] [Cat: ${t.category}] Desc: "${t.description}"`);
        }
    });
}

run();
