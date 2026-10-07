import { Router } from "express";
import { uploadMedia } from "../middleware/upload.middleware.js";
import { uploadFile } from "../controllers/upload.controller.js";

const router = Router();

router.post("/file", uploadMedia, uploadFile);

export default router;
