// Shared DTOs and types used across the API

export interface HealthResponse {
  status: 'ok' | 'error';
  timestamp: string;
  uptime: number;
  /** File storage (MinIO): `down` while uploads and file links fail with 503. */
  storage: 'up' | 'down';
}
