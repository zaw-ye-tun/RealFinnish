const locales = { en: {}, my: {} };
const practiceMyanmar = locales.my;

const realFinnishI18n = (() => {
  const inflight = new Map();
  const loaded = new Set(["en"]);

  async function loadLocale(lang) {
    const code = String(lang || "en").trim().toLowerCase() || "en";
    if (code === "en" || loaded.has(code)) {
      return locales[code] || {};
    }
    if (!inflight.has(code)) {
      const request = fetch(`./data/locales/${encodeURIComponent(code)}.json`)
        .then((res) => (res.ok ? res.json() : {}))
        .then((dict) => {
          if (!locales[code]) locales[code] = {};
          Object.assign(locales[code], dict || {});
          loaded.add(code);
          return locales[code];
        })
        .catch(() => locales[code] || {})
        .finally(() => {
          inflight.delete(code);
        });
      inflight.set(code, request);
    }
    return inflight.get(code);
  }

  function hasKey(lang, key) {
    if (!lang || lang === "en") return false;
    return Object.hasOwn(locales[lang] || {}, key);
  }

  function translate(lang, key) {
    if (lang && lang !== "en" && Object.hasOwn(locales[lang] || {}, key)) {
      return locales[lang][key];
    }
    return key;
  }

  function getLocale(lang) {
    return locales[lang] || {};
  }

  return { loadLocale, hasKey, translate, getLocale };
})();

window.realFinnishI18n = realFinnishI18n;
