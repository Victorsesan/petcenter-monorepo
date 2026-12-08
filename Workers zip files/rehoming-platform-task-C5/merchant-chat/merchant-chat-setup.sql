-- merchant-chat-setup.sql
--
-- TASK-C5 START
-- Schema for the merchant<->visitor messaging system (MySQL / MariaDB).
-- New tables only; nothing here touches the admin support-chat's chat_* tables.
-- Run once. Every statement is IF NOT EXISTS so a re-run is harmless.
-- All timestamps are written by PHP in UTC (merchantChatNow()), so columns are
-- plain DATETIME with no DEFAULT CURRENT_TIMESTAMP behavior to depend on.

-- Session tokens. Only the SHA-256 HASH of a token is stored (never the raw
-- token), so a read-only leak of this table cannot be replayed.
CREATE TABLE IF NOT EXISTS merchant_chat_tokens (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  token_hash          CHAR(64)        NOT NULL,
  principal_type      ENUM('visitor','merchant') NOT NULL,
  principal_id        BIGINT UNSIGNED NOT NULL,
  issued_at           DATETIME        NOT NULL,
  last_seen_at        DATETIME        NOT NULL,
  expires_at          DATETIME        NOT NULL,   -- idle expiry, slides forward
  absolute_expires_at DATETIME        NOT NULL,   -- hard cap, never extended
  revoked_at          DATETIME        NULL,
  UNIQUE KEY uq_token_hash (token_hash),
  KEY idx_principal (principal_type, principal_id, revoked_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Append-only audit trail: token issue/invalidate, thread opened, sends, denials.
CREATE TABLE IF NOT EXISTS merchant_chat_audit_log (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  principal_type  ENUM('visitor','merchant') NOT NULL,
  principal_id    BIGINT UNSIGNED NOT NULL,
  action          VARCHAR(64)     NOT NULL,
  meta            TEXT            NULL,
  ip              VARCHAR(45)     NULL,
  created_at      DATETIME        NOT NULL,
  KEY idx_principal (principal_type, principal_id, created_at),
  KEY idx_action (action, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Sliding-window rate limits (sends per account, session requests per IP).
CREATE TABLE IF NOT EXISTS merchant_chat_rate_limits (
  rate_key      VARCHAR(120) NOT NULL PRIMARY KEY,
  attempts      INT          NOT NULL,
  window_start  DATETIME     NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- One conversation per merchant+visitor pair (the UNIQUE key enforces it and
-- is what makes two racing first-sends safe). status 'closed' is written by
-- Task E2 when a merchant account is suspended or deleted.
CREATE TABLE IF NOT EXISTS merchant_chat_threads (
  id                   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  merchant_id          BIGINT UNSIGNED NOT NULL,
  visitor_id           BIGINT UNSIGNED NOT NULL,
  pet_id               VARCHAR(64)  NULL,     -- listing the first enquiry came from
  pet_name             VARCHAR(120) NULL,
  pet_species          VARCHAR(60)  NULL,
  status               ENUM('active','closed') NOT NULL DEFAULT 'active',
  created_at           DATETIME     NOT NULL,
  last_activity_at     DATETIME     NOT NULL,
  unread_for_merchant  TINYINT(1)   NOT NULL DEFAULT 0,
  unread_for_visitor   TINYINT(1)   NOT NULL DEFAULT 0,
  UNIQUE KEY uq_pair (merchant_id, visitor_id),
  KEY idx_merchant_activity (merchant_id, last_activity_at),
  KEY idx_visitor_activity (visitor_id, last_activity_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Messages. from_type 'bot' is the merchant's configured auto-reply.
-- client_key + thread_id is the idempotency guard against double-sends.
-- media_path is internal only and is never returned by any endpoint.
CREATE TABLE IF NOT EXISTS merchant_chat_messages (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  thread_id   BIGINT UNSIGNED NOT NULL,
  from_type   ENUM('visitor','merchant','bot') NOT NULL,
  msg_type    ENUM('text','image') NOT NULL DEFAULT 'text',
  body        TEXT         NULL,
  media_path  VARCHAR(255) NULL,
  client_key  VARCHAR(64)  NULL,
  status      ENUM('sent','seen') NOT NULL DEFAULT 'sent',
  created_at  DATETIME     NOT NULL,
  deleted_at  DATETIME     NULL,
  UNIQUE KEY uq_client_key (thread_id, client_key),
  KEY idx_thread (thread_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Per-merchant bot-scenario messages (read/written via getMerchantBotMessage /
-- setMerchantBotMessage in merchant-chat-config.php).
CREATE TABLE IF NOT EXISTS merchant_chat_bot_settings (
  merchant_id  BIGINT UNSIGNED NOT NULL,
  scenario     VARCHAR(40)     NOT NULL,
  message      TEXT            NOT NULL,
  updated_at   DATETIME        NOT NULL,
  PRIMARY KEY (merchant_id, scenario)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- TASK-C5 END
