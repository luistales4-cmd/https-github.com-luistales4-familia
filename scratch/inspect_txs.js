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
    console.log('Fetching master config...');
    const { data, error } = await supabase
        .from('master_config')
        .select('*')
        .eq('key', 'family_dudu@uol.com.br')
        .single();

    if (error) {
        console.error('Error:', error);
        return;
    }

    console.log('Master config value:', JSON.stringify(data.value, null, 2));
}

run();
