import express from "express";
import { requireRole, verifyToken } from "../middleware/auth.js";
import {
  cancelMyRequest,
  createCollectionRequest,
  getCustomerStats,
  getMyPayment,
  getMyRequest,
  listMyPayments,
  listMyRequests,
} from "../controllers/customer.controller.js";
import {
  createCheckoutSession,
  getMyPaymentSession,
} from "../controllers/payment.controller.js";

const router = express.Router();

router.use(verifyToken, requireRole("customer"));

router.post("/requests", createCollectionRequest);
router.get("/requests", listMyRequests);
router.get("/requests/:id", getMyRequest);
router.patch("/requests/:id/cancel", cancelMyRequest);
router.get("/stats", getCustomerStats);
router.get("/payments", listMyPayments);
router.get("/payments/session/:sessionId", getMyPaymentSession);
router.get("/payments/:id", getMyPayment);
router.post("/payments/create-session", createCheckoutSession);

export default router;
