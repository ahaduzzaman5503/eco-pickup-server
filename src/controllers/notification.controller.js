import mongoose from "mongoose";
import Notification from "../models/Notification.js";

function fail(res, status, message) {
  return res.status(status).json({ success: false, message });
}

export async function listNotifications(req, res, next) {
  try {
    const notifications = await Notification.find({
      userId: req.user._id,
    })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();

    res.json({ success: true, notifications });
  } catch (error) {
    next(error);
  }
}

export async function markNotificationRead(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, 400, "Invalid notification ID");
    }

    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      { $set: { read: true } },
      { new: true }
    );
    if (!notification) return fail(res, 404, "Notification not found");

    res.json({ success: true, notification });
  } catch (error) {
    next(error);
  }
}
