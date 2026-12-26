import express from "express";
import { verifyToken } from "../middleware/auth.js";
import {
  listNotifications,
  markNotificationRead,
} from "../controllers/notification.controller.js";

const router = express.Router();

router.use(verifyToken);
router.get("/", listNotifications);
router.patch("/:id/read", markNotificationRead);

export default router;
