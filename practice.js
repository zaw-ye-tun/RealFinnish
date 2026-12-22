(() => {
  const $ = (selector) => document.querySelector(selector);
  let read = $("#readScreen");
  const speak = $("#speakScreen");
  const library = $("#libraryScreen");
  const settingsDialog = $("#settingsDialog");
  const themeInputs = settingsDialog.querySelectorAll('[name="app-theme"]');
  const levels = ["A1", "A2", "B1", "B2", "C1"];
  const readingLevelInfo = [
    {
      level: "A1",
      slug: "a1",
      tag: "CEFR A1 · YKI 1",
      durationMinutes: 2,
      name: "Start here",
      summary: "Very short sentences with everyday words.",
      guideTitle: "A1 · Start here (YKI 1)",
      guideBody: "Beginner level for first steps in Finnish — short greetings, signs, schedules, and simple everyday sentences. Corresponds to YKI 1 (below standard IELTS entry bands, roughly IELTS 2.5)."
    },
    {
      level: "A2",
      slug: "a2",
      tag: "CEFR A2 · YKI 2",
      durationMinutes: 3,
      name: "Everyday basics",
      summary: "Short messages, instructions, and daily-life stories.",
      guideTitle: "A2 · Everyday basics (YKI 2)",
      guideBody: "Elementary level for routine daily situations — short messages, notices, and practical instructions. Corresponds to YKI 2 (roughly comparable to IELTS 3.0–3.5)."
    },
    {
      level: "B1",
      slug: "b1",
      tag: "CEFR B1 · YKI 3",
      durationMinutes: 4,
      name: "Familiar topics",
      summary: "Main points of stories and explanations on familiar topics.",
      guideTitle: "B1 · Familiar topics (YKI 3)",
      guideBody: "Intermediate level for independent everyday reading at work, study, and daily life. Corresponds to YKI 3, the standard level required for Finnish citizenship (roughly comparable to IELTS 4.0–5.0)."
    },
    {
      level: "B2",
      slug: "b2",
      tag: "CEFR B2 · YKI 4",
      durationMinutes: 5,
      name: "Ideas and viewpoints",
      summary: "Detailed explanations and different viewpoints.",
      guideTitle: "B2 · Ideas and viewpoints (YKI 4)",
      guideBody: "Upper-intermediate level for nuanced articles, workplace texts, and comparing viewpoints. Corresponds to YKI 4 (roughly comparable to IELTS 5.5–6.5)."
    },
    {
      level: "C1",
      slug: "c1",
      tag: "CEFR C1 · YKI 5",
      durationMinutes: 6,
      name: "Advanced reading",
      summary: "Demanding texts and implied meaning.",
      guideTitle: "C1 · Advanced reading (YKI 5)",
      guideBody: "Advanced level for demanding essays, subtle tone, and working out what the writer implies. Corresponds to YKI 5 (roughly comparable to IELTS 7.0–8.0)."
    }
  ];
  const readingLevelByName = Object.fromEntries(readingLevelInfo.map((info) => [info.level, info]));
  const readAttemptKey = (id) => "read-attempt:" + id;
  const getReadAttempt = (id) => practiceStore.get(readAttemptKey(id)) || { answers: {}, submitted: false };
  const readingWords = new Intl.Segmenter("fi", { granularity: "word" });
  const readingSettings = { size: 21, spacing: 1.75, font: "serif", appearance: "light" };
  const darkDevice = matchMedia("(prefers-color-scheme: dark)");
  const thresholds = { vocabulary: 10, speaking: 5 };
  const levelOptions = levels.map((level) => `<option>${level}</option>`).join("");
  const localDate = () => new Date();
  let readLevel = null;
  let speakLevel = "A1";
  let previewSeconds = "3";
  let reading = null;
  let drill = null;
  let clock;
  let drillClock;
  let vocabulary = new Map();
  const passageWords = new Map();
  const passageMeanings = new Map();
  const passageLoads = new Map();
  const readingTitles = new Map();
  const readingTitleLoads = new Map();
  const readingPassageCache = new Map();
  const readingTranslationCache = new Map();
  let readingIndexPromise = null;
  let activeReviewPassage = null;
  const isYkiPassageId = (id) => /^(perustaso|keskitaso|ylin-taso)-\d+$/.test(String(id || ""));
  const isReadingPassageId = (id) => /^(a1|a2|b1|b2|c1)-[a-z0-9-]+$/i.test(String(id || ""));
  let resumeFromLibrary = false;
  let libraryView = "saved";
  let libraryReturnPath = null;
  let libraryPractice = null;
  let activeWritingReviewId = null;
  const undoTimers = new Map();
  let lastScrollAt = 0;
  window.addEventListener("scroll", () => { lastScrollAt = performance.now(); }, { passive: true });
  const translatedNodes = new WeakMap();
  const wordKey = (word) => word.normalize("NFC").toLocaleLowerCase("fi");

  function copy(key, values = {}) {
    const text = window.realFinnishI18n ? window.realFinnishI18n.translate(state.language, key) : key;
    return text.replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match);
  }

  function bindCopy(node, render, property = "textContent") {
    if (!translatedNodes.has(node)) translatedNodes.set(node, new Map());
    const update = () => {
      const text = render();
      if (property === "textContent") {
        if (node.textContent !== text) node.textContent = text;
      } else if (node.getAttribute(property) !== text) {
        node.setAttribute(property, text);
      }
    };
    translatedNodes.get(node).set(property, update);
    update();
    return node;
  }

  function setCopy(node, key, values, property) {
    return bindCopy(node, () => copy(key, values), property);
  }

  function localizeMarkup(root) {
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node = walker.currentNode; node; node = walker.nextNode()) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (translatedNodes.get(node)?.has("textContent")) continue;
        const original = node.textContent;
        const key = original.trim();
        if (key && !node.parentElement?.closest('[data-i18n], [lang="fi"], script, style')) {
          bindCopy(node, () => original.replace(key, () => copy(key)));
        }
      } else {
        for (const attribute of ["aria-label", "title", "placeholder"]) {
          if (translatedNodes.get(node)?.has(attribute)) continue;
          const key = node.getAttribute(attribute);
          if (key && !node.hasAttribute("data-i18n-" + attribute)) {
            setCopy(node, key, undefined, attribute);
          }
        }
      }
    }
  }

  function html(node, markup) {
    node.innerHTML = markup;
    localizeMarkup(node);
  }

  function refreshLanguage() {
    localizeMarkup(document.querySelector(".app-shell"));
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node = walker.currentNode; node; node = walker.nextNode()) {
      translatedNodes.get(node)?.forEach((update) => update());
    }
    renderToday();
    updateScreenTitle(getActiveScreenName());
    if (reading?.passage?.id && isReadingPassageId(reading.passage.id)) {
      loadPassageGlossary(reading.passage.id, state.language);
    }
    if (getActiveScreenName() === "read" && $("#passageList") && !readingTitles.has(state.language)) {
      loadReadingTitles(state.language).then(() => {
        $("#passageList")?.querySelectorAll("strong").forEach((node) => {
          translatedNodes.get(node)?.forEach((update) => update());
        });
      });
    }
    const translationTarget = activeReviewPassage
      || (reading?.mode === "read" && isReadingPassageId(reading.passage.id) ? reading.passage : null);
    if (translationTarget && isReadingPassageId(translationTarget.id) && !translationTarget.explanations?.[state.language]) {
      const targetLang = state.language || "en";
      loadReadingPassageTranslation(translationTarget.id, targetLang).then((tr) => {
        if (!tr) return;
        const stillSame = activeReviewPassage?.id === translationTarget.id || reading?.passage?.id === translationTarget.id;
        if (!stillSame) return;
        translationTarget.explanations = { ...translationTarget.explanations, [targetLang]: tr.explanations };
        registerPassageGlossary(translationTarget.id, translationTarget.words, targetLang, tr.meanings);
        read.querySelectorAll(".yki-explanation").forEach((node) => {
          translatedNodes.get(node)?.forEach((update) => update());
        });
      });
    }
    if (getActiveScreenName() === "library" && activeWritingReviewId) {
      renderLibraryWritingReview(activeWritingReviewId);
    } else if (getActiveScreenName() === "library" && !libraryPractice && !library.querySelector("form")) {
      renderLibrary($("#librarySearch")?.value);
    }
  }

  function number(value) {
    return new Intl.NumberFormat(state.language).format(value);
  }

  function element(tag, content, className) {
    const node = document.createElement(tag);
    if (content !== undefined) node.textContent = content;
    if (className) node.className = className;
    return node;
  }

  function label(tag, key, className) {
    return setCopy(element(tag, undefined, className), key);
  }

  function button(text, action, className = "quiet-button", translate = true) {
    const node = translate ? label("button", text, className) : element("button", text, className);
    node.type = "button";
    node.addEventListener("click", action);
    return node;
  }

  let trashIconSeq = 0;
  function trashButton(labelKey, onClick) {
    const id = ++trashIconSeq;
    const control = element("button", undefined, "trash-icon-button");
    control.type = "button";
    bindCopy(control, () => copy(labelKey), "aria-label");
    bindCopy(control, () => copy(labelKey), "title");
    control.innerHTML = `<svg class="action-3d-icon" viewBox="0 0 48 48" fill="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="trBody${id}" x1="12" y1="14" x2="36" y2="40" gradientUnits="userSpaceOnUse"><stop stop-color="#e0edf3"/><stop offset=".48" stop-color="#a5bdcc"/><stop offset="1" stop-color="#63859c"/></linearGradient>
        <linearGradient id="trDepth${id}" x1="12" y1="22" x2="36" y2="43" gradientUnits="userSpaceOnUse"><stop stop-color="#698ba0"/><stop offset="1" stop-color="#29495e"/></linearGradient>
        <linearGradient id="trLid${id}" x1="11" y1="8" x2="37" y2="17" gradientUnits="userSpaceOnUse"><stop stop-color="#f2b0ab"/><stop offset=".5" stop-color="#d46868"/><stop offset="1" stop-color="#9e3b40"/></linearGradient>
      </defs>
      <ellipse cx="24" cy="43" rx="14" ry="2.6" fill="#071b26" opacity=".18"/>
      <path d="M13 18h22l-2 20a3.2 3.2 0 0 1-3.2 2.9H18.2A3.2 3.2 0 0 1 15 38Z" transform="translate(0 2.4)" fill="url(#trDepth${id})"/>
      <path d="M13 17h22l-2 20a3.2 3.2 0 0 1-3.2 2.9H18.2A3.2 3.2 0 0 1 15 37Z" fill="url(#trBody${id})" stroke="#f0f8fc" stroke-opacity=".6" stroke-width=".9" stroke-linejoin="round"/>
      <path d="M19.5 22v12M24 22v12M28.5 22v12" stroke="#36576c" stroke-opacity=".55" stroke-width="2" stroke-linecap="round"/>
      <path d="M19 11.5a2.5 2.5 0 0 1 2.5-2.5h5a2.5 2.5 0 0 1 2.5 2.5V13h-10Z" fill="#9e3b40"/>
      <rect x="10" y="13.5" width="28" height="4.8" rx="2.4" fill="#822d32"/>
      <rect x="10" y="11.5" width="28" height="4.8" rx="2.4" fill="url(#trLid${id})" stroke="#ffe5e3" stroke-opacity=".6" stroke-width=".8"/>
      <path d="M14 13.1h8" stroke="#ffffff" stroke-opacity=".65" stroke-width="1.3" stroke-linecap="round"/>
    </svg>`;
    control.addEventListener("click", onClick);
    return control;
  }

  function localDay(date) {
    const timeZone = practiceStore.get("practice-timezone") || Intl.DateTimeFormat().resolvedOptions().timeZone;
    const parts = new Intl.DateTimeFormat("en", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
    return ["year", "month", "day"].map((type) => parts.find((part) => part.type === type).value).join("-");
  }

  function addDays(day, offset) {
    const date = new Date(day + "T00:00:00Z");
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  }

  function record(mode, attempts, details = {}, id = crypto.randomUUID()) {
    const now = localDate();
    const day = localDay(now);
    if (!practiceStore.get("practice-timezone")) {
      practiceStore.save("practice-timezone", Intl.DateTimeFormat().resolvedOptions().timeZone);
    }
    practiceStore.save("session:" + id, {
      mode, attempts, day, completedAt: now.toISOString(),
      qualified: Boolean(details.qualified ?? (attempts >= thresholds[mode])),
      ...details
    });
  }

  window.realFinnishPractice = { record };

  function renderToday() {
    const days = new Set(practiceStore.entries("session:").map(([, session]) => session).filter((session) => session.qualified).map((session) => session.day));
    const today = localDay(localDate());
    renderPracticeTime(today);
    const todayComplete = days.has(today);
    let latest = todayComplete ? today : addDays(today, -1);
    let current = 0;
    while (days.has(latest)) {
      current++;
      latest = addDays(latest, -1);
    }
    let best = 0;
    let run = 0;
    let last = "";
    [...days].sort().forEach((day) => {
      run = last && day === addDays(last, 1) ? run + 1 : 1;
      best = Math.max(best, run);
      last = day;
    });
    if ($("#todayDate")) {
      $("#todayDate").textContent = new Intl.DateTimeFormat(state.language, { weekday: "long", month: "long", day: "numeric" }).format(localDate());
    }
    if ($("#practiceTimeStreak")) {
      const streakText = copy(current === 1 ? "Streak · {count} day" : "Streak · {count} days", { count: number(current) });
      const bestText = best > 0 ? " · " + copy(best === 1 ? "Best streak · {count} day" : "Best streak · {count} days", { count: number(best) }) : "";
      $("#practiceTimeStreak").textContent = streakText + bestText;
    }
  }

  const PRACTICE_GOAL_PRESETS = [15, 30, 45, 60, 90, 120, 180];
  let practiceGoalBound = false;

  function formatPracticeDuration(ms, compact = false) {
    const minutes = Math.floor(ms / 60_000);
    if (ms > 0 && minutes === 0) return copy("<1 min");
    if (minutes < 60) {
      return compact
        ? copy("{minutes}m", { minutes: number(minutes) })
        : copy("{minutes} min", { minutes: number(minutes) });
    }
    const hours = Math.floor(minutes / 60);
    const rem = minutes % 60;
    if (rem === 0) {
      return compact
        ? copy("{hours}h", { hours: number(hours) })
        : copy("{hours} hr", { hours: number(hours) });
    }
    return compact
      ? copy("{hours}h {minutes}m", { hours: number(hours), minutes: number(rem) })
      : copy("{hours} hr {minutes} min", { hours: number(hours), minutes: number(rem) });
  }

  function bindPracticeGoalControls() {
    if (practiceGoalBound) return;
    practiceGoalBound = true;
    const goalSelect = $("#practiceGoalSelect");
    const customForm = $("#practiceCustomGoal");
    const hoursInput = $("#practiceGoalHours");
    const minutesInput = $("#practiceGoalMinutes");
    const cancelBtn = $("#practiceGoalCancel");
    if (!goalSelect || !customForm) return;

    goalSelect.addEventListener("change", () => {
      if (goalSelect.value === "custom") {
        const current = practiceTime.getDailyGoalMinutes();
        hoursInput.value = String(Math.floor(current / 60));
        minutesInput.value = String(current % 60);
        customForm.hidden = false;
        hoursInput.focus();
        return;
      }
      customForm.hidden = true;
      practiceTime.setDailyGoalMinutes(Number(goalSelect.value));
    });

    cancelBtn.addEventListener("click", () => {
      customForm.hidden = true;
      renderPracticeTime(localDay(localDate()));
    });

    customForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const hrs = Math.max(0, Math.min(12, Number.parseInt(hoursInput.value || "0", 10) || 0));
      const mins = Math.max(0, Math.min(59, Number.parseInt(minutesInput.value || "0", 10) || 0));
      const total = hrs * 60 + mins;
      customForm.hidden = true;
      practiceTime.setDailyGoalMinutes(total > 0 ? total : 5);
    });
  }

  function renderPracticeTime(today) {
    bindPracticeGoalControls();
    const weekday = new Date(today + "T12:00:00Z").getUTCDay();
    const monday = addDays(today, -((weekday + 6) % 7));
    const usage = practiceTime.summary(today, monday);
    const goalMin = practiceTime.getDailyGoalMinutes();
    const goalMs = goalMin * 60_000;

    // Populate daily goal presets without disturbing an open custom form.
    const goalSelect = $("#practiceGoalSelect");
    const customForm = $("#practiceCustomGoal");
    const optionValues = PRACTICE_GOAL_PRESETS.includes(goalMin)
      ? PRACTICE_GOAL_PRESETS
      : [...PRACTICE_GOAL_PRESETS, goalMin].sort((a, b) => a - b);
    goalSelect.replaceChildren(
      ...optionValues.map((mins) => {
        const opt = element("option", formatPracticeDuration(mins * 60_000));
        opt.value = String(mins);
        return opt;
      }),
      (() => {
        const customOpt = element("option", copy("Custom…"));
        customOpt.value = "custom";
        return customOpt;
      })()
    );
    goalSelect.value = customForm && !customForm.hidden ? "custom" : String(goalMin);

    // 3D SVG progress ring
    const ratio = goalMs > 0 ? Math.min(1, usage.todayMs / goalMs) : 0;
    const visualRatio = usage.todayMs > 0 ? Math.max(0.03, ratio) : 0;
    const pct = goalMs > 0 ? Math.round(Math.min(999, (usage.todayMs / goalMs) * 100)) : 0;
    const done = usage.todayMs >= goalMs;
    const radius = 44;
    const circumference = 2 * Math.PI * radius;
    const dashOffset = circumference * (1 - visualRatio);
    const ringWrap = $("#practiceTimeRing");
    ringWrap.innerHTML = `<svg class="pt-ring" viewBox="0 0 120 120" fill="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="ptRingTrack" x1="18" y1="14" x2="100" y2="104" gradientUnits="userSpaceOnUse"><stop stop-color="#f8fcfe"/><stop offset="1" stop-color="#cfe0ea"/></linearGradient>
        <linearGradient id="ptRingBlue" x1="18" y1="14" x2="98" y2="102" gradientUnits="userSpaceOnUse"><stop stop-color="#6eb2d9"/><stop offset=".5" stop-color="#23618f"/><stop offset="1" stop-color="#123d65"/></linearGradient>
        <linearGradient id="ptRingDone" x1="18" y1="14" x2="98" y2="102" gradientUnits="userSpaceOnUse"><stop stop-color="#8de0b8"/><stop offset=".5" stop-color="#2b9468"/><stop offset="1" stop-color="#196144"/></linearGradient>
      </defs>
      <ellipse cx="60" cy="113" rx="34" ry="4" fill="#071b26" opacity=".15"/>
      <circle cx="60" cy="60" r="44" class="pt-ring-track" stroke-width="12"/>
      ${visualRatio > 0 ? `<circle cx="60" cy="60" r="44" stroke="url(#${done ? "ptRingDone" : "ptRingBlue"})" stroke-width="12" stroke-linecap="round" stroke-dasharray="${circumference.toFixed(2)}" stroke-dashoffset="${dashOffset.toFixed(2)}" transform="rotate(-90 60 60)"/>` : ""}
      <text x="60" y="57" text-anchor="middle" class="pt-ring-pct">${number(pct)}%</text>
      <text x="60" y="75" text-anchor="middle" class="pt-ring-sub">${done ? "✓" : formatPracticeDuration(usage.todayMs, true)}</text>
    </svg>`;

    // Hero stats
    $("#practiceTimeToday").textContent = formatPracticeDuration(usage.todayMs);
    $("#practiceTimeGoalText").textContent = copy("of {goal}", { goal: formatPracticeDuration(goalMs) });
    const statusEl = $("#practiceTimeStatus");
    statusEl.classList.toggle("is-done", done);
    statusEl.textContent = done
      ? copy("Daily goal complete!")
      : copy("{time} left today", { time: formatPracticeDuration(Math.max(60_000, goalMs - usage.todayMs)) });

    const daysHit = usage.days.filter((day) => day.totalMs >= goalMs).length;
    $("#practiceTimeWeek").textContent = copy("This week · {time}", { time: formatPracticeDuration(usage.weekMs) });
    $("#practiceTimeGoalDays").textContent = copy("{done} / 7 days on goal", { done: number(daysHit) });
    $("#practiceTimeGoalChip").textContent = copy("Goal · {goal}", { goal: formatPracticeDuration(goalMs, true) });

    // 7-day graphical bar chart
    const maxMs = Math.max(goalMs * 1.15, ...usage.days.map((day) => day.totalMs));
    const goalLinePct = Math.min(92, Math.max(12, (goalMs / maxMs) * 100));
    const chart = $("#practiceTimeWeekChart");
    const barsWrap = element("div", undefined, "pt-bars");
    const goalLine = element("div", undefined, "pt-goal-line");
    goalLine.style.bottom = `calc(1.4rem + ${(goalLinePct * 0.86).toFixed(1)}px)`;

    const dayFmt = new Intl.DateTimeFormat(state.language, { weekday: "short", timeZone: "UTC" });
    const fullDayFmt = new Intl.DateTimeFormat(state.language, { weekday: "long", timeZone: "UTC" });

    for (const entry of usage.days) {
      const date = new Date(entry.day + "T12:00:00Z");
      const col = element("div", undefined, "pt-bar-col");
      if (entry.day === today) col.classList.add("is-today");
      const isGoal = entry.totalMs >= goalMs;
      if (isGoal) col.classList.add("is-goal");
      col.title = `${fullDayFmt.format(date)}: ${formatPracticeDuration(entry.totalMs)}`;

      const valLabel = element("span", entry.totalMs > 0 ? formatPracticeDuration(entry.totalMs, true) : "", "pt-bar-val");
      const track = element("div", undefined, "pt-bar-track");
      if (entry.totalMs > 0) {
        const fill = element("div", undefined, "pt-bar-fill");
        const barPct = Math.min(100, Math.max(5, (entry.totalMs / maxMs) * 100));
        fill.style.height = `${barPct.toFixed(1)}%`;
        track.append(fill);
      }
      const dayLabel = element("span", dayFmt.format(date), "pt-bar-day");
      col.append(valLabel, track, dayLabel);
      barsWrap.append(col);
    }
    chart.replaceChildren(goalLine, barsWrap);
  }

  async function renderReadList(targetLevel = null, isCurrent = () => true, { force = false } = {}) {
    const info = targetLevel && readingLevelByName[targetLevel] ? readingLevelByName[targetLevel] : null;
    if (!force && realFinnishNavigation.ready && !realFinnishNavigation.applying) {
      return realFinnishNavigation.go(info ? '/learning/reading/' + info.slug : '/learning/reading');
    }
    activeReviewPassage = null;
    let index;
    try {
      index = await loadReadingIndex();
      if (info) {
        await Promise.all([
          loadReadingTitles(state.language),
          state.language === "en" ? null : loadReadingTitles("en")
        ]);
      }
    } catch {
      if (!isCurrent() || reading) return;
      html(read, `<div class="practice-heading"><h1>Reading</h1><p>Couldn’t load passages right now. Check your connection and try again.</p><button class="primary-button" type="button" id="readRetryLoad">Try again</button></div>`);
      $("#readRetryLoad").onclick = () => renderReadList(targetLevel, isCurrent, { force: true });
      return;
    }
    if (!isCurrent() || reading) return;
    if (info) {
      readLevel = info.level;
      const available = index.levels?.[info.slug] || [];
      html(read, `
        <div class="yki-level-bar"><button class="quiet-button" type="button" id="readBackLevels">Reading levels</button></div>
        <div class="practice-heading"><p class="eyebrow" id="readLevelTag"></p><h1 id="readLevelTitle"></h1></div>
        <div class="section-bar"><h2>Pick a passage</h2><span class="muted" id="passageCount" role="status"></span></div>
        <div class="content-list passage-grid" id="passageList"></div>`);
      bindCopy($("#readLevelTag"), () => copy(info.tag));
      bindCopy($("#readLevelTitle"), () => `${info.level} · ${copy(info.name)}`);
      bindCopy($("#passageCount"), () => copy("{count} passages", { count: number(available.length) }));
      $("#readBackLevels").onclick = () => renderReadList(null);
      $("#passageList").replaceChildren(...available.map((passage) => passageButton(passage)));
      return;
    }
    readLevel = null;
    html(read, `
      <div class="yki-level-bar"><button class="quiet-button" type="button" id="readBackLearning">Learning</button></div>
      <div class="practice-heading"><h1>Reading</h1><p>Choose a reading level to see its passages.</p></div>
      <div class="mode-grid yki-level-grid" id="readLevels"></div>
      <div class="reading-level-panel yki-level-panel">
        <details class="reading-level-guide"><summary>What do these levels mean?</summary>
          <p class="yki-guide-intro">Reading levels follow the European CEFR scale (A1–C1), which aligns directly with Finland’s YKI exam levels (YKI 1–5). Because IELTS measures English rather than Finnish, the IELTS band equivalents below are approximate comparisons.</p>
          <dl id="readingLevelGuide"></dl>
        </details>
      </div>
      <details class="form-panel" id="pastePanel"><summary>Paste your own text</summary>
        <form id="pasteForm"><label>Title <input name="title" maxlength="100"></label>
          <label>Finnish text <textarea name="text" required maxlength="12000" rows="6"></textarea></label>
          <button class="primary-button" type="submit">Save and read</button></form>
      </details>
      <div id="personalTexts"></div>`);
    $("#readBackLearning").onclick = () => realFinnishNavigation.go("/learning");
    const grid = $("#readLevels");
    const guide = $("#readingLevelGuide");
    for (const item of readingLevelInfo) {
      const count = index.counts?.[item.level] ?? (index.levels?.[item.slug]?.length || 0);
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "mode-tile yki-level-tile";
      tile.dataset.readLevel = item.slug;
      tile.innerHTML = `<span class="tile-tag"></span><strong></strong><span class="yki-level-summary"></span><span class="yki-level-count"></span>`;
      bindCopy(tile.querySelector(".tile-tag"), () => copy(item.tag));
      bindCopy(tile.querySelector("strong"), () => `${item.level} · ${copy(item.name)}`);
      bindCopy(tile.querySelector(".yki-level-summary"), () => copy(item.summary));
      bindCopy(tile.querySelector(".yki-level-count"), () => copy("{count} passages · {minutes} min", {
        count: number(count),
        minutes: number(item.durationMinutes)
      }));
      tile.onclick = () => renderReadList(item.level);
      grid.append(tile);

      guide.append(
        bindCopy(element("dt"), () => copy(item.guideTitle)),
        label("dd", item.guideBody)
      );
    }
    renderPersonalTexts();
    $("#pasteForm").addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(event.target);
      const text = data.get("text").trim();
      if (!text) return;
      const passage = { id: crypto.randomUUID(), title: data.get("title").trim(), text, topic: "My text" };
      practiceStore.save("passage:" + passage.id, passage);
      openPassage(passage);
    });
  }

  function renderPersonalTexts() {
    const container = $("#personalTexts");
    if (!container) return;
    const personal = practiceStore.entries("passage:");
    container.replaceChildren();
    if (personal.length) container.append(label("h2", "My texts"), ...personal.map(([, passage]) => passageButton(passage, true)));
  }

  function passageTitle(passage) {
    return passage.title || copy("My Finnish text");
  }

  function passageMeta(passage) {
    return [passage.level && copy(passage.level), passage.topic && copy(passage.topic)].filter(Boolean).join(" · ");
  }

  function passageButton(passage, personal = false) {
    const row = element("div", undefined, "passage-row");
    const launch = button("", () => openPassage(passage), "passage-button", false);
    const group = element("span", undefined, "passage-details");
    if (personal) {
      group.append(bindCopy(element("strong"), () => passageTitle(passage)));
    } else {
      const saved = practiceStore.get(readAttemptKey(passage.id));
      const title = bindCopy(element("strong"), () => readingChoiceTitle(passage));
      const finnishTitle = element("span", passage.title, "yki-task-fi-sub");
      finnishTitle.lang = "fi";
      const wordCount = typeof passage.wordCount === "number"
        ? passage.wordCount
        : Array.from(readingWords.segment(passage.text || "")).filter((word) => word.isWordLike).length;
      const qCount = passage.questionCount ?? passage.questions?.length ?? 0;
      const minutes = readingLevelByName[passage.level]?.durationMinutes || 0;
      const meta = bindCopy(element("span", undefined, "yki-task-meta"), () => [
        copy(passage.topic),
        copy("{count} words", { count: number(wordCount) }),
        ...(qCount ? [copy("{count} questions", { count: number(qCount) })] : []),
        ...(minutes ? [copy("{minutes} min", { minutes: number(minutes) })] : [])
      ].join(" · "));
      const status = bindCopy(element("span", undefined, "yki-task-status"), () => copy(
        saved?.submitted ? "Completed · Review answers" : saved ? "Continue practice" : "Start reading"
      ));
      group.append(title, finnishTitle, meta, status);
    }
    launch.append(group);
    row.append(launch);
    if (personal) row.append(trashButton("Delete", () => {
      if (!window.confirm(copy("Delete “{title}” from My texts?", { title: passageTitle(passage) }))) return;
      practiceStore.save("passage:" + passage.id, null);
      renderPersonalTexts();
    }));
    return row;
  }

  async function goToNextReadingPassage(currentPassage) {
    const info = readingLevelByName[currentPassage?.level];
    if (!info) return renderReadList(null);
    try {
      const index = await loadReadingIndex();
      const list = index.levels?.[info.slug] || [];
      const idx = list.findIndex((p) => p.id === currentPassage?.id);
      if (idx >= 0 && idx + 1 < list.length) {
        return realFinnishNavigation.go(realFinnishNavigation.readPath(list[idx + 1]));
      }
    } catch {}
    return renderReadList(info.level);
  }

  function openPassage(passage, options = {}) {
    if (realFinnishNavigation.ready && !realFinnishNavigation.applying && !options.host && !options.skipNav) {
      return realFinnishNavigation.go(realFinnishNavigation.readPath(passage));
    }
    if (!passage.text && isReadingPassageId(passage.id)) {
      return loadReadingPassage(passage.id, state.language).then((full) => openPassage(full, { ...options, skipNav: true }));
    }
    activeReviewPassage = null;
    const previousHost = read;
    closeReading();
    previousHost.replaceChildren();
    read = options.host || $("#readScreen");
    const inlineQuestions = !options.host
      ? (Array.isArray(passage.questions) && passage.questions.length
          ? passage.questions
          : passage.check
            ? [{ prompt: passage.check[0], options: passage.check[1], answer: passage.check[2] }]
            : null)
      : null;
    const savedAttempt = inlineQuestions ? getReadAttempt(passage.id) : null;
    const limitMinutes = Number(
      options.limitMinutes ?? (inlineQuestions ? (readingLevelByName[passage.level]?.durationMinutes || 0) : 0)
    );
    const limitMs = limitMinutes > 0 ? limitMinutes * 60_000 : 0;
    const initialElapsed = Math.max(
      0,
      Number(options.initialElapsed ?? (inlineQuestions ? (savedAttempt.elapsedMs || 0) : 0))
    );
    const shouldAutoStart = options.autoStart !== undefined
      ? options.autoStart !== false
      : inlineQuestions
        ? !savedAttempt.submitted
        : true;
    const hideFinish = Boolean(options.hideFinish || inlineQuestions);
    reading = { passage, mode: options.mode || "read", elapsed: initialElapsed, started: null, saved: new Set(), limitMinutes, limitMs, wasPausedForLibrary: false, autoPaused: false };
    if (reading.mode !== "yki" && isReadingPassageId(passage.id)) loadPassageGlossary(passage.id);
    const timerMarkup = limitMs > 0
      ? `<div class="reader-timer yki-reading-timer yki-clock-wrap" id="readerTimer">
          <svg class="yki-clock-svg" viewBox="0 0 40 40" aria-hidden="true">
            <circle class="yki-clock-track" cx="20" cy="20" r="16"></circle>
            <circle class="yki-clock-progress" id="readerClockProgress" cx="20" cy="20" r="16" stroke-dasharray="100.53" stroke-dashoffset="0"></circle>
            <line class="yki-clock-hand" id="readerClockHand" x1="20" y1="20" x2="20" y2="7"></line>
            <circle class="yki-clock-pivot" cx="20" cy="20" r="2.1"></circle>
          </svg>
          <div class="reader-timer-display">
            <span id="readerTimerLabel"></span>
            <span id="readerClock" class="yki-clock-time tabular" role="timer" aria-labelledby="readerTimerLabel"></span>
          </div>
          <button type="button" class="quiet-button yki-timer-toggle" id="toggleClock"></button>
        </div>`
      : `<div class="reader-timer" id="readerTimer">
          <div class="reader-timer-display">
            <span id="readerTimerLabel">Reading timer</span>
            <span id="readerClock" class="tabular" role="timer" aria-labelledby="readerTimerLabel"></span>
          </div>
        </div>`;
    html(read, `
      <div class="reader" id="reader">
        <div class="reader-tools">
          <button type="button" class="quiet-button" id="allTexts">All texts</button>
          ${timerMarkup}
          <div class="reader-actions">
            <button type="button" class="quiet-button" id="readerLibrary">Library <span id="readerCount">0</span></button>
            <button type="button" class="quiet-button type-button" id="readerType" aria-expanded="false" aria-label="Reading text settings">Aa</button>
          </div>
        </div>
        <div class="reader-settings" id="readerSettings" hidden>
          <div class="text-size"><span>Text size</span><button type="button" class="quiet-button" id="smallerText" aria-label="Smaller text">−</button>
            <input id="textSize" type="range" min="16" max="36" aria-label="Text size"><output id="sizeValue"></output>
            <button type="button" class="quiet-button" id="largerText" aria-label="Larger text">+</button></div>
          <label>Spacing <select id="lineSpacing"><option value="1.5">Compact</option><option value="1.75">Comfortable</option><option value="2">Spacious</option></select></label>
          <label>Font <select id="readingFont"><option value="serif">Serif</option><option value="sans">Sans-serif</option></select></label>
          <button type="button" class="quiet-button" id="resetReader">Reset</button>
        </div>
        <div class="reader-page">
          <p class="passage-meta" id="readingMeta"></p><h1 id="readingTitle" lang="fi"></h1>
          <div class="reader-body" id="readingText" lang="fi"></div>
          <button type="button" class="quiet-button" id="saveSelection" hidden>Save selected phrase</button>
          <button type="button" class="primary-button" id="finishReading">Finish reading</button>
        </div>
        <div class="save-feedback" id="readerFeedback" hidden><span role="status"></span><button type="button" class="quiet-button">Undo</button></div>
      </div>`);
    bindCopy($("#readingTitle"), () => passageTitle(passage));
    bindCopy($("#readingMeta"), () => passageMeta(passage));
    renderPassageText(passage);
    applyReadingSettings();
    if (options.backLabel) setCopy($("#allTexts"), options.backLabel);
    $("#allTexts").onclick = () => {
      const backLevel = reading?.passage?.level || null;
      if (options.onBack) return options.onBack();
      if (realFinnishNavigation.ready && !realFinnishNavigation.applying) return renderReadList(backLevel);
      const host = read;
      closeReading();
      host.replaceChildren();
      renderReadList(backLevel);
    };
    $("#readerLibrary").onclick = () => {
      if (reading.started !== null || reading.autoPaused) {
        reading.wasPausedForLibrary = true;
        stopReadingTimer();
      }
      resumeFromLibrary = true;
      go("library");
    };
    const toggleClockBtn = $("#toggleClock");
    if (toggleClockBtn) {
      setCopy(toggleClockBtn, "Resume");
      toggleClockBtn.onclick = () => {
        if (reading.started === null) startReadingTimer();
        else stopReadingTimer();
      };
    }
    $("#readerType").onclick = () => {
      const panel = $("#readerSettings");
      panel.hidden = !panel.hidden;
      $("#readerType").setAttribute("aria-expanded", String(!panel.hidden));
    };
    $("#textSize").oninput = (event) => adjustSetting("size", Number(event.target.value));
    $("#smallerText").onclick = () => adjustSetting("size", Math.max(16, settings().size - 1));
    $("#largerText").onclick = () => adjustSetting("size", Math.min(36, settings().size + 1));
    $("#lineSpacing").onchange = (event) => adjustSetting("spacing", Number(event.target.value));
    $("#readingFont").onchange = (event) => adjustSetting("font", event.target.value);
    $("#resetReader").onclick = () => practiceStore.save("reader-settings", { ...readingSettings, appearance: settings().appearance });
    $("#saveSelection").onpointerdown = (event) => event.preventDefault();
    $("#saveSelection").onclick = () => {
      const range = getReaderSelection();
      if (!range) return;
      const sentence = (range.startContainer.parentElement.closest("[data-context]")?.dataset.context) || range.toString();
      saveWord(range.toString().trim(), sentence, $("#saveSelection"));
      getSelection().removeAllRanges();
    };
    if (hideFinish) {
      $("#finishReading").remove();
    } else {
      if (options.finishLabel) setCopy($("#finishReading"), options.finishLabel);
      $("#finishReading").onclick = options.onFinish ? () => { stopReadingTimer(); options.onFinish(); } : finishReading;
    }
    if (inlineQuestions) {
      const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
      }[c]));
      const sessionId = crypto.randomUUID();
      const formWrap = document.createElement("form");
      formWrap.id = "readQuestions";
      formWrap.className = "yki-questions";
      html(formWrap, `<div class="practice-heading"><h2 id="readQuestionTitle" tabindex="-1">Questions</h2></div>
        <p id="readSummary" class="yki-summary" role="status" tabindex="-1"></p>
        ${inlineQuestions.map((q, i) => `<fieldset class="yki-question"><legend lang="fi">${i + 1}. ${esc(q.prompt)}</legend>${q.options.map((o, j) => `<label class="yki-option"><input type="radio" name="q${i}" value="${j}" ${String(savedAttempt.answers[i]) === String(j) ? "checked" : ""} aria-describedby="readExplanation${i}" required><span lang="fi">${esc(o)}</span></label>`).join("")}<div class="yki-result" data-result="${i}" hidden><p class="yki-verdict"></p><p class="yki-explanation" id="readExplanation${i}"></p></div></fieldset>`).join("")}
        <button class="primary-button" type="submit" id="readSubmit"></button>`);
      read.append(formWrap);
      const results = [...formWrap.querySelectorAll(".yki-result")];
      const summaryNode = formWrap.querySelector("#readSummary");
      const submitBtn = formWrap.querySelector("#readSubmit");
      const fmtClock = (ms) => {
        const totalSec = Math.max(0, Math.round(ms / 1000));
        return `${String(Math.floor(totalSec / 60)).padStart(2, "0")}:${String(totalSec % 60).padStart(2, "0")}`;
      };
      const collect = (submitted) => {
        const data = new FormData(formWrap);
        const answers = Object.fromEntries(inlineQuestions.map((_, i) => [i, data.get("q" + i) ?? ""]));
        const prev = getReadAttempt(passage.id);
        let elapsedMs = typeof prev.elapsedMs === "number" ? prev.elapsedMs : 0;
        let timing = {};
        if (submitted) {
          const stopped = stopReadingTimer();
          elapsedMs = stopped > 0 ? Math.round(stopped) : elapsedMs;
          timing = { elapsedMs, limitMs };
        } else if (typeof prev.elapsedMs === "number") {
          timing = { elapsedMs: prev.elapsedMs, limitMs: prev.limitMs || limitMs };
        }
        practiceStore.save(readAttemptKey(passage.id), { answers, submitted, ...timing, updatedAt: new Date().toISOString() });
        refreshFeedback();
        if (submitted) {
          window.realFinnishTrack?.("reading_completed", { source_mode: "reading", level: passage.level || "" });
          const correct = inlineQuestions.filter((q, i) => String(answers[i]) === String(q.answer)).length;
          if (correct === inlineQuestions.length) {
            record("reading", 1, {
              passageId: passage.id,
              durationMs: Math.round(elapsedMs),
              practiceTimeTracked: true,
              qualified: true
            }, sessionId);
          }
        }
      };
      const refreshFeedback = () => {
        const current = getReadAttempt(passage.id);
        inlineQuestions.forEach((q, i) => {
          const right = String(current.answers[i]) === String(q.answer);
          const fieldset = results[i].closest("fieldset");
          results[i].hidden = !current.submitted;
          if (current.submitted) fieldset.dataset.verdict = right ? "correct" : "wrong";
          else delete fieldset.dataset.verdict;
          fieldset.querySelectorAll(".yki-option").forEach((option, j) => {
            option.classList.toggle("is-correct", current.submitted && right && j === q.answer);
            option.classList.toggle("is-wrong", current.submitted && !right && String(current.answers[i]) === String(j));
          });
          bindCopy(results[i].querySelector(".yki-verdict"), () => {
            if (!getReadAttempt(passage.id).submitted) return "";
            return right ? copy("Correct") : copy("Incorrect. Try again.");
          });
          const explanation = results[i].querySelector(".yki-explanation");
          bindCopy(explanation, () => {
            if (!(getReadAttempt(passage.id).submitted && right)) return "";
            const lang = state.language || "en";
            const list = passage.explanations?.[lang] || passage.explanations?.en || [];
            const text = list[i] || q.explanation?.[lang] || q.explanation?.en || "";
            return text ? copy("Explanation: {explanation}", { explanation: text }) : "";
          });
          bindCopy(explanation, () => (passage.explanations?.[state.language] ? state.language : "en"), "lang");
        });
        const isAllCorrect = (value) => Boolean(value?.submitted)
          && inlineQuestions.length > 0
          && inlineQuestions.every((q, i) => String(value.answers[i]) === String(q.answer));
        bindCopy(submitBtn, () => {
          const value = getReadAttempt(passage.id);
          if (isAllCorrect(value)) return copy("Next");
          return copy(value.submitted ? "Check answers again" : "Check answers");
        });
        bindCopy(summaryNode, () => {
          const value = getReadAttempt(passage.id);
          if (!value.submitted) return "";
          const correct = inlineQuestions.filter((q, i) => String(value.answers[i]) === String(q.answer)).length;
          const summaryKey = correct < inlineQuestions.length
            ? "{correct} / {total} correct · {percent}%. Try the incorrect questions again."
            : "{correct} / {total} correct · {percent}%. Review the explanations below.";
          const scoreLine = copy(summaryKey, {
            correct: number(correct),
            total: number(inlineQuestions.length),
            percent: number(Math.round((correct / inlineQuestions.length) * 100))
          });
          if (typeof value.elapsedMs === "number" && value.limitMs > 0) {
            const used = fmtClock(value.elapsedMs);
            const limitStr = fmtClock(value.limitMs);
            const paceLine = value.elapsedMs <= value.limitMs
              ? copy("Time: {used} / {limit} · Within limit", { used, limit: limitStr })
              : copy("Time: {used} / {limit} · +{over} over limit", { used, limit: limitStr, over: fmtClock(value.elapsedMs - value.limitMs) });
            return `${scoreLine} ${paceLine}`;
          }
          return scoreLine;
        });
      };
      formWrap.onchange = () => collect(false);
      formWrap.onsubmit = (event) => {
        event.preventDefault();
        const current = getReadAttempt(passage.id);
        const allCorrect = Boolean(current?.submitted)
          && inlineQuestions.length > 0
          && inlineQuestions.every((q, i) => String(current.answers[i]) === String(q.answer));
        if (allCorrect) {
          void goToNextReadingPassage(passage);
          return;
        }
        collect(true);
        summaryNode.focus();
      };
      refreshFeedback();
    }
    updateClock();
    updateSavedWords();
    if (shouldAutoStart) {
      if (document.hidden) reading.autoPaused = true;
      else startReadingTimer();
    }
    window.scrollTo(0, 0);
    $("#allTexts").focus({ preventScroll: true });
  }

  function getReaderSelection() {
    const selection = window.getSelection();
    const body = $("#readingText");
    if (!body || !selection?.rangeCount || !selection.toString().trim()) return null;
    const range = selection.getRangeAt(0);
    return body.contains(range.startContainer) && body.contains(range.endContainer) ? range : null;
  }

  document.addEventListener("selectionchange", () => {
    const action = $("#saveSelection");
    if (action) action.hidden = !getReaderSelection();
  });

  function renderPassageText(passage) {
    const sentences = new Intl.Segmenter("fi", { granularity: "sentence" });
    const body = $("#readingText");
    let touchStart = null;
    let suppressWordClickUntil = 0;
    body.addEventListener("pointerdown", (event) => {
      if (event.pointerType !== "mouse") {
        touchStart = { x: event.clientX, y: event.clientY, scrollY: window.scrollY, moved: false };
      }
    }, { passive: true });
    body.addEventListener("pointermove", (event) => {
      if (!touchStart) return;
      if (Math.abs(event.clientX - touchStart.x) > 8 || Math.abs(event.clientY - touchStart.y) > 8 || Math.abs(window.scrollY - touchStart.scrollY) > 4) {
        touchStart.moved = true;
        suppressWordClickUntil = performance.now() + 400;
      }
    }, { passive: true });
    body.addEventListener("pointercancel", () => {
      suppressWordClickUntil = performance.now() + 400;
      touchStart = null;
    }, { passive: true });
    passage.text.split(/\n\s*\n/).forEach((paragraph) => {
      const p = element("p");
      for (const { segment: sentence } of sentences.segment(paragraph)) {
        const span = element("span");
        span.dataset.context = sentence.trim();
        for (const { segment, isWordLike } of readingWords.segment(sentence)) {
          if (!isWordLike) {
            span.append(document.createTextNode(segment));
            continue;
          }
          const word = button(segment, (event) => {
            const now = performance.now();
            const scrolledOrMoved = Boolean(
              touchStart?.moved
              || (touchStart && Math.abs(window.scrollY - touchStart.scrollY) > 4)
              || now < suppressWordClickUntil
              || (event.detail > 0 && now - lastScrollAt < 180)
            );
            touchStart = null;
            if (event.detail > 0) event.currentTarget.blur();
            if (scrolledOrMoved || getReaderSelection()) return;
            saveWord(segment, span.dataset.context, event.currentTarget, { toggle: true });
          }, "reader-word", false);
          word.dataset.term = segment;
          setCopy(word, "{word}, save word", { word: segment }, "aria-label");
          span.append(word);
        }
        p.append(span);
      }
      body.append(p);
    });
  }

  function settings() {
    return { ...readingSettings, ...practiceStore.get("reader-settings") };
  }

  function adjustSetting(key, value) {
    practiceStore.save("reader-settings", { ...settings(), [key]: value });
  }

  function applyTheme() {
    const root = document.documentElement;
    const { appearance } = settings();
    const theme = appearance === "dark" || (appearance === "device" && darkDevice.matches) ? "dark" : "light";
    themeInputs.forEach((input) => { input.checked = input.value === theme; });
    if (root.dataset.theme === theme) return;
    root.dataset.theme = theme;
    $('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue("--bg").trim();
  }

  function applyReadingSettings() {
    if (!$("#reader")) return;
    const value = settings();
    const reader = $("#reader");
    reader.style.setProperty("--reading-size", `${value.size / 16}rem`);
    reader.style.setProperty("--reading-leading", value.spacing);
    reader.dataset.font = value.font;
    $("#textSize").value = value.size;
    bindCopy($("#sizeValue"), () => number(value.size));
    $("#lineSpacing").value = value.spacing;
    $("#readingFont").value = value.font;
  }

  function elapsedReading() {
    if (!reading) return 0;
    return reading.elapsed + (reading.started === null ? 0 : performance.now() - reading.started);
  }

  function startReadingTimer() {
    clearInterval(clock);
    reading.wasPausedForLibrary = false;
    reading.autoPaused = false;
    reading.started = performance.now();
    $("#readerTimer")?.classList.add("is-running");
    const toggleBtn = $("#toggleClock");
    if (toggleBtn) setCopy(toggleBtn, "Pause");
    updateClock();
    clock = setInterval(updateClock, 200);
  }

  function stopReadingTimer({ auto = false } = {}) {
    const wasRunning = reading.started !== null;
    clearInterval(clock);
    reading.elapsed = elapsedReading();
    reading.started = null;
    reading.autoPaused = Boolean(auto && wasRunning);
    $("#readerTimer")?.classList.remove("is-running");
    const toggleBtn = $("#toggleClock");
    if (wasRunning && toggleBtn) setCopy(toggleBtn, "Resume");
    updateClock();
    return reading.elapsed;
  }

  function pauseReadingForBackground() {
    if (!reading || reading.started === null) return;
    stopReadingTimer({ auto: true });
  }

  function resumeReadingFromBackground() {
    if (!reading || !reading.autoPaused || document.hidden) return;
    if (getActiveScreenName() !== reading.mode || !$("#reader")) return;
    startReadingTimer();
  }

  function displayTime(ms) {
    const seconds = Math.floor(ms / 1000);
    return `${number(Math.floor(seconds / 60))}:${new Intl.NumberFormat(state.language, { minimumIntegerDigits: 2 }).format(seconds % 60)}`;
  }

  function formatLimitClock(ms, { roundUp = false } = {}) {
    const totalSec = Math.max(0, roundUp ? Math.ceil(ms / 1000) : Math.floor(ms / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function updateClock() {
    if (!reading) return;
    const display = $("#readerClock");
    if (reading.limitMs > 0) {
      const wrap = $("#readerTimer");
      const label = $("#readerTimerLabel");
      const handNode = $("#readerClockHand");
      const ringNode = $("#readerClockProgress");
      const circumference = 2 * Math.PI * 16;
      const elapsed = elapsedReading();
      const remaining = reading.limitMs - elapsed;
      const overdue = remaining <= 0;
      const urgent = !overdue && remaining <= 10_000;
      const nextText = overdue ? `+${formatLimitClock(-remaining)}` : formatLimitClock(remaining, { roundUp: true });
      const labelKey = overdue
        ? "Over limit · {minutes} min"
        : (reading.mode === "yki" ? "YKI limit · {minutes} min" : "Target · {minutes} min");
      const nextLabel = copy(labelKey, {
        minutes: number(reading.limitMinutes)
      });
      if (display && display.textContent !== nextText) display.textContent = nextText;
      if (label && label.textContent !== nextLabel) label.textContent = nextLabel;
      if (wrap) {
        wrap.classList.toggle("is-urgent", urgent);
        wrap.classList.toggle("is-overdue", overdue);
      }
      if (ringNode) {
        const dashOffset = overdue ? 0 : circumference * (1 - Math.max(0, Math.min(1, remaining / reading.limitMs)));
        ringNode.setAttribute("stroke-dashoffset", dashOffset.toFixed(2));
      }
      if (handNode) {
        const secsIntoMin = overdue ? ((-remaining / 1000) % 60) : ((60 - ((remaining / 1000) % 60)) % 60);
        const angle = (secsIntoMin / 60) * 360;
        handNode.setAttribute("transform", `rotate(${angle.toFixed(1)} 20 20)`);
      }
      return;
    }
    const time = displayTime(elapsedReading());
    if (display && display.textContent !== time) display.textContent = time;
  }

  function closeReading() {
    clearInterval(clock);
    for (const timer of undoTimers.values()) clearTimeout(timer);
    undoTimers.clear();
    reading = null;
    resumeFromLibrary = false;
    read = $("#readScreen");
  }

  function itemKey(term, sentence) {
    return "word:" + encodeURIComponent(wordKey(term).slice(0, 80)) + ":" + encodeURIComponent(sentence.slice(0, 180));
  }

  function registerPassageGlossary(passageId, words, lang, meanings) {
    if (words && typeof words === "object") passageWords.set(passageId, words);
    if (lang && meanings && typeof meanings === "object") {
      passageMeanings.set(`${passageId}:${lang}`, meanings);
    }
  }

  function loadReadingIndex() {
    if (!readingIndexPromise) {
      readingIndexPromise = fetch("./data/reading/index.json")
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .catch((err) => {
          readingIndexPromise = null;
          throw err;
        });
    }
    return readingIndexPromise;
  }

  async function loadReadingTitles(lang) {
    const code = String(lang || "en").toLowerCase() || "en";
    if (readingTitles.has(code)) return readingTitles.get(code);
    if (!readingTitleLoads.has(code)) {
      readingTitleLoads.set(code, fetch(`./data/reading/translations/${encodeURIComponent(code)}/index.json`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.titles) readingTitles.set(code, data.titles);
          return data?.titles || null;
        })
        .catch(() => null)
        .finally(() => { readingTitleLoads.delete(code); }));
    }
    const titles = await readingTitleLoads.get(code);
    if (titles || code === "en") return titles || {};
    return loadReadingTitles("en");
  }

  function readingChoiceTitle(passage) {
    const code = String(state.language || "en").toLowerCase() || "en";
    return readingTitles.get(code)?.[passage.id]
      || readingTitles.get("en")?.[passage.id]
      || passage.localizedTitle?.[code]
      || passage.localizedTitle?.en
      || passage.choiceTitle?.[code]
      || passage.choiceTitle?.en
      || passage.title;
  }

  async function loadReadingPassageTranslation(id, lang) {
    const code = String(lang || "en").toLowerCase() || "en";
    const cacheKey = `${id}:${code}`;
    if (!readingTranslationCache.has(cacheKey)) {
      const request = fetch(`./data/reading/translations/${encodeURIComponent(code)}/${encodeURIComponent(id)}.json`)
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null);
      readingTranslationCache.set(cacheKey, request);
    }
    const tr = await readingTranslationCache.get(cacheKey);
    if (tr || code === "en") return tr;
    return loadReadingPassageTranslation(id, "en");
  }

  async function loadReadingPassage(id, lang = state.language) {
    const code = String(lang || "en").toLowerCase() || "en";
    if (!readingPassageCache.has(id)) {
      const request = fetch(`./data/reading/passages/${encodeURIComponent(id)}.json`)
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .catch((err) => {
          readingPassageCache.delete(id);
          throw err;
        });
      readingPassageCache.set(id, request);
    }
    const [base, tr, trEn] = await Promise.all([
      readingPassageCache.get(id),
      loadReadingPassageTranslation(id, code),
      code === "en" ? null : loadReadingPassageTranslation(id, "en")
    ]);
    const explanations = {
      ...(trEn?.explanations ? { en: trEn.explanations } : {}),
      ...(tr?.explanations ? { [code]: tr.explanations } : {})
    };
    const localizedTitle = {
      ...(trEn?.title ? { en: trEn.title } : {}),
      ...(tr?.title ? { [code]: tr.title } : {})
    };
    registerPassageGlossary(id, base.words, "en", trEn?.meanings || tr?.meanings);
    if (tr?.meanings && code !== "en") {
      registerPassageGlossary(id, base.words, code, tr.meanings);
    }
    return { ...base, localizedTitle, explanations };
  }

  function loadPassageGlossary(passageId, lang = state.language) {
    const id = String(passageId || "");
    const code = String(lang || "en").toLowerCase() || "en";
    const kind = isYkiPassageId(id) ? "yki" : (isReadingPassageId(id) ? "reading" : null);
    if (!kind) return Promise.resolve();
    const jobs = [];
    let loadedAny = false;
    if (!passageWords.has(id)) {
      const wKey = `words:${id}`;
      if (!passageLoads.has(wKey)) {
        passageLoads.set(wKey, fetch(`./data/${kind}/passages/${encodeURIComponent(id)}.json`)
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => {
            if (data?.words) { passageWords.set(id, data.words); loadedAny = true; }
          })
          .catch(() => {})
          .finally(() => { passageLoads.delete(wKey); }));
      }
      if (passageLoads.has(wKey)) jobs.push(passageLoads.get(wKey));
    }
    for (const trLang of code === "en" ? ["en"] : [code, "en"]) {
      const mKey = `tr:${id}:${trLang}`;
      if (!passageMeanings.has(`${id}:${trLang}`)) {
        if (!passageLoads.has(mKey)) {
          passageLoads.set(mKey, fetch(`./data/${kind}/translations/${encodeURIComponent(trLang)}/${encodeURIComponent(id)}.json`)
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
              passageMeanings.set(`${id}:${trLang}`, data?.meanings || {});
              if (data?.meanings) loadedAny = true;
            })
            .catch(() => {
              passageMeanings.set(`${id}:${trLang}`, {});
            })
            .finally(() => { passageLoads.delete(mKey); }));
        }
        if (passageLoads.has(mKey)) jobs.push(passageLoads.get(mKey));
      }
    }
    if (!jobs.length) return Promise.resolve();
    return Promise.all(jobs).then(() => {
      if (loadedAny && getActiveScreenName() === "library" && !libraryPractice && !activeWritingReviewId && !library.querySelector("form")) {
        renderLibrary($("#librarySearch")?.value);
      }
    });
  }

  function ensurePassageGlossariesForItems(items) {
    const ids = new Set();
    for (const item of items) {
      const id = String(item?.passageId || "");
      if (id && (isYkiPassageId(id) || isReadingPassageId(id))) ids.add(id);
    }
    for (const id of ids) loadPassageGlossary(id, state.language);
  }

  function curatedDefinition(term, passageId, passage) {
    const key = wordKey(term);
    const id = passageId || passage?.id;
    const words = id ? passageWords.get(id) : null;
    const wordPair = Object.hasOwn(words || {}, key) && words[key];
    if (wordPair) {
      const enMeanings = passageMeanings.get(`${id}:en`);
      const myMeanings = passageMeanings.get(`${id}:my`);
      const langMeanings = passageMeanings.get(`${id}:${state.language}`);
      const meaning = (Object.hasOwn(enMeanings || {}, key) ? enMeanings[key] : undefined)
        || (Object.hasOwn(langMeanings || {}, key) ? langMeanings[key] : undefined);
      const my = Object.hasOwn(myMeanings || {}, key) ? myMeanings[key] : undefined;
      const localized = Object.hasOwn(langMeanings || {}, key) ? langMeanings[key] : undefined;
      return {
        lemma: wordPair[0],
        ...(meaning ? { meaning } : {}),
        ...(my ? { my } : {}),
        ...(state.language !== "en" && state.language !== "my" && localized ? { localized } : {}),
        ...(wordPair[1] ? { example: wordPair[1] } : {})
      };
    }
    const legacy = passage?.glossary && Object.hasOwn(passage.glossary, key) && passage.glossary[key];
    if (legacy) {
      return {
        lemma: legacy[0],
        meaning: legacy[1],
        my: legacy[2] || (window.realFinnishI18n ? window.realFinnishI18n.translate("my", legacy[1]) : legacy[1]),
        ...(legacy[3] ? { example: legacy[3] } : {})
      };
    }
    return null;
  }

  function definition(term, passage) {
    return curatedDefinition(term, passage?.id, passage) || vocabulary.get(wordKey(term)) || {};
  }

  function saveWord(rawTerm, sentence, source, { toggle = false } = {}) {
    const term = rawTerm.replace(/\s+/g, " ");
    if (!term || !reading) return;
    const passage = reading.passage;
    const key = itemKey(term, sentence);
    const existing = practiceStore.get(key);
    const feedback = $("#readerFeedback");
    const undo = feedback.querySelector("button");
    if (existing && toggle) {
      practiceStore.save(key, null);
      reading.saved.delete(key);
      updateSavedWords();
      feedback.hidden = false;
      setCopy(feedback.querySelector("[role=status]"), "Removed · {word}", { word: term });
      undo.hidden = false;
      undo.onclick = () => {
        practiceStore.save(key, existing);
        reading.saved.add(key);
        feedback.hidden = true;
        updateSavedWords();
      };
      clearTimeout(undoTimers.get(feedback));
      undoTimers.set(feedback, setTimeout(() => { feedback.hidden = true; undoTimers.delete(feedback); }, 3500));
      return;
    }
    reading.saved.add(key);
    if (!existing) {
      practiceStore.save(key, { term, sentence, passageId: passage.id, title: passage.title, savedAt: Date.now(), ...(reading.mode === "yki" ? { source: "YKI", level: passage.level } : {}), ...definition(term, passage) });
      window.realFinnishTrack?.("word_saved", {
        source_mode: reading.mode === "yki" ? "yki_reading" : (passage.topic === "My text" ? "personal_text" : "reading"),
        level: passage.level || "custom"
      });
      animateSave(term, source);
    }
    updateSavedWords();
    feedback.hidden = false;
    setCopy(feedback.querySelector("[role=status]"), existing ? "Already saved · {word}" : "Saved · {word}", { word: term });
    undo.hidden = Boolean(existing);
    undo.onclick = () => {
      practiceStore.save(key, null);
      reading.saved.delete(key);
      feedback.hidden = true;
      updateSavedWords();
    };
    clearTimeout(undoTimers.get(feedback));
    undoTimers.set(feedback, setTimeout(() => { feedback.hidden = true; undoTimers.delete(feedback); }, 3500));
  }

  function updateSavedWords() {
    if (!$("#readerCount") || !reading) return;
    for (const key of [...reading.saved]) {
      if (!practiceStore.get(key)) reading.saved.delete(key);
    }
    read.querySelectorAll(".reader-word").forEach((word) => {
      const key = itemKey(word.dataset.term, word.parentElement.dataset.context);
      const saved = Boolean(practiceStore.get(key));
      word.classList.toggle("is-saved", saved);
      if (saved) reading.saved.add(key);
      else reading.saved.delete(key);
    });
    bindCopy($("#readerCount"), () => number(reading.saved.size));
  }

  function animateSave(term, source) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !source.animate) return;
    const start = source.getBoundingClientRect();
    const end = $("#readerLibrary").getBoundingClientRect();
    const chip = element("span", term, "flying-word");
    chip.setAttribute("aria-hidden", "true");
    chip.style.left = `${start.left}px`;
    chip.style.top = `${start.top}px`;
    document.body.append(chip);
    const motion = chip.animate([
      { transform: "translate(0, 0) scale(1)", opacity: 1 },
      { transform: `translate(${end.left - start.left}px, ${end.top - start.top}px) scale(.45)`, opacity: .15 }
    ], { duration: 360, easing: "cubic-bezier(.22,.7,.3,1)" });
    motion.onfinish = () => chip.remove();
    motion.oncancel = () => chip.remove();
  }

  function finishReading() {
    const { passage, saved } = reading;
    const elapsed = stopReadingTimer();
    const details = { passageId: passage.id, durationMs: Math.round(elapsed), practiceTimeTracked: true };
    const sessionId = crypto.randomUUID();
    const previous = practiceStore.entries("session:").map(([, session]) => session)
      .filter((session) => session.passageId === passage.id && session.durationMs > 0)
      .sort((left, right) => right.completedAt.localeCompare(left.completedAt))[0];
    closeReading();
    activeReviewPassage = passage;
    html(read, `
      <div class="practice-heading"><h1>Reading review</h1><p id="readSummary"></p></div>
      <div id="comprehension"></div>
      <h2>Words from this session</h2><div class="content-list" id="reviewWords"></div>
      <div class="action-row" id="reviewActions"></div>`);
    bindCopy($("#readSummary"), () => [passageTitle(passage), elapsed ? displayTime(elapsed) : copy("Untimed"), copy("{count} saved", { count: number(saved.size) })].join(" · "));
    if (previous) $("#readSummary").after(bindCopy(element("p", undefined, "muted"), () => copy("Previous timed reading · {time}", { time: displayTime(previous.durationMs) })));
    const check = $("#comprehension");
    const questions = Array.isArray(passage.questions) && passage.questions.length
      ? passage.questions
      : passage.check
        ? [{ prompt: passage.check[0], options: passage.check[1], answer: passage.check[2] }]
        : null;
    if (questions) {
      const form = element("form", undefined, "yki-questions");
      const headingWrap = element("div", undefined, "practice-heading");
      const title = label("h2", "Check your understanding");
      title.tabIndex = -1;
      headingWrap.append(title);
      const summary = element("p", "", "yki-summary");
      summary.id = "readCheckSummary";
      summary.setAttribute("role", "status");
      summary.tabIndex = -1;
      form.append(headingWrap, summary);

      let submitted = false;
      let submittedAnswers = {};
      const results = [];

      questions.forEach((q, qi) => {
        const fieldset = element("fieldset", undefined, "yki-question");
        const legend = element("legend", `${qi + 1}. ${q.prompt}`);
        legend.lang = "fi";
        fieldset.append(legend);
        q.options.forEach((optText, oj) => {
          const optLabel = element("label", undefined, "yki-option");
          const input = element("input");
          input.type = "radio";
          input.name = `q${qi}`;
          input.value = String(oj);
          input.required = true;
          input.setAttribute("aria-describedby", `readExplanation${qi}`);
          const span = element("span", optText);
          span.lang = "fi";
          optLabel.append(input, span);
          fieldset.append(optLabel);
        });
        const resultBox = element("div", undefined, "yki-result");
        resultBox.hidden = true;
        const verdict = element("p", "", "yki-verdict");
        const explanation = element("p", "", "yki-explanation");
        explanation.id = `readExplanation${qi}`;
        resultBox.append(verdict, explanation);
        fieldset.append(resultBox);
        form.append(fieldset);
        results.push({ fieldset, resultBox, verdict, explanation, q, qi });
      });

      const submitBtn = label("button", "Check answers", "primary-button");
      submitBtn.type = "submit";
      form.append(submitBtn);

      const refreshCheckFeedback = () => {
        results.forEach(({ fieldset, resultBox, verdict, explanation, q, qi }) => {
          const chosen = submittedAnswers[qi];
          const right = String(chosen) === String(q.answer);
          resultBox.hidden = !submitted;
          if (submitted) fieldset.dataset.verdict = right ? "correct" : "wrong";
          else delete fieldset.dataset.verdict;
          fieldset.querySelectorAll(".yki-option").forEach((optionNode, oj) => {
            optionNode.classList.toggle("is-correct", submitted && right && oj === q.answer);
            optionNode.classList.toggle("is-wrong", submitted && !right && String(chosen) === String(oj));
          });
          bindCopy(verdict, () => {
            if (!submitted) return "";
            return right ? copy("Correct") : copy("Incorrect. Try again.");
          });
          bindCopy(explanation, () => {
            if (!(submitted && right)) return "";
            const lang = state.language || "en";
            const list = passage.explanations?.[lang] || passage.explanations?.en || [];
            const text = list[qi] || q.explanation?.[lang] || q.explanation?.en || "";
            return text ? copy("Explanation: {explanation}", { explanation: text }) : "";
          });
          bindCopy(explanation, () => (passage.explanations?.[state.language] ? state.language : "en"), "lang");
        });
        bindCopy(submitBtn, () => copy(submitted ? "Check answers again" : "Check answers"));
        bindCopy(summary, () => {
          if (!submitted) return "";
          const correct = questions.filter((q, qi) => String(submittedAnswers[qi]) === String(q.answer)).length;
          const summaryKey = correct < questions.length
            ? "{correct} / {total} correct · {percent}%. Try the incorrect questions again."
            : "{correct} / {total} correct · {percent}%. Review the explanations below.";
          return copy(summaryKey, {
            correct: number(correct),
            total: number(questions.length),
            percent: number(Math.round((correct / questions.length) * 100))
          });
        });
      };

      form.onsubmit = (event) => {
        event.preventDefault();
        const data = new FormData(form);
        submittedAnswers = Object.fromEntries(questions.map((_, qi) => [qi, data.get(`q${qi}`) ?? ""]));
        submitted = true;
        refreshCheckFeedback();
        const correct = questions.filter((q, qi) => String(submittedAnswers[qi]) === String(q.answer)).length;
        if (correct === questions.length) record("reading", 1, { ...details, qualified: true }, sessionId);
        summary.focus();
      };

      refreshCheckFeedback();
      check.append(form);
      const original = element("details", undefined, "form-panel");
      original.append(label("summary", "Look back at the passage"));
      const text = element("p", passage.text, "original-text");
      text.lang = "fi";
      original.append(text);
      check.append(original);
      record("reading", 0, { ...details, qualified: false }, sessionId);
    } else {
      record("reading", 1, { ...details, qualified: elapsed >= 60000 });
      check.append(label("p", elapsed >= 60000 ? "Today’s reading goal is complete." : "For your own texts, one timed minute counts toward your daily goal."));
    }
    const items = [...saved].map((key) => [key, practiceStore.get(key)]).filter(([, item]) => item);
    const list = $("#reviewWords");
    list.append(...items.map(([key, item]) => wordCard(key, item)));
    if (!items.length) list.append(label("p", "No words saved this time.", "muted"));
    $("#reviewActions").append(
      button("Read again", () => openPassage(passage, { skipNav: true }), "primary-button"),
      button("Open Library", () => go("library")),
      button("All texts", () => renderReadList(passage.level || null))
    );
    window.scrollTo(0, 0);
  }

  function pronounceRow(tag, text, className = "") {
    const row = element("div", undefined, className ? `word-speak-row ${className}-row` : "word-speak-row");
    const node = element(tag, text, className || undefined);
    node.lang = "fi";
    row.append(node);
    if (window.realFinnishSpeech?.createButton) {
      row.append(window.realFinnishSpeech.createButton(text, { copy, bindCopy }));
    }
    return row;
  }

  function wordCard(key, item) {
    const card = element("article", undefined, "word-card");
    const { lemma, meaning, my, localized, example } = wordDetails(item);
    card.append(pronounceRow("h3", item.term));
    if (lemma && wordKey(lemma) !== wordKey(item.term)) card.append(pronounceRow("p", lemma, "word-lemma"));
    card.append(bindCopy(element("p", undefined, itemMeaning(item) ? "" : "muted"), () => itemMeaning(item) || copy("Meaning needed")));
    if (example) {
      const exampleEl = element("p", example, "word-example");
      exampleEl.lang = "fi";
      card.append(exampleEl);
    }
    const context = element("p", item.sentence, "word-context");
    context.lang = "fi";
    card.append(context, bindCopy(element("p", undefined, "muted"), () => item.title || copy("My Finnish text")));
    const actions = element("div", undefined, "action-row");
    const statusNote = element("p", "", "feedback");
    statusNote.hidden = true;
    const hasMeaning = Boolean(meaning || my || localized);
    const isBuiltInPassage = isYkiPassageId(item.passageId) || isReadingPassageId(item.passageId);
    const showAiButton = !hasMeaning || (!isBuiltInPassage && !item.ai && !item.custom);
    if (showAiButton) {
      const aiButton = button("AI meaning", () => fetchAiMeaning());
      async function fetchAiMeaning() {
        statusNote.hidden = true;
        aiButton.disabled = true;
        setCopy(aiButton, "Getting meaning…");
        try {
          const result = await realFinnishAI.lookup({ term: item.term, sentence: item.sentence });
          const updated = {
            ...item,
            ...(result.lemma ? { lemma: result.lemma } : {}),
            ...(result.en ? { meaning: result.en } : {}),
            ...(result.my ? { my: result.my } : {}),
            ai: true
          };
          practiceStore.save(key, updated);
          if (getActiveScreenName() === "library") renderLibrary($("#librarySearch").value);
          else card.replaceWith(wordCard(key, updated));
        } catch (error) {
          aiButton.disabled = false;
          setCopy(aiButton, "AI meaning");
          if (["quota_exceeded", "auth_required", "setup_required", "invalid_key"].includes(error?.code)) {
            openAiDialog({ reason: error.code, limit: error.limit || 20, retry: fetchAiMeaning });
            return;
          }
          setCopy(statusNote, error?.code === "offline"
            ? "Connect to the internet to fetch an AI meaning."
            : "Couldn’t fetch AI meaning right now. Try again.");
          statusNote.hidden = false;
        }
      }
      actions.append(aiButton);
    }
    actions.append(button(hasMeaning ? "Edit meaning" : "Add meaning", () => {
      if (card.querySelector("form")) return;
      const form = element("form", undefined, "meaning-form");
      const field = label("label", "Meaning");
      const input = element("input");
      input.required = true;
      input.maxLength = 240;
      input.value = (state.language === "en" ? meaning : state.language === "my" ? my : localized || meaning) || "";
      const meaningLanguage = state.language;
      field.append(input);
      const save = label("button", "Save meaning", "primary-button");
      save.type = "submit";
      form.append(field, save, button("Cancel", () => form.remove()));
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (!input.value.trim()) return;
        const fieldKey = meaningLanguage === "en" ? "meaning" : meaningLanguage;
        const updated = { ...item, [fieldKey]: input.value.trim(), custom: true };
        practiceStore.save(key, updated);
        if (getActiveScreenName() === "library") renderLibrary($("#librarySearch").value);
        else card.replaceWith(wordCard(key, updated));
      });
      card.append(form);
      input.focus();
    }), trashButton("Remove", () => {
      practiceStore.save(key, null);
      if (getActiveScreenName() === "library") renderLibrary($("#librarySearch")?.value);
      else card.remove();
    }));
    card.append(actions);
    if (showAiButton) card.append(statusNote);
    return card;
  }

  function wordDetails(item) {
    const passage = reading?.passage?.id === item.passageId
      ? reading.passage
      : activeReviewPassage?.id === item.passageId
        ? activeReviewPassage
        : null;
    const curated = curatedDefinition(item.term, item.passageId, passage);
    if (curated) {
      return !item.custom && !item.ai ? { ...item, ...curated } : { ...curated, ...item };
    }
    const fallback = definition(item.term, passage);
    return { ...fallback, ...item };
  }

  function itemMeaning(item) {
    const details = wordDetails(item);
    if (state.language === "en") return details.meaning || details.my || "";
    if (state.language === "my") return details.my || details.meaning || "";
    return details[state.language] || details.localized || details.meaning || details.my || "";
  }

  function learnedEntries() {
    const vocabularyEntries = practiceStore.learnedVocabulary().map((word) => {
      const target = getFinnishTarget(word);
      const indexed = vocabulary.get(wordKey(target));
      return {
        term: target, lemma: word.kirjakieli || "", meaning: word.english || "",
        my: word.definitions?.my || "", example: word.example || indexed?.example || "",
        category: word.category, learnedAt: word.learnedAt, word
      };
    });
    return [...practiceStore.entries("word:").filter(([, item]) => item.learnedAt)
      .map(([key, item]) => ({ ...item, key })), ...vocabularyEntries];
  }

  function entrySource(item) {
    if (item.word) {
      const category = categories.find(({ id }) => id === item.category) || fallbackCategories.find(({ id }) => id === item.category);
      return category ? getCategoryTitle(category) : copy("Speech Vocabulary");
    }
    return item.title || copy("My Finnish text");
  }

  function learnedGroups(items) {
    const groups = new Map();
    for (const item of items) {
      const key = wordKey(item.term).trim().replace(/\s+/g, " ");
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    return [...groups.values()].sort(([left], [right]) => left.term.localeCompare(right.term, "fi"));
  }

  function learnedCard(items) {
    const card = element("article", undefined, "word-card");
    card.append(pronounceRow("h3", items[0].term));
    const distinct = new Set();
    for (const item of items) {
      const details = wordDetails(item);
      const id = JSON.stringify([details.lemma, details.meaning, details.my, item.sentence, item.title, item.category]);
      if (distinct.has(id)) continue;
      distinct.add(id);
      const row = element("div", undefined, "learned-entry");
      if (details.lemma && wordKey(details.lemma) !== wordKey(item.term)) {
        row.append(pronounceRow("p", details.lemma, "word-lemma"));
      }
      row.append(bindCopy(element("p"), () => itemMeaning(item) || copy("Meaning needed")));
      if (details.example) {
        const exampleEl = element("p", details.example, "word-example");
        exampleEl.lang = "fi";
        row.append(exampleEl);
      }
      if (item.sentence) {
        const sentence = element("p", item.sentence, "word-context");
        sentence.lang = "fi";
        row.append(sentence);
      }
      row.append(bindCopy(element("p", undefined, "muted"), () => entrySource(item)));
      if (item.key) row.append(button("Put back in Saved words", () => {
        const { key, learnedAt, ...savedItem } = item;
        practiceStore.save(key, savedItem);
        renderLibrary($("#librarySearch").value);
      }));
      card.append(row);
    }
    return card;
  }

  function savedEntries() {
    return practiceStore.entriesWithMeta("word:")
      .filter(([, item]) => !item.learnedAt)
      .sort(([, leftItem, leftUpdated], [, rightItem, rightUpdated]) => {
        const leftTime = Math.max(Number(leftUpdated) || 0, Number(leftItem?.savedAt) || 0);
        const rightTime = Math.max(Number(rightUpdated) || 0, Number(rightItem?.savedAt) || 0);
        if (rightTime !== leftTime) return rightTime - leftTime;
        return String(leftItem.term || "").localeCompare(String(rightItem.term || ""), "fi");
      })
      .map(([key, item]) => [key, item]);
  }

  function writingReviewEntries() {
    return practiceStore.entriesWithMeta("writing-review:")
      .sort(([, leftItem, leftUpdated], [, rightItem, rightUpdated]) => {
        const leftTime = Math.max(Number(leftItem?.savedAt) || 0, Number(leftUpdated) || 0);
        const rightTime = Math.max(Number(rightItem?.savedAt) || 0, Number(rightUpdated) || 0);
        return rightTime - leftTime;
      })
      .map(([key, item]) => [key, item]);
  }

  function formatReviewDuration(ms) {
    const totalSec = Math.max(0, Math.round(Number(ms || 0) / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function writingReviewTitle(entry) {
    const lang = state.language === "my" ? "my" : "en";
    return entry.title?.[lang] || entry.title?.en || entry.title?.fi || "";
  }

  function writingReviewCard(key, entry) {
    const card = element("article", undefined, "word-card writing-review-card");
    const passed = Boolean(entry.review?.passedLevel);
    const badge = element("span", undefined, `writing-review-badge${passed ? " is-pass" : " is-work"}`);
    bindCopy(badge, () => `${copy(passed ? "Meets level target" : "Keep building toward target")} · ${copy(entry.level || "Perustaso")}`);
    card.append(badge);

    const locTitle = writingReviewTitle(entry);
    const heading = element("h3", locTitle || entry.title?.fi || "");
    if (!locTitle && entry.title?.fi) heading.lang = "fi";
    card.append(heading);

    if (entry.title?.fi && locTitle && locTitle !== entry.title.fi) {
      const fiSub = element("p", entry.title.fi, "word-lemma");
      fiSub.lang = "fi";
      card.append(fiSub);
    }

    const metaParts = [];
    const ts = Number(entry.reviewedAt || entry.savedAt) || 0;
    if (ts) {
      metaParts.push(new Intl.DateTimeFormat(state.language || "en", { day: "numeric", month: "short", year: "numeric" }).format(new Date(ts)));
    }
    const usedMs = Number(entry.elapsedMs) || 0;
    const durationMin = Number(entry.durationMinutes) || 0;
    if (usedMs > 0 && durationMin > 0) {
      metaParts.push(copy("Time: {used} / {limit}", {
        used: formatReviewDuration(usedMs),
        limit: formatReviewDuration(durationMin * 60_000)
      }));
    }
    metaParts.push(copy("{count} words", { count: number(Number(entry.wordCount) || 0) }));
    card.append(bindCopy(element("p", undefined, "muted writing-review-meta"), () => metaParts.join(" · ")));

    if (entry.review?.levelFit) {
      const preview = element("p", entry.review.levelFit, "writing-review-fit");
      card.append(preview);
    }

    const actions = element("div", undefined, "action-row");
    actions.append(
      button("Open review", () => realFinnishNavigation.go(realFinnishNavigation.writingReviewPath(entry.id)), "primary-button"),
      trashButton("Delete", () => {
        if (!window.confirm(copy("Delete this saved writing review?"))) return;
        practiceStore.save(key, null);
        renderLibrary($("#librarySearch")?.value);
      })
    );
    card.append(actions);
    return card;
  }

  function renderLibraryWritingReview(reviewId) {
    const entry = practiceStore.get(`writing-review:${reviewId}`);
    if (!entry) {
      activeWritingReviewId = null;
      showScreen("notFound");
      return;
    }
    libraryView = "writing";
    activeWritingReviewId = reviewId;
    window.realFinnishYkiWriting?.renderSavedReview(library, entry, {
      onBack: () => {
        activeWritingReviewId = null;
        libraryView = "writing";
        realFinnishNavigation.go("/library");
      },
      onDelete: () => {
        practiceStore.save(`writing-review:${entry.id}`, null);
        activeWritingReviewId = null;
        libraryView = "writing";
        realFinnishNavigation.go("/library", { replace: true });
      }
    });
    window.scrollTo(0, 0);
  }

  function renderLibrary(query = "") {
    activeWritingReviewId = null;
    const learned = libraryView === "learned";
    const writing = libraryView === "writing";
    html(library, `
      <div class="practice-heading"><h1>My Library</h1><p id="libraryIntro"></p></div>
      <div class="library-controls">
        <div class="action-row" id="libraryViews"></div>
        <div class="action-row" id="libraryActions"></div>
      </div>
      <p class="muted" id="libraryPracticeNote" hidden>Add a meaning to at least one saved word to practise.</p>
      <label class="library-filter"><span id="librarySearchLabel"></span><input type="search" id="librarySearch"></label>
      <div class="content-list" id="libraryWords"></div>`);
    const search = $("#librarySearch");
    const list = $("#libraryWords");
    search.value = query;
    setCopy($("#libraryIntro"), writing
      ? "Saved YKI Writing attempts with full AI Tutor feedback and test time."
      : learned
        ? "Speech Vocabulary and Library words you’ve learned, in one place."
        : "Words and phrases saved in their original context.");
    setCopy($("#librarySearchLabel"), writing
      ? "Find a saved writing review"
      : learned
        ? "Find a learned word"
        : "Find a saved word");
    for (const [view, key] of [["saved", "Saved words"], ["learned", "Learned words"], ["writing", "Writing reviews"]]) {
      const control = button(key, () => {
        libraryView = view;
        renderLibrary();
        $("[aria-pressed=true][data-library-view]")?.focus();
      });
      control.dataset.libraryView = view;
      control.setAttribute("aria-pressed", String(libraryView === view));
      $("#libraryViews").append(control);
    }
    if (resumeFromLibrary || libraryReturnPath) library.prepend(button("Back to reading", () => {
      if (libraryReturnPath) return realFinnishNavigation.go(libraryReturnPath);
      resumeFromLibrary = false;
      go(reading?.mode || "read");
    }));
    if (writing) {
      const reviews = writingReviewEntries();
      const fillReviews = () => {
        const term = wordKey(search.value.trim());
        const matches = (entry) => !term || [
          entry.title?.fi,
          entry.title?.en,
          entry.title?.my,
          entry.level,
          entry.text,
          entry.review?.improvedVersion
        ].filter(Boolean).some((value) => wordKey(value).includes(term));
        const cards = reviews.filter(([, entry]) => matches(entry)).map(([key, entry]) => writingReviewCard(key, entry));
        list.replaceChildren(...cards);
        if (!cards.length) {
          list.append(label("p", term
            ? "No matching writing reviews."
            : "No saved writing reviews yet. After submitting a YKI Writing task, tap Save review to keep it here.", "empty-state"));
        }
      };
      search.addEventListener("input", fillReviews);
      fillReviews();
      return;
    }
    const saved = savedEntries();
    const known = learnedEntries();
    ensurePassageGlossariesForItems([...saved.map(([, item]) => item), ...known]);
    const exportControl = button("Export CSV", exportLibrary);
    exportControl.disabled = !saved.length && !known.length;
    $("#libraryActions").append(exportControl);
    if (!learned) {
      const eligible = saved.filter(([, item]) => itemMeaning(item));
      const practice = button("Practice saved words", () => {
        renderLibraryPracticeSetup(eligible);
      }, "primary-button");
      practice.disabled = !eligible.length;
      $("#libraryActions").prepend(practice);
      $("#libraryPracticeNote").hidden = !saved.length || Boolean(eligible.length);
    }
    const fill = () => {
      const term = wordKey(search.value.trim());
      const matches = (item) => {
        const { lemma, meaning, my } = wordDetails(item);
        return [item.term, lemma, meaning, my].filter(Boolean).some((value) => wordKey(value).includes(term));
      };
      const cards = learned ? learnedGroups(known.filter(matches)).map(learnedCard)
        : saved.filter(([, item]) => matches(item)).map(([key, item]) => wordCard(key, item));
      list.replaceChildren(...cards);
      if (!cards.length) {
        list.append(label("p", term ? "No matching words." : learned ? "No learned words yet." : "Your saved words will appear here.", "empty-state"));
      }
    };
    search.addEventListener("input", fill);
    fill();
  }

  function csvField(value) {
    const text = String(value ?? "");
    const spreadsheetSafe = /^[\s\uFEFF]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(text) ? "'" + text : text;
    return '"' + spreadsheetSafe.replaceAll('"', '""') + '"';
  }

  function exportLibrary() {
    const header = ["Word or phrase", "Base form", "Meaning (English)", "Meaning (Burmese)", "Original sentence", "Source", "Status"].map((key) => copy(key));
    const saved = savedEntries().map(([, item]) => item);
    const rows = [...saved, ...learnedEntries()].map((item) => {
      const { lemma, meaning, my } = wordDetails(item);
      return [item.term, lemma, meaning, my, item.sentence, entrySource(item), copy(item.learnedAt || item.word ? "Learned" : "Saved")];
    });
    const csv = [header, ...rows].map((row) => row.map(csvField).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv, "\r\n"], { type: "text/csv;charset=utf-8" }));
    const link = element("a");
    link.href = url;
    link.download = "realfinnish-library.csv";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function practiceAnswer(value) {
    return wordKey(value).replace(/\s+/g, " ").trim().replace(/[.!?]+$/u, "");
  }

  function hideAnswer(item) {
    const termPattern = item.term.split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
    const pattern = new RegExp(`(?<![\\p{L}\\p{M}])${termPattern}(?![\\p{L}\\p{M}])`, "giu");
    const sentence = (item.sentence || "").normalize("NFC");
    const masked = sentence.replace(pattern, "_____");
    return masked === sentence ? "" : masked;
  }

  function showLibraryList(view = "saved") {
    libraryPractice = null;
    libraryView = view;
    renderLibrary();
  }

  function renderLibraryPracticeSetup(eligible) {
    const total = eligible.length;
    const defaultAmount = Math.min(10, total);
    html(library, `
      <div class="section-bar"><button type="button" id="cancelLibrarySetup" class="quiet-button">Back to saved words</button></div>
      <div class="practice-heading">
        <p class="eyebrow" id="libraryAvailableCount"></p>
        <h1>How many words today?</h1>
      </div>
      <form class="setup-form" id="librarySetupForm">
        <label for="libraryWordAmount">Words to practice</label>
        <input id="libraryWordAmount" name="wordAmount" type="number" min="1" max="${total}" step="1" inputmode="numeric" value="${defaultAmount}" required>
        <p class="feedback" id="librarySetupFeedback" aria-live="polite"></p>
        <button class="primary-button" type="submit">Choose Words</button>
      </form>`);
    bindCopy($("#libraryAvailableCount"), () => copy("{count} words available", { count: number(total) }));
    $("#cancelLibrarySetup").onclick = () => showLibraryList();
    const input = $("#libraryWordAmount");
    const feedback = $("#librarySetupFeedback");
    $("#librarySetupForm").addEventListener("submit", (event) => {
      event.preventDefault();
      const requested = Number.parseInt(input.value, 10);
      if (!Number.isInteger(requested) || requested < 1) {
        setCopy(feedback, "Choose at least 1 word.");
        feedback.className = "feedback is-wrong";
        return;
      }
      const amount = Math.min(requested, total);
      const chosen = shuffleWords(eligible).slice(0, amount);
      renderLibraryPracticeStudy(chosen, eligible);
    });
    input.focus();
  }

  function renderLibraryPracticeStudy(chosen, eligible) {
    html(library, `
      <div class="section-bar"><button type="button" id="backLibrarySetup" class="quiet-button">Back to saved words</button></div>
      <div class="practice-heading">
        <p class="eyebrow" id="libraryStudyCount"></p>
        <h1>Study first, then practice.</h1>
        <p>Read through the list at your own pace. Start when you feel ready.</p>
      </div>
      <div class="content-list" id="libraryStudyList"></div>
      <div class="bottom-action">
        <button class="primary-button" type="button" id="startLibraryPracticeBtn">Start Practice</button>
      </div>`);
    bindCopy($("#libraryStudyCount"), () => copy("{count} words", { count: number(chosen.length) }));
    $("#backLibrarySetup").onclick = () => renderLibraryPracticeSetup(eligible);
    const list = $("#libraryStudyList");
    for (const [, item] of chosen) {
      const { lemma, meaning, my, localized, example } = wordDetails(item);
      const card = element("article", undefined, "word-card");
      card.append(pronounceRow("h3", item.term));
      if (lemma && wordKey(lemma) !== wordKey(item.term)) card.append(pronounceRow("p", lemma, "word-lemma"));
      card.append(bindCopy(element("p"), () => itemMeaning(item)));
      if (example) {
        const exampleEl = element("p", example, "word-example");
        exampleEl.lang = "fi";
        card.append(exampleEl);
      }
      if (item.sentence) {
        const context = element("p", item.sentence, "word-context");
        context.lang = "fi";
        card.append(context);
      }
      list.append(card);
    }
    $("#startLibraryPracticeBtn").onclick = () => {
      libraryPractice = { queue: shuffleWords(chosen), index: 0, correct: 0 };
      renderLibraryPractice();
    };
    window.scrollTo(0, 0);
  }

  function renderLibraryPractice() {
    const session = libraryPractice;
    if (session.index === session.queue.length) {
      html(library, '<div class="practice-heading"><h1>Practice complete</h1><p id="libraryResult"></p></div>');
      bindCopy($("#libraryResult"), () => copy("Newly learned · {count}", { count: number(session.correct) }));
      const actions = element("div", undefined, "action-row");
      actions.append(button("Back to saved words", () => showLibraryList()), button("View all learned words", () => showLibraryList("learned"), "primary-button"));
      library.append(actions);
      return;
    }
    const [key, item] = session.queue[session.index];
    html(library, `
      <div class="section-bar"><button type="button" id="endLibraryPractice" class="quiet-button">End practice</button><span id="libraryProgress"></span></div>
      <div class="practice-heading"><h1>Library practice</h1><p>Type the Finnish word or phrase that matches the meaning.</p></div>
      <div class="word-card library-practice-card">
        <h2 id="libraryCue"></h2><p lang="fi" class="word-context" id="libraryContext" hidden></p>
        <form id="libraryPracticeForm">
          <label for="libraryAnswer">Your Finnish answer</label>
          <input id="libraryAnswer" lang="fi" required autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="12000">
          <div class="action-row" id="libraryPracticeActions">
            <button type="submit" class="primary-button">Check answer</button>
            <button type="button" id="revealLibraryAnswer" class="quiet-button">Show answer</button>
          </div>
        </form>
        <p role="status" id="libraryPracticeFeedback"></p>
        <p lang="fi" id="revealedLibraryAnswer" hidden></p>
      </div>`);
    $("#endLibraryPractice").onclick = () => showLibraryList();
    bindCopy($("#libraryProgress"), () => copy("Word {current} of {total}", { current: number(session.index + 1), total: number(session.queue.length) }));
    bindCopy($("#libraryCue"), () => itemMeaning(item));
    const context = $("#libraryContext");
    context.textContent = hideAnswer(item);
    context.hidden = !context.textContent;
    const form = $("#libraryPracticeForm");
    const field = $("#libraryAnswer");
    const feedback = $("#libraryPracticeFeedback");
    const finish = (correct) => {
      if (correct) {
        const latest = practiceStore.get(key);
        if (latest && !latest.learnedAt) {
          practiceStore.save(key, { ...latest, learnedAt: new Date().toISOString() });
          window.realFinnishTrack?.("word_learned", { source_mode: "library" });
          session.correct++;
        }
      }
      setCopy(feedback, correct ? "Correct. Moved to Learned words." : "Still in Saved words.");
      field.readOnly = true;
      const answer = $("#revealedLibraryAnswer");
      const answerText = element("span", item.term);
      answerText.lang = "fi";
      answer.replaceChildren(answerText);
      if (window.realFinnishSpeech?.createButton) {
        answer.append(window.realFinnishSpeech.createButton(item.term, { copy, bindCopy }));
      }
      answer.hidden = false;
      const revealedLemma = wordDetails(item).lemma;
      if (revealedLemma && wordKey(revealedLemma) !== wordKey(item.term)) {
        answer.after(pronounceRow("p", revealedLemma, "word-lemma"));
      }
      const next = button("Next word", () => {
        session.index++;
        renderLibraryPractice();
      }, "primary-button");
      $("#libraryPracticeActions").replaceChildren(next);
      next.focus();
    };
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (field.readOnly) return;
      if (practiceAnswer(field.value) === practiceAnswer(item.term)) {
        finish(true);
      } else {
        setCopy(feedback, "Try again, or show the answer.");
        field.select();
      }
    });
    $("#revealLibraryAnswer").onclick = () => finish(false);
    field.focus();
  }

  function go(mode) {
    clearTimeout(state.timerId);
    showScreen(mode);
  }

  function renderSpeak() {
    if (realFinnishNavigation.ready && !realFinnishNavigation.applying) return realFinnishNavigation.go('/learning/speaking');
    html(speak, `
      <div class="practice-heading"><h1>Quick Reply</h1><p>Read the question and start answering aloud before the card turns. Take the remaining time to finish your thought.</p></div>
      <div class="speak-setup"><form id="drillSetup">
        <label>Level <select name="level">${levelOptions}</select></label>
        <label>Time to start <select name="preview"><option value="3">3 seconds</option><option value="5">5 seconds</option><option value="8">8 seconds</option><option value="0">Untimed</option></select></label>
        <button class="primary-button" type="submit">Start five cards</button></form>
      </div>
      <details class="form-panel"><summary>Add your own card</summary>
        <form id="addCard"><label>Question <input name="prompt" required maxlength="250"></label>
        <label>Sample answer <textarea name="answer" required maxlength="500" rows="3"></textarea></label>
        <label>Time to finish (seconds) <input name="seconds" required type="number" min="4" max="90" value="12"></label>
        <button class="primary-button" type="submit">Save card</button></form>
      </details>
      <div id="myCards" class="content-list"></div>`);
    const setup = $("#drillSetup");
    const ownCards = practiceStore.entries("card:").map(([, card]) => card);
    if (ownCards.length) {
      const option = label("option", "My cards");
      option.value = "personal";
      setup.elements.level.append(option);
      $("#myCards").append(label("h2", "My cards"));
      ownCards.forEach((card) => {
        const row = element("div", undefined, "custom-card-row");
        const prompt = element("strong", card.prompt);
        prompt.lang = "fi";
        row.append(prompt, trashButton("Remove", () => {
          practiceStore.save("card:" + card.id, null);
          if (ownCards.length === 1 && speakLevel === "personal") speakLevel = "A1";
          renderSpeak();
        }));
        $("#myCards").append(row);
      });
    }
    setup.elements.level.value = speakLevel === "personal" && !ownCards.length ? "A1" : speakLevel;
    setup.elements.preview.value = previewSeconds;
    setup.elements.level.onchange = (event) => { speakLevel = event.target.value; };
    setup.elements.preview.onchange = (event) => { previewSeconds = event.target.value; };
    setup.onsubmit = (event) => {
      event.preventDefault();
      const cardPool = speakLevel === "personal" ? ownCards : speakingCards.filter((card) => card.level === speakLevel);
      if (!cardPool.length) return;
      const shuffled = shuffleWords(cardPool);
      drill = { cards: Array.from({ length: 5 }, (_, index) => shuffled[index % shuffled.length]), index: 0, attempts: [], preview: Number(previewSeconds) };
      if (realFinnishNavigation.ready && !realFinnishNavigation.applying) return realFinnishNavigation.go('/learning/speaking/practice');
      renderDrill();
    };
    $("#addCard").onsubmit = (event) => {
      event.preventDefault();
      const data = new FormData(event.target);
      const prompt = data.get("prompt").trim();
      const answer = data.get("answer").trim();
      if (!prompt || !answer) return;
      const id = crypto.randomUUID();
      practiceStore.save("card:" + id, { id, prompt, answer, seconds: Number(data.get("seconds")) });
      speakLevel = "personal";
      renderSpeak();
    };
  }

  function renderDrill() {
    clearInterval(drillClock);
    const card = drill.cards[drill.index];
    html(speak, `
      <div class="section-bar"><button class="quiet-button" type="button" id="leaveDrill">End practice</button><span id="cardProgress"></span></div>
      <div id="replyCard" class="reply-card" data-phase="front">
        <span id="replyStage">Question</span>
        <h1 id="replyPrompt" lang="fi"></h1>
        <p id="replyCue"></p>
        <p id="replyCount" class="reply-count tabular"></p>
        <p id="replyResult" role="status" class="sr-only"></p>
      </div>
      <div id="replyActions" class="action-row"></div>`);
    $("#leaveDrill").onclick = () => {
      if (realFinnishNavigation.ready) return realFinnishNavigation.go('/learning/speaking');
      closeDrill(); renderSpeak();
    };
    bindCopy($("#cardProgress"), () => {
      const progress = copy("Card {current} of {total}", { current: number(drill.index + 1), total: number(drill.cards.length) });
      return card.level ? progress + " · " + card.level : progress;
    });
    $("#replyPrompt").textContent = card.prompt;
    $("#replyCue").textContent = card.cue || "";
    const actions = $("#replyActions");
    const start = button(drill.preview ? "Show card" : "I’ve read the question", () => {
      $("#replyPrompt").hidden = false;
      if (!drill.preview) {
        startReply(card);
        return;
      }
      setCopy($("#replyResult"), "Start answering aloud.");
      actions.replaceChildren(button("Continue speaking", () => startReply(card)));
      countdown(drill.preview, () => startReply(card));
    }, "primary-button");
    $("#replyPrompt").hidden = Boolean(drill.preview);
    $("#replyCue").hidden = true;
    actions.append(start);
  }

  function countdown(seconds, next) {
    clearInterval(drillClock);
    const target = performance.now() + seconds * 1000;
    const update = () => {
      const remaining = Math.max(0, Math.ceil((target - performance.now()) / 1000));
      bindCopy($("#replyCount"), () => copy("{count}s", { count: number(remaining) }));
      if (remaining === 0) {
        clearInterval(drillClock);
        next();
      }
    };
    update();
    drillClock = setInterval(update, 100);
  }

  function startReply(card) {
    clearInterval(drillClock);
    $("#replyCard").dataset.phase = "back";
    setCopy($("#replyStage"), "Finish your answer aloud");
    setCopy($("#replyResult"), drill.preview ? "Keep speaking. The sample answer appears when the timer ends." : "Keep speaking. Show the sample answer when you’re ready.");
    $("#replyActions").replaceChildren(button("Show sample answer", () => revealReply(card), "primary-button"));
    if (drill.preview) countdown(card.seconds, () => revealReply(card));
    else $("#replyCount").textContent = "";
  }

  function revealReply(card) {
    clearInterval(drillClock);
    $("#replyCard").dataset.phase = "sample";
    setCopy($("#replyStage"), "One possible answer");
    $("#replyPrompt").textContent = card.answer;
    const cue = $("#replyCue");
    const prompt = element("span", card.prompt);
    prompt.lang = "fi";
    cue.replaceChildren(prompt);
    if (card.cue) cue.append(" · ", label("span", card.cue));
    $("#replyCue").hidden = false;
    $("#replyCount").textContent = "";
    translatedNodes.delete($("#replyCount"));
    setCopy($("#replyResult"), "Sample answer revealed. How did you do?");
    const actions = $("#replyActions");
    actions.replaceChildren(...["Try again", "Needed help", "Comfortable"].map((rating) => button(rating, () => {
      if (rating === "Try again") {
        renderDrill();
        return;
      }
      drill.attempts.push({ cardId: card.id, rating });
      drill.index++;
      if (drill.index < drill.cards.length) {
        renderDrill();
        return;
      }
      record("speaking", drill.attempts.length, { responses: drill.attempts });
      closeDrill();
      html(speak, '<div class="practice-heading"><h1>Practice complete</h1><p>Five responses completed. Today’s speaking goal is done.</p></div>');
      speak.append(button("Practise again", renderSpeak, "primary-button"));
    }, rating === "Comfortable" ? "primary-button" : "quiet-button")));
  }

  function closeDrill() {
    clearInterval(drillClock);
    drill = null;
  }

  let accountError = "";
  let accountBusy = false;

  function renderAccount() {
    const panel = $("#accountContent");
    const { user, status, error, configured, available, pending } = practiceStore.account();
    panel.replaceChildren();
    if (!configured) {
      panel.append(label("p", "No account needed. Your saved words and practice progress stay in this browser."));
      panel.append(label("p", "Google account sync will be added later to store your progress and saved words across devices.", "muted"));
      panel.append(label("p", "You can export your word list from the Library.", "muted"));
      return;
    }
    if (user) {
      panel.append(user.email || user.displayName ? element("p", user.email || user.displayName) : label("p", "Google account"));
      const message = status === "error" ? "Sync needs attention." : pending ? "Changes waiting to sync." : status === "ready" ? "Progress is synced." : "Connecting to your progress…";
      const statusEl = label("p", message, "muted");
      if (status === "error" && error) {
        bindCopy(statusEl, () => `${copy("Sync needs attention.")} (${error})`);
      }
      panel.append(statusEl);
      if (status === "error") {
        panel.append(button("Retry sync", () => practiceStore.retry(), "primary-button"));
      }
      if (practiceStore.canImport()) {
        panel.append(button("Import guest progress", () => practiceStore.importGuest(), "primary-button"));
      }
      panel.append(button("Switch Google account", () => changeAccount(practiceStore.signIn)));
      panel.append(button("Sign out", () => changeAccount(practiceStore.signOut)));
    } else {
      panel.append(label("p", "Sign in to keep your Library, settings, and progress across devices."));
      if (available) panel.append(button("Continue with Google", () => changeAccount(practiceStore.signIn), "primary-button"));
      else panel.append(label("p", status === "error" ? "Sign-in couldn’t connect. Reload the page to try again." : "Loading sign-in…", "muted"));
    }
    panel.querySelectorAll("button").forEach((control) => { control.disabled = accountBusy; });
    if (accountError) panel.append(label("p", accountError, "feedback error"));
  }

  async function changeAccount(action) {
    accountError = "";
    accountBusy = true;
    renderAccount();
    try {
      await action();
    } catch (error) {
      accountError = error.code === "auth/popup-closed-by-user" ? "Sign-in was cancelled." : "Couldn’t complete the account change. Try again.";
    } finally {
      accountBusy = false;
      renderAccount();
    }
  }

  document.addEventListener("click", (event) => {
    const control = event.target.closest("[data-mode]");
    if (!control) return;
    event.preventDefault();
    if (control.dataset.mode === "library" && reading) {
      if (reading.started !== null || reading.autoPaused) {
        reading.wasPausedForLibrary = true;
        stopReadingTimer();
      }
      resumeFromLibrary = true;
    }
    if (control.hasAttribute("data-learned-view")) {
      libraryView = "learned";
      libraryPractice = null;
    }
    go(control.dataset.mode);
  });

  document.addEventListener("realfinnish:screen", (event) => {
    const screen = event.detail;
    if (screen !== (reading?.mode || "read") && !(screen === "library" && resumeFromLibrary)) {
      const host = read;
      closeReading();
      host.replaceChildren();
    }
    if (screen !== "speak") {
      closeDrill();
      speak.replaceChildren();
    }
    if (screen !== "library") {
      libraryPractice = null;
      activeWritingReviewId = null;
      library.replaceChildren();
    }
    if (!realFinnishNavigation.applying) {
      if (screen === "read" && !reading) renderReadList();
      if (screen === "speak" && !drill) renderSpeak();
      if (screen === "library" && !libraryPractice && !activeWritingReviewId) renderLibrary();
    }
    if (screen === "main") renderToday();
  });

  document.addEventListener("realfinnish:data", () => {
    applyTheme();
    applyReadingSettings();
    renderToday();
    renderBestScore();
    updateSavedWords();
    if (getActiveScreenName() === "library" && !libraryPractice && !activeWritingReviewId && !library.querySelector("form")) {
      renderLibrary($("#librarySearch")?.value);
    }
    if (getActiveScreenName() === "read" && !reading && $("#personalTexts")) {
      renderPersonalTexts();
    }
  });
  document.addEventListener("realfinnish:language", () => {
    refreshLanguage();
    updateClock();
  });
  document.addEventListener("realfinnish:identity", (event) => {
    if (event.detail?.reason === "sign-in") {
      renderToday();
      applyTheme();
      applyReadingSettings();
      renderBestScore();
      updateSavedWords();
      if (getActiveScreenName() === "library" && !libraryPractice && !activeWritingReviewId && !library.querySelector("form")) {
        renderLibrary($("#librarySearch")?.value);
      }
      return;
    }
    state.words = [];
    state.activeCategory = null;
    state.allWords = [];
    libraryView = "saved";
    activeWritingReviewId = null;
    renderToday();
    applyTheme();
    renderBestScore();
    library.replaceChildren();
    document.querySelectorAll("#learnedTableBody, #wordList").forEach((node) => node.replaceChildren());
    $("#answerInput").value = "";
    $("#englishHint").textContent = "";
  });
  document.addEventListener("realfinnish:account", renderAccount);
  document.addEventListener("realfinnish:storage-error", () => {
    let notice = $("#storageNotice");
    if (!notice) {
      notice = label("p", "This browser couldn’t save your latest changes. Keep this tab open to continue.", "storage-notice");
      notice.id = "storageNotice";
      notice.setAttribute("role", "status");
      $(".app-header").after(notice);
    }
  });
  let pendingAiRetry = null;

  function renderAiDialog(options = {}) {
    const panel = $("#aiDialogContent");
    const saved = realFinnishAI.getConfig();
    const { reason = "", limit = 20, scope = "word" } = options;
    const provider = saved?.provider || "openrouter";
    const account = practiceStore.account();
    html(panel, `
      <p class="ai-status" id="aiDialogStatus"></p>
      <div id="aiDialogAuth"></div>
      <form class="ai-key-form" id="aiKeyForm" autocomplete="off">
        <label>AI provider
          <select name="provider" id="aiProvider">
            <option value="openrouter">OpenRouter</option>
            <option value="gemini">Google Gemini</option>
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic Claude</option>
            <option value="custom">Custom (OpenAI-compatible)</option>
          </select>
        </label>
        <label>API key
          <input name="apiKey" id="aiApiKey" type="password" autocomplete="off" spellcheck="false" required>
        </label>
        <label id="aiModelSelectWrap">Model
          <select name="modelPreset" id="aiModelSelect"></select>
        </label>
        <label id="aiModelWrap" hidden>Custom model
          <input name="model" id="aiModel" type="text" autocomplete="off" spellcheck="false">
        </label>
        <label id="aiBaseUrlWrap" hidden>Base URL
          <input name="baseUrl" id="aiBaseUrl" type="url" autocomplete="off" spellcheck="false">
        </label>
        <p class="muted ai-privacy-note">Saved only in this browser. Never sent to RealFinnish servers.</p>
        <div class="action-row">
          <button class="primary-button" type="submit">Save key</button>
          <button class="quiet-button" type="button" id="aiRemoveKey" hidden>Remove key</button>
        </div>
        <p class="feedback" id="aiKeyFeedback" role="status"></p>
      </form>
      <details class="reading-level-guide ai-key-guide" id="aiKeyGuide"${reason === "quota_exceeded" ? " open" : ""}>
        <summary>How to get a free API key</summary>
        <dl>
          <dt>OpenRouter (works in Myanmar &amp; Finland)</dt>
          <dd>1. Open openrouter.ai/keys and sign in. 2. Click Create Key and copy it. 3. Choose OpenRouter above and paste your key.</dd>
          <dt>Google Gemini (Finland &amp; supported regions)</dt>
          <dd>1. Open aistudio.google.com/apikey and sign in with Google. 2. Click Create API key and copy it. 3. Choose Google Gemini above and paste your key. Note: Google AI Studio is not directly available in Myanmar.</dd>
          <dt>OpenAI, Claude, or Custom (DeepSeek / Groq)</dt>
          <dd>Create an API key in your provider dashboard (platform.openai.com, console.anthropic.com, or platform.deepseek.com), pick the provider above, and paste your key.</dd>
        </dl>
      </details>`);

    const status = $("#aiDialogStatus");
    if (reason === "quota_exceeded") {
      bindCopy(status, () => copy(
        scope === "writing"
          ? "You’ve reached today’s free limit ({limit} AI writing reviews). Add your own AI API key below to continue now."
          : "You’ve reached today’s free limit ({limit} new AI lookups). Cached words stay free, and your quota resets tomorrow. Add your own AI API key below to continue now.",
        { limit: number(limit) }
      ));
      status.classList.add("is-alert");
    } else if (reason === "invalid_key") {
      setCopy(status, "Your saved API key was rejected by the provider. Check the key or model below.");
      status.classList.add("is-alert");
    } else if (reason === "auth_required") {
      setCopy(
        status,
        scope === "writing"
          ? "Sign in with Google for 3 free AI writing reviews per day, or add your own AI API key below."
          : "Sign in with Google for 20 free AI lookups per day, or add your own AI API key below."
      );
      if (account.configured && account.available) {
        $("#aiDialogAuth").append(button("Continue with Google", async () => {
          await changeAccount(practiceStore.signIn);
          if (practiceStore.account().user) {
            $("#aiDialog").close();
            if (pendingAiRetry) { const fn = pendingAiRetry; pendingAiRetry = null; fn(); }
          }
        }, "primary-button"));
      }
    } else if (reason === "setup_required") {
      setCopy(status, "Google account AI sync will be added later. You can use AI meanings right now by adding your own AI API key below.");
    } else if (saved?.apiKey) {
      const providerName = realFinnishAI.PROVIDERS[saved.provider]?.name || saved.provider;
      bindCopy(status, () => copy("Using your own {provider} API key (saved in this browser).", { provider: providerName }));
    } else {
      setCopy(status, "Signed-in Google users get 20 free new AI lookups per day. Power users can add any AI API key below for unlimited personal use.");
    }

    const providerSelect = $("#aiProvider");
    const keyInput = $("#aiApiKey");
    const modelSelectWrap = $("#aiModelSelectWrap");
    const modelSelect = $("#aiModelSelect");
    const modelWrap = $("#aiModelWrap");
    const modelInput = $("#aiModel");
    const baseWrap = $("#aiBaseUrlWrap");
    const baseInput = $("#aiBaseUrl");
    const removeBtn = $("#aiRemoveKey");
    const feedback = $("#aiKeyFeedback");

    providerSelect.value = provider;
    keyInput.value = saved?.apiKey || "";
    modelInput.value = saved?.model || "";
    baseInput.value = saved?.baseUrl || "";
    removeBtn.hidden = !saved?.apiKey;

    const syncModelInput = () => {
      const isCustomProvider = providerSelect.value === "custom";
      const isCustomModel = isCustomProvider || modelSelect.value === "__custom__";
      modelSelectWrap.hidden = isCustomProvider;
      modelWrap.hidden = !isCustomModel;
      if (!isCustomModel) modelInput.value = modelSelect.value;
    };

    const syncProviderFields = (initial = false) => {
      const meta = realFinnishAI.PROVIDERS[providerSelect.value] || realFinnishAI.PROVIDERS.openrouter;
      keyInput.placeholder = meta.keyPlaceholder;
      modelInput.placeholder = meta.defaultModel;
      baseWrap.hidden = providerSelect.value !== "custom";
      if (providerSelect.value === "custom") baseInput.placeholder = meta.defaultBaseUrl;

      modelSelect.replaceChildren();
      const presets = meta.models || [];
      for (const preset of presets) {
        const opt = element("option", preset.label);
        opt.value = preset.value;
        modelSelect.append(opt);
      }
      if (presets.length) {
        const customOpt = element("option");
        setCopy(customOpt, "Custom model…");
        customOpt.value = "__custom__";
        modelSelect.append(customOpt);
      }

      const currentModel = initial ? (saved?.model || "") : "";
      if (providerSelect.value === "custom") {
        modelInput.value = currentModel;
      } else if (presets.some((preset) => preset.value === currentModel)) {
        modelSelect.value = currentModel;
        modelInput.value = currentModel;
      } else if (currentModel) {
        modelSelect.value = "__custom__";
        modelInput.value = currentModel;
      } else {
        modelSelect.value = "";
        modelInput.value = "";
      }
      syncModelInput();
    };
    providerSelect.onchange = () => syncProviderFields(false);
    modelSelect.onchange = () => {
      if (modelSelect.value === "__custom__") { modelInput.value = ""; modelWrap.hidden = false; modelInput.focus(); }
      else syncModelInput();
    };
    syncProviderFields(true);

    removeBtn.onclick = () => {
      realFinnishAI.clearConfig();
      renderAiDialog();
    };

    $("#aiKeyForm").onsubmit = (event) => {
      event.preventDefault();
      const apiKey = keyInput.value.trim();
      if (!apiKey) return;
      const chosenModel = providerSelect.value === "custom" || modelSelect.value === "__custom__"
        ? modelInput.value.trim()
        : modelSelect.value;
      realFinnishAI.saveConfig({
        provider: providerSelect.value,
        apiKey,
        model: chosenModel,
        baseUrl: baseInput.value.trim()
      });
      setCopy(feedback, "API key saved in this browser.");
      removeBtn.hidden = false;
      if (pendingAiRetry) {
        const fn = pendingAiRetry;
        pendingAiRetry = null;
        $("#aiDialog").close();
        fn();
      }
    };
  }

  function openAiDialog(options = {}) {
    pendingAiRetry = options.retry || null;
    renderAiDialog(options);
    $("#aiDialog").showModal();
  }

  $("#settingsButton").onclick = () => {
    const dataFeedback = $("#settingsDataFeedback");
    if (dataFeedback) {
      dataFeedback.textContent = "";
      dataFeedback.className = "feedback";
    }
    settingsDialog.showModal();
  };
  settingsDialog.addEventListener("click", handleDialogBackdropClick);
  $("#aiDialog").addEventListener("click", handleDialogBackdropClick);
  $("#betaButton").onclick = () => $("#betaDialog").showModal();
  $("#betaDialog").addEventListener("click", handleDialogBackdropClick);
  $("#betaFeedbackLink")?.addEventListener("click", () => {
    window.realFinnishTrack?.("beta_feedback_click", { page_path: location.pathname });
  });
  themeInputs.forEach((input) => {
    input.addEventListener("change", () => adjustSetting("appearance", input.value));
  });
  $("#accountButton").onclick = () => { renderAccount(); $("#accountDialog").showModal(); };
  $("#aiSettingsButton").onclick = () => openAiDialog();
  $("#clearSavedWordsButton").onclick = () => {
    const dataFeedback = $("#settingsDataFeedback");
    const saved = savedEntries();
    if (!saved.length) {
      if (dataFeedback) {
        setCopy(dataFeedback, "No saved words to clear.");
        dataFeedback.className = "feedback";
      }
      return;
    }
    if (!window.confirm(copy("Clear all {count} saved words from your Library? Learned words will be kept.", { count: number(saved.length) }))) return;
    practiceStore.removeMany(saved.map(([key]) => key));
    if (getActiveScreenName() === "library" && !libraryPractice && !activeWritingReviewId) renderLibrary($("#librarySearch")?.value);
    if (dataFeedback) {
      setCopy(dataFeedback, "Cleared {count} saved words.", { count: number(saved.length) });
      dataFeedback.className = "feedback is-correct";
    }
  };
  $("#resetAppButton").onclick = () => {
    if (!window.confirm(copy("Reset RealFinnish to default? This clears your saved and learned words, personal texts, practice history, API key, and resets theme and language to defaults."))) return;
    practiceStore.resetAll();
    realFinnishAI.clearConfig();
    try { localStorage.removeItem("realfinnish.language"); } catch {}
    setLanguage("en");
    state.words = [];
    state.activeCategory = null;
    state.allWords = [];
    libraryView = "saved";
    libraryPractice = null;
    activeWritingReviewId = null;
    closeReading();
    closeDrill();
    window.realFinnishYkiWriting?.cleanup?.();
    realFinnishNavigation.clearSnapshots();
    applyTheme();
    renderToday();
    renderBestScore();
    // Let go('/') close #settingsDialog via syncDialogs([]) while applying=true
    // so dialog.close listener does not fire a competing history.back().
    realFinnishNavigation.go("/", { replace: true });
  };

  async function indexVocabulary() {
    const batches = await Promise.allSettled(fallbackCategories.filter((category) => category.enabled).map(loadCategoryWords));
    for (const batch of batches) {
      if (batch.status !== "fulfilled") continue;
      for (const word of batch.value) {
        const terms = [word.puhekieli, word.kirjakieli].filter(Boolean).flatMap((value) => value.split(/\s*\/\s*/));
        terms.forEach((term) => {
          if (!vocabulary.has(wordKey(term)) && word.english) {
            const entry = { lemma: word.kirjakieli, meaning: word.english };
            if (word.definitions?.my) entry.my = word.definitions.my;
            if (word.example) entry.example = word.example;
            vocabulary.set(wordKey(term), entry);
          }
        });
      }
    }
    if (getActiveScreenName() === "library" && !libraryPractice && !activeWritingReviewId && !library.querySelector("form")) {
      renderLibrary($("#librarySearch")?.value);
    }
  }

  localizeMarkup(document.querySelector(".app-shell"));
  document.addEventListener("invalid", (event) => {
    const field = event.target;
    if (!field.closest("#readScreen, #speakScreen, #libraryScreen")) return;
    field.setCustomValidity("");
    if (field.validity.valueMissing) field.setCustomValidity(copy("Please fill out this field."));
    if (field.validity.rangeOverflow || field.validity.rangeUnderflow) {
      field.setCustomValidity(copy("Enter a number from {min} to {max}.", { min: number(field.min), max: number(field.max) }));
    }
  }, true);
  document.addEventListener("input", (event) => event.target.setCustomValidity?.(""));
  darkDevice.addEventListener("change", applyTheme);
  applyTheme();
  renderToday();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pauseReadingForBackground();
    else resumeReadingFromBackground();
  });
  window.addEventListener("pagehide", pauseReadingForBackground);
  window.addEventListener("pageshow", () => {
    if (!document.hidden) resumeReadingFromBackground();
  });
  window.addEventListener("blur", pauseReadingForBackground);
  window.addEventListener("focus", () => {
    if (getActiveScreenName() === "main") renderToday();
    if (!document.hidden) resumeReadingFromBackground();
  });
  practiceTime.start({
    dayOf: localDay,
    getActivity() {
      const mode = getActiveScreenName();
      if ((mode === "read" || mode === "yki") && reading?.mode === mode && $("#reader")) {
        return mode === "yki" ? "yki" : "reading";
      }
      if (mode === "yki" && $("#ykiWritingExam")) return "yki";
      if (mode === "read" && $("#comprehension .answer-options button:not(:disabled)")) return "reading";
      if (mode === "speak" && drill && drill.index < drill.cards.length) return "speaking";
      if (mode === "study" || mode === "practice" || (mode === "library" && $("#libraryPracticeForm"))) {
        return "vocabulary";
      }
      return null;
    }
  });
  practiceStore.connect();
  indexVocabulary();
  function isExternalWordSaved(rawTerm, sentence = "") {
    const term = String(rawTerm || "").replace(/\s+/g, " ").trim();
    if (!term) return false;
    return Boolean(practiceStore.get(itemKey(term, String(sentence || "").trim())));
  }
  function saveExternalWord(rawTerm, sentence = "", { passageId = "", title = "", source = "YKI Writing", level = "" } = {}) {
    const term = String(rawTerm || "").replace(/\s+/g, " ").trim();
    if (!term) return { saved: false, already: false };
    const ctx = String(sentence || "").trim();
    const key = itemKey(term, ctx);
    const existing = practiceStore.get(key);
    if (!existing) {
      practiceStore.save(key, { term, sentence: ctx, passageId, title, source, savedAt: Date.now(), ...(level ? { level } : {}) });
      window.realFinnishTrack?.("word_saved", { source_mode: "yki_writing", level: level || "" });
    }
    return { saved: true, already: Boolean(existing) };
  }
  // YKI uses the same reader and localization bindings as Learning.
  function readerRoute() {
    if (!reading) return null;
    return reading.mode === 'yki' ? realFinnishNavigation.ykiPath(reading.passage) : realFinnishNavigation.readPath(reading.passage);
  }
  function restoreReader(saved) {
    if (!reading || saved?.reading?.passageId !== reading.passage.id) return;
    reading.elapsed = saved.reading.elapsed;
    reading.saved = new Set(saved.reading.saved);
    if (saved.reading.settingsOpen) { $('#readerSettings').hidden = false; $('#readerType').setAttribute('aria-expanded','true'); }
    if (reading.limitMs > 0) {
      if (saved.reading.wasRunning || saved.reading.wasPausedForLibrary) {
        startReadingTimer();
      } else {
        stopReadingTimer();
        const toggleBtn = $("#toggleClock");
        if (toggleBtn) setCopy(toggleBtn, "Resume");
      }
    } else {
      startReadingTimer();
    }
    updateClock(); updateSavedWords();
  }
  Object.assign(window.realFinnishPractice, {
    openReader: openPassage, html, bindCopy, copy, number, record, openAiDialog, saveExternalWord, isExternalWordSaved, readerRoute, restoreReader, registerPassageGlossary,
    openWritingReviews() {
      libraryView = "writing";
      libraryPractice = null;
      activeWritingReviewId = null;
      return realFinnishNavigation.go("/library");
    },
    stopReaderTimer: () => (reading ? { elapsedMs: stopReadingTimer(), limitMs: reading.limitMs || 0 } : null),
    closeReader() { const host = read; closeReading(); host.replaceChildren(); },
    captureRoute: () => ({
      readLevel,speakLevel,previewSeconds,libraryView,
      librarySearch:$('#librarySearch')?.value || '',
      returnPath:readerRoute() || libraryReturnPath,
      reading:reading ? {passageId:reading.passage.id,elapsed:elapsedReading(),wasRunning:reading.started !== null || Boolean(reading.autoPaused),wasPausedForLibrary:Boolean(reading.wasPausedForLibrary),saved:[...reading.saved],settingsOpen:!$('#readerSettings')?.hidden} : null,
      drill:drill ? structuredClone(drill) : null
    }),
    async restoreRoute(route, saved, isCurrent = () => true) {
      readLevel = levels.includes(route.level) ? route.level : (route.mode === 'read' ? null : saved?.readLevel || readLevel);
      speakLevel = saved?.speakLevel || speakLevel;
      previewSeconds = saved?.previewSeconds || previewSeconds;
      if (route.mode === 'read') {
        if (route.passageId) {
          let passage = practiceStore.get('passage:' + route.passageId);
          if (!passage) {
            let index;
            try {
              index = await loadReadingIndex();
            } catch {
              if (!isCurrent()) return;
              closeReading();
              read.replaceChildren();
              html(read, `<div class="practice-heading"><h1>Reading</h1><p>Couldn’t load passages right now. Check your connection and try again.</p><button class="primary-button" type="button" id="readRetryLoad">Try again</button></div>`);
              $("#readRetryLoad").onclick = () => realFinnishNavigation.go(route.path, { replace: true });
              return;
            }
            if (!isCurrent()) return;
            const summary = Object.values(index.levels || {}).flat().find((p) => p.id === route.passageId);
            if (!summary) {
              closeReading();
              read.replaceChildren();
              showScreen('notFound');
              return;
            }
            try {
              passage = await loadReadingPassage(summary.id, state.language);
            } catch {
              if (!isCurrent()) return;
              closeReading();
              read.replaceChildren();
              html(read, `<div class="practice-heading"><h1>Reading</h1><p>Couldn’t load passages right now. Check your connection and try again.</p><button class="primary-button" type="button" id="readRetryLoad">Try again</button></div>`);
              $("#readRetryLoad").onclick = () => realFinnishNavigation.go(route.path, { replace: true });
              return;
            }
            if (!isCurrent()) return;
          }
          readLevel = passage?.level || null;
          if (reading?.passage.id !== passage.id || !$('#reader')) openPassage(passage);
          restoreReader(saved);
        } else {
          const host = read;
          closeReading();
          host.replaceChildren();
          await renderReadList(readLevel, isCurrent);
        }
      }
      if (route.mode === 'library') {
        libraryReturnPath = saved?.returnPath || readerRoute();
        if (route.writingReviewId) {
          renderLibraryWritingReview(route.writingReviewId);
        } else {
          activeWritingReviewId = null;
          libraryView = saved?.libraryView || libraryView;
          renderLibrary(saved?.librarySearch || '');
        }
      }
      if (route.mode === 'speak') {
        if (route.drill) {
          drill = saved?.drill || drill || {cards:speakingCards.filter(c=>c.level===speakLevel).slice(0,5),index:0,attempts:[],preview:Number(previewSeconds)};
          renderDrill();
        } else { closeDrill(); renderSpeak(); }
      }
    }
  });
})();
