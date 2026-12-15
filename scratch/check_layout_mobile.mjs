import puppeteer from 'puppeteer';

const b = await puppeteer.launch({ headless: true });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, isMobile: true });

await p.goto('https://dist-omega-rust-79.vercel.app', { waitUntil: 'networkidle2', timeout: 30000 });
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

const layoutMobile = await p.evaluate(() => {
  const nav = document.querySelector('.bottom-nav');
  const fabAi = document.getElementById('floating-ai-chat-btn');
  const items = [...document.querySelectorAll('.bottom-nav .nav-item')].map(el => {
    const r = el.getBoundingClientRect();
    return { view: el.dataset.view || 'fab', text: el.innerText.trim(), x: r.x, y: r.y, w: r.width, h: r.height };
  });
  const aiRect = fabAi ? fabAi.getBoundingClientRect() : null;
  const navStyle = nav ? getComputedStyle(nav) : null;
  return {
    navDisplay: navStyle?.display,
    navHeight: nav?.getBoundingClientRect().height,
    items,
    aiBtn: aiRect ? { x: aiRect.x, y: aiRect.y, w: aiRect.width, h: aiRect.height } : null,
    screenMainActive: document.getElementById('screen-main')?.classList.contains('active'),
    screenAuthActive: document.getElementById('screen-auth')?.classList.contains('active')
  };
});

await p.screenshot({ path: 'C:/Users/LBC Sistemas/.gemini/antigravity/brain/e95b90cf-1117-4461-ac4c-230b777e2895/scratch/vercel_mobile_dash.png' });

await p.click('.nav-item[data-view="investimentos"]');
await new Promise(r => setTimeout(r, 2000));
await p.screenshot({ path: 'C:/Users/LBC Sistemas/.gemini/antigravity/brain/e95b90cf-1117-4461-ac4c-230b777e2895/scratch/vercel_mobile_invest.png' });

console.log(JSON.stringify(layoutMobile, null, 2));
await b.close();
process.exit(0);
