async function checkLiveJs() {
    const url = 'https://familia-chi-lac.vercel.app/assets/index-CTFtZ5Y9.js';
    console.log('Fetching live JS from:', url);
    try {
        const res = await fetch(url);
        const js = await res.text();
        console.log('JS length:', js.length);
        console.log('Contains addDebugLog:', js.includes('addDebugLog'));
        console.log('Contains withTimeout:', js.includes('withTimeout'));
        console.log('Contains saveFamily:', js.includes('saveFamily'));
    } catch (e) {
        console.error('Error:', e);
    }
}

checkLiveJs();
