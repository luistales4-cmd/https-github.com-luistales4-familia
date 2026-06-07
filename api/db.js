import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.VITE_SUPABASE_URL || 'https://vjvhinydbyajkescfhrr.supabase.co';
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_HUGb3VFvEiZm73vNfLS-5Q_5fzzOXqF';

if (!supabaseUrl || !supabaseAnonKey) {
  console.error('Supabase URL or Anon Key not configured.');
}

const supabase = createClient(supabaseUrl, supabaseAnonKey);

export default async function handler(req, res) {
  // CORS Configuration
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch (e) {
      console.error('Failed to parse body string in db.js:', e);
    }
  } else if (Buffer.isBuffer(body)) {
    try {
      body = JSON.parse(body.toString());
    } catch (e) {
      console.error('Failed to parse body buffer in db.js:', e);
    }
  }

  const { action, data } = body || {};

  try {
    if (action === 'getMaster') {
      const { data: result, error } = await supabase
        .from('master_config')
        .select('value')
        .eq('key', 'master_data')
        .single();
      if (error) throw error;
      return res.status(200).json(result);
    }

    if (action === 'saveMaster') {
      const { error } = await supabase
        .from('master_config')
        .upsert({ key: 'master_data', value: data });
      if (error) throw error;
      return res.status(200).json({ success: true });
    }

    if (action === 'getTransactions') {
      const { data: result, error } = await supabase
        .from('transactions')
        .select('*')
        .eq('deleted', false)
        .order('date', { ascending: false });
      if (error) throw error;
      return res.status(200).json(result);
    }

    if (action === 'addTransaction') {
      const { error } = await supabase
        .from('transactions')
        .insert([data]);
      if (error) throw error;
      return res.status(200).json({ success: true });
    }

    if (action === 'addTransactionBatch') {
      const { error } = await supabase
        .from('transactions')
        .insert(data);
      if (error) throw error;
      return res.status(200).json({ success: true });
    }

    if (action === 'deleteTransaction') {
      const { error } = await supabase
        .from('transactions')
        .update({ deleted: true })
        .eq('id', data.id);
      if (error) throw error;
      return res.status(200).json({ success: true });
    }

    return res.status(400).json({ error: `Invalid action: ${action}` });
  } catch (err) {
    console.error(`Error in action ${action}:`, err);
    return res.status(500).json({ error: err.message || JSON.stringify(err) });
  }
}
