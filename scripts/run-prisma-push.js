const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');

function resolveDatabaseUrl() {
  const existing = process.env.DATABASE_URL;
  if (existing && existing !== 'file:./dev.db' && !existing.startsWith('file:./prisma/')) {
    return existing;
  }

  if (process.platform === 'linux') {
    const dirs = [
      process.env.HOME && path.join(process.env.HOME, '.connectlive-data'),
      os.homedir() && path.join(os.homedir(), '.connectlive-data'),
    ].filter(Boolean);

    for (const dir of dirs) {
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.accessSync(dir, fs.constants.W_OK);
        return `file:${path.join(dir, 'connectlive.db')}`;
      } catch (_) {}
    }
  }

  return existing || 'file:./dev.db';
}

const dbUrl = resolveDatabaseUrl();
console.log(`[DB Setup] Using database target: ${dbUrl.startsWith('file:/') ? 'persistent-home-sqlite' : 'local-sqlite'}`);
execSync('npx prisma db push --accept-data-loss', {
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: dbUrl },
});
