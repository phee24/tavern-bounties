# Tavern Bounties, Frontend

Static frontend for the Tavern Bounties realm on the Gno.land Onyx testnet.
Tavern theme, English labels, responsive, no build step and no npm
dependencies at runtime (the only runtime dependency is the Adena
wallet in the user's browser).

## Files

- `index.html`, page structure (hero, stats, post-bounty form,
  bounty board, detail panel, footer).
- `styles.css`, tavern theme: dark wood, parchment, gold.
- `app.js`, all logic: read the realm via RPC, write via Adena.
- `test-read.mjs`, Node tests: unit parsing + live reads from the Onyx realm.
- `browser-test.cjs`, render test in headless Chrome (needs a local server
  + local RPC proxy, see below).
- `screenshot.png`, screenshot from the latest browser test.

## How to run

```sh
cd frontend
python3 -m http.server 8000 --bind 127.0.0.1
```

Open `http://127.0.0.1:8000/`. For any static host (GitHub Pages,
etc.) just upload the contents of this folder.

## How it works

Read (no wallet, straight from the user's browser):

- `GET {RPC}/abci_query?path="vm/qeval"&data="<base64>"` with data
  shaped as `<pkgpath>.<expression>`, e.g.
  `gno.land/r/g15.../tavernbounties.ListBounties()`.
- `ResponseBase.Data` in the response is base64 of a Gno value, e.g.
  `("No bounties yet." string)`; `app.js` parses it and strips the
  markdown escapes from `sanitize.InlineText` (e.g. `GNOT\.` becomes `GNOT.`).
- The Onyx RPC (`https://rpc.onyx.testnets.gno.land:443`) allows CORS
  (`Access-Control-Allow-Origin: *`, verified 7 Dec 2026), so the
  browser can call it directly with no middleman.

Write (needs the Adena wallet, https://adena.app):

- The "Connect Adena" button: `AddNetwork` (onyx-1) + `SwitchNetwork` +
  `AddEstablish` + `GetAccount`.
- Every action uses `window.adena.DoContract` with one `/vm.m_call`
  message (`pkg_path`, `func`, `args`, `send`), gasFee 100,000
  ugnot, gasWanted 5,000,000.
- Actions per status (buttons only appear for the entitled party):
  open: Claim (builder) / Cancel (poster); claimed: SubmitProof
  (builder, proof-link form) / Cancel (poster, if expired);
  submitted: Approve / Reject (poster) / ClaimTimeout (builder, if
  past deadline); done / cancelled: no actions.
- The `?rpc=<url>` parameter can point reads at another RPC
  (used for local testing via proxy).

## How to test

```sh
node test-read.mjs          # unit parsing + live reads from the Onyx realm
```

Browser test (needs headless Chrome + local RPC proxy, because Chrome on
this VM cannot reach out directly):

```sh
# Terminal 1: static file server
python3 -m http.server 8000 --bind 127.0.0.1
# Terminal 2: Onyx RPC proxy + CORS (ephemeral, /tmp)
python3 /tmp/gno-rpc-proxy-cors.py   # listens on 127.0.0.1:26658
# Terminal 3: render test
NODE_PATH=~/workspace/prism-record/node_modules node browser-test.cjs
```

The browser script loads `http://127.0.0.1:8000/?rpc=http://127.0.0.1:26658`,
checks the list renders from the live realm, clicks the first bounty to
check the detail panel, reports console/request errors, and saves
`screenshot.png`.

## Verified live (7 Dec 2026, ~23:5x WIB)

- `node test-read.mjs`: ALL TESTS PASSED (8 unit + 3 live).
- Test bounty #1 was created on-chain from the testnet wallet via gnokey:
  title "Bounty uji: rapikan README", reward 100,000 ugnot (0.1 GNOT),
  duration 7 days, tx
  `7B96A178ED7EAC0E78FC54CF1E9423BD22067FF03BDD3AFDCE0C057317041F58`,
  block 1693473, gas used 4,647,457, total tx cost 398,100 ugnot
  (fee 100,000 + storage fee 298,100 for 2,981 bytes).
- After the test bounty was created, live `ListBounties()` returned
  `- #1: Bounty uji: rapikan README - 100000ugnot - open` and
  `GetBounty(1)` matched the submitted data; `GetBounty(999999)` = `404`.
- Headless browser test: list renders (1 total, 1 open, 0.1 GNOT escrow),
  detail panel renders (description, poster, deadline 14/12/2026),
  0 console/request errors. See `screenshot.png`.

## Language (8 Dec 2026)

- All UI text is English: labels, placeholders, buttons, notices, footer.
  (Earlier versions used Indonesian labels; givi asked why the UI was
  Indonesian on 8 Dec 2026 01:56 WIB, and the UI was translated to full
  English.) The on-chain test bounty title ("Bounty uji: rapikan README")
  stays as is because it is on-chain data; the video narration translates
  it as "tidy up the README".
- `formatGnot` prints a dot decimal separator (0.1 GNOT).

## Not yet verified

- The write flow via Adena (connect + CreateBounty/Claim/etc. from the
  browser) has NOT been testable from the VM because there is no browser
  with the Adena extension here. The code follows the
  `window.adena.DoContract` pattern used by another Gnome Tavern project
  (arobi-whisper) and the standard `/vm.m_call` format. Manual test:
  open the page in Chrome with the Adena extension, add the Onyx network
  if asked, connect, create a small bounty (e.g. 0.1 GNOT), then check
  the list and the tx.
- The wallet balance is not shown; Adena `GetAccount` returns coins
  when available, but the display is not wired up yet.
