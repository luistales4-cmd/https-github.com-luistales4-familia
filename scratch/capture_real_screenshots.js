import { spawn } from 'child_process';
import puppeteer from 'puppeteer';
import path from 'path';

async function wait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
    console.log("Starting local Vite server...");
    const viteProcess = spawn('npx', ['vite', '--port', '5173'], {
        shell: true,
        stdio: 'pipe'
    });

    // Capture output of Vite to confirm it started
    viteProcess.stdout.on('data', (data) => {
        console.log(`Vite: ${data.toString().trim()}`);
    });

    viteProcess.stderr.on('data', (data) => {
        console.error(`Vite Error: ${data.toString().trim()}`);
    });

    // Wait 4 seconds for Vite server to start and bind
    await wait(4000);

    let browser;
    try {
        console.log("Launching Puppeteer...");
        browser = await puppeteer.launch({
            headless: true,
            args: ['--no-sandbox', '--disable-setuid-sandbox']
        });
        const page = await browser.newPage();

        // Set viewport to look like a premium mobile app (iPhone 14/15 Pro style)
        await page.setViewport({
            width: 412,
            height: 850,
            isMobile: true,
            hasTouch: true
        });

        // 1. Open local dev site
        console.log("Navigating to http://localhost:5173...");
        await page.goto('http://localhost:5173', { waitUntil: 'networkidle2' });

        // 2. Inject fam_session for dudu@uol.com.br
        console.log("Injecting session data into localStorage...");
        await page.evaluate(() => {
            const session = {
                userId: "dudu@uol.com.br",
                userName: "dudu",
                familyName: "familia pereira",
                familyId: "dudu@uol.com.br",
                email: "dudu@uol.com.br",
                role: "admin",
                status: "active",
                avatar: "DU"
            };
            localStorage.setItem('fam_session', JSON.stringify(session));
        });

        // 3. Reload page to bypass auth screen
        console.log("Reloading page with injected session...");
        await page.goto('http://localhost:5173', { waitUntil: 'networkidle2' });
        
        // Wait for connection to load and charts to settle animation
        await wait(5000);

        // --- Screenshot 1: Dashboard ---
        console.log("Capturing Dashboard...");
        await page.screenshot({ path: 'scratch/dashboard_real.png' });

        // --- Screenshot 2: Add Transaction (+) ---
        console.log("Opening Add Transaction Modal...");
        const addBtn = await page.$('#add-transaction-btn');
        if (addBtn) {
            await addBtn.click();
            await wait(1000); // Animation wait
            await page.screenshot({ path: 'scratch/add_real.png' });
            // Close modal
            const closeBtn = await page.$('#modal-transaction [data-close]');
            if (closeBtn) await closeBtn.click();
            await wait(800);
        } else {
            console.error("Add button not found!");
        }

        // --- Screenshot 3: Cartão de Crédito ---
        console.log("Navigating to Credit Card Tab...");
        const cardTab = await page.$('.bottom-nav button[data-view="cartao"]');
        if (cardTab) {
            await cardTab.click();
            await wait(2000); // load card balance
            await page.screenshot({ path: 'scratch/card_real.png' });
        } else {
            console.error("Card tab not found!");
        }

        // --- Screenshot 4: Importador ---
        console.log("Opening Importador Modal...");
        const importBtn = await page.$('#import-btn');
        if (importBtn) {
            await importBtn.click();
            await wait(1000);
            await page.screenshot({ path: 'scratch/import_real.png' });
            // Close modal
            const closeBtn = await page.$('#modal-import [data-close]');
            if (closeBtn) await closeBtn.click();
            await wait(800);
        } else {
            console.error("Import button not found!");
        }

        // --- Screenshot 5: IA Chat Modal ---
        console.log("Opening IA Chat Modal...");
        const aiBtn = await page.$('#floating-ai-chat-btn');
        if (aiBtn) {
            await aiBtn.click();
            await wait(2000); // load chatbot UI
            await page.screenshot({ path: 'scratch/ai_real.png' });
            
            // Close AI Modal
            const closeAiBtn = await page.$('#modal-ai-chat [data-close]');
            if (closeAiBtn) {
                await closeAiBtn.click();
                await wait(800);
            }
        } else {
            console.error("AI floating button not found!");
        }

        // --- Screenshot 6: Análise (Insights) ---
        console.log("Navigating to Insights (Análise) Tab...");
        const insightsTab = await page.$('.bottom-nav button[data-view="insights"]');
        if (insightsTab) {
            await insightsTab.click();
            await wait(3000); // Wait for charts animation to settle
            await page.screenshot({ path: 'scratch/insights_real.png' });
            
            // --- Screenshot 7: Relatório PDF ---
            console.log("Opening PDF Report Modal...");
            const pdfBtn = await page.$('#btn-pdf-report');
            if (pdfBtn) {
                await pdfBtn.click();
                await wait(4000); // Wait for PDF generation and rendering inside iframe
                await page.screenshot({ path: 'scratch/pdf_report_real.png' });
                
                // Close PDF report modal
                const closePdfBtn = await page.$('#pdf-btn-close');
                if (closePdfBtn) {
                    await closePdfBtn.click();
                    await wait(800);
                }
            } else {
                console.error("PDF button not found!");
            }
        } else {
            console.error("Insights tab not found!");
        }

        // --- Screenshot 8: Contas do Mês ---
        console.log("Navigating to Contas View programmatically...");
        await page.evaluate(async () => {
            document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
            document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
            document.getElementById('view-contas').classList.add('active');
            if (window.renderContasView) {
                await window.renderContasView();
            }
        });
        await wait(2000);
        await page.screenshot({ path: 'scratch/contas_real.png' });

        console.log("All screenshots captured successfully!");
    } catch (e) {
        console.error("Error during screenshot capture:", e);
    } finally {
        if (browser) {
            await browser.close();
        }
        // Kill Vite dev server
        console.log("Stopping Vite server...");
        viteProcess.kill('SIGINT');
        await wait(1000);
        process.exit(0);
    }
}

main();
