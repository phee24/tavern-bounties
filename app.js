/* Tavern Bounties frontend.
 * Baca: query realm Onyx lewat RPC abci_query vm/qeval (GET, CORS terbuka).
 * Tulis: transaksi lewat dompet Adena (window.adena.DoContract, /vm.m_call).
 * Jalankan lokal: python3 -m http.server 8000 (di folder ini), buka http://127.0.0.1:8000/
 * Untuk uji lewat proxy RPC lokal: http://127.0.0.1:8000/?rpc=http://127.0.0.1:26657
 */

(function () {
  'use strict';

  var DEFAULT_RPC = 'https://rpc.onyx.testnets.gno.land:443';
  var REALM_PATH = 'gno.land/r/g15glzylm2vcnjlfn3y83ga75xd2kgndgr0gc4u5/tavernbounties';
  var CHAIN_ID = 'onyx-1';
  var REALM_URL = 'https://onyx.testnets.gno.land/r/g15glzylm2vcnjlfn3y83ga75xd2kgndgr0gc4u5/tavernbounties';
  var FAUCET_URL = 'https://faucet.gno.land';
  var UGNOT_PER_GNOT = 1000000;
  var GAS_FEE = 100000;      /* ugnot, flat fee per tx (deploy satu realm penuh cuma 40.000) */
  var GAS_WANTED = 5000000;

  var rpcParam = null;
  if (typeof window !== 'undefined') {
    rpcParam = new URLSearchParams(window.location.search).get('rpc');
  }
  var RPC_URL = (rpcParam || DEFAULT_RPC).replace(/\/$/, '');

  var STATUS_ID = {
    open: 'Terbuka', claimed: 'Diambil', submitted: 'Bukti Masuk',
    done: 'Selesai', cancelled: 'Dibatalkan', unknown: 'Tidak Dikenal'
  };

  /* ---------- util murni (bisa diuji dari Node) ---------- */

  function b64encodeUtf8(s) {
    var bytes = new TextEncoder().encode(s);
    var bin = '';
    bytes.forEach(function (b) { bin += String.fromCharCode(b); });
    return btoa(bin);
  }

  function b64decodeUtf8(b64) {
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  /* Balikkan nilai Gno yang tampil sebagai ("..." string) menjadi string isi. */
  function unwrapGnoString(s) {
    s = String(s).trim();
    if (s.indexOf('("') !== 0) return s;
    var i = 2, raw = '';
    while (i < s.length) {
      var c = s[i];
      if (c === '\\' && i + 1 < s.length) { raw += s.slice(i, i + 2); i += 2; continue; }
      if (c === '"') break;
      raw += c; i++;
    }
    try { return JSON.parse('"' + raw + '"'); }
    catch (e) {
      return raw.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
  }

  /* Realm menyimpan teks lewat sanitize.InlineText yang meng-escape tanda
   * baca markdown dengan backslash (mis. "GNOT\."). Kembalikan ke bentuk
   * baca saat tampil; HTML tetap di-escape terpisah oleh esc(). */
  function unsanitize(s) {
    return String(s).replace(/\\([\\`*_{}[\]()#+\-.!>|])/g, '$1');
  }

  /* "- #1: Judul - 5000000ugnot - open" -> {id, title, reward, status} */
  function parseList(text) {
    if (!text || text.trim() === 'No bounties yet.') return [];
    var out = [];
    text.trim().split('\n').forEach(function (line) {
      var m = line.match(/^- #(\d+): (.+) - (\d+)ugnot - ([a-z]+)$/);
      if (m) out.push({ id: parseInt(m[1], 10), title: unsanitize(m[2]), reward: parseInt(m[3], 10), status: m[4] });
    });
    return out;
  }

  /* Output GetBounty ("- id: 1\n- title: ...\n...") -> objek bounty. */
  function parseBountyDetail(text) {
    if (!text || text.trim() === '404') return null;
    var b = { id: 0, title: '', description: '', reward: 0, poster: '', builder: '', proof: '', status: 'unknown', deadline: '' };
    text.trim().split('\n').forEach(function (line) {
      var m = line.match(/^- ([a-z]+): ?(.*)$/);
      if (!m) return;
      var key = m[1], val = m[2];
      if (key === 'id') b.id = parseInt(val, 10);
      else if (key === 'reward') b.reward = parseInt(String(val).replace('ugnot', ''), 10) || 0;
      else if (key === 'title' || key === 'description' || key === 'proof') b[key] = unsanitize(val);
      else if (key in b) b[key] = val;
    });
    return b;
  }

  function formatGnot(ugnot) {
    var g = ugnot / UGNOT_PER_GNOT;
    return (Math.round(g * 1000000) / 1000000).toString().replace('.', ',') + ' GNOT';
  }

  function shortAddr(a) {
    if (!a) return '-';
    if (a.length <= 14) return a;
    return a.slice(0, 7) + '...' + a.slice(-5);
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ---------- RPC baca ---------- */

  function qevalUrl(expr) {
    var data = b64encodeUtf8(REALM_PATH + '.' + expr);
    return RPC_URL + '/abci_query?path=%22vm/qeval%22&data=%22' + encodeURIComponent(data) + '%22';
  }

  async function qeval(expr) {
    var res = await fetch(qevalUrl(expr));
    if (!res.ok) throw new Error('RPC HTTP ' + res.status);
    var json = await res.json();
    var b64 = json && json.result && json.result.response && json.result.response.ResponseBase && json.result.response.ResponseBase.Data;
    if (!b64) throw new Error('Respons RPC kosong');
    return unwrapGnoString(b64decodeUtf8(b64));
  }

  async function fetchBounties() {
    var list = parseList(await qeval('ListBounties()'));
    return list;
  }

  async function fetchBountyDetail(id) {
    return parseBountyDetail(await qeval('GetBounty(' + id + ')'));
  }

  /* ---------- Adena tulis ---------- */

  var state = { address: '', bounties: [], selectedId: null, selected: null };

  function needAdena() {
    if (!window.adena) throw new Error('Ekstensi Adena belum terpasang. Pasang dari https://adena.app, lalu muat ulang halaman ini.');
  }

  async function connectAdena() {
    needAdena();
    try {
      await window.adena.AddNetwork({ chainId: CHAIN_ID, chainName: 'Gno Onyx Testnet', rpcUrl: DEFAULT_RPC });
    } catch (e) { /* jaringan kemungkinan sudah ditambahkan sebelumnya */ }
    await window.adena.SwitchNetwork(CHAIN_ID);
    await window.adena.AddEstablish('Tavern Bounties');
    var acc = await window.adena.GetAccount();
    state.address = acc.address || '';
    return state.address;
  }

  async function sendCall(func, args, sendUgnot) {
    if (!state.address) await connectAdena();
    var tx = {
      messages: [{
        type: '/vm.m_call',
        value: {
          caller: state.address,
          send: sendUgnot > 0 ? String(sendUgnot) + 'ugnot' : '',
          pkg_path: REALM_PATH,
          func: func,
          args: args.map(function (a) { return String(a); })
        }
      }],
      gasFee: GAS_FEE,
      gasWanted: GAS_WANTED,
      memo: 'Tavern Bounties: ' + func
    };
    var res = await window.adena.DoContract(tx);
    return res;
  }

  function txHashOf(res) {
    if (!res) return '';
    if (typeof res === 'string') return res;
    return res.hash || res.transactionHash || res.txHash || '';
  }

  /* ---------- UI (hanya di browser) ---------- */

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {

  function $(id) { return document.getElementById(id); }

  function notice(msg, kind) {
    var el = $('notice');
    el.textContent = msg;
    el.className = 'notice show ' + (kind || 'info');
  }

  function clearNotice() {
    var el = $('notice');
    el.textContent = '';
    el.className = 'notice';
  }

  function renderStats() {
    var total = state.bounties.length;
    var open = state.bounties.filter(function (b) { return b.status === 'open'; }).length;
    var done = state.bounties.filter(function (b) { return b.status === 'done'; }).length;
    var locked = state.bounties
      .filter(function (b) { return b.status === 'open' || b.status === 'claimed' || b.status === 'submitted'; })
      .reduce(function (sum, b) { return sum + b.reward; }, 0);
    $('stat-total').textContent = String(total);
    $('stat-open').textContent = String(open);
    $('stat-done').textContent = String(done);
    $('stat-escrow').textContent = formatGnot(locked);
  }

  function badge(status) {
    return '<span class="badge badge-' + esc(status) + '">' + esc(STATUS_ID[status] || status) + '</span>';
  }

  function renderList() {
    var listEl = $('bounty-list');
    if (!state.bounties.length) {
      listEl.innerHTML = '<div class="empty">Belum ada bounty. Jadilah yang pertama memasang bounty di tavern ini.</div>';
      return;
    }
    listEl.innerHTML = state.bounties.map(function (b) {
      return '<article class="bounty" data-id="' + b.id + '" tabindex="0">' +
        '<div class="bounty-top"><span class="bounty-title">#' + b.id + ' ' + esc(b.title) + '</span>' +
        '<span class="bounty-reward">' + esc(formatGnot(b.reward)) + '</span></div>' +
        '<div class="bounty-meta">' + badge(b.status) + '</div>' +
        '</article>';
    }).join('');
    listEl.querySelectorAll('.bounty').forEach(function (el) {
      el.addEventListener('click', function () { showDetail(parseInt(el.getAttribute('data-id'), 10)); });
      el.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') showDetail(parseInt(el.getAttribute('data-id'), 10));
      });
    });
  }

  async function refreshList() {
    $('list-status').textContent = 'Memuat dari realm Onyx...';
    try {
      state.bounties = await fetchBounties();
      renderStats();
      renderList();
      $('list-status').textContent = state.bounties.length
        ? 'Menampilkan ' + state.bounties.length + ' bounty dari realm live.'
        : 'Realm live, belum ada bounty.';
      clearNotice();
    } catch (e) {
      $('list-status').textContent = 'Gagal memuat dari realm.';
      notice('Tidak bisa membaca realm Onyx: ' + e.message + '. Coba muat ulang halaman.', 'err');
    }
  }

  function detailRow(label, valueHtml) {
    return '<dt>' + esc(label) + '</dt><dd>' + valueHtml + '</dd>';
  }

  function renderDetail() {
    var b = state.selected;
    if (!b) return;
    $('detail-title').textContent = '#' + b.id + ' ' + b.title;
    var deadline = b.deadline ? new Date(b.deadline).toLocaleString('id-ID') : '-';
    var proof = b.proof
      ? '<a href="' + esc(b.proof) + '" target="_blank" rel="noopener">' + esc(b.proof) + '</a>'
      : '-';
    $('detail-body').innerHTML =
      '<div>' + badge(b.status) + ' <strong>' + esc(formatGnot(b.reward)) + '</strong></div>' +
      '<dl class="kv">' +
      detailRow('Deskripsi', esc(b.description || '-')) +
      detailRow('Pembuat', '<span class="addr" title="' + esc(b.poster) + '">' + esc(shortAddr(b.poster)) + '</span>') +
      detailRow('Builder', b.builder ? '<span class="addr" title="' + esc(b.builder) + '">' + esc(shortAddr(b.builder)) + '</span>' : '-') +
      detailRow('Bukti', proof) +
      detailRow('Deadline', esc(deadline)) +
      '</dl>';
    renderActions();
  }

  function actionBtn(id, label, cls) {
    return '<button class="btn ' + (cls || 'btn-primary') + '" type="button" data-act="' + id + '">' + esc(label) + '</button>';
  }

  function renderActions() {
    var b = state.selected;
    var box = $('detail-actions');
    var proofForm = $('proof-form');
    proofForm.classList.add('hidden');
    var me = state.address;
    var html = '';
    if (!me) {
      html = '<p class="muted small">Hubungkan Adena untuk melihat aksi yang bisa kamu lakukan pada bounty ini.</p>';
    } else if (b.status === 'open') {
      if (me !== b.poster) html += actionBtn('claim', 'Ambil Bounty Ini');
      if (me === b.poster) html += actionBtn('cancel', 'Batalkan dan Refund', 'btn-ghost');
    } else if (b.status === 'claimed') {
      if (me === b.builder) { html += actionBtn('proof', 'Kirim Bukti'); proofForm.classList.remove('hidden'); }
      if (me === b.poster) html += '<p class="muted small">Bounty ini sudah diambil. Kamu bisa membatalkan dan refund bila builder melewati deadline tanpa mengirim bukti.</p>' + actionBtn('cancel', 'Batalkan dan Refund', 'btn-ghost');
    } else if (b.status === 'submitted') {
      if (me === b.poster) {
        html += actionBtn('approve', 'Setujui, Bayar Builder');
        html += actionBtn('reject', 'Tolak, Refund ke Saya', 'btn-ghost');
      }
      if (me === b.builder) html += actionBtn('timeout', 'Klaim Timeout (lewat deadline)');
      if (me !== b.poster && me !== b.builder) html += '<p class="muted small">Bukti sudah masuk dan menunggu keputusan pembuat bounty.</p>';
    } else {
      html = '<p class="muted small">Bounty ini sudah ' + esc(STATUS_ID[b.status] || b.status).toLowerCase() + ', tidak ada aksi lagi.</p>';
    }
    box.innerHTML = html;
    box.querySelectorAll('[data-act]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var act = btn.getAttribute('data-act');
        if (act === 'proof') {
          var inp = $('f-proof');
          if (inp) { inp.scrollIntoView({ behavior: 'smooth', block: 'center' }); inp.focus(); }
          return;
        }
        doAction(act);
      });
    });
  }

  async function showDetail(id) {
    state.selectedId = id;
    $('detail-card').classList.remove('hidden');
    $('detail-body').innerHTML = '<p class="muted">Memuat detail...</p>';
    $('detail-actions').innerHTML = '';
    $('detail-card').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    try {
      var b = await fetchBountyDetail(id);
      if (!b) { $('detail-body').innerHTML = '<p class="muted">Bounty tidak ditemukan.</p>'; return; }
      state.selected = b;
      renderDetail();
    } catch (e) {
      $('detail-body').innerHTML = '<p class="muted">Gagal memuat detail: ' + esc(e.message) + '</p>';
    }
  }

  async function doAction(act) {
    var b = state.selected;
    if (!b) return;
    var label = { claim: 'Claim', proof: 'SubmitProof', approve: 'Approve', reject: 'Reject', cancel: 'Cancel', timeout: 'ClaimTimeout' }[act];
    try {
      notice('Mengirim transaksi ' + label + ' ke Adena, periksa dan setujui di dompet...', 'info');
      var res;
      if (act === 'proof') {
        var proof = $('f-proof').value.trim();
        if (!proof) { notice('Isi dulu tautan bukti pengerjaan.', 'err'); return; }
        res = await sendCall('SubmitProof', [b.id, proof], 0);
      } else if (act === 'claim') {
        res = await sendCall('Claim', [b.id], 0);
      } else {
        res = await sendCall(label, [b.id], 0);
      }
      var hash = txHashOf(res);
      notice('Transaksi ' + label + ' terkirim.' + (hash ? ' Hash: ' + hash : ' Tunggu beberapa detik lalu muat ulang daftar.'), 'ok');
      setTimeout(function () { refreshList(); if (state.selectedId) showDetail(state.selectedId); }, 4000);
    } catch (e) {
      notice('Transaksi gagal atau dibatalkan: ' + e.message, 'err');
    }
  }

  /* ---------- wiring ---------- */

  $('connect-btn').addEventListener('click', async function () {
    var btn = $('connect-btn');
    btn.disabled = true;
    btn.textContent = 'Menghubungkan...';
    try {
      var addr = await connectAdena();
      $('wallet-pill').textContent = shortAddr(addr);
      $('wallet-pill').title = addr;
      $('wallet-pill').classList.remove('hidden');
      btn.classList.add('hidden');
      notice('Dompet terhubung: ' + addr, 'ok');
      if (state.selected) renderActions();
    } catch (e) {
      notice(e.message, 'err');
      btn.disabled = false;
      btn.textContent = 'Hubungkan Adena';
    }
  });

  $('refresh-btn').addEventListener('click', refreshList);

  $('detail-close').addEventListener('click', function () {
    $('detail-card').classList.add('hidden');
    state.selectedId = null;
    state.selected = null;
  });

  $('create-form').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var title = $('f-title').value.trim();
    var desc = $('f-desc').value.trim();
    var rewardGnot = parseFloat($('f-reward').value);
    var days = parseInt($('f-days').value, 10);
    if (!title || !desc || !(rewardGnot > 0) || !(days >= 1 && days <= 365)) {
      notice('Periksa lagi isian form: judul, deskripsi, hadiah di atas 0, durasi 1 sampai 365 hari.', 'err');
      return;
    }
    var rewardUgnot = Math.round(rewardGnot * UGNOT_PER_GNOT);
    var btn = $('create-btn');
    btn.disabled = true;
    try {
      notice('Mengirim transaksi CreateBounty ke Adena, periksa dan setujui di dompet...', 'info');
      var res = await sendCall('CreateBounty', [title, desc, days], rewardUgnot);
      var hash = txHashOf(res);
      notice('Bounty dibuat.' + (hash ? ' Hash: ' + hash : ' Tunggu beberapa detik lalu muat ulang daftar.'), 'ok');
      $('create-form').reset();
      $('f-reward').value = '0.1';
      $('f-days').value = '7';
      setTimeout(refreshList, 4000);
    } catch (e) {
      notice('Gagal membuat bounty: ' + e.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });

  $('proof-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    doAction('proof');
  });

  refreshList();

  } /* akhir guard browser */

  /* Ekspor fungsi murni untuk pengujian Node (tidak berpengaruh di browser). */
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      unwrapGnoString: unwrapGnoString,
      unsanitize: unsanitize,
      parseList: parseList,
      parseBountyDetail: parseBountyDetail,
      formatGnot: formatGnot,
      qevalUrl: qevalUrl,
      REALM_PATH: REALM_PATH
    };
  }
})();
