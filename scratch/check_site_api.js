const SITE_ID = 'd1f47f4f-6f8a-45dd-9b14-1adb4d5f8f07';
const TOKEN = 'nfc_RqhvwnoCRrw7h8b2oPqFpDxgdKtXT1Wi42a1';

async function checkSite() {
    try {
        console.log('Fetching site details from Netlify API using native fetch...');
        const response = await fetch(`https://api.netlify.com/api/v1/sites/${SITE_ID}`, {
            headers: {
                'Authorization': `Bearer ${TOKEN}`
            }
        });
        
        console.log('Status:', response.status);
        const data = await response.json();
        if (!response.ok) {
            console.error('Error details:', data);
            return;
        }
        
        console.log('Site Name:', data.name);
        console.log('Premium/Plan:', data.plan);
        console.log('Published Deploy ID:', data.published_deploy ? data.published_deploy.id : 'none');
        console.log('Build Settings:', data.build_settings);
        console.log('Deploys Status (processing/locked etc):');
        console.log('  - Deploys processing settings:', data.processing_settings);
        console.log('  - Build settings command:', data.build_settings?.cmd);
        console.log('  - Deploy hook:', data.deploy_hook);
    } catch (e) {
        console.error('Failed to fetch site:', e);
    }
}
checkSite();
