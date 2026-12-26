import mongoose from "mongoose";
import CollectionRequest from "../models/CollectionRequest.js";
import ServiceArea from "../models/ServiceArea.js";
import { validateAreaInput } from "../utils/adminValidator.js";

function fail(res, status, message) {
  return res.status(status).json({ success: false, message });
}

function getPagination(query) {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 10, 1), 50);
  return { page, limit };
}

export async function listAreas(req, res, next) {
  try {
    const { page, limit } = getPagination(req.query);
    const filter = {};
    if (req.query.active !== undefined) {
      filter.active = req.query.active === "true";
    }
    if (typeof req.query.search === "string" && req.query.search.trim()) {
      const search = req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.$or = [
        { name: { $regex: search, $options: "i" } },
        { city: { $regex: search, $options: "i" } },
      ];
    }

    const [areas, total] = await Promise.all([
      ServiceArea.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      ServiceArea.countDocuments(filter),
    ]);

    res.json({
      success: true,
      areas,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function createArea(req, res, next) {
  try {
    const { data, errors, isValid } = validateAreaInput(req.body);
    if (!isValid) {
      return res.status(400).json({
        success: false,
        message: Object.values(errors)[0],
        errors,
      });
    }

    const area = await ServiceArea.create(data);
    res.status(201).json({ success: true, area });
  } catch (error) {
    if (error?.code === 11000) {
      return fail(res, 409, "An area with this name already exists");
    }
    next(error);
  }
}

export async function updateArea(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid area ID");
    }

    const { data, errors, isValid } = validateAreaInput(req.body);
    if (!isValid) {
      return res.status(400).json({
        success: false,
        message: Object.values(errors)[0],
        errors,
      });
    }

    const area = await ServiceArea.findByIdAndUpdate(
      req.params.id,
      { $set: data },
      { new: true, runValidators: true }
    );
    if (!area) return fail(res, 404, "Service area not found");

    res.json({ success: true, area });
  } catch (error) {
    if (error?.code === 11000) {
      return fail(res, 409, "An area with this name already exists");
    }
    next(error);
  }
}

export async function deleteArea(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid area ID");
    }

    const area = await ServiceArea.findById(req.params.id);
    if (!area) return fail(res, 404, "Service area not found");

    const used = await CollectionRequest.exists({ areaId: area._id });
    if (used) {
      area.active = false;
      await area.save();
      return res.json({
        success: true,
        message: "Area is in use and was deactivated",
        active: false,
      });
    }

    await area.deleteOne();
    res.json({ success: true, message: "Service area deleted" });
  } catch (error) {
    next(error);
  }
}
