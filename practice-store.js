const practiceStore = (() => {
  const guest = "guest";
  const prefix = "realfinnish.v2.";
  const storageError = () => document.dispatchEvent(new Event("realfinnish:storage-error"));
  const changed = () => document.dispatchEvent(new Event("realfinnish:data"));
  const accountChanged = () => document.dispatchEvent(new Event("realfinnish:account"));
  const memory = new Map();
  let user = null;
  let cloud;
  let unsubscribe;
  let status = "guest";
  let lastError = "";
  let retryTimer = null;
  let lastTimestamp = 0;
  let authResolved = false;
  const writing = new Set();
  const transientCodes = new Set(["unavailable", "failed-precondition", "aborted", "deadline-exceeded", "cancelled", "resource-exhausted"]);

  function nextTimestamp(prev = 0) {
    lastTimestamp = Math.max(Date.now(), lastTimestamp + 1, (Number(prev) || 0) + 1);
    return lastTimestamp;
  }

  function sanitizeForFirestore(value) {
    if (value === undefined) return null;
    try {
      return JSON.parse(JSON.stringify(value));
    } catch {
      return null;
    }
  }

  function scheduleRetry(delayMs = 3000) {
    if (retryTimer || !user || !cloud) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (user && cloud) Object.keys(bucket().pending).forEach((key) => flush(user.uid, key));
    }, delayMs);
  }

  function diskRead(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  }

  function diskWrite(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      storageError();
    }
  }

  function bucket(uid = user?.uid || guest) {
    if (!memory.has(uid)) {
      const stored = diskRead(prefix + uid, {});
      memory.set(uid, { records: stored.records || {}, pending: stored.pending || {} });
    }
    return memory.get(uid);
  }

  function persist(uid = user?.uid || guest) {
    const data = bucket(uid);
    if (uid === guest) mergeGuestPracticeTime(diskRead(prefix + guest, {}).records);
    diskWrite(prefix + uid, data);
  }

  function mergeGuestPracticeTime(records) {
    const local = bucket(guest).records;
    for (const [key, record] of Object.entries(records || {})) {
      if (key.startsWith("practice-time:") && (!local[key] || record.updatedAt > local[key].updatedAt)) {
        local[key] = record;
      }
    }
  }

  function save(key, value) {
    const uid = user?.uid || guest;
    const data = bucket(uid);
    const record = { value, updatedAt: nextTimestamp(data.records[key]?.updatedAt) };
    data.records[key] = record;
    if (user) data.pending[key] = record;
    persist(uid);
    if (user) flush(uid, key);
    changed();
  }

  function removeMany(keys) {
    const list = [...new Set(keys)].filter(Boolean);
    if (!list.length) return;
    const uid = user?.uid || guest;
    const data = bucket(uid);
    for (const key of list) {
      const record = { value: null, updatedAt: nextTimestamp(data.records[key]?.updatedAt) };
      data.records[key] = record;
      if (user) data.pending[key] = record;
    }
    persist(uid);
    if (user) list.forEach((key) => flush(uid, key));
    changed();
  }

  function resetAll() {
    document.dispatchEvent(new CustomEvent("realfinnish:before-identity", { detail: { reason: "reset" } }));
    const uid = user?.uid || guest;
    const data = bucket(uid);
    const keys = Object.entries(data.records)
      .filter(([key, record]) => record.value !== null && !(user && key === "imported-by"))
      .map(([key]) => key);
    for (const key of keys) {
      const record = { value: null, updatedAt: nextTimestamp(data.records[key]?.updatedAt) };
      data.records[key] = record;
      if (user) data.pending[key] = record;
    }
    if (!user) {
      try {
        const legacyKeys = [];
        for (let index = 0; index < localStorage.length; index++) {
          const key = localStorage.key(index);
          if (key && /^realfinnish\.(learnedWords|bestScore)\./.test(key)) legacyKeys.push(key);
        }
        legacyKeys.forEach((key) => localStorage.removeItem(key));
      } catch {
        // Guest reset continues when browser storage is unavailable.
      }
    }
    persist(uid);
    if (user) keys.forEach((key) => flush(uid, key));
    changed();
  }

  function get(key) {
    return bucket().records[key]?.value ?? null;
  }

  function entries(prefix) {
    return Object.entries(bucket().records)
      .filter(([key, record]) => key.startsWith(prefix) && record.value !== null)
      .map(([key, record]) => [key, record.value]);
  }

  function entriesWithMeta(prefix) {
    return Object.entries(bucket().records)
      .filter(([key, record]) => key.startsWith(prefix) && record.value !== null)
      .map(([key, record]) => [key, record.value, Number(record.updatedAt) || 0]);
  }

  function readLegacy(key) {
    if (user) return get("legacy:" + key);
    return diskRead(key, null);
  }

  function learnedVocabulary() {
    const prefix = "realfinnish.learnedWords.";
    const records = user ? Object.fromEntries(entries("legacy:" + prefix)) : guestRecords();
    return Object.entries(records).filter(([key]) => key.startsWith("legacy:" + prefix)).flatMap(([key, entry]) => {
      const words = user ? entry : entry.value;
      const category = key.slice(("legacy:" + prefix).length);
      return Array.isArray(words) ? words.map((word) => ({ ...word, category })) : [];
    });
  }

  function saveLegacy(key, value) {
    if (!user) diskWrite(key, value);
    save("legacy:" + key, value);
  }

  function mergeValue(key, local, remote) {
    if (!key.startsWith("legacy:") || remote == null || local == null) return local;
    if (key.includes(".bestScore.")) return local.percent >= remote.percent ? local : remote;
    if (key.includes(".learnedWords.")) {
      return Array.from(new Map([...remote, ...local].map((item) => [item.id, item])).values());
    }
    return local;
  }

  function guestRecords() {
    const records = Object.fromEntries(Object.entries(bucket(guest).records)
      .filter(([key, record]) => record.value !== null && key !== "imported-by"));
    try {
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index);
        if (!/^realfinnish\.(learnedWords|bestScore)\./.test(key)) continue;
        const value = diskRead(key, null);
        if (value !== null) records["legacy:" + key] = { value };
      }
    } catch {
      // Guest practice continues when browser storage is unavailable.
    }
    return records;
  }

  async function flush(uid, key) {
    const writeKey = JSON.stringify([uid, key]);
    if (!cloud || user?.uid !== uid || writing.has(writeKey)) return;
    const data = bucket(uid);
    const record = data.pending[key];
    if (!record) return;
    const { fs, db } = cloud;
    writing.add(writeKey);
    let completed = false;
    try {
      const ref = fs.doc(db, "learners", uid, "records", key);
      // Transactions merge vocabulary progress and keep a delayed offline edit
      // from undoing a newer change made on another device.
      await fs.runTransaction(db, async (transaction) => {
        const remote = (await transaction.get(ref)).data();
        const value = sanitizeForFirestore(mergeValue(key, record.value, remote?.value));
        const nextUpdatedAt = Math.trunc(Math.max(Number(record.updatedAt) || Date.now(), Number(remote?.updatedAt) || 0));
        if (key.startsWith("legacy:") || !remote || record.updatedAt >= remote.updatedAt) {
          transaction.set(ref, { value, updatedAt: nextUpdatedAt });
        }
      });
      if (data.pending[key] === record) delete data.pending[key];
      persist(uid);
      if (Object.keys(data.pending).length === 0 && status === "error") {
        status = "ready";
        lastError = "";
      }
      completed = true;
    } catch (error) {
      const code = String(error?.code || "");
      console.warn("[RealFinnish sync] flush failed:", key, code || error);
      if (user?.uid === uid) {
        if (transientCodes.has(code)) {
          scheduleRetry(3000);
        } else {
          status = "error";
          lastError = code || "unknown";
          accountChanged();
        }
      }
    } finally {
      writing.delete(writeKey);
      if (completed && data.pending[key]) flush(uid, key);
      if (user?.uid === uid) accountChanged();
    }
  }

  function attachSnapshot(uid) {
    if (!cloud || user?.uid !== uid) return;
    const { fs, db } = cloud;
    unsubscribe?.();
    unsubscribe = fs.onSnapshot(fs.collection(db, "learners", uid, "records"), { includeMetadataChanges: true }, (snapshot) => {
      if (user?.uid !== uid || snapshot.metadata.fromCache) return;
      const data = bucket(uid);
      data.records = Object.fromEntries(snapshot.docs.map((doc) => [doc.id, doc.data()]));
      Object.assign(data.records, data.pending);
      persist(uid);
      lastError = "";
      status = "ready";
      Object.keys(data.pending).forEach((key) => flush(uid, key));
      changed();
      accountChanged();
    }, (error) => {
      const code = String(error?.code || "");
      console.warn("[RealFinnish sync] snapshot failed:", code || error);
      unsubscribe = null;
      if (user?.uid !== uid) return;
      if (transientCodes.has(code)) {
        scheduleRetry(3000);
        return;
      }
      status = "error";
      lastError = code || "unknown";
      accountChanged();
    });
  }

  function retry() {
    if (!user || !cloud) return;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (status === "error") {
      lastError = "";
      status = "loading";
      if (!unsubscribe) attachSnapshot(user.uid);
      accountChanged();
    }
    const pendingKeys = Object.keys(bucket().pending);
    pendingKeys.forEach((key) => flush(user.uid, key));
    if (!pendingKeys.length && unsubscribe && status === "loading") {
      status = "ready";
      accountChanged();
    }
  }

  async function connect() {
    if (!window.realFinnishFirebaseConfig) return;
    status = "loading";
    accountChanged();
    const cdn = "https://www.gstatic.com/firebasejs/13.4.0";
    try {
      const [app, auth, fs] = await Promise.all([
        import(cdn + "/firebase-app.js"), import(cdn + "/firebase-auth.js"), import(cdn + "/firebase-firestore.js")
      ]);
      const instance = app.initializeApp(window.realFinnishFirebaseConfig);
      cloud = { auth, fs, authClient: auth.getAuth(instance), db: fs.getFirestore(instance) };
      auth.onAuthStateChanged(cloud.authClient, (next) => {
        const isInitial = !authResolved;
        authResolved = true;
        const previous = user?.uid || null;
        const nextUid = next?.uid || null;
        const reason = isInitial
          ? "hydrate"
          : previous && !nextUid
            ? "sign-out"
            : previous && nextUid && previous !== nextUid
              ? "switch"
              : "sign-in";
        if (previous !== nextUid) {
          document.dispatchEvent(new CustomEvent("realfinnish:before-identity", { detail: { reason, previous, next: nextUid } }));
        }
        unsubscribe?.();
        unsubscribe = null;
        if (retryTimer) {
          clearTimeout(retryTimer);
          retryTimer = null;
        }
        lastError = "";
        user = next;
        status = next ? "loading" : "guest";
        if (previous !== nextUid) {
          document.dispatchEvent(new CustomEvent("realfinnish:identity", { detail: { reason, previous, next: nextUid } }));
          if (previous) memory.delete(previous);
        }
        if (user) {
          attachSnapshot(user.uid);
          Object.keys(bucket(user.uid).pending).forEach((key) => flush(user.uid, key));
        }
        accountChanged();
      });
    } catch (error) {
      console.warn("[RealFinnish sync] connect failed:", error?.code || error);
      lastError = String(error?.code || "connect-failed");
      status = "error";
      accountChanged();
    }
  }

  async function signIn() {
    const { auth, authClient } = cloud;
    const provider = new auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    await auth.signInWithPopup(authClient, provider);
  }

  async function signOut() {
    await cloud.auth.signOut(cloud.authClient);
  }

  async function getIdToken() {
    return cloud?.authClient?.currentUser ? cloud.authClient.currentUser.getIdToken() : null;
  }

  function canImport() {
    return user && status === "ready" && !bucket(guest).records["imported-by"] && Object.keys(guestRecords()).length > 0;
  }

  function importGuest() {
    if (!canImport()) return;
    const uid = user.uid;
    for (const [key, record] of Object.entries(guestRecords())) {
      const existing = bucket().records[key];
      if (!existing || key.startsWith("legacy:")) save(key, mergeValue(key, record.value, existing?.value));
    }
    bucket(guest).records["imported-by"] = { value: uid };
    persist(guest);
    accountChanged();
  }

  window.addEventListener("online", retry);
  window.addEventListener("storage", (event) => {
    if (event.key !== prefix + guest) return;
    mergeGuestPracticeTime(diskRead(prefix + guest, {}).records);
    if (!user) changed();
  });
  return {
    connect, signIn, signOut, getIdToken, retry, canImport, importGuest, get, entries, entriesWithMeta, save, removeMany, resetAll, readLegacy, saveLegacy, learnedVocabulary,
    account: () => ({ user, status, error: lastError, configured: Boolean(window.realFinnishFirebaseConfig), available: Boolean(cloud), pending: Object.keys(bucket().pending).length })
  };
})();
