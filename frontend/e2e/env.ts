import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Ports of the throwaway test servers (not 8000/3000, so your dev servers are never touched). */
export const API_PORT = 8100;
export const WEB_PORT = 5180;
export const API = `http://127.0.0.1:${API_PORT}/api/v1`;

/** Wiped and recreated by backend/scripts/e2e_server.py on every run. */
export const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '.data');
export const AUTH_DIR = path.join(DATA_DIR, 'auth');
