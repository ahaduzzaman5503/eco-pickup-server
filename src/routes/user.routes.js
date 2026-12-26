import express from "express";
import { verifyToken } from "../middleware/auth.js";

const router = express.Router();

router.get("/me", verifyToken, (req, res) => {
  res.json({ success: true, user: req.user });
});

export default router;
