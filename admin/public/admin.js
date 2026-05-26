/**
 * Admin Chirotana — V1 sans authentification.
 *
 *  Vue Liste     : voir/rechercher les programmes
 *  Vue Création  : créer un programme (titre, type, durée, photo Storage)
 *  Vue Exercices : upload Cloudflare → chiro/exercices (clé push Firebase)
 *
 *  ⚠️ Tant que Firebase Auth n'est pas activée, n'expose pas l'URL Hosting publiquement.
 */

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.13.0/firebase-app.js';
import {
  getDatabase,
  ref,
  push,
  set,
  get,
  update,
  remove,
  child,
  onValue,
} from 'https://www.gstatic.com/firebasejs/10.13.0/firebase-database.js';
import {
  getStorage,
  ref as sRef,
  uploadBytesResumable,
  getDownloadURL,
  listAll,
  deleteObject,
} from 'https://www.gstatic.com/firebasejs/10.13.0/firebase-storage.js';
import {
  getFunctions,
  httpsCallable,
} from 'https://www.gstatic.com/firebasejs/10.13.0/firebase-functions.js';
import { mergeDiscoverRtdb } from './discoverMerge.mjs';

// ─── Firebase init ────────────────────────────────────────────────────────────
const firebaseConfig = {
  apiKey: 'AIzaSyB_Bq2bXiNZcZD-0RmwwGY5D1KOlzwwtrY',
  authDomain: 'courses-ec4d7.firebaseapp.com',
  databaseURL: 'https://courses-ec4d7.firebaseio.com',
  projectId: 'courses-ec4d7',
  storageBucket: 'courses-ec4d7.appspot.com',
  messagingSenderId: '133551738323',
  appId: '1:133551738323:web:7c9ea881609aa5dff0b326',
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);
const storage = getStorage(app);
const functions = getFunctions(app, 'us-central1');

const fnGetUploadUrl = httpsCallable(functions, 'getCloudflareDirectUploadUrl');
const fnGetVideoStatus = httpsCallable(functions, 'getCloudflareVideoStatus');
const fnDeleteVideo = httpsCallable(functions, 'deleteCloudflareVideo');
const fnUpdateThumbTs = httpsCallable(functions, 'updateCloudflareThumbnailTimestamp');

// ─── State ────────────────────────────────────────────────────────────────────
const state = {
  programs: {}, // { [id]: program }
  filter: 'all',
  currentProgramId: null,
  // Pages d'accueil (catégories)
  categories: {}, // { [key]: category }
  currentCategoryKey: null,
  /** Données `chiro/footer` (contact bas d'accueil app). */
  footer: {},
  /** Données `chiro/checkoutPayment` (coordonnées paiement modal souscription app). */
  checkoutPayment: {},
  /** Données `chiro/discover` (section Découvrez-nous + modals). */
  discover: {},
  activeTab: 'programs',
  /** Vidéos exercices (`chiro/exercices`). */
  exercices: {},
  // Souscriptions (toutes confondues, aplaties)
  users: {}, // { [uid]: user } — pour résoudre nom/email côté admin
  subscriptions: [], // [{ uid, subId, ...subData, _user, _programTitre }]
  subFilter: 'all', // 'all' | 'pending' | 'paid' | 'expired'
};

const DEFAULT_PACKAGE_MODAL = {
  bullets: [
    '14 vidéos Matin / Soir',
    'Suivis de votre progression',
    '1 appareil uniquement',
  ],
  prescribedLineTemplate: 'Exercices adaptés prescrits par {{name}}',
  priceValue: '120.000 Ar',
  priceHint: 'pour 10 jours',
  footerPrefix: 'Programmes et exercices effectués par',
  subscribeButtonLabel: 'Souscrire',
  closeButtonLabel: 'Fermer',
  avatarUrlByType: { mobilite: '', 'femme-enceinte': '' },
};

const REPO_GROSSESSE_ID = 'repo_grossesse';
const REPO_ALLAITEMENT_ID = 'repo_allaitement';

const FEMME_REPO_SPECS = [
  {
    id: REPO_GROSSESSE_ID,
    titre: 'Programme Grossesse',
    type: 'grossesse',
    duree_jours: 275,
    defaultBullets: [
      'Vidéos à suivre à ton rythme pendant la grossesse',
      'Sélectionnées par ton praticien — sans ordre imposé',
      'Accès pour toute la durée du programme (9 mois)',
    ],
    priceValue: '—',
    priceHint: 'pour 9 mois (275 j)',
  },
  {
    id: REPO_ALLAITEMENT_ID,
    titre: 'Programme Allaitement',
    type: 'allaitement',
    duree_jours: 90,
    defaultBullets: [
      'Vidéos libres pendant l’allaitement',
      'Sélectionnées par ton praticien — sans ordre imposé',
      'Accès pour toute la durée du programme (3 mois)',
    ],
    priceValue: '—',
    priceHint: 'pour 3 mois (90 j)',
  },
];

function isCanonicalFemmeRepoId(id) {
  return id === REPO_GROSSESSE_ID || id === REPO_ALLAITEMENT_ID;
}

function buildDefaultFemmeRepo(spec) {
  return {
    titre: spec.titre,
    type: spec.type,
    structure: 'flat',
    duree_jours: spec.duree_jours,
    photo: '',
    videos: {},
    subscriptionPackageModal: {
      bullets: [...spec.defaultBullets],
      prescribedLineTemplate: DEFAULT_PACKAGE_MODAL.prescribedLineTemplate,
      priceValue: spec.priceValue,
      priceHint: spec.priceHint,
      footerPrefix: DEFAULT_PACKAGE_MODAL.footerPrefix,
      subscribeButtonLabel: DEFAULT_PACKAGE_MODAL.subscribeButtonLabel,
      closeButtonLabel: 'Fermer',
      avatarUrlByType: { mobilite: '', 'femme-enceinte': '' },
    },
  };
}

async function ensureFemmeReposIfMissing() {
  for (const spec of FEMME_REPO_SPECS) {
    if (state.programs?.[spec.id]) continue;
    try {
      await set(ref(db, `chiro/programs/${spec.id}`), buildDefaultFemmeRepo(spec));
    } catch (e) {
      console.error('[femme repos]', e);
    }
  }
}

async function openFemmeRepoFromList(repoId) {
  await ensureFemmeReposIfMissing();
  let s;
  try {
    s = await get(ref(db, `chiro/programs/${repoId}`));
  } catch (e) {
    toast(`Erreur : ${e.message}`, { error: true });
    return;
  }
  const val = s.val();
  if (!val) {
    toast('Dépôt introuvable.', { error: true });
    return;
  }
  state.programs[repoId] = val;
  openProgram(repoId);
}

// ─── DOM helpers ──────────────────────────────────────────────────────────────
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const views = {
  list: $('#viewList'),
  create: $('#viewCreate'),
  edit: $('#viewEdit'),
  categories: $('#viewCategories'),
  editCategory: $('#viewEditCategory'),
  exercises: $('#viewExercises'),
  users: $('#viewUsers'),
  subscriptions: $('#viewSubscriptions'),
};

function showView(name) {
  Object.entries(views).forEach(([k, el]) => {
    el.hidden = k !== name;
  });
  window.scrollTo({ top: 0, behavior: 'instant' });
}

/** Bascule l'onglet de premier niveau (Programmes / Pages d'accueil). */
function setActiveTab(tab) {
  state.activeTab = tab;
  $$('#adminTabs .adminTab').forEach((b) => {
    b.classList.toggle('adminTab--active', b.dataset.tab === tab);
  });
  if (tab === 'programs') {
    showView('list');
  } else if (tab === 'categories') {
    showView('categories');
    renderCategoriesList();
    renderDiscoverForm();
    renderFooterForm();
    renderCheckoutPaymentForm();
  } else if (tab === 'exercises') {
    showView('exercises');
    renderExercicesList();
  } else if (tab === 'users') {
    showView('users');
    renderUsersList();
  } else if (tab === 'subscriptions') {
    showView('subscriptions');
    renderSubscriptionsList();
  }
}

$$('#adminTabs .adminTab').forEach((b) => {
  b.addEventListener('click', () => setActiveTab(b.dataset.tab));
});

$('#exercicesGrid')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action="delete-exercise"]');
  if (!btn?.dataset?.id) return;
  e.stopPropagation();
  deleteExerciseById(btn.dataset.id);
});

let toastTimer = null;
function toast(msg, { error = false } = {}) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.toggle('toast--error', !!error);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 3500);
}

function setStatus(label, kind = 'muted') {
  const el = $('#appStatus');
  el.textContent = label;
  el.className = `pill pill--${kind}`;
}

// ─── `chiro/app_active` : false = maintenance sur l’app mobile ─────────────────
function attachAppActiveListener() {
  const r = ref(db, 'chiro/app_active');
  onValue(
    r,
    (snap) => {
      const active = snap.val() !== false;
      const input = $('#toggleAppActive');
      if (input) {
        input.disabled = false;
        input.checked = active;
      }
    },
    (err) => {
      console.error(err);
      toast(`Erreur RTDB (app_active) : ${err.message}`, { error: true });
    },
  );
}

// ─── Programmes : load & render liste ─────────────────────────────────────────
function attachProgramsListener() {
  const programsRef = ref(db, 'chiro/programs');
  onValue(
    programsRef,
    async (snap) => {
      state.programs = snap.val() || {};
      await ensureFemmeReposIfMissing();
      renderProgramsList();
      setStatus('Connecté', 'mobilite');
    },
    (err) => {
      console.error(err);
      setStatus('Erreur RTDB', 'femme-enceinte');
      toast(`Erreur RTDB : ${err.message}`, { error: true });
    },
  );
}

// ─── Exercices (chiro/exercices, upload Cloudflare comme les programmes) ─────
function attachExercicesListener() {
  const exRef = ref(db, 'chiro/exercices');
  onValue(
    exRef,
    (snap) => {
      state.exercices = snap.val() || {};
      renderExercicesList();
      if (!$('#assignExerciseModal').hidden) renderAssignExerciseList();
    },
    (err) => {
      console.error(err);
      toast(`Erreur RTDB (exercices) : ${err.message}`, { error: true });
    },
  );
}

function renderExercicesList() {
  const grid = $('#exercicesGrid');
  const empty = $('#exercicesEmpty');
  if (!grid || !empty) return;

  const items = Object.entries(state.exercices);
  grid.querySelectorAll('.exercise-card').forEach((n) => n.remove());

  if (items.length === 0) {
    empty.hidden = false;
    return;
  }
  empty.hidden = true;

  items.sort((a, b) => {
    const ta = Number(a[1]?.createdAt) || 0;
    const tb = Number(b[1]?.createdAt) || 0;
    return tb - ta;
  });

  for (const [id, ex] of items) {
    const card = document.createElement('div');
    card.className = 'program-card exercise-card';
    const titre = escapeHtml(ex?.titre || '(Sans titre)');
    const vidUrl = String(ex?.videoUrl || '');
    const vignette = ex?.vignette ? String(ex.vignette) : '';
    const dur = Number(ex?.duree_minutes) || 0;
    const vidEscaped = escapeAttr(vidUrl);
    const idEscaped = escapeHtml(id);
    const listThumb = vignette || deriveCloudflareThumbnailUrl(vidUrl) || '';
    const photoStyle = listThumb
      ? `background-image:url('${escapeAttr(listThumb)}')`
      : '';
    const photoClass = listThumb
      ? 'program-card__photo exercise-card__photo'
      : 'program-card__photo exercise-card__photo exercise-card__photo--empty';
    card.innerHTML = `
      <div class="${photoClass}" style="${photoStyle}" role="img" aria-label=""></div>
      <div class="program-card__body">
        <h3 class="program-card__title">${titre}</h3>
        <div class="program-card__meta">~${dur} min • id <code>${idEscaped}</code></div>
        <p style="margin-top:10px;font-size:14px">
          <a href="${vidEscaped}" target="_blank" rel="noopener noreferrer">Ouvrir la vidéo (Cloudflare)</a>
        </p>
      </div>
      <div class="program-card__footer">
        <button type="button" class="btn btn--danger-ghost btn--small" data-action="delete-exercise" data-id="${escapeAttr(id)}">Supprimer</button>
      </div>
    `;
    grid.appendChild(card);
  }
}

async function deleteExerciseById(exerciseId) {
  const ex = state.exercices[exerciseId];
  if (!ex) return;
  const ok = confirm(
    `Supprimer l'exercice « ${ex.titre || exerciseId} » ?\n\n` +
      `• entrée RTDB chiro/exercices/${exerciseId}\n` +
      `• vidéo Cloudflare\n` +
      `• fichiers Storage sous chiro/exercices/${exerciseId}/ (vignette)`,
  );
  if (!ok) return;
  toast('Suppression…');
  const uid = extractCloudflareUid(ex.videoUrl);
  if (uid) {
    try {
      await fnDeleteVideo({ uid });
    } catch (e) {
      console.warn('[deleteCloudflareVideo] exercice', e);
    }
  }
  try {
    await deleteStorageFolderRecursive(sRef(storage, `chiro/exercices/${exerciseId}`));
  } catch (e) {
    console.warn('[storage] exercice cleanup', e);
  }
  try {
    await remove(ref(db, `chiro/exercices/${exerciseId}`));
    toast('✓ Exercice supprimé');
  } catch (e) {
    console.error(e);
    toast(`Suppression RTDB : ${e.message}`, { error: true });
  }
}

function countFlatVideos(program) {
  const v = program?.videos;
  if (!v || typeof v !== 'object') return 0;
  return Object.values(v).filter((x) => x && typeof x === 'object' && String(x.videoUrl ?? '').trim()).length;
}

function updateProgramsListChrome() {
  const btn = $('#btnNewProgram');
  const sub = $('#programsPageSub');
  if (btn) btn.hidden = state.filter === 'femme-enceinte';
  if (sub) {
    if (state.filter === 'femme-enceinte') {
      sub.textContent =
        'Grossesse et allaitement : deux dépôts fixes — ajoute des vidéos sans calendrier par jour (275 j et 90 j).';
    } else if (state.filter === 'mobilite') {
      sub.textContent = 'Mobilité : programmes structurés par jour (vidéos Matin / Soir).';
    } else {
      sub.textContent =
        'Tous les programmes mobilité ; les dépôts grossesse / allaitement sont dans l’onglet dédié.';
    }
  }
}

function renderProgramsList() {
  const grid = $('#programsGrid');
  const empty = $('#programsEmpty');
  updateProgramsListChrome();

  grid.querySelectorAll('.program-card').forEach((n) => n.remove());

  if (state.filter === 'femme-enceinte') {
    empty.hidden = true;
    for (const spec of FEMME_REPO_SPECS) {
      const p = state.programs[spec.id];
      const nVid = p ? countFlatVideos(p) : 0;
      const photoUrl = p?.photo?.trim?.() ? escapeAttr(p.photo.trim()) : '';
      const photoClass = photoUrl ? 'program-card__photo' : 'program-card__photo program-card__photo--empty';
      const photoStyle = photoUrl ? `background-image:url('${photoUrl}')` : '';
      const card = document.createElement('div');
      card.className = 'program-card';
      card.innerHTML = `
        <div class="${photoClass}" style="${photoStyle}" role="img" aria-label=""></div>
        <div class="program-card__body">
          <span class="pill pill--${escapeAttr(spec.type)}">${escapeHtml(typeLabel(spec.type))}</span>
          <h3 class="program-card__title">${escapeHtml(spec.titre)}</h3>
          <div class="program-card__meta">${spec.duree_jours} jours • ${nVid} vidéo(s) — liste libre</div>
        </div>
        <div class="program-card__footer">
          <button class="btn btn--ghost btn--small" type="button" data-action="open-femme-repo" data-repo-id="${escapeAttr(spec.id)}">Gérer les vidéos</button>
        </div>
      `;
      card.querySelector('[data-action="open-femme-repo"]')?.addEventListener('click', (ev) => {
        ev.stopPropagation();
        void openFemmeRepoFromList(spec.id);
      });
      grid.appendChild(card);
    }
    return;
  }

  const items = Object.entries(state.programs).filter(([id]) => !isCanonicalFemmeRepoId(id));
  const filtered = items.filter(([, p]) => state.filter === 'all' || p.type === state.filter);

  if (filtered.length === 0) {
    empty.hidden = false;
    empty.textContent =
      items.length === 0 && state.filter !== 'all'
        ? 'Aucun programme dans cette catégorie.'
        : items.length === 0
          ? 'Aucun programme pour le moment.'
          : 'Aucun programme dans cette catégorie.';
    return;
  }
  empty.hidden = true;

  filtered.forEach(([id, p]) => {
    const isFlat = p.structure === 'flat';
    const dayCount = Object.keys(p.jours ?? {}).length;
    const totalSlots = isFlat ? Object.keys(p.videos ?? {}).length || 0 : (Number(p.duree_jours) || 0) * 2;
    const filledSlots = isFlat ? countFlatVideos(p) : countFilledSlots(p);
    const metaLine = isFlat
      ? `${p.duree_jours || 0} jours (accès) • ${filledSlots} vidéo(s) — sans jour`
      : `${p.duree_jours || 0} jours • ${dayCount} jour(s) configuré(s) • ${filledSlots}/${totalSlots} vidéos`;
    const photoEsc = p.photo?.trim() ? escapeAttr(p.photo.trim()) : '';
    const photoClass = photoEsc ? 'program-card__photo' : 'program-card__photo program-card__photo--empty';
    const photoStyle = photoEsc ? `background-image:url('${photoEsc}')` : '';

    const card = document.createElement('div');
    card.className = 'program-card';
    card.dataset.id = id;
    card.innerHTML = `
      <div class="${photoClass}" style="${photoStyle}"></div>
      <div class="program-card__body">
        <span class="pill pill--${escapeAttr(p.type)}">${typeLabel(p.type)}</span>
        <h3 class="program-card__title">${escapeHtml(p.titre || '(Sans titre)')}</h3>
        <div class="program-card__meta">${metaLine}</div>
      </div>
      <div class="program-card__footer">
        <button class="btn btn--ghost btn--small" data-action="open" data-id="${id}">Ouvrir</button>
        <button class="btn btn--danger-ghost btn--small" data-action="delete" data-id="${id}">Supprimer</button>
      </div>
    `;
    card.addEventListener('click', (e) => {
      if (e.target.closest('[data-action="delete"]')) {
        e.stopPropagation();
        confirmDeleteProgram(id);
        return;
      }
      if (e.target.closest('[data-action="open"]') || !e.target.closest('button')) {
        openProgram(id);
      }
    });
    grid.appendChild(card);
  });
}

function countFilledSlots(program) {
  let n = 0;
  for (const day of Object.values(program.jours ?? {})) {
    if (day?.matin?.videoUrl) n++;
    if (day?.soir?.videoUrl) n++;
  }
  return n;
}

function typeLabel(type) {
  if (type === 'mobilite') return 'Mobilité';
  if (type === 'femme-enceinte') return 'Grossesse / allaitement';
  if (type === 'grossesse') return 'Grossesse';
  if (type === 'allaitement') return 'Allaitement';
  return type ?? '';
}

/** Texte d’aide : praticien imposé par le type (aligné sur l’app). */
function packagePractitionerHintLine(programType) {
  if (programType === 'femme-enceinte' || programType === 'grossesse' || programType === 'allaitement') {
    return 'Praticien affiché dans le modal (bas du texte + {{name}} dans le template) : Ando Andriantsitohaina — programme « Grossesse / allaitement ».';
  }
  return 'Praticien affiché dans le modal (bas du texte + {{name}} dans le template) : Pierre Monin — programme « Mobilité ».';
}

function getSelectedCreateProgramType() {
  const v = $('#formCreateProgram')?.elements?.type?.value;
  return v && String(v).trim() ? String(v).trim() : 'mobilite';
}

function syncCreateProgramPractitionerHint() {
  const el = $('#createProgPkgPractitionerHint');
  if (!el) return;
  el.textContent = packagePractitionerHintLine(getSelectedCreateProgramType());
}

// ─── Création : modal package (même schéma que l’édition) ────────────────────
function createCreateProgPkgBulletRow(text = '') {
  const row = document.createElement('div');
  row.className = 'pkg-bullet';
  row.innerHTML = `
    <input class="field-input" type="text" data-create-prog-pkg-bullet required placeholder="Ex. 14 vidéos Matin / Soir" value="${escapeAttr(text)}" />
    <button type="button" class="pkg-bullet__remove" aria-label="Retirer">Retirer</button>
  `;
  row.querySelector('.pkg-bullet__remove').addEventListener('click', () => {
    if ($('#createProgPkgBullets').children.length <= 1) {
      toast('Au moins une ligne à puce est obligatoire.', { error: true });
      return;
    }
    row.remove();
  });
  return row;
}

function seedCreateProgramPackageSection() {
  const wrap = $('#createProgPkgBullets');
  wrap.innerHTML = '';
  DEFAULT_PACKAGE_MODAL.bullets.forEach((b) => wrap.appendChild(createCreateProgPkgBulletRow(b)));
  const form = $('#formCreateProgram');
  form.elements['create_pkg_prescribedLineTemplate'].value = DEFAULT_PACKAGE_MODAL.prescribedLineTemplate;
  form.elements['create_pkg_priceValue'].value = DEFAULT_PACKAGE_MODAL.priceValue;
  form.elements['create_pkg_priceHint'].value = DEFAULT_PACKAGE_MODAL.priceHint;
  form.elements['create_pkg_footerPrefix'].value = DEFAULT_PACKAGE_MODAL.footerPrefix;
  form.elements['create_pkg_subscribeButtonLabel'].value = DEFAULT_PACKAGE_MODAL.subscribeButtonLabel;
  form.elements['create_pkg_avatarMobilite'].value = '';
  form.elements['create_pkg_avatarFemme'].value = '';
  $('#createProgPkgFileMobilite').value = '';
  $('#createProgPkgFileFemme').value = '';
  syncCreateProgramPractitionerHint();
}

function readCreateProgPkgBulletsFromForm() {
  return Array.from($('#createProgPkgBullets').querySelectorAll('[data-create-prog-pkg-bullet]'))
    .map((el) => el.value.trim())
    .filter((s) => s.length > 0);
}

function validateCreateProgramPackageModal(form) {
  const rawBullets = $('#createProgPkgBullets').querySelectorAll('[data-create-prog-pkg-bullet]');
  if (rawBullets.length === 0) return 'Ajoute au moins une ligne à puce pour le modal.';
  for (const el of rawBullets) {
    if (!el.value.trim()) return 'Chaque ligne à puce doit être remplie (ou retire la ligne vide).';
  }
  if (!form.elements['create_pkg_priceValue'].value.trim()) return 'Le montant affiché (prix) est obligatoire.';
  if (!form.elements['create_pkg_priceHint'].value.trim()) return 'Le complément prix est obligatoire.';
  if (!form.elements['create_pkg_footerPrefix'].value.trim()) return 'Le texte avant le nom du praticien est obligatoire.';
  if (!form.elements['create_pkg_subscribeButtonLabel'].value.trim()) return 'Le libellé du bouton principal est obligatoire.';
  return null;
}

function readCreateProgramPackageModalFromForm(form, avatarOverride = {}) {
  const bullets = readCreateProgPkgBulletsFromForm();
  return {
    bullets,
    prescribedLineTemplate: form.elements['create_pkg_prescribedLineTemplate'].value,
    priceValue: form.elements['create_pkg_priceValue'].value.trim(),
    priceHint: form.elements['create_pkg_priceHint'].value.trim(),
    footerPrefix: form.elements['create_pkg_footerPrefix'].value.trim(),
    subscribeButtonLabel: form.elements['create_pkg_subscribeButtonLabel'].value.trim(),
    closeButtonLabel: 'Fermer',
    avatarUrlByType: {
      mobilite: avatarOverride.mobilite ?? form.elements['create_pkg_avatarMobilite'].value.trim(),
      'femme-enceinte': avatarOverride['femme-enceinte'] ?? form.elements['create_pkg_avatarFemme'].value.trim(),
    },
  };
}

// ─── Création de programme ────────────────────────────────────────────────────
$('#btnNewProgram').addEventListener('click', () => {
  $('#formCreateProgram').reset();
  seedCreateProgramPackageSection();
  $('#createProgress').hidden = true;
  showView('create');
});

$('#btnCreateProgPkgAddBullet').addEventListener('click', () => {
  $('#createProgPkgBullets').appendChild(createCreateProgPkgBulletRow(''));
});

$('#formCreateProgram').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const submitBtn = $('#btnSubmitProgram');
  const data = new FormData(form);
  const titre = String(data.get('titre') || '').trim();
  const type = String(data.get('type') || 'mobilite');
  const duree_jours = Number(data.get('duree_jours') || 0);
  const photoFile = data.get('photo');

  if (!titre || !duree_jours || !(photoFile instanceof File) || photoFile.size === 0) {
    toast('Champs manquants.', { error: true });
    return;
  }

  const pkgErr = validateCreateProgramPackageModal(form);
  if (pkgErr) {
    toast(pkgErr, { error: true });
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Création…';

  try {
    const newRef = push(ref(db, 'chiro/programs'));
    const programId = newRef.key;

    $('#createProgress').hidden = false;
    updateProgress('#createProgressFill', null, 0, 'Optimisation de la photo…');
    const optimizedPhoto = await resizeImageFile(photoFile);
    const photoUrl = await uploadFileToStorage(
      optimizedPhoto,
      `chiro/programs/${programId}/photo.jpg`,
      (pct) => updateProgress('#createProgressFill', null, pct),
    );

    const avatarExtra = {};
    const fileMob = $('#createProgPkgFileMobilite').files?.[0];
    const fileFem = $('#createProgPkgFileFemme').files?.[0];
    if (fileMob && fileMob.size > 0) {
      updateProgress('#createProgressFill', null, 100, 'Optimisation avatar mobilité…');
      const optM = await resizeImageFile(fileMob, { maxSize: 512, quality: 0.88 });
      avatarExtra.mobilite = await uploadFileToStorage(
        optM,
        `chiro/programs/${programId}/subscription-modal-avatar-mobilite-${Date.now()}.jpg`,
      );
    }
    if (fileFem && fileFem.size > 0) {
      updateProgress('#createProgressFill', null, 100, 'Optimisation avatar femmes enceintes…');
      const optF = await resizeImageFile(fileFem, { maxSize: 512, quality: 0.88 });
      avatarExtra['femme-enceinte'] = await uploadFileToStorage(
        optF,
        `chiro/programs/${programId}/subscription-modal-avatar-femme-enceinte-${Date.now()}.jpg`,
      );
    }

    const subscriptionPackageModal = readCreateProgramPackageModalFromForm(form, avatarExtra);

    await set(newRef, {
      titre,
      type,
      duree_jours,
      photo: photoUrl,
      jours: {},
      subscriptionPackageModal,
    });

    toast('Programme créé ✓');
    state.currentProgramId = programId;
    openProgram(programId);
  } catch (err) {
    console.error(err);
    toast(`Erreur : ${err.message}`, { error: true });
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Créer le programme';
    $('#createProgress').hidden = true;
  }
});

// ─── Suppression d'un programme ───────────────────────────────────────────────
$('#btnDeleteProgramFromEdit').addEventListener('click', () => {
  if (state.currentProgramId) confirmDeleteProgram(state.currentProgramId);
});

// ─── Remplacement de la photo d'un programme ──────────────────────────────────
$('#btnEditProgramPhoto').addEventListener('click', () => {
  $('#editProgramPhotoFile').click();
});

$('#editProgramPhotoFile').addEventListener('change', async (e) => {
  const input = e.currentTarget;
  const file = input.files?.[0];
  input.value = '';
  if (!file || !state.currentProgramId) return;
  await replaceProgramPhoto(state.currentProgramId, file);
});

async function replaceProgramPhoto(programId, file) {
  const btn = $('#btnEditProgramPhoto');
  const originalLabel = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Optimisation…';
  try {
    const optimized = await resizeImageFile(file);
    btn.textContent = 'Upload…';
    // Nouveau chemin (timestamp) → URL différente → cache busté côté app et CDN.
    const path = `chiro/programs/${programId}/photo-${Date.now()}.jpg`;
    const url = await uploadFileToStorage(optimized, path);

    await update(ref(db), { [`chiro/programs/${programId}/photo`]: url });
    $('#editProgramPhoto').src = url;
    toast('✓ Photo mise à jour');
  } catch (err) {
    console.error(err);
    toast(`Échec : ${err.message}`, { error: true });
  } finally {
    btn.disabled = false;
    btn.textContent = originalLabel;
  }
}

function confirmDeleteProgram(programId) {
  if (isCanonicalFemmeRepoId(programId)) {
    toast('Les dépôts Grossesse et Allaitement ne peuvent pas être supprimés (vidéos uniquement).', {
      error: true,
    });
    return;
  }
  const p = state.programs[programId];
  if (!p) return;
  const ok = window.confirm(
    `Supprimer définitivement le programme "${p.titre || programId}" ?\n\n` +
      `Cela supprimera :\n` +
      `  • toutes les vidéos sur Cloudflare Stream\n` +
      `  • la photo et les vignettes sur Firebase Storage\n` +
      `  • l'entrée dans la Realtime Database`,
  );
  if (!ok) return;
  deleteProgramFully(programId);
}

async function deleteProgramFully(programId) {
  if (isCanonicalFemmeRepoId(programId)) {
    toast('Suppression du dépôt interdite.', { error: true });
    return;
  }
  const p = state.programs[programId];
  if (!p) return;

  toast(`Suppression de "${p.titre || programId}"…`);

  // 1) Supprimer toutes les vidéos Cloudflare en parallèle (idempotent côté Function)
  const cfUids = collectCloudflareUids(p);
  await Promise.allSettled(
    cfUids.map((uid) =>
      fnDeleteVideo({ uid }).catch((err) => {
        console.warn('[deleteCloudflareVideo] échec uid', uid, err);
      }),
    ),
  );

  // 2) Vider le dossier Storage du programme (photo + vignettes)
  try {
    await deleteStorageFolderRecursive(sRef(storage, `chiro/programs/${programId}`));
  } catch (e) {
    console.warn('[storage] cleanup partiel', e);
  }

  // 3) Retirer l'entrée RTDB
  try {
    await remove(ref(db, `chiro/programs/${programId}`));
  } catch (e) {
    console.error('[rtdb] suppression échouée', e);
    toast(`Suppression RTDB échouée : ${e.message}`, { error: true });
    return;
  }

  toast(`✓ "${p.titre || programId}" supprimé`);
  if (state.currentProgramId === programId) {
    state.currentProgramId = null;
    showView('list');
  }
}

function collectCloudflareUids(program) {
  const uids = new Set();
  for (const day of Object.values(program.jours ?? {})) {
    for (const slot of [day?.matin, day?.soir]) {
      const uid = extractCloudflareUid(slot?.videoUrl);
      if (uid) uids.add(uid);
    }
  }
  if (program.videos && typeof program.videos === 'object') {
    for (const v of Object.values(program.videos)) {
      const uid = extractCloudflareUid(v?.videoUrl);
      if (uid) uids.add(uid);
    }
  }
  return [...uids];
}

function extractCloudflareUid(videoUrl) {
  const m = String(videoUrl ?? '').match(/cloudflarestream\.com\/([a-f0-9]{32})/i);
  return m?.[1] ?? null;
}

/** URL de vignette Cloudflare Stream à partir d’une `videoUrl` de lecture. */
function deriveCloudflareThumbnailUrl(videoUrl) {
  const m = String(videoUrl ?? '').match(
    /https:\/\/(customer-[^/]+)\.cloudflarestream\.com\/([a-f0-9]{32})\//i,
  );
  if (!m) return null;
  return `https://${m[1]}.cloudflarestream.com/${m[2]}/thumbnails/thumbnail.jpg?height=480&fit=crop`;
}

async function deleteStorageFolderRecursive(folderRef) {
  const { items, prefixes } = await listAll(folderRef);
  await Promise.allSettled([
    ...items.map((it) => deleteObject(it)),
    ...prefixes.map((p) => deleteStorageFolderRecursive(p)),
  ]);
}

// ─── Édition / vue détail d'un programme ──────────────────────────────────────
function openProgram(programId) {
  state.currentProgramId = programId;
  renderEditView();
  showView('edit');
}

function renderFlatProgramEditor(p, container) {
  const hint = document.createElement('p');
  hint.className = 'page-sub';
  hint.style.marginBottom = '16px';
  hint.textContent =
    'Ajoute autant de vidéos que nécessaire — l’ordre d’affichage côté app suit les clés techniques (sans ordre « médical » imposé).';

  const addRow = document.createElement('div');
  addRow.style.marginBottom = '20px';
  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'btn btn--primary btn--small';
  addBtn.textContent = '+ Ajouter une vidéo';
  addBtn.addEventListener('click', () => {
    openUploadModal({
      programId: state.currentProgramId,
      uploadMode: 'flat',
      videoKey: '',
      day: 0,
      periode: 'flat',
      existing: null,
    });
  });
  addRow.appendChild(addBtn);
  container.appendChild(hint);
  container.appendChild(addRow);

  const entries = Object.entries(p.videos ?? {}).sort(([a], [b]) => a.localeCompare(b, 'fr'));
  if (entries.length === 0) {
    const em = document.createElement('p');
    em.className = 'user-detail-muted';
    em.style.marginTop = '8px';
    em.textContent = 'Aucune vidéo pour le moment.';
    container.appendChild(em);
    return;
  }
  for (const [videoKey, slot] of entries) {
    container.appendChild(renderFlatVideoRow(videoKey, slot));
  }
}

function renderFlatVideoRow(videoKey, slot) {
  const filled = !!slot?.videoUrl;
  const titre = slot?.titre ? escapeHtml(slot.titre) : '<em>Sans titre</em>';
  const meta = filled
    ? `${slot.duree_minutes ? `${slot.duree_minutes} min` : 'Durée auto'} • <a href="${escapeAttr(slot.videoUrl)}" target="_blank" rel="noreferrer">Lien</a> • <code class="users-key">${escapeHtml(videoKey)}</code>`
    : '';
  const cover = filled ? resolveSlotCoverUri(slot) : null;
  const cfUid = filled ? extractCloudflareUid(slot.videoUrl) : null;
  const thumbHtml = filled
    ? `
      <div class="slot__thumb">
        ${cover ? `<img src="${escapeAttr(cover)}" alt="" loading="lazy" />` : '<div class="slot__thumb-placeholder">▶</div>'}
        <div class="slot__thumb-tools">
          <button class="slot__thumb-edit" type="button" data-action="edit-flat-vignette" data-video-key="${escapeAttr(videoKey)}" aria-label="Modifier la vignette" title="Uploader une vignette personnalisée">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" aria-hidden="true">
              <path d="M4 7h3l2-2h6l2 2h3v12H4z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
              <circle cx="12" cy="13" r="3.5" stroke="currentColor" stroke-width="1.6"/>
            </svg>
            <span>Modifier</span>
          </button>
          ${
            cfUid
              ? `<button class="slot__thumb-edit slot__thumb-edit--auto" type="button" data-action="auto-flat-vignette" data-video-key="${escapeAttr(videoKey)}" data-uid="${escapeAttr(cfUid)}" aria-label="Vignette auto" title="Régénérer la vignette par défaut au milieu de la vidéo">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" aria-hidden="true">
              <path d="M12 5v3M12 16v3M5 12h3M16 12h3M7.05 7.05l2.12 2.12M14.83 14.83l2.12 2.12M7.05 16.95l2.12-2.12M14.83 9.17l2.12-2.12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
              <circle cx="12" cy="12" r="2.5" stroke="currentColor" stroke-width="1.6"/>
            </svg>
            <span>Auto</span>
          </button>`
              : ''
          }
        </div>
      </div>`
    : '';

  const wrap = document.createElement('div');
  wrap.className = 'day';
  wrap.innerHTML = `
    <h3 class="day__title">Vidéo</h3>
    <div class="day__slots">
      <div class="slot ${filled ? 'slot--filled' : ''}">
        ${thumbHtml}
        <div class="slot__body">
          <div class="slot__head">
            <span class="slot__period">Libre</span>
            <span class="slot__status ${filled ? 'slot__status--filled' : 'slot__status--empty'}">${filled ? '✓ Vidéo' : 'À uploader'}</span>
          </div>
          <p class="slot__title">${titre}</p>
          ${meta ? `<div class="slot__meta">${meta}</div>` : ''}
          <div class="slot__actions">
            <button class="btn btn--ghost btn--small" type="button" data-action="upload-flat-video" data-video-key="${escapeAttr(videoKey)}">${filled ? 'Remplacer' : 'Uploader'}</button>
            ${filled ? `<button class="btn btn--danger-ghost btn--small" type="button" data-action="delete-flat-video" data-video-key="${escapeAttr(videoKey)}">Supprimer</button>` : ''}
          </div>
        </div>
      </div>
    </div>
  `;

  wrap.querySelector('[data-action="upload-flat-video"]')?.addEventListener('click', () => {
    openUploadModal({
      programId: state.currentProgramId,
      uploadMode: 'flat',
      videoKey,
      day: 0,
      periode: 'flat',
      existing: slot,
    });
  });
  wrap.querySelector('[data-action="delete-flat-video"]')?.addEventListener('click', () => {
    void deleteFlatProgramVideo(state.currentProgramId, videoKey);
  });
  wrap.querySelector('[data-action="edit-flat-vignette"]')?.addEventListener('click', (ev) => {
    const btn = ev.currentTarget;
    openFlatVignettePicker({ button: btn, programId: state.currentProgramId, videoKey });
  });
  wrap.querySelector('[data-action="auto-flat-vignette"]')?.addEventListener('click', (ev) => {
    const btn = ev.currentTarget;
    regenerateFlatAutoVignette({
      button: btn,
      programId: state.currentProgramId,
      videoKey: btn.dataset.videoKey,
      uid: btn.dataset.uid,
    });
  });
  return wrap;
}

async function deleteFlatProgramVideo(programId, videoKey) {
  const p = state.programs[programId];
  const slot = p?.videos?.[videoKey];
  if (!slot) return;
  const ok = confirm(`Supprimer cette vidéo du dépôt ?\n\n${slot.titre || videoKey}`);
  if (!ok) return;
  const uid = extractCloudflareUid(slot.videoUrl);
  if (uid) {
    try {
      await fnDeleteVideo({ uid });
    } catch (e) {
      console.warn('[deleteCloudflareVideo] flat', e);
    }
  }
  try {
    await deleteStorageFolderRecursive(sRef(storage, `chiro/programs/${programId}/videos/${videoKey}`));
  } catch (e) {
    console.warn('[storage] flat video cleanup', e);
  }
  try {
    await remove(ref(db, `chiro/programs/${programId}/videos/${videoKey}`));
    toast('✓ Vidéo supprimée');
  } catch (e) {
    console.error(e);
    toast(`Erreur RTDB : ${e.message}`, { error: true });
  }
}

function openFlatVignettePicker({ button, programId, videoKey }) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.style.display = 'none';
  document.body.appendChild(input);
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.remove();
    if (!file || !programId || !videoKey) return;
    await replaceFlatVideoVignette({ button, programId, videoKey, file });
  });
  input.click();
}

async function replaceFlatVideoVignette({ button, programId, videoKey, file }) {
  const labelEl = button.querySelector('span');
  const originalLabel = labelEl?.textContent ?? 'Modifier';
  button.disabled = true;
  if (labelEl) labelEl.textContent = 'Optimisation…';
  try {
    const optimized = await resizeImageFile(file);
    if (labelEl) labelEl.textContent = 'Upload…';
    const path = `chiro/programs/${programId}/videos/${videoKey}/vignette-${Date.now()}.jpg`;
    const url = await uploadFileToStorage(optimized, path);
    await update(ref(db), {
      [`chiro/programs/${programId}/videos/${videoKey}/vignette`]: url,
    });
    toast('✓ Vignette mise à jour');
  } catch (err) {
    console.error(err);
    toast(`Échec : ${err.message}`, { error: true });
    button.disabled = false;
    if (labelEl) labelEl.textContent = originalLabel;
    return;
  }
  button.disabled = false;
  if (labelEl) labelEl.textContent = originalLabel;
}

async function regenerateFlatAutoVignette({ button, programId, videoKey, uid }) {
  if (!uid) {
    toast('Cloudflare uid introuvable.', { error: true });
    return;
  }
  const labelEl = button.querySelector('span');
  const originalLabel = labelEl?.textContent ?? 'Auto';
  button.disabled = true;
  if (labelEl) labelEl.textContent = '…';
  try {
    await fnUpdateThumbTs({ uid, pct: 0.5 });
    if (labelEl) labelEl.textContent = 'Génération…';
    await sleep(4000);
    const base = `chiro/programs/${programId}/videos/${videoKey}`;
    await update(ref(db), {
      [`${base}/vignette`]: null,
      [`${base}/vignetteVersion`]: Date.now(),
    });
    try {
      const folder = sRef(storage, `chiro/programs/${programId}/videos/${videoKey}`);
      const { items } = await listAll(folder);
      await Promise.allSettled(
        items.filter((it) => it.name.startsWith('vignette')).map((it) => deleteObject(it)),
      );
    } catch (e) {
      console.warn('[storage] cleanup vignette flat ignoré', e);
    }
    toast('✓ Vignette auto régénérée');
  } catch (err) {
    console.error(err);
    toast(`Échec : ${err.message}`, { error: true });
  } finally {
    button.disabled = false;
    if (labelEl) labelEl.textContent = originalLabel;
  }
}

function renderEditView() {
  const p = state.programs[state.currentProgramId];
  if (!p) {
    showView('list');
    return;
  }

  $('#editProgramPhoto').src = p.photo || '';
  $('#editProgramTitre').textContent = p.titre || '(Sans titre)';

  const delBtn = $('#btnDeleteProgramFromEdit');
  if (delBtn) delBtn.hidden = isCanonicalFemmeRepoId(state.currentProgramId);

  const flat = p.structure === 'flat';
  const typeEl = $('#editProgramType');
  typeEl.textContent = typeLabel(p.type);
  typeEl.className = `pill pill--${p.type ?? 'mobilite'}`;

  const list = $('#daysList');
  list.innerHTML = '';

  if (flat) {
    $('#editProgramMeta').textContent = `${p.duree_jours || 0} jours (accès) • ${countFlatVideos(p)} vidéo(s) — liste libre (sans jours Matin/Soir)`;
    renderFlatProgramEditor(p, list);
    renderEditProgramPackageModal(p);
    return;
  }

  const dayCount = Object.keys(p.jours ?? {}).length;
  $('#editProgramMeta').textContent = `${p.duree_jours || 0} jours • ${dayCount} jour(s) configuré(s)`;
  for (let i = 1; i <= (Number(p.duree_jours) || 0); i++) {
    const day = (p.jours ?? {})[String(i)] ?? null;
    list.appendChild(renderDay(i, day));
  }

  renderEditProgramPackageModal(p);
}

function renderDay(dayNumber, dayData) {
  const matin = dayData?.matin ?? null;
  const soir = dayData?.soir ?? null;

  const wrap = document.createElement('div');
  wrap.className = 'day';
  wrap.innerHTML = `
    <h3 class="day__title">Jour ${dayNumber}</h3>
    <div class="day__slots">
      ${renderSlot(dayNumber, 'matin', matin)}
      ${renderSlot(dayNumber, 'soir', soir)}
    </div>
  `;
  wrap.querySelectorAll('[data-action="upload-video"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openUploadModal({
        programId: state.currentProgramId,
        day: Number(btn.dataset.day),
        periode: btn.dataset.periode,
        existing: btn.dataset.periode === 'matin' ? matin : soir,
      });
    });
  });
  wrap.querySelectorAll('[data-action="edit-vignette"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openVignettePicker({
        button: btn,
        programId: state.currentProgramId,
        day: Number(btn.dataset.day),
        periode: btn.dataset.periode,
      });
    });
  });
  wrap.querySelectorAll('[data-action="auto-vignette"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      regenerateAutoVignette({
        button: btn,
        programId: state.currentProgramId,
        day: Number(btn.dataset.day),
        periode: btn.dataset.periode,
        uid: btn.dataset.uid,
      });
    });
  });
  return wrap;
}

/**
 * Régénère la vignette par défaut Cloudflare au milieu de la vidéo (`thumbnailTimestampPct = 0.5`)
 * et retire la vignette custom de RTDB pour que l'app affiche celle de Cloudflare.
 */
async function regenerateAutoVignette({ button, programId, day, periode, uid }) {
  if (!uid) {
    toast('Cloudflare uid introuvable.', { error: true });
    return;
  }
  const labelEl = button.querySelector('span');
  const originalLabel = labelEl?.textContent ?? 'Auto';
  button.disabled = true;
  if (labelEl) labelEl.textContent = '…';
  try {
    await fnUpdateThumbTs({ uid, pct: 0.5 });

    // Cloudflare régénère la vignette en quelques secondes ; on patiente un peu pour
    // ne pas pointer immédiatement sur une URL qui renverrait encore l'ancienne image.
    if (labelEl) labelEl.textContent = 'Génération…';
    await sleep(4000);

    // Nettoyer la vignette custom + bump du cache-buster pour que l'app et le CDN
    // re-fetchent la nouvelle vignette générée par Cloudflare.
    const slotPath = `chiro/programs/${programId}/jours/${day}/${periode}`;
    await update(ref(db), {
      [`${slotPath}/vignette`]: null,
      [`${slotPath}/vignetteVersion`]: Date.now(),
    });

    // Tenter de supprimer le fichier Storage associé (best-effort, peut ne pas exister).
    try {
      const folder = sRef(storage, `chiro/programs/${programId}/jours/${day}`);
      const { items } = await listAll(folder);
      await Promise.allSettled(
        items
          .filter((it) => it.name.startsWith(`${periode}_vignette`))
          .map((it) => deleteObject(it)),
      );
    } catch (e) {
      console.warn('[storage] cleanup vignette ignoré', e);
    }

    toast(`✓ Vignette auto régénérée (Jour ${day} ${periode})`);
  } catch (err) {
    console.error(err);
    toast(`Échec : ${err.message}`, { error: true });
  } finally {
    button.disabled = false;
    if (labelEl) labelEl.textContent = originalLabel;
  }
}

// ─── Remplacement d'une vignette de vidéo ─────────────────────────────────────
function openVignettePicker({ button, programId, day, periode }) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.style.display = 'none';
  document.body.appendChild(input);
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.remove();
    if (!file || !programId) return;
    await replaceSlotVignette({ button, programId, day, periode, file });
  });
  input.click();
}

async function replaceSlotVignette({ button, programId, day, periode, file }) {
  const originalLabel = button.querySelector('span')?.textContent ?? 'Modifier';
  const labelEl = button.querySelector('span');
  button.disabled = true;
  if (labelEl) labelEl.textContent = 'Optimisation…';
  try {
    const optimized = await resizeImageFile(file);
    if (labelEl) labelEl.textContent = 'Upload…';
    // Nouveau chemin (timestamp) → URL différente → cache busté côté app + CDN.
    const path = `chiro/programs/${programId}/jours/${day}/${periode}_vignette-${Date.now()}.jpg`;
    const url = await uploadFileToStorage(optimized, path);
    await update(ref(db), {
      [`chiro/programs/${programId}/jours/${day}/${periode}/vignette`]: url,
    });
    toast(`✓ Vignette Jour ${day} ${periode} mise à jour`);
    // Le listener RTDB va re-rendre la vue détail → on n'a rien d'autre à faire.
  } catch (err) {
    console.error(err);
    toast(`Échec : ${err.message}`, { error: true });
    button.disabled = false;
    if (labelEl) labelEl.textContent = originalLabel;
  }
}

function defaultCloudflareThumbnailUrl(videoUrl, { version } = {}) {
  const u = String(videoUrl ?? '').trim();
  if (!u) return null;
  const idMatch = u.match(/cloudflarestream\.com\/([a-f0-9]{32})/i);
  const hostMatch = u.match(/https?:\/\/(customer-[^/]+)\.cloudflarestream\.com/i);
  if (!idMatch || !hostMatch) return null;
  const parts = ['height=160', 'fit=crop'];
  if (version) parts.push(`v=${version}`);
  return `https://${hostMatch[1]}.cloudflarestream.com/${idMatch[1]}/thumbnails/thumbnail.jpg?${parts.join('&')}`;
}

function resolveSlotCoverUri(slot) {
  const custom = slot?.vignette?.trim?.();
  if (custom) return custom;
  return defaultCloudflareThumbnailUrl(slot?.videoUrl, { version: slot?.vignetteVersion });
}

function renderSlot(dayNumber, periode, slot) {
  const filled = !!slot?.videoUrl;
  const periodLabel = periode === 'matin' ? 'Matin' : 'Soir';
  const titre = slot?.titre ? escapeHtml(slot.titre) : '<em>Aucune vidéo</em>';
  const meta = filled
    ? `${slot.duree_minutes ? `${slot.duree_minutes} min` : 'Durée auto'} • <a href="${escapeAttr(slot.videoUrl)}" target="_blank" rel="noreferrer">Lien</a>`
    : '';
  const cover = filled ? resolveSlotCoverUri(slot) : null;

  const cfUid = filled ? extractCloudflareUid(slot.videoUrl) : null;
  const thumbHtml = filled
    ? `
      <div class="slot__thumb">
        ${cover ? `<img src="${escapeAttr(cover)}" alt="" loading="lazy" />` : '<div class="slot__thumb-placeholder">▶</div>'}
        <div class="slot__thumb-tools">
          <button
            class="slot__thumb-edit"
            type="button"
            data-action="edit-vignette"
            data-day="${dayNumber}"
            data-periode="${periode}"
            aria-label="Modifier la vignette"
            title="Uploader une vignette personnalisée"
          >
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" aria-hidden="true">
              <path d="M4 7h3l2-2h6l2 2h3v12H4z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
              <circle cx="12" cy="13" r="3.5" stroke="currentColor" stroke-width="1.6"/>
            </svg>
            <span>Modifier</span>
          </button>
          ${
            cfUid
              ? `
            <button
              class="slot__thumb-edit slot__thumb-edit--auto"
              type="button"
              data-action="auto-vignette"
              data-day="${dayNumber}"
              data-periode="${periode}"
              data-uid="${escapeAttr(cfUid)}"
              aria-label="Vignette auto au milieu de la vidéo"
              title="Régénérer la vignette par défaut au milieu de la vidéo"
            >
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" aria-hidden="true">
                <path d="M12 5v3M12 16v3M5 12h3M16 12h3M7.05 7.05l2.12 2.12M14.83 14.83l2.12 2.12M7.05 16.95l2.12-2.12M14.83 9.17l2.12-2.12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
                <circle cx="12" cy="12" r="2.5" stroke="currentColor" stroke-width="1.6"/>
              </svg>
              <span>Auto</span>
            </button>
          `
              : ''
          }
        </div>
      </div>
    `
    : '';

  return `
    <div class="slot ${filled ? 'slot--filled' : ''}">
      ${thumbHtml}
      <div class="slot__body">
        <div class="slot__head">
          <span class="slot__period">${periodLabel}</span>
          <span class="slot__status ${filled ? 'slot__status--filled' : 'slot__status--empty'}">
            ${filled ? '✓ Vidéo' : 'À uploader'}
          </span>
        </div>
        <p class="slot__title">${titre}</p>
        ${meta ? `<div class="slot__meta">${meta}</div>` : ''}
        <div class="slot__actions">
          <button class="btn btn--ghost btn--small" data-action="upload-video" data-day="${dayNumber}" data-periode="${periode}">
            ${filled ? 'Remplacer' : 'Uploader'}
          </button>
        </div>
      </div>
    </div>
  `;
}

// ─── Upload modal & flow Cloudflare ───────────────────────────────────────────
function openUploadModal({ programId, day, periode, existing, uploadMode = 'slot', videoKey = '' }) {
  const form = $('#formUploadVideo');
  form.reset();
  form.elements.programId.value = programId;
  form.elements.uploadMode.value = uploadMode;
  form.elements.videoKey.value = videoKey || '';
  form.elements.day.value = String(day ?? 0);
  form.elements.periode.value = periode;
  form.elements.titre.value = existing?.titre ?? '';
  if (uploadMode === 'flat') {
    $('#uploadModalTitle').textContent = videoKey ? 'Remplacer une vidéo (liste libre)' : 'Nouvelle vidéo (liste libre)';
  } else {
    $('#uploadModalTitle').textContent = `Jour ${day} — ${periode === 'matin' ? 'Matin' : 'Soir'}`;
  }
  $('#uploadProgressBlock').hidden = true;
  $('#uploadModal').hidden = false;
}

function closeUploadModal() {
  $('#uploadModal').hidden = true;
}

$$('[data-action="close-upload-modal"]').forEach((b) =>
  b.addEventListener('click', closeUploadModal),
);
$$('[data-action="back-to-list"]').forEach((b) =>
  b.addEventListener('click', () => {
    closeUploadModal();
    showView('list');
  }),
);

/** Cliquer sur le voile (en dehors du panel) ferme aussi le modal. */
$('#uploadModal').addEventListener('click', (e) => {
  if (e.target.id === 'uploadModal') closeUploadModal();
});

/** Échap ferme le modal ouvert (vidéo programme, attribution exercice, détail utilisateur). */
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('#uploadModal').hidden) closeUploadModal();
  else if (!$('#assignExerciseModal').hidden) closeAssignExerciseModal();
  else if (!$('#userDetailModal').hidden) closeUserDetailModal();
});

$('#formUploadVideo').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const data = new FormData(form);
  const programId = String(data.get('programId') || '');
  const uploadMode = String(data.get('uploadMode') || 'slot');
  const day = Number(data.get('day') || 0);
  const periode = String(data.get('periode') || '');
  let videoKey = String(data.get('videoKey') || '').trim();
  const titre = String(data.get('titre') || '').trim();
  const videoFile = data.get('videoFile');
  const vignetteFile = data.get('vignetteFile');

  if (uploadMode === 'flat') {
    if (!programId || !titre || !(videoFile instanceof File) || videoFile.size === 0) {
      toast('Champs manquants.', { error: true });
      return;
    }
  } else {
    if (!programId || !day || !periode || !titre || !(videoFile instanceof File) || videoFile.size === 0) {
      toast('Champs manquants.', { error: true });
      return;
    }
  }

  const submitBtn = $('#btnUploadVideo');
  submitBtn.disabled = true;
  submitBtn.textContent = 'En cours…';
  $('#uploadProgressBlock').hidden = false;
  updateProgress('#uploadProgressFill', '#uploadProgressLabel', 0, 'Préparation Cloudflare…');

  try {
    const { data: uploadInfo } = await fnGetUploadUrl({
      maxDurationSeconds: 7200,
      thumbnailTimestampPct: 0.5,
    });
    const { uid, uploadURL } = uploadInfo;
    if (!uid || !uploadURL) throw new Error('Réponse Cloud Function invalide.');

    updateProgress('#uploadProgressFill', '#uploadProgressLabel', 0, 'Upload vidéo…');
    await uploadFileToCloudflareXhr(videoFile, uploadURL, (pct) => {
      updateProgress('#uploadProgressFill', '#uploadProgressLabel', pct, `Upload vidéo… ${pct}%`);
    });

    updateProgress('#uploadProgressFill', '#uploadProgressLabel', 100, 'Encodage Cloudflare…');
    const status = await pollCloudflareReady(uid, 60);
    const videoUrl = derivePlaybackUrl(status, uid);
    if (!videoUrl) throw new Error('Impossible de dériver la videoUrl Cloudflare.');

    let vignetteUrl = null;
    if (vignetteFile instanceof File && vignetteFile.size > 0) {
      updateProgress('#uploadProgressFill', '#uploadProgressLabel', 100, 'Optimisation vignette…');
      const optimizedVignette = await resizeImageFile(vignetteFile);
      updateProgress('#uploadProgressFill', '#uploadProgressLabel', 100, 'Upload vignette…');
      if (uploadMode === 'flat') {
        if (!videoKey) {
          const r = push(ref(db, `chiro/programs/${programId}/videos`));
          videoKey = r.key;
          if (!videoKey) throw new Error('Impossible de générer une clé vidéo.');
        }
        vignetteUrl = await uploadFileToStorage(
          optimizedVignette,
          `chiro/programs/${programId}/videos/${videoKey}/vignette.jpg`,
        );
      } else {
        vignetteUrl = await uploadFileToStorage(
          optimizedVignette,
          `chiro/programs/${programId}/jours/${day}/${periode}_vignette.jpg`,
        );
      }
    }

    const slotData = {
      titre,
      videoUrl,
      duree_minutes: status?.duration ? Math.round(status.duration / 60) : 0,
    };
    if (vignetteUrl) slotData.vignette = vignetteUrl;

    if (uploadMode === 'flat') {
      if (!videoKey) {
        const r = push(ref(db, `chiro/programs/${programId}/videos`));
        videoKey = r.key;
        if (!videoKey) throw new Error('Impossible de générer une clé vidéo.');
      }
      const slotPath = `chiro/programs/${programId}/videos/${videoKey}`;
      await update(ref(db), { [slotPath]: slotData });
      toast('✓ Vidéo enregistrée (liste libre)');
    } else {
      const slotPath = `chiro/programs/${programId}/jours/${day}/${periode}`;
      await update(ref(db), { [slotPath]: slotData });
      toast(`✓ Vidéo Jour ${day} ${periode} ajoutée`);
    }
    closeUploadModal();
  } catch (err) {
    console.error(err);
    toast(`Erreur : ${err.message}`, { error: true });
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Uploader';
  }
});

$('#formUploadExercise').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const data = new FormData(form);
  const titre = String(data.get('titre') || '').trim();
  const videoFile = data.get('videoFile');
  const vignetteFile = data.get('vignetteFile');

  if (!titre || !(videoFile instanceof File) || videoFile.size === 0) {
    toast('Champs manquants.', { error: true });
    return;
  }

  const submitBtn = $('#btnUploadExercise');
  submitBtn.disabled = true;
  submitBtn.textContent = 'En cours…';
  $('#exerciseUploadProgressBlock').hidden = false;
  updateProgress('#exerciseUploadProgressFill', '#exerciseUploadProgressLabel', 0, 'Préparation…');

  const newRef = push(ref(db, 'chiro/exercices'));
  const exerciseId = newRef.key;
  if (!exerciseId) {
    toast('Impossible de générer une clé Firebase.', { error: true });
    submitBtn.disabled = false;
    submitBtn.textContent = 'Uploader et enregistrer';
    $('#exerciseUploadProgressBlock').hidden = true;
    return;
  }

  try {
    const { data: uploadInfo } = await fnGetUploadUrl({
      maxDurationSeconds: 7200,
      thumbnailTimestampPct: 0.5,
    });
    const { uid, uploadURL } = uploadInfo;
    if (!uid || !uploadURL) throw new Error('Réponse Cloud Function invalide.');

    updateProgress('#exerciseUploadProgressFill', '#exerciseUploadProgressLabel', 0, 'Upload vidéo…');
    await uploadFileToCloudflareXhr(videoFile, uploadURL, (pct) => {
      updateProgress(
        '#exerciseUploadProgressFill',
        '#exerciseUploadProgressLabel',
        pct,
        `Upload vidéo… ${pct}%`,
      );
    });

    updateProgress('#exerciseUploadProgressFill', '#exerciseUploadProgressLabel', 100, 'Encodage Cloudflare…');
    const status = await pollCloudflareReady(uid, 60);
    const videoUrl = derivePlaybackUrl(status, uid);
    if (!videoUrl) throw new Error('Impossible de dériver la videoUrl Cloudflare.');

    let vignetteUrl = null;
    if (vignetteFile instanceof File && vignetteFile.size > 0) {
      updateProgress('#exerciseUploadProgressFill', '#exerciseUploadProgressLabel', 100, 'Optimisation vignette…');
      const optimizedVignette = await resizeImageFile(vignetteFile);
      updateProgress('#exerciseUploadProgressFill', '#exerciseUploadProgressLabel', 100, 'Upload vignette…');
      vignetteUrl = await uploadFileToStorage(
        optimizedVignette,
        `chiro/exercices/${exerciseId}/vignette.jpg`,
      );
    }

    const payload = {
      titre,
      videoUrl,
      duree_minutes: status?.duration ? Math.round(status.duration / 60) : 0,
      createdAt: Date.now(),
    };
    if (vignetteUrl) payload.vignette = vignetteUrl;

    await set(newRef, payload);

    toast(`✓ Exercice « ${titre} » enregistré`);
    form.reset();
    $('#exerciseUploadProgressBlock').hidden = true;
    updateProgress('#exerciseUploadProgressFill', '#exerciseUploadProgressLabel', 0, 'Préparation…');
  } catch (err) {
    console.error(err);
    toast(`Erreur : ${err.message}`, { error: true });
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Uploader et enregistrer';
  }
});

// ─── Cloudflare upload helpers ────────────────────────────────────────────────
function uploadFileToCloudflareXhr(file, uploadURL, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', uploadURL);
    xhr.upload.onprogress = (ev) => {
      if (!ev.lengthComputable) return;
      onProgress?.(Math.round((ev.loaded / ev.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.responseText);
      else reject(new Error(`Cloudflare upload HTTP ${xhr.status} : ${xhr.responseText}`));
    };
    xhr.onerror = () => reject(new Error('Réseau interrompu pendant l\'upload Cloudflare.'));
    const fd = new FormData();
    fd.append('file', file);
    xhr.send(fd);
  });
}

async function pollCloudflareReady(uid, maxAttempts = 60) {
  for (let i = 0; i < maxAttempts; i++) {
    const { data: status } = await fnGetVideoStatus({ uid });
    if (status?.readyToStream) return status;
    await sleep(2000);
  }
  throw new Error('Cloudflare : la vidéo n\'est pas prête après le délai.');
}

function derivePlaybackUrl(status, uid) {
  // Format attendu côté app : https://customer-XXX.cloudflarestream.com/{uid}/watch
  if (status?.preview && /\/watch$/.test(status.preview)) return status.preview;

  // Fallback : extraire depuis l'URL HLS (contient le sous-domaine customer-XXX)
  const hls = status?.hls ?? '';
  const m = hls.match(/https:\/\/(customer-[^/]+)\.cloudflarestream\.com\//i);
  if (m) return `https://${m[1]}.cloudflarestream.com/${uid}/watch`;
  return null;
}

// ─── Image resize avant upload ────────────────────────────────────────────────
// Redimensionne (max 1280 px côté le plus long) et ré-encode en JPEG 0.85.
// Évite d'envoyer des photos iPhone de 5–10 Mo dans Storage.
async function resizeImageFile(file, { maxSize = 1280, quality = 0.85 } = {}) {
  if (!file || !file.type?.startsWith('image/')) return file;
  // Pas de resize pour SVG / GIF (la compression JPEG perdrait la transparence/animation).
  if (/svg|gif/i.test(file.type)) return file;

  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }

  const { width, height } = bitmap;
  const longest = Math.max(width, height);
  if (longest <= maxSize) {
    bitmap.close?.();
    return file;
  }

  const ratio = maxSize / longest;
  const targetW = Math.round(width * ratio);
  const targetH = Math.round(height * ratio);

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, targetW, targetH);
  bitmap.close?.();

  const blob = await new Promise((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', quality),
  );
  if (!blob) return file;

  const baseName = (file.name || 'image').replace(/\.[a-z0-9]+$/i, '');
  return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
}

// ─── Storage helper ───────────────────────────────────────────────────────────
function uploadFileToStorage(file, path, onProgress) {
  return new Promise((resolve, reject) => {
    const storageRef = sRef(storage, path);
    const task = uploadBytesResumable(storageRef, file, {
      contentType: file.type || undefined,
      // 30 jours côté CDN/clients ; on remplace rarement une vignette,
      // et l'URL signée Firebase change quand on remplace l'asset → cache busté.
      cacheControl: 'public, max-age=2592000, immutable',
    });
    task.on(
      'state_changed',
      (snap) => onProgress?.(Math.round((snap.bytesTransferred / snap.totalBytes) * 100)),
      reject,
      async () => {
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          resolve(url);
        } catch (e) {
          reject(e);
        }
      },
    );
  });
}

// ─── Misc helpers ─────────────────────────────────────────────────────────────
function fileExt(name) {
  return (name?.split('.').pop() ?? '').toLowerCase();
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeAttr(s) {
  return escapeHtml(s).replace(/"/g, '&quot;');
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function updateProgress(fillSel, labelSel, pct, label) {
  const fill = $(fillSel);
  if (fill) fill.style.width = `${Math.max(0, Math.min(100, Number(pct) || 0))}%`;
  if (labelSel && label != null) {
    const lbl = $(labelSel);
    if (lbl) lbl.textContent = label;
  }
}

// ─── Filters ──────────────────────────────────────────────────────────────────
$$('[data-filter-type]').forEach((b) => {
  b.addEventListener('click', () => {
    state.filter = b.dataset.filterType;
    $$('[data-filter-type]').forEach((x) => x.classList.toggle('chip--active', x === b));
    renderProgramsList();
  });
});

// ─── Warning banner ───────────────────────────────────────────────────────────
const banner = $('#warningBanner');
if (!localStorage.getItem('chirotana_admin_warning_dismissed')) {
  banner.hidden = false;
}
$('#warningBannerClose').addEventListener('click', () => {
  banner.hidden = true;
  localStorage.setItem('chirotana_admin_warning_dismissed', '1');
});

// ─── Home categories : load & render liste ────────────────────────────────────
function attachCategoriesListener() {
  const categoriesRef = ref(db, 'chiro/homeCategories');
  onValue(
    categoriesRef,
    (snap) => {
      state.categories = snap.val() || {};
      if (state.activeTab === 'categories') {
        if (state.currentCategoryKey) {
          renderEditCategoryView();
        } else {
          renderCategoriesList();
          renderDiscoverForm();
          renderFooterForm();
          renderCheckoutPaymentForm();
        }
      }
    },
    (err) => {
      console.error(err);
      toast(`Erreur catégories : ${err.message}`, { error: true });
    },
  );
}

const DEFAULT_HOME_FOOTER_ADMIN = {
  email: 'secretariat@chirotana.com',
  phone: '+261 38 73 810 16',
  addressLines: ['10 rue Rainizanabololona, ANTANIMENA', 'Galerie Plaza, AMBATOBE'],
};

function mergeFooterForAdmin(raw) {
  const d = DEFAULT_HOME_FOOTER_ADMIN;
  if (!raw || typeof raw !== 'object') {
    return { email: d.email, phone: d.phone, addressLines: [...d.addressLines] };
  }
  const entries = Array.isArray(raw.addressLines)
    ? raw.addressLines
    : raw.addressLines && typeof raw.addressLines === 'object'
      ? Object.values(raw.addressLines)
      : [];
  const lines = entries.map((x) => String(x ?? '').trim()).filter((s) => s.length > 0);
  return {
    email: String(raw.email ?? '').trim() || d.email,
    phone: String(raw.phone ?? '').trim() || d.phone,
    addressLines: lines.length > 0 ? lines : [...d.addressLines],
  };
}

function renderFooterForm() {
  const form = $('#formHomeFooter');
  if (!form) return;
  const m = mergeFooterForAdmin(state.footer);
  form.elements.footerEmail.value = m.email;
  form.elements.footerPhone.value = m.phone;
  form.elements.footerAddress1.value = m.addressLines[0] ?? '';
  form.elements.footerAddress2.value = m.addressLines[1] ?? '';
}

function attachFooterListener() {
  onValue(
    ref(db, 'chiro/footer'),
    (snap) => {
      state.footer = snap.val() || {};
      if (state.activeTab === 'categories' && !state.currentCategoryKey) {
        renderFooterForm();
      }
    },
    (err) => {
      console.error(err);
      toast(`Erreur pied de page : ${err.message}`, { error: true });
    },
  );
}

$('#formHomeFooter').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const btn = $('#btnSaveHomeFooter');
  btn.disabled = true;
  btn.textContent = 'Enregistrement…';
  try {
    const line1 = form.elements.footerAddress1.value.trim();
    const line2 = form.elements.footerAddress2.value.trim();
    const addressLines = [line1, line2].filter((s) => s.length > 0);
    const payload = {
      email: form.elements.footerEmail.value.trim(),
      phone: form.elements.footerPhone.value.trim(),
      addressLines:
        addressLines.length > 0 ? addressLines : [...DEFAULT_HOME_FOOTER_ADMIN.addressLines],
    };
    if (!payload.email || !payload.phone) {
      toast('E-mail et téléphone sont obligatoires.', { error: true });
      return;
    }
    await set(ref(db, 'chiro/footer'), payload);
    toast('✓ Pied de page accueil enregistré (chiro/footer)');
  } catch (err) {
    console.error(err);
    toast(`Échec : ${err.message}`, { error: true });
  } finally {
    btn.disabled = false;
    btn.textContent = 'Enregistrer le pied de page';
  }
});

const DEFAULT_CHECKOUT_PAYMENT_ADMIN = {
  bankName: 'BMOI — Banque Malgache de l’Océan Indien',
  bankHolder: 'Chirotana SARL',
  bankIban: 'MG00 0050 0001 2345 6789 0001 21',
  bankBic: 'BMOIMGMG',
  bankReferenceLine: 'Indiquer "CHIRO + numéro de téléphone" en référence',
  mobileNumber: '03427 348 52',
  mobileInstruction:
    'Envoie {{priceLine}} à ce numéro et indique ton numéro de téléphone en référence du paiement.',
  disclaimer:
    'La validation peut prendre jusqu’à 1 h après la réception du paiement, uniquement pendant les heures ouvrables. En dehors de ces créneaux (soirs, week-ends et jours fériés), le traitement reprend à la prochaine reprise d’activité et le délai peut être plus long.',
};

function mergeCheckoutPaymentForAdmin(raw) {
  const d = DEFAULT_CHECKOUT_PAYMENT_ADMIN;
  if (!raw || typeof raw !== 'object') {
    return { ...d };
  }
  return {
    bankName: String(raw.bankName ?? '').trim() || d.bankName,
    bankHolder: String(raw.bankHolder ?? '').trim() || d.bankHolder,
    bankIban: String(raw.bankIban ?? '').trim() || d.bankIban,
    bankBic: String(raw.bankBic ?? '').trim() || d.bankBic,
    bankReferenceLine: String(raw.bankReferenceLine ?? '').trim() || d.bankReferenceLine,
    mobileNumber: String(raw.mobileNumber ?? '').trim() || d.mobileNumber,
    mobileInstruction: String(raw.mobileInstruction ?? '').trim() || d.mobileInstruction,
    disclaimer: String(raw.disclaimer ?? '').trim() || d.disclaimer,
  };
}

function renderCheckoutPaymentForm() {
  const form = $('#formHomeCheckoutPayment');
  if (!form) return;
  const m = mergeCheckoutPaymentForAdmin(state.checkoutPayment);
  form.elements.checkoutBankName.value = m.bankName;
  form.elements.checkoutBankHolder.value = m.bankHolder;
  form.elements.checkoutBankIban.value = m.bankIban;
  form.elements.checkoutBankBic.value = m.bankBic;
  form.elements.checkoutBankReference.value = m.bankReferenceLine;
  form.elements.checkoutMobileNumber.value = m.mobileNumber;
  form.elements.checkoutMobileInstruction.value = m.mobileInstruction;
  form.elements.checkoutDisclaimer.value = m.disclaimer;
}

function attachCheckoutPaymentListener() {
  onValue(
    ref(db, 'chiro/checkoutPayment'),
    (snap) => {
      state.checkoutPayment = snap.val() || {};
      if (state.activeTab === 'categories' && !state.currentCategoryKey) {
        renderCheckoutPaymentForm();
      }
    },
    (err) => {
      console.error(err);
      toast(`Erreur checkout paiement : ${err.message}`, { error: true });
    },
  );
}

$('#formHomeCheckoutPayment').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const btn = $('#btnSaveHomeCheckoutPayment');
  btn.disabled = true;
  btn.textContent = 'Enregistrement…';
  try {
    const payload = {
      bankName: form.elements.checkoutBankName.value.trim(),
      bankHolder: form.elements.checkoutBankHolder.value.trim(),
      bankIban: form.elements.checkoutBankIban.value.trim(),
      bankBic: form.elements.checkoutBankBic.value.trim(),
      bankReferenceLine: form.elements.checkoutBankReference.value.trim(),
      mobileNumber: form.elements.checkoutMobileNumber.value.trim(),
      mobileInstruction: form.elements.checkoutMobileInstruction.value.trim(),
      disclaimer: form.elements.checkoutDisclaimer.value.trim(),
    };
    const merged = mergeCheckoutPaymentForAdmin(payload);
    await set(ref(db, 'chiro/checkoutPayment'), merged);
    toast('✓ Infos paiement enregistrées (chiro/checkoutPayment)');
  } catch (err) {
    console.error(err);
    toast(`Échec : ${err.message}`, { error: true });
  } finally {
    btn.disabled = false;
    btn.textContent = 'Enregistrer les infos paiement';
  }
});

function discoverCap(side) {
  return side === 'pierre' ? 'Pierre' : 'Ando';
}

function discoverListWrapId(side, kind) {
  const c = discoverCap(side);
  if (kind === 'skill') return `disc${c}Skills`;
  if (kind === 'diploma') return `disc${c}Diplomas`;
  return `disc${c}Reviews`;
}

function discInput(side, suffix) {
  return document.getElementById(`disc${discoverCap(side)}_${suffix}`);
}

function createDiscoverSkillRow(item) {
  const row = document.createElement('div');
  row.className = 'disc-dyn-row';
  row.innerHTML = `
    <div class="disc-dyn-row__fields">
      <input
        class="field-input"
        type="text"
        data-field="label"
        placeholder="Libellé de la compétence"
        value="${escapeAttr(item?.label || '')}"
      />
    </div>
    <button type="button" class="cat-benefit__remove" aria-label="Retirer cette ligne">Retirer</button>
  `;
  row.querySelector('.cat-benefit__remove').addEventListener('click', () => row.remove());
  return row;
}

function createDiscoverDiplomaRow(item) {
  const row = document.createElement('div');
  row.className = 'disc-dyn-row';
  row.innerHTML = `
    <div class="disc-dyn-row__fields">
      <div class="disc-dyn-row__grid2">
        <input
          class="field-input"
          type="text"
          data-field="title"
          placeholder="Intitulé"
          value="${escapeAttr(item?.title || '')}"
        />
        <input
          class="field-input"
          type="text"
          data-field="year"
          placeholder="Année"
          value="${escapeAttr(item?.year || '')}"
        />
      </div>
    </div>
    <button type="button" class="cat-benefit__remove" aria-label="Retirer ce diplôme">Retirer</button>
  `;
  row.querySelector('.cat-benefit__remove').addEventListener('click', () => row.remove());
  return row;
}

function createDiscoverReviewRow(item) {
  const row = document.createElement('div');
  row.className = 'disc-dyn-row';
  const rating = Number(item?.rating);
  const r = Number.isFinite(rating) ? Math.min(5, Math.max(1, Math.round(rating))) : 5;
  row.innerHTML = `
    <div class="disc-dyn-row__fields">
      <div class="disc-dyn-row__grid2">
        <input class="field-input" type="text" data-field="name" placeholder="Prénom N." value="${escapeAttr(item?.name || '')}" />
        <input class="field-input" type="number" data-field="rating" min="1" max="5" step="1" value="${r}" />
      </div>
      <input class="field-input" type="text" data-field="role" placeholder="Âge, contexte" value="${escapeAttr(item?.role || '')}" />
      <textarea class="field-input field-textarea" data-field="text" rows="2" placeholder="Citation">${escapeHtml(item?.text || '')}</textarea>
    </div>
    <button type="button" class="cat-benefit__remove" aria-label="Retirer cet avis">Retirer</button>
  `;
  row.querySelector('.cat-benefit__remove').addEventListener('click', () => row.remove());
  return row;
}

function renderDiscoverSkillsList(side, skills) {
  const wrap = $(`#${discoverListWrapId(side, 'skill')}`);
  if (!wrap) return;
  wrap.innerHTML = '';
  const arr = Array.isArray(skills) ? skills : [];
  arr.forEach((s) => wrap.appendChild(createDiscoverSkillRow(s)));
  if (arr.length === 0) {
    wrap.appendChild(createDiscoverSkillRow({ label: '' }));
  }
}

function renderDiscoverDiplomasList(side, diplomas) {
  const wrap = $(`#${discoverListWrapId(side, 'diploma')}`);
  if (!wrap) return;
  wrap.innerHTML = '';
  const arr = Array.isArray(diplomas) ? diplomas : [];
  arr.forEach((d) => wrap.appendChild(createDiscoverDiplomaRow(d)));
  if (arr.length === 0) {
    wrap.appendChild(createDiscoverDiplomaRow({ title: '', year: '' }));
  }
}

function renderDiscoverReviewsList(side, reviews) {
  const wrap = $(`#${discoverListWrapId(side, 'review')}`);
  if (!wrap) return;
  wrap.innerHTML = '';
  const arr = Array.isArray(reviews) ? reviews : [];
  arr.forEach((r) => wrap.appendChild(createDiscoverReviewRow(r)));
  if (arr.length === 0) {
    wrap.appendChild(createDiscoverReviewRow({ name: '', role: '', text: '', rating: 5 }));
  }
}

function readDiscoverSkillsFromWrap(wrap) {
  return Array.from(wrap.querySelectorAll('.disc-dyn-row'))
    .map((row) => ({
      label: row.querySelector('[data-field="label"]')?.value?.trim() ?? '',
    }))
    .filter((s) => s.label.length > 0);
}

function readDiscoverDiplomasFromWrap(wrap) {
  return Array.from(wrap.querySelectorAll('.disc-dyn-row'))
    .map((row) => ({
      title: row.querySelector('[data-field="title"]')?.value?.trim() ?? '',
      year: row.querySelector('[data-field="year"]')?.value?.trim() ?? '',
    }))
    .filter((d) => d.title.length > 0);
}

function readDiscoverReviewsFromWrap(wrap) {
  return Array.from(wrap.querySelectorAll('.disc-dyn-row'))
    .map((row) => {
      const name = row.querySelector('[data-field="name"]')?.value?.trim() ?? '';
      const role = row.querySelector('[data-field="role"]')?.value?.trim() ?? '';
      const text = row.querySelector('[data-field="text"]')?.value?.trim() ?? '';
      const ratingRaw = Number(row.querySelector('[data-field="rating"]')?.value);
      const rating = Number.isFinite(ratingRaw) ? Math.min(5, Math.max(1, Math.round(ratingRaw))) : 5;
      return { name, role, text, rating };
    })
    .filter((x) => x.name.length > 0 || x.text.length > 0);
}

function fillDiscoverPractitionerForm(side, prac) {
  const m = prac?.modal ?? {};
  const p = (id) => discInput(side, id);
  p('photoName').value = prac?.photoName ?? '';
  p('photoRole').value = prac?.photoRole ?? '';
  p('photoImageUrl').value = prac?.photoImageUrl ?? '';
  p('textTitle').value = prac?.textCardTitle ?? '';
  p('textBody').value = prac?.textCardBody ?? '';
  p('textTint').value = prac?.textCardTint === 'lavender' ? 'lavender' : 'mint';
  p('textLarge').checked = Boolean(prac?.textCardLarge);
  p('modal_tint').value = m.tint === 'lavender' ? 'lavender' : 'mint';
  p('modal_fallback').value = m.fallbackAsset === 'ando' ? 'ando' : 'pierre';
  p('modal_name').value = m.name ?? '';
  p('modal_role').value = m.role ?? '';
  p('modal_bio').value = m.bio ?? '';
  p('modal_avatarUrl').value = m.avatarUrl ?? '';
  p('modal_heroKicker').value = m.heroKicker ?? '';
  p('modal_heroTitle').value = m.heroTitle ?? '';
  p('modal_heroBaseline').value = m.heroBaseline ?? '';
  p('modal_skillsTitle').value = m.skillsSectionTitle ?? '';
  p('modal_skillsSub').value = m.skillsSectionSub ?? '';
  p('modal_diplomasTitle').value = m.diplomasSectionTitle ?? '';
  p('modal_diplomasSub').value = m.diplomasSectionSub ?? '';
  p('modal_reviewsTitle').value = m.reviewsSectionTitle ?? '';
  p('modal_reviewsSub').value = m.reviewsSectionSub ?? '';
  renderDiscoverSkillsList(side, m.skills);
  renderDiscoverDiplomasList(side, m.diplomas);
  renderDiscoverReviewsList(side, m.reviews);
}

function readDiscoverPractitionerFromForm(side) {
  const m = (id) => discInput(side, id)?.value ?? '';
  const cb = (id) => Boolean(discInput(side, id)?.checked);
  const skillsWrap = $(`#${discoverListWrapId(side, 'skill')}`);
  const dipWrap = $(`#${discoverListWrapId(side, 'diploma')}`);
  const revWrap = $(`#${discoverListWrapId(side, 'review')}`);
  return {
    photoName: m('photoName').trim(),
    photoRole: m('photoRole').trim(),
    photoImageUrl: m('photoImageUrl').trim(),
    textCardTitle: m('textTitle').trim(),
    textCardBody: m('textBody').trim(),
    textCardTint: m('textTint') === 'lavender' ? 'lavender' : 'mint',
    textCardLarge: cb('textLarge'),
    modal: {
      tint: m('modal_tint') === 'lavender' ? 'lavender' : 'mint',
      fallbackAsset: m('modal_fallback') === 'ando' ? 'ando' : 'pierre',
      name: m('modal_name').trim(),
      role: m('modal_role').trim(),
      bio: m('modal_bio').trim(),
      avatarUrl: m('modal_avatarUrl').trim(),
      heroKicker: m('modal_heroKicker').trim(),
      heroTitle: m('modal_heroTitle').trim(),
      heroBaseline: m('modal_heroBaseline').trim(),
      skillsSectionTitle: m('modal_skillsTitle').trim(),
      skillsSectionSub: m('modal_skillsSub').trim(),
      skills: readDiscoverSkillsFromWrap(skillsWrap),
      diplomasSectionTitle: m('modal_diplomasTitle').trim(),
      diplomasSectionSub: m('modal_diplomasSub').trim(),
      diplomas: readDiscoverDiplomasFromWrap(dipWrap),
      reviewsSectionTitle: m('modal_reviewsTitle').trim(),
      reviewsSectionSub: m('modal_reviewsSub').trim(),
      reviews: readDiscoverReviewsFromWrap(revWrap),
    },
  };
}

function renderDiscoverMerged(merged) {
  $('#discTitle').value = merged.title ?? '';
  fillDiscoverPractitionerForm('pierre', merged.pierre);
  fillDiscoverPractitionerForm('ando', merged.ando);
}

function renderDiscoverForm() {
  const form = $('#formHomeDiscover');
  if (!form) return;
  renderDiscoverMerged(mergeDiscoverRtdb(state.discover));
}

function attachDiscoverListener() {
  onValue(
    ref(db, 'chiro/discover'),
    (snap) => {
      state.discover = snap.val() || {};
      if (state.activeTab === 'categories' && !state.currentCategoryKey) {
        renderDiscoverForm();
      }
    },
    (err) => {
      console.error(err);
      toast(`Erreur discover : ${err.message}`, { error: true });
    },
  );
}

const formHomeDiscover = $('#formHomeDiscover');
if (formHomeDiscover) {
  formHomeDiscover.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-disc-add]');
    if (!btn || !formHomeDiscover.contains(btn)) return;
    const spec = btn.getAttribute('data-disc-add') || '';
    const [kind, side] = spec.split(':');
    if (!kind || (side !== 'pierre' && side !== 'ando')) return;
    const wrapId = discoverListWrapId(side, kind);
    const wrap = $(`#${wrapId}`);
    if (!wrap) return;
    if (kind === 'skill') {
      wrap.appendChild(createDiscoverSkillRow({ label: '' }));
    } else if (kind === 'diploma') {
      wrap.appendChild(createDiscoverDiplomaRow({ title: '', year: '' }));
    } else if (kind === 'review') {
      wrap.appendChild(createDiscoverReviewRow({ name: '', role: '', text: '', rating: 5 }));
    }
  });
}

const btnDiscoverReset = $('#btnDiscoverResetDefaults');
if (btnDiscoverReset) {
  btnDiscoverReset.addEventListener('click', () => {
    renderDiscoverMerged(mergeDiscoverRtdb(null));
    toast('Formulaire réinitialisé aux valeurs par défaut (enregistre pour appliquer en base)');
  });
}

$('#formHomeDiscover').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#btnSaveHomeDiscover');
  btn.disabled = true;
  btn.textContent = 'Enregistrement…';
  try {
    const raw = {
      title: $('#discTitle').value.trim(),
      pierre: readDiscoverPractitionerFromForm('pierre'),
      ando: readDiscoverPractitionerFromForm('ando'),
    };
    const payload = mergeDiscoverRtdb(raw);
    await set(ref(db, 'chiro/discover'), payload);
    toast('✓ Découvrez-nous enregistré (chiro/discover)');
  } catch (err) {
    console.error(err);
    toast(`Échec : ${err.message}`, { error: true });
  } finally {
    btn.disabled = false;
    btn.textContent = 'Enregistrer Découvrez-nous';
  }
});

function renderCategoriesList() {
  const grid = $('#categoriesGrid');
  const empty = $('#categoriesEmpty');
  grid.querySelectorAll('.cat-card').forEach((n) => n.remove());

  const items = Object.entries(state.categories).sort((a, b) => {
    const oa = Number(a[1]?.order ?? 999);
    const ob = Number(b[1]?.order ?? 999);
    return oa - ob;
  });

  if (items.length === 0) {
    empty.hidden = false;
    return;
  }
  empty.hidden = true;

  items.forEach(([key, cat]) => {
    const heroUrl = cat?.modal?.hero || cat?.card?.image || '';
    const title = cat?.card?.title || categoryDefaultLabel(key);
    const subtitle = cat?.card?.subtitle || '';
    const card = document.createElement('div');
    card.className = 'cat-card';
    card.dataset.key = key;
    card.innerHTML = `
      <div class="cat-card__hero" style="background-image:url('${escapeAttr(heroUrl)}')">
        ${heroUrl ? '<div class="cat-card__hero-overlay"></div>' : ''}
        <span class="cat-card__hero-kicker">${escapeHtml(cat?.modal?.kicker || categoryDefaultLabel(key))}</span>
      </div>
      <div class="cat-card__body">
        <h3 class="cat-card__title">${escapeHtml(title)}</h3>
        ${subtitle ? `<div class="cat-card__sub">${escapeHtml(subtitle)}</div>` : ''}
      </div>
      <div class="cat-card__footer">
        <button class="btn btn--ghost btn--small" data-action="open-cat" data-key="${escapeAttr(key)}">Éditer</button>
      </div>
    `;
    card.addEventListener('click', () => openCategory(key));
    grid.appendChild(card);
  });
}

function categoryDefaultLabel(key) {
  if (key === 'mobilite') return 'Mobilité & Souplesse';
  if (key === 'femme-enceinte') return 'Grossesse / allaitement';
  return key;
}

// ─── Home categories : édition ────────────────────────────────────────────────
function openCategory(key) {
  state.currentCategoryKey = key;
  renderEditCategoryView();
  showView('editCategory');
}

function renderEditCategoryView() {
  const key = state.currentCategoryKey;
  const cat = state.categories[key] ?? {};
  const card = cat.card ?? {};
  const modal = cat.modal ?? {};
  const practitioner = modal.practitioner ?? {};

  $('#editCatHero').src = modal.hero || '';
  $('#editCatHero').alt = card.title || categoryDefaultLabel(key);
  $('#editCatCardImg').src = card.image || '';
  $('#editCatAvatarImg').src = practitioner.avatar || '';

  const typePill = $('#editCatTypePill');
  typePill.textContent = key;
  typePill.className = `pill pill--${key}`;

  $('#editCatHeading').textContent = card.title || categoryDefaultLabel(key);
  $('#editCatKeyHint').textContent = `Clé RTDB : chiro/homeCategories/${key}`;

  const form = $('#formEditCategory');
  form.elements.cardTitle.value = card.title ?? '';
  form.elements.cardSubtitle.value = card.subtitle ?? '';
  form.elements.kicker.value = modal.kicker ?? '';
  form.elements.title.value = modal.title ?? '';
  form.elements.baseline.value = modal.baseline ?? '';
  form.elements.description.value = modal.description ?? '';
  form.elements.practitionerName.value = practitioner.name ?? '';
  form.elements.practitionerRole.value = practitioner.role ?? '';

  renderBenefitsEditor(normalizeBenefits(modal.benefits));
}

function normalizeBenefits(raw) {
  if (!raw) return [];
  const arr = Array.isArray(raw) ? raw : Object.values(raw);
  return arr
    .filter((b) => b && typeof b === 'object')
    .map((b) => ({
      icon: String(b.icon ?? '✓'),
      title: String(b.title ?? ''),
      body: String(b.body ?? ''),
    }));
}

function renderBenefitsEditor(benefits) {
  const wrap = $('#editCatBenefits');
  wrap.innerHTML = '';
  benefits.forEach((b, i) => wrap.appendChild(createBenefitRow(b, i)));
  if (benefits.length === 0) {
    wrap.appendChild(createBenefitRow({ icon: '✓', title: '', body: '' }, 0));
  }
}

function createBenefitRow(benefit, _index) {
  const row = document.createElement('div');
  row.className = 'cat-benefit';
  row.innerHTML = `
    <input
      class="field-input cat-benefit__icon"
      type="text"
      maxlength="2"
      data-field="icon"
      value="${escapeAttr(benefit.icon || '✓')}"
      aria-label="Icône"
    />
    <div class="cat-benefit__fields">
      <input
        class="field-input"
        type="text"
        data-field="title"
        placeholder="Titre du bénéfice"
        value="${escapeAttr(benefit.title || '')}"
      />
      <textarea
        class="field-input field-textarea"
        data-field="body"
        rows="2"
        placeholder="Description courte"
      >${escapeHtml(benefit.body || '')}</textarea>
    </div>
    <button type="button" class="cat-benefit__remove" aria-label="Supprimer ce bénéfice">Retirer</button>
  `;
  row.querySelector('.cat-benefit__remove').addEventListener('click', () => {
    row.remove();
  });
  return row;
}

$('#btnAddBenefit').addEventListener('click', () => {
  const wrap = $('#editCatBenefits');
  wrap.appendChild(createBenefitRow({ icon: '✓', title: '', body: '' }, wrap.children.length));
});

function readBenefitsFromForm() {
  return Array.from($('#editCatBenefits').querySelectorAll('.cat-benefit'))
    .map((row) => ({
      icon: row.querySelector('[data-field="icon"]').value.trim() || '✓',
      title: row.querySelector('[data-field="title"]').value.trim(),
      body: row.querySelector('[data-field="body"]').value.trim(),
    }))
    .filter((b) => b.title.length > 0 || b.body.length > 0);
}

// ─── Home categories : sauvegarde du formulaire ───────────────────────────────
$('#formEditCategory').addEventListener('submit', async (e) => {
  e.preventDefault();
  const key = state.currentCategoryKey;
  if (!key) return;
  const form = e.currentTarget;
  const submitBtn = $('#btnSaveCategory');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Enregistrement…';
  try {
    const cat = state.categories[key] ?? {};
    const orderNum = Number(cat.order ?? Object.keys(state.categories).length + 1);
    const payload = {
      order: orderNum,
      card: {
        title: form.elements.cardTitle.value.trim(),
        subtitle: form.elements.cardSubtitle.value.trim(),
        image: cat?.card?.image ?? '',
      },
      modal: {
        hero: cat?.modal?.hero ?? '',
        kicker: form.elements.kicker.value.trim(),
        title: form.elements.title.value.trim(),
        baseline: form.elements.baseline.value.trim(),
        description: form.elements.description.value.trim(),
        benefits: readBenefitsFromForm(),
        practitioner: {
          name: form.elements.practitionerName.value.trim(),
          role: form.elements.practitionerRole.value.trim(),
          avatar: cat?.modal?.practitioner?.avatar ?? '',
        },
      },
    };
    await set(ref(db, `chiro/homeCategories/${key}`), payload);
    toast('✓ Page d\'accueil enregistrée');
  } catch (err) {
    console.error(err);
    toast(`Échec : ${err.message}`, { error: true });
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Enregistrer';
  }
});

// ─── Home categories : remplacement des images ────────────────────────────────
$('#btnEditCatHero').addEventListener('click', () => $('#editCatHeroFile').click());
$('#btnEditCatCardImg').addEventListener('click', () => $('#editCatCardImgFile').click());
$('#btnEditCatAvatarImg').addEventListener('click', () => $('#editCatAvatarImgFile').click());

$('#editCatHeroFile').addEventListener('change', (e) =>
  handleCategoryImageChange(e, { kind: 'hero', rtdbField: 'modal/hero' }),
);
$('#editCatCardImgFile').addEventListener('change', (e) =>
  handleCategoryImageChange(e, { kind: 'card', rtdbField: 'card/image' }),
);
$('#editCatAvatarImgFile').addEventListener('change', (e) =>
  handleCategoryImageChange(e, { kind: 'avatar', rtdbField: 'modal/practitioner/avatar' }),
);

async function handleCategoryImageChange(event, { kind, rtdbField }) {
  const input = event.currentTarget;
  const file = input.files?.[0];
  input.value = '';
  if (!file || !state.currentCategoryKey) return;
  await replaceCategoryImage({
    key: state.currentCategoryKey,
    kind,
    rtdbField,
    file,
  });
}

async function replaceCategoryImage({ key, kind, rtdbField, file }) {
  const btnId = {
    hero: 'btnEditCatHero',
    card: 'btnEditCatCardImg',
    avatar: 'btnEditCatAvatarImg',
  }[kind];
  const previewId = {
    hero: 'editCatHero',
    card: 'editCatCardImg',
    avatar: 'editCatAvatarImg',
  }[kind];
  const btn = $(`#${btnId}`);
  const labelEl = btn.querySelector('span');
  const originalLabel = labelEl?.textContent ?? 'Modifier';
  btn.disabled = true;
  if (labelEl) labelEl.textContent = 'Optimisation…';
  try {
    const optimized = await resizeImageFile(file, {
      maxSize: kind === 'avatar' ? 512 : 1280,
      quality: 0.85,
    });
    if (labelEl) labelEl.textContent = 'Upload…';
    const path = `chiro/homeCategories/${key}/${kind}-${Date.now()}.jpg`;
    const url = await uploadFileToStorage(optimized, path);
    await update(ref(db), { [`chiro/homeCategories/${key}/${rtdbField}`]: url });
    $(`#${previewId}`).src = url;
    toast(`✓ Image ${kind} mise à jour`);
  } catch (err) {
    console.error(err);
    toast(`Échec : ${err.message}`, { error: true });
  } finally {
    btn.disabled = false;
    if (labelEl) labelEl.textContent = originalLabel;
  }
}

// ─── Home categories : retour vers la liste ───────────────────────────────────
$$('[data-action="back-to-categories"]').forEach((b) =>
  b.addEventListener('click', () => {
    state.currentCategoryKey = null;
    showView('categories');
    renderCategoriesList();
    renderDiscoverForm();
    renderFooterForm();
    renderCheckoutPaymentForm();
  }),
);

// ─── Souscriptions : listener + rendu ─────────────────────────────────────────
function attachUsersListener() {
  const usersRef = ref(db, 'chiro/users');
  onValue(
    usersRef,
    (snap) => {
      state.users = snap.val() || {};
      rebuildSubscriptionsFromUsers();
      if (state.activeTab === 'subscriptions') renderSubscriptionsList();
      if (state.activeTab === 'users') renderUsersList();
    },
    (err) => {
      console.error(err);
      toast(`Erreur souscriptions : ${err.message}`, { error: true });
    },
  );
}

/**
 * Aplatit toutes les souscriptions de tous les users en un seul tableau,
 * trié par date décroissante.
 */
function rebuildSubscriptionsFromUsers() {
  const list = [];
  for (const [uid, user] of Object.entries(state.users || {})) {
    const subs = user?.souscriptions ?? {};
    for (const [subId, sub] of Object.entries(subs)) {
      if (!sub || typeof sub !== 'object') continue;
      list.push({
        uid,
        subId,
        ...sub,
        _userLabel: buildUserLabel(user),
        _userEmail: user?.email ?? '',
      });
    }
  }
  list.sort((a, b) => {
    const da = a?.date ? Date.parse(a.date) : 0;
    const db_ = b?.date ? Date.parse(b.date) : 0;
    return db_ - da;
  });
  state.subscriptions = list;
}

function buildUserLabel(user) {
  if (!user) return '—';
  const full = [user.prenom, user.nom].filter(Boolean).join(' ').trim();
  return full || user.email || '—';
}

// ─── Utilisateurs (liste, recherche, attribution exercice, détail) ────────────
function formatSlotKeyLabel(slotKey) {
  const s = String(slotKey ?? '');
  if (s.startsWith('flat_')) return `Vidéo (${s.slice(5)})`;
  const m = s.match(/^j(\d+)_(matin|soir)$/i);
  if (!m) return s;
  const period = m[2].toLowerCase() === 'matin' ? 'Matin' : 'Soir';
  return `Jour ${Number(m[1])} — ${period}`;
}

function renderUsersList() {
  const body = $('#usersTableBody');
  const empty = $('#usersEmpty');
  if (!body || !empty) return;
  body.innerHTML = '';

  const q = ($('#usersSearchInput')?.value || '').trim().toLowerCase();
  const entries = Object.entries(state.users || {}).filter(([key, user]) => {
    if (!q) return true;
    const label = buildUserLabel(user).toLowerCase();
    const email = String(user?.email || '').toLowerCase();
    const nom = String(user?.nom || '').toLowerCase();
    const prenom = String(user?.prenom || '').toLowerCase();
    const keyL = key.toLowerCase();
    const uidF = String(user?.uid || '').toLowerCase();
    return (
      label.includes(q) ||
      email.includes(q) ||
      nom.includes(q) ||
      prenom.includes(q) ||
      keyL.includes(q) ||
      uidF.includes(q)
    );
  });

  entries.sort((a, b) =>
    buildUserLabel(a[1]).localeCompare(buildUserLabel(b[1]), 'fr', { sensitivity: 'base' }),
  );

  if (entries.length === 0) {
    empty.hidden = false;
    empty.textContent =
      Object.keys(state.users || {}).length === 0
        ? 'Aucun utilisateur pour le moment.'
        : 'Aucun résultat pour cette recherche.';
    return;
  }
  empty.hidden = true;

  for (const [userKey, user] of entries) {
    const row = document.createElement('div');
    row.className = 'users-row';
    const name = escapeHtml(buildUserLabel(user));
    const email = escapeHtml(user?.email || '—');
    const keyEsc = escapeHtml(userKey);
    const keyAttr = escapeAttr(userKey);
    row.innerHTML = `
      <div class="users-col users-col--user" data-label="Utilisateur">
        <span class="subs-user__name">${name}</span>
        <span class="subs-user__email">${email}</span>
      </div>
      <div class="users-col users-col--key" data-label="Clé RTDB">
        <code class="users-key">${keyEsc}</code>
      </div>
      <div class="users-col users-col--actions" data-label="Actions">
        <div class="users-actions">
          <button type="button" class="btn btn--ghost btn--small" data-action="assign-exercise" data-user-key="${keyAttr}">
            Attribuer des exercices
          </button>
          <button type="button" class="btn btn--primary btn--small" data-action="user-detail" data-user-key="${keyAttr}">
            Plus d'informations
          </button>
        </div>
      </div>
    `;
    body.appendChild(row);
  }
}

function closeAssignExerciseModal() {
  $('#assignExerciseModal').hidden = true;
  const si = $('#assignExerciseSearchInput');
  if (si) si.value = '';
}

/**
 * Entrées `{ id, addedAt }` depuis `exercices_attributed` (compat liste de strings, map booléenne,
 * ancienne clé `exercies_attributed`). `addedAt` peut être null (données historiques).
 */
function readAttributedExerciseEntries(user) {
  if (!user || typeof user !== 'object') return [];
  const raw = user.exercices_attributed ?? user.exercies_attributed;
  if (Array.isArray(raw)) {
    const out = [];
    for (const item of raw) {
      if (typeof item === 'string') {
        const id = item.trim();
        if (id) out.push({ id, addedAt: null });
        continue;
      }
      if (item && typeof item === 'object') {
        const id = String(item.id ?? item.exerciseId ?? '').trim();
        if (!id) continue;
        const at = item.addedAt;
        const addedAt = typeof at === 'string' && at.trim() ? at.trim() : null;
        out.push({ id, addedAt });
      }
    }
    return out;
  }
  if (raw && typeof raw === 'object') {
    return Object.entries(raw)
      .filter(([, v]) => v === true || v === 1 || v === '1')
      .map(([k]) => ({ id: k, addedAt: null }))
      .filter((e) => e.id);
  }
  return [];
}

function renderAssignExerciseList() {
  const wrap = $('#assignExerciseList');
  if (!wrap) return;
  const userKey = String($('#assignExerciseUserKey')?.value || '').trim();
  const user = userKey ? state.users[userKey] : null;
  const selected = new Set(readAttributedExerciseEntries(user).map((e) => e.id));
  const q = ($('#assignExerciseSearchInput')?.value || '').trim().toLowerCase();

  wrap.innerHTML = '';

  const items = Object.entries(state.exercices || {})
    .filter(([id, ex]) => {
      if (!q) return true;
      const t = String(ex?.titre || '').toLowerCase();
      return t.includes(q) || id.toLowerCase().includes(q);
    })
    .sort((a, b) => {
      const ta = String(a[1]?.titre || '').toLocaleLowerCase('fr');
      const tb = String(b[1]?.titre || '').toLocaleLowerCase('fr');
      return ta.localeCompare(tb, 'fr', { sensitivity: 'base' });
    });

  if (items.length === 0) {
    wrap.innerHTML =
      '<p class="user-detail-muted" style="margin:12px 8px">Aucune vidéo ne correspond à la recherche ou la bibliothèque est vide.</p>';
    return;
  }

  for (const [id, ex] of items) {
    const label = document.createElement('label');
    label.className = 'assign-exercise-row';
    const tit = escapeHtml(String(ex?.titre || '').trim() || '(Sans titre)');
    const idEsc = escapeHtml(id);
    const idAttr = escapeAttr(id);
    const checked = selected.has(id) ? 'checked' : '';
    const vidUrl = String(ex?.videoUrl || '');
    const vignette = ex?.vignette ? String(ex.vignette) : '';
    const thumb = vignette || deriveCloudflareThumbnailUrl(vidUrl) || '';
    const thumbHtml = thumb
      ? `<span class="assign-exercise-row__thumb" role="img" aria-hidden="true"><img src="${escapeAttr(thumb)}" alt="" loading="lazy" /></span>`
      : '<span class="assign-exercise-row__thumb assign-exercise-row__thumb--empty" aria-hidden="true"></span>';
    label.innerHTML = `
      <input type="checkbox" name="exerciseIds" value="${idAttr}" ${checked} />
      ${thumbHtml}
      <span class="assign-exercise-row__text"><strong>${tit}</strong><br /><code class="users-key">${idEsc}</code></span>
    `;
    wrap.appendChild(label);
  }
}

function openAssignExerciseModal(userKey) {
  const user = state.users[userKey];
  if (!user) {
    toast('Utilisateur introuvable.', { error: true });
    return;
  }
  $('#assignExerciseUserKey').value = userKey;
  const si = $('#assignExerciseSearchInput');
  if (si) si.value = '';
  const lbl = $('#assignExerciseUserLabel');
  lbl.textContent = `${buildUserLabel(user)} · ${user?.email || userKey}`;
  renderAssignExerciseList();
  const n = Object.keys(state.exercices || {}).length;
  $('#btnAssignExerciseSubmit').disabled = n === 0;
  $('#assignExerciseModal').hidden = false;
}

function closeUserDetailModal() {
  $('#userDetailModal').hidden = true;
}

function buildUserDetailHtml(userKey) {
  const u = state.users[userKey];
  if (!u) return '<p class="user-detail-muted">Utilisateur introuvable.</p>';

  const signature =
    u.signature != null && String(u.signature).length > 0 ? escapeHtml(String(u.signature)) : null;

  let subsBlock = '';
  const subs = Object.entries(u.souscriptions || {});
  if (subs.length === 0) {
    subsBlock = '<p class="user-detail-muted">Aucune souscription enregistrée.</p>';
  } else {
    subsBlock = '<div class="user-detail-subs-list">';
    for (const [subId, sub] of subs) {
      if (!sub || typeof sub !== 'object') continue;
      const st = resolveSubStatus(sub);
      const titreProg = escapeHtml(
        sub.programTitre || resolveProgramTitre(sub.programId) || sub.programId || '—',
      );
      const pill =
        st === 'paid'
          ? '<span class="user-detail-pill user-detail-pill--paid">Active</span>'
          : st === 'expired'
            ? '<span class="user-detail-pill user-detail-pill--expired">Expirée</span>'
            : '<span class="user-detail-pill user-detail-pill--pending">En attente</span>';
      const slots = sub.slotsPercent && typeof sub.slotsPercent === 'object' ? sub.slotsPercent : null;
      let slotsHtml = '';
      if (slots && Object.keys(slots).length > 0) {
        const lines = Object.entries(slots)
          .sort(([a], [b]) => a.localeCompare(b, 'fr'))
          .map(
            ([k, v]) =>
              `<li><strong>${escapeHtml(formatSlotKeyLabel(k))}</strong> : ${escapeHtml(String(v))} %</li>`,
          )
          .join('');
        slotsHtml = `<p class="user-detail-sub-meta" style="margin-top:8px">Progression par créneau :</p><ul style="margin:0;padding-left:18px;font-size:13px">${lines}</ul>`;
      } else {
        slotsHtml = '<p class="user-detail-muted" style="margin-top:6px;margin-bottom:0">Pas encore de progression enregistrée pour cette ligne.</p>';
      }
      subsBlock += `
        <article class="user-detail-sub-card">
          <h4>${titreProg} ${pill}</h4>
          <div class="user-detail-sub-meta">
            Souscription <code>${escapeHtml(subId)}</code>
            · programme <code>${escapeHtml(String(sub.programId || '—'))}</code>
            ${sub.date ? ` · ${escapeHtml(formatSubsDate(sub.date))}` : ''}
            ${sub.phone ? ` · ${escapeHtml(String(sub.phone))}` : ''}
            ${sub.paymentMethod ? ` · ${escapeHtml(String(sub.paymentMethod))}` : ''}
          </div>
          ${slotsHtml}
        </article>
      `;
    }
    subsBlock += '</div>';
  }

  let exBlock = '';
  const attrEntries = readAttributedExerciseEntries(u);
  if (attrEntries.length === 0) {
    exBlock += '<p class="user-detail-muted">Aucun id dans <code>exercices_attributed</code> (liste vide).</p>';
  } else {
    exBlock += '<ul style="margin:0 0 12px;padding-left:18px">';
    for (const { id, addedAt } of attrEntries) {
      const ex = state.exercices?.[id];
      const tit = escapeHtml(ex?.titre || id);
      const idE = escapeHtml(id);
      const when =
        addedAt && String(addedAt).trim()
          ? escapeHtml(formatSubsDate(addedAt))
          : '<span class="user-detail-muted">(date inconnue)</span>';
      exBlock += `<li><strong>${tit}</strong> — <code>${idE}</code> · attribué le ${when}</li>`;
    }
    exBlock += '</ul>';
  }

  const at = u.exercicesAttribues || {};
  const exList = Object.entries(at);
  if (exList.length > 0) {
    exBlock += '<p class="user-detail-sub-meta" style="margin-bottom:6px">Historique <code>exercicesAttribues</code> (anciennes attributions) :</p><ul style="margin:0;padding-left:18px">';
    for (const [assignId, row] of exList) {
      if (!row || typeof row !== 'object') continue;
      const tit = escapeHtml(row.titre || state.exercices?.[row.exerciseId]?.titre || row.exerciseId || '—');
      const aid = escapeHtml(assignId);
      const eid = escapeHtml(String(row.exerciseId || '—'));
      const when = row.assignedAt ? escapeHtml(formatSubsDate(row.assignedAt)) : '—';
      exBlock += `<li><strong>${tit}</strong> — id <code>${aid}</code>, exercice <code>${eid}</code>, le ${when}</li>`;
    }
    exBlock += '</ul>';
  }

  if (attrEntries.length === 0 && exList.length === 0) {
    exBlock = '<p class="user-detail-muted">Aucun exercice attribué.</p>';
  }

  const rawJson = escapeHtml(JSON.stringify(u, null, 2));

  return `
    <div class="user-detail-section">
      <h3>Identité &amp; compte</h3>
      <dl class="user-detail-dl">
        <dt>Prénom</dt><dd>${escapeHtml(u.prenom || '—')}</dd>
        <dt>Nom</dt><dd>${escapeHtml(u.nom || '—')}</dd>
        <dt>E-mail</dt><dd>${escapeHtml(u.email || '—')}</dd>
        <dt>UID (champ)</dt><dd>${escapeHtml(u.uid || '—')}</dd>
        <dt>Clé RTDB</dt><dd><code>${escapeHtml(userKey)}</code></dd>
        <dt>Signature appareil</dt><dd>${signature ? `<code>${signature}</code>` : '<span class="user-detail-muted">Non définie</span>'}</dd>
      </dl>
    </div>
    <div class="user-detail-section">
      <h3>Souscriptions &amp; progression</h3>
      ${subsBlock}
    </div>
    <div class="user-detail-section">
      <h3>Exercices attribués (<code>exercices_attributed</code>)</h3>
      ${exBlock}
    </div>
    <div class="user-detail-section">
      <h3>Données brutes (JSON)</h3>
      <pre class="user-detail-pre">${rawJson}</pre>
    </div>
  `;
}

function openUserDetailModal(userKey) {
  const el = $('#userDetailModalBody');
  if (el) el.innerHTML = buildUserDetailHtml(userKey);
  $('#userDetailModal').hidden = false;
}

$('#usersSearchInput')?.addEventListener('input', () => {
  if (state.activeTab === 'users') renderUsersList();
});

$('#usersTableBody')?.addEventListener('click', (e) => {
  const assign = e.target.closest('[data-action="assign-exercise"]');
  if (assign?.dataset?.userKey) {
    openAssignExerciseModal(assign.dataset.userKey);
    return;
  }
  const detail = e.target.closest('[data-action="user-detail"]');
  if (detail?.dataset?.userKey) {
    openUserDetailModal(detail.dataset.userKey);
  }
});

$$('[data-action="close-assign-exercise-modal"]').forEach((b) =>
  b.addEventListener('click', closeAssignExerciseModal),
);
$('#assignExerciseSearchInput')?.addEventListener('input', () => {
  if (!$('#assignExerciseModal').hidden) renderAssignExerciseList();
});

$('#assignExerciseModal')?.addEventListener('click', (e) => {
  if (e.target.id === 'assignExerciseModal') closeAssignExerciseModal();
});

$('#formAssignExercise')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const userKey = String($('#assignExerciseUserKey')?.value || '').trim();
  if (!userKey) {
    toast('Utilisateur introuvable.', { error: true });
    return;
  }
  const wrap = $('#assignExerciseList');
  const checked = wrap
    ? Array.from(wrap.querySelectorAll('input[type="checkbox"][name="exerciseIds"]:checked')).map((el) =>
        String(el.value || '').trim(),
      )
    : [];
  const userRow = state.users[userKey];
  const previous = readAttributedExerciseEntries(userRow);
  const prevById = new Map(previous.map((e) => [e.id, e.addedAt]));
  const nowIso = new Date().toISOString();
  const payload = checked.map((id) => {
    if (!prevById.has(id)) return { id, addedAt: nowIso };
    const prevAt = prevById.get(id);
    if (typeof prevAt === 'string' && prevAt.trim()) return { id, addedAt: prevAt.trim() };
    /* Ancienne entrée sans date : on fixe la date au moment de la re-sauvegarde admin. */
    return { id, addedAt: nowIso };
  });
  const btn = $('#btnAssignExerciseSubmit');
  btn.disabled = true;
  try {
    await update(ref(db, `chiro/users/${userKey}`), {
      exercices_attributed: payload,
      exercies_attributed: null,
    });
    toast(
      checked.length === 0
        ? '✓ Liste d’exercices vidée (exercices_attributed)'
        : `✓ ${checked.length} exercice(s) enregistré(s) dans exercices_attributed`,
    );
    closeAssignExerciseModal();
  } catch (err) {
    console.error(err);
    toast(`Erreur : ${err.message}`, { error: true });
  } finally {
    btn.disabled = false;
  }
});

$$('[data-action="close-user-detail-modal"]').forEach((b) =>
  b.addEventListener('click', closeUserDetailModal),
);
$('#userDetailModal')?.addEventListener('click', (e) => {
  if (e.target.id === 'userDetailModal') closeUserDetailModal();
});

function startOfLocalDayMs(date) {
  const d = new Date(date);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Aligné sur la Cloud Function : jours civils depuis paidAt. */
function isPaidSubscriptionExpired(paidAt, duree) {
  if (!paidAt) return false;
  const paid = new Date(paidAt);
  if (Number.isNaN(paid.getTime())) return false;
  const days = Number(duree);
  if (!Number.isFinite(days) || days <= 0) return false;
  const paidStart = startOfLocalDayMs(paid);
  const todayStart = startOfLocalDayMs(new Date());
  return todayStart >= paidStart + days * 86400000;
}

function resolveSubStatus(sub) {
  const raw = String(sub.status ?? '').toLowerCase();
  if (raw === 'expired') return 'expired';
  if (raw === 'paid' || sub.paid === true) {
    if (isPaidSubscriptionExpired(sub.paidAt, sub.duree)) return 'expired';
    return 'paid';
  }
  return 'pending';
}

function subStatusPillHtml(status) {
  if (status === 'paid') {
    return '<span class="subs-status-pill subs-status-pill--paid">Active</span>';
  }
  if (status === 'expired') {
    return '<span class="subs-status-pill subs-status-pill--expired">Expirée</span>';
  }
  return '<span class="subs-status-pill subs-status-pill--pending">En attente</span>';
}

function renderSubscriptionsList() {
  const body = $('#subsTableBody');
  const empty = $('#subsEmpty');
  body.innerHTML = '';

  const filtered = state.subscriptions.filter((s) => {
    const st = resolveSubStatus(s);
    if (state.subFilter === 'paid') return st === 'paid';
    if (state.subFilter === 'pending') return st === 'pending';
    if (state.subFilter === 'expired') return st === 'expired';
    return true;
  });

  if (filtered.length === 0) {
    empty.hidden = false;
    empty.textContent =
      state.subscriptions.length === 0
        ? 'Aucune souscription pour le moment.'
        : 'Aucune souscription dans ce filtre.';
    return;
  }
  empty.hidden = true;

  filtered.forEach((sub) => {
    const row = document.createElement('div');
    const st = resolveSubStatus(sub);
    row.className = `subs-row${st === 'paid' ? ' subs-row--paid' : ''}${st === 'expired' ? ' subs-row--expired' : ''}`;
    row.dataset.uid = sub.uid;
    row.dataset.subId = sub.subId;

    const programTitre = sub.programTitre || resolveProgramTitre(sub.programId);
    const methodLabel = sub.paymentMethod === 'bank' ? 'Virement' : sub.paymentMethod === 'mobile' ? 'Mobile money' : '—';
    const methodCls = sub.paymentMethod === 'bank' ? 'subs-method--bank' : sub.paymentMethod === 'mobile' ? 'subs-method--mobile' : '';
    const dateLabel = formatSubsDate(sub.date);
    const paidAtLabel = sub.paidAt ? formatSubsDate(sub.paidAt) : null;
    const duree = Number(sub.duree) || 7;
    const renewBtn =
      st === 'expired'
        ? `<button type="button" class="subs-renew-btn" data-action="renew-sub">Renouveler (${duree} j)</button>`
        : '';

    row.innerHTML = `
      <div class="subs-col subs-col--user" data-label="Utilisateur">
        <span class="subs-user__name">${escapeHtml(sub._userLabel)}</span>
        <span class="subs-user__email">${escapeHtml(sub._userEmail)}</span>
      </div>
      <div class="subs-col subs-col--program" data-label="Programme">
        <span class="subs-program">${escapeHtml(programTitre || '(Programme inconnu)')}</span>
      </div>
      <div class="subs-col subs-col--phone" data-label="Téléphone">
        <span class="subs-phone">${escapeHtml(sub.phone || '—')}</span>
      </div>
      <div class="subs-col subs-col--method" data-label="Moyen">
        <span class="subs-method ${methodCls}">${escapeHtml(methodLabel)}</span>
      </div>
      <div class="subs-col subs-col--date" data-label="Date">
        <span class="subs-date">${escapeHtml(dateLabel)}</span>
        ${paidAtLabel ? `<span class="subs-paid-at">Activée : ${escapeHtml(paidAtLabel)}</span>` : ''}
      </div>
      <div class="subs-col subs-col--status" data-label="Statut">
        ${subStatusPillHtml(st)}
      </div>
      <div class="subs-col subs-col--paid" data-label="Payé">
        <button
          class="subs-toggle ${st === 'paid' ? 'subs-toggle--on' : ''}"
          type="button"
          data-action="toggle-paid"
          aria-pressed="${st === 'paid' ? 'true' : 'false'}"
          title="${st === 'paid' ? 'Marquer comme non payé' : 'Marquer comme payé'}"
          ${st === 'expired' ? 'disabled' : ''}
        ></button>
      </div>
      <div class="subs-col subs-col--actions" data-label="Actions">
        <div class="subs-actions">${renewBtn || '<span class="user-detail-muted">—</span>'}</div>
      </div>
    `;
    const toggleBtn = row.querySelector('[data-action="toggle-paid"]');
    if (toggleBtn && st !== 'expired') {
      toggleBtn.addEventListener('click', (e) => togglePaid(sub, e.currentTarget));
    }
    const renewEl = row.querySelector('[data-action="renew-sub"]');
    if (renewEl) {
      renewEl.addEventListener('click', () => renewSubscription(sub));
    }
    body.appendChild(row);
  });
}

function resolveProgramTitre(programId) {
  if (!programId) return '';
  return state.programs?.[programId]?.titre ?? '';
}

function formatSubsDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const datePart = d.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return `${datePart} ${timePart}`;
}

async function renewSubscription(sub) {
  const duree = Number(sub.duree) || 7;
  const programTitre = sub.programTitre || resolveProgramTitre(sub.programId) || 'ce programme';
  const ok = window.confirm(
    `Renouveler « ${programTitre} » ?\n\nL'accès repart pour ${duree} jour${duree > 1 ? 's' : ''} à partir d'aujourd'hui.`,
  );
  if (!ok) return;

  const path = `chiro/users/${sub.uid}/souscriptions/${sub.subId}`;
  const now = new Date().toISOString();
  try {
    await update(ref(db), {
      [`${path}/paid`]: true,
      [`${path}/status`]: 'paid',
      [`${path}/paidAt`]: now,
      [`${path}/activation_abonnement`]: now,
      [`${path}/expiredAt`]: null,
    });
    toast(`✓ Souscription renouvelée (${duree} jours)`);
  } catch (err) {
    console.error(err);
    toast(`Échec : ${err.message}`, { error: true });
  }
}

async function togglePaid(sub, button) {
  const st = resolveSubStatus(sub);
  const next = st !== 'paid';
  button.disabled = true;
  try {
    const path = `chiro/users/${sub.uid}/souscriptions/${sub.subId}`;
    const activatedAt = next ? new Date().toISOString() : null;
    await update(ref(db), {
      [`${path}/paid`]: next,
      [`${path}/status`]: next ? 'paid' : 'pending',
      [`${path}/paidAt`]: activatedAt,
      [`${path}/activation_abonnement`]: activatedAt,
      [`${path}/expiredAt`]: null,
    });
    toast(next ? '✓ Souscription payée' : 'Souscription remise en attente');
    // Le listener users → rebuildSubscriptionsFromUsers → renderSubscriptionsList
    // se chargera de redessiner la ligne.
  } catch (err) {
    console.error(err);
    toast(`Échec : ${err.message}`, { error: true });
    button.disabled = false;
  }
}

// Filtres souscriptions
$$('[data-sub-filter]').forEach((b) => {
  b.addEventListener('click', () => {
    state.subFilter = b.dataset.subFilter;
    $$('[data-sub-filter]').forEach((x) => x.classList.toggle('chip--active', x === b));
    renderSubscriptionsList();
  });
});

// ─── Modal package souscription (par programme, RTDB) ─────────────────────────
function normalizePkgBullets(raw) {
  if (!raw) return [...DEFAULT_PACKAGE_MODAL.bullets];
  const arr = Array.isArray(raw) ? raw : Object.values(raw);
  const lines = arr.map((x) => String(x ?? '').trim()).filter((s) => s.length > 0);
  return lines.length > 0 ? lines : [...DEFAULT_PACKAGE_MODAL.bullets];
}

function mergeProgramPackageModal(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const av = r.avatarUrlByType && typeof r.avatarUrlByType === 'object' ? r.avatarUrlByType : {};
  return {
    bullets: normalizePkgBullets(r.bullets),
    prescribedLineTemplate:
      typeof r.prescribedLineTemplate === 'string'
        ? r.prescribedLineTemplate
        : DEFAULT_PACKAGE_MODAL.prescribedLineTemplate,
    priceValue: r.priceValue ?? DEFAULT_PACKAGE_MODAL.priceValue,
    priceHint: r.priceHint ?? DEFAULT_PACKAGE_MODAL.priceHint,
    footerPrefix: r.footerPrefix ?? DEFAULT_PACKAGE_MODAL.footerPrefix,
    subscribeButtonLabel: r.subscribeButtonLabel ?? DEFAULT_PACKAGE_MODAL.subscribeButtonLabel,
    closeButtonLabel: 'Fermer',
    avatarUrlByType: {
      mobilite: String(av.mobilite ?? ''),
      'femme-enceinte': String(av['femme-enceinte'] ?? ''),
    },
  };
}

function createEditProgPkgBulletRow(text) {
  const row = document.createElement('div');
  row.className = 'pkg-bullet';
  row.innerHTML = `
    <input class="field-input" type="text" data-edit-prog-pkg-bullet placeholder="Texte (sans le •)" value="${escapeAttr(text || '')}" />
    <button type="button" class="pkg-bullet__remove" aria-label="Retirer">Retirer</button>
  `;
  row.querySelector('.pkg-bullet__remove').addEventListener('click', () => row.remove());
  return row;
}

function renderEditProgramPackageModal(program) {
  const cfg = mergeProgramPackageModal(program.subscriptionPackageModal);
  const wrap = $('#editProgPkgBullets');
  wrap.innerHTML = '';
  cfg.bullets.forEach((b) => wrap.appendChild(createEditProgPkgBulletRow(b)));

  const form = $('#formEditProgramPackageModal');
  form.elements.prescribedLineTemplate.value = cfg.prescribedLineTemplate;
  form.elements.priceValue.value = cfg.priceValue;
  form.elements.priceHint.value = cfg.priceHint;
  form.elements.footerPrefix.value = cfg.footerPrefix;
  form.elements.subscribeButtonLabel.value = cfg.subscribeButtonLabel;
  form.elements.avatarMobilite.value = cfg.avatarUrlByType.mobilite;
  form.elements.avatarFemme.value = cfg.avatarUrlByType['femme-enceinte'];

  const m = cfg.avatarUrlByType.mobilite?.trim();
  const f = cfg.avatarUrlByType['femme-enceinte']?.trim();
  $('#editProgPkgPreviewMobilite').src = m || '';
  $('#editProgPkgPreviewFemme').src = f || '';

  const hint = $('#editProgPkgPractitionerHint');
  if (hint) hint.textContent = packagePractitionerHintLine(program.type || 'mobilite');
}

function readEditProgPkgBulletsFromForm() {
  return Array.from($('#editProgPkgBullets').querySelectorAll('[data-edit-prog-pkg-bullet]'))
    .map((el) => el.value.trim())
    .filter((s) => s.length > 0);
}

$('#btnEditProgPkgAddBullet').addEventListener('click', () => {
  $('#editProgPkgBullets').appendChild(createEditProgPkgBulletRow(''));
});

$('#formEditProgramPackageModal').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pid = state.currentProgramId;
  if (!pid) return;
  const form = e.currentTarget;
  const btn = $('#btnSaveEditProgPackageModal');
  btn.disabled = true;
  btn.textContent = 'Enregistrement…';
  try {
    const payload = {
      bullets: readEditProgPkgBulletsFromForm(),
      prescribedLineTemplate: form.elements.prescribedLineTemplate.value,
      priceValue: form.elements.priceValue.value.trim(),
      priceHint: form.elements.priceHint.value.trim(),
      footerPrefix: form.elements.footerPrefix.value.trim(),
      subscribeButtonLabel: form.elements.subscribeButtonLabel.value.trim(),
      closeButtonLabel: 'Fermer',
      avatarUrlByType: {
        mobilite: form.elements.avatarMobilite.value.trim(),
        'femme-enceinte': form.elements.avatarFemme.value.trim(),
      },
    };
    if (payload.bullets.length === 0) {
      toast('Ajoute au moins une ligne à puces.', { error: true });
      return;
    }
    await set(ref(db, `chiro/programs/${pid}/subscriptionPackageModal`), payload);
    toast('✓ Modal de souscription enregistré pour ce programme');
  } catch (err) {
    console.error(err);
    toast(`Échec : ${err.message}`, { error: true });
  } finally {
    btn.disabled = false;
    btn.textContent = 'Enregistrer le modal';
  }
});

$('#btnEditProgPkgUploadMobilite').addEventListener('click', () => $('#editProgPkgFileMobilite').click());
$('#btnEditProgPkgUploadFemme').addEventListener('click', () => $('#editProgPkgFileFemme').click());

$('#editProgPkgFileMobilite').addEventListener('change', (e) =>
  handleEditProgPackageAvatarUpload(e, {
    field: 'mobilite',
    previewId: 'editProgPkgPreviewMobilite',
    inputName: 'avatarMobilite',
  }),
);
$('#editProgPkgFileFemme').addEventListener('change', (e) =>
  handleEditProgPackageAvatarUpload(e, {
    field: 'femme-enceinte',
    previewId: 'editProgPkgPreviewFemme',
    inputName: 'avatarFemme',
  }),
);

async function handleEditProgPackageAvatarUpload(event, { field, previewId, inputName }) {
  const input = event.currentTarget;
  const file = input.files?.[0];
  input.value = '';
  const pid = state.currentProgramId;
  if (!file || !pid) return;
  const btn = field === 'mobilite' ? $('#btnEditProgPkgUploadMobilite') : $('#btnEditProgPkgUploadFemme');
  const original = btn.textContent;
  btn.disabled = true;
  btn.textContent = '…';
  try {
    const optimized = await resizeImageFile(file, { maxSize: 512, quality: 0.88 });
    btn.textContent = 'Upload…';
    const path = `chiro/programs/${pid}/subscription-modal-avatar-${field}-${Date.now()}.jpg`;
    const url = await uploadFileToStorage(optimized, path);
    $(`#${previewId}`).src = url;
    $('#formEditProgramPackageModal').elements[inputName].value = url;
    toast(`✓ Avatar ${field} — clique sur « Enregistrer le modal » pour sauver en RTDB`);
  } catch (err) {
    console.error(err);
    toast(`Échec : ${err.message}`, { error: true });
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
}

$('#toggleAppActive')?.addEventListener('change', async (e) => {
  const el = e.target;
  const checked = el.checked;
  el.disabled = true;
  try {
    await set(ref(db, 'chiro/app_active'), checked);
    toast(
      checked
        ? '✓ Application ouverte aux utilisateurs.'
        : '✓ Mode maintenance : l’app affiche l’écran de coupure.',
    );
  } catch (err) {
    console.error(err);
    el.checked = !checked;
    toast(`Erreur : ${err.message}`, { error: true });
  } finally {
    el.disabled = false;
  }
});

// ─── Boot ─────────────────────────────────────────────────────────────────────
attachAppActiveListener();
attachProgramsListener();
attachExercicesListener();
attachCategoriesListener();
attachFooterListener();
attachCheckoutPaymentListener();
attachDiscoverListener();
attachUsersListener();
showView('list');
