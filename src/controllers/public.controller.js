import mongoose from "mongoose";
import WasteCategory from "../models/WasteCategory.js";
import ServiceArea from "../models/ServiceArea.js";
import RecyclingCenter from "../models/RecyclingCenter.js";

function formatCategory(category) {
  return {
    id: category._id.toString(),
    name: category.name,
    description: category.description,
    acceptedWasteExamples: category.acceptedWasteExamples || [],
    image: category.image,
    pricePerKg: category.pricePerKg,
    active: category.active,
  };
}

export async function listCategories(req, res, next) {
  try {
    const categories = await WasteCategory.find({ active: true })
      .sort({ name: 1 })
      .lean();

    res.json({
      success: true,
      categories: categories.map(formatCategory),
    });
  } catch (error) {
    next(error);
  }
}

export async function getCategory(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid waste category ID",
      });
    }

    const category = await WasteCategory.findOne({
      _id: req.params.id,
      active: true,
    }).lean();

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Waste category not found",
      });
    }

    res.json({ success: true, category: formatCategory(category) });
  } catch (error) {
    next(error);
  }
}

export async function listServices(req, res, next) {
  try {
    const categories = await WasteCategory.find({ active: true })
      .sort({ name: 1 })
      .lean();

    res.json({
      success: true,
      services: categories.map(formatCategory),
    });
  } catch (error) {
    next(error);
  }
}

export async function listAreas(req, res, next) {
  try {
    const areas = await ServiceArea.find({ active: true })
      .sort({ city: 1, name: 1 })
      .lean();

    res.json({
      success: true,
      areas: areas.map((area) => ({
        id: area._id.toString(),
        name: area.name,
        city: area.city,
        description: area.description,
      })),
    });
  } catch (error) {
    next(error);
  }
}

export async function listRecyclingCenters(req, res, next) {
  try {
    const centers = await RecyclingCenter.find({ active: true })
      .sort({ city: 1, name: 1 })
      .lean();

    res.json({
      success: true,
      centers: centers.map((center) => ({
        id: center._id.toString(),
        name: center.name,
        city: center.city,
        address: center.address,
      })),
    });
  } catch (error) {
    next(error);
  }
}
