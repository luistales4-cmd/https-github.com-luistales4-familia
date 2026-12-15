// api/chat.js — Assistente Financeiro IA In-App
// Suporta Gemini (quando configurado) ou NLP por regras como fallback

const CATEGORIES = [
  'Alimentação','Mercado','Transporte','Saúde','Educação','Lazer',
  'Vestuário','Moradia','Contas e Serviços','Investimento/Poupança',
  'Resgate de Investimento','Salário','Freelance','Vale Alimentação',
  'Cartão de Crédito','Pagamento de Fatura','Outros'
];

function fmt(v) {
  return Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function detectCategory(description) {
  const d = (description || '').toLowerCase();
  if (/(mercado|supermercado|hortifruti|feira|açougue|padaria)/.test(d)) return 'Mercado';
  if (/(restaurante|lanche|pizza|almoço|janta|comida|ifood|delivery|sushi|hamburger)/.test(d)) return 'Alimentação';
  if (/(uber|99|ônibus|gasolina|combustível|estacionamento|táxi|metro|combustivel)/.test(d)) return 'Transporte';
  if (/(farmácia|remédio|consulta|médico|hospital|plano|saúde|dentista|exame)/.test(d)) return 'Saúde';
  if (/(faculdade|curso|escola|livro|material|mensalidade|educação)/.test(d)) return 'Educação';
  if (/(cinema|netflix|spotify|streaming|show|viagem|hotel|lazer|entretenimento)/.test(d)) return 'Lazer';
  if (/(roupa|sapato|vestuário|calçado|camisa|camiseta|tênis|loja de roupa)/.test(d)) return 'Vestuário';
  if (/(aluguel|condomínio|iptu|energia|água|internet|luz|telefone|moradia|casa)/.test(d)) return 'Moradia';
  if (/(salário|pagamento mensal|adiantamento|holerite)/.test(d)) return 'Salário';
  if (/(freelance|serviço|trabalho extra|renda extra)/.test(d)) return 'Freelance';
  if (/(vale|ticket|refeição alimentação)/.test(d)) return 'Vale Alimentação';
  if (/(cartão|nubank|itaú|bradesco|santander|fatura)/.test(d)) return 'Cartão de Crédito';
  if (/(poupança|investimento|aplicação|tesouro|cdb|fundo)/.test(d)) return 'Investimento/Poupança';
  return 'Outros';
}

function normalizeStr(str) {
  if (!str) return '';
  return str.toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function extractPersonName(msg) {
  const m = msg.match(/cart[aã]o\s+d[ao]s?\s+([a-záàâãéèêíïóôõöúçñ]+)/i);
  if (m) return normalizeStr(m[1]);
  return null;
}

function findBestCard(normMsg, cards) {
  if (!cards || cards.length === 0) return null;
  const exact = cards.find(c => normMsg.includes(normalizeStr(c.name)));
  if (exact) return exact.name;
  const personName = extractPersonName(normMsg);
  if (personName) {
    const byPerson = cards.find(c => normalizeStr(c.name).includes(personName));
    if (byPerson) return byPerson.name;
  }
  for (const c of cards) {
    const words = normalizeStr(c.name).split(/\s+/);
    if (words.some(w => w.length > 3 && normMsg.includes(w))) return c.name;
  }
  return cards[0].name;
}

function findBestAccount(normMsg, accounts) {
  if (!accounts || accounts.length === 0) return null;
  const exact = accounts.find(a => normMsg.includes(normalizeStr(a)));
  if (exact) return exact;
  for (const a of accounts) {
    const words = normalizeStr(a).split(/\s+/);
    if (words.some(w => w.length > 3 && normMsg.includes(w))) return a;
  }
  return null;
}

function parseFallbackMessage(message, context) {
  const msg = message.toLowerCase().trim();
  const today = new Date().toISOString().split('T')[0];

  if (/(senha|password|token|chave|login|segurança|credentials|credenciais)/.test(msg)) {
    return {
      reply: `🔒 Por motivos de segurança, eu não posso fornecer, alterar ou discutir informações de senhas, credenciais, tokens ou chaves de segurança do sistema.`
    };
  }

  const amountMatch = msg.match(/(?:r\$\s*)?(\d+(?:[.,]\d{1,2})?)\s*(?:reais?|real)?/i);
  const amount = amountMatch ? parseFloat(amountMatch[1].replace(',', '.')) : null;

  const isExpense = /(gastei|paguei|comprei|despesa|saiu|gasto|compra|lançar|lancar|lança|lanca|pagar|registrar|adicionar|add)/.test(msg);
  const isIncome  = /(recebi|ganhei|entrou|salário|receita|renda|ganho|depositou|caiu|receber|depósito|deposito)/.test(msg);

  const isCard    = /(cartão|cartao|crédito|credito|card|nubank|itau|itaú|bradesco|santander)/.test(msg);
  const isVale    = /(vale|va|alimentação|alimentacao|refeição|refeicao|ticket)/.test(msg);
  const isAccount = /(conta|banco|transferência|pix|inter|bradesco|santander|itau|itaú|nubank)/.test(msg);
  const payment   = isCard ? 'cartao' : (isVale ? 'vale' : (isAccount ? 'conta' : 'dinheiro'));

  const normMsg = normalizeStr(msg);
  const cardName    = isCard    ? findBestCard(normMsg, context?.cards)        : null;
  const accountName = isAccount ? findBestAccount(normMsg, context?.accounts)  : null;

  if ((isExpense || isIncome) && amount && amount > 0) {
    let description = message;
    description = description.replace(/(?:r\$\s*)?\d+(?:[.,]\d{1,2})?\s*(?:reais?|real)?/gi, '').trim();
    description = description.replace(/^(gastei|paguei|comprei|recebi|ganhei|entrou|lançar|lancar|lança|lanca|pagar|registrar|adicionar|add|receber)\s*(no|na|em|com|de|pelo|pela|um|uma|a|o)?\s*/i, '').trim();
    description = description.replace(/\s*(no\s+)?(cartão|cartao|crédito|credito|card|nubank|itau|itaú|bradesco|santander|vale|va|ticket)\b/gi, '').trim();
    if (cardName) {
      description = description.replace(new RegExp(cardName.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&'), 'gi'), '');
      const normCard = normalizeStr(cardName);
      if (normCard.length > 2) description = description.replace(new RegExp(normCard.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&'), 'gi'), '');
    }
    if (accountName) {
      description = description.replace(new RegExp(accountName.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&'), 'gi'), '');
      const normAcc = normalizeStr(accountName);
      if (normAcc.length > 2) description = description.replace(new RegExp(normAcc.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&'), 'gi'), '');
    }
    description = description.replace(/\b(de|do|da)\s+[a-záàâãéèêíïóôõöúçñ]+\b/gi, '').trim();
    description = description.replace(/\s+/g, ' ').trim();
    if (!description || description.length < 2) description = isIncome ? 'Receita' : 'Despesa';
    description = description.charAt(0).toUpperCase() + description.slice(1);

    const category = detectCategory(description);
    const type = isIncome ? 'income' : 'expense';

    let detailLabel = '';
    if (payment === 'cartao' && cardName) detailLabel = ` no cartão **${cardName}**`;
    else if (payment === 'conta' && accountName) detailLabel = ` na conta **${accountName}**`;

    return {
      reply: isIncome
        ? `💰 Registrar receita de **${fmt(amount)}** — "${description}"${detailLabel}. Confirma?`
        : `💸 Lançar despesa de **${fmt(amount)}** em "${description}" (${category})${detailLabel}. Confirma?`,
      action: {
        type: 'add_transaction',
        data: { description, amount, type, category, payment, cardName, accountName, date: today }
      }
    };
  }

  if (/(saldo|quanto tenho|quanto sobrou|tenho disponível|disponível|dinheiro)/.test(msg) && !isExpense && !isIncome) {
    const acc  = context?.accumulated ?? 0;
    const vale = context?.valeBalance ?? 0;
    const card = context?.cardBalance ?? 0;
    let reply = `💰 **Saldo dinheiro:** ${fmt(acc)}\n🟡 **Vale alimentação:** ${fmt(vale)}`;
    if (card > 0) reply += `\n💳 **Fatura cartão em aberto:** ${fmt(card)}`;
    return { reply };
  }

  if (/(saldo|fatura|quanto.*cart|cart.*quanto|devo|divida|dívida)/.test(msg) && !isExpense && !isIncome) {
    const breakdown = context?.cardBreakdown || [];
    if (breakdown.length > 0) {
      const lines = breakdown.map(c => `• ${c.name}: **${fmt(c.owes)}**`).join('\n');
      return { reply: `💳 **Faturas em aberto por cartão:**\n${lines}` };
    }
    const card = context?.cardBalance ?? 0;
    return { reply: `💳 **Total fatura em aberto:** ${fmt(card)}` };
  }

  if (/(resumo|relatório|relatorio|gastos do mês|como estou|como está|situação|quanto gastei)/.test(msg)) {
    const exp    = context?.totalExp ?? 0;
    const inc    = context?.totalInc ?? 0;
    const bal    = inc - exp;
    const period = context?.currentMonth || 'este mês';
    const count  = context?.txCount ?? 0;
    const topCats = (context?.topCategories || []).slice(0, 5);
    const catsText = topCats.map(([c, v]) => `• ${c}: **${fmt(v)}**`).join('\n') || '• Sem dados ainda';
    return {
      reply: `📊 **Resumo de ${period}** (${count} lançamentos):\n\n• Receitas: **${fmt(inc)}**\n• Despesas: **${fmt(exp)}**\n• Saldo: **${fmt(bal)}**\n\n🏆 **Maiores gastos:**\n${catsText}`
    };
  }

  if (/(dica|conselho|como economizar|sugestão|sugestao|ajuda a economizar|poupar)/.test(msg)) {
    const exp = context?.totalExp ?? 0;
    const inc = context?.totalInc ?? 0;
    const bal = inc - exp;
    const topCat = context?.topCategories?.[0]?.[0] ?? 'suas despesas';
    if (bal < 0) return { reply: `🚨 Seu saldo está negativo! Reduza gastos em **${topCat}**, sua maior categoria.` };
    const pct = inc > 0 ? ((bal / inc) * 100).toFixed(0) : 0;
    if (Number(pct) >= 20) return { reply: `✅ Excelente! Você está guardando ${pct}% da renda este mês.` };
    return { reply: `💡 Você está gastando muito em **${topCat}**. Uma boa prática é limitar essa categoria a 30% da renda mensal.` };
  }

  if (/^(oi|olá|ola|bom dia|boa tarde|boa noite|hello|hi|hey)\b/.test(msg)) {
    return {
      reply: `Olá! 👋 Sou seu assistente financeiro. Posso:\n\n💸 **Registrar lançamentos** — "Gastei 50 no mercado"\n📊 **Mostrar relatórios** — "Resumo do mês"\n💰 **Mostrar saldo** — "Qual meu saldo?"\n💳 **Ver fatura** — "Quanto devo no cartão do Luis?"\n💡 **Dar dicas** — "Como posso economizar?"`
    };
  }

  return {
    reply: `Não entendi. Experimente:\n• "Gastei R$ 80 no mercado"\n• "Recebi salário de R$ 3000"\n• "Qual meu saldo?"\n• "Resumo do mês"\n• "Quanto devo no cartão do Luis?"`
  };
}

export default async function handler(req, res) {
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
      console.error('Failed to parse body string in chat.js:', e);
    }
  } else if (Buffer.isBuffer(body)) {
    try {
      body = JSON.parse(body.toString());
    } catch (e) {
      console.error('Failed to parse body buffer in chat.js:', e);
    }
  }

  const { message, history = [], context = {} } = body || {};
  if (!message) return res.status(400).json({ error: 'Mensagem obrigatória.' });

  const geminiApiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
  if (!geminiApiKey) return res.status(200).json(parseFallbackMessage(message, context));

  const today = new Date().toISOString().split('T')[0];
  const cardsSummary    = (context.cards || []).map(c => c.name).join(', ') || 'nenhum cadastrado';
  const accountsSummary = (context.accounts || []).join(', ') || 'nenhuma cadastrada';
  const period          = context.currentMonth || 'mês atual';

  const cardBreakdownLines = (context.cardBreakdown || [])
    .filter(c => c.owes > 0)
    .map(c => `  - ${c.name}: R$ ${c.owes.toFixed(2)} em aberto`)
    .join('\n');

  const contextSummary = [
    `=== DADOS FINANCEIROS REAIS DO USUÁRIO (PERÍODO: ${period}) ===`,
    `RECEITAS DO MÊS: R$ ${(context.totalInc || 0).toFixed(2)}`,
    `DESPESAS DO MÊS: R$ ${(context.totalExp || 0).toFixed(2)}`,
    `SALDO DO MÊS: R$ ${(context.balance || 0).toFixed(2)}`,
    `SALDO ACUMULADO (histórico completo): R$ ${(context.accumulated || 0).toFixed(2)}`,
    `SALDO VALE ALIMENTAÇÃO: R$ ${(context.valeBalance || 0).toFixed(2)}`,
    `FATURA TOTAL CARTÃO EM ABERTO: R$ ${(context.cardBalance || 0).toFixed(2)}`,
    cardBreakdownLines ? `FATURA POR CARTÃO:\n${cardBreakdownLines}` : 'FATURA POR CARTÃO: nenhuma em aberto',
    `META MENSAL DE GASTOS: ${context.monthlyGoal ? 'R$ ' + context.monthlyGoal.toFixed(2) : 'não definida'}`,
    `CARTÕES DE CRÉDITO CADASTRADOS: ${cardsSummary}`,
    `CONTAS BANCÁRIAS CADASTRADAS: ${accountsSummary}`,
    `MAIORES GASTOS DO MÊS: ${(context.topCategories || []).slice(0, 5).map(([c,v]) => `${c}=R$${v.toFixed(2)}`).join(', ') || 'sem dados'}`,
    `TOTAL DE LANÇAMENTOS NO MÊS: ${context.txCount || 0}`,
    `DATA DE HOJE: ${today}`
  ].filter(Boolean).join('\n');

  const systemPrompt = `Você é um assistente financeiro pessoal integrado ao app "AL Soluções Web". Responda SEMPRE em português brasileiro, de forma amigável, direta e concisa (máximo 6 linhas).

⚠️ ATENÇÃO MÁXIMA — REGRA DE OURO:
Os dados financeiros abaixo são os ÚNICOS valores corretos e atualizados do usuário.
VOCÊ DEVE USAR APENAS ESSES VALORES. NUNCA use dados do seu treinamento, nunca invente valores, nunca retorne zero se há dados no contexto.
Se o contexto mostrar R$ 4.500,00 de receita, responda exatamente isso. Se mostrar R$ 3.173,00 de despesas, use esse número.

CONTEXTO FINANCEIRO REAL E ATUALIZADO DO USUÁRIO:
${contextSummary}

CATEGORIAS DISPONÍVEIS: ${CATEGORIES.join(', ')}

REGRAS CRÍTICAS:
1. NUNCA fale sobre senhas, tokens, chaves de API, dados de login ou segurança.
2. Ao responder sobre SALDO, RESUMO ou RELATÓRIO: use EXATAMENTE os valores do CONTEXTO acima. Repita os números literalmente. NUNCA altere, arredonde ou substitua por zero.
3. Para REGISTRAR um lançamento, inclua este bloco JSON exato ao FINAL da resposta:
   <!--ACTION:{"type":"add_transaction","data":{"description":"DESC","amount":NUMERO,"type":"expense","category":"CAT","payment":"dinheiro","date":"${today}","cardName":"NomeDoCartaoOpcional","accountName":"NomeDaContaOpcional"}}-->
   - type: "expense" para despesa, "income" para receita
   - payment: "dinheiro" | "vale" | "cartao" | "conta"
   - amount deve ser número puro (sem R$, sem vírgula)
   - cardName: se payment for "cartao", use o nome EXATO de um Cartão cadastrado.
   - accountName: se payment for "conta", use o nome EXATO de uma Conta cadastrada.
4. Ao perguntar sobre fatura de cartão específico, use os dados de "FATURA POR CARTÃO" do contexto.
5. Use **negrito** com asteriscos duplos para destacar valores monetários.
6. Se não tiver certeza do valor ou descrição, pergunte antes de registrar.`;

  const contents = [];
  for (const m of history.slice(-8)) {
    contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] });
  }
  contents.push({ role: 'user', parts: [{ text: message }] });

  try {
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${geminiApiKey}`;
    const geminiRes = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { temperature: 0.5, maxOutputTokens: 600 }
      })
    });

    if (!geminiRes.ok) {
      console.error('Gemini error:', await geminiRes.text());
      return res.status(200).json(parseFallbackMessage(message, context));
    }

    const data = await geminiRes.json();
    let text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
    const actionMatch = text.match(/<!--ACTION:([\s\S]*?)-->/);
    let action = null;
    if (actionMatch) {
      try {
        action = JSON.parse(actionMatch[1].trim());
        text = text.replace(/<!--ACTION:[\s\S]*?-->/, '').trim();
      } catch (e) { console.error('Action parse error:', e); }
    }
    return res.status(200).json({ reply: text || '✅ Pronto!', action });
  } catch (err) {
    console.error('Chat handler error:', err);
    return res.status(200).json(parseFallbackMessage(message, context));
  }
}
