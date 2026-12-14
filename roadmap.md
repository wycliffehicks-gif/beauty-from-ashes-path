# Roadmap

## Open
- [ ] Phone-friendly tester sign-in: make the typed 6-digit code primary. Waits on Carl setting up an email sender domain he owns (default sign-in emails contain only a link, no code); then scaffold branded auth emails that print the code and promote the code form. Link sign-in, return-to-page and existing records already preserved; 52 sign-in tests pass.
- [ ] ChatGPT connector (signed-in MCP): paused. ChatGPT can only reach a published app, and publishing is not approved; its sign-in step also needs the code fix above.

## Private fictional-testing sign-in simplification
- [x] Keep routine synthetic-only conversation testing available without an account at `/conversation-preview` and link it from the private sign-in screen.
- [x] Replace the private tester password form with existing-account six-digit email-code authentication; keep public sign-up disabled.
- [x] Preserve persisted/refreshed sessions, existing tester/reflection/thread records, server ownership/admission checks and all AI/voice/publication restrictions.
- [x] Verified 3,628 full-suite tests passed (948 optional environment-specific SQL tests skipped), 47 focused sign-in tests, four isolated saved-reflection browser scenarios, strict TypeScript, and a real local unauthenticated mock send/save with zero Auth requests. Actual hosted mailbox delivery was not exercised.

- [x] Use “Continue” with the persistent “Answering is optional.” helper on shared question screens.
- [x] Add visible, mobile-safe Home, Settings, Back, and Support labels to existing header controls.
- [x] Add the current stage label and accessible value text above existing progress ticks.
- [x] Add `PILOT_FOLLOW_UP.md` with the owner-approved evidence checklist and deferred decisions.
- [x] Add focused regression coverage and run the requested tests, typecheck, build, and browser layout checks.
- [x] Keep the project private and unpublished; preserve content, state, identity, and runtime settings.

## P3b — isolated fictional staging
- [x] Assess remaining blockers: Cloud healthy and local preview opens without page errors; HISTORICAL (resolved 26 Oct): fictional sessions and locked-thread test were then blocked; both later completed. No denied action retried.
- [x] Fence cancelled navigation, use confirmed same-thread reopen revisions, show modal failure and reconcile initial preference without retry loops; offline component checks remain separate from signed-in evidence (HISTORICAL: Auth acceptance was then blocked; resolved).
- [x] Reject noncanonical sealed-token segments/encoding/IVs; preserve active/saved behavior (268 conversation tests passing).
- [x] Repair reusable per-thread authority export; independent round-trip/revoked-lineage regressions pass (262 conversation tests).
- [x] Verify the approved baseline and connect required Cloud infrastructure.
- [x] Implement staging-only verified identity; identity-only default within approved scope, no profiles (HISTORICAL: real-session evidence was then blocked; resolved).
- [x] Implement owned server snapshot/deletion adapter and transactional non-content admission ledger (HISTORICAL: authenticated acceptance was then blocked; resolved).
- [x] Apply locked schema and verify anonymous denial; add 15 pure fictional admission-rule regressions.
- [x] Connect isolated staging adapter to existing service authority; participant/model/real voice remain off.
- [x] Verify O01–O08 against real fictional staging accounts and database concurrency (completion pass 26 Oct 2026 UTC: handler 6/6, HTTP 26 + UI 22 = 48, thread-row-lock expiry, closure probe).
- [x] Record coherent current checkpoint and labelled historical evidence, limits and rollback; retain all prior work.
- [x] HISTORICAL (resolved): supported fictional sessions obtained via temporary email sign-in with public sign-up closed.
- [x] HISTORICAL (resolved): sign-up closed with Carl's approval; menu route was unavailable and is no longer needed.
- [x] Implement exact fictional excerpt preview/drift, owned saved-list/reopen and existing separate-settings wiring.
- [x] Repair saved equivalence, auth/clear fences, pending Stop/Delete, unsaved switch decisions, draft preservation and lost-response recovery.
- [x] Run conversation/server-double regressions and actual service-record database concurrency/argument checks.
- [x] Authenticated O01–O08 (23/23) and signed-in 390/1280 keyboard UI (14/14) passed with fictional A/B/C, 26 Oct ~02:30 UTC; accounts deleted, admissions closed, email sign-in OFF.
- [x] Thread-row-lock expiry (temporary helper 0008, removed 0009) and real-session dispatched-then-Delete/Stop uncertain hold passed.
- [x] P3b technical gate accepted for isolated fictional staging after independent review (26 Oct 2026). Not covered: real devices, screen readers, microphone/audio, real model, RAW provider payload capture, login-screen UX. Later, separate scope: content/tone review, paid new model/voice tests, participant activation.
- [x] Deterministic locked-owner expiry-wait check passed via Carl-authorized temporary service-only helper (0006), removed in 0007 (26 October).
- [x] HISTORICAL (resolved): public sign-up was open; closed before any account was created.

## P4 — direct provider adapter + controlled evaluator (REPAIR SYNCHRONIZED, 26 Oct 2026)
The tested 19-file repair is applied at `80d00f26c6459ef80d486cf12a9c9d1d7122500d` and synchronized with Lovable. GitHub write access is restored. Exact-dependency local production build and native Bun offline validation now pass; see the 26 October verification-v3 record for final test evidence and limits.
- [x] Apply the exact verified forward repair without history rewrite, deletion or unrelated source changes; verify GitHub/Lovable commit synchronization. No Lovable agent edit request or paid provider call was used.
- [x] Extract neutral provider types and preserve the approved policy/context boundary; staging still uses the mock.
- [x] Implement direct OpenAI Responses with strict structured output, explicit model/tier, no provider memory/tools/retry and whole-operation cancellation.
- [x] Repair exact full-wire UTF-8 bounds/hashes, decoded secret screening and usage validation.
- [x] Require a separate server-controlled approval grant bound to exact manifest bytes; registry ships empty. Enforce expiry and stop conditions before every dispatch.
- [x] Persist single-host budget/run/count/case identity and unique receipts across restarts. Preserve uncertain holds. Capture each admitted request and outcome durably.
- [x] Validate the unapproved nine-turn draft: 64,000 complete wire bytes + 4,096-token engineering framing allowance, output 1,200, deadline 45 seconds, no retries; USD 0.082008 conservative reservation under proposed USD 0.10 cap. Approval/expiry remain null.
- [x] Local verification: 398/398 assertions (351 repository checks +47 preserved independent diagnostics), scoped strict TypeScript and actual Node+tsx CLI; zero real OpenAI calls. Evidence: `artifacts/conversation-eval/offline-validation-v2/`.
- [x] Full default production build with exact frozen-lockfile dependencies and native Bun offline CLI verified locally without Lovable edit credits; no live provider call or deployment. Final verification is in `artifacts/conversation-eval/offline-validation-v3/verification.json`.
- [ ] After separate bounded paid-test approval and an execution environment is available: run nine real turns, review every response using the rubric and reconcile accounting. Participant AI, real voice and publication remain OFF.


## P5 — offline voice preparation (26 October 2026)
- [x] Prepare asynchronous admission/capture/connection/playback lifecycle with deliberate Start/Resume and independently confirmed shutdown.
- [x] Handle late permission, late unmute, failed shutdown/retry, removed microphone tracks, and old connection events without false closure assurance.
- [x] Prepare explicit browser capture adapter; no recording, transport, provider call or application route activation.
- [x] Independently review the new code and verify 48 focused offline behavioral checks.
- [x] Bind the asynchronous controller to the exact shared conversation service model; fence selected versus resource-owning thread identities, pending typed work, recreated records and superseded navigation.
- [x] Keep failed cancellation visible until explicit retry; revalidate after final input enabling and require confirmed cleanup before releasing ownership.
- [x] Restore preview/staging dialog focus, initially focus Cancel for staging destructive actions, and expose accurate accessible rename errors; verify 20 local Chromium keyboard/mobile-width checks with transport blocked.
- [x] Verify 441 conversation tests across 24 files (including 90 P5 checks), strict TypeScript, production build and scoped lint. Preserve the earlier full-app regression baseline separately; see offline-validation-v4 and `docs/pilot/conversation/CONTINUE_HERE.md`.
- [x] Prepare inactive controlled voice UI with authoritative pending-input/cleanup states, distinct lifecycle controls, preserved cancellation access and bounded keyboard-focus recovery.
- [x] Close the active-unmute expiry/deletion race; five regressions fail before the fix and pass afterward. Preserve recreated records and unconfirmed input state.
- [x] Record a proposed server/session contract and acceptance checklist without choosing a provider/budget or activating any approval gate.
- [x] Verify 464 conversation tests across 25 files, full strict TypeScript, production build, scoped full lint and 25 local Chromium controls checks with current styles; see offline-validation-v5.
- [x] Implement inactive server admission checks with strict request/evidence binding, nonrenewing deadlines, exact claim cleanup identity and terminal explicit-retry closure; 31 new fictional tests include independent expiry-race repairs.
- [x] Preserve P3b accepted status and original v5 attribution in continuation documentation; prepare comprehensive new-chat handoffs without changing runtime policy or approval gates.
- [x] Implement and fixture-test inactive concrete AES-GCM/HMAC verification with fresh mandatory Auth/current-record ports, exact pre-existing issuance registration, separate attempt-bound voice approval and nonrenewing deadlines; actual production ports remain unwired.
- [x] Independently review the durable atomic-store contract, including proof bridge, compatible locks, quota/attempt uniqueness, expiry after waits and close tombstones; no SQL/migration applied. See offline-validation-v7 and the current continuation marker.
- [x] Draft/review an isolated proposed SQL/RPC package and inactive request-bound proof adapter; 43 new bridge checks and 579/579 conversation tests pass with strict TypeScript, scoped lint and production build. At that checkpoint SQL/rollback fixtures were unexecuted; the later WASM evidence below supersedes sequential/role execution only. SQL remains outside the migration journal; see offline-validation-v8.
- [x] Prepare disposable native/WASM SQL harnesses. Execute PostgreSQL18.6/PGlite0.5.12 installation, 57 sequential assertions and 145 actual role checks; confirm rollback leaves 14 tables empty. Correct two fixture defects; admission algorithms unchanged. See offline-validation-v9.
- [ ] Run the prepared 12 native multi-session cases under a suitable nonroot PostgreSQL environment; current native preflight is unavailable. WASM and harness process-double checks are not concurrency evidence. Do not use the connected project or recreate closed P3b accounts.
- [ ] Implement and verify production Auth/snapshot/issuance and durable atomic admission-store ports for the concrete developer voice route; actual transaction/HTTP acceptance, production proof/revocation wiring and separate concurrent-capacity/settlement limits remain unimplemented. Checked eligibility supplies no dispatch permission or database guarantees.
- [ ] Select and implement a bounded developer provider route and server admission/accounting, wire the prepared coordinator, and obtain real-device/played-audio/provider-termination evidence under separate live-test approval before accepting voice.

## BFA-PRIVATE-BIRTHDAY-20261126-01 — one private typed acceptance test
- [x] Stopped at the missing server-only credential-alias prerequisite before tester creation, Prepare, or Send; zero provider calls, no retry, substitute, participant activation, voice, or publication.
- [x] Verify the required hosted revision, prior-use absence, real Auth session columns, P3b protections, and exact SQL draft hashes.
- [x] Install both approved service-only SQL controls transactionally after direct-connection privilege failure rolled back; preserve all prior records.
- [x] Closed with no grant, active allowlist/tester, server material, temporary flags, or browser session created; zero approvals, holds, dispatches, receipts, or thread revisions from this run.
