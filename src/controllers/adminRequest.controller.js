import mongoose from "mongoose";
import CollectionRequest from "../models/CollectionRequest.js";
import {
  PAYMENT_STATUSES,
  REQUEST_STATUSES,
} from "../config/constants.js";
import { createNotification } from "../utils/notifications.js";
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

export async function listRequests(req, res, next) {
  try {
    const { page, limit } = getPagination(req.query);
    const sort = getListSort(req.query, REQUEST_SORTS, "newest");
    const match = {};
    const status = typeof req.query.status === "string" ? req.query.status : "";
    const paymentStatus =
      typeof req.query.paymentStatus === "string"
        ? req.query.paymentStatus
        : "";
    const search =
      typeof req.query.search === "string" ? req.query.search.trim() : "";

    if (status) {
      if (!REQUEST_STATUSES.includes(status)) {
        return fail(res, 400, "Invalid request status");
      }
      match.status = status;
    }
    if (paymentStatus) match.paymentStatus = paymentStatus;
    if (paymentStatus && !PAYMENT_STATUSES.includes(paymentStatus)) {
      return fail(res, 400, "Invalid payment status");
    }
    if (search.length > 100) {
      return fail(res, 400, "Search must be 100 characters or less");
    }

    const pipeline = [
      { $match: match },
      {
        $lookup: {
          from: "user",
          localField: "customerId",
          foreignField: "_id",
          as: "customer",
        },
      },
      { $unwind: { path: "$customer", preserveNullAndEmptyArrays: true } },
    ];

    if (search) {
      const regex = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      pipeline.push({
        $match: {
          $or: [
            { requestNumber: { $regex: regex, $options: "i" } },
            { "customer.name": { $regex: regex, $options: "i" } },
          ],
        },
      });
    }

    pipeline.push(
      { $sort: sort },
      {
        $facet: {
          items: [
            { $skip: (page - 1) * limit },
            { $limit: limit },
            {
              $project: {
                requestNumber: 1,
                status: 1,
                paymentStatus: 1,
                operatorId: 1,
                estimatedFee: 1,
                finalFee: 1,
                preferredPickupDate: 1,
                createdAt: 1,
                customer: {
                  id: "$customer._id",
                  name: "$customer.name",
                  email: "$customer.email",
                },
              },
            },
          ],
          total: [{ $count: "count" }],
        },
      }
    );

    const [result] = await CollectionRequest.aggregate(pipeline);
    const total = result?.total?.[0]?.count || 0;

    res.json({
      success: true,
      requests: result?.items || [],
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

export async function getRequest(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid request ID");
    }

    const request = await CollectionRequest.findById(req.params.id).lean();
    if (!request) return fail(res, 404, "Collection request not found");

    const users = mongoose.connection.db.collection("user");
    const [customer, operator] = await Promise.all([
      users.findOne({ _id: request.customerId }),
      request.operatorId ? users.findOne({ _id: request.operatorId }) : null,
    ]);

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
        operator: operator
          ? {
              id: operator._id.toString(),
              name: operator.name,
              email: operator.email,
              phone: operator.phone || "",
            }
          : null,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function approveRequest(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid request ID");
    }
    if (!mongoose.isValidObjectId(req.body.operatorId)) {
      return fail(res, 400, "Select a valid operator");
    }

    const operatorId = new mongoose.Types.ObjectId(req.body.operatorId);
    const operator = await mongoose.connection.db.collection("user").findOne({
      _id: operatorId,
      role: "operator",
      active: { $ne: false },
    });
    if (!operator) return fail(res, 400, "The selected operator is unavailable");

    const request = await CollectionRequest.findOneAndUpdate(
      { _id: req.params.id, status: "REQUESTED" },
      {
        $set: {
          status: "APPROVED",
          operatorId,
          updatedAt: new Date(),
        },
      },
      { new: true }
    );
    if (!request) {
      return fail(res, 409, "Only REQUESTED requests can be approved");
    }

    await Promise.all([
      createNotification({
        userId: request.customerId,
        title: "Request approved",
        message: `${request.requestNumber} was approved and assigned to an Operator`,
        type: "request",
        link: `/dashboard/requests/${request._id}`,
      }),
      createNotification({
        userId: request.operatorId,
        title: "New assigned request",
        message: `${request.requestNumber} was assigned to you`,
        type: "request",
        link: `/operator/requests/${request._id}`,
      }),
    ]);

    res.json({ success: true, request });
  } catch (error) {
    next(error);
  }
}

export async function rejectRequest(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid request ID");
    }

    const reason =
      typeof req.body.reason === "string" ? req.body.reason.trim() : "";
    if (reason.length < 5 || reason.length > 1000) {
      return fail(res, 400, "Rejection reason must be 5 to 1000 characters");
    }

    const request = await CollectionRequest.findOneAndUpdate(
      {
        _id: req.params.id,
        status: { $in: ["REQUESTED", "APPROVED", "SCHEDULED"] },
      },
      {
        $set: {
          status: "REJECTED",
          rejectionReason: reason,
          updatedAt: new Date(),
        },
      },
      { new: true }
    );
    if (!request) {
      return fail(res, 409, "This request cannot be rejected");
    }

    await createNotification({
      userId: request.customerId,
      title: "Request rejected",
      message: `${request.requestNumber} was rejected: ${reason}`,
      type: "request",
      link: `/dashboard/requests/${request._id}`,
    });
    if (request.operatorId) {
      await createNotification({
        userId: request.operatorId,
        title: "Assigned request rejected",
        message: `${request.requestNumber} was rejected by Admin`,
        type: "request",
        link: `/operator/requests/${request._id}`,
      });
    }

    res.json({ success: true, request });
  } catch (error) {
    next(error);
  }
}

export async function cancelRequest(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid request ID");
    }

    const request = await CollectionRequest.findOneAndUpdate(
      {
        _id: req.params.id,
        status: { $in: ["REQUESTED", "APPROVED", "SCHEDULED"] },
      },
      { $set: { status: "CANCELLED", updatedAt: new Date() } },
      { new: true }
    );
    if (!request) {
      return fail(res, 409, "Only requests before collection can be cancelled");
    }

    const notifications = [
      createNotification({
        userId: request.customerId,
        title: "Request cancelled",
        message: `${request.requestNumber} was cancelled by Admin`,
        type: "request",
        link: `/dashboard/requests/${request._id}`,
      }),
    ];
    if (request.operatorId) {
      notifications.push(
        createNotification({
          userId: request.operatorId,
          title: "Assigned request cancelled",
          message: `${request.requestNumber} was cancelled by Admin`,
          type: "request",
          link: `/operator/requests/${request._id}`,
        })
      );
    }
    await Promise.all(notifications);

    res.json({ success: true, request });
  } catch (error) {
    next(error);
  }
}

export async function reassignRequest(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid request ID");
    }
    if (!mongoose.isValidObjectId(req.body.operatorId)) {
      return fail(res, 400, "Select a valid operator");
    }

    const operatorId = new mongoose.Types.ObjectId(req.body.operatorId);
    const operator = await mongoose.connection.db.collection("user").findOne({
      _id: operatorId,
      role: "operator",
      active: { $ne: false },
    });
    if (!operator) return fail(res, 400, "The selected operator is unavailable");

    const request = await CollectionRequest.findOneAndUpdate(
      {
        _id: req.params.id,
        status: { $in: ["APPROVED", "SCHEDULED"] },
      },
      { $set: { operatorId, updatedAt: new Date() } },
      { new: true }
    );
    if (!request) {
      return fail(res, 409, "This request cannot be reassigned");
    }

    res.json({ success: true, request });
  } catch (error) {
    next(error);
  }
}
