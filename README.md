# PadelProject

Un projet React Native simple qui affiche "Hello World".

## Configuration

- **React Native**: 0.80.1
- **Plateformes**: iOS (priorité) et Android
- **Serveur Metro**: Inclus et fonctionnel

## Structure du projet

```
PadelProject/
├── assets/           # Dossier pour les images et ressources
├── ios/             # Configuration iOS
│   └── PadelProject.xcworkspace  # Workspace Xcode à utiliser
├── android/         # Configuration Android
├── App.tsx          # Application principale
└── package.json     # Dépendances
```

## Installation

1. Installer les dépendances :
```bash
npm install --legacy-peer-deps
```

2. Pour iOS, installer CocoaPods (déjà fait) :
```bash
cd ios && pod install
```

## Lancement

### iOS (Recommandé)

1. **Avec Xcode** :
   - Ouvrir `ios/PadelProject.xcworkspace` dans Xcode
   - Sélectionner un simulateur iPhone
   - Cliquer sur le bouton "Run" (▶️)

2. **Avec la ligne de commande** :
```bash
npx react-native run-ios
```

### Android

```bash
npx react-native run-android
```

## Serveur Metro

Le serveur Metro est configuré et fonctionnel. Il se lance automatiquement avec les commandes de lancement. Il permet le rechargement à chaud (Hot Reload) pendant le développement.

**Statut du serveur** : ✅ Fonctionnel sur http://localhost:8081

## Ajout d'images

Placez vos images dans le dossier `assets/` et utilisez-les dans votre code :

```javascript
import { Image } from 'react-native';

<Image source={require('./assets/mon-image.png')} />
```

## Développement

- L'application supporte le mode sombre/clair automatiquement
- Le Hot Reload est activé par défaut
- Utilisez `Cmd+R` (iOS) ou `R+R` (Android) pour recharger
- Utilisez `Cmd+D` (iOS) ou `Cmd+M` (Android) pour ouvrir le menu de développement

## Résolution des problèmes

Si vous rencontrez des erreurs de dépendances :
```bash
rm -rf node_modules package-lock.json
npm install --legacy-peer-deps
```
