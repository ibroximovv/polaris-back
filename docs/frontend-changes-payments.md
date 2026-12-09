# Frontend uchun o'zgarishlar: to'lov bloki (2026-12-09)

Bu fayl backend'dagi oxirgi o'zgarishlarni frontendchilar uchun qisqa ro'yxat qilib beradi: nima o'zgardi, nimani yangilash kerak. To'liq qo'llanma namunalar bilan [payments-frontend.md](payments-frontend.md) da.

Base URL: `https://back.polarisguide.uz/api/v1` (lokal: `http://localhost:3000/api/v1`). Type'lar `@nestjs-template/types` da yangilangan.

Mundarija:

1. [Albatta tuzatish kerak](#1-albatta-tuzatish-kerak)
2. [Yangi imkoniyatlar](#2-yangi-imkoniyatlar)
3. [Yangi endpoint'lar](#3-yangi-endpointlar)
4. [O'zgargan javoblar (yangi maydonlar)](#4-ozgargan-javoblar-yangi-maydonlar)
5. [Yangi bildirishnomalar](#5-yangi-bildirishnomalar)
6. [Admin panel](#6-admin-panel)
7. [Olib tashlanganlar](#7-olib-tashlanganlar)
8. [Frontend vazifalari (checklist)](#8-frontend-vazifalari-checklist)

---

## 1. Albatta tuzatish kerak

Bu o'zgarishlar mavjud ekranlarning ishlashiga ta'sir qiladi.

### 1.1. To'lanmagan kurs endi serverda yopiq (403)

Ilgari backend darslarni to'lovga qarab yopmasdi. Endi **to'lanmagan pullik kurs** yoki **bo'lib to'lashda oy to'lovi kechikkan** bo'lsa, quyidagilar `403` qaytaradi:

- `GET /lessons/:id`, `GET /lessons/:id/video/hls.m3u8`, dars materiallari;
- progress yozish (`POST /progress/lessons/:id/watch`, socket `progress:watch`) va darsni tugatish;
- dars va modul testlari (ochish, javob yuborish);
- modul vazifasi (ko'rish, video topshirish).

Admin va super-admin uchun hammasi ochiq. Kurs tuzilmasi (`GET /courses/:id`) va progress ko'rish yopilmaydi.

Xato xabarlari:

| `message` | Ma'nosi | UI |
| --------- | ------- | -- |
| `Course #... is not paid. Buy the course to open its lessons` | kurs sotib olinmagan | kurs sahifasiga, "Sotib olish" tugmasiga |
| `Course #... is closed: an installment is overdue. Pay it to continue` | oy to'lovi kechikkan | "Hozir to'lash" (navbatdagi oy) |

**Nima qilish kerak:** kursga kirishdan oldin `GET /payments/courses/:courseId/access` ni so'rang va `has_access` / `reason` bo'yicha ekranni tanlang. `403` faqat zaxira.

### 1.2. `CourseAccess` javobi kengaydi

`GET /payments/courses/:courseId/access`:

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

| Yangi maydon | Izoh |
| ------------ | ---- |
| `reason` | `free`, `paid`, `staff`, `not_paid`, `overdue` |
| `plan` | o'quvchining bo'lib to'lash rejasi (`ACTIVE` yoki `COMPLETED`), bo'lmasa `null` |
| `installment_options` | kursni necha oyga bo'lib to'lash mumkin; `[]` = faqat to'liq |

`pending_order` endi faqat **to'liq** to'lovning to'lanmagan buyurtmasi. Bo'lib to'lashdagi to'lanmagan oy `plan.next_installment` da.

### 1.3. `PaymentCheckout` javobiga maydonlar qo'shildi

`POST /payments/checkout` javobi:

```json
{
  "order": { "...": "to'lanadigan buyurtma (bo'lib to'lashda 1-oy)" },
  "provider": "payme",
  "checkout_url": "https://checkout.paycom.uz/...",
  "plan": null
}
```

`provider` va `plan` yangi. Eski kod (`order`, `checkout_url`) o'zgarishsiz ishlaydi.

### 1.4. Return URL'da `order_id` keladi

To'lovdan qaytgan sahifa endi shunday ochiladi: `https://polarisguide.uz/payments/result?order_id=9a7b...`. Buyurtma ID'sini **URL'dan** oling, `localStorage` faqat zaxira. Holatni har doim `GET /payments/orders/:id` dan so'rang.

> Return sahifasi manzili backend'da `PAYME_RETURN_URL` / `CLICK_RETURN_URL` da turadi. Frontend domeni va yo'lini (`/payments/result`) backend'chilar bilan tasdiqlang.

---

## 2. Yangi imkoniyatlar

### 2.1. Bo'lib to'lash (FE-03, FE-07, FE-10, FE-11, FE-12)

- Admin kursga ruxsat etilgan oylar sonini beradi: `installment_months: [3, 6]`.
- O'quvchi checkout'da `months` ni tanlaydi. Har oy alohida buyurtma (`Order`) bo'ladi, `installment_number` va `due_date` bilan.
- **Birinchi oy to'langanda kurs ochiladi.** Keyingi oylar keyingi oylarning o'sha kuniga to'g'ri keladi (31-sana qisqa oyda oyning oxirgi kuniga suriladi).
- Oylar faqat **tartib bilan** to'lanadi.
- Yaxlitlash qoldig'i birinchi oyga qo'shiladi: `1 000 000 / 3` → `333 334 + 333 333 + 333 333`.
- Oy muddati o'tsa, `is_overdue: true` bo'ladi (ogohlantirish banneri). Yana 3 kun (imtiyozli kunlar) o'tsa, `access_locked: true` bo'ladi va kurs vaqtincha yopiladi. To'lov qilinishi bilan yana ochiladi.
- Qaytarish (refund) bo'lsa, butun reja bekor qilinadi va kurs yopiladi.

### 2.2. Click (FE-08)

Checkout va "navbatdagi oyni to'lash"da `provider: "click"` yuborilsa, `checkout_url` Click sahifasiga (`https://my.click.uz/services/pay?...`) olib boradi. Default `payme`. Tanlangan tizim serverda sozlanmagan bo'lsa `400` (`Online payment with click is not configured`): bu tizim tugmasini yashiring yoki "vaqtincha ishlamayapti" deb ko'rsating.

### 2.3. Ochiq kurs sahifasida narx bloki (FE-03)

`GET /courses/public/:idOrSlug` (login kerak emas) javobiga qo'shildi:

- `installment_months: number[]`
- `installment_options: InstallmentOption[]` (har bir variant uchun birinchi va oylik summa)

---

## 3. Yangi endpoint'lar

| Endpoint | Kim | Nima qiladi |
| -------- | --- | ----------- |
| `POST /payments/orders/:id/pay` `{ provider?, lang? }` | o'quvchi | navbatdagi oyni (yoki to'lanmagan to'liq buyurtmani) to'lash havolasi. Javob `PaymentCheckout` |
| `GET /payments/plans/my` | o'quvchi | mening bo'lib to'lash rejalarim, har oy bilan (`InstallmentPlan[]`) |
| `GET /payments/plans/:id` | egasi yoki admin | bitta reja |
| `GET /payments/plans?status=&course_id=&user_id=&overdue=&search=` | admin | rejalar; `overdue=true` = qarzdorlar |
| `GET /payments/click-transactions?state=&order_id=&search=` | admin | Click tranzaksiyalari jurnali (`search` = raqamli `click_trans_id`) |
| `POST /payments/orders` `{ course_id, user_id?, lang? }` | admin | Payme sandbox/moderatsiyasi uchun test buyurtma; javobda `payme.account` va `payme.amount` (tiyinda) |

`POST /payments/checkout` body'siga yangi ixtiyoriy maydonlar:

| Maydon | Izoh |
| ------ | ---- |
| `months` | `1` yoki yo'q = to'liq; aks holda kursning `installment_months` laridan biri (`400` boshqasi uchun) |
| `provider` | `payme` (default) yoki `click` |

`GET /payments/orders` (admin) query'siga: `plan_id`, `overdue=true` (muddati o'tgan oylar), `sort_by=due_date`.

---

## 4. O'zgargan javoblar (yangi maydonlar)

### `Order`

```ts
export interface Order {
  id: string;
  course: { id: string; title: string };
  amount: number; // so'm
  status: 'PENDING' | 'PAID' | 'CANCELLED' | 'REFUNDED';
  provider: string | null; // "payme" | "click"
  plan_id: string | null; // YANGI: bo'lib to'lash rejasi
  installment_number: number | null; // YANGI: nechanchi oy
  due_date: string | null; // YANGI: to'lov muddati
  paid_at: string | null;
  cancelled_at: string | null;
  created_at: string;
}
```

To'liq to'lovda yangi uchta maydon `null`.

### Yangi type'lar

```ts
export type PaymentProvider = 'payme' | 'click';

export interface InstallmentOption {
  months: number;
  first_amount: number; // so'm, qoldiq shu yerda
  monthly_amount: number;
  total: number;
}

export interface InstallmentPlan {
  id: string;
  course: { id: string; title: string };
  months: number;
  total_amount: number;
  paid_amount: number;
  status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
  installments: Order[]; // oylar tartibda
  next_installment: Order | null; // "Navbatdagi oyni to'lash" shu buyurtma
  is_overdue: boolean; // to'lanmagan oy muddati o'tgan
  access_locked: boolean; // qarz sababli kurs yopiq
  created_at: string;
  completed_at: string | null;
  cancelled_at: string | null;
}

export type CourseAccessReason = 'free' | 'paid' | 'staff' | 'not_paid' | 'overdue';
```

Admin uchun `AdminInstallmentPlan` (`InstallmentPlan` + `user`) va `ClickTransactionRecord`.

### `Course`

`installment_months: number[]` qo'shildi (admin va o'quvchi javoblarida, ochiq sahifada ham).

### Dashboard (`GET /reports/dashboard`)

Yangi `payments` bloki:

```json
"payments": {
  "revenue_total": 45000000,
  "revenue_30d": 12000000,
  "paid_orders_30d": 9,
  "pending_orders": 4,
  "active_installment_plans": 6,
  "overdue_installments": 2,
  "overdue_amount": 1000000,
  "debtors": 2
}
```

---

## 5. Yangi bildirishnomalar

| `type` | Qachon | `data` | Bosilganda |
| ------ | ------ | ------ | ---------- |
| `PAYMENT_DUE_SOON` | oy to'loviga 3 kun qoldi | `{ order_id, course_id, plan_id }` | "To'lovlarim" |
| `PAYMENT_OVERDUE` | oy to'lovi muddati o'tdi (matnda qachon yopilishi yozilgan) | `{ order_id, course_id, plan_id }` | "To'lovlarim", "Hozir to'lash" |

`PAYMENT_SUCCEEDED` endi oy to'lovida ham keladi (matnda "N-oy to'lovi qabul qilindi", `data.plan_id` bilan). Eslatmalar kuniga bir marta, har oy uchun bir martadan yuboriladi.

---

## 6. Admin panel

- **Kurs tahriri (FE-34):** `installment_months` maydoni (2–24 oy, takrorlanmasin). Masalan, "3 oy" va "6 oy" belgilari (checkbox).
- **To'lovlar (FE-38):** buyurtmalar ro'yxatida `overdue=true` filtri; "Bo'lib to'lash" bo'limi (`GET /payments/plans`), "Qarzdorlar" filtri (`overdue=true`); reja kartasida oylar jadvali.
- **Tranzaksiyalar:** Payme (`/payments/transactions`) yonida Click jurnali (`/payments/click-transactions`).
- **Dashboard (FE-33):** `payments` bloki (sotuvlar, kutilayotgan to'lovlar, qarzdorlar).
- Qo'lda (naqd) to'lov va chegirma kiritish (BE-40) hali yo'q.

---

## 7. Olib tashlanganlar

- `/api/todos` (shablondan qolgan namuna) o'chirildi. Frontend uni ishlatgan bo'lsa, olib tashlang.
- `packages/types` dan `Todo`, `CreateTodoDto`, `UpdateTodoDto`, `TodoListResponse` type'lari olib tashlandi.

---

## 8. Frontend vazifalari (checklist)

O'quvchi sayti:

- [ ] Kurs sahifasi va dars sahifalari: `GET /payments/courses/:id/access` → `reason` bo'yicha ekran; `403` ni ushlash.
- [ ] Narx bloki (ochiq sahifa): `installment_options` dan to'liq / bo'lib to'lash variantlari.
- [ ] To'lov oynasi: to'lov turi (to'liq yoki N oy, oylik summa va sanalar) va tizim (Payme / Click); checkout'ga `months`, `provider`.
- [ ] Return sahifasi: `order_id` ni URL'dan olish.
- [ ] "To'lovlarim": `GET /payments/plans/my` bilan grafik (to'langan / kutilayotgan oylar, keyingi to'lov sanasi).
- [ ] "Navbatdagi oyni to'lash" tugmasi: `POST /payments/orders/:id/pay` (`plan.next_installment.id`).
- [ ] Muddati o'tgan to'lov banneri: `plan.is_overdue` / `reason: "overdue"`.
- [ ] Yangi bildirishnomalar: `PAYMENT_DUE_SOON`, `PAYMENT_OVERDUE`.

Admin panel:

- [ ] Kurs formasida `installment_months`.
- [ ] Bo'lib to'lash rejalari ro'yxati va qarzdorlar filtri.
- [ ] Click tranzaksiyalari jurnali.
- [ ] Dashboard'da to'lov ko'rsatkichlari.
