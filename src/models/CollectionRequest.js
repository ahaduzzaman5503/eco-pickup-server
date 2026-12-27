import mongoose from "mongoose";
import {
  PAYMENT_STATUSES,
  PROCESSING_STATUSES,
  REQUEST_STATUSES,
} from "../config/constants.js";

const selectedCategorySchema = new mongoose.Schema(
  {
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "WasteCategory",
      required: true,
    },
    categoryName: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    image: {
      type: String,
      trim: true,
      default: "",
    },
    estimatedWeight: {
      type: Number,
      required: true,
      min: 0,
    },
    actualWeight: {
      type: Number,
      min: 0,
      max: 100000,
      default: null,
    },
    unitPrice: {
      type: Number,
      required: true,
      min: 0,
    },
    recyclableWeight: {
      type: Number,
      min: 0,
      default: null,
    },
    nonRecyclableWeight: {
      type: Number,
      min: 0,
      default: null,
    },
    recyclingCenter: {
      type: String,
      trim: true,
      maxlength: 200,
      default: "",
    },
    processingNotes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
    processingStatus: {
      type: String,
      enum: PROCESSING_STATUSES,
      default: "PENDING",
    },
  },
  { _id: false }
);

const collectionRequestSchema = new mongoose.Schema(
  {
    requestNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "user",
      required: true,
      index: true,
    },
    operatorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "user",
      default: null,
      index: true,
    },
    categories: {
      type: [selectedCategorySchema],
      required: true,
      validate: {
        validator: (value) => value.length > 0,
        message: "At least one waste category is required",
      },
    },
    pickupAddress: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
    },
    areaId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ServiceArea",
      required: true,
    },
    areaName: {
      type: String,
      required: true,
      trim: true,
    },
    preferredPickupDate: {
      type: Date,
      required: true,
    },
    preferredTimeSlot: {
      type: String,
      required: true,
      trim: true,
    },
    instructions: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
    status: {
      type: String,
      enum: REQUEST_STATUSES,
      default: "REQUESTED",
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: PAYMENT_STATUSES,
      default: "UNPAID",
      index: true,
    },
    paymentSessionId: {
      type: String,
      trim: true,
      default: "",
    },
    paymentSessionLockToken: {
      type: String,
      default: "",
    },
    paymentSessionLockExpiresAt: {
      type: Date,
      default: null,
    },
    paidTransactionId: {
      type: String,
      trim: true,
      default: "",
    },
    estimatedFee: {
      type: Number,
      required: true,
      min: 0,
    },
    finalFee: {
      type: Number,
      min: 0,
      default: null,
    },
    rejectionReason: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
    scheduledPickupDate: {
      type: Date,
      default: null,
    },
    scheduledTimeSlot: {
      type: String,
      trim: true,
      default: "",
    },
    collectionProofImage: {
      type: String,
      trim: true,
      default: "",
    },
    collectionNotes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
    collectedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

collectionRequestSchema.index({ customerId: 1, createdAt: -1 });
collectionRequestSchema.index({ operatorId: 1, status: 1, createdAt: -1 });

export default mongoose.models.CollectionRequest ||
  mongoose.model("CollectionRequest", collectionRequestSchema);
