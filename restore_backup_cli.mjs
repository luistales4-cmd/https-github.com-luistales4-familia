// ============================================================
// RESTAURAÇÃO DE BACKUP CLI - Familia App
// Restaura todos os dados do arquivo JSON local para o Supabase
// Uso: node restore_backup_cli.mjs
// ============================================================

import { createClient } from '@supabase/supabase-js';
import { readFileSync, existsSync } from 'fs';
import dotenv from 'dotenv';
dotenv.config();

const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SERVICE_KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY; // Requer service role key para passar por cima de RLS se necessário
const BACKUP_FILE  = './backups/backup-completo-pronto.json';

if (!SUPABASE_URL || !SERVICE_KEY) {
    console.error('❌ Erro: Faltam variáveis de ambiente (VITE_SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY).');
    process.exit(1);
}

if (!existsSync(BACKUP_FILE)) {
    console.error(`❌ Erro: O arquivo de backup unificado não foi encontrado em: ${BACKUP_FILE}`);
    console.log('Execute "node backup.mjs" primeiro para criar um backup mais recente.');
    process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

async function restore() {
    console.log(`\n⏳ Lendo arquivo de backup: ${BACKUP_FILE}...`);
    const fileContent = readFileSync(BACKUP_FILE, 'utf8');
    const backup = JSON.parse(fileContent);

    const { configs, families, users, transactions } = backup;
    let restoredConfigs = 0;
    let restoredTxs = 0;

    console.log('\n🚀 Iniciando restauração no Supabase...\n');

    // 1. Restaurar configurações/famílias/usuários via configs brutas
    if (Array.isArray(configs) && configs.length > 0) {
        console.log(`⏳ Restaurando ${configs.length} registros em 'master_config'...`);
        for (const c of configs) {
            if (!c.key) continue;
            const { error } = await supabase
                .from('master_config')
                .upsert({ key: c.key, value: c.value });
            if (error) {
                console.error(`❌ Erro ao restaurar config '${c.key}':`, error.message);
            } else {
                restoredConfigs++;
            }
        }
        console.log(`✅ Configurações e Famílias restauradas: ${restoredConfigs}/${configs.length}`);
    } else {
        // Se for o formato separado de families e users
        if (Array.isArray(families) && families.length > 0) {
            console.log(`⏳ Restaurando ${families.length} famílias em 'master_config'...`);
            for (const f of families) {
                const familyId = (f.familyId || f.id || '').toLowerCase().trim();
                if (!familyId) continue;
                const key = `family_${familyId}`;
                const value = { ...f };
                delete value.familyId;
                delete value.id;
                const { error } = await supabase.from('master_config').upsert({ key, value });
                if (!error) restoredConfigs++;
            }
        }
        if (Array.isArray(users) && users.length > 0) {
            console.log(`⏳ Restaurando ${users.length} usuários em 'master_config'...`);
            for (const u of users) {
                const email = (u.email || u.key?.replace('user_', '') || '').toLowerCase().trim();
                if (!email) continue;
                const key = `user_${email}`;
                const value = u.value !== undefined ? u.value : { ...u };
                const { error } = await supabase.from('master_config').upsert({ key, value });
                if (!error) restoredConfigs++;
            }
        }
        console.log(`✅ Registros parciais de master_config restaurados: ${restoredConfigs}`);
    }

    // 2. Restaurar transações financeiras
    if (Array.isArray(transactions) && transactions.length > 0) {
        console.log(`⏳ Mapeando e restaurando ${transactions.length} transações...`);
        const toInsert = transactions.map(t => ({
            id: t.id,
            family_email: t.family_email || t.familyEmail || '',
            amount: t.amount || 0,
            description: t.description || '',
            category: t.category || '',
            type: t.type || 'expense',
            date: t.date || new Date().toISOString().split('T')[0],
            deleted: t.deleted || false,
            metadata: t.metadata || {}
        })).filter(t => t.id && t.family_email);

        if (toInsert.length > 0) {
            // Upsert em lotes de 200
            for (let i = 0; i < toInsert.length; i += 200) {
                const batch = toInsert.slice(i, i + 200);
                const { error } = await supabase
                    .from('transactions')
                    .upsert(batch, { onConflict: 'id' });
                
                if (error) {
                    console.error(`❌ Erro no lote de transações (${i} a ${i + batch.length}):`, error.message);
                } else {
                    restoredTxs += batch.length;
                }
            }
        }
        console.log(`✅ Transações restauradas: ${restoredTxs}/${toInsert.length}`);
    }

    console.log('\n🎉 Restauração por terminal concluída com sucesso!');
    console.log(`📊 Resumo final gravado no banco de dados:`);
    console.log(`   • Registros (Famílias/Usuários): ${restoredConfigs}`);
    console.log(`   • Transações Financeiras: ${restoredTxs}\n`);
}

restore().catch(err => {
    console.error('❌ Erro fatal na restauração:', err.message);
    process.exit(1);
});
