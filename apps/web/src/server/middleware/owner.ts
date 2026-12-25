import { ORPCError, os } from "@orpc/server";
import type { AuthedContext } from "./auth";

/**
 * Серверная защита конфигурационных операций: только «Владелец / Администратор» (role=admin).
 * Консультант (role=member) получает FORBIDDEN при прямом вызове API.
 * Ключи API и доверенные пользователи имеют role=admin и не затрагиваются.
 * Использовать после requireSession: `.use(requireSession).use(requireOwner)`.
 */
export const requireOwner = os
  .$context<AuthedContext>()
  .middleware(async ({ context, next }) => {
    if (context.user.role !== "admin") {
      throw new ORPCError("FORBIDDEN", {
        message: "Доступно только владельцу / администратору",
      });
    }
    return next();
  });
