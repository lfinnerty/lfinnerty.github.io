/* Static data browser: the Targets, Coverage and Archives views of the KPIC-XCORR data browser, from the JSON that
   bin/export_data_browser.py writes. Plotly.js draws the figures; everything runs in the visitor's browser. */
(function () {
  "use strict";
  const root = document.getElementById("db-root");
  const BASE = root.dataset.base;

  // ---------- colours (the app's standard and dark themes) ----------
  const THEMES = {
    light: { SURFACE: "#fcfcfb", INK: "#0b0b0b", INK2: "#52514e", MUTED: "#898781", GRID: "#e1e0d9", AXIS: "#c3c2b7",
      SERIES: ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#4a3aa7"],
      SEQ: [[0, "#cde2fb"], [0.25, "#86b6ef"], [0.5, "#3987e5"], [0.75, "#1c5cab"], [1, "#0d366b"]],
      SHADE: "#d9d8d1", BAND: "#f1f0ec", HOVER: "white" },
    dark: { SURFACE: "#1a1a19", INK: "#ffffff", INK2: "#c3c2b7", MUTED: "#898781", GRID: "#2c2c2a", AXIS: "#4a4a46",
      SERIES: ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#008300", "#9085e9"],
      SEQ: [[0, "#0d366b"], [0.25, "#1c5cab"], [0.5, "#3987e5"], [0.75, "#86b6ef"], [1, "#cde2fb"]],
      SHADE: "#3a3a37", BAND: "#222221", HOVER: "#1a1a19" },
  };
  const FAMILIES = ["KPIC / NIRSPEC", "IGRINS", "CRIRES / CRIRES+", "CARMENES", "HARPS / HARPS-N / NIRPS", "ESPRESSO", "SPIRou / ESPaDOnS"];
  const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
  let T = THEMES.light;
  function useTheme() {
    T = document.documentElement.getAttribute("data-theme") === "dark" ? THEMES.dark : THEMES.light;
  }
  function familyColor(f) {
    const i = FAMILIES.indexOf(f);
    return i >= 0 ? T.SERIES[i] : T.MUTED;
  }
  function typeColor(t) {
    return t === "transit" ? T.SERIES[0] : T.SERIES[1];
  }

  // ---------- state ----------
  let P, R, A; // planets {columns, rows, transit}, refs {planet: rows}, archives [..]
  const S = { tab: "Targets", planets: new Set(), insts: new Set(), types: new Set(["transit", "emission"]), other: false,
    wave: [0.3, 5.5], waveMode: "overlaps", phase: [-0.25, 0.75], pending: null, archiveQuery: "" };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const fmt = (v) => (v === null || v === undefined ? "" : typeof v === "number" ? +v.toPrecision(5) : v);

  function filtered(usePlanets) {
    const [wlo, whi] = S.wave, [plo, phi] = S.phase;
    return A.filter((a) =>
      (!usePlanets || !S.planets.size || S.planets.has(a.planet)) &&
      S.insts.has(a.instrument) && S.types.has(a.type) && (S.other || !a.superseded) &&
      (S.waveMode === "covers" ? a.wave_lo <= wlo && a.wave_hi >= whi : a.wave_hi >= wlo && a.wave_lo <= whi) &&
      a.phase_end >= plo && a.phase_start <= phi);
  }

  function baseLayout(extra) {
    return Object.assign({
      paper_bgcolor: T.SURFACE, plot_bgcolor: T.SURFACE, font: { family: FONT, color: T.INK2, size: 12 },
      hoverlabel: { bgcolor: T.HOVER, bordercolor: T.AXIS, font: { family: FONT, color: T.INK } },
      margin: { l: 60, r: 20, t: 40, b: 50 },
    }, extra);
  }
  function axis(extra) {
    return Object.assign({ showgrid: true, gridcolor: T.GRID, linecolor: T.AXIS, tickcolor: T.AXIS, zeroline: false, showline: true }, extra);
  }
  const CONFIG = { responsive: true, displaylogo: false, modeBarButtonsToRemove: ["toImage"] };

  // ---------- header: filters ----------
  function buildHeader() {
    const planets = [...new Set(A.map((a) => a.planet))].sort((a, b) => a.localeCompare(b));
    $("db-planet-list").innerHTML = planets.map((p) => `<option value="${esc(p)}">`).join("");
    const insts = [...new Set(A.map((a) => a.instrument))].sort();
    insts.forEach((i) => S.insts.add(i));
    $("db-insts").innerHTML = insts.map((i) =>
      `<label><input type="checkbox" value="${esc(i)}" checked> ${esc(i)}</label>`).join("");
    $("db-insts").addEventListener("change", (e) => {
      e.target.checked ? S.insts.add(e.target.value) : S.insts.delete(e.target.value);
      render();
    });
    $("db-insts-all").onclick = () => { insts.forEach((i) => S.insts.add(i)); syncInsts(); render(); };
    $("db-insts-none").onclick = () => { S.insts.clear(); syncInsts(); render(); };
    document.querySelectorAll("#db-types input").forEach((el) => el.addEventListener("change", () => {
      S.types = new Set([...document.querySelectorAll("#db-types input[data-type]:checked")].map((x) => x.value));
      S.other = $("db-other").checked;
      render();
    }));
    $("db-planet-add").addEventListener("change", (e) => {
      const v = e.target.value.trim();
      if (planets.includes(v)) { S.planets.add(v); e.target.value = ""; render(); }
    });
    $("db-planet-clear").onclick = () => { S.planets.clear(); render(); };
    $("db-planet-chips").addEventListener("click", (e) => {
      if (e.target.dataset.planet) { S.planets.delete(e.target.dataset.planet); render(); }
    });
    ["db-wlo", "db-whi", "db-plo", "db-phi"].forEach((id) => $(id).addEventListener("change", () => {
      S.wave = [+$("db-wlo").value || 0.3, +$("db-whi").value || 5.5].sort((a, b) => a - b);
      S.phase = [+$("db-plo").value, +$("db-phi").value].sort((a, b) => a - b);
      render();
    }));
    $("db-wmode").addEventListener("change", (e) => { S.waveMode = e.target.value; render(); });
    document.querySelectorAll("#db-tabs button").forEach((b) => (b.onclick = () => { S.tab = b.dataset.tab; render(); }));
  }
  function syncInsts() {
    document.querySelectorAll("#db-insts input").forEach((el) => (el.checked = S.insts.has(el.value)));
  }

  function renderHeader() {
    const a = filtered(true);
    const hours = a.reduce((s, x) => s + (x.hours || 0), 0);
    const hidden = S.other ? "" : ` (${A.filter((x) => x.superseded).length} superseded reductions hidden)`;
    $("db-summary").textContent = `${a.length} archives, ${new Set(a.map((x) => x.planet)).size} planet(s), ` +
      `${new Set(a.map((x) => x.instrument)).size} instrument(s), ${hours.toFixed(0)} h of data${hidden}`;
    $("db-planet-chips").innerHTML = S.planets.size
      ? [...S.planets].sort().map((p) => `<span class="db-chip">${esc(p)} <button data-planet="${esc(p)}" title="remove">×</button></span>`).join("")
      : '<span class="db-hint">all planets</span>';
    document.querySelectorAll("#db-tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === S.tab));
    document.querySelectorAll(".db-panel").forEach((p) => (p.hidden = p.id !== "db-" + S.tab.toLowerCase()));
  }

  // ---------- Targets ----------
  function buildTargets() {
    const opts = P.columns.map((c) => `<option value="${c.id}">${esc(c.plain)}</option>`).join("");
    const pick = (id, v, none) => { $(id).innerHTML = (none ? '<option value="">none</option>' : "") + opts; $(id).value = v; };
    pick("t-x", "pl_orbper"); pick("t-y", "teq"); pick("t-c", "st_teff", true); pick("t-s", "n_archives", true);
    ["t-x", "t-y", "t-c", "t-s", "t-logx", "t-logy"].forEach((id) => $(id).addEventListener("change", render));
    $("t-filter").addEventListener("input", () => { renderTargetTable(); });
    $("t-apply").onclick = () => {
      if (S.pending && S.pending.planets.length) { S.planets = new Set(S.pending.planets); S.pending = null; render(); }
    };
    $("t-csv").onclick = () => download("planets.csv", lastTable.cols.map((c) => c.plain), lastTable.rows.map((r) => lastTable.cols.map((c) => r[c.id])));
  }
  const colOf = (id) => P.columns.find((c) => c.id === id) || { id, html: id, plain: id };
  let lastTable = { cols: [], rows: [], sort: null };

  function renderTargets() {
    const x = $("t-x").value, y = $("t-y").value, c = $("t-c").value, s = $("t-s").value;
    const inArch = new Set(filtered(false).map((a) => a.planet));
    const allp = P.rows.filter((r) => inArch.has(r.planet));
    const p = S.planets.size ? allp.filter((r) => S.planets.has(r.planet)) : allp;
    const ctx = S.planets.size ? allp.filter((r) => !S.planets.has(r.planet)) : [];
    const ok = (r) => r[x] !== null && r[y] !== null && r[x] !== undefined && r[y] !== undefined;
    const q = p.filter(ok), cx = ctx.filter(ok);
    const marker = { size: 10, line: { width: 2, color: T.SURFACE }, opacity: 0.9, color: T.SERIES[0] };
    if (s) {
      const v = q.map((r) => r[s] ?? NaN), fin = v.filter(Number.isFinite), mn = Math.min(...fin);
      const w = v.map((t) => Math.sqrt(Math.max((Number.isFinite(t) ? t : mn) - mn, 0))), mx = Math.max(...w) || 1;
      marker.size = w.map((t) => 7 + (18 * t) / mx);
    }
    if (c) Object.assign(marker, { color: q.map((r) => r[c]), colorscale: T.SEQ, showscale: true,
      colorbar: { title: { text: colOf(c).html, side: "right" }, thickness: 12 } });
    const extra = [c, s].filter(Boolean);
    const hover = "<b>%{customdata[0]}</b><br>" + colOf(x).html + ": %{x}<br>" + colOf(y).html + ": %{y}" +
      extra.map((k, i) => `<br>${colOf(k).html}: %{customdata[${i + 1}]}`).join("") + "<extra></extra>";
    const label = S.planets.size && q.length <= 15;
    const traces = [];
    if (cx.length) traces.push({ type: "scatter", mode: "markers", x: cx.map((r) => r[x]), y: cx.map((r) => r[y]),
      marker: { size: 7, color: T.GRID, line: { width: 1, color: T.AXIS } }, customdata: cx.map((r) => [r.planet]),
      hovertemplate: "%{customdata[0]} (not in the planet filter)<extra></extra>", name: "other" });
    traces.push({ type: "scatter", mode: label ? "markers+text" : "markers", x: q.map((r) => r[x]), y: q.map((r) => r[y]),
      marker, customdata: q.map((r) => [r.planet, ...extra.map((k) => fmt(r[k]))]), text: label ? q.map((r) => r.planet) : undefined,
      textposition: "top center", textfont: { color: T.INK2, size: 11 }, hovertemplate: hover, name: "planets",
      selected: { marker: { opacity: 1 } }, unselected: { marker: { opacity: 0.3 } } });
    const title = S.planets.size ? `${q.length} planets in the planet filter (grey: the other ${cx.length})` : `${q.length} planets`;
    const layout = baseLayout({ height: 560, showlegend: false, dragmode: "lasso", title: { text: title, font: { size: 13 } },
      xaxis: axis({ title: { text: colOf(x).html }, type: $("t-logx").checked ? "log" : "linear" }),
      yaxis: axis({ title: { text: colOf(y).html }, type: $("t-logy").checked ? "log" : "linear" }) });
    const el = $("t-scatter");
    Plotly.react(el, traces, layout, CONFIG);
    if (!el._dbBound) {
      el._dbBound = true;
      el.on("plotly_selected", (ev) => {
        const names = ev && ev.points ? [...new Set(ev.points.map((pt) => pt.customdata && pt.customdata[0]).filter(Boolean))].sort() : [];
        setPending(names.length ? { planets: names, source: "selected in the plot" } : null);
      });
      el.on("plotly_deselect", () => setPending(null));
      el.on("plotly_click", (ev) => { const pt = ev.points[0]; if (pt.customdata) showRefs(pt.customdata[0]); });
    }
    lastTable.cols = [{ id: "planet", plain: "Planet" }, { id: "hostname", plain: "Host" },
      ...[x, y, c, s, "n_archives"].filter((k, i, arr) => k && arr.indexOf(k) === i).map(colOf), { id: "instruments", plain: "Instruments" }];
    lastTable.all = p;
    renderTargetTable();
    setPending(S.pending);
  }

  function renderTargetTable() {
    const f = $("t-filter").value.trim().toLowerCase();
    let rows = f ? lastTable.all.filter((r) => lastTable.cols.some((c) => String(r[c.id] ?? "").toLowerCase().includes(f))) : lastTable.all;
    rows = sortRows(rows, lastTable.sort);
    lastTable.rows = rows;
    $("t-table").innerHTML = tableHTML(lastTable.cols, rows.slice(0, 300), lastTable.sort, "t");
    $("t-count").textContent = `${rows.length} planet(s)` + (rows.length > 300 ? " (first 300 shown)" : "");
    bindSort("t-table", lastTable, renderTargetTable);
    $("t-table").querySelectorAll("tbody tr").forEach((tr, i) => (tr.onclick = () => showRefs(rows[i].planet)));
    if (f) setPending(rows.length ? { planets: rows.map((r) => r.planet), source: `matching "${f}" in the table` } : null);
  }

  function setPending(p) {
    S.pending = p;
    $("t-apply").disabled = !(p && p.planets.length);
    $("t-status").textContent = (p && p.planets.length ? `Will apply ${p.planets.length} planet(s) ${p.source}.` : "Nothing picked yet.") +
      (S.planets.size ? ` Planet filter on: ${S.planets.size} planet(s).` : "");
  }

  function showRefs(planet) {
    const p = P.rows.find((r) => r.planet === planet);
    $("t-ref-title").textContent = p ? `${planet} (${p.hostname}; ${p.n_archives} archives: ${p.instruments})` : planet;
    const rows = R[planet] || [];
    $("t-refs").innerHTML = "<table class='db-table'><thead><tr><th>Quantity</th><th>Value</th><th>Error</th><th>Unit</th><th>Source</th><th>Reference</th></tr></thead><tbody>" +
      rows.map(([lab, val, err, unit, src, ref, url]) => `<tr><td>${lab}</td><td>${esc(val)}</td><td>${esc(err)}</td><td>${unit}</td><td>${esc(src)}</td>` +
        `<td>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(ref)}</a>` : esc(ref)}</td></tr>`).join("") + "</tbody></table>";
    $("t-ref-hint").hidden = true;
  }

  // ---------- Coverage ----------
  const MERGE_GAP = 1e-3;
  function buildCoverage() {
    ["c-color-family", "c-color-type", "c-orders", "c-log"].forEach((id) => $(id).addEventListener("change", render));
  }
  function layoutRows(a) {
    const order = [...new Set(a.map((x) => x.planet))].sort((p, q) => p.toLowerCase().localeCompare(q.toLowerCase()));
    const ys = new Map(), centers = [], edges = [];
    let y0 = 0;
    for (const pl of order) {
      const these = a.filter((x) => x.planet === pl), h = Math.max(1, these.length / 5);
      these.forEach((x, k) => ys.set(x, y0 + (h * (k + 1)) / (these.length + 1)));
      centers.push(y0 + h / 2); edges.push([y0, y0 + h]); y0 += h;
    }
    return { ys, order, centers, edges, total: y0 };
  }
  function segments(a, ys, intervals, colorBy) {
    const groups = colorBy === "family" ? [...FAMILIES, "Other"] : ["transit", "emission"];
    const out = [];
    for (const g of groups) {
      const these = a.filter((x) => (colorBy === "family" ? x.family : x.type) === g);
      if (!these.length) continue;
      const xs = [], yy = [], mx = [], my = [], tx = [], cd = [];
      for (const x of these) {
        const y = ys.get(x);
        const info = `<b>${esc(x.archive)}</b><br>${esc(x.instrument)}, ${esc(x.night)}<br>phase ${x.phase_start.toFixed(3)} to ${x.phase_end.toFixed(3)}` +
          `<br>${x.wave_lo.toFixed(3)}–${x.wave_hi.toFixed(3)} μm, ${x.frames} frames`;
        for (const [lo, hi] of intervals(x)) {
          xs.push(lo, hi, null); yy.push(y, y, null);
          for (const v of [lo, (lo + hi) / 2, hi]) { mx.push(v); my.push(y); tx.push(info); cd.push(x.archive); }
        }
      }
      const color = colorBy === "family" ? familyColor(g) : typeColor(g);
      out.push({ type: "scatter", mode: "lines", x: xs, y: yy, line: { color, width: 2.5 }, hoverinfo: "skip", name: g });
      out.push({ type: "scatter", mode: "markers", x: mx, y: my, marker: { size: 10, opacity: 0 }, text: tx, customdata: cd,
        hovertemplate: "%{text}<extra></extra>", showlegend: false, name: g });
    }
    return out;
  }
  function logTicks(lo, hi) {
    const tv = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 1.0, 1.2, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0].filter((v) => lo * 0.95 <= v && v <= hi * 1.05);
    return { tickvals: tv, ticktext: tv.map(String) };
  }
  function covLayout(L, xtitle, xtype, xrange, shapes) {
    const shapesAll = L.edges.flatMap(([b0, b1], k) => (k % 2 ? [{ type: "rect", xref: "paper", x0: 0, x1: 1, y0: b0, y1: b1, fillcolor: T.BAND, line: { width: 0 }, layer: "below" }] : []))
      .concat(L.edges.slice(0, -1).map(([, b1]) => ({ type: "line", xref: "paper", x0: 0, x1: 1, y0: b1, y1: b1, line: { color: T.AXIS, width: 1 }, layer: "below" })))
      .concat(shapes);
    return baseLayout({ height: Math.max(320, 20 * L.total + 110), showlegend: false, margin: { l: 115, r: 20, t: 60, b: 50 }, shapes: shapesAll,
      yaxis: axis({ tickvals: L.centers, ticktext: L.order, range: [L.total, 0], showgrid: false, tickfont: { size: 11 }, ticks: "", fixedrange: false }),
      xaxis: axis(Object.assign({ title: { text: xtitle }, type: xtype, side: "top", mirror: "allticks", ticks: "outside",
        range: xtype === "log" ? xrange.map(Math.log10) : xrange }, xtype === "log" ? logTicks(...xrange) : {})) });
  }
  function renderCoverage() {
    const a = filtered(true), colorBy = $("c-color-type").checked ? "type" : "family";
    const items = colorBy === "family" ? [...FAMILIES, "Other"].map((f) => [f, familyColor(f)]) : [["transit", typeColor("transit")], ["emission", typeColor("emission")]];
    $("c-legend").innerHTML = items.map(([n, c]) => `<span><i style="background:${c}"></i>${esc(n)}</span>`).join("");
    if (!a.length) {
      // purge also drops the plots' event handlers: mark them unbound so the next render attaches them again
      for (const id of ["c-phase", "c-wave"]) { Plotly.purge($(id)); $(id)._dbBound = false; }
      $("c-empty").hidden = false;
      return;
    }
    $("c-empty").hidden = true;
    const L = layoutRows(a);
    const prange = [Math.min(-0.3, Math.min(...a.map((x) => x.phase_start)) - 0.02), Math.max(0.8, Math.max(...a.map((x) => x.phase_end)) + 0.02)];
    const tshapes = [];
    L.order.forEach((p, k) => {
      const t = P.transit[p];
      if (!t) return;
      const w = t[0] / 24 / t[1] / 2, [b0, b1] = L.edges[k];
      for (const c of [0, 0.5]) tshapes.push({ type: "rect", x0: c - w, x1: c + w, y0: b0, y1: b1, fillcolor: T.SHADE, opacity: 0.8, line: { width: 0 }, layer: "below" });
    });
    const ph = segments(a, L.ys, (x) => [[x.phase_start, x.phase_end]], colorBy);
    Plotly.react($("c-phase"), ph, Object.assign(covLayout(L, "Orbital phase", "linear", prange, tshapes)), CONFIG);
    const perOrder = $("c-orders").checked, log = $("c-log").checked;
    const wmin = Math.min(...a.map((x) => x.wave_lo)), wmax = Math.max(...a.map((x) => x.wave_hi));
    const wrange = log ? [wmin / 1.04, wmax * 1.04] : [wmin - 0.03 * (wmax - wmin), wmax + 0.03 * (wmax - wmin)];
    const wshapes = S.wave[0] > 0.3 || S.wave[1] < 5.5
      ? S.wave.map((v) => ({ type: "line", xref: "x", x0: v, x1: v, yref: "paper", y0: 0, y1: 1, line: { color: T.MUTED, width: 1 } })) : [];
    const wv = segments(a, L.ys, (x) => (perOrder && x.orders.length ? x.orders : [[x.wave_lo, x.wave_hi]]), colorBy);
    Plotly.react($("c-wave"), wv, covLayout(L, "Wavelength [μm]" + (perOrder ? " (per order)" : ""), log ? "log" : "linear", wrange, wshapes), CONFIG);
    for (const id of ["c-phase", "c-wave"]) {
      const el = $(id);
      if (!el._dbBound) {
        el._dbBound = true;
        el.on("plotly_click", (ev) => {
          const pt = ev.points.find((q) => q.customdata);
          if (pt) { S.archiveQuery = pt.customdata; $("a-filter").value = pt.customdata; S.tab = "Archives"; render(); }
        });
      }
    }
  }

  // ---------- Archives ----------
  const ACOLS = ["planet", "archive", "night", "instrument", "band", "wave_lo", "wave_hi", "phase_start", "phase_end", "frames", "hours", "type", "n_orders"]
    .map((id) => ({ id, plain: id === "hours" ? "hours" : id }));
  const archState = { sort: null, page: 0, rows: [] };
  function buildArchives() {
    $("a-filter").addEventListener("input", () => { S.archiveQuery = $("a-filter").value; archState.page = 0; renderArchives(); });
    $("a-prev").onclick = () => { archState.page = Math.max(0, archState.page - 1); renderArchives(); };
    $("a-next").onclick = () => { archState.page++; renderArchives(); };
    $("a-csv").onclick = () => download("archives.csv", ACOLS.map((c) => c.id), archState.rows.map((r) => ACOLS.map((c) => r[c.id])));
  }
  function renderArchives() {
    const f = S.archiveQuery.trim().toLowerCase();
    let rows = filtered(true);
    if (f) rows = rows.filter((r) => ACOLS.some((c) => String(r[c.id] ?? "").toLowerCase().includes(f)));
    rows = sortRows(rows, archState.sort);
    archState.rows = rows;
    const per = 25, pages = Math.max(1, Math.ceil(rows.length / per));
    archState.page = Math.min(archState.page, pages - 1);
    $("a-table").innerHTML = tableHTML(ACOLS, rows.slice(archState.page * per, (archState.page + 1) * per), archState.sort, "a");
    bindSort("a-table", archState, renderArchives);
    $("a-page").textContent = `${rows.length} archive(s); page ${archState.page + 1} of ${pages}`;
  }

  // ---------- tables ----------
  function sortRows(rows, sort) {
    if (!sort) return rows;
    const { id, dir } = sort;
    return [...rows].sort((a, b) => {
      const x = a[id], y = b[id];
      if (x === y) return 0;
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * dir;
    });
  }
  function tableHTML(cols, rows, sort) {
    const arrow = (c) => (sort && sort.id === c.id ? (sort.dir > 0 ? " ▲" : " ▼") : "");
    return "<table class='db-table'><thead><tr>" + cols.map((c) => `<th data-col="${c.id}">${c.html || esc(c.plain)}${arrow(c)}</th>`).join("") +
      "</tr></thead><tbody>" + rows.map((r) => "<tr>" + cols.map((c) => `<td>${esc(fmt(r[c.id]))}</td>`).join("") + "</tr>").join("") + "</tbody></table>";
  }
  function bindSort(id, state, redraw) {
    $(id).querySelectorAll("th").forEach((th) => (th.onclick = () => {
      const c = th.dataset.col;
      state.sort = state.sort && state.sort.id === c ? { id: c, dir: -state.sort.dir } : { id: c, dir: 1 };
      redraw();
    }));
  }
  function download(name, header, rows) {
    const q = (v) => (v === null || v === undefined ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const blob = new Blob([[header, ...rows].map((r) => r.map(q).join(",")).join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- main ----------
  function render() {
    useTheme();
    renderHeader();
    if (S.tab === "Targets") renderTargets();
    else if (S.tab === "Coverage") renderCoverage();
    else renderArchives();
  }

  Promise.all(["planets", "refs", "archives"].map((n) => fetch(BASE + n + ".json").then((r) => {
    if (!r.ok) throw new Error(n + ".json: HTTP " + r.status);
    return r.json();
  }))).then(([p, r, a]) => {
    P = p; R = r; A = a;
    buildHeader(); buildTargets(); buildCoverage(); buildArchives();
    $("db-loading").hidden = true;
    root.hidden = false;
    render();
    // follow the site's light/dark toggle
    new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  }).catch((e) => { $("db-loading").textContent = "Could not load the data: " + e.message; });
})();
