import { tmpdir } from 'node:os';
import path from 'node:path';

// Tests never touch the dev database or the default Redis db.
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI ??= 'mongodb://localhost:27017/truoffers_test';
process.env.REDIS_URL ??= 'redis://localhost:6379/15';
process.env.SITE_URL ??= 'http://localhost:3000';
process.env.JWT_SECRET ??= 'test-only-jwt-secret';
// Tests sign staff tokens directly; the 2FA tests switch this back on for themselves.
process.env.ADMIN_2FA_DISABLED ??= 'true';
process.env.UPLOAD_DIR ??= path.join(tmpdir(), 'truoffers-test-uploads');
// Every listing the tests create would otherwise be looked up on Google with backend/.env's key. Set here, so
// ConfigModule keeps it; tests of the Google sync set a key of their own and stub fetch.
process.env.GOOGLE_PLACES_API_KEY = '';

if (!/truoffers_test/.test(process.env.MONGODB_URI)) {
  throw new Error(`Refusing to run tests against a non-test database: ${process.env.MONGODB_URI}`);
}
