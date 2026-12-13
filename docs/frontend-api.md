# Frontend uchun API qo'llanma

Bu hujjat o'quvchi sayti va admin panel qiladigan frontendchilar uchun. Har bir bo'limda endpoint, so'rov va javob namunasi hamda tayyor kod bor.
Barcha maydonlar va type'lar `packages/types` da ham bor (`@nestjs-template/types`), ularni frontend'ga ko'chirib ishlatish mumkin.

Mundarija:

1. [Umumiy qoidalar](#1-umumiy-qoidalar)
2. [Avtorizatsiya](#2-avtorizatsiya)
3. [Ochiq sahifalar (kirishsiz)](#3-ochiq-sahifalar-kirishsiz)
4. [Kurs, modul, dars](#4-kurs-modul-dars)
5. [Video pleyer: HLS va progress](#5-video-pleyer-hls-va-progress)
6. [Real-time (socket.io)](#6-real-time-socketio)
7. [Testlar](#7-testlar)
8. [Fayl yuklash](#8-fayl-yuklash)
9. [Amaliy vazifa (video topshiriq)](#9-amaliy-vazifa-video-topshiriq)
10. [Sertifikat](#10-sertifikat)
11. [Bildirishnomalar va push](#11-bildirishnomalar-va-push)
12. [Admin panel](#12-admin-panel)
13. [Xato kodlari jadvali](#13-xato-kodlari-jadvali)

---

## 1. Umumiy qoidalar

| | |
| - | - |
| Base URL | `https://back.polarisguide.uz/api/v1` (lokal: `http://localhost:3000/api/v1`) |
| Swagger (faqat dev) | `http://localhost:3000/api/docs` |
| Format | JSON, maydon nomlari **snake_case** (`full_name`, `created_at`) |
| Sana | ISO 8601 UTC: `"2026-12-01T09:30:00.000Z"` |
| ID | UUID: `"7f1c2b4e-1d2a-4c3b-9a8e-0f1e2d3c4b5a"` |
| Telefon | `+998901234567` (bo'shliq, chiziqcha va qavslar serverda olib tashlanadi) |
| Avtorizatsiya | `Authorization: Bearer <access_token>` header |

### Ro'yxat (pagination)

Ro'yxat qaytaradigan endpoint'lar bir xil query parametrlarini qabul qiladi:

| Parametr | Default | Izoh |
| -------- | ------- | ---- |
| `page` | 1 | sahifa raqami |
| `limit` | 20 | 1..100 |
| `sort_by` | `created_at` | endpoint'ga qarab ruxsat etilgan maydonlar |
| `sort_order` | `desc` | `asc` yoki `desc` |
| `search` | | erkin matn bo'yicha qidiruv |

```http
GET /courses/public?page=1&limit=10&sort_by=title&sort_order=asc
```

```json
{
  "data": [ { "id": "...", "title": "Gid tayyorlash kursi" } ],
  "meta": { "page": 1, "limit": 10, "total": 1, "total_pages": 1, "has_next": false, "has_prev": false }
}
```

### Xato javobi

Har qanday xato bir xil shaklda keladi:

```json
{
  "status_code": 400,
  "error": "Bad Request",
  "message": ["phone must be a valid international phone number, e.g. +998901234567"],
  "path": "/api/v1/auth/register",
  "timestamp": "2026-12-01T09:30:00.000Z"
}
```

`message` validatsiya xatolarida **massiv**, boshqa hollarda **matn**. Xabarlar inglizcha, ularni foydalanuvchiga o'zbekchaga o'girib ko'rsatish frontend vazifasi.
Kodlar ro'yxati: [13-bo'lim](#13-xato-kodlari-jadvali).

### Rollar

| Rol | Kim |
| --- | --- |
| `USER` | o'quvchi |
| `ADMIN` | admin panel xodimi |
| `SUPER_ADMIN` | admin + xodimlarni boshqarish va audit log |

`GET /users/me` dagi `role` bo'yicha admin panel menyusi ko'rsatiladi. Ruxsat yo'q route `403` qaytaradi.

---

## 2. Avtorizatsiya

Kirish telefon va parol bilan. Ikki token beriladi:

- `access_token`: har so'rovda yuboriladi, 15 daqiqa amal qiladi (`expires_in`, soniyada);
- `refresh_token`: yangi juftlik olish uchun, 30 kun amal qiladi.

Refresh token **bir martalik** (rotation): `/auth/refresh` dan keyin eskisi ishlamaydi, yangisini saqlang.

### Ro'yxatdan o'tish

```http
POST /auth/register
Content-Type: application/json

{ "full_name": "Aziz Karimov", "phone": "+998 90 123-45-67", "email": "aziz@example.com", "password": "Secret123" }
```

`email` ixtiyoriy. Parol 8..128 belgi. Javob `201` (login javobi bilan bir xil):

```json
{
  "user": {
    "id": "7f1c2b4e-1d2a-4c3b-9a8e-0f1e2d3c4b5a",
    "full_name": "Aziz Karimov",
    "phone": "+998901234567",
    "email": "aziz@example.com",
    "role": "USER",
    "is_active": true,
    "last_login_at": "2026-12-01T09:30:00.000Z",
    "phone_verified_at": null,
    "created_at": "2026-12-01T09:30:00.000Z",
    "updated_at": "2026-12-01T09:30:00.000Z"
  },
  "tokens": {
    "access_token": "eyJhbGciOi...",
    "refresh_token": "eyJhbGciOi...",
    "token_type": "Bearer",
    "expires_in": 900,
    "refresh_expires_in": 2592000
  }
}
```

Xatolar: `409` (telefon yoki email band), `400` (validatsiya).

### Kirish, yangilash, chiqish

| So'rov | Body | Javob |
| ------ | ---- | ----- |
| `POST /auth/login` | `{ "phone", "password" }` | `200` yuqoridagi kabi. `401` noto'g'ri parol, `403` bloklangan |
| `POST /auth/refresh` | `{ "refresh_token" }` | `200 { access_token, refresh_token, ... }`, `401` token yaroqsiz |
| `POST /auth/logout` | (token bilan) | `204` |
| `GET /users/me` | (token bilan) | `200 User` |

> **Rate limit.** `/auth/*` route'lariga bir IP'dan minutiga 10 tadan ortiq so'rov yuborilsa, server `429` qaytaradi.

### Tayyor API client (axios, token avtomatik yangilanadi)

```ts
import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';

export const api = axios.create({ baseURL: import.meta.env.VITE_API_URL }); // https://back.polarisguide.uz/api/v1

const tokens = {
  get access() { return localStorage.getItem('access_token'); },
  get refresh() { return localStorage.getItem('refresh_token'); },
  save(t: { access_token: string; refresh_token: string }) {
    localStorage.setItem('access_token', t.access_token);
    localStorage.setItem('refresh_token', t.refresh_token);
  },
  clear() { localStorage.removeItem('access_token'); localStorage.removeItem('refresh_token'); },
};

api.interceptors.request.use((config) => {
  if (tokens.access) config.headers.Authorization = `Bearer ${tokens.access}`;
  return config;
});

// Bir vaqtda bir nechta so'rov 401 olsa ham refresh bitta marta chaqiriladi.
let refreshing: Promise<string> | null = null;

api.interceptors.response.use(undefined, async (error: AxiosError) => {
  const original = error.config as InternalAxiosRequestConfig & { _retry?: boolean };
  const isAuthRoute = original?.url?.startsWith('/auth/');
  if (error.response?.status !== 401 || original._retry || isAuthRoute || !tokens.refresh) throw error;

  original._retry = true;
  refreshing ??= axios
    .post(`${api.defaults.baseURL}/auth/refresh`, { refresh_token: tokens.refresh })
    .then(({ data }) => { tokens.save(data); return data.access_token as string; })
    .catch((e) => { tokens.clear(); window.location.href = '/login'; throw e; })
    .finally(() => { refreshing = null; });

  original.headers.Authorization = `Bearer ${await refreshing}`;
  return api(original);
});

export async function login(phone: string, password: string) {
  const { data } = await api.post('/auth/login', { phone, password });
  tokens.save(data.tokens);
  return data.user;
}
```

### Parolni tiklash (SMS kod)

1. Kod so'rash:

```http
POST /auth/password/forgot
{ "phone": "+998901234567" }
```

```json
{ "expires_in": 300, "resend_in": 60 }
```

Server ro'yxatda yo'q raqamga ham shu javobni qaytaradi (xavfsizlik uchun). `resend_in` soniya o'tguncha "Qayta yuborish" tugmasi o'chiq turadi.
Ertaroq so'ralsa `429` keladi: `"Please wait 42 seconds before requesting a new code"`.

2. Yangi parol:

```http
POST /auth/password/reset
{ "phone": "+998901234567", "code": "123456", "new_password": "NewSecret123" }
```

Javob `204`. Keyin foydalanuvchi yangi parol bilan kiradi (eski sessiyalar bekor bo'ladi). `400 Invalid or expired code`: kod noto'g'ri yoki muddati o'tgan. 5 marta noto'g'ri kiritilsa, kod ishlamay qoladi.

> **Test muhitida** (`SMS_PROVIDER=log`) javobda `"debug_code": "123456"` ham keladi, SMS kerak emas. Production'da bu maydon bo'lmaydi.

---

## 3. Ochiq sahifalar (kirishsiz)

Bu endpoint'lar uchun token kerak emas: bosh sahifa, kurs haqida, FAQ, aloqa.

### Kurslar ro'yxati va kurs sahifasi

```http
GET /courses/public
GET /courses/public/gid-tayyorlash        ← slug yoki id
```

```json
{
  "id": "c0a8...",
  "slug": "gid-tayyorlash",
  "title": "Gid tayyorlash kursi",
  "subtitle": "8 modul, amaliy vazifalar va sertifikat",
  "description": "Kurs haqida batafsil...",
  "cover_url": "https://media.polaris.uz/uploads/2026/12/cover.jpg?X-Amz-...",
  "cover": { "upload_id": "5e6f...", "file_name": "cover.jpg", "mime_type": "image/jpeg", "size": 120400, "url": "https://media.polaris.uz/uploads/2026/12/cover.jpg?X-Amz-...", "url_expires_at": "..." },
  "learning_outcomes": ["Shahar bo'ylab ekskursiya o'tkazish", "Turistlar bilan ingliz tilida muloqot"],
  "test_weight": 70,
  "certificate_min_score": 60,
  "is_published": true,
  "modules_count": 8,
  "lessons_count": 36,
  "total_video_seconds": 54000,
  "modules": [
    {
      "id": "m1...",
      "title": "1-modul. Kirish",
      "description": null,
      "position": 0,
      "lessons_count": 4,
      "has_test": true,
      "lessons": [
        { "id": "l1...", "title": "Gid kim?", "position": 0, "has_video": true, "video_duration": 600, "has_test": false }
      ]
    }
  ],
  "created_at": "...",
  "updated_at": "..."
}
```

Kurs narxi va bo'lib to'lash shartlari to'lov bloki bilan qo'shiladi.

### FAQ va statik sahifalar

```http
GET /faqs                 → [{ id, question, answer (markdown), position, is_published, ... }]
GET /pages                → [{ id, slug, title, meta_title, meta_description, is_published, updated_at }]  (menyu va sitemap uchun)
GET /pages/contacts       → { ...yuqoridagi, content (markdown), created_at }
```

Kelishilgan slug'lar: `contacts` (aloqa), `certificate` (sertifikatni olish manzili va ish vaqti), `about`. Topilmasa `404`.
`content` va `answer` **markdown**: masalan `react-markdown` bilan ko'rsating. SEO uchun `meta_title ?? title` va `meta_description` ni ishlating.

---

## 4. Kurs, modul, dars

Token bilan. O'quvchi faqat e'lon qilingan (`is_published`) kurslarni ko'radi.

### "Mening kursim" sahifasi

Ikki so'rov kerak: tuzilma va progress.

```http
GET /courses/{courseId}                 → kurs + modullar + darslar ro'yxati (CourseDetail)
GET /progress/courses/{courseId}        → har bir dars va modulning holati (CourseProgress)
```

`GET /progress/courses/{courseId}` javobidan parcha:

```json
{
  "course_id": "c0a8...",
  "percent": 25,
  "total_lessons": 36,
  "completed_lessons": 9,
  "total_modules": 8,
  "completed_modules": 2,
  "earned_points": 140,
  "total_points": 800,
  "current_lesson_id": "l10...",
  "current_test_id": null,
  "modules": [
    {
      "module_id": "m1...",
      "title": "1-modul. Kirish",
      "percent": 100,
      "completed": true,
      "lessons": [
        { "lesson_id": "l1...", "title": "Gid kim?", "status": "completed", "watched_percent": 100, "last_position": 598, "test_passed": false }
      ],
      "test": { "test_id": "t1...", "status": "completed", "best_test_percent": 85, "test_passed": true, "test_points": 100, "earned_points": 85 }
    }
  ]
}
```

Dars holatlari (`status`):

| Qiymat | Ko'rinishi |
| ------ | ---------- |
| `locked` | qulf belgisi, bosib bo'lmaydi |
| `available` | ochiq, hali boshlanmagan |
| `in_progress` | boshlangan |
| `completed` | ✓ |

"Davom ettirish" tugmasi `current_lesson_id` (yoki modul testi bo'lsa `current_test_id`) ga olib boradi.

Ochilish tartibi: darslar ketma-ket ochiladi → modulning barcha darslari tugagach modul testi ochiladi → test topshirilgach keyingi modul ochiladi.
Batafsil: [learning-flow.md](learning-flow.md).

### Dars sahifasi

```http
GET /lessons/{lessonId}
```

```json
{
  "id": "l1...",
  "module_id": "m1...",
  "title": "Gid kim?",
  "description": "Qisqa tavsif",
  "content": "## Qo'llanma\nMarkdown matn...",
  "position": 0,
  "video": {
    "id": "v1...",
    "source": "UPLOAD",
    "title": "Kirish",
    "duration": 600,
    "url": "https://media.polaris.uz/polaris/uploads/2026/12/a1b2.mp4?X-Amz-Signature=...",
    "url_expires_at": "2026-12-01T12:30:00.000Z",
    "hls_status": "READY",
    "hls_url": "/api/v1/lessons/l1.../video/hls.m3u8"
  },
  "materials": [
    { "id": "mt1...", "type": "FILE", "title": "Konspekt", "file_name": "konspekt.pdf", "mime_type": "application/pdf", "size": 524288, "url": "https://media...", "position": 0 },
    { "id": "mt2...", "type": "IMAGE", "title": "Xarita", "url": "https://media...", "position": 1 }
  ],
  "test": { "id": "t5...", "kind": "LESSON", "title": "Dars testi", "total_points": 100, "pass_score": 70, "max_attempts": 3, "question_count": 10 }
}
```

- Qulflangan dars `403` qaytaradi: foydalanuvchini kurs sahifasiga qaytaring.
- Kurs to'lanmagan yoki bo'lib to'lashda oy muddati o'tgan bo'lsa ham `403` (dars, video, materiallar, testlar, vazifa). Sababini `GET /payments/courses/:id/access` dagi `reason` dan oling: [payments-frontend.md](payments-frontend.md#6-darslar-yopilishi-403).
- `url` havolalar **muddatli** (`url_expires_at`, odatda 3 soat). Sahifa uzoq ochiq tursa, darsni qayta so'rab yangi havola oling.
- `FILE` materiallar asl nomi bilan yuklab olinadi, `IMAGE` brauzerda ochiladi.

---

## 5. Video pleyer: HLS va progress

### Qaysi manbani o'ynatish kerak

| `video.source` | `hls_status` | Pleyerga beriladi |
| -------------- | ------------ | ----------------- |
| `LINK` | `NONE` | `video.url` (tashqi havola) |
| `UPLOAD` | `PENDING`, `PROCESSING`, `FAILED` | `video.url` (oddiy mp4, HLS hali tayyor emas) |
| `UPLOAD` | `READY` | `video.hls_url` (hls.js orqali, token bilan) |

HLS playlist API orqali beriladi va token talab qiladi, shuning uchun hls.js'ga header qo'shiladi:

```ts
import Hls from 'hls.js';

export function attachVideo(el: HTMLVideoElement, video: LessonVideo, apiOrigin: string, accessToken: string) {
  if (video.hls_status === 'READY' && video.hls_url && Hls.isSupported()) {
    const hls = new Hls({
      xhrSetup: (xhr, url) => {
        // Token faqat API'ga yuboriladi; segmentlar MinIO'dan imzolangan havola bilan keladi.
        if (url.startsWith(apiOrigin)) xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
      },
    });
    hls.loadSource(`${apiOrigin}${video.hls_url}`); // apiOrigin = "https://back.polarisguide.uz"
    hls.attachMedia(el);
    return () => hls.destroy();
  }
  el.src = video.url ?? '';
  return () => el.removeAttribute('src');
}
```

> Safari (iOS) HLS'ni o'zi o'ynatadi, lekin header qo'sha olmaydi. iOS uchun `video.url` (mp4) ishlatish eng oddiy yo'l.
> Segment havolalari ham muddatli: pleyer uzoq turib qolsa va `403` olsa, playlistni qayta yuklang.

### Ko'rilgan vaqtni yuborish (progress)

Server videoning **aniq ko'rilgan** soniyalarini hisoblaydi: oldinga o'tkazib yuborilgan joylar hisoblanmaydi.
Pleyer har ~10 soniyada "shu oraliqni ko'rdim" deb xabar beradi. Asosiy yo'l socket orqali ([6-bo'lim](#6-real-time-socketio)), zaxira yo'l HTTP:

```http
POST /progress/lessons/{lessonId}/watch
{ "from": 120, "to": 130, "position": 130 }
```

Javob: `LessonProgress` (`watched_percent`, `video_completed`, `status` ...). Pleyer kodi namunasi:

```ts
let segmentStart = 0;

video.addEventListener('play', () => { segmentStart = video.currentTime; });
video.addEventListener('seeking', () => flush());          // sakrashdan oldingi bo'lakni yuboramiz
video.addEventListener('seeked', () => { segmentStart = video.currentTime; });
video.addEventListener('pause', () => flush());
setInterval(() => { if (!video.paused) flush(); }, 10_000);

function flush() {
  const to = Math.floor(video.currentTime);
  const from = Math.floor(segmentStart);
  if (to > from) socket.emit('progress:watch', { lesson_id: lessonId, from, to, position: to }, onAck);
  segmentStart = video.currentTime;
}

// Davom ettirish: sahifa ochilganda
const progress = await api.get(`/progress/lessons/${lessonId}`).then((r) => r.data);
video.currentTime = progress.last_position;
```

Video ko'rilgach (va dars testi bo'lsa, u ham topshirilgach) dars avtomatik yakunlanadi. Qo'lda yakunlash: `POST /progress/lessons/{lessonId}/complete`.

> `video.duration` admin tomonidan kiritilmagan bo'lsa, server HLS'ga o'girish vaqtida uni o'zi aniqlaydi. Davomiyligi yo'q video kuzatilmaydi va majburiy hisoblanmaydi.

---

## 6. Real-time (socket.io)

Bitta ulanish: namespace `/learning`, avtorizatsiya access token bilan.

```ts
import { io } from 'socket.io-client';

export const socket = io('https://back.polarisguide.uz/learning', {
  auth: (cb) => cb({ token: localStorage.getItem('access_token') }), // har qayta ulanishda yangi token
  transports: ['websocket'],
});

socket.on('connect_error', (err) => {
  if (err.message === 'Unauthorized') { /* tokenni yangilang, keyin socket.connect() */ }
});
```

Mijoz yuboradigan hodisalar ack (javob) bilan qaytadi: `{ ok: true, data }` yoki `{ ok: false, error: { status_code, message } }`.

```ts
socket.emit('progress:watch', { lesson_id, from: 0, to: 10, position: 10 }, (ack) => {
  if (!ack.ok) console.warn(ack.error.message);
});
```

| Hodisa | Yo'nalish | Ma'lumot |
| ------ | --------- | -------- |
| `progress:watch` | → server | `{ lesson_id, from, to, position? }`, ack: `LessonProgress` |
| `progress:get` | → server | `{ lesson_id }`, ack: `LessonProgress` (qayta ulanganda) |
| `progress:lesson` | ← server | `LessonProgress`: har o'zgarishda, boshqa tab/qurilmadan ham |
| `progress:video-completed` | ← server | video to'liq ko'rildi |
| `progress:lesson-completed` | ← server | dars tugadi, keyingisi ochildi ("Keyingi dars" tugmasi) |
| `progress:module-test` | ← server | modul testi natijasi |
| `progress:module-completed` | ← server | modul tugadi, keyingi modul ochildi |
| `notification:new` | ← server | yangi bildirishnoma ([11-bo'lim](#11-bildirishnomalar-va-push)) |
| `assignment:submission` | ← server | video topshiriq holati o'zgardi ([9-bo'lim](#9-amaliy-vazifa-video-topshiriq)) |
| `admin:watch-course` / `admin:unwatch-course` | → server (admin) | `{ course_id }`: kurs talabalari progressiga obuna |
| `admin:student-progress` | ← server (admin) | talaba progressi o'zgardi |

---

## 7. Testlar

Ikki xil test bor: **dars testi** (`kind: "LESSON"`, ixtiyoriy) va **modulning yakuniy testi** (`kind: "MODULE"`).
To'g'ri javoblar frontendga hech qachon yuborilmaydi, baholash serverda.

### Savollarni olish

```http
GET /tests/{testId}
```

```json
{
  "id": "t5...",
  "kind": "LESSON",
  "lesson_id": "l1...",
  "module_id": null,
  "title": "Dars testi",
  "total_points": 100,
  "max_score": 100,
  "pass_score": 70,
  "max_attempts": 3,
  "questions": [
    {
      "id": "q1...",
      "text": "Gidning asosiy vazifasi nima?",
      "points": 50,
      "position": 0,
      "multiple": false,
      "options": [
        { "id": "o1...", "text": "Ekskursiya o'tkazish", "position": 0 },
        { "id": "o2...", "text": "Chipta sotish", "position": 1 }
      ]
    }
  ]
}
```

`multiple: true` bo'lsa checkbox (bir nechta javob), aks holda radio. `pass_score` foizda.
Dars testi videoni ko'rmasdan ochilmaydi (`400 Watch the lesson video before taking the test`), modul testi esa barcha darslar tugamaguncha (`403`).

### Javoblarni yuborish

```http
POST /tests/{testId}/attempts
{
  "answers": [
    { "question_id": "q1...", "option_ids": ["o1..."] },
    { "question_id": "q2...", "option_ids": ["o5...", "o7..."] }
  ]
}
```

```json
{
  "id": "a1...",
  "test_id": "t5...",
  "score": 80,
  "max_score": 100,
  "percent": 80,
  "passed": true,
  "created_at": "...",
  "answers": [ { "question_id": "q1...", "is_correct": true, "points": 50 } ]
}
```

Natija sahifasi: `percent`, `passed`, savollar bo'yicha `is_correct`. Urinishlar tugasa `403`.

```http
GET /tests/{testId}/attempts/me     → { attempts_used, attempts_left, best_percent, passed, attempts: [...] }
GET /progress/courses/{courseId}/stats   → profil uchun barcha testlar bo'yicha statistika
```

---

## 8. Fayl yuklash

Fayllar bitta joyga yuklanadi va `upload_id` oladi. Keyin boshqa endpoint'lar faylni shu id bilan bog'laydi (dars videosi, material, topshiriq).

| Usul | Kim | Qachon |
| ---- | --- | ------ |
| `POST /uploads` (multipart) | admin | kichik fayllar (rasm, PDF) |
| `POST /uploads/presigned` + `/complete` | admin | bitta so'rovda katta fayl |
| `POST /uploads/multipart/...` | hamma | katta video, **uzilsa davom ettiriladi** (o'quvchi faqat video, 500 MB gacha) |

### Oddiy yuklash (admin)

```ts
const form = new FormData();
form.append('files', file); // bir nechta bo'lsa append'ni takrorlang
const { data } = await api.post('/uploads', form);
// data: [{ id: "up1...", file_name, mime_type, size, status: "READY", url, attached: false }]
```

### Bo'laklab yuklash (resumable)

```http
POST /uploads/multipart                      { "file_name": "tour.mp4", "mime_type": "video/mp4", "size": 157286400 }
→ 201 { "upload": { "id": "up9...", "status": "PENDING", ... }, "part_size": 10485760, "part_count": 15 }

POST /uploads/multipart/{id}/parts           { "part_numbers": [1, 2, 3] }
→ 200 [ { "part_number": 1, "url": "https://media.polaris.uz/...&partNumber=1&uploadId=...", "expires_at": "..." } ]

GET  /uploads/multipart/{id}/parts           → [ { "part_number": 1, "etag": "\"9b2c...\"", "size": 10485760 } ]   (qaysilari yuklangan)

POST /uploads/multipart/{id}/complete        { "parts": [ { "part_number": 1, "etag": "\"9b2c...\"" }, ... ] }
→ 200 { "id": "up9...", "status": "READY", "url": "...", ... }

DELETE /uploads/multipart/{id}               → 204 (bekor qilish)
```

Tayyor funksiya (progress bar va uzilgandan keyin davom ettirish bilan):

```ts
type Part = { part_number: number; etag: string };

export async function uploadResumable(file: File, onProgress: (percent: number) => void, existingId?: string) {
  // 1. Yangi yuklash yoki avval boshlanganini davom ettirish (id ni localStorage'da saqlang)
  let id = existingId;
  let partSize: number;
  let done: Part[] = [];
  if (!id) {
    const { data } = await api.post('/uploads/multipart', { file_name: file.name, mime_type: file.type, size: file.size });
    id = data.upload.id as string;
    partSize = data.part_size;
    localStorage.setItem(`upload:${file.name}:${file.size}`, JSON.stringify({ id, partSize }));
  } else {
    partSize = JSON.parse(localStorage.getItem(`upload:${file.name}:${file.size}`)!).partSize;
    done = (await api.get(`/uploads/multipart/${id}/parts`)).data
      .map((p: { part_number: number; etag: string }) => ({ part_number: p.part_number, etag: p.etag }));
  }

  const partCount = Math.ceil(file.size / partSize);
  const missing = Array.from({ length: partCount }, (_, i) => i + 1).filter((n) => !done.some((p) => p.part_number === n));

  // 2. Bo'laklarni 5 tadan yuklash
  for (let i = 0; i < missing.length; i += 5) {
    const batch = missing.slice(i, i + 5);
    const { data: urls } = await api.post(`/uploads/multipart/${id}/parts`, { part_numbers: batch });
    await Promise.all(
      urls.map(async ({ part_number, url }: { part_number: number; url: string }) => {
        const chunk = file.slice((part_number - 1) * partSize, part_number * partSize);
        const res = await fetch(url, { method: 'PUT', body: chunk }); // token YUBORILMAYDI, havola imzolangan
        if (!res.ok) throw new Error(`Part ${part_number} failed: ${res.status}`);
        done.push({ part_number, etag: res.headers.get('ETag')! });
        onProgress(Math.round((done.length / partCount) * 100));
      }),
    );
  }

  // 3. Yakunlash
  const { data: upload } = await api.post(`/uploads/multipart/${id}/complete`, { parts: done });
  localStorage.removeItem(`upload:${file.name}:${file.size}`);
  return upload; // upload.id -> topshiriqqa beriladi
}
```

Internet uzilsa, sahifani yangilagandan keyin ham shu fayl tanlansa, `existingId` bilan chaqirib davom ettiring.
`ETag` header o'qilmasa, server CORS sozlamasini tekshirish kerak ([deployment.md](deployment.md#minio-cors-brauzerdan-togridan-togri-yuklash-uchun)).

---

## 9. Amaliy vazifa (video topshiriq)

Har modulda bitta amaliy vazifa bo'lishi mumkin. U modulning barcha darslari tugagach ochiladi.
O'quvchi gid sifatidagi nutqini videoga oladi va yuklaydi, admin tekshirib ball va izoh beradi. AI tahlili keyinroq qo'shiladi.

### 1) Vazifa sahifasi

```http
GET /assignments/modules/{moduleId}
```

```json
{
  "id": "as1...",
  "module_id": "m1...",
  "title": "Registon bo'ylab 3 daqiqalik ekskursiya",
  "instructions": "## Topshiriq\nMarkdown matn...",
  "languages": ["en", "it", "fr"],
  "max_duration_seconds": 300,
  "max_attempts": 3,
  "max_points": 100,
  "attempts_used": 1,
  "attempts_left": 2,
  "best_score": null
}
```

`403`: darslar hali tugamagan. `404`: modulda vazifa yo'q. `languages` bo'sh bo'lsa, istalgan til tanlanadi (ISO kod: `en`, `it`, `fr`, `de`...).

### 2) Videoni yuklash va topshirish

```ts
const upload = await uploadResumable(file, setPercent);          // 8-bo'lim
const { data: submission } = await api.post(`/assignments/${assignmentId}/submissions`, {
  upload_id: upload.id,
  language: 'en',
});
// submission.status === "UPLOADED"
```

### 3) Holatni kuzatish

| `status` | Ma'nosi | Ko'rinishi |
| -------- | ------- | ---------- |
| `UPLOADED` | yuklandi, tekshiruv navbatda | "Yuklandi" |
| `PROCESSING` | tekshirilmoqda | "Tekshirilmoqda..." |
| `READY` | qabul qilindi, admin tekshiruvini kutmoqda | "Ko'rib chiqilmoqda" |
| `REVIEWED` | baholandi (`score`, `review_comment`, `feedback`) | ball va izohlar |
| `FAILED` | qabul qilinmadi (`error`, masalan video juda uzun). **Urinish hisoblanmaydi** | xato matni + "Qayta yuklash" |

Holat socket orqali o'zi keladi:

```ts
socket.on('assignment:submission', (submission) => {
  if (submission.id === currentId) setSubmission(submission);
});
```

Socket ulanmagan bo'lsa, har 5 soniyada `GET /assignments/submissions/{id}` bilan so'rab turing.

### 4) Natija (feedback) sahifasi

```http
GET /assignments/{assignmentId}/submissions/me     → topshiriqlar tarixi (yangisi birinchi)
GET /assignments/submissions/{id}                   → bitta topshiriq
```

```json
{
  "id": "s1...",
  "assignment_id": "as1...",
  "user": { "id": "u1...", "full_name": "Aziz Karimov", "phone": "+998901234567" },
  "language": "en",
  "status": "REVIEWED",
  "duration_seconds": 184,
  "error": null,
  "score": 82,
  "max_points": 100,
  "review_comment": "Yaxshi, lekin zamonlarga e'tibor bering",
  "reviewed_at": "...",
  "video_url": "https://media.polaris.uz/...",
  "video_url_expires_at": "...",
  "feedback": [
    {
      "id": "f1...",
      "kind": "GRAMMAR",
      "source": "STAFF",
      "start_seconds": 42.5,
      "end_seconds": 45,
      "original": "This mosque were built",
      "suggestion": "This mosque was built",
      "comment": "Birlikdagi ot bilan 'was'",
      "created_at": "..."
    }
  ],
  "created_at": "..."
}
```

Izoh bosilganda videoni o'sha joyga o'tkazing: `videoEl.currentTime = item.start_seconds`.
`kind`: `GRAMMAR` (grammatika), `VOCABULARY` (so'z tanlash), `SPEAKING` (nutq), `OTHER`. `source`: `STAFF` (admin) yoki keyinchalik `AI`.

---

## 10. Sertifikat

```http
GET /certificates/courses/{courseId}/me
```

```json
{
  "course_id": "c0a8...",
  "status": "ELIGIBLE",
  "certificate_id": "ce1...",
  "completed_modules": 8,
  "total_modules": 8,
  "test_score": 84,
  "assignment_score": 76,
  "final_score": 82,
  "test_weight": 70,
  "min_score": 60,
  "eligible_at": "...",
  "issued_at": null
}
```

| `status` | Ko'rsatiladi |
| -------- | ------------ |
| `NOT_ELIGIBLE` | "Hali emas": progress (`completed_modules/total_modules`) va ball |
| `ELIGIBLE` | "Olishga tayyor": o'quv markazi manzili va ish vaqti (`GET /pages/certificate`) |
| `ISSUED` | "Olindi", `issued_at` |

Ball qanday hisoblanadi: `final_score = test_score × test_weight% + assignment_score × (100 − test_weight)%`.
Kursda amaliy vazifa bo'lmasa, faqat test bali hisobga olinadi. Barcha modullar tugab, `final_score ≥ min_score` bo'lganda status `ELIGIBLE` ga o'tadi va o'quvchiga bildirishnoma keladi.

---

## 11. Bildirishnomalar va push

```http
GET   /notifications?unread=true&page=1     → ro'yxat (yangisi birinchi)
GET   /notifications/unread-count           → { "unread": 3 }     (qo'ng'iroqcha belgisi)
PATCH /notifications/{id}/read              → o'qilgan deb belgilash
POST  /notifications/read-all               → { "unread": 0 }
```

```json
{
  "id": "n1...",
  "type": "SUBMISSION_REVIEWED",
  "title": "Vazifa tekshirildi",
  "body": "Amaliy vazifangiz baholandi: 82/100.",
  "data": { "assignment_id": "as1...", "submission_id": "s1..." },
  "read_at": null,
  "created_at": "..."
}
```

Bosilganda qayerga o'tish kerak:

| `type` | Sahifa |
| ------ | ------ |
| `CERTIFICATE_ELIGIBLE`, `CERTIFICATE_ISSUED` | `data.course_id` sertifikat sahifasi |
| `SUBMISSION_REVIEWED`, `SUBMISSION_FAILED` | `data.submission_id` natija sahifasi |
| `SYSTEM` | admin xabari, faqat matn |

Yangi bildirishnoma socket orqali keladi: `socket.on('notification:new', (n) => { ... })`.

### Push (Firebase Cloud Messaging)

Brauzer yoki ilova FCM token oladi va uni serverga yuboradi. Server keyin push'ni o'zi jo'natadi.

```ts
import { getMessaging, getToken } from 'firebase/messaging';

const token = await getToken(getMessaging(firebaseApp), { vapidKey: import.meta.env.VITE_FCM_VAPID_KEY });
await api.post('/notifications/devices', { token, platform: 'WEB' }); // ANDROID | IOS
```

- Token login'dan keyin va FCM yangi token berganda yuboriladi.
- Logout'dan **oldin** o'chiriladi: `await api.delete('/notifications/devices', { data: { token } })`.
- Push'dagi `data` maydonida bildirishnomadagi `data` va `type` keladi.

---

## 12. Admin panel

Barcha route'lar `ADMIN` yoki `SUPER_ADMIN` tokeni bilan. "SA" belgisi: faqat `SUPER_ADMIN`.

### Dashboard va hisobotlar

```http
GET /reports/dashboard
GET /reports/students.xlsx?course_id={courseId}      ← fayl (course_id ixtiyoriy)
```

```json
{
  "students": { "total": 1250, "active_7d": 430, "new_7d": 35, "new_30d": 160, "blocked": 4, "phone_verified": 900 },
  "learning": { "courses": 1, "published_courses": 1, "lessons_completed_7d": 820, "test_attempts_7d": 610, "average_test_percent_30d": 78 },
  "assignments": { "pending_review": 12, "processing": 2, "reviewed_7d": 40 },
  "certificates": { "eligible": 18, "issued": 95 },
  "registrations_30d": [ { "date": "2026-11-02", "count": 4 }, { "date": "2026-11-03", "count": 7 } ]
}
```

Excel faylni yuklab olish (token header bilan, shuning uchun oddiy `<a href>` ishlamaydi):

```ts
const res = await api.get('/reports/students.xlsx', { params: { course_id }, responseType: 'blob' });
const name = /filename="(.+)"/.exec(res.headers['content-disposition'])?.[1] ?? 'students.xlsx';
const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(res.data), download: name });
a.click();
URL.revokeObjectURL(a.href);
```

### O'quvchilar

| So'rov | Izoh |
| ------ | ---- |
| `GET /users?search=aziz&role=USER&is_active=true&phone_verified=false` | qidiruv (ism, telefon, email) va filtrlar; `sort_by`: `created_at`, `full_name`, `last_login_at` |
| `GET /users/{id}` | bitta foydalanuvchi |
| `POST /users` `{ full_name, phone, password, email?, role? }` | yaratish (`ADMIN`/`SUPER_ADMIN` rolini faqat SA beradi) |
| `PATCH /users/{id}` `{ full_name?, email?, password?, is_active?, role? }` | tahrirlash. `is_active: false` = bloklash (barcha sessiyalar o'chadi). `role`: faqat SA |
| `GET /progress/courses/{courseId}/students` | kurs bo'yicha barcha o'quvchilar progressi |
| `GET /progress/courses/{courseId}/students/{userId}` | o'quvchi kartasi: progress |
| `GET /progress/courses/{courseId}/students/{userId}/stats` | o'quvchi kartasi: test natijalari |
| `GET /certificates/courses/{courseId}/students/{userId}` | o'quvchi kartasi: yakuniy ball va sertifikat holati |
| `GET /assignments/submissions?user_id={userId}` | o'quvchi kartasi: vazifalari |

Admin oddiy admin yoki super-admin hisobini tahrirlay olmaydi (`403`), o'z rolini o'zgartira olmaydi va o'zini bloklay olmaydi (`400`).

### Kontent: kurs, modul, dars

Fayllar (rasm, video, pdf...) avval `POST /uploads` orqali yuklanadi (8-bo'lim), keyin bu yerga `upload_id` bilan beriladi.

```http
POST   /courses        { title, slug?, subtitle?, description?, cover_upload_id? | cover_url?, price?, installment_months?: number[], learning_outcomes?: string[], test_weight?, certificate_min_score?, is_published? }
PATCH  /courses/{id}   { ...; cover_upload_id: yangi id = almashtirish, null = o'chirish; cover_url = havola (yuklangan muqova o'chadi) }
DELETE /courses/{id}

POST   /modules        { course_id, title, description?, image_upload_id, file_upload_ids?: string[], position? }
PATCH  /modules/{id}   { title?, description?, image_upload_id?, file_upload_ids?, position? }
DELETE /modules/{id}

POST   /lessons        { module_id, title, description?, content? (markdown), position?, video?, image_upload_ids?: string[], file_upload_ids?: string[] }
PATCH  /lessons/{id}   { title?, description?, content?, position?, video?, image_upload_ids?, file_upload_ids? }
DELETE /lessons/{id}
```

- `price`: so'mda (UZS), `0` = bepul. Payme va Click shu maydondan foydalanadi.
- `installment_months`: bo'lib to'lash uchun ruxsat etilgan oylar soni, masalan `[3, 6]` (2–24). `[]` = faqat to'liq to'lov.
- Modul: `image_upload_id` majburiy (rasm bo'lishi shart, aks holda `415`), `file_upload_ids` ixtiyoriy. Javobda `image` va `files` imzolangan havolalar bilan keladi.
- Tahrirlashda (`PATCH`) ro'yxatlar **to'liq yangi ro'yxat**: ro'yxatda qolganlar saqlanadi, chiqarib tashlanganlar fayli bilan o'chiriladi, yangilari qo'shiladi, tartib ro'yxat tartibida. Maydon yuborilmasa o'zgarmaydi, `[]` hammasini o'chiradi. Yangi `image_upload_id` eski rasmni almashtiradi.
- Tartibni sudrab o'zgartirish: har elementga `PATCH` bilan yangi `position` yuboriladi.

**Dars videosi, rasmlari va fayllari** dars bilan birga yuboriladi; `POST`/`PATCH /lessons` to'liq `LessonDetail` qaytaradi:

```http
POST /lessons
{
  "module_id": "m1...",
  "title": "Samarqand tarixi",
  "video": { "upload_id": "up1...", "title": "Kirish", "duration": 600 },   ← yoki { "url": "https://..." }
  "image_upload_ids": ["up2...", "up3..."],
  "file_upload_ids": ["up4..."]
}
```

- `video`: `upload_id` (video fayl) yoki `url` dan aniq bittasi. `PATCH` da yangi obyekt videoni almashtiradi, `"video": null` o'chiradi.
- Materiallar tartibi: avval rasmlar, keyin fayllar (har biri ro'yxat tartibida).

```http
POST   /lessons/{id}/video/hls         → 202, HLS'ga o'girishni qayta boshlash (hls_status: FAILED bo'lsa)
PUT    /lessons/{id}/materials/order   { "material_ids": ["mt2...", "mt1..."] }
PATCH  /lessons/materials/{materialId} { "title"?, "type"? }
DELETE /lessons/materials/{materialId}
```

Yuklangan video avtomatik HLS'ga o'giriladi: `hls_status` `PENDING → PROCESSING → READY`. Admin panelda holatni ko'rsating.
`duration` ni frontend `<video>` metadata'sidan olib yuboradi; yuborilmasa video kuzatilmaydi.

### Test muharriri

```http
POST /tests
{
  "lesson_id": "l1...",                   ← yoki modul testi uchun "module_id"
  "title": "Dars testi",
  "total_points": 100,
  "pass_score": 70,
  "max_attempts": 3,                      ← null = cheksiz
  "questions": [
    {
      "text": "Gidning asosiy vazifasi?",
      "points": null,                     ← null = qolgan ball savollarga teng bo'linadi
      "options": [ { "text": "Ekskursiya", "is_correct": true }, { "text": "Chipta", "is_correct": false } ]
    }
  ]
}

GET    /tests/{id}/full                      ← to'g'ri javoblar bilan (faqat admin)
PATCH  /tests/{id}                            { title?, total_points?, pass_score?, max_attempts? }
PUT    /tests/{id}/points                     { total_points?, questions: [{ question_id, points }] }
POST   /tests/{id}/questions                  { text, points?, position?, options: [...] }
PATCH  /tests/questions/{questionId}          ← options yuborilsa hammasi almashtiriladi
DELETE /tests/questions/{questionId}
DELETE /tests/{id}
GET    /tests/{id}/attempts/users/{userId}    ← o'quvchining urinishlari
```

### Amaliy vazifalar

```http
PUT    /assignments/modules/{moduleId}   { title, instructions, languages?: ["en","it"], max_duration_seconds?: 300, max_attempts?: 3, max_points?: 100 }
DELETE /assignments/{id}                 ← barcha topshiriqlar va videolar bilan o'chadi

GET    /assignments/submissions?status=READY&course_id=...&page=1    ← tekshirish navbati
GET    /assignments/submissions/{id}
PATCH  /assignments/submissions/{id}/review   { "score": 82, "comment": "Yaxshi" }    ← o'quvchiga xabar boradi
POST   /assignments/submissions/{id}/feedback { "kind": "GRAMMAR", "start_seconds": 42.5, "end_seconds": 45, "original": "...", "suggestion": "...", "comment": "..." }
PATCH  /assignments/feedback/{feedbackId}
DELETE /assignments/feedback/{feedbackId}
```

Video ustida izoh qo'shish uchun pleyerdagi joriy vaqtni oling: `start_seconds = videoEl.currentTime`.

### Sertifikatlar

```http
GET   /certificates?status=ELIGIBLE&course_id=...&search=aziz    ← loyiqlar ro'yxati
PATCH /certificates/{id}/issue    { "note": "Pasport AA1234567" }   ← "Berildi"; o'quvchiga xabar boradi
PATCH /certificates/{id}/revert                                     ← xato belgilangan bo'lsa qaytarish
POST  /certificates/courses/{courseId}/recalculate                  ← ball qoidasi o'zgargandan keyin
```

### FAQ va sahifalar

```http
GET    /faqs/all                                 ← qoralamalar bilan
POST   /faqs        { question, answer, position?, is_published? }
PATCH  /faqs/{id}
DELETE /faqs/{id}
PUT    /faqs/order  { "faq_ids": [...] }        ← barcha id'lar yangi tartibda

GET    /pages/all
GET    /pages/admin/{id}
POST   /pages       { slug, title, content?, meta_title?, meta_description?, is_published? }
PATCH  /pages/{id}
DELETE /pages/{id}
```

### Xabar yuborish, audit, tizim

```http
POST /notifications/send   { "title": "...", "body": "...", "user_ids": ["..."] }   ← user_ids bo'lmasa barcha faol o'quvchilarga
GET  /audit-logs?actor_id=...&entity=courses&from=2026-12-01T00:00:00Z     (SA)  ← kim nimani o'zgartirdi
POST /maintenance/run                                                         (SA)  ← kunlik tozalashni hozir ishga tushirish
```

Audit log yozuvi: `{ actor: { full_name, phone }, action: "PATCH /api/v1/courses/:id", entity: "courses", entity_id, changes: { ...body, parollar yashirilgan }, status_code, ip, created_at }`.

---

## 13. Xato kodlari jadvali

| Kod | Qachon | Frontend nima qiladi |
| --- | ------ | -------------------- |
| `400` | noto'g'ri ma'lumot (validatsiya), noto'g'ri SMS kod | `message` ni forma ostida ko'rsatish |
| `401` | token yo'q yoki muddati o'tgan | refresh (2-bo'lim), bo'lmasa login sahifasi |
| `403` | ruxsat yo'q, dars yoki vazifa qulflangan, kurs to'lanmagan yoki oy to'lovi kechikkan, urinishlar tugagan, hisob bloklangan | "Ruxsat yo'q" yoki qulf holati |
| `404` | topilmadi (yoki o'quvchiga ko'rinmaydi) | 404 sahifa |
| `409` | band (telefon, email, slug), fayl allaqachon bog'langan | `message` ni ko'rsatish |
| `413` | fayl juda katta | "Fayl hajmi ... MB dan oshmasin" |
| `415` | fayl turi mos emas (masalan, topshiriqqa video emas) | "Faqat video yuklang" |
| `429` | juda ko'p so'rov, SMS kodni tez-tez so'rash | biroz kutib qayta urinish |
| `503` | fayl ombori yoki SMS xizmati vaqtincha ishlamayapti | "Keyinroq urinib ko'ring" |
