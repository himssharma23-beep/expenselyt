-- Expense Lite AI - PostgreSQL schema
-- Apply with psql before starting the app in a fresh environment.

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL,
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  mobile TEXT,
  apple_user_id TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  avatar_url TEXT,
  currency_code TEXT,
  locale_code TEXT,
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  deleted_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS currency_code TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS locale_code TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS apple_user_id TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS created_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_username_key;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_email_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_active_unique ON users (lower(username)) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_active_unique ON users (lower(email)) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_apple_user_id_active_unique ON users (apple_user_id) WHERE apple_user_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS push_device_tokens (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expo_push_token TEXT NOT NULL,
  platform TEXT,
  device_name TEXT,
  app_version TEXT,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
ALTER TABLE push_device_tokens ADD COLUMN IF NOT EXISTS platform TEXT;
ALTER TABLE push_device_tokens ADD COLUMN IF NOT EXISTS device_name TEXT;
ALTER TABLE push_device_tokens ADD COLUMN IF NOT EXISTS app_version TEXT;
ALTER TABLE push_device_tokens ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE push_device_tokens ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE push_device_tokens ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS idx_push_device_tokens_token_unique ON push_device_tokens (expo_push_token);
CREATE INDEX IF NOT EXISTS idx_push_device_tokens_user_active ON push_device_tokens (user_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS email_notification_log (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notification_key TEXT NOT NULL,
  month_key TEXT,
  payload JSONB,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_email_notification_log_unique
  ON email_notification_log (user_id, notification_key, COALESCE(month_key, ''));

CREATE TABLE IF NOT EXISTS user_notification_preferences (
  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  push_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE user_notification_preferences ADD COLUMN IF NOT EXISTS push_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE user_notification_preferences ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE user_notification_preferences ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE user_notification_preferences ADD COLUMN IF NOT EXISTS type_prefs JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE user_notification_preferences ADD COLUMN IF NOT EXISTS daily_reminder_time TEXT NOT NULL DEFAULT '21:00';
ALTER TABLE user_notification_preferences ADD COLUMN IF NOT EXISTS quiet_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE user_notification_preferences ADD COLUMN IF NOT EXISTS quiet_from TEXT NOT NULL DEFAULT '23:00';
ALTER TABLE user_notification_preferences ADD COLUMN IF NOT EXISTS quiet_to TEXT NOT NULL DEFAULT '07:00';
ALTER TABLE user_notification_preferences ADD COLUMN IF NOT EXISTS time_zone TEXT;

CREATE TABLE IF NOT EXISTS public_site_metrics (
  metric_key TEXT PRIMARY KEY,
  metric_value BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_notifications (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  dedupe_key TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  target_screen TEXT,
  target_params JSONB,
  data JSONB,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  pushed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS type TEXT;
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS dedupe_key TEXT;
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS title TEXT;
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS body TEXT;
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS target_screen TEXT;
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS target_params JSONB;
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS data JSONB;
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS is_read BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS pushed_at TIMESTAMPTZ;
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS dismissed_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_user_notifications_user_created ON user_notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_notifications_unread ON user_notifications (user_id, is_read, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_notifications_dedupe
  ON user_notifications (user_id, type, COALESCE(dedupe_key, ''));

CREATE TABLE IF NOT EXISTS notification_templates (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  image_url TEXT,
  redirect_url TEXT,
  notification_type TEXT NOT NULL DEFAULT 'general',
  priority TEXT NOT NULL DEFAULT 'normal',
  payload_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_notification_templates_active ON notification_templates (is_active, created_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS notification_campaigns (
  id BIGSERIAL PRIMARY KEY,
  template_id BIGINT REFERENCES notification_templates(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  image_url TEXT,
  redirect_url TEXT,
  notification_type TEXT NOT NULL DEFAULT 'general',
  priority TEXT NOT NULL DEFAULT 'normal',
  status TEXT NOT NULL DEFAULT 'draft',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  send_mode TEXT NOT NULL DEFAULT 'immediate',
  recurrence_type TEXT NOT NULL DEFAULT 'none',
  recurrence_interval INTEGER NOT NULL DEFAULT 1,
  schedule_date TEXT,
  schedule_time TEXT,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  scheduled_for TIMESTAMPTZ,
  start_date TEXT,
  end_date TEXT,
  expiry_at TIMESTAMPTZ,
  target_mode TEXT NOT NULL DEFAULT 'all',
  target_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  payload_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  total_recipients INTEGER NOT NULL DEFAULT 0,
  pending_count INTEGER NOT NULL DEFAULT 0,
  sent_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  retry_count INTEGER NOT NULL DEFAULT 0,
  last_sent_at TIMESTAMPTZ,
  last_processed_at TIMESTAMPTZ,
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_notification_campaigns_status ON notification_campaigns (status, is_active, scheduled_for) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_notification_campaigns_created ON notification_campaigns (created_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS notification_schedules (
  id BIGSERIAL PRIMARY KEY,
  notification_id BIGINT NOT NULL REFERENCES notification_campaigns(id) ON DELETE CASCADE,
  run_at TIMESTAMPTZ NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  recurrence_type TEXT NOT NULL DEFAULT 'none',
  recurrence_interval INTEGER NOT NULL DEFAULT 1,
  start_date TEXT,
  end_date TEXT,
  schedule_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending',
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_notification_schedules_due ON notification_schedules (status, run_at) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS notification_recipients (
  id BIGSERIAL PRIMARY KEY,
  notification_id BIGINT NOT NULL REFERENCES notification_campaigns(id) ON DELETE CASCADE,
  schedule_id BIGINT REFERENCES notification_schedules(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  targeting_reason TEXT,
  payload_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending',
  device_count INTEGER NOT NULL DEFAULT 0,
  success_device_count INTEGER NOT NULL DEFAULT 0,
  failed_device_count INTEGER NOT NULL DEFAULT 0,
  retry_count INTEGER NOT NULL DEFAULT 0,
  next_retry_at TIMESTAMPTZ,
  last_error TEXT,
  queued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  failed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  UNIQUE (notification_id, schedule_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_notification_recipients_status ON notification_recipients (status, next_retry_at, created_at) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_notification_recipients_user ON notification_recipients (user_id, created_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS notification_delivery_logs (
  id BIGSERIAL PRIMARY KEY,
  notification_id BIGINT NOT NULL REFERENCES notification_campaigns(id) ON DELETE CASCADE,
  schedule_id BIGINT REFERENCES notification_schedules(id) ON DELETE CASCADE,
  recipient_id BIGINT REFERENCES notification_recipients(id) ON DELETE CASCADE,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  device_token_id BIGINT REFERENCES push_device_tokens(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  provider_message_id TEXT,
  status TEXT NOT NULL,
  attempt_no INTEGER NOT NULL DEFAULT 1,
  error_message TEXT,
  response_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notification_delivery_logs_notification ON notification_delivery_logs (notification_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notification_delivery_logs_status ON notification_delivery_logs (status, created_at DESC);

CREATE TABLE IF NOT EXISTS notification_topic_memberships (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  channel TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_notification_topic_memberships_unique_active
  ON notification_topic_memberships (user_id, lower(topic), lower(COALESCE(channel, '')))
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS portal_access_logs (
  id BIGSERIAL PRIMARY KEY,
  portal_type TEXT NOT NULL,
  access_kind TEXT NOT NULL,
  tenant_id BIGINT,
  member_id BIGINT,
  owner_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  session_id TEXT,
  display_name TEXT,
  phone_number TEXT,
  unit_label TEXT,
  property_type TEXT,
  location_label TEXT,
  ip_address TEXT,
  user_agent TEXT,
  logged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_portal_access_logs_logged_at ON portal_access_logs (logged_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_portal_access_logs_portal_kind ON portal_access_logs (portal_type, access_kind, logged_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_portal_access_logs_owner ON portal_access_logs (owner_user_id, logged_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_portal_access_logs_tenant ON portal_access_logs (tenant_id, logged_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_portal_access_logs_member ON portal_access_logs (member_id, logged_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS admin_action_audit (
  id BIGSERIAL PRIMARY KEY,
  admin_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action_method TEXT NOT NULL,
  action_path TEXT NOT NULL,
  action_status INTEGER NOT NULL DEFAULT 200,
  target_hint TEXT DEFAULT '',
  request_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_admin_action_audit_admin_user_id ON admin_action_audit (admin_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_action_audit_created_at ON admin_action_audit (created_at DESC);

CREATE TABLE IF NOT EXISTS expenses (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_name TEXT NOT NULL,
  category TEXT,
  amount NUMERIC(14,2) NOT NULL,
  purchase_date DATE NOT NULL,
  is_extra BOOLEAN NOT NULL DEFAULT FALSE,
  bank_account_id BIGINT,
  source TEXT,
  source_id BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_expenses_user ON expenses(user_id);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(purchase_date);

CREATE TABLE IF NOT EXISTS friends (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  linked_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE friends ADD COLUMN IF NOT EXISTS linked_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_friends_user ON friends(user_id);
CREATE INDEX IF NOT EXISTS idx_friends_linked_user ON friends(linked_user_id);
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM friends
    WHERE linked_user_id IS NOT NULL
      AND deleted_at IS NULL
    GROUP BY linked_user_id
    HAVING COUNT(*) > 1
  ) THEN
    EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS idx_friends_linked_user_unique_active ON friends(linked_user_id) WHERE linked_user_id IS NOT NULL AND deleted_at IS NULL';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS loan_transactions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id BIGINT NOT NULL REFERENCES friends(id) ON DELETE CASCADE,
  txn_date DATE NOT NULL,
  details TEXT NOT NULL,
  paid NUMERIC(14,2) NOT NULL DEFAULT 0,
  received NUMERIC(14,2) NOT NULL DEFAULT 0,
  source TEXT,
  source_id BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_loan_friend ON loan_transactions(friend_id);
CREATE INDEX IF NOT EXISTS idx_loan_user ON loan_transactions(user_id);

CREATE TABLE IF NOT EXISTS divide_groups (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  divide_date DATE NOT NULL,
  details TEXT NOT NULL,
  paid_by TEXT NOT NULL,
  total_amount NUMERIC(14,2) NOT NULL,
  heading TEXT,
  session_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS divide_splits (
  id BIGSERIAL PRIMARY KEY,
  group_id BIGINT NOT NULL REFERENCES divide_groups(id) ON DELETE CASCADE,
  friend_id BIGINT NOT NULL REFERENCES friends(id) ON DELETE CASCADE,
  friend_name TEXT NOT NULL,
  share_amount NUMERIC(14,2) NOT NULL,
  is_paid BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS divide_group_shares (
  id BIGSERIAL PRIMARY KEY,
  group_id BIGINT NOT NULL REFERENCES divide_groups(id) ON DELETE CASCADE,
  owner_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id BIGINT NOT NULL REFERENCES friends(id) ON DELETE CASCADE,
  target_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  shared_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  owner_hidden_at TIMESTAMPTZ,
  target_hidden_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (group_id, target_user_id)
);
CREATE INDEX IF NOT EXISTS idx_divide_group_shares_owner ON divide_group_shares(owner_user_id, friend_id);
CREATE INDEX IF NOT EXISTS idx_divide_group_shares_target ON divide_group_shares(target_user_id);

CREATE TABLE IF NOT EXISTS live_split_friends (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  linked_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  deleted_by BIGINT REFERENCES users(id) ON DELETE SET NULL
);
ALTER TABLE live_split_friends ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE live_split_friends ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE live_split_friends ADD COLUMN IF NOT EXISTS created_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE live_split_friends ADD COLUMN IF NOT EXISTS updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE live_split_friends ADD COLUMN IF NOT EXISTS deleted_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_live_split_friends_user ON live_split_friends(user_id);
CREATE INDEX IF NOT EXISTS idx_live_split_friends_linked_user ON live_split_friends(linked_user_id);
DO $$
BEGIN
  EXECUTE 'DROP INDEX IF EXISTS idx_live_split_friends_linked_user_unique_active';
  EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS idx_live_split_friends_user_linked_unique_active ON live_split_friends(user_id, linked_user_id) WHERE linked_user_id IS NOT NULL AND deleted_at IS NULL';
END $$;

CREATE TABLE IF NOT EXISTS live_split_invites (
  id BIGSERIAL PRIMARY KEY,
  inviter_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  invite_token TEXT,
  target_email TEXT,
  target_phone TEXT,
  target_name TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  accepted_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  responded_at TIMESTAMPTZ
);
ALTER TABLE live_split_invites ADD COLUMN IF NOT EXISTS invite_token TEXT;
CREATE INDEX IF NOT EXISTS idx_live_split_invites_inviter ON live_split_invites(inviter_user_id, status);
CREATE INDEX IF NOT EXISTS idx_live_split_invites_target_user ON live_split_invites(target_user_id, status);
CREATE INDEX IF NOT EXISTS idx_live_split_invites_target_email ON live_split_invites(lower(target_email), status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_live_split_invites_token_unique ON live_split_invites(invite_token) WHERE invite_token IS NOT NULL;

CREATE TABLE IF NOT EXISTS live_split_groups (
  currency_code TEXT,
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  divide_date DATE NOT NULL,
  details TEXT NOT NULL,
  paid_by TEXT NOT NULL,
  total_amount NUMERIC(14,2) NOT NULL,
  heading TEXT,
  session_id TEXT,
  owner_added_to_expense BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS payment_manager_workbooks (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_key TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  document JSONB NOT NULL,
  posting_links JSONB NOT NULL DEFAULT '{}',
  posted_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id,client_key)
);
CREATE TABLE IF NOT EXISTS payment_manager_workbook_payments (
  id BIGSERIAL PRIMARY KEY,
  workbook_id BIGINT NOT NULL REFERENCES payment_manager_workbooks(id) ON DELETE CASCADE,
  expense_key TEXT NOT NULL,
  UNIQUE(workbook_id,expense_key)
);
ALTER TABLE live_split_groups ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE live_split_groups ADD COLUMN IF NOT EXISTS updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE live_split_groups ADD COLUMN IF NOT EXISTS split_mode TEXT NOT NULL DEFAULT 'equal';
ALTER TABLE live_split_groups ADD COLUMN IF NOT EXISTS owner_added_to_expense BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS live_split_splits (
  id BIGSERIAL PRIMARY KEY,
  group_id BIGINT NOT NULL REFERENCES live_split_groups(id) ON DELETE CASCADE,
  friend_id BIGINT NOT NULL REFERENCES live_split_friends(id) ON DELETE CASCADE,
  friend_name TEXT NOT NULL,
  share_amount NUMERIC(14,2) NOT NULL,
  is_paid BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS live_split_group_shares (
  id BIGSERIAL PRIMARY KEY,
  group_id BIGINT NOT NULL REFERENCES live_split_groups(id) ON DELETE CASCADE,
  owner_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id BIGINT NOT NULL REFERENCES live_split_friends(id) ON DELETE CASCADE,
  target_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  shared_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  added_to_expense BOOLEAN NOT NULL DEFAULT FALSE,
  owner_hidden_at TIMESTAMPTZ,
  target_hidden_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (group_id, target_user_id)
);
ALTER TABLE live_split_group_shares ADD COLUMN IF NOT EXISTS added_to_expense BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_live_split_group_shares_owner ON live_split_group_shares(owner_user_id, friend_id);
CREATE INDEX IF NOT EXISTS idx_live_split_group_shares_target ON live_split_group_shares(target_user_id);

CREATE TABLE IF NOT EXISTS live_split_group_activity (
  id BIGSERIAL PRIMARY KEY,
  group_id BIGINT NOT NULL,
  actor_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  summary TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_live_split_group_activity_group ON live_split_group_activity(group_id, created_at DESC);

CREATE TABLE IF NOT EXISTS live_split_friend_activity (
  id BIGSERIAL PRIMARY KEY,
  owner_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id BIGINT NOT NULL REFERENCES live_split_friends(id) ON DELETE CASCADE,
  group_id BIGINT,
  actor_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  summary TEXT,
  expense_details TEXT,
  divide_date DATE,
  total_amount NUMERIC(14,2),
  friend_name_snapshot TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_live_split_friend_activity_friend ON live_split_friend_activity(owner_user_id, friend_id, created_at DESC);

CREATE TABLE IF NOT EXISTS live_split_trips (
  currency_code TEXT,
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE,
  status TEXT NOT NULL DEFAULT 'active',
  show_add_to_expense_option BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_live_split_trips_user ON live_split_trips(user_id, status, start_date DESC);
ALTER TABLE live_split_trips ADD COLUMN IF NOT EXISTS show_add_to_expense_option BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS live_split_trip_members (
  id BIGSERIAL PRIMARY KEY,
  trip_id BIGINT NOT NULL REFERENCES live_split_trips(id) ON DELETE CASCADE,
  friend_id BIGINT REFERENCES live_split_friends(id) ON DELETE SET NULL,
  member_name TEXT NOT NULL,
  target_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  permission TEXT NOT NULL DEFAULT 'edit',
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_live_split_trip_members_trip ON live_split_trip_members(trip_id);
CREATE INDEX IF NOT EXISTS idx_live_split_trip_members_target_user ON live_split_trip_members(target_user_id);

ALTER TABLE live_split_groups ADD COLUMN IF NOT EXISTS trip_id BIGINT REFERENCES live_split_trips(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_live_split_groups_trip ON live_split_groups(trip_id, divide_date DESC);

CREATE TABLE IF NOT EXISTS trips (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_trips_user ON trips(user_id);
ALTER TABLE trips ADD COLUMN IF NOT EXISTS destination TEXT;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS category TEXT;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS transport_mode TEXT;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS show_payment_mode BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS total_distance NUMERIC(14,2);
ALTER TABLE trips ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
UPDATE trips SET destination = name WHERE destination IS NULL;

CREATE TABLE IF NOT EXISTS trip_members (
  id BIGSERIAL PRIMARY KEY,
  trip_id BIGINT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  friend_id BIGINT,
  member_name TEXT NOT NULL,
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  linked_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  permission TEXT NOT NULL DEFAULT 'edit'
);

CREATE TABLE IF NOT EXISTS trip_expenses (
  id BIGSERIAL PRIMARY KEY,
  trip_id BIGINT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  paid_by_key TEXT NOT NULL,
  paid_by_name TEXT NOT NULL,
  details TEXT NOT NULL,
  amount NUMERIC(14,2) NOT NULL,
  expense_date DATE NOT NULL,
  split_mode TEXT NOT NULL DEFAULT 'equal',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE trip_expenses ADD COLUMN IF NOT EXISTS expense_type TEXT;
ALTER TABLE trip_expenses ADD COLUMN IF NOT EXISTS quantity NUMERIC(14,2);
ALTER TABLE trip_expenses ADD COLUMN IF NOT EXISTS unit_price NUMERIC(14,2);
ALTER TABLE trip_expenses ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE trip_expenses ADD COLUMN IF NOT EXISTS original_currency_code TEXT;
ALTER TABLE trip_expenses ADD COLUMN IF NOT EXISTS original_amount NUMERIC(14,2);
ALTER TABLE trip_expenses ADD COLUMN IF NOT EXISTS conversion_rate NUMERIC(14,6);
ALTER TABLE trip_expenses ADD COLUMN IF NOT EXISTS split_values JSONB;
ALTER TABLE trip_expenses ADD COLUMN IF NOT EXISTS bank_account_id BIGINT;
ALTER TABLE trip_expenses ADD COLUMN IF NOT EXISTS card_id BIGINT;
ALTER TABLE trip_expenses ADD COLUMN IF NOT EXISTS card_discount_pct NUMERIC(8,2) NOT NULL DEFAULT 0;
ALTER TABLE trip_expenses ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE TABLE IF NOT EXISTS currency_rates (
  currency_code TEXT PRIMARY KEY,
  rate_to_inr NUMERIC(14,6) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO currency_rates (currency_code, rate_to_inr, is_active)
VALUES ('INR', 1, TRUE)
ON CONFLICT (currency_code) DO NOTHING;
UPDATE trip_expenses
SET expense_type = COALESCE(expense_type, 'Other')
WHERE expense_type IS NULL;

CREATE TABLE IF NOT EXISTS trip_expense_splits (
  id BIGSERIAL PRIMARY KEY,
  expense_id BIGINT NOT NULL REFERENCES trip_expenses(id) ON DELETE CASCADE,
  member_key TEXT NOT NULL,
  member_name TEXT NOT NULL,
  share_amount NUMERIC(14,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS trip_itinerary_items (
  id BIGSERIAL PRIMARY KEY,
  trip_id BIGINT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  itinerary_date DATE NOT NULL,
  start_time TIME,
  end_time TIME,
  location TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_trip_itinerary_items_trip_date
  ON trip_itinerary_items(trip_id, itinerary_date, start_time, id);

CREATE TABLE IF NOT EXISTS emi_records (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  principal NUMERIC(14,2) NOT NULL,
  annual_rate NUMERIC(8,4) NOT NULL,
  tenure_months INTEGER NOT NULL,
  monthly_emi NUMERIC(14,2) NOT NULL,
  total_interest NUMERIC(14,2) NOT NULL,
  gst_rate NUMERIC(8,4) NOT NULL DEFAULT 0,
  total_gst NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(14,2) NOT NULL,
  grand_total NUMERIC(14,2) NOT NULL,
  tag TEXT,
  status TEXT NOT NULL DEFAULT 'saved',
  start_date DATE,
  planner_advance_month INTEGER NOT NULL DEFAULT 0,
  credit_card_id BIGINT,
  gst_month_offset INTEGER NOT NULL DEFAULT 0,
  cc_processing_charge NUMERIC(14,2),
  cc_processing_gst_pct NUMERIC(8,4),
  upfront_charge NUMERIC(14,2),
  expenses_added BOOLEAN NOT NULL DEFAULT FALSE,
  for_friend BOOLEAN NOT NULL DEFAULT FALSE,
  friend_name TEXT,
  friend_phone TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE emi_records ADD COLUMN IF NOT EXISTS friend_phone TEXT;
CREATE INDEX IF NOT EXISTS idx_emi_user ON emi_records(user_id);

CREATE TABLE IF NOT EXISTS emi_installments (
  id BIGSERIAL PRIMARY KEY,
  emi_id BIGINT NOT NULL REFERENCES emi_records(id) ON DELETE CASCADE,
  installment_no INTEGER NOT NULL,
  due_date DATE NOT NULL,
  principal_component NUMERIC(14,2) NOT NULL,
  interest_component NUMERIC(14,2) NOT NULL,
  gst_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  emi_amount NUMERIC(14,2) NOT NULL,
  paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  paid_date DATE,
  notes TEXT,
  bank_account_id BIGINT
);
CREATE INDEX IF NOT EXISTS idx_emi_inst ON emi_installments(emi_id);
CREATE TABLE IF NOT EXISTS emi_friend_splits (
  emi_id BIGINT PRIMARY KEY REFERENCES emi_records(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id),
  group_id BIGINT NOT NULL REFERENCES live_split_groups(id) ON DELETE CASCADE,
  total_amount NUMERIC(14,2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bank_accounts (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bank_name TEXT NOT NULL,
  account_name TEXT,
  account_type TEXT NOT NULL DEFAULT 'savings',
  balance NUMERIC(14,2) NOT NULL DEFAULT 0,
  min_balance NUMERIC(14,2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bank_user ON bank_accounts(user_id);

CREATE TABLE IF NOT EXISTS bank_account_history (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bank_account_id BIGINT NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
  related_bank_account_id BIGINT REFERENCES bank_accounts(id) ON DELETE SET NULL,
  entry_type TEXT NOT NULL,
  direction TEXT NOT NULL,
  amount NUMERIC(14,2) NOT NULL,
  balance_before NUMERIC(14,2) NOT NULL DEFAULT 0,
  balance_after NUMERIC(14,2) NOT NULL DEFAULT 0,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bank_account_history_user_bank_created
  ON bank_account_history(user_id, bank_account_id, created_at DESC);

-- One signed bank movement for each source entry and paying user.
CREATE TABLE IF NOT EXISTS source_bank_payments (
  source TEXT NOT NULL,
  source_id BIGINT NOT NULL,
  user_id BIGINT NOT NULL REFERENCES users(id),
  bank_account_id BIGINT REFERENCES bank_accounts(id),
  amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  history_id BIGINT,
  PRIMARY KEY (source, source_id, user_id)
);

CREATE TABLE IF NOT EXISTS default_payments (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  amount NUMERIC(14,2) NOT NULL,
  due_day INTEGER NOT NULL DEFAULT 1,
  interval_months INTEGER NOT NULL DEFAULT 1,
  start_month TEXT,
  category TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  bank_account_id BIGINT,
  auto_detect_bank BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_defpay_user ON default_payments(user_id);

CREATE TABLE IF NOT EXISTS monthly_payments (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  default_payment_id BIGINT,
  recurring_entry_id BIGINT,
  daily_tracker_id BIGINT,
  tracker_source_month TEXT,
  month TEXT NOT NULL,
  name TEXT NOT NULL,
  amount NUMERIC(14,2) NOT NULL,
  due_date DATE,
  paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  paid_date DATE,
  status TEXT NOT NULL DEFAULT 'pending',
  notes TEXT,
  bank_account_id BIGINT,
  is_skipped BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_monpay_user ON monthly_payments(user_id);
CREATE INDEX IF NOT EXISTS idx_monpay_month ON monthly_payments(month);

CREATE TABLE IF NOT EXISTS credit_cards (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bank_name TEXT NOT NULL,
  card_name TEXT NOT NULL,
  last4 TEXT NOT NULL,
  expiry_month INTEGER,
  expiry_year INTEGER,
  bill_gen_day INTEGER NOT NULL DEFAULT 1,
  due_days INTEGER NOT NULL DEFAULT 20,
  default_discount_pct NUMERIC(8,4) NOT NULL DEFAULT 0,
  credit_limit NUMERIC(14,2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cc_user ON credit_cards(user_id);

CREATE TABLE IF NOT EXISTS cc_cycles (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id BIGINT NOT NULL REFERENCES credit_cards(id) ON DELETE CASCADE,
  cycle_start DATE NOT NULL,
  cycle_end DATE NOT NULL,
  due_date DATE,
  total_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_discount NUMERIC(14,2) NOT NULL DEFAULT 0,
  net_payable NUMERIC(14,2) NOT NULL DEFAULT 0,
  paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  paid_date DATE,
  status TEXT NOT NULL DEFAULT 'open',
  manual_total_override BOOLEAN NOT NULL DEFAULT FALSE,
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE cc_cycles ADD COLUMN IF NOT EXISTS bill_match_result JSONB;
ALTER TABLE cc_cycles ADD COLUMN IF NOT EXISTS bill_match_verified_at TIMESTAMPTZ;
ALTER TABLE cc_cycles ADD COLUMN IF NOT EXISTS bill_match_file_name TEXT;
ALTER TABLE cc_cycles ADD COLUMN IF NOT EXISTS bill_match_provider TEXT;
CREATE INDEX IF NOT EXISTS idx_cc_cycles_card ON cc_cycles(card_id);
WITH ranked_cycles AS (
  SELECT
    id,
    FIRST_VALUE(id) OVER (
      PARTITION BY user_id, card_id, cycle_start, cycle_end
      ORDER BY id ASC
    ) AS keep_id,
    ROW_NUMBER() OVER (
      PARTITION BY user_id, card_id, cycle_start, cycle_end
      ORDER BY id ASC
    ) AS rn
  FROM cc_cycles
),
duplicate_cycles AS (
  SELECT id, keep_id
  FROM ranked_cycles
  WHERE rn > 1
)
UPDATE cc_txns t
SET cycle_id = d.keep_id
FROM duplicate_cycles d
WHERE t.cycle_id = d.id;
WITH ranked_cycles AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY user_id, card_id, cycle_start, cycle_end
      ORDER BY id ASC
    ) AS rn
  FROM cc_cycles
)
DELETE FROM cc_cycles c
USING ranked_cycles r
WHERE c.id = r.id
  AND r.rn > 1;
UPDATE cc_cycles cy
SET total_amount = COALESCE(src.total_amount, 0),
    total_discount = COALESCE(src.total_discount, 0),
    net_payable = COALESCE(src.net_payable, 0)
FROM (
  SELECT
    cycle_id,
    COALESCE(SUM(amount), 0) AS total_amount,
    COALESCE(SUM(discount_amount), 0) AS total_discount,
    COALESCE(SUM(net_amount), 0) AS net_payable
  FROM cc_txns
  WHERE cycle_id IS NOT NULL
  GROUP BY cycle_id
) src
WHERE cy.id = src.cycle_id
  AND cy.manual_total_override = FALSE;
UPDATE cc_cycles
SET total_amount = 0,
    total_discount = 0,
    net_payable = 0
WHERE manual_total_override = FALSE
  AND id NOT IN (
    SELECT DISTINCT cycle_id
    FROM cc_txns
    WHERE cycle_id IS NOT NULL
  );
CREATE UNIQUE INDEX IF NOT EXISTS idx_cc_cycles_unique_period
  ON cc_cycles (user_id, card_id, cycle_start, cycle_end);

CREATE TABLE IF NOT EXISTS cc_txns (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id BIGINT NOT NULL REFERENCES credit_cards(id) ON DELETE CASCADE,
  cycle_id BIGINT,
  txn_date DATE NOT NULL,
  description TEXT NOT NULL,
  amount NUMERIC(14,2) NOT NULL,
  discount_pct NUMERIC(8,4) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  net_amount NUMERIC(14,2) NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  source_id BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cc_txns_card ON cc_txns(card_id);
CREATE INDEX IF NOT EXISTS idx_cc_txns_cycle ON cc_txns(cycle_id);

CREATE TABLE IF NOT EXISTS daily_trackers (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'unit',
  price_per_unit NUMERIC(14,2) NOT NULL,
  default_qty NUMERIC(14,3) NOT NULL DEFAULT 1,
  auto_add_to_expense BOOLEAN NOT NULL DEFAULT FALSE,
  expense_bank_account_id BIGINT,
  expense_category TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS daily_tracker_prices (
  id BIGSERIAL PRIMARY KEY,
  tracker_id BIGINT NOT NULL REFERENCES daily_trackers(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  effective_from DATE NOT NULL,
  price_per_unit NUMERIC(14,2) NOT NULL,
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(tracker_id, effective_from)
);
CREATE INDEX IF NOT EXISTS idx_daily_tracker_prices_lookup ON daily_tracker_prices(tracker_id, effective_from DESC);

CREATE TABLE IF NOT EXISTS daily_entries (
  id BIGSERIAL PRIMARY KEY,
  tracker_id BIGINT NOT NULL REFERENCES daily_trackers(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entry_date DATE NOT NULL,
  quantity NUMERIC(14,3) NOT NULL,
  amount NUMERIC(14,2) NOT NULL,
  is_auto BOOLEAN NOT NULL DEFAULT TRUE,
  added_to_expense BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(tracker_id, entry_date)
);
CREATE INDEX IF NOT EXISTS idx_daily_entries_tracker ON daily_entries(tracker_id, entry_date);
ALTER TABLE daily_tracker_prices ADD COLUMN IF NOT EXISTS settings JSONB;
ALTER TABLE daily_entries ADD COLUMN IF NOT EXISTS tracker_settings JSONB;

CREATE TABLE IF NOT EXISTS habit_trackers (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  default_value SMALLINT NOT NULL DEFAULT 0 CHECK (default_value IN (0, 1)),
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS habit_entries (
  id BIGSERIAL PRIMARY KEY,
  tracker_id BIGINT NOT NULL REFERENCES habit_trackers(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entry_date DATE NOT NULL,
  entry_value SMALLINT NOT NULL DEFAULT 0 CHECK (entry_value IN (0, 1)),
  is_auto BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(tracker_id, entry_date)
);
CREATE INDEX IF NOT EXISTS idx_habit_entries_tracker ON habit_entries(tracker_id, entry_date);

CREATE TABLE IF NOT EXISTS recurring_entries (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  description TEXT NOT NULL,
  amount NUMERIC(14,2) NOT NULL,
  interval_months INTEGER NOT NULL DEFAULT 1,
  start_month TEXT,
  due_day INTEGER NOT NULL DEFAULT 1,
  card_id BIGINT,
  bank_account_id BIGINT,
  school_kid_id BIGINT,
  expense_category TEXT,
  discount_pct NUMERIC(8,4) NOT NULL DEFAULT 0,
  also_expense BOOLEAN NOT NULL DEFAULT FALSE,
  is_extra BOOLEAN NOT NULL DEFAULT FALSE,
  reminder_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  reminder_days_before INTEGER NOT NULL DEFAULT 0,
  reminder_frequency TEXT NOT NULL DEFAULT 'once',
  reminder_silent BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_applied TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expense_buckets (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  start_date DATE,
  end_date DATE,
  is_tax_saver BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_expense_buckets_user ON expense_buckets(user_id, is_active, created_at DESC);

CREATE TABLE IF NOT EXISTS expense_bucket_entries (
  id BIGSERIAL PRIMARY KEY,
  bucket_id BIGINT NOT NULL REFERENCES expense_buckets(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  entry_type TEXT,
  entry_date DATE NOT NULL,
  amount NUMERIC(14,2) NOT NULL,
  is_template BOOLEAN NOT NULL DEFAULT FALSE,
  is_auto_generated BOOLEAN NOT NULL DEFAULT FALSE,
  auto_add_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  auto_add_frequency TEXT NOT NULL DEFAULT 'none',
  auto_add_day INTEGER,
  reminder_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  reminder_days_before INTEGER NOT NULL DEFAULT 0,
  reminder_frequency TEXT NOT NULL DEFAULT 'once',
  reminder_silent BOOLEAN NOT NULL DEFAULT FALSE,
  source_template_id BIGINT REFERENCES expense_bucket_entries(id) ON DELETE CASCADE,
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_expense_bucket_entries_bucket ON expense_bucket_entries(bucket_id, entry_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_expense_bucket_entries_template ON expense_bucket_entries(bucket_id, is_template, auto_add_enabled);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_expense_bucket_generated_entry
  ON expense_bucket_entries(source_template_id, entry_date)
  WHERE source_template_id IS NOT NULL AND is_template = FALSE;

CREATE TABLE IF NOT EXISTS expense_bucket_entry_skips (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bucket_id BIGINT NOT NULL REFERENCES expense_buckets(id) ON DELETE CASCADE,
  source_template_id BIGINT NOT NULL REFERENCES expense_bucket_entries(id) ON DELETE CASCADE,
  entry_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (source_template_id, entry_date)
);
CREATE INDEX IF NOT EXISTS idx_expense_bucket_entry_skips_template
  ON expense_bucket_entry_skips(source_template_id, entry_date);

CREATE TABLE IF NOT EXISTS fixed_deposits (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  person_name TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  fd_number TEXT NOT NULL,
  interest_rate NUMERIC(8,2) NOT NULL DEFAULT 0,
  tenure_months INTEGER,
  tenure_years INTEGER NOT NULL DEFAULT 0,
  tenure_extra_months INTEGER NOT NULL DEFAULT 0,
  tenure_days INTEGER NOT NULL DEFAULT 0,
  deposit_date DATE NOT NULL,
  maturity_date DATE NOT NULL,
  amount_deposited NUMERIC(14,2) NOT NULL DEFAULT 0,
  maturity_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  interest_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  notify_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  email_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  reminder_days_before INTEGER NOT NULL DEFAULT 0,
  reminder_frequency TEXT NOT NULL DEFAULT 'once',
  reminder_silent BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_fixed_deposits_user ON fixed_deposits(user_id, maturity_date ASC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fixed_deposits_person ON fixed_deposits(user_id, person_name, maturity_date ASC);

CREATE TABLE IF NOT EXISTS trip_invites (
  id BIGSERIAL PRIMARY KEY,
  trip_id BIGINT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  member_id BIGINT NOT NULL,
  created_by BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token TEXT UNIQUE NOT NULL,
  expires_at DATE,
  accepted_by BIGINT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS share_links (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token TEXT UNIQUE NOT NULL,
  link_type TEXT NOT NULL DEFAULT 'friends',
  filters TEXT,
  expires_at DATE,
  view_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS plans (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  price_monthly NUMERIC(14,2) NOT NULL DEFAULT 0,
  price_yearly NUMERIC(14,2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_free BOOLEAN NOT NULL DEFAULT FALSE,
  auto_assign_on_signup BOOLEAN NOT NULL DEFAULT FALSE,
  allow_live_split_friend_delete BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS plan_pages (
  id BIGSERIAL PRIMARY KEY,
  plan_id BIGINT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  page_key TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_subscriptions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id BIGINT NOT NULL REFERENCES plans(id),
  billing_cycle TEXT NOT NULL DEFAULT 'monthly',
  start_date DATE NOT NULL,
  end_date DATE,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS otps (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  otp_code TEXT NOT NULL,
  purpose TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'email',
  expires_at TIMESTAMPTZ NOT NULL,
  used BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS password_resets (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token TEXT UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_lookup_usage (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  usage_date DATE NOT NULL,
  query_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, usage_date)
);

CREATE TABLE IF NOT EXISTS ai_query_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  normalized_question TEXT,
  detected_intent TEXT,
  answer_type TEXT NOT NULL DEFAULT 'structured_rule',
  was_fallback BOOLEAN NOT NULL DEFAULT FALSE,
  response_preview TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_training_examples (
  id BIGSERIAL PRIMARY KEY,
  normalized_question TEXT NOT NULL UNIQUE,
  original_question TEXT,
  detected_intent TEXT,
  ideal_answer TEXT NOT NULL,
  notes TEXT,
  training_payload JSONB,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  deleted_at TIMESTAMPTZ
);

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'expenses',
    'friends',
    'loan_transactions',
    'divide_groups',
    'divide_splits',
    'live_split_friends',
    'live_split_trips',
    'live_split_trip_members',
    'live_split_groups',
    'live_split_splits',
    'live_split_group_shares',
    'trips',
    'trip_members',
    'trip_expenses',
    'trip_expense_splits',
    'emi_records',
    'emi_installments',
    'bank_accounts',
    'default_payments',
    'monthly_payments',
    'credit_cards',
    'cc_cycles',
    'cc_txns',
    'daily_trackers',
    'daily_tracker_prices',
    'daily_entries',
    'habit_trackers',
    'habit_entries',
    'recurring_entries',
    'trip_invites',
    'share_links',
    'plans',
    'plan_pages',
    'user_subscriptions',
    'otps',
    'password_resets',
    'ai_lookup_usage',
    'ai_query_logs',
    'ai_training_examples'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS created_by BIGINT REFERENCES users(id) ON DELETE SET NULL', tbl);
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL', tbl);
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS deleted_by BIGINT REFERENCES users(id) ON DELETE SET NULL', tbl);
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()', tbl);
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ', tbl);
  END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS idx_users_deleted_at ON users(deleted_at);
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS bank_account_id BIGINT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS category TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS subcategory TEXT;
CREATE TABLE IF NOT EXISTS expense_categories (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  icon TEXT,
  is_global BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS expense_subcategories (
  id BIGSERIAL PRIMARY KEY,
  category_id BIGINT NOT NULL REFERENCES expense_categories(id) ON DELETE CASCADE,
  user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_expense_categories_visible ON expense_categories(user_id, is_global, deleted_at);
CREATE INDEX IF NOT EXISTS idx_expense_subcategories_category ON expense_subcategories(category_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_ai_query_logs_user_created_at ON ai_query_logs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_query_logs_intent_created_at ON ai_query_logs(detected_intent, created_at DESC);
ALTER TABLE ai_query_logs ADD COLUMN IF NOT EXISTS hidden_by_user_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_ai_training_examples_active ON ai_training_examples(is_active, updated_at DESC);
ALTER TABLE daily_trackers ADD COLUMN IF NOT EXISTS expense_category TEXT;
ALTER TABLE recurring_entries ADD COLUMN IF NOT EXISTS expense_category TEXT;
ALTER TABLE recurring_entries ADD COLUMN IF NOT EXISTS school_kid_id BIGINT;
ALTER TABLE recurring_entries ADD COLUMN IF NOT EXISTS due_day INTEGER NOT NULL DEFAULT 1;
ALTER TABLE recurring_entries ADD COLUMN IF NOT EXISTS reminder_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE recurring_entries ADD COLUMN IF NOT EXISTS reminder_days_before INTEGER NOT NULL DEFAULT 0;
ALTER TABLE recurring_entries ADD COLUMN IF NOT EXISTS reminder_frequency TEXT NOT NULL DEFAULT 'once';
ALTER TABLE recurring_entries ADD COLUMN IF NOT EXISTS reminder_silent BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE recurring_entries
SET due_day = 1
WHERE due_day IS NULL OR due_day < 1 OR due_day > 28;
UPDATE recurring_entries
SET reminder_days_before = 0
WHERE reminder_days_before IS NULL OR reminder_days_before < 0;
UPDATE recurring_entries
SET reminder_frequency = 'once'
WHERE reminder_frequency IS NULL OR reminder_frequency NOT IN ('once', 'daily', 'weekly');
ALTER TABLE friends ADD COLUMN IF NOT EXISTS linked_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE loan_transactions ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE loan_transactions ADD COLUMN IF NOT EXISTS source_id BIGINT;
ALTER TABLE loan_transactions ADD COLUMN IF NOT EXISTS created_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE loan_transactions ADD COLUMN IF NOT EXISTS updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE loan_transactions ADD COLUMN IF NOT EXISTS deleted_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE loan_transactions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE loan_transactions ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_loan_source ON loan_transactions(user_id, source, source_id);
ALTER TABLE recurring_entries ADD COLUMN IF NOT EXISTS bank_account_id BIGINT;
ALTER TABLE daily_trackers ADD COLUMN IF NOT EXISTS auto_add_to_expense BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE daily_trackers ADD COLUMN IF NOT EXISTS expense_bank_account_id BIGINT;
ALTER TABLE emi_installments ADD COLUMN IF NOT EXISTS bank_account_id BIGINT;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS ai_query_limit INTEGER NOT NULL DEFAULT -1;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS ai_lookup_mode TEXT NOT NULL DEFAULT 'both';
ALTER TABLE plans ADD COLUMN IF NOT EXISTS allow_live_split_friend_delete BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS live_split_nudge_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS live_split_nudge_limit INTEGER NOT NULL DEFAULT 0;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS live_split_nudge_limit_period TEXT NOT NULL DEFAULT 'day';
ALTER TABLE plans ADD COLUMN IF NOT EXISTS live_split_nudge_same_friend_daily_limit INTEGER NOT NULL DEFAULT 1;
UPDATE plans
SET ai_lookup_mode = 'both'
WHERE ai_lookup_mode IS NULL OR ai_lookup_mode NOT IN ('none', 'offline', 'online', 'both');
ALTER TABLE plans ADD COLUMN IF NOT EXISTS voice_ai_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS voice_ai_limit INTEGER NOT NULL DEFAULT 0;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS voice_ai_limit_period TEXT NOT NULL DEFAULT 'day';
UPDATE plans
SET voice_ai_limit_period = 'day'
WHERE voice_ai_limit_period IS NULL OR voice_ai_limit_period NOT IN ('day', 'week', 'month', 'year');
UPDATE plans
SET live_split_nudge_limit_period = 'day'
WHERE live_split_nudge_limit_period IS NULL OR live_split_nudge_limit_period NOT IN ('day', 'week', 'month', 'year');
UPDATE plans
SET live_split_nudge_same_friend_daily_limit = 1
WHERE live_split_nudge_same_friend_daily_limit IS NULL OR live_split_nudge_same_friend_daily_limit = 0;

CREATE TABLE IF NOT EXISTS voice_ai_usage (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  feature_key TEXT NOT NULL DEFAULT 'expense_voice',
  source_mode TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_voice_ai_usage_user_created ON voice_ai_usage (user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS live_split_nudge_usage (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id BIGINT REFERENCES friends(id) ON DELETE SET NULL,
  direction TEXT NOT NULL DEFAULT 'they_owe_me',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_live_split_nudge_usage_user_created ON live_split_nudge_usage (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS societies (
  bank_details JSONB NOT NULL DEFAULT '{}'::jsonb,
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  location TEXT,
  start_month TEXT,
  map_layout_key TEXT,
  map_floor_plots_json TEXT,
  show_shops_in_map BOOLEAN NOT NULL DEFAULT TRUE,
  pdf_shops_mode TEXT NOT NULL DEFAULT 'individual',
  pdf_shops_summary_text TEXT,
  show_map_in_portal BOOLEAN NOT NULL DEFAULT TRUE,
  show_elections_in_portal BOOLEAN NOT NULL DEFAULT TRUE,
  show_expense_attachments_in_portal BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, name)
);
CREATE INDEX IF NOT EXISTS idx_societies_user_id ON societies(user_id);

CREATE TABLE IF NOT EXISTS society_members (
  id BIGSERIAL PRIMARY KEY,
  society_id BIGINT NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  member_name TEXT NOT NULL,
  phone_number TEXT,
  phone_numbers TEXT[] NOT NULL DEFAULT '{}',
  unit_label TEXT NOT NULL,
  property_type TEXT NOT NULL DEFAULT 'home',
  monthly_due NUMERIC(12,2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_society_members_society_id ON society_members(society_id);

CREATE TABLE IF NOT EXISTS society_functions (
  id BIGSERIAL PRIMARY KEY,
  society_id BIGINT NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  function_name TEXT NOT NULL,
  function_date DATE NOT NULL,
  estimated_budget NUMERIC(12,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'planned',
  image_path TEXT,
  image_name TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_society_functions_society_id ON society_functions(society_id, function_date DESC);

CREATE TABLE IF NOT EXISTS society_function_expenses (
  id BIGSERIAL PRIMARY KEY,
  society_id BIGINT NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  function_id BIGINT NOT NULL REFERENCES society_functions(id) ON DELETE CASCADE,
  expense_date DATE NOT NULL,
  title TEXT NOT NULL,
  category TEXT,
  amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  notes TEXT,
  attachment_path TEXT,
  attachment_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_society_function_expenses_function_id ON society_function_expenses(function_id, expense_date DESC);

CREATE TABLE IF NOT EXISTS society_function_contributors (
  id BIGSERIAL PRIMARY KEY,
  society_id BIGINT NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  function_id BIGINT NOT NULL REFERENCES society_functions(id) ON DELETE CASCADE,
  member_id BIGINT NOT NULL REFERENCES society_members(id) ON DELETE CASCADE,
  amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  contributed_on DATE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE society_function_contributors ALTER COLUMN member_id DROP NOT NULL;
ALTER TABLE society_function_contributors ADD COLUMN IF NOT EXISTS outside_name TEXT;
ALTER TABLE society_function_contributors ADD COLUMN IF NOT EXISTS outside_phone TEXT;
ALTER TABLE society_functions ADD COLUMN IF NOT EXISTS bank_accounts TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE society_function_expenses ADD COLUMN IF NOT EXISTS bank_name TEXT;
ALTER TABLE society_function_contributors ADD COLUMN IF NOT EXISTS bank_name TEXT;
CREATE INDEX IF NOT EXISTS idx_society_function_contributors_function_id ON society_function_contributors(function_id, contributed_on DESC);

-- Colour theme each user picked in Profile › Appearance (Forest when no row).
CREATE TABLE IF NOT EXISTS user_ui_prefs (
  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  theme TEXT NOT NULL DEFAULT 'forest',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
