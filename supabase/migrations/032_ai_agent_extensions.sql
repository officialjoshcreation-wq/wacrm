-- ============================================================
-- 032_ai_agent_extensions.sql — AI Agent Extensions
--
-- Modifies the check constraint on ai_configs to allow more providers,
-- adds advanced settings parameters, and creates ai_logs and
-- ai_prompt_versions tables.
-- ============================================================

-- Drop the old constraint and create a new one with additional providers
ALTER TABLE ai_configs DROP CONSTRAINT IF EXISTS ai_configs_provider_check;
ALTER TABLE ai_configs ADD CONSTRAINT ai_configs_provider_check
  CHECK (provider IN ('openai', 'anthropic', 'google', 'groq', 'deepseek', 'openrouter', 'ollama'));

-- Add new settings columns to ai_configs
ALTER TABLE ai_configs ADD COLUMN IF NOT EXISTS temperature numeric NOT NULL DEFAULT 0.7;
ALTER TABLE ai_configs ADD COLUMN IF NOT EXISTS max_tokens integer NOT NULL DEFAULT 1024;
ALTER TABLE ai_configs ADD COLUMN IF NOT EXISTS memory_length integer NOT NULL DEFAULT 10;
ALTER TABLE ai_configs ADD COLUMN IF NOT EXISTS confidence_threshold numeric NOT NULL DEFAULT 0.6;
ALTER TABLE ai_configs ADD COLUMN IF NOT EXISTS fallback_behavior text NOT NULL DEFAULT 'handoff';
ALTER TABLE ai_configs ADD COLUMN IF NOT EXISTS timeout_ms integer NOT NULL DEFAULT 30000;
ALTER TABLE ai_configs ADD COLUMN IF NOT EXISTS retry_count integer NOT NULL DEFAULT 2;
ALTER TABLE ai_configs ADD COLUMN IF NOT EXISTS rate_limit_per_minute integer NOT NULL DEFAULT 60;
ALTER TABLE ai_configs ADD COLUMN IF NOT EXISTS logging_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE ai_configs ADD COLUMN IF NOT EXISTS prompt_version integer NOT NULL DEFAULT 1;

-- Add category column to conversations for intent classification
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS category TEXT;

-- Create ai_logs table for analytics
CREATE TABLE IF NOT EXISTS ai_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES conversations(id) ON DELETE CASCADE,
  provider text NOT NULL,
  model text NOT NULL,
  prompt_tokens integer,
  completion_tokens integer,
  latency_ms integer,
  confidence_score numeric,
  detected_intent text,
  handoff_triggered boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_logs_account_id_idx ON ai_logs (account_id);
CREATE INDEX IF NOT EXISTS ai_logs_conversation_id_idx ON ai_logs (conversation_id);

ALTER TABLE ai_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_logs_select ON ai_logs;
CREATE POLICY ai_logs_select ON ai_logs FOR SELECT
  USING (is_account_member(account_id));

-- Create ai_prompt_versions table for Prompt version control
CREATE TABLE IF NOT EXISTS ai_prompt_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  prompt_text text NOT NULL,
  version integer NOT NULL,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, version)
);

CREATE INDEX IF NOT EXISTS ai_prompt_versions_account_id_idx ON ai_prompt_versions (account_id);

ALTER TABLE ai_prompt_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_prompt_versions_select ON ai_prompt_versions;
CREATE POLICY ai_prompt_versions_select ON ai_prompt_versions FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS ai_prompt_versions_insert ON ai_prompt_versions;
CREATE POLICY ai_prompt_versions_insert ON ai_prompt_versions FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));
