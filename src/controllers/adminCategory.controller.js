import mongoose from "mongoose";
import CollectionRequest from "../models/CollectionRequest.js";
import WasteCategory from "../models/WasteCategory.js";
import { validateCategoryInput } from "../utils/adminValidator.js";
import { getListSort } from "../utils/listQuery.js";

const CATEGORY_SORTS = {
  newest: { createdAt: -1, _id: 1 },
  oldest: { createdAt: 1, _id: 1 },
  name_asc: { name: 1, _id: 1 },
  name_desc: { name: -1, _id: 1 },
  price_low: { pricePerKg: 1, name: 1 },
  price_high: { pricePerKg: -1, name: 1 },
};

function fail(res, status, message) {
  return res.status(status).json({ success: false, message });
}

function getPagination(query) {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 10, 1), 50);
  return { page, limit };
}

export async function listCategories(req, res, next) {
  try {
    const { page, limit } = getPagination(req.query);
    const sort = getListSort(req.query, CATEGORY_SORTS, "newest");
    const filter = {};
    if (req.query.active !== undefined) {
      if (!["true", "false"].includes(req.query.active)) {
        return fail(res, 400, "Active filter must be true or false");
      }
      filter.active = req.query.active === "true";
    }
    if (typeof req.query.search === "string" && req.query.search.trim()) {
      const query = req.query.search.trim();
      if (query.length > 100) {
        return fail(res, 400, "Search must be 100 characters or less");
      }
      const search = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.name = { $regex: search, $options: "i" };
    }

    const [categories, total] = await Promise.all([
      WasteCategory.find(filter)
        .sort(sort)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      WasteCategory.countDocuments(filter),
    ]);

    res.json({
      success: true,
      categories,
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

export async function createCategory(req, res, next) {
  try {
    const { data, errors, isValid } = validateCategoryInput(req.body);
    if (!isValid) {
      return res.status(400).json({
        success: false,
        message: Object.values(errors)[0],
        errors,
      });
    }

    const category = await WasteCategory.create(data);
    res.status(201).json({ success: true, category });
  } catch (error) {
    if (error?.code === 11000) {
      return fail(res, 409, "A category with this name already exists");
    }
    next(error);
  }
}

export async function updateCategory(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid category ID");
    }

    const { data, errors, isValid } = validateCategoryInput(req.body);
    if (!isValid) {
      return res.status(400).json({
        success: false,
        message: Object.values(errors)[0],
        errors,
      });
    }

    const category = await WasteCategory.findByIdAndUpdate(
      req.params.id,
      { $set: data },
      { new: true, runValidators: true }
    );
    if (!category) return fail(res, 404, "Waste category not found");

    res.json({ success: true, category });
  } catch (error) {
    if (error?.code === 11000) {
      return fail(res, 409, "A category with this name already exists");
    }
    next(error);
  }
}

export async function deleteCategory(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid category ID");
    }

    const category = await WasteCategory.findById(req.params.id);
    if (!category) return fail(res, 404, "Waste category not found");

    const used = await CollectionRequest.exists({
      "categories.categoryId": category._id,
    });
    if (used) {
      category.active = false;
      await category.save();
      return res.json({
        success: true,
        message: "Category is in use and was deactivated",
        active: false,
      });
    }

    await category.deleteOne();
    res.json({ success: true, message: "Waste category deleted" });
  } catch (error) {
    next(error);
  }
}
