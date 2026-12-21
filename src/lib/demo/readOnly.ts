import type { PrismaClient } from "@/generated/prisma/client";
import { DEMO_READ_ONLY_MESSAGE } from "./mode";

const READ_OPERATIONS = new Set([
  "findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow",
  "findMany", "count", "aggregate", "groupBy",
]);

export class DemoReadOnlyError extends Error {
  constructor() {
    super(DEMO_READ_ONLY_MESSAGE);
  }
}

export function withDemoReadOnly(client: PrismaClient): PrismaClient {
  return client.$extends({
    query: {
      async $allOperations({ model, operation, args, query }) {
        if (READ_OPERATIONS.has(operation)) return query(args);
        if (model === "Notification" && operation === "updateMany") {
          return { count: 0 };
        }
        throw new DemoReadOnlyError();
      },
    },
  }) as unknown as PrismaClient;
}
