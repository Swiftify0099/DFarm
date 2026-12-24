-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 079: ASYNCHRONOUS VISION OCR EXTRACTION JOBS & OBSERVABILITY
-- TARGET: TENANT_OPERATIONAL
-- ==============================================================================
-- Tracks tenant-scoped Vision OCR rate chart extraction jobs safely without
-- storing raw image payloads, provider credentials, or permanent public URLs.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS rate_chart_ocr_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  center_id UUID NULL,
  created_by TEXT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  status VARCHAR(32) NOT NULL CHECK (status IN ('QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED')),
  stage VARCHAR(48) NOT NULL DEFAULT 'QUEUED',
  progress_percent INTEGER NOT NULL DEFAULT 0 CHECK (progress_percent >= 0 AND progress_percent <= 100),
  request_id VARCHAR(128) NOT NULL,
  worker_instance_id VARCHAR(128) NOT NULL,
  file_name VARCHAR(255) NULL,
  source_mime_type VARCHAR(64) NOT NULL,
  source_size_bytes INTEGER NOT NULL DEFAULT 0,
  source_width INTEGER NULL,
  source_height INTEGER NULL,
  selected_milk_category VARCHAR(16) NOT NULL,
  selected_axes_mode VARCHAR(32) NOT NULL,
  detected_milk_category VARCHAR(16) NULL,
  detected_axes_mode VARCHAR(32) NULL,
  preprocessing_duration_ms INTEGER NULL,
  provider_duration_ms INTEGER NULL,
  total_duration_ms INTEGER NULL,
  provider_http_status INTEGER NULL,
  timeout_layer VARCHAR(64) NULL,
  failure_layer VARCHAR(64) NULL,
  retry_count INTEGER NOT NULL DEFAULT 0,
  retryable BOOLEAN NOT NULL DEFAULT FALSE,
  error_code VARCHAR(80) NULL,
  error_message TEXT NULL,
  diagnostics JSONB NULL,
  result_payload JSONB NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ NULL,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_rate_chart_ocr_jobs_org_idempotency
  ON rate_chart_ocr_jobs (organization_id, idempotency_key);

CREATE INDEX IF NOT EXISTS idx_rate_chart_ocr_jobs_org_status_expires
  ON rate_chart_ocr_jobs (organization_id, status, expires_at);

ALTER TABLE rate_chart_ocr_jobs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON rate_chart_ocr_jobs FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON rate_chart_ocr_jobs TO authenticated;
GRANT ALL ON rate_chart_ocr_jobs TO service_role;

DROP POLICY IF EXISTS rls_rate_chart_ocr_jobs_tenant ON rate_chart_ocr_jobs;
CREATE POLICY rls_rate_chart_ocr_jobs_tenant ON rate_chart_ocr_jobs
  FOR ALL TO PUBLIC
  USING (
    organization_id = COALESCE(
      public.current_app_org_id(),
      NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    )
  )
  WITH CHECK (
    organization_id = COALESCE(
      public.current_app_org_id(),
      NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    )
  );
