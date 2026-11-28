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

const CRITERES = [
  { key: 'implication', label: 'Implication' },
  { key: 'priseDeBalle', label: 'Prise de balle' },
  { key: 'vivacite', label: 'Vivacité' },
  { key: 'plongeon', label: 'Plongeon' },
  { key: 'jeuAuPied', label: 'Jeu au pied' },
  { key: 'degagement', label: 'Dégagement' }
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
  quota: { completedCount: 0, maxQuota: 3, blocked: false },
  messageRepos: '',
  comptes: [],
  evaluations: [],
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
  document.getElementById('evalDateInput').valueAsDate = new Date();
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
    document.getElementById('installPwaBtn').classList.remove('hidden');
  });

  document.getElementById('installPwaBtn').addEventListener('click', async () => {
    if (!state.deferredPrompt) return;
    state.deferredPrompt.prompt();
    await state.deferredPrompt.userChoice;
    state.deferredPrompt = null;
    document.getElementById('installPwaBtn').classList.add('hidden');
  });
}

function showToast(msg) {
  const el = document.getElementById('toast');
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
  const data = await res.json();
  if (data.revoked) {
    handleRevokedSession(data.error || 'Accès révoqué.');
    throw new Error(data.error || 'Accès révoqué.');
  }
  return data;
}

function handleRevokedSession(reason) {
  stopTimer();
  state.user = null;
  state.identifiant = '';
  state.motDePasse = '';
  document.getElementById('appShell').classList.add('hidden');
  document.getElementById('loginView').classList.remove('hidden');
  document.getElementById('loginError').textContent = reason;
  document.getElementById('loginError').classList.remove('hidden');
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
      populateEvalSelectors();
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

  // Évaluations
  document.getElementById('evalThemeSelect').addEventListener('change', () => {
    populateEvalSeances();
    renderEvalTable();
  });
  document.getElementById('evalSeanceSelect').addEventListener('change', renderEvalTable);
  document.getElementById('saveEvaluationsBtn').addEventListener('click', saveEvaluations);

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

  try {
    state.identifiant = identifiant;
    state.motDePasse = motDePasse;
    const res = await callApi('login');
    if (!res.ok) {
      errEl.textContent = res.error || 'Connexion refusée.';
      errEl.classList.remove('hidden');
      return;
    }
    applySessionPayload(res.user, res.data);
    document.getElementById('loginView').classList.add('hidden');
    document.getElementById('appShell').classList.remove('hidden');
  } catch (err) {
    errEl.textContent = 'Erreur réseau ou serveur.';
    errEl.classList.remove('hidden');
  }
}

async function refreshAppData() {
  try {
    const res = await callApi('getAppData');
    if (res.ok) {
      applySessionPayload(res.user, res.data);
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
  state.quota = data.quota || { completedCount: 0, maxQuota: 3, blocked: false };
  state.messageRepos = data.messageRepos || '';

  if (isAdmin()) {
    state.comptes = Array.isArray(data.comptes) ? data.comptes : [];
    state.evaluations = Array.isArray(data.evaluations) ? data.evaluations : [];
  } else {
    state.comptes = [];
    state.evaluations = [];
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
    populateEvalSelectors();
    renderEvalTable();
    renderComptesList();
    populateCharteForm();
    renderAdminRenfoList();
  }
}

function renderHeaderUser() {
  document.getElementById('headerUserMeta').textContent =
    `${state.user.identifiant} • ${state.user.role}`;

  const photoEl = document.getElementById('currentUserPhoto');
  const initEl = document.getElementById('currentUserInitials');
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

function renderThemeDetail() {
  const panel = document.getElementById('themeDetailPanel');
  const theme = getCurrentTheme();
  if (!theme) {
    panel.classList.add('hidden');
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
      card.innerHTML = `<strong>${escapeHtml(title)}</strong><div class="mt-sm"><a href="${escapeAttr(url)}" target="_blank" rel="noopener">Ouvrir sur YouTube</a></div>`;
      if (isAdmin()) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'btn btn-danger btn-sm mt-sm';
        del.textContent = 'Retirer';
        del.addEventListener('click', () => {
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

function renderSeancesTabs(theme) {
  const tabsEl = document.getElementById('seancesTabs');
  tabsEl.innerHTML = '';
  const seances = Array.isArray(theme.seances) ? theme.seances : [];

  if (seances.length > 0 && !seances.some((s) => s.id === state.selectedSeanceId)) {
    state.selectedSeanceId = seances[0].id;
  }

  seances.forEach((seance) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip' + (seance.id === state.selectedSeanceId ? ' active' : '');
    btn.textContent = seance.titre || seance.id;
    btn.addEventListener('click', () => {
      state.selectedSeanceId = seance.id;
      renderSeancesTabs(theme);
      renderAteliersForCurrentSeance();
    });
    tabsEl.appendChild(btn);
  });

  const editorBar = document.getElementById('seanceEditorBar');
  const currentSeance = getCurrentSeance();
  if (isAdmin() && currentSeance) {
    editorBar.classList.remove('hidden');
    document.getElementById('seanceTitleInput').value = currentSeance.titre || '';
  } else {
    editorBar.classList.add('hidden');
  }
}

function renderAteliersForCurrentSeance() {
  const container = document.getElementById('ateliersContainer');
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
    atelier.schema = atelier.schema || { demiTerrain: true, equipements: [], fleches: [] };
    atelier.schema.equipements = Array.isArray(atelier.schema.equipements) ? atelier.schema.equipements : [];
    atelier.schema.fleches = Array.isArray(atelier.schema.fleches) ? atelier.schema.fleches : [];

    const card = document.createElement('div');
    card.className = 'atelier-card';

    const header = document.createElement('div');
    header.className = 'row-between wrap gap-sm';
    if (editable) {
      header.innerHTML = `
        <label class="field inline-field" style="flex:1;min-width:220px;">
          <span>Nom de l'atelier</span>
          <input type="text" class="atelier-name-input" value="${escapeAttr(atelier.nom || '')}" />
        </label>
        <button type="button" class="btn btn-danger btn-sm del-atelier-btn">Supprimer atelier</button>
      `;
      header.querySelector('.atelier-name-input').addEventListener('input', (e) => {
        atelier.nom = e.target.value;
      });
      header.querySelector('.del-atelier-btn').addEventListener('click', () => {
        seance.ateliers.splice(aIdx, 1);
        renderAteliersForCurrentSeance();
      });
    } else {
      header.innerHTML = `<h4>${escapeHtml(atelier.nom || `Atelier ${aIdx + 1}`)}</h4>`;
    }
    card.appendChild(header);

    const grid = document.createElement('div');
    grid.className = 'atelier-grid';

    const schemaCol = document.createElement('div');
    if (editable) {
      const toolbar = document.createElement('div');
      toolbar.className = 'pitch-toolbar';

      const halfBtn = document.createElement('button');
      halfBtn.type = 'button';
      halfBtn.className = 'btn btn-outline btn-sm';
      halfBtn.textContent = atelier.schema.demiTerrain ? 'Demi-terrain : ON' : 'Demi-terrain : OFF';
      halfBtn.addEventListener('click', () => {
        atelier.schema.demiTerrain = !atelier.schema.demiTerrain;
        renderAteliersForCurrentSeance();
      });
      toolbar.appendChild(halfBtn);

      const arrowBtn = document.createElement('button');
      arrowBtn.type = 'button';
      arrowBtn.className = 'btn btn-gold btn-sm';
      arrowBtn.textContent = '+ Flèche droite';
      arrowBtn.addEventListener('click', () => {
        atelier.schema.fleches.push({ x1: 20, y1: 50, x2: 75,letedCount: 0, maxQuota: 3, blocked: false };
  state.messageRepos = data.messageRepos || '';

  if (isAdmin()) {
    state.comptes = Array.isArray(data.comptes) ? data.comptes : [];
    state.evaluations = Array.isArray(data.evaluations) ? data.evaluations : [];
  } else {
    state.comptes = [];
    state.evaluations = [];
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
    populateEvalSelectors();
    renderEvalTable();
    renderComptesList();
    populateCharteForm();
    renderAdminRenfoList();
  }
}

function renderHeaderUser() {
  document.getElementById('headerUserMeta').textContent =
    `${state.user.identifiant} • ${state.user.role}`;

  const photoEl = document.getElementById('currentUserPhoto');
  const initEl = document.getElementById('currentUserInitials');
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

function renderThemeDetail() {
  const panel = document.getElementById('themeDetailPanel');
  const theme = getCurrentTheme();
  if (!theme) {
    panel.classList.add('hidden');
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
      card.innerHTML = `<strong>${escapeHtml(title)}</strong><div class="mt-sm"><a href="${escapeAttr(url)}" target="_blank" rel="noopener">Ouvrir sur YouTube</a></div>`;
      if (isAdmin()) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'btn btn-danger btn-sm mt-sm';
        del.textContent = 'Retirer';
        del.addEventListener('click', () => {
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

function renderSeancesTabs(theme) {
  const tabsEl = document.getElementById('seancesTabs');
  tabsEl.innerHTML = '';
  const seances = Array.isArray(theme.seances) ? theme.seances : [];

  if (seances.length > 0 && !seances.some((s) => s.id === state.selectedSeanceId)) {
    state.selectedSeanceId = seances[0].id;
  }

  seances.forEach((seance) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip' + (seance.id === state.selectedSeanceId ? ' active' : '');
    btn.textContent = seance.titre || seance.id;
    btn.addEventListener('click', () => {
      state.selectedSeanceId = seance.id;
      renderSeancesTabs(theme);
      renderAteliersForCurrentSeance();
    });
    tabsEl.appendChild(btn);
  });

  const editorBar = document.getElementById('seanceEditorBar');
  const currentSeance = getCurrentSeance();
  if (isAdmin() && currentSeance) {
    editorBar.classList.remove('hidden');
    document.getElementById('seanceTitleInput').value = currentSeance.titre || '';
  } else {
    editorBar.classList.add('hidden');
  }
}

function renderAteliersForCurrentSeance() {
  const container = document.getElementById('ateliersContainer');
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
    atelier.schema = atelier.schema || { demiTerrain: true, equipements: [], fleches: [] };
    atelier.schema.equipements = Array.isArray(atelier.schema.equipements) ? atelier.schema.equipements : [];
    atelier.schema.fleches = Array.isArray(atelier.schema.fleches) ? atelier.schema.fleches : [];

    const card = document.createElement('div');
    card.className = 'atelier-card';

    const header = document.createElement('div');
    header.className = 'row-between wrap gap-sm';
    if (editable) {
      header.innerHTML = `
        <label class="field inline-field" style="flex:1;min-width:220px;">
          <span>Nom de l'atelier</span>
          <input type="text" class="atelier-name-input" value="${escapeAttr(atelier.nom || '')}" />
        </label>
        <button type="button" class="btn btn-danger btn-sm del-atelier-btn">Supprimer atelier</button>
      `;
      header.querySelector('.atelier-name-input').addEventListener('input', (e) => {
        atelier.nom = e.target.value;
      });
      header.querySelector('.del-atelier-btn').addEventListener('click', () => {
        seance.ateliers.splice(aIdx, 1);
        renderAteliersForCurrentSeance();
      });
    } else {
      header.innerHTML = `<h4>${escapeHtml(atelier.nom || `Atelier ${aIdx + 1}`)}</h4>`;
    }
    card.appendChild(header);

    const grid = document.createElement('div');
    grid.className = 'atelier-grid';

    const schemaCol = document.createElement('div');
    if (editable) {
      const toolbar = document.createElement('div');
      toolbar.className = 'pitch-toolbar';

      const halfBtn = document.createElement('button');
      halfBtn.type = 'button';
      halfBtn.className = 'btn btn-outline btn-sm';
      halfBtn.textContent = atelier.schema.demiTerrain ? 'Demi-terrain : ON' : 'Demi-terrain : OFF';
      halfBtn.addEventListener('click', () => {
        atelier.schema.demiTerrain = !atelier.schema.demiTerrain;
        renderAteliersForCurrentSeance();
      });
      toolbar.appendChild(halfBtn);

      const arrowBtn = document.createElement('button');
      arrowBtn.type = 'button';
      arrowBtn.className = 'btn btn-gold btn-sm';
      arrowBtn.textContent = '+ Flèche droite';
      arrowBtn.addEventListener('click', () => {
        atelier.schema.fleches.push({ x1: 20, y1: 50, x2: 75, y2: 50 });
        renderPitchSurface(canvasWrap, atelier.schema, true);
      });
      toolbar.appendChild(arrowBtn);

      const undoArrowBtn = document.createElement('button');
      undoArrowBtn.type = 'button';
      undoArrowBtn.className = 'btn btn-outline btn-sm';
      undoArrowBtn.textContent = 'Retirer flèche';
      undoArrowBtn.addEventListener('click', () => {
        atelier.schema.fleches.pop();
        renderPitchSurface(canvasWrap, atelier.schema, true);
      });
      toolbar.appendChild(undoArrowBtn);

      const eqSelect = document.createElement('select');
      eqSelect.className = 'btn-sm';
      EQUIPEMENTS.forEach((eq) => {
        const opt = document.createElement('option');
        opt.value = eq;
        opt.textContent = `+ ${eq}`;
        eqSelect.appendChild(opt);
      });
      eqSelect.addEventListener('change', () => {
        const label = eqSelect.value;
        atelier.schema.equipements.push({
          id: 'EQ_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          type: label,
          x: 50,
          y: 50
        });
        renderPitchSurface(canvasWrap, atelier.schema, true);
      });
      toolbar.appendChild(eqSelect);

      const clearEqBtn = document.createElement('button');
      clearEqBtn.type = 'button';
      clearEqBtn.className = 'btn btn-danger btn-sm';
      clearEqBtn.textContent = 'Vider objets';
      clearEqBtn.addEventListener('click', () => {
        atelier.schema.equipements = [];
        renderPitchSurface(canvasWrap, atelier.schema, true);
      });
      toolbar.appendChild(clearEqBtn);

      schemaCol.appendChild(toolbar);
    }

    const canvasWrap = document.createElement('div');
    canvasWrap.className = 'pitch-canvas-wrap';
    renderPitchSurface(canvasWrap, atelier.schema, editable);
    schemaCol.appendChild(canvasWrap);

    const zoomBtn = document.createElement('button');
    zoomBtn.type = 'button';
    zoomBtn.className = 'btn btn-outline btn-sm mt-sm';
    zoomBtn.textContent = 'Agrandir le schéma';
    zoomBtn.addEventListener('click', () => openSchemaModal(atelier));
    schemaCol.appendChild(zoomBtn);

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
    card.appendChild(grid);
    container.appendChild(card);
  });
}

function renderPitchSurface(container, schema, editable) {
  container.innerHTML = '';

  const svgLines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svgLines.setAttribute('viewBox', '0 0 100 75');
  svgLines.classList.add('pitch-lines');

  let linesMarkup = `<rect x="3" y="3" width="94" height="69" fill="none" stroke="rgba(255,255,255,0.85)" stroke-width="0.7" />`;
  if (schema.demiTerrain) {
    linesMarkup += `
      <line x1="3" y1="37.5" x2="97" y2="37.5" stroke="rgba(255,255,255,0.85)" stroke-width="0.7" />
      <circle cx="50" cy="37.5" r="9" fill="none" stroke="rgba(255,255,255,0.85)" stroke-width="0.7" />
      <rect x="25" y="3" width="50" height="14" fill="none" stroke="rgba(255,255,255,0.85)" stroke-width="0.7" />
      <rect x="25" y="58" width="50" height="14" fill="none" stroke="rgba(255,255,255,0.85)" stroke-width="0.7" />
    `;
  }
  svgLines.innerHTML = linesMarkup;
  container.appendChild(svgLines);

  const svgArrows = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svgArrows.setAttribute('viewBox', '0 0 100 75');
  svgArrows.classList.add('pitch-arrows-layer');

  const defs = `<defs>
    <marker id="arrowHeadGold" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto">
      <path d="M0,0 L4,2 L0,4 Z" fill="#C5A059" />
    </marker>
  </defs>`;

  const arrowsSvg = (schema.fleches || []).map((f) => {
    const x1 = Number(f.x1 ?? 20);
    const y1 = Number(f.y1 ?? 50);
    const x2 = Number(f.x2 ?? 70);
    const y2 = Number(f.y2 ?? 50);
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#C5A059" stroke-width="1.1" marker-end="url(#arrowHeadGold)" />`;
  }).join('');

  svgArrows.innerHTML = defs + arrowsSvg;
  container.appendChild(svgArrows);

  (schema.equipements || []).forEach((eq) => {
    const el = document.createElement('div');
    el.className = 'pitch-item' + (editable ? '' : ' readonly');
    el.style.left = `${eq.x}%`;
    el.style.top = `${eq.y}%`;
    el.textContent = eq.type;

    if (editable) {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const rect = container.getBoundingClientRect();
        const onMove = (moveEvt) => {
          const nx = Math.max(5, Math.min(95, ((moveEvt.clientX - rect.left) / rect.width) * 100));
          const ny = Math.max(5, Math.min(95, ((moveEvt.clientY - rect.top) / rect.height) * 100));
          eq.x = Number(nx.toFixed(1));
          eq.y = Number(ny.toFixed(1));
          el.style.left = `${eq.x}%`;
          el.style.top = `${eq.y}%`;
        };
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });
    }

    container.appendChild(el);
  });
}

function openSchemaModal(atelier) {
  document.getElementById('schemaModalTitle').textContent = atelier.nom || 'Schéma de l\'atelier';
  const body = document.getElementById('schemaModalBody');
  body.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'pitch-canvas-wrap';
  renderPitchSurface(wrap, atelier.schema || { demiTerrain: true, equipements: [], fleches: [] }, false);
  body.appendChild(wrap);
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
  theme.seances.push({ id, titre: titre.trim(), ateliers: [] });
  state.selectedSeanceId = id;
  renderSeancesTabs(theme);
  renderAteliersForCurrentSeance();
  populateEvalSelectors();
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
  populateEvalSelectors();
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
   RENFORCEMENT / PLIOMÉTRIE & QUOTA
   ========================= */

function getExercisesForCurrentFormat() {
  return state.renforcement.filter((ex) => Number(ex.formatMin) === Number(state.renfoFormat));
}

function renderRenforcementTab() {
  const isActive = Boolean(state.timerRunning || state.sessionLoggedStart);
  document.getElementById('renfoSetupView').classList.toggle('hidden', isActive);
  document.getElementById('renfoActiveView').classList.toggle('hidden', !isActive);

  const banner = document.getElementById('quotaBanner');
  const completed = Number(state.quota.completedCount || 0);
  const maxQuota = Number(state.quota.maxQuota || 3);
  const blocked = completed >= maxQuota;

  if (blocked) {
    banner.className = 'quota-card quota-alert';
    banner.textContent = `Trop de séances faites. Il faut se reposer ! (${completed}/${maxQuota} cette semaine civile)`;
  } else {
    banner.className = 'quota-card';
    banner.textContent = `Quota semaine civile : ${completed} / ${maxQuota} séance(s) terminée(s).`;
  }

  const exos = getExercisesForCurrentFormat();
  document.getElementById('setupExerciseCount').textContent =
    `${exos.length} séquence(s) • Format ${state.renfoFormat} min`;

  const first = exos[0];
  document.getElementById('previewMoveTitle').textContent = first ? first.titre : 'Aucun exercice';
  document.getElementById('previewMoveDiagram').innerHTML = first
    ? (first.schemaMouvement || '')
    : '';
  document.getElementById('previewMoveConsigne').textContent = first ? (first.consigne || '') : '';

  const listEl = document.getElementById('renfoExercisesList');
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

  if (isActive) {
    renderActiveFocusScreen();
  }
}

function renderActiveFocusScreen() {
function renderActiveFocusScreen() {
  const exos = getExercisesForCurrentFormat();
  const total = Math.max(1, exos.length);
  const idx = state.currentExerciseIndex % total;
  const current = exos[idx] || { titre: 'EXERCICE', schemaMouvement: '' };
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

  document.getElementById('activeSessionTitle').textContent = `Séance Plio - ${state.renfoFormat} min`;
  document.getElementById('activeSequenceLabel').textContent = `Séquence ${idx + 1}/${total}`;

  const barEl = document.getElementById('activeProgressBar');
  barEl.innerHTML = '';
  for (let i = 0; i < total; i++) {
    const seg = document.createElement('div');
    seg.className = 'seq-seg' + (i < idx ? ' done' : i === idx ? ' current' : '');
    barEl.appendChild(seg);
  }

  const isEffort = state.timerPhase === 'EFFORT';
  const duration = isEffort ? 45 : 30;
  const ratio = Math.max(0, Math.min(1, state.timerSeconds / duration));

  const phaseEl = document.getElementById('activePhaseBanner');
  phaseEl.textContent = isEffort ? 'EFFORT' : 'RÉCUPÉRATION';
  phaseEl.classList.toggle('is-recup', !isEffort);

  // Mise à jour de l'arc SVG et du curseur
  const circumference = 2 * Math.PI * 78; // ~490.09
  const progressCircle = document.getElementById('clockProgressCircle');
  const knobGroup = document.getElementById('clockKnobGroup');
  const knobDot = document.getElementById('clockKnobDot');

  if (progressCircle) {
    progressCircle.setAttribute('stroke', isEffort ? 'url(#clockGradEffort)' : 'url(#clockGradRecup)');
    progressCircle.style.strokeDasharray = String(circumference);
    progressCircle.style.strokeDashoffset = String(circumference * (1 - ratio));
  }

  if (knobGroup && knobDot) {
    const angle = 360 * ratio;
    knobGroup.setAttribute('transform', `rotate(${angle} 100 100)`);
    knobDot.setAttribute('fill', isEffort ? '#003B5C' : '#C5A059');
  }

  const clockWrap = document.getElementById('activeClockWrap');
  if (clockWrap) {
    clockWrap.classList.toggle('is-effort', isEffort);
    clockWrap.classList.toggle('is-recup', !isEffort);
    clockWrap.classList.toggle('is-paused', !state.timerRunning);
    clockWrap.classList.toggle('is-urgent', state.timerRunning && state.timerSeconds <= 5);

    if (phaseChanged || seqChanged) {
      clockWrap.classList.remove('phase-pulse');
      void clockWrap.offsetWidth;
      clockWrap.classList.add('phase-pulse');
    }
  }

  const numEl = document.getElementById('activeCountdownNumber');
  numEl.textContent = String(state.timerSeconds);
  if (secondChanged) {
    numEl.classList.remove('tick-pop');
    void numEl.offsetWidth;
    numEl.classList.add('tick-pop');
  }

  document.getElementById('clockSubLabel').textContent = isEffort ? 'EFFORT' : 'RÉCUP';

  const nameEl = document.getElementById('activeExerciseName');
  const schemaCard = document.querySelector('.schema-card-focus');
  nameEl.textContent = isEffort
    ? String(current.titre || '').toUpperCase()
    : 'RÉCUPÉRATION ACTIVE';

  document.getElementById('activeNextUpBox').textContent = isEffort
    ? 'À suivre : Récupération (30s)'
    : `À suivre : ${nextExo.titre} (45s)`;

  document.getElementById('activeDiagramContainer').innerHTML =
    current.schemaMouvement || `<span class="muted">${escapeHtml(current.titre || '')}</span>`;

  if (seqChanged || phaseChanged) {
    [nameEl, schemaCard].forEach((el) => {
      if (!el) return;
      el.classList.remove('slide-swap');
      void el.offsetWidth;
      el.classList.add('slide-swap');
    });
  }

  document.getElementById('togglePauseActiveBtn').textContent = state.timerRunning ? 'Pause' : 'Reprendre';
      }
  

async function startRenfoTimer() {
  if (Number(state.quota.completedCount || 0) >= Number(state.quota.maxQuota || 3)) {
    showToast('Trop de séances faites. Il faut se reposer !');
    return;
  }

  if (!state.sessionLoggedStart && state.user) {
    state.sessionLoggedStart = true;
    callApi('logRenfo', { formatMin: state.renfoFormat, statut: 'LANCEE' }).catch(() => {});
  }

  document.getElementById('renfoSetupView').classList.add('hidden');
  document.getElementById('renfoActiveView').classList.remove('hidden');

  if (state.timerRunning) {
    renderActiveFocusScreen();
    return;
  }

  state.timerRunning = true;
  renderActiveFocusScreen();

  clearInterval(state.timerInterval);
  state.timerInterval = setInterval(() => {
    state.timerSeconds--;
    if (state.timerSeconds <= 0) {
      if (state.timerPhase === 'EFFORT') {
        state.timerPhase = 'RECUP';
        state.timerSeconds = 30;
      } else {
        state.timerPhase = 'EFFORT';
        state.timerSeconds = 45;
        state.currentExerciseIndex++;
      }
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
   ÉVALUATIONS PAR SÉANCE (ADMIN)
   ========================= */

function populateEvalSelectors() {
  if (!isAdmin()) return;
  const themeSel = document.getElementById('evalThemeSelect');
  themeSel.innerHTML = '';
  state.themes.forEach((t) => {
    const opt = document.createElement('option');
    opt.value = t.id;
    opt.textContent = t.titre || t.id;
    themeSel.appendChild(opt);
  });
  populateEvalSeances();
}

function populateEvalSeances() {
  const themeId = document.getElementById('evalThemeSelect').value;
  const seanceSel = document.getElementById('evalSeanceSelect');
  seanceSel.innerHTML = '';
  const theme = state.themes.find((t) => t.id === themeId);
  const seances = theme && Array.isArray(theme.seances) ? theme.seances : [];
  seances.forEach((s) => {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = s.titre || s.id;
    seanceSel.appendChild(opt);
  });
}

function renderEvalTable() {
  if (!isAdmin()) return;
  const tbody = document.getElementById('evalTableBody');
  tbody.innerHTML = '';

  const joueuses = state.comptes.filter((c) => c.role === 'JOUEUSE');
  joueuses.forEach((j) => {
    const tr = document.createElement('tr');
    tr.dataset.joueuse = j.identifiant;

    const avatarHtml = j.photo
      ? `<img src="${escapeAttr(j.photo)}" class="avatar-sm" alt="" />`
      : `<span class="avatar-initials-sm">${escapeHtml(j.identifiant.slice(0, 2).toUpperCase())}</span>`;

    const criteresHtml = CRITERES.map((c) => `
      <td>
        <input type="number" min="1" max="10" value="7" class="score-input" data-crit="${c.key}" />
      </td>
    `).join('');

    tr.innerHTML = `
      <td class="player-cell">
        <div class="row gap-sm">
          ${avatarHtml}
          <strong>${escapeHtml(j.identifiant)}</strong>
        </div>
      </td>
      <td>
        <input type="checkbox" class="presence-cb" checked />
      </td>
      ${criteresHtml}
    `;

    const cb = tr.querySelector('.presence-cb');
    const inputs = Array.from(tr.querySelectorAll('.score-input'));
    const syncPresence = () => {
      inputs.forEach((inp) => {
        inp.disabled = !cb.checked;
      });
    };
    cb.addEventListener('change', syncPresence);
    syncPresence();

    tbody.appendChild(tr);
  });
}

async function saveEvaluations() {
  if (!isAdmin()) return;
  const dateSeance = document.getElementById('evalDateInput').value;
  const themeId = document.getElementById('evalThemeSelect').value;
  const seanceId = document.getElementById('evalSeanceSelect').value;

  if (!dateSeance || !seanceId) {
    showToast('Choisis une date et une séance.');
    return;
  }

  const evaluations = [];
  document.querySelectorAll('#evalTableBody tr').forEach((tr) => {
    const identifiantJoueuse = tr.dataset.joueuse;
    const presente = tr.querySelector('.presence-cb').checked;
    const row = { identifiantJoueuse, presente };
    CRITERES.forEach((c) => {
      const inp = tr.querySelector(`.score-input[data-crit="${c.key}"]`);
      row[c.key] = presente ? Number(inp.value || 5) : null;
    });
    evaluations.push(row);
  });

  try {
    const res = await callApi('saveEvaluations', {
      dateSeance,
      themeId,
      seanceId,
      evaluations
    });
    if (res.ok) {
      showToast('Évaluations enregistrées.');
    } else {
      showToast(res.error || 'Erreur d’enregistrement.');
    }
  } catch (e) {
    showToast('Erreur réseau.');
  }
}

/* =========================
   COMPTES, CHARTE & RENFO ADMIN
   ========================= */

function renderComptesList() {
  if (!isAdmin()) return;
  const wrap = document.getElementById('comptesList');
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
          renderEvalTable();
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
          renderEvalTable();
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
      renderEvalTable();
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

function renderAdminRenfoList() {
  if (!isAdmin()) return;
  const wrap = document.getElementById('adminRenfoList');
  wrap.innerHTML = '';

  state.renforcement.forEach((ex) => {
    const row = document.createElement('div');
    row.className = 'card';
    row.innerHTML = `
      <div class="grid-2">
        <label class="field">
          <span>Format (10, 15, 20 min)</span>
          <select class="ex-format">
            <option value="10" ${Number(ex.formatMin) === 10 ? 'selected' : ''}>10 min</option>
            <option value="15" ${Number(ex.formatMin) === 15 ? 'selected' : ''}>15 min</option>
            <option value="20" ${Number(ex.formatMin) === 20 ? 'selected' : ''}>20 min</option>
          </select>
        </label>
        <label class="field">
          <span>Titre de l'exercice</span>
          <input type="text" class="ex-titre" value="${escapeAttr(ex.titre || '')}" />
        </label>
      </div>
      <label class="field mt-sm">
        <span>Consigne</span>
        <input type="text" class="ex-consigne" value="${escapeAttr(ex.consigne || '')}" />
      </label>
      <button type="button" class="btn btn-danger btn-sm mt-sm">Supprimer</button>
    `;

    row.querySelector('.ex-format').addEventListener('change', (e) => {
      ex.formatMin = Number(e.target.value);
    });
    row.querySelector('.ex-titre').addEventListener('input', (e) => {
      ex.titre = e.target.value;
    });
    row.querySelector('.ex-consigne').addEventListener('input', (e) => {
      ex.consigne = e.target.value;
    });
    row.querySelector('button').addEventListener('click', () => {
      const idx = state.renforcement.indexOf(ex);
      if (idx !== -1) state.renforcement.splice(idx, 1);
      renderAdminRenfoList();
    });

    wrap.appendChild(row);
  });
}

function addAdminRenfoExercise() {
  if (!isAdmin()) return;
  state.renforcement.push({
    formatMin: state.renfoFormat,
    titre: 'Nouvel exercice',
    effortSec: 45,
    recupSec: 30,
    schemaMouvement: '',
    consigne: '',
    ordre: state.renforcement.length + 1
  });
  renderAdminRenfoList();
}

async function saveAdminRenfoExercises() {
  if (!isAdmin()) return;
  try {
    const res = await callApi('saveRenforcement', { exercices: state.renforcement });
    if (res.ok) {
      renderRenforcementTab();
      showToast('Exercices de renforcement enregistrés.');
    }
  } catch (e) {
    showToast('Erreur lors de l’enregistrement.');
  }
}

/* =========================
   COMPRESSION IMAGE & SÉCURITÉ
   ========================= */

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
