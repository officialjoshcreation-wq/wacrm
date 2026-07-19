-- ============================================================
-- 034_ai_preferred_language.sql — Add preferred_language column
--
-- Adds preferred_language to ai_configs table for configuring
-- the bot's preferred language style.
-- ============================================================

ALTER TABLE ai_configs ADD COLUMN IF NOT EXISTS preferred_language text DEFAULT 'auto';
