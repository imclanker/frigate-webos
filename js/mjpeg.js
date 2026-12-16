window.FW = window.FW || {};

// Streams an MJPEG feed using a Bearer-authenticated fetch and renders
// frames onto a canvas (works for both password-token and API-key logins,
// where <img src> could not send the Authorization header).
FW.MjpegPlayer = (function () {
  function MjpegPlayer(canvas, url, token) {
    this.canvas = canvas;
    this.url = url;
    this.token = token;
    this.controller = null;
    this.running = false;
    this.onStatus = null;
    this._frameCount = 0;
  }

  MjpegPlayer.prototype.start = function () {
    var self = this;
    if (self.running) return;
    self.running = true;
    self.controller = new AbortController();
    var headers = {};
    if (self.token) headers['Authorization'] = 'Bearer ' + self.token;

    fetch(self.url, { headers: headers, credentials: 'include', signal: self.controller.signal })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        if (self.onStatus) self.onStatus('live', '');
        return self._pump(res.body.getReader());
      })
      .catch(function (err) {
        if (self.running && self.onStatus) self.onStatus('error', String(err && err.message || err));
      });
  };

  MjpegPlayer.prototype._pump = function (reader) {
    var self = this;
    var buffer = new Uint8Array(0);

    function concat(a, b) {
      var out = new Uint8Array(a.length + b.length);
      out.set(a, 0);
      out.set(b, a.length);
      return out;
    }

    function readNext() {
      return reader.read().then(function (chunk) {
        if (!self.running) return;
        if (chunk.done) return;
        buffer = concat(buffer, chunk.value);
        // extract every complete JPEG (FFD8 ... FFD9)
        var start = -1;
        for (var i = 0; i + 1 < buffer.length; i++) {
          if (buffer[i] === 0xff && buffer[i + 1] === 0xd8) { start = i; break; }
        }
        while (start !== -1) {
          var end = -1;
          for (var j = start + 2; j + 1 < buffer.length; j++) {
            if (buffer[j] === 0xff && buffer[j + 1] === 0xd9) { end = j + 2; break; }
          }
          if (end === -1) break;
          var jpeg = buffer.slice(start, end);
          buffer = buffer.slice(end);
          self._drawFrame(jpeg);
          start = -1;
          for (var k = 0; k + 1 < buffer.length; k++) {
            if (buffer[k] === 0xff && buffer[k + 1] === 0xd8) { start = k; break; }
          }
        }
        // keep buffer from growing unbounded
        if (buffer.length > 4 * 1024 * 1024) buffer = buffer.slice(buffer.length - 1024 * 1024);
        return readNext();
      });
    }
    return readNext();
  };

  MjpegPlayer.prototype._drawFrame = function (jpegBytes) {
    var self = this;
    var blob = new Blob([jpegBytes], { type: 'image/jpeg' });
    var url = URL.createObjectURL(blob);
    var img = new Image();
    img.onload = function () {
      var ctx = self.canvas.getContext('2d');
      if (self.canvas.width !== img.width) self.canvas.width = img.width;
      if (self.canvas.height !== img.height) self.canvas.height = img.height;
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      self._frameCount++;
    };
    img.onerror = function () { URL.revokeObjectURL(url); };
    img.src = url;
  };

  MjpegPlayer.prototype.stop = function () {
    this.running = false;
    if (this.controller) this.controller.abort();
    this.controller = null;
  };

  return MjpegPlayer;
})();
