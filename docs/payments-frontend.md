# To'lov (Payme, Click, bo'lib to'lash): frontend uchun qo'llanma

Bu hujjat o'quvchi sayti va admin panelda kurs uchun to'lovni qiladigan frontendchilar uchun. Umumiy qoidalar (base URL, token, pagination, xato javobi) [frontend-api.md](frontend-api.md#1-umumiy-qoidalar) da.
Type'lar `packages/types/src/lib/payments.ts` da (`@nestjs-template/types`): `Order`, `InstallmentPlan`, `InstallmentOption`, `PaymentCheckout`, `CourseAccess`, `AdminOrder`, `AdminInstallmentPlan`, `PaymeTransactionRecord`, `ClickTransactionRecord`.

To'lov tizimlari: **Payme** va **Click**. To'lov turlari: **to'liq** va **bo'lib to'lash** (kurs uchun admin ruxsat bergan oylar soniga, har oy alohida to'lanadi). Kartadan har oy avtomatik yechish (tokenizatsiya) yo'q.

Mundarija:

1. [Qisqacha: to'lov qanday ishlaydi](#1-qisqacha-tolov-qanday-ishlaydi)
2. [Kurs sahifasi va narx bloki](#2-kurs-sahifasi-va-narx-bloki)
3. [To'lovni boshlash](#3-tolovni-boshlash)
4. [To'lov natijasi sahifasi](#4-tolov-natijasi-sahifasi)
5. [Kabinet: "To'lovlarim" va navbatdagi oy](#5-kabinet-tolovlarim-va-navbatdagi-oy)
6. [Darslar yopilishi (403)](#6-darslar-yopilishi-403)
7. [Bildirishnomalar](#7-bildirishnomalar)
8. [Admin panel](#8-admin-panel)
9. [Xatolar](#9-xatolar)
10. [Test qilish (sandbox)](#10-test-qilish-sandbox)

---

## 1. Qisqacha: to'lov qanday ishlaydi

```
Frontend                         Backend                          Payme / Click
   |  POST /payments/checkout  ->   |                                |
   |  <- { order, checkout_url }    |                                |
   |  window.location = checkout_url  ------------------------------> |  karta kiritiladi
   |                                |  <- Payme: Check/Create/Perform |
   |                                |  <- Click: Prepare/Complete     |
   |                                |  order = PAID, kurs ochiladi   |
   |  <---------------- to'lov tizimi o'quvchini qaytaradi (return URL + ?order_id=)
   |  GET /payments/orders/:id  ->  |                                |
   |  <- { status: "PAID" }         |                                |
```

Muhim:

- **To'lov natijasini frontend hal qilmaydi.** Buyurtma `PAID` bo'lishini faqat Payme/Click serveri backend'ga xabar beradi. Return sahifasida URL'dagi hech narsaga ishonmang, holatni API'dan so'rang.
- **Summa serverda.** Frontend narx yubormaydi, faqat `course_id` (va bo'lib to'lashda `months`).
- Barcha summalar **so'mda** (`1500000` = 1 500 000 so'm). Tiyinga o'girish backend ishi.
- Bepul kurs (`price: 0`) to'lovsiz ochiq, unga checkout chaqirilmaydi.
- **Bo'lib to'lash** = reja (`InstallmentPlan`) + har oy uchun alohida buyurtma (`Order`, `installment_number`, `due_date`). Birinchi oy to'langanda kurs ochiladi. Oylar faqat tartib bilan to'lanadi.
- **Kirish server tomonida yopiq.** To'lanmagan kursning darslari, videolari, materiallari, testlari va vazifalari `403` qaytaradi ([6-bo'lim](#6-darslar-yopilishi-403)).

Buyurtma holatlari (`OrderStatus`):

| Holat | Ma'nosi | UI |
| ----- | ------- | -- |
| `PENDING` | to'lov kutilmoqda | "To'lanmagan" / oy uchun "Kutilmoqda" |
| `PAID` | to'langan | "To'langan" (yashil) |
| `CANCELLED` | to'lovsiz yopilgan (o'quvchi bekor qildi, narx o'zgardi, reja bekor bo'ldi) | "Bekor qilingan" (kulrang) |
| `REFUNDED` | to'langan, keyin pul qaytarilgan, kurs yopilgan | "Qaytarilgan" |

Reja holatlari (`InstallmentPlanStatus`): `ACTIVE` (to'lanmoqda), `COMPLETED` (hamma oy to'langan), `CANCELLED` (birinchi to'lovdan oldin bekor qilindi yoki pul qaytarildi).

---

## 2. Kurs sahifasi va narx bloki

**Kirmagan foydalanuvchi** uchun narx va bo'lib to'lash shartlari ochiq API'da: `GET /courses/public/:idOrSlug` → `price`, `installment_months`, `installment_options` (FE-03):

```json
"installment_options": [
  { "months": 3, "first_amount": 500000, "monthly_amount": 500000, "total": 1500000 },
  { "months": 6, "first_amount": 250000, "monthly_amount": 250000, "total": 1500000 }
]
```

Yaxlitlash qoldig'i birinchi oyga qo'shiladi (`1 000 000 / 3` → `333 334 + 333 333 + 333 333`). Bo'sh massiv = faqat to'liq to'lov.

**Kirgan foydalanuvchi** uchun avval kirish holatini so'rang:

```http
GET /payments/courses/:courseId/access
Authorization: Bearer <token>
```

```json
{
  "course_id": "2c1d...",
  "price": 1500000,
  "has_access": false,
  "reason": "not_paid",
  "enrolled_at": null,
  "pending_order": null,
  "plan": null,
  "installment_options": [{ "months": 3, "first_amount": 500000, "monthly_amount": 500000, "total": 1500000 }]
}
```

`reason`: `free` (bepul), `paid` (to'langan yoki reja bo'yicha to'lanmoqda), `staff` (admin), `not_paid`, `overdue` (oy to'lovi muddatidan o'tib ketdi, kurs vaqtincha yopiq).

| Holat | Tugma |
| ----- | ----- |
| `has_access: true` | "O'qishni boshlash". `plan.next_installment` bo'lsa yonida "Keyingi to'lov: 09.01.2027, 500 000 so'm" |
| `reason: "not_paid"`, `pending_order` ham `plan` ham yo'q | "Sotib olish": to'lov turi tanlash oynasi (to'liq yoki `installment_options` dan biri, FE-07) va tizim (Payme/Click, FE-08) |
| `reason: "not_paid"`, `pending_order` bor | "To'lovni davom ettirish" → [checkout](#3-tolovni-boshlash) yoki `POST /payments/orders/:id/pay` |
| `reason: "not_paid"`, `plan` bor (`ACTIVE`, birinchi oy to'lanmagan) | "To'lovni davom ettirish" → `plan.next_installment` ni to'lash |
| `reason: "overdue"` | qizil banner (FE-12): "To'lov muddati o'tdi, kurs vaqtincha yopiq" + "Hozir to'lash" (`plan.next_installment`) |

---

## 3. To'lovni boshlash

```http
POST /payments/checkout
Authorization: Bearer <token>
Content-Type: application/json

{ "course_id": "2c1d...", "months": 3, "provider": "payme", "lang": "uz" }
```

| Maydon | Majburiy | Izoh |
| ------ | -------- | ---- |
| `course_id` | ha | kurs UUID |
| `months` | yo'q | `1` yoki yo'q = to'liq to'lov. Aks holda kursning `installment_months` laridan biri |
| `provider` | yo'q | `payme` (default) yoki `click` |
| `lang` | yo'q | Payme sahifasi tili: `uz` (default), `ru`, `en` |

Javob `200` (`PaymentCheckout`):

```json
{
  "order": {
    "id": "9a7b...",
    "course": { "id": "2c1d...", "title": "Gid tayyorlash kursi" },
    "amount": 500000,
    "status": "PENDING",
    "provider": null,
    "plan_id": "5a67...",
    "installment_number": 1,
    "due_date": "2026-12-09T10:00:00.000Z",
    "paid_at": null,
    "cancelled_at": null,
    "created_at": "2026-12-09T10:00:00.000Z"
  },
  "provider": "payme",
  "checkout_url": "https://checkout.paycom.uz/bT1...==",
  "plan": { "id": "5a67...", "months": 3, "total_amount": 1500000, "installments": [ "...3 ta Order..." ], "next_installment": { "...": "1-oy" } }
}
```

To'liq to'lovda `plan: null`, `order.plan_id: null`. Bo'lib to'lashda `checkout_url` **birinchi oyni** to'laydi, `plan.installments` da hamma oylar sanasi bilan (grafikni darrov ko'rsatish mumkin).

Keyin o'quvchini to'lov sahifasiga yo'naltiring. Iframe yoki popup emas, **o'sha oynada**:

```ts
import type { PaymentCheckout, PaymentProvider } from '@nestjs-template/types';

export async function startPayment(courseId: string, months = 1, provider: PaymentProvider = 'payme'): Promise<void> {
  const { data } = await api.post<PaymentCheckout>('/payments/checkout', { course_id: courseId, months, provider });
  localStorage.setItem('last_order_id', data.order.id);
  window.location.href = data.checkout_url;
}
```

Bilish foydali:

- Checkout'ni bir necha marta bosish xavfsiz. Xuddi shu to'lanmagan buyurtma / reja qaytadi.
- O'quvchi to'lov turini o'zgartirsa (to'liq ↔ bo'lib, 3 oy ↔ 6 oy), eski to'lanmagan buyurtma yoki reja avtomatik `CANCELLED` bo'ladi.
- Admin narxni o'zgartirgan bo'lsa, eski to'lanmagan buyurtma yopilib, yangi narx bilan yangisi ochiladi.
- Tugmani so'rov tugaguncha `disabled` qiling.

---

## 4. To'lov natijasi sahifasi

Payme va Click to'lovdan keyin o'quvchini `PAYME_RETURN_URL` / `CLICK_RETURN_URL` manziliga qaytaradi, masalan `https://polarisguide.uz/payments/result?order_id=9a7b...`. Backend URL'ga `order_id` ni o'zi qo'shadi. Uni oling (bo'lmasa `localStorage` dagi `last_order_id`) va holatni so'rang. URL'dagi ID faqat qaysi buyurtmani so'rashni bildiradi, holat har doim API'dan olinadi:

```http
GET /payments/orders/:id
Authorization: Bearer <token>
```

To'lov tizimi backend'ga to'lovni o'quvchini qaytarishdan biroz keyin tasdiqlashi mumkin, shuning uchun `PENDING` bo'lsa bir necha marta qayta so'rang:

```ts
import type { Order } from '@nestjs-template/types';

export async function waitForPayment(orderId: string): Promise<Order> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const { data } = await api.get<Order>(`/payments/orders/${orderId}`);
    if (data.status !== 'PENDING') return data;
    await new Promise((resolve) => setTimeout(resolve, 3000)); // 10 x 3 s = 30 s
  }
  return (await api.get<Order>(`/payments/orders/${orderId}`)).data;
}
```

Natijani ko'rsatish (FE-09):

| `status` | Sahifa |
| -------- | ------ |
| `PAID` | "To'lov muvaffaqiyatli. Kurs ochildi" (oy to'lovida: "N-oy to'lovi qabul qilindi") + "O'qishni boshlash" (`order.course.id`) |
| `PENDING` (30 s dan keyin ham) | "To'lov kutilmoqda yoki yakunlanmadi" + "Qayta to'lash" (`POST /payments/orders/:id/pay`) va "Kabinetga o'tish" |
| `CANCELLED` / `REFUNDED` | "To'lov bekor qilindi" + "Qayta urinish" |

ID umuman bo'lmasa, `GET /payments/orders/my?limit=1` dan oxirgi buyurtmani oling. Socket ulangan bo'lsa, `PAYMENT_SUCCEEDED` bildirishnomasi ham keladi ([7-bo'lim](#7-bildirishnomalar)).

---

## 5. Kabinet: "To'lovlarim" va navbatdagi oy

**Bo'lib to'lash grafigi** (FE-10):

```http
GET /payments/plans/my
Authorization: Bearer <token>
```

Javob `InstallmentPlan[]` (yangilari birinchi; `ACTIVE` va `COMPLETED`):

```json
[
  {
    "id": "5a67...",
    "course": { "id": "2c1d...", "title": "Gid tayyorlash kursi" },
    "months": 3,
    "total_amount": 1500000,
    "paid_amount": 500000,
    "status": "ACTIVE",
    "installments": [
      { "id": "o1", "installment_number": 1, "amount": 500000, "status": "PAID", "due_date": "2026-12-09T10:00:00.000Z", "paid_at": "2026-12-09T10:03:00.000Z", "...": "..." },
      { "id": "o2", "installment_number": 2, "amount": 500000, "status": "PENDING", "due_date": "2027-01-09T10:00:00.000Z", "...": "..." },
      { "id": "o3", "installment_number": 3, "amount": 500000, "status": "PENDING", "due_date": "2027-02-09T10:00:00.000Z", "...": "..." }
    ],
    "next_installment": { "id": "o2", "installment_number": 2, "...": "..." },
    "is_overdue": false,
    "access_locked": false,
    "created_at": "2026-12-09T10:00:00.000Z",
    "completed_at": null,
    "cancelled_at": null
  }
]
```

- Har oy keyingi oylarning **o'sha kuni**ga to'g'ri keladi (31-sana qisqa oyda oyning oxirgi kuniga suriladi).
- `is_overdue: true`: to'lanmagan oy muddati o'tgan, ogohlantirish banneri ko'rsating (FE-12).
- `access_locked: true`: muddatdan keyin imtiyozli kunlar ham o'tdi (`INSTALLMENT_GRACE_DAYS`, default 3), darslar yopiq.
- Bitta reja: `GET /payments/plans/:id`.

**"Navbatdagi oyni to'lash"** tugmasi (FE-11), faqat `plan.next_installment` uchun:

```http
POST /payments/orders/:orderId/pay
Authorization: Bearer <token>
Content-Type: application/json

{ "provider": "click", "lang": "uz" }
```

Javob `PaymentCheckout`, keyin `window.location.href = checkout_url`. Oylar tartib bilan to'lanadi: 3-oyni 2-oydan oldin to'lab bo'lmaydi (`400`). Shu endpoint to'lanmagan to'liq buyurtma uchun ham ishlaydi.

**Barcha buyurtmalar** (to'liq to'lovlar va oylar):

```http
GET /payments/orders/my?page=1&limit=20
```

**Bekor qilish** (ixtiyoriy tugma, faqat `PENDING` uchun):

```http
PATCH /payments/orders/:id/cancel
```

To'liq buyurtma yopiladi. Oy buyurtmasi uchun **butun reja** yopiladi, lekin faqat birorta oy to'lanmagan bo'lsa (aks holda `400`). To'lov tizimi shu payt to'layotgan bo'lsa `409` ("Bir necha daqiqadan keyin urinib ko'ring").

---

## 6. Darslar yopilishi (403)

To'lanmagan kurs yoki muddati o'tgan oy bo'lsa, quyidagilar `403` qaytaradi (admin uchun hammasi ochiq):

- `GET /lessons/:id`, `GET /lessons/:id/video/hls.m3u8`, dars materiallari;
- progress yozish (`POST /progress/lessons/:id/watch`, socket `progress:watch`), darsni tugatish;
- dars va modul testlari (savollar, urinish yuborish);
- modul vazifasi (ko'rish, video topshirish).

Xabarlar: `Course #... is not paid. Buy the course to open its lessons` yoki `Course #... is closed: an installment is overdue. Pay it to continue`. Frontend `GET /payments/courses/:id/access` dagi `reason` bo'yicha oldindan to'g'ri ekranni ko'rsatishi kerak, `403` faqat zaxira.

Kurs tuzilmasi (`GET /courses/:id`), progress ko'rish va natijalar yopilmaydi: o'quvchi nimani sotib olayotganini va avvalgi natijalarini ko'radi.

---

## 7. Bildirishnomalar

To'lov hodisalari oddiy bildirishnoma sifatida keladi: ro'yxatda (`GET /notifications`), socket'da (`notification:new`) va push'da. Batafsil: [frontend-api.md → Bildirishnomalar](frontend-api.md#11-bildirishnomalar-va-push).

| `type` | Qachon | `data` |
| ------ | ------ | ------ |
| `PAYMENT_SUCCEEDED` | to'lov (yoki oy to'lovi) tasdiqlandi | `{ order_id, course_id, plan_id? }` |
| `PAYMENT_REFUNDED` | pul qaytarildi, kursga kirish yopildi | `{ order_id, course_id }` |
| `PAYMENT_DUE_SOON` | oy to'lovi muddatiga `INSTALLMENT_REMIND_DAYS` (default 3) kun qoldi | `{ order_id, course_id, plan_id }` |
| `PAYMENT_OVERDUE` | oy to'lovi muddati o'tdi (qachon yopilishi matnda) | `{ order_id, course_id, plan_id }` |

Eslatmalar kunlik fon vazifasida yuboriladi, har bir oy uchun bir martadan. Bosilganda: `PAYMENT_SUCCEEDED` → kurs sahifasi, qolganlari → "To'lovlarim" (`plan_id`).

---

## 8. Admin panel

Barchasi `ADMIN` yoki `SUPER_ADMIN` roli bilan.

### Kurs: bo'lib to'lash shartlari (FE-34)

`POST /courses`, `PATCH /courses/:id` da `installment_months: [3, 6]` (2–24 oy, takrorlanmasin). Bo'sh massiv = faqat to'liq to'lov. Oylik summa narxdan avtomatik hisoblanadi.

### Buyurtmalar (FE-38)

```http
GET /payments/orders?status=PAID&course_id=...&plan_id=...&overdue=true&search=aziz&sort_by=paid_at&sort_order=desc
```

| Parametr | Izoh |
| -------- | ---- |
| `status` | `PENDING`, `PAID`, `CANCELLED`, `REFUNDED` |
| `course_id`, `user_id`, `plan_id` | filtrlar |
| `overdue` | `true` = muddati o'tgan to'lanmagan oylar (qarzlar) |
| `search` | xaridor ismi yoki telefoni |
| `sort_by` | `created_at` (default), `paid_at`, `amount`, `due_date` |

Javobdagi har bir qator `AdminOrder`: `Order` + `user`. Bitta buyurtma: `GET /payments/orders/:id`.

### Bo'lib to'lash grafiklari va qarzdorlar (FE-38)

```http
GET /payments/plans?status=ACTIVE&overdue=true&course_id=...&search=aziz
```

`overdue=true` = qarzdorlar (faol reja, muddati o'tgan oy bor). Qator `AdminInstallmentPlan` (`InstallmentPlan` + `user`). Bitta reja: `GET /payments/plans/:id`.

### Dashboard (BE-38)

`GET /reports/dashboard` javobidagi `payments` bloki:

| Maydon | Ma'nosi |
| ------ | ------- |
| `revenue_total`, `revenue_30d`, `paid_orders_30d` | sotuvlar (to'liq to'lovlar va oylar) |
| `pending_orders` | to'lanmagan to'liq buyurtmalar va muddati kelgan oylar |
| `active_installment_plans` | to'lanayotgan rejalar |
| `overdue_installments`, `overdue_amount`, `debtors` | muddati o'tgan oylar, summasi, qarzdor o'quvchilar soni |

### Tranzaksiyalar jurnallari

```http
GET /payments/transactions?state=PERFORMED&order_id=...&search=<payme-id>
GET /payments/click-transactions?state=COMPLETED&order_id=...&search=<click_trans_id>
```

| Payme `state` | Click `state` | Ma'nosi |
| ------------- | ------------- | ------- |
| `CREATED` | `PREPARED` | to'lov tizimi tranzaksiya ochdi, to'lov tugamagan |
| `PERFORMED` | `COMPLETED` | pul yechildi |
| `CANCELLED` | `CANCELLED` | to'lovsiz bekor qilindi |
| `CANCELLED_AFTER_PERFORM` | | to'langandan keyin qaytarildi (faqat Payme orqali) |

### Test buyurtma (Payme uchun)

Payme sandbox'i yoki moderatori `order_id` so'raganda: `POST /payments/orders { "course_id": "...", "user_id": "..." }` (kurs nashr qilinmagan bo'lishi mumkin). Javobda `payme: { account: { "order_id": "..." }, amount }` (tiyinda). Batafsil: [deployment.md](deployment.md#payme-kassasini-ulash).

> Pulni qaytarish admin panelda emas, Payme biznes kabinetida qilinadi. Qaytarilganda buyurtma `REFUNDED` bo'ladi, rejaning qolgan oylari bekor qilinadi va kurs yopiladi.
> Qo'lda (naqd) to'lov va chegirma kiritish (BE-40) hali yo'q.

---

## 9. Xatolar

Xato javobi umumiy shaklda (`ApiErrorResponse`): [frontend-api.md](frontend-api.md#xato-javobi).

| Endpoint | Kod | Sabab | UI |
| -------- | --- | ----- | -- |
| `POST /payments/checkout` | `400` | kurs bepul | tugmani ko'rsatmang (`price === 0`) |
| | `400` | `months` kursda ruxsat etilmagan | faqat `installment_options` ni taklif qiling |
| | `400` | tanlangan to'lov tizimi sozlanmagan | boshqa tizimni taklif qiling / "vaqtincha ishlamayapti" |
| | `404` | kurs yo'q yoki nashr etilmagan | "Kurs topilmadi" |
| | `409` | kurs to'langan yoki reja bo'yicha to'lanmoqda | kursga / "To'lovlarim" ga yo'naltiring |
| | `409` | to'lov tizimi shu payt eski buyurtmani to'layapti | "Bir necha daqiqadan keyin urinib ko'ring" |
| `POST /payments/orders/:id/pay` | `400` | buyurtma `PENDING` emas yoki oldingi oy to'lanmagan | "To'lovlarim" ni yangilang |
| | `409` | kurs allaqachon to'langan | |
| `PATCH /payments/orders/:id/cancel` | `400` | `PENDING` emas yoki rejada to'langan oy bor | |
| | `409` | to'lov tizimi shu payt to'layapti | "Keyinroq urinib ko'ring" |
| darslar, testlar, vazifalar | `403` | kurs to'lanmagan yoki oy muddati o'tgan | [6-bo'lim](#6-darslar-yopilishi-403) |
| hammasi | `401` | token yo'q yoki eskirgan | refresh / login |

Payme/Click sahifasidagi xatolarni (karta rad etildi, mablag' yetmadi) o'sha tizim o'zi ko'rsatadi.

Summani formatlash:

```ts
export const formatSom = (amount: number): string =>
  `${new Intl.NumberFormat('uz-UZ').format(amount)} so'm`; // 1 500 000 so'm
```

---

## 10. Test qilish (sandbox)

- Dev va staging serverlarda Payme **test kassasi** (`checkout.test.paycom.uz`) ishlaydi: haqiqiy pul yechilmaydi. Click'ning test rejimi Click kabinetida beriladi.
- Kurs narxi `0` dan katta bo'lishi kerak, bo'lib to'lash uchun `installment_months` to'ldiriladi.
- Tekshirish: kurs sahifasi → "Sotib olish" (3 oy) → to'lov sahifasi → return sahifasi `PAID` → `access.reason: "paid"` → darslar ochiq → "To'lovlarim" da 1-oy to'langan, 2-oy kutilmoqda → "Navbatdagi oyni to'lash".
- Muddat o'tishini sinash uchun backend'chilardan bazada `due_date` ni orqaga surishni so'rang.
