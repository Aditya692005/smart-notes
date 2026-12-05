import { Router } from "express";
import { uploadMedia } from "../middleware/upload.middleware.js";
import { jobLimiter } from "../middleware/rateLimit.middleware.js";
import { uploadFile, uploadYoutube } from "../controllers/upload.controller.js";

const router = Router();

// The limiter runs before multer, so a blocked request's file is never saved
router.post("/file", jobLimiter, uploadMedia, uploadFile);
router.post("/youtube", jobLimiter, uploadYoutube);

export default router;
