import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
    console.error('Missing Supabase URL or Key in .env');
    process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

async function run() {
    console.log('Fetching last 30 transactions...');
    const { data, error } = await supabase
        .from('transactions')
        .select('*')
        .eq('deleted', false)
        .order('date', { ascending: false })
        .limit(30);

    if (error) {
        console.error('Error fetching transactions:', error);
        return;
    }

    console.log(`Found ${data.length} transactions:`);
    data.forEach(t => {
        console.log(`[${t.date}] [${t.type}] [Cat: ${t.category}] [Amt: ${t.amount}] Desc: "${t.description}"`);
    });
}

run();
