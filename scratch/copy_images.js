import fs from 'fs';

try {
    fs.copyFileSync("C:\\Users\\LBC Sistemas\\.gemini\\antigravity\\brain\\8a56cf78-84fa-4071-b531-420215e74ebf\\cover_banner_1781264490728.png", "d:\\familia\\scratch\\cover_banner.png");
    fs.copyFileSync("C:\\Users\\LBC Sistemas\\.gemini\\antigravity\\brain\\8a56cf78-84fa-4071-b531-420215e74ebf\\dashboard_mockup_1781264503477.png", "d:\\familia\\scratch\\dashboard_mockup.png");
    fs.copyFileSync("C:\\Users\\LBC Sistemas\\.gemini\\antigravity\\brain\\8a56cf78-84fa-4071-b531-420215e74ebf\\card_mockup_1781264522478.png", "d:\\familia\\scratch\\card_mockup.png");
    fs.copyFileSync("C:\\Users\\LBC Sistemas\\.gemini\\antigravity\\brain\\8a56cf78-84fa-4071-b531-420215e74ebf\\ai_mockup_1781264537381.png", "d:\\familia\\scratch\\ai_mockup.png");
    console.log("Imagens copiadas com sucesso!");
} catch (e) {
    console.error("Erro ao copiar imagens:", e);
}
