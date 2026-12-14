# Serverga o'rnatish (deploy)

Bu qo'llanma Polaris API'ni toza Linux serverga (Ubuntu 22.04/24.04) Docker bilan o'rnatishni bosqichma-bosqich tushuntiradi.
Barcha buyruqlar serverda, `root` yoki `sudo` huquqi bor foydalanuvchi nomidan bajariladi.

## 1. Nima o'rnatiladi

```
                    https://back.polarisguide.uz     https://media.polaris.uz
                              │                          │
                         ┌────┴──────────── nginx ───────┴────┐   (80/443, SSL)
                         │                                    │
                  127.0.0.1:3000                       127.0.0.1:9000
                   ┌──────────┐                        ┌──────────┐
                   │   api    │──────────────────────▶ │  minio   │  fayllar (video, rasm, PDF)
                   │ (NestJS) │                        └──────────┘
                   └──┬────┬──┘
                      │    └────────────▶ redis    navbatlar: cron, HLS, video tekshiruvi
                      └─────────────────▶ postgres asosiy baza
```

| Servis | Vazifasi | Tashqariga ochiqmi |
| ------ | -------- | ------------------ |
| `api` | REST API, socket.io (`/learning`), fon ishlari (BullMQ worker) | nginx orqali `api.` domen |
| `postgres` | baza | yo'q |
| `redis` | navbatlar va cron | yo'q |
| `minio` | fayllar (S3) | nginx orqali `media.` domen (faqat imzolangan havolalar bilan) |
| `migrate` | har deploy'da Prisma migratsiyalarini qo'llab, o'chadi | yo'q |

Fayllar: [`docker-compose.prod.yml`](../docker-compose.prod.yml), [`.env.production.example`](../.env.production.example), [`apps/api/Dockerfile`](../apps/api/Dockerfile).

## 2. Server talablari

- 2 vCPU, 4 GB RAM, 50+ GB disk (videolar ko'p bo'lsa kattaroq disk yoki alohida S3).
  HLS'ga o'girish (ffmpeg) CPU'ni ko'p ishlatadi: bir vaqtda bitta video o'giriladi.
- Ikki subdomen serverning IP'siga yo'naltirilgan (DNS `A` yozuvi): masalan `back.polarisguide.uz` va `media.polaris.uz`.
- 22, 80, 443 portlar ochiq. Boshqa portlar (3000, 5432, 6379, 9000) tashqaridan **yopiq** bo'lishi kerak.

## 3. Docker o'rnatish

```bash
curl -fsSL https://get.docker.com | sh
```

```bash
sudo usermod -aG docker $USER && newgrp docker
```

Tekshirish:

```bash
docker version && docker compose version
```

Firewall:

```bash
sudo ufw allow OpenSSH && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw enable
```

## 4. Kodni olish

```bash
sudo mkdir -p /opt/polaris && sudo chown $USER /opt/polaris && cd /opt/polaris
```

```bash
git clone <repo-url> . && git checkout main
```

## 5. `.env.production` tayyorlash

```bash
cp .env.production.example .env.production && chmod 600 .env.production
```

Har bir `change-me` ni almashtiring. Tasodifiy parol va secret yaratish:

```bash
openssl rand -base64 48 | tr -d '\n/+=' ; echo
```

Eng muhim qiymatlar:

| O'zgaruvchi | Nima yoziladi |
| ----------- | ------------- |
| `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `MINIO_SECRET_KEY` | uzun tasodifiy parollar |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | ikkita **har xil** tasodifiy qator (32+ belgi) |
| `CORS_ORIGINS` | frontend manzillari: `https://polaris.uz,https://admin.polaris.uz` |
| `MINIO_PUBLIC_URL` | `https://media.polaris.uz` (brauzer fayllarni shu manzildan oladi) |
| `TRUST_PROXY` | `1` (nginx orqasida) |
| `SMS_PROVIDER`, `ESKIZ_*`, `SMS_OTP_TEMPLATE` | Eskiz kabinetidagi email, parol, jo'natuvchi va **tasdiqlangan** shablon matni |
| `PAYME_*` | Payme kassasi: merchant ID, kalit, `PAYME_CHECKOUT_URL`, `PAYME_RETURN_URL`. Batafsil: [Payme kassasini ulash](#payme-kassasini-ulash) |
| `PUSH_PROVIDER`, `FCM_*` | Firebase service account JSON'dan (`project_id`, `client_email`, `private_key`). Tayyor bo'lmasa `log` qoldiring |

Barcha o'zgaruvchilar va default qiymatlar: [`.env.example`](../.env.example). API ishga tushishda ularni tekshiradi va xato bo'lsa ro'yxat bilan to'xtaydi.

> **MinIO image haqida.** `minio/minio` image'i ba'zi joylarda yuklab bo'lmaydigan bo'lib qolgan (`pull access denied`).
> Unda `.env.production` da `MINIO_IMAGE=` ga o'zingiz ishonadigan va yuklab bo'ladigan image'ni yozing,
> yoki `minio` servisini olib tashlab, istalgan S3-mos xizmatni ishlating (`api` servisidagi `MINIO_ENDPOINT`, `MINIO_PORT`, `MINIO_USE_SSL` ni o'shanga moslang).

## 6. Ishga tushirish

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

Birinchi build 3–6 daqiqa davom etadi. Keyin holatni tekshiring:

```bash
docker compose -f docker-compose.prod.yml ps
```

`migrate` servisi `Exited (0)` bo'lishi kerak (migratsiyalar qo'llandi), qolganlari `running`/`healthy`.

```bash
curl -s http://127.0.0.1:3000/api/health
```

Javob: `{"status":"ok",...}`. API loglari:

```bash
docker compose -f docker-compose.prod.yml logs -f --tail=100 api
```

Logda quyidagi qatorlar bo'lishi kerak: `Daily maintenance scheduled`, `Application (production) is running`.

## 7. Nginx va SSL

```bash
sudo apt install -y nginx certbot python3-certbot-nginx
```

`/etc/nginx/sites-available/polaris` faylini yarating:

```nginx
# --- API + socket.io ---
server {
    server_name back.polarisguide.uz;

    # POST /api/v1/uploads (multipart) bilan katta fayl yuborilsa kerak.
    # Katta videolar MinIO'ga to'g'ridan-to'g'ri ketadi, ular bu limitga kirmaydi.
    client_max_body_size 200m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # socket.io (WebSocket)
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 300s;
    }
}

# --- Fayllar (MinIO): faqat imzolangan havolalar ishlaydi, bucket yopiq ---
server {
    server_name media.polaris.uz;

    # Videoni bo'lak-bo'lak yuklash (har bo'lak UPLOAD_PART_SIZE_MB, default 10 MB).
    client_max_body_size 1100m;
    proxy_request_buffering off;
    proxy_buffering off;

    location / {
        proxy_pass http://127.0.0.1:9000;
        proxy_http_version 1.1;
        # Imzo Host bo'yicha tekshiriladi: o'zgartirmasdan uzating.
        proxy_set_header Host $http_host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_connect_timeout 300s;
        proxy_send_timeout 300s;
        proxy_read_timeout 300s;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/polaris /etc/nginx/sites-enabled/ && sudo nginx -t && sudo systemctl reload nginx
```

```bash
sudo certbot --nginx -d back.polarisguide.uz -d media.polaris.uz
```

Tekshirish:

```bash
curl -s https://back.polarisguide.uz/api/health
```

### Payme kassasini ulash

Payme serveri API'ga to'g'ridan-to'g'ri so'rov yuboradi (JSON-RPC, Basic auth). Nginx'da alohida sozlash kerak emas, faqat HTTPS ishlashi shart.

**1. Payme biznes kabinetida** (kassa sozlamalari):

| Maydon | Qiymat |
| ------ | ------ |
| Endpoint URL | `https://back.polarisguide.uz/api/v1/payments/payme` |
| Hisob maydoni (account) | nomi `order_id` (= `PAYME_ACCOUNT_FIELD`), turi: matn (UUID, 36 belgi) |
| Kalit | test kalit (sandbox uchun) yoki production kalit, `PAYME_KEY` ga yoziladi |

**2. `.env.production`** da `PAYME_MERCHANT_ID`, `PAYME_KEY` (test kalit), `PAYME_CHECKOUT_URL=https://checkout.test.paycom.uz`, `PAYME_RETURN_URL` (frontend'dagi natija sahifasi, backend unga `?order_id=<id>` qo'shadi). Keyin `api` ni qayta ishga tushiring.

> Ikki xil test manzil bor: `checkout.test.paycom.uz` test **to'lov sahifasi** (`PAYME_CHECKOUT_URL`), `test.paycom.uz` esa **sandbox test'lari** (u yerda merchant ID kiritib, `CheckPerformTransaction`, `CreateTransaction`... stsenariylarini ishga tushirasiz). `PAYME_CHECKOUT_URL=https://test.paycom.uz` bo'lsa, to'lov havolasi sandbox bosh sahifasini ochadi.

Endpoint ishlayotganini tekshirish (kalitsiz so'rov HTTP 200 va `-32504` xato qaytarishi kerak):

```bash
curl -s -X POST https://back.polarisguide.uz/api/v1/payments/payme -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"CheckTransaction","params":{"id":"x"}}'
```

**3. Test buyurtma (`order_id`) yaratish.** Payme sandbox'i va moderatorlar mavjud, to'lanmagan buyurtma ID'si va summasini so'raydi. Admin token bilan:

```bash
curl -s -X POST https://back.polarisguide.uz/api/v1/payments/orders \
  -H "Authorization: Bearer <ADMIN_ACCESS_TOKEN>" -H 'Content-Type: application/json' \
  -d '{"course_id":"<kurs UUID>"}'
```

Javobdagi `payme.account` (`{"order_id": "..."}`) va `payme.amount` (tiyinda) sandbox'ga kiritiladi, `checkout_url` orqali to'lov sahifasini ochib ko'rish mumkin.

- Kurs narxi `0` dan katta bo'lishi kerak. Kurs nashr qilinmagan bo'lishi mumkin: alohida yashirin test kurs yaratib, kichik narx qo'yish qulay.
- Buyurtma admin nomiga ochiladi (`user_id` berilsa, o'sha foydalanuvchiga). To'lanmagan buyurtma bo'lsa o'sha qaytadi.
- To'langan buyurtma qayta to'lanmaydi. Yangi test uchun to'lovni bekor qiling (refund, kurs yopiladi) yoki boshqa `user_id` bering.
- Buyurtmalar va tranzaksiyalar: `GET /api/v1/payments/orders`, `GET /api/v1/payments/transactions` (admin).

**4. Moderatsiyadan keyin** `.env.production` da `PAYME_KEY` ni production kalitga, `PAYME_CHECKOUT_URL` ni `https://checkout.paycom.uz` ga almashtiring va `api` ni qayta ishga tushiring. Logda `Payme sandbox checkout ... is in use` ogohlantirishi yo'qolishi kerak.

### Click kassasini ulash

Click kabinetida servis uchun: Prepare URL `https://back.polarisguide.uz/api/v1/payments/click/prepare`, Complete URL `https://back.polarisguide.uz/api/v1/payments/click/complete`. `.env.production` ga `CLICK_SERVICE_ID`, `CLICK_MERCHANT_ID`, `CLICK_SECRET_KEY` yoziladi. So'rovlar md5 imzo bilan tekshiriladi, nginx sozlash kerak emas. Admin jurnali: `GET /api/v1/payments/click-transactions`.

### MinIO CORS (brauzerdan to'g'ridan-to'g'ri yuklash uchun)

Bo'laklab yuklashda brauzer `PUT` so'rovini `media.` domenga yuboradi va javobdagi `ETag` header'ini o'qiydi.
Compose fayli `MINIO_API_CORS_ALLOW_ORIGIN` ni `CORS_ORIGINS` dan oladi. Brauzerda tekshiring: bo'lak yuklangandan keyin
`response.headers.get('ETag')` bo'sh bo'lmasligi kerak. Bo'sh bo'lsa, `media.` server blokiga qo'shing:

```nginx
add_header Access-Control-Expose-Headers ETag always;
```

## 8. Birinchi super-admin

Eng oson yo'l: seed script'i. U repo ildizidan ishga tushiriladi, `DATABASE_URL` ni `.env` dan (yoki `ENV_FILE` dan) oladi. Parol so'ralganda ekranda ko'rinmaydi.

```bash
SEED_ADMIN_PHONE=+998901234567 SEED_ADMIN_FULL_NAME="Ism Familiya" node scripts/seed-admin.mjs
```

- Bu raqamli foydalanuvchi bo'lmasa, `SUPER_ADMIN` sifatida yaratiladi. Bor bo'lsa, `SUPER_ADMIN` qilinadi, faollashtiriladi va paroli yangilanadi (eski sessiyalar chiqib ketadi).
- Ixtiyoriy: `SEED_ADMIN_PASSWORD` (so'ramaslik uchun), `SEED_ADMIN_ROLE=ADMIN`.
- Script `pg` va `argon2` ni ishlatadi, ya'ni `npm install` qilingan papkada ishlaydi.
Qo'lda yo'l:

1. Saytda (yoki `POST /api/v1/auth/register` bilan) oddiy ro'yxatdan o'ting.
2. Uni super-admin qiling:

```bash
docker compose -f docker-compose.prod.yml exec postgres psql -U polaris -d polaris -c "UPDATE users SET role='SUPER_ADMIN' WHERE phone='+998901234567';"
```

3. Qayta login qiling (rol yangi tokenda keladi). Keyingi admin'larni super-admin admin panelidan yaratadi (`POST /api/v1/users` va `role: "ADMIN"`).

## 9. Yangilash (yangi versiyani chiqarish)

```bash
cd /opt/polaris && git pull && docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

Bu buyruq yangi image'ni build qiladi, `migrate` yangi migratsiyalarni qo'llaydi, keyin `api` qayta ishga tushadi.
Ishlab turgan video job'i tugashi uchun `api` ga 60 soniya beriladi (`stop_grace_period`).

Eski image'larni tozalash:

```bash
docker image prune -f
```

## 10. Zaxira nusxa (backup)

Baza, har kecha soat 02:00 da (`crontab -e`):

```bash
0 2 * * * cd /opt/polaris && docker compose -f docker-compose.prod.yml exec -T postgres pg_dump -U polaris -Fc polaris > /opt/backups/polaris-$(date +\%F).dump && find /opt/backups -name 'polaris-*.dump' -mtime +14 -delete
```

Avval papkani yarating:

```bash
sudo mkdir -p /opt/backups && sudo chown $USER /opt/backups
```

Tiklash:

```bash
docker compose -f docker-compose.prod.yml exec -T postgres pg_restore -U polaris -d polaris --clean < /opt/backups/polaris-2026-12-01.dump
```

Fayllar (MinIO) `polaris_minio-data` volume'da turadi. Ularni boshqa diskka yoki boshqa serverga muntazam nusxalang (masalan `rclone sync`).
Backup'ni boshqa serverda saqlang, aks holda server yo'qolsa backup ham yo'qoladi.

## 11. Kundalik ishlar

| Nima qilish kerak | Buyruq |
| ----------------- | ------ |
| Loglar | `docker compose -f docker-compose.prod.yml logs -f api` |
| Qayta ishga tushirish | `docker compose -f docker-compose.prod.yml restart api` |
| Bazaga kirish | `docker compose -f docker-compose.prod.yml exec postgres psql -U polaris -d polaris` |
| Kunlik tozalashni hozir ishga tushirish | super-admin tokeni bilan `POST /api/v1/maintenance/run` |
| Diskni tekshirish | `df -h && docker system df` |

Kunlik cron (`MAINTENANCE_CRON`, default har kuni 03:00, Toshkent vaqti) eski SMS kodlar va tugallanmagan yuklashlarni tozalaydi,
osilib qolgan video tekshiruvlarini qayta navbatga qo'yadi va sertifikatlarni qayta hisoblaydi.

## 12. Bir nechta server (keyinchalik)

- `CRON_ENABLED=true` faqat **bitta** instance'da bo'ladi.
- Og'ir video ishlarini alohida mashinaga chiqarish: API instance'larida `JOBS_WORKER_ENABLED=false`, worker mashinasida `true`.
- Rate limit hisoblagichi har instance xotirasida saqlanadi: bir nechta instance bo'lsa, umumiy limit shuncha marta yuqoriroq bo'ladi.
- socket.io bir nechta instance'da ishlashi uchun nginx'da sticky session (`ip_hash`) kerak.

## 13. Muammolar va yechimlar

| Belgi | Sabab va yechim |
| ----- | --------------- |
| `api` start'da `Invalid environment configuration` deb to'xtaydi | Xabarda qaysi o'zgaruvchi noto'g'ri yozilgan. `.env.production` ni tuzating |
| `migrate` `Exited (1)` | `docker compose ... logs migrate`. Ko'pincha `POSTGRES_PASSWORD` noto'g'ri yoki baza hali tayyor emas |
| Fayl amallari `503 File storage is unavailable` | 1) `curl -s http://127.0.0.1:3000/api/health`: `"storage": "down"` bo'lsa API MinIO'ga ulana olmayapti. 2) API logida sabab va nimani tekshirish yozilgan: `docker compose ... logs api \| grep -iE "storage\|minio"` (PM2: `pm2 logs`). Masalan `ECONNREFUSED (MinIO is not running ...)` → `docker compose ... logs minio`, MinIO'ni ishga tushiring; `InvalidAccessKeyId` / `SignatureDoesNotMatch` → `MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY` MinIO'dagi `MINIO_ROOT_*` bilan bir xil emas; `NoSuchBucket` / `AccessDenied` → `MINIO_BUCKET` va foydalanuvchi huquqi. MinIO qayta ishlagach API'ni qayta ishga tushirish shart emas: bucket keyingi yuklashda o'zi tekshiriladi va yaratiladi |
| Video havolasi brauzerda `SignatureDoesNotMatch` | `MINIO_PUBLIC_URL` nginx domeniga mos emas yoki nginx `Host` header'ini o'zgartirgan |
| `hls_status: FAILED` | Admin `POST /api/v1/lessons/:id/video/hls` bilan qayta ishga tushiradi. Xato matni `lesson_videos.hls_error` da |
| Loglarda `ECONNREFUSED ...:6379` ko'p | Redis ishlamayapti. API ishlayveradi, lekin cron, HLS va video tekshiruvi to'xtaydi |
| SMS kelmayapti | `SMS_PROVIDER=eskiz` mi, `ESKIZ_*` to'g'rimi, `SMS_OTP_TEMPLATE` Eskiz'da tasdiqlangan matn bilan **bir xil**mi? Log: `SMS to ... failed` |
| Brauzerda `CORS` xatosi | `CORS_ORIGINS` da frontend manzili aniq yozilganmi (`https://`, oxirida `/` siz) |
| Ko'p so'rovda `429 Too many requests` | Kerak bo'lsa `RATE_LIMIT_MAX` / `RATE_LIMIT_AUTH_MAX` ni oshiring. `TRUST_PROXY=1` bo'lmasa hamma foydalanuvchi bitta IP (nginx) bo'lib ko'rinadi |

## 14. PM2 bilan, Docker'siz va domensiz o'rnatish

Domen hali yo'q va loyihani serverda **IP manzil** bilan, PM2 orqali ishga tushirish kerak bo'lsa, shu bo'limni bajaring.
Domen olingandan keyin 7-bo'limdagi nginx + SSL qo'shiladi, qolgani o'zgarmaydi.

Misollarda server IP'si `203.0.113.10`. Uni o'zingiznikiga almashtiring.

```
brauzer ──http://203.0.113.10:3000──▶ API (pm2) ──▶ PostgreSQL, Redis (faqat localhost)
brauzer ──http://203.0.113.10:9000──▶ MinIO        (video va fayllar, imzolangan havolalar)
```

### 14.1. Serverga kirish va paketlar

```bash
ssh root@203.0.113.10
```

```bash
apt update && apt upgrade -y && apt install -y git curl build-essential ffmpeg
```

Node.js 22 va PM2:

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt install -y nodejs && npm install -g pm2
```

```bash
node -v && ffmpeg -version | head -1 && pm2 -v
```

### 14.2. PostgreSQL

```bash
apt install -y postgresql
```

Baza va foydalanuvchi (parolni o'zgartiring):

```bash
sudo -u postgres psql -c "CREATE USER polaris WITH PASSWORD 'KUCHLI_PAROL';" -c "CREATE DATABASE polaris OWNER polaris;"
```

PostgreSQL default holatda faqat `localhost` ni tinglaydi, tashqariga ochish shart emas.

### 14.3. Redis

```bash
apt install -y redis-server
```

`/etc/redis/redis.conf` da quyidagilarni toping va o'zgartiring:

```
bind 127.0.0.1 -::1
requirepass REDIS_PAROLI
```

```bash
systemctl restart redis-server && redis-cli -a REDIS_PAROLI --no-auth-warning ping
```

Javob `PONG` bo'lishi kerak.

### 14.4. MinIO (fayllar)

```bash
curl -fL -o /usr/local/bin/minio https://dl.min.io/server/minio/release/linux-amd64/minio && chmod +x /usr/local/bin/minio
```

> Agar yuklanmasa (MinIO bepul binary va image tarqatishni cheklagan): Go o'rnatib, manbadan yig'ing
> (`go install github.com/minio/minio@latest`, keyin `~/go/bin/minio` ni `/usr/local/bin` ga ko'chiring) yoki istalgan S3-mos xizmatdan foydalaning.

Ma'lumot papkasi va sozlama:

```bash
useradd -r -s /sbin/nologin minio-user && mkdir -p /var/lib/minio && chown minio-user /var/lib/minio
```

`/etc/default/minio` faylini yarating (`MINIO_ROOT_*` ni o'zgartiring):

```
MINIO_ROOT_USER=polaris
MINIO_ROOT_PASSWORD=MINIO_PAROLI_KAMIDA_8_BELGI
MINIO_VOLUMES=/var/lib/minio
MINIO_OPTS="--address :9000 --console-address 127.0.0.1:9001"
MINIO_API_CORS_ALLOW_ORIGIN=*
```

`/etc/systemd/system/minio.service`:

```ini
[Unit]
Description=MinIO
After=network-online.target

[Service]
User=minio-user
EnvironmentFile=/etc/default/minio
ExecStart=/usr/local/bin/minio server $MINIO_OPTS $MINIO_VOLUMES
Restart=always
LimitNOFILE=65536

[Install]
WantedBy=multi-user.target
```

```bash
systemctl daemon-reload && systemctl enable --now minio && curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:9000/minio/health/live
```

Javob `200` bo'lishi kerak. Bucket'ni API birinchi ishga tushganda o'zi yaratadi.

### 14.5. Kodni olish va sozlash

```bash
mkdir -p /opt/polaris && cd /opt/polaris && git clone <repo-url> . && git checkout main
```

```bash
npm ci
```

`npm ci` dev paketlarni ham o'rnatadi: ular build va migratsiya uchun kerak.

`/opt/polaris/.env.production` faylini yarating (`chmod 600 .env.production`). Domen yo'q paytdagi namuna:

```bash
NODE_ENV=production
HOST=0.0.0.0
PORT=3000
API_PREFIX=api
# Frontend qayerdan ochilsa, shu manzil (lokal dev server ham bo'lishi mumkin). Vergul bilan bir nechta.
CORS_ORIGINS=http://203.0.113.10,http://localhost:5173
# nginx yo'q, so'rov to'g'ridan-to'g'ri keladi
TRUST_PROXY=false
LOG_LEVEL=log
LOG_FORMAT=json
# Domen yo'q paytda frontendchilar uchun foydali: http://203.0.113.10:3000/api/docs
SWAGGER_ENABLED=true

DATABASE_URL=postgresql://polaris:KUCHLI_PAROL@localhost:5432/polaris?schema=public

REDIS_HOST=127.0.0.1
REDIS_PORT=6379
REDIS_PASSWORD=REDIS_PAROLI
CRON_ENABLED=true

MINIO_ENDPOINT=127.0.0.1
MINIO_PORT=9000
MINIO_USE_SSL=false
MINIO_ACCESS_KEY=polaris
MINIO_SECRET_KEY=MINIO_PAROLI_KAMIDA_8_BELGI
MINIO_BUCKET=polaris
# Brauzer fayllarni shu manzildan oladi: imzolangan havolalar shunga yasaladi
MINIO_PUBLIC_URL=http://203.0.113.10:9000

# openssl rand -base64 48 bilan ikkita HAR XIL qiymat
JWT_ACCESS_SECRET=...
JWT_REFRESH_SECRET=...

# Eskiz hali sozlanmagan bo'lsa: log (kod logga yoziladi). Production'da javobda debug_code kelmaydi!
SMS_PROVIDER=log
PUSH_PROVIDER=log
```

Qolgan barcha sozlamalar (Eskiz, FCM, limitlar) va ularning default qiymatlari: [`.env.example`](../.env.example).

> `SMS_PROVIDER=log` va `NODE_ENV=production` bo'lsa, SMS kodlar faqat PM2 logida ko'rinadi (`pm2 logs`).
> Test bosqichida kodni javobda olish kerak bo'lsa, vaqtincha `NODE_ENV=development` qiling (lekin keyin albatta `production` ga qaytaring).

### 14.6. Build, migratsiya, ishga tushirish

```bash
cd /opt/polaris && npx nx run api:build
```

```bash
cd apps/api && ENV_FILE=../../.env.production npx prisma migrate deploy && cd ../..
```

```bash
pm2 start ecosystem.config.cjs && pm2 save
```

Server qayta yonganda PM2 avtomatik ishga tushishi uchun (chiqqan buyruqni ham bajaring):

```bash
pm2 startup
```

Tekshirish:

```bash
pm2 status && curl -s http://127.0.0.1:3000/api/health
```

PM2 sozlamasi [`ecosystem.config.cjs`](../ecosystem.config.cjs) da: bitta jarayon (cron ikki marta ishlamasligi uchun), loglar `logs/` papkada, xotira 1 GB dan oshsa qayta ishga tushadi.

### 14.7. Portlarni ochish

```bash
ufw allow OpenSSH && ufw allow 3000/tcp && ufw allow 9000/tcp && ufw enable
```

5432 (Postgres), 6379 (Redis) va 9001 (MinIO konsoli) **ochilmaydi**. MinIO konsoliga SSH tunnel orqali kiring:

```bash
ssh -L 9001:127.0.0.1:9001 root@203.0.113.10
```

Keyin kompyuteringizda `http://localhost:9001` ni oching.

Endi frontend uchun:

| | |
| - | - |
| API | `http://203.0.113.10:3000/api/v1` |
| Swagger | `http://203.0.113.10:3000/api/docs` |
| socket.io | `http://203.0.113.10:3000/learning` |

### 14.8. Birinchi super-admin

Avval oddiy ro'yxatdan o'ting (frontend yoki Swagger: `POST /api/v1/auth/register`), keyin:

```bash
sudo -u postgres psql -d polaris -c "UPDATE users SET role='SUPER_ADMIN' WHERE phone='+998901234567';"
```

Qayta login qiling.

### 14.9. Yangilash

```bash
cd /opt/polaris && git pull && npm ci && npx nx run api:build && (cd apps/api && ENV_FILE=../../.env.production npx prisma migrate deploy) && pm2 reload polaris-api
```

### 14.10. Kundalik buyruqlar

| Nima | Buyruq |
| ---- | ------ |
| Holat | `pm2 status` |
| Loglar (jonli) | `pm2 logs polaris-api` |
| Oxirgi xatolar | `pm2 logs polaris-api --err --lines 100` |
| Qayta ishga tushirish | `pm2 restart polaris-api` |
| Monitoring (CPU, xotira) | `pm2 monit` |
| Baza backup'i | `sudo -u postgres pg_dump -Fc polaris > /opt/backups/polaris-$(date +%F).dump` |

Loglar katta bo'lib ketmasligi uchun:

```bash
pm2 install pm2-logrotate
```

### 14.11. Domensiz ishlashning cheklovlari

- **HTTPS yo'q:** parol va tokenlar ochiq tarmoqda shifrlanmay boradi. Bu faqat test va demo uchun, real foydalanuvchilar domen va SSL bilan ishlaydi.
- **Web push (FCM) ishlamaydi:** brauzer push faqat HTTPS saytda ruxsat beradi. `PUSH_PROVIDER=log` qoldiring. Ilova ichidagi bildirishnomalar va socket ishlayveradi.
- Frontend HTTPS saytda tursa, brauzer `http://` API'ni bloklaydi (mixed content). Frontend ham `http://` da yoki lokal dev serverda bo'lishi kerak.
- MinIO 9000-port orqali to'g'ridan-to'g'ri ochiq. Faqat imzolangan havolalar ishlaydi, bucket yopiq.

### 14.12. Domen olingandan keyin

1. DNS: `api.` va `media.` subdomenlarni server IP'siga yo'naltiring.
2. 7-bo'limdagi nginx config va certbot'ni bajaring (`proxy_pass` lar o'sha: 3000 va 9000).
3. `.env.production`: `CORS_ORIGINS=https://...`, `MINIO_PUBLIC_URL=https://media...`, `TRUST_PROXY=1`, `SWAGGER_ENABLED=false`, `/etc/default/minio` da `MINIO_API_CORS_ALLOW_ORIGIN=https://...`.
4. 3000 va 9000 portlarni yoping (`ufw delete allow 3000/tcp`, `ufw delete allow 9000/tcp`), endi hammasi nginx orqali o'tadi.
5. `systemctl restart minio && pm2 restart polaris-api`.
