# Firebase iOS (CocoaPods) — token APNs → `listToken`

## Déjà configuré dans le repo

- `Podfile` : `FirebaseCore`, `FirebaseDatabase`
- `AppDelegate.swift` : permission push, token APNs, cache UserDefaults, écriture RTDB `listToken`
- `database.rules.json` : règles sur `listToken`
- **SPM Firebase retiré** du `.xcodeproj` (éviter doublon avec les pods)

## À faire sur ta machine

### 1. Installer les pods

```bash
cd ios
pod install
```

Ouvre toujours **`PadelProject.xcworkspace`** (pas `.xcodeproj`).

### 2. `GoogleService-Info.plist` (recommandé)

1. [Console Firebase](https://console.firebase.google.com) → projet **courses-ec4d7**
2. App **iOS** — Bundle ID : `com.chirotana.app` (aligné avec `PRODUCT_BUNDLE_IDENTIFIER` Xcode et l’App ID Apple Developer)
3. Télécharger `GoogleService-Info.plist`
4. Glisser dans `ios/PadelProject/`, cocher le target **PadelProject** + **Copy items**
5. Vérifier **Build Phases → Copy Bundle Resources**

Sans ce fichier, `AppDelegate` utilise les options embarquées (fallback `courses-ec4d7`).

### 3. Xcode — Capabilities

Target **PadelProject** → **Signing & Capabilities** :

- Push Notifications
- Background Modes → Remote notifications

### 4. Firebase Console — APNs

Cloud Messaging : clé APNs (.p8) ou certificat push lié à l’app iOS.

### 5. Test

- **iPhone physique** (le token APNs est peu fiable sur simulateur)
- Accepter les notifications au premier lancement
- Console Xcode : `✅ [TOKEN]` ou `ℹ️ [TOKEN] déjà enregistré`
- RTDB : nœud racine **`listToken`** (tableau de strings)
