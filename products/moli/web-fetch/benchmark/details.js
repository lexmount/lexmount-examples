const rows = () => records[client].filter((r) => r.track === track);
let track = Object.keys(families)[0],
  selected;
const current = () => ({ track });
function select(f, jump = false) {
  track = f;
  selected = undefined;
  render();
  if (jump) $("examples").scrollIntoView();
}
function lane(run, name) {
  const steps = run.actions
    .map(
      (a) =>
        "<li><b>" +
        html(a.tool) +
        "</b> " +
        html(a.find || a.term || "") +
        "<small>" +
        html(a.warning || a.error || "") +
        "</small></li>",
    )
    .join("");
  return (
    '<div class="lane"><h3>' +
    name +
    '<span class="' +
    (run.ok ? "good" : "bad") +
    '">' +
    (run.ok ? "通过" : "未通过") +
    "</span></h3><p>" +
    run.seconds.toFixed(2) +
    " 秒 · " +
    num(run.tokens) +
    " token</p><ol>" +
    steps +
    "</ol><p>读取 " +
    html(run.reads) +
    " 次 · 搜索 " +
    html(run.searches) +
    " 次</p><pre>" +
    html(run.answer) +
    "</pre></div>"
  );
}
function drawCase() {
  const list = rows();
  const r =
    list.find((x) => x.number === selected) ||
    list.find((x) => x.native.ok !== x.moli.ok) ||
    list[0];
  $("trace").innerHTML =
    '<div class="sample"><label>逐题对比　<select id="question"></select></label>' +
    "<h3>" +
    html(r.key.join(" / ")) +
    "</h3><p>" +
    html(r.url) +
    '</p><div class="grid">' +
    lane(r.native, "原版") +
    lane(r.moli, "Moli Web Fetch") +
    "</div></div>";
  const menu = $("question");
  for (const item of list) {
    const outcome = (x) => (x.ok ? "通过" : "未通过");
    menu.add(
      new Option(
        "#" +
          item.number +
          "　" +
          outcome(item.native) +
          " → " +
          outcome(item.moli),
        item.number,
      ),
    );
  }
  menu.value = r.number;
  menu.onchange = () => {
    selected = Number(menu.value);
    drawCase();
    $("question").focus();
  };
}
$("order").onchange = render;
costs(overhead);
render();
