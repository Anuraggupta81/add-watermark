import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { DenyAccessRequestBody, UpdateUserRoleBody } from "@workspace/api-zod";
import { adminRequired, approvedRequired, currentUser } from "../lib/auth";
import { canRemoveOrDemoteAdmin } from "../lib/access";
import { logger } from "../lib/logger";
import {
  findUserById,
  insertAudit,
  listUsers,
  updateUser,
  type AccessAuditAction,
  type AllowedUser,
} from "../lib/store";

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

function requireUser(id: number): AllowedUser {
  const target = findUserById(id);
  if (!target) {
    throw new AdminRouteError(404, "USER_NOT_FOUND", "This user was not found.");
  }
  return target;
}

function approvedAdminCount(): number {
  return listUsers().filter(
    (row) => row.role === "admin" && row.status === "approved" && row.active,
  ).length;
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
    const rows = listUsers()
      .filter((row) => row.status === "pending")
      .sort((a, b) => b.requestedAt.getTime() - a.requestedAt.getTime());
    res.json(rows.map(toAdminUser));
  } catch (error) {
    next(error);
  }
});

router.get("/users", async (_req, res, next) => {
  try {
    const rows = listUsers()
      .filter((row) => row.status === "approved" && row.active)
      .sort(
        (a, b) =>
          a.displayName.localeCompare(b.displayName) ||
          a.email.localeCompare(b.email),
      );
    res.json(rows.map(toAdminUser));
  } catch (error) {
    next(error);
  }
});

router.post("/users/:id/approve", async (req, res, next) => {
  try {
    const id = parseUserId(req);
    const actor = currentUser(req);
    const target = requireUser(id);
    if (target.status !== "pending") {
      throw new AdminRouteError(
        409,
        "REQUEST_NOT_PENDING",
        "This request is no longer pending.",
      );
    }
    const user = updateUser(id, {
      status: "approved",
      active: true,
      decidedAt: new Date(),
      decidedBy: actor.id,
      decisionReason: null,
    });
    if (!user) throw new Error("Approved user update returned no row.");
    insertAudit({
      actorUserId: actor.id,
      targetUserId: id,
      action: "approve",
      reason: null,
    });
    res.json(toAdminUser(user));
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
    const target = requireUser(id);
    if (target.status !== "pending") {
      throw new AdminRouteError(
        409,
        "REQUEST_NOT_PENDING",
        "This request is no longer pending.",
      );
    }
    const user = updateUser(id, {
      status: "denied",
      active: true,
      decidedAt: new Date(),
      decidedBy: actor.id,
      decisionReason: reason,
    });
    if (!user) throw new Error("Denied user update returned no row.");
    insertAudit({
      actorUserId: actor.id,
      targetUserId: id,
      action: "deny",
      reason,
    });
    res.json(toAdminUser(user));
  } catch (error) {
    handleRouteError(error, res, next);
  }
});

router.post("/users/:id/remove", async (req, res, next) => {
  try {
    const id = parseUserId(req);
    const actor = currentUser(req);
    const target = requireUser(id);
    if (target.status !== "approved" || !target.active) {
      throw new AdminRouteError(
        409,
        "USER_NOT_APPROVED",
        "Only approved users can be removed.",
      );
    }
    if (!canRemoveOrDemoteAdmin(target.role, target.status, approvedAdminCount())) {
      throw new AdminRouteError(
        409,
        "LAST_ADMIN_REQUIRED",
        "This is the last admin. Make another approved user an admin before removing this account.",
      );
    }
    const user = updateUser(id, {
      status: "removed",
      active: false,
      decidedAt: new Date(),
      decidedBy: actor.id,
      decisionReason: null,
    });
    if (!user) throw new Error("Removed user update returned no row.");
    insertAudit({
      actorUserId: actor.id,
      targetUserId: id,
      action: "remove",
      reason: null,
    });
    res.json(toAdminUser(user));
  } catch (error) {
    handleRouteError(error, res, next);
  }
});

router.post("/users/:id/role", async (req, res, next) => {
  try {
    const id = parseUserId(req);
    const actor = currentUser(req);
    const { role } = UpdateUserRoleBody.parse(req.body);
    const target = requireUser(id);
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
    if (
      role === "staff" &&
      !canRemoveOrDemoteAdmin(target.role, target.status, approvedAdminCount())
    ) {
      throw new AdminRouteError(
        409,
        "LAST_ADMIN_REQUIRED",
        "This is the last admin. Make another approved user an admin before removing this role.",
      );
    }
    const user = updateUser(id, { role });
    if (!user) throw new Error("Role update returned no row.");
    const action: AccessAuditAction =
      role === "admin" ? "make_admin" : "remove_admin";
    insertAudit({
      actorUserId: actor.id,
      targetUserId: id,
      action,
      reason: null,
    });
    res.json(toAdminUser(user));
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
