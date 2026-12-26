import express from "express";
import { verifyToken } from "../middleware/auth.js";
import { updateProfile } from "../controllers/profile.controller.js";

const router = express.Router();

router.patch("/", verifyToken, updateProfile);

export default router;
