import puppeteer from 'puppeteer';
import path from 'path';

async function main() {
    try {
        console.log("Iniciando o navegador Puppeteer...");
        const browser = await puppeteer.launch({
            headless: true,
            args: ['--no-sandbox', '--disable-setuid-sandbox']
        });
        const page = await browser.newPage();
        
        // Resolve absolute path to manual.html
        const htmlPath = path.resolve('scratch/manual.html');
        const fileUrl = `file:///${htmlPath.replace(/\\/g, '/')}`;
        console.log(`Carregando o arquivo HTML: ${fileUrl}`);
        
        await page.goto(fileUrl, {
            waitUntil: 'networkidle0'
        });
        
        // CRITICAL: Wait for web fonts (Inter, Outfit, Sora) to load and render
        // This prevents chromium from printing collapsed text (e.g. "MANUALDOUSUÁRIO")
        console.log("Aguardando carregamento completo das fontes...");
        await page.evaluateHandle(() => document.fonts.ready);
        
        const pdfPath = path.resolve('Manual_do_Usuario_Controle_Financeiro.pdf');
        console.log(`Gerando o PDF em: ${pdfPath}`);
        
        await page.pdf({
            path: pdfPath,
            format: 'A4',
            printBackground: true,
            preferCSSPageSize: true
        });
        
        await browser.close();
        console.log("PDF gerado com sucesso!");
    } catch (e) {
        console.error("Erro ao gerar o PDF:", e);
    }
}

main();
