import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const url = process.env.VITE_SUPABASE_URL;
const key = process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(url, key);

async function main() {
    console.log("Searching configs for 'lbb'...");
    const { data: configs, error: err1 } = await supabase
        .from('master_config')
        .select('*')
        .ilike('key', '%lbb%');
        
    if (err1) {
        console.error("Error configs:", err1);
    } else {
        console.log(`Found ${configs.length} configs:`);
        configs.forEach(c => {
            console.log(`- Key: ${c.key}`);
            console.log(`  Value:`, JSON.stringify(c.value, null, 2));
        });
    }

    console.log("\nSearching transactions for lbb@gmail.com...");
    const { data: txs, error: err2 } = await supabase
        .from('transactions')
        .select('*')
        .eq('family_email', 'lbb@gmail.com')
        .eq('deleted', false);

    if (err2) {
        console.error("Error transactions:", err2);
    } else {
        console.log(`Found ${txs.length} transactions for lbb@gmail.com.`);
        const cardTxs = txs.filter(t => t.description && (t.description.includes('[cartão]') || t.description.includes('[conta:')));
        console.log(`Found ${cardTxs.length} card transactions:`);
        cardTxs.forEach(t => {
            console.log(`- [${t.date}] ${t.description} | ${t.amount}`);
        });
    }
}

main();
