// app.js — Token Launch Radar dashboard.
// Reads window.RADAR_DATA (written by main.ts beside the page), renders the
// board, the live-token comparables, the model page and one detail view per
// protocol. Hash routing: #p=<slug> detail, #q=<text>, #cat=<category>,
// #chain=<chain>, #watch=1, #tab=board|live|model, #sort=<key>.
(function () {
  "use strict";
  var D = window.RADAR_DATA;
  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function money(v) {
    if (v == null) return "—";
    if (v >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
    if (v >= 1e6) return "$" + (v / 1e6).toFixed(1) + "M";
    if (v >= 1e3) return "$" + (v / 1e3).toFixed(1) + "K";
    return "$" + Math.round(v);
  }
  function pct(x) {
    if (x == null) return "n/a";
    return (x > 0 ? "+" : "") + x.toFixed(1) + "%";
  }
  function cls(x) { return x == null ? "" : x >= 0 ? "up" : "dn"; }

  if (!D || !D.rows) {
    $("nodata").hidden = false;
    $("board").hidden = true;
    return;
  }

  var rows = D.rows;
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });

  // Header stats.
  $("asof").textContent = D.meta.as_of;
  $("counts").textContent = rows.length + " protocols on the board · " +
    D.meta.watchlist_count + " on the watchlist";
  var top = rows[0];
  $("stats").innerHTML =
    stat(money(top.implied_value_usd), "Top implied value") +
    stat(String(D.meta.watchlist_count), "Watchlist protocols") +
    stat(String(rows.length), "Board rows") +
    stat(D.multiples.overall.toFixed(3) + "×", "Overall mcap / TVL");
  function stat(b, s) {
    return '<div class="stat"><b>' + esc(b) + "</b><span>" + esc(s) + "</span></div>";
  }

  // Filter selects.
  var cats = [], chains = [];
  rows.forEach(function (r) {
    if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category);
    r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  cats.sort(); chains.sort();
  cats.forEach(function (c) { $("cat").appendChild(opt(c, c)); });
  chains.forEach(function (c) { $("chain").appendChild(opt(c, c)); });
  function opt(v, t) {
    var o = document.createElement("option");
    o.value = v; o.textContent = t;
    return o;
  }

  function hash() {
    var h = {};
    location.hash.slice(1).split("&").forEach(function (kv) {
      var i = kv.indexOf("=");
      if (i > 0) h[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1));
    });
    return h;
  }
  function setHash(h) {
    var s = Object.keys(h).filter(function (k) { return h[k] !== "" && h[k] != null; })
      .map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(h[k]); }).join("&");
    var next = s ? "#" + s : "#";
    if (location.hash !== next) history.replaceState(null, "", next);
  }

  function current() {
    var h = hash();
    return {
      q: h.q || "", cat: h.cat || "", chain: h.chain || "",
      watch: h.watch === "1", sort: h.sort || "value",
      tab: h.tab || "board", p: h.p || ""
    };
  }

  function filtered(st) {
    var q = st.q.toLowerCase();
    var out = rows.filter(function (r) {
      if (st.watch && !r.is_watchlist) return false;
      if (st.cat && r.category !== st.cat) return false;
      if (st.chain && r.chains.indexOf(st.chain) < 0) return false;
      if (q && (r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0)) return false;
      return true;
    });
    var sorts = {
      value: function (a, b) { return b.implied_value_usd - a.implied_value_usd; },
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
      growth: function (a, b) { return (b.change_7d == null ? -1e9 : b.change_7d) - (a.change_7d == null ? -1e9 : a.change_7d); },
      age: function (a, b) { return b.age_days - a.age_days; },
      name: function (a, b) { return a.name.localeCompare(b.name); }
    };
    out.sort(sorts[st.sort] || sorts.value);
    return out;
  }

  function rowHtml(r) {
    return "<tr data-slug=\"" + esc(r.slug) + "\"><td>" + r.rank + "</td>" +
      "<td><span class=\"nm\">" + esc(r.name) + "</span>" +
      (r.is_watchlist ? '<span class="badge">WATCHLIST</span>' : "") +
      "<br><span class=\"sl\">" + esc(r.slug) + "</span></td>" +
      "<td>" + esc(r.category || "—") + "</td>" +
      "<td>" + esc(r.chains.slice(0, 3).join(", ")) + (r.chains.length > 3 ? " +" + (r.chains.length - 3) : "") + "</td>" +
      "<td class=\"num\">" + money(r.tvl_usd) + "</td>" +
      "<td class=\"num " + cls(r.change_7d) + "\">" + pct(r.change_7d) + "</td>" +
      "<td class=\"num val\">" + money(r.implied_value_usd) + "</td>" +
      "<td class=\"num\">" + r.multiple.toFixed(3) + "×</td></tr>";
  }

  function renderBoard(st) {
    var list = filtered(st);
    $("rows").innerHTML = list.map(rowHtml).join("");
    $("rowcount").textContent = list.length + " of " + rows.length + " protocols shown";
  }

  function renderLive() {
    $("liverows").innerHTML = D.live.map(function (p) {
      return "<tr><td><span class=\"nm\">" + esc(p.name) + "</span><br><span class=\"sl\">" +
        esc(p.slug) + "</span></td><td>" + esc(p.category || "—") + "</td>" +
        "<td class=\"num\">" + money(p.tvl_usd) + "</td>" +
        "<td class=\"num\">" + money(p.mcap_usd) + "</td>" +
        "<td class=\"num\">" + p.multiple.toFixed(3) + "×</td></tr>";
    }).join("");
  }

  function renderModel() {
    var m = D.multiples;
    var cats2 = Object.keys(m.byCategory).sort(function (a, b) { return m.counts[b] - m.counts[a]; });
    $("multrows").innerHTML = cats2.map(function (c) {
      var med = m.medians && m.medians[c] != null ? m.medians[c].toFixed(3) + "×" : "—";
      return "<tr><td>" + esc(c) + "</td><td class=\"num\">" + m.counts[c] + "</td>" +
        "<td class=\"num\">" + med + "</td><td class=\"num\">" + m.byCategory[c].toFixed(3) + "×</td></tr>";
    }).join("") +
      "<tr><td><b>Overall</b></td><td class=\"num\">—</td><td class=\"num\">" +
      m.overall.toFixed(3) + "×</td><td class=\"num\">" + m.overall.toFixed(3) + "×</td></tr>";
  }

  function compute(p, growth, age, nChains) {
    var g = 1 + (Math.min(120, Math.max(-60, growth)) / 100) * 0.5;
    var mat = 0.6 + (Math.min(age, 1095) / 1095) * 0.4;
    var br = 1 + Math.min(Math.max(nChains - 1, 0), 4) * 0.02;
    return { value: Math.max(1, Math.round(p.tvl_usd * p.multiple * g * mat * br)), g: g, mat: mat, br: br };
  }

  function renderDetail(slug) {
    var r = bySlug[slug];
    var el = $("detail");
    if (!r) {
      el.hidden = true;
      return;
    }
    var c = compute(r, r.change_7d == null ? 0 : r.change_7d, r.age_days, r.chains.length);
    el.innerHTML =
      '<button class="back" type="button" id="back">← Back to board</button>' +
      "<h2>" + esc(r.name) + (r.is_watchlist ? '<span class="badge">WATCHLIST</span>' : "") + "</h2>" +
      '<p class="dsub">Rank #' + r.rank + " · " + esc(r.slug) + " · " + esc(r.category || "No category") +
      " · records no token · snapshot " + esc(D.meta.as_of) + "</p>" +
      '<div class="dgrid">' +
      "<div class=\"dcell\"><b>" + money(r.implied_value_usd) + "</b><span>Implied value</span></div>" +
      "<div class=\"dcell\"><b>" + money(r.tvl_usd) + "</b><span>TVL</span></div>" +
      "<div class=\"dcell\"><b class=\"" + cls(r.change_7d) + "\">" + pct(r.change_7d) + "</b><span>7-day change</span></div>" +
      "<div class=\"dcell\"><b>" + r.age_days + "d</b><span>Tracked, no token</span></div>" +
      "<div class=\"dcell\"><b>" + r.multiple.toFixed(3) + "×</b><span>Category multiple</span></div>" +
      "<div class=\"dcell\"><b>" + esc(r.chains.slice(0, 3).join(", ") + (r.chains.length > 3 ? " +" + (r.chains.length - 3) : "")) + "</b><span>Chains (" + r.chains.length + ")</span></div>" +
      "</div>" +
      '<p class="math">' + money(r.tvl_usd) + " × " + r.multiple.toFixed(3) + " × " +
      r.growth_mult.toFixed(3) + " × " + r.maturity_mult.toFixed(3) + " × " +
      r.breadth_mult.toFixed(3) + " = " + money(r.implied_value_usd) + "</p>" +
      "<h3>How to farm it</h3><ol class=\"steps\">" +
      r.farm_steps.map(function (s) { return "<li>" + esc(s) + "</li>"; }).join("") + "</ol>" +
      '<div class="sandbox"><h3>Try the model</h3>' +
      '<p class="note">Move the sliders — the implied value recomputes from the same formula. ' +
      "This is the entry's own model, not a prediction.</p>" +
      '<label>7-day growth: <span class="out" id="sgv"></span></label>' +
      '<input type="range" id="sg" min="-60" max="120" step="1" value="' + (r.change_7d == null ? 0 : Math.round(r.change_7d)) + '">' +
      '<label>Age with no token (days): <span class="out" id="sav"></span></label>' +
      '<input type="range" id="sa" min="0" max="1095" step="1" value="' + Math.min(r.age_days, 1095) + '">' +
      '<label>Chains: <span class="out" id="scv"></span></label>' +
      '<input type="range" id="sc" min="1" max="5" step="1" value="' + Math.min(r.chains.length, 5) + '">' +
      '<p>Recomputed implied value: <span class="out" id="sout"></span></p></div>';
    el.hidden = false;
    $("back").addEventListener("click", function () {
      var h = current(); delete h.p; setHash(h); render();
    });
    var sg = $("sg"), sa = $("sa"), sc = $("sc");
    function upd() {
      var g = parseFloat(sg.value), a = parseFloat(sa.value), n = parseFloat(sc.value);
      var out = compute(r, g, a, n);
      $("sgv").textContent = (g > 0 ? "+" : "") + g + "%";
      $("sav").textContent = a + " days";
      $("scv").textContent = n + (n >= 5 ? "+" : "");
      $("sout").textContent = money(out.value);
    }
    [sg, sa, sc].forEach(function (el2) { el2.addEventListener("input", upd); });
    upd();
  }

  function render() {
    var st = current();
    $("q").value = st.q; $("cat").value = st.cat; $("chain").value = st.chain;
    $("watch").checked = st.watch; $("sort").value = st.sort;
    ["board", "live", "model"].forEach(function (t) {
      $("tab-" + t).classList.toggle("on", st.tab === t);
    });
    var showDetail = !!st.p;
    $("controls").style.display = showDetail ? "none" : "";
    $("board").style.display = showDetail || st.tab !== "board" ? "none" : "";
    $("rowcount").style.display = showDetail || st.tab !== "board" ? "none" : "";
    $("live").hidden = showDetail || st.tab !== "live";
    $("model").hidden = showDetail || st.tab !== "model";
    if (showDetail) {
      renderDetail(st.p);
    } else {
      $("detail").hidden = true;
      if (st.tab === "board") renderBoard(st);
      if (st.tab === "live") renderLive();
      if (st.tab === "model") renderModel();
    }
  }

  function pushState() {
    setHash({
      q: $("q").value, cat: $("cat").value, chain: $("chain").value,
      watch: $("watch").checked ? "1" : "",
      sort: $("sort").value === "value" ? "" : $("sort").value,
      tab: current().tab === "board" ? "" : current().tab,
      p: current().p
    });
    render();
  }

  ["q", "cat", "chain", "watch", "sort"].forEach(function (id) {
    $(id).addEventListener("input", function () {
      var h = current(); delete h.p; setHash(h);
      pushState();
    });
  });
  ["board", "live", "model"].forEach(function (t) {
    $("tab-" + t).addEventListener("click", function () {
      var h = current(); delete h.p; h.tab = t === "board" ? "" : t; setHash(h); render();
    });
  });
  $("rows").addEventListener("click", function (e) {
    var tr = e.target.closest("tr[data-slug]");
    if (!tr) return;
    var h = current(); h.p = tr.getAttribute("data-slug"); setHash(h); render();
  });
  window.addEventListener("hashchange", render);
  render();
})();
