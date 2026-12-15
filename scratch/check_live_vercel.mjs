import puppeteer from 'puppeteer';

const b = await puppeteer.launch({ headless: true });
const p = await b.newPage();
const errs = [];
const fails = [];
p.on('pageerror', e => errs.push('PAGEERR: ' + e.message));
p.on('console', m => { if (m.type() === 'error') errs.push('CONSOLEERR: ' + m.text()); });
p.on('requestfailed', req => fails.push(req.url + ' -> ' + req.failure()?.errorText));

// 1. Sem login (tela inicial)
await p.goto('https://dist-omega-rust-79.vercel.app', { waitUntil: 'networkidle2', timeout: 30000 });
await new Promise(r => setTimeout(r, 1500));

const bodyBefore = await p.evaluate(() => ({
  title: document.title,
  scripts: [...document.scripts].map(s => s.src),
  hasInvestNav: !!document.querySelector('[data-view="investimentos"]'),
  navItems: [...document.querySelectorAll('.nav-item')].map(n => n.innerText.trim()),
  visibleSection: [...document.querySelectorAll('section')].filter(s => !s.classList.contains('hidden')).map(s => s.id),
  bodyTextLen: document.body.innerText.trim().length,
  bodyTextPreview: document.body.innerText.trim().slice(0, 300)
}));

// 2. Com session injetada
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

const bodyAfter = await p.evaluate(() => ({
  visibleSection: [...document.querySelectorAll('section')].filter(s => !s.classList.contains('hidden')).map(s => s.id),
  navItems: [...document.querySelectorAll('.nav-item')].map(n => ({ view: n.dataset.view, text: n.innerText.trim(), rect: n.getBoundingClientRect() })),
  cash: document.getElementById('total-balance')?.textContent,
  savings: document.getElementById('savings-total-balance')?.textContent
}));

// 3. Click Investir
await p.click('.nav-item[data-view="investimentos"]');
await new Promise(r => setTimeout(r, 2500));
const investAfter = await p.evaluate(() => ({
  activeView: [...document.querySelectorAll('.view.active')].map(v => v.id),
  investTextLen: document.getElementById('view-investimentos')?.innerText?.trim()?.length || 0,
  investPreview: document.getElementById('view-investimentos')?.innerText?.trim()?.slice(0, 350) || ''
}));

console.log(JSON.stringify({ errs, fails, bodyBefore, bodyAfter, investAfter }, null, 2));
await b.close();
process.exit(0);
