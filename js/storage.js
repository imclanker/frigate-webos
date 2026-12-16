window.FW = window.FW || {};

FW.storage = (function () {
  var PREFIX = 'frigate-webos.';

  function get(key) {
    try {
      var raw = localStorage.getItem(PREFIX + key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function set(key, value) {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  function del(key) {
    try {
      localStorage.removeItem(PREFIX + key);
    } catch (e) { /* ignore */ }
  }

  var SESSION_KEY = 'session';

  function getSession() { return get(SESSION_KEY); }
  function saveSession(session) { return set(SESSION_KEY, session); }
  function clearSession() { del(SESSION_KEY); }

  return {
    get: get,
    set: set,
    del: del,
    getSession: getSession,
    saveSession: saveSession,
    clearSession: clearSession
  };
})();
