import CollectionRequest from "../models/CollectionRequest.js";
import Payment from "../models/Payment.js";

export async function getAdminAnalytics(req, res, next) {
  try {
    const [
      monthlyRequests,
      monthlyRevenue,
      categoryDistribution,
      recycledVsNonRecycled,
      statusDistribution,
      areaDistribution,
      recyclingCenterPerformance,
    ] = await Promise.all([
      CollectionRequest.aggregate([
        {
          $group: {
            _id: {
              $dateToString: { format: "%Y-%m", date: "$createdAt" },
            },
            requests: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, month: "$_id", requests: 1 } },
      ]),
      Payment.aggregate([
        { $match: { status: "PAID" } },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m",
                date: { $ifNull: ["$paidAt", "$createdAt"] },
              },
            },
            revenue: { $sum: "$amount" },
          },
        },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, month: "$_id", revenue: 1 } },
      ]),
      CollectionRequest.aggregate([
        { $unwind: "$categories" },
        { $match: { "categories.actualWeight": { $gt: 0 } } },
        {
          $group: {
            _id: "$categories.categoryName",
            weight: {
              $sum: { $ifNull: ["$categories.actualWeight", 0] },
            },
          },
        },
        { $sort: { weight: -1 } },
        { $project: { _id: 0, category: "$_id", weight: 1 } },
      ]),
      CollectionRequest.aggregate([
        { $unwind: "$categories" },
        { $match: { "categories.processingStatus": "PROCESSED" } },
        {
          $group: {
            _id: null,
            recyclable: {
              $sum: { $ifNull: ["$categories.recyclableWeight", 0] },
            },
            nonRecyclable: {
              $sum: { $ifNull: ["$categories.nonRecyclableWeight", 0] },
            },
          },
        },
        { $project: { _id: 0 } },
      ]),
      CollectionRequest.aggregate([
        { $group: { _id: "$status", requests: { $sum: 1 } } },
        { $sort: { requests: -1 } },
        { $project: { _id: 0, status: "$_id", requests: 1 } },
      ]),
      CollectionRequest.aggregate([
        {
          $group: {
            _id: { $ifNull: ["$areaName", "Unspecified area"] },
            requests: { $sum: 1 },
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
        { $sort: { requests: -1 } },
        {
          $project: {
            _id: 0,
            area: "$_id",
            requests: 1,
            collectedWeight: 1,
          },
        },
      ]),
      CollectionRequest.aggregate([
        { $unwind: "$categories" },
        {
          $match: {
            "categories.processingStatus": "PROCESSED",
            "categories.recyclingCenter": { $type: "string", $ne: "" },
          },
        },
        {
          $group: {
            _id: "$categories.recyclingCenter",
            requestIds: { $addToSet: "$_id" },
            recyclableWeight: {
              $sum: { $ifNull: ["$categories.recyclableWeight", 0] },
            },
          },
        },
        { $sort: { recyclableWeight: -1 } },
        {
          $project: {
            _id: 0,
            center: "$_id",
            recyclableWeight: 1,
            requests: { $size: "$requestIds" },
          },
        },
      ]),
    ]);

    res.json({
      success: true,
      analytics: {
        monthlyRequests,
        monthlyRevenue,
        categoryDistribution,
        recycledVsNonRecycled: recycledVsNonRecycled[0] || {
          recyclable: 0,
          nonRecyclable: 0,
        },
        statusDistribution,
        areaDistribution,
        recyclingCenterPerformance,
      },
    });
  } catch (error) {
    next(error);
  }
}
