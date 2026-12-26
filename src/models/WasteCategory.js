import mongoose from "mongoose";

const wasteCategorySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
      unique: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    acceptedWasteExamples: {
      type: [String],
      default: [],
      validate: {
        validator: (examples) =>
          Array.isArray(examples) &&
          examples.length > 0 &&
          examples.every(
            (example) =>
              typeof example === "string" && example.trim().length > 0
          ),
        message: "Add at least one accepted waste example",
      },
    },
    image: {
      type: String,
      required: true,
      trim: true,
    },
    pricePerKg: {
      type: Number,
      required: true,
      min: 0,
    },
    active: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

export default mongoose.models.WasteCategory ||
  mongoose.model("WasteCategory", wasteCategorySchema);
