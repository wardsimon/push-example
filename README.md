# Push Studio
A public, browser-based Web Push demo. Simulation is public and sends nothing. Real test delivery is restricted to the configured signed-in demo owner through a minimal Sites Worker.

## Build and configuration
No dependencies. Node 24+. Run `npm run keys` for fresh VAPID P-256 and vault AES-256 values; never reuse another project's credentials. In native Sites environment configuration, provide:
- `PUSH_ENABLED`: true to activate.
- `PUSH_OWNER_EMAIL`: exact email of the only approved account, configured privately.
- `PUSH_VAPID_PUBLIC_KEY`, `PUSH_VAPID_PRIVATE_JWK`: matching public and private pair (private JWK is secret).
- `PUSH_VAPID_CONTACT`: operator-controlled HTTPS contact URL.
- `PUSH_VAULT_KEY`: independent base64url 32-byte secret.

The Site must use trusted Sites ingress, which supplies authenticated identity headers; do not deploy this adapter behind an untrusted proxy. The authorized email is not in source or response. A Sites-managed non-static hosting manifest is required for publication. `npm run build` produces a self-contained ES module at dist/server/index.js with embedded static assets. `npm test` uses generated keys, synthetic subscriptions and injected provider transport. No provider requests.

## Flow
1. Public status displays only whether the current browser is authorized; only the allowed signed-in visitor gets the public VAPID key. No identities in responses.
2. Explicit permission and subscription. POST /api/enroll validates the known provider endpoint and P-256 keys, then seals the subscription into an AES-GCM proof bound to signed-in user ID, Site origin and VAPID public key. Valid for at most 15 minutes; held in tab memory only.
3. Explicit test POST sends only the proof and current browser subscription fingerprint, not an arbitrary payload/destination. Owner authentication, same-origin and custom-header checks, proof expiry and fingerprint checks, strict endpoint allowlist, encryption and VAPID signing. Provider acceptance is not proof of OS display. No retry.
4. Remove enrollment clears proof and unsubscribes browser. Reload clears tab proof. A stolen proof could still be used by the same authenticated owner before expiration; immediate server revocation/replay fencing would require durable storage. Owner-only testing and short proof life constrain risk.

## Diagnose delivery

**Tab enrollment** matches the local browser subscription fingerprint (endpoint and encryption keys) to the current tab's sealed proof before sending. This is not an account device registry and has no server persistence. A changed or missing subscription requires explicit reconnection.

**Test local notification** only calls the browser display API. **Send test notification** sends one generic encrypted Web Push through the provider. **Check browser receipt** reads the latest volatile receipt from the current controlled service worker; it is not uploaded or persisted and can disappear on worker restart. Repeated valid pushes get separate generic local notification tags, while existing notification tags remain compatible. **Simulation** only updates its own in-page result. Neither provider acceptance nor a successful display request proves that an OS notification appeared.

## Limits
No DB, user storage, push endpoint logs, background sends, or provider analytics. Per-isolate rate limit (one/minute and five/day) is best-effort and resets on isolate replacement/scaling. It is not a durable quota. Public visitors cannot send actual notifications. Use this owner-only demo as an example, not a public notification relay. Browser permission remains after unsubscribe; revoke in browser settings. iOS/iPadOS requires the installed Home Screen PWA for Web Push; physical device and live provider delivery are not tested here.

## Reusable components
`src/transport.ts`: fixed encrypted payload transport, provider allowlist, RFC 8291 and RFC 8292.
`src/configuration.ts`: validated caller-supplied key configuration.
`src/stateless.ts`: modular request handler and short-lived encrypted enrollment.
`src/repository.ts`: typed atomic persistence interface and development memory adapter (not used by Sites).
For production applications requiring durable subscriptions/revocation/rate limits, implement the repository interface with atomic cross-instance CAS and secure authorization. No open-source license has been selected. See PROVENANCE.md for licensing status.
