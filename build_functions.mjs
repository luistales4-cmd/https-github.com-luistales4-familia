// Empacota as funções do Netlify para deploy por upload (sem build no Netlify)
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const SRC = 'netlify/functions';
const OUT = 'netlify-upload/functions';
fs.rmSync('netlify-upload', { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const funcoes = fs.readdirSync(SRC).filter(f => f.endsWith('.js'));
const manifest = [];

for (const arquivo of funcoes) {
  const nome = path.basename(arquivo, '.js');
  const conteudo = fs.readFileSync(path.join(SRC, arquivo));
  const destino = path.join(OUT, arquivo);
  fs.writeFileSync(destino, conteudo);
  manifest.push({ name: nome, path: '/.netlify/functions/' + nome, sha256: sha(conteudo) });
  console.log('função:', nome, `(${conteudo.length} bytes)`);
}

// as funções importam de ../../api/*.js -> precisamos subir a pasta api junto
function copiarDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copiarDir(s, d);
    else { const b = fs.readFileSync(s); fs.writeFileSync(d, b); manifest.push({ path: '/' + path.relative('netlify-upload', d).replace(/\\/g,'/'), sha256: sha(b) }); }
  }
}
copiarDir('api', 'netlify-upload/api');
copiarDir('netlify/functions', 'netlify-upload/netlify/functions');

fs.writeFileSync('netlify-upload/manifest.json', JSON.stringify(manifest, null, 1));
console.log('');
console.log('total de arquivos no manifesto:', manifest.length);
