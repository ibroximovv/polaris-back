# Tanishuv bloki (01): ochiq sahifalar, ro'yxatdan o'tish, SMS kod

Talablar manbasi: [requirements/polaris-frontend-backend-ishlar.pdf](requirements/polaris-frontend-backend-ishlar.pdf), 01 blok (BE-01..BE-04).
Narx va bo'lib to'lash shartlari bu yerda yo'q, ular 02 To'lov blokida qilinadi.

## Holat

| ID | Vazifa | Holat |
| -- | ------ | ----- |
| BE-01 | Kurs ma'lumotlari API | tayyor, narxsiz: `slug`, `subtitle`, `description`, `learning_outcomes`, modullar va dars sonlari |
| BE-02 | Ro'yxatdan o'tish, kirish, parolni tiklash | tayyor: parol SMS kod bilan tiklanadi |
| BE-03 | Telefonni tasdiqlash | tayyor, lekin **majburiy emas**: ro'yxatdan o'tgan foydalanuvchi darhol kiradi |
| BE-04 | FAQ va statik sahifalar | tayyor: `faqs`, `pages` |

## Endpoint'lar (`/api/v1`)

| Endpoint | Kim | Nima qiladi |
| -------- | --- | ----------- |
| `GET /courses/public` | hamma | e'lon qilingan kurslar ro'yxati |
| `GET /courses/public/:idOrSlug` | hamma | kurs sahifasi: tavsif, "nimani o'rganadi", modullar, dars nomlari, `modules_count`, `lessons_count`, `total_video_seconds` |
| `POST /auth/password/forgot { phone }` | hamma | tiklash kodi SMS'da. Ro'yxatda yo'q raqamga ham bir xil javob qaytadi (SMS ketmaydi) |
| `POST /auth/password/reset { phone, code, new_password }` | hamma | yangi parol, barcha sessiyalar (refresh token) bekor bo'ladi, `204` |
| `POST /auth/phone/send-code` | tizimga kirgan | telefonni tasdiqlash kodi |
| `POST /auth/phone/verify { code }` | tizimga kirgan | `phone_verified_at` o'rnatiladi, `User` qaytadi |
| `GET /faqs` | hamma | e'lon qilingan savollar, tartib bo'yicha |
| `GET /faqs/all`, `POST /faqs`, `PATCH`/`DELETE /faqs/:id`, `PUT /faqs/order { faq_ids }` | admin | FAQ boshqaruvi |
| `GET /pages` | hamma | e'lon qilingan sahifalar (kontentsiz, menyu va sitemap uchun) |
| `GET /pages/:slug` | hamma | sahifa (markdown `content`, `meta_title`, `meta_description`) |
| `GET /pages/all`, `GET /pages/admin/:id`, `POST /pages`, `PATCH`/`DELETE /pages/:id` | admin | sahifalar boshqaruvi |

## SMS kodlar

- Kod javobi: `{ expires_in, resend_in, debug_code? }`. `debug_code` faqat `SMS_PROVIDER=log` bo'lsa va production bo'lmasa qaytadi, frontend SMS'siz sinashi uchun.
- Kodning faqat argon2 hash'i saqlanadi (`otp_codes`). Yangi kod shu telefon va maqsad bo'yicha eskisini bekor qiladi, kod bir marta ishlaydi.
- Cheklovlar: `OTP_TTL` (5 daqiqa), `OTP_RESEND_INTERVAL` (60 soniya, oshsa `429`), `OTP_MAX_ATTEMPTS` (5 marta noto'g'ri kiritish).
- SMS yuborilmasa `503` qaytadi va kod o'chiriladi, foydalanuvchi darhol qayta so'rashi mumkin.

### Eskiz'ni yoqish

1. `.env`: `SMS_PROVIDER=eskiz`, `ESKIZ_EMAIL`, `ESKIZ_PASSWORD`, `ESKIZ_FROM` (kabinetdagi jo'natuvchi nomi).
2. Eskiz kabinetida SMS shabloni tasdiqlanadi va `SMS_OTP_TEMPLATE` aynan shu matnga moslanadi (`{code}` o'rniga kod qo'yiladi). Tasdiqlanmagan matnni Eskiz rad etadi.
3. Token (`/auth/login`) xotirada saqlanadi, muddati tugasa (`401`) avtomatik qayta olinadi.

Telefonni tasdiqlashni kirish uchun majburiy qilish keyin alohida qaror: hozir `phone_verified_at` faqat yoziladi.
