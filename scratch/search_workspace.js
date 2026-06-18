import fs from 'fs';
import path from 'path';

function searchDir(dir) {
    const files = fs.readdirSync(dir);
    files.forEach(file => {
        const fullPath = path.join(dir, file);
        if (fs.statSync(fullPath).isDirectory()) {
            if (file !== 'node_modules' && file !== '.git' && file !== 'dist') {
                searchDir(fullPath);
            }
        } else {
            if (fullPath.endsWith('.js') || fullPath.endsWith('.html') || fullPath.endsWith('.css') || fullPath.endsWith('.json')) {
                const content = fs.readFileSync(fullPath, 'utf8');
                const terms = ['pagas', 'faturas', 'todas as'];
                terms.forEach(term => {
                    let idx = -1;
                    while ((idx = content.toLowerCase().indexOf(term, idx + 1)) !== -1) {
                        console.log(`Found "${term}" in ${fullPath} at index ${idx}:`);
                        console.log(`...${content.substring(Math.max(0, idx - 60), Math.min(content.length, idx + 60))}...`);
                    }
                });
            }
        }
    });
}

console.log("Searching workspace...");
searchDir('.');
console.log("Search finished.");
