async function main() {
  const url = 'https://api.z-api.io/instances/3F3EBC2059A151ACCFD7DE142E885538/token/3C3EAC86506D0A50FC3075A1/send-text';
  
  console.log('Sending test message to Z-API with Client-Token header...');
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Client-Token': '3F3EBC2059A151ACCFD7DE142E885538'
      },
      body: JSON.stringify({
        phone: '5531982672024',
        message: 'Teste de conexão com o sistema de finanças Familia! 🚀'
      })
    });

    console.log('Status:', res.status);
    console.log('Response:', await res.text());
  } catch (err) {
    console.error('Fetch error:', err);
  }
}

main();
