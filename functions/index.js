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

async function callGemini(apiKey, term, sentence) {
  const prompt = sentence
    ? `Finnish word/phrase: "${term}"\nSentence: "${sentence}"`
    : `Finnish word/phrase: "${term}"`;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: "application/json", temperature: 0.1 }
    })
  });
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
  const parsed = parseJson(text);
  if (!parsed.en && !parsed.my) throw new Error("Empty Gemini translation");
  return parsed;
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
      console.error("translateWord failed:", err);
      res.status(502).json({ error: "AI provider error. Please try again." });
    }
  }
);
