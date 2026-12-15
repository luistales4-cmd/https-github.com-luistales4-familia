// Servidor local de teste: serve o build e simula a API /api/db com dados fictícios em memória.
// Uso: node mock_server.mjs [porta]
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const PORT = Number(process.argv[2] || 8899);
const DIST = path.resolve('dist');

// ---- "banco de dados" em memória ----
const db = {
    master_data: {
        cards: [
            { id: 'card_nubank', name: 'Nubank', closingDay: 5, dueDay: 12, limit: 3000, brand: 'mastercard', color: '#8b5cf6' },
            { id: 'card_bb', name: 'Banco do Brasil', closingDay: 25, dueDay: 5, limit: 5000, brand: 'visa', color: '#f59e0b' }
        ],
        accounts: ['Conta Corrente', 'Carteira'],
        deletedCardNames: [],
        savingsGoals: [],
        categories: null
    },
    transactions: [],
    family_members: [
        { id: 'm1', name: 'Luis Tales', role: 'admin', avatar: 'LT' }
    ],
    users: {},  // preenchido em seed() com o hash SHA-256 de 123456
    family_familia_teste: { id: 'familia_teste', name: 'Família Teste', members: ['u1'] }
};

let seq = 1;
const novoId = () => 'tx_' + Date.now() + '_' + (seq++);

const hoje = new Date();
const iso = (d) => new Date(d).toISOString();


const sha256 = (t) => crypto.createHash('sha256').update(t).digest('hex');

// ---- Backup real do usuário (14/12/2026) ----
// Se existir ./backup-real.json, o mock usa os cartões e contas REAIS da família.
let BACKUP = null;
try {
    BACKUP = JSON.parse(fs.readFileSync(new URL('./backup-real.json', import.meta.url), 'utf8'));
} catch (e) { BACKUP = null; }

// Procura o backup completo mais recente na pasta do projeto
function backupCompleto() {
    try {
        const arquivos = fs.readdirSync(new URL('./', import.meta.url))
            .filter(f => f.startsWith('backup-familia-COMPLETO-') && f.endsWith('.json'))
            .sort().reverse();
        if (!arquivos.length) return null;
        const dados = JSON.parse(fs.readFileSync(new URL('./' + arquivos[0], import.meta.url), 'utf8'));
        console.log('Backup completo encontrado: ' + arquivos[0] + ' (' + (dados.transactions || []).length + ' lançamentos no arquivo)');
        return dados;
    } catch (e) { return null; }
}

function seed() {
    // usuário de teste (hash SHA-256 de "123456")
    db.users = {
        'teste@teste.com': {
            id: 'u1',
            email: 'teste@teste.com',
            name: 'Luis Tales',
            passwordHash: sha256('123456'),
            role: 'admin',
            status: 'active',
            familyId: 'familia_teste',
            familyName: 'Família Teste',
            createdAt: new Date().toISOString()
        }
    };
    const ano = hoje.getFullYear();
    const mes = hoje.getMonth();
    const dia = (d, m = mes, a = ano) => iso(new Date(a, m, d, 12, 0, 0));

    db.transactions = [
        // Nubank - antes do fechamento (dia 5)
        { id: novoId(), date: dia(2), description: 'supermercado [cartão] [conta: Nubank]', amount: 500, type: 'expense', category: 'Supermercado', user_id: 'u1' },
        { id: novoId(), date: dia(4), description: 'farmácia [cartão] [conta: Nubank]', amount: 120, type: 'expense', category: 'Saúde', user_id: 'u1' },
        // Nubank - DEPOIS do fechamento (dia 14) -> deve cair no ciclo aberto
        { id: novoId(), date: dia(14), description: 'posto de gasolina [cartão] [conta: Nubank]', amount: 300, type: 'expense', category: 'Transporte', user_id: 'u1' },
        // Banco do Brasil - fecha 25
        { id: novoId(), date: dia(10), description: 'loja de roupas [cartão] [conta: Banco do Brasil]', amount: 450, type: 'expense', category: 'Vestuário', user_id: 'u1' },
        { id: novoId(), date: dia(28), description: 'restaurante [cartão] [conta: Banco do Brasil]', amount: 180, type: 'expense', category: 'Alimentação', user_id: 'u1' },
        // Receita
        { id: novoId(), date: dia(5), description: 'salário [conta: Conta Corrente]', amount: 6000, type: 'income', category: 'Salário', user_id: 'u1' }
    ];
}
seed();

// ---- Aplica o backup real por cima dos dados de exemplo ----
if (BACKUP) {
    const fam = (BACKUP.families || []).find(f => f.familyId === 'luistales4@gmail.com') || (BACKUP.families || [])[0];
    if (fam) {
        db.master_data = {
            monthlyGoal: fam.monthlyGoal || 0,
            categoryGoals: fam.categoryGoals || {},
            savingsGoals: fam.savingsGoals || [],
            cards: fam.cards || [],
            accounts: fam.accounts || [],
            invoices: fam.invoices || [],
            authorizedEmails: [fam.familyId],
            deletedCardNames: fam.deletedCardNames || [],
            status: fam.status || 'active'
        };
        // a família precisa ficar na MESMA chave que o app procura: 'family_' + familyId
        const chaveFamilia = 'family_' + String(fam.familyId).toLowerCase().trim();
        db[chaveFamilia] = {
            id: fam.familyId,
            familyId: fam.familyId,
            name: fam.name || 'Família',
            status: fam.status || 'active',
            expiresAt: fam.expiresAt || null,
            members: ['u1']
        };
        db.family_familia_teste = db[chaveFamilia];
        db.users['teste@teste.com'].familyId = fam.familyId;
        db.users['teste@teste.com'].familyName = fam.name || 'Família';
        console.log('Backup real aplicado: ' + (fam.cards || []).length + ' cartões, ' + (fam.accounts || []).length + ' contas.');
    }
    // lançamentos do backup COMPLETO (backup-familia-COMPLETO-*.json, gerado do Supabase)
    // O campo da família é family_email, não familyId.
    const completo = backupCompleto();
    const fontes = [BACKUP, completo].filter(Boolean);
    let reais = [];
    for (const fonte of fontes) {
        if (!Array.isArray(fonte.transactions) || !fonte.transactions.length) continue;
        reais = fonte.transactions.filter(t => {
            const fam = t.family_email || t.familyId || '';
            if (fam !== 'luistales4@gmail.com') return false;
            return true; // traz TUDO: ativos e excluídos (o app esconde os excluídos na tela)
        });
        if (reais.length) break;
    }
    if (reais.length) {
        db.transactions = reais.map(t => ({ ...t, user_id: t.user_id || 'u1' }));
        console.log('Lançamentos reais carregados: ' + db.transactions.length);
    }

    // ---- USUÁRIOS REAIS (os 8 do backup) ----
    const fonteUsuarios = [BACKUP, completo].filter(Boolean)
        .map(f => f.users || []).find(u => u.length);
    if (fonteUsuarios) {
        for (const u of fonteUsuarios) {
            if (!u.email) continue;
            db.users[u.email.toLowerCase()] = {
                id: u.id || ('u_' + u.email),
                email: u.email,
                name: u.name || u.email.split('@')[0],
                // todos entram com a senha 123456 no ambiente local
                passwordHash: u.passwordHash || sha256('123456'),  // hash real do backup
                role: u.role || 'member',
                status: u.status || 'active',
                familyId: u.familyId || u.email,
                familyName: u.familyName || 'Família',
                createdAt: u.createdAt || new Date().toISOString()
            };
        }
        console.log('Usuários reais carregados: ' + fonteUsuarios.length);
    }

    // ---- FAMÍLIAS REAIS ----
    const fonteFamilias = [BACKUP, completo].filter(Boolean)
        .map(f => f.families || []).find(f => f.length);
    if (fonteFamilias) {
        for (const fam of fonteFamilias) {
            if (!fam.familyId) continue;
            const chave = 'family_' + String(fam.familyId).toLowerCase().trim();
            db[chave] = { ...fam, id: fam.familyId, name: fam.name || fam.familyId, status: fam.status || 'active' };
            db[chave].members = (fonteUsuarios || [])
                .filter(u => (u.familyId || u.email) === fam.familyId)
                .map(u => ({ id: u.id || ('u_' + u.email), name: u.name || u.email, role: u.role || 'member', avatar: '' }));
        }
        console.log('Famílias reais carregadas: ' + fonteFamilias.length);
    }
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.map': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

function json(res, code, obj) {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify(obj));
}

async function handleApi(req, res) {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { body = {}; }
    const { action, data } = body || {};
    const d = data || {};
    // LOG: mostra cada pedido do navegador, para diagnosticar tela vazia
    console.log('[API] ' + action + ' ' + JSON.stringify(d).slice(0, 120));

    switch (action) {
        case 'getMaster': {
            const key = d.key || 'master_data';
            // O app pede "family_<id>"; o mock guarda o master em master_data.
            // Qualquer chave "family_..." devolve o master (só há uma família local).
            if (key.startsWith('family_')) {
                return json(res, 200, { value: db.master_data ?? null });
            }
            return json(res, 200, { value: db[key] ?? null });
        }
        case 'saveMaster': {
            const key = d.key || 'master_data';
            if (key.startsWith('family_')) {
                db.master_data = d.value !== undefined ? d.value : d;
                return json(res, 200, { success: true });
            }
            db[key] = d.value !== undefined ? d.value : d;
            return json(res, 200, { success: true });
        }
        case 'getTransactions':
            // a API real devolve a LISTA direto (o app faz .map() nela)
            return json(res, 200, db.transactions
                .filter(t => !d.family_email || String(t.family_email).toLowerCase() === String(d.family_email).toLowerCase())
                .slice().sort((a, b) => new Date(b.date) - new Date(a.date)));
        case 'addTransaction': {
            const tx = { ...d, id: d.id || novoId(), created_at: new Date().toISOString() };
            db.transactions.push(tx);
            return json(res, 200, { success: true, transaction: tx });
        }
        case 'addTransactionBatch': {
            const list = Array.isArray(d) ? d : (d.transactions || []);
            const created = list.map(t => ({ ...t, id: t.id || novoId(), created_at: new Date().toISOString() }));
            db.transactions.push(...created);
            return json(res, 200, { success: true, count: created.length });
        }
        case 'updateTransaction': {
            const i = db.transactions.findIndex(t => t.id === d.id);
            if (i >= 0) db.transactions[i] = { ...db.transactions[i], ...d };
            return json(res, 200, { success: true });
        }
        case 'deleteTransaction': {
            db.transactions = db.transactions.filter(t => t.id !== d.id);
            return json(res, 200, { success: true });
        }
        case 'getFamilyMembers':
            return json(res, 200, { value: db.family_members });
        case 'saveFamilyMembers':
            db.family_members = d.members || d;
            return json(res, 200, { success: true });
        case 'getUser': {
            const key = `user_${String(d.email || '').toLowerCase().trim()}`;
            return json(res, 200, { value: db.users[String(d.email || '').toLowerCase().trim()] || null });
        }
        case 'saveUser': {
            const email = String(d.email || '').toLowerCase().trim();
            db.users[email] = d.value || d.user;
            return json(res, 200, { success: true });
        }
        case 'getAllUsers':
            // a API real devolve linhas de master_config: { key: 'user_<email>', value: {...} }
            return json(res, 200, Object.values(db.users).map(u => ({
                key: 'user_' + String(u.email).toLowerCase(),
                value: {
                    email: u.email, name: u.name, role: u.role, status: u.status,
                    familyId: u.familyId, familyName: u.familyName, createdAt: u.createdAt
                }
            })));
        case 'getAllFamilies':
            // a API real devolve linhas de master_config: { key: 'family_<id>', value: {...} }
            return json(res, 200, [...new Map(
                Object.keys(db).filter(k => k.startsWith('family_') && k !== 'family_members')
                    .map(k => db[k]).filter(f => f && f.id)
                    .map(f => [String(f.id).toLowerCase(), f])
            ).values()].map(f => {
                const { id, name, status, members, ...resto } = f;
                return {
                    key: 'family_' + String(f.id).toLowerCase(),
                    value: { familyId: f.id, name: f.name, status: f.status, members: f.members || [], ...resto }
                };
            }));
        case 'getFamily': {
            const id = String(d.familyId || '').toLowerCase().trim();
            return json(res, 200, { value: db['family_' + id] || null });
        }
        case 'saveFamily': {
            const id = String(d.familyId || '').toLowerCase().trim();
            db['family_' + id] = d.value || d.family;
            return json(res, 200, { success: true });
        }
        case 'reset':
            seed();
            return json(res, 200, { success: true });
        default:
            return json(res, 200, { success: true, value: null });
    }
}

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${PORT}`);

    if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' });
        return res.end();
    }

    if (url.pathname.startsWith('/api/')) return handleApi(req, res);

    // arquivos estáticos
    let file = path.join(DIST, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname));
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
    console.log(`Mock do app rodando em http://127.0.0.1:${PORT}`);
    console.log('Login: teste@teste.com / 123456');
    console.log('Dados de exemplo: Nubank (fecha 5, vence 12, limite 3000) e Banco do Brasil (fecha 25, vence 5, limite 5000)');
});
