(() => {
  const screen = document.querySelector('#ykiScreen');
  const { openReader, html, bindCopy, copy, number } = window.realFinnishPractice;
  const levelInfo = [
    {
      name: 'Perustaso',
      slug: 'perustaso',
      tag: 'YKI 1–2 · CEFR A1–A2',
      durationMinutes: 5,
      summary: 'Basic everyday Finnish — notices, ads, and short messages.',
      guideTitle: 'Perustaso · YKI 1–2 · CEFR A1–A2',
      guideBody: 'Basic level for everyday survival and routine situations — short ads, signs, schedules, and simple messages. Roughly comparable to IELTS 2.5–3.5 (below standard IELTS entry bands, which begin around B1).'
    },
    {
      name: 'Keskitaso',
      slug: 'keskitaso',
      tag: 'YKI 3–4 · CEFR B1–B2',
      durationMinutes: 8,
      summary: 'Independent Finnish for daily life, work, and citizenship (YKI 3).',
      guideTitle: 'Keskitaso · YKI 3–4 · CEFR B1–B2',
      guideBody: 'Intermediate level for independent reading at work, study, and in daily life — news, instructions, and opinion texts. YKI 3 (CEFR B1) is the standard language level required for Finnish citizenship. Roughly comparable to IELTS 4.0–5.0 for YKI 3 (B1) and IELTS 5.5–6.5 for YKI 4 (B2).'
    },
    {
      name: 'Ylin taso',
      slug: 'ylin-taso',
      tag: 'YKI 5–6 · CEFR C1–C2',
      durationMinutes: 10,
      summary: 'Advanced, nuanced texts, articles, and abstract viewpoints.',
      guideTitle: 'Ylin taso · YKI 5–6 · CEFR C1–C2',
      guideBody: 'Advanced level for fluent, nuanced understanding — demanding articles, essays, implicit meaning, and abstract arguments. Roughly comparable to IELTS 7.0–8.0 for YKI 5 (C1) and IELTS 8.5–9.0 for YKI 6 (C2).'
    }
  ];
  const levelByName = Object.fromEntries(levelInfo.map(info => [info.name, info]));
  const levelSlug = name => levelByName[name]?.slug || 'perustaso';
  const passageCache = new Map();
  const translationCache = new Map();
  let indexPromise = null;
  let level = null;
  let active = null;
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const key = () => 'yki-attempt:' + active.id;
  const attempt = () => practiceStore.get(key()) || { answers: {}, submitted: false };

  function loadIndex() {
    if (!indexPromise) {
      indexPromise = fetch('./data/yki/index.json')
        .then(res => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .catch(err => {
          indexPromise = null;
          throw err;
        });
    }
    return indexPromise;
  }

  async function loadPassageTranslation(id, lang) {
    const code = String(lang || 'en').toLowerCase() || 'en';
    const cacheKey = `${id}:${code}`;
    if (!translationCache.has(cacheKey)) {
      const request = fetch(`./data/yki/translations/${encodeURIComponent(code)}/${encodeURIComponent(id)}.json`)
        .then(res => (res.ok ? res.json() : null))
        .catch(() => null);
      translationCache.set(cacheKey, request);
    }
    const tr = await translationCache.get(cacheKey);
    if (tr || code === 'en') return tr;
    return loadPassageTranslation(id, 'en');
  }

  async function loadPassage(id, lang = state.language) {
    const code = String(lang || 'en').toLowerCase() || 'en';
    if (!passageCache.has(id)) {
      const request = fetch(`./data/yki/passages/${encodeURIComponent(id)}.json`)
        .then(res => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .catch(err => {
          passageCache.delete(id);
          throw err;
        });
      passageCache.set(id, request);
    }
    const [base, tr, trEn] = await Promise.all([
      passageCache.get(id),
      loadPassageTranslation(id, code),
      code === 'en' ? null : loadPassageTranslation(id, 'en')
    ]);
    const explanations = { ...(trEn?.explanations ? { en: trEn.explanations } : {}), ...(tr?.explanations ? { [code]: tr.explanations } : {}) };
    window.realFinnishPractice.registerPassageGlossary?.(id, base.words, 'en', trEn?.meanings || tr?.meanings);
    if (tr?.meanings && code !== 'en') {
      window.realFinnishPractice.registerPassageGlossary?.(id, base.words, code, tr.meanings);
    }
    return { ...base, explanations };
  }

  function skillPicker() {
    active = null;
    level = null;
    window.realFinnishYkiWriting?.cleanup?.();
    html(screen, `<div class="practice-heading"><h1>YKI Training</h1><p>Choose Reading comprehension or a timed real-exam Writing simulation.</p></div>
      <div class="mode-grid yki-skill-grid" id="ykiSkills"></div>`);
    const grid = screen.querySelector('#ykiSkills');
    const skills = [
      {
        slug: 'reading',
        path: '/yki/reading',
        tag: 'Three levels',
        title: 'YKI Reading',
        summary: 'Original YKI-style reading passages and comprehension questions.'
      },
      {
        slug: 'writing',
        path: '/yki/writing',
        tag: 'Real-exam timer',
        title: 'YKI Writing',
        summary: 'Timed writing exam tasks with instant AI Tutor feedback.'
      }
    ];
    for (const item of skills) {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'mode-tile yki-skill-tile';
      tile.dataset.ykiSkill = item.slug;
      tile.innerHTML = `<span class="tile-tag"></span><strong></strong><span class="yki-level-summary"></span>`;
      bindCopy(tile.querySelector('.tile-tag'), () => copy(item.tag));
      bindCopy(tile.querySelector('strong'), () => copy(item.title));
      bindCopy(tile.querySelector('.yki-level-summary'), () => copy(item.summary));
      tile.onclick = () => realFinnishNavigation.go(item.path);
      grid.append(tile);
    }
  }

  function levelPicker(counts = {}) {
    active = null;
    window.realFinnishYkiWriting?.cleanup?.();
    html(screen, `<div class="yki-level-bar"><button class="quiet-button" type="button" id="ykiBackSkills">YKI Training</button></div>
      <div class="practice-heading"><h1>YKI Reading</h1><p>Choose a YKI level to see its reading passages and comprehension questions.</p></div>
      <div class="mode-grid yki-level-grid" id="ykiLevels"></div>
      <div class="reading-level-panel yki-level-panel">
        <details class="reading-level-guide"><summary>What do these levels mean?</summary>
          <p class="yki-guide-intro">YKI (Yleiset kielitutkinnot) is Finland’s official language proficiency exam. Its 6-point scale (levels 1–6) maps directly to the European CEFR scale (A1–C2). Because IELTS measures English rather than Finnish, the IELTS band equivalents below are approximate comparisons based on official CEFR alignment.</p>
          <dl id="ykiLevelGuide"></dl>
        </details>
      </div>`);
    screen.querySelector('#ykiBackSkills').onclick = () => realFinnishNavigation.go('/yki');
    const grid = screen.querySelector('#ykiLevels');
    const guide = screen.querySelector('#ykiLevelGuide');
    for (const info of levelInfo) {
      const count = counts[info.name];
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'mode-tile yki-level-tile';
      tile.dataset.ykiLevel = info.slug;
      tile.innerHTML = `<span class="tile-tag"></span><strong></strong><span class="yki-level-summary"></span><span class="yki-level-count"></span>`;
      bindCopy(tile.querySelector('.tile-tag'), () => copy(info.tag));
      bindCopy(tile.querySelector('strong'), () => copy(info.name));
      bindCopy(tile.querySelector('.yki-level-summary'), () => copy(info.summary));
      bindCopy(tile.querySelector('.yki-level-count'), () => typeof count === 'number'
        ? copy('{count} passages · {minutes} min', { count: number(count), minutes: number(info.durationMinutes) })
        : '');
      tile.onclick = () => realFinnishNavigation.go('/yki/reading/' + info.slug);
      grid.append(tile);

      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      bindCopy(dt, () => copy(info.guideTitle));
      bindCopy(dd, () => copy(info.guideBody));
      guide.append(dt, dd);
    }
  }

  function catalog(tasks = []) {
    active = null;
    const info = levelByName[level] || levelInfo[0];
    html(screen, `<div class="yki-level-bar"><button class="quiet-button" type="button" id="ykiBackLevels">YKI levels</button></div>
      <div class="practice-heading"><p class="eyebrow" id="ykiLevelTag"></p><h1 id="ykiLevelTitle"></h1></div>
      <div class="section-bar"><h2>Reading tasks</h2><span class="muted" id="ykiTaskCount" role="status"></span></div>
      <div class="passage-grid content-list" id="ykiTasks"></div>`);
    bindCopy(screen.querySelector('#ykiLevelTag'), () => copy(info.tag));
    bindCopy(screen.querySelector('#ykiLevelTitle'), () => copy(info.name));
    bindCopy(screen.querySelector('#ykiTaskCount'), () => copy('{count} passages', { count: number(tasks.length) }));
    screen.querySelector('#ykiBackLevels').onclick = () => realFinnishNavigation.go('/yki/reading');
    for (const passage of tasks) {
      const saved = practiceStore.get('yki-attempt:' + passage.id);
      const row = document.createElement('div'); row.className = 'passage-row';
      const launch = document.createElement('button');
      launch.type = 'button'; launch.className = 'passage-button';
      launch.dataset.passageId = passage.id;
      launch.innerHTML = `<span class="passage-details"><strong lang="fi">${esc(passage.title)}</strong><span class="yki-task-meta"></span><span class="yki-task-status"></span></span>`;
      bindCopy(launch.querySelector('.yki-task-meta'), () => copy('{level} · {count} questions · {minutes} min', {
        level: copy(passage.level),
        count: number(passage.questionCount ?? passage.questions?.length ?? 0),
        minutes: number(info.durationMinutes)
      }));
      bindCopy(launch.querySelector('.yki-task-status'), () => copy(saved?.submitted ? 'Completed · Review answers' : saved ? 'Continue practice' : 'Start reading'));
      launch.onclick = () => realFinnishNavigation.go(realFinnishNavigation.ykiPath(passage));
      row.append(launch); screen.querySelector('#ykiTasks').append(row);
    }
  }

  async function goToNextYkiPassage(currentPassage) {
    const slug = levelSlug(currentPassage?.level);
    try {
      const index = await loadIndex();
      const list = index.levels?.[slug] || [];
      const idx = list.findIndex(p => p.id === currentPassage?.id);
      if (idx >= 0 && idx + 1 < list.length) {
        return realFinnishNavigation.go(realFinnishNavigation.ykiPath(list[idx + 1]));
      }
    } catch {}
    return realFinnishNavigation.go('/yki/reading/' + slug);
  }

  function reader() {
    // Preserve the live reader and timer when returning from Library.
    if (screen.querySelector('#reader')) return;
    const saved = attempt();
    const isAllTrueFalse = active.questions.length > 0 && active.questions.every(q =>
      Array.isArray(q.options) && q.options.length === 2
      && q.options[0].toLowerCase() === 'oikein'
      && q.options[1].toLowerCase() === 'väärin'
    );
    const taskInstruction = active.instruction || (
      isAllTrueFalse
        ? 'Lue teksti. Vastaa, ovatko väitteet oikein vai väärin.'
        : 'Lue teksti ja valitse oikea vaihtoehto.'
    );
    html(screen, `<div id="ykiReaderHost"></div>
      <form id="ykiQuestions" class="yki-questions"><div class="practice-heading"><h2 id="ykiQuestionTitle" tabindex="-1">Questions</h2><p class="yki-task-instruction" lang="fi">${esc(taskInstruction)}</p></div>
      <p id="ykiSummary" class="yki-summary" role="status" tabindex="-1"></p>
      ${active.questions.map((q,i) => `<fieldset class="yki-question"><legend lang="fi">${i+1}. ${esc(q.prompt)}</legend>${q.options.map((o,j) => `<label class="yki-option"><input type="radio" name="q${i}" value="${j}" ${String(saved.answers[i]) === String(j) ? 'checked' : ''} aria-describedby="ykiExplanation${i}" required><span lang="fi">${esc(o)}</span></label>`).join('')}<div class="yki-result" data-result="${i}" hidden><p class="yki-verdict"></p><p class="yki-explanation" id="ykiExplanation${i}"></p></div></fieldset>`).join('')}
      <button class="primary-button" type="submit" id="ykiSubmit"></button></form>`);
    const form = screen.querySelector('#ykiQuestions');
    const results = [...screen.querySelectorAll('.yki-result')];
    const limitMinutes = levelByName[active.level]?.durationMinutes || 5;
    const limitMs = limitMinutes * 60_000;
    const fmtClock = (ms) => {
      const totalSec = Math.max(0, Math.round(ms / 1000));
      return `${String(Math.floor(totalSec / 60)).padStart(2, '0')}:${String(totalSec % 60).padStart(2, '0')}`;
    };
    function collect(submitted) {
      const data = new FormData(form);
      const answers = Object.fromEntries(active.questions.map((q,i) => [i, data.get('q'+i) ?? '']));
      const prev = attempt();
      let timing = {};
      if (submitted) {
        const stopped = window.realFinnishPractice.stopReaderTimer?.();
        const elapsedMs = stopped && stopped.elapsedMs > 0
          ? Math.round(stopped.elapsedMs)
          : (typeof prev.elapsedMs === 'number' ? prev.elapsedMs : 0);
        timing = { elapsedMs, limitMs };
      } else if (typeof prev.elapsedMs === 'number') {
        timing = { elapsedMs: prev.elapsedMs, limitMs: prev.limitMs || limitMs };
      }
      practiceStore.save(key(), { answers, submitted, ...timing, updatedAt: new Date().toISOString() });
      if (submitted) window.realFinnishTrack?.('reading_completed', { source_mode: 'yki_reading', level: active.level || '' });
      refreshFeedback();
    }
    function refreshFeedback() {
      const current = attempt();
      active.questions.forEach((q,i) => {
        const right = String(current.answers[i]) === String(q.answer);
        const fieldset = results[i].closest('fieldset');
        results[i].hidden = !current.submitted;
        if (current.submitted) fieldset.dataset.verdict = right ? 'correct' : 'wrong';
        else delete fieldset.dataset.verdict;
        fieldset.querySelectorAll('.yki-option').forEach((option,j) => {
          option.classList.toggle('is-correct', current.submitted && right && j === q.answer);
          option.classList.toggle('is-wrong', current.submitted && !right && String(current.answers[i]) === String(j));
        });
        bindCopy(results[i].querySelector('.yki-verdict'), () => {
          if (!attempt().submitted) return '';
          return right ? copy('Correct') : copy('Incorrect. Try again.');
        });
        const explanation = results[i].querySelector('.yki-explanation');
        bindCopy(explanation, () => {
          if (!(attempt().submitted && right)) return '';
          const lang = state.language || 'en';
          const list = active.explanations?.[lang] || active.explanations?.en || [];
          const text = list[i] || q.explanation?.[lang] || q.explanation?.en || '';
          return text ? copy('Explanation: {explanation}', {explanation: text}) : '';
        });
        bindCopy(explanation, () => (active.explanations?.[state.language] ? state.language : 'en'), 'lang');
      });
      const isAllCorrect = (value) => Boolean(value?.submitted)
        && active.questions.length > 0
        && active.questions.every((q, i) => String(value.answers[i]) === String(q.answer));
      bindCopy(screen.querySelector('#ykiSubmit'), () => {
        const value = attempt();
        if (isAllCorrect(value)) return copy('Next');
        return copy(value.submitted ? 'Check answers again' : 'Check answers');
      });
      bindCopy(screen.querySelector('#ykiSummary'), () => {
        const value = attempt();
        if (!value.submitted) return '';
        const correct = active.questions.filter((q,i) => String(value.answers[i]) === String(q.answer)).length;
        const summaryKey = correct < active.questions.length
          ? '{correct} / {total} correct · {percent}%. Try the incorrect questions again.'
          : '{correct} / {total} correct · {percent}%. Review the explanations below.';
        const scoreLine = copy(summaryKey, {correct: number(correct), total: number(active.questions.length), percent: number(Math.round(correct / active.questions.length * 100))});
        if (typeof value.elapsedMs === 'number' && value.limitMs > 0) {
          const used = fmtClock(value.elapsedMs);
          const limitStr = fmtClock(value.limitMs);
          const paceLine = value.elapsedMs <= value.limitMs
            ? copy('Time: {used} / {limit} · Within YKI limit', { used, limit: limitStr })
            : copy('Time: {used} / {limit} · +{over} over YKI limit', { used, limit: limitStr, over: fmtClock(value.elapsedMs - value.limitMs) });
          return `${scoreLine} ${paceLine}`;
        }
        return scoreLine;
      });
    }
    form.onchange = () => collect(false);
    form.oninput = e => { if (e.target.matches('textarea')) collect(false); };
    form.onsubmit = e => {
      e.preventDefault();
      const current = attempt();
      const allCorrect = Boolean(current?.submitted)
        && active.questions.length > 0
        && active.questions.every((q, i) => String(current.answers[i]) === String(q.answer));
      if (allCorrect) {
        void goToNextYkiPassage(active);
        return;
      }
      collect(true);
      screen.querySelector('#ykiSummary').focus();
    };
    refreshFeedback();
    openReader({...active, text: active.text.replace(/\r\n/g, '\n'), topic: 'YKI Training'}, {
      host: screen.querySelector('#ykiReaderHost'),
      mode: 'yki',
      backLabel: 'Tasks',
      limitMinutes,
      autoStart: !saved.submitted,
      initialElapsed: saved.elapsedMs || 0,
      onBack: () => realFinnishNavigation.go('/yki/reading/' + levelSlug(active.level)),
      hideFinish: true
    });
    const externalSource = String(active.source || '').trim();
    if (externalSource && externalSource.toLowerCase() !== 'realfinnish') {
      const source = document.createElement('p'); source.className = 'muted yki-source';
      bindCopy(source, () => copy('Source: {source}', {source: externalSource}));
      screen.querySelector('.reader-page').append(source);
    }
  }

  document.addEventListener('realfinnish:identity', (event) => {
    if (event.detail?.reason === 'sign-in') return;
    active = null;
    level = null;
    window.realFinnishYkiWriting?.cleanup?.();
    screen.replaceChildren();
  });
  document.addEventListener('realfinnish:language', () => {
    if (!active) return;
    const code = state.language || 'en';
    if (active.explanations?.[code]) return;
    loadPassageTranslation(active.id, code).then(tr => {
      if (!active || !tr) return;
      active.explanations = { ...active.explanations, [code]: tr.explanations };
      window.realFinnishPractice.registerPassageGlossary?.(active.id, active.words, code, tr.meanings);
      screen.querySelectorAll('.yki-explanation').forEach((node, i) => {
        const current = attempt();
        const right = String(current.answers[i]) === String(active.questions[i]?.answer);
        if (current.submitted && right && tr.explanations?.[i]) {
          node.textContent = window.realFinnishPractice.copy('Explanation: {explanation}', {explanation: tr.explanations[i]});
          node.setAttribute('lang', code);
        }
      });
    });
  });
  window.realFinnishYki = {
    captureRoute: () => ({
      level,
      passageId: active?.id,
      writing: window.realFinnishYkiWriting?.captureRoute?.() || null
    }),
    async restoreRoute(route, saved, practice, isCurrent = () => true) {
      if (route.skill === 'writing') {
        active = null;
        level = null;
        window.realFinnishPractice.closeReader();
        if (window.realFinnishYkiWriting?.restoreRoute) {
          await window.realFinnishYkiWriting.restoreRoute(route, saved?.writing, isCurrent);
        }
        return;
      }
      window.realFinnishYkiWriting?.cleanup?.();
      if (!route.skill) {
        window.realFinnishPractice.closeReader();
        screen.replaceChildren();
        skillPicker();
        return;
      }
      level = route.level || null;
      let index;
      try {
        index = await loadIndex();
      } catch {
        if (!isCurrent()) return;
        window.realFinnishPractice.closeReader();
        html(screen, `<div class="practice-heading"><h1>YKI Training</h1><p>Couldn’t load passages right now. Check your connection and try again.</p><button class="primary-button" type="button" id="ykiRetryLoad">Try again</button></div>`);
        screen.querySelector('#ykiRetryLoad').onclick = () => realFinnishNavigation.go(route.path, { replace: true });
        return;
      }
      if (!isCurrent()) return;
      if (!level) {
        window.realFinnishPractice.closeReader();
        screen.replaceChildren();
        levelPicker(index.counts || {});
        return;
      }
      const tasks = index.levels?.[levelSlug(level)] || [];
      const summary = route.passageSlug
        ? tasks.find(p => {
            const full = realFinnishNavigation.ykiPath(p);
            return full === route.path || full.replace('/yki/reading/', '/yki/') === route.path;
          })
        : route.passageId
          ? tasks.find(p => p.id === route.passageId)
          : null;
      if (route.passageSlug && !summary) {
        window.realFinnishPractice.closeReader();
        screen.replaceChildren();
        showScreen('notFound');
        return;
      }
      if (!summary) {
        window.realFinnishPractice.closeReader();
        screen.replaceChildren();
        catalog(tasks);
        return;
      }
      let passage;
      try {
        passage = await loadPassage(summary.id, state.language);
      } catch {
        if (!isCurrent()) return;
        window.realFinnishPractice.closeReader();
        html(screen, `<div class="practice-heading"><h1>YKI Training</h1><p>Couldn’t load passages right now. Check your connection and try again.</p><button class="primary-button" type="button" id="ykiRetryLoad">Try again</button></div>`);
        screen.querySelector('#ykiRetryLoad').onclick = () => realFinnishNavigation.go(route.path, { replace: true });
        return;
      }
      if (!isCurrent()) return;
      if (!active || active.id !== passage.id) { window.realFinnishPractice.closeReader(); screen.replaceChildren(); }
      level = passage.level; active = passage; reader(); window.realFinnishPractice.restoreReader(practice);
    }
  };
  realFinnishNavigation.start();
})();
