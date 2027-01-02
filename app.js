(() => {
  "use strict";

  // Laddas från subjects.json tillsammans med posts.json.
  let SUBJECTS = Object.create(null);
  const TYPE_DEFS = [
    { key: "all", label: "Alla" },
    { key: "fact", label: "Fakta" },
    { key: "quiz", label: "Quiz" },
    { key: "exercise", label: "Övningar" }
  ];

  const SWEDISH_MONTHS = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

  const BEER_SVG = `
    <svg class="el-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M5 8.5h10v9.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V8.5z"/><path d="M15 11h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-2"/><path d="M5 8.5c-.6-1.2.1-2.7 1.5-2.9a2.5 2.5 0 0 1 4.1-1.3A2.4 2.4 0 0 1 14 5.5c1.1.2 1.8 1.5 1 3"/><path d="M8.3 12v4.5"/><path d="M11.7 12v4.5"/>
    </svg>
  `;

  const BEER_WATERMARK_SVG = `
    <svg class="pubquiz-watermark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M5 8.5h10v9.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V8.5z"/><path d="M15 11h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-2"/><path d="M5 8.5c-.6-1.2.1-2.7 1.5-2.9a2.5 2.5 0 0 1 4.1-1.3A2.4 2.4 0 0 1 14 5.5c1.1.2 1.8 1.5 1 3"/><path d="M8.3 12v4.5"/><path d="M11.7 12v4.5"/>
    </svg>
  `;

  const LEGACY_TAG_COLORS = {
    masc: "blue",
    fem: "terracotta",
    neut: "sage",
    verb: "ochre",
    adj: "purple",
    adv: "teal",
    phrase: "stone"
  };

  const STORAGE_KEY = "korn_state_v2";
  const LEGACY_STORAGE_KEY = "korn_state_v1";
  const SESSION_ID = (() => {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2);
    try {
      const navType = performance.getEntriesByType("navigation")[0]?.type;
      const previous = sessionStorage.getItem("korn_read_session");
      // En omladdning eller återgång i historiken är samma läsbesök.
      const current = previous && ["reload", "back_forward"].includes(navType) ? previous : id;
      sessionStorage.setItem("korn_read_session", current);
      return current;
    } catch { return id; }
  })();
  const CHUNK_SIZE = 10;
  const READ_DWELL_MS = 2000;

  const state = {
    allPosts: [],
    activePosts: [],
    typeFilter: "all",
    subjectDraft: null,
    subjectFilterMode: "all",       // "all" | "subset"
    subjectSelection: new Set(),    // Används när subjectFilterMode === "subset" (ELLER inom ämnen)
    selectedTag: "",                // Klickbar #tagg från kort (OCH)
    view: "feed",
    savedFilters: { type: "all", subjectMode: "all", subjects: [], tag: "" },
    cachedContent: false,
    contentReady: false,
    userState: loadUserState(),
    progress: null,
    progressKey: "",
    dormantMode: false,
    dormantQueue: [],
    dormantReached: false,
    pauseAction: "",
    qualifiedThisSession: new Set(),
    readVisible: new Set(),
    voices: [],
    readTimers: new Map()
  };

  const $ = (id) => document.getElementById(id);
  const feedEl = $("feed");
  const filterPanelToggleBtnEl = $("filterPanelToggleBtn");
  const filterRatioBadgeEl = $("filterRatioBadge");
  const filterPanelEl = $("filterPanel");
  const filterTypeListEl = $("filterTypeList");
  const filterPanelSubjectCountEl = $("filterPanelSubjectCount");
  const filterCheckboxListEl = $("filterCheckboxList");
  const activeFilterStripEl = $("activeFilterStrip");
  const feedNoticeEl = $("feedNotice");
  const pauseCardEl = $("pauseCard");
  const pauseTitleEl = $("pauseTitle");
  const pauseTextEl = $("pauseText");
  const continueBtnEl = $("continueBtn");
  const feedViewEl = $("feedView");
  const savedViewEl = $("savedView");
  const savedListEl = $("savedList");
  const savedCountEl = $("savedCount");
  const toastEl = $("toast");

  let toastTimer = null;
  let pauseObserver = null;
  let scrollFrame = 0;
  let readObserver = null;

  /* ==========================================
     Lokal lagring (endast ID:n och lästdatum)
     ========================================== */
  function loadUserState() {
    const empty = { version: 2, saved: [], read: {}, progress: {}, archived: [], reactivated: [], feeds: {}, filters: {} };
    try {
      const current = localStorage.getItem(STORAGE_KEY);
      const old = localStorage.getItem(LEGACY_STORAGE_KEY);
      let parsed;
      try { parsed = JSON.parse(current || old || "{}"); }
      catch { parsed = JSON.parse(old || "{}"); }
      if (!parsed || typeof parsed !== "object") return empty;
      const read = parsed.read && typeof parsed.read === "object" ? parsed.read : {};
      const progress = parsed.progress && typeof parsed.progress === "object" ? parsed.progress : {};
      // V1 sparade bara läsdatum. Räkna varje gammalt läst korn som ett tillfälle.
      for (const [id, date] of Object.entries(read)) {
        if (typeof date === "string" && !progress[id]) {
          progress[id] = { firstReadAt: date, lastReadAt: date, count: 1, correctStreak: 0 };
        }
      }
      return {
        ...empty,
        saved: Array.isArray(parsed.saved) ? [...new Set(parsed.saved.filter(x => typeof x === "string"))] : [],
        read, progress,
        archived: Array.isArray(parsed.archived) ? [...new Set(parsed.archived)] : [],
        reactivated: Array.isArray(parsed.reactivated) ? [...new Set(parsed.reactivated)] : [],
        feeds: parsed.feeds && typeof parsed.feeds === "object" ? parsed.feeds : {},
        filters: parsed.filters && typeof parsed.filters === "object" ? parsed.filters : {}
      };
    } catch { return empty; }
  }

  function saveUserState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.userState)); }
    catch { /* Korn fungerar även om lokal lagring inte är tillgänglig. */ }
  }

  function saveFilters() {
    state.userState.filters = {
      type: state.typeFilter, subjectMode: state.subjectFilterMode,
      subjects: [...state.subjectSelection], tag: state.selectedTag
    };
    saveUserState();
  }

  function restoreFilters() {
    const f = state.userState.filters;
    state.typeFilter = TYPE_DEFS.some(t => t.key === f.type) ? f.type : "all";
    state.subjectFilterMode = f.subjectMode === "subset" ? "subset" : "all";
    state.subjectSelection = new Set(Array.isArray(f.subjects) ? f.subjects : []);
    state.selectedTag = typeof f.tag === "string" ? f.tag : "";
  }

  function isSaved(id) {
    return state.userState.saved.includes(id);
  }

  function toggleSaved(id, label = "Sparat") {
    if (!id) return;
    const idx = state.userState.saved.indexOf(id);
    if (idx >= 0) {
      state.userState.saved.splice(idx, 1);
      showToast("Borttaget från Guldkorn", () => {
        if (!isSaved(id)) {
          state.userState.saved.splice(Math.min(idx, state.userState.saved.length), 0, id);
          saveUserState(); updateSavedCount(); syncSaveButtons(id);
          if (state.view === "saved") updateSavedEntry(id);
        }
        showToast("Guldkorn återställt");
      });
    } else {
      state.userState.saved.unshift(id);
      showToast(`${label} som guldkorn ◆`);
    }
    saveUserState();
    updateSavedCount();
    syncSaveButtons(id);
    if (state.view === "saved") updateSavedEntry(id);
  }

  function isRead(postId) {
    return Boolean(state.userState.read[postId]);
  }

  function markAsRead(postId, correct = null) {
    if (!postId || state.view !== "feed" || state.dormantMode) return;
    const post = state.allPosts.find(x => x.id === postId);
    const wasDormant = post && isDormant(post);
    const now = new Date().toISOString();
    const p = state.userState.progress[postId] || { count: 0, correctStreak: 0, firstReadAt: now };
    p.lastReadAt = now;
    state.userState.read[postId] = now;
    if (p.lastSessionId !== SESSION_ID) {
      p.count = (Number(p.count) || 0) + 1;
      p.lastSessionId = SESSION_ID;
    }
    if (correct !== null) {
      if (correct === false) {
        p.correctStreak = 0;
      } else if (p.lastCorrectSessionId !== SESSION_ID) {
        p.correctStreak = (Number(p.correctStreak) || 0) + 1;
        p.lastCorrectSessionId = SESSION_ID;
      }
    }
    state.userState.progress[postId] = p;
    state.qualifiedThisSession.add(postId);
    saveUserState();
    document.querySelectorAll(`[data-read-indicator="${CSS.escape(postId)}"]`).forEach(el => el.classList.remove("hidden"));
    document.querySelectorAll(`[data-archive-id="${CSS.escape(postId)}"]`).forEach(btn => {
      if (post) updateArchiveButton(btn, post);
    });
    if (post && Boolean(wasDormant) !== isDormant(post) && state.progress) updatePausePanel();
  }

  function isDormant(post) {
    if (state.userState.archived.includes(post.id)) return true;
    if (post.dormant && !state.userState.reactivated.includes(post.id)) return true;
    const p = state.userState.progress[post.id] || {};
    return getPostType(post) === "quiz" ? (p.correctStreak || 0) >= 3 : (p.count || 0) >= 3;
  }

  function reactivate(post) {
    state.userState.archived = state.userState.archived.filter(id => id !== post.id);
    if (post.dormant && !state.userState.reactivated.includes(post.id)) state.userState.reactivated.push(post.id);
    const p = state.userState.progress[post.id];
    if (p) { p.count = 0; p.correctStreak = 0; p.lastSessionId = SESSION_ID; p.lastCorrectSessionId = SESSION_ID; }
    // Gör kornet berättigat vid nästa urval även om det visats i en äldre omgång.
    for (const feed of Object.values(state.userState.feeds)) {
      if (Array.isArray(feed.served) && !feed.batch?.includes(post.id)) feed.served = feed.served.filter(id => id !== post.id);
    }
    saveUserState();
  }

  function updateSavedCount() {
    savedCountEl.textContent = String(state.userState.saved.length);
  }

  function syncSaveButtons(id) {
    const saved = isSaved(id);
    document.querySelectorAll(`[data-save-id="${CSS.escape(id)}"]`).forEach((btn) => {
      btn.classList.toggle("is-active", saved);
      btn.setAttribute("aria-pressed", String(saved));
      if (btn.dataset.saveMode === "icon") {
        btn.textContent = saved ? "◆" : "◇";
      } else {
        btn.textContent = saved ? "◆ Sparad" : "◇ Spara";
      }
    });
  }

  function reconcileSavedIds() {
    // Behåll referenser även om innehållet tillfälligt saknas.
    updateSavedCount();
  }

  /* ==========================================
     Hjälpfunktioner
     ========================================== */
  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getLocalISODate(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function formatPostDate(isoDate) {
    if (!isoDate) return "";
    const match = String(isoDate).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return String(isoDate);

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return String(isoDate);

    const now = new Date();
    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const postMidnight = new Date(year, month - 1, day).getTime();
    const diffDays = Math.round((todayMidnight - postMidnight) / 86400000);

    if (diffDays === 0) return "Idag";
    if (diffDays === 1) return "Igår";
    if (diffDays >= 2 && diffDays <= 7) return `${diffDays} d sedan`;

    const monthLabel = SWEDISH_MONTHS[month - 1];
    if (year === now.getFullYear()) return `${day} ${monthLabel}`;
    return `${day} ${monthLabel} ${year}`;
  }

  function showToast(msg, undo = null) {
    toastEl.replaceChildren();
    const text = document.createElement("span");
    text.textContent = msg;
    toastEl.append(text);
    if (undo) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "toast-undo";
      button.textContent = "Ångra";
      button.addEventListener("click", undo, { once: true });
      toastEl.append(button);
    }
    toastEl.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hidden"), undo ? 6500 : 2000);
  }

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function getSubjectMeta(key) {
    const norm = String(key || "").toLowerCase();
    if (SUBJECTS[norm]) return { key: norm, ...SUBJECTS[norm] };
    return {
      key: norm,
      code: norm.slice(0, 2).replace(/^./, (c) => c.toUpperCase()),
      label: norm,
      group: "other"
    };
  }

  function getTypeLabel(key) {
    const found = TYPE_DEFS.find((t) => t.key === key);
    return found ? found.label : key;
  }

  function renderSubjectSymbol(meta) {
    if (meta.isPubquiz) return BEER_SVG;
    if (meta.flag) return `<span class="el-flag" aria-hidden="true">${escapeHtml(meta.flag)}</span>`;
    return escapeHtml(meta.code);
  }

  function getPostSubjects(post) {
    if (Array.isArray(post.subjects) && post.subjects.length > 0) {
      return post.subjects.map((s) => String(s).toLowerCase());
    }
    if (post.subject) {
      return [String(post.subject).toLowerCase()];
    }
    return [];
  }

  function getPostType(post) {
    if (post.type === "vocab") return "exercise";
    return post.type || "textcard";
  }

  function getItemColor(item) {
    if (item.color) return item.color;
    if (item.wordTag && LEGACY_TAG_COLORS[item.wordTag]) return LEGACY_TAG_COLORS[item.wordTag];
    return "neutral";
  }

  function getItemLabel(item) {
    if (item.label) return item.label;
    const legacy = {
      masc: "Maskulinum", fem: "Femininum", neut: "Neutrum",
      verb: "Verb", adj: "Adjektiv", adv: "Adverb", phrase: "Fras"
    };
    return legacy[item.wordTag] || "";
  }

  /* ==========================================
     Säsongsfilter
     ========================================== */
  function isPostActive(post, today = new Date()) {
    const isoToday = getLocalISODate(today);
    const mdToday = isoToday.slice(5);
    const start = post.startDate || "";
    const end = post.endDate || "";

    if (post.yearly && (start || end)) {
      const mdStart = start ? start.slice(5) : "01-01";
      const mdEnd = end ? end.slice(5) : "12-31";
      if (mdStart <= mdEnd) return mdToday >= mdStart && mdToday <= mdEnd;
      return mdToday >= mdStart || mdToday <= mdEnd;
    }

    if (start && isoToday < start) return false;
    if (end && isoToday > end) return false;
    return true;
  }

  /* ==========================================
     Uppläsning (Web Speech API)
     ========================================== */
  function refreshVoices() {
    if ("speechSynthesis" in window) {
      state.voices = window.speechSynthesis.getVoices();
    }
  }

  function speakText(text, ttsCode) {
    if (!ttsCode || !("speechSynthesis" in window)) {
      showToast("Uppläsning stöds inte här.");
      return;
    }
    const cleanText = String(text).replace(/\u0301/g, "");
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(cleanText);
    utter.lang = ttsCode;
    utter.rate = 0.92;

    const voices = state.voices.length > 0 ? state.voices : window.speechSynthesis.getVoices();
    const exact = voices.find((v) => v.lang.toLowerCase() === ttsCode.toLowerCase());
    const prefix = voices.find((v) => v.lang.toLowerCase().startsWith(ttsCode.slice(0, 2).toLowerCase()));
    if (exact || prefix) {
      utter.voice = exact || prefix;
    } else if (ttsCode.startsWith("is")) {
      showToast("Enheten saknar isländsk röst – försöker med standardröst.");
    }
    window.speechSynthesis.speak(utter);
  }

  /* ==========================================
     Filterlogik (Två nivåer: Typer OCH Ämnen OCH #tagg)
     ========================================== */
  function getAvailableSubjects() {
    const present = new Set();
    if (state.view === "saved") {
      const lookup = buildItemLookup();
      state.userState.saved.forEach(id => {
        const entry = lookup.get(id);
        if (entry) getPostSubjects(entry.post).forEach(s => present.add(s));
      });
    } else state.activePosts.forEach((p) => getPostSubjects(p).forEach((s) => present.add(s)));

    const knownOrder = Object.keys(SUBJECTS);
    const ordered = knownOrder.filter((k) => present.has(k));
    const extras = [...present].filter((k) => !knownOrder.includes(k)).sort();
    return [...ordered, ...extras];
  }

  function getPostTypeGroup(post) {
    const type = getPostType(post);
    return type === "post" || type === "textcard" ? "fact" : type;
  }

  function isSubjectActive(key) {
    if (state.subjectFilterMode === "all") return true;
    return state.subjectSelection.has(key);
  }

  function getSubjectCounts() {
    const available = getAvailableSubjects();
    const total = available.length;
    const selectedCount = state.subjectFilterMode === "all"
      ? total
      : available.filter((k) => state.subjectSelection.has(k)).length;
    return { available, selectedCount, total };
  }

  function closeFilterPanel(apply = false) {
    if (filterPanelEl.classList.contains("hidden")) return;
    const before = filterKey();
    if (apply && state.subjectDraft) {
      const available = getAvailableSubjects();
      state.subjectFilterMode = available.every(k => state.subjectDraft.has(k)) ? "all" : "subset";
      state.subjectSelection = state.subjectFilterMode === "all" ? new Set() : new Set(state.subjectDraft);
    }
    state.subjectDraft = null;
    filterPanelEl.classList.add("hidden");
    filterPanelToggleBtnEl.setAttribute("aria-expanded", "false");
    syncFilterUI();
    if (filterKey() !== before) applyFilters();
    else requestAnimationFrame(checkViewport);
  }

  function toggleFilterPanel() {
    if (!state.contentReady) return;
    if (!filterPanelEl.classList.contains("hidden")) { closeFilterPanel(false); return; }
    state.subjectDraft = new Set(getAvailableSubjects().filter(isSubjectActive));
    clearReadTimers();
    filterPanelEl.classList.remove("hidden");
    filterPanelToggleBtnEl.setAttribute("aria-expanded", "true");
    renderFilterPanel();
  }

  function renderFilterButtonState() {
    const { selectedCount, total } = getSubjectCounts();
    const subset = state.subjectFilterMode === "subset" && (selectedCount < total || !total);
    filterPanelToggleBtnEl.classList.toggle("has-filter", subset);
    filterRatioBadgeEl.textContent = subset ? `${selectedCount}/${total}` : "";
    filterRatioBadgeEl.classList.toggle("hidden", !subset);
    filterPanelToggleBtnEl.setAttribute("aria-label", subset ? `Ämnen, ${selectedCount} av ${total} valda` : "Ämnen, alla valda");
  }

  function renderTypeBar() {
    filterTypeListEl.innerHTML = TYPE_DEFS.map(t => `
      <button type="button" class="type-chip ${state.typeFilter === t.key ? "is-active" : ""}"
        data-filter-type="${t.key}" aria-pressed="${state.typeFilter === t.key}">${t.label}</button>
    `).join("");
    filterTypeListEl.querySelectorAll("[data-filter-type]").forEach(btn => {
      btn.addEventListener("click", () => {
        if (state.typeFilter === btn.dataset.filterType) return;
        closeFilterPanel(false);
        state.typeFilter = btn.dataset.filterType;
        applyFilters();
      });
    });
  }

  function renderFilterPanel() {
    const available = getAvailableSubjects();
    const draft = state.subjectDraft || new Set(available.filter(isSubjectActive));
    filterPanelSubjectCountEl.textContent = `(${draft.size}/${available.length})`;
    $("allSubjectsBtn").textContent = draft.size === available.length ? "Avmarkera alla" : "Välj alla";
    filterCheckboxListEl.innerHTML = available.map(key => {
      const meta = getSubjectMeta(key);
      const selected = draft.has(key);
      return `<button type="button" class="subject-chip ${selected ? "is-active" : ""}"
        data-panel-subject="${escapeHtml(key)}" aria-pressed="${selected}">
        <span class="subject-chip-check" aria-hidden="true">${selected ? "✓" : ""}</span>${escapeHtml(meta.label)}
      </button>`;
    }).join("");
    filterCheckboxListEl.querySelectorAll("[data-panel-subject]").forEach(btn => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.panelSubject;
        if (state.subjectDraft.has(key)) state.subjectDraft.delete(key);
        else state.subjectDraft.add(key);
        renderFilterPanel();
        filterCheckboxListEl.querySelector(`[data-panel-subject="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
      });
    });
  }

  function applyFilters() {
    if (state.view === "saved") {
      syncFilterUI();
      renderSavedView();
    } else {
      saveFilters();
      syncFilterUI();
      buildQueueAndRender();
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function toggleSubjectFromCard(key) {
    const available = getAvailableSubjects();

    if (state.subjectFilterMode === "all") {
      state.subjectFilterMode = "subset";
      state.subjectSelection = new Set([key]);
      showToast(`Visar bara ${getSubjectMeta(key).label}`);
    } else if (state.subjectSelection.size === 1 && state.subjectSelection.has(key)) {
      state.subjectFilterMode = "all";
      state.subjectSelection.clear();
      showToast("Visar alla ämnen");
    } else if (state.subjectSelection.has(key)) {
      state.subjectSelection.delete(key);
      showToast(`Tog bort ${getSubjectMeta(key).label}`);
    } else {
      state.subjectSelection.add(key);
      if (available.length > 0 && available.every((k) => state.subjectSelection.has(k))) {
        state.subjectFilterMode = "all";
        state.subjectSelection.clear();
      }
      showToast(`Lade till ${getSubjectMeta(key).label}`);
    }

    applyFilters();
  }



  function toggleTagFilter(tag) {
    const norm = String(tag || "").trim();
    if (!norm) return;
    if (state.selectedTag.toLowerCase() === norm.toLowerCase()) {
      state.selectedTag = "";
    } else {
      state.selectedTag = norm;
      showToast(`Filtrerar på #${norm}`);
    }
    applyFilters();
  }

  function clearAllFilters() {
    state.typeFilter = "all";
    state.subjectFilterMode = "all";
    state.subjectSelection.clear();
    state.selectedTag = "";
    applyFilters();
  }

  function renderActiveFilterStrip() {
    const strip = state.view === "saved" ? $("savedFilterStrip") : activeFilterStripEl;
    strip.classList.toggle("hidden", !state.selectedTag);
    strip.innerHTML = state.selectedTag
      ? `<button type="button" class="filter-tag-pill" aria-label="Ta bort taggfiltret">#${escapeHtml(state.selectedTag)} ×</button>` : "";
    strip.querySelector("button")?.addEventListener("click", () => toggleTagFilter(state.selectedTag));
  }

  function syncFilterUI() {
    renderFilterButtonState();
    renderTypeBar();
    if (!filterPanelEl.classList.contains("hidden")) renderFilterPanel();
    renderActiveFilterStrip();
  }

  function getFilteredPosts() {
    return state.activePosts.filter((post) => {
      if (state.typeFilter !== "all" && getPostTypeGroup(post) !== state.typeFilter) return false;

      if (state.subjectFilterMode === "subset") {
        if (state.subjectSelection.size === 0) return false;
        const postSubs = getPostSubjects(post);
        if (!postSubs.some((s) => state.subjectSelection.has(s))) return false;
      }

      if (state.selectedTag) {
        const tags = Array.isArray(post.tags) ? post.tags.map((t) => String(t).toLowerCase()) : [];
        if (!tags.includes(state.selectedTag.toLowerCase())) return false;
      }
      return true;
    });
  }

  /* ==========================================
     Läst-observatör (tyst markering efter 2 sek)
     ========================================== */
  function readVisibility(el) {
    const rect = el.getBoundingClientRect();
    const top = document.querySelector(".topbar").getBoundingClientRect().bottom;
    const usable = Math.max(0, window.innerHeight - top);
    const visible = Math.max(0, Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, top));
    return usable > 0 && rect.height > 0 && visible >= 0.55 * Math.min(rect.height, usable);
  }

  function checkReadVisibility() {
    if (document.hidden || state.view !== "feed" || state.dormantMode || !filterPanelEl.classList.contains("hidden")) {
      clearReadTimers(); return;
    }
    for (const el of state.readVisible) {
      const id = el.dataset.observeRead;
      if (!el.isConnected || state.qualifiedThisSession.has(id)) {
        state.readVisible.delete(el);
        readObserver?.unobserve(el);
        continue;
      }
      const qualifies = readVisibility(el);
      if (qualifies && !state.readTimers.has(id)) {
        state.readTimers.set(id, setTimeout(() => {
          state.readTimers.delete(id);
          if (!document.hidden && state.view === "feed" && !state.dormantMode && el.isConnected && readVisibility(el)) markAsRead(id);
        }, READ_DWELL_MS));
      } else if (!qualifies && state.readTimers.has(id)) {
        clearTimeout(state.readTimers.get(id)); state.readTimers.delete(id);
      }
    }
  }

  function setupReadObserver() {
    readObserver?.disconnect();
    readObserver = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) state.readVisible.add(entry.target);
        else {
          state.readVisible.delete(entry.target);
          const id = entry.target.dataset.observeRead;
          clearTimeout(state.readTimers.get(id)); state.readTimers.delete(id);
        }
      }
      checkReadVisibility();
    }, { threshold: [0, 0.25, 0.55, 0.75, 1] });
  }

  function clearReadTimers() {
    state.readTimers.forEach(t => clearTimeout(t));
    state.readTimers.clear();
  }

  function resetReadObserver() {
    clearReadTimers();
    state.readVisible.clear();
    readObserver?.disconnect();
  }

  /* ==========================================
     Rendering av rutor & metadata
     ========================================== */
  function renderElementTile(key, size = "normal") {
    const meta = getSubjectMeta(key);
    const sizeClass = size === "hero" ? "is-hero" : size === "compact" ? "is-compact" : "";
    if (size === "hero") {
      return `
        <div class="el-tile ${sizeClass}" data-group="${escapeHtml(meta.group)}">
          <span class="el-sym">${renderSubjectSymbol(meta)}</span>
          <span class="el-label">${escapeHtml(meta.label)}</span>
        </div>
      `;
    }
    const selected = state.subjectFilterMode === "subset" && state.subjectSelection.has(meta.key);
    return `
      <button
        type="button"
        class="el-tile ${sizeClass} ${selected ? "is-selected" : ""}"
        data-group="${escapeHtml(meta.group)}"
        data-card-subject="${escapeHtml(meta.key)}"
        title="Filtrera på ${escapeHtml(meta.label)}"
      >
        <span class="el-sym">${renderSubjectSymbol(meta)}</span>
        <span class="el-label">${escapeHtml(meta.label)}</span>
      </button>
    `;
  }

  function renderTagChips(tags) {
    if (!Array.isArray(tags) || tags.length === 0) return "";
    return tags
      .filter(Boolean)
      .map((tag) => {
        const active = state.selectedTag.toLowerCase() === String(tag).toLowerCase();
        return `<button type="button" class="tag-chip ${active ? "is-active" : ""}" data-card-tag="${escapeHtml(tag)}">#${escapeHtml(tag)}</button>`;
      })
      .join("");
  }

  function renderDateSpan(post) {
    const readDone = isRead(post.id);
    const displayDate = formatPostDate(post.createdAt);
    return `
      <span class="post-date" title="${escapeHtml(post.createdAt || "")}">
        <span class="read-check ${readDone ? "" : "hidden"}" data-read-indicator="${escapeHtml(post.id)}" title="${getPostType(post) === "quiz" || getPostType(post) === "exercise" ? "Genomfört" : "Läst"}">✓</span>
        <span>${escapeHtml(displayDate)}</span>
      </span>
    `;
  }

  function renderMetaHeader(post, showTags) {
    const tiles = getPostSubjects(post).map((k) => renderElementTile(k)).join("");
    const tagsHtml = showTags && Array.isArray(post.tags) && post.tags.length > 0
      ? `<div class="tag-list">${renderTagChips(post.tags)}</div>`
      : "";

    return `
      <div class="post-meta">
        <div class="meta-left">
          <div class="tile-row">${tiles}</div>
          ${tagsHtml}
        </div>
        ${renderDateSpan(post)}
      </div>
    `;
  }

  function renderSources(post) {
    const links = (Array.isArray(post.sources) ? post.sources : []).slice(0, 2).flatMap(source => {
      const href = KornData.safeLink(source?.url);
      if (!href) return [];
      const label = typeof source.label === "string" && source.label.trim() ? source.label : new URL(href).hostname;
      return [`<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`];
    });
    return links.length ? `<div class="post-sources"><span>Läs mer:</span> ${links.join(" · ")}</div>` : "";
  }

  function renderPostFooter(postId, sources = "") {
    const saved = isSaved(postId);
    return `
      ${sources}
      <div class="post-footer">
        <button class="reaction-btn ${saved ? "is-active" : ""}" type="button" data-save-id="${escapeHtml(postId)}" data-save-mode="full" aria-pressed="${saved}">
          ${saved ? "◆ Sparad" : "◇ Spara"}
        </button>
      </div>
    `;
  }

  function bindCardMetaEvents(root) {
    root.querySelectorAll("[data-card-subject]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleSubjectFromCard(btn.dataset.cardSubject);
      });
    });
    root.querySelectorAll("[data-card-tag]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleTagFilter(btn.dataset.cardTag);
      });
    });
    root.querySelectorAll("[data-save-id]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleSaved(btn.dataset.saveId, "Sparad");
      });
    });
  }

  function createPostElement(post, options = {}) {
    const type = getPostType(post);
    const subjects = getPostSubjects(post);
    const isPubquiz = type === "quiz" && subjects.includes("pubquiz");

    const article = document.createElement("article");
    article.dataset.postId = post.id;
    article.className = `post-card post-type-${type} ${isPubquiz ? "is-pubquiz" : ""}`;

    if (type === "post") {
      article.innerHTML = `
        ${renderMetaHeader(post, true)}
        ${post.image ? `
          <div class="post-image-wrap">
            <img src="${escapeHtml(post.image)}" alt="${escapeHtml(post.imageAlt || post.title || "")}" loading="lazy" />
          </div>
        ` : ""}
        <div class="post-content">
          ${post.title ? `<h3 class="post-title">${escapeHtml(post.title)}</h3>` : ""}
          ${post.body ? `<p class="post-body">${escapeHtml(post.body)}</p>` : ""}
        </div>
        ${renderPostFooter(post.id, renderSources(post))}
      `;
      const image = article.querySelector(".post-image-wrap img");
      if (image) {
        const unavailable = () => {
          if (!image.isConnected && !image.parentElement) return;
          const note = document.createElement("p");
          note.className = "image-unavailable muted";
          note.textContent = "Bilden är inte tillgänglig just nu.";
          image.replaceWith(note);
        };
        image.addEventListener("error", unavailable, { once: true });
        if (image.complete && !image.naturalWidth) unavailable();
      }
      if (!options.disableReadTracking && readObserver) {
        article.dataset.observeRead = post.id;
        readObserver.observe(article);
      }
      bindCardMetaEvents(article);
    } else if (type === "textcard") {
      const firstSub = subjects[0] || "default";
      const theme = post.theme || firstSub;
      article.innerHTML = `
        ${renderMetaHeader(post, true)}
        <div class="textcard-visual theme-${escapeHtml(theme)}">
          ${post.decorativeChar ? `<span class="textcard-deco" aria-hidden="true">${escapeHtml(post.decorativeChar)}</span>` : ""}
          <h3 class="textcard-highlight">${escapeHtml(post.highlight || post.title || "")}</h3>
          ${post.title && post.highlight ? `<p class="textcard-subtitle">${escapeHtml(post.title)}</p>` : ""}
        </div>
        ${post.body ? `
          <div class="post-content">
            <p class="post-body">${escapeHtml(post.body)}</p>
          </div>
        ` : ""}
        ${renderPostFooter(post.id, renderSources(post))}
      `;
      if (!options.disableReadTracking && readObserver) {
        article.dataset.observeRead = post.id;
        readObserver.observe(article);
      }
      bindCardMetaEvents(article);
    } else if (type === "quiz") {
      if (post.quizVariant === "ranking") renderRankingQuiz(article, post, isPubquiz, options);
      else renderQuizCard(article, post, isPubquiz, options);
    } else if (type === "exercise") {
      renderExerciseCard(article, post, options);
    }

    if (type !== "exercise") addArchiveButton(article, post, options);
    return article;
  }

  /* ==========================================
     Quiz & Pubquiz (taggar döljs före svar)
     ========================================== */
  function renderQuizCard(article, post, isPubquiz, options) {
    const opts = Array.isArray(post.options) ? post.options : [];
    const postTags = Array.isArray(post.tags) ? post.tags.filter(Boolean) : [];

    article.innerHTML = `
      ${renderMetaHeader(post, false)}
      <div class="quiz-body">
        ${isPubquiz ? BEER_WATERMARK_SVG : ""}
        <p class="quiz-question">${escapeHtml(post.question)}</p>
        <div class="quiz-options">
          ${opts.map((opt, idx) => `
            <button class="quiz-opt-btn" type="button" data-idx="${idx}">${escapeHtml(opt)}</button>
          `).join("")}
        </div>
        <div class="quiz-explanation hidden"></div>
      </div>
      ${renderPostFooter(post.id)}
    `;

    bindCardMetaEvents(article);

    const optButtons = [...article.querySelectorAll(".quiz-opt-btn")];
    const explEl = article.querySelector(".quiz-explanation");
    let answered = false;

    optButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        if (answered) return;
        answered = true;

        const chosen = Number(btn.dataset.idx);
        const correct = Number(post.correctIndex);

        optButtons.forEach((b, i) => {
          b.disabled = true;
          if (i === correct) b.classList.add("is-correct");
          if (i === chosen && chosen !== correct) b.classList.add("is-wrong");
        });

        const prefix = chosen === correct ? "Rätt! " : "Inte riktigt. ";
        explEl.innerHTML = `
          <div>${escapeHtml(prefix + (post.explanation || ""))}</div>
          ${postTags.length > 0 ? `<div class="revealed-tags">${renderTagChips(postTags)}</div>` : ""}
          ${renderSources(post)}
          ${state.view === "saved" ? '<button class="secondary-btn quiz-repeat" type="button">Prova igen</button>' : ""}
        `;
        explEl.classList.remove("hidden");
        bindCardMetaEvents(explEl);
        explEl.querySelector(".quiz-repeat")?.addEventListener("click", () => renderQuizCard(article, post, isPubquiz, options));

        if (!options.disableReadTracking) markAsRead(post.id, chosen === correct);
      });
    });
  }

  function renderRankingQuiz(article, post, isPubquiz, options) {
    const labels = post.options;
    const correctOrder = labels.map((_, i) => i);
    let order = shuffle(correctOrder);
    // Börja aldrig med en redan löst rangordning.
    if (order.every((n, i) => n === i)) [order[0], order[1]] = [order[1], order[0]];
    const tags = Array.isArray(post.tags) ? post.tags.filter(Boolean) : [];
    let answered = false;
    article.innerHTML = `
      ${renderMetaHeader(post, false)}
      <div class="quiz-body ranking-body">
        ${isPubquiz ? BEER_WATERMARK_SVG : ""}
        <p class="quiz-question">${escapeHtml(post.question)}</p>
        <p class="ranking-instruction">Dra alternativen eller flytta dem med pilarna.</p>
        <ol class="ranking-list" aria-label="Din rangordning"></ol>
        <div class="ranking-live sr-only" aria-live="polite"></div>
        <button type="button" class="primary-btn ranking-check">Kontrollera svar</button>
        <div class="quiz-explanation hidden" aria-live="polite"></div>
      </div>
      ${renderPostFooter(post.id)}
    `;
    const list = article.querySelector(".ranking-list");
    const live = article.querySelector(".ranking-live");
    const check = article.querySelector(".ranking-check");
    const expl = article.querySelector(".quiz-explanation");
    let drag = null;

    function clearDrag() {
      list.querySelectorAll(".is-dragging,.is-drop-target").forEach(row => row.classList.remove("is-dragging", "is-drop-target"));
      drag = null;
    }
    function targetIndex(event) {
      const row = document.elementFromPoint(event.clientX, event.clientY)?.closest(".ranking-row");
      return row && list.contains(row) ? Number(row.dataset.index) : null;
    }
    function move(from, to, focusDir) {
      if (answered || to === null || from === to || to < 0 || to >= order.length) return;
      const [id] = order.splice(from, 1);
      order.splice(to, 0, id);
      draw();
      live.textContent = `${labels[id]} flyttades till plats ${to + 1} av ${order.length}.`;
      if (focusDir) {
        const row = list.children[to];
        const same = row.querySelector(`[data-direction="${focusDir}"]`);
        (same.disabled ? row.querySelector("[data-direction]:not(:disabled)") : same)?.focus({ preventScroll: true });
      }
    }
    function draw() {
      list.innerHTML = order.map((idx, i) => `
        <li class="ranking-row" data-index="${i}">
          <span class="rank-number" aria-hidden="true">${i + 1}</span>
          <span class="rank-label">${escapeHtml(labels[idx])}</span>
          <span class="rank-controls">
            <span class="rank-handle" aria-hidden="true" title="Dra för att flytta">⠿</span>
            <button type="button" data-direction="up" aria-label="Flytta ${escapeHtml(labels[idx])} upp" ${i === 0 ? "disabled" : ""}>↑</button>
            <button type="button" data-direction="down" aria-label="Flytta ${escapeHtml(labels[idx])} ned" ${i === order.length - 1 ? "disabled" : ""}>↓</button>
          </span>
        </li>
      `).join("");
      [...list.children].forEach((row, i) => {
        row.querySelector('[data-direction="up"]').addEventListener("click", () => move(i, i - 1, "up"));
        row.querySelector('[data-direction="down"]').addEventListener("click", () => move(i, i + 1, "down"));
        const handle = row.querySelector(".rank-handle");
        handle.addEventListener("pointerdown", e => {
          if (answered || drag || (e.pointerType === "mouse" && e.button !== 0)) return;
          e.preventDefault();
          drag = { from: i, pointer: e.pointerId };
          handle.setPointerCapture(e.pointerId);
          row.classList.add("is-dragging");
        });
        handle.addEventListener("pointermove", e => {
          if (drag?.pointer !== e.pointerId) return;
          list.querySelectorAll(".is-drop-target").forEach(el => el.classList.remove("is-drop-target"));
          const to = targetIndex(e);
          if (to !== null && to !== drag.from) list.children[to]?.classList.add("is-drop-target");
        });
        handle.addEventListener("pointerup", e => {
          if (drag?.pointer !== e.pointerId) return;
          const from = drag.from, to = targetIndex(e);
          clearDrag();
          move(from, to);
        });
        handle.addEventListener("pointercancel", clearDrag);
        handle.addEventListener("lostpointercapture", clearDrag);
      });
    }
    check.addEventListener("click", () => {
      if (answered) return;
      answered = true;
      clearDrag();
      const hits = order.filter((idx, i) => idx === i).length;
      const correct = hits === order.length;
      [...list.children].forEach((row, i) => {
        row.classList.add(order[i] === i ? "rank-correct" : "rank-wrong");
        const controls = row.querySelector(".rank-controls");
        controls.innerHTML = order[i] === i
          ? '<span aria-label="Rätt position">✓</span>'
          : '<span aria-label="Fel position">×</span>';
      });
      check.classList.add("hidden");
      article.querySelector(".ranking-instruction").textContent = "Din ordning:";
      expl.innerHTML = `
        <strong>${correct ? "Helt rätt!" : `Inte riktigt. ${hits} av ${order.length} på rätt plats.`}</strong>
        <p class="ranking-answer-title">Rätt ordning:</p>
        <ol class="ranking-facit">${correctOrder.map(i => `<li>${escapeHtml(labels[i])}${post.optionDetails?.[i] ? ` <span>· ${escapeHtml(post.optionDetails[i])}</span>` : ""}</li>`).join("")}</ol>
        ${post.explanation ? `<div>${escapeHtml(post.explanation)}</div>` : ""}
        ${tags.length ? `<div class="revealed-tags">${renderTagChips(tags)}</div>` : ""}
        ${renderSources(post)}
        ${state.view === "saved" ? '<button class="secondary-btn quiz-repeat" type="button">Prova igen</button>' : ""}
      `;
      expl.classList.remove("hidden");
      expl.tabIndex = -1;
      expl.focus({ preventScroll: true });
      bindCardMetaEvents(expl);
      expl.querySelector(".quiz-repeat")?.addEventListener("click", () => renderRankingQuiz(article, post, isPubquiz, options));
      if (!options.disableReadTracking) markAsRead(post.id, correct);
    });
    draw();
    bindCardMetaEvents(article);
  }

  /* ==========================================
     5-stegs-övning (spoilerfri före sammanställning + uttal)
     ========================================== */
  function renderExerciseCard(article, post, options) {
    const items = (Array.isArray(post.items) ? post.items : []).slice(0, 5);
    const primaryKey = getPostSubjects(post)[0] || "ry";
    const meta = getSubjectMeta(primaryKey);
    const ttsCode = post.ttsLang !== undefined ? post.ttsLang : (meta.tts || "");
    const teaserItems = Array.isArray(post.teaserItems) && post.teaserItems.length > 0
      ? post.teaserItems
      : Array.isArray(post.teaserWords) && post.teaserWords.length > 0
        ? post.teaserWords
        : items.slice(0, 3).map((i) => i.prompt || i.word || "");
    const postTags = Array.isArray(post.tags) ? post.tags.filter(Boolean) : [];

    let completedOnce = false;

    function showTeaser() {
      const readDone = isRead(post.id) || (!options.disableReadTracking && completedOnce);
      const displayDate = formatPostDate(post.createdAt);
      article.innerHTML = `
        <div class="exercise-teaser-meta">
          <span class="post-date" title="${escapeHtml(post.createdAt || "")}">
            <span class="read-check ${readDone ? "" : "hidden"}" data-read-indicator="${escapeHtml(post.id)}" title="${getPostType(post) === "quiz" || getPostType(post) === "exercise" ? "Genomfört" : "Läst"}">✓</span>
            <span>${escapeHtml(displayDate)}</span>
          </span>
        </div>
        <div class="exercise-teaser">
          ${renderElementTile(primaryKey, "hero")}
          <h3 class="exercise-teaser-title">${escapeHtml(post.title || `${items.length} kort · ${meta.label}`)}</h3>
          <div class="teaser-items">
            ${teaserItems.map((w) => `<span class="teaser-item-pill">${escapeHtml(w)}</span>`).join("")}
          </div>
          <button class="primary-btn" type="button">
            ${completedOnce ? "Öva igen" : `Starta (${items.length} kort)`}
          </button>
        </div>
        ${renderPostFooter(post.id)}
      `;

      bindCardMetaEvents(article);
      article.querySelector(".exercise-teaser").addEventListener("click", () => {
        if (items.length > 0) showStep(0);
      });
      addArchiveButton(article, post, options);
    }

    function showStep(index) {
      const item = items[index];
      const prompt = item.prompt || item.word || "";
      const answer = item.answer || item.translation || "";
      const pronunciation = item.pronunciation || "";
      const color = getItemColor(item);
      const label = getItemLabel(item);
      const saved = isSaved(item.itemId);
      const isLast = index === items.length - 1;
      const isLongPrompt = prompt.length > 18;
      let revealed = false;

      article.innerHTML = `
        <div class="exercise-stage" data-color="${escapeHtml(color)}">
          <div class="exercise-stage-top">
            <span class="exercise-corner">
              <span>${meta.flag ? `${escapeHtml(meta.flag)} ` : ""}${escapeHtml(meta.label)}</span>
              ${label ? `<span class="item-label-badge">${escapeHtml(label)}</span>` : ""}
            </span>
            <span class="exercise-progress">${index + 1} / ${items.length}</span>
          </div>

          <div class="exercise-prompt-row">
            <h3 class="exercise-prompt ${isLongPrompt ? "is-long" : ""}">${escapeHtml(prompt)}</h3>
            ${ttsCode ? `<button class="audio-btn" type="button" aria-label="Lyssna">🔊</button>` : ""}
          </div>

          <div class="answer-drawer" aria-hidden="true">
            <div class="answer-inner">
              <div class="answer-box">
                <p class="answer-text">${escapeHtml(answer)}</p>
                ${pronunciation ? `<p class="answer-pron">${escapeHtml(pronunciation)}</p>` : ""}
                ${item.note ? `<p class="answer-note">${escapeHtml(item.note)}</p>` : ""}
              </div>
            </div>
          </div>

          <div class="exercise-controls">
            <button class="reaction-btn ${saved ? "is-active" : ""}" type="button" data-save-id="${escapeHtml(item.itemId)}" data-save-mode="full" aria-pressed="${saved}" ${item.itemId ? "" : "disabled"}>
              ${saved ? "◆ Sparad" : "◇ Spara"}
            </button>
            <button class="primary-btn next-step-btn" type="button">Visa svar</button>
          </div>
        </div>
      `;

      const audioBtn = article.querySelector(".audio-btn");
      if (audioBtn) audioBtn.addEventListener("click", () => speakText(prompt, ttsCode));

      article.querySelector("[data-save-id]").addEventListener("click", () => {
        toggleSaved(item.itemId, "Sparat");
      });

      const drawer = article.querySelector(".answer-drawer");
      const nextBtn = article.querySelector(".next-step-btn");

      nextBtn.addEventListener("click", () => {
        if (!revealed) {
          revealed = true;
          drawer.classList.add("is-open");
          drawer.setAttribute("aria-hidden", "false");
          nextBtn.textContent = isLast ? "Visa översikt" : "Nästa →";
        } else if (isLast) {
          completedOnce = true;
          if (!options.disableReadTracking) markAsRead(post.id);
          showSummary();
        } else {
          showStep(index + 1);
        }
      });
    }

    function showSummary() {
      article.innerHTML = `
        <div class="exercise-summary">
          <div class="exercise-stage-top">
            <span class="exercise-corner">${meta.flag ? `${escapeHtml(meta.flag)} ` : ""}${escapeHtml(meta.label)} · Översikt</span>
          </div>
          <h3>${escapeHtml(post.title || "Översikt")}</h3>
          <ul class="summary-list">
            ${items.map((item) => {
              const prompt = item.prompt || item.word || "";
              const answer = item.answer || item.translation || "";
              const pronunciation = item.pronunciation || "";
              const color = getItemColor(item);
              const saved = isSaved(item.itemId);
              return `
                <li class="summary-item" data-color="${escapeHtml(color)}">
                  <div>
                    <div class="summary-prompt">${escapeHtml(prompt)}</div>
                    <div class="summary-answer">${escapeHtml(answer)}</div>
                    ${pronunciation ? `<div class="summary-pron">${escapeHtml(pronunciation)}</div>` : ""}
                  </div>
                  <div class="summary-item-actions">
                    ${ttsCode ? `<button class="audio-btn small" type="button" data-speak="${escapeHtml(prompt)}" aria-label="Lyssna">🔊</button>` : ""}
                    <button class="reaction-btn ${saved ? "is-active" : ""}" type="button" data-save-id="${escapeHtml(item.itemId)}" data-save-mode="icon" aria-pressed="${saved}" ${item.itemId ? "" : "disabled"} aria-label="Spara som guldkorn">
                      ${saved ? "◆" : "◇"}
                    </button>
                  </div>
                </li>
              `;
            }).join("")}
          </ul>
          ${postTags.length > 0 ? `<div class="revealed-tags" style="margin-bottom:0.9rem;">${renderTagChips(postTags)}</div>` : ""}
          ${renderSources(post)}
          <div class="exercise-controls">
            <button class="secondary-btn repeat-btn" type="button">Öva igen</button>
            <button class="primary-btn done-btn" type="button">Klar</button>
          </div>
        </div>
        ${renderPostFooter(post.id)}
      `;

      article.querySelectorAll("[data-speak]").forEach((btn) => {
        btn.addEventListener("click", () => speakText(btn.dataset.speak, ttsCode));
      });
      bindCardMetaEvents(article);
      article.querySelector(".repeat-btn").addEventListener("click", () => showStep(0));
      article.querySelector(".done-btn").addEventListener("click", showTeaser);
      addArchiveButton(article, post, options);
    }

    showTeaser();
  }

  /* ==========================================
     Flödesmotor (olästa först, smart paus)
     ========================================== */
  // Lagra kön per filterkombination. En omgång är inte avslutad förrän
  // pauspanelen faktiskt blivit synlig. Renderade kort räknas aldrig som lästa.
  function filterKey() {
    return JSON.stringify([state.typeFilter, state.subjectFilterMode,
      state.subjectFilterMode === "subset" ? [...state.subjectSelection].sort() : [], state.selectedTag.toLowerCase()]);
  }

  function postMap() {
    return new Map(getFilteredPosts().map(p => [p.id, p]));
  }

  function sortRead(posts) {
    return shuffle(posts).sort((a, b) => {
      const t = id => Date.parse(state.userState.progress[id]?.lastReadAt || state.userState.read[id] || "") || 0;
      return t(a.id) - t(b.id);
    });
  }

  function activePool() {
    return getFilteredPosts().filter(p => !isDormant(p));
  }

  function dormantPool() {
    return getFilteredPosts().filter(isDormant);
  }

  function makeProgress() {
    const pool = activePool();
    const unread = shuffle(pool.filter(p => !isRead(p.id)));
    const phase = unread.length ? "unread" : "read";
    return { phase, queue: (unread.length ? unread : sortRead(pool)).map(p => p.id),
      batch: [], served: [], reached: false, anchor: null, offset: 0 };
  }

  function persistProgress() {
    if (!state.progress) return;
    state.userState.feeds[state.progressKey] = state.progress;
    // Begränsa historiken av filterkombinationer, utan att röra läsdata eller Guldkorn.
    const keys = Object.keys(state.userState.feeds);
    if (keys.length > 30) {
      for (const key of keys) {
        if (key !== state.progressKey && Object.keys(state.userState.feeds).length > 30) delete state.userState.feeds[key];
      }
    }
    saveUserState();
  }

  function reconcileProgress(progress) {
    const available = new Map(activePool().map(p => [p.id, p]));
    const all = postMap();
    progress.batch = [...new Set(progress.batch)].filter(id => all.has(id) && !isDormant(all.get(id)));
    progress.served = [...new Set([...progress.served, ...progress.batch])];
    const eligible = p => progress.phase === "unread" ? !isRead(p.id) : isRead(p.id);
    const served = new Set(progress.served);
    progress.queue = [...new Set(progress.queue)].filter(id => available.has(id) && !served.has(id) && eligible(available.get(id)));
    const known = new Set([...served, ...progress.queue]);
    const additions = [...available.values()].filter(p => eligible(p) && !known.has(p.id));
    if (progress.phase === "unread") progress.queue.push(...shuffle(additions).map(p => p.id));
    else progress.queue.push(...sortRead(additions).map(p => p.id));
    return progress;
  }

  function readCandidates() {
    const displayed = new Set([...feedEl.querySelectorAll("[data-post-id]")].map(el => el.dataset.postId));
    return sortRead(activePool().filter(p => isRead(p.id) && !displayed.has(p.id)));
  }

  function beginNextBatch() {
    const p = state.progress;
    p.batch = p.queue.splice(0, CHUNK_SIZE);
    p.served = [...new Set([...p.served, ...p.batch])];
    p.reached = false;
    p.anchor = null;
    p.offset = 0;
    persistProgress();
  }

  function beginReadPhase() {
    const p = state.progress;
    p.phase = "read";
    p.queue = readCandidates().map(x => x.id);
    // Läsomgången kan omfatta korn från äldre besök, men undvik dubbla kort på samma sida.
    p.served = [...new Set([...feedEl.querySelectorAll("[data-post-id]")].map(el => el.dataset.postId))];
  }

  function renderIds(ids, { dormant = false } = {}) {
    const map = postMap();
    const frag = document.createDocumentFragment();
    let first = null;
    for (const id of ids) {
      const post = map.get(id);
      if (!post) continue;
      const article = createPostElement(post, { disableReadTracking: dormant, dormant });
      if (!first) first = article;
      frag.appendChild(article);
    }
    feedEl.appendChild(frag);
    return first;
  }

  function buildQueueAndRender({ opening = false, restorePosition = false } = {}) {
    resetReadObserver();
    feedEl.replaceChildren();
    feedNoticeEl.classList.add("hidden");
    pauseCardEl.classList.add("hidden");
    $("topContinue").classList.add("hidden");
    state.dormantMode = false;
    state.dormantQueue = [];
    state.progressKey = filterKey();
    let p = state.userState.feeds[state.progressKey];
    if (!p || !Array.isArray(p.batch) || !Array.isArray(p.queue) || !Array.isArray(p.served)
        || !["unread", "read"].includes(p.phase)) p = makeProgress();
    state.progress = reconcileProgress(p);

    if (opening && p.reached) {
      // Vid en verklig omstart går vi vidare med nästa aktiva omgång.
      // Vilande innehåll öppnas däremot aldrig automatiskt.
      if (p.phase === "read" && activePool().some(x => !isRead(x.id) && !p.served.includes(x.id))) {
        state.progress = p = makeProgress();
      } else if (!p.queue.length && p.phase === "unread" && readCandidates().length) {
        beginReadPhase();
      } else if (!p.queue.length) {
        state.progress = p = makeProgress();
      }
      beginNextBatch();
    } else if (!p.batch.length && p.queue.length) {
      beginNextBatch();
    }
    persistProgress();

    if (!getFilteredPosts().length) {
      feedEl.innerHTML = '<div class="empty-state"><p><strong>Inga korn matchar ditt urval.</strong></p><button id="emptyResetBtn" type="button" class="secondary-btn">Återställ filter</button></div>';
      $("emptyResetBtn").addEventListener("click", clearAllFilters);
      return;
    }

    const anchor = restorePosition && !p.reached ? p.anchor : null;
    const offset = Number(p.offset) || 0;
    renderIds(p.batch);
    updatePausePanel();
    if (anchor) {
      const card = feedEl.querySelector(`[data-post-id="${CSS.escape(anchor)}"]`);
      if (card) window.scrollBy({ top: card.getBoundingClientRect().top - offset, behavior: "instant" });
    }
    requestAnimationFrame(checkViewport);
  }

  function updatePausePanel() {
    if (!state.progress) return;
    const p = state.progress;
    let title, description, label = "", action = "";
    const dormantCount = dormantPool().length;
    if (state.dormantMode) {
      title = state.dormantQueue.length ? "En stunds kunskap" : "Du har nått slutet på vilande korn";
      description = state.dormantQueue.length
        ? "Ta gärna en paus. Du kan fortsätta med fler vilande korn om du vill."
        : "Du kan återaktivera korn som du vill ska återkomma i flödet.";
      if (state.dormantQueue.length) {
        label = `Visa ${Math.min(CHUNK_SIZE, state.dormantQueue.length)} vilande korn till`;
        action = "dormant";
      }
    } else if (p.queue.length) {
      title = "En stunds kunskap";
      description = "Ta gärna en paus. Nästa gång fortsätter Korn där du slutade.";
      label = `Visa ${Math.min(CHUNK_SIZE, p.queue.length)} korn till`;
      action = "next";
    } else if (p.phase === "unread" && readCandidates().length) {
      title = "Dags att återupptäcka?";
      description = "Alla olästa korn i ditt nuvarande urval har visats. Ta gärna en paus eller återupptäck tidigare korn.";
      label = "Visa tidigare korn";
      action = "read";
    } else {
      title = "Du är ikapp";
      description = dormantCount
        ? "Du har nått slutet på de aktiva kornen i ditt urval. Vilande korn har lagts åt sidan efter repetition eller på eget val."
        : "Alla aktiva korn i ditt urval har visats. Fortsätt gärna en annan gång.";
    }
    state.pauseAction = action;
    pauseTitleEl.textContent = title;
    pauseTextEl.textContent = description;
    continueBtnEl.textContent = label;
    continueBtnEl.classList.toggle("hidden", !action);
    const dormantBtn = $("showDormantBtn");
    dormantBtn.textContent = state.dormantMode ? "Till aktiva korn" : `Visa vilande korn (${dormantCount})`;
    dormantBtn.classList.toggle("hidden", !state.dormantMode && (Boolean(action) || !dormantCount));
    pauseCardEl.classList.remove("hidden");
    updateTopContinue();
  }

  function updateTopContinue() {
    const show = state.view === "feed" && !state.dormantMode && state.progress?.reached &&
      ["next", "read"].includes(state.pauseAction) && window.scrollY < 160;
    $("topContinue").classList.toggle("hidden", !show);
    if (show) $("topContinueBtn").textContent = continueBtnEl.textContent + " ↓";
  }

  function scrollToCard(card) {
    if (!card) { pauseCardEl.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" }); return; }
    const headerHeight = document.querySelector(".topbar").getBoundingClientRect().height;
    // Flytta fokus utan att förlora den nya positionen för tangentbordsanvändare.
    card.tabIndex = -1;
    card.focus({ preventScroll: true });
    window.scrollBy({ top: card.getBoundingClientRect().top - headerHeight - 10, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }

  function handlePauseContinue() {
    if (state.view !== "feed") return;
    if (state.dormantMode) {
      if (state.pauseAction !== "dormant") return;
      const ids = state.dormantQueue.splice(0, CHUNK_SIZE);
      state.dormantReached = false;
      const first = renderIds(ids, { dormant: true });
      updatePausePanel();
      scrollToCard(first);
      return;
    }
    if (!["next", "read"].includes(state.pauseAction)) return;
    if (state.pauseAction === "read") beginReadPhase();
    // Behåll de tidigare korten där de ligger. Nästa omgång läggs till nedanför.
    beginNextBatch();
    $("topContinue").classList.add("hidden");
    const first = renderIds(state.progress.batch);
    updatePausePanel();
    scrollToCard(first);
  }

  function showDormant() {
    if (state.dormantMode) {
      buildQueueAndRender();
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    const pool = sortRead(dormantPool());
    if (!pool.length) return;
    state.dormantMode = true;
    clearReadTimers();
    // Ett korn som nyss blev vilande får inte finnas dubbelt på samma sida.
    const dormantIds = new Set(pool.map(p => p.id));
    for (const el of feedEl.querySelectorAll("[data-post-id]")) {
      if (dormantIds.has(el.dataset.postId)) {
        state.readVisible.delete(el);
        readObserver?.unobserve(el);
        el.remove();
      }
    }
    state.dormantQueue = pool.map(p => p.id);
    state.dormantReached = false;
    const section = document.createElement("div");
    section.className = "feed-notice dormant-heading";
    section.textContent = "Vilande korn · återaktivera om du vill se dem i det vanliga flödet.";
    feedEl.append(section);
    const ids = state.dormantQueue.splice(0, CHUNK_SIZE);
    const first = renderIds(ids, { dormant: true });
    updatePausePanel();
    scrollToCard(first);
  }

  function updateArchiveButton(btn, post) {
    const dormant = isDormant(post);
    const wasDormant = btn.dataset.dormantCard === "true";
    btn.textContent = dormant ? "Aktivera igen" : "Lägg vilande";
    btn.setAttribute("aria-label", dormant ? "Återaktivera kornet" : "Lägg kornet vilande");
    btn.classList.toggle("is-dormant", dormant || wasDormant);
  }

  function addArchiveButton(article, post, options) {
    if (options.disableReadTracking && !options.dormant) return;
    if (article.querySelector("[data-archive-id]")) return;
    let footer = article.querySelector(".post-footer");
    if (!footer) {
      footer = document.createElement("div");
      footer.className = "post-footer archive-footer";
      article.appendChild(footer);
    }
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "archive-btn";
    btn.dataset.archiveId = post.id;
    btn.dataset.dormantCard = String(Boolean(options.dormant));
    updateArchiveButton(btn, post);
    footer.prepend(btn);
    btn.addEventListener("click", () => {
      if (isDormant(post)) {
        reactivate(post);
        showToast("Kornet är aktivt igen");
        if (options.dormant) article.remove();
        else updateArchiveButton(btn, post);
      } else {
        state.userState.reactivated = state.userState.reactivated.filter(id => id !== post.id);
        state.userState.archived.push(post.id);
        clearTimeout(state.readTimers.get(post.id));
        state.readTimers.delete(post.id);
        showToast("Kornet ligger nu vilande");
        // Om det återfinns i flera filterköer hanteras det också vid nästa återläsning.
        feedEl.querySelectorAll(`[data-post-id="${CSS.escape(post.id)}"]`).forEach(el => {
          state.readVisible.delete(el); readObserver?.unobserve(el); el.remove();
        });
        state.progress.batch = state.progress.batch.filter(id => id !== post.id);
      }
      state.progress.queue = state.progress.queue.filter(id => id !== post.id);
      state.dormantQueue = state.dormantQueue.filter(id => id !== post.id);
      persistProgress();
      updatePausePanel();
    });
  }

  function rememberAnchor() {
    if (!state.progress || state.progress.reached || state.view !== "feed" || state.dormantMode) return;
    const top = document.querySelector(".topbar").getBoundingClientRect().bottom;
    const cards = [...feedEl.querySelectorAll("[data-post-id]")].filter(el => state.progress.batch.includes(el.dataset.postId));
    const visible = cards.find(el => el.getBoundingClientRect().bottom > top && el.getBoundingClientRect().top < window.innerHeight);
    if (visible) {
      const offset = Math.round(visible.getBoundingClientRect().top);
      if (state.progress.anchor !== visible.dataset.postId || Math.abs(state.progress.offset - offset) > 20) {
        state.progress.anchor = visible.dataset.postId;
        state.progress.offset = offset;
        persistProgress();
      }
    }
  }

  function checkViewport() {
    if (state.view !== "feed" || document.hidden || !state.progress || !filterPanelEl.classList.contains("hidden")) return;
    checkReadVisibility();
    if (!pauseCardEl.classList.contains("hidden")) {
      const r = pauseCardEl.getBoundingClientRect();
      const top = document.querySelector(".topbar").getBoundingClientRect().bottom;
      const visible = Math.max(0, Math.min(r.bottom, window.innerHeight) - Math.max(r.top, top));
      if (r.height > 0 && visible >= Math.min(80, r.height / 2)) {
        if (!state.dormantMode && !state.progress?.reached) {
          state.progress.reached = true;
          persistProgress();
        } else if (state.dormantMode) state.dormantReached = true;
      }
    }
    rememberAnchor();
    updateTopContinue();
  }

  function setupPauseTracking() {
    pauseObserver?.disconnect();
    pauseObserver = new IntersectionObserver(() => checkViewport(), { threshold: [0, 0.25, 0.6, 1] });
    pauseObserver.observe(pauseCardEl);
    window.addEventListener("scroll", () => {
      if (scrollFrame) return;
      scrollFrame = requestAnimationFrame(() => { scrollFrame = 0; checkViewport(); });
    }, { passive: true });
    window.addEventListener("resize", checkViewport);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) { clearReadTimers(); rememberAnchor(); persistProgress(); }
      else checkViewport();
    });
    window.addEventListener("pagehide", () => { rememberAnchor(); persistProgress(); clearReadTimers(); });
  }

  /* ==========================================
     Guldkorn-vy (slår upp ID:n i allPosts)
     ========================================== */
  function buildItemLookup() {
    const map = new Map();
    state.allPosts.forEach((p) => {
      map.set(p.id, { kind: "post", post: p });
      if (Array.isArray(p.items)) {
        const subKey = getPostSubjects(p)[0] || "ry";
        const meta = getSubjectMeta(subKey);
        const ttsCode = p.ttsLang !== undefined ? p.ttsLang : (meta.tts || "");
        p.items.forEach((it) => {
          if (it.itemId) {
            map.set(it.itemId, { kind: "item", item: it, meta, ttsCode, post: p });
          }
        });
      }
    });
    return map;
  }

  function savedMatches(entry) {
    if (state.typeFilter !== "all" && getPostTypeGroup(entry.post) !== state.typeFilter) return false;
    if (state.subjectFilterMode === "subset" && !getPostSubjects(entry.post).some(s => state.subjectSelection.has(s))) return false;
    if (state.selectedTag && !(entry.post.tags || []).some(t => String(t).toLowerCase() === state.selectedTag.toLowerCase())) return false;
    return true;
  }

  function makeSavedEntry(id, entry) {
    let card;
    if (entry.kind === "post") {
      card = createPostElement(entry.post, { disableReadTracking: true });
    } else {
      const { item, meta, ttsCode } = entry;
      const prompt = item.prompt || item.word || "";
      const answer = item.answer || item.translation || "";
      const pronunciation = item.pronunciation || "";
      const color = getItemColor(item);
      const label = getItemLabel(item);
      const prefix = meta.flag || meta.code;
      card = document.createElement("div");
      card.className = "saved-item-card";
      card.dataset.color = color;
      card.innerHTML = `
        <div class="exercise-stage-top" style="margin-bottom:0.4rem;">
          <span class="exercise-corner">
            <span>${escapeHtml(prefix)} · ${escapeHtml(meta.label)}</span>
            ${label ? `<span class="item-label-badge">${escapeHtml(label)}</span>` : ""}
          </span>
          <div class="summary-item-actions">
            ${ttsCode ? '<button class="audio-btn small" type="button" aria-label="Lyssna">🔊</button>' : ""}
            <button class="reaction-btn is-active" type="button" aria-label="Ta bort från Guldkorn" data-save-id="${escapeHtml(id)}" data-save-mode="icon" aria-pressed="true">◆</button>
          </div>
        </div>
        <div style="font-size:1.15rem;font-weight:700;">${escapeHtml(prompt)}</div>
        <div style="font-size:0.95rem;color:#2f3532;">${escapeHtml(answer)}</div>
        ${pronunciation ? `<div class="summary-pron" style="margin-top:0.2rem;">${escapeHtml(pronunciation)}</div>` : ""}
        ${item.note ? `<div class="muted" style="margin-top:0.28rem;font-size:0.84rem;">${escapeHtml(item.note)}</div>` : ""}
      `;
      card.querySelector(".audio-btn")?.addEventListener("click", () => speakText(prompt, ttsCode));
      bindCardMetaEvents(card);
    }
    card.dataset.savedEntry = id;
    return card;
  }

  function updateSavedNotice(lookup) {
    savedListEl.querySelectorAll(".saved-view-notice").forEach(el => el.remove());
    const missing = state.userState.saved.filter(id => !lookup.has(id)).length;
    if (!savedListEl.querySelector("[data-saved-entry]")) {
      const empty = document.createElement("div");
      empty.className = "empty-state saved-view-notice";
      empty.innerHTML = state.userState.saved.length
        ? (missing === state.userState.saved.length
            ? '<p><strong>Inga av dina sparade korn finns i det inlästa innehållet just nu.</strong></p>'
            : '<p><strong>Inga guldkorn matchar ditt urval.</strong></p><button class="secondary-btn" type="button">Återställ filter</button>')
        : '<p><strong>Inga guldkorn sparade ännu.</strong></p><p>Tryck på <em>◇ Spara</em> på ett inlägg eller övningskort.</p>';
      empty.querySelector("button")?.addEventListener("click", clearAllFilters);
      savedListEl.append(empty);
    }
    if (missing > 0) {
      const note = document.createElement("p");
      note.className = "feed-notice saved-view-notice";
      note.textContent = `${missing} sparade korn saknas i det aktuella innehållet. De sparade referenserna finns kvar.`;
      savedListEl.append(note);
    }
  }

  function renderSavedView() {
    savedListEl.replaceChildren();
    const lookup = buildItemLookup();
    for (const id of state.userState.saved) {
      const entry = lookup.get(id);
      if (entry && savedMatches(entry)) savedListEl.append(makeSavedEntry(id, entry));
    }
    updateSavedNotice(lookup);
  }

  function updateSavedEntry(id) {
    const lookup = buildItemLookup();
    const present = savedListEl.querySelector(`[data-saved-entry="${CSS.escape(id)}"]`);
    const entry = lookup.get(id);
    if (!isSaved(id)) {
      if (present?.contains(document.activeElement)) {
        const next = present.nextElementSibling || present.previousElementSibling;
        (next?.querySelector("button") || $("savedToggleBtn")).focus({ preventScroll: true });
      }
      present?.remove();
    } else if (!present && entry && savedMatches(entry)) {
      const index = state.userState.saved.indexOf(id);
      const next = [...savedListEl.querySelectorAll("[data-saved-entry]")].find(el => state.userState.saved.indexOf(el.dataset.savedEntry) > index);
      savedListEl.insertBefore(makeSavedEntry(id, entry), next || null);
    }
    syncFilterUI();
    updateSavedNotice(lookup);
  }

  /* ==========================================
     Vyer & händelser
     ========================================== */
  function switchView(viewName) {
    closeFilterPanel(false);
    if (!state.contentReady || state.view === viewName) return;
    if (state.view === "feed") rememberAnchor();
    else state.savedFilters = { type: state.typeFilter, subjectMode: state.subjectFilterMode, subjects: [...state.subjectSelection], tag: state.selectedTag };
    state.view = viewName;
    const saved = viewName === "saved";
    if (saved) {
      const f = state.savedFilters;
      state.typeFilter = f.type;
      state.subjectFilterMode = f.subjectMode;
      state.subjectSelection = new Set(f.subjects);
      state.selectedTag = f.tag;
      clearReadTimers();
    } else restoreFilters();
    feedViewEl.classList.toggle("hidden", saved);
    savedViewEl.classList.toggle("hidden", !saved);
    $("savedToggleBtn").setAttribute("aria-pressed", String(saved));
    syncFilterUI();
    if (saved) renderSavedView();
    window.scrollTo({ top: 0, behavior: "instant" });
    if (!saved) requestAnimationFrame(checkViewport);
  }

  function bindEvents() {
    $("brandBtn").addEventListener("click", () => {
      if (!filterPanelEl.classList.contains("hidden")) closeFilterPanel(false);
      if (state.view !== "feed") switchView("feed");
      if (state.dormantMode) buildQueueAndRender();
      window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    });
    $("savedToggleBtn").addEventListener("click", () => switchView(state.view === "saved" ? "feed" : "saved"));
    $("backToFeedBtn").addEventListener("click", () => switchView("feed"));
    continueBtnEl.addEventListener("click", handlePauseContinue);
    $("topContinueBtn").addEventListener("click", handlePauseContinue);
    $("showDormantBtn").addEventListener("click", showDormant);
    $("backToTopBtn").addEventListener("click", () => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" }));
    filterPanelToggleBtnEl.addEventListener("click", e => { e.stopPropagation(); toggleFilterPanel(); });
    $("applySubjectsBtn").addEventListener("click", () => closeFilterPanel(true));
    $("allSubjectsBtn").addEventListener("click", () => {
      const available = getAvailableSubjects();
      state.subjectDraft = state.subjectDraft.size === available.length ? new Set() : new Set(available);
      renderFilterPanel();
    });
    document.addEventListener("click", e => {
      if (!filterPanelEl.classList.contains("hidden") && !e.composedPath().includes(filterPanelEl) && !e.composedPath().includes(filterPanelToggleBtnEl)) closeFilterPanel(false);
    });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && !filterPanelEl.classList.contains("hidden")) {
        closeFilterPanel(false);
        filterPanelToggleBtnEl.focus();
      }
    });
  }

  function updateOfflineNotice() {
    const off = navigator.onLine === false;
    $("offlineNotice").textContent = state.cachedContent
      ? "Visar senast hämtade innehåll."
      : off ? "Offline · Visar inläst innehåll." : "";
    $("offlineNotice").classList.toggle("hidden", !off && !state.cachedContent);
  }

  async function init() {
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    updateSavedCount();
    bindEvents();
    window.addEventListener("offline", updateOfflineNotice);
    window.addEventListener("online", updateOfflineNotice);
    setupReadObserver();
    setupPauseTracking();

    if ("speechSynthesis" in window) {
      refreshVoices();
      window.speechSynthesis.addEventListener("voiceschanged", refreshVoices);
    }

    try {
      const data = await KornData.loadContent(document.baseURI);
      SUBJECTS = KornData.subjectMap(data.subjects);
      state.allPosts = data.posts;
      state.cachedContent = data.cached;
      state.contentReady = true;
      updateOfflineNotice();
      reconcileSavedIds();
      state.activePosts = state.allPosts.filter((p) => isPostActive(p));
      restoreFilters();
      syncFilterUI();
      buildQueueAndRender({ opening: true, restorePosition: true });
    } catch (err) {
      feedEl.innerHTML = `
        <div class="empty-state">
          <p><strong>Kunde inte ladda innehållet.</strong></p>
          <p>${escapeHtml(err.message)}</p>
        </div>
      `;
    }

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").then(reg => reg.update()).catch(() => {});
    }
  }

  init();
})();
