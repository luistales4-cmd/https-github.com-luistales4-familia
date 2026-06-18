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

async function reset() {
    for (const email of ['luistales4@gmail.com', 'dudu@uol.com.br']) {
        const key = `family_${email.toLowerCase().trim()}`;
        const { data, error } = await supabase
            .from('master_config')
            .select('value')
            .eq('key', key)
            .single();
        
        if (error) {
            console.error(`Error fetching ${email}:`, error.message);
            continue;
        }
        
        if (data && data.value) {
            const family = data.value;
            family.contractSigned = false;
            delete family.contractSignedAt;
            delete family.contractIp;
            delete family.contractName;
            delete family.contractCpf;
            delete family.contractValue;
            delete family.contractText;
            
            const { error: saveError } = await supabase
                .from('master_config')
                .upsert({ key, value: family });
            
            if (saveError) {
                console.error(`Error saving ${email}:`, saveError.message);
            } else {
                console.log(`Successfully reset contract status for ${email}`);
            }
        }
    }
}

reset().catch(console.error);
