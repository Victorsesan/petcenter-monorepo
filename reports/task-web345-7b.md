# Task 7b — Project 5: Pet-Match Request — Live-Chat Verification Design

- **Task:** Task 7b (from `WEB-PROJECTS-3-4-5-TASK-ASSIGNMENTS-1.md`)
- **Project:** Project 5 — Pet-Match Request feature (Project 5: Pet-Match Request)
- **Type:** Design specification only — the task's entire output is this document. No code is owed for Task 7b; the actual send-logic implementation is a follow-on task, not part of this one.
- **Status:** Design confirmed as buildable (direction confirmed by the CEO).

## Confirmed direction

Task 7b requires a visitor to already have an existing chat ID, and sending an automated match notification into the wrong person's chat thread would itself be a privacy failure. The confirmed direction is to route around that problem entirely: regardless of which notification preference the visitor selected (Task 7a's UI), the actual send path for a match is always a single-use, short-lived (roughly 15–30 minute) link emailed to the address the visitor originally submitted with their request. Clicking the link authenticates a *fresh* chat session pre-filled with the match context, rather than re-entering an old thread.

## Specification

### 1. Token generation and format

- Generate a token per link, using an unguessable, URL-safe random value (e.g. 32 bytes from a CSPRNG, base64url without padding).
- Token properties: single token per issuance; unique per link; never reused.
- The token is the only credential; it grants access to exactly one pre-authenticated chat-session handoff for exactly one visitor request.

### 2. TTL

- The link is valid for a short window: roughly 15–30 minutes from issuance.
- After the TTL expires, the link no longer authenticates; it must be treated as expired (no match, no chat session).

### 3. Single-use invalidation immediately after first click

- The link is single-use: the first (successful) click consumes the token immediately.
- Invalidation happens at click time (before/while establishing the fresh chat session), not on a timer: any later request with the same token must be rejected (404/410-style "expired or already used"), even within the TTL window.
- The consumed token must not be recoverable from the handoff flow; no replay of the same link is possible.

### 4. Rate-limiting on link issuance

- Link issuance must be rate-limited per visitor email (the address the visitor originally submitted with their request), so the mechanism cannot itself become a spam vector against the visitor's inbox.
- The limiter must fail closed on storage errors (reject issuance rather than allow unlimited), and must not depend on the live-chat system's own configuration.

### 5. Handoff flow

- The link points to a (future) endpoint that, given a valid, unexpired, unused token:
  1. authenticates a *fresh* chat session (new chat session, not an existing thread), and
  2. pre-fills the chat session with the pet-match context (the matched pet / pet-match request context from the visitor's request).
- The click must happen in the visitor's inbox recipient address; the link itself only carries the token.

## Open question (documented, not resolved)

- A "return to the visitor's actual existing chat thread" alternative was considered and explicitly NOT adopted: it would require binding chat IDs to a verified email at chat-*creation* time — a change to the live-chat system itself, bigger than this task's scope. This remains an open question for a possible future project.

## Scope boundary

This task is a narrow identity-verification fix for the match-notification path only. It does not touch the chat system's image-upload pipeline, message-timestamp reliability, or any broader chat infrastructure. If another project is waiting on a "messaging/security overhaul" before starting chat-image-moderation or chat-reliability work, that dependency is not this task.
