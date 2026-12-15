-- ============================================================================
-- AL Financeiro - Módulo: INVESTIMENTOS INTELIGENTES
-- Execute este script no SQL Editor do Supabase (não altera tabelas existentes)
-- ============================================================================

-- 1. Indicadores oficiais de mercado (Selic, CDI, IPCA, Poupança)
CREATE TABLE IF NOT EXISTS market_indicators (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  value DECIMAL NOT NULL,
  unit TEXT NOT NULL DEFAULT '% a.a.',
  reference_date TEXT NOT NULL,
  source_name TEXT NOT NULL,
  source_url TEXT,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Catálogo de produtos reais / taxas de referência e ofertas cadastradas
CREATE TABLE IF NOT EXISTS investment_products (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL, -- 'TESOURO_SELIC' | 'TESOURO_DIRETO' | 'FUNDO' | 'CDB' | 'LCI' | 'LCA' | 'POUPANCA'
  name TEXT NOT NULL,
  institution TEXT NOT NULL,
  rate_type TEXT NOT NULL, -- 'SELIC_PLUS' | 'IPCA_PLUS' | 'PREFIXADO' | 'PCT_CDI' | 'REGRA_POUPANCA' | 'CVM_CADASTRO'
  rate_value DECIMAL,
  rate_display TEXT NOT NULL,
  unit_price DECIMAL,
  min_investment DECIMAL,
  liquidity TEXT NOT NULL,
  maturity_date TEXT,
  tax_rule TEXT NOT NULL, -- 'IR_REGRESSIVO' | 'ISENTO_IR' | 'COME_COTAS'
  risk_level TEXT NOT NULL, -- 'BAIXO' | 'MEDIO' | 'ALTO'
  is_reference_simulation BOOLEAN DEFAULT FALSE,
  family_email TEXT, -- NULL para catálogo público; email da família para taxas cadastradas pelo usuário
  source_name TEXT NOT NULL,
  source_url TEXT,
  reference_date TEXT NOT NULL,
  metadata JSONB DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_investment_products_cat ON investment_products(category);
CREATE INDEX IF NOT EXISTS idx_investment_products_fam ON investment_products(family_email);

-- 3. Perfil financeiro e metas de investimento por família/usuário
CREATE TABLE IF NOT EXISTS investor_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_email TEXT UNIQUE NOT NULL,
  user_id TEXT,
  objective TEXT DEFAULT 'RESERVA_EMERGENCIA', -- 'RESERVA_EMERGENCIA' | 'CURTO_PRAZO' | 'MEDIO_PRAZO' | 'LONGO_PRAZO'
  risk_tolerance TEXT DEFAULT 'CONSERVADOR', -- 'CONSERVADOR' | 'MODERADO' | 'ARROJADO'
  emergency_months_target INTEGER DEFAULT 6,
  budget_rules JSONB DEFAULT '{"moradia":30,"alimentacao":20,"transporte":15,"saude":10,"lazer":10,"dividas":15}'::jsonb,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Simulações salvas por família/usuário
CREATE TABLE IF NOT EXISTS investment_simulations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_email TEXT NOT NULL,
  user_id TEXT,
  initial_amount DECIMAL NOT NULL,
  monthly_contribution DECIMAL DEFAULT 0,
  months INTEGER NOT NULL,
  selected_product_ids JSONB DEFAULT '[]'::jsonb,
  snapshot_results JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_investment_simulations_fam ON investment_simulations(family_email);

-- ============================================================================
-- Segurança (Row Level Security)
-- ============================================================================
ALTER TABLE market_indicators ENABLE ROW LEVEL SECURITY;
ALTER TABLE investment_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE investor_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE investment_simulations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read market_indicators" ON market_indicators;
DROP POLICY IF EXISTS "Deny write anon market_indicators" ON market_indicators;
CREATE POLICY "Public read market_indicators" ON market_indicators FOR SELECT TO anon USING (true);

DROP POLICY IF EXISTS "Public read investment_products" ON investment_products;
CREATE POLICY "Public read investment_products" ON investment_products FOR SELECT TO anon USING (family_email IS NULL);

-- Perfis e simulações privados: acessados exclusivamente via backend (/api/investments com SERVICE_ROLE_KEY)
DROP POLICY IF EXISTS "Deny anon investor_profiles" ON investor_profiles;
CREATE POLICY "Deny anon investor_profiles" ON investor_profiles FOR ALL TO anon USING (false);

DROP POLICY IF EXISTS "Deny anon investment_simulations" ON investment_simulations;
CREATE POLICY "Deny anon investment_simulations" ON investment_simulations FOR ALL TO anon USING (false);
