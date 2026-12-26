import { beforeEach, describe, expect, it, vi } from "vitest";
import { IikoHttpClient } from "../services/IikoHttpClient.js";
import { IikoOrderStatusService } from "../services/IikoOrderStatusService.js";

const prismaMock = vi.hoisted(() => ({
  order: { findUnique: vi.fn(), update: vi.fn() },
  organization: { findUnique: vi.fn() }
}));

vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

describe("IikoOrderStatusService.updateOrderStatus", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    prismaMock.order.update.mockReset();
  });

  const run = async (currentStatus: string, iikoOrder: Record<string, unknown>) => {
    prismaMock.order.findUnique.mockResolvedValue({ id: "o1", status: currentStatus, organizationId: null });
    vi.spyOn(IikoHttpClient.prototype, "post").mockResolvedValue({ correlationId: "c", orders: [iikoOrder] });
    await new IikoOrderStatusService().updateOrderStatus("o1", "iiko-1", "org-1");
    return prismaMock.order.update.mock.calls[0][0].data;
  };

  it.each([
    ["New", "CREATED"],
    ["Closed", "CLOSED"],
    ["Deleted", "CANCELLED"]
  ])("берёт статус %s из вложенного order", async (iikoStatus, expected) => {
    const data = await run("CREATED", { creationStatus: "Success", errorInfo: null, order: { status: iikoStatus } });
    expect(data).toMatchObject({ status: expected, iikoStatus });
  });

  it("оставляет SUBMITTING, пока заказ создаётся", async () => {
    const data = await run("SUBMITTING", { creationStatus: "InProgress", errorInfo: null, order: null });
    expect(data.status).toBe("SUBMITTING");
  });

  it("сохраняет текст ошибки iiko", async () => {
    const data = await run("SUBMITTING", { creationStatus: "Error", errorInfo: { message: "excluded from menu" }, order: null });
    expect(data).toMatchObject({ status: "FAILED", errorMessage: "excluded from menu" });
  });
});

describe("Доставка", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    prismaMock.order.update.mockReset();
  });

  it.each([
    ["CookingStarted", "CREATED"],
    ["Closed", "CLOSED"],
    ["Cancelled", "CANCELLED"]
  ])("статус %s читает через /deliveries/by_id и не запускает печать", async (iikoStatus, expected) => {
    prismaMock.order.findUnique.mockResolvedValue({ id: "o1", status: "SUBMITTING", organizationId: "org-db", orderType: { orderServiceType: "DeliveryByCourier" } });
    const post = vi.spyOn(IikoHttpClient.prototype, "post").mockResolvedValue({ correlationId: "c", orders: [{ creationStatus: "Success", order: { status: iikoStatus } }] });

    await new IikoOrderStatusService().updateOrderStatus("o1", "iiko-1", "org-1");

    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0].slice(0, 2)).toEqual(["/1/deliveries/by_id", { organizationId: "org-1", orderIds: ["iiko-1"] }]);
    expect(prismaMock.order.update.mock.calls[0][0].data.status).toBe(expected);
  });

  it("отмена ждёт итог команды iiko", async () => {
    vi.useFakeTimers();
    try {
      const post = vi.spyOn(IikoHttpClient.prototype, "post")
        .mockResolvedValueOnce({ correlationId: "cmd" })
        .mockResolvedValueOnce({ state: "InProgress" })
        .mockResolvedValueOnce({ state: "Success" });
      const promise = new IikoOrderStatusService().cancelOrder("iiko-1", "org-1", true);
      await vi.runAllTimersAsync();

      expect((await promise)?.orderInfo?.cancelStatus).toBe("Success");
      expect(post.mock.calls.map(([path]) => path)).toEqual(["/1/deliveries/cancel", "/1/commands/status", "/1/commands/status"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("закрытие возвращает причину отказа iiko", async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(IikoHttpClient.prototype, "post")
        .mockResolvedValueOnce({ correlationId: "cmd" })
        .mockResolvedValueOnce({ state: "Error", exception: { message: "wrong delivery status" } });
      const promise = new IikoOrderStatusService().closeOrder("iiko-1", "org-1", true);
      await vi.runAllTimersAsync();

      expect((await promise)?.orderInfo).toMatchObject({ closeStatus: "Error", errorInfo: { message: "wrong delivery status" } });
    } finally {
      vi.useRealTimers();
    }
  });
});
