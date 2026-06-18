import puppeteer from 'puppeteer';

async function runBrowserTest() {
    console.log('Launching browser...');
    const browser = await puppeteer.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    
    const page = await browser.newPage();
    
    // Listen to browser console events
    page.on('console', msg => {
        console.log('[BROWSER CONSOLE]', msg.text());
    });

    const url = 'https://familia-chi-lac.vercel.app/?contrato=luistales4@gmail.com';
    console.log('Navigating to:', url);
    await page.goto(url, { waitUntil: 'networkidle2' });

    console.log('Page loaded. Waiting for contract screen to become active...');
    
    // Wait until the contract screen is visible (not hidden)
    await page.waitForSelector('#screen-contract:not(.hidden)', { timeout: 10000 });
    console.log('Contract screen is now visible!');

    // Wait a brief moment to ensure all DOM modifications and event handlers are attached
    await new Promise(r => setTimeout(r, 1000));

    // Check if form has onsubmit handler attached
    const hasOnSubmit = await page.evaluate(() => {
        const form = document.getElementById('contract-sign-form');
        return form && typeof form.onsubmit === 'function';
    });
    console.log('Form has onsubmit handler:', hasOnSubmit);

    console.log('Filling out form...');
    await page.type('#contract-fullname', 'Luis Tales');
    await page.type('#contract-cpf', '111.111.111-11');
    
    // Check checkbox using page.evaluate to be safe
    await page.evaluate(() => {
        const chk = document.getElementById('contract-agree');
        if (chk) chk.checked = true;
    });
    
    console.log('Submitting form...');
    await page.evaluate(() => {
        const form = document.getElementById('contract-sign-form');
        if (form) {
            // Trigger the submit event directly to invoke onsubmit handler
            form.requestSubmit();
            console.log('Form submitted via requestSubmit() successfully.');
        }
    });
    
    console.log('Waiting 10 seconds for completion...');
    await new Promise(r => setTimeout(r, 10000));
    
    const isSuccessVisible = await page.evaluate(() => {
        const el = document.getElementById('contract-view-success');
        return el ? !el.classList.contains('hidden') : false;
    });
    console.log('contract-view-success visible:', isSuccessVisible);

    const errText = await page.evaluate(() => {
        const el = document.getElementById('contract-error');
        return el ? el.textContent : '';
    });
    console.log('Error text in UI:', errText);

    await browser.close();
    console.log('Browser closed.');
}

runBrowserTest().catch(console.error);
