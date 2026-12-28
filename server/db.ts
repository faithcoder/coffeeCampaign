import mysql from 'mysql2';
import { readConfig } from './config.js';
export function openDatabase() {
  const config = readConfig();
  if (!config.databaseUrl)
    throw new Error('TEST_DATABASE_URL is required. Run npm run setup and configure local MySQL.');
  const pool = mysql.createPool({
    uri: config.databaseUrl,
    socketPath: process.env.TEST_DATABASE_SOCKET || undefined,
    connectionLimit: 5,
    timezone: 'Z',
    multipleStatements: false,
  });
  // mysql2 timezone controls JS conversion. TIMESTAMP also needs a UTC MySQL session.
  pool.on('connection', (connection) => {
    connection.query("SET SESSION time_zone = '+00:00'", (error) => {
      if (error) connection.destroy();
    });
  });
  return pool.promise();
}
