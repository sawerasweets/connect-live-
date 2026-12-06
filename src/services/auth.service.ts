import prisma from '../lib/prisma';
import { hashPassword, comparePassword } from '../utils/password';
import {
  generateAccessToken,
  generateRefreshToken,
  hashToken,
  verifyRefreshToken,
} from '../utils/jwt';

export interface RegisterDTO {
  username?: string;
  display_name: string;
  email?: string;
  phone?: string;
  password: string;
  country_code?: string;
  preferred_language?: string;
  date_of_birth?: string;
  role?: 'USER' | 'CREATOR';
}

export interface LoginDTO {
  email_or_phone: string;
  password: string;
}

function buildUsernameSeed(rawName?: string, rawEmail?: string, rawPhone?: string): string {
  const raw = rawEmail ? rawEmail.split('@')[0] : (rawName || rawPhone || 'user');
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_.]+|[_.]+$/g, '');
  const base = cleaned.length >= 3 ? cleaned.slice(0, 18) : `user_${cleaned || 'cl'}`;
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return `${base}_${suffix}`;
}

export class AuthService {
  static async register(dto: RegisterDTO) {
    const emailNormalized = dto.email?.trim() ? dto.email.toLowerCase().trim() : undefined;
    const phoneNormalized = dto.phone?.trim() ? dto.phone.trim() : undefined;
    const requestedUsername = dto.username?.trim()
      ? dto.username.trim().replace(/^@+/, '').toLowerCase()
      : undefined;

    if (!emailNormalized && !phoneNormalized && !requestedUsername) {
      throw new Error('Either email, phone number, or username is required.');
    }

    if (requestedUsername) {
      if (!/^[a-z0-9_.]{3,30}$/.test(requestedUsername)) {
        throw new Error('Username must be 3-30 characters (letters, numbers, _ or .).');
      }
      const existingUsername = await prisma.user.findUnique({
        where: { username: requestedUsername },
      });
      if (existingUsername) {
        throw new Error('This username is already taken. Please choose another.');
      }
    }

    if (emailNormalized) {
      const existingUser = await prisma.user.findUnique({
        where: { email: emailNormalized },
      });
      if (existingUser) {
        throw new Error('An account with this email already exists.');
      }
    }

    if (phoneNormalized) {
      const existingPhone = await prisma.user.findUnique({
        where: { phone: phoneNormalized },
      });
      if (existingPhone) {
        throw new Error('An account with this phone number already exists.');
      }
    }

    // Generate unique username automatically if user didn't provide one
    let finalUsername = requestedUsername;
    if (!finalUsername) {
      for (let i = 0; i < 5; i++) {
        const candidate = buildUsernameSeed(dto.display_name, emailNormalized, phoneNormalized);
        const clash = await prisma.user.findUnique({ where: { username: candidate } });
        if (!clash) {
          finalUsername = candidate;
          break;
        }
      }
    }

    // Age validation if date_of_birth provided
    let dob: Date | undefined;
    if (dto.date_of_birth) {
      dob = new Date(dto.date_of_birth);
      const ageDiffMs = Date.now() - dob.getTime();
      const ageDate = new Date(ageDiffMs);
      const age = Math.abs(ageDate.getUTCFullYear() - 1970);

      if (dto.role === 'CREATOR' && age < 18) {
        throw new Error('Monetized Creator accounts require legal adult age (18+).');
      }
    }

    const password_hash = await hashPassword(dto.password);
    const assignedRole = dto.role === 'CREATOR' ? 'CREATOR' : 'USER';

    // Execute atomic user creation + wallet setup
    const user = await prisma.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: {
          username: finalUsername,
          display_name: dto.display_name.trim(),
          email: emailNormalized || null,
          phone: phoneNormalized || null,
          password_hash,
          role: assignedRole,
          country_code: (dto.country_code || 'US').toUpperCase(),
          preferred_language: dto.preferred_language || 'en',
          date_of_birth: dob,
          account_status: 'ACTIVE',
        },
      });

      // Welcome bonus: 50 coins for newly registered accounts
      await tx.coinWallet.create({
        data: {
          user_id: createdUser.id,
          available_coins: 50,
          reserved_coins: 0,
        },
      });

      // Record welcome bonus transaction
      await tx.walletTransaction.create({
        data: {
          idempotency_key: `welcome_bonus_${createdUser.id}`,
          transaction_type: 'DAILY_REWARD',
          user_id: createdUser.id,
          coin_amount: 50,
          gross_amount: 0.0,
          currency: 'USD',
          status: 'COMPLETED',
          reference_type: 'REWARD',
          reference_id: 'welcome_bonus',
        },
      });

      // If registered as creator, initialize profile, wallet, and rates
      if (assignedRole === 'CREATOR') {
        await tx.creatorProfile.create({
          data: {
            user_id: createdUser.id,
            creator_status: 'PENDING',
            verification_status: 'UNVERIFIED',
            monetization_enabled: false,
          },
        });

        await tx.creatorRate.create({
          data: {
            creator_id: createdUser.id,
            video_coins_per_minute: 60,
            message_coins: 5,
          },
        });

        await tx.creatorWallet.create({
          data: {
            creator_id: createdUser.id,
            pending_amount: 0.0,
            available_amount: 0.0,
            reserved_amount: 0.0,
            withdrawn_amount: 0.0,
            currency: 'PKR',
          },
        });
      }

      return createdUser;
    });

    const tokenPayload = { userId: user.id, role: user.role, email: user.email };
    const accessToken = generateAccessToken(tokenPayload);
    const refreshToken = generateRefreshToken(tokenPayload);

    // Save hashed refresh token
    const tokenHash = hashToken(refreshToken);
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    await prisma.refreshToken.create({
      data: {
        user_id: user.id,
        token_hash: tokenHash,
        expires_at: expiresAt,
      },
    });

    const fullUser = await prisma.user.findUnique({
      where: { id: user.id },
      include: {
        coin_wallet: true,
        creator_profile: true,
        creator_wallet: true,
      },
    });

    return {
      user: {
        id: user.id,
        username: user.username,
        display_name: user.display_name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        country_code: user.country_code,
        preferred_language: user.preferred_language,
        avatar_url: user.avatar_url,
        coin_wallet: fullUser?.coin_wallet || null,
        creator_profile: fullUser?.creator_profile || null,
        creator_wallet: fullUser?.creator_wallet || null,
      },
      tokens: {
        accessToken,
        refreshToken,
      },
    };
  }

  static async login(dto: LoginDTO) {
    const rawIdentifier = dto.email_or_phone.trim();
    const cleanedHandle = rawIdentifier.replace(/^@+/, '').toLowerCase();
    const isEmail = rawIdentifier.includes('@') && !rawIdentifier.startsWith('@');

    const user = await prisma.user.findFirst({
      where: isEmail
        ? { email: rawIdentifier.toLowerCase() }
        : {
            OR: [
              { username: cleanedHandle },
              { phone: rawIdentifier },
              { email: rawIdentifier.toLowerCase() },
            ],
          },
      include: {
        coin_wallet: true,
        creator_profile: true,
        creator_wallet: true,
      },
    });

    if (!user) {
      throw new Error('Invalid credentials. Account not found.');
    }

    if (user.account_status !== 'ACTIVE') {
      throw new Error(`Account is ${user.account_status.toLowerCase()}. Access denied.`);
    }

    const isValidPassword = await comparePassword(dto.password, user.password_hash);
    if (!isValidPassword) {
      throw new Error('Invalid email or password.');
    }

    const tokenPayload = { userId: user.id, role: user.role, email: user.email };
    const accessToken = generateAccessToken(tokenPayload);
    const refreshToken = generateRefreshToken(tokenPayload);

    // Store refresh token
    const tokenHash = hashToken(refreshToken);
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    await prisma.refreshToken.create({
      data: {
        user_id: user.id,
        token_hash: tokenHash,
        expires_at: expiresAt,
      },
    });

    return {
      user: {
        id: user.id,
        username: user.username,
        display_name: user.display_name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        country_code: user.country_code,
        preferred_language: user.preferred_language,
        avatar_url: user.avatar_url,
        bio: user.bio,
        coin_wallet: user.coin_wallet,
        creator_profile: user.creator_profile,
        creator_wallet: user.creator_wallet,
      },
      tokens: {
        accessToken,
        refreshToken,
      },
    };
  }

  static async refresh(refreshToken: string) {
    let decoded;
    try {
      decoded = verifyRefreshToken(refreshToken);
    } catch {
      throw new Error('Invalid or expired refresh token.');
    }

    const tokenHash = hashToken(refreshToken);
    const storedToken = await prisma.refreshToken.findUnique({
      where: { token_hash: tokenHash },
      include: { user: true },
    });

    if (!storedToken || storedToken.revoked || storedToken.expires_at < new Date()) {
      throw new Error('Refresh token is invalid, revoked, or expired.');
    }

    // Revoke old refresh token (Token Rotation!)
    await prisma.refreshToken.update({
      where: { id: storedToken.id },
      data: { revoked: true },
    });

    // Generate new pair
    const tokenPayload = {
      userId: storedToken.user.id,
      role: storedToken.user.role,
      email: storedToken.user.email,
    };
    const newAccessToken = generateAccessToken(tokenPayload);
    const newRefreshToken = generateRefreshToken(tokenPayload);

    const newHash = hashToken(newRefreshToken);
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    await prisma.refreshToken.create({
      data: {
        user_id: storedToken.user.id,
        token_hash: newHash,
        expires_at: expiresAt,
      },
    });

    return {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
    };
  }

  static async logout(refreshToken?: string) {
    if (refreshToken) {
      const tokenHash = hashToken(refreshToken);
      await prisma.refreshToken.updateMany({
        where: { token_hash: tokenHash },
        data: { revoked: true },
      });
    }
    return { success: true };
  }

  static async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new Error('User not found.');
    }

    const isValid = await comparePassword(currentPassword, user.password_hash);
    if (!isValid) {
      throw new Error('Current password is incorrect.');
    }

    const newHash = await hashPassword(newPassword);
    await prisma.user.update({
      where: { id: userId },
      data: { password_hash: newHash },
    });

    return { success: true, message: 'Password updated successfully.' };
  }

  static async getMe(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        coin_wallet: true,
        creator_profile: true,
        creator_rate: true,
        creator_wallet: true,
        payout_accounts: {
          orderBy: [{ is_default: 'desc' }, { created_at: 'desc' }],
        },
      },
    });

    if (!user) {
      throw new Error('User not found.');
    }

    const { password_hash: _pw, ...safeUser } = user;
    return safeUser;
  }
}
