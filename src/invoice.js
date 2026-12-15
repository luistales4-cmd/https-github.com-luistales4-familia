// ============================================================
// invoice.js — Regras de fechamento de fatura por cartão
// ------------------------------------------------------------
// • Compra feita ATÉ o dia de fechamento entra na fatura que fecha
//   naquele mês e vence no dia de vencimento.
// • Compra feita DEPOIS do fechamento cai na fatura do mês seguinte.
// • Se o vencimento for antes do fechamento, a fatura vence no mês seguinte.
// • O mês escolhido na aba Cartão passa a ser o mês da FATURA (vencimento).
// ============================================================

const pad2 = (n) => String(n).padStart(2, '0');
export const monthKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;

export const MESES_CURTOS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
export const MESES_LONGOS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

export const mesNome = (key) => {
    if (!key) return '—';
    const [y, m] = String(key).split('-');
    return `${MESES_LONGOS[parseInt(m, 10) - 1]}/${y}`;
};

const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
const safeDay = (y, m, day) => Math.min(Math.max(1, parseInt(day, 10) || 1), daysInMonth(y, m));

export function parseDate(iso) {
    if (!iso) return null;
    const d = new Date(iso);
    if (!isNaN(d.getTime())) return d;
    const d2 = new Date(String(iso).slice(0, 10) + 'T12:00:00');
    return isNaN(d2.getTime()) ? null : d2;
}

export function cardClosing(card) {
    return Math.min(31, Math.max(1, parseInt(card && card.closingDay, 10) || 5));
}
export function cardDue(card) {
    return Math.min(31, Math.max(1, parseInt(card && card.dueDay, 10) || 12));
}

/**
 * Em qual fatura a compra cai.
 * @returns {{key:string, closeDate:Date, dueDate:Date, purchase:Date}|null}
 */
export function invoiceCycle(dateISO, card) {
    const d = parseDate(dateISO);
    if (!d) return null;
    const closing = cardClosing(card);
    const due = cardDue(card);
    const y = d.getFullYear();
    const m = d.getMonth();

    // CICLO ABERTO: a compra pertence ao ciclo em que foi lançada.
    // Só vira "próximo ciclo" se cair DEPOIS do fechamento E o fechamento
    // ainda não tiver acontecido na data de referência.
    // Compras feitas após o fechamento já ocorrido ficam no ciclo atual (o que está aberto).
    const closeThisMonth = new Date(y, m, safeDay(y, m, closing), 12, 0, 0);
    let cm = m, cy = y;

    // Se a compra é depois do fechamento deste mês, ela já é do ciclo seguinte...
    // mas o ciclo seguinte SÓ começa no dia seguinte ao fechamento. Como o ciclo
    // seguinte é justamente o que está aberto, mantemos a compra nele.
    if (d.getDate() > closeThisMonth.getDate()) {
        cm = m + 1;
        if (cm > 11) { cm = 0; cy = y + 1; }
    }

    // A fatura mostrada é a do CICLO ATUAL (o que ainda não fechou).
    // Vencimento: mesmo mês do fechamento, ou o seguinte se dueDay < closingDay.
    let dm = cm, dy = cy;
    if (due < closing) {
        dm = cm + 1;
        if (dm > 11) { dm = 0; dy = cy + 1; }
    }

    const closeDate = new Date(cy, cm, safeDay(cy, cm, closing), 12, 0, 0);
    const dueDate = new Date(dy, dm, safeDay(dy, dm, due), 12, 0, 0);

    return { key: monthKey(dueDate), closeDate, dueDate, purchase: d };
}

/**
 * Ciclo "de exibição": a qual fatura o lançamento pertence na TELA.
 * Regra do usuário (como cartão de crédito real):
 *  • compra até o fechamento  -> fatura que fecha neste mês
 *  • compra após o fechamento -> fatura que está ABERTA agora (o ciclo corrente)
 * Ambas aparecem no mês do lançamento; a data de vencimento é informativa.
 */
export function displayCycle(dateISO, card, ref = new Date()) {
    const d = parseDate(dateISO);
    if (!d) return null;
    const closing = cardClosing(card);
    const due = cardDue(card);
    const y = d.getFullYear();
    const m = d.getMonth();
    const afterClose = d.getDate() > new Date(y, m, safeDay(y, m, closing), 12, 0, 0).getDate();

    // ---- Regra de cartão de crédito real ----
    // Uma compra entra na fatura que FECHA no mês dela, se ela for feita até o
    // dia do fechamento. Se for feita depois do fechamento, entra na fatura que
    // fecha no mês seguinte. O vencimento pode cair no mês seguinte (ex.: BB
    // fecha dia 25 e vence dia 5).
    let cm = m, cy = y;
    if (afterClose) {
        cm = m + 1;
        if (cm > 11) { cm = 0; cy = y + 1; }
    }

    // vencimento: mês do fechamento, ou o seguinte se dueDay < closingDay
    let dm = cm, dy = cy;
    if (due < closing) {
        dm = cm + 1;
        if (dm > 11) { dm = 0; dy = cy + 1; }
    }

    const closeDate = new Date(cy, cm, safeDay(cy, cm, closing), 12, 0, 0);
    const dueDate = new Date(dy, dm, safeDay(dy, dm, due), 12, 0, 0);

    return {
        key: monthKey(new Date(cy, cm, 1)),
        closeDate,
        dueDate,
        purchase: d,
        afterClose,
        dueKey: monthKey(dueDate)
    };
}

/**
 * Melhor dia de compra para um cartão, olhando a data de referência (hoje).
 */
export function bestPurchaseDay(card, ref = new Date()) {
    const today = new Date(ref);
    today.setHours(12, 0, 0, 0);
    const closing = cardClosing(card);

    const y = today.getFullYear();
    const m = today.getMonth();
    const closeThis = new Date(y, m, safeDay(y, m, closing), 12, 0, 0);

    // próximo fechamento a partir de hoje.
    // Se o fechamento deste mês ainda vai acontecer, é ele. Se já passou,
    // o ciclo aberto já é o do mês que vem — a "melhor janela" é a que está aberta agora.
    // Fechamento anterior e próximo fechamento em relação a HOJE
    let prevClose, nextClose;
    if (today.getDate() <= closeThis.getDate()) {
        nextClose = closeThis;
        let pm = m - 1, py = y;
        if (pm < 0) { pm = 11; py = y - 1; }
        prevClose = new Date(py, pm, safeDay(py, pm, closing), 12, 0, 0);
    } else {
        prevClose = closeThis;
        let nm = m + 1, ny = y;
        if (nm > 11) { nm = 0; ny = y + 1; }
        nextClose = new Date(ny, nm, safeDay(ny, nm, closing), 12, 0, 0);
    }

    const todayCycle = displayCycle(today.toISOString(), card, today);

    // A MELHOR JANELA é o ciclo aberto: do dia seguinte ao ÚLTIMO fechamento
    // até o PRÓXIMO fechamento (o último dia que ainda entra nesta fatura).
    const bestStart = new Date(prevClose);
    bestStart.setDate(bestStart.getDate() + 1);
    const bestEnd = new Date(nextClose);

    // A janela é ABERTA (ou não) em relação a HOJE — não ao fechamento deste mês
    const isBestWindow = today >= bestStart && today <= bestEnd;
    const daysToClose = Math.round((closeThis - today) / 86400000);
    const windowDays = Math.max(0, Math.round((bestEnd - bestStart) / 86400000) + 1);

    return {
        card,
        today,
        closesOn: closeThis,
        daysToClose,
        bestStart,
        bestEnd,
        windowDays,
        bestInvoiceKey: todayCycle ? todayCycle.key : null,
        bestInvoiceDue: todayCycle ? todayCycle.dueDate : null,
        todayInvoiceKey: todayCycle ? todayCycle.key : null,
        todayInvoiceDue: todayCycle ? todayCycle.dueDate : null,
        isBestWindow
    };
}

/**
 * Agrupa lançamentos de cartão por fatura.
 * @param txs lançamentos já filtrados (só cartão)
 * @param getCard função (tx) => card|null
 */
export function buildInvoices(txs, getCard) {
    const groups = {};
    (txs || []).forEach(t => {
        const card = getCard(t);
        const isPayment = t.category === 'Pagamento de Fatura' || t.type === 'income';
        // Pagamento NÃO segue o fechamento do cartão: ele quita a fatura do mês em que foi pago.
        const cyc = isPayment
            ? (() => { const d = parseDate(t.date); return d ? { key: monthKey(d) } : null; })()
            : displayCycle(t.date, card, t._ref || new Date());
        if (!cyc) return;
        const g = groups[cyc.key] || (groups[cyc.key] = { key: cyc.key, byCard: {}, total: 0, payments: 0, count: 0, paymentsByCard: {} });
        if (!g.paymentsByCard) g.paymentsByCard = {};
        if (isPayment) {
            g.payments += t.amount;   // total do mês (compatibilidade com o código antigo)
            // E TAMBÉM por cartão: o pagamento sabe de qual cartão é pela tag [Conta: X]
            const m = (t.description || '').match(/\[conta:\s*([^\]]+)\]/i);
            const nomePag = m ? m[1].trim() : '';
            // Só atribui ao cartão quando a tag existe. Pagamento sem tag fica no total
            // do mês e NÃO é creditado a nenhum cartão (antes virava crédito de todos).
            if (nomePag) g.paymentsByCard[nomePag] = (g.paymentsByCard[nomePag] || 0) + t.amount;
            return;
        }
        if (t.type !== 'expense') return;
        const name = card ? card.name : 'Sem cartão';
        const bucket = g.byCard[name] || (g.byCard[name] = { name, card, total: 0, count: 0, items: [] });
        bucket.total += t.amount;
        bucket.count++;
        bucket.items.push(t);
        g.total += t.amount;
        g.count++;
    });
    return groups;
}

/**
 * Abate os pagamentos nas faturas em aberto, da mais antiga para a mais nova.
 * Retorna { porFatura: {key: aberto}, emAberto: {key: valor}, quitadas: [keys], restantePago: number }
 */
export function settleInvoices(groups, cardNames) {
    const names = (cardNames || []).map(n => String(n).toLowerCase().trim());
    const keys = Object.keys(groups || {}).sort();
    const porFatura = {};
    let credito = 0;
    keys.forEach(k => {
        const g = groups[k];
        let compras = 0;
        Object.keys(g.byCard || {}).forEach(n => {
            if (!names.length || names.includes(String(n).toLowerCase().trim())) compras += g.byCard[n].total;
        });
        // pagamento abate primeiro as faturas anteriores ainda em aberto
        const usar = Math.min(credito, compras);
        const disponivel = compras - usar;
        const pago = g.payments || 0;
        const aberto = Math.max(0, disponivel - pago);
        credito = Math.max(0, credito - usar) + Math.max(0, pago - disponivel);
        porFatura[k] = { compras, pago, abatidoAnterior: usar, aberto, credito };
    });
    return porFatura;
}

/**
 * Igual ao settleInvoices, mas abate o pagamento de CADA cartão separadamente.
 * Evita que o pagamento de um cartão vire crédito para os outros.
 * Retorna { porFatura: {key: {aberto, compras, pago}}, porCartao: {nome: {key: {aberto,...}}} }
 */
export function settleInvoicesPorCartao(groups, cardNames) {
    const names = (cardNames || []).map(n => String(n).trim());
    const keys = Object.keys(groups || {}).sort();
    const porFatura = {};
    const porCartao = {};
    names.forEach(n => { porCartao[n] = {}; });

    // credito pendente por cartão (pagou a mais no mês anterior)
    const credito = {};
    names.forEach(n => { credito[n] = 0; });

    keys.forEach(k => {
        const g = groups[k] || {};
        const pagCartao = g.paymentsByCard || {};
        porFatura[k] = { compras: 0, pago: 0, aberto: 0, byCard: {} };

        names.forEach(nome => {
            const bucket = g.byCard && g.byCard[nome];
            const compras = (bucket && bucket.total) || 0;
            const pago = pagCartao[nome] || 0;

            // abate primeiro o crédito que veio de meses anteriores
            const usarCredito = Math.min(credito[nome], compras);
            const disponivel = compras - usarCredito;
            const aberto = Math.max(0, disponivel - pago);

            credito[nome] = Math.max(0, credito[nome] - usarCredito) + Math.max(0, pago - disponivel);

            porCartao[nome][k] = { compras, pago, aberto, credito: credito[nome] };
            porFatura[k].compras += compras;
            porFatura[k].pago += pago;
            porFatura[k].aberto += aberto;
            porFatura[k].byCard[nome] = porCartao[nome][k];
        });
    });

    return { porFatura, porCartao };
}

/** Chave da fatura de um mês/ano escolhido na tela */
export const keyFromMonthYear = (month, year) => `${year}-${pad2(Number(month) + 1)}`;
