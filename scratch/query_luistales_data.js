import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const url = process.env.VITE_SUPABASE_URL;
const key = process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(url, key);

async function main() {
    console.log("Searching transactions for luistales4@gmail.com...");
    const { data: txs, error } = await supabase
        .from('transactions')
        .select('*')
        .eq('family_email', 'luistales4@gmail.com')
        .eq('deleted', false);

    if (error) {
        console.error("Error:", error);
        return;
    }

    console.log(`Found ${txs.length} transactions for luistales4@gmail.com.`);
    txs.forEach(t => {
        console.log(`- [${t.date}] ${t.description} | Category: ${t.category} | Type: ${t.type} | Amount: ${t.amount}`);
    });
}

main();
