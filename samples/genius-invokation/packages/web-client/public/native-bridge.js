/*
 * Local Android shell bridge.
 *
 * The WebView network stack on the target phone can fail to resolve/reach
 * Piovium hosts even though the native HttpURLConnection works.  All JSON API
 * calls use XMLHttpRequest (axios), so route those through the local native
 * bridge.  Streaming SSE keeps using fetch, with the native GET fallback in
 * MainActivity.  In a normal browser AndroidBridge is absent and this file is
 * a no-op.
 */
(function () {
  "use strict";
  var bridge = window.AndroidBridge;
  if (!bridge || typeof bridge.nativeRequest !== "function") {
    return;
  }
  var RealXHR = window.XMLHttpRequest;

  function parseHeaders(raw) {
    var headers = {};
    if (!raw) {
      return headers;
    }
    String(raw).trim().split(/[\r\n]+/).forEach(function (line) {
      var index = line.indexOf(":");
      if (index > 0) {
        var name = line.slice(0, index).trim();
        if (name) {
          headers[name] = line.slice(index + 1).trim();
        }
      }
    });
    return headers;
  }

  function NativeXHR() {
    this.readyState = 0;
    this.status = 0;
    this.statusText = "";
    this.response = null;
    this.responseText = "";
    this.responseType = "";
    this.responseURL = "";
    this.timeout = 0;
    this.withCredentials = false;
    this.onreadystatechange = null;
    this.onload = null;
    this.onerror = null;
    this.onabort = null;
    this.ontimeout = null;
    this.onloadend = null;
    this.upload = {
      addEventListener: function () {},
      removeEventListener: function () {}
    };
    this._headers = {};
    this._responseHeaders = {};
    this._listeners = {};
    this._method = "GET";
    this._url = "";
    this._aborted = false;
    this._real = null;
  }

  NativeXHR.prototype.open = function (method, url) {
    this._method = String(method || "GET").toUpperCase();
    this._url = String(url || "");
    this.readyState = 1;
    this._emit("readystatechange");
  };

  NativeXHR.prototype.setRequestHeader = function (name, value) {
    if (name === undefined || name === null || value === undefined || value === null) {
      return;
    }
    this._headers[String(name)] = String(value);
  };

  NativeXHR.prototype.send = function (body) {
    if (this._aborted) {
      return;
    }
    // Reads stay on the normal WebView stack, which MainActivity serves
    // through its native GET interceptor.  Only mutations use the synchronous
    // native bridge, so initial page loading is not blocked.
    if (this._method === "GET" || this._method === "HEAD") {
      this._sendReal(body);
      return;
    }
    var url;
    try {
      url = new URL(this._url, window.location.href).href;
    } catch (error) {
      this._fail(error);
      return;
    }
    var payload = "";
    if (body !== undefined && body !== null) {
      if (typeof body === "string") {
        payload = body;
      } else if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) {
        payload = body.toString();
      } else if (typeof ArrayBuffer !== "undefined" && body instanceof ArrayBuffer) {
        payload = new TextDecoder().decode(body);
      } else if (typeof Blob !== "undefined" && body instanceof Blob) {
        payload = String(body);
      } else if (typeof FormData !== "undefined" && body instanceof FormData) {
        payload = "";
      } else {
        payload = String(body);
      }
    }
    var raw;
    try {
      raw = bridge.nativeRequest(
        this._method,
        url,
        JSON.stringify(this._headers),
        payload
      );
    } catch (error) {
      this._fail(error);
      return;
    }
    var result;
    try {
      result = JSON.parse(raw);
    } catch (error) {
      this._fail(error);
      return;
    }
    if (result.error) {
      this._fail(new Error(String(result.error)));
      return;
    }
    this.status = result.status || 0;
    this.statusText = result.statusText || "";
    this.responseURL = url;
    this._responseHeaders = result.headers || {};
    this.responseText = result.body || "";
    if (this.responseType === "json") {
      try {
        this.response = this.responseText ? JSON.parse(this.responseText) : null;
      } catch (error) {
        this.response = null;
      }
    } else {
      this.response = this.responseText;
    }
    this.readyState = 4;
    this._emit("readystatechange");
    this._emit("load");
    this._emit("loadend");
  };

  NativeXHR.prototype._sendReal = function (body) {
    var self = this;
    var real;
    try {
      real = new RealXHR();
    } catch (error) {
      this._fail(error);
      return;
    }
    this._real = real;
    try {
      real.open(this._method, this._url, true);
      real.timeout = this.timeout;
      real.withCredentials = this.withCredentials;
      if (this.responseType) {
        real.responseType = this.responseType;
      }
      for (var name in this._headers) {
        if (Object.prototype.hasOwnProperty.call(this._headers, name)) {
          try {
            real.setRequestHeader(name, this._headers[name]);
          } catch (ignored) {
            // Header not allowed by the real XHR.
          }
        }
      }
      real.onreadystatechange = function () {
        self.readyState = real.readyState;
        self.status = real.status;
        self.statusText = real.statusText;
        self.responseURL = real.responseURL;
        self._responseHeaders = parseHeaders(real.getAllResponseHeaders());
        if (real.readyState === 4) {
          try {
            self.response = real.response;
          } catch (ignored) {
            self.response = null;
          }
          try {
            self.responseText = real.responseText;
          } catch (ignored) {
            self.responseText = "";
          }
        }
        self._emit("readystatechange");
      };
      real.onerror = function () {
        self._emit("error");
      };
      real.onabort = function () {
        self._emit("abort");
      };
      real.ontimeout = function () {
        self._emit("timeout");
      };
      real.onloadend = function () {
        self.readyState = 4;
        self._emit("loadend");
      };
      real.send(body);
    } catch (error) {
      this._fail(error);
    }
  };

  NativeXHR.prototype.abort = function () {
    this._aborted = true;
    if (this._real) {
      try {
        this._real.abort();
      } catch (ignored) {
        // ignore
      }
    }
    this.status = 0;
    this.readyState = 4;
    this.response = null;
    this.responseText = "";
    this._emit("readystatechange");
    this._emit("abort");
    this._emit("loadend");
  };

  NativeXHR.prototype.getAllResponseHeaders = function () {
    var lines = [];
    for (var name in this._responseHeaders) {
      if (Object.prototype.hasOwnProperty.call(this._responseHeaders, name)) {
        lines.push(name + ": " + this._responseHeaders[name]);
      }
    }
    return lines.join("\r\n");
  };

  NativeXHR.prototype.getResponseHeader = function (name) {
    var wanted = String(name || "").toLowerCase();
    for (var key in this._responseHeaders) {
      if (
        Object.prototype.hasOwnProperty.call(this._responseHeaders, key) &&
        key.toLowerCase() === wanted
      ) {
        return String(this._responseHeaders[key]);
      }
    }
    return null;
  };

  NativeXHR.prototype.addEventListener = function (type, listener) {
    if (typeof listener !== "function") {
      return;
    }
    if (!this._listeners[type]) {
      this._listeners[type] = [];
    }
    if (this._listeners[type].indexOf(listener) === -1) {
      this._listeners[type].push(listener);
    }
  };

  NativeXHR.prototype.removeEventListener = function (type, listener) {
    var list = this._listeners[type];
    if (!list) {
      return;
    }
    var index = list.indexOf(listener);
    if (index >= 0) {
      list.splice(index, 1);
    }
  };

  NativeXHR.prototype.dispatchEvent = function (event) {
    this._emit(event && event.type ? event.type : "");
    return true;
  };

  NativeXHR.prototype._fail = function (error) {
    this.status = 0;
    this.statusText = "";
    this.readyState = 4;
    this.response = null;
    this.responseText = "";
    this._emit("readystatechange");
    this._emit("error");
    this._emit("loadend");
  };

  NativeXHR.prototype._emit = function (type) {
    if (!type) {
      return;
    }
    var event = {
      type: type,
      target: this,
      currentTarget: this
    };
    var handler = this["on" + type];
    if (typeof handler === "function") {
      try {
        handler.call(this, event);
      } catch (error) {
        setTimeout(function () {
          throw error;
        }, 0);
      }
    }
    var listeners = this._listeners[type];
    if (listeners) {
      listeners.slice().forEach(function (listener) {
        try {
          listener.call(this, event);
        } catch (error) {
          setTimeout(function () {
            throw error;
          }, 0);
        }
      }, this);
    }
  };

  window.XMLHttpRequest = NativeXHR;

  // If the shell ever fails to boot, surface the real client-side exception
  // instead of leaving a blank page.  This only appears for uncaught errors.
  var errorBox = null;
  function reportError(text) {
    try {
      if (!errorBox) {
        errorBox = document.createElement("pre");
        errorBox.id = "native-bridge-error";
        errorBox.style.cssText =
          "position:fixed;left:0;right:0;bottom:0;z-index:2147483647;" +
          "max-height:45vh;overflow:auto;margin:0;padding:12px;" +
          "background:rgba(30,20,10,.92);color:#fff;font:12px/1.4 monospace;" +
          "white-space:pre-wrap;text-align:left;";
        document.body.appendChild(errorBox);
      }
      errorBox.textContent += String(text).slice(0, 2000) + "\n";
    } catch (ignored) {
      // The page may not have a body yet.
    }
  }
  window.addEventListener("error", function (event) {
    reportError(
      (event.message || "Script error") +
        (event.error && event.error.stack ? "\n" + event.error.stack : "")
    );
  });
  window.addEventListener("unhandledrejection", function (event) {
    var reason = event.reason;
    reportError(
      "Unhandled rejection: " +
        (reason && reason.message
          ? reason.message + "\n" + (reason.stack || "")
          : String(reason))
    );
  });
})();
