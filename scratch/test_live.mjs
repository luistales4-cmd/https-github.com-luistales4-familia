async function testLive() {
    const res = await fetch('https://familia-chi-lac.netlify.app/index.html?t=' + Date.now(), {
        cache: 'no-store'
    });
    const html = await res.text();
    console.log('Live HTML length:', html.length);
    console.log('Includes btn-reassign-account:', html.includes('btn-reassign-account'));
    console.log('Includes transfer-external-recipient:', html.includes('transfer-external-recipient'));

    const match = html.match(/src="\/assets\/(index-[^"]+\.js)"/);
    if (match) {
        console.log('Live script path:', match[1]);
        const jsRes = await fetch('https://familia-chi-lac.netlify.app/assets/' + match[1]);
        console.log('Live JS status:', jsRes.status);
        const jsText = await jsRes.text();
        console.log('JS length:', jsText.length);
        console.log('Includes btn-reassign-account logic in JS:', jsText.includes('btn-reassign-account'));
    }

    const swRes = await fetch('https://familia-chi-lac.netlify.app/sw.js?t=' + Date.now());
    const swText = await swRes.text();
    console.log('SW length:', swText.length);
}
testLive().catch(console.error);
