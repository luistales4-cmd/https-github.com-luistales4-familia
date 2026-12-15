import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const supabase = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

async function check() {
    // Get full raw value for pato
    const { data, error } = await supabase
        .from('master_config')
        .select('*')
        .eq('key', 'family_pato@uol.com.br');
    
    if (error) {
        console.error('Error:', error);
        return;
    }
    
    console.log('RAW data for pato@uol.com.br:');
    console.log(JSON.stringify(data, null, 2));
}
check();
