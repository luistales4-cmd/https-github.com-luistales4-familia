// Gera backup COMPLETO direto do Supabase (famílias, usuários, cartões e TODOS os lançamentos)
import { readFileSync, writeFileSync } from 'fs';

const env = Object.fromEntries(readFileSync('./.env','utf8').split('\n')
  .map(l=>l.trim()).filter(l=>l && !l.startsWith('#'))
  .map(l=>{const i=l.indexOf('=');return [l.slice(0,i).trim(), l.slice(i+1).trim().replace(/^["']|["']$/g,'')];}));

const url = env.VITE_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY || env.VITE_SUPABASE_ANON_KEY;

async function buscar(tabela, select='*', ordem='') {
  const todas = [];
  const PAGINA = 1000;
  let de = 0;
  for (;;) {
    const r = await fetch(`${url}/rest/v1/${tabela}?select=${select}${ordem}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Range: `${de}-${de+PAGINA-1}`, 'Range-Unit': 'items' }
    });
    if (!r.ok) throw new Error(`${tabela}: HTTP ${r.status} ${await r.text()}`);
    const j = await r.json();
    todas.push(...j);
    if (j.length < PAGINA) break;
    de += PAGINA;
  }
  return todas;
}

console.log('Buscando configs (famílias, usuários, cartões)...');
const configs = await buscar('master_config', '*');
console.log('  →', configs.length, 'configs');

console.log('Buscando TODOS os lançamentos...');
const transactions = await buscar('transactions', '*', '&order=date.desc');
console.log('  →', transactions.length, 'lançamentos');

const familias = configs.filter(c => c.key.startsWith('family_'));
const usuarios = configs.filter(c => c.key.startsWith('user_'));
const ativos = transactions.filter(t => !t.deleted);

const backup = {
  _backup_info: {
    app: 'Familia App - AL Soluções Web',
    date: new Date().toISOString(),
    version: '4.1 Pro',
    origem: 'backup direto do Supabase (corrige o backup do app que vinha zerado)',
    total_configs: configs.length,
    total_families: familias.length,
    total_users: usuarios.length,
    total_transactions: transactions.length,
    active_transactions: ativos.length
  },
  configs,
  families: familias.map(f => ({ familyId: f.key.replace(/^family_/, ''), ...(f.value || {}) })),
  users: usuarios.map(u => ({ email: u.key.replace(/^user_/, ''), ...(u.value || {}) })),
  transactions
};

const nome = `backup-familia-COMPLETO-${new Date().toISOString().replace(/[:.]/g,'-').slice(0,19)}.json`;
writeFileSync(nome, JSON.stringify(backup, null, 2));
console.log('');
console.log('✅ Arquivo gerado:', nome);
console.log('   famílias:', familias.length, '| usuários:', usuarios.length, '| lançamentos:', transactions.length);
console.log('');
console.log('Lançamentos por família:');
const por = {};
for (const t of transactions) por[t.family_email || '(sem família)'] = (por[t.family_email||'(sem)']||0)+1;
for (const [f,n] of Object.entries(por).sort((a,b)=>b[1]-a[1])) console.log(`  ${f.padEnd(32)} ${n}`);
