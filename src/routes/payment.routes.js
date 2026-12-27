import express from "express";
import { requireRole, verifyToken } from "../middleware/auth.js";
import {
  getMyPayment,
  listMyPayments,
} from "../controllers/customer.controller.js";
import {
  createCheckoutSession,
  getMyPaymentSession,
} from "../controllers/payment.controller.js";

const router = express.Router();

router.use(verifyToken, requireRole("customer"));

router.post("/create-checkout-session", createCheckoutSession);
router.get("/my-payments", listMyPayments);
router.get("/session/:sessionId", getMyPaymentSession);
router.get("/:id", getMyPayment);

export default router;
