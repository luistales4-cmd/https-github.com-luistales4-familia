// ============================================================
// BACKUP AUTOMÁTICO - Familia App
// Salva todos os dados do Supabase em arquivos JSON locais
// Uso: node backup.mjs
// Agendar: Task Scheduler do Windows (instruções no final)
// ============================================================

import { createClient } from '@supabase/supabase-js';
import { writeFileSync, mkdirSync, existsSync, readdirSync, statSync, unlinkSync } from 'fs';
import { join } from 'path';
import dotenv from 'dotenv';
dotenv.config();

const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SERVICE_KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BACKUP_DIR   = './backups';
const KEEP_BACKUPS = 30; // manter últimos 30 backups

if (!SUPABASE_URL || !SERVICE_KEY) {
    console.error('❌ Faltam variáveis de ambiente. Verifique o .env');
    process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

async function backup() {
    const now = new Date();
    const timestamp = now.toISOString().replace(/[:.]/g, '-').substring(0, 19);
    const backupFolder = join(BACKUP_DIR, timestamp);

    // Criar pasta de backup
    if (!existsSync(BACKUP_DIR)) mkdirSync(BACKUP_DIR);
    mkdirSync(backupFolder);

    console.log(`\n📦 Iniciando backup: ${timestamp}\n`);

    // ── 1. master_config (usuários, famílias, configurações) ──
    const { data: configs, error: e1 } = await supabase
        .from('master_config')
        .select('*');
    if (e1) throw new Error('Erro master_config: ' + e1.message);
    writeFileSync(join(backupFolder, 'master_config.json'), JSON.stringify(configs, null, 2));
    console.log(`✅ master_config: ${configs.length} registros`);

    // ── 2. transactions (lançamentos financeiros) ──
    const { data: txs, error: e2 } = await supabase
        .from('transactions')
        .select('*')
        .order('date', { ascending: false });
    if (e2) throw new Error('Erro transactions: ' + e2.message);
    writeFileSync(join(backupFolder, 'transactions.json'), JSON.stringify(txs, null, 2));

    const ativos   = txs.filter(t => !t.deleted).length;
    const deletados = txs.filter(t => t.deleted).length;
    console.log(`✅ transactions: ${txs.length} total (${ativos} ativos, ${deletados} deletados)`);

    // ── 3. Resumo por família ──
    const familias = {};
    txs.filter(t => !t.deleted).forEach(t => {
        if (!familias[t.family_email]) familias[t.family_email] = 0;
        familias[t.family_email]++;
    });

    // ── 4. Relatório do backup ──
    const report = {
        backup_at: now.toISOString(),
        total_configs: configs.length,
        total_transactions: txs.length,
        active_transactions: ativos,
        families: familias,
        users: configs.filter(c => c.key.startsWith('user_')).map(c => c.value?.email),
    };
    writeFileSync(join(backupFolder, 'report.json'), JSON.stringify(report, null, 2));

    // ── 5. Limpar backups antigos (manter só os últimos N) ──
    const allBackups = readdirSync(BACKUP_DIR)
        .filter(f => statSync(join(BACKUP_DIR, f)).isDirectory())
        .sort();
    
    const toDelete = allBackups.slice(0, Math.max(0, allBackups.length - KEEP_BACKUPS));
    toDelete.forEach(folder => {
        const path = join(BACKUP_DIR, folder);
        readdirSync(path).forEach(f => unlinkSync(join(path, f)));
        require('fs').rmdirSync(path);
        console.log(`🗑️  Backup antigo removido: ${folder}`);
    });

    // ── Resultado final ──
    console.log(`\n🎉 Backup concluído!`);
    console.log(`📁 Pasta: ${backupFolder}`);
    console.log(`📊 Resumo:`);
    console.log(`   • Usuários: ${report.users.length}`);
    console.log(`   • Transações ativas: ${ativos}`);
    console.log(`   • Famílias:`);
    Object.entries(familias).forEach(([email, count]) => {
        console.log(`     - ${email}: ${count} lançamentos`);
    });
    console.log(`\n✅ Backups mantidos: últimos ${KEEP_BACKUPS} dias\n`);
}

backup().catch(err => {
    console.error('❌ Erro no backup:', err.message);
    process.exit(1);
});
