async function main() {
    console.log("Fetching deployed JS bundle using native fetch...");
    try {
        const res = await fetch("https://familia-chi-lac.vercel.app/assets/index-CaRlXzBI.js");
        if (!res.ok) {
            console.error(`Failed to fetch: ${res.status} ${res.statusText}`);
            return;
        }
        const text = await res.text();
        console.log(`Successfully fetched JS bundle. Size: ${text.length} bytes.`);
        
        // Search for occurrences of 'pagas'
        let idx = -1;
        const searchStr = 'pagas';
        let count = 0;
        while ((idx = text.toLowerCase().indexOf(searchStr, idx + 1)) !== -1) {
            count++;
            console.log(`\nMatch ${count} at index ${idx}:`);
            console.log(text.substring(Math.max(0, idx - 100), Math.min(text.length, idx + 150)));
        }
        if (count === 0) {
            console.log("No occurrences of 'pagas' found in the deployed JS bundle.");
        }
    } catch (err) {
        console.error("Error fetching or searching:", err);
    }
}
main();
