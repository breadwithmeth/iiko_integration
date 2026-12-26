import { prisma } from "../lib/prisma.js";
import { OrderStatus, Prisma } from "@prisma/client";
import { IikoHttpClient } from "./IikoHttpClient.js";
import { IikoAuthService } from "./IikoAuthService.js";
import type { IikoOrderStatusRequest, IikoOrderStatusResponse, IikoOrderCancelRequest, IikoOrderCancelResponse, IikoPrintBillRequest, IikoPrintBillResponse, IikoCloseOrderRequest, IikoCloseOrderResponse, IikoCommandStatusResponse } from "../types/iiko.js";
import { isDelivery } from "../lib/orderType.js";
import { env } from "../lib/env.js";
import type { FastifyBaseLogger } from "fastify";

export type PrintTrigger = "manual" | "auto_creation" | "auto_polling";

export interface PrintBillOptions {
  trigger: PrintTrigger;
  orderId: string;
  iikoOrderId: string;
  organizationId: string;
  userId?: string;
  /** Заказ — доставка, используем методы /deliveries/* */
  delivery?: boolean;
}

/** Итог асинхронной команды iiko */
interface CommandResult {
  correlationId: string;
  state: "Success" | "InProgress" | "Error";
  errorInfo?: { message: string };
}

const COMMAND_POLL_ATTEMPTS = 10;
const COMMAND_POLL_DELAY_MS = 1000;

export interface PrintBillResult {
  success: boolean;
  printStatus?: string;
  errorInfo?: { message?: string; description?: string };
  response?: IikoPrintBillResponse;
  durationMs: number;
}

export class IikoOrderStatusService {
  private readonly client: IikoHttpClient;
  private readonly logger?: FastifyBaseLogger;

  constructor(auth?: IikoAuthService, logger?: FastifyBaseLogger) {
    this.client = new IikoHttpClient(auth || new IikoAuthService());
    this.logger = logger;
  }

  private log(level: "info" | "error" | "warn", msg: string, meta?: Record<string, unknown>) {
    if (this.logger) {
      this.logger[level](meta, msg);
    } else {
      const prefix = level === "error" ? "[ERROR]" : level === "warn" ? "[WARN]" : "[INFO]";
      console[level === "error" ? "error" : "log"](`${prefix} ${msg}`, meta ?? "");
    }
  }

  /**
   * Команды /deliveries/* сразу возвращают только correlationId,
   * поэтому результат узнаём через /commands/status
   */
  private async runDeliveryCommand(path: string, organizationId: string, orderId: string, event: string): Promise<CommandResult> {
    let correlationId = "";
    try {
      ({ correlationId } = await this.client.post<{ correlationId: string }>(path, { organizationId, orderId }, event));
    } catch (error) {
      return { correlationId, state: "Error", errorInfo: { message: error instanceof Error ? error.message : String(error) } };
    }

    for (let attempt = 0; attempt < COMMAND_POLL_ATTEMPTS; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, COMMAND_POLL_DELAY_MS));
      try {
        const status = await this.client.post<IikoCommandStatusResponse>(
          "/1/commands/status",
          { organizationId, correlationId },
          "iiko.command.status",
          { logSuccess: false }
        );
        if (status.state === "Success") return { correlationId, state: "Success" };
        if (status.state === "Error") {
          return { correlationId, state: "Error", errorInfo: { message: status.exception?.message ?? status.errorReason ?? "iiko отклонил команду" } };
        }
      } catch (error) {
        // Команда уже принята: сбой проверки не означает, что она не выполнена
        this.log("warn", "Command status check failed", { correlationId, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return { correlationId, state: "InProgress", errorInfo: { message: "iiko ещё выполняет команду, проверьте заказ через минуту" } };
  }

  /**
   * Check status of a single order via iiko API
   */
  async checkOrderStatus(orderId: string, organizationId: string, delivery = false): Promise<IikoOrderStatusResponse | null> {
    // /deliveries/by_id принимает одну организацию, /order/by_id — список
    const request: IikoOrderStatusRequest | { organizationId: string; orderIds: string[] } = delivery
      ? { organizationId, orderIds: [orderId] }
      : { organizationIds: [organizationId], orderIds: [orderId] };

    console.log(`[CHECK_STATUS] Checking status for order ${orderId} in org ${organizationId}`);

    try {
      const response = await this.client.post<IikoOrderStatusResponse>(
        delivery ? "/1/deliveries/by_id" : "/1/order/by_id",
        request as unknown as Record<string, unknown>,
        "iiko.order.status.check",
        { logSuccess: false }
      );
      
      console.log(`[CHECK_STATUS] Response for order ${orderId}:`, JSON.stringify(response));
      return response;
    } catch (error) {
      // Log error but don't throw - we'll handle it in the caller
      console.error(`[CHECK_STATUS] Failed for order ${orderId}:`, error);
      return null;
    }
  }

  /**
   * Cancel an order via iiko API
   */
  async cancelOrder(orderId: string, organizationId: string, delivery = false): Promise<IikoOrderCancelResponse | null> {
    if (delivery) {
      const result = await this.runDeliveryCommand("/1/deliveries/cancel", organizationId, orderId, "iiko.delivery.cancel");
      return { correlationId: result.correlationId, orderInfo: { id: orderId, cancelStatus: result.state, errorInfo: result.errorInfo } };
    }

    const request: IikoOrderCancelRequest = {
      organizationId,
      orderId
    };

    try {
      return await this.client.post<IikoOrderCancelResponse>(
        "/1/order/cancel",
        request as unknown as Record<string, unknown>,
        "iiko.order.cancel"
      );
    } catch (error) {
      // Log error but don't throw - we'll handle it in the caller
      console.error(`Failed to cancel order ${orderId}:`, error);
      return null;
    }
  }

  /**
   * Print bill/receipt for an order via iiko API
   */
  async printBill(orderId: string, organizationId: string): Promise<IikoPrintBillResponse | null>;
  async printBill(options: PrintBillOptions): Promise<PrintBillResult>;
  async printBill(
    orderIdOrOptions: string | PrintBillOptions,
    organizationId?: string
  ): Promise<IikoPrintBillResponse | null | PrintBillResult> {
    // Handle both old signature (orderId, organizationId) and new signature (options)
    let options: PrintBillOptions;
    if (typeof orderIdOrOptions === "string") {
      // Legacy call - create minimal options
      options = {
        trigger: "manual",
        orderId: orderIdOrOptions,
        iikoOrderId: orderIdOrOptions,
        organizationId: organizationId!,
      };
    } else {
      options = orderIdOrOptions;
    }

    const { trigger, orderId, iikoOrderId, organizationId: orgId, userId } = options;
    const startTime = Date.now();

    if (options.delivery) {
      const result = await this.runDeliveryCommand("/1/deliveries/print_delivery_bill", orgId, iikoOrderId, "iiko.delivery.print_bill");
      return {
        success: result.state === "Success",
        printStatus: result.state,
        errorInfo: result.errorInfo,
        response: { correlationId: result.correlationId },
        durationMs: Date.now() - startTime
      };
    }

    const request: IikoPrintBillRequest = {
      organizationId: orgId,
      orderId: iikoOrderId,
      chequeAdditionalInfo: {
        needReceipt: true,
        isInternetPayment: true
      }
    };

    const logMeta = {
      trigger,
      orderId,
      iikoOrderId,
      organizationId: orgId,
      userId,
      request,
    };

    this.log("info", "Print bill request", logMeta);

    try {
      const response = await this.client.post<IikoPrintBillResponse>(
        "/1/order/print_bill",
        request as unknown as Record<string, unknown>,
        "iiko.order.print_bill"
      );

      const durationMs = Date.now() - startTime;
      const printStatus = response?.orderInfo?.printStatus;
      const errorInfo = response?.orderInfo?.errorInfo;
      const success = printStatus === "Success" || printStatus === "Printed";

      const responseMeta = {
        ...logMeta,
        printStatus,
        errorInfo,
        success,
        durationMs,
        response,
      };

      if (success) {
        this.log("info", "Print bill succeeded", responseMeta);
      } else {
        this.log("warn", "Print bill failed or no status", responseMeta);
      }

      // Return new structured result if called with options
      if (typeof orderIdOrOptions !== "string") {
        return {
          success,
          printStatus,
          errorInfo,
          response,
          durationMs,
        };
      }

      return response;
    } catch (error) {
      const durationMs = Date.now() - startTime;
      const errorMeta = {
        ...logMeta,
        error: error instanceof Error ? error.message : String(error),
        durationMs,
      };
      this.log("error", "Print bill request failed", errorMeta);
      
      if (typeof orderIdOrOptions !== "string") {
        return {
          success: false,
          errorInfo: { message: error instanceof Error ? error.message : "Unknown error" },
          durationMs,
        };
      }
      
      return null;
    }
  }

  /**
   * Close an order via iiko API
   */
  async closeOrder(orderId: string, organizationId: string, delivery = false): Promise<IikoCloseOrderResponse | null> {
    if (delivery) {
      const result = await this.runDeliveryCommand("/1/deliveries/close", organizationId, orderId, "iiko.delivery.close");
      return { correlationId: result.correlationId, orderInfo: { id: orderId, closeStatus: result.state, errorInfo: result.errorInfo } };
    }

    const request: IikoCloseOrderRequest = {
      organizationId,
      orderId,
      chequeAdditionalInfo: {
        needReceipt: true,
        isInternetPayment: true
      }
    };

    console.log(`[CLOSE_ORDER] Sending request for order ${orderId}:`, JSON.stringify(request));

    try {
      const response = await this.client.post<IikoCloseOrderResponse>(
        "/1/order/close",
        request as unknown as Record<string, unknown>,
        "iiko.order.close"
      );
      
      console.log(`[CLOSE_ORDER] Response for order ${orderId}:`, JSON.stringify(response));
      return response;
    } catch (error) {
      // Log error but don't throw - we'll handle it in the caller
      console.error(`[CLOSE_ORDER] Failed for order ${orderId}:`, error);
      return null;
    }
  }

  /**
   * Update order status in database based on iiko response
   */
  async updateOrderStatus(orderId: string, iikoOrderId: string, organizationId: string): Promise<void> {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { orderType: { select: { orderServiceType: true } } }
    });

    if (!order) {
      console.log(`Order ${orderId} not found in database`);
      return;
    }

    const delivery = isDelivery(order.orderType?.orderServiceType);
    const response = await this.checkOrderStatus(iikoOrderId, organizationId, delivery);

    if (!response?.orders?.[0]) {
      console.log(`No status info for order ${iikoOrderId}`);
      return;
    }

    const iikoOrder = response.orders[0];

    // Map iiko order status to our internal status
    // iiko status values: "New", "Bill", "Closed", "Deleted", etc.
    // creationStatus values: "Success", "InProgress", "Error"
    // Статус заказа приходит во вложенном объекте order
    const iikoStatus = iikoOrder.order?.status ?? iikoOrder.status;
    const creationStatus = iikoOrder.creationStatus as string | undefined;
    
    // First try to map from actual order status, fall back to creationStatus
    const status = this.mapIikoOrderStatus(iikoStatus) ?? this.mapCreationStatus(creationStatus);

    // Check if status changed to CREATED (was not CREATED before)
    const wasCreated = order.status === "CREATED";
    const isNowCreated = status === "CREATED";
    // Доставку не печатаем и не закрываем автоматически: её ещё нужно приготовить и отвезти
    const shouldTriggerPrintBill = isNowCreated && !wasCreated && !delivery;

    // Also check if order became CLOSED
    const wasClosed = order.status === "CLOSED";
    const isNowClosed = status === "CLOSED";
    const shouldUpdateClosed = isNowClosed && !wasClosed;

    await prisma.order.update({
      where: { id: orderId },
      data: {
        status,
        iikoStatus: iikoStatus ?? creationStatus,
        ...(status === OrderStatus.FAILED
          ? { errorMessage: iikoOrder.errorInfo?.message ?? iikoOrder.errorInfo?.description ?? "iiko creation status is Error" }
          : {}),
        lastStatusCheckAt: new Date(),
        lastStatusResponse: response as unknown as Prisma.InputJsonValue
      }
    });

    console.log(`Updated order ${orderId} status to ${status} (iiko status: ${iikoStatus}, creationStatus: ${creationStatus})`);

    // Trigger print bill when order becomes CREATED
    if (shouldTriggerPrintBill && order.organizationId) {
      // Get organization iikoId
      const organization = await prisma.organization.findUnique({
        where: { id: order.organizationId },
        select: { iikoId: true }
      });
      
      if (organization?.iikoId) {
        this.log("info", "Order became CREATED, triggering auto print bill", {
          trigger: "auto_polling",
          orderId,
          iikoOrderId,
          organizationId: organization.iikoId,
        });
        
        this.printBill({
          trigger: "auto_polling",
          orderId,
          iikoOrderId,
          organizationId: organization.iikoId,
        }).then(printResult => {
            const printSuccess = printResult.success;
            
            this.log("info", "Auto print bill completed", {
              trigger: "auto_polling",
              orderId,
              iikoOrderId,
              printSuccess,
              printStatus: printResult.printStatus,
              durationMs: printResult.durationMs,
            });
            
            // Always try to close order after print bill attempt (success or failure)
            // Wait 10 seconds if print succeeded, 5 seconds if failed
            const delay = printSuccess ? 10000 : 5000;
            this.log("info", "Scheduling close order", {
              trigger: "auto_polling",
              orderId,
              iikoOrderId,
              delayMs: delay,
              printSuccess,
            });
            
            setTimeout(() => {
              this.closeOrder(iikoOrderId, organization.iikoId!)
                .then(closeResponse => {
                  if (closeResponse) {
                    const closeSuccess = closeResponse.orderInfo?.closeStatus === "Success" || closeResponse.orderInfo?.closeStatus === "Closed";
                    this.log("info", "Close order completed", {
                      trigger: "auto_polling",
                      orderId,
                      iikoOrderId,
                      closeSuccess,
                      closeStatus: closeResponse.orderInfo?.closeStatus,
                    });
                  } else {
                    this.log("warn", "Close order returned no response", {
                      trigger: "auto_polling",
                      orderId,
                      iikoOrderId,
                    });
                  }
                })
                .catch(err => this.log("error", "Close order failed", {
                  trigger: "auto_polling",
                  orderId,
                  iikoOrderId,
                  error: err instanceof Error ? err.message : String(err),
                }));
            }, delay);
          })
          .catch(err => {
            this.log("error", "Print bill threw error, scheduling close order", {
              trigger: "auto_polling",
              orderId,
              iikoOrderId,
              error: err instanceof Error ? err.message : String(err),
            });
            // Even if print bill throws, try to close order after 5 seconds
            setTimeout(() => {
              this.closeOrder(iikoOrderId, organization.iikoId!)
                .then(closeResponse => {
                  if (closeResponse) {
                    this.log("info", "Close order completed (after print error)", {
                      trigger: "auto_polling",
                      orderId,
                      iikoOrderId,
                    });
                  } else {
                    this.log("warn", "Close order returned no response (after print error)", {
                      trigger: "auto_polling",
                      orderId,
                      iikoOrderId,
                    });
                  }
                })
                .catch(closeErr => this.log("error", "Close order failed (after print error)", {
                  trigger: "auto_polling",
                  orderId,
                  iikoOrderId,
                  error: closeErr instanceof Error ? closeErr.message : String(closeErr),
                }));
            }, 5000);
          });
      }
    }
  }

  /**
   * Check and update status for all orders that need checking
   */
  async checkPendingOrders(): Promise<void> {
    // Не опрашиваем заказы старше ORDER_STATUS_MAX_AGE_HOURS — иначе заказы,
    // чей статус не сходится (например, удалённые в iiko напрямую), polled бы вечно
    const maxAgeMs = env.ORDER_STATUS_MAX_AGE_HOURS * 60 * 60 * 1000;
    const minCreatedAt = new Date(Date.now() - maxAgeMs);

    const pendingOrders = await prisma.order.findMany({
      where: {
        OR: [
          { status: OrderStatus.SUBMITTING },
          { status: OrderStatus.CREATED },
          { status: OrderStatus.UNKNOWN }
        ],
        iikoOrderId: { not: null },
        createdAt: { gte: minCreatedAt }
      },
      include: {
        organization: true
      }
    });

    console.log(`[CHECK_PENDING] Found ${pendingOrders?.length || 0} orders to check (created after ${minCreatedAt.toISOString()})`);
    if (pendingOrders?.length) {
      pendingOrders.forEach(o => console.log(`[CHECK_PENDING] - Order ${o.id} (iiko: ${o.iikoOrderId}, status: ${o.status}, org: ${o.organization?.iikoId})`));
    }

    if (!pendingOrders) return;

    for (const order of pendingOrders) {
      try {
        if (order.iikoOrderId && order.organization?.iikoId) {
          await this.updateOrderStatus(
            order.id,
            order.iikoOrderId,
            order.organization.iikoId
          );
        }
      } catch (error) {
        console.error(`Failed to update status for order ${order.id}:`, error);
      }
      // Add small delay to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }

  /**
   * Start scheduled checking of order statuses
   */
  startScheduledCheck(intervalMinutes: number = 5): NodeJS.Timeout {
    const intervalMs = intervalMinutes * 60 * 1000;

    console.log(`Starting order status check every ${intervalMinutes} minutes`);

    let running = false;
    const run = async () => {
      // Проход может длиться дольше интервала — не запускаем новый, пока идёт предыдущий,
      // иначе запуски накладываются и множат запросы к iiko
      if (running) {
        console.log("[CHECK_PENDING] Previous run still in progress, skipping");
        return;
      }
      running = true;
      try {
        await this.checkPendingOrders();
      } finally {
        running = false;
      }
    };

    // Run immediately
    run().catch(console.error);

    // Then run on interval
    return setInterval(() => {
      run().catch(console.error);
    }, intervalMs);
  }

  /**
   * Map iiko creationStatus to internal status
   */
  private mapCreationStatus(creationStatus: string | undefined): OrderStatus {
    if (!creationStatus) return OrderStatus.UNKNOWN;

    const statusMap: Record<string, OrderStatus> = {
      "Success": OrderStatus.CREATED,
      "InProgress": OrderStatus.SUBMITTING,
      "Error": OrderStatus.FAILED,
      "Cancelled": OrderStatus.CANCELLED
    };

    return statusMap[creationStatus] || OrderStatus.UNKNOWN;
  }

  /**
   * Map iiko order status to internal status
   * iiko status values: "New", "Bill", "Closed", "Deleted", "Cooking", "Ready", etc.
   */
  private mapIikoOrderStatus(iikoStatus: string | undefined): OrderStatus | null {
    if (!iikoStatus) return null;

    const statusMap: Record<string, OrderStatus> = {
      "New": OrderStatus.CREATED,
      "Bill": OrderStatus.CREATED,       // Bill printed, order active
      "Closed": OrderStatus.CLOSED,      // Order closed
      "Deleted": OrderStatus.CANCELLED,  // Order deleted/cancelled
      "Cooking": OrderStatus.CREATED,    // Being prepared
      "Ready": OrderStatus.CREATED,      // Ready for pickup/delivery
      "Delivery": OrderStatus.CREATED,   // Out for delivery
      "Paid": OrderStatus.CREATED,       // Paid but not closed
      // Статусы доставки
      "Unconfirmed": OrderStatus.CREATED,
      "WaitCooking": OrderStatus.CREATED,
      "ReadyForCooking": OrderStatus.CREATED,
      "CookingStarted": OrderStatus.CREATED,
      "CookingCompleted": OrderStatus.CREATED,
      "Waiting": OrderStatus.CREATED,
      "OnWay": OrderStatus.CREATED,
      "Delivered": OrderStatus.CREATED,
      "Cancelled": OrderStatus.CANCELLED,
    };

    return statusMap[iikoStatus] ?? null;
  }
}
