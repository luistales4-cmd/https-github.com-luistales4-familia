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
            // Formato Netlify: caminho relativo sem barra inicial ou com barra
            results.push({ fullPath, relPath: '/' + relPath, cleanPath: relPath, sha1, size: stat.size });
        }
    });
    return results;
}

async function uploadAndFinish() {
    const DEPLOY_ID = '6b05ed0d3c1074510c0bd378';
    const files = getAllFiles(DIST_DIR);
    
    // Buscar deploy
    const checkRes = await fetch(`https://api.netlify.com/api/v1/sites/${SITE_ID}/deploys/${DEPLOY_ID}`, {
        headers: { 'Authorization': `Bearer ${TOKEN}` }
    });
    const deploy = await checkRes.json();
    console.log('Required hashes:', deploy.required);

    for (const sha of deploy.required) {
        const fileObj = files.find(f => f.sha1 === sha);
        if (!fileObj) {
            console.error('File not found for sha:', sha);
            continue;
        }
        console.log(`Uploading ${fileObj.cleanPath} (${fileObj.size} bytes)...`);
        const fileBuffer = fs.readFileSync(fileObj.fullPath);
        const upRes = await fetch(`https://api.netlify.com/api/v1/deploys/${DEPLOY_ID}/files/${encodeURIComponent(fileObj.cleanPath)}`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${TOKEN}`,
                'Content-Type': 'application/octet-stream'
            },
            body: fileBuffer
        });
        console.log(`Uploaded ${fileObj.cleanPath} -> status ${upRes.status}`);
    }

    // Polling status
    for (let i = 0; i < 15; i++) {
        await new Promise(r => setTimeout(r, 2000));
        const stRes = await fetch(`https://api.netlify.com/api/v1/sites/${SITE_ID}/deploys/${DEPLOY_ID}`, {
            headers: { 'Authorization': `Bearer ${TOKEN}` }
        });
        const st = await stRes.json();
        console.log('Deploy state:', st.state);
        if (st.state === 'ready') {
            console.log('READY! Now publishing...');
            const pubRes = await fetch(`https://api.netlify.com/api/v1/sites/${SITE_ID}/deploys/${DEPLOY_ID}/restore`, {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${TOKEN}`, 'Content-Length': '0' }
            });
            const pub = await pubRes.json();
            console.log('Published status:', pub.state);
            return;
        }
    }
}

uploadAndFinish().catch(console.error);
