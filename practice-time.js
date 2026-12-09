const practiceTime = (() => {
  const prefix = "practice-time:";
  const activities = {
    reading: "Reading",
    yki: "YKI Training",
    vocabulary: "Speech Vocabulary",
    speaking: "Quick Reply"
  };
  const sampleMs = 5_000;
  const checkpointMs = 30_000;

  const goalKey = "practice-daily-goal";
  const defaultGoalMinutes = 30;
  const minGoalMinutes = 5;
  const maxGoalMinutes = 720;

  function clampGoalMinutes(minutes) {
    const num = Math.round(Number(minutes));
    if (!Number.isFinite(num) || num <= 0) return defaultGoalMinutes;
    return Math.min(maxGoalMinutes, Math.max(minGoalMinutes, num));
  }

  function getDailyGoalMinutes() {
    const saved = practiceStore.get(goalKey);
    return saved == null ? defaultGoalMinutes : clampGoalMinutes(saved);
  }

  function setDailyGoalMinutes(minutes) {
    const value = clampGoalMinutes(minutes);
    practiceStore.save(goalKey, value);
    return value;
  }

  function addDaysIso(day, offset) {
    const date = new Date(day + "T00:00:00Z");
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  }

  function emptyActivities() {
    return Object.fromEntries(Object.keys(activities).map((activity) => [activity, 0]));
  }

  function summary(today, weekStart) {
    const days = Array.from({ length: 7 }, (_, idx) => ({
      day: addDaysIso(weekStart, idx),
      totalMs: 0,
      byActivity: emptyActivities()
    }));
    const dayMap = new Map(days.map((entry) => [entry.day, entry]));
    const result = {
      todayMs: 0,
      weekMs: 0,
      byActivity: emptyActivities(),
      days
    };
    function add(day, activity, durationMs) {
      if (typeof day !== "string" || day < weekStart || day > today) return;
      if (!Object.hasOwn(activities, activity) || !Number.isFinite(durationMs) || durationMs <= 0) return;
      result.weekMs += durationMs;
      result.byActivity[activity] += durationMs;
      if (day === today) result.todayMs += durationMs;
      const bucket = dayMap.get(day);
      if (bucket) {
        bucket.totalMs += durationMs;
        bucket.byActivity[activity] += durationMs;
      }
    }
    for (const [, entry] of practiceStore.entries(prefix)) {
      add(entry.day, entry.activity, entry.durationMs);
    }
    for (const [, session] of practiceStore.entries("session:")) {
      if (session.mode === "reading" && !session.practiceTimeTracked) {
        add(session.day, "reading", session.durationMs);
      }
    }
    return result;
  }

  function start({ getActivity, dayOf }) {
    let active = null;
    let segment = null;
    let lastInput = performance.now();
    let pagePresent = true;
    let requestingLock = false;
    let releaseLock = null;
    let locksAvailable = Boolean(navigator.locks);

    function save() {
      if (!segment || segment.durationMs <= segment.savedMs) return;
      const { id, day, activity, durationMs } = segment;
      segment.savedMs = durationMs;
      practiceStore.save(prefix + id, { day, activity, durationMs: Math.round(durationMs) });
    }

    function sample(now, wallTime) {
      if (!active) return;
      const end = Math.min(now, active.idleAt);
      const duration = end - active.at;
      // Discard long gaps where the page could not run, such as device sleep.
      if (duration > 0 && now - active.at <= sampleMs * 3) {
        const day = dayOf(new Date(wallTime - (now - end) - 1));
        if (!segment || segment.day !== day || segment.activity !== active.activity) {
          save();
          segment = { id: crypto.randomUUID(), day, activity: active.activity, durationMs: 0, savedMs: 0 };
        }
        segment.durationMs += duration;
        if (segment.durationMs - segment.savedMs >= checkpointMs) save();
      }
      active.at = now;
    }

    function finish() {
      active = null;
      save();
      segment = null;
      const release = releaseLock;
      releaseLock = null;
      release?.();
    }

    function update(input = false) {
      const now = performance.now();
      sample(now, Date.now());
      const activity = pagePresent && !document.hidden && document.hasFocus() &&
        !document.querySelector("dialog[open]") ? getActivity() : null;
      if (input || (activity && active && activity !== active.activity)) lastInput = now;
      const idleMs = activity === "reading" || activity === "yki" ? 5 * 60_000 : 60_000;
      const idleAt = lastInput + idleMs;
      if (!activity || now >= idleAt) {
        finish();
        return;
      }
      if (locksAvailable && !releaseLock) {
        if (requestingLock) return;
        requestingLock = true;
        navigator.locks.request("realfinnish-practice-time", { ifAvailable: true }, (lock) => {
          if (!lock) return;
          return new Promise((resolve) => {
            releaseLock = resolve;
            update();
          });
        }).catch(() => {
          locksAvailable = false;
          update();
        }).finally(() => { requestingLock = false; });
        return;
      }
      if (active && active.activity !== activity) {
        save();
        segment = null;
      }
      active = { activity, at: now, idleAt };
    }

    for (const event of ["pointerdown", "keydown", "input", "wheel", "touchmove"]) {
      document.addEventListener(event, (event) => {
        if (event.isTrusted) update(true);
      }, { passive: true });
    }
    document.addEventListener("realfinnish:route", () => update(true));
    document.addEventListener("visibilitychange", () => update(!document.hidden));
    document.addEventListener("realfinnish:before-identity", () => {
      sample(performance.now(), Date.now());
      finish();
    });
    window.addEventListener("focus", () => update(true));
    window.addEventListener("blur", () => update());
    window.addEventListener("pagehide", () => {
      pagePresent = false;
      update();
    });
    window.addEventListener("pageshow", () => {
      pagePresent = true;
      update(true);
    });
    setInterval(update, sampleMs);
  }

  return { activities, summary, getDailyGoalMinutes, setDailyGoalMinutes, start };
})();
