import fs from 'fs';
const text = fs.readFileSync('dist/assets/index-BulajDE5.js', 'utf8');
console.log('Contains /api/db:', text.includes('/api/db'));
console.log('Contains /api/chat:', text.includes('/api/chat'));
console.log('Contains via-link-direto:', text.includes('via-link-direto'));
