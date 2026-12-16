// Password hashing with the Worker's built-in WebCrypto (no library):
//   1. HMAC-SHA256 with a secret pepper (PASSWORD_PEPPER, a Worker secret), so a stolen
//      database alone isn't enough to start guessing passwords;
//   2. PBKDF2-SHA256 with a random 16-byte salt.
// The iteration count is stored with each hash, so it can be raised later (e.g. on the paid
// Workers plan, which allows more CPU per request): older hashes are upgraded at login.
// Stored format: pbkdf2-sha256$<iterations>$<salt base64>$<hash base64>

export interface IPasswordHasher {
  hash(password: string): Promise<string>;
  /** needsRehash: the stored hash uses fewer iterations than today's setting. */
  verify(password: string, stored: string): Promise<{ ok: boolean; needsRehash: boolean }>;
}

const encoder = new TextEncoder();

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

export class Pbkdf2PasswordHasher implements IPasswordHasher {
  constructor(private readonly o: { iterations: number; pepper: string }) {
    if (!o.pepper) throw new Error('PASSWORD_PEPPER is not set');
  }

  private async derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
    const hmacKey = await crypto.subtle.importKey('raw', encoder.encode(this.o.pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const peppered = await crypto.subtle.sign('HMAC', hmacKey, encoder.encode(password));
    const baseKey = await crypto.subtle.importKey('raw', peppered, 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, baseKey, 256);
    return new Uint8Array(bits);
  }

  async hash(password: string): Promise<string> {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await this.derive(password, salt, this.o.iterations);
    return `pbkdf2-sha256$${this.o.iterations}$${toBase64(salt)}$${toBase64(hash)}`;
  }

  async verify(password: string, stored: string): Promise<{ ok: boolean; needsRehash: boolean }> {
    const [scheme, iterationsText, saltText, hashText] = stored.split('$');
    const iterations = Number(iterationsText);
    if (scheme !== 'pbkdf2-sha256' || !Number.isInteger(iterations) || iterations < 1 || !saltText || !hashText) {
      return { ok: false, needsRehash: false };
    }
    const actual = await this.derive(password, fromBase64(saltText), iterations);
    const ok = sameBytes(actual, fromBase64(hashText));
    return { ok, needsRehash: ok && iterations < this.o.iterations };
  }
}
