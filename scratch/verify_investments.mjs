import puppeteer from 'puppeteer';
import { spawn } from 'child_process';

const preview = spawn('npx', ['vite', 'preview', '--port', '4181', '--strictPort'], {
  cwd: 'd:\\familia',
  shell: true,
  stdio: 'pipe'
});

await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('vite preview timeout')), 15000);
  const check = d => {
    if (d.toString().includes('4181')) { clearTimeout(t); resolve(); }
  };
  preview.stdout.on('data', check);
  preview.stderr.on('data', check);
});

let browser;
try {
  browser = await puppeteer.launch({ headless: true });
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', err => pageErrors.push(err.message));

  await page.goto('http://localhost:4181/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    localStorage.setItem('fam_session', JSON.stringify({
      email: 'luistales4@gmail.com',
      familyId: 'luistales4@gmail.com',
      familyName: 'Luis e Amanda',
      role: 'admin',
      status: 'active'
    }));
  });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.dash-bank-pill', { timeout: 15000 });
  await new Promise(r => setTimeout(r, 900));

  const dashCheck = await page.evaluate(() => ({
    cashBalance: document.getElementById('total-balance')?.textContent?.trim(),
    savingsBalance: document.getElementById('savings-total-balance')?.textContent?.trim(),
    hasInvestNav: !!document.querySelector('.nav-item[data-view="investimentos"]')
  }));

  // Click Investir tab
  await page.click('.nav-item[data-view="investimentos"]');
  await page.waitForSelector('#inv-subtab-content', { timeout: 15000 });
  await new Promise(r => setTimeout(r, 1200));

  const budgetTab = await page.evaluate(() => ({
    title: document.querySelector('#view-investimentos h2')?.textContent?.trim(),
    textPreview: document.getElementById('inv-subtab-content')?.innerText?.slice(0, 350)
  }));

  // Click Mercado & Oportunidades
  await page.click('.inv-subtab-btn[data-subtab="market"]');
  await new Promise(r => setTimeout(r, 500));
  const marketTab = await page.evaluate(() => ({
    cardsCount: document.querySelectorAll('#inv-subtab-content .glass-card').length,
    textPreview: document.getElementById('inv-subtab-content')?.innerText?.slice(0, 400)
  }));

  // Click Comparador & Simulador + preset R$ 500
  await page.click('.inv-subtab-btn[data-subtab="compare"]');
  await new Promise(r => setTimeout(r, 400));
  await page.click('.inv-preset-val[data-val="500"]');
  await new Promise(r => setTimeout(r, 400));
  const compareTab = await page.evaluate(() => ({
    bestLine: document.querySelector('#inv-subtab-content .glass-card:nth-child(2)')?.innerText?.replace(/\s+/g, ' ').trim(),
    textPreview: document.getElementById('inv-subtab-content')?.innerText?.slice(0, 450)
  }));

  // Click Assistente IA + quick question
  await page.click('.inv-subtab-btn[data-subtab="assistant"]');
  await new Promise(r => setTimeout(r, 300));
  await page.click('.inv-quick-q');
  await new Promise(r => setTimeout(r, 600));
  const assistantTab = await page.evaluate(() => ({
    messagesCount: document.querySelectorAll('#inv-chat-messages > div').length,
    lastMsg: document.querySelector('#inv-chat-messages > div:last-child')?.innerText?.slice(0, 300)
  }));

  console.log(JSON.stringify({
    pageErrors,
    dashCheck,
    budgetTab,
    marketTab,
    compareTab,
    assistantTab
  }, null, 2));
} finally {
  if (browser) await browser.close();
  try { preview.kill(); } catch {}
  process.exit(0);
}
