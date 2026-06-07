// src/lib/csvImport.js
// Funções para importar CSV de transações e salvar no Supabase.
// O CSV esperado tem colunas: date,description,amount,type,category (na ordem).
// Exemplo de linha: 2026-05-10,"Armazém do Povo [Conta: Nubank] COMPRA",R$ 16,17,expense,Cartão de Crédito

import { db } from '../db.js';

/**
 * Converte o texto de valor monetário (ex.: "R$ 16,17" ou "16,17" ou "16.17")
 * para um número positivo.
 */
function parseAmount(raw) {
    if (!raw) return 0;
    // Remove símbolo de moeda, espaços e separadores de milhar.
    const cleaned = raw.replace(/[R$\s]/g, '').replace(/\./g, '').replace(',', '.');
    const num = parseFloat(cleaned);
    return isNaN(num) ? 0 : Math.abs(num);
}

/**
 * Verifica se uma transação já existe (mesma data, descrição e amount).
 */
export async function isDuplicate(tx) {
    const { data, error } = await db.supabase
        .from('transactions')
        .select('id')
        .eq('date', tx.date)
        .eq('description', tx.description)
        .eq('amount', tx.amount)
        .single();
    if (error && error.code !== 'PGRST116') console.error('Dup check error', error);
    return !!data;
}

/**
 * Importa o arquivo CSV selecionado pelo usuário.
 * @param {File} file - objeto File do input.
 */
export async function importCsv(file) {
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter(l => l.trim() !== '');
    // Assume primeira linha como cabeçalho.
    const header = lines.shift();
    const cols = header.split(',').map(c => c.trim().toLowerCase());
    const expected = ['date', 'description', 'amount', 'type', 'category'];
    const hasHeader = expected.every(e => cols.includes(e));

    const txList = [];
    for (const line of lines) {
        const parts = line.split(',');
        if (parts.length < 5) continue; // linha incompleta
        const [dateRaw, descRaw, amountRaw, typeRaw, catRaw] = parts.map(p => p.trim());
        const amount = parseAmount(amountRaw);
        const tx = {
            date: new Date(dateRaw).toISOString(),
            description: descRaw,
            amount,
            type: typeRaw.toLowerCase(),
            category: catRaw,
            deleted: false,
        };
        if (await isDuplicate(tx)) continue;
        txList.push(tx);
    }
    if (txList.length === 0) return { imported: 0, skipped: lines.length };
    await db.addTransactionBatch(txList);
    return { imported: txList.length, skipped: lines.length - txList.length };
}

export const csvImport = { importCsv };
