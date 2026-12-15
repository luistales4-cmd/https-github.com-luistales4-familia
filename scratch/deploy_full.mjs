import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const SITE_ID = 'd1f47f4f-6f8a-45dd-9b14-1adb4d5f8f07';
const TOKEN = 'nfc_RqhvwnoCRrw7h8b2oPqFpDxgdKtXT1Wi42a1';
const DIST_DIR = path.resolve('dist');

function getAllFiles(dir, base = '') {
    let results = [];
    const list = fs.readdirSync(dir);
    list.forEach(file => {
        const fullPath = path.join(dir, file);
        const relPath = path.posix.join(base, file);
        const stat = fs.statSync(fullPath);
        if (stat && stat.isDirectory()) {
            results = results.concat(getAllFiles(fullPath, relPath));
        } else {
            const content = fs.readFileSync(fullPath);
            const sha1 = crypto.createHash('sha1').update(content).digest('hex');
            results.push({ fullPath, cleanPath: relPath, sha1, size: stat.size });
        }
    });
    return results;
}

async function deploy() {
    console.log('1. Lendo arquivos do dist...');
    const files = getAllFiles(DIST_DIR);
    console.log(`Encontrados ${files.length} arquivos.`);

    const manifest = {};
    files.forEach(f => {
        manifest['/' + f.cleanPath] = f.sha1;
    });

    console.log('2. Criando deploy no Netlify...');
    const createRes = await fetch(`https://api.netlify.com/api/v1/sites/${SITE_ID}/deploys`, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${TOKEN}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            files: manifest,
            async: true
        })
    });

    const deployData = await createRes.json();
    if (!createRes.ok) {
        console.error('Falha ao criar deploy:', deployData);
        process.exit(1);
    }

    const deployId = deployData.id;
    console.log(`Deploy criado: ${deployId} (State: ${deployData.state})`);

    // Busca detalhes do deploy para pegar os arquivos required
    const detailsRes = await fetch(`https://api.netlify.com/api/v1/sites/${SITE_ID}/deploys/${deployId}`, {
        headers: { 'Authorization': `Bearer ${TOKEN}` }
    });
    const details = await detailsRes.json();
    const required = details.required || [];
    console.log(`Arquivos necessários para upload: ${required.length}`);

    for (let i = 0; i < required.length; i++) {
        const sha = required[i];
        const fileObj = files.find(f => f.sha1 === sha);
        if (!fileObj) {
            console.error(`Arquivo com SHA ${sha} não encontrado!`);
            continue;
        }

        console.log(`[${i + 1}/${required.length}] Enviando ${fileObj.cleanPath} (${fileObj.size} bytes)...`);
        const fileBuffer = fs.readFileSync(fileObj.fullPath);
        const upRes = await fetch(`https://api.netlify.com/api/v1/deploys/${deployId}/files/${encodeURIComponent(fileObj.cleanPath)}`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${TOKEN}`,
                'Content-Type': 'application/octet-stream'
            },
            body: fileBuffer
        });

        if (!upRes.ok) {
            console.error(`Falha no upload de ${fileObj.cleanPath}:`, upRes.statusText);
        } else {
            console.log(`Sucesso: ${fileObj.cleanPath}`);
        }
    }

    console.log('3. Aguardando status ready...');
    for (let attempt = 0; attempt < 25; attempt++) {
        await new Promise(r => setTimeout(r, 2000));
        const stRes = await fetch(`https://api.netlify.com/api/v1/sites/${SITE_ID}/deploys/${deployId}`, {
            headers: { 'Authorization': `Bearer ${TOKEN}` }
        });
        const st = await stRes.json();
        console.log(`Status deploy: ${st.state}`);
        if (st.state === 'ready') {
            console.log('Publicando deploy em produção...');
            const pubRes = await fetch(`https://api.netlify.com/api/v1/sites/${SITE_ID}/deploys/${deployId}/restore`, {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${TOKEN}`, 'Content-Length': '0' }
            });
            const pub = await pubRes.json();
            console.log('🎉 Deploy publicado com sucesso em:', pub.ssl_url || pub.url);
            return;
        }
    }
}

deploy().catch(err => {
    console.error('Erro fatal no deploy:', err);
    process.exit(1);
});
