import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const supabase = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

async function check() {
    const { data, error } = await supabase
        .from('master_config')
        .select('*')
        .eq('key', 'family_ganco@uol.com.br')
        .single();
    if (error) {
        console.error('Error:', error);
    } else {
        console.log('Database Row:', JSON.stringify(data, null, 2));
    }
}
check();
