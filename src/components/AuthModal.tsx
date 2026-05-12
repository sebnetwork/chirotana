/**
 * Modal Connexion / Inscription Firebase Auth (email + mot de passe).
 *
 * Le composant est volontairement agnostique de l'app : il ne reçoit que
 * `visible`, `onClose` et `onAuthenticated` (succès auth) — pas de couplage
 * avec la navigation ou le tab bar.
 *
 * UX :
 *   - `KeyboardAvoidingView` (iOS : padding) pour que le clavier ne couvre
 *     pas les inputs.
 *   - `ScrollView` interne avec `keyboardShouldPersistTaps="handled"` pour
 *     pouvoir taper sur Soumettre/Fermer même quand le clavier est ouvert.
 *   - Mode toggle : `signin` | `signup`.
 */
import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
  Keyboard,
} from 'react-native';

import {
  authErrorMessage,
  loginWithEmail,
  sendResetPasswordEmail,
  signupWithEmail,
} from '../services/auth';

type Mode = 'signin' | 'signup';

type Props = {
  visible: boolean;
  initialMode?: Mode;
  onClose: () => void;
  onAuthenticated?: () => void;
};

export function AuthModal({
  visible,
  initialMode = 'signin',
  onClose,
  onAuthenticated,
}: Props) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [nom, setNom] = useState('');
  const [prenom, setPrenom] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);

  const resetForm = () => {
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setNom('');
    setPrenom('');
    setErrorMessage(null);
    setSuccessMessage(null);
    setResetOpen(false);
  };

  const handleSwitchMode = (next: Mode) => {
    setMode(next);
    setErrorMessage(null);
    setSuccessMessage(null);
    setResetOpen(false);
  };

  const handleClose = () => {
    if (submitting) return;
    Keyboard.dismiss();
    resetForm();
    onClose();
  };

  const validate = (): string | null => {
    const e = email.trim();
    if (!e) return 'Email requis.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return 'Adresse email invalide.';
    if (!password) return 'Mot de passe requis.';
    if (password.length < 6) return 'Mot de passe trop court (6 caractères minimum).';
    if (mode === 'signup') {
      if (!prenom.trim()) return 'Prénom requis.';
      if (!nom.trim()) return 'Nom requis.';
      if (password !== confirmPassword) return 'Les mots de passe ne correspondent pas.';
    }
    return null;
  };

  const handleSubmit = async () => {
    const err = validate();
    if (err) {
      setErrorMessage(err);
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      if (mode === 'signin') {
        await loginWithEmail(email, password);
      } else {
        await signupWithEmail({ email, password, nom, prenom });
      }
      Keyboard.dismiss();
      resetForm();
      onAuthenticated?.();
      onClose();
    } catch (e) {
      setErrorMessage(authErrorMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async () => {
    const e = email.trim();
    if (!e) {
      setErrorMessage('Saisis ton email pour recevoir le lien de réinitialisation.');
      setSuccessMessage(null);
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) {
      setErrorMessage('Adresse email invalide.');
      setSuccessMessage(null);
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      await sendResetPasswordEmail(e);
      setSuccessMessage('Email de réinitialisation envoyé. Vérifie ta boîte mail.');
      setResetOpen(false);
    } catch (err) {
      setErrorMessage(authErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <TouchableWithoutFeedback onPress={handleClose}>
          <View style={StyleSheet.absoluteFill} />
        </TouchableWithoutFeedback>

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.kavWrapper}
          pointerEvents="box-none"
        >
          <View style={styles.panel}>
            <View style={styles.head}>
              <View style={styles.tabsRow}>
                <TouchableOpacity
                  style={[styles.tabBtn, mode === 'signin' && styles.tabBtnActive]}
                  activeOpacity={0.8}
                  onPress={() => handleSwitchMode('signin')}
                >
                  <Text
                    style={[
                      styles.tabBtnText,
                      mode === 'signin' && styles.tabBtnTextActive,
                    ]}
                  >
                    Connexion
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.tabBtn, mode === 'signup' && styles.tabBtnActive]}
                  activeOpacity={0.8}
                  onPress={() => handleSwitchMode('signup')}
                >
                  <Text
                    style={[
                      styles.tabBtnText,
                      mode === 'signup' && styles.tabBtnTextActive,
                    ]}
                  >
                    Inscription
                  </Text>
                </TouchableOpacity>
              </View>
              <TouchableOpacity
                style={styles.closeBtn}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                onPress={handleClose}
              >
                <Text style={styles.closeBtnIcon}>×</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              contentContainerStyle={styles.body}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {mode === 'signup' ? (
                <>
                  <FormField
                    label="Prénom"
                    value={prenom}
                    onChangeText={setPrenom}
                    autoCapitalize="words"
                    autoCorrect={false}
                    textContentType="givenName"
                    autoComplete="given-name"
                    returnKeyType="next"
                  />
                  <FormField
                    label="Nom"
                    value={nom}
                    onChangeText={setNom}
                    autoCapitalize="words"
                    autoCorrect={false}
                    textContentType="familyName"
                    autoComplete="family-name"
                    returnKeyType="next"
                  />
                </>
              ) : null}

              <FormField
                label="Email"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="emailAddress"
                autoComplete="email"
                returnKeyType="next"
              />

              <FormField
                label="Mot de passe"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                textContentType={mode === 'signup' ? 'newPassword' : 'password'}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                returnKeyType={mode === 'signup' ? 'next' : 'done'}
                onSubmitEditing={mode === 'signin' ? handleSubmit : undefined}
              />

              {mode === 'signin' ? (
                <>
                  <TouchableOpacity
                    style={styles.forgotLinkWrap}
                    activeOpacity={0.7}
                    onPress={() => {
                      setResetOpen((v) => !v);
                      setErrorMessage(null);
                      setSuccessMessage(null);
                    }}
                  >
                    <Text style={styles.forgotLinkText}>Mot de passe oublié ?</Text>
                  </TouchableOpacity>

                  {resetOpen ? (
                    <View style={styles.resetBox}>
                      <Text style={styles.resetHint}>
                        Saisis ton email pour recevoir le lien de réinitialisation.
                      </Text>
                      <FormField
                        label="Email de réinitialisation"
                        value={email}
                        onChangeText={setEmail}
                        keyboardType="email-address"
                        autoCapitalize="none"
                        autoCorrect={false}
                        textContentType="emailAddress"
                        autoComplete="email"
                        returnKeyType="done"
                        onSubmitEditing={handleResetPassword}
                      />
                      <TouchableOpacity
                        style={[styles.resetBtn, submitting && styles.submitBtnDisabled]}
                        activeOpacity={0.85}
                        onPress={handleResetPassword}
                        disabled={submitting}
                      >
                        <Text style={styles.resetBtnText}>Envoyer le mail de réinitialisation</Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}
                </>
              ) : null}

              {mode === 'signup' ? (
                <FormField
                  label="Confirmation du mot de passe"
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType="newPassword"
                  autoComplete="new-password"
                  returnKeyType="done"
                  onSubmitEditing={handleSubmit}
                />
              ) : null}

              {errorMessage ? (
                <Text style={styles.errorText}>{errorMessage}</Text>
              ) : null}
              {successMessage ? (
                <Text style={styles.successText}>{successMessage}</Text>
              ) : null}

              <TouchableOpacity
                style={[styles.submitBtn, submitting && styles.submitBtnDisabled]}
                activeOpacity={0.85}
                onPress={handleSubmit}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.submitBtnText}>
                    {mode === 'signin' ? 'Se connecter' : 'Créer mon compte'}
                  </Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.altRow}
                activeOpacity={0.7}
                onPress={() => handleSwitchMode(mode === 'signin' ? 'signup' : 'signin')}
              >
                <Text style={styles.altRowText}>
                  {mode === 'signin'
                    ? 'Pas encore de compte ?  '
                    : 'Déjà inscrit ?  '}
                  <Text style={styles.altRowLink}>
                    {mode === 'signin' ? 'Inscription' : 'Connexion'}
                  </Text>
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function FormField({
  label,
  ...inputProps
}: { label: string } & React.ComponentProps<typeof TextInput>) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        {...inputProps}
        style={[styles.fieldInput, inputProps.style]}
        placeholderTextColor="#a8a39c"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
  },
  kavWrapper: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  panel: {
    backgroundColor: '#faf9f6',
    borderRadius: 18,
    paddingTop: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 24,
    elevation: 12,
    maxHeight: '88%',
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 14,
  },
  tabsRow: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: '#f0eee9',
    borderRadius: 999,
    padding: 4,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 999,
    alignItems: 'center',
  },
  tabBtnActive: {
    backgroundColor: '#fff',
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    elevation: 1,
  },
  tabBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#7a7468',
    letterSpacing: 0.2,
  },
  tabBtnTextActive: {
    color: '#1a1a1a',
  },
  closeBtn: {
    marginLeft: 12,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#ece9e3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnIcon: {
    fontSize: 22,
    lineHeight: 22,
    color: '#4a4a4a',
    marginTop: -2,
  },
  body: {
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 22,
  },
  field: {
    marginBottom: 12,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#4a4a4a',
    marginBottom: 6,
    letterSpacing: 0.2,
  },
  fieldInput: {
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2ddd2',
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === 'ios' ? 12 : 9,
    fontSize: 15,
    color: '#1a1a1a',
  },
  errorText: {
    color: '#b9351c',
    fontSize: 13,
    fontWeight: '600',
    marginTop: 4,
    marginBottom: 6,
    textAlign: 'center',
  },
  successText: {
    color: '#1f8b4c',
    fontSize: 13,
    fontWeight: '600',
    marginTop: 4,
    marginBottom: 6,
    textAlign: 'center',
  },
  forgotLinkWrap: {
    alignSelf: 'flex-end',
    marginTop: 2,
    marginBottom: 4,
  },
  forgotLinkText: {
    color: '#6e4c38',
    fontSize: 12,
    fontWeight: '800',
  },
  resetBox: {
    backgroundColor: '#f4f0ea',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2ddd2',
    padding: 12,
    marginBottom: 8,
  },
  resetHint: {
    color: '#4a4a4a',
    fontSize: 12,
    marginBottom: 10,
  },
  resetBtn: {
    backgroundColor: '#1f8b4c',
    borderRadius: 999,
    paddingVertical: 11,
    alignItems: 'center',
  },
  resetBtnText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '800',
  },
  submitBtn: {
    marginTop: 6,
    backgroundColor: '#6e4c38',
    borderRadius: 999,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  submitBtnDisabled: {
    opacity: 0.7,
  },
  submitBtnText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  altRow: {
    marginTop: 14,
    alignItems: 'center',
  },
  altRowText: {
    fontSize: 13,
    color: '#4a4a4a',
  },
  altRowLink: {
    color: '#6e4c38',
    fontWeight: '800',
  },
});
