import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const url = process.env.VITE_SUPABASE_URL;
const key = process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(url, key);

async function main() {
    console.log("Fetching all user profiles...");
    const { data: users, error } = await supabase
        .from('master_config')
        .select('*')
        .like('key', 'user_%');
        
    if (error) {
        console.error("Error:", error);
        return;
    }

    users.forEach(u => {
        console.log(`Key: ${u.key}`);
        console.log(`Value:`, JSON.stringify(u.value, null, 2));
    });
}

main();
