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
            results.push({ fullPath, relPath: '/' + relPath, sha1, size: stat.size });
        }
    });
    return results;
}

async function deploy() {
    console.log('1. Scanning files in dist directory...');
    const files = getAllFiles(DIST_DIR);
    console.log(`Found ${files.length} files.`);

    const manifest = {};
    files.forEach(f => {
        manifest[f.relPath] = f.sha1;
    });

    console.log('2. Creating deploy on Netlify...');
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
        console.error('Failed to create deploy:', deployData);
        process.exit(1);
    }

    const deployId = deployData.id;
    console.log(`Deploy created. ID: ${deployId}. State: ${deployData.state}`);
    const required = deployData.required || [];
    console.log(`Files required for upload: ${required.length}`);

    for (let i = 0; i < required.length; i++) {
        const sha = required[i];
        const fileObj = files.find(f => f.sha1 === sha);
        if (!fileObj) {
            console.error(`File with SHA ${sha} not found in manifest!`);
            continue;
        }

        console.log(`[${i + 1}/${required.length}] Uploading ${fileObj.relPath} (${fileObj.size} bytes)...`);
        const fileBuffer = fs.readFileSync(fileObj.fullPath);
        const upRes = await fetch(`https://api.netlify.com/api/v1/deploys/${deployId}/files${fileObj.relPath}`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${TOKEN}`,
                'Content-Type': 'application/octet-stream'
            },
            body: fileBuffer
        });

        if (!upRes.ok) {
            console.error(`Failed to upload ${fileObj.relPath}: ${upRes.statusText}`);
        }
    }

    console.log('3. Polling deploy status...');
    let ready = false;
    for (let attempts = 0; attempts < 30; attempts++) {
        await new Promise(r => setTimeout(r, 2000));
        const checkRes = await fetch(`https://api.netlify.com/api/v1/sites/${SITE_ID}/deploys/${deployId}`, {
            headers: { 'Authorization': `Bearer ${TOKEN}` }
        });
        const currentDeploy = await checkRes.json();
        console.log(`Deploy status: ${currentDeploy.state}`);
        if (currentDeploy.state === 'ready') {
            ready = true;
            console.log('🚀 Deploy published successfully to: https://familia-chi-lac.netlify.app');
            break;
        }
    }

    if (!ready) {
        console.warn('Deploy timed out or still processing.');
    }
}

deploy().catch(err => {
    console.error('Fatal error during deploy:', err);
    process.exit(1);
});
