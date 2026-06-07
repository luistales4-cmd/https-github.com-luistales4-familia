const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || supabaseUrl === 'YOUR_SUPABASE_URL_HERE') {
    console.error('Erro: Configure o VITE_SUPABASE_URL no arquivo .env antes de rodar a migração.');
    process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseAnonKey);

const backupData = [
    {"id":"t1775773516810","date":"2026-04-09T22:25:16.810Z","family_email":"luistales4@gmail.com","type":"expense","amount":50,"description":"Mercado","category":"Alimentação","deleted":true},
    {"id":"t1775773907622123","date":"2026-04-09T22:31:47.622Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"income","amount":5000,"description":"Salário ","category":"Outros","deleted":true},
    {"id":"t1775773938959144","date":"2026-04-09T22:32:18.959Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"expense","amount":500,"description":"mercado","category":"Alimentação","deleted":true},
    {"id":"t1775774203467387","date":"2026-04-09T22:36:43.467Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"income","amount":5000,"description":"Salário Luis","category":"Outros","deleted":true},
    {"id":"t1775774205404984","date":"2026-04-09T22:36:45.404Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"income","amount":5000,"description":"Salário Luis","category":"Outros","deleted":true},
    {"id":"t177577421810777","date":"2026-04-09T22:36:58.107Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"expense","amount":150,"description":"Mercado ","category":"Alimentação","deleted":true},
    {"id":"t1775774257943799","date":"2026-04-09T22:37:37.943Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"income","amount":5000,"description":"Salario Luis","category":"Outros","deleted":true},
    {"id":"t1775774294089547","date":"2026-04-09T22:38:14.089Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"expense","amount":500,"description":"Mercado ","category":"Alimentação","deleted":true},
    {"id":"t1775774325072999","date":"2026-04-09T22:38:45.072Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"expense","amount":300,"description":"Curso Luis","category":"Outros","deleted":true},
    {"id":"t1775774344779367","date":"2026-04-09T22:39:04.779Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"expense","amount":1500,"description":"Gasolina ","category":"Transporte","deleted":true},
    {"id":"t1775775258684814","date":"2026-04-09T22:54:18.684Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"income","amount":5000,"description":"Salario ","category":"Outros","deleted":true},
    {"id":"t1775775274065577","date":"2026-04-09T22:54:34.065Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"expense","amount":500,"description":"Lazer","category":"Lazer","deleted":true},
    {"id":"t177577528899533","date":"2026-04-09T22:54:48.995Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"expense","amount":200,"description":"Gasolina ","category":"Transporte","deleted":true},
    {"id":"t1775775958317778","date":"2026-04-09T23:05:58.317Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"expense","amount":1,"description":"Teste 1","category":"Moradia","deleted":true},
    {"id":"t1775775969761140","date":"2026-04-09T23:06:09.761Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"expense","amount":2,"description":"Teste 2","category":"Moradia","deleted":true},
    {"id":"t1775775987554707","date":"2026-04-09T23:06:27.554Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"expense","amount":4,"description":"Teste 4","category":"Moradia","deleted":true},
    {"id":"t1775775998641705","date":"2026-04-09T23:06:38.641Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"expense","amount":6,"description":"Teste 6","category":"Moradia","deleted":true},
    {"id":"t177577601173524","date":"2026-04-09T23:06:51.735Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"expense","amount":7,"description":"Teste 7","category":"Moradia","deleted":true},
    {"id":"t1775776022825352","date":"2026-04-09T23:07:02.825Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"expense","amount":9,"description":"Teste 9","category":"Moradia","deleted":true},
    {"id":"t1775776429808834","date":"2026-04-09T23:13:49.808Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"expense","amount":500,"description":"Teste","category":"Moradia","deleted":true},
    {"id":"t1775776768286386","date":"2026-04-09T23:19:28.286Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"income","amount":5000,"description":"Mercado ","category":"Alimentação","deleted":true},
    {"id":"t1775777555094409","date":"2026-04-09T23:32:35.094Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"expense","amount":500,"description":"roupa","category":"Outros","deleted":true},
    {"id":"t1775777678415256","date":"2026-04-09T23:34:38.415Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"income","amount":5000,"description":"Salario ","category":"Outros","deleted":true},
    {"id":"t1775777696901495","date":"2026-04-09T23:34:56.901Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"expense","amount":500,"description":"Gasolina ","category":"Transporte","deleted":true},
    {"id":"t1775777710190430","date":"2026-04-09T23:35:10.190Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"expense","amount":50,"description":"Uber","category":"Transporte","deleted":true},
    {"id":"t177577772992483","date":"2026-04-09T23:35:29.924Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"expense","amount":5000,"description":"Cartao","category":"Outros","deleted":true},
    {"id":"t1775778425880773","date":"2026-04-09T23:47:05.880Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"income","amount":5000,"description":"Salario ","category":"Outros","deleted":true},
    {"id":"t1775778444686145","date":"2026-04-09T23:47:24.686Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"expense","amount":500,"description":"Gasolina ","category":"Transporte","deleted":true},
    {"id":"t1775778513693296","date":"2026-04-09T23:48:33.693Z","family_email":"luistales4@gmail.com","user_id":"universal","type":"expense","amount":300,"description":"Mercado","category":"Alimentação","deleted":true}
].map(t => ({
    ...t,
    deleted: false // Vou colocar como false para eles aparecerem no novo sistema
}));

async function migrate() {
    console.log('Iniciando migração de ' + backupData.length + ' registros...');
    
    const { data, error } = await supabase
        .from('transactions')
        .insert(backupData);
    
    if (error) {
        console.error('Erro na migração:', error);
    } else {
        console.log('Migração concluída com sucesso!');
    }
}

migrate();
