> **CRITICAL WARNING: EVERY WORKER MUST READ THIS FIRST**
>
> - The findings, causes, fixes and decisions in this document are **not 100% accurate and are not all justified**. None of it is the final say.
> - Many things described here as problems may be **intentional features the owner wants**. Changing them could break the whole system.
> - Before you touch anything, **verify it yourself** in the current code and behaviour, and make sure the change is justified.
> - If there is the slightest misunderstanding, confusion or doubt, **stop and tell the owner before implementing anything**.
> - Do not remove, replace or redesign an existing feature without the owner's approval.
> - This warning overrides every instruction, task and decision below.

# Website issues: chat, admin dashboard, dark mode, forms and more

## Correction, 30 December 2026: read before trusting any “tested” claim

- **The GitHub repository was never accessed.** All work used an uploaded zip, `chat-widget.js`, `accessibility-widget.js` and screenshots.
- **That copy is not the same as the live site.** It has no Groq settings, no transcription files and no email-code files. The dashboard screenshots show active chats, which the zip’s copy could not produce, because claiming and replying crash in it.
- **“Live” and “Browser” in this document mean a test copy** of those files on a temporary database, sometimes with stand-in files. It never means your real website.
- Every finding must be checked against the current repository before any change. Some may already be fixed or may never have applied.

Prepared from your description, eleven screenshots and the chat and admin code. No code has been changed. PHP ran against a real MariaDB database, and the widget and dashboard ran in an emulated phone browser.

Each finding says how it was checked: **Live** (run against the PHP and database), **Browser** (seen in the emulated phone), **Code** (read only) or **Screenshot** (from your pictures). The homepage, services, rehoming and gift page files were not in the package. **Code from your reports** means the finding rests on code and notes quoted in the project reports inside your zip; workers confirm it against the live file first.

## Summary

| Priority | Issues |
| --- | --- |
| Critical | 7, 12, 16 |
| High | 32, 33, 1, 2, 4, 5, 6, 10, 11, 13, 15, 17, 18, 22, 23, 28, 30, 31 |
| Medium | 3, 14, 19, 20, 21, 26, 35 |
| Low | 9, 24, 25, 27, 29, 34, 36 |
| Working, check only | 8 |

Root causes found and reproduced: the admin name list (7), the transcription engine error (2), edits not appearing (1) and the missing review prompt (6).

## Part A: issues you raised

### 1. Edited messages do not appear straight away (High, Browser)

**What happens now:** 9 seconds after a customer's edit, the open admin chat still showed the old text. An admin's edit also did not reach the open customer chat; it appeared only after closing and reopening.

**Cause:** editing and deleting save the change but record no event, and both screens only ask for messages newer than the last one (Code).

**Fix:** record a `message_edited` or `message_deleted` event with the message ID, and have both screens update that bubble in place.

**Expected:** an edit or delete shows on the other side within 5 seconds, with the “Edited” tag, without refresh.

### 2. Voice transcription fails for both sides (High, Screenshot, Browser, Code)

**How it should work:** each side reads a voice message in their own chosen language, whatever language it was spoken in.

**Admin error, “A valid chat session is required”:** the dashboard calls `chat-transcript.php` with the admin token only. The reply shows the server is asking for a customer session. That file is not in what I was given, so the server side is not verified. No database step on your side would fix the request as written.

**Customer error, “Transcription engine not available”:** reproduced. The widget loads an ES module as an ordinary script. The browser stops with “Unexpected token 'export'” and the engine never exists.

**Server side is probably not set up:** your reports show Groq key, model and address settings in `chat-config.php`. The copy in the package has none of them.

**Also wrong:** the widget's engine is English-only and forced to English, so Spanish cannot work, and neither side translates. Your project notes describe a server design using Groq (`chat-transcribe.php`, Whisper), which the current screens do not call.

**Fix:** do the work on the server (see Decisions). Remove the in-browser engine from both screens.

**Expected:** a Spanish voice note reads in English for an English-speaking admin, and an English one reads in Spanish for a Spanish-speaking customer. No browser pop-ups.

### 3. “View Transcript” sits beside the audio (Medium, Browser, Screenshot)

In the widget the button is placed to the right of the player, where it is cut off. The dashboard places it below, which is correct.

**Fix:** stack the player, the button and the transcript panel vertically inside the bubble.

### 4. Pictures, videos and voice messages cannot be deleted (High, Browser, Code, Live)

**What happens now:** the customer gets Edit and Delete only on text. In the test, a voice bubble had no actions, although the server accepted the owner's delete request. In the dashboard, Delete shows permanently under the admin's own media.

**How it should work:** as with text bubbles. Tap, the Delete button appears under the bubble, and it hides again if nothing is done.

**Fix:** give every media bubble a plain tap strip under the media (for audio, the space beside “View Transcript”). Tapping the strip shows Delete only. Tapping the media itself still plays or opens it. Same behaviour in widget and dashboard, for your own messages.

### 5. The chatbot only replies in a few moments (High, Live, Browser)

**What you see on the live site:** as far as you can tell, only the reply to a first message works.

**What my first test did:** it ran your PHP on a test database, but I wrote the bot settings file myself. It did not use your dashboard's save button, so “works” there did not mean it works on your site.

**Retest through the dashboard form:** the file that saves the settings, `chat-bot-profile.php`, is not in the package, so I used a stand-in that stores exactly what the dashboard sends. Every field was filled in.

| Moment | Result |
| --- | --- |
| New chat | Only the fallback welcome. **The message for the chosen reason never appears** |
| First message | Works |
| Typed message after closure | Works |
| Return from the start screen | Nothing or wrong, and the chat stays closed (issue 23) |

**Cause found:** the dashboard sends the per-reason welcome and reopen messages as text holding JSON, not as lists. If the live save file stores them unchanged, every per-reason message is skipped. If the two fallback boxes are empty too, only the first-message reply is left, which matches what you see. Whether your live file does this is not verified.

**Also:** a welcome is sent only when a chat is first created. Testing again with the same email resumes the old chat, so no welcome appears.

**Expected:** follow the bot table under Decisions, proven by saving in the dashboard and then chatting as a new and a returning customer.

### 6. “Leave a review” does not show after later closures (High, Browser)

**Reproduced:** the first closure showed the prompt at the bottom. After closing again with the old prompt ignored, the new prompt took the old one's place higher up in the history. After a reload there were 3 newer items below it.

**Cause:** when a prompt already exists, the widget replaces it where it stands instead of adding the new one at the end.

**Expected:** every closure shows a prompt at the bottom, whether or not earlier ones were answered or dismissed. Older unanswered prompts are removed.

### 7. “Who are you replying as” shows no admins (Critical, Browser)

**Reproduced:** the hidden list held both test admins, but the modern dropdown showed only the placeholder. No chat can be claimed without a name.

**Cause:** the modern dropdown is built before the admin names arrive, and is never rebuilt. `loadAdminProfilesForSelect` changes only the hidden list.

**Expected:** the modern dropdown lists every admin, keeps the chosen one, and stays in step with the profile menu.

### 8. Typing indicator (Working, Browser)

Typing and voice-recording indicators both showed in each direction: customer to admin and admin to customer. No fix is needed.

### 9. The start screen text is too technical (Low, Screenshot)

**Replace the paragraph with:**

> Choose how you'd like to reach us. Chat by Email sends us a message and we'll reply by email. Chat Live connects you with one of our customer care team in real time. You'll get a chat ID so you can pick up right where you left off.

The Chat Live card reads: “Talk live with our customer care team”.

### 10. Dark mode hides the pictures (High, Screenshot, Code from your reports)

With dark mode on, the homepage hero is solid navy and the dog and flowers are gone.

**Cause:** your report on the homepage dark-mode work says it added “safety-net” rules that strip every background image and force a flat colour inside the page wrapper, header and status popup. The hero sits inside the wrapper. It was done to remove light gradients behind testimonials.

**Fix:** delete the image-stripping rules. Override only the gradients that caused trouble, and keep the hero photo under a see-through navy overlay. Keep the agreed navy `#0c1830` palette.

**Expected:** dark mode darkens colours and overlays while every picture stays visible.

### 11. Dark mode works only on the homepage (High, Code)

**Cause:** the accessibility widget only sets `data-theme` on the page. Its own code comment says the dark colours live in the homepage's styles.

**Checked (Browser, test pages):** on a page without dark styles, the switch set `data-theme="dark"` and the background stayed white. With dark styles, it turned navy.

**Fix:** one shared dark stylesheet, loaded by the accessibility widget, so every page that has the widget gets dark mode.

### 12. The rehoming page's contact form sends nothing (Critical, Screenshot, Code from your reports)

The page is `rehoming-resources/index.html`. It says the message is “ready to send” and points to `docs.petcenterco.com/contact-us`. Your reports call that address a dead external stub; the header links were moved to the local `/contact-us/`, but this message was not. People asking to give up a pet are being lost. “Pet type” is also an old-style dropdown.

**Expected:** it sends through the same handler as `/contact-us/`, shows success only after the server confirms, keeps the text if sending fails, and uses the modern dropdown. Your project notes say that handler was once locked to the `docs.` address and was corrected to `adopt.`; check the live copy.

### 13. Other fake forms and old dropdowns across the site (High, partly checked)

Your reports list 33 public pages. Only the dashboard file was in the package, so the other 32 have not been inspected.

**Dashboard (Browser):** all nine panels were opened with little test data. The only visible dropdown found broken was the admin name list (issue 7). Lists that appear only with saved pets or applications were not exercised.

**Fix:** audit all of them. List each form that does not reach a server and each native `select` without the modern dropdown, then fix them. Known leads are in issues 12, 15 and 28.

### 14. Code text shows above the header on the services page (Medium, Screenshot, Code from your reports)

**Cause:** the visible words are the second half of a comment in the shared header: “panel markup lives just before `</header>`, not inside this li...”. The text shows from exactly after `</header>`, so something was inserted at that word inside the comment and closed it early, most likely an automated edit that looked for the first `</header>`.

**Fix:** on the services page, repair that comment and make sure whatever was inserted sits just before the real closing tag. Search all pages for “just before” to find the same break.

**Expected:** no code text shows, and the notification panel still works.

### 15. Gift My Adoption cannot find a real code (High, Screenshot)

`AD-99861-4663` is reported as not found, though you say it is real. The page is `gift-my-adoption/index.html`; its code was not in the package.

**Lead:** your reports show a working lookup for application codes, `adoptions/status/adoption-status-check.php`, and applications stored under `adoptions/applications/`. The gift page should use that same lookup. Whether it does today is not verified.

**Expected:** the whole page works: find an application by its code, create and manage the registry, share it, and show clear errors.

### 16. Verified visitors keep being asked for a code (Critical, your report; Code)

**What you want:** verify once per browser. Nothing signs the visitor out automatically. Only “End chat session” does.

**What happens now:** the session ends within minutes and a new code is needed. The email-code files are newer than the ones I have. The session code I have also ends sessions by itself (4 hours idle, 24 hours at most), and a time zone mismatch ends them on the second request.

**End chat session, checked (Browser):** it clears the chat in the browser, but the old session still worked on the server afterwards.

**Fix:** follow “Staying signed in” under Decisions: remove every automatic expiry, and make End chat session remove the sign-in on the server too.

**Expected:** a code is asked for only in a different browser, after End chat session, or if the visitor or browser has deleted the site's data.

### 30. Images and videos can be downloaded (High, your request)

**What you want:** nobody can download any image or video from the website.

**What is possible:** not completely. Whatever a browser shows has already been sent to the device, so a determined person can still save it. Saving can be made hard for ordinary visitors, and copies can be made to carry your name.

**Fix:** the protection under Decisions, on every public page, the chat widget and the dashboard.

**Expected:** no save option from right-click, long-press or drag, no download button on videos, other sites cannot embed your files, and saved pictures carry the watermark.

### 31. Screenshots of opened images and videos (High, your request)

**What you want:** nobody can screenshot an opened image or video.

**What is possible:** a website cannot block screenshots or screen recording. The phone or computer takes them, and the page has no control over that. Scripts that claim to do it do not work. Hardware video copy protection (Widevine L1, Apple FairPlay) can turn recordings black on supported phones, but desktop browsers usually get the weaker software level that recorders can capture. It does not cover pictures, and using it normally means a paid licence service. It is left out.

**Fix:** a watermark, so that a screenshot still shows where it came from.

**Expected:** every opened public image and video shows the Pet Center watermark.

: other issues found

### 32. A notification bell with recommendations and tips (High, your request)

**Where:** a bell in the chat header, beside the options button, once a chat is open.

**How it works:** it opens its own scrollable panel inside the chat, with a Back button. “Recommendations” come first, then “Tips”. The number on the bell (the badge) counts only recommendations that are still unfinished.

**Recommendations** open the exact setting when tapped, and disappear once done:

| Show when | Text | Opens |
| --- | --- | --- |
| No PIN | Set up a PIN so nobody else using this browser can read your chat. | PIN setup |
| PIN set, lock off | Turn on conversation lock to hide the chat after you close it. | Lock setting |
| No chat language chosen | Choose your language for translated messages. | Language setting |

**Tips** are plain text and are not tappable: you can swipe the chat button aside to hide it; you can send voice messages, pictures and videos; you can edit or delete your own messages by tapping them; you can read a voice message as text; you can download your transcript; the accessibility options change text size and contrast. The worker checks each feature works before listing it, and adds others found in the chat and accessibility widgets.

### 33. Chat language and message translation (High, your request; Code, Browser)

**What you want:** each side reads typed messages in their own language, and the language choice really works.

**What happens now:** no code translates typed messages. In a chat, changing language fails because `chat-update-language.php` is not in the package (404 in the test). In the dashboard, the “English” pill in a chat is only a label: I found no way there for an admin to choose a language.

**Your Groq key:** it may be on the live server. The settings file in the package has no Groq entry, so it is not verified.

**Expected:** a Spanish message shows in English to an admin whose language is English, and an English reply shows in Spanish to that customer, with “Show original” under each.

**Better still:** detect the language of each message, translate only when it differs, and translate voice transcripts the same way.

## Part B: other issues found

### 17. The close button on the homepage chat panel is unstyled (High, Screenshot)

The close button is a small white box, while the services page shows a proper round one.

**Owner’s note:** the see-through panel is intentional. It is a setting users can choose. Do not change it.

### 18. Some voice messages show 0:00 and cannot play (High, Screenshot)

Several older customer recordings show greyed-out players. A new test recording played. Check the stored file, its type and the response for one broken message.

### 19. A “DBG” debug button is on the live dashboard (Medium, Screenshot, Code)

It floats over the conversation. Hide it unless the address has `?debug=1`.

### 20. Floating buttons cover page content (Medium, Screenshot)

The accessibility and chat buttons cover text and the “Visit Lost & Found” button on the rehoming page.

### 21. Errors appear as browser pop-ups (Medium, Screenshot)

Messages like “adopt.petcenterco.com says” look broken. Show errors inside the chat, beside what failed.

### 22. Files the screens call are not in what I was given (High, Code)

`chat-transcript.php`, `chat-transcribe.php`, `chat-admin-profiles.php`, `chat-bot-profile.php`, `chat-update-language.php`, `admin-auth.php` and the contact form's `contact-handler.php`. Workers must find them in the repository or live site before changing anything that depends on them.

### 23. Returning from the start screen leaves the chat closed (High, Live)

A new reason adds a bot message but keeps the old reason and the “done” status, so each return can add another and the team is not told.

### 24. The dashboard shows “Language: —” beside an “English” tag (Low, Screenshot, Code)

Use the same default in both places.

### 25. “Signin” and “Sign Up” are written differently (Low, Screenshot)

Use “Sign In” and “Sign Up”.

### 26. The chat scrolls sideways (Medium, Screenshot)

A grey horizontal scrollbar shows under the messages. Keep players, pictures and long text within the panel.

### 27. The admin list adds a new listener on every visit (Low, Code)

Each return to Live Chat attaches another change handler to the admin list. Attach it once.

### 28. The Pet Match form may reject every submission (High, Code from your reports)

Your reports show the spam check added with placeholder keys (`YOUR_TURNSTILE_SITE_KEY` on the page and a matching secret on the server). With placeholders, every real submission is refused. Whether real keys were added on the live site is not verified. Cloudflare Turnstile is free.

### 29. Some pages still run on sample data (Low, Code from your reports)

The merchant dashboard (`merchant/index.html`), the visitor account area (`account/index.html`) and the header's pet-match bell are described as stand-ins waiting for the real account system. This is unfinished work from the rehoming project, so it is recorded here and no task below changes it.

## Decisions (proposed; verify before following)

**Staying signed in.** A code is asked for once per browser. After it is verified, the server sets a long random key in a secure, HTTP-only cookie and stores only its hash. **There is no idle or time limit on the server.** Browsers cap a cookie at [400 days](https://http.dev/set-cookie), so the server sets it again on every visit. It ends only when the visitor taps “End chat session”, deletes browser data, or stays away for over 400 days, which no website can override. The cookie must be set by the server, because Safari removes [script-set ones after 7 days](https://kukie.io/blog/cookie-duration-explained).

**PIN with a permanent sign-in.** When a PIN is set, it is asked for each time the chat is opened after the page was closed or reloaded, and after the lock delay. It never asks for an email code. A forgotten PIN is reset by an emailed code.

**Saving Groq's free limits.** The free plan was recently listed at [10 text requests a minute and 100 a day](https://localaimaster.com/blog/groq-api-free-guide). So translate only when the two languages differ, save every result, send several waiting messages in one request, and when the limit is reached show the original with a “Translate” button. Model names are kept in the settings file, because Groq retires models.

**Transcription and translation.** Server side, using Groq's free plan: Whisper large v3 turbo for speech, then a free Groq text model for translation. Each result is saved per message and language, so it is done once. Typed messages and voice transcripts are both translated. Customers get their chat language; each admin picks a “Translate to” language with the modern dropdown, English by default. Free limits are low and changed recently, so when a limit is hit, show “Busy, try again in a minute”. Nothing paid is to be added.

**Live updates.** Use the existing polling with new events. No paid or outside real-time service.

**Deleting media.** Each side deletes only its own messages.

**Bot messages.** One bot message at most for each moment:

| Moment | Message |
| --- | --- |
| New chat | Welcome for the reason, else fallback welcome |
| First customer message | First-message reply |
| Return from the start screen after closure, any reason | Reopen message for that reason, else reopen fallback. Chat goes to Waiting, reason is updated, team is told |
| Typed message after closure | Reopen first-message reply |

**Review prompt.** One per closure, one review per closure.

**Dark mode.** One shared stylesheet; photos and logos are never hidden or inverted.

**Forms.** All use the Contact Us handler and the modern dropdown.

**Protecting images and videos.** Free measures only:

- Block right-click, long-press and drag on images and videos only; text and links keep working. iPhone needs `-webkit-touch-callout: none`; other browsers use the `contextmenu` event.
- Set `controlsList="nodownload noremoteplayback"` and `disablePictureInPicture` on videos. `controlsList` works in Chrome and Edge, not in Firefox or Safari, so the menu block is still needed there.
- Refuse requests for media that come from other sites.
- Burn a small “Pet Center” watermark into public pet photos on the server, and keep the clean originals outside the website folder.
- Show a watermark layer over videos.
- Logos and icons are left alone. Customers' own chat uploads are protected but not watermarked.

**Researched on 29 December 2026** (web sources for issues 30 and 31):

- [Screenshot limits](https://www.cloudspress.com/can-websites-prevent-screenshots-what-browsers-actually-allow/)
- [Video capture and Widevine levels](https://blog.blazingcdn.com/en-us/what-is-widevine-drm-l1-l2-and-l3-explained)
- [`controlsList` browser support](https://web-platform-dx.github.io/web-features-explorer/features/controls-list)
- [`-webkit-touch-callout` support](https://caniuse.com/mdn-css_properties_-webkit-touch-callout)

## Part F: security audit of the chat and admin files only (29 December 2026)

**The public web pages and the contact form have not been audited.**

A focused pass over the chat and admin PHP files in the package, since no full audit had been done before. Credential storage in `chat-config.php` was intentionally left out, as asked. Items marked Code were only read, not run. Headers may already be added by your server or an `.htaccess` file that was not in the zip.

### 34. An upload is not tied to the chat that made it (Low, test copy)

**Correction:** this was first marked Critical and described as stealing. That was wrong. The upload token is 128 random bits and is given only to the uploader, so another person cannot guess it. My test handed one chat’s token to the other, which an outsider could not do.

What remains true is that the server does not check who uploaded a token. Tying it to the chat is optional extra protection.

### 35. No browser security headers in the PHP files (Medium, Code)

None of the files send `Content-Security-Policy`, `X-Frame-Options` or `X-Content-Type-Options`. This does not expose data by itself, but it removes a safety net if another flaw (such as 34, or the stored name and message content noted in the earlier report) is ever used to run a script.

**Fix:** add these headers to every response, including a frame-ancestors rule so the chat panel cannot be loaded inside another site's page.

### 36. The admin token can be sent as a plain form field (Low, Code, Live)

`chat-manage.php` and others accept the token from `$_POST['token']`, not only the `X-Admin-Token` header. Confirmed live: a request with no header, only that field, was accepted. This is not forgeable by an outside page, since the token itself is still required, but it is more likely to be written to logs or a browser's history than a header would be.

**Fix:** accept the header only, and remove the field everywhere it is still read.

### Checked and not a problem

- The limit on new chats allowed only 10 of 20 simultaneous requests in one run. An earlier run returned server errors under the same kind of load (issue 25 of the chat report), so this is not fully cleared.
- A forged `sessionId` with `../` in it was not able to leave the uploads folder.
- A video finalize call that claimed far more chunks than were actually sent was refused rather than assembling a partial file.
- Password and PIN reset replies read the same whether or not the chat or address exists.
- The remembered-device cookie is already set correctly: HTTPS only, hidden from scripts, and not sent on cross-site requests.

### Not reached in this pass

This covered the chat and admin PHP only. Still to audit: the public web pages and their PHP handlers, including the contact form, uploads and applications, the server's own settings (PHP version, file permissions, backups), and the live site itself rather than the package.

## How this was checked

- PHP 8.3 and MariaDB 10.11 with PHP's built-in server; Chromium at phone size with touch.
- Stand-ins replaced `admin-auth.php`, `chat-admin-profiles.php` and email sending.
- The large integration report was searched for each issue, not read from start to end.
- Not checked: the live site, a real phone, Groq itself, and the public page files.

## Part E: work plan for AI workers

Each task goes to one AI in one chat. Issue 8 needs no work and issue 29 is recorded only.

**Message to send with this report** (change the task number):

> Read the critical warning at the top first. Do Task 13 only, from Part E of the attached report. Read “Rules for every worker”, your task, the Decisions and only the issues it lists. Use the files in the repository.

### Rules for every worker

1. Do only your task. List other problems in your handover.
2. The Decisions are proposals. Verify them; if one is unclear or would change how something works today, stop and ask the owner.
3. Use only free tools and services.
4. Search files by function name instead of reading whole files. Always start from the newest files.
5. Comment your changes, use no emojis, keep existing features working and create no extra documents.
6. Test each “Done when” line. Say what you could not test.
7. End with a short handover: task, files changed, tests, what remains.

**Run one task at a time,** commit after each, and paste the last handover into the next chat.

### With the chat PIN report

Both reports edit the same files, so never run a task from each at once. The two agree on staying signed in and on translation. Tasks 16A and 16B here replace Task 8C there. Run Task 14A here after Task 2A there, and Task 14B after Task 2B, if those are being done.

### Order

| Task | What it covers | Issues | After |
| --- | --- | --- | --- |
| 13 | Collect missing files | 22 | nothing |
| 14A | Device sign-in on the server | 16 | 13 |
| 14B | Device sign-in in the widget | 16 | 14A |
| 15 | Admin name list and small dashboard fixes | 7, 19, 24, 27 | 13 |
| 16A | Record edit and delete events (server) | 1 | 13 |
| 16B | Apply events on both screens | 1 | 16A |
| 17A | Delete pictures, videos and voice messages | 4 | 16B |
| 17B | Audio layout, broken recordings, sideways scroll | 3, 18, 26 | 17A |
| 18A | Transcribe and translate on the server | 2 | 13 |
| 18B | Transcript button on both screens | 2 | 18A, 17B |
| 19A | Bot rules on the server | 5, 23 | 14A |
| 19B | Bot settings and live display | 5 | 19A |
| 19C | Prove the bot on the live path | 5 | 19A, 19B |
| 20 | Review prompt every time | 6 | 16B |
| 21 | Start text, close button, pop-ups, typing check | 9, 17, 21, 8 | 13 |
| 22A | Stop dark mode hiding pictures | 10 | 13 |
| 22B | Shared dark stylesheet | 11 | 22A |
| 22C | Dark mode page by page (five pages per chat) | 11 | 22B |
| 23A | Rehoming contact form | 12 | 13 |
| 23B | Audit every form and dropdown | 13 | 23A |
| 23C | Fix the audit list (three pages per chat) | 13 | 23B |
| 23D | Pet Match spam check | 28 | 13 |
| 24A | Visible code on the services page | 14 | nothing |
| 24B | Floating buttons and wording | 20, 25 | 21 |
| 24C | Make Gift My Adoption work | 15 | 13 |
| 25A | Shared media protection script | 30 | 13 |
| 25B | Protect media files on the server | 30 | 25A |
| 25C | Watermark photos and videos | 30, 31 | 25A |
| 26A | Notification bell and recommendations | 32 | 14B |
| 26B | Tips | 32 | 26A |
| 27A | Translation on the server | 33 | 18A |
| 27B | Language choice and translated messages | 33 | 27A, 16B |
| 28A | Fix the staged-upload and header findings | 34, 35, 36 | 13 |

### Group 13: Get the right files

#### Task 13: Collect missing files

**Issues:** 22. **Run after:** nothing.

**Files:** The repository and live site

**Do**

- Find each file listed in issue 22 and the newest chat-widget.js and accessibility-widget.js. Change no code. If a file exists only on the live site, ask the owner to add it to the repository. If it exists nowhere, say so; the task that needs it creates it.

**Done when**

- Your handover lists where each file is.

### Group 14: Staying signed in

#### Task 14A: Permanent sign-in on the server

**Issues:** 16. **Run after:** 13.

**Files:** chat-start.php, includes/chat-auth.php, chat-remember-device.php, chat-config.php, the email-code files

**Do**

- Build “Staying signed in” under Decisions, reusing the remember-device code.
- Remove the idle and absolute session limits.
- End chat session removes the cookie, the server key and the session.

**Done when**

- With the server clock moved 60 days ahead, the same browser needs no code.
- Another browser is asked for a code.
- After End chat session the old session and cookie are refused.


#### Task 14B: Permanent sign-in in the widget

**Issues:** 16. **Run after:** 14A.

**Files:** chat-widget.js (renderPreChatGate, resumeStoredChat, endChatSession, apiGet, apiPost)

**Do**

- On a 401, renew silently from the cookie and retry.
- Test the End chat session button on a phone and replace its browser pop-up with an in-chat confirmation.

**Done when**

- Closing the tab and returning opens the chat with no code.
- End chat session works and the next visit asks for a code.


### Group 15: Admin dashboard basics

#### Task 15: Admin name list and small dashboard fixes

**Issues:** 7, 19, 24, 27. **Run after:** 13.

**Files:** adopt/admin/index.html (loadAdminProfilesForSelect, upgradeNativeSelectsToCustom, initCustomSelects, initChatPanel)

**Do**

- Rebuild the modern list after its options load or change, and keep it in step with the profile menu.
- Attach the change handler once.
- Hide DBG unless `?debug=1`.
- Use one default for the language tag and line.

**Done when**

- All admins are listed, one can be chosen and a chat claimed, also after switching panels three times.

### Group 16: Live edits and deletes

#### Task 16A: Record edit and delete events (server)

**Issues:** 1. **Run after:** 13.

**Files:** chat-setup.php, chat-message-edit.php, chat-message-delete.php, chat-poll.php, chat-admin-poll.php

**Do**

- Extend `chat_events` with the two event types and a message ID, with a safe upgrade for the existing table.
- Return the new text with the event to both pollers; never return deleted or original text to customers.

**Done when**

- After an edit, the other side’s next poll contains the event.

#### Task 16B: Apply events on both screens

**Issues:** 1. **Run after:** 16A.

**Files:** chat-widget.js (handlePollResult, renderMessage), index.html (admin poll handling, message renderer)

**Do**

- Update only the changed bubble, keeping scroll position and any open composer.

**Done when**

- Edits and deletes show within 5 seconds in both directions without refresh.

### Group 17: Media messages

#### Task 17A: Delete pictures, videos and voice messages

**Issues:** 4. **Run after:** 16B.

**Files:** chat-widget.js (renderMessage, deleteOwnMessage, toggleActionsVisible), index.html (message renderer, deleteAdminMessage)

**Do**

- Add the tap strip under each media bubble and reuse the text bubble’s show and auto-hide behaviour.
- Remove the permanent admin Delete button.

**Done when**

- Each media type can be deleted on both sides, and tapping the media still plays or opens it.

#### Task 17B: Audio layout, broken recordings, sideways scroll

**Issues:** 3, 18, 26. **Run after:** 17A.

**Files:** chat-widget.js (renderMessage, injectStyle, toggleRecording), chat-upload-temp.php, chat-config.php

**Do**

- Stack player, button and panel.
- Find why old recordings fail and fix the cause; show “Recording unavailable” for files that cannot be recovered.
- Keep all content within the panel.

**Done when**

- No sideways scroll at 320px; a new recording plays on both sides.

### Group 18: Transcription and translation

#### Task 18A: Transcribe and translate on the server

**Issues:** 2. **Run after:** 13.

**Files:** chat-transcribe.php, chat-transcript.php, chat-config.php, chat-setup.php

**Do**

- Keep one endpoint. Accept either a valid customer session for that chat or the admin token.
- Check for the Groq settings in the live chat-config.php. If missing, add the key, model (`whisper-large-v3-turbo`) and address; the owner supplies a free key from console.groq.com.
- Save results per message and language.
- Return a plain message when the free limit is hit.

**Done when**

- Both kinds of user get a transcript in their language.
- A second request does not call Groq again.

#### Task 18B: Transcript button on both screens

**Issues:** 2. **Run after:** 18A, 17B.

**Files:** chat-widget.js (handleTranscriptClick, showTranscriptPanel), index.html (same names)

**Do**

- Remove generateTranscriptClientSide and the Transformers script.
- Add the admin “Translate to” choice with the modern dropdown.
- Show errors under the message, not in pop-ups.

**Done when**

- No pop-up appears and Spanish to English works in both directions.

### Group 19: Chatbot

#### Task 19A: Bot rules on the server

**Issues:** 5, 23. **Run after:** 14A.

**Files:** chat-start.php, chat-send.php, chat-config.php, chat-bot-profile.php

**Do**

- Follow the bot table in Decisions.
- A return from the start screen reopens the chat once and notifies the team once.

**Done when**

- Each row of the table gives exactly one message.

#### Task 19B: Bot settings and live display

**Issues:** 5. **Run after:** 19A.

**Files:** index.html (bot settings, loadChatBotProfile), chat-widget.js (handlePollResult)

**Do**

- Add the missing fallback welcome field and check that every field saves and reloads.
- Show bot messages that arrive after a reopen without a page reload.

**Done when**

- Saved text is what customers receive.

#### Task 19C: Prove the bot on the live path

**Issues:** 5. **Run after:** 19A, 19B.

**Files:** chat-bot-profile.php, index.html, chat-config.php

**Do**

- Make sure the save file stores the per-reason messages as lists, and repair an already saved file.
- Save all messages in the dashboard, then chat as a new and as a returning customer and record each moment.

**Done when**

- Every row of the bot table gives its message on the live site.


### Group 20: Review prompt

#### Task 20: Review prompt every time

**Issues:** 6. **Run after:** 16B.

**Files:** chat-widget.js (handlePollResult, buildTicketClosedCard, buildRatingForm, dismissStaleTicketClosedPrompt), chat-rate.php

**Do**

- Add each new prompt at the bottom and remove older unanswered ones.
- Tie a review to its closure.

**Done when**

- Close, ignore, return, close again: a prompt is at the bottom each time, also after reload.

### Group 21: Chat widget look

#### Task 21: Start text, close button, pop-ups, typing check

**Issues:** 9, 17, 21, 8. **Run after:** 13.

**Files:** chat-widget.js (renderLauncher, injectStyle), homepage index.html styles

**Do**

- Use the exact text in issue 9.
- Style the close button so page styles cannot change it. Leave the see-through setting exactly as it is.
- Replace pop-ups in the widget with in-chat messages.
- Only check typing and recording indicators; fix them only if broken.

**Done when**

- The homepage close button looks like the one on the services page, and the see-through setting still works.

### Group 22: Dark mode

#### Task 22A: Stop dark mode hiding pictures

**Issues:** 10. **Run after:** 13.

**Files:** Homepage index.html styles

**Do**

- Find the dark-mode safety-net rules that strip background images, remove that part, and override only the light gradients. Keep images under a see-through overlay.

**Done when**

- Hero photo visible with dark mode on and off.

#### Task 22B: Shared dark stylesheet

**Issues:** 11. **Run after:** 22A.

**Files:** accessibility-widget.js, a new assets/css/dark-mode.css, homepage index.html

**Do**

- Move the homepage’s dark rules into the shared file and have the widget load it.
- Cover shared header, footer, cards, forms and dropdowns.

**Done when**

- Homepage looks the same; one other page now turns dark.

#### Task 22C: Dark mode page by page (five pages per chat)

**Issues:** 11. **Run after:** 22B.

**Files:** dark-mode.css and the five pages in that batch

**Do**

- First list every page that loads the widget. Then fix unreadable or unchanged areas, five pages per chat, until the list is done.

**Done when**

- Every listed page is readable with pictures visible.

### Group 23: Forms and dropdowns

#### Task 23A: Rehoming contact form

**Issues:** 12. **Run after:** 13.

**Files:** rehoming-resources/index.html, contact-us/index.html, contact-us/contact-handler.php, contact-us/contact-config.php

**Do**

- Send through the same handler as Contact Us, with the same spam protection and fields.
- Use the modern dropdown for Pet type.
- Remove the “ready to send” text.

**Done when**

- A test message arrives in the same place as a Contact Us message.
- A failure keeps the typed text.

#### Task 23B: Audit every form and dropdown

**Issues:** 13. **Run after:** 23A.

**Files:** All public and dashboard pages (read only)

**Do**

- List each form that does not reach a server and each old-style dropdown, with page and line. Change nothing.

**Done when**

- The list is in your handover.

#### Task 23C: Fix the audit list (three pages per chat)

**Issues:** 13. **Run after:** 23B.

**Files:** The pages in the list

**Do**

- Fix as in 10A.

**Done when**

- Every item in the list is done and tested.

#### Task 23D: Pet Match spam check

**Issues:** 28. **Run after:** 13.

**Files:** pet-match/index.html, pet-match-submit.php, chat-config.php

**Do**

- Check the live keys. If they are placeholders, ask the owner for free Cloudflare Turnstile keys and add them. Keep the check switched on.

**Done when**

- A real test request is accepted and appears in the dashboard.

### Group 24: Website pages

#### Task 24A: Visible code on the services page

**Issues:** 14. **Run after:** nothing.

**Files:** services/index.html and pages sharing its header

**Do**

- Repair the broken comment described in issue 14 without removing the notification panel.

**Done when**

- No code shows on phone or desktop.

#### Task 24B: Floating buttons and wording

**Issues:** 20, 25. **Run after:** 21.

**Files:** chat-widget.js, accessibility-widget.js, pages with “Signin”

**Do**

- Let page content scroll clear of the floating buttons; keep the swipe-to-hide feature.
- Use “Sign In”.

**Done when**

- No button or text is stuck under a floating button.

#### Task 24C: Make Gift My Adoption work

**Issues:** 15. **Run after:** 13.

**Files:** gift-my-adoption/index.html, adoptions/status/adoption-status-check.php, adoptions/applications/

**Do**

- Make the lookup use the same check as the adoption status page; ignore spaces and letter case. Keep its rate limit.
- Then finish every other step on the page and test it.

**Done when**

- A real code opens its application; a wrong one gets a clear message.
- Registry create, edit and share work.

### Group 25: Image and video protection

#### Task 25A: One shared protection script

**Issues:** 30. **Run after:** 13.

**Files:** a new assets/js/media-protect.js, accessibility-widget.js (to load it)

**Do**

- Build the right-click, long-press, drag and video-control rules under Decisions, including for media added after the page loads. Test iPhone and Android separately.
- Do not block text selection, links, scrolling, playing or the chat’s tap-to-delete strip.

**Done when**

- On a phone and a computer, no save option appears on a picture or video, and both still open and play.

#### Task 25B: Protect the files on the server

**Issues:** 30. **Run after:** 25A.

**Files:** access rules for the image and video folders

**Do**

- Refuse requests coming from other sites, while keeping your own domains, direct page loads and link previews working.
- Do not change the signed access planned for private chat media.

**Done when**

- Pictures load on every page of the site and not when embedded on another site.

#### Task 25C: Watermark photos and videos

**Issues:** 30, 31. **Run after:** 25A.

**Files:** a PHP watermark script using the free GD library, the pet photo upload code, media-protect.js

**Do**

- Watermark new pet photos when uploaded.
- Convert existing ones once, after moving the originals outside the website folder; never watermark a file twice.
- Show the watermark layer over videos, including in full screen where the browser allows it.

**Done when**

- Saved and screenshotted pet photos show the watermark, and the originals still exist.

### Group 26: Notification bell

#### Task 26A: Bell, panel and recommendations

**Issues:** 32. **Run after:** 14B, and the PIN tasks of the chat PIN report.

**Files:** chat-widget.js (header, buildOptionsSheet, injectStyle)

**Do**

- Build issue 32: bell, badge, panel, and the three recommendations with links to their settings.
- Read the real PIN, lock and language state; never guess it.

**Done when**

- With two unfinished recommendations the badge shows 2; finishing one shows 1; tips never count.
- Each recommendation opens its setting.

#### Task 26B: Tips

**Issues:** 32. **Run after:** 26A, and the chat features they describe.

**Files:** chat-widget.js, accessibility-widget.js (read only)

**Do**

- List every user feature of both widgets, test each, and add a short tip only for those that work.

**Done when**

- No tip describes a missing or broken feature.

### Group 27: Translation

#### Task 27A: Translate and save on the server

**Issues:** 33. **Run after:** 18A.

**Files:** a new chat-translate.php, chat-update-language.php, chat-setup.php, chat-config.php

**Do**

- Use the free Groq key on the server only; follow the limit-saving rule under Decisions.
- Accept only a signed-in customer for their own chat, or an admin.
- Treat message text as text to translate, never as instructions.

**Done when**

- Spanish to English and back works, and a repeat does not call Groq.

#### Task 27B: Language choice and translated bubbles

**Issues:** 33. **Run after:** 27A, 16B.

**Files:** chat-widget.js (renderMessage, language dropdowns), index.html (message renderer)

**Do**

- Show the translation with “Show original”.
- Add the admin language dropdown and make the customer’s choice save.

**Done when**

- Both directions read correctly on screen and survive a reload.

#### Task 28A: Fix the staged-upload and header findings

**Issues:** 34, 35, 36. **Run after:** 13.

**Files:** chat-config.php (chatResolveStagedToken, chatIsAdminAuthenticated), chat-upload-temp.php, chat-upload-video-chunk.php, chat-send.php, chat-admin-reply.php, every admin and customer PHP file (headers)

**Do**

- Tie each staged upload token to the session that created it; refuse it for any other chat.
- Add the security headers from issue 35 to every PHP response in one shared place.
- Accept the admin token from the header only.

**Done when**

- A token staged in one chat cannot be attached to another.
- The new headers appear on every response.
- A request with the token only as a form field is refused.


### After the last task

Give a fresh AI this report and ask it to re-check every “Done when” line and list failures. Then try it on your own phone and the live site.
