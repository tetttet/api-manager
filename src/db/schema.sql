CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TABLE IF NOT EXISTS workspaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id TEXT NOT NULL,
  name TEXT NOT NULL,
  business_type TEXT NOT NULL DEFAULT 'individual' CHECK (business_type IN ('individual', 'company')),
  source TEXT NOT NULL DEFAULT 'other',
  profile JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS knowledge_bases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id TEXT NOT NULL,
  workspace_id UUID,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE knowledge_bases
  ADD COLUMN IF NOT EXISTS account_id TEXT;

UPDATE knowledge_bases
SET account_id = 'legacy'
WHERE account_id IS NULL;

ALTER TABLE knowledge_bases
  ALTER COLUMN account_id SET NOT NULL;

CREATE TABLE IF NOT EXISTS knowledge_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  knowledge_base_id UUID NOT NULL REFERENCES knowledge_bases(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('website', 'document', 'table', 'text')),
  name TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('extra high', 'high', 'medium', 'low')),
  status TEXT NOT NULL CHECK (status IN ('ready', 'uploading', 'failed')),
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  cloudinary_public_id TEXT,
  cloudinary_url TEXT,
  cloudinary_resource_type TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT one_source_per_type_per_knowledge_base UNIQUE (knowledge_base_id, type)
);

CREATE TABLE IF NOT EXISTS knowledge_tables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id TEXT NOT NULL,
  workspace_id UUID,
  name TEXT NOT NULL,
  source_file_name TEXT NOT NULL,
  source_file_size BIGINT NOT NULL DEFAULT 0,
  source_mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  sheet_name TEXT NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  group_by_column_id TEXT,
  columns JSONB NOT NULL DEFAULT '[]'::jsonb,
  rows JSONB NOT NULL DEFAULT '[]'::jsonb,
  cloudinary_public_id TEXT,
  cloudinary_url TEXT,
  cloudinary_resource_type TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS agents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id TEXT NOT NULL,
  workspace_id UUID,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT 'Custom assistant',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  messages INTEGER NOT NULL DEFAULT 0 CHECK (messages >= 0),
  errors INTEGER NOT NULL DEFAULT 0 CHECK (errors >= 0),
  message_progress NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (message_progress >= 0 AND message_progress <= 100),
  error_progress NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (error_progress >= 0 AND error_progress <= 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS agent_connection_states (
  agent_id UUID PRIMARY KEY REFERENCES agents(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL,
  workspace_id UUID,
  state JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS agent_channel_integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id TEXT NOT NULL,
  workspace_id UUID NOT NULL,
  agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  channel_type TEXT NOT NULL CHECK (channel_type IN ('telegram')),
  status TEXT NOT NULL CHECK (status IN ('connected')),
  encrypted_access_token TEXT NOT NULL,
  access_token_iv TEXT NOT NULL,
  access_token_auth_tag TEXT NOT NULL,
  external_bot_id TEXT,
  bot_username TEXT,
  bot_display_name TEXT,
  webhook_status TEXT NOT NULL DEFAULT 'not_configured' CHECK (webhook_status IN ('not_configured', 'pending', 'registered', 'failed')),
  webhook_url TEXT,
  webhook_secret_token_hash TEXT,
  webhook_registered_at TIMESTAMPTZ,
  webhook_last_error TEXT,
  webhook_last_error_at TIMESTAMPTZ,
  last_update_received_at TIMESTAMPTZ,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  connected_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT one_agent_channel_integration_per_channel UNIQUE (agent_id, channel_type)
);

CREATE TABLE IF NOT EXISTS telegram_updates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id TEXT NOT NULL,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  integration_id UUID NOT NULL REFERENCES agent_channel_integrations(id) ON DELETE CASCADE,
  telegram_update_id BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'processed', 'ignored')),
  raw_update JSONB NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  CONSTRAINT one_telegram_update_per_integration UNIQUE (integration_id, telegram_update_id)
);

CREATE TABLE IF NOT EXISTS agent_channel_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id TEXT NOT NULL,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  integration_id UUID NOT NULL REFERENCES agent_channel_integrations(id) ON DELETE CASCADE,
  channel_type TEXT NOT NULL CHECK (channel_type IN ('telegram')),
  external_contact_id TEXT NOT NULL,
  display_name TEXT,
  username TEXT,
  first_name TEXT,
  last_name TEXT,
  language_code TEXT,
  profile JSONB NOT NULL DEFAULT '{}'::jsonb,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT one_channel_contact_per_external_id UNIQUE (integration_id, external_contact_id)
);

CREATE TABLE IF NOT EXISTS agent_channel_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id TEXT NOT NULL,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  integration_id UUID NOT NULL REFERENCES agent_channel_integrations(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES agent_channel_contacts(id) ON DELETE SET NULL,
  channel_type TEXT NOT NULL CHECK (channel_type IN ('telegram')),
  external_conversation_id TEXT NOT NULL,
  conversation_type TEXT NOT NULL DEFAULT 'private',
  title TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_message_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT one_channel_conversation_per_external_id UNIQUE (integration_id, external_conversation_id)
);

CREATE TABLE IF NOT EXISTS agent_channel_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id TEXT NOT NULL,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  integration_id UUID NOT NULL REFERENCES agent_channel_integrations(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES agent_channel_contacts(id) ON DELETE SET NULL,
  conversation_id UUID NOT NULL REFERENCES agent_channel_conversations(id) ON DELETE CASCADE,
  channel_type TEXT NOT NULL CHECK (channel_type IN ('telegram')),
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  external_message_id TEXT NOT NULL,
  external_update_id BIGINT,
  message_type TEXT NOT NULL DEFAULT 'unknown',
  text TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT one_channel_message_per_external_id UNIQUE (conversation_id, direction, external_message_id)
);

CREATE TABLE IF NOT EXISTS agent_conversation_memory_topics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id TEXT NOT NULL,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  integration_id UUID NOT NULL REFERENCES agent_channel_integrations(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES agent_channel_conversations(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'General',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'archived')),
  summary TEXT NOT NULL DEFAULT '',
  important_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  message_count INTEGER NOT NULL DEFAULT 0 CHECK (message_count >= 0),
  token_count_estimate INTEGER NOT NULL DEFAULT 0 CHECK (token_count_estimate >= 0),
  last_message_id UUID REFERENCES agent_channel_messages(id) ON DELETE SET NULL,
  last_message_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id TEXT NOT NULL,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  agent_id UUID REFERENCES agents(id) ON DELETE SET NULL,
  integration_id UUID REFERENCES agent_channel_integrations(id) ON DELETE SET NULL,
  conversation_id UUID REFERENCES agent_channel_conversations(id) ON DELETE SET NULL,
  inbound_message_id UUID REFERENCES agent_channel_messages(id) ON DELETE SET NULL,
  outbound_message_id UUID REFERENCES agent_channel_messages(id) ON DELETE SET NULL,
  memory_topic_id UUID REFERENCES agent_conversation_memory_topics(id) ON DELETE SET NULL,
  run_type TEXT NOT NULL CHECK (run_type IN ('telegram_reply', 'memory_update')),
  provider TEXT NOT NULL DEFAULT 'groq',
  model TEXT,
  status TEXT NOT NULL CHECK (status IN ('started', 'succeeded', 'failed', 'skipped')),
  job_id TEXT,
  completion_id TEXT,
  prompt_tokens INTEGER CHECK (prompt_tokens IS NULL OR prompt_tokens >= 0),
  completion_tokens INTEGER CHECK (completion_tokens IS NULL OR completion_tokens >= 0),
  total_tokens INTEGER CHECK (total_tokens IS NULL OR total_tokens >= 0),
  prompt_tokens_estimate INTEGER NOT NULL DEFAULT 0 CHECK (prompt_tokens_estimate >= 0),
  completion_tokens_estimate INTEGER NOT NULL DEFAULT 0 CHECK (completion_tokens_estimate >= 0),
  total_tokens_estimate INTEGER NOT NULL DEFAULT 0 CHECK (total_tokens_estimate >= 0),
  max_prompt_tokens INTEGER NOT NULL DEFAULT 0 CHECK (max_prompt_tokens >= 0),
  max_completion_tokens INTEGER NOT NULL DEFAULT 0 CHECK (max_completion_tokens >= 0),
  knowledge_source_count INTEGER NOT NULL DEFAULT 0 CHECK (knowledge_source_count >= 0),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  error TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE agent_channel_integrations
  ADD COLUMN IF NOT EXISTS webhook_status TEXT NOT NULL DEFAULT 'not_configured';

ALTER TABLE agent_channel_integrations
  ADD COLUMN IF NOT EXISTS webhook_url TEXT;

ALTER TABLE agent_channel_integrations
  ADD COLUMN IF NOT EXISTS webhook_secret_token_hash TEXT;

ALTER TABLE agent_channel_integrations
  ADD COLUMN IF NOT EXISTS webhook_registered_at TIMESTAMPTZ;

ALTER TABLE agent_channel_integrations
  ADD COLUMN IF NOT EXISTS webhook_last_error TEXT;

ALTER TABLE agent_channel_integrations
  ADD COLUMN IF NOT EXISTS webhook_last_error_at TIMESTAMPTZ;

ALTER TABLE agent_channel_integrations
  ADD COLUMN IF NOT EXISTS last_update_received_at TIMESTAMPTZ;

ALTER TABLE knowledge_tables
  ADD COLUMN IF NOT EXISTS account_id TEXT;

UPDATE knowledge_tables
SET account_id = 'legacy'
WHERE account_id IS NULL;

ALTER TABLE knowledge_tables
  ALTER COLUMN account_id SET NOT NULL;

ALTER TABLE knowledge_bases
  ADD COLUMN IF NOT EXISTS workspace_id UUID;

ALTER TABLE knowledge_tables
  ADD COLUMN IF NOT EXISTS workspace_id UUID;

ALTER TABLE agents
  ADD COLUMN IF NOT EXISTS workspace_id UUID;

ALTER TABLE agent_connection_states
  ADD COLUMN IF NOT EXISTS workspace_id UUID;

WITH legacy_accounts AS (
  SELECT DISTINCT account_id FROM knowledge_bases
  UNION
  SELECT DISTINCT account_id FROM knowledge_tables
  UNION
  SELECT DISTINCT account_id FROM agents
  UNION
  SELECT DISTINCT account_id FROM agent_connection_states
)
INSERT INTO workspaces (account_id, name, business_type, source, profile)
SELECT
  account_id,
  'Default Workspace',
  'individual',
  'legacy_import',
  '{"importedFrom":"legacy_account"}'::jsonb
FROM legacy_accounts
WHERE account_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM workspaces
    WHERE workspaces.account_id = legacy_accounts.account_id
  );

UPDATE knowledge_bases
SET workspace_id = first_workspace.id
FROM (
  SELECT DISTINCT ON (account_id) id, account_id
  FROM workspaces
  ORDER BY account_id, created_at ASC
) AS first_workspace
WHERE knowledge_bases.workspace_id IS NULL
  AND knowledge_bases.account_id = first_workspace.account_id;

UPDATE knowledge_tables
SET workspace_id = first_workspace.id
FROM (
  SELECT DISTINCT ON (account_id) id, account_id
  FROM workspaces
  ORDER BY account_id, created_at ASC
) AS first_workspace
WHERE knowledge_tables.workspace_id IS NULL
  AND knowledge_tables.account_id = first_workspace.account_id;

UPDATE agents
SET workspace_id = first_workspace.id
FROM (
  SELECT DISTINCT ON (account_id) id, account_id
  FROM workspaces
  ORDER BY account_id, created_at ASC
) AS first_workspace
WHERE agents.workspace_id IS NULL
  AND agents.account_id = first_workspace.account_id;

UPDATE agent_connection_states
SET workspace_id = agents.workspace_id
FROM agents
WHERE agent_connection_states.workspace_id IS NULL
  AND agent_connection_states.agent_id = agents.id;

UPDATE agent_connection_states
SET workspace_id = first_workspace.id
FROM (
  SELECT DISTINCT ON (account_id) id, account_id
  FROM workspaces
  ORDER BY account_id, created_at ASC
) AS first_workspace
WHERE agent_connection_states.workspace_id IS NULL
  AND agent_connection_states.account_id = first_workspace.account_id;

UPDATE agent_connection_states
SET state = jsonb_set(
  state,
  '{channelApiSettings,telegram,fields}',
  '{}'::jsonb,
  true
)
WHERE jsonb_typeof(state #> '{channelApiSettings,telegram,fields}') = 'object';

ALTER TABLE knowledge_bases
  ALTER COLUMN workspace_id SET NOT NULL;

ALTER TABLE knowledge_tables
  ALTER COLUMN workspace_id SET NOT NULL;

ALTER TABLE agents
  ALTER COLUMN workspace_id SET NOT NULL;

ALTER TABLE agent_connection_states
  ALTER COLUMN workspace_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'knowledge_bases_workspace_id_fkey'
  ) THEN
    ALTER TABLE knowledge_bases
      ADD CONSTRAINT knowledge_bases_workspace_id_fkey
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'knowledge_tables_workspace_id_fkey'
  ) THEN
    ALTER TABLE knowledge_tables
      ADD CONSTRAINT knowledge_tables_workspace_id_fkey
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'agents_workspace_id_fkey'
  ) THEN
    ALTER TABLE agents
      ADD CONSTRAINT agents_workspace_id_fkey
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'agent_connection_states_workspace_id_fkey'
  ) THEN
    ALTER TABLE agent_connection_states
      ADD CONSTRAINT agent_connection_states_workspace_id_fkey
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'agent_channel_integrations_workspace_id_fkey'
  ) THEN
    ALTER TABLE agent_channel_integrations
      ADD CONSTRAINT agent_channel_integrations_workspace_id_fkey
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'agent_channel_integrations_webhook_status_check'
  ) THEN
    ALTER TABLE agent_channel_integrations
      ADD CONSTRAINT agent_channel_integrations_webhook_status_check
      CHECK (webhook_status IN ('not_configured', 'pending', 'registered', 'failed'));
  END IF;
END;
$$;

DROP INDEX IF EXISTS one_knowledge_table_total;
DROP INDEX IF EXISTS one_knowledge_base_total;
DROP INDEX IF EXISTS one_knowledge_base_per_account;
DROP INDEX IF EXISTS one_knowledge_table_per_account;
DROP INDEX IF EXISTS one_agent_per_account;

CREATE INDEX IF NOT EXISTS workspaces_account_id_idx
  ON workspaces (account_id);

CREATE INDEX IF NOT EXISTS knowledge_bases_account_workspace_idx
  ON knowledge_bases (account_id, workspace_id);

CREATE INDEX IF NOT EXISTS knowledge_tables_account_workspace_idx
  ON knowledge_tables (account_id, workspace_id);

CREATE INDEX IF NOT EXISTS agents_account_workspace_idx
  ON agents (account_id, workspace_id);

CREATE INDEX IF NOT EXISTS agent_connection_states_account_id_idx
  ON agent_connection_states (account_id);

CREATE INDEX IF NOT EXISTS agent_connection_states_workspace_id_idx
  ON agent_connection_states (workspace_id);

CREATE INDEX IF NOT EXISTS agent_channel_integrations_workspace_agent_idx
  ON agent_channel_integrations (workspace_id, agent_id);

CREATE INDEX IF NOT EXISTS agent_channel_integrations_account_workspace_agent_idx
  ON agent_channel_integrations (account_id, workspace_id, agent_id);

CREATE INDEX IF NOT EXISTS telegram_updates_integration_update_idx
  ON telegram_updates (integration_id, telegram_update_id);

CREATE INDEX IF NOT EXISTS telegram_updates_account_workspace_agent_idx
  ON telegram_updates (account_id, workspace_id, agent_id);

CREATE INDEX IF NOT EXISTS agent_channel_contacts_integration_external_idx
  ON agent_channel_contacts (integration_id, external_contact_id);

CREATE INDEX IF NOT EXISTS agent_channel_conversations_integration_external_idx
  ON agent_channel_conversations (integration_id, external_conversation_id);

CREATE INDEX IF NOT EXISTS agent_channel_messages_conversation_created_idx
  ON agent_channel_messages (conversation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS agent_channel_messages_agent_created_idx
  ON agent_channel_messages (account_id, workspace_id, agent_id, created_at DESC);

CREATE INDEX IF NOT EXISTS agent_conversation_memory_topics_conversation_idx
  ON agent_conversation_memory_topics (conversation_id, updated_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS one_open_memory_topic_per_conversation
  ON agent_conversation_memory_topics (conversation_id)
  WHERE status = 'open';

CREATE INDEX IF NOT EXISTS agent_conversation_memory_topics_agent_updated_idx
  ON agent_conversation_memory_topics (account_id, workspace_id, agent_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS ai_runs_workspace_created_idx
  ON ai_runs (account_id, workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ai_runs_conversation_created_idx
  ON ai_runs (conversation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ai_runs_status_created_idx
  ON ai_runs (status, created_at DESC);

DROP TRIGGER IF EXISTS set_workspaces_updated_at ON workspaces;
CREATE TRIGGER set_workspaces_updated_at
BEFORE UPDATE ON workspaces
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS set_knowledge_bases_updated_at ON knowledge_bases;
CREATE TRIGGER set_knowledge_bases_updated_at
BEFORE UPDATE ON knowledge_bases
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS set_knowledge_sources_updated_at ON knowledge_sources;
CREATE TRIGGER set_knowledge_sources_updated_at
BEFORE UPDATE ON knowledge_sources
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS set_knowledge_tables_updated_at ON knowledge_tables;
CREATE TRIGGER set_knowledge_tables_updated_at
BEFORE UPDATE ON knowledge_tables
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS set_agents_updated_at ON agents;
CREATE TRIGGER set_agents_updated_at
BEFORE UPDATE ON agents
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS set_agent_connection_states_updated_at ON agent_connection_states;
CREATE TRIGGER set_agent_connection_states_updated_at
BEFORE UPDATE ON agent_connection_states
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS set_agent_channel_integrations_updated_at ON agent_channel_integrations;
CREATE TRIGGER set_agent_channel_integrations_updated_at
BEFORE UPDATE ON agent_channel_integrations
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS set_agent_channel_contacts_updated_at ON agent_channel_contacts;
CREATE TRIGGER set_agent_channel_contacts_updated_at
BEFORE UPDATE ON agent_channel_contacts
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS set_agent_channel_conversations_updated_at ON agent_channel_conversations;
CREATE TRIGGER set_agent_channel_conversations_updated_at
BEFORE UPDATE ON agent_channel_conversations
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS set_agent_conversation_memory_topics_updated_at ON agent_conversation_memory_topics;
CREATE TRIGGER set_agent_conversation_memory_topics_updated_at
BEFORE UPDATE ON agent_conversation_memory_topics
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS set_ai_runs_updated_at ON ai_runs;
CREATE TRIGGER set_ai_runs_updated_at
BEFORE UPDATE ON ai_runs
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
