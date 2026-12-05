import { useEffect, useRef } from 'react';
import { BackHandler, Platform } from 'react-native';

/**
 * Routes the Android back button to a screen's own back action.
 *
 * The app has no navigation stack (screens are swapped with local state), so
 * without this the back button closes the app. Android calls the most recently
 * registered listener first, so the screen opened last gets the press. Return
 * `false` from the handler to pass it on to the screen underneath; from the
 * home screen it then reaches Android, which closes the app.
 */
export function useHardwareBack(handler: (() => boolean | void) | undefined) {
  const ref = useRef(handler);
  ref.current = handler;

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const h = ref.current;
      if (!h) return false;
      return h() !== false;
    });
    return () => sub.remove();
  }, []);
}
