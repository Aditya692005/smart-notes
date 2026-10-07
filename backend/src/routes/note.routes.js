import { Router } from "express";
import {
  getNotes,
  getNote,
  updateNote,
  deleteNote,
  generateNotes,
} from "../controllers/note.controller.js";

const router = Router();

router.get("/", getNotes);
router.get("/:id", getNote);
router.patch("/:id", updateNote);
router.delete("/:id", deleteNote);
router.post("/:id/generate", generateNotes);

export default router;
