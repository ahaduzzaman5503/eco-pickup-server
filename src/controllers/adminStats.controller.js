import mongoose from "mongoose";
import CollectionRequest from "../models/CollectionRequest.js";
import Payment from "../models/Payment.js";

export async function getAdminStats(req, res, next) {
  try {
    const users = mongoose.connection.db.collection("user");
    const [
      totalCustomers,
      totalOperators,
      requestStats,
      paidStats,
    ] = await Promise.all([
      users.countDocuments({ role: "customer" }),
      users.countDocuments({ role: "operator" }),
      CollectionRequest.aggregate([
        {
          $group: {
            _id: null,
            totalRequests: { $sum: 1 },
            pendingRequests: {
              $sum: { $cond: [{ $eq: ["$status", "REQUESTED"] }, 1, 0] },
            },
            scheduledPickups: {
              $sum: { $cond: [{ $eq: ["$status", "SCHEDULED"] }, 1, 0] },
            },
            completedRequests: {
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
            totalRecycledWaste: {
              $sum: {
                $reduce: {
                  input: "$categories",
                  initialValue: 0,
                  in: {
                    $add: [
                      "$$value",
                      {
                        $cond: [
                          { $eq: ["$$this.processingStatus", "PROCESSED"] },
                          { $ifNull: ["$$this.recyclableWeight", 0] },
                          0,
                        ],
                      },
                    ],
                  },
                },
              },
            },
          },
        },
      ]),
      Payment.aggregate([
        { $match: { status: "PAID" } },
        { $group: { _id: null, totalRevenue: { $sum: "$amount" } } },
      ]),
    ]);

    const stats = requestStats[0] || {};
    res.json({
      success: true,
      stats: {
        totalCustomers,
        totalOperators,
        totalRequests: stats.totalRequests || 0,
        pendingRequests: stats.pendingRequests || 0,
        scheduledPickups: stats.scheduledPickups || 0,
        completedRequests: stats.completedRequests || 0,
        totalWasteCollected: stats.totalWasteCollected || 0,
        totalRecycledWaste: stats.totalRecycledWaste || 0,
        totalRevenue: paidStats[0]?.totalRevenue || 0,
      },
    });
  } catch (error) {
    next(error);
  }
}
