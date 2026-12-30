(() => {
  "use strict";

  /* ==========================================
     Ämnesregister (flaggor för språk, rutor för övriga)
     Lägg enkelt till nya ämnen här vid behov.
     ========================================== */
  const SUBJECTS = {
    ry:      { code: "Ry", flag: "🇷🇺", label: "Ryska",     group: "lang", tts: "ru-RU" },
    is:      { code: "Is", flag: "🇮🇸", label: "Isländska", group: "lang", tts: "is-IS" },
    ty:      { code: "Ty", flag: "🇩🇪", label: "Tyska",     group: "lang", tts: "de-DE" },
    ke:      { code: "Ke", label: "Kemi",      group: "sci" },
    fy:      { code: "Fy", label: "Fysik",     group: "sci" },
    bi:      { code: "Bi", label: "Biologi",   group: "sci" },
    ma:      { code: "Ma", label: "Matematik", group: "sci" },
    te:      { code: "Te", label: "Teknik",    group: "sci" },
    hi:      { code: "Hi", label: "Historia",  group: "hum" },
    mu:      { code: "Mu", label: "Musik",     group: "hum" },
    pubquiz: { code: "pq", label: "Pubquiz",   group: "quiz", isPubquiz: true }
  };

  const TYPE_DEFS = [
    { key: "textcard", label: "Textkort" },
    { key: "exercise", label: "Övningar" },
    { key: "quiz",     label: "Quiz" },
    { key: "post",     label: "Bildinlägg" }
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

  const STORAGE_KEY = "korn_state_v1";
  const PAUSE_INTERVAL = 40;
  const CHUNK_SIZE = 10;
  const READ_DWELL_MS = 2000;

  const state = {
    allPosts: [],
    activePosts: [],
    selectedTypes: new Set(),       // Tomt = alla typer (ELLER inom typer)
    subjectFilterMode: "all",       // "all" | "subset"
    subjectSelection: new Set(),    // Används när subjectFilterMode === "subset" (ELLER inom ämnen)
    selectedTag: "",                // Klickbar #tagg från kort (OCH)
    view: "feed",
    userState: loadUserState(),
    sessionQueue: [],
    shownCount: 0,
    nextPauseAt: PAUSE_INTERVAL,
    isPaused: false,
    pauseReason: "limit",
    voices: [],
    readTimers: new Map()
  };

  const $ = (id) => document.getElementById(id);
  const feedEl = $("feed");
  const filterPanelToggleBtnEl = $("filterPanelToggleBtn");
  const filterRatioBadgeEl = $("filterRatioBadge");
  const filterActiveDotEl = $("filterActiveDot");
  const filterPanelEl = $("filterPanel");
  const filterTypeListEl = $("filterTypeList");
  const clearTypesBtnEl = $("clearTypesBtn");
  const filterPanelSubjectCountEl = $("filterPanelSubjectCount");
  const filterCheckboxListEl = $("filterCheckboxList");
  const activeFilterStripEl = $("activeFilterStrip");
  const feedNoticeEl = $("feedNotice");
  const pauseCardEl = $("pauseCard");
  const pauseTitleEl = $("pauseTitle");
  const pauseTextEl = $("pauseText");
  const continueBtnEl = $("continueBtn");
  const sentinelEl = $("scrollSentinel");
  const feedViewEl = $("feedView");
  const savedViewEl = $("savedView");
  const savedListEl = $("savedList");
  const savedCountEl = $("savedCount");
  const toastEl = $("toast");

  let toastTimer = null;
  let scrollObserver = null;
  let readObserver = null;

  /* ==========================================
     Lokal lagring (endast ID:n och lästdatum)
     ========================================== */
  function loadUserState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { saved: [], read: {} };
      const parsed = JSON.parse(raw);
      return {
        saved: Array.isArray(parsed.saved) ? parsed.saved : [],
        read: parsed.read && typeof parsed.read === "object" ? parsed.read : {}
      };
    } catch {
      return { saved: [], read: {} };
    }
  }

  function saveUserState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.userState));
    } catch {
      // Ignorera om lokal lagring inte är tillgänglig
    }
  }

  function isSaved(id) {
    return state.userState.saved.includes(id);
  }

  function toggleSaved(id, label = "Sparat") {
    const idx = state.userState.saved.indexOf(id);
    if (idx >= 0) {
      state.userState.saved.splice(idx, 1);
      showToast("Borttaget från Guldkorn");
    } else {
      state.userState.saved.unshift(id);
      showToast(`${label} som guldkorn ★`);
    }
    saveUserState();
    updateSavedCount();
    syncSaveButtons(id);
  }

  function isRead(postId) {
    return Boolean(state.userState.read[postId]);
  }

  function markAsRead(postId) {
    if (!postId) return;
    const today = getLocalISODate();
    const wasAlreadyRead = Boolean(state.userState.read[postId]);
    state.userState.read[postId] = today;
    saveUserState();

    if (!wasAlreadyRead) {
      document.querySelectorAll(`[data-read-indicator="${CSS.escape(postId)}"]`).forEach((el) => {
        el.classList.remove("hidden");
      });
    }
  }

  function updateSavedCount() {
    savedCountEl.textContent = String(state.userState.saved.length);
  }

  function syncSaveButtons(id) {
    const saved = isSaved(id);
    document.querySelectorAll(`[data-save-id="${CSS.escape(id)}"]`).forEach((btn) => {
      btn.classList.toggle("is-active", saved);
      if (btn.dataset.saveMode === "icon") {
        btn.textContent = saved ? "★" : "☆";
      } else {
        btn.textContent = saved ? "★ Sparad" : "☆ Spara";
      }
    });
  }

  function reconcileSavedIds() {
    const validIds = new Set();
    state.allPosts.forEach((p) => {
      validIds.add(p.id);
      if (Array.isArray(p.items)) {
        p.items.forEach((it) => {
          if (it.itemId) validIds.add(it.itemId);
        });
      }
    });
    const pruned = state.userState.saved.filter((id) => validIds.has(id));
    if (pruned.length !== state.userState.saved.length) {
      state.userState.saved = pruned;
      saveUserState();
    }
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

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2000);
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
    if (meta.flag) return `<span class="el-flag" aria-hidden="true">${meta.flag}</span>`;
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
    state.activePosts.forEach((p) => getPostSubjects(p).forEach((s) => present.add(s)));

    const knownOrder = Object.keys(SUBJECTS);
    const ordered = knownOrder.filter((k) => present.has(k));
    const extras = [...present].filter((k) => !knownOrder.includes(k)).sort();
    return [...ordered, ...extras];
  }

  function getAvailableTypes() {
    const present = new Set(state.activePosts.map((p) => getPostType(p)));
    return TYPE_DEFS.filter((t) => present.has(t.key));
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

  function closeFilterPanel() {
    filterPanelEl.classList.add("hidden");
    filterPanelToggleBtnEl.setAttribute("aria-expanded", "false");
  }

  function toggleFilterPanel() {
    const willOpen = filterPanelEl.classList.contains("hidden");
    filterPanelEl.classList.toggle("hidden", !willOpen);
    filterPanelToggleBtnEl.setAttribute("aria-expanded", String(willOpen));
    if (willOpen) renderFilterPanel();
  }

  function renderFilterButtonState() {
    const { selectedCount, total } = getSubjectCounts();
    const isSubSubset = state.subjectFilterMode === "subset" && selectedCount < total;
    const hasTypeOrTag = state.selectedTypes.size > 0 || Boolean(state.selectedTag);
    const hasAny = isSubSubset || hasTypeOrTag;

    filterPanelToggleBtnEl.classList.toggle("has-filter", hasAny);

    if (isSubSubset) {
      filterRatioBadgeEl.textContent = `${selectedCount}/${total}`;
      filterRatioBadgeEl.classList.remove("hidden");
    } else {
      filterRatioBadgeEl.textContent = "";
      filterRatioBadgeEl.classList.add("hidden");
    }

    filterActiveDotEl.classList.toggle("hidden", !hasTypeOrTag);
  }

  function renderFilterPanel() {
    // Nivå 1: Inläggstyper (visas som taggknappar)
    const availableTypes = getAvailableTypes();
    filterTypeListEl.innerHTML = availableTypes.map((t) => {
      const active = state.selectedTypes.has(t.key);
      return `
        <button
          type="button"
          class="type-chip ${active ? "is-active" : ""}"
          data-filter-type="${escapeHtml(t.key)}"
          aria-pressed="${active}"
        >${escapeHtml(t.label)}</button>
      `;
    }).join("");

    clearTypesBtnEl.classList.toggle("hidden", state.selectedTypes.size === 0);

    filterTypeListEl.querySelectorAll("[data-filter-type]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.filterType;
        if (state.selectedTypes.has(key)) state.selectedTypes.delete(key);
        else state.selectedTypes.add(key);
        syncFilterUI();
        buildQueueAndRender();
      });
    });

    // Nivå 2: Ämnen inkl. Pubquiz (kryssrutor)
    const { available, selectedCount, total } = getSubjectCounts();
    filterPanelSubjectCountEl.textContent = `(${selectedCount}/${total})`;

    filterCheckboxListEl.innerHTML = available.map((key) => {
      const meta = getSubjectMeta(key);
      const checked = isSubjectActive(key);
      const symHtml = meta.isPubquiz
        ? BEER_SVG
        : meta.flag
          ? meta.flag
          : escapeHtml(meta.code);
      return `
        <label class="filter-check-item">
          <input type="checkbox" data-panel-subject="${escapeHtml(key)}" ${checked ? "checked" : ""} />
          <span class="filter-check-sym ${meta.flag ? "is-flag" : ""}">${symHtml}</span>
          <span>${escapeHtml(meta.label)}</span>
        </label>
      `;
    }).join("");

    filterCheckboxListEl.querySelectorAll("[data-panel-subject]").forEach((cb) => {
      cb.addEventListener("change", () => {
        handlePanelCheckboxChange(cb.dataset.panelSubject, cb.checked);
      });
    });
  }

  function handlePanelCheckboxChange(key, isChecked) {
    const available = getAvailableSubjects();

    if (state.subjectFilterMode === "all") {
      if (!isChecked) {
        state.subjectFilterMode = "subset";
        state.subjectSelection = new Set(available.filter((k) => k !== key));
      }
    } else {
      if (isChecked) state.subjectSelection.add(key);
      else state.subjectSelection.delete(key);

      if (available.length > 0 && available.every((k) => state.subjectSelection.has(k))) {
        state.subjectFilterMode = "all";
        state.subjectSelection.clear();
      }
    }

    syncFilterUI();
    buildQueueAndRender();
  }

  function toggleSubjectFromCard(key) {
    if (state.view !== "feed") switchView("feed");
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

    syncFilterUI();
    buildQueueAndRender();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function removeSubjectFromStrip(key) {
    const available = getAvailableSubjects();
    if (state.subjectFilterMode === "all") {
      state.subjectFilterMode = "subset";
      state.subjectSelection = new Set(available.filter((k) => k !== key));
    } else {
      state.subjectSelection.delete(key);
    }
    showToast(`Tog bort ${getSubjectMeta(key).label}`);
    syncFilterUI();
    buildQueueAndRender();
  }

  function toggleTagFilter(tag) {
    if (state.view !== "feed") switchView("feed");
    const norm = String(tag || "").trim();
    if (!norm) return;
    if (state.selectedTag.toLowerCase() === norm.toLowerCase()) {
      state.selectedTag = "";
    } else {
      state.selectedTag = norm;
      showToast(`Filtrerar på #${norm}`);
    }
    syncFilterUI();
    buildQueueAndRender();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function clearAllFilters() {
    state.selectedTypes.clear();
    state.subjectFilterMode = "all";
    state.subjectSelection.clear();
    state.selectedTag = "";
    syncFilterUI();
    buildQueueAndRender();
  }

  function renderActiveFilterStrip() {
    const { available, selectedCount, total } = getSubjectCounts();
    const isSubSubset = state.subjectFilterMode === "subset" && selectedCount < total;
    const hasTypes = state.selectedTypes.size > 0;
    const hasTag = Boolean(state.selectedTag);

    if (!isSubSubset && !hasTypes && !hasTag) {
      activeFilterStripEl.classList.add("hidden");
      activeFilterStripEl.innerHTML = "";
      return;
    }

    const items = [];

    if (hasTypes) {
      state.selectedTypes.forEach((tKey) => {
        items.push(
          `<button type="button" class="filter-type-pill" data-remove-type="${escapeHtml(tKey)}" title="Ta bort ${escapeHtml(getTypeLabel(tKey))}">${escapeHtml(getTypeLabel(tKey))} ×</button>`
        );
      });
    }

    if (isSubSubset) {
      if (selectedCount === 0) {
        items.push(`<span class="muted" style="font-size:0.8rem;">Inga ämnen valda</span>`);
      } else {
        available
          .filter((k) => state.subjectSelection.has(k))
          .forEach((k) => {
            const meta = getSubjectMeta(k);
            items.push(`
              <button
                type="button"
                class="el-tile is-mini"
                data-group="${escapeHtml(meta.group)}"
                data-remove-subject="${escapeHtml(k)}"
                title="Ta bort ${escapeHtml(meta.label)} från filtret"
              >
                <span class="el-sym">${renderSubjectSymbol(meta)}</span>
                <span class="el-label">${escapeHtml(meta.label)}</span>
              </button>
            `);
          });
      }
    }

    if (hasTag) {
      items.push(
        `<button type="button" class="filter-tag-pill" id="removeTagFilterBtn">#${escapeHtml(state.selectedTag)} ×</button>`
      );
    }

    activeFilterStripEl.innerHTML = `
      <div class="active-strip-items">${items.join("")}</div>
      <button type="button" class="clear-filters-btn" id="clearAllFiltersBtn">Rensa</button>
    `;
    activeFilterStripEl.classList.remove("hidden");

    activeFilterStripEl.querySelectorAll("[data-remove-type]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedTypes.delete(btn.dataset.removeType);
        syncFilterUI();
        buildQueueAndRender();
      });
    });

    activeFilterStripEl.querySelectorAll("[data-remove-subject]").forEach((btn) => {
      btn.addEventListener("click", () => removeSubjectFromStrip(btn.dataset.removeSubject));
    });

    const rmTag = $("removeTagFilterBtn");
    if (rmTag) rmTag.addEventListener("click", () => toggleTagFilter(state.selectedTag));
    $("clearAllFiltersBtn").addEventListener("click", clearAllFilters);
  }

  function syncFilterUI() {
    renderFilterButtonState();
    if (!filterPanelEl.classList.contains("hidden")) {
      renderFilterPanel();
    }
    renderActiveFilterStrip();
  }

  function getFilteredPosts() {
    return state.activePosts.filter((post) => {
      if (state.selectedTypes.size > 0) {
        if (!state.selectedTypes.has(getPostType(post))) return false;
      }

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
  function setupReadObserver() {
    if (readObserver) readObserver.disconnect();
    readObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const postId = entry.target.dataset.observeRead;
          if (!postId || isRead(postId)) return;

          if (entry.isIntersecting) {
            if (!state.readTimers.has(postId)) {
              const timer = setTimeout(() => {
                markAsRead(postId);
                state.readTimers.delete(postId);
              }, READ_DWELL_MS);
              state.readTimers.set(postId, timer);
            }
          } else if (state.readTimers.has(postId)) {
            clearTimeout(state.readTimers.get(postId));
            state.readTimers.delete(postId);
          }
        });
      },
      { threshold: 0.55 }
    );
  }

  function clearReadTimers() {
    state.readTimers.forEach((t) => clearTimeout(t));
    state.readTimers.clear();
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
        <span class="read-check ${readDone ? "" : "hidden"}" data-read-indicator="${escapeHtml(post.id)}" title="Läst">✓</span>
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

  function renderPostFooter(postId) {
    const saved = isSaved(postId);
    return `
      <div class="post-footer">
        <button class="reaction-btn ${saved ? "is-active" : ""}" type="button" data-save-id="${escapeHtml(postId)}" data-save-mode="full">
          ${saved ? "★ Sparad" : "☆ Spara"}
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
        ${renderPostFooter(post.id)}
      `;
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
        ${renderPostFooter(post.id)}
      `;
      if (!options.disableReadTracking && readObserver) {
        article.dataset.observeRead = post.id;
        readObserver.observe(article);
      }
      bindCardMetaEvents(article);
    } else if (type === "quiz") {
      renderQuizCard(article, post, isPubquiz, options);
    } else if (type === "exercise") {
      renderExerciseCard(article, post, options);
    }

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
        `;
        explEl.classList.remove("hidden");
        bindCardMetaEvents(explEl);

        if (!options.disableReadTracking) markAsRead(post.id);
      });
    });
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
      const readDone = isRead(post.id) || completedOnce;
      const displayDate = formatPostDate(post.createdAt);
      article.innerHTML = `
        <div class="exercise-teaser-meta">
          <span class="post-date" title="${escapeHtml(post.createdAt || "")}">
            <span class="read-check ${readDone ? "" : "hidden"}" data-read-indicator="${escapeHtml(post.id)}" title="Läst">✓</span>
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
      `;

      article.querySelector(".exercise-teaser").addEventListener("click", () => {
        if (items.length > 0) showStep(0);
      });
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
              <span>${meta.flag ? `${meta.flag} ` : ""}${escapeHtml(meta.label)}</span>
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
            <button class="reaction-btn ${saved ? "is-active" : ""}" type="button" data-save-id="${escapeHtml(item.itemId)}" data-save-mode="full">
              ${saved ? "★ Sparad" : "☆ Spara"}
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
            <span class="exercise-corner">${meta.flag ? `${meta.flag} ` : ""}${escapeHtml(meta.label)} · Översikt</span>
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
                    <button class="reaction-btn ${saved ? "is-active" : ""}" type="button" data-save-id="${escapeHtml(item.itemId)}" data-save-mode="icon" aria-label="Spara som guldkorn">
                      ${saved ? "★" : "☆"}
                    </button>
                  </div>
                </li>
              `;
            }).join("")}
          </ul>
          ${postTags.length > 0 ? `<div class="revealed-tags" style="margin-bottom:0.9rem;">${renderTagChips(postTags)}</div>` : ""}
          <div class="exercise-controls">
            <button class="secondary-btn repeat-btn" type="button">Öva igen</button>
            <button class="primary-btn done-btn" type="button">Klar</button>
          </div>
        </div>
      `;

      article.querySelectorAll("[data-speak]").forEach((btn) => {
        btn.addEventListener("click", () => speakText(btn.dataset.speak, ttsCode));
      });
      bindCardMetaEvents(article);
      article.querySelector(".repeat-btn").addEventListener("click", () => showStep(0));
      article.querySelector(".done-btn").addEventListener("click", showTeaser);
    }

    showTeaser();
  }

  /* ==========================================
     Flödesmotor (olästa först, smart paus)
     ========================================== */
  function buildQueueAndRender(forceIncludeRead = false) {
    clearReadTimers();
    feedEl.innerHTML = "";
    pauseCardEl.classList.add("hidden");
    feedNoticeEl.classList.add("hidden");
    state.shownCount = 0;
    state.nextPauseAt = PAUSE_INTERVAL;
    state.isPaused = false;

    const pool = getFilteredPosts();
    if (pool.length === 0) {
      const noSubjects = state.subjectFilterMode === "subset" && state.subjectSelection.size === 0;
      const emptyMsg = noSubjects
        ? "Inga ämnen valda just nu."
        : "Inga inlägg matchar din filterkombination just nu.";
      feedEl.innerHTML = `
        <div class="empty-state">
          <p><strong>${emptyMsg}</strong></p>
          <p>Ändra urvalet i <em>Filter</em> eller nollställ för att se fler korn.</p>
          <button type="button" class="secondary-btn" id="emptyResetBtn" style="margin-top:0.5rem;">Rensa alla filter</button>
        </div>
      `;
      const rb = $("emptyResetBtn");
      if (rb) rb.addEventListener("click", clearAllFilters);
      return;
    }

    const unread = shuffle(pool.filter((p) => !isRead(p.id)));
    const readSortedOldestFirst = pool
      .filter((p) => isRead(p.id))
      .sort((a, b) => String(state.userState.read[a.id] || "").localeCompare(String(state.userState.read[b.id] || "")));

    if (!forceIncludeRead && unread.length > 0) {
      state.sessionQueue = unread;
    } else {
      state.sessionQueue = shuffle(readSortedOldestFirst.length > 0 ? readSortedOldestFirst : pool);
      if (!forceIncludeRead && unread.length === 0 && pool.length > 0) {
        feedNoticeEl.textContent = "Alla inlägg här är lästa – visar ett omblandat urval.";
        feedNoticeEl.classList.remove("hidden");
      }
    }

    appendChunk();
  }

  function appendChunk() {
    if (state.isPaused || state.view !== "feed") return;

    const remainingLimit = state.nextPauseAt - state.shownCount;
    const toAdd = Math.min(CHUNK_SIZE, remainingLimit, state.sessionQueue.length);

    if (toAdd <= 0) {
      if (state.sessionQueue.length === 0) {
        triggerPause("caughtup");
      } else {
        triggerPause("limit");
      }
      return;
    }

    const frag = document.createDocumentFragment();
    for (let i = 0; i < toAdd; i++) {
      const post = state.sessionQueue.shift();
      if (!post) break;
      frag.appendChild(createPostElement(post));
      state.shownCount++;
    }
    feedEl.appendChild(frag);

    if (state.sessionQueue.length === 0) {
      triggerPause("caughtup");
    } else if (state.shownCount >= state.nextPauseAt) {
      triggerPause("limit");
    }
  }

  function triggerPause(reason) {
    state.isPaused = true;
    state.pauseReason = reason;
    if (reason === "caughtup") {
      const poolSize = getFilteredPosts().length;
      if (poolSize === 1) {
        pauseCardEl.classList.add("hidden");
        return;
      }
      pauseTitleEl.textContent = "Du är ikapp";
      pauseTextEl.textContent = "Alla olästa korn i det här urvalet har visats.";
      continueBtnEl.textContent = "Blanda om allt";
    } else {
      pauseTitleEl.textContent = `${state.shownCount} korn visade`;
      pauseTextEl.textContent = "Bra skroll! Vill du fortsätta vidare eller ta en paus?";
      continueBtnEl.textContent = "Fortsätt";
    }
    pauseCardEl.classList.remove("hidden");
  }

  function handlePauseContinue() {
    if (state.pauseReason === "caughtup") {
      buildQueueAndRender(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      state.isPaused = false;
      state.nextPauseAt += PAUSE_INTERVAL;
      pauseCardEl.classList.add("hidden");
      appendChunk();
    }
  }

  function setupInfiniteScroll() {
    if (scrollObserver) scrollObserver.disconnect();
    scrollObserver = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !state.isPaused && state.view === "feed") {
          appendChunk();
        }
      },
      { rootMargin: "350px 0px" }
    );
    scrollObserver.observe(sentinelEl);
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
            map.set(it.itemId, { kind: "item", item: it, meta, ttsCode });
          }
        });
      }
    });
    return map;
  }

  function renderSavedView() {
    savedListEl.innerHTML = "";
    const lookup = buildItemLookup();
    let count = 0;

    state.userState.saved.forEach((id) => {
      const entry = lookup.get(id);
      if (!entry) return;
      count++;

      if (entry.kind === "post") {
        savedListEl.appendChild(createPostElement(entry.post, { disableReadTracking: true }));
      } else {
        const { item, meta, ttsCode } = entry;
        const prompt = item.prompt || item.word || "";
        const answer = item.answer || item.translation || "";
        const pronunciation = item.pronunciation || "";
        const color = getItemColor(item);
        const label = getItemLabel(item);
        const prefix = meta.flag ? meta.flag : meta.code;

        const card = document.createElement("div");
        card.className = "saved-item-card";
        card.dataset.color = color;
        card.innerHTML = `
          <div class="exercise-stage-top" style="margin-bottom:0.4rem;">
            <span class="exercise-corner">
              <span>${escapeHtml(prefix)} · ${escapeHtml(meta.label)}</span>
              ${label ? `<span class="item-label-badge">${escapeHtml(label)}</span>` : ""}
            </span>
            <div class="summary-item-actions">
              ${ttsCode ? `<button class="audio-btn small" type="button" aria-label="Lyssna">🔊</button>` : ""}
              <button class="reaction-btn is-active" type="button" aria-label="Ta bort">★</button>
            </div>
          </div>
          <div style="font-size:1.15rem;font-weight:700;">${escapeHtml(prompt)}</div>
          <div style="font-size:0.95rem;color:#2f3532;">${escapeHtml(answer)}</div>
          ${pronunciation ? `<div class="summary-pron" style="margin-top:0.2rem;">${escapeHtml(pronunciation)}</div>` : ""}
          ${item.note ? `<div class="muted" style="margin-top:0.28rem;font-size:0.84rem;">${escapeHtml(item.note)}</div>` : ""}
        `;

        const audioBtn = card.querySelector(".audio-btn");
        if (audioBtn) audioBtn.addEventListener("click", () => speakText(prompt, ttsCode));
        card.querySelector(".reaction-btn").addEventListener("click", () => {
          toggleSaved(id);
          renderSavedView();
        });
        savedListEl.appendChild(card);
      }
    });

    if (count === 0) {
      savedListEl.innerHTML = `
        <div class="empty-state">
          <p><strong>Inga guldkorn sparade ännu.</strong></p>
          <p>Tryck på <em>☆ Spara</em> på ett inlägg eller övningskort för att samla dem här.</p>
        </div>
      `;
    }
  }

  /* ==========================================
     Vyer & händelser
     ========================================== */
  function switchView(viewName) {
    state.view = viewName;
    const isSaved = viewName === "saved";
    feedViewEl.classList.toggle("hidden", isSaved);
    savedViewEl.classList.toggle("hidden", !isSaved);
    filterPanelToggleBtnEl.classList.toggle("hidden", isSaved);
    $("savedToggleBtn").setAttribute("aria-pressed", String(isSaved));
    if (isSaved) {
      closeFilterPanel();
      clearReadTimers();
      renderSavedView();
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function bindEvents() {
    $("brandBtn").addEventListener("click", () => {
      if (state.view !== "feed") switchView("feed");
      else window.scrollTo({ top: 0, behavior: "smooth" });
    });
    $("savedToggleBtn").addEventListener("click", () => {
      switchView(state.view === "saved" ? "feed" : "saved");
    });
    $("backToFeedBtn").addEventListener("click", () => switchView("feed"));
    continueBtnEl.addEventListener("click", handlePauseContinue);
    $("backToTopBtn").addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));

    filterPanelToggleBtnEl.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleFilterPanel();
    });

    clearTypesBtnEl.addEventListener("click", () => {
      state.selectedTypes.clear();
      syncFilterUI();
      buildQueueAndRender();
    });

    $("checkAllSubjectsBtn").addEventListener("click", () => {
      state.subjectFilterMode = "all";
      state.subjectSelection.clear();
      syncFilterUI();
      buildQueueAndRender();
    });

    $("uncheckAllSubjectsBtn").addEventListener("click", () => {
      state.subjectFilterMode = "subset";
      state.subjectSelection.clear();
      syncFilterUI();
      buildQueueAndRender();
    });

    document.addEventListener("click", (e) => {
      if (
        !filterPanelEl.classList.contains("hidden") &&
        !filterPanelEl.contains(e.target) &&
        !filterPanelToggleBtnEl.contains(e.target)
      ) {
        closeFilterPanel();
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !filterPanelEl.classList.contains("hidden")) {
        closeFilterPanel();
      }
    });
  }

  async function init() {
    updateSavedCount();
    bindEvents();
    setupReadObserver();
    setupInfiniteScroll();

    if ("speechSynthesis" in window) {
      refreshVoices();
      window.speechSynthesis.addEventListener("voiceschanged", refreshVoices);
    }

    try {
      const res = await fetch("posts.json", { cache: "no-store" });
      if (!res.ok) throw new Error(`Kunde inte läsa posts.json (${res.status})`);
      const data = await res.json();
      state.allPosts = Array.isArray(data) ? data : [];
      reconcileSavedIds();
      state.activePosts = state.allPosts.filter((p) => isPostActive(p));
      syncFilterUI();
      buildQueueAndRender();
    } catch (err) {
      feedEl.innerHTML = `
        <div class="empty-state">
          <p><strong>Kunde inte ladda innehållet.</strong></p>
          <p>${escapeHtml(err.message)}</p>
        </div>
      `;
    }

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
  }

  init();
})();
