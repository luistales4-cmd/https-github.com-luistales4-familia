import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
    console.error('Missing Supabase env variables');
    process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseAnonKey);

async function check() {
    for (const email of ['luistales4@gmail.com', 'dudu@uol.com.br']) {
        const key = `family_${email.toLowerCase().trim()}`;
        const { data, error } = await supabase
            .from('master_config')
            .select('value')
            .eq('key', key)
            .single();
        
        if (error) {
            console.error(`Error fetching ${email}:`, error.message);
        } else if (data) {
            console.log(`\n--- Family data for ${email} ---`);
            console.log(JSON.stringify(data.value, null, 2));
        } else {
            console.log(`No data for ${email}`);
        }
    }
}

check().catch(console.error);
