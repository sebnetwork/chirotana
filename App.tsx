import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Appearance,
  Dimensions,
  Easing,
  Image,
  ImageSourcePropType,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Video from 'react-native-video';

import { CloudflareDurationProbe, CloudflareVideoPlayer } from './src/components/CloudflareVideoPlayer';
import { AuthModal } from './src/components/AuthModal';
import { DeleteAccountModal } from './src/components/DeleteAccountModal';
import { NetworkOfflineModal } from './src/components/NetworkOfflineModal';
import { useNetworkStatus } from './src/hooks/useNetworkStatus';
import {
  getDayNumbers,
  flatSlotKey,
  isProgramFlat,
  listFlatVideoEntries,
  programMatchesMainTheme,
  resolveProgramVideoCoverUri,
  type Program,
  type ProgramVideo,
} from './src/services/programs';
import { usePrograms } from './src/services/usePrograms';
import { useHomeCategories } from './src/services/useHomeCategories';
import { useHomeFooter } from './src/services/useHomeFooter';
import { useHomeDiscover } from './src/services/useHomeDiscover';
import {
  fetchHomeCheckoutPayment,
  formatMobileInstruction,
  mergeHomeCheckoutPayment,
  type HomeCheckoutPaymentCopy,
} from './src/services/homeCheckoutPayment';
import type { HomeFooterContact } from './src/services/homeFooter';
import type { DiscoverModalProfile, HomeDiscoverConfig } from './src/services/homeDiscover';
import { discoverImageSource } from './src/services/homeDiscover';
import type { HomeCategory } from './src/services/homeCategories';
import { applyPrescribedTemplate } from './src/services/subscriptionPackageModal';
import {
  buildSlotKey,
  cancelPendingSubscription,
  computeProgramProgress,
  updateSlotCursor,
  type AttributedExerciseRef,
  type ProgramProgress,
} from './src/services/userProgress';
import { useUserProgress } from './src/services/useUserProgress';
import { useExercisesCatalog, type LibraryExercise } from './src/services/useExercisesCatalog';
import { useChiroWhatsapp } from './src/services/useChiroWhatsapp';
import { useChiroAppActive } from './src/services/useChiroAppActive';
import { useDeviceSignatureMismatch } from './src/services/useDeviceSignatureMismatch';
import { useAuth } from './src/services/useAuth';
import { logout } from './src/services/auth';
import { bootstrapImageCache, rememberAndPrefetch } from './src/services/imageCache';
import { syncUserDeviceSignature } from './src/services/deviceSignature';
import { createSubscriptionRequest, type PaymentMethod } from './src/services/subscriptions';

const { height: WINDOW_HEIGHT } = Dimensions.get('window');
const STATUS_BAR_HEIGHT = Platform.OS === 'ios' ? 54 : (StatusBar.currentHeight ?? 24);

// ─── Types ────────────────────────────────────────────────────────────────────
type MainTheme = 'mobilite' | 'femme-enceinte';

function slotHasVideo(video: ProgramVideo | undefined): boolean {
  return Boolean(video?.videoUrl?.trim());
}

/**
 * Précharge + mémoïse une vignette via le service `imageCache` (NSURLCache iOS
 * + miroir AsyncStorage pour rejouer le warm-up au prochain boot). Idempotent.
 */
function prefetchCoverOnce(uri: string | null | undefined) {
  rememberAndPrefetch(uri);
}

/**
 * `<Image>` qui privilégie systématiquement le cache disque (iOS via
 * `cache="force-cache"`) — utile pour les vignettes distantes qu'on revoit
 * en boucle pendant la navigation. Sur Android la prop est ignorée.
 */
type CachedRemoteImageProps = Omit<React.ComponentProps<typeof Image>, 'source'> & {
  uri: string;
};
function CachedRemoteImage({ uri, ...rest }: CachedRemoteImageProps) {
  return <Image {...rest} source={{ uri, cache: 'force-cache' }} />;
}

// ─── Configuration UI ────────────────────────────────────────────────────────
const MAIN_THEMES: { key: MainTheme; label: string }[] = [
  { key: 'mobilite', label: 'Mobilité' },
  { key: 'femme-enceinte', label: 'Grossesse / allaitement' },
];

/** Secondes → `m:ss` (ex. 748.2 → "12:28") — aligné sur la durée Cloudflare. */
function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** Affichage avec unité (ex. "12:28 min"). */
function formatDurationWithMin(totalSeconds: number): string {
  return `${formatDuration(totalSeconds)} min`;
}

// ─── Hooks animation ──────────────────────────────────────────────────────────
function useFadeSlideIn(delay: number = 0) {
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(28)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 520, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(translateY, { toValue: 0, duration: 520, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
  }, []);

  return { opacity, translateY };
}

function useTriggerFadeSlide(triggered: boolean, delay: number = 0) {
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(36)).current;

  useEffect(() => {
    if (!triggered) return;
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 560, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(translateY, { toValue: 0, duration: 560, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
  }, [triggered]);

  return { opacity, translateY };
}

const LAUNCH_SPLASH_MS = 4000;
const LAUNCH_FADE_OUT_MS = 520;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  APP
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function App() {
  const scrollY = useRef(0);
  const discoverOffsetY = useRef(0);
  const [discoverTriggered, setDiscoverTriggered] = useState(false);
  const [activeTab, setActiveTab] = useState<'home' | 'programs' | 'exercises' | 'account'>('home');
  const [showLaunchSplash, setShowLaunchSplash] = useState(true);
  /** L’accueil (ScrollView + animations) ne se monte qu’après la fin du fade du splash. */
  const [homeContentReady, setHomeContentReady] = useState(false);
  const launchSplashOpacity = useRef(new Animated.Value(1)).current;
  const [authModalVisible, setAuthModalVisible] = useState(false);
  const [authModalInitialMode, setAuthModalInitialMode] = useState<'signin' | 'signup'>('signin');
  const [homeCategoryModal, setHomeCategoryModal] = useState<MainTheme | null>(null);
  const [aboutDiscoverModalKey, setAboutDiscoverModalKey] = useState<string | null>(null);
  const { categories: homeCategories } = useHomeCategories();
  const { footer: homeFooterContact } = useHomeFooter();
  const { discover: homeDiscover } = useHomeDiscover();
  const { user, initializing: authInitializing } = useAuth();
  const { attributedExercises, loading: exercisesUserProgLoading } = useUserProgress(user?.uid ?? null);
  const { waUrl: chiroWhatsappUrl } = useChiroWhatsapp();
  const { appActive, rtdbReady: appActiveRtdbReady } = useChiroAppActive();
  const maintenanceMode = appActiveRtdbReady && !appActive;
  const {
    mismatch: signatureDeviceMismatch,
    shouldShowModal: deviceSigMismatch,
    acknowledge: acknowledgeDeviceSigMismatch,
  } = useDeviceSignatureMismatch(user?.uid ?? null, !authInitializing);
  const showDeviceSignatureModal = deviceSigMismatch && !authModalVisible;
  const [paymentProgram, setPaymentProgram] = useState<Program | null>(null);
  const { isConnected: networkConnected, retryCountdown, isReconnecting } = useNetworkStatus();
  const showNetworkOfflineModal = networkConnected === false;

  const openChiroWhatsapp = () => {
    if (chiroWhatsappUrl) {
      Linking.openURL(chiroWhatsappUrl).catch(() => {});
      return;
    }
    Alert.alert(
      'Contact',
      'Le numéro WhatsApp est indisponible pour le moment. Réessaie plus tard.',
    );
  };
  const openAuthModal = (mode: 'signin' | 'signup' = 'signin') => {
    setAuthModalInitialMode(mode);
    setAuthModalVisible(true);
  };

  useEffect(() => {
    bootstrapImageCache();
  }, []);

  useEffect(() => {
    if (typeof Appearance.setColorScheme === 'function') {
      Appearance.setColorScheme('light');
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      Animated.timing(launchSplashOpacity, {
        toValue: 0,
        duration: LAUNCH_FADE_OUT_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          setShowLaunchSplash(false);
          setHomeContentReady(true);
        }
      });
    }, LAUNCH_SPLASH_MS);
    return () => clearTimeout(t);
  }, [launchSplashOpacity]);

  const handleScroll = (e: { nativeEvent: { contentOffset: { y: number } } }) => {
    scrollY.current = e.nativeEvent.contentOffset.y;
    if (!discoverTriggered && discoverOffsetY.current > 0 && scrollY.current + WINDOW_HEIGHT > discoverOffsetY.current + 80) {
      setDiscoverTriggered(true);
    }
  };

  return (
    <View style={styles.container}>
      <Modal
        visible={showLaunchSplash}
        animationType="none"
        presentationStyle="fullScreen"
        statusBarTranslucent
        onRequestClose={() => {}}
      >
        <Animated.View style={[styles.launchSplashRoot, { opacity: launchSplashOpacity }]}>
          <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
          <Image
            source={require('./assets/logo.png')}
            style={styles.launchSplashLogo}
            resizeMode="contain"
          />
        </Animated.View>
      </Modal>

      <StatusBar
        barStyle={activeTab === 'home' ? 'light-content' : 'dark-content'}
        translucent
        backgroundColor="transparent"
      />

      {activeTab === 'home' && homeContentReady && (
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false} onScroll={handleScroll} scrollEventThrottle={16}>
          <Hero
            userEmail={user?.email ?? null}
            onRequestAuth={() => openAuthModal('signin')}
            onLogout={() => {
              logout();
            }}
          />
          <HomePrograms
            categories={homeCategories}
            onCategoryPress={(theme) => setHomeCategoryModal(theme)}
          />
          <Discover
            triggered={discoverTriggered}
            discover={homeDiscover}
            onLayout={(y: number) => { discoverOffsetY.current = y; }}
            onLearnMore={(key) => setAboutDiscoverModalKey(key)}
          />
          <HomeContactFooter contact={homeFooterContact} />
        </ScrollView>
      )}

      {activeTab === 'home' && !homeContentReady && <View style={styles.homeContentPlaceholder} />}

      {activeTab === 'programs' && (
        <ProgramsPage
          onRequestAuth={() => openAuthModal('signin')}
          onPaymentRequest={(program) => setPaymentProgram(program)}
          signatureDeviceMismatch={signatureDeviceMismatch}
        />
      )}

      {activeTab === 'exercises' && (
        <ExercisesPage
          signatureDeviceMismatch={signatureDeviceMismatch}
          attributedExercises={attributedExercises}
          userProgLoading={exercisesUserProgLoading}
        />
      )}

      {activeTab === 'account' && (
        <AccountPage
          onRequestAuth={() => openAuthModal('signin')}
          signatureDeviceMismatch={signatureDeviceMismatch}
        />
      )}

      <BottomNav
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        exerciseBadgeCount={user ? attributedExercises.length : 0}
      />

      <AuthModal
        visible={authModalVisible}
        initialMode={authModalInitialMode}
        onClose={() => setAuthModalVisible(false)}
      />

      {homeCategoryModal ? (
        <HomeCategoryModal
          theme={homeCategoryModal}
          remoteCategory={homeCategories.find((c) => c.key === homeCategoryModal) ?? null}
          onClose={() => setHomeCategoryModal(null)}
          onRequestAuth={() => {
            setHomeCategoryModal(null);
            openAuthModal('signin');
          }}
          onPaymentRequest={(program) => setPaymentProgram(program)}
        />
      ) : null}

      {aboutDiscoverModalKey ? (
        <AboutPractitionerModal
          profile={homeDiscover.modals[aboutDiscoverModalKey] ?? homeDiscover.modals.pierre}
          onClose={() => setAboutDiscoverModalKey(null)}
        />
      ) : null}

      {paymentProgram ? (
        <SubscriptionPaymentModal
          program={paymentProgram}
          uid={user?.uid ?? null}
          onClose={() => setPaymentProgram(null)}
          onRequestAuth={() => {
            setPaymentProgram(null);
            openAuthModal('signin');
          }}
        />
      ) : null}

      <Modal
        visible={showDeviceSignatureModal}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={acknowledgeDeviceSigMismatch}
      >
        <View style={styles.dsmBackdrop}>
          <View style={styles.dsmPanel}>
            <Text style={styles.dsmTitle}>Accès sur un autre appareil</Text>
            <Text style={styles.dsmBody}>
              Tes souscriptions actives sont liées à un autre appareil. Elles ne sont pas
              disponibles sur celui-ci avec ce compte. Pour toute question, contacte-nous.
            </Text>
            <TouchableOpacity
              style={styles.dsmBtnPrimary}
              activeOpacity={0.88}
              onPress={acknowledgeDeviceSigMismatch}
            >
              <Text style={styles.dsmBtnPrimaryText}>C&apos;est compris</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.dsmBtnWhatsapp}
              activeOpacity={0.88}
              onPress={openChiroWhatsapp}
            >
              <Text style={styles.dsmBtnWhatsappText}>Nous contacter</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={maintenanceMode}
        animationType="fade"
        presentationStyle="fullScreen"
        statusBarTranslucent
        onRequestClose={() => {}}
      >
        <View style={styles.maintRoot}>
          <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
          <Image source={require('./assets/logo.png')} style={styles.maintLogo} resizeMode="contain" />
          <Text style={styles.maintTitle}>Application en maintenance</Text>
          <Text style={styles.maintBody}>
            L&apos;application est momentanément indisponible. Réessaie plus tard ou contacte-nous sur
            WhatsApp.
          </Text>
          <TouchableOpacity style={styles.maintBtn} activeOpacity={0.88} onPress={openChiroWhatsapp}>
            <Text style={styles.maintBtnText}>Nous contacter</Text>
          </TouchableOpacity>
        </View>
      </Modal>

      <NetworkOfflineModal
        visible={showNetworkOfflineModal}
        retryCountdown={retryCountdown}
        isReconnecting={isReconnecting}
      />
    </View>
  );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  HOME – Hero
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function Hero({
  userEmail,
  onRequestAuth,
  onLogout,
}: {
  userEmail: string | null;
  onRequestAuth: () => void;
  onLogout: () => void;
}) {
  const logo = useFadeSlideIn(100);
  const kicker = useFadeSlideIn(300);
  const headline = useFadeSlideIn(450);
  const cta = useFadeSlideIn(620);

  return (
    <View style={styles.heroWrapper}>
      <Video source={require('./assets/viedo_banner.mp4')} style={StyleSheet.absoluteFill} resizeMode="cover" repeat muted paused={false} controls={false} ignoreSilentSwitch="obey" />
      <View pointerEvents="none" style={styles.heroDim} />
      <Animated.View style={[styles.heroHeader, { opacity: logo.opacity, transform: [{ translateY: logo.translateY }] }]}>
        <View style={styles.headerLeft}><View style={styles.hamburger} /></View>
        <Image source={require('./assets/logo.png')} style={styles.brandLogo} resizeMode="contain" />
        <View style={styles.headerRight} />
      </Animated.View>
      <View style={styles.heroOverlay}>
        <View style={styles.heroTexts}>
          <Animated.Text style={[styles.heroKicker, { opacity: kicker.opacity, transform: [{ translateY: kicker.translateY }] }]}>BIENVENUE</Animated.Text>
          <Animated.Text style={[styles.heroHeadline, { opacity: headline.opacity, transform: [{ translateY: headline.translateY }] }]}>Retrouvez l'équilibre de{'\n'}votre corps.</Animated.Text>
        </View>
        <Animated.View style={{ opacity: cta.opacity, transform: [{ translateY: cta.translateY }] }}>
          {userEmail ? (
            <View style={styles.heroAuthBox}>
              <Text numberOfLines={1} style={styles.heroUserEmail}>
                {userEmail}
              </Text>
              <TouchableOpacity activeOpacity={0.9} style={styles.heroLogoutBtn} onPress={onLogout}>
                <Text style={styles.heroLogoutText}>Se déconnecter</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity activeOpacity={0.9} style={styles.heroCTA} onPress={onRequestAuth}>
              <Text style={styles.heroCTAText}>Se connecter / S'inscrire</Text>
            </TouchableOpacity>
          )}
        </Animated.View>
      </View>
    </View>
  );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  HOME – Section Programmes (accueil)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function HomePrograms({
  categories,
  onCategoryPress,
}: {
  categories: HomeCategory[];
  onCategoryPress: (theme: MainTheme) => void;
}) {
  const title = useFadeSlideIn(800);
  const card1 = useFadeSlideIn(950);
  const card2 = useFadeSlideIn(1100);

  const mobiliteCard = resolveHomeCard('mobilite', categories);
  const enceinteCard = resolveHomeCard('femme-enceinte', categories);

  return (
    <View style={styles.section}>
      <Animated.Text style={[styles.sectionTitle, { opacity: title.opacity, transform: [{ translateY: title.translateY }] }]}>Programmes</Animated.Text>
      <Animated.Text style={[styles.lead, { opacity: title.opacity, transform: [{ translateY: title.translateY }] }]}>
        Des soins adaptés à chaque étape de vie <Text style={styles.link}>Voir tout</Text>
      </Animated.Text>
      <Animated.View style={{ opacity: card1.opacity, transform: [{ translateY: card1.translateY }] }}>
        <HomeProgramCard
          image={mobiliteCard.image}
          title={mobiliteCard.title}
          subtitle={mobiliteCard.subtitle}
          onPress={() => onCategoryPress('mobilite')}
        />
      </Animated.View>
      <Animated.View style={{ opacity: card2.opacity, transform: [{ translateY: card2.translateY }] }}>
        <HomeProgramCard
          image={enceinteCard.image}
          title={enceinteCard.title}
          subtitle={enceinteCard.subtitle}
          onPress={() => onCategoryPress('femme-enceinte')}
        />
      </Animated.View>
    </View>
  );
}

function HomeProgramCard({
  image,
  title,
  subtitle,
  onPress,
}: {
  image: ImageSourcePropType;
  title: string;
  subtitle: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity activeOpacity={0.92} onPress={onPress} style={styles.card}>
      <Image source={image} style={styles.cardImage} resizeMode="cover" />
      <View style={styles.cardFooter}>
        <View style={styles.cardTexts}>
          <Text style={styles.cardTitle}>{title}</Text>
          <Text style={styles.cardSubtitle}>{subtitle}</Text>
        </View>
        <View style={styles.cardArrowBtn}>
          <Text style={styles.cardArrowIcon}>→</Text>
        </View>
      </View>
    </TouchableOpacity>
  );
}

/** Fusionne le contenu RTDB de la carte d'accueil avec les fallbacks locaux. */
function resolveHomeCard(
  theme: MainTheme,
  categories: HomeCategory[],
): { title: string; subtitle: string; image: ImageSourcePropType } {
  const fallback = HOME_CATEGORY_FALLBACK[theme];
  const remote = categories.find((c) => c.key === theme);
  const title = remote?.card.title?.trim() || fallback.cardTitle;
  const subtitle = remote?.card.subtitle?.trim() || fallback.cardSubtitle;
  const remoteImage = remote?.card.image?.trim() ?? '';
  const image: ImageSourcePropType = remoteImage
    ? { uri: remoteImage }
    : fallback.heroAsset;
  return { title, subtitle, image };
}

// ─── HOME – Modal catégorie (présentation vendeuse + liste programmes) ──────
type CategoryContent = {
  heroAsset: ImageSourcePropType;
  practitionerAvatarAsset: ImageSourcePropType;
  cardTitle: string;
  cardSubtitle: string;
  kicker: string;
  title: string;
  baseline: string;
  description: string;
  benefits: { icon: string; title: string; body: string }[];
  practitionerName: string;
  practitionerRole: string;
  programType: MainTheme;
};

/**
 * Fallback statique : utilisé quand RTDB n'a pas encore répondu, ou quand un
 * champ revient vide (notamment les URLs d'image).
 */
const HOME_CATEGORY_FALLBACK: Record<MainTheme, CategoryContent> = {
  mobilite: {
    heroAsset: require('./assets/mobility.jpg'),
    practitionerAvatarAsset: require('./assets/pierre.jpeg'),
    cardTitle: 'Mobilité & Souplesse',
    cardSubtitle: 'Avec Pierre, spécialiste mobilité',
    kicker: 'MOBILITÉ & SOUPLESSE',
    title: 'Retrouvez votre liberté de mouvement',
    baseline: 'Programmes guidés Matin & Soir, 10 jours pour relâcher les tensions et regagner en amplitude.',
    description:
      "Des séances courtes et précises, conçues pour soulager les tensions cervicales, dorsales et lombaires. " +
      "Vous progressez à votre rythme, chez vous, avec un praticien qui vous accompagne pas à pas.",
    benefits: [
      {
        icon: '✓',
        title: 'Soulagement durable',
        body: 'Mouvements ciblés pour relâcher les zones de tension les plus fréquentes.',
      },
      {
        icon: '✓',
        title: 'Programmes guidés Matin & Soir',
        body: 'Une routine claire de 10 jours, structurée et facile à suivre au quotidien.',
      },
      {
        icon: '✓',
        title: 'Suivi de votre progression',
        body: 'Reprenez là où vous vous êtes arrêté, jour après jour.',
      },
    ],
    practitionerName: 'Pierre Monin',
    practitionerRole: 'Spécialiste mobilité & souplesse',
    programType: 'mobilite',
  },
  'femme-enceinte': {
    heroAsset: require('./assets/grossesse.jpg'),
    practitionerAvatarAsset: require('./assets/ando.jpeg'),
    cardTitle: 'Grossesse / allaitement',
    cardSubtitle: 'Avec Ando, spécialiste grossesse & allaitement',
    kicker: 'GROSSESSE / ALLAITEMENT',
    title: 'Vivez votre maternité en confiance',
    baseline: 'Des séances douces, adaptées à chaque étape de la grossesse et au post-partum.',
    description:
      "Préparez votre corps, soulagez les douleurs courantes (lombaires, bassin, sciatiques) et accompagnez " +
      "votre récupération avec des routines bienveillantes, conçues pour les futures et jeunes mamans.",
    benefits: [
      {
        icon: '✓',
        title: 'Adapté à chaque trimestre',
        body: "Mouvements sûrs et progressifs, validés pour la grossesse et le post-partum.",
      },
      {
        icon: '✓',
        title: 'Soulagement des douleurs',
        body: 'Cible spécifiquement le bassin, le dos et les tensions liées à la grossesse.',
      },
      {
        icon: '✓',
        title: 'Programmes guidés Matin & Soir',
        body: 'Une routine douce de 10 jours, à suivre à votre rythme à la maison.',
      },
    ],
    practitionerName: 'Ando Andriantsitohaina',
    practitionerRole: 'Spécialiste grossesse & allaitement',
    programType: 'femme-enceinte',
  },
};

/** Fusionne le contenu distant (RTDB) avec les fallbacks locaux du modal. */
function resolveHomeCategoryView(
  theme: MainTheme,
  remote: HomeCategory | null,
): {
  hero: ImageSourcePropType;
  kicker: string;
  title: string;
  baseline: string;
  description: string;
  benefits: { icon: string; title: string; body: string }[];
  practitionerName: string;
  practitionerRole: string;
  practitionerAvatar: ImageSourcePropType;
  programType: MainTheme;
} {
  const fallback = HOME_CATEGORY_FALLBACK[theme];
  const heroUri = remote?.modal.hero?.trim() ?? '';
  const avatarUri = remote?.modal.practitioner.avatar?.trim() ?? '';
  const remoteBenefits = remote?.modal.benefits ?? [];
  return {
    hero: heroUri ? ({ uri: heroUri } as ImageSourcePropType) : fallback.heroAsset,
    kicker: remote?.modal.kicker?.trim() || fallback.kicker,
    title: remote?.modal.title?.trim() || fallback.title,
    baseline: remote?.modal.baseline?.trim() || fallback.baseline,
    description: remote?.modal.description?.trim() || fallback.description,
    benefits: remoteBenefits.length > 0 ? remoteBenefits : fallback.benefits,
    practitionerName: remote?.modal.practitioner.name?.trim() || fallback.practitionerName,
    practitionerRole: remote?.modal.practitioner.role?.trim() || fallback.practitionerRole,
    practitionerAvatar: avatarUri
      ? ({ uri: avatarUri } as ImageSourcePropType)
      : fallback.practitionerAvatarAsset,
    programType: theme,
  };
}

function HomeCategoryModal({
  theme,
  remoteCategory,
  onClose,
  onRequestAuth,
  onPaymentRequest,
}: {
  theme: MainTheme;
  remoteCategory: HomeCategory | null;
  onClose: () => void;
  onRequestAuth: () => void;
  onPaymentRequest: (program: Program) => void;
}) {
  const content = useMemo(
    () => resolveHomeCategoryView(theme, remoteCategory),
    [theme, remoteCategory],
  );
  const { programs } = usePrograms();
  const { user } = useAuth();
  const {
    subscriptionsByProgram,
    pendingSubscriptionByProgram,
    expiredSubscriptionByProgram,
  } = useUserProgress(user?.uid ?? null);
  const { waUrl: chiroWhatsappUrl } = useChiroWhatsapp();
  const [packageProgram, setPackageProgram] = useState<Program | null>(null);

  const themePrograms = useMemo(
    () => programs.filter((p) => programMatchesMainTheme(p, content.programType)),
    [programs, content.programType],
  );

  const handleSubscribePress = (program: Program) => {
    if (computeProgramProgress(program, undefined).existingSlotCount === 0) return;
    if (!user) {
      onRequestAuth();
      return;
    }
    setPackageProgram(program);
  };

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={styles.hcRoot}>
        <StatusBar barStyle="light-content" backgroundColor="#000" translucent />
        <ScrollView
          contentContainerStyle={styles.hcScrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* HERO */}
          <View style={styles.hcHeroWrap}>
            <Image source={content.hero} style={styles.hcHeroImg} resizeMode="cover" />
            <View pointerEvents="none" style={styles.hcHeroDim} />
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Fermer"
              onPress={onClose}
              activeOpacity={0.85}
              style={styles.hcCloseBtn}
            >
              <Text style={styles.hcCloseBtnText}>✕</Text>
            </TouchableOpacity>
            <View style={styles.hcHeroBottom}>
              <Text style={styles.hcHeroKicker}>{content.kicker}</Text>
              <Text style={styles.hcHeroTitle}>{content.title}</Text>
              <Text style={styles.hcHeroBaseline}>{content.baseline}</Text>
            </View>
          </View>

          {/* PITCH */}
          <View style={styles.hcSection}>
            <Text style={styles.hcDescription}>{content.description}</Text>
          </View>

          {/* BENEFITS */}
          <View style={styles.hcSection}>
            <Text style={styles.hcSectionTitle}>Pourquoi nos programmes ?</Text>
            <View style={styles.hcBenefitsList}>
              {content.benefits.map((b) => (
                <View key={b.title} style={styles.hcBenefitItem}>
                  <View style={styles.hcBenefitIcon}>
                    <Text style={styles.hcBenefitIconText}>{b.icon}</Text>
                  </View>
                  <View style={styles.hcBenefitBody}>
                    <Text style={styles.hcBenefitTitle}>{b.title}</Text>
                    <Text style={styles.hcBenefitText}>{b.body}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>

          {/* PRACTITIONER */}
          <View style={styles.hcSection}>
            <View style={styles.hcPractitionerCard}>
              <Image
                source={content.practitionerAvatar}
                style={styles.hcPractitionerAvatar}
                resizeMode="cover"
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.hcPractitionerLabel}>Conçu et animé par</Text>
                <Text style={styles.hcPractitionerName}>{content.practitionerName}</Text>
                <Text style={styles.hcPractitionerRole}>{content.practitionerRole}</Text>
              </View>
            </View>
          </View>

          {/* PROGRAMS LIST */}
          <View style={styles.hcSection}>
            <Text style={styles.hcSectionTitle}>Nos programmes disponibles</Text>
            {themePrograms.length === 0 ? (
              <Text style={styles.hcEmpty}>Aucun programme disponible pour le moment.</Text>
            ) : (
              themePrograms.map((p) => {
                const isSubscribed = !!user && subscriptionsByProgram[p.id] === true;
                const isPending =
                  !!user &&
                  !isSubscribed &&
                  Boolean(pendingSubscriptionByProgram[p.id]);
                const isExpired =
                  !!user &&
                  !isSubscribed &&
                  !isPending &&
                  Boolean(expiredSubscriptionByProgram[p.id]);
                return (
                  <HomeCategoryProgramCard
                    key={p.id}
                    program={p}
                    subscribed={isSubscribed}
                    subscriptionPending={isPending}
                    subscriptionExpired={isExpired}
                    whatsappUrl={chiroWhatsappUrl}
                    isAuthenticated={!!user}
                    onSubscribe={() => handleSubscribePress(p)}
                  />
                );
              })
            )}
          </View>

          <View style={{ height: 40 }} />
        </ScrollView>
      </View>

      {packageProgram ? (
        <SubscriptionPackageModal
          program={packageProgram}
          onClose={() => setPackageProgram(null)}
          onSubscribePress={(p) => {
            setPackageProgram(null);
            onPaymentRequest(p);
          }}
        />
      ) : null}
    </Modal>
  );
}

function HomeCategoryProgramCard({
  program,
  subscribed,
  subscriptionPending,
  subscriptionExpired,
  whatsappUrl,
  isAuthenticated,
  onSubscribe,
}: {
  program: Program;
  subscribed: boolean;
  subscriptionPending: boolean;
  subscriptionExpired: boolean;
  whatsappUrl: string | null;
  isAuthenticated: boolean;
  onSubscribe: () => void;
}) {
  const photoUri = program.photo?.trim() ?? '';
  const isRemote = photoUri.length > 0;
  const noVideos = computeProgramProgress(program, undefined).existingSlotCount === 0;

  useEffect(() => {
    if (isRemote) rememberAndPrefetch(photoUri);
  }, [isRemote, photoUri]);

  const openWhatsapp = () => {
    if (whatsappUrl) {
      Linking.openURL(whatsappUrl).catch(() => {});
      return;
    }
    Alert.alert(
      'Contact',
      'Le numéro WhatsApp est indisponible pour le moment. Réessaie plus tard.',
    );
  };

  const buttonLabel = subscribed
    ? 'Souscription en cours'
    : subscriptionPending
      ? 'Nous contacter'
      : noVideos
        ? 'Bientôt disponible'
        : subscriptionExpired
          ? isAuthenticated
            ? 'Souscrire à nouveau'
            : 'Se connecter pour souscrire à nouveau'
          : isAuthenticated
            ? 'Souscrire'
            : 'Se connecter pour souscrire';

  const showPendingPill = subscriptionPending && !subscribed;
  const showActivePill = subscribed && !subscriptionPending;
  const showExpiredPill = subscriptionExpired && !subscribed && !subscriptionPending;
  const comingSoon = noVideos && !subscribed && !subscriptionPending && !subscriptionExpired;

  return (
    <View style={styles.hcProgCard}>
      <View style={styles.hcProgImageWrap}>
        {isRemote ? (
          <CachedRemoteImage uri={photoUri} style={styles.hcProgImage} resizeMode="cover" />
        ) : (
          <Image
            source={require('./assets/mobility.jpg')}
            style={styles.hcProgImage}
            resizeMode="cover"
          />
        )}
        {showActivePill ? (
          <View style={styles.hcProgPill}>
            <Text style={styles.hcProgPillText}>Souscription en cours</Text>
          </View>
        ) : null}
        {showPendingPill ? (
          <View style={styles.hcProgPillPending}>
            <Text style={styles.hcProgPillPendingText}>En attente de validation</Text>
          </View>
        ) : null}
        {showExpiredPill ? (
          <View style={styles.hcProgPillExpired}>
            <Text style={styles.hcProgPillExpiredText}>Expiré</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.hcProgBody}>
        <Text style={styles.hcProgTitle}>{program.titre}</Text>
        <View style={styles.hcProgMetaRow}>
          <Text style={styles.hcProgMeta}>{program.duree_jours} jours</Text>
          <Text style={styles.hcProgMetaDot}>•</Text>
          <Text style={styles.hcProgMeta}>14 vidéos Matin / Soir</Text>
        </View>
        <View style={styles.hcProgPriceRow}>
          <Text style={styles.hcProgPrice}>120.000 Ar</Text>
          <Text style={styles.hcProgPriceHint}>pour 10 jours</Text>
        </View>
        {subscriptionPending && !subscribed ? (
          <Text style={styles.hcProgPendingNote}>En attente de validation</Text>
        ) : null}
        <TouchableOpacity
          style={[
            styles.hcProgBtn,
            subscribed && styles.hcProgBtnSubscribed,
            subscriptionPending && !subscribed && styles.hcProgBtnContact,
            comingSoon && styles.hcProgBtnComingSoon,
          ]}
          activeOpacity={comingSoon ? 1 : 0.88}
          disabled={subscribed || comingSoon}
          onPress={
            subscriptionPending && !subscribed
              ? openWhatsapp
              : comingSoon
                ? undefined
                : onSubscribe
          }
        >
          <Text
            style={[
              styles.hcProgBtnText,
              subscribed && styles.hcProgBtnTextSubscribed,
              subscriptionPending && !subscribed && styles.hcProgBtnTextContact,
              comingSoon && styles.hcProgBtnTextComingSoon,
            ]}
          >
            {buttonLabel}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  HOME – Discover
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function Discover({
  triggered,
  discover,
  onLayout,
  onLearnMore,
}: {
  triggered: boolean;
  discover: HomeDiscoverConfig;
  onLayout: (y: number) => void;
  onLearnMore: (modalKey: string) => void;
}) {
  const title = useTriggerFadeSlide(triggered, 0);
  const t0 = useTriggerFadeSlide(triggered, 120);
  const t1 = useTriggerFadeSlide(triggered, 220);
  const t2 = useTriggerFadeSlide(triggered, 320);
  const t3 = useTriggerFadeSlide(triggered, 420);
  const t4 = useTriggerFadeSlide(triggered, 520);
  const t5 = useTriggerFadeSlide(triggered, 620);
  const t6 = useTriggerFadeSlide(triggered, 720);
  const t7 = useTriggerFadeSlide(triggered, 820);
  const tileAnims = [t0, t1, t2, t3, t4, t5, t6, t7];
  const tiles = discover.tiles.slice(0, 8);

  return (
    <View style={styles.section} onLayout={(e) => onLayout(e.nativeEvent.layout.y)}>
      <Animated.Text
        style={[styles.sectionTitle, { opacity: title.opacity, transform: [{ translateY: title.translateY }] }]}
      >
        {discover.title}
      </Animated.Text>
      <View style={styles.grid}>
        {tiles.map((tile, i) => {
          const anim = tileAnims[i] ?? t0;
          return (
            <Animated.View
              key={`disc-tile-${i}-${tile.kind}`}
              style={[styles.gridItem, { opacity: anim.opacity, transform: [{ translateY: anim.translateY }] }]}
            >
              {tile.kind === 'photo' ? (
                <PhotoCard
                  image={discoverImageSource(tile.imageUrl, tile.fallbackAsset)}
                  name={tile.name}
                  role={tile.role}
                />
              ) : (
                <TextCard
                  style={tile.tint === 'lavender' ? styles.tintedLavender : styles.tintedMint}
                  title={tile.title}
                  body={tile.body}
                  large={!!tile.large}
                  onPress={() => onLearnMore(tile.modalKey)}
                />
              )}
            </Animated.View>
          );
        })}
      </View>
    </View>
  );
}

function phoneToTelHref(phone: string): string {
  const compact = phone.replace(/[^\d+]/g, '');
  return compact.startsWith('+') || compact.startsWith('0') ? `tel:${compact}` : `tel:+${compact}`;
}

function HomeContactFooter({ contact }: { contact: HomeFooterContact }) {
  const phoneHref = phoneToTelHref(contact.phone);

  return (
    <View style={styles.homeContactSection}>
      <Text style={styles.homeContactTitle}>Nous contacter</Text>

      <View style={styles.homeContactBlock}>
        <Text style={styles.homeContactLabel}>E-mail</Text>
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => Linking.openURL(`mailto:${contact.email}`)}
        >
          <Text style={styles.homeContactLink}>{contact.email}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.homeContactBlock}>
        <Text style={styles.homeContactLabel}>Téléphone</Text>
        <TouchableOpacity activeOpacity={0.75} onPress={() => Linking.openURL(phoneHref)}>
          <Text style={styles.homeContactLink}>{contact.phone}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.homeContactBlock}>
        <Text style={styles.homeContactLabel}>Adresses</Text>
        {contact.addressLines.map((line, i) => (
          <Text key={`addr-${i}-${line.slice(0, 32)}`} style={styles.homeContactText}>
            {line}
          </Text>
        ))}
      </View>
    </View>
  );
}

function PhotoCard({ image, name, role }: { image: ImageSourcePropType; name: string; role: string }) {
  return (
    <View style={styles.photoCard}>
      <Image source={image} style={styles.photoCircle} resizeMode="cover" />
      <Text style={styles.namePillTitle} numberOfLines={2}>{name}</Text>
      <Text style={styles.namePillSub} numberOfLines={2}>{role}</Text>
    </View>
  );
}

function TextCard({
  style,
  title,
  body,
  large,
  onPress,
}: {
  style?: object;
  title: string;
  body: string;
  large?: boolean;
  onPress?: () => void;
}) {
  return (
    <View style={[styles.textCard, style, large && styles.textCardLarge]}>
      <Text style={styles.textCardTitle}>{title}</Text>
      <Text style={styles.textCardBody}>{body}</Text>
      <TouchableOpacity activeOpacity={0.9} style={styles.textCardButton} onPress={onPress}>
        <Text style={styles.textCardButtonText}>En savoir plus</Text>
      </TouchableOpacity>
    </View>
  );
}

// ─── Carrousel horizontal auto-scroll (loop seamless) ─────────────────────────
/**
 * Affiche `items` en ligne et fait défiler horizontalement la rangée en boucle.
 *
 * Le truc pour un loop sans saut visuel : on duplique la liste 2x. L'animation
 * translateX va de 0 à -setWidth (largeur d'une copie), puis Animated.loop
 * réinitialise à 0 — comme la 2ème copie occupe à ce moment-là exactement la
 * même position que la 1ère, l'utilisateur ne voit aucun saut.
 */
function AutoScrollLane<T>({
  items,
  itemWidth,
  gap = 12,
  duration = 18000,
  reverse = false,
  renderItem,
}: {
  items: T[];
  itemWidth: number;
  gap?: number;
  duration?: number;
  reverse?: boolean;
  renderItem: (item: T, key: string) => React.ReactNode;
}) {
  const setWidth = (itemWidth + gap) * items.length;
  const translateX = useRef(new Animated.Value(reverse ? -setWidth : 0)).current;

  useEffect(() => {
    if (items.length === 0) return;
    translateX.setValue(reverse ? -setWidth : 0);
    const loop = Animated.loop(
      Animated.timing(translateX, {
        toValue: reverse ? 0 : -setWidth,
        duration,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [setWidth, duration, reverse, translateX, items.length]);

  return (
    <View style={{ overflow: 'hidden' }}>
      <Animated.View
        style={{
          flexDirection: 'row',
          gap,
          transform: [{ translateX }],
        }}
      >
        {[...items, ...items].map((item, i) => renderItem(item, `lane-${i}`))}
      </Animated.View>
    </View>
  );
}

// ─── HOME – Modal "À propos" (présentation d'un praticien) ────────────────────
function AboutPractitionerModal({
  profile,
  onClose,
}: {
  profile: DiscoverModalProfile;
  onClose: () => void;
}) {
  const tintStyle = profile.tint === 'mint' ? styles.apMint : styles.apLavender;
  const avatarSource = discoverImageSource(profile.avatarUrl, profile.fallbackAsset);

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={styles.apRoot}>
        <StatusBar barStyle="dark-content" backgroundColor={COLORS.surface} translucent />
        <ScrollView contentContainerStyle={styles.apScrollContent} showsVerticalScrollIndicator={false}>
          <View style={styles.apTopBar}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Fermer"
              onPress={onClose}
              activeOpacity={0.85}
              style={styles.apCloseBtn}
            >
              <Text style={styles.apCloseBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* Hero */}
          <View style={styles.apHero}>
            <Text style={styles.apHeroKicker}>{profile.heroKicker}</Text>
            <Text style={styles.apHeroTitle}>{profile.heroTitle}</Text>
            <Text style={styles.apHeroBaseline}>{profile.heroBaseline}</Text>
          </View>

          {/* Praticien */}
          <View style={styles.apSection}>
            <View style={[styles.apPractitionerCard, tintStyle]}>
              <Image source={avatarSource} style={styles.apPractitionerAvatar} resizeMode="cover" />
              <View style={styles.apPractitionerInfo}>
                <Text style={styles.apPractitionerName}>{profile.name}</Text>
                <Text style={styles.apPractitionerRole}>{profile.role}</Text>
                <Text style={styles.apPractitionerBio}>{profile.bio}</Text>
              </View>
            </View>
          </View>

          {/* Compétences */}
          <View style={styles.apSection}>
            <Text style={styles.apSectionTitle}>{profile.skillsSectionTitle}</Text>
            <Text style={styles.apSectionSub}>{profile.skillsSectionSub}</Text>
            <View style={styles.apSkillsWrap}>
              {profile.skills.map((s, i) => (
                <View key={`skill-${i}`} style={[styles.apSkillPill, tintStyle]}>
                  <Text style={styles.apSkillText}>{s.label}</Text>
                </View>
              ))}
            </View>
          </View>

          {/* Diplômes */}
          <View style={styles.apSection}>
            <Text style={styles.apSectionTitle}>{profile.diplomasSectionTitle}</Text>
            <Text style={styles.apSectionSub}>{profile.diplomasSectionSub}</Text>
            <View style={styles.apLaneSpacer}>
              <AutoScrollLane
                items={profile.diplomas}
                itemWidth={260}
                gap={12}
                duration={26000}
                renderItem={(d, key) => (
                  <View
                    key={key}
                    style={[styles.apDiplomaCard, tintStyle, { width: 260 }]}
                  >
                    <View style={styles.apDiplomaSeal}>
                      <Text style={styles.apDiplomaSealText}>★</Text>
                    </View>
                    <Text style={styles.apDiplomaTitle} numberOfLines={2}>
                      {d.title}
                    </Text>
                    <Text style={styles.apDiplomaIssuer}>{profile.name}</Text>
                    <Text style={styles.apDiplomaYear}>Obtenu en {d.year}</Text>
                  </View>
                )}
              />
            </View>
          </View>

          {/* Avis */}
          <View style={styles.apSection}>
            <Text style={styles.apSectionTitle}>{profile.reviewsSectionTitle}</Text>
            <Text style={styles.apSectionSub}>{profile.reviewsSectionSub}</Text>
            <View style={styles.apLaneSpacer}>
              <AutoScrollLane
                items={profile.reviews}
                itemWidth={300}
                gap={12}
                duration={32000}
                reverse
                renderItem={(r, key) => (
                  <View key={key} style={[styles.apReviewCard, { width: 300 }]}>
                    <Text style={styles.apReviewStars}>
                      {'★'.repeat(Math.min(5, Math.max(1, Math.round(Number(r.rating) || 5))))}
                    </Text>
                    <Text style={styles.apReviewQuote} numberOfLines={4}>
                      “{r.text}”
                    </Text>
                    <Text style={styles.apReviewName}>{r.name}</Text>
                    <Text style={styles.apReviewRole}>{r.role}</Text>
                  </View>
                )}
              />
            </View>
          </View>

          <View style={{ height: 36 }} />
        </ScrollView>
      </View>
    </Modal>
  );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  PAGE PROGRAMMES
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function ProgramsPage({
  onRequestAuth,
  onPaymentRequest,
  signatureDeviceMismatch,
}: {
  onRequestAuth: () => void;
  onPaymentRequest: (program: Program) => void;
  signatureDeviceMismatch: boolean;
}) {
  const { programs, loading, error } = usePrograms();
  const { user } = useAuth();
  const {
    userKey,
    slotsPercentByProgram,
    subscriptionsByProgram,
    pendingSubscriptionByProgram,
    expiredSubscriptionByProgram,
  } = useUserProgress(user?.uid ?? null);
  const { waUrl: chiroWhatsappUrl } = useChiroWhatsapp();
  const [packageProgram, setPackageProgram] = useState<Program | null>(null);
  const [activeProgram, setActiveProgram] = useState<Program | null>(null);
  const [mainTheme, setMainTheme] = useState<MainTheme>('mobilite');
  const [selectedDay, setSelectedDay] = useState(1);
  const [selectedSlot, setSelectedSlot] = useState<{
    video: ProgramVideo;
    slotKey: string;
  } | null>(null);
  /** Durée réelle (s) par URL Cloudflare, pour les cartes Matin/Soir. */
  const [durationByUrl, setDurationByUrl] = useState<Record<string, number>>({});

  const openProgramVideos = (program: Program) => {
    const isSubscribed = !!user && subscriptionsByProgram[program.id] === true;
    if (!isSubscribed) {
      onRequestAuth();
      return;
    }
    if (signatureDeviceMismatch) {
      return;
    }
    setMainTheme(programMatchesMainTheme(program, 'femme-enceinte') ? 'femme-enceinte' : 'mobilite');
    setSelectedDay(1);
    setActiveProgram(program);
  };

  useEffect(() => {
    if (!activeProgram || !user || !signatureDeviceMismatch) return;
    if (subscriptionsByProgram[activeProgram.id] === true) {
      setActiveProgram(null);
      setSelectedSlot(null);
    }
  }, [activeProgram, user, signatureDeviceMismatch, subscriptionsByProgram]);

  const programsForTheme = useMemo(() => {
    const list = programs.filter((p) => programMatchesMainTheme(p, mainTheme));
    return [...list].sort((a, b) => {
      const aSubscribed = !!user && subscriptionsByProgram[a.id] === true;
      const bSubscribed = !!user && subscriptionsByProgram[b.id] === true;
      if (aSubscribed !== bSubscribed) return aSubscribed ? -1 : 1;
      return a.titre.localeCompare(b.titre, 'fr', { sensitivity: 'base' });
    });
  }, [programs, mainTheme, subscriptionsByProgram, user]);

  useEffect(() => {
    for (const p of programsForTheme) {
      prefetchCoverOnce(p.photo?.trim() || null);
    }
  }, [programsForTheme]);

  useEffect(() => {
    if (!activeProgram) return;
    if (isProgramFlat(activeProgram)) {
      for (const { video } of listFlatVideoEntries(activeProgram)) {
        prefetchCoverOnce(resolveProgramVideoCoverUri(video, { height: 540 }));
      }
      return;
    }
    const days = getDayNumbers(activeProgram);
    const targets = new Set<number>([selectedDay, selectedDay + 1]);
    for (const d of days) {
      if (!targets.has(d)) continue;
      const day = activeProgram.jours?.[String(d)];
      if (!day) continue;
      if (slotHasVideo(day.matin)) {
        prefetchCoverOnce(resolveProgramVideoCoverUri(day.matin, { height: 540 }));
      }
      if (slotHasVideo(day.soir)) {
        prefetchCoverOnce(resolveProgramVideoCoverUri(day.soir, { height: 540 }));
      }
    }
  }, [activeProgram, selectedDay]);

  if (!activeProgram) {
    return (
      <View style={{ flex: 1, paddingTop: STATUS_BAR_HEIGHT + 8 }}>
        <View style={styles.pgHeader}>
          <Text style={styles.pgTitle}>Programmes</Text>
        </View>

        <View style={styles.pgMainThemeRow}>
          {MAIN_THEMES.map((t) => (
            <TouchableOpacity
              key={t.key}
              activeOpacity={0.85}
              onPress={() => setMainTheme(t.key)}
              style={[
                styles.pgMainThemeCard,
                mainTheme === t.key && (t.key === 'mobilite' ? styles.pgMainThemeCardActiveMobilite : styles.pgMainThemeCardActiveFemmes),
              ]}
            >
              <Text style={[
                styles.pgMainThemeLabel,
                mainTheme === t.key && (t.key === 'mobilite' ? styles.pgMainThemeLabelActiveMobilite : styles.pgMainThemeLabelActiveFemmes),
              ]}>{t.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <ScrollView
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: TAB_BAR_HEIGHT + 24, flexGrow: 1 }}
          showsVerticalScrollIndicator={false}
        >
          {loading ? (
            <View style={{ paddingTop: 40 }}>
              <ActivityIndicator />
            </View>
          ) : error ? (
            <Text style={styles.pgEmpty}>Erreur de chargement : {error.message}</Text>
          ) : programsForTheme.length === 0 ? (
            <Text style={styles.pgEmpty}>Aucun programme dans cette catégorie pour le moment.</Text>
          ) : (
            programsForTheme.map((p) => {
              const isSubscribed = !!user && subscriptionsByProgram[p.id] === true;
              const isPending =
                !!user && !isSubscribed && Boolean(pendingSubscriptionByProgram[p.id]);
              const isExpired =
                !!user &&
                !isSubscribed &&
                !isPending &&
                Boolean(expiredSubscriptionByProgram[p.id]);
              const isLocked = !isSubscribed;
              const otherDeviceSubscription =
                signatureDeviceMismatch &&
                !!user &&
                (isSubscribed || isPending);
              const progress = computeProgramProgress(p, slotsPercentByProgram[p.id]);
              return (
                <ProgramOverviewCard
                  key={p.id}
                  program={p}
                  progress={progress}
                  locked={isLocked}
                  subscriptionPending={isPending}
                  subscriptionExpired={isExpired}
                  otherDeviceSubscription={otherDeviceSubscription}
                  whatsappUrl={chiroWhatsappUrl}
                  isAuthenticated={!!user}
                  onResume={() => openProgramVideos(p)}
                  onSubscribePress={() => {
                    if (progress.existingSlotCount === 0) {
                      return;
                    }
                    if (!user) {
                      onRequestAuth();
                      return;
                    }
                    setPackageProgram(p);
                  }}
                />
              );
            })
          )}
        </ScrollView>

        {packageProgram ? (
          <SubscriptionPackageModal
            program={packageProgram}
            onClose={() => setPackageProgram(null)}
            onSubscribePress={(p) => {
              setPackageProgram(null);
              onPaymentRequest(p);
            }}
          />
        ) : null}
      </View>
    );
  }

  const activeProgress = computeProgramProgress(
    activeProgram,
    slotsPercentByProgram[activeProgram.id],
  );

  const flatEntries = isProgramFlat(activeProgram) ? listFlatVideoEntries(activeProgram) : [];

  const dayNumbers = !isProgramFlat(activeProgram) ? getDayNumbers(activeProgram) : [];
  const fallbackDays =
    !isProgramFlat(activeProgram) && dayNumbers.length > 0
      ? dayNumbers
      : !isProgramFlat(activeProgram)
        ? Array.from({ length: activeProgram.duree_jours }, (_, i) => i + 1)
        : [];
  const dayData = !isProgramFlat(activeProgram) ? activeProgram.jours?.[String(selectedDay)] : undefined;
  const completedDays = activeProgress.completedDays;

  return (
    <View style={{ flex: 1, paddingTop: STATUS_BAR_HEIGHT + 8 }}>
      <View style={styles.pgHeader}>
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => setActiveProgram(null)}
          style={styles.pgBackRow}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Text style={styles.pgBackChevron}>←</Text>
          <Text style={styles.pgBackLabel}>Programmes</Text>
        </TouchableOpacity>
        <Text style={styles.pgTitle} numberOfLines={2}>{activeProgram.titre}</Text>
      </View>

      {isProgramFlat(activeProgram) ? (
        flatEntries.length === 0 ? (
          <View style={{ flex: 1, paddingHorizontal: 20 }}>
            <Text style={styles.pgEmpty}>Contenu du programme à venir.</Text>
          </View>
        ) : (
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: TAB_BAR_HEIGHT + 28 }}
            showsVerticalScrollIndicator={false}
          >
            {flatEntries.flatMap(({ key, video }) => {
              const u = video.videoUrl?.trim();
              if (!u) return [];
              const slotK = flatSlotKey(key);
              return [
                <CloudflareDurationProbe
                  key={`probe-${key}`}
                  videoUrl={u}
                  onDuration={(sec) => {
                    setDurationByUrl((prev) => (prev[u] === sec ? prev : { ...prev, [u]: sec }));
                  }}
                />,
                <ProgramSlotCard
                  key={key}
                  periode="libre"
                  video={video}
                  durationSeconds={durationByUrl[u]}
                  progressPercent={activeProgress.slotsPercent[slotK] ?? 0}
                  onPress={() => setSelectedSlot({ video, slotKey: slotK })}
                />,
              ];
            })}
          </ScrollView>
        )
      ) : fallbackDays.length === 0 ? (
        <View style={{ flex: 1, paddingHorizontal: 20 }}>
          <Text style={styles.pgEmpty}>Contenu du programme à venir.</Text>
        </View>
      ) : (
        <>
          <View style={styles.pdPillsRow}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.pdPillsContainer}
            >
              {fallbackDays.map((jour) => {
                const isDone = completedDays.has(jour);
                const isActive = selectedDay === jour;
                return (
                  <TouchableOpacity
                    key={jour}
                    activeOpacity={0.85}
                    onPress={() => setSelectedDay(jour)}
                    style={[
                      styles.pdDayPill,
                      isActive && styles.pdDayPillActive,
                      isDone && !isActive && styles.pdDayPillDone,
                    ]}
                  >
                    <View style={styles.pdDayPillInner}>
                      <Text
                        style={[
                          styles.pdDayPillText,
                          isActive && styles.pdDayPillTextActive,
                        ]}
                        numberOfLines={1}
                      >
                        Jour {jour}
                      </Text>
                      {isDone && (
                        <View style={[styles.pdCheckBadge, isActive && styles.pdCheckBadgeActive]}>
                          <Text style={[styles.pdCheckMark, isActive && styles.pdCheckMarkActive]}>✓</Text>
                        </View>
                      )}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: TAB_BAR_HEIGHT + 28 }}
            showsVerticalScrollIndicator={false}
          >
            {dayData ? (
              (() => {
                const showMatin = slotHasVideo(dayData.matin);
                const showSoir = slotHasVideo(dayData.soir);
                const probeUrls = Array.from(
                  new Set(
                    [showMatin && dayData.matin.videoUrl, showSoir && dayData.soir.videoUrl]
                      .filter(Boolean)
                      .map((url) => String(url).trim())
                      .filter(Boolean),
                  ),
                );
                if (!showMatin && !showSoir) {
                  return (
                    <Text style={styles.pgEmpty}>Aucune vidéo pour ce jour.</Text>
                  );
                }
                return (
                  <>
                    {probeUrls.map((url) => (
                      <CloudflareDurationProbe
                        key={url}
                        videoUrl={url}
                        onDuration={(sec) => {
                          setDurationByUrl((prev) =>
                            prev[url] === sec ? prev : { ...prev, [url]: sec },
                          );
                        }}
                      />
                    ))}
                    {showMatin ? (
                      <ProgramSlotCard
                        periode="matin"
                        video={dayData.matin}
                        durationSeconds={durationByUrl[dayData.matin.videoUrl.trim()]}
                        progressPercent={
                          activeProgress.slotsPercent[buildSlotKey(selectedDay, 'matin')] ?? 0
                        }
                        onPress={() =>
                          setSelectedSlot({
                            video: dayData.matin,
                            slotKey: buildSlotKey(selectedDay, 'matin'),
                          })
                        }
                      />
                    ) : null}
                    {showSoir ? (
                      <ProgramSlotCard
                        periode="soir"
                        video={dayData.soir}
                        durationSeconds={durationByUrl[dayData.soir.videoUrl.trim()]}
                        progressPercent={
                          activeProgress.slotsPercent[buildSlotKey(selectedDay, 'soir')] ?? 0
                        }
                        onPress={() =>
                          setSelectedSlot({
                            video: dayData.soir,
                            slotKey: buildSlotKey(selectedDay, 'soir'),
                          })
                        }
                      />
                    ) : null}
                  </>
                );
              })()
            ) : (
              <Text style={styles.pgEmpty}>Jour introuvable.</Text>
            )}
          </ScrollView>
        </>
      )}

      {selectedSlot && (
        <VideoDetailModal
          video={selectedSlot.video}
          slotKey={selectedSlot.slotKey}
          userKey={userKey}
          programId={activeProgram.id}
          initialStoredPercent={
            slotsPercentByProgram[activeProgram.id]?.[selectedSlot.slotKey] ?? 0
          }
          durationSeconds={durationByUrl[selectedSlot.video.videoUrl?.trim()]}
          onClose={() => setSelectedSlot(null)}
        />
      )}

      {packageProgram ? (
        <SubscriptionPackageModal
          program={packageProgram}
          onClose={() => setPackageProgram(null)}
          onSubscribePress={(p) => {
            setPackageProgram(null);
            onPaymentRequest(p);
          }}
        />
      ) : null}
    </View>
  );
}

function getProgramSessionHost(program: Program): {
  hostName: string;
  avatar: ImageSourcePropType;
} {
  if (
    program.type === 'femme-enceinte' ||
    program.type === 'grossesse' ||
    program.type === 'allaitement'
  ) {
    return {
      hostName: 'Ando Andriantsitohaina',
      avatar: require('./assets/ando.jpeg'),
    };
  }
  return {
    hostName: 'Pierre Monin',
    avatar: require('./assets/pierre.jpeg'),
  };
}

// ─── Carte programme (vue liste) ──────────────────────────────────────────────
function ProgramOverviewCard({
  program,
  progress,
  locked,
  subscriptionPending,
  subscriptionExpired,
  otherDeviceSubscription,
  whatsappUrl,
  isAuthenticated,
  onResume,
  onSubscribePress,
}: {
  program: Program;
  progress: ProgramProgress;
  locked: boolean;
  subscriptionPending: boolean;
  subscriptionExpired: boolean;
  otherDeviceSubscription: boolean;
  whatsappUrl: string | null;
  isAuthenticated: boolean;
  onResume: () => void;
  onSubscribePress: () => void;
}) {
  const totalVideos = progress.existingSlotCount;
  const noVideos = totalVideos === 0;
  const { progressionPercent, hasAnyProgress } = progress;
  const { hostName, avatar } = getProgramSessionHost(program);
  const photoUri = program.photo?.trim() ?? '';
  const isRemotePhoto = photoUri.length > 0;
  const [programPhotoLoaded, setProgramPhotoLoaded] = useState(false);
  const [ppImageLayoutW, setPpImageLayoutW] = useState(0);

  useEffect(() => {
    setProgramPhotoLoaded(false);
  }, [photoUri]);

  const openWhatsapp = () => {
    if (whatsappUrl) {
      Linking.openURL(whatsappUrl).catch(() => {});
      return;
    }
    Alert.alert(
      'Contact',
      'Le numéro WhatsApp est indisponible pour le moment. Réessaie plus tard.',
    );
  };

  const accessBlockedOtherDevice = otherDeviceSubscription && !locked;

  const handlePrimaryPress = () => {
    if (accessBlockedOtherDevice) {
      return;
    }
    if (subscriptionPending && locked) {
      openWhatsapp();
      return;
    }
    if (locked && noVideos) {
      return;
    }
    if (locked) {
      onSubscribePress();
    } else {
      onResume();
    }
  };

  const primaryLabel =
    subscriptionPending && locked
      ? 'Nous contacter'
      : accessBlockedOtherDevice
        ? 'Accès indisponible sur cet appareil'
        : locked && noVideos
          ? 'Bientôt disponible'
          : locked
            ? subscriptionExpired
              ? isAuthenticated
                ? 'Souscrire à nouveau'
                : 'Se connecter pour souscrire à nouveau'
              : isAuthenticated
                ? 'Souscrire'
                : 'Se connecter pour souscrire'
            : hasAnyProgress
              ? 'Reprendre le programme'
              : 'Commencer le programme';

  const comingSoonLocked = locked && noVideos && !subscriptionPending && !subscriptionExpired;

  return (
    <View style={styles.ppCard}>
      <View
        style={styles.ppCardImageWrap}
        onLayout={(e) => setPpImageLayoutW(e.nativeEvent.layout.width)}
      >
        {isRemotePhoto ? (
          <>
            <CachedRemoteImage
              uri={photoUri}
              style={[styles.ppCardImage, { opacity: programPhotoLoaded ? 1 : 0 }]}
              resizeMode="cover"
              onLoad={() => setProgramPhotoLoaded(true)}
              onError={() => setProgramPhotoLoaded(true)}
            />
            {!programPhotoLoaded ? (
              <SlotCoverShimmer width={ppImageLayoutW} />
            ) : null}
          </>
        ) : (
          <Image
            source={require('./assets/mobility.jpg')}
            style={styles.ppCardImage}
            resizeMode="cover"
          />
        )}
        {locked ? (
          <>
            <View style={styles.ppCardLockedOverlay} pointerEvents="none" />
            <View style={styles.ppCardLockBadge} pointerEvents="none">
              <Image
                source={require('./assets/icons_menu/ferme-long-lock.png')}
                style={styles.ppCardLockBadgeIcon}
                resizeMode="contain"
              />
            </View>
          </>
        ) : null}
        {otherDeviceSubscription ||
        (subscriptionPending && locked) ||
        (subscriptionExpired && locked) ? (
          <View style={styles.ppImagePillsColumn} pointerEvents="none">
            {otherDeviceSubscription ? (
              <View style={styles.ppOtherDevicePill}>
                <Text style={styles.ppOtherDevicePillText}>
                  Disponible sur un autre appareil
                </Text>
              </View>
            ) : null}
            {subscriptionPending && locked ? (
              <View style={styles.ppPendingPill}>
                <Text style={styles.ppPendingPillText}>En attente de validation</Text>
              </View>
            ) : null}
            {subscriptionExpired && locked ? (
              <View style={styles.ppExpiredPill}>
                <Text style={styles.ppExpiredPillText}>Expiré</Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
      <View style={styles.ppCardBody}>
        <Text style={styles.ppCardTitle}>{program.titre}</Text>
        <View style={styles.ppHostRow}>
          <Image source={avatar} style={styles.ppHostAvatar} resizeMode="cover" />
          <Text style={styles.ppHostCaption}>
            <Text style={styles.ppHostCaptionPrefix}>Séance effectuée par </Text>
            <Text style={styles.ppHostCaptionName}>{hostName}</Text>
          </Text>
        </View>
        <Text style={styles.ppCardVideos}>{totalVideos} vidéos</Text>
        {!locked ? (
          <View style={styles.ppProgressBlock}>
            <View style={styles.ppProgressMeta}>
              <Text style={styles.ppProgressHint}>Progression</Text>
              <Text style={styles.ppProgressPct}>{progressionPercent} %</Text>
            </View>
            <View style={styles.ppProgressTrack}>
              <View style={[styles.ppProgressFill, { width: `${progressionPercent}%` }]} />
            </View>
          </View>
        ) : null}
        <Text style={styles.ppDuration}>Durée du programme : {program.duree_jours} jours</Text>
        {subscriptionPending && locked ? (
          <Text style={styles.ppPendingNote}>En attente de validation</Text>
        ) : null}
        <TouchableOpacity
          style={[
            styles.ppResumeBtn,
            accessBlockedOtherDevice && styles.ppResumeBtnOtherDeviceDisabled,
            !hasAnyProgress && !locked && !accessBlockedOtherDevice && styles.ppStartBtn,
            locked && !subscriptionPending && !comingSoonLocked && styles.ppLockedBtn,
            locked && subscriptionPending && styles.ppContactBtn,
            comingSoonLocked && styles.ppComingSoonBtn,
          ]}
          activeOpacity={accessBlockedOtherDevice || comingSoonLocked ? 1 : 0.88}
          disabled={accessBlockedOtherDevice || comingSoonLocked}
          onPress={handlePrimaryPress}
        >
          <Text
            style={[
              styles.ppResumeBtnText,
              accessBlockedOtherDevice && styles.ppResumeBtnTextOtherDeviceDisabled,
              comingSoonLocked && styles.ppResumeBtnTextComingSoon,
            ]}
          >
            {primaryLabel}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

/** Brillance animée (skeleton) pendant le chargement d’une URL distante. */
function SlotCoverShimmer({ width }: { width: number }) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(t, {
        toValue: 1,
        duration: 1400,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [t]);

  const w = width > 0 ? width : 360;
  const bandW = Math.max(72, w * 0.4);
  const travel = w + bandW * 1.5;
  const translateX = t.interpolate({
    inputRange: [0, 1],
    outputRange: [-bandW, travel],
  });

  return (
    <View style={[StyleSheet.absoluteFill, styles.pdSlotShimmerBase]} pointerEvents="none">
      <Animated.View
        style={[
          styles.pdSlotShimmerBand,
          { width: bandW, transform: [{ translateX }] },
        ]}
      />
    </View>
  );
}

// ─── Carte vidéo Matin / Soir (détail programme) ───────────────────────────────
function ProgramSlotCard({
  periode,
  video,
  durationSeconds,
  progressPercent,
  onPress,
}: {
  periode: 'matin' | 'soir' | 'libre';
  video: ProgramVideo;
  durationSeconds?: number;
  progressPercent: number;
  onPress: () => void;
}) {
  const label = periode === 'matin' ? 'Matin' : periode === 'soir' ? 'Soir' : 'Vidéo';
  const safePct = Math.max(0, Math.min(100, Math.round(progressPercent)));
  const isDone = safePct >= 60;
  const coverUri = useMemo(
    () => resolveProgramVideoCoverUri(video, { height: 540 }),
    [video.videoUrl, video.vignette, video.vignetteVersion],
  );
  const isRemoteCover = coverUri != null;
  const [remoteThumbLoaded, setRemoteThumbLoaded] = useState(false);
  const [thumbLayoutW, setThumbLayoutW] = useState(0);

  useEffect(() => {
    setRemoteThumbLoaded(false);
    if (coverUri) prefetchCoverOnce(coverUri);
  }, [coverUri]);

  return (
    <TouchableOpacity style={styles.pdSlot} activeOpacity={0.9} onPress={onPress}>
      <View
        style={styles.pdSlotImageWrap}
        onLayout={(e) => setThumbLayoutW(e.nativeEvent.layout.width)}
      >
        {isRemoteCover && coverUri ? (
          <>
            <CachedRemoteImage
              uri={coverUri}
              style={[
                styles.pdSlotImage,
                { opacity: remoteThumbLoaded ? 1 : 0 },
              ]}
              resizeMode="cover"
              onLoad={() => setRemoteThumbLoaded(true)}
              onError={() => setRemoteThumbLoaded(true)}
            />
            {!remoteThumbLoaded ? (
              <SlotCoverShimmer width={thumbLayoutW} />
            ) : null}
          </>
        ) : (
          <Image
            source={require('./assets/mobility.jpg')}
            style={styles.pdSlotImage}
            resizeMode="cover"
          />
        )}
        <View style={styles.pdSlotBadge}>
          <Text style={styles.pdSlotBadgeText}>{label}</Text>
        </View>
        <View style={styles.pdSlotPlay}>
          <Text style={styles.pdSlotPlayIcon}>▶</Text>
        </View>
      </View>
      <View style={styles.pdSlotBody}>
        <Text style={styles.pdSlotTitle} numberOfLines={2}>{video.titre}</Text>
        {durationSeconds != null && durationSeconds > 0 ? (
          <Text style={styles.pdSlotMeta}>{formatDurationWithMin(durationSeconds)}</Text>
        ) : null}
        <View style={styles.pdSlotProgressBlock}>
          <View style={styles.pdSlotProgressMeta}>
            <Text style={styles.pdSlotProgressHint}>Progression</Text>
            <Text style={styles.pdSlotProgressPct}>{safePct} %</Text>
          </View>
          <View style={styles.pdSlotProgressTrack}>
            <View
              style={[
                styles.pdSlotProgressFill,
                { width: `${safePct}%` },
                isDone && styles.pdSlotProgressFillDone,
              ]}
            />
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );
}

// ─── Modal détail vidéo (lecteur Cloudflare) ──────────────────────────────────
/** Pas d'écriture en % du curseur — une écriture Firebase tous les 10% (max ~10 / vidéo). */
const PROGRESS_WRITE_STEP = 10;

function VideoDetailModal({
  video,
  slotKey,
  userKey,
  programId,
  initialStoredPercent,
  durationSeconds,
  onClose,
}: {
  video: ProgramVideo;
  slotKey: string;
  userKey: string | null;
  programId: string;
  initialStoredPercent: number;
  /** Durée connue avant le montage du player (probe Cloudflare côté liste). */
  durationSeconds?: number;
  onClose: () => void;
}) {
  const [realDurationSec, setRealDurationSec] = useState<number | null>(null);

  /**
   * Position de reprise capturée UNE SEULE FOIS au montage. Sinon, à chaque
   * écriture Firebase (toutes les 10%), `initialStoredPercent` change et
   * remonterait le lecteur → boucle play/pause. Si la vidéo est déjà
   * quasi-terminée (≥ 95%), on relance depuis le début.
   */
  const initialStartRef = useRef<number>(
    initialStoredPercent > 0 && initialStoredPercent < 95 ? initialStoredPercent : 0,
  );

  /**
   * Dernier palier de 10% pour lequel on a (ou aurait pu) écrire dans Firebase.
   * Initialisé depuis la valeur déjà stockée → on n'envoie aucune écriture
   * tant que l'utilisateur n'est pas allé au-delà de sa progression précédente.
   */
  const lastBucketRef = useRef(Math.floor((initialStoredPercent ?? 0) / PROGRESS_WRITE_STEP));

  // Reset UNIQUEMENT à changement de vidéo (URL différente).
  useEffect(() => {
    setRealDurationSec(null);
  }, [video.videoUrl]);

  const handleTimeUpdate = ({
    currentTime,
    duration,
  }: {
    currentTime: number;
    duration: number;
  }) => {
    if (!userKey || !duration || !Number.isFinite(duration) || duration <= 0) return;
    const percent = Math.min(100, Math.max(0, (currentTime / duration) * 100));
    const bucket = Math.floor(percent / PROGRESS_WRITE_STEP);
    if (bucket <= lastBucketRef.current) return;

    lastBucketRef.current = bucket;
    updateSlotCursor(userKey, programId, slotKey, percent).catch((err) => {
      console.warn('[userProgress] updateSlotCursor failed', err);
    });
  };

  const displayedDuration = realDurationSec ?? durationSeconds ?? null;

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={styles.mdContainer}>
        <View style={styles.mdHeader}>
          <TouchableOpacity onPress={onClose} style={styles.mdBackBtn}>
            <Text style={styles.mdBackIcon}>←</Text>
          </TouchableOpacity>
          <Text style={styles.mdHeaderTitle} numberOfLines={1}>{video.titre}</Text>
          <View style={styles.mdShareBtn} />
        </View>

        <View style={styles.mdPlayerWrap}>
          <CloudflareVideoPlayer
            videoUrl={video.videoUrl}
            startAtPercent={initialStartRef.current}
            onDurationChange={(sec) => setRealDurationSec(sec)}
            onTimeUpdate={handleTimeUpdate}
          />
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
          <View style={styles.mdInfoSection}>
            <Text style={styles.mdTitle}>{video.titre}</Text>
            {displayedDuration != null && displayedDuration > 0 ? (
              <Text style={styles.mdMeta}>Durée : {formatDurationWithMin(displayedDuration)}</Text>
            ) : null}
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

/** Vignette Storage ou miniature Cloudflare pour une entrée `chiro/exercices`. */
function deriveExerciseThumbUrl(ex: { videoUrl: string; vignette?: string }): string | null {
  const vig = ex.vignette?.trim();
  if (vig) return vig;
  const u = ex.videoUrl?.trim();
  if (!u) return null;
  const m = u.match(/https:\/\/(customer-[^/]+)\.cloudflarestream\.com\/([a-f0-9]{32})\//i);
  if (!m) return null;
  return `https://${m[1]}.cloudflarestream.com/${m[2]}/thumbnails/thumbnail.jpg?height=480&fit=crop`;
}

/** Lecteur plein écran pour un exercice prescrit (pas d’écriture progression programme). */
function ExerciseVideoModal({
  titre,
  videoUrl,
  onClose,
}: {
  titre: string;
  videoUrl: string;
  onClose: () => void;
}) {
  const { width: winW, height: winH } = Dimensions.get('window');
  const playerW = Math.min(winW - 32, 420);
  const playerH = Math.min(winH * 0.62, (playerW * 16) / 9);

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={styles.mdContainer}>
        <View style={styles.mdHeader}>
          <TouchableOpacity onPress={onClose} style={styles.mdBackBtn}>
            <Text style={styles.mdBackIcon}>←</Text>
          </TouchableOpacity>
          <Text style={styles.mdHeaderTitle} numberOfLines={2}>
            {titre}
          </Text>
          <View style={styles.mdShareBtn} />
        </View>
        <View style={[styles.exModalPlayerWrap, { width: playerW, height: playerH }]}>
          <CloudflareVideoPlayer videoUrl={videoUrl} startAtPercent={0} />
        </View>
      </View>
    </Modal>
  );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  PAGE COMPTE
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function AccountPage({
  onRequestAuth,
  signatureDeviceMismatch,
}: {
  onRequestAuth: () => void;
  signatureDeviceMismatch: boolean;
}) {
  const { user, initializing } = useAuth();
  const { programs } = usePrograms();
  const {
    userKey,
    slotsPercentByProgram,
    subscriptionsByProgram,
    pendingSubscriptionByProgram,
    expiredSubscriptionByProgram,
  } = useUserProgress(user?.uid ?? null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [deleteModalVisible, setDeleteModalVisible] = useState(false);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
    }
  };

  const activeSubscribedPrograms = useMemo(
    () => programs.filter((p) => subscriptionsByProgram[p.id] === true),
    [programs, subscriptionsByProgram],
  );

  const pendingPrograms = useMemo(
    () =>
      programs.filter(
        (p) =>
          pendingSubscriptionByProgram[p.id] != null &&
          subscriptionsByProgram[p.id] !== true,
      ),
    [programs, pendingSubscriptionByProgram, subscriptionsByProgram],
  );

  const expiredPrograms = useMemo(
    () =>
      programs.filter(
        (p) =>
          expiredSubscriptionByProgram[p.id] != null &&
          subscriptionsByProgram[p.id] !== true &&
          pendingSubscriptionByProgram[p.id] == null,
      ),
    [programs, expiredSubscriptionByProgram, pendingSubscriptionByProgram, subscriptionsByProgram],
  );

  const confirmCancelPending = (programId: string, titre: string) => {
    const entry = pendingSubscriptionByProgram[programId];
    if (!userKey || !entry) return;
    Alert.alert(
      'Annuler cette souscription ?',
      `La demande pour « ${titre} » sera retirée. Tu pourras souscrire à nouveau plus tard.`,
      [
        { text: 'Retour', style: 'cancel' },
        {
          text: 'Annuler cette souscription',
          style: 'destructive',
          onPress: () => {
            cancelPendingSubscription(userKey, entry.subId).catch(() => {
              Alert.alert('Erreur', 'Impossible d’annuler pour le moment. Réessaie plus tard.');
            });
          },
        },
      ],
    );
  };

  useEffect(() => {
    for (const p of activeSubscribedPrograms) {
      prefetchCoverOnce(p.photo?.trim() || null);
    }
  }, [activeSubscribedPrograms]);

  useEffect(() => {
    for (const p of pendingPrograms) {
      prefetchCoverOnce(p.photo?.trim() || null);
    }
  }, [pendingPrograms]);

  useEffect(() => {
    for (const p of expiredPrograms) {
      prefetchCoverOnce(p.photo?.trim() || null);
    }
  }, [expiredPrograms]);

  return (
    <ScrollView
      style={styles.acContainer}
      contentContainerStyle={{
        paddingTop: STATUS_BAR_HEIGHT + 24,
        paddingBottom: TAB_BAR_HEIGHT + 24,
      }}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.acTitle}>Mon compte</Text>

      {initializing ? (
        <View style={{ paddingTop: 40, alignItems: 'center' }}>
          <ActivityIndicator />
        </View>
      ) : user ? (
        <View style={styles.acCard}>
          <View style={styles.acAvatarWrap}>
            <Text style={styles.acAvatarLetter}>
              {(user.email ?? '?').slice(0, 1).toUpperCase()}
            </Text>
          </View>
          <Text style={styles.acEmail}>{user.email}</Text>
          <TouchableOpacity
            style={[styles.acLogoutBtn, loggingOut && { opacity: 0.6 }]}
            activeOpacity={0.85}
            onPress={handleLogout}
            disabled={loggingOut}
          >
            <Text style={styles.acLogoutBtnText}>
              {loggingOut ? 'Déconnexion…' : 'Se déconnecter'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.acDeleteAccountBtn}
            activeOpacity={0.85}
            onPress={() => setDeleteModalVisible(true)}
            disabled={loggingOut}
          >
            <Text style={styles.acDeleteAccountBtnText}>Supprimer mon compte</Text>
          </TouchableOpacity>

          {user ? (
            <DeleteAccountModal
              visible={deleteModalVisible}
              uid={user.uid}
              onClose={() => setDeleteModalVisible(false)}
              onDeleted={() => {
                setDeleteModalVisible(false);
              }}
            />
          ) : null}

          <View style={styles.acSubsSection}>
            <Text style={styles.acSubsTitle}>En attente de validation</Text>
            {pendingPrograms.length === 0 ? (
              <Text style={styles.acSubsEmpty}>Aucune demande en attente.</Text>
            ) : (
              pendingPrograms.map((program) => {
                const photoUri = program.photo?.trim() ?? '';
                return (
                  <View key={`pending-${program.id}`} style={styles.acSubCard}>
                    <View style={styles.acSubImageWrap}>
                      {photoUri ? (
                        <CachedRemoteImage
                          uri={photoUri}
                          style={styles.acSubImage}
                          resizeMode="cover"
                        />
                      ) : (
                        <Image
                          source={require('./assets/mobility.jpg')}
                          style={styles.acSubImage}
                          resizeMode="cover"
                        />
                      )}
                    </View>
                    <View style={styles.acSubBody}>
                      <View style={styles.acSubHead}>
                        <Text style={styles.acSubTitle} numberOfLines={1}>
                          {program.titre}
                        </Text>
                        <View style={styles.acPendingPill}>
                          <Text style={styles.acPendingPillText}>
                            En attente de validation
                          </Text>
                        </View>
                        {signatureDeviceMismatch ? (
                          <View style={styles.acOtherDevicePill}>
                            <Text style={styles.acOtherDevicePillText}>
                              Disponible sur un autre appareil
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <TouchableOpacity
                        style={styles.acCancelPendingBtn}
                        activeOpacity={0.88}
                        onPress={() => confirmCancelPending(program.id, program.titre)}
                      >
                        <Text style={styles.acCancelPendingBtnText}>
                          Annuler cette souscription
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}
          </View>

          <View style={styles.acSubsSection}>
            <Text style={styles.acSubsTitle}>Mes souscriptions actives</Text>
            {activeSubscribedPrograms.length === 0 ? (
              <Text style={styles.acSubsEmpty}>
                Aucune souscription active pour le moment.
              </Text>
            ) : (
              activeSubscribedPrograms.map((program) => {
                const progress = computeProgramProgress(
                  program,
                  slotsPercentByProgram[program.id],
                );
                const photoUri = program.photo?.trim() ?? '';
                return (
                  <View key={program.id} style={styles.acSubCard}>
                    <View style={styles.acSubImageWrap}>
                      {photoUri ? (
                        <CachedRemoteImage
                          uri={photoUri}
                          style={styles.acSubImage}
                          resizeMode="cover"
                        />
                      ) : (
                        <Image
                          source={require('./assets/mobility.jpg')}
                          style={styles.acSubImage}
                          resizeMode="cover"
                        />
                      )}
                    </View>
                    <View style={styles.acSubBody}>
                      <View style={styles.acSubHead}>
                        <Text style={styles.acSubTitle} numberOfLines={1}>
                          {program.titre}
                        </Text>
                        <View style={styles.acSubPill}>
                          <Text style={styles.acSubPillText}>
                            Souscription en cours
                          </Text>
                        </View>
                        {signatureDeviceMismatch ? (
                          <View style={styles.acOtherDevicePill}>
                            <Text style={styles.acOtherDevicePillText}>
                              Disponible sur un autre appareil
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <View style={styles.acSubProgressMeta}>
                        <Text style={styles.acSubProgressHint}>Progression</Text>
                        <Text style={styles.acSubProgressPct}>
                          {progress.progressionPercent} %
                        </Text>
                      </View>
                      <View style={styles.acSubProgressTrack}>
                        <View
                          style={[
                            styles.acSubProgressFill,
                            { width: `${progress.progressionPercent}%` },
                          ]}
                        />
                      </View>
                    </View>
                  </View>
                );
              })
            )}
          </View>

          <View style={styles.acSubsSection}>
            <Text style={styles.acSubsTitle}>Souscriptions expirées</Text>
            {expiredPrograms.length === 0 ? (
              <Text style={styles.acSubsEmpty}>Aucune souscription expirée.</Text>
            ) : (
              expiredPrograms.map((program) => {
                const progress = computeProgramProgress(
                  program,
                  slotsPercentByProgram[program.id],
                );
                const photoUri = program.photo?.trim() ?? '';
                return (
                  <View key={`expired-${program.id}`} style={styles.acSubCard}>
                    <View style={styles.acSubImageWrap}>
                      {photoUri ? (
                        <CachedRemoteImage
                          uri={photoUri}
                          style={styles.acSubImage}
                          resizeMode="cover"
                        />
                      ) : (
                        <Image
                          source={require('./assets/mobility.jpg')}
                          style={styles.acSubImage}
                          resizeMode="cover"
                        />
                      )}
                    </View>
                    <View style={styles.acSubBody}>
                      <View style={styles.acSubHead}>
                        <Text style={styles.acSubTitle} numberOfLines={1}>
                          {program.titre}
                        </Text>
                        <View style={styles.acExpiredPill}>
                          <Text style={styles.acExpiredPillText}>Expiré</Text>
                        </View>
                      </View>
                      <Text style={styles.acExpiredHint}>
                        Ta période d&apos;accès est terminée. Contacte-nous ou souscris à
                        nouveau depuis l&apos;onglet Programmes.
                      </Text>
                      {progress.hasAnyProgress ? (
                        <>
                          <View style={styles.acSubProgressMeta}>
                            <Text style={styles.acSubProgressHint}>Progression</Text>
                            <Text style={styles.acSubProgressPct}>
                              {progress.progressionPercent} %
                            </Text>
                          </View>
                          <View style={styles.acSubProgressTrack}>
                            <View
                              style={[
                                styles.acSubProgressFill,
                                { width: `${progress.progressionPercent}%` },
                              ]}
                            />
                          </View>
                        </>
                      ) : null}
                    </View>
                  </View>
                );
              })
            )}
          </View>
        </View>
      ) : (
        <View style={styles.acCard}>
          <Text style={styles.acIntro}>
            Connecte-toi pour suivre ta progression et accéder à tes programmes.
          </Text>
          <TouchableOpacity
            style={styles.acAuthBtn}
            activeOpacity={0.88}
            onPress={onRequestAuth}
          >
            <Text style={styles.acAuthBtnText}>Se connecter / S'inscrire</Text>
          </TouchableOpacity>
        </View>
      )}
    </ScrollView>
  );
}

/** Libellé « Ajouté il y a … » pour une date ISO (ou données sans date). */
function formatExerciseAddedRelative(addedAt: string | null, nowMs: number): string {
  if (!addedAt || !addedAt.trim()) return 'Ajouté récemment';
  const t = Date.parse(addedAt);
  if (!Number.isFinite(t)) return 'Ajouté récemment';
  const diffSec = Math.max(0, Math.floor((nowMs - t) / 1000));
  if (diffSec < 60) return 'Ajouté à l’instant';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return diffMin <= 1 ? 'Ajouté il y a 1 min' : `Ajouté il y a ${diffMin} min`;
  }
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) {
    return diffH <= 1 ? 'Ajouté il y a 1 h' : `Ajouté il y a ${diffH} h`;
  }
  const diffD = Math.floor(diffH / 24);
  if (diffD < 7) {
    return diffD <= 1 ? 'Ajouté il y a 1 jour' : `Ajouté il y a ${diffD} jours`;
  }
  const diffW = Math.floor(diffD / 7);
  if (diffW < 5) {
    return diffW <= 1 ? 'Ajouté il y a 1 semaine' : `Ajouté il y a ${diffW} semaines`;
  }
  const diffM = Math.floor(diffD / 30);
  if (diffM < 12) {
    return diffM <= 1 ? 'Ajouté il y a 1 mois' : `Ajouté il y a ${diffM} mois`;
  }
  const diffY = Math.floor(diffD / 365);
  return diffY <= 1 ? 'Ajouté il y a plus d’un an' : `Ajouté il y a ${diffY} ans`;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  PAGE EXERCICES (séances prescrites par le praticien)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function ExercisesPage({
  signatureDeviceMismatch,
  attributedExercises,
  userProgLoading,
}: {
  signatureDeviceMismatch: boolean;
  attributedExercises: AttributedExerciseRef[];
  userProgLoading: boolean;
}) {
  const { user, initializing } = useAuth();
  const { exercisesById, loading: catalogLoading } = useExercisesCatalog();
  const { waUrl: chiroWhatsappUrl } = useChiroWhatsapp();
  const [activeExercise, setActiveExercise] = useState<LibraryExercise | null>(null);
  const [relativeClock, setRelativeClock] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setRelativeClock(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  /** Même règle que les programmes : lecture réservée à l’appareil dont la signature est en RTDB. */
  const exercisePlaybackBlocked =
    !!user && signatureDeviceMismatch && attributedExercises.length > 0;

  useEffect(() => {
    if (exercisePlaybackBlocked) {
      setActiveExercise(null);
    }
  }, [exercisePlaybackBlocked]);

  const assignedExercises = useMemo(() => {
    const list: (LibraryExercise & { addedAt: string | null })[] = [];
    for (const ref of attributedExercises) {
      const ex = exercisesById[ref.id];
      if (ex) list.push({ ...ex, addedAt: ref.addedAt });
    }
    return list;
  }, [attributedExercises, exercisesById]);

  const orphanIds = useMemo(
    () => (user ? attributedExercises.filter((r) => !exercisesById[r.id]).map((r) => r.id) : []),
    [user, attributedExercises, exercisesById],
  );

  useEffect(() => {
    for (const ex of assignedExercises) {
      const u = deriveExerciseThumbUrl(ex);
      if (u) prefetchCoverOnce(u);
    }
  }, [assignedExercises]);

  const openConsultationWhatsapp = () => {
    if (chiroWhatsappUrl) {
      Linking.openURL(chiroWhatsappUrl).catch(() => {});
      return;
    }
    Alert.alert(
      'Contact',
      'Le numéro WhatsApp est indisponible pour le moment. Réessaie plus tard.',
    );
  };

  const waitingCatalog =
    !!user && attributedExercises.length > 0 && (userProgLoading || catalogLoading);
  const showList = !!user && assignedExercises.length > 0 && !waitingCatalog;
  const showEmptyHowItWorks =
    !waitingCatalog &&
    (!user || (user && attributedExercises.length === 0 && !userProgLoading));

  if (initializing) {
    return (
      <View style={[styles.exContainer, { paddingTop: STATUS_BAR_HEIGHT + 48, alignItems: 'center' }]}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <>
      <ScrollView
        style={styles.exContainer}
        contentContainerStyle={{
          paddingTop: STATUS_BAR_HEIGHT + 24,
          paddingBottom: TAB_BAR_HEIGHT + 24,
          flexGrow: 1,
        }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.exHeader}>
          <Text style={styles.exTitle}>Mes Exercices</Text>
        </View>

        {waitingCatalog ? (
          <View style={{ paddingVertical: 32, alignItems: 'center' }}>
            <ActivityIndicator />
            <Text style={[styles.exEmptyBody, { textAlign: 'center', marginTop: 12, marginBottom: 0 }]}>
              Chargement de tes vidéos prescrites…
            </Text>
          </View>
        ) : null}

        {showList ? (
          <View style={styles.exAssignedBlock}>
            <Text style={styles.exSectionTitle}>Tes vidéos prescrites</Text>
            {assignedExercises.map((ex) => {
              const thumb = deriveExerciseThumbUrl(ex);
              const durLabel =
                ex.duree_minutes != null && ex.duree_minutes > 0
                  ? `~${ex.duree_minutes} min`
                  : null;
              const blocked = exercisePlaybackBlocked;
              return (
                <TouchableOpacity
                  key={ex.id}
                  style={[styles.exAssignedCard, blocked && styles.exAssignedCardBlocked]}
                  activeOpacity={blocked ? 1 : 0.88}
                  disabled={blocked}
                  onPress={() => setActiveExercise(ex)}
                >
                  <View style={styles.exAssignedThumbWrap}>
                    {thumb ? (
                      <CachedRemoteImage uri={thumb} style={styles.exAssignedThumb} resizeMode="cover" />
                    ) : (
                      <View style={[styles.exAssignedThumb, styles.exAssignedThumbPlaceholder]} />
                    )}
                    {blocked ? (
                      <>
                        <View style={styles.ppCardLockedOverlay} pointerEvents="none" />
                        <View style={styles.ppCardLockBadge} pointerEvents="none">
                          <Image
                            source={require('./assets/icons_menu/ferme-long-lock.png')}
                            style={styles.ppCardLockBadgeIcon}
                            resizeMode="contain"
                          />
                        </View>
                        <View style={styles.exAssignedThumbPills} pointerEvents="none">
                          <View style={styles.ppOtherDevicePill}>
                            <Text style={styles.ppOtherDevicePillText} numberOfLines={2}>
                              Autre appareil
                            </Text>
                          </View>
                        </View>
                      </>
                    ) : (
                      <View style={styles.exAssignedPlayOverlay} pointerEvents="none">
                        <View style={styles.exAssignedPlayBtn}>
                          <Text style={styles.exAssignedPlayIcon}>▶</Text>
                        </View>
                      </View>
                    )}
                  </View>
                  <View style={styles.exAssignedBody}>
                    <Text style={styles.exAssignedTitle} numberOfLines={2}>
                      {ex.titre || 'Exercice'}
                    </Text>
                    {durLabel ? (
                      <Text style={styles.exAssignedMeta}>{durLabel}</Text>
                    ) : (
                      <Text style={styles.exAssignedMeta}>Vidéo</Text>
                    )}
                    <Text style={styles.exAssignedMeta}>
                      {formatExerciseAddedRelative(ex.addedAt ?? null, relativeClock)}
                    </Text>
                    {blocked ? (
                      <Text style={styles.exAssignedOtherDeviceHint} numberOfLines={2}>
                        Disponible sur l’appareil lié à ton compte.
                      </Text>
                    ) : null}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}

        {orphanIds.length > 0 && !waitingCatalog ? (
          <Text style={[styles.exEmptyBody, { marginHorizontal: 20, marginBottom: 12 }]}>
            Certaines prescriptions ne sont pas disponibles dans l’app ({orphanIds.length}).
          </Text>
        ) : null}

        {showEmptyHowItWorks ? (
          <View style={styles.exEmptyCard}>
            <Text style={styles.exEmptyKicker}>
              {!user
                ? 'Connecte-toi pour voir tes vidéos'
                : 'Pour l’instant, rien n’est enregistré'}
            </Text>
            <Text style={styles.exEmptyTitle}>À quoi sert cette page ?</Text>
            <Text style={styles.exEmptyBody}>
              Ici apparaîtront les séances que ton praticien te prescrit après une consultation : des
              enchaînements pensés pour toi, à suivre chez toi dans la continuité de ton suivi.
            </Text>
            <Text style={[styles.exEmptyBody, styles.exEmptyBodyLast]}>
              Dès qu’il en aura ajouté à ton compte, elles s’affichent automatiquement ici (mise à jour en
              direct).
            </Text>
          </View>
        ) : null}

        <TouchableOpacity
          style={styles.exConsultBtn}
          activeOpacity={0.88}
          onPress={openConsultationWhatsapp}
        >
          <Text style={styles.exConsultBtnText}>Demander une consultation</Text>
        </TouchableOpacity>
      </ScrollView>

      {activeExercise ? (
        <ExerciseVideoModal
          titre={activeExercise.titre || 'Exercice'}
          videoUrl={activeExercise.videoUrl}
          onClose={() => setActiveExercise(null)}
        />
      ) : null}
    </>
  );
}

function SubscriptionPackageModal({
  program,
  onClose,
  onSubscribePress,
}: {
  program: Program;
  onClose: () => void;
  onSubscribePress?: (program: Program) => void;
}) {
  const comingSoonNoVideos =
    computeProgramProgress(program, undefined).existingSlotCount === 0;
  const packageConfig = program.subscriptionPackageModal;
  const { hostName, avatar } = getProgramSessionHost(program);
  const typeKey = program.type === 'mobilite' ? 'mobilite' : 'femme-enceinte';
  const remoteAvatar = packageConfig.avatarUrlByType[typeKey]?.trim() ?? '';

  const bulletLines = useMemo(
    () =>
      packageConfig.bullets.map((line) =>
        line.includes('{{name}}') ? applyPrescribedTemplate(line, hostName) : line,
      ),
    [packageConfig.bullets, hostName],
  );

  const prescribedLine = useMemo(() => {
    const t = packageConfig.prescribedLineTemplate?.trim() ?? '';
    if (!t) return null;
    return applyPrescribedTemplate(t, hostName);
  }, [packageConfig.prescribedLineTemplate, hostName]);

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={styles.spBackdrop}>
        <ScrollView
          style={styles.spPackageScroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator
          contentContainerStyle={styles.spPackageScrollContent}
        >
          <View style={styles.spPanel}>
          <Text style={styles.spTitle}>{program.titre}</Text>
          <View style={styles.spList}>
            {bulletLines.map((line, i) => (
              <Text key={`${i}-${line.slice(0, 24)}`} style={styles.spItem}>
                • {line}
              </Text>
            ))}
            {prescribedLine ? (
              <Text style={styles.spItem}>• {prescribedLine}</Text>
            ) : null}
          </View>

          <View style={styles.spPriceRow}>
            <Text style={styles.spPriceValue}>{packageConfig.priceValue}</Text>
            <Text style={styles.spPriceHint}>{packageConfig.priceHint}</Text>
          </View>

          <View style={styles.spPractitionerRow}>
            {remoteAvatar.length > 0 ? (
              <CachedRemoteImage
                uri={remoteAvatar}
                style={styles.spPractitionerAvatar}
                resizeMode="cover"
              />
            ) : (
              <Image source={avatar} style={styles.spPractitionerAvatar} resizeMode="cover" />
            )}
            <Text style={styles.spPractitionerText}>
              {packageConfig.footerPrefix}{' '}
              <Text style={styles.spPractitionerName}>{hostName}</Text>
            </Text>
          </View>

          {comingSoonNoVideos ? (
            <View style={[styles.spSubscribeBtn, styles.spSubscribeComingSoon]}>
              <Text style={[styles.spSubscribeBtnText, styles.spSubscribeComingSoonText]}>
                Bientôt disponible
              </Text>
            </View>
          ) : (
            <TouchableOpacity
              style={styles.spSubscribeBtn}
              activeOpacity={0.88}
              onPress={() => onSubscribePress?.(program)}
            >
              <Text style={styles.spSubscribeBtnText}>{packageConfig.subscribeButtonLabel}</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity style={styles.spCloseBtn} activeOpacity={0.7} onPress={onClose}>
            <Text style={styles.spCloseBtnText}>Fermer</Text>
          </TouchableOpacity>
        </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  PAYMENT (Souscription)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function SubscriptionPaymentModal({
  program,
  uid,
  onClose,
  onRequestAuth,
}: {
  program: Program;
  uid: string | null;
  onClose: () => void;
  onRequestAuth: () => void;
}) {
  const [phone, setPhone] = useState('');
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successConfirmed, setSuccessConfirmed] = useState(false);
  const [paymentCopy, setPaymentCopy] = useState<HomeCheckoutPaymentCopy>(() => mergeHomeCheckoutPayment(null));
  const [paymentCopyLoading, setPaymentCopyLoading] = useState(true);
  /** Après « Confirmer ma souscription » : écran intermédiaire avant écriture Firebase. */
  const [deviceAckStep, setDeviceAckStep] = useState(false);
  const [deviceAckChecked, setDeviceAckChecked] = useState(false);

  useEffect(() => {
    setDeviceAckStep(false);
    setDeviceAckChecked(false);
  }, [program.id]);

  useEffect(() => {
    let cancelled = false;
    setPaymentCopyLoading(true);
    fetchHomeCheckoutPayment()
      .then((data) => {
        if (!cancelled) setPaymentCopy(data);
      })
      .catch(() => {
        if (!cancelled) setPaymentCopy(mergeHomeCheckoutPayment(null));
      })
      .finally(() => {
        if (!cancelled) setPaymentCopyLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [program.id]);

  const packageConfig = program.subscriptionPackageModal;
  const priceLineForCopy = useMemo(() => {
    const parts = [packageConfig.priceValue, packageConfig.priceHint]
      .map((s) => String(s ?? '').trim())
      .filter((s) => s.length > 0);
    return parts.join(' ');
  }, [packageConfig.priceHint, packageConfig.priceValue]);

  const mobileInstructionRendered = useMemo(
    () => formatMobileInstruction(paymentCopy.mobileInstruction, priceLineForCopy),
    [paymentCopy.mobileInstruction, priceLineForCopy],
  );

  const sanitizedPhone = useMemo(() => phone.replace(/[^\d+\s]/g, ''), [phone]);

  const validate = (): string | null => {
    if (paymentCopyLoading) return 'Chargement des informations de paiement…';
    const digits = sanitizedPhone.replace(/\D/g, '');
    if (digits.length < 8) return 'Numéro de téléphone invalide.';
    if (!method) return 'Choisis un moyen de paiement.';
    return null;
  };

  const goToDeviceAckStep = () => {
    if (!uid) {
      onRequestAuth();
      return;
    }
    const err = validate();
    if (err) {
      setErrorMessage(err);
      return;
    }
    setErrorMessage(null);
    setDeviceAckChecked(false);
    setDeviceAckStep(true);
  };

  const finalizeSubscription = async () => {
    if (!uid || !deviceAckChecked) return;
    const err = validate();
    if (err) {
      setErrorMessage(err);
      setDeviceAckStep(false);
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    try {
      await syncUserDeviceSignature(uid);
      await createSubscriptionRequest({
        uid,
        programId: program.id,
        programTitre: program.titre,
        phone: sanitizedPhone,
        paymentMethod: method as PaymentMethod,
      });
      setSuccessConfirmed(true);
      setDeviceAckStep(false);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Erreur inconnue';
      setErrorMessage(`Échec d'enregistrement : ${msg}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePaymentModalClose = () => {
    if (successConfirmed) {
      onClose();
      return;
    }
    if (deviceAckStep) {
      setDeviceAckStep(false);
      setDeviceAckChecked(false);
      return;
    }
    onClose();
  };

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={handlePaymentModalClose}
      statusBarTranslucent
    >
      <View style={styles.spBackdrop}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.payKavWrap}
          pointerEvents="box-none"
        >
          <ScrollView
            style={styles.payScrollView}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator
            contentContainerStyle={styles.payScrollOuter}
          >
            <View style={styles.payPanel}>
              {successConfirmed ? (
                <>
                  <View style={styles.paySuccessBadge}>
                    <Text style={styles.paySuccessBadgeText}>✓</Text>
                  </View>
                  <Text style={styles.payTitle}>Souscription envoyée</Text>
                  <Text style={styles.paySuccessText}>
                    Ta demande pour <Text style={{ fontWeight: '900' }}>{program.titre}</Text> a
                    bien été enregistrée. Pendant les <Text style={{ fontWeight: '800' }}>heures ouvrables</Text>, la
                    validation peut prendre jusqu’à 1 h après la réception du paiement ; en dehors de ces créneaux
                    (soirs, week-ends et jours fériés), le traitement reprend à la prochaine reprise d’activité et le
                    délai peut être plus long.
                  </Text>
                  <TouchableOpacity
                    style={styles.payConfirmBtn}
                    activeOpacity={0.88}
                    onPress={onClose}
                  >
                    <Text style={styles.payConfirmBtnText}>Fermer</Text>
                  </TouchableOpacity>
                </>
              ) : deviceAckStep ? (
                <>
                  <Text style={styles.payTitle}>Avant de finaliser</Text>
                  <View style={styles.payDeviceAckBox}>
                    <Text style={styles.payDeviceAckImportant}>
                      Important : Le programme sera accessible uniquement sur cet appareil via
                      l&apos;adresse e-mail associée au compte.
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.payAckRow}
                    activeOpacity={0.88}
                    onPress={() => setDeviceAckChecked((c) => !c)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: deviceAckChecked }}
                  >
                    <View
                      style={[
                        styles.payAckCheckbox,
                        deviceAckChecked && styles.payAckCheckboxChecked,
                      ]}
                    >
                      {deviceAckChecked ? (
                        <Text style={styles.payAckCheckboxMark}>✓</Text>
                      ) : null}
                    </View>
                    <Text style={styles.payAckCheckboxLabel}>C&apos;est compris</Text>
                  </TouchableOpacity>
                  {errorMessage ? (
                    <Text style={styles.payErrorText}>{errorMessage}</Text>
                  ) : null}
                  <TouchableOpacity
                    style={[
                      styles.payConfirmBtn,
                      (!deviceAckChecked || submitting) && styles.payConfirmBtnDisabled,
                    ]}
                    activeOpacity={0.88}
                    onPress={finalizeSubscription}
                    disabled={!deviceAckChecked || submitting}
                  >
                    {submitting ? (
                      <ActivityIndicator color="#fff" />
                    ) : (
                      <Text style={styles.payConfirmBtnText}>Finaliser</Text>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.payCancelBtn}
                    activeOpacity={0.7}
                    onPress={() => {
                      setDeviceAckStep(false);
                      setDeviceAckChecked(false);
                    }}
                    disabled={submitting}
                  >
                    <Text style={styles.payCancelBtnText}>Retour</Text>
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  <Text style={styles.payTitle}>Finaliser ma souscription</Text>
                  <Text style={styles.paySubtitle}>
                    {program.titre} — <Text style={{ fontWeight: '900' }}>{packageConfig.priceValue}</Text>
                    {packageConfig.priceHint ? ` ${packageConfig.priceHint}` : ''}
                  </Text>

                  {paymentCopyLoading ? (
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                        marginBottom: 12,
                        paddingVertical: 4,
                      }}
                    >
                      <ActivityIndicator size="small" color="#6b5a4a" />
                      <Text style={[styles.payFieldLabel, { marginBottom: 0 }]}>
                        Récupération des informations de paiement…
                      </Text>
                    </View>
                  ) : null}

                  {/* Téléphone */}
                  <View style={styles.payField}>
                    <Text style={styles.payFieldLabel}>Numéro de téléphone</Text>
                    <TextInput
                      style={styles.payInput}
                      value={phone}
                      onChangeText={setPhone}
                      keyboardType="phone-pad"
                      placeholder="03 42 73 48 52"
                      placeholderTextColor="#a8a39c"
                      autoCorrect={false}
                      returnKeyType="next"
                    />
                  </View>

                  {/* Moyen de paiement */}
                  <Text style={[styles.payFieldLabel, { marginBottom: 8 }]}>
                    Moyen de paiement
                  </Text>
                  <View style={styles.payMethodRow}>
                    <TouchableOpacity
                      style={[
                        styles.payMethodBtn,
                        method === 'bank' && styles.payMethodBtnActive,
                      ]}
                      activeOpacity={0.88}
                      onPress={() => setMethod('bank')}
                    >
                      <Text
                        style={[
                          styles.payMethodLabel,
                          method === 'bank' && styles.payMethodLabelActive,
                        ]}
                      >
                        Virement bancaire
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.payMethodBtn,
                        method === 'mobile' && styles.payMethodBtnActive,
                      ]}
                      activeOpacity={0.88}
                      onPress={() => setMethod('mobile')}
                    >
                      <Text
                        style={[
                          styles.payMethodLabel,
                          method === 'mobile' && styles.payMethodLabelActive,
                        ]}
                      >
                        Mobile money
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {/* Détails paiement */}
                  {method === 'bank' ? (
                    paymentCopyLoading ? (
                      <View style={[styles.payDetailsBox, { alignItems: 'center', paddingVertical: 22 }]}>
                        <ActivityIndicator color="#6b5a4a" />
                        <Text style={[styles.payDetailsHint, { marginTop: 10, textAlign: 'center' }]}>
                          Chargement des coordonnées bancaires…
                        </Text>
                      </View>
                    ) : (
                      <View style={styles.payDetailsBox}>
                        <Text style={styles.payDetailsTitle}>Coordonnées bancaires</Text>
                        <PayDetailRow label="Banque" value={paymentCopy.bankName} />
                        <PayDetailRow label="Titulaire" value={paymentCopy.bankHolder} />
                        <PayDetailRow label="IBAN" value={paymentCopy.bankIban} />
                        <PayDetailRow label="BIC" value={paymentCopy.bankBic} />
                        <Text style={styles.payDetailsHint}>{paymentCopy.bankReferenceLine}</Text>
                      </View>
                    )
                  ) : null}

                  {method === 'mobile' ? (
                    paymentCopyLoading ? (
                      <View style={[styles.payDetailsBox, { alignItems: 'center', paddingVertical: 22 }]}>
                        <ActivityIndicator color="#6b5a4a" />
                        <Text style={[styles.payDetailsHint, { marginTop: 10, textAlign: 'center' }]}>
                          Chargement des instructions mobile money…
                        </Text>
                      </View>
                    ) : (
                      <View style={styles.payDetailsBox}>
                        <Text style={styles.payDetailsTitle}>Mobile Money</Text>
                        <PayDetailRow label="Numéro" value={paymentCopy.mobileNumber} />
                        <Text style={styles.payDetailsHint}>{mobileInstructionRendered}</Text>
                      </View>
                    )
                  ) : null}

                  {/* Notice */}
                  {!paymentCopyLoading ? (
                    <View style={styles.payNotice}>
                      <Text style={styles.payNoticeText}>⚠️ {paymentCopy.disclaimer}</Text>
                    </View>
                  ) : null}

                  {errorMessage ? (
                    <Text style={styles.payErrorText}>{errorMessage}</Text>
                  ) : null}

                  <TouchableOpacity
                    style={[
                      styles.payConfirmBtn,
                      (!method || paymentCopyLoading) && styles.payConfirmBtnDisabled,
                    ]}
                    activeOpacity={0.88}
                    onPress={goToDeviceAckStep}
                    disabled={paymentCopyLoading || !method}
                  >
                    <Text style={styles.payConfirmBtnText}>Confirmer ma souscription</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.payCancelBtn}
                    activeOpacity={0.7}
                    onPress={handlePaymentModalClose}
                  >
                    <Text style={styles.payCancelBtnText}>Annuler</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function PayDetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.payDetailRow}>
      <Text style={styles.payDetailLabel}>{label}</Text>
      <Text style={styles.payDetailValue}>{value}</Text>
    </View>
  );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  BOTTOM NAV
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function BottomNav({
  activeTab,
  onChangeTab,
  exerciseBadgeCount,
}: {
  activeTab: string;
  onChangeTab: (t: any) => void;
  exerciseBadgeCount: number;
}) {
  const anim = useFadeSlideIn(700);
  return (
    <Animated.View style={[styles.bottomNav, { opacity: anim.opacity, transform: [{ translateY: anim.translateY }] }]}>
      <NavItem label="ACCUEIL" active={activeTab === 'home'} icon={require('./assets/logo.png')} onPress={() => onChangeTab('home')} />
      <NavItem label="PROGRAMMES" active={activeTab === 'programs'} icon={require('./assets/icons_menu/lecteur-video.png')} onPress={() => onChangeTab('programs')} />
      <NavItem
        label="EXERCICES"
        active={activeTab === 'exercises'}
        icon={require('./assets/icons_menu/calendrier.png')}
        onPress={() => onChangeTab('exercises')}
        badgeCount={exerciseBadgeCount}
      />
      <NavItem label="COMPTE" active={activeTab === 'account'} icon={require('./assets/icons_menu/user.png')} onPress={() => onChangeTab('account')} />
    </Animated.View>
  );
}

function NavItem({
  label,
  active,
  icon,
  onPress,
  badgeCount,
}: {
  label: string;
  active?: boolean;
  icon: any;
  onPress: () => void;
  /** Pastille (ex. nombre d’exercices prescrits) ; masquée si absente ou ≤ 0. */
  badgeCount?: number;
}) {
  const showBadge = typeof badgeCount === 'number' && badgeCount > 0;
  return (
    <TouchableOpacity style={styles.navItem} activeOpacity={0.8} onPress={onPress}>
      <View style={styles.navIconWrap}>
        <Image source={icon} style={[styles.navIcon, { tintColor: active ? COLORS.primary : COLORS.onSurfaceSecondary }]} resizeMode="contain" />
        {showBadge && badgeCount != null ? (
          <View
            style={styles.navBadge}
            accessibilityLabel={`${badgeCount} exercice${badgeCount === 1 ? '' : 's'} prescrit${badgeCount === 1 ? '' : 's'}`}
          >
            <Text style={styles.navBadgeText} numberOfLines={1}>
              {badgeCount > 99 ? '99+' : String(badgeCount)}
            </Text>
          </View>
        ) : null}
      </View>
      <Text numberOfLines={1} style={[styles.navLabel, active ? styles.navLabelActive : styles.navLabelInactive]}>{label}</Text>
    </TouchableOpacity>
  );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  DESIGN TOKENS & STYLES
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const COLORS = {
  primary: '#6e4c38',
  surface: '#faf9f6',
  surfaceContainerLow: '#f6f7f8',
  surfaceContainer: '#f5f2ed',
  onSurface: '#1a1a1a',
  onSurfaceSecondary: '#4a4a4a',
  surfaceBrightGlass: 'rgba(255,255,255,0.9)',
};

const RADIUS = { xl: 12, lg: 10 };
const TAB_BAR_HEIGHT = 80;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.surface },
  homeContentPlaceholder: { flex: 1, backgroundColor: COLORS.surface },
  launchSplashRoot: {
    flex: 1,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  launchSplashLogo: { width: 360, height: 78, tintColor: '#ffffff' },
  scrollContent: { paddingBottom: TAB_BAR_HEIGHT + 16 },

  exContainer: { flex: 1, backgroundColor: COLORS.surface },
  exHeader: { paddingHorizontal: 20, marginBottom: 16 },
  exTitle: { fontSize: 28, fontWeight: '800', color: COLORS.onSurface, letterSpacing: -0.3 },
  exEmptyCard: {
    marginHorizontal: 20,
    backgroundColor: COLORS.surfaceContainerLow,
    borderRadius: RADIUS.xl,
    padding: 20,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowOffset: { width: 0, height: 3 },
    shadowRadius: 10,
    elevation: 2,
  },
  exEmptyKicker: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.onSurfaceSecondary,
    marginBottom: 10,
  },
  exEmptyTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.onSurface,
    marginBottom: 12,
    letterSpacing: -0.2,
  },
  exEmptyBody: {
    fontSize: 15,
    fontWeight: '500',
    color: COLORS.onSurfaceSecondary,
    lineHeight: 23,
    marginBottom: 12,
  },
  exEmptyBodyLast: { marginBottom: 0 },
  exConsultBtn: {
    marginHorizontal: 20,
    marginTop: 20,
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: RADIUS.xl,
    alignItems: 'center',
  },
  exConsultBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
  exModalPlayerWrap: {
    alignSelf: 'center',
    marginTop: 8,
    backgroundColor: '#000',
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
  },
  exAssignedBlock: { paddingHorizontal: 20, marginBottom: 8 },
  exSectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.onSurface,
    marginBottom: 12,
    letterSpacing: -0.2,
  },
  exAssignedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: COLORS.surfaceContainerLow,
    borderRadius: RADIUS.xl,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#ece8e0',
  },
  exAssignedCardBlocked: { opacity: 0.92 },
  exAssignedThumbPills: {
    position: 'absolute',
    left: 4,
    right: 4,
    bottom: 4,
    alignItems: 'center',
  },
  exAssignedOtherDeviceHint: {
    marginTop: 6,
    fontSize: 12,
    fontWeight: '700',
    color: '#2c5282',
    lineHeight: 16,
  },
  exAssignedThumbWrap: {
    width: 72,
    aspectRatio: 9 / 16,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: COLORS.surfaceContainer,
    flexShrink: 0,
    position: 'relative',
  },
  exAssignedThumb: { width: '100%', height: '100%' },
  exAssignedThumbPlaceholder: {
    backgroundColor: COLORS.surfaceContainer,
  },
  exAssignedPlayOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exAssignedPlayBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.48)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  exAssignedPlayIcon: { color: '#fff', fontSize: 14, marginLeft: 2 },
  exAssignedBody: { flex: 1, minWidth: 0 },
  exAssignedTitle: { fontSize: 16, fontWeight: '800', color: COLORS.onSurface, marginBottom: 4 },
  exAssignedMeta: { fontSize: 13, fontWeight: '600', color: COLORS.onSurfaceSecondary },

  // ── Hero ───────────────────────────────────────────────────────────────────
  heroWrapper: { width: '100%', height: WINDOW_HEIGHT * 0.40, overflow: 'hidden' },
  heroDim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.35)' },
  heroHeader: { position: 'absolute', top: STATUS_BAR_HEIGHT, left: 16, right: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerLeft: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  headerRight: { width: 32, height: 32 },
  hamburger: { width: 18, height: 2, backgroundColor: '#ffffff', borderRadius: 1 },
  brandLogo: { height: 36, width: 180, tintColor: '#ffffff' },
  avatar: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.25)' },
  heroOverlay: { position: 'absolute', left: 20, right: 20, bottom: 20 },
  heroTexts: { marginBottom: 20 },
  heroKicker: { color: '#ffffff', fontSize: 12, letterSpacing: 1.4, marginBottom: 10, opacity: 0.85 },
  heroHeadline: { fontSize: 32, fontWeight: '800', color: '#ffffff', letterSpacing: -0.4, lineHeight: 38 },
  heroCTA: { backgroundColor: COLORS.primary, paddingVertical: 14, paddingHorizontal: 20, borderRadius: RADIUS.xl, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 10, shadowColor: COLORS.primary, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.3, shadowRadius: 16, elevation: 6 },
  heroCTALogo: { height: 20, width: 80, tintColor: '#ffffff' },
  heroCTAText: { color: '#ffffff', fontSize: 15, fontWeight: '700', textAlign: 'center' },
  heroAuthBox: { backgroundColor: 'rgba(255,255,255,0.9)', borderRadius: RADIUS.xl, padding: 10, gap: 8 },
  heroUserEmail: { color: COLORS.onSurface, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  heroLogoutBtn: { backgroundColor: '#000000', paddingVertical: 11, borderRadius: RADIUS.xl, alignItems: 'center' },
  heroLogoutText: { color: '#ffffff', fontSize: 14, fontWeight: '800' },

  // ── Sections ───────────────────────────────────────────────────────────────
  section: { paddingHorizontal: 20, paddingTop: 32 },
  sectionTitle: { fontSize: 24, fontWeight: '800', color: COLORS.onSurface, letterSpacing: -0.2, marginBottom: 8 },
  lead: { fontSize: 14, color: COLORS.onSurfaceSecondary, marginBottom: 20 },
  link: { color: COLORS.onSurface, fontWeight: '700' },

  // ── Home program cards ─────────────────────────────────────────────────────
  card: { backgroundColor: COLORS.surfaceContainerLow, borderRadius: RADIUS.xl, overflow: 'hidden', marginBottom: 20, shadowColor: '#000', shadowOpacity: 0.06, shadowOffset: { width: 0, height: 4 }, shadowRadius: 8, elevation: 2 },
  cardImage: { width: '100%', height: 180 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16 },
  cardTexts: { flexShrink: 1, paddingRight: 12 },
  cardTitle: { fontSize: 16, fontWeight: '800', color: COLORS.onSurface, marginBottom: 2 },
  cardSubtitle: { fontSize: 12, color: COLORS.onSurfaceSecondary },
  cardArrowBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.surfaceContainer, alignItems: 'center', justifyContent: 'center' },
  cardArrowIcon: { color: COLORS.primary, fontSize: 18, fontWeight: '800', marginTop: -2 },

  // ── Discover grid ──────────────────────────────────────────────────────────
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  gridItem: { width: '48%', marginBottom: 16 },
  photoCard: { borderRadius: RADIUS.xl, backgroundColor: COLORS.surfaceContainerLow, overflow: 'hidden', alignItems: 'center', paddingTop: 20, paddingBottom: 16, paddingHorizontal: 8 },
  photoCircle: { width: 90, height: 90, borderRadius: 45, marginBottom: 12 },
  namePillTitle: { color: COLORS.onSurface, fontWeight: '800', fontSize: 12, textAlign: 'center', marginBottom: 2 },
  namePillSub: { color: COLORS.onSurfaceSecondary, fontSize: 11, textAlign: 'center', lineHeight: 15 },
  textCard: { borderRadius: RADIUS.xl, backgroundColor: COLORS.surfaceContainerLow, padding: 16, minHeight: 200 },
  textCardLarge: { minHeight: 220 },
  textCardTitle: { fontSize: 18, fontWeight: '800', color: COLORS.onSurface, marginBottom: 8 },
  textCardBody: { color: COLORS.onSurfaceSecondary, fontSize: 14, lineHeight: 20, marginBottom: 12 },
  textCardButton: { alignSelf: 'flex-start', backgroundColor: 'rgba(110,76,56,0.10)', paddingVertical: 10, paddingHorizontal: 14, borderRadius: 999 },
  textCardButtonText: { color: COLORS.onSurface, fontWeight: '700' },
  tintedMint: { backgroundColor: '#e8f2ec' },
  tintedLavender: { backgroundColor: '#ece6f6' },

  // ── Accueil : pied de page contact ─────────────────────────────────────────
  homeContactSection: {
    paddingHorizontal: 20,
    paddingTop: 36,
    paddingBottom: 8,
    marginTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(26,26,26,0.12)',
  },
  homeContactTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.onSurface,
    letterSpacing: -0.2,
    marginBottom: 18,
  },
  homeContactBlock: { marginBottom: 18 },
  homeContactLabel: {
    fontSize: 11,
    letterSpacing: 0.9,
    fontWeight: '800',
    color: COLORS.onSurfaceSecondary,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  homeContactLink: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.primary,
    lineHeight: 22,
  },
  homeContactText: {
    fontSize: 15,
    lineHeight: 22,
    color: COLORS.onSurface,
    marginBottom: 4,
  },

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  //  PAGE PROGRAMMES
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  pgHeader: { paddingHorizontal: 20, marginBottom: 12 },
  pgTitle: { fontSize: 28, fontWeight: '800', color: COLORS.onSurface, letterSpacing: -0.3 },
  pgBackRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  pgBackChevron: { fontSize: 22, color: COLORS.primary, fontWeight: '600' },
  pgBackLabel: { fontSize: 15, fontWeight: '700', color: COLORS.primary },

  // Carte programme (liste des programmes)
  ppCard: { backgroundColor: COLORS.surfaceContainerLow, borderRadius: RADIUS.xl, overflow: 'hidden', marginBottom: 20, shadowColor: '#000', shadowOpacity: 0.06, shadowOffset: { width: 0, height: 4 }, shadowRadius: 12, elevation: 3 },
  ppCardImageWrap: {
    width: '100%',
    height: 176,
    position: 'relative',
    backgroundColor: COLORS.surfaceContainer,
    overflow: 'hidden',
  },
  ppCardImage: { width: '100%', height: '100%' },
  ppCardBody: { padding: 18 },
  ppCardTitle: { fontSize: 18, fontWeight: '800', color: COLORS.onSurface, letterSpacing: -0.2, marginBottom: 6 },
  ppHostRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12, gap: 10 },
  ppHostAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.surfaceContainer,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.85)',
  },
  ppHostCaption: { flex: 1, fontSize: 13, lineHeight: 18 },
  ppHostCaptionPrefix: { color: COLORS.onSurfaceSecondary, fontWeight: '600' },
  ppHostCaptionName: { color: COLORS.onSurface, fontWeight: '800' },
  ppCardVideos: { fontSize: 14, fontWeight: '600', color: COLORS.onSurfaceSecondary, marginBottom: 14 },
  ppProgressBlock: { marginBottom: 12 },
  ppProgressMeta: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  ppProgressHint: { fontSize: 12, fontWeight: '700', color: COLORS.onSurfaceSecondary, letterSpacing: 0.3 },
  ppProgressPct: { fontSize: 13, fontWeight: '800', color: COLORS.primary },
  ppProgressTrack: { height: 8, borderRadius: 4, backgroundColor: COLORS.surfaceContainer, overflow: 'hidden' },
  ppProgressFill: { height: '100%', borderRadius: 4, backgroundColor: COLORS.primary },
  ppDuration: { fontSize: 13, fontWeight: '600', color: COLORS.onSurfaceSecondary, marginBottom: 18 },
  ppPendingNote: {
    fontSize: 13,
    fontWeight: '700',
    color: '#7a5a14',
    marginBottom: 12,
    textAlign: 'center',
  },
  ppResumeBtn: { backgroundColor: COLORS.primary, paddingVertical: 14, paddingHorizontal: 18, borderRadius: RADIUS.xl, alignItems: 'center' },
  ppStartBtn: { backgroundColor: '#000000' },
  ppLockedBtn: { backgroundColor: '#000000' },
  ppComingSoonBtn: {
    backgroundColor: COLORS.surfaceContainer,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.08)',
  },
  ppContactBtn: { backgroundColor: '#128c7e' },
  ppResumeBtnOtherDeviceDisabled: {
    backgroundColor: '#9ca3af',
    opacity: 0.95,
  },
  ppResumeBtnTextOtherDeviceDisabled: { color: '#f3f4f6', fontSize: 14, fontWeight: '800' },
  ppResumeBtnTextComingSoon: { color: COLORS.onSurfaceSecondary, fontSize: 15, fontWeight: '700' },
  ppResumeBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
  ppCardLockedOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(255,255,255,0.55)' },
  ppCardLockBadge: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ppCardLockBadgeIcon: {
    width: 48,
    height: 48,
    tintColor: '#7a7a7a',
    opacity: 0.95,
  },
  ppImagePillsColumn: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    right: 12,
    gap: 8,
    alignItems: 'flex-start',
  },
  ppOtherDevicePill: {
    backgroundColor: 'rgba(232, 238, 252, 0.96)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#9cb4e0',
  },
  ppOtherDevicePillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#2c5282',
    letterSpacing: 0.2,
  },
  ppPendingPill: {
    backgroundColor: 'rgba(255, 243, 218, 0.96)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#e6c96a',
  },
  ppPendingPillText: { fontSize: 11, fontWeight: '800', color: '#6b5200', letterSpacing: 0.2 },
  ppExpiredPill: {
    backgroundColor: 'rgba(240, 235, 235, 0.96)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#c9c4c4',
  },
  ppExpiredPillText: { fontSize: 11, fontWeight: '800', color: '#5c5c5c', letterSpacing: 0.2 },

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  //  PAGE COMPTE
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  acContainer: { flex: 1, paddingHorizontal: 20 },
  acTitle: { fontSize: 28, fontWeight: '800', color: COLORS.onSurface, letterSpacing: -0.3, marginBottom: 18 },
  acCard: { backgroundColor: COLORS.surfaceContainerLow, borderRadius: RADIUS.xl, padding: 22, alignItems: 'center', shadowColor: '#000', shadowOpacity: 0.05, shadowOffset: { width: 0, height: 3 }, shadowRadius: 10, elevation: 2 },
  acAvatarWrap: { width: 72, height: 72, borderRadius: 36, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  acAvatarLetter: { color: '#ffffff', fontSize: 30, fontWeight: '800' },
  acEmail: { fontSize: 15, fontWeight: '700', color: COLORS.onSurface, marginBottom: 18 },
  acIntro: { fontSize: 14, color: COLORS.onSurfaceSecondary, textAlign: 'center', lineHeight: 20, marginBottom: 18 },
  acAuthBtn: { backgroundColor: COLORS.primary, paddingVertical: 14, paddingHorizontal: 22, borderRadius: 999, alignSelf: 'stretch', alignItems: 'center' },
  acAuthBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
  acLogoutBtn: { backgroundColor: '#000000', paddingVertical: 13, paddingHorizontal: 22, borderRadius: 999, alignSelf: 'stretch', alignItems: 'center' },
  acLogoutBtnText: { color: '#ffffff', fontSize: 14, fontWeight: '800' },
  acDeleteAccountBtn: {
    marginTop: 12,
    paddingVertical: 12,
    paddingHorizontal: 22,
    borderRadius: 999,
    alignSelf: 'stretch',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e8b4b4',
    backgroundColor: '#fff5f5',
  },
  acDeleteAccountBtnText: { color: '#b42318', fontSize: 14, fontWeight: '800' },
  acSubsSection: { width: '100%', marginTop: 18 },
  acSubsTitle: { fontSize: 16, fontWeight: '800', color: COLORS.onSurface, marginBottom: 10 },
  acSubsEmpty: { fontSize: 13, color: COLORS.onSurfaceSecondary },
  acSubCard: { backgroundColor: '#ffffff', borderRadius: RADIUS.lg, borderWidth: 1, borderColor: '#ece8e0', marginBottom: 10, flexDirection: 'row', alignItems: 'center', padding: 10, gap: 10 },
  acSubImageWrap: { width: 78, height: 78, borderRadius: 12, overflow: 'hidden', backgroundColor: COLORS.surfaceContainer, flexShrink: 0 },
  acSubImage: { width: '100%', height: '100%' },
  acSubBody: { flex: 1, minWidth: 0 },
  acSubHead: { marginBottom: 8 },
  acSubTitle: { fontSize: 16, fontWeight: '800', color: COLORS.onSurface, marginBottom: 6 },
  acSubPill: { alignSelf: 'flex-start', backgroundColor: '#ddf4e3', borderRadius: 999, paddingVertical: 4, paddingHorizontal: 9 },
  acSubPillText: { fontSize: 11, fontWeight: '800', color: '#1f7a39' },
  acPendingPill: {
    alignSelf: 'flex-start',
    backgroundColor: '#fff3da',
    borderRadius: 999,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderWidth: 1,
    borderColor: '#e6c96a',
  },
  acPendingPillText: { fontSize: 11, fontWeight: '800', color: '#7a5a14' },
  acExpiredPill: {
    alignSelf: 'flex-start',
    backgroundColor: '#ececec',
    borderRadius: 999,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderWidth: 1,
    borderColor: '#c4c4c4',
  },
  acExpiredPillText: { fontSize: 11, fontWeight: '800', color: '#5c5c5c' },
  acExpiredHint: {
    fontSize: 13,
    color: COLORS.onSurfaceSecondary,
    lineHeight: 18,
    marginBottom: 8,
  },
  acOtherDevicePill: {
    alignSelf: 'flex-start',
    marginTop: 6,
    backgroundColor: '#e8eefc',
    borderRadius: 999,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderWidth: 1,
    borderColor: '#9cb4e0',
  },
  acOtherDevicePillText: { fontSize: 11, fontWeight: '800', color: '#2c5282' },
  acCancelPendingBtn: {
    alignSelf: 'stretch',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: '#c9a7a7',
    backgroundColor: '#fff8f8',
    alignItems: 'center',
  },
  acCancelPendingBtnText: { fontSize: 13, fontWeight: '800', color: '#8b2b2b' },
  acSubProgressMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  acSubProgressHint: { fontSize: 12, fontWeight: '700', color: COLORS.onSurfaceSecondary },
  acSubProgressPct: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  acSubProgressTrack: { height: 7, borderRadius: 4, backgroundColor: COLORS.surfaceContainer, overflow: 'hidden' },
  acSubProgressFill: { height: '100%', borderRadius: 4, backgroundColor: COLORS.primary },

  dsmBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.48)',
    justifyContent: 'center',
    paddingHorizontal: 22,
    paddingVertical: 24,
  },
  dsmPanel: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    padding: 22,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 16,
    elevation: 10,
  },
  dsmTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.onSurface,
    marginBottom: 12,
    letterSpacing: -0.2,
    textAlign: 'center',
  },
  dsmBody: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.onSurfaceSecondary,
    lineHeight: 22,
    marginBottom: 22,
    textAlign: 'center',
  },
  dsmBtnPrimary: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.xl,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 12,
  },
  dsmBtnPrimaryText: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
  dsmBtnWhatsapp: {
    backgroundColor: '#128c7e',
    borderRadius: RADIUS.xl,
    paddingVertical: 14,
    alignItems: 'center',
  },
  dsmBtnWhatsappText: { color: '#ffffff', fontSize: 15, fontWeight: '800' },

  maintRoot: {
    flex: 1,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    paddingBottom: 48,
  },
  maintLogo: { width: 260, height: 56, marginBottom: 36, tintColor: '#ffffff' },
  maintTitle: {
    color: '#ffffff',
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 14,
  },
  maintBody: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
    marginBottom: 32,
    maxWidth: 340,
  },
  maintBtn: {
    backgroundColor: '#4a3428',
    borderRadius: RADIUS.xl,
    paddingVertical: 15,
    paddingHorizontal: 36,
    minWidth: 220,
    alignItems: 'center',
  },
  maintBtnText: { color: '#ffffff', fontSize: 16, fontWeight: '800' },

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  //  MODAL PACKAGE SOUSCRIPTION
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  spBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.48)',
    justifyContent: 'flex-start',
    paddingHorizontal: 18,
    paddingTop: STATUS_BAR_HEIGHT + 6,
    paddingBottom: 24,
  },
  spPackageScroll: {
    flex: 1,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  spPackageScrollContent: {
    flexGrow: 1,
    paddingTop: 8,
    paddingBottom: 32,
    alignItems: 'center',
  },
  spPanel: {
    width: '100%',
    maxWidth: 480,
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    padding: 20,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 16,
    elevation: 10,
  },
  spTitle: { fontSize: 24, fontWeight: '800', color: COLORS.onSurface, marginBottom: 14, letterSpacing: -0.2 },
  spList: { marginBottom: 14, gap: 8 },
  spPriceRow: { alignItems: 'center', marginBottom: 14 },
  spPriceValue: { fontSize: 28, fontWeight: '900', color: COLORS.onSurface, letterSpacing: -0.4 },
  spPriceHint: { marginTop: 2, fontSize: 13, fontWeight: '600', color: COLORS.onSurfaceSecondary },
  spItem: { fontSize: 15, fontWeight: '600', color: COLORS.onSurfaceSecondary, lineHeight: 22 },
  spPractitionerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: COLORS.surfaceContainerLow, borderRadius: 12, padding: 10, marginBottom: 16 },
  spPractitionerAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: COLORS.surfaceContainer },
  spPractitionerText: { flex: 1, fontSize: 13, lineHeight: 18, color: COLORS.onSurfaceSecondary },
  spPractitionerName: { color: COLORS.onSurface, fontWeight: '800' },
  spSubscribeBtn: { backgroundColor: '#000000', borderRadius: RADIUS.xl, paddingVertical: 14, alignItems: 'center', marginBottom: 10 },
  spSubscribeComingSoon: {
    backgroundColor: COLORS.surfaceContainer,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.08)',
  },
  spSubscribeBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
  spSubscribeComingSoonText: { color: COLORS.onSurfaceSecondary, fontWeight: '700' },
  spCloseBtn: { alignItems: 'center', paddingVertical: 8 },
  spCloseBtnText: { color: COLORS.onSurfaceSecondary, fontSize: 14, fontWeight: '700' },

  // Subscription payment modal
  payKavWrap: {
    flex: 1,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  payScrollView: {
    flex: 1,
    width: '100%',
  },
  payScrollOuter: {
    flexGrow: 1,
    paddingTop: 4,
    paddingBottom: 36,
    alignItems: 'stretch',
  },
  payPanel: {
    width: '100%',
    backgroundColor: '#fffaf2',
    borderRadius: 24,
    paddingVertical: 22,
    paddingHorizontal: 22,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  payTitle: { fontSize: 20, fontWeight: '900', color: COLORS.onSurface, textAlign: 'center' },
  paySubtitle: {
    fontSize: 13,
    color: COLORS.onSurfaceSecondary,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 16,
  },
  payField: { marginBottom: 14 },
  payFieldLabel: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.onSurface,
    marginBottom: 6,
  },
  payInput: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e3ddd2',
    borderRadius: RADIUS.lg,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: COLORS.onSurface,
  },
  payMethodRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  payMethodBtn: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#e3ddd2',
    borderRadius: RADIUS.lg,
    paddingVertical: 12,
    alignItems: 'center',
  },
  payMethodBtnActive: {
    borderColor: COLORS.primary,
    backgroundColor: '#f5ece2',
  },
  payMethodLabel: { fontSize: 13, fontWeight: '700', color: COLORS.onSurfaceSecondary },
  payMethodLabelActive: { color: COLORS.primary, fontWeight: '900' },
  payDetailsBox: {
    backgroundColor: '#f5ece2',
    borderRadius: RADIUS.lg,
    padding: 14,
    marginBottom: 14,
  },
  payDetailsTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: COLORS.primary,
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  payDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: 4,
    gap: 12,
  },
  payDetailLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.onSurfaceSecondary,
    flexShrink: 0,
  },
  payDetailValue: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.onSurface,
    textAlign: 'right',
    flex: 1,
  },
  payDetailsHint: {
    fontSize: 12,
    color: COLORS.onSurfaceSecondary,
    marginTop: 8,
    fontStyle: 'italic',
  },
  payNotice: {
    backgroundColor: '#fff3da',
    borderRadius: RADIUS.lg,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 14,
  },
  payNoticeText: { fontSize: 12.5, color: '#7a5a14', fontWeight: '600', lineHeight: 18 },
  payDeviceAckBox: {
    backgroundColor: '#fff8f0',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: '#e8d4c4',
    paddingVertical: 14,
    paddingHorizontal: 14,
    marginBottom: 18,
  },
  payDeviceAckImportant: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.onSurface,
    lineHeight: 21,
  },
  payAckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 22,
    paddingVertical: 4,
  },
  payAckCheckbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#6e4c38',
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  payAckCheckboxChecked: {
    backgroundColor: '#6e4c38',
    borderColor: '#6e4c38',
  },
  payAckCheckboxMark: { color: '#ffffff', fontSize: 14, fontWeight: '900', marginTop: -1 },
  payAckCheckboxLabel: { flex: 1, fontSize: 15, fontWeight: '700', color: COLORS.onSurface },
  payErrorText: {
    color: '#b22222',
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 10,
  },
  payConfirmBtn: {
    backgroundColor: '#000000',
    borderRadius: RADIUS.xl,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 4,
  },
  payConfirmBtnDisabled: { opacity: 0.5 },
  payConfirmBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
  payCancelBtn: { alignItems: 'center', paddingVertical: 10, marginTop: 4 },
  payCancelBtnText: { color: COLORS.onSurfaceSecondary, fontSize: 14, fontWeight: '700' },
  paySuccessBadge: {
    alignSelf: 'center',
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#2ea043',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  paySuccessBadgeText: { color: '#ffffff', fontSize: 28, fontWeight: '900' },
  paySuccessText: {
    fontSize: 14,
    color: COLORS.onSurfaceSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginTop: 6,
    marginBottom: 18,
  },

  // Home category modal (présentation vendeuse + liste programmes)
  hcRoot: { flex: 1, backgroundColor: COLORS.surface },
  hcScrollContent: { paddingBottom: 24 },
  hcHeroWrap: { width: '100%', height: 360, position: 'relative', backgroundColor: '#000' },
  hcHeroImg: { width: '100%', height: '100%' },
  hcHeroDim: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.42)',
  },
  hcCloseBtn: {
    position: 'absolute',
    top: STATUS_BAR_HEIGHT + 8,
    right: 16,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hcCloseBtnText: { color: '#ffffff', fontSize: 18, fontWeight: '800', lineHeight: 18 },
  hcHeroBottom: { position: 'absolute', left: 20, right: 20, bottom: 22 },
  hcHeroKicker: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.4,
    marginBottom: 8,
  },
  hcHeroTitle: {
    color: '#ffffff',
    fontSize: 28,
    fontWeight: '900',
    lineHeight: 32,
    letterSpacing: -0.4,
    marginBottom: 8,
  },
  hcHeroBaseline: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
  },

  hcSection: { paddingHorizontal: 20, paddingTop: 22 },
  hcSectionTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: COLORS.onSurface,
    marginBottom: 12,
    letterSpacing: -0.2,
  },
  hcDescription: {
    fontSize: 15,
    lineHeight: 22,
    color: COLORS.onSurfaceSecondary,
  },
  hcBenefitsList: { gap: 12 },
  hcBenefitItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: COLORS.surfaceContainerLow,
    borderRadius: RADIUS.xl,
    padding: 14,
  },
  hcBenefitIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hcBenefitIconText: { color: '#ffffff', fontSize: 14, fontWeight: '900', lineHeight: 14 },
  hcBenefitBody: { flex: 1 },
  hcBenefitTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.onSurface,
    marginBottom: 2,
  },
  hcBenefitText: { fontSize: 13, lineHeight: 18, color: COLORS.onSurfaceSecondary },

  hcPractitionerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: COLORS.surfaceContainer,
    borderRadius: RADIUS.xl,
    padding: 14,
  },
  hcPractitionerAvatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.surfaceContainerLow,
  },
  hcPractitionerLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    color: COLORS.onSurfaceSecondary,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  hcPractitionerName: { fontSize: 16, fontWeight: '900', color: COLORS.onSurface },
  hcPractitionerRole: {
    fontSize: 13,
    color: COLORS.onSurfaceSecondary,
    marginTop: 2,
  },

  hcEmpty: {
    fontSize: 14,
    color: COLORS.onSurfaceSecondary,
    paddingVertical: 16,
  },
  hcProgCard: {
    backgroundColor: COLORS.surfaceContainerLow,
    borderRadius: RADIUS.xl,
    overflow: 'hidden',
    marginBottom: 14,
    shadowColor: '#000',
    shadowOpacity: 0.07,
    shadowOffset: { width: 0, height: 3 },
    shadowRadius: 10,
    elevation: 2,
  },
  hcProgImageWrap: {
    width: '100%',
    height: 180,
    backgroundColor: COLORS.surfaceContainer,
    position: 'relative',
  },
  hcProgImage: { width: '100%', height: '100%' },
  hcProgPill: {
    position: 'absolute',
    top: 12,
    left: 12,
    backgroundColor: '#1f8b4c',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  hcProgPillText: { color: '#ffffff', fontSize: 11, fontWeight: '800', letterSpacing: 0.2 },
  hcProgPillPending: {
    position: 'absolute',
    top: 12,
    left: 12,
    backgroundColor: 'rgba(255, 243, 218, 0.96)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#e6c96a',
  },
  hcProgPillPendingText: { fontSize: 11, fontWeight: '800', color: '#6b5200', letterSpacing: 0.2 },
  hcProgPillExpired: {
    position: 'absolute',
    top: 10,
    right: 10,
    backgroundColor: 'rgba(240, 235, 235, 0.96)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#c9c4c4',
  },
  hcProgPillExpiredText: { fontSize: 11, fontWeight: '800', color: '#5c5c5c', letterSpacing: 0.2 },
  hcProgBody: { padding: 14 },
  hcProgTitle: { fontSize: 16, fontWeight: '900', color: COLORS.onSurface, marginBottom: 6 },
  hcProgMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  hcProgMeta: { fontSize: 13, color: COLORS.onSurfaceSecondary, fontWeight: '600' },
  hcProgMetaDot: { fontSize: 13, color: COLORS.onSurfaceSecondary },
  hcProgPriceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 12 },
  hcProgPrice: { fontSize: 20, fontWeight: '900', color: COLORS.onSurface, letterSpacing: -0.3 },
  hcProgPriceHint: { fontSize: 12, color: COLORS.onSurfaceSecondary, fontWeight: '600' },
  hcProgPendingNote: {
    fontSize: 13,
    fontWeight: '700',
    color: '#7a5a14',
    marginBottom: 10,
    textAlign: 'center',
  },
  hcProgBtn: {
    backgroundColor: '#000000',
    borderRadius: RADIUS.xl,
    paddingVertical: 13,
    alignItems: 'center',
  },
  hcProgBtnText: { color: '#ffffff', fontSize: 14, fontWeight: '800' },
  hcProgBtnSubscribed: { backgroundColor: COLORS.surfaceContainer },
  hcProgBtnTextSubscribed: { color: COLORS.onSurfaceSecondary },
  hcProgBtnContact: { backgroundColor: '#128c7e' },
  hcProgBtnTextContact: { color: '#ffffff' },
  hcProgBtnComingSoon: { backgroundColor: COLORS.surfaceContainer, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)' },
  hcProgBtnTextComingSoon: { color: COLORS.onSurfaceSecondary },

  // ─── About Practitioners modal ──────────────────────────────────────────
  apRoot: { flex: 1, backgroundColor: COLORS.surface },
  apScrollContent: { paddingBottom: 24 },
  apTopBar: {
    paddingTop: STATUS_BAR_HEIGHT + 8,
    paddingHorizontal: 16,
    paddingBottom: 8,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  apCloseBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.surfaceContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  apCloseBtnText: { fontSize: 18, fontWeight: '800', color: COLORS.onSurface, lineHeight: 18 },

  apHero: { paddingHorizontal: 22, paddingTop: 8, paddingBottom: 18 },
  apHeroKicker: {
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 1.6,
    color: COLORS.primary,
    marginBottom: 10,
  },
  apHeroTitle: {
    fontSize: 26,
    fontWeight: '900',
    lineHeight: 32,
    color: COLORS.onSurface,
    letterSpacing: -0.4,
    marginBottom: 10,
  },
  apHeroBaseline: {
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.onSurfaceSecondary,
    fontWeight: '500',
  },

  apSection: { paddingHorizontal: 22, paddingTop: 16 },
  apSectionTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: COLORS.onSurface,
    letterSpacing: -0.2,
    marginBottom: 6,
  },
  apSectionSub: {
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.onSurfaceSecondary,
    marginBottom: 14,
  },
  // Les carrousels débordent volontairement de 22px à droite/gauche : on ne
  // re-applique donc PAS de paddingHorizontal sur ce wrapper. Le clip est géré
  // par `overflow: hidden` directement sur AutoScrollLane.
  apLaneSpacer: { marginHorizontal: -22, paddingLeft: 22 },

  apMint: { backgroundColor: '#e8f2ec' },
  apLavender: { backgroundColor: '#ece6f6' },
  apSand: { backgroundColor: '#f3ece2' },

  apPractitionerCard: {
    flexDirection: 'row',
    gap: 14,
    padding: 16,
    borderRadius: RADIUS.xl,
    marginBottom: 12,
  },
  apPractitionerAvatar: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: COLORS.surfaceContainerLow,
  },
  apPractitionerInfo: { flex: 1, minWidth: 0 },
  apPractitionerName: {
    fontSize: 16,
    fontWeight: '900',
    color: COLORS.onSurface,
    marginBottom: 2,
  },
  apPractitionerRole: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
    letterSpacing: 0.2,
    marginBottom: 8,
  },
  apPractitionerBio: {
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.onSurfaceSecondary,
  },

  apSkillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 4,
  },
  apSkillPill: {
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: '100%',
    alignSelf: 'flex-start',
  },
  apSkillText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.onSurface,
    letterSpacing: 0.1,
    textAlign: 'center',
  },

  apDiplomaCard: {
    padding: 16,
    borderRadius: RADIUS.xl,
    minHeight: 130,
    justifyContent: 'space-between',
  },
  apDiplomaSeal: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  apDiplomaSealText: { fontSize: 16, color: COLORS.primary, fontWeight: '900' },
  apDiplomaTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: COLORS.onSurface,
    lineHeight: 18,
    marginBottom: 6,
  },
  apDiplomaIssuer: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.primary,
    marginBottom: 2,
  },
  apDiplomaYear: { fontSize: 12, color: COLORS.onSurfaceSecondary, fontWeight: '600' },

  apReviewCard: {
    padding: 16,
    borderRadius: RADIUS.xl,
    backgroundColor: COLORS.surfaceContainerLow,
    minHeight: 160,
  },
  apReviewStars: {
    fontSize: 14,
    color: '#e6a300',
    marginBottom: 8,
    letterSpacing: 1,
  },
  apReviewQuote: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.onSurface,
    fontStyle: 'italic',
    marginBottom: 10,
  },
  apReviewName: { fontSize: 13, fontWeight: '900', color: COLORS.onSurface },
  apReviewRole: { fontSize: 12, color: COLORS.onSurfaceSecondary, marginTop: 2 },

  // Jours 1–7 (détail programme)
  pdPillsRow: { marginBottom: 14 },
  pdPillsContainer: { paddingHorizontal: 20, paddingVertical: 4, gap: 10, alignItems: 'center' },
  pdDayPill: { borderRadius: 999, backgroundColor: COLORS.surfaceContainerLow, borderWidth: 2, borderColor: 'transparent', minWidth: 100, paddingVertical: 10, paddingHorizontal: 14 },
  pdDayPillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  pdDayPillDone: { borderColor: '#b8d4c0' },
  pdDayPillInner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  pdDayPillText: { fontSize: 13, fontWeight: '800', color: COLORS.onSurfaceSecondary },
  pdDayPillTextActive: { color: '#ffffff' },
  pdCheckBadge: { width: 20, height: 20, borderRadius: 10, backgroundColor: 'rgba(110,76,56,0.12)', alignItems: 'center', justifyContent: 'center' },
  pdCheckBadgeActive: { backgroundColor: 'rgba(255,255,255,0.25)' },
  pdCheckMark: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  pdCheckMarkActive: { color: '#ffffff' },
  pdSlot: { backgroundColor: COLORS.surfaceContainerLow, borderRadius: RADIUS.xl, overflow: 'hidden', marginBottom: 16, shadowColor: '#000', shadowOpacity: 0.07, shadowOffset: { width: 0, height: 3 }, shadowRadius: 10, elevation: 2 },
  pdSlotImageWrap: { width: '100%', height: 160, position: 'relative', backgroundColor: COLORS.surfaceContainer },
  pdSlotImage: { width: '100%', height: '100%' },
  pdSlotShimmerBase: {
    overflow: 'hidden',
    zIndex: 1,
    backgroundColor: COLORS.surfaceContainer,
  },
  pdSlotShimmerBand: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.55)',
    shadowColor: '#fff',
    shadowOpacity: 0.9,
    shadowOffset: { width: 0, height: 0 },
    shadowRadius: 18,
  },
  pdSlotBadge: {
    position: 'absolute',
    top: 12,
    left: 12,
    zIndex: 2,
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
  },
  pdSlotBadgeText: { color: '#fff', fontSize: 12, fontWeight: '800', letterSpacing: 0.3 },
  pdSlotPlay: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginTop: -22,
    marginLeft: -22,
    zIndex: 2,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pdSlotPlayIcon: { color: '#fff', fontSize: 16, marginLeft: 2 },
  pdSlotBody: { padding: 16 },
  pdSlotTitle: { fontSize: 17, fontWeight: '800', color: COLORS.onSurface, marginBottom: 6, letterSpacing: -0.2 },
  pdSlotMeta: { fontSize: 13, fontWeight: '600', color: COLORS.onSurfaceSecondary },
  pdSlotProgressBlock: { marginTop: 12 },
  pdSlotProgressMeta: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  pdSlotProgressHint: { fontSize: 11, fontWeight: '700', color: COLORS.onSurfaceSecondary, letterSpacing: 0.3 },
  pdSlotProgressPct: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  pdSlotProgressTrack: { height: 6, borderRadius: 3, backgroundColor: COLORS.surfaceContainer, overflow: 'hidden' },
  pdSlotProgressFill: { height: '100%', borderRadius: 3, backgroundColor: COLORS.primary },
  pdSlotProgressFillDone: { backgroundColor: '#2e7d32' },

  // Main themes
  pgMainThemeRow: { flexDirection: 'row', paddingHorizontal: 20, gap: 12, marginBottom: 16 },
  pgMainThemeCard: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.surfaceContainerLow, borderRadius: RADIUS.xl, paddingVertical: 14, paddingHorizontal: 16, borderWidth: 2, borderColor: 'transparent' },
  pgMainThemeCardActiveMobilite: { borderColor: '#c8e6d0', backgroundColor: '#e8f2ec' },
  pgMainThemeCardActiveFemmes: { borderColor: '#d5cceb', backgroundColor: '#ece6f6' },
  pgMainThemeLabel: { fontSize: 13, fontWeight: '700', color: COLORS.onSurfaceSecondary, textAlign: 'center' },
  pgMainThemeLabelActiveMobilite: { color: '#3a7d4a' },
  pgMainThemeLabelActiveFemmes: { color: '#6b4f9e' },

  pgEmpty: { textAlign: 'center', color: COLORS.onSurfaceSecondary, marginTop: 40, fontSize: 14 },

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  //  MODAL DETAIL VIDÉO
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  mdContainer: { flex: 1, backgroundColor: COLORS.surface },
  mdHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: STATUS_BAR_HEIGHT + 8, paddingBottom: 12 },
  mdBackBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  mdBackIcon: { fontSize: 22, color: COLORS.onSurface },
  mdHeaderTitle: { fontSize: 16, fontWeight: '700', color: COLORS.onSurface },
  mdShareBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  mdShareIcon: { fontSize: 20, color: COLORS.onSurface },

  // Player
  mdPlayerWrap: { width: '100%', height: 220, backgroundColor: '#000', position: 'relative' },
  mdPlayer: { width: '100%', height: '100%' },
  mdPlayOverlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  mdPlayBtn: { width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  mdPlayBtnIcon: { color: '#fff', fontSize: 18, marginLeft: 3 },
  mdTimeBar: { position: 'absolute', bottom: 10, left: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  mdTimeText: { color: '#fff', fontSize: 11, fontWeight: '600' },
  mdProgressTrack: { flex: 1, height: 4, backgroundColor: 'rgba(255,255,255,0.3)', borderRadius: 2, position: 'relative' },
  mdProgressFill: { width: '42%', height: '100%', backgroundColor: '#fff', borderRadius: 2 },
  mdProgressDot: { position: 'absolute', top: -4, left: '42%', width: 12, height: 12, borderRadius: 6, backgroundColor: '#fff' },

  // Info
  mdInfoSection: { paddingHorizontal: 20, paddingTop: 20 },
  mdTitle: { fontSize: 22, fontWeight: '800', color: COLORS.onSurface, lineHeight: 28, marginBottom: 8 },
  mdMeta: { fontSize: 13, color: COLORS.onSurfaceSecondary, marginBottom: 4 },
  mdPosterImage: { width: '100%', height: '100%' },
  mdPosterFallback: { backgroundColor: COLORS.surfaceContainer },
  mdActions: { marginTop: 22, gap: 10 },
  mdActionBtnPrimary: { backgroundColor: COLORS.primary, paddingVertical: 14, paddingHorizontal: 18, borderRadius: RADIUS.xl, alignItems: 'center' },
  mdActionBtnPrimaryText: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
  mdActionBtnSecondary: { backgroundColor: '#000000', paddingVertical: 14, paddingHorizontal: 18, borderRadius: RADIUS.xl, alignItems: 'center' },
  mdActionBtnSecondaryText: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
  mdActionBtnDisabled: { backgroundColor: '#d8d4cc' },
  mdActionBtnTextDisabled: { color: '#8a857d' },

  // Instructions
  mdInstructionsHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 16, gap: 10 },
  mdInstructionsBar: { width: 3, height: 20, borderRadius: 2, backgroundColor: COLORS.primary },
  mdInstructionsTitle: { fontSize: 18, fontWeight: '800', color: COLORS.onSurface },
  mdStepRow: { flexDirection: 'row', marginBottom: 20, gap: 14 },
  mdStepNum: { width: 28, height: 28, borderRadius: 14, backgroundColor: COLORS.surfaceContainer, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  mdStepNumText: { color: COLORS.primary, fontSize: 14, fontWeight: '800' },
  mdStepContent: { flex: 1 },
  mdStepTitle: { fontSize: 15, fontWeight: '800', color: COLORS.onSurface, marginBottom: 4 },
  mdStepDesc: { fontSize: 13, color: COLORS.onSurfaceSecondary, lineHeight: 19 },

  // Zones ciblées
  mdZonesLabel: { fontSize: 12, fontWeight: '700', color: COLORS.onSurface, letterSpacing: 0.8, marginBottom: 10 },
  mdZonesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  mdZonePill: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 999, backgroundColor: COLORS.surfaceContainerLow },
  mdZonePillText: { fontSize: 13, fontWeight: '600', color: COLORS.onSurface },

  // ── Bottom nav ─────────────────────────────────────────────────────────────
  bottomNav: { position: 'absolute', left: 16, right: 16, bottom: 20, backgroundColor: COLORS.surfaceBrightGlass, borderRadius: RADIUS.xl, paddingVertical: 10, paddingHorizontal: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', shadowColor: '#000', shadowOpacity: 0.08, shadowOffset: { width: 0, height: 6 }, shadowRadius: 20, elevation: 6 },
  navItem: { alignItems: 'center', justifyContent: 'center', width: '24%' },
  navIconWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  navIcon: { width: 20, height: 20 },
  navBadge: {
    position: 'absolute',
    top: -5,
    right: -10,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: 8,
    backgroundColor: '#5c3d2e',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: COLORS.surface,
  },
  navBadgeText: {
    color: '#fff',
    fontSize: 9,
    fontWeight: '800',
    lineHeight: 11,
  },
  navLabel: { fontSize: 10, letterSpacing: 0.4, textAlign: 'center', width: '100%' },
  navLabelActive: { color: COLORS.onSurface, fontWeight: '800' },
  navLabelInactive: { color: COLORS.onSurfaceSecondary },
});

export default App;
