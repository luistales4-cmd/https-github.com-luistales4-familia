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

async function cleanup() {
    console.log('Cleaning up test transactions from Supabase...');
    const { data, error } = await supabase
        .from('transactions')
        .delete()
        .eq('description', 'Offline Pizza Night');
    
    if (error) {
        console.error('Error deleting test transaction:', error.message);
    } else {
        console.log('Successfully cleaned up test transaction!');
    }
}

cleanup().catch(console.error);
