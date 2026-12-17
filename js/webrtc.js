window.FW = window.FW || {};

// WebRTC live player using Frigate's proxied go2rtc endpoint
// POST /api/go2rtc/webrtc?src=<stream> with an SDP offer (Bearer-capable,
// works through the main proxy port — unlike go2rtc's own port 1984).
// The go2rtc stream name defaults to the camera name in Frigate.
FW.WebrtcPlayer = (function () {
  function WebrtcPlayer(video, client, streamName) {
    this.video = video;
    this.client = client;
    this.streamName = streamName;
    this.pc = null;
    this.onStatus = null;
    this._timer = null;
    this._reject = null;
  }

  WebrtcPlayer.supported = function () {
    return typeof RTCPeerConnection !== 'undefined';
  };

  WebrtcPlayer.prototype.start = function () {
    var self = this;
    if (!WebrtcPlayer.supported()) return Promise.reject(new Error('WebRTC not supported on this TV'));
    var pc = new RTCPeerConnection({ iceServers: [] });
    self.pc = pc;
    pc.addTransceiver('video', { direction: 'recvonly' });
    try { pc.addTransceiver('audio', { direction: 'recvonly' }); } catch (e) { /* video-only stream */ }
    pc.ontrack = function (e) {
      if (self._timer) { clearTimeout(self._timer); self._timer = null; }
      self.video.srcObject = e.streams[0];
      var p = self.video.play();
      if (p && p.catch) p.catch(function () {});
      if (self.onStatus) self.onStatus('live', '');
    };
    // Reject if the peer connection does not come up quickly (e.g. ICE
    // candidates unreachable through a proxy) so the caller can fall back.
    self._timer = setTimeout(function () {
      self._timer = null;
      var r = self._reject;
      self.stop();
      if (self.onStatus) self.onStatus('error', 'connect timeout');
      if (r) r(new Error('WebRTC connect timeout'));
    }, 8000);
    pc.oniceconnectionstatechange = function () {
      if ((pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'disconnected') && self.onStatus) {
        self.onStatus('error', 'ICE ' + pc.iceConnectionState);
      }
    };
    var promise = pc.createOffer().then(function (offer) {
      return pc.setLocalDescription(offer).then(function () { return offer; });
    }).then(function (offer) {
      var path = '/api/go2rtc/webrtc?src=' + encodeURIComponent(self.streamName);
      return self.client.req(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/sdp' },
        body: offer.sdp
      }).then(function (res) {
        return res.text().then(function (t) {
          var sdp = t;
          if (t.trim().charAt(0) === '{') sdp = JSON.parse(t).sdp;
          return pc.setRemoteDescription({ type: 'answer', sdp: sdp });
        });
      });
    });
    return new Promise(function (resolve, reject) {
      self._reject = reject;
      promise.then(resolve, reject);
    });
  };

  WebrtcPlayer.prototype.stop = function () {
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    if (this.pc) { try { this.pc.close(); } catch (e) {} this.pc = null; }
    if (this.video) this.video.srcObject = null;
  };

  return WebrtcPlayer;
})();
