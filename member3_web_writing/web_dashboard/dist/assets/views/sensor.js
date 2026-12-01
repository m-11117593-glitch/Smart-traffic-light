window.M3 = window.M3 || {};
(function (M) {
  "use strict";
  M.views = M.views || {};

  var REDUCE = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var BUCKETS = [
    { id: "car", label: "Cars", chip: "Car", hint: "CARS" },
    { id: "motorcycle", label: "Motorcycles", chip: "Motorcycle", hint: "MOTORCYCLES" },
    { id: "truck", label: "Trucks", chip: "Truck", hint: "TRUCKS" },
    { id: "emergency", label: "Emergency", chip: "Emergency", hint: "AMBULANCE + FIRETRUCK" }
  ];
  var FILTERS = [{ id: "all", label: "All" }].concat(BUCKETS.map(function (b) {
    return { id: b.id, label: b.chip };
  }));

  function data() {
    var d = (M.DATA && M.DATA.sensorSamples) || (window.DATA && window.DATA.sensorSamples) || {};
    return { model: d.model || {}, samples: d.samples || [], status: d.status || "demo", note: d.note || "" };
  }

  function pct(v) { return (v * 100).toFixed(3); }

  /* what the checkpoint cannot do, said out loud instead of hidden */
  function modelNote(S) {
    var cls = ((S.model && S.model.classes) || []).map(function (c) { return String(c).toLowerCase(); });
    var gaps = [];
    if (cls.length && cls.indexOf("ambulance") < 0 && cls.indexOf("firetruck") < 0) gaps.push("no emergency class");
    return "<p class=\"foot-note model-note\">Per frame, not per hour. " +
      (gaps.length ? "This checkpoint has " + gaps.join(" and ") + ", so nothing here can be flagged as an emergency vehicle. " : "") +
      "Emergency counts only when the ambulance or firetruck class fires. " +
      "Tick Boxes to check the page against the picture: a vehicle with no box is one the model missed.</p>";
  }

  function specCards(S) {
    var m = S.model || {};
    var has = !!m.arch;
    function card(label, value, unit, foot) {
      return "<article class=\"stat spec-card\">" +
        "<div class=\"stat-label\">" + label + "</div>" +
        "<div class=\"stat-value\">" + value + (unit ? "<span class=\"unit\">" + unit + "</span>" : "") + "</div>" +
        "<div class=\"stat-foot\">" + (foot || "") + "</div>" +
      "</article>";
    }
    /* the page only ever shows the four output buckets, never the raw head */
    return [
      card("Model", has ? (m.arch || "YOLO") : "<span class=\"missing\">&#8212;</span>",
        "", has ? (m.framework || "ONNX export") : "<span class=\"tag\">awaiting camera repo</span>"),
      card("Input", has ? String(m.input || "").replace("x", " &times; ") : "<span class=\"missing\">&#8212;</span>",
        "", has ? "letterboxed square, end-to-end head" : "&nbsp;"),
      card("Classes", has ? "4" : "<span class=\"missing\">&#8212;</span>",
        has ? "classes" : "", has ? "car - motorcycle - truck - emergency" : "&nbsp;"),
      card("Latency", (m.latency_ms === null || m.latency_ms === undefined) ? "<span class=\"missing\">&#8212;</span>" : M.F.num(m.latency_ms, 1),
        m.latency_ms === null || m.latency_ms === undefined ? "" : "ms",
        m.conf ? "conf " + M.F.num(m.conf, 2) + " - CPU per frame" : "&nbsp;")
    ].join("");
  }

  M.views.sensor = {
    sel: null,
    filter: "all",
    boxes: true,
    conf: true,

    mount: function (root) {
      var self = this;
      var S = data();
      this.root = root;
      this.S = S;

      if (!S.samples.length) {
        root.innerHTML =
          "<div class=\"section-head\" style=\"margin-top:0\"><h2>Camera perception</h2>" +
            "<span class=\"hint\">edge detector, on-device</span></div>" +
          "<div class=\"product-card\"><div class=\"empty\">No frames yet.<br>" +
            "Drop .jpg / .png photos into <b>web_dashboard/sample_frames/</b> and run " +
            "<b>python tools/build_sensor_data.py</b> - the page picks them up on the next load.</div></div>";
        return;
      }

      /* arrive with a clean state so the rendered toggles never lie */
      this.local = this.local || [];
      this.sel = S.samples[0].id;
      this.filter = "all";
      this.boxes = true;
      this.conf = true;
      root.innerHTML =
        "<div class=\"section-head\" style=\"margin-top:0\">" +
          "<h2>Camera perception</h2>" +
          "<span class=\"hint\">edge detector on the mast - " + S.samples.length + " frame" + (S.samples.length === 1 ? "" : "s") + "</span>" +
        "</div>" +
        "<div class=\"stats spec-grid\">" + specCards(S) + "</div>" +
        modelNote(S) +

        "<div class=\"sensor\" data-role=\"sensor\">" +
          "<div class=\"product-card sensor-card\">" +
            "<div class=\"card-head\">" +
              "<div class=\"card-title\">Frame scanner</div>" +
              "<div class=\"sensor-tools\">" +
                "<div class=\"seg\" data-role=\"filter\">" +
                  FILTERS.map(function (f) {
                    return "<button type=\"button\" data-filter=\"" + f.id + "\"" +
                      (f.id === "all" ? " class=\"on\"" : "") + ">" + f.label + "</button>";
                  }).join("") +
                "</div>" +
                "<button class=\"toggle on\" type=\"button\" data-toggle=\"boxes\" aria-pressed=\"true\">Boxes</button>" +
                "<button class=\"toggle on\" type=\"button\" data-toggle=\"conf\" aria-pressed=\"true\">Confidence</button>" +
                "<button class=\"toggle toggle-icon\" type=\"button\" data-role=\"refresh\" title=\"Re-analyse this frame\" aria-label=\"Re-analyse this frame\">" +
                  "<svg viewBox=\"0 0 24 24\" width=\"13\" height=\"13\" fill=\"none\" stroke=\"currentColor\"" +
                  " stroke-width=\"2.2\" stroke-linecap=\"round\" aria-hidden=\"true\">" +
                    "<path d=\"M20 11a8 8 0 1 0-2.6 6.1\"/><path d=\"M20 4v7h-7\"/></svg>" +
                  "<span class=\"refresh-label\">Re-analyse</span>" +
                "</button>" +
              "</div>" +
            "</div>" +
            "<div class=\"sensor-stage\" data-role=\"stage\" tabindex=\"0\"" +
              " aria-label=\"Scanner screen. Drop a frame here, or pick one from the tray below.\">" +
              "<div class=\"stage-empty\" data-role=\"stageempty\">Drop a frame here</div>" +
              "<div class=\"stage-wrap\" data-role=\"wrap\" role=\"img\" aria-label=\"Scanned traffic frame\" hidden>" +
                "<img class=\"stage-img\" data-role=\"img\" alt=\"\">" +
                "<div class=\"vboxes\" data-role=\"vboxes\"></div>" +
                "<span class=\"scan\" data-role=\"scan\" aria-hidden=\"true\"></span>" +
              "</div>" +
              "<div class=\"stage-drop\" data-role=\"drop\" aria-hidden=\"true\"><span>Drop image to scan</span></div>" +
              "<div class=\"stage-hud\" data-role=\"hud\"></div>" +
            "</div>" +
            "<div class=\"dock\" data-role=\"dock\"></div>" +
            "<div class=\"dock-hint\">click a frame, drag one onto the screen - or upload your own photo</div>" +
            "<input class=\"file-input\" data-role=\"file\" type=\"file\" multiple hidden" +
              " accept=\"image/png,image/jpeg,image/webp\">" +
          "</div>" +

          "<aside class=\"sensor-panel\">" +
            "<div class=\"panel-head\">" +
              "<span>Vehicles detected</span>" +
              "<span class=\"tag " + (S.status === "live" ? "tag-live" : "tag-demo") + "\" data-role=\"mode\">" +
                (S.status === "live" ? "live model" : "demo") + "</span>" +
            "</div>" +
            "<div class=\"count-total\"><span class=\"count-num\" data-role=\"total\">0</span>" +
              "<span class=\"count-cap\">total in frame</span></div>" +
            "<div class=\"count-grid\">" +
              BUCKETS.map(function (b) {
                return "<button class=\"ccard\" type=\"button\" data-cls=\"" + b.id + "\">" +
                  "<span class=\"ccard-label\">" + b.label + "</span>" +
                  "<span class=\"ccard-num\" data-count=\"" + b.id + "\">0</span>" +
                  "<span class=\"ccard-hint\">" + b.hint + "</span>" +
                "</button>";
              }).join("") +
            "</div>" +
            "<p class=\"count-note\">Four separate classes - car, motorcycle, truck, emergency - so the four cards always add up to the total.</p>" +
            "<div class=\"sensor-callout\">" +
              "<div class=\"callout-title\">How this feeds signal control</div>" +
              "<div class=\"callout-body\">each frame yields per-approach counts of cars, motorcycles, trucks and emergency vehicles - " +
                "<b>Sense</b> turns them into lane queues, <b>Shield</b> checks every phase against the safety rules, " +
                "<b>Signal</b> picks the phase. <a href=\"#algorithm\">see the arm comparison</a></div>" +
            "</div>" +
          "</aside>" +
        "</div>";

      this.stage = root.querySelector("[data-role=stage]");
      this.wrap = root.querySelector("[data-role=wrap]");
      this.img = root.querySelector("[data-role=img]");
      this.vboxes = root.querySelector("[data-role=vboxes]");
      this.hud = root.querySelector("[data-role=hud]");
      this.scanEl = root.querySelector("[data-role=scan]");
      this.stageEmpty = root.querySelector("[data-role=stageempty]");
      this.sensor = root.querySelector("[data-role=sensor]");
      this.dock = root.querySelector("[data-role=dock]");
      this.fileInput = root.querySelector("[data-role=file]");
      this.dropEl = root.querySelector("[data-role=drop]");
      this.badge = root.querySelector("[data-role=mode]");

      this.renderDock();
      this.wireDock();
      this.wireStage();
      this.wireFilters();
      /* label collisions are a function of width, so re-check on resize */
      var self = this;
      this._onResize = function () {
        window.clearTimeout(self._resizeT);
        self._resizeT = window.setTimeout(function () { self.layoutTags(); }, 140);
      };
      window.addEventListener("resize", this._onResize);
      this.select(this.sel, true);
      M.reveal(root.querySelectorAll(".spec-card, .sensor-card, .sensor-panel"), { stagger: .05 });
      /* fetch the 18 MB CAMERA_ML weights in the background so the first
         Re-analyse press is a forward pass, not a download */
      if (M.clientDetector && M.clientDetector.warm) {
        window.setTimeout(function () { M.clientDetector.warm(); }, 1400);
      }
    },

    /* ---------------------------------------------------------------- dock */
    wireDock: function () {
      var self = this;
      Array.prototype.forEach.call(this.dock.querySelectorAll(".thumb[data-id]"), function (btn) {
        var id = btn.getAttribute("data-id");
        btn.addEventListener("click", function (e) {
          if (e.target && e.target.closest && e.target.closest("[data-remove]")) return;
          self.select(id);
        });
        btn.addEventListener("keydown", function (e) {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); self.select(id); }
        });
        btn.addEventListener("dragstart", function (e) {
          if (!e.dataTransfer) return;
          e.dataTransfer.setData("text/plain", id);
          e.dataTransfer.effectAllowed = "copy";
          btn.classList.add("dragging");
        });
        btn.addEventListener("dragend", function () { btn.classList.remove("dragging"); });
      });
      Array.prototype.forEach.call(this.dock.querySelectorAll("[data-remove]"), function (b) {
        var id = b.getAttribute("data-remove");
        b.addEventListener("click", function (e) { e.stopPropagation(); self.removeUpload(id); });
        b.addEventListener("keydown", function (e) {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); self.removeUpload(id); }
        });
      });
      var up = this.dock.querySelector("[data-role=upload]");
      if (up) up.addEventListener("click", function () { if (self.fileInput) self.fileInput.click(); });
      if (this.fileInput && !this.fileInput.__wired) {
        this.fileInput.__wired = true;
        this.fileInput.addEventListener("change", function () {
          if (this.files && this.files.length) self.uploadFiles(this.files);
          this.value = "";
        });
      }
    },

    /* ------------------------------------------------------------ uploads */
    allSamples: function () {
      return this.S.samples.concat(this.local);
    },

    renderDock: function () {
      var items = this.allSamples().map(function (s) {
        var img = s.src || ("assets/img/sensor/" + s.filename);
        var tag = s.custom ? "<span class=\"thumb-tag\">Custom</span>" : "";
        var x = s.custom
          ? "<button class=\"thumb-x\" type=\"button\" data-remove=\"" + s.id + "\"" +
            " aria-label=\"Remove " + s.title + "\" title=\"Remove\">&times;</button>"
          : "";
        return "<div class=\"thumb" + (s.custom ? " thumb-custom" : "") + "\" role=\"button\" tabindex=\"0\"" +
            " draggable=\"true\" data-id=\"" + s.id + "\" aria-pressed=\"false\" title=\"Scan " + s.title + "\">" +
            "<span class=\"thumb-img\"><img src=\"" + img + "\" alt=\"\" loading=\"lazy\">" + tag + x + "</span>" +
            "<span class=\"thumb-cap\">" + s.title + "</span>" +
            "<span class=\"thumb-meta\">" + s.counts.total + " veh &middot; " + M.F.num(s.inference_ms, 0) + " ms</span>" +
          "</div>";
      }).join("");
      this.dock.innerHTML = items +
        "<button class=\"thumb thumb-upload\" type=\"button\" data-role=\"upload\">" +
          "<span class=\"thumb-img upload-img\" aria-hidden=\"true\">" +
            "<svg viewBox=\"0 0 24 24\" width=\"20\" height=\"20\" fill=\"none\" stroke=\"currentColor\"" +
            " stroke-width=\"2\" stroke-linecap=\"round\"><path d=\"M12 5v14M5 12h14\"/></svg>" +
          "</span>" +
          "<span class=\"thumb-cap\">Upload photo</span>" +
          "<span class=\"thumb-meta\">png &middot; jpg &middot; webp</span>" +
        "</button>";
    },

    uploadFiles: function (files) {
      var self = this;
      var seen = 0;
      Array.prototype.forEach.call(files, function (file) {
        if (!file || !/^image\/(png|jpeg|webp)$/i.test(file.type || "")) return;
        seen++;
        self.addUpload(file);
      });
      if (!seen) this.flash("Only png, jpg or webp images can be scanned.");
      else if (!this.S.samples.length) this.S.samples = this.S.samples;
    },

    addUpload: function (file) {
      var self = this;
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var t0 = (window.performance && window.performance.now) ? window.performance.now() : Date.now();
        M.clientDetector.detect(img, file, function (err, dets, status, meta) {
          if (err) {
            self.flash(err.code === "TAINT" ? "Your browser blocks pixel access on file:// - serve the folder over http to scan." : "Could not read that image.");
            URL.revokeObjectURL(url);
            return;
          }
          var t1 = (window.performance && window.performance.now) ? window.performance.now() : Date.now();
          status = status || "client_preview";
          self._uid = (self._uid || 0) + 1;
          var name = (file.name || "your photo").replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
          var sample = {
            id: "u" + self._uid,
            title: (name || "Your photo").slice(0, 34),
            filename: null, src: url, custom: true, file: file,
            width: img.naturalWidth, height: img.naturalHeight,
            inference_ms: (meta && meta.ms) || Math.round((t1 - t0) * 10) / 10,
            model_name: status === "live" ? ((meta && meta.model) || "CAMERA_ML") : "browser preview",
            status: status,
            counts: M.clientDetector.counts(dets),
            detections: dets
          };
          self.local.push(sample);
          self.renderDock();
          self.wireDock();
          self.select(sample.id);
        });
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        self.flash("That file did not load as an image.");
      };
      img.src = url;
    },

    removeUpload: function (id) {
      var keep = [], drop = null;
      for (var i = 0; i < this.local.length; i++) {
        if (this.local[i].id === id) drop = this.local[i];
        else keep.push(this.local[i]);
      }
      if (!drop) return;
      if (drop.src) URL.revokeObjectURL(drop.src);
      this.local = keep;
      this.renderDock();
      this.wireDock();
      if (this.sel === id) this.select((this.local[0] || this.S.samples[0]).id);
      else this.markThumb(this.sel);
    },

    syncFilterPill: function () {
      var seg = this.root && this.root.querySelector("[data-role=filter]");
      if (seg && seg.__sync) seg.__sync();
    },

    setBadge: function (s) {
      var b = this.badge;
      if (!b) return;
      if (s.status === "live") {
        b.className = "tag tag-live";
        b.textContent = "live model";
        b.removeAttribute("title");
        b.removeAttribute("aria-label");
      } else if (s.status === "client_preview") {
        var note = (M.clientDetector && M.clientDetector.idleNote) || "Client-side browser preview.";
        b.className = "tag tag-warn";
        b.textContent = "browser preview";
        b.setAttribute("title", note);
        b.setAttribute("aria-label", "Browser preview. " + note);
      } else {
        b.className = "tag tag-demo";
        b.textContent = "demo";
      }
    },

    markThumb: function (id) {
      Array.prototype.forEach.call(this.dock.querySelectorAll(".thumb[data-id]"), function (b) {
        var on = b.getAttribute("data-id") === id;
        b.classList.toggle("on", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });
    },

    /* --------------------------------------------------------------- stage */
    wireStage: function () {
      var self = this;
      var stage = this.stage;

      function hasFiles(dt) {
        if (!dt) return false;
        if (dt.types) {
          for (var i = 0; i < dt.types.length; i++) if (dt.types[i] === "Files") return true;
        }
        return !!(dt.files && dt.files.length);
      }
      stage.addEventListener("dragenter", function (e) {
        if (!hasFiles(e.dataTransfer)) return;
        stage.classList.add("drag-over");
        if (self.dropEl) self.dropEl.removeAttribute("aria-hidden");
      });
      stage.addEventListener("dragover", function (e) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
        if (hasFiles(e.dataTransfer)) stage.classList.add("drag-over");
      });
      stage.addEventListener("dragleave", function (e) {
        if (stage.contains(e.relatedTarget)) return;
        stage.classList.remove("drag-over");
        if (self.dropEl) self.dropEl.setAttribute("aria-hidden", "true");
      });
      stage.addEventListener("drop", function (e) {
        e.preventDefault();
        stage.classList.remove("drag-over");
        if (self.dropEl) self.dropEl.setAttribute("aria-hidden", "true");
        var dt = e.dataTransfer;
        if (!dt) return;
        if (dt.files && dt.files.length) { self.uploadFiles(dt.files); return; }
        var id = dt.getData("text/plain");
        if (id) self.select(id);
      });
      this.vboxes.addEventListener("mouseover", function (e) {
        var el = e.target && e.target.closest ? e.target.closest(".vbox") : null;
        if (el) self.hot(el.getAttribute("data-cls"));
      });
      this.vboxes.addEventListener("mouseout", function (e) {
        var el = e.target && e.target.closest ? e.target.closest(".vbox") : null;
        if (el) self.hot(null);
      });
      stage.addEventListener("keydown", function (e) {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          var ids = self.allSamples().map(function (s) { return s.id; });
          var i = ids.indexOf(self.sel);
          var n = e.key === "ArrowRight" ? i + 1 : i - 1;
          self.select(ids[(n + ids.length) % ids.length]);
        }
      });
    },

    flash: function (msg) {
      if (!this.hud) return;
      var prev = this.hud.getAttribute("data-flash");
      this.hud.textContent = msg;
      this.hud.setAttribute("data-flash", "1");
      var self = this;
      window.clearTimeout(this._flashT);
      this._flashT = window.setTimeout(function () {
        self.hud.removeAttribute("data-flash");
        if (prev === null) self.hud.textContent = self._hudText || "";
      }, 4200);
    },

    /* ------------------------------------------------------------- filters */
    wireFilters: function () {
      var self = this;
      Array.prototype.forEach.call(this.root.querySelectorAll("[data-filter]"), function (b) {
        b.addEventListener("click", function () { self.setFilter(b.getAttribute("data-filter")); });
      });
      var refresh = this.root.querySelector("[data-role=refresh]");
      if (refresh) refresh.addEventListener("click", function () { self.reanalyse(); });
      Array.prototype.forEach.call(this.root.querySelectorAll("[data-toggle]"), function (b) {
        b.addEventListener("click", function () {
          var k = b.getAttribute("data-toggle");
          var on = !b.classList.contains("on");
          b.classList.toggle("on", on);
          b.setAttribute("aria-pressed", on ? "true" : "false");
          if (k === "boxes") self.boxes = on;
          if (k === "conf") self.conf = on;
          self.applyFilter();
        });
      });
      /* hover a card -> light up its boxes, hover a box -> light up its card */
      Array.prototype.forEach.call(this.root.querySelectorAll(".ccard"), function (c) {
        var b = c.getAttribute("data-cls");
        /* the card is a button: clicking it filters the boxes to that bucket */
        c.addEventListener("click", function () { self.setFilter(self.filter === b ? "all" : b); });
        c.addEventListener("mouseenter", function () { self.hot(b); });
        c.addEventListener("focus", function () { self.hot(b); });
        c.addEventListener("mouseleave", function () { self.hot(null); });
        c.addEventListener("blur", function () { self.hot(null); });
      });
    },

    setFilter: function (id) {
      this.filter = id;
      Array.prototype.forEach.call(this.root.querySelectorAll("[data-filter]"), function (o) {
        o.classList.toggle("on", o.getAttribute("data-filter") === id);
      });
      this.applyFilter();
      this.syncFilterPill();
    },

    hot: function (bucket) {
      if (!this.sensor) return;
      if (bucket) this.sensor.setAttribute("data-hot", bucket);
      else this.sensor.removeAttribute("data-hot");
      Array.prototype.forEach.call(this.vboxes.querySelectorAll(".vbox"), function (el) {
        el.classList.toggle("hot", el.getAttribute("data-cls") === bucket);
      });
      Array.prototype.forEach.call(this.root.querySelectorAll(".ccard"), function (el) {
        el.classList.toggle("hot", el.getAttribute("data-cls") === bucket);
      });
    },

    applyFilter: function () {
      var f = this.filter;
      Array.prototype.forEach.call(this.vboxes.querySelectorAll(".vbox"), function (el) {
        var match = f === "all" || el.getAttribute("data-cls") === f;
        el.classList.toggle("off", !match);
      });
      this.sensor.classList.toggle("no-boxes", !this.boxes);
      this.sensor.classList.toggle("no-conf", !this.conf);
      this.layoutTags();
    },

    /* Dense frames stack labels on top of each other. Keep the biggest boxes'
       labels, hide the rest - a hovered box always shows its own again, and
       the box itself (colour + outline) is never hidden, so nothing is lost. */
    layoutTags: function () {
      if (!this.vboxes) return;
      var boxes = Array.prototype.slice.call(this.vboxes.querySelectorAll(".vbox"));
      if (boxes.length < 2) return;
      var seen = [];
      boxes.forEach(function (b) {
        var t = b.querySelector(".vbox-tag");
        if (!t) return;
        t.classList.remove("tag-hidden");
      });
      boxes
        .filter(function (b) { return b.offsetWidth > 0; })
        .map(function (b) { return { el: b, area: b.offsetWidth * b.offsetHeight }; })
        .sort(function (a, b) { return b.area - a.area; })
        .forEach(function (o) {
          var b = o.el;
          var t = b.querySelector(".vbox-tag");
          if (!t) return;
          var r = {
            x: b.offsetLeft + t.offsetLeft, y: b.offsetTop + t.offsetTop,
            w: t.offsetWidth, h: t.offsetHeight
          };
          var clash = seen.some(function (k) {
            return Math.abs(k.x - r.x) * 2 < (k.w + r.w) && Math.abs(k.y - r.y) * 2 < (k.h + r.h);
          });
          if (clash) t.classList.add("tag-hidden");
          else seen.push(r);
        });
    },

    /* -------------------------------------------------------------- select */
    select: function (id, first) {
      var pool = this.allSamples();
      var s = null;
      for (var i = 0; i < pool.length; i++) if (pool[i].id === id) s = pool[i];
      if (!s) return;
      /* leaving a re-analysed frame throws the browser result away, so the
         stored CAMERA_ML numbers come back untouched */
      if (this.revId && this.revId !== s.id) { this.revId = null; this.rev = null; }

      this.sel = s.id;
      this.syncFilterPill();

      this.markThumb(s.id);

      this.stageEmpty.hidden = true;
      this.wrap.hidden = false;

      /* the overlay box is sized from the frame's own ratio, so 0..1 boxes
         can never drift: width is capped by the same ratio, not letterboxed */
      this.wrap.style.aspectRatio = s.width + " / " + s.height;
      this.wrap.style.maxWidth = "calc(58vh * " + s.width + " / " + s.height + ")";

      this.img.src = s.src || ("assets/img/sensor/" + s.filename);
      this.paint(s, first);
    },

    /* draws whatever analysis is current: the stored one, or a browser
       re-run when the refresh button was pressed on this frame */
    paint: function (s, first) {
      var S = this.S;
      var a = (this.revId === s.id && this.rev) ? this.rev : null;
      var dets = a ? a.dets : s.detections;
      var counts = a ? a.counts : s.counts;
      var ms = a ? a.ms : s.inference_ms;
      var status = a ? a.status : s.status;
      this.setBadge({ status: status });

      /* the overlay is the described image; the <img> itself stays decorative */
      var parts = BUCKETS.map(function (b) {
        var n = counts[b.id] || 0;
        var word = b.id === "emergency" ? (n === 1 ? "emergency vehicle" : "emergency vehicles")
          : b.id === "truck" ? (n === 1 ? "truck" : "trucks")
          : b.id === "car" ? (n === 1 ? "car" : "cars")
          : (n === 1 ? "motorcycle" : "motorcycles");
        return n + " " + word;
      });
      this.wrap.setAttribute("aria-label", s.title + ", " + s.width + " by " + s.height +
        " pixels. Detected: " + parts.join(", ") + ".");
      this.vboxes.innerHTML = dets.map(function (d) {
        var b = d.bbox;
        /* keep the label inside the frame: flip it in at the top and right edges */
        var topTag = b[1] < 0.085;
        var rightTag = b[0] + b[2] > 0.86;
        return "<div class=\"vbox\" data-cls=\"" + d.bucket + "\"" +
          (topTag ? " data-top=\"1\"" : "") + (rightTag ? " data-right=\"1\"" : "") +
          " style=\"left:" + pct(b[0]) + "%;top:" + pct(b[1]) + "%;width:" + pct(b[2]) + "%;height:" + pct(b[3]) + "%\">" +
          "<span class=\"vbox-tag\"><b>" + d.kind + "</b><i>" + Math.round(d.conf * 100) + "%</i></span>" +
        "</div>";
      }).join("");

      var modelName = a
        ? (a.model || "browser preview")
        : (s.model_name || (S.model && S.model.arch) || "model");
      this._hudText = s.title + "  -  " + s.width + "x" + s.height + "  -  " +
        M.F.num(ms, ms >= 100 ? 0 : 1) + " ms  -  " +
        (status === "live" ? modelName + "  -  live" : modelName);
      this.hud.textContent = this._hudText;

      var totalEl = this.root.querySelector("[data-role=total]");
      M.countUp(totalEl, counts.total, 0);
      var self = this;
      BUCKETS.forEach(function (b) {
        var el = self.root.querySelector("[data-count=" + b.id + "]");
        M.countUp(el, counts[b.id] || 0, 0);
      });

      this.applyFilter();
      if (!first) this.hot(null);
      this.sweep(s);
    },

    /* ------------------------------------------------------------ refresh */
    reanalyse: function () {
      var self = this;
      if (this._busy || !this.img) return;
      var pool = this.allSamples();
      var s = null;
      for (var i = 0; i < pool.length; i++) if (pool[i].id === this.sel) s = pool[i];
      if (!s) return;

      this._busy = true;
      /* throw away whatever this frame was showing: the boxes on screen after
         this click come from the run that starts now, never from a cache */
      if (this.revId === s.id) { this.revId = null; this.rev = null; }
      var btn = this.root.querySelector("[data-role=refresh]");
      if (btn) btn.classList.add("busy");
      var now = function () {
        return (window.performance && window.performance.now) ? window.performance.now() : Date.now();
      };
      var t0 = now();

      M.clientDetector.detect(this.img, s.file || null, function (err, dets, status, meta) {
        var ms = (meta && meta.ms) || Math.round((now() - t0) * 10) / 10;
        var run = (meta && meta.run) || 0;
        self._busy = false;
        if (btn) btn.classList.remove("busy");
        if (err) {
          self.flash(err.code === "TAINT"
            ? "Your browser blocks pixel access on file:// - open the site over http to re-analyse, or upload the photo."
            : "Re-analysis failed.");
          return;
        }
        var counts = M.clientDetector.counts(dets);
        status = status || "client_preview";

        if (s.custom) {
          /* an upload is ours to overwrite: the new boxes are the frame now */
          s.detections = dets;
          s.counts = counts;
          s.inference_ms = ms;
          s.status = status;
          s.model_name = status === "live" ? ((meta && meta.model) || "CAMERA_ML") : "browser preview";
          self.revId = null; self.rev = null;
          self.renderDock();
          self.wireDock();
          self.markThumb(s.id);
        } else {
          /* a pre-scanned frame keeps its stored CAMERA_ML numbers; the
             browser result is a view over them that leaves with the frame */
          self.revId = s.id;
          self.rev = {
            dets: dets, counts: counts, ms: ms, status: status,
            model: (meta && meta.model) || null
          };
        }
        self.paint(s, false);
        var msTxt = M.F.num(ms, ms >= 100 ? 0 : 1);
        var tag = meta && meta.model
          ? meta.model + " run " + run
          : "run " + run + (meta && meta.decoded ? ", fresh decode" : "");
        self.flash((s.custom
          ? "Re-analysed " + s.title + " - " + counts.total + " box" + (counts.total === 1 ? "" : "es") + " in " + msTxt + " ms (" + tag + ")."
          : "Browser re-analysis of " + s.title + " in " + msTxt + " ms (" + tag + ") - pick another frame and its stored CAMERA_ML numbers return."));
      });
    },

    /* -------------------------------------------------------------- motion */
    sweep: function (s) {
      var self = this;
      var boxes = Array.prototype.slice.call(this.vboxes.querySelectorAll(".vbox"));
      if (REDUCE || !window.gsap) {
        boxes.forEach(function (b) { b.style.opacity = "1"; });
        return;
      }
      var g = window.gsap;
      g.killTweensOf(boxes);
      g.killTweensOf(this.scanEl);
      boxes.forEach(function (b) {
        b.style.transform = "scale(.94)";
        b.style.opacity = "0";
      });
      g.set(this.scanEl, { top: "-8%", opacity: 1 });
      g.to(this.scanEl, { top: "106%", duration: 0.6, ease: "power2.inOut", onComplete: function () {
        g.set(self.scanEl, { opacity: 0 });
      } });
      g.to(boxes, {
        opacity: 1, scale: 1, duration: 0.34, ease: "power2.out", stagger: 0.07, delay: 0.42,
        onComplete: function () {
          boxes.forEach(function (b) { b.style.transform = ""; });
        }
      });
    },

    refresh: function () { /* scenario picker does not touch the camera page */ },

    unmount: function () {
      if (window.gsap) {
        window.gsap.killTweensOf(this.vboxes ? this.vboxes.querySelectorAll(".vbox") : []);
        window.gsap.killTweensOf(this.scanEl || []);
      }
      window.clearTimeout(this._flashT);
      window.clearTimeout(this._resizeT);
      if (this._onResize) window.removeEventListener("resize", this._onResize);
      this._onResize = null;
      this.root = this.stage = this.wrap = this.vboxes = this.hud = null;
    }
  };
})(window.M3);
