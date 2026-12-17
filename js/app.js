window.FW = window.FW || {};

FW.app = (function () {
  var appEl = null;
  var toastEl = null;
  var toastTimer = null;
  var cleanup = null;
  var focusables = [];
  var focusIndex = -1;

  var state = {
    client: null,
    cameras: [],
    events: [],
    eventIndex: -1,
    labels: []
  };

  var COMMON_LABELS = ['person', 'car', 'dog', 'cat', 'package', 'mail', 'bicycle', 'motorcycle', 'bird', 'license plate'];

  // ---------------- helpers ----------------

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.add('hidden'); }, 3500);
  }

  function fmtTime(ts) {
    var d = new Date(ts * 1000);
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' +
      p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  function fmtDur(sec) {
    sec = Math.round(sec || 0);
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return (h ? h + ':' + p(m) : m) + ':' + p(s);
  }

  function setCleanup(fn) { cleanup = fn; }

  function render(html) {
    if (cleanup) { try { cleanup(); } catch (e) { /* ignore */ } cleanup = null; }
    appEl.innerHTML = html;
    refreshFocus(0);
  }

  // ---------------- focus / remote ----------------

  function refreshFocus(idx) {
    focusables = Array.prototype.slice.call(appEl.querySelectorAll('.focusable'));
    if (!focusables.length) { focusIndex = -1; return; }
    focusIndex = Math.max(0, Math.min(idx == null ? 0 : idx, focusables.length - 1));
    focusables.forEach(function (el, i) {
      el.classList.toggle('focused', i === focusIndex);
      el.setAttribute('tabindex', i === focusIndex ? '0' : '-1');
    });
    try { focusables[focusIndex].focus(); } catch (e) { /* ignore */ }
  }

  function moveFocus(dir) {
    if (!focusables.length) return;
    var cur = focusables[focusIndex];
    var cr = cur.getBoundingClientRect();
    var cx = cr.left + cr.width / 2, cy = cr.top + cr.height / 2;
    var best = -1, bestScore = Infinity;
    for (var i = 0; i < focusables.length; i++) {
      if (i === focusIndex) continue;
      var r = focusables[i].getBoundingClientRect();
      var x = r.left + r.width / 2, y = r.top + r.height / 2;
      var dx = x - cx, dy = y - cy;
      var ok = (dir === 'left' && dx < -2) || (dir === 'right' && dx > 2) ||
               (dir === 'up' && dy < -2) || (dir === 'down' && dy > 2);
      if (!ok) continue;
      var primary = (dir === 'left' || dir === 'right') ? Math.abs(dx) : Math.abs(dy);
      var secondary = (dir === 'left' || dir === 'right') ? Math.abs(dy) : Math.abs(dx);
      var score = primary + secondary * 3;
      if (score < bestScore) { bestScore = score; best = i; }
    }
    if (best !== -1) refreshFocus(best);
  }

  function activateFocused() {
    if (focusIndex >= 0 && focusables[focusIndex]) focusables[focusIndex].click();
  }

  document.addEventListener('keydown', function (e) {
    var k = e.keyCode || e.which;
    if (k === 37) { moveFocus('left'); e.preventDefault(); }
    else if (k === 38) { moveFocus('up'); e.preventDefault(); }
    else if (k === 39) { moveFocus('right'); e.preventDefault(); }
    else if (k === 40) { moveFocus('down'); e.preventDefault(); }
    else if (k === 13 || k === 32) { activateFocused(); e.preventDefault(); }
    else if (k === 461 || (k === 27 && !e.target.classList.contains('focusable'))) {
      if (history.length > 1 && location.hash && location.hash !== '#/live') history.back();
      else if (location.hash && location.hash !== '#/live') location.hash = '#/live';
      e.preventDefault();
    }
  });

  // ---------------- routing ----------------

  function route() {
    var hash = location.hash || '#/live';
    var parts = hash.replace(/^#\//, '').split('/');
    var view = parts[0] || 'live';

    if (view === 'login') return viewLogin();
    if (!state.client || !state.client.isConfigured()) return viewLogin();

    if (view === 'live' && parts[1]) return viewLiveSingle(decodeURIComponent(parts[1]));
    if (view === 'live') return viewLive();
    if (view === 'events') return viewEvents();
    if (view === 'event' && parts[1]) return viewEventPlayer(decodeURIComponent(parts[1]));
    if (view === 'recordings') return viewRecordings();
    if (view === 'rec') return viewRecPlayer(decodeURIComponent(parts[1]), parts[2], parts[3], parts[4]);
    if (view === 'settings') return viewSettings();
    location.hash = '#/live';
  }

  window.addEventListener('hashchange', route);

  // ---------------- top bar ----------------

  function topbar(active) {
    var server = state.client ? esc(state.client.server) : '';
    return '' +
      '<div class="topbar">' +
        '<div class="brand"><img src="assets/icon80.png" alt=""><span>Frigate</span></div>' +
        '<div class="nav">' +
          navBtn('live', 'Live', active) +
          navBtn('events', 'Events', active) +
          navBtn('recordings', 'Recordings', active) +
          navBtn('settings', 'Settings', active) +
        '</div>' +
        '<div class="spacer"></div>' +
        '<div class="server-chip">' + server + '</div>' +
      '</div>';
  }

  function navBtn(view, label, active) {
    return '<button class="focusable nav-btn' + (active === view ? ' active' : '') +
      '" data-nav="' + view + '">' + label + '</button>';
  }

  function bindNav() {
    Array.prototype.forEach.call(appEl.querySelectorAll('.nav-btn'), function (btn) {
      btn.addEventListener('click', function () { location.hash = '#/' + btn.getAttribute('data-nav'); });
    });
  }

  // ---------------- login ----------------

  // Build a list of candidate base URLs to try: the entered URL first, then
  // scheme/port variants (Frigate's API is usually http://<host>:5000; the TV
  // cannot validate self-signed HTTPS certificates).
  function candidateServers(url) {
    var out = [];
    var m = /^(https?):\/\/([^\/:]+)(?::(\d+))?/.exec(url);
    if (m) {
      var scheme = m[1], host = m[2], port = m[3];
      out.push(url);
      if (scheme === 'https') out.push('http://' + host + (port ? ':' + port : ''));
      if (!port) {
        out.push('http://' + host + ':5000');
        if (scheme === 'http') out.push('https://' + host);
      }
    } else {
      // bare hostname: infer 443 (https) first, then Frigate's default http port
      var host2 = url.replace(/\/.*$/, '');
      out.push('https://' + host2);
      out.push('http://' + host2 + ':5000');
      out.push('http://' + host2);
    }
    return out.filter(function (v, i) { return out.indexOf(v) === i; });
  }

  function connectWithCandidates(candidates, user, pass, apiKey) {
    var errors = [];
    var chain = Promise.reject(new Error('no candidates'));
    candidates.forEach(function (srv) {
      chain = chain.catch(function () {
        var client = new FW.FrigateClient({ server: srv, user: user, apiKey: apiKey || null });
        return client.checkAuth().then(function (mode) {
          if (apiKey) {
            client.session.accessToken = apiKey;
            return client.version().then(function () { return client; });
          }
          return client.login(user, pass).then(function () {
            return client.version().then(function () { return client; });
          }).catch(function (loginErr) {
            if (mode === 'none') {
              return client.version().then(function () { return client; });
            }
            return client.req('/api/auth').then(function () {
              return client.version().then(function () { return client; });
            }).catch(function () { throw loginErr; });
          });
        }).catch(function (e) {
          errors.push(FW.normalizeServer(srv) + ' → ' + (e && e.message ? e.message : e));
          throw e;
        });
      });
    });
    return chain.catch(function () {
      throw new Error('All candidates failed. ' + errors.join(' | '));
    });
  }

  function viewLogin() {
    var s = FW.storage.getSession() || {};
    render(
      '<div class="login-wrap"><div class="login-card">' +
        '<div class="logo"><img src="assets/icon80.png" alt=""><span>Frigate</span></div>' +
        '<label>Server URL' +
          '<input id="f-server" class="focusable" type="text" placeholder="http://frigate.local:5000" value="' + esc(s.server || '') + '">' +
        '</label>' +
        '<div class="row">' +
          '<label>Username' +
            '<input id="f-user" class="focusable" type="text" autocomplete="off" value="' + esc(s.user || '') + '">' +
          '</label>' +
          '<label>Password' +
            '<input id="f-pass" class="focusable" type="password" autocomplete="off">' +
          '</label>' +
        '</div>' +
        '<label>API key / Bearer JWT (optional, used instead of username/password)' +
          '<input id="f-apikey" class="focusable" type="password" autocomplete="off" value="' + esc(s.apiKey || '') + '">' +
        '</label>' +
        '<button id="f-connect" class="btn primary focusable">Connect</button>' +
        '<div id="f-status" class="login-status"></div>' +
        '<div class="login-hint">Sign in with Frigate username/password (POST /api/login, cookie session), or paste a ' +
          'Bearer JWT directly. Packaged webOS apps have limited cookie support, so if you get a 401: in a desktop ' +
          'browser open Frigate → DevTools → Application → Cookies → copy the <b>frigate_token</b> value and paste it ' +
          'into the Bearer field above.<br>' +
          'Server URL: use the Frigate web UI address — behind a reverse proxy that is the proxy URL, ' +
          '<b>https://frigate.example.com</b> (proxies should forward to Frigate port <b>8971</b>, the authenticated ' +
          'port; 5000 is the internal unauthenticated port). A bare hostname tries https/443 first, then ' +
          'http://host:5000. HTTPS with a self-signed certificate will not work from the TV. Do not append /api.</div>' +
      '</div></div>'
    );

    var status = appEl.querySelector('#f-status');
    appEl.querySelector('#f-connect').addEventListener('click', function () {
      var rawServer = appEl.querySelector('#f-server').value.trim();
      var user = appEl.querySelector('#f-user').value.trim();
      var pass = appEl.querySelector('#f-pass').value;
      var apiKey = appEl.querySelector('#f-apikey').value.trim();
      if (!rawServer) { status.className = 'login-status error'; status.textContent = 'Enter the Frigate server URL.'; return; }
      if (!apiKey && (!user || !pass)) { status.className = 'login-status error'; status.textContent = 'Enter username/password or a Bearer token.'; return; }
      status.className = 'login-status';
      status.textContent = 'Connecting…';
      connectWithCandidates(candidateServers(rawServer), user, pass, apiKey)
        .then(function (client) {
          state.client = client;
          FW.storage.saveSession(client.session);
          appEl.querySelector('#f-server').value = client.server;
          status.className = 'login-status ok';
          status.textContent = 'Connected to ' + client.server;
          loadCameras().then(function () { location.hash = '#/live'; });
        }).catch(function (err) {
          status.className = 'login-status error';
          var msg = err && err.message ? err.message : String(err);
          if (/401/.test(msg)) {
            msg += ' — The login succeeded but the session cookie was rejected (packaged webOS apps have limited cookie support and cannot read Set-Cookie). ' +
              'Paste the JWT as a Bearer token instead: in a desktop browser open Frigate, DevTools → Application → Cookies → copy the frigate_token value into the "API key / Bearer token" field.';
          }
          status.textContent = 'Connection failed: ' + msg;
        });
    });
  }

  function loadCameras() {
    return state.client.cameras().then(function (cams) {
      state.cameras = Object.keys(cams || {}).sort();
    }).catch(function () {
      state.cameras = [];
    });
  }

  // ---------------- live ----------------

  var livePlayers = {};
  var liveCols = 2;

  function viewLive() {
    loadCameras().then(function () {
      if (!state.cameras.length) {
        render(topbar('live') + '<div class="content"><div class="empty-msg">No cameras found. Check the Frigate connection in Settings.</div></div>');
        bindNav();
        return;
      }
      renderLiveGrid();
    });
  }

  function liveMode() {
    // MJPEG is the reliable default on TVs; WebRTC is available via the toggle.
    return localStorage.getItem('fw_liveMode') || 'mjpeg';
  }

  function renderLiveGrid() {
    var tiles = state.cameras.map(function (cam) {
      return '<div class="cam-tile focusable" data-cam="' + esc(cam) + '">' +
        '<canvas width="640" height="360"></canvas>' +
        '<div class="cam-name">' + esc(cam) + '</div>' +
        '<div class="cam-status" data-status="' + esc(cam) + '">connecting…</div>' +
        '<div class="rec-dot" title="recording"></div>' +
      '</div>';
    }).join('');

    render(
      topbar('live') +
      '<div class="content">' +
        '<div class="toolbar">' +
          '<span class="label">Layout:</span>' +
          '<button class="btn focusable" id="cols-1">1×1</button>' +
          '<button class="btn focusable" id="cols-2">2×2</button>' +
          '<button class="btn focusable" id="refresh-cams">Refresh</button>' +
          '<span class="label">Live mode:</span>' +
          '<button class="btn focusable' + (liveMode() === 'webrtc' ? ' primary' : '') + '" id="mode-webrtc">WebRTC</button>' +
          '<button class="btn focusable' + (liveMode() === 'mjpeg' ? ' primary' : '') + '" id="mode-mjpeg">MJPEG</button>' +
        '</div>' +
        '<div class="live-grid cols-' + liveCols + '" id="live-grid">' + tiles + '</div>' +
      '</div>'
    );
    bindNav();

    appEl.querySelector('#cols-1').addEventListener('click', function () { liveCols = 1; renderLiveGrid(); });
    appEl.querySelector('#cols-2').addEventListener('click', function () { liveCols = 2; renderLiveGrid(); });
    appEl.querySelector('#refresh-cams').addEventListener('click', function () { viewLive(); });
    appEl.querySelector('#mode-webrtc').addEventListener('click', function () { localStorage.setItem('fw_liveMode', 'webrtc'); renderLiveGrid(); });
    appEl.querySelector('#mode-mjpeg').addEventListener('click', function () { localStorage.setItem('fw_liveMode', 'mjpeg'); renderLiveGrid(); });

    Array.prototype.forEach.call(appEl.querySelectorAll('.cam-tile'), function (tile) {
      var cam = tile.getAttribute('data-cam');
      tile.addEventListener('click', function () { location.hash = '#/live/' + encodeURIComponent(cam); });
      startLiveTile(cam, tile);
    });

    setCleanup(function () { stopAllLive(); });
  }

  function startLiveTile(cam, tile) {
    var canvas = tile.querySelector('canvas');
    var status = tile.querySelector('[data-status="' + cam + '"]');
    var token = state.client.session.apiKey || state.client.session.accessToken;
    var useWebrtc = liveMode() === 'webrtc' && FW.WebrtcPlayer.supported();
    var video = null;
    var player;

    function statusHandler(kind, msg) {
      if (!tile.isConnected) return;
      if (kind === 'live') status.textContent = 'live';
      else status.textContent = 'error: ' + msg;
      status.classList.toggle('err', kind === 'error');
    }

    if (useWebrtc) {
      video = document.createElement('video');
      video.muted = true;
      video.setAttribute('playsinline', '');
      video.autoplay = true;
      video.className = 'cam-video';
      tile.insertBefore(video, canvas);
      canvas.style.display = 'none';
      player = new FW.WebrtcPlayer(video, state.client, cam);
      player.onStatus = statusHandler;
      player._video = video;
      livePlayers[cam] = player;
      state.client.streamForCamera(cam).then(function (name) {
        player.streamName = name;
        return player.start();
      }).catch(function () {
        // fall back to MJPEG if WebRTC fails on this TV/server
        if (video && video.parentNode) video.parentNode.removeChild(video);
        canvas.style.display = '';
        var mp = new FW.MjpegPlayer(canvas, state.client.mjpegUrl(cam, 5), token);
        mp.onStatus = statusHandler;
        livePlayers[cam] = mp;
        mp.start();
        startSnapFallback(cam, tile, canvas, mp);
      });
      return;
    }

    player = new FW.MjpegPlayer(canvas, state.client.mjpegUrl(cam, 5), token);
    player.onStatus = statusHandler;
    livePlayers[cam] = player;
    player.start();
    startSnapFallback(cam, tile, canvas, player);
  }

  // snapshot fallback refresh in case MJPEG stalls
  function startSnapFallback(cam, tile, canvas, player) {
    var snapTimer = setInterval(function () {
      if (player._frameCount > 0) return;
      state.client.fetchBlobUrl('/api/' + encodeURIComponent(cam) + '/latest.jpg').then(function (url) {
        if (!tile.isConnected) { URL.revokeObjectURL(url); return; }
        var img = new Image();
        img.onload = function () {
          var ctx = canvas.getContext('2d');
          canvas.width = img.width; canvas.height = img.height;
          ctx.drawImage(img, 0, 0);
          URL.revokeObjectURL(url);
        };
        img.src = url;
      }).catch(function () {});
    }, 5000);
    player._snapTimer = snapTimer;
  }

  function stopAllLive() {
    Object.keys(livePlayers).forEach(function (cam) {
      var p = livePlayers[cam];
      if (p._snapTimer) clearInterval(p._snapTimer);
      if (p._video && p._video.parentNode) p._video.parentNode.removeChild(p._video);
      p.stop();
    });
    livePlayers = {};
  }

  function viewLiveSingle(cam) {
    var useWebrtc = liveMode() === 'webrtc' && FW.WebrtcPlayer.supported();
    render(
      '<div class="player-wrap">' +
        '<div class="player-stage">' +
          '<video id="single-video" class="single-video"' + (useWebrtc ? '' : ' style="display:none"') + ' muted playsinline autoplay></video>' +
          '<canvas class="focusable" id="single-canvas" width="1280" height="720" tabindex="0"' + (useWebrtc ? ' style="display:none"' : '') + '></canvas>' +
          '<div class="player-overlay">' +
            '<div class="player-title">' + esc(cam) + ' — live (' + (useWebrtc ? 'WebRTC' : 'MJPEG') + ') <span class="cam-status" id="single-status">connecting…</span></div>' +
            '<div><button class="btn focusable" id="back-live">Back to grid</button></div>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
    var canvas = appEl.querySelector('#single-canvas');
    var video = appEl.querySelector('#single-video');
    var status = appEl.querySelector('#single-status');
    var token = state.client.session.apiKey || state.client.session.accessToken;
    function statusHandler(kind, msg) {
      if (!status.isConnected) return;
      if (kind === 'live') status.textContent = 'live';
      else {
        status.textContent = 'error: ' + msg;
        status.classList.add('err');
        toast('Live error: ' + msg);
      }
    }
    var player;
    if (useWebrtc) {
      player = new FW.WebrtcPlayer(video, state.client, cam);
      player.onStatus = statusHandler;
      state.client.streamForCamera(cam).then(function (name) {
        player.streamName = name;
        return player.start();
      }).catch(function () {
        video.style.display = 'none';
        canvas.style.display = '';
        player = new FW.MjpegPlayer(canvas, state.client.mjpegUrl(cam), token);
        player.onStatus = statusHandler;
        player.start();
        startSnapFallback(cam, canvas.parentNode, canvas, player);
      });
    } else {
      player = new FW.MjpegPlayer(canvas, state.client.mjpegUrl(cam), token);
      player.onStatus = statusHandler;
      player.start();
      startSnapFallback(cam, canvas.parentNode, canvas, player);
    }
    appEl.querySelector('#back-live').addEventListener('click', function () { location.hash = '#/live'; });
    setCleanup(function () { player.stop(); });
  }

  // ---------------- events ----------------

  function viewEvents() {
    var camFilter = state._evCam || '';
    var labelFilter = state._evLabel || '';
    var limit = state._evLimit || '50';

    var camOpts = '<option value="">All cameras</option>' + state.cameras.map(function (c) {
      return '<option value="' + esc(c) + '"' + (c === camFilter ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var labelOpts = '<option value="">All labels</option>' + COMMON_LABELS.concat(state.labels).filter(function (v, i, a) {
      return a.indexOf(v) === i;
    }).map(function (l) {
      return '<option value="' + esc(l) + '"' + (l === labelFilter ? ' selected' : '') + '>' + esc(l) + '</option>';
    }).join('');

    render(
      topbar('events') +
      '<div class="content">' +
        '<div class="toolbar">' +
          '<span class="label">Camera:</span><select id="ev-cam" class="focusable">' + camOpts + '</select>' +
          '<span class="label">Label:</span><select id="ev-label" class="focusable">' + labelOpts + '</select>' +
          '<span class="label">Limit:</span><select id="ev-limit" class="focusable">' +
            ['25', '50', '100', '200'].map(function (n) {
              return '<option value="' + n + '"' + (n === limit ? ' selected' : '') + '>' + n + '</option>';
            }).join('') + '</select>' +
          '<button class="btn focusable" id="ev-load">Load events</button>' +
        '</div>' +
        '<div id="ev-list" class="event-list"><div class="loading-msg">Loading events…</div></div>' +
      '</div>'
    );
    bindNav();

    appEl.querySelector('#ev-cam').addEventListener('change', function (e) { state._evCam = e.target.value; });
    appEl.querySelector('#ev-label').addEventListener('change', function (e) { state._evLabel = e.target.value; });
    appEl.querySelector('#ev-limit').addEventListener('change', function (e) { state._evLimit = e.target.value; });
    appEl.querySelector('#ev-load').addEventListener('click', function () { loadEvents(); });
    loadEvents();
  }

  function loadEvents() {
    var list = appEl.querySelector('#ev-list');
    list.innerHTML = '<div class="loading-msg">Loading events…</div>';
    var params = { limit: state._evLimit || '50', has_clip: '1' };
    if (state._evCam) params.camera = state._evCam;
    if (state._evLabel) params.labels = state._evLabel;
    state.client.events(params).then(function (events) {
      events = (events || []).slice().sort(function (a, b) { return b.start_time - a.start_time; });
      state.events = events;
      events.forEach(function (ev) {
        (ev.data && ev.data.label ? [ev.data.label] : []).forEach(function (l) {
          if (state.labels.indexOf(l) === -1) state.labels.push(l);
        });
      });
      if (!events.length) {
        list.innerHTML = '<div class="empty-msg">No events match the filters.</div>';
        refreshFocus(0);
        return;
      }
      list.innerHTML = '';
      events.forEach(function (ev, i) {
        var card = document.createElement('div');
        card.className = 'event-card focusable';
        card.innerHTML =
          '<img class="thumb" data-ev="' + esc(ev.id) + '" alt="">' +
          '<div class="meta">' +
            '<div class="t">' + esc(ev.data && ev.data.label || 'event') + ' · ' + esc(ev.camera) + '</div>' +
            '<div class="s">' + fmtTime(ev.start_time) + ' · ' + fmtDur(ev.end_time ? ev.end_time - ev.start_time : ev.data.duration) + '</div>' +
            '<div class="s">' + (ev.has_clip ? '<span class="badge">clip</span>' : '') + (ev.has_snapshot ? '<span class="badge">snapshot</span>' : '') +
              (ev.data && ev.data.zones && ev.data.zones.length ? '<span class="badge">' + esc(ev.data.zones.join(', ')) + '</span>' : '') + '</div>' +
          '</div>';
        card.addEventListener('click', function () {
          state.eventIndex = i;
          location.hash = '#/event/' + encodeURIComponent(ev.id);
        });
        list.appendChild(card);
        state.client.fetchBlobUrl('/api/events/' + ev.id + '/snapshot.jpg?height=180').then(function (url) {
          var img = card.querySelector('img');
          if (img) img.src = url;
        }).catch(function () {});
      });
      refreshFocus(0);
    }).catch(function (err) {
      list.innerHTML = '<div class="empty-msg">Failed to load events: ' + esc(err.message) + '</div>';
      refreshFocus(0);
    });
  }

  // ---------------- event player ----------------

  function viewEventPlayer(id) {
    var ev = null;
    for (var i = 0; i < state.events.length; i++) if (state.events[i].id === id) { ev = state.events[i]; state.eventIndex = i; break; }
    if (!ev) { location.hash = '#/events'; return; }

    render(
      '<div class="player-wrap">' +
        '<div class="player-stage">' +
          '<video id="ev-video" class="focusable" controls="false" playsinline></video>' +
          '<img id="ev-snap" class="snap hidden" alt="">' +
          '<div class="player-overlay">' +
            '<div class="player-title">' + esc(ev.data && ev.data.label || 'event') + ' · ' + esc(ev.camera) + ' · ' + fmtTime(ev.start_time) + '</div>' +
            '<div class="seekbar focusable" id="ev-seek"><div class="fill" id="ev-fill"></div></div>' +
            '<div class="player-controls">' +
              '<button class="btn focusable" id="ev-play">Pause</button>' +
              '<button class="btn focusable" id="ev-prev">Prev</button>' +
              '<button class="btn focusable" id="ev-next">Next</button>' +
              '<span class="time" id="ev-time"></span>' +
              '<button class="btn focusable" id="ev-back">Back</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>'
    );

    var video = appEl.querySelector('#ev-video');
    var snap = appEl.querySelector('#ev-snap');
    var playBtn = appEl.querySelector('#ev-play');
    var seek = appEl.querySelector('#ev-seek');
    var fill = appEl.querySelector('#ev-fill');
    var timeEl = appEl.querySelector('#ev-time');
    var playing = false;

    function updateTime() {
      if (!isFinite(video.duration)) { timeEl.textContent = ''; return; }
      timeEl.textContent = fmtDur(video.currentTime) + ' / ' + fmtDur(video.duration);
      fill.style.width = (video.duration ? (video.currentTime / video.duration) * 100 : 0) + '%';
    }
    video.addEventListener('timeupdate', updateTime);
    video.addEventListener('play', function () { playing = true; playBtn.textContent = 'Pause'; });
    video.addEventListener('pause', function () { playing = false; playBtn.textContent = 'Play'; });

    playBtn.addEventListener('click', function () {
      if (video.paused) video.play().catch(function () {}); else video.pause();
    });
    seek.addEventListener('click', function (e) {
      if (!isFinite(video.duration) || !video.duration) return;
      var r = seek.getBoundingClientRect();
      var ratio = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      video.currentTime = ratio * video.duration;
    });
    appEl.querySelector('#ev-back').addEventListener('click', function () { location.hash = '#/events'; });
    appEl.querySelector('#ev-prev').addEventListener('click', function () {
      if (state.eventIndex > 0) location.hash = '#/event/' + encodeURIComponent(state.events[state.eventIndex - 1].id);
    });
    appEl.querySelector('#ev-next').addEventListener('click', function () {
      if (state.eventIndex >= 0 && state.eventIndex < state.events.length - 1) {
        location.hash = '#/event/' + encodeURIComponent(state.events[state.eventIndex + 1].id);
      }
    });

    if (ev.has_clip) {
      state.client.fetchBlobUrl('/api/events/' + ev.id + '/clip.mp4').then(function (url) {
        video.src = url;
        video.play().catch(function () {});
      }).catch(function () { showSnap(); });
    } else {
      showSnap();
    }
    function showSnap() {
      state.client.fetchBlobUrl('/api/events/' + ev.id + '/snapshot.jpg').then(function (url) {
        video.classList.add('hidden');
        snap.src = url;
        snap.classList.remove('hidden');
      }).catch(function () {});
    }
  }

  // ---------------- recordings ----------------

  function viewRecordings() {
    var cam = state._recCam || state.cameras[0] || '';
    var camOpts = state.cameras.map(function (c) {
      return '<option value="' + esc(c) + '"' + (c === cam ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');

    render(
      topbar('recordings') +
      '<div class="content">' +
        '<div class="toolbar">' +
          '<span class="label">Camera:</span><select id="rec-cam" class="focusable">' + camOpts + '</select>' +
          '<button class="btn focusable" id="rec-load">Load</button>' +
        '</div>' +
        '<div id="rec-days" class="rec-days"><div class="loading-msg">Select a camera and load recordings…</div></div>' +
      '</div>'
    );
    bindNav();
    appEl.querySelector('#rec-cam').addEventListener('change', function (e) { state._recCam = e.target.value; loadRecDays(); });
    appEl.querySelector('#rec-load').addEventListener('click', loadRecDays);
    if (cam) loadRecDays();
  }

  function loadRecDays() {
    var cam = state._recCam;
    var box = appEl.querySelector('#rec-days');
    if (!cam) return;
    box.innerHTML = '<div class="loading-msg">Loading recordings for ' + esc(cam) + '…</div>';
    state.client.recordingsSummary(cam).then(function (summary) {
      var days = Object.keys(summary || {}).sort().reverse();
      if (!days.length) {
        box.innerHTML = '<div class="empty-msg">No recordings for this camera.</div>';
        refreshFocus(0);
        return;
      }
      box.innerHTML = '';
      days.forEach(function (day) {
        var hours = summary[day] || {};
        var dayDiv = document.createElement('div');
        dayDiv.className = 'rec-day';
        var ym = day.slice(0, 7), dd = day.slice(8, 10);
        var hourKeys = Object.keys(hours).sort().reverse();
        dayDiv.innerHTML = '<div class="day-title">' + esc(day) + '</div><div class="rec-hours">' +
          hourKeys.map(function (h) {
            var info = hours[h] || {};
            return '<button class="rec-hour focusable" data-cam="' + esc(cam) + '" data-ym="' + esc(ym) + '" data-day="' + esc(dd) + '" data-hour="' + esc(h) + '">' +
              h + ':00<span class="dur">' + fmtDur(info.duration || 0) + '</span></button>';
          }).join('') + '</div>';
        box.appendChild(dayDiv);
      });
      Array.prototype.forEach.call(box.querySelectorAll('.rec-hour'), function (btn) {
        btn.addEventListener('click', function () {
          location.hash = '#/rec/' + encodeURIComponent(btn.getAttribute('data-cam')) + '/' +
            btn.getAttribute('data-ym') + '/' + btn.getAttribute('data-day') + '/' + btn.getAttribute('data-hour');
        });
      });
      refreshFocus(0);
    }).catch(function (err) {
      box.innerHTML = '<div class="empty-msg">Failed to load recordings: ' + esc(err.message) + '</div>';
      refreshFocus(0);
    });
  }

  // ---------------- recording player ----------------

  function viewRecPlayer(cam, ym, day, hour) {
    var hourStart = null;
    try {
      hourStart = new Date(ym + '-' + day + 'T' + (hour.length === 1 ? '0' + hour : hour) + ':00:00').getTime() / 1000;
    } catch (e) { /* ignore */ }
    if (hourStart == null || isNaN(hourStart)) { location.hash = '#/recordings'; return; }
    var hourEnd = hourStart + 3600;

    render(
      '<div class="player-wrap">' +
        '<div class="player-stage">' +
          '<video id="rec-video" class="focusable" playsinline></video>' +
          '<div class="player-overlay">' +
            '<div class="player-title">' + esc(cam) + ' · ' + esc(ym + '-' + day) + ' ' + esc(hour) + ':00 (recorded)</div>' +
            '<div class="seekbar focusable" id="rec-seek"><div class="fill" id="rec-fill"></div></div>' +
            '<div class="player-controls">' +
              '<button class="btn focusable" id="rec-play">Pause</button>' +
              '<span class="time" id="rec-time"></span>' +
              '<button class="btn focusable" id="rec-back">Back</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>'
    );

    var video = appEl.querySelector('#rec-video');
    var playBtn = appEl.querySelector('#rec-play');
    var seek = appEl.querySelector('#rec-seek');
    var fill = appEl.querySelector('#rec-fill');
    var timeEl = appEl.querySelector('#rec-time');
    var hls = null;
    var baseStart = hourStart, baseEnd = hourEnd;

    function updateTime() {
      var pos = baseStart + (isFinite(video.currentTime) ? video.currentTime : 0);
      timeEl.textContent = fmtTime(pos) + ' / ' + fmtTime(baseEnd);
      var total = baseEnd - baseStart;
      fill.style.width = (total > 0 && isFinite(video.currentTime) ? Math.min(100, (video.currentTime / total) * 100) : 0) + '%';
    }
    video.addEventListener('timeupdate', updateTime);
    video.addEventListener('play', function () { playBtn.textContent = 'Pause'; });
    video.addEventListener('pause', function () { playBtn.textContent = 'Play'; });

    playBtn.addEventListener('click', function () {
      if (video.paused) video.play().catch(function () {}); else video.pause();
    });
    appEl.querySelector('#rec-back').addEventListener('click', function () { location.hash = '#/recordings'; });
    seek.addEventListener('click', function (e) {
      var r = seek.getBoundingClientRect();
      var ratio = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      var newStart = baseStart + ratio * (baseEnd - baseStart);
      loadRange(Math.floor(newStart), baseEnd);
    });

    function loadRange(start, end) {
      if (hls) { hls.stop(); hls = null; }
      baseStart = start; baseEnd = end;
      var url = state.client.vodRangeUrl(cam, start, end);
      hls = new FW.HlsPlayer(video, url, state.client.session.apiKey || state.client.session.accessToken);
      hls.onError = function (err) { toast('Playback error: ' + (err && err.message ? err.message : err)); };
      hls.start().then(function () { video.play().catch(function () {}); });
      updateTime();
    }

    // start with the full hour playlist
    var url = state.client.vodHourUrl(cam, ym, day, hour.length === 1 ? '0' + hour : hour);
    hls = new FW.HlsPlayer(video, url, state.client.session.apiKey || state.client.session.accessToken);
    hls.onError = function (err) { toast('Playback error: ' + (err && err.message ? err.message : err)); };
    hls.start().then(function () { video.play().catch(function () {}); });

    setCleanup(function () { if (hls) hls.stop(); });
  }

  // ---------------- settings ----------------

  function viewSettings() {
    var s = state.client ? state.client.session : {};
    render(
      topbar('settings') +
      '<div class="content"><div class="settings-card">' +
        '<h1 class="section-title">Connection</h1>' +
        '<div class="kv"><span class="k">Server</span><span>' + esc(s.server || '—') + '</span></div>' +
        '<div class="kv"><span class="k">User</span><span>' + esc(s.user || (s.apiKey ? '(API key)' : '—')) + '</span></div>' +
        '<div class="kv" id="ver-row"><span class="k">Frigate version</span><span>…</span></div>' +
        '<div class="btn-row">' +
          '<button class="btn focusable" id="st-edit">Edit connection</button>' +
          '<button class="btn danger focusable" id="st-logout">Log out</button>' +
        '</div>' +
      '</div></div>'
    );
    bindNav();
    appEl.querySelector('#st-edit').addEventListener('click', function () { location.hash = '#/login'; });
    appEl.querySelector('#st-logout').addEventListener('click', function () {
      FW.storage.clearSession();
      state.client = null;
      toast('Logged out.');
      location.hash = '#/login';
    });
    state.client.version().then(function (v) {
      var el = appEl.querySelector('#ver-row span:last-child');
      if (el) el.textContent = v && v.version ? v.version : 'unknown';
    }).catch(function () {});
  }

  // ---------------- boot ----------------

  function boot() {
    appEl = document.getElementById('app');
    toastEl = document.getElementById('toast');
    var session = FW.storage.getSession();
    if (session && session.server) {
      state.client = new FW.FrigateClient(session);
      // verify the stored session, refreshing the token if needed
      var check = state.client.session.refreshToken && state.client._tokenExpired()
        ? state.client.refresh().catch(function () { return null; })
        : Promise.resolve(null);
      check.then(function () {
        return state.client.version().then(function () {
          loadCameras().then(function () {
            if (!location.hash || location.hash === '#') location.hash = '#/live';
            route();
          });
        }).catch(function () {
          // stored session invalid -> ask for login
          state.client = null;
          FW.storage.clearSession();
          location.hash = '#/login';
          route();
        });
      });
    } else {
      location.hash = '#/login';
      route();
    }
  }

  document.addEventListener('DOMContentLoaded', boot);

  return { route: route, state: state, toast: toast };
})();
