// Publica a pasta dist no Netlify via API (deploy por arquivos, sem precisar do site linkado)
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const TOKEN = process.env.NETLIFY_AUTH_TOKEN;
const SITE_ID = process.env.SITE_ID;
const DIST = process.argv[2] || 'dist';

if (!TOKEN || !SITE_ID) {
    console.error('Faltando NETLIFY_AUTH_TOKEN ou SITE_ID');
    process.exit(1);
}

const API = 'https://api.netlify.com/api/v1';
const headers = { Authorization: `Bearer ${TOKEN}` };

function walk(dir, base = '') {
    const out = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const rel = base ? `${base}/${e.name}` : e.name;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) out.push(...walk(full, rel));
        else out.push({ rel, full });
    }
    return out;
}

const sha1 = (buf) => crypto.createHash('sha1').update(buf).digest('hex');

const files = walk(DIST).map(f => {
    const buf = fs.readFileSync(f.full);
    return { ...f, buf, sha: sha1(buf) };
});

console.log(`Enviando ${files.length} arquivo(s) de ${DIST}...`);

// 1) cria o deploy
const createRes = await fetch(`${API}/sites/${SITE_ID}/deploys`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ files: Object.fromEntries(files.map(f => [f.rel, f.sha])) })
});
if (!createRes.ok) {
    console.error('Falha ao criar deploy:', createRes.status, await createRes.text());
    process.exit(1);
}
const deploy = await createRes.json();
console.log('Deploy criado:', deploy.id);

// 2) envia só os arquivos que faltam
const required = new Set(deploy.required || []);
let enviados = 0;
for (const f of files) {
    if (required.size && !required.has(f.sha)) continue;
    const up = await fetch(`${API}/deploys/${deploy.id}/files/${encodeURIComponent(f.rel)}`, {
        method: 'PUT',
        headers: { ...headers, 'Content-Type': 'application/octet-stream' },
        body: f.buf
    });
    if (!up.ok) {
        console.error(`Falha ao enviar ${f.rel}:`, up.status, await up.text());
        process.exit(1);
    }
    enviados++;
    console.log(`  ✓ ${f.rel}`);
}
console.log(`Enviados: ${enviados}`);

// 3) confirma
const done = await fetch(`${API}/deploys/${deploy.id}`, { headers });
const info = await done.json();
console.log('Estado do deploy:', info.state);
console.log('URL:', info.ssl_url || info.url || info.deploy_ssl_url);
