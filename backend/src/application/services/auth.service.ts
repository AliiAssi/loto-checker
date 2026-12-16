import type { ApiConfig } from '../../core/config';
import { beirutDay } from '../../domain/schedule';
import type { Platform, UserRole } from '../../enums/user';
import {
  type GoogleIdentity,
  type IGoogleIdTokenVerifier,
  IdTokenError,
} from '../../infrastructure/clients_interfaces/identity-push.interface';
import type { Session, User } from '../../infrastructure/models/user.model';
import type {
  IAuthAttemptRepository,
  ISessionRepository,
  IUsageRepository,
  IUserRepository,
} from '../../infrastructure/repositories_interfaces/api.repository.interface';
import {
  type AuthConfigDto,
  type PasswordSignInInput,
  type PasswordSignUpInput,
  type SignInInput,
  type SignInResult,
  type UserDto,
  toUserDto,
} from '../dto/api.dto';
import { AppError, ForbiddenError, UnauthorizedError, ValidationError } from '../exceptions';
import type {
  AuthContext,
  IAccountService,
  IActivityService,
  IAuthService,
} from '../services_interfaces/api.services.interface';
import type { IPasswordHasher } from './password-hasher';
import { hashToken, newSessionToken } from './session-token';

export const PASSWORD_MIN_LENGTH = 8;

export interface AuthDeps {
  verifier: IGoogleIdTokenVerifier;
  /** null when PASSWORD_PEPPER isn't set: email + password sign-in is off. */
  hasher: IPasswordHasher | null;
  users: IUserRepository;
  sessions: ISessionRepository;
  attempts: IAuthAttemptRepository;
  activity: IActivityService;
  config: ApiConfig;
}

const BLOCKED = () => new ForbiddenError('account_blocked', 'This account is blocked', 'حسابك موقوف. تواصل مع المسؤول.');

/**
 * Two ways in: Google (the email is verified by Google) or email + password (it isn't).
 * Because a password sign-up can't prove the email belongs to them:
 *  - only Google-verified emails get the admin role from ADMIN_EMAILS;
 *  - when Google later signs in the real owner of that email, they take over the account
 *    and the earlier password is removed (it may have been set by someone else).
 */
export class AuthService implements IAuthService {
  constructor(private readonly d: AuthDeps) {}

  config(): AuthConfigDto {
    return {
      googleClientId: this.d.config.googleClientIds[0] ?? null,
      passwordSignIn: this.d.hasher !== null,
      signupMode: this.d.config.signupMode,
      passwordMinLength: PASSWORD_MIN_LENGTH,
    };
  }

  // ---- Google ---------------------------------------------------------------------------

  async signInWithGoogle(input: SignInInput, now: Date): Promise<SignInResult> {
    if (this.d.config.googleClientIds.length === 0) {
      throw new AppError('auth_not_configured', 'Google sign-in is not configured (GOOGLE_CLIENT_IDS)', 503);
    }
    let identity: GoogleIdentity;
    try {
      identity = await this.d.verifier.verify(input.idToken, now);
    } catch (err) {
      if (err instanceof IdTokenError) throw new UnauthorizedError(err.message, 'invalid_google_token');
      throw err;
    }
    return this.signInVerified(identity, input.platform, input.acceptedPrivacy, now);
  }

  async devSignIn(input: { email: string; name: string; platform: Platform }, now: Date): Promise<SignInResult> {
    if (!this.d.config.allowDevLogin) throw new ForbiddenError('dev_login_disabled', 'Dev login is disabled');
    const email = input.email.toLowerCase();
    return this.signInVerified({ sub: `dev:${email}`, email, name: input.name, picture: null }, input.platform, true, now);
  }

  /** Sign-in with an email someone (Google) has verified. */
  private async signInVerified(identity: GoogleIdentity, platform: Platform, acceptedPrivacy: boolean, now: Date): Promise<SignInResult> {
    const nowIso = now.toISOString();
    const email = identity.email.toLowerCase();
    const role: UserRole = this.d.config.adminEmails.includes(email) ? 'admin' : 'customer';
    let user = await this.d.users.findByGoogleSub(identity.sub);

    if (!user) {
      const sameEmail = await this.d.users.findByEmail(email);
      if (sameEmail?.googleSub) {
        throw new AppError('email_linked_elsewhere', 'This email belongs to another Google account', 409, undefined, 'هالإيميل مربوط بحساب Google تاني.');
      }
      if (sameEmail) {
        // The verified owner takes over. A password set while the email was unverified goes.
        const patch = { googleSub: identity.sub, emailVerified: true, passwordHash: sameEmail.emailVerified ? sameEmail.passwordHash : null };
        await this.d.users.update(sameEmail.id, patch);
        if (!sameEmail.emailVerified) await this.d.sessions.deleteAllForUser(sameEmail.id);
        user = { ...sameEmail, ...patch };
        await this.d.activity.record(user.id, 'account_linked', { method: 'google', passwordRemoved: !sameEmail.emailVerified }, now);
      }
    }

    const isNewUser = user === null;
    if (!user) {
      if (!acceptedPrivacy) throw new ValidationError('The privacy notice must be accepted before creating an account');
      user = {
        id: crypto.randomUUID(),
        googleSub: identity.sub,
        email,
        emailVerified: true,
        passwordHash: null,
        name: identity.name ?? email.split('@')[0] ?? 'Customer',
        pictureUrl: identity.picture,
        role,
        status: this.newUserStatus(role),
        notify: true,
        privacyAcceptedAt: nowIso,
        createdAt: nowIso,
        lastSeenAt: nowIso,
      };
      await this.d.users.create(user);
      await this.d.activity.record(user.id, 'signup', { email, method: 'google', platform, status: user.status }, now);
    } else {
      const patch = { email, emailVerified: true, pictureUrl: identity.picture ?? user.pictureUrl, role, lastSeenAt: nowIso };
      await this.d.users.update(user.id, patch);
      user = { ...user, ...patch };
      await this.d.activity.record(user.id, 'login', { method: 'google', platform }, now);
    }
    return this.startSession(user, platform, isNewUser, now);
  }

  // ---- Email + password -----------------------------------------------------------------

  private hasher(): IPasswordHasher {
    if (!this.d.hasher) {
      throw new AppError('password_login_not_configured', 'Email + password sign-in is not configured (PASSWORD_PEPPER)', 503);
    }
    return this.d.hasher;
  }

  async signUpWithPassword(input: PasswordSignUpInput, now: Date): Promise<SignInResult> {
    const hasher = this.hasher();
    if (!input.acceptedPrivacy) throw new ValidationError('The privacy notice must be accepted before creating an account');
    const email = input.email.trim().toLowerCase();
    const existing = await this.d.users.findByEmail(email);
    if (existing) {
      throw new AppError(
        'email_taken',
        'An account with this email already exists',
        409,
        undefined,
        existing.passwordHash ? 'في حساب بهالإيميل. سجّل دخول.' : 'هالإيميل مسجّل بحساب Google. فوت بـ Google.',
      );
    }
    const nowIso = now.toISOString();
    const user: User = {
      id: crypto.randomUUID(),
      googleSub: null,
      email,
      emailVerified: false,
      passwordHash: await hasher.hash(input.password),
      name: input.name.trim(),
      pictureUrl: null,
      role: 'customer', // never admin: the email isn't verified
      status: this.newUserStatus('customer'),
      notify: true,
      privacyAcceptedAt: nowIso,
      createdAt: nowIso,
      lastSeenAt: nowIso,
    };
    await this.d.users.create(user);
    await this.d.activity.record(user.id, 'signup', { email, method: 'password', platform: input.platform, status: user.status }, now);
    return this.startSession(user, input.platform, true, now);
  }

  async signInWithPassword(input: PasswordSignInInput, now: Date): Promise<SignInResult> {
    const hasher = this.hasher();
    const email = input.email.trim().toLowerCase();
    const key = `login:${email}`;
    const since = new Date(now.getTime() - this.d.config.password.windowMinutes * 60_000).toISOString();
    if ((await this.d.attempts.failures(key, since)) >= this.d.config.password.maxFailures) {
      throw new AppError('too_many_attempts', 'Too many wrong passwords; try again later', 429, undefined, 'جرّبت كلمة سر غلط كتير مرات. جرّب بعد ربع ساعة.');
    }

    const user = await this.d.users.findByEmail(email);
    // Same work whether or not the account exists, so timing doesn't reveal who has one.
    const check = user?.passwordHash ? await hasher.verify(input.password, user.passwordHash) : (await hasher.hash(input.password), null);
    if (!user || !check?.ok) {
      await this.d.attempts.recordFailure(key, now.toISOString(), since);
      throw new AppError('invalid_credentials', 'Wrong email or password', 401, undefined, 'الإيميل أو كلمة السر غلط.');
    }
    await this.d.attempts.clear(key);
    if (user.status === 'blocked') throw BLOCKED();

    const patch = { lastSeenAt: now.toISOString(), ...(check.needsRehash ? { passwordHash: await hasher.hash(input.password) } : {}) };
    await this.d.users.update(user.id, patch);
    await this.d.activity.record(user.id, 'login', { method: 'password', platform: input.platform }, now);
    return this.startSession({ ...user, ...patch }, input.platform, false, now);
  }

  // ---- Sessions -------------------------------------------------------------------------

  private newUserStatus(role: User['role']): User['status'] {
    return this.d.config.signupMode === 'approval' && role !== 'admin' ? 'pending' : 'active';
  }

  private async startSession(user: User, platform: Platform, isNewUser: boolean, now: Date): Promise<SignInResult> {
    if (user.status === 'blocked') throw BLOCKED();
    const token = newSessionToken();
    await this.d.sessions.create({
      tokenHash: await hashToken(token),
      userId: user.id,
      platform,
      pushToken: null,
      createdAt: now.toISOString(),
      lastUsedAt: now.toISOString(),
    });
    return { token, user: toUserDto(user), isNewUser };
  }

  async authenticate(token: string, now: Date): Promise<AuthContext> {
    if (!token) throw new UnauthorizedError();
    const found = await this.d.sessions.findWithUser(await hashToken(token));
    if (!found) throw new UnauthorizedError();
    if (found.user.status === 'blocked') throw BLOCKED();
    // Don't write on every request: refresh "last used" every few minutes.
    if (now.getTime() - Date.parse(found.session.lastUsedAt) > this.d.config.sessionTouchMinutes * 60_000) {
      await this.d.sessions.touch(found.session.tokenHash, now.toISOString());
      await this.d.users.update(found.user.id, { lastSeenAt: now.toISOString() });
    }
    return found;
  }

  async signOut(session: Session): Promise<void> {
    await this.d.sessions.delete(session.tokenHash);
  }
}

export class AccountService implements IAccountService {
  constructor(
    private readonly users: IUserRepository,
    private readonly sessions: ISessionRepository,
    private readonly usage: IUsageRepository,
    private readonly config: ApiConfig,
  ) {}

  async me(user: User, now: Date) {
    const scansToday = await this.usage.user(user.id, beirutDay(now));
    return { user: toUserDto(user), scansToday, scanLimitPerDay: this.config.scanLimitPerUserPerDay };
  }

  async update(user: User, patch: { name?: string; notify?: boolean }): Promise<UserDto> {
    const clean = {
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.notify !== undefined ? { notify: patch.notify } : {}),
    };
    await this.users.update(user.id, clean);
    return toUserDto({ ...user, ...clean });
  }

  async setPushToken(session: Session, pushToken: string | null): Promise<void> {
    await this.sessions.setPushToken(session.tokenHash, pushToken);
  }
}
