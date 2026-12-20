const crypto = require("node:crypto");
const admin = require("firebase-admin");
const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");

admin.initializeApp();
const db = admin.firestore();

const GEMINI_API_KEY = defineSecret("GEMINI_API_KEY");
const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash-lite";
const DAILY_USER_LIMIT = Number(process.env.DAILY_USER_LIMIT || 20);
const DAILY_GLOBAL_LIMIT = Number(process.env.DAILY_GLOBAL_LIMIT || 2000);
const WRITING_LIGHT_MODEL = process.env.WRITING_LIGHT_MODEL || "gemini-2.5-flash-lite";
const WRITING_SMART_MODEL = process.env.WRITING_SMART_MODEL || "gemini-2.5-flash";
const WRITING_DAILY_USER_LIMIT = Number(process.env.WRITING_DAILY_USER_LIMIT || 3);
const WRITING_MONTHLY_GLOBAL_LIMIT = Number(process.env.WRITING_MONTHLY_GLOBAL_LIMIT || 4000);
const WRITING_MAX_CHARS = {
  Perustaso: 1200,
  Keskitaso: 2200,
  "Ylin taso": 3600
};

const SYSTEM_PROMPT = [
  "You are a concise Finnish language dictionary assistant.",
  "Given a Finnish word or short phrase and its original Finnish sentence,",
  "return ONLY valid JSON with these exact string keys:",
  '{"lemma":"Finnish base/dictionary form","en":"short natural English meaning in this context","my":"short natural Burmese (Myanmar) meaning in this context"}',
  "Keep each meaning brief (2 to 8 words). Do not include markdown fences or extra text."
].join(" ");

function normalize(value, maxLen) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function cacheKey(term, sentence) {
  const input = `${term.toLocaleLowerCase("fi")}|${sentence.toLocaleLowerCase("fi")}`;
  return crypto.createHash("sha256").update(input).digest("hex").slice(0, 32);
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

function parseJson(text) {
  const trimmed = String(text || "").trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  const data = JSON.parse(start >= 0 && end > start ? candidate.slice(start, end + 1) : candidate);
  return {
    lemma: normalize(data.lemma, 120),
    en: normalize(data.en, 240),
    my: normalize(data.my, 240)
  };
}

async function refundQuota(userQuotaRef, aggregateQuotaRef) {
  try {
    await db.runTransaction(async (tx) => {
      const [userSnap, aggSnap] = await Promise.all([tx.get(userQuotaRef), tx.get(aggregateQuotaRef)]);
      if (userSnap.exists) {
        const prevUser = Number(userSnap.data().count || 0);
        if (prevUser > 0) tx.set(userQuotaRef, { count: prevUser - 1, updatedAt: Date.now() }, { merge: true });
      }
      if (aggSnap.exists) {
        const prevAgg = Number(aggSnap.data().count || 0);
        if (prevAgg > 0) tx.set(aggregateQuotaRef, { count: prevAgg - 1, updatedAt: Date.now() }, { merge: true });
      }
    });
  } catch (refundErr) {
    console.error("Failed to refund AI quota:", refundErr);
  }
}

function geminiRequest(apiKey, modelName) {
  const cleanKey = String(apiKey || "").trim();
  const isVertexExpress = cleanKey.startsWith("AQ.");
  const url = isVertexExpress
    ? `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(modelName)}:generateContent`
    : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
  const headers = isVertexExpress
    ? { "Content-Type": "application/json", "x-goog-api-key": cleanKey }
    : { "Content-Type": "application/json" };
  return { url, headers };
}

async function callGemini(apiKey, term, sentence) {
  const prompt = sentence
    ? `Finnish word/phrase: "${term}"\nSentence: "${sentence}"`
    : `Finnish word/phrase: "${term}"`;
  const { url, headers } = geminiRequest(apiKey, MODEL);
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: "application/json", temperature: 0.1 }
    })
  });
  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    throw new Error(`Gemini HTTP ${res.status}: ${errBody.slice(0, 300)}`);
  }
  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
  const parsed = parseJson(text);
  if (!parsed.en && !parsed.my) throw new Error("Empty Gemini translation");
  return parsed;
}

function monthUtc() {
  return new Date().toISOString().slice(0, 7);
}

function writingCacheKey(taskId, level, responseLanguage, text) {
  const input = `${taskId}|${level}|${responseLanguage}|${text.toLocaleLowerCase("fi")}`;
  return crypto.createHash("sha256").update(input).digest("hex").slice(0, 32);
}

function buildWritingSystemPrompt(level, responseLanguage) {
  const isMy = responseLanguage === "my";
  return [
    "You are an experienced Finnish YKI writing examiner and encouraging language tutor.",
    `Evaluate the learner's Finnish writing response honestly against official YKI ${level} standards (A1-A2 for Perustaso, B1-B2 for Keskitaso, C1-C2 for Ylin taso).`,
    isMy
      ? "Write levelFit, all scores fields, corrections[].reason, and suggestions[] in warm, clear, natural Unicode Burmese (Myanmar), using natural polite endings (e.g. ...ပါတယ် / ...ပါသည်). Quote Finnish examples/fixes cleanly inside single quotes."
      : "Write levelFit, all scores fields, corrections[].reason, and suggestions[] in clear, concise, encouraging English. Quote Finnish examples/fixes cleanly.",
    isMy
      ? "Strict Burmese linguistic terminology rules: use 'ဝိဘတ်' for grammatical case (NEVER 'ကိစ္စရပ်'), 'ပေါင်းစပ်စကားလုံး' for compound words, and standard Finnish case names ('elatiivi', 'genetiivi', 'akkusatiivi', 'partitiivi', 'inessiivi', 'adessiivi', 'essiivi' — NEVER 'elaatti'). Never describe everyday emails/complaints as academic ('ပညာရပ်ဆိုင်ရာ')."
      : "Use accurate Finnish grammatical terms (genetiivi, partitiivi, elatiivi, akkusatiivi, yhdyssanat, register).",
    "Finnish greeting pragmatics: in semi-formal/landlord emails, never invent possessive titles like 'Hei vuokranantajani'; recommend 'Hei,' or 'Hei [nimi],'.",
    "Only cite mistakes that actually appear in the learner's text. Check word count against the target range honestly. Keep corrections to the 2 to 6 highest-impact edits.",
    "Return ONLY valid JSON matching this exact schema (no markdown fences):",
    JSON.stringify({
      levelFit: "Overall level fit and word-count assessment",
      passedLevel: true,
      scores: {
        taskCompletion: "Coverage of prompt points and length",
        vocabulary: "Vocabulary choice and Finnish compounds",
        grammar: "Case endings, tenses, object case, and verb forms",
        registerAndFlow: "Appropriateness of tone/greeting and cohesion"
      },
      corrections: [
        {
          original: "exact short phrase from learner text",
          corrected: "natural Finnish correction",
          reason: "clear reason and rule explanation"
        }
      ],
      suggestions: ["Concrete next-step tip 1", "Concrete next-step tip 2"],
      improvedVersion: "Natural corrected Finnish version preserving the learner's own ideas at the target YKI level"
    })
  ].join(" ");
}

function parseWritingJson(text) {
  const trimmed = String(text || "").trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  const data = JSON.parse(start >= 0 && end > start ? candidate.slice(start, end + 1) : candidate);
  const rawScores = data.scores && typeof data.scores === "object" ? data.scores : {};
  const corrections = Array.isArray(data.corrections)
    ? data.corrections
      .map((item) => ({
        original: normalize(item?.original, 240),
        corrected: normalize(item?.corrected, 240),
        reason: normalize(item?.reason, 500)
      }))
      .filter((item) => item.original || item.corrected || item.reason)
      .slice(0, 8)
    : [];
  const suggestions = Array.isArray(data.suggestions)
    ? data.suggestions.map((s) => normalize(s, 360)).filter(Boolean).slice(0, 5)
    : [];
  return {
    levelFit: normalize(data.levelFit, 400),
    passedLevel: Boolean(data.passedLevel),
    scores: {
      taskCompletion: normalize(rawScores.taskCompletion, 480),
      vocabulary: normalize(rawScores.vocabulary, 480),
      grammar: normalize(rawScores.grammar, 480),
      registerAndFlow: normalize(rawScores.registerAndFlow, 480)
    },
    corrections,
    suggestions,
    improvedVersion: String(data.improvedVersion || "").replace(/\r\n/g, "\n").trim().slice(0, 4200)
  };
}

async function callWritingGemini(apiKey, payload) {
  const isLight = payload.level === "Perustaso";
  const modelName = isLight ? WRITING_LIGHT_MODEL : WRITING_SMART_MODEL;
  const thinkingBudget = isLight ? 256 : 512;
  const promptLines = [
    `YKI Level: ${payload.level}`,
    `Task Title (FI): ${payload.titleFi}`,
    `Target word count: ${payload.minWords}-${payload.maxWords} words (learner wrote ${payload.wordCount} words)`,
    `Task Prompt (FI): ${payload.promptFi}`,
    payload.bulletsFi.length ? `Required bullet points:\n- ${payload.bulletsFi.join("\n- ")}` : "",
    payload.rubricFocus.length ? `Exam focus:\n- ${payload.rubricFocus.join("\n- ")}` : "",
    `\nLearner's Finnish text:\n"""\n${payload.text}\n"""`
  ].filter(Boolean).join("\n");

  const { url, headers } = geminiRequest(apiKey, modelName);
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: buildWritingSystemPrompt(payload.level, payload.responseLanguage) }] },
      contents: [{ role: "user", parts: [{ text: promptLines }] }],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.2,
        maxOutputTokens: 1600,
        thinkingConfig: { thinkingBudget }
      }
    })
  });
  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    throw new Error(`Gemini Writing HTTP ${res.status}: ${errBody.slice(0, 300)}`);
  }
  const data = await res.json();
  const parts = data.candidates?.[0]?.content?.parts || [];
  const text = parts.filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text).join("\n")
    || parts.map((p) => p.text || "").join("\n");
  const parsed = parseWritingJson(text);
  if (!parsed.levelFit && !parsed.improvedVersion) throw new Error("Empty Gemini writing evaluation");
  return { ...parsed, model: modelName };
}

exports.translateWord = onRequest(
  { region: "europe-north1", cors: true, maxInstances: 10, secrets: [GEMINI_API_KEY] },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({ error: "Method not allowed" });
      return;
    }

    const authHeader = req.get("Authorization") || "";
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      res.status(401).json({ error: "Sign in with Google to use AI meanings." });
      return;
    }

    let uid;
    try {
      const decoded = await admin.auth().verifyIdToken(match[1]);
      uid = decoded.uid;
    } catch {
      res.status(401).json({ error: "Invalid authentication token." });
      return;
    }

    const term = normalize(req.body?.term, 120);
    const sentence = normalize(req.body?.sentence, 500);
    if (!term) {
      res.status(400).json({ error: "Missing Finnish term." });
      return;
    }

    // 1. Check shared dictionary cache first (free, does not count against daily quota).
    const key = cacheKey(term, sentence);
    const cacheRef = db.collection("dictionary").doc(key);
    const cachedSnap = await cacheRef.get();
    if (cachedSnap.exists) {
      const data = cachedSnap.data();
      res.json({ lemma: data.lemma || "", en: data.en || "", my: data.my || "", cached: true });
      return;
    }

    // 2. Enforce per-user daily quota and global daily budget cap atomically.
    const day = todayUtc();
    const userQuotaRef = db.collection("ai_quotas").doc(uid).collection("days").doc(day);
    const globalQuotaRef = db.collection("ai_meta").doc(`daily_${day}`);

    let remaining = 0;
    try {
      remaining = await db.runTransaction(async (tx) => {
        const [userSnap, globalSnap] = await Promise.all([tx.get(userQuotaRef), tx.get(globalQuotaRef)]);
        const userCount = userSnap.exists ? Number(userSnap.data().count || 0) : 0;
        const globalCount = globalSnap.exists ? Number(globalSnap.data().count || 0) : 0;

        if (userCount >= DAILY_USER_LIMIT) {
          const err = new Error("Daily free AI limit reached.");
          err.status = 429;
          err.limit = DAILY_USER_LIMIT;
          throw err;
        }
        if (globalCount >= DAILY_GLOBAL_LIMIT) {
          const err = new Error("Daily service AI cap reached. Use your own API key to continue.");
          err.status = 429;
          err.limit = DAILY_USER_LIMIT;
          throw err;
        }

        tx.set(userQuotaRef, { count: userCount + 1, updatedAt: Date.now() }, { merge: true });
        tx.set(globalQuotaRef, { count: globalCount + 1, updatedAt: Date.now() }, { merge: true });
        return Math.max(0, DAILY_USER_LIMIT - (userCount + 1));
      });
    } catch (err) {
      if (err.status === 429) {
        res.status(429).json({ error: err.message, limit: err.limit || DAILY_USER_LIMIT, remaining: 0 });
        return;
      }
      throw err;
    }

    // 3. Fetch meaning from Gemini 2.5 Flash-Lite and store in shared cache for all learners.
    try {
      const result = await callGemini(GEMINI_API_KEY.value(), term, sentence);
      await cacheRef.set({
        term,
        lemma: result.lemma,
        en: result.en,
        my: result.my,
        model: MODEL,
        createdAt: Date.now()
      });
      res.json({ ...result, cached: false, remaining });
    } catch (err) {
      await refundQuota(userQuotaRef, globalQuotaRef);
      console.error("translateWord failed:", err);
      res.status(502).json({ error: "AI provider error. Please try again." });
    }
  }
);

exports.checkWriting = onRequest(
  { region: "europe-north1", cors: true, maxInstances: 10, secrets: [GEMINI_API_KEY] },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({ error: "Method not allowed" });
      return;
    }

    const authHeader = req.get("Authorization") || "";
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      res.status(401).json({ error: "Sign in with Google to receive AI writing feedback." });
      return;
    }

    let uid;
    try {
      const decoded = await admin.auth().verifyIdToken(match[1]);
      uid = decoded.uid;
    } catch {
      res.status(401).json({ error: "Invalid authentication token." });
      return;
    }

    const level = normalize(req.body?.level, 32);
    if (!Object.prototype.hasOwnProperty.call(WRITING_MAX_CHARS, level)) {
      res.status(400).json({ error: "Invalid YKI writing level." });
      return;
    }

    const maxChars = WRITING_MAX_CHARS[level];
    const rawText = String(req.body?.text || "").replace(/\r\n/g, "\n").trim();
    if (rawText.length < 10) {
      res.status(400).json({ error: "Write a little more Finnish text before submitting for AI feedback." });
      return;
    }
    if (rawText.length > maxChars) {
      res.status(400).json({ error: `Submission exceeds the ${maxChars}-character cap for ${level}.` });
      return;
    }

    const taskId = normalize(req.body?.taskId, 64) || "custom";
    const titleFi = normalize(req.body?.titleFi, 180);
    const promptFi = normalize(req.body?.promptFi, 1400);
    const bulletsFi = Array.isArray(req.body?.bulletsFi)
      ? req.body.bulletsFi.map((b) => normalize(b, 240)).filter(Boolean).slice(0, 6)
      : [];
    const rubricFocus = Array.isArray(req.body?.rubricFocus)
      ? req.body.rubricFocus.map((r) => normalize(r, 240)).filter(Boolean).slice(0, 6)
      : [];
    const minWords = Math.max(10, Math.min(400, Number(req.body?.minWords || 30)));
    const maxWords = Math.max(minWords, Math.min(600, Number(req.body?.maxWords || 150)));
    const responseLanguage = String(req.body?.responseLanguage || "en").toLowerCase() === "my" ? "my" : "en";
    const wordCount = rawText.split(/\s+/).filter(Boolean).length;

    // 1. Check duplicate-submission cache first (free, does not count against quotas).
    const key = writingCacheKey(taskId, level, responseLanguage, rawText);
    const cacheRef = db.collection("writing_reviews").doc(key);
    const cachedSnap = await cacheRef.get();
    if (cachedSnap.exists) {
      const data = cachedSnap.data();
      res.json({
        levelFit: data.levelFit || "",
        passedLevel: Boolean(data.passedLevel),
        scores: data.scores || {},
        corrections: Array.isArray(data.corrections) ? data.corrections : [],
        suggestions: Array.isArray(data.suggestions) ? data.suggestions : [],
        improvedVersion: data.improvedVersion || "",
        model: data.model || "",
        cached: true
      });
      return;
    }

    // 2. Enforce per-user daily limit (3/day) and global monthly budget cap (4000/month) atomically.
    const day = todayUtc();
    const month = monthUtc();
    const userQuotaRef = db.collection("ai_quotas").doc(uid).collection("writing_days").doc(day);
    const monthlyQuotaRef = db.collection("ai_meta").doc(`writing_month_${month}`);

    let remaining = 0;
    try {
      remaining = await db.runTransaction(async (tx) => {
        const [userSnap, monthSnap] = await Promise.all([tx.get(userQuotaRef), tx.get(monthlyQuotaRef)]);
        const userCount = userSnap.exists ? Number(userSnap.data().count || 0) : 0;
        const monthCount = monthSnap.exists ? Number(monthSnap.data().count || 0) : 0;

        if (userCount >= WRITING_DAILY_USER_LIMIT) {
          const err = new Error("Daily free AI writing review limit reached.");
          err.status = 429;
          err.limit = WRITING_DAILY_USER_LIMIT;
          throw err;
        }
        if (monthCount >= WRITING_MONTHLY_GLOBAL_LIMIT) {
          const err = new Error("Monthly service AI writing budget reached. Add your own API key to continue.");
          err.status = 429;
          err.limit = WRITING_DAILY_USER_LIMIT;
          throw err;
        }

        tx.set(userQuotaRef, { count: userCount + 1, updatedAt: Date.now() }, { merge: true });
        tx.set(monthlyQuotaRef, { count: monthCount + 1, updatedAt: Date.now() }, { merge: true });
        return Math.max(0, WRITING_DAILY_USER_LIMIT - (userCount + 1));
      });
    } catch (err) {
      if (err.status === 429) {
        res.status(429).json({
          error: err.message,
          limit: err.limit || WRITING_DAILY_USER_LIMIT,
          remaining: 0,
          scope: "writing"
        });
        return;
      }
      throw err;
    }

    // 3. Evaluate submission with hybrid low-reasoning Gemini models and cache result.
    try {
      const review = await callWritingGemini(GEMINI_API_KEY.value(), {
        taskId,
        level,
        titleFi,
        promptFi,
        bulletsFi,
        rubricFocus,
        minWords,
        maxWords,
        wordCount,
        responseLanguage,
        text: rawText
      });
      await cacheRef.set({
        taskId,
        level,
        responseLanguage,
        wordCount,
        ...review,
        createdAt: Date.now()
      });
      res.json({ ...review, cached: false, remaining });
    } catch (err) {
      await refundQuota(userQuotaRef, monthlyQuotaRef);
      console.error("checkWriting failed:", err);
      res.status(502).json({ error: "AI writing tutor error. Please try again." });
    }
  }
);
