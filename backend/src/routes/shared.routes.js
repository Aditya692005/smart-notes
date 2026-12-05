import { Router } from "express";
import { getSharedNote } from "../controllers/share.controller.js";
import { publicLimiter } from "../middleware/rateLimit.middleware.js";

// Mounted at /api/shared, without login: GET /api/shared/:token
const router = Router();

router.get("/:token", publicLimiter, getSharedNote);

export default router;
