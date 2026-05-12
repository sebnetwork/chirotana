/**
 * Admin Chirotana — V1 sans authentification.
 *
 *  Vue Liste     : voir/rechercher les programmes
 *  Vue Création  : créer un programme (titre, type, durée, photo Storage)
 *  Vue Édition   : ouvrir un programme → uploader une vidéo Cloudflare + vignette Storage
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
  // Souscriptions (toutes confondues, aplaties)
  users: {}, // { [uid]: user } — pour résoudre nom/email côté admin
  subscriptions: [], // [{ uid, subId, ...subData, _user, _programTitre }]
  subFilter: 'all', // 'all' | 'pending' | 'paid'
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

// ─── DOM helpers ──────────────────────────────────────────────────────────────
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const views = {
  list: $('#viewList'),
  create: $('#viewCreate'),
  edit: $('#viewEdit'),
  categories: $('#viewCategories'),
  editCategory: $('#viewEditCategory'),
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
  } else if (tab === 'subscriptions') {
    showView('subscriptions');
    renderSubscriptionsList();
  }
}

$$('#adminTabs .adminTab').forEach((b) => {
  b.addEventListener('click', () => setActiveTab(b.dataset.tab));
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

// ─── Programmes : load & render liste ─────────────────────────────────────────
function attachProgramsListener() {
  const programsRef = ref(db, 'chiro/programs');
  onValue(
    programsRef,
    (snap) => {
      state.programs = snap.val() || {};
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

function renderProgramsList() {
  const grid = $('#programsGrid');
  const empty = $('#programsEmpty');
  const items = Object.entries(state.programs);

  const filtered = items.filter(([, p]) => state.filter === 'all' || p.type === state.filter);

  grid.querySelectorAll('.program-card').forEach((n) => n.remove());

  if (filtered.length === 0) {
    empty.hidden = false;
    empty.textContent =
      items.length === 0
        ? 'Aucun programme pour le moment.'
        : 'Aucun programme dans cette catégorie.';
    return;
  }
  empty.hidden = true;

  filtered.forEach(([id, p]) => {
    const dayCount = Object.keys(p.jours ?? {}).length;
    const totalSlots = (Number(p.duree_jours) || 0) * 2;
    const filledSlots = countFilledSlots(p);

    const card = document.createElement('div');
    card.className = 'program-card';
    card.dataset.id = id;
    card.innerHTML = `
      <div class="program-card__photo" style="background-image:url('${escapeAttr(p.photo)}')"></div>
      <div class="program-card__body">
        <span class="pill pill--${escapeAttr(p.type)}">${typeLabel(p.type)}</span>
        <h3 class="program-card__title">${escapeHtml(p.titre || '(Sans titre)')}</h3>
        <div class="program-card__meta">
          ${p.duree_jours || 0} jours • ${dayCount} jour(s) configuré(s) • ${filledSlots}/${totalSlots} vidéos
        </div>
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
  return type ?? '';
}

/** Texte d’aide : praticien imposé par le type (aligné sur l’app). */
function packagePractitionerHintLine(programType) {
  if (programType === 'femme-enceinte') {
    return 'Praticien affiché dans le modal (bas du texte + {{name}} dans le template) : Ando Andriantsitohaina — programme « Grossesse / allaitement ».';
  }
  return 'Praticien affiché dans le modal (bas du texte + {{name}} dans le template) : Pierre Monin — programme « Mobilité ».';
}

function getSelectedCreateProgramType() {
  const r = $('#formCreateProgram')?.querySelector('input[name="type"]:checked');
  return r?.value || 'mobilite';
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

$('#formCreateProgram')
  .querySelectorAll('input[name="type"]')
  .forEach((input) => input.addEventListener('change', syncCreateProgramPractitionerHint));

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
  return [...uids];
}

function extractCloudflareUid(videoUrl) {
  const m = String(videoUrl ?? '').match(/cloudflarestream\.com\/([a-f0-9]{32})/i);
  return m?.[1] ?? null;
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

function renderEditView() {
  const p = state.programs[state.currentProgramId];
  if (!p) {
    showView('list');
    return;
  }

  $('#editProgramPhoto').src = p.photo || '';
  $('#editProgramTitre').textContent = p.titre || '(Sans titre)';
  const typeEl = $('#editProgramType');
  typeEl.textContent = typeLabel(p.type);
  typeEl.className = `pill pill--${p.type ?? 'mobilite'}`;
  const dayCount = Object.keys(p.jours ?? {}).length;
  $('#editProgramMeta').textContent = `${p.duree_jours || 0} jours • ${dayCount} jour(s) configuré(s)`;

  const list = $('#daysList');
  list.innerHTML = '';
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
function openUploadModal({ programId, day, periode, existing }) {
  const form = $('#formUploadVideo');
  form.reset();
  form.elements.programId.value = programId;
  form.elements.day.value = String(day);
  form.elements.periode.value = periode;
  form.elements.titre.value = existing?.titre ?? '';
  $('#uploadModalTitle').textContent = `Jour ${day} — ${periode === 'matin' ? 'Matin' : 'Soir'}`;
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

/** Échap ferme le modal s'il est ouvert. */
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#uploadModal').hidden) closeUploadModal();
});

$('#formUploadVideo').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const data = new FormData(form);
  const programId = String(data.get('programId') || '');
  const day = Number(data.get('day') || 0);
  const periode = String(data.get('periode') || '');
  const titre = String(data.get('titre') || '').trim();
  const videoFile = data.get('videoFile');
  const vignetteFile = data.get('vignetteFile');

  if (!programId || !day || !periode || !titre || !(videoFile instanceof File) || videoFile.size === 0) {
    toast('Champs manquants.', { error: true });
    return;
  }

  const submitBtn = $('#btnUploadVideo');
  submitBtn.disabled = true;
  submitBtn.textContent = 'En cours…';
  $('#uploadProgressBlock').hidden = false;
  updateProgress('#uploadProgressFill', '#uploadProgressLabel', 0, 'Préparation Cloudflare…');

  try {
    // 1) Demander l'URL d'upload one-shot à la Cloud Function
    const { data: uploadInfo } = await fnGetUploadUrl({
      maxDurationSeconds: 7200,
      // Vignette par défaut prise au milieu de la vidéo (0 = 1ère frame, 1 = dernière).
      thumbnailTimestampPct: 0.5,
    });
    const { uid, uploadURL } = uploadInfo;
    if (!uid || !uploadURL) throw new Error('Réponse Cloud Function invalide.');

    // 2) Upload direct du fichier vers Cloudflare via XHR (pour la progression)
    updateProgress('#uploadProgressFill', '#uploadProgressLabel', 0, 'Upload vidéo…');
    await uploadFileToCloudflareXhr(videoFile, uploadURL, (pct) => {
      updateProgress('#uploadProgressFill', '#uploadProgressLabel', pct, `Upload vidéo… ${pct}%`);
    });

    // 3) Polling jusqu'à readyToStream
    updateProgress('#uploadProgressFill', '#uploadProgressLabel', 100, 'Encodage Cloudflare…');
    const status = await pollCloudflareReady(uid, 60);
    const videoUrl = derivePlaybackUrl(status, uid);
    if (!videoUrl) throw new Error('Impossible de dériver la videoUrl Cloudflare.');

    // 4) Vignette optionnelle → Firebase Storage (resize avant upload pour économiser bande passante / bytes côté CDN)
    let vignetteUrl = null;
    if (vignetteFile instanceof File && vignetteFile.size > 0) {
      updateProgress('#uploadProgressFill', '#uploadProgressLabel', 100, 'Optimisation vignette…');
      const optimizedVignette = await resizeImageFile(vignetteFile);
      updateProgress('#uploadProgressFill', '#uploadProgressLabel', 100, 'Upload vignette…');
      vignetteUrl = await uploadFileToStorage(
        optimizedVignette,
        `chiro/programs/${programId}/jours/${day}/${periode}_vignette.jpg`,
      );
    }

    // 5) Écriture RTDB
    const slotPath = `chiro/programs/${programId}/jours/${day}/${periode}`;
    const slotData = {
      titre,
      videoUrl,
      duree_minutes: status?.duration ? Math.round(status.duration / 60) : 0,
    };
    if (vignetteUrl) slotData.vignette = vignetteUrl;
    await update(ref(db), { [slotPath]: slotData });

    toast(`✓ Vidéo Jour ${day} ${periode} ajoutée`);
    closeUploadModal();
  } catch (err) {
    console.error(err);
    toast(`Erreur : ${err.message}`, { error: true });
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Uploader';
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

function renderSubscriptionsList() {
  const body = $('#subsTableBody');
  const empty = $('#subsEmpty');
  body.innerHTML = '';

  const filtered = state.subscriptions.filter((s) => {
    if (state.subFilter === 'paid') return s.paid === true;
    if (state.subFilter === 'pending') return s.paid !== true;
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
    row.className = `subs-row ${sub.paid ? 'subs-row--paid' : ''}`;
    row.dataset.uid = sub.uid;
    row.dataset.subId = sub.subId;

    const programTitre = sub.programTitre || resolveProgramTitre(sub.programId);
    const methodLabel = sub.paymentMethod === 'bank' ? 'Virement' : sub.paymentMethod === 'mobile' ? 'Mobile money' : '—';
    const methodCls = sub.paymentMethod === 'bank' ? 'subs-method--bank' : sub.paymentMethod === 'mobile' ? 'subs-method--mobile' : '';
    const dateLabel = formatSubsDate(sub.date);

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
      </div>
      <div class="subs-col subs-col--paid" data-label="Payé">
        <button
          class="subs-toggle ${sub.paid ? 'subs-toggle--on' : ''}"
          type="button"
          data-action="toggle-paid"
          aria-pressed="${sub.paid ? 'true' : 'false'}"
          title="${sub.paid ? 'Marquer comme non payé' : 'Marquer comme payé'}"
        ></button>
      </div>
    `;
    row
      .querySelector('[data-action="toggle-paid"]')
      .addEventListener('click', (e) => togglePaid(sub, e.currentTarget));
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

async function togglePaid(sub, button) {
  const next = !sub.paid;
  button.disabled = true;
  try {
    const path = `chiro/users/${sub.uid}/souscriptions/${sub.subId}`;
    await update(ref(db), {
      [`${path}/paid`]: next,
      [`${path}/status`]: next ? 'paid' : 'pending',
      [`${path}/paidAt`]: next ? new Date().toISOString() : null,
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

// ─── Boot ─────────────────────────────────────────────────────────────────────
attachProgramsListener();
attachCategoriesListener();
attachFooterListener();
attachCheckoutPaymentListener();
attachDiscoverListener();
attachUsersListener();
showView('list');
