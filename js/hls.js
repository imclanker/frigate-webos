window.FW = window.FW || {};

// Minimal HLS (VOD) player on top of MediaSource Extensions, fetching every
// playlist/segment with the Bearer token so playback works with API keys too.
// Falls back to native <video src> (cookie auth) when MSE is unavailable.
FW.HlsPlayer = (function () {
  function HlsPlayer(video, playlistUrl, token) {
    this.video = video;
    this.url = playlistUrl;
    this.token = token;
    this.mediaSource = null;
    this.sourceBuffer = null;
    this.queue = [];
    this.segments = [];
    this.segIndex = 0;
    this.loading = false;
    this.ended = false;
    this.onError = null;
  }

  HlsPlayer.supported = function () {
    if (typeof MediaSource === 'undefined') return false;
    return MediaSource.isTypeSupported('video/mp2t') ||
      MediaSource.isTypeSupported('video/mp4; codecs="avc1.42E01E,mp4a.40.2"');
  };

  HlsPlayer.prototype._fetchText = function (url) {
    var headers = {};
    if (this.token) headers['Authorization'] = 'Bearer ' + this.token;
    return fetch(url, { headers: headers, credentials: 'include' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
      return res.text();
    });
  };

  HlsPlayer.prototype._fetchBuf = function (url) {
    var headers = {};
    if (this.token) headers['Authorization'] = 'Bearer ' + this.token;
    return fetch(url, { headers: headers, credentials: 'include' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
      return res.arrayBuffer();
    });
  };

  HlsPlayer.prototype._resolveUrl = function (base, rel) {
    if (/^https?:\/\//i.test(rel)) return rel;
    var idx = base.lastIndexOf('/');
    return base.slice(0, idx + 1) + rel;
  };

  HlsPlayer.prototype.start = function () {
    var self = this;
    if (!HlsPlayer.supported()) {
      self.video.src = self.url;
      self.video.play().catch(function () {});
      return Promise.resolve();
    }
    return self._fetchText(self.url).then(function (text) {
      var lines = text.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
      var isMaster = lines.some(function (l) { return l.indexOf('#EXT-X-STREAM-INF') === 0; });
      var playlistUrl = self.url;
      if (isMaster) {
        // pick the variant with the highest bandwidth
        var best = null, bestBw = -1;
        for (var i = 0; i < lines.length; i++) {
          if (lines[i].indexOf('#EXT-X-STREAM-INF') === 0) {
            var m = lines[i].match(/BANDWIDTH=(\d+)/);
            var bw = m ? parseInt(m[1], 10) : 0;
            if (bw > bestBw) { bestBw = bw; best = lines[i + 1]; }
          }
        }
        playlistUrl = self._resolveUrl(self.url, best || lines[lines.length - 1]);
      }
      self._playlistUrl = playlistUrl;
      // fetch the media playlist once to detect fMP4 (EXT-X-MAP) vs MPEG-TS
      return self._fetchText(playlistUrl).then(function (mediaText) {
        var mapUri = null;
        var mlines = mediaText.split('\n');
        for (var i = 0; i < mlines.length; i++) {
          if (mlines[i].indexOf('#EXT-X-MAP:') === 0) {
            var mm = mlines[i].match(/URI="([^"]+)"/);
            if (mm) mapUri = self._resolveUrl(playlistUrl, mm[1]);
          }
        }
        self._mapUrl = mapUri;
        var mime = mapUri ? 'video/mp4; codecs="avc1.640028,mp4a.40.2"' : 'video/mp2t';
        if (!MediaSource.isTypeSupported(mime)) mime = 'video/mp2t';
        self.mediaSource = new MediaSource();
        self.video.src = URL.createObjectURL(self.mediaSource);
        return new Promise(function (resolve, reject) {
          self.mediaSource.addEventListener('sourceopen', function () {
            self.sourceBuffer = self.mediaSource.addSourceBuffer(mime);
            self.sourceBuffer.addEventListener('updateend', function () { self._onUpdateEnd(); });
            resolve();
            self._loadPlaylist();
          });
          self.mediaSource.addEventListener('sourceended', function () { self.ended = true; });
        });
      });
    }).catch(function (err) {
      if (self.onError) self.onError(err);
      // fallback to native playback
      self.video.src = self.url;
      self.video.play().catch(function () {});
    });
  };

  HlsPlayer.prototype._loadPlaylist = function () {
    var self = this;
    if (self.loading) return;
    self.loading = true;
    self._fetchText(self._playlistUrl).then(function (text) {
      var lines = text.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
      var segs = [];
      var duration = 0;
      if (self._mapUrl) segs.push({ url: self._mapUrl, duration: 0, map: true });
      for (var i = 0; i < lines.length; i++) {
        var l = lines[i];
        if (l.indexOf('#EXTINF:') === 0) {
          duration = parseFloat(l.slice(8)) || 0;
        } else if (l.charAt(0) !== '#') {
          segs.push({ url: self._resolveUrl(self._playlistUrl, l), duration: duration });
          duration = 0;
        }
        if (l === '#EXT-X-ENDLIST') self.ended = true;
      }
      self.segments = segs;
      self.loading = false;
      self._pump();
    }).catch(function (err) {
      self.loading = false;
      if (self.onError) self.onError(err);
    });
  };

  HlsPlayer.prototype._pump = function () {
    var self = this;
    if (self.segIndex >= self.segments.length) {
      if (self.ended && self.mediaSource && self.mediaSource.readyState === 'open') {
        try { self.mediaSource.endOfStream(); } catch (e) { /* ignore */ }
      }
      return;
    }
    if (self.sourceBuffer.updating || self.queue.length > 0) return;
    var seg = self.segments[self.segIndex++];
    self._fetchBuf(seg.url).then(function (buf) {
      self.queue.push(buf);
      if (!self.sourceBuffer.updating) {
        var b = self.queue.shift();
        self.sourceBuffer.appendBuffer(b);
      }
    }).catch(function (err) {
      if (self.onError) self.onError(err);
    });
  };

  HlsPlayer.prototype._onUpdateEnd = function () {
    var self = this;
    if (self.queue.length > 0 && !self.sourceBuffer.updating) {
      var b = self.queue.shift();
      self.sourceBuffer.appendBuffer(b);
    } else {
      self._pump();
    }
  };

  HlsPlayer.prototype.stop = function () {
    try {
      if (this.sourceBuffer && this.sourceBuffer.updating) this.sourceBuffer.abort();
    } catch (e) { /* ignore */ }
    try { if (this.video) this.video.removeAttribute('src'); } catch (e) { /* ignore */ }
  };

  return HlsPlayer;
})();
