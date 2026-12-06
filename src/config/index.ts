import dotenv from 'dotenv';
dotenv.config();

export const config = {
  port: parseInt(process.env.PORT || '5000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET || 'connectlive_access_jwt_secret_key_production_grade_32char',
    refreshSecret: process.env.JWT_REFRESH_SECRET || 'connectlive_refresh_jwt_secret_key_production_grade_32char',
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '7d',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '30d',
  },
  platform: {
    defaultCommissionPercent: parseFloat(process.env.DEFAULT_COMMISSION_PERCENT || '20'),
    defaultFreeCallSeconds: parseInt(process.env.DEFAULT_FREE_CALL_SECONDS || '15', 10),
    defaultMinWithdrawalPKR: parseFloat(process.env.DEFAULT_MIN_WITHDRAWAL_PKR || '1000'),
    defaultMinWithdrawalUSD: parseFloat(process.env.DEFAULT_MIN_WITHDRAWAL_USD || '10'),
    defaultCurrency: process.env.DEFAULT_CURRENCY || 'PKR',
    minCallRateCoins: 10,
    maxCallRateCoins: 1000,
    minMessageRateCoins: 1,
    maxMessageRateCoins: 100,
  },
  webhook: {
    secret: process.env.WEBHOOK_SECRET || 'connectlive_sandbox_webhook_signature_secret_key',
  },
  corsOrigin: process.env.CORS_ORIGIN || '*',
};
