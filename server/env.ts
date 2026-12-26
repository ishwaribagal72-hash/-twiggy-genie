import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

export const CITY_COORDS: Record<string, { lat: number; lng: number; defaultAddress: string }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946, defaultAddress: '100 Feet Road, Indiranagar, Bengaluru 560038' },
  Mumbai: { lat: 19.076, lng: 72.8777, defaultAddress: 'Pali Hill, Bandra West, Mumbai 400050' },
  Delhi: { lat: 28.6139, lng: 77.209, defaultAddress: 'Block M, Greater Kailash II, New Delhi 110048' },
  Hyderabad: { lat: 17.385, lng: 78.4867, defaultAddress: 'Road No 36, Jubilee Hills, Hyderabad 500033' },
  Chennai: { lat: 13.0827, lng: 80.2707, defaultAddress: 'Khader Nawaz Khan Road, Nungambakkam, Chennai 600006' },
  Pune: { lat: 18.5204, lng: 73.8567, defaultAddress: 'Lane 7, Koregaon Park, Pune 411001' },
};

export const SUPPORTED_CITIES = Object.keys(CITY_COORDS);

export const config = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  dbPath: path.resolve(process.cwd(), process.env.SQLITE_DB_PATH || 'data/twiggy-genie.db'),
  dataDir: path.resolve(process.cwd(), process.env.DATA_DIR || 'data'),
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-helium',
  deliveryFeeFlat: 35,
  freeDeliveryThreshold: 499,
  taxRate: 0.05,
  highValueApprovalThreshold: 2000,
  confirmationTtlSeconds: Number(process.env.CONFIRMATION_TTL_SECONDS || 300),
  orderStepIntervalMs: Number(process.env.ORDER_STEP_INTERVAL_MS || 20000),
  corsOrigins: process.env.CORS_ORIGINS
    ? process.env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean)
    : [],
  appUrl: process.env.APP_URL || '',
};
