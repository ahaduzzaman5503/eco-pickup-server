
import "dotenv/config";
import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import { connectDB } from "./config/db.js";
import userRoutes from "./routes/user.routes.js";
import publicRoutes from "./routes/public.routes.js";
import customerRoutes from "./routes/customer.routes.js";
import paymentRoutes from "./routes/payment.routes.js";
import profileRoutes from "./routes/profile.routes.js";
import adminRoutes from "./routes/admin.routes.js";
import operatorRoutes from "./routes/operator.routes.js";
import { handleStripeWebhook } from "./controllers/payment.controller.js";
import aiRoutes from "./routes/ai.routes.js";
import notificationRoutes from "./routes/notification.routes.js";
import { errorHandler, notFound } from "./middleware/errorHandler.js";

const app = express();
const PORT = process.env.PORT || 5000;
const frontendUrl = process.env.FRONTEND_URL || process.env.CLIENT_URL;

// Middleware
app.use(cors({ origin: frontendUrl }));
app.use(async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (error) {
    next(error);
  }
});

const stripeWebhook = express.raw({ type: "application/json" });
app.post("/api/payments/webhook", stripeWebhook, handleStripeWebhook);
app.post("/api/webhooks/stripe", stripeWebhook, handleStripeWebhook);

app.use(express.json());

app.use("/api", userRoutes);
app.use("/api", publicRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/customer", customerRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/operator", operatorRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/notifications", notificationRoutes);

// Health check
app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Server is running",
    db: mongoose.connection.readyState === 1,
  });
});

app.use(notFound);
app.use(errorHandler);

// Start server
if (process.env.VERCEL !== "1") {
  const startServer = async () => {
    try {
      await connectDB();

      console.log("MongoDB connected successfully!");

      app.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
      });
    } catch (error) {
      console.error("Server startup failed:", error.message);
      process.exit(1);
    }
  };

  startServer();
}

export default app;

