import mongoose from "mongoose";

function fail(res, status, message) {
  return res.status(status).json({ success: false, message });
}

export async function updateProfile(req, res, next) {
  try {
    const body = req.body || {};
    const updates = {};

    if (body.name !== undefined) {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (name.length < 2 || name.length > 60) {
        return fail(res, 400, "Name must be 2 to 60 characters");
      }
      updates.name = name;
    }

    if (body.phone !== undefined) {
      const phone = typeof body.phone === "string" ? body.phone.trim() : "";
      if (phone && !/^[+0-9()\-\s]{7,20}$/.test(phone)) {
        return fail(res, 400, "Enter a valid phone number");
      }
      updates.phone = phone;
    }

    if (body.image !== undefined) {
      const image = typeof body.image === "string" ? body.image.trim() : "";
      if (image && image.length > 500) {
        return fail(res, 400, "Invalid profile image");
      }
      updates.image = image || null;
    }

    if (Object.keys(updates).length === 0) {
      return fail(res, 400, "No valid profile fields provided");
    }

    await mongoose.connection.db.collection("user").updateOne(
      { _id: req.user._id },
      { $set: { ...updates, updatedAt: new Date() } }
    );

    res.json({ success: true, message: "Profile updated successfully" });
  } catch (error) {
    next(error);
  }
}
