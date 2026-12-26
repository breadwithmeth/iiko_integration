import type { CartItem, CustomerInput, DeliveryAddress } from "@iiko-call-center/shared";
import type { IikoDeliveryCreateRequest, IikoOrderCreateRequest } from "../types/iiko.js";
import { normalizePhone } from "../lib/phone.js";

interface BuildInput {
  orderId: string;
  externalNumber: string;
  organizationId: string;
  terminalGroupId: string;
  orderTypeId: string;
  priceCategoryId?: string;
  customer: CustomerInput;
  items: CartItem[];
  payment: {
    paymentTypeId: string;
    paymentTypeKind: string;
    sum: number;
  };
}

export class IikoOrderBuilder {
  /** Доставка для /1/deliveries/create. Адрес передаётся только для курьера */
  buildDelivery(input: BuildInput & { deliveryAddress?: DeliveryAddress }): IikoDeliveryCreateRequest {
    const { deliveryAddress: address, customer } = input;
    return {
      organizationId: input.organizationId,
      terminalGroupId: input.terminalGroupId,
      order: {
        id: input.orderId,
        externalNumber: input.externalNumber,
        phone: normalizePhone(customer.phone),
        orderTypeId: input.orderTypeId,
        priceCategoryId: input.priceCategoryId,
        deliveryPoint: address && {
          address: {
            type: "city",
            line1: address.line1,
            flat: address.flat || undefined,
            entrance: address.entrance || undefined,
            floor: address.floor || undefined,
            doorphone: address.doorphone || undefined
          },
          comment: address.comment || undefined
        },
        comment: customer.comment?.trim() || undefined,
        customer: {
          type: "regular",
          // iiko ограничивает имя и фамилию 60 символами, комментарий к позиции — 255
          name: customer.firstName?.slice(0, 60),
          surname: customer.lastName?.slice(0, 60) || undefined,
          email: customer.email || undefined,
          shouldReceiveOrderStatusNotifications: true,
          gender: "NotSpecified"
        },
        guests: { count: 1 },
        items: input.items.map((item) => ({
          type: "Product",
          productId: item.productId,
          price: item.price,
          amount: item.amount,
          productSizeId: item.productSizeId ?? undefined,
          comment: item.comment?.trim().slice(0, 255) || undefined,
          modifiers: item.modifiers?.map((modifier) => ({
            productId: modifier.productId,
            amount: modifier.amount,
            price: modifier.price
          }))
        })),
        payments: [
          {
            paymentTypeKind: input.payment.paymentTypeKind,
            sum: input.payment.sum,
            paymentTypeId: input.payment.paymentTypeId,
            isProcessedExternally: false,
            isFiscalizedExternally: false,
            isPrepay: false
          }
        ],
        chequeAdditionalInfo: { needReceipt: true, isInternetPayment: true }
      },
      createOrderSettings: { checkStopList: true }
    };
  }

  build(input: BuildInput): IikoOrderCreateRequest {
    return {
      organizationId: input.organizationId,
      terminalGroupId: input.terminalGroupId,
      
      order: {
        id: input.orderId,
        externalNumber: input.externalNumber,
        customer: {
          name: input.customer.firstName,
          surname: input.customer.lastName,
          email: input.customer.email,
          comment: input.customer.comment,
          shouldReceivePromoActionsInfo: false,
          shouldReceiveOrderStatusNotifications: true,
          gender: "NotSpecified",
          type: "regular"
        },
        phone: normalizePhone(input.customer.phone),
        guestCount: 1,
        guests: { count: 1 },
        tabName: `Заказ ${input.externalNumber}`,
        menuId: null,
        priceCategoryId: input.priceCategoryId,
        items: input.items.map((item) => ({
          type: "Product",
          productId: item.productId,
          price: item.price,
          amount: item.amount,
          productSizeId: item.productSizeId ?? undefined,
          comment: [item.comment?.trim(), input.customer.comment?.trim()].filter(Boolean).join(" · ") || undefined,
          modifiers: item.modifiers?.map((modifier) => ({
            productId: modifier.productId,
            amount: modifier.amount,
            price: modifier.price
          }))
        })),
        payments: [
          {
            paymentTypeKind: input.payment.paymentTypeKind,
            sum: input.payment.sum,
            paymentTypeId: input.payment.paymentTypeId,
            isProcessedExternally: false,
            isFiscalizedExternally: false,
            isPrepay: false
          }
        ],
        orderTypeId: input.orderTypeId,
        chequeAdditionalInfo: {
          needReceipt: true,
          isInternetPayment: true
        }
      },
      createOrderSettings: {
        servicePrint: true,
        transportToFrontTimeout: 1,
        checkStopList: true
      }
    };
  }
}
