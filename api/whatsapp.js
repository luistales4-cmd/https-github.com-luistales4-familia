import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('Supabase URL or Key not configured in environment variables.');
}

const supabase = createClient(supabaseUrl, supabaseKey);

const CATEGORIES = {
  expense: ['Moradia', 'Alimentação', 'Transporte', 'Saúde', 'Lazer', 'Água', 'Luz', 'Telefone', 'Cartão de Crédito', 'Pagamento de Fatura', 'Investimento/Poupança', 'Outros'],
  income: ['Salário', 'Vale Alimentação', 'Resgate de Investimento', 'Outros']
};

// ---- Detecção robusta de transação de cartão (igual à lógica do app.js) ----
function isCardPaymentWA(desc) {
  const d = (desc || '').toLowerCase();
  if (/juros|iof|multa|compra/i.test(d)) return false;
  return /pagamento\s*(recebido|efetuado|de\s*fatura|da\s*fatura|fatura|cart[aã]o|do\s*cart[aã]o)|pagto\s*(fatura|cart[aã]o)|pgto\s*(fatura|cart[aã]o)/i.test(d);
}

function isCardTransactionWA(t, cardNames = []) {
  if (!t) return false;
  const desc = t.description || '';
  const lowerDesc = desc.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const categoryLower = (t.category || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  if (
    categoryLower.includes('cartao de credito') ||
    isCardPaymentWA(desc) ||
    lowerDesc.includes('[cartao]') ||
    !!t.cardId ||
    !!t.invoiceId
  ) return true;

  const match = lowerDesc.match(/\[conta:\s*([^\]]+)\]/);
  if (match) {
    const accName = match[1].trim();
    const normalizedCardNames = cardNames.map(n =>
      n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
    );
    if (normalizedCardNames.includes(accName)) return true;
    if (accName.includes('cartao') || accName.includes('credit') || accName.includes('nubank') || accName.includes('digio') || accName.includes('neon')) return true;
  }
  return false;
}

// Helper: resolve the correct phone number format via Z-API
async function resolveZapiPhone(phone, gatewayUrl, clientToken) {
  try {
    // Extract base URL: https://api.z-api.io/instances/ID/token/TOKEN
    const baseUrl = gatewayUrl.replace(/\/send-text$/, '').replace(/\/send-message$/, '');
    const checkUrl = `${baseUrl}/phone-exists/${phone}`;
    const r = await fetch(checkUrl, {
      method: 'GET',
      headers: { 'Client-Token': clientToken, 'Content-Type': 'application/json' }
    });
    if (r.ok) {
      const data = await r.json();
      if (data.exists && data.phone) {
        return String(data.phone).replace(/\D/g, '');
      }
    }
  } catch (e) {
    console.warn('resolveZapiPhone failed:', e.message);
  }
  return phone; // fallback to original
}

export default async function handler(req, res) {
  // CORS Configuration
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // Support GET request for easy ping or verification
  if (req.method === 'GET') {
    return res.status(200).json({ status: 'active', message: 'Familia WhatsApp AI Webhook is running.' });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const body = req.body || {};

  // Action to send registration welcome message
  if (body.action === 'send_welcome') {
    const targetPhone = String(body.phone).replace(/\D/g, '');
    if (!targetPhone) {
      return res.status(400).json({ error: 'Phone number is required.' });
    }

    console.log(`WhatsApp AI: Sending welcome message to +${targetPhone}`);

    try {
      const { data: phoneMapping, error: phoneErr } = await supabase
        .from('master_config')
        .select('value')
        .eq('key', `whatsapp_${targetPhone}`)
        .single();

      if (phoneErr || !phoneMapping || !phoneMapping.value) {
        return res.status(404).json({ error: 'Phone number not registered.' });
      }

      const { email, familyId } = phoneMapping.value;

      const [userResult, familyResult] = await Promise.all([
        supabase.from('master_config').select('value').eq('key', `user_${email}`).single(),
        supabase.from('master_config').select('value').eq('key', `family_${familyId}`).single()
      ]);

      if (userResult.error || !userResult.data || !userResult.data.value) {
        return res.status(404).json({ error: 'User profile not found.' });
      }

      const userProfile = userResult.data.value;
      const familyConfig = familyResult.data?.value || {};

      const gatewayType = userProfile.whatsappGatewayType || process.env.GLOBAL_WHATSAPP_GATEWAY_TYPE || 'generic';
      const gatewayUrl = userProfile.whatsappGatewayUrl || process.env.GLOBAL_WHATSAPP_GATEWAY_URL || '';
      const gatewayToken = userProfile.whatsappGatewayToken || process.env.GLOBAL_WHATSAPP_GATEWAY_TOKEN || '';

      if (!gatewayUrl) {
        console.warn(`WhatsApp AI: No gateway URL configured for user ${email} or globally.`);
        return res.status(400).json({ error: 'No WhatsApp gateway configured.' });
      }

      const welcomeMsg = `🤖 *IA Financeira Ativada!*\n\nOlá, *${userProfile.name}*!\nO assistente inteligente de finanças da família *${familyConfig.name || 'Família'}* foi ativado para você.\n\nVocê já pode enviar mensagens por aqui para gerenciar as finanças da sua casa!\n\n*💡 Dicas do que falar:*\n• _"Gastei 45 reais no mercado hoje"_\n• _"Recebi salário de 5000 ontem"_\n• _"Resumo dos gastos do mês"_`;

      let fetchUrl = gatewayUrl;
      let headers = { 'Content-Type': 'application/json' };
      let bodyPayload = {};

      if (gatewayType === 'zapi') {
        headers['Client-Token'] = gatewayToken;
        const resolvedPhone = await resolveZapiPhone(targetPhone, fetchUrl, gatewayToken);
        bodyPayload = { phone: resolvedPhone, message: welcomeMsg };
      } else if (gatewayType === 'evolution') {
        headers['apikey'] = gatewayToken;
        bodyPayload = {
          number: targetPhone,
          options: { delay: 1000, presence: 'composing' },
          textMessage: { text: welcomeMsg }
        };
      } else if (gatewayType === 'meta') {
        headers['Authorization'] = `Bearer ${gatewayToken}`;
        bodyPayload = {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: targetPhone,
          type: "text",
          text: {
            preview_url: false,
            body: welcomeMsg
          }
        };
      } else {
        if (gatewayToken) {
          headers['Authorization'] = `Bearer ${gatewayToken}`;
        }
        bodyPayload = { sender: targetPhone, message: welcomeMsg };
      }

      const replyRes = await fetch(fetchUrl, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify(bodyPayload)
      });

      if (!replyRes.ok) {
        const errText = await replyRes.text();
        console.error(`WhatsApp AI Gateway Error during welcome: ${replyRes.status} ${errText}`);
        return res.status(500).json({ error: `Gateway error: ${replyRes.status} ${errText}` });
      }

      return res.status(200).json({ success: true, message: 'Welcome message sent.' });
    } catch (err) {
      console.error('Error sending welcome message:', err);
      return res.status(500).json({ error: err.message || JSON.stringify(err) });
    }
  }

  try {
    // 1. Normalizar o payload recebido do WhatsApp
    let sender = '';
    let textMessage = '';

    const body = req.body || {};

    if (body.sender && body.message) {
      // Formato Genérico / Personalizado
      sender = String(body.sender);
      textMessage = String(body.message);
    } else if (body.phone && body.text && body.text.message) {
      // Formato Z-API
      sender = String(body.phone);
      textMessage = String(body.text.message);
    } else if (body.event === 'messages.upsert' && body.data) {
      // Formato Evolution API
      const msgData = body.data;
      if (msgData.key && !msgData.key.fromMe) {
        sender = String(msgData.key.remoteJid || '');
        if (msgData.message) {
          textMessage = String(
            msgData.message.conversation || 
            (msgData.message.extendedTextMessage && msgData.message.extendedTextMessage.text) || 
            ''
          );
        }
      }
    } else if (body.entry && body.entry[0]?.changes && body.entry[0].changes[0]?.value?.messages) {
      // Formato Meta Cloud API
      const msg = body.entry[0].changes[0].value.messages[0];
      sender = String(msg.from || '');
      textMessage = String(msg.text?.body || '');
    }

    // Limpar o número do remetente (manter apenas dígitos, remover sufixo do whatsapp)
    sender = sender.split('@')[0].replace(/\D/g, '');
    textMessage = textMessage.trim();

    if (!sender || !textMessage) {
      return res.status(200).json({ success: true, message: 'No sender or message content identified.' });
    }

    console.log(`WhatsApp AI: Received message from ${sender}: "${textMessage}"`);

    // 2. Buscar o número nas configurações rápidas de WhatsApp do Supabase
    const { data: phoneMapping, error: phoneErr } = await supabase
      .from('master_config')
      .select('value')
      .eq('key', `whatsapp_${sender}`)
      .single();

    if (phoneErr || !phoneMapping || !phoneMapping.value) {
      const explainReply = `⚠️ *Acesso Não Autorizado!*\n\nO seu número *+${sender}* não está cadastrado em nenhuma família do sistema.\n\nPara liberar o acesso:\n1️⃣ Acesse o painel web em https://familia-chi-lac.vercel.app/\n2️⃣ Faça login na sua conta\n3️⃣ Clique no ícone do *WhatsApp* 💬 no cabeçalho\n4️⃣ Cadastre seu número e defina um PIN de segurança.\n\nFeito isso, você poderá usar o assistente por aqui! 😊`;
      return res.status(200).json({ success: true, message: 'Sender not registered.', reply: explainReply });
    }

    const { email, familyId } = phoneMapping.value;

    // 3. Buscar perfil completo do usuário e configurações da família
    const [userResult, familyResult] = await Promise.all([
      supabase.from('master_config').select('value').eq('key', `user_${email}`).single(),
      supabase.from('master_config').select('value').eq('key', `family_${familyId}`).single()
    ]);

    if (userResult.error || !userResult.data || !userResult.data.value) {
      return res.status(200).json({ success: true, message: 'User profile not found.' });
    }

    const userProfile = userResult.data.value;
    const familyConfig = familyResult.data?.value || {};

    const whatsappPin = userProfile.whatsappPin || '';
    const gatewayType = userProfile.whatsappGatewayType || process.env.GLOBAL_WHATSAPP_GATEWAY_TYPE || 'generic';
    const gatewayUrl = userProfile.whatsappGatewayUrl || process.env.GLOBAL_WHATSAPP_GATEWAY_URL || '';
    const gatewayToken = userProfile.whatsappGatewayToken || process.env.GLOBAL_WHATSAPP_GATEWAY_TOKEN || '';

    // Função auxiliar para enviar resposta ao WhatsApp do usuário usando as configurações dele
    const sendWhatsAppReply = async (replyText) => {
      if (!gatewayUrl) {
        console.warn(`WhatsApp AI: User ${email} has no WhatsApp Gateway URL configured.`);
        return false;
      }
      try {
        let fetchUrl = gatewayUrl;
        let headers = { 'Content-Type': 'application/json' };
        let bodyPayload = {};

        if (gatewayType === 'zapi') {
          // Z-API formato
          // Ex: https://api.z-api.io/instances/YOUR_INSTANCE/token/YOUR_TOKEN/send-text
          headers['Client-Token'] = gatewayToken;
          const resolvedSender = await resolveZapiPhone(sender, fetchUrl, gatewayToken);
          bodyPayload = { phone: resolvedSender, message: replyText };
        } else if (gatewayType === 'evolution') {
          // Evolution API formato
          // Ex: https://api.evolution-api.com/message/sendText/InstanceName
          headers['apikey'] = gatewayToken;
          bodyPayload = {
            number: sender,
            options: { delay: 1000, presence: 'composing' },
            textMessage: { text: replyText }
          };
        } else if (gatewayType === 'meta') {
          // Official Meta Cloud API
          // Ex URL: https://graph.facebook.com/v19.0/YOUR_PHONE_NUMBER_ID/messages
          headers['Authorization'] = `Bearer ${gatewayToken}`;
          bodyPayload = {
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to: sender,
            type: "text",
            text: {
              preview_url: false,
              body: replyText
            }
          };
        } else {
          // Formato Genérico JSON Webhook
          if (gatewayToken) {
            headers['Authorization'] = `Bearer ${gatewayToken}`;
          }
          bodyPayload = { sender: sender, message: replyText };
        }

        const replyRes = await fetch(fetchUrl, {
          method: 'POST',
          headers: headers,
          body: JSON.stringify(bodyPayload)
        });

        if (!replyRes.ok) {
          console.error(`WhatsApp AI Gateway Error: ${replyRes.status} ${await replyRes.text()}`);
          return false;
        }
        return true;
      } catch (err) {
        console.error('WhatsApp AI Gateway Exception:', err);
        return false;
      }
    };

    // 4. Fluxo de Segurança (Verificação de PIN)
    if (whatsappPin) {
      // Buscar sessão atual do WhatsApp
      const { data: sessionData } = await supabase
        .from('master_config')
        .select('value')
        .eq('key', `whatsapp_session_${sender}`)
        .single();

      let session = sessionData?.value || { authorized: false, lastActive: null, history: [] };
      const now = new Date();
      const sessionTimeoutHours = 4; // Expira após 4 horas de inatividade

      let isSessionValid = session.authorized && session.lastActive && 
        (now - new Date(session.lastActive)) < (sessionTimeoutHours * 60 * 60 * 1000);

      // Se a sessão não está válida/autorizada
      if (!isSessionValid) {
        // Se a mensagem enviada for exatamente o PIN
        if (textMessage === String(whatsappPin)) {
          session.authorized = true;
          session.lastActive = now.toISOString();
          session.history = [];
          
          await supabase
            .from('master_config')
            .upsert({ key: `whatsapp_session_${sender}`, value: session });

          const welcomeMsg = `🔑 *Acesso Liberado!*\n\nOlá, *${userProfile.name}*! Sua senha foi verificada e o assistente da família *${familyConfig.name || 'Família'}* está pronto.\n\nComo posso te ajudar hoje?\n📝 *Lançar:* _"Gastei 45 reais em mercado ontem"_\n📊 *Relatório:* _"Resumo dos gastos do mês"_`;
          await sendWhatsAppReply(welcomeMsg);
          return res.status(200).json({ success: true, message: 'PIN authorized successfully.' });
        } else {
          // Senha incorreta ou ausente
          session.authorized = false;
          session.lastActive = now.toISOString();
          
          await supabase
            .from('master_config')
            .upsert({ key: `whatsapp_session_${sender}`, value: session });

          const requestPinMsg = `🔒 *Acesso Protegido por Senha*\n\nPara a segurança dos dados financeiros da sua família, digite seu *PIN de segurança* (4 dígitos) cadastrado no sistema para liberar o assistente no WhatsApp.`;
          await sendWhatsAppReply(requestPinMsg);
          return res.status(200).json({ success: true, message: 'Waiting for security PIN.' });
        }
      } else {
        // Atualizar timestamp de atividade da sessão autorizada
        session.lastActive = now.toISOString();
        await supabase
          .from('master_config')
          .upsert({ key: `whatsapp_session_${sender}`, value: session });
      }
    }

    // 5. Interação com a IA (Gemini Flash)
    const geminiApiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
    if (!geminiApiKey) {
      const errReply = `⚠️ *Erro de Configuração!*\n\nA chave de API do Gemini (\`GEMINI_API_KEY\`) não foi configurada no servidor. Por favor, entre em contato com o suporte ou adicione a variável de ambiente no Vercel.`;
      await sendWhatsAppReply(errReply);
      return res.status(200).json({ success: true, message: 'GEMINI_API_KEY missing.' });
    }

    // Preparar lista de cartões para passar como contexto no prompt da IA
    const activeCards = (familyConfig.cards || []).map(c => `- ${c.name} (Bandeira: ${c.brand || 'N/A'}, Vence dia: ${c.dueDay || 'N/A'})`).join('\n');

    const systemInstruction = `Você é o assistente inteligente de finanças do sistema de controle financeiro "AL Soluções Web" para a família "${familyConfig.name || 'Família'}".
O usuário com quem você conversa é "${userProfile.name}" (${email}).
O fuso horário no Brasil atualmente é: ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.

Você pode ajudar o usuário a:
1. Lançar despesas ou receitas na planilha.
2. Solicitar relatórios financeiros rápidos do mês.
3. Consultar saldos, tirar dúvidas financeiras gerais ou bater papo.

---
REGRAS E CATEGORIAS PERMITIDAS:
Categorias de Despesa (type='expense'):
${CATEGORIES.expense.map(c => `- ${c}`).join('\n')}

Categorias de Receita (type='income'):
${CATEGORIES.income.map(c => `- ${c}`).join('\n')}

Cartões de crédito cadastrados para esta família:
${activeCards || 'Nenhum cartão cadastrado.'}

---
FORMATOS ESPECIAIS DE VALORES E CARTÕES:
- Se o usuário mencionar gastos com Vale Alimentação ou VA, o método de pagamento ideal é 'vale' e a categoria ideal é 'Vale Alimentação'. A descrição final no sistema ganhará o sufixo " [VA]" automaticamente, mas você pode sugerir isso.
- Se o usuário mencionar gastos no cartão de crédito, marque o método de pagamento como 'cartao'. Se ele especificar um cartão cadastrado da lista acima, defina 'card_name' com o nome exato do cartão. A descrição ganhará o prefixo "[conta: NomeDoCartao]" automaticamente.

---
FORMATO OBRIGATÓRIO DE RETORNO:
Você DEVE analisar a mensagem do usuário e responder EXCLUSIVAMENTE em formato JSON. Não coloque textos explicativos fora do JSON de forma alguma. Sua resposta deve ser apenas o JSON estruturado:

{
  "reply": "Uma mensagem em texto amigável formatada com emojis e negritos para enviar no WhatsApp do usuário confirmando a ação ou respondendo à dúvida.",
  "action": "add_transaction" | "get_report" | "none",
  "transaction_data": {
    "amount": 12.34 (número real do valor da transação),
    "description": "Descrição clara da transação",
    "type": "expense" | "income",
    "category": "Uma das categorias exatas listadas acima",
    "date": "YYYY-MM-DD" (Data da transação. Se disser hoje use a data atual. Se disser ontem, use a data de ontem),
    "payment_method": "dinheiro" | "vale" | "cartao",
    "card_name": "Nome exato do cartão de crédito (se aplicável)"
  },
  "report_params": {
    "period": "current_month" | "previous_month" | "year" | "all",
    "type": "summary" | "categories" | "list"
  }
}

Importante: Responda APENAS o objeto JSON e nada mais.`;

    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${geminiApiKey}`;
    
    const geminiResponse = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          { role: 'user', parts: [{ text: `INSTRUÇÕES DO SISTEMA:\n${systemInstruction}\n\nMENSAGEM DO USUÁRIO:\n"${textMessage}"` }] }
        ],
        generationConfig: {
          responseMimeType: 'application/json'
        }
      })
    });

    if (!geminiResponse.ok) {
      console.error('Gemini API Error:', await geminiResponse.text());
      await sendWhatsAppReply(`⚠️ *Erro da IA:* Desculpe, não consegui processar sua mensagem agora. Por favor, tente novamente em instantes.`);
      return res.status(200).json({ success: true, message: 'Gemini request failed.' });
    }

    const geminiData = await geminiResponse.json();
    const aiTextResult = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || '';
    
    let parsedResult = { reply: '', action: 'none' };
    try {
      parsedResult = JSON.parse(aiTextResult.trim());
    } catch (parseErr) {
      console.error('Failed to parse Gemini JSON:', aiTextResult, parseErr);
      await sendWhatsAppReply(`Desculpe, tive um probleminha para processar sua solicitação. Você pode tentar falar de outra forma?`);
      return res.status(200).json({ success: true, message: 'AI JSON parsing failed.' });
    }

    // 6. Executar as ações com base no resultado da IA
    if (parsedResult.action === 'add_transaction' && parsedResult.transaction_data) {
      const txData = parsedResult.transaction_data;
      
      let finalDescription = txData.description || 'Lançamento via WhatsApp';
      
      // Aplicar formatação para Vale Alimentação
      if (txData.payment_method === 'vale' || txData.category === 'Vale Alimentação') {
        if (!finalDescription.includes(' [VA]')) {
          finalDescription += ' [VA]';
        }
      }
      
      // Aplicar formatação para Cartão de Crédito
      if (txData.payment_method === 'cartao' && txData.card_name) {
        finalDescription = `[conta: ${txData.card_name}] ${finalDescription}`;
      }

      const txId = 't' + Date.now() + Math.floor(Math.random() * 1000);
      const newTx = {
        id: txId,
        date: txData.date ? new Date(txData.date).toISOString() : new Date().toISOString(),
        family_email: familyId,
        user_id: email,
        description: finalDescription,
        amount: Math.abs(parseFloat(txData.amount || 0)),
        type: txData.type || 'expense',
        category: txData.category || 'Outros',
        deleted: false
      };

      const { error: insertErr } = await supabase.from('transactions').insert([newTx]);

      if (insertErr) {
        console.error('Supabase Transaction Insert Error:', insertErr);
        await sendWhatsAppReply(`❌ *Erro ao Salvar:* Infelizmente ocorreu um erro técnico ao registrar a transação no sistema.`);
      } else {
        await sendWhatsAppReply(parsedResult.reply || `✅ Lançamento de *R$ ${newTx.amount.toFixed(2).replace('.', ',')}* (${newTx.category}) registrado com sucesso!`);
      }
    } 
    else if (parsedResult.action === 'get_report') {
      const rParams = parsedResult.report_params || { period: 'current_month', type: 'summary' };
      
      const now = new Date();
      let targetMonth = now.getMonth();
      let targetYear = now.getFullYear();

      if (rParams.period === 'previous_month') {
        targetMonth = targetMonth === 0 ? 11 : targetMonth - 1;
        targetYear = targetMonth === 11 ? targetYear - 1 : targetYear;
      }

      // Buscar transações no banco
      const { data: allTxs, error: txError } = await supabase
        .from('transactions')
        .select('*')
        .eq('family_email', familyId)
        .eq('deleted', false);

      if (txError) {
        console.error('Supabase Query Error for Report:', txError);
        await sendWhatsAppReply(`❌ *Erro de Relatório:* Não consegui buscar as transações para gerar o relatório no momento.`);
        return res.status(200).json({ success: true });
      }

      // Filtrar transações do período correto
      const filteredTxs = (allTxs || []).filter(t => {
        const d = new Date(t.date);
        return d.getMonth() === Number(targetMonth) && d.getFullYear() === Number(targetYear);
      });

      const registeredCardNames = (familyConfig.cards || []).map(c => c.name.toLowerCase().trim());
      const isVale = (t) => t.category === 'Vale Alimentação' || (t.description && t.description.includes(' [VA]'));
      const isCard = (t) => isCardTransactionWA(t, registeredCardNames);

      const isExcludedFromCash = (t) => {
        if (t.category === 'Pagamento de Fatura') return false;
        return isCard(t);
      };

      // Cálculos Mensais
      const valeTxs = filteredTxs.filter(isVale);
      const cashTxs = filteredTxs.filter(t => !isVale(t) && !isExcludedFromCash(t));
      const cardTxs = filteredTxs.filter(isCard);

      const totalValeIncome = valeTxs.filter(t => t.type === 'income').reduce((s,t) => s + t.amount, 0);
      const totalValeExpense = valeTxs.filter(t => t.type === 'expense').reduce((s,t) => s + t.amount, 0);
      const valeBalance = totalValeIncome - totalValeExpense;

      const totalCashIncome = cashTxs.filter(t => t.type === 'income' && t.category !== 'Pagamento de Fatura').reduce((s,t) => s + t.amount, 0);
      const totalCashExpense = cashTxs.filter(t => (t.type === 'expense' && t.category !== 'Pagamento de Fatura') || t.category === 'Pagamento de Fatura').reduce((s,t) => s + t.amount, 0);
      const cashBalance = totalCashIncome - totalCashExpense;

      const totalCardExpense = cardTxs.filter(t => t.type === 'expense').reduce((s,t) => s + t.amount, 0);

      const monthsName = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
      const monthLabel = `${monthsName[targetMonth]}/${targetYear}`;

      let reportText = `📊 *RELATÓRIO FINANCEIRO (${monthLabel})*\n`;
      reportText += `🏠 *Família:* ${familyConfig.name || 'Família'}\n`;
      reportText += `👤 *Gerado por:* ${userProfile.name}\n\n`;

      if (rParams.type === 'categories') {
        // Gastos por Categoria
        const catMap = {};
        filteredTxs.filter(t => t.type === 'expense' && t.category !== 'Pagamento de Fatura').forEach(t => {
          catMap[t.category] = (catMap[t.category] || 0) + t.amount;
        });

        const sortedCats = Object.entries(catMap).sort((a,b) => b[1] - a[1]);
        const totalExpensesNoFatura = sortedCats.reduce((s, c) => s + c[1], 0);

        reportText += `📂 *Gastos por Categoria:*\n`;
        if (sortedCats.length === 0) {
          reportText += `_Nenhum gasto registrado neste período._\n`;
        } else {
          sortedCats.forEach(([cat, val]) => {
            const pct = totalExpensesNoFatura > 0 ? Math.round((val / totalExpensesNoFatura) * 100) : 0;
            reportText += `- *${cat}:* R$ ${val.toFixed(2).replace('.', ',')} (${pct}%)\n`;
          });
        }
        reportText += `\n📉 *Total Geral Gasto:* R$ ${totalExpensesNoFatura.toFixed(2).replace('.', ',')}`;
      } 
      else if (rParams.type === 'list') {
        // Lista dos Últimos Lançamentos (max 10)
        const recent = filteredTxs.slice(0, 10);
        reportText += `📝 *Últimos Lançamentos do Mês:*\n`;
        if (recent.length === 0) {
          reportText += `_Nenhum lançamento no período._\n`;
        } else {
          recent.forEach(t => {
            let descClean = t.description.replace(/\[conta:\s*[^\]]+\]\s*/i, '').replace(' [VA]', '');
            const emoji = t.type === 'income' ? '🟢' : '🔴';
            const dateStr = new Date(t.date).toLocaleDateString('pt-BR', {day: '2-digit', month: '2-digit'});
            reportText += `${emoji} \`[${dateStr}]\` ${descClean}: R$ ${t.amount.toFixed(2).replace('.', ',')} (${t.category})\n`;
          });
        }
      } 
      else {
        // Resumo Geral / Saldos (Padrão)
        reportText += `💰 *Saldo Dinheiro (Mês):* R$ ${cashBalance.toFixed(2).replace('.', ',')}\n`;
        reportText += `💳 *Fatura Cartão (Mês):* R$ ${totalCardExpense.toFixed(2).replace('.', ',')}\n`;
        reportText += `🥪 *Saldo Vale (Mês):* R$ ${valeBalance.toFixed(2).replace('.', ',')}\n\n`;
        reportText += `📈 *Total Receitas:* R$ ${(totalCashIncome + totalValeIncome).toFixed(2).replace('.', ',')}\n`;
        reportText += `📉 *Total Despesas:* R$ ${(totalCashExpense + totalValeExpense + totalCardExpense).toFixed(2).replace('.', ',')}\n`;
      }

      await sendWhatsAppReply(reportText);
    } 
    else {
      // Caso de apenas conversar / tirar dúvidas
      await sendWhatsAppReply(parsedResult.reply || `Como posso te ajudar hoje com suas finanças?`);
    }

    return res.status(200).json({ success: true });
  } catch (err) {
    console.error('Fatal Webhook Exception:', err);
    return res.status(500).json({ error: err.message || JSON.stringify(err) });
  }
}
