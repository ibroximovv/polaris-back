# To'lov (Payme): frontend uchun qo'llanma

Bu hujjat o'quvchi sayti va admin panelda kurs uchun to'lovni qiladigan frontendchilar uchun. Umumiy qoidalar (base URL, token, pagination, xato javobi) [frontend-api.md](frontend-api.md#1-umumiy-qoidalar) da.
Type'lar `packages/types/src/lib/payments.ts` da (`@nestjs-template/types`): `Order`, `AdminOrder`, `PaymentCheckout`, `CourseAccess`, `PaymeTransactionRecord`.

Hozircha faqat **Payme** va **to'liq to'lov** bor. Click va bo'lib to'lash keyin qo'shiladi.

Mundarija:

1. [Qisqacha: to'lov qanday ishlaydi](#1-qisqacha-tolov-qanday-ishlaydi)
2. [Kurs sahifasi: tugmani to'g'ri ko'rsatish](#2-kurs-sahifasi-tugmani-togri-korsatish)
3. [To'lovni boshlash](#3-tolovni-boshlash)
4. [To'lov natijasi sahifasi](#4-tolov-natijasi-sahifasi)
5. [Kabinet: "To'lovlarim"](#5-kabinet-tolovlarim)
6. [Bildirishnomalar](#6-bildirishnomalar)
7. [Admin panel](#7-admin-panel)
8. [Xatolar](#8-xatolar)
9. [Type'lar](#9-typelar)
10. [Test qilish (sandbox)](#10-test-qilish-sandbox)

---

## 1. Qisqacha: to'lov qanday ishlaydi

```
Frontend                         Backend                          Payme
   |  POST /payments/checkout  ->   |                                |
   |  <- { order, checkout_url }    |                                |
   |  window.location = checkout_url  ------------------------------> |  karta kiritiladi
   |                                |  <- CheckPerform / Create /    |
   |                                |     PerformTransaction         |
   |                                |  order = PAID, kurs ochiladi   |
   |  <------------------------ Payme o'quvchini qaytaradi (return URL)
   |  GET /payments/orders/:id  ->  |                                |
   |  <- { status: "PAID" }         |                                |
```

Muhim:

- **To'lov natijasini frontend hal qilmaydi.** Buyurtma `PAID` bo'lishini faqat Payme serveri backend'ga xabar beradi. Return sahifasida URL'dagi hech narsaga ishonmang, holatni API'dan so'rang.
- **Summa serverda.** Frontend narx yubormaydi, faqat `course_id`. Summa kurs narxidan olinadi.
- Barcha summalar **so'mda** (`1500000` = 1 500 000 so'm). Tiyinga o'girish backend ishi.
- Bepul kurs (`price: 0`) to'lovsiz ochiq, unga checkout chaqirilmaydi.

Buyurtma holatlari (`OrderStatus`):

| Holat | Ma'nosi | UI |
| ----- | ------- | -- |
| `PENDING` | to'lov kutilmoqda | "To'lanmagan", "To'lovni davom ettirish" tugmasi |
| `PAID` | to'langan, kurs ochiq | "To'langan" (yashil) |
| `CANCELLED` | to'lovsiz yopilgan (o'quvchi bekor qildi yoki narx o'zgarib yangisi ochildi) | "Bekor qilingan" (kulrang) |
| `REFUNDED` | to'langan, keyin pul qaytarilgan, kurs yopilgan | "Qaytarilgan" |

---

## 2. Kurs sahifasi: tugmani to'g'ri ko'rsatish

Kirgan foydalanuvchi uchun kurs sahifasida avval kirish holatini so'rang:

```http
GET /payments/courses/:courseId/access
Authorization: Bearer <token>
```

```json
{
  "course_id": "2c1d...",
  "price": 1500000,
  "has_access": false,
  "enrolled_at": null,
  "pending_order": {
    "id": "9a7b...",
    "course": { "id": "2c1d...", "title": "Gid tayyorlash kursi" },
    "amount": 1500000,
    "status": "PENDING",
    "provider": null,
    "paid_at": null,
    "cancelled_at": null,
    "created_at": "2026-12-05T08:00:00.000Z"
  }
}
```

Tugma qoidasi:

| Holat | Tugma |
| ----- | ----- |
| `has_access: true` | "O'qishni boshlash" → kursga o'tadi |
| `has_access: false`, `pending_order: null` | "Sotib olish — 1 500 000 so'm" → [checkout](#3-tolovni-boshlash) |
| `has_access: false`, `pending_order` bor | "To'lovni davom ettirish" → yana [checkout](#3-tolovni-boshlash) (o'sha buyurtma qaytadi) |

Kirmagan foydalanuvchiga narxni ochiq API'dan (`GET /courses/public/:idOrSlug`, `price` maydoni) ko'rsating, tugma esa login sahifasiga olib boradi.

> Hozircha backend dars va progress'ni to'lovga qarab yopmaydi. Frontend `has_access` ga qarab kursga kirishni o'zi cheklashi kerak. Server tomonidagi tekshiruv keyin qo'shiladi.

---

## 3. To'lovni boshlash

```http
POST /payments/checkout
Authorization: Bearer <token>
Content-Type: application/json

{ "course_id": "2c1d...", "lang": "uz" }
```

| Maydon | Majburiy | Izoh |
| ------ | -------- | ---- |
| `course_id` | ha | kurs UUID |
| `lang` | yo'q | Payme sahifasi tili: `uz` (default), `ru`, `en` |

Javob `200`:

```json
{
  "order": {
    "id": "9a7b...",
    "course": { "id": "2c1d...", "title": "Gid tayyorlash kursi" },
    "amount": 1500000,
    "status": "PENDING",
    "provider": null,
    "paid_at": null,
    "cancelled_at": null,
    "created_at": "2026-12-05T08:00:00.000Z"
  },
  "checkout_url": "https://checkout.paycom.uz/bT1...=="
}
```

Keyin o'quvchini Payme sahifasiga yo'naltiring. Iframe yoki popup emas, **o'sha oynada**:

```ts
import type { PaymentCheckout } from '@nestjs-template/types';

export async function startPayment(courseId: string, lang: 'uz' | 'ru' | 'en' = 'uz'): Promise<void> {
  const { data } = await api.post<PaymentCheckout>('/payments/checkout', { course_id: courseId, lang });
  // Return sahifasida qaysi buyurtmani tekshirishni bilish uchun saqlab qo'yamiz.
  localStorage.setItem('last_order_id', data.order.id);
  window.location.href = data.checkout_url;
}
```

Bilish foydali:

- Checkout'ni bir necha marta bosish xavfsiz. To'lanmagan buyurtma bo'lsa o'sha qaytadi, yangisi ochilmaydi.
- Admin narxni o'zgartirgan bo'lsa, eski buyurtma avtomatik `CANCELLED` bo'ladi va yangi narx bilan yangisi ochiladi.
- Tugmani so'rov tugaguncha `disabled` qiling (ikki marta bosilmasin).

---

## 4. To'lov natijasi sahifasi

Payme to'lovdan keyin (yoki "Orqaga" bosilganda) o'quvchini backend'dagi `PAYME_RETURN_URL` manziliga qaytaradi, masalan `https://polaris.uz/payments/result`. Bu sahifa frontend'da bo'ladi. Manzilni backend'chilar bilan kelishib oling.

Payme URL'ga buyurtma ID'sini **qo'shmaydi**, shuning uchun uni `localStorage` dan oling va holatni so'rang:

```http
GET /payments/orders/:id
Authorization: Bearer <token>
```

Javob `Order` (yuqoridagi shakl). Payme backend'ga to'lovni o'quvchini qaytarishdan biroz keyin tasdiqlashi mumkin, shuning uchun `PENDING` bo'lsa bir necha marta qayta so'rang:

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
| `PAID` | "To'lov muvaffaqiyatli. Kurs ochildi" + "O'qishni boshlash" tugmasi (`order.course.id`) |
| `PENDING` (30 s dan keyin ham) | "To'lov kutilmoqda yoki yakunlanmadi" + "Qayta to'lash" (checkout) va "Kabinetga o'tish" |
| `CANCELLED` / `REFUNDED` | "To'lov bekor qilindi" + "Qayta urinish" |

`localStorage` da ID bo'lmasa (boshqa qurilma, tozalangan), `GET /payments/orders/my?limit=1` dan oxirgi buyurtmani oling.

Socket ulangan bo'lsa, so'rashni kutmasdan ham bilish mumkin: to'lov o'tganda `PAYMENT_SUCCEEDED` bildirishnomasi keladi ([6-bo'lim](#6-bildirishnomalar)).

---

## 5. Kabinet: "To'lovlarim"

```http
GET /payments/orders/my?page=1&limit=20
Authorization: Bearer <token>
```

```json
{
  "data": [
    {
      "id": "9a7b...",
      "course": { "id": "2c1d...", "title": "Gid tayyorlash kursi" },
      "amount": 1500000,
      "status": "PAID",
      "provider": "payme",
      "paid_at": "2026-12-05T08:03:12.000Z",
      "cancelled_at": null,
      "created_at": "2026-12-05T08:00:00.000Z"
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 1, "total_pages": 1, "has_next": false, "has_prev": false }
}
```

Yangilari birinchi. `sort_order=asc` bilan teskari tartib.

**To'lanmagan buyurtmani bekor qilish** (ixtiyoriy tugma, faqat `PENDING` uchun):

```http
PATCH /payments/orders/:id/cancel
Authorization: Bearer <token>
```

Javob: yangilangan `Order` (`status: "CANCELLED"`). Agar o'quvchi shu payt Payme sahifasida to'layotgan bo'lsa, `409` qaytadi ("Order is being paid right now"). Bunda "Bir necha daqiqadan keyin urinib ko'ring" deb ko'rsating.

---

## 6. Bildirishnomalar

To'lov hodisalari oddiy bildirishnoma sifatida keladi: ro'yxatda (`GET /notifications`), socket'da (`notification:new`) va push'da. Batafsil: [frontend-api.md → Bildirishnomalar](frontend-api.md#11-bildirishnomalar-va-push).

| `type` | Qachon | `data` |
| ------ | ------ | ------ |
| `PAYMENT_SUCCEEDED` | to'lov tasdiqlandi, kurs ochildi | `{ order_id, course_id }` |
| `PAYMENT_REFUNDED` | pul qaytarildi, kursga kirish yopildi | `{ order_id, course_id }` |

Bosilganda: `PAYMENT_SUCCEEDED` → kurs sahifasi (`course_id`), `PAYMENT_REFUNDED` → "To'lovlarim".

`PAYMENT_SUCCEEDED` kelganda return sahifasidagi kutishni to'xtatib, natijani darrov ko'rsatish mumkin:

```ts
socket.on('notification:new', (notification: AppNotification) => {
  if (notification.type === 'PAYMENT_SUCCEEDED' && notification.data.order_id === currentOrderId) {
    showSuccess();
  }
});
```

---

## 7. Admin panel

Barchasi `ADMIN` yoki `SUPER_ADMIN` roli bilan.

### Buyurtmalar (FE-38)

```http
GET /payments/orders?status=PAID&course_id=...&search=aziz&page=1&limit=20&sort_by=paid_at&sort_order=desc
```

| Parametr | Izoh |
| -------- | ---- |
| `status` | `PENDING`, `PAID`, `CANCELLED`, `REFUNDED` |
| `course_id` | kurs bo'yicha filtr |
| `user_id` | bitta o'quvchining buyurtmalari (o'quvchi kartasi uchun) |
| `search` | xaridor ismi yoki telefoni |
| `sort_by` | `created_at` (default), `paid_at`, `amount` |

Javobdagi har bir qator `AdminOrder`: `Order` + xaridor.

```json
{
  "data": [
    {
      "id": "9a7b...",
      "course": { "id": "2c1d...", "title": "Gid tayyorlash kursi" },
      "user": { "id": "5e4f...", "full_name": "Aziz Karimov", "phone": "+998901234567" },
      "amount": 1500000,
      "status": "PAID",
      "provider": "payme",
      "paid_at": "2026-12-05T08:03:12.000Z",
      "cancelled_at": null,
      "created_at": "2026-12-05T08:00:00.000Z"
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 1, "total_pages": 1, "has_next": false, "has_prev": false }
}
```

Bitta buyurtma: `GET /payments/orders/:id` (admin uchun ham `user` qaytadi).

### Payme tranzaksiyalari jurnali

Buyurtmaning har bir to'lov urinishi (muvaffaqiyatsizlari ham). Muammoni tekshirish va Payme bilan solishtirish uchun.

```http
GET /payments/transactions?state=PERFORMED&order_id=...&search=<payme-id>&page=1
```

```json
{
  "data": [
    {
      "id": "c3d2...",
      "transaction_id": "5f1a2b3c4d5e6f7a8b9c0d1e",
      "order_id": "9a7b...",
      "amount": 1500000,
      "state": "PERFORMED",
      "create_time": "2026-12-05T08:02:40.000Z",
      "perform_time": "2026-12-05T08:03:12.000Z",
      "cancel_time": null,
      "reason": null
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 1, "total_pages": 1, "has_next": false, "has_prev": false }
}
```

| `state` | Ma'nosi |
| ------- | ------- |
| `CREATED` | Payme tranzaksiya ochdi, to'lov hali tugamagan |
| `PERFORMED` | pul yechildi |
| `CANCELLED` | to'lovsiz bekor qilindi (o'quvchi chiqib ketdi, 12 soat o'tdi) |
| `CANCELLED_AFTER_PERFORM` | to'langandan keyin qaytarildi |

`search` faqat Payme tranzaksiya ID'si (`transaction_id`) bo'yicha ishlaydi.

> Pulni qaytarish admin panelda emas, Payme biznes kabinetida qilinadi. Qaytarilganda buyurtma o'zi `REFUNDED` bo'ladi.
> Qo'lda (naqd) to'lov kiritish (BE-40) hali yo'q.

---

## 8. Xatolar

Xato javobi umumiy shaklda (`ApiErrorResponse`): [frontend-api.md](frontend-api.md#xato-javobi).

| Endpoint | Kod | Sabab | UI |
| -------- | --- | ----- | -- |
| `POST /payments/checkout` | `400` | kurs bepul | tugmani ko'rsatmang (`price === 0`) |
| | `400` | onlayn to'lov serverda sozlanmagan | "To'lov vaqtincha ishlamayapti" |
| | `404` | kurs yo'q yoki nashr etilmagan | "Kurs topilmadi" |
| | `409` | kurs allaqachon to'langan | kursga yo'naltiring |
| | `409` | Payme shu payt eski buyurtmani to'layapti (narx o'zgargan holat) | "Bir necha daqiqadan keyin urinib ko'ring" |
| `GET /payments/orders/:id` | `404` | buyurtma yo'q yoki boshqa odamniki | "Buyurtma topilmadi" |
| `PATCH /payments/orders/:id/cancel` | `400` | buyurtma `PENDING` emas | sahifani yangilang |
| | `409` | Payme shu payt to'layapti | "Keyinroq urinib ko'ring" |
| hammasi | `401` | token yo'q yoki eskirgan | refresh / login |
| admin route'lar | `403` | rol yetarli emas | |

Payme sahifasidagi xatolarni (karta rad etildi, mablag' yetmadi) Payme o'zi ko'rsatadi, frontend'ga kelmaydi.

---

## 9. Type'lar

`@nestjs-template/types` dan olish mumkin yoki ko'chirib qo'ying:

```ts
export type OrderStatus = 'PENDING' | 'PAID' | 'CANCELLED' | 'REFUNDED';
export type PaymeLang = 'uz' | 'ru' | 'en';

export interface Order {
  id: string;
  course: { id: string; title: string };
  amount: number; // so'm
  status: OrderStatus;
  provider: string | null; // "payme"
  paid_at: string | null;
  cancelled_at: string | null;
  created_at: string;
}

export interface AdminOrder extends Order {
  user: { id: string; full_name: string; phone: string };
}

export interface PaymentCheckout {
  order: Order;
  checkout_url: string;
}

export interface CourseAccess {
  course_id: string;
  price: number; // so'm, 0 = bepul
  has_access: boolean;
  enrolled_at: string | null;
  pending_order: Order | null;
}

export type PaymeTransactionState = 'CREATED' | 'PERFORMED' | 'CANCELLED' | 'CANCELLED_AFTER_PERFORM';

export interface PaymeTransactionRecord {
  id: string;
  transaction_id: string;
  order_id: string;
  amount: number; // so'm
  state: PaymeTransactionState;
  create_time: string;
  perform_time: string | null;
  cancel_time: string | null;
  reason: number | null;
}
```

Summani formatlash:

```ts
export const formatSom = (amount: number): string =>
  `${new Intl.NumberFormat('uz-UZ').format(amount)} so'm`; // 1 500 000 so'm
```

---

## 10. Test qilish (sandbox)

- Dev va staging serverlarda Payme **test kassasi** (`test.paycom.uz`) ishlaydi: haqiqiy pul yechilmaydi. `checkout_url` ham `https://test.paycom.uz/...` bo'ladi.
- Test kartasi ma'lumotlarini Payme test sahifasining o'zi ko'rsatadi yoki backend'chilardan so'rang.
- Kurs narxi `0` dan katta bo'lishi kerak (admin panelda `price`).
- Tekshirish ketma-ketligi: kurs sahifasi → "Sotib olish" → Payme sahifasi → to'lash → return sahifasi `PAID` ko'rsatadi → `GET /payments/courses/:id/access` da `has_access: true` → "To'lovlarim" da buyurtma bor → bildirishnoma keldi.
