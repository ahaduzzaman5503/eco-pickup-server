import mongoose from "mongoose";
import Notification from "../models/Notification.js";

export async function createNotification({
  userId,
  title,
  message,
  type,
  link = "",
}) {
  if (!mongoose.isValidObjectId(userId)) return;
  await Notification.create({
    userId,
    title,
    message,
    type,
    link,
  });
}

export async function createRoleNotifications({
  role,
  title,
  message,
  type,
  link = "",
}) {
  const users = await mongoose.connection.db
    .collection("user")
    .find({ role })
    .project({ _id: 1 })
    .toArray();

  if (users.length === 0) return;
  await Notification.insertMany(
    users.map((user) => ({
      userId: user._id,
      title,
      message,
      type,
      link,
      read: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    }))
  );
}
