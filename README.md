# Tavern Bounties

A micro-bounty board with GNOT escrow on Gno.land. Post a small task, lock the reward on-chain, and pay the builder only when the work is approved.

Built for the Gnome Tavern Hackathon by Gno.land on DoraHacks. This is a community hackathon project, not an official Gno.land service.

- **Live demo:** https://phee24.github.io/tavern-bounties/
- **Live realm (Onyx testnet):** https://onyx.testnets.gno.land/r/g15glzylm2vcnjlfn3y83ga75xd2kgndgr0gc4u5/tavernbounties

## How it works

1. **Post.** A poster creates a bounty and sends ugnot (GNOT) with the call. The reward is locked as escrow in the realm.
2. **Claim.** Any builder except the poster claims an open bounty before its deadline.
3. **Prove.** The builder submits proof (a link) before the deadline.
4. **Decide.** The poster approves (escrow pays the builder) or rejects (escrow refunds the poster). If the poster never responds, the builder can claim the escrow after the deadline (timeout). If nobody claims, or a claimed bounty expires unsubmitted, the poster can cancel for a refund.

The escrowed coins can leave the realm at most once: to the builder on Approve or ClaimTimeout, or back to the poster on Reject or Cancel. Only ugnot is accepted.

## Repo layout

- `tavernbounties/` - the Gno realm: `tavernbounties.gno` (escrow logic and rendering), `tavernbounties_test.gno` (11 tests), `gnomod.toml`.
- `frontend/` - the static web app: `index.html`, `styles.css`, `app.js` (reads the realm through the Onyx RPC, writes through the Adena wallet), plus `test-read.mjs` and `browser-test.cjs` (read-path tests) and a `README.md` with details.

## Run locally

Realm (needs the [Gno toolchain](https://docs.gno.land) v1.8.0):

```sh
cd tavernbounties
gno test ./...
```

Frontend (no build step, no npm dependencies at runtime):

```sh
cd frontend
python3 -m http.server 8000 --bind 127.0.0.1
```

Open http://127.0.0.1:8000/. The page reads the live Onyx realm directly from the browser (the Onyx RPC allows CORS). Writing needs the [Adena wallet](https://adena.app) on the Onyx network (`onyx-1`); testnet GNOT comes from https://faucet.gno.land.

## Test

```sh
cd frontend
node test-read.mjs   # unit tests for parsing plus live reads from the Onyx realm
```

The headless browser render test (`browser-test.cjs`) needs a local static server and a local RPC proxy; see `frontend/README.md`.

## Status

- Phase 1 (realm, tests, deploy to Onyx testnet): done. Deploy tx `1DCF639D668203D5EFEDA141304DCCC7BEF57C81D8EE7B9998E0D4626B9153B3`, block 1692947.
- Phase 2 (frontend, live read path): done and verified against the live realm. Test bounty #1 ("Bounty uji: rapikan README", 0.1 GNOT) was created on-chain, tx `7B96A178ED7EAC0E78FC54CF1E9423BD22067FF03BDD3AFDCE0C057317041F58`, block 1693473, and shows up in the app.
- Not yet manually tested: the write flow through Adena from a real browser (no browser with the Adena extension is available in this dev VM). The code follows the standard `window.adena.DoContract` pattern (`/vm.m_call`). Manual check needed: open the demo in Chrome with Adena, connect to Onyx, create a small bounty, and confirm it appears in the list.
