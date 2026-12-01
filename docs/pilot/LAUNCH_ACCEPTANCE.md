# Beauty from Ashes · Launch acceptance

A new visitor should be able to use three complete days for free. The invited pilot should let someone continue through all ten without paying. The intended paid experience also includes returning after Day 10 for a brief, optional **Return and Reflect** check-in. The price, payment schedule, duration of paid access and allowance for new AI readings are open. The pilot continuation button grants local access only.

## Run the automated checks

Use the **Release acceptance** GitHub Actions workflow for the candidate revision. It installs the app’s frozen Bun lockfile and runs with fictional configuration. It uses an in-memory PostgreSQL engine, disposable native PostgreSQL databases and Chromium. A complete pass requires each applicable job and step to succeed. Record the workflow run and commit alongside any manual results.

| Test | What to exercise | Passing result |
| --- | --- | --- |
| Types, startup and production builds | Type-check the app and verification code. Build with the default configuration and the private cloud configuration. Start the built Node server. | The builds and server start succeed. Named pages, assets, service worker and manifest load. Participant AI refuses a request while the release switches are closed. |
| Ten-day journey | Enter through the home page. Complete adult onboarding. Move through all ten days, leave, reload and return. Try a direct day or reflection link before device access finishes loading. | Days 1–3 open immediately. Day 4 is the first continuation screen. Later days wait for the access check. An invited tester can continue free. Existing pilot access, recorded answers and completed days survive the change. |
| Completion and private writing | On a narrow screen, finish Day 10, revisit a day, open the closing reflection, export and open the printable version. Leave a fictional note unsaved and return. | Each day’s selected answers appear under the correct day. Unsaved writing is absent from downloads, print and a later visit. Skipping writing still permits completion. |
| Loss of connectivity | With the service worker controlling the page, disconnect Chromium and follow Support & Safety. Reconnect and reopen Support. In the reading controller, reopen an exact saved reading or a previously chosen written reflection while availability is pending, then repeat with different answers. | Offline Support opens without a cached support page and lists the reviewed contact options. Reconnection restores the regular page. A matching saved reading or chosen written reflection permits continuation immediately. Different answers cannot retrieve the earlier reading. Rereading triggers zero generation requests. |
| Private typed conversation | Open and close the private test gate in the fixture. In the signed-in view, prepare one fictional message, click Send twice, lose an acknowledgement, close the view during a send, or revoke admission after preparation. | One approved successful send produces exactly one user turn and one reply on the original thread. Closure prevents new sends. An uncertain result preserves its hold and draft and causes no automatic retry. One thread’s grant cannot fund another. |
| Concurrent accounting | Race two fictional database sessions through reservation, sending, settlement, expiry and stopping. Test access by the correct owner and role. | The database makes one spending decision per request. Confirmed usage settles once. Uncertain holds and historical entries survive closure. A second user cannot use the first person’s allowance. |
| Voice controls and accessibility | Exercise keyboard focus, enlarged text, forced colours, reduced motion, interruption, mute, stop and switching back to typing with fictional audio resources. | The status and available actions reflect the session state. Focus lands on a usable control after dialogs close. Stopping or leaving releases the fixture resources. |

## Hosted private text · One real acceptance test

Use the editor-linked hosted preview for the designated project and a valid approval for this specific run. The closed November 27 run is historical. A live test needs an existing supported operator path to the preview controls, one admitted fictional tester, the current cost cap and an expiry. Keep public signup disabled, anonymous access off and participant AI closed.

1. Record the baseline preview and existing-user email settings, counts of active admissions and unused approvals, and the new run identifier. Prepare only the new run’s temporary access. Keep passwords, keys, session tokens and private writing out of evidence.
2. Open `/conversation-staging` in the designated private preview. If this browser asks for the adult and use agreements, complete them. The same tab returns to staging. When the test is open, use **Tester email**, **Password**, then **Sign in for fictional testing**. Choose **New conversation** and enter the approved fictional text. Select **Prepare fictional message**. Use **Test operator details** to bind this reviewed message, thread, session and expiry to its one-use funding.
3. Select **Send reviewed message** once. Pass only when the visible thread shows the exact fictional message and its reply, and the same request has one reconciled usage record within its approved cap. If the response is uncertain, record that outcome and retain the hold for reconciliation.
4. Sign out. Restore the temporary preview settings and revoke any admission or unused funding granted solely for this run. Record the expiry of any separately authorized continuing tester access. Reopen the ordinary hosted view and verify **Private testing is closed.** Check the counts against that expected baseline, preserve accounting history and record the result.

## Return and Reflect · After Day 10

The invited pilot has a **Return and Reflect** entry on the journey home after all ten days are complete on this device. A person can reread a completed day, consider a question from Day 10 or open an existing practice. The reading uses the same current choices and spiritual preference as the journey export. Selecting an earlier day performs no generation and does not change journey progress.

The fictional check-in fixture also reopens two explicitly saved entries, cancels a deletion, and retries a failed deletion for one selected entry. The save check verifies that raw replies and extra operation fields stay outside the record. The browser fixture keeps entries in memory for the visit. The storage regression suite uses a file-backed PostgreSQL database and fictional authenticated sessions. The hosted walkthrough uses the existing invited tester and the project's private database.

| Private storage case | Expected result |
| --- | --- |
| Save, sign out and return | Explicitly save a fictional check-in. Close the database, reopen it and sign in again as the same admitted owner. Reopen the saved fields without generating a reading. |
| Switch accounts or lose admission | A signed-out, expired or revoked session cannot reopen the entry. A second admitted account cannot list, read or delete the first account’s reading. |
| Retry and delete | Retrying the same save produces one record. Deleting the selected entry removes its saved text. A delayed save cannot bring it back. Other entries remain available. |

In the private preview, open `/saved-reflection-staging` and sign in as the admitted fictional tester. Save the displayed sample, sign out and verify that the sample is hidden. Sign back in as the same tester, reopen the sample, compare its reading and closing with the original, then delete that sample and check again after a reload. Record which steps passed in the hosted browser. This walkthrough reserves one fictional sample per account. New provider-backed check-ins and continuing commercial access have separate acceptance cases.

The optional closing reflection **What Has Shifted** remains a complete stopping point. A later **Return and Reflect** visit starts with what the person brings that day. These cases define acceptance for the planned ongoing benefit.

| Scenario | Passing result |
| --- | --- |
| Invited pilot return | Complete all ten days with pilot access. Open Return and Reflect from home, choose a completed day, revisit the page and go back to the journey. Check direct entry with incomplete progress and after pilot access ends. Only eligible visitors can open readings. An unavailable selected AI reading stays unavailable. |
| Finish and return another day | A person with continuing access can choose a new check-in after Day 10. They can also leave, revisit a completed day or reread a saved reflection. Rereading makes zero generation requests. |
| Name what feels present | A person can select a feeling, including “not sure,” and optionally choose the kind of support they want. The short reading responds to the current selection and honours their spiritual preference. It invents no personal history. |
| Skip or answer once | The single reflection question is optional. Skipping still yields a fitting closing. A brief written reply can inform that closing when the person consents. No second question is required. |
| Save, leave and return | A person can choose whether to keep the reflection. Leaving an unsaved check-in discards its draft. A later visit starts fresh. Saved material stays scoped to its owner and does not silently become input for a later reading. |
| Stop, change spiritual preference or delete | Leaving a check-in or changing spiritual preference signals pending work to stop. A late response cannot appear in a new visit or under a different preference. Removing a saved item preserves unrelated usage history. |
| Access, privacy and usage | Check a valid entitlement, expired access and an exhausted allowance in the sandbox when the offer is defined. A double click or refresh never bills twice. Service failures preserve choice, accurately explain availability, and offer a way back or out. |
| Content and support | With fictional examples for grief, uncertainty, spiritual preference and an immediate safety concern, check relevant wording, optional practices, a clear support/exit path and the reviewed safety response. Record the human reviewer’s decision before acceptance. |

## First-sale evidence that needs a person, device or completed integration

| Where | Test to run | Passing result and evidence |
| --- | --- | --- |
| iPhone Safari and Android Chrome | Complete onboarding, a free day and the Day 4 boundary. Resume after quitting. Finish a returning check-in. Test the onscreen keyboard, enlarged text, VoiceOver or TalkBack, and unreliable connectivity. | The person can reach the last answer and main action, understand focus/announcements, and pick up at the expected place. Record device, OS, browser, revision and result. |
| Participant text | With a separately enabled test configuration, try typed conversation as the intended user. Include refusal of advice, optional faith, a stop request, support and isolation between accounts. | A real reply renders in the right conversation. The app respects choices, keeps private material scoped, and recovers from a failure. Carl reviews representative actual replies for fit with the BFA/SRT voice. |
| Live voice | With a bounded voice allowance and real devices, test microphone refusal and grant, heard audio, interruptions, headphones, app backgrounding, mute, stop, switch to typing, loss of network and sign-out. | Voice starts after consent. The person can hear the response, stop capture and playback, and see the device microphone indicator clear. Server session closure and usage agree with the observed session. |
| Commerce sandbox | Once the offer and processor are selected, exercise success, cancellation, failure, pending payment, delayed or duplicate confirmation, and restore after reinstall or on a second device. Check another account and applicable refund/access rules. | Only verified payment gives paid access. Duplicate confirmations cannot grant access twice. Restore recovers the buyer’s entitlement without moving private writing to another person. Sandbox tests charge no real card. |
| Release and rollback | Rehearse disabling typed/voice sending on the candidate. Check the ordinary journey and saved reading with services unavailable. Review account settings, customer-facing terms, privacy language and support entry points against the real offer. | Disabling a service prevents new spending, preserves holds and settled history, and leaves a usable exit or return path. Publishing is a separate owner decision. |

For each manual test record **revision, environment, date, expected result, observed result and pass / fail / blocked**. For paid operations include the non-secret request reference and reconciled cost. A simulated reply, desktop viewport or pilot unlock provides evidence only for the scenario it exercises.
