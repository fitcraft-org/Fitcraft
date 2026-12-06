import { useImperativeHandle, useRef, type Ref } from 'react';
import { Linking, type StyleProp, type ViewStyle } from 'react-native';
import { WebView } from 'react-native-webview';

import type { MapCommand } from './mapHtml';

/** The typings default WebView's extra props to `undefined`, which erases all props; name an empty set instead. */
type NoExtraProps = Record<never, never>;

export interface MapFrameHandle {
  /** Run several page updates in one go. */
  batch(cmds: MapCommand[]): void;
}

export interface MapFrameProps {
  html: string;
  /** Every message the page posts ("ready", "error", "log:…" or a JSON event). */
  onMessage: (m: string) => void;
  onFail: (why: string) => void;
  background: string;
  style?: StyleProp<ViewStyle>;
  ref?: Ref<MapFrameHandle>;
}

/**
 * The map page in a WebView (phones). A real origin keeps MapLibre's tile worker from stalling.
 * Android: the WebView draws on its own hardware layer (MapLibre needs WebGL), text zoom is fixed so
 * the phone's font size can't blow up map labels, and every failure reaches `onFail` with a reason.
 * Keep it out of any view whose opacity animates: on Android that can leave a WebView blank.
 */
export function MapFrame({ html, onMessage, onFail, background, style, ref }: MapFrameProps) {
  const view = useRef<WebView<NoExtraProps>>(null);
  useImperativeHandle(ref, () => ({
    batch: (cmds) => {
      view.current?.injectJavaScript(`window.fc&&fc.batch(${JSON.stringify(cmds)});true;`);
    },
  }));
  return (
    <WebView<NoExtraProps>
      ref={view}
      originWhitelist={['*']}
      source={{ html, baseUrl: 'https://map.fitcraft.app/' }}
      style={[{ flex: 1, backgroundColor: background }, style]}
      onMessage={(e) => onMessage(e.nativeEvent.data)}
      onError={(e) => onFail(`WebView error: ${e.nativeEvent.description || e.nativeEvent.code}`)}
      onHttpError={(e) => onFail(`WebView HTTP ${e.nativeEvent.statusCode}`)}
      onRenderProcessGone={(e) => onFail(`WebView render process gone${e.nativeEvent.didCrash ? ' (crashed)' : ''}`)}
      onContentProcessDidTerminate={() => onFail('WebView content process ended')}
      // Links never open inside the map; they go to the browser.
      onShouldStartLoadWithRequest={(r) => {
        if (r.navigationType === 'click' && /^https?:/.test(r.url)) {
          void Linking.openURL(r.url);
          return false;
        }
        return true;
      }}
      scrollEnabled={false}
      bounces={false}
      overScrollMode="never"
      setSupportMultipleWindows={false}
      androidLayerType="hardware"
      textZoom={100}
      domStorageEnabled
      cacheEnabled
      webviewDebuggingEnabled={__DEV__}
      javaScriptEnabled
      importantForAccessibility="no-hide-descendants"
    />
  );
}
