import { afterEach, describe, expect, it, vi } from "vitest";
import { IikoHttpClient } from "../services/IikoHttpClient.js";
import { IikoSyncScheduler } from "../services/IikoSyncScheduler.js";

const prismaMock = vi.hoisted(() => ({ iikoApiLog: { create: vi.fn() } }));
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

const log = { info: vi.fn(), error: vi.fn() };
const directories = () => ({
  syncOrganizations: vi.fn().mockResolvedValue([]),
  syncTerminalGroups: vi.fn().mockResolvedValue([]),
  syncOrderTypes: vi.fn().mockResolvedValue([]),
  syncPaymentTypes: vi.fn().mockResolvedValue([])
});

describe("IikoSyncScheduler", () => {
  afterEach(() => vi.useRealTimers());

  it("запускается сразу и повторяется по интервалу", async () => {
    vi.useFakeTimers();
    const menu = { syncMenu: vi.fn().mockResolvedValue({ synced: 1 }) };
    new IikoSyncScheduler(directories(), menu, log).start(15);
    await vi.advanceTimersByTimeAsync(0);
    expect(menu.syncMenu).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
    expect(menu.syncMenu).toHaveBeenCalledTimes(2);
  });

  it("не запускается при интервале 0", async () => {
    const menu = { syncMenu: vi.fn() };
    new IikoSyncScheduler(directories(), menu, log).start(0);
    expect(menu.syncMenu).not.toHaveBeenCalled();
  });

  it("обновляет меню, даже если справочник касс не ответил", async () => {
    const dirs = directories();
    dirs.syncTerminalGroups.mockRejectedValue(new Error("iiko HTTP 500"));
    const menu = { syncMenu: vi.fn().mockResolvedValue({ synced: 1 }) };
    await new IikoSyncScheduler(dirs, menu, log).runOnce();
    expect(menu.syncMenu).toHaveBeenCalledTimes(1);
    expect(log.error).toHaveBeenCalled();
  });

  it("не запускает вторую синхронизацию поверх первой", async () => {
    let finish = () => {};
    const menu = { syncMenu: vi.fn(() => new Promise<{ synced: number; revision: undefined }>((resolve) => { finish = () => resolve({ synced: 1, revision: undefined }); })) };
    const scheduler = new IikoSyncScheduler(directories(), menu, log);
    const first = scheduler.runOnce();
    await vi.waitFor(() => expect(menu.syncMenu).toHaveBeenCalled());
    await scheduler.runOnce();
    finish();
    await first;
    expect(menu.syncMenu).toHaveBeenCalledTimes(1);
  });
});

describe("IikoHttpClient logSuccess: false", () => {
  afterEach(() => vi.unstubAllGlobals());
  const client = () => new IikoHttpClient({ getToken: async () => "t" } as never, { logSuccess: false });

  it("не пишет в лог успехи, но пишет ошибки", async () => {
    prismaMock.iikoApiLog.create.mockClear();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 200 })));
    await client().post("/x", {}, "e");
    expect(prismaMock.iikoApiLog.create).not.toHaveBeenCalled();

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"message":"нет"}', { status: 400 })));
    await expect(client().post("/x", {}, "e")).rejects.toThrow("нет");
    expect(prismaMock.iikoApiLog.create).toHaveBeenCalledTimes(1);
  });
});
