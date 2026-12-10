#!/usr/bin/env node
/**
 * Seeds the first super-admin. Idempotent: if a user with the phone exists, it becomes an
 * active SUPER_ADMIN with the given name and password; otherwise it is created.
 *
 * Usage (from the repo root, where node_modules is installed):
 *   SEED_ADMIN_PHONE=+998901234567 SEED_ADMIN_FULL_NAME="Ism Familiya" node scripts/seed-admin.mjs
 *
 * Env (real env vars win over .env):
 *   DATABASE_URL           read from the environment or .env (ENV_FILE, else the nearest .env upwards)
 *   SEED_ADMIN_PHONE       required, e.g. +998901234567
 *   SEED_ADMIN_FULL_NAME   required on create, 2-100 chars
 *   SEED_ADMIN_PASSWORD    8-128 chars; asked without echo when missing
 *   SEED_ADMIN_ROLE        SUPER_ADMIN (default) or ADMIN
 *
 * Uses the API's own runtime deps (pg, argon2), so it runs on the server without TypeScript tooling.
 * Passwords are hashed with argon2 defaults, the same as AuthService.
 */
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import argon2 from 'argon2';
import pg from 'pg';

// Same rules as RegisterDto (apps/api/src/modules/auth/dto/register.dto.ts).
const PHONE_REGEX = /^\+[1-9]\d{7,14}$/;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;
const ROLES = ['SUPER_ADMIN', 'ADMIN'];

function fail(message) {
  console.error(`\n✖ ${message}`);
  process.exit(1);
}

/** Mirrors prisma.config.ts: ENV_FILE wins, otherwise the nearest .env from the cwd upwards. */
function loadEnvFile() {
  if (process.env.ENV_FILE) {
    process.loadEnvFile(resolve(process.env.ENV_FILE));
    return;
  }
  let dir = process.cwd();
  for (;;) {
    const candidate = join(dir, '.env');
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      return;
    }
    const parent = dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}

function normalizePhone(value) {
  const digits = value.replace(/[\s\-()]/g, '');
  return digits.startsWith('+') ? digits : `+${digits}`;
}

function askHidden(question) {
  return new Promise((resolvePromise) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.output.write(question);
    // Swallow the echo of typed characters.
    rl._writeToOutput = () => undefined;
    rl.question('', (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolvePromise(answer);
    });
  });
}

/** pg does not understand Prisma's `?schema=` parameter. */
function connectionString(url) {
  const parsed = new URL(url);
  parsed.searchParams.delete('schema');
  return parsed.toString();
}

async function main() {
  loadEnvFile();

  if (!process.env.DATABASE_URL) fail('DATABASE_URL is not set (environment or .env)');
  if (!process.env.SEED_ADMIN_PHONE) fail('SEED_ADMIN_PHONE is required, e.g. +998901234567');

  const phone = normalizePhone(process.env.SEED_ADMIN_PHONE);
  if (!PHONE_REGEX.test(phone)) fail(`SEED_ADMIN_PHONE is not a valid phone: "${phone}"`);

  const fullName = process.env.SEED_ADMIN_FULL_NAME?.trim();
  if (fullName !== undefined && (fullName.length < 2 || fullName.length > 100)) {
    fail('SEED_ADMIN_FULL_NAME must be 2-100 characters');
  }

  const role = process.env.SEED_ADMIN_ROLE || 'SUPER_ADMIN';
  if (!ROLES.includes(role)) fail(`SEED_ADMIN_ROLE must be one of ${ROLES.join(', ')}`);

  const password = process.env.SEED_ADMIN_PASSWORD || (await askHidden('Admin password: '));
  if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    fail(`Password must be ${PASSWORD_MIN_LENGTH}-${PASSWORD_MAX_LENGTH} characters`);
  }

  const client = new pg.Client({ connectionString: connectionString(process.env.DATABASE_URL) });
  await client.connect();
  try {
    const hash = await argon2.hash(password);
    const existing = await client.query('SELECT id FROM users WHERE phone = $1', [phone]);

    if (existing.rowCount > 0) {
      // Signs the user out everywhere: the old refresh token no longer matches.
      await client.query(
        `UPDATE users
            SET role = $2::"UserRole", password = $3, is_active = true, refresh_token_hash = NULL,
                full_name = COALESCE($4, full_name), updated_at = NOW()
          WHERE id = $1`,
        [existing.rows[0].id, role, hash, fullName ?? null],
      );
      console.log(`✔ Updated ${phone}: role ${role}, password reset, active`);
    } else {
      if (!fullName) fail('SEED_ADMIN_FULL_NAME is required to create a new user');
      await client.query(
        `INSERT INTO users (id, full_name, phone, password, role, is_active, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5::"UserRole", true, NOW(), NOW())`,
        [randomUUID(), fullName, phone, hash, role],
      );
      console.log(`✔ Created ${role} ${phone} (${fullName})`);
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => fail(err.message || String(err)));
