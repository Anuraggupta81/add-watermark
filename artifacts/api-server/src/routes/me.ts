import { Router } from "express";
import { currentUser, tokenRequired } from "../lib/auth";

const router = Router();

router.get("/", tokenRequired, (req, res) => {
  const user = currentUser(req);
  res.json({
    email: user.email,
    name: user.displayName,
    role: user.role,
    status: user.status,
    reason: user.decisionReason,
  });
});

export default router;
