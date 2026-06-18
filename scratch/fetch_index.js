async function main() {
    console.log("Fetching raw HTML...");
    try {
        const res = await fetch("https://familia-chi-lac.vercel.app/");
        if (!res.ok) {
            console.error(`Failed to fetch index: ${res.status} ${res.statusText}`);
            return;
        }
        const html = await res.text();
        console.log(`Successfully fetched HTML. Size: ${html.length} bytes.`);
        
        let idx = -1;
        const searchStr = 'pagas';
        let count = 0;
        while ((idx = html.toLowerCase().indexOf(searchStr, idx + 1)) !== -1) {
            count++;
            console.log(`\nMatch ${count} at index ${idx}:`);
            console.log(html.substring(Math.max(0, idx - 100), Math.min(html.length, idx + 150)));
        }
        if (count === 0) {
            console.log("No occurrences of 'pagas' found in raw HTML.");
        }
    } catch (err) {
        console.error("Error fetching or searching:", err);
    }
}
main();
