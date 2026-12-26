import express from "express";
import {
  getCategory,
  listAreas,
  listCategories,
  listRecyclingCenters,
  listServices,
} from "../controllers/public.controller.js";

const router = express.Router();

router.get("/categories", listCategories);
router.get("/categories/:id", getCategory);
router.get("/services", listServices);
router.get("/areas", listAreas);
router.get("/recycling-centers", listRecyclingCenters);

export default router;
