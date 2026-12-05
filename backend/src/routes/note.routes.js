import { Router } from "express";
import {
  getNotes,
  getNote,
  updateNote,
  deleteNote,
  generateNotes,
} from "../controllers/note.controller.js";
import { shareNote, stopSharing } from "../controllers/share.controller.js";
import {
  listNoteFlashcards,
  createFlashcard,
  generateFlashcards,
} from "../controllers/flashcard.controller.js";
import { jobLimiter } from "../middleware/rateLimit.middleware.js";

const router = Router();

router.get("/", getNotes);
router.get("/:id", getNote);
router.patch("/:id", updateNote);
router.delete("/:id", deleteNote);
router.post("/:id/generate", jobLimiter, generateNotes);
router.post("/:id/share", shareNote);
router.delete("/:id/share", stopSharing);
router.get("/:id/flashcards", listNoteFlashcards);
router.post("/:id/flashcards", createFlashcard);
router.post("/:id/flashcards/generate", jobLimiter, generateFlashcards);

export default router;
