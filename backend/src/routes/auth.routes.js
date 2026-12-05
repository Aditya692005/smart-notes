import { Router } from "express";
import { register, login, me, startDemo } from "../controllers/auth.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { authLimiter, demoLimiter } from "../middleware/rateLimit.middleware.js";

const router = Router();

router.post("/register", authLimiter, register);
router.post("/login", authLimiter, login);
router.post("/demo", demoLimiter, startDemo);
router.get("/me", requireAuth, me);

export default router;
