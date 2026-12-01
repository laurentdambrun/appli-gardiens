const API_URL = 'https://script.google.com/macros/s/AKfycbwdDUgf_5tQ135-HPcQiBBrpLUQbMl42G5l_olpalgvp5ztuHTDzS59YaOixkkibzMv/exec';

const EQUIPEMENTS = [
  'Grand but',
  'Petit but',
  'Plots',
  'Coupelles',
  'Cerceaux',
  'Haies',
  'Échelle de rythme',
  'Piquets',
  'Bosses souples',
  'Chasubles',
  'Élastiques',
  'Ballons'
];

const DEFAULT_HOME_PLIO_EXERCISES = [
  {
    id: 'EXO_SQUAT_JUMP',
    titre: 'Squat jump contrôlé',
    consigne: 'Flexion complète sur place puis impulsion verticale. Réception souple et silencieuse sur l’avant-pied.',
    imageSrc: ''
  },
  {
    id: 'EXO_POGO_HOPS',
    titre: 'Pogo hops (rebonds chevilles)',
    consigne: 'Petits rebonds rapides sur place jambes quasi tendues, temps de contact au sol minimal.',
    imageSrc: ''
  },
  {
    id: 'EXO_SPLIT_JUMP',
    titre: 'Fentes sautées sur place',
    consigne: 'Impulsion verticale sans avancer dans la pièce, buste droit et changement d’appuis équilibré.',
    imageSrc: ''
  },
  {
    id: 'EXO_QUARTER_TURN',
    titre: 'Squat jump quart de tour (90°)',
    consigne: 'Saut vertical sur place avec rotation de 90°, stabilisation immédiate à la réception.',
    imageSrc: ''
  },
  {
    id: 'EXO_TUCK_JUMP',
    titre: 'Genoux poitrine (Tuck jump)',
    consigne: 'Montée dynamique des genoux vers la poitrine sur place, amorti contrôlé.',
    imageSrc: ''
  },
  {
    id: 'EXO_PLYO_PUSHUP',
    titre: 'Pompes explosives au sol',
    consigne: 'Sur les pieds ou les genoux : poussée rapide pour décoller les mains du sol, réception coudes souples.',
    imageSrc: ''
  },
  {
    id: 'EXO_PLANK_SHOULDER_TAP',
    titre: 'Gainage planche + taper épaules',
    consigne: 'En appui facial sur place, touches alternées rapides des épaules sans basculer le bassin.',
    imageSrc: ''
  }
];

const state = {
  identifiant: '',
  motDePasse: '',
  user: null,
  apparence: {
    LogoBase64: '',
    AfficherLogo: 'NON',
    CouleurTitre: '#003B5C',
    CouleurAccent: '#009CA6',
    CouleurTexte: '#1E293B',
    CouleurFond: '#F4F7F9'
  },
  themes: [],
  renforcement: [],
  renfoCatalog: [],
  renfoSequences: { 10: [], 15: [], 20: [] },
  adminSeqFormat: 10,
  quota: { completedCount: 0, maxQuota: 3, blocked: false },
  messageRepos: '',
  comptes: [],
  selectedThemeId: '',
  selectedSeanceId: '',
  renfoFormat: 15,
  timerInterval: null,
  timerRunning: false,
  timerSeconds: 45,
  timerPhase: 'EFFORT',
  currentExerciseIndex: 0,
  sessionLoggedStart: false,
  _lastClockSnapshot: null,
  draftComptePhoto: '',
  draftLogoBase64: '',
  deferredPrompt: null
};

document.addEventListener('DOMContentLoaded', () => {
  initServiceWorker();
  initInstallPrompt();
  bindEvents();
  applyAppearance(state.apparence);
  renderRenforcementTab();
});

function initServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

function initInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredPrompt = e;
    const btn = document.getElementById('installPwaBtn');
    if (btn) btn.classList.remove('hidden');
  });

  const installBtn = document.getElementById('installPwaBtn');
  if (installBtn) {
    installBtn.addEventListener('click', async () => {
      if (!state.deferredPrompt) return;
      state.deferredPrompt.prompt();
      await state.deferredPrompt.userChoice;
      state.deferredPrompt = null;
      installBtn.classList.add('hidden');
    });
  }
}

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add('hidden'), 3200);
}

function isAdmin() {
  return state.user && (state.user.role === 'ADMIN' || state.user.role === 'SUPER_ADMIN');
}

async function callApi(action, extra = {}) {
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action,
      identifiant: state.identifiant,
      motDePasse: state.motDePasse,
      ...extra
    })
  });

  const rawText = await res.text();
  let data;
  try {
    data = JSON.parse(rawText);
  } catch (e) {
    throw new Error(`Réponse serveur invalide (HTTP ${res.status}). Vérifie le déploiement Apps Script.`);
  }

  if (!res.ok) {
    throw new Error(data.error || `Erreur serveur (HTTP ${res.status}).`);
  }

  if (data.revoked) {
    handleRevokedSession(data.error || 'Accès révoqué.');
    throw new Error(data.error || 'Accès révoqué.');
  }
  return data;
}

/* =========================
   BIPS SONORES (3-2-1 & DÉBUT SÉQUENCE)
   ========================= */

let sgAudioCtx = null;

function playTimerBeep(type = 'countdown') {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    if (!sgAudioCtx) {
      sgAudioCtx = new AudioContextClass();
    }
    if (sgAudioCtx.state === 'suspended') {
      sgAudioCtx.resume();
    }

    const triggerTone = (freq, startOffset, duration, gainPeak = 0.22) => {
      const now = sgAudioCtx.currentTime + startOffset;
      const osc = sgAudioCtx.createOscillator();
      const gain = sgAudioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(sgAudioCtx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    };

    if (type === 'countdown') {
      triggerTone(660, 0, 0.14, 0.2);
    } else if (type === 'start') {
      triggerTone(880, 0, 0.12, 0.26);
      triggerTone(1175, 0.15, 0.22, 0.28);
    }
  } catch (e) {
    // Audio non disponible
  }
}

/* =========================
   ACCUEIL & CONNEXION
   ========================= */

function setLoginLoading(isLoading, label = 'Connexion et chargement des séances...') {
  const orbit = document.getElementById('loginLogoOrbit');
  const submitBtn = document.getElementById('loginSubmitBtn');
  const btnLabel = submitBtn ? submitBtn.querySelector('.sg-btn-label') : null;
  const spinner = submitBtn ? submitBtn.querySelector('.sg-btn-spinner') : null;
  const loadingBar = document.getElementById('loginLoadingBar');
  const loadingText = document.getElementById('loginLoadingText');
  const inputs = document.querySelectorAll('#loginForm input');

  if (orbit) orbit.classList.toggle('is-loading', isLoading);
  if (submitBtn) submitBtn.disabled = isLoading;
  if (btnLabel) btnLabel.textContent = isLoading ? 'Chargement...' : 'Entrer sur le terrain';
  if (spinner) spinner.classList.toggle('hidden', !isLoading);
  if (loadingBar) loadingBar.classList.toggle('hidden', !isLoading);
  if (loadingText) loadingText.textContent = label;
  inputs.forEach((inp) => {
    inp.disabled = isLoading;
  });
}

function handleRevokedSession(reason) {
  stopTimer();
  setLoginLoading(false);
  state.user = null;
  state.identifiant = '';
  state.motDePasse = '';
  document.getElementById('appShell').classList.add('hidden');
  document.getElementById('loginView').classList.remove('hidden');
  const errEl = document.getElementById('loginError');
  if (errEl) {
    errEl.textContent = reason;
    errEl.classList.remove('hidden');
  }
}

function bindEvents() {
  document.getElementById('loginForm').addEventListener('submit', onLoginSubmit);
  document.getElementById('logoutBtn').addEventListener('click', () => handleRevokedSession('Déconnecté.'));
  document.getElementById('refreshBtn').addEventListener('click', refreshAppData);

  // Onglets principaux
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchMainView(btn.dataset.view));
  });

  // Sous-onglets Admin
  document.querySelectorAll('.sub-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchAdminSubTab(btn.dataset.subtab));
  });

  // Thèmes / Séances / Ateliers
  document.getElementById('addThemeBtn').addEventListener('click', addTheme);
  document.getElementById('saveThemesBtn').addEventListener('click', saveThemesToServer);
  document.getElementById('addVideoBtn').addEventListener('click', addVideoToCurrentTheme);
  document.getElementById('addSeanceBtn').addEventListener('click', addSeanceToCurrentTheme);
  document.getElementById('deleteSeanceBtn').addEventListener('click', deleteCurrentSeance);
  document.getElementById('seanceTitleInput').addEventListener('input', (e) => {
    const seance = getCurrentSeance();
    if (seance) {
      seance.titre = e.target.value;
      renderSeancesTabs(getCurrentTheme());
    }
  });
  document.getElementById('seanceDateInput').addEventListener('change', (e) => {
    const seance = getCurrentSeance();
    if (seance) {
      seance.date = e.target.value;
      renderSeancesTabs(getCurrentTheme());
    }
  });
  document.getElementById('addAtelierBtn').addEventListener('click', addAtelierToCurrentSeance);

  // Choix du format de renforcement
  document.querySelectorAll('.format-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.format-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.renfoFormat = Number(btn.dataset.format);
      stopTimer();
      renderRenforcementTab();
    });
  });

  // Contrôles de la séance de renforcement / vue focus
  bindRenfoEvents();

  // Comptes & Photos
  document.getElementById('comptePhotoFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    state.draftComptePhoto = await compressImageToBase64(file, 180, 0.72);
    const prev = document.getElementById('comptePhotoPreview');
    prev.src = state.draftComptePhoto;
    prev.classList.remove('hidden');
  });

  document.getElementById('clearComptePhotoBtn').addEventListener('click', () => {
    state.draftComptePhoto = '';
    document.getElementById('comptePhotoFile').value = '';
    document.getElementById('comptePhotoPreview').classList.add('hidden');
  });

  document.getElementById('compteForm').addEventListener('submit', onSaveCompte);

  // Charte & Logo
  document.getElementById('logoFileInput').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    state.draftLogoBase64 = await compressImageToBase64(file, 260, 0.8);
    const prev = document.getElementById('charteLogoPreview');
    prev.src = state.draftLogoBase64;
    prev.classList.remove('hidden');
  });

  document.getElementById('removeLogoBtn').addEventListener('click', () => {
    state.draftLogoBase64 = '';
    document.getElementById('logoFileInput').value = '';
    document.getElementById('afficherLogoCheckbox').checked = false;
    document.getElementById('charteLogoPreview').classList.add('hidden');
  });

  document.getElementById('resetVichyBtn').addEventListener('click', () => {
    document.getElementById('colorTitreInput').value = '#003B5C';
    document.getElementById('colorAccentInput').value = '#009CA6';
    document.getElementById('colorTexteInput').value = '#1E293B';
    document.getElementById('colorFondInput').value = '#F4F7F9';
  });

  document.getElementById('saveCharteBtn').addEventListener('click', saveCharte);

  // Exercices renfo admin
  document.getElementById('addRenfoExoBtn').addEventListener('click', addAdminRenfoExercise);
  document.getElementById('saveRenfoExoBtn').addEventListener('click', saveAdminRenfoExercises);

  // Modale schéma
  document.getElementById('closeSchemaModalBtn').addEventListener('click', () => {
    document.getElementById('schemaModal').classList.add('hidden');
  });
}

function bindRenfoEvents() {
  document.getElementById('startRenfoBtn').addEventListener('click', startRenfoTimer);
  document.getElementById('togglePauseActiveBtn').addEventListener('click', () => {
    if (state.timerRunning) {
      pauseRenfoTimer();
      document.getElementById('togglePauseActiveBtn').textContent = 'Reprendre';
    } else {
      startRenfoTimer();
      document.getElementById('togglePauseActiveBtn').textContent = 'Pause';
    }
  });
  document.getElementById('quitActiveSessionBtn').addEventListener('click', finishRenfoSession);
}

async function onLoginSubmit(e) {
  e.preventDefault();
  const identifiant = document.getElementById('loginIdentifiant').value.trim();
  const motDePasse = document.getElementById('loginMotDePasse').value;
  const errEl = document.getElementById('loginError');
  errEl.classList.add('hidden');
  setLoginLoading(true, 'Vérification du compte...');

  try {
    state.identifiant = identifiant;
    state.motDePasse = motDePasse;
    const res = await callApi('login');
    if (!res.ok) {
      setLoginLoading(false);
      errEl.textContent = res.error || 'Connexion refusée.';
      errEl.classList.remove('hidden');
      return;
    }
    setLoginLoading(true, 'Préparation des thèmes et séances...');
    applySessionPayload(res.user, res.data || {});
    document.getElementById('loginView').classList.add('hidden');
    document.getElementById('appShell').classList.remove('hidden');
    setLoginLoading(false);
  } catch (err) {
    console.error('Erreur connexion :', err);
    setLoginLoading(false);
    errEl.textContent = err && err.message ? err.message : 'Erreur réseau ou serveur.';
    errEl.classList.remove('hidden');
  }
}

async function refreshAppData() {
  try {
    const res = await callApi('getAppData');
    if (res.ok) {
      applySessionPayload(res.user, res.data || {});
      showToast('Données actualisées.');
    }
  } catch (err) {
    showToast('Impossible d’actualiser.');
  }
}

function applySessionPayload(user, data) {
  state.user = user;
  state.apparence = { ...state.apparence, ...(data.apparence || {}) };
  state.themes = Array.isArray(data.themes) ? data.themes : [];
  state.renforcement = Array.isArray(data.renforcement) ? data.renforcement : [];
  state.renfoCatalog = [];
  state.renfoSequences = { 10: [], 15: [], 20: [] };
  normalizeRenfoStore();

  state.quota = data.quota || { completedCount: 0, maxQuota: 3, blocked: false };
  state.messageRepos = data.messageRepos || '';

  if (isAdmin()) {
    state.comptes = Array.isArray(data.comptes) ? data.comptes : [];
  } else {
    state.comptes = [];
  }

  applyAppearance(state.apparence);
  renderHeaderUser();
  toggleAdminUi();

  if (state.themes.length > 0 && !state.selectedThemeId) {
    state.selectedThemeId = state.themes[0].id;
  }
  const activeTheme = getCurrentTheme();
  if (activeTheme && Array.isArray(activeTheme.seances) && activeTheme.seances.length > 0) {
    if (!activeTheme.seances.some((s) => s.id === state.selectedSeanceId)) {
      state.selectedSeanceId = activeTheme.seances[0].id;
    }
  } else {
    state.selectedSeanceId = '';
  }

  renderThemesList();
  renderThemeDetail();
  renderRenforcementTab();

  if (isAdmin()) {
    renderComptesList();
    populateCharteForm();
    renderAdminRenfoList();
  }
}

function renderHeaderUser() {
  const loginTitleEl = document.getElementById('loginTitle');
  const headerTitleEl = document.getElementById('headerAppTitle');
  if (loginTitleEl && headerTitleEl) {
    headerTitleEl.textContent = (loginTitleEl.textContent || 'Spécifique Gardienne').trim();
  }

  const metaEl = document.getElementById('headerUserMeta');
  if (metaEl && state.user) {
    metaEl.textContent = `${state.user.identifiant} • ${state.user.role}`;
  }

  const photoEl = document.getElementById('currentUserPhoto');
  const initEl = document.getElementById('currentUserInitials');
  if (photoEl && initEl && state.user) {
    if (state.user.photo) {
      photoEl.src = state.user.photo;
      photoEl.classList.remove('hidden');
      initEl.classList.add('hidden');
    } else {
      initEl.textContent = (state.user.identifiant || '?').slice(0, 2).toUpperCase();
      initEl.classList.remove('hidden');
      photoEl.classList.add('hidden');
    }
  }
}

function toggleAdminUi() {
  const admin = isAdmin();
  document.querySelectorAll('.admin-only').forEach((el) => {
    el.classList.toggle('hidden', !admin);
  });
  if (!admin && document.getElementById('adminView').classList.contains('active')) {
    switchMainView('themesView');
  }
}

function applyAppearance(app) {
  const root = document.documentElement;
  if (app.CouleurTitre) root.style.setProperty('--vichy-blue', app.CouleurTitre);
  if (app.CouleurAccent) root.style.setProperty('--vichy-teal', app.CouleurAccent);
  if (app.CouleurTexte) root.style.setProperty('--text-main', app.CouleurTexte);
  if (app.CouleurFond) root.style.setProperty('--bg-app', app.CouleurFond);

  const showLogo = String(app.AfficherLogo || 'NON').toUpperCase() === 'OUI' && Boolean(app.LogoBase64);
  ['loginLogoImg', 'headerLogoImg'].forEach((id) => {
    const img = document.getElementById(id);
    if (!img) return;
    if (showLogo) {
      img.src = app.LogoBase64;
      img.classList.remove('hidden');
    } else {
      img.classList.add('hidden');
    }
  });
  const defaultBadge = document.getElementById('loginDefaultBadge');
  if (defaultBadge) {
    defaultBadge.classList.toggle('hidden', showLogo);
  }
}

function switchMainView(viewId) {
  if (viewId === 'adminView' && !isAdmin()) return;
  document.querySelectorAll('.tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === viewId);
  });
  document.querySelectorAll('.view').forEach((v) => {
    v.classList.toggle('active', v.id === viewId);
  });
}

function switchAdminSubTab(subId) {
  if (!isAdmin()) return;
  document.querySelectorAll('.sub-tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.subtab === subId);
  });
  document.querySelectorAll('.sub-view').forEach((v) => {
    v.classList.toggle('active', v.id === subId);
  });
}

/* =========================
   THÈMES -> SÉANCES -> ATELIERS
   ========================= */

function getCurrentTheme() {
  return state.themes.find((t) => t.id === state.selectedThemeId) || null;
}

function getCurrentSeance() {
  const theme = getCurrentTheme();
  if (!theme || !Array.isArray(theme.seances)) return null;
  return theme.seances.find((s) => s.id === state.selectedSeanceId) || null;
}

function renderThemesList() {
  const container = document.getElementById('themesList');
  if (!container) return;
  container.innerHTML = '';

  state.themes.forEach((theme) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip' + (theme.id === state.selectedThemeId ? ' active' : '');
    btn.textContent = theme.titre || theme.id;
    btn.addEventListener('click', () => {
      state.selectedThemeId = theme.id;
      state.selectedSeanceId = (theme.seances && theme.seances[0]) ? theme.seances[0].id : '';
      renderThemesList();
      renderThemeDetail();
    });
    container.appendChild(btn);
  });
}

function extractYoutubeId(url) {
  const str = String(url || '').trim();
  const match = str.match(
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  return match ? match[1] : '';
}

function renderThemeDetail() {
  const panel = document.getElementById('themeDetailPanel');
  const theme = getCurrentTheme();
  if (!panel || !theme) {
    if (panel) panel.classList.add('hidden');
    return;
  }
  panel.classList.remove('hidden');
  document.getElementById('selectedThemeTitle').textContent = theme.titre || theme.id;

  const videosEl = document.getElementById('themeVideosList');
  videosEl.innerHTML = '';
  const videos = Array.isArray(theme.videos) ? theme.videos : [];
  if (videos.length === 0) {
    videosEl.innerHTML = '<p class="muted">Aucune vidéo associée à ce thème.</p>';
  } else {
    videos.forEach((v, idx) => {
      const card = document.createElement('div');
      card.className = 'video-card';
      const url = typeof v === 'string' ? v : (v.url || '');
      const title = typeof v === 'string' ? `Vidéo ${idx + 1}` : (v.titre || `Vidéo ${idx + 1}`);
      const videoId = extractYoutubeId(url);

      const thumbHtml = videoId
        ? `<a href="${escapeAttr(url)}" target="_blank" rel="noopener" class="video-thumb-link" aria-label="${escapeAttr(title)}">
             <img src="https://img.youtube.com/vi/${escapeAttr(videoId)}/hqdefault.jpg" alt="${escapeAttr(title)}" class="video-thumb" loading="lazy" />
           </a>`
        : `<a href="${escapeAttr(url)}" target="_blank" rel="noopener" class="video-thumb-link video-fallback">▶</a>`;

      card.innerHTML = thumbHtml;

      if (isAdmin()) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'video-del-badge';
        del.title = 'Retirer cette vidéo';
        del.textContent = '✕';
        del.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          theme.videos.splice(idx, 1);
          renderThemeDetail();
        });
        card.appendChild(del);
      }
      videosEl.appendChild(card);
    });
  }

  renderSeancesTabs(theme);
  renderAteliersForCurrentSeance();
}

function formatSeanceDateFr(isoDate) {
  if (!isoDate) return '';
  const parts = String(isoDate).split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function renderSeancesTabs(theme) {
  const tabsEl = document.getElementById('seancesTabs');
  if (!tabsEl || !theme) return;
  tabsEl.innerHTML = '';
  const seances = Array.isArray(theme.seances) ? theme.seances : [];

  if (seances.length > 0 && !seances.some((s) => s.id === state.selectedSeanceId)) {
    state.selectedSeanceId = seances[0].id;
  }

  seances.forEach((seance) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip' + (seance.id === state.selectedSeanceId ? ' active' : '');
    const titre = seance.titre || seance.id;
    const dateFr = formatSeanceDateFr(seance.date);
    btn.textContent = dateFr ? `${titre} (${dateFr})` : titre;
    btn.addEventListener('click', () => {
      state.selectedSeanceId = seance.id;
      renderSeancesTabs(theme);
      renderAteliersForCurrentSeance();
    });
    tabsEl.appendChild(btn);
  });

  const editorBar = document.getElementById('seanceEditorBar');
  const currentSeance = getCurrentSeance();
  if (editorBar && isAdmin() && currentSeance) {
    editorBar.classList.remove('hidden');
    document.getElementById('seanceTitleInput').value = currentSeance.titre || '';
    document.getElementById('seanceDateInput').value = currentSeance.date || '';
  } else if (editorBar) {
    editorBar.classList.add('hidden');
  }
}

const EQUIPEMENT_DEFS = {
  'Grand but': {
    tokenScale: 4,
    legendScale: 2.2,
    svg: '<svg viewBox="0 0 36 22"><path d="M3 20V4h30v16" fill="none" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round"/><path d="M6 6h24v13H6z" fill="rgba(255,255,255,0.22)" stroke="rgba(255,255,255,0.55)" stroke-width="1" stroke-dasharray="2 2"/></svg>'
  },
  'Petit but': {
    tokenScale: 2,
    legendScale: 1.5,
    svg: '<svg viewBox="0 0 28 18"><path d="M3 16V4h22v12" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round"/><path d="M5 6h18v9H5z" fill="rgba(255,255,255,0.2)" stroke="rgba(255,255,255,0.5)" stroke-width="1"/></svg>'
  },
  'Plots': {
    svg: '<svg viewBox="0 0 24 24"><polygon points="12,3 19,19 5,19" fill="#FF6B00" stroke="#FFFFFF" stroke-width="1.3"/><rect x="3" y="19" width="18" height="2.6" rx="1" fill="#FF6B00" stroke="#FFFFFF" stroke-width="1"/></svg>'
  },
  'Coupelles': {
    svg: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="14" rx="8.5" ry="4" fill="#FACC15" stroke="#1E293B" stroke-width="1.2"/><ellipse cx="12" cy="12.5" rx="4" ry="1.6" fill="#FEF08A"/></svg>'
  },
  'Cerceaux': {
    svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.2" fill="none" stroke="#38BDF8" stroke-width="3"/><circle cx="12" cy="12" r="8.2" fill="none" stroke="#FFFFFF" stroke-width="0.8"/></svg>'
  },
  'Haies': {
    svg: '<svg viewBox="0 0 28 22"><path d="M4 19V7h20v12" fill="none" stroke="#F97316" stroke-width="2.6" stroke-linecap="round"/><line x1="2" y1="19" x2="7" y2="19" stroke="#FFFFFF" stroke-width="2.2"/><line x1="21" y1="19" x2="26" y2="19" stroke="#FFFFFF" stroke-width="2.2"/></svg>'
  },
  'Échelle de rythme': {
    tokenScale: 1.45,
    legendScale: 1.25,
    svg: '<svg viewBox="0 0 54 18"><rect x="2" y="3" width="50" height="12" fill="none" stroke="#FACC15" stroke-width="1.8"/><line x1="8.25" y1="3" x2="8.25" y2="15" stroke="#FACC15" stroke-width="1.4"/><line x1="14.5" y1="3" x2="14.5" y2="15" stroke="#FACC15" stroke-width="1.4"/><line x1="20.75" y1="3" x2="20.75" y2="15" stroke="#FACC15" stroke-width="1.4"/><line x1="27" y1="3" x2="27" y2="15" stroke="#FACC15" stroke-width="1.4"/><line x1="33.25" y1="3" x2="33.25" y2="15" stroke="#FACC15" stroke-width="1.4"/><line x1="39.5" y1="3" x2="39.5" y2="15" stroke="#FACC15" stroke-width="1.4"/><line x1="45.75" y1="3" x2="45.75" y2="15" stroke="#FACC15" stroke-width="1.4"/></svg>'
  },
  'Piquets': {
    tokenScale: 1.5,
    legendScale: 1.35,
    svg: '<svg viewBox="0 0 24 30"><line x1="12" y1="2" x2="12" y2="27" stroke="#EF4444" stroke-width="3" stroke-linecap="round"/><ellipse cx="12" cy="27" rx="5" ry="2" fill="#1E293B"/></svg>'
  },
  'Bosses souples': {
    svg: '<svg viewBox="0 0 26 20"><path d="M3 16 Q13 3 23 16 Z" fill="#A855F7" stroke="#FFFFFF" stroke-width="1.3"/></svg>'
  },
  'Chasubles': {
    svg: '<svg viewBox="0 0 24 24"><path d="M7 4h3l2 3 2-3h3l2 5-2 2v9H7v-9L5 9z" fill="#22C55E" stroke="#FFFFFF" stroke-width="1.2"/></svg>'
  },
  'Élastiques': {
    svg: '<svg viewBox="0 0 28 18"><path d="M3 9 Q9 3 14 9 T25 9" fill="none" stroke="#EC4899" stroke-width="2.6" stroke-linecap="round"/><circle cx="3" cy="9" r="2" fill="#FFFFFF"/><circle cx="25" cy="9" r="2" fill="#FFFFFF"/></svg>'
  },
  'Ballons': {
    svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="#FFFFFF" stroke="#0F172A" stroke-width="1.5"/><polygon points="12,8 15,10.5 13.8,14 10.2,14 9,10.5" fill="#0F172A"/></svg>'
  }
};

function getEquipementDef(type) {
  return EQUIPEMENT_DEFS[type] || {
    tokenScale: 1,
    legendScale: 1,
    svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7" fill="#C5A059" stroke="#FFFFFF" stroke-width="1.5"/></svg>'
  };
}

const ARROW_TYPES = [
  { key: 'straight', label: 'Flèche droite' },
  { key: 'dashed', label: 'Pointillés' },
  { key: 'curveLeft', label: 'Arrondie gauche' },
  { key: 'curveRight', label: 'Arrondie droite' }
];

function buildArrowSvgMarkup(f, isPreview = false) {
  const x1 = Number(f.x1 ?? 20);
  const y1 = Number(f.y1 ?? 50);
  const x2 = Number(f.x2 ?? 70);
  const y2 = Number(f.y2 ?? 50);
  const type = f.type || 'straight';

  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const bend = Math.min(18, len * 0.28);

  let d = `M ${x1} ${y1} L ${x2} ${y2}`;
  if (type === 'curveLeft') {
    const cx = (x1 + x2) / 2 + nx * bend;
    const cy = (y1 + y2) / 2 + ny * bend;
    d = `M ${x1} ${y1} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2} ${y2}`;
  } else if (type === 'curveRight') {
    const cx = (x1 + x2) / 2 - nx * bend;
    const cy = (y1 + y2) / 2 - ny * bend;
    d = `M ${x1} ${y1} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2} ${y2}`;
  }

  const dash = type === 'dashed' ? ' stroke-dasharray="1.8 1.5"' : '';
  const opacity = isPreview ? ' opacity="0.72"' : '';
  return `<path d="${d}" fill="none" stroke="#FFFFFF" stroke-width="0.65" stroke-linecap="round"${dash}${opacity} marker-end="url(#arrowHeadWhite)" />`;
}

function renderLegendInto(legendEl, schema) {
  if (!legendEl) return;
  const counts = new Map();
  (schema.equipements || []).forEach((eq) => {
    const key = eq.type || 'Objet';
    counts.set(key, (counts.get(key) || 0) + 1);
  });

  legendEl.innerHTML = '';
  if (counts.size === 0) {
    legendEl.innerHTML = '<span class="legend-empty">Aucun objet placé sur le schéma.</span>';
    return;
  }

  counts.forEach((count, type) => {
    const def = getEquipementDef(type);
    const lScale = def.legendScale || 1;
    const item = document.createElement('div');
    item.className = 'legend-chip';
    item.innerHTML = `
      <span class="legend-icon" style="transform:scale(${lScale});transform-origin:center;">${def.svg}</span>
      <span class="legend-name">${escapeHtml(type)}</span>
      <span class="legend-count">× ${count}</span>
    `;
    legendEl.appendChild(item);
  });
}

function renderAteliersForCurrentSeance() {
  const container = document.getElementById('ateliersContainer');
  if (!container) return;
  container.innerHTML = '';
  const seance = getCurrentSeance();
  if (!seance) {
    container.innerHTML = '<div class="card"><p class="muted">Sélectionne ou crée une séance.</p></div>';
    return;
  }

  seance.ateliers = Array.isArray(seance.ateliers) ? seance.ateliers : [];
  if (seance.ateliers.length === 0) {
    container.innerHTML = '<div class="card"><p class="muted">Aucun atelier dans cette séance.</p></div>';
    return;
  }

  const editable = isAdmin();

  seance.ateliers.forEach((atelier, aIdx) => {
    atelier.schema = atelier.schema || { equipements: [], fleches: [] };
    atelier.schema.equipements = Array.isArray(atelier.schema.equipements) ? atelier.schema.equipements : [];
    atelier.schema.fleches = Array.isArray(atelier.schema.fleches) ? atelier.schema.fleches : [];
    if (typeof atelier._expanded !== 'boolean') {
      atelier._expanded = editable && aIdx === 0;
    }

    const card = document.createElement('div');
    card.className = 'atelier-accordion' + (atelier._expanded ? ' is-open' : '');

    const banner = document.createElement('div');
    banner.className = 'atelier-banner';
    banner.setAttribute('role', 'button');
    banner.setAttribute('tabindex', '0');
    banner.setAttribute('aria-expanded', String(atelier._expanded));

    const titleSpan = document.createElement('span');
    titleSpan.className = 'atelier-banner-title';
    titleSpan.textContent = atelier.nom || `Atelier ${aIdx + 1}`;

    const rightMeta = document.createElement('div');
    rightMeta.className = 'atelier-banner-meta';
    const objCount = atelier.schema.equipements.length;
    rightMeta.innerHTML = `
      <span class="atelier-banner-pill">${objCount} objet${objCount > 1 ? 's' : ''}</span>
      <span class="atelier-chevron" aria-hidden="true">▾</span>
    `;

    banner.appendChild(titleSpan);
    banner.appendChild(rightMeta);

    const toggleAccordion = () => {
      atelier._expanded = !atelier._expanded;
      card.classList.toggle('is-open', atelier._expanded);
      banner.setAttribute('aria-expanded', String(atelier._expanded));
    };
    banner.addEventListener('click', toggleAccordion);
    banner.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleAccordion();
      }
    });

    card.appendChild(banner);

    const bodyOuter = document.createElement('div');
    bodyOuter.className = 'atelier-collapse-outer';

    const bodyInner = document.createElement('div');
    bodyInner.className = 'atelier-collapse-inner';

    const contentWrap = document.createElement('div');
    contentWrap.className = 'atelier-content-wrap';

    if (editable) {
      const adminTop = document.createElement('div');
      adminTop.className = 'row-between wrap gap-sm mb-sm';
      adminTop.innerHTML = `
        <label class="field inline-field" style="flex:1;min-width:220px;">
          <span>Nom de l'atelier</span>
          <input type="text" class="atelier-name-input" value="${escapeAttr(atelier.nom || '')}" />
        </label>
        <button type="button" class="btn btn-danger btn-sm del-atelier-btn">Supprimer atelier</button>
      `;
      adminTop.querySelector('.atelier-name-input').addEventListener('input', (e) => {
        atelier.nom = e.target.value;
        titleSpan.textContent = atelier.nom || `Atelier ${aIdx + 1}`;
      });
      adminTop.querySelector('.del-atelier-btn').addEventListener('click', () => {
        seance.ateliers.splice(aIdx, 1);
        renderAteliersForCurrentSeance();
      });
      contentWrap.appendChild(adminTop);
    }

    const grid = document.createElement('div');
    grid.className = 'atelier-grid';

    const schemaCol = document.createElement('div');
    const editorState = {
      drawMode: false,
      arrowType: 'straight'
    };

    const canvasWrap = document.createElement('div');
    canvasWrap.className = 'pitch-canvas-wrap';

    const legendBox = document.createElement('div');
    legendBox.className = 'pitch-legend-bar';

    const refreshBadgeCount = () => {
      const n = atelier.schema.equipements.length;
      const pill = rightMeta.querySelector('.atelier-banner-pill');
      if (pill) pill.textContent = `${n} objet${n > 1 ? 's' : ''}`;
    };

    const redrawPitch = () => {
      renderPitchSurface(canvasWrap, atelier.schema, editable, {
        atelier,
        editorState,
        onSchemaChange: () => {
          renderLegendInto(legendBox, atelier.schema);
          refreshBadgeCount();
        }
      });
      renderLegendInto(legendBox, atelier.schema);
      refreshBadgeCount();
    };

    if (editable) {
      const toolbar = document.createElement('div');
      toolbar.className = 'pitch-toolbar';

      const eqSelect = document.createElement('select');
      eqSelect.className = 'btn-sm';
      EQUIPEMENTS.forEach((eq) => {
        const opt = document.createElement('option');
        opt.value = eq;
        opt.textContent = eq;
        eqSelect.appendChild(opt);
      });
      toolbar.appendChild(eqSelect);

      const addObjBtn = document.createElement('button');
      addObjBtn.type = 'button';
      addObjBtn.className = 'btn btn-primary btn-sm';
      addObjBtn.textContent = '+ Ajouter objet';
      addObjBtn.addEventListener('click', () => {
        const label = eqSelect.value;
        const offset = (atelier.schema.equipements.length % 6) * 4;
        atelier.schema.equipements.push({
          id: 'EQ_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          type: label,
          x: Math.min(88, 35 + offset),
          y: Math.min(85, 38 + offset)
        });
        redrawPitch();
      });
      toolbar.appendChild(addObjBtn);

      const arrowTypeSelect = document.createElement('select');
      arrowTypeSelect.className = 'btn-sm';
      ARROW_TYPES.forEach((t) => {
        const opt = document.createElement('option');
        opt.value = t.key;
        opt.textContent = t.label;
        arrowTypeSelect.appendChild(opt);
      });
      arrowTypeSelect.addEventListener('change', () => {
        editorState.arrowType = arrowTypeSelect.value;
      });
      toolbar.appendChild(arrowTypeSelect);

      const drawArrowToggle = document.createElement('button');
      drawArrowToggle.type = 'button';
      drawArrowToggle.className = 'btn btn-gold btn-sm';
      drawArrowToggle.textContent = 'Tracer flèche : OFF';
      drawArrowToggle.addEventListener('click', () => {
        editorState.drawMode = !editorState.drawMode;
        drawArrowToggle.textContent = editorState.drawMode
          ? 'Tracer flèche : ON (glisser)'
          : 'Tracer flèche : OFF';
        drawArrowToggle.classList.toggle('is-drawing', editorState.drawMode);
        canvasWrap.classList.toggle('draw-arrow-active', editorState.drawMode);
      });
      toolbar.appendChild(drawArrowToggle);

      const undoArrowBtn = document.createElement('button');
      undoArrowBtn.type = 'button';
      undoArrowBtn.className = 'btn btn-outline btn-sm';
      undoArrowBtn.textContent = 'Annuler flèche';
      undoArrowBtn.addEventListener('click', () => {
        atelier.schema.fleches.pop();
        redrawPitch();
      });
      toolbar.appendChild(undoArrowBtn);

      const clearAllBtn = document.createElement('button');
      clearAllBtn.type = 'button';
      clearAllBtn.className = 'btn btn-danger btn-sm';
      clearAllBtn.textContent = 'Tout vider';
      clearAllBtn.addEventListener('click', () => {
        atelier.schema.equipements = [];
        atelier.schema.fleches = [];
        redrawPitch();
      });
      toolbar.appendChild(clearAllBtn);

      schemaCol.appendChild(toolbar);
    }

    redrawPitch();
    schemaCol.appendChild(canvasWrap);
    schemaCol.appendChild(legendBox);

    const commentCol = document.createElement('div');
    commentCol.innerHTML = `<label class="field"><span>Commentaires de l'atelier</span></label>`;
    if (editable) {
      const ta = document.createElement('textarea');
      ta.className = 'comment-box mt-sm';
      ta.value = atelier.commentaire || '';
      ta.placeholder = 'Consignes, points clés, organisation...';
      ta.addEventListener('input', (e) => {
        atelier.commentaire = e.target.value;
      });
      commentCol.appendChild(ta);
    } else {
      const ro = document.createElement('div');
      ro.className = 'comment-readonly mt-sm';
      ro.textContent = atelier.commentaire || 'Aucun commentaire.';
      commentCol.appendChild(ro);
    }

    grid.appendChild(schemaCol);
    grid.appendChild(commentCol);
    contentWrap.appendChild(grid);
    bodyInner.appendChild(contentWrap);
    bodyOuter.appendChild(bodyInner);
    card.appendChild(bodyOuter);
    container.appendChild(card);
  });
}

function renderPitchSurface(container, schema, editable, opts = {}) {
  container.innerHTML = '';
  const { atelier, editorState, onSchemaChange, hideZoomBtn } = opts;

  const svgArrows = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svgArrows.setAttribute('viewBox', '0 0 100 75');
  svgArrows.setAttribute('preserveAspectRatio', 'none');
  svgArrows.classList.add('pitch-arrows-layer');

  const defs = `<defs>
    <marker id="arrowHeadWhite" markerWidth="4.2" markerHeight="4.2" refX="3.2" refY="2.1" orient="auto">
      <path d="M0,0 L4.2,2.1 L0,4.2 Z" fill="#FFFFFF" />
    </marker>
  </defs>`;

  const renderArrowsLayer = (previewArrow = null) => {
    const arrowsMarkup = (schema.fleches || []).map((f) => buildArrowSvgMarkup(f, false)).join('');
    const previewMarkup = previewArrow ? buildArrowSvgMarkup(previewArrow, true) : '';
    svgArrows.innerHTML = defs + arrowsMarkup + previewMarkup;
  };

  renderArrowsLayer();
  container.appendChild(svgArrows);

  if (editable && editorState) {
    container.onpointerdown = (e) => {
      if (!editorState.drawMode) return;
      if (e.target.closest('.pitch-token') || e.target.closest('.pitch-zoom-btn')) return;
      e.preventDefault();

      const rect = container.getBoundingClientRect();
      const toSvgCoords = (clientX, clientY) => ({
        x: Number(Math.max(2, Math.min(98, ((clientX - rect.left) / rect.width) * 100)).toFixed(1)),
        y: Number(Math.max(2, Math.min(73, ((clientY - rect.top) / rect.height) * 75)).toFixed(1))
      });

      const start = toSvgCoords(e.clientX, e.clientY);
      let current = { ...start };

      const onMove = (moveEvt) => {
        current = toSvgCoords(moveEvt.clientX, moveEvt.clientY);
        renderArrowsLayer({
          type: editorState.arrowType,
          x1: start.x,
          y1: start.y,
          x2: current.x,
          y2: current.y
        });
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        const dist = Math.hypot(current.x - start.x, current.y - start.y);
        if (dist >= 3) {
          schema.fleches.push({
            type: editorState.arrowType,
            x1: start.x,
            y1: start.y,
            x2: current.x,
            y2: current.y
          });
          if (onSchemaChange) onSchemaChange();
        }
        renderArrowsLayer();
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    };
  }

  (schema.equipements || []).forEach((eq, idx) => {
    const def = getEquipementDef(eq.type);
    const tScale = def.tokenScale || 1;
    const token = document.createElement('div');
    token.className = 'pitch-token' + (editable ? '' : ' readonly');
    token.style.left = `${eq.x}%`;
    token.style.top = `${eq.y}%`;
    token.title = eq.type;
    token.innerHTML = `<span class="pitch-token-icon" style="transform:scale(${tScale});">${def.svg}</span>`;

    if (editable) {
      const delDot = document.createElement('button');
      delDot.type = 'button';
      delDot.className = 'pitch-token-del';
      delDot.title = 'Retirer cet objet';
      delDot.textContent = '×';
      delDot.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      delDot.addEventListener('click', (ev) => {
        ev.stopPropagation();
        schema.equipements.splice(idx, 1);
        renderPitchSurface(container, schema, editable, opts);
        if (onSchemaChange) onSchemaChange();
      });
      token.appendChild(delDot);

      token.addEventListener('pointerdown', (e) => {
        if (editorState && editorState.drawMode) return;
        e.preventDefault();
        e.stopPropagation();
        const rect = container.getBoundingClientRect();
        const onMove = (moveEvt) => {
          const nx = Math.max(4, Math.min(96, ((moveEvt.clientX - rect.left) / rect.width) * 100));
          const ny = Math.max(5, Math.min(95, ((moveEvt.clientY - rect.top) / rect.height) * 100));
          eq.x = Number(nx.toFixed(1));
          eq.y = Number(ny.toFixed(1));
          token.style.left = `${eq.x}%`;
          token.style.top = `${eq.y}%`;
        };
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });
    }

    container.appendChild(token);
  });

  if (!hideZoomBtn && atelier) {
    const zoomBtn = document.createElement('button');
    zoomBtn.type = 'button';
    zoomBtn.className = 'pitch-zoom-btn';
    zoomBtn.title = 'Agrandir le schéma';
    zoomBtn.innerHTML = '⤢ Agrandir';
    zoomBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    zoomBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openSchemaModal(atelier);
    });
    container.appendChild(zoomBtn);
  }
}

function openSchemaModal(atelier) {
  document.getElementById('schemaModalTitle').textContent = atelier.nom || 'Schéma de l atelier';
  const body = document.getElementById('schemaModalBody');
  body.innerHTML = '';

  const schema = atelier.schema || { equipements: [], fleches: [] };
  const wrap = document.createElement('div');
  wrap.className = 'pitch-canvas-wrap';
  renderPitchSurface(wrap, schema, false, { hideZoomBtn: true });

  const legend = document.createElement('div');
  legend.className = 'pitch-legend-bar';
  renderLegendInto(legend, schema);

  body.appendChild(wrap);
  body.appendChild(legend);
  document.getElementById('schemaModal').classList.remove('hidden');
}

function addTheme() {
  if (!isAdmin()) return;
  const titre = prompt('Nom du nouveau thème :');
  if (!titre) return;
  const id = 'THEME_' + Date.now();
  state.themes.push({
    id,
    titre: titre.trim(),
    ordre: state.themes.length + 1,
    videos: [],
    seances: []
  });
  state.selectedThemeId = id;
  state.selectedSeanceId = '';
  renderThemesList();
  renderThemeDetail();
}

function addVideoToCurrentTheme() {
  if (!isAdmin()) return;
  const theme = getCurrentTheme();
  if (!theme) return;
  const url = prompt('Lien YouTube :');
  if (!url) return;
  theme.videos = theme.videos || [];
  theme.videos.push({ titre: `Vidéo ${theme.videos.length + 1}`, url: url.trim() });
  renderThemeDetail();
}

function addSeanceToCurrentTheme() {
  if (!isAdmin()) return;
  const theme = getCurrentTheme();
  if (!theme) return;
  const titre = prompt('Titre de la séance :');
  if (!titre) return;
  theme.seances = theme.seances || [];
  const id = 'SEANCE_' + Date.now();
  const todayIso = new Date().toISOString().slice(0, 10);
  theme.seances.push({ id, titre: titre.trim(), date: todayIso, ateliers: [] });
  state.selectedSeanceId = id;
  renderSeancesTabs(theme);
  renderAteliersForCurrentSeance();
}

function deleteCurrentSeance() {
  if (!isAdmin()) return;
  const theme = getCurrentTheme();
  if (!theme || !Array.isArray(theme.seances)) return;
  const idx = theme.seances.findIndex((s) => s.id === state.selectedSeanceId);
  if (idx === -1) return;
  theme.seances.splice(idx, 1);
  state.selectedSeanceId = theme.seances[0] ? theme.seances[0].id : '';
  renderSeancesTabs(theme);
  renderAteliersForCurrentSeance();
}

function addAtelierToCurrentSeance() {
  if (!isAdmin()) return;
  const seance = getCurrentSeance();
  if (!seance) return;
  seance.ateliers = seance.ateliers || [];
  seance.ateliers.push({
    id: 'ATELIER_' + Date.now(),
    nom: `Atelier ${seance.ateliers.length + 1}`,
    commentaire: '',
    schema: { demiTerrain: true, equipements: [], fleches: [] }
  });
  renderAteliersForCurrentSeance();
}

async function saveThemesToServer() {
  if (!isAdmin()) return;
  try {
    const res = await callApi('saveThemes', { themes: state.themes });
    if (res.ok) {
      showToast('Thèmes, séances et ateliers enregistrés.');
    } else {
      showToast(res.error || 'Erreur d’enregistrement.');
    }
  } catch (e) {
    showToast('Erreur lors de l’enregistrement.');
  }
}

/* =========================
   RENFORCEMENT / PLIOMÉTRIE (MAISON + CATALOGUE V2)
   ========================= */

function normalizeRenfoStore() {
  const raw = Array.isArray(state.renforcement) ? state.renforcement : [];

  if (raw.length > 0 && raw[0] && raw[0].kind === 'CATALOG_V2') {
    const meta = raw[0];
    state.renfoCatalog = Array.isArray(meta.catalog) && meta.catalog.length > 0
      ? meta.catalog
      : JSON.parse(JSON.stringify(DEFAULT_HOME_PLIO_EXERCISES));
    state.renfoSequences = {
      10: Array.isArray(meta.sequences?.[10]) ? meta.sequences[10] : [],
      15: Array.isArray(meta.sequences?.[15]) ? meta.sequences[15] : [],
      20: Array.isArray(meta.sequences?.[20]) ? meta.sequences[20] : []
    };
    return;
  }

  if (!Array.isArray(state.renfoCatalog) || state.renfoCatalog.length === 0) {
    if (raw.length > 0) {
      const seen = new Map();
      const seqs = { 10: [], 15: [], 20: [] };
      raw.forEach((item, i) => {
        const key = String(item.titre || `Exo ${i + 1}`).trim();
        if (!seen.has(key)) {
          seen.set(key, {
            id: 'EXO_' + (seen.size + 1) + '_' + Date.now(),
            titre: key,
            consigne: item.consigne || '',
            imageSrc: item.imageSrc || item.schemaMouvement || ''
          });
        }
        const fmt = [10, 15, 20].includes(Number(item.formatMin)) ? Number(item.formatMin) : 15;
        seqs[fmt].push(seen.get(key).id);
      });
      state.renfoCatalog = Array.from(seen.values());
      state.renfoSequences = seqs;
    } else {
      state.renfoCatalog = JSON.parse(JSON.stringify(DEFAULT_HOME_PLIO_EXERCISES));
      const ids = state.renfoCatalog.map((e) => e.id);
      state.renfoSequences = {
        10: [ids[0], ids[1], ids[2], ids[6], ids[0], ids[1], ids[3], ids[5]],
        15: [ids[0], ids[1], ids[2], ids[6], ids[3], ids[4], ids[5], ids[1], ids[0], ids[2], ids[6], ids[4]],
        20: [ids[0], ids[1], ids[2], ids[6], ids[3], ids[4], ids[5], ids[1], ids[0], ids[2], ids[6], ids[3], ids[4], ids[5], ids[1], ids[0]]
      };
    }
  }
}

function getCatalogExerciseById(id) {
  normalizeRenfoStore();
  return state.renfoCatalog.find((e) => e.id === id) || null;
}

function getExercisesForCurrentFormat() {
  normalizeRenfoStore();
  const fmt = Number(state.renfoFormat) || 15;
  const seqIds = Array.isArray(state.renfoSequences[fmt]) ? state.renfoSequences[fmt] : [];
  return seqIds
    .map((id) => getCatalogExerciseById(id))
    .filter(Boolean);
}

function renderExerciseVisualMarkup(exo) {
  if (!exo) return '<span class="muted">Aucun exercice</span>';
  const src = String(exo.imageSrc || '').trim();
  if (src) {
    if (src.startsWith('<svg')) return src;
    return `<img src="${escapeAttr(src)}" alt="${escapeAttr(exo.titre || 'Mouvement')}" />`;
  }
  return `<div style="padding:1rem;text-align:center;color:#E2E8F0;font-weight:700;">${escapeHtml(exo.titre || '')}</div>`;
}

function renderRenforcementTab() {
  normalizeRenfoStore();
  const isActive = Boolean(state.timerRunning || state.sessionLoggedStart);
  const setupView = document.getElementById('renfoSetupView');
  const activeView = document.getElementById('renfoActiveView');
  if (setupView) setupView.classList.toggle('hidden', isActive);
  if (activeView) activeView.classList.toggle('hidden', !isActive);

  const banner = document.getElementById('quotaBanner');
  const completed = Number(state.quota.completedCount || 0);
  const maxQuota = Number(state.quota.maxQuota || 3);
  const blocked = completed >= maxQuota;

  if (banner) {
    if (blocked) {
      banner.className = 'quota-card quota-alert';
      banner.textContent = `Trop de séances faites. Il faut se reposer ! (${completed}/${maxQuota} cette semaine civile)`;
    } else {
      banner.className = 'quota-card';
      banner.textContent = `Quota semaine civile : ${completed} / ${maxQuota} séance(s) terminée(s).`;
    }
  }

  const exos = getExercisesForCurrentFormat();
  const countEl = document.getElementById('setupExerciseCount');
  if (countEl) {
    countEl.textContent = `${exos.length} séquence(s) • Format ${state.renfoFormat} min`;
  }

  const first = exos[0];
  const prevTitle = document.getElementById('previewMoveTitle');
  const prevDiagram = document.getElementById('previewMoveDiagram');
  const prevConsigne = document.getElementById('previewMoveConsigne');
  if (prevTitle) prevTitle.textContent = first ? first.titre : 'Aucun exercice';
  if (prevDiagram) prevDiagram.innerHTML = renderExerciseVisualMarkup(first);
  if (prevConsigne) prevConsigne.textContent = first ? (first.consigne || '') : '';

  const listEl = document.getElementById('renfoExercisesList');
  if (listEl) {
    listEl.innerHTML = '';
    if (exos.length === 0) {
      listEl.innerHTML = '<p class="muted">Aucun exercice configuré pour ce format.</p>';
    } else {
      exos.forEach((ex, i) => {
        const div = document.createElement('div');
        div.className = 'exercise-item';
        div.innerHTML = `
          <strong>${i + 1}. ${escapeHtml(ex.titre)}</strong>
          <div class="muted mt-sm">${escapeHtml(ex.consigne || '')}</div>
        `;
        listEl.appendChild(div);
      });
    }
  }

  if (isActive) {
    renderActiveFocusScreen();
  }
}

function renderActiveFocusScreen() {
  try {
    const exos = getExercisesForCurrentFormat();
    const total = Math.max(1, exos.length);
    const idx = ((state.currentExerciseIndex % total) + total) % total;
    const current = exos[idx] || { titre: 'EXERCICE', consigne: '', imageSrc: '' };
    const nextExo = exos[(idx + 1) % total] || current;

    const prevState = state._lastClockSnapshot || null;
    const phaseChanged = !prevState || prevState.phase !== state.timerPhase;
    const seqChanged = !prevState || prevState.idx !== idx;
    const secondChanged = !prevState || prevState.sec !== state.timerSeconds;

    state._lastClockSnapshot = {
      phase: state.timerPhase,
      idx,
      sec: state.timerSeconds
    };

    const titleEl = document.getElementById('activeSessionTitle');
    if (titleEl) titleEl.textContent = `Séance Plio Maison - ${state.renfoFormat} min`;

    const seqLabelEl = document.getElementById('activeSequenceLabel');
    if (seqLabelEl) seqLabelEl.textContent = `Séquence ${idx + 1}/${total}`;

    const barEl = document.getElementById('activeProgressBar');
    if (barEl) {
      barEl.innerHTML = '';
      for (let i = 0; i < total; i++) {
        const seg = document.createElement('div');
        seg.className = 'seq-seg' + (i < idx ? ' done' : i === idx ? ' current' : '');
        barEl.appendChild(seg);
      }
    }

    const isEffort = state.timerPhase === 'EFFORT';
    const duration = isEffort ? 45 : 30;
    const ratio = Math.max(0, Math.min(1, Number(state.timerSeconds || 0) / duration));

    const phaseEl = document.getElementById('activePhaseBanner');
    if (phaseEl) {
      phaseEl.textContent = isEffort ? 'EFFORT' : 'RÉCUPÉRATION';
      phaseEl.classList.toggle('is-recup', !isEffort);
    }

    const circumference = 2 * Math.PI * 78;
    const progressCircle = document.getElementById('clockProgressCircle');
    const knobGroup = document.getElementById('clockKnobGroup');
    const knobDot = document.getElementById('clockKnobDot');

    if (progressCircle) {
      progressCircle.setAttribute('stroke', isEffort ? 'url(#clockGradEffort)' : 'url(#clockGradRecup)');
      progressCircle.style.strokeDasharray = String(circumference);
      progressCircle.style.strokeDashoffset = String(circumference * (1 - ratio));
    }

    if (knobGroup) {
      const angle = 360 * ratio;
      knobGroup.setAttribute('transform', `rotate(${angle} 100 100)`);
    }
    if (knobDot) {
      knobDot.setAttribute('fill', isEffort ? '#003B5C' : '#C5A059');
    }

    const clockWrap = document.getElementById('activeClockWrap');
    if (clockWrap) {
      clockWrap.classList.toggle('is-effort', isEffort);
      clockWrap.classList.toggle('is-recup', !isEffort);
      clockWrap.classList.toggle('is-paused', !state.timerRunning);
      clockWrap.classList.toggle('is-urgent', Boolean(state.timerRunning && state.timerSeconds <= 3));

      if (phaseChanged || seqChanged) {
        clockWrap.classList.remove('phase-pulse');
        void clockWrap.offsetWidth;
        clockWrap.classList.add('phase-pulse');
      }
    }

    const numEl = document.getElementById('activeCountdownNumber');
    if (numEl) {
      numEl.textContent = String(state.timerSeconds);
      if (secondChanged) {
        numEl.classList.remove('tick-pop');
        void numEl.offsetWidth;
        numEl.classList.add('tick-pop');
      }
    }

    const subLabelEl = document.getElementById('clockSubLabel');
    if (subLabelEl) subLabelEl.textContent = isEffort ? 'EFFORT' : 'RÉCUP';

    const nameEl = document.getElementById('activeExerciseName');
    if (nameEl) {
      nameEl.textContent = isEffort
        ? String(current.titre || '').toUpperCase()
        : `RÉCUPÉRATION • PROCHAIN : ${String(nextExo.titre || '').toUpperCase()}`;
    }

    const consigneEl = document.getElementById('activeExerciseConsigne');
    if (consigneEl) {
      consigneEl.textContent = isEffort ? (current.consigne || '') : (nextExo.consigne || '');
    }

    const nextUpEl = document.getElementById('activeNextUpBox');
    if (nextUpEl) {
      nextUpEl.textContent = isEffort
        ? 'À suivre : Récupération (30s)'
        : `À suivre : ${nextExo.titre} (45s)`;
    }

    const diagEl = document.getElementById('activeDiagramContainer');
    if (diagEl) {
      diagEl.innerHTML = renderExerciseVisualMarkup(isEffort ? current : nextExo);
    }

    const pauseBtn = document.getElementById('togglePauseActiveBtn');
    if (pauseBtn) {
      pauseBtn.textContent = state.timerRunning ? 'Pause' : 'Reprendre';
    }
  } catch (err) {
    console.error('Erreur affichage séance :', err);
  }
}

async function startRenfoTimer() {
  if (Number(state.quota.completedCount || 0) >= Number(state.quota.maxQuota || 3)) {
    showToast('Trop de séances faites. Il faut se reposer !');
    return;
  }

  const isFreshStart = !state.sessionLoggedStart;
  if (isFreshStart && state.user) {
    state.sessionLoggedStart = true;
    callApi('logRenfo', { formatMin: state.renfoFormat, statut: 'LANCEE' }).catch(() => {});
  }

  const setupEl = document.getElementById('renfoSetupView');
  const activeEl = document.getElementById('renfoActiveView');
  if (setupEl) setupEl.classList.add('hidden');
  if (activeEl) activeEl.classList.remove('hidden');

  if (!state.timerSeconds || state.timerSeconds <= 0) {
    state.timerSeconds = state.timerPhase === 'EFFORT' ? 45 : 30;
  }

  state.timerRunning = true;
  if (isFreshStart) {
    playTimerBeep('start');
  }
  renderActiveFocusScreen();

  clearInterval(state.timerInterval);
  state.timerInterval = setInterval(() => {
    if (!state.timerRunning) return;

    state.timerSeconds = Number(state.timerSeconds) - 1;

    if (state.timerSeconds === 3 || state.timerSeconds === 2 || state.timerSeconds === 1) {
      playTimerBeep('countdown');
    }

    if (state.timerSeconds <= 0) {
      if (state.timerPhase === 'EFFORT') {
        state.timerPhase = 'RECUP';
        state.timerSeconds = 30;
      } else {
        state.timerPhase = 'EFFORT';
        state.timerSeconds = 45;
        state.currentExerciseIndex = Number(state.currentExerciseIndex || 0) + 1;
      }
      playTimerBeep('start');
    }
    renderActiveFocusScreen();
  }, 1000);
}

function pauseRenfoTimer() {
  state.timerRunning = false;
  clearInterval(state.timerInterval);
  renderActiveFocusScreen();
}

function stopTimer() {
  state.timerRunning = false;
  clearInterval(state.timerInterval);
  state.sessionLoggedStart = false;
  state.timerPhase = 'EFFORT';
  state.timerSeconds = 45;
  state.currentExerciseIndex = 0;
  state._lastClockSnapshot = null;
}

async function finishRenfoSession() {
  const wasStarted = state.sessionLoggedStart;
  stopTimer();
  document.getElementById('renfoActiveView').classList.add('hidden');
  document.getElementById('renfoSetupView').classList.remove('hidden');

  if (!wasStarted) {
    renderRenforcementTab();
    return;
  }

  const ressenti = prompt('Ressenti sur la séance (optionnel, ex. : Bon rythme / Jambes lourdes) :') || '';
  try {
    const res = await callApi('logRenfo', {
      formatMin: state.renfoFormat,
      statut: 'TERMINEE',
      ressenti
    });
    if (res.quotaExceeded) {
      state.quota = res.quota || state.quota;
      renderRenforcementTab();
      showToast('Trop de séances faites. Il faut se reposer !');
      return;
    }
    if (res.ok) {
      state.quota = res.quota;
      renderRenforcementTab();
      showToast(res.messageRepos || 'Séance terminée enregistrée.');
    }
  } catch (e) {
    renderRenforcementTab();
    showToast('Erreur lors de l’enregistrement de fin de séance.');
  }
}

/* =========================
   ADMIN : COMPTES & CHARTE
   ========================= */

function renderComptesList() {
  if (!isAdmin()) return;
  const wrap = document.getElementById('comptesList');
  if (!wrap) return;
  wrap.innerHTML = '';

  state.comptes.forEach((c) => {
    const card = document.createElement('div');
    card.className = 'compte-card';
    const badgeClass =
      c.role === 'SUPER_ADMIN' ? 'badge-super' :
      c.role === 'ADMIN' ? 'badge-admin' : 'badge-player';

    const avatar = c.photo
      ? `<img src="${escapeAttr(c.photo)}" class="avatar-md" alt="" />`
      : `<div class="avatar-initials-sm">${escapeHtml(c.identifiant.slice(0, 2).toUpperCase())}</div>`;

    card.innerHTML = `
      <div class="row gap-sm">
        ${avatar}
        <div>
          <strong>${escapeHtml(c.identifiant)}</strong>
          <div><span class="badge ${badgeClass}">${escapeHtml(c.role)}</span> • Actif : <strong>${escapeHtml(c.actif)}</strong></div>
          <div class="muted">Quota : ${c.maxSeancesRenfoSemaine} / sem.</div>
        </div>
      </div>
    `;

    const actions = document.createElement('div');
    actions.className = 'row gap-sm wrap mt-sm';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-outline btn-sm';
    editBtn.textContent = 'Modifier';
    editBtn.addEventListener('click', () => {
      document.getElementById('compteIdInput').value = c.identifiant;
      document.getElementById('comptePassInput').value = '';
      document.getElementById('compteRoleInput').value = c.role;
      document.getElementById('compteActifInput').value = c.actif;
      document.getElementById('compteQuotaInput').value = c.maxSeancesRenfoSemaine;
      state.draftComptePhoto = c.photo || '';
      const prev = document.getElementById('comptePhotoPreview');
      if (state.draftComptePhoto) {
        prev.src = state.draftComptePhoto;
        prev.classList.remove('hidden');
      } else {
        prev.classList.add('hidden');
      }
    });
    actions.appendChild(editBtn);

    if (!c.isSuperAdminProtected) {
      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'btn btn-gold btn-sm';
      toggleBtn.textContent = c.actif === 'OUI' ? 'Couper accès' : 'Réactiver';
      toggleBtn.addEventListener('click', async () => {
        const res = await callApi('upsertCompte', {
          compte: {
            identifiant: c.identifiant,
            role: c.role,
            actif: c.actif === 'OUI' ? 'NON' : 'OUI',
            photo: c.photo,
            maxSeancesRenfoSemaine: c.maxSeancesRenfoSemaine
          }
        });
        if (res.ok) {
          state.comptes = res.comptes || state.comptes;
          renderComptesList();
          showToast('Statut du compte mis à jour.');
        }
      });
      actions.appendChild(toggleBtn);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger btn-sm';
      delBtn.textContent = 'Supprimer';
      delBtn.addEventListener('click', async () => {
        const res = await callApi('deleteCompte', { targetIdentifiant: c.identifiant });
        if (res.ok) {
          state.comptes = res.comptes || [];
          renderComptesList();
          showToast('Compte supprimé.');
        } else {
          showToast(res.error || 'Suppression impossible.');
        }
      });
      actions.appendChild(delBtn);
    }

    card.appendChild(actions);
    wrap.appendChild(card);
  });
}

async function onSaveCompte(e) {
  e.preventDefault();
  if (!isAdmin()) return;

  const compte = {
    identifiant: document.getElementById('compteIdInput').value.trim(),
    motDePasse: document.getElementById('comptePassInput').value,
    role: document.getElementById('compteRoleInput').value,
    actif: document.getElementById('compteActifInput').value,
    maxSeancesRenfoSemaine: Number(document.getElementById('compteQuotaInput').value || 3),
    photo: state.draftComptePhoto
  };

  try {
    const res = await callApi('upsertCompte', { compte });
    if (res.ok) {
      if (res.comptes) state.comptes = res.comptes;
      document.getElementById('compteForm').reset();
      state.draftComptePhoto = '';
      document.getElementById('comptePhotoPreview').classList.add('hidden');
      renderComptesList();
      showToast(res.info || 'Compte enregistré.');
    } else {
      showToast(res.error || 'Erreur.');
    }
  } catch (err) {
    showToast('Erreur réseau.');
  }
}

function populateCharteForm() {
  state.draftLogoBase64 = state.apparence.LogoBase64 || '';
  document.getElementById('afficherLogoCheckbox').checked =
    String(state.apparence.AfficherLogo || 'NON').toUpperCase() === 'OUI';
  document.getElementById('colorTitreInput').value = state.apparence.CouleurTitre || '#003B5C';
  document.getElementById('colorAccentInput').value = state.apparence.CouleurAccent || '#009CA6';
  document.getElementById('colorTexteInput').value = state.apparence.CouleurTexte || '#1E293B';
  document.getElementById('colorFondInput').value = state.apparence.CouleurFond || '#F4F7F9';

  const prev = document.getElementById('charteLogoPreview');
  if (state.draftLogoBase64) {
    prev.src = state.draftLogoBase64;
    prev.classList.remove('hidden');
  } else {
    prev.classList.add('hidden');
  }
}

async function saveCharte() {
  if (!isAdmin()) return;
  const apparence = {
    LogoBase64: state.draftLogoBase64,
    AfficherLogo: document.getElementById('afficherLogoCheckbox').checked ? 'OUI' : 'NON',
    CouleurTitre: document.getElementById('colorTitreInput').value,
    CouleurAccent: document.getElementById('colorAccentInput').value,
    CouleurTexte: document.getElementById('colorTexteInput').value,
    CouleurFond: document.getElementById('colorFondInput').value
  };

  try {
    const res = await callApi('saveApparence', { apparence });
    if (res.ok) {
      state.apparence = res.apparence || apparence;
      applyAppearance(state.apparence);
      showToast('Charte graphique enregistrée.');
    }
  } catch (e) {
    showToast('Erreur lors de l’enregistrement.');
  }
}

/* =========================
   ADMIN : SÉQUENCES (10 / 15 / 20) & CATALOGUE IMAGES 4:3
   ========================= */

function renderAdminRenfoList() {
  if (!isAdmin()) return;
  normalizeRenfoStore();

  document.querySelectorAll('.admin-seq-format-btn').forEach((btn) => {
    const fmt = Number(btn.dataset.seqFormat);
    btn.classList.toggle('active', fmt === Number(state.adminSeqFormat));
    btn.onclick = () => {
      state.adminSeqFormat = fmt;
      renderAdminRenfoList();
    };
  });

  const addSelect = document.getElementById('adminAddSeqExoSelect');
  if (addSelect) {
    addSelect.innerHTML = '';
    state.renfoCatalog.forEach((exo) => {
      const opt = document.createElement('option');
      opt.value = exo.id;
      opt.textContent = exo.titre || exo.id;
      addSelect.appendChild(opt);
    });
  }

  const addSeqBtn = document.getElementById('adminAddSeqItemBtn');
  if (addSeqBtn) {
    addSeqBtn.onclick = () => {
      const selectedId = addSelect?.value;
      if (!selectedId) return;
      const fmt = Number(state.adminSeqFormat);
      state.renfoSequences[fmt] = state.renfoSequences[fmt] || [];
      state.renfoSequences[fmt].push(selectedId);
      renderAdminRenfoList();
    };
  }

  const seqWrap = document.getElementById('adminSequenceList');
  if (seqWrap) {
    seqWrap.innerHTML = '';
    const fmt = Number(state.adminSeqFormat);
    const seqIds = state.renfoSequences[fmt] || [];

    if (seqIds.length === 0) {
      seqWrap.innerHTML = `<p class="muted">Aucun exercice dans la séance ${fmt} min.</p>`;
    } else {
      seqIds.forEach((exoId, idx) => {
        const exo = getCatalogExerciseById(exoId);
        const row = document.createElement('div');
        row.className = 'sg-seq-row';
        row.innerHTML = `
          <div class="row gap-sm" style="min-width:0;flex:1;">
            <span class="sg-seq-badge">${idx + 1}</span>
            <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
              ${escapeHtml(exo ? exo.titre : 'Exercice supprimé')}
            </strong>
          </div>
          <div class="row gap-sm">
            <button type="button" class="btn btn-outline btn-sm seq-up-btn" ${idx === 0 ? 'disabled' : ''} title="Monter">↑</button>
            <button type="button" class="btn btn-outline btn-sm seq-down-btn" ${idx === seqIds.length - 1 ? 'disabled' : ''} title="Descendre">↓</button>
            <button type="button" class="btn btn-danger btn-sm seq-del-btn" title="Retirer de la séquence">Retirer</button>
          </div>
        `;

        row.querySelector('.seq-up-btn').addEventListener('click', () => {
          if (idx === 0) return;
          [seqIds[idx - 1], seqIds[idx]] = [seqIds[idx], seqIds[idx - 1]];
          renderAdminRenfoList();
        });
        row.querySelector('.seq-down-btn').addEventListener('click', () => {
          if (idx >= seqIds.length - 1) return;
          [seqIds[idx + 1], seqIds[idx]] = [seqIds[idx], seqIds[idx + 1]];
          renderAdminRenfoList();
        });
        row.querySelector('.seq-del-btn').addEventListener('click', () => {
          seqIds.splice(idx, 1);
          renderAdminRenfoList();
        });

        seqWrap.appendChild(row);
      });
    }
  }

  const wrap = document.getElementById('adminRenfoList');
  if (!wrap) return;
  wrap.innerHTML = '';

  state.renfoCatalog.forEach((ex, catIdx) => {
    const row = document.createElement('div');
    row.className = 'card';
    const hasImg = Boolean(ex.imageSrc);

    row.innerHTML = `
      <div class="sg-admin-exo-grid">
        <div>
          <div class="sg-admin-thumb-4-3">
            ${hasImg ? renderExerciseVisualMarkup(ex) : '<span>Aucune image<br>(ratio 4:3)</span>'}
          </div>
          <label class="btn btn-outline btn-sm btn-full mt-sm" style="text-align:center;cursor:pointer;">
            Charger image
            <input type="file" class="ex-img-file hidden" accept="image/*" />
          </label>
          ${hasImg ? '<button type="button" class="btn btn-outline btn-sm btn-full mt-sm ex-img-clear">Retirer image</button>' : ''}
        </div>

        <div class="form-stack">
          <label class="field">
            <span>Nom de l'exercice</span>
            <input type="text" class="ex-titre" value="${escapeAttr(ex.titre || '')}" />
          </label>
          <label class="field">
            <span>Consigne (espace réduit / maison)</span>
            <input type="text" class="ex-consigne" value="${escapeAttr(ex.consigne || '')}" />
          </label>
          <label class="field">
            <span>Ou lien URL de l'image (4:3)</span>
            <input type="text" class="ex-img-url" value="${escapeAttr(ex.imageSrc && !ex.imageSrc.startsWith('data:') ? ex.imageSrc : '')}" placeholder="https://... ou ./img/..." />
          </label>
          <div class="row-between wrap gap-sm">
            <span class="muted">Présent ${[10, 15, 20].reduce((acc, f) => acc + (state.renfoSequences[f] || []).filter((id) => id === ex.id).length, 0)} fois dans les séquences</span>
            <button type="button" class="btn btn-danger btn-sm ex-del-cat">Supprimer du catalogue</button>
          </div>
        </div>
      </div>
    `;

    row.querySelector('.ex-titre').addEventListener('input', (e) => {
      ex.titre = e.target.value;
    });
    row.querySelector('.ex-consigne').addEventListener('input', (e) => {
      ex.consigne = e.target.value;
    });
    row.querySelector('.ex-img-url').addEventListener('change', (e) => {
      ex.imageSrc = e.target.value.trim();
      renderAdminRenfoList();
    });
    row.querySelector('.ex-img-file').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      ex.imageSrc = await compressImageToBase64(file, 640, 0.8);
      renderAdminRenfoList();
    });
    const clearImgBtn = row.querySelector('.ex-img-clear');
    if (clearImgBtn) {
      clearImgBtn.addEventListener('click', () => {
        ex.imageSrc = '';
        renderAdminRenfoList();
      });
    }
    row.querySelector('.ex-del-cat').addEventListener('click', () => {
      state.renfoCatalog.splice(catIdx, 1);
      [10, 15, 20].forEach((f) => {
        state.renfoSequences[f] = (state.renfoSequences[f] || []).filter((id) => id !== ex.id);
      });
      renderAdminRenfoList();
    });

    wrap.appendChild(row);
  });
}

function addAdminRenfoExercise() {
  if (!isAdmin()) return;
  normalizeRenfoStore();
  state.renfoCatalog.push({
    id: 'EXO_' + Date.now(),
    titre: 'Nouvel exercice maison',
    consigne: 'Sur place, sans matériel, réception souple.',
    imageSrc: ''
  });
  renderAdminRenfoList();
}

async function saveAdminRenfoExercises() {
  if (!isAdmin()) return;
  normalizeRenfoStore();
  const payload = [
    {
      kind: 'CATALOG_V2',
      catalog: state.renfoCatalog,
      sequences: state.renfoSequences
    }
  ];
  try {
    const res = await callApi('saveRenforcement', { exercices: payload });
    if (res.ok) {
      state.renforcement = payload;
      renderRenforcementTab();
      showToast('Séquences et catalogue enregistrés.');
    }
  } catch (e) {
    showToast('Erreur lors de l’enregistrement.');
  }
}

function compressImageToBase64(file, maxSize = 180, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let w = img.width;
        let h = img.height;
        if (w > h && w > maxSize) {
          h = Math.round((h * maxSize) / w);
          w = maxSize;
        } else if (h >= w && h > maxSize) {
          w = Math.round((w * maxSize) / h);
          h = maxSize;
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function escapeHtml(str) {
  const quote = String.fromCharCode(34);
  const amp = String.fromCharCode(38, 97, 109, 112, 59);
  const lt = String.fromCharCode(38, 108, 116, 59);
  const gt = String.fromCharCode(38, 103, 116, 59);
  const quot = String.fromCharCode(38, 113, 117, 111, 116, 59);
  return String(str || '')
    .split('&').join(amp)
    .split('<').join(lt)
    .split('>').join(gt)
    .split(quote).join(quot);
}

function escapeAttr(str) {
  const apos = String.fromCharCode(39);
  const num39 = String.fromCharCode(38, 35, 51, 57, 59);
  return escapeHtml(str).split(apos).join(num39);
}
