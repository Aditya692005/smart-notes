import { Router } from "express";
import {
  createNote,
  getNotes,
  getNote,
  updateNote
} from "../controllers/note.controller.js";

const router = Router();

router.post("/", createNote);
router.get("/", getNotes);
router.get("/:id", getNote);
router.patch("/:id", updateNote);

export default router;
