import { Router } from "express";
import { createNote, getNotes, getNote } from "../controllers/note.controller.js";

const router = Router();

router.post("/", createNote);
router.get("/", getNotes);
router.get("/:id", getNote)

export default router;
