import React, { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

/**
 * Lecteur Cloudflare Stream basé sur l'iframe officiel + SDK
 * (https://embed.cloudflarestream.com/embed/sdk.latest.js).
 *
 * Pourquoi pas `@cloudflare/stream-react` ? Ce package cible le DOM web ;
 * il ne fonctionne pas en React Native. On reproduit ici la même API
 * d'événements (loadedmetadata / durationchange / timeupdate / play / pause /
 * ended) via un pont postMessage HTML → React Native.
 */

function extractVideoId(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  const match = rawUrl.trim().match(/cloudflarestream\.com\/([a-f0-9]{32})/i);
  return match?.[1] ?? null;
}

function buildHtml(videoId: string, startAtPercent: number): string {
  const safeStart = Math.max(0, Math.min(100, Math.round(startAtPercent)));
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=1, user-scalable=no" />
  <style>
    html, body { margin: 0; padding: 0; height: 100%; background: #000; overflow: hidden; }
    iframe { width: 100%; height: 100%; border: 0; }
  </style>
</head>
<body>
  <iframe id="player"
          src="https://iframe.cloudflarestream.com/${videoId}"
          allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
          allowfullscreen></iframe>
  <script src="https://embed.cloudflarestream.com/embed/sdk.latest.js"></script>
  <script>
    (function () {
      var startAtPercent = ${safeStart};
      var seekedOnce = false;
      function send(type, payload) {
        try {
          if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
            window.ReactNativeWebView.postMessage(JSON.stringify(Object.assign({ type: type }, payload || {})));
          }
        } catch (e) {}
      }
      function trySeek(player) {
        if (seekedOnce || startAtPercent <= 0) return;
        var d = player.duration;
        if (typeof d !== 'number' || !isFinite(d) || d <= 0) return;
        try {
          player.currentTime = d * (startAtPercent / 100);
          seekedOnce = true;
          send('seeked', { currentTime: player.currentTime, duration: d });
        } catch (e) {}
      }
      function init() {
        var iframe = document.getElementById('player');
        if (!window.Stream || !iframe) { setTimeout(init, 50); return; }
        var player = window.Stream(iframe);
        player.addEventListener('loadedmetadata', function () {
          send('loadedmetadata', { duration: player.duration });
          trySeek(player);
        });
        player.addEventListener('durationchange', function () {
          send('durationchange', { duration: player.duration });
          trySeek(player);
        });
        player.addEventListener('timeupdate', function () {
          send('timeupdate', { currentTime: player.currentTime, duration: player.duration });
        });
        player.addEventListener('play',  function () { send('play'); });
        player.addEventListener('pause', function () { send('pause'); });
        player.addEventListener('ended', function () { send('ended'); });
        send('ready');
      }
      init();
    })();
  </script>
</body>
</html>`;
}

type Props = {
  videoUrl: string;
  /**
   * Position de départ (en %, 0..100) — on demande au SDK Cloudflare de seek
   * une fois `loadedmetadata` reçu. Capturé une seule fois au montage : changer
   * cette prop pendant la lecture ne re-seek pas.
   */
  startAtPercent?: number;
  onDurationChange?: (durationSeconds: number) => void;
  onTimeUpdate?: (info: { currentTime: number; duration: number }) => void;
  onPlay?: () => void;
  onPause?: () => void;
  onEnded?: () => void;
};

export function CloudflareVideoPlayer({
  videoUrl,
  startAtPercent,
  onDurationChange,
  onTimeUpdate,
  onPlay,
  onPause,
  onEnded,
}: Props) {
  const videoId = extractVideoId(videoUrl);
  /** Capture du `startAtPercent` au montage : évite tout re-seek si la prop bouge ensuite. */
  const initialStartRef = useRef<number>(
    Math.max(0, Math.min(100, Math.round(startAtPercent ?? 0))),
  );
  const html = useMemo(
    () => (videoId ? buildHtml(videoId, initialStartRef.current) : null),
    [videoId],
  );

  if (!videoId || !html) {
    return (
      <View style={styles.errorWrap}>
        <Text style={styles.errorTitle}>Impossible de lire la vidéo</Text>
        <Text style={styles.errorText} numberOfLines={3}>
          URL Cloudflare invalide :{'\n'}{videoUrl ?? '(vide)'}
        </Text>
      </View>
    );
  }

  const handleMessage = (e: WebViewMessageEvent) => {
    let data: { type?: string; duration?: number; currentTime?: number };
    try {
      data = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    switch (data.type) {
      case 'loadedmetadata':
      case 'durationchange':
        if (typeof data.duration === 'number' && Number.isFinite(data.duration)) {
          onDurationChange?.(data.duration);
        }
        break;
      case 'timeupdate':
        if (
          typeof data.currentTime === 'number' &&
          typeof data.duration === 'number' &&
          Number.isFinite(data.currentTime) &&
          Number.isFinite(data.duration)
        ) {
          onTimeUpdate?.({ currentTime: data.currentTime, duration: data.duration });
        }
        break;
      case 'play':
        onPlay?.();
        break;
      case 'pause':
        onPause?.();
        break;
      case 'ended':
        onEnded?.();
        break;
      default:
        break;
    }
  };

  return (
    <View style={styles.container}>
      <WebView
        key={videoId}
        source={{ html, baseUrl: 'https://iframe.cloudflarestream.com' }}
        style={styles.webview}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        javaScriptEnabled
        domStorageEnabled
        allowsFullscreenVideo
        startInLoadingState
        onMessage={handleMessage}
        renderLoading={() => (
          <View style={styles.loader}>
            <ActivityIndicator color="#ffffff" />
          </View>
        )}
        onError={(e: { nativeEvent: { description?: string; code?: number } }) => {
          console.warn(
            '[CloudflareVideoPlayer] onError',
            e.nativeEvent.code,
            e.nativeEvent.description,
          );
        }}
        onHttpError={(e: { nativeEvent: { statusCode?: number; url?: string } }) => {
          console.warn(
            '[CloudflareVideoPlayer] onHttpError',
            e.nativeEvent.statusCode,
            e.nativeEvent.url,
          );
        }}
      />
    </View>
  );
}

/**
 * WebView hors écran : récupère une seule fois la durée native Cloudflare
 * (même SDK que le lecteur) pour afficher le vrai `m:ss` sur les cartes.
 */
export function CloudflareDurationProbe({
  videoUrl,
  onDuration,
}: {
  videoUrl: string;
  onDuration: (durationSeconds: number) => void;
}) {
  const [done, setDone] = useState(false);
  const videoId = extractVideoId(videoUrl);
  const html = useMemo(
    () => (videoId && !done ? buildHtml(videoId, 0) : null),
    [videoId, done],
  );

  if (!videoId || !html) {
    return null;
  }

  const handleMessage = (e: WebViewMessageEvent) => {
    let data: { type?: string; duration?: number };
    try {
      data = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (data.type !== 'loadedmetadata' && data.type !== 'durationchange') {
      return;
    }
    const d = data.duration;
    if (typeof d === 'number' && Number.isFinite(d) && d > 0) {
      onDuration(d);
      setDone(true);
    }
  };

  return (
    <View style={styles.probeContainer} pointerEvents="none" collapsable={false}>
      <WebView
        source={{ html, baseUrl: 'https://iframe.cloudflarestream.com' }}
        style={styles.probeWebview}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        javaScriptEnabled
        domStorageEnabled
        onMessage={handleMessage}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: '100%', height: '100%', backgroundColor: '#000' },
  webview: { flex: 1, backgroundColor: '#000' },
  probeContainer: {
    position: 'absolute',
    width: 2,
    height: 2,
    opacity: 0.01,
    bottom: 0,
    right: 0,
    overflow: 'hidden',
  },
  probeWebview: { width: 2, height: 2, backgroundColor: '#000' },
  loader: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#000',
  },
  errorWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    backgroundColor: '#000',
  },
  errorTitle: { color: '#fff', fontSize: 16, fontWeight: '700', marginBottom: 8 },
  errorText: { color: '#ddd', fontSize: 13, textAlign: 'center' },
});
