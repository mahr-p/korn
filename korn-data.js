/* Gemensamma dataregler för appen, admin och service worker. Inga användardata här. */
(() => {
  "use strict";
  const GROUPS = ["lang", "sci", "hum", "quiz", "trade", "other"];
  const CONTENT_CACHE = "korn-content-v1";
  const isObject = x => x !== null && typeof x === "object" && !Array.isArray(x);
  const nonempty = x => typeof x === "string" && x.trim().length > 0;
  const validId = x => typeof x === "string" && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/.test(x) &&
    !Object.prototype.hasOwnProperty.call(Object.prototype, x);
  const validSubjectId = x => validId(x) && /^[a-z][a-z0-9_-]{0,39}$/.test(x);
  const strings = x => Array.isArray(x) && x.every(nonempty);
  const subjectIds = p => Array.isArray(p?.subjects) && p.subjects.length ? p.subjects : p?.subject ? [p.subject] : [];
  function subjectMap(list) {
    return Object.assign(Object.create(null), Object.fromEntries(list.map(s => [s.id, s])));
  }
  function validDate(x) {
    if (typeof x !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
    const d = new Date(x + "T00:00:00Z");
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === x;
  }
  function safeLink(x) {
    if (!nonempty(x)) return null;
    try {
      const u = new URL(x);
      return ["https:", "http:"].includes(u.protocol) && u.hostname && !u.username && !u.password ? u.href : null;
    } catch { return null; }
  }
  function validateSubjects(list) {
    const errors = [], warnings = [], ids = new Set();
    if (!Array.isArray(list)) return { errors: ["subjects.json måste vara en JSON-lista."], warnings };
    list.forEach((s, i) => {
      const where = "Ämne " + (i + 1);
      const err = m => errors.push(where + ": " + m);
      if (!isObject(s)) { err("måste vara ett objekt."); return; }
      if (!validSubjectId(s.id)) err("ID måste vara gemener, siffror, bindestreck eller understreck och börja med bokstav.");
      if (ids.has(s.id)) err("dubbelt ID: " + s.id);
      ids.add(s.id);
      if (!nonempty(s.label) || s.label.length > 60) err("ange visningsnamn (max 60 tecken).");
      if (!nonempty(s.code) || s.code.length > 6) err("ange förkortning (max 6 tecken).");
      if (!GROUPS.includes(s.group)) err("okänt färgtema.");
      if (s.flag !== undefined && (typeof s.flag !== "string" || s.flag.length > 24)) err("ogiltig symbol (max 24 tecken).");
      if (s.tts !== undefined && (typeof s.tts !== "string" || (s.tts && !/^[a-zA-Z]{2,8}(?:-[a-zA-Z0-9]{1,8})*$/.test(s.tts)))) err("ogiltig språkkod.");
      if (s.isPubquiz !== undefined && (typeof s.isPubquiz !== "boolean" || (s.isPubquiz && s.id !== "pubquiz"))) err("Pubquiz-symbolen är reserverad för pubquiz.");
    });
    if (!ids.has("pubquiz")) errors.push("Det inbyggda ämnet pubquiz måste finnas kvar.");
    return { errors, warnings };
  }

  function validatePosts(posts, subjects) {
    const errors = [], warnings = [], ids = new Set();
    if (!Array.isArray(posts)) return { errors: ["posts.json måste vara en JSON-lista."], warnings };
    const catalog = new Set(Array.isArray(subjects) ? subjects.map(s => s.id) : []);
    const checkCatalog = Array.isArray(subjects);
    const allIds = (id, err, warning, required = true) => {
      if (!validId(id)) {
        (required ? err : warning)("saknat eller ogiltigt ID.");
        return;
      }
      if (ids.has(id)) err("dubbelt ID: " + id);
      ids.add(id);
    };
    posts.forEach((p, i) => {
      const where = "Inlägg " + (i + 1) + (p?.id ? " (" + p.id + ")" : "");
      const err = m => errors.push(where + ": " + m);
      const warn = m => warnings.push(where + ": " + m);
      if (!isObject(p)) { err("måste vara ett objekt."); return; }
      allIds(p.id, err, warn);
      const type = p.type === "vocab" ? "exercise" : p.type || "textcard";
      if (!["textcard", "post", "exercise", "quiz"].includes(type)) err("okänd inläggstyp.");
      const subs = subjectIds(p);
      if (p.subjects !== undefined && !Array.isArray(p.subjects)) err("subjects måste vara en lista.");
      if (!strings(subs) || !subs.length) err("ange minst ett ämne.");
      else {
        for (const s of subs) if (checkCatalog && !catalog.has(s.toLowerCase())) err("okänt ämne: " + s);
        if (new Set(subs.map(s => s.toLowerCase())).size !== subs.length) warn("samma ämne förekommer flera gånger.");
      }
      if (p.tags !== undefined && !strings(p.tags)) err("tags måste vara en lista med texter.");
      for (const field of ["createdAt", "startDate", "endDate"]) {
        if (p[field] !== undefined && p[field] !== "" && !validDate(p[field])) err(field + " måste vara ett giltigt datum (ÅÅÅÅ-MM-DD).");
      }
      if (!p.createdAt) warn("publiceringsdatum saknas.");
      if (p.yearly !== undefined && typeof p.yearly !== "boolean") err("yearly måste vara true eller false.");
      if (p.dormant !== undefined && typeof p.dormant !== "boolean") err("dormant måste vara true eller false.");
      if (!p.yearly && p.startDate && p.endDate && p.startDate > p.endDate) err("slutdatum ligger före startdatum.");
      if (p.sources !== undefined) {
        if (!Array.isArray(p.sources) || p.sources.length > 2) err("sources får innehålla högst två länkar.");
        else p.sources.forEach((s, j) => {
          if (!isObject(s) || !safeLink(s.url)) err("källa " + (j + 1) + " måste ha en giltig http(s)-adress.");
          else if (s.label !== undefined && typeof s.label !== "string") err("källans label måste vara text.");
        });
      }
      if (type === "textcard") {
        if (!nonempty(p.highlight) && !nonempty(p.title)) err("blickfång eller rubrik saknas.");
        if (!nonempty(p.body)) warn("brödtext saknas.");
      }
      if (type === "post") {
        if (!nonempty(p.title) && !nonempty(p.body)) err("rubrik eller brödtext saknas.");
        if (!nonempty(p.image)) warn("bild saknas.");
        if (p.image && !p.imageAlt) warn("alt-text saknas.");
      }
      if (type === "quiz") {
        if (!nonempty(p.question)) err("fråga saknas.");
        const ranking = p.quizVariant === "ranking";
        if (p.quizVariant !== undefined && !["multipleChoice", "ranking"].includes(p.quizVariant)) err("okänd quizvariant.");
        const opts = p.options;
        if (!strings(opts) || opts.length < (ranking ? 3 : 2) || (ranking && opts.length > 6)) err(ranking ? "rangordning kräver 3–6 svar i rätt ordning." : "minst två svarsalternativ krävs.");
        else {
          const duplicate = new Set(opts.map(s => s.trim().toLocaleLowerCase("sv"))).size !== opts.length;
          if (duplicate) (ranking ? err : warn)("dubbla svarsalternativ.");
          if (!ranking && (!Number.isInteger(p.correctIndex) || p.correctIndex < 0 || p.correctIndex >= opts.length)) err("rätt svarsindex är ogiltigt.");
        }
        if (ranking && p.optionDetails !== undefined && (!Array.isArray(p.optionDetails) ||
            !Array.isArray(opts) || p.optionDetails.length !== opts.length || !p.optionDetails.every(s => typeof s === "string"))) err("optionDetails måste ha en text per alternativ (tom text är tillåten).");
        if (!nonempty(p.explanation)) warn("förklaring saknas.");
      }
      if (type === "exercise") {
        if (!Array.isArray(p.items) || p.items.length < 1 || p.items.length > 5) err("övningen måste innehålla 1–5 kort.");
        else p.items.forEach((it, j) => {
          const issue = m => err("kort " + (j + 1) + ": " + m);
          if (!isObject(it)) { issue("måste vara ett objekt."); return; }
          // Gamla vocab-kort kan sakna ID. Bevara innehållet, varna i admin.
          allIds(it.itemId, issue, m => warn("kort " + (j + 1) + ": " + m), p.type !== "vocab");
          if (!nonempty(it.prompt || it.word) || !nonempty(it.answer || it.translation)) issue("framsida eller svar saknas.");
        });
      }
      for (const field of ["title", "body", "highlight", "theme", "decorativeChar", "image", "imageAlt", "question", "explanation", "ttsLang"]) {
        if (p[field] !== undefined && typeof p[field] !== "string") err(field + " måste vara text.");
      }
    });
    return { errors, warnings };
  }

  function validatePair(pair) {
    const s = validateSubjects(pair?.subjects);
    const p = validatePosts(pair?.posts, s.errors.length ? undefined : pair.subjects);
    return { errors: [...s.errors, ...p.errors], warnings: [...s.warnings, ...p.warnings] };
  }
  function assertPair(pair) {
    const { errors } = validatePair(pair);
    if (errors.length) throw new Error(errors[0]);
    return pair;
  }
  function cacheKey(base) { return new URL("./__korn_verified_content_v1__", base).href; }
  async function fetchPair(base, timeout = 6500) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const [subjects, posts] = await Promise.all(["subjects.json", "posts.json"].map(async path => {
        const res = await fetch(new URL(path + "?korn=2", base), { cache: "no-store", signal: controller.signal });
        if (!res.ok) throw new Error("Kunde inte hämta " + path + " (" + res.status + ").");
        return res.json();
      }));
      return assertPair({ subjects, posts });
    } finally { clearTimeout(timer); controller.abort(); }
  }
  async function rememberPair(base, pair) {
    if (!globalThis.caches) return;
    try {
      const cache = await caches.open(CONTENT_CACHE);
      await cache.put(cacheKey(base), new Response(JSON.stringify(assertPair(pair)), { headers: { "Content-Type": "application/json" } }));
    } catch { /* Lagringskvot eller privat läge: nätversionen går ändå att använda. */ }
  }
  async function savedPair(base) {
    if (!globalThis.caches) return null;
    try {
      const cache = await caches.open(CONTENT_CACHE);
      const res = await cache.match(cacheKey(base));
      return res ? assertPair(await res.json()) : null;
    } catch { return null; }
  }
  async function loadContent(base) {
    try {
      const pair = await fetchPair(base);
      await rememberPair(base, pair);
      return { ...pair, cached: false };
    } catch (networkError) {
      const pair = await savedPair(base);
      if (pair) return { ...pair, cached: true };
      throw networkError;
    }
  }
  globalThis.KornData = { GROUPS, subjectMap, subjectIds, validateSubjects, validatePosts, validatePair, safeLink, validSubjectId, fetchPair, rememberPair, savedPair, loadContent };
})();
