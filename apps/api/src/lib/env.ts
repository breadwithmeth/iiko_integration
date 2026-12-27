import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.string().default("development"),
  API_PORT: z.coerce.number().default(4000),
  WEB_ORIGIN: z.string().default("http://localhost:5173"),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(24),
  IIKO_BASE_URL: z.string().url().default("https://api-ru.iiko.services/api"),
  IIKO_API_KEY: z.string().optional().default(""),
  IIKO_APP_ID: z.string().optional().default(""),
  IIKO_CLIENT_SECRET: z.string().optional().default(""),
  IIKO_ORGANIZATION_ID: z.string().optional().default(""),
  IIKO_TERMINAL_GROUP_ID: z.string().optional().default(""),
  ORDER_STATUS_CHECK_INTERVAL_MINUTES: z.coerce.number().optional().default(5),
  /** Как часто обновлять кассы и меню из iiko; 0 — выключить */
  IIKO_SYNC_INTERVAL_MINUTES: z.coerce.number().min(0).optional().default(15),
  /** Заказы старше этого возраста (в часах) не опрашиваются — защита от бесконечного polling */
  ORDER_STATUS_MAX_AGE_HOURS: z.coerce.number().optional().default(24),
  /** Сколько дней хранить записи IikoApiLog (старее удаляются фоновой задачей) */
  API_LOG_RETENTION_DAYS: z.coerce.number().optional().default(30),
  /** Корневая группа, подгруппы которой считаются кухонными категориями (по умолчанию «Кухня») */
  KITCHEN_ROOT_GROUP_NAME: z.string().default("Кухня"),
  /** Явный список названий кухонных категорий через запятую. Имеет приоритет над корневой группой */
  KITCHEN_CATEGORY_NAMES: z.string().optional().default("")
});

export const env = envSchema.parse(process.env);
