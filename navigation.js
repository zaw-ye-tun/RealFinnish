const realFinnishNavigation = (() => {
  const paths = { main: '/', today: '/learning', read: '/learning/reading', speak: '/learning/speaking', home: '/learning/vocabulary', yki: '/yki', library: '/library' };
  const snapshots = new Map();
  let ready = false, applying = false, current = null, serial = 0;
  const identity = () => practiceStore.account().user?.uid || 'guest';
  const uid = () => crypto.randomUUID();
  const slug = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const ykiPath = passage => `/yki/reading/${passage.level === 'Ylin taso' ? 'ylin-taso' : passage.level.toLowerCase()}/${slug(passage.title)}-${passage.id.split('-').at(-1)}`;
  const ykiWritingPath = task => `/yki/writing/${task.level === 'Ylin taso' ? 'ylin-taso' : task.level.toLowerCase()}/${slug(task.title?.fi || task.id)}-${task.id.split('-').at(-1)}`;
  const readPath = passage => '/learning/reading/' + encodeURIComponent(passage.id);
  const writingReviewPath = id => '/library/writing/' + encodeURIComponent(id);
  const vocabularyPath = (category, stage = 'setup') => '/learning/vocabulary/' + encodeURIComponent(category) + (stage === 'setup' ? '' : '/' + stage);

  function parse(value) {
    const url = new URL(value, location.origin);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    for (const [mode, base] of Object.entries(paths)) if (path === base) return {mode, path, level: url.searchParams.get('level')?.toUpperCase() || null};
    const levelMap = {'perustaso':'Perustaso','keskitaso':'Keskitaso','ylin-taso':'Ylin taso'};
    const parts = path.split('/');
    if (parts[1] === 'yki') {
      if (parts[2] === 'reading') {
        const level = levelMap[parts[3]];
        if (parts.length === 3) return {mode:'yki', skill:'reading', path};
        if (level && parts.length === 4) return {mode:'yki', skill:'reading', path, level};
        if (level && parts.length === 5 && parts[4]) return {mode:'yki', skill:'reading', path, level, passageSlug: parts[4]};
      }
      if (parts[2] === 'writing') {
        const level = levelMap[parts[3]];
        if (parts.length === 3) return {mode:'yki', skill:'writing', path};
        if (level && parts.length === 4) return {mode:'yki', skill:'writing', path, level};
        if (level && parts.length === 5 && parts[4]) return {mode:'yki', skill:'writing', path, level, writingTaskSlug: parts[4]};
      }
      const legacyLevel = levelMap[parts[2]];
      if (legacyLevel) {
        if (parts.length === 3) return {mode:'yki', skill:'reading', path, level: legacyLevel};
        if (parts.length === 4 && parts[3]) return {mode:'yki', skill:'reading', path, level: legacyLevel, passageSlug: parts[3]};
      }
    }
    if (path.startsWith(paths.read + '/')) {
      const id = decodeURIComponent(path.slice(paths.read.length+1));
      if (['a1', 'a2', 'b1', 'b2', 'c1'].includes(id.toLowerCase())) return {mode:'read', path, level: id.toUpperCase()};
      if (id) return {mode:'read',path,passageId:id};
    }
    if (path.startsWith(paths.library + '/writing/')) {
      const writingReviewId = decodeURIComponent(path.slice((paths.library + '/writing/').length));
      if (writingReviewId) return {mode:'library', path, writingReviewId};
    }
    if (path === '/learning/speaking/practice') return {mode:'speak',path,drill:true};
    const match = path.match(/^\/learning\/vocabulary\/([^/]+)(?:\/(study|practice|result))?$/);
    if (match) return {mode:match[2] || 'setup',path,categoryId:decodeURIComponent(match[1])};
    return {mode:'notFound',path};
  }

  function save() {
    if (!current || applying) return;
    const acct = practiceStore.account();
    if (acct.configured && acct.status === 'loading' && !acct.user) return;
    const snapshot = {
      identity:identity(), scroll:scrollY,
      practice:window.realFinnishPractice?.captureRoute(),
      yki:window.realFinnishYki?.captureRoute(),
      vocabulary:window.realFinnishVocabulary?.captureRoute()
    };
    snapshots.set(current.id,snapshot);
    try { sessionStorage.setItem('realfinnish.navigation.'+current.id,JSON.stringify(snapshot)); } catch {}
  }
  function clearSnapshots() {
    snapshots.clear();
    try {
      const keys = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const key = sessionStorage.key(i);
        if (key && key.startsWith('realfinnish.navigation.')) keys.push(key);
      }
      keys.forEach(key => sessionStorage.removeItem(key));
    } catch {}
  }
  function snapshot(entry) {
    let value = snapshots.get(entry.id);
    if (!value) try { value = JSON.parse(sessionStorage.getItem('realfinnish.navigation.'+entry.id)); } catch {}
    return value?.identity === identity() ? value : null;
  }
  function syncDialogs(ids = []) {
    document.querySelectorAll('dialog[open]').forEach(dialog => { if (!ids.includes(dialog.id)) dialog.close(); });
    for (const id of ids) {
      const dialog = document.getElementById(id);
      if (dialog && !dialog.open) nativeShowModal.call(dialog);
    }
  }
  const nativeShowModal = HTMLDialogElement.prototype.showModal;

  async function render(entry, restore = true) {
    const ticket = ++serial;
    applying = true;
    const route = parse(entry.path);
    const saved = restore ? snapshot(entry) : null;
    try {
      syncDialogs([]);
      if (route.categoryId) await window.realFinnishVocabulary.restoreRoute(route,saved?.vocabulary,() => ticket === serial);
      else {
        showScreen(route.mode);
        if (route.mode === 'yki') await window.realFinnishYki.restoreRoute(route,saved?.yki,saved?.practice,() => ticket === serial);
        else await window.realFinnishPractice.restoreRoute(route,saved?.practice,() => ticket === serial);
      }
      if (ticket !== serial) return;
      current = entry;
      syncDialogs(entry.dialogs);
      document.title = (document.querySelector('.screen.is-active h1')?.textContent || 'RealFinnish') + ' · RealFinnish';
      scrollTo({top:saved?.scroll || 0,behavior:'instant'});
      document.dispatchEvent(new Event('realfinnish:route'));
    } finally { if (ticket === serial) applying = false; }
  }
  function go(path, {replace = false} = {}) {
    if (!ready) return;
    const url = new URL(path,location.origin);
    if (url.origin !== location.origin) return;
    const target = url.pathname.replace(/\/+$/, '') || '/';
    const full = target + url.search;
    if (current?.path === full && !current.dialogs?.length) return;
    save();
    const entry = {rf:1,id:uid(),path:full,dialogs:[]};
    history[replace ? 'replaceState' : 'pushState'](entry,'',full);
    current = entry;
    return render(entry,false);
  }
  function screenPath(mode) {
    if (['setup','study','practice','result'].includes(mode) && state.activeCategory) return vocabularyPath(state.activeCategory.id,mode);
    if (getActiveScreenName() === 'library' && mode === 'read') return window.realFinnishPractice.readerRoute() || paths[mode];
    if (getActiveScreenName() === 'library' && mode === 'yki') return window.realFinnishPractice.readerRoute() || window.realFinnishYkiWriting?.activePath?.() || paths[mode];
    return paths[mode] || '/';
  }
  function back(fallback = '/') {
    if (current && history.state?.rf && history.length > 1) history.back();
    else go(fallback,{replace:true});
  }
  function start() {
    let path = location.pathname + location.search;
    const redirected = new URLSearchParams(location.search).get('route');
    if (redirected?.startsWith('/') && !redirected.startsWith('//')) path = redirected;
    if (location.hash && paths[location.hash.slice(1)]) path = paths[location.hash.slice(1)];
    const entry = history.state?.rf && history.state.path === path ? history.state : {rf:1,id:uid(),path,dialogs:[]};
    history.replaceState(entry,'',path);
    history.scrollRestoration = 'manual';
    current = entry; ready = true;
    HTMLDialogElement.prototype.showModal = function() {
      nativeShowModal.call(this);
      if (!ready || applying || !this.id) return;
      save();
      const entry = {...current,id:uid(),dialogs:[...(current.dialogs || []),this.id]};
      snapshots.set(entry.id,snapshot(current));
      history.pushState(entry,'',entry.path); current = entry;
      document.dispatchEvent(new Event('realfinnish:route'));
    };
    document.querySelectorAll('dialog').forEach(dialog => {
      dialog.addEventListener('cancel',event => { if (current?.dialogs?.includes(dialog.id)) {event.preventDefault();back();} });
      dialog.addEventListener('close',() => { if (!applying && current?.dialogs?.includes(dialog.id)) back(); });
    });
    addEventListener('popstate',event => {
      save();
      const target = event.state?.rf ? event.state : {rf:1,id:uid(),path:location.pathname+location.search,dialogs:[]};
      // Dialog-only navigation must not rebuild a reader or reset a live exercise.
      if (current?.path === target.path) {
        applying = true;current = target;syncDialogs(target.dialogs);applying = false;
        document.dispatchEvent(new Event('realfinnish:route'));
        return;
      }
      void render(target);
    });
    addEventListener('pagehide',save);
    addEventListener('beforeunload',save);
    document.addEventListener('realfinnish:identity', (event) => {
      const reason = event.detail?.reason || 'switch';
      if (reason === 'sign-in') return;
      if (reason === 'hydrate') {
        if (current) {
          snapshots.delete(current.id);
          void render(current, true);
        }
        return;
      }
      snapshots.clear();
      current = null;
      void go('/', { replace: true });
    });
    document.addEventListener('realfinnish:data', () => {
      if (!ready || applying || !current) return;
      if (getActiveScreenName() === 'notFound') {
        const route = parse(current.path);
        if (route.mode === 'read' && route.passageId && practiceStore.get('passage:' + route.passageId)) {
          void render(current, true);
        } else if (route.mode === 'library' && route.writingReviewId && practiceStore.get('writing-review:' + route.writingReviewId)) {
          void render(current, true);
        }
      }
    });
    void render(entry);
  }
  return {get ready(){return ready;},get applying(){return applying;},go,back,start,clearSnapshots,screenPath,readPath,ykiPath,ykiWritingPath,writingReviewPath,vocabularyPath};
})();
