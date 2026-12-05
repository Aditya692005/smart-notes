import { Router } from "express";
import { ask, search } from "../controllers/ask.controller.js";
import { askLimiter } from "../middleware/rateLimit.middleware.js";

// Mounted at /api (after requireAuth): POST /api/ask, GET /api/search
const router = Router();

router.post("/ask", askLimiter, ask);
router.get("/search", search);

export default router;
