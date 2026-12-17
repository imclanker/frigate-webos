window.FW = window.FW || {};

FW.FrigateClient = (function () {
  function normalizeServer(url) {
    if (!url) return '';
    url = String(url).trim();
    if (url && url.indexOf('http://') !== 0 && url.indexOf('https://') !== 0) {
      url = 'http://' + url;
    }
    return url.replace(/\/+$/, '');
  }

  // XHR-based transport: on webOS WebKit, cookies are stored and sent reliably
  // via XHR with withCredentials=true, while http()'s `credentials` option is
  // unreliable in packaged apps. Bearer tokens go in the Authorization header.
  function http(url, opts) {
    opts = opts || {};
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open(opts.method || 'GET', url, true);
      xhr.withCredentials = true;
      if (opts.responseType) xhr.responseType = opts.responseType;
      xhr.timeout = 30000;
      var headers = opts.headers || {};
      Object.keys(headers).forEach(function (k) { xhr.setRequestHeader(k, headers[k]); });
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        resolve({
          status: xhr.status,
          ok: xhr.status >= 200 && xhr.status < 300,
          statusText: xhr.statusText,
          headers: {
            get: function (n) { try { return xhr.getResponseHeader(n); } catch (e) { return null; } }
          },
          text: function () { try { return Promise.resolve(xhr.responseText); } catch (e) { return Promise.resolve(''); } },
          blob: function () { return Promise.resolve(xhr.response); }
        });
      };
      xhr.onerror = function () { reject(new TypeError('Network error — could not reach ' + url)); };
      xhr.ontimeout = function () { reject(new TypeError('Request timed out: ' + url)); };
      xhr.send(opts.body || null);
    });
  }

  function FrigateClient(session) {
    this.session = session || {};
    this.server = normalizeServer(this.session.server);
    this._refreshing = null;
  }

  FrigateClient.prototype.isConfigured = function () {
    return !!this.server && !!(this.session.apiKey || this.session.accessToken || this.session.user);
  };

  FrigateClient.prototype._authHeader = function () {
    if (this.session.apiKey) return 'Bearer ' + this.session.apiKey;
    if (this.session.accessToken) return 'Bearer ' + this.session.accessToken;
    return null;
  };

  FrigateClient.prototype._tokenExpired = function () {
    return this.session.tokenExpiry && Date.now() > this.session.tokenExpiry - 30000;
  };

  FrigateClient.prototype.refresh = function () {
    var self = this;
    if (!self.session.refreshToken && !self.session.accessToken) return Promise.reject(new Error('No session'));
    if (self._refreshing) return self._refreshing;
    // Per Frigate docs, visiting GET /api/auth refreshes the JWT cookie
    // automatically; legacy fallback is POST /api/refresh with the refresh token.
    self._refreshing = http(self.server + '/api/auth', { credentials: 'include' }).then(function (res) {
      if (res.ok) return res;
      if (self.session.refreshToken) {
        return http(self.server + '/api/refresh', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: self.session.refreshToken })
        }).then(function (res2) {
          if (!res2.ok) throw new Error('Refresh failed: HTTP ' + res2.status);
          return readJson(res2).then(function (data) {
            if (data && data.access_token) {
              self.session.accessToken = data.access_token;
              if (data.refresh_token) self.session.refreshToken = data.refresh_token;
            }
            return null;
          });
        });
      }
      throw new Error('Refresh failed: HTTP ' + res.status);
    }).then(function () {
      self.session.tokenExpiry = Date.now() + 24 * 3600 * 1000;
      FW.storage.saveSession(self.session);
      return self.session;
    }).finally(function () {
      self._refreshing = null;
    });
    return self._refreshing;
  };

  function readJson(res) {
    return res.text().then(function (text) {
      try {
        return JSON.parse(text);
      } catch (e) {
        var snippet = text ? text.slice(0, 120).replace(/\s+/g, ' ') : '(empty body)';
        throw new Error('HTTP ' + res.status + ' — non-JSON response: ' + snippet);
      }
    });
  }

  FrigateClient.prototype.login = function (user, password) {
    var self = this;
    // Per Frigate docs (docs.frigate.video/configuration/authentication):
    // POST /api/login with {user, password} returns HTTP 200 with an EMPTY body
    // and delivers the JWT in a Set-Cookie header (frigate_token, HttpOnly).
    // The JWT may also be used as a Bearer token; older versions return
    // {access_token, refresh_token} in the JSON body. Note: Set-Cookie is a
    // forbidden header in WebKit, so packaged webOS apps often cannot read it
    // and have limited cookie support — a Bearer token is the reliable path.
    function attempt(path) {
      return http(self.server + path, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: user, password: password })
      }).then(function (res) {
        if (!res.ok) {
          return res.text().then(function (t) {
            var snippet = t ? t.slice(0, 120).replace(/\s+/g, ' ') : '(empty body)';
            throw new Error('Login ' + path + ' failed: HTTP ' + res.status + ' — ' + snippet);
          });
        }
        var cookies = [];
        try {
          if (res.headers.getSetCookie) cookies = res.headers.getSetCookie();
          else {
            var sc = res.headers.get('set-cookie');
            if (sc) cookies = [sc];
          }
        } catch (e) { /* forbidden header */ }
        // Proxy-assisted capture: HAProxy can copy Set-Cookie into a readable
        // custom header (see README) since Set-Cookie is forbidden in WebKit.
        var xtoken = res.headers.get('x-frigate-token');
        if (xtoken) cookies.push(xtoken);
        var token = null;
        for (var i = 0; i < cookies.length; i++) {
          var m = /frigate_token=([^;]+)/.exec(cookies[i]);
          if (m) token = m[1];
        }
        return res.text().then(function (text) {
          var data = null;
          if (text) { try { data = JSON.parse(text); } catch (e) { data = null; } }
          if (!token && data && data.access_token) token = data.access_token;
          self.session.user = user;
          self.session.apiKey = null;
          self.session.accessToken = token || null;
          self.session.refreshToken = (data && data.refresh_token) || null;
          self.session.tokenExpiry = Date.now() + 24 * 3600 * 1000;
          FW.storage.saveSession(self.session);
          return self.session;
        });
      });
    }
    return attempt('/api/login').catch(function (e) {
      if (/404/.test(e.message)) return attempt('/login');
      throw e;
    });
  };

  // 'none' if /api/version answers without credentials, 'required' on 401/403
  FrigateClient.prototype.checkAuth = function () {
    return http(this.server + '/api/version', { credentials: 'include' }).then(function (res) {
      if (res.ok) return 'none';
      if (res.status === 401 || res.status === 403) return 'required';
      return res.text().then(function (t) {
        throw new Error('HTTP ' + res.status + ' on /api/version' + (t ? ' — ' + t.slice(0, 120) : ' (empty body)'));
      });
    });
  };

  FrigateClient.prototype.req = function (path, opts) {
    var self = this;
    opts = opts || {};
    function doFetch() {
      var headers = opts.headers || {};
      var auth = self._authHeader();
      if (auth) headers['Authorization'] = auth;
      if (opts.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
      return http(self.server + path, {
        method: opts.method || 'GET',
        headers: headers,
        credentials: 'include',
        body: opts.body || null
      });
    }
    return doFetch().then(function (res) {
      if (res.status === 401 && self.session.refreshToken && !opts._retried) {
        return self.refresh().then(function () {
          opts._retried = true;
          return doFetch();
        }).then(function (res2) {
          if (!res2.ok) throw new Error('Request failed (' + res2.status + ')');
          return res2;
        });
      }
      if (!res.ok) {
        return res.text().then(function (t) {
          var snippet = t ? t.slice(0, 120).replace(/\s+/g, ' ') : '(empty body)';
          throw new Error('Request failed: HTTP ' + res.status + ' — ' + snippet);
        });
      }
      return res;
    });
  };

  FrigateClient.prototype.json = function (path, opts) {
    return this.req(path, opts).then(readJson);
  };

  FrigateClient.prototype.fetchBlobUrl = function (path) {
    var self = this;
    return self.req(path, { responseType: 'blob' }).then(function (res) { return res.blob(); }).then(function (blob) {
      return URL.createObjectURL(blob);
    });
  };

  // ---- endpoints ----
  FrigateClient.prototype.version = function () {
    var self = this;
    // /api/version normally returns {"version": "x.y.z"} JSON, but some builds
    // (or proxies) return the bare version string as plain text — accept both.
    return this.req('/api/version').then(function (res) {
      return res.text().then(function (t) {
        try { return JSON.parse(t); } catch (e) { return { version: (t || '').trim() }; }
      });
    });
  };
  FrigateClient.prototype.config = function () { return this.json('/api/config'); };
  FrigateClient.prototype.cameras = function () {
    var self = this;
    return self.json('/api/cameras').catch(function () {
      return self.config().then(function (cfg) {
        var out = {};
        Object.keys(cfg.cameras || {}).forEach(function (name) { out[name] = cfg.cameras[name]; });
        return out;
      });
    });
  };

  FrigateClient.prototype.events = function (params) {
    var qs = [];
    params = params || {};
    Object.keys(params).forEach(function (k) {
      if (params[k] !== undefined && params[k] !== null && params[k] !== '') {
        qs.push(encodeURIComponent(k) + '=' + encodeURIComponent(params[k]));
      }
    });
    return this.json('/api/events' + (qs.length ? '?' + qs.join('&') : ''));
  };

  FrigateClient.prototype.eventSnapshotUrl = function (id) {
    return this.server + '/api/events/' + id + '/snapshot.jpg';
  };
  FrigateClient.prototype.eventClipUrl = function (id) {
    return this.server + '/api/events/' + id + '/clip.mp4';
  };

  FrigateClient.prototype.recordingsSummaryAll = function () {
    return this.json('/api/recordings/summary');
  };
  FrigateClient.prototype.recordingsSummary = function (camera) {
    return this.json('/api/' + encodeURIComponent(camera) + '/recordings/summary');
  };
  FrigateClient.prototype.recordingsRange = function (camera, after, end) {
    return this.json('/api/' + encodeURIComponent(camera) + '/recordings?after=' + after + '&end=' + end);
  };

  // HLS VOD playlists (append nothing; server returns playlist, we append /master.m3u8)
  FrigateClient.prototype.vodHourUrl = function (camera, yearMonth, day, hour) {
    return this.server + '/api/vod/' + encodeURIComponent(yearMonth) + '/' + day + '/' + hour + '/' + encodeURIComponent(camera) + '/master.m3u8';
  };
  FrigateClient.prototype.vodRangeUrl = function (camera, startTs, endTs) {
    return this.server + '/api/vod/' + encodeURIComponent(camera) + '/start/' + startTs + '/end/' + endTs + '/master.m3u8';
  };

  // Current Frigate serves the MJPEG feed at GET /api/<camera_name> (with
  // ?fps=&height= params) — the /api/mjpeg/<camera> path 404s on 0.14+.
  FrigateClient.prototype.mjpegUrl = function (camera, fps) {
    return this.server + '/api/' + encodeURIComponent(camera) + '?fps=' + (fps || 10) + '&height=720';
  };

  // go2rtc stream names (usually equal to camera names, but user-configurable)
  FrigateClient.prototype.go2rtcStreams = function () {
    return this.json('/api/go2rtc/streams').then(function (data) {
      var list = Array.isArray(data) ? data : (data && data.streams) || [];
      return list.map(function (s) { return typeof s === 'string' ? s : s.name; }).filter(Boolean);
    });
  };

  FrigateClient.prototype.streamForCamera = function (camera) {
    var self = this;
    return this.go2rtcStreams().then(function (names) {
      if (names.indexOf(camera) !== -1) return camera;
      var prefix = names.filter(function (n) { return n.indexOf(camera) === 0; });
      return (prefix[0] || camera);
    }).catch(function () { return camera; });
  };
  FrigateClient.prototype.latestSnapshotUrl = function (camera) {
    return this.server + '/api/' + encodeURIComponent(camera) + '/latest.jpg';
  };

  FW.normalizeServer = normalizeServer;
  return FrigateClient;
})();
