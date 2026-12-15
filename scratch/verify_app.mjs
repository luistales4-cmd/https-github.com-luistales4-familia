import puppeteer from 'puppeteer';
import { spawn } from 'child_process';

const preview = spawn('npx', ['vite', 'preview', '--port', '4179', '--strictPort'], {
  cwd: 'd:\\familia',
  shell: true,
  stdio: 'pipe'
});

await new Promise((resolve, reject) => {
  const timeout = setTimeout(() => reject(new Error('vite preview timeout')), 15000);
  preview.stdout.on('data', d => {
    if (d.toString().includes('4179')) {
      clearTimeout(timeout);
      resolve();
    }
  });
  preview.stderr.on('data', d => {
    if (d.toString().includes('4179')) {
      clearTimeout(timeout);
      resolve();
    }
  });
});

let browser;
try {
  browser = await puppeteer.launch({ headless: true });
  const page = await browser.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await page.goto('http://localhost:4179/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    localStorage.setItem('fam_session', JSON.stringify({
      email: 'luistales4@gmail.com',
      familyId: 'luistales4@gmail.com',
      familyName: 'Luis e Amanda',
      role: 'admin',
      status: 'active'
    }));
  });

  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.dash-bank-pill', { timeout: 15000 });
  await new Promise(r => setTimeout(r, 1200)); // wait animateValue

  const readState = () => page.evaluate(() => ({
    selectedBank: document.getElementById('dash-bank-select')?.value,
    cashLabel: document.querySelector('#card-clickable-accounts .label')?.textContent?.trim(),
    cashBalance: document.getElementById('total-balance')?.textContent?.trim(),
    savingsLabel: document.getElementById('savings-card-label')?.textContent?.trim(),
    savingsBalance: document.getElementById('savings-total-balance')?.textContent?.trim(),
    savingsSub: document.getElementById('savings-banks-preview')?.textContent?.trim(),
    pills: [...document.querySelectorAll('.dash-bank-pill')].map(p => ({
      name: p.getAttribute('data-bank-name'),
      text: p.innerText.replace(/\s+/g, ' ').trim()
    }))
  }));

  const stateAll = await readState();

  // Click Itaú amanda
  await page.click('.dash-bank-pill[data-bank-name="Itaú amanda"]');
  await new Promise(r => setTimeout(r, 1100));
  const stateAmanda = await readState();

  // Click itau luis
  await page.click('.dash-bank-pill[data-bank-name="itau luis"]');
  await new Promise(r => setTimeout(r, 1100));
  const stateLuis = await readState();

  // Click itau luis again to return to all
  await page.click('.dash-bank-pill[data-bank-name="itau luis"]');
  await new Promise(r => setTimeout(r, 1100));
  const stateBackToAll = await readState();

  // Open add transaction modal & inspect options
  await page.click('#add-transaction-btn');
  await new Promise(r => setTimeout(r, 500));
  const modalOpts = await page.evaluate(() => ({
    accountOptions: [...document.querySelectorAll('#t-account-name option')].map(o => o.value),
    transferSourceOptions: [...document.querySelectorAll('#transfer-source-account option')].map(o => o.value),
    transferTargetOptions: [...document.querySelectorAll('#transfer-target-account option')].map(o => o.value),
    savingsGoalOptions: [...document.querySelectorAll('#t-savings-goal option')].map(o => o.value)
  }));

  console.log(JSON.stringify({
    pageErrors,
    consoleErrors,
    stateAll,
    stateAmanda,
    stateLuis,
    stateBackToAll,
    modalOpts
  }, null, 2));
} finally {
  if (browser) await browser.close();
  preview.kill();
}
