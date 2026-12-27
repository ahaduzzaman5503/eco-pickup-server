import mongoose from "mongoose";
import CollectionRequest from "../models/CollectionRequest.js";
import RecyclingCenter from "../models/RecyclingCenter.js";
import { REQUEST_STATUSES } from "../config/constants.js";
import {
  createNotification,
  createRoleNotifications,
} from "../utils/notifications.js";
import { getListSort } from "../utils/listQuery.js";

const REQUEST_SORTS = {
  newest: { createdAt: -1, _id: 1 },
  oldest: { createdAt: 1, _id: 1 },
  pickup_soonest: { preferredPickupDate: 1, _id: 1 },
  pickup_latest: { preferredPickupDate: -1, _id: 1 },
  request_asc: { requestNumber: 1, _id: 1 },
  request_desc: { requestNumber: -1, _id: 1 },
};

function fail(res, status, message) {
  return res.status(status).json({ success: false, message });
}

function getPagination(query) {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 10, 1), 50);
  return { page, limit };
}

function validateSchedule(body) {
  const dateValue = body.scheduledPickupDate;
  if (
    typeof dateValue !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(dateValue)
  ) {
    return { error: "Scheduled pickup date must be today or later" };
  }

  const date = new Date(`${dateValue}T00:00:00Z`);
  const today = new Date().toISOString().slice(0, 10);
  const timeSlot =
    typeof body.scheduledTimeSlot === "string"
      ? body.scheduledTimeSlot.trim()
      : "";
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== dateValue ||
    dateValue < today
  ) {
    return { error: "Scheduled pickup date must be today or later" };
  }
  if (!timeSlot) {
    return { error: "Scheduled time slot is required" };
  }
  return { date, timeSlot };
}

export async function getOperatorStats(req, res, next) {
  try {
    const operatorId = req.user._id;
    const [statsRows, categoryRows, statusRows] = await Promise.all([
      CollectionRequest.aggregate([
        { $match: { operatorId } },
        {
          $group: {
            _id: null,
            totalAssigned: { $sum: 1 },
            newAssigned: {
              $sum: { $cond: [{ $eq: ["$status", "APPROVED"] }, 1, 0] },
            },
            scheduled: {
              $sum: { $cond: [{ $eq: ["$status", "SCHEDULED"] }, 1, 0] },
            },
            collected: {
              $sum: {
                $cond: [
                  {
                    $in: [
                      "$status",
                      ["COLLECTED", "AWAITING_PAYMENT", "PAID", "COMPLETED"],
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            completed: {
              $sum: { $cond: [{ $eq: ["$status", "COMPLETED"] }, 1, 0] },
            },
            totalCollectedWeight: {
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
      CollectionRequest.aggregate([
        {
          $match: {
            operatorId,
            status: {
              $in: ["COLLECTED", "AWAITING_PAYMENT", "PAID", "COMPLETED"],
            },
          },
        },
        { $unwind: "$categories" },
        { $match: { "categories.actualWeight": { $ne: null } } },
        {
          $group: {
            _id: "$categories.categoryName",
            weight: { $sum: { $ifNull: ["$categories.actualWeight", 0] } },
          },
        },
        { $sort: { weight: -1 } },
      ]),
      CollectionRequest.aggregate([
        { $match: { operatorId } },
        { $group: { _id: "$status", requests: { $sum: 1 } } },
        { $sort: { requests: -1, _id: 1 } },
      ]),
    ]);

    const stats = statsRows[0] || {};
    res.json({
      success: true,
      stats: {
        totalAssigned: stats.totalAssigned || 0,
        newAssigned: stats.newAssigned || 0,
        scheduled: stats.scheduled || 0,
        collected: stats.collected || 0,
        completed: stats.completed || 0,
        totalCollectedWeight: stats.totalCollectedWeight || 0,
      },
      categoryDistribution: categoryRows,
      statusDistribution: statusRows,
    });
  } catch (error) {
    next(error);
  }
}

export async function listAssignedRequests(req, res, next) {
  try {
    const { page, limit } = getPagination(req.query);
    const sort = getListSort(req.query, REQUEST_SORTS, "newest");
    const filter = { operatorId: req.user._id };
    const status = typeof req.query.status === "string" ? req.query.status : "";
    const search =
      typeof req.query.search === "string" ? req.query.search.trim() : "";

    if (status) {
      if (!REQUEST_STATUSES.includes(status)) {
        return fail(res, 400, "Invalid request status");
      }
      filter.status = status;
    }
    if (search) {
      if (search.length > 100) {
        return fail(res, 400, "Search must be 100 characters or less");
      }
      filter.requestNumber = {
        $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        $options: "i",
      };
    }

    const [requests, total] = await Promise.all([
      CollectionRequest.find(filter)
        .sort(sort)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      CollectionRequest.countDocuments(filter),
    ]);
    const customerIds = [
      ...new Map(
        requests.map((request) => [
          request.customerId.toString(),
          request.customerId,
        ])
      ).values(),
    ];
    const customers =
      customerIds.length === 0
        ? []
        : await mongoose.connection.db
            .collection("user")
            .find({ _id: { $in: customerIds } })
            .project({ name: 1 })
            .toArray();
    const customerNameById = new Map(
      customers.map((customer) => [customer._id.toString(), customer.name])
    );

    res.json({
      success: true,
      requests: requests.map((request) => ({
        ...request,
        customer: {
          name: customerNameById.get(request.customerId.toString()) || "",
        },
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

export async function getAssignedRequest(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid request ID");
    }

    const request = await CollectionRequest.findOne({
      _id: req.params.id,
      operatorId: req.user._id,
    }).lean();
    if (!request) return fail(res, 404, "Assigned request not found");

    const customer = await mongoose.connection.db.collection("user").findOne({
      _id: request.customerId,
    });

    res.json({
      success: true,
      request: {
        ...request,
        customer: customer
          ? {
              id: customer._id.toString(),
              name: customer.name,
              email: customer.email,
              phone: customer.phone || "",
            }
          : null,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function schedulePickup(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid request ID");
    }

    const validation = validateSchedule(req.body);
    if (validation.error) return fail(res, 400, validation.error);

    const request = await CollectionRequest.findOneAndUpdate(
      {
        _id: req.params.id,
        operatorId: req.user._id,
        status: "APPROVED",
      },
      {
        $set: {
          status: "SCHEDULED",
          scheduledPickupDate: validation.date,
          scheduledTimeSlot: validation.timeSlot,
          updatedAt: new Date(),
        },
      },
      { new: true }
    );
    if (!request) {
      return fail(res, 409, "Only APPROVED assigned requests can be scheduled");
    }

    await createNotification({
      userId: request.customerId,
      title: "Pickup scheduled",
      message: `${request.requestNumber} has a confirmed pickup schedule`,
      type: "schedule",
      link: `/dashboard/requests/${request._id}`,
    });

    res.json({ success: true, request });
  } catch (error) {
    next(error);
  }
}

export async function recordCollection(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid request ID");
    }
    if (!Array.isArray(req.body.categories) || req.body.categories.length === 0) {
      return fail(res, 400, "Actual collected weights are required");
    }

    const request = await CollectionRequest.findOne({
      _id: req.params.id,
      operatorId: req.user._id,
      status: "SCHEDULED",
    });
    if (!request) {
      return fail(res, 409, "Only SCHEDULED assigned requests can be collected");
    }

    const selectedMap = new Map(
      request.categories.map((item) => [item.categoryId.toString(), item])
    );
    const seen = new Set();
    let finalFee = 0;

    for (const item of req.body.categories) {
      const categoryId = item?.categoryId;
      if (!mongoose.isValidObjectId(categoryId) || seen.has(categoryId)) {
        return fail(res, 400, "Invalid or duplicate category");
      }
      const normalizedCategoryId = new mongoose.Types.ObjectId(
        categoryId
      ).toString();
      if (seen.has(normalizedCategoryId)) {
        return fail(res, 400, "Invalid or duplicate category");
      }
      seen.add(normalizedCategoryId);

      const selected = selectedMap.get(normalizedCategoryId);
      if (!selected) {
        return fail(res, 400, "A category does not belong to this request");
      }

      const actualWeight = Number(item.actualWeight);
      if (
        !Number.isFinite(actualWeight) ||
        actualWeight <= 0 ||
        actualWeight > 100000
      ) {
        return fail(
          res,
          400,
          "Actual weight must be greater than 0 and no more than 100,000 kg"
        );
      }

      selected.actualWeight = actualWeight;
      finalFee += actualWeight * selected.unitPrice;
    }

    if (seen.size !== request.categories.length) {
      return fail(res, 400, "Record actual weight for every selected category");
    }
    if (!Number.isFinite(finalFee) || finalFee <= 0) {
      return fail(res, 400, "The final collection fee could not be calculated");
    }

    if (
      (req.body.collectionProofImage !== undefined &&
        typeof req.body.collectionProofImage !== "string") ||
      (req.body.collectionNotes !== undefined &&
        typeof req.body.collectionNotes !== "string")
    ) {
      return fail(res, 400, "Collection proof and notes must be text values");
    }
    const collectionProofImage =
      typeof req.body.collectionProofImage === "string"
        ? req.body.collectionProofImage.trim()
        : "";
    const collectionNotes =
      typeof req.body.collectionNotes === "string"
        ? req.body.collectionNotes.trim()
        : "";
    if (collectionProofImage.length > 500 || collectionNotes.length > 1000) {
      return fail(res, 400, "Collection proof or notes exceed the allowed length");
    }

    request.collectionProofImage = collectionProofImage;
    request.collectionNotes = collectionNotes;
    request.collectedAt = new Date();
    request.finalFee = finalFee;
    request.status = "COLLECTED";
    await request.save();

    await createNotification({
      userId: request.customerId,
      title: "Waste collected",
      message: `${request.requestNumber} has been collected`,
      type: "collection",
      link: `/dashboard/requests/${request._id}`,
    });

    res.json({ success: true, request });
  } catch (error) {
    next(error);
  }
}

export async function finalizeCollection(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid request ID");
    }

    const request = await CollectionRequest.findOneAndUpdate(
      {
        _id: req.params.id,
        operatorId: req.user._id,
        status: "COLLECTED",
      },
      {
        $set: {
          status: "AWAITING_PAYMENT",
          updatedAt: new Date(),
        },
      },
      { new: true }
    );
    if (!request) {
      return fail(res, 409, "Only COLLECTED requests can be finalized");
    }

    await createNotification({
      userId: request.customerId,
      title: "Final fee ready",
      message: `${request.requestNumber} is ready for payment`,
      type: "payment",
      link: `/dashboard/requests/${request._id}`,
    });

    res.json({ success: true, request });
  } catch (error) {
    next(error);
  }
}

export async function recordRecycling(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid request ID");
    }
    if (!Array.isArray(req.body.categories) || req.body.categories.length === 0) {
      return fail(res, 400, "Recycling quantities are required");
    }

    const request = await CollectionRequest.findOne({
      _id: req.params.id,
      operatorId: req.user._id,
      status: "PAID",
    });
    if (!request) {
      return fail(res, 409, "Only PAID requests can be processed");
    }

    const selectedMap = new Map(
      request.categories.map((item) => [item.categoryId.toString(), item])
    );
    const seen = new Set();
    const recyclingCenterNames = [
      ...new Set(
        req.body.categories
          .map((item) =>
            typeof item?.recyclingCenter === "string"
              ? item.recyclingCenter.trim()
              : ""
          )
          .filter(Boolean)
      ),
    ];
    const activeCenters =
      recyclingCenterNames.length === 0
        ? []
        : await RecyclingCenter.find({
            active: true,
            name: { $in: recyclingCenterNames },
          })
            .select("name")
            .lean();
    const activeCenterNames = new Set(
      activeCenters.map((center) => center.name)
    );

    for (const item of req.body.categories) {
      const categoryId = item?.categoryId;
      if (!mongoose.isValidObjectId(categoryId) || seen.has(categoryId)) {
        return fail(res, 400, "Invalid or duplicate category");
      }
      const normalizedCategoryId = new mongoose.Types.ObjectId(
        categoryId
      ).toString();
      if (seen.has(normalizedCategoryId)) {
        return fail(res, 400, "Invalid or duplicate category");
      }
      seen.add(normalizedCategoryId);

      const selected = selectedMap.get(normalizedCategoryId);
      if (!selected || selected.actualWeight == null) {
        return fail(res, 400, "Invalid category or missing actual weight");
      }
      if (selected.processingStatus === "PROCESSED") {
        return fail(res, 409, "This category has already been processed");
      }

      const recyclable = Number(item.recyclableWeight);
      const nonRecyclable = Number(item.nonRecyclableWeight);
      if (
        !Number.isFinite(recyclable) ||
        !Number.isFinite(nonRecyclable) ||
        recyclable < 0 ||
        nonRecyclable < 0 ||
        Math.abs(
          recyclable + nonRecyclable - selected.actualWeight
        ) > 1e-6
      ) {
        return fail(
          res,
          400,
          "Recyclable and non-recyclable weights must equal actual weight"
        );
      }

      if (
        (item.recyclingCenter !== undefined &&
          typeof item.recyclingCenter !== "string") ||
        (item.processingNotes !== undefined &&
          typeof item.processingNotes !== "string")
      ) {
        return fail(res, 400, "Recycling center and notes must be text values");
      }
      const recyclingCenter =
        typeof item.recyclingCenter === "string"
          ? item.recyclingCenter.trim()
          : "";
      const processingNotes =
        typeof item.processingNotes === "string"
          ? item.processingNotes.trim()
          : "";
      if (
        recyclingCenter.length > 200 ||
        processingNotes.length > 1000
      ) {
        return fail(res, 400, "Recycling center or processing notes are too long");
      }
      if (recyclingCenter && !activeCenterNames.has(recyclingCenter)) {
        return fail(res, 400, "Select an active recycling center");
      }

      selected.recyclableWeight = recyclable;
      selected.nonRecyclableWeight = nonRecyclable;
      selected.recyclingCenter = recyclingCenter;
      selected.processingNotes = processingNotes;
      selected.processingStatus = "PROCESSED";
    }

    if (seen.size !== request.categories.length) {
      return fail(res, 400, "Process every selected category");
    }

    await request.save();
    res.json({ success: true, request });
  } catch (error) {
    next(error);
  }
}

export async function completeRequest(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid request ID");
    }

    const request = await CollectionRequest.findOne({
      _id: req.params.id,
      operatorId: req.user._id,
      status: "PAID",
    });
    if (!request) {
      return fail(res, 409, "Only PAID requests can be completed");
    }
    if (
      request.categories.some(
        (category) => category.processingStatus !== "PROCESSED"
      )
    ) {
      return fail(res, 409, "Process every waste category first");
    }

    request.status = "COMPLETED";
    await request.save();

    await Promise.all([
      createNotification({
        userId: request.customerId,
        title: "Recycling completed",
        message: `${request.requestNumber} recycling processing is complete`,
        type: "completion",
        link: `/dashboard/requests/${request._id}`,
      }),
      createRoleNotifications({
        role: "admin",
        title: "Recycling completed",
        message: `${request.requestNumber} has completed recycling processing`,
        type: "completion",
        link: `/admin/requests`,
      }),
    ]);

    res.json({ success: true, request });
  } catch (error) {
    next(error);
  }
}
