# Tavern Bounties, Frontend

Frontend statis untuk realm Tavern Bounties di Gno.land Onyx testnet.
Tema tavern, label Bahasa Indonesia, responsif, tanpa build step dan
tanpa dependensi npm saat jalan (satu-satunya dependensi runtime adalah
dompet Adena di browser pengguna).

## File

- `index.html`, struktur halaman (hero, statistik, form pasang bounty,
  papan bounty, panel detail, footer).
- `styles.css`, tema tavern: kayu gelap, perkamen, emas.
- `app.js`, semua logika: baca realm lewat RPC, tulis lewat Adena.
- `test-read.mjs`, uji Node: unit parse + baca live dari realm Onyx.
- `browser-test.cjs`, uji render di Chrome headless (butuh server lokal
  + proxy RPC lokal, lihat bawah).
- `screenshot.png`, tangkapan layar hasil uji browser terakhir.

## Cara jalanin

```sh
cd frontend
python3 -m http.server 8000 --bind 127.0.0.1
```

Buka `http://127.0.0.1:8000/`. Untuk hosting statis apa pun (GitHub Pages,
dsb.) cukup unggah isi folder ini.

## Cara kerja

Baca (tanpa dompet, langsung dari browser pengguna):

- `GET {RPC}/abci_query?path="vm/qeval"&data="<base64>"` dengan data
  berupa `<pkgpath>.<ekspresi>`, mis.
  `gno.land/r/g15.../tavernbounties.ListBounties()`.
- Respons `ResponseBase.Data` adalah base64 dari nilai Gno, mis.
  `("No bounties yet." string)`; `app.js` mengurai dan membersihkan
  escape markdown dari `sanitize.InlineText` (mis. `GNOT\.` jadi `GNOT.`).
- RPC Onyx (`https://rpc.onyx.testnets.gno.land:443`) mengizinkan CORS
  (`Access-Control-Allow-Origin: *`, terverifikasi 7 Des 2026), jadi
  browser bisa memanggil langsung tanpa perantara.

Tulis (butuh dompet Adena, https://adena.app):

- Tombol "Hubungkan Adena": `AddNetwork` (onyx-1) + `SwitchNetwork` +
  `AddEstablish` + `GetAccount`.
- Semua aksi memakai `window.adena.DoContract` dengan satu pesan
  `/vm.m_call` (`pkg_path`, `func`, `args`, `send`), gasFee 100.000
  ugnot, gasWanted 5.000.000.
- Aksi per status (tombol hanya muncul untuk pihak yang berhak):
  open: Claim (builder) / Cancel (poster); claimed: SubmitProof
  (builder, form tautan bukti) / Cancel (poster, bila kedaluwarsa);
  submitted: Approve / Reject (poster) / ClaimTimeout (builder, bila
  lewat deadline); done / cancelled: tidak ada aksi.
- Parameter `?rpc=<url>` bisa dipakai untuk mengarahkan baca ke RPC
  lain (dipakai saat uji lokal lewat proxy).

## Cara uji

```sh
node test-read.mjs          # unit parse + baca live realm Onyx
```

Uji browser (butuh Chrome headless + proxy RPC lokal, karena Chrome di
VM ini tidak bisa keluar langsung):

```sh
# Terminal 1: server file statis
python3 -m http.server 8000 --bind 127.0.0.1
# Terminal 2: proxy RPC Onyx + CORS (ephemeral, /tmp)
python3 /tmp/gno-rpc-proxy-cors.py   # listen 127.0.0.1:26658
# Terminal 3: uji render
NODE_PATH=~/workspace/prism-record/node_modules node browser-test.cjs
```

Skrip browser memuat `http://127.0.0.1:8000/?rpc=http://127.0.0.1:26658`,
memeriksa daftar tampil dari realm live, mengklik bounty pertama untuk
cek panel detail, melaporkan error console/request, dan menyimpan
`screenshot.png`.

## Yang terverifikasi live (7 Des 2026, ~23:5x WIB)

- `node test-read.mjs`: SEMUA UJI LOLOS (8 unit + 3 live).
- Bounty uji #1 dibuat on-chain dari wallet testnet via gnokey:
  judul "Bounty uji: rapikan README", hadiah 100.000 ugnot (0,1 GNOT),
  durasi 7 hari, tx
  `7B96A178ED7EAC0E78FC54CF1E9423BD22067FF03BDD3AFDCE0C057317041F58`,
  blok 1693473, gas used 4.647.457, total biaya tx 398.100 ugnot
  (fee 100.000 + storage fee 298.100 untuk 2.981 byte).
- Sesudah bounty uji dibuat, `ListBounties()` live mengembalikan
  `- #1: Bounty uji: rapikan README - 100000ugnot - open` dan
  `GetBounty(1)` cocok dengan data kirim; `GetBounty(999999)` = `404`.
- Uji browser headless: daftar tampil (1 total, 1 terbuka, escrow
  0,1 GNOT), panel detail tampil (deskripsi, pembuat, deadline
  14/12/2026), 0 error console/request. Lihat `screenshot.png`.

## Yang belum terverifikasi

- Alur tulis lewat Adena (connect + CreateBounty/Claim/dsb. dari
  browser) BELUM bisa diuji dari VM karena tidak ada browser dengan
  ekstensi Adena di sini. Kode mengikuti pola `window.adena.DoContract`
  yang dipakai proyek Gnome Tavern lain (arobi-whisper) dan format
  `/vm.m_call` standar. Cara uji manual: buka halaman di Chrome dengan
  ekstensi Adena, tambahkan jaringan Onyx bila diminta, hubungkan,
  buat bounty kecil (mis. 0,1 GNOT), lalu cek daftar dan tx-nya.
- Saldo dompet tidak ditampilkan; `GetAccount` Adena mengembalikan
  koin bila tersedia, tapi tampilannya belum dipasang.
