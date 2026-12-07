/* Tavern Bounties frontend.
 * Read: query the Onyx realm via RPC abci_query vm/qeval (GET, open CORS).
 * Write: transactions via the Adena wallet (window.adena.DoContract, /vm.m_call).
 * Run locally: python3 -m http.server 8000 (in this folder), open http://127.0.0.1:8000/
 * To test via a local RPC proxy: http://127.0.0.1:8000/?rpc=http://127.0.0.1:26657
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
    open: 'Open', claimed: 'Claimed', submitted: 'Proof Submitted',
    done: 'Done', cancelled: 'Cancelled', unknown: 'Unknown'
  };

  /* ---------- pure utils (testable from Node) ---------- */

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

  /* Turn a Gno value shown as ("..." string) back into its content string. */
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

  /* The realm stores text via sanitize.InlineText, which escapes markdown
   * punctuation with a backslash (e.g. "GNOT\."). Restore the readable
   * form when displaying; HTML is still escaped separately by esc(). */
  function unsanitize(s) {
    return String(s).replace(/\\([\\`*_{}[\]()#+\-.!>|])/g, '$1');
  }

  /* "- #1: Title - 5000000ugnot - open" -> {id, title, reward, status} */
  function parseList(text) {
    if (!text || text.trim() === 'No bounties yet.') return [];
    var out = [];
    text.trim().split('\n').forEach(function (line) {
      var m = line.match(/^- #(\d+): (.+) - (\d+)ugnot - ([a-z]+)$/);
      if (m) out.push({ id: parseInt(m[1], 10), title: unsanitize(m[2]), reward: parseInt(m[3], 10), status: m[4] });
    });
    return out;
  }

  /* GetBounty output ("- id: 1\n- title: ...\n...") -> bounty object. */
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
    return (Math.round(g * 1000000) / 1000000).toString() + ' GNOT';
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

  /* ---------- RPC reads ---------- */

  function qevalUrl(expr) {
    var data = b64encodeUtf8(REALM_PATH + '.' + expr);
    return RPC_URL + '/abci_query?path=%22vm/qeval%22&data=%22' + encodeURIComponent(data) + '%22';
  }

  async function qeval(expr) {
    var res = await fetch(qevalUrl(expr));
    if (!res.ok) throw new Error('RPC HTTP ' + res.status);
    var json = await res.json();
    var b64 = json && json.result && json.result.response && json.result.response.ResponseBase && json.result.response.ResponseBase.Data;
    if (!b64) throw new Error('Empty RPC response');
    return unwrapGnoString(b64decodeUtf8(b64));
  }

  async function fetchBounties() {
    var list = parseList(await qeval('ListBounties()'));
    return list;
  }

  async function fetchBountyDetail(id) {
    return parseBountyDetail(await qeval('GetBounty(' + id + ')'));
  }

  /* ---------- Adena writes ---------- */

  var state = { address: '', bounties: [], selectedId: null, selected: null };

  function needAdena() {
    if (!window.adena) throw new Error('The Adena extension is not installed. Install it from https://adena.app, then reload this page.');
  }

  async function connectAdena() {
    needAdena();
    try {
      await window.adena.AddNetwork({ chainId: CHAIN_ID, chainName: 'Gno Onyx Testnet', rpcUrl: DEFAULT_RPC });
    } catch (e) { /* network may already have been added */ }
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

  /* ---------- UI (browser only) ---------- */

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
      listEl.innerHTML = '<div class="empty">No bounties yet. Be the first to post a bounty in this tavern.</div>';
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
    $('list-status').textContent = 'Loading from the Onyx realm...';
    try {
      state.bounties = await fetchBounties();
      renderStats();
      renderList();
      $('list-status').textContent = state.bounties.length
        ? 'Showing ' + state.bounties.length + ' ' + (state.bounties.length === 1 ? 'bounty' : 'bounties') + ' from the live realm.'
        : 'Live realm, no bounties yet.';
      clearNotice();
    } catch (e) {
      $('list-status').textContent = 'Failed to load from the realm.';
      notice('Could not read the Onyx realm: ' + e.message + '. Try reloading the page.', 'err');
    }
  }

  function detailRow(label, valueHtml) {
    return '<dt>' + esc(label) + '</dt><dd>' + valueHtml + '</dd>';
  }

  function renderDetail() {
    var b = state.selected;
    if (!b) return;
    $('detail-title').textContent = '#' + b.id + ' ' + b.title;
    var deadline = b.deadline ? new Date(b.deadline).toLocaleString('en-US') : '-';
    var proof = b.proof
      ? '<a href="' + esc(b.proof) + '" target="_blank" rel="noopener">' + esc(b.proof) + '</a>'
      : '-';
    $('detail-body').innerHTML =
      '<div>' + badge(b.status) + ' <strong>' + esc(formatGnot(b.reward)) + '</strong></div>' +
      '<dl class="kv">' +
      detailRow('Description', esc(b.description || '-')) +
      detailRow('Poster', '<span class="addr" title="' + esc(b.poster) + '">' + esc(shortAddr(b.poster)) + '</span>') +
      detailRow('Builder', b.builder ? '<span class="addr" title="' + esc(b.builder) + '">' + esc(shortAddr(b.builder)) + '</span>' : '-') +
      detailRow('Proof', proof) +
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
      html = '<p class="muted small">Connect Adena to see the actions you can take on this bounty.</p>';
    } else if (b.status === 'open') {
      if (me !== b.poster) html += actionBtn('claim', 'Claim This Bounty');
      if (me === b.poster) html += actionBtn('cancel', 'Cancel and Refund', 'btn-ghost');
    } else if (b.status === 'claimed') {
      if (me === b.builder) { html += actionBtn('proof', 'Submit Proof'); proofForm.classList.remove('hidden'); }
      if (me === b.poster) html += '<p class="muted small">This bounty is already claimed. You can cancel and refund if the builder passes the deadline without submitting proof.</p>' + actionBtn('cancel', 'Cancel and Refund', 'btn-ghost');
    } else if (b.status === 'submitted') {
      if (me === b.poster) {
        html += actionBtn('approve', 'Approve, Pay Builder');
        html += actionBtn('reject', 'Reject, Refund to Me', 'btn-ghost');
      }
      if (me === b.builder) html += actionBtn('timeout', 'Claim Timeout (past deadline)');
      if (me !== b.poster && me !== b.builder) html += '<p class="muted small">Proof is in and waiting for the poster to decide.</p>';
    } else {
      html = '<p class="muted small">This bounty is already ' + esc(STATUS_ID[b.status] || b.status).toLowerCase() + ', no more actions.</p>';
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
    $('detail-body').innerHTML = '<p class="muted">Loading detail...</p>';
    $('detail-actions').innerHTML = '';
    $('detail-card').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    try {
      var b = await fetchBountyDetail(id);
      if (!b) { $('detail-body').innerHTML = '<p class="muted">Bounty not found.</p>'; return; }
      state.selected = b;
      renderDetail();
    } catch (e) {
      $('detail-body').innerHTML = '<p class="muted">Failed to load detail: ' + esc(e.message) + '</p>';
    }
  }

  async function doAction(act) {
    var b = state.selected;
    if (!b) return;
    var label = { claim: 'Claim', proof: 'SubmitProof', approve: 'Approve', reject: 'Reject', cancel: 'Cancel', timeout: 'ClaimTimeout' }[act];
    try {
      notice('Sending the ' + label + ' transaction to Adena, check and approve it in your wallet...', 'info');
      var res;
      if (act === 'proof') {
        var proof = $('f-proof').value.trim();
        if (!proof) { notice('Fill in the proof link first.', 'err'); return; }
        res = await sendCall('SubmitProof', [b.id, proof], 0);
      } else if (act === 'claim') {
        res = await sendCall('Claim', [b.id], 0);
      } else {
        res = await sendCall(label, [b.id], 0);
      }
      var hash = txHashOf(res);
      notice('Transaction ' + label + ' sent.' + (hash ? ' Hash: ' + hash : ' Wait a few seconds, then reload the list.'), 'ok');
      setTimeout(function () { refreshList(); if (state.selectedId) showDetail(state.selectedId); }, 4000);
    } catch (e) {
      notice('Transaction failed or cancelled: ' + e.message, 'err');
    }
  }

  /* ---------- wiring ---------- */

  $('connect-btn').addEventListener('click', async function () {
    var btn = $('connect-btn');
    btn.disabled = true;
    btn.textContent = 'Connecting...';
    try {
      var addr = await connectAdena();
      $('wallet-pill').textContent = shortAddr(addr);
      $('wallet-pill').title = addr;
      $('wallet-pill').classList.remove('hidden');
      btn.classList.add('hidden');
      notice('Wallet connected: ' + addr, 'ok');
      if (state.selected) renderActions();
    } catch (e) {
      notice(e.message, 'err');
      btn.disabled = false;
      btn.textContent = 'Connect Adena';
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
      notice('Check the form again: title, description, reward above 0, duration 1 to 365 days.', 'err');
      return;
    }
    var rewardUgnot = Math.round(rewardGnot * UGNOT_PER_GNOT);
    var btn = $('create-btn');
    btn.disabled = true;
    try {
      notice('Sending the CreateBounty transaction to Adena, check and approve it in your wallet...', 'info');
      var res = await sendCall('CreateBounty', [title, desc, days], rewardUgnot);
      var hash = txHashOf(res);
      notice('Bounty created.' + (hash ? ' Hash: ' + hash : ' Wait a few seconds, then reload the list.'), 'ok');
      $('create-form').reset();
      $('f-reward').value = '0.1';
      $('f-days').value = '7';
      setTimeout(refreshList, 4000);
    } catch (e) {
      notice('Failed to create bounty: ' + e.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });

  $('proof-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    doAction('proof');
  });

  refreshList();

  } /* end browser guard */

  /* Export pure functions for Node testing (no effect in the browser). */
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
