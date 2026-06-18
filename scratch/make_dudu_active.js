import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const url = process.env.VITE_SUPABASE_URL;
const key = process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(url, key);

async function main() {
    console.log("Updating family dudu@uol.com.br...");
    const { data: family, error: fetchErr } = await supabase
        .from('master_config')
        .select('*')
        .eq('key', 'family_dudu@uol.com.br')
        .single();
        
    if (fetchErr) {
        console.error("Fetch error:", fetchErr);
        return;
    }
    
    const val = family.value;
    val.status = 'active';
    val.expiresAt = '2028-12-31';
    
    const { error: updateErr } = await supabase
        .from('master_config')
        .upsert({ key: 'family_dudu@uol.com.br', value: val });
        
    if (updateErr) {
        console.error("Update error:", updateErr);
    } else {
        console.log("Family dudu@uol.com.br updated successfully to active and expires on 2028-12-31!");
    }
}

main();
