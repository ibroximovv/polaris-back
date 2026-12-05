import { PaymeErrorCode } from './payme.constants';
import type { PaymeLocalizedMessage } from './payme.types';

/**
 * A Payme protocol error. Not an HttpException: Payme always expects HTTP 200 with an `error`
 * object in the body, so `PaymeController` turns it into a JSON-RPC error response.
 */
export class PaymeError extends Error {
  constructor(
    readonly code: number,
    readonly localizedMessage: PaymeLocalizedMessage,
    readonly data?: string,
  ) {
    super(localizedMessage.en);
    this.name = 'PaymeError';
  }

  static insufficientPrivileges(): PaymeError {
    return new PaymeError(PaymeErrorCode.INSUFFICIENT_PRIVILEGES, {
      ru: 'Недостаточно привилегий для выполнения метода',
      uz: 'Metodni bajarish uchun huquqlar yetarli emas',
      en: 'Insufficient privileges to perform the method',
    });
  }

  static methodNotFound(method?: string): PaymeError {
    return new PaymeError(
      PaymeErrorCode.METHOD_NOT_FOUND,
      { ru: 'Запрошенный метод не найден', uz: "So'ralgan metod topilmadi", en: 'Requested method was not found' },
      method,
    );
  }

  static invalidRequest(data?: string): PaymeError {
    return new PaymeError(
      PaymeErrorCode.INVALID_REQUEST,
      { ru: 'Неверный формат запроса', uz: "So'rov formati noto'g'ri", en: 'Invalid request format' },
      data,
    );
  }

  static orderNotFound(field: string): PaymeError {
    return new PaymeError(
      PaymeErrorCode.ORDER_NOT_FOUND,
      {
        ru: 'Заказ не найден или недоступен для оплаты',
        uz: "Buyurtma topilmadi yoki to'lov uchun mavjud emas",
        en: 'Order not found or not available for payment',
      },
      field,
    );
  }

  static orderInProgress(field: string): PaymeError {
    return new PaymeError(
      PaymeErrorCode.ORDER_IN_PROGRESS,
      {
        ru: 'Заказ уже обрабатывается другой транзакцией',
        uz: 'Buyurtma allaqachon boshqa tranzaksiyada band',
        en: 'Order is already being processed by another transaction',
      },
      field,
    );
  }

  static orderAlreadyPaid(field: string): PaymeError {
    return new PaymeError(
      PaymeErrorCode.ORDER_ALREADY_PAID,
      { ru: 'Заказ уже оплачен', uz: "Buyurtma allaqachon to'langan", en: 'Order has already been paid' },
      field,
    );
  }

  static invalidAmount(): PaymeError {
    return new PaymeError(PaymeErrorCode.INVALID_AMOUNT, {
      ru: 'Неверная сумма',
      uz: "Noto'g'ri summa",
      en: 'Invalid amount',
    });
  }

  static transactionNotFound(): PaymeError {
    return new PaymeError(PaymeErrorCode.TRANSACTION_NOT_FOUND, {
      ru: 'Транзакция не найдена',
      uz: 'Tranzaksiya topilmadi',
      en: 'Transaction not found',
    });
  }

  static cannotPerform(data?: string): PaymeError {
    return new PaymeError(
      PaymeErrorCode.CANNOT_PERFORM,
      { ru: 'Невозможно выполнить операцию', uz: "Amalni bajarib bo'lmaydi", en: 'Unable to perform operation' },
      data,
    );
  }

  static internal(): PaymeError {
    return new PaymeError(PaymeErrorCode.PARSE_ERROR, {
      ru: 'Внутренняя ошибка сервера',
      uz: 'Serverning ichki xatosi',
      en: 'Internal server error',
    });
  }
}
