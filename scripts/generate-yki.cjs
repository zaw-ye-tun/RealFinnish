#!/usr/bin/env node
/**
 * YKI Training Content Generator + Blind QA Verifier
 *
 * Usage:
 *   $env:GEMINI_API_KEY="your-key"
 *   node scripts/generate-yki.cjs --sample                  # Generate 3 samples (1 per level) to data/yki-drafts.json
 *   node scripts/generate-yki.cjs --level perustaso --count 5
 *   node scripts/generate-yki.cjs --merge                   # Merge QA-passed drafts into data/yki-*.json & update yki-meta.json
 *
 * Optional flags:
 *   --model gemini-2.5-pro     (default: gemini-2.5-pro)
 *   --out data/yki-drafts.json (default: data/yki-drafts.json)
 */

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data");

const LEVEL_SPECS = {
  perustaso: {
    name: "Perustaso",
    cefr: "CEFR A1–A2 (YKI 1–2)",
    wordRange: "45 to 95 words",
    questionCount: 3,
    questionTypes: 'Mix of "oikein"/"väärin" (2 options) and simple 3-option multiple choice.',
    genres: [
      { genre: "Mainos", topic: "Local café weekend breakfast offer and opening hours" },
      { genre: "Taloyhtiön tiedote", topic: "Apartment building water shutoff for pipe maintenance" },
      { genre: "Kirjaston ohje", topic: "Public library summer hours and borrowing rules" },
      { genre: "Bussiaikataulu", topic: "Regional bus schedule change on public holidays" },
      { genre: "Tapahtumailmoitus", topic: "Neighbourhood flea market and free coffee" },
      { genre: "Sähköposti", topic: "Short email from a Finnish language course teacher about a room change" },
      { genre: "Terveysaseman ohje", topic: "Booking a nurse appointment and cancelling in time" },
      { genre: "Uimahallin tiedote", topic: "Swimming hall ticket prices and sauna schedule" },
      { genre: "Tekstiviesti", topic: "Friend inviting you to a cottage weekend and asking what to bring" },
      { genre: "Kaupan ilmoitus", topic: "Supermarket recycling machine out of order and alternative location" }
    ]
  },
  keskitaso: {
    name: "Keskitaso",
    cefr: "CEFR B1–B2 (YKI 3–4)",
    wordRange: "130 to 220 words",
    questionCount: 4,
    questionTypes: "3-option multiple choice or oikein/väärin; test paraphrased meaning, NOT verbatim copying.",
    genres: [
      { genre: "Uutinen", topic: "Remote work changing weekday commuter train usage in Finnish cities" },
      { genre: "Mielipidekirjoitus", topic: "Resident arguing for quieter residential streets and lower speed limits" },
      { genre: "Työpaikkaviestintä", topic: "HR memo explaining new flexible working hours and lunch benefit changes" },
      { genre: "Kuluttajaohje", topic: "How warranty and return rights work when buying electronics online in Finland" },
      { genre: "Haastattelu", topic: "Short interview with a baker who switched from IT to running a small bakery" },
      { genre: "Terveysartikkeli", topic: "Why short daytime walks improve sleep quality during the dark Finnish winter" },
      { genre: "Matkailuvinkki", topic: "Visiting a Finnish national park responsibly in autumn (jokaisenoikeudet)" },
      { genre: "Asiakaspalveluvastaus", topic: "Reply from a housing company explaining sauna booking rules and key deposits" },
      { genre: "Koulutusuutinen", topic: "Adult learners combining vocational studies with part-time work" },
      { genre: "Ympäristöartikkeli", topic: "How Finnish households can reduce food waste through smarter meal planning" }
    ]
  },
  "ylin-taso": {
    name: "Ylin taso",
    cefr: "CEFR C1–C2 (YKI 5–6)",
    wordRange: "240 to 360 words",
    questionCount: 4,
    questionTypes: "3-option multiple choice testing implied meaning, writer stance, nuance, and argumentation.",
    genres: [
      { genre: "Kolumni", topic: "The paradox of constant digital availability eroding genuine workplace focus" },
      { genre: "Pääkirjoitus", topic: "Balancing municipal budget cuts with long-term investment in public libraries" },
      { genre: "Tutkimustiivistelmä", topic: "How urban green corridors influence microclimate and resident wellbeing" },
      { genre: "Kirja-arvostelu", topic: "Review of a contemporary Finnish novel exploring generational silence" },
      { genre: "Keskustelupuheenvuoro", topic: "Debate over whether AI translation tools weaken or assist adult language learning" },
      { genre: "Viranomaistiedote", topic: "Policy brief on reforming continuing education funding for mid-career workers" },
      { genre: "Essee", topic: "Why Finnish sauna culture resists strict commercial standardization" },
      { genre: "Kulttuuriartikkeli", topic: "How small regional museums stay relevant without chasing viral exhibitions" }
    ]
  }
};

function parseArgs(argv) {
  const args = { sample: false, merge: false, level: null, count: 1, model: "gemini-2.5-pro", out: path.join(DATA_DIR, "yki-drafts.json") };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--sample") args.sample = true;
    else if (a === "--merge") args.merge = true;
    else if (a === "--level") args.level = argv[++i];
    else if (a === "--count") args.count = Math.max(1, Number.parseInt(argv[++i], 10) || 1);
    else if (a === "--model") args.model = argv[++i];
    else if (a === "--out") args.out = path.resolve(ROOT, argv[++i]);
  }
  return args;
}

function parseJson(text) {
  const trimmed = String(text || "").trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  return JSON.parse(start >= 0 && end > start ? candidate.slice(start, end + 1) : candidate);
}

async function callGemini(apiKey, model, systemPrompt, userPrompt) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig: { responseMimeType: "application/json", temperature: 0.4 }
    })
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Gemini HTTP ${res.status}: ${body.slice(0, 300)}`);
  }
  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
  return parseJson(text);
}

async function generateOne(apiKey, model, slug, slot, index) {
  const spec = LEVEL_SPECS[slug];
  const authorSystem = [
    "You are an expert Finnish YKI (Yleiset kielitutkinnot) exam author and bilingual English/Burmese (Myanmar Unicode) teacher.",
    "Write 100% original, authentic, natural Finnish reading passages calibrated strictly to the requested CEFR level.",
    "For explanations and glossary Burmese ('my'), write natural, idiomatic Myanmar Unicode (NOT stiff literal word-for-word translation).",
    "Return ONLY valid JSON matching the exact schema requested."
  ].join(" ");

  const authorPrompt = `Create one original YKI reading comprehension task:
- Level: ${spec.name} (${spec.cefr})
- Genre: ${slot.genre}
- Topic: ${slot.topic}
- Length: ${spec.wordRange}
- Questions: ${spec.questionCount} questions. ${spec.questionTypes}
- IMPORTANT YKI rules:
  1. Every correct answer MUST be 100% unambiguously supported by the passage alone.
  2. Paraphrase ideas instead of copying exact phrases verbatim.
  3. Distractors must be plausible but clearly wrong based on the passage.
  4. Include a "glossary" object for 10 to 16 key/useful Finnish words appearing in the passage. Each key must be the exact lowercase word as it appears in the text (without punctuation), and the value must be [lemma, englishMeaning, burmeseMeaning].

Return JSON with this exact shape:
{
  "title": "Short Finnish title (1-4 words)",
  "text": "Full Finnish passage text (use \\n for paragraph or line breaks)",
  "questions": [
    {
      "prompt": "Finnish question or statement",
      "options": ["oikein", "väärin"],
      "answer": 0,
      "explanation": {
        "en": "Concise English explanation citing the passage.",
        "my": "Natural Burmese (Myanmar Unicode) explanation citing the passage."
      }
    }
  ],
  "glossary": {
    "exampleword": ["lemma", "short English meaning", "short Burmese meaning"]
  }
}`;

  const draft = await callGemini(apiKey, model, authorSystem, authorPrompt);

  // Pass 2: Blind QA solver (sees ONLY passage + questions, never the answer key)
  const qaSystem = "You are a strict Finnish YKI exam grader. Answer each question using ONLY the provided Finnish passage. Return ONLY valid JSON: {\"answers\": [0, 1, ...]}.";
  const qaPrompt = JSON.stringify({
    title: draft.title,
    text: draft.text,
    questions: (draft.questions || []).map((q, i) => ({ index: i, prompt: q.prompt, options: q.options }))
  }, null, 2);

  const qaResult = await callGemini(apiKey, model, qaSystem, qaPrompt);
  const blindAnswers = Array.isArray(qaResult.answers) ? qaResult.answers : [];
  const mismatches = [];
  (draft.questions || []).forEach((q, i) => {
    if (blindAnswers[i] !== q.answer) {
      mismatches.push({ questionIndex: i, authorAnswer: q.answer, blindAnswer: blindAnswers[i], prompt: q.prompt });
    }
  });

  return {
    id: `${slug}-draft-${index}`,
    level: spec.name,
    source: "RealFinnish",
    title: String(draft.title || slot.genre).trim(),
    text: String(draft.text || "").trim(),
    questions: (draft.questions || []).map(q => ({
      prompt: String(q.prompt || "").trim(),
      options: (q.options || []).map(o => String(o).trim()),
      answer: Number(q.answer),
      answerSource: "app-authored",
      explanation: {
        en: String(q.explanation?.en || "").trim(),
        my: String(q.explanation?.my || "").trim()
      }
    })),
    glossary: draft.glossary || {},
    qa: { passed: mismatches.length === 0, mismatches }
  };
}

function mergeDrafts(draftsPath) {
  if (!fs.existsSync(draftsPath)) {
    console.error(`Drafts file not found: ${draftsPath}`);
    process.exit(1);
  }
  const drafts = JSON.parse(fs.readFileSync(draftsPath, "utf8"));
  const metaPath = path.join(DATA_DIR, "yki-meta.json");
  const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  let merged = 0;
  let skipped = 0;

  for (const [slug, spec] of Object.entries(LEVEL_SPECS)) {
    const levelDrafts = drafts.filter(d => d.level === spec.name);
    if (!levelDrafts.length) continue;
    const filePath = path.join(DATA_DIR, `yki-${slug}.json`);
    const existing = JSON.parse(fs.readFileSync(filePath, "utf8"));
    let nextNum = existing.length + 1;

    for (const draft of levelDrafts) {
      if (!draft.qa?.passed) {
        skipped++;
        console.log(`Skipped (QA failed): [${draft.level}] ${draft.title}`);
        continue;
      }
      const { qa, ...clean } = draft;
      clean.id = `${slug}-${nextNum++}`;
      existing.push(clean);
      merged++;
    }
    fs.writeFileSync(filePath, JSON.stringify(existing, null, 2) + "\n", "utf8");
    meta[spec.name] = existing.length;
  }

  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + "\n", "utf8");
  console.log(`Merged ${merged} QA-passed passages (skipped ${skipped}). Updated counts:`, meta);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.merge) {
    mergeDrafts(args.out);
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error('Missing GEMINI_API_KEY. Set it first in PowerShell:\n  $env:GEMINI_API_KEY="your-key"\n  node scripts/generate-yki.cjs --sample');
    process.exit(1);
  }

  const jobs = [];
  if (args.sample || !args.level) {
    for (const slug of Object.keys(LEVEL_SPECS)) {
      jobs.push({ slug, slot: LEVEL_SPECS[slug].genres[0] });
    }
  } else {
    const slug = args.level.toLowerCase().replace(/\s+/g, "-");
    const spec = LEVEL_SPECS[slug];
    if (!spec) {
      console.error(`Unknown level "${args.level}". Use: perustaso, keskitaso, or ylin-taso.`);
      process.exit(1);
    }
    for (let i = 0; i < args.count; i++) {
      jobs.push({ slug, slot: spec.genres[i % spec.genres.length] });
    }
  }

  const results = [];
  for (let i = 0; i < jobs.length; i++) {
    const { slug, slot } = jobs[i];
    console.log(`[${i + 1}/${jobs.length}] Generating ${LEVEL_SPECS[slug].name} · ${slot.genre} (${args.model})...`);
    const item = await generateOne(apiKey, args.model, slug, slot, i + 1);
    console.log(`  -> "${item.title}" · ${item.questions.length} questions · ${Object.keys(item.glossary).length} glossary words · QA: ${item.qa.passed ? "PASS" : "NEEDS REVIEW"}`);
    results.push(item);
  }

  fs.writeFileSync(args.out, JSON.stringify(results, null, 2) + "\n", "utf8");
  console.log(`\nSaved ${results.length} draft(s) to ${path.relative(ROOT, args.out)}`);
  console.log("Review the Finnish & Burmese quality, then run:\n  node scripts/generate-yki.cjs --merge");
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
