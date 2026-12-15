// Script de Restauração do Banco de Dados
// Recria: superadmin + famílias conhecidas
// Uso: node scratch/restore_db.mjs

import { createClient } from '@supabase/supabase-js';
import { createHash } from 'crypto';
import dotenv from 'dotenv';
dotenv.config();

const url = process.env.VITE_SUPABASE_URL;
const key = process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(url, key);

// SHA-256 igual ao Web Crypto do frontend
function hashPassword(password) {
    return createHash('sha256').update(password).digest('hex');
}

const TODAY = new Date().toISOString();
const EXPIRES = '2027-12-31'; // licença longa para não bloquear

const families = [
    {
        familyId: 'luistales4@gmail.com',
        familyName: 'Administração',
        adminEmail: 'luistales4@gmail.com',
        adminName: 'Luis Tales',
        password: 'Luis1731$',
        role: 'superadmin',
        authorizedEmails: ['luistales4@gmail.com'],
    },
    {
        familyId: 'lbb@gmail.com',
        familyName: 'Família LBB',
        adminEmail: 'lbb@gmail.com',
        adminName: 'LBB',
        password: 'Familia2024!',
        role: 'admin',
        authorizedEmails: ['lbb@gmail.com'],
    },
    {
        familyId: 'dudu@uol.com.br',
        familyName: 'Família Dudu',
        adminEmail: 'dudu@uol.com.br',
        adminName: 'Dudu',
        password: 'Familia2024!',
        role: 'admin',
        authorizedEmails: ['dudu@uol.com.br', 'amanda@uol.com.br'],
    },
];

async function upsertRecord(key, value) {
    const { error } = await supabase.from('master_config').upsert({ key, value });
    if (error) throw new Error(`Erro ao salvar ${key}: ${error.message}`);
}

async function restore() {
    console.log('🔄 Iniciando restauração do banco...\n');

    for (const f of families) {
        const hash = hashPassword(f.password);

        // 1. Salvar usuário
        const userData = {
            name: f.adminName,
            email: f.adminEmail,
            passwordHash: hash,
            role: f.role,
            status: 'active',
            familyId: f.familyId,
            familyName: f.familyName,
            createdAt: TODAY,
        };
        await upsertRecord(`user_${f.adminEmail}`, userData);
        console.log(`✅ Usuário criado: ${f.adminEmail} | senha: ${f.password}`);

        if (f.role === 'superadmin') continue; // superadmin não tem family separado

        // 2. Salvar família
        const familyData = {
            id: f.familyId,
            name: f.familyName,
            adminEmail: f.adminEmail,
            status: 'active',
            expiresAt: EXPIRES,
            createdAt: TODAY,
            authorizedEmails: f.authorizedEmails,
        };
        await upsertRecord(`family_${f.familyId}`, familyData);

        // 3. Salvar master config da família
        const masterData = {
            monthlyGoal: 0,
            categoryGoals: {},
            savingsGoals: [],
            cards: [],
            accounts: [],
            invoices: [],
            authorizedEmails: f.authorizedEmails,
            status: 'active',
            expiresAt: EXPIRES,
            name: f.familyName,
            adminEmail: f.adminEmail,
        };
        await upsertRecord(`family_${f.familyId}`, familyData);
        await supabase.from('master_config').upsert({ key: `family_${f.familyId}`, value: familyData });

        console.log(`✅ Família criada: ${f.familyName} | email: ${f.adminEmail}\n`);
    }

    // Verificar resultado
    const { data } = await supabase.from('master_config').select('key');
    console.log(`\n📊 Total de registros no banco: ${data?.length || 0}`);
    data?.forEach(r => console.log(`   - ${r.key}`));
    console.log('\n🎉 Restauração concluída!');
    console.log('\n📋 SENHAS TEMPORÁRIAS:');
    console.log('   luistales4@gmail.com → Luis1731$');
    console.log('   lbb@gmail.com        → Familia2024!');
    console.log('   dudu@uol.com.br      → Familia2024!');
    console.log('   amanda@uol.com.br    → precisa se registrar (já está na lista de autorizados de dudu)');
}

restore().catch(e => { console.error('❌ Erro:', e.message); process.exit(1); });
