# Contributing

Run `npm run build` and `npm test` with Node 24 or newer; there are no package dependencies. Unit tests use synthetic test keys and an injected transport. Never call a real push provider during CI. Never log subscriptions, proofs, identities or secrets. Keep the public simulation side-effect-free; real delivery must stay restricted to an explicitly approved owner and an explicit test action. A durable repository is required for global quota/revocation guarantees.

The original vector icon is in public/icon.svg, with 180, 192 and 512px raster variants. `python scripts/icons.py` can regenerate them using the optional CairoSVG Python package; inspect the raster sizes and padding before committing artwork.
