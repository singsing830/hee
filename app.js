const {
  SUPABASE_ANON_KEY = "",
  SUPABASE_PUBLISHABLE_KEY = "",
  SUPABASE_TABLE = "workbuddy_items",
  SUPABASE_URL = ""
} = window.LIFE_CONFIG || window.WORKBUDDY_CONFIG || {};
const SUPABASE_KEY = SUPABASE_PUBLISHABLE_KEY || SUPABASE_ANON_KEY;

/* Life keeps a complete local copy first. Cloud sync is optional and never
   blocks editing, so the app remains usable in private browsing / poor networks. */
const STORAGE_KEY = "workbuddy-h-state-v1";
const MODULES = [
  { id: "dashboard", title: "首页", icon: "home" },
  { id: "plans", title: "每日计划", action: "新增计划", icon: "plan" },
  { id: "habits", title: "每日打卡", icon: "habit" },
  { id: "work", title: "工作复盘", action: "新建复盘", icon: "work" },
  { id: "life", title: "生活复盘", action: "新建复盘", icon: "life" },
  { id: "memos", title: "备忘录", action: "新建备忘录", icon: "memo" },
  { id: "quotes", title: "佳句摘录", action: "新建摘录卡片", icon: "quote" }
];
const MODULE_DESCRIPTIONS = {
  plans: "把重要的事情放在眼前，轻松安排今天",
  habits: "一日一记，让好习惯自然发生",
  work: "整理经验，也为明天留出清晰方向",
  life: "保存日常感受，看见生活的细小变化",
  memos: "随手收好灵感、提醒与临时想法",
  quotes: "收藏值得反复阅读的句子"
};

const iconPaths = {
  home: '<path d="m4 11 8-7 8 7v9h-6v-6h-4v6H4z"/>',
  plan: '<path d="M9 5h10v15H5V5h4Zm0-2v4m6-4v4M8 11h8m-8 4h5"/>',
  habit: '<circle cx="12" cy="12" r="8"/><path d="m8.7 12 2.2 2.2 4.5-4.6"/>',
  work: '<rect x="4" y="7" width="16" height="12" rx="1"/><path d="M9 7V5h6v2m-11 5h16"/>',
  life: '<path d="M12 20s-7-4.2-7-10.1A3.8 3.8 0 0 1 12 7.7a3.8 3.8 0 0 1 7 2.2C19 15.8 12 20 12 20Z"/>',
  memo: '<path d="M6 4h9l3 3v13H6z"/><path d="M15 4v4h4M9 12h6m-6 4h5"/>',
  quote: '<path d="M7 8h4v5H8v3h3m2-8h4v5h-3v3h3"/>'
};

const app = document.querySelector("#app");
const nav = document.querySelector("#nav-list");
const appShell = document.querySelector(".app-shell");
const sidebar = document.querySelector("#sidebar");
const overlay = document.querySelector("#overlay");
const syncDialog = document.querySelector("#sync-dialog");
const syncEmail = document.querySelector("#sync-email");
const syncOtp = document.querySelector("#sync-otp");
const syncMagicLink = document.querySelector("#sync-magic-link");
const syncTitle = document.querySelector("#sync-title");
const syncDetail = document.querySelector("#sync-detail");
const syncStatusButton = document.querySelector("#sync-status");
const syncMessage = document.querySelector("#sync-dialog-message");
const deleteConfirmDialog = document.querySelector("#delete-confirm-dialog");
const deleteConfirmMessage = document.querySelector("#delete-confirm-message");
const importConfirmDialog = document.querySelector("#import-confirm-dialog");
const importConfirmMessage = document.querySelector("#import-confirm-message");
const backupFileInput = document.querySelector("#backup-file-input");
const searchDialog = document.querySelector("#search-dialog");
const searchInput = document.querySelector("#global-search-input");
const searchResults = document.querySelector("#global-search-results");
const searchCount = document.querySelector("#global-search-count");

let cloud = null;
let cloudUser = null;
let syncInFlight = false;
let draggedPlanId = null;
let focusTarget = null;
let checklistEditing = false;
let quoteSearch = "";
let quoteTagFilter = "";
let pendingDeleteId = null;
let pendingImportItems = null;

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
  return { version: 1, dashboardVersion: 1, active: "dashboard", deviceId: id(), items: [], queuedIds: [] };
}
function loadState() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (stored?.version === 1 && Array.isArray(stored.items)) {
      const migrated = { ...blankState(), ...stored, deviceId: stored.deviceId || id(), queuedIds: stored.queuedIds || [] };
      if (!stored.dashboardVersion) {
        migrated.dashboardVersion = 1;
        migrated.active = "dashboard";
      }
      return migrated;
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
function moduleById(moduleId) { return MODULES.find((module) => module.id === moduleId); }
function renderNav() {
  nav.innerHTML = MODULES.map((module) => `
    <button class="nav-item module-${module.id} ${state.active === module.id ? "active" : ""}" type="button" data-module="${module.id}">
      ${svgIcon(module.icon)}<span>${module.title}</span>
    </button>`).join("");
}
function moduleHeading(module) {
  const description = MODULE_DESCRIPTIONS[module.id] || "";
  return `<div class="module-heading"><span class="module-heading-icon">${svgIcon(module.icon)}</span><div><h1>${module.title}</h1>${description ? `<p>${description}</p>` : ""}</div></div>`;
}
function pageHeader(module) {
  const action = module.action ? `<button class="primary-button" type="button" data-action="create" data-kind="${module.id}">${module.action}</button>` : "";
  return `<div class="page-header module-page-header module-${module.id}">${moduleHeading(module)}${action}</div>`;
}
function empty(title, text) {
  return `<div class="empty-state"><div class="empty-icon"></div><p class="empty-title">${title}</p><p class="empty-text">${text}</p></div>`;
}

function dashboardGreeting() {
  const hour = new Date().getHours();
  if (hour < 6) return "夜深了";
  if (hour < 11) return "早上好";
  if (hour < 14) return "中午好";
  if (hour < 18) return "下午好";
  return "晚上好";
}
function dashboardDate() {
  const today = new Date();
  const date = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" })
    .format(today)
    .replace(/\//g, ".");
  const weekday = new Intl.DateTimeFormat("zh-CN", { weekday: "short" }).format(today);
  return { date, weekday };
}
function dashboardTime() {
  return new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
}
function renderDashboard() {
  ensureDailyChecklist();
  const plans = visible("plan").sort((a, b) => a.order - b.order);
  const openPlans = plans.filter((plan) => !plan.completed);
  const checkItems = checklistItems();
  const checkedToday = checkItems.filter((item) => checkedOn(item, localDate())).length;
  const quotes = visible("quote").sort((a, b) => (b.createdAt || b.updatedAt).localeCompare(a.createdAt || a.updatedAt));
  const featuredQuote = quotes.find((item) => item.quote?.trim());
  const quickModules = ["plans", "habits", "work", "life", "memos", "quotes"];
  const quickLinks = quickModules.map((moduleId) => {
    const module = moduleById(moduleId);
    return `<button class="dashboard-quick-link module-${module.id}" type="button" data-action="open-module" data-module="${module.id}">${svgIcon(module.icon)}<span>${module.title}</span><small>打开</small></button>`;
  }).join("");
  const quoteText = featuredQuote?.quote || "把每一个普通的今天，过成扎实而明亮的一天。";
  const calendar = dashboardDate();
  return `
    <div class="dashboard-topbar">
      <div class="dashboard-heading-copy">
        <p class="dashboard-kicker">LIFE</p>
        <h1>我的工作台</h1>
        <p>在一处安放计划，也安放生活。</p>
      </div>
      <div class="dashboard-date-card" aria-label="${calendar.date} ${calendar.weekday} ${dashboardTime()}">
        <strong data-dashboard-time>${dashboardTime()}</strong>
        <div class="dashboard-date-meta">
          <span>${calendar.date}</span>
          <small>${calendar.weekday}</small>
        </div>
      </div>
    </div>
    <section class="dashboard-hero">
      <div class="dashboard-hero-copy">
        <p>${dashboardGreeting()}</p>
        <h2>今天也稳稳向前。</h2>
        <span>不必匆忙，把重要的事一件一件做好。</span>
        <button class="dashboard-hero-button" type="button" data-action="open-module" data-module="plans">开始今日计划</button>
      </div>
      <div class="dashboard-plant" aria-hidden="true"></div>
    </section>
    <div class="dashboard-stats">
      <button type="button" data-action="open-module" data-module="plans">
        <span>待办剩余</span><strong>${openPlans.length}</strong><small>共 ${plans.length} 项计划</small>
      </button>
      <button type="button" data-action="open-module" data-module="habits">
        <span>今日打卡</span><strong>${checkedToday}<i> / ${checkItems.length}</i></strong><small>保持自己的节奏</small>
      </button>
    </div>
    <div class="dashboard-content-grid">
      <section class="dashboard-panel dashboard-quote-panel">
        <div class="dashboard-panel-heading">
          <div><span>每日一句</span><h3>给今天一点温柔的力量</h3></div>
          <button class="text-button" type="button" data-action="open-module" data-module="quotes">查看摘录</button>
        </div>
        <blockquote>“${escapeHtml(quoteText)}”</blockquote>
      </section>
    </div>
    <section class="dashboard-shortcuts">
      <div class="dashboard-section-title"><span>快速开始</span><small>常用模块，一步到达</small></div>
      <div class="dashboard-quick-grid">${quickLinks}</div>
    </section>`;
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
  return `${pageHeader(moduleById("plans"))}${cards}<div class="stats-bar"><span>总任务数 <strong>${plans.length}</strong></span><span>已完成 <strong>${done}</strong></span></div>`;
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
  return `<div class="checkin-header module-page-header module-habits"><div>${moduleHeading(moduleById("habits"))}${historyNote}</div><div class="checkin-header-actions"><div class="date-toolbar"><button class="date-nav-button" type="button" data-action="shift-checklist-date" data-offset="-1" aria-label="前一天">‹</button><input class="check-date-input" type="date" data-action="pick-checklist-date" value="${date}" aria-label="选择打卡日期"><button class="date-nav-button" type="button" data-action="shift-checklist-date" data-offset="1" aria-label="后一天">›</button><button class="text-button today-button" type="button" data-action="today-checklist">回到今日</button></div><button class="secondary-button" type="button" data-action="edit-checklist">${checklistEditing ? "完成编辑" : "编辑清单"}</button></div></div><p class="date-readable">${formatCheckDate(date)}</p><div class="checklist-summary"><span>${date === localDate() ? "今日清单" : "历史清单"}</span><span>已完成 ${completed} / ${items.length}</span></div><section class="checklist-list" aria-label="${formatCheckDate(date)} 打卡清单">${rows}</section>${editControls}`;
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
  return `${pageHeader(moduleById("memos"))}${content}`;
}

function normalizeSearch(value = "") { return String(value).trim().toLocaleLowerCase(); }
function compactSearchText(values) {
  return values.flat().filter((value) => value !== undefined && value !== null && String(value).trim()).join(" · ").replace(/\s+/g, " ").trim();
}
function globalSearchEntries() {
  return state.items.filter((item) => !item.deleted).map((item) => {
    let moduleId = "";
    let title = "";
    let details = "";
    if (item.kind === "plan") {
      moduleId = "plans";
      title = item.text || "未命名计划";
      details = compactSearchText([item.completed ? "已完成" : "待完成", item.due ? stamp(item.due) : ""]);
    } else if (["checklist", "habit"].includes(item.kind)) {
      moduleId = "habits";
      title = item.name || "未命名打卡条目";
      details = `${(item.checkins || []).length} 条打卡记录`;
    } else if (item.kind === "work") {
      moduleId = "work";
      title = `${item.date || "未填写日期"} · 工作复盘`;
      details = compactSearchText([item.completedWork, item.problems, item.improvements, item.tomorrowPlan]);
    } else if (item.kind === "life") {
      moduleId = "life";
      title = `${item.date || "未填写日期"} · 生活复盘`;
      details = compactSearchText([item.happyThings, item.reflection]);
    } else if (item.kind === "memo") {
      moduleId = "memos";
      title = item.title || "无标题备忘录";
      details = compactSearchText([item.body]);
    } else if (item.kind === "quote") {
      moduleId = "quotes";
      title = item.quote || "未填写摘录";
      details = compactSearchText([item.source, quoteTags(item), item.reflection, item.date]);
    }
    if (!moduleId) return null;
    const module = moduleById(moduleId);
    return { id: item.id, moduleId, moduleTitle: module.title, icon: module.icon, title, details };
  }).filter(Boolean);
}
function renderGlobalSearch(query = "") {
  const normalized = normalizeSearch(query);
  if (!normalized) {
    searchCount.textContent = "输入关键词开始搜索";
    searchResults.innerHTML = '<div class="search-welcome"><span class="search-welcome-icon" aria-hidden="true"></span><strong>搜索 Life 中的所有记录</strong><p>计划、打卡、工作复盘、生活复盘、备忘录和佳句都可以快速找到。</p></div>';
    return;
  }
  const terms = normalized.split(/\s+/).filter(Boolean);
  const matches = globalSearchEntries().filter((entry) => {
    const searchable = normalizeSearch(`${entry.moduleTitle} ${entry.title} ${entry.details}`);
    return terms.every((term) => searchable.includes(term));
  }).slice(0, 50);
  searchCount.textContent = matches.length ? `找到 ${matches.length} 条相关记录` : "没有找到相关记录";
  searchResults.innerHTML = matches.length ? matches.map((entry) => `
    <button class="global-search-result module-${entry.moduleId}" type="button" data-search-module="${entry.moduleId}" data-search-id="${entry.id}">
      <span class="search-result-icon">${svgIcon(entry.icon)}</span>
      <span class="search-result-copy"><strong>${escapeHtml(entry.title)}</strong><small>${escapeHtml((entry.details || "点击打开对应模块").slice(0, 110))}</small></span>
      <em>${entry.moduleTitle}</em>
    </button>`).join("") : '<div class="search-empty"><strong>没有匹配内容</strong><p>换一个关键词，或尝试搜索日期、标签和正文。</p></div>';
}
function showGlobalSearch() {
  if (syncDialog.open) syncDialog.close();
  searchInput.value = "";
  renderGlobalSearch();
  if (!searchDialog.open) searchDialog.showModal();
  requestAnimationFrame(() => searchInput.focus());
}
function revealSearchTarget(itemId) {
  requestAnimationFrame(() => {
    const field = [...app.querySelectorAll("[data-id]")].find((element) => element.dataset.id === itemId);
    const target = field?.closest(".card, .checklist-row") || field;
    if (!target) return;
    target.classList.add("search-target");
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => target.classList.remove("search-target"), 1800);
  });
}
function quoteTags(item) { return Array.isArray(item.tags) ? item.tags.filter(Boolean) : []; }
function renderQuoteTags(item) {
  const tags = quoteTags(item);
  return tags.length ? `<div class="quote-tag-list">${tags.map((tag) => `<button class="quote-tag" type="button" data-action="filter-quote-tag" data-tag="${escapeAttr(tag)}">${escapeHtml(tag)}</button>`).join("")}</div>` : '<p class="quote-tag-empty">用逗号分隔多个标签</p>';
}
function quoteMatches(item) {
  const searchable = [item.quote, item.source, ...quoteTags(item), item.reflection].join(" ").toLocaleLowerCase();
  return (!quoteSearch || searchable.includes(normalizeSearch(quoteSearch))) && (!quoteTagFilter || quoteTags(item).includes(quoteTagFilter));
}
function renderQuotes() {
  const quotes = visible("quote").sort((a, b) => (b.createdAt || b.updatedAt).localeCompare(a.createdAt || a.updatedAt));
  const allTags = [...new Set(quotes.flatMap(quoteTags))].sort((a, b) => a.localeCompare(b, "zh-CN"));
  const filtered = quotes.filter(quoteMatches);
  const filters = `<div class="quote-filter-bar"><button class="quote-filter ${quoteTagFilter ? "" : "active"}" type="button" data-action="clear-quote-tag">全部标签</button>${allTags.map((tag) => `<button class="quote-filter ${quoteTagFilter === tag ? "active" : ""}" type="button" data-action="filter-quote-tag" data-tag="${escapeAttr(tag)}">${escapeHtml(tag)}</button>`).join("")}</div>`;
  const cards = filtered.length ? `<div class="quote-grid">${filtered.map((item) => `<article class="card quote-card" data-quote-card><div class="quote-card-top"><span class="quote-card-label">摘录</span><div class="quote-card-actions"><button class="text-button copy-button" type="button" data-action="copy-quote" data-id="${item.id}">复制句子</button><button class="delete-button" type="button" data-action="delete" data-id="${item.id}" aria-label="删除摘录"></button></div></div><section class="quote-section quote-core"><label class="review-label">摘录句子</label><textarea class="quote-textarea" data-bind="quote" data-id="${item.id}" placeholder="记录让你停下来的句子…" aria-label="摘录句子">${escapeHtml(item.quote)}</textarea></section><section class="quote-section"><label class="review-label">书籍 / 出处</label><input class="text-input review-single" data-bind="source" data-id="${item.id}" value="${escapeAttr(item.source)}" placeholder="书名、作者、章节" aria-label="书籍或出处"></section><section class="quote-section"><label class="review-label">标签</label><input class="text-input review-single" data-tags="true" data-id="${item.id}" value="${escapeAttr(quoteTags(item).join("，"))}" placeholder="文学，哲学，成长" aria-label="标签，以逗号分隔">${renderQuoteTags(item)}</section><section class="quote-section"><label class="review-label">个人感悟</label><textarea class="quote-reflection" data-bind="reflection" data-id="${item.id}" placeholder="写下这句话带给你的想法…" aria-label="个人感悟">${escapeHtml(item.reflection)}</textarea></section><section class="quote-section quote-date-section"><label class="review-label">创建日期</label><input class="review-date" type="date" data-bind="date" data-id="${item.id}" value="${escapeAttr(item.date)}" aria-label="创建日期"></section></article>`).join("")}</div>` : empty(quoteSearch || quoteTagFilter ? "没有匹配的佳句" : "还没有佳句摘录", quoteSearch || quoteTagFilter ? "换个关键词或清除标签筛选试试。" : "记录一句值得反复阅读的话。");
  return `${pageHeader(moduleById("quotes"))}<div class="quote-search-row"><input class="text-input quote-search" type="search" data-quote-search="true" value="${escapeAttr(quoteSearch)}" placeholder="搜索句子、书籍或标签" aria-label="搜索佳句摘录"><span class="quote-result-count">${filtered.length} 条</span></div>${filters}${cards}`;
}

function applyQuoteSearch() {
  const query = normalizeSearch(quoteSearch);
  let count = 0;
  app.querySelectorAll("[data-quote-card]").forEach((card) => {
    const searchable = [...card.querySelectorAll("input, textarea")].map((field) => field.value).join(" ").toLocaleLowerCase();
    const matched = !query || searchable.includes(query);
    card.hidden = !matched;
    if (matched) count += 1;
  });
  const countLabel = app.querySelector(".quote-result-count");
  if (countLabel) countLabel.textContent = `${count} 条`;
}

async function copyQuote(itemId, button) {
  const content = (itemById(itemId)?.quote || "").trim();
  if (!content) return;
  try {
    if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
    await navigator.clipboard.writeText(content);
  } catch (_) {
    const temporary = document.createElement("textarea");
    temporary.value = content;
    temporary.style.position = "fixed";
    temporary.style.opacity = "0";
    document.body.append(temporary);
    temporary.select();
    document.execCommand("copy");
    temporary.remove();
  }
  const previous = button.textContent;
  button.textContent = "已复制";
  setTimeout(() => { button.textContent = previous; }, 1400);
}

function deleteConfirmationText(item) {
  const labels = {
    plan: "计划",
    checklist: "打卡条目",
    habit: "打卡项目",
    work: "工作复盘",
    life: "生活复盘",
    memo: "备忘录",
    quote: "佳句摘录"
  };
  const rawTitle = item.text || item.name || item.title || item.quote || item.date || "";
  const title = String(rawTitle).replace(/\s+/g, " ").trim();
  const excerpt = title ? `“${title.slice(0, 24)}${title.length > 24 ? "…" : ""}”` : "";
  return `确定删除${labels[item.kind] || "这条内容"}${excerpt}吗？\n删除后会同步到其他已登录设备。`;
}
function showDeleteConfirmation(itemId) {
  const item = itemById(itemId);
  if (!item) return;
  pendingDeleteId = itemId;
  deleteConfirmMessage.textContent = deleteConfirmationText(item);
  if (!deleteConfirmDialog.open) deleteConfirmDialog.showModal();
}
document.querySelector("#cancel-delete-button").addEventListener("click", () => deleteConfirmDialog.close());
document.querySelector("#confirm-delete-button").addEventListener("click", () => {
  const itemId = pendingDeleteId;
  pendingDeleteId = null;
  deleteConfirmDialog.close();
  if (!itemById(itemId)) return;
  removeItem(itemId);
  scheduleSync();
});
deleteConfirmDialog.addEventListener("close", () => { pendingDeleteId = null; });

const BACKUP_FORMAT = "life-local-backup";
const BACKUP_KINDS = new Set(["plan", "checklist", "habit", "work", "life", "memo", "quote"]);
function exportLocalBackup() {
  const backup = {
    format: BACKUP_FORMAT,
    version: 1,
    app: "Life",
    exportedAt: now(),
    data: {
      version: 1,
      dashboardVersion: state.dashboardVersion || 1,
      items: state.items
    }
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const clock = new Date().toTimeString().slice(0, 5).replace(":", "");
  link.href = url;
  link.download = `life-backup-${localDate()}-${clock}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  updateSyncStatus(`本地备份已导出，共 ${state.items.filter((item) => !item.deleted).length} 条可见内容。`);
}
function validBackupItem(item) {
  return Boolean(
    item &&
    typeof item === "object" &&
    !Array.isArray(item) &&
    typeof item.id === "string" &&
    item.id.length > 0 &&
    item.id.length <= 200 &&
    BACKUP_KINDS.has(item.kind) &&
    typeof item.updatedAt === "string" &&
    Number.isFinite(new Date(item.updatedAt).getTime())
  );
}
function parseLocalBackup(text) {
  const parsed = JSON.parse(text);
  const source = parsed?.format === BACKUP_FORMAT ? parsed.data : parsed;
  if (source?.version !== 1 || !Array.isArray(source.items)) throw new Error("这不是有效的 Life 本地备份文件");
  if (source.items.length > 10000) throw new Error("备份记录数量过多，已停止导入");
  if (!source.items.every(validBackupItem)) throw new Error("备份文件包含无效或不完整的记录");
  return source.items.map((item) => JSON.parse(JSON.stringify(item)));
}
function mergeBackupItems(importedItems) {
  const merged = new Map(state.items.map((item) => [item.id, item]));
  importedItems.forEach((imported) => {
    const current = merged.get(imported.id);
    merged.set(imported.id, current ? mergeItem(current, imported) : imported);
  });
  return [...merged.values()];
}
document.querySelector("#export-backup-button").addEventListener("click", exportLocalBackup);
document.querySelector("#import-backup-button").addEventListener("click", () => backupFileInput.click());
backupFileInput.addEventListener("change", async () => {
  const file = backupFileInput.files?.[0];
  backupFileInput.value = "";
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) {
    updateSyncStatus("备份文件超过 10MB，已停止导入。");
    return;
  }
  try {
    pendingImportItems = parseLocalBackup(await file.text());
    const merged = mergeBackupItems(pendingImportItems);
    const importedVisible = pendingImportItems.filter((item) => !item.deleted).length;
    const mergedVisible = merged.filter((item) => !item.deleted).length;
    importConfirmMessage.textContent = `备份中有 ${importedVisible} 条可见内容，安全合并后预计共有 ${mergedVisible} 条。\n同一条记录会保留更新时间较新的版本。`;
    if (syncDialog.open) syncDialog.close();
    if (!importConfirmDialog.open) importConfirmDialog.showModal();
  } catch (error) {
    pendingImportItems = null;
    updateSyncStatus(`无法导入：${error.message || "文件格式不正确"}`);
  }
});
document.querySelector("#cancel-import-button").addEventListener("click", () => {
  pendingImportItems = null;
  importConfirmDialog.close();
  showSyncDialog();
});
document.querySelector("#confirm-import-button").addEventListener("click", () => {
  const items = pendingImportItems;
  pendingImportItems = null;
  importConfirmDialog.close();
  if (!items) return;
  state.items = mergeBackupItems(items);
  items.forEach((item) => queue(item.id));
  persist();
  render();
  updateSyncStatus(`导入完成，当前共有 ${state.items.filter((item) => !item.deleted).length} 条可见内容。`);
  showSyncDialog();
  if (cloudUser && navigator.onLine) scheduleSync();
});
importConfirmDialog.addEventListener("close", () => {
  if (!importConfirmDialog.open && pendingImportItems && document.activeElement !== document.querySelector("#confirm-import-button")) {
    pendingImportItems = null;
  }
});

function render() {
  renderNav();
  const body = { dashboard: renderDashboard, plans: renderPlans, habits: renderHabits, work: () => renderReviews("work"), life: () => renderReviews("life"), memos: renderMemos, quotes: renderQuotes }[state.active]();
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
    created = createItem("life", { date: localDate(), happyThings: "", reflection: "" });
    focusTarget = { id: created.id, bind: "happyThings" };
  }
  if (moduleId === "memos") {
    created = createItem("memo", { title: "", body: "" });
    focusTarget = { id: created.id, bind: "title" };
  }
  if (moduleId === "quotes") {
    created = createItem("quote", { quote: "", source: "", tags: [], reflection: "", date: localDate(), createdAt: now() });
    focusTarget = { id: created.id, bind: "quote" };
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

function compactSidebar() {
  return window.matchMedia("(max-width: 780px)").matches;
}
function openSidebar(open) {
  if (compactSidebar()) {
    sidebar.classList.toggle("open", open);
    overlay.classList.toggle("open", open);
    overlay.setAttribute("aria-hidden", String(!open));
    document.querySelector("#menu-button").setAttribute("aria-expanded", String(open));
    return;
  }
  appShell.classList.toggle("sidebar-collapsed", !open);
}
function setActive(moduleId) {
  if (!MODULES.some((module) => module.id === moduleId)) return;
  state.active = moduleId;
  persist();
  if (compactSidebar()) openSidebar(false);
  render();
}

// Local interactions are delegated so rebuilt card lists always save instantly.
nav.addEventListener("click", (event) => {
  const button = event.target.closest("[data-module]");
  if (button) setActive(button.dataset.module);
});
app.addEventListener("input", (event) => {
  const input = event.target;
  if (input.matches("[data-quote-search]")) {
    quoteSearch = input.value;
    applyQuoteSearch();
    return;
  }
  if (input.matches("[data-tags][data-id]")) {
    const tags = [...new Set(input.value.split(/[，,]/).map((tag) => tag.trim()).filter(Boolean))];
    updateItem(input.dataset.id, { tags });
    scheduleSync();
    return;
  }
  if (!input.matches("[data-bind][data-id]")) return;
  updateItem(input.dataset.id, { [input.dataset.bind]: input.value });
  if (input.dataset.bind === "text") input.classList.toggle("done", Boolean(itemById(input.dataset.id)?.completed));
  if (input.closest(".memo-card")) input.closest(".memo-card").querySelector(".memo-time").textContent = `更新于 ${stamp(now())}`;
  scheduleSync();
});
app.addEventListener("change", (event) => {
  const input = event.target;
  if (input.matches("[data-tags][data-id]")) { render(); return; }
  if (input.matches('[data-action="pick-checklist-date"]')) {
    selectChecklistDate(input.value);
    return;
  }
  if (input.matches('[data-bind="date"][data-id]')) {
    updateItem(input.dataset.id, { date: input.value });
    scheduleSync();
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
  if (button.dataset.action === "filter-quote-tag") { quoteTagFilter = button.dataset.tag; render(); return; }
  if (button.dataset.action === "clear-quote-tag") { quoteTagFilter = ""; render(); return; }
  if (button.dataset.action === "copy-quote") { copyQuote(button.dataset.id, button); return; }
  if (button.dataset.action === "open-module") { setActive(button.dataset.module); return; }
  if (button.dataset.action === "create") createFromModule(button.dataset.kind);
  if (button.dataset.action === "delete") {
    showDeleteConfirmation(button.dataset.id);
  }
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
document.querySelector("#sidebar-close-button").addEventListener("click", () => openSidebar(false));
document.querySelector("#sidebar-open-button").addEventListener("click", () => openSidebar(true));
overlay.addEventListener("click", () => openSidebar(false));
document.querySelector("#global-search-trigger").addEventListener("click", showGlobalSearch);
document.querySelector("#mobile-search-button").addEventListener("click", showGlobalSearch);
document.querySelector("#search-close-button").addEventListener("click", () => searchDialog.close());
searchInput.addEventListener("input", () => renderGlobalSearch(searchInput.value));
searchResults.addEventListener("click", (event) => {
  const result = event.target.closest("[data-search-module]");
  if (!result) return;
  searchDialog.close();
  setActive(result.dataset.searchModule);
  revealSearchTarget(result.dataset.searchId);
});
searchDialog.addEventListener("click", (event) => {
  if (event.target === searchDialog) searchDialog.close();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && (sidebar.classList.contains("open") || !appShell.classList.contains("sidebar-collapsed"))) {
    openSidebar(false);
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase() === "k") {
    event.preventDefault();
    showGlobalSearch();
  }
});
window.addEventListener("resize", () => {
  if (compactSidebar()) {
    appShell.classList.remove("sidebar-collapsed");
    return;
  }
  sidebar.classList.remove("open");
  overlay.classList.remove("open");
  overlay.setAttribute("aria-hidden", "true");
});

function cloudConfigured() { return Boolean(SUPABASE_URL && SUPABASE_KEY); }
function authRedirectUrl() {
  // Always return to the deployed app root. Cache-busting query strings are
  // intentionally excluded so the URL can exactly match Supabase's allow list.
  return new URL("./", window.location.href).href;
}
function authReturnError() {
  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  return query.get("error_description") || hash.get("error_description") || query.get("error") || hash.get("error");
}
function hasAuthReturnParams() {
  const params = `${window.location.search}${window.location.hash}`;
  return /(?:access_token|refresh_token|error_description|error=|code=)/.test(params);
}
function cleanAuthReturnUrl() {
  if (hasAuthReturnParams()) window.history.replaceState(null, "", authRedirectUrl());
}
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
    updateSyncStatus("尚未配置 Supabase。请先在 config.js 填写 Project URL 与 publishable key，然后重新部署或刷新页面。");
    return;
  }
  if (!syncEmail.validity.valid) { syncEmail.focus(); syncEmail.reportValidity(); return; }
  if (!cloud) {
    updateSyncStatus("云端服务仍在连接，请稍候再试。");
    return;
  }
  const button = document.querySelector("#sync-email-button");
  button.disabled = true;
  button.textContent = "正在发送…";
  const email = syncEmail.value.trim();
  localStorage.setItem("life-auth-email", email);
  const { error } = await cloud.auth.signInWithOtp({ email, options: { emailRedirectTo: authRedirectUrl() } });
  button.disabled = false;
  button.textContent = "发送登录邮件";
  updateSyncStatus(error ? `发送失败：${error.message}` : "登录邮件已发送。若邮件没有验证码，请长按复制登录链接并粘贴到下方。");
});
document.querySelector("#sync-otp-button").addEventListener("click", async () => {
  if (!cloudConfigured() || !cloud) {
    updateSyncStatus("云端服务尚未就绪，请检查 Supabase 配置或稍候再试。");
    return;
  }
  if (!syncEmail.validity.valid) { syncEmail.focus(); syncEmail.reportValidity(); return; }
  const token = syncOtp.value.trim();
  if (!/^\d{6}$/.test(token)) {
    updateSyncStatus("请输入邮件中的 6 位数字验证码。");
    syncOtp.focus();
    return;
  }
  const button = document.querySelector("#sync-otp-button");
  button.disabled = true;
  button.textContent = "正在验证…";
  const email = syncEmail.value.trim();
  const { data, error } = await cloud.auth.verifyOtp({ email, token, type: "email" });
  button.disabled = false;
  button.textContent = "验证码登录";
  if (error) {
    updateSyncStatus(`登录失败：${error.message}`);
    return;
  }
  cloudUser = data.session?.user || data.user || null;
  syncOtp.value = "";
  updateSyncStatus("登录成功，正在合并本机与云端数据。");
  if (cloudUser && navigator.onLine) scheduleSync();
});
function nestedSupabaseLink(url, expectedOrigin) {
  if (url.origin === expectedOrigin) return url;
  for (const value of url.searchParams.values()) {
    try {
      const nested = new URL(value);
      if (nested.origin === expectedOrigin) return nested;
    } catch (_) {}
  }
  return null;
}
document.querySelector("#sync-magic-link-button").addEventListener("click", async () => {
  if (!cloudConfigured() || !cloud) {
    updateSyncStatus("云端服务尚未就绪，请检查 Supabase 配置或稍候再试。");
    return;
  }
  const value = syncMagicLink.value.trim();
  let link;
  try {
    link = new URL(value);
  } catch (_) {
    updateSyncStatus("请粘贴邮件中完整的登录链接。");
    syncMagicLink.focus();
    return;
  }
  const button = document.querySelector("#sync-magic-link-button");
  button.disabled = true;
  button.textContent = "正在验证…";
  try {
    const expectedOrigin = new URL(SUPABASE_URL).origin;
    const authLink = nestedSupabaseLink(link, expectedOrigin);
    if (!authLink) throw new Error("这不是当前 Supabase 项目的登录链接");
    const tokenHash = authLink.searchParams.get("token_hash") || authLink.searchParams.get("token");
    if (!tokenHash) throw new Error("登录链接中没有找到验证信息");
    const allowedTypes = new Set(["email", "magiclink", "signup"]);
    const linkType = authLink.searchParams.get("type");
    const type = allowedTypes.has(linkType) ? linkType : "email";
    const { data, error } = await cloud.auth.verifyOtp({ token_hash: tokenHash, type });
    if (error) throw error;
    cloudUser = data.session?.user || data.user || null;
    syncMagicLink.value = "";
    updateSyncStatus("登录成功，正在合并本机与云端数据。");
    if (cloudUser && navigator.onLine) scheduleSync();
  } catch (error) {
    updateSyncStatus(`登录失败：${error.message || "请重新发送登录邮件后再试"}`);
  } finally {
    button.disabled = false;
    button.textContent = "使用此链接登录";
  }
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
    cloud = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    syncEmail.value = localStorage.getItem("life-auth-email") || "";
    const redirectError = authReturnError();
    const { data, error } = await cloud.auth.getSession();
    cloudUser = data.session?.user || null;
    cloud.auth.onAuthStateChange((event, session) => {
      cloudUser = session?.user || null;
      updateSyncStatus(event === "SIGNED_IN" ? "登录成功，正在同步数据。" : undefined);
      if (cloudUser && navigator.onLine) scheduleSync();
    });
    if (cloudUser) cleanAuthReturnUrl();
    updateSyncStatus(redirectError ? `登录链接未完成验证：${redirectError}` : error ? `登录状态读取失败：${error.message}` : undefined);
    if (cloudUser && navigator.onLine) scheduleSync();
  } catch (error) {
    updateSyncStatus("无法连接云端服务，已继续使用本地保存。");
    console.warn("Life cloud setup failed", error);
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
    console.warn("Life sync failed", error);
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
setInterval(() => {
  const clock = app.querySelector("[data-dashboard-time]");
  if (clock) clock.textContent = dashboardTime();
}, 30000);

if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js").catch(() => {}));
try {
  render();
  initializeCloud();
} catch (error) {
  // A visible fallback is preferable to an empty page if an unusual browser extension breaks startup.
  console.error("Life startup failed", error);
  app.innerHTML = '<div class="loading-state"><strong>页面未能完成加载</strong><span>请刷新页面；若从本地文件打开仍有问题，请使用 README 中的本地预览方式。</span></div>';
}
