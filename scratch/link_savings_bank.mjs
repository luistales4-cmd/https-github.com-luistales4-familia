import { createClient } from '@supabase/supabase-js';
import { config } from 'dotenv';
config();

const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY);
const familyId = 'luistales4@gmail.com';
const masterKey = `family_${familyId}`;

// Buscar config atual
const { data: row, error: err } = await sb.from('master_config').select('value').eq('key', masterKey).single();
if (err) { console.error('Erro ao buscar:', err.message); process.exit(1); }

const cfg = row.value;
console.log('savingsGoals antes:', JSON.stringify(cfg.savingsGoals, null, 2));

// Vincular banco "Itaú amanda" à caixinha "Carro"
cfg.savingsGoals = (cfg.savingsGoals || []).map(g => {
    if (g.name === 'Carro') {
        return { ...g, bank: 'Itaú amanda' };
    }
    return g;
});

console.log('savingsGoals depois:', JSON.stringify(cfg.savingsGoals, null, 2));

// Salvar de volta
const { error: saveErr } = await sb.from('master_config').update({ value: cfg }).eq('key', masterKey);
if (saveErr) { console.error('Erro ao salvar:', saveErr.message); process.exit(1); }
console.log('✅ Banco "Itaú amanda" vinculado à caixinha "Carro" com sucesso!');
