import "server-only";
import { getPrisma } from "../lib/prisma.ts";
import { Prisma } from "../generated/prisma/client.ts";
import type {
  ConversationRecord,
  ConversationStore,
  LastSearchDish,
  OrderingIntent
} from "./conversations.ts";
import { MAX_CONVERSATION_MESSAGES } from "./conversations.ts";

function mapMessage(row: { role: string; content: string; createdAt: Date }): ConversationRecord["messages"][number] {
  return {
    role: row.role === "assistant" ? "assistant" : "user",
    content: row.content,
    createdAt: row.createdAt.toISOString()
  };
}

function mapConversation(row: {
  id: string;
  userId: string;
  version: number;
  constraints: unknown;
  lastSearch: unknown;
  createdAt: Date;
  updatedAt: Date;
  messages: { role: string; content: string; createdAt: Date }[];
}): ConversationRecord {
  return {
    id: row.id,
    userId: row.userId,
    version: row.version,
    intent: (row.constraints ?? {}) as OrderingIntent,
    lastSearch: (row.lastSearch ?? null) as LastSearchDish[] | null,
    messages: row.messages.map(mapMessage),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}

export function createPrismaConversationStore(): ConversationStore {
  return {
    async get(userId, id) {
      const row = await getPrisma().conversation.findFirst({
        where: { id, userId },
        include: { messages: { orderBy: { createdAt: "asc" } } }
      });
      if (!row) return null;
      return mapConversation(row as never);
    },
    async create(userId, initial) {
      const row = await getPrisma().conversation.create({
        data: {
          userId,
          version: 1,
          constraints: initial.intent ?? {},
          lastSearch: initial.lastSearch ?? undefined,
          messages: initial.messages?.length
            ? {
                create: initial.messages.map((message) => ({
                  role: message.role,
                  content: message.content,
                  createdAt: new Date(message.createdAt)
                }))
              }
            : undefined
        },
        include: { messages: { orderBy: { createdAt: "asc" } } }
      });
      return mapConversation(row as never);
    },
    async update(userId, id, expectedVersion, patch) {
      return getPrisma().$transaction(async (tx) => {
        const current = await tx.conversation.findFirst({
          where: { id, userId, version: expectedVersion },
          include: { messages: { orderBy: { createdAt: "asc" } } }
        });
        if (!current) return null;

        if (patch.appendMessages && patch.appendMessages.length > 0) {
          await tx.conversationMessage.createMany({
            data: patch.appendMessages.map((message) => ({
              conversationId: id,
              role: message.role,
              content: message.content,
              createdAt: new Date(message.createdAt)
            }))
          });
        }

        const trimTo = patch.trimTo ?? MAX_CONVERSATION_MESSAGES;
        const all = await tx.conversationMessage.findMany({
          where: { conversationId: id },
          orderBy: { createdAt: "asc" },
          select: { id: true }
        });
        if (all.length > trimTo) {
          const toDelete = all.slice(0, all.length - trimTo).map((row) => row.id);
          await tx.conversationMessage.deleteMany({ where: { id: { in: toDelete } } });
        }

        const updated = await tx.conversation.update({
          where: { id },
          data: {
            version: { increment: 1 },
            updatedAt: new Date(),
            ...(patch.intent !== undefined ? { constraints: patch.intent as Prisma.InputJsonValue } : {}),
            ...(patch.lastSearch !== undefined
              ? { lastSearch: patch.lastSearch === null ? Prisma.DbNull : (patch.lastSearch as Prisma.InputJsonValue) }
              : {})
          },
          include: { messages: { orderBy: { createdAt: "asc" } } }
        });
        return mapConversation(updated as never);
      });
    }
  };
}