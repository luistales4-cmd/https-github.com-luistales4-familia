import puppeteer from 'puppeteer';

async function runOfflineTest() {
    console.log('Launching browser...');
    const browser = await puppeteer.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    
    try {
        const page = await browser.newPage();
        
        // Listen to browser console events
        page.on('console', msg => {
            console.log('[BROWSER CONSOLE]', msg.text());
        });

        // 1. Open local dev site
        const url = 'http://localhost:5173';
        console.log('Navigating to:', url);
        await page.goto(url, { waitUntil: 'domcontentloaded' }); // Use domcontentloaded to avoid getting stuck on pending assets

        // 2. Set mock session in localStorage to bypass login
        console.log('Setting up mock logged-in session...');
        await page.evaluate(() => {
            localStorage.setItem('fam_session', JSON.stringify({
                email: 'luistales4@gmail.com',
                role: 'superadmin',
                familyId: 'luistales4@gmail.com',
                status: 'active',
                expiresAt: null,
                token: 'dummy-token-12345'
            }));
            
            localStorage.setItem('fam_master', JSON.stringify({
                name: 'Família Tales',
                status: 'active',
                expiresAt: null,
                contractSigned: true
            }));
            
            // Save an empty initial transaction list to start clean
            localStorage.setItem('fam_transactions', JSON.stringify([]));
        });

        // 3. Reload page to apply session
        console.log('Reloading page to apply session...');
        await page.reload({ waitUntil: 'domcontentloaded' });

        // Wait a few seconds for app scripts to execute
        console.log('Waiting 3 seconds for app script execution...');
        await new Promise(r => setTimeout(r, 3000));

        // 4. Verify main screen is active
        const activeScreen = await page.evaluate(() => {
            const main = document.getElementById('screen-main');
            return main && !main.classList.contains('hidden');
        });
        console.log('Main app screen visible:', activeScreen);

        // Check if window.db exists
        const dbType = await page.evaluate(() => typeof window.db);
        console.log('Type of window.db:', dbType);

        if (dbType === 'undefined') {
            const keys = await page.evaluate(() => Object.keys(window).filter(k => k.includes('db') || k.length < 5));
            console.log('Window keys of interest:', keys);
            throw new Error('window.db is undefined! Ensure it is exported and assigned properly in app.js.');
        }

        // 5. Verify initial transactions
        const initialTxs = await page.evaluate(async () => {
            return await window.db.getTransactions(true);
        });
        console.log(`Initial transactions loaded (length = ${initialTxs.length})`);

        // 6. Go offline
        console.log('--- GOING OFFLINE ---');
        await page.setOfflineMode(true);
        
        // Check if navigator.onLine is false in page
        const isOnlineBefore = await page.evaluate(() => navigator.onLine);
        console.log('Is browser online:', isOnlineBefore);

        // 7. Add offline transaction
        console.log('Adding offline transaction...');
        const addedTx = await page.evaluate(async () => {
            return await window.db.addTransaction({
                description: 'Offline Pizza Night',
                amount: 75.50,
                type: 'expense',
                category: 'Alimentação',
                date: new Date().toISOString()
            });
        });
        console.log('Added offline transaction object:', JSON.stringify(addedTx));

        // 8. Verify it was added to the pending queue
        const pendingActions = await page.evaluate(() => {
            const queue = localStorage.getItem('fam_pending_actions');
            return queue ? JSON.parse(queue) : [];
        });
        console.log('Pending actions queue:', JSON.stringify(pendingActions, null, 2));

        // 9. Verify getTransactions() returns the queued item locally
        const currentTxs = await page.evaluate(async () => {
            return await window.db.getTransactions();
        });
        console.log('Current local transactions list (including offline adds):');
        console.log(JSON.stringify(currentTxs, null, 2));

        // 10. Go online
        console.log('--- GOING ONLINE ---');
        await page.setOfflineMode(false);
        
        const isOnlineAfter = await page.evaluate(() => navigator.onLine);
        console.log('Is browser online:', isOnlineAfter);

        // 11. Sync queue
        console.log('Syncing pending actions...');
        await page.evaluate(async () => {
            await window.db.syncPendingActions();
        });

        // 12. Verify queue is now empty
        const pendingActionsAfter = await page.evaluate(() => {
            const queue = localStorage.getItem('fam_pending_actions');
            return queue ? JSON.parse(queue) : [];
        });
        console.log('Pending actions queue after sync:', JSON.stringify(pendingActionsAfter));

    } catch (err) {
        console.error('Test execution failed:', err);
    } finally {
        await browser.close();
        console.log('Browser closed.');
    }
}

runOfflineTest().catch(console.error);
