import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const supabase = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

async function fix() {
    // Get current pato data
    const { data, error } = await supabase
        .from('master_config')
        .select('*')
        .eq('key', 'family_pato@uol.com.br')
        .single();
    
    if (error) { console.error('Error reading:', error); return; }
    
    const current = data.value;
    console.log('Current pato data:', JSON.stringify(current, null, 2));
    
    // Patch contractValue to 30 (as user intended)
    const updated = {
        ...current,
        contractValue: 30,
        dueDate: null,
        isResold: false,
        resellerName: ''
    };
    
    const { error: updateError } = await supabase
        .from('master_config')
        .update({ value: updated })
        .eq('key', 'family_pato@uol.com.br');
    
    if (updateError) { console.error('Error updating:', updateError); return; }
    
    console.log('✅ Pato updated! contractValue is now 30');
    console.log('Updated data:', JSON.stringify(updated, null, 2));
}
fix();
