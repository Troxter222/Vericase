const icons = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18m-13 5h2m4 0h2"/>',
  activity: '<path d="M2 12h5l3-7 4 14 3-7h5"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5m-18 4 9 5 9-5"/>',
  factory: '<path d="M3 21V9l6 4V9l6 4V4h4l2 17H3Zm4-4h1m4 0h1m4 0h1"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  sliders: '<path d="M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-5 2v4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  sparkles: '<path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5L12 2ZM20 2v4m-2-2h4"/>',
  zap: '<path d="m13 2-9 12h7l-1 8 10-12h-7l1-8Z"/>',
  coins: '<ellipse cx="9" cy="6" rx="6" ry="3"/><path d="M3 6v5c0 1.7 2.7 3 6 3m-6-3v5c0 1.7 2.7 3 6 3"/><ellipse cx="16" cy="13" rx="5" ry="3"/><path d="M11 13v5c0 1.7 2.2 3 5 3s5-1.3 5-3v-5"/>',
  box: '<path d="m12 3 9 4.5v9L12 21l-9-4.5v-9L12 3ZM3 7.5l9 4.5 9-4.5M12 12v9m-4.5-15.7 9 4.5"/>',
  truck: '<path d="M3 5h12v12H3V5Zm12 4h3l3 4v4h-6"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  alert: '<path d="M10.3 4.9a2 2 0 0 1 3.4 0l7.5 13a2 2 0 0 1-1.7 3H4.5a2 2 0 0 1-1.7-3l7.5-13ZM12 9v4m0 4h.01"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M10 3h4l.6 2.2 2 .9 2-.9 2 3.5-1.5 1.6v2.4l1.6 1.6-2 3.5-2.1-.8-2 .9L14 20h-4l-.6-2.1-2-.9-2.1.8-2-3.5 1.6-1.6v-2.4L3.3 8.7l2-3.5 2 .9 2.1-.9L10 3Z"/>',
  x: '<path d="m6 6 12 12M6 18 18 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path d="M8 5v14l11-7L8 5Z"/>',
};

const definitions = [
  { key: "delay", name: "Взвешенная задержка", unit: "мин", icon: "clock", tone: "#c3aafa", tint: "#342848", symbol: "α", detail: "сум за минуту × приоритет" },
  { key: "cost", name: "Дополнительные расходы", unit: "сум", icon: "coins", tone: "#f3c287", tint: "#3b2c2a", symbol: "β", detail: "множитель для расходов" },
  { key: "waste", name: "Списания", unit: "сум", icon: "box", tone: "#f4a2b7", tint: "#3c2939", symbol: "γ", detail: "множитель для стоимости списаний" },
  { key: "unfulfilled", name: "Недопоставки", unit: "ед.", icon: "truck", tone: "#8ee8ca", tint: "#253b39", symbol: "δ", detail: "сум за недопоставленную единицу" },
];

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const statuses = { on_time: "В срок", late: "С опозданием", unfulfilled: "Не выполнена" };
const sections = { overview: "Обзор", schedule: "Расписание", incident: "Инцидент", model: "Модель расчёта" };
const cacheKey = "phoenix-scenario-v1";
const nf = new Intl.NumberFormat("ru-RU");
const percentage = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
const editor = $("#editor");
const form = $("#scenario-form");

let result;
let selected = "optimized";
let draft;
let editTab = "incident";
let busy = false;
let toastTimer;
let highlighted;
let demo;

const defaultHero = {
  title: "Смена под контролем",
  description: "Пересчитайте план с учётом простоя оборудования, сроков заказов и стоимости потерь.",
  action: "Пересчитать план",
};

const demoSteps = {
  normal: {
    title: "Смена идёт по плану",
    description: "Каждая партия закреплена за своим тестомесом. Посмотрим, что произойдёт при остановке одной машины.",
    action: "Симулировать поломку",
  },
  failure: {
    title: "Тестомес остановился",
    description: "Исходная очередь ждёт завершения ремонта. Пересчитайте план и посмотрите, куда Phoenix перенесёт партии.",
    action: "Пересчитать план",
  },
  recovered: {
    title: "План восстановлен",
    description: "Новый план перераспределяет партии между доступными тестомесами. Сравните «До» и «После» на графике.",
    action: "Повторить демо",
  },
};

function escape(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function icon(name) {
  return `<i data-icon="${name}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg></i>`;
}

for (const mark of $$("i[data-icon]")) {
  mark.innerHTML = icon(mark.dataset.icon).match(/<svg[\s\S]*<\/svg>/)[0];
  mark.setAttribute("aria-hidden", "true");
}

function clock(offset) {
  const [hours, minutes] = result.scenario.shift_start.split(":").map(Number);
  const total = hours * 60 + minutes + offset;
  const pad = (value) => String(value).padStart(2, "0");
  const nextDay = Math.floor(total / 1440);
  return `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}${nextDay ? ` +${nextDay} д.` : ""}`;
}

function notify(text, error = false) {
  const toast = $("#toast");
  clearTimeout(toastTimer);
  toast.textContent = text;
  toast.dataset.error = String(error);
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4200);
}

async function request(path, data) {
  const response = await fetch(path, data ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  } : undefined);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "Ошибка расчёта.");
  return payload;
}

function connection(state, text) {
  $("#connection").dataset.state = state;
  $("#connection-text").textContent = text;
}

function renderMetrics() {
  $("#metrics").innerHTML = definitions.map(({ key, name, unit, icon: glyph, tone, tint }) => {
    const after = result.optimized?.metrics[key];
    const before = result.baseline.metrics[key];
    const current = result[selected].metrics[key];
    let comparison = `<span class="delta neutral">Без изменений</span>`;
    if (selected === "baseline") {
      comparison = `<span>${demo?.stage === "normal" ? "Штатный режим" : "До оптимизации"}</span>`;
    } else if (after !== before) {
      const difference = after - before;
      const sign = difference < 0 ? "−" : "+";
      const change = before ? `${percentage.format(Math.abs(difference / before) * 100)}%` : `${nf.format(Math.abs(difference))} ${unit}`;
      comparison = `<span class="delta ${difference > 0 ? "warning" : ""}">${sign}${change}</span><span>было ${nf.format(before)} ${unit}</span>`;
    }
    return `<article class="metric" style="--tone:${tone};--tint:${tint}">
      <div class="metric-head"><span class="metric-icon">${icon(glyph)}</span>${name}</div>
      <p class="metric-number">${nf.format(current)}<small>${unit}</small></p>
      <p class="metric-foot">${comparison}</p>
    </article>`;
  }).join("");
}

function renderChart() {
  const { horizon, incident, jobs, machines } = result.scenario;
  const view = result[selected];
  const jobMap = new Map(jobs.map((job) => [job.id, job]));
  const ticks = 5;
  const asPercent = (value) => (value / horizon) * 100;
  const labels = Array.from({ length: ticks + 1 }, (_, index) => {
    const minute = Math.round(horizon * index / ticks);
    return `<span style="left:${asPercent(minute)}%">${clock(minute)}</span>`;
  }).join("");
  const lanes = machines.map((machine) => {
    const outageTime = machine.id === incident.machine ? Math.min(horizon, incident.repair) : 0;
    const outage = outageTime ? `<span class="outage-block" style="width:${asPercent(outageTime)}%" title="Простой — ${incident.repair} мин">Простой</span>` : "";
    const bars = view.rows.filter((row) => row.machine === machine.id).map((row) => {
      const job = jobMap.get(row.job);
      const moved = job.machine !== row.machine;
      const kind = row.status === "unfulfilled" ? "lost" : row.status === "late" ? "delayed" : moved ? "moved" : "planned";
      const label = escape(`${job.name} · ${clock(row.start)}–${clock(row.end)} · ${statuses[row.status]}${moved ? " · перенос" : ""}`);
      return `<button class="job ${kind}" type="button" data-job="${escape(job.id)}" style="left:${asPercent(row.start)}%;width:${asPercent(row.end - row.start)}%" title="${label}" aria-label="${label}">${escape(job.name)}</button>`;
    }).join("");
    return `<div class="chart-row"><div class="chart-name"><strong>${escape(machine.id)}</strong><small>${escape(machine.name)}</small></div><div class="lane">${outage}${bars}</div></div>`;
  }).join("");
  $("#chart").innerHTML = `<div class="chart-axis"><span>Оборудование</span><div class="axis-label">${labels}</div></div>${lanes}`;
  $("#schedule-description").textContent = `В срок ${view.on_time} из ${jobs.length} · Оценка потерь ${nf.format(view.score)} сум`;
  $(".segments[aria-label='Версия расписания']").hidden = !result.optimized;
  for (const button of $$("[data-view]")) button.setAttribute("aria-pressed", String(button.dataset.view === selected));
}

function renderIncident() {
  const { incident, machines, horizon } = result.scenario;
  const machine = machines.find((item) => item.id === incident.machine);
  $("#incident-details").innerHTML = `
    <div class="incident-summary"><strong>${escape(machine.name)} · ${escape(machine.id)}</strong>
    <span class="${incident.repair === 0 ? "recovered" : ""}">${incident.repair ? "Оборудование в простое" : "Оборудование доступно"}</span></div>
    <dl><div><dt>Начало сценария</dt><dd>${clock(0)}</dd></div>
      <div><dt>Время простоя</dt><dd>${nf.format(incident.repair)} мин</dd></div>
      <div><dt>Возврат в работу</dt><dd>${incident.repair >= horizon ? "Вне горизонта" : clock(incident.repair)}</dd></div></dl>`;
}

function renderOrders() {
  const { jobs } = result.scenario;
  const filter = $("#order-filter").value;
  const view = result[selected];
  const rows = view.rows.filter((row) => filter === "all" || row.status === filter);
  $("#orders-description").textContent = `${selected === "optimized" ? "Оптимизированный" : "Исходный"} план · ${rows.length} из ${jobs.length}`;
  $("#orders-body").innerHTML = rows.map((row) => {
    const job = jobs.find((item) => item.id === row.job);
    return `<tr data-row="${escape(job.id)}" class="${highlighted === job.id ? "is-highlighted" : ""}"><td><strong>${escape(job.name)}</strong><small>${escape(job.id)} · ${nf.format(job.quantity)} ед.</small></td>
      <td>${row.machine ? escape(row.machine) : "—"}</td><td>${clock(job.due)}</td><td>${row.end === null ? "—" : clock(row.end)}</td>
      <td>${job.priority}</td><td><span class="status ${row.status}">${statuses[row.status]}</span></td></tr>`;
  }).join("") || '<tr><td colspan="6">Нет партий с выбранным статусом.</td></tr>';
}

function render() {
  const { regular_end, weights } = result.scenario;
  $("#shift-time").textContent = `Смена  ${clock(0)} — ${clock(regular_end)}`;
  renderMetrics();
  renderChart();
  renderIncident();
  renderOrders();
  $("#model-metrics").innerHTML = definitions.map(({ key, name, symbol }) =>
    `<div><dt>${name}</dt><dd>${symbol} = ${nf.format(weights[key])}</dd></div>`).join("");
  renderDemo();
}

function syncControls() {
  $("#optimize").disabled = busy || !result;
  $("#demo-toggle").disabled = busy || !result;
  $("#save").disabled = busy;
  $("#optimize span").textContent = busy ? "Обновляем план…" : (demo ? demoSteps[demo.stage].action : defaultHero.action);
  for (const button of $$("[data-edit]")) button.disabled = busy || !result || Boolean(demo);
}

function renderDemo() {
  const stage = demo?.stage;
  const copy = stage ? demoSteps[stage] : defaultHero;
  $(".hero").dataset.demo = stage || "";
  $("#hero-heading").textContent = copy.title;
  $("#hero-description").textContent = copy.description;
  $("#demo-toggle span").textContent = stage ? "Выйти из демо" : "Демо для жюри";
  $("#demo-summary").hidden = !stage;
  syncControls();
  if (!stage) return;

  for (const step of $$("[data-demo-step]")) {
    if (step.dataset.demoStep === stage) step.setAttribute("aria-current", "step");
    else step.removeAttribute("aria-current");
  }
  const { baseline, optimized, scenario } = result;
  let caption = "Партий в срок";
  let value = `${baseline.on_time} из ${scenario.jobs.length}`;
  let detail = "Все тестомесы доступны";
  if (stage === "failure") {
    caption = "Оценка потерь без пересчёта";
    value = `${nf.format(baseline.score)} сум`;
    detail = `${nf.format(baseline.metrics.unfulfilled)} ед. под риском недопоставки`;
  } else if (stage === "recovered") {
    caption = "Снижение оценки потерь";
    value = `${nf.format(baseline.score - optimized.score)} сум`;
    const change = percentage.format((1 - optimized.score / baseline.score) * 100);
    detail = `−${change}% · ${optimized.on_time} из ${scenario.jobs.length} партий в срок`;
  }
  $("#demo-caption").textContent = caption;
  $("#demo-value").textContent = value;
  $("#demo-detail").textContent = detail;
}

function showResult(next, view, filter = "all", highlight) {
  result = next;
  selected = view;
  highlighted = highlight;
  $("#order-filter").value = filter;
  render();
  connection("ready", "Система в сети");
}

async function moveDemo(stage) {
  if (busy || !result) return;
  clearTimeout(toastTimer);
  $("#toast").hidden = true;
  busy = true;
  syncControls();
  try {
    const prior = demo?.prior ?? { result, selected, highlighted, filter: $("#order-filter").value };
    const scenario = demo?.scenario ?? await request("/api/demo-scenario");
    const input = stage === "normal" ? { ...scenario, incident: { ...scenario.incident, repair: 0 } } : scenario;
    const recovered = stage === "recovered";
    const next = await request(recovered ? "/api/optimize" : "/api/baseline", input);
    demo = { stage, scenario, prior };
    showResult(next, recovered ? "optimized" : "baseline");
  } catch (error) {
    notify(error.message || "Не удалось обновить демо.", true);
  } finally {
    busy = false;
    syncControls();
  }
}

function toggleDemo() {
  if (busy) return;
  if (!demo) {
    moveDemo("normal");
    return;
  }
  const prior = demo.prior;
  demo = undefined;
  showResult(prior.result, prior.selected, prior.filter, prior.highlighted);
}

function field(key, label, value, { min, max, type = "number", options } = {}) {
  const common = `data-key="${key}" required`;
  const control = options
    ? `<span class="select-wrap"><select ${common}>${options.map(({ id, name }) =>
      `<option value="${escape(id)}" ${id === value ? "selected" : ""}>${escape(`${id} · ${name}`)}</option>`).join("")}</select></span>`
    : `<input type="${type}" ${common} value="${escape(value)}" ${type === "number" ? `min="${min}" max="${max}" step="1"` : ""} maxlength="45">`;
  return `<label class="field"><span>${label}</span>${control}</label>`;
}

const jobFields = [
  ["name", "Название", { type: "text" }],
  ["duration", "Длительность, мин", { min: 1, max: 1440 }],
  ["due", "Дедлайн, мин", { min: 0, max: 1440 }],
  ["priority", "Приоритет", { min: 1, max: 100 }],
  ["quantity", "Объём, ед.", { min: 1, max: 100000 }],
  ["scrap", "Стоимость списания, сум", { min: 0, max: 10000000 }],
  ["expires", "Годность до, мин (0 — без ограничения)", { min: 0, max: 1440 }],
  ["transfer", "Стоимость переноса, сум", { min: 0, max: 10000000 }],
];

function renderEditor() {
  for (const button of $$("[data-editor-tab]")) button.setAttribute("aria-pressed", String(button.dataset.editorTab === editTab));
  if (editTab === "incident") {
    $("#editor-fields").innerHTML = `<p class="field-hint">Все интервалы отсчитываются от начала сценария. Нулевой простой означает, что машина доступна сразу.</p>
      <div class="fields" data-group="shift">
        ${field("shift_start", "Начало сценария", draft.shift_start, { type: "time" })}
        ${field("horizon", "Горизонт плана, мин", draft.horizon, { min: 15, max: 1440 })}
        ${field("regular_end", "Окончание обычной смены, мин", draft.regular_end, { min: 0, max: 1440 })}
      </div><fieldset class="field-group"><legend>Поломка</legend><div class="fields" data-group="incident">
        ${field("machine", "Оборудование", draft.incident.machine, { options: draft.machines })}
        ${field("repair", "Длительность ремонта, мин", draft.incident.repair, { min: 0, max: 10080 })}
      </div></fieldset>
      ${draft.machines.map((machine, index) => {
        const assigned = draft.incident.machine === machine.id || draft.jobs.some((job) => job.machine === machine.id);
        return `<fieldset class="field-group"><legend>${escape(machine.id)}</legend>
          <div class="fields" data-group="machines" data-index="${index}">
            ${field("name", "Название оборудования", machine.name, { type: "text" })}
            ${field("overtime", "Сверхурочные, сум/мин", machine.overtime, { min: 0, max: 100000 })}
          </div><div class="job-tools"><button type="button" class="button outline" data-remove-machine="${index}" ${assigned ? "disabled" : ""}>Удалить машину</button></div>
        </fieldset>`;
      }).join("")}
      <div class="job-tools"><button type="button" class="button outline" id="add-machine" ${draft.machines.length >= 3 ? "disabled" : ""}>${icon("plus")}Добавить машину</button></div>
      <p class="field-hint equipment-hint">Машину можно удалить, если она свободна от партий и для неё не задана поломка.</p>`;
  } else if (editTab === "jobs") {
    $("#editor-fields").innerHTML = `<p class="field-hint">Порядок партий внутри линии задаёт исходный план. Время отсчитывается от начала сценария.</p>
      ${draft.jobs.map((job, index) => `<fieldset class="field-group">
        <legend>${escape(job.id)}</legend><div class="fields" data-group="jobs" data-index="${index}">
          ${jobFields.map(([key, label, options]) => field(key, label, job[key], options)).join("")}
          ${field("machine", "Исходная линия", job.machine, { options: draft.machines })}
        </div><div class="job-tools">
          <button type="button" class="button outline" data-remove="${index}" ${draft.jobs.length <= 1 ? "disabled" : ""}>Удалить партию</button>
        </div></fieldset>`).join("")}
      <div class="job-tools"><button type="button" class="button outline" id="add-job" ${draft.jobs.length >= 7 ? "disabled" : ""}>${icon("plus")}Добавить партию</button></div>`;
  } else {
    $("#editor-fields").innerHTML = `<p class="field-hint">Коэффициенты переводят четыре показателя в единую денежную оценку. Нулевой вес исключает показатель из суммы.</p>
      <div class="fields" data-group="weights">${definitions.map(({ key, name, symbol, detail }) =>
        field(key, `${symbol} · ${name} (${detail})`, draft.weights[key], { min: 0, max: 100000 })).join("")}</div>`;
  }
}

function captureInput({ target }) {
  if (!target.dataset.key) return;
  const group = target.closest("[data-group]");
  const value = target.type === "number" ? target.valueAsNumber : target.value;
  const key = target.dataset.key;
  if (group.dataset.group === "shift") draft[key] = value;
  if (group.dataset.group === "incident") {
    draft.incident[key] = value;
    if (key === "machine") {
      for (const button of $$("[data-remove-machine]")) {
        const { id } = draft.machines[button.dataset.removeMachine];
        button.disabled = value === id || draft.jobs.some((job) => job.machine === id);
      }
    }
  }
  if (group.dataset.group === "weights") draft.weights[key] = value;
  if (group.dataset.group === "machines") draft.machines[group.dataset.index][key] = value;
  if (group.dataset.group === "jobs") draft.jobs[group.dataset.index][key] = value;
}

function openEditor(tab) {
  if (!result || busy || demo) return;
  draft = structuredClone(result.scenario);
  editTab = tab || "incident";
  $("#form-error").hidden = true;
  renderEditor();
  editor.showModal();
}

function closeEditor() {
  if (!busy && editor.open) editor.close();
}

async function optimize(payload, fromEditor = false) {
  if (!payload || busy) return;
  busy = true;
  syncControls();
  $("#form-error").hidden = true;
  try {
    showResult(await request("/api/optimize", payload), "optimized");
    if (editor.open) editor.close();
    try { localStorage.setItem(cacheKey, JSON.stringify(result.scenario)); } catch { /* Storage is optional. */ }
    const gain = result.baseline.score - result.optimized.score;
    notify(gain > 0 ? `Расписание готово. Потери снижены на ${nf.format(gain)} сум.` : "Расписание пересчитано.");
  } catch (error) {
    if (fromEditor) {
      $("#form-error").textContent = error.message;
      $("#form-error").hidden = false;
    } else {
      notify(error.message || "Не удалось пересчитать план.", true);
    }
  } finally {
    busy = false;
    syncControls();
  }
}

function updateNavigation() {
  const active = location.hash.slice(1);
  const section = Object.hasOwn(sections, active) ? active : "overview";
  $("#breadcrumb").textContent = sections[section];
  for (const link of $$("[data-section]")) {
    const current = link.dataset.section === section;
    link.classList.toggle("active", current);
    if (current) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
}

function setMenu(open) {
  $("#sidebar").classList.toggle("open", open);
  $("#menu").setAttribute("aria-expanded", String(open));
}

document.addEventListener("click", (event) => {
  const action = event.target.closest("button");
  if (event.target.closest(".nav-link,.brand")) setMenu(false);
  else if (!event.target.closest("#sidebar,#menu")) setMenu(false);
  if (!action) return;

  if (action.id === "menu") setMenu(!$("#sidebar").classList.contains("open"));
  if (action.hasAttribute("data-edit")) openEditor(action.dataset.edit);
  if (action.hasAttribute("data-close")) closeEditor();
  if (action.id === "demo-toggle") toggleDemo();
  if (action.id === "optimize") {
    if (demo) moveDemo({ normal: "failure", failure: "recovered", recovered: "normal" }[demo.stage]);
    else optimize(result?.scenario);
  }
  if (action.dataset.view && result?.optimized) {
    selected = action.dataset.view;
    highlighted = undefined;
    render();
  }
  if (action.dataset.job && result) {
    highlighted = action.dataset.job;
    $("#order-filter").value = "all";
    renderOrders();
    const row = $$("[data-row]").find((entry) => entry.dataset.row === highlighted);
    row?.scrollIntoView({ block: "nearest" });
  }
  if (busy || !editor.open) return;
  if (action.dataset.editorTab && action.dataset.editorTab !== editTab && form.reportValidity()) {
    editTab = action.dataset.editorTab;
    renderEditor();
  }
  if (action.hasAttribute("data-remove") && draft.jobs.length > 1) {
    draft.jobs.splice(Number(action.dataset.remove), 1);
    renderEditor();
  }
  if (action.hasAttribute("data-remove-machine") && form.reportValidity()) {
    const index = Number(action.dataset.removeMachine);
    const { id } = draft.machines[index];
    if (draft.incident.machine !== id && !draft.jobs.some((job) => job.machine === id)) {
      draft.machines.splice(index, 1);
      renderEditor();
    }
  }
  if (action.id === "add-machine" && draft.machines.length < 3 && form.reportValidity()) {
    let number = 1;
    while (draft.machines.some((machine) => machine.id === `MX-0${number}`)) number++;
    draft.machines.push({ id: `MX-0${number}`, name: `Тестомес №${number}`, overtime: 0 });
    renderEditor();
    $$("[data-group=machines] input").at(-2)?.focus();
  }
  if (action.id === "add-job" && draft.jobs.length < 7 && form.reportValidity()) {
    let id = 107;
    while (draft.jobs.some((job) => job.id === `P-${id}`)) id++;
    draft.jobs.push({
      id: `P-${id}`, name: "Новая партия", duration: 15, due: 60, priority: 2,
      quantity: 20, scrap: 0, expires: 0, transfer: 0, machine: draft.machines[0].id,
    });
    renderEditor();
    $$(".field input", $("#editor-fields")).at(-jobFields.length)?.focus();
  }
});

window.addEventListener("hashchange", updateNavigation);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && $("#sidebar").classList.contains("open")) {
    setMenu(false);
    $("#menu").focus();
  }
});
editor.addEventListener("cancel", (event) => { if (busy) event.preventDefault(); });
form.addEventListener("input", captureInput);
form.addEventListener("submit", (event) => {
  event.preventDefault();
  optimize(draft, true);
});
$("#order-filter").addEventListener("change", () => { if (result) renderOrders(); });

async function boot() {
  syncControls();
  try {
    let cached;
    try { cached = JSON.parse(localStorage.getItem(cacheKey)); } catch { /* Start from the demo. */ }
    if (cached) {
      try { result = await request("/api/optimize", cached); } catch { /* A new demo remains available. */ }
    }
    result ??= await request("/api/demo");
    render();
    connection("ready", "Система в сети");
  } catch {
    connection("error", "Нет соединения");
    $("#startup-error").textContent = "Не удалось загрузить сценарий. Проверьте, что сервер Phoenix запущен, и обновите страницу.";
    $("#startup-error").hidden = false;
  }
}

updateNavigation();
boot();

const topology = $("#topology");

function drawTopology() {
  const { width, height } = topology.getBoundingClientRect();
  if (!width || !height) return;
  const pixelRatio = Math.min(devicePixelRatio || 1, 2);
  topology.width = Math.round(width * pixelRatio);
  topology.height = Math.round(height * pixelRatio);
  const ctx = topology.getContext("2d");
  const scale = Math.min(width / 495, height / 227);
  ctx.setTransform(pixelRatio * scale, 0, 0, pixelRatio * scale,
    pixelRatio * width * .63, pixelRatio * height * .57);

  const project = ([u, v, elevation = 0]) => [(u - v) * 34, (u + v) * 15 - elevation];
  const path = (points, close = false) => {
    ctx.beginPath();
    points.forEach((point, index) => {
      const [x, y] = project(point);
      if (index) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    if (close) ctx.closePath();
  };
  function line(points, color, thickness = 1) {
    path(points);
    ctx.strokeStyle = color;
    ctx.lineWidth = thickness;
    ctx.stroke();
  }
  function face(points, fill, stroke) {
    path(points, true);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  function dot(point, radius, fill, glow = false) {
    const [x, y] = project(point);
    ctx.save();
    if (glow) {
      ctx.shadowBlur = 11;
      ctx.shadowColor = fill;
    }
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();
  }
  function diamond(x, y, radius, elevation) {
    return [[x - radius,y - radius,elevation], [x + radius,y - radius,elevation],
      [x + radius,y + radius,elevation], [x - radius,y + radius,elevation]];
  }
  function tile(x, y, radius, elevation, palette) {
    const top = diamond(x, y, radius, elevation);
    const bottom = diamond(x, y, radius, 0);
    face([top[1], top[2], bottom[2], bottom[1]], palette.right, palette.edge);
    face([top[2], top[3], bottom[3], bottom[2]], palette.left, palette.edge);
    face(top, palette.top, palette.edge);
  }

  const atmosphere = ctx.createRadialGradient(0, -14, 2, 0, -14, 165);
  atmosphere.addColorStop(0, "#a568fc42");
  atmosphere.addColorStop(.55, "#8659d526");
  atmosphere.addColorStop(1, "#8659d500");
  ctx.fillStyle = atmosphere;
  ctx.fillRect(-175, -187, 350, 348);

  for (let n = -8; n <= 8; n++) {
    const a = Math.abs(n);
    const stroke = a % 2 === 0 ? "#c8a3fa27" : "#bb96f316";
    line([[n, -8], [n, 8]], stroke);
    line([[-8, n], [8, n]], stroke);
  }
  for (const point of [[-5,1], [-3,4], [1,5], [3,-5], [-4,-4], [4,1], [-1,-6], [0,4], [4,-6]]) {
    dot(point, 1.35, "#c8a6ef63");
  }

  face(diamond(0, 0, 1.55, 0), "#a87af51c", "#c1a0fe4d");
  const circuit = [
    [[0,-.85], [0,-2.2], [-1.35,-2.2], [-1.35,-3.6]],
    [[.75,0], [2.9,0], [2.9,-1.65]],
    [[0,.7], [0,2.1], [1.5,2.1], [1.5,3]],
    [[-.6,0], [-2.9,0], [-2.9,1.3]],
  ];
  for (const branch of circuit) {
    ctx.save();
    ctx.shadowBlur = 12;
    ctx.shadowColor = "#b875ff";
    line(branch, "#b187fa", 1.5);
    ctx.restore();
    dot(branch[1], 2, "#d8b9ff", true);
  }

  const lavender = { top:"#5e4384", right:"#3c2a60", left:"#462e68", edge:"#946cc4" };
  const pink = { top:"#5c395a", right:"#472844", left:"#4a2c49", edge:"#b46996" };
  const teal = { top:"#38586a", right:"#2c3d55", left:"#2f4857", edge:"#79b6b3" };
  const nodes = [[-1.35,-3.6,lavender,"#e2b8ff"], [-2.9,1.3,pink,"#ff9fc4"], [2.9,-1.65,teal,"#8bf2d8"], [1.5,3,lavender,"#e2b8ff"]];
  const beforeCenter = nodes.filter(([x, y]) => x + y < 0);
  const afterCenter = nodes.filter(([x, y]) => x + y >= 0);
  function drawNodes(list) {
    for (const [x, y, palette, light] of list) {
      face(diamond(x, y, .65, 0), "#ad85f523", "#ad85f555");
      tile(x, y, .42, 11, palette);
      dot([x, y, 12], 2.25, light, true);
    }
  }
  drawNodes(beforeCenter);

  tile(0, 0, 1.16, 20, { top:"#654699", right:"#392650", left:"#593977", edge:"#a278e4" });
  tile(0, 0, .87, 34, { top:"#8860c2", right:"#523680", left:"#613d91", edge:"#c6a2fe" });
  face(diamond(0, 0, .65, 34), "#714da8", "#d4b5ff84");
  ctx.save();
  ctx.shadowBlur = 18;
  ctx.shadowColor = "#f1dcff";
  const spark = [[0,-.43,35],[.105,-.105,35],[.43,0,35],[.105,.105,35],
    [0,.43,35],[-.105,.105,35],[-.43,0,35],[-.105,-.105,35]];
  face(spark,"#f4e2ff","#f8ebff");
  ctx.restore();
  drawNodes(afterCenter);
}

new ResizeObserver(drawTopology).observe(topology);
