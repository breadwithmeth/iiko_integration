export interface IikoTokenResponse {
  correlationId: string;
  token: string;
}

export interface IikoOrganization {
  id: string;
  name: string;
  country?: string;
  restaurantAddress?: string;
  currencyIsoName?: string;
  isCloud?: boolean;
  defaultCallCenterPaymentTypeId?: string;
  [key: string]: unknown;
}

export interface IikoProduct {
  productId: string;
  name: string;
  type: string;
  productArticle?: string | null;
  code?: string | null;
  description?: string | null;
  parentGroupId?: string | null;
  defaultSalePrice?: number | null;
  images?: Array<{ imageUrl?: string; url?: string }> | null;
  frontImageId?: string | null;
  productSizeId?: string | null;
  modifierSchemaId?: string | null;
  modifierSchemaRedefinitions?: unknown;
  modifiers?: unknown;
  revision?: string | number | null;
  modifiedAt?: string | null;
  [key: string]: unknown;
}

export interface IikoProductGroup {
  id: string;
  name: string;
  parentGroup?: string | null;
  parentGroupId?: string | null;
  [key: string]: unknown;
}

export interface IikoPayment {
  paymentTypeKind: string;
  sum: number;
  paymentTypeId: string;
  isProcessedExternally: boolean;
  isFiscalizedExternally: boolean;
  isPrepay: boolean;
}

export interface IikoOrderItem {
  type: "Product";
  productId: string;
  amount: number;
  price?: number;
  productSizeId?: string | null;
  comment?: string;
  modifiers?: Array<{ productId: string; amount: number; price?: number }>;
}

export interface IikoOrder {
  id: string;
  externalNumber: string;
  customer: {
    name?: string;
    surname?: string;
    email?: string;
    comment?: string;
    shouldReceivePromoActionsInfo?: boolean;
    shouldReceiveOrderStatusNotifications?: boolean;
    gender?: string;
    type?: string;
  };
  phone: string;
  guestCount: number;
  guests: { count: number };
  items: IikoOrderItem[];
  payments: IikoPayment[];
  tabName?: string;
  menuId?: string | null;
  priceCategoryId?: string;
  orderTypeId: string;
  sourceKey?: string;
  externalData?: Array<{ key: string; value: string; isPublic: boolean }>;
  chequeAdditionalInfo?: {
    needReceipt: boolean;
    isInternetPayment: boolean;
  };
}

export interface IikoOrderCreateRequest {
  organizationId: string;
  terminalGroupId: string;
  order: IikoOrder;
  createOrderSettings: {
    servicePrint: boolean;
    transportToFrontTimeout: number;
    checkStopList: boolean;
  };
}

/** Тело /1/deliveries/create */
export interface IikoDeliveryCreateRequest {
  organizationId: string;
  terminalGroupId: string;
  order: {
    id: string;
    externalNumber: string;
    phone: string;
    orderTypeId: string;
    priceCategoryId?: string;
    /** Только для курьера; при самовывозе не передаётся */
    deliveryPoint?: {
      address: { type: "city"; line1: string; flat?: string; entrance?: string; floor?: string; doorphone?: string };
      comment?: string;
    };
    comment?: string;
    customer: { type: "regular"; name?: string; surname?: string; email?: string; shouldReceiveOrderStatusNotifications: boolean; gender: string };
    guests: { count: number };
    items: IikoOrderItem[];
    payments: IikoPayment[];
    chequeAdditionalInfo: { needReceipt: boolean; isInternetPayment: boolean };
  };
  createOrderSettings: { checkStopList: boolean };
}

/** Ответ /1/commands/status */
export interface IikoCommandStatusResponse {
  state: "InProgress" | "Success" | "Error";
  errorReason?: string | null;
  exception?: { message?: string; [key: string]: unknown } | null;
}

export interface IikoOrderCreateResponse {
  correlationId: string;
  orderInfo?: {
    id?: string;
    posId?: string;
    externalNumber?: string;
    organizationId?: string;
    creationStatus?: string;
    errorInfo?: {
      code?: string;
      message?: string;
      description?: string;
    };
  };
}

export interface IikoErrorResponse {
  correlationId?: string;
  errorDescription?: string;
  error?: string;
  message?: string;
  [key: string]: unknown;
}

export interface IikoOrderStatusRequest {
  organizationIds: string[];
  orderIds: string[];
}

export interface IikoOrderStatusResponse {
  correlationId: string;
  orders?: Array<{
    id?: string;
    status?: string;
    creationStatus?: string;
    externalNumber?: string;
    organizationId?: string;
    posId?: string;
    creationDate?: string;
    closeDate?: string;
    sum?: number;
    errorInfo?: {
      code?: string;
      message?: string;
      description?: string;
    } | null;
    /** Данные заказа на кассе; null, пока заказ не создан или если создание не удалось */
    order?: { status?: string; [key: string]: unknown } | null;
    [key: string]: unknown;
  }>;
}

export interface IikoOrderCancelRequest {
  organizationId: string;
  orderId: string;
}

export interface IikoOrderCancelResponse {
  correlationId: string;
  orderInfo?: {
    id?: string;
    externalNumber?: string;
    organizationId?: string;
    cancelStatus?: string;
    errorInfo?: {
      code?: string;
      message?: string;
      description?: string;
    };
  };
}

export interface IikoPrintBillRequest {
  organizationId: string;
  orderId: string;
  chequeAdditionalInfo: {
    needReceipt: boolean;
    isInternetPayment: boolean;
  };
}

export interface IikoPrintBillResponse {
  correlationId: string;
  orderInfo?: {
    id?: string;
    externalNumber?: string;
    organizationId?: string;
    printStatus?: string;
    errorInfo?: {
      code?: string;
      message?: string;
      description?: string;
    };
  };
}

export interface IikoCloseOrderRequest {
  organizationId: string;
  orderId: string;
  chequeAdditionalInfo: {
    needReceipt: boolean;
    isInternetPayment: boolean;
  };
}

export interface IikoCloseOrderResponse {
  correlationId: string;
  orderInfo?: {
    id?: string;
    externalNumber?: string;
    organizationId?: string;
    closeStatus?: string;
    errorInfo?: {
      code?: string;
      message?: string;
      description?: string;
    };
  };
}
