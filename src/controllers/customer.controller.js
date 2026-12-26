import crypto from "crypto";
import mongoose from "mongoose";
import CollectionRequest from "../models/CollectionRequest.js";
import Payment from "../models/Payment.js";
import ServiceArea from "../models/ServiceArea.js";
import WasteCategory from "../models/WasteCategory.js";
import { REQUEST_STATUSES } from "../config/constants.js";
import { validateCollectionRequest } from "../utils/requestValidator.js";
import { createRoleNotifications } from "../utils/notifications.js";

function fail(res, status, message) {
  return res.status(status).json({ success: false, message });
}

function createRequestNumber() {
  const random = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `ECP-${Date.now()}-${random}`;
}

function getPagination(query) {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 10, 1), 50);
  return { page, limit };
}

export async function createCollectionRequest(req, res, next) {
  try {
    const { data, errors, isValid } = validateCollectionRequest(req.body);
    if (!isValid) {
      return res.status(400).json({
        success: false,
        message: Object.values(errors)[0],
        errors,
      });
    }

    const categoryIds = data.categories.map((item) => item.categoryId);
    const [categories, area] = await Promise.all([
      WasteCategory.find({
        _id: { $in: categoryIds },
        active: true,
      }).lean(),
      ServiceArea.findOne({ _id: data.areaId, active: true }).lean(),
    ]);

    if (categories.length !== categoryIds.length) {
      return fail(res, 400, "One or more selected categories are unavailable");
    }
    if (!area) {
      return fail(res, 400, "The selected service area is unavailable");
    }

    const categoryMap = new Map(
      categories.map((category) => [category._id.toString(), category])
    );
    const selectedCategories = data.categories.map((item) => {
      const category = categoryMap.get(item.categoryId);
      return {
        categoryId: category._id,
        categoryName: category.name,
        description: item.description,
        image: item.image,
        estimatedWeight: item.estimatedWeight,
        unitPrice: category.pricePerKg,
      };
    });

    const estimatedFee = selectedCategories.reduce(
      (sum, item) => sum + item.estimatedWeight * item.unitPrice,
      0
    );

    const request = await CollectionRequest.create({
      requestNumber: createRequestNumber(),
      customerId: req.user._id,
      categories: selectedCategories,
      pickupAddress: data.pickupAddress,
      areaId: area._id,
      areaName: area.name,
      preferredPickupDate: data.preferredPickupDate,
      preferredTimeSlot: data.preferredTimeSlot,
      instructions: data.instructions,
      status: "REQUESTED",
      paymentStatus: "UNPAID",
      estimatedFee,
    });

    await createRoleNotifications({
      role: "admin",
      title: "New collection request",
      message: `${request.requestNumber} is waiting for review`,
      type: "request",
      link: "/admin/requests",
    });

    res.status(201).json({
      success: true,
      message: "Waste collection request submitted",
      request,
    });
  } catch (error) {
    next(error);
  }
}

export async function listMyRequests(req, res, next) {
  try {
    const { page, limit } = getPagination(req.query);
    const filter = { customerId: req.user._id };
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const status = typeof req.query.status === "string" ? req.query.status : "";

    if (search) {
      filter.requestNumber = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    }
    if (status) {
      if (!REQUEST_STATUSES.includes(status)) {
        return fail(res, 400, "Invalid request status");
      }
      filter.status = status;
    }

    const sort =
      req.query.sort === "oldest"
        ? { createdAt: 1, _id: 1 }
        : { createdAt: -1, _id: 1 };

    const [requests, total] = await Promise.all([
      CollectionRequest.find(filter)
        .sort(sort)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      CollectionRequest.countDocuments(filter),
    ]);

    res.json({
      success: true,
      requests,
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

export async function getMyRequest(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid request ID");
    }

    const request = await CollectionRequest.findOne({
      _id: req.params.id,
      customerId: req.user._id,
    }).lean();

    if (!request) {
      return fail(res, 404, "Collection request not found");
    }

    let operator = null;
    if (request.operatorId) {
      const user = await mongoose.connection.db.collection("user").findOne({
        _id: request.operatorId,
      });
      if (user) {
        operator = {
          id: user._id.toString(),
          name: user.name,
          phone: user.phone || "",
          email: user.email,
        };
      }
    }

    res.json({ success: true, request: { ...request, operator } });
  } catch (error) {
    next(error);
  }
}

export async function cancelMyRequest(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid request ID");
    }

    const request = await CollectionRequest.findOne({
      _id: req.params.id,
      customerId: req.user._id,
    });

    if (!request) {
      return fail(res, 404, "Collection request not found");
    }
    if (!["REQUESTED", "APPROVED", "SCHEDULED"].includes(request.status)) {
      return fail(res, 409, "This request can no longer be cancelled");
    }

    request.status = "CANCELLED";
    await request.save();

    res.json({
      success: true,
      message: "Collection request cancelled",
      status: request.status,
    });
  } catch (error) {
    next(error);
  }
}

export async function getCustomerStats(req, res, next) {
  try {
    const customerId = req.user._id;
    const [
      requestStats,
      paidStats,
      recentRequests,
      statusOverview,
    ] = await Promise.all([
      CollectionRequest.aggregate([
        { $match: { customerId } },
        {
          $group: {
            _id: null,
            totalRequests: { $sum: 1 },
            pendingRequests: {
              $sum: {
                $cond: [
                  { $in: ["$status", ["REQUESTED", "APPROVED"]] },
                  1,
                  0,
                ],
              },
            },
            scheduledPickups: {
              $sum: { $cond: [{ $eq: ["$status", "SCHEDULED"] }, 1, 0] },
            },
            completedCollections: {
              $sum: { $cond: [{ $eq: ["$status", "COMPLETED"] }, 1, 0] },
            },
            totalWasteCollected: {
              $sum: {
                $reduce: {
                  input: "$categories",
                  initialValue: 0,
                  in: {
                    $add: [
                      "$$value",
                      { $ifNull: ["$$this.actualWeight", 0] },
                    ],
                  },
                },
              },
            },
          },
        },
      ]),
      Payment.aggregate([
        { $match: { customerId, status: "PAID" } },
        { $group: { _id: null, totalPaid: { $sum: "$amount" } } },
      ]),
      CollectionRequest.find({ customerId })
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
      CollectionRequest.aggregate([
        { $match: { customerId } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1, _id: 1 } },
      ]),
    ]);

    const stats = requestStats[0] || {};
    res.json({
      success: true,
      stats: {
        totalRequests: stats.totalRequests || 0,
        pendingRequests: stats.pendingRequests || 0,
        scheduledPickups: stats.scheduledPickups || 0,
        completedCollections: stats.completedCollections || 0,
        totalWasteCollected: stats.totalWasteCollected || 0,
        totalAmountPaid: paidStats[0]?.totalPaid || 0,
      },
      recentRequests,
      statusOverview: statusOverview.map(({ _id, count }) => ({
        status: _id,
        count,
      })),
    });
  } catch (error) {
    next(error);
  }
}

export async function listMyPayments(req, res, next) {
  try {
    const { page, limit } = getPagination(req.query);
    const filter = { customerId: req.user._id };
    const [payments, total] = await Promise.all([
      Payment.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Payment.countDocuments(filter),
    ]);

    const requestNumbers = await CollectionRequest.find({
      _id: { $in: payments.map((payment) => payment.requestId) },
      customerId: req.user._id,
    })
      .select("_id requestNumber")
      .lean();
    const requestNumberById = new Map(
      requestNumbers.map((request) => [
        request._id.toString(),
        request.requestNumber,
      ])
    );

    res.json({
      success: true,
      payments: payments.map((payment) => ({
        ...payment,
        requestNumber:
          requestNumberById.get(payment.requestId.toString()) || null,
      })),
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

export async function getMyPayment(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid payment ID");
    }

    const payment = await Payment.findOne({
      _id: req.params.id,
      customerId: req.user._id,
    }).lean();
    if (!payment) {
      return fail(res, 404, "Payment record not found");
    }

    const request = await CollectionRequest.findOne({
      _id: payment.requestId,
      customerId: req.user._id,
    })
      .select("requestNumber status paymentStatus finalFee")
      .lean();

    res.json({
      success: true,
      payment: {
        ...payment,
        request: request
          ? {
              id: request._id.toString(),
              requestNumber: request.requestNumber,
              status: request.status,
              paymentStatus: request.paymentStatus,
              finalFee: request.finalFee,
            }
          : null,
      },
    });
  } catch (error) {
    next(error);
  }
}
