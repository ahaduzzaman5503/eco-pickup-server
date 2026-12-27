import mongoose from "mongoose";
import CollectionRequest from "../models/CollectionRequest.js";
import RecyclingCenter from "../models/RecyclingCenter.js";
import { getListSort } from "../utils/listQuery.js";

const CENTER_SORTS = {
  newest: { createdAt: -1, _id: 1 },
  oldest: { createdAt: 1, _id: 1 },
  name_asc: { name: 1, _id: 1 },
  name_desc: { name: -1, _id: 1 },
  city_asc: { city: 1, name: 1 },
  city_desc: { city: -1, name: 1 },
};

function fail(res, status, message) {
  return res.status(status).json({ success: false, message });
}

function getPagination(query) {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 10, 1), 50);
  return { page, limit };
}

function validate(body = {}) {
  const errors = {};
  const data = {};

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length < 2 || name.length > 100) {
    errors.name = "Center name must be 2 to 100 characters";
  } else {
    data.name = name;
  }

  const city = typeof body.city === "string" ? body.city.trim() : "";
  if (city.length < 2 || city.length > 100) {
    errors.city = "City must be 2 to 100 characters";
  } else {
    data.city = city;
  }

  const address =
    typeof body.address === "string" ? body.address.trim() : "";
  if (address.length > 300) {
    errors.address = "Address must be 300 characters or less";
  } else {
    data.address = address;
  }

  if (body.active !== undefined) {
    if (typeof body.active !== "boolean") {
      errors.active = "Active must be true or false";
    } else {
      data.active = body.active;
    }
  }

  return {
    data,
    errors,
    isValid: Object.keys(errors).length === 0,
  };
}

export async function listRecyclingCenters(req, res, next) {
  try {
    const { page, limit } = getPagination(req.query);
    const sort = getListSort(req.query, CENTER_SORTS, "name_asc");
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
      filter.$or = [
        { name: { $regex: search, $options: "i" } },
        { city: { $regex: search, $options: "i" } },
      ];
    }

    const [centers, total] = await Promise.all([
      RecyclingCenter.find(filter)
        .sort(sort)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      RecyclingCenter.countDocuments(filter),
    ]);
    res.json({
      success: true,
      centers,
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

export async function createRecyclingCenter(req, res, next) {
  try {
    const { data, errors, isValid } = validate(req.body);
    if (!isValid) {
      return res.status(400).json({
        success: false,
        message: Object.values(errors)[0],
        errors,
      });
    }

    const center = await RecyclingCenter.create(data);
    res.status(201).json({ success: true, center });
  } catch (error) {
    if (error?.code === 11000) {
      return fail(res, 409, "A recycling center with this name already exists");
    }
    next(error);
  }
}

export async function updateRecyclingCenter(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid recycling center ID");
    }

    const { data, errors, isValid } = validate(req.body);
    if (!isValid) {
      return res.status(400).json({
        success: false,
        message: Object.values(errors)[0],
        errors,
      });
    }

    const center = await RecyclingCenter.findByIdAndUpdate(
      req.params.id,
      { $set: data },
      { new: true, runValidators: true }
    );
    if (!center) return fail(res, 404, "Recycling center not found");

    res.json({ success: true, center });
  } catch (error) {
    if (error?.code === 11000) {
      return fail(res, 409, "A recycling center with this name already exists");
    }
    next(error);
  }
}

export async function deleteRecyclingCenter(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid recycling center ID");
    }

    const center = await RecyclingCenter.findById(req.params.id);
    if (!center) return fail(res, 404, "Recycling center not found");

    const used = await CollectionRequest.exists({
      "categories.recyclingCenter": center.name,
    });
    if (used) {
      center.active = false;
      await center.save();
      return res.json({
        success: true,
        message: "Center is in use and was deactivated",
        active: false,
      });
    }

    await center.deleteOne();
    res.json({ success: true, message: "Recycling center deleted" });
  } catch (error) {
    next(error);
  }
}
