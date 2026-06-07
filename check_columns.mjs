import pkg from './src/lib/supabase.js';
const { supabase } = pkg;

async function test() {
    const { data, error } = await supabase.from('transactions').select('*').limit(1);
    console.log('Columns:', Object.keys(data[0] || {}));
}
test();
