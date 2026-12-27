import type { FastifyBaseLogger } from "fastify";
import { env } from "../lib/env.js";
import { IikoAuthService } from "./IikoAuthService.js";
import { IikoDirectoryService } from "./IikoDirectoryService.js";
import { IikoHttpClient } from "./IikoHttpClient.js";
import { IikoNomenclatureService } from "./IikoNomenclatureService.js";

type Logger = Pick<FastifyBaseLogger, "info" | "error">;

/** Фоновая синхронизация касс, типов заказа, оплат и меню с iiko */
export class IikoSyncScheduler {
  private running = false;

  constructor(
    private readonly directories: Pick<IikoDirectoryService, "syncOrganizations" | "syncTerminalGroups" | "syncOrderTypes" | "syncPaymentTypes">,
    private readonly nomenclature: Pick<IikoNomenclatureService, "syncMenu">,
    private readonly log: Logger
  ) {}

  /** Полные ответы iiko не пишем в IikoApiLog: при частом запуске меню раздуло бы таблицу */
  static create(log: Logger) {
    const client = new IikoHttpClient(new IikoAuthService(), { logSuccess: false });
    return new IikoSyncScheduler(new IikoDirectoryService(client), new IikoNomenclatureService(client), log);
  }

  start(intervalMinutes: number) {
    if (!(intervalMinutes > 0)) return;
    void this.runOnce();
    setInterval(() => void this.runOnce(), intervalMinutes * 60 * 1000);
  }

  async runOnce() {
    if (this.running) return;
    this.running = true;
    try {
      await this.step("organizations", () => this.directories.syncOrganizations());
      await this.step("terminal groups", () => this.directories.syncTerminalGroups());
      await this.step("order types", () => this.directories.syncOrderTypes());
      await this.step("payment types", () => this.directories.syncPaymentTypes());
      await this.step("menu", () => this.nomenclature.syncMenu(env.IIKO_ORGANIZATION_ID));
    } finally {
      this.running = false;
    }
  }

  /** Сбой одного справочника не должен останавливать остальные */
  private async step(name: string, action: () => Promise<unknown>) {
    try {
      await action();
      this.log.info(`iiko auto sync: ${name} done`);
    } catch (error) {
      this.log.error(error, `iiko auto sync: ${name} failed`);
    }
  }
}
