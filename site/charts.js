// Leaders at a glance, score against cost, ranked bars and score against size. Loaded after app.js,
// whose helpers (esc, pct, fmtN, paramsB, placeLabels, shortName, store, lbPick, FEW_PAGES) it uses.
// Plain SVG, no library.
"use strict";

// What kind of system a row is. Colour and marker shape both carry it, so it never rests on colour alone.
const DOC_VLM = /ocr|mineru|dots\.|paddle|chandra|nanonets|qianfan|lighton|granite-docling/i;
const TYPES = [
  ["doc", "Document VLM", "Trained for one job: page image in, Markdown, tables and LaTeX out"],
  ["gen", "General VLM", "General vision language model with the benchmark's page prompt"],
  ["pipe", "Pipeline or baseline", "No vision language model reads the page, or a layout pipeline around one"],
];
function modelType(r) {
  const c = r.card || {};
  if (c.kind === "mineru_vl" || c.kind === "glm_ocr") return "doc";
  if (c.kind !== "vllm") return "pipe";
  return DOC_VLM.test(`${r.system} ${c.name || ""}`) ? "doc" : "gen";
}
const typeLabel = (t) => TYPES.find(([k]) => k === t)?.[1] ?? t;
function marker(t, x, y, r = 5) {
  if (t === "doc") return `<path class="mk t-${t}" d="M${x} ${y - r * 1.3}L${x + r * 1.3} ${y}L${x} ${y + r * 1.3}L${x - r * 1.3} ${y}Z"/>`;
  if (t === "pipe") return `<rect class="mk t-${t}" x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}"/>`;
  return `<circle class="mk t-${t}" cx="${x}" cy="${y}" r="${r}"/>`;
}
const legendKey = (t) => `<svg class="key" viewBox="0 0 14 14" aria-hidden="true">${marker(t, 7, 7, 4.5)}</svg>`;
// A finite number, or null. JSON can hold strings, nulls or a huge exponent that parses to Infinity.
const finite = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
// Long names are cut in the chart and shown whole in the tooltip.
const clip = (s, n = 26) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const label = (name) => clip(shortName(name));
// A text that may be wider than its room is squeezed to fit. Verdana at 11.5px is at most about 8 units a character.
const fit = (s, room) => (s.length * 8 > room ? ` textLength="${room}" lengthAdjust="spacingAndGlyphs"` : "");

const X_AXES = [
  ["eur_per_1000_pages", "Cost", "€ per 1,000 pages", (x) => (x === 0 ? "€0 (CPU)" : x < 1 ? `€${x.toFixed(2)}` : `€${x.toFixed(1)}`)],
  ["seconds_per_page", "Time", "Seconds per page", (x) => `${x < 10 ? x.toFixed(1) : x.toFixed(0)} s`],
  ["output_tokens_per_page", "Tokens", "Output tokens per page", (x) => fmtN(Math.round(x))],
];
const BAR_METRICS = [
  ["overall", "Overall", true], ["e1_text", "Text", true], ["e2_table_teds", "Tables", true], ["e3_formula", "Formulas", true],
  ["numbers_recall", "Numbers", true], ["seconds_per_page", "Sec / page", false], ["eur_per_1000_pages", "€ / 1k pages", false],
];
// A system on the CPU costs nothing in GPU time, so €0 is a real value. A time or token count of 0 means not measured.
const zeroIsReal = (k) => k === "eur_per_1000_pages";
const costVal = (cost, k) => { const v = finite(cost?.[k]); return v === null || v < 0 || (v === 0 && !zeroIsReal(k)) ? null : v; };

// Remembered chart choices. A remembered axis or measure that no longer exists falls back to the default.
const chS = {
  x: store.get("ch_x", "eur_per_1000_pages"), bar: store.get("ch_bar", "overall"),
  pareto: store.get("ch_pareto", "1") === "1", all: store.get("ch_all", "0") === "1",
  hide: new Set(store.get("ch_hide", "").split(",").filter((k) => TYPES.some(([t]) => t === k))),
};
if (!X_AXES.some(([k]) => k === chS.x)) chS.x = X_AXES[0][0];
if (!BAR_METRICS.some(([k]) => k === chS.bar)) chS.bar = BAR_METRICS[0][0];
const chSet = (k, v) => {
  chS[k] = v;
  store.set("ch_" + k, k === "hide" ? [...v].join(",") : typeof v === "boolean" ? (v ? "1" : "0") : v);
};

// ---------- Leaders at a glance ----------
// One tile per question people ask first. Each names the leader, its value and the runner-up.
const NEAR = 0.05; // "near the top": within 5 points of the best Overall
function leaders(rows, track = "open", view = "all") {
  const nm = (it) => it.r.card?.name || it.r.system;
  const items = rows.filter((r) => r[track]).map((r) => ({ r, s: r[track], p: lbPick(r[track], view) }))
    .filter((it) => it.p && finite(it.p.scores.overall) !== null);
  if (items.length < 2) return "";
  const link = (it) => { let id; try { id = encodeURIComponent(it.r.system); } catch { return esc(label(nm(it))); } return `<a href="#/system/${id}">${esc(label(nm(it)))}</a>`; };
  const top = Math.max(...items.map((it) => it.p.scores.overall));
  const near = items.filter((it) => it.p.scores.overall >= top - NEAR - 1e-9); // 1e-9: .20 - .05 is not exactly .15
  // Best first; equal values in name order, so the leader does not depend on the order of the file.
  const rank = (list, get, low = false) => list.map((it) => ({ it, v: finite(get(it)) })).filter((x) => x.v !== null)
    .sort((a, b) => (low ? a.v - b.v : b.v - a.v) || nm(a.it).localeCompare(nm(b.it)) || (a.it.r.system < b.it.r.system ? -1 : a.it.r.system > b.it.r.system ? 1 : 0));
  const tile = (k, ranked, fmt, how, note = "") => {
    if (!ranked.length) return "";
    const [a, b] = ranked;
    const next = b ? (b.v === a.v ? `tied with ${esc(label(nm(b.it)))}` : `then ${esc(label(nm(b.it)))} at ${fmt(b.v)}`) : "no other system qualifies";
    return `<div class="lead-tile"><div class="k">${k}</div>
      <div class="who">${legendKey(modelType(a.it.r))}${link(a.it)}</div>
      <div class="val">${fmt(a.v)}</div>
      <div class="s">${next}${note ? ` · ${note}` : ""}</div>
      <div class="how">${how}</div></div>`;
  };
  const sc = (k) => (it) => it.p.scores[k];
  const best = rank(items, sc("overall"));
  // How many others the benchmark cannot yet separate from the leader: their 95% ranges overlap.
  const iv = best[0].it.p.ci95?.overall;
  const overlap = iv ? best.slice(1).filter((x) => { const o = x.it.p.ci95?.overall; return o && o[1] >= iv[0] && o[0] <= iv[1]; }).length : 0;
  const small = items.filter((it) => { const b = paramsB(it.r.card?.params); return b !== null && b <= 4; });
  // German pages: any system with a German score on enough pages, whether or not it has an Overall.
  const de = rows.filter((r) => r[track]?.by_lang?.de?.pages >= FEW_PAGES).map((r) => ({ r, s: r[track], p: null }));
  const p100 = (x) => pct(x);
  const euro = (x) => (x === 0 ? `€0 <small>on the CPU</small>` : `€${x < 1 ? x.toFixed(2) : x.toFixed(1)} <small>per 1k pages</small>`);
  const sec = (x) => `${x.toFixed(1)} s <small>per page</small>`;
  return `<h2>Leaders at a glance</h2>
    <p class="lead">${track === "open" ? "Open track" : "Closed track"}, all scored pages. Each tile names the leader and the runner-up. Click a name for the system page.</p>
    <div class="leaders">
    ${tile("Highest overall", best, p100, "Mean of text, tables and formulas", overlap ? `95% range overlaps ${overlap} other${overlap === 1 ? "" : "s"}` : "")}
    ${tile("Cheapest near the top", rank(near, (it) => costVal(it.s.cost, "eur_per_1000_pages"), true), euro, "Within 5 points of the best overall")}
    ${tile("Fastest near the top", rank(near, (it) => costVal(it.s.cost, "seconds_per_page"), true), sec, "Within 5 points of the best overall")}
    ${tile("Best small model", rank(small, sc("overall")), p100, "4 billion parameters or fewer")}
    ${tile("Best on tables", rank(items, sc("e2_table_teds")), p100, "TEDS, structure and cell content")}
    ${tile("Best on German pages", rank(de, (it) => it.s.by_lang.de.overall), p100, `Overall on German pages, ${FEW_PAGES} or more`)}
  </div>`;
}

// ---------- Shared bits ----------
const higher = (yes) => `<span class="dir">${yes ? "Higher is better" : "Lower is better"}</span>`;
function legend(types) {
  return `<div class="legend" role="group" aria-label="Show or hide a kind of system">${TYPES.filter(([k]) => types.has(k)).map(([k, l, tip]) =>
    `<button class="lg ${chS.hide.has(k) ? "off" : ""}" data-hide="${k}" title="${esc(tip)}. Click to ${chS.hide.has(k) ? "show" : "hide"}." aria-pressed="${!chS.hide.has(k)}">${legendKey(k)}${l}</button>`).join("")}</div>`;
}
// The tooltip text, also given to screen readers as the mark's label.
const tipAttr = (lines) => `data-tip="${esc(lines.join("\n"))}" aria-label="${esc(lines.join(", "))}"`;
function logTicks(lo, hi) {
  const out = [];
  if (!(hi - lo < 12)) return out; // never loop over an absurd range
  for (let e = Math.floor(lo) - 1; e <= Math.ceil(hi); e++) for (const m of [1, 2, 5]) {
    const v = m * 10 ** e;
    if (Math.log10(v) >= lo && Math.log10(v) <= hi) out.push(v);
  }
  if (!out.length) out.push(+(10 ** ((lo + hi) / 2)).toPrecision(2)); // a narrow range still gets one labelled tick
  return out;
}
const tickLabel = (v) => (v >= 1000 ? fmtN(v) : v >= 1 ? String(+v.toPrecision(3)) : String(+v.toPrecision(2)));
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
function yRange(ys) {
  const lo = Math.min(...ys), hi = Math.max(...ys); // scores are 0 to 1; anything outside still stays on the plot
  let ymin = Math.min(lo, Math.max(0, Math.floor(lo * 10 - 0.5) / 10)), ymax = Math.max(hi, Math.min(1, Math.ceil(hi * 10 + 0.3) / 10));
  if (ymax - ymin < 0.1) { ymin = Math.max(0, ymax - 0.2); if (ymax - ymin < 0.1) ymax = ymin + 0.2; }
  return [ymin, ymax];
}
// placeLabels only checks left and right, so mark everything above and below the plot as taken. If no spot is
// free it returns its first choice, which is then clamped inside the plot as a last resort.
const fence = (T, bottom) => [{ x1: -1e5, x2: 1e5, y1: -1e5, y2: T }, { x1: -1e5, x2: 1e5, y1: bottom, y2: 1e5 }];
const inside = (pick, T, bottom) => [pick[0], Math.min(bottom - 4, Math.max(T + 10, pick[1])), pick[2]];
// Spearman rank correlation, ties given their mean rank.
function spearman(xs, ys) {
  const ranks = (v) => { const o = v.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]), r = new Array(v.length);
    for (let i = 0; i < o.length;) { let j = i; while (j + 1 < o.length && o[j + 1][0] === o[i][0]) j++; for (let k = i; k <= j; k++) r[o[k][1]] = (i + j) / 2; i = j + 1; } return r; };
  const a = ranks(xs), b = ranks(ys), n = a.length, ma = (n - 1) / 2;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - ma); saa += (a[i] - ma) ** 2; sbb += (b[i] - ma) ** 2; }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : null;
}

// ---------- Score against cost, time or tokens ----------
// Log scale across, with €0 (a CPU system) in its own column on the left. The shaded corner is above the
// median score and below the median cost of the systems shown. The line joins the best trade-offs: for each of
// them, no other system is at least as cheap and at least as good while better on one of the two.
function valueChart(points, xKey) {
  const [, , xName, fmt] = X_AXES.find(([k]) => k === xKey) || X_AXES[0];
  const all = points.filter((p) => p.y !== null && p.x !== null);
  if (all.length < 2) return `<p class="small muted">Needs two systems with an Overall score and a measured ${esc(xName.toLowerCase())}.</p>`;
  const pos = all.filter((p) => p.x > 0), zero = all.some((p) => p.x === 0);
  const W = 760, H = 420, R = 24, T = 18, B = 48, L0 = 52, Z = zero ? 54 : 0, L = L0 + Z;
  const lo = pos.length ? Math.log10(Math.min(...pos.map((p) => p.x)) / 1.4) : -1;
  const hi = pos.length ? Math.log10(Math.max(...pos.map((p) => p.x)) * 1.4) : 1;
  const [ymin, ymax] = yRange(all.map((p) => p.y));
  const X = (x) => (x === 0 ? L0 + Z / 2 : L + ((Math.log10(x) - lo) / (hi - lo)) * (W - L - R));
  const Y = (y) => T + (1 - (y - ymin) / (ymax - ymin)) * (H - T - B);
  // Cut across at the lower median: always one of the values shown, so it sits on the axis even when it is €0.
  const xs = all.map((p) => p.x).sort((a, b) => a - b), mx = xs[Math.floor((xs.length - 1) / 2)], my = median(all.map((p) => p.y));
  const yt = []; for (let v = ymin; v <= ymax + 1e-9; v += 0.1) yt.push(+v.toFixed(1));
  const grid = yt.map((v) => `<line x1="${L0}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="gridline"/><text x="${L0 - 8}" y="${Y(v) + 4}" text-anchor="end">${Math.round(v * 100)}</text>`).join("")
    + (pos.length ? logTicks(lo, hi).map((v) => `<text x="${X(v)}" y="${H - B + 18}" text-anchor="middle">${tickLabel(v)}</text>`).join("") : "")
    + (Z ? `<text x="${X(0)}" y="${H - B + 18}" text-anchor="middle">0 (CPU)</text><line x1="${L - 6}" x2="${L - 6}" y1="${T}" y2="${H - B}" class="brk"/>` : "");
  const qx0 = Z ? L0 : L, qx1 = mx === 0 ? L - 6 : X(mx);
  const better = xKey === "output_tokens_per_page" ? "fewer tokens" : xKey === "seconds_per_page" ? "faster" : "cheaper";
  const quad = `<rect class="quad" x="${qx0}" y="${T}" width="${Math.max(0, qx1 - qx0)}" height="${Math.max(0, Y(my) - T)}"/>
    <text class="quadlabel" x="${qx0 + 8}" y="${Y(my) - 8}">Higher score, ${better}</text>
    <line class="med" x1="${qx1}" x2="${qx1}" y1="${T}" y2="${H - B}"/><line class="med" x1="${qx0}" x2="${W - R}" y1="${Y(my)}" y2="${Y(my)}"/>`;
  // Frontier: walk from cheapest to dearest (best score first on equal cost) and keep each point that beats every cheaper one.
  // Systems with exactly the same cost and score as a frontier point are on it too.
  let best = -Infinity;
  const front = [...all].sort((a, b) => a.x - b.x || b.y - a.y).filter((p) => (p.y > best ? ((best = p.y), true) : false));
  const onFront = (p) => front.some((f) => f.x === p.x && f.y === p.y);
  const path = front.map((p, i) => (i ? `H${X(p.x)} V${Y(p.y)}` : `M${X(p.x)} ${Y(p.y)}`)).join(" ");
  const named = new Set([...front, ...[...all].sort((a, b) => b.y - a.y).slice(0, 3)]);
  const order = [...all].sort((a, b) => b.y - a.y);
  const labelled = order.filter((p) => named.has(p));
  const boxes = all.map((p) => ({ x1: X(p.x) - 7, x2: X(p.x) + 7, y1: Y(p.y) - 7, y2: Y(p.y) + 7 }));
  boxes.push({ x1: qx0, x2: qx0 + 170, y1: Y(my) - 22, y2: Y(my) }, ...fence(T, H - B));
  const picks = placeLabels(labelled.map((p) => ({ cx: X(p.x), cy: Y(p.y), label: label(p.name) })), boxes, W, L0);
  const lab = new Map(labelled.map((p, i) => [p, inside(picks[i], T, H - B)]));
  const dots = order.reverse().map((p) => {
    const at = lab.get(p);
    return `<g class="pt ${onFront(p) ? "front" : ""}" data-sys="${esc(p.sys)}" tabindex="0" role="img" ${tipAttr([p.name, `${typeLabel(p.type)}${p.params ? " · " + p.params : ""}`, `Overall ${pct(p.y)}`, `${xName} ${fmt(p.x)}`])}>
      <circle class="hit" cx="${X(p.x)}" cy="${Y(p.y)}" r="11"/>${marker(p.type, X(p.x), Y(p.y))}
      ${at ? `<text x="${at[0]}" y="${at[1]}" text-anchor="${at[2]}" aria-hidden="true">${esc(label(p.name))}</text>` : ""}</g>`;
  }).join("");
  return `<div class="scroll plot"><svg class="chart" data-chart="value" viewBox="0 0 ${W} ${H}" role="group" aria-label="Overall score against ${esc(xName.toLowerCase())}, one mark per system">
    ${quad}${grid}<line x1="${L0}" x2="${W - R}" y1="${H - B}" y2="${H - B}" class="axis"/>
    ${chS.pareto && front.length > 1 ? `<path class="step" d="${path}"/>` : ""}
    <text x="${(L + W - R) / 2}" y="${H - 8}" text-anchor="middle" class="label">${esc(xName)} (${pos.length ? "log scale, " : ""}better to the left)</text>
    <text x="14" y="${(T + H - B) / 2}" text-anchor="middle" class="label" transform="rotate(-90 14 ${(T + H - B) / 2})">Overall</text>
    ${dots}</svg></div>`;
}

// ---------- Ranked bars for one measure ----------
const BAR_TOP = 15; // rows shown until "Show all" is ticked
function rankedBars(items, key, isScore) {
  const ranked = items.filter((p) => p.v !== null).sort((a, b) => (isScore ? b.v - a.v : a.v - b.v) || a.name.localeCompare(b.name));
  if (ranked.length < 2) return `<p class="small muted">Needs two systems with this value.</p>`;
  const rows = chS.all ? ranked : ranked.slice(0, BAR_TOP);
  const W = 760, N = 210, R = 70, rowH = 22, T = 4, H = T + rows.length * rowH + 4;
  const max = isScore ? 1 : Math.max(...rows.map((p) => p.v), 1e-9) * 1.05;
  const BW = (v) => Math.max(2, (v / max) * (W - N - R));
  const fmt = isScore ? pct : (X_AXES.find(([k]) => k === key) || X_AXES[0])[3];
  const grid = (isScore ? [0, 0.25, 0.5, 0.75, 1] : []).map((v) => `<line class="gridline" x1="${N + BW(v)}" x2="${N + BW(v)}" y1="${T}" y2="${H - 4}"/>`).join("");
  const bars = rows.map((p, i) => {
    const y = T + i * rowH;
    return `<g class="pt bar" data-sys="${esc(p.sys)}" tabindex="0" role="img" ${tipAttr([p.name, typeLabel(p.type), fmt(p.v)])}>
      <rect class="hit" x="0" y="${y}" width="${W}" height="${rowH}"/>
      <text x="${N - 24}" y="${y + 15}" text-anchor="end" class="name" aria-hidden="true"${fit(label(p.name), N - 30)}>${esc(label(p.name))}</text>
      ${marker(p.type, N - 12, y + rowH / 2, 4)}
      ${p.v > 0 ? `<rect class="mk t-${p.type}" x="${N}" y="${y + 4}" width="${BW(p.v)}" height="${rowH - 8}" rx="2"/>` : ""}
      <text x="${N + (p.v > 0 ? BW(p.v) : 0) + 6}" y="${y + 15}" class="val" aria-hidden="true">${fmt(p.v)}</text></g>`;
  }).join("");
  const more = ranked.length > BAR_TOP ? `<label class="chk"><input type="checkbox" data-all ${chS.all ? "checked" : ""}> Show all ${ranked.length}, not only the best ${BAR_TOP}</label>` : "";
  return `${more}<div class="scroll plot"><svg class="chart bars" data-chart="bars" viewBox="0 0 ${W} ${H}" role="group" aria-label="Systems ranked">${grid}${bars}</svg></div>`;
}

// ---------- Score against model size ----------
function sizeChart(pts) {
  if (pts.length < 2) return `<p class="small muted">Needs two systems with an Overall score and a known size.</p>`;
  const W = 760, H = 360, L = 52, R = 24, T = 16, B = 48;
  const lo = Math.log10(Math.min(...pts.map((p) => p.b)) / 1.5), hi = Math.log10(Math.max(...pts.map((p) => p.b)) * 1.5);
  const [ymin, ymax] = yRange(pts.map((p) => p.y));
  const X = (b) => L + ((Math.log10(b) - lo) / (hi - lo)) * (W - L - R);
  const Y = (y) => T + (1 - (y - ymin) / (ymax - ymin)) * (H - T - B);
  const yt = []; for (let v = ymin; v <= ymax + 1e-9; v += 0.1) yt.push(+v.toFixed(1));
  const grid = yt.map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="gridline"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${Math.round(v * 100)}</text>`).join("")
    + logTicks(lo, hi).map((v) => `<text x="${X(v)}" y="${H - B + 18}" text-anchor="middle">${v < 1 ? +(v * 1000).toPrecision(3) + "M" : v + "B"}</text>`).join("");
  // Label the best system of each size band, so the chart says which family wins at each size.
  const bands = new Map();
  for (const p of pts) { const k = Math.round(Math.log10(p.b) * 2); if (!bands.has(k) || bands.get(k).y < p.y) bands.set(k, p); }
  const named = [...bands.values()].sort((a, b) => b.y - a.y);
  const boxes = [...pts.map((p) => ({ x1: X(p.b) - 7, x2: X(p.b) + 7, y1: Y(p.y) - 7, y2: Y(p.y) + 7 })), ...fence(T, H - B)];
  const picks = placeLabels(named.map((p) => ({ cx: X(p.b), cy: Y(p.y), label: label(p.name) })), boxes, W, L);
  const lab = new Map(named.map((p, i) => [p, inside(picks[i], T, H - B)]));
  const dots = pts.map((p) => {
    const at = lab.get(p);
    return `<g class="pt" data-sys="${esc(p.sys)}" tabindex="0" role="img" ${tipAttr([p.name, `${typeLabel(p.type)} · ${p.params}`, `Overall ${pct(p.y)}`])}>
      <circle class="hit" cx="${X(p.b)}" cy="${Y(p.y)}" r="11"/>${marker(p.type, X(p.b), Y(p.y))}
      ${at ? `<text x="${at[0]}" y="${at[1]}" text-anchor="${at[2]}" aria-hidden="true">${esc(label(p.name))}</text>` : ""}</g>`;
  }).join("");
  return `<div class="scroll plot"><svg class="chart" data-chart="size" viewBox="0 0 ${W} ${H}" role="group" aria-label="Overall score against model size, one mark per system">
    ${grid}<line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" class="axis"/>
    <text x="${(L + W - R) / 2}" y="${H - 8}" text-anchor="middle" class="label">Parameters (log scale). Mixture-of-experts models at their total size</text>
    <text x="14" y="${(T + H - B) / 2}" text-anchor="middle" class="label" transform="rotate(-90 14 ${(T + H - B) / 2})">Overall</text>
    ${dots}</svg></div>`;
}

// ---------- The chart section of the leaderboard ----------
// items: the leaderboard rows as filtered and viewed. Returns the HTML; wireCharts hooks up its controls.
function lbCharts(items) {
  const pts = items.map(({ r, s, p }) => ({
    sys: r.system, name: r.card?.name || r.system, type: modelType(r), params: r.card?.params || "", b: finite(paramsB(r.card?.params)),
    y: finite(p?.scores.overall), cost: s.cost || {}, scores: p?.scores || {},
  }));
  const types = new Set(pts.map((p) => p.type));
  const shown = pts.filter((p) => !chS.hide.has(p.type));
  const none = shown.length === 0 && pts.length > 0;
  const hiddenAll = `<p class="small muted">Every kind of system is hidden. Click a kind above to show it again.</p>`;
  const xTabs = X_AXES.map(([k, l]) => `<button data-x="${k}" class="${chS.x === k ? "on" : ""}" aria-pressed="${chS.x === k}">${l}</button>`).join("");
  const bTabs = BAR_METRICS.map(([k, l]) => `<button data-bar="${k}" class="${chS.bar === k ? "on" : ""}" aria-pressed="${chS.bar === k}">${l}</button>`).join("");
  const [, , barScore] = BAR_METRICS.find(([k]) => k === chS.bar);
  const barItems = shown.map((p) => ({ ...p, v: barScore ? finite(p.scores[chS.bar]) : costVal(p.cost, chS.bar) }));
  const sized = shown.filter((p) => p.y !== null && p.b > 0);
  const rho = sized.length >= 5 ? spearman(sized.map((p) => p.b), sized.map((p) => p.y)) : null;
  const value = none ? hiddenAll : valueChart(shown.map((p) => ({ ...p, x: costVal(p.cost, chS.x) })), chS.x);
  const bars = none ? hiddenAll : rankedBars(barItems, chS.bar, barScore);
  const size = none ? hiddenAll : sizeChart(sized);
  // The PNG button only where a chart was drawn.
  const head = (id, title, dir, html, extra = "") => `<div class="charthead" id="ch-${id}"><h2>${title}</h2>${higher(dir)}${extra}
    ${html.includes("<svg") ? `<button class="btn small" data-png="${id}" title="Save the chart as an image">PNG</button>` : ""}</div>`;
  const what = chS.x === "eur_per_1000_pages" ? "cost" : chS.x === "seconds_per_page" ? "time" : "token count";
  return `
    ${head("value", "Score against cost", true, value, `<div class="tabs seg" role="group" aria-label="Measure across">${xTabs}</div>`)}
    <p class="lead">Each mark is one system. Up is a better Overall score, left is cheaper, faster or shorter.${chS.x === "eur_per_1000_pages" ? " Systems on the CPU cost €0 and sit in their own column." : ""} The shaded corner holds the systems above the median score and below the median ${what} of those shown. The line joins the best trade-offs: no other system is at least as good on both and better on one.</p>
    <div class="chartbar">${legend(types)}<label class="chk"><input type="checkbox" data-pareto ${chS.pareto ? "checked" : ""}> Best trade-off line</label></div>
    ${value}
    ${head("bars", "Ranked by one measure", barScore, bars, `<div class="tabs seg" role="group" aria-label="Measure">${bTabs}</div>`)}
    ${bars}
    ${head("size", "Score against model size", true, size)}
    <p class="lead">The label marks the best system in each size band.${rho !== null ? ` Across the ${sized.length} systems shown, the rank correlation between size and Overall is ${rho.toFixed(2)}${Math.abs(rho) < 0.3 ? ", so size says little about the score here" : ""}.` : ""}</p>
    ${size}`;
}
function wireCharts(root, redraw) {
  // A redraw replaces every control, so put the keyboard focus back on the one that was used.
  const again = (sel) => { redraw(); root.querySelector(sel)?.focus(); };
  root.querySelectorAll("[data-x]").forEach((b) => (b.onclick = () => { chSet("x", b.dataset.x); again(`[data-x="${b.dataset.x}"]`); }));
  root.querySelectorAll("[data-bar]").forEach((b) => (b.onclick = () => { chSet("bar", b.dataset.bar); again(`[data-bar="${b.dataset.bar}"]`); }));
  root.querySelectorAll("[data-hide]").forEach((b) => (b.onclick = () => {
    const h = new Set(chS.hide), k = b.dataset.hide;
    h.has(k) ? h.delete(k) : h.add(k);
    chSet("hide", h);
    again(`[data-hide="${k}"]`);
  }));
  const pr = root.querySelector("[data-pareto]");
  if (pr) pr.onchange = () => { chSet("pareto", pr.checked); again("[data-pareto]"); };
  const all = root.querySelector("[data-all]");
  if (all) all.onchange = () => { chSet("all", all.checked); again("[data-all]"); };
  // Jump links: only to sections that show something (a chart head has a PNG button only when its chart was
  // drawn). Moving there also moves the keyboard focus, so Tab carries on from the section.
  root.querySelectorAll("[data-goto]").forEach((b) => {
    const t = document.getElementById(b.dataset.goto);
    if (!t || (t.id.startsWith("ch-") && !t.querySelector("[data-png]"))) { b.remove(); return; }
    b.onclick = () => {
      t.setAttribute("tabindex", "-1");
      t.setAttribute("data-jump", "");
      t.scrollIntoView({ behavior: "smooth", block: "start" });
      t.focus({ preventScroll: true });
    };
  });
  const nav = root.querySelector(".secnav");
  if (nav && !nav.querySelector("button")) nav.remove();
  setTopHeight();
  wireTips(root);
}
function setTopHeight() {
  const top = document.querySelector("header.top");
  if (top) document.documentElement.style.setProperty("--top-h", `${top.offsetHeight}px`);
  const nav = document.querySelector(".secnav");
  if (nav) document.documentElement.style.setProperty("--nav-h", `${nav.offsetHeight}px`);
}
window.addEventListener("resize", setTopHeight);

// One tooltip for every chart: follows the pointer, and shows on keyboard focus too.
function hideTip() { document.getElementById("ctip")?.classList.remove("show"); }
window.addEventListener("hashchange", hideTip);
function wireTips(root) {
  let tip = document.getElementById("ctip");
  if (!tip) { tip = document.createElement("div"); tip.id = "ctip"; tip.setAttribute("aria-hidden", "true"); document.body.appendChild(tip); }
  hideTip(); // the mark it belonged to may be gone after a redraw
  const show = (el, x, y) => {
    const [first, ...rest] = el.dataset.tip.split("\n");
    tip.innerHTML = `<b>${esc(first)}</b>${rest.map((l) => `<div>${esc(l)}</div>`).join("")}`;
    tip.classList.add("show");
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, x + 14))}px`;
    tip.style.top = `${Math.max(8, y - h - 10)}px`;
  };
  root.querySelectorAll("[data-tip]").forEach((el) => {
    el.onmousemove = (e) => show(el, e.clientX, e.clientY);
    el.onmouseleave = hideTip;
    el.onfocus = () => { const b = el.getBoundingClientRect(); show(el, b.right, b.top); };
    el.onblur = hideTip;
    el.onkeydown = (e) => { if (e.key === "Enter") el.dispatchEvent(new MouseEvent("click", { bubbles: true })); };
  });
}
