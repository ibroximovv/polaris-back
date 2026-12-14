#!/usr/bin/env node
/**
 * Payme pending orders: signs in as an admin and leaves COUNT (default 3) orders in the PENDING
 * status, each for its own hidden test course with its own price (2000, 3000, 4000 so'm by
 * default). The API keeps one unpaid order per user and course, so every order needs a separate
 * course. A course the user already paid for (409) is skipped and the next price is tried.
 * Prints each order id, the amount in tiyin and the Payme checkout URL.
 *
 * Usage:
 *   ADMIN_PHONE=+998901234567 node scripts/payme-pending-orders.mjs
 *
 * Env:
 *   API_URL         default https://back.polarisguide.uz/api/v1
 *   ADMIN_PHONE     admin phone (asked if missing, unless ACCESS_TOKEN is set)
 *   ADMIN_PASSWORD  admin password (asked without echo if missing)
 *   ACCESS_TOKEN    use this admin token instead of signing in
 *   COUNT           how many PENDING orders to leave, default 3
 *   PRICE_START     price of the first test course in so'm, default 2000
 *   PRICE_STEP      price step between the test courses in so'm, default 1000
 *   USER_ID         open the orders for this user (default: the admin)
 *   CHECKOUT_LANG   checkout page language: uz | ru | en, default uz
 *
 * Needs Node 18+ (global fetch). No dependencies.
 */
import { createInterface } from 'node:readline';

const API_URL = (process.env.API_URL || 'https://back.polarisguide.uz/api/v1').replace(/\/+$/, '');
const COUNT = Number(process.env.COUNT || 3);
const PRICE_START = Number(process.env.PRICE_START || 2000);
const PRICE_STEP = Number(process.env.PRICE_STEP || 1000);
const MAX_SKIPS = 10;
const LANG = ['uz', 'ru', 'en'].includes(process.env.CHECKOUT_LANG) ? process.env.CHECKOUT_LANG : 'uz';

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  console.log('Usage: ADMIN_PHONE=+998... node scripts/payme-pending-orders.mjs');
  console.log('Env: API_URL, ADMIN_PHONE, ADMIN_PASSWORD, ACCESS_TOKEN, COUNT, PRICE_START, PRICE_STEP, USER_ID, CHECKOUT_LANG');
  process.exit(0);
}

if (!Number.isInteger(COUNT) || COUNT <= 0) fail(`COUNT must be a positive integer, got "${process.env.COUNT}"`);
if (!Number.isFinite(PRICE_START) || PRICE_START <= 0) fail(`PRICE_START must be a positive number, got "${process.env.PRICE_START}"`);
if (!Number.isFinite(PRICE_STEP) || PRICE_STEP <= 0) fail(`PRICE_STEP must be a positive number, got "${process.env.PRICE_STEP}"`);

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

/** The same hidden test course as scripts/payme-test-checkout.mjs uses for this price. */
async function getTestCourse(token, testCourses, price) {
  const slug = `payme-test-${price}`;
  const existing = testCourses.find((c) => c.slug === slug);
  if (existing) return { course: existing, created: false };

  const res = await api('POST', '/courses', {
    token,
    body: {
      title: `Payme test (${price} so'm)`,
      slug,
      description: 'Hidden course for Payme sandbox and moderation tests. Do not publish.',
      price,
      is_published: false,
    },
  });
  if (!res.ok) fail(`Could not create the test course "${slug}". ${errorText(res)}`);
  return { course: res.data, created: true };
}

async function main() {
  console.log(`API: ${API_URL}`);
  const token = await getToken();
  console.log('✔ Signed in');

  const list = await api('GET', `/courses?search=${encodeURIComponent('Payme test')}&limit=100`, { token });
  if (!list.ok) fail(`Could not list courses. ${errorText(list)}`);
  const testCourses = list.data?.data || [];

  const orders = [];
  let skipped = 0;
  for (let i = 0; orders.length < COUNT; i++) {
    const price = PRICE_START + i * PRICE_STEP;
    const { course, created } = await getTestCourse(token, testCourses, price);
    if (Number(course.price) <= 0) fail(`Course "${course.slug}" has price 0; Payme needs a paid course`);

    const res = await api('POST', '/payments/orders', {
      token,
      body: {
        course_id: course.id,
        ...(process.env.USER_ID ? { user_id: process.env.USER_ID } : {}),
        lang: LANG,
      },
    });

    if (res.status === 409) {
      skipped++;
      console.log(`… ${price} so'm: skipped (${errorText(res)})`);
      if (skipped > MAX_SKIPS) fail(`Skipped ${skipped} courses in a row; pass another USER_ID or PRICE_START`);
      continue;
    }
    if (!res.ok) {
      const hint = res.status === 400 ? '\n  Check PAYME_MERCHANT_ID / PAYME_KEY on the server (online payment may be off).' : '';
      fail(`Could not create the order for ${price} so'm. ${errorText(res)}${hint}`);
    }

    const { order, checkout_url: checkoutUrl, payme } = res.data;
    if (order.status !== 'PENDING') fail(`Order ${order.id} came back as ${order.status}, expected PENDING`);
    orders.push({ order, checkoutUrl, payme });
    console.log(`✔ ${price} so'm: order ${order.id} (course ${created ? 'created' : 'found'})`);
  }

  console.log(`\n${orders.length} PENDING orders:\n`);
  orders.forEach(({ order, checkoutUrl, payme }, index) => {
    console.log(`#${index + 1}`);
    console.log(`  order id      : ${order.id}`);
    console.log(`  status        : ${order.status}`);
    console.log(`  amount        : ${order.amount} so'm (${payme.amount} tiyin)`);
    console.log(`  payme account : ${JSON.stringify(payme.account)}`);
    console.log(`  checkout url  : ${checkoutUrl}\n`);
  });
}

main().catch((err) => fail(err.stack || String(err)));
