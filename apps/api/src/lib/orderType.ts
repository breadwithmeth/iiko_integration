/** Значения orderServiceType из справочника типов заказа iiko */
const COURIER = "DeliveryByCourier";
const PICKUP = "DeliveryPickUp";

/** Доставка (курьером или самовывоз) — в iiko это отдельная группа методов /deliveries/* */
export const isDelivery = (orderServiceType?: string | null): boolean => orderServiceType === COURIER || orderServiceType === PICKUP;

/** Для курьерской доставки обязателен адрес */
export const isCourierDelivery = (orderServiceType?: string | null): boolean => orderServiceType === COURIER;

export const isSupportedOrderType = (orderServiceType?: string | null): boolean => orderServiceType === "Common" || isDelivery(orderServiceType);
