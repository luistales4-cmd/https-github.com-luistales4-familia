import fs from 'fs';

const html = fs.readFileSync('dist/index.html', 'utf8');
console.log('HTML contains dezenove:', html.includes('dezenove'));
console.log('HTML contains 19.90:', html.includes('19.90'));
console.log('HTML contains contractValue:', html.includes('contractValue'));

const js = fs.readFileSync('dist/assets/index-CdQ8dgH1.js', 'utf8');
console.log('JS contains contractValue:', js.includes('contractValue'));
console.log('JS contains 19.90:', js.includes('19.90'));
