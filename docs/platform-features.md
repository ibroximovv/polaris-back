# Bloklar 03-09: holat (AI va to'lovsiz)

Talablar: [requirements/polaris-frontend-backend-ishlar.pdf](requirements/polaris-frontend-backend-ishlar.pdf).
To'lov (02, BE-05..BE-13, BE-15, BE-40) va AI (BE-26..BE-28, BE-41..BE-45) qismlari hali qilinmagan.

| ID | Vazifa | Holat |
| -- | ------ | ----- |
| BE-14, BE-16, BE-18, BE-19 | Kurs tuzilmasi, ketma-ket ochish, imzolangan havolalar, dars progressi | oldin qilingan |
| BE-15 | Kursni sotib olganini tekshirish | to'lov bloki bilan |
| BE-17 | HLS + CDN | HLS tayyor (720p, bitta sifat). CDN: `MINIO_PUBLIC_URL` orqali |
| BE-20..BE-24 | Testlar | oldin qilingan; natija sertifikatni qayta tekshiradi |
| BE-25 | Bo'laklab, davom ettiriladigan yuklash | `/uploads/multipart` |
| BE-29 | Queue va worker, holat API | SUBMISSIONS queue, `assignment:submission` socket hodisasi |
| BE-30 | Natija, admin ko'rishi va izohi | baholash + vaqt belgili izohlar |
| BE-31 | Xarajat nazorati | davomiylik va urinishlar limiti, talaba fayl hajmi limiti |
| BE-32..BE-34 | Yakuniy ball, loyiqlik, "berildi" | `certificates` |
| BE-35, BE-36, BE-47 | Admin API, rollar | users admin CRUD, `SUPER_ADMIN` |
| BE-37 | Audit log | `audit-logs` |
| BE-38, BE-39 | Dashboard, Excel | `reports` (to'lov ko'rsatkichlarisiz) |
| BE-49 | Bildirishnoma | ilova ichida + socket + FCM push (SMS yo'q) |
| BE-50 | Queue va cron | BullMQ, kunlik `maintenance` |
| BE-51 | Rate limit, proxy | `@nestjs/throttler`, `TRUST_PROXY` |
| BE-48, BE-52, BE-53 | Storage/CDN, monitoring/backup, deploy | o'zgarishsiz (infra qarori kerak) |

## Frontend uchun asosiy oqimlar

**HLS video.** `GET /lessons/:id` dagi `video.hls_status`: `PENDING`/`PROCESSING` bo'lsa oddiy `video.url` ishlatiladi; `READY` bo'lsa `video.hls_url` (API yo'li) hls.js bilan, `xhrSetup` ichida `Authorization: Bearer` qo'shib ochiladi. Segment havolalari `STORAGE_URL_EXPIRES_IN` muddat ishlaydi; muddat tugasa playlist qayta olinadi. Admin xato bo'lsa `POST /lessons/:id/video/hls` bilan qayta ishga tushiradi.

**Amaliy vazifa.**
1. `GET /assignments/modules/:moduleId` (modulning barcha darslari tugagach ochiladi, aks holda 403).
2. `POST /uploads/multipart { file_name, mime_type, size }` → `part_size`, `part_count`.
3. `POST /uploads/multipart/:id/parts { part_numbers }` → har bo'lakni `PUT` qiling, javobdagi `ETag` ni saqlang. Uzilsa `GET /uploads/multipart/:id/parts` qaysilari borligini aytadi.
4. `POST /uploads/multipart/:id/complete { parts: [{ part_number, etag }] }`.
5. `POST /assignments/:id/submissions { upload_id, language }` → `UPLOADED`, keyin socket'da `assignment:submission`: `READY` yoki `FAILED` (urinish hisoblanmaydi).
6. Admin: `GET /assignments/submissions?status=READY`, `PATCH /assignments/submissions/:id/review { score, comment }`, `POST /assignments/submissions/:id/feedback`.

MinIO CORS'da sayt manzilidan `PUT` ruxsat etilishi va `ETag` header ochiq (expose) bo'lishi kerak.

**Sertifikat.** `GET /certificates/courses/:courseId/me` → `NOT_ELIGIBLE | ELIGIBLE | ISSUED`, ballar. Olish manzili va ish vaqti `GET /pages/certificate` sahifasida (admin to'ldiradi). Admin: `GET /certificates`, `PATCH /certificates/:id/issue`.

**Bildirishnomalar.** `GET /notifications`, `GET /notifications/unread-count`, `PATCH /notifications/:id/read`, `POST /notifications/read-all`. Push: sign-in'dan keyin `POST /notifications/devices { token, platform }` (FCM token), chiqishda `DELETE /notifications/devices`. Socket: `notification:new`.

## Ma'lum cheklovlar

- Rate limit hisoblagichi xotirada: bir nechta instance'da har biri alohida sanaydi.
- Redis o'chiq bo'lsa API ishlaydi, lekin navbat ishlari to'xtaydi va jarayon SIGTERM bilan to'xtamaydi.
- HLS, multipart va video tekshiruvi haqiqiy MinIO bilan end-to-end sinalmagan (lokal MinIO yo'q edi). ffmpeg qismi haqiqiy ffmpeg bilan test qilingan.
- Kurs yoki modul o'chirilganda uning dars video/upload fayllari MinIO'da qolib ketishi mumkin (oldingi xatti-harakat; dars o'chirilganda tozalanadi).
