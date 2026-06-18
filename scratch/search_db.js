import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const url = process.env.VITE_SUPABASE_URL;
const key = process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(url, key);

async function main() {
    console.log("Searching transactions for 'pagas' or 'faturas' or 'Todas as'...");
    const { data: txs, error } = await supabase
        .from('transactions')
        .select('*');
        
    if (error) {
        console.error("Error fetching transactions:", error);
        return;
    }

    console.log(`Found ${txs.length} total transactions in DB.`);
    txs.forEach(t => {
        const desc = (t.description || '').toLowerCase();
        if (desc.includes('pagas') || desc.includes('faturas') || desc.includes('todas')) {
            console.log(`- Tx: [${t.date}] id=${t.id} desc="${t.description}" category="${t.category}" amount=${t.amount}`);
        }
    });

    console.log("\nSearching master configs...");
    const { data: configs, error: err2 } = await supabase
        .from('master_config')
        .select('*');
        
    if (err2) {
        console.error("Error fetching configs:", err2);
        return;
    }

    configs.forEach(c => {
        const valStr = JSON.stringify(c.value).toLowerCase();
        if (valStr.includes('pagas') || valStr.includes('faturas') || valStr.includes('todas')) {
            console.log(`- Config Key: ${c.key}`);
            console.log(`  Value snippet: ${JSON.stringify(c.value).substring(0, 200)}`);
        }
    });
}

main();
