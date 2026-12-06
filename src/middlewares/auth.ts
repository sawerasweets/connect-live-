import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken, TokenPayload } from '../utils/jwt';
import prisma from '../lib/prisma';

export interface AuthenticatedRequest extends Request {
  user?: TokenPayload & {
    id: string;
    account_status: string;
  };
}

export async function authenticate(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      success: false,
      error: 'Authentication required. Missing or malformed Bearer token.',
    });
    return;
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = verifyAccessToken(token);

    // Verify user exists and is active in database
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: { id: true, role: true, account_status: true, email: true },
    });

    if (!user) {
      res.status(401).json({
        success: false,
        error: 'User account not found or has been removed.',
      });
      return;
    }

    if (user.account_status !== 'ACTIVE') {
      res.status(403).json({
        success: false,
        error: `Account is ${user.account_status.toLowerCase()}. Access restricted.`,
      });
      return;
    }

    req.user = {
      id: user.id,
      userId: user.id,
      role: user.role,
      email: user.email,
      account_status: user.account_status,
    };

    next();
  } catch (error) {
    res.status(401).json({
      success: false,
      error: 'Invalid or expired access token.',
    });
  }
}

export function requireRole(allowedRoles: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ success: false, error: 'Unauthorized.' });
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        success: false,
        error: `Access denied. Requires one of roles: [${allowedRoles.join(', ')}]`,
      });
      return;
    }

    next();
  };
}

export async function requireMonetizedCreator(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!req.user) {
    res.status(401).json({ success: false, error: 'Unauthorized.' });
    return;
  }

  if (req.user.role !== 'CREATOR' && req.user.role !== 'ADMIN') {
    res.status(403).json({
      success: false,
      error: 'Creator account required.',
    });
    return;
  }

  const creatorProfile = await prisma.creatorProfile.findUnique({
    where: { user_id: req.user.id },
  });

  if (!creatorProfile || !creatorProfile.monetization_enabled || creatorProfile.creator_status !== 'APPROVED') {
    res.status(403).json({
      success: false,
      error: 'Creator monetization is not currently approved or enabled.',
    });
    return;
  }

  next();
}
