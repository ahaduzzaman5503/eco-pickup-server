import mongoose from "mongoose";

function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    return false;
  }

  const today = new Date().toISOString().slice(0, 10);
  return value >= today;
}

export function validateCollectionRequest(body = {}) {
  const errors = {};
  const data = {};

  if (!Array.isArray(body.categories) || body.categories.length === 0) {
    errors.categories = "Select at least one waste category";
  } else {
    const categoryIds = new Set();
    const categories = [];

    body.categories.forEach((item, index) => {
      if (!mongoose.isValidObjectId(item?.categoryId)) {
        errors[`categories.${index}.categoryId`] = "Invalid category";
        return;
      }

      if (categoryIds.has(item.categoryId)) {
        errors[`categories.${index}.categoryId`] =
          "A category can only be selected once";
      }
      categoryIds.add(item.categoryId);

      const weight = Number(item.estimatedWeight);
      if (!Number.isFinite(weight) || weight <= 0 || weight > 100000) {
        errors[`categories.${index}.estimatedWeight`] =
          "Estimated weight must be greater than 0 and no more than 100,000 kg";
      }

      const description =
        typeof item.description === "string" ? item.description.trim() : "";
      if (description.length > 500) {
        errors[`categories.${index}.description`] =
          "Description must be 500 characters or less";
      }

      const image = typeof item.image === "string" ? item.image.trim() : "";
      if (image.length > 500) {
        errors[`categories.${index}.image`] = "Invalid waste image";
      }

      categories.push({
        categoryId: item.categoryId,
        estimatedWeight: weight,
        description,
        image,
      });
    });

    if (Object.keys(errors).length === 0) data.categories = categories;
  }

  const pickupAddress =
    typeof body.pickupAddress === "string" ? body.pickupAddress.trim() : "";
  if (pickupAddress.length < 5 || pickupAddress.length > 300) {
    errors.pickupAddress = "Pickup address must be 5 to 300 characters";
  } else {
    data.pickupAddress = pickupAddress;
  }

  if (!mongoose.isValidObjectId(body.areaId)) {
    errors.areaId = "Select a valid service area";
  } else {
    data.areaId = body.areaId;
  }

  if (!isValidDate(body.preferredPickupDate)) {
    errors.preferredPickupDate = "Preferred pickup date must be today or later";
  } else {
    data.preferredPickupDate = new Date(body.preferredPickupDate);
  }

  const preferredTimeSlot =
    typeof body.preferredTimeSlot === "string"
      ? body.preferredTimeSlot.trim()
      : "";
  if (!preferredTimeSlot || preferredTimeSlot.length > 100) {
    errors.preferredTimeSlot = "Preferred time slot must be 1 to 100 characters";
  } else {
    data.preferredTimeSlot = preferredTimeSlot;
  }

  const instructions =
    typeof body.instructions === "string" ? body.instructions.trim() : "";
  if (instructions.length > 1000) {
    errors.instructions = "Instructions must be 1000 characters or less";
  } else {
    data.instructions = instructions;
  }

  return {
    data,
    errors,
    isValid: Object.keys(errors).length === 0,
  };
}
