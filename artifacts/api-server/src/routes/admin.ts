import { and, desc, eq, or } from "drizzle-orm";
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import {
  accessAudit,
  allowedUsers,
  db,
  type AccessAuditAction,
  type AllowedUser,
} from "@workspace/db";
import { DenyAccessRequestBody, UpdateUserRoleBody } from "@workspace/api-zod";
import { adminRequired, approvedRequired, currentUser } from "../lib/auth";
import { canRemoveOrDemoteAdmin } from "../lib/access";
import { logger } from "../lib/logger";

const router = Router();
router.use(approvedRequired, adminRequired);

class AdminRouteError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function apiError(
  res: Response,
  status: number,
  error: string,
  code: string,
): void {
  res.status(status).json({ error, code });
}

function toAdminUser(user: AllowedUser) {
  return {
    id: user.id,
    email: user.email,
    name: user.displayName,
    role: user.role,
    status: user.status,
    requestedAt: user.requestedAt,
    decidedAt: user.decidedAt,
    reason: user.decisionReason,
  };
}

function parseUserId(req: Request): number {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new AdminRouteError(400, "INVALID_USER_ID", "Choose a valid user.");
  }
  return id;
}

function handleRouteError(
  error: unknown,
  res: Response,
  next: NextFunction,
): void {
  if (error instanceof AdminRouteError) {
    apiError(res, error.status, error.message, error.code);
    return;
  }
  if (error && typeof error === "object" && "issues" in error) {
    apiError(res, 400, "Some submitted values are invalid.", "INVALID_INPUT");
    return;
  }
  next(error);
}

router.get("/requests", async (_req, res, next) => {
  try {
    const rows = await db
      .select()
      .from(allowedUsers)
      .where(eq(allowedUsers.status, "pending"))
      .orderBy(desc(allowedUsers.requestedAt));
    res.json(rows.map(toAdminUser));
  } catch (error) {
    next(error);
  }
});

router.get("/users", async (_req, res, next) => {
  try {
    const rows = await db
      .select()
      .from(allowedUsers)
      .where(
        and(eq(allowedUsers.status, "approved"), eq(allowedUsers.active, true)),
      )
      .orderBy(allowedUsers.displayName, allowedUsers.email);
    res.json(rows.map(toAdminUser));
  } catch (error) {
    next(error);
  }
});

router.post("/users/:id/approve", async (req, res, next) => {
  try {
    const id = parseUserId(req);
    const actor = currentUser(req);
    const updated = await db.transaction(async (tx) => {
      const [target] = await tx
        .select()
        .from(allowedUsers)
        .where(eq(allowedUsers.id, id))
        .for("update")
        .limit(1);
      if (!target) {
        throw new AdminRouteError(
          404,
          "USER_NOT_FOUND",
          "This request was not found.",
        );
      }
      if (target.status !== "pending") {
        throw new AdminRouteError(
          409,
          "REQUEST_NOT_PENDING",
          "This request is no longer pending.",
        );
      }
      const [user] = await tx
        .update(allowedUsers)
        .set({
          status: "approved",
          active: true,
          decidedAt: new Date(),
          decidedBy: actor.id,
          decisionReason: null,
        })
        .where(eq(allowedUsers.id, id))
        .returning();
      if (!user) throw new Error("Approved user update returned no row.");
      await tx.insert(accessAudit).values({
        actorUserId: actor.id,
        targetUserId: id,
        action: "approve",
        reason: null,
      });
      return user;
    });
    res.json(toAdminUser(updated));
  } catch (error) {
    handleRouteError(error, res, next);
  }
});

router.post("/users/:id/deny", async (req, res, next) => {
  try {
    const id = parseUserId(req);
    const actor = currentUser(req);
    const input = DenyAccessRequestBody.parse(req.body ?? {});
    const reason = input.reason?.trim() || null;
    const updated = await db.transaction(async (tx) => {
      const [target] = await tx
        .select()
        .from(allowedUsers)
        .where(eq(allowedUsers.id, id))
        .for("update")
        .limit(1);
      if (!target) {
        throw new AdminRouteError(
          404,
          "USER_NOT_FOUND",
          "This request was not found.",
        );
      }
      if (target.status !== "pending") {
        throw new AdminRouteError(
          409,
          "REQUEST_NOT_PENDING",
          "This request is no longer pending.",
        );
      }
      const [user] = await tx
        .update(allowedUsers)
        .set({
          status: "denied",
          active: true,
          decidedAt: new Date(),
          decidedBy: actor.id,
          decisionReason: reason,
        })
        .where(eq(allowedUsers.id, id))
        .returning();
      if (!user) throw new Error("Denied user update returned no row.");
      await tx.insert(accessAudit).values({
        actorUserId: actor.id,
        targetUserId: id,
        action: "deny",
        reason,
      });
      return user;
    });
    res.json(toAdminUser(updated));
  } catch (error) {
    handleRouteError(error, res, next);
  }
});

router.post("/users/:id/remove", async (req, res, next) => {
  try {
    const id = parseUserId(req);
    const actor = currentUser(req);
    const updated = await db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(allowedUsers)
        .where(
          or(
            eq(allowedUsers.id, id),
            and(
              eq(allowedUsers.role, "admin"),
              eq(allowedUsers.status, "approved"),
              eq(allowedUsers.active, true),
            ),
          ),
        )
        .orderBy(allowedUsers.id)
        .for("update");
      const target = rows.find((row) => row.id === id);
      if (!target) {
        throw new AdminRouteError(
          404,
          "USER_NOT_FOUND",
          "This user was not found.",
        );
      }
      if (target.status !== "approved" || !target.active) {
        throw new AdminRouteError(
          409,
          "USER_NOT_APPROVED",
          "Only approved users can be removed.",
        );
      }
      const adminCount = rows.filter(
        (row) =>
          row.role === "admin" && row.status === "approved" && row.active,
      ).length;
      if (!canRemoveOrDemoteAdmin(target.role, target.status, adminCount)) {
        throw new AdminRouteError(
          409,
          "LAST_ADMIN_REQUIRED",
          "This is the last admin. Make another approved user an admin before removing this account.",
        );
      }
      const [user] = await tx
        .update(allowedUsers)
        .set({
          status: "removed",
          active: false,
          decidedAt: new Date(),
          decidedBy: actor.id,
          decisionReason: null,
        })
        .where(eq(allowedUsers.id, id))
        .returning();
      if (!user) throw new Error("Removed user update returned no row.");
      await tx.insert(accessAudit).values({
        actorUserId: actor.id,
        targetUserId: id,
        action: "remove",
        reason: null,
      });
      return user;
    });
    res.json(toAdminUser(updated));
  } catch (error) {
    handleRouteError(error, res, next);
  }
});

router.post("/users/:id/role", async (req, res, next) => {
  try {
    const id = parseUserId(req);
    const actor = currentUser(req);
    const { role } = UpdateUserRoleBody.parse(req.body);
    const result = await db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(allowedUsers)
        .where(
          or(
            eq(allowedUsers.id, id),
            and(
              eq(allowedUsers.role, "admin"),
              eq(allowedUsers.status, "approved"),
              eq(allowedUsers.active, true),
            ),
          ),
        )
        .orderBy(allowedUsers.id)
        .for("update");
      const target = rows.find((row) => row.id === id);
      if (!target) {
        throw new AdminRouteError(
          404,
          "USER_NOT_FOUND",
          "This user was not found.",
        );
      }
      if (target.status !== "approved" || !target.active) {
        throw new AdminRouteError(
          409,
          "USER_NOT_APPROVED",
          "Only approved users can change roles.",
        );
      }
      if (target.role === role) {
        throw new AdminRouteError(
          409,
          "ROLE_UNCHANGED",
          "This user already has that role.",
        );
      }
      const adminCount = rows.filter(
        (row) =>
          row.role === "admin" && row.status === "approved" && row.active,
      ).length;
      if (
        role === "staff" &&
        !canRemoveOrDemoteAdmin(target.role, target.status, adminCount)
      ) {
        throw new AdminRouteError(
          409,
          "LAST_ADMIN_REQUIRED",
          "This is the last admin. Make another approved user an admin before removing this role.",
        );
      }
      const [user] = await tx
        .update(allowedUsers)
        .set({ role })
        .where(eq(allowedUsers.id, id))
        .returning();
      if (!user) throw new Error("Role update returned no row.");
      const action: AccessAuditAction =
        role === "admin" ? "make_admin" : "remove_admin";
      await tx.insert(accessAudit).values({
        actorUserId: actor.id,
        targetUserId: id,
        action,
        reason: null,
      });
      return user;
    });
    res.json(toAdminUser(result));
  } catch (error) {
    handleRouteError(error, res, next);
  }
});

router.use(
  (error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    logger.error({ err: error }, "Admin API request failed");
    apiError(
      res,
      500,
      "The request could not be completed. Try again.",
      "SERVER_ERROR",
    );
  },
);

export default router;
