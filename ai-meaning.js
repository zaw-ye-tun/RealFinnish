const realFinnishAI = (() => {
  const STORAGE_KEY = "realfinnish.ai.byok";
  const PROVIDERS = {
    openrouter: {
      name: "OpenRouter",
      defaultModel: "google/gemini-2.5-flash-lite",
      models: [
        { value: "", label: "Recommended · google/gemini-2.5-flash-lite" },
        { value: "meta-llama/llama-3.3-70b-instruct:free", label: "Llama 3.3 70B (Free)" },
        { value: "google/gemma-3-27b-it:free", label: "Gemma 3 27B (Free)" },
        { value: "openai/gpt-4o-mini", label: "GPT-4o mini" },
        { value: "anthropic/claude-3.5-haiku", label: "Claude 3.5 Haiku" }
      ],
      endpoint: "https://openrouter.ai/api/v1/chat/completions",
      keyPlaceholder: "sk-or-v1-..."
    },
    gemini: {
      name: "Google Gemini",
      defaultModel: "gemini-2.5-flash-lite",
      models: [
        { value: "", label: "Recommended · gemini-2.5-flash-lite" },
        { value: "gemini-2.5-flash", label: "gemini-2.5-flash" },
        { value: "gemini-2.0-flash", label: "gemini-2.0-flash" }
      ],
      keyPlaceholder: "AIza... or AQ...."
    },
    openai: {
      name: "OpenAI",
      defaultModel: "gpt-4o-mini",
      models: [
        { value: "", label: "Recommended · gpt-4o-mini" },
        { value: "gpt-4.1-mini", label: "gpt-4.1-mini" },
        { value: "gpt-4.1-nano", label: "gpt-4.1-nano" }
      ],
      endpoint: "https://api.openai.com/v1/chat/completions",
      keyPlaceholder: "sk-..."
    },
    anthropic: {
      name: "Anthropic Claude",
      defaultModel: "claude-3-5-haiku-latest",
      models: [
        { value: "", label: "Recommended · claude-3-5-haiku-latest" },
        { value: "claude-sonnet-4-0", label: "claude-sonnet-4-0" }
      ],
      endpoint: "https://api.anthropic.com/v1/messages",
      keyPlaceholder: "sk-ant-..."
    },
    custom: {
      name: "Custom OpenAI-compatible",
      defaultModel: "deepseek-chat",
      models: [],
      defaultBaseUrl: "https://api.deepseek.com/v1",
      keyPlaceholder: "API key"
    }
  };

  const SYSTEM_PROMPT = [
    "You are a concise Finnish language dictionary assistant.",
    "Given a Finnish word or short phrase and its original Finnish sentence,",
    "return ONLY valid JSON with these exact string keys:",
    '{"lemma":"Finnish base/dictionary form","en":"short natural English meaning in this context","my":"short natural Burmese (Myanmar) meaning in this context"}',
    "Keep each meaning brief (2 to 8 words). Do not include markdown fences or extra text."
  ].join(" ");

  function getConfig() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (!raw || typeof raw !== "object") return null;
      const provider = PROVIDERS[raw.provider] ? raw.provider : "openrouter";
      return {
        provider,
        apiKey: String(raw.apiKey || "").trim(),
        model: String(raw.model || "").trim(),
        baseUrl: String(raw.baseUrl || "").trim()
      };
    } catch {
      return null;
    }
  }

  function saveConfig(config) {
    const provider = PROVIDERS[config?.provider] ? config.provider : "openrouter";
    const cleaned = {
      provider,
      apiKey: String(config?.apiKey || "").trim(),
      model: String(config?.model || "").trim(),
      baseUrl: String(config?.baseUrl || "").trim()
    };
    if (!cleaned.apiKey) {
      clearConfig();
      return null;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));
    document.dispatchEvent(new Event("realfinnish:ai-config"));
    return cleaned;
  }

  function clearConfig() {
    localStorage.removeItem(STORAGE_KEY);
    document.dispatchEvent(new Event("realfinnish:ai-config"));
  }

  function hasByok() {
    return Boolean(getConfig()?.apiKey);
  }

  function backendEndpoint() {
    const cfg = window.realFinnishFirebaseConfig;
    if (!cfg) return null;
    if (cfg.aiEndpoint) return cfg.aiEndpoint;
    if (cfg.projectId) return `https://europe-north1-${cfg.projectId}.cloudfunctions.net/translateWord`;
    return null;
  }

  function writingEndpoint() {
    const cfg = window.realFinnishFirebaseConfig;
    if (!cfg) return null;
    if (cfg.writingEndpoint) return cfg.writingEndpoint;
    if (cfg.projectId) return `https://europe-north1-${cfg.projectId}.cloudfunctions.net/checkWriting`;
    return null;
  }

  function extractJson(text) {
    const trimmed = String(text || "").trim();
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = fenced ? fenced[1].trim() : trimmed;
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    return JSON.parse(start >= 0 && end > start ? candidate.slice(start, end + 1) : candidate);
  }

  function parseJsonPayload(text) {
    const data = extractJson(text);
    const en = String(data.en || data.meaning || "").trim();
    const my = String(data.my || "").trim();
    const lemma = String(data.lemma || "").trim();
    if (!en && !my) throw new Error("Empty translation response.");
    return { lemma, en, my };
  }

  function parseWritingPayload(text) {
    const data = extractJson(text);
    const scores = data.scores && typeof data.scores === "object" ? data.scores : {};
    const corrections = Array.isArray(data.corrections)
      ? data.corrections
        .map((c) => ({
          original: String(c?.original || "").trim(),
          corrected: String(c?.corrected || "").trim(),
          reason: String(c?.reason || "").trim()
        }))
        .filter((c) => c.original || c.corrected || c.reason)
        .slice(0, 8)
      : [];
    const suggestions = Array.isArray(data.suggestions)
      ? data.suggestions.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 5)
      : [];
    const parsed = {
      levelFit: String(data.levelFit || "").trim(),
      passedLevel: Boolean(data.passedLevel),
      scores: {
        taskCompletion: String(scores.taskCompletion || "").trim(),
        vocabulary: String(scores.vocabulary || "").trim(),
        grammar: String(scores.grammar || "").trim(),
        registerAndFlow: String(scores.registerAndFlow || "").trim()
      },
      corrections,
      suggestions,
      improvedVersion: String(data.improvedVersion || "").trim()
    };
    if (!parsed.levelFit && !parsed.improvedVersion) throw new Error("Empty writing evaluation.");
    return parsed;
  }

  function userPrompt(term, sentence) {
    return sentence
      ? `Finnish word/phrase: "${term}"\nSentence: "${sentence}"`
      : `Finnish word/phrase: "${term}"`;
  }

  function buildWritingPrompts(payload) {
    const isMy = String(payload.responseLanguage || "en").toLowerCase() === "my";
    const level = payload.level || "Perustaso";
    const systemPrompt = [
      "You are an experienced Finnish YKI writing examiner and encouraging language tutor.",
      `Evaluate the learner's Finnish writing response honestly against official YKI ${level} standards (A1-A2 for Perustaso, B1-B2 for Keskitaso, C1-C2 for Ylin taso).`,
      isMy
        ? "Write levelFit, all scores fields, corrections[].reason, and suggestions[] in warm, clear, natural Unicode Burmese (Myanmar), using natural polite endings (e.g. ...ပါတယ် / ...ပါသည်)."
        : "Write levelFit, all scores fields, corrections[].reason, and suggestions[] in clear, concise, encouraging English.",
      isMy
        ? "Strict Burmese linguistic terminology: use 'ဝိဘတ်' for grammatical case (NEVER 'ကိစ္စရပ်'), 'ပေါင်းစပ်စကားလုံး' for compound words, and standard Finnish case names ('elatiivi', 'genetiivi', 'akkusatiivi', 'partitiivi' — NEVER 'elaatti'). Never describe everyday emails/complaints as academic ('ပညာရပ်ဆိုင်ရာ')."
        : "Use accurate Finnish grammatical terms.",
      "Finnish greeting pragmatics: in landlord/semi-formal emails never invent 'Hei vuokranantajani'; recommend 'Hei,' or 'Hei [nimi],'.",
      "Only cite actual errors from the learner text (2 to 6 key corrections). Return ONLY valid JSON with keys: levelFit (string), passedLevel (boolean), scores ({taskCompletion, vocabulary, grammar, registerAndFlow}), corrections ([{original, corrected, reason}]), suggestions ([string]), improvedVersion (string)."
    ].join(" ");
    const bullets = Array.isArray(payload.bulletsFi) && payload.bulletsFi.length
      ? `Required bullet points:\n- ${payload.bulletsFi.join("\n- ")}`
      : "";
    const rubric = Array.isArray(payload.rubricFocus) && payload.rubricFocus.length
      ? `Exam focus:\n- ${payload.rubricFocus.join("\n- ")}`
      : "";
    const userMessage = [
      `YKI Level: ${level}`,
      `Task Title (FI): ${payload.titleFi || ""}`,
      `Target word count: ${payload.minWords || 30}-${payload.maxWords || 60} words (learner wrote ${payload.wordCount || 0} words)`,
      `Task Prompt (FI): ${payload.promptFi || ""}`,
      bullets,
      rubric,
      `\nLearner's Finnish text:\n"""\n${payload.text || ""}\n"""`
    ].filter(Boolean).join("\n");
    return { systemPrompt, userMessage };
  }

  async function callByokText(config, systemPrompt, userMessage, { maxTokens = 180, temperature = 0.1 } = {}) {
    const meta = PROVIDERS[config.provider] || PROVIDERS.openrouter;
    const model = config.model || meta.defaultModel;

    if (config.provider === "gemini") {
      const cleanKey = String(config.apiKey || "").trim();
      const baseUrl = cleanKey.startsWith("AQ.")
        ? `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(model)}:generateContent`
        : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const url = `${baseUrl}?key=${encodeURIComponent(cleanKey)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userMessage }] }],
          generationConfig: { responseMimeType: "application/json", temperature, maxOutputTokens: maxTokens }
        })
      });
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        const err = new Error(body || `Gemini error (${res.status})`);
        err.code = res.status === 401 || res.status === 403 ? "invalid_key" : "provider_error";
        throw err;
      }
      const data = await res.json();
      const parts = data.candidates?.[0]?.content?.parts || [];
      const text = parts.filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text).join("\n")
        || parts.map((p) => p.text || "").join("\n");
      return { text, provider: "gemini" };
    }

    if (config.provider === "anthropic") {
      const res = await fetch(meta.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": config.apiKey,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true"
        },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          temperature,
          system: systemPrompt,
          messages: [{ role: "user", content: userMessage }]
        })
      });
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        const err = new Error(body || `Claude error (${res.status})`);
        err.code = res.status === 401 || res.status === 403 ? "invalid_key" : "provider_error";
        throw err;
      }
      const data = await res.json();
      return { text: data.content?.[0]?.text || "", provider: "anthropic" };
    }

    let endpoint = meta.endpoint;
    if (config.provider === "custom") {
      const base = (config.baseUrl || meta.defaultBaseUrl).replace(/\/+$/, "");
      endpoint = base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;
    }
    const headers = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`
    };
    if (config.provider === "openrouter") {
      headers["HTTP-Referer"] = location.origin;
      headers["X-Title"] = "RealFinnish";
    }
    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        temperature,
        max_tokens: maxTokens,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userMessage }
        ]
      })
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      const err = new Error(body || `Provider error (${res.status})`);
      err.code = res.status === 401 || res.status === 403 ? "invalid_key" : "provider_error";
      throw err;
    }
    const data = await res.json();
    return { text: data.choices?.[0]?.message?.content || "", provider: config.provider };
  }

  async function callByok(config, term, sentence) {
    const { text, provider } = await callByokText(config, SYSTEM_PROMPT, userPrompt(term, sentence), {
      maxTokens: 220,
      temperature: 0.1
    });
    return { ...parseJsonPayload(text), source: "byok", provider };
  }

  async function callByokWriting(config, payload) {
    const { systemPrompt, userMessage } = buildWritingPrompts(payload);
    const { text, provider } = await callByokText(config, systemPrompt, userMessage, {
      maxTokens: 1600,
      temperature: 0.2
    });
    return { ...parseWritingPayload(text), source: "byok", provider };
  }

  async function callCloud(term, sentence) {
    const endpoint = backendEndpoint();
    if (!endpoint) {
      const err = new Error("Cloud AI is not connected yet.");
      err.code = "setup_required";
      throw err;
    }
    const token = await practiceStore.getIdToken();
    if (!token) {
      const err = new Error("Sign in with Google to use free daily AI lookups.");
      err.code = "auth_required";
      throw err;
    }
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ term, sentence })
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 429) {
      const err = new Error(data.error || "Daily free AI limit reached.");
      err.code = "quota_exceeded";
      err.limit = data.limit || 20;
      err.remaining = 0;
      throw err;
    }
    if (!res.ok) {
      const err = new Error(data.error || `AI service error (${res.status})`);
      err.code = res.status === 401 ? "auth_required" : "provider_error";
      throw err;
    }
    return {
      lemma: String(data.lemma || "").trim(),
      en: String(data.en || "").trim(),
      my: String(data.my || "").trim(),
      cached: Boolean(data.cached),
      remaining: typeof data.remaining === "number" ? data.remaining : null,
      source: "cloud"
    };
  }

  async function callCloudWriting(payload) {
    const endpoint = writingEndpoint();
    if (!endpoint) {
      const err = new Error("Cloud AI is not connected yet.");
      err.code = "setup_required";
      throw err;
    }
    const token = await practiceStore.getIdToken();
    if (!token) {
      const err = new Error("Sign in with Google to receive AI writing feedback.");
      err.code = "auth_required";
      throw err;
    }
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 429) {
      const err = new Error(data.error || "Daily free AI writing review limit reached.");
      err.code = "quota_exceeded";
      err.limit = data.limit || 3;
      err.remaining = 0;
      err.scope = "writing";
      throw err;
    }
    if (!res.ok) {
      const err = new Error(data.error || `AI service error (${res.status})`);
      err.code = res.status === 401 ? "auth_required" : "provider_error";
      throw err;
    }
    return {
      ...data,
      cached: Boolean(data.cached),
      remaining: typeof data.remaining === "number" ? data.remaining : null,
      source: "cloud"
    };
  }

  async function lookup({ term, sentence = "" }) {
    if (!navigator.onLine) {
      const err = new Error("Offline");
      err.code = "offline";
      throw err;
    }
    const config = getConfig();
    if (config?.apiKey) return callByok(config, term, sentence);
    return callCloud(term, sentence);
  }

  async function checkWriting(payload) {
    if (!navigator.onLine) {
      const err = new Error("Offline");
      err.code = "offline";
      throw err;
    }
    const config = getConfig();
    if (config?.apiKey) return callByokWriting(config, payload);
    return callCloudWriting(payload);
  }

  return {
    PROVIDERS,
    getConfig,
    saveConfig,
    clearConfig,
    hasByok,
    backendEndpoint,
    writingEndpoint,
    lookup,
    checkWriting
  };
})();
