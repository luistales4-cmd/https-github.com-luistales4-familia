import puppeteer from 'puppeteer';

async function main() {
  const email = 'luistales4@gmail.com';
  const pass = 'Luis1731$';

  console.log('Launching browser...');
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });
  const page = await browser.newPage();

  try {
    console.log('Navigating to login page...');
    await page.goto('https://app.z-api.io/', { waitUntil: 'networkidle2' });

    await page.waitForSelector('input[type="email"]');
    await page.type('input[type="email"]', email);
    await page.type('input[type="password"]', pass);
    
    console.log('Submitting login...');
    await page.click('button[type="submit"]');
    await page.waitForNavigation({ waitUntil: 'networkidle2' });

    console.log('Logged in successfully!');

    // 1. Navigate to Security page
    console.log('Navigating to Security page...');
    await page.goto('https://app.z-api.io/app/security', { waitUntil: 'networkidle2' });
    await new Promise(r => setTimeout(r, 4000));

    const securityText = await page.evaluate(() => document.body.innerText);
    console.log('=== SECURITY PAGE TEXT ===');
    console.log(securityText);

    // Let's capture any token or text inside elements
    const securityDetails = await page.evaluate(() => {
      const inputs = Array.from(document.querySelectorAll('input')).map(i => ({
        id: i.id,
        name: i.name,
        type: i.type,
        value: i.value
      }));
      return { inputs };
    });
    console.log('Security Inputs:', JSON.stringify(securityDetails.inputs, null, 2));

    // 2. Navigate to Settings/Webhooks tab of the instance
    console.log('Navigating to instance settings/webhooks page...');
    await page.goto('https://app.z-api.io/app/instances/visualization/3F3EBC2059A151ACCFD7DE142E885538', { waitUntil: 'networkidle2' });
    await new Promise(r => setTimeout(r, 4000));

    // Let's find and click the "Webhooks e configurações gerais" tab/button
    const clicked = await page.evaluate(() => {
      const tabs = Array.from(document.querySelectorAll('span, button, a, div'));
      const target = tabs.find(el => el.innerText && el.innerText.includes('Webhooks e configurações gerais'));
      if (target) {
        target.click();
        return true;
      }
      return false;
    });
    console.log('Clicked settings tab:', clicked);
    await new Promise(r => setTimeout(r, 4000));

    const settingsText = await page.evaluate(() => document.body.innerText);
    console.log('=== SETTINGS/WEBHOOKS PAGE TEXT ===');
    console.log(settingsText.substring(0, 3000));

  } catch (err) {
    console.error('Error:', err);
    await page.screenshot({ path: 'scratch/error_screenshot.png' });
  } finally {
    await browser.close();
  }
}

main();
