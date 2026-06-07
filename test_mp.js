const text = `INITIAL_BALANCE,CREDITS,DEBITS,FINAL_BALANCE,
0,00,"807,88","-807,88","0,00",
,,,,
RELEASE_DATE,TRANSACTION_TYPE,REFERENCE_ID,TRANSACTION_NET_AMOUNT,PARTIAL_BALANCE
08-04-2026,Transferência recebida EBAZAR.COM.BR LTDA,153036490471,"279,80","279,80"
09-04-2026,Rendimentos,1742137060615,"0,12","279,92"
14-04-2026,Pagamento Casa fonseca,154720258596,"-20,00","250,26"`;

function isCardPayment(desc) { return false; }
function guessCategory(desc) { return "Outros"; }

function parseAmount(str) {
    if (typeof str === 'number') return Math.abs(str);
    if (!str) return 0;
    
    let clean = String(str).trim().replace(/\s/g, '');
    clean = clean.replace(/[R$€£¥]/g, '');
    
    const lastComma = clean.lastIndexOf(',');
    const lastDot = clean.lastIndexOf('.');
    
    if (lastComma > lastDot) {
        clean = clean.replace(/\./g, '').replace(',', '.');
    } else if (lastDot > lastComma) {
        clean = clean.replace(/,/g, '');
    } else {
        clean = clean.replace(',', '.');
    }
    
    const val = parseFloat(clean);
    return isNaN(val) ? 0 : Math.abs(val);
}

function parseDate(str) {
    return new Date(); // Mock
}

function splitCSVLine(line, sep) {
    const result = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
            inQuotes = !inQuotes;
        } else if (ch === sep && !inQuotes) {
            result.push(current);
            current = '';
        } else {
            current += ch;
        }
    }
    result.push(current);
    return result;
}

function parseCSV(text, colDate=0, colDesc=1, colAmount=2, separator=';', skipRows=1) {
    let sep = separator === 'tab' ? '\t' : separator;
    const lines = text.split(/\r\n|\r|\n/).filter(l => l.trim() !== '');
    
    const isMercadoPago = lines.some(l => l.includes('RELEASE_DATE') && l.includes('TRANSACTION_TYPE') && l.includes('TRANSACTION_NET_AMOUNT'));
    if (isMercadoPago) {
        const headerIdx = lines.findIndex(l => l.includes('RELEASE_DATE') && l.includes('TRANSACTION_TYPE'));
        const headerLine = headerIdx !== -1 ? lines[headerIdx] : '';
        sep = headerLine.includes(';') ? ';' : ',';
        colDate = 0;
        colDesc = 1; 
        colAmount = 3;
        skipRows = headerIdx !== -1 ? headerIdx + 1 : 0;
    }

    const dataLines = lines.slice(skipRows);
    const transactions = [];

    for (const line of dataLines) {
        const cols = splitCSVLine(line, sep);
        if (cols.length <= Math.max(colDate, colDesc, colAmount)) continue;

        const dateStr  = (cols[colDate]  || '').replace(/"/g,'').trim();
        const descStr  = (cols[colDesc]  || '').replace(/"/g,'').trim();
        const amtStr   = (cols[colAmount]|| '').replace(/"/g,'').trim();

        if (!descStr && !amtStr) continue;

        const dateClean = dateStr.toLowerCase();
        const descClean = descStr.toLowerCase();
        const amtClean = amtStr.toLowerCase();
        if (dateClean === 'data' || descClean === 'descrição' || descClean === 'descricao' || descClean === 'estabelecimento' || amtClean === 'valor' || amtClean === 'valor (r$)') {
            continue;
        }

        const amount = parseAmount(amtStr);
        if (amount === 0 && !descStr) continue;

        const rawStr = amtStr.replace(/[^\d,.\-]/g, '');
        const isNeg  = rawStr.startsWith('-') || /\(/.test(amtStr);

        const cardPayment = isCardPayment(descStr);
        const txType = cardPayment ? 'income' : (isNeg ? 'expense' : 'income');

        transactions.push({
            date:        parseDate(dateStr) || new Date(),
            description: descStr,
            amount,
            rawAmount:   isNeg ? -amount : amount,
            type:        txType,
            category:    cardPayment ? 'Cartão de Crédito' : guessCategory(descStr),
            _isCardPayment: cardPayment,
        });
    }
    return transactions;
}

const result = parseCSV(text, 0, 1, 2, ';', 1);
console.log(result);
