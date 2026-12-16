// "Sign in with Google" through Google Identity Services. Only loaded when the API says a
// Google client ID is configured; the email + password form works without it.
interface GoogleId {
  accounts: {
    id: {
      initialize(options: { client_id: string; callback: (r: { credential: string }) => void; ux_mode?: 'popup' }): void;
      renderButton(el: HTMLElement, options: Record<string, unknown>): void;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleId;
  }
}

let loading: Promise<GoogleId> | null = null;

function loadScript(): Promise<GoogleId> {
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => (window.google ? resolve(window.google) : reject(new Error('Google script loaded without API')));
    script.onerror = () => {
      loading = null;
      reject(new Error('Google script failed to load'));
    };
    document.head.appendChild(script);
  });
  return loading;
}

export async function renderGoogleButton(el: HTMLElement, clientId: string, onIdToken: (idToken: string) => void): Promise<void> {
  const google = await loadScript();
  google.accounts.id.initialize({ client_id: clientId, callback: (r) => onIdToken(r.credential), ux_mode: 'popup' });
  google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', locale: 'ar', width: 320 });
}
