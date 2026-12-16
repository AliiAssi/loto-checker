import { GoogleSignin, isSuccessResponse } from '@react-native-google-signin/google-signin';

/**
 * Android's own "choose a Google account" window. Returns the ID token the backend checks, or
 * null when the customer closed it. The client ID comes from the API (like on the web), so
 * turning Google on needs no new build of the app.
 */
export async function googleIdToken(webClientId: string): Promise<string | null> {
  GoogleSignin.configure({ webClientId });
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const response = await GoogleSignin.signIn();
  if (!isSuccessResponse(response)) return null;
  if (!response.data.idToken) throw new Error('Google returned no ID token');
  return response.data.idToken;
}

/** Forget the chosen Google account, so the next sign-in asks again. */
export async function forgetGoogleAccount(): Promise<void> {
  await GoogleSignin.signOut().catch(() => undefined);
}
