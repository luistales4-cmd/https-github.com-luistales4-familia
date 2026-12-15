import puppeteer from 'puppeteer';

const b = await puppeteer.launch({ headless: true });
const p = await b.newPage();
await p.setViewport({ width: 1366, height: 768 });

await p.goto('https://dist-omega-rust-79.vercel.app', { waitUntil: 'networkidle2', timeout: 30000 });
await p.screenshot({ path: 'C:/Users/LBC Sistemas/.gemini/antigravity/brain/e95b90cf-1117-4461-ac4c-230b777e2895/scratch/vercel_desktop_auth.png' });

await p.evaluate(() => {
  localStorage.setItem('fam_session', JSON.stringify({
    email: 'luistales4@gmail.com',
    familyId: 'luistales4@gmail.com',
    familyName: 'Luis e Amanda',
    role: 'admin',
    status: 'active'
  }));
});
await p.reload({ waitUntil: 'networkidle2', timeout: 30000 });
await new Promise(r => setTimeout(r, 2000));
await p.screenshot({ path: 'C:/Users/LBC Sistemas/.gemini/antigravity/brain/e95b90cf-1117-4461-ac4c-230b777e2895/scratch/vercel_desktop_dash.png' });

await p.click('.nav-item[data-view="investimentos"]');
await new Promise(r => setTimeout(r, 2000));
await p.screenshot({ path: 'C:/Users/LBC Sistemas/.gemini/antigravity/brain/e95b90cf-1117-4461-ac4c-230b777e2895/scratch/vercel_desktop_invest.png' });

console.log('Done desktop screenshots');
await b.close();
process.exit(0);
