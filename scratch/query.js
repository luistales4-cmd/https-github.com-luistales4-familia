import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY;

const supabase = createClient(supabaseUrl, supabaseAnonKey);

async function run() {
    try {
        const { data: txs, error } = await supabase
            .from('transactions')
            .select('*')
            .eq('family_email', 'luistales4@gmail.com')
            .eq('deleted', false);

        if (error) throw error;

        console.log(`All active transactions for luistales4@gmail.com:`);
        txs.forEach(t => {
            console.log(`Date: ${t.date} | ID: ${t.id} | Desc: ${t.description} | Amt: ${t.amount} | Type: ${t.type} | Cat: ${t.category}`);
        });

    } catch (e) {
        console.error('Error:', e);
    }
}

run();
