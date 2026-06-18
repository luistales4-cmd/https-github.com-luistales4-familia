import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const url = process.env.VITE_SUPABASE_URL;
const key = process.env.VITE_SUPABASE_ANON_KEY;

if (!url || !key) {
    console.error("Environment variables VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY are missing.");
    process.exit(1);
}

const supabase = createClient(url, key);

async function main() {
    console.log("Fetching master config keys...");
    const { data: configs, error: err1 } = await supabase
        .from('master_config')
        .select('key, value');
        
    if (err1) {
        console.error("Error fetching configs:", err1);
    } else {
        console.log(`Found ${configs.length} configs:`);
        configs.forEach(c => {
            console.log(`- Key: ${c.key}`);
            if (c.key.startsWith('family_')) {
                console.log(`  Value:`, JSON.stringify(c.value, null, 2));
            }
        });
    }

    console.log("\nFetching recent transactions...");
    const { data: txs, error: err2 } = await supabase
        .from('transactions')
        .select('*')
        .eq('deleted', false)
        .order('date', { ascending: false })
        .limit(20);

    if (err2) {
        console.error("Error fetching transactions:", err2);
    } else {
        console.log(`Found ${txs.length} active transactions (showing top 20):`);
        txs.forEach(t => {
            console.log(`- [${t.date}] ${t.description} | Category: ${t.category} | Type: ${t.type} | Amount: ${t.amount}`);
        });
    }
}

main();
