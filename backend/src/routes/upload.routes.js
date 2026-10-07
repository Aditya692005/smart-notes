import { Router } from "express";
import { uploadMedia } from "../middleware/upload.middleware.js";
import { uploadFile, uploadYoutube } from "../controllers/upload.controller.js";

const router = Router();

router.post("/file", uploadMedia, uploadFile);
router.post("/youtube", uploadYoutube);

export default router;
