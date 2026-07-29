const { SUPABASE_ANON_KEY = "", SUPABASE_TABLE = "workbuddy_items", SUPABASE_URL = "" } = window.WORKBUDDY_CONFIG || {};

/* WorkBuddy H keeps a complete local copy first. Cloud sync is optional and never
   blocks editing, so the app remains usable in private browsing / poor networks. */
const STORAGE_KEY = "workbuddy-h-state-v1";
const MODULES = [
  { id: "plans", title: "每日计划", action: "新增计划", icon: "plan" },
  { id: "habits", title: "每日打卡", icon: "habit" },
  { id: "work", title: "工作复盘", action: "新建复盘", icon: "work" },
  { id: "life", title: "生活复盘", action: "新建复盘", icon: "life" },
  { id: "memos", title: "备忘录", action: "新建备忘录", icon: "memo" }
];

const iconPaths = {
  plan: '<path d="M9 5h10v15H5V5h4Zm0-2v4m6-4v4M8 11h8m-8 4h5"/>',
  habit: '<circle cx="12" cy="12" r="8"/><path d="m8.7 12 2.2 2.2 4.5-4.6"/>',
  work: '<rect x="4" y="7" width="16" height="12" rx="1"/><path d="M9 7V5h6v2m-11 5h16"/>',
  life: '<path d="M12 20s-7-4.2-7-10.1A3.8 3.8 0 0 1 12 7.7a3.8 3.8 0 0 1 7 2.2C19 15.8 12 20 12 20Z"/>',
  memo: '<path d="M6 4h9l3 3v13H6z"/><path d="M15 4v4h4M9 12h6m-6 4h5"/>'
};

const app = document.querySelector("#app");
const nav = document.querySelector("#nav-list");
const sidebar = document.querySelector("#sidebar");
const overlay = document.querySelector("#overlay");
const syncDialog = document.querySelector("#sync-dialog");
const syncEmail = document.querySelector("#sync-email");
const syncTitle = document.querySelector("#sync-title");
const syncDetail = document.querySelector("#sync-detail");
const syncStatusButton = document.querySelector("#sync-status");
const syncMessage = document.querySelector("#sync-dialog-message");

let cloud = null;
let cloudUser = null;
let syncInFlight = false;
let draggedPlanId = null;
let focusTarget = null;
let checklistEditing = false;

const DEFAULT_DAILY_CHECKLIST = [
  "6:30起床", "23:00睡觉", "每日一物", "每日一处", "晨间洒扫", "美丽大业", "管理手机", "午睡小于30分",
  "次日早饭", "学习两小时", "经营策略", "每日精进", "每日健身", "喝水", "心情美丽", "亲情沟通"
];

function id() {
  return crypto.randomUUID ? crypto.randomUUID() : `wb-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function now() { return new Date().toISOString(); }
function localDate(date = new Date()) {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}
function datetimeLocal(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}
function escapeHtml(value = "") {
  return String(value).replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#039;", '"': "&quot;" })[character]);
}
function escapeAttr(value = "") { return escapeHtml(value); }
function stamp(value) { return value ? new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value)) : "刚刚"; }

function blankState() {
  return { version: 1, active: "plans", deviceId: id(), items: [], queuedIds: [] };
}
function loadState() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (stored?.version === 1 && Array.isArray(stored.items)) {
      return { ...blankState(), ...stored, deviceId: stored.deviceId || id(), queuedIds: stored.queuedIds || [] };
    }
  } catch (_) { /* Storage can be unavailable in restricted browser modes. */ }
  return blankState();
}
let state = loadState();

function persist() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) { /* keep in-memory editing if quota is full */ }
}
function queue(idToQueue) {
  if (!state.queuedIds.includes(idToQueue)) state.queuedIds.push(idToQueue);
}
function itemById(itemId) { return state.items.find((item) => item.id === itemId); }
function visible(kind) { return state.items.filter((item) => item.kind === kind && !item.deleted); }
function touch(item) { item.updatedAt = now(); queue(item.id); persist(); }

function createItem(kind, fields) {
  const item = { id: id(), kind, updatedAt: now(), deleted: false, ...fields };
  state.items.push(item);
  queue(item.id);
  persist();
  return item;
}
function updateItem(itemId, patch) {
  const item = itemById(itemId);
  if (!item || item.deleted) return;
  Object.assign(item, patch);
  touch(item);
}
function removeItem(itemId) {
  const item = itemById(itemId);
  if (!item || item.deleted) return;
  item.deleted = true; // Keep a tombstone so deletes also propagate to another device.
  touch(item);
  render();
}

function svgIcon(icon) { return `<svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true">${iconPaths[icon]}</svg>`; }
function renderNav() {
  nav.innerHTML = MODULES.map((module) => `
    <button class="nav-item ${state.active === module.id ? "active" : ""}" type="button" data-module="${module.id}">
      ${svgIcon(module.icon)}<span>${module.title}</span>
    </button>`).join("");
}
function pageHeader(module) {
  const action = module.action ? `<button class="primary-button" type="button" data-action="create" data-kind="${module.id}">${module.action}</button>` : "";
  return `<div class="page-header"><div><h1>${module.title}</h1>${module.id === "plans" ? '<p class="page-subtitle">把今天的重要事项逐一完成</p>' : ""}</div>${action}</div>`;
}
function empty(title, text) {
  return `<div class="empty-state"><div class="empty-icon"></div><p class="empty-title">${title}</p><p class="empty-text">${text}</p></div>`;
}

function renderPlans() {
  const plans = visible("plan").sort((a, b) => a.order - b.order || a.updatedAt.localeCompare(b.updatedAt));
  const cards = plans.length ? `<div class="plan-list">${plans.map((plan) => `
    <article class="card plan-card" draggable="true" data-plan-id="${plan.id}">
      <input class="checkbox" type="checkbox" data-action="toggle-plan" data-id="${plan.id}" aria-label="完成计划" ${plan.completed ? "checked" : ""}>
      <input class="task-input ${plan.completed ? "done" : ""}" data-bind="text" data-id="${plan.id}" value="${escapeAttr(plan.text)}" placeholder="输入计划内容" aria-label="计划内容">
      <input class="date-input" type="datetime-local" data-bind="due" data-id="${plan.id}" value="${datetimeLocal(plan.due)}" aria-label="截止时间">
      <button class="delete-button" type="button" data-action="delete" data-id="${plan.id}" aria-label="删除计划"></button>
    </article>`).join("")}</div>` : empty("还没有计划", "点击右上角新增计划，开始安排今天。");
  const done = plans.filter((plan) => plan.completed).length;
  return `${pageHeader(MODULES[0])}${cards}<div class="stats-bar"><span>总任务数 <strong>${plans.length}</strong></span><span>已完成 <strong>${done}</strong></span></div>`;
}

function validDate(value) { return /^\d{4}-\d{2}-\d{2}$/.test(value || ""); }
function selectedChecklistDate() { return validDate(state.checklistDate) ? state.checklistDate : localDate(); }
function checklistItems() { return visible("checklist").sort((a, b) => (a.order || 0) - (b.order || 0)); }

function ensureDailyChecklist() {
  if (state.checklistInitialized) return;
  const current = now();
  const existingHabits = visible("habit");
  // Preserve data created in the previous card-style version as custom checklist rows.
  existingHabits.forEach((item, index) => {
    item.kind = "checklist";
    item.order = DEFAULT_DAILY_CHECKLIST.length + index;
    item.updatedAt = current;
    queue(item.id);
  });
  const existingNames = new Set(existingHabits.map((item) => item.name));
  DEFAULT_DAILY_CHECKLIST.forEach((name, order) => {
    if (existingNames.has(name)) return;
    const item = { id: id(), kind: "checklist", name, checkins: [], order, updatedAt: current, deleted: false };
    state.items.push(item);
    queue(item.id);
  });
  state.checklistInitialized = true;
  state.checklistDate = selectedChecklistDate();
  persist();
}

function formatCheckDate(value) {
  return new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long", day: "numeric", weekday: "short" }).format(new Date(`${value}T12:00:00`));
}
function shiftChecklistDate(days) {
  const date = new Date(`${selectedChecklistDate()}T12:00:00`);
  date.setDate(date.getDate() + days);
  state.checklistDate = localDate(date);
  persist();
  render();
}
function selectChecklistDate(value) {
  if (!validDate(value)) return;
  state.checklistDate = value;
  persist();
  render();
}
function checkedOn(item, date) { return (item.checkins || []).includes(date); }
function toggleChecklistItem(itemId) {
  const item = itemById(itemId);
  if (!item || item.deleted) return;
  const date = selectedChecklistDate();
  const checkins = new Set(item.checkins || []);
  checkins.has(date) ? checkins.delete(date) : checkins.add(date);
  updateItem(itemId, { checkins: [...checkins].sort() });
  render();
  scheduleSync();
}
function renderHabits() {
  ensureDailyChecklist();
  const date = selectedChecklistDate();
  const items = checklistItems();
  const completed = items.filter((item) => checkedOn(item, date)).length;
  const historyNote = date === localDate() ? "" : '<p class="history-note">查看历史日期打卡记录</p>';
  const rows = items.map((item) => {
    const completedClass = checkedOn(item, date) ? "checked" : "";
    const body = checklistEditing
      ? `<input class="checklist-name-input" data-bind="name" data-id="${item.id}" value="${escapeAttr(item.name)}" aria-label="打卡条目名称"><button class="delete-button" type="button" data-action="delete" data-id="${item.id}" aria-label="删除 ${escapeAttr(item.name)}"></button>`
      : `<span class="checklist-label">${escapeHtml(item.name)}</span>`;
    return `<article class="checklist-row ${checklistEditing ? "editing" : ""}"><button class="check-circle ${completedClass}" type="button" data-action="toggle-checklist" data-id="${item.id}" aria-pressed="${checkedOn(item, date)}" aria-label="${checkedOn(item, date) ? "取消" : "完成"}：${escapeAttr(item.name)}">${checkedOn(item, date) ? "✓" : ""}</button>${body}</article>`;
  }).join("");
  const editControls = checklistEditing ? '<button class="secondary-button checklist-add" type="button" data-action="add-checklist-item">+ 新增打卡条目</button><p class="checklist-edit-note">名称、增加和删除都会自动保存；退出编辑后仅保留每日勾选操作。</p>' : "";
  return `<div class="checkin-header"><div><h1>每日打卡</h1>${historyNote}</div><div class="checkin-header-actions"><div class="date-toolbar"><button class="date-nav-button" type="button" data-action="shift-checklist-date" data-offset="-1" aria-label="前一天">‹</button><input class="check-date-input" type="date" data-action="pick-checklist-date" value="${date}" aria-label="选择打卡日期"><button class="date-nav-button" type="button" data-action="shift-checklist-date" data-offset="1" aria-label="后一天">›</button><button class="text-button today-button" type="button" data-action="today-checklist">回到今日</button></div><button class="secondary-button" type="button" data-action="edit-checklist">${checklistEditing ? "完成编辑" : "编辑清单"}</button></div></div><p class="date-readable">${formatCheckDate(date)}</p><div class="checklist-summary"><span>${date === localDate() ? "今日清单" : "历史清单"}</span><span>已完成 ${completed} / ${items.length}</span></div><section class="checklist-list" aria-label="${formatCheckDate(date)} 打卡清单">${rows}</section>${editControls}`;
}

const reviewFields = {
  work: [
    ["completedWork", "今日完成工作", "textarea", "记录完成的关键工作…"],
    ["problems", "遇到的问题", "textarea", "记录阻碍与疑问…"],
    ["improvements", "改进方案", "textarea", "下一步如何优化…"],
    ["tomorrowPlan", "明日工作计划", "textarea", "写下明天最重要的事项…"]
  ],
  life: [
    ["happyThings", "今日开心小事", "textarea", "记录一个让你开心的瞬间…"],
    ["spending", "消费情况", "input", "例如：午餐 ¥35"],
    ["routine", "作息记录", "input", "例如：23:00 入睡，07:00 起床"],
    ["reflection", "自我反思&目标", "textarea", "今天的感受与明天的小目标…"]
  ]
};
function reviewCard(record, kind) {
  const sections = reviewFields[kind].map(([key, label, type, placeholder]) => {
    const value = escapeHtml(record[key] || "");
    const input = type === "textarea"
      ? `<textarea class="review-textarea" data-bind="${key}" data-id="${record.id}" placeholder="${placeholder}" aria-label="${label}">${value}</textarea>`
      : `<input class="text-input review-single" data-bind="${key}" data-id="${record.id}" value="${escapeAttr(record[key] || "")}" placeholder="${placeholder}" aria-label="${label}">`;
    return `<section class="review-section"><label class="review-label">${label}</label>${input}</section>`;
  }).join("");
  return `<article class="card review-card"><div class="review-card-top"><input type="date" class="review-date" data-bind="date" data-id="${record.id}" value="${escapeAttr(record.date)}" aria-label="复盘日期"><button class="delete-button" type="button" data-action="delete" data-id="${record.id}" aria-label="删除复盘"></button></div>${sections}</article>`;
}
function renderReviews(kind) {
  const records = visible(kind).sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.updatedAt.localeCompare(a.updatedAt));
  const title = kind === "work" ? "还没有工作复盘" : "还没有生活复盘";
  const text = kind === "work" ? "用几分钟整理今天，明天会更清晰。" : "把日常留存下来，慢慢看见自己的变化。";
  return `${pageHeader(MODULES.find((module) => module.id === kind))}${records.length ? `<div class="review-list">${records.map((record) => reviewCard(record, kind)).join("")}</div>` : empty(title, text)}`;
}

function renderMemos() {
  const memos = visible("memo").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const content = memos.length ? `<div class="memo-grid">${memos.map((memo) => `<article class="card memo-card"><div class="memo-card-top"><input class="memo-title" data-bind="title" data-id="${memo.id}" value="${escapeAttr(memo.title)}" placeholder="备忘录标题" aria-label="备忘录标题"><button class="delete-button" type="button" data-action="delete" data-id="${memo.id}" aria-label="删除备忘录"></button></div><textarea class="memo-body" data-bind="body" data-id="${memo.id}" placeholder="记录此刻的想法…" aria-label="备忘录正文">${escapeHtml(memo.body)}</textarea><small class="memo-time">更新于 ${stamp(memo.updatedAt)}</small></article>`).join("")}</div>` : empty("还没有备忘录", "收集灵感、待办和随手记录。");
  return `${pageHeader(MODULES[4])}${content}`;
}

function render() {
  renderNav();
  const body = { plans: renderPlans, habits: renderHabits, work: () => renderReviews("work"), life: () => renderReviews("life"), memos: renderMemos }[state.active]();
  app.classList.remove("page");
  // Restart the intentionally short page transition without affecting the shell.
  void app.offsetWidth;
  app.classList.add("page");
  app.innerHTML = body;
  if (focusTarget) {
    const target = focusTarget;
    focusTarget = null;
    requestAnimationFrame(() => app.querySelector(`[data-id="${target.id}"][data-bind="${target.bind}"]`)?.focus());
  }
}

function createFromModule(moduleId) {
  let created;
  if (moduleId === "plans") {
    const orders = visible("plan").map((item) => item.order || 0);
    created = createItem("plan", { text: "", due: "", completed: false, order: Math.max(-1, ...orders) + 1 });
    focusTarget = { id: created.id, bind: "text" };
  }
  if (moduleId === "work") {
    created = createItem("work", { date: localDate(), completedWork: "", problems: "", improvements: "", tomorrowPlan: "" });
    focusTarget = { id: created.id, bind: "completedWork" };
  }
  if (moduleId === "life") {
    created = createItem("life", { date: localDate(), happyThings: "", spending: "", routine: "", reflection: "" });
    focusTarget = { id: created.id, bind: "happyThings" };
  }
  if (moduleId === "memos") {
    created = createItem("memo", { title: "", body: "" });
    focusTarget = { id: created.id, bind: "title" };
  }
  render();
  scheduleSync();
}

function reorderPlans(targetId) {
  const plans = visible("plan").sort((a, b) => a.order - b.order);
  const from = plans.findIndex((plan) => plan.id === draggedPlanId);
  const to = plans.findIndex((plan) => plan.id === targetId);
  if (from < 0 || to < 0 || from === to) return;
  const [moved] = plans.splice(from, 1);
  plans.splice(to, 0, moved);
  plans.forEach((plan, order) => {
    if (plan.order !== order) {
      plan.order = order;
      plan.updatedAt = now();
      queue(plan.id);
    }
  });
  persist();
  render();
  scheduleSync();
}

function openSidebar(open) {
  sidebar.classList.toggle("open", open);
  overlay.classList.toggle("open", open);
}
function setActive(moduleId) {
  if (!MODULES.some((module) => module.id === moduleId)) return;
  state.active = moduleId;
  persist();
  openSidebar(false);
  render();
}

// Local interactions are delegated so rebuilt card lists always save instantly.
nav.addEventListener("click", (event) => {
  const button = event.target.closest("[data-module]");
  if (button) setActive(button.dataset.module);
});
app.addEventListener("input", (event) => {
  const input = event.target;
  if (!input.matches("[data-bind][data-id]")) return;
  updateItem(input.dataset.id, { [input.dataset.bind]: input.value });
  if (input.dataset.bind === "text") input.classList.toggle("done", Boolean(itemById(input.dataset.id)?.completed));
  if (input.closest(".memo-card")) input.closest(".memo-card").querySelector(".memo-time").textContent = `更新于 ${stamp(now())}`;
  scheduleSync();
});
app.addEventListener("change", (event) => {
  const input = event.target;
  if (input.matches('[data-action="pick-checklist-date"]')) {
    selectChecklistDate(input.value);
    return;
  }
  if (input.matches("[data-bind=" + '"due"' + "][data-id]")) {
    updateItem(input.dataset.id, { due: input.value ? new Date(input.value).toISOString() : "" });
    scheduleSync();
  }
  if (input.matches('[data-action="toggle-plan"]')) {
    updateItem(input.dataset.id, { completed: input.checked });
    render();
    scheduleSync();
  }
});
app.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  if (button.dataset.action === "toggle-checklist") { toggleChecklistItem(button.dataset.id); return; }
  if (button.dataset.action === "edit-checklist") { checklistEditing = !checklistEditing; render(); return; }
  if (button.dataset.action === "add-checklist-item") {
    const orders = checklistItems().map((item) => item.order || 0);
    const item = createItem("checklist", { name: "新的打卡条目", checkins: [], order: Math.max(-1, ...orders) + 1 });
    focusTarget = { id: item.id, bind: "name" };
    render();
    scheduleSync();
    return;
  }
  if (button.dataset.action === "shift-checklist-date") { shiftChecklistDate(Number(button.dataset.offset)); return; }
  if (button.dataset.action === "today-checklist") { selectChecklistDate(localDate()); return; }
  if (button.dataset.action === "create") createFromModule(button.dataset.kind);
  if (button.dataset.action === "delete") { removeItem(button.dataset.id); scheduleSync(); }
});
app.addEventListener("dragstart", (event) => {
  const card = event.target.closest("[data-plan-id]");
  if (!card) return;
  draggedPlanId = card.dataset.planId;
  card.classList.add("dragging");
  event.dataTransfer.effectAllowed = "move";
});
app.addEventListener("dragend", (event) => {
  event.target.closest("[data-plan-id]")?.classList.remove("dragging");
  draggedPlanId = null;
});
app.addEventListener("dragover", (event) => { if (event.target.closest("[data-plan-id]")) event.preventDefault(); });
app.addEventListener("drop", (event) => {
  const target = event.target.closest("[data-plan-id]");
  if (!target || !draggedPlanId) return;
  event.preventDefault();
  reorderPlans(target.dataset.planId);
});

document.querySelector("#menu-button").addEventListener("click", () => openSidebar(true));
overlay.addEventListener("click", () => openSidebar(false));

function cloudConfigured() { return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY); }
function updateSyncStatus(message) {
  const online = Boolean(cloud && cloudUser && navigator.onLine);
  syncStatusButton.classList.toggle("online", online);
  syncTitle.textContent = online ? "云端已连接" : "离线本地";
  syncDetail.textContent = online ? "数据自动同步" : cloudConfigured() && navigator.onLine ? "等待云端登录" : "仅本地保存";
  if (message) syncMessage.textContent = message;
}
function showSyncDialog() {
  updateSyncStatus();
  if (!syncDialog.open) syncDialog.showModal();
}
syncStatusButton.addEventListener("click", showSyncDialog);
document.querySelector("#sync-email-button").addEventListener("click", async () => {
  if (!cloudConfigured()) {
    updateSyncStatus("尚未配置 Supabase。请先在 config.js 填写 Project URL 与 anon public key，然后重新部署或刷新页面。");
    return;
  }
  if (!syncEmail.validity.valid) { syncEmail.focus(); syncEmail.reportValidity(); return; }
  const button = document.querySelector("#sync-email-button");
  button.disabled = true;
  button.textContent = "正在发送…";
  const { error } = await cloud.auth.signInWithOtp({ email: syncEmail.value.trim(), options: { emailRedirectTo: window.location.href } });
  button.disabled = false;
  button.textContent = "发送登录链接";
  updateSyncStatus(error ? `发送失败：${error.message}` : "登录链接已发送到邮箱。请在同一设备打开链接，返回后会自动开始同步。");
});
document.querySelector("#sync-now-button").addEventListener("click", () => synchronize(true));
document.querySelector("#sign-out-button").addEventListener("click", async () => {
  if (!cloud) return;
  await cloud.auth.signOut();
  cloudUser = null;
  updateSyncStatus("已退出云端账号。本机数据仍完整保留。");
});

function newest(localItem, remoteItem) {
  return new Date(localItem.updatedAt || 0).getTime() >= new Date(remoteItem.updatedAt || 0).getTime() ? localItem : remoteItem;
}
function mergeItem(localItem, remoteItem) {
  if (!localItem) return remoteItem;
  if (!remoteItem) return localItem;
  const winner = newest(localItem, remoteItem);
  if (["habit", "checklist"].includes(localItem.kind) && localItem.kind === remoteItem.kind && !localItem.deleted && !remoteItem.deleted) {
    // Check-in dates are additive: different offline days never discard each other.
    return { ...winner, checkins: [...new Set([...(localItem.checkins || []), ...(remoteItem.checkins || [])])].sort() };
  }
  return winner; // Other records use a clear, deterministic last-write-wins rule.
}
async function initializeCloud() {
  if (!cloudConfigured()) { updateSyncStatus(); return; }
  try {
    const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
    cloud = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    const { data } = await cloud.auth.getSession();
    cloudUser = data.session?.user || null;
    cloud.auth.onAuthStateChange((_event, session) => {
      cloudUser = session?.user || null;
      updateSyncStatus();
      if (cloudUser && navigator.onLine) scheduleSync();
    });
    updateSyncStatus();
    if (cloudUser && navigator.onLine) scheduleSync();
  } catch (error) {
    updateSyncStatus("无法连接云端服务，已继续使用本地保存。");
    console.warn("WorkBuddy cloud setup failed", error);
  }
}

function rowToItem(row) {
  const data = row.data || {};
  return { ...data, id: row.id, updatedAt: data.updatedAt || row.updated_at || now(), deleted: Boolean(row.deleted ?? data.deleted) };
}
async function synchronize(manual = false) {
  if (syncInFlight) return;
  if (!cloudConfigured() || !cloud || !cloudUser || !navigator.onLine) {
    if (manual) updateSyncStatus(cloudConfigured() ? "请先通过邮箱登录，或检查网络后重试。" : "请先在 config.js 填写 Supabase 配置。");
    return;
  }
  syncInFlight = true;
  if (manual) updateSyncStatus("正在合并本机与云端数据…");
  try {
    // Pull before push. This prevents an older offline copy from overwriting data just changed elsewhere.
    const { data: remoteRows, error: pullError } = await cloud.from(SUPABASE_TABLE).select("id,data,updated_at,deleted");
    if (pullError) throw pullError;
    const remote = new Map((remoteRows || []).map((row) => [row.id, rowToItem(row)]));
    const ids = new Set([...state.items.map((item) => item.id), ...remote.keys()]);
    const mergeWinners = [];
    const idsToPush = new Set();
    for (const itemId of ids) {
      const local = itemById(itemId);
      const remoteItem = remote.get(itemId);
      const merged = mergeItem(local, remoteItem);
      if (!merged) continue;
      mergeWinners.push(merged);
      if (!remoteItem) {
        idsToPush.add(itemId);
      } else if (new Date(merged.updatedAt).getTime() > new Date(remoteItem.updatedAt).getTime()) {
        idsToPush.add(itemId);
      } else if (["habit", "checklist"].includes(merged.kind)) {
        // A union of habit dates can be newer in content even when the field timestamp ties.
        const mergedDates = JSON.stringify(merged.checkins || []);
        const remoteDates = JSON.stringify(remoteItem.checkins || []);
        if (mergedDates !== remoteDates) idsToPush.add(itemId);
      }
    }
    state.items = mergeWinners;
    const rows = [...idsToPush].map((itemId) => itemById(itemId)).filter(Boolean).map((item) => ({
      id: item.id, user_id: cloudUser.id, type: item.kind, data: item, deleted: Boolean(item.deleted), updated_at: item.updatedAt, device_id: state.deviceId
    }));
    if (rows.length) {
      const { error: pushError } = await cloud.from(SUPABASE_TABLE).upsert(rows, { onConflict: "id" });
      if (pushError) throw pushError;
    }
    state.queuedIds = [];
    persist();
    updateSyncStatus(manual ? "同步完成。此账号下的设备将自动合并数据。" : undefined);
  } catch (error) {
    updateSyncStatus(`云端同步暂不可用：${error.message || "请稍后重试"}`);
    console.warn("WorkBuddy sync failed", error);
  } finally {
    syncInFlight = false;
  }
}
let syncTimer;
function scheduleSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => synchronize(false), 750);
}
window.addEventListener("online", () => { updateSyncStatus(); scheduleSync(); });
window.addEventListener("offline", () => updateSyncStatus());

if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js").catch(() => {}));
try {
  render();
  initializeCloud();
} catch (error) {
  // A visible fallback is preferable to an empty page if an unusual browser extension breaks startup.
  console.error("WorkBuddy startup failed", error);
  app.innerHTML = '<div class="loading-state"><strong>页面未能完成加载</strong><span>请刷新页面；若从本地文件打开仍有问题，请使用 README 中的本地预览方式。</span></div>';
}
