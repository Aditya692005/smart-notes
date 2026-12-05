import { Router } from "express";
import {
  getDueFlashcards,
  updateFlashcard,
  deleteFlashcard,
  reviewFlashcard,
} from "../controllers/flashcard.controller.js";

// Mounted at /api/flashcards (after requireAuth). A note's cards are under /api/notes/:id/flashcards.
const router = Router();

router.get("/due", getDueFlashcards);
router.patch("/:id", updateFlashcard);
router.delete("/:id", deleteFlashcard);
router.post("/:id/review", reviewFlashcard);

export default router;
