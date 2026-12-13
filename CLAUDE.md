# turizm-back

Turizm platformasi uchun backend API. Nx monorepo + NestJS 11, TypeScript, PostgreSQL + Prisma 7.

## Til va muloqot

- Foydalanuvchiga javoblar **o'zbek tilida**. Texnik atamalar (controller, DTO, migration...) o'zgarishsiz qoladi.
- Kod, identifikatorlar, kod ichidagi izohlar, commit xabarlari, branch nomlari: **ingliz tilida**.
- API'ning foydalanuvchiga ko'rinadigan xato xabarlari ham inglizcha bo'ladi. Lokalizatsiya keyinroq alohida hal qilinadi.

## Loyiha xaritasi

```
apps/
  api/                    NestJS ilova (tags: scope:api, type:app)
    src/main.ts           bootstrap: logger, global prefix, ValidationPipe, CORS, swagger
    src/config/envs.ts    BARCHA env o'zgaruvchilar shu yerda o'qiladi va tekshiriladi (`process.env` boshqa joyda ishlatilmaydi)
    src/router/index.ts   BARCHA feature route'lar shu yerda (RouterModule): /api/v1/<path>
    src/common/           base qatlam: BaseService, createCrudController, PaginationQueryDto,
                          AllExceptionsFilter, AppLogger (LOG_* env), RequestLoggerMiddleware
    src/swagger/          setupSwagger (SWAGGER_* env), default /api/docs
    src/upload/           UploadModule + ApiFileUpload/ApiFilesUpload (multer, UPLOAD_* env)
    src/storage/          StorageModule: MinIO (MINIO_* env), presigned upload/download, private bucket
    src/realtime/         RealtimeModule: socket.io namespace /learning (JWT auth, user/admin rooms), RealtimeService
    src/sms/              SmsModule: SmsService.send/sendOtp, transport SMS_PROVIDER (log | eskiz), ESKIZ_* env
    src/push/             PushModule: PushService (FCM HTTP v1, firebase-admin'siz), PUSH_PROVIDER (log | fcm), FCM_* env
    src/media/            MediaModule: FfmpegService (ffprobe, HLS transcode), FFMPEG_* / HLS_* env
    src/security/         rate limit: AppThrottlerGuard (global), @AuthThrottle() (RATE_LIMIT_* env)
    src/jobs/             JobsModule (BullMQ + Redis/ioredis), QUEUES, BaseProcessor, @JobProcessor, addJob (timeout'li)
    src/prisma/           PrismaModule (@Global) + PrismaService (pg driver adapter)
    src/generated/prisma  `prisma generate` natijasi (gitignore'da, qo'lda tahrirlanmaydi)
    prisma/schema.prisma  Prisma schema, prisma/migrations/ migratsiyalar
    prisma.config.ts      Prisma CLI config (.env ni o'zi yuklaydi)
    src/app/              app.module.ts (root), health
    src/modules/<feature> domen modullari shu yerda yaratiladi (qarang: .claude/rules/nestjs-architecture.md)
    tsdown.config.mts     build (oxc/rolldown) -> dist/apps/api/main.cjs
    Dockerfile            multi-stage: builder, migrate (prisma migrate deploy), runner (ffmpeg bilan)
  api-e2e/                Jest + axios e2e testlar (ishlab turgan serverga so'rov yuboradi)
docs/                     loyiha hujjatlari (talablar PDF, o'qish jarayoni), indeks: docs/README.md
packages/
  types/                  umumiy interface/type'lar, import: `@nestjs-template/types` (tags: scope:shared)
```

- **Module boundaries** (`eslint.config.mjs`): `scope:api` faqat `scope:api` va `scope:shared` dan import qila oladi. `scope:shared` faqat `scope:shared` dan import qila oladi. `packages/types` hech qachon NestJS yoki Prisma'ga bog'liq bo'lmasligi kerak.
- Path alias'lar `tsconfig.base.json` da. Yangi alias qo'shilsa, `apps/api/tsdown.config.mts` dagi `alias` ga ham qo'shiladi, aks holda build uni topmaydi.
- `tsconfig` da `strict: false`. Shunga qaramay yangi kodni strict'dek yozing: `any` ishlatmang, null holatlarini tekshiring.

### Domen modullari

| Modul | Holat | Izoh |
| ----- | ----- | ---- |
| `auth` | tayyor | phone + password, JWT access + refresh (rotation). Global `JwtAuthGuard`, ochiq route'lar `@Public()` bilan belgilanadi. Ro'yxatdan o'tish: `full_name`, `phone`, `password` (`email` ixtiyoriy), darhol token. SMS kod (`OtpService`, `otp_codes`) faqat parolni tiklash uchun (`/password/forgot`, `/password/reset`); telefonni tasdiqlash endpoint'lari olib tashlangan |
| `users` | tayyor | `GET /users/me`; admin: ro'yxat (qidiruv, filtr), yaratish, tahrirlash, bloklash. Rollar: USER, ADMIN, SUPER_ADMIN (faqat u staff yaratadi va rol o'zgartiradi) |
| `courses` | tayyor | kurs CRUD (admin), ro'yxat va kurs tuzilmasi (talaba faqat `is_published`). Ochiq sahifa: `GET /courses/public`, `GET /courses/public/:idOrSlug` (slug, subtitle, learning_outcomes, modul/dars sonlari). `price` (so'm, `Decimal`, 0 = bepul), Payme integratsiyasi shu maydonga tayanadi. Muqova: `cover_upload_id` (rasm, `POST /uploads` dan) yoki `cover_url` (havola); javobda `cover` va ko'rsatiladigan `cover_url` |
| `course-modules` | tayyor | kurs modullari CRUD (faqat admin), route `/modules`. Majburiy rasm (`image_upload_id`) va ixtiyoriy fayllar (`file_upload_ids`, `course_module_files`) |
| `lessons` | tayyor | dars, bitta video (`LessonVideo`) va tartiblangan qo'llanmalar (rasm/fayl). Media dars `POST`/`PATCH` body'sida keladi (`video`, `image_upload_ids`, `file_upload_ids`), alohida lesson-media controller yo'q. Talabaga qulflangan dars 403. Yuklangan video MEDIA queue'da HLS'ga o'giriladi (`LessonHlsService`), playlist `GET /lessons/:id/video/hls.m3u8` (imzolangan segmentlar) |
| `lesson-tests` | tayyor | dars testi (ixtiyoriy) yoki modulning yakuniy testi, dinamik ball (`total_points`, savol ballari yoki avtomatik ulush), urinishlar. Baholash faqat serverda, route `/tests` |
| `uploads` | tayyor | barcha fayllar uchun yagona kirish: `POST /uploads` (multipart), presigned + complete (admin). Davom ettiriladigan yuklash `/uploads/multipart` (S3 multipart) hamma uchun: talaba faqat o'z videosi (`SUBMISSION_MAX_FILE_SIZE_MB`). Boshqa modullar faylni `upload_id` bilan bog'laydi (`getAttachable`/`deleteUploads`) |
| `progress` | tayyor | video aniq ko'rilgan soniyalar, dars → modul testi → keyingi modul tartibida ochish, test statistikasi (`ProgressStatsService`), socket.io real-time (`ProgressGateway`). Qoidalar: `docs/learning-flow.md` |
| `faqs` | tayyor | FAQ: ochiq ro'yxat (`GET /faqs`), admin CRUD va tartib (`PUT /faqs/order`) |
| `pages` | tayyor | statik sahifalar (aloqa, sertifikat...): ochiq `GET /pages`, `GET /pages/:slug`, admin CRUD. `all`, `admin` slug'lari band |
| `assignments` | tayyor (AI'siz) | modul amaliy vazifasi, video topshiriq (til, urinishlar, davomiylik), SUBMISSIONS queue'da ffprobe tekshiruvi, admin baholashi va vaqt belgili izohlar (`feedback_items`). AI tahlil keyin |
| `certificates` | tayyor | yakuniy ball (`test_weight`, `certificate_min_score` kursda), loyiqlik avtomatik + bildirishnoma, admin "berildi" belgisi |
| `notifications` | tayyor | ilova ichidagi xabarlar + socket (`notification:new`) + push (FCM), qurilmalar, admin xabari |
| `audit-logs` | tayyor | staff'ning har bir o'zgarishi global interceptor orqali yoziladi; ko'rish faqat SUPER_ADMIN |
| `reports` | tayyor | admin dashboard, `students.xlsx` eksport (exceljs). To'lov ko'rsatkichlari to'lov blokida |
| `payments` | tayyor (Payme, Click, bo'lib to'lash) | buyurtma (`orders`), bo'lib to'lash (`installment_plans`, har oy alohida order `due_date` bilan, kursda `installment_months`), checkout `POST /payments/checkout` (`months`, `provider`), navbatdagi oy `POST /payments/orders/:id/pay`. Payme webhook `POST /payments/payme`, Click `POST /payments/click/prepare|complete` (md5 sign). Umumiy hisob `OrderPaymentService` (markPaid/markRefunded). Kirish: `CourseAccessService` (`access/`, alohida `CourseAccessModule`) progress/assignments'da 403 beradi, muddati o'tgan oyda yopadi (`INSTALLMENT_*`). Eslatmalar `PaymentRemindersService` kunlik cron'da. Admin test buyurtmasi `POST /payments/orders`. Qo'lda to'lov/chegirma (BE-40) yo'q |
| `maintenance` | tayyor | kunlik cron (MAINTENANCE queue): eski OTP/upload'larni tozalash, osilgan topshiriqlarni qayta navbatga qo'yish, sertifikatlarni qayta tekshirish |

Yangi modul qo'shilganda shu jadval yangilanadi.

Rollar: global `RolesGuard` (`JwtAuthGuard` dan keyin). Admin route'lar `@Roles('ADMIN')` bilan belgilanadi, belgilanmagan route har qanday tizimga kirgan foydalanuvchiga ochiq. `SUPER_ADMIN` har qanday rol tekshiruvidan o'tadi; kodda admin tekshiruvi `isStaff(role)` (`modules/auth/roles.ts`) bilan qilinadi, `role === 'ADMIN'` bilan emas. Birinchi super-admin bazada beriladi: `UPDATE users SET role='SUPER_ADMIN' WHERE phone='+998...'`.

### Konfiguratsiya va loglar

- Yangi env o'zgaruvchi: `apps/api/src/config/envs.ts` dagi `Envs` interface va `parseEnvs` ga qo'shiladi, `.env.example` ga namunasi yoziladi. `.env` eng yaqin papkadan (cwd'dan yuqoriga qarab) yoki `ENV_FILE` dan yuklanadi.
- Log darajasi `LOG_LEVEL` (fatal | error | warn | log | debug | verbose), format `LOG_FORMAT` (pretty | json). Kodda `new Logger(MyService.name)` ishlatiladi, `console.log` emas.
- Background job'lar uchun Redis kerak (`REDIS_*`, client: `ioredis`). Queue'lar: MAINTENANCE (cron), MEDIA (HLS), SUBMISSIONS. Redis o'chiq bo'lsa API baribir ishga tushadi (cron fonda ro'yxatdan o'tadi), lekin logda ioredis ulanish xatolari ko'p chiqadi va navbatga qo'shish 5 soniyada xato beradi. Navbatga qo'shish har doim `addJob()` (`src/jobs/enqueue.ts`) orqali, to'g'ridan-to'g'ri `queue.add` emas. Ma'lum muammo: Redis o'chiq bo'lsa jarayon SIGTERM bilan to'xtamaydi (worker'lar yopilishini kutadi).
- Video ishlari uchun serverda `ffmpeg`/`ffprobe` kerak. Cron bitta deployment'da yoqiladi (`CRON_ENABLED`).
- Fayllar MinIO'da (`MINIO_*`, `STORAGE_*`, `MEDIA_*`). MinIO ishlamasa API baribir ishga tushadi (ogohlantirish yoziladi), fayl amallari 503 qaytaradi.
- Yangi fayl qabul qiluvchi joy o'z upload endpoint'ini yaratmaydi: fayl `POST /uploads` dan keladi, modul `UploadsModule` ni import qilib `upload_id` ni `UploadsService.getAttachable()` bilan tekshiradi va egasi o'chirilganda `deleteUploads()` ni chaqiradi.
- WebSocket: global `JwtAuthGuard`/`RolesGuard` `ws` kontekstini ham qo'llab-quvvatlaydi; socket'lar namespace middleware'da autentifikatsiya qilinadi. Yangi gateway `LEARNING_GATEWAY_OPTIONS` va `wsAck`/`parseWsPayload` (`src/realtime/ws.utils.ts`) dan foydalanadi.
- `packages/types` dan runtime qiymat (masalan `LEARNING_WS_EVENTS`) import qilish mumkin: build uni `deps.alwaysBundle` bilan bundle qiladi.

### Ma'lumotlar bazasi

PostgreSQL + Prisma 7 (`prisma-client` generator, `@prisma/adapter-pg`). Bazaga oid har qanday ish uchun `db-migration` skill'idan foydalaning.

- Schema: `apps/api/prisma/schema.prisma`, config: `apps/api/prisma.config.ts`. Prisma buyruqlari `apps/api` papkasidan ishga tushiriladi (`cd apps/api && npx prisma ...`) yoki ildizdan `--config apps/api/prisma.config.ts` bilan.
- Client `npm install` dagi `postinstall` da generate bo'ladi. Schema o'zgarsa: `npx prisma generate`. Import: `../generated/prisma/client` (yoki `src/prisma` barrel).
- `DATABASE_URL` majburiy (`envs.ts`). Lokal baza: PostgreSQL `localhost:5432`, `development` bazasi.
- Lokal DB user'da `CREATEDB` huquqi yo'q, shuning uchun `migrate dev` shadow DB yarata olmaydi (P3014). Yechim: user'ga `CREATEDB` berish yoki bo'sh baza yaratib `SHADOW_DATABASE_URL` ga yozish. `init` migratsiyasi `migrate diff --from-empty` + `migrate deploy` bilan yaratilgan.
- Dockerfile builder bosqichida `prisma generate` ishlaydi. Production'da migratsiyalarni Dockerfile'ning `migrate` bosqichi qo'llaydi (`docker-compose.prod.yml` dagi bir martalik `migrate` servisi, `api` dan oldin). Deploy: `docs/deployment.md`.

## Buyruqlar

Vazifalarni **Nx orqali** ishga tushiring (`npx nx ...`). Nx kesh va bog'liqliklarni o'zi boshqaradi.

| Maqsad | Nx | To'g'ridan-to'g'ri (zaxira) |
| ------ | -- | --------------------------- |
| Dev server | `npx nx run api:serve` | `cd apps/api && npx tsdown --watch` + `node --watch dist/apps/api/main.cjs` |
| Build | `npx nx run api:build` | `cd apps/api && npx tsdown` |
| Unit test | `npx nx run api:test` | `npx jest -c apps/api/jest.config.cts --forceExit` |
| Bitta test fayl | `npx nx run api:test -- faqs` | `npx jest -c apps/api/jest.config.cts faqs` |
| Lint | `npx nx run-many -t lint` | `npx eslint apps/api/src packages/types/src` |
| Typecheck | *(Nx target yo'q)* | `npx tsc -p apps/api/tsconfig.app.json --noEmit` va `npx tsc -p apps/api/tsconfig.spec.json --noEmit` |
| e2e | `npx nx run api-e2e:e2e` | server ishlab turishi kerak |
| Hammasi | `npx nx run-many -t lint test build` | `verify` skill'iga qarang |

- **Typecheck target yo'q.** CI (`.github/workflows/ci.yml`) `typecheck` ni chaqiradi, lekin hozir hech bir loyihada bunday target yo'q. Typecheck har doim `tsc --noEmit` bilan qilinadi.
- **Windows muhiti:** ilgari Smart App Control Nx native binary'ni bloklagan edi (`WorkspaceContext is not a constructor` / `ERR_DLOPEN_FAILED`). Bu xato chiqsa, sozlamani o'zingiz o'zgartirmang. Zaxira buyruqlarga o'ting va foydalanuvchiga xabar bering. Bunday holatda ESLint `@nx/enforce-module-boundaries` qoidasini tashlab ketadi ("No cached ProjectGraph").
- Jest tugagach "worker failed to exit gracefully" ogohlantirishi chiqishi normal holat. `--forceExit` yordam beradi.

## Ish tartibi

1. **Avval o'qing, keyin yozing.** O'zgartirishdan oldin tegishli modul va `packages/types` ni ko'rib chiqing. Mavjud uslubni takrorlang.
2. **Kichik qadamlar.** Bitta vazifa uchun bitta mantiqiy o'zgarish qiling. So'ralmagan refactor qilmang.
3. **O'zgarishdan keyin doim tekshiring:** kamida typecheck va o'zgargan modulning unit testlari. Kattaroq o'zgarishda `verify` skill'ini ishlating. Tekshirilmagan narsani "ishlaydi" deb aytmang. Natijani, xatolar bo'lsa ular bilan birga, aniq yozing.
4. **Har bir yangi service metodiga unit test yoziladi** (`*.spec.ts`, kod bilan yonma-yon).
5. **Git:** commit, push va branch faqat foydalanuvchi so'raganda qilinadi. `main` da bevosita commit qilinmaydi, avval branch ochiladi.
6. **Tegilmaydigan fayllar:** `dist/`, `.nx/`, `node_modules/` qo'lda tahrirlanmaydi. `package-lock.json` faqat `npm install` orqali o'zgaradi. `.env` ga haqiqiy maxfiy ma'lumot yozilmaydi, namunasi `.env.example` da saqlanadi.
7. **Yangi paket** (`npm install ...`) o'rnatishdan oldin foydalanuvchiga nima uchun kerakligini qisqa aytib, roziligini oling.

## Skill'lar va qoidalar

- `.claude/rules/nestjs-architecture.md`: modul tuzilishi va NestJS qoidalari. `apps/api/**` bilan ishlaganda avtomatik yuklanadi.
- `/new-module <nom>`: yangi domen moduli yaratadi.
- `/add-endpoint <modul> <METHOD /path>`: mavjud modulga endpoint qo'shadi.
- `/db-migration <tavsif>`: Prisma schema o'zgarishi va migratsiya.
- `/verify`: typecheck, lint, test va build'ni ketma-ket ishlatib, natijani jadvalda beradi.

<!-- nx configuration start-->
<!-- Leave the start & end comments to automatically receive updates. -->

# General Guidelines for working with Nx

- For navigating/exploring the workspace, invoke the `nx-workspace` skill first - it has patterns for querying projects, targets, and dependencies
- When running tasks (for example build, lint, test, e2e, etc.), always prefer running the task through `nx` (i.e. `nx run`, `nx run-many`, `nx affected`) instead of using the underlying tooling directly
- Prefix nx commands with the workspace's package manager (e.g., `pnpm nx build`, `npm exec nx test`) - avoids using globally installed CLI
- You have access to the Nx MCP server and its tools, use them to help the user
- For Nx plugin best practices, check `node_modules/@nx/<plugin>/PLUGIN.md`. Not all plugins have this file - proceed without it if unavailable.
- NEVER guess CLI flags - always check nx_docs or `--help` first when unsure

## Scaffolding & Generators

- For scaffolding tasks (creating apps, libs, project structure, setup), ALWAYS invoke the `nx-generate` skill FIRST before exploring or calling MCP tools

## When to use nx_docs

- USE for: advanced config options, unfamiliar flags, migration guides, plugin configuration, edge cases
- DON'T USE for: basic generator syntax (`nx g @nx/react:app`), standard commands, things you already know
- The `nx-generate` skill handles generator discovery internally - don't call nx_docs just to look up generator syntax

<!-- nx configuration end-->
