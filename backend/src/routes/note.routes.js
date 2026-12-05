import { Router } from "express";
import {
  getNotes,
  getNote,
  updateNote,
  deleteNote,
  generateNotes,
} from "../controllers/note.controller.js";
import { jobLimiter } from "../middleware/rateLimit.middleware.js";

const router = Router();

router.get("/", getNotes);
router.get("/:id", getNote);
router.patch("/:id", updateNote);
router.delete("/:id", deleteNote);
router.post("/:id/generate", jobLimiter, generateNotes);

export default router;
