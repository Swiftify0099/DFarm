-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 061: AUTOMATIC SHIFT SCHEDULE WINDOWS & CLOSED INTERVALS
-- ==============================================================================
-- Target: SHARED (Applies cleanly across control-plane and tenant operational DBs)
-- Purpose:
--   1. Support independent Morning [05:00..12:00) and Evening [16:00..23:00) shift windows
--      with closed hours (12:00..15:59 and 23:00..04:59) where no shift is open.
--   2. Add additive evening_shift_start_hour and evening_shift_end_hour columns
--      to dairy_measurement_configs and organizations.
--   3. Upgrade unmodified legacy defaults (4..15) cleanly to (5..12) without
--      clobbering custom operator/admin window configurations.

ALTER TABLE dairy_measurement_configs
  ADD COLUMN IF NOT EXISTS evening_shift_start_hour INTEGER NOT NULL DEFAULT 16;

ALTER TABLE dairy_measurement_configs
  ADD COLUMN IF NOT EXISTS evening_shift_end_hour INTEGER NOT NULL DEFAULT 23;

ALTER TABLE dairy_measurement_configs
  ALTER COLUMN morning_shift_start_hour SET DEFAULT 5;

ALTER TABLE dairy_measurement_configs
  ALTER COLUMN morning_shift_end_hour SET DEFAULT 12;

UPDATE dairy_measurement_configs
SET morning_shift_start_hour = 5,
    morning_shift_end_hour = 12
WHERE morning_shift_start_hour = 4
  AND morning_shift_end_hour = 15;

ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS evening_shift_start_hour INTEGER NOT NULL DEFAULT 16;

ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS evening_shift_end_hour INTEGER NOT NULL DEFAULT 23;

ALTER TABLE organizations
  ALTER COLUMN morning_shift_start_hour SET DEFAULT 5;

ALTER TABLE organizations
  ALTER COLUMN morning_shift_end_hour SET DEFAULT 12;

UPDATE organizations
SET morning_shift_start_hour = 5,
    morning_shift_end_hour = 12
WHERE morning_shift_start_hour = 4
  AND morning_shift_end_hour = 15;
