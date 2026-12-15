import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const supabase = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

async function check() {
    const { data, error } = await supabase
        .from('master_config')
        .select('*')
        .like('key', 'family_%');
    
    if (error) {
        console.error('Error:', error);
        return;
    }
    
    // Show all families with their contractValue
    const families = data.map(row => ({
        key: row.key,
        name: row.value?.name,
        contractValue: row.value?.contractValue,
        createdAt: row.value?.createdAt
    }));
    
    // Sort by createdAt descending (most recent first)
    families.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    
    console.log('Recent families (most recent first):');
    families.forEach(f => {
        console.log(`  [${f.key}] name="${f.name}" contractValue=${f.contractValue} createdAt=${f.createdAt}`);
    });
}
check();
