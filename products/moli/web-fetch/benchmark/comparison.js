const orderIds = [1, 2, 0];
const groups = ["Codex 进程", "Codex 子代理", "Claude Code"],
  labels = ["均值", "P50", "P95"],
  fields = ["mean", "p50", "p95"];
let metric = 0,
  client = orderIds[0];
const $ = (id) => document.getElementById(id),
  html = (v) =>
    String(v)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
const num = (x) =>
    Number(x).toLocaleString("en-US", { maximumFractionDigits: 1 }),
  pct = (x) => (x * 100).toFixed(1) + "%",
  sign = (x) => (x > 0 ? "+" : ""),
  arrow = '<span class="arrow">→</span>';
function changeClass(x, point) {
  if (Math.abs(x) < 0.0005) return "";
  const improvement = point ? x > 0 : x < 0;
  return improvement ? "good" : "bad";
}
const change = (x, point = false) =>
  '<b class="' +
  changeClass(x, point) +
  '">' +
  sign(x) +
  (100 * x).toFixed(1) +
  (point ? " 个百分点" : "%") +
  "</b>";
const suffix = (k) => (k === "rate" ? k : k + "_" + fields[metric]);
function diff([a, b], k) {
  const key = suffix(k);
  return k === "rate" ? b.rate - a.rate : b[key] / a[key] - 1;
}
function table(head, body, cls = "") {
  return (
    '<div class="table-wrap"><table class="' +
    cls +
    '"><thead><tr>' +
    head.map((h) => "<th>" + h + "</th>").join("") +
    "</tr></thead><tbody>" +
    body.join("") +
    "</tbody></table></div>"
  );
}
function row(label, pair, f) {
  const [a, b, n] = pair;
  function val(k, fmt) {
    return (
      '<td data-label="' +
      (k === "tokens" ? "token" : "耗时（秒）") +
      '">' +
      fmt(a[suffix(k)]) +
      arrow +
      "<b>" +
      fmt(b[suffix(k)]) +
      "</b><small>" +
      change(diff(pair, k)) +
      "</small></td>"
    );
  }
  const title = f
    ? '<button class="jump" data-track="' + f + '">' + label + " ↗</button>"
    : label;
  return (
    "<tr " +
    (f ? 'data-active="' + (current().track === f) + '"' : "") +
    "><td><b>" +
    title +
    "</b><small>" +
    a.count +
    " 题 · 仅原版 " +
    n[2] +
    " / 仅 Moli Web Fetch " +
    n[1] +
    '</small></td><td data-label="通过率">' +
    pct(a.rate) +
    arrow +
    "<b>" +
    pct(b.rate) +
    '</b><div class="meter" aria-hidden="true"><i style="--w:' +
    pct(a.rate) +
    '"></i><i style="--w:' +
    pct(b.rate) +
    '"></i></div><small>' +
    a.passed +
    " → " +
    b.passed +
    " 题　" +
    change(diff(pair, "rate"), true) +
    "</small></td>" +
    val("seconds", (v) => Number(v).toFixed(2)) +
    val("tokens", (v) => num(Math.round(v))) +
    "</tr>"
  );
}
function tabs(id, items, index, cb) {
  const target = $(id);
  const focused = Array.from(target.children).indexOf(document.activeElement);
  target.replaceChildren();
  items.forEach((t, i) => {
    const btn = document.createElement("button");
    btn.textContent = t;
    btn.setAttribute("aria-pressed", i === index);
    btn.onclick = () => cb(i);
    target.append(btn);
  });
  if (focused >= 0) target.children[focused]?.focus({ preventScroll: true });
}
function render() {
  tabs("metric", labels, metric, (i) => {
    metric = i;
    render();
  });
  for (const id of ["pair", "clients"])
    tabs(
      id,
      orderIds.map((i) => groups[i]),
      orderIds.indexOf(client),
      (i) => {
        client = orderIds[i];
        render();
      },
    );
  const head = [
    "运行方式",
    "通过率",
    "耗时（秒） · " + labels[metric],
    "token · " + labels[metric],
  ];
  $("overall").innerHTML = table(
    head,
    orderIds.map((i) => row(groups[i], summary.all[i])),
    "score",
  );
  const order = $("order").value,
    keys = Object.keys(families);
  if (order !== "fixed")
    keys.sort(
      (a, b) =>
        (order === "rate" ? -1 : 1) *
        (diff(summary[a][client], order) - diff(summary[b][client], order)),
    );
  head[0] = "网页类别";
  $("breakdown").innerHTML = table(
    head,
    keys.map((k) => row(families[k], summary[k][client], k)),
    "score",
  );
  $("breakdown")
    .querySelectorAll(".jump")
    .forEach((b) => (b.onclick = () => select(b.dataset.track, true)));
  tabs(
    "choices",
    Object.values(families),
    Object.keys(families).indexOf(current().track),
    (i) => select(Object.keys(families)[i]),
  );
  drawCase();
}
function costs(overhead) {
  $("costs").innerHTML = table(
    ["运行方式", "原版总 token", "Moli Web Fetch 总 token", "含分派每题均值"],
    orderIds.map((i) => {
      const [a, b] = summary.all[i];
      const sum = [a, b].map(
        (v, k) =>
          Math.round(v.tokens_mean * v.count) + (i === 1 ? overhead[k] : 0),
      );
      return (
        "<tr><td>" +
        groups[i] +
        "</td><td>" +
        num(sum[0]) +
        "</td><td>" +
        num(sum[1]) +
        "</td><td>" +
        sum.map((v) => num(Math.round(v / a.count))).join(arrow) +
        "</td></tr>"
      );
    }),
  );
}
