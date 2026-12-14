# Polaris API: barcha endpoint'lar (frontend uchun ma'lumotnoma)

Holat: 2026-12-10, to'lov bloki (Payme, Click, bo'lib to'lash) bilan.

Bu fayl API'dagi **har bir** endpoint'ni bitta joyda beradi: kim chaqira oladi, nima yuboriladi, nima qaytadi, namunalar. Ekranlar bo'yicha batafsil oqimlar (HLS pleyer, resumable upload, to'lov natija sahifasi) alohida qo'llanmalarda:

- [frontend-api.md](frontend-api.md): o'qish oqimi, video, socket, testlar, vazifalar, admin panel;
- [payments-frontend.md](payments-frontend.md): to'lov ekranlari;
- [frontend-changes-payments.md](frontend-changes-payments.md): to'lov blokidagi o'zgarishlar ro'yxati;
- [learning-flow.md](learning-flow.md): darslar qanday ochilishi qoidalari.

Type'lar (`Course`, `Order`, `LessonProgress`...) `@nestjs-template/types` paketida, maydon nomlari shu hujjatdagi bilan bir xil.

## Mundarija

1. [Umumiy qoidalar](#1-umumiy-qoidalar)
2. [Auth](#2-auth-auth)
3. [Users](#3-users-users)
4. [Kurslar](#4-kurslar-courses)
5. [Modullar](#5-modullar-modules)
6. [Darslar](#6-darslar-lessons)
7. [Testlar](#7-testlar-tests)
8. [Progress](#8-progress-progress)
9. [Amaliy vazifalar](#9-amaliy-vazifalar-assignments)
10. [Fayl yuklash](#10-fayl-yuklash-uploads)
11. [To'lovlar](#11-tolovlar-payments)
12. [Sertifikatlar](#12-sertifikatlar-certificates)
13. [Bildirishnomalar](#13-bildirishnomalar-notifications)
14. [FAQ](#14-faq-faqs)
15. [Statik sahifalar](#15-statik-sahifalar-pages)
16. [Hisobotlar](#16-hisobotlar-reports)
17. [Audit log va texnik xizmat](#17-audit-log-va-texnik-xizmat)
18. [Socket.io hodisalari](#18-socketio-hodisalari-learning)
19. [Xizmat endpoint'lari](#19-xizmat-endpointlari)
20. [Xato kodlari](#20-xato-kodlari)
21. [Barcha endpoint'lar jadvali](#21-barcha-endpointlar-jadvali)

---

## 1. Umumiy qoidalar

| | |
| - | - |
| Base URL | `https://back.polarisguide.uz/api/v1` (lokal: `http://localhost:3000/api/v1`) |
| Swagger (dev) | `http://localhost:3000/api/docs` |
| Format | JSON, maydonlar **snake_case** |
| Sana | ISO 8601 UTC: `"2026-12-10T09:30:00.000Z"` |
| ID | UUID |
| Pul | so'm (UZS), oddiy son: `1500000` |
| Telefon | `+998901234567` (bo'shliq, `-`, `()` serverda olib tashlanadi) |
| Avtorizatsiya | `Authorization: Bearer <access_token>` |

Quyidagi jadvallarda **Kim** ustuni:

| Belgi | Ma'nosi |
| ----- | ------- |
| 🌐 | ochiq, token kerak emas |
| 👤 | tizimga kirgan har qanday foydalanuvchi |
| 🛠 | `ADMIN` yoki `SUPER_ADMIN` |
| 👑 | faqat `SUPER_ADMIN` |

Token **har bir** endpoint'da kerak, 🌐 bilan belgilanganlaridan tashqari.

### Pagination

Ro'yxat qaytaradigan endpoint'lar (jadvalda "sahifali") shu query'larni oladi:

| Parametr | Default | Izoh |
| -------- | ------- | ---- |
| `page` | `1` | 1 dan boshlab |
| `limit` | `20` | 1..100 |
| `sort_by` | `created_at` | endpoint'ga qarab ruxsat etilgan maydon, boshqasi `400` |
| `sort_order` | `desc` | `asc` / `desc` |
| `search` | | erkin matn qidiruvi (qo'llab-quvvatlaydigan endpoint'larda) |

```json
{
  "data": [{ "id": "…" }],
  "meta": { "page": 1, "limit": 20, "total": 45, "total_pages": 3, "has_next": true, "has_prev": false }
}
```

### Xato javobi

```json
{
  "status_code": 400,
  "error": "Bad Request",
  "message": ["phone must be a valid international phone number, e.g. +998901234567"],
  "path": "/api/v1/auth/register",
  "timestamp": "2026-12-10T09:30:00.000Z",
  "request_id": "b2c3…"
}
```

`message` validatsiya xatosida **massiv**, qolgan hollarda **matn**. Kodlar: [20-bo'lim](#20-xato-kodlari).

### Rate limit

Hamma route'ga IP bo'yicha cheklov bor (default 60 soniyada 120 ta). `/auth/*` route'larida qattiqroq (default 60 soniyada 10 ta). Oshib ketsa `429`.

### Fayllar

Fayl hech qachon to'g'ridan-to'g'ri kurs/dars endpoint'iga yuborilmaydi. Avval [`/uploads`](#10-fayl-yuklash-uploads) ga yuklanadi, keyin qaytgan `id` boshqa endpoint'ga `*_upload_id` sifatida beriladi. Javobdagi fayl havolalari (`url`) imzolangan va `url_expires_at` gacha amal qiladi: muddati o'tsa, ma'lumotni qayta so'rang.

---

## 2. Auth (`/auth`)

| Method | Path | Kim | Vazifasi |
| ------ | ---- | --- | -------- |
| POST | `/auth/register` | 🌐 | ro'yxatdan o'tish, darhol token |
| POST | `/auth/login` | 🌐 | kirish |
| POST | `/auth/refresh` | 🌐 | yangi token juftligi (rotation) |
| POST | `/auth/logout` | 👤 | refresh tokenni bekor qilish, `204` |
| POST | `/auth/password/forgot` | 🌐 | parolni tiklash, 1-qadam: SMS kod |
| POST | `/auth/password/reset` | 🌐 | parolni tiklash, 2-qadam: kod + yangi parol, `204` |

### `POST /auth/register`

| Maydon | Turi | Majburiy | Qoida |
| ------ | ---- | -------- | ----- |
| `full_name` | string | ha | 2..100 |
| `phone` | string | ha | xalqaro format |
| `email` | string | yo'q | email |
| `password` | string | ha | 8..128 |

```http
POST /auth/register
Content-Type: application/json

{ "full_name": "Aziza Karimova", "phone": "+998 90 123-45-67", "password": "secret123" }
```

`201`:

```json
{
  "user": {
    "id": "7f1c2b4e-1d2a-4c3b-9a8e-0f1e2d3c4b5a",
    "full_name": "Aziza Karimova",
    "phone": "+998901234567",
    "email": null,
    "role": "USER",
    "is_active": true,
    "last_login_at": "2026-12-10T09:30:00.000Z",
    "phone_verified_at": null,
    "created_at": "2026-12-10T09:30:00.000Z",
    "updated_at": "2026-12-10T09:30:00.000Z"
  },
  "tokens": {
    "access_token": "eyJhbGciOi…",
    "refresh_token": "eyJhbGciOi…",
    "token_type": "Bearer",
    "expires_in": 900,
    "refresh_expires_in": 2592000
  }
}
```

Telefon yoki email band bo'lsa `409`.

### `POST /auth/login`

```json
{ "phone": "+998901234567", "password": "secret123" }
```

Javob `register` bilan bir xil (`200`). Noto'g'ri parol `401`, bloklangan hisob `403`.

### `POST /auth/refresh`

```json
{ "refresh_token": "eyJhbGciOi…" }
```

`200`: faqat `tokens` obyekti (`AuthTokens`). Eski refresh token endi ishlamaydi: yangisini saqlang. `401` bo'lsa login sahifasiga.

### `POST /auth/logout`

Body yo'q. `204`. Chiqishdan oldin push qurilmasini o'chiring: [`DELETE /notifications/devices`](#13-bildirishnomalar-notifications).

### `POST /auth/password/forgot`

```json
{ "phone": "+998901234567" }
```

`200` (telefon bazada bo'lmasa ham bir xil javob):

```json
{ "expires_in": 300, "resend_in": 60, "debug_code": "123456" }
```

`debug_code` faqat test muhitida (SMS yuborilmaydi). Juda tez qayta so'ralsa `429`, SMS xizmati ishlamasa `503`.

### `POST /auth/password/reset`

```json
{ "phone": "+998901234567", "code": "123456", "new_password": "newSecret123" }
```

`204`. Barcha qurilmalardagi sessiyalar yopiladi, qayta login qilinadi. Noto'g'ri kod `400`.

---

## 3. Users (`/users`)

| Method | Path | Kim | Vazifasi |
| ------ | ---- | --- | -------- |
| GET | `/users/me` | 👤 | o'zim (`User`) |
| GET | `/users` | 🛠 | ro'yxat, sahifali |
| GET | `/users/:id` | 🛠 | bitta foydalanuvchi |
| POST | `/users` | 🛠 | foydalanuvchi yaratish |
| PATCH | `/users/:id` | 🛠 | tahrirlash, bloklash, parol o'rnatish |

### `GET /users` query

| Parametr | Izoh |
| -------- | ---- |
| `search` | ism, telefon, email |
| `role` | `USER` / `ADMIN` / `SUPER_ADMIN` |
| `is_active` | `true` / `false` |
| `phone_verified` | `true` / `false` |
| `sort_by` | `created_at`, `full_name`, `last_login_at` |

```http
GET /users?search=aziza&role=USER&is_active=true&page=1&limit=20
```

### `POST /users`

`register` maydonlari + `role` (ixtiyoriy, default `USER`). `ADMIN`/`SUPER_ADMIN` yaratishni faqat 👑 qila oladi.

```json
{ "full_name": "Admin Ali", "phone": "+998901112233", "password": "secret123", "role": "ADMIN" }
```

### `PATCH /users/:id`

Hamma maydon ixtiyoriy: `full_name`, `email`, `password` (yangi parol), `role` (faqat 👑), `is_active`. Telefonni o'zgartirib bo'lmaydi.

```json
{ "is_active": false }
```

---

## 4. Kurslar (`/courses`)

| Method | Path | Kim | Vazifasi |
| ------ | ---- | --- | -------- |
| GET | `/courses/public` | 🌐 | chop etilgan kurslar, sahifali |
| GET | `/courses/public/:idOrSlug` | 🌐 | ochiq kurs sahifasi (id yoki slug) |
| GET | `/courses` | 👤 | kurslar (o'quvchi faqat chop etilganlarni ko'radi), sahifali |
| GET | `/courses/:id` | 👤 | kurs tuzilmasi: modullar, darslar, testlar |
| POST | `/courses` | 🛠 | yaratish |
| PATCH | `/courses/:id` | 🛠 | tahrirlash |
| DELETE | `/courses/:id` | 🛠 | o'chirish (modul, dars, progress bilan), `204` |

Ro'yxatda `search` (sarlavha) va `sort_by`: `created_at`, `title`, `price`.

### `GET /courses/public/:idOrSlug`

```http
GET /courses/public/gid-tayyorlash
```

```json
{
  "id": "2c1d…",
  "slug": "gid-tayyorlash",
  "title": "Gid tayyorlash kursi",
  "subtitle": "6 oyda professional gid",
  "description": "…",
  "cover_url": "https://…/cover.jpg",
  "price": 1500000,
  "learning_outcomes": ["Ekskursiya tuzish", "Mehmonlar bilan ishlash"],
  "test_weight": 60,
  "certificate_min_score": 70,
  "installment_months": [3, 6],
  "is_published": true,
  "created_at": "…",
  "updated_at": "…",
  "modules_count": 4,
  "lessons_count": 24,
  "total_video_seconds": 36000,
  "installment_options": [
    { "months": 3, "first_amount": 500000, "monthly_amount": 500000, "total": 1500000 },
    { "months": 6, "first_amount": 250000, "monthly_amount": 250000, "total": 1500000 }
  ],
  "modules": [
    {
      "id": "a1…",
      "title": "Kirish",
      "description": null,
      "image": { "upload_id": "…", "file_name": "m1.jpg", "mime_type": "image/jpeg", "size": 120400, "url": "https://…", "url_expires_at": "…" },
      "position": 0,
      "lessons_count": 6,
      "lessons": [{ "id": "…", "title": "1-dars", "position": 0, "has_video": true, "video_duration": 900, "has_test": true }],
      "has_test": true
    }
  ]
}
```

`price: 0` = bepul kurs. `installment_options: []` = faqat to'liq to'lov.

### `GET /courses/:id`

`Course` + `modules[]`. Har modulda `image`, `files`, `lessons[]` (`LessonOutline`) va yakuniy `test` (`TestSummary` yoki `null`). Bu endpoint to'lovga qarab yopilmaydi: kirish huquqini [`GET /payments/courses/:courseId/access`](#get-paymentscoursescourseidaccess) dan bilib oling.

### `POST /courses` / `PATCH /courses/:id`

| Maydon | Turi | Izoh |
| ------ | ---- | ---- |
| `title` | string | majburiy (POST), ≤200 |
| `slug` | string \| null | `a-z`, `0-9`, `-`; unikal (band bo'lsa `409`) |
| `subtitle` | string \| null | ≤300 |
| `description` | string \| null | ≤5000 |
| `learning_outcomes` | string[] | ≤30 ta |
| `cover_url` | string \| null | URL |
| `price` | number | so'm, `0` = bepul |
| `test_weight` | int 0..100 | yakuniy balda testlar ulushi, % |
| `certificate_min_score` | int 0..100 | sertifikat uchun minimal ball |
| `installment_months` | int[] | har biri 2..24, takrorlanmas; `[]` = bo'lib to'lash yo'q |
| `is_published` | boolean | o'quvchilarga ko'rinadimi |

```json
{
  "title": "Gid tayyorlash kursi",
  "slug": "gid-tayyorlash",
  "price": 1500000,
  "installment_months": [3, 6],
  "test_weight": 60,
  "certificate_min_score": 70,
  "is_published": true
}
```

---

## 5. Modullar (`/modules`)

Faqat 🛠. O'quvchi modullarni `GET /courses/:id` orqali oladi.

| Method | Path | Kim | Vazifasi |
| ------ | ---- | --- | -------- |
| GET | `/modules` | 🛠 | ro'yxat, sahifali (`sort_by`: `created_at`, `position`, `title`) |
| GET | `/modules/:id` | 🛠 | bitta modul (`CourseModule`) |
| POST | `/modules` | 🛠 | yaratish |
| PATCH | `/modules/:id` | 🛠 | tahrirlash |
| DELETE | `/modules/:id` | 🛠 | o'chirish, `204` |

### `POST /modules`

| Maydon | Turi | Izoh |
| ------ | ---- | ---- |
| `course_id` | uuid | majburiy, keyin o'zgartirib bo'lmaydi |
| `title` | string | majburiy |
| `description` | string \| null | |
| `image_upload_id` | uuid | **majburiy** rasm (avval `POST /uploads`) |
| `file_upload_ids` | uuid[] | ixtiyoriy fayllar, ≤50, tartib saqlanadi |
| `position` | int | bo'lmasa oxiriga |

```json
{
  "course_id": "2c1d…",
  "title": "1-modul. Kirish",
  "image_upload_id": "5e6f…",
  "file_upload_ids": ["7a8b…", "9c0d…"]
}
```

`PATCH` da yangi `image_upload_id` rasmni almashtiradi, `file_upload_ids` ro'yxati joriy fayllarni to'liq almashtiradi.

---

## 6. Darslar (`/lessons`)

| Method | Path | Kim | Vazifasi |
| ------ | ---- | --- | -------- |
| GET | `/lessons/:id` | 👤 | dars sahifasi (`LessonDetail`) |
| POST | `/lessons` | 🛠 | yaratish (video, rasmlar, fayllar bilan) |
| PATCH | `/lessons/:id` | 🛠 | tahrirlash |
| DELETE | `/lessons/:id` | 🛠 | o'chirish, `204` |
| GET | `/lessons/:id/video/hls.m3u8` | 👤 | HLS playlist (`application/vnd.apple.mpegurl`) |
| POST | `/lessons/:id/video/hls` | 🛠 | HLS'ni qayta ishga tushirish, `202` |
| GET | `/lessons/:id/materials` | 👤 | materiallar (`LessonMaterial[]`) |
| PUT | `/lessons/:id/materials/order` | 🛠 | materiallar tartibi |
| PATCH | `/lessons/materials/:materialId` | 🛠 | material nomi yoki turi |
| DELETE | `/lessons/materials/:materialId` | 🛠 | materialni o'chirish, `204` |

O'quvchi uchun: qulflangan dars, to'lanmagan kurs yoki kechikkan oy to'lovi `403`.

### `GET /lessons/:id`

```json
{
  "id": "d1…",
  "module_id": "a1…",
  "title": "1-dars. Samarqand tarixi",
  "description": "…",
  "content": "Markdown matn…",
  "position": 0,
  "created_at": "…",
  "updated_at": "…",
  "video": {
    "id": "v1…",
    "lesson_id": "d1…",
    "source": "UPLOAD",
    "upload_id": "u1…",
    "title": null,
    "file_name": "lesson1.mp4",
    "mime_type": "video/mp4",
    "size": 524288000,
    "duration": 900,
    "url": "https://minio…/lesson1.mp4?X-Amz-…",
    "url_expires_at": "…",
    "hls_status": "READY",
    "hls_url": "/api/v1/lessons/d1…/video/hls.m3u8"
  },
  "materials": [
    { "id": "m1…", "lesson_id": "d1…", "type": "IMAGE", "source": "UPLOAD", "upload_id": "…", "title": "Xarita", "file_name": "map.png", "mime_type": "image/png", "size": 204800, "position": 0, "url": "https://…", "url_expires_at": "…" }
  ],
  "test": { "id": "t1…", "kind": "LESSON", "title": "1-dars testi", "total_points": 10, "pass_score": 60, "max_attempts": 3, "question_count": 5 }
}
```

`hls_status`: `NONE` (tashqi havola), `PENDING` → `PROCESSING` → `READY` yoki `FAILED`. `hls_url` bo'lsa uni o'ynating (token bilan, masalan hls.js `xhrSetup`), bo'lmasa `url`. Batafsil: [frontend-api.md, 5-bo'lim](frontend-api.md#5-video-pleyer-hls-va-progress).

### `POST /lessons` / `PATCH /lessons/:id`

| Maydon | Turi | Izoh |
| ------ | ---- | ---- |
| `module_id` | uuid | majburiy (POST), keyin o'zgarmaydi |
| `title` | string | majburiy (POST) |
| `description` | string \| null | ≤5000 |
| `content` | string \| null | Markdown qo'llanma, ≤100000 |
| `position` | int | |
| `video` | obyekt \| null | `{ upload_id }` **yoki** `{ url }`, qo'shimcha `title`, `duration` (soniya). `PATCH` da `null` videoni o'chiradi |
| `image_upload_ids` | uuid[] | rasmlar, ≤50 |
| `file_upload_ids` | uuid[] | fayllar, ≤50 |

```json
{
  "module_id": "a1…",
  "title": "1-dars. Samarqand tarixi",
  "content": "## Reja\n…",
  "video": { "upload_id": "u1…", "duration": 900 },
  "image_upload_ids": ["i1…"],
  "file_upload_ids": ["f1…"]
}
```

Tashqi video: `"video": { "url": "https://youtu.be/…", "duration": 600 }`. `PATCH` da rasm/fayl ro'yxati yuborilsa, joriylari to'liq almashadi. Fayl turi mos kelmasa `415`.

### `PUT /lessons/:id/materials/order`

```json
{ "material_ids": ["m2…", "m1…", "m3…"] }
```

Darsning **barcha** material id'lari yangi tartibda. Javob: `LessonMaterial[]`.

### `PATCH /lessons/materials/:materialId`

```json
{ "title": "Marshrut xaritasi", "type": "FILE" }
```

---

## 7. Testlar (`/tests`)

Test darsga (`kind: "LESSON"`) yoki modulning yakuniy testi sifatida modulga (`kind: "MODULE"`) bog'lanadi.

| Method | Path | Kim | Vazifasi |
| ------ | ---- | --- | -------- |
| GET | `/tests/:id` | 👤 | savollar (to'g'ri javobsiz) |
| POST | `/tests/:id/attempts` | 👤 | javoblarni yuborish |
| GET | `/tests/:id/attempts/me` | 👤 | mening urinishlarim |
| GET | `/tests/:id/attempts/users/:userId` | 🛠 | o'quvchi urinishlari |
| GET | `/tests/:id/full` | 🛠 | to'g'ri javoblar bilan |
| POST | `/tests` | 🛠 | test yaratish |
| PATCH | `/tests/:id` | 🛠 | sozlamalar |
| DELETE | `/tests/:id` | 🛠 | o'chirish, `204` |
| PUT | `/tests/:id/points` | 🛠 | umumiy ball va savol ballari |
| POST | `/tests/:id/questions` | 🛠 | savol qo'shish |
| PATCH | `/tests/questions/:questionId` | 🛠 | savolni tahrirlash |
| DELETE | `/tests/questions/:questionId` | 🛠 | savolni o'chirish, `204` |

### `GET /tests/:id`

```json
{
  "id": "t1…",
  "kind": "LESSON",
  "lesson_id": "d1…",
  "module_id": null,
  "title": "1-dars testi",
  "total_points": 10,
  "max_score": 10,
  "pass_score": 60,
  "max_attempts": 3,
  "questions": [
    {
      "id": "q1…",
      "text": "Registon qachon qurilgan?",
      "points": 2,
      "position": 0,
      "multiple": false,
      "options": [
        { "id": "o1…", "text": "XV asr", "position": 0 },
        { "id": "o2…", "text": "XVII asr", "position": 1 }
      ]
    }
  ]
}
```

`multiple: true` bo'lsa checkbox, aks holda radio. Dars videosi ko'rilmagan bo'lsa yoki modul testi hali ochilmagan bo'lsa `403`.

### `POST /tests/:id/attempts`

```json
{
  "answers": [
    { "question_id": "q1…", "option_ids": ["o2…"] },
    { "question_id": "q2…", "option_ids": ["o5…", "o6…"] }
  ]
}
```

`201`:

```json
{
  "id": "at1…",
  "test_id": "t1…",
  "user_id": "7f1c…",
  "score": 8,
  "max_score": 10,
  "percent": 80,
  "passed": true,
  "created_at": "…",
  "answers": [
    { "question_id": "q1…", "is_correct": true, "points": 2 },
    { "question_id": "q2…", "is_correct": false, "points": 0 }
  ]
}
```

To'g'ri variantlar hech qachon ochilmaydi. Urinishlar tugagan bo'lsa `403`.

### `GET /tests/:id/attempts/me`

```json
{
  "test_id": "t1…",
  "total_points": 10,
  "pass_score": 60,
  "max_attempts": 3,
  "attempts_used": 1,
  "attempts_left": 2,
  "best_percent": 80,
  "passed": true,
  "attempts": [{ "id": "at1…", "score": 8, "max_score": 10, "percent": 80, "passed": true, "created_at": "…" }]
}
```

`attempts_left: null` = cheksiz.

### `POST /tests` (admin)

| Maydon | Izoh |
| ------ | ---- |
| `lesson_id` **yoki** `module_id` | qaysi biriga bog'lanadi (bittasi) |
| `title` | ixtiyoriy |
| `total_points` | 1..10000, test necha ball |
| `pass_score` | 0..100, o'tish foizi |
| `max_attempts` | ≥1 yoki `null` (cheksiz) |
| `questions` | ixtiyoriy, `CreateQuestionDto[]` |

```json
{
  "lesson_id": "d1…",
  "total_points": 10,
  "pass_score": 60,
  "max_attempts": 3,
  "questions": [
    {
      "text": "Registon qachon qurilgan?",
      "points": 2,
      "options": [
        { "text": "XV asr", "is_correct": false },
        { "text": "XVII asr", "is_correct": true }
      ]
    }
  ]
}
```

Savol: `text`, `points` (ixtiyoriy, bo'lmasa qolgan ball savollarga teng bo'linadi), `position`, `options` (2..10 ta, har biri `text`, `is_correct`, `position`). Javob: `LessonTestAdmin` (`is_correct` va `points_auto` bilan).

`PATCH /tests/:id`: `title`, `total_points`, `pass_score`, `max_attempts`.
`PATCH /tests/questions/:questionId`: savol maydonlari; `options` yuborilsa hammasi almashadi.

### `PUT /tests/:id/points`

```json
{
  "total_points": 20,
  "questions": [
    { "question_id": "q1…", "points": 5 },
    { "question_id": "q2…", "points": null }
  ]
}
```

`points: null` = avtomatik ulush.

---

## 8. Progress (`/progress`)

| Method | Path | Kim | Vazifasi |
| ------ | ---- | --- | -------- |
| GET | `/progress/lessons/:lessonId` | 👤 | darsdagi progressim (`LessonProgress`) |
| POST | `/progress/lessons/:lessonId/watch` | 👤 | ko'rilgan bo'lak (heartbeat) |
| POST | `/progress/lessons/:lessonId/complete` | 👤 | darsni tugatish |
| GET | `/progress/courses/:courseId` | 👤 | kursdagi progressim (`CourseProgress`) |
| GET | `/progress/courses/:courseId/stats` | 👤 | test statistikam (`CourseTestStats`) |
| GET | `/progress/courses/:courseId/students` | 🛠 | kurs o'quvchilari progressi, sahifali (`sort_by`: `full_name`) |
| GET | `/progress/courses/:courseId/students/:userId` | 🛠 | bitta o'quvchi progressi |
| GET | `/progress/courses/:courseId/students/:userId/stats` | 🛠 | bitta o'quvchi test statistikasi |

### `POST /progress/lessons/:lessonId/watch`

Pleyer har ~10-15 soniyada, shuningdek pauza/seek/yopishda yuboradi. Socket bo'lsa `progress:watch` afzal ([18-bo'lim](#18-socketio-hodisalari-learning)).

```json
{ "from": 120, "to": 135, "position": 135 }
```

`200`:

```json
{
  "lesson_id": "d1…",
  "status": "in_progress",
  "video_duration": 900,
  "watched_seconds": 135,
  "watched_percent": 15,
  "total_watch_seconds": 150,
  "last_position": 135,
  "video_completed": false,
  "has_test": true,
  "best_test_percent": null,
  "test_passed": false,
  "test_points": 10,
  "earned_points": 0,
  "last_watch_at": "…",
  "completed_at": null
}
```

`status`: `locked`, `available`, `in_progress`, `completed`.

### `POST /progress/lessons/:lessonId/complete`

Body yo'q. Video ko'rilgan va test (bo'lsa) o'tilgan bo'lishi kerak, aks holda `400`/`403`. Javob: `LessonProgress`.

### `GET /progress/courses/:courseId`

```json
{
  "course_id": "2c1d…",
  "user_id": "7f1c…",
  "total_modules": 4,
  "completed_modules": 1,
  "total_lessons": 24,
  "completed_lessons": 7,
  "percent": 29,
  "total_video_seconds": 36000,
  "watched_seconds": 10500,
  "total_watch_seconds": 12000,
  "total_points": 280,
  "earned_points": 75,
  "current_lesson_id": "d8…",
  "current_test_id": null,
  "last_activity_at": "…",
  "modules": [
    {
      "module_id": "a1…",
      "title": "Kirish",
      "position": 0,
      "total_lessons": 6,
      "completed_lessons": 6,
      "percent": 100,
      "completed": true,
      "lessons": [{ "lesson_id": "d1…", "title": "1-dars", "position": 0, "status": "completed", "…": "LessonProgress maydonlari" }],
      "test": { "test_id": "mt1…", "status": "completed", "best_test_percent": 90, "test_passed": true, "test_points": 20, "earned_points": 18 }
    }
  ]
}
```

"Davom ettirish" tugmasi: `current_lesson_id` (dars) yoki `current_test_id` (modul testi). Ikkalasi `null` = kurs tugagan.

---

## 9. Amaliy vazifalar (`/assignments`)

Har modulda bitta video vazifa bo'lishi mumkin. Modulning barcha darslari tugagach ochiladi.

| Method | Path | Kim | Vazifasi |
| ------ | ---- | --- | -------- |
| GET | `/assignments/modules/:moduleId` | 👤 | modul vazifasi va urinishlarim |
| PUT | `/assignments/modules/:moduleId` | 🛠 | vazifani yaratish yoki yangilash |
| DELETE | `/assignments/:id` | 🛠 | vazifani barcha topshiriqlari bilan o'chirish, `204` |
| POST | `/assignments/:id/submissions` | 👤 | videoni topshirish |
| GET | `/assignments/:id/submissions/me` | 👤 | mening topshiriqlarim (yangisi birinchi) |
| GET | `/assignments/submissions` | 🛠 | topshiriqlar, sahifali |
| GET | `/assignments/submissions/:id` | 👤 egasi / 🛠 | bitta topshiriq, video havolasi va izohlar |
| PATCH | `/assignments/submissions/:id/review` | 🛠 | baholash |
| POST | `/assignments/submissions/:id/feedback` | 🛠 | izoh qo'shish (video vaqti bilan) |
| PATCH | `/assignments/feedback/:id` | 🛠 | izohni tahrirlash |
| DELETE | `/assignments/feedback/:id` | 🛠 | izohni o'chirish, `204` |

### `GET /assignments/modules/:moduleId`

```json
{
  "id": "as1…",
  "module_id": "a1…",
  "title": "Ekskursiya taqdimoti",
  "instructions": "Markdown: 3 daqiqalik video yozing…",
  "languages": ["en", "ru"],
  "max_duration_seconds": 300,
  "max_attempts": 3,
  "max_points": 100,
  "created_at": "…",
  "updated_at": "…",
  "attempts_used": 1,
  "attempts_left": 2,
  "best_score": null
}
```

Vazifa yo'q bo'lsa `404`, hali ochilmagan bo'lsa `403`.

### `POST /assignments/:id/submissions`

1. Videoni resumable yuklang: [`/uploads/multipart`](#bolaklab-yuklash-uploadsmultipart) (o'quvchi faqat video yuklay oladi).
2. Tayyor `upload.id` ni yuboring:

```json
{ "upload_id": "u9…", "language": "en" }
```

`201`: `Submission` (`status: "UPLOADED"`). Server fonda tekshiradi: `PROCESSING` → `READY` (baholash navbatida) yoki `FAILED` (`error` da sabab, masalan video juda uzun). Holat socket `assignment:submission` hodisasi bilan keladi.

### `Submission`

```json
{
  "id": "s1…",
  "assignment_id": "as1…",
  "user": { "id": "7f1c…", "full_name": "Aziza Karimova", "phone": "+998901234567" },
  "language": "en",
  "status": "REVIEWED",
  "duration_seconds": 245,
  "error": null,
  "score": 85,
  "max_points": 100,
  "review_comment": "Yaxshi, talaffuzga e'tibor bering",
  "reviewed_at": "…",
  "video_url": "https://minio…",
  "video_url_expires_at": "…",
  "feedback": [
    { "id": "fb1…", "kind": "GRAMMAR", "source": "STAFF", "start_seconds": 42, "end_seconds": 47, "original": "he go", "suggestion": "he goes", "comment": "3-shaxs birlik", "created_at": "…" }
  ],
  "created_at": "…"
}
```

### Admin

`GET /assignments/submissions` query: `status` (`UPLOADED`, `PROCESSING`, `READY`, `REVIEWED`, `FAILED`; `READY` = baholash navbati), `course_id`, `assignment_id`, `user_id`.

`PUT /assignments/modules/:moduleId`:

```json
{
  "title": "Ekskursiya taqdimoti",
  "instructions": "3 daqiqalik video yozing…",
  "languages": ["en", "ru"],
  "max_duration_seconds": 300,
  "max_attempts": 3,
  "max_points": 100
}
```

`languages: []` = istalgan til. `max_duration_seconds` 10..3600, `max_attempts` 1..100 yoki `null`, `max_points` 1..1000.

`PATCH /assignments/submissions/:id/review` (o'quvchiga bildirishnoma ketadi, sertifikat bali yangilanadi):

```json
{ "score": 85, "comment": "Yaxshi, talaffuzga e'tibor bering" }
```

`POST /assignments/submissions/:id/feedback`:

```json
{ "kind": "GRAMMAR", "start_seconds": 42, "end_seconds": 47, "original": "he go", "suggestion": "he goes", "comment": "3-shaxs birlik" }
```

`kind`: `GRAMMAR`, `VOCABULARY`, `SPEAKING`, `OTHER`. Faqat `kind` va `comment` majburiy.

---

## 10. Fayl yuklash (`/uploads`)

| Method | Path | Kim | Vazifasi |
| ------ | ---- | --- | -------- |
| POST | `/uploads` | 🛠 | multipart yuklash (1..20 fayl) |
| POST | `/uploads/presigned` | 🛠 | katta fayl, 1-qadam: MinIO'ga to'g'ridan-to'g'ri forma |
| POST | `/uploads/:id/complete` | 🛠 | katta fayl, 2-qadam |
| GET | `/uploads/:id` | 🛠 | yuklama + yangi havola |
| DELETE | `/uploads/:id` | 🛠 | bog'lanmagan yuklamani o'chirish, `204` |
| POST | `/uploads/multipart` | 👤 | resumable, 1-qadam |
| POST | `/uploads/multipart/:id/parts` | 👤 | bo'laklar uchun imzolangan PUT havolalar |
| GET | `/uploads/multipart/:id/parts` | 👤 | saqlangan bo'laklar (davom ettirish) |
| POST | `/uploads/multipart/:id/complete` | 👤 | bo'laklarni birlashtirish |
| DELETE | `/uploads/multipart/:id` | 👤 | tugallanmagan yuklashni bekor qilish, `204` |

### `POST /uploads`

`multipart/form-data`, maydon nomi `files` (bir nechta bo'lishi mumkin):

```ts
const form = new FormData();
form.append('files', imageFile);
form.append('files', pdfFile);
const { data } = await api.post<Upload[]>('/uploads', form);
// data[0].id -> image_upload_id
```

```json
[
  {
    "id": "u1…",
    "file_name": "cover.jpg",
    "mime_type": "image/jpeg",
    "size": 120400,
    "status": "READY",
    "url": "https://minio…",
    "url_expires_at": "…",
    "attached": false,
    "created_at": "…"
  }
]
```

Hajm oshsa `413`, ruxsat etilmagan tur `415`. Bitta yuklama faqat bir joyga bog'lanadi (`attached: true` bo'lsa qayta ishlatib bo'lmaydi, `409`).

### `POST /uploads/presigned` → `POST /uploads/:id/complete`

```json
{ "file_name": "lesson1.mp4", "mime_type": "video/mp4", "size": 524288000 }
```

Javob: `{ upload, form: { method, url, fields, file_field: "file", max_size, expires_at } }`. `form.fields` ning hammasi va oxirida `file` bilan `form.url` ga `POST` qiling, keyin `POST /uploads/:id/complete` (body yo'q) → `Upload` (`READY`).

### Bo'laklab yuklash (`/uploads/multipart`)

Katta video va o'quvchi topshiriqlari uchun. O'quvchi faqat **video** yuklay oladi va faqat o'z yuklamalarini ko'radi.

```http
POST /uploads/multipart
{ "file_name": "task.mp4", "mime_type": "video/mp4", "size": 157286400 }
```

```json
{ "upload": { "id": "u9…", "status": "PENDING", "…": "…" }, "part_size": 10485760, "part_count": 15 }
```

```http
POST /uploads/multipart/u9…/parts
{ "part_numbers": [1, 2, 3] }
```

```json
[{ "part_number": 1, "url": "https://minio…?partNumber=1&uploadId=…", "expires_at": "…" }]
```

Har bo'lakni (`file.slice((n-1)*part_size, n*part_size)`) shu `url` ga `PUT` qiling va javobdagi `ETag` header'ini saqlang. Bir so'rovda 100 tagacha havola. Aloqa uzilsa `GET /uploads/multipart/:id/parts` → `[{ part_number, etag, size }]`, qolganini davom ettiring.

```http
POST /uploads/multipart/u9…/complete
{ "parts": [{ "part_number": 1, "etag": "\"a1b2…\"" }, { "part_number": 2, "etag": "\"c3d4…\"" }] }
```

Javob: `Upload` (`status: "READY"`). To'liq kod namunasi: [frontend-api.md, 8-bo'lim](frontend-api.md#8-fayl-yuklash).

> MinIO bucket'ida CORS `ETag` header'ini ochib berishi kerak (`ExposeHeaders: ETag`), aks holda brauzer uni o'qiy olmaydi.

---

## 11. To'lovlar (`/payments`)

To'lov oqimi:

1. `GET /payments/courses/:courseId/access`: kurs ochiqmi, qancha, bo'lib to'lash variantlari.
2. `POST /payments/checkout` → `checkout_url` ga yo'naltirish (Payme yoki Click sahifasi).
3. To'lovdan keyin foydalanuvchi `…/payments/result?order_id=<id>` ga qaytadi → `GET /payments/orders/:id` bilan holatni tekshirish (`PAID` bo'lguncha bir necha soniya so'rab turish mumkin).
4. Bo'lib to'lashda keyingi oy: `POST /payments/orders/:id/pay`.

Buyurtma `PAID` bo'lishini faqat Payme/Click serveri tasdiqlaydi. Frontend'da redirect bo'lgani to'lov bo'lgani degani emas.

| Method | Path | Kim | Vazifasi |
| ------ | ---- | --- | -------- |
| GET | `/payments/courses/:courseId/access` | 👤 | kursga kirish huquqi |
| POST | `/payments/checkout` | 👤 | to'lovni boshlash (to'liq yoki bo'lib) |
| POST | `/payments/orders/:id/pay` | 👤 | to'lanmagan buyurtma/navbatdagi oy uchun havola |
| GET | `/payments/orders/my` | 👤 | mening buyurtmalarim, sahifali |
| GET | `/payments/orders/:id` | 👤 egasi / 🛠 | bitta buyurtma |
| PATCH | `/payments/orders/:id/cancel` | 👤 | to'lanmagan buyurtmani bekor qilish |
| GET | `/payments/plans/my` | 👤 | mening bo'lib to'lash rejalarim |
| GET | `/payments/plans/:id` | 👤 egasi / 🛠 | bitta reja |
| GET | `/payments/orders` | 🛠 | barcha buyurtmalar, sahifali |
| POST | `/payments/orders` | 🛠 | Payme test buyurtmasi |
| GET | `/payments/plans` | 🛠 | barcha rejalar (qarzdorlar), sahifali |
| GET | `/payments/transactions` | 🛠 | Payme tranzaksiyalari, sahifali |
| GET | `/payments/click-transactions` | 🛠 | Click tranzaksiyalari, sahifali |
| POST | `/payments/payme` | Payme serveri | webhook (JSON-RPC), **frontend chaqirmaydi** |
| POST | `/payments/click/prepare` | Click serveri | webhook, **frontend chaqirmaydi** |
| POST | `/payments/click/complete` | Click serveri | webhook, **frontend chaqirmaydi** |

### `GET /payments/courses/:courseId/access`

```json
{
  "course_id": "2c1d…",
  "price": 1500000,
  "has_access": false,
  "reason": "not_paid",
  "enrolled_at": null,
  "pending_order": null,
  "plan": null,
  "installment_options": [
    { "months": 3, "first_amount": 500000, "monthly_amount": 500000, "total": 1500000 }
  ]
}
```

| `reason` | `has_access` | UI |
| -------- | ------------ | -- |
| `free` | `true` | bepul kurs, darslarga o'tish |
| `paid` | `true` | sotib olingan (yoki rejadagi oylar vaqtida to'langan) |
| `staff` | `true` | admin |
| `not_paid` | `false` | narx bloki: "Sotib olish" / "Bo'lib to'lash" |
| `overdue` | `false` | "Oy to'lovi kechikdi": `plan.next_installment` ni to'lash |

`pending_order` = to'liq to'lovning to'lanmagan buyurtmasi ("To'lovni davom ettirish"). Bo'lib to'lashning to'lanmagan oyi `plan.next_installment` da.

### `POST /payments/checkout`

| Maydon | Turi | Izoh |
| ------ | ---- | ---- |
| `course_id` | uuid | majburiy |
| `months` | int | ixtiyoriy; `1` yoki yo'q = to'liq; `>1` = bo'lib to'lash, kursning `installment_months` dan biri bo'lishi shart |
| `provider` | `"payme"` \| `"click"` | default `payme` |
| `lang` | `"uz"` \| `"ru"` \| `"en"` | Payme sahifasi tili, default `uz` |

To'liq to'lov:

```json
{ "course_id": "2c1d…", "provider": "click" }
```

3 oyga bo'lib:

```json
{ "course_id": "2c1d…", "months": 3, "provider": "payme", "lang": "uz" }
```

`200`:

```json
{
  "order": {
    "id": "9a7b…",
    "course": { "id": "2c1d…", "title": "Gid tayyorlash kursi" },
    "amount": 500000,
    "status": "PENDING",
    "provider": null,
    "plan_id": "p1…",
    "installment_number": 1,
    "due_date": "2026-12-10T00:00:00.000Z",
    "paid_at": null,
    "cancelled_at": null,
    "created_at": "…"
  },
  "provider": "payme",
  "checkout_url": "https://checkout.paycom.uz/bT1…",
  "plan": {
    "id": "p1…",
    "course": { "id": "2c1d…", "title": "Gid tayyorlash kursi" },
    "months": 3,
    "total_amount": 1500000,
    "paid_amount": 0,
    "status": "ACTIVE",
    "installments": [{ "id": "9a7b…", "installment_number": 1, "amount": 500000, "status": "PENDING", "…": "…" }],
    "next_installment": { "id": "9a7b…", "…": "…" },
    "is_overdue": false,
    "access_locked": false,
    "created_at": "…",
    "completed_at": null,
    "cancelled_at": null
  }
}
```

```ts
const { data } = await api.post('/payments/checkout', { course_id, months, provider });
window.location.href = data.checkout_url;
```

Hech narsa o'zgarmagan bo'lsa (shu kurs, shu `months`), mavjud to'lanmagan buyurtma/reja qayta ishlatiladi: tugmani qayta bosish xavfsiz.

Xatolar:

| Kod | `message` (qisqa) | Sabab |
| --- | ----------------- | ----- |
| `400` | `… is free, no payment is needed` | bepul kurs |
| `400` | `… cannot be paid in N months. Allowed: 3, 6` | noto'g'ri `months` |
| `400` | `Online payment with click is not configured` | provayder sozlanmagan |
| `404` | `Course #… not found` | kurs yo'q yoki chop etilmagan |
| `409` | `… is already paid` | kurs allaqachon sotib olingan |
| `409` | `… is being paid in installments (plan #…)` | reja bor: `POST /payments/orders/:id/pay` ishlating |

### `POST /payments/orders/:id/pay`

```json
{ "provider": "click" }
```

Javob: `PaymentCheckout`. Bo'lib to'lashda faqat **eng oldingi** to'lanmagan oyni to'lash mumkin (`plan.next_installment.id`), aks holda `400`. Buyurtma `PENDING` emas bo'lsa `400`.

### `GET /payments/orders/:id`

Javob: `Order` (admin uchun `AdminOrder`, ya'ni `user` bilan). Natija sahifasida `status` ni tekshiring: `PENDING` (kutilmoqda), `PAID`, `CANCELLED`, `REFUNDED`.

### `GET /payments/orders/my`

Sahifali `Order[]`, yangisi birinchi.

### `PATCH /payments/orders/:id/cancel`

Body yo'q. Faqat `PENDING`. Bo'lib to'lash buyurtmasi butun rejani bekor qiladi, lekin birinchi oy to'lanmagan bo'lsagina (aks holda `400`). To'lov ayni paytda ketayotgan bo'lsa `409`. Javob: `Order`.

### `GET /payments/plans/my`

`InstallmentPlan[]`. "To'lovlarim" sahifasi: har oy (`installments`), keyingi to'lov (`next_installment.due_date`, `amount`), `is_overdue`, `access_locked`.

### Admin

`GET /payments/orders` query: `status`, `course_id`, `user_id`, `plan_id`, `overdue=true` (muddati o'tgan oylar), `search` (ism/telefon), `sort_by`: `created_at`, `paid_at`, `amount`, `due_date`.

`GET /payments/plans` query: `status` (`ACTIVE`, `COMPLETED`, `CANCELLED`), `course_id`, `user_id`, `overdue=true` (qarzdorlar), `search`.

`GET /payments/transactions` (Payme) query: `state` (`CREATED`, `PERFORMED`, `CANCELLED`, `CANCELLED_AFTER_PERFORM`), `order_id`, `search` (Payme tranzaksiya id).

`GET /payments/click-transactions` query: `state` (`PREPARED`, `COMPLETED`, `CANCELLED`), `order_id`, `search` (raqamli `click_trans_id`).

`POST /payments/orders` (Payme sandbox/moderatsiya uchun test buyurtma):

```json
{ "course_id": "2c1d…", "user_id": "7f1c…", "lang": "uz" }
```

```json
{
  "order": { "id": "9a7b…", "status": "PENDING", "amount": 1500000, "user": { "…": "…" }, "…": "…" },
  "checkout_url": "https://checkout.paycom.uz/…",
  "payme": { "account": { "order_id": "9a7b…" }, "amount": 150000000 }
}
```

`payme.amount` tiyinda (so'm × 100). `user_id` bo'lmasa adminning o'zi uchun.

---

## 12. Sertifikatlar (`/certificates`)

Sertifikat oflayn beriladi; tizim faqat loyiqlikni hisoblaydi va "berildi" belgisini saqlaydi.

| Method | Path | Kim | Vazifasi |
| ------ | ---- | --- | -------- |
| GET | `/certificates/courses/:courseId/me` | 👤 | yakuniy ballim va holat |
| GET | `/certificates/courses/:courseId/students/:userId` | 🛠 | o'quvchi bali va holati |
| POST | `/certificates/courses/:courseId/recalculate` | 🛠 | kurs bo'yicha qayta hisoblash |
| GET | `/certificates` | 🛠 | loyiq va berilgan sertifikatlar, sahifali |
| PATCH | `/certificates/:id/issue` | 🛠 | "berildi" deb belgilash |
| PATCH | `/certificates/:id/revert` | 🛠 | "berildi" belgisini qaytarish |

### `GET /certificates/courses/:courseId/me`

```json
{
  "course_id": "2c1d…",
  "status": "ELIGIBLE",
  "certificate_id": "c1…",
  "completed_modules": 4,
  "total_modules": 4,
  "test_score": 82,
  "assignment_score": 76,
  "final_score": 79.6,
  "test_weight": 60,
  "min_score": 70,
  "eligible_at": "…",
  "issued_at": null
}
```

`status`: `NOT_ELIGIBLE` (hali yo'q), `ELIGIBLE` (olish mumkin), `ISSUED` (berilgan).

### Admin

`GET /certificates` query: `course_id`, `status` (`ELIGIBLE` / `ISSUED`), `search` (ism/telefon).

`PATCH /certificates/:id/issue` (o'quvchiga bildirishnoma ketadi):

```json
{ "note": "Ofisda topshirildi, 2026-12-10" }
```

`POST /certificates/courses/:courseId/recalculate` → `{ "checked": 120, "eligible": 34 }` (masalan, `test_weight` o'zgargandan keyin).

---

## 13. Bildirishnomalar (`/notifications`)

| Method | Path | Kim | Vazifasi |
| ------ | ---- | --- | -------- |
| GET | `/notifications` | 👤 | mening xabarlarim, sahifali (`unread=true` filtri) |
| GET | `/notifications/unread-count` | 👤 | o'qilmaganlar soni |
| PATCH | `/notifications/:id/read` | 👤 | bittasini o'qilgan qilish |
| POST | `/notifications/read-all` | 👤 | hammasini o'qilgan qilish |
| POST | `/notifications/devices` | 👤 | push uchun qurilma (FCM token), `204` |
| DELETE | `/notifications/devices` | 👤 | qurilmani o'chirish, `204` |
| POST | `/notifications/send` | 🛠 | xabar yuborish |

### `AppNotification`

```json
{
  "id": "n1…",
  "type": "PAYMENT_DUE_SOON",
  "title": "To'lov muddati yaqin",
  "body": "Gid tayyorlash kursi: 2-oy to'lovi 3 kundan keyin",
  "data": { "course_id": "2c1d…", "order_id": "9a7c…", "plan_id": "p1…" },
  "read_at": null,
  "created_at": "…"
}
```

| `type` | Bosilganda qayerga |
| ------ | ------------------ |
| `SYSTEM` | admin xabari, ochish shart emas |
| `CERTIFICATE_ELIGIBLE`, `CERTIFICATE_ISSUED` | kursning sertifikat bloki (`data.course_id`) |
| `SUBMISSION_REVIEWED`, `SUBMISSION_FAILED` | topshiriq natijasi |
| `PAYMENT_SUCCEEDED`, `PAYMENT_REFUNDED` | kurs / "To'lovlarim" |
| `PAYMENT_DUE_SOON`, `PAYMENT_OVERDUE` | "To'lovlarim", navbatdagi oyni to'lash |

`GET /notifications/unread-count` va `POST /notifications/read-all` → `{ "unread": 3 }` / `{ "unread": 0 }`.

### Push qurilmasi

Login'dan keyin va FCM token yangilanganda:

```json
{ "token": "fcm-token…", "platform": "WEB" }
```

`platform`: `WEB`, `ANDROID`, `IOS`. Chiqishdan oldin `DELETE /notifications/devices` body: `{ "token": "fcm-token…" }`.

### `POST /notifications/send` (admin)

```json
{ "title": "Yangi kurs", "body": "Yangi kurs ochildi!", "user_ids": ["7f1c…"] }
```

`user_ids` bo'lmasa barcha faol o'quvchilarga. Javob: `{ "sent": 120 }`.

---

## 14. FAQ (`/faqs`)

| Method | Path | Kim | Vazifasi |
| ------ | ---- | --- | -------- |
| GET | `/faqs` | 🌐 | chop etilganlar, tartib bo'yicha (`Faq[]`, sahifasiz) |
| GET | `/faqs/all` | 🛠 | hammasi, qoralamalar bilan |
| POST | `/faqs` | 🛠 | qo'shish |
| PUT | `/faqs/order` | 🛠 | tartibni o'zgartirish |
| PATCH | `/faqs/:id` | 🛠 | tahrirlash |
| DELETE | `/faqs/:id` | 🛠 | o'chirish, `204` |

```json
{ "question": "Kurs qancha davom etadi?", "answer": "**6 oy**, haftasiga 3 dars.", "is_published": true }
```

`answer` Markdown. `position` bo'lmasa oxiriga qo'shiladi. Tartib: `PUT /faqs/order` body `{ "faq_ids": ["f2…", "f1…", "f3…"] }` (barcha id'lar).

---

## 15. Statik sahifalar (`/pages`)

| Method | Path | Kim | Vazifasi |
| ------ | ---- | --- | -------- |
| GET | `/pages` | 🌐 | chop etilgan sahifalar, kontentsiz (menyu) |
| GET | `/pages/:slug` | 🌐 | sahifa slug bo'yicha (`contacts`, `certificate`…) |
| GET | `/pages/all` | 🛠 | hammasi, qoralamalar bilan, kontentsiz |
| GET | `/pages/admin/:id` | 🛠 | id bo'yicha, kontent bilan |
| POST | `/pages` | 🛠 | yaratish |
| PATCH | `/pages/:id` | 🛠 | tahrirlash |
| DELETE | `/pages/:id` | 🛠 | o'chirish, `204` |

```json
{
  "slug": "contacts",
  "title": "Aloqa",
  "content": "Telefon: +998 …",
  "meta_title": "Polaris: aloqa",
  "meta_description": "Biz bilan bog'lanish",
  "is_published": true
}
```

`slug`: `a-z`, `0-9`, `-`; `all` va `admin` band. `content` Markdown.

---

## 16. Hisobotlar (`/reports`)

| Method | Path | Kim | Vazifasi |
| ------ | ---- | --- | -------- |
| GET | `/reports/dashboard` | 🛠 | dashboard raqamlari |
| GET | `/reports/students.xlsx` | 🛠 | o'quvchilar Excel fayli |

### `GET /reports/dashboard`

```json
{
  "students": { "total": 540, "active_7d": 210, "new_7d": 35, "new_30d": 120, "blocked": 3, "phone_verified": 0 },
  "learning": { "courses": 3, "published_courses": 2, "lessons_completed_7d": 480, "test_attempts_7d": 260, "average_test_percent_30d": 74.5 },
  "assignments": { "pending_review": 12, "processing": 1, "reviewed_7d": 40 },
  "certificates": { "eligible": 34, "issued": 20 },
  "payments": {
    "revenue_total": 245000000,
    "revenue_30d": 38000000,
    "paid_orders_30d": 41,
    "pending_orders": 9,
    "active_installment_plans": 27,
    "overdue_installments": 5,
    "overdue_amount": 2500000,
    "debtors": 4
  },
  "registrations_30d": [{ "date": "2026-11-11", "count": 4 }, { "date": "2026-11-12", "count": 7 }]
}
```

### `GET /reports/students.xlsx`

`?course_id=<uuid>` ixtiyoriy: berilsa progress, ballar va sertifikat holati qo'shiladi. Javob fayl, shuning uchun `blob` bilan oling:

```ts
const res = await api.get('/reports/students.xlsx', { params: { course_id }, responseType: 'blob' });
const url = URL.createObjectURL(res.data);
const a = document.createElement('a');
a.href = url;
a.download = 'students.xlsx';
a.click();
URL.revokeObjectURL(url);
```

---

## 17. Audit log va texnik xizmat

| Method | Path | Kim | Vazifasi |
| ------ | ---- | --- | -------- |
| GET | `/audit-logs` | 👑 | xodimlarning o'zgarishlari, sahifali |
| POST | `/maintenance/run` | 👑 | kunlik tozalashni hozir navbatga qo'yish, `202` |

`GET /audit-logs` query: `actor_id`, `entity` (masalan `courses`), `entity_id`, `from`, `to` (ISO sana), `search` (action bo'yicha).

```json
{
  "id": "al1…",
  "actor": { "id": "…", "full_name": "Admin Ali", "phone": "+998901112233" },
  "actor_role": "ADMIN",
  "action": "PATCH /api/v1/courses/:id",
  "entity": "courses",
  "entity_id": "2c1d…",
  "changes": { "price": 1500000 },
  "status_code": 200,
  "ip": "203.0.113.5",
  "user_agent": "Mozilla/5.0 …",
  "created_at": "…"
}
```

`POST /maintenance/run` → `{ "job_id": "42" }` (Redis ishlamasa `null`).

---

## 18. Socket.io hodisalari (`/learning`)

```ts
import { io } from 'socket.io-client';

export const socket = io('https://back.polarisguide.uz/learning', {
  auth: (cb) => cb({ token: localStorage.getItem('access_token') }),
  transports: ['websocket'],
});

socket.on('connect_error', (err) => {
  if (err.message === 'Unauthorized') {
    // tokenni yangilang, keyin socket.connect()
  }
});
```

Mijoz yuboradigan har hodisa ack bilan javob oladi: `{ ok: true, data }` yoki `{ ok: false, error: { status_code, message } }`.

| Hodisa | Yo'nalish | Payload / ma'lumot |
| ------ | --------- | ------------------ |
| `progress:watch` | → server | `{ lesson_id, from, to, position? }`, ack: `LessonProgress` |
| `progress:get` | → server | `{ lesson_id }`, ack: `LessonProgress` |
| `admin:watch-course` | → server (🛠) | `{ course_id }`, ack: `{ course_id }` |
| `admin:unwatch-course` | → server (🛠) | `{ course_id }` |
| `progress:lesson` | ← server | `LessonProgress` (boshqa tab/qurilmadan ham) |
| `progress:video-completed` | ← server | `{ course_id, lesson_id }` |
| `progress:lesson-completed` | ← server | `{ course_id, lesson_id, next_lesson_id, next_test_id }` |
| `progress:module-test` | ← server | `{ course_id, module_id, test }` |
| `progress:module-completed` | ← server | `{ course_id, module_id, next_lesson_id, next_test_id }` |
| `notification:new` | ← server | `AppNotification` |
| `assignment:submission` | ← server | `Submission` (holat o'zgarganda) |
| `admin:student-progress` | ← server (🛠) | `{ course_id, user_id, lesson_id, module_id, progress, module_test }` |

```ts
socket.emit('progress:watch', { lesson_id, from: 120, to: 135, position: 135 }, (ack) => {
  if (!ack.ok) console.warn(ack.error.message); // masalan 403: kurs to'lanmagan
});

socket.on('notification:new', (n) => {
  showToast(n.title);
  incrementBadge();
});
```

Hodisa nomlari `@nestjs-template/types` da: `LEARNING_WS_EVENTS`, `NOTIFICATION_WS_EVENTS`, `ASSIGNMENT_WS_EVENTS`.

---

## 19. Xizmat endpoint'lari

Bular `/api/v1` ostida emas:

| Method | Path | Kim | Javob |
| ------ | ---- | --- | ----- |
| GET | `/api` | 🌐 | `{ "message": "Hello API" }` |
| GET | `/api/health` | 🌐 | `{ "status": "ok", "timestamp": "…", "uptime": 3600.5, "storage": "up" }` (`storage: "down"` = fayl ombori ishlamayapti, fayl amallari `503`) |
| GET | `/api/docs` | 🌐 | Swagger UI (production'da o'chiq bo'lishi mumkin) |

---

## 20. Xato kodlari

| Kod | Qachon | Frontend nima qiladi |
| --- | ------ | -------------------- |
| `400` | validatsiya, noto'g'ri SMS kod, noto'g'ri `months`, bepul kursni to'lash | `message` ni ko'rsatish |
| `401` | token yo'q yoki muddati o'tgan | `POST /auth/refresh`, bo'lmasa login |
| `403` | ruxsat yo'q; dars/test/vazifa qulflangan; kurs to'lanmagan yoki oy to'lovi kechikkan; urinishlar tugagan; hisob bloklangan | qulf holati yoki to'lov ekrani |
| `404` | topilmadi yoki o'quvchiga ko'rinmaydi | 404 |
| `409` | band (telefon, email, slug); fayl allaqachon bog'langan; kurs allaqachon to'langan; to'lov ayni paytda ketmoqda | `message` ni ko'rsatish |
| `413` | fayl juda katta | hajm chegarasini ko'rsatish |
| `415` | fayl turi mos emas | "Faqat video yuklang" va hokazo |
| `429` | juda ko'p so'rov | biroz kutib qayta urinish |
| `503` | MinIO yoki SMS xizmati ishlamayapti | "Keyinroq urinib ko'ring" |

To'lov bilan bog'liq `403` xabarlari:

| `message` | UI |
| --------- | -- |
| `Course #… is not paid. Buy the course to open its lessons` | kurs sahifasi, "Sotib olish" |
| `Course #… is closed: an installment is overdue. Pay it to continue` | "Hozir to'lash" (navbatdagi oy) |

---

## 21. Barcha endpoint'lar jadvali

Base: `/api/v1`. 🌐 ochiq, 👤 kirgan foydalanuvchi, 🛠 admin, 👑 super-admin.

| Method | Path | Kim |
| ------ | ---- | --- |
| POST | `/auth/register` | 🌐 |
| POST | `/auth/login` | 🌐 |
| POST | `/auth/refresh` | 🌐 |
| POST | `/auth/logout` | 👤 |
| POST | `/auth/password/forgot` | 🌐 |
| POST | `/auth/password/reset` | 🌐 |
| GET | `/users/me` | 👤 |
| GET | `/users` | 🛠 |
| GET | `/users/:id` | 🛠 |
| POST | `/users` | 🛠 |
| PATCH | `/users/:id` | 🛠 |
| GET | `/courses/public` | 🌐 |
| GET | `/courses/public/:idOrSlug` | 🌐 |
| GET | `/courses` | 👤 |
| GET | `/courses/:id` | 👤 |
| POST | `/courses` | 🛠 |
| PATCH | `/courses/:id` | 🛠 |
| DELETE | `/courses/:id` | 🛠 |
| GET | `/modules` | 🛠 |
| GET | `/modules/:id` | 🛠 |
| POST | `/modules` | 🛠 |
| PATCH | `/modules/:id` | 🛠 |
| DELETE | `/modules/:id` | 🛠 |
| GET | `/lessons/:id` | 👤 |
| POST | `/lessons` | 🛠 |
| PATCH | `/lessons/:id` | 🛠 |
| DELETE | `/lessons/:id` | 🛠 |
| GET | `/lessons/:id/video/hls.m3u8` | 👤 |
| POST | `/lessons/:id/video/hls` | 🛠 |
| GET | `/lessons/:id/materials` | 👤 |
| PUT | `/lessons/:id/materials/order` | 🛠 |
| PATCH | `/lessons/materials/:materialId` | 🛠 |
| DELETE | `/lessons/materials/:materialId` | 🛠 |
| GET | `/tests/:id` | 👤 |
| POST | `/tests/:id/attempts` | 👤 |
| GET | `/tests/:id/attempts/me` | 👤 |
| GET | `/tests/:id/attempts/users/:userId` | 🛠 |
| GET | `/tests/:id/full` | 🛠 |
| POST | `/tests` | 🛠 |
| PATCH | `/tests/:id` | 🛠 |
| DELETE | `/tests/:id` | 🛠 |
| PUT | `/tests/:id/points` | 🛠 |
| POST | `/tests/:id/questions` | 🛠 |
| PATCH | `/tests/questions/:questionId` | 🛠 |
| DELETE | `/tests/questions/:questionId` | 🛠 |
| GET | `/progress/lessons/:lessonId` | 👤 |
| POST | `/progress/lessons/:lessonId/watch` | 👤 |
| POST | `/progress/lessons/:lessonId/complete` | 👤 |
| GET | `/progress/courses/:courseId` | 👤 |
| GET | `/progress/courses/:courseId/stats` | 👤 |
| GET | `/progress/courses/:courseId/students` | 🛠 |
| GET | `/progress/courses/:courseId/students/:userId` | 🛠 |
| GET | `/progress/courses/:courseId/students/:userId/stats` | 🛠 |
| GET | `/assignments/modules/:moduleId` | 👤 |
| PUT | `/assignments/modules/:moduleId` | 🛠 |
| DELETE | `/assignments/:id` | 🛠 |
| POST | `/assignments/:id/submissions` | 👤 |
| GET | `/assignments/:id/submissions/me` | 👤 |
| GET | `/assignments/submissions` | 🛠 |
| GET | `/assignments/submissions/:id` | 👤 / 🛠 |
| PATCH | `/assignments/submissions/:id/review` | 🛠 |
| POST | `/assignments/submissions/:id/feedback` | 🛠 |
| PATCH | `/assignments/feedback/:id` | 🛠 |
| DELETE | `/assignments/feedback/:id` | 🛠 |
| POST | `/uploads` | 🛠 |
| POST | `/uploads/presigned` | 🛠 |
| POST | `/uploads/:id/complete` | 🛠 |
| GET | `/uploads/:id` | 🛠 |
| DELETE | `/uploads/:id` | 🛠 |
| POST | `/uploads/multipart` | 👤 |
| POST | `/uploads/multipart/:id/parts` | 👤 |
| GET | `/uploads/multipart/:id/parts` | 👤 |
| POST | `/uploads/multipart/:id/complete` | 👤 |
| DELETE | `/uploads/multipart/:id` | 👤 |
| GET | `/payments/courses/:courseId/access` | 👤 |
| POST | `/payments/checkout` | 👤 |
| POST | `/payments/orders/:id/pay` | 👤 |
| GET | `/payments/orders/my` | 👤 |
| GET | `/payments/orders/:id` | 👤 / 🛠 |
| PATCH | `/payments/orders/:id/cancel` | 👤 |
| GET | `/payments/plans/my` | 👤 |
| GET | `/payments/plans/:id` | 👤 / 🛠 |
| GET | `/payments/orders` | 🛠 |
| POST | `/payments/orders` | 🛠 |
| GET | `/payments/plans` | 🛠 |
| GET | `/payments/transactions` | 🛠 |
| GET | `/payments/click-transactions` | 🛠 |
| POST | `/payments/payme` | Payme serveri |
| POST | `/payments/click/prepare` | Click serveri |
| POST | `/payments/click/complete` | Click serveri |
| GET | `/certificates/courses/:courseId/me` | 👤 |
| GET | `/certificates/courses/:courseId/students/:userId` | 🛠 |
| POST | `/certificates/courses/:courseId/recalculate` | 🛠 |
| GET | `/certificates` | 🛠 |
| PATCH | `/certificates/:id/issue` | 🛠 |
| PATCH | `/certificates/:id/revert` | 🛠 |
| GET | `/notifications` | 👤 |
| GET | `/notifications/unread-count` | 👤 |
| PATCH | `/notifications/:id/read` | 👤 |
| POST | `/notifications/read-all` | 👤 |
| POST | `/notifications/devices` | 👤 |
| DELETE | `/notifications/devices` | 👤 |
| POST | `/notifications/send` | 🛠 |
| GET | `/faqs` | 🌐 |
| GET | `/faqs/all` | 🛠 |
| POST | `/faqs` | 🛠 |
| PUT | `/faqs/order` | 🛠 |
| PATCH | `/faqs/:id` | 🛠 |
| DELETE | `/faqs/:id` | 🛠 |
| GET | `/pages` | 🌐 |
| GET | `/pages/all` | 🛠 |
| GET | `/pages/admin/:id` | 🛠 |
| GET | `/pages/:slug` | 🌐 |
| POST | `/pages` | 🛠 |
| PATCH | `/pages/:id` | 🛠 |
| DELETE | `/pages/:id` | 🛠 |
| GET | `/reports/dashboard` | 🛠 |
| GET | `/reports/students.xlsx` | 🛠 |
| GET | `/audit-logs` | 👑 |
| POST | `/maintenance/run` | 👑 |
