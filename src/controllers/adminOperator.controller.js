import mongoose from "mongoose";
import { hashPassword } from "@better-auth/utils/password";
import CollectionRequest from "../models/CollectionRequest.js";
import { validateOperatorInput } from "../utils/adminValidator.js";
import { getListSort } from "../utils/listQuery.js";

const OPERATOR_SORTS = {
  newest: { createdAt: -1, _id: 1 },
  oldest: { createdAt: 1, _id: 1 },
  name_asc: { name: 1, _id: 1 },
  name_desc: { name: -1, _id: 1 },
};

function fail(res, status, message) {
  return res.status(status).json({ success: false, message });
}

function getPagination(query) {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 10, 1), 50);
  return { page, limit };
}

function formatOperator(user) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    phone: user.phone || "",
    active: user.active !== false,
    createdAt: user.createdAt,
  };
}

export async function listOperators(req, res, next) {
  try {
    const { page, limit } = getPagination(req.query);
    const sort = getListSort(req.query, OPERATOR_SORTS, "newest");
    const users = mongoose.connection.db.collection("user");
    const filter = { role: "operator" };

    if (typeof req.query.search === "string" && req.query.search.trim()) {
      const search = req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (search.length > 100) {
        return fail(res, 400, "Search must be 100 characters or less");
      }
      filter.$or = [
        { name: { $regex: search, $options: "i" } },
        { email: { $regex: search, $options: "i" } },
      ];
    }

    if (req.query.active !== undefined) {
      if (!["true", "false"].includes(req.query.active)) {
        return fail(res, 400, "Active filter must be true or false");
      }
      filter.active =
        req.query.active === "true" ? { $ne: false } : false;
    }

    const [items, total] = await Promise.all([
      users
        .find(filter)
        .sort(sort)
        .skip((page - 1) * limit)
        .limit(limit)
        .toArray(),
      users.countDocuments(filter),
    ]);

    res.json({
      success: true,
      operators: items.map(formatOperator),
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

export async function getOperatorDetails(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid operator ID");
    }

    const operatorId = new mongoose.Types.ObjectId(req.params.id);
    const { page, limit } = getPagination(req.query);
    const operator = await mongoose.connection.db.collection("user").findOne({
      _id: operatorId,
      role: "operator",
    });
    if (!operator) return fail(res, 404, "Operator not found");

    const [requestStats, assignedRequests, totalRequests] = await Promise.all([
      CollectionRequest.aggregate([
        { $match: { operatorId } },
        {
          $group: {
            _id: null,
            totalAssigned: { $sum: 1 },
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
            collectedWeight: {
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
      CollectionRequest.find({ operatorId })
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .select("requestNumber status preferredPickupDate pickupAddress")
        .lean(),
      CollectionRequest.countDocuments({ operatorId }),
    ]);

    res.json({
      success: true,
      operator: formatOperator(operator),
      stats: requestStats[0] || {
        totalAssigned: 0,
        scheduled: 0,
        collected: 0,
        completed: 0,
        collectedWeight: 0,
      },
      assignedRequests,
      pagination: {
        page,
        limit,
        total: totalRequests,
        totalPages: Math.ceil(totalRequests / limit),
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function createOperator(req, res, next) {
  try {
    const { data, errors, isValid } = validateOperatorInput(req.body, {
      create: true,
    });
    if (!isValid) {
      return res.status(400).json({
        success: false,
        message: Object.values(errors)[0],
        errors,
      });
    }

    const db = mongoose.connection.db;
    const users = db.collection("user");
    const existing = await users.findOne({ email: data.email });
    if (existing) return fail(res, 409, "An account with this email already exists");

    const now = new Date();
    const userId = new mongoose.Types.ObjectId();
    const passwordHash = await hashPassword(data.password);

    await users.insertOne({
      _id: userId,
      name: data.name,
      email: data.email,
      emailVerified: true,
      phone: data.phone,
      role: "operator",
      active: true,
      createdAt: now,
      updatedAt: now,
    });

    await db.collection("account").insertOne({
      _id: new mongoose.Types.ObjectId(),
      accountId: userId.toString(),
      providerId: "credential",
      userId,
      password: passwordHash,
      createdAt: now,
      updatedAt: now,
    });

    res.status(201).json({
      success: true,
      message: "Operator account created",
      operator: formatOperator({
        _id: userId,
        name: data.name,
        email: data.email,
        phone: data.phone,
        active: true,
        createdAt: now,
      }),
    });
  } catch (error) {
    next(error);
  }
}

export async function resetOperatorPassword(req, res, next) {
    try {
      if (!mongoose.isValidObjectId(req.params.id)) {
        return fail(res, 400, "Invalid operator ID");
      }

      const password =
        typeof req.body.password === "string" ? req.body.password : "";
      if (
        password.length < 8 ||
        !/[A-Z]/.test(password) ||
        !/[a-z]/.test(password) ||
        !/[0-9]/.test(password)
      ) {
        return fail(
          res,
          400,
          "Temporary password must be 8 characters with uppercase, lowercase and a number"
        );
      }

      const operatorId = new mongoose.Types.ObjectId(req.params.id);
      const db = mongoose.connection.db;
      const operator = await db.collection("user").findOne({
        _id: operatorId,
        role: "operator",
      });
      if (!operator) return fail(res, 404, "Operator not found");

      const passwordHash = await hashPassword(password);
      const now = new Date();

      await db.collection("account").updateOne(
        { userId: operatorId, providerId: "credential" },
        {
          $set: {
            accountId: operatorId.toString(),
            password: passwordHash,
            updatedAt: now,
          },
          $setOnInsert: {
            _id: new mongoose.Types.ObjectId(),
            createdAt: now,
          },
        },
        { upsert: true }
      );

      await db.collection("user").updateOne(
        { _id: operatorId, role: "operator" },
        { $set: { emailVerified: true, updatedAt: now } }
      );

      res.json({
        success: true,
        message: "Operator temporary password reset successfully",
      });
    } catch (error) {
      next(error);
  }
}

export async function updateOperator(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid operator ID");
    }

    const { data, errors, isValid } = validateOperatorInput(req.body, {
      partial: true,
    });
    if (!isValid) {
      return res.status(400).json({
        success: false,
        message: Object.values(errors)[0],
        errors,
      });
    }

    const users = mongoose.connection.db.collection("user");
    const operatorId = new mongoose.Types.ObjectId(req.params.id);
    if (data.email) {
      const existing = await users.findOne({
        email: data.email,
        _id: { $ne: operatorId },
      });
      if (existing) {
        return fail(res, 409, "An account with this email already exists");
      }
    }

    const result = await users.updateOne(
      { _id: operatorId, role: "operator" },
      { $set: { ...data, updatedAt: new Date() } }
    );
    if (result.matchedCount === 0) {
      return fail(res, 404, "Operator not found");
    }

    res.json({ success: true, message: "Operator updated" });
  } catch (error) {
    if (error?.code === 11000) {
      return fail(res, 409, "An account with this email already exists");
    }
    next(error);
  }
}

export async function deleteOperator(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid operator ID");
    }

    const operatorId = new mongoose.Types.ObjectId(req.params.id);
    const users = mongoose.connection.db.collection("user");
    const operator = await users.findOne({
      _id: operatorId,
      role: "operator",
    });
    if (!operator) return fail(res, 404, "Operator not found");

    const used = await CollectionRequest.exists({ operatorId });
    if (used) {
      await users.updateOne(
        { _id: operatorId, role: "operator" },
        { $set: { active: false, updatedAt: new Date() } }
      );
      return res.json({
        success: true,
        message: "Operator has existing requests and was deactivated",
        active: false,
      });
    }

    await Promise.all([
      users.deleteOne({ _id: operatorId, role: "operator" }),
      mongoose.connection.db.collection("account").deleteMany({ userId: operatorId }),
    ]);

    res.json({ success: true, message: "Operator deleted" });
  } catch (error) {
    next(error);
  }
}
