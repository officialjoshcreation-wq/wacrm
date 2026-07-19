-- ============================================================
-- 033_ai_notification_phone.sql — Add notification_phone column
--
-- Adds notification_phone to ai_configs table for configuring
-- the internal sales/agent notification WhatsApp number.
-- ============================================================

ALTER TABLE ai_configs ADD COLUMN IF NOT EXISTS notification_phone text;
