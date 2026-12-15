const SITE_ID = 'd1f47f4f-6f8a-45dd-9b14-1adb4d5f8f07';
const TOKEN = 'nfc_RqhvwnoCRrw7h8b2oPqFpDxgdKtXT1Wi42a1';
const DEPLOY_ID = '6a4d3f13f113637b96b486c8'; // Our draft deploy ID

async function promoteDeploy() {
    try {
        console.log(`Promoting deploy ${DEPLOY_ID} to production...`);
        const response = await fetch(`https://api.netlify.com/api/v1/sites/${SITE_ID}/deploys/${DEPLOY_ID}/restore`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${TOKEN}`,
                'Content-Length': '0'
            }
        });
        
        console.log('Status:', response.status);
        const data = await response.json();
        if (!response.ok) {
            console.error('Error details:', data);
            return;
        }
        
        console.log('Successfully promoted/published deploy!');
        console.log('New Published Deploy ID:', data.id);
        console.log('State:', data.state);
    } catch (e) {
        console.error('Failed to promote deploy:', e);
    }
}
promoteDeploy();
