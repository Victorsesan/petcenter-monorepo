# Chat widget issues: PIN, password, dropdowns, sheet and more

Prepared for Victor, 26 December 2026. Analysis only: no code was changed.

## Summary

The PIN and password features do not work end to end. From the options sheet a PIN cannot be set, “Forgot your password?” always fails, saving a password ends the user’s own session, and a locked chat cannot be unlocked. There are also security gaps in the server code. Issues 1 to 5 are the ones you raised (5 is the collapsed-tab item from the earlier work). Issues 6 onward are new.

| Priority | Issues |
| --- | --- |
| Critical | 1, 3, 6, 7, 8, 9, 10 |
| High | 2, 4, 11, 12, 13 |
| Medium and low | 5, 14, 15, 16, 17 |

Evidence labels: **Reproduced** means seen in an emulated phone browser with mocked server replies. **Code** means found by reading the source; the PHP was not run.

## Second pass: live backend and database (26 December 2026)

The PHP was run against a real MariaDB database, and your widget file was driven in an emulated phone browser connected to it. Still no code changed. The original text is kept; each original issue now has a **Second pass** note, and issues 18 to 45 are new (numbers 19 and 28 are not used). The “PHP was not run” and database limits stated in the first pass no longer apply.

| Priority | New issues |
| --- | --- |
| Critical | 21, 22 |
| High | 18, 20, 23, 24, 25, 26, 27, 29, 30, 32, 33 |
| Medium | 31, 34, 35, 36, 37, 38, 39, 40, 41 |
| Low | 42, 43, 44, 45 |

**Third pass:** Part D adds issues 46 to 64. High: 46 to 52. Medium: 53 to 59. Low: 60 to 64. Fix 46 (microphone) and 49 (email abuse) along with the access holes.

## Part A: issues you raised

### 1. The PIN flow does not match what you intended

**What you intend.** The user opens a chat, then sets a PIN in the options sheet, like a WhatsApp chat lock. Only after that does the start screen or a reopen ask for it, and only to enter it, never to create it.

**What happens now**

- The start screen offers “Set up or enter a PIN” with a confirm field, so creating and entering are mixed in one place.
- If both fields are blank, a warning stops the first submit. The PIN is optional, but the “Continue without a PIN” button is nearly invisible (light grey on pale pink), so it looks mandatory. **Reproduced**
- On a chat that already exists without a PIN, a PIN typed on the start screen is silently ignored. The server saves it only for brand-new chats, so the user believes the chat is protected when it is not. **Code** (chat-start.php)
- The options sheet “PIN Protection” section opens **empty**. The widget never sends the chat ID, so the server answers “Invalid request”. Set, change and remove all have the same omission. This is why you found nowhere to set a PIN. **Reproduced** (chat-widget.js, loadPinStatus and renderPinPanel)
- Even with the chat ID added, set, change and remove return a new session token that the widget discards. The chat would then lose its session. **Code**
- PIN and password rows appear in the sheet even when no chat is open.
- “Lock this conversation” sits outside the PIN section, so it shows while PIN Protection is closed. PIN and password also share one lock icon.

**Where this came from.** The written task assignment (Task 3) says the PIN is “entered from the prechat form immediately after email and chat ID”, with a warning if declined. The workers followed that text. It differs from what you describe now, so the requirement needs correcting as well as the code.

**Expected behaviour to build**

- Start screen: no PIN fields, no setup link, no warning.
- Options sheet, open chat only: set, change and remove the PIN, plus the lock and its timing.
- Returning to a PIN-protected chat: show one “Enter your PIN” screen with a “Forgot PIN?” link. The server already replies that a PIN is required, so this screen can be driven by that reply.

> **Second pass:** Confirmed. With the chat ID added to the request by the test, **Set PIN** saved the PIN and showed “PIN set successfully”, then the widget's next request got 401 because it kept the old token. The panel stayed in “set” mode. A PIN typed on the start screen for an existing chat created no `chat_auth` row.

> **Decision:** On a new sign-in the emailed code comes first, then the PIN screen if the chat has one (see Decisions).

### 2. Dropdowns cannot be scrolled

The shared dropdown list is capped at 320px with hidden overflow (.pcw-dropdown-list). The language list is 741px tall with 14 languages, and the panel around it clips it further, so most languages cannot be reached from the sheet. **Reproduced**

The same list style is used by the other dropdowns, including those on the start screen, so check each one. Device lists and PIN fields also sit in fixed-height panels with hidden overflow (220px for PIN, 420px for password) and can be cut off.

**Expected.** Every dropdown has its own vertical scroll. Scrolling it, including reaching its top or bottom, must not move or close the sheet or scroll the page.

> **Second pass:** Confirmed. The language list shows 320px of 741px, inside a panel showing 154px of 364px. The start-screen PIN panel shows 160px of 178px. The same fixed-height pattern also hides the lock delay buttons completely (issue 18). The change-PIN panel was not clipped in this test (185px of 185px).

### 3. Password protection: why it exists, whether it is needed, how well it works

**Why it exists.** It was Task 5a of a “Live Chat Security and Session Overhaul”. Before that, email or chat ID alone reopened a conversation. The plan added a session token, then optional protection: a PIN (Task 3), a password (5a), a device list (5b) and password reset (6). The assignment says every chat needs the option of a password.

**Is it necessary?** Protection against someone who knows the user’s email is necessary (see issue 6). A second secret type is not. A PIN with server-side delays, plus email recovery, covers your WhatsApp-style goal. **Recommendation: drop the password tier and give the PIN a “Forgot PIN” flow.** This is your decision. If you remove it, decide what happens to anyone who already set a password, and do not leave the PIN without recovery.

**Was it well implemented?** No.

- **Forgot password always fails.** The widget sends email, but the server requires recoveryContact. The user sees “chatId and recoveryContact are required”. **Reproduced**
- The link is on the start screen even though no password field is there, and it shows to users who never set one. That is the confusion in your screenshot.
- Saving a password revokes all session tokens and returns no new one. The widget keeps the dead token, so the open chat stops being authorised. No success message is shown. “Revoke All Remembered Devices” does the same. **Reproduced** for the kept token; **Code** for the server side
- PIN and password share one database slot. Setting one silently deletes the other. Replacing a PIN with a password also disables the lock. **Code**
- A reset request overwrites the current password immediately. Anyone who knows a chat ID and its email can stop the owner’s password working. If the temporary one expires unused, another reset is needed. **Code**
- The temporary password is meant to expire and work once. The separate verify endpoint checks neither, so through it the password keeps working. The widget does not use that endpoint, but it is publicly reachable. **Code**
- A change of password after a temporary login is not forced. The server flags the temporary login and the widget ignores the flag. **Code**
- Changing or resetting the password does not forget remembered devices, so they still get in for up to 30 days. **Code**
- One remember-device cookie serves the whole browser, so remembering a second chat replaces the first. Each wrong password on the verify endpoint is also counted twice. **Code**

> **Second pass:** Confirmed, with one correction and additions.
>
> - **Correction:** temporary passwords are reusable through the widget's own path too, not only the verify endpoint. After one login through chat-start.php, the same temporary password worked again, including after its expiry time had passed. Only an expired and never-used one is refused there.
> - The verify endpoint accepted a temporary password twice, and again after expiry.
> - A remembered device still got in without a password after a password change and after a reset.
> - One wrong password on the verify endpoint added 2 to `failed_attempts`.
> - Setting a password over a PIN, or a PIN over a password, needs no old secret. A password chat reports its PIN status as “none”.
> - Only the first 72 bytes of a password count: the first 72 characters of an 89-character password logged in.
> - The minimum of 12 counts bytes: six accented letters were accepted.
> - “password1234” was accepted when the breach-check service could not be reached. The check lets the password through on failure.

> **Decision:** The password tier is removed (Task 4). Do not repair the password faults listed here.

### 4. The options sheet drags while you scroll

The drag-to-close handler (pcwEnableDragToClose) listens on the **whole sheet**, not just the handle, and never checks whether the content is at the top. Any downward finger movement moves the sheet while the content scrolls. A longer swipe (over a quarter of the sheet height) closes it, even mid-list. In testing, a 60px swipe halfway down moved the sheet 60px and scrolled the content at once. **Reproduced**

**Expected**

- Dragging the handle or header always works.
- Dragging the content closes the sheet only if the content was already at the very top when the finger landed, and the movement is clearly downward.
- A small dead zone (about 10px) prevents shaking.
- Touches starting inside a dropdown, list or input never drag the sheet, even when that list is at its top.
- An interrupted touch resets the sheet; there is no handling for that today.

Fix this together with issue 2, because new inner scrolling would otherwise drag the sheet too.

> **Second pass:** Confirmed. A 180px downward swipe in the middle of the list closed the sheet.

### 5. New replies are not shown on the collapsed Chat tab

The unread count is drawn on the round chat button. When the button is swiped away, the count goes with it, and the edge tab shows only its fixed pulsing dot. A user can miss a reply.

**Expected.** The tab shows the unread count, updates while collapsed, and clears when the chat is read. This applies to the swipe-to-hide version of chat-widget.js delivered earlier.

> **Second pass:** The closed-panel badge on the round button works (it showed 1). The collapsed tab still has no count (code). Two related faults are new: issues 30 and 31.

## Part B: other issues found

### 6. An email address alone opens an unprotected chat (Critical, Code)

For a chat with no PIN or password, submitting the start form with the owner’s email returns the chat ID, name and a valid session token. Entering a chat ID works the same way without checking the email matches. This is the gap the security project set out to close; it stays open for everyone who sets no protection. Your optional-PIN design does not close it. Consider emailing a one-time code before reopening a chat on a new device.

> **Second pass:** Confirmed and worse. Sending only a chat ID with a made-up email returned a session token **and the owner's real email and name**.

### 7. A locked chat cannot be unlocked (Critical, Code)

The lock screen checks the PIN by calling chat-start.php with only the chat ID and PIN. That file first requires a name, email and reason, so it rejects the request and the real unlock step is never reached. Closing the lock screen only returns to the button, and reopening shows the lock again. The user cannot reach “End chat session” from there.

> **Second pass:** Confirmed in the browser, and worse than described above. The correct PIN returns “A valid name is required”, the button stays on “Verifying...” for good, and the X **does not remove the lock screen**: it stays on top of the start menu. After a reload the widget also forgets the chat ID.

### 8. A function is called but never defined (Critical, check first, Code)

chatClientIp() is called in chat-lock.php, chat-admin-claim.php, chat-admin-reply.php, chat-upload-temp.php and chat-upload-video-chunk.php. No file in your package defines it. If the server matches the package, those paths crash, including unlock, admin replies and uploads. If replies and uploads work on the live site, the live chat-config.php differs from your package; compare them before any fix.

> **Second pass:** Confirmed: a fatal “undefined function chatClientIp()” against the database. **Correction to the scope:** claiming a chat and unlocking always fail; admin replies fail on a chat that is still waiting; uploads fail only for a caller with neither a chat ID nor an admin token. The widget and dashboard both send one of those, so their normal uploads are not affected. No file or report in the package defines the function.

### 9. Password reset is tied to files outside the package (Critical, unverified)

The reset email depends on contact-us/contact-config.php, which was not included. If email is switched off there, the password is still overwritten, nothing is sent, and the user sees the normal success message.

> **Second pass:** Confirmed. With no contact-config.php, the request reported success and the old password stopped working.

### 10. There is no PIN recovery (Critical, Code)

Reset works only for passwords. A user who forgets a PIN cannot get back into the chat by any route in the widget.

> **Second pass:** Confirmed. A reset on a PIN chat returns the usual “password has been sent” message and does nothing.

### 11. The server reveals which emails have chats (High, Code)

A “PIN required” or “password required” reply confirms that the email has a chat, returns its chat ID and says which protection it uses.

> **Second pass:** Confirmed.

### 12. Header title is barely readable (High, screenshots)

“Pet Center” and “Chat Live” are almost invisible on the dark header in your screenshots. In an isolated test the title is white, so your site’s heading styles are probably overriding the widget’s.

> **Second pass:** Cause confirmed. The widget sets no colour on `.pcw-header h3`, so any site rule for `h3` wins. Adding `h3{color:#10214b}` to the test page made the title navy on navy. Fix: set the colour in the widget's own rule.

### 13. Start screen layout is broken (High, screenshots)

Fields and text touch the panel edges, content is cut off behind the “Powered by” footer, and the confirm-PIN field is half hidden. In isolation the widget has 18px of padding, so site styles are the likely cause.

> **Second pass:** **Correction: the cause is inside the widget, not the site styles.** Opening a chat (or the email form) adds `pcw-chat-body` to the panel body, which sets the padding to 0. Nothing ever removes it. The start menu and start form shown afterwards have no padding, and the back arrow stays in the header. Reproduced on a plain test page. Fix: remove the class and the arrow when rendering those screens.

### 14. Low contrast text (Medium, screenshots)

The warning text, “Set up or enter a PIN” (tan on white) and the skip button are very hard to read. These fail basic readability, which matters on a site with an accessibility widget.

> **Second pass:** Measured: tan (#d7bd88) on white is 1.82 to 1, and white on the orange buttons is 2.91 to 1. The usual minimum for small text is 4.5 to 1.

### 15. Password controls give little guidance (Medium)

“Remember this device”, “Revoke All” and the device list show before any password exists. Changing a password does not ask for the current one, so anyone holding an open chat can replace it. There is no way to remove a password.

> **Second pass:** Confirmed. The device list is also broken outright (issue 20).

> **Decision:** Resolved by removing the password tier (Task 4).

### 16. Wording (Low)

The language notice says “our user’s of all nationality”; it should read “our users of all nationalities”. The long notice also crowds the start screen.

### 17. Icons do not follow your rule (Low, Code)

The chat widget loads Font Awesome icon fonts, while your project rule asks for inline SVG icons.

## Part C: new findings from the second pass

**Live** means run against the PHP and database. **Browser** means seen in the emulated phone. **Code** means read only.

### Critical

**21. The “server-side” lock does not protect the chat (Live).** An hour after the panel closed, with a 60 second delay set, the old token could still read and send. The lock only happens if the browser itself calls `check_lock`. Calling `panel_opened` first cancels it. Fix: every read and write must check the lock on the server.

**22. A correct PIN on the start screen does not clear the lock (Live).** chat-start.php issues a token but leaves `locked = 1`, so the next check reports the chat locked again. With issue 7, a locked user has no way out in the widget.

### High

**18. The lock delay choices cannot be seen or tapped (Browser).** The 1, 5 and 15 minute buttons sit below a 70px box with hidden overflow; only about 6px of their top edge is inside it. “Lock immediately” is partly cut off too. Fix: let the panel size to its content.

**20. The remembered-device list never loads (Live, Browser).** The widget asks with a GET request, but the server reads the token only from a POST body, so it always answers 401. This is the empty “Manage individual devices” section.

**23. Customers receive the original text of edited admin messages (Live).** After an admin corrected “SECRET internal draft”, the customer's poll still returned it in `original_body`. History uses the same query. Fix: select only the columns the customer needs.

**24. Admin edits and deletions do not reach an open chat (Live, Code).** The poll returns only newer messages, and edits or deletions create no event. A wrong message stays on the customer's screen until the list is reloaded.

**25. Parallel requests get past the PIN delay (Live).** With one attempt allowed, 16 simultaneous guesses got 5 PINs checked, and the failure counter rose by 2 instead of 5. The test server runs 4 workers, so a real server may allow more. The rate limiter also returned a 500 error under the same load. Fix: update the counters in one locked statement.

**26. Changing chat language always fails (Browser).** The widget calls `chat-update-language.php`, which is not in the package (404), and shows “Could not update language”. Task 11 creates it if it is missing.

**27. Saved reviews are readable by anyone who knows the chat ID (Live).** `admin/reviews/<chat ID>.json` contains the email and comment and was served with no login. No access rule is created for that folder.

**29. Uploaded chat media needs no login (Live).** Anyone with the file URL can open it. Names are random, but links can be forwarded and never expire.

**30. New replies are not checked after a page change (Browser).** After a reload, with the panel unopened, there were 0 polls in 16 seconds and no badge. A visitor browsing your site misses replies until they open the chat.

**32. “End chat session” does not end the session (Live, Browser).** The old token still worked afterwards, and the remember-device cookie is kept. On a shared phone, the next person who knows the email can get in. Fix: add a server logout that revokes the token and the device.

**33. Video upload accepts any file and has no total size limit (Live).** 54.9MB of plain text was accepted as `x.mp4`, above the 50MB limit. Only a session token is needed, and anyone gets one by starting a chat. Fix: check the total size and real file type when assembling.

### Medium

**31. Messages are marked “seen” while the panel is closed (Browser).** Background polling marks admin replies as read, so your team sees “seen” for messages nobody looked at.

**34. A stranger can post bot messages into a closed, PIN-protected chat (Live).** Five requests with only the chat ID and a different reason added five “Welcome back” messages before any PIN check. This needs a bot reopen message to be configured.

**35. The admin badge still says a PIN is set after removal (Live).** The badge logic ignores the `pin_removed` entry.

**36. The phone number is thrown away (Live, Code).** The form collects it, but no endpoint or table stores it.

**37. Rate limits hit real users and are missing elsewhere (Live).** The 11th chat start or resume from one address in 10 minutes is refused, which shared mobile networks can reach. Sending has no limit: 100 rapid messages were accepted.

**38. A time zone mismatch ends every session (Live, conditional).** With PHP set to New York time and the database on UTC, the first poll worked and the second returned 401. Fix: compute all expiry times in the database.

**39. The options sheet is hard to use without a touchscreen or with a screen reader (Browser).** 20 rows and list items cannot be reached by keyboard, 3 switches have no name or state, and 18 controls remain focusable while the sheet is closed.

**40. Form labels are not linked to their fields (Browser).** Six labels on the start form are affected.

**41. The admin pet name badge is likely blank (Live data, Code).** The server sends `pet_context` as text, but the dashboard reads `.name` from it without parsing. The dashboard was not run. The current widget never sends pet details.

### Low

**42. A very long message returns a 500 error (Live).** 70,000 characters fails with a general “Failed to send” message. Set a length limit and say what it is.

**43. A badly formed request crashes the start endpoint (Live).** Sending a list as the name returns an empty 500.

**44. A reply can point to a message in another chat (Live).** `replyToId` is not checked.

**45. “Remember this device” holds one chat per browser (Live).** This restates a point in issue 3, now confirmed: the second cookie replaces the first.

## Part D: third pass (other chat features, design and the admin dashboard)

Same setup as the second pass. The design checks covered 320x568, 360x640, a 330px-high screen (as with a keyboard open), landscape and desktop.

### High

**46. The microphone stays on after the chat is closed (Browser).** Start a voice message, then close the panel: the microphone is still live. It stays live after “End chat session” too, and reopening shows no stop button. Fix: stop recording and release the microphone on close, back and end session.

**47. A failed message can be sent twice (Browser).** Offline, the text stays in the box and also appears as a “Not sent” bubble. Tapping Retry and then Send saved 2 copies. A second tap on Send while offline adds another failed bubble, and the bubbles vanish after closing the panel.

**48. An expired session fails silently (Browser).** With the token removed, the widget kept polling and showed no notice, so replies simply stop arriving. Sending then says to reopen from the start screen, and Retry cannot succeed. Fix: on 401, stop polling and offer to sign back in.

**49. Anyone can make your server email a stranger (Live).** Starting a chat with someone else's address sent them “We've received your message”, with the attacker's chosen name and link in the body. No address check is made. The only limit seen is 10 starts per 10 minutes per IP. Fix: verify the address, and refuse links in names.

**50. A long word from a customer stretches the admin conversation (Browser).** A 90-character string pushed the messages far past the screen on phone and desktop. Fix: wrap long words in message bubbles.

**51. On a phone, the admin conversation opens below the whole chat list (Browser).** With 52 waiting chats, opening one left the screen showing the list, so it looks as if nothing happened. The list also has no paging. Fix: show the conversation as its own screen with a Back button.

**52. High contrast mode makes the chat unreadable (Browser).** Form labels become navy on black (1.34 to 1), the customer's name in the “joined” card nearly white on white (1.05 to 1), and the attach buttons almost disappear.

### Medium

**53. Long links are cut off (Browser).** A link from an admin runs out of its bubble and past the edge of the panel.

**54. Automatic translation is promised but I found none (Browser, Code).** The start form mentions “our auto-translate”, but no translation code is in the widget, the PHP or the dashboard I was given. Choosing Arabic left the interface in English and left to right.

**55. Ratings can be repeated and faked (Live).** One chat was rated 5 times, with an admin ID and name that do not exist. Fix: one rating per closed ticket, with the admin taken from the database.

**56. There is very little room with a keyboard open or in landscape (Browser).** Only a strip of conversation remains, and the options sheet shows 2 rows. Fix: use the full screen on small heights.

**57. A closed ticket has no “new chat” button (Browser, Code).** The card says to start a new chat below, but the box below sends to the same ticket and reopens it.

**58. The message box does not grow (Browser).** It stays about 2 lines high. At 320px wide it is 106px across and its placeholder is cut.

**59. The email form is untidy (Browser).** Fields spill past the right edge of their card, “Back” touches the panel edge, and three headings come before the first field.

### Low (design)

**60. Many controls are small (Browser).** Header buttons are 32px, attach buttons 34px, Send 36px, switches 24px high and the email form's Back link 15px high. About 44px is a comfortable size for touch.

**61. Text is small and faint (Browser).** Rating labels are 9.5px and times 10px. Times, Edit and Delete have 2.7 to 1 contrast, and the footer 2.4 to 1.

**62. The chat header shows the customer's own name (Browser).** It would be more useful to show the business or the admin they are talking to.

**63. Edit and Delete are hard to discover (Code, Browser).** They appear only after tapping your own message, with no hint, and hide after 4 seconds.

**64. Each open chat is fairly busy (Live, Browser).** An open panel made 14 requests in 30 seconds, and one poll ran 9 database statements, including a `CREATE TABLE`. Create tables in setup only.

### Also checked

- **Issue 41 is now confirmed on screen:** the admin paw badge is empty.
- HTML typed into a customer name or message was shown as text in the admin dashboard and did not run.
- The accessibility widget's button did not cover the open chat at 360x640.

## Checked and working

- HTML with an injected script handler in an admin message did not run in the widget.
- Setting a PIN or password revokes the older token.
- Polling and sending are refused without a valid token.
- The setup script creates all 14 tables on an empty database.

## Decisions (final)

These are settled. Workers implement them and do not reopen them.

| Topic | Decision |
| --- | --- |
| Password tier | Removed completely. Only the PIN stays. |
| Signing in | A device with a valid session opens its chat directly. Otherwise a 6-digit code is emailed before any chat is created or opened. |
| The code | Expires in 10 minutes, works once, 5 tries. At most 3 per email per hour and 10 per IP in 10 minutes. The email contains no text typed by the visitor. |
| PIN | Optional, 6 digits, set only from the options sheet. A chat with a PIN asks for it after the code, on each new sign-in. |
| Lock | Needs a PIN. While a session is still valid, the PIN is asked only after the chosen lock delay. |
| Forgotten PIN | A new emailed code, then choose a new PIN. |
| Email failure | Show “We could not send the code” and change nothing. |
| Auto-translate | The promise is removed. No translation is built. |
| Button colours | Navy text on orange buttons; #7a5c20 instead of tan for text on light backgrounds. |

Signing in depends on the site's email sending (contact-us/contact-config.php). It must work on the live site.

## How this was checked, and limits

- Read: your six screenshots, the task assignments for Tasks 1 to 7, the Task 3 integration report, and the PIN, password, lock, start, reset and remember-device server code. Larger reports were searched, not read in full.
- The package excludes chat-widget.js. The widget findings use the copy from the earlier swipe-to-hide work, so your live file may differ.
- Some earlier reports say the PIN work passed tests. Those tests checked that sections open and fields submit, which would not catch most of the failures above.
- Not tested: a real phone, the live server, the database or email delivery.

### Second pass: setup and limits

- PHP 8.3.6 and MariaDB 10.11.14, using PHP's built-in web server, which ignores `.htaccess` files. Issues 27 and 29 depend on the web server settings.
- Because of issue 8, tests that needed it used a small added file that defines only `chatClientIp()`. Your files were not edited. The crashes were recorded without it.
- Email used a stand-in that wrote messages to a log. The breach-check service was not reachable.
- Browser tests used Chromium at 360 by 640 with touch, not Brave on your phone. Some tests added the missing chat ID to PIN requests or set database timestamps back to skip waiting.
- The third pass opened the admin dashboard using a stand-in for `admin-auth.php`, which is not in the package.
- Not tested: the live server, real email, a real phone, sending the “Chat by Email” form (its server files are not in the package), and the accessibility widget's own settings applied to the chat.

## Part E: work plan for AI workers

All 62 issues are split into 26 small tasks. Each task goes to one AI in one chat.


### Rules for every worker

1. Do only your task. Note other problems in your handover.
2. Every decision is already made. Do not ask which option to take. For a small detail the card does not cover, take the simplest choice and name it in your handover. Where an issue and your card differ, follow the card.
3. Read your issues including their “Second pass” notes. A heading is `### 6.` for issues 1 to 17 and `**46.` for later ones.
4. Search files by function name instead of reading whole files. PHP is in `adopt/admin/`. Use the newest chat-widget.js, the one containing `collapseChatWidget`. If there is none, use the repository copy, skip collapsed-tab work and say so.
5. Leave configuration values and setup scripts as they are; they are set up for testing.
6. Comment what you change, use no emojis, keep other features working and create no extra documents.
7. Test each “Done when” line. If you cannot run something, say it is untested.
8. End with a short handover: task number, files changed, what was tested, what remains.

**Run one task at a time.** Start from the files the previous worker left, commit after each task and paste the last handover into the next chat.

**Update the live site only after both halves** of 2A/2B, 5A/5B and 6A/6B.

### Order

| Task | What it covers | Issues | After |
| --- | --- | --- | --- |
| 1A | Missing function and time zones | 8, 38 | nothing |
| 1B | Make review files private | 27 | 1A |
| 2A | Emailed sign-in code (server) | 6, 34, 49 | 1A |
| 2B | Emailed sign-in code (screens) | 11 | 2A |
| 2C | Rate limits and bad input | 25, 37, 43 | 2B |
| 3 | Logout, expired sessions and the microphone | 32, 46, 48 | 2B |
| 4 | Remove the password tier | 3, 15, 20, 45 | 2B |
| 5A | PIN recovery and admin badge (server) | 9, 10, 35 | 4 |
| 5B | PIN screens in the widget | 1 | 5A |
| 6A | Make the lock real on the server | 21, 22 | 5B |
| 6B | Lock screen and lock settings | 7, 18 | 6A |
| 7A | Dropdown scrolling and sheet dragging | 2, 4 | 6B |
| 7B | Keyboard and screen reader access | 39, 40 | 7A |
| 8A | Unread count, seen status and polling | 5, 30, 31, 64 | 6B |
| 8B | Failed, long and replied messages | 42, 44, 47 | 3 |
| 8C | Admin edits and deletions | 23, 24 | 8A |
| 9A | Upload checks and private media | 29, 33 | 3 |
| 9B | Ratings | 55 | 1B |
| 10A | Panel layout, header title and email form | 12, 13, 59 | nothing |
| 10B | Chat screen details | 53, 57, 58, 62, 63 | 10A |
| 10C | Contrast and text size | 14, 52, 61 | 10A |
| 10D | Touch targets and small screens | 56, 60 | 10B |
| 10E | Inline SVG icons | 17 | all other widget tasks |
| 11 | Language notice and switching | 16, 26, 54 | 7A |
| 12A | Admin chat screen | 41, 50, 51 | nothing |
| 12B | Keep the phone number | 36 | 12A and 2B |

### Group 1: Server basics

#### Task 1A: Missing function and time zones

**Issues:** 8, 38. **Run after:** nothing.

**Files:** chat-config.php, includes/chat-auth.php and other places that set an expiry

**Do**

- Define `chatClientIp()` once in chat-config.php, inside `if (!function_exists(...))`, returning REMOTE_ADDR.
- Calculate and compare every expiry time in the database (NOW() and INTERVAL).

**Done when**

- Claim, unlock and reply to a waiting chat no longer crash.
- A new session still works on its second poll when PHP and database time zones differ.

#### Task 1B: Make review files private

**Issues:** 27. **Run after:** 1A.

**Files:** chat-rate.php, access rule for the reviews folder

**Do**

- Deny web access to the reviews folder and keep existing files. Create the rule from chat-rate.php so it survives a fresh install.

**Done when**

- A review file URL is refused and ratings still save.

### Group 2: Signing in and abuse limits

#### Task 2A: Emailed sign-in code (server)

**Issues:** 6, 34, 49. **Run after:** 1A.

**Files:** chat-start.php, a new chat-verify-code.php, includes/chat-auth.php, chat-mail.php, chat-config.php

**Do**

- Apply the Signing in and The code rows of Decisions. chat-start.php stores the request and sends the code; chat-verify-code.php checks it.
- Before the code is verified, create no chat, post no message and send no other email.
- A chat ID is used only after verification and must belong to that email.
- Reply the same way whether or not the email has a chat.
- Write the code functions so task 5A can reuse them. Send with the existing site email function.

**Done when**

- No token or personal data is returned without the right code.
- A failed attempt adds nothing to any chat.
- New and returning visitors both get in with the code.

#### Task 2B: Emailed sign-in code (screens)

**Issues:** 11. **Run after:** 2A.

**Files:** chat-widget.js (renderPreChatGate, renderPreChatGateWithError, pcwRenderAuthGate, resumeStoredChat)

**Do**

- After the start form, show one Enter the code screen with Resend and Back.
- If the server then asks for a PIN, show the Enter your PIN screen.
- Nothing before the code may say whether an email has a chat or how it is protected.

**Done when**

- The whole sign-in works from the widget.
- A known and an unknown email look the same before the code.

#### Task 2C: Rate limits and bad input

**Issues:** 25, 37, 43. **Run after:** 2B.

**Files:** chat-start.php, chat-send.php, chat-config.php (chatCheckRateLimit), includes/chat-auth.php (check_pin_throttle, record_pin_failure)

**Do**

- Update PIN and rate counters in one atomic statement or under a row lock.
- Limit sending to 20 messages per minute per chat. A resume with a valid session does not count as a new chat.
- Refuse non-text fields with a clear 400 error. Limit names to 80 characters and refuse links in them.

**Done when**

- 16 parallel wrong PINs do not get past the delay, and none returns 500.
- The 21st message in a minute is refused with a clear message.

### Group 3: Ending and expiring sessions

#### Task 3: Logout, expired sessions and the microphone

**Issues:** 32, 46, 48. **Run after:** 2B.

**Files:** chat-widget.js (endChatSession, closePanel, pollOnce, sendComposedMessage, toggleRecording, stopRecording), includes/chat-auth.php, a new logout endpoint

**Do**

- End chat session revokes the token on the server and clears stored chat data.
- Closing, going back or ending the session stops recording and releases the microphone.
- On a 401, stop polling, say the session ended and offer one Sign in again button.

**Done when**

- The old token is refused after End chat session.
- The microphone goes off on close.
- An expired session shows a notice.

### Group 4: Remove passwords

#### Task 4: Remove the password tier

**Issues:** 3, 15, 20, 45. **Run after:** 2B.

**Files:** chat-password.php, chat-password-auth.php, chat-password-reset-request.php, chat-remember-device.php, chat-start.php, includes/chat-auth.php, chat-widget.js (buildPasswordPanel, loadDeviceList, renderDeviceList, checkRememberedDevice)

**Do**

- Delete the four password and remembered-device files and every screen, link and call that uses them, including Forgot your password.
- Chats that had a password now behave like chats with no PIN; the emailed code protects them.
- Leave the old database tables in place, unused.

**Done when**

- No password or device control is visible anywhere.
- Starting, resuming and sending still work with no PHP errors.

### Group 5: PIN

#### Task 5A: PIN recovery and admin badge (server)

**Issues:** 9, 10, 35. **Run after:** 4.

**Files:** a new chat-pin-reset.php, chat-pin-manage.php, chat-admin-list.php (chatDeriveAuthBadge)

**Do**

- Add Forgot PIN using the code functions from 2A: verify the code, then save the new PIN.
- Change nothing unless the code was sent and verified.
- The admin badge honours PIN removal and shows no password badge.

**Done when**

- A forgotten PIN can be replaced.
- With email failing, the old PIN still works and an error is shown.
- The badge updates after Remove PIN.

#### Task 5B: PIN screens in the widget

**Issues:** 1. **Run after:** 5A.

**Files:** chat-widget.js (renderPreChatGate, pcwRenderAuthGate, loadPinStatus, renderPinPanel, buildOptionsSheet)

**Do**

- Build the Expected behaviour under issue 1, with the decision note below it.
- Send the chat ID with every PIN request and store the new session token it returns.
- Show PIN rows only when a chat is open. Add Forgot PIN to the PIN screen.

**Done when**

- Set, change and remove work from the options sheet and the chat keeps working.
- The start screen has no PIN creation.

### Group 6: Conversation lock

#### Task 6A: Make the lock real on the server

**Issues:** 21, 22. **Run after:** 5B.

**Files:** chat-lock.php, includes/chat-auth.php, chat-poll.php, chat-send.php, chat-history.php, other callers of chatRequireSessionToken, chat-start.php

**Do**

- Check the lock inside the shared token check, so every read and write obeys it.
- panel_opened does not cancel a delay that has already passed.
- A correct PIN clears the lock. A lock cannot be enabled without a PIN.

**Done when**

- After the delay, the old token cannot read or send.
- After a correct PIN, the chat stays open.

#### Task 6B: Lock screen and lock settings

**Issues:** 7, 18. **Run after:** 6A.

**Files:** chat-widget.js (pcwShowLockedOverlay, pcwHideLockedOverlay, pcwDoUnlock, pcwRenderAuthGate, doSubmit, buildLockDelayPanel, the stopPolling and openLiveThread wrappers)

**Do**

- Unlock through the unlock endpoint, not chat-start.php.
- Reset the button after a wrong PIN, make the X close the screen, and add Forgot PIN.
- Let the delay panel size to its content.
- Do not send panel_closed while a chat is opening.

**Done when**

- Right PIN unlocks, wrong PIN allows another try, X closes.
- All delay buttons can be tapped at 320px wide.

### Group 7: Options sheet

#### Task 7A: Dropdown scrolling and sheet dragging

**Issues:** 2, 4. **Run after:** 6B.

**Files:** chat-widget.js (pcwEnableDragToClose, openDropdown, openLangDropdown, openOptLangDropdown, CSS in injectStyle)

**Do**

- Give every dropdown its own scroll and remove the fixed heights that clip panels.
- Follow the Expected list under issue 4.

**Done when**

- All 14 languages can be chosen on both screens.
- Scrolling a list never moves the sheet; dragging the handle still closes it.

#### Task 7B: Keyboard and screen reader access

**Issues:** 39, 40. **Run after:** 7A.

**Files:** chat-widget.js (buildOptionsSheet, dropdown functions, form builders)

**Do**

- Make rows and list items real buttons with names and states.
- Take a closed sheet out of the tab order.
- Link every label to its field.

**Done when**

- The sheet works with Tab, Enter and Escape.
- Tapping a label focuses its field.

### Group 8: Messages and notifications

#### Task 8A: Unread count, seen status and polling

**Issues:** 5, 30, 31, 64. **Run after:** 6B.

**Files:** chat-widget.js (init, startPolling, pollOnce, handlePollResult, showUnreadBadge, renderChatCollapsed), chat-poll.php, includes/chat-auth.php

**Do**

- Show the count on the collapsed tab, and check for replies after a page load.
- Mark messages seen only when the panel is open.
- Keep the current interval while open; poll every 15 seconds when closed and every 60 when the browser tab is hidden. Create tables only in chat-setup.php.

**Done when**

- A reply shows a count on the button and tab, also after reload.
- The admin sees seen only after the customer opens the chat.

#### Task 8B: Failed, long and replied messages

**Issues:** 42, 44, 47. **Run after:** 3.

**Files:** chat-widget.js (sendComposedMessage, showFailedBubble, removeFailedBubble), chat-send.php

**Do**

- Keep a failed message only as its failed bubble and reuse its idempotency key on retry.
- Limit a message to 4,000 characters and say so.
- Accept replyToId only from the same chat.

**Done when**

- Offline, then Retry, saves exactly one copy.
- A too-long message gets a clear explanation.

#### Task 8C: Admin edits and deletions

**Issues:** 23, 24. **Run after:** 8A.

**Files:** chat-poll.php, chat-history.php, chat-message-edit.php, chat-message-delete.php, chat-widget.js (handlePollResult, renderMessage)

**Do**

- Never send original_body or deleted text to customers.
- Record edit and delete events and apply them to an open chat.

**Done when**

- An open customer chat updates after an admin edit or delete without reload.

### Group 9: Uploads and ratings

#### Task 9A: Upload checks and private media

**Issues:** 29, 33. **Run after:** 3.

**Files:** chat-upload-temp.php, chat-upload-video-chunk.php, a new chat-media.php, chat-config.php, chat-poll.php, chat-history.php, admin poll endpoint, chat-widget.js (renderMessage), index.html

**Do**

- After assembling a video, check its real file type and the 50MB total.
- Serve media through chat-media.php with a signed link valid for 1 hour, issued only to the chat owner or an admin, and block direct folder access. Existing files must keep working.

**Done when**

- A fake or oversized video is refused.
- Pictures show in widget and dashboard; an unsigned link is refused.

#### Task 9B: Ratings

**Issues:** 55. **Run after:** 1B.

**Files:** chat-rate.php, chat-widget.js (buildRatingForm)

**Do**

- Allow one rating each time a ticket is closed, and take the admin from the database.

**Done when**

- A second rating is refused and a made-up admin is ignored.

### Group 10: Layout and design

#### Task 10A: Panel layout, header title and email form

**Issues:** 12, 13, 59. **Run after:** nothing.

**Files:** chat-widget.js (renderLauncher, renderPreChatGate, renderEmailForm, injectEmailFormCss, injectStyle)

**Do**

- Remove pcw-chat-body and the back arrow when leaving a chat.
- Set the header title to white in the widget.
- Keep fields inside their card and use one heading.

**Done when**

- Other screens have normal padding after a chat or the email form.
- The title is readable even if the site styles h3.

#### Task 10B: Chat screen details

**Issues:** 53, 57, 58, 62, 63. **Run after:** 10A.

**Files:** chat-widget.js (renderMessage, toggleActionsVisible, buildComposer, buildTicketClosedCard, openLiveThread, injectStyle)

**Do**

- Wrap long links and words.
- Add a Start new chat button to the closed card that opens a new chat.
- Let the message box grow up to 5 lines.
- Header title: the admin name once one has joined, otherwise Pet Center.
- Show a small three-dot button on your own messages that opens Edit and Delete.

**Done when**

- Nothing runs off the panel at 320px.
- Start new chat creates a new chat ID.

#### Task 10C: Contrast and text size

**Issues:** 14, 52, 61. **Run after:** 10A.

**Files:** chat-widget.js (injectStyle, applyA11yPref)

**Do**

- Apply the button colour decision. Reach 4.5 to 1 for all small text in normal and high contrast modes.
- Use no text below 12px.

**Done when**

- Form, chat, sheet and closed card are readable with high contrast on and off.

#### Task 10D: Touch targets and small screens

**Issues:** 56, 60. **Run after:** 10B.

**Files:** chat-widget.js (injectStyle)

**Do**

- Make touch targets at least 44px.
- Make the panel full screen when the viewport is under 500px high.

**Done when**

- Usable at 320x568, with the keyboard open and in landscape.

#### Task 10E: Inline SVG icons

**Issues:** 17. **Run after:** all other widget tasks.

**Files:** chat-widget.js

**Do**

- Replace Font Awesome icons with inline SVG and remove its stylesheet link. Change icons only.

**Done when**

- Every icon still shows and no icon font loads.

### Group 11: Language

#### Task 11: Language notice and switching

**Issues:** 16, 26, 54. **Run after:** 7A.

**Files:** chat-widget.js (language notice in three places, language handlers), chat-update-language.php, chat-config.php (CHAT_SUPPORTED_LANGUAGES)

**Do**

- Create chat-update-language.php if the repository does not have it, with the usual token check.
- Remove the auto-translate sentence and fix “our user’s of all nationality” to “our users of all nationalities”.

**Done when**

- Changing language succeeds and is saved.
- No screen mentions auto-translate.

### Group 12: Admin dashboard

#### Task 12A: Admin chat screen

**Issues:** 41, 50, 51. **Run after:** nothing.

**Files:** adopt/admin/index.html (renderThreadList, openThreadDetail), chat-admin-list.php

**Do**

- Parse pet_context before use, hide an empty badge and allow only http and https links.
- Wrap long text.
- On phones, open a conversation as its own view with Back. Load the list 20 at a time.

**Done when**

- A 90-character word does not widen the page.
- At 360px, tapping a chat shows the conversation at once.

#### Task 12B: Keep the phone number

**Issues:** 36. **Run after:** 12A and 2B.

**Files:** chat-start.php, chat-verify-code.php, chat-setup.php, index.html (openThreadDetail)

**Do**

- Add the column safely for an existing database, save the number and show it only to admins.

**Done when**

- A submitted number appears in the dashboard.

### After the last task

Give one fresh AI this report and ask it to check every “Done when” line and fix any that fail.
