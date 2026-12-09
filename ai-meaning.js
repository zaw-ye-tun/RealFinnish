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
      keyPlaceholder: "AIza..."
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

  function parseJsonPayload(text) {
    const trimmed = String(text || "").trim();
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = fenced ? fenced[1].trim() : trimmed;
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    const jsonText = start >= 0 && end > start ? candidate.slice(start, end + 1) : candidate;
    const data = JSON.parse(jsonText);
    const en = String(data.en || data.meaning || "").trim();
    const my = String(data.my || "").trim();
    const lemma = String(data.lemma || "").trim();
    if (!en && !my) throw new Error("Empty translation response.");
    return { lemma, en, my };
  }

  function userPrompt(term, sentence) {
    return sentence
      ? `Finnish word/phrase: "${term}"\nSentence: "${sentence}"`
      : `Finnish word/phrase: "${term}"`;
  }

  async function callByok(config, term, sentence) {
    const meta = PROVIDERS[config.provider] || PROVIDERS.openrouter;
    const model = config.model || meta.defaultModel;
    const prompt = userPrompt(term, sentence);

    if (config.provider === "gemini") {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.1 }
        })
      });
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        const err = new Error(body || `Gemini error (${res.status})`);
        err.code = res.status === 401 || res.status === 403 ? "invalid_key" : "provider_error";
        throw err;
      }
      const data = await res.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
      return { ...parseJsonPayload(text), source: "byok", provider: "gemini" };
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
          max_tokens: 180,
          temperature: 0.1,
          system: SYSTEM_PROMPT,
          messages: [{ role: "user", content: prompt }]
        })
      });
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        const err = new Error(body || `Claude error (${res.status})`);
        err.code = res.status === 401 || res.status === 403 ? "invalid_key" : "provider_error";
        throw err;
      }
      const data = await res.json();
      const text = data.content?.[0]?.text || "";
      return { ...parseJsonPayload(text), source: "byok", provider: "anthropic" };
    }

    // OpenRouter, OpenAI, and Custom OpenAI-compatible endpoints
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
        temperature: 0.1,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: prompt }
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
    const text = data.choices?.[0]?.message?.content || "";
    return { ...parseJsonPayload(text), source: "byok", provider: config.provider };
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

  return { PROVIDERS, getConfig, saveConfig, clearConfig, hasByok, backendEndpoint, lookup };
})();
