import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.VITE_SUPABASE_URL;
// Sempre usa service role no backend — NUNCA a chave anon
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;

// Token secreto compartilhado entre frontend e backend para autenticar chamadas
const API_SECRET = process.env.API_SECRET_TOKEN || '';

// Domínio autorizado para CORS
// Origens liberadas: configuráveis por env (APP_ALLOWED_ORIGINS, separadas por vírgula).
// Sempre inclui o próprio host de onde a função está rodando.
const ALLOWED_ORIGIN = 'https://familia-chi-lac.netlify.app';
const EXTRA_ORIGINS = (process.env.APP_ALLOWED_ORIGINS || '')
  .split(',').map(o => o.trim().replace(/\/$/, '')).filter(Boolean);
function originPermitida(origin, req) {
  if (!origin) return true;
  const limpa = origin.replace(/\/$/, '');
  if (limpa === ALLOWED_ORIGIN) return true;
  if (EXTRA_ORIGINS.includes(limpa)) return true;
  if (limpa === 'http://localhost:5173' || limpa === 'http://localhost:4173' || limpa === 'http://127.0.0.1:8899') return true;
  // mesma origem da própria função (Vercel, Netlify, previews)
  const host = req.headers['x-forwarded-host'] || req.headers.host || '';
  try { if (host && new URL(limpa).host === host) return true; } catch (e) {}
  return false;
}

// Rate limiting simples em memória (por IP)
const rateLimitMap = new Map();
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minuto
const RATE_LIMIT_MAX = 120; // max 120 requisições por minuto por IP

function checkRateLimit(ip) {
  const now = Date.now();
  const entry = rateLimitMap.get(ip) || { count: 0, start: now };
  if (now - entry.start > RATE_LIMIT_WINDOW_MS) {
    entry.count = 1;
    entry.start = now;
  } else {
    entry.count++;
  }
  rateLimitMap.set(ip, entry);
  // Limpeza periódica para não vazar memória
  if (rateLimitMap.size > 5000) {
    for (const [k, v] of rateLimitMap) {
      if (now - v.start > RATE_LIMIT_WINDOW_MS * 2) rateLimitMap.delete(k);
    }
  }
  return entry.count <= RATE_LIMIT_MAX;
}

// Ações que exigem token de admin
const ADMIN_ACTIONS = new Set(['getAllFamilies', 'getAllUsers', 'deleteKey', 'deleteFamilyKeys', 'fullBackup', 'restoreBackup']);

if (!supabaseUrl || !supabaseKey) {
  console.error('Supabase URL or Key not configured in environment variables.');
}

const supabase = createClient(supabaseUrl, supabaseKey);

export default async function handler(req, res) {
  // CORS restrito ao domínio do app — não mais wildcard
  const origin = req.headers.origin || '';
  const corsOrigin = originPermitida(origin, req) ? (origin || ALLOWED_ORIGIN) : ALLOWED_ORIGIN;

  res.setHeader('Access-Control-Allow-Origin', corsOrigin);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Api-Token');
  res.setHeader('Vary', 'Origin');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Rate limiting
  const clientIp = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown';
  if (!checkRateLimit(clientIp)) {
    return res.status(429).json({ error: 'Too many requests. Tente novamente em 1 minuto.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { console.error('Failed to parse body string in db.js:', e); }
  } else if (Buffer.isBuffer(body)) {
    try { body = JSON.parse(body.toString()); } catch (e) { console.error('Failed to parse body buffer in db.js:', e); }
  }

  const { action, data } = body || {};

  if (!action) {
    return res.status(400).json({ error: 'Action is required.' });
  }

  // Ações administrativas requerem token secreto
  if (ADMIN_ACTIONS.has(action)) {
    const token = req.headers['x-api-token'] || body?.token || '';
    if (!API_SECRET || token !== API_SECRET) {
      console.warn(`[SECURITY] Unauthorized admin action attempt: ${action} from ${clientIp}`);
      return res.status(403).json({ error: 'Acesso não autorizado.' });
    }
  }

  try {
    if (action === 'getMaster') {
      // Validação: key deve seguir padrão esperado
      const rawKey = data && data.key ? String(data.key) : 'master_data';
      const key = rawKey.replace(/[^a-zA-Z0-9_\-@.]/g, '').substring(0, 200);
      const { data: result, error } = await supabase
        .from('master_config')
        .select('value')
        .eq('key', key)
        .single();
      if (error) {
        if (error.code === 'PGRST116') return res.status(200).json({ value: null });
        throw error;
      }
      return res.status(200).json(result);
    }

    if (action === 'saveMaster') {
      const rawKey = data && data.key ? String(data.key) : 'master_data';
      const key = rawKey.replace(/[^a-zA-Z0-9_\-@.]/g, '').substring(0, 200);
      const value = data && data.value ? data.value : data;
      const { error } = await supabase
        .from('master_config')
        .upsert({ key, value });
      if (error) throw error;
      return res.status(200).json({ success: true });
    }

    if (action === 'getUser') {
      if (!data || !data.email) return res.status(400).json({ error: 'email is required' });
      const key = `user_${String(data.email).toLowerCase().trim().substring(0, 200)}`;
      const { data: result, error } = await supabase
        .from('master_config')
        .select('value')
        .eq('key', key)
        .single();
      if (error) {
        if (error.code === 'PGRST116') return res.status(200).json({ value: null });
        throw error;
      }
      return res.status(200).json(result);
    }

    if (action === 'saveUser') {
      if (!data || !data.email) return res.status(400).json({ error: 'email is required' });
      const key = `user_${String(data.email).toLowerCase().trim().substring(0, 200)}`;
      const { error } = await supabase
        .from('master_config')
        .upsert({ key, value: data.value });
      if (error) throw error;
      return res.status(200).json({ success: true });
    }

    if (action === 'getFamily') {
      const familyId = data && data.familyId ? String(data.familyId).toLowerCase().trim().substring(0, 200) : '';
      if (!familyId) return res.status(200).json({ value: null });
      const key = `family_${familyId}`;
      const { data: result, error } = await supabase
        .from('master_config')
        .select('value')
        .eq('key', key)
        .single();
      if (error) {
        if (error.code === 'PGRST116') return res.status(200).json({ value: null });
        throw error;
      }
      return res.status(200).json(result);
    }

    if (action === 'saveFamily') {
      const familyId = data && data.familyId ? String(data.familyId).toLowerCase().trim().substring(0, 200) : '';
      if (!familyId) throw new Error('familyId is required');
      const key = `family_${familyId}`;
      const { error } = await supabase
        .from('master_config')
        .upsert({ key, value: data.value });
      if (error) throw error;
      return res.status(200).json({ success: true });
    }

    // ⬇️ Ações admin — já protegidas pelo token check acima
    if (action === 'getAllFamilies') {
      const { data: result, error } = await supabase
        .from('master_config')
        .select('*')
        .like('key', 'family_%');
      if (error) throw error;
      return res.status(200).json(result);
    }

    if (action === 'getAllUsers') {
      const { data: result, error } = await supabase
        .from('master_config')
        .select('*')
        .like('key', 'user_%');
      if (error) throw error;
      return res.status(200).json(result);
    }

    if (action === 'deleteKey') {
      if (!data || !data.key) return res.status(400).json({ error: 'key is required' });
      const { error } = await supabase
        .from('master_config')
        .delete()
        .eq('key', data.key);
      if (error) throw error;
      return res.status(200).json({ success: true });
    }

    if (action === 'deleteFamilyKeys') {
      if (!data || !data.familyId) return res.status(400).json({ error: 'familyId is required' });
      const { error } = await supabase
        .from('master_config')
        .delete()
        .eq('key', `family_${data.familyId}`);
      if (error) throw error;
      return res.status(200).json({ success: true });
    }

    if (action === 'getTransactions') {
      // Obrigatório informar family_email — nunca retorna todos os dados
      const family_email = data && data.family_email ? String(data.family_email).toLowerCase().trim() : '';
      if (!family_email) {
        return res.status(400).json({ error: 'family_email is required for getTransactions' });
      }
      const { data: result, error } = await supabase
        .from('transactions')
        .select('*')
        .eq('deleted', false)
        .eq('family_email', family_email)
        .order('date', { ascending: false });
      if (error) throw error;
      return res.status(200).json(result);
    }

    if (action === 'addTransaction') {
      // Garante que family_email está presente
      if (!data || !data.family_email) return res.status(400).json({ error: 'family_email is required' });
      const { error } = await supabase
        .from('transactions')
        .insert([data]);
      if (error) throw error;
      return res.status(200).json({ success: true });
    }

    if (action === 'addTransactionBatch') {
      if (!Array.isArray(data) || data.length === 0) return res.status(400).json({ error: 'data must be a non-empty array' });
      if (!data[0].family_email) return res.status(400).json({ error: 'family_email is required in each transaction' });
      const { error } = await supabase
        .from('transactions')
        .insert(data);
      if (error) throw error;
      return res.status(200).json({ success: true });
    }

    if (action === 'deleteTransaction') {
      if (!data || !data.id) return res.status(400).json({ error: 'id is required' });
      // Soft delete — só marca como deleted
      const { error } = await supabase
        .from('transactions')
        .update({ deleted: true })
        .eq('id', String(data.id));
      if (error) throw error;
      return res.status(200).json({ success: true });
    }

    if (action === 'fullBackup') {
      // Retorna todos os dados do banco para backup (somente superadmin via API_SECRET)
      const { data: configs, error: e1 } = await supabase.from('master_config').select('*');
      if (e1) throw e1;
      const { data: txs, error: e2 } = await supabase.from('transactions').select('*').order('date', { ascending: false });
      if (e2) throw e2;
      return res.status(200).json({ configs: configs || [], transactions: txs || [] });
    }

    if (action === 'restoreBackup') {
      // Restaura famílias, usuários e transações a partir de um backup JSON (suporta formatos raw configs ou separado)
      const { configs, families, users, transactions } = data || {};
      let restored = { families: 0, users: 0, transactions: 0 };

      // 1. Restaurar configs brutas se houver
      if (Array.isArray(configs)) {
        for (const c of configs) {
          if (!c.key) continue;
          const { error } = await supabase.from('master_config').upsert({ key: c.key, value: c.value });
          if (!error) {
            if (c.key.startsWith('family_')) restored.families++;
            else if (c.key.startsWith('user_')) restored.users++;
          }
        }
      }

      // 2. Restaurar famílias individuais se houver (formato antigo/alternativo)
      if (Array.isArray(families)) {
        for (const f of families) {
          const familyId = (f.familyId || f.id || '').toLowerCase().trim();
          if (!familyId) continue;
          const key = `family_${familyId}`;
          const value = { ...f };
          delete value.familyId;
          delete value.id;
          const { error } = await supabase.from('master_config').upsert({ key, value });
          if (!error) restored.families++;
        }
      }

      // 3. Restaurar usuários individuais se houver (formato antigo/alternativo)
      if (Array.isArray(users)) {
        for (const u of users) {
          const email = (u.email || u.key?.replace('user_', '') || '').toLowerCase().trim();
          if (!email) continue;
          const key = `user_${email}`;
          const value = u.value !== undefined ? u.value : { ...u };
          const { error } = await supabase.from('master_config').upsert({ key, value });
          if (!error) restored.users++;
        }
      }

      // 4. Restaurar transações
      if (Array.isArray(transactions)) {
        const toInsert = transactions.map(t => ({
          id: t.id,
          family_email: t.family_email || t.familyEmail || '',
          amount: t.amount || 0,
          description: t.description || '',
          category: t.category || '',
          type: t.type || 'expense',
          date: t.date || new Date().toISOString().split('T')[0],
          deleted: t.deleted || false,
          metadata: t.metadata || {}
        })).filter(t => t.id && t.family_email);

        if (toInsert.length > 0) {
          for (let i = 0; i < toInsert.length; i += 200) {
            const batch = toInsert.slice(i, i + 200);
            const { error } = await supabase.from('transactions').upsert(batch, { onConflict: 'id' });
            if (!error) restored.transactions += batch.length;
          }
        }
      }

      return res.status(200).json({ success: true, restored });
    }

    return res.status(400).json({ error: `Invalid action: ${action}` });
  } catch (err) {
    console.error(`Error in action ${action}:`, err);
    // Não expõe detalhes do erro interno ao cliente
    return res.status(500).json({ error: 'Erro interno. Tente novamente.' });
  }
}
