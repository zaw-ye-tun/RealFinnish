(() => {
  const screen = document.querySelector("#ykiScreen");
  const {
    html,
    bindCopy,
    copy,
    number,
    record,
    openAiDialog,
    saveExternalWord,
    isExternalWordSaved
  } = window.realFinnishPractice;

  const levelInfo = [
    {
      name: "Perustaso",
      slug: "perustaso",
      tag: "YKI 1–2 · CEFR A1–A2",
      durationMinutes: 15,
      minWords: 30,
      maxWords: 60,
      summary: "Short everyday messages, notes, invitations, and simple requests.",
      guideTitle: "Perustaso · YKI 1–2 · CEFR A1–A2",
      guideBody: "Basic level for everyday writing: short messages, invitations, appointment requests, and simple complaints (15 min, about 30–60 words). Roughly comparable to IELTS 2.5–3.5."
    },
    {
      name: "Keskitaso",
      slug: "keskitaso",
      tag: "YKI 3–4 · CEFR B1–B2",
      durationMinutes: 18,
      minWords: 80,
      maxWords: 150,
      summary: "Emails, complaints, workplace proposals, and opinion pieces (YKI 3 citizenship level).",
      guideTitle: "Keskitaso · YKI 3–4 · CEFR B1–B2",
      guideBody: "Intermediate level for work, study, and Finnish citizenship (YKI 3): structured emails, polite requests, and reasoned opinions (18 min, about 80–150 words). Roughly comparable to IELTS 4.0–6.5."
    },
    {
      name: "Ylin taso",
      slug: "ylin-taso",
      tag: "YKI 5–6 · CEFR C1–C2",
      durationMinutes: 20,
      minWords: 160,
      maxWords: 250,
      summary: "Formal proposals, critical commentaries, and nuanced argumentative essays.",
      guideTitle: "Ylin taso · YKI 5–6 · CEFR C1–C2",
      guideBody: "Advanced level for nuanced formal writing: policy proposals, counterarguments, and cohesive academic or workplace memos (20 min, about 160–250 words). Roughly comparable to IELTS 7.0–9.0."
    }
  ];
  const levelByName = Object.fromEntries(levelInfo.map((info) => [info.name, info]));
  const levelSlug = (name) => levelByName[name]?.slug || "perustaso";
  const maxCharsByLevel = { Perustaso: 1200, Keskitaso: 2200, "Ylin taso": 3600 };
  const wordSegmenter = typeof Intl !== "undefined" && Intl.Segmenter
    ? new Intl.Segmenter("fi", { granularity: "word" })
    : null;

  let indexPromise = null;
  const taskCache = new Map();
  let timerId = null;

  // Live writing session state
  let currentLevel = null;
  let activeTask = null;
  let stage = null; // "briefing" | "exam" | "submitting" | "review" | "timeout"
  let draftText = "";
  let deadlineMs = 0;
  let pausedRemainingMs = 0;
  let elapsedMs = 0;
  let reviewedAt = 0;
  let savedReviewId = null;
  let currentReview = null;
  let submitError = null;

  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));

  const langCode = () => (String(state.language || "en").toLowerCase() === "my" ? "my" : "en");
  const pickLoc = (obj, fallback = "") => {
    if (!obj || typeof obj !== "object") return obj || fallback;
    const code = langCode();
    return obj[code] || obj.en || obj.fi || fallback;
  };
  const attemptKey = (id) => `yki-writing-attempt:${id}`;
  const getSavedAttempt = (id) => practiceStore.get(attemptKey(id)) || null;

  function countWords(text) {
    const clean = String(text || "").trim();
    if (!clean) return 0;
    if (wordSegmenter) {
      let count = 0;
      for (const seg of wordSegmenter.segment(clean)) {
        if (seg.isWordLike) count++;
      }
      return count;
    }
    return clean.split(/\s+/).filter(Boolean).length;
  }

  function formatCountdown(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function formatDurationClock(ms) {
    const totalSec = Math.max(0, Math.round(Number(ms || 0) / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function stopTimer() {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  function cleanup() {
    stopTimer();
    activeTask = null;
    currentLevel = null;
    stage = null;
    draftText = "";
    deadlineMs = 0;
    pausedRemainingMs = 0;
    elapsedMs = 0;
    reviewedAt = 0;
    savedReviewId = null;
    currentReview = null;
    submitError = null;
  }

  function loadIndex() {
    if (!indexPromise) {
      indexPromise = fetch("./data/yki-writing/index.json")
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .catch((err) => {
          indexPromise = null;
          throw err;
        });
    }
    return indexPromise;
  }

  function loadTask(id) {
    if (!taskCache.has(id)) {
      const req = fetch(`./data/yki-writing/tasks/${encodeURIComponent(id)}.json`)
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .catch((err) => {
          taskCache.delete(id);
          throw err;
        });
      taskCache.set(id, req);
    }
    return taskCache.get(id);
  }

  function renderClockVisual(remainingMs, totalMs) {
    const clockWrap = screen.querySelector("#ykiClockWrap");
    if (!clockWrap) return;
    const clampedMs = Math.max(0, remainingMs);
    const secsFloat = clampedMs / 1000;
    // Second hand sweeps clockwise every 60 seconds; radial progress tracks overall test remaining.
    const secondsIntoMinute = secsFloat % 60;
    const handAngle = ((60 - secondsIntoMinute) / 60) * 360;
    const progress = totalMs > 0 ? Math.max(0, Math.min(1, clampedMs / totalMs)) : 0;
    const circumference = 2 * Math.PI * 16;
    const dashOffset = circumference * (1 - progress);

    const timeNode = clockWrap.querySelector("#ykiClockTime");
    const handNode = clockWrap.querySelector("#ykiClockHand");
    const ringNode = clockWrap.querySelector("#ykiClockProgress");

    if (timeNode) timeNode.textContent = formatCountdown(clampedMs);
    if (handNode) handNode.setAttribute("transform", `rotate(${handAngle.toFixed(1)} 20 20)`);
    if (ringNode) ringNode.setAttribute("stroke-dashoffset", dashOffset.toFixed(2));

    const urgent = clampedMs > 0 && clampedMs <= 10_000;
    clockWrap.classList.toggle("is-urgent", urgent);
    clockWrap.classList.toggle("is-ended", clampedMs <= 0);
  }

  function startExamTicker() {
    stopTimer();
    if (!activeTask || stage !== "exam") return;
    const totalMs = activeTask.durationMinutes * 60_000;
    const tick = () => {
      if (!activeTask || stage !== "exam" || !screen.querySelector("#ykiWritingExam")) {
        stopTimer();
        return;
      }
      const rem = deadlineMs - Date.now();
      if (rem <= 0) {
        renderClockVisual(0, totalMs);
        handleTimeout();
        return;
      }
      renderClockVisual(rem, totalMs);
    };
    tick();
    timerId = setInterval(tick, 200);
  }

  function handleTimeout() {
    stopTimer();
    stage = "timeout";
    const textarea = screen.querySelector("#ykiWriteTextarea");
    if (textarea) draftText = textarea.value;
    if (activeTask) {
      const prev = getSavedAttempt(activeTask.id);
      if (!prev?.review) {
        practiceStore.save(attemptKey(activeTask.id), {
          text: draftText,
          wordCount: countWords(draftText),
          status: "timeout",
          updatedAt: Date.now()
        });
      }
    }
    renderTaskView();
  }

  function levelPicker(index) {
    cleanup();
    const levelCounts = index?.levels || {};
    html(screen, `<div class="yki-level-bar"><button class="quiet-button" type="button" id="ykiWriteBackSkills">YKI Training</button></div>
      <div class="practice-heading"><h1>YKI Writing</h1><p>Choose a level for real-exam timed writing practice with instant AI Tutor feedback.</p></div>
      <div class="mode-grid yki-level-grid" id="ykiWriteLevels"></div>
      <div class="reading-level-panel yki-level-panel">
        <details class="reading-level-guide"><summary>What do these levels mean?</summary>
          <p class="yki-guide-intro">YKI (Yleiset kielitutkinnot) is Finland’s official language proficiency exam. Its 6-point scale (levels 1–6) maps directly to the European CEFR scale (A1–C2). Because IELTS measures English rather than Finnish, the IELTS band equivalents below are approximate comparisons based on official CEFR alignment.</p>
          <dl id="ykiWriteLevelGuide"></dl>
        </details>
      </div>`);
    screen.querySelector("#ykiWriteBackSkills").onclick = () => realFinnishNavigation.go("/yki");
    const grid = screen.querySelector("#ykiWriteLevels");
    const guide = screen.querySelector("#ykiWriteLevelGuide");
    for (const info of levelInfo) {
      const count = levelCounts[info.name]?.count ?? 32;
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "mode-tile yki-level-tile";
      tile.dataset.ykiLevel = info.slug;
      tile.innerHTML = `<span class="tile-tag"></span><strong></strong><span class="yki-level-summary"></span><span class="yki-level-count"></span>`;
      bindCopy(tile.querySelector(".tile-tag"), () => copy(info.tag));
      bindCopy(tile.querySelector("strong"), () => copy(info.name));
      bindCopy(tile.querySelector(".yki-level-summary"), () => copy(info.summary));
      bindCopy(tile.querySelector(".yki-level-count"), () => copy("{count} tasks · {minutes} min", {
        count: number(count),
        minutes: number(info.durationMinutes)
      }));
      tile.onclick = () => realFinnishNavigation.go(`/yki/writing/${info.slug}`);
      grid.append(tile);

      const dt = document.createElement("dt");
      const dd = document.createElement("dd");
      bindCopy(dt, () => copy(info.guideTitle));
      bindCopy(dd, () => copy(info.guideBody));
      guide.append(dt, dd);
    }
  }

  function catalog(tasks = []) {
    stopTimer();
    activeTask = null;
    stage = null;
    const info = levelByName[currentLevel] || levelInfo[0];
    html(screen, `<div class="yki-level-bar"><button class="quiet-button" type="button" id="ykiWriteBackLevels">YKI Writing levels</button></div>
      <div class="practice-heading"><p class="eyebrow" id="ykiWriteLevelTag"></p><h1 id="ykiWriteLevelTitle"></h1></div>
      <div class="section-bar"><h2>Writing tasks</h2><span class="muted" id="ykiWriteTaskCount" role="status"></span></div>
      <div class="passage-grid content-list" id="ykiWriteTasks"></div>`);
    bindCopy(screen.querySelector("#ykiWriteLevelTag"), () => copy(info.tag));
    bindCopy(screen.querySelector("#ykiWriteLevelTitle"), () => copy(info.name));
    bindCopy(screen.querySelector("#ykiWriteTaskCount"), () => copy("{count} tasks", { count: number(tasks.length) }));
    screen.querySelector("#ykiWriteBackLevels").onclick = () => realFinnishNavigation.go("/yki/writing");

    const listHost = screen.querySelector("#ykiWriteTasks");
    for (const task of tasks) {
      const saved = getSavedAttempt(task.id);
      const row = document.createElement("div");
      row.className = "passage-row";
      const launch = document.createElement("button");
      launch.type = "button";
      launch.className = "passage-button";
      launch.dataset.taskId = task.id;
      const fiTitle = task.title?.fi || "";
      launch.innerHTML = `<span class="passage-details">
        <strong class="yki-task-loc-title"></strong>
        <span class="yki-task-fi-sub" lang="fi">${esc(fiTitle)}</span>
        <span class="yki-task-meta"><span class="yki-task-meta-kind"></span> · <span class="yki-task-dur"></span></span>
        <span class="yki-task-status"></span>
      </span>`;
      bindCopy(launch.querySelector(".yki-task-loc-title"), () => pickLoc(task.title, fiTitle));
      bindCopy(launch.querySelector(".yki-task-meta-kind"), () => `${pickLoc(task.topic, "")} · ${pickLoc(task.taskType, "")}`);
      bindCopy(launch.querySelector(".yki-task-dur"), () => copy("{minutes} min · {min}–{max} words", {
        minutes: number(task.durationMinutes),
        min: number(task.minWords),
        max: number(task.maxWords)
      }));
      bindCopy(launch.querySelector(".yki-task-status"), () => {
        if (saved?.review) return copy(saved.passedLevel ? "Passed level · View review" : "Reviewed · Practise again");
        if (saved?.status === "timeout") return copy("Timed out · Try again");
        return copy("Start test");
      });
      launch.onclick = () => realFinnishNavigation.go(realFinnishNavigation.ykiWritingPath(task));
      row.append(launch);
      listHost.append(row);
    }
  }

  function renderBriefing() {
    const task = activeTask;
    const saved = getSavedAttempt(task.id);
    const localizedTitle = pickLoc(task.title, task.title?.fi || "");
    const topicText = pickLoc(task.topic, "");
    const typeText = pickLoc(task.taskType, "");
    const backPath = `/yki/writing/${levelSlug(task.level)}`;

    html(screen, `<div class="yki-level-bar"><button class="quiet-button" type="button" id="ykiWriteBackTasks">Writing tasks</button></div>
      <div class="yki-briefing-card">
        <div class="practice-heading">
          <p class="eyebrow">${esc(copy(task.level))} · ${esc(topicText)} · ${esc(typeText)}</p>
          <h1>Ready to start?</h1>
          <p class="yki-briefing-task-name"><strong>${esc(localizedTitle)}</strong> <span class="muted" lang="fi">(${esc(task.title?.fi || "")})</span></p>
        </div>
        <div class="yki-exam-specs">
          <div class="yki-spec-box">
            <span class="yki-spec-label" data-copy-key="Time limit"></span>
            <strong id="ykiBriefingDuration"></strong>
          </div>
          <div class="yki-spec-box">
            <span class="yki-spec-label" data-copy-key="Target length"></span>
            <strong id="ykiBriefingWords"></strong>
          </div>
          <div class="yki-spec-box">
            <span class="yki-spec-label" data-copy-key="Exam style"></span>
            <strong data-copy-key="Real YKI simulation"></strong>
          </div>
        </div>
        <div class="yki-instructions-box">
          <h2 data-copy-key="Test instructions"></h2>
          <ul>
            <li data-copy-key="When you press Start test, the Finnish task appears immediately without hints and the countdown clock starts."></li>
            <li data-copy-key="The clock turns red and shakes during the final 10 seconds."></li>
            <li data-copy-key="Submit before 00:00 — even if your text is incomplete — to receive AI Tutor feedback and suggestions."></li>
            <li data-copy-key="If the timer runs out before you submit, the attempt fails without AI review."></li>
          </ul>
        </div>
        <div class="yki-briefing-actions">
          <button class="primary-button" type="button" id="ykiWriteStart"></button>
          ${saved?.review ? '<button class="quiet-button" type="button" id="ykiViewLastReview"></button>' : ""}
        </div>
      </div>`);

    bindCopy(screen.querySelector("#ykiWriteBackTasks"), () => copy("Writing tasks"));
    screen.querySelector("#ykiWriteBackTasks").onclick = () => realFinnishNavigation.go(backPath);
    screen.querySelectorAll("[data-copy-key]").forEach((el) => {
      bindCopy(el, () => copy(el.dataset.copyKey));
    });
    bindCopy(screen.querySelector("#ykiBriefingDuration"), () => copy("This task will take {minutes} min", {
      minutes: number(task.durationMinutes)
    }));
    bindCopy(screen.querySelector("#ykiBriefingWords"), () => copy("{min}–{max} words", {
      min: number(task.minWords),
      max: number(task.maxWords)
    }));
    bindCopy(screen.querySelector("#ykiWriteStart"), () => copy("Start test"));
    screen.querySelector("#ykiWriteStart").onclick = () => {
      draftText = "";
      currentReview = null;
      submitError = null;
      pausedRemainingMs = 0;
      elapsedMs = 0;
      reviewedAt = 0;
      savedReviewId = null;
      deadlineMs = Date.now() + task.durationMinutes * 60_000;
      stage = "exam";
      renderTaskView();
    };
    const lastBtn = screen.querySelector("#ykiViewLastReview");
    if (lastBtn && saved?.review) {
      bindCopy(lastBtn, () => copy("View last AI review"));
      lastBtn.onclick = () => {
        draftText = saved.text || "";
        currentReview = saved.review;
        elapsedMs = Number(saved.elapsedMs) || 0;
        reviewedAt = Number(saved.reviewedAt) || 0;
        savedReviewId = saved.savedReviewId && practiceStore.get(`writing-review:${saved.savedReviewId}`) ? saved.savedReviewId : null;
        submitError = null;
        stage = "review";
        renderTaskView();
      };
    }
  }

  function updateEditorCounters() {
    const textarea = screen.querySelector("#ykiWriteTextarea");
    const wordEl = screen.querySelector("#ykiWordCounter");
    const charEl = screen.querySelector("#ykiCharCounter");
    const submitBtn = screen.querySelector("#ykiSubmitWriting");
    if (!textarea || !activeTask) return;
    draftText = textarea.value;
    const wc = countWords(draftText);
    const maxChars = maxCharsByLevel[activeTask.level] || 2200;
    if (wordEl) {
      wordEl.textContent = copy("{count} words · target {min}–{max}", {
        count: number(wc),
        min: number(activeTask.minWords),
        max: number(activeTask.maxWords)
      });
      wordEl.classList.toggle("is-in-range", wc >= activeTask.minWords && wc <= activeTask.maxWords);
    }
    if (charEl) {
      charEl.textContent = `${number(draftText.length)} / ${number(maxChars)}`;
    }
    if (submitBtn && stage === "exam") {
      submitBtn.disabled = draftText.trim().length < 10;
    }
  }

  function insertFinnishChar(ch) {
    const textarea = screen.querySelector("#ykiWriteTextarea");
    if (!textarea || textarea.disabled) return;
    const start = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? textarea.value.length;
    const next = textarea.value.slice(0, start) + ch + textarea.value.slice(end);
    const maxChars = maxCharsByLevel[activeTask?.level] || 2200;
    if (next.length > maxChars) return;
    textarea.value = next;
    const pos = start + ch.length;
    textarea.setSelectionRange(pos, pos);
    textarea.focus();
    updateEditorCounters();
  }

  async function submitAttemptToAi() {
    if (!activeTask) return;
    const textarea = screen.querySelector("#ykiWriteTextarea");
    if (textarea) draftText = textarea.value;
    const cleanText = draftText.trim();
    if (cleanText.length < 10) return;

    if (stage === "exam") {
      const totalMs = activeTask.durationMinutes * 60_000;
      pausedRemainingMs = Math.max(0, deadlineMs - Date.now());
      elapsedMs = Math.max(0, Math.min(totalMs, totalMs - pausedRemainingMs));
    }
    stopTimer();
    stage = "submitting";
    submitError = null;
    renderTaskView();

    const wc = countWords(cleanText);
    try {
      const review = await realFinnishAI.checkWriting({
        taskId: activeTask.id,
        level: activeTask.level,
        titleFi: activeTask.title?.fi || "",
        promptFi: activeTask.promptFi || "",
        bulletsFi: activeTask.bulletsFi || [],
        rubricFocus: activeTask.rubricFocus || [],
        minWords: activeTask.minWords,
        maxWords: activeTask.maxWords,
        wordCount: wc,
        responseLanguage: langCode(),
        text: cleanText
      });
      if (!activeTask || stage !== "submitting") return;
      currentReview = review;
      reviewedAt = Date.now();
      savedReviewId = null;
      stage = "review";
      practiceStore.save(attemptKey(activeTask.id), {
        text: cleanText,
        wordCount: wc,
        passedLevel: Boolean(review.passedLevel),
        status: "reviewed",
        review,
        elapsedMs,
        durationMinutes: activeTask.durationMinutes,
        reviewedAt
      });
      record("yki", 1, {
        skill: "writing",
        level: activeTask.level,
        taskId: activeTask.id,
        wordCount: wc
      });
      window.realFinnishTrack?.("writing_completed", { source_mode: "yki_writing", level: activeTask.level || "" });
      renderTaskView();
    } catch (error) {
      if (!activeTask || stage !== "submitting") return;
      if (["auth_required", "quota_exceeded", "invalid_key", "setup_required"].includes(error?.code)) {
        submitError = { code: error.code, message: error.message || copy("Couldn’t get AI Tutor feedback right now.") };
        renderTaskView();
        openAiDialog({
          reason: error.code,
          limit: error.limit || 3,
          scope: "writing",
          retry: submitAttemptToAi
        });
        return;
      }
      submitError = {
        code: error?.code || "provider_error",
        message: error?.code === "offline"
          ? copy("Connect to the internet to receive AI Tutor feedback.")
          : copy("Couldn’t get AI Tutor feedback right now. Your test was submitted in time — try again.")
      };
      renderTaskView();
    }
  }

  function renderExam() {
    const task = activeTask;
    const isSubmitting = stage === "submitting";
    const isTimeout = stage === "timeout";
    const locked = isSubmitting || isTimeout;
    const maxChars = maxCharsByLevel[task.level] || 2200;
    const totalMs = task.durationMinutes * 60_000;
    const remaining = isTimeout ? 0 : isSubmitting ? pausedRemainingMs : Math.max(0, deadlineMs - Date.now());
    const radius = 16;
    const circumference = (2 * Math.PI * radius).toFixed(2);
    const backPath = `/yki/writing/${levelSlug(task.level)}`;

    html(screen, `<div class="yki-exam-shell" id="ykiWritingExam">
      <div class="yki-exam-topbar">
        <button class="quiet-button" type="button" id="ykiExamExit"></button>
        <div class="yki-clock-wrap" id="ykiClockWrap" aria-live="off">
          <svg class="yki-clock-svg" viewBox="0 0 40 40" aria-hidden="true">
            <circle class="yki-clock-track" cx="20" cy="20" r="${radius}"></circle>
            <circle class="yki-clock-progress" id="ykiClockProgress" cx="20" cy="20" r="${radius}" stroke-dasharray="${circumference}" stroke-dashoffset="0"></circle>
            <line class="yki-clock-hand" id="ykiClockHand" x1="20" y1="20" x2="20" y2="7"></line>
            <circle class="yki-clock-pivot" cx="20" cy="20" r="2.1"></circle>
          </svg>
          <span class="yki-clock-time" id="ykiClockTime">${formatCountdown(remaining)}</span>
        </div>
      </div>

      ${isTimeout ? `<div class="yki-timeout-banner" role="alert">
        <h2 data-copy-key="Time’s up — Test failed (Not submitted)"></h2>
        <p data-copy-key="You didn’t submit before 00:00, so AI Tutor feedback is unavailable for this attempt. Next time, submit wherever you are before time runs out to see AI Tutor suggestions!"></p>
        <div class="yki-timeout-actions">
          <button class="primary-button" type="button" id="ykiTimeoutRetry"></button>
          <button class="quiet-button" type="button" id="ykiTimeoutBack"></button>
        </div>
      </div>` : ""}

      ${submitError ? `<div class="yki-submit-error" role="alert">
        <p>${esc(submitError.message)}</p>
        <div class="yki-timeout-actions">
          <button class="primary-button" type="button" id="ykiRetryAiSubmit"></button>
          <button class="quiet-button" type="button" id="ykiErrorRestart"></button>
        </div>
      </div>` : ""}

      <div class="yki-writing-layout">
        <article class="yki-prompt-card" lang="fi">
          <p class="eyebrow">${esc(task.level)} · ${esc(task.durationMinutes)} min · ${esc(task.minWords)}–${esc(task.maxWords)} sanaa</p>
          <h1>${esc(task.title?.fi || "")}</h1>
          <p class="yki-prompt-text">${esc(task.promptFi || "")}</p>
          <h2 class="yki-bullets-title">Sisällytä vastaukseesi:</h2>
          <ul class="yki-prompt-bullets">
            ${(task.bulletsFi || []).map((b) => `<li>${esc(b)}</li>`).join("")}
          </ul>
        </article>

        <section class="yki-editor-card">
          <div class="yki-char-bar" aria-label="Finnish special characters">
            ${["ä", "ö", "å", "Ä", "Ö", "Å"].map((ch) => `<button type="button" class="yki-char-key" data-char="${ch}" ${locked ? "disabled" : ""}>${ch}</button>`).join("")}
          </div>
          <label class="visually-hidden" for="ykiWriteTextarea">Finnish writing response</label>
          <textarea
            id="ykiWriteTextarea"
            class="yki-write-textarea"
            lang="fi"
            spellcheck="false"
            autocomplete="off"
            autocorrect="off"
            autocapitalize="off"
            maxlength="${maxChars}"
            placeholder="Kirjoita vastauksesi suomeksi tähän..."
            ${locked ? "disabled" : ""}
          ></textarea>
          <div class="yki-editor-footer">
            <div class="yki-counters">
              <span class="yki-word-counter" id="ykiWordCounter"></span>
              <span class="yki-char-counter muted" id="ykiCharCounter"></span>
            </div>
            ${!isTimeout ? `<button class="primary-button" type="button" id="ykiSubmitWriting" ${locked ? "disabled" : ""}></button>` : ""}
          </div>
        </section>
      </div>
    </div>`);

    screen.querySelectorAll("[data-copy-key]").forEach((el) => {
      bindCopy(el, () => copy(el.dataset.copyKey));
    });

    const exitBtn = screen.querySelector("#ykiExamExit");
    bindCopy(exitBtn, () => copy("Exit test"));
    exitBtn.onclick = () => {
      stopTimer();
      stage = "briefing";
      renderTaskView();
    };

    const textarea = screen.querySelector("#ykiWriteTextarea");
    textarea.value = draftText;
    textarea.addEventListener("input", updateEditorCounters);

    screen.querySelectorAll(".yki-char-key").forEach((btn) => {
      btn.addEventListener("mousedown", (e) => e.preventDefault());
      btn.addEventListener("click", () => insertFinnishChar(btn.dataset.char));
    });

    const submitBtn = screen.querySelector("#ykiSubmitWriting");
    if (submitBtn) {
      bindCopy(submitBtn, () => copy(isSubmitting ? "Checking your writing…" : "Submit for AI Tutor review"));
      submitBtn.onclick = () => { void submitAttemptToAi(); };
    }

    const retryBtn = screen.querySelector("#ykiRetryAiSubmit");
    if (retryBtn) {
      bindCopy(retryBtn, () => copy("Try again"));
      retryBtn.onclick = () => { void submitAttemptToAi(); };
    }
    const errRestart = screen.querySelector("#ykiErrorRestart");
    if (errRestart) {
      bindCopy(errRestart, () => copy("Back to briefing"));
      errRestart.onclick = () => {
        stage = "briefing";
        submitError = null;
        renderTaskView();
      };
    }

    const timeoutRetry = screen.querySelector("#ykiTimeoutRetry");
    if (timeoutRetry) {
      bindCopy(timeoutRetry, () => copy("Try again"));
      timeoutRetry.onclick = () => {
        draftText = "";
        stage = "briefing";
        renderTaskView();
      };
    }
    const timeoutBack = screen.querySelector("#ykiTimeoutBack");
    if (timeoutBack) {
      bindCopy(timeoutBack, () => copy("Back to writing tasks"));
      timeoutBack.onclick = () => realFinnishNavigation.go(backPath);
    }

    updateEditorCounters();
    renderClockVisual(remaining, totalMs);
    if (stage === "exam") {
      startExamTicker();
      setTimeout(() => textarea?.focus(), 0);
    }
  }

  function renderInteractiveFinnishText(container, text, task, noticeHost = screen) {
    container.replaceChildren();
    const clean = String(text || "").trim();
    if (!clean) return;
    const paragraphs = clean.split(/\n+/);
    const titleFi = task.title?.fi || "";

    for (const para of paragraphs) {
      const p = document.createElement("p");
      p.setAttribute("lang", "fi");
      p.dataset.context = para.trim();
      if (wordSegmenter) {
        for (const seg of wordSegmenter.segment(para)) {
          if (seg.isWordLike) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "reader-word";
            btn.textContent = seg.segment;
            btn.dataset.term = seg.segment;
            if (isExternalWordSaved?.(seg.segment, para.trim())) btn.classList.add("is-saved");
            btn.onclick = () => {
              const res = saveExternalWord?.(seg.segment, para.trim(), {
                passageId: task.id || task.taskId || "",
                title: titleFi,
                source: "YKI Writing",
                level: task.level || ""
              });
              if (res?.saved) {
                btn.classList.add("is-saved");
                const fb = noticeHost.querySelector("#ykiReviewSavedNotice");
                if (fb) {
                  fb.hidden = false;
                  fb.textContent = copy(res.already ? "Already saved · {word}" : "Saved · {word}", { word: seg.segment });
                }
              }
            };
            p.append(btn);
          } else {
            p.append(document.createTextNode(seg.segment));
          }
        }
      } else {
        p.textContent = para;
      }
      container.append(p);
    }
  }

  function renderReviewView(host, data, options = {}) {
    const savedMode = Boolean(options.savedMode);
    const rev = data.review || {};
    const scores = rev.scores || {};
    const corrections = Array.isArray(rev.corrections) ? rev.corrections : [];
    const suggestions = Array.isArray(rev.suggestions) ? rev.suggestions : [];
    const level = data.level || "Perustaso";
    const titleFi = data.title?.fi || "";
    const text = String(data.text || "");
    const wc = Number(data.wordCount) || countWords(text);
    const durationMinutes = Number(data.durationMinutes) || levelByName[level]?.durationMinutes || 0;
    const usedMs = Number(data.elapsedMs) || 0;
    const ts = Number(data.reviewedAt || data.savedAt) || 0;
    const lang = langCode();
    const backPath = `/yki/writing/${levelSlug(level)}`;

    const metaParts = [];
    if (ts) {
      metaParts.push(new Intl.DateTimeFormat(state.language || "en", { day: "numeric", month: "short", year: "numeric" }).format(new Date(ts)));
    }
    if (usedMs > 0 && durationMinutes > 0) {
      metaParts.push(copy("Time: {used} / {limit}", {
        used: formatDurationClock(usedMs),
        limit: formatDurationClock(durationMinutes * 60_000)
      }));
    }
    metaParts.push(copy("{count} words", { count: number(wc) }));

    const metaBadges = [];
    if (!savedMode) {
      if (rev.source === "byok") metaBadges.push(copy("Personal API key"));
      else if (rev.cached) metaBadges.push(copy("Cached review"));
      else if (typeof rev.remaining === "number") {
        metaBadges.push(copy("{count} AI writing reviews left today", { count: number(rev.remaining) }));
      }
    }

    const bullets = Array.isArray(data.bulletsFi) ? data.bulletsFi.filter(Boolean) : [];
    const hasPrompt = savedMode && Boolean(data.promptFi || bullets.length);

    html(host, `<div class="yki-level-bar">
        <button class="quiet-button" type="button" id="ykiReviewBackTasks"></button>
        ${metaBadges.length ? `<span class="muted yki-review-quota">${esc(metaBadges.join(" · "))}</span>` : ""}
      </div>
      <div class="yki-review-shell">
        <div class="yki-review-banner ${rev.passedLevel ? "is-pass" : "is-work"}">
          <span class="yki-review-badge">${esc(copy(rev.passedLevel ? "Meets level target" : "Keep building toward target"))} · ${esc(copy(level))}</span>
          <h1 lang="fi">${esc(titleFi)}</h1>
          <p class="yki-review-meta">${esc(metaParts.join(" · "))}</p>
          <p class="yki-level-fit" lang="${lang}">${esc(rev.levelFit || "")}</p>
        </div>

        ${hasPrompt ? `<details class="yki-submitted-details">
          <summary data-copy-key="Original task prompt"></summary>
          <div class="yki-saved-prompt" lang="fi">
            ${data.promptFi ? `<p class="yki-prompt-text">${esc(data.promptFi)}</p>` : ""}
            ${bullets.length ? `<ul class="yki-prompt-bullets">${bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : ""}
          </div>
        </details>` : ""}

        <section class="yki-review-grid">
          <div class="yki-score-card"><h2 data-copy-key="Task completion"></h2><p lang="${lang}">${esc(scores.taskCompletion || "")}</p></div>
          <div class="yki-score-card"><h2 data-copy-key="Vocabulary"></h2><p lang="${lang}">${esc(scores.vocabulary || "")}</p></div>
          <div class="yki-score-card"><h2 data-copy-key="Grammar"></h2><p lang="${lang}">${esc(scores.grammar || "")}</p></div>
          <div class="yki-score-card"><h2 data-copy-key="Register & flow"></h2><p lang="${lang}">${esc(scores.registerAndFlow || "")}</p></div>
        </section>

        ${corrections.length ? `<section class="yki-review-section">
          <h2 data-copy-key="Key corrections"></h2>
          <div class="yki-corrections-list">
            ${corrections.map((c) => `<div class="yki-correction-item">
              <div class="yki-correction-diff">
                <del lang="fi">${esc(c.original || "")}</del>
                <span aria-hidden="true">→</span>
                <ins lang="fi">${esc(c.corrected || "")}</ins>
              </div>
              <p class="yki-correction-reason" lang="${lang}">${esc(c.reason || "")}</p>
            </div>`).join("")}
          </div>
        </section>` : ""}

        ${suggestions.length ? `<section class="yki-review-section">
          <h2 data-copy-key="Next-step suggestions"></h2>
          <ul class="yki-suggestions-list" lang="${lang}">
            ${suggestions.map((s) => `<li>${esc(s)}</li>`).join("")}
          </ul>
        </section>` : ""}

        ${rev.improvedVersion ? `<section class="yki-review-section">
          <div class="section-bar yki-improved-head">
            <h2 data-copy-key="Improved natural Finnish version"></h2>
            <div class="yki-improved-tools">
              <span class="muted" data-copy-key="Tap any Finnish word to save it to Library."></span>
              <button type="button" class="quiet-button yki-copy-btn" id="ykiCopyImproved"></button>
            </div>
          </div>
          <div class="yki-improved-text" id="ykiImprovedText"></div>
          <p class="muted yki-saved-notice" id="ykiReviewSavedNotice" hidden role="status"></p>
        </section>` : ""}

        <details class="yki-submitted-details">
          <summary>${esc(copy("Your submitted text ({count} words)", { count: number(wc) }))}</summary>
          <p class="yki-submitted-copy" lang="fi">${esc(text)}</p>
        </details>

        <div class="yki-review-actions" id="ykiReviewActions"></div>
      </div>`);

    host.querySelectorAll("[data-copy-key]").forEach((el) => {
      bindCopy(el, () => copy(el.dataset.copyKey));
    });

    const backTop = host.querySelector("#ykiReviewBackTasks");
    bindCopy(backTop, () => copy(savedMode ? "Back to Writing reviews" : "Writing tasks"));
    backTop.onclick = () => (savedMode && options.onBack ? options.onBack() : realFinnishNavigation.go(backPath));

    const improvedHost = host.querySelector("#ykiImprovedText");
    if (improvedHost && rev.improvedVersion) {
      renderInteractiveFinnishText(improvedHost, rev.improvedVersion, data, host);
    }

    const copyBtn = host.querySelector("#ykiCopyImproved");
    if (copyBtn && rev.improvedVersion) {
      bindCopy(copyBtn, () => copy("Copy"));
      copyBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(rev.improvedVersion);
          setCopy(copyBtn, "Copied");
          setTimeout(() => { if (copyBtn.isConnected) setCopy(copyBtn, "Copy"); }, 1800);
        } catch {
          // Clipboard permission may be denied in some browsers.
        }
      };
    }

    const actions = host.querySelector("#ykiReviewActions");
    if (savedMode) {
      if (data.taskId && data.level) {
        const retryBtn = document.createElement("button");
        retryBtn.type = "button";
        retryBtn.className = "primary-button";
        bindCopy(retryBtn, () => copy("Practise this task again"));
        retryBtn.onclick = () => realFinnishNavigation.go(realFinnishNavigation.ykiWritingPath({
          id: data.taskId,
          level: data.level,
          title: data.title
        }));
        actions.append(retryBtn);
      }
      const backBottom = document.createElement("button");
      backBottom.type = "button";
      backBottom.className = "quiet-button";
      bindCopy(backBottom, () => copy("Back to Writing reviews"));
      backBottom.onclick = () => options.onBack?.();
      actions.append(backBottom);
      if (options.onDelete) {
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "quiet-button danger-button";
        bindCopy(delBtn, () => copy("Delete"));
        delBtn.onclick = () => {
          if (!window.confirm(copy("Delete this saved writing review?"))) return;
          options.onDelete();
        };
        actions.append(delBtn);
      }
    } else {
      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.id = "ykiSaveReview";
      const isSaved = () => Boolean(savedReviewId && practiceStore.get(`writing-review:${savedReviewId}`));
      const updateSaveBtn = () => {
        const savedNow = isSaved();
        saveBtn.className = savedNow ? "quiet-button" : "primary-button";
        bindCopy(saveBtn, () => copy(savedNow ? "Saved · View in Library" : "Save review"));
      };
      updateSaveBtn();
      saveBtn.onclick = () => {
        if (isSaved()) {
          if (window.realFinnishPractice?.openWritingReviews) window.realFinnishPractice.openWritingReviews();
          else realFinnishNavigation.go(realFinnishNavigation.writingReviewPath(savedReviewId));
          return;
        }
        const id = crypto.randomUUID();
        const snapshot = {
          id,
          taskId: activeTask.id,
          level: activeTask.level,
          title: activeTask.title || {},
          topic: activeTask.topic || {},
          taskType: activeTask.taskType || {},
          promptFi: activeTask.promptFi || "",
          bulletsFi: Array.isArray(activeTask.bulletsFi) ? activeTask.bulletsFi : [],
          durationMinutes: activeTask.durationMinutes,
          minWords: activeTask.minWords,
          maxWords: activeTask.maxWords,
          elapsedMs,
          wordCount: wc,
          text,
          review: currentReview,
          reviewedAt: reviewedAt || Date.now(),
          savedAt: Date.now()
        };
        practiceStore.save(`writing-review:${id}`, snapshot);
        savedReviewId = id;
        const prevAttempt = getSavedAttempt(activeTask.id);
        if (prevAttempt) practiceStore.save(attemptKey(activeTask.id), { ...prevAttempt, savedReviewId: id });
        window.realFinnishTrack?.("writing_review_saved", { level: activeTask.level || "" });
        updateSaveBtn();
      };
      actions.append(saveBtn);

      const againBtn = document.createElement("button");
      againBtn.type = "button";
      againBtn.className = "quiet-button";
      againBtn.id = "ykiPracticeAgain";
      bindCopy(againBtn, () => copy("Practise again"));
      againBtn.onclick = () => {
        draftText = "";
        currentReview = null;
        elapsedMs = 0;
        reviewedAt = 0;
        savedReviewId = null;
        stage = "briefing";
        renderTaskView();
      };
      actions.append(againBtn);

      const libBtn = document.createElement("button");
      libBtn.type = "button";
      libBtn.className = "quiet-button";
      libBtn.id = "ykiOpenLibraryFromWrite";
      bindCopy(libBtn, () => copy("Open Library"));
      libBtn.onclick = () => realFinnishNavigation.go("/library");
      actions.append(libBtn);

      const backBottom = document.createElement("button");
      backBottom.type = "button";
      backBottom.className = "quiet-button";
      backBottom.id = "ykiReviewBackBottom";
      bindCopy(backBottom, () => copy("Back to writing tasks"));
      backBottom.onclick = () => realFinnishNavigation.go(backPath);
      actions.append(backBottom);
    }
  }

  function renderReview() {
    renderReviewView(screen, {
      taskId: activeTask.id,
      level: activeTask.level,
      title: activeTask.title,
      topic: activeTask.topic,
      taskType: activeTask.taskType,
      promptFi: activeTask.promptFi,
      bulletsFi: activeTask.bulletsFi,
      durationMinutes: activeTask.durationMinutes,
      elapsedMs,
      wordCount: countWords(draftText),
      text: draftText,
      review: currentReview,
      reviewedAt
    }, { savedMode: false });
  }

  function renderSavedReview(host, savedEntry, { onBack, onDelete } = {}) {
    renderReviewView(host, savedEntry, { savedMode: true, onBack, onDelete });
  }

  function renderTaskView() {
    if (!activeTask) return;
    if (stage === "review" && currentReview) {
      renderReview();
    } else if (stage === "exam" || stage === "submitting" || stage === "timeout") {
      renderExam();
    } else {
      stage = "briefing";
      renderBriefing();
    }
  }

  document.addEventListener("realfinnish:identity", (event) => {
    if (event.detail?.reason === "sign-in") return;
    cleanup();
  });
  document.addEventListener("realfinnish:language", () => {
    if (!activeTask) return;
    if (stage === "briefing" || stage === "review" || stage === "timeout") {
      renderTaskView();
    }
  });

  window.realFinnishYkiWriting = {
    cleanup,
    renderSavedReview,
    activePath() {
      if (!activeTask) return null;
      return realFinnishNavigation.ykiWritingPath(activeTask);
    },
    captureRoute() {
      if (!activeTask) return { level: currentLevel, taskId: null };
      const textarea = screen.querySelector("#ykiWriteTextarea");
      if (textarea) draftText = textarea.value;
      return {
        level: currentLevel,
        taskId: activeTask.id,
        stage,
        draftText,
        deadlineMs,
        pausedRemainingMs,
        elapsedMs,
        reviewedAt,
        savedReviewId,
        currentReview
      };
    },
    async restoreRoute(route, saved, isCurrent = () => true) {
      currentLevel = route.level || null;
      let index;
      try {
        index = await loadIndex();
      } catch {
        if (!isCurrent()) return;
        html(screen, `<div class="practice-heading"><h1>YKI Writing</h1><p>Couldn’t load writing tasks right now. Check your connection and try again.</p><button class="primary-button" type="button" id="ykiWriteRetryLoad">Try again</button></div>`);
        screen.querySelector("#ykiWriteRetryLoad").onclick = () => realFinnishNavigation.go(route.path, { replace: true });
        return;
      }
      if (!isCurrent()) return;
      if (!currentLevel) {
        levelPicker(index);
        return;
      }
      const levelTasks = (index.tasks || []).filter((t) => t.level === currentLevel);
      const summary = route.writingTaskSlug
        ? levelTasks.find((t) => realFinnishNavigation.ykiWritingPath(t) === route.path)
        : null;
      if (route.writingTaskSlug && !summary) {
        cleanup();
        screen.replaceChildren();
        showScreen("notFound");
        return;
      }
      if (!summary) {
        catalog(levelTasks);
        return;
      }
      let task;
      try {
        task = await loadTask(summary.id);
      } catch {
        if (!isCurrent()) return;
        html(screen, `<div class="practice-heading"><h1>YKI Writing</h1><p>Couldn’t load writing tasks right now. Check your connection and try again.</p><button class="primary-button" type="button" id="ykiWriteRetryLoad">Try again</button></div>`);
        screen.querySelector("#ykiWriteRetryLoad").onclick = () => realFinnishNavigation.go(route.path, { replace: true });
        return;
      }
      if (!isCurrent()) return;
      const canRestoreLive = saved && saved.taskId === task.id;
      if (canRestoreLive) {
        activeTask = task;
        stage = saved.stage || "briefing";
        draftText = saved.draftText || "";
        deadlineMs = saved.deadlineMs || 0;
        pausedRemainingMs = saved.pausedRemainingMs || 0;
        elapsedMs = Number(saved.elapsedMs) || 0;
        reviewedAt = Number(saved.reviewedAt) || 0;
        savedReviewId = saved.savedReviewId || null;
        currentReview = saved.currentReview || null;
        submitError = null;
      } else if (!activeTask || activeTask.id !== task.id) {
        stopTimer();
        activeTask = task;
        stage = "briefing";
        draftText = "";
        deadlineMs = 0;
        pausedRemainingMs = 0;
        elapsedMs = 0;
        reviewedAt = 0;
        savedReviewId = null;
        currentReview = null;
        submitError = null;
      }
      renderTaskView();
    }
  };
})();
