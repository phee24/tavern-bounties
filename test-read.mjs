/* Uji baca frontend Tavern Bounties melawan realm Onyx live.
 * Jalanin: node test-read.mjs
 * Menguji: qeval ListBounties + GetBounty via RPC publik, unwrap string Gno,
 * parse daftar dan parse detail. Tidak mengirim transaksi apa pun.
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const app = require('./app.js');

const RPC_URL = process.env.TAVERN_RPC || 'https://rpc.onyx.testnets.gno.land:443';

async function qeval(expr) {
  const url = app.qevalUrl(expr).replace('https://rpc.onyx.testnets.gno.land:443', RPC_URL);
  const res = await fetch(url);
  if (!res.ok) throw new Error('RPC HTTP ' + res.status);
  const json = await res.json();
  const b64 = json?.result?.response?.ResponseBase?.Data;
  if (!b64) throw new Error('Respons RPC kosong');
  return app.unwrapGnoString(Buffer.from(b64, 'base64').toString('utf8'));
}

let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (!cond) failures++;
}

(async () => {
  // Unit: unwrap + parse tanpa jaringan.
  check('unwrap string', app.unwrapGnoString('("No bounties yet." string)') === 'No bounties yet.');
  check('unwrap newline', app.unwrapGnoString('("- #1: A - 100ugnot - open\\n" string)') === '- #1: A - 100ugnot - open\n');
  check('parse kosong', JSON.stringify(app.parseList('No bounties yet.')) === '[]');
  const one = app.parseList('- #1: Perbaiki typo - 100000ugnot - open\n- #2: Logo baru - 2500000ugnot - claimed\n');
  check('parse 2 baris', one.length === 2 && one[0].id === 1 && one[0].reward === 100000 && one[1].status === 'claimed');
  check('unsanitize titik', app.unsanitize('GNOT\\. selesai') === 'GNOT. selesai');
  const det = app.parseBountyDetail('- id: 3\n- title: T\\.\n- description: D\\.\n- reward: 500000ugnot\n- poster: g1abc\n- builder: \n- proof: \n- status: open\n- deadline: 2026-12-14T10:00:00Z');
  check('parse detail', det && det.id === 3 && det.reward === 500000 && det.builder === '' && det.status === 'open' && det.title === 'T.' && det.description === 'D.');
  check('parse 404', app.parseBountyDetail('404') === null);
  check('format GNOT', app.formatGnot(100000) === '0,1 GNOT' && app.formatGnot(2500000) === '2,5 GNOT');

  // Live: baca realm Onyx.
  const rawList = await qeval('ListBounties()');
  console.log('LIVE ListBounties mentah: ' + JSON.stringify(rawList));
  const list = app.parseList(rawList);
  check('live list ter-parse', Array.isArray(list), list.length + ' bounty');
  for (const b of list) {
    const rawDet = await qeval('GetBounty(' + b.id + ')');
    const d = app.parseBountyDetail(rawDet);
    check('live detail #' + b.id, !!d && d.id === b.id && d.title === b.title && d.reward === b.reward,
      d ? d.status + ' ' + d.reward + 'ugnot' : 'gagal');
  }
  const missing = await qeval('GetBounty(999999)');
  check('live GetBounty tak dikenal = 404', app.parseBountyDetail(missing) === null, JSON.stringify(missing));

  console.log(failures === 0 ? 'SEMUA UJI LOLOS' : failures + ' UJI GAGAL');
  process.exit(failures === 0 ? 0 : 1);
})().catch((e) => { console.error('ERROR: ' + e.message); process.exit(1); });
