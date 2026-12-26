import express from "express";
import { requireRole, verifyToken } from "../middleware/auth.js";
import {
  completeRequest,
  finalizeCollection,
  getAssignedRequest,
  getOperatorStats,
  listAssignedRequests,
  recordCollection,
  recordRecycling,
  schedulePickup,
} from "../controllers/operator.controller.js";

const router = express.Router();

router.use(verifyToken, requireRole("operator"));

router.get("/stats", getOperatorStats);
router.get("/requests", listAssignedRequests);
router.get("/requests/:id", getAssignedRequest);
router.patch("/requests/:id/schedule", schedulePickup);
router.patch("/requests/:id/collect", recordCollection);
router.patch("/requests/:id/finalize", finalizeCollection);
router.patch("/requests/:id/recycling", recordRecycling);
router.patch("/requests/:id/complete", completeRequest);

export default router;
