// Deploy to Netlify using API directly
import { execSync } from 'child_process';
import dotenv from 'dotenv';
dotenv.config();

const SITE_ID = 'd1f47f4f-6f8a-45dd-9b14-1adb4d5f8f07';
const TOKEN = 'nfc_UuzGUh42FGsA2M41DJFytr3jdKxugqME9de0';

try {
    const result = execSync(
        `netlify deploy --prod --dir=dist --site=${SITE_ID} --auth=${TOKEN}`,
        { 
            cwd: 'd:\\familia',
            env: { ...process.env, NETLIFY_AUTH_TOKEN: TOKEN },
            encoding: 'utf8',
            shell: 'cmd.exe'
        }
    );
    console.log(result);
} catch (e) {
    console.error('Deploy failed:', e.stdout, e.stderr);
}
