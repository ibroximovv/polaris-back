#!/usr/bin/env node
/**
 * Payme test checkout: signs in as an admin, finds or creates a hidden test course
 * with the given price, opens a test order (POST /payments/orders) and prints the
 * Payme checkout URL to open in a browser.
 *
 * Usage:
 *   ADMIN_PHONE=+998901234567 node scripts/payme-test-checkout.mjs
 *
 * Env:
 *   API_URL         default https://back.polarisguide.uz/api/v1
 *   ADMIN_PHONE     admin phone (asked if missing, unless ACCESS_TOKEN is set)
 *   ADMIN_PASSWORD  admin password (asked without echo if missing)
 *   ACCESS_TOKEN    use this admin token instead of signing in
 *   PRICE           course price in so'm, default 2000
 *   COURSE_ID       use this course instead of the test course
 *   USER_ID         open the order for this user (default: the admin)
 *   CHECKOUT_LANG   checkout page language: uz | ru | en, default uz
 *
 * Needs Node 18+ (global fetch). No dependencies.
 */
import { createInterface } from 'node:readline';

const API_URL = (process.env.API_URL || 'https://back.polarisguide.uz/api/v1').replace(/\/+$/, '');
const PRICE = Number(process.env.PRICE || 2000);
const TEST_SLUG = `payme-test-${PRICE}`;

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  console.log('Usage: ADMIN_PHONE=+998... node scripts/payme-test-checkout.mjs');
  console.log('Env: API_URL, ADMIN_PHONE, ADMIN_PASSWORD, ACCESS_TOKEN, PRICE, COURSE_ID, USER_ID, CHECKOUT_LANG');
  process.exit(0);
}

if (!Number.isFinite(PRICE) || PRICE <= 0) {
  fail(`PRICE must be a positive number, got "${process.env.PRICE}"`);
}

function fail(message) {
  console.error(`\n✖ ${message}`);
  process.exit(1);
}

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      // Print the question, then swallow the echoed characters.
      rl._writeToOutput = (text) => {
        if (text.includes(question)) rl.output.write(text);
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

async function api(method, path, { token, body } = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    fail(`${method} ${API_URL}${path}: ${err.cause?.message || err.message}`);
  }
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, ok: res.ok, data };
}

function errorText(res) {
  const msg = res.data && typeof res.data === 'object' ? res.data.message : res.data;
  return `HTTP ${res.status}: ${Array.isArray(msg) ? msg.join('; ') : msg}`;
}

async function getToken() {
  if (process.env.ACCESS_TOKEN) return process.env.ACCESS_TOKEN;
  const phone = process.env.ADMIN_PHONE || (await ask('Admin phone (+998...): '));
  const password = process.env.ADMIN_PASSWORD || (await ask('Password: ', { hidden: true }));
  const res = await api('POST', '/auth/login', { body: { phone, password } });
  if (!res.ok) fail(`Login failed. ${errorText(res)}`);
  const token = res.data?.tokens?.access_token;
  if (!token) fail('Login response has no tokens.access_token');
  if (!['ADMIN', 'SUPER_ADMIN'].includes(res.data?.user?.role)) {
    fail(`User role is ${res.data?.user?.role}; an ADMIN or SUPER_ADMIN account is needed`);
  }
  return token;
}

async function getCourse(token) {
  if (process.env.COURSE_ID) {
    const res = await api('GET', `/courses/${process.env.COURSE_ID}`, { token });
    if (!res.ok) fail(`Course ${process.env.COURSE_ID} not found. ${errorText(res)}`);
    return { course: res.data, created: false };
  }

  const title = `Payme test (${PRICE} so'm)`;
  const list = await api('GET', `/courses?search=${encodeURIComponent('Payme test')}&limit=100`, { token });
  if (!list.ok) fail(`Could not list courses. ${errorText(list)}`);
  const existing = (list.data?.data || []).find((c) => c.slug === TEST_SLUG);
  if (existing) return { course: existing, created: false };

  const res = await api('POST', '/courses', {
    token,
    body: {
      title,
      slug: TEST_SLUG,
      description: 'Hidden course for Payme sandbox and moderation tests. Do not publish.',
      price: PRICE,
      is_published: false,
    },
  });
  if (!res.ok) fail(`Could not create the test course. ${errorText(res)}`);
  return { course: res.data, created: true };
}

async function main() {
  console.log(`API: ${API_URL}`);
  const token = await getToken();
  console.log('✔ Signed in');

  const { course, created } = await getCourse(token);
  console.log(`✔ Course ${created ? 'created' : 'found'}: "${course.title}" (${course.id}), price ${course.price} so'm`);
  if (Number(course.price) <= 0) fail('Course price is 0; Payme needs a paid course');

  const res = await api('POST', '/payments/orders', {
    token,
    body: {
      course_id: course.id,
      ...(process.env.USER_ID ? { user_id: process.env.USER_ID } : {}),
      lang: process.env.CHECKOUT_LANG && ['uz', 'ru', 'en'].includes(process.env.CHECKOUT_LANG) ? process.env.CHECKOUT_LANG : 'uz',
    },
  });
  if (!res.ok) {
    let hint = '';
    if (res.status === 409) {
      hint =
        '\n  This user already owns the course or has a payment in progress.' +
        '\n  Pass another USER_ID, or a new course with PRICE=<other> / COURSE_ID=<id>.';
    } else if (res.status === 400) {
      hint = '\n  Check PAYME_MERCHANT_ID / PAYME_KEY on the server (online payment may be off).';
    }
    fail(`Could not create the order. ${errorText(res)}${hint}`);
  }

  const { order, checkout_url: checkoutUrl, payme } = res.data;
  console.log('✔ Order ready\n');
  console.log(`  order id      : ${order.id}`);
  console.log(`  status        : ${order.status}`);
  console.log(`  amount        : ${order.amount} so'm (${payme.amount} tiyin)`);
  console.log(`  payme account : ${JSON.stringify(payme.account)}`);
  console.log(`\n  Order status  : GET ${API_URL}/payments/orders/${order.id}`);
  console.log('\nOpen this URL in a browser to pay:\n');
  console.log(`  ${checkoutUrl}\n`);
}

main().catch((err) => fail(err.stack || String(err)));
