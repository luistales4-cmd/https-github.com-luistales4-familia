// Using native fetch

async function testApi() {
    const url = 'https://familia-chi-lac.vercel.app/api/db';
    console.log('Sending request to Vercel API:', url);
    
    const res = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            action: 'getFamily',
            data: { familyId: 'luistales4@gmail.com' }
        })
    });
    
    console.log('Response status:', res.status);
    const data = await res.json();
    console.log('Response data:', JSON.stringify(data, null, 2));
}

testApi().catch(console.error);
