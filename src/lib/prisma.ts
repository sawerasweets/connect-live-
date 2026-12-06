import fs from 'fs';
import path from 'path';
import os from 'os';
import { PrismaClient } from '@prisma/client';

export function resolveRuntimeDatabaseUrl(): string {
  const existing = process.env.DATABASE_URL;
  if (existing && existing !== 'file:./dev.db' && !existing.startsWith('file:./prisma/')) {
    return existing;
  }

  if (process.platform === 'linux') {
    const dirs = [
      process.env.HOME && path.join(process.env.HOME, '.connectlive-data'),
      os.homedir() && path.join(os.homedir(), '.connectlive-data'),
    ].filter(Boolean) as string[];

    for (const dir of dirs) {
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.accessSync(dir, fs.constants.W_OK);
        return `file:${path.join(dir, 'connectlive.db')}`;
      } catch {
        // Fallback cleanly if folder not writable
      }
    }
  }

  return existing || 'file:./dev.db';
}

process.env.DATABASE_URL = resolveRuntimeDatabaseUrl();

declare global {
  // eslint-disable-next-line no-var
  var prismaGlobal: PrismaClient | undefined;
}

export const prisma = global.prismaGlobal || new PrismaClient({
  log: process.env.NODE_ENV === 'test' ? [] : ['warn', 'error'],
});

if (process.env.NODE_ENV !== 'production') {
  global.prismaGlobal = prisma;
}

export default prisma;
