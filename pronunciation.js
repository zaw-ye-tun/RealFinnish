const realFinnishSpeech = (() => {
  const audio = new Audio();
  audio.preload = "auto";

  let activeButton = null;
  let lastNormalizedText = "";
  let lastSlow = false;
  let playSerial = 0;

  function endpoint() {
    const cfg = window.realFinnishFirebaseConfig;
    if (!cfg) return null;
    if (cfg.ttsEndpoint) return cfg.ttsEndpoint;
    if (cfg.projectId) return `https://europe-north1-${cfg.projectId}.cloudfunctions.net/pronounceWord`;
    return null;
  }

  function normalizeText(raw) {
    return String(raw || "").replace(/\s+/g, " ").trim();
  }

  function clearActiveButton(btn = activeButton) {
    if (!btn) return;
    btn.classList.remove("is-loading", "is-playing");
    btn.setAttribute("aria-pressed", "false");
    if (btn === activeButton) activeButton = null;
  }

  function stop() {
    playSerial++;
    try {
      audio.pause();
      audio.currentTime = 0;
    } catch {
      // Ignore media reset errors when no source is loaded.
    }
    audio.onloadedmetadata = null;
    audio.onplaying = null;
    audio.onended = null;
    audio.onerror = null;
    if (window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore speech synthesis cancel errors.
      }
    }
    clearActiveButton();
  }

  function applyPlaybackRate(slow) {
    const rate = slow ? 0.7 : 1.0;
    audio.preservesPitch = true;
    audio.mozPreservesPitch = true;
    audio.webkitPreservesPitch = true;
    audio.playbackRate = rate;
  }

  function speakWithWebSpeech(text, slow, button, serial) {
    if (serial !== playSerial) return;
    const synth = window.speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance === "undefined") {
      clearActiveButton(button);
      return;
    }
    const voices = synth.getVoices?.() || [];
    const fiVoice = voices.find((voice) => /^fi\b/i.test(voice.lang));
    if (!fiVoice) {
      clearActiveButton(button);
      return;
    }
    try {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "fi-FI";
      utterance.voice = fiVoice;
      utterance.rate = slow ? 0.7 : 1.0;
      utterance.onstart = () => {
        if (serial !== playSerial) return;
        button?.classList.remove("is-loading");
        button?.classList.add("is-playing");
      };
      utterance.onend = () => {
        if (serial !== playSerial) return;
        clearActiveButton(button);
      };
      utterance.onerror = () => {
        if (serial !== playSerial) return;
        clearActiveButton(button);
      };
      synth.speak(utterance);
    } catch {
      clearActiveButton(button);
    }
  }

  function speak(rawText, button = null) {
    const text = normalizeText(rawText);
    if (!text) return;

    const norm = text.normalize("NFC").toLocaleLowerCase("fi");
    const slow = norm === lastNormalizedText ? !lastSlow : false;
    lastNormalizedText = norm;
    lastSlow = slow;
    window.realFinnishTrack?.("pronounce_word", { speed: slow ? "slow" : "normal" });

    stop();
    const serial = playSerial;
    activeButton = button;
    if (button) {
      button.dataset.speed = slow ? "slow" : "normal";
      button.classList.add("is-loading");
      button.classList.remove("is-playing");
      button.setAttribute("aria-pressed", "true");
    }

    const urlBase = endpoint();
    if (!navigator.onLine || !urlBase) {
      speakWithWebSpeech(text, slow, button, serial);
      return;
    }

    const url = `${urlBase}${urlBase.includes("?") ? "&" : "?"}text=${encodeURIComponent(text)}`;
    let fellBack = false;
    const fallback = () => {
      if (fellBack || serial !== playSerial) return;
      fellBack = true;
      audio.onloadedmetadata = null;
      audio.onplaying = null;
      audio.onended = null;
      audio.onerror = null;
      speakWithWebSpeech(text, slow, button, serial);
    };

    audio.onloadedmetadata = () => {
      if (serial !== playSerial) return;
      applyPlaybackRate(slow);
    };
    audio.onplaying = () => {
      if (serial !== playSerial) return;
      applyPlaybackRate(slow);
      button?.classList.remove("is-loading");
      button?.classList.add("is-playing");
    };
    audio.onended = () => {
      if (serial !== playSerial) return;
      clearActiveButton(button);
    };
    audio.onerror = fallback;

    audio.src = url;
    applyPlaybackRate(slow);
    try {
      const promise = audio.play();
      if (promise && typeof promise.catch === "function") {
        promise.catch((err) => {
          if (serial !== playSerial) return;
          if (err?.name === "AbortError") return;
          fallback();
        });
      }
    } catch {
      fallback();
    }
  }

  function createButton(rawText, { copy, bindCopy } = {}) {
    const text = normalizeText(rawText);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "speak-button";
    btn.dataset.speed = "normal";
    btn.setAttribute("aria-pressed", "false");
    const labelText = () => (copy ? copy("Listen to {word}", { word: text }) : `Listen to ${text}`);
    const titleText = () => (copy ? copy("Tap again for slow speed") : "Tap again for slow speed");
    if (bindCopy) {
      bindCopy(btn, labelText, "aria-label");
      bindCopy(btn, titleText, "title");
    } else {
      btn.setAttribute("aria-label", labelText());
      btn.title = titleText();
    }
    btn.innerHTML = `<svg class="speak-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path class="speak-body" d="M4.5 9.25h3.6l4.65-3.8c.52-.42 1.25-.05 1.25.62v11.86c0 .67-.73 1.04-1.25.62l-4.65-3.8H4.5A1.5 1.5 0 0 1 3 13.25v-2.5a1.5 1.5 0 0 1 1.5-1.5Z" fill="currentColor"/>
      <path class="speak-wave speak-wave-1" d="M16.2 9.4a3.6 3.6 0 0 1 0 5.2" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
      <path class="speak-wave speak-wave-2" d="M18.6 7.1a6.9 6.9 0 0 1 0 9.8" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
      <path class="speak-wave speak-wave-3" d="M21 4.9a10 10 0 0 1 0 14.2" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
    </svg><span class="speak-speed-badge" aria-hidden="true">0.7×</span>`;
    btn.addEventListener("click", (event) => {
      event.stopPropagation();
      speak(text, btn);
    });
    return btn;
  }

  document.addEventListener("realfinnish:route", stop);

  return { speak, stop, createButton, endpoint };
})();

window.realFinnishSpeech = realFinnishSpeech;
