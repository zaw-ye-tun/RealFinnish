(() => {
  const $ = (selector) => document.querySelector(selector);
  const read = $("#readScreen");
  const speak = $("#speakScreen");
  const library = $("#libraryScreen");
  const settingsDialog = $("#settingsDialog");
  const themeInputs = settingsDialog.querySelectorAll('[name="app-theme"]');
  const levels = ["A1", "A2", "B1", "B2", "C1"];
  const readingLevels = {
    A1: ["Start here", "New to Finnish? Start here. Read very short sentences with everyday words."],
    A2: ["Everyday basics", "Read short messages, instructions, and stories about daily life."],
    B1: ["Familiar topics", "Follow the main point of a story or explanation on a familiar topic."],
    B2: ["Ideas and viewpoints", "Follow more detailed explanations and compare different viewpoints."],
    C1: ["Advanced reading", "Read demanding texts and work out what the writer implies."]
  };
  const readingWords = new Intl.Segmenter("fi", { granularity: "word" });
  const readingSettings = { size: 21, spacing: 1.75, font: "serif", appearance: "light" };
  const darkDevice = matchMedia("(prefers-color-scheme: dark)");
  const thresholds = { vocabulary: 10, speaking: 5 };
  const levelOptions = levels.map((level) => `<option>${level}</option>`).join("");
  const localDate = () => new Date();
  let readLevel = "A1";
  let speakLevel = "A1";
  let previewSeconds = "3";
  let reading = null;
  let drill = null;
  let clock;
  let drillClock;
  let vocabulary = new Map();
  let resumeFromLibrary = false;
  let libraryView = "saved";
  let libraryPractice = null;
  const undoTimers = new Map();
  const translatedNodes = new WeakMap();
  const wordKey = (word) => word.normalize("NFC").toLocaleLowerCase("fi");

  function copy(key, values = {}) {
    const text = state.language === "my" && Object.hasOwn(practiceMyanmar, key) ? practiceMyanmar[key] : key;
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
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node = walker.currentNode; node; node = walker.nextNode()) {
      if (node.nodeType === Node.TEXT_NODE) {
        const original = node.textContent;
        const key = original.trim();
        if (Object.hasOwn(practiceMyanmar, key) && !node.parentElement.closest("[data-i18n]")) {
          bindCopy(node, () => original.replace(key, () => copy(key)));
        }
      } else {
        for (const attribute of ["aria-label", "title", "placeholder"]) {
          const key = node.getAttribute(attribute);
          if (key && Object.hasOwn(practiceMyanmar, key) && !node.hasAttribute("data-i18n-" + attribute)) {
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
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node = walker.currentNode; node; node = walker.nextNode()) {
      translatedNodes.get(node)?.forEach((update) => update());
    }
    renderToday();
    updateScreenTitle(getActiveScreenName());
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
    $("#todayDate").textContent = new Intl.DateTimeFormat(state.language, { weekday: "long", month: "long", day: "numeric" }).format(localDate());
    $("#streakNumber").textContent = number(current);
    setCopy($("#streakCaption"), todayComplete ? "Today’s practice is complete." : "Complete a practice goal today.");
    setCopy($("#streakBest"), best === 1 ? "Best streak · {count} day" : "Best streak · {count} days", { count: number(best) });
    const week = $("#streakWeek");
    week.replaceChildren();
    for (let offset = -6; offset <= 0; offset++) {
      const day = addDays(today, offset);
      const date = new Date(day + "T12:00:00Z");
      const name = new Intl.DateTimeFormat(state.language, { weekday: "long", timeZone: "UTC" }).format(date);
      const narrow = new Intl.DateTimeFormat(state.language, { weekday: "narrow", timeZone: "UTC" }).format(date);
      const mark = element("span", narrow, days.has(day) ? "week-mark completed" : "week-mark");
      mark.setAttribute("aria-label", `${name}: ${copy(days.has(day) ? "practised" : "no completed practice")}`);
      if (day === today) mark.classList.add("current-day");
      week.append(mark);
    }
  }

  function renderReadList() {
    html(read, `
      <div class="practice-heading"><h1>Reading</h1><p>Tap unfamiliar words as you go. Review their meanings when you finish.</p></div>
      <div class="reading-level-panel">
        <label for="readLevel">Choose a reading level</label>
        <select id="readLevel" aria-describedby="readingLevelHelp"></select>
        <p id="readingLevelHelp"></p>
        <details class="reading-level-guide"><summary>What do these levels mean?</summary><dl id="readingLevelGuide"></dl></details>
      </div>
      <div class="section-bar"><h2>Pick a passage</h2><span class="muted" id="passageCount" role="status"></span></div>
      <div class="content-list passage-grid" id="passageList"></div>
      <details class="form-panel" id="pastePanel"><summary>Paste your own text</summary>
        <form id="pasteForm"><label>Title <input name="title" maxlength="100" placeholder="Optional"></label>
          <label>Finnish text <textarea name="text" required maxlength="12000" rows="6"></textarea></label>
          <button class="primary-button" type="submit">Save and read</button></form>
      </details>
      <div id="personalTexts"></div>`);
    const list = $("#passageList");
    const filter = $("#readLevel");
    const guide = $("#readingLevelGuide");
    for (const [level, [name, description]] of Object.entries(readingLevels)) {
      const option = bindCopy(element("option"), () => `${level} · ${copy(name)}`);
      option.value = level;
      filter.append(option);
      guide.append(
        bindCopy(element("dt"), () => `${level} · ${copy(name)}`),
        label("dd", description)
      );
    }
    filter.value = readLevel;
    const fill = () => {
      readLevel = filter.value;
      const available = readingPassages.filter((passage) => passage.level === readLevel);
      setCopy($("#readingLevelHelp"), readingLevels[readLevel][1]);
      bindCopy($("#passageCount"), () => copy("{count} passages", { count: number(available.length) }));
      list.replaceChildren(...available.map((passage) => passageButton(passage)));
    };
    filter.addEventListener("change", fill);
    fill();
    const personal = practiceStore.entries("passage:");
    if (personal.length) $("#personalTexts").append(label("h2", "My texts"), ...personal.map(([, passage]) => passageButton(passage, true)));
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

  function passageTitle(passage) {
    return passage.title || copy("My Finnish text");
  }

  function passageMeta(passage) {
    return [passage.level, passage.topic && copy(passage.topic), passage.register && copy(passage.register)].filter(Boolean).join(" · ");
  }

  function passageButton(passage, personal = false) {
    const row = element("div", undefined, "passage-row");
    const launch = button("", () => openPassage(passage), "passage-button", false);
    const group = element("span", undefined, "passage-details");
    if (personal) {
      group.append(bindCopy(element("strong"), () => passageTitle(passage)));
    } else {
      const title = bindCopy(element("strong"), () => passage.choiceTitle[state.language]);
      const finnishTitle = element("span", passage.title);
      finnishTitle.lang = "fi";
      const wordCount = Array.from(readingWords.segment(passage.text)).filter((word) => word.isWordLike).length;
      const meta = bindCopy(element("span"), () => `${copy(passage.topic)} · ${copy("{count} words", { count: number(wordCount) })}`);
      group.append(title, finnishTitle, meta);
    }
    launch.append(group);
    row.append(launch);
    if (personal) row.append(button("Delete", () => {
      if (!window.confirm(copy("Delete “{title}” from My texts?", { title: passageTitle(passage) }))) return;
      practiceStore.save("passage:" + passage.id, null);
      renderReadList();
    }));
    return row;
  }

  function openPassage(passage) {
    clearInterval(clock);
    reading = { passage, elapsed: 0, started: null, saved: new Set() };
    html(read, `
      <div class="reader" id="reader">
        <div class="reader-tools">
          <button type="button" class="quiet-button" id="allTexts">All texts</button>
          <div class="reader-timer" id="readerTimer">
            <div class="reader-timer-display">
              <span id="readerTimerLabel">Reading timer</span>
              <span id="readerClock" class="tabular" role="timer" aria-labelledby="readerTimerLabel"></span>
            </div>
            <button type="button" class="primary-button" id="toggleClock">Start timer</button>
          </div>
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
    $("#allTexts").onclick = () => { closeReading(); renderReadList(); };
    $("#readerLibrary").onclick = () => {
      if (reading.started !== null) stopReadingTimer();
      resumeFromLibrary = true;
      go("library");
    };
    $("#toggleClock").onclick = () => {
      if (reading.started === null) startReadingTimer();
      else stopReadingTimer();
    };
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
    $("#finishReading").onclick = finishReading;
    updateClock();
    updateSavedWords();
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
            if (!getReaderSelection()) saveWord(segment, span.dataset.context, event.currentTarget);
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
    themeInputs.forEach((input) => { input.checked = input.value === appearance; });
    const theme = appearance === "dark" || (appearance === "device" && darkDevice.matches) ? "dark" : "light";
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
    reading.started = performance.now();
    $("#readerTimer").classList.add("is-running");
    setCopy($("#toggleClock"), "Stop timer");
    updateClock();
    clock = setInterval(updateClock, 250);
  }

  function stopReadingTimer() {
    const wasRunning = reading.started !== null;
    clearInterval(clock);
    reading.elapsed = elapsedReading();
    reading.started = null;
    $("#readerTimer").classList.remove("is-running");
    if (wasRunning) setCopy($("#toggleClock"), "Resume timer");
    updateClock();
    return reading.elapsed;
  }

  function displayTime(ms) {
    const seconds = Math.floor(ms / 1000);
    return `${number(Math.floor(seconds / 60))}:${new Intl.NumberFormat(state.language, { minimumIntegerDigits: 2 }).format(seconds % 60)}`;
  }

  function updateClock() {
    if (!reading) return;
    const display = $("#readerClock");
    const time = displayTime(elapsedReading());
    if (display && display.textContent !== time) display.textContent = time;
  }

  function closeReading() {
    clearInterval(clock);
    for (const timer of undoTimers.values()) clearTimeout(timer);
    undoTimers.clear();
    reading = null;
    resumeFromLibrary = false;
  }

  function itemKey(term, sentence) {
    return "word:" + encodeURIComponent(wordKey(term).slice(0, 80)) + ":" + encodeURIComponent(sentence.slice(0, 180));
  }

  function definition(term, passage) {
    const key = wordKey(term);
    const curated = Object.hasOwn(passage?.glossary || {}, key) && passage.glossary[key];
    if (curated) return { lemma: curated[0], meaning: curated[1], my: curated[2] || practiceMyanmar[curated[1]] };
    return vocabulary.get(key) || {};
  }

  function saveWord(rawTerm, sentence, source) {
    const term = rawTerm.replace(/\s+/g, " ");
    if (!term || !reading) return;
    const passage = reading.passage;
    const key = itemKey(term, sentence);
    const existing = practiceStore.get(key);
    reading.saved.add(key);
    if (!existing) {
      practiceStore.save(key, { term, sentence, passageId: passage.id, title: passage.title, ...definition(term, passage) });
      animateSave(term, source);
    }
    updateSavedWords();
    const feedback = $("#readerFeedback");
    feedback.hidden = false;
    setCopy(feedback.querySelector("[role=status]"), existing ? "Already saved · {word}" : "Saved · {word}", { word: term });
    const undo = feedback.querySelector("button");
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
    bindCopy($("#readerCount"), () => number(reading.saved.size));
    read.querySelectorAll(".reader-word").forEach((word) => {
      const saved = Boolean(practiceStore.get(itemKey(word.dataset.term, word.parentElement.dataset.context)));
      word.classList.toggle("is-saved", saved);
    });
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
    const details = { passageId: passage.id, durationMs: Math.round(elapsed) };
    const sessionId = crypto.randomUUID();
    const previous = practiceStore.entries("session:").map(([, session]) => session)
      .filter((session) => session.passageId === passage.id && session.durationMs > 0)
      .sort((left, right) => right.completedAt.localeCompare(left.completedAt))[0];
    closeReading();
    html(read, `
      <div class="practice-heading"><h1>Reading review</h1><p id="readSummary"></p></div>
      <div id="comprehension"></div>
      <h2>Words from this session</h2><div class="content-list" id="reviewWords"></div>
      <div class="action-row" id="reviewActions"></div>`);
    bindCopy($("#readSummary"), () => [passageTitle(passage), elapsed ? displayTime(elapsed) : copy("Untimed"), copy("{count} saved", { count: number(saved.size) })].join(" · "));
    if (previous) $("#readSummary").after(bindCopy(element("p", undefined, "muted"), () => copy("Previous timed reading · {time}", { time: displayTime(previous.durationMs) })));
    const check = $("#comprehension");
    if (passage.check) {
      const [question, options, correct] = passage.check;
      const answers = element("div", undefined, "answer-options");
      const result = element("p");
      result.setAttribute("role", "status");
      options.forEach((option, index) => answers.append(button(option, () => {
        if (index !== correct) {
          setCopy(result, "Try again. You can look back at the passage.");
          return;
        }
        setCopy(result, "Correct. Today’s reading goal is complete.");
        answers.querySelectorAll("button").forEach((answer) => { answer.disabled = true; });
        record("reading", 1, { ...details, qualified: true }, sessionId);
      }, "quiet-button", false)));
      const questionText = element("p", question);
      questionText.lang = answers.lang = "fi";
      check.append(label("h2", "Check your understanding"), questionText, answers, result);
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
      button("Read again", () => openPassage(passage), "primary-button"),
      button("Open Library", () => go("library")),
      button("All texts", renderReadList)
    );
    window.scrollTo(0, 0);
  }

  function wordCard(key, item) {
    const card = element("article", undefined, "word-card");
    const { lemma, meaning, my } = wordDetails(item);
    const heading = element("h3", item.term);
    heading.lang = "fi";
    card.append(heading);
    if (lemma && wordKey(lemma) !== wordKey(item.term)) card.append(element("p", lemma, "word-lemma"));
    card.append(bindCopy(element("p", undefined, meaning || my ? "" : "muted"), () => itemMeaning(item) || copy("Meaning needed")));
    const context = element("p", item.sentence, "word-context");
    context.lang = "fi";
    card.append(context, bindCopy(element("p", undefined, "muted"), () => item.title || copy("My Finnish text")));
    const actions = element("div", undefined, "action-row");
    actions.append(button(meaning || my ? "Edit meaning" : "Add meaning", () => {
      if (card.querySelector("form")) return;
      const form = element("form", undefined, "meaning-form");
      const field = label("label", "Meaning");
      const input = element("input");
      input.required = true;
      input.maxLength = 240;
      input.value = (state.language === "my" ? my : meaning) || "";
      const meaningLanguage = state.language;
      field.append(input);
      const save = label("button", "Save meaning", "primary-button");
      save.type = "submit";
      form.append(field, save, button("Cancel", () => form.remove()));
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (!input.value.trim()) return;
        const updated = { ...item, [meaningLanguage === "my" ? "my" : "meaning"]: input.value.trim() };
        practiceStore.save(key, updated);
        if (getActiveScreenName() === "library") renderLibrary($("#librarySearch").value);
        else card.replaceWith(wordCard(key, updated));
      });
      card.append(form);
      input.focus();
    }), button("Remove", () => {
      practiceStore.save(key, null);
      if (getActiveScreenName() === "library") renderLibrary($("#librarySearch")?.value);
      else card.remove();
    }));
    card.append(actions);
    return card;
  }

  function wordDetails(item) {
    const fallback = definition(item.term, readingPassages.find((passage) => passage.id === item.passageId));
    return { ...fallback, ...item };
  }

  function itemMeaning(item) {
    const { meaning, my } = wordDetails(item);
    return (state.language === "my" ? my || meaning : meaning || my) || "";
  }

  function learnedEntries() {
    const vocabularyEntries = practiceStore.learnedVocabulary().map((word) => ({
      term: getFinnishTarget(word), lemma: word.kirjakieli || "", meaning: word.english || "",
      my: word.definitions?.my || "", category: word.category, learnedAt: word.learnedAt,
      word
    }));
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
    const heading = element("h3", items[0].term);
    heading.lang = "fi";
    card.append(heading);
    const distinct = new Set();
    for (const item of items) {
      const details = wordDetails(item);
      const id = JSON.stringify([details.lemma, details.meaning, details.my, item.sentence, item.title, item.category]);
      if (distinct.has(id)) continue;
      distinct.add(id);
      const row = element("div", undefined, "learned-entry");
      if (details.lemma && wordKey(details.lemma) !== wordKey(item.term)) {
        const lemma = element("p", details.lemma, "word-lemma");
        lemma.lang = "fi";
        row.append(lemma);
      }
      row.append(bindCopy(element("p"), () => itemMeaning(item) || copy("Meaning needed")));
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
    return practiceStore.entries("word:").filter(([, item]) => !item.learnedAt).reverse();
  }

  function renderLibrary(query = "") {
    const learned = libraryView === "learned";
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
    setCopy($("#libraryIntro"), learned ? "Speech Vocabulary and Library words you’ve learned, in one place." : "Words and phrases saved in their original context.");
    setCopy($("#librarySearchLabel"), learned ? "Find a learned word" : "Find a saved word");
    for (const [view, key] of [["saved", "Saved words"], ["learned", "Learned words"]]) {
      const control = button(key, () => {
        libraryView = view;
        renderLibrary();
        $("[aria-pressed=true][data-library-view]")?.focus();
      });
      control.dataset.libraryView = view;
      control.setAttribute("aria-pressed", String(libraryView === view));
      $("#libraryViews").append(control);
    }
    const saved = savedEntries();
    const known = learnedEntries();
    const exportControl = button("Export CSV", exportLibrary);
    exportControl.disabled = !saved.length && !known.length;
    $("#libraryActions").append(exportControl);
    if (!learned) {
      const eligible = saved.filter(([, item]) => itemMeaning(item));
      const practice = button("Practice saved words", () => {
        libraryPractice = { queue: shuffleWords(eligible), index: 0, correct: 0 };
        renderLibraryPractice();
      }, "primary-button");
      practice.disabled = !eligible.length;
      $("#libraryActions").prepend(practice);
      $("#libraryPracticeNote").hidden = !saved.length || Boolean(eligible.length);
    }
    if (resumeFromLibrary) library.prepend(button("Back to reading", () => {
      resumeFromLibrary = false;
      go("read");
    }));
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
          session.correct++;
        }
      }
      setCopy(feedback, correct ? "Correct. Moved to Learned words." : "Still in Saved words.");
      field.readOnly = true;
      const answer = $("#revealedLibraryAnswer");
      answer.textContent = item.term;
      answer.hidden = false;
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
    html(speak, `
      <div class="practice-heading"><h1>Quick Reply</h1><p>Read the question and start answering aloud before the card turns. Take the remaining time to finish your thought.</p></div>
      <div class="speak-setup"><form id="drillSetup">
        <label>Level <select name="level">${levelOptions}</select></label>
        <label>Time to start <select name="preview"><option value="3">3 seconds</option><option value="5">5 seconds</option><option value="8">8 seconds</option><option value="0">Untimed</option></select></label>
        <button class="primary-button" type="submit">Start five cards</button></form>
        <p class="muted">Choose how well you answered after each card. Five attempts count toward your streak.</p>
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
        row.append(prompt, button("Remove", () => {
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
    $("#leaveDrill").onclick = () => { closeDrill(); renderSpeak(); };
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
    const { user, status, configured, available, pending } = practiceStore.account();
    panel.replaceChildren();
    if (!configured) {
      panel.append(label("p", "No account needed. Your saved words and practice progress stay in this browser."));
      panel.append(label("p", "You can export your word list from the Library.", "muted"));
      return;
    }
    if (user) {
      panel.append(user.email || user.displayName ? element("p", user.email || user.displayName) : label("p", "Google account"));
      const message = status === "error" ? "Sync needs attention." : pending ? "Changes waiting to sync." : status === "ready" ? "Progress is synced." : "Connecting to your progress…";
      panel.append(label("p", message, "muted"));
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
    if (control.hasAttribute("data-learned-view")) {
      libraryView = "learned";
      libraryPractice = null;
    }
    go(control.dataset.mode);
  });

  document.addEventListener("realfinnish:screen", (event) => {
    const screen = event.detail;
    if (screen !== "read" && !(screen === "library" && resumeFromLibrary)) {
      closeReading();
      read.replaceChildren();
    }
    if (screen !== "speak") {
      closeDrill();
      speak.replaceChildren();
    }
    if (screen !== "library") {
      libraryPractice = null;
      library.replaceChildren();
    }
    if (screen === "read" && !reading) renderReadList();
    if (screen === "speak" && !drill) renderSpeak();
    if (screen === "library" && !libraryPractice) renderLibrary();
    if (screen === "today") renderToday();
  });

  document.addEventListener("realfinnish:data", () => {
    applyTheme();
    applyReadingSettings();
    renderToday();
    renderBestScore();
    updateSavedWords();
  });
  document.addEventListener("realfinnish:language", () => {
    refreshLanguage();
    updateClock();
  });
  document.addEventListener("realfinnish:identity", () => {
    state.words = [];
    state.activeCategory = null;
    state.allWords = [];
    libraryView = "saved";
    go("today");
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
  $("#settingsButton").onclick = () => settingsDialog.showModal();
  settingsDialog.addEventListener("click", handleDialogBackdropClick);
  themeInputs.forEach((input) => {
    input.addEventListener("change", () => adjustSetting("appearance", input.value));
  });
  $("#accountButton").onclick = () => { renderAccount(); $("#accountDialog").showModal(); };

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
            vocabulary.set(wordKey(term), entry);
          }
        });
      }
    }
    if (getActiveScreenName() === "library" && !libraryPractice && !library.querySelector("form")) {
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
  practiceStore.connect();
  indexVocabulary();
})();
