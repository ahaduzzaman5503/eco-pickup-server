import mongoose from "mongoose";
import CollectionRequest from "../models/CollectionRequest.js";
import Payment from "../models/Payment.js";
import { getStripe } from "../config/stripe.js";
import { createNotification } from "../utils/notifications.js";

function fail(res, status, message) {
  return res.status(status).json({ success: false, message });
}

export async function createCheckoutSession(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.body.requestId)) {
      return fail(res, 400, "Invalid request ID");
    }

    const request = await CollectionRequest.findOne({
      _id: req.body.requestId,
      customerId: req.user._id,
      status: "AWAITING_PAYMENT",
      paymentStatus: { $in: ["UNPAID", "PENDING", "FAILED"] },
    });
    if (!request) {
      return fail(res, 404, "Payment is not available for this request");
    }
    if (!request.finalFee || request.finalFee <= 0) {
      return fail(res, 409, "A valid final collection fee is required");
    }

    let existing = await Payment.findOne({
      requestId: request._id,
      status: { $in: ["PENDING", "PAID"] },
    }).lean();
    if (existing?.status === "PAID") {
      return fail(res, 409, "This request is already paid");
    }
    if (existing?.sessionUrl) {
      const existingSession = await getStripe().checkout.sessions.retrieve(
        existing.transactionId
      );

      if (
        existingSession.status === "complete" &&
        existingSession.payment_status === "paid"
      ) {
        await Payment.updateOne(
          { _id: existing._id },
          {
            $set: {
              status: "PAID",
              gatewayResponse: existingSession,
              updatedAt: new Date(),
            },
          }
        );
        await CollectionRequest.updateOne(
          { _id: request._id, status: "AWAITING_PAYMENT" },
          {
            $set: {
              status: "PAID",
              paymentStatus: "PAID",
              updatedAt: new Date(),
            },
          }
        );
        return fail(res, 409, "This request is already paid");
      }

      if (
        (existingSession.status === "open" &&
          existingSession.payment_status === "unpaid") ||
        (existingSession.status === "complete" &&
          existingSession.payment_status === "unpaid")
      ) {
        return res.json({ success: true, url: existing.sessionUrl });
      }

      await Payment.updateOne(
        { _id: existing._id },
        {
          $set: {
            status: "FAILED",
            gatewayResponse: existingSession,
            updatedAt: new Date(),
          },
        }
      );
      await CollectionRequest.updateOne(
        { _id: request._id, status: "AWAITING_PAYMENT" },
        {
          $set: {
            paymentStatus: "FAILED",
            updatedAt: new Date(),
          },
        }
      );
      existing = null;
    }

    const clientUrl = (process.env.CLIENT_URL || "http://localhost:3000").replace(
      /\/$/,
      ""
    );
    const stripe = getStripe();
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "bdt",
            unit_amount: Math.round(request.finalFee * 100),
            product_data: {
              name: `EcoPickup collection ${request.requestNumber}`,
            },
          },
        },
      ],
      client_reference_id: req.user.id,
      metadata: {
        requestId: request._id.toString(),
        customerId: req.user.id,
      },
      success_url: `${clientUrl}/dashboard/payment/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${clientUrl}/dashboard/payment/cancel`,
    });

    await Payment.updateOne(
      existing ? { _id: existing._id } : { transactionId: session.id },
      {
        $set: {
          requestId: request._id,
          customerId: req.user._id,
          transactionId: session.id,
          amount: request.finalFee,
          currency: "BDT",
          method: "Stripe",
          status: "PENDING",
          sessionUrl: session.url,
          gatewayResponse: {},
          updatedAt: new Date(),
        },
        $setOnInsert: { createdAt: new Date() },
      },
      { upsert: true }
    );

    await CollectionRequest.updateOne(
      { _id: request._id, status: "AWAITING_PAYMENT" },
      {
        $set: {
          paymentStatus: "PENDING",
          updatedAt: new Date(),
        },
      }
    );

    res.json({ success: true, url: session.url });
  } catch (error) {
    next(error);
  }
}

export async function handleStripeWebhook(req, res) {
  const signature = req.headers["stripe-signature"];
  const secret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!secret) {
    return res.status(500).send("Stripe webhook is not configured");
  }

  let event;
  try {
    event = getStripe().webhooks.constructEvent(req.body, signature, secret);
  } catch (error) {
    console.error("Stripe signature verification failed:", error.message);
    return res.status(400).send("Invalid signature");
  }

  try {
    if (
      event.type === "checkout.session.completed" ||
      event.type === "checkout.session.async_payment_succeeded"
    ) {
      const session = event.data.object;
      if (session.payment_status !== "paid") {
        return res.json({ received: true });
      }

      const requestId = session.metadata?.requestId;
      if (!mongoose.isValidObjectId(requestId)) {
        return res.json({ received: true });
      }

      await Payment.updateOne(
        { transactionId: session.id },
        {
          $set: {
            status: "PAID",
            method: session.payment_method_types?.[0] || "Stripe",
            gatewayResponse: session,
            updatedAt: new Date(),
          },
        }
      );

      await CollectionRequest.updateOne(
        { _id: requestId, status: "AWAITING_PAYMENT" },
        {
          $set: {
            status: "PAID",
            paymentStatus: "PAID",
            updatedAt: new Date(),
          },
        }
      );

      const request = await CollectionRequest.findById(requestId).lean();
      if (request) {
        await createNotification({
          userId: request.customerId,
          title: "Payment completed",
          message: `${request.requestNumber} payment was verified`,
          type: "payment",
          link: `/dashboard/requests/${request._id}`,
        });
      }
    }

    if (
      event.type === "checkout.session.expired" ||
      event.type === "checkout.session.async_payment_failed"
    ) {
      const session = event.data.object;
      const requestId = session.metadata?.requestId;

      await Payment.updateOne(
        { transactionId: session.id },
        {
          $set: {
            status: "FAILED",
            gatewayResponse: session,
            updatedAt: new Date(),
          },
        }
      );

      if (mongoose.isValidObjectId(requestId)) {
        await CollectionRequest.updateOne(
          { _id: requestId, status: "AWAITING_PAYMENT" },
          {
            $set: {
              paymentStatus: "FAILED",
              updatedAt: new Date(),
            },
          }
        );
      }
    }

    res.json({ received: true });
  } catch (error) {
    console.error("Stripe webhook processing failed:", error);
    res.status(500).send("Webhook processing failed");
  }
}
