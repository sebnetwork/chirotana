import React from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, View } from 'react-native';

type Props = {
  visible: boolean;
  retryCountdown: number;
  isReconnecting: boolean;
};

export function NetworkOfflineModal({ visible, retryCountdown, isReconnecting }: Props) {
  const seconds = Math.max(0, Math.min(10, retryCountdown));

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {}}
    >
      <View style={styles.backdrop}>
        <View style={styles.panel}>
          <Text style={styles.title}>Connexion internet absente</Text>
          <Text style={styles.body}>
            Une connexion internet est nécessaire pour profiter de l&apos;application. Vérifie
            ton Wi‑Fi ou tes données mobiles.
          </Text>

          <View style={styles.retryBlock}>
            <Text style={styles.retryLabel}>Tentative de reconnexion</Text>

            {isReconnecting ? (
              <View style={styles.checkingRow}>
                <ActivityIndicator color="#1a1a1a" size="small" />
                <Text style={styles.checkingText}>Vérification en cours…</Text>
              </View>
            ) : null}

            <View style={styles.countdownRing}>
              <Text style={styles.countdownValue}>{seconds}</Text>
              <Text style={styles.countdownUnit}>s</Text>
            </View>

            <Text style={styles.retryHint}>
              {isReconnecting
                ? 'Test de la connexion…'
                : `Prochaine vérification dans ${seconds} seconde${seconds > 1 ? 's' : ''}`}
            </Text>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 28,
  },
  panel: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 24,
    width: '100%',
    maxWidth: 340,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: '#1a1a1a',
    marginBottom: 12,
    textAlign: 'center',
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
    color: '#5c5c5c',
    textAlign: 'center',
    marginBottom: 20,
  },
  retryBlock: {
    alignItems: 'center',
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#ece8e0',
  },
  retryLabel: {
    fontSize: 15,
    fontWeight: '800',
    color: '#1a1a1a',
    textAlign: 'center',
    marginBottom: 12,
  },
  checkingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  checkingText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#5c5c5c',
  },
  countdownRing: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    marginBottom: 10,
    minHeight: 48,
  },
  countdownValue: {
    fontSize: 44,
    fontWeight: '900',
    color: '#1a1a1a',
    letterSpacing: -1,
    lineHeight: 48,
  },
  countdownUnit: {
    fontSize: 20,
    fontWeight: '800',
    color: '#5c5c5c',
    marginLeft: 4,
  },
  retryHint: {
    fontSize: 13,
    lineHeight: 18,
    color: '#5c5c5c',
    textAlign: 'center',
  },
});
