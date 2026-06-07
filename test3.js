const lines = [
    '08-04-2026,Transferência recebida EBAZAR.COM.BR LTDA,153036490471,"279,80","279,80"',
    '09-04-2026,Rendimentos,1742137060615,"0,12","279,92"',
    '14-04-2026,Pagamento Casa fonseca,154720258596,"-20,00","250,26"',
    '15-04-2026,Pix enviado Davi Augusto Benigno da Silva,154157852825,"-2,00","248,36"',
    '29-04-2026,Pix recebido JOSE M NASCIMENTO JR,157005999456,"120,00","120,00"'
];

function isCardPayment(desc) {
    const d = (desc || '').toLowerCase();
    return /cart[aã]o|fatura|cr[eé]dito|pagto|pagamento\s*(recebido|efetuado|cartao|de\s*cart)|pgto/i.test(d);
}

for (const line of lines) {
    const match = line.match(/(.+?),(.+?),(\d+),"([^"]+)","([^"]+)"/);
    if (!match) continue;
    const descStr = match[2];
    const amtStr = match[4];
    
    const isNeg = /[\-\u2013\u2014\u2212]/.test(amtStr) || /\(/.test(amtStr);
    const cardPayment = isCardPayment(descStr);
    let txType = cardPayment ? 'income' : (isNeg ? 'expense' : 'income');

    const dLow = descStr.toLowerCase();
    if (dLow.includes('enviado') || dLow.startsWith('pagamento') || dLow.includes('saque') || dLow.includes('compra')) {
        txType = 'expense';
    } else if (dLow.includes('recebido') || dLow.includes('rendimento') || dLow.includes('cashback')) {
        txType = 'income';
    }
    
    const amtSign = txType === 'expense' ? '- ' : '+ ';
    console.log(descStr, ' | ', amtStr, ' | ', amtSign);
}
