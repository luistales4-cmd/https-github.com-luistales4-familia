// api/ai-tip.js — Endpoint para gerar dica financeira personalizada via Gemini
// Usa GEMINI_API_KEY no servidor (seguro) — não expõe a chave no frontend

// Gera dica personalizada baseada em regras quando não há chave da API
function generateFallbackTip({ totalExp, totalInc, balance, topCat, prevExp, monthlyGoal }) {
  const exp = Number(totalExp || 0);
  const inc = Number(totalInc || 0);
  const bal = Number(balance || 0);
  const prev = Number(prevExp || 0);
  const goal = Number(monthlyGoal || 0);

  const fmt = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  // Sem dados suficientes
  if (exp === 0 && inc === 0) {
    return '📊 Ainda não há lançamentos neste mês. Comece registrando suas receitas e despesas para receber dicas personalizadas!';
  }

  // Saldo negativo — alerta urgente
  if (bal < 0) {
    return `🚨 Atenção: o saldo do mês está negativo em ${fmt(Math.abs(bal))}. Revise seus gastos urgentemente e evite novas despesas até equilibrar as contas.`;
  }

  // Meta de gastos estourada
  if (goal > 0 && exp > goal) {
    const excesso = exp - goal;
    return `⚠️ Você ultrapassou sua meta mensal em ${fmt(excesso)}. Corte gastos na categoria "${topCat || 'principal'}" para volcar ao planejamento.`;
  }

  // Gastos muito maiores que o mês anterior
  if (prev > 0 && exp > prev * 1.2) {
    const aumento = ((exp - prev) / prev * 100).toFixed(0);
    return `📈 Seus gastos aumentaram ${aumento}% em relação ao mês passado. O maior gasto foi em "${topCat || 'diversas categorias'}". Vale a pena revisar!`;
  }

  // Boa economia em relação ao mês anterior
  if (prev > 0 && exp < prev * 0.85) {
    const economia = prev - exp;
    return `🎉 Parabéns! Você economizou ${fmt(economia)} comparado ao mês passado. Continue assim e coloque o excedente na sua reserva de emergência!`;
  }

  // Saldo positivo com receita
  if (bal > 0 && inc > 0) {
    const pct = ((bal / inc) * 100).toFixed(0);
    if (Number(pct) >= 20) {
      return `✅ Ótimo! Você está guardando ${pct}% da sua renda este mês. Considere direcionar parte para investimentos ou reserva de emergência.`;
    }
    return `💡 Seu saldo é ${fmt(bal)} — experimente reduzir gastos em "${topCat || 'sua maior categoria'}" para aumentar o que sobra no final do mês.`;
  }

  return `💰 Continue registrando seus gastos diariamente para ter uma visão completa das suas finanças e receber dicas mais precisas!`;
}

export default async function handler(req, res) {
  // CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch (e) {
      console.error('Failed to parse body string in ai-tip.js:', e);
    }
  } else if (Buffer.isBuffer(body)) {
    try {
      body = JSON.parse(body.toString());
    } catch (e) {
      console.error('Failed to parse body buffer in ai-tip.js:', e);
    }
  }

  const { totalExp, totalInc, balance, catSummary, topCat, prevExp, monthlyGoal } = body || {};

  const geminiApiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
  if (!geminiApiKey) {
    // Sem chave: retorna dica personalizada baseada em regras (não em IA)
    const tip = generateFallbackTip({ totalExp, totalInc, balance, topCat, prevExp, monthlyGoal });
    return res.status(200).json({ tip, source: 'fallback' });
  }

  const prompt = `Você é um conselheiro financeiro pessoal amigável e direto. Analise os dados financeiros abaixo e dê UMA dica prática, personalizada e motivadora em português brasileiro (máximo 3 frases). Foque no ponto mais importante: onde mais gastou, como economizar ou parabenize se foi bem.

Dados do mês atual:
- Total de despesas: R$${Number(totalExp || 0).toFixed(2)}
- Total de receitas: R$${Number(totalInc || 0).toFixed(2)}
- Saldo: R$${Number(balance || 0).toFixed(2)}
- Meta mensal de gastos: ${monthlyGoal ? 'R$' + Number(monthlyGoal).toFixed(2) : 'não definida'}
- Gastos por categoria (principais): ${catSummary || 'sem dados'}
- Maior categoria de gasto: ${topCat || 'nenhuma'}
- Gastos do mês anterior: R$${Number(prevExp || 0).toFixed(2)}

Responda APENAS com a dica em texto simples (sem markdown, sem asteriscos, sem listas). Use emojis com moderação.`;

  try {
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${geminiApiKey}`;
    const geminiRes = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.75, maxOutputTokens: 250 }
      })
    });

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      console.error('Gemini API Error:', errText);
      return res.status(200).json({ tip: null, error: 'Erro ao chamar Gemini API.' });
    }

    const data = await geminiRes.json();
    const tip = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;

    return res.status(200).json({ tip });
  } catch (err) {
    console.error('Erro ao gerar dica IA:', err);
    return res.status(200).json({ tip: null, error: err.message });
  }
}
