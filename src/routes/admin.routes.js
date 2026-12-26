import express from "express";
import { requireRole, verifyToken } from "../middleware/auth.js";
import {
  createCategory,
  deleteCategory,
  listCategories,
  updateCategory,
} from "../controllers/adminCategory.controller.js";
import {
  createArea,
  deleteArea,
  listAreas,
  updateArea,
} from "../controllers/adminArea.controller.js";
import {
  createOperator,
  deleteOperator,
  getOperatorDetails,
  listOperators,
  resetOperatorPassword,
  updateOperator,
} from "../controllers/adminOperator.controller.js";
import {
  approveRequest,
  cancelRequest,
  getRequest,
  listRequests,
  reassignRequest,
  rejectRequest,
} from "../controllers/adminRequest.controller.js";
import { getAdminStats } from "../controllers/adminStats.controller.js";
import { getAdminAnalytics } from "../controllers/adminAnalytics.controller.js";
import {
  createRecyclingCenter,
  deleteRecyclingCenter,
  listRecyclingCenters,
  updateRecyclingCenter,
} from "../controllers/adminRecyclingCenter.controller.js";

const router = express.Router();

router.use(verifyToken, requireRole("admin"));

router.get("/stats", getAdminStats);
router.get("/analytics", getAdminAnalytics);

router.get("/categories", listCategories);
router.post("/categories", createCategory);
router.patch("/categories/:id", updateCategory);
router.delete("/categories/:id", deleteCategory);

router.get("/areas", listAreas);
router.post("/areas", createArea);
router.patch("/areas/:id", updateArea);
router.delete("/areas/:id", deleteArea);

router.get("/recycling-centers", listRecyclingCenters);
router.post("/recycling-centers", createRecyclingCenter);
router.patch("/recycling-centers/:id", updateRecyclingCenter);
router.delete("/recycling-centers/:id", deleteRecyclingCenter);

router.get("/operators", listOperators);
router.get("/operators/:id", getOperatorDetails);
router.post("/operators", createOperator);
router.patch("/operators/:id", updateOperator);
router.patch("/operators/:id/password", resetOperatorPassword);
router.delete("/operators/:id", deleteOperator);

router.get("/requests", listRequests);
router.get("/requests/:id", getRequest);
router.patch("/requests/:id/approve", approveRequest);
router.patch("/requests/:id/reject", rejectRequest);
router.patch("/requests/:id/reassign", reassignRequest);
router.patch("/requests/:id/cancel", cancelRequest);

export default router;
