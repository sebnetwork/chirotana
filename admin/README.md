# Admin Chirotana

Interface web pour créer des programmes vidéo, uploader les vidéos vers
**Cloudflare Stream** et stocker les liens / vignettes dans **Firebase**
(Realtime Database + Storage).

> ⚠️ **V1 sans authentification.** Les endpoints Cloud Function sont publics —
> ne diffuse pas l'URL Hosting publiquement tant que Firebase Auth n'est pas
> activée. Toutes les écritures (RTDB, Storage, Cloudflare uploads) sont
> protégées uniquement par l'obscurité de l'URL.

## Architecture

```
admin/public/         — site statique (Firebase Hosting)
  index.html / admin.css / admin.js

functions/            — Cloud Functions (proxy API Cloudflare)
  index.js
    getCloudflareDirectUploadUrl  → URL d'upload one-shot
    getCloudflareVideoStatus      → poll readyToStream + URL playback

database.rules.json   — règles RTDB (V1 lecture/écriture libre sur /chiro)
storage.rules         — règles Storage (V1 lecture/écriture libre sur /chiro)
firebase.json         — config combinant Hosting + Functions + RTDB + Storage
.firebaserc           — projet courses-ec4d7
```

## Flux d'upload d'une vidéo

```
[Browser] ──► Cloud Function getCloudflareDirectUploadUrl ──► Cloudflare API
[Browser] ◄── { uid, uploadURL }
[Browser] ──── POST multipart "file" ──────────────────────► Cloudflare Stream  (direct)
[Browser] ──► Cloud Function getCloudflareVideoStatus(uid) ─► Cloudflare API
              (boucle jusqu'à readyToStream: true)
[Browser] ◄── { preview, hls, duration, ... }
[Browser] ──► Firebase RTDB : chiro/programs/{id}/jours/{N}/{matin|soir}
[Browser] ──► Firebase Storage : vignette (optionnel)
```

Le **token Cloudflare ne quitte jamais Cloud Functions** (stocké en `Secret`).

## Déploiement (à faire une fois sur ta machine)

### 1. Login Firebase

```bash
firebase login --reauth
```

### 2. Activer les services côté console

- Realtime Database (déjà fait)
- **Storage** (active-le si ce n'est pas le cas → bucket `courses-ec4d7.appspot.com`)
- **Cloud Functions** : nécessite **plan Blaze** (pay as you go) — sans ça, le déploiement échouera. Aucun coût si tu restes dans le free tier mensuel.

### 3. Stocker les secrets Cloudflare (token + account id)

```bash
cd /Users/sebastienandriantsoa/Projects/chirotana
firebase functions:secrets:set CLOUDFLARE_ACCOUNT_ID
# → coller ton Account ID Cloudflare (console → Stream → API)

firebase functions:secrets:set CLOUDFLARE_API_TOKEN
# → coller un jeton API Cloudflare avec droits Stream (ne pas le committer)
```

### 4. Déployer

```bash
# Tout en une fois
firebase deploy

# Ou par cible
firebase deploy --only functions
firebase deploy --only hosting
firebase deploy --only database
firebase deploy --only storage
```

À la fin, l'URL admin sera de la forme :
**https://courses-ec4d7.web.app**

### 5. Vérifier

```bash
# Tester l'API Cloudflare (remplace ACCOUNT_ID et le jeton par tes valeurs)
curl -X GET "https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/tokens/verify" \
  -H "Authorization: Bearer <CLOUDFLARE_API_TOKEN>"

# Logs Functions
firebase functions:log
```

## Structure RTDB générée par l'admin

```json
{
  "chiro": {
    "programs": {
      "<programId-pushKey>": {
        "titre": "Programme mobilité cervicale",
        "type": "mobilite",
        "duree_jours": 7,
        "photo": "https://firebasestorage.googleapis.com/...",
        "jours": {
          "1": {
            "matin": {
              "titre": "Mobilité cervicale",
              "videoUrl": "https://customer-XXX.cloudflarestream.com/<uid>/watch",
              "vignette": "https://firebasestorage.googleapis.com/...",
              "duree_minutes": 12
            },
            "soir": { ... }
          }
        }
      }
    }
  }
}
```

## Local dev (optionnel)

Tester sans déployer :

```bash
# Émulateurs (Functions + Hosting)
firebase emulators:start
# → http://localhost:5000  (admin)
# → http://localhost:5001  (functions)
```

⚠️ Les émulateurs ne contactent pas la vraie API Cloudflare ; tu pourras tester l'UI mais les uploads échoueront tant que tu ne pointes pas vers la vraie Function.

## TODO_AUTH (V2)

1. Activer **Firebase Auth → Email/Password** dans la console.
2. Créer un user admin.
3. Dans `admin.js` : ajouter `getAuth()` + `signInWithEmailAndPassword`, écran de login.
4. Dans `functions/index.js` : retirer `invoker: 'public'`, vérifier `request.auth.token.email` ∈ allowlist.
5. Resserrer `database.rules.json` et `storage.rules` (`auth != null && auth.token.email in [...]`).
