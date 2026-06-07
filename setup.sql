-- 1. Criar a tabela de transações
CREATE TABLE transactions (
  id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  date TIMESTAMPTZ NOT NULL,
  description TEXT,
  amount DECIMAL NOT NULL,
  type TEXT NOT NULL, -- 'income' ou 'expense'
  category TEXT,
  family_email TEXT,
  user_id TEXT,
  deleted BOOLEAN DEFAULT FALSE
);

-- 2. Criar a tabela de configuração (Master)
CREATE TABLE master_config (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL
);

-- 3. Inserir configuração inicial (Substitua se desejar)
-- INSERT INTO master_config (key, value)
-- VALUES ('master_data', '{"adminPassword": "<YOUR_ADMIN_PASSWORD>", "authorizedEmails": ["<YOUR_EMAIL>"]}'::jsonb)
-- ON CONFLICT (key) DO NOTHING;

-- 4. Habilitar Realtime (Opcional, mas recomendado)
ALTER PUBLICATION supabase_realtime ADD TABLE transactions;
