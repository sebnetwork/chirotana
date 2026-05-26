import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import { authErrorMessage, deleteAccountCompletely } from '../services/auth';

const COUNTDOWN_SEC = 10;

type Props = {
  visible: boolean;
  uid: string;
  onClose: () => void;
  onDeleted: () => void;
};

export function DeleteAccountModal({ visible, uid, onClose, onDeleted }: Props) {
  const [secondsLeft, setSecondsLeft] = useState(COUNTDOWN_SEC);
  const [deleting, setDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) {
      setSecondsLeft(COUNTDOWN_SEC);
      setDeleting(false);
      setErrorMessage(null);
      return;
    }
    setSecondsLeft(COUNTDOWN_SEC);
    setErrorMessage(null);
    const id = setInterval(() => {
      setSecondsLeft((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [visible]);

  const canConfirm = secondsLeft === 0 && !deleting;

  const handleDelete = async () => {
    if (!canConfirm) return;
    setDeleting(true);
    setErrorMessage(null);
    try {
      await deleteAccountCompletely(uid);
      onDeleted();
    } catch (err) {
      setErrorMessage(authErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={deleting ? undefined : onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.panel}>
          <Text style={styles.title}>Supprimer mon compte ?</Text>
          <Text style={styles.body}>
            Tes souscriptions, ta progression et toutes les données liées à ce compte seront
            définitivement supprimées. Cette action est irréversible.
          </Text>
          {errorMessage ? <Text style={styles.error}>{errorMessage}</Text> : null}
          <View style={styles.actions}>
            <TouchableOpacity
              style={styles.cancelBtn}
              activeOpacity={0.85}
              onPress={onClose}
              disabled={deleting}
            >
              <Text style={styles.cancelBtnText}>Annuler</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.deleteBtn, !canConfirm && styles.deleteBtnDisabled]}
              activeOpacity={canConfirm ? 0.88 : 1}
              onPress={handleDelete}
              disabled={!canConfirm}
            >
              {deleting ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text style={styles.deleteBtnText}>
                  {secondsLeft > 0
                    ? `Supprimer mon compte (${secondsLeft})`
                    : 'Supprimer mon compte'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  panel: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 22,
    width: '100%',
    maxWidth: 360,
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
    marginBottom: 16,
  },
  error: {
    fontSize: 14,
    color: '#b42318',
    textAlign: 'center',
    marginBottom: 12,
    lineHeight: 20,
  },
  actions: {
    gap: 10,
  },
  cancelBtn: {
    paddingVertical: 14,
    borderRadius: 999,
    alignItems: 'center',
    backgroundColor: '#f0eeea',
  },
  cancelBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1a1a1a',
  },
  deleteBtn: {
    paddingVertical: 14,
    borderRadius: 999,
    alignItems: 'center',
    backgroundColor: '#b42318',
    minHeight: 48,
    justifyContent: 'center',
  },
  deleteBtnDisabled: {
    backgroundColor: '#d4a5a5',
  },
  deleteBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#ffffff',
    textAlign: 'center',
  },
});
