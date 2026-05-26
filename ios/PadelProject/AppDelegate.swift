import UIKit
import React
import React_RCTAppDelegate
import ReactAppDependencyProvider
import UserNotifications
import FirebaseCore
import FirebaseDatabase

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  var window: UIWindow?

  var reactNativeDelegate: ReactNativeDelegate?
  var reactNativeFactory: RCTReactNativeFactory?

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    // Cache HTTP partagé pour <Image> (NSURLCache)
    URLCache.shared = URLCache(
      memoryCapacity: 32 * 1024 * 1024,
      diskCapacity: 256 * 1024 * 1024,
      diskPath: "rn-image-cache"
    )

    configureFirebaseIfNeeded()

    let delegate = ReactNativeDelegate()
    let factory = RCTReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    reactNativeDelegate = delegate
    reactNativeFactory = factory

    window = UIWindow(frame: UIScreen.main.bounds)

    factory.startReactNative(
      withModuleName: "PadelProject",
      in: window,
      launchOptions: launchOptions
    )

    let center = UNUserNotificationCenter.current()
    center.requestAuthorization(options: [.alert, .sound, .badge]) { granted, error in
      if granted {
        print("✅ [NOTIFICATIONS] Autorisation accordée pour les notifications push")
        DispatchQueue.main.async {
          application.registerForRemoteNotifications()
          print("📱 [NOTIFICATIONS] Enregistrement pour les notifications à distance en cours...")
        }
      } else {
        print("❌ [NOTIFICATIONS] Autorisation des notifications refusée.")
        if let error = error {
          print("❌ [NOTIFICATIONS] Erreur: \(error.localizedDescription)")
        }
      }
    }

    return true
  }

  /// Configure Firebase (GoogleService-Info.plist dans le bundle si présent, sinon options du projet courses-ec4d7).
  private func configureFirebaseIfNeeded() {
    if FirebaseApp.app() != nil {
      return
    }
    if let path = Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist"),
       let options = FirebaseOptions(contentsOfFile: path) {
      FirebaseApp.configure(options: options)
      print("🔥 [FIREBASE] Initialisé via GoogleService-Info.plist")
      return
    }
    let options = FirebaseOptions(
      googleAppID: "1:133551738323:ios:85b023ea1bdb01fdf0b326",
      gcmSenderID: "133551738323"
    )
    options.apiKey = "AIzaSyAYa_1wl-yVP-ioypnH4eexKqOQWRhthBg"
    options.projectID = "courses-ec4d7"
    options.storageBucket = "courses-ec4d7.appspot.com"
    options.databaseURL = "https://courses-ec4d7.firebaseio.com"
    FirebaseApp.configure(options: options)
    print("🔥 [FIREBASE] Initialisé via options embarquées (courses-ec4d7)")
  }

  func application(
    _ application: UIApplication,
    didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data
  ) {
    let tokenString = deviceToken.map { String(format: "%02.2hhx", $0) }.joined()
    print("✅ [TOKEN] Token APNs récupéré avec succès!")
    print("📱 [TOKEN] Device Token: \(tokenString)")

    let userDefaults = UserDefaults.standard
    let savedToken = userDefaults.string(forKey: "APNsDeviceToken")

    if savedToken == tokenString {
      print("ℹ️ [TOKEN] déjà enregistré — le token est identique à celui en cache local (UserDefaults).")
      return
    }

    userDefaults.set(tokenString, forKey: "APNsDeviceToken")
    print("💾 [TOKEN] Token sauvegardé dans UserDefaults")

    let ref = Database.database().reference()
    print("🔥 [FIREBASE] Connexion à Firebase Realtime Database...")

    ref.child("listToken").observeSingleEvent(of: .value) { snapshot in
      if snapshot.exists() {
        print("✅ [FIREBASE] Le nœud 'listToken' existe déjà dans Firebase")
        if let tokens = snapshot.value as? [String] {
          var tokensArray = tokens
          print("📋 [FIREBASE] Nombre de tokens existants: \(tokensArray.count)")

          if !tokensArray.contains(tokenString) {
            tokensArray.append(tokenString)
            ref.child("listToken").setValue(tokensArray) { error, _ in
              if let error = error {
                print("❌ [FIREBASE] Erreur lors de l'ajout du token: \(error.localizedDescription)")
              } else {
                print("✅ [TOKEN] Token récupéré et enregistré dans Firebase (liste mise à jour)")
                print("📊 [FIREBASE] Nouveau nombre de tokens: \(tokensArray.count)")
              }
            }
          } else {
            print("ℹ️ [TOKEN] déjà enregistré — le token est déjà présent dans Firebase listToken.")
          }
        } else if let dict = snapshot.value as? [String: Any] {
          // Compat : ancienne structure map → on normalise en tableau
          var tokensArray = dict.keys.sorted()
          if !tokensArray.contains(tokenString) {
            tokensArray.append(tokenString)
          }
          ref.child("listToken").setValue(tokensArray) { error, _ in
            if let error = error {
              print("❌ [FIREBASE] Erreur migration liste: \(error.localizedDescription)")
            } else {
              print("✅ [TOKEN] Token récupéré et enregistré (liste normalisée)")
            }
          }
        }
      } else {
        print("ℹ️ [FIREBASE] Le nœud 'listToken' n'existe pas encore. Création de la liste...")
        ref.child("listToken").setValue([tokenString]) { error, _ in
          if let error = error {
            print("❌ [FIREBASE] Erreur lors de la création de la liste: \(error.localizedDescription)")
          } else {
            print("✅ [TOKEN] Token récupéré et enregistré dans Firebase (première entrée)")
            print("📊 [FIREBASE] Token initial: \(tokenString)")
          }
        }
      }
    }
  }

  func application(
    _ application: UIApplication,
    didFailToRegisterForRemoteNotificationsWithError error: Error
  ) {
    print("❌ [NOTIFICATIONS] Échec de l'enregistrement des notifications")
    print("❌ [NOTIFICATIONS] Erreur: \(error.localizedDescription)")
    print("❌ [NOTIFICATIONS] Code d'erreur: \((error as NSError).code)")
  }
}

class ReactNativeDelegate: RCTDefaultReactNativeFactoryDelegate {
  override func sourceURL(for bridge: RCTBridge) -> URL? {
    self.bundleURL()
  }

  override func bundleURL() -> URL? {
#if DEBUG
    RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
#else
    Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#endif
  }
}
