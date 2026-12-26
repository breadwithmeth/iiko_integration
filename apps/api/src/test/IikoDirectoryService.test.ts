import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IikoHttpClient } from "../services/IikoHttpClient.js";
import { IikoDirectoryService } from "../services/IikoDirectoryService.js";

const prismaMock = vi.hoisted(() => ({
  organization: { findUnique: vi.fn() },
  terminalGroup: { upsert: vi.fn(), updateMany: vi.fn(), findMany: vi.fn() }
}));

vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

describe("IikoDirectoryService.syncTerminalGroups", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.organization.findUnique.mockResolvedValue({ id: "org-db", iikoId: "org" });
    prismaMock.terminalGroup.findMany.mockResolvedValue([]);
  });

  const sync = (response: unknown) =>
    new IikoDirectoryService({ post: vi.fn().mockResolvedValue(response) } as unknown as IikoHttpClient).syncTerminalGroups("org");

  it("скрывает кассы, которых нет в ответе, но не спящие", async () => {
    await sync({
      terminalGroups: [{ organizationId: "org", items: [{ id: "t1", name: "Касса 1" }] }],
      terminalGroupsInSleep: [{ organizationId: "org", items: [{ id: "t2", name: "Касса 2" }] }]
    });

    expect(prismaMock.terminalGroup.updateMany).toHaveBeenCalledWith({
      where: { organizationId: "org-db", iikoId: { notIn: ["t1", "t2"] }, disabled: false },
      data: { disabled: true }
    });
  });

  it("ничего не скрывает, если iiko вернул пустой список", async () => {
    await sync({ terminalGroups: [], terminalGroupsInSleep: [] });
    expect(prismaMock.terminalGroup.updateMany).not.toHaveBeenCalled();
  });
});
