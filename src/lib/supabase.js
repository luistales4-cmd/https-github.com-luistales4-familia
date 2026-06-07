import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

let supabase;
if (!supabaseUrl || !supabaseAnonKey) {
    console.warn('Supabase URL ou Key não encontradas nas variáveis de ambiente. Um cliente mock será usado (dados não serão persistidos).');
    // Mock client with the minimal API used in the app
    const mockTable = () => ({
        select: async () => ({ data: [], error: null }),
        insert: async () => ({ error: null }),
        upsert: async () => ({ error: null }),
        update: async () => ({ error: null })
    });
    supabase = {
        from: () => mockTable()
    };
} else {
    supabase = createClient(supabaseUrl, supabaseAnonKey);
}

export { supabase };
