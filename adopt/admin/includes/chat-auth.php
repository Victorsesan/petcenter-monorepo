<?php
/**
 * includes/chat-auth.php
 *
 * Shared Contract — Session-Token Base Layer (Task 1) + PIN/Lock (Tasks 3/4/6)
 *
 * This file is the SINGLE SOURCE OF TRUTH for the following functions:
 *   - chatRequireSessionToken($chatId, $sessionToken)
 *   - chatIssueSessionToken($chatId, $ttlSeconds = 2592000)
 *   - chatVerifySessionToken($chatId, $sessionToken)
 *   - chatInvalidateAllSessionTokens($chatId)
 *   - chatLogAudit($principalId, $endpoint, $result)
 *
 * DO NOT DUPLICATE these functions in any other endpoint. Every endpoint
 * that needs session-token auth MUST require this file and call
 * chatRequireSessionToken() after confirming the chat_id exists.
 *
 * Token Storage:
 * - Tokens are stored as SHA-256 hashes (token_hash CHAR(64)) in
 *   chat_session_token table — the raw token is NEVER stored.
 * - principal_id = chat_threads.chat_id (VARCHAR(20))
 * - No revoked_at column: invalidate_all_tokens() DELETES rows outright.
 *   A row's mere unexpired existence IS its validity.
 *
 * Audit Logging:
 * - chatLogAudit() writes to chat_auth_audit_log for every
 *   issue/verify/invalidate call (and future auth-state changes).
 * - This is the source for Task 7's admin auth-state badge.
 */

// ============================================
// SESSION TOKEN FUNCTIONS (Shared Contract)
// ============================================

/**
 * Enforce a valid session token for the given chat_id.
 * Call this AFTER confirming the chat_id exists (so a bad chatId gets 404, not 401).
 *
 * @param string $chatId       The chat_id (e.g. 'PC-A1B2C3D4')
 * @param string $sessionToken The raw session token from query string or header
 * @throws Exits with 401 JSON response on failure
 */
function chatRequireSessionToken($chatId, $sessionToken) {
    if ($sessionToken === '') {
        http_response_code(401);
        die(json_encode(['success' => false, 'error' => 'Session token required']));
    }

    $db = chatDb();
    $tokenHash = hash('sha256', $sessionToken);

    $stmt = $db->prepare(
        "SELECT id FROM chat_session_token
         WHERE token_hash = ? AND principal_id = ? AND expires_at > NOW()
         LIMIT 1"
    );
    $stmt->execute([$tokenHash, $chatId]);

    if (!$stmt->fetch()) {
        chatLogAudit($chatId, 'verify_token', 'invalid_or_expired');
        http_response_code(401);
        die(json_encode(['success' => false, 'error' => 'Invalid or expired session token']));
    }

    chatLogAudit($chatId, 'verify_token', 'ok');
}

/**
 * Issue a new session token for the given chat_id.
 * Returns the RAW token (caller must return it to the client).
 * The hash is stored in the database.
 *
 * @param string $chatId       The chat_id (e.g. 'PC-A1B2C3D4')
 * @param int    $ttlSeconds   Token TTL in seconds (default 30 days)
 * @return string              The raw token (NOT the hash)
 */
function chatIssueSessionToken($chatId, $ttlSeconds = 2592000) {
    $db = chatDb();

    // Generate cryptographically secure random token
    $rawToken = bin2hex(random_bytes(32)); // 256 bits
    $tokenHash = hash('sha256', $rawToken);
    $expiresAt = date('Y-m-d H:i:s', time() + $ttlSeconds);

    $stmt = $db->prepare(
        "INSERT INTO chat_session_token (token_hash, principal_id, expires_at)
         VALUES (?, ?, ?)"
    );
    $stmt->execute([$tokenHash, $chatId, $expiresAt]);

    chatLogAudit($chatId, 'issue_token', 'ok');

    return $rawToken;
}

/**
 * Verify a session token without exiting (for endpoints that need boolean result).
 *
 * @param string $chatId       The chat_id
 * @param string $sessionToken The raw session token
 * @return bool                True if valid, false otherwise
 */
function chatVerifySessionToken($chatId, $sessionToken) {
    if ($sessionToken === '') {
        chatLogAudit($chatId, 'verify_token', 'missing');
        return false;
    }

    $db = chatDb();
    $tokenHash = hash('sha256', $sessionToken);

    $stmt = $db->prepare(
        "SELECT id FROM chat_session_token
         WHERE token_hash = ? AND principal_id = ? AND expires_at > NOW()
         LIMIT 1"
    );
    $stmt->execute([$tokenHash, $chatId]);

    $valid = (bool)$stmt->fetch();
    chatLogAudit($chatId, 'verify_token', $valid ? 'ok' : 'invalid_or_expired');

    return $valid;
}

/**
 * Invalidate ALL session tokens for a chat_id (logout everywhere).
 * Deletes rows outright — no soft revocation.
 *
 * @param string $chatId The chat_id
 * @return int           Number of tokens invalidated
 */
function chatInvalidateAllSessionTokens($chatId) {
    $db = chatDb();
    $stmt = $db->prepare("DELETE FROM chat_session_token WHERE principal_id = ?");
    $stmt->execute([$chatId]);
    $count = $stmt->rowCount();

    if ($count > 0) {
        chatLogAudit($chatId, 'invalidate_all_tokens', 'ok');
    }

    return $count;
}

// ============================================
// AUDIT LOGGING (Shared Contract)
// ============================================

/**
 * Log an authentication event to chat_auth_audit_log.
 * Called automatically by the functions above; can also be called
 * by other tasks for auth-state changes (pin_set, password_set, locked, etc.).
 *
 * @param string $principalId The chat_id (principal)
 * @param string $endpoint    Short endpoint name (e.g. 'verify_token', 'pin_set')
 * @param string $result      Outcome (e.g. 'ok', 'invalid_or_expired', 'missing')
 */
function chatLogAudit($principalId, $endpoint, $result) {
    $db = chatDb();
    $stmt = $db->prepare(
        "INSERT INTO chat_auth_audit_log (principal_id, endpoint, result)
         VALUES (?, ?, ?)"
    );
    $stmt->execute([$principalId, $endpoint, $result]);
}