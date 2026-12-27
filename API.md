# API boundary

Authentication and consent: trusted Sites identity id and exact configured owner email; public status never exposes email or id. POST requires HTTPS same-origin Origin, X-Push-Action: test-pwa, JSON and strict field allowlist (8 KB cap). No CORS. Responses no-store.

| Method | Path | Body and result |
|---|---|---|
| GET | /api/status | authorized, configured, publicKey (only owner), nextTestAt (only owner) |
| POST | /api/enroll | {subscription}; returns {proof:{nonce,ciphertext},deviceId,expires} |
| POST | /api/test | {proof,deviceId}; returns {result,nextTestAt} |

A result of accepted means provider accepted transport, not actual user-visible delivery. Unknown means no retry. Expired proofs or wrong user/device/origin return 409; unauthorized 403; local rate exceeded 429; unconfigured 503. No arbitrary content or endpoints. Browser removes enrollment by clearing its memory proof and unsubscribing; no server DB exists.
