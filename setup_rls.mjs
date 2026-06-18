// Script para ativar RLS no Supabase automaticamente
// Uso: node setup_rls.mjs SUA_SERVICE_ROLE_KEY_AQUI

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://vjvhinydbyajkescfhrr.supabase.co';
const SERVICE_ROLE_KEY = process.argv[2];

if (!SERVICE_ROLE_KEY) {
  console.error('❌ Informe a Service Role Key como argumento:');
  console.error('   node setup_rls.mjs eyJhbGci...');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false }
});

const SQL_STATEMENTS = [
  // Ativar RLS
  `ALTER TABLE transactions ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE master_config ENABLE ROW LEVEL SECURITY`,

  // Remover políticas antigas se existirem
  `DROP POLICY IF EXISTS "Deny anon master_config" ON master_config`,
  `DROP POLICY IF EXISTS "Deny anon transactions" ON transactions`,

  // Criar políticas que bloqueiam acesso direto via chave anon
  `CREATE POLICY "Deny anon master_config" ON master_config FOR ALL TO anon USING (false)`,
  `CREATE POLICY "Deny anon transactions" ON transactions FOR ALL TO anon USING (false)`,
];

console.log('🔒 Configurando Row Level Security no Supabase...\n');

for (const sql of SQL_STATEMENTS) {
  try {
    const { error } = await supabase.rpc('exec_sql', { sql_query: sql }).throwOnError();
    if (error) throw error;
    console.log(`  ✅ ${sql.substring(0, 60)}...`);
  } catch (err) {
    // Tenta via query direta
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/exec_sql`, {
        method: 'POST',
        headers: {
          'apikey': SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ sql_query: sql })
      });
      if (!res.ok) {
        const text = await res.text();
        console.warn(`  ⚠️  ${sql.substring(0, 50)}... → ${text.substring(0, 100)}`);
      } else {
        console.log(`  ✅ ${sql.substring(0, 60)}...`);
      }
    } catch (e2) {
      console.warn(`  ⚠️  Não foi possível executar via RPC: ${sql.substring(0, 50)}...`);
    }
  }
}

// Verificar status do RLS
console.log('\n📋 Verificando status do RLS...');
const { data, error } = await supabase
  .from('master_config')
  .select('count', { count: 'exact', head: true });

if (error && error.code === '42501') {
  console.log('✅ RLS está ATIVO — acesso anon bloqueado corretamente!');
} else if (!error) {
  console.warn('⚠️  RLS pode não estar ativo ainda. Verifique no painel do Supabase.');
} else {
  console.log('ℹ️  Status:', error.message);
}

console.log('\n🎉 Configuração concluída!');
console.log('📌 Verifique no Supabase → Authentication → Policies se as políticas aparecem.');
