import app from './app.js';
import { pool } from './db/pool.js';

const PORT = process.env.PORT || 3001;

if (process.env.NODE_ENV === 'production') {
  const required = ['DATABASE_URL', 'JWT_SECRET'];
  const missing = required.filter((name) => !process.env[name]);
  if (missing.length > 0) {
    console.error(`Missing environment variables: ${missing.join(', ')}`);
    process.exit(1);
  }
}

const server = app.listen(PORT, () => {
  console.log(`API running on port ${PORT}`);
});

process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down');
  server.close(async (serverError) => {
    if (serverError) {
      console.error('Error closing HTTP server:', serverError);
      process.exitCode = 1;
    }
    try {
      await pool.end();
    } catch (error) {
      console.error('Error closing database pool:', error);
      process.exitCode = 1;
    }
  });
});
